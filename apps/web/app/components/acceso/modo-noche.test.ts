import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider, type AbstractIntlMessages } from "next-intl";
import { describe, expect, it, vi } from "vitest";

import { PANTALLAS_DE_ACCESO, PLANCHA_DE_ACCESO, PLANCHA_DE_ACCESO_NOCHE, esPantallaDeAcceso } from "@/app/components/piel";
import { locales } from "@/i18n/config";
import { IDIOMAS_DEL_SITIO_PUBLICO } from "@/lib/hosts/reglas";

import { CabeceraDeAcceso } from "./CabeceraDeAcceso";
import { idiomasDeAcceso } from "./IdiomasDeAcceso";
import {
  CLAVE_DEL_TEMA,
  COLOR_DE_LA_BARRA,
  MARCA_DEL_COLOR,
  PARAMETRO_DEL_TEMA,
  RUTA_DE_ACCESO,
  guionPrevioDelTema,
  temaInicial,
} from "./tema";

/**
 * EL ACCESO, CON LOS IDIOMAS Y EL MODO NOCHE DE untwice.com (11-12-2026).
 *
 * CEO, 11-12-2026: «https://app.untwice.com/en/login tiene que tener modo
 * dark también y los mismos idiomas que tiene la landing». Aquí se fija:
 *   1. los idiomas: EN · ES · CA · FR, en ese orden (los de untwice.com), y el
 *      de la página delante si es otro, marcado como actual; en píldoras y en
 *      el menú compacto del móvil;
 *   2. el botón del tema: un interruptor (`aria-pressed`) con su etiqueta en
 *      los doce idiomas (la de untwice.com en los cuatro suyos);
 *   3. el guion sin destello, EJECUTÁNDOLO: lee lo guardado en `ut-tema`, si
 *      no el sistema, y encima `?tema=`, como el de untwice.com; y en las
 *      pantallas de acceso, y solo en ellas, el color de la barra;
 *   4. la hoja de noche: cada color que pinta el acceso (sus reglas, las de
 *      affectUI de sus campos y botones y las del aviso de cookies) tiene su
 *      valor de noche, con contraste AA calculado; y las piezas con color fijo
 *      de día (la caja de los campos, el distintivo, la plancha, el botón)
 *      tienen la suya.
 */

const WEB = fileURLToPath(new URL("../../../", import.meta.url));
const lee = (ruta: string) => readFileSync(WEB + ruta, "utf8");
const mensajes = (l: string) => JSON.parse(lee(`messages/${l}.json`)) as AbstractIntlMessages & { auth: { cabecera: Record<string, string> } };

vi.mock("@/i18n/navigation", () => ({ usePathname: () => "/login" }));

// ── 3. El guion previo, ejecutado ───────────────────────────────────────────

type Elemento = { atributos: Map<string, string>; setAttribute: (k: string, v: string) => void; getAttribute: (k: string) => string | null };
const elemento = (): Elemento => {
  const atributos = new Map<string, string>();
  return { atributos, setAttribute: (k, v) => void atributos.set(k, v), getAttribute: (k) => atributos.get(k) ?? null };
};

function ejecutar({
  guardado = null,
  oscuro = false,
  consulta = "",
  ruta = "/en/login",
  sinAlmacen = false,
  sinMatchMedia = false,
}: { guardado?: string | null; oscuro?: boolean; consulta?: string; ruta?: string; sinAlmacen?: boolean; sinMatchMedia?: boolean } = {}) {
  const raiz = elemento();
  const previa = elemento();
  const hijos: Elemento[] = [previa];
  const documento = {
    documentElement: raiz,
    createElement: () => elemento(),
    head: {
      get firstChild() {
        return hijos[0] ?? null;
      },
      insertBefore: (nuevo: Elemento, antes: Elemento | null) => void hijos.splice(antes ? hijos.indexOf(antes) : hijos.length, 0, nuevo),
    },
  };
  const almacen = {
    getItem: (k: string) => {
      if (sinAlmacen) throw new Error("SecurityError");
      return k === CLAVE_DEL_TEMA ? guardado : null;
    },
  };
  const matchMedia = (q: string) => {
    if (sinMatchMedia) throw new Error("no matchMedia");
    return { matches: q === "(prefers-color-scheme: dark)" && oscuro };
  };
  new Function("document", "localStorage", "matchMedia", "location", guionPrevioDelTema())(documento, almacen, matchMedia, {
    search: consulta,
    pathname: ruta,
  });
  return { tema: raiz.getAttribute("data-tema"), metas: hijos.filter((h) => h !== previa), primero: hijos[0] };
}

