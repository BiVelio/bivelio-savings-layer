import { readFileSync } from "node:fs";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator, type AbstractIntlMessages } from "next-intl";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { plazoDeLaOferta } from "@/lib/legal/precios-publicados";

/**
 * EL AVISO DEL PLAN ELEGIDO EN EL PANEL, CORTO — mismo criterio que el del alta
 * (app/[locale]/signup/plan-en-el-alta.test.ts).
 *
 * Antes: «Todavía no se ha comprado nada. Confirma el plan y los asientos en
 * Cuenta; el pago se hace en Stripe. Oferta Black Friday: −85 % los 6 primeros
 * meses con pago mensual, o el primer año con pago anual, si lo contratas hasta
 * el 31 de diciembre de 2026, 23:59:59, hora de Madrid.» Ahora: el cuerpo sin el
 * camino del pago (el botón ya dice adónde se va) y, solo con la oferta, una
 * línea pequeña con el distintivo de las tarjetas, cuánto dura, la fecha corta y
 * el enlace a las condiciones (/pricing#oferta), donde sigue todo lo legal.
 */

const LOCALES = ["ca", "de", "en", "es", "fr", "id", "it", "nl", "pl", "pt", "tr", "vi"] as const;
const mensajesDe = (loc: string) =>
  JSON.parse(readFileSync(new URL(`../../../messages/${loc}.json`, import.meta.url), "utf8")) as AbstractIntlMessages;

const EN_PLAZO = Date.parse("2026-11-30T09:00:00Z");
const PROMO = "promo_PruebaPanel85";

const estado = vi.hoisted(() => ({ locale: "es", messages: {} as Record<string, unknown> }));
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
  Link: ({ children, href, className, ...resto }: { children: ReactNode; href: unknown; className?: string }) =>
    createElement("a", { className, href: typeof href === "string" ? href : "#cuenta", ...resto }, children),
}));

type Traductor = (clave: string, valores?: Record<string, string | number>) => string;
const traductor = (locale: string, namespace: string): Traductor =>
  createTranslator({ locale, messages: mensajesDe(locale), namespace: namespace as never, onError: lanzar }) as unknown as Traductor;

/** Lo que se lee: sin etiquetas, sin entidades y con los espacios duros de Intl como espacios. */
const legible = (html: string) =>
  html
    .replace(/<[^>]+>/g, "")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/[  ]/g, " ");

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(EN_PLAZO);
});
afterAll(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

async function pintar(locale: string, plan: "pro" | "equipo", role: string | null, conOferta: boolean) {
  estado.locale = locale;
  estado.messages = mensajesDe(locale);
  vi.stubEnv("STRIPE_PROMO_BLACK_FRIDAY", conOferta ? PROMO : "");
  const { PlanElegidoNotice } = await import("./components/PlanElegidoNotice");
  return renderToStaticMarkup(await PlanElegidoNotice({ plan, role }));
}

describe("el aviso del plan elegido en el panel", () => {
  it("es · con la oferta: corto, con el distintivo, la fecha corta y las condiciones", async () => {
    const html = await pintar("es", "equipo", "owner", true);
    expect(legible(html)).toBe(
      "Has elegido Team" +
        "Todavía no se ha comprado nada. Confirma el plan y los asientos en Cuenta." +
        "Black Friday · −85 % 6 meses con pago mensual, o el primer año con el anual · hasta el 31 dic, 23:59 (Madrid) · Condiciones" +
        "Confirmar en Cuenta",
    );
    expect(html).toContain('<p class="ov-plan-oferta"><span class="ui-bdgc bf-distintivo"');
    // Con el nombre de las tarjetas para un lector de pantalla: «Condiciones» a secas no dice cuáles.
    expect(html).toContain('<a href="/pricing#oferta" aria-label="Condiciones de la oferta">Condiciones</a>');
  });

  it("es · sin la oferta: el título, una frase y el botón", async () => {
    const html = await pintar("es", "pro", "owner", false);
    expect(legible(html)).toBe("Has elegido ProTodavía no se ha comprado nada. Confirma el plan y los asientos en Cuenta.Confirmar en Cuenta");
    expect(html).not.toContain("ov-plan-oferta");
  });

  for (const loc of LOCALES) {
    it(`${loc}: sin el camino del pago ni la fecha larga; con la oferta, su línea pequeña`, async () => {
      const t = traductor(loc, "dashboard");
      const o = plazoDeLaOferta(loc, EN_PLAZO, { STRIPE_PROMO_BLACK_FRIDAY: PROMO })!;
      const con = await pintar(loc, "pro", "owner", true);
      expect(legible(con)).not.toMatch(/Stripe/);
      expect(legible(con)).toContain(legible(o.fechaCorta));
      expect(legible(con)).not.toContain(legible(o.fecha));
      expect(con).toContain(`<span class="ui-bdgc__label">${t("accountPlanStrip.offerBadge", { pct: o.pct })}</span>`);
      expect(con).toContain(`href="/pricing#oferta" aria-label="${traductor(loc, "pricingPage")("cards.offer.terms")}"`);
      expect(legible(con).length, legible(con)).toBeLessThanOrEqual(260);

      const sin = await pintar(loc, "equipo", "member", false);
      expect(legible(sin)).toContain(legible(t("overview.planChosen.askOwner")));
      expect(sin).not.toContain("ov-plan-oferta");
      expect(sin).not.toContain("btn-primary");
    });
  }
});
