import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * EL WEBHOOK, SIN CAMBIOS, CON EL AÑO GRATIS (UnTwice for Startups).
 *
 * El mecanismo E no toca el webhook: una prueba de Stripe (`trialing`) ya
 * cuenta como plan de pago. Esta prueba lo FIJA con eventos de la forma de
 * Stripe, para que un cambio futuro del webhook no rompa el programa sin que
 * nadie lo vea:
 *
 *  · `checkout.session.completed` de la sesión del vale (0 €, sin descuento) con
 *    la suscripción en `trialing`, Team anual × 10: licencia de 10 asientos que
 *    caduca al final de la prueba (en las API de 2025-03-31 en adelante, el
 *    `current_period_end` del item ES el `trial_end`), plan `pro`, y la
 *    exención de comisión ni se pone ni se quita;
 *  · `customer.subscription.deleted` al final, si la empresa canceló antes
 *    (o quitó la tarjeta: la red `missing_payment_method=cancel`): plan `free`,
 *    revocación de lo de pago (conservando Measure) y vuelta a Measure;
 *  · de `trialing` a `active` (la renovación automática con la tarjeta que se
 *    pidió al activar, decisión del 12-12-2026): nueva licencia con el periodo
 *    pagado.
 *
 * El arnés es el de webhook-equipo-asientos.test.ts.
 */

const ORG = "33333333-3333-4333-8333-333333333333";
const USUARIO = "44444444-4444-4444-8444-444444444444";
const T = Date.parse("2027-01-04T10:00:00Z") / 1000;
const FIN_DE_LA_PRUEBA = Date.parse("2028-01-04T23:59:59Z") / 1000;

const escrituras: { tabla: string; fila: Record<string, unknown> }[] = [];
function tabla(nombre: string) {
  const q: Record<string, unknown> & { then?: unknown } = {};
  for (const m of ["select", "order", "limit", "eq", "neq", "in", "is", "like", "or"]) q[m] = () => q;
  q.update = (fila: Record<string, unknown>) => (escrituras.push({ tabla: nombre, fila }), q);
  q.insert = (fila: Record<string, unknown>) => (escrituras.push({ tabla: nombre, fila }), q);
  q.upsert = async () => ({ error: null });
  q.maybeSingle = async () => ({
    data: nombre === "subscriptions" ? { id: "fila-1", seats: 10, last_event_at: null, past_due_since: null, status: "trialing", org_id: ORG } : null,
    error: null,
  });
  q.then = (ok: (v: unknown) => unknown) =>
    ok({ data: nombre === "licenses" ? [{ id: "lic-ano-gratis", plan: "pro" }] : [{ id: "fila-1" }], error: null });
  return q;
}
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: (n: string) => tabla(n) }) }));
vi.mock("@/lib/stripe/env", () => ({
  billingFullyConfigured: true,
  priceIdFor: () => "price_legado",
  priceIdForPlan: (p: string, period: string) => (p === "equipo" && period === "yearly" ? "price_team_anual" : "price_otro"),
  preciosSinComision: () => ({ pro: ["price_pro"], equipo: ["price_team_anual"] }),
  STRIPE_SECRET_KEY: "sk_test_falsa",
  STRIPE_WEBHOOK_SECRET: "whsec_falsa",
  STRIPE_PRICE_ID_MONTHLY: "price_legado",
  STRIPE_PRICE_ID_YEARLY: "price_legado_anual",
}));
vi.mock("@/lib/observabilidad/alerta", () => ({ alertar: async () => {} }));

const PROGRAMA = { programa: "startups", socio: "p01", dominio: "acme.io", vale_id: "vale_id_de_prueba_0001", emisor: "22222222-2222-4222-8222-222222222222" };

