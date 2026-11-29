import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

/**
 * EL CHECKOUT Y LA OFERTA BLACK FRIDAY (lib/billing/oferta.ts).
 *
 *  · Dentro de plazo y con STRIPE_PROMO_BLACK_FRIDAY, TODO checkout de Pro o
 *    Team, mensual o anual, lleva `discounts: [{ promotion_code }]` con el
 *    código de la oferta, sin que el comprador teclee nada.
 *  · Si trae su propio código, gana la oferta: no se suman y el suyo ni se busca.
 *  · Fuera de plazo o sin la variable, el checkout es exactamente el de antes.
 *  · Y la guardia anti-doble-cobro sigue reconociendo las suscripciones del
 *    catálogo ANTERIOR (lib/billing/precios-anteriores.ts) cuando las variables
 *    ya apuntan a los productos nuevos.
 *
 * El arnés (Supabase y Stripe falsos) es el de checkout-organizacion.test.ts.
 */

const USUARIO = "11111111-1111-1111-1111-111111111111";
const ORG_REAL = "99999999-9999-4999-8999-999999999999";
const ORG_NUEVA = "abcdabcd-abcd-4bcd-8bcd-abcdabcdabcd";

interface Estado {
  pertenencias: { org_id: string; role: string; created_at: string; user_id: string }[];
  subs: { org_id: string; status: string; id: string; stripe_subscription_id?: string }[];
  orgs: { id: string; stripe_customer_id: string | null }[];
  insertados: { tabla: string; fila: Record<string, unknown> }[];
  /** Lo que STRIPE sabe, que no es lo mismo que lo que sabe nuestra tabla. */
  stripeClientes: { id: string; email: string }[];
  stripeSubs: {
    id: string;
    customer: string;
    status: string;
    metadata?: Record<string, string>;
    items?: { data: { price: { id: string; product?: string } }[] };
  }[];
  fallar?: string;
}
/** Alertas emitidas (mock de `alertar`). */
let alertas: { nivel: string; asunto: string }[] = [];
/** Los códigos que el checkout BUSCÓ en Stripe (con la oferta no tiene que buscar ninguno). */
let busquedasDeCodigo: string[] = [];
let e: Estado;
/** Lo que se le manda a Stripe. Es el contrato con el webhook. */
let sesion: Record<string, unknown> | null = null;

