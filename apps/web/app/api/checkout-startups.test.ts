import { readFileSync } from "node:fs";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { claveDeIdempotencia, firmarVale, finDelAnoGratis } from "@/lib/billing/startups";

/**
 * EL CHECKOUT DEL AÑO GRATIS (UnTwice for Startups, mecanismo E).
 *
 * Con un vale en el cuerpo, `POST /api/stripe/checkout` es la activación: las
 * guardias de siempre (organización, rol, suscripción viva en la tabla y en
 * Stripe), las del programa (vale, correo, un solo uso) y una sesión con
 * parámetros EXACTOS: Team anual × 10, TARJETA SIEMPRE, prueba hasta la misma
 * fecha del año siguiente que se renueva sola al precio publicado (con la red
 * de cancelar si al final ya no hay tarjeta), sin descuentos (ni el −85 % de la
 * oferta en plazo) y sin Adaptive Pricing.
 *
 * Decisión del CEO del 12-12-2026: el año gratis pide tarjeta para verificar la
 * empresa y se renueva solo. Por eso ya NO se rechaza a una organización cuyo
 * cliente de Stripe tenga una tarjeta guardada (la guarda servía para que no
 * hubiera un cobro por sorpresa; ahora el cobro de la renovación es lo pactado).
 *
 * Con el programa APAGADO la rama no existe (404) y el checkout de siempre no
 * cambia. El arnés (Supabase y Stripe falsos) es el de checkout-organizacion.test.ts,
 * con la búsqueda de suscripciones, el cliente de Stripe y sus métodos de pago.
 * `checkout.sessions.create` imita la idempotencia de Stripe: la misma clave con
 * los mismos parámetros devuelve la MISMA sesión; con otros, `idempotency_error`
 * (la forma de StripeIdempotencyError de stripe-node). Las fixtures tienen la
 * forma de los objetos documentados de Stripe. Ninguna llamada sale.
 */

const USUARIO = "11111111-1111-1111-1111-111111111111";
const EMISOR = "22222222-2222-4222-8222-222222222222";
const ORG_REAL = "99999999-9999-4999-8999-999999999999";
const ORG_NUEVA = "abcdabcd-abcd-4bcd-8bcd-abcdabcdabcd";
const SECRETO = "secreto-de-pega-para-las-pruebas-0123456789";
const CORREO = "ana@acme.io";
const AHORA = Date.parse("2027-01-04T10:00:00Z");

interface Estado {
  usuario: { id: string; email: string; email_confirmed_at: string | null };
  pertenencias: { org_id: string; role: string; created_at: string; user_id: string }[];
  subs: { org_id: string; status: string; id: string; stripe_subscription_id?: string }[];
  orgs: { id: string; stripe_customer_id: string | null }[];
  insertados: { tabla: string; fila: Record<string, unknown> }[];
  stripeClientes: { id: string; email: string }[];
  stripeSubs: { id: string; customer: string; status: string; metadata?: Record<string, string>; items?: unknown }[];
  /** El objeto Customer que devuelve `customers.retrieve` (forma documentada de Stripe). */
  clientes: Record<string, Record<string, unknown>>;
  /** Lo que devuelve `subscriptions.search`, por consulta. */
  encontradas: Record<string, { id: string; status: string; metadata: Record<string, string> }[]>;
  /** Lo que devuelve `customers.listPaymentMethods`, por cliente (PaymentMethods con la forma de Stripe). */
  metodos: Record<string, Record<string, unknown>[]>;
  fallar?: "busqueda" | "cliente" | "metodos" | "checkout" | "stripe" | "clave_en_uso";
}
let e: Estado;
let sesion: Record<string, unknown> | null = null;
let opciones: Record<string, unknown> | null = null;
/** Todas las sesiones NUEVAS que Stripe ha creado (una repetición idempotente no crea otra). */
let creadas: Record<string, unknown>[] = [];
/** Lo que Stripe recuerda de cada clave de idempotencia: los parámetros y la respuesta. */
let claves = new Map<string, { params: string; respuesta: Record<string, unknown> }>();
let listadosDeMetodos: string[] = [];
/** Los clientes que el checkout ha leído con `customers.retrieve` (la guarda de la tarjeta, ya retirada). */
let clientesLeidos: string[] = [];
let busquedas: string[] = [];
let codigosBuscados: string[] = [];
let alertas: { nivel: string; asunto: string; detalle?: Record<string, unknown> }[] = [];

