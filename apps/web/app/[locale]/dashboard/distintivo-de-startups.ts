import { createHash } from "node:crypto";

import type { PreciosConfigurados } from "@/lib/billing/planes";
import { STARTUPS, programaAprovisionado } from "@/lib/billing/startups";

import type { OrgContext } from "./data";
import { planConNombre } from "./plan-de-pago";

/**
 * EL DISTINTIVO DE UNTWICE FOR STARTUPS EN LA BARRA (13-12-2026). CEO: «Habrá
 * que poner un Team y Logo de Startup más serio justamente en el navbar para
 * diferenciar». A las organizaciones del programa, la píldora del plan de la
 * barra superior se les cambia por «Team» con el sello del programa, que abre
 * la ventana para compartir la insignia (`DistintivoDeStartups`). Al resto no
 * les cambia nada.
 *
 * CÓMO SABE EL PANEL QUE UNA ORGANIZACIÓN ES DEL PROGRAMA. Igual que la
 * tarjeta de Cuenta cuando dice «Gratis hasta el …» (AccountPlanStrip): la
 * suscripción que manda está en prueba (`trialing`) y el programa está
 * aprovisionado (lib/billing/startups.ts#programaAprovisionado). La tabla
 * `subscriptions` no guarda la metadata de Stripe, pero la única forma de que
 * una suscripción de este producto esté en prueba es el año gratis del
 * programa (la sesión de Checkout del vale, con `programa=startups`, o el alta
 * manual del respaldo B, que la lleva también): el checkout normal no da
 * pruebas.
 *
 * Y TIENE QUE SER TEAM (revisión del 13-12-2026). El año gratis es siempre
 * Team anual (`parametrosDeLaSesion`, con el Price de Team), así que se pide
 * lo mismo que la píldora necesita para decir «Team»: `planConNombre` da
 * `team` (organización en `pro`, suscripción viva y Price de Team de este
 * despliegue). Una prueba con un Price de Pro o con uno que el despliegue no
 * conoce (creada a mano en Stripe para otra cosa) no es del programa: píldora
 * de siempre, y nunca «Pro | for Startups» ni «Plan de pago | for Startups».
 * Riesgo aceptado: una prueba de Team creada a mano fuera del programa saldría
 * con el distintivo, igual que la tarjeta de Cuenta diría «Gratis hasta…».
 *
 * Sin programa aprovisionado (producción hasta su prueba en vivo), nunca hay
 * distintivo: todo como antes.
 */
export function enUnTwiceForStartups(
  ctx: OrgContext,
  precios: PreciosConfigurados,
  entorno: Record<string, string | undefined> = process.env,
): boolean {
  return ctx.subscription?.status === "trialing" && planConNombre(ctx, precios) === "team" && programaAprovisionado(entorno);
}

/**
 * Un resumen OPACO de la organización para la marca de «ya se abrió sola» de
 * la ventana (localStorage, por organización). Nunca el id: lo que guarda el
 * navegador no tiene por qué llevarlo, y así tampoco puede acabar en un
 * enlace. Misma idea que `ambitoDelTour` (guia-del-tour.ts).
 */
export function ambitoDeLaInsignia(orgId: string | null | undefined): string | null {
  if (!orgId) return null;
  return createHash("sha256").update(`untwice-startups-insignia:${orgId}`).digest("hex").slice(0, 16);
}

/** Lo que la barra necesita para pintar el distintivo, o `null` si la organización no es del programa. */
export interface DistintivoDeLaBarra {
  /** Resumen de la organización para recordar que la ventana ya se abrió sola. */
  ambito: string | null;
  /**
   * Si la ventana puede abrirse sola (una vez). No, si la empresa ya ha
   * cancelado la renovación: Team le sigue hasta el final del año gratis y el
   * distintivo también, pero no se le pide que lo comparta al entrar.
   */
  abrirSola: boolean;
  /** Los meses gratis del programa, para el texto que se comparte. */
  meses: number;
}

export function distintivoDeStartups(
  ctx: OrgContext,
  orgId: string | null | undefined,
  precios: PreciosConfigurados,
  entorno: Record<string, string | undefined> = process.env,
): DistintivoDeLaBarra | null {
  if (!enUnTwiceForStartups(ctx, precios, entorno)) return null;
  const ambito = ambitoDeLaInsignia(orgId);
  return { ambito, abrirSola: ambito !== null && ctx.subscription?.cancelAtPeriodEnd !== true, meses: STARTUPS.meses };
}
