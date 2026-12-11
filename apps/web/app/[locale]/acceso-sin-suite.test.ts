import { readFileSync } from "node:fs";
import { createElement, Fragment, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator, type AbstractIntlMessages } from "next-intl";
import { describe, expect, it, vi } from "vitest";

import type { AvisosDelAlta, OfertaDelAlta } from "@/app/components/acceso/PlanElegidoEnAlta";
import { LIMITES_MEDIR } from "@/lib/license/medir-publico";
import type { TarifasDeLosPlanes } from "@/lib/stripe/pricing";

/**
 * LA ENTRADA Y EL ALTA NO NOMBRAN OTRAS PLATAFORMAS (CEO, 11-12-2026).
 *
 * La entrada decía «Una sola cuenta para UnTwice, BiVelio Shield y Privacy.» y
 * el alta «¿Ya tienes cuenta de UnTwice, BiVelio Shield o Privacy?», detrás de
 * un interruptor (`BVSALA_CUENTA_PROPIA`) que ya no existe: «no queremos que
 * nos entren a todas las plataformas de golpe». Aquí se pintan las dos páginas
 * de verdad, con los mensajes reales de los 12 idiomas: cada una dice su frase
 * y en todo el HTML no hay ni Shield, ni Privacy como producto, ni «la suite».
 * El barrido de todos los mensajes está en messages/sin-otras-plataformas.test.ts.
 */

const LOCALES = ["ca", "de", "en", "es", "fr", "id", "it", "nl", "pl", "pt", "tr", "vi"] as const;
const mensajesDe = (loc: string) =>
  JSON.parse(readFileSync(new URL(`../../messages/${loc}.json`, import.meta.url), "utf8")) as AbstractIntlMessages & {
    auth: Record<string, string>;
  };

/** Otros productos y «la suite» (como en messages/sin-otras-plataformas.test.ts). */
const OTRAS_PLATAFORMAS = /Shield|\bGPOS\b|BiVelio Privacy|\bsuite\b|\bsuity\b|süit|całym pakiecie|tüm paket|paketinin tamamı|bộ sản phẩm/i;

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

describe("entrada y alta, en los 12 idiomas: lo que hay dentro, sin otras plataformas", () => {
  for (const loc of LOCALES) {
    it(`${loc}`, async () => {
      const a = mensajesDe(loc).auth;
      const { entrada, alta } = await pintar(loc);
      expect(entrada).toContain(`<p class="sub">${enHtml(a.loginSubtitle!)}</p>`);
      expect(alta).toContain(`<p class="sub">${enHtml(entradillaDelAlta(loc))}</p>`);
      expect(alta).toContain(`<p class="acc-cruce">${enHtml(a.alreadyHaveAccount!)} <a>${enHtml(a.crossSignIn!)}</a></p>`);
      for (const [pagina, html] of [["entrada", entrada], ["alta", alta]] as const) {
        expect(html, `${loc}: ${pagina}`).not.toMatch(OTRAS_PLATAFORMAS);
        // En la tarjeta, «Privacy» con mayúscula sería el producto: la política de
        // privacidad va en minúscula. (El pie del marco, que aquí no se pinta,
        // enlaza en inglés la política de BiVelio como «Privacy»: eso sí vale.)
        expect(html, `${loc}: ${pagina}`).not.toMatch(/\bPrivacy\b/);
      }
    });
  }
});
