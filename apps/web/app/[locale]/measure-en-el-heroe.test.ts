import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import { LIMITES_MEDIR } from "@/lib/license/medir-publico";

/**
 * QUÉ ES MEASURE, EN EL HÉROE (auditoría externa del 30-11-2026, verificada).
 *
 * Quien llegaba en frío leía «Empezar con Measure» y no sabía que Measure es el
 * plan gratis de UnTwice Cloud (llamado Savings Cloud antes del 09-12-2026) hasta
 * llegar a #pricing, la sexta sección. Ahora, justo
 * bajo los dos botones (en móvil, bajo el de Measure), una línea lo dice con
 * sus topes de verdad: los de LIMITES_MEDIR, que aplica la ingesta.
 *
 *   · Los topes llegan por parámetro, formateados en el idioma de la página:
 *     el texto no lleva un dígito (portada-dice-lo-medido.test.ts).
 *   · La línea va DESPUÉS de los dos botones y antes del enlace de apoyo: los
 *     botones conservan clases y orden (instalar-gratis-primero,
 *     instalar-gratis-y-measure y dos-ofertas-pagina).
 *   · Corta: dos líneas como mucho a 360 px en inglés y en español (medido en
 *     el navegador el 30-11; aquí, su presupuesto de caracteres).
 *   · Sin «comisión»: es el héroe (la verja de landing.hero.* lo prohíbe) y
 *     Measure es gratis.
 */

const PAGINA = readFileSync(fileURLToPath(new URL("./page.tsx", import.meta.url)), "utf8");
const CSS = readFileSync(fileURLToPath(new URL("../globals.css", import.meta.url)), "utf8");
/** El fuente sin comentarios: lo que se comprueba es el JSX, no lo que se cuenta de él. */
const CODIGO = PAGINA.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const LOCALES = ["ca", "de", "en", "es", "fr", "id", "it", "nl", "pl", "pt", "tr", "vi"] as const;
type Loc = (typeof LOCALES)[number];
type Mensajes = { landing: { hero: Record<string, string> } };
const mensajes = (loc: Loc) =>
  JSON.parse(readFileSync(fileURLToPath(new URL(`../../messages/${loc}.json`, import.meta.url)), "utf8")) as Mensajes;

/** «Gratis» en cada idioma, como lo dicen las condiciones de Measure. */
const GRATIS: Record<Loc, RegExp> = {
  ca: /gratuït/,
  de: /kostenlos/,
  en: /\bfree\b/,
  es: /gratis/,
  fr: /gratuit/,
  id: /gratis/,
  it: /gratuito/,
  nl: /gratis/,
  pl: /darmowy/,
  pt: /gratuito/,
  tr: /ücretsiz/,
  vi: /miễn phí/,
};

/** La línea tal como la pinta la página: los parámetros que le pasa page.tsx. */
function pintar(loc: Loc, orgs: number = LIMITES_MEDIR.orgsPorCuenta): string {
  const t = createTranslator({ locale: loc, messages: mensajes(loc), namespace: "landing", onError: (e) => { throw e; } });
  return (t as unknown as (k: string, p: object) => string)("hero.ctaStartNote", {
    orgs,
    seats: LIMITES_MEDIR.asientos,
    requests: LIMITES_MEDIR.peticionesDiarias.toLocaleString(loc),
  });
}

describe("el héroe dice qué es Measure, con los topes de LIMITES_MEDIR", () => {
  it("la línea va tras los dos botones y antes del enlace de apoyo, con los topes del código", () => {
    const cta = CODIGO.slice(CODIGO.indexOf('className="hero-cta"'), CODIGO.indexOf('className="hpanel-shot"'));
    expect(cta).toMatch(
      /\{t\("hero\.ctaStart"\)\}\s*<\/Link>\s*<p className="hero-measure">\s*\{t\("hero\.ctaStartNote", \{ orgs: LIMITES_MEDIR\.orgsPorCuenta, seats: medir\.seats, requests: medir\.requests \}\)\}\s*<\/p>\s*<span className="hero-apoyo">/,
    );
    // `medir` sale de LIMITES_MEDIR, con el número en el idioma de la página.
    expect(CODIGO).toMatch(/seats: LIMITES_MEDIR\.asientos,\s*requests: LIMITES_MEDIR\.peticionesDiarias\.toLocaleString\(locale\),/);
    // Su estilo vive junto a las reglas de los botones del héroe.
    expect(CSS).toMatch(/\.lp \.hero-panel \.hero-cta \.hero-oss \{[^}]*\}\n(?:\/\*[\s\S]*?\*\/\n)?\.lp \.hero-panel \.hero-cta \.hero-measure \{/);
  });

  for (const loc of LOCALES) {
    it(`${loc}: dice que Measure es el plan gratis de UnTwice Cloud, sin dígitos escritos y con los topes por parámetro`, () => {
      const nota = mensajes(loc).landing.hero.ctaStartNote!;
      expect(nota, loc).toBeTruthy();
      expect(nota, loc).not.toMatch(/[0-9%]/);
      // {orgs} con plural donde el nombre lo pide; en id, tr y vi, el número solo.
      expect(nota, loc).toMatch(/\{orgs[,}]/);
      for (const p of ["{seats}", "{requests}"]) expect(nota, `${loc} ${p}`).toContain(p);
      expect(nota, loc).toContain("Measure");
      // En alemán, el compuesto de siempre («UnTwice-Cloud-Plan»).
      expect(nota, loc).toMatch(/UnTwice[ -]Cloud/);
      expect(nota, loc).not.toMatch(/Savings/);
      expect(nota, loc).toMatch(GRATIS[loc]);

      const pintada = pintar(loc);
      expect(pintada, loc).toContain(String(LIMITES_MEDIR.asientos));
      expect(pintada, loc).toContain(LIMITES_MEDIR.peticionesDiarias.toLocaleString(loc));
      expect(pintada, loc).not.toMatch(/[{}#]/);
      // Si el tope de organizaciones cambia, la frase lo dice con su número.
      expect(pintar(loc, 2), loc).toMatch(/\b2\b/);
    });
  }

  it("en/es: el texto exacto, corto (dos líneas como mucho a 360 px)", () => {
    const { orgsPorCuenta: o, asientos: s, peticionesDiarias: p } = LIMITES_MEDIR;
    // Cada cifra pegada a su nombre con un espacio duro (U+00A0): en móvil el
    // «1» se quedaba solo al final de la primera línea.
    const nb = " ";
    expect(pintar("en")).toBe(`Measure is the free UnTwice Cloud plan: ${o}${nb}organization${o === 1 ? "" : "s"}, ${s}${nb}seats and ${p.toLocaleString("en")}${nb}requests a day.`);
    expect(pintar("es")).toBe(`Measure es el plan gratis de UnTwice Cloud: ${o}${nb}organización${o === 1 ? "" : "es"}, ${s}${nb}asientos y ${p.toLocaleString("es")}${nb}peticiones al día.`);
    // Presupuesto medido el 30-11 con Geist a 13 px en 312 px útiles (360 px de
    // pantalla): 90 caracteres en inglés y 98 en español caben en dos líneas;
    // el español a 104 ya pedía tres.
    expect(pintar("en").length).toBeLessThanOrEqual(90);
    expect(pintar("es").length).toBeLessThanOrEqual(98);
  });
});
