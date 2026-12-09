import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { ESCENA_DEL_CASTILLO, esPaginaPublica, tieneEscena, urlDeUntwice } from "./piel";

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

  it("the castle plate opens only the four landing-type pages", () => {
    expect(["/", "/how-it-works", "/pricing", "/benchmarks"].every(tieneEscena)).toBe(true);
    expect(["/guides", "/paper", "/privacy", "/migrate-to-0.5", "/login", "/dashboard"].some(tieneEscena)).toBe(false);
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

  it("the castle art is referenced from untwice.com, never copied into this repository", () => {
    expect(ESCENA_DEL_CASTILLO.startsWith("https://untwice.com/media/")).toBe(true);
    expect(css).not.toMatch(/url\(/);
  });
});
