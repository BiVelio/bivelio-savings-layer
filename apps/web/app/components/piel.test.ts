import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { esPaginaPublica, urlDeUntwice } from "./piel";

/**
 * LEVEL 1 OF THE UNTWICE FAMILY LOOK IS FOR PUBLIC PAGES ONLY.
 *
 * The account screens (sign in, sign up, password reset, invitation,
 * dashboard) must keep their look until their own level is approved: their
 * tokens, header and buttons are shared with the paid dashboard and with the
 * billing buttons. This is the gate that keeps the skin from leaking.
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

  it("account screens get no wrapper at all: their layout hangs from <main> being a direct child of <body>", () => {
    // globals.css: `body:has(> main.auth-wrap.acc)`. A wrapper between the
    // two, even a boxless one, breaks the sign-in screen's full-height column.
    expect(leer("../globals.css")).toContain("body:has(> main.auth-wrap.acc)");
    expect(leer("./PielPublica.tsx")).toContain("if (!esPaginaPublica(pathname)) return <>{children}</>;");
  });

  it("every token override hangs from the public wrapper, never from :root", () => {
    expect(css).not.toMatch(/:root\b/);
    expect(css).not.toMatch(/(^|[\s,}])html\b(?!:has\(\.ut\))/m);
    expect(css).not.toMatch(/(^|[\s,}])body\b/m);
  });

  it("no rule targets the dashboard shell or the access screens", () => {
    // `.app*` is the dashboard shell, `.acc*` the access screens, `.pfc-*` the panel pieces.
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

  it("level 1 paints no art: no image in the sheet, none in the wrapper, none fetched from untwice.com", () => {
    // UnTwice's art is proprietary (this repository is public, Apache-2.0) and
    // the castle plate, when it was tried, became the LCP of the landing.
    expect(css).not.toMatch(/url\(/);
    const envoltorio = leer("./PielPublica.tsx");
    expect(envoltorio).not.toMatch(/<img|<picture|<video/);
    expect(leer("./piel.ts")).not.toMatch(/untwice\.com\/media/);
    // The CSP keeps the image hosts it had: untwice.com is only ever a link.
    expect(leer("../../next.config.mjs")).not.toMatch(/untwice/i);
  });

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
