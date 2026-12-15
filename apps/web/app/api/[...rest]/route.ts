import { noExiste } from "@/lib/api/respuestas";

/**
 * TODA RUTA DE `/api/…` QUE NO EXISTE: 404 en JSON (app-H9, auditoría del
 * 15-12-2026). Sin este fichero, `/api/no-existe` no casaba con ninguna ruta,
 * acababa en `[locale]` y respondía la página HTML de 404 de la app (unos
 * 12 KB, `text/html`): un programa que se equivoca de dirección recibía una
 * página web en vez de un error que pueda leer.
 *
 * Next.js da prioridad a las rutas concretas: un segmento fijo o dinámico gana
 * siempre a un catch-all, así que ninguna ruta que existe pasa por aquí (y un
 * método que una ruta no acepta sigue siendo su 405). Todos los métodos dan lo
 * mismo, OPTIONS y HEAD incluidos (si no, Next.js respondería 405, o el 204
 * con `Allow`). La respuesta es la de lib/api/respuestas.ts (`noExiste`).
 * El middleware no corre en `/api/` (middleware.ts, `matcher`).
 */
export { noExiste as GET, noExiste as HEAD, noExiste as POST, noExiste as PUT, noExiste as PATCH, noExiste as DELETE, noExiste as OPTIONS };
