import type Stripe from "stripe";

import { calcularCuota } from "@/lib/billing/planes";
import {
  HISTORIAL,
  alAcabarLaPrueba,
  estadoDelHistorial,
  leerSuscripcionesDelPrograma,
  type StripeDelHistorial,
} from "@/lib/billing/startups-historial";
import { cancelaAlFinDelPeriodo } from "@/lib/stripe/cancelacion";

import { importeAlterado, tarifaDelPrecio } from "./avisos";
import { activacionesDe, activacionesPorDominio, buscarSuscripcionVigente, type Activacion, type ActivacionHallada } from "./stripe";

/**
 * UNTWICE FOR STARTUPS · ¿SE RENOVARÁ? LA SEÑAL PARA QUIEN DA LOS AÑOS GRATIS.
 *
 * El CEO (13-12-2026): «veo que la cancelacion de stripe no ha sido heredada
 * en el estado de [Invitaciones] deberia poner algo como No Renovada o alguna
 * señal que nos permita a los administradores que otorgamos estos permisos
 * para las startups saber si vamos a ingresar el siguiente año o no».
 *
 * La lista de invitaciones de la consola dice, de cada invitación «activada»,
 * qué pasará con su suscripción al acabar el periodo en curso, leído de
 * STRIPE al abrir la página (solo lectura: aquí no se escribe nada, ni en
 * Stripe ni en la base):
 *
 *   renews               en su año gratis, con tarjeta: Stripe cobrará al acabar.
 *   will_not_renew       en su año gratis, con la baja pedida (en el portal:
 *                        `cancel_at_period_end`, o `cancel_at` en o antes del
 *                        final, que es como lo guarda la facturación flexible).
 *   auto_cancel          sin tarjeta: se cancelará sola (D5/C1).
 *   invoice              sin tarjeta y sin la cancelación automática: Stripe
 *                        emitirá la factura (no se cuenta como renovación).
 *   will_pause           sin tarjeta: Stripe la pondrá en pausa.
 *   paid                 ya de pago; se renovará al final de su periodo.
 *   paid_will_not_renew  de pago, con la baja pedida para el final del periodo.
 *   payment_pending      un cobro sin pagar (`past_due`, `unpaid`, `incomplete`).
 *   paused               en pausa.
 *   ended                ya terminó (`canceled`, `incomplete_expired`).
 *   other                lo que Stripe añada.
 * Y de la invitación, además:
 *   not_found            Stripe contestó entero y no hay ninguna suscripción que case.
 *   stripe_unavailable   Stripe no contestó, o tiene más suscripciones del programa
 *                        de las que se leen y esta no estaba entre las leídas:
 *                        no se inventa nada.
 *
 * NO SE DUPLICAN REGLAS. Lo que decide cada caso es lo del histórico
 * (lib/billing/startups-historial.ts: `estadoDelHistorial` y
 * `alAcabarLaPrueba`, que ya tratan las dos formas de cancelar), el final del
 * periodo de pago (lib/stripe/cancelacion.ts#cancelaAlFinDelPeriodo, la del
 * webhook) y el importe de los avisos de la renovación
 * (lib/startups/avisos.ts: `tarifaDelPrecio` y `importeAlterado`). El casado
 * con la invitación es el de `anotarActivaciones` (./stripe#buscarActivacion):
 * por su vale vigente (`metadata.vale_id`) y, si no, por su dominio exacto;
 * si la del vale ya terminó y la empresa tiene otra viva con el mismo dominio,
 * la viva (./stripe#buscarSuscripcionVigente).
 *
 * EL IMPORTE: el de la PRÓXIMA factura de la suscripción, de SU Price (no la
 * tarifa publicada): `calcularCuota` con sus asientos. Solo si se puede decir
 * con seguridad: una línea anual en euros (la suscripción y su Price), un
 * Price legible, sin descuentos ni impuestos que cambien lo que se cobra, sin
 * el cobro en pausa (`pause_collection`) y sin una baja programada para más
 * tarde (`cancel_at` después de la renovación: Stripe cobraría un periodo más
 * corto). Si no, sin importe (y el resumen dice cuántas se quedan fuera de la
 * suma). Nada estimado.
 *
 * EL RETRASO: la búsqueda de Stripe tarda hasta un minuto en ver lo último
 * (lib/billing/startups.ts). Una baja de hace unos segundos puede salir aún
 * como «se renovará»; la nota del resumen lo dice. Releer cada suscripción
 * (como hacen los avisos) costaría una llamada por fila.
 *
 * EL COSTE: UNA búsqueda de Stripe por carga (`leerSuscripcionesDelPrograma`,
 * la del histórico, con su tope de 500 y sus cortes) para todas las filas. Los
 * tramos del Price de Team no vienen en la búsqueda: se leen una vez por Price
 * distinto (normalmente uno) y se guardan en memoria, porque en Stripe el
 * importe de un Price no se puede cambiar (un precio nuevo es un Price nuevo).
 */

