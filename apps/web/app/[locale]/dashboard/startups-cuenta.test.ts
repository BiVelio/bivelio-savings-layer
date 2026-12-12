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
 *    Gratis hasta el …» y cuándo y cómo acaba.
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
  it("⛔ con el programa APAGADO, ni tarjeta ni cambio: los botones de pago, como siempre", async () => {
    vi.stubEnv("BVSALA_STARTUPS_SECRETO", SECRETO);
    usar("en");
    const { tarjeta, tira } = await pagina({ vale: valeDe() });
    expect(tarjeta).toBeNull();
    expect(tira.sinBotonesDeCompra).toBe(false);
  });

  it("encendido y con el vale bueno: la tarjeta lista, con el vale, la fecha del final y 10 asientos; y sin botones de pago", async () => {
    encender();
    usar("en");
    const vale = valeDe();
    const { tarjeta, tira } = await pagina({ vale, period: "yearly" });
    expect(tarjeta).toEqual({ estado: "listo", vale, fin: "January 4, 2028", asientos: 10 });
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
    const html = await pintarTarjeta(loc, { estado: "listo", vale: "v1.a.b", fin: "FECHA-DE-PRUEBA", asientos: 10 });
    const texto = legible(html);
    expect(html).toContain('class="btn btn-primary"');
    expect(texto).toContain(m.activate);
    expect(texto).toContain(m.title);
    expect(texto).toContain("FECHA-DE-PRUEBA");
    expect(texto).toMatch(/\b10\b/);
    // El vale no se pinta en el HTML: viaja solo en el cuerpo del POST.
    expect(html).not.toContain("v1.a.b");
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
      "startups_tarjeta_guardada",
      "correo_desechable",
      "correo_sin_verificar",
      "startups_no_configurado",
      "no_encontrado",
    ]) {
      expect(ruta, code).toContain(`"${code}"`);
      expect(ERRORES_DEL_VALE[code], code).toBeTruthy();
    }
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
    expect(await bannerDe({ checkout: "success", programa: "startups" })).toMatchObject({ resultado: "success", anoGratis: true });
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
            createElement(CheckoutBanner, { resultado: "success", activo: false, anoGratis }),
          ),
        ),
      );
    const sinEtiquetas = (k: string) => legible(m.checkoutBanner[k]!.replace(/<\/?b>/g, ""));
    const gratis = pintar(true);
    expect(gratis).toContain(sinEtiquetas("successPendingStartups"));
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
  it("con el programa aprovisionado, el estado dice «Free until <fecha>» y la nota explica cómo acaba", async () => {
    encender();
    const html = await pintarTira("en", EN_EL_ANO_GRATIS);
    const texto = legible(html);
    expect(/<h2 id="acct-plan-titulo"[^>]*>([^<]*)<\/h2>/.exec(html)?.[1]).toBe("Team");
    expect(texto).toContain("Free until January 4, 2028");
    expect(texto).not.toContain("Subscription active");
    expect(texto).toContain("Your free year ends on January 4, 2028.");
    expect(texto).toContain("before you go over 10 seats");
  });

  it.each(LOCALES)("%s: la fecha en el estado y en la nota", async (loc) => {
    encender();
    const m = mensajesDe(loc).dashboard.accountPlanStrip;
    const fecha = new Intl.DateTimeFormat(loc, { dateStyle: "long", timeZone: "UTC" }).format(new Date("2028-01-04T23:59:59Z"));
    const texto = legible(await pintarTira(loc, EN_EL_ANO_GRATIS));
    expect(texto).toContain(legible(m.statusFreeUntil!.replace("{date}", fecha)));
    expect(texto).not.toContain(legible(m.statusActive!));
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
