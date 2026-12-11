import { readFileSync } from "node:fs";
import { createElement, Fragment, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator, type AbstractIntlMessages } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { AvisosDelAlta, OfertaDelAlta } from "@/app/components/acceso/PlanElegidoEnAlta";
import { LIMITES_MEDIR } from "@/lib/license/medir-publico";
import type { TarifasDeLosPlanes } from "@/lib/stripe/pricing";

/**
 * LA ENTRADA Y EL ALTA, CON Y SIN `BVSALA_CUENTA_PROPIA` (revisión de #632).
 *
 * Las dos entradillas de acceso decían «la misma cuenta que usas en toda la
 * suite» y «una cuenta BiVelio para toda la suite» aunque el interruptor
 * estuviera encendido. Desde la propuesta «castillo» (10-12-2026) la entrada
 * lo dice en su entradilla y el alta en el cruce hacia la entrada; la
 * entradilla del alta es la de Measure y se pinta igual con el interruptor y
 * sin él. Aquí se pintan las dos páginas de verdad, con los mensajes reales
 * de los 12 idiomas:
 *   · apagado (hoy): exactamente las frases de siempre;
 *   · encendido: ni una palabra de la suite ni de Shield en todo el HTML.
 */

const LOCALES = ["ca", "de", "en", "es", "fr", "id", "it", "nl", "pl", "pt", "tr", "vi"] as const;
const mensajesDe = (loc: string) =>
  JSON.parse(readFileSync(new URL(`../../messages/${loc}.json`, import.meta.url), "utf8")) as AbstractIntlMessages & {
    auth: Record<string, string>;
  };

/** La misma búsqueda que `lib/auth/cuenta-compartida.test.ts`. */
const LA_SUITE = /\bsuite\b|\bsuity\b|süit|całym pakiecie|tüm paket|paketinin tamamı|bộ sản phẩm|Shield/i;

const TARIFAS: TarifasDeLosPlanes = {
  pro: {
    monthly: { fijaCentimos: 0, asientosIncluidos: 0, asientoCentimos: 1_500, currency: "eur" },
    yearly: { fijaCentimos: 0, asientosIncluidos: 0, asientoCentimos: 15_000, currency: "eur" },
  },
  equipo: {
    monthly: { fijaCentimos: 12_900, asientosIncluidos: 10, asientoCentimos: 1_200, currency: "eur" },
    yearly: { fijaCentimos: 129_000, asientosIncluidos: 10, asientoCentimos: 12_000, currency: "eur" },
  },
};

const estado = vi.hoisted(() => ({ locale: "en", messages: {} as Record<string, unknown> }));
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
  setRequestLocale: () => {},
}));
vi.mock("@/lib/stripe/pricing", () => ({ tarifasDeLosPlanes: async () => TARIFAS }));
// Lo que necesita el runtime de Next o un navegador: fuera.
vi.mock("@/i18n/navigation", () => ({ Link: ({ children }: { children: ReactNode }) => createElement("a", null, children) }));
// El formulario pinta en la tarjeta lo que le da la página (titular, avisos y
// pie): aquí, eso y un <form> vacío.
vi.mock("@/app/components/AuthForm", () => ({
  default: ({ intro, avisos, pie }: { intro: ReactNode; avisos?: ReactNode; pie?: ReactNode }) =>
    createElement(Fragment, null, intro, avisos, createElement("form"), pie),
}));
vi.mock("@/app/components/acceso/EnlaceConDestino", () => ({
  EnlaceConDestino: ({ children }: { children: ReactNode }) => createElement("a", null, children),
}));
vi.mock("@/app/components/acceso/AccesoShell", () => ({
  AccesoShell: ({ children }: { children: ReactNode }) => createElement("main", null, children),
}));
// Sin plan elegido: el plan lo lee el navegador al montar, y aquí no se monta
// (el HTML del servidor, como en plan-en-el-alta.test.ts sin `next`).
vi.mock("@/app/components/acceso/PlanElegidoEnAlta", async (original) => {
  const real = await original<typeof import("@/app/components/acceso/PlanElegidoEnAlta")>();
  return {
    ...real,
    PlanElegidoEnAlta: ({ avisos, oferta = null }: { avisos: AvisosDelAlta; oferta?: OfertaDelAlta | null }) =>
      real.AvisoAlMontar({ montaje: null, avisos, oferta }),
    SoloSinPlanElegido: ({ children }: { children: ReactNode }) => real.SinPlan({ eleccion: null, children }),
  };
});

