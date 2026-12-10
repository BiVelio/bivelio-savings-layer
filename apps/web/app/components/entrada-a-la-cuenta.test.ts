import { readFileSync } from "node:fs";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * M1 · «ENTRAR» / «PANEL» DE LA CABECERA, Y LA DESCARGA DEL SKILL, CON LA FASE 3A.
 *
 * La cabecera de savings.bivelio.com solo ve las cookies de savings. Con la 3A
 * la sesión vive en app.untwice.com: quien ya había entrado allí veía «Entrar»,
 * caía en el formulario y tecleaba la contraseña otra vez. Ahora, en savings y
 * su copia, el botón va a la portada de app.untwice.com en el idioma de la
 * página, que elige panel o acceso con la sesión de allí. Lo mismo la descarga
 * del skill (/api/skill/descargar pide sesión): directo a app.untwice.com,
 * con el idioma de la página para que, sin sesión allí, el acceso salga en él.
 * Con la 3A apagada, nada cambia: el enlace de siempre.
 *
 * El menú móvil lleva el mismo botón (BotonDeEntrada): se pinta ABIERTO
 * (`useState` del menú empieza en `true` solo en esta prueba) para que volver
 * al `Link` de antes en el móvil no pase en verde.
 */

let host: string | null = null;
let idioma = "es";
let ruta = "/pricing";
let conSesion = false;

vi.mock("@/lib/hosts/useHost", () => ({ useHost: () => host }));
vi.mock("next-intl", () => ({
  useLocale: () => idioma,
  useTranslations: () => (clave: string) => ({ signIn: "Entrar", dashboard: "Panel" })[clave] ?? clave,
}));
vi.mock("@/i18n/navigation", () => ({
  usePathname: () => ruta,
  Link: ({ href, className, children }: { href: string; className?: string; children?: ReactNode }) =>
    createElement("a", { href: `/${idioma}${href}`, className, "data-next-intl": "" }, children),
}));
vi.mock("./useHaySesion", () => ({ useHaySesion: () => conSesion }));
// El menú móvil solo pinta su panel abierto, y sin DOM no se puede pulsar: con
// `menuAbierto`, el primer `useState(false)` de MobileMenu (el de `open`)
// empieza en `true`. Nada más de este fichero usa `useState`.
let menuAbierto = false;
vi.mock("react", async (original) => {
  const r = await original<typeof import("react")>();
  return {
    ...r,
    useState: ((inicial: unknown) => (menuAbierto && inicial === false ? [true, () => {}] : r.useState(inicial))) as typeof r.useState,
  };
});

const { MobileMenu, NavCta } = await import("./NavLinks");
const { EnlaceConSesion } = await import("./EnlaceConSesion");

const cta = () => renderToStaticMarkup(createElement(NavCta));
const skill = () => renderToStaticMarkup(createElement(EnlaceConSesion, { ruta: "/api/skill/descargar", className: "btn ghost", children: "Descargar" }));
const hrefDe = (html: string) => /href="([^"]+)"/.exec(html)?.[1];
/** El botón «Entrar»/«Panel» del menú móvil abierto (el último enlace del panel). */
const ctaMovil = () => {
  menuAbierto = true;
  try {
    const html = renderToStaticMarkup(createElement(MobileMenu));
    const boton = /<a [^>]*class="btn btn-primary nav-mobile-cta"[^>]*>[\s\S]*?<\/a>/.exec(html)?.[0] ?? "";
    return boton;
  } finally {
    menuAbierto = false;
  }
};