const ES_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const consulta = (tabla: string) => {
  let uuidInvalido = false;
  let filas: unknown[] =
    tabla === "org_members" ? e.pertenencias
    : tabla === "subscriptions" ? e.subs
    : tabla === "organizations" ? e.orgs
    : [];
  const q: Record<string, unknown> = {
    select: () => q,
    order: () => q,
    limit: () => q,
    eq: (col: string, val: unknown) => {
      // Como Postgres: `organizations.id` es uuid, y compararlo con un texto
      // que no lo es no devuelve «ninguna fila», devuelve un ERROR (22P02).
      if (tabla === "organizations" && col === "id" && !ES_UUID.test(String(val))) uuidInvalido = true;
      filas = (filas as Record<string, unknown>[]).filter((f) => f[col] === val);
      return q;
    },
    in: (col: string, vals: unknown[]) => {
      filas = (filas as Record<string, unknown>[]).filter((f) => vals.includes(f[col]));
      return q;
    },
    maybeSingle: async () =>
      uuidInvalido
        ? { data: null, error: { message: "invalid input syntax for type uuid" } }
        : { data: (filas as unknown[])[0] ?? null, error: null },
    insert: (fila: Record<string, unknown>) => {
      if (e.fallar === tabla) {
        return Object.assign(Promise.resolve({ data: null, error: { message: "boom" } }), {
          select: () => ({ single: async () => ({ data: null, error: { message: "boom" } }) }),
        });
      }
      e.insertados.push({ tabla, fila });
      return Object.assign(Promise.resolve({ data: null, error: null }), {
        select: () => ({ single: async () => ({ data: { id: ORG_NUEVA, ...fila }, error: null }) }),
      });
    },
    then: (res: (v: { data: unknown; error: null }) => unknown) => res({ data: filas, error: null }),
  };
  return q;
};

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: consulta }) }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: USUARIO, email: "yo@example.com" } } }) },
  }),
}));
vi.mock("@/lib/stripe/env", () => ({
  billingFullyConfigured: true,
  STRIPE_PRICE_ID_MONTHLY: "price_mensual",
  STRIPE_PRICE_ID_YEARLY: "price_anual",
  priceIdFor: () => "price_mensual",
  priceIdForPlan: (plan: string) => (plan === "pro" ? "price_pro" : plan === "equipo" ? "price_equipo" : "price_mensual"),
  preciosSinComision: () => ({ pro: [], equipo: [] }),
}));
vi.mock("@/lib/stripe/client", () => ({
  getStripe: () => ({
    checkout: {
      sessions: {
        create: async (args: Record<string, unknown>) => {
          if (e.fallar === "checkout") throw new Error("stripe caído al crear la sesión");
          sesion = args;
          return { url: "https://checkout.stripe.com/x" };
        },
      },
    },
    promotionCodes: {
      list: async ({ code, active }: { code: string; active?: boolean }) => {
        busquedasDeCodigo.push(code);
        if (active === false) return { data: [] };
        if (code === "PROBADORES-SEPT") return { data: [{ id: "promo_probadores", code, active: true, customer: null, promotion: { type: "coupon", coupon: "cup_savings" } }] };
        if (code === "SHIELD-50") return { data: [{ id: "promo_shield", code, active: true, customer: null, promotion: { type: "coupon", coupon: "cup_shield" } }] };
        if (code === "SOLO-OTRO") return { data: [{ id: "promo_ajeno", code, active: true, customer: "cus_otra_persona", promotion: { type: "coupon", coupon: "cup_savings" } }] };
        return { data: [] };
      },
    },
    coupons: {
      retrieve: async (id: string) => ({
        id,
        percent_off: 100,
        duration: "forever",
        applies_to: { products: id === "cup_savings" ? ["prod_savings_mensual", "prod_savings_anual"] : ["prod_shield"] },
      }),
    },
    prices: { retrieve: async (id: string) => ({ id, product: "prod_savings_mensual" }) },
    customers: {
      list: async ({ email }: { email: string }) => {
        if (e.fallar === "stripe") throw new Error("stripe caído");
        return { data: e.stripeClientes.filter((c) => c.email === email) };
      },
    },
    subscriptions: {
      list: async ({ customer }: { customer: string }) => {
        if (e.fallar === "stripe") throw new Error("stripe caído");
        if (customer === "cus_fantasma") throw Object.assign(new Error("No such customer"), { code: "resource_missing" });
        // Como en Stripe: sin `items` declarados, la suscripción es de nuestro precio.
        return {
          data: e.stripeSubs
            .filter((s) => s.customer === customer)
            .map((s) => ({ metadata: {}, items: { data: [{ price: { id: "price_mensual" } }] }, ...s })),
        };
      },
    },
  }),
}));
vi.mock("@/lib/observabilidad/alerta", () => ({
  alertar: async (a: { nivel: string; asunto: string }) => {
    alertas.push(a);
  },
}));

beforeEach(() => {
  e = { pertenencias: [], subs: [], orgs: [], insertados: [], stripeClientes: [], stripeSubs: [] };
  sesion = null;
  alertas = [];
  busquedasDeCodigo = [];
  vi.resetModules();
});

const peticion = (cuerpo: unknown = { seats: 3 }) =>
  new Request("https://savings.bivelio.com/api/stripe/checkout", {
    method: "POST",
    body: JSON.stringify(cuerpo),
    headers: { "content-type": "application/json" },
  });



