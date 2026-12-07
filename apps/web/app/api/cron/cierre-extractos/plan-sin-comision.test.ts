import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * GET /api/cron/cierre-extractos · PRO Y EQUIPO NUNCA, TAMBIÉN EL MES EN QUE
 * CANCELAN O DEJAN DE PAGAR (LICENSE-CLOUD §6(b) y el precio publicado: «Pro and
 * Team never carry it; their statement shows the commission that would have
 * applied only as a reference»).
 *
 * Hasta aquí el cierre solo daba cargo 0 al Pro o Equipo VIVO a las 05:00 del
 * día 1. Un Pro cancelado a mitad de mes o un Equipo `unpaid` se sellaba CON
 * cargo: la tercera verja de facturar-extractos paraba la factura, pero el
 * extracto inmutable le enseñaba una comisión «pendiente» que nadie le iba a
 * cobrar. Ahora se sella a 0, con la comisión de referencia. Lo que no deja
 * ninguna duda, y nada más:
 *
 *  · PRO_CANCELADO, EQUIPO_IMPAGADO      — cargo 0, exento;
 *  · EX_INMEDIATA_PRO — comisión cancelada de inmediato en octubre (ciclo
 *                       pagado hasta el 10-11) y Pro cancelado en noviembre:
 *                       cargo 0, exento;
 *  · LEGADO           — comisión viva: el cargo de siempre;
 *  · MIXTA            — comisión hasta el 10-11 y Pro después: SIN CAMBIOS
 *                       (el mes mixto es decisión del dueño);
 *  · RARA             — un Price que no está en ninguna lista: SIN CAMBIOS;
 *  · SIN_SUSCRIPCION  — Enterprise o piloto a mano: SIN CAMBIOS.
 *
 * Y lo que la revisión de Fable encontró que el sello a 0 no puede tragarse,
 * porque es inmutable y sin alerta: se sella CON cargo, como en main, y la
 * tercera verja lo para con su alerta para revisarlo a mano.
 *  · COMISION_RANCIA   — comisión VIVA (active, past_due o unpaid) con el
 *                        current_period_end rancio en la base, y Pro cancelado;
 *  · COMISION_ILEGIBLE — comisión con current_period_end ilegible, y Pro
 *                        cancelado;
 *  · CHECKOUT_ABANDONADO — Enterprise o piloto con solo un checkout de Pro que
 *                        nunca se pagó (incomplete);
 *  · EX_COMISION_VIEJA — solo una comisión cancelada hace meses.
 *
 * Y un Pro o Equipo que NO llega al período no dice nada de él (segunda
 * revisión de Fable): con ahorro medido en noviembre se sella CON cargo, como
 * en main, y la tercera verja deja su alerta.
 *  · PRO_CANCELADO_EN_JUNIO   — Pro cancelado en junio;
 *  · EX_COMISION_PRO_JUNIO    — comisión de junio y Pro cancelado en junio;
 *  · EQUIPO_IMPAGADO_DE_JUNIO — Equipo impagado con su ciclo parado en junio.
 */

const PRO_CANCELADO = "11111111-1111-4111-8111-111111111111";
const EQUIPO_IMPAGADO = "22222222-2222-4222-8222-222222222222";
const EX_INMEDIATA_PRO = "33333333-3333-4333-8333-333333333333";
const LEGADO = "44444444-4444-4444-8444-444444444444";
const MIXTA = "55555555-5555-4555-8555-555555555555";
const RARA = "66666666-6666-4666-8666-666666666666";
const SIN_SUSCRIPCION = "77777777-7777-4777-8777-777777777777";
const COMISION_RANCIA_ACTIVA = "88888888-8888-4888-8888-888888888881";
const COMISION_RANCIA_PAST_DUE = "88888888-8888-4888-8888-888888888882";
const COMISION_RANCIA_UNPAID = "88888888-8888-4888-8888-888888888883";
const COMISION_ILEGIBLE = "88888888-8888-4888-8888-888888888884";
const CHECKOUT_ABANDONADO = "99999999-9999-4999-8999-999999999991";
const EX_COMISION_VIEJA = "99999999-9999-4999-8999-999999999992";
const PRO_CANCELADO_EN_JUNIO = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
const EX_COMISION_PRO_JUNIO = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2";
const EQUIPO_IMPAGADO_DE_JUNIO = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3";
const SIN_PLAN_EN_EL_PERIODO = [PRO_CANCELADO_EN_JUNIO, EX_COMISION_PRO_JUNIO, EQUIPO_IMPAGADO_DE_JUNIO];
const CON_DUDA = [COMISION_RANCIA_ACTIVA, COMISION_RANCIA_PAST_DUE, COMISION_RANCIA_UNPAID, COMISION_ILEGIBLE, CHECKOUT_ABANDONADO, EX_COMISION_VIEJA, ...SIN_PLAN_EN_EL_PERIODO];
const TODAS = [PRO_CANCELADO, EQUIPO_IMPAGADO, EX_INMEDIATA_PRO, LEGADO, MIXTA, RARA, SIN_SUSCRIPCION, ...CON_DUDA];

