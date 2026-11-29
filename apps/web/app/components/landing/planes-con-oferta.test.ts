import { readFileSync } from "node:fs";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider, createTranslator, type AbstractIntlMessages } from "next-intl";
import { describe, expect, it, vi } from "vitest";

import type { OfertaDelPanel } from "@/app/[locale]/dashboard/components/BillingButtons";
import { terminosDeLaOferta, terminosDeLosPlanes, type TerminosDeLaOferta } from "@/lib/legal/precios-publicados";
import { TARIFAS_RESPALDO } from "@/lib/stripe/pricing";

/**
 * LAS TARJETAS ENSEÑAN LA OFERTA BLACK FRIDAY SOLO CUANDO TOCA — y en los doce
 * idiomas.
 *
 * Se pintan las piezas de verdad (PlanesCloud sobre Pricing Plans, y los
 * botones de compra del panel) con los mensajes reales. Con la oferta: el
 * distintivo, el importe con descuento en grande, cuánto dura y el precio de
 * después, en Pro, Team y el asiento adicional; Measure y Enterprise, igual.
 * SIN precio tachado (ver lib/legal/precios-publicados.ts#terminosDeLaOferta).
 * Sin la oferta: las tarjetas de siempre, sin guion ni gemelos ocultos.
 */

const LOCALES = ["ca", "de", "en", "es", "fr", "id", "it", "nl", "pl", "pt", "tr", "vi"] as const;
const DIR = new URL("../../../messages/", import.meta.url);
const mensajesDe = (loc: string) => JSON.parse(readFileSync(new URL(`${loc}.json`, DIR), "utf8")) as AbstractIntlMessages;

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
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, className }: { children: ReactNode; href: unknown; className?: string }) =>
    createElement("a", { className, href: typeof href === "string" ? href : "#destino" }, children),
}));

const EN_PLAZO = Date.parse("2026-11-30T09:00:00Z");
const CON_VARIABLE = { STRIPE_PROMO_BLACK_FRIDAY: "promo_1BlackFriday85" };

async function pintarTarjetas(locale: string, conOferta: boolean) {
  estado.locale = locale;
  estado.messages = mensajesDe(locale);
  const { PlanesCloud } = await import("./PlanesCloud");
  const planes = terminosDeLosPlanes(locale, TARIFAS_RESPALDO);
  const oferta = conOferta ? terminosDeLaOferta(locale, TARIFAS_RESPALDO, EN_PLAZO, CON_VARIABLE) : null;
  const html = renderToStaticMarkup(
    await PlanesCloud({
      planes,
      medir: { seats: 3, requests: "1000" },
      nombres: { medir: "Measure", pro: "Pro", team: "Team", enterprise: "Enterprise" },
      destinos: { pro: "/signup", team: "/signup" },
      grupo: "periodo-prueba",
      oferta,
    }),
  );
  return { html, planes, oferta };
}

