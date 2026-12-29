import { NextResponse } from "next/server";

import { rechazoEnPausa } from "@/lib/api/pausa";
import { aprobar, rechazar } from "@/lib/startups/acciones";
import { cuerpoDe, fallo, idDe, json, noExiste, peticionDeLaConsola, siFallaLaBase } from "@/lib/startups/rutas";
import { contextoDeVerdad, emisorDeLaPeticion, origenDeLosEnlaces } from "@/lib/startups/servidor";

/**
 * POST /api/startups/consola/solicitudes — LA COLA DE SOLICITUDES (consola del
 * emisor). `{ accion, id, … }`:
 *
 *   aprobar   { id }             → invitación + correo (sale ya: apertura el 14-12-2026)
 *   rechazar  { id, motivo? }    → sin correo (el OK del CEO cubre solo el del año gratis)
 *
 * Solo el emisor con BVSALA_STARTUPS_CONSOLA=1, y solo desde la propia consola
 * (`peticionDeLaConsola`: JSON y mismo origen); para todos los demás, 404.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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
  const id = idDe(c.id);
  if (!id) return fallo("no_existe");
  const cx = contextoDeVerdad(origenDeLosEnlaces(new URL(req.url).origin));
  try {
    if (c.accion === "aprobar") {
      const r = await aprobar(cx, emisor.id, id);
      return r.ok ? json({ envio: r.envio }) : fallo(r.fallo);
    }
    if (c.accion === "rechazar") {
      const r = await rechazar(cx, emisor.id, id, { motivo: c.motivo });
      return r.ok ? json({ ok: true }) : fallo(r.fallo);
    }
    return fallo("accion");
  } catch (err) {
    return siFallaLaBase(err, "startups/consola/solicitudes");
  }
}
