/**
 * DÓNDE SALE EL AVISO DE COOKIES (pedido del CEO, 30-11: «debajo de la zona
 * hero y no en el nav bar»).
 *
 * En las páginas con Google Ads que tienen un héroe con un final claro, el
 * aviso va JUSTO DESPUÉS del héroe entero, antes de la sección siguiente: lo
 * pinta la página (`<AvisoCookiesBajoElHeroe />`). En las demás —la
 * confirmación del alta, que no tiene héroe, y las páginas sin Google Ads,
 * donde solo sale al reabrirlo— sigue donde estaba: lo pinta el layout, bajo
 * la cabecera.
 *
 * En cada ruta manda UN solo aviso, el de su lugar: los dos componentes leen
 * esta lista con la misma ruta, así que el servidor y el navegador pintan lo
 * mismo (sin desajuste de hidratación). Lo fija lugar-del-aviso.test.ts, que
 * también comprueba que cada una de estas páginas lo pinta tras su héroe.
 */
export const RUTAS_CON_AVISO_BAJO_EL_HEROE = [
  "/[locale]",
  "/[locale]/how-it-works",
  "/[locale]/pricing",
  "/[locale]/benchmarks",
  "/[locale]/paper",
  "/[locale]/privacy",
  "/[locale]/migrate-to-0.5",
  "/[locale]/guides",
  "/[locale]/guides/[slug]",
] as const;

/** `cabecera`: el del layout, bajo la cabecera. `heroe`: el de la página, bajo su héroe. */
export type LugarDelAviso = "cabecera" | "heroe";

/** El lugar del aviso en una ruta (su plantilla, la `route` de rutaParaVercel). */
export function lugarDelAviso(ruta: string): LugarDelAviso {
  return (RUTAS_CON_AVISO_BAJO_EL_HEROE as readonly string[]).includes(ruta) ? "heroe" : "cabecera";
}
