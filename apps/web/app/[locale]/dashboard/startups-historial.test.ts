import { readFileSync } from "node:fs";
import { isValidElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator, type AbstractIntlMessages } from "next-intl";
import type Stripe from "stripe";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Historial } from "@/lib/billing/startups-historial";

/**
 * EL HISTÓRICO DEL PROGRAMA EN LA PÁGINA DEL EMISOR (/<l>/dashboard/startups).
 *
 *  · Quien no emite (o no ha confirmado su correo) recibe un 404 y Stripe NI
 *    SE TOCA: ni la búsqueda ni la lista de sesiones.
 *  · El emisor ve, debajo del formulario, la sección con los totales, la tabla
 *    (con su <caption> y sus cabeceras de columna), el estado y el desenlace
 *    de cada empresa (año gratis terminado, canceló, primer cobro fallido…),
 *    lo que pasará al acabar el año gratis (se le cobra, se le factura sin la
 *    cancelación automática, se cancela sola), el «emitido por ti» solo si
 *    hay más de un emisor, la nota de las fechas en UTC, el enlace a Stripe
 *    que se abre en otra pestaña y el botón del CSV.
 *  · Error de Stripe: un aviso, ni tabla ni CSV. Vacío: el estado vacío. Con
 *    más de 500: el aviso de que no está todo.
 *  · Los doce idiomas tienen todos los textos (el traductor lanza si falta uno).
 *
 * Stripe es de pega, con la forma documentada; ninguna llamada sale.
 */

const LOCALES = ["ca", "de", "en", "es", "fr", "id", "it", "nl", "pl", "pt", "tr", "vi"] as const;
const mensajesDe = (loc: string) =>
  JSON.parse(readFileSync(new URL(`../../../messages/${loc}.json`, import.meta.url), "utf8")) as AbstractIntlMessages;

const YO = "22222222-2222-4222-8222-222222222222";
const AHORA = Date.parse("2027-03-01T10:00:00Z");
const S = (iso: string) => Math.floor(Date.parse(iso) / 1000);

const estado = vi.hoisted(() => ({
  locale: "es",
  messages: {} as Record<string, unknown>,
  usuario: null as null | { id: string; email: string | null; emailConfirmado: boolean },
  subs: [] as unknown[],
  sesiones: [] as unknown[],
  fallar: false,
  fallarSesiones: false,
  llamadas: 0,
}));
const lanzar = (e: Error) => {
  throw e;
};

vi.mock("next-intl/server", () => ({
  getTranslations: async (ns: string | { locale?: string; namespace: string }) =>
    createTranslator({
      locale: estado.locale,
      messages: estado.messages as AbstractIntlMessages,
      namespace: (typeof ns === "string" ? ns : ns.namespace) as never,
      onError: lanzar,
    }),
  getLocale: async () => estado.locale,
}));
vi.mock("@/app/[locale]/dashboard/load", () => ({
  loadDashboard: async () => ({ user: estado.usuario }),
}));
vi.mock("@/lib/stripe/client", () => ({
  getStripe: () => {
    estado.llamadas++;
    return {
      subscriptions: {
        search: async () => {
          if (estado.fallar) throw Object.assign(new Error("caído"), { type: "StripeAPIError", statusCode: 503 });
          return { object: "search_result", data: estado.subs, has_more: false, next_page: null };
        },
      },
      checkout: {
        sessions: {
          // Como Stripe: la lista filtra por `status`.
          list: async (params: { status?: string }) => {
            if (estado.fallarSesiones) throw Object.assign(new Error("caído"), { type: "StripeConnectionError" });
            return { object: "list", data: (estado.sesiones as { status: string }[]).filter((s) => !params.status || s.status === params.status), has_more: false };
          },
        },
      },
    };
  },
}));

const { default: StartupsPage } = await import("./startups/page");
const { HistorialCargando, HistorialDeStartups, HistorialDelPrograma } = await import("./components/HistorialDeStartups");