const uso = (org_id: string) => ({
  org_id,
  day: "2026-11-10",
  requests: 5000,
  baseline_cost: 4000,
  actual_cost: 1000,
  measured_requests: 5000,
  measured_baseline_cost: 4000,
  measured_actual_cost: 1000,
  reference_requests: 0,
  reference_baseline_cost: 0,
  reference_actual_cost: 0,
});

const COMISION = "price_comision_antiguo";
const PRO = "price_pro_m";
const EQUIPO = "price_team_m";

const SUSCRIPCIONES = [
  { id: "s1", org_id: PRO_CANCELADO, price_id: PRO, status: "canceled", canceled_at: "2026-11-20T10:00:00Z", current_period_end: "2026-11-25T08:00:00Z", last_event_at: "2026-11-20T10:00:01Z" },
  { id: "s2", org_id: EQUIPO_IMPAGADO, price_id: EQUIPO, status: "unpaid", canceled_at: null, current_period_end: "2026-11-15T08:00:00Z", last_event_at: "2026-11-15T08:00:01Z" },
  { id: "s3", org_id: EX_INMEDIATA_PRO, price_id: COMISION, status: "canceled", canceled_at: "2026-10-25T08:00:00Z", current_period_end: "2026-11-10T09:00:00Z", last_event_at: "2026-10-25T08:00:01Z" },
  { id: "s4", org_id: EX_INMEDIATA_PRO, price_id: PRO, status: "canceled", canceled_at: "2026-11-20T10:00:00Z", current_period_end: "2026-11-25T08:05:00Z", last_event_at: "2026-11-20T10:00:01Z" },
  { id: "s5", org_id: LEGADO, price_id: COMISION, status: "active", canceled_at: null, current_period_end: "2026-12-03T09:00:00Z", last_event_at: "2026-11-03T09:00:01Z" },
  { id: "s6", org_id: MIXTA, price_id: COMISION, status: "canceled", canceled_at: "2026-10-25T08:00:00Z", current_period_end: "2026-11-10T09:00:00Z", last_event_at: "2026-11-10T09:00:02Z" },
  { id: "s7", org_id: MIXTA, price_id: PRO, status: "canceled", canceled_at: "2026-11-20T10:00:00Z", current_period_end: "2026-12-10T09:05:00Z", last_event_at: "2026-11-20T10:00:01Z" },
  { id: "s8", org_id: RARA, price_id: PRO, status: "canceled", canceled_at: "2026-11-20T10:00:00Z", current_period_end: "2026-11-25T08:00:00Z", last_event_at: "2026-11-20T10:00:01Z" },
  { id: "s9", org_id: RARA, price_id: "price_hecho_a_mano", status: "active", canceled_at: null, current_period_end: "2026-12-01T00:00:00Z", last_event_at: "2026-11-01T00:00:01Z" },
  ...[
    { org_id: COMISION_RANCIA_ACTIVA, status: "active" },
    { org_id: COMISION_RANCIA_PAST_DUE, status: "past_due" },
    { org_id: COMISION_RANCIA_UNPAID, status: "unpaid" },
  ].flatMap(({ org_id, status }, i) => [
    { id: `s10-${i}`, org_id, price_id: COMISION, status, canceled_at: null, current_period_end: "2026-10-15T09:00:00Z", last_event_at: "2026-09-15T09:00:01Z" },
    { id: `s11-${i}`, org_id, price_id: PRO, status: "canceled", canceled_at: "2026-11-20T10:00:00Z", current_period_end: "2026-11-25T08:00:00Z", last_event_at: "2026-11-20T10:00:01Z" },
  ]),
  { id: "s12", org_id: COMISION_ILEGIBLE, price_id: COMISION, status: "canceled", canceled_at: "2026-09-01T00:00:00Z", current_period_end: "no-es-una-fecha", last_event_at: "2026-09-01T00:00:01Z" },
  { id: "s13", org_id: COMISION_ILEGIBLE, price_id: PRO, status: "canceled", canceled_at: "2026-11-20T10:00:00Z", current_period_end: "2026-11-25T08:00:00Z", last_event_at: "2026-11-20T10:00:01Z" },
  { id: "s14", org_id: CHECKOUT_ABANDONADO, price_id: PRO, status: "incomplete", canceled_at: null, current_period_end: "2026-11-30T08:00:00Z", last_event_at: "2026-10-30T08:00:01Z" },
  { id: "s15", org_id: EX_COMISION_VIEJA, price_id: COMISION, status: "canceled", canceled_at: "2026-05-10T08:00:00Z", current_period_end: "2026-06-01T00:00:00Z", last_event_at: "2026-06-01T00:00:01Z" },
  { id: "s16", org_id: PRO_CANCELADO_EN_JUNIO, price_id: PRO, status: "canceled", canceled_at: "2026-06-15T10:00:00Z", current_period_end: "2026-07-10T09:00:00Z", last_event_at: "2026-06-15T10:00:01Z" },
  { id: "s17", org_id: EX_COMISION_PRO_JUNIO, price_id: COMISION, status: "canceled", canceled_at: "2026-06-02T08:00:00Z", current_period_end: "2026-06-10T09:00:00Z", last_event_at: "2026-06-02T08:00:01Z" },
  { id: "s18", org_id: EX_COMISION_PRO_JUNIO, price_id: PRO, status: "canceled", canceled_at: "2026-06-20T10:00:00Z", current_period_end: "2026-07-02T09:00:00Z", last_event_at: "2026-06-20T10:00:01Z" },
  { id: "s19", org_id: EQUIPO_IMPAGADO_DE_JUNIO, price_id: EQUIPO, status: "unpaid", canceled_at: null, current_period_end: "2026-06-15T08:00:00Z", last_event_at: "2026-06-15T08:00:01Z" },
];

