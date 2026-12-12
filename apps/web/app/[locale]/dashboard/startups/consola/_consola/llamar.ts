/**
 * Una llamada de la consola a su API: POST con JSON y la respuesta leída sin
 * lanzar. `code` es el motivo de un fallo (las claves de `startupsConsola.errors`).
 */
export async function llamar<T = Record<string, unknown>>(
  ruta: string,
  cuerpo: Record<string, unknown>,
): Promise<{ ok: boolean; status: number; datos: T & { code?: string } }> {
  try {
    const res = await fetch(ruta, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(cuerpo),
    });
    const datos = (await res.json().catch(() => ({}))) as T & { code?: string };
    return { ok: res.ok, status: res.status, datos };
  } catch {
    return { ok: false, status: 0, datos: {} as T & { code?: string } };
  }
}

/** Los motivos que tienen texto propio; cualquier otro, «generic». */
export const ERRORES_CONOCIDOS = [
  "correo",
  "dominio",
  "empresa",
  "correo_desechable",
  "correo_gratuito",
  "dominio_distinto",
  "dominio_usado",
  "solicitud_pendiente",
  "comunidad",
  "comunidad_pausada",
  "estado",
  "demasiadas",
  "repetida",
  "formato",
  "envio",
  "sin_secreto",
  "antes_de_la_apertura",
] as const;

export function claveDeError(code: string | undefined): string {
  return code && (ERRORES_CONOCIDOS as readonly string[]).includes(code) ? `errors.${code}` : "errors.generic";
}
