import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

/**
 * THE UNTWICE LOOK OF THE DASHBOARD (level 3) IS A SKIN, AND ONLY A SKIN.
 *
 * `untwice-panel.css` repaints the signed-in dashboard in the UnTwice family.
 * What must stay true, and nothing else would notice if it stopped:
 *
 *   1. every rule hangs from `.utp` (the class the dashboard layout puts on
 *      its shell) or from the dashboard's own brand link, so taking the class
 *      away gives back the dashboard of before and no public page is touched;
 *   2. it paints: it never changes the shell's geometry (the rail stays
 *      288 px), hides a piece of data or declares a token on the root element;
 *   3. it does not rely on the order Next emits the sheets in;
 *   4. no proprietary art is copied into this public repository, and the art
 *      it references can never weigh on a phone or on the first paint.
 */
const WEB = fileURLToPath(new URL("../../../", import.meta.url));
const lee = (ruta: string) => readFileSync(WEB + ruta, "utf8");
const HOJA = "app/[locale]/dashboard/untwice-panel.css";
const css = lee(HOJA);
const sinComentarios = css.replace(/\/\*[\s\S]*?\*\//g, "");

/** Every selector of the sheet, at any nesting depth (the at-rule preludes are dropped). */
function selectores(): string[] {
  const out: string[] = [];
  for (const m of sinComentarios.matchAll(/(?:^|[{}])([^{}]+)\{/g)) {
    if (m[1]!.trim().startsWith("@")) continue;
    for (const s of porComas(m[1]!)) if (s.trim()) out.push(s.trim().replace(/\s+/g, " "));
  }
  return out;
}

/** Splits a selector list on its top-level commas (not the ones inside `:where(…)`). */
function porComas(lista: string): string[] {
  const out: string[] = [];
  let hondo = 0;
  let actual = "";
  for (const c of lista) {
    if (c === "(") hondo += 1;
    if (c === ")") hondo -= 1;
    if (c === "," && hondo === 0) {
      out.push(actual);
      actual = "";
    } else actual += c;
  }
  out.push(actual);
  return out;
}

function fuentes(dir: string, acc: string[] = []): string[] {
  for (const e of readdirSync(WEB + dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name.startsWith(".")) continue;
    const ruta = `${dir}/${e.name}`;
    if (e.isDirectory()) fuentes(ruta, acc);
    else if (/\.(ts|tsx)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) acc.push(ruta);
  }
  return acc;
}

describe("the dashboard's UnTwice skin · where it applies", () => {
  it("every rule hangs from the skin class, from the page that holds it, or from the dashboard's brand link", () => {
    const todos = selectores();
    expect(todos.length).toBeGreaterThan(60);
    const permitido = /^(?:\[dir="rtl"\] )?(?:\.app\.utp\b|\.utp\b|\.utp-escena\b|\.app-brand \.ut-logo|body:has\(> \.utp\)|html:has\(\.utp\))/;
    expect(todos.filter((s) => !permitido.test(s))).toEqual([]);
  });

  it("no token is declared on the root element, and none on the page's outer element unless it holds the shell", () => {
    expect(sinComentarios).not.toMatch(/:root\b/);
    expect(sinComentarios).not.toMatch(/(^|[\s,}])html\b(?!:has\(\.utp\))/m);
    expect(sinComentarios).not.toMatch(/(^|[\s,}])body\b(?!:has\(> \.utp\))/m);
  });

  it("only the dashboard layout and the three shell galleries load it, and they put the class on the shell", () => {
    const importa = /^\s*import\s+["'][^"']*\/untwice-panel\.css["']/m;
    const quien = [...fuentes("app"), ...fuentes("lib"), ...fuentes("i18n"), ...fuentes("vendor")].filter((f) => importa.test(lee(f)));
    const galerias = ["captura-cuenta", "captura-estados", "captura-panel"].map((g) => `app/[locale]/${g}/page.tsx`);
    const esperado = ["app/[locale]/dashboard/layout.tsx", ...galerias];
    expect(quien.sort()).toEqual([...esperado].sort());
    for (const f of esperado) {
      expect(lee(f), f).toContain('<div className="app utp"');
      expect(lee(f), f).not.toMatch(/<div className="app"[ >]/);
    }
    // The galleries only exist in development: no public route can receive the skin.
    for (const f of galerias) expect(lee(f), f).toMatch(/if \(!capturaDisponible\(\)\) notFound\(\);/);
  });

  it("the public skin still gives the dashboard no wrapper: the two skins never nest", () => {
    expect(lee("app/components/PielPublica.tsx")).toContain("if (!esPaginaPublica(pathname)) return <>{children}</>;");
    expect(sinComentarios).not.toMatch(/(^|[\s,}>])\.ut\b(?!-)/m);
  });
});