let upsert: Array<Record<string, unknown>> | null = null;
let fallarSuscripciones = false;

function builder(tabla: string) {
  const filtros: Record<string, unknown> = {};
  const b: Record<string, unknown> = {};
  const encadenar = () => b;
  Object.assign(b, {
    select: encadenar,
    eq: (col: string, v: unknown) => {
      filtros[col] = v;
      return b;
    },
    in: (col: string, v: unknown) => {
      filtros[`in:${col}`] = v;
      return b;
    },
    gte: encadenar,
    lt: encadenar,
    order: encadenar,
    limit: encadenar,
    range: async () => {
      if (tabla === "usage_daily") return { data: TODAS.map(uso), error: null };
      if (tabla === "organizations") return { data: [], error: null };
      if (tabla === "licenses") return { data: [], error: null };
      if (tabla === "subscriptions") {
        if (fallarSuscripciones) return { data: null, error: { message: "boom" } };
        const estados = filtros["in:status"] as string[] | undefined;
        const precios = filtros["in:price_id"] as string[] | undefined;
        return {
          data: SUSCRIPCIONES.filter((s) => (!estados || estados.includes(s.status)) && (!precios || precios.includes(s.price_id))),
          error: null,
        };
      }
      return { data: [], error: null };
    },
    maybeSingle: async () => ({ data: { day: "2026-08-01" }, error: null }),
    upsert: async (filas: Array<Record<string, unknown>>) => {
      upsert = filas;
      return { error: null, count: filas.length };
    },
  });
  return b;
}

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ schema: () => ({ from: (t: string) => builder(t) }) }),
}));
vi.mock("@/lib/billing/fx", () => ({ obtenerFxCierre: async () => ({ eurPorUsd: 0.9, fuente: "BCE (test)" }) }));
vi.mock("@/lib/observabilidad/alerta", () => ({ alertar: async () => {} }));
vi.mock("@/lib/stripe/env", () => ({
  preciosSinComision: () => ({ pro: ["price_pro_m"], equipo: ["price_team_m"] }),
  STRIPE_PRICE_ID_MONTHLY: "price_comision_antiguo",
  STRIPE_PRICE_ID_YEARLY: "",
}));

