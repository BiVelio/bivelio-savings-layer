/**
 * EL LOGO DE SAVINGS, AL TAMAÑO JUSTO (17-11-2026).
 *
 * Los PNG de origen (574×160, 61 KB; 256×256, 48 KB) se pintan a 22–52 px de
 * alto, y React 19 los anunciaba en el <head> (`<link rel="preload">` por cada
 * <img> sin `loading="lazy"`) delante de las hojas de estilo: 109 KB antes de
 * la primera pintura de cada página en el móvil, por un logo que no es el LCP.
 * Ahora van copias WebP casi sin pérdida a 1×, 2×, 3× y 4× del tamaño pintado, dentro
 * de <picture> (donde React no precarga), y la variante que el CSS oculta no
 * se descarga: su <picture> elige un píxel vacío en línea con la MISMA consulta
 * del CSS.
 *
 * El fallo sería silencioso: una consulta de `ocultoEn` que se desalinea del
 * CSS deja la cabecera SIN logo en una franja de anchos, una copia que falta
 * en public/brand sale como imagen rota, y un <img> suelto con el PNG vuelve a
 * colar los 109 KB en el <head>. Por eso se leen el componente, sus usos, la
 * hoja de estilos y los propios ficheros.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { ANCHOS_WEBP, LOGO_PNG, SavingsLogo, rutaWebp, srcSetDelLogo } from "./SavingsLogo";

// Mismo apaño que nvidia-inception.test.ts: el .tsx puede bajar a
// `React.createElement`, que Next inyecta y aquí no hay.
(globalThis as { React?: typeof React }).React = React;

const AQUI = dirname(fileURLToPath(import.meta.url));
const WEB = join(AQUI, "..", "..");
const leer = (...p: string[]) => readFileSync(join(WEB, ...p), "utf8");
const sinComentarios = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");
const CSS = sinComentarios(leer("app", "globals.css"));
// Las reglas de la cáscara del panel y del marco de acceso viven en sus hojas
// (perf/movil-css): cada caso lee la hoja donde está SU regla.
const CSS_PANEL = sinComentarios(leer("app", "[locale]", "dashboard", "panel.css"));
const CSS_ACCESO = sinComentarios(leer("app", "components", "acceso", "acceso.css"));

/** Ancho y alto de un WebP (VP8L sin pérdida, VP8X extendido o VP8 con pérdida). */
function medidasWebp(buf: Buffer): { w: number; h: number } {
  expect(buf.toString("ascii", 0, 4)).toBe("RIFF");
  expect(buf.toString("ascii", 8, 12)).toBe("WEBP");
  const trozo = buf.toString("ascii", 12, 16);
  if (trozo === "VP8L") {
    const b = buf.readUInt32LE(21);
    return { w: (b & 0x3fff) + 1, h: ((b >> 14) & 0x3fff) + 1 };
  }
  if (trozo === "VP8X") return { w: buf.readUIntLE(24, 3) + 1, h: buf.readUIntLE(27, 3) + 1 };
  if (trozo === "VP8 ") return { w: buf.readUInt16LE(26) & 0x3fff, h: buf.readUInt16LE(28) & 0x3fff };
  throw new Error(`WebP sin trozo conocido: ${trozo}`);
}

/** Los anchos de un srcset con descriptor de ancho, comprobando que cada
 *  candidata es la copia de ese ancho. */
const anchosDe = (variant: "full" | "mark", srcSet: string) =>
  srcSet.split(",").map((c) => {
    const [ruta, w] = c.trim().split(/\s+/);
    expect(w, c).toMatch(/^\d+w$/);
    const ancho = Number.parseInt(w!, 10);
    expect(ruta).toBe(rutaWebp(variant, ancho));
    return ancho;
  });

/** La consulta con la que el CSS oculta `selector` (`display: none`). */
function consultaQueOculta(selector: string, hoja: string): string {
  const re = new RegExp("@media \\(([^)]+)\\) \\{[^\\n]*" + selector.replace(/\./g, "\\.") + " \\{ display: none; \\}");
  const m = re.exec(hoja);
  expect(m, `@media que oculta ${selector}`).not.toBeNull();
  return `(${m![1]})`;
}

/** El complemento exacto de `(max-width: Npx)` en píxeles enteros. */
const desde = (q: string) => {
  const m = /^\(max-width: (\d+)px\)$/.exec(q);
  expect(m, q).not.toBeNull();
  return `(min-width: ${Number(m![1]) + 1}px)`;
};