describe("el guion previo del tema (sin destello)", () => {
  it("sin nada guardado ni pedido, manda el sistema", () => {
    expect(ejecutar({ oscuro: false }).tema).toBe("dia");
    expect(ejecutar({ oscuro: true }).tema).toBe("noche");
  });

  it("lo guardado en `ut-tema` manda sobre el sistema", () => {
    expect(ejecutar({ guardado: "dia", oscuro: true }).tema).toBe("dia");
    expect(ejecutar({ guardado: "noche", oscuro: false }).tema).toBe("noche");
  });

  it("`?tema=` manda sobre lo guardado y sobre el sistema", () => {
    expect(ejecutar({ guardado: "noche", oscuro: true, consulta: "?tema=dia" }).tema).toBe("dia");
    expect(ejecutar({ guardado: "dia", oscuro: false, consulta: "?next=%2Fen%2Fdashboard&tema=noche" }).tema).toBe("noche");
  });

  it("lo que no es `dia` ni `noche` no cuenta, ni guardado ni pedido", () => {
    expect(ejecutar({ guardado: "azul", oscuro: true }).tema).toBe("noche");
    expect(ejecutar({ guardado: "noche", consulta: "?tema=oscuro" }).tema).toBe("noche");
    expect(ejecutar({ guardado: "", oscuro: false, consulta: "?tema=" }).tema).toBe("dia");
  });

  it("sin almacenamiento manda el sistema; sin matchMedia, el día; nunca lanza", () => {
    expect(ejecutar({ sinAlmacen: true, oscuro: true }).tema).toBe("noche");
    expect(ejecutar({ sinAlmacen: true, sinMatchMedia: true }).tema).toBe("dia");
    expect(ejecutar({ sinAlmacen: true, consulta: "?tema=noche" }).tema).toBe("noche");
  });

  it("decide lo mismo que `temaInicial` (la regla, en TypeScript)", () => {
    for (const guardado of [null, "dia", "noche", "x"])
      for (const oscuro of [false, true])
        for (const consulta of ["", "?tema=dia", "?tema=noche", "?tema=x", "?plan=pro"]) {
          expect(ejecutar({ guardado, oscuro, consulta }).tema, `${guardado} ${oscuro} ${consulta}`).toBe(temaInicial(guardado, consulta, oscuro));
        }
  });

  it("en las pantallas de acceso, y solo en ellas, antepone el color de la barra del tema", () => {
    for (const ruta of ["/en/login", "/es/signup", "/ca/signup/success", "/fr/reset-password", "/de/invitacion/abc123"]) {
      for (const [oscuro, tema] of [
        [false, "dia"],
        [true, "noche"],
      ] as const) {
        const r = ejecutar({ ruta, oscuro });
        expect(r.metas, ruta).toHaveLength(1);
        expect(r.primero, ruta).toBe(r.metas[0]);
        expect(r.metas[0].getAttribute("name")).toBe("theme-color");
        expect(r.metas[0].getAttribute("content")).toBe(COLOR_DE_LA_BARRA[tema]);
        expect(r.metas[0].getAttribute(MARCA_DEL_COLOR)).toBe("");
      }
    }
    for (const ruta of ["/en", "/en/", "/es/dashboard", "/en/pricing", "/en/login/otra", "/en/invitacion/a/b", "/login"]) {
      expect(ejecutar({ ruta, oscuro: true }).metas, ruta).toHaveLength(0);
    }
  });

  it("las rutas del guion son las de `esPantallaDeAcceso`, con el idioma delante", () => {
    for (const r of PANTALLAS_DE_ACCESO) expect(r).toMatch(/^[a-z/-]+$/);
    const rutas = ["/login", "/signup", "/signup/success", "/reset-password", "/invitacion/tok", "/invitacion", "/dashboard", "/login/x", "/signup/otra", "/", "/pricing"];
    for (const r of rutas) expect(RUTA_DE_ACCESO.test(`/es${r}`), r).toBe(esPantallaDeAcceso(r));
  });

  it("usa los nombres de untwice.com y no nombra ninguna clase de la hoja de acceso", () => {
    const guion = guionPrevioDelTema();
    expect(CLAVE_DEL_TEMA).toBe("ut-tema");
    expect(PARAMETRO_DEL_TEMA).toBe("tema");
    expect(guion).toContain('localStorage.getItem("ut-tema")');
    expect(guion).toContain('.get("tema")');
    expect(guion).toContain('"(prefers-color-scheme: dark)"');
    expect(guion).toContain('"data-tema"');
    // Lo importa el layout de todas las páginas (scripts/hoja-del-panel.mjs).
    expect(guion).not.toMatch(/acc-/);
    // Ni guarda nada ni toca cookies: solo lee.
    expect(guion).not.toMatch(/setItem|document\.cookie/);
  });

  it("va en el <head> de todas las páginas, y el <html> no avisa del atributo al hidratar", () => {
    const layout = lee("app/[locale]/layout.tsx");
    const cabeza = layout.slice(layout.indexOf("<head>"), layout.indexOf("</head>"));
    expect(cabeza).toContain("<script dangerouslySetInnerHTML={{ __html: guionPrevioDelTema() }} />");
    expect(layout).toContain("<html lang={locale} dir={dir} suppressHydrationWarning>");
  });
});

