import { NextResponse } from "next/server";

import { Conflicto, FalloDeBase } from "./datos";

/**
 * LAS RESPUESTAS DE LAS RUTAS DE LA CONSOLA. Sin caché, y 404 para todo lo que
 * no sea el emisor con la consola encendida (también para los demás métodos,
 * OPTIONS y HEAD incluidos: un 405, o el 204 con `Allow:` que Next.js da solo
 * si la ruta no exporta OPTIONS, delataría que la ruta existe).
 */
const SIN_CACHE = { "Cache-Control": "no-store" } as const;

export const json = (cuerpo: unknown, status = 200) => NextResponse.json(cuerpo, { status, headers: SIN_CACHE });
export const noExiste = () => json({ error: "Not found." }, 404);

/**
 * ¿VIENE DE LA PROPIA CONSOLA? Las rutas que cambian algo (invitar, revocar,
 * aprobar, mandar las programadas) piden las dos cosas que un formulario de
 * otra web no puede fingir sin pasar por CORS:
 *
 *   · `Content-Type: application/json` (un formulario o un `text/plain` no
 *     llevan ese tipo sin una petición previa de CORS, que aquí no se admite);
 *   · `Sec-Fetch-Site: same-origin` (lo pone el navegador y la página no lo
 *     puede cambiar) o, en un navegador que no lo manda, `Origin` igual al de
 *     la propia petición.
 *
 * La cookie de sesión es SameSite=Lax, que no basta: cualquier subdominio del
 * mismo sitio cuenta como «mismo sitio». Lo que no cumple, 404 (como todo lo
 * demás que no es el emisor).
 */
export function peticionDeLaConsola(req: Request): boolean {
  const tipo = (req.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
  if (tipo !== "application/json") return false;
  const sitio = req.headers.get("sec-fetch-site");
  if (sitio !== null) return sitio === "same-origin";
  const origen = req.headers.get("origin");
  try {
    return origen !== null && origen === new URL(req.url).origin;
  } catch {
    return false;
  }
}

/** El cuerpo JSON como objeto, o `null`. */
export async function cuerpoDe(req: Request): Promise<Record<string, unknown> | null> {
  try {
    const c = (await req.json()) as unknown;
    return c !== null && typeof c === "object" && !Array.isArray(c) ? (c as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Un id con forma de UUID, o cadena vacía. */
export function idDe(v: unknown): string {
  return typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v) ? v.toLowerCase() : "";
}

/** El código HTTP de cada fallo de una acción. */
export function estadoDelFallo(fallo: string): number {
  if (fallo === "no_existe" || fallo === "comunidad") return 404;
  if (["dominio_usado", "solicitud_pendiente", "estado", "antes_de_la_apertura", "comunidad_pausada", "codigo_fijo"].includes(fallo)) return 409;
  if (fallo === "sin_secreto") return 501;
  return 400;
}

export const fallo = (codigo: string, extra: Record<string, unknown> = {}) => json({ code: codigo, ...extra }, estadoDelFallo(codigo));

/**
 * Lo que la base no pudo hacer: 503 sin detalles (y en el log, solo la
 * operación y el código de Postgres, nunca datos). Cualquier otro error sigue
 * su camino.
 */
export function siFallaLaBase(err: unknown, ruta: string): NextResponse {
  if (err instanceof FalloDeBase || err instanceof Conflicto) {
    console.error(`[${ruta}] la base no contestó`, { op: err instanceof FalloDeBase ? err.op : err.que, codigo: err instanceof FalloDeBase ? err.codigo : "23505" });
    return json({ code: "base", error: "Try again in a moment." }, 503);
  }
  throw err;
}
