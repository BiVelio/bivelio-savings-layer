import { NextResponse } from "next/server";

import { enPausa } from "@/lib/mudanza/pausa";
import { claveDeServicio } from "@/lib/supabase/admin";
import { BASE, authConfigured } from "@/lib/supabase/env";

/**
 * SONDA DE LA BASE: con qué base se construyó ESTE despliegue («vieja» o
 * «nueva») y si las escrituras están en pausa. Es lo que se mira en la dirección
 * propia de cada versión antes de promocionarla: las variables de Vercel dicen
 * lo que llevará la siguiente, no lo que lleva esta.
 *
 * 200 si están la dirección y las dos claves de esa base; 503 si falta alguna o
 * si `BVSALA_BASE` no se entiende (`base: null`). No abre la base ni la nombra:
 * ni dirección, ni proyecto, ni claves. Sin autenticar, como las otras sondas.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(): Promise<NextResponse> {
  const ok = authConfigured && Boolean(claveDeServicio());
  return NextResponse.json({ ok, base: BASE, pausa: enPausa() }, { status: ok ? 200 : 503, headers: { "cache-control": "no-store" } });
}
