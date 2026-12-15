import { readFileSync } from "node:fs";

import type Stripe from "stripe";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { claveDelAviso } from "@/lib/startups/avisos";

/**
 * GET /api/startups/avisos — EL CRON DE LOS AVISOS DE LA RENOVACIÓN.
 *
 * Apagado (lo de hoy): 404 a todo, sin leer nada; también a la llamada diaria
 * de Vercel Cron (la entrada ya está en vercel.json, OK del CEO del
 * 12-12-2026): con el interruptor apagado es un no-op.
 * Encendido: 404 sin `Authorization: Bearer $CRON_SECRET` (y una alerta si el
 * secreto falta), 501 sin Stripe o sin Resend, 502 si Stripe no contesta, 207
 * si algún correo falla, 200 si todo va bien. Nunca un correo en un registro.
 * Stripe y Resend son falsos (Resend guarda las claves de idempotencia como el
 * de verdad); ninguna llamada sale.
 */

const SECRETO = "secreto-del-cron-de-pega-0123456789";
const AHORA = Date.parse("2027-12-05T09:00:00Z");
const FIN_30 = Math.floor(Date.parse("2028-01-04T23:59:59Z") / 1000);
const FIN_7 = Math.floor(Date.parse("2027-12-12T23:59:59Z") / 1000);

const TRAMOS = [
  { up_to: 10, flat_amount: 129_000, unit_amount: 0 },
  { up_to: null, flat_amount: null, unit_amount: 12_000 },
];

function sub(id: string, o: Record<string, unknown> = {}): Stripe.Subscription {
  return {
    id,
    object: "subscription",
    status: "trialing",
    metadata: { programa: "startups", renovacion: "automatica", idioma: "es" },
    trial_end: FIN_30,
    cancel_at_period_end: false,
    cancel_at: null,
    default_payment_method: "pm_1",
    default_source: null,
    customer: { id: `cus_${id}`, object: "customer", email: "ana@acme.io", preferred_locales: [], invoice_settings: { default_payment_method: null } },
    items: {
      object: "list",
      data: [
        {
          id: "si",
          quantity: 10,
          discounts: [],
          tax_rates: [],
          price: { id: "price_team_anual", object: "price", billing_scheme: "tiered", tiers_mode: "graduated", transform_quantity: null, currency: "eur", recurring: { interval: "year", interval_count: 1 } },
        },
      ],
    },
    ...o,
  } as unknown as Stripe.Subscription;
}

const { estado, alertas } = vi.hoisted(() => ({
  estado: {
    subs: [] as unknown[],
    /** Lo que devuelve la relectura EN VIVO, por id; si no está, la misma de la búsqueda. */
    vivas: {} as Record<string, unknown>,
    relecturas: [] as { id: string; params: unknown }[],
    fallarBusqueda: false,
    busquedas: 0,
    otrasLlamadas: [] as string[],
    /** Lo que se apunta en `billing_audit` (el latido, 15-12-2026), y si la base lo rechaza. */
    latidos: [] as Record<string, unknown>[],
    fallarLatido: false,
  },
  alertas: [] as { nivel: string; asunto: string; detalle?: Record<string, unknown>; limite?: { clave: string } }[],
}));

vi.mock("@/lib/observabilidad/alerta", () => ({
  alertar: async (a: { nivel: string; asunto: string; detalle?: Record<string, unknown> }) => {
    alertas.push(a);
  },
}));

// La base: solo el latido en `billing_audit` (lib/observabilidad/latido.ts). Cualquier otra tabla, fallo.
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (tabla: string) => {
      if (tabla !== "billing_audit") throw new Error(`tabla inesperada: ${tabla}`);
      return {
        insert: async (fila: Record<string, unknown>) => {
          if (estado.fallarLatido) return { error: { code: "08006", message: "connection failure" } };
          estado.latidos.push(fila);
          return { error: null };
        },
      };
    },
  }),
}));