// ── 1 y 2. La cabecera: los idiomas y el botón del tema ─────────────────────

function cabecera(locale: string) {
  return renderToStaticMarkup(
    createElement(NextIntlClientProvider, { locale, messages: mensajes(locale), timeZone: "UTC", children: createElement(CabeceraDeAcceso) }),
  );
}
const trozo = (html: string, abre: string, cierra: string) => html.slice(html.indexOf(abre), html.indexOf(cierra, html.indexOf(abre)) + cierra.length);
const codigos = (html: string) => [...html.matchAll(/class="acc-idioma"[^>]*>(?:<span aria-hidden="true">)([A-Z]{2})</g)].map((m) => m[1]);

describe("los idiomas de untwice.com en la cabecera de acceso", () => {
  it("son EN · ES · CA · FR, los de la portada y en su orden", () => {
    expect([...IDIOMAS_DEL_SITIO_PUBLICO]).toEqual(["en", "es", "ca", "fr"]);
    for (const l of IDIOMAS_DEL_SITIO_PUBLICO) expect(idiomasDeAcceso(l)).toEqual(["en", "es", "ca", "fr"]);
    for (const l of locales.filter((x) => !IDIOMAS_DEL_SITIO_PUBLICO.includes(x))) expect(idiomasDeAcceso(l)).toEqual([l, "en", "es", "ca", "fr"]);
  });

  it("en los doce idiomas: cuatro píldoras (cinco con el de la página delante), la actual marcada, y las demás a la misma pantalla", () => {
    expect(locales).toHaveLength(12);
    for (const l of locales) {
      const html = cabecera(l);
      const pildoras = trozo(html, '<div class="acc-idiomas-pildoras">', "</div>");
      const esperado = idiomasDeAcceso(l).map((x) => x.toUpperCase());
      expect(codigos(pildoras), l).toEqual(esperado);
      // La actual, una sola y sin enlace.
      expect(pildoras.match(/aria-current="true"/g), l).toHaveLength(1);
      expect(pildoras, l).toContain(`<span class="acc-idioma" aria-current="true" lang="${l}">`);
      // Las otras, enlaces a la misma pantalla en su idioma, con su nombre propio para el lector.
      for (const otro of idiomasDeAcceso(l).filter((x) => x !== l)) {
        expect(pildoras, `${l} → ${otro}`).toContain(`<a class="acc-idioma" href="/${otro}/login" hrefLang="${otro}" lang="${otro}">`);
      }
      expect(pildoras).toContain('<span class="sr-only">Català</span>');
      expect(pildoras).toContain('<span class="sr-only">Français</span>');
    }
  });

  it("en el móvil, el menú compacto de la portada: el idioma actual y la lista con los mismos, por su nombre", () => {
    for (const l of ["en", "fr", "de"]) {
      const html = cabecera(l);
      const menu = trozo(html, '<details class="acc-idiomas-menu">', "</details>");
      expect(menu).toMatch(new RegExp(`<summary class="acc-idioma" lang="${l}"><span aria-hidden="true">${l.toUpperCase()}</span>`));
      const nombres = [...menu.matchAll(/<li><(?:a|span)[^>]*>([^<]+)</g)].map((m) => m[1]);
      expect(nombres, l).toEqual(idiomasDeAcceso(l).map((x) => ({ en: "English", es: "Español", ca: "Català", fr: "Français", de: "Deutsch" })[x]));
      expect(menu.match(/aria-current="true"/g), l).toHaveLength(1);
    }
  });

  it("la hoja enseña píldoras desde 600 px y el menú por debajo", () => {
    const hoja = lee("app/components/acceso/acceso.css");
    expect(hoja).toContain(".acc-idiomas-menu { display: none; position: relative; }");
    expect(hoja).toMatch(/@media \(max-width: 599px\) \{\n {2}\.acc-idiomas-pildoras \{ display: none; \}\n {2}\.acc-idiomas-menu \{ display: block; \}\n\}/);
  });
});

