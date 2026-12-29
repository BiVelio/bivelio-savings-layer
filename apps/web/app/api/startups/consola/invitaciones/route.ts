import { NextResponse } from "next/server";

import { rechazoEnPausa } from "@/lib/api/pausa";
import { enviarProgramadas, invitar, invitarEnLote, reenviar, revocar } from "@/lib/startups/acciones";
import { cuerpoDe, fallo, idDe, json, noExiste, peticionDeLaConsola, siFallaLaBase } from "@/lib/startups/rutas";
import { contextoDeVerdad, emisorDeLaPeticion, origenDeLosEnlaces } from "@/lib/startups/servidor";

/**
 * POST /api/startups/consola/invitaciones — LAS INVITACIONES DE UNTWICE FOR
 * STARTUPS (consola del emisor). Cada una emite el vale de siempre
 * (lib/billing/startups.ts) y MANDA EL CORREO sola con el enlace personal. La
 * apertura es el 14-12-2026 (sustituye a D8): ya no deja ninguna programada.
 * `{ accion, … }`:
 *
 *   invitar             { comunidadId, email, dominio, empresa, idioma, permitirOtroDominio? }
 *   lote                { comunidadId, idioma, texto }   («email, dominio, empresa» por línea)
 *   reenviar            { id }   (vale nuevo; el anterior queda anulado)
 *   revocar             { id }
 *   enviar_programadas  {}       (las que quedaron de antes de la apertura)
 *
 * Solo el emisor con BVSALA_STARTUPS_CONSOLA=1, y solo desde la propia consola
 * (`peticionDeLaConsola`: JSON y mismo origen); para todos los demás, 404. En
 * la respuesta no va nunca el vale (solo su `vale_id`): el enlace solo lo
 * recibe el destinatario.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Un lote de 50 a ritmo de Resend (~0,6 s entre dos) cabe holgado.
export const maxDuration = 120;

export async function GET(): Promise<NextResponse> {
  return noExiste();
}
export { GET as PUT, GET as PATCH, GET as DELETE, GET as OPTIONS, GET as HEAD };

export async function POST(req: Request): Promise<NextResponse> {
  if (!peticionDeLaConsola(req)) return noExiste();
  const emisor = await emisorDeLaPeticion();
  if (!emisor) return noExiste();
  const pausa = rechazoEnPausa();
  if (pausa) return pausa;
  const c = await cuerpoDe(req);
  if (!c) return fallo("cuerpo");
  const cx = contextoDeVerdad(origenDeLosEnlaces(new URL(req.url).origin));
  try {
    switch (c.accion) {
      case "invitar": {
        const comunidadId = idDe(c.comunidadId);
        if (!comunidadId) return fallo("comunidad");
        const r = await invitar(cx, emisor.id, {
          comunidadId,
          email: c.email,
          dominio: c.dominio,
          empresa: c.empresa,
          idioma: c.idioma,
          permitirOtroDominio: c.permitirOtroDominio === true,
        });
        if (!r.ok) return fallo(r.fallo);
        return json({ id: r.invitacion.id, envio: r.envio }, 201);
      }
      case "lote": {
        const comunidadId = idDe(c.comunidadId);
        if (!comunidadId) return fallo("comunidad");
        const r = await invitarEnLote(cx, emisor.id, { comunidadId, idioma: c.idioma, texto: c.texto });
        return r.ok ? json(r.resultado) : fallo(r.fallo);
      }
      case "reenviar":
      case "revocar": {
        const id = idDe(c.id);
        if (!id) return fallo("no_existe");
        const r = c.accion === "reenviar" ? await reenviar(cx, emisor.id, id) : await revocar(cx, emisor.id, id);
        if (!r.ok) return fallo(r.fallo);
        return json("envio" in r ? { envio: r.envio } : { ok: true });
      }
      case "enviar_programadas": {
        const r = await enviarProgramadas(cx, emisor.id);
        return r.ok ? json(r) : fallo(r.fallo);
      }
      default:
        return fallo("accion");
    }
  } catch (err) {
    return siFallaLaBase(err, "startups/consola/invitaciones");
  }
}
