import { NextResponse } from "next/server";

import { idsDeClicDe, ponerIdsDeClic } from "@/lib/medicion/ids-de-clic";
import { EN_PAUSA, enPausa } from "@/lib/mudanza/pausa";
import { createClient } from "@/lib/supabase/server";

import { localeDelNext, safeNextPath } from "../safe-next";
import { routing } from "@/i18n/routing";
import { decidirPeticion } from "@/lib/hosts/reglas";

// Tipos de OTP de email que acepta supabase.auth.verifyOtp. Se valida el `type`
// del query contra este conjunto antes de usarlo (llega de fuera).
type EmailOtpType = "signup" | "invite" | "magiclink" | "recovery" | "email_change" | "email";
const VALID_OTP: ReadonlySet<string> = new Set<EmailOtpType>([
  "signup",
  "invite",
  "magiclink",
  "recovery",
  "email_change",
  "email",
]);

// Redirect target after email confirmation / OAuth: exchange the code for a
// session cookie, then send the user to the dashboard.
//
// Dos mecanismos, y NO son intercambiables:
//  - Enlaces de correo (recuperación, confirmación, magic link) → `token_hash` +
//    `type` → verifyOtp. Es el formato que emite la plantilla de correo del
//    proyecto de Supabase (ver lib/supabase/env.ts).
//    Sin esta rama, todo enlace de correo acababa en `?error=auth_callback`.
//  - OAuth iniciado por la app → `code` + code_verifier (cookie) → exchangeCodeForSession.
/**
 * ¿El `next` (ya saneado) lleva a la página de nueva contraseña, con o sin
 * idioma delante? Ese destino no viaja al login: ver `nextParaElAcceso`.
 */
function vaAlCambioDeClave(next: string): boolean {
  const tramos = new URL(next, "https://x.invalid").pathname.split("/").filter(Boolean);
  if (tramos[0] !== undefined && (routing.locales as readonly string[]).includes(tramos[0])) tramos.shift();
  return tramos[0] === "reset-password";
}