export const RENOVACION = {
  /** Plazo total de la lectura (búsqueda y Prices): pasado, la página dice que no pudo leer Stripe. */
  plazoTotalMs: 20_000,
  /** Corte de cada lectura de un Price, en milisegundos. */
  tiempoMaximoMs: 10_000,
  /** Reintentos de red de cada lectura de un Price. */
  reintentos: 1,
  /** Prices distintos que se leen como mucho por carga (el programa usa uno). */
  maxPrecios: 5,
  /** Prices guardados en memoria (inmutables en Stripe). */
  maxPreciosEnMemoria: 50,
} as const;

export type EstadoDeRenovacion =
  | "renews"
  | "will_not_renew"
  | "auto_cancel"
  | "invoice"
  | "will_pause"
  | "paid"
  | "paid_will_not_renew"
  | "payment_pending"
  | "paused"
  | "ended"
  | "other";

/** El de una invitación activada: el de su suscripción, o que no casa, o que Stripe no contestó. También es la clave del CSV. */
export type EstadoDeRenovacionVisible = EstadoDeRenovacion | "not_found" | "stripe_unavailable";

export interface RenovacionDeLaInvitacion {
  estado: EstadoDeRenovacionVisible;
  /** La suscripción (`sub_…`), o `null` si no se leyó o no casa. */
  suscripcion: string | null;
  /** El `status` tal cual lo da Stripe. */
  estadoEnStripe: string | null;
  /** Cuándo se cobrará: el final del año gratis o del periodo pagado (unix, s). renews, paid e invoice. */
  renuevaEl: number | null;
  /** Cuándo pidió la baja (`canceled_at`: la hora de la última petición). will_not_renew y paid_will_not_renew. */
  bajaPedidaEl: number | null;
  /** Cuándo acabará sin renovarse (`cancel_at`, o el final del periodo). */
  terminaEl: number | null;
  /** Cuándo terminó (`ended_at`). ended. */
  terminadaEl: number | null;
  /** Lo que cobrará la renovación, en céntimos de euro; `null` si no se puede decir con seguridad. renews y paid. */
  importeCentimos: number | null;
}

const VACIA: Omit<RenovacionDeLaInvitacion, "estado"> = {
  suscripcion: null,
  estadoEnStripe: null,
  renuevaEl: null,
  bajaPedidaEl: null,
  terminaEl: null,
  terminadaEl: null,
  importeCentimos: null,
};

const TERMINADA: ReadonlySet<string> = new Set(["canceled", "incomplete_expired"]);
const numero = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/**
 * El final del periodo en curso: en las versiones recientes de la API vive en
 * la línea de la suscripción; antes de 2025-03-31, en la raíz. El mismo
 * respaldo que el webhook.
 */
export function finDelPeriodo(sub: Pick<Stripe.Subscription, "items">): number | null {
  const linea = sub.items?.data?.[0] as { current_period_end?: number | null } | undefined;
  const raiz = sub as unknown as { current_period_end?: number | null };
  return numero(linea?.current_period_end) ?? numero(raiz.current_period_end);
}

