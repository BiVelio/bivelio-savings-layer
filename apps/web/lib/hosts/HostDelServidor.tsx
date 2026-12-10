"use client";

import { createContext, useContext, type ReactNode } from "react";

const Contexto = createContext<string | null>(null);

/**
 * EL HOST QUE VIO EL SERVIDOR, para las páginas que se pintan en cada petición
 * (el panel: `dashboard/layout.tsx` ya lee las cabeceras). `useHost` lo usa
 * como valor del servidor y de la hidratación, así que el PRIMER HTML ya trae
 * los enlaces de su host: en app.untwice.com, «condiciones» junto al botón de
 * pagar sale ya con `target="_blank"`, antes de que cargue el JavaScript (o
 * aunque no cargue). Fuera de este proveedor (las páginas estáticas, las
 * mismas para los tres hosts) vale `null`, como antes.
 *
 * Es el host de la cabecera `Host` pasado por `hostDe`, el mismo que mira el
 * middleware. Si el navegador viera otro, `useHost` se corrige al hidratar.
 */
export function HostDelServidor({ host, children }: { host: string | null; children: ReactNode }) {
  return <Contexto.Provider value={host || null}>{children}</Contexto.Provider>;
}

/** El host del proveedor de arriba, o `null` fuera de él. */
export function useHostDelServidor(): string | null {
  return useContext(Contexto);
}
