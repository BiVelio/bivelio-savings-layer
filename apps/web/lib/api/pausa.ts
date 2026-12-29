import { NextResponse } from "next/server";

import { EN_PAUSA, enPausa } from "@/lib/mudanza/pausa";

/**
 * LA COMPROBACIÓN DE TODA RUTA QUE ESCRIBE, antes de abrir la base:
 *
 *     const pausa = rechazoEnPausa();
 *     if (pausa) return pausa;
 *
 * Devuelve el 503 si las escrituras están en pausa (lib/mudanza/pausa.ts), o
 * `null`. Va detrás de lo que se decide sin la base: el rechazo de otra web y
 * los secretos de los crons y del operador. Sin alerta: la pausa es a propósito
 * y llegarían en ráfaga. Sin `Retry-After`: el SDK ya tiene su propia espera.
 */
export function rechazoEnPausa(): NextResponse | null {
  if (!enPausa()) return null;
  return NextResponse.json(
    { error: "Brief maintenance: changes are paused. Please try again in a few minutes.", code: EN_PAUSA },
    { status: 503, headers: { "Cache-Control": "no-store" } },
  );
}
