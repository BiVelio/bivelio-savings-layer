import { readFileSync } from "node:fs";
import { createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider, createTranslator, type AbstractIntlMessages } from "next-intl";
import { describe, expect, it, vi } from "vitest";

import { safeNextPath } from "@/app/auth/safe-next";
import { eleccionDelDestino } from "@/app/components/acceso/plan-de-alta";
import { nextEnElIdioma } from "@/lib/auth/next-en-el-idioma";
import { periodoElegidoDe, type PeriodoDePago } from "@/lib/billing/planes";
import { terminosDeLaOferta, terminosDeLosPlanes } from "@/lib/legal/precios-publicados";
import { urlSinParametrosSobrantes } from "@/lib/medicion/google-ads";
import { TARIFAS_RESPALDO } from "@/lib/stripe/pricing";

import { AccountPlanStrip } from "./dashboard/components/AccountPlanStrip";
import { BillingButtons, type OfertaDelPanel } from "./dashboard/components/BillingButtons";
import { PlanElegidoNotice } from "./dashboard/components/PlanElegidoNotice";
import type { OrgContext } from "./dashboard/data";

/**
 * EL PERIODO ELEGIDO EN /pricing LLEGA HASTA EL BOTÓN DE PAGO.
 *
 * Desde UnTwice #20, untwice.com/<idioma>/pricing con «Anual» elegido manda a
 * `app.untwice.com/<idioma>/signup?next=/<idioma>/dashboard?plan=pro%26period=yearly`
 * (o `plan=equipo`). El alta ya lo leía y enseñaba el precio anual, pero
 * después se perdía: el Resumen enlazaba a Cuenta solo con el plan, y Cuenta
 * enseñaba los dos botones de pago con el mensual de principal.
 *
 * La limpieza de la barra para gtag (lib/medicion/google-ads.ts) sigue
 * quitando el periodo: la política de privacidad publicada (untwice.com/privacy)
 * solo nombra el destino, el plan y el identificador de clic. No hace falta: el
 * «Continuar» de /signup/success se pinta en el servidor con el `next` original
 * y la limpieza solo toca la barra (`history.replaceState`), no el enlace.
 *
 * Aquí se recorre el camino entero con las piezas de verdad —el enlace de
 * /pricing, el alta, el enlace del correo, /auth/callback, la limpieza de la
 * barra, /signup/success, el Resumen, Cuenta y los botones de pago—, con
 * periodo, sin él y con valores raros. Supabase, el marco del acceso y la
 * etiqueta de la conversión son de pega; el resto es el código que se despliega.
 */

const ORIGEN = "https://app.untwice.com";
const LOCALES = ["ca", "de", "en", "es", "fr", "id", "it", "nl", "pl", "pt", "tr", "vi"] as const;
const mensajesDe = (loc: string) =>
  JSON.parse(readFileSync(new URL(`../../messages/${loc}.json`, import.meta.url), "utf8")) as AbstractIntlMessages;
const leer = (f: string) => readFileSync(new URL(f, import.meta.url), "utf8");

