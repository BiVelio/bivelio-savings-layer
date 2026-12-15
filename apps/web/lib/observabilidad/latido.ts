import type { AdminClient } from "@/lib/supabase/admin";

/**
 * EL LATIDO DE UNA TAREA PROGRAMADA (15-12-2026).
 *
 * QUÉ ARREGLA. Un cron de Vercel que no corre no deja rastro: ni un error ni
 * un registro, porque no hay ejecución que lo escriba. Su silencio es
 * indistinguible de «todo va bien». Los avisos de la renovación del año gratis
 * (GET /api/startups/avisos) son el caso que más duele: si un día no corren,
 * ese aviso se pierde para siempre (lib/startups/avisos.ts).
 *
 * CÓMO, SIN ESQUEMA NUEVO. Cada pasada COMPLETA apunta una fila en
 * `bvsala.billing_audit` (tabla de 0004, la misma en la que ya escriben el
 * webhook y los crons de impago e invariantes): `org_id` nulo, `kind` propio
 * de la tarea y, en `detail`, solo el día y recuentos — nunca un correo ni un
 * id de cliente. Leerla es una consulta con límite 1 sobre el índice
 * `(org_id, at)`. La lee `/api/health/config`, que el vigilante de GitHub
 * exige cada 6 h: si la tarea deja de latir, el trabajo se pone en rojo y
 * GitHub manda el correo, que NO depende de Resend.
 */

export const TAREAS_CON_LATIDO = {
  /** Los avisos de la renovación: un cron diario a las 09:00 UTC (vercel.json). */
  startups_avisos: {
    kind: "latido_startups_avisos",
    /**
     * Cuántas horas puede pasar sin latir antes de darse por parada: un día y
     * dos horas de margen (Vercel puede retrasar un cron unos minutos, y el
     * vigilante mira cada 6 h). La primera mirada después de un día sin
     * pasada (12:13 UTC) ya la ve.
     */
    maxHoras: 26,
  },
} as const;

export type TareaConLatido = keyof typeof TAREAS_CON_LATIDO;

/** Apunta el latido. LANZA si la base no lo guarda: quien llama decide cómo avisar. */
export async function apuntarLatido(
  admin: Pick<AdminClient, "from">,
  tarea: TareaConLatido,
  detalle: Record<string, string | number | boolean | null>,
): Promise<void> {
  const { kind } = TAREAS_CON_LATIDO[tarea];
  const { error } = await admin.from("billing_audit").insert({
    org_id: null,
    event_id: `${kind}_${new Date().toISOString().slice(0, 10)}`,
    kind,
    detail: detalle,
  });
  if (error) throw new Error(`latido ${tarea}: la base no lo guardó (${error.code ?? "sin código"}): ${error.message}`);
}

export type LecturaDelLatido = { estado: "leido"; en: string | null } | { estado: "fallo"; motivo: string };

/** El último latido: su fecha, `null` si no ha latido nunca, o `fallo` si la base no contesta. Nunca lanza. */
export async function leerLatido(admin: Pick<AdminClient, "from">, tarea: TareaConLatido): Promise<LecturaDelLatido> {
  try {
    const { data, error } = await admin
      .from("billing_audit")
      .select("at")
      .is("org_id", null)
      .eq("kind", TAREAS_CON_LATIDO[tarea].kind)
      .order("at", { ascending: false })
      .limit(1);
    if (error) return { estado: "fallo", motivo: `${error.code ?? "sin código"}: ${error.message}` };
    const fila = ((data ?? []) as { at?: string | null }[])[0];
    return { estado: "leido", en: fila?.at ?? null };
  } catch (err) {
    return { estado: "fallo", motivo: err instanceof Error ? err.message : String(err) };
  }
}

/** Las horas desde el latido, con un decimal; `null` si no ha latido nunca o la fecha no se lee. */
export function horasDesde(en: string | null, ahora: number): number | null {
  if (!en) return null;
  const t = Date.parse(en);
  if (!Number.isFinite(t)) return null;
  return Math.round(((ahora - t) / 3_600_000) * 10) / 10;
}
