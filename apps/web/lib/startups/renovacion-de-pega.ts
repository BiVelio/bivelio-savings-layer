import type Stripe from "stripe";

/**
 * STRIPE DE PEGA PARA LAS PRUEBAS DE LA RENOVACIÓN (lib/startups/renovacion.ts):
 * una suscripción del programa con la forma documentada de Stripe (cliente
 * expandido, una línea con el Price de Team anual tal como lo trae la
 * búsqueda, sin tramos) y el mismo Price leído con sus tramos. Datos de
 * ejemplo; nunca lo importa el código de producción y nada sale de aquí.
 */

export const S = (iso: string): number => Math.floor(Date.parse(iso) / 1000);

/** El final del año gratis: las 23:59:59 UTC de su día. */
export const FIN_DEL_ANO_GRATIS = S("2027-12-13T23:59:59Z");

export const PRECIO_DE_TEAM = "price_team_anual_de_pega";

/** El Price de Team anual como lo trae la búsqueda: escalonado y SIN `tiers`. */
export const precioDeLaBusqueda = (o: Record<string, unknown> = {}) =>
  ({
    id: PRECIO_DE_TEAM,
    object: "price",
    currency: "eur",
    billing_scheme: "tiered",
    tiers_mode: "graduated",
    unit_amount: null,
    transform_quantity: null,
    recurring: { interval: "year", interval_count: 1 },
    ...o,
  }) as unknown as Stripe.Price;

/** El mismo Price leído con `expand: ["tiers"]`: 10 asientos por la cuota fija y cada uno más aparte. */
export const precioConTramos = (o: Record<string, unknown> = {}) =>
  ({
    ...precioDeLaBusqueda(),
    tiers: [
      { up_to: 10, flat_amount: 129_000, unit_amount: 0 },
      { up_to: null, flat_amount: null, unit_amount: 12_000 },
    ],
    ...o,
  }) as unknown as Stripe.Price;

export const clienteDePega = (o: Record<string, unknown> = {}) =>
  ({
    id: "cus_de_pega",
    object: "customer",
    name: "Acme SL",
    email: "ana@acme.io",
    default_source: null,
    invoice_settings: { default_payment_method: null },
    ...o,
  }) as unknown as Stripe.Customer;

/**
 * Una suscripción del programa en su año gratis, con tarjeta y sin baja:
 * se renovará. Cada prueba cambia lo que necesita.
 */
export const suscripcionDePega = (o: Partial<Record<keyof Stripe.Subscription, unknown>> = {}) =>
  ({
    id: "sub_acme",
    object: "subscription",
    status: "trialing",
    livemode: true,
    created: S("2026-12-13T10:00:00Z"),
    trial_end: FIN_DEL_ANO_GRATIS,
    trial_settings: { end_behavior: { missing_payment_method: "cancel" } },
    ended_at: null,
    cancel_at: null,
    cancel_at_period_end: false,
    canceled_at: null,
    cancellation_details: { comment: null, feedback: null, reason: null },
    default_payment_method: "pm_de_pega",
    default_source: null,
    latest_invoice: { id: "in_0", object: "invoice", status: "paid", amount_due: 0, amount_paid: 0 },
    discounts: [],
    automatic_tax: { enabled: false },
    default_tax_rates: [],
    customer: clienteDePega(),
    items: {
      object: "list",
      data: [{ id: "si_1", quantity: 10, current_period_end: FIN_DEL_ANO_GRATIS, discounts: [], tax_rates: [], price: precioDeLaBusqueda() }],
    },
    metadata: { programa: "startups", socio: "p99", dominio: "acme.io", vale_id: "consola_AAAAAAAAAAAAAAAAAAAAAA" },
    ...o,
  }) as unknown as Stripe.Subscription;

/**
 * La cancelación del portal con la facturación FLEXIBLE: Stripe pone
 * `cancel_at` en el final del año gratis y deja `cancel_at_period_end` en
 * `false` (el caso que vio el CEO el 13-12-2026).
 */
export const canceladaEnElPortal = (pedidaEl: number, o: Partial<Record<keyof Stripe.Subscription, unknown>> = {}) =>
  suscripcionDePega({ cancel_at: FIN_DEL_ANO_GRATIS, cancel_at_period_end: false, canceled_at: pedidaEl, ...o });