const estado = vi.hoisted(() => ({
  locale: "es",
  messages: {} as Record<string, unknown>,
  ctx: null as unknown,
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
  setRequestLocale: () => {},
}));
// El `Link` de next-intl, con el `href` de objeto escrito como lo escribe él: ruta, consulta y ancla.
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...resto }: { children: ReactNode; href: string | { pathname: string; query?: Record<string, string>; hash?: string } }) =>
    createElement(
      "a",
      {
        ...resto,
        href:
          typeof href === "string"
            ? href
            : `${href.pathname}${href.query ? `?${new URLSearchParams(href.query)}` : ""}${href.hash ? `#${href.hash}` : ""}`,
      },
      children,
    ),
}));
// GoTrue de pega: un token_hash que empieza por «th_gastado» ya se usó; la sesión existe.
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      verifyOtp: async ({ token_hash }: { token_hash: string }) =>
        token_hash.startsWith("th_gastado") ? { error: { message: "Email link is invalid or has expired" } } : { error: null },
      exchangeCodeForSession: async () => ({ error: null }),
      getUser: async () => ({ data: { user: { id: "usuario-de-prueba" } } }),
    },
  }),
  createReadOnlyClient: async () => null,
}));
vi.mock("@/lib/supabase/env", async (original) => ({ ...(await original<typeof import("@/lib/supabase/env")>()), authConfigured: true }));
vi.mock("@/lib/stripe/pricing", async (original) => {
  const real = await original<typeof import("@/lib/stripe/pricing")>();
  return { ...real, tarifasDeLosPlanes: async () => real.TARIFAS_RESPALDO };
});
// El marco del acceso, sus cookies y la etiqueta de la conversión: fuera (piden cabeceras y navegador).
vi.mock("@/app/components/acceso/AccesoShell", () => ({
  AccesoShell: ({ children }: { children: ReactNode }) => createElement("main", null, children),
}));
vi.mock("@/app/components/acceso/cookies-del-acceso", () => ({ cookiesDelAcceso: async () => undefined }));
vi.mock("@/app/components/ConversionRegistro", () => ({ ConversionRegistro: () => null }));
// Lo que el panel lee de Supabase: una organización sin plan, sin uso, que puede comprar.
vi.mock("@/app/[locale]/dashboard/load", () => ({
  loadDashboard: async () => ({
    user: { id: "usuario-de-prueba", email: "ana@example.com" },
    ctx: estado.ctx,
    usage: [],
    usageFailed: false,
    porModelo: [],
    porModeloFailed: false,
    sombraPorModelo: [],
    sombraStatus: "empty",
    sombraFailed: false,
    visibilidad: "visible",
    asientos: { usados: null, rotacionEsteMes: false },
    orgId: null,
    orgFallo: false,
  }),
}));
vi.mock("@/app/[locale]/dashboard/data", async (original) => ({
  ...(await original<typeof import("@/app/[locale]/dashboard/data")>()),
  activationSteps: async () => [],
}));

const SIN_PLAN: OrgContext = {
  org: { name: "Acme", plan: "free" },
  role: "owner",
  seats: null,
  subscription: null,
  license: null,
  serviceAccount: null,
};

/** Todos los elementos de `tipo` dentro del árbol que devuelve una página (sin pintar sus componentes). */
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

/** Lo que se lee: sin etiquetas, sin entidades y con los espacios duros de Intl como espacios. */
const legible = (html: string) =>
  html
    .replace(/<[^>]+>/g, "")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/[\u00a0\u202f]/g, " ");

function usar(locale: string) {
  estado.locale = locale;
  estado.messages = mensajesDe(locale);
  estado.ctx = SIN_PLAN;
}

/** El enlace de untwice.com/<idioma>/pricing (UnTwice #20): el `&` del destino va escrito `%26`. */
const enlaceDePricing = (l: string, plan: "pro" | "equipo", periodo: string | null) =>
  `${ORIGEN}/${l}/signup?next=/${l}/dashboard?plan=${plan}${periodo === null ? "" : `%26period=${encodeURIComponent(periodo)}`}`;

/**
 * Lo que hace AuthForm al crear la cuenta en `/<idioma>/signup`: el `next` saneado
 * (`destinoPedido`), en el idioma de la página (`nextEnElIdioma`), dentro del
 * `emailRedirectTo` del alta y del enlace de acceso. Abajo se fija que AuthForm
 * sigue escribiéndolo así.
 */
function redirectDelAlta(paginaDelAlta: string): string {
  const url = new URL(paginaDelAlta);
  const locale = url.pathname.split("/")[1]!;
  const pedido = url.searchParams.get("next");
  const destino = pedido ? safeNextPath(pedido) : null;
  const nextSignup = encodeURIComponent(destino ? nextEnElIdioma(destino, locale) : `/${locale}/dashboard`);
  return `${url.origin}/auth/callback?next=${nextSignup}`;
}

