import { horasDesde, TAREAS_CON_LATIDO, type LecturaDelLatido } from "@/lib/observabilidad/latido";

/**
 * ¿VAN A SALIR LOS AVISOS DE LA RENOVACIÓN QUE LA APP PROMETE? (15-12-2026)
 *
 * La Cuenta, la tarjeta del plan, el formulario y el correo de la consola
 * prometen «te lo recordaremos 30 y 7 días antes». Dos cosas lo rompen sin
 * hacer ruido, y esto las dice:
 *
 *  · el programa está APROVISIONADO (puede haber años gratis) y los avisos
 *    APAGADOS (BVSALA_STARTUPS_AVISOS distinto de «1»): el cron diario recibe
 *    un 404 y no sale nada;
 *  · los avisos están encendidos pero el cron NO CORRE (o no termina): no hay
 *    latido reciente (lib/observabilidad/latido.ts).
 *
 * Puro: recibe los interruptores y la lectura del latido ya hechos. Lo usan
 * `/api/health/config` (que el vigilante de GitHub exige) y la ruta de los
 * avisos (que alerta si la llaman con el programa aprovisionado y apagados).
 */

export type MotivoDeLosAvisos =
  | "avisos_apagados_con_el_programa"
  | "avisos_sin_registro"
  | "avisos_sin_pasada_reciente"
  | "lectura_fallida";

export interface SaludDeLosAvisos {
  ok: boolean;
  /** El programa puede tener años gratis (`programaAprovisionado`). */
  programa: boolean;
  /** BVSALA_STARTUPS_AVISOS = «1». */
  avisos: boolean;
  /** Horas desde la última pasada completa, con un decimal; `null` si no se sabe o no aplica. */
  horasDesdeLaUltimaPasada: number | null;
  motivo: MotivoDeLosAvisos | null;
}

export function saludDeLosAvisos(a: {
  programa: boolean;
  avisos: boolean;
  /** `null` cuando no hace falta leerlo (avisos apagados). */
  latido: LecturaDelLatido | null;
  ahora: number;
}): SaludDeLosAvisos {
  const base = { programa: a.programa, avisos: a.avisos, horasDesdeLaUltimaPasada: null };
  if (!a.avisos) {
    // Apagados con el programa aprovisionado: la promesa no se cumplirá.
    return a.programa ? { ...base, ok: false, motivo: "avisos_apagados_con_el_programa" } : { ...base, ok: true, motivo: null };
  }
  if (!a.latido || a.latido.estado === "fallo") return { ...base, ok: false, motivo: "lectura_fallida" };
  const horas = horasDesde(a.latido.en, a.ahora);
  if (horas === null) return { ...base, ok: false, motivo: "avisos_sin_registro" };
  const alDia = horas <= TAREAS_CON_LATIDO.startups_avisos.maxHoras;
  return { ...base, horasDesdeLaUltimaPasada: horas, ok: alDia, motivo: alDia ? null : "avisos_sin_pasada_reciente" };
}