async function pintar(locale: string) {
  estado.locale = locale;
  estado.messages = mensajesDe(locale);
  const { default: LoginPage } = await import("./login/page.js");
  const { default: SignupPage } = await import("./signup/page.js");
  const entrada = renderToStaticMarkup(
    await LoginPage({ params: Promise.resolve({ locale }), searchParams: Promise.resolve({}) }),
  );
  const alta = renderToStaticMarkup(await SignupPage({ params: Promise.resolve({ locale }) }));
  return { entrada, alta };
}

/** El texto tal como lo escapa React en el HTML. */
const enHtml = (s: string) => renderToStaticMarkup(createElement("span", null, s)).slice("<span>".length, -"</span>".length);

/** La entradilla del alta, con los límites de Measure. */
const entradillaDelAlta = (loc: string) =>
  createTranslator({ locale: loc, messages: mensajesDe(loc) as AbstractIntlMessages, namespace: "auth" as never, onError: lanzar })(
    "signupSubtitle" as never,
    { seats: LIMITES_MEDIR.asientos, requests: LIMITES_MEDIR.peticionesDiarias.toLocaleString(loc) } as never,
  ) as string;

afterEach(() => vi.unstubAllEnvs());

describe("entrada y alta — BVSALA_CUENTA_PROPIA apagado (hoy): las frases de siempre", () => {
  for (const loc of LOCALES) {
    it(`${loc}`, async () => {
      expect(process.env.BVSALA_CUENTA_PROPIA ?? "").not.toBe("1");
      const a = mensajesDe(loc).auth;
      const { entrada, alta } = await pintar(loc);
      expect(entrada).toContain(`<p class="sub">${enHtml(a.loginSubtitle!)}</p>`);
      expect(alta).toContain(`<p class="sub">${enHtml(entradillaDelAlta(loc))}</p>`);
      expect(alta).toContain(`<p class="acc-cruce">${enHtml(a.alreadyHaveAccount!)} <a>${enHtml(a.crossSignIn!)}</a></p>`);
      expect(entrada).not.toContain(enHtml(a.loginSubtitleSinSuite!) + "</p>");
      expect(alta).not.toContain(enHtml(a.alreadyHaveAccountPlain!) + " <a>");
    });
  }
});

describe("entrada y alta — BVSALA_CUENTA_PROPIA=1: ni la suite ni Shield", () => {
  for (const loc of LOCALES) {
    it(`${loc}`, async () => {
      vi.stubEnv("BVSALA_CUENTA_PROPIA", "1");
      const a = mensajesDe(loc).auth;
      const { entrada, alta } = await pintar(loc);
      expect(entrada).toContain(`<p class="sub">${enHtml(a.loginSubtitleSinSuite!)}</p>`);
      // La entradilla del alta, la de siempre: es la de Measure, sin la suite.
      expect(alta).toContain(`<p class="sub">${enHtml(entradillaDelAlta(loc))}</p>`);
      expect(alta).toContain(`<p class="acc-cruce">${enHtml(a.alreadyHaveAccountPlain!)} <a>${enHtml(a.crossSignIn!)}</a></p>`);
      expect(alta).not.toContain(enHtml(a.alreadyHaveAccount!));
      expect(entrada, `${loc}: entrada`).not.toMatch(LA_SUITE);
      expect(alta, `${loc}: alta`).not.toMatch(LA_SUITE);
    });
  }
});
