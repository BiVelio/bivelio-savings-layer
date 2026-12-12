import { describe, it, expect } from "vitest";

import { formatearPrecio, formatoDeImporte } from "./precio";

/**
 * El precio de suscripción no tenía NINGÚN test — ese vacío es exactamente cómo la web
 * llegó a anunciar dólares mientras Stripe cobraba euros.
 */
describe("formatearPrecio", () => {
  const cuatroEuros = { amount: 400, currency: "eur" };
  const treintaYNueve = { amount: 3900, currency: "eur" };

  it("usa la moneda que le llega, no una fija", () => {
    // Lo que rompió el producto fue tener el símbolo escrito a mano.
    expect(formatearPrecio("es", cuatroEuros)).toContain("€");
    expect(formatearPrecio("es", cuatroEuros)).not.toContain("$");
    expect(formatearPrecio("en", { amount: 400, currency: "usd" })).toContain("$");
  });

  it("coloca el símbolo según el idioma", () => {
    // En español el símbolo va detrás; en inglés, delante. Antes los 12 idiomas
    // decían "€4", que solo es correcto en inglés.
    const es = formatearPrecio("es", cuatroEuros);
    const en = formatearPrecio("en", cuatroEuros);
    expect(es.trim().endsWith("€")).toBe(true);
    expect(en.trim().startsWith("€")).toBe(true);
  });

  it("oculta los decimales cuando el importe es entero", () => {
    expect(formatearPrecio("en", cuatroEuros)).toBe("€4");
    expect(formatearPrecio("en", treintaYNueve)).toBe("€39");
  });

  it("muestra los decimales cuando de verdad los hay", () => {
    expect(formatearPrecio("en", { amount: 450, currency: "eur" })).toBe("€4.50");
  });

  it("una moneda SIN decimales no se divide entre 100", () => {
    // Stripe expresa el yen en unidades enteras. Dividir entre 100 daría un importe
    // cien veces menor, y en silencio.
    expect(formatearPrecio("en", { amount: 500, currency: "jpy" })).toContain("500");
    expect(formatearPrecio("en", { amount: 500, currency: "jpy" })).not.toContain("5.00");
  });

  it("es determinista: el mismo locale da siempre el mismo texto", () => {
    // La garantía que evita el error de hidratación #418.
    const a = formatearPrecio("de", cuatroEuros);
    const b = formatearPrecio("de", cuatroEuros);
    expect(a).toBe(b);
  });
});

/**
 * LOS MILLARES, COMO EN untwice.com (auditoría final, 11-12-2026). El alta en
 * español decía «1290 € / año» y untwice.com/es/pricing/ dice «1.290 €». Lo que
 * pinta el sitio, copiado de su HTML con GET ese día (con sus espacios duros:
 * U+00A0 antes del «€» y, en francés, U+202F entre los millares):
 *   en «€1,290» · es «1.290 €» · ca «1.290 €» · fr «1 290 €»
 * y, de tres cifras, «€129» · «129 €» · «129 €» · «129 €».
 */
describe("formatearPrecio · los millares siempre agrupados, en los 12 idiomas", () => {
  const NBSP = "\u00a0";
  const NNBSP = "\u202f";
  const TEAM_ANUAL = { amount: 129_000, currency: "eur" };
  const TEAM_MENSUAL = { amount: 12_900, currency: "eur" };

  it("en, es, ca y fr: lo mismo que untwice.com/{L}/pricing/, carácter a carácter", () => {
    expect(formatearPrecio("en", TEAM_ANUAL)).toBe("€1,290");
    expect(formatearPrecio("es", TEAM_ANUAL)).toBe(`1.290${NBSP}€`);
    expect(formatearPrecio("ca", TEAM_ANUAL)).toBe(`1.290${NBSP}€`);
    expect(formatearPrecio("fr", TEAM_ANUAL)).toBe(`1${NNBSP}290${NBSP}€`);
    expect(formatearPrecio("en", TEAM_MENSUAL)).toBe("€129");
    expect(formatearPrecio("es", TEAM_MENSUAL)).toBe(`129${NBSP}€`);
    expect(formatearPrecio("fr", TEAM_MENSUAL)).toBe(`129${NBSP}€`);
  });

  it("los otros ocho, con el separador de su idioma (es, it y pl ya no dejan «1290» sin agrupar)", () => {
    const sinEspacios = (l: string) => formatearPrecio(l, TEAM_ANUAL).replace(/[\u00a0\u202f ]/g, " ");
    expect(sinEspacios("de")).toBe("1.290 €");
    expect(sinEspacios("it")).toBe("1.290 €");
    // El de Portugal (pt-PT), como el resto del portugués de la web (12-12-2026).
    expect(sinEspacios("pt")).toBe("1 290 €");
    expect(sinEspacios("nl")).toBe("€ 1.290");
    expect(sinEspacios("pl")).toBe("1 290 €");
    expect(sinEspacios("tr")).toBe("€1.290");
    expect(sinEspacios("id")).toBe("€1.290");
    expect(sinEspacios("vi")).toBe("1.290 €");
  });

  it("con decimales también (la oferta: 193,50 €)", () => {
    expect(formatearPrecio("es", { amount: 19_350, currency: "eur" })).toBe(`193,50${NBSP}€`);
    expect(formatearPrecio("en", { amount: 19_350, currency: "eur" })).toBe("€193.50");
  });

  it("el portugués, con el formato de Portugal: «22,50 €», «19,35 €», «129 €», «1 290 €» (antes, «€ 22,50»)", () => {
    // Auditoría final, 12-12-2026: el texto es de Portugal y los importes
    // salían con el formato de Brasil (el de `pt` a secas en Intl).
    const pt = (c: number) => formatearPrecio("pt", { amount: c, currency: "eur" }).replace(/[\u00a0\u202f]/g, " ");
    expect(pt(2_250)).toBe("22,50 €");
    expect(pt(1_935)).toBe("19,35 €");
    expect(pt(12_900)).toBe("129 €");
    expect(pt(129_000)).toBe("1 290 €");
    expect(formatoDeImporte("pt", { currency: "EUR" }).resolvedOptions().locale).toBe("pt-PT");
    // Los demás idiomas, el suyo tal cual.
    for (const l of ["es", "en", "ca", "fr", "de", "it", "nl", "pl", "tr", "id", "vi"]) {
      expect(formatoDeImporte(l, { currency: "EUR" }).resolvedOptions().locale, l).toBe(l);
    }
  });

  it("formatoDeImporte agrupa siempre, sea cual sea el resto de opciones", () => {
    expect(formatoDeImporte("es", { currency: "EUR" }).format(1234.5)).toBe(`1.234,50${NBSP}€`);
    expect(formatoDeImporte("es", { currency: "EUR", maximumFractionDigits: 0 }).format(5000)).toBe(`5.000${NBSP}€`);
    expect(formatoDeImporte("pl", { currency: "EUR", useGrouping: false }).resolvedOptions().useGrouping).toBe("always");
  });
});
