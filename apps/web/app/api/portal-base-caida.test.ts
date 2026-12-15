import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * EL PORTAL DE FACTURACIÓN CON LA BASE CAÍDA (app-H7, 15-12-2026). La lectura
 * de `stripe_customer_id` miraba solo `data` (supabase-js no lanza), así que un
 * fallo de la base respondía 409 «No subscription to manage yet.» a quien SÍ
 * paga, justo cuando venía a arreglar su tarjeta. Y `resolverOrgSiExiste`
 * lanza sin `catch`: un 500 sin alerta. Ahora los dos: 503 «Try again in a
 * moment.» y alerta crítica con límite. El 409 se queda para quien de verdad
 * no tiene nada que gestionar.
 */

const ORG = "99999999-9999-4999-8999-999999999999";

const estado = vi.hoisted(() => ({
  resolverLanza: false,
  org: { orgId: "99999999-9999-4999-8999-999999999999", role: "owner" } as { orgId: string; role: string } | null,
  lectura: { data: { stripe_customer_id: "cus_1" }, error: null } as { data: unknown; error: unknown },
  sesiones: 0,
  alertas: [] as { nivel: string; asunto: string; limite?: { clave: string } }[],
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: "u1", email: "yo@example.com" } } }) } }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => {
      const q: Record<string, unknown> = { select: () => q, eq: () => q, maybeSingle: async () => estado.lectura };
      return q;
    },
  }),
}));
vi.mock("@/lib/org/resolver", () => ({
  resolverOrgSiExiste: async () => {
    if (estado.resolverLanza) throw { code: "08006", message: "connection failure" };
    return estado.org;
  },
}));
vi.mock("@/lib/stripe/env", () => ({ billingFullyConfigured: true }));
vi.mock("@/lib/stripe/client", () => ({
  getStripe: () => ({
    subscriptions: { list: async () => ({ data: [] }) },
    billingPortal: { sessions: { create: async () => ((estado.sesiones += 1), { url: "https://billing.stripe.com/x" }) } },
  }),
}));
vi.mock("@/lib/observabilidad/alerta", () => ({
  alertar: async (a: (typeof estado.alertas)[number]) => {
    estado.alertas.push(a);
  },
}));

async function pedir() {
  const { POST } = await import("./stripe/portal/route");
  const res = await POST(new Request("https://app.untwice.com/api/stripe/portal", { method: "POST", body: "{}" }));
  return { status: res.status, cuerpo: (await res.json()) as Record<string, unknown> };
}

beforeEach(() => {
  estado.resolverLanza = false;
  estado.org = { orgId: ORG, role: "owner" };
  estado.lectura = { data: { stripe_customer_id: "cus_1" }, error: null };
  estado.sesiones = 0;
  estado.alertas.length = 0;
  vi.spyOn(console, "error").mockImplementation(() => {});
  delete process.env.STRIPE_PORTAL_CONFIGURATION_ID_OFERTA;
  delete process.env.STRIPE_PORTAL_CONFIGURATION_ID_STARTUPS;
  delete process.env.BVSALA_STARTUPS;
});

describe("/api/stripe/portal con la base caída", () => {
  it("referencia: con su cliente de Stripe, abre el portal (200) sin alertas", async () => {
    const r = await pedir();
    expect(r.status).toBe(200);
    expect(estado.sesiones).toBe(1);
    expect(estado.alertas).toEqual([]);
  });

  it("⛔ la lectura de stripe_customer_id FALLA: 503 «reintenta» (no el 409 «no hay suscripción») y alerta crítica con límite", async () => {
    estado.lectura = { data: null, error: { code: "08006", message: "connection failure" } };
    const r = await pedir();
    expect(r.status).toBe(503);
    // Con `code: "reintentar"`: el panel lo traduce en vez de enseñar el inglés
    // (dashboard/components/errores-de-facturacion.test.ts).
    expect(r.cuerpo).toEqual({ error: "Could not open the billing portal. Try again in a moment.", code: "reintentar" });
    expect(estado.sesiones).toBe(0);
    expect(estado.alertas).toHaveLength(1);
    expect(estado.alertas[0]).toMatchObject({ nivel: "critico", limite: { clave: "stripe-portal:base" } });
  });

  it("⛔ resolverOrgSiExiste LANZA (antes, un 500 sin alerta): 503 y alerta", async () => {
    estado.resolverLanza = true;
    const r = await pedir();
    expect(r.status).toBe(503);
    expect(r.cuerpo).toMatchObject({ code: "reintentar" });
    expect(estado.alertas).toHaveLength(1);
  });

  it("sin organización, o sin cliente de Stripe de verdad: el 409 de siempre, sin alerta", async () => {
    estado.lectura = { data: { stripe_customer_id: null }, error: null };
    expect((await pedir()).status).toBe(409);
    estado.org = null;
    expect((await pedir()).status).toBe(409);
    expect(estado.alertas).toEqual([]);
  });
});