describe("el botón del modo noche en la cabecera de acceso", () => {
  const ETIQUETAS_DE_UNTWICE = { en: "Night mode", es: "Modo noche", ca: "Mode nit", fr: "Mode nuit" } as const;

  it("tiene su etiqueta en los doce idiomas (la de untwice.com en los cuatro suyos)", () => {
    for (const l of locales) {
      const tema = mensajes(l).auth.cabecera.tema;
      expect(tema, l).toBeTruthy();
      expect(tema, l).not.toBe(mensajes(l).auth.cabecera.idioma);
      if (l in ETIQUETAS_DE_UNTWICE) expect(tema, l).toBe(ETIQUETAS_DE_UNTWICE[l as keyof typeof ETIQUETAS_DE_UNTWICE]);
    }
  });

  it("es un interruptor con su etiqueta, a la derecha de los idiomas, y sale del servidor como «día»", () => {
    for (const l of locales) {
      const html = cabecera(l);
      const boton = `<button type="button" class="acc-tema" aria-pressed="false" aria-label="${mensajes(l).auth.cabecera.tema}">`;
      expect(html, l).toContain(boton);
      expect(html.indexOf(boton), l).toBeGreaterThan(html.indexOf("</nav>"));
      expect(html, l).toContain('<div class="acc-ajustes"><nav class="acc-idiomas"');
    }
  });

  it("dibuja el sol y la luna de untwice.com: los rayos y la sombra que la hoja mueve", () => {
    const html = cabecera("en");
    const boton = trozo(html, '<button type="button" class="acc-tema"', "</button>");
    expect(boton).toContain('<mask id="acc-luna">');
    expect(boton).toContain('<circle class="acc-tema-sombra" cx="16" cy="8" r="7" fill="#000"></circle>');
    expect(boton).toContain('mask="url(#acc-luna)"');
    expect(boton.match(/<line /g)).toHaveLength(8);
    expect(boton).toContain('<g class="acc-tema-rayos"');
    expect(boton).toContain('aria-hidden="true"');
  });
});

// ── 4. La hoja de noche ─────────────────────────────────────────────────────

const HOJA = lee("app/components/acceso/acceso.css");
const sinComentarios = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");
const NOCHE_INICIO = HOJA.indexOf("/* ── El modo noche (11-12-2026)");

function bloque(css: string, selector: string): Map<string, string> {
  const limpia = sinComentarios(css);
  const i = limpia.indexOf(`\n${selector} {`);
  expect(i, selector).toBeGreaterThan(-1);
  const cuerpo = limpia.slice(limpia.indexOf("{", i) + 1, limpia.indexOf("\n}", i));
  return new Map(
    cuerpo
      .split(";")
      .map((d) => d.trim())
      .filter(Boolean)
      .map((d) => [d.slice(0, d.indexOf(":")).trim(), d.slice(d.indexOf(":") + 1).trim()] as [string, string]),
  );
}
const NOCHE = bloque(HOJA, '[data-tema="noche"] .acc-pagina');

