import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * EL PORTAL Y LA OFERTA BLACK FRIDAY (lib/billing/oferta.ts#portalSinCambioDePrecio).
 *
 * El cupón de la oferta cuenta TIEMPO (6 meses desde el alta), no facturas, y
 * el portal factura en el acto. Si quien entró con la oferta pudiera pasar de
 * mensual a anual dentro de sus 6 meses, la factura anual saldría con el −85 %.
 * Con STRIPE_PORTAL_CONFIGURATION_ID_OFERTA, mientras dura lo rebajado, la ruta
 * abre la configuración sin cambio de precio (solo asientos). Sin la variable,
 * todo como antes.
 */

const USUARIO = "11111111-1111-1111-1111-111111111111";
const ORG = "99999999-9999-4999-8999-999999999999";
const CLIENTE = "cus_oferta";
const ALTA = Date.parse("2026-12-01T10:00:00Z") / 1000;

let subs: Record<string, unknown>[] = [];
let fallaLaLista = false;
let listadas = 0;
let sesiones: Record<string, unknown>[] = [];

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: USUARIO, email: "yo@example.com" } } }) } }),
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
        return { data: customer === CLIENTE ? subs : [] };
      },
    },
    billingPortal: {
      sessions: {
        create: async (args: Record<string, unknown>) => {
          sesiones.push(args);
          return { url: "https://billing.stripe.com/x" };
        },
      },
    },
  }),
}));

const conOferta = (interval: "month" | "year", extra: Record<string, unknown> = {}) => ({
  id: "sub_1",
  status: "active",
  start_date: ALTA,
  metadata: { oferta: "black_friday_2026" },
  items: { data: [{ price: { recurring: { interval } } }] },
  ...extra,
});

const pedir = async () => {
  const { POST } = await import("./stripe/portal/route");
  return POST(new Request("https://savings.bivelio.com/api/stripe/portal", { method: "POST", body: "{}" }));
};

function reloj(iso: string) {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(iso));
}

beforeEach(() => {
  subs = [];
  fallaLaLista = false;
  listadas = 0;
  sesiones = [];
  vi.resetModules();
  vi.stubEnv("STRIPE_PORTAL_CONFIGURATION_ID", "bpc_normal");
  vi.stubEnv("STRIPE_PORTAL_CONFIGURATION_ID_OFERTA", "bpc_oferta");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("el portal de quien entró con la oferta no deja cambiar de precio mientras dura lo rebajado", () => {
  it("⛔ mensual con la oferta, en su 5.º mes: la configuración sin cambio de precio", async () => {
    reloj("2027-04-25T10:00:00Z");
    subs = [conOferta("month")];
    expect((await pedir()).status).toBe(200);
    expect(sesiones[0]!.configuration).toBe("bpc_oferta");
  });

  it("mensual con la oferta, pasados sus 6 meses: la de siempre", async () => {
    reloj("2027-07-01T10:00:00Z");
    subs = [conOferta("month")];
    await pedir();
    expect(sesiones[0]!.configuration).toBe("bpc_normal");
  });

  it("anual con la oferta, en el mes 8 de su primer año: la configuración sin cambio de precio", async () => {
    reloj("2027-08-01T10:00:00Z");
    subs = [conOferta("year")];
    await pedir();
    expect(sesiones[0]!.configuration).toBe("bpc_oferta");
  });

  it("una suscripción sin la oferta: la de siempre", async () => {
    reloj("2027-01-15T10:00:00Z");
    subs = [conOferta("month", { metadata: {} })];
    await pedir();
    expect(sesiones[0]!.configuration).toBe("bpc_normal");
  });

  it("si Stripe no contesta, la restringida (el portal se abre igual: tarjeta, facturas, cancelar, asientos)", async () => {
    reloj("2027-01-15T10:00:00Z");
    fallaLaLista = true;
    expect((await pedir()).status).toBe(200);
    expect(sesiones[0]!.configuration).toBe("bpc_oferta");
  });

  it("sin STRIPE_PORTAL_CONFIGURATION_ID_OFERTA: ni se mira, todo como antes", async () => {
    vi.stubEnv("STRIPE_PORTAL_CONFIGURATION_ID_OFERTA", "");
    reloj("2027-01-15T10:00:00Z");
    subs = [conOferta("month")];
    await pedir();
    expect(listadas).toBe(0);
    expect(sesiones[0]!.configuration).toBe("bpc_normal");
  });
});
