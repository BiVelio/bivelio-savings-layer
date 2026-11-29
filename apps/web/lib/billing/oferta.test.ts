import { describe, expect, it, vi } from "vitest";

import { formatearPrecio } from "@/lib/format/precio";
import { terminosDeLaOferta, plazoDeLaOferta } from "@/lib/legal/precios-publicados";
import { TARIFAS_RESPALDO } from "@/lib/stripe/pricing";

import {
  CLASE_SIN_OFERTA,
  CLASE_SOLO_OFERTA,
  FIN_DE_LA_OFERTA,
  OFERTA_BLACK_FRIDAY,
  codigoDeLaOferta,
  dentroDelPlazo,
  guionFinDeOferta,
  importeConOferta,
  ofertaActiva,
  promocionDeLaOferta,
  tarifaConOferta,
} from "./oferta";
import { PRECIOS_DE_LOS_PLANES } from "./planes";

/**
 * LA OFERTA BLACK FRIDAY: cuándo está encendida, cuánto se paga con ella y
 * cuándo se apaga sola (lib/billing/oferta.ts).
 *
 * Lo que fijan estas pruebas es lo que la web PROMETE: un precio con la
 * oferta que sale de planes.ts (nunca tecleado), y un plazo que acaba al
 * terminar el 31-12-2026 a las 23:59:59 de Madrid, ni un segundo antes ni uno
 * después. Lo que COBRA Stripe lo decide el cupón; su forma va en el PR.
 */

const CON_VARIABLE = { STRIPE_PROMO_BLACK_FRIDAY: "promo_1BlackFriday85" };
const SIN_VARIABLE = {};
const EN_PLAZO = Date.parse("2026-11-30T09:00:00Z");
const ULTIMO_MS = Date.parse("2026-12-31T22:59:59.999Z");
const PRIMERO_SIN = Date.parse("2026-12-31T23:00:00.000Z");

describe("ofertaActiva: la variable Y el plazo", () => {
  it("dentro de plazo y con STRIPE_PROMO_BLACK_FRIDAY: encendida", () => {
    expect(ofertaActiva(EN_PLAZO, CON_VARIABLE)).toBe(true);
    expect(promocionDeLaOferta(EN_PLAZO, CON_VARIABLE)).toBe("promo_1BlackFriday85");
  });

  it("el último segundo anunciado (23:59:59 de Madrid) entra entero; el siguiente ya no", () => {
    expect(ofertaActiva(ULTIMO_MS, CON_VARIABLE)).toBe(true);
    expect(ofertaActiva(PRIMERO_SIN, CON_VARIABLE)).toBe(false);
    expect(FIN_DE_LA_OFERTA).toBe(PRIMERO_SIN);
    // Y ese último segundo es, en Madrid, las 23:59:59 del 31 de diciembre.
    const madrid = new Intl.DateTimeFormat("es", {
      timeZone: "Europe/Madrid",
      dateStyle: "short",
      timeStyle: "medium",
    }).format(Date.parse(OFERTA_BLACK_FRIDAY.ultimoSegundoUtc));
    expect(madrid).toBe("31/12/26, 23:59:59");
  });

  it("fuera de plazo: apagada aunque la variable siga puesta", () => {
    expect(ofertaActiva(Date.parse("2027-01-01T00:00:00Z"), CON_VARIABLE)).toBe(false);
    expect(promocionDeLaOferta(Date.parse("2027-01-15T12:00:00Z"), CON_VARIABLE)).toBeNull();
  });

  it("sin variable (o vacía): apagada, también dentro de plazo", () => {
    expect(ofertaActiva(EN_PLAZO, SIN_VARIABLE)).toBe(false);
    expect(ofertaActiva(EN_PLAZO, { STRIPE_PROMO_BLACK_FRIDAY: "  " })).toBe(false);
    expect(promocionDeLaOferta(EN_PLAZO, SIN_VARIABLE)).toBeNull();
  });

  it("una variable que no es un id `promo_…` (un código tecleado, un cupón) no enciende nada", () => {
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(codigoDeLaOferta({ STRIPE_PROMO_BLACK_FRIDAY: "BLACKFRIDAY85" })).toBeNull();
    expect(codigoDeLaOferta({ STRIPE_PROMO_BLACK_FRIDAY: "coupon_85" })).toBeNull();
    expect(ofertaActiva(EN_PLAZO, { STRIPE_PROMO_BLACK_FRIDAY: "BLACKFRIDAY85" })).toBe(false);
    aviso.mockRestore();
  });

  it("se recorta: un salto de línea al pegar la variable en Vercel no la apaga", () => {
    expect(codigoDeLaOferta({ STRIPE_PROMO_BLACK_FRIDAY: " promo_1BlackFriday85\n" })).toBe("promo_1BlackFriday85");
  });

  it("un reloj roto (NaN) no deja la web anunciando la oferta", () => {
    expect(dentroDelPlazo(Number.NaN)).toBe(false);
    expect(ofertaActiva(new Date("no es una fecha"), CON_VARIABLE)).toBe(false);
  });

  it("por defecto lee process.env en cada llamada, no al cargar el módulo", () => {
    vi.stubEnv("STRIPE_PROMO_BLACK_FRIDAY", "promo_desdeElEntorno");
    expect(ofertaActiva(EN_PLAZO)).toBe(true);
    vi.stubEnv("STRIPE_PROMO_BLACK_FRIDAY", "");
    expect(ofertaActiva(EN_PLAZO)).toBe(false);
    vi.unstubAllEnvs();
  });
});

