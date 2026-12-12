/**
 * EL VALE FUERA DE LA BARRA DE DIRECCIONES (UnTwice for Startups).
 *
 * El enlace personal llega como `/<l>/dashboard/account?vale=…`. En cuanto la
 * página lo ha leído (en el servidor), se quita de la barra: así no se queda en
 * el historial, en una captura de pantalla ni en un enlace copiado. La página
 * conserva el vale en memoria para el botón de activar; si se recarga, hay que
 * volver a abrir el enlace del correo (que sigue valiendo hasta que se use o
 * caduque).
 *
 * Sin `node:crypto`: lo importa un componente de cliente.
 */

export const PARAMETRO_DEL_VALE = "vale";

/** La ruta, la consulta sin `vale` y el ancla; `null` si no había vale o no se puede leer. */
export function urlSinVale(href: string): string | null {
  try {
    const url = new URL(href);
    if (!url.searchParams.has(PARAMETRO_DEL_VALE)) return null;
    url.searchParams.delete(PARAMETRO_DEL_VALE);
    const consulta = url.searchParams.toString();
    return `${url.pathname}${consulta ? `?${consulta}` : ""}${url.hash}`;
  } catch {
    return null;
  }
}

/** Lo que hace falta de `window` (un `Window` de verdad lo cumple). */
export interface VentanaConHistorial {
  location: { href: string };
  history: { state: unknown; replaceState(data: unknown, unused: string, url?: string | URL | null): void };
}

/** Quita el vale de la barra sin recargar ni añadir una entrada al historial. Nunca lanza. */
export function quitarValeDeLaBarra(ventana: VentanaConHistorial): boolean {
  try {
    const limpia = urlSinVale(ventana.location.href);
    if (limpia === null) return false;
    ventana.history.replaceState(ventana.history.state, "", limpia);
    return true;
  } catch {
    return false;
  }
}
