import { readFileSync } from "node:fs";
import { createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider, createTranslator, type AbstractIntlMessages } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { firmarVale } from "@/lib/billing/startups";
import type { OrgContext } from "./data";

/**
 * UNTWICE FOR STARTUPS EN LA PÁGINA DE CUENTA (/<l>/dashboard/account?vale=…).
 *
 *  · Con el programa APAGADO, `?vale=` no existe para la página: ni tarjeta ni
 *    cambio alguno.
 *  · Encendido, el vale bueno enseña «Activa tu año gratis de Team» (con la
 *    fecha del final y los asientos) y aparta los botones de pago; cualquier
 *    otro caso explica por qué no, sin botón. El vale sale de la barra de
 *    direcciones al montar la tarjeta.
 *  · Con la suscripción del año en prueba, la tarjeta del plan dice «Team ·
 *    Gratis hasta el … · después, <cuota>/año» y cuándo y cómo acaba.
 *  · CON TARJETA Y RENOVACIÓN AUTOMÁTICA (decisión del CEO del 12-12-2026): la
 *    tarjeta de activación, la de vuelta de Stripe y la del plan dicen que se
 *    pide tarjeta para verificar la empresa, que hoy se pagan 0 €, que el día
 *    del final el plan Team anual se renueva solo al precio publicado salvo que
 *    se cancele antes, cómo se cancela («Gestionar plan») y que avisamos 30 y 7
 *    días antes. Ningún «no se cobra nada» ni «vuelve a Measure» del programa.
 *  · CANCELAR, GRATIS HASTA EL DÍA ANTES DEL COBRO (decisión A del CEO del
 *    13-12-2026): todos los textos del programa que hablan de cancelar (la
 *    activación, la vuelta de Stripe, la nota del plan, el portal sin
 *    configuración y el formulario público) lo dicen, y que una vez cobrado el
 *    segundo año no se reembolsa. Donde la app conoce la fecha, «antes del
 *    <fin del año gratis>». Ningún «cuando quieras» sin ese límite.
 *  · CANCELADO EN EL PORTAL (sigue `trialing` con `cancel_at_period_end`): la
 *    tarjeta del plan dice «no se renovará» y que no se cobrará nada, en vez de
 *    seguir anunciando la cuota. Y la cuota y los asientos de la renovación son
 *    los de la suscripción (`ctx.seats`), no la constante del programa.
 *
 * Las piezas se pintan con los mensajes de verdad de los 12 idiomas; Supabase
 * y Stripe no se tocan.
 */

const LOCALES = ["ca", "de", "en", "es", "fr", "id", "it", "nl", "pl", "pt", "tr", "vi"] as const;
const mensajesDe = (loc: string) =>
  JSON.parse(readFileSync(new URL(`../../../messages/${loc}.json`, import.meta.url), "utf8")) as AbstractIntlMessages & {
    dashboard: { startups: Record<string, string>; accountPlanStrip: Record<string, string> };
  };
const fuente = (ruta: string) => readFileSync(new URL(ruta, import.meta.url), "utf8");

const SECRETO = "secreto-de-pega-para-las-pruebas-0123456789";
const EMISOR = "22222222-2222-4222-8222-222222222222";
const CORREO = "ana@acme.io";
const AHORA = Date.parse("2027-01-04T10:00:00Z");
const PRECIOS = { pro: ["price_pro_m", "price_pro_y"], equipo: ["price_team_m", "price_team_y"] };

const estado = vi.hoisted(() => ({
  locale: "en",
  messages: {} as Record<string, unknown>,
  ctx: null as unknown,
  email: "ana@acme.io",
  confirmado: true,
}));
const lanzar = (e: Error) => {
  throw e;
};

vi.mock("next-intl/server", () => ({
  getTranslations: async (ns: string | { namespace: string }) =>
    createTranslator({
      locale: estado.locale,
      messages: estado.messages as AbstractIntlMessages,
      namespace: (typeof ns === "string" ? ns : ns.namespace) as never,
      onError: lanzar,
    }),
  getLocale: async () => estado.locale,
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href }: { children: ReactNode; href: unknown }) => createElement("a", { href: typeof href === "string" ? href : "#" }, children),
}));
vi.mock("@/app/[locale]/dashboard/load", () => ({
  loadDashboard: async () => ({
    user: { id: "11111111-1111-1111-1111-111111111111", email: estado.email, emailConfirmado: estado.confirmado },
    ctx: estado.ctx,
    asientos: { usados: null, rotacionEsteMes: false },
  }),
}));
vi.mock("@/lib/stripe/pricing", async (original) => {
  const real = await original<typeof import("@/lib/stripe/pricing")>();
  return { ...real, tarifasDeLosPlanes: async () => real.TARIFAS_RESPALDO };
});
vi.mock("@/lib/stripe/env", async (original) => ({
  ...(await original<typeof import("@/lib/stripe/env")>()),
  preciosSinComision: () => PRECIOS,
}));
// La espera de la vuelta de Stripe refresca con el router: aquí no hace falta.
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ refresh: () => {} }),
}));
// Los botones de pago, de pega: aquí solo importa si están o no.
vi.mock("@/app/[locale]/dashboard/components/BillingButtons", () => ({
  BillingButtons: () => createElement("div", { "data-botones-de-pago": "" }),
}));

const SIN_PLAN: OrgContext = { org: { name: "Acme", plan: "free" }, role: "owner", seats: null, subscription: null, license: null, serviceAccount: null };
const EN_EL_ANO_GRATIS: OrgContext = {
  org: { name: "Acme", plan: "pro" },
  role: "owner",
  seats: 10,
  subscription: { status: "trialing", currentPeriodEnd: "2028-01-04T23:59:59.000Z", pastDueSince: null, priceId: "price_team_y" },
  license: null,
  serviceAccount: null,
  medir: "de-pago",
};

/** Lo que el servidor le pasa a la tarjeta, con valores reconocibles para buscarlos en el HTML. */
const TERMINOS = { renovacion: { hoy: "HOY-0", anual: "ANUAL-1290", extraAnual: "EXTRA-120" }, avisos: [30, 7] as const };
/** La etiqueta del botón del portal en cada idioma, sin la flecha: es lo que los textos dicen que hay que pulsar. */
const etiquetaDelPortal = (loc: string) => mensajesDe(loc).dashboard.accountPlanStrip.managePlan!.replace(/\s*→\s*$/, "");