/**
 * Lo que cobrará la PRÓXIMA factura, en céntimos de euro, del Price de la
 * suscripción y sus asientos. `null` si no se puede decir con seguridad: una
 * suscripción que no se cobra en euros, más de una línea, una cantidad rara,
 * un Price que no es anual o no es en euros, unos tramos que no se han podido
 * leer, un cliente que no se ve, un descuento o un impuesto que cambiaría la
 * cifra (`importeAlterado`), el cobro en pausa (`pause_collection`) o una baja
 * programada (`cancel_at`): a quien la llama solo le llegan las que se
 * renuevan, así que esa baja es posterior a la renovación y Stripe cobraría
 * un periodo más corto, no el año entero.
 */
export function centimosDeLaRenovacion(sub: Stripe.Subscription, precios: ReadonlyMap<string, Stripe.Price>): number | null {
  if (typeof sub.currency === "string" && sub.currency.toLowerCase() !== "eur") return null;
  if (sub.pause_collection) return null;
  if (typeof sub.cancel_at === "number") return null;
  const lineas = sub.items?.data ?? [];
  if (lineas.length !== 1) return null;
  const linea = lineas[0]!;
  const asientos = linea.quantity;
  if (typeof asientos !== "number" || !Number.isSafeInteger(asientos) || asientos < 1) return null;
  const base = linea.price;
  if (!base || base.recurring?.interval !== "year" || (base.recurring.interval_count ?? 1) !== 1) return null;
  const precio = base.billing_scheme === "tiered" && !base.tiers ? precios.get(base.id) : base;
  if (!precio || (precio.currency ?? "").toLowerCase() !== "eur") return null;
  const c = sub.customer;
  if (c === null || typeof c !== "object" || (c as Stripe.DeletedCustomer).deleted) return null;
  if (importeAlterado(sub, linea, c as Stripe.Customer)) return null;
  const tarifa = tarifaDelPrecio(precio);
  if (!tarifa || tarifa.currency.toLowerCase() !== "eur") return null;
  return calcularCuota(tarifa, asientos).totalCentimos;
}

/** Qué pasará con UNA suscripción del programa al acabar su periodo. PURA. */
export function renovacionDeLaSuscripcion(
  sub: Stripe.Subscription,
  ahoraMs: number,
  precios: ReadonlyMap<string, Stripe.Price> = new Map(),
): RenovacionDeLaInvitacion {
  const base = { ...VACIA, suscripcion: sub.id, estadoEnStripe: sub.status };
  const pedida = numero(sub.canceled_at);
  const cancelaEl = numero(sub.cancel_at);
  if (TERMINADA.has(sub.status)) return { ...base, estado: "ended", terminadaEl: numero(sub.ended_at) ?? pedida };
  switch (estadoDelHistorial(sub, ahoraMs)) {
    case "trial": {
      const finDeLaPrueba = numero(sub.trial_end);
      switch (alAcabarLaPrueba(sub)) {
        case "charge":
          return { ...base, estado: "renews", renuevaEl: finDeLaPrueba, importeCentimos: centimosDeLaRenovacion(sub, precios) };
        case "cancel_requested":
          return { ...base, estado: "will_not_renew", bajaPedidaEl: pedida, terminaEl: cancelaEl ?? finDeLaPrueba };
        case "auto_cancel":
          return { ...base, estado: "auto_cancel", terminaEl: finDeLaPrueba };
        case "pause":
          return { ...base, estado: "will_pause", terminaEl: finDeLaPrueba };
        case "invoice":
          return { ...base, estado: "invoice", renuevaEl: finDeLaPrueba };
      }
      return { ...base, estado: "other" };
    }
    case "paid": {
      const fin = finDelPeriodo(sub);
      if (cancelaAlFinDelPeriodo(sub, fin)) return { ...base, estado: "paid_will_not_renew", bajaPedidaEl: pedida, terminaEl: cancelaEl ?? fin };
      return { ...base, estado: "paid", renuevaEl: fin, importeCentimos: centimosDeLaRenovacion(sub, precios) };
    }
    case "first_payment_failed":
    case "past_due":
    case "unpaid":
    case "pending":
      return { ...base, estado: "payment_pending" };
    case "paused":
      return { ...base, estado: "paused" };
    default:
      return { ...base, estado: "other" };
  }
}

// ── El programa leído ────────────────────────────────────────────────────────

