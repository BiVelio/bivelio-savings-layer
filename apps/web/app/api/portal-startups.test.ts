import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * EL PORTAL DURANTE EL AÑO GRATIS (UnTwice for Startups).
 *
 * Una suscripción en prueba con `programa=startups` abre la configuración
 * «startups» (STRIPE_PORTAL_CONFIGURATION_ID_STARTUPS): tarjeta, facturas y
 * cancelar al final del periodo (que en la prueba es su último día: así se evita
 * la renovación automática, sin cobro), sin cambiar asientos ni precio. Sin esa
 * configuración NO se abre la de por defecto (que deja de 1 a 500 asientos y
 * cambiar de precio): se manda a soporte, que también cancela. Cuando la prueba pasa a `active`, vuelve el portal normal. Con el
 * interruptor apagado los años gratis activos siguen con su portal mientras la
 * configuración esté puesta. Sin programa (producción hoy), nada cambia.
 *
 * Mismo arnés que portal-oferta.test.ts; las suscripciones, con la forma del
 * objeto Subscription de Stripe.
 */

const USUARIO = "11111111-1111-1111-1111-111111111111";
const ORG = "99999999-9999-4999-8999-999999999999";
const CLIENTE = "cus_startup";

let subs: Record<string, unknown>[] = [];
let fallaLaLista = false;
let listadas = 0;
let sesiones: Record<string, unknown>[] = [];

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: USUARIO, email: "ana@acme.io" } } }) } }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => {
      const q: Record<string, unknown> = {
        select: () => q,
        eq: () => q,
        maybeSingle: async () => ({ data: { stripe_customer_id: CLIENTE }, error: null }),
      };
      return q;
    },
  }),
}));
vi.mock("@/lib/org/resolver", () => ({ resolverOrgSiExiste: async () => ({ orgId: ORG, role: "owner" }) }));
vi.mock("@/lib/stripe/env", () => ({ billingFullyConfigured: true }));
vi.mock("@/lib/stripe/client", () => ({
  getStripe: () => ({
    subscriptions: {
      list: async ({ customer }: { customer: string }) => {
        listadas += 1;
        if (fallaLaLista) throw new Error("stripe caído");
        return { object: "list", has_more: false, data: customer === CLIENTE ? subs : [] };
      },
    },
    billingPortal: {
      sessions: {
        create: async (args: Record<string, unknown>) => {
          sesiones.push(args);
          return { id: "bps_1", object: "billing_portal.session", url: "https://billing.stripe.com/p/session/x" };
        },
      },
    },
  }),
}));

/** Una suscripción con la forma de Stripe: el año gratis es `trialing` con `trial_end`. */
const suscripcion = (o: Record<string, unknown> = {}) => ({
  id: "sub_1",
  object: "subscription",
  status: "trialing",
  trial_start: Date.parse("2027-01-04T10:00:00Z") / 1000,
  trial_end: Date.parse("2028-01-04T23:59:59Z") / 1000,
  cancel_at_period_end: false,
  metadata: { org_id: ORG, plan: "equipo", programa: "startups", socio: "p01", dominio: "acme.io", vale_id: "vale_id_de_prueba_0001" },
  items: { object: "list", data: [{ id: "si_1", quantity: 10, price: { id: "price_team_anual", recurring: { interval: "year" } } }] },
  ...o,
});

const pedir = async () => {
  const { POST } = await import("./stripe/portal/route");
  const res = await POST(new Request("https://app.untwice.com/api/stripe/portal", { method: "POST", body: "{}" }));
  return { status: res.status, cuerpo: (await res.json()) as Record<string, unknown> };
};

