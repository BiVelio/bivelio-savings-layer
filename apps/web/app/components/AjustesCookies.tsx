"use client";

import type { ReactNode } from "react";

import { abrirAvisoDeCookies } from "@/lib/consentimiento/navegador";

/**
 * «Ajustes de cookies»: vuelve a abrir el aviso (AvisoCookies) para cambiar o
 * retirar la elección. Va en el pie de cada página pública y en /privacy. Es
 * un botón —abre algo en esta página, no lleva a otra—; el texto llega del
 * servidor, así que no pide mensajes al cliente.
 *
 * `icono`: un dibujo decorativo (con `aria-hidden`) delante del texto, como la
 * galleta de la píldora del pie de acceso (AccesoShell). El nombre del botón
 * sigue siendo el texto; sin icono, el mismo HTML de siempre.
 */
export function AjustesCookies({ texto, className, icono }: { texto: string; className?: string; icono?: ReactNode }) {
  return (
    <button type="button" className={className} onClick={abrirAvisoDeCookies}>
      {icono}
      {texto}
    </button>
  );
}
