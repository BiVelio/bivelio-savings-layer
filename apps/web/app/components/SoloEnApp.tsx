"use client";

import type { ReactNode } from "react";

import { HOST_APP } from "@/lib/hosts/reglas";
import { useHost } from "@/lib/hosts/useHost";

/**
 * LO QUE SOLO EXISTE EN app.untwice.com (migración a app.untwice.com, fase 0;
 * auditoría del 10-12, ADS-M1 y ADS-04). Hoy: «Ajustes de cookies» al pie del
 * acceso y del panel. El aviso de cookies bajo el formulario de /login y
 * /signup usa el mismo atributo (AvisoCookies, lugar `acceso`).
 *
 * El problema: casi todas las páginas son estáticas y el servidor no sabe en
 * qué host se sirven (`useHost` es `null` en el servidor y al hidratar). Pintar
 * algo solo al hidratar lo haría aparecer de golpe y movería lo que tiene
 * alrededor; y savings.bivelio.com no puede cambiar.
 *
 * La solución, en tres pasos y sin desajuste de hidratación:
 *  1. En el HTML va ESCONDIDO: mientras el host no se sabe lleva
 *     `data-host-por-saber`, y globals.css le pone `display: none`. En ningún
 *     host ocupa sitio ni se ve, tampoco sin JavaScript.
 *  2. En app.untwice.com, el guion previo del <head> (guionPrevioDelAviso, en
 *     lib/consentimiento/consentimiento.ts) lo muestra ANTES del primer
 *     pintado: ocupa su sitio desde el principio y al hidratar nada se mueve.
 *  3. Al hidratar se sabe el host: en app.untwice.com pierde el atributo y se
 *     queda; en cualquier otro (savings.bivelio.com, su copia de Vercel,
 *     localhost) desaparece sin haberse visto nunca.
 */
export function SoloEnApp({
  etiqueta: Etiqueta = "p",
  className,
  children,
}: {
  /** El elemento que envuelve lo que solo va en app.untwice.com. Bloque: el guion lo muestra con `display: block`. */
  etiqueta?: "p" | "div" | "footer";
  className?: string;
  children: ReactNode;
}) {
  const host = useHost();
  if (host !== null && host !== HOST_APP) return null;
  return (
    <Etiqueta className={className} data-host-por-saber={host === null ? "" : undefined}>
      {children}
    </Etiqueta>
  );
}