/** Lo que se lee: sin espacios duros de Intl ni entidades de React. */
const legible = (html: string) => html.replace(/[  ]/g, " ").replace(/&#x27;/g, "'").replace(/&quot;/g, '"');

describe("las tarjetas de la portada y de /pricing, en español", () => {
  it("con la oferta: distintivo, importe con descuento, cuánto dura y el precio de después", async () => {
    const { html, planes } = await pintarTarjetas("es", true);
    const h = legible(html);
    expect(h).toContain("Black Friday · −85 %");
    // Pro, mensual y anual.
    expect(h).toContain('<span class="ui-pp__amount">2,25 €</span>');
    expect(h).toContain("Los 6 primeros meses; después, 15 €");
    expect(h).toContain('<span class="ui-pp__amount">22,50 €</span>');
    expect(h).toContain("El primer año; después, 150 €");
    // Team, mensual y anual, y su asiento adicional.
    expect(h).toContain('<span class="ui-pp__amount">19,35 €</span>');
    expect(h).toContain("Los 6 primeros meses; después, 129 €");
    expect(h).toContain('<span class="ui-pp__amount">193,50 €</span>');
    expect(h).toContain(`El primer año; después, ${legible(planes.equipo.anual)}`);
    expect(h).toContain("1,80 € al mes los 6 primeros meses; después, 12 €");
    // El asiento adicional anual: el de la primera factura anual. Uno añadido
    // pasados los 6 meses del cupón se prorratea al precio normal.
    expect(h).toContain("18 € en la primera factura anual; después, 120 €");
    // Y el enlace a sus condiciones.
    expect(h).toContain('href="/pricing#oferta"');
  });

  it("⛔ sin precio tachado: no hay <s>, <del> ni line-through en las tarjetas", async () => {
    const { html } = await pintarTarjetas("es", true);
    expect(html).not.toMatch(/<s>|<del|<s |line-through/);
  });

  it("el distintivo va en Pro y en Team, nunca en Measure ni en Enterprise", async () => {
    const { html } = await pintarTarjetas("es", true);
    const tarjetas = html.split('<li class="ui-pp__card"').slice(1, 5);
    const conDistintivo = tarjetas.map((t) => t.includes('data-tone="offer"'));
    expect(conDistintivo).toEqual([false, true, true, false]);
  });

  it("debajo, en un envoltorio oculto, las mismas tarjetas con el precio normal y el guion que las cambia al acabar", async () => {
    const { html } = await pintarTarjetas("es", true);
    expect(html).toContain('<div class="bf-oferta">');
    expect(html).toContain('<div class="bf-normal">');
    expect(html).toContain("<script>try{if(Date.now()>=");
    const normal = legible(html.slice(html.indexOf('<div class="bf-normal">')));
    expect(normal).toContain('<span class="ui-pp__amount">15 €</span>');
    expect(normal).not.toContain("Black Friday");
    // Cada selector de período con su propio `name`: dos grupos de radios no se pisan.
    expect(html).toContain('name="periodo-prueba"');
    expect(html).toContain('name="periodo-prueba-normal"');
  });

  it("sin la oferta: las tarjetas de siempre, sin distintivo, sin guion y sin gemelos", async () => {
    const { html } = await pintarTarjetas("es", false);
    const h = legible(html);
    expect(h).not.toContain("Black Friday");
    expect(h).not.toContain("<script");
    expect(h).not.toContain("bf-normal");
    expect(h).toContain('<span class="ui-pp__amount">15 €</span>');
    expect(h).toContain('<span class="ui-pp__amount">129 €</span>');
  });
});

describe("las tarjetas con la oferta, en los 12 idiomas", () => {
  for (const loc of LOCALES) {
    it(`${loc}: se pintan sin un mensaje roto y con las cifras de la oferta`, async () => {
      const { html, oferta, planes } = await pintarTarjetas(loc, true);
      const o = oferta as TerminosDeLaOferta;
      for (const cifra of [o.pro.mensual, o.pro.anual, o.equipo.mensual, o.equipo.anual, o.equipo.extraMensual, planes.pro.mensual]) {
        expect(html).toContain(cifra);
      }
      expect(html).toContain("Black Friday");
      expect(html).toContain(o.pct);
    });
  }
});

describe("los demás textos de la oferta se formatean en los 12 idiomas", () => {
  for (const loc of LOCALES) {
    it(`${loc}: condiciones, portada, panel, resumen y alta`, () => {
      const m = mensajesDe(loc);
      const o = terminosDeLaOferta(loc, TARIFAS_RESPALDO, EN_PLAZO, CON_VARIABLE)!;
      const p = terminosDeLosPlanes(loc, TARIFAS_RESPALDO);
      const etiquetas = { b: (c: string) => `<b>${c}</b>`, terms: (c: string) => `[${c}]` };
      const tp = createTranslator({ locale: loc, messages: m, namespace: "pricingPage.offer" as never, onError: lanzar });
      const todo = [
        tp("title" as never),
        tp.markup("what" as never, { ...etiquetas, pct: o.pct } as never),
        tp.markup(
          "amounts" as never,
          {
            ...etiquetas,
            proMonthly: o.pro.mensual,
            proYearly: o.pro.anual,
            teamMonthly: o.equipo.mensual,
            teamYearly: o.equipo.anual,
            included: p.equipo.incluidos,
            extraMonthly: o.equipo.extraMensual,
            extraYearly: o.equipo.extraAnual,
            currency: p.moneda,
          } as never,
        ),
        tp.markup(
          "duration" as never,
          {
            ...etiquetas,
            months: o.meses,
            proMonthly: p.pro.mensual,
            proYearly: p.pro.anual,
            teamMonthly: p.equipo.mensual,
            teamYearly: p.equipo.anual,
            extraMonthly: p.equipo.extraMensual,
            extraYearly: p.equipo.extraAnual,
          } as never,
        ),
        tp.markup("until" as never, { ...etiquetas, until: o.fecha, utc: o.horaUtc, months: o.meses } as never),
        tp.markup("rules" as never, etiquetas as never),
        tp.markup("scope" as never, etiquetas as never),
      ];
      // El precio de después y el plazo, tal cual, en las condiciones.
      expect(todo.join(" ")).toContain(p.pro.mensual);
      expect(todo.join(" ")).toContain(o.fecha);
      expect(todo.join(" ")).toContain(o.horaUtc);

      const tl = createTranslator({ locale: loc, messages: m, namespace: "landing.pricing" as never, onError: lanzar });
      expect(tl.markup("offer" as never, { ...etiquetas, pct: o.pct, months: o.meses, until: o.fecha } as never)).toContain(o.fecha);
      // La píldora del cierre lleva el distintivo y el precio de DESPUÉS.
      const pildora = tl("offerPill" as never, { pct: o.pct, amount: o.pro.mensual, per: tl("per" as never), months: o.meses, after: p.pro.mensual } as never);
      expect(pildora).toContain(o.pro.mensual);
      expect(pildora).toContain(p.pro.mensual);
      expect(pildora).toContain("Black Friday");
      expect(pildora).toContain(o.pct);
      // El IVA lo dice el `taxNote` de justo debajo: la línea de la oferta no lo repite.
      const linea = tl.markup("offer" as never, { ...etiquetas, pct: o.pct, months: o.meses, until: o.fecha } as never);
      expect(linea).not.toMatch(/IVA|VAT|MwSt|TVA|PPN|btw|KDV/);

      const ta = createTranslator({ locale: loc, messages: m, namespace: "dashboard" as never, onError: lanzar });
      const k = (s: string) => `accountPlanStrip.${s}` as never;
      expect(ta(k("offerBadge"), { pct: o.pct } as never)).toContain(o.pct);
      expect(ta(k("offerProPrice"), { monthly: o.pro.mensual, yearly: o.pro.anual, months: o.meses, afterMonthly: p.pro.mensual, afterYearly: p.pro.anual } as never)).toContain(p.pro.anual);
      expect(
        ta(k("offerTeamPrice"), {
          monthly: o.equipo.mensual,
          yearly: o.equipo.anual,
          months: o.meses,
          afterMonthly: p.equipo.mensual,
          afterYearly: p.equipo.anual,
          included: p.equipo.incluidos,
        } as never),
      ).toContain(p.equipo.anual);
      expect(ta(k("offerTeamHint"), { included: p.equipo.incluidos, extra: o.equipo.extraMensual, months: o.meses, after: p.equipo.extraMensual } as never)).toContain(o.equipo.extraMensual);
      expect(ta(k("offerCheckoutMonthly"), { monthly: o.pro.mensual, months: o.meses } as never)).toContain(o.pro.mensual);
      expect(ta(k("offerCheckoutYearly"), { yearly: o.pro.anual } as never)).toContain(o.pro.anual);
      expect(ta(k("offerCheckoutTeamMonthly"), { monthly: o.equipo.mensual, months: o.meses } as never)).toContain(o.equipo.mensual);
      expect(ta(k("offerCheckoutTeamYearly"), { yearly: o.equipo.anual } as never)).toContain(o.equipo.anual);
      expect(ta.markup(k("offerNote"), { ...etiquetas, pct: o.pct, months: o.meses, until: o.fecha } as never)).toContain(o.fecha);
      expect(ta(k("offerWithCode"), { codigo: "PROBADORES" } as never)).toContain("PROBADORES");
      expect(ta.markup(k("planBodyOffer"), { ...etiquetas, pct: o.pct, months: o.meses, until: o.fecha } as never)).toContain(o.fecha);
      expect(
        ta("trialKeyButton.priceNoteOffer" as never, {
          monthly: o.pro.mensual,
          yearly: o.pro.anual,
          months: o.meses,
          afterMonthly: p.pro.mensual,
          afterYearly: p.pro.anual,
        } as never),
      ).toContain(p.pro.anual);
      // El aviso del plan elegido en el panel: la fecha corta y el enlace a las condiciones.
      const panel = ta.markup("overview.planChosen.offer" as never, { ...etiquetas, months: o.meses, until: o.fechaCorta } as never);
      expect(panel).toContain(o.fechaCorta);
      expect(panel).toMatch(/\[[^\]]+\]$/);

      const tu = createTranslator({ locale: loc, messages: m, namespace: "auth.signupPlan" as never, onError: lanzar });
      // El alta: el importe con la oferta, cuánto dura y el de después; en
      // pequeño, hasta cuándo (hora de Madrid) y que no lleva IVA.
      expect(tu("teamMonthly" as never, { price: o.equipo.mensual, seats: p.equipo.incluidos } as never)).toContain(o.equipo.mensual);
      expect(tu("offerMonthly" as never, { months: o.meses, after: p.pro.mensual } as never)).toContain(p.pro.mensual);
      expect(tu("offerYearly" as never, { after: p.equipo.anual } as never)).toContain(p.equipo.anual);
      expect(tu("offerFine" as never, { until: o.fechaCorta } as never)).toContain(o.fechaCorta);
      expect(tu("offerFine" as never, { until: o.fechaCorta } as never)).toMatch(/IVA|VAT|MwSt|TVA|PPN|btw|KDV/);
    });
  }
});