beforeEach(() => {
  host = null;
  idioma = "es";
  ruta = "/pricing";
  conSesion = false;
  menuAbierto = false;
  vi.stubEnv("BVSALA_CUENTAS_EN_APP_UNTWICE", "");
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("M1 · el botón de la cabecera", () => {
  it("3A apagada: el enlace de siempre, en cualquier host (Entrar → /login, Panel → /dashboard)", () => {
    for (const h of [null, "savings.bivelio.com", "bivelio-savings-web.vercel.app", "app.untwice.com", "localhost"]) {
      host = h;
      conSesion = false;
      expect(cta(), String(h)).toContain('href="/es/login"');
      expect(cta(), String(h)).toContain("data-next-intl");
      conSesion = true;
      expect(cta(), String(h)).toContain('href="/es/dashboard"');
    }
  });

  it("3A encendida, en savings y su copia: a la portada de app.untwice.com en el idioma de la página, con o sin sesión en savings", () => {
    vi.stubEnv("BVSALA_CUENTAS_EN_APP_UNTWICE", "1");
    for (const h of ["savings.bivelio.com", "bivelio-savings-web.vercel.app"]) {
      host = h;
      for (const [loc, sesion] of [["es", false], ["ca", true], ["fr", false]] as const) {
        idioma = loc;
        conSesion = sesion;
        const html = cta();
        expect(hrefDe(html), `${h} ${loc}`).toBe(`https://app.untwice.com/${loc}`);
        expect(html).not.toContain("data-next-intl");
        expect(html).toContain(sesion ? "Panel" : "Entrar");
        expect(html).toContain('class="btn btn-primary nav-cta"');
      }
    }
  });

  it("3A encendida, en app.untwice.com, en otro host o antes de saber el host: el enlace de siempre", () => {
    vi.stubEnv("BVSALA_CUENTAS_EN_APP_UNTWICE", "1");
    for (const h of [null, "app.untwice.com", "localhost"]) {
      host = h;
      expect(hrefDe(cta()), String(h)).toBe("/es/login");
    }
  });

  it("en las propias pantallas de acceso no hay botón", () => {
    vi.stubEnv("BVSALA_CUENTAS_EN_APP_UNTWICE", "1");
    host = "savings.bivelio.com";
    for (const r of ["/login", "/signup"]) {
      ruta = r;
      expect(cta(), r).toBe("");
      expect(ctaMovil(), r).toBe("");
    }
  });
});

describe("M1 · el botón del menú móvil, el mismo que el de la cabecera", () => {
  it("3A apagada: el Link de siempre (Entrar → /login, Panel → /dashboard), en una página pública y en una que no lo es", () => {
    for (const r of ["/pricing", "/"]) {
      ruta = r;
      for (const h of [null, "savings.bivelio.com", "app.untwice.com"]) {
        host = h;
        conSesion = false;
        expect(hrefDe(ctaMovil()), `${r} ${h}`).toBe("/es/login");
        expect(ctaMovil()).toContain("data-next-intl");
        conSesion = true;
        expect(hrefDe(ctaMovil()), `${r} ${h}`).toBe("/es/dashboard");
      }
    }
  });

  it("3A encendida, en savings y su copia: a la portada de app.untwice.com en el idioma de la página, sin el Link de Next", () => {
    vi.stubEnv("BVSALA_CUENTAS_EN_APP_UNTWICE", "1");
    for (const h of ["savings.bivelio.com", "bivelio-savings-web.vercel.app"]) {
      host = h;
      for (const [loc, sesion] of [["es", false], ["ca", true]] as const) {
        idioma = loc;
        conSesion = sesion;
        const boton = ctaMovil();
        expect(hrefDe(boton), `${h} ${loc}`).toBe(`https://app.untwice.com/${loc}`);
        expect(boton).not.toContain("data-next-intl");
        expect(boton).toContain(sesion ? "Panel" : "Entrar");
      }
    }
  });
});

describe("M1 · la descarga del skill (pide sesión)", () => {
  it("3A apagada: la ruta de siempre en todos los hosts", () => {
    for (const h of [null, "savings.bivelio.com", "app.untwice.com"]) {
      host = h;
      expect(skill(), String(h)).toBe('<a class="btn ghost" href="/api/skill/descargar">Descargar</a>');
    }
  });

  it("3A encendida: desde savings y su copia, directo a app.untwice.com, donde vive la sesión, con el idioma de la página; en los demás, la ruta de siempre", () => {
    vi.stubEnv("BVSALA_CUENTAS_EN_APP_UNTWICE", "1");
    for (const h of ["savings.bivelio.com", "bivelio-savings-web.vercel.app"]) {
      host = h;
      for (const loc of ["es", "ca", "fr"]) {
        idioma = loc;
        expect(skill(), `${h} ${loc}`).toBe(`<a class="btn ghost" href="https://app.untwice.com/api/skill/descargar?idioma=${loc}">Descargar</a>`);
      }
      // Un idioma que no es de la lista no viaja (no debería pasar: la página siempre tiene uno).
      idioma = "ja";
      expect(skill(), h).toBe('<a class="btn ghost" href="https://app.untwice.com/api/skill/descargar">Descargar</a>');
      idioma = "es";
    }
    for (const h of [null, "app.untwice.com", "localhost"]) {
      host = h;
      expect(skill(), String(h)).toBe('<a class="btn ghost" href="/api/skill/descargar">Descargar</a>');
    }
  });
});

describe("M1 · la página que pinta la descarga del skill usa EnlaceConSesion", () => {
  it("how-it-works: el botón de claude.ai pasa por EnlaceConSesion, no por un <a> a la ruta de este host", () => {
    const fuente = readFileSync(new URL("../[locale]/how-it-works/page.tsx", import.meta.url), "utf8");
    expect(fuente).toMatch(/<EnlaceConSesion\s[^>]*ruta="\/api\/skill\/descargar"/);
    expect(fuente).not.toMatch(/href=["{`]+\/api\/skill\/descargar/);
  });
});
