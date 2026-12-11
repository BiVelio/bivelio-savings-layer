import { NextResponse } from "next/server";

import { idsDeClicDe, ponerIdsDeClic } from "@/lib/medicion/ids-de-clic";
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
//    proyecto de Supabase compartido (rsxebsvguppssbociwiu, ver lib/supabase/env.ts).
//    Sin esta rama, todo enlace de correo acababa en `?error=auth_callback`.
//  - OAuth iniciado por la app → `code` + code_verifier (cookie) → exchangeCodeForSession.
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
  const next = safeNextPath(searchParams.get("next"));
  // EL ACCESO DE LAS SALIDAS DE ERROR, EN EL IDIOMA DEL `next` (AUTH-10). Un
  // enlace de recuperación o un magic link caducado o ya usado llevaba a
  // `/login` sin idioma, y next-intl elegía por la cookie o por el navegador:
  // en app.untwice.com, donde aún nadie tiene la cookie, quien lo pidió en
  // español con un navegador en inglés leía el error en inglés. Un `next` sin
  // idioma sigue yendo a `/login`, y allí elige next-intl, como siempre.
  const idiomaDelNext = localeDelNext(next, routing.locales);
  const accesoConError = () => NextResponse.redirect(`${origin}${idiomaDelNext ? `/${idiomaDelNext}` : ""}/login?error=auth_callback`);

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
    if (type === "signup") {
      const locale = localeDelNext(next, routing.locales) ?? routing.defaultLocale;
      const entrada = new URL(`/${locale}/login`, origin);
      entrada.searchParams.set("error", "enlace_usado");
      return NextResponse.redirect(entrada);
    }
    return accesoConError();
  }

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL(next, origin));
  }
  return accesoConError();
}