const valeDe = (email = CORREO, ahora = AHORA - 3600_000) =>
  firmarVale({ email, socio: "p01", dominio: "acme.io", emisor: EMISOR }, { secreto: SECRETO, ahora }).vale;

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
    .replace(/[  ]/g, " ")
    .replace(/\s+/g, " ");

function usar(locale: string, ctx: OrgContext = SIN_PLAN) {
  estado.locale = locale;
  estado.messages = mensajesDe(locale);
  estado.ctx = ctx;
}

async function pagina(consulta: Record<string, string>) {
  const { default: AccountPage } = await import("./account/page");
  const { StartupsActivacion } = await import("./components/StartupsActivacion");
  const { AccountPlanStrip } = await import("./components/AccountPlanStrip");
  const arbol = await AccountPage({ searchParams: Promise.resolve(consulta) });
  return { tarjeta: elementos(arbol, StartupsActivacion)[0] ?? null, tira: elementos(arbol, AccountPlanStrip)[0]! };
}

async function pintarTarjeta(locale: string, props: Record<string, unknown>) {
  const { StartupsActivacion } = await import("./components/StartupsActivacion");
  return renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale, messages: mensajesDe(locale), timeZone: "Europe/Madrid", onError: lanzar } as never,
      createElement(StartupsActivacion, props as never),
    ),
  );
}

async function pintarTira(locale: string, ctx: OrgContext, extra: Record<string, unknown> = {}) {
  usar(locale, ctx);
  const { AccountPlanStrip } = await import("./components/AccountPlanStrip");
  return renderToStaticMarkup(await AccountPlanStrip({ email: CORREO, ctx, ...extra }));
}

