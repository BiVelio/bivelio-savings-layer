import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { lineaDePropiedadDelPie } from "./linea-de-propiedad";

/**
 * EL PIE DE LA FAMILIA (la 404 de app.untwice.com) Y EL DEL ACCESO DICEN LA
 * MISMA FRASE DE PROPIEDAD (auditoría final, 12-12-2026: en de, fr, pt y tr
 * no coincidía). El pie añade la sede de BiVelio Inc, que el acceso no lleva.
 */
const LOCALES = ["ca", "de", "en", "es", "fr", "id", "it", "nl", "pl", "pt", "tr", "vi"];
const mensajes = (l: string) =>
  JSON.parse(readFileSync(new URL(`../../messages/${l}.json`, import.meta.url), "utf8")) as {
    auth: { footerOwner: string };
    landing: { footer: { ownership: string } };
  };

describe("la línea de propiedad del pie", () => {
  for (const l of LOCALES) {
    it(`${l}: es la del acceso, palabra por palabra, y detrás la sede de BiVelio Inc`, () => {
      const m = mensajes(l);
      const linea = lineaDePropiedadDelPie(m.auth.footerOwner, m.landing.footer.ownership);
      expect(linea.startsWith(`${m.auth.footerOwner} `), linea).toBe(true);
      const sede = linea.slice(m.auth.footerOwner.length + 1);
      expect(sede).toMatch(/^Delaware \([^)]+\)\.$/);
      // La sede es la que ya decía el pie (y dicen los correos): no se inventa.
      expect(m.landing.footer.ownership.endsWith(` ${sede}`)).toBe(true);
      expect(linea).toContain("BiVelio Inc");
      expect(linea.match(/EIN 35-2973094/g)).toHaveLength(1);
    });
  }

  it("los cuatro idiomas que discrepaban ya dicen la frase del acceso", () => {
    expect(lineaDePropiedadDelPie(mensajes("pt").auth.footerOwner, mensajes("pt").landing.footer.ownership)).toBe(
      "O UnTwice é software propriedade da BiVelio Inc, EIN 35-2973094. Delaware (Estados Unidos).",
    );
    expect(lineaDePropiedadDelPie(mensajes("tr").auth.footerOwner, mensajes("tr").landing.footer.ownership)).toBe(
      "UnTwice, BiVelio Inc, EIN 35-2973094 mülkiyetinde bir yazılımdır. Delaware (Amerika Birleşik Devletleri).",
    );
    expect(lineaDePropiedadDelPie(mensajes("de").auth.footerOwner, mensajes("de").landing.footer.ownership)).toBe(
      "UnTwice ist Software im Eigentum der BiVelio Inc, EIN 35-2973094. Delaware (Vereinigte Staaten).",
    );
    expect(lineaDePropiedadDelPie(mensajes("fr").auth.footerOwner, mensajes("fr").landing.footer.ownership)).toBe(
      "UnTwice est un logiciel propriété de BiVelio Inc, EIN 35-2973094. Delaware (États-Unis).",
    );
  });

  it("sin sede reconocible, la del acceso sola", () => {
    expect(lineaDePropiedadDelPie("A, EIN 35-2973094.", "algo sin el número")).toBe("A, EIN 35-2973094.");
    expect(lineaDePropiedadDelPie("A, EIN 35-2973094.", "B, EIN 35-2973094.")).toBe("A, EIN 35-2973094.");
  });
});