describe("las copias al tamaño justo", () => {
  it("existen en public/brand y miden lo que dice su descriptor", () => {
    for (const [variante, alto] of [["full", 160 / 574], ["mark", 1]] as const) {
      for (const ancho of ANCHOS_WEBP[variante]) {
        const ruta = rutaWebp(variante, ancho);
        const fichero = join(WEB, "public", ruta);
        expect(existsSync(fichero), ruta).toBe(true);
        const { w, h } = medidasWebp(readFileSync(fichero));
        expect(w, ruta).toBe(ancho);
        expect(h, ruta).toBe(Math.round(ancho * alto));
      }
    }
  });

  it("cada uso recibe, para 1×, 2×, 3× y 4×, la copia más pequeña que llega", () => {
    // La cabecera pinta 108 px de logotipo: el iPhone (3×) recibe 324 exactos
    // y un Android de densidad 4, 432.
    expect(anchosDe("full", srcSetDelLogo("full", 108))).toEqual([108, 216, 324, 432]);
    // El pie, 187 px: su 3× (561) y su 4× los cubre el original de 574.
    expect(anchosDe("full", srcSetDelLogo("full", 187))).toEqual([187, 374, 574]);
    // El isotipo: cabecera del móvil (28 px, 84 exactos en el iPhone), recibo
    // (22 px) y acceso o invitación (32 px).
    expect(anchosDe("mark", srcSetDelLogo("mark", 28))).toEqual([64, 84, 112]);
    expect(anchosDe("mark", srcSetDelLogo("mark", 22))).toEqual([64, 84, 96]);
    expect(anchosDe("mark", srcSetDelLogo("mark", 32))).toEqual([64, 96, 128]);
    // Nada pasa del PNG de origen.
    expect(Math.max(...ANCHOS_WEBP.full)).toBeLessThanOrEqual(574);
    expect(Math.max(...ANCHOS_WEBP.mark)).toBeLessThanOrEqual(256);
  });

  it("los PNG de origen siguen publicados (enlaces externos, reserva sin WebP)", () => {
    for (const ruta of Object.values(LOGO_PNG)) expect(existsSync(join(WEB, "public", ruta)), ruta).toBe(true);
  });
});

describe("SavingsLogo", () => {
  it("los <source> de un <picture style=\"display:contents\"> no cuentan como hijos del contenedor", () => {
    // Sin esta regla, Chrome hace bloque cada <source> y, en un padre flex (la
    // marca del panel, la cabecera del recibo), cada uno suma su `gap`: el logo
    // del panel se corría 20–40 px y el recibo del héroe crecía 18–34 px.
    expect(CSS).toMatch(/(?:^|\n)picture > source \{ display: none; \}/);
  });

  it("no hace que React precargue el logo en el <head>", () => {
    // Un <img> suelto sí lo haría: así se ve la verja.
    expect(renderToStaticMarkup(React.createElement("img", { src: LOGO_PNG.full }))).toMatch(/rel="preload"/);
    const html = renderToStaticMarkup(
      React.createElement("div", null,
        React.createElement(SavingsLogo, { variant: "full", height: 30 }),
        React.createElement(SavingsLogo, { variant: "mark", height: 28, ocultoEn: "(min-width: 640px)" }),
      ),
    );
    expect(html).not.toMatch(/rel="preload"/);
    expect(html).toMatch(/<picture style="display:contents">/);
  });

  it("ofrece el WebP por densidad con el ancho pintado y deja el PNG de reserva", () => {
    const html = renderToStaticMarkup(React.createElement(SavingsLogo, { variant: "full", height: 30 }));
    expect(html).toContain(`<source type="image/webp" srcSet="${srcSetDelLogo("full", 108)}" sizes="108px"/>`);
    expect(html).toMatch(/<img class="savings-logo" src="\/brand\/savings-logo\.png" alt="Savings by BiVelio" width="108" height="30" style="width:108px;height:30px"/);
  });

  it("donde el CSS lo oculta, elige primero un píxel en línea (no se descarga)", () => {
    const html = renderToStaticMarkup(React.createElement(SavingsLogo, { variant: "mark", height: 28, ocultoEn: "(min-width: 640px)" }));
    expect(html).toMatch(/^<picture style="display:contents"><source media="\(min-width: 640px\)" srcSet="data:image\/gif;base64,[^"]+"\/><source type="image\/webp"/);
  });
});

