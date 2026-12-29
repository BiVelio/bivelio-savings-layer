/**
 * LA PAUSA DE ESCRITURAS (`BVSALA_SOLO_LECTURA=1`), APAGADA por defecto.
 *
 * Existe para cambiar de base sin perder nada: mientras se copia, nadie escribe.
 * Las lecturas que mantienen vivos los programas instalados (licencia, permisos,
 * revocadas y salud) contestan SIEMPRE. Lo que escribe responde 503 antes de
 * tocar la base, y los formularios que hablan con Supabase desde el navegador
 * (alta, recuperación, contraseña nueva) se cierran. Qué hace cada ruta lo fija
 * app/api/pausa-de-escrituras.test.ts, que falla si hay una sin clasificar.
 *
 * 503 y nunca un 4xx: con un 5xx el SDK guarda el consumo y lo reintenta, y
 * Stripe reenvía el evento; con un 401, 402, 403 o 404 el consumo se tiraría.
 *
 * SU VALOR SE FIJA AL CONSTRUIR (next.config.mjs, `env`): es el mismo en el
 * servidor, en las páginas estáticas y en el navegador, y en Vercel cambiar la
 * variable no hace nada hasta un despliegue nuevo. Por eso se lee así, literal.
 */
export const VAR_SOLO_LECTURA = "BVSALA_SOLO_LECTURA";

/** El `code` de las respuestas 503 de la pausa, y el `?error=` de /auth/callback. */
export const EN_PAUSA = "en_pausa";

export function enPausa(): boolean {
  return process.env.BVSALA_SOLO_LECTURA?.trim() === "1";
}