vi.mock("@/lib/stripe/client", () => ({
  getStripe: () =>
    new Proxy(
      {
        subscriptions: {
          search: async () => {
            estado.busquedas++;
            if (estado.fallarBusqueda) throw Object.assign(new Error("Stripe caído para ana@acme.io"), { type: "StripeConnectionError", statusCode: 503 });
            return { object: "search_result", data: estado.subs, has_more: false, next_page: null };
          },
          retrieve: async (id: string, params: unknown) => {
            estado.relecturas.push({ id, params });
            const viva = estado.vivas[id] ?? estado.subs.find((s) => (s as { id: string }).id === id);
            if (!viva) throw Object.assign(new Error("No such subscription"), { type: "StripeInvalidRequestError", statusCode: 404 });
            return viva;
          },
        },
        prices: {
          retrieve: async (id: string) => ({ id, object: "price", billing_scheme: "tiered", tiers_mode: "graduated", transform_quantity: null, currency: "eur", tiers: TRAMOS, recurring: { interval: "year" } }),
        },
      },
      {
        // SOLO LECTURAS: cualquier otro recurso de Stripe que se toque queda apuntado (y la prueba falla).
        get(objetivo, prop) {
          if (typeof prop === "string" && !(prop in objetivo)) estado.otrasLlamadas.push(prop);
          return (objetivo as Record<string | symbol, unknown>)[prop];
        },
      },
    ),
}));

/** Resend falso con la idempotencia de verdad: la misma clave en 24 h no manda otro correo. */
let entregados: { to: string[]; subject: string; clave: string }[] = [];
let clavesVistas = new Map<string, string>();
let fallarResendPara: string | null = null;
let llamadasAResend = 0;
let registro: string[] = [];

function instalarResend() {
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    expect(String(url)).toBe("https://api.resend.com/emails");
    llamadasAResend++;
    const h = (init as RequestInit).headers as Record<string, string>;
    const clave = h["idempotency-key"]!;
    const cuerpo = String((init as RequestInit).body);
    if (fallarResendPara && clave.includes(fallarResendPara)) return new Response("{}", { status: 500 });
    const previa = clavesVistas.get(clave);
    if (previa !== undefined) return new Response("{}", { status: previa === cuerpo ? 200 : 409 });
    clavesVistas.set(clave, cuerpo);
    const json = JSON.parse(cuerpo) as { to: string[]; subject: string };
    entregados.push({ to: json.to, subject: json.subject, clave });
    return new Response(JSON.stringify({ id: "re_1" }), { status: 200 });
  });
}

async function cargar() {
  vi.resetModules();
  return import("./startups/avisos/route");
}

function peticion(o: { bearer?: string | null; metodo?: string; consulta?: string } = {}): Request {
  const bearer = o.bearer === undefined ? SECRETO : o.bearer;
  return new Request(`https://savings.bivelio.com/api/startups/avisos${o.consulta ?? ""}`, {
    method: o.metodo ?? "GET",
    headers: bearer === null ? {} : { authorization: `Bearer ${bearer}` },
  });
}

async function llamar(o: Parameters<typeof peticion>[0] = {}) {
  const ruta = await cargar();
  const metodo = (o.metodo ?? "GET") as "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "OPTIONS" | "HEAD";
  const res = await ruta[metodo](peticion(o));
  const texto = await res.text();
  return { status: res.status, cuerpo: texto ? (JSON.parse(texto) as Record<string, unknown>) : null, cache: res.headers.get("cache-control") };
}