/** Lo que la consola necesita de UNA lectura de Stripe: las activaciones (para marcar) y las renovaciones (para enseñar). */
export interface ProgramaEnStripe {
  /** `false`: Stripe tiene más suscripciones del programa de las que se leen (`HISTORIAL.maxSuscripciones`). */
  completo: boolean;
  /** Por `vale_id` (`anotarActivaciones`). */
  activaciones: Map<string, Activacion>;
  porDominio: Map<string, ActivacionHallada>;
  /** Por id de suscripción. */
  renovaciones: Map<string, RenovacionDeLaInvitacion>;
}

/** De las suscripciones ya leídas, todo lo de la consola. PURA. */
export function programaDesdeSuscripciones(
  subs: readonly Stripe.Subscription[],
  completo: boolean,
  ahoraMs: number,
  precios: ReadonlyMap<string, Stripe.Price> = new Map(),
): ProgramaEnStripe {
  const activaciones = activacionesDe(subs);
  const renovaciones = new Map<string, RenovacionDeLaInvitacion>();
  for (const sub of subs) {
    if (sub?.id && !renovaciones.has(sub.id)) renovaciones.set(sub.id, renovacionDeLaSuscripcion(sub, ahoraMs, precios));
  }
  return { completo, activaciones, porDominio: activacionesPorDominio(activaciones), renovaciones };
}

/**
 * La renovación de UNA invitación: solo de las activadas (`null` las demás).
 * Sin lectura de Stripe (`programa` null), `stripe_unavailable`. Si nada casa:
 * `not_found` solo si Stripe lo dio todo; si se leyó solo hasta el tope
 * (`completo: false`), la suya puede estar entre las no leídas y se dice
 * `stripe_unavailable`, no «no aparece».
 */
export function renovacionDeLaInvitacion(
  inv: { estado: string; vale_id: string | null; dominio: string },
  programa: ProgramaEnStripe | null,
): RenovacionDeLaInvitacion | null {
  if (inv.estado !== "activada") return null;
  if (!programa) return { ...VACIA, estado: "stripe_unavailable" };
  const hallada = buscarSuscripcionVigente(inv, programa.activaciones, programa.porDominio);
  const renovacion = hallada ? programa.renovaciones.get(hallada.activacion.suscripcion) : undefined;
  return renovacion ?? { ...VACIA, estado: programa.completo ? "not_found" : "stripe_unavailable" };
}

// ── El resumen para quien administra ─────────────────────────────────────────

export interface ResumenDeRenovaciones {
  /** Empresas (suscripciones distintas) que se renovarán: en el año gratis con tarjeta, o de pago sin la baja pedida. */
  seRenovaran: number;
  /** La suma de sus importes, en céntimos de euro (solo los que se conocen). */
  importeCentimos: number;
  /** De las que se renovarán, cuántas no tienen importe (no entran en la suma). */
  sinImporte: number;
  /** Las que no se renovarán: la baja pedida, o sin tarjeta (se cancelará sola o se pondrá en pausa). */
  noSeRenovaran: number;
  /** Con un cobro sin pagar. */
  cobroPendiente: number;
}

const SE_RENUEVAN: ReadonlySet<EstadoDeRenovacionVisible> = new Set(["renews", "paid"]);
const NO_SE_RENUEVAN: ReadonlySet<EstadoDeRenovacionVisible> = new Set(["will_not_renew", "paid_will_not_renew", "auto_cancel", "will_pause"]);

/** El resumen de las renovaciones de la lista: cada suscripción una vez (dos invitaciones pueden casar con la misma). PURA. */
export function resumirRenovaciones(renovaciones: readonly (RenovacionDeLaInvitacion | null)[]): ResumenDeRenovaciones {
  const vistas = new Set<string>();
  const r: ResumenDeRenovaciones = { seRenovaran: 0, importeCentimos: 0, sinImporte: 0, noSeRenovaran: 0, cobroPendiente: 0 };
  for (const x of renovaciones) {
    if (!x?.suscripcion || vistas.has(x.suscripcion)) continue;
    vistas.add(x.suscripcion);
    if (SE_RENUEVAN.has(x.estado)) {
      r.seRenovaran++;
      if (x.importeCentimos === null) r.sinImporte++;
      else r.importeCentimos += x.importeCentimos;
    } else if (NO_SE_RENUEVAN.has(x.estado)) {
      r.noSeRenovaran++;
    } else if (x.estado === "payment_pending") {
      r.cobroPendiente++;
    }
  }
  return r;
}