const CLIENTE = { id: "cus_stripe", email: "yo@example.com" };
const PROMO = "promo_1BlackFriday85";
const EN_PLAZO = new Date("2026-11-30T10:00:00Z");
const FUERA_DE_PLAZO = new Date("2026-12-31T23:00:00Z");

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

function reloj(instante: Date) {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(instante);
}

describe("la oferta Black Friday se aplica sola, y solo cuando toca", () => {
  for (const plan of ["pro", "equipo"] as const) {
    for (const period of ["monthly", "yearly"] as const) {
      it(`${plan} ${period}, en plazo y con la variable: la sesión lleva el código de la oferta`, async () => {
        reloj(EN_PLAZO);
        vi.stubEnv("STRIPE_PROMO_BLACK_FRIDAY", PROMO);
        const { POST } = await import("./stripe/checkout/route");
        const res = await POST(peticion({ plan, period, seats: plan === "equipo" ? 10 : 2 }));
        expect(res.status).toBe(200);
        expect(sesion!.discounts).toEqual([{ promotion_code: PROMO }]);
        // `discounts` y `allow_promotion_codes` son excluyentes: no hay hueco para teclear otro.
        expect(sesion!.allow_promotion_codes).toBeUndefined();
        expect((sesion!.metadata as Record<string, string>).oferta).toBe("black_friday_2026");
        expect((sesion!.subscription_data as { metadata: Record<string, string> }).metadata.oferta).toBe("black_friday_2026");
      });
    }
  }

  it("fuera de plazo, con la variable todavía puesta: el checkout de siempre", async () => {
    reloj(FUERA_DE_PLAZO);
    vi.stubEnv("STRIPE_PROMO_BLACK_FRIDAY", PROMO);
    const { POST } = await import("./stripe/checkout/route");
    expect((await POST(peticion({ plan: "pro", period: "monthly" }))).status).toBe(200);
    expect(sesion!.discounts).toBeUndefined();
    expect(sesion!.allow_promotion_codes).toBe(true);
    expect((sesion!.metadata as Record<string, string>).oferta).toBeUndefined();
  });

  it("sin la variable, aunque sea en plazo: el checkout de siempre", async () => {
    reloj(EN_PLAZO);
    const { POST } = await import("./stripe/checkout/route");
    expect((await POST(peticion({ plan: "equipo", period: "yearly", seats: 10 }))).status).toBe(200);
    expect(sesion!.discounts).toBeUndefined();
    expect(sesion!.allow_promotion_codes).toBe(true);
  });

  it("⛔ no se acumula: con un código propio válido, gana la oferta y el suyo ni se busca", async () => {
    reloj(EN_PLAZO);
    vi.stubEnv("STRIPE_PROMO_BLACK_FRIDAY", PROMO);
    const { POST } = await import("./stripe/checkout/route");
    const res = await POST(peticion({ plan: "pro", period: "monthly", codigo: "PROBADORES-SEPT" }));
    expect(res.status).toBe(200);
    expect(sesion!.discounts).toEqual([{ promotion_code: PROMO }]);
    expect(busquedasDeCodigo).toEqual([]);
  });

  it("con un código propio que no existe, tampoco hay 400: se aplica la oferta", async () => {
    reloj(EN_PLAZO);
    vi.stubEnv("STRIPE_PROMO_BLACK_FRIDAY", PROMO);
    const { POST } = await import("./stripe/checkout/route");
    const res = await POST(peticion({ plan: "pro", period: "yearly", codigo: "NO-EXISTE" }));
    expect(res.status).toBe(200);
    expect(sesion!.discounts).toEqual([{ promotion_code: PROMO }]);
  });

  it("pasada la oferta, el código propio vuelve a ser el de siempre (se busca y se aplica)", async () => {
    reloj(FUERA_DE_PLAZO);
    vi.stubEnv("STRIPE_PROMO_BLACK_FRIDAY", PROMO);
    const { POST } = await import("./stripe/checkout/route");
    expect((await POST(peticion({ plan: "pro", period: "monthly", codigo: "PROBADORES-SEPT" }))).status).toBe(200);
    expect(sesion!.discounts).toEqual([{ promotion_code: "promo_probadores" }]);
    expect(busquedasDeCodigo).toEqual(["PROBADORES-SEPT"]);
  });

  it("si Stripe rechaza el código de la oferta, falla CERRADO (502) y la alerta lo dice", async () => {
    reloj(EN_PLAZO);
    vi.stubEnv("STRIPE_PROMO_BLACK_FRIDAY", PROMO);
    e.fallar = "checkout";
    const { POST } = await import("./stripe/checkout/route");
    expect((await POST(peticion({ plan: "pro", period: "monthly" }))).status).toBe(502);
    expect(alertas).toHaveLength(1);
    expect((alertas[0] as unknown as { detalle: { oferta: boolean } }).detalle.oferta).toBe(true);
  });

  it("el plan cerrado sigue cerrado: pedir «comision» es un 400 con o sin oferta", async () => {
    reloj(EN_PLAZO);
    vi.stubEnv("STRIPE_PROMO_BLACK_FRIDAY", PROMO);
    const { POST } = await import("./stripe/checkout/route");
    expect((await POST(peticion({ plan: "comision" }))).status).toBe(400);
    expect(sesion).toBeNull();
  });
});