beforeEach(() => {
  estado.subs = [sub("sub_30_es"), sub("sub_7_en", { trial_end: FIN_7, metadata: { programa: "startups" }, customer: { id: "cus_b", object: "customer", email: "bo@beta.dev", preferred_locales: ["en-GB"], invoice_settings: { default_payment_method: null } } }), sub("sub_fuera", { trial_end: FIN_30 + 2 * 86_400 }), sub("sub_cancelada", { cancel_at_period_end: true })];
  estado.vivas = {};
  estado.relecturas = [];
  estado.fallarBusqueda = false;
  estado.busquedas = 0;
  estado.otrasLlamadas = [];
  estado.latidos = [];
  estado.fallarLatido = false;
  alertas.length = 0;
  entregados = [];
  clavesVistas = new Map();
  fallarResendPara = null;
  llamadasAResend = 0;
  registro = [];
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(AHORA);
  vi.stubEnv("BVSALA_STARTUPS_AVISOS", "1");
  vi.stubEnv("CRON_SECRET", SECRETO);
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_de_pega");
  vi.stubEnv("RESEND_API_KEY", "re_de_pega");
  vi.stubEnv("BVSALA_STARTUPS", "");
  vi.stubEnv("STRIPE_PRICE_ID_TEAM_YEARLY", "price_team_anual");
  for (const nivel of ["log", "info", "warn", "error"] as const) {
    vi.spyOn(console, nivel).mockImplementation((...a: unknown[]) => {
      registro.push(a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" "));
    });
  }
  instalarResend();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const METODOS = ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"] as const;

describe("⛔ APAGADO (por defecto): la ruta no existe y no lee nada", () => {
  for (const valor of [undefined, "", "0", "true", "on"]) {
    it(`BVSALA_STARTUPS_AVISOS=${JSON.stringify(valor)}: 404 a todo, también con el secreto bueno`, async () => {
      if (valor === undefined) vi.stubEnv("BVSALA_STARTUPS_AVISOS", undefined as unknown as string);
      else vi.stubEnv("BVSALA_STARTUPS_AVISOS", valor);
      for (const metodo of METODOS) {
        const r = await llamar({ metodo });
        expect(r.status, metodo).toBe(404);
        if (metodo !== "HEAD") expect(r.cuerpo, metodo).toEqual({ error: "Not found." });
        expect(r.cache).toBe("no-store");
      }
      expect(estado.busquedas).toBe(0);
      expect(llamadasAResend).toBe(0);
      expect(alertas).toEqual([]);
    });
  }

  it("vercel.json: el cron diario (OK del CEO del 12-12-2026) está, EXACTAMENTE el del README, junto a los demás; el interruptor es la puerta", () => {
    const vercel = JSON.parse(readFileSync(new URL("../../vercel.json", import.meta.url), "utf8")) as { crons: { path: string; schedule: string }[] };
    const delAviso = vercel.crons.filter((c) => c.path.startsWith("/api/startups/avisos"));
    // La de las 09:00 UTC, una vez al día; y, si acaso, un segundo pase diario (p. ej. 0 15 * * *), sin repetir horario.
    expect(delAviso).toContainEqual({ path: "/api/startups/avisos", schedule: "0 9 * * *" });
    for (const c of delAviso) {
      expect(c.path).toBe("/api/startups/avisos");
      expect(c.schedule).toMatch(/^\d{1,2} \d{1,2} \* \* \*$/);
    }
    expect(new Set(delAviso.map((c) => c.schedule)).size).toBe(delAviso.length);
    // Los crons de antes, intactos (mismo orden, mismos horarios): solo se AÑADE este.
    expect(vercel.crons.filter((c) => !c.path.startsWith("/api/startups/avisos"))).toEqual([
      { path: "/api/cron/dunning", schedule: "30 3 * * *" },
      { path: "/api/cron/invariantes", schedule: "0 */6 * * *" },
      { path: "/api/cron/cierre-extractos", schedule: "0 5 1 * *" },
      { path: "/api/cron/facturar-extractos", schedule: "0 7 1 * *" },
      { path: "/api/cron/cobrar-asientos", schedule: "30 7 1 * *" },
      { path: "/api/cron/retencion", schedule: "45 3 * * *" },
    ]);
    const readme = readFileSync(new URL("../../README.md", import.meta.url), "utf8");
    expect(readme).toContain('{ "path": "/api/startups/avisos", "schedule": "0 9 * * *" }');
    expect(readme).toContain("BVSALA_STARTUPS_AVISOS");
    const ejemplo = readFileSync(new URL("../../.env.local.example", import.meta.url), "utf8");
    expect(ejemplo).toMatch(/^BVSALA_STARTUPS_AVISOS=$/m);
    // El comentario de la variable no puede seguir pidiendo una entrada del cron que ya existe.
    const comentario = ejemplo
      .split(/^BVSALA_STARTUPS_AVISOS=$/m)[0]!
      .split(/^[A-Z0-9_]+=.*$/m)
      .at(-1)!
      .replace(/^#\s?/gm, "")
      .replace(/\s+/g, " ");
    expect(comentario).toContain("La entrada del cron ya está en vercel.json (09:00 UTC");
    expect(comentario).toContain("con esta variable vacía la llamada diaria recibe un 404");
    expect(comentario).not.toContain("y la entrada del cron en vercel.json");
  });

  it("⛔ la llamada diaria de Vercel Cron (GET a la ruta de vercel.json con `Bearer $CRON_SECRET`), con BVSALA_STARTUPS_AVISOS sin definir: 404, un no-op", async () => {
    const vercel = JSON.parse(readFileSync(new URL("../../vercel.json", import.meta.url), "utf8")) as { crons: { path: string; schedule: string }[] };
    const delAviso = vercel.crons.find((c) => c.path === "/api/startups/avisos");
    expect(delAviso).toBeDefined();
    vi.stubEnv("BVSALA_STARTUPS_AVISOS", undefined as unknown as string);
    expect(process.env.BVSALA_STARTUPS_AVISOS).toBeUndefined();
    const ruta = await cargar();
    // Lo que manda Vercel Cron: GET, `Authorization: Bearer <CRON_SECRET>` (el mismo secreto que /api/cron/*).
    const res = await ruta.GET(new Request(`https://savings.bivelio.com${delAviso!.path}`, { headers: { authorization: `Bearer ${SECRETO}` } }));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Not found." });
    expect(estado.busquedas).toBe(0);
    expect(estado.relecturas).toEqual([]);
    expect(llamadasAResend).toBe(0);
    expect(alertas).toEqual([]);
  });
});

describe("encendido: la puerta del cron", () => {
  it("sin la cabecera, con otro secreto o con otro esquema: 404, sin leer Stripe ni alertar", async () => {
    for (const bearer of [null, "", "otro-secreto", `${SECRETO}x`, SECRETO.slice(0, -1)]) {
      const r = await llamar({ bearer });
      expect(r.status, String(bearer)).toBe(404);
    }
    const ruta = await cargar();
    const basic = await ruta.GET(new Request("https://savings.bivelio.com/api/startups/avisos", { headers: { authorization: `Basic ${SECRETO}` } }));
    expect(basic.status).toBe(404);
    expect(estado.busquedas).toBe(0);
    expect(alertas).toEqual([]);
  });

  it("los demás métodos, también con el secreto bueno: 404 (un 405 delataría la ruta)", async () => {
    for (const metodo of METODOS.filter((m) => m !== "GET")) expect((await llamar({ metodo })).status, metodo).toBe(404);
    expect(estado.busquedas).toBe(0);
  });

  it("encendido SIN CRON_SECRET: 404 y UNA alerta crítica por instancia (la URL la puede llamar cualquiera)", async () => {
    vi.stubEnv("CRON_SECRET", "");
    const ruta = await cargar();
    for (let i = 0; i < 3; i++) expect((await ruta.GET(peticion())).status).toBe(404);
    expect(alertas).toHaveLength(1);
    expect(alertas[0]!.nivel).toBe("critico");
    expect(estado.busquedas).toBe(0);
  });

  it("sin STRIPE_SECRET_KEY o sin RESEND_API_KEY: 501 con alerta, nada enviado", async () => {
    vi.stubEnv("STRIPE_SECRET_KEY", "");
    let r = await llamar();
    expect(r.status).toBe(501);
    expect(r.cuerpo).toEqual({ error: "Reminders aren't configured (STRIPE_SECRET_KEY unset)." });
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_de_pega");
    vi.stubEnv("RESEND_API_KEY", "");
    r = await llamar();
    expect(r.status).toBe(501);
    expect(r.cuerpo).toEqual({ error: "Reminders aren't configured (RESEND_API_KEY unset)." });
    expect(alertas.map((a) => a.nivel)).toEqual(["critico", "critico"]);
    expect(estado.busquedas).toBe(0);
    expect(llamadasAResend).toBe(0);
  });
});

describe("encendido y autorizado: la pasada", () => {
  it("200: un correo a cada una que toca hoy (30 y 7 días), con su clave de idempotencia, en inglés y con su idioma en el enlace; las demás, contadas", async () => {
    const r = await llamar();
    expect(r.status).toBe(200);
    expect(r.cache).toBe("no-store");
    expect(entregados).toEqual([
      { to: ["ana@acme.io"], subject: "Your free year of UnTwice Cloud Team ends on January 4, 2028", clave: claveDelAviso("sub_30_es", 30, FIN_30) },
      { to: ["bo@beta.dev"], subject: "Your free year of UnTwice Cloud Team ends on December 12, 2027", clave: claveDelAviso("sub_7_en", 7, FIN_7) },
    ]);
    // La de `metadata.idioma: "es"`: el correo en inglés; el botón, a la Cuenta en español.
    const html = (clave: string) => (JSON.parse(clavesVistas.get(clave)!) as { html: string }).html;
    expect(html(claveDelAviso("sub_30_es", 30, FIN_30))).toContain('lang="en"');
    expect(html(claveDelAviso("sub_30_es", 30, FIN_30))).toContain('href="https://app.untwice.com/es/dashboard/account"');
    expect(html(claveDelAviso("sub_7_en", 7, FIN_7))).toContain('href="https://app.untwice.com/en/dashboard/account"');
    expect(r.cuerpo).toMatchObject({
      dia: "2027-12-05",
      ensayo: false,
      revisadas: 4,
      completo: true,
      enVentana: { "30": 1, "7": 1 },
      enviados: 2,
      fallos: 0,
      saltadas: { fuera_de_ventana: 1, cancelada: 1 },
    });
    expect(alertas).toEqual([]);
    expect(estado.otrasLlamadas).toEqual([]);
    // La línea del registro, una por pasada.
    expect(registro.filter((l) => l.startsWith("[startups/avisos] dia=2027-12-05"))).toHaveLength(1);
  });

  it("⛔ el reintento del mismo día (el cron lanzado otra vez) no manda ningún correo más", async () => {
    expect((await llamar()).status).toBe(200);
    vi.setSystemTime(Date.parse("2027-12-05T15:30:00Z"));
    const r = await llamar();
    expect(r.status).toBe(200);
    expect(entregados).toHaveLength(2);
    expect(llamadasAResend).toBe(4);
    // Y mañana ya no toca ninguno de los dos.
    vi.setSystemTime(Date.parse("2027-12-06T09:00:00Z"));
    expect((await llamar()).cuerpo).toMatchObject({ enviados: 0, enVentana: { "30": 0, "7": 0 } });
    expect(entregados).toHaveLength(2);
  });

  it("`?seco=1`: decide y compone, no manda (ni hace falta RESEND_API_KEY)", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    const r = await llamar({ consulta: "?seco=1" });
    expect(r.status).toBe(200);
    expect(r.cuerpo).toMatchObject({ ensayo: true, ensayados: 2, enviados: 0 });
    expect(llamadasAResend).toBe(0);
  });

  it("Stripe no contesta: 502, alerta crítica, nada enviado y ningún correo en el registro", async () => {
    estado.fallarBusqueda = true;
    const r = await llamar();
    expect(r.status).toBe(502);
    expect(llamadasAResend).toBe(0);
    expect(alertas).toHaveLength(1);
    expect(alertas[0]!.nivel).toBe("critico");
    expect(JSON.stringify(alertas) + registro.join("\n")).not.toMatch(/@/);
  });

  it("un correo que falla: 207 y una alerta crítica con el id (relanzar hoy), NUNCA con el correo", async () => {
    fallarResendPara = "sub_7_en";
    const r = await llamar();
    expect(r.status).toBe(207);
    expect(r.cuerpo).toMatchObject({ enviados: 1, fallos: 1 });
    expect(alertas).toHaveLength(1);
    expect(alertas[0]!.nivel).toBe("critico");
    expect(alertas[0]!.detalle).toMatchObject({ fallos: [{ suscripcion: "sub_7_en", ventana: 7, motivo: "resend_500" }] });
    // El reintento del día manda SOLO el que faltaba.
    fallarResendPara = null;
    alertas.length = 0;
    expect((await llamar()).status).toBe(200);
    expect(entregados.map((e) => e.clave)).toEqual([claveDelAviso("sub_30_es", 30, FIN_30), claveDelAviso("sub_7_en", 7, FIN_7)]);
    expect(alertas).toEqual([]);
  });

  it("una suscripción del programa con un precio que no es Team anual: sin aviso y una alerta (aviso) con su id", async () => {
    estado.subs = [sub("sub_rara", { items: { object: "list", data: [] } })];
    const r = await llamar();
    expect(r.status).toBe(200);
    expect(alertas).toEqual([expect.objectContaining({ nivel: "aviso", detalle: expect.objectContaining({ suscripciones: ["sub_rara"] }) })]);
  });

  it("⛔ sin tarjeta y SIN la cancelación automática (se le facturará), o sin correo: sin aviso y una alerta CRÍTICA solo con ids (200: relanzar no lo arregla)", async () => {
    const sinTarjeta = { default_payment_method: null };
    estado.subs = [
      sub("sub_factura", { ...sinTarjeta, trial_settings: { end_behavior: { missing_payment_method: "create_invoice" } } }),
      sub("sub_sin_ajuste", { ...sinTarjeta, trial_settings: null }),
      sub("sub_se_cancela", { ...sinTarjeta, trial_settings: { end_behavior: { missing_payment_method: "cancel" } } }),
      sub("sub_sin_correo", { customer: { id: "cus_x", object: "customer", email: null, preferred_locales: [], invoice_settings: { default_payment_method: null } } }),
    ];
    const r = await llamar();
    expect(r.status).toBe(200);
    expect(llamadasAResend).toBe(0);
    expect(r.cuerpo).toMatchObject({ saltadas: { se_facturara_sin_tarjeta: 2, sin_tarjeta: 1, sin_correo: 1 } });
    expect(alertas).toHaveLength(1);
    expect(alertas[0]!.nivel).toBe("critico");
    expect(alertas[0]!.detalle).toMatchObject({
      suscripciones: [
        { suscripcion: "sub_factura", ventana: 30, motivo: "se_facturara_sin_tarjeta" },
        { suscripcion: "sub_sin_ajuste", ventana: 30, motivo: "se_facturara_sin_tarjeta" },
        { suscripcion: "sub_sin_correo", ventana: 30, motivo: "sin_correo" },
      ],
    });
    expect(JSON.stringify(alertas)).not.toMatch(/@/);
  });

  it("⛔ la búsqueda va con retraso: la que se canceló hace un momento (leída EN VIVO) no recibe «se renueva»", async () => {
    estado.vivas = { sub_30_es: sub("sub_30_es", { cancel_at_period_end: true }) };
    const r = await llamar();
    expect(r.status).toBe(200);
    expect(entregados.map((e) => e.clave)).toEqual([claveDelAviso("sub_7_en", 7, FIN_7)]);
    expect(r.cuerpo).toMatchObject({ enviados: 1, enVentana: { "30": 0, "7": 1 }, saltadas: { fuera_de_ventana: 1, cancelada: 2 } });
    // Solo se releen las que tocaban hoy, con su cliente; y nada más se toca en Stripe.
    expect(estado.relecturas).toEqual([
      { id: "sub_30_es", params: { expand: ["customer"] } },
      { id: "sub_7_en", params: { expand: ["customer"] } },
    ]);
    expect(estado.otrasLlamadas).toEqual([]);
  });

  it("una suscripción con metadata del programa pero de OTRO producto (otro Price u otro `plan`): sin aviso y alerta (aviso)", async () => {
    const otroPrecio = sub("sub_otro_precio");
    (otroPrecio.items.data[0]!.price as { id: string }).id = "price_de_otro_producto";
    estado.subs = [otroPrecio, sub("sub_otro_plan", { metadata: { programa: "startups", plan: "pro" } })];
    const r = await llamar();
    expect(r.status).toBe(200);
    expect(llamadasAResend).toBe(0);
    expect(alertas).toEqual([
      expect.objectContaining({ nivel: "aviso", detalle: expect.objectContaining({ suscripciones: ["sub_otro_precio", "sub_otro_plan"] }) }),
    ]);
  });

  it("⛔ NINGÚN correo en los registros ni en las alertas, pase lo que pase", async () => {
    fallarResendPara = "sub_30_es";
    await llamar();
    estado.fallarBusqueda = true;
    await llamar();
    const todo = JSON.stringify(alertas) + "\n" + registro.join("\n");
    expect(todo).not.toContain("ana@acme.io");
    expect(todo).not.toContain("bo@beta.dev");
    expect(todo).not.toMatch(/@/);
  });
});

describe("NADA EN SILENCIO (15-12-2026): el latido de cada pasada y los avisos apagados con el programa", () => {
  it("⛔ una pasada completa apunta UN latido en billing_audit: sin org, con su `kind`, y solo el día y recuentos (ni un correo ni un id)", async () => {
    const r = await llamar();
    expect(r.status).toBe(200);
    expect(estado.latidos).toHaveLength(1);
    const latido = estado.latidos[0]!;
    expect(latido).toMatchObject({ org_id: null, kind: "latido_startups_avisos", event_id: "latido_startups_avisos_2027-12-05" });
    expect(latido.detail).toEqual({ dia: "2027-12-05", enviados: 2, yaEnviados: 0 });
    expect(JSON.stringify(latido)).not.toMatch(/@|sub_|cus_/);
    expect(alertas).toEqual([]);
  });

  it("en seco, o parcial (207), NO late: el vigilante tiene que ver que hoy no hubo pasada completa", async () => {
    expect((await llamar({ consulta: "?seco=1" })).status).toBe(200);
    fallarResendPara = "sub_7_en";
    expect((await llamar()).status).toBe(207);
    expect(estado.latidos).toEqual([]);
  });

  it("si el latido no se guarda, la respuesta no cambia (los avisos ya salieron), pero se registra y se avisa", async () => {
    estado.fallarLatido = true;
    const r = await llamar();
    expect(r.status).toBe(200);
    expect(entregados).toHaveLength(2);
    expect(alertas).toHaveLength(1);
    expect(alertas[0]).toMatchObject({ nivel: "aviso", limite: { clave: "startups-avisos:latido" } });
    expect(registro.some((l) => l.includes("[startups/avisos] no se pudo apuntar el latido"))).toBe(true);
  });

  it("⛔ APAGADOS con el programa aprovisionado: el 404 de siempre, pero con una alerta crítica (con límite: la URL es pública)", async () => {
    vi.stubEnv("BVSALA_STARTUPS_AVISOS", "");
    vi.stubEnv("BVSALA_STARTUPS", "1");
    const r = await llamar();
    expect(r.status).toBe(404);
    expect(r.cuerpo).toEqual({ error: "Not found." });
    expect(estado.busquedas).toBe(0);
    expect(alertas).toHaveLength(1);
    expect(alertas[0]!.nivel).toBe("critico");
    expect(alertas[0]!.asunto).toContain("APAGADOS con el programa aprovisionado");
    expect(alertas[0]!.limite?.clave).toBe("startups-avisos:apagados");
  });

  it("apagados y SIN programa: el no-op de siempre, sin alerta", async () => {
    vi.stubEnv("BVSALA_STARTUPS_AVISOS", "");
    vi.stubEnv("BVSALA_STARTUPS", "");
    vi.stubEnv("STRIPE_PORTAL_CONFIGURATION_ID_STARTUPS", "");
    expect((await llamar()).status).toBe(404);
    expect(alertas).toEqual([]);
  });
});