import { GET } from "./route";

const peticion = () =>
  new Request("https://savings.bivelio.com/api/cron/cierre-extractos?periodo=2026-11", {
    headers: { authorization: "Bearer secreto-de-prueba" },
  });

beforeEach(() => {
  vi.stubEnv("CRON_SECRET", "secreto-de-prueba");
  vi.stubEnv("STRIPE_PRICE_IDS_EXTRA", "");
  upsert = null;
  fallarSuscripciones = false;
});
afterEach(() => vi.unstubAllEnvs());

const fila = (org: string) => upsert!.find((f) => f["org_id"] === org)!;

describe("cierre-extractos · Pro y Equipo no vivos se sellan a 0", () => {
  it("⛔ Pro cancelado a mitad de mes y Equipo impagado: cargo 0, exento, con la comisión de referencia en el extracto", async () => {
    const res = await GET(peticion());
    expect(res.status).toBe(200);
    for (const org of [PRO_CANCELADO, EQUIPO_IMPAGADO]) {
      expect(fila(org), org).toMatchObject({ es_exento: true, cargo_eur: 0 });
      expect(Number(fila(org)["comision_eur"]), org).toBeGreaterThan(0);
    }
  });

  it("⛔ ex-comisión cancelada de inmediato en octubre + Pro cancelado en noviembre: noviembre a 0", async () => {
    await GET(peticion());
    expect(fila(EX_INMEDIATA_PRO)).toMatchObject({ es_exento: true, cargo_eur: 0 });
  });

  it("la modalidad con comisión NO cambia: el cargo de siempre", async () => {
    await GET(peticion());
    expect(fila(LEGADO)["es_exento"]).toBe(false);
    expect(Number(fila(LEGADO)["cargo_eur"])).toBeGreaterThan(0);
  });

  it("lo que deja duda NO cambia: mes mixto, Price sin listar y sin suscripción se sellan como antes", async () => {
    await GET(peticion());
    for (const org of [MIXTA, RARA, SIN_SUSCRIPCION]) {
      expect(fila(org)["es_exento"], org).toBe(false);
      expect(fila(org)["cargo_eur"], org).toBe(fila(LEGADO)["cargo_eur"]);
    }
  });

  it("⛔ comisión viva con fecha rancia (active, past_due, unpaid) o ilegible: se sella CON cargo, como en main", async () => {
    await GET(peticion());
    for (const org of [COMISION_RANCIA_ACTIVA, COMISION_RANCIA_PAST_DUE, COMISION_RANCIA_UNPAID, COMISION_ILEGIBLE]) {
      expect(fila(org)["es_exento"], org).toBe(false);
      expect(fila(org)["cargo_eur"], org).toBe(fila(LEGADO)["cargo_eur"]);
    }
  });

  it("⛔ sin un Pro o Equipo activado (checkout de Pro abandonado, o solo una comisión cancelada hace meses): CON cargo, como en main", async () => {
    await GET(peticion());
    for (const org of [CHECKOUT_ABANDONADO, EX_COMISION_VIEJA]) {
      expect(fila(org)["es_exento"], org).toBe(false);
      expect(fila(org)["cargo_eur"], org).toBe(fila(LEGADO)["cargo_eur"]);
    }
  });

  it("⛔ un Pro o Equipo que terminó ANTES del período (cancelado en junio, ex-comisión y Pro de junio, Equipo impagado desde junio): CON cargo, como en main", async () => {
    await GET(peticion());
    for (const org of SIN_PLAN_EN_EL_PERIODO) {
      expect(fila(org)["es_exento"], org).toBe(false);
      expect(fila(org)["cargo_eur"], org).toBe(fila(LEGADO)["cargo_eur"]);
    }
  });

  it("FALLA CERRADO: si las suscripciones no se pueden leer, el cierre se aplaza (500) y no sella nada", async () => {
    fallarSuscripciones = true;
    const res = await GET(peticion());
    expect(res.status).toBe(500);
    expect(upsert).toBeNull();
  });
});