describe("⛔ la guardia anti-doble-cobro reconoce el catálogo ANTERIOR con las variables ya en lo nuevo", () => {
  const VIEJOS = [
    ["Pro de 15 € al mes", "price_1UcOYr5lUVVCfG5dCXDOXGKS"],
    ["Pro de 150 € al año", "price_1UcOYt5lUVVCfG5dgUbUUMeA"],
    ["Team (mal creado)", "price_1UcOZX5lUVVCfG5dmqbnMBZF"],
    ["la modalidad de 4 €", "price_1U2SLD5lUVVCfG5dTrVOZIao"],
    ["la modalidad de 39 €", "price_1U2SNA5lUVVCfG5dpqD5x2AQ"],
  ] as const;

  for (const [nombre, precio] of VIEJOS) {
    it(`una suscripción viva de ${nombre} bloquea otra compra, también con la oferta en marcha`, async () => {
      reloj(EN_PLAZO);
      vi.stubEnv("STRIPE_PROMO_BLACK_FRIDAY", PROMO);
      e.stripeClientes = [CLIENTE];
      e.stripeSubs = [{ id: `sub_${precio}`, customer: CLIENTE.id, status: "active", items: { data: [{ price: { id: precio } }] } }];
      const { POST } = await import("./stripe/checkout/route");
      expect((await POST(peticion({ plan: "pro", period: "monthly" }))).status).toBe(409);
      expect(sesion).toBeNull();
    });
  }

  it("un precio viejo que nadie apuntó, sobre un producto viejo, también bloquea", async () => {
    e.stripeClientes = [CLIENTE];
    e.stripeSubs = [{ id: "sub_viejo", customer: CLIENTE.id, status: "active", items: { data: [{ price: { id: "price_viejo_sin_apuntar", product: "prod_V2XSsOHaWcyKrZ" } }] } }];
    const { POST } = await import("./stripe/checkout/route");
    expect((await POST(peticion({ plan: "equipo", period: "yearly", seats: 10 }))).status).toBe(409);
    expect(sesion).toBeNull();
  });

  it("y una suscripción de OTRO producto de la cuenta sigue sin bloquear", async () => {
    e.stripeClientes = [CLIENTE];
    e.stripeSubs = [{ id: "sub_shield", customer: CLIENTE.id, status: "active", items: { data: [{ price: { id: "price_de_shield", product: "prod_shield" } }] } }];
    const { POST } = await import("./stripe/checkout/route");
    expect((await POST(peticion({ plan: "pro", period: "monthly" }))).status).toBe(200);
  });
});
