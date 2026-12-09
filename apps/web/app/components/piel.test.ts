import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { ANCHO_MINIMO_DE_LA_ESCENA, ESCENA_DEL_CASTILLO, esPaginaPublica, esPantallaDeAcceso, tieneEscena, urlDeUntwice } from "./piel";

/**
 * WHO WEARS THE UNTWICE FAMILY LOOK, AND WHO DOES NOT.
 *
 * Level 1: the public pages. Level 2a: the five access screens (sign in, sign
 * up and its confirmation, password reset, invitation) and the castle plate
 * behind the top of four public pages. The DASHBOARD wears the family since
 * level 3, but never through this wrapper: its skin hangs from its own class
 * (dashboard/untwice-panel.test.ts). This is the gate that keeps the public
 * skin from leaking, and the one that keeps the art from ever weighing on the
 * first paint.
 */
const leer = (ruta: string) => readFileSync(new URL(ruta, import.meta.url), "utf8");

describe("UnTwice family skin · which routes wear it", () => {
  it("public pages wear it", () => {
    for (const ruta of ["/", "/how-it-works", "/pricing", "/benchmarks", "/guides", "/guides/claude-code-cost-per-request", "/paper", "/migrate-to-0.5", "/privacy", "/kit", "/this-page-does-not-exist"]) {
      expect(esPaginaPublica(ruta), ruta).toBe(true);
    }
  });

  it("account screens and the dashboard do not", () => {
    for (const ruta of ["/login", "/signup", "/signup/success", "/reset-password", "/invitacion/abc", "/dashboard", "/dashboard/account", "/dashboard/install", "/dashboard/no-such-page", "/captura-panel", "/captura-cuenta", "/captura-estados"]) {
      expect(esPaginaPublica(ruta), ruta).toBe(false);
    }
  });

  it("the five access screens wear it since level 2a, by exact route; the dashboard and a 404 under an account prefix do not", () => {
    for (const ruta of ["/login", "/signup", "/signup/success", "/reset-password", "/invitacion/abc"]) expect(esPantallaDeAcceso(ruta), ruta).toBe(true);
    for (const ruta of ["/", "/pricing", "/dashboard", "/dashboard/account", "/dashboard/install", "/login/anything", "/signup/other", "/signup/success/more", "/reset-password/x", "/invitacion", "/invitacion/abc/def", "/captura-panel", "/captura-cuenta", "/captura-estados", "/login-help"]) {
      expect(esPantallaDeAcceso(ruta), ruta).toBe(false);
    }
  });

  it("a prefix is a path segment, not a string prefix", () => {
    expect(esPaginaPublica("/login-help")).toBe(true);
    expect(esPaginaPublica("/dashboards")).toBe(true);
  });

  it("untwice.com is linked in English or Spanish only", () => {
    expect(urlDeUntwice("es")).toBe("https://untwice.com/es/");
    for (const l of ["en", "ca", "de", "fr", "id", "it", "nl", "pl", "pt", "tr", "vi"]) expect(urlDeUntwice(l)).toBe("https://untwice.com/en/");
  });
});

