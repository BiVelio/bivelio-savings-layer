import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { ANCHO_MINIMO_DE_LA_CABECERA, ANCHO_MINIMO_DE_LA_CARPETA, ANCHO_MINIMO_DEL_PERSONAJE, ARTE } from "./arte";

/**
 * LEVEL 2C · THE TECHNICAL PAGES IN THE UNTWICE LOOK.
 *
 * What this gate keeps true:
 * - the sheet cannot leak: every rule hangs from the public wrapper and from
 *   a root class only the technical pages use, so the landing, the access
 *   screens and the dashboard render as before;
 * - only the eight technical pages load it;
 * - the art is referenced from untwice.com, never copied into this public
 *   repository, and can never weigh on the first paint: nothing in the HTML,
 *   nothing below its width, first painted transparent, and drawn on a
 *   canvas so it is never the largest contentful paint;
 * - the honesty labels are not restyled here.
 */
const leer = (ruta: string) => readFileSync(new URL(ruta, import.meta.url), "utf8");

const css = leer("../../untwice-documento.css");
const sinComentarios = css.replace(/\/\*[\s\S]*?\*\//g, "");

/** Every selector of the sheet, at any nesting depth (media queries opened up). */
function selectores(hoja: string): string[] {
  const fuera: string[] = [];
  const re = /([^{}]+)\{/g;
  for (const m of hoja.matchAll(re)) {
    const cabeza = m[1]!.trim();
    if (!cabeza || cabeza.startsWith("@")) continue;
    // Keyframe steps are not selectors.
    if (/^(\d+%|from|to)(\s*,\s*(\d+%|from|to))*$/.test(cabeza)) continue;
    // Split on top-level commas only (`:is(a, b)` stays whole).
    let nivel = 0;
    let actual = "";
    for (const ch of cabeza) {
      if (ch === "(") nivel += 1;
      if (ch === ")") nivel -= 1;
      if (ch === "," && nivel === 0) {
        fuera.push(actual.trim());
        actual = "";
      } else actual += ch;
    }
    fuera.push(actual.trim());
  }
  return fuera;
}

const PAGINAS = [
  "../../[locale]/how-it-works/page.tsx",
  "../../[locale]/pricing/page.tsx",
  "../../[locale]/benchmarks/page.tsx",
  "../../[locale]/paper/page.tsx",
  "../../[locale]/guides/page.tsx",
  "../../[locale]/guides/[slug]/page.tsx",
  "../../[locale]/migrate-to-0.5/page.tsx",
  "../../[locale]/privacy/page.tsx",
] as const;

describe("level 2c · the document sheet cannot leak", () => {
  const todos = selectores(sinComentarios);

  it("every rule hangs from the public wrapper and a technical-page root, or is one of the art boxes", () => {
    expect(todos.length).toBeGreaterThan(80);
    const raiz = /^\.ut (:is\((\.terms-page|\.doc-page|\.hiw-page)(, (\.terms-page|\.doc-page|\.hiw-page))*\)|\.terms-page|\.doc-page|\.hiw-page|\.priv-page|\.paper-page)[ .:[]/;
    for (const sel of todos) {
      if (/^\.utd-[\w-]+/.test(sel)) continue;
      expect(raiz.test(`${sel} `), sel).toBe(true);
    }
  });

  it("the root classes it hangs from are the technical pages' and not the landing's", () => {
    // `.priv-page` and `.paper-page` sit on the same element as `.doc-page`.
    expect(leer("../../[locale]/privacy/page.tsx")).toContain('<div className="lp terms-page doc-page priv-page">');
    expect(leer("../../[locale]/paper/page.tsx")).toContain('<div className="lp doc-page paper-page">');
    expect(leer("../../[locale]/how-it-works/page.tsx")).toContain('<div className="lp hiw-page">');
    for (const p of ["../../[locale]/pricing/page.tsx", "../../[locale]/benchmarks/page.tsx", "../../[locale]/guides/page.tsx", "../../[locale]/guides/[slug]/page.tsx", "../../[locale]/migrate-to-0.5/page.tsx"]) {
      expect(leer(p), p).toMatch(/<div className="lp terms-page[ "]/);
    }
    const portada = leer("../../[locale]/page.tsx");
    expect(portada).not.toMatch(/className="[^"]*\b(terms-page|doc-page|hiw-page)\b/);
  });

  it("no token is declared on the root element, and no rule names the dashboard shell or an access piece", () => {
    expect(sinComentarios).not.toMatch(/:root\b/);
    expect(sinComentarios).not.toMatch(/(^|[\s,}])(html|body)\b/m);
    expect(sinComentarios).not.toMatch(/\.(app|acc|pfc)[-\w]*[\s,{:.>)]/);
  });

  it("the honesty labels are not named: evidence badges, receipts, verdicts, illustrative and synthetic marks", () => {
    expect(sinComentarios).not.toMatch(/ev-badge|recibo|veredicto|verdict|banco-estado|banco-veredicto|ilustrativ|sintetic|hiw-insignia|ui-bdgc/i);
  });

  it("only the eight technical pages load the sheet", () => {
    for (const p of PAGINAS) expect(leer(p), p).toContain('import "@/app/untwice-documento.css";');
    for (const p of ["../../[locale]/layout.tsx", "../../[locale]/page.tsx", "../../not-found.tsx", "../../[locale]/login/page.tsx", "../../[locale]/dashboard/layout.tsx", "../../[locale]/kit/page.tsx"]) {
      expect(leer(p), p).not.toContain("untwice-documento.css");
    }
  });

  it("a code frame is turned dark by re-declaring tokens inside it, and gets them back for print", () => {
    expect(sinComentarios).toMatch(/\.ut :is\(\.terms-page, \.doc-page, \.hiw-page\) :is\(\.codeframe, pre\.code, \.code2\) \{\s*--surface: var\(--utd-codigo\);/);
    expect(sinComentarios).toMatch(/@media print \{\s*\.ut :is\(\.terms-page, \.doc-page, \.hiw-page\) :is\(\.codeframe, pre\.code, \.code2\) \{ --surface: #FFFFFF; --ink: #000000;/);
  });
});

describe("level 2c · what a reader copies is never altered", () => {
  it("code in a column head keeps its case: every rule that sets capitals on a table head has its exception for code", () => {
    const mayusculas = sinComentarios.match(/[^{}]+\{[^}]*text-transform: uppercase[^}]*\}/g) ?? [];
    const deCabecera = mayusculas.flatMap((r) => selectores(r)).filter((sel) => /thead th$/.test(sel));
    expect(deCabecera.length).toBeGreaterThan(0);
    const sinMayusculas = (sinComentarios.match(/[^{}]+\{ text-transform: none; letter-spacing: normal; \}/g) ?? []).flatMap((r) => selectores(r));
    for (const sel of deCabecera) expect(sinMayusculas, sel).toContain(`${sel} code`);
  });

  it("a guide's table breaks between words, not inside one", () => {
    expect(sinComentarios).toContain(".ut .doc-page .ui-dtc.guia-datos[data-prose] .ui-dtc__table :is(th, td) { overflow-wrap: break-word; }");
  });

  it("the head of the pricing tiers table wraps, so the rate column is never pushed out of a phone", () => {
    expect(sinComentarios).toContain(".ut .terms-page .precios-tramos .ui-dtc__table thead th { white-space: normal; }");
  });

  it("the breadcrumb is not a text link: the rule of document links leaves it out", () => {
    expect(sinComentarios.match(/a:not\(\.btn, \.ui-bcrc__link\)/g)).toHaveLength(2);
  });
});

describe("level 2c · the art is referenced from untwice.com, never copied here", () => {
  it("every piece is a WebP under untwice.com/media, with its pixel size", () => {
    for (const [nombre, a] of Object.entries(ARTE)) {
      expect(a.src, nombre).toMatch(/^https:\/\/untwice\.com\/media\/(sprites\/pose|ilustraciones)\/[a-z-]+(-\d+)?\.webp$/);
      expect(a.ancho, nombre).toBeGreaterThan(100);
      expect(a.alto, nombre).toBeGreaterThan(100);
    }
  });

  it("the sheet has no image reference of any kind", () => {
    expect(css).not.toMatch(/url\(/);
    expect(css).not.toMatch(/image-set|background-image/);
  });

  it("no art file sits beside the components or in public/", () => {
    const aqui = readdirSync(new URL(".", import.meta.url));
    expect(aqui.filter((f) => /\.(webp|png|jpe?g|gif|avif|svg)$/i.test(f))).toEqual([]);
    for (const carpeta of ["../../../public/media", "../../../public/sprites", "../../../public/untwice"]) {
      expect(existsSync(new URL(carpeta, import.meta.url)), carpeta).toBe(false);
    }
  });

  it("untwice.com is allowed as an image source and nowhere else (the CSP of level 2a, untouched)", () => {
    const config = leer("../../../next.config.mjs");
    expect(config).toContain('const untwiceImg = ["https://untwice.com"];');
    expect(config.match(/untwiceImg/g)).toHaveLength(2);
  });
});

describe("level 2c · the art can never weigh on the first paint", () => {
  const arte = leer("./ArteDeUntwice.tsx");
  const guias = leer("./Guias.tsx");

  it("the HTML carries no image: the box is empty until the window has loaded AND the screen is wide enough", () => {
    expect(arte).toContain("const [visible, setVisible] = useState(false);");
    expect(arte).toContain("{visible ? <canvas ref={lienzo} width={1} height={1} /> : null}");
    expect(arte).toContain('let cargada = document.readyState === "complete";');
    expect(arte).toContain('if (!cargada) window.addEventListener("load", alCargar, { once: true });');
    expect(arte).toContain("const ancha = window.matchMedia(`(min-width: ${desde}px)`);");
    expect(arte).toContain("const decidir = () => setVisible(cargada && ancha.matches);");
    // No other way to show it, and the file is asked for only once it is to be shown.
    expect(arte.match(/setVisible\(/g)).toHaveLength(1);
    expect(arte).toMatch(/if \(!visible\) \{\s*setPintada\(false\);\s*return;\s*\}\s*let vigente = true;\s*let observador: ResizeObserver \| undefined;\s*const img = new Image\(\);/);
    expect(arte.match(/new Image\(\)/g)).toHaveLength(1);
    // The wrappers render no image of their own.
    expect(guias).not.toMatch(/<img|<picture|<source|<video|<canvas/);
    // No preload, no priority hint that would pull it forward.
    expect(arte).not.toMatch(/preload|fetchPriority = "high"|loading = "eager"/);
    expect(arte).toContain('img.fetchPriority = "low";');
  });

  it("it is never an image element: decoded off-document and drawn on a canvas, which is not an LCP candidate at any size", () => {
    // As an <img>, the 300 px illustration of the migration guide became that
    // page's LCP when it was revealed (72 ms -> 1248 ms on desktop): the
    // transparent first paint alone does not keep out an image smaller than
    // the viewport. Measured, not provable here; what is pinned is the code.
    const sinComentar = arte.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    expect(sinComentar).not.toMatch(/<img|<picture|<source|backgroundImage|background-image/);
    expect(sinComentar).toContain("ctx.drawImage(img, 0, 0, c.width, c.height);");
    expect(sinComentarios).toMatch(/\.utd-arte canvas \{ display: block; width: 100%; height: 100%;/);
    expect(sinComentarios).not.toMatch(/\bimg\b/);
  });

  it("its first paint is transparent: revealed only after decode(), the drawing and two animation frames", () => {
    expect(arte.match(/setPintada\(true\)/g)).toHaveLength(1);
    expect(arte).toMatch(/img\.decode\(\)\.then\(/);
    expect(arte).toMatch(/dibujar\(\);[^]*?requestAnimationFrame\(\(\) =>\s*requestAnimationFrame\(\(\) => \{\s*if \(vigente\) setPintada\(true\);/);
    expect(arte.indexOf("ctx.drawImage(")).toBeLessThan(arte.indexOf("setPintada(true)"));
    expect(sinComentarios).toMatch(/\.utd-arte \{ display: block;[^}]*opacity: 0; transition: opacity [^;]+;/);
    expect(sinComentarios).toContain(".utd-arte[data-pintada] { opacity: 1; }");
    // Opacity is set nowhere else on an art box.
    expect(sinComentarios.match(/\.utd-[\w-]+[^{}]*\{[^}]*opacity:/g)).toHaveLength(2);
  });

  it("the reveal is always a fade, with reduced motion too, and the breath is only for who has not asked for less motion", () => {
    expect(sinComentarios).toContain("@media (prefers-reduced-motion: reduce) { .utd-arte { transition-duration: .4s !important; } }");
    for (const linea of sinComentarios.split("\n").filter((l) => /^\s*\.utd-arte\b/.test(l))) expect(linea, linea).not.toMatch(/transition(-duration)?:\s*(none|0m?s)\b/);
    const conAnimacion = sinComentarios.split("\n").filter((l) => /animation(-delay)?:/.test(l));
    expect(conAnimacion.length).toBeGreaterThan(0);
    const ini = sinComentarios.indexOf("@media (min-width: 761px) and (prefers-reduced-motion: no-preference) {");
    const fin = sinComentarios.indexOf("@media (prefers-reduced-motion: reduce)");
    expect(ini).toBeGreaterThan(0);
    for (const linea of conAnimacion) {
      const en = sinComentarios.indexOf(linea);
      expect(en > ini && en < fin, linea).toBe(true);
    }
  });

  it("below its width nothing is painted and nothing is requested: the sheet and the component use the same numbers", () => {
    expect(ANCHO_MINIMO_DEL_PERSONAJE).toBe(761);
    expect(ANCHO_MINIMO_DE_LA_CARPETA).toBe(900);
    expect(ANCHO_MINIMO_DE_LA_CABECERA).toBe(1240);
    expect(sinComentarios).toContain(`\n.utd-arte, .utd-cabecera { display: none; }\n@media (min-width: ${ANCHO_MINIMO_DEL_PERSONAJE}px) {`);
    expect(sinComentarios).toMatch(new RegExp(`\\.utd-guarda \\{ display: none; \\}\\s*\\}\\s*@media \\(min-width: ${ANCHO_MINIMO_DE_LA_CARPETA}px\\) \\{[^@]*\\.utd-guarda \\{ display: block;`));
    expect(sinComentarios).toMatch(new RegExp(`@media \\(min-width: ${ANCHO_MINIMO_DE_LA_CABECERA}px\\) \\{[^@]*\\.utd-cabecera \\{ display: flex;`));
    // Outside a media query the art boxes have exactly one rule: not painted.
    const fuera = sinComentarios.split("\n").filter((l) => /^\.utd-/.test(l));
    expect(fuera).toEqual([".utd-arte, .utd-cabecera { display: none; }"]);
    expect(guias).toContain("<ArteDeUntwice key={a} arte={a} desde={ANCHO_MINIMO_DE_LA_CABECERA} />");
    expect(guias).toContain('<ArteDeUntwice arte={personaje} desde={ANCHO_MINIMO_DEL_PERSONAJE} className="utd-personaje" />');
    expect(leer("../../[locale]/privacy/page.tsx")).toContain('<Personaje personaje="guardian" desde={ANCHO_MINIMO_DE_LA_CARPETA} className="utd-guarda" />');
    // The folder the guardian stands beside appears at that same width.
    expect(leer("../../globals.css")).toMatch(/\.priv-hero-arte \{ display: none; margin: 0; \}\s*@media \(min-width: 900px\) \{/);
  });

  it("it is decoration: hidden from assistive technology, and the box has its proportions from the start", () => {
    expect(arte).toContain('aria-hidden="true"');
    expect(arte).toContain("style={{ aspectRatio: `${ancho} / ${alto}` }}");
    expect(sinComentarios).toContain("@media print { .utd-arte, .utd-cabecera { display: none !important; } }");
  });

  it("a character stands in its own box beside the notice, never over it", () => {
    expect(sinComentarios).toMatch(/\.utd-con-guia \{ display: flex; align-items: flex-end;/);
    // Only the guardian of the privacy folder and the head illustrations are
    // positioned, and both outside the text (checked by measuring, 12 languages).
    const posicionadas = sinComentarios.split("\n").filter((l) => /position: absolute/.test(l) && /utd-/.test(l));
    expect(posicionadas).toHaveLength(2);
  });
});
