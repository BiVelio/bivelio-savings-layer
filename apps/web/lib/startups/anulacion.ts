import { createAdminClient } from "@/lib/supabase/admin";

import { esValeDeLaConsola } from "./consola";
import { repoDeSupabase, type Invitacion, type Repo } from "./datos";

/**
 * ¿YA NO VALE ESTE VALE DE LA CONSOLA? El checkout lo mira al activar, DESPUÉS
 * de la firma y de BVSALA_STARTUPS_VALES_ANULADOS, y la página de Cuenta para
 * no ofrecer un botón que acabaría en rechazo.
 *
 * UN VALE DE LA CONSOLA (`vale_id` = `consola_…`, `esValeDeLaConsola`) SOLO
 * VALE MIENTRAS SEA EL VIGENTE DE UNA INVITACIÓN NO REVOCADA: enviándose,
 * enviada o ya activada (esta última la para después la guarda de un solo uso
 * de Stripe, con su mensaje de «ya usado»). Un vale reenviado, el de un envío
 * que perdió la carrera o el de una invitación revocada no es el vigente de
 * ninguna fila viva: no activa nada. No hace falta lista de anulados ni tabla
 * de vales (las cuatro tablas aprobadas bastan).
 *
 * NO DEPENDE DEL INTERRUPTOR DE LA CONSOLA. Un vale de la consola solo existe
 * si la consola estuvo encendida con 0038 aplicada, así que se mira SIEMPRE:
 * apagar la consola no resucita un enlace revocado. Un vale de la página de los
 * enlaces a mano (su `vale_id` es de 22, nunca `consola_…`) no toca la base:
 * hasta que la consola emita su primer vale, esto no hace ninguna consulta.
 *
 * Con la base sin contestar (o sin las tablas), LANZA: quien llama falla
 * cerrado (un enlace revocado no puede activar un año por un fallo de red).
 */
const VIGENTES: ReadonlySet<Invitacion["estado"]> = new Set(["enviando", "enviada", "activada"]);

export async function valeAnuladoEnLaConsola(
  valeId: string,
  repo: () => Pick<Repo, "estadoDelVale"> = () => repoDeSupabase(createAdminClient()),
): Promise<boolean> {
  if (!esValeDeLaConsola(valeId)) return false;
  const estado = await repo().estadoDelVale(valeId);
  return estado === null || !VIGENTES.has(estado);
}

/**
 * El `vale_id` de un vale YA VERIFICADO (la página de Cuenta lo pide solo
 * cuando `estadoDelValeEnCuenta` ha dicho «listo»). No verifica nada: lee el
 * cuerpo. `null` si no se puede leer.
 */
export function idDelVale(vale: string): string | null {
  try {
    const cuerpo = vale.split(".")[1] ?? "";
    const c = JSON.parse(Buffer.from(cuerpo, "base64url").toString("utf8")) as { i?: unknown };
    return typeof c.i === "string" && /^[A-Za-z0-9_-]{16,64}$/.test(c.i) ? c.i : null;
  } catch {
    return null;
  }
}