beforeEach(() => {
  subs = [];
  fallaLaLista = false;
  listadas = 0;
  sesiones = [];
  vi.resetModules();
  vi.stubEnv("STRIPE_PORTAL_CONFIGURATION_ID", "bpc_normal");
  vi.stubEnv("STRIPE_PORTAL_CONFIGURATION_ID_OFERTA", "");
  vi.stubEnv("STRIPE_PORTAL_CONFIGURATION_ID_STARTUPS", "bpc_startups");
  vi.stubEnv("BVSALA_STARTUPS", "1");
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("el portal durante el año gratis", () => {
  it("⛔ en prueba y del programa: la configuración «startups» (sin cambio de asientos ni de precio)", async () => {
    subs = [suscripcion()];
    expect((await pedir()).status).toBe(200);
    expect(sesiones[0]!.configuration).toBe("bpc_startups");
  });

  it("⛔ cancelada al final del periodo (= el último día de la prueba, sin cobro): sigue en la configuración «startups»", async () => {
    // Desde el 12-12-2026 el año gratis pide tarjeta y se renueva solo; cancelar
    // en el portal antes del final es como se evita la renovación. Mientras dura
    // la prueba, la suscripción sigue `trialing` (con `cancel_at_period_end`) y
    // su portal sigue sin cambio de asientos ni de precio.
    subs = [suscripcion({ cancel_at_period_end: true, cancel_at: Date.parse("2028-01-04T23:59:59Z") / 1000 })];
    expect((await pedir()).status).toBe(200);
    expect(sesiones[0]!.configuration).toBe("bpc_startups");
  });

  it("⛔ sin STRIPE_PORTAL_CONFIGURATION_ID_STARTUPS NO se abre el de por defecto: 409 a soporte, sin sesión", async () => {
    vi.stubEnv("STRIPE_PORTAL_CONFIGURATION_ID_STARTUPS", "");
    subs = [suscripcion()];
    const r = await pedir();
    expect(r.status).toBe(409);
    expect(r.cuerpo.code).toBe("portal_startups_soporte");
    expect(String(r.cuerpo.error)).toContain("support@bivelio.com");
    // Sin portal propio, también se dice cómo cancelar: por soporte.
    expect(String(r.cuerpo.error)).toContain("To cancel");
    expect(sesiones).toHaveLength(0);
  });

  it("convertida (ya `active`, con tarjeta): vuelve el portal normal", async () => {
    subs = [suscripcion({ status: "active" })];
    await pedir();
    expect(sesiones[0]!.configuration).toBe("bpc_normal");
  });

  it("una prueba que NO es del programa: el portal normal", async () => {
    subs = [suscripcion({ metadata: { org_id: ORG, plan: "equipo" } })];
    await pedir();
    expect(sesiones[0]!.configuration).toBe("bpc_normal");
  });

  it("⛔ con el interruptor APAGADO, los años gratis activos siguen con su portal (la configuración sigue puesta)", async () => {
    vi.stubEnv("BVSALA_STARTUPS", "");
    subs = [suscripcion()];
    await pedir();
    expect(sesiones[0]!.configuration).toBe("bpc_startups");
  });

  it("el programa manda sobre la oferta: una prueba del programa nunca abre la de la oferta", async () => {
    vi.stubEnv("STRIPE_PORTAL_CONFIGURATION_ID_OFERTA", "bpc_oferta");
    subs = [suscripcion({ metadata: { programa: "startups", oferta: "black_friday_2026" } })];
    await pedir();
    expect(sesiones[0]!.configuration).toBe("bpc_startups");
  });

  it("si Stripe no contesta, la más restringida: la de startups", async () => {
    vi.stubEnv("STRIPE_PORTAL_CONFIGURATION_ID_OFERTA", "bpc_oferta");
    fallaLaLista = true;
    expect((await pedir()).status).toBe(200);
    expect(sesiones[0]!.configuration).toBe("bpc_startups");
  });

  it("⛔ si Stripe no contesta, con el programa aprovisionado y SIN la de startups, la de la oferta NO sirve de respaldo: 503", async () => {
    // La de la oferta deja cambiar asientos, y la suscripción que no se ha podido
    // mirar podría ser un año gratis (un alta manual del respaldo B).
    vi.stubEnv("STRIPE_PORTAL_CONFIGURATION_ID_STARTUPS", "");
    vi.stubEnv("STRIPE_PORTAL_CONFIGURATION_ID_OFERTA", "bpc_oferta");
    fallaLaLista = true;
    expect((await pedir()).status).toBe(503);
    expect(sesiones).toHaveLength(0);
  });

  it("si Stripe no contesta, con el programa encendido y sin ninguna restringida: 503 (no se adivina)", async () => {
    vi.stubEnv("STRIPE_PORTAL_CONFIGURATION_ID_STARTUPS", "");
    fallaLaLista = true;
    expect((await pedir()).status).toBe(503);
    expect(sesiones).toHaveLength(0);
  });
});

describe("⛔ sin el programa (producción hoy) el portal es exactamente el de antes", () => {
  beforeEach(() => {
    vi.stubEnv("BVSALA_STARTUPS", "");
    vi.stubEnv("STRIPE_PORTAL_CONFIGURATION_ID_STARTUPS", "");
  });

  it("sin la variable de la oferta, ni siquiera se mira Stripe", async () => {
    subs = [suscripcion()];
    await pedir();
    expect(listadas).toBe(0);
    expect(sesiones[0]!.configuration).toBe("bpc_normal");
  });

  it("con la de la oferta, como siempre: si Stripe no contesta, la de la oferta", async () => {
    vi.stubEnv("STRIPE_PORTAL_CONFIGURATION_ID_OFERTA", "bpc_oferta");
    fallaLaLista = true;
    expect((await pedir()).status).toBe(200);
    expect(sesiones[0]!.configuration).toBe("bpc_oferta");
  });

  it("y una suscripción en prueba con `programa=startups` no cambia nada", async () => {
    vi.stubEnv("STRIPE_PORTAL_CONFIGURATION_ID_OFERTA", "bpc_oferta");
    subs = [suscripcion()];
    await pedir();
    expect(sesiones[0]!.configuration).toBe("bpc_normal");
  });
});