// ── Lo que se pinta y lo que se exporta ──────────────────────────────────────

/** Lo que cruza al componente de la lista: fechas e importe ya formateados en el idioma de la página. */
export interface RenovacionVisible {
  estado: EstadoDeRenovacionVisible;
  /** La fecha de la línea: la de la renovación o la factura, la del final, o la de cuando terminó. "" si no hay. */
  fecha: string;
  /** Cuándo pidió la baja (will_not_renew, paid_will_not_renew). "" si Stripe no lo dice. */
  pedidaEl: string;
  /** El importe de la renovación. "" si no se conoce. */
  importe: string;
  /** El `status` de Stripe (para «otro estado»). */
  estadoEnStripe: string;
}

/** El resumen, con la suma ya formateada. */
export interface ResumenVisible extends Omit<ResumenDeRenovaciones, "importeCentimos"> {
  importe: string;
  /** Si Stripe tiene más suscripciones del programa de las que se leen, cuántas se leyeron (la nota del histórico); si no, `null`. */
  tope: number | null;
}

/** El resumen que se pinta: las cifras, la suma formateada y, si la lectura se quedó en el tope, el tope. */
export function resumenVisible(r: ResumenDeRenovaciones, completo: boolean, importe: (centimos: number) => string): ResumenVisible {
  const { importeCentimos, ...cifras } = r;
  return { ...cifras, importe: importe(importeCentimos), tope: completo ? null : HISTORIAL.maxSuscripciones };
}

/** La fecha que acompaña a cada estado. */
function fechaDeLaLinea(r: RenovacionDeLaInvitacion): number | null {
  switch (r.estado) {
    case "renews":
    case "paid":
    case "invoice":
      return r.renuevaEl;
    case "will_not_renew":
    case "paid_will_not_renew":
    case "auto_cancel":
    case "will_pause":
      return r.terminaEl;
    case "ended":
      return r.terminadaEl;
    default:
      return null;
  }
}

export function renovacionVisible(
  r: RenovacionDeLaInvitacion,
  fecha: (unixS: number) => string,
  importe: (centimos: number) => string,
): RenovacionVisible {
  const f = fechaDeLaLinea(r);
  return {
    estado: r.estado,
    fecha: f === null ? "" : fecha(f),
    pedidaEl: r.bajaPedidaEl === null ? "" : fecha(r.bajaPedidaEl),
    importe: r.importeCentimos === null ? "" : importe(r.importeCentimos),
    estadoEnStripe: r.estadoEnStripe ?? "",
  };
}

/** Las cuatro columnas que el CSV de invitaciones añade (claves estables en inglés, fechas ISO en UTC). */
export const COLUMNAS_CSV_DE_LA_RENOVACION = ["renewal_status", "renews_on", "renewal_amount_eur", "cancel_requested_on"] as const;

const dia = (s: number | null): string => (s === null ? "" : new Date(s * 1000).toISOString().slice(0, 10));

/**
 * Sus valores: el estado (vacío si la invitación no está activada), la fecha
 * de la renovación y su importe en euros (solo las que se renovarán) y cuándo
 * pidió la baja (solo las que no se renovarán por eso).
 */
export function columnasCsvDeLaRenovacion(r: RenovacionDeLaInvitacion | null): [string, string, string, string] {
  if (!r) return ["", "", "", ""];
  const renueva = SE_RENUEVAN.has(r.estado);
  const baja = r.estado === "will_not_renew" || r.estado === "paid_will_not_renew";
  return [
    r.estado,
    renueva ? dia(r.renuevaEl) : "",
    renueva && r.importeCentimos !== null ? (r.importeCentimos / 100).toFixed(2) : "",
    baja ? dia(r.bajaPedidaEl) : "",
  ];
}

// ── La lectura de Stripe ─────────────────────────────────────────────────────

