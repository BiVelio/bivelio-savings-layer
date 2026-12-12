/**
 * EL LOGO «S» DE SAVINGS YA NO SALE EN NINGUNA PARTE (12-12-2026).
 *
 * Era un mapa de bits (SavingsLogo.tsx: el logotipo «Savings. by BiVelio» y
 * el isotipo «S», con sus copias WebP al tamaño justo). Desde el 09-12-2026
 * las páginas públicas, el acceso y el panel llevaban ya el logotipo de
 * UnTwice, texto y SVG en línea; quedaba en dos sitios: la cabecera de las
 * rutas de cuenta y el pie de la 404 bajo /dashboard, que el CEO vio en el
 * panel: «corrígelo todo y readáptala a lo nuevo». Ahora:
 *  - el componente y sus copias WebP no existen;
 *  - ningún fichero de la app lo importa ni nombra sus imágenes;
 *  - los dos PNG de origen siguen publicados en public/brand/ con su nombre de
 *    siempre, por si algo de fuera los enlaza (nada de este repositorio lo
 *    hace), igual que los favicons viejos (app/layout.tsx).
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const AQUI = dirname(fileURLToPath(import.meta.url));
const WEB = join(AQUI, "..", "..");
const leer = (...p: string[]) => readFileSync(join(WEB, ...p), "utf8");
const sinComentarios = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");
const CSS = sinComentarios(leer("app", "globals.css"));
// Las reglas de la cáscara del panel y del marco de acceso viven en sus hojas
// (perf/movil-css): cada caso lee la hoja donde está SU regla.
const CSS_PANEL = sinComentarios(leer("app", "[locale]", "dashboard", "panel.css"));
const CSS_ACCESO = sinComentarios(leer("app", "components", "acceso", "acceso.css"));

/** Los ficheros de código de la app (sin pruebas). */
function fuentes(): string[] {
  const raices = ["app", "lib", "i18n"];
  return raices.flatMap((r) =>
    (readdirSync(join(WEB, r), { recursive: true }) as string[])
      .filter((p) => /\.(tsx?|mjs|css)$/.test(p) && !/\.test\.tsx?$/.test(p))
      .map((p) => join(r, p)),
  );
}

describe("el logo de Savings ya no está", () => {
  it("el componente y sus copias al tamaño justo no existen", () => {
    expect(existsSync(join(AQUI, "SavingsLogo.tsx"))).toBe(false);
    const copias = readdirSync(join(WEB, "public", "brand")).filter((f) => /^savings-(?:logo|mark)-\d+\.webp$/.test(f));
    expect(copias).toEqual([]);
  });

  it("ningún fichero de la app lo importa, lo pinta ni nombra sus imágenes", () => {
    const usan = fuentes().filter((f) => /SavingsLogo|savings-(?:logo|mark)\b|nav-logo-(?:full|mark)/.test(sinComentarios(leer(f))));
    expect(usan).toEqual([]);
    expect(CSS).not.toMatch(/\.savings-logo\b|\.nav-logo-(?:full|mark)\b/);
  });

  it("ninguna marca accesible dice «Savings by BiVelio»", () => {
    const dicen = fuentes().filter((f) => /Savings by BiVelio/.test(leer(f)));
    expect(dicen).toEqual([]);
  });

  it("los PNG de origen siguen publicados con su nombre (enlaces de fuera)", () => {
    for (const ruta of ["/brand/savings-logo.png", "/brand/savings-mark.png"]) expect(existsSync(join(WEB, "public", ruta)), ruta).toBe(true);
  });
});

describe("las marcas que lo sustituyeron no son mapas de bits", () => {
  it("los <source> de un <picture style=\"display:contents\"> no cuentan como hijos del contenedor", () => {
    // Sin esta regla, Chrome hace bloque cada <source> y, en un padre flex,
    // cada uno suma su `gap`.
    expect(CSS).toMatch(/(?:^|\n)picture > source \{ display: none; \}/);
  });

  it("cabecera: «UnTwice.» en todas las rutas que la pintan, sin mapa de bits", () => {
    const nav = leer("app", "components", "NavBar.tsx");
    expect(nav).toContain('<Link href="/" className="nav-brand ut-marca" aria-label={NOMBRE_DEL_LOGO}>');
    expect(nav.match(/<UnTwiceLogo id="nav" \/>/g)).toHaveLength(1);
    expect(nav).not.toMatch(/<SavingsLogo\b|<img\b|<picture\b/);
  });

  it("pie: el logotipo de UnTwice, una sola vez, y ningún mapa de bits de logo", () => {
    const pie = leer("app", "components", "Footer.tsx");
    expect(pie.match(/<UnTwiceLogo id="pie" \/>/g)).toHaveLength(1);
    expect(pie).not.toMatch(/<SavingsLogo\b|<img\b|<picture\b/);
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
    const cabecera = leer("app", "components", "acceso", "CabeceraDeAcceso.tsx");
    expect(cabecera).toContain('<UnTwiceLogo id="acceso" />');
    expect(cabecera).not.toMatch(/<SavingsLogo\b|<img\b|<picture\b/);
    const marco = leer("app", "components", "acceso", "AccesoShell.tsx");
    expect(marco).not.toMatch(/UnTwiceLogo|SavingsLogo|auth-brand/);
    expect(CSS_ACCESO).not.toMatch(/\.auth-brand\b/);
  });

  it("el recibo y la invitación tampoco piden ninguno", () => {
    // El sello del recibo es, desde el nivel 3, el dibujo de la ruta de UnTwice
    // (SVG en línea, con un id de degradado por recibo).
    const recibo = leer("app", "components", "ui", "Recibo.tsx");
    expect(recibo).toContain('<UnTwiceRuta id={`recibo-${sello}`} className="recibo-sello" />');
    expect(recibo).not.toMatch(/<img\b|<picture\b|srcSetDelLogo/);
    // La invitación ya no pinta el isotipo de Savings: su escena es la del
    // castillo, como el resto del acceso (propuesta «castillo», 10-12-2026).
    const invitacion = leer("app", "[locale]", "invitacion", "[token]", "AceptarInvitacion.tsx");
    expect(invitacion).not.toMatch(/savings-mark|srcSetDelLogo|<img\b/);
  });
});
