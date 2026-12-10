import { useSyncExternalStore } from "react";

import { useHostDelServidor } from "./HostDelServidor";

const sinCambios = () => () => {};

/**
 * El host de la página, en el navegador. En el servidor y mientras se hidrata,
 * el que le pase `HostDelServidor` (el panel, que se pinta en cada petición) o
 * `null` (las páginas estáticas: el servidor no sabe en qué host se sirven).
 * Solo lo importan componentes de cliente.
 */
export function useHost(): string | null {
  const delServidor = useHostDelServidor();
  return useSyncExternalStore(
    sinCambios,
    () => location.hostname.toLowerCase(),
    () => delServidor,
  );
}
