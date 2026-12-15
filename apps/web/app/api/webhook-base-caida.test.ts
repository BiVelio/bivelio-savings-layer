import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * EL WEBHOOK DE STRIPE CON LA BASE CAÍDA (app-H7 e I5, 15-12-2026).
 *
 * supabase-js no lanza: devuelve `{ data: null, error }`, también ante un
 * fallo de red. Donde el webhook leía solo `data`, «la base no contesta» se
 * convertía en «no hay fila»: un `return` mudo y un 200 que Stripe no
 * reintenta nunca. Aquí se fija que cada uno de esos sitios responde 503
 * (Stripe reintenta) con una alerta crítica, y que lo que ya se procesó sigue
 * respondiendo 200:
 *
 *  · la comprobación de duplicados (`stripe_events`) y el cliente de la base,
 *    que estaba FUERA del `try` (un 500 sin alerta);
 *  · `invoice.payment_failed`: la lectura de la suscripción (antes, `return`
 *    mudo) y la escritura de `past_due` (antes, auditada como «carrera»);
 *  · el apunte final en `stripe_events`: el evento ya se procesó, 200, pero se
 *    registra y se avisa;
 *  · sin las claves del webhook: 501, ahora con alerta (con límite).
 */

const ORG = "33333333-3333-4333-8333-333333333333";
const T = Date.parse("2027-01-04T10:00:00Z") / 1000;

const base = vi.hoisted(() => ({
  configurado: true,
  sinCliente: false,
  /** `tabla:operación` → el error que devuelve PostgREST. */
  errorEn: {} as Record<string, { code?: string; message: string }>,
  escrituras: [] as { tabla: string; op: string; fila: Record<string, unknown> }[],
  alertas: [] as { nivel: string; asunto: string; detalle?: Record<string, unknown>; limite?: { clave: string } }[],
}));

function tabla(nombre: string) {
  let op = "select";
  const q: Record<string, unknown> & { then?: unknown } = {};
  for (const m of ["select", "order", "limit", "eq", "neq", "in", "is", "like", "or"]) q[m] = () => q;
  q.update = (fila: Record<string, unknown>) => ((op = "update"), base.escrituras.push({ tabla: nombre, op, fila }), q);
  q.insert = (fila: Record<string, unknown>) => ((op = "insert"), base.escrituras.push({ tabla: nombre, op, fila }), q);
  q.upsert = async () => ({ error: null });
  const respuesta = (datos: unknown) => {
    const error = base.errorEn[`${nombre}:${op}`];
    return error ? { data: null, error } : { data: datos, error: null };
  };
  q.maybeSingle = async () =>
    respuesta(nombre === "subscriptions" ? { id: "fila-1", org_id: ORG, status: "active", last_event_at: null, past_due_since: null } : null);
  q.then = (ok: (v: unknown) => unknown) => Promise.resolve(respuesta(nombre === "licenses" ? [] : [{ id: "fila-1" }])).then(ok);
  return q;
}
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => {
    if (base.sinCliente) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not set");
    return { from: (n: string) => tabla(n) };
  },
}));
vi.mock("@/lib/stripe/env", () => ({
  billingFullyConfigured: true,
  priceIdFor: () => "price_legado",
  priceIdForPlan: () => "price_team_anual",
  preciosSinComision: () => ({ pro: ["price_pro"], equipo: ["price_team_anual"] }),
  // Con getters: la prueba «sin claves» las apaga sin recargar el módulo.
  get STRIPE_SECRET_KEY() {
    return base.configurado ? "sk_test_falsa" : "";
  },
  get STRIPE_WEBHOOK_SECRET() {
    return base.configurado ? "whsec_falsa" : "";
  },
  STRIPE_PRICE_ID_MONTHLY: "price_legado",
  STRIPE_PRICE_ID_YEARLY: "price_legado_anual",
}));
vi.mock("@/lib/observabilidad/alerta", () => ({
  alertar: async (a: (typeof base.alertas)[number]) => {
    base.alertas.push(a);
  },
}));

const suscripcion = {
  id: "sub_1",
  object: "subscription",
  status: "past_due",
  metadata: { org_id: ORG },
  items: { object: "list", data: [{ id: "si_1", quantity: 1, price: { id: "price_team_anual" } }] },
};
const construirEvento = vi.fn();
vi.mock("@/lib/stripe/client", () => ({
  getStripe: () => ({
    webhooks: { constructEvent: (...a: unknown[]) => construirEvento(...a) },
    subscriptions: { retrieve: async () => suscripcion },
  }),
}));
vi.mock("@/lib/license/issue", () => ({
  issueLicense: async () => ({ jti: "j", token: "t", expiresAt: 0 }),
  supersedeLicense: async () => {},
  currentPaidLicense: async () => null,
  currentPaidLicenseJti: async () => null,
  revokeAllLicenses: async () => [],
  revokeLicense: async () => {},
}));
vi.stubEnv("STRIPE_PRICE_ID_TEAM_YEARLY", "price_team_anual");

const FACTURA = { id: "in_1", object: "invoice", metadata: {}, parent: { subscription_details: { subscription: "sub_1" } } };