/** La suscripción del año gratis, con la forma del objeto Subscription de Stripe. */
const suscripcion = (o: Record<string, unknown> = {}, finDelPeriodo = FIN_DE_LA_PRUEBA) => ({
  id: "sub_ano_gratis",
  object: "subscription",
  status: "trialing",
  cancel_at_period_end: false,
  canceled_at: null,
  customer: "cus_startup",
  trial_start: T,
  trial_end: FIN_DE_LA_PRUEBA,
  trial_settings: { end_behavior: { missing_payment_method: "cancel" } },
  metadata: { org_id: ORG, user_id: USUARIO, plan: "equipo", ...PROGRAMA },
  items: {
    object: "list",
    data: [{ id: "si_1", object: "subscription_item", quantity: 10, price: { id: "price_team_anual", recurring: { interval: "year" } }, current_period_start: T, current_period_end: finDelPeriodo }],
  },
  ...o,
});
let enVivo: Record<string, unknown> = suscripcion();
const construirEvento = vi.fn();
vi.mock("@/lib/stripe/client", () => ({
  getStripe: () => ({
    webhooks: { constructEvent: (...a: unknown[]) => construirEvento(...a) },
    subscriptions: { retrieve: async () => enVivo },
    coupons: { retrieve: async () => null },
    customers: { list: async () => ({ data: [] }) },
  }),
}));

let vigente: { jti: string; seats: number; expiresAt: string } | null = null;
const emitir = vi.fn(async (..._a: unknown[]) => ({ jti: "j-nueva", token: "t", expiresAt: 0 }));
const revocarTodas = vi.fn(async (..._a: unknown[]) => ["lic-ano-gratis"]);
const volverAMedir = vi.fn(async (..._a: unknown[]) => ({ resultado: "emitida", jti: "m" }));
vi.mock("@/lib/license/issue", () => ({
  issueLicense: (...a: unknown[]) => emitir(...a),
  supersedeLicense: async () => {},
  currentPaidLicense: async () => vigente,
  currentPaidLicenseJti: async () => vigente?.jti ?? null,
  revokeAllLicenses: (...a: unknown[]) => revocarTodas(...a),
  revokeLicense: async () => {},
}));
vi.mock("@/lib/license/medir", () => ({ volverAMedir: (...a: unknown[]) => volverAMedir(...a) }));

async function enviar(type: string, object: unknown, created = T) {
  construirEvento.mockReturnValueOnce({ id: `evt_${type}_${created}`, type, created, data: { object } });
  const { POST } = await import("./stripe/webhook/route.js");
  return POST(new Request("https://app.untwice.com/api/stripe/webhook", { method: "POST", headers: { "stripe-signature": "x" }, body: "{}" }));
}
const emisiones = () => emitir.mock.calls.map((c) => c[1] as { orgId: string; seats: number; periodEndUnix: number });
const planesEscritos = () => escrituras.filter((e) => e.tabla === "organizations" && "plan" in e.fila).map((e) => e.fila.plan);

// La verja de producto reconoce el Team anual por el entorno (lib/stripe/atribucion.ts).
vi.stubEnv("STRIPE_PRICE_ID_TEAM_YEARLY", "price_team_anual");

beforeEach(() => {
  emitir.mockClear();
  revocarTodas.mockClear();
  volverAMedir.mockClear();
  escrituras.length = 0;
  vigente = null;
  enVivo = suscripcion();
});

