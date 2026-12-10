import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * EL `Link` DE LA APP SEGÚN EL HOST (i18n/Enlace.tsx). En savings.bivelio.com —
 * y mientras el servidor pinta, que no sabe el host— es el de next-intl con
 * las mismas props. Solo en app.untwice.com cambian los enlaces a la portada
 * (salen a untwice.com) y los de páginas públicas (un `<a>` normal, sin Next).
 */

let host: string | null = null;
let idioma = "es";
const pintados: Record<string, unknown>[] = [];

vi.mock("@/lib/hosts/useHost", () => ({ useHost: () => host }));
vi.mock("next-intl", () => ({ useLocale: () => idioma }));
// El de next-intl, de mentira: deja ver con qué props se le llama.
vi.mock("./base", () => ({
  getPathname: ({ href, locale }: { href: string | { pathname: string }; locale: string }) => `/${locale}${typeof href === "string" ? href : href.pathname}`,
  Link: (props: { href: string; children?: ReactNode; className?: string }) => {
    pintados.push(props);
    return createElement("a", { href: `/${idioma}${props.href === "/" ? "" : props.href}`, className: props.className, "data-next-intl": "" }, props.children);
  },
}));

const { Link } = await import("./Enlace");

const pintar = (props: Record<string, unknown>) => renderToStaticMarkup(createElement(Link as never, props as never, "Inicio"));

beforeEach(() => {
  host = null;
  idioma = "es";
  pintados.length = 0;
});

const ENLACES = [
  { href: "/", className: "acc-volver" },
  { href: "/#offers", className: "nav-link", "aria-current": "page" },
  { href: "/pricing#oferta" },
  { href: "/login", prefetch: true },
  { href: "/dashboard", className: "brand app-brand" },
];

describe("fuera de app.untwice.com el Link es el de next-intl, con las mismas props", () => {
  it("en el servidor (host desconocido), en savings.bivelio.com, en su copia de Vercel y en localhost", () => {
    for (const h of [null, "savings.bivelio.com", "bivelio-savings-web.vercel.app", "localhost", "untwice.com", "app.untwice.com.evil.com"]) {
      host = h;
      for (const props of ENLACES) {
        pintados.length = 0;
        const html = pintar(props);
        expect(pintados, String(h)).toHaveLength(1);
        expect(pintados[0], String(h)).toEqual({ ...props, children: "Inicio" });
        expect(html, String(h)).toContain("data-next-intl");
      }
    }
  });
});

describe("en app.untwice.com", () => {
  beforeEach(() => {
    host = "app.untwice.com";
  });

  it("un enlace a la portada es un <a> normal a untwice.com/{L}/, con su clase y su ancla, y sin pasar por el Link de Next", () => {
    expect(pintar({ href: "/", className: "acc-volver", prefetch: true })).toBe('<a class="acc-volver" href="https://untwice.com/es/">Inicio</a>');
    expect(pintar({ href: "/#offers", className: "nav-link", "aria-current": "page" })).toBe(
      '<a class="nav-link" aria-current="page" href="https://untwice.com/es/#offers">Inicio</a>',
    );
    expect(pintar({ href: { pathname: "/" } })).toBe('<a href="https://untwice.com/es/">Inicio</a>');
    expect(pintados).toHaveLength(0);
  });

  it("el idioma es el de la página o el que pida el enlace; los que el sitio público aún no tiene van a /en/", () => {
    for (const [activo, esperado] of [["es", "es"], ["en", "en"], ["ca", "en"], ["fr", "en"], ["ja", "en"]]) {
      idioma = activo!;
      expect(pintar({ href: "/" }), activo).toBe(`<a href="https://untwice.com/${esperado}/">Inicio</a>`);
    }
    idioma = "ca";
    expect(pintar({ href: "/", locale: "es" })).toBe('<a href="https://untwice.com/es/">Inicio</a>');
  });

  it("un enlace a una página pública es un <a> normal a la MISMA ruta (la lleva el 307), sin el Link de Next: ni precarga ni fetch al pulsar", () => {
    for (const href of ["/pricing", "/pricing#oferta", "/how-it-works", "/benchmarks", "/privacy", "/guides/una-guia"]) {
      expect(pintar({ href, className: "x", prefetch: true }), href).toBe(`<a class="x" href="/es${href}">Inicio</a>`);
    }
    idioma = "ca";
    expect(pintar({ href: "/pricing" })).toBe('<a href="/ca/pricing">Inicio</a>');
    expect(pintar({ href: "/pricing", locale: "fr" })).toBe('<a href="/fr/pricing">Inicio</a>');
    expect(pintados).toHaveLength(0);
  });

  it("los enlaces de cuenta (acceso, alta, panel) no se tocan", () => {
    for (const props of [{ href: "/login" }, { href: "/signup", prefetch: true }, { href: "/dashboard/account" }, { href: "/reset-password" }]) {
      pintados.length = 0;
      pintar(props);
      expect(pintados, props.href).toEqual([{ ...props, children: "Inicio" }]);
    }
  });
});
