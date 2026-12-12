import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { ANCHO_MINIMO_DE_LA_ESCENA, GUARDIAN_DE_UNTWICE } from "./piel";

/**
 * LEVEL 2C OF THE UNTWICE LOOK (09-12-2026): the home's scene, the home's
 * tiles, the 404 and the browser titles.
 *
 * What a unit test can hold: that the art is referenced from untwice.com and
 * never copied or named in a sheet, that it is inserted late and revealed with
 * a fade, that the 404 under /dashboard is the one it was, and that the titles
 * of the home and the guides end in UnTwice in the twelve locales. That the
 * art is not the largest contentful paint is the browser's behaviour: it is
 * measured, not unit-tested (piel.ts says the same of the plate).
 */
const leer = (ruta: string) => readFileSync(fileURLToPath(new URL(ruta, import.meta.url)), "utf8");
const LOCALES = ["ca", "de", "en", "es", "fr", "id", "it", "nl", "pl", "pt", "tr", "vi"];
const css = leer("../untwice.css");
const lamina = leer("./LaminaDeUntwice.tsx");

describe("level 2c · art from untwice.com, late and faded in", () => {
  it("the sheet names no image, and the component takes its file from whoever uses it", () => {
    expect(css).not.toMatch(/url\(/);
    expect(lamina).not.toMatch(/https?:\/\//);
    expect(GUARDIAN_DE_UNTWICE).toBe("https://untwice.com/media/sprites/pose/guardian-reposo.webp");
  });

  it("nothing in the HTML: the image is inserted after `load`, with low priority and no alternative text", () => {
    expect(lamina).toMatch(/^"use client";/);
    expect(lamina).toContain("{cargada ? (");
    expect(lamina).toContain('window.addEventListener("load", alCargar, { once: true });');
    expect(lamina).toContain('aria-hidden="true"');
    expect(lamina).toContain('alt=""');
    expect(lamina).toContain('fetchPriority="low"');
  });

  it("first painted transparent: revealed only after decode() and two frames, and only the real file reveals", () => {
    expect(lamina).toMatch(/img\.decode\(\)\.then\(\s*\(\) =>\s*requestAnimationFrame\(\(\) =>\s*requestAnimationFrame\(\(\) => \{\s*if \(vigente\(\)\) setPintada\(true\);/);
    expect(lamina).toMatch(/if \(img\.currentSrc !== src\) \{\s*setPintada\(false\);\s*return;\s*\}/);
    expect(lamina).toContain("{desdeAncho ? <source media={`not all and (min-width: ${desdeAncho}px)`} srcSet={NADA} /> : null}");
    for (const caja of ["ut-patio", "ut-nf-guardian"]) {
      expect(css, caja).toMatch(new RegExp(`\\.${caja} \\{[^}]*opacity: 0; transition: opacity [.\\d]+s ease-out;( will-change: opacity;)? \\}`));
      expect(css, caja).toContain(`.${caja}[data-pintada] { opacity: 1; }`);
      // A fade is not motion: with reduced motion it is shorter, never instant.
      expect(css, caja).toContain(`@media (prefers-reduced-motion: reduce) { .${caja} { transition-duration: .4s !important; } }`);
    }
  });

  it("the courtyard fades on its own layer: without it Chrome took the image as the LCP when the fade ended (measured, reduced motion)", () => {
    expect(css).toMatch(/\.ut-patio \{[^}]*opacity: 0; transition: opacity 1\.2s ease-out; will-change: opacity; \}/);
  });

  it("the courtyard is desktop only: not painted and not requested below the plate's width", () => {
    expect(ANCHO_MINIMO_DE_LA_ESCENA).toBe(761);
    expect(css).toContain("\n.ut-patio { display: none; }\n@media (min-width: 761px) {");
  });
});

describe("level 2c · the home's tiles wear the family palette, on the home only", () => {
  it("every colour of the mosaic is re-declared under the home's wrapper", () => {
    const mosaico = leer("./campana/MosaicoDeLlamadas.tsx");
    const colores = [...mosaico.matchAll(/"(#[0-9A-F]{6})"/g)].map((m) => m[1]);
    expect(colores).toHaveLength(9);
    for (const c of colores) expect(css, c).toContain(`.ut .lp2 .mosaico [fill="${c}"] { fill: #`);
  });
});

describe("level 2c · the 404", () => {
  const pagina = leer("../[locale]/not-found.tsx");
  it("the public one has the guardian of untwice.com; the one under /dashboard keeps its frame", () => {
    // The two variants of the page body, inside <main> (above it, since
    // 12-12-2026, the dashboard one's header: CabeceraDeLa404DelPanel).
    const cuerpo = pagina.slice(pagina.indexOf("<main"));
    const [panel, publico] = cuerpo.slice(cuerpo.indexOf("panel={")).split("publico={");
    expect(panel).toContain("<EmptyState");
    expect(panel).toContain("<GridBackground");
    expect(panel).not.toContain("LaminaDeUntwice");
    expect(publico).toContain('<LaminaDeUntwice className="ut-nf-guardian" src={GUARDIAN_DE_UNTWICE} ancho={172} alto={240} />');
    expect(publico).toContain('{t("gate")}');
    expect(publico).not.toContain("<EmptyState");
  });
  for (const loc of LOCALES) {
    it(`${loc}: the guardian's line exists`, () => {
      const m = JSON.parse(leer(`../../messages/${loc}.json`));
      expect(m.notFound.gate.length).toBeGreaterThan(10);
      expect(m.notFound.gate).not.toBe(loc === "en" ? "" : JSON.parse(leer("../../messages/en.json")).notFound.gate);
    });
  }
});

describe("level 2c · browser titles end in UnTwice", () => {
  for (const loc of LOCALES) {
    it(`${loc}: the home's title keeps its descriptive part and ends in « | UnTwice»`, () => {
      const titulo: string = JSON.parse(leer(`../../messages/${loc}.json`)).landing.metaTitle;
      expect(titulo).toMatch(/^.{20,} \| UnTwice$/);
      expect(titulo).not.toContain("BiVelio");
    });
  }
  it("the guides (index and each guide) end in « · UnTwice»", () => {
    expect(leer("../[locale]/guides/page.tsx")).toContain("title: `${indice.title} · UnTwice`,");
    expect(leer("../[locale]/guides/[slug]/page.tsx")).toContain("title: `${guia.title} · UnTwice`,");
  });
});
