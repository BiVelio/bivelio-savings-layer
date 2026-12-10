import { HOST_APP } from "@/lib/hosts/reglas";

/**
 * DÓNDE SALE EL AVISO DE COOKIES (pedido del CEO, 30-11: «debajo de la zona
 * hero y no en el nav bar»).
 *
 * En las páginas con Google Ads que tienen un héroe con un final claro, el
 * aviso va JUSTO DESPUÉS del héroe entero, antes de la sección siguiente: lo
 * pinta la página (`<AvisoCookiesBajoElHeroe />`). En las demás —la
 * confirmación del alta, que no tiene héroe, y las páginas sin Google Ads,
 * donde solo sale al reabrirlo— sigue donde estaba: lo pinta el layout, bajo
 * la cabecera. En /login y /signup lo pinta el marco de acceso, bajo la
 * tarjeta del formulario (lugar `acceso`, más abajo).
 *
 * En cada ruta manda UN solo aviso, el de su lugar: los componentes leen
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

/**
 * `cabecera`: el del layout, bajo la cabecera. `heroe`: el de la página, bajo
 * su héroe. `acceso`: el del marco de acceso (AccesoShell), bajo la tarjeta
 * del formulario, en /login y /signup (ver abajo).
 */
export type LugarDelAviso = "cabecera" | "heroe" | "acceso";

/** El lugar del aviso en una ruta (su plantilla, la `route` de rutaParaVercel). */
export function lugarDelAviso(ruta: string): LugarDelAviso {
  if ((RUTAS_CON_AVISO_BAJO_EL_HEROE as readonly string[]).includes(ruta)) return "heroe";
  if ((RUTAS_CON_AVISO_EN_EL_ACCESO as readonly string[]).includes(ruta)) return "acceso";
  return "cabecera";
}

/**
 * EL AVISO EN EL ACCESO Y EL ALTA DE app.untwice.com (migración, fase 0;
 * adenda del plan, punto 2). La cookie de la elección es de cada host, y la
 * conversión del alta se cuenta en /signup/success: quien llegue a ese host
 * sin haber elegido en él debe poder elegir ANTES, en /login o /signup. Allí
 * el aviso es solo la elección: Google Ads sigue sin cargarse en esas páginas
 * (RUTAS_CON_GOOGLE_ADS no cambia). En savings.bivelio.com, y en cualquier
 * otro host, no sale: todo sigue como estaba.
 *
 * BAJO EL FORMULARIO, NO ENCIMA (auditoría del 10-12, ADS-04): lo pinta el
 * marco de acceso tras la tarjeta (lugar `acceso`), así que nunca empuja el
 * formulario. Y va en el HTML, para que tampoco aparezca al hidratar: las dos
 * páginas son estáticas y el servidor no sabe en qué host se sirven, así que
 * lo pinta escondido (`data-host-por-saber`, ver SoloEnApp.tsx); el guion
 * previo del <head> lo muestra antes del primer pintado solo en
 * app.untwice.com, y al hidratar se queda allí y desaparece en los demás.
 */
export const RUTAS_CON_AVISO_EN_EL_ACCESO = ["/[locale]/login", "/[locale]/signup"] as const;

/**
 * ¿Sale el aviso del acceso en esta ruta, servida en este host? Con el host
 * aún por saber (`null`: en el servidor y al hidratar), sí: va en el HTML,
 * escondido hasta saberlo.
 */
export function avisoEnElAcceso(ruta: string, host: string | null): boolean {
  return (host === null || host === HOST_APP) && (RUTAS_CON_AVISO_EN_EL_ACCESO as readonly string[]).includes(ruta);
}