/** Las variables que no son colores: medidas, tiempos, letras e interruptores. */
const NO_COLOR = /^--(acc-(ka|kb|kc|kd|a|b|c|d|app-n|app-fuera|pad-arriba|pad-abajo|cab-h|lado|relleno-tarjeta|ft|fl|hueco-t|hueco-i|texto-h|aire|escena-letras|pie-abajo|pie-aire)|en-app|font-[\w-]+|sans|mono|ease-out|dur-\d|nav-max|r-[\w-]+|px|h|fs|lh|gap|icon|radius|aui-radius[\w-]*|aui-font[\w-]*|aui-ease|ui-[\w-]+)$/;
const variablesUsadas = (css: string) => new Set([...sinComentarios(css).matchAll(/var\((--[\w-]+)/g)].map((m) => m[1]));

describe("la hoja de noche del acceso", () => {
  it("existe, y declara los colores de noche donde heredan todas las piezas del acceso", () => {
    expect(NOCHE_INICIO).toBeGreaterThan(-1);
    expect(NOCHE.get("color-scheme")).toBe("dark");
    // La paleta de noche de untwice.com.
    expect(NOCHE.get("--ink")).toBe("#FFFFFF");
    expect(NOCHE.get("--ink-soft")).toBe("#CFD8EE");
    expect(NOCHE.get("--bg")).toBe("#070B22");
    expect(NOCHE.get("--ut-azul")).toBe("#22D3EE");
  });

  it("cada color que pinta la hoja de acceso tiene su valor de noche", () => {
    const diurna = HOJA.slice(0, NOCHE_INICIO);
    const colores = [...variablesUsadas(diurna)].filter((v) => !NO_COLOR.test(v));
    expect(colores.length).toBeGreaterThan(15);
    expect(colores.filter((v) => !NOCHE.has(v))).toEqual([]);
  });

  it("y cada color que piden los campos y los botones de affectUI y el aviso de cookies", () => {
    const affectui = [...variablesUsadas(lee("vendor/affectui/affectui-acceso.css"))].filter((v) => !NO_COLOR.test(v));
    expect(affectui).toContain("--aui-surface");
    expect(affectui.filter((v) => !NOCHE.has(v))).toEqual([]);
    const global = sinComentarios(lee("app/globals.css"));
    const aviso = global.slice(global.indexOf(".aviso-cookies {"), global.indexOf("[data-host-por-saber]"));
    const botones = global.slice(global.indexOf(".btn {"), global.indexOf(".btn-block"));
    for (const css of [aviso, botones]) expect([...variablesUsadas(css)].filter((v) => !NO_COLOR.test(v) && !NOCHE.has(v))).toEqual([]);
  });

  it("las piezas con color fijo de día tienen el suyo de noche", () => {
    expect(bloque(HOJA, '[data-tema="noche"] .acc-card .ui-tfc').get("--ui-tfc-surface")).toBe("var(--acc-campo)");
    expect(bloque(HOJA, '[data-tema="noche"] .acc-card .ui-bdgc').get("--ui-bdgc-info-fg")).toBe("var(--brand)");
    expect(bloque(HOJA, ".acc-cuadro .acc-plancha--noche").get("display")).toBe("none");
    expect(bloque(HOJA, '[data-tema="noche"] .acc-cuadro .acc-plancha--dia').get("display")).toBe("none");
    expect(bloque(HOJA, '[data-tema="noche"] .acc-cuadro .acc-plancha--noche').get("display")).toBe("block");
    expect(bloque(HOJA, '[data-tema="noche"] .acc-tema-rayos').get("opacity")).toBe("0");
    expect(bloque(HOJA, '[data-tema="noche"] .acc-tema-sombra').get("transform")).toBe("none");
  });

  it("la página detrás del marco y el `color-scheme` del documento, en globals.css y solo en el acceso", () => {
    const global = lee("app/globals.css");
    expect(global).toContain('html[data-tema="noche"]:has(.ut--columna) { color-scheme: dark; background: #070B22; }');
    expect(global).toContain('html[data-tema="noche"] .ut--columna { background: #070B22; }');
    // El mismo cielo en la hoja, en la página y en la barra del navegador.
    expect(NOCHE.get("--bg")).toBe(COLOR_DE_LA_BARRA.noche);
    // `.ut--columna` solo existe en las pantallas de acceso.
    expect(lee("app/components/PielPublica.tsx")).toContain('if (esPantallaDeAcceso(pathname)) return <div className="ut ut--columna">{children}</div>;');
  });

  it("la plancha de noche es la de untwice.com, a la misma medida, y van las dos en el cuadro", () => {
    expect(PLANCHA_DE_ACCESO_NOCHE.src).toBe("https://untwice.com/media/plancha-noche-1280.webp");
    expect(PLANCHA_DE_ACCESO_NOCHE.srcSet).toBe(PLANCHA_DE_ACCESO.srcSet.replaceAll("plancha-dia-", "plancha-noche-"));
    expect([PLANCHA_DE_ACCESO_NOCHE.ancho, PLANCHA_DE_ACCESO_NOCHE.alto]).toEqual([PLANCHA_DE_ACCESO.ancho, PLANCHA_DE_ACCESO.alto]);
    const escena = lee("app/components/acceso/EscenaDeAcceso.tsx");
    expect(escena).toContain('className="acc-plancha acc-plancha--dia"');
    expect(escena).toContain('className="acc-plancha acc-plancha--noche"');
    expect(escena).toContain("srcSet={PLANCHA_DE_ACCESO_NOCHE.srcSet}");
    // La de día va primero: sin el guion (sin tema), es la que se pinta.
    expect(escena.indexOf("acc-plancha--dia")).toBeLessThan(escena.indexOf("acc-plancha--noche"));
  });
});

// ── El contraste de la noche (WCAG 2.x) ─────────────────────────────────────

const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const lineal = (c: number) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const luz = (h: string) => {
  const [r, g, b] = rgb(h).map(lineal);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contraste = (a: string, b: string) => {
  const [x, y] = [luz(a), luz(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
/** `color-mix(in srgb, a p%, b)` de dos colores opacos. */
const mezcla = (a: string, p: number, b: string) =>
  "#" +
  rgb(a)
    .map((v, i) => Math.round(v * p + rgb(b)[i] * (1 - p)))
    .map((v) => v.toString(16).padStart(2, "0"))
    .join("");
const n = (token: string) => {
  const v = NOCHE.get(token);
  expect(v, token).toMatch(/^#[0-9A-F]{6}$/);
  return v as string;
};

describe("el contraste de la noche (WCAG AA)", () => {
  it("texto: 4,5:1 como poco en cada fondo en que va", () => {
    const campo = n("--acc-campo");
    const pares: Array<[string, string, string]> = [
      ["la tinta sobre el cielo (título de la escena, marca)", n("--ink"), n("--bg")],
      ["la tinta suave sobre el cielo (lema, pie, cookies)", n("--ink-soft"), n("--bg")],
      ["la tinta sobre la tarjeta", n("--ink"), n("--surface")],
      ["la tinta suave sobre la tarjeta (entradilla, línea legal)", n("--ink-soft"), n("--surface")],
      ["los enlaces sobre la tarjeta", n("--brand"), n("--surface")],
      ["los enlaces sobre el cielo", n("--brand"), n("--bg")],
      ["los enlaces sobre la ficha y el correo enviado", n("--brand"), n("--surface-3")],
      ["la tinta suave sobre la ficha de la invitación", n("--ink-soft"), n("--surface-3")],
      ["el texto escrito en un campo", n("--ink"), campo],
      ["el texto de muestra de un campo", mezcla(n("--ink-soft"), 0.8, campo), campo],
      ["el error de un campo sobre la tarjeta", n("--danger"), n("--surface")],
      ["el texto de un aviso de error", n("--ink"), n("--bad-soft")],
      ["el texto de un aviso de información o del plan", n("--ink"), n("--acc-aviso")],
      ["la letra pequeña del plan", n("--ink-soft"), n("--acc-aviso")],
      ["un enlace en el aviso del plan", n("--brand"), n("--acc-aviso")],
      ["el botón blanco (cerrar sesión en la invitación)", n("--aui-on-primary"), n("--btn-ink")],
      ["una píldora de idioma", n("--ink-soft"), mezcla(n("--surface"), 0.75, n("--bg"))],
      ["la píldora del idioma actual", n("--ink"), mezcla(n("--ink"), 0.1, n("--surface"))],
      ["la selección de texto", n("--ink"), n("--brand-soft")],
    ];
    for (const [que, a, b] of pares) expect(contraste(a, b), `${que}: ${a} / ${b}`).toBeGreaterThanOrEqual(4.5);
  });

  it("controles e iconos: 3:1 como poco (WCAG 1.4.11)", () => {
    const pares: Array<[string, string, string]> = [
      ["el filo de un campo sobre su caja", n("--acc-filo"), n("--acc-campo")],
      ["el filo de un campo sobre la tarjeta", n("--acc-filo"), n("--surface")],
      ["el foco sobre el cielo", n("--ut-azul"), n("--bg")],
      ["el foco sobre la tarjeta", n("--ut-azul"), n("--surface")],
      ["el borde de un botón secundario", n("--btn-ghost-line"), n("--surface")],
      ["el icono de un error", n("--danger"), n("--bad-soft")],
      ["el icono de un aviso", n("--brand"), n("--acc-aviso")],
      ["el icono del correo enviado", n("--brand"), n("--brand-soft")],
      ["el icono de «hecho»", n("--good-ink"), n("--mint-soft")],
      ["el punto de la marca sobre el cielo", "#00A9CC", n("--bg")],
    ];
    for (const [que, a, b] of pares) expect(contraste(a, b), `${que}: ${a} / ${b}`).toBeGreaterThanOrEqual(3);
  });
});
