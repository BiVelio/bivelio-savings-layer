import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { gemelaEnElSitioPublico } from "@/lib/hosts/reglas";

/**
 * EL `Link` DE LA APP SEGÚN EL HOST (i18n/Enlace.tsx). En savings.bivelio.com —
 * y mientras el servidor pinta, que no sabe el host— es el de next-intl con
 * las mismas props, salvo los enlaces de CUENTA con la fase 3A encendida (un
 * `<a>` normal; en savings, directo a app.untwice.com) y, desde la fase 4,
 * los enlaces a una página que ya se ha mudado a untwice.com (un `<a>` normal
 * a la misma ruta, que el 308 lleva). En app.untwice.com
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
  { href: "/api/skill/descargar", className: "foot-link" },
  { href: "/login", prefetch: true },
  { href: "/dashboard", className: "brand app-brand" },
];

describe("fuera de app.untwice.com, con la 3A APAGADA, el Link de lo que no se ha mudado es el de next-intl, con las mismas props (nada cambia)", () => {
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

  it("lo que no es de cuenta ni se ha mudado (la API, una ruta que no es ninguna página) sigue siendo el Link de next-intl, con las mismas props", () => {
    for (const h of HOSTS_QUE_NO_SON_APP) {
      host = h;
      for (const props of [{ href: "/api/skill/descargar" }, { href: "/no-existe", prefetch: true }]) {
        pintados.length = 0;
        pintar(props);
        expect(pintados, `${h} ${props.href}`).toEqual([{ ...props, children: "Inicio" }]);
      }
    }
  });
});

describe("fase 4: fuera de app.untwice.com, un enlace a una página que YA se ha mudado a untwice.com es un <a> normal a la MISMA ruta, en la misma pestaña, sin el Link de Next; las que esperasen a su gemela (hoy, ninguna) seguirían con el Link", () => {
  // En savings, el Link de Next la precargaría con `fetch`, recibiría el 308 a
  // untwice.com y la CSP (`connect-src`) lo bloquearía. Con el `<a>`, el
  // navegador sigue el 308; en desarrollo y en los previews, se sirve ahí.
  // Cuál se ha mudado lo dice la tabla de lib/hosts/reglas.ts (y lo fija,
  // escrito a mano, hosts-y-redirecciones.test.ts): esta prueba vale para los
  // dos estados de cada página.
  const DE_LA_TABLA: [Record<string, unknown>, string, string][] = [
    [{ href: "/", className: "acc-volver" }, "/", '<a class="acc-volver" href="/es/">Inicio</a>'],
    [{ href: "/#offers", className: "nav-link", "aria-current": "page" }, "/", '<a class="nav-link" aria-current="page" href="/es/#offers">Inicio</a>'],
    [{ href: "/how-it-works", prefetch: true }, "/how-it-works", '<a href="/es/how-it-works">Inicio</a>'],
    [{ href: "/pricing#oferta" }, "/pricing", '<a href="/es/pricing#oferta">Inicio</a>'],
    [{ href: "/privacy", className: "foot-link" }, "/privacy", '<a class="foot-link" href="/es/privacy">Inicio</a>'],
    [{ href: "/benchmarks" }, "/benchmarks", '<a href="/es/benchmarks">Inicio</a>'],
    [{ href: "/kit", className: "x" }, "/kit", '<a class="x" href="/es/kit">Inicio</a>'],
    [{ href: "/guides" }, "/guides", '<a href="/es/guides">Inicio</a>'],
    [{ href: "/guides/reduce-openai-api-costs" }, "/guides/reduce-openai-api-costs", '<a href="/es/guides/reduce-openai-api-costs">Inicio</a>'],
    [{ href: { pathname: "/paper" } }, "/paper", '<a href="/es/paper">Inicio</a>'],
    [{ href: "/migrate-to-0.5" }, "/migrate-to-0.5", '<a href="/es/migrate-to-0.5">Inicio</a>'],
  ];
  const mudada = (ruta: string) => gemelaEnElSitioPublico(ruta, "") !== null;

  it("desde el 11-12-2026 (UnTwice #17) todas las de la tabla se han mudado: ninguna sigue con el Link", () => {
    for (const [, ruta] of DE_LA_TABLA) expect(mudada(ruta), ruta).toBe(true);
  });

  for (const encendido of ["", "1"]) {
    it(`con la 3A ${encendido ? "encendida" : "apagada"}, en el servidor (host desconocido), en savings, en su copia y en localhost`, () => {
      vi.stubEnv("BVSALA_CUENTAS_EN_APP_UNTWICE", encendido);
      for (const h of HOSTS_QUE_NO_SON_APP) {
        host = h;
        for (const [props, ruta, html] of DE_LA_TABLA) {
          pintados.length = 0;
          const pintado = pintar(props);
          if (mudada(ruta)) {
            expect(pintado, `${h} ${JSON.stringify(props.href)}`).toBe(html);
            expect(pintados, String(h)).toHaveLength(0);
          } else {
            expect(pintados, `${h} ${JSON.stringify(props.href)}: espera a su gemela, el Link de siempre`).toEqual([{ ...props, children: "Inicio" }]);
          }
        }
      }
    });
  }

  it("en app.untwice.com, lo de antes: la portada sale a untwice.com (en, es, ca y fr, a la suya) y las públicas se abren en otra pestaña", () => {
    host = "app.untwice.com";
    expect(pintar({ href: "/" })).toBe('<a href="https://untwice.com/es/">Inicio</a>');
    idioma = "ca";
    expect(pintar({ href: "/#offers" })).toBe('<a href="https://untwice.com/ca/#offers">Inicio</a>');
    idioma = "de";
    expect(pintar({ href: "/" })).toBe('<a href="https://untwice.com/en/">Inicio</a>');
    idioma = "es";
    expect(pintar({ href: "/how-it-works" })).toBe('<a target="_blank" rel="noopener" href="/es/how-it-works">Inicio<span class="sr-only"> (se abre en una pestaña nueva)</span></a>');
    expect(pintar({ href: "/benchmarks" })).toBe('<a target="_blank" rel="noopener" href="/es/benchmarks">Inicio<span class="sr-only"> (se abre en una pestaña nueva)</span></a>');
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

  it("el idioma es el de la página o el que pida el enlace; los que el sitio público no tiene (todos menos en, es, ca y fr) van a /en/", () => {
    for (const [activo, esperado] of [["es", "es"], ["en", "en"], ["ca", "ca"], ["fr", "fr"], ["de", "en"], ["ja", "en"]]) {
      idioma = activo!;
      expect(pintar({ href: "/" }), activo).toBe(`<a href="https://untwice.com/${esperado}/">Inicio</a>`);
    }
    idioma = "ca";
    expect(pintar({ href: "/", locale: "es" })).toBe('<a href="https://untwice.com/es/">Inicio</a>');
    idioma = "es";
    expect(pintar({ href: "/", locale: "fr" })).toBe('<a href="https://untwice.com/fr/">Inicio</a>');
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
