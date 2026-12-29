import { NextResponse } from "next/server";

import { rechazoEnPausa } from "@/lib/api/pausa";
import { locales } from "@/i18n/config";
import { procedenciaDe } from "@/lib/api/origen";
import {
  STARTUPS,
  correoDelDominio,
  esEmisorDeStartups,
  falloAlEmitir,
  firmarVale,
  normalizarCorreo,
  normalizarDominio,
  secretoDeStartups,
  startupsEncendido,
} from "@/lib/billing/startups";
import { PARAMETRO_DEL_VALE } from "@/lib/billing/startups-barra";
import { esCorreoDesechable } from "@/lib/license/medir";
import { createClient } from "@/lib/supabase/server";

/**
 * POST /api/startups/vale — EMITE UN ENLACE PERSONAL DE UNTWICE FOR STARTUPS.
 *
 * Solo para los correos de BVSALA_STARTUPS_EMISORES (hoy, solo el del CEO), con
 * la sesión iniciada y el correo verificado. NO usa LICENSE_ISSUER_EMAILS: esa
 * lista es «owner + pilots» y un piloto no puede regalar años de Team.
 *
 * Cuerpo: `{ email, socio, dominio, locale?, dominioDistinto? }`. Devuelve el
 * enlace (`<origen>/<l>/dashboard/account?vale=…`), su `vale_id` y su
 * caducidad, para el registro privado. No escribe nada en ninguna base: el vale
 * es autocontenido (firmado) y su único uso lo vigila Stripe.
 *
 * EL CORREO, DEL DOMINIO DE LA EMPRESA (D9). El dominio es la llave de «una vez
 * por empresa»: si el correo no es de ese dominio (ni de un subdominio suyo),
 * 400 `dominio_distinto`, salvo que quien emite confirme con
 * `dominioDistinto: true` que la empresa usa otro dominio de correo.
 *
 * Con el programa apagado, sin sesión o para cualquiera que no sea emisor
 * verificado, la ruta no existe: 404, sin decir por qué. Con cualquier otro
 * método, también.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SIN_CACHE = { "Cache-Control": "no-store" } as const;
const json = (cuerpo: unknown, status: number) => NextResponse.json(cuerpo, { status, headers: SIN_CACHE });
const NO_EXISTE = () => json({ error: "Not found." }, 404);

/** Cualquier otro método: tampoco existe (sin esto, Next responde 405 y delata la ruta). */
export async function GET(): Promise<NextResponse> {
  return NO_EXISTE();
}
export { GET as PUT, GET as PATCH, GET as DELETE };

export async function POST(req: Request): Promise<NextResponse> {
  // Desde otra web, lo mismo que para quien no es emisor: aquí no hay nada.
  if (!startupsEncendido() || procedenciaDe(req) === "ajena") return NO_EXISTE();

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  // Sin sesión, sin estar en la lista o sin haber probado que el buzón es suyo:
  // la misma respuesta, para que nadie sepa que aquí hay algo.
  if (!user || !esEmisorDeStartups(user.email) || !(user as { email_confirmed_at?: string | null }).email_confirmed_at) {
    return NO_EXISTE();
  }
  // No escribe en la base, pero el enlace no se podría usar: el pago está en pausa.
  const pausa = rechazoEnPausa();
  if (pausa) return pausa;

  const secreto = secretoDeStartups();
  if (!secreto) return json({ code: "startups_no_configurado", error: "BVSALA_STARTUPS_SECRETO is missing or too short." }, 501);

  let cuerpo: { email?: unknown; socio?: unknown; dominio?: unknown; locale?: unknown; dominioDistinto?: unknown };
  try {
    cuerpo = (await req.json()) as typeof cuerpo;
  } catch {
    return json({ code: "cuerpo", error: "Send a JSON body." }, 400);
  }
  if (cuerpo === null || typeof cuerpo !== "object") return json({ code: "cuerpo", error: "Send a JSON body." }, 400);
  const email = normalizarCorreo(typeof cuerpo.email === "string" ? cuerpo.email : "");
  const socio = typeof cuerpo.socio === "string" ? cuerpo.socio.trim().toLowerCase() : "";
  const dominio = normalizarDominio(typeof cuerpo.dominio === "string" ? cuerpo.dominio : "") ?? "";
  const locale = typeof cuerpo.locale === "string" && (locales as readonly string[]).includes(cuerpo.locale) ? cuerpo.locale : "en";

  const fallo = falloAlEmitir({ email, socio, dominio, emisor: user.id });
  if (fallo) return json({ code: fallo, error: `Invalid ${fallo}.` }, 400);
  // Un correo de usar y tirar no puede activar nada (el checkout lo rechaza):
  // emitirle un enlace sería mandarle a una puerta cerrada.
  if (esCorreoDesechable(email)) return json({ code: "correo_desechable", error: "Temporary email address." }, 400);
  // D9: el correo de trabajo, del dominio de la web. Un error al teclear el
  // dominio (`acme.co` por `acme.com`) dejaría la guarda de un solo uso mirando
  // otra empresa. Se puede forzar, a sabiendas, para quien usa otro dominio.
  const dominioDistinto = !correoDelDominio(email, dominio);
  if (dominioDistinto && cuerpo.dominioDistinto !== true) {
    return json(
      {
        code: "dominio_distinto",
        error: "The email isn't on the company's domain.",
        dominioDelCorreo: email.slice(email.lastIndexOf("@") + 1),
        dominio,
      },
      400,
    );
  }

  const { vale, valeId, caduca } = firmarVale({ email, socio, dominio, emisor: user.id }, { secreto, ahora: Date.now() });
  const url = `${new URL(req.url).origin}/${locale}/dashboard/account?${PARAMETRO_DEL_VALE}=${encodeURIComponent(vale)}`;
  // Para el registro de Vercel: sin el correo y sin el vale.
  console.info("[startups/vale] enlace emitido", { vale_id: valeId, socio, dominio, dominioDistinto, emisor: user.id, caduca });
  return json(
    {
      url,
      valeId,
      socio,
      dominio,
      dominioDistinto,
      caduca: new Date(caduca * 1000).toISOString(),
      dias: STARTUPS.diasDeValidez,
    },
    200,
  );
}
