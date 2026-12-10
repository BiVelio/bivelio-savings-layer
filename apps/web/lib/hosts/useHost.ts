import { useSyncExternalStore } from "react";

const sinCambios = () => () => {};

/**
 * El host de la página, en el navegador; `null` en el servidor y mientras se
 * hidrata (las páginas son estáticas: el servidor no sabe en qué host se
 * sirven). Solo lo importan componentes de cliente.
 */
export function useHost(): string | null {
  return useSyncExternalStore(
    sinCambios,
    () => location.hostname.toLowerCase(),
    () => null,
  );
}