describe("el panel (BillingButtons) con y sin la oferta", () => {
  async function pintarPanel(oferta: OfertaDelPanel | null, codigo: string | null = null) {
    const { BillingButtons } = await import("@/app/[locale]/dashboard/components/BillingButtons");
    const planes = terminosDeLosPlanes("es", TARIFAS_RESPALDO);
    const html = renderToStaticMarkup(
      createElement(
        NextIntlClientProvider,
        { locale: "es", messages: mensajesDe("es"), timeZone: "Europe/Madrid", onError: lanzar } as never,
        createElement(BillingButtons, {
          isActive: false,
          codigo,
          oferta,
          precios: {
            pro: { monthly: planes.pro.mensual, yearly: planes.pro.anual },
            equipo: { monthly: planes.equipo.mensual, yearly: planes.equipo.anual, incluidos: 10, extraMonthly: planes.equipo.extraMensual },
          },
        }),
      ),
    );
    return legible(html);
  }
  const o = terminosDeLaOferta("es", TARIFAS_RESPALDO, EN_PLAZO, CON_VARIABLE)!;
  const delPanel: OfertaDelPanel = {
    pct: o.pct,
    meses: o.meses,
    fecha: o.fecha,
    pro: { monthly: o.pro.mensual, yearly: o.pro.anual },
    equipo: { monthly: o.equipo.mensual, yearly: o.equipo.anual, extraMonthly: o.equipo.extraMensual },
  };

  it("con la oferta: el distintivo en cada plan, el precio de después y los botones con la oferta", async () => {
    const h = await pintarPanel(delPanel);
    expect(h.match(/Black Friday · −85 %/g)?.length).toBeGreaterThanOrEqual(2);
    expect(h).toContain("2,25 € por asiento al mes los 6 primeros meses (después, 15 €)");
    expect(h).toContain("19,35 € al mes los 6 primeros meses (después, 129 €)");
    expect(h).toContain("Suscríbete — 2,25 €/asiento/mes los 6 primeros meses →");
    expect(h).toContain("Suscríbete — 22,50 €/asiento el primer año →");
    expect(h).toContain("No se acumula con otros códigos.");
    expect(h).toContain('href="/pricing#oferta"');
  });

  it("con la oferta y un código propio, dice la regla (no se acumulan; gana el suyo si es personal o no le deja peor)", async () => {
    const h = await pintarPanel(delPanel, "PROBADORES");
    expect(h).toContain("si el código PROBADORES es personal para tu cuenta");
    expect(h).toContain("si no, la oferta Black Friday.");
    expect(h).not.toContain("Al pagar se aplicará el código PROBADORES.");
  });

  it("sin la oferta: los precios y botones de siempre", async () => {
    const h = await pintarPanel(null, "PROBADORES");
    expect(h).not.toContain("Black Friday");
    expect(h).toContain("Suscríbete — 15 €/asiento/mes →");
    expect(h).toContain("Al pagar se aplicará el código PROBADORES.");
  });
});