describe("the dashboard's UnTwice skin · it paints, it does not rebuild", () => {
  it("the rail keeps its 288 px: no rule of the skin sizes or moves the shell's columns", () => {
    expect(lee("app/globals.css")).toMatch(/grid-template-columns: 288px minmax\(0, 1fr\)/);
    expect(sinComentarios).not.toMatch(/grid-template|flex-basis|(?:^|[;{\s])(?:min-|max-)?width\s*:\s*288/);
    // Nothing of the shell is given a size, a margin or a place in the flow.
    for (const m of sinComentarios.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const [, sel, cuerpo] = m as unknown as [string, string, string];
      if (!/\.app-(?:sidebar|topbar|body|main|inner|nav)\b(?![-\w])[^,{]*$/.test(sel.trim())) continue;
      expect(cuerpo, sel.trim()).not.toMatch(/(?:^|[;\s])(?:display|position|width|height|min-width|max-width|margin|padding|inset|top|left|right|bottom|grid|flex|order|float)[\w-]*\s*:/);
    }
  });

  it("it hides nothing: the only `display: none` are its own backdrop, off desktop and in print, and the words of the lockup on a narrow phone", () => {
    const ocultas = [...sinComentarios.matchAll(/([^{}]+)\{[^{}]*display:\s*none[^{}]*\}/g)].map((m) => m[1]!.trim().replace(/\s+/g, " "));
    expect(ocultas.sort()).toEqual([".app-brand .ut-logo-palabras", ".utp-escena", ".utp-escena"]);
    expect(sinComentarios).not.toMatch(/visibility\s*:\s*hidden|font-size\s*:\s*0\b|text-indent\s*:\s*-/);
  });

  it("it does not rely on sheet order: a rule that repaints a piece of the dashboard starts at `.app.utp`", () => {
    // Next emits the dashboard's sheets in an order of its own (see the
    // layout). Tokens are order-proof; a repaint must outrank what it repaints.
    const repintan = selectores().filter((s) => /\s/.test(s.replace(/^\[dir="rtl"\] /, "")) && !/^(?:\[dir="rtl"\] )?(?:\.utp-escena|\.app-brand \.ut-logo|\.utp :where\(|\.utp \*::selection|body:has\(> \.utp\)$|html:has\(\.utp\)$)/.test(s));
    expect(repintan.length).toBeGreaterThan(40);
    for (const s of repintan) expect(s.replace(/^\[dir="rtl"\] /, "").startsWith(".app.utp "), s).toBe(true);
  });

  it("the mint button keeps a dark label, and the marker and the plan pill keep readable inks", () => {
    expect(sinComentarios).toMatch(/\.app\.utp \.btn-primary \{[^}]*color: #07111F;/);
    expect(sinComentarios).toContain("--pildora-bg:   #C9F7E1;");
    expect(sinComentarios).toContain("--pildora-ink:  #0A5C3C;");
  });
});

describe("the dashboard's UnTwice skin · the bar", () => {
  const barra = lee("app/components/app/AppTopbar.tsx");

  it("the bar shows the UnTwice lockup, and the link keeps an accessible name in every language", () => {
    expect(barra).toContain('<Link href="/dashboard" className="brand app-brand" aria-label={a("brandAria")}>');
    expect(barra).toContain('<UnTwiceLogo id="panel" />');
    // The lockup itself is hidden from assistive technology: the name is read once.
    expect(lee("app/components/UnTwiceLogo.tsx")).toMatch(/<span className=\{\[\s*"ut-logo"[^>]*aria-hidden="true">/);
    for (const f of readdirSync(WEB + "messages").filter((n) => n.endsWith(".json"))) {
      const nombre = JSON.parse(lee(`messages/${f}`)).app.topbar.brandAria as string;
      expect(nombre, f).toMatch(/^UnTwice by BiVelio — \S/);
    }
  });

  it("its gradient id is not one another lockup of the site uses", () => {
    const ids = ["app/components/NavBar.tsx", "app/components/Footer.tsx", "app/[locale]/page.tsx", "app/components/acceso/AccesoShell.tsx", "app/components/app/AppTopbar.tsx"].flatMap((f) => [...lee(f).matchAll(/<UnTwiceLogo id="([^"]+)"/g)].map((m) => m[1]));
    expect(ids).toContain("panel");
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("the dashboard's UnTwice skin · the art", () => {
  it("nothing proprietary is copied here: the only image references point at untwice.com, which the CSP allows as an image source", () => {
    const urls = [...sinComentarios.matchAll(/url\(([^)]+)\)/g)].map((m) => m[1]!.replace(/["']/g, ""));
    expect(urls).toEqual(["https://untwice.com/media/sprites/pose/gato-reposo.webp"]);
    expect(lee("next.config.mjs")).toMatch(/`img-src [^`]*\$\{untwiceImg\.join\(" "\)\}`/);
  });

  it("the castle plate is the late, transparent-first one of level 2a, inside a box that does not exist below 761 px", () => {
    const layout = lee("app/[locale]/dashboard/layout.tsx");
    expect(layout).toMatch(/<div className="utp-escena" aria-hidden>\s*<EscenaDelCastillo lado \/>\s*<\/div>/);
    // The layout names no image: the plate's own component inserts it after `load`.
    expect(layout).not.toMatch(/<img|<picture|<source|preload/);
    expect(sinComentarios).toMatch(/(?:^|\n)\.utp-escena \{ display: none; \}\n@media \(min-width: 761px\) \{\n  \.utp-escena \{ display: block;/);
    // The fading box keeps a layer of its own: without it Chrome first painted
    // the image at the reveal and took it as the largest contentful paint
    // (measured on the dashboard, 09-12-2026).
    expect(sinComentarios).toContain(".utp-escena .ut-escena { height: 100%; will-change: opacity; }");
    // The skin never speeds the reveal up nor shows the plate at once.
    expect(sinComentarios).not.toMatch(/\.ut-escena[^{]*\{[^}]*(?:transition|opacity: 1)/);
    expect(sinComentarios).not.toContain("data-pintada");
  });

  it("the small character is painted on desktop only, and only in a box wide enough to leave its corner free", () => {
    const i = sinComentarios.indexOf("gato-reposo.webp");
    const antes = sinComentarios.slice(0, i);
    const media = antes.lastIndexOf("@media (min-width: 761px) {");
    const contenedor = antes.lastIndexOf("@container (min-width: 480px) {");
    expect(media).toBeGreaterThan(-1);
    expect(contenedor).toBeGreaterThan(media);
    // Neither block has been closed before the reference: it sits inside both.
    const abre = (t: string) => (t.match(/\{/g) ?? []).length - (t.match(/\}/g) ?? []).length;
    expect(abre(antes.slice(media))).toBe(3);
    expect(antes.slice(contenedor)).toMatch(/::after \{\s*content: ""; position: absolute;[^}]*pointer-events: none;[^}]*$/);
  });
});