export async function GET(request: Request) {
  // Fase 3A (APAGADA por defecto, lib/hosts/reglas.ts): con el interruptor, el
  // enlace del correo se canjea en app.untwice.com, que es donde tiene que
  // quedar la sesión. Va con la consulta entera y ANTES de tocar el token, que
  // vale una sola vez. El middleware no corre en /auth: por eso está aquí.
  const mudanza = decidirPeticion(request);
  if (mudanza.tipo === "redirigir") return NextResponse.redirect(mudanza.destino, 307);

  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type");
  // `next` llega del query string, así que resolverlo sin sanear es una
  // redirección abierta (CWE-601). La comprobación anterior era de cadena
  // (startsWith "/" y no "//") y NO bastaba: el parser de URL borra tabuladores
  // y saltos de línea ANTES de resolver, de modo que "/\t/evil.com" pasaba el
  // filtro y acababa en "//evil.com". Ver safeNextPath.
  const nextPedido = searchParams.get("next");
  const next = safeNextPath(nextPedido);
  // EL ACCESO DE LAS SALIDAS DE ERROR, EN EL IDIOMA DEL `next` (AUTH-10). Un
  // enlace de recuperación o un magic link caducado o ya usado llevaba a
  // `/login` sin idioma, y next-intl elegía por la cookie o por el navegador:
  // en app.untwice.com, donde aún nadie tiene la cookie, quien lo pidió en
  // español con un navegador en inglés leía el error en inglés. Un `next` sin
  // idioma sigue yendo a `/login`, y allí elige next-intl, como siempre.
  const idiomaDelNext = localeDelNext(next, routing.locales);
  // EL DESTINO NO SE PIERDE CON EL ENLACE (13-12-2026). Un enlace de acceso, de
  // invitación o de alta que ya no se puede canjear llevaba al login SIN el
  // `next`: quien venía con un destino (un vale, un plan, una invitación)
  // entraba con su contraseña y aterrizaba en el panel a secas. Ahora el login
  // lo recibe y, al entrar, se llega a él (AuthForm, `destinoPedido`).
  //  · Solo si vino en la URL y sobrevivió INTACTO al guardián: safeNextPath
  //    devuelve «/dashboard» para lo que rechaza, y eso no se convierte en un
  //    `?next=/dashboard` que nadie pidió (la regla de EnlaceConDestino).
  //  · Nunca hacia /reset-password: sin sesión de recuperación esa página no
  //    sirve de destino, y la recuperación no lo lleva (abajo).
  const nextIntacto = nextPedido !== null && nextPedido !== "" && !(next === "/dashboard" && nextPedido !== "/dashboard");
  const nextParaElAcceso = nextIntacto && !vaAlCambioDeClave(next) ? next : null;
  const acceso = (error: "auth_callback" | "enlace_usado" | "enlace_acceso_usado" | typeof EN_PAUSA, idioma: string | null, conDestino: boolean) => {
    const entrada = new URL(`${idioma ? `/${idioma}` : ""}/login`, origin);
    entrada.searchParams.set("error", error);
    if (conDestino && nextParaElAcceso) entrada.searchParams.set("next", nextParaElAcceso);
    return NextResponse.redirect(entrada);
  };
  const accesoConError = () => acceso("auth_callback", idiomaDelNext, false);

  // ESCRITURAS EN PAUSA (lib/mudanza/pausa.ts): el enlace NO SE GASTA. Canjearlo
  // confirmaría la cuenta en la base que se está dejando y enseñaría la página de
  // éxito de una cuenta que luego no existiría. El login dice que el enlace sigue
  // sin usar y que vuelva a abrirlo en unos minutos. Lo mismo si lo abre antes el
  // filtro del correo.
  if (enPausa() && (tokenHash || code)) return acceso(EN_PAUSA, idiomaDelNext, true);

  if (tokenHash && type && VALID_OTP.has(type)) {
    const supabase = await createClient();
    const { error } = await supabase.auth.verifyOtp({
      type: type as EmailOtpType,
      token_hash: tokenHash,
    });
    if (!error) {
      // SOLO el registro confirmado pasa por la página exclusiva de éxito —
      // ahí (y solo ahí) se dispara la conversión de Google Ads. La regla del
      // dueño (02-09): «registro enviado ≠ conversión; cuenta verificada =
      // conversión». Un `invite`, `magiclink` o `recovery` no es un registro
      // captado por un anuncio, así que sigue directo a su `next` de siempre.
      // El token_hash es de un solo uso: reentrar por el enlace no re-dispara.
      if (type === "signup") {
        const locale = localeDelNext(next, routing.locales) ?? routing.defaultLocale;
        const exito = new URL(`/${locale}/signup/success`, origin);
        exito.searchParams.set("next", next);
        // El clic del anuncio que el alta metió en el enlace (`gclid`,
        // `gbraid`, `wbraid`) sigue hasta la página de la conversión; ningún
        // otro parámetro pasa. Se hace aquí porque el middleware no corre en
        // /auth. Sin ellos, la redirección es la de siempre (ids-de-clic.ts).
        ponerIdsDeClic(exito.searchParams, idsDeClicDe(searchParams));
        return NextResponse.redirect(exito);
      }
      return NextResponse.redirect(new URL(next, origin));
    }
    // UN REGISTRO QUE NO SE PUEDE CANJEAR (A2-18). El token vale una vez, y los
    // filtros de correo de empresa (Safe Links, Proofpoint…) abren los enlaces
    // antes que la persona: esa visita lo gasta y CONFIRMA la cuenta. El clic de
    // la persona llegaba después a «no hemos podido validar el enlace, pide uno
    // nuevo», en inglés y sin enlace nuevo que pedir. Ahora va a SU login con un
    // código propio que dice la verdad: el enlace ya se usó (o caducó) y, si la
    // cuenta está confirmada, se entra con correo y contraseña. GoTrue no
    // distingue «usado» de «caducado», así que el texto nombra los dos.
    if (type === "signup") return acceso("enlace_usado", idiomaDelNext ?? routing.defaultLocale, true);
    // UN ENLACE DE ACCESO QUE NO SE PUEDE CANJEAR (13-12-2026). Le pasa lo mismo
    // que al de registro: el filtro del correo lo gasta, o caduca. «Solicita uno
    // nuevo» no se podía cumplir, porque el login no tiene dónde pedir otro
    // enlace de acceso (solo lo puede pedir, en el alta, quien ya tenía cuenta). Código
    // propio, con un texto que dice la verdad y las dos salidas que sí existen:
    // la contraseña y «¿La olvidaste?». El idioma, como en las demás salidas de
    // error: el del `next`, y sin él elige next-intl.
    //  · Solo con `otp_expired`, que es lo que GoTrue devuelve para un enlace
    //    gastado o caducado. Un fallo pasajero (el límite por IP de /verify, un
    //    corte de red) no gasta el enlace: decir «ya se ha usado» sería falso,
    //    así que va al aviso general, también con su destino.
    if (type === "magiclink" || type === "email") {
      return acceso(error.code === "otp_expired" ? "enlace_acceso_usado" : "auth_callback", idiomaDelNext, true);
    }
    // La invitación conserva su destino (la propia invitación); la recuperación
    // y el cambio de correo siguen como estaban, sin `next`.
    if (type === "invite") return acceso("auth_callback", idiomaDelNext, true);
    return accesoConError();
  }

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL(next, origin));
  }
  return accesoConError();
}
