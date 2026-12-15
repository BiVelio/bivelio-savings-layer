import { NextResponse } from "next/server";

import { programaAprovisionado } from "@/lib/billing/startups";
import { leerLatido, type LecturaDelLatido } from "@/lib/observabilidad/latido";
import { avisosEncendidos } from "@/lib/startups/avisos";
import { saludDeLosAvisos, type SaludDeLosAvisos } from "@/lib/startups/salud-de-los-avisos";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * SONDA DE LA CONFIGURACIÓN QUE NO SE VE (15-12-2026). Responde 200 con
 * `ok:true` si lo que el producto promete va a pasar, y 503 con `ok:false` y
 * el motivo si no. Hoy mira una cosa: los avisos de la renovación del año
 * gratis de UnTwice for Startups (lib/startups/salud-de-los-avisos.ts): que no
 * estén apagados con el programa aprovisionado, y que el cron diario haya
 * hecho una pasada completa en las últimas 26 h (su latido,
 * lib/observabilidad/latido.ts).
 *
 * POR QUÉ UNA SONDA. Un cron que no corre, o un interruptor apagado, no deja
 * ningún error: el cron recibe un 404 y no hay nada que registrar. El vigilante
 * de GitHub (.github/workflows/vigilante.yml) llama aquí cada 6 h y, si no está
 * ok, se pone en rojo y GitHub manda el correo: un canal que NO depende de
 * Resend (la alerta crítica sí).
 *
 * QUÉ DEVUELVE Y QUÉ NO. Solo booleanos, las horas desde la última pasada y un
 * motivo con nombre fijo: ni secretos, ni valores de variables, ni ids, ni
 * datos de clientes. Sin autenticar, a propósito (como /api/health/signing):
 * el sentido de una sonda es que un vigilante externo pueda llamarla. Para que
 * una ráfaga de llamadas no sea una ráfaga de consultas, la lectura se guarda
 * 60 s en la instancia.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MEMORIA_MS = 60_000;
let memoria: { hasta: number; avisos: SaludDeLosAvisos } | null = null;

async function avisos(ahora: number): Promise<SaludDeLosAvisos> {
  if (memoria && memoria.hasta > ahora) return memoria.avisos;
  const programa = programaAprovisionado();
  const encendidos = avisosEncendidos();
  // Con los avisos apagados no hay latido que mirar: ni se toca la base.
  let latido: LecturaDelLatido | null = null;
  if (encendidos) {
    try {
      latido = await leerLatido(createAdminClient(), "startups_avisos");
    } catch (err) {
      latido = { estado: "fallo" as const, motivo: err instanceof Error ? err.message : String(err) };
    }
    if (latido.estado === "fallo") console.error("[health/config] no se pudo leer el latido de los avisos:", latido.motivo);
  }
  const salud = saludDeLosAvisos({ programa, avisos: encendidos, latido, ahora });
  memoria = { hasta: ahora + MEMORIA_MS, avisos: salud };
  return salud;
}

export async function GET(): Promise<NextResponse> {
  const startups = await avisos(Date.now());
  return NextResponse.json(
    { ok: startups.ok, startups },
    {
      status: startups.ok ? 200 : 503,
      // Una sonda cacheada no es una sonda: mediría el pasado.
      headers: { "cache-control": "no-store" },
    },
  );
}