/** El enlace del correo: la plantilla pega `&token_hash=…&type=…` al redirect (lib/correo/auth-hook.ts). */
async function abrirElCorreo(redirect: string, tipo: "signup" | "magiclink", token = `th_${Math.random().toString(36).slice(2)}`) {
  const { GET } = await import("@/app/auth/callback/route");
  const r = await GET(new Request(`${redirect}&token_hash=${token}&type=${tipo}`));
  return { status: r.status, destino: new URL(r.headers.get("location")!) };
}

/** /signup/success pintada con la consulta que lleva la barra. */
async function pintarConfirmacion(url: URL) {
  const { default: SignupSuccessPage } = await import("./signup/success/page");
  const locale = url.pathname.split("/")[1]!;
  usar(locale);
  const next = url.searchParams.get("next") ?? undefined;
  return renderToStaticMarkup(await SignupSuccessPage({ params: Promise.resolve({ locale }), searchParams: Promise.resolve({ next }) }));
}

/** El `href` del botón «Continuar» de /signup/success, ya sin escapar. */
function continuarDe(html: string): string {
  const m = /<a class="btn btn-primary btn-block" href="([^"]*)">/.exec(html);
  expect(m, html).not.toBeNull();
  return m![1]!.replace(/&amp;/g, "&");
}

/** El Resumen (`/dashboard`) con su consulta: las props con que monta el aviso del plan elegido. */
async function avisoDelResumen(locale: string, consulta: Record<string, string | string[]>) {
  usar(locale);
  const { default: OverviewPage } = await import("./dashboard/page");
  return elementos(await OverviewPage({ searchParams: Promise.resolve(consulta) }), PlanElegidoNotice);
}

/** Cuenta (`/dashboard/account`) con su consulta: las props con que monta la tarjeta del plan. */
async function tarjetaDeCuenta(locale: string, consulta: Record<string, string | string[]>) {
  usar(locale);
  const { default: AccountPage } = await import("./dashboard/account/page");
  return elementos(await AccountPage({ searchParams: Promise.resolve(consulta) }), AccountPlanStrip);
}

/** Los botones de pago de la tarjeta, en el orden del HTML (que es el de tabulación). */
function botonesDePago(html: string): { clase: string; texto: string }[] {
  const zona = html.slice(html.indexOf('<div class="acct-buy">'));
  expect(zona.length, "sin botones de pago").toBeGreaterThan(0);
  const fin = zona.indexOf("</div>");
  return [...zona.slice(0, fin).matchAll(/<button[^>]*class="([^"]+)"[^>]*>(.*?)<\/button>/g)].map((m) => ({ clase: m[1]!, texto: legible(m[2]!) }));
}

const EN_PLAZO = Date.parse("2026-11-30T09:00:00Z");
const CON_VARIABLE = { STRIPE_PROMO_BLACK_FRIDAY: "promo_1BlackFriday85" };

function pintarBotones(locale: string, periodo: PeriodoDePago | null, { oferta = false }: { oferta?: boolean } = {}) {
  const planes = terminosDeLosPlanes(locale, TARIFAS_RESPALDO);
  const o = oferta ? terminosDeLaOferta(locale, TARIFAS_RESPALDO, EN_PLAZO, CON_VARIABLE) : null;
  const delPanel: OfertaDelPanel | null = o
    ? {
        pct: o.pct,
        meses: o.meses,
        fecha: o.fecha,
        pro: { monthly: o.pro.mensual, yearly: o.pro.anual },
        equipo: { monthly: o.equipo.mensual, yearly: o.equipo.anual, extraMonthly: o.equipo.extraMensual },
      }
    : null;
  const html = renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale, messages: mensajesDe(locale), timeZone: "Europe/Madrid", onError: lanzar } as never,
      createElement(BillingButtons, {
        isActive: false,
        oferta: delPanel,
        periodo,
        precios: {
          pro: { monthly: planes.pro.mensual, yearly: planes.pro.anual },
          equipo: { monthly: planes.equipo.mensual, yearly: planes.equipo.anual, incluidos: 10, extraMonthly: planes.equipo.extraMensual },
        },
      }),
    ),
  );
  const t = createTranslator({ locale, messages: mensajesDe(locale), namespace: "dashboard" as never, onError: lanzar }) as unknown as (
    k: string,
    v?: Record<string, string | number>,
  ) => string;
  const textos = o
    ? {
        monthly: legible(t("accountPlanStrip.offerCheckoutMonthly", { monthly: o.pro.mensual, months: o.meses })),
        yearly: legible(t("accountPlanStrip.offerCheckoutYearly", { yearly: o.pro.anual })),
      }
    : {
        monthly: legible(t("accountPlanStrip.checkoutMonthly", { monthly: planes.pro.mensual })),
        yearly: legible(t("accountPlanStrip.checkoutYearly", { yearly: planes.pro.anual })),
      };
  return { html, botones: botonesDePago(html), textos };
}