const cliente = (o: Record<string, unknown> = {}) => ({
  id: "cus_A1",
  object: "customer",
  name: "Acme Robotics SL",
  email: "ana@acme.io",
  address: { country: "ES" },
  default_source: null,
  invoice_settings: { default_payment_method: null },
  ...o,
});
const factura = (o: Record<string, unknown> = {}) => ({ id: "in_1", object: "invoice", status: "paid", amount_due: 0, amount_paid: 0, created: 0, ...o });
const sub = (o: Record<string, unknown> = {}) =>
  ({
    id: "sub_1Acme",
    object: "subscription",
    status: "trialing",
    livemode: true,
    created: S("2027-01-04T10:05:00Z"),
    trial_end: S("2028-01-04T23:59:59Z"),
    trial_settings: { end_behavior: { missing_payment_method: "cancel" } },
    ended_at: null,
    cancel_at: null,
    cancel_at_period_end: false,
    cancellation_details: { reason: null },
    latest_invoice: factura(),
    default_payment_method: null,
    default_source: null,
    customer: cliente(),
    items: { object: "list", data: [{ id: "si_1", quantity: 10 }] },
    metadata: { programa: "startups", socio: "p01", dominio: "acme.io", vale_id: "vale_AAAAAAAAAAAAAAAA", emisor: YO },
    ...o,
  }) as unknown as Stripe.Subscription;

/** Una suscripción de cada estado y desenlace, con tarjeta, sin la cancelación automática, en pausa, modo de prueba y un cliente borrado. */
const VARIADAS = [
  sub(),
  sub({ id: "sub_1Beta", customer: cliente({ name: null, invoice_settings: { default_payment_method: "pm_1" } }), metadata: { programa: "startups", socio: "p02", dominio: "beta.dev", emisor: "otro" }, trial_end: S("2027-03-02T23:59:59Z") }),
  sub({ id: "sub_1Gamma", status: "active", livemode: false, metadata: { programa: "startups", dominio: "gamma.dev" } }),
  // Primer cobro fallido: en impago a los dos meses del final del año gratis.
  sub({ id: "sub_1Delta", status: "past_due", trial_end: S("2027-01-04T23:59:59Z"), latest_invoice: factura({ status: "open", amount_due: 129000 }), metadata: { programa: "startups", socio: "p01", dominio: "delta.dev" } }),
  // Una renovación impagada (el año gratis acabó hace más de un año).
  sub({ id: "sub_1Eps", status: "unpaid", trial_end: S("2025-12-01T23:59:59Z"), metadata: { programa: "startups", dominio: "eps.dev" } }),
  // Canceló durante el año gratis.
  sub({ id: "sub_1Zeta", status: "canceled", ended_at: S("2027-02-01T00:00:00Z"), customer: { id: "cus_Z", object: "customer", deleted: true }, metadata: { programa: "startups", dominio: "zeta.dev" } }),
  sub({ id: "sub_1Eta", status: "incomplete", metadata: { programa: "startups", dominio: "eta.dev" } }),
  sub({ id: "sub_1Theta", status: "paused", metadata: { programa: "startups", dominio: "theta.dev" } }),
  sub({ id: "sub_1Iota", status: "algo_nuevo", metadata: { programa: "startups", dominio: "iota.dev" } }),
  sub({ id: "sub_1Kappa", cancel_at_period_end: true, trial_end: S("2027-03-01T23:59:59Z"), metadata: { programa: "startups", dominio: "kappa.dev" } }),
  // Sin tarjeta y SIN la cancelación automática (respaldo B sin «Cancel immediately»).
  sub({ id: "sub_1Lambda", trial_settings: { end_behavior: { missing_payment_method: "create_invoice" } }, trial_end: S("2027-03-20T23:59:59Z"), metadata: { programa: "startups", socio: "p02", dominio: "lambda.dev" } }),
  // El año gratis terminó sin tarjeta: el desenlace previsto.
  sub({ id: "sub_1Mu", status: "canceled", trial_end: S("2027-01-04T23:59:59Z"), ended_at: S("2027-01-04T23:59:59Z"), metadata: { programa: "startups", dominio: "mu.dev" } }),
  // Pagó y después canceló.
  sub({ id: "sub_1Nu", status: "canceled", trial_end: S("2026-01-04T23:59:59Z"), ended_at: S("2026-07-01T00:00:00Z"), latest_invoice: factura({ amount_due: 129000, amount_paid: 129000 }), metadata: { programa: "startups", dominio: "nu.dev" } }),
  sub({ id: "sub_1Xi", trial_settings: { end_behavior: { missing_payment_method: "pause" } }, metadata: { programa: "startups", dominio: "xi.dev" } }),
];
const SESIONES = [
  {
    id: "cs_1",
    object: "checkout.session",
    status: "open",
    livemode: true,
    created: S("2027-03-01T08:00:00Z"),
    expires_at: S("2027-03-02T08:00:00Z"),
    subscription: null,
    customer_details: null,
    metadata: { programa: "startups", socio: "p03", dominio: "omega.dev", email: "o@omega.dev", emisor: YO },
  },
  {
    id: "cs_2",
    object: "checkout.session",
    status: "expired",
    livemode: true,
    created: S("2027-02-20T08:00:00Z"),
    expires_at: S("2027-02-21T08:00:00Z"),
    subscription: null,
    customer_details: null,
    metadata: { programa: "startups", dominio: "psi.dev", email: "p@psi.dev" },
  },
];