const consulta = (tabla: string) => {
  let filas: unknown[] =
    tabla === "org_members" ? e.pertenencias : tabla === "subscriptions" ? e.subs : tabla === "organizations" ? e.orgs : [];
  const q: Record<string, unknown> = {
    select: () => q,
    order: () => q,
    limit: () => q,
    eq: (col: string, val: unknown) => {
      filas = (filas as Record<string, unknown>[]).filter((f) => f[col] === val);
      return q;
    },
    in: (col: string, vals: unknown[]) => {
      filas = (filas as Record<string, unknown>[]).filter((f) => vals.includes(f[col]));
      return q;
    },
    maybeSingle: async () => ({ data: (filas as unknown[])[0] ?? null, error: null }),
    insert: (fila: Record<string, unknown>) => {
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
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: e.usuario } }) } }),
}));
vi.mock("@/lib/stripe/env", () => ({
  billingFullyConfigured: true,
  STRIPE_PRICE_ID_MONTHLY: "price_mensual",
  STRIPE_PRICE_ID_YEARLY: "price_anual",
  priceIdFor: () => "price_mensual",
  priceIdForPlan: (plan: string, period: string) =>
    plan === "equipo" ? (period === "yearly" ? "price_team_anual" : "price_team_mensual") : plan === "pro" ? "price_pro" : "price_mensual",
  preciosSinComision: () => ({ pro: [], equipo: [] }),
}));
vi.mock("@/lib/stripe/client", () => ({
  getStripe: () => ({
    checkout: {
      sessions: {
        create: async (args: Record<string, unknown>, opts?: Record<string, unknown>) => {
          if (e.fallar === "checkout") throw new Error("stripe caído al crear la sesión");
          if (e.fallar === "clave_en_uso") {
            // La forma de stripe-node para un 409 de Stripe con la misma clave aún en curso.
            throw Object.assign(new Error("There is currently another in-progress request using this Idempotent Key."), {
              type: "StripeInvalidRequestError",
              rawType: "invalid_request_error",
              code: "idempotency_key_in_use",
              statusCode: 409,
            });
          }
          const clave = opts?.idempotencyKey as string | undefined;
          const previa = clave ? claves.get(clave) : undefined;
          if (previa) {
            if (previa.params !== JSON.stringify(args)) {
              // Stripe: «Keys for idempotent requests can only be used with the same parameters they were first used with».
              throw Object.assign(new Error("Keys for idempotent requests can only be used with the same parameters they were first used with."), {
                type: "StripeIdempotencyError",
                rawType: "idempotency_error",
                statusCode: 400,
              });
            }
            return previa.respuesta;
          }
          sesion = args;
          opciones = opts ?? null;
          creadas.push(args);
          const id = `cs_test_${creadas.length}`;
          const respuesta = { id, object: "checkout.session", url: `https://checkout.stripe.com/c/pay/${id}` };
          if (clave) claves.set(clave, { params: JSON.stringify(args), respuesta });
          return respuesta;
        },
      },
    },
    promotionCodes: {
      list: async ({ code }: { code: string }) => {
        codigosBuscados.push(code);
        return { object: "list", data: [], has_more: false };
      },
    },
    coupons: { retrieve: async (id: string) => ({ id, object: "coupon" }) },
    prices: { retrieve: async (id: string) => ({ id, object: "price", product: "prod_team" }) },
    customers: {
      list: async ({ email }: { email: string }) => {
        if (e.fallar === "stripe") throw new Error("stripe caído");
        return { object: "list", data: e.stripeClientes.filter((c) => c.email === email), has_more: false };
      },
      retrieve: async (id: string) => {
        clientesLeidos.push(id);
        if (e.fallar === "cliente") throw new Error("stripe caído");
        const c = e.clientes[id];
        if (!c) throw Object.assign(new Error(`No such customer: '${id}'`), { code: "resource_missing", type: "StripeInvalidRequestError" });
        return c;
      },
      listPaymentMethods: async (id: string, params?: { limit?: number }) => {
        listadosDeMetodos.push(id);
        if (e.fallar === "metodos") throw new Error("stripe caído");
        const todos = e.metodos[id] ?? [];
        return { object: "list", url: `/v1/customers/${id}/payment_methods`, has_more: todos.length > (params?.limit ?? 10), data: todos.slice(0, params?.limit ?? 10) };
      },
    },
    subscriptions: {
      list: async ({ customer }: { customer: string }) => {
        if (e.fallar === "stripe") throw new Error("stripe caído");
        return {
          object: "list",
          has_more: false,
          data: e.stripeSubs
            .filter((s) => s.customer === customer)
            .map((s) => ({ object: "subscription", metadata: {}, items: { data: [{ price: { id: "price_team_anual" } }] }, ...s })),
        };
      },
      search: async ({ query }: { query: string }) => {
        busquedas.push(query);
        if (e.fallar === "busqueda") throw new Error("search caído");
        return { object: "search_result", data: e.encontradas[query] ?? [], has_more: false, next_page: null };
      },
    },
  }),
}));
vi.mock("@/lib/observabilidad/alerta", () => ({
  alertar: async (a: { nivel: string; asunto: string; detalle?: Record<string, unknown> }) => {
    alertas.push(a);
  },
}));

/** Un Customer de Stripe con la forma documentada (lo que importa: sus dos campos de método de pago). */
const clienteDeStripe = (id: string, o: Record<string, unknown> = {}) => ({
  id,
  object: "customer",
  email: CORREO,
  default_source: null,
  invoice_settings: { custom_fields: null, default_payment_method: null, footer: null, rendering_options: null },
  ...o,
});

const vale = (o: Partial<{ email: string; dominio: string; ahora: number; valeId: string }> = {}) =>
  firmarVale(
    { email: o.email ?? CORREO, socio: "p01", dominio: o.dominio ?? "acme.io", emisor: EMISOR },
    { secreto: SECRETO, ahora: o.ahora ?? AHORA - 3600_000, valeId: o.valeId ?? "vale_id_de_prueba_0001" },
  ).vale;