describe("los importes con la oferta salen de planes.ts", () => {
  const P = PRECIOS_DE_LOS_PLANES;

  it("85 % menos, al céntimo: Pro 2,25 € / 22,50 €; Team 19,35 € / 193,50 €; asiento adicional 1,80 € / 18 €", () => {
    expect(importeConOferta(P.pro.monthly.asientoCentimos)).toBe(225);
    expect(importeConOferta(P.pro.yearly.asientoCentimos)).toBe(2_250);
    expect(importeConOferta(P.equipo.monthly.fijaCentimos)).toBe(1_935);
    expect(importeConOferta(P.equipo.yearly.fijaCentimos)).toBe(19_350);
    expect(importeConOferta(P.equipo.monthly.asientoCentimos)).toBe(180);
    expect(importeConOferta(P.equipo.yearly.asientoCentimos)).toBe(1_800);
  });

  it("la tarifa con oferta rebaja la cuota y el asiento, y deja igual los asientos incluidos", () => {
    const t = tarifaConOferta(P.equipo.monthly);
    expect(t).toEqual({ ...P.equipo.monthly, fijaCentimos: 1_935, asientoCentimos: 180 });
  });

  it("formateados en español, como los pinta la web", () => {
    const o = terminosDeLaOferta("es", TARIFAS_RESPALDO, EN_PLAZO, CON_VARIABLE)!;
    expect(o).not.toBeNull();
    const f = (c: number) => formatearPrecio("es", { amount: c, currency: "eur" });
    expect(o.pro).toEqual({ mensual: f(225), anual: f(2_250) });
    expect(o.equipo).toEqual({ mensual: f(1_935), anual: f(19_350), extraMensual: f(180), extraAnual: f(1_800) });
    // Lo que se lee en la página, con el espacio duro de Intl.
    expect(o.pro.mensual.replace(/\s/g, " ")).toBe("2,25 €");
    expect(o.pro.anual.replace(/\s/g, " ")).toBe("22,50 €");
    expect(o.equipo.mensual.replace(/\s/g, " ")).toBe("19,35 €");
    expect(o.equipo.anual.replace(/\s/g, " ")).toBe("193,50 €");
    expect(o.equipo.extraMensual.replace(/\s/g, " ")).toBe("1,80 €");
    expect(o.equipo.extraAnual.replace(/\s/g, " ")).toBe("18 €");
    expect(o.pct.replace(/\s/g, " ")).toBe("85 %");
    expect(o.meses).toBe(OFERTA_BLACK_FRIDAY.mesesEnMensual);
    expect(o.fecha).toContain("23:59:59");
    expect(o.fecha).toContain("2026");
    expect(o.horaUtc).toContain("22:59:59");
    expect(o.hasta).toBe(FIN_DE_LA_OFERTA);
  });

  it("fuera de plazo o sin variable no hay términos: las páginas pintan los precios de siempre", () => {
    expect(terminosDeLaOferta("es", TARIFAS_RESPALDO, PRIMERO_SIN, CON_VARIABLE)).toBeNull();
    expect(terminosDeLaOferta("es", TARIFAS_RESPALDO, EN_PLAZO, SIN_VARIABLE)).toBeNull();
    expect(plazoDeLaOferta("en", PRIMERO_SIN, CON_VARIABLE)).toBeNull();
  });

  it("el cupón que se pide en el PR es el que pinta la web: 85 % y 6 facturas mensuales", () => {
    expect(OFERTA_BLACK_FRIDAY.porcentaje).toBe(85);
    expect(OFERTA_BLACK_FRIDAY.mesesEnMensual).toBe(6);
    expect(OFERTA_BLACK_FRIDAY.zonaHoraria).toBe("Europe/Madrid");
  });
});

describe("el guion del navegador retira la oferta de una página generada antes del fin", () => {
  /** Ejecuta el guion con un reloj y un `document` de mentira; devuelve las hojas adoptadas. */
  function ejecutar(ahora: number): string[] {
    const adoptadas: { css: string }[] = [];
    class HojaFalsa {
      css = "";
      replaceSync(css: string) {
        this.css = css;
      }
    }
    const documento = { adoptedStyleSheets: adoptadas as unknown[] };
    const DateFalso = { now: () => ahora };
    new Function("Date", "CSSStyleSheet", "document", guionFinDeOferta())(DateFalso, HojaFalsa, documento);
    return (documento.adoptedStyleSheets as { css: string }[]).map((h) => h.css);
  }

  it("antes del fin no toca nada", () => {
    expect(ejecutar(ULTIMO_MS)).toEqual([]);
  });

  it("desde el fin esconde lo que es solo de la oferta y enseña su gemelo con el precio normal", () => {
    const [hoja] = ejecutar(PRIMERO_SIN);
    expect(hoja).toContain(`.${CLASE_SOLO_OFERTA}{display:none!important}`);
    expect(hoja).toContain(`.${CLASE_SIN_OFERTA}{display:contents!important}`);
  });

  it("si el navegador no sabe adoptar hojas, no rompe la página", () => {
    expect(() =>
      new Function("Date", "CSSStyleSheet", "document", guionFinDeOferta())({ now: () => PRIMERO_SIN }, undefined, {}),
    ).not.toThrow();
  });
});
