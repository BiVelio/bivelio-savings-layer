import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  ANCHO_MINIMO_DE_LA_ESCENA,
  ESCENA_DEL_CASTILLO,
  PERSONAJES_DE_UNTWICE,
  PLANCHA_DE_ACCESO,
  esPaginaPublica,
  esPantallaDeAcceso,
  tieneEscena,
  urlDeUntwice,
} from "./piel";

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

  it("untwice.com is linked in the four languages it publishes (en, es, ca, fr); every other locale lands on English", () => {
    for (const l of ["en", "es", "ca", "fr"]) expect(urlDeUntwice(l)).toBe(`https://untwice.com/${l}/`);
    for (const l of ["de", "id", "it", "nl", "pl", "pt", "tr", "vi"]) expect(urlDeUntwice(l)).toBe("https://untwice.com/en/");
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

  it("on the access screens the wrapper is the page's column, and the access frame lays itself out inside it", () => {
    // Level 2a wrote the «sign in never scrolls» layout against
    // `body:has(> main.auth-wrap.acc)` and repeated it on the wrapper. Since
    // «castillo» (10-12-2026) the frame has its own header and lays out its
    // card and scene inside the wrapper's column (acceso.css): the wrapper
    // only has to be that column, as tall as the window.
    expect(leer("./PielPublica.tsx")).toContain('if (esPantallaDeAcceso(pathname)) return <div className="ut ut--columna">{children}</div>;');
    expect(css).toMatch(/\n\.ut \{[^}]*min-height: 100vh; min-height: 100dvh;/);
    expect(css).toContain(".ut--columna { display: flex; flex-direction: column; }");
    expect(css).toContain(".ut--columna > :not(main) { flex: none; }");
    // The old frame's rules are gone from the global sheet.
    expect(leer("../globals.css")).not.toMatch(/auth-wrap|\.acc-panel/);
    // No public header, no announcement band, on the access screens: their own header has the brand and the language.
    const puerta = leer("./SiteNavGate.tsx");
    expect(puerta).toContain("if (esPantallaDeAcceso(pathname)) return null;");
    const cabecera = leer("./acceso/CabeceraDeAcceso.tsx").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(cabecera).toContain('<a className="acc-marca" href={urlDeUntwice(locale)} aria-label={t("portada")}>');
    expect(cabecera).toContain("<IdiomasDeAcceso");
    expect(cabecera).not.toMatch(/NavBar|announce|AnnouncementBar/);
  });

  it("the access sheet paints only the access frame, and its art comes as images, never from the sheet", () => {
    const acceso = leer("./acceso/acceso.css");
    expect(acceso).not.toMatch(/url\(/);
    expect(acceso.replace(/\/\*[\s\S]*?\*\//g, "")).not.toMatch(/:root\b|(^|[\s,}])(html|body)\b/m);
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
    expect(leer("./acceso/acceso.css")).not.toMatch(/url\(/);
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

describe("UnTwice family skin · every 404 wears it (12-12-2026)", () => {
  it("one footer, the family's, in both variants of the 404: the Savings footer is gone", () => {
    const noEncontrada = leer("../[locale]/not-found.tsx");
    expect(noEncontrada.match(/<Footer \/>/g)).toHaveLength(1);
    expect(noEncontrada).not.toMatch(/marca="savings"|<Footer marca/);
    const pie = leer("./Footer.tsx");
    expect(pie).not.toMatch(/Savings by BiVelio|SavingsLogo|footer\.entity|MarcaDelPie|marca="savings"|marca ===/);
    // Only the giant «UnTwice.»: the giant «BiVelio» of the account footer is gone.
    expect(pie).not.toMatch(/<span className="ftr-wordmark"[^>]*>\s*BiVelio\s*</);
  });

  it("the 404 under /dashboard puts the wrapper the layout does not put there, and never a second one", () => {
    const noEncontrada = leer("../[locale]/not-found.tsx");
    expect(noEncontrada).toMatch(/<PielDeLa404>\s*<div className="lp nf-page">/);
    const piel404 = leer("./PielDeLa404.tsx");
    expect(piel404).toMatch(/^"use client";/);
    expect(piel404).toContain("if (esPaginaPublica(pathname) || esPantallaDeAcceso(pathname)) return <>{children}</>;");
    expect(piel404).toContain('return <div className="ut">{children}</div>;');
  });

  it("an unknown URL under /login, /signup, /reset-password or /invitacion is a public page (the 404): it no longer keeps the account look", () => {
    for (const ruta of ["/login/anything", "/signup/other", "/signup/success/more", "/reset-password/x", "/invitacion", "/invitacion/abc/def"]) {
      expect(esPaginaPublica(ruta), ruta).toBe(true);
    }
    // The dashboard and the dev galleries stay on the account side, whole.
    for (const ruta of ["/dashboard/no-such-page", "/captura-panel/x"]) expect(esPaginaPublica(ruta), ruta).toBe(false);
  });
});

describe("UnTwice family skin · the art of the access screens («castillo», 10-12-2026)", () => {
  const escena = leer("./acceso/EscenaDeAcceso.tsx");
  const personaje = leer("./acceso/PersonajeDeAcceso.tsx");
  const marco = leer("./acceso/AccesoShell.tsx");

  it("the whole plate and the four characters are referenced from untwice.com, never copied here", () => {
    expect(PLANCHA_DE_ACCESO.src).toBe("https://untwice.com/media/plancha-dia-1280.webp");
    expect(PLANCHA_DE_ACCESO.srcSet).toBe(
      "https://untwice.com/media/plancha-dia-1280.webp 1280w, https://untwice.com/media/plancha-dia-1920.webp 1920w, https://untwice.com/media/plancha-dia-2560.webp 2560w",
    );
    // 16:9, the natural size of the published files.
    expect(PLANCHA_DE_ACCESO.ancho / PLANCHA_DE_ACCESO.alto).toBeCloseTo(16 / 9, 5);
    expect(Object.keys(PERSONAJES_DE_UNTWICE).sort()).toEqual(["conejo", "erizo", "gato", "guardian"]);
    for (const [nombre, p] of Object.entries(PERSONAJES_DE_UNTWICE)) {
      expect(p.src, nombre).toBe(`https://untwice.com/media/sprites/pose/${nombre}-reposo.webp`);
      expect(p.alto, nombre).toBe(240);
    }
    // Nothing of untwice.com's art in this repository's public folder.
    expect(() => leer("../../public/brand/untwice/plancha-dia-1280.webp")).toThrow();
  });

  it("every piece of it is a lazy, decorative <img> with its size: never preloaded, never a background", () => {
    for (const fuente of [escena, personaje]) {
      expect(fuente).toContain('loading="lazy"');
      expect(fuente).toContain('decoding="async"');
      expect(fuente).toContain('alt=""');
      expect(fuente).not.toMatch(/preload|fetchPriority="high"|loading="eager"/);
    }
    expect(escena).toContain("width={PLANCHA_DE_ACCESO.ancho}");
    expect(escena).toContain("height={PLANCHA_DE_ACCESO.alto}");
    expect(personaje).toContain("width={p.ancho} height={p.alto}");
    expect(marco).not.toMatch(/preload|dia-1600/);
  });
});