const peticion = (cuerpo: unknown) =>
  new Request("https://app.untwice.com/api/stripe/checkout", {
    method: "POST",
    body: JSON.stringify(cuerpo),
    headers: { "content-type": "application/json" },
  });

async function pedir(cuerpo: unknown) {
  const { POST } = await import("./stripe/checkout/route");
  const res = await POST(peticion(cuerpo));
  return { status: res.status, cuerpo: (await res.json()) as Record<string, unknown> };
}

function programaEncendido() {
  vi.stubEnv("BVSALA_STARTUPS", "1");
  vi.stubEnv("BVSALA_STARTUPS_SECRETO", SECRETO);
  vi.stubEnv("STRIPE_PORTAL_CONFIGURATION_ID_STARTUPS", "bpc_startups");
}

beforeEach(() => {
  e = {
    usuario: { id: USUARIO, email: CORREO, email_confirmed_at: "2026-12-01T00:00:00Z" },
    pertenencias: [],
    subs: [],
    orgs: [],
    insertados: [],
    stripeClientes: [],
    stripeSubs: [],
    clientes: {},
    encontradas: {},
    metodos: {},
  };
  sesion = null;
  opciones = null;
  creadas = [];
  claves = new Map();
  listadosDeMetodos = [];
  clientesLeidos = [];
  busquedas = [];
  codigosBuscados = [];
  alertas = [];
  vi.resetModules();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(AHORA);
  // Por defecto APAGADO, como en producción: cada prueba lo enciende si lo necesita.
  vi.stubEnv("BVSALA_STARTUPS", "");
  vi.stubEnv("BVSALA_STARTUPS_SECRETO", "");
  vi.stubEnv("STRIPE_PORTAL_CONFIGURATION_ID_STARTUPS", "");
  vi.stubEnv("STRIPE_PROMO_BLACK_FRIDAY", "");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("con el programa APAGADO (producción hoy), nada cambia", () => {
  it("⛔ un vale es un 404: ni organización, ni Stripe, ni sesión", async () => {
    vi.stubEnv("BVSALA_STARTUPS_SECRETO", SECRETO);
    const r = await pedir({ vale: vale(), locale: "en" });
    expect(r.status).toBe(404);
    expect(r.cuerpo.code).toBe("no_encontrado");
    expect(sesion).toBeNull();
    expect(e.insertados).toHaveLength(0);
    expect(busquedas).toHaveLength(0);
  });

  it("y el checkout de siempre sigue igual (Pro, código tecleable, sin metadata del programa)", async () => {
    const r = await pedir({ seats: 3 });
    expect(r.status).toBe(200);
    expect(sesion!.allow_promotion_codes).toBe(true);
    expect((sesion!.subscription_data as Record<string, unknown>).trial_end).toBeUndefined();
    expect((sesion!.metadata as Record<string, string>).programa).toBeUndefined();
    expect(sesion!.adaptive_pricing).toBeUndefined();
    expect(opciones).toBeNull();
  });
});

describe("el vale, encendido", () => {
  beforeEach(programaEncendido);

  it("⛔ los parámetros EXACTOS de la sesión: Team anual × 10, tarjeta siempre, prueba hasta la misma fecha del año que viene y renovación", async () => {
    const r = await pedir({ vale: vale(), locale: "es" });
    expect(r.status).toBe(200);
    expect(r.cuerpo.url).toBe("https://checkout.stripe.com/c/pay/cs_test_1");
    const trialEnd = finDelAnoGratis(AHORA);
    expect(new Date(trialEnd * 1000).toISOString()).toBe("2028-01-04T23:59:59.000Z");
    const programa = {
      programa: "startups",
      socio: "p01",
      dominio: "acme.io",
      vale_id: "vale_id_de_prueba_0001",
      emisor: EMISOR,
      renovacion: "automatica",
    };
    expect(sesion).toEqual({
      mode: "subscription",
      line_items: [{ price: "price_team_anual", quantity: 10 }],
      customer_email: CORREO,
      billing_address_collection: "required",
      tax_id_collection: { enabled: true },
      client_reference_id: USUARIO,
      metadata: { org_id: ORG_NUEVA, user_id: USUARIO, email: CORREO, plan: "equipo", ...programa },
      subscription_data: {
        // `idioma`: el de la activación, SOLO en la suscripción (los avisos de la renovación lo leen de ahí).
        metadata: { org_id: ORG_NUEVA, user_id: USUARIO, plan: "equipo", ...programa, idioma: "es" },
        trial_end: trialEnd,
        trial_settings: { end_behavior: { missing_payment_method: "cancel" } },
      },
      payment_method_collection: "always",
      payment_method_types: ["card"],
      adaptive_pricing: { enabled: false },
      success_url: "https://app.untwice.com/es/dashboard/account?checkout=success&programa=startups",
      cancel_url: "https://app.untwice.com/es/dashboard/account?checkout=cancelled&programa=startups",
    });
    // La metadata que lee el webhook (org_id y user_id, distintos) está donde siempre.
    expect((sesion!.metadata as Record<string, string>).org_id).not.toBe(USUARIO);
    // La clave de idempotencia es la del DOMINIO: una sola sesión abierta por empresa.
    expect(opciones).toEqual({ idempotencyKey: claveDeIdempotencia("acme.io") });
    // El vale entero no se guarda en Stripe (ni en las URL de vuelta ni en la metadata).
    expect(JSON.stringify(sesion)).not.toContain("v1.");
    // La tarjeta se pide SIEMPRE: con `if_required` y 0 € hoy, Checkout no la pediría.
    expect(sesion!.payment_method_collection).toBe("always");
    expect(sesion!.payment_method_collection).not.toBe("if_required");
    // Y SOLO TARJETA: sin fijarlo, en euros Checkout ofrece SEPA (un IBAN no
    // verifica la empresa, y la renovación de la cuota anual saldría por adeudo).
    expect(sesion!.payment_method_types).toEqual(["card"]);
    // Una sola línea: ningún cargo de prueba (pendiente del CEO).
    expect(sesion!.line_items).toHaveLength(1);
  });

  it("⛔ el checkout normal (sin vale) no cambia: sigue sin fijar `payment_method_types`", async () => {
    const r = await pedir({ plan: "equipo", period: "yearly", seats: 10 });
    expect(r.status).toBe(200);
    expect(sesion).not.toHaveProperty("payment_method_types");
  });

  it("⛔ lo que pida el cuerpo no cuenta: ni plan, ni periodo, ni asientos, ni un código de promoción", async () => {
    const r = await pedir({ vale: vale(), plan: "pro", period: "monthly", seats: 400, codigo: "PROBADORES-SEPT", locale: "en" });
    expect(r.status).toBe(200);
    expect(sesion!.line_items).toEqual([{ price: "price_team_anual", quantity: 10 }]);
    expect(codigosBuscados).toEqual([]);
    expect(sesion).not.toHaveProperty("discounts");
    expect(sesion).not.toHaveProperty("allow_promotion_codes");
  });

  it("⛔ SIN descuento aunque el −85 % esté en plazo (diciembre de 2026, con la variable de la oferta puesta)", async () => {
    vi.setSystemTime(Date.parse("2026-12-20T10:00:00Z"));
    vi.stubEnv("STRIPE_PROMO_BLACK_FRIDAY", "promo_1BlackFriday85");
    const r = await pedir({ vale: vale({ ahora: Date.parse("2026-12-19T10:00:00Z") }), locale: "en" });
    expect(r.status).toBe(200);
    expect(sesion).not.toHaveProperty("discounts");
    expect(sesion).not.toHaveProperty("allow_promotion_codes");
    expect((sesion!.metadata as Record<string, string>).oferta).toBeUndefined();
    expect((sesion!.subscription_data as { metadata: Record<string, string> }).metadata.oferta).toBeUndefined();
    // Y el control: sin vale, en ese mismo instante, el checkout normal SÍ lleva la oferta.
    sesion = null;
    vi.resetModules();
    await pedir({ plan: "equipo", period: "yearly", seats: 10 });
    expect(sesion!.discounts).toEqual([{ promotion_code: "promo_1BlackFriday85" }]);
  });

  it("con el cliente de Stripe de la organización, se reutiliza", async () => {
    e.pertenencias = [{ org_id: ORG_REAL, role: "owner", created_at: "2026-01-01", user_id: USUARIO }];
    e.orgs = [{ id: ORG_REAL, stripe_customer_id: "cus_org" }];
    e.clientes.cus_org = clienteDeStripe("cus_org");
    const r = await pedir({ vale: vale(), locale: "en" });
    expect(r.status).toBe(200);
    expect(sesion!.customer).toBe("cus_org");
    expect(sesion!.customer_update).toEqual({ address: "auto", name: "auto" });
    expect(sesion).not.toHaveProperty("customer_email");
    expect((sesion!.metadata as Record<string, string>).org_id).toBe(ORG_REAL);
  });

  describe("⛔ el vale tiene que ser bueno, vigente y de este correo", () => {
    it("manipulado o falso: 400 `vale_invalido`, sin tocar nada", async () => {
      const bueno = vale();
      for (const malo of [bueno.slice(0, -2) + "xx", "v1.abc.def", "", 12345, { vale: "x" }]) {
        sesion = null;
        const r = await pedir({ vale: malo, locale: "en" });
        expect(r.status, String(malo)).toBe(400);
        expect(r.cuerpo.code).toBe("vale_invalido");
      }
      expect(sesion).toBeNull();
      expect(e.insertados).toHaveLength(0);
      expect(busquedas).toHaveLength(0);
    });

    it("firmado con otro secreto: 400 `vale_invalido`", async () => {
      const ajeno = firmarVale({ email: CORREO, socio: "p01", dominio: "acme.io", emisor: EMISOR }, { secreto: "otro-secreto-".repeat(4), ahora: AHORA }).vale;
      expect((await pedir({ vale: ajeno })).cuerpo.code).toBe("vale_invalido");
    });

    it("caducado: 400 `vale_caducado`", async () => {
      const r = await pedir({ vale: vale({ ahora: AHORA - 15 * 24 * 3600_000 }) });
      expect(r.status).toBe(400);
      expect(r.cuerpo.code).toBe("vale_caducado");
      expect(sesion).toBeNull();
    });

    it("de otro correo: 400 `vale_otro_correo` (el enlace reenviado a un compañero no sirve)", async () => {
      const r = await pedir({ vale: vale({ email: "eva@acme.io" }) });
      expect(r.status).toBe(400);
      expect(r.cuerpo.code).toBe("vale_otro_correo");
      expect(sesion).toBeNull();
    });

    it("con el correo de la sesión sin verificar: 403 `correo_sin_verificar`", async () => {
      e.usuario.email_confirmed_at = null;
      const r = await pedir({ vale: vale() });
      expect(r.status).toBe(403);
      expect(r.cuerpo.code).toBe("correo_sin_verificar");
      expect(sesion).toBeNull();
    });

    it("con un correo desechable: 403 `correo_desechable`", async () => {
      e.usuario.email = "ana@mailinator.com";
      const r = await pedir({ vale: vale({ email: "ana@mailinator.com", dominio: "mailinator.com" }) });
      expect(r.status).toBe(403);
      expect(r.cuerpo.code).toBe("correo_desechable");
      expect(sesion).toBeNull();
    });
  });

  describe("⛔ sin configurar no se activa nada (y se avisa, una vez)", () => {
    it("sin secreto: 501 `startups_no_configurado` y alerta crítica, UNA por instancia por muchas peticiones que lleguen", async () => {
      vi.stubEnv("BVSALA_STARTUPS_SECRETO", "");
      for (let i = 0; i < 5; i++) {
        const r = await pedir({ vale: vale() });
        expect(r.status).toBe(501);
        expect(r.cuerpo.code).toBe("startups_no_configurado");
      }
      expect(alertas.map((a) => a.nivel)).toEqual(["critico"]);
      expect(sesion).toBeNull();
    });

    it("sin el portal «startups»: 501 (sin él, el año gratis dejaría cambiar asientos y precio), con UNA alerta", async () => {
      vi.stubEnv("STRIPE_PORTAL_CONFIGURATION_ID_STARTUPS", "");
      for (let i = 0; i < 3; i++) {
        const r = await pedir({ vale: vale() });
        expect(r.status).toBe(501);
        expect(r.cuerpo.code).toBe("startups_no_configurado");
      }
      expect(alertas.map((a) => a.nivel)).toEqual(["critico"]);
      expect(alertas[0]!.detalle).toMatchObject({ motivo: "falta_portal", vale_id: "vale_id_de_prueba_0001" });
      expect(sesion).toBeNull();
    });

    it("⛔ un vale basura o una cuenta sin verificar NO mandan correos de alerta (sin el portal)", async () => {
      vi.stubEnv("STRIPE_PORTAL_CONFIGURATION_ID_STARTUPS", "");
      for (let i = 0; i < 5; i++) expect((await pedir({ vale: "basura" })).cuerpo.code).toBe("vale_invalido");
      e.usuario.email_confirmed_at = null;
      for (let i = 0; i < 5; i++) expect((await pedir({ vale: "basura" })).cuerpo.code).toBe("correo_sin_verificar");
      expect(alertas).toEqual([]);
    });

    it("⛔ sin secreto, una cuenta sin verificar tampoco manda correos", async () => {
      vi.stubEnv("BVSALA_STARTUPS_SECRETO", "");
      e.usuario.email_confirmed_at = null;
      for (let i = 0; i < 5; i++) expect((await pedir({ vale: "basura" })).status).toBe(403);
      expect(alertas).toEqual([]);
    });
  });

  describe("⛔ un enlace anulado (BVSALA_STARTUPS_VALES_ANULADOS) no activa nada", () => {
    it("por su vale_id: 400 `vale_anulado`, sin buscar ni abrir nada", async () => {
      vi.stubEnv("BVSALA_STARTUPS_VALES_ANULADOS", "otro_id_cualquiera_000,vale_id_de_prueba_0001");
      const r = await pedir({ vale: vale() });
      expect(r.status).toBe(400);
      expect(r.cuerpo.code).toBe("vale_anulado");
      expect(String(r.cuerpo.error)).toContain("support@bivelio.com");
      expect(busquedas).toHaveLength(0);
      expect(e.insertados).toHaveLength(0);
      expect(sesion).toBeNull();
    });

    it("por su emisor: todos los enlaces que emitió", async () => {
      vi.stubEnv("BVSALA_STARTUPS_VALES_ANULADOS", EMISOR);
      expect((await pedir({ vale: vale() })).cuerpo.code).toBe("vale_anulado");
      expect((await pedir({ vale: vale({ valeId: "otro_vale_id_de_prueba_02" }) })).cuerpo.code).toBe("vale_anulado");
      expect(sesion).toBeNull();
    });

    it("con la lista sin este vale, todo sigue igual", async () => {
      vi.stubEnv("BVSALA_STARTUPS_VALES_ANULADOS", "otro_id_cualquiera_000");
      expect((await pedir({ vale: vale() })).status).toBe(200);
    });
  });

  describe("⛔ UNA sesión abierta por dominio (la clave de idempotencia): un vale no da dos años", () => {
    it("doble clic, o volver a abrir el enlace el mismo día: la MISMA sesión, sin abrir otra", async () => {
      const a = await pedir({ vale: vale(), locale: "en" });
      const b = await pedir({ vale: vale(), locale: "en" });
      expect(a.status).toBe(200);
      expect(b.status).toBe(200);
      expect(b.cuerpo.url).toBe(a.cuerpo.url);
      expect(creadas).toHaveLength(1);
    });

    it("el mismo vale para OTRA organización mientras la primera sesión sigue abierta: 409 `activacion_en_curso`, sin alerta crítica", async () => {
      // 1. La persona del vale, propietaria de la organización B: sesión S1 con org_id = B.
      e.pertenencias = [{ org_id: ORG_REAL, role: "owner", created_at: "2026-01-01", user_id: USUARIO }];
      const s1 = await pedir({ vale: vale(), locale: "en" });
      expect(s1.status).toBe(200);
      expect((creadas[0]!.metadata as Record<string, string>).org_id).toBe(ORG_REAL);
      // 2. Ya no está en B: el checkout le crea una organización nueva, C.
      e.pertenencias = [];
      const s2 = await pedir({ vale: vale(), locale: "en" });
      expect(e.insertados.some((i) => i.tabla === "organizations")).toBe(true);
      // 3. Ninguna búsqueda ve S1 (no es una suscripción todavía): la clave del dominio, sí.
      expect(s2.status).toBe(409);
      expect(s2.cuerpo.code).toBe("activacion_en_curso");
      expect(creadas).toHaveLength(1);
      expect(alertas.some((a) => a.nivel === "critico")).toBe(false);
      expect(alertas.some((a) => a.nivel === "aviso" && /en curso/.test(a.asunto))).toBe(true);
    });

    it("la misma organización con OTRO idioma: 409, no una segunda sesión", async () => {
      expect((await pedir({ vale: vale(), locale: "en" })).status).toBe(200);
      const r = await pedir({ vale: vale(), locale: "es" });
      expect(r.status).toBe(409);
      expect(r.cuerpo.code).toBe("activacion_en_curso");
      expect(creadas).toHaveLength(1);
    });

    it("al día siguiente (otra fecha de fin) con la primera aún abierta: 409; es el precio de no tener nunca dos", async () => {
      expect((await pedir({ vale: vale(), locale: "en" })).status).toBe(200);
      vi.setSystemTime(AHORA + 18 * 3600_000);
      expect((await pedir({ vale: vale(), locale: "en" })).cuerpo.code).toBe("activacion_en_curso");
      expect(creadas).toHaveLength(1);
    });

    it("dos fundadores de la misma empresa, cada uno con su vale, a la vez: solo una sesión", async () => {
      expect((await pedir({ vale: vale(), locale: "en" })).status).toBe(200);
      e.usuario = { id: "77777777-7777-4777-8777-777777777777", email: "eva@acme.io", email_confirmed_at: "2026-12-01T00:00:00Z" };
      const r = await pedir({ vale: vale({ email: "eva@acme.io", valeId: "otro_vale_id_de_prueba_02" }), locale: "en" });
      expect(r.status).toBe(409);
      expect(r.cuerpo.code).toBe("activacion_en_curso");
      expect(creadas).toHaveLength(1);
    });

    it("otra empresa (otro dominio) no choca con ella", async () => {
      expect((await pedir({ vale: vale(), locale: "en" })).status).toBe(200);
      e.usuario = { id: "88888888-8888-4888-8888-888888888888", email: "ana@otra.io", email_confirmed_at: "2026-12-01T00:00:00Z" };
      expect((await pedir({ vale: vale({ email: "ana@otra.io", dominio: "otra.io", valeId: "vale_de_otra_empresa_01" }), locale: "en" })).status).toBe(200);
      expect(creadas).toHaveLength(2);
    });

    it("la misma clave en una petición que aún no ha terminado (`idempotency_key_in_use`): 409, sin alerta crítica", async () => {
      e.fallar = "clave_en_uso";
      const r = await pedir({ vale: vale(), locale: "en" });
      expect(r.status).toBe(409);
      expect(r.cuerpo.code).toBe("activacion_en_curso");
      expect(alertas.some((a) => a.nivel === "critico")).toBe(false);
    });

    it("un idioma que no es de la app no entra en las URL de vuelta: inglés", async () => {
      expect((await pedir({ vale: vale(), locale: "../x" })).status).toBe(200);
      expect(sesion!.success_url).toBe("https://app.untwice.com/en/dashboard/account?checkout=success&programa=startups");
      // Y el idioma de los avisos de la renovación, tampoco: inglés.
      expect((sesion!.subscription_data as { metadata: Record<string, string> }).metadata.idioma).toBe("en");
    });
  });

  describe("⛔ las guardias de siempre siguen delante", () => {
    it("suscripción viva en la tabla: 409 `ya_suscrito`, sin buscar ni abrir nada", async () => {
      e.pertenencias = [{ org_id: ORG_REAL, role: "owner", created_at: "2026-01-01", user_id: USUARIO }];
      e.subs = [{ id: "fila-1", org_id: ORG_REAL, status: "active" }];
      const r = await pedir({ vale: vale() });
      expect(r.status).toBe(409);
      expect(r.cuerpo.code).toBe("ya_suscrito");
      expect(busquedas).toHaveLength(0);
      expect(sesion).toBeNull();
    });

    it("suscripción viva en Stripe que la tabla aún no ve (la búsqueda tarda hasta un minuto): 409", async () => {
      e.stripeClientes = [{ id: "cus_stripe", email: CORREO }];
      e.stripeSubs = [{ id: "sub_recien", customer: "cus_stripe", status: "trialing", metadata: { programa: "startups" } }];
      const r = await pedir({ vale: vale() });
      expect(r.status).toBe(409);
      expect(sesion).toBeNull();
    });

    it("un `member` no activa: 403", async () => {
      e.pertenencias = [{ org_id: ORG_REAL, role: "member", created_at: "2026-01-01", user_id: USUARIO }];
      expect((await pedir({ vale: vale() })).status).toBe(403);
      expect(sesion).toBeNull();
    });

    it("⛔ solo el PROPIETARIO activa: `billing` y `admin` (que sí compran) reciben 403 `startups_solo_propietario`", async () => {
      for (const role of ["billing", "admin", "member"]) {
        e.pertenencias = [{ org_id: ORG_REAL, role, created_at: "2026-01-01", user_id: USUARIO }];
        const r = await pedir({ vale: vale() });
        expect(r.status, role).toBe(403);
        expect(r.cuerpo.code, role).toBe("startups_solo_propietario");
      }
      expect(busquedas).toHaveLength(0);
      expect(sesion).toBeNull();
      // Y el checkout normal de un `billing` sigue como siempre.
      e.pertenencias = [{ org_id: ORG_REAL, role: "billing", created_at: "2026-01-01", user_id: USUARIO }];
      expect((await pedir({ plan: "equipo", period: "yearly", seats: 10 })).status).toBe(200);
    });
  });

  describe("⛔ un solo uso: ni el mismo vale, ni el mismo dominio, ni la misma organización, en ningún estado", () => {
    const POR_VALE = "metadata['vale_id']:'vale_id_de_prueba_0001'";
    const POR_DOMINIO = "metadata['programa']:'startups' AND metadata['dominio']:'acme.io'";
    const POR_ORG = (org: string) => `metadata['programa']:'startups' AND metadata['org_id']:'${org}'`;

    it("busca las tres cosas en Stripe antes de abrir la sesión", async () => {
      await pedir({ vale: vale() });
      expect(busquedas).toEqual([POR_VALE, POR_DOMINIO, POR_ORG(ORG_NUEVA)]);
    });

    it("la misma organización ya tuvo su año (p. ej. un alta manual del respaldo B, sin vale_id ni dominio): 409 `vale_usado`", async () => {
      e.pertenencias = [{ org_id: ORG_REAL, role: "owner", created_at: "2026-01-01", user_id: USUARIO }];
      e.encontradas[POR_ORG(ORG_REAL)] = [{ id: "sub_manual_b", status: "canceled", metadata: { org_id: ORG_REAL, programa: "startups" } }];
      const r = await pedir({ vale: vale({ dominio: "acme.ai", email: CORREO }) });
      expect(r.status).toBe(409);
      expect(r.cuerpo.code).toBe("vale_usado");
      expect(sesion).toBeNull();
    });

    it("el mismo vale ya usado (su suscripción, ya CANCELADA): 409 `vale_usado` — el replay no abre otra", async () => {
      e.encontradas[POR_VALE] = [{ id: "sub_vieja", status: "canceled", metadata: { programa: "startups", vale_id: "vale_id_de_prueba_0001" } }];
      const r = await pedir({ vale: vale() });
      expect(r.status).toBe(409);
      expect(r.cuerpo.code).toBe("vale_usado");
      expect(sesion).toBeNull();
      expect(alertas.some((a) => a.nivel === "aviso" && /ya usado/.test(a.asunto))).toBe(true);
    });

    it("el mismo dominio con otro vale (otra persona de la misma empresa): 409 `vale_usado`", async () => {
      e.encontradas[POR_DOMINIO] = [{ id: "sub_de_la_empresa", status: "trialing", metadata: { programa: "startups", dominio: "acme.io" } }];
      const r = await pedir({ vale: vale({ valeId: "otro_vale_id_de_prueba_02" }) });
      expect(r.status).toBe(409);
      expect(r.cuerpo.code).toBe("vale_usado");
      expect(sesion).toBeNull();
    });

    it("si la búsqueda falla, NO se abre la sesión (503)", async () => {
      e.fallar = "busqueda";
      expect((await pedir({ vale: vale() })).status).toBe(503);
      expect(sesion).toBeNull();
    });
  });

  describe("⛔ SIN la guarda de «tarjeta guardada» (12-12-2026): una tarjeta en el cliente ya no manda a soporte", () => {
    beforeEach(() => {
      e.pertenencias = [{ org_id: ORG_REAL, role: "owner", created_at: "2026-01-01", user_id: USUARIO }];
      e.orgs = [{ id: ORG_REAL, stripe_customer_id: "cus_antiguo" }];
    });

    const tarjetaAdjunta = {
      id: "pm_1Old",
      object: "payment_method",
      type: "card",
      customer: "cus_antiguo",
      card: { brand: "visa", last4: "4242", exp_month: 12, exp_year: 2030 },
    };

    it("con `invoice_settings.default_payment_method`: se abre la sesión con ese cliente y con la tarjeta obligatoria", async () => {
      e.clientes.cus_antiguo = clienteDeStripe("cus_antiguo", {
        invoice_settings: { custom_fields: null, default_payment_method: "pm_1Card", footer: null, rendering_options: null },
      });
      const r = await pedir({ vale: vale() });
      expect(r.status).toBe(200);
      expect(r.cuerpo.code).toBeUndefined();
      expect(sesion!.customer).toBe("cus_antiguo");
      expect(sesion!.payment_method_collection).toBe("always");
      expect(alertas.some((a) => /tarjeta guardada/.test(a.asunto))).toBe(false);
    });

    it("con `default_source` (la API antigua de tarjetas): lo mismo", async () => {
      e.clientes.cus_antiguo = clienteDeStripe("cus_antiguo", { default_source: "card_1Old" });
      expect((await pedir({ vale: vale() })).status).toBe(200);
      expect(sesion!.customer).toBe("cus_antiguo");
    });

    it("con una tarjeta ADJUNTA que no es la predeterminada: lo mismo", async () => {
      e.clientes.cus_antiguo = clienteDeStripe("cus_antiguo");
      e.metodos.cus_antiguo = [tarjetaAdjunta];
      expect((await pedir({ vale: vale() })).status).toBe(200);
      expect(sesion!.customer).toBe("cus_antiguo");
    });

    it("⛔ ya no se lee el cliente ni se listan sus métodos de pago: la rama del vale no los mira", async () => {
      e.clientes.cus_antiguo = clienteDeStripe("cus_antiguo", { default_source: "card_1Old" });
      e.metodos.cus_antiguo = [tarjetaAdjunta];
      expect((await pedir({ vale: vale() })).status).toBe(200);
      expect(clientesLeidos).toEqual([]);
      expect(listadosDeMetodos).toEqual([]);
      // Y si Stripe no contestara a esas lecturas, da igual: no se hacen.
      sesion = null;
      claves = new Map();
      e.fallar = "cliente";
      expect((await pedir({ vale: vale() })).status).toBe(200);
      e.fallar = "metodos";
      expect((await pedir({ vale: vale() })).status).toBe(200);
    });

    it("⛔ la ruta ya no tiene la guarda (ni su `code`, ni su lectura del cliente en la rama del vale)", () => {
      const ruta = readFileSync(new URL("./stripe/checkout/route.ts", import.meta.url), "utf8");
      expect(ruta).not.toContain("startups_tarjeta_guardada");
      expect(ruta).not.toContain("tieneMetodoDePagoGuardado");
      // Solo el cuerpo de `checkoutDelVale`: la rama normal puede leer el cliente
      // por sus propias razones sin romper esta prueba. Lo que cuenta de verdad
      // es el comportamiento (`clientesLeidos` y `listadosDeMetodos`, arriba).
      const inicio = ruta.indexOf("async function checkoutDelVale(");
      expect(inicio).toBeGreaterThan(-1);
      const siguiente = ruta.slice(inicio + 1).search(/\n(?:export )?(?:async )?function /);
      const cuerpo = siguiente === -1 ? ruta.slice(inicio) : ruta.slice(inicio, inicio + 1 + siguiente);
      expect(cuerpo).toContain("busquedasDeUnSoloUso");
      expect(cuerpo).not.toContain("listPaymentMethods");
      expect(cuerpo).not.toContain("customers.retrieve");
    });

    it("⛔ pero la suscripción VIVA de ese cliente sigue bloqueando: 409, sin sesión", async () => {
      e.clientes.cus_antiguo = clienteDeStripe("cus_antiguo", { default_source: "card_1Old" });
      e.stripeSubs = [{ id: "sub_viva", customer: "cus_antiguo", status: "active" }];
      const r = await pedir({ vale: vale() });
      expect(r.status).toBe(409);
      expect(r.cuerpo.code).toBe("suscripcion_en_stripe");
      expect(sesion).toBeNull();
    });

    it("⛔ y la de un solo uso también: el mismo vale ya usado con ese cliente, 409 `vale_usado`", async () => {
      e.clientes.cus_antiguo = clienteDeStripe("cus_antiguo", { default_source: "card_1Old" });
      e.encontradas["metadata['vale_id']:'vale_id_de_prueba_0001'"] = [
        { id: "sub_vieja", status: "canceled", metadata: { programa: "startups", vale_id: "vale_id_de_prueba_0001" } },
      ];
      const r = await pedir({ vale: vale() });
      expect(r.status).toBe(409);
      expect(r.cuerpo.code).toBe("vale_usado");
      expect(sesion).toBeNull();
    });

    it("un cliente que Stripe ya no conoce se pasa como en cualquier checkout", async () => {
      expect((await pedir({ vale: vale() })).status).toBe(200);
      expect(sesion!.customer).toBe("cus_antiguo");
    });
  });

  it("si Stripe no crea la sesión: 502 y alerta crítica con el vale_id, sin el correo", async () => {
    e.fallar = "checkout";
    const r = await pedir({ vale: vale() });
    expect(r.status).toBe(502);
    const critica = alertas.find((a) => a.nivel === "critico")!;
    expect(critica.detalle).toMatchObject({ vale_id: "vale_id_de_prueba_0001", socio: "p01", dominio: "acme.io" });
    expect(JSON.stringify(critica)).not.toContain(CORREO);
  });
});