async function enviar(type = "invoice.payment_failed", object: unknown = FACTURA) {
  construirEvento.mockReturnValueOnce({ id: `evt_${type}`, type, created: T, data: { object } });
  const { POST } = await import("./stripe/webhook/route.js");
  const res = await POST(new Request("https://app.untwice.com/api/stripe/webhook", { method: "POST", headers: { "stripe-signature": "x" }, body: "{}" }));
  return { status: res.status, cuerpo: (await res.json()) as Record<string, unknown> };
}
const criticas = () => base.alertas.filter((a) => a.nivel === "critico");
const apuntes = () => base.escrituras.filter((e) => e.tabla === "stripe_events" && e.op === "insert");
const impagos = () => base.escrituras.filter((e) => e.tabla === "subscriptions" && e.op === "update");

beforeEach(() => {
  base.configurado = true;
  base.sinCliente = false;
  base.errorEn = {};
  base.escrituras.length = 0;
  base.alertas.length = 0;
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("el camino feliz, como referencia", () => {
  it("invoice.payment_failed: sella past_due, apunta el evento y 200, sin alertas", async () => {
    const r = await enviar();
    expect(r.status).toBe(200);
    expect(impagos()).toHaveLength(1);
    expect(apuntes()).toHaveLength(1);
    expect(base.alertas).toEqual([]);
  });
});

describe("⛔ la base caída NO es «no hay fila»: 503 (Stripe reintenta) y alerta crítica", () => {
  it("la comprobación de duplicados falla: 503, alerta con límite, y el manejador NI se ejecuta", async () => {
    base.errorEn["stripe_events:select"] = { code: "08006", message: "connection failure" };
    const r = await enviar();
    expect(r.status).toBe(503);
    expect(r.cuerpo).toEqual({ error: "store unavailable" });
    expect(impagos()).toEqual([]);
    expect(apuntes()).toEqual([]);
    expect(criticas()).toHaveLength(1);
    expect(criticas()[0]).toMatchObject({ limite: { clave: "stripe-webhook:base" } });
    expect(criticas()[0]!.detalle).toMatchObject({ eventId: "evt_invoice.payment_failed" });
  });

  it("sin cliente de la base (antes, fuera del `try`: un 500 sin alerta): 503 y alerta", async () => {
    base.sinCliente = true;
    const r = await enviar();
    expect(r.status).toBe(503);
    expect(criticas()).toHaveLength(1);
    expect(String(criticas()[0]!.detalle?.motivo)).toContain("SUPABASE_SERVICE_ROLE_KEY");
  });

  it("invoice.payment_failed: la LECTURA de la suscripción falla (antes, un `return` mudo y 200): 503, sin apuntar el evento", async () => {
    base.errorEn["subscriptions:select"] = { code: "57014", message: "statement timeout" };
    const r = await enviar();
    expect(r.status).toBe(503);
    expect(apuntes()).toEqual([]);
    expect(criticas()).toHaveLength(1);
    expect(criticas()[0]!.asunto).toContain("invoice.payment_failed");
    expect(String(criticas()[0]!.detalle?.motivo)).toContain("lectura de subscriptions");
    // Con límite por tipo de evento: una base que falla a medias no manda un
    // correo crítico por cada evento y por cada reintento de Stripe.
    expect(criticas()[0]).toMatchObject({ limite: { clave: "stripe-webhook:handler:invoice.payment_failed" } });
  });

  it("invoice.payment_failed: la ESCRITURA de past_due falla (antes, auditada como «carrera» y 200): 503", async () => {
    base.errorEn["subscriptions:update"] = { code: "08006", message: "connection failure" };
    const r = await enviar();
    expect(r.status).toBe(503);
    expect(apuntes()).toEqual([]);
    expect(base.escrituras.filter((e) => e.tabla === "billing_audit")).toEqual([]);
    expect(String(criticas()[0]!.detalle?.motivo)).toContain("escritura de past_due");
  });
});

describe("el apunte final en stripe_events", () => {
  it("falla con otro error: el evento YA se procesó, así que 200, pero se registra y se avisa", async () => {
    base.errorEn["stripe_events:insert"] = { code: "08006", message: "connection failure" };
    const r = await enviar();
    expect(r.status).toBe(200);
    expect(impagos()).toHaveLength(1);
    expect(base.alertas).toHaveLength(1);
    expect(base.alertas[0]).toMatchObject({ nivel: "aviso", limite: { clave: "stripe-webhook:apunte" } });
  });

  it("un duplicado concurrente (23505) es benigno: 200 y sin alerta", async () => {
    base.errorEn["stripe_events:insert"] = { code: "23505", message: "duplicate key value violates unique constraint" };
    expect((await enviar()).status).toBe(200);
    expect(base.alertas).toEqual([]);
  });
});

describe("sin las claves del webhook", () => {
  it("501 como siempre, ahora con alerta crítica y límite (la URL es pública)", async () => {
    base.configurado = false;
    construirEvento.mockClear();
    const { POST } = await import("./stripe/webhook/route.js");
    const res = await POST(new Request("https://app.untwice.com/api/stripe/webhook", { method: "POST", body: "{}" }));
    expect(res.status).toBe(501);
    expect(construirEvento).not.toHaveBeenCalled();
    expect(criticas()).toHaveLength(1);
    expect(criticas()[0]).toMatchObject({ limite: { clave: "stripe-webhook:sin-configurar" } });
  });
});