describe("ocultoEn es la misma consulta con la que el CSS oculta cada variante", () => {
  it("cabecera pública: el logotipo bajo 640 px, el isotipo desde 640 px", () => {
    const nav = leer("app", "components", "NavBar.tsx");
    const q = consultaQueOculta(".nav-logo-full", CSS);
    expect(CSS).toMatch(/(?:^|\n)\.nav-logo-mark \{ display: none; \}/);
    expect(nav).toContain(`className="nav-logo-full" ocultoEn="${q}"`);
    expect(nav).toContain(`className="nav-logo-mark" ocultoEn="${desde(q)}"`);
  });

  it("barra del panel: la marca ya no es un mapa de bits (nivel 3 de la familia UnTwice, 09-12-2026)", () => {
    // Era el logo de Savings: el logotipo bajo 521 px y el isotipo «S» desde
    // 521 px, cada uno con su `ocultoEn`. Ahora es el logotipo de UnTwice,
    // texto y SVG en línea: no pide nada por la red, y en el móvil estrecho
    // el CSS deja solo el dibujo de la ruta (untwice-panel.css).
    const barra = leer("app", "components", "app", "AppTopbar.tsx");
    expect(barra).toContain('<UnTwiceLogo id="panel" />');
    expect(barra).not.toMatch(/<SavingsLogo\b|<img\b|<picture\b/);
    expect(CSS_PANEL).not.toMatch(/\.app-logo-(?:full|mark)\b/);
    const piel = sinComentarios(leer("app", "[locale]", "dashboard", "untwice-panel.css"));
    expect(piel).toContain("@media (max-width: 520px) { .app-brand .ut-logo-palabras { display: none; }");
  });

  it("acceso: la marca va en su cabecera, una sola vez, y no es un mapa de bits (propuesta «castillo», 10-12-2026)", () => {
    // Era el isotipo «S» de Savings dentro de la tarjeta (nivel 2a: el dibujo
    // de la ruta, que el CSS quitaba en el móvil). Desde «castillo» la marca
    // está UNA vez, en la cabecera de acceso, entera («UnTwice.» y «by
    // BiVelio.»), texto y SVG en línea: no pide nada por la red. La tarjeta ya
    // no la repite.
    const cabecera = leer("app", "components", "acceso", "CabeceraDeAcceso.tsx");
    expect(cabecera).toContain('<UnTwiceLogo id="acceso" />');
    expect(cabecera).not.toMatch(/<SavingsLogo\b|<img\b|<picture\b/);
    const marco = leer("app", "components", "acceso", "AccesoShell.tsx");
    expect(marco).not.toMatch(/UnTwiceLogo|SavingsLogo|auth-brand/);
    expect(CSS_ACCESO).not.toMatch(/\.auth-brand\b/);
  });
});

describe("ningún uso vuelve al PNG suelto", () => {
  it("el pie público no carga ningún mapa de bits de logo; el de cuenta lo carga en diferido; el recibo no pide ninguno, y la invitación tampoco", () => {
    // 09-12-2026: el pie de las páginas públicas es el paraguas de la familia
    // UnTwice y su logotipo es texto y SVG en línea (UnTwiceLogo): no pide
    // ningún PNG ni WebP. El pie de las pantallas de cuenta (`marca="savings"`,
    // hoy la 404 bajo /dashboard) conserva el logo de Savings, en diferido
    // como antes.
    const pie = leer("app", "components", "Footer.tsx");
    expect(pie).toContain('<UnTwiceLogo id="pie" />');
    expect(pie).toContain('<SavingsLogo variant="full" height={52} loading="lazy" />');
    expect(pie.match(/<SavingsLogo\b/g)).toHaveLength(1);
    // El sello del recibo es, desde el nivel 3, el dibujo de la ruta de UnTwice
    // (SVG en línea, con un id de degradado por recibo): tampoco pide nada.
    const recibo = leer("app", "components", "ui", "Recibo.tsx");
    expect(recibo).toContain('<UnTwiceRuta id={`recibo-${sello}`} className="recibo-sello" />');
    expect(recibo).not.toMatch(/<img\b|<picture\b|srcSetDelLogo/);
    // La invitación ya no pinta el isotipo de Savings: su escena es la del
    // castillo, como el resto del acceso (propuesta «castillo», 10-12-2026).
    const invitacion = leer("app", "[locale]", "invitacion", "[token]", "AceptarInvitacion.tsx");
    expect(invitacion).not.toMatch(/savings-mark|srcSetDelLogo|<img\b/);
  });

  it("solo SavingsLogo.tsx nombra los PNG del logo", () => {
    for (const f of ["components/NavBar.tsx", "components/Footer.tsx", "components/app/AppTopbar.tsx", "components/acceso/AccesoShell.tsx", "components/ui/Recibo.tsx", "[locale]/invitacion/[token]/AceptarInvitacion.tsx"]) {
      expect(leer("app", ...f.split("/")), f).not.toMatch(/savings-(?:logo|mark)\.png/);
    }
  });
});
