import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

/**
 * EL CHECKOUT Y LA OFERTA BLACK FRIDAY (lib/billing/oferta.ts).
 *
 *  · Dentro de plazo y con STRIPE_PROMO_BLACK_FRIDAY, TODO checkout de Pro o
 *    Team, mensual o anual, lleva `discounts: [{ promotion_code }]` con el
 *    código de la oferta, sin que el comprador teclee nada.
 *  · Si trae su propio código, no se suman: gana el suyo solo si es personal o
 *    no le deja peor (lib/billing/oferta.ts#codigoPropioGanaALaOferta).
 *  · Pasado el plazo, el código de la oferta puesto a mano no vale.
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

/**
 * Los códigos y cupones del Stripe falso. Los productos viejos de Savings son
 * prod_V2XQ3HkuqepJ2O / prod_V2XSsOHaWcyKrZ; los nuevos, prod_pro_nuevo y
 * prod_team_nuevo. En Stripe `applies_to` NO se edita: un cupón de antes del
 * cambio solo cubre los viejos, y para que valga hay que crear otro.
 */
const VIEJOS = ["prod_V2XQ3HkuqepJ2O", "prod_V2XSsOHaWcyKrZ"];
const NUEVOS = ["prod_pro_nuevo", "prod_team_nuevo"];
const CUPONES: Record<string, Record<string, unknown>> = {
  cup_probadores_viejo: { percent_off: 100, duration: "forever", applies_to: { products: VIEJOS } },
  cup_probadores_nuevo: { percent_off: 100, duration: "forever", applies_to: { products: [...VIEJOS, ...NUEVOS] } },
  cup_diez: { percent_off: 10, duration: "forever", applies_to: { products: NUEVOS } },
  cup_un_mes: { percent_off: 100, duration: "once", applies_to: { products: NUEVOS } },
  cup_oferta: { percent_off: 85, duration: "repeating", duration_in_months: 6, applies_to: { products: NUEVOS }, metadata: { oferta: "black_friday_2026" } },
  cup_shield: { percent_off: 50, duration: "forever", applies_to: { products: ["prod_shield"] } },
};
const CODIGOS: Record<string, { id: string; customer: string | null; promotion: { type: string; coupon: string } }> = {
  "PROBADORES-SEPT": { id: "promo_probadores", customer: null, promotion: { type: "coupon", coupon: "cup_probadores_viejo" } },
  "PROBADORES-NUEVO": { id: "promo_probadores_nuevo", customer: null, promotion: { type: "coupon", coupon: "cup_probadores_nuevo" } },
  DIEZ: { id: "promo_diez", customer: null, promotion: { type: "coupon", coupon: "cup_diez" } },
  "UN-MES": { id: "promo_un_mes", customer: null, promotion: { type: "coupon", coupon: "cup_un_mes" } },
  "SOCIO-PERSONAL": { id: "promo_socio", customer: "cus_stripe", promotion: { type: "coupon", coupon: "cup_diez" } },
  BLACKFRIDAY85: { id: "promo_1BlackFriday85", customer: null, promotion: { type: "coupon", coupon: "cup_oferta" } },
  // Otro código del MISMO cupón de la oferta, con otro id: lo reconoce la marca del cupón.
  "BLACKFRIDAY-BIS": { id: "promo_otro_de_la_oferta", customer: null, promotion: { type: "coupon", coupon: "cup_oferta" } },
  "SHIELD-50": { id: "promo_shield", customer: null, promotion: { type: "coupon", coupon: "cup_shield" } },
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
        const pc = CODIGOS[code];
        return { data: pc ? [{ code, active: true, metadata: {}, ...pc }] : [] };
      },
    },
    coupons: {
      retrieve: async (id: string) => ({ id, metadata: {}, ...CUPONES[id] }),
    },
    // Las variables YA apuntan a los productos NUEVOS de Savings (lo que se
    // encenderá en producción): un cupón acotado a los viejos no los cubre.
    prices: {
      retrieve: async (id: string) => ({
        id,
        product: id === "price_pro" ? "prod_pro_nuevo" : id === "price_equipo" ? "prod_team_nuevo" : "prod_V2XQ3HkuqepJ2O",
      }),
    },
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

  it("⛔ no se acumula: con un código propio PEOR que la oferta (10 % para siempre), gana la oferta", async () => {
    reloj(EN_PLAZO);
    vi.stubEnv("STRIPE_PROMO_BLACK_FRIDAY", PROMO);
    const { POST } = await import("./stripe/checkout/route");
    const res = await POST(peticion({ plan: "pro", period: "monthly", codigo: "DIEZ" }));
    expect(res.status).toBe(200);
    expect(sesion!.discounts).toEqual([{ promotion_code: PROMO }]);
    expect((sesion!.metadata as Record<string, string>).oferta).toBe("black_friday_2026");
  });

  it("un 100 % de UNA sola factura tampoco gana a la oferta (es una factura frente a seis)", async () => {
    reloj(EN_PLAZO);
    vi.stubEnv("STRIPE_PROMO_BLACK_FRIDAY", PROMO);
    const { POST } = await import("./stripe/checkout/route");
    expect((await POST(peticion({ plan: "pro", period: "monthly", codigo: "UN-MES" }))).status).toBe(200);
    expect(sesion!.discounts).toEqual([{ promotion_code: PROMO }]);
  });

  it("el de los probadores (100 %, para siempre) gana a la oferta: no se le cobra lo que antes era gratis", async () => {
    reloj(EN_PLAZO);
    vi.stubEnv("STRIPE_PROMO_BLACK_FRIDAY", PROMO);
    const { POST } = await import("./stripe/checkout/route");
    expect((await POST(peticion({ plan: "pro", period: "monthly", codigo: "PROBADORES-NUEVO" }))).status).toBe(200);
    expect(sesion!.discounts).toEqual([{ promotion_code: "promo_probadores_nuevo" }]);
    // No entró con la oferta: la suscripción no lleva su marca.
    expect((sesion!.metadata as Record<string, string>).oferta).toBeUndefined();
    expect((sesion!.subscription_data as { metadata: Record<string, string> }).metadata.oferta).toBeUndefined();
  });

  it("un código PERSONAL (restringido a este cliente) gana a la oferta aunque descuente menos", async () => {
    reloj(EN_PLAZO);
    vi.stubEnv("STRIPE_PROMO_BLACK_FRIDAY", PROMO);
    e.orgs = [{ id: ORG_NUEVA, stripe_customer_id: CLIENTE.id }];
    const { POST } = await import("./stripe/checkout/route");
    expect((await POST(peticion({ plan: "pro", period: "monthly", codigo: "SOCIO-PERSONAL" }))).status).toBe(200);
    expect(sesion!.discounts).toEqual([{ promotion_code: "promo_socio" }]);
  });

  it("con un código propio que no existe, tampoco hay 400: se aplica la oferta", async () => {
    reloj(EN_PLAZO);
    vi.stubEnv("STRIPE_PROMO_BLACK_FRIDAY", PROMO);
    const { POST } = await import("./stripe/checkout/route");
    const res = await POST(peticion({ plan: "pro", period: "yearly", codigo: "NO-EXISTE" }));
    expect(res.status).toBe(200);
    expect(sesion!.discounts).toEqual([{ promotion_code: PROMO }]);
  });

  it("en plazo, el código de la oferta puesto a mano en ?codigo= es la oferta misma", async () => {
    reloj(EN_PLAZO);
    vi.stubEnv("STRIPE_PROMO_BLACK_FRIDAY", PROMO);
    const { POST } = await import("./stripe/checkout/route");
    expect((await POST(peticion({ plan: "equipo", period: "yearly", seats: 10, codigo: "BLACKFRIDAY85" }))).status).toBe(200);
    expect(sesion!.discounts).toEqual([{ promotion_code: PROMO }]);
    expect((sesion!.metadata as Record<string, string>).oferta).toBe("black_friday_2026");
  });

  it("pasada la oferta, el código propio vuelve a ser el de siempre (se busca y se aplica)", async () => {
    reloj(FUERA_DE_PLAZO);
    vi.stubEnv("STRIPE_PROMO_BLACK_FRIDAY", PROMO);
    const { POST } = await import("./stripe/checkout/route");
    expect((await POST(peticion({ plan: "pro", period: "monthly", codigo: "PROBADORES-NUEVO" }))).status).toBe(200);
    expect(sesion!.discounts).toEqual([{ promotion_code: "promo_probadores_nuevo" }]);
    expect(busquedasDeCodigo).toEqual(["PROBADORES-NUEVO"]);
  });

  it("⛔ pasado el plazo, el código de la oferta tecleado en ?codigo= es un 400, aunque Stripe lo dé por activo", async () => {
    reloj(FUERA_DE_PLAZO);
    vi.stubEnv("STRIPE_PROMO_BLACK_FRIDAY", PROMO);
    const { POST } = await import("./stripe/checkout/route");
    const res = await POST(peticion({ plan: "pro", period: "monthly", codigo: "BLACKFRIDAY85" }));
    expect(res.status).toBe(400);
    expect(((await res.json()) as { code: string }).code).toBe("codigo_invalido");
    expect(sesion).toBeNull();
  });

  it("⛔ y lo mismo con la variable ya borrada: lo reconoce la marca oferta=black_friday_2026 del cupón", async () => {
    reloj(FUERA_DE_PLAZO);
    const { POST } = await import("./stripe/checkout/route");
    for (const codigo of ["BLACKFRIDAY85", "BLACKFRIDAY-BIS"]) {
      sesion = null;
      const res = await POST(peticion({ plan: "equipo", period: "monthly", seats: 10, codigo }));
      expect(res.status, codigo).toBe(400);
      expect(sesion, codigo).toBeNull();
    }
  });

  it("⛔ con las variables en los productos NUEVOS, un cupón acotado a los VIEJOS ya no vale: 400 (hay que recrearlo en Stripe)", async () => {
    reloj(FUERA_DE_PLAZO);
    const { POST } = await import("./stripe/checkout/route");
    const res = await POST(peticion({ plan: "pro", period: "monthly", codigo: "PROBADORES-SEPT" }));
    expect(res.status).toBe(400);
    expect(sesion).toBeNull();
  });

  it("y durante la oferta, ese mismo cupón viejo deja la oferta (no un 400)", async () => {
    reloj(EN_PLAZO);
    vi.stubEnv("STRIPE_PROMO_BLACK_FRIDAY", PROMO);
    const { POST } = await import("./stripe/checkout/route");
    expect((await POST(peticion({ plan: "pro", period: "monthly", codigo: "PROBADORES-SEPT" }))).status).toBe(200);
    expect(sesion!.discounts).toEqual([{ promotion_code: PROMO }]);
  });

  it("un código de otro producto de la cuenta (Shield) no descuenta Savings, con o sin oferta", async () => {
    reloj(FUERA_DE_PLAZO);
    const { POST } = await import("./stripe/checkout/route");
    expect((await POST(peticion({ plan: "pro", period: "monthly", codigo: "SHIELD-50" }))).status).toBe(400);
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
