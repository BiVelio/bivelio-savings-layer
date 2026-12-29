import { NextResponse } from "next/server";

import { rechazoEnPausa } from "@/lib/api/pausa";
import { cambiarEnlace, crearComunidad, editarComunidad, pausarComunidad } from "@/lib/startups/comunidades";
import { cuerpoDe, fallo, idDe, json, noExiste, peticionDeLaConsola, siFallaLaBase } from "@/lib/startups/rutas";
import { contextoDeVerdad, emisorDeLaPeticion, origenDeLosEnlaces } from "@/lib/startups/servidor";

/**
 * POST /api/startups/consola/comunidades — LAS COMUNIDADES DE UNTWICE FOR
 * STARTUPS (consola del emisor). `{ accion, … }`:
 *
 *   crear        { nombre, codigo, contacto?, modo, dominios?, notas? }
 *                (el código, OBLIGATORIO: el del registro privado de socios)
 *   editar       { id, nombre, codigo?, contacto?, modo, dominios?, notas? }
 *                (otro código solo sin invitaciones: si no, 409 `codigo_fijo`)
 *   pausar       { id }        reanudar { id }
 *   enlace_nuevo { id }        (el anterior deja de valer)
 *   enlace_retirar { id }
 *
 * Solo el emisor con BVSALA_STARTUPS_CONSOLA=1, y solo desde la propia consola
 * (`peticionDeLaConsola`: JSON y mismo origen); para todos los demás (y con
 * cualquier otro método) la ruta no existe: 404.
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
  const cx = contextoDeVerdad(origenDeLosEnlaces(new URL(req.url).origin));
  const id = idDe(c.id);
  const datos = { nombre: c.nombre, codigo: c.codigo, contacto: c.contacto, modo: c.modo, dominios: c.dominios, notas: c.notas };
  try {
    switch (c.accion) {
      case "crear": {
        const r = await crearComunidad(cx, emisor.id, datos);
        return r.ok ? json({ comunidad: { id: r.comunidad.id, codigo: r.comunidad.codigo } }, 201) : fallo(r.fallo, { invalidos: r.invalidos ?? [] });
      }
      case "editar": {
        if (!id) return fallo("no_existe");
        const r = await editarComunidad(cx, emisor.id, id, datos);
        return r.ok ? json({ ok: true }) : fallo(r.fallo, { invalidos: r.invalidos ?? [] });
      }
      case "pausar":
      case "reanudar": {
        if (!id) return fallo("no_existe");
        const r = await pausarComunidad(cx, emisor.id, id, c.accion === "reanudar");
        return r.ok ? json({ ok: true }) : fallo(r.fallo);
      }
      case "enlace_nuevo":
      case "enlace_retirar": {
        if (!id) return fallo("no_existe");
        const r = await cambiarEnlace(cx, emisor.id, id, c.accion === "enlace_retirar");
        return r.ok ? json({ ok: true }) : fallo(r.fallo);
      }
      default:
        return fallo("accion");
    }
  } catch (err) {
    return siFallaLaBase(err, "startups/consola/comunidades");
  }
}
