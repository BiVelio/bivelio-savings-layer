import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * EL `Link` DE LA APP SEGÚN EL HOST (i18n/Enlace.tsx). En savings.bivelio.com —
 * y mientras el servidor pinta, que no sabe el host— es el de next-intl con
 * las mismas props, salvo los enlaces de CUENTA con la fase 3A encendida (un
 * `<a>` normal; en savings, directo a app.untwice.com). En app.untwice.com
 * cambian los enlaces a la portada (salen a untwice.com) y los de páginas
 * públicas (un `<a>` normal, sin Next, en otra pestaña, con el aviso de la
 * pestaña nueva para el lector de pantalla).
 */

let host: string | null = null;
let idioma = "es";
const pintados: Record<string, unknown>[] = [];

vi.mock("@/lib/hosts/useHost", () => ({ useHost: () => host }));
vi.mock("next-intl", () => ({
  useLocale: () => idioma,
  useTranslations: (ns: string) => (clave: string) => (ns === "nav" && clave === "newTab" ? "(se abre en una pestaña nueva)" : `${ns}.${clave}`),
}));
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
  vi.stubEnv("BVSALA_CUENTAS_EN_APP_UNTWICE", "");
});
afterEach(() => {
  vi.unstubAllEnvs();
});

const HOSTS_QUE_NO_SON_APP = [null, "savings.bivelio.com", "bivelio-savings-web.vercel.app", "localhost", "untwice.com", "app.untwice.com.evil.com"];

const ENLACES = [
  { href: "/", className: "acc-volver" },
  { href: "/#offers", className: "nav-link", "aria-current": "page" },
  { href: "/pricing#oferta" },
  { href: "/login", prefetch: true },
  { href: "/dashboard", className: "brand app-brand" },
];