/** Lo que este módulo usa de Stripe: la búsqueda y la lectura de un Price. SOLO LECTURAS. */
export interface StripeDeLaConsola extends Pick<StripeDelHistorial, "subscriptions"> {
  prices: {
    retrieve(id: string, params?: Stripe.PriceRetrieveParams, options?: Stripe.RequestOptions): Promise<Stripe.Price>;
  };
}

/** Los Prices ya leídos con sus tramos. En Stripe el importe de un Price no cambia: se pueden guardar. */
const PRECIOS_EN_MEMORIA = new Map<string, Stripe.Price>();

const OPCIONES_DEL_PRECIO: Stripe.RequestOptions = { timeout: RENOVACION.tiempoMaximoMs, maxNetworkRetries: RENOVACION.reintentos };

/**
 * Los Prices escalonados (Team) de las suscripciones que se renuevan, con sus
 * tramos: la búsqueda no los trae. Una lectura por Price distinto que no esté
 * ya en memoria, hasta `RENOVACION.maxPrecios`. Si una falla, ese importe se
 * queda sin cifra; nada más.
 */
export async function preciosConTramos(
  stripe: Pick<StripeDeLaConsola, "prices">,
  subs: readonly Stripe.Subscription[],
  memoria: Map<string, Stripe.Price> = PRECIOS_EN_MEMORIA,
): Promise<Map<string, Stripe.Price>> {
  const ids = new Set<string>();
  for (const sub of subs) {
    if (sub.status !== "trialing" && sub.status !== "active") continue;
    const lineas = sub.items?.data ?? [];
    const precio = lineas.length === 1 ? lineas[0]!.price : null;
    if (precio?.id && precio.billing_scheme === "tiered" && !precio.tiers) ids.add(precio.id);
  }
  const precios = new Map<string, Stripe.Price>();
  const pendientes: string[] = [];
  for (const id of ids) {
    const guardado = memoria.get(id);
    if (guardado) precios.set(id, guardado);
    else if (pendientes.length < RENOVACION.maxPrecios) pendientes.push(id);
  }
  const leidos = await Promise.allSettled(pendientes.map((id) => stripe.prices.retrieve(id, { expand: ["tiers"] }, OPCIONES_DEL_PRECIO)));
  leidos.forEach((r, i) => {
    if (r.status !== "fulfilled" || !Array.isArray(r.value?.tiers)) return;
    const id = pendientes[i]!;
    precios.set(id, r.value);
    if (memoria.size < RENOVACION.maxPreciosEnMemoria) memoria.set(id, r.value);
  });
  return precios;
}

function errorDePlazo(): Error {
  return Object.assign(new Error("renovacion: plazo agotado"), { type: "PlazoAgotado" });
}

/**
 * UNA lectura de Stripe para toda la página: las suscripciones del programa
 * (la búsqueda del histórico) y los tramos de sus Prices. Si la búsqueda
 * falla o no acaba en `plazoMs`, LANZA (la página dice que no pudo leer
 * Stripe); si fallan los Prices, solo faltan los importes.
 */
export async function leerElProgramaEnStripe(
  stripe: StripeDeLaConsola,
  ahoraMs: number,
  opciones: { plazoMs?: number; memoria?: Map<string, Stripe.Price> } = {},
): Promise<ProgramaEnStripe> {
  const control = new AbortController();
  const corte = new Promise<never>((_, rechazar) => {
    control.signal.addEventListener("abort", () => rechazar(errorDePlazo()), { once: true });
  });
  corte.catch(() => {});
  const reloj = setTimeout(() => control.abort(), opciones.plazoMs ?? RENOVACION.plazoTotalMs);
  try {
    const { subs, completo } = await Promise.race([leerSuscripcionesDelPrograma(stripe, HISTORIAL.maxSuscripciones, control.signal), corte]);
    let precios: Map<string, Stripe.Price>;
    try {
      precios = await Promise.race([preciosConTramos(stripe, subs, opciones.memoria), corte]);
    } catch {
      precios = new Map();
    }
    return programaDesdeSuscripciones(subs, completo, ahoraMs, precios);
  } finally {
    clearTimeout(reloj);
  }
}
