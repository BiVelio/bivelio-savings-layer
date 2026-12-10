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

/**
 * EL AVISO EN EL ACCESO Y EL ALTA DE app.untwice.com (migración, fase 0;
 * adenda del plan, punto 2). La cookie de la elección es de cada host, y la
 * conversión del alta se cuenta en /signup/success: quien llegue a ese host
 * sin haber elegido en él debe poder elegir ANTES, en /login o /signup. Allí
 * el aviso es solo la elección: Google Ads sigue sin cargarse en esas páginas
 * (RUTAS_CON_GOOGLE_ADS no cambia). En savings.bivelio.com, y en cualquier
 * otro host, no sale: todo sigue como estaba.
 */
export const HOST_CON_AVISO_EN_EL_ACCESO = "app.untwice.com";
export const RUTAS_CON_AVISO_EN_EL_ACCESO = ["/[locale]/login", "/[locale]/signup"] as const;

/** ¿Sale el aviso (bajo la cabecera) en esta ruta de acceso, servida en este host? */
export function avisoEnElAcceso(ruta: string, host: string | null): boolean {
  return host === HOST_CON_AVISO_EN_EL_ACCESO && (RUTAS_CON_AVISO_EN_EL_ACCESO as readonly string[]).includes(ruta);
}