function encender() {
  vi.stubEnv("BVSALA_STARTUPS", "1");
  vi.stubEnv("BVSALA_STARTUPS_SECRETO", SECRETO);
  vi.stubEnv("STRIPE_PORTAL_CONFIGURATION_ID_STARTUPS", "bpc_startups");
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(AHORA);
  estado.email = CORREO;
  estado.confirmado = true;
  vi.stubEnv("BVSALA_STARTUPS", "");
  vi.stubEnv("BVSALA_STARTUPS_SECRETO", "");
  vi.stubEnv("STRIPE_PORTAL_CONFIGURATION_ID_STARTUPS", "");
  vi.stubEnv("STRIPE_PROMO_BLACK_FRIDAY", "");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("la página de Cuenta con ?vale=", () => {
  it("⛔ con el programa APAGADO: la tarjeta dice que el enlace ya no está activo (`cerrado`, sin el vale), y los botones de pago, como siempre", async () => {
    // Hasta el 15-12-2026 la página ignoraba `?vale=` con el programa apagado:
    // quien abría su enlace no veía ni el botón ni el porqué (app-H6).
    vi.stubEnv("BVSALA_STARTUPS_SECRETO", SECRETO);
    usar("en");
    const { tarjeta, tira } = await pagina({ vale: valeDe() });
    expect(tarjeta).toMatchObject({ estado: "cerrado", vale: null });
    expect(tira.sinBotonesDeCompra).toBe(false);
  });

  it("encendido y con el vale bueno: la tarjeta lista, con el vale, la fecha del final y 10 asientos; y sin botones de pago", async () => {
    encender();
    usar("en");
    const vale = valeDe();
    const { tarjeta, tira } = await pagina({ vale, period: "yearly" });
    expect(tarjeta).toEqual({
      estado: "listo",
      vale,
      fin: "January 4, 2028",
      asientos: 10,
      // De los Prices de Team (aquí, su respaldo de planes.ts), formateados en el servidor.
      renovacion: { hoy: "€0", anual: "€1,290", extraAnual: "€120" },
      avisos: [30, 7],
    });
    expect(tira.sinBotonesDeCompra).toBe(true);
  });

  it("⛔ cualquier otro caso: la tarjeta explica, SIN el vale (no hay botón que lo envíe)", async () => {
    encender();
    const casos: [string, Record<string, string>, OrgContext, string][] = [
      ["manipulado", { vale: valeDe().slice(0, -2) + "zz" }, SIN_PLAN, "invalido"],
      ["caducado", { vale: valeDe(CORREO, AHORA - 20 * 86_400_000) }, SIN_PLAN, "caducado"],
      ["de otro correo", { vale: valeDe("eva@acme.io") }, SIN_PLAN, "otro_correo"],
      ["ya en el año gratis", { vale: valeDe() }, EN_EL_ANO_GRATIS, "ya_activo"],
      ["ya paga", { vale: valeDe() }, { ...EN_EL_ANO_GRATIS, subscription: { ...EN_EL_ANO_GRATIS.subscription!, status: "active" } }, "ya_suscrito"],
      ["un member", { vale: valeDe() }, { ...SIN_PLAN, role: "member" }, "solo_propietario"],
      // `billing` y `admin` compran, pero el año gratis solo lo activa el propietario.
      ["un billing", { vale: valeDe() }, { ...SIN_PLAN, role: "billing" }, "solo_propietario"],
      ["un admin", { vale: valeDe() }, { ...SIN_PLAN, role: "admin" }, "solo_propietario"],
    ];
    for (const [nombre, consulta, ctx, esperado] of casos) {
      usar("en", ctx);
      const { tarjeta, tira } = await pagina(consulta);
      expect(tarjeta, nombre).toMatchObject({ estado: esperado, vale: null });
      expect(tira.sinBotonesDeCompra, nombre).toBe(false);
    }
  });

  it("sin secreto o sin el portal «startups», no se ofrece activar", async () => {
    encender();
    vi.stubEnv("STRIPE_PORTAL_CONFIGURATION_ID_STARTUPS", "");
    usar("en");
    expect((await pagina({ vale: valeDe() })).tarjeta).toMatchObject({ estado: "no_disponible", vale: null });
  });

  it("⛔ un enlace anulado (BVSALA_STARTUPS_VALES_ANULADOS, aquí por su emisor): sin botón", async () => {
    encender();
    vi.stubEnv("BVSALA_STARTUPS_VALES_ANULADOS", EMISOR);
    usar("en");
    const { tarjeta, tira } = await pagina({ vale: valeDe() });
    expect(tarjeta).toMatchObject({ estado: "anulado", vale: null });
    expect(tira.sinBotonesDeCompra).toBe(false);
  });

  it("sin organización todavía (la activación la crea con él de propietario): listo", async () => {
    encender();
    usar("en", { ...SIN_PLAN, org: null, role: null });
    expect((await pagina({ vale: valeDe() })).tarjeta).toMatchObject({ estado: "listo" });
  });

  it("de vuelta de Stripe sin activar (`?checkout=cancelled&programa=startups`): la pista de volver a abrir el enlace", async () => {
    encender();
    usar("en");
    expect((await pagina({ checkout: "cancelled", programa: "startups" })).tarjeta).toMatchObject({ estado: "cancelado", vale: null });
    // Sin el programa en la URL, o con el programa apagado, nada.
    expect((await pagina({ checkout: "cancelled" })).tarjeta).toBeNull();
    vi.stubEnv("BVSALA_STARTUPS", "");
    expect((await pagina({ checkout: "cancelled", programa: "startups" })).tarjeta).toBeNull();
  });
});

describe("la tarjeta pintada, en los 12 idiomas", () => {
  it.each(LOCALES)("%s: el botón «Activa tu año gratis de Team», con la fecha y los asientos", async (loc) => {
    const m = mensajesDe(loc).dashboard.startups;
    const html = await pintarTarjeta(loc, { estado: "listo", vale: "v1.a.b", fin: "FECHA-DE-PRUEBA", asientos: 10, ...TERMINOS });
    const texto = legible(html);
    expect(html).toContain('class="btn btn-primary"');
    expect(texto).toContain(m.activate);
    expect(texto).toContain(m.title);
    expect(texto).toContain("FECHA-DE-PRUEBA");
    expect(texto).toMatch(/\b10\b/);
    // El vale no se pinta en el HTML: viaja solo en el cuerpo del POST.
    expect(html).not.toContain("v1.a.b");
  });

  it.each(LOCALES)("%s: ANTES del botón, las condiciones: tarjeta, 0 € hoy, renovación al precio publicado, cómo cancelar y los avisos", async (loc) => {
    const m = mensajesDe(loc).dashboard.startups;
    const html = await pintarTarjeta(loc, { estado: "listo", vale: "v1.a.b", fin: "FECHA-DE-PRUEBA", asientos: 10, ...TERMINOS });
    const texto = legible(html);
    // Lo que se paga hoy y al renovar, tal como llega del servidor.
    for (const cifra of ["HOY-0", "ANUAL-1290", "EXTRA-120"]) expect(texto, `${loc} ${cifra}`).toContain(cifra);
    // Los tres párrafos, enteros y con sus valores.
    const con = (k: string, v: Record<string, string>) => legible(Object.entries(v).reduce((acc, [a, b]) => acc.split(`{${a}}`).join(b), m[k]!));
    expect(texto).toContain(con("body", { seats: "10", date: "FECHA-DE-PRUEBA", today: "HOY-0" }));
    expect(texto).toContain(con("renewal", { seats: "10", date: "FECHA-DE-PRUEBA", price: "ANUAL-1290", extra: "EXTRA-120" }));
    expect(texto).toContain(con("cancel", { date: "FECHA-DE-PRUEBA", firstReminder: "30", lastReminder: "7" }));
    // Cómo se cancela: el botón del portal, con su nombre en ese idioma.
    expect(m.cancel).toContain(etiquetaDelPortal(loc));
    // Las condiciones van ANTES del botón que manda a Stripe.
    expect(html.indexOf("ANUAL-1290")).toBeLessThan(html.indexOf('class="btn btn-primary"'));
  });

  it.each(LOCALES)("%s: los estados sin botón dicen su motivo, y no hay botón", async (loc) => {
    const m = mensajesDe(loc).dashboard;
    const { MENSAJE_DEL_ESTADO } = await import("./components/StartupsActivacion");
    for (const [estadoDeLaTarjeta, clave] of Object.entries(MENSAJE_DEL_ESTADO)) {
      const html = await pintarTarjeta(loc, { estado: estadoDeLaTarjeta, vale: null, fin: "x", asientos: 10 });
      const [rama, hoja] = clave.split(".") as [keyof typeof m, string];
      expect(legible(html), `${loc} ${estadoDeLaTarjeta}`).toContain(legible((m[rama] as Record<string, string>)[hoja]!));
      expect(html).not.toContain("<button");
    }
  });

  it("⛔ al montar, la tarjeta quita ?vale= de la barra (en el efecto, con la función probada en startups.test.ts)", () => {
    const src = fuente("./components/StartupsActivacion.tsx");
    expect(src).toMatch(/useEffect\(\(\) => \{\s*quitarValeDeLaBarra\(window\);\s*\}, \[\]\);/);
    // El botón manda el vale al checkout, en el cuerpo (nunca en la URL).
    expect(src).toContain('fetch("/api/stripe/checkout"');
    expect(src).toContain("JSON.stringify({ vale, locale })");
  });

  it("todos los `code` de la rama del vale tienen su mensaje en los 12 idiomas", async () => {
    const { ERRORES_DEL_VALE } = await import("./components/StartupsActivacion");
    const ruta = fuente("../../api/stripe/checkout/route.ts");
    for (const code of [
      "vale_invalido",
      "vale_caducado",
      "vale_otro_correo",
      "vale_anulado",
      "vale_usado",
      "activacion_en_curso",
      "startups_solo_propietario",
      "correo_desechable",
      "correo_sin_verificar",
      "startups_no_configurado",
      "no_encontrado",
    ]) {
      expect(ruta, code).toContain(`"${code}"`);
      expect(ERRORES_DEL_VALE[code], code).toBeTruthy();
    }
    // La guarda de «tarjeta guardada» se retiró el 12-12-2026: ni la ruta la
    // responde ni la tarjeta la traduce.
    expect(ruta).not.toContain('"startups_tarjeta_guardada"');
    expect(ERRORES_DEL_VALE).not.toHaveProperty("startups_tarjeta_guardada");
    for (const loc of LOCALES) {
      const m = mensajesDe(loc).dashboard as unknown as Record<string, Record<string, string>>;
      for (const clave of Object.values(ERRORES_DEL_VALE)) {
        const [rama, hoja] = clave.split(".") as [string, string];
        expect(m[rama]![hoja], `${loc} ${clave}`).toBeTruthy();
      }
    }
  });
});

describe("la vuelta de Stripe tras activar el año gratis (`?checkout=success&programa=startups`)", () => {
  async function bannerDe(consulta: Record<string, string>) {
    const { default: AccountPage } = await import("./account/page");
    const { CheckoutBanner } = await import("./components/CheckoutBanner");
    return elementos(await AccountPage({ searchParams: Promise.resolve(consulta) }), CheckoutBanner)[0] ?? null;
  }

  it("la página pide el texto del año gratis solo con `programa=startups` y el programa aprovisionado", async () => {
    encender();
    usar("en");
    expect(await bannerDe({ checkout: "success", programa: "startups" })).toMatchObject({ resultado: "success", anoGratis: true, hoy: "€0" });
    expect(await bannerDe({ checkout: "success" })).toMatchObject({ resultado: "success", anoGratis: false });
    expect(await bannerDe({ checkout: "success", programa: "otra-cosa" })).toMatchObject({ anoGratis: false });
    // Sin programa (producción hoy), la vuelta de Stripe es exactamente la de siempre.
    vi.unstubAllEnvs();
    vi.stubEnv("BVSALA_STARTUPS", "");
    vi.stubEnv("STRIPE_PORTAL_CONFIGURATION_ID_STARTUPS", "");
    expect(await bannerDe({ checkout: "success", programa: "startups" })).toMatchObject({ anoGratis: false });
  });

  it.each(LOCALES)("%s: «activando tu año gratis», no «confirmando tu pago»", async (loc) => {
    const { CheckoutBanner } = await import("./components/CheckoutBanner");
    const m = mensajesDe(loc).dashboard as unknown as { checkoutBanner: Record<string, string> };
    const pintar = (anoGratis: boolean) =>
      legible(
        renderToStaticMarkup(
          createElement(
            NextIntlClientProvider,
            { locale: loc, messages: mensajesDe(loc), timeZone: "Europe/Madrid", onError: lanzar } as never,
            createElement(CheckoutBanner, { resultado: "success", activo: false, anoGratis, hoy: "HOY-0" }),
          ),
        ),
      );
    const sinEtiquetas = (k: string) => legible(m.checkoutBanner[k]!.replace(/<\/?b>/g, "").split("{today}").join("HOY-0"));
    const gratis = pintar(true);
    expect(gratis).toContain(sinEtiquetas("successPendingStartups"));
    // 0 € hoy, dicho con la cifra que llega del servidor.
    expect(m.checkoutBanner.successPendingStartups).toContain("{today}");
    expect(gratis).toContain("HOY-0");
    expect(gratis).not.toContain(sinEtiquetas("successPending"));
    expect(gratis).not.toContain(sinEtiquetas("pendingNote"));
    // Sin el año gratis, el de siempre.
    const pago = pintar(false);
    expect(pago).toContain(sinEtiquetas("successPending"));
    expect(pago).toContain(sinEtiquetas("pendingNote"));
    // El texto tardío también tiene su versión, con la misma etiqueta.
    expect(m.checkoutBanner.successLateStartups).toMatch(/^<b>[^<]+<\/b> /);
  });
});

describe("la tarjeta del plan durante el año gratis: «Team · Gratis hasta el …»", () => {
  it("con el programa aprovisionado: «Team · Free until <fecha> · then <cuota>/year», y la nota dice que se renueva y cómo cancelar", async () => {
    encender();
    const html = await pintarTira("en", EN_EL_ANO_GRATIS);
    const texto = legible(html);
    expect(/<h2 id="acct-plan-titulo"[^>]*>([^<]*)<\/h2>/.exec(html)?.[1]).toBe("Team");
    // La cuota es la de Team anual (aquí, el respaldo de planes.ts): la misma que cobra la renovación.
    expect(texto).toContain("Free until January 4, 2028 · then €1,290/year");
    expect(texto).not.toContain("Subscription active");
    expect(texto).toContain("Your free year ends on January 4, 2028.");
    expect(texto).toContain("renews automatically at its published price, €1,290 a year for 10 seats, charged to the card you added");
    expect(texto).toContain(
      "cancel free of charge in “Manage plan” up to the day before the charge, that is, before January 4, 2028: Team stays until that date and you pay nothing",
    );
    expect(texto).toContain("We'll remind you 30 and 7 days before. Once the second year has been charged, it isn't refunded.");
    expect(texto).not.toContain("cancel any time");
    expect(texto).toContain("before you go over 10 seats");
    expect(texto).not.toContain("Measure");
    expect(texto).not.toContain("add a payment method");
  });

  it.each(LOCALES)("%s: la fecha y la cuota en el estado; en la nota, la renovación, cómo cancelar y los avisos", async (loc) => {
    encender();
    const m = mensajesDe(loc).dashboard.accountPlanStrip;
    const fecha = new Intl.DateTimeFormat(loc, { dateStyle: "long", timeZone: "UTC" }).format(new Date("2028-01-04T23:59:59Z"));
    const { terminosDeLaRenovacion } = await import("@/lib/legal/precios-publicados");
    const { TARIFAS_RESPALDO } = await import("@/lib/stripe/pricing");
    const cuota = terminosDeLaRenovacion(loc, TARIFAS_RESPALDO).anual;
    const texto = legible(await pintarTira(loc, EN_EL_ANO_GRATIS));
    expect(texto).toContain(legible(m.statusFreeUntil!.replace("{date}", fecha).replace("{price}", cuota)));
    expect(texto).not.toContain(legible(m.statusActive!));
    const nota = Object.entries({ date: fecha, price: cuota, seats: "10", firstReminder: "30", lastReminder: "7" }).reduce(
      (acc, [a, b]) => acc.split(`{${a}}`).join(b),
      m.freeYearNote!,
    );
    expect(texto).toContain(legible(nota));
    // Cómo se cancela: el botón del portal que sí ve, con su nombre en ese idioma.
    expect(m.freeYearNote).toContain(etiquetaDelPortal(loc));
  });

  it("⛔ con el interruptor apagado, mientras el portal «startups» siga puesto, el año gratis se sigue viendo", async () => {
    vi.stubEnv("STRIPE_PORTAL_CONFIGURATION_ID_STARTUPS", "bpc_startups");
    expect(legible(await pintarTira("en", EN_EL_ANO_GRATIS))).toContain("Free until January 4, 2028");
  });

  it("⛔ sin el programa (producción hoy), una suscripción en prueba se pinta como siempre", async () => {
    const texto = legible(await pintarTira("en", EN_EL_ANO_GRATIS));
    expect(texto).toContain("Subscription active");
    expect(texto).not.toContain("Free until");
    expect(texto).not.toContain("Your free year");
  });

  it("los botones de pago se apartan solo con el año listo para activarse y sin plan; el portal de quien ya tiene plan, nunca", async () => {
    expect(await pintarTira("en", SIN_PLAN)).toContain("data-botones-de-pago");
    expect(await pintarTira("en", SIN_PLAN, { sinBotonesDeCompra: true })).not.toContain("data-botones-de-pago");
    encender();
    expect(await pintarTira("en", EN_EL_ANO_GRATIS, { sinBotonesDeCompra: true })).toContain("data-botones-de-pago");
  });
});

describe("⛔ el año gratis CANCELADO en el portal (sigue `trialing` con `cancel_at_period_end`)", () => {
  const CANCELADO: OrgContext = {
    ...EN_EL_ANO_GRATIS,
    subscription: { ...EN_EL_ANO_GRATIS.subscription!, cancelAtPeriodEnd: true },
  };

  it("«Free until <fecha> · won't renew», y la nota dice que Team sigue hasta ese día y que no se cobrará nada", async () => {
    encender();
    const texto = legible(await pintarTira("en", CANCELADO));
    expect(texto).toContain("Free until January 4, 2028 · won't renew");
    expect(texto).toContain(
      "You cancelled the renewal: Team stays until January 4, 2028 and nothing will be charged to your card. Changed your mind? Write to support@bivelio.com.",
    );
    // Nada de lo que anuncia el cobro: ni la cuota, ni «se renueva», ni la tarjeta, ni los avisos.
    expect(texto).not.toContain("then €1,290/year");
    expect(texto).not.toContain("renews automatically");
    expect(texto).not.toContain("charged to the card you added");
    expect(texto).not.toContain("We'll remind you");
    expect(texto).not.toContain("Subscription active");
  });

  it.each(LOCALES)("%s: el estado y la nota de la cancelación, con la fecha; sin la nota de la renovación", async (loc) => {
    encender();
    const m = mensajesDe(loc).dashboard.accountPlanStrip;
    const fecha = new Intl.DateTimeFormat(loc, { dateStyle: "long", timeZone: "UTC" }).format(new Date("2028-01-04T23:59:59Z"));
    const texto = legible(await pintarTira(loc, CANCELADO));
    expect(texto).toContain(legible(m.statusFreeUntilCancelled!.split("{date}").join(fecha)));
    expect(texto).toContain(legible(m.freeYearCancelledNote!.split("{date}").join(fecha)));
    const { terminosDeLaRenovacion } = await import("@/lib/legal/precios-publicados");
    const { TARIFAS_RESPALDO } = await import("@/lib/stripe/pricing");
    const cuota = terminosDeLaRenovacion(loc, TARIFAS_RESPALDO).anual;
    expect(texto).not.toContain(legible(m.statusFreeUntil!.replace("{date}", fecha).replace("{price}", cuota)));
    expect(texto).not.toContain(legible(cuota));
  });

  it("sin la marca (o con `false`), la de siempre: se renueva y se dice la cuota", async () => {
    encender();
    const sinMarca = legible(await pintarTira("en", EN_EL_ANO_GRATIS));
    const noCancelada = legible(
      await pintarTira("en", { ...EN_EL_ANO_GRATIS, subscription: { ...EN_EL_ANO_GRATIS.subscription!, cancelAtPeriodEnd: false } }),
    );
    for (const texto of [sinMarca, noCancelada]) {
      expect(texto).toContain("Free until January 4, 2028 · then €1,290/year");
      expect(texto).not.toContain("won't renew");
      expect(texto).not.toContain("You cancelled");
    }
  });

  it("⛔ una suscripción de pago normal cancelada al final del periodo no cambia (la marca solo cuenta en el año gratis)", async () => {
    encender();
    const texto = legible(
      await pintarTira("en", { ...EN_EL_ANO_GRATIS, subscription: { ...EN_EL_ANO_GRATIS.subscription!, status: "active", cancelAtPeriodEnd: true } }),
    );
    expect(texto).toContain("Subscription active");
    expect(texto).not.toContain("won't renew");
  });

  it("getOrgContext lee `cancel_at_period_end` de la suscripción y lo pasa al contexto", async () => {
    const { getOrgContext } = await import("./data");
    const fila = (cancel: boolean | null) => ({
      seats: 10,
      status: "trialing",
      current_period_end: "2028-01-04T23:59:59+00:00",
      past_due_since: null,
      price_id: "price_team_y",
      cancel_at_period_end: cancel,
      created_at: "2027-01-04T10:00:00+00:00",
    });
    const columnas: string[] = [];
    const doble = (filas: Record<string, unknown>[]) => {
      const consulta = (tabla: string) => {
        const datos: Record<string, unknown>[] =
          tabla === "org_members" ? [{ role: "owner", organizations: { name: "Acme", plan: "pro" } }] : tabla === "subscriptions" ? filas : [];
        const q: Record<string, unknown> = {
          select: (c: string) => {
            if (tabla === "subscriptions") columnas.push(c);
            return q;
          },
          order: () => q,
          limit: () => q,
          eq: () => q,
          maybeSingle: async () => ({ data: datos[0] ?? null, error: null }),
          then: (res: (v: { data: unknown; error: null }) => unknown) => res({ data: datos, error: null }),
        };
        return q;
      };
      return { schema: () => ({ from: consulta }), from: consulta } as never;
    };
    const ORG = "99999999-9999-4999-8999-999999999999";
    const USUARIO = "11111111-1111-4111-8111-111111111111";
    expect((await getOrgContext(doble([fila(true)]), ORG, USUARIO)).subscription).toMatchObject({ status: "trialing", cancelAtPeriodEnd: true });
    expect((await getOrgContext(doble([fila(false)]), ORG, USUARIO)).subscription).toMatchObject({ cancelAtPeriodEnd: false });
    // Una fila con null no se da por cancelada.
    expect((await getOrgContext(doble([fila(null)]), ORG, USUARIO)).subscription).toMatchObject({ cancelAtPeriodEnd: false });
    expect(columnas[0]).toContain("cancel_at_period_end");
  });
});

describe("la cuota de la renovación sale de los asientos de la suscripción, no de la constante", () => {
  it("con 15 asientos (soporte los subió durante el año): 1.290 € + 5 × 120 € = 1.890 €, y «15 seats»", async () => {
    encender();
    const texto = legible(await pintarTira("en", { ...EN_EL_ANO_GRATIS, seats: 15 }));
    expect(texto).toContain("Free until January 4, 2028 · then €1,890/year");
    expect(texto).toContain("€1,890 a year for 15 seats");
    expect(texto).toContain("before you go over 15 seats");
    expect(texto).not.toContain("€1,290");
  });

  it("sin asientos leídos, los del programa (10): la cuota fija", async () => {
    encender();
    const texto = legible(await pintarTira("en", { ...EN_EL_ANO_GRATIS, seats: null }));
    expect(texto).toContain("then €1,290/year");
    expect(texto).toContain("€1,290 a year for 10 seats");
  });

  it("cuotaDeLaRenovacion: la cuota fija hasta los incluidos y cada extra aparte, con las tarifas de Team anual", async () => {
    const { cuotaDeLaRenovacion } = await import("@/lib/legal/precios-publicados");
    const { TARIFAS_RESPALDO } = await import("@/lib/stripe/pricing");
    expect(cuotaDeLaRenovacion("en", TARIFAS_RESPALDO, 10)).toBe("€1,290");
    expect(cuotaDeLaRenovacion("en", TARIFAS_RESPALDO, 11)).toBe("€1,410");
    expect(cuotaDeLaRenovacion("en", TARIFAS_RESPALDO, 15)).toBe("€1,890");
    // Por debajo de los incluidos, la cuota fija igual (como el Price escalonado).
    expect(cuotaDeLaRenovacion("en", TARIFAS_RESPALDO, 3)).toBe("€1,290");
  });
});

describe("la página interna /<l>/dashboard/startups (solo el emisor)", () => {
  async function abrir() {
    const { default: StartupsPage } = await import("./startups/page");
    return StartupsPage({ params: Promise.resolve({ locale: estado.locale }) });
  }

  it("⛔ con el programa apagado, 404 también para el emisor", async () => {
    vi.stubEnv("BVSALA_STARTUPS_EMISORES", "ceo@example.com");
    estado.email = "ceo@example.com";
    usar("en");
    await expect(abrir()).rejects.toThrow(/NEXT_HTTP_ERROR_FALLBACK;404|NEXT_NOT_FOUND/);
  });

  it("⛔ encendido, 404 para el emisor con el correo SIN verificar (lo mismo que la ruta que firma)", async () => {
    encender();
    vi.stubEnv("BVSALA_STARTUPS_EMISORES", "ceo@example.com");
    estado.email = "ceo@example.com";
    estado.confirmado = false;
    usar("en");
    await expect(abrir()).rejects.toThrow(/NEXT_HTTP_ERROR_FALLBACK;404|NEXT_NOT_FOUND/);
  });

  it("⛔ encendido, 404 para quien no está en BVSALA_STARTUPS_EMISORES (aunque esté en LICENSE_ISSUER_EMAILS)", async () => {
    encender();
    vi.stubEnv("BVSALA_STARTUPS_EMISORES", "ceo@example.com");
    vi.stubEnv("LICENSE_ISSUER_EMAILS", "piloto@example.com");
    estado.email = "piloto@example.com";
    usar("en");
    await expect(abrir()).rejects.toThrow(/NEXT_HTTP_ERROR_FALLBACK;404|NEXT_NOT_FOUND/);
  });

  it("para el emisor: la cabecera con los días de validez y el formulario", async () => {
    encender();
    vi.stubEnv("BVSALA_STARTUPS_EMISORES", "ceo@example.com");
    estado.email = "ceo@example.com";
    usar("en");
    const { EmisorDeVales } = await import("./components/EmisorDeVales");
    const { CabeceraDePagina } = await import("@/app/components/app/CabeceraDePagina");
    const arbol = await abrir();
    expect(elementos(arbol, EmisorDeVales)).toEqual([{ idiomaPorDefecto: "en" }]);
    expect(elementos(arbol, CabeceraDePagina)[0]).toMatchObject({
      titulo: "Activation links",
      entradilla: expect.stringContaining("expires after 14 days"),
    });
  });

  it.each(LOCALES)("%s: el formulario se pinta con sus etiquetas y ejemplos opacos (p01, example.com)", async (loc) => {
    const { EmisorDeVales } = await import("./components/EmisorDeVales");
    const m = (mensajesDe(loc).dashboard.startups as unknown as { links: Record<string, string> }).links;
    const html = renderToStaticMarkup(
      createElement(
        NextIntlClientProvider,
        { locale: loc, messages: mensajesDe(loc), timeZone: "Europe/Madrid", onError: lanzar } as never,
        createElement(EmisorDeVales, { idiomaPorDefecto: loc }),
      ),
    );
    const texto = legible(html);
    for (const clave of ["email", "partner", "domain", "locale", "create"]) expect(texto, `${loc} ${clave}`).toContain(legible(m[clave]!));
    expect(texto).toContain("p01");
    expect(texto).toContain("example.com");
  });
});

describe("⛔ el año gratis ya no es «sin tarjeta» (decisión del CEO del 12-12-2026), en los 12 idiomas", () => {
  /**
   * Las frases de antes, tal como estaban en origin/main (4d91a7e5): decían o
   * daban a entender que no se pedía tarjeta, que no se cobraba nada y que al
   * final se volvía a Measure. Ninguna puede quedar en ningún texto del catálogo.
   */
  const ANTIGUAS: Record<(typeof LOCALES)[number], string[]> = {
    en: ["Nothing is charged today", "If you don't add a payment method", "goes back to Measure", "add a payment method in “Manage plan”"],
    es: ["Hoy no se cobra nada", "no añades un método de pago", "vuelve a Measure", "añade un método de pago en «Gestionar plan»"],
    ca: ["Avui no es cobra res", "no hi afegeixes un mètode de pagament", "torna a Measure", "afegeix un mètode de pagament"],
    fr: ["Rien n’est facturé aujourd’hui", "Rien n'est débité aujourd'hui", "revient à Measure", "ajoutez un moyen de paiement"],
    it: ["Oggi non paghi nulla", "Oggi non ti addebitiamo nulla", "torna a Measure", "aggiungi un metodo di pagamento in"],
    de: ["Heute wird nichts berechnet", "zurück zu Measure", "keine Zahlungsmethode hinzufügst"],
    pt: ["Hoje não se cobra nada", "Hoje não é cobrado nada", "volta ao Measure", "não adicionares um método de pagamento"],
    tr: ["Bugün hiçbir ücret alınmaz", "Measure'a geri döner", "ödeme yöntemi eklemezseniz"],
    nl: ["Vandaag wordt er niets in rekening gebracht", "Er wordt vandaag niets afgeschreven", "terug naar Measure", "geen betaalmethode toe"],
    pl: ["Dziś nic nie zostanie pobrane", "Dziś nic nie jest pobierane", "wróci do Measure", "nie dodasz metody płatności"],
    id: ["Hari ini tidak ada biaya yang ditagihkan", "Tidak ada biaya hari ini", "kembali ke Measure", "tidak menambahkan metode pembayaran"],
    vi: ["Hôm nay bạn không bị tính phí", "quay lại Measure", "không thêm phương thức thanh toán"],
  };

  /** Todos los textos de un catálogo, en plano. */
  function plano(o: unknown, p = ""): [string, string][] {
    if (typeof o === "string") return [[p, o]];
    if (o !== null && typeof o === "object") return Object.entries(o).flatMap(([k, v]) => plano(v, p ? `${p}.${k}` : k));
    return [];
  }

  /** Los textos del programa que ve la empresa (la página interna del emisor, `startups.links`, no). */
  const DEL_PROGRAMA = (loc: string) =>
    plano(mensajesDe(loc).dashboard).filter(
      ([k]) =>
        (k.startsWith("startups.") && !k.startsWith("startups.links.")) ||
        [
          "accountPlanStrip.statusFreeUntil",
          "accountPlanStrip.statusFreeUntilCancelled",
          "accountPlanStrip.freeYearNote",
          "accountPlanStrip.freeYearCancelledNote",
          "accountPlanStrip.errPortalStartups",
        ].includes(k) ||
        /^checkoutBanner\.\w+Startups$/.test(k),
    );

  it.each(LOCALES)("%s: ninguna de las frases de antes, en todo el catálogo", (loc) => {
    const todo = plano(mensajesDe(loc));
    const quedan = ANTIGUAS[loc].flatMap((frase) => todo.filter(([, v]) => v.includes(frase)).map(([k]) => `${k}: «${frase}»`));
    expect(quedan).toEqual([]);
  });

  it.each(LOCALES)("%s: los textos del programa no mandan a nadie «de vuelta a Measure»", (loc) => {
    const conMeasure = DEL_PROGRAMA(loc).filter(([, v]) => /Measure/.test(v)).map(([k]) => k);
    expect(conMeasure).toEqual([]);
  });

  it.each(LOCALES)("%s: tarjeta, 0 € hoy, precio de la renovación y los avisos, por parámetro (ni una cifra a mano)", (loc) => {
    const d = mensajesDe(loc).dashboard as unknown as Record<string, Record<string, string>>;
    expect(d.startups!.body).toContain("{today}");
    expect(d.startups!.renewal).toEqual(expect.stringContaining("{price}"));
    expect(d.startups!.renewal).toEqual(expect.stringContaining("{extra}"));
    expect(d.startups!.renewal).toEqual(expect.stringContaining("{date}"));
    for (const k of ["firstReminder", "lastReminder", "date"]) expect(d.startups!.cancel, k).toContain(`{${k}}`);
    expect(d.accountPlanStrip!.statusFreeUntil).toContain("{price}");
    for (const k of ["price", "firstReminder", "lastReminder", "date", "seats"]) expect(d.accountPlanStrip!.freeYearNote, k).toContain(`{${k}}`);
    expect(d.checkoutBanner!.successPendingStartups).toContain("{today}");
    // Ni un dígito ni un símbolo de moneda escrito a mano en los textos que hablan
    // de dinero y de plazos: todo llega por parámetro.
    const conDinero = [
      d.startups!.body,
      d.startups!.renewal,
      d.startups!.cancel,
      d.accountPlanStrip!.statusFreeUntil,
      d.accountPlanStrip!.freeYearNote,
      d.accountPlanStrip!.statusFreeUntilCancelled,
      d.accountPlanStrip!.freeYearCancelledNote,
      d.checkoutBanner!.successPendingStartups,
    ];
    // Ya cancelado: la fecha por parámetro, y ni cuota ni avisos (no habrá renovación).
    expect(d.accountPlanStrip!.statusFreeUntilCancelled).toContain("{date}");
    expect(d.accountPlanStrip!.statusFreeUntilCancelled).not.toContain("{price}");
    expect(d.accountPlanStrip!.freeYearCancelledNote).toContain("{date}");
    expect(d.accountPlanStrip!.freeYearCancelledNote).not.toContain("{price}");
    expect(d.accountPlanStrip!.freeYearCancelledNote).toContain("support@bivelio.com");
    for (const v of conDinero) {
      expect(v).not.toMatch(/[0-9]/);
      expect(v).not.toMatch(/[€$£]/);
    }
  });

  it.each(LOCALES)("%s: el mensaje de la guarda retirada («tarjeta guardada») ya no existe", (loc) => {
    expect(mensajesDe(loc).dashboard.startups).not.toHaveProperty("savedCard");
  });

  it("⛔ el portal sin su configuración: el texto dice cómo cancelar (por soporte), en los 12 idiomas y en la ruta", () => {
    for (const loc of LOCALES) expect(mensajesDe(loc).dashboard.accountPlanStrip.errPortalStartups, loc).toContain("support@bivelio.com");
    const portal = fuente("../../api/stripe/portal/route.ts");
    expect(portal).toContain("To cancel, or for any other change, write to support@bivelio.com");
  });

  it("⛔ el código: la sesión pide la tarjeta SIEMPRE y la ruta no la esquiva", () => {
    const lib = fuente("../../../lib/billing/startups.ts");
    expect(lib).toContain('payment_method_collection: "always"');
    // Y SOLO TARJETA: sin fijarlo, en euros Checkout ofrece SEPA (un IBAN).
    expect(lib).toContain('payment_method_types: ["card"]');
    expect(lib).not.toContain('payment_method_collection: "if_required"');
    expect(lib).not.toContain("tieneMetodoDePagoGuardado");
  });
});

describe("cancelar gratis hasta el día antes del cobro; una vez cobrado, el segundo año no se reembolsa (decisión A del CEO del 13-12-2026), en los 12 idiomas", () => {
  /**
   * Por idioma: el límite para cancelar gratis, que el segundo año ya cobrado no
   * se reembolsa, «antes del <fecha>» donde la app conoce la fecha del cobro
   * (el fin del año gratis), y el «cuando quieras» de antes, que ya no se dice.
   */
  const DICE: Record<(typeof LOCALES)[number], { limite: string; sinReembolso: string; antesDe: string; antiguas: string[] }> = {
    es: { limite: "hasta el día antes del cobro", sinReembolso: "Una vez cobrado, el segundo año no se reembolsa.", antesDe: "antes del {date}", antiguas: ["cuando quieras"] },
    en: { limite: "up to the day before the charge", sinReembolso: "Once the second year has been charged, it isn't refunded.", antesDe: "before {date}", antiguas: ["any time"] },
    ca: { limite: "fins al dia abans del cobrament", sinReembolso: "Un cop cobrat, el segon any no es reemborsa.", antesDe: "abans del {date}", antiguas: ["quan vulguis"] },
    de: { limite: "bis zum Tag vor der Abbuchung", sinReembolso: "Ist das zweite Jahr einmal abgebucht, wird es nicht erstattet.", antesDe: "vor dem {date}", antiguas: ["jederzeit"] },
    fr: { limite: "jusqu’à la veille du débit", sinReembolso: "Une fois débitée, la deuxième année n’est pas remboursée.", antesDe: "avant le {date}", antiguas: ["à tout moment", "quand vous voulez"] },
    id: { limite: "hingga sehari sebelum penagihan", sinReembolso: "Setelah tahun kedua ditagih, biayanya tidak dikembalikan.", antesDe: "sebelum {date}", antiguas: ["kapan saja"] },
    it: { limite: "fino al giorno prima dell’addebito", sinReembolso: "Una volta addebitato, il secondo anno non viene rimborsato.", antesDe: "prima del {date}", antiguas: ["quando vuoi"] },
    nl: { limite: "tot de dag vóór de afschrijving", sinReembolso: "Is het tweede jaar eenmaal afgeschreven, dan wordt het niet terugbetaald.", antesDe: "vóór {date}", antiguas: ["op elk moment"] },
    pl: { limite: "do dnia poprzedzającego pobranie opłaty", sinReembolso: "Opłata za drugi rok, raz pobrana, nie podlega zwrotowi.", antesDe: "przed {date}", antiguas: ["w każdej chwili", "w dowolnym momencie"] },
    pt: { limite: "até à véspera da cobrança", sinReembolso: "Depois de cobrado, o segundo ano não é reembolsado.", antesDe: "antes de {date}", antiguas: ["quando quiseres"] },
    tr: { limite: "ücretin alınmasından bir gün öncesine kadar", sinReembolso: "İkinci yılın ücreti alındıktan sonra iade edilmez.", antesDe: "{date} tarihinden önce", antiguas: ["istediğiniz zaman", "İstediğiniz zaman"] },
    vi: { limite: "chậm nhất một ngày trước ngày trừ tiền", sinReembolso: "Sau khi đã trừ tiền cho năm thứ hai, khoản này sẽ không được hoàn lại.", antesDe: "trước {date}", antiguas: ["bất cứ lúc nào"] },
  };

  /** Los textos del programa que hablan de cancelar: los que tienen que decirlo. */
  const DE_CANCELAR = (loc: string) => {
    const m = mensajesDe(loc) as unknown as {
      dashboard: Record<string, Record<string, string>>;
      startupsSolicitud: Record<string, string>;
    };
    return {
      "startups.cancel": m.dashboard.startups!.cancel!,
      "accountPlanStrip.freeYearNote": m.dashboard.accountPlanStrip!.freeYearNote!,
      "checkoutBanner.successPendingStartups": m.dashboard.checkoutBanner!.successPendingStartups!,
      "accountPlanStrip.errPortalStartups": m.dashboard.accountPlanStrip!.errPortalStartups!,
      "startupsSolicitud.renewal": m.startupsSolicitud.renewal!,
    };
  };

  it.each(LOCALES)("%s: cada texto que habla de cancelar dice hasta cuándo es gratis y que el segundo año cobrado no se reembolsa", (loc) => {
    const d = DICE[loc];
    for (const [clave, v] of Object.entries(DE_CANCELAR(loc))) {
      expect(v, `${loc} ${clave}`).toContain(d.limite);
      expect(v, `${loc} ${clave}`).toContain(d.sinReembolso);
      for (const vieja of d.antiguas) expect(v, `${loc} ${clave}: «${vieja}»`).not.toContain(vieja);
    }
  });

  it.each(LOCALES)("%s: donde la app conoce la fecha del cobro, «antes del <fecha>», la misma que ya enseña", (loc) => {
    const d = DICE[loc];
    const textos = DE_CANCELAR(loc);
    for (const clave of ["startups.cancel", "accountPlanStrip.freeYearNote"] as const) {
      expect(textos[clave], `${loc} ${clave}`).toContain(d.antesDe);
      // La renuncia al reembolso va DESPUÉS de cómo se cancela gratis, en el mismo párrafo.
      expect(textos[clave].indexOf(d.sinReembolso), `${loc} ${clave}`).toBeGreaterThan(textos[clave].indexOf(d.limite));
    }
  });

  it("es/en: la redacción de referencia del CEO", () => {
    const es = DE_CANCELAR("es");
    const en = DE_CANCELAR("en");
    expect(es["startupsSolicitud.renewal"]).toContain(
      "Puedes cancelarlo gratis desde «Gestionar plan» hasta el día antes del cobro. Una vez cobrado, el segundo año no se reembolsa.",
    );
    expect(en["startupsSolicitud.renewal"]).toContain(
      "You can cancel free of charge from “Manage plan” up to the day before the charge. Once the second year has been charged, it isn't refunded.",
    );
    expect(es["startups.cancel"]).toContain("Puedes cancelarlo gratis desde «Gestionar plan» hasta el día antes del cobro, es decir, antes del {date}.");
    expect(en["startups.cancel"]).toContain("You can cancel free of charge from “Manage plan” up to the day before the charge, that is, before {date}.");
  });
});