describe("UnTwice family skin · it cannot leak", () => {
  const css = leer("../untwice.css");

  it("the dashboard gets no wrapper at all", () => {
    const envoltorio = leer("./PielPublica.tsx");
    expect(envoltorio).toContain("if (!esPaginaPublica(pathname)) return <>{children}</>;");
    // The access branch is decided first and by exact route: nothing under /dashboard can reach it.
    expect(envoltorio.indexOf("if (esPantallaDeAcceso(pathname))")).toBeLessThan(envoltorio.indexOf("if (!esPaginaPublica(pathname))"));
  });

  it("on the access screens the wrapper is the page's column, with the same three rules <body> had", () => {
    // globals.css writes the «sign in never scrolls» layout against
    // `body:has(> main.auth-wrap.acc)`. A wrapper between the two stops that
    // matching (a `display: contents` one broke the sign-in screen in level
    // 1), so the wrapper repeats the rules one level down.
    const global = leer("../globals.css");
    expect(global).toContain("body:has(> main.auth-wrap.acc) { display: flex; flex-direction: column; min-height: 100vh; min-height: 100dvh; }");
    expect(global).toContain("body:has(> main.auth-wrap.acc) > :not(main) { flex: none; }");
    expect(global).toMatch(/@media \(max-height: 500px\) and \(min-width: 560px\) \{\s*body:has\(> main\.auth-wrap\.acc\) > \.announce \{ display: none; \}/);
    expect(leer("./PielPublica.tsx")).toContain('if (esPantallaDeAcceso(pathname)) return <div className="ut ut--columna">{children}</div>;');
    expect(css).toMatch(/\n\.ut \{[^}]*min-height: 100vh; min-height: 100dvh;/);
    // …and the header keeps the height those screens were measured against.
    expect(css).toContain(".ut--columna { display: flex; flex-direction: column; --nav-h: 56px; }");
    expect(css).toContain(".ut--columna > :not(main) { flex: none; }");
    expect(css).toContain("@media (max-height: 500px) and (min-width: 560px) { .ut--columna > .announce { display: none; } }");
  });

  it("what is only of the access frame lives in the access sheet, and every rule of that block hangs from the wrapper", () => {
    const acceso = leer("./acceso/acceso.css");
    const ini = acceso.indexOf("/* ==== SLOT LA FAMILIA UNTWICE EN EL ACCESO");
    const fin = acceso.indexOf("/* ==== FIN SLOT LA FAMILIA UNTWICE EN EL ACCESO ==== */");
    expect(ini).toBeGreaterThan(0);
    expect(fin).toBeGreaterThan(ini);
    // Nothing of the family before the block: the rest of the sheet is as it was.
    expect(acceso.slice(0, ini)).not.toMatch(/\.ut\b/);
    const bloque = acceso.slice(ini, fin).replace(/\/\*[\s\S]*?\*\//g, "");
    const selectores = [...bloque.matchAll(/(?:^|\})\s*([^{}]+)\{/g)].flatMap((m) => m[1]!.split(",").map((x) => x.trim()));
    expect(selectores.length).toBeGreaterThan(5);
    for (const sel of selectores) expect(sel.startsWith(".ut "), sel).toBe(true);
    // Paint only: no rule of the block changes a box.
    expect(bloque).not.toMatch(/(?:^|[;{\s])(?:display|position|margin|padding|min-height|max-height|max-width|gap|grid|flex)[\w-]*\s*:(?! none; \})/);
  });

  it("every token override hangs from the public wrapper, never from :root", () => {
    expect(css).not.toMatch(/:root\b/);
    expect(css).not.toMatch(/(^|[\s,}])html\b(?!:has\(\.ut\))/m);
    expect(css).not.toMatch(/(^|[\s,}])body\b/m);
  });

  it("no rule targets the dashboard shell, nor an access piece by name", () => {
    // `.app*` is the dashboard shell, `.pfc-*` the panel pieces. `.acc*` are
    // the access pieces: their family rules live in the access sheet, which
    // only the access pages load, so the public pages do not pay for them.
    expect(css).not.toMatch(/\.(app|acc|pfc)[-\w]*[\s,{:.>]/);
  });

  it("no rule restyles the shared footer outside the wrapper", () => {
    // The 404 under /dashboard paints the shared footer without the wrapper.
    // A bare `.lp .ftr-…` rule reached it (container-type repainted the giant
    // word): every footer rule starts at `.ut`.
    const sueltas = css.split("\n").filter((linea) => /^\s*\.lp\b/.test(linea));
    expect(sueltas).toEqual([]);
    for (const linea of css.split("\n").filter((l) => /\.ftr-[\w-]+[^{]*\{/.test(l))) expect(linea.trimStart().startsWith(".ut ") || /^@media print \{ \.ut /.test(linea.trimStart()), linea).toBe(true);
  });

  it("the art is referenced from untwice.com, never copied here, and only as an image", () => {
    // UnTwice's art is proprietary (this repository is public, Apache-2.0).
    expect(css).not.toMatch(/url\(/);
    expect(leer("./acceso/acceso.css").slice(leer("./acceso/acceso.css").indexOf("SLOT LA FAMILIA UNTWICE"))).not.toMatch(/url\(/);
    expect(ESCENA_DEL_CASTILLO).toBe("https://untwice.com/media/plancha-dia-1280.webp");
    const config = leer("../../next.config.mjs");
    expect(config).toContain('const untwiceImg = ["https://untwice.com"];');
    // One mention in the CSP, in img-src (lib/csp.test.ts checks the built header).
    expect(config.match(/untwiceImg/g)).toHaveLength(2);
    expect(config).toMatch(/`img-src [^`]*\$\{untwiceImg\.join\(" "\)\}`/);
  });
});

describe("UnTwice family skin · the castle plate can never be the largest contentful paint", () => {
  const css = leer("../untwice.css");
  const escena = leer("./EscenaDelCastillo.tsx");
  const envoltorio = leer("./PielPublica.tsx");

  it("only the four landing-type pages have it", () => {
    for (const ruta of ["/", "/how-it-works", "/pricing", "/benchmarks"]) expect(tieneEscena(ruta), ruta).toBe(true);
    for (const ruta of ["/guides", "/paper", "/privacy", "/migrate-to-0.5", "/login", "/signup", "/dashboard", "/pricing/x"]) expect(tieneEscena(ruta), ruta).toBe(false);
    expect(envoltorio).toContain('{tieneEscena(pathname) ? <EscenaDelCastillo lado={pathname !== "/"} /> : null}');
  });

  it("the HTML carries no image: the wrapper has none, and the plate renders its picture only after the window's load event", () => {
    // In level 1 a plain <img> in the HTML became the LCP on a throttled
    // phone (1.7 s -> 4.6 s on the landing).
    expect(envoltorio).not.toMatch(/<img|<picture|<video|<source/);
    expect(escena).toContain("const [cargada, setCargada] = useState(false);");
    expect(escena).toContain('window.addEventListener("load", alCargar, { once: true });');
    expect(escena).toMatch(/\{cargada \? \(\s*<picture>/);
    // No preload, no priority hint that would pull it forward.
    expect(escena).not.toMatch(/preload|fetchPriority="high"|loading="eager"/);
    expect(escena).toContain('fetchPriority="low"');
    for (const f of ["../[locale]/layout.tsx", "./PielPublica.tsx", "./piel.ts"]) expect(leer(f), f).not.toMatch(/preload\([^)]*untwice|rel="preload"[^>]*untwice/);
  });

  it("below 761 px nothing is requested: the picture picks an inline empty source, and the sheet does not paint the box", () => {
    expect(ANCHO_MINIMO_DE_LA_ESCENA).toBe(761);
    // The exact negation of the sheet's `(min-width: 761px)`: no gap at a
    // fractional width (760.5 px with browser zoom) where the plate would be
    // downloaded for a box that is not painted.
    expect(escena).toContain("<source media={`not all and (min-width: ${ANCHO_MINIMO_DE_LA_ESCENA}px)`} srcSet={NADA} />");
    expect(escena).not.toMatch(/max-width/);
    expect(escena).toMatch(/const NADA = "data:image\/gif;base64,/);
    // The empty source comes BEFORE the image: <picture> takes the first that matches.
    expect(escena.indexOf("<source media=")).toBeLessThan(escena.indexOf("<img src={ESCENA_DEL_CASTILLO}"));
    expect(css).toContain("\n.ut-escena { display: none; }\n@media (min-width: 761px) {");
    // Every other rule of the plate is inside that media query (or print / reduced motion).
    const fuera = css.split("\n").filter((l) => /^\.ut-escena|^\[dir="rtl"\] \.ut-escena/.test(l));
    expect(fuera).toEqual([".ut-escena { display: none; }"]);
  });

  // What these two tests pin down is the code's side: the image's first
  // frames are at opacity 0 in every mode. That Chrome then leaves it out of
  // the LCP candidates is the browser's behaviour, checked by measuring, not here.
  it("its first paint is transparent: revealed only after decode() and two animation frames, and only when the plate is what loaded", () => {
    expect(css).toMatch(/\.ut-escena \{ display: block;[^}]*opacity: 0; transition: opacity [^;]+; \}/);
    expect(css).toContain(".ut-escena[data-pintada] { opacity: 1; }");
    // Opacity is set nowhere else on the box, and the attribute only by the component.
    expect(css.match(/\.ut-escena(--lado)?(\[data-pintada\])? \{[^}]*opacity:/g)).toHaveLength(2);
    expect(escena).toContain("onLoad={(e) => alCargarLaImagen(e.currentTarget)}");
    // One way to reveal, and it is behind decode() + two frames.
    expect(escena.match(/setPintada\(true\)/g)).toHaveLength(1);
    expect(escena).toMatch(/img\.decode\(\)\.then\(\s*\(\) =>\s*requestAnimationFrame\(\(\) =>\s*requestAnimationFrame\(\(\) => \{\s*if \(vigente\(\)\) setPintada\(true\);/);
    // The empty 1x1 source of a narrow window fires `load` too: it never
    // reveals, and it hides again, so widening the window fades the plate in.
    expect(escena).toMatch(/if \(img\.currentSrc !== ESCENA_DEL_CASTILLO\) \{\s*setPintada\(false\);\s*return;\s*\}/);
    expect(escena.indexOf("img.currentSrc !== ESCENA_DEL_CASTILLO")).toBeLessThan(escena.indexOf("img.decode().then("));
    expect(escena).toContain("const vigente = () => turno.current === mio && img.currentSrc === ESCENA_DEL_CASTILLO;");
  });

  it("the reveal is always a fade, with reduced motion too: no rule takes the transition away", () => {
    // `transition: none` there revealed the plate in the frame of its first
    // paint, and it became the LCP on desktop (~330 ms -> ~950 ms).
    expect(css).toContain("@media (prefers-reduced-motion: reduce) { .ut-escena { transition-duration: .4s !important; } }");
    for (const linea of css.split("\n").filter((l) => l.includes(".ut-escena"))) expect(linea, linea).not.toMatch(/transition(-duration)?:\s*(none|0m?s)\b|animation/);
    // globals.css cuts every transition to .001 ms with reduced motion, with
    // `*` and `!important`: the plate's rule needs `!important` to win (a
    // class beats `*`), and untwice.css is imported after globals.css.
    expect(leer("../globals.css")).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*\*, \*::before, \*::after \{[^}]*transition-duration: \.001ms !important;/);
    // Decoration: hidden from assistive technology, empty alt.
    expect(escena).toContain('aria-hidden="true"');
    expect(escena).toContain('alt=""');
  });
});

describe("UnTwice family skin · the account footer", () => {
  it("the 404 under /dashboard keeps the Savings footer: the shared footer has both brands and the route picks", () => {
    // That 404 is painted by the shared not-found page, outside the wrapper.
    const noEncontrada = leer("../[locale]/not-found.tsx");
    expect(noEncontrada).toContain('<SegunRuta panel={<Footer marca="savings" />} publico={<Footer />} />');
    const pie = leer("./Footer.tsx");
    // The account footer, as it was before level 1.
    expect(pie).toContain('aria-label="Savings by BiVelio"');
    expect(pie).toContain('<SavingsLogo variant="full" height={52} loading="lazy" />');
    expect(pie).toContain('<p className="ftr-entity">{t("footer.entity")}</p>');
    expect(pie).toMatch(/<span className="ftr-wordmark" style=\{\{ filter: "url\(#ftr-glass\)" \}\}>\s*BiVelio\s*<\/span>/);
    // …and it does not send account screens to untwice.com.
    expect(pie).toContain('...(untwice ? [["untwice.com", urlDeUntwice(locale)]] : [])');
  });
});