describe("cada página lee la oferta del mismo sitio, con el reloj de su render", () => {
  const leer = (f: string) => readFileSync(new URL(`../../../${f}`, import.meta.url), "utf8");
  it("portada, /pricing y alta: terminosDeLaOferta con las tarifas de la página y Date.now()", () => {
    for (const f of ["app/[locale]/page.tsx", "app/[locale]/pricing/page.tsx", "app/[locale]/signup/page.tsx"]) {
      expect(leer(f), f).toContain("terminosDeLaOferta(locale, await tarifasDeLosPlanes(), Date.now())");
    }
    expect(leer("app/[locale]/dashboard/components/AccountPlanStrip.tsx")).toContain("terminosDeLaOferta(locale, tarifas, Date.now())");
  });

  it("el fin de la oferta corre en TODAS las páginas públicas: guion y componente de cliente en la barra de navegación", () => {
    const barra = leer("app/components/NavBar.tsx");
    expect(barra).toContain("guionFinDeOferta()");
    expect(barra).toContain("<FinDeOferta />");
    expect(leer("app/components/FinDeOferta.tsx")).toContain("programarFinDeOferta(");
  });

  it("la píldora del cierre de la portada pasa el distintivo y el precio de después", () => {
    const portada = leer("app/[locale]/page.tsx");
    const i = portada.indexOf('t("pricing.offerPill"');
    expect(i).toBeGreaterThan(0);
    const llamada = portada.slice(i, portada.indexOf("})", i));
    expect(llamada).toContain("pct: oferta.pct");
    expect(llamada).toContain("after: planes.pro.mensual");
  });

  it("/pricing publica las condiciones en #oferta y las enlaza desde el índice", () => {
    const pagina = leer("app/[locale]/pricing/page.tsx");
    expect(pagina).toContain('<h2 id="oferta">');
    expect(pagina).toContain('<a href="#oferta">');
    for (const k of ["offer.what", "offer.amounts", "offer.duration", "offer.until", "offer.rules", "offer.scope"]) {
      expect(pagina).toContain(`"${k}"`);
    }
  });
});

describe("los textos que prometían el «primer año» a cada asiento añadido", () => {
  it("es: el asiento anual es el de la primera factura anual, y la duración dice qué pasa con los que se añaden después", () => {
    const m = mensajesDe("es") as unknown as { pricingPage: { offer: { duration: string; amounts: string } } };
    expect(m.pricingPage.offer.amounts).toContain("{extraYearly} en la primera factura anual");
    expect(m.pricingPage.offer.amounts).not.toContain("{extraYearly} el primer año");
    expect(m.pricingPage.offer.duration).toContain("los que añadas después se facturan, prorrateados, al precio normal");
  });

  it("it: «dell’85 %», no «del 85 %»", () => {
    const m = mensajesDe("it") as unknown as { pricingPage: { offer: { what: string } } };
    expect(m.pricingPage.offer.what).toContain("uno sconto dell’{pct}");
  });
});