describe("periodoElegidoDe — solo `monthly` o `yearly`, escritos así", () => {
  it("los dos periodos, y nada más", () => {
    expect(periodoElegidoDe("yearly")).toBe("yearly");
    expect(periodoElegidoDe("monthly")).toBe("monthly");
    for (const raro of [undefined, null, "", "YEARLY", "Yearly", "anual", "annual", "yearly ", " yearly", "1", ["yearly"], ["yearly", "monthly"], 1, {}]) {
      expect(periodoElegidoDe(raro), JSON.stringify(raro)).toBeNull();
    }
  });
});

describe("el camino entero, de /pricing al botón de pago", () => {
  for (const plan of ["pro", "equipo"] as const) {
    it(`es · ${plan} · «Anual»: el alta, el correo, «Continuar» de la confirmación, el Resumen y Cuenta lo conservan`, async () => {
      // 1. El alta lo lee del enlace de /pricing y enseña el precio anual.
      const alta = enlaceDePricing("es", plan, "yearly");
      expect(eleccionDelDestino(new URL(alta).search)).toEqual({ plan, periodo: "yearly" });

      // 2. El correo de confirmación vuelve a /auth/callback con el destino entero…
      const redirect = redirectDelAlta(alta);
      expect(new URL(redirect).searchParams.get("next")).toBe(`/es/dashboard?plan=${plan}&period=yearly`);

      // 3. …y el callback lo pasa a /signup/success, donde se cuenta la conversión.
      const exito = await abrirElCorreo(redirect, "signup");
      expect(exito.status).toBe(307);
      expect(exito.destino.origin).toBe(ORIGEN);
      expect(exito.destino.pathname).toBe("/es/signup/success");
      expect(exito.destino.searchParams.get("next")).toBe(`/es/dashboard?plan=${plan}&period=yearly`);

      // 4. /signup/success: «Continuar» se pinta en el servidor con el `next` del
      //    callback y lleva al panel con el plan y el periodo.
      const html = await pintarConfirmacion(exito.destino);
      expect(continuarDe(html)).toBe(`/es/dashboard?plan=${plan}&period=yearly`);
      expect(legible(html)).toContain(legible((mensajesDe("es") as { auth: { successPlan: string } }).auth.successPlan));

      // 5. Con gtag aceptado, la barra se limpia ANTES de cargarlo y el periodo NO
      //    se queda en ella (lo que dice la política publicada); el enlace ya
      //    pintado no cambia. Solo si se recarga la página limpia, «Continuar»
      //    lleva el plan sin el periodo, y la tarjeta queda como siempre.
      const sucia = `${exito.destino.href}&utm_source=boletin&email=ana%40example.com`;
      const limpia = new URL(urlSinParametrosSobrantes(sucia)!, ORIGEN);
      expect(limpia.searchParams.get("next")).toBe(`/es/dashboard?plan=${plan}`);
      expect([...limpia.searchParams.keys()]).toEqual(["next"]);
      expect(continuarDe(await pintarConfirmacion(limpia))).toBe(`/es/dashboard?plan=${plan}`);

      // 6. El Resumen monta el aviso del plan con el periodo, y su botón lleva los dos a Cuenta.
      const [aviso] = await avisoDelResumen("es", { plan, period: "yearly" });
      expect(aviso).toMatchObject({ plan, periodo: "yearly" });
      const htmlAviso = renderToStaticMarkup(await PlanElegidoNotice(aviso as Parameters<typeof PlanElegidoNotice>[0]));
      expect(htmlAviso).toContain(`href="/dashboard/account?plan=${plan}&amp;period=yearly"`);

      // 7. Cuenta pasa el periodo a la tarjeta, y la tarjeta a los botones de pago.
      const [tarjeta] = await tarjetaDeCuenta("es", { plan, period: "yearly" });
      expect(tarjeta).toMatchObject({ periodo: "yearly" });
      const arbol = await AccountPlanStrip(tarjeta as Parameters<typeof AccountPlanStrip>[0]);
      const [botones] = elementos(arbol, BillingButtons);
      expect(botones).toMatchObject({ isActive: false, periodo: "yearly" });
    });
  }

  it("es · pro · «Mensual» (`period=monthly`): llega igual, y la tarjeta queda como siempre", async () => {
    const alta = enlaceDePricing("es", "pro", "monthly");
    expect(eleccionDelDestino(new URL(alta).search)).toEqual({ plan: "pro", periodo: "monthly" });
    const exito = await abrirElCorreo(redirectDelAlta(alta), "signup");
    expect(continuarDe(await pintarConfirmacion(exito.destino))).toBe("/es/dashboard?plan=pro&period=monthly");
    expect(urlSinParametrosSobrantes(exito.destino.href)).toBe("/es/signup/success?next=%2Fes%2Fdashboard%3Fplan%3Dpro");
    const [aviso] = await avisoDelResumen("es", { plan: "pro", period: "monthly" });
    expect(aviso).toMatchObject({ plan: "pro", periodo: "monthly" });
    const [tarjeta] = await tarjetaDeCuenta("es", { plan: "pro", period: "monthly" });
    expect(tarjeta).toMatchObject({ periodo: "monthly" });
    expect(pintarBotones("es", "monthly").html).toBe(pintarBotones("es", null).html);
  });

  it("sin periodo: cada paso exactamente como antes", async () => {
    const alta = enlaceDePricing("es", "equipo", null);
    expect(eleccionDelDestino(new URL(alta).search)).toEqual({ plan: "equipo", periodo: "monthly" });
    const redirect = redirectDelAlta(alta);
    expect(redirect).toBe(`${ORIGEN}/auth/callback?next=%2Fes%2Fdashboard%3Fplan%3Dequipo`);
    const exito = await abrirElCorreo(redirect, "signup");
    expect(exito.destino.href).toBe(`${ORIGEN}/es/signup/success?next=%2Fes%2Fdashboard%3Fplan%3Dequipo`);
    expect(urlSinParametrosSobrantes(exito.destino.href)).toBe("/es/signup/success?next=%2Fes%2Fdashboard%3Fplan%3Dequipo");
    expect(continuarDe(await pintarConfirmacion(exito.destino))).toBe("/es/dashboard?plan=equipo");
    const [aviso] = await avisoDelResumen("es", { plan: "equipo" });
    expect(aviso).toMatchObject({ plan: "equipo", periodo: null });
    const htmlAviso = renderToStaticMarkup(await PlanElegidoNotice(aviso as Parameters<typeof PlanElegidoNotice>[0]));
    expect(htmlAviso).toContain('href="/dashboard/account?plan=equipo"');
    const [tarjeta] = await tarjetaDeCuenta("es", {});
    expect(tarjeta).toMatchObject({ periodo: null });
    // Y el alta de Measure, sin plan ni periodo: al panel a secas.
    const measure = await abrirElCorreo(redirectDelAlta(`${ORIGEN}/es/signup`), "signup");
    expect(measure.destino.href).toBe(`${ORIGEN}/es/signup/success?next=%2Fes%2Fdashboard`);
    expect(continuarDe(await pintarConfirmacion(measure.destino))).toBe("/es/dashboard");
  });

  it("valores raros del periodo: se ignoran en cada paso, y el plan sigue", async () => {
    // (Un valor con espacios ni llega a esto: el alta ya descarta el `next` entero si el guardián lo reescribe.)
    for (const raro of ["YEARLY", "Yearly", "anual", "annual", "", "1", "a@b.c", "yearly;x"]) {
      const alta = enlaceDePricing("es", "pro", raro);
      expect(eleccionDelDestino(new URL(alta).search), raro).toEqual({ plan: "pro", periodo: "monthly" });
      const exito = await abrirElCorreo(redirectDelAlta(alta), "signup");
      expect(exito.destino.pathname, raro).toBe("/es/signup/success");
      // La limpieza de la barra lo quita del `next`; el plan se queda.
      const limpia = new URL(urlSinParametrosSobrantes(exito.destino.href)!, ORIGEN);
      expect(limpia.searchParams.get("next"), raro).toBe("/es/dashboard?plan=pro");
      const [aviso] = await avisoDelResumen("es", { plan: "pro", period: raro });
      expect(aviso, raro).toMatchObject({ plan: "pro", periodo: null });
      const [tarjeta] = await tarjetaDeCuenta("es", { plan: "pro", period: raro });
      expect(tarjeta, raro).toMatchObject({ periodo: null });
    }
    // Repetido (`?period=yearly&period=monthly`), Next lo da como lista: sin elección.
    const [aviso] = await avisoDelResumen("es", { plan: "pro", period: ["yearly", "monthly"] });
    expect(aviso).toMatchObject({ periodo: null });
    const [tarjeta] = await tarjetaDeCuenta("es", { period: ["yearly", "monthly"] });
    expect(tarjeta).toMatchObject({ periodo: null });
    // Un periodo sin plan no saca el aviso del Resumen (como un plan que no se vende).
    expect(await avisoDelResumen("es", { period: "yearly" })).toEqual([]);
  });

  it("la limpieza de la barra no toca «Continuar»: los tres caminos del clic van al `href` pintado en el servidor", () => {
    // La etiqueta solo reescribe la barra (history.replaceState), nunca un enlace.
    const etiqueta = leer("../components/EtiquetaGoogleAds.tsx");
    expect(etiqueta).toContain('history.replaceState(history.state, "", limpia)');
    expect(etiqueta).not.toMatch(/\.href\s*=|setAttribute\(\s*["']href/);
    // «Continuar» es un `<a>` con el `href` del servidor (el `destino` saneado de /signup/success)…
    expect(leer("../components/acceso/ContinuarTrasLaConversion.tsx")).toContain("<a ref={enlace} className={className} href={href}>");
    expect(leer("./signup/success/page.tsx")).toContain('<ContinuarTrasLaConversion className="btn btn-primary btn-block" href={destino}>');
    // …y si el clic se retiene (conversión en vuelo) o lo recarga la etiqueta, se va a ese mismo `href`.
    expect(leer("../../lib/medicion/conversion-en-vuelo.ts")).toContain("const destino = enlace.href;");
    expect(etiqueta).toContain("const destino = new URL(enlace.href, location.href);");
  });

  it("cuenta que ya existía: el enlace de acceso (magic link) va directo al panel con el periodo", async () => {
    const redirect = redirectDelAlta(enlaceDePricing("es", "pro", "yearly"));
    const acceso = await abrirElCorreo(redirect, "magiclink");
    expect(acceso.status).toBe(307);
    expect(acceso.destino.href).toBe(`${ORIGEN}/es/dashboard?plan=pro&period=yearly`);
  });

  it("quien cambia de idioma en el alta recibe el destino en el suyo, con el periodo", async () => {
    // Llegó desde /en/pricing y se registra en /fr/signup (el selector conserva la consulta).
    const enFrances = enlaceDePricing("en", "equipo", "yearly").replace("/en/signup", "/fr/signup");
    const exito = await abrirElCorreo(redirectDelAlta(enFrances), "signup");
    expect(exito.destino.pathname).toBe("/fr/signup/success");
    expect(exito.destino.searchParams.get("next")).toBe("/fr/dashboard?plan=equipo&period=yearly");
  });

  it("quien entra con contraseña («ya tengo cuenta») conserva el destino con el periodo", () => {
    // EnlaceConDestino lleva el `next` al acceso y AuthForm navega a él tras entrar: los dos con safeNextPath.
    expect(safeNextPath("/es/dashboard?plan=pro&period=yearly")).toBe("/es/dashboard?plan=pro&period=yearly");
    const enlace = leer("../components/acceso/EnlaceConDestino.tsx");
    expect(enlace).toContain("const limpio = safeNextPath(pedido);");
  });

  it("AuthForm sigue metiendo el `next` entero (saneado y en el idioma de la página) en los dos correos", () => {
    const src = leer("../components/AuthForm.tsx");
    expect(src).toContain("return pedido ? safeNextPath(pedido) : null;");
    expect(src).toContain("const nextSignup = encodeURIComponent(destino ? nextEnElIdioma(destino, locale) : `/${locale}/dashboard`);");
    expect(src).toContain("emailRedirectTo: `${window.location.origin}/auth/callback?next=${nextSignup}${anuncio}`,");
    // El enlace para entrar de una cuenta existente (opción D, 13-12-2026: lo manda un botón, con este destino).
    expect(src).toContain("setRedirectDelEnlace(`${window.location.origin}/auth/callback?next=${nextSignup}`);");
  });
});

describe("los botones de pago de Cuenta: el del periodo elegido, primero y principal", () => {
  it("es · «Anual»: el anual primero (también al tabular) y con el estilo principal; el mensual sigue, secundario", () => {
    const { botones, textos } = pintarBotones("es", "yearly");
    expect(botones).toEqual([
      { clase: "btn btn-primary", texto: textos.yearly },
      { clase: "btn btn-ghost", texto: textos.monthly },
    ]);
    expect(textos.yearly).toBe("Suscríbete — 150 €/asiento/año →");
    expect(textos.monthly).toBe("Suscríbete — 15 €/asiento/mes →");
  });

  it("sin periodo, o con «Mensual»: como siempre, el mensual primero y principal", () => {
    for (const periodo of [null, "monthly"] as const) {
      const { botones, textos } = pintarBotones("es", periodo);
      expect(botones, String(periodo)).toEqual([
        { clase: "btn btn-primary", texto: textos.monthly },
        { clase: "btn btn-ghost", texto: textos.yearly },
      ]);
    }
  });

  it("el anual elegido no cambia nada más de la tarjeta: los mismos botones, solo en otro orden y con los estilos cambiados", () => {
    for (const oferta of [false, true]) {
      const anual = pintarBotones("es", "yearly", { oferta }).html;
      const normal = pintarBotones("es", null, { oferta }).html;
      const sinBotones = (h: string) => h.slice(0, h.indexOf('<div class="acct-buy">'));
      expect(sinBotones(anual)).toBe(sinBotones(normal));
      expect(anual.length).toBe(normal.length);
    }
  });

  for (const loc of LOCALES) {
    it(`${loc}: con y sin la oferta, el anual elegido va primero y principal`, () => {
      for (const oferta of [false, true]) {
        const { botones, textos } = pintarBotones(loc, "yearly", { oferta });
        expect(botones, `${loc} oferta=${oferta}`).toEqual([
          { clase: "btn btn-primary", texto: textos.yearly },
          { clase: "btn btn-ghost", texto: textos.monthly },
        ]);
        const normal = pintarBotones(loc, null, { oferta });
        expect(normal.botones[0], `${loc} oferta=${oferta}`).toEqual({ clase: "btn btn-primary", texto: normal.textos.monthly });
      }
    });
  }

  it("lo que cada botón manda al checkout no cambia: su periodo, el plan y los asientos", () => {
    const src = leer("./dashboard/components/BillingButtons.tsx");
    expect(src).toContain('onClick={() => go("/api/stripe/checkout", { plan, period: "monthly", seats: asientos }, "m")}');
    expect(src).toContain('onClick={() => go("/api/stripe/checkout", { plan, period: "yearly", seats: asientos }, "y")}');
  });
});
