import { NextResponse } from "next/server";

import { rechazoSiEsDeOtraWeb } from "@/lib/api/origen";
import { paginaDeSalida, salidaTrasCerrarSesion } from "@/lib/hosts/reglas";
import { createClient } from "@/lib/supabase/server";

export async function POST(request: Request) {
  const ajena = rechazoSiEsDeOtraWeb(request);
  if (ajena) return ajena;

  const supabase = await createClient();
  await supabase.auth.signOut();
  // Fase 3A (APAGADA por defecto): «Salir» desde una pestaña vieja de
  // savings.bivelio.com acaba en el acceso de app.untwice.com. Va como página
  // y no como redirección por `form-action 'self'` (lib/hosts/reglas.ts).
  const salida = salidaTrasCerrarSesion(request);
  if (salida) {
    return new Response(paginaDeSalida(salida), {
      headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
    });
  }
  return NextResponse.redirect(new URL("/login", request.url), { status: 303 });
}