describe("fuera de app.untwice.com, con la 3A APAGADA, el Link es el de next-intl, con las mismas props (nada cambia)", () => {
  it("en el servidor (host desconocido), en savings.bivelio.com, en su copia de Vercel y en localhost", () => {
    for (const h of HOSTS_QUE_NO_SON_APP) {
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

describe("fuera de app.untwice.com, con la 3A ENCENDIDA (H6, AUTH-M2)", () => {
  beforeEach(() => {
    vi.stubEnv("BVSALA_CUENTAS_EN_APP_UNTWICE", "1");
  });

  const CUENTA = [
    { href: "/login", prefetch: true },
    { href: "/signup", className: "btn ghost btn-block" },
    { href: "/dashboard/account#plan", className: "x" },
    { href: { pathname: "/signup", query: { next: "/es/dashboard?plan=pro" } }, className: "btn" },
  ];
  const ESPERADO: Record<string, string> = {
    "/login": "/es/login",
    "/signup": "/es/signup",
    "/dashboard/account#plan": "/es/dashboard/account#plan",
    "[objeto]": "/es/signup?next=%2Fes%2Fdashboard%3Fplan%3Dpro",
  };
  const clave = (href: unknown) => (typeof href === "string" ? href : "[objeto]");
  const clase = (props: Record<string, unknown>) => (props.className ? ` class="${props.className as string}"` : "");

  it("en savings.bivelio.com y su copia, un enlace de cuenta es un <a> normal DIRECTO a app.untwice.com, sin el Link de Next", () => {
    for (const h of ["savings.bivelio.com", "bivelio-savings-web.vercel.app"]) {
      host = h;
      for (const props of CUENTA) {
        expect(pintar(props), h).toBe(`<a${clase(props)} href="https://app.untwice.com${ESPERADO[clave(props.href)]}">Inicio</a>`);
      }
      expect(pintados, h).toHaveLength(0);
    }
  });

  it("mientras el servidor pinta (host desconocido) o en otro host, un <a> normal a la ruta de este host: sin JavaScript, el 307 la lleva igual", () => {
    for (const h of [null, "localhost", "untwice.com"]) {
      host = h;
      for (const props of CUENTA) expect(pintar(props), String(h)).toBe(`<a${clase(props)} href="${ESPERADO[clave(props.href)]}">Inicio</a>`);
      expect(pintados, String(h)).toHaveLength(0);
    }
  });

  it("el idioma es el de la página o el que pida el enlace", () => {
    host = "savings.bivelio.com";
    idioma = "ca";
    expect(pintar({ href: "/login" })).toBe('<a href="https://app.untwice.com/ca/login">Inicio</a>');
    expect(pintar({ href: "/login", locale: "fr" })).toBe('<a href="https://app.untwice.com/fr/login">Inicio</a>');
  });

  it("lo que no es de cuenta (portada, páginas públicas, API, fuera) sigue siendo el Link de next-intl, con las mismas props", () => {
    for (const h of HOSTS_QUE_NO_SON_APP) {
      host = h;
      for (const props of [{ href: "/" }, { href: "/#offers" }, { href: "/pricing#oferta" }, { href: "/how-it-works", prefetch: true }, { href: "/api/skill/descargar" }]) {
        pintados.length = 0;
        pintar(props);
        expect(pintados, `${h} ${props.href}`).toEqual([{ ...props, children: "Inicio" }]);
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

  const NUEVA = 'target="_blank" rel="noopener"';
  /** El aviso de la pestaña nueva para el lector de pantalla (`nav.newTab`), tras el contenido. */
  const AVISO = '<span class="sr-only"> (se abre en una pestaña nueva)</span>';

  it("un enlace a una página pública es un <a> normal a la MISMA ruta (la lleva el 307), sin el Link de Next, y EN OTRA PESTAÑA (AUTH-M1), avisándolo", () => {
    for (const href of ["/pricing", "/pricing#oferta", "/how-it-works", "/benchmarks", "/privacy", "/guides/una-guia"]) {
      expect(pintar({ href, className: "x", prefetch: true }), href).toBe(`<a class="x" ${NUEVA} href="/es${href}">Inicio${AVISO}</a>`);
    }
    idioma = "ca";
    expect(pintar({ href: "/pricing" })).toBe(`<a ${NUEVA} href="/ca/pricing">Inicio${AVISO}</a>`);
    expect(pintar({ href: "/pricing", locale: "fr" })).toBe(`<a ${NUEVA} href="/fr/pricing">Inicio${AVISO}</a>`);
    // Un objeto también.
    idioma = "es";
    expect(pintar({ href: { pathname: "/pricing", hash: "oferta" } })).toBe(`<a ${NUEVA} href="/es/pricing#oferta">Inicio${AVISO}</a>`);
    expect(pintados).toHaveLength(0);
  });

  it("las condiciones junto al botón de pagar, con su aria-label: el aviso va detrás de la etiqueta (el contenido no se lee)", () => {
    // BillingButtons, AccountPlanStrip, PlanElegidoNotice.
    expect(pintar({ href: "/pricing#oferta", "aria-label": "Condiciones de la oferta" })).toBe(
      `<a aria-label="Condiciones de la oferta (se abre en una pestaña nueva)" ${NUEVA} href="/es/pricing#oferta">Inicio</a>`,
    );
    // Sin aria-label, en un texto enriquecido («… las condiciones»): el aviso tras el contenido.
    expect(pintar({ href: "/pricing#oferta" })).toBe(`<a ${NUEVA} href="/es/pricing#oferta">Inicio${AVISO}</a>`);
  });

  it("si el enlace ya trae su target/rel, se respetan, y el aviso es cosa suya", () => {
    expect(pintar({ href: "/pricing#oferta", target: "_blank", rel: "noopener noreferrer" })).toBe(
      '<a target="_blank" rel="noopener noreferrer" href="/es/pricing#oferta">Inicio</a>',
    );
    expect(pintar({ href: "/pricing", target: "_self" })).toBe('<a target="_self" rel="noopener" href="/es/pricing">Inicio</a>');
  });

  it("la portada y los enlaces de cuenta no llevan aviso: no abren otra pestaña", () => {
    expect(pintar({ href: "/" })).not.toContain("sr-only");
    vi.stubEnv("BVSALA_CUENTAS_EN_APP_UNTWICE", "1");
    host = "savings.bivelio.com";
    expect(pintar({ href: "/login" })).toBe('<a href="https://app.untwice.com/es/login">Inicio</a>');
  });

  it("los enlaces de cuenta (acceso, alta, panel) no se tocan, con la 3A apagada o encendida", () => {
    for (const encendido of ["", "1"]) {
      vi.stubEnv("BVSALA_CUENTAS_EN_APP_UNTWICE", encendido);
      for (const props of [{ href: "/login" }, { href: "/signup", prefetch: true }, { href: "/dashboard/account" }, { href: "/reset-password" }]) {
        pintados.length = 0;
        pintar(props);
        expect(pintados, props.href).toEqual([{ ...props, children: "Inicio" }]);
      }
    }
  });
});