/** Todos los elementos de `tipo` dentro del árbol de una página (sin pintar sus componentes). */
function elementos(arbol: unknown, tipo: unknown): Record<string, unknown>[] {
  const hallados: Record<string, unknown>[] = [];
  const visitar = (n: unknown) => {
    if (Array.isArray(n)) return n.forEach(visitar);
    if (!isValidElement(n)) return;
    const el = n as ReactElement<Record<string, unknown>>;
    if (el.type === tipo) hallados.push(el.props);
    visitar(el.props.children);
  };
  visitar(arbol);
  return hallados;
}

const legible = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();

async function pagina(locale = "es") {
  estado.locale = locale;
  estado.messages = mensajesDe(locale);
  return StartupsPage({ params: Promise.resolve({ locale }) });
}

/**
 * La sección del histórico que pinta la página, ya pintada a HTML: la página
 * pone `HistorialDelPrograma` dentro de un <Suspense>; ese lee Stripe y
 * devuelve `HistorialDeStartups`, que es lo que se pinta.
 */
async function seccion(locale = "es"): Promise<{ html: string; historial: Historial }> {
  const arbol = await pagina(locale);
  const [lector] = elementos(arbol, HistorialDelPrograma);
  if (!lector) throw new Error("la página no pone el histórico");
  const leido = await HistorialDelPrograma(lector as Parameters<typeof HistorialDelPrograma>[0]);
  const [props] = elementos(leido, HistorialDeStartups);
  if (!props) return { html: "", historial: { tipo: "sin_acceso" } };
  const jsx = await HistorialDeStartups(props as Parameters<typeof HistorialDeStartups>[0]);
  return { html: renderToStaticMarkup(jsx), historial: props.historial as Historial };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(AHORA);
  vi.stubEnv("BVSALA_STARTUPS", "1");
  vi.stubEnv("BVSALA_STARTUPS_EMISORES", "ceo@example.com");
  vi.stubEnv("BVSALA_STARTUPS_SOCIOS", "");
  Object.assign(estado, {
    usuario: { id: YO, email: "ceo@example.com", emailConfirmado: true },
    subs: [sub()],
    sesiones: [],
    fallar: false,
    fallarSesiones: false,
    llamadas: 0,
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("la guarda: nada para quien no emite", () => {
  it("otro correo: 404, y Stripe ni se crea", async () => {
    estado.usuario = { id: "u", email: "otra@example.com", emailConfirmado: true };
    await expect(pagina()).rejects.toMatchObject({ digest: expect.stringContaining("404") });
    expect(estado.llamadas).toBe(0);
  });

  it("el correo del emisor sin confirmar: 404, y Stripe ni se crea", async () => {
    estado.usuario = { id: YO, email: "ceo@example.com", emailConfirmado: false };
    await expect(pagina()).rejects.toMatchObject({ digest: expect.stringContaining("404") });
    expect(estado.llamadas).toBe(0);
  });

  it("sin sesión: 404", async () => {
    estado.usuario = null;
    await expect(pagina()).rejects.toMatchObject({ digest: expect.stringContaining("404") });
    expect(estado.llamadas).toBe(0);
  });

  it("el lector del histórico, por sí solo, tampoco le da nada a quien no emite (ni crea Stripe)", async () => {
    estado.locale = "es";
    estado.messages = mensajesDe("es");
    for (const usuario of [null, { id: "u", email: "otra@example.com", emailConfirmado: true }, { id: YO, email: "ceo@example.com", emailConfirmado: false }]) {
      expect(await HistorialDelPrograma({ usuario, locale: "es" })).toBeNull();
    }
    expect(estado.llamadas).toBe(0);
  });

  it("con el programa apagado, ni el emisor: 404", async () => {
    vi.stubEnv("BVSALA_STARTUPS", "0");
    await expect(pagina()).rejects.toMatchObject({ digest: expect.stringContaining("404") });
    expect(estado.llamadas).toBe(0);
  });
});

describe("el emisor ve el histórico debajo del formulario", () => {
  it("la sección, los totales, la fila con su estado y desenlace, su código, el enlace a Stripe y el botón del CSV", async () => {
    vi.stubEnv("BVSALA_STARTUPS_SOCIOS", "p01=Socio Uno");
    estado.subs = VARIADAS;
    estado.sesiones = SESIONES;
    const { html, historial } = await seccion("es");
    expect(historial.tipo).toBe("ok");
    const texto = legible(html);
    expect(texto).toContain("Histórico del programa");
    expect(texto).toContain("Exportar CSV");
    // La empresa: el dominio delante (el dato verificado), y debajo el nombre de facturación con su país.
    expect(html).toMatch(/<b class="sth-empresa-n">acme\.io<\/b><span class="sth-empresa-d">Facturación: Acme Robotics SL · España<\/span>/);
    expect(texto).toContain("ana@acme.io");
    expect(texto).toContain("p01");
    expect(texto).toContain("Socio Uno");
    // Hay otro emisor (beta.dev): «emitido por ti» distingue las tuyas.
    expect(texto).toContain("Emitido por ti");
    // Los estados y los desenlaces, en palabras.
    expect(texto).toContain("En su año gratis");
    expect(texto).toContain("Primer cobro fallido");
    expect(texto).toContain("Impagada");
    expect(texto).toContain("Canceló durante el año gratis");
    expect(texto).toContain("Año gratis terminado sin pasar a pago");
    expect(texto).toContain("Canceló después de pagar");
    expect(texto).toContain("De pago");
    expect(texto).toContain("Pendiente de pago");
    expect(texto).toContain("En pausa");
    expect(texto).toContain("Cliente borrado en Stripe");
    expect(texto).toContain("Modo de prueba");
    expect(texto).toContain("Otro estado (algo_nuevo)");
    // Lo que pasará al acabar el año gratis: las cinco salidas.
    expect(texto).toMatch(/Tiene tarjeta: se le cobrará el 2 mar 2027/);
    expect(texto).toMatch(/Sin cancelación automática: se le facturará el 20 mar 2027/);
    expect(texto).toContain("Sin tarjeta: se cancelará sola");
    expect(texto).toContain("Se cancela al terminar");
    expect(texto).toContain("Sin tarjeta: se pondrá en pausa");
    expect(texto).toContain("Termina mañana");
    expect(texto).toContain("Termina hoy");
    // «Próximas en terminar»: las dos salidas del plan (C2 con tarjeta, y sin la cancelación automática).
    expect(texto).toContain("Con tarjeta: se cobrará");
    expect(texto).toContain("Sin cancelación automática: se facturará");
    // Canceló durante el año gratis: «gratis hasta» tachado, y el lector de pantalla oye que era la fecha prevista.
    expect(html).toMatch(/<s class="sth-tachada">4 ene 2028<\/s><span class="sr-only"> \(fecha prevista; terminó antes\)<\/span>/);
    // Las fechas, en UTC, y dicho.
    expect(texto).toContain("Fechas en UTC.");
    // Los enlaces sin completar: el abierto y el caducado.
    expect(texto).toContain("Enlaces abiertos sin completar");
    expect(texto).toContain("omega.dev");
    expect(texto).toMatch(/Abierto hasta el 2 mar 2027/);
    expect(texto).toContain("Caducado");
    expect(texto).toContain("Cubre los últimos 30 días.");
    // Stripe, en otra pestaña, avisado, y con /test/ en modo de prueba.
    expect(html).toContain('href="https://dashboard.stripe.com/subscriptions/sub_1Acme" target="_blank" rel="noopener noreferrer"');
    expect(html).toContain('href="https://dashboard.stripe.com/test/subscriptions/sub_1Gamma"');
    expect(texto).toContain("(se abre en una pestaña nueva)");
    // Una tabla de verdad: nombre accesible y cabeceras de columna; el número junto a «Empresas» son suscripciones.
    expect(html).toContain('<caption class="ui-dtc__caption">Empresas</caption>');
    expect(html).toContain('<th scope="col"');
    expect(texto).toContain("14 suscripciones");
    expect(html).toMatch(/<section class="sth" aria-labelledby="sth-titulo">/);
    // Las tres tablas se apilan en fichas en un móvil (también la de los códigos).
    expect(html.match(/data-narrow="stack"/g)).toHaveLength(3);
  });

  it("los totales: empresas, en su año gratis, convertidas, sin pasar a pago, bajas y las que acaban pronto", async () => {
    estado.subs = VARIADAS;
    const { html, historial } = await seccion("es");
    if (historial.tipo !== "ok") throw new Error(historial.tipo);
    expect(historial.contadores).toMatchObject({
      empresas: 14,
      enPrueba: 5,
      seCobraran: 1,
      seFacturaran: 1,
      convertidas: 3,
      conProblemasDePago: 1,
      sinPasarAPago: 2,
      primerCobroFallido: 1,
      bajas: 2,
      bajasTrasPagar: 1,
      proximas: 3,
    });
    const texto = legible(html);
    expect(texto).toContain("Convertidas a pago 3 1 con el pago atrasado");
    expect(texto).toContain("Sin pasar a pago 2 1 con el primer cobro fallido");
    expect(texto).toContain("Bajas 2 1 después de pagar");
    expect(texto).toContain("1 sin cancelación automática: se le facturará");
  });

  it("con un solo emisor, sin «emitido por ti» (saldría en todas); sin problemas de pago, sin subtítulo", async () => {
    estado.subs = [sub(), sub({ id: "sub_1Pago", status: "active", metadata: { programa: "startups", dominio: "pago.dev", emisor: YO } })];
    const texto = legible((await seccion("es")).html);
    expect(texto).not.toContain("Emitido por ti");
    expect(texto).not.toContain("Todas al día");
    expect(texto).toContain("Convertidas a pago 1 Sin pasar a pago");
  });

  it("Stripe no contesta: un aviso, ni tabla ni CSV (nada a medias)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    estado.fallar = true;
    const { html, historial } = await seccion("es");
    expect(historial).toEqual({ tipo: "error" });
    const texto = legible(html);
    expect(texto).toContain("No se ha podido leer el histórico de Stripe");
    expect(texto).not.toContain("Exportar CSV");
    expect(html).not.toContain("<table");
    expect(html).toContain('role="alert"');
  });

  it("sin ninguna empresa: el estado vacío, sin totales ni CSV; las sesiones siguen", async () => {
    estado.subs = [];
    estado.sesiones = SESIONES;
    const texto = legible((await seccion("es")).html);
    expect(texto).toContain("Todavía no hay ninguna empresa");
    expect(texto).not.toContain("Exportar CSV");
    expect(texto).toContain("omega.dev");
  });

  it("más de 500 en Stripe: el aviso de que no está todo; sesiones con tope: desde cuándo cubren", async () => {
    const { historial } = await seccion("es");
    if (historial.tipo !== "ok" || historial.sesiones.tipo !== "ok") throw new Error("sin datos");
    const jsx = await HistorialDeStartups({
      locale: "es",
      historial: { ...historial, completo: false, sesiones: { ...historial.sesiones, completo: false, desde: S("2027-02-15T00:00:00Z") } },
    });
    const html = renderToStaticMarkup(jsx);
    const texto = legible(html);
    expect(texto).toContain("Solo se muestran las primeras 500 suscripciones: Stripe tiene más.");
    expect(texto).toContain("Cubre solo desde el 15 feb 2027");
  });

  it("las sesiones no se leen: lo dice; «las empresas de arriba están completas» solo si lo están", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    estado.fallarSesiones = true;
    const { historial } = await seccion("es");
    if (historial.tipo !== "ok") throw new Error(historial.tipo);
    const completo = legible(renderToStaticMarkup(await HistorialDeStartups({ locale: "es", historial })));
    expect(completo).toContain("No se han podido leer las sesiones de pago de Stripe. Las empresas de arriba sí están completas.");
    const conTope = legible(renderToStaticMarkup(await HistorialDeStartups({ locale: "es", historial: { ...historial, completo: false } })));
    expect(conTope).toContain("No se han podido leer las sesiones de pago de Stripe.");
    expect(conTope).not.toContain("Las empresas de arriba sí están completas.");
  });

  it("ninguna sesión sin completar: lo dice", async () => {
    const texto = legible((await seccion("es")).html);
    expect(texto).toContain("Ninguno en este periodo.");
    expect(texto).toContain("Ninguno termina en los próximos 35 días.");
  });

  it("el CSV que baja es el del servidor: la cabecera en la primera línea, todo entre comillas", async () => {
    const { historial } = await seccion("es");
    if (historial.tipo !== "ok") throw new Error(historial.tipo);
    expect(historial.csv.slice(1).startsWith('"domain","billing_name","billing_country","email","partner_code"')).toBe(true);
    expect(historial.csv).toContain('"sub_1Acme"');
  });
});

describe("los doce idiomas", () => {
  for (const loc of LOCALES) {
    it(`${loc}: pinta todos los estados y desenlaces sin que falte un texto`, async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      estado.subs = VARIADAS;
      estado.sesiones = SESIONES;
      const lleno = await seccion(loc);
      expect(lleno.html).toContain("<table");
      // Con más de 500 en Stripe y más sesiones de las que se revisan: los dos avisos.
      if (lleno.historial.tipo !== "ok" || lleno.historial.sesiones.tipo !== "ok") throw new Error("sin datos");
      const tope = await HistorialDeStartups({
        locale: loc,
        historial: { ...lleno.historial, completo: false, sesiones: { ...lleno.historial.sesiones, completo: false, desde: S("2027-02-15T00:00:00Z") } },
      });
      const conTope = renderToStaticMarkup(tope);
      expect(conTope).toContain('data-tone="warn"');
      expect(conTope).toContain("500");
      // Las sesiones no se leen (con las empresas completas): su aviso, entero.
      estado.fallarSesiones = true;
      expect((await seccion(loc)).html).toContain("sth-error");
      estado.fallarSesiones = false;
      estado.subs = [];
      expect((await seccion(loc)).html).toContain("ui-estc");
      estado.fallar = true;
      expect((await seccion(loc)).html).toContain('data-tone="danger"');
      // Mientras se lee Stripe: el esqueleto, con su texto para el lector de pantalla.
      expect(renderToStaticMarkup(await HistorialCargando({ locale: loc }))).toMatch(/aria-busy="true"[\s\S]*sr-only">[^<]+</);
    });
  }

  it("ninguna clave del histórico falta ni sobra en ningún idioma, y ningún texto lleva una comilla recta", () => {
    const claves = (loc: string) => {
      const m = mensajesDe(loc) as { dashboard: { startups: { history: Record<string, string> } } };
      return m.dashboard.startups.history;
    };
    const base = Object.keys(claves("en")).sort();
    for (const loc of LOCALES) {
      expect(Object.keys(claves(loc)).sort(), loc).toEqual(base);
      for (const [k, v] of Object.entries(claves(loc))) expect(v.includes("'"), `${loc}.${k}`).toBe(false);
    }
  });
});