describe("el webhook de siempre con el año gratis", () => {
  it("⛔ la sesión del vale completada (0 €, en prueba): licencia de 10 asientos que caduca al final de la prueba, plan pro", async () => {
    const sesion = {
      id: "cs_test_1",
      object: "checkout.session",
      mode: "subscription",
      status: "complete",
      payment_status: "no_payment_required",
      amount_total: 0,
      total_details: { amount_discount: 0, amount_shipping: 0, amount_tax: 0 },
      discounts: [],
      customer: "cus_startup",
      client_reference_id: USUARIO,
      subscription: "sub_ano_gratis",
      metadata: { org_id: ORG, user_id: USUARIO, email: "ana@acme.io", plan: "equipo", ...PROGRAMA },
    };
    const r = await enviar("checkout.session.completed", sesion);
    expect(r.status).toBe(200);
    expect(emisiones()).toEqual([expect.objectContaining({ orgId: ORG, seats: 10, periodEndUnix: FIN_DE_LA_PRUEBA })]);
    expect(planesEscritos()).toContain("pro");
    // La fila de la suscripción guarda la prueba tal cual: estado, asientos y fin.
    const fila = escrituras.filter((e) => e.tabla === "subscriptions").at(-1)!.fila;
    expect(fila).toMatchObject({ status: "trialing", seats: 10, current_period_end: new Date(FIN_DE_LA_PRUEBA * 1000).toISOString() });
    // Ni exención de comisión (no hay cupón) ni se levanta una (no hay cobro).
    expect(escrituras.some((e) => "comision_exenta" in e.fila)).toBe(false);
  });

  it("`customer.subscription.created` en prueba: la misma licencia (red de la primera licencia)", async () => {
    await enviar("customer.subscription.created", enVivo);
    expect(emisiones()).toEqual([expect.objectContaining({ seats: 10, periodEndUnix: FIN_DE_LA_PRUEBA })]);
  });

  it("⛔ al final, cancelada antes o sin tarjeta (`customer.subscription.deleted`): plan free, se revoca lo de pago (Measure se conserva) y vuelve a Measure", async () => {
    vigente = { jti: "lic-ano-gratis", seats: 10, expiresAt: new Date(FIN_DE_LA_PRUEBA * 1000).toISOString() };
    const cancelada = suscripcion({ status: "canceled", canceled_at: FIN_DE_LA_PRUEBA, ended_at: FIN_DE_LA_PRUEBA });
    const r = await enviar("customer.subscription.deleted", cancelada, FIN_DE_LA_PRUEBA + 5);
    expect(r.status).toBe(200);
    expect(planesEscritos()).toContain("free");
    expect(revocarTodas).toHaveBeenCalledTimes(1);
    expect(revocarTodas.mock.calls[0]![1]).toBe(ORG);
    expect(revocarTodas.mock.calls[0]![3]).toMatchObject({ conservarMedir: true, soloEstas: ["lic-ano-gratis"], tambienLasDe: "fila-1" });
    expect(volverAMedir).toHaveBeenCalledTimes(1);
    expect(volverAMedir.mock.calls[0]![1]).toBe(ORG);
    expect(emitir).not.toHaveBeenCalled();
  });

  it("cancelada en el portal en modo flexible (`cancel_at` = fin de la prueba, `cancel_at_period_end` false): la fila dice que no se renovará", async () => {
    enVivo = suscripcion({ cancel_at_period_end: false, cancel_at: FIN_DE_LA_PRUEBA });
    await enviar("customer.subscription.updated", enVivo, T + 60);
    const filas = escrituras.filter((e) => e.tabla === "subscriptions" && "cancel_at_period_end" in e.fila);
    expect(filas.length).toBeGreaterThan(0);
    expect(filas.at(-1)!.fila.cancel_at_period_end).toBe(true);
  });

  it("sin cancelar (`cancel_at` vacío) la fila dice que se renovará; un `cancel_at` posterior al periodo tampoco cuenta", async () => {
    const { cancelaAlFinDelPeriodo } = await import("@/lib/stripe/cancelacion");
    expect(cancelaAlFinDelPeriodo({ cancel_at_period_end: false, cancel_at: null }, FIN_DE_LA_PRUEBA)).toBe(false);
    expect(cancelaAlFinDelPeriodo({ cancel_at_period_end: false, cancel_at: FIN_DE_LA_PRUEBA + 86400 }, FIN_DE_LA_PRUEBA)).toBe(false);
    expect(cancelaAlFinDelPeriodo({ cancel_at_period_end: true, cancel_at: null }, FIN_DE_LA_PRUEBA)).toBe(true);
    expect(cancelaAlFinDelPeriodo({ cancel_at_period_end: false, cancel_at: FIN_DE_LA_PRUEBA }, null)).toBe(false);
  });

  it("la renovación automática, de `trialing` a `active`: nueva licencia hasta el fin del año pagado", async () => {
    const finDelAnoPagado = FIN_DE_LA_PRUEBA + 365 * 86400;
    vigente = { jti: "lic-ano-gratis", seats: 10, expiresAt: new Date(FIN_DE_LA_PRUEBA * 1000).toISOString() };
    enVivo = suscripcion({ status: "active" }, finDelAnoPagado);
    await enviar("customer.subscription.updated", enVivo, FIN_DE_LA_PRUEBA + 5);
    expect(emisiones()).toEqual([expect.objectContaining({ seats: 10, periodEndUnix: finDelAnoPagado })]);
    expect(planesEscritos()).toContain("pro");
  });
});
