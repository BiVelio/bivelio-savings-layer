import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { plataforma } from "@/lib/plataformas-de-lanzamiento";

import { InsigniaDeCampana, InsigniaPeerlist } from "./InsigniaDeCampana";
import {
  CLAVE_HOJA_PREVIA,
  FIN_CAMPANA,
  INICIO_PEERLIST,
  INSIGNIAS,
  INSIGNIA_PEERLIST,
  INSIGNIA_PH,
  LUGARES_INSIGNIA,
  TEMA_PEERLIST,
  VARIANTES,
  elegirVariante,
  guionPrevio,
  hojaDeInsignia,
  hojaDelGuion,
  insigniaAlcanzable,
  tocaInsignia,
  type LugarInsignia,
  type Variante,
} from "./franja-lanzamiento";

/**
 * EL HUECO DE LA INSIGNIA DE CAMPAÑA (30-11-2026, lanzamiento en Peerlist).
 *
 * Decisión del dueño de ese día: «la barra encima del navbar, el embedding en
 * la zona hero y en el footer», con la insignia clara y la oscura. Aquí: la de
 * Peerlist entra en el MISMO hueco que la de Product Hunt (la clara en el
 * héroe, la oscura en el pie) del 30-11 al 6-12; después, en el pie vuelve la
 * de Product Hunt. Funciona en páginas estáticas con el mismo mecanismo que la
 * de Product Hunt (ventana del build + guion previo con hoja construida).
 */

const DIA = 24 * 60 * 60 * 1000;
const WEB = fileURLToPath(new URL("../../", import.meta.url));
const leer = (ruta: string) => readFileSync(`${WEB}${ruta}`, "utf8");
const amp = (s: string) => s.replace(/&/g, "&amp;");
const NUEVA = "(opens in a new tab)";

const peerlist = (lugar: LugarInsignia, inicial: Variante) => renderToString(createElement(InsigniaPeerlist, { lugar, inicial, nuevaPestana: NUEVA }));
const hueco = (lugar: LugarInsignia, inicial: Variante) => renderToString(createElement(InsigniaDeCampana, { lugar, inicial, nuevaPestana: NUEVA }));

describe("cuándo va cada insignia", () => {
  it("Peerlist: en el héroe y en el pie, solo en su ventana (30-11 00:00Z → 6-12 08:00Z)", () => {
    for (const lugar of LUGARES_INSIGNIA) {
      expect(VARIANTES.map((v) => tocaInsignia(lugar, v, "peerlist"))).toEqual([false, false, true, false]);
      expect(tocaInsignia(lugar, elegirVariante(INICIO_PEERLIST - 1), "peerlist")).toBe(false);
      expect(tocaInsignia(lugar, elegirVariante(INICIO_PEERLIST), "peerlist")).toBe(true);
      expect(tocaInsignia(lugar, elegirVariante(FIN_CAMPANA - 1), "peerlist")).toBe(true);
      expect(tocaInsignia(lugar, elegirVariante(FIN_CAMPANA), "peerlist")).toBe(false);
    }
    // Sus fechas son las del registro.
    expect([INICIO_PEERLIST, FIN_CAMPANA]).toEqual([plataforma("peerlist")!.desde, plataforma("peerlist")!.hasta]);
  });

  it("en cada sitio y en cada ventana, como mucho UNA: comparten el hueco", () => {
    const quien = (lugar: LugarInsignia, v: Variante) => INSIGNIAS.filter((de) => tocaInsignia(lugar, v, de));
    expect(VARIANTES.map((v) => quien("heroe", v))).toEqual([[], ["product-hunt"], ["peerlist"], []]);
    expect(VARIANTES.map((v) => quien("pie", v))).toEqual([[], ["product-hunt"], ["peerlist"], ["product-hunt"]]);
  });

  it("qué puede llegar a enseñar una página según su build", () => {
    for (const lugar of LUGARES_INSIGNIA) {
      expect(insigniaAlcanzable(lugar, "aviso", "peerlist")).toBe(true);
      expect(insigniaAlcanzable(lugar, "en-vivo", "peerlist")).toBe(true);
      expect(insigniaAlcanzable(lugar, "peerlist", "peerlist")).toBe(true);
      expect(insigniaAlcanzable(lugar, "bivelio", "peerlist")).toBe(false);
    }
  });
});

describe("la insignia es la oficial de Peerlist, tal cual", () => {
  it("la del registro; la clara en el héroe (marfil) y la oscura en el pie", () => {
    expect(INSIGNIA_PEERLIST).toBe(plataforma("peerlist")!.insigniaEnVivo);
    expect(TEMA_PEERLIST).toEqual({ heroe: "claro", pie: "oscuro" });
    expect(INSIGNIA_PEERLIST.claro).toContain("theme=light");
    expect(INSIGNIA_PEERLIST.oscuro).toContain("theme=dark");
    expect([INSIGNIA_PEERLIST.width, INSIGNIA_PEERLIST.height]).toEqual([296, 72]);
  });
});

describe("el HTML del servidor de la de Peerlist", () => {
  it("en su ventana: el enlace con la imagen viva, en diferido, de baja prioridad y con su hueco de 296×72", () => {
    for (const lugar of LUGARES_INSIGNIA) {
      const html = peerlist(lugar, "peerlist");
      const src = lugar === "heroe" ? INSIGNIA_PEERLIST.claro : INSIGNIA_PEERLIST.oscuro;
      expect(html).toContain(`class="pl-insignia" data-pl="${lugar}"`);
      expect(html).toContain(`href="${INSIGNIA_PEERLIST.href}"`);
      expect(html).toContain('target="_blank" rel="noopener noreferrer"');
      expect(html).toContain(`src="${amp(src)}"`);
      expect(html).toContain('width="296" height="72"');
      expect(html).toContain('alt="BiVelio Savings Layer"');
      expect(html).toContain('lang="en"');
      // ~1,4 MB por SVG: SIEMPRE en diferido, también en el héroe, y sin <link rel="preload">.
      expect(html).toContain('loading="lazy"');
      expect(html).toContain('decoding="async"');
      expect(html).toContain('fetchPriority="low"');
      expect(html).not.toContain("<link");
      expect(html).toContain('referrerPolicy="strict-origin-when-cross-origin"');
      expect(html).not.toContain("data-oculta");
      expect(html).toMatch(/<span class="sr-only"> (<!-- -->)?\(opens in a new tab\)<\/span><\/a>$/);
      expect(html.match(/<img/g)).toHaveLength(1);
    }
    // Cada sitio, su tema.
    expect(peerlist("heroe", "peerlist")).not.toContain("theme=dark");
    expect(peerlist("pie", "peerlist")).not.toContain("theme=light");
  });

  it("en un build de antes del 30-11: un hueco vacío y escondido, SIN imagen (no se pide)", () => {
    for (const lugar of LUGARES_INSIGNIA) {
      for (const inicial of ["aviso", "en-vivo"] as const) {
        const html = peerlist(lugar, inicial);
        expect(html).toBe(`<span class="pl-insignia" data-pl-espera="${lugar}" aria-hidden="true"></span>`);
        expect(html).not.toContain("peerlist.io");
      }
    }
  });

  it("después de la campaña: nada", () => {
    for (const lugar of LUGARES_INSIGNIA) expect(peerlist(lugar, "bivelio")).toBe("");
  });
});

describe("el hueco de campaña: una imagen como mucho, la que toca", () => {
  const imagenes = (html: string) => [...html.matchAll(/<img [^>]*src="([^"]+)"/g)].map((m) => m[1]!.replace(/&amp;/g, "&"));

  it("héroe: Product Hunt del 22 al 30-11, Peerlist (clara) hasta el 6-12, después nada", () => {
    expect(imagenes(hueco("heroe", "aviso"))).toEqual([]);
    expect(imagenes(hueco("heroe", "en-vivo"))).toEqual([INSIGNIA_PH.src]);
    expect(imagenes(hueco("heroe", "peerlist"))).toEqual([INSIGNIA_PEERLIST.claro]);
    expect(hueco("heroe", "bivelio")).toBe("");
  });

  it("pie: Product Hunt; del 30-11 al 6-12, Peerlist (oscura); después, Product Hunt otra vez", () => {
    expect(imagenes(hueco("pie", "aviso"))).toEqual([]);
    expect(imagenes(hueco("pie", "en-vivo"))).toEqual([INSIGNIA_PH.src]);
    expect(imagenes(hueco("pie", "peerlist"))).toEqual([INSIGNIA_PEERLIST.oscuro]);
    expect(imagenes(hueco("pie", "bivelio"))).toEqual([INSIGNIA_PH.src]);
    // Durante la de Peerlist, la de Product Hunt deja su hueco esperando, para volver el 6-12.
    expect(hueco("pie", "peerlist")).toContain('<span class="ph-insignia" data-ph-espera="pie" aria-hidden="true"></span>');
  });
});

describe("el guion previo pasa de una a otra antes del primer pintado", () => {
  const ejecutar = (guion: string, ahora: number) => {
    class Hoja {
      css = "";
      replaceSync(css: string) {
        this.css = css;
      }
    }
    const doc = { adoptedStyleSheets: [] as { css: string }[] };
    const win: Record<string, unknown> = {};
    new Function("Date", "document", "CSSStyleSheet", "window", guion)({ now: () => ahora }, doc, Hoja, win);
    return { css: doc.adoptedStyleSheets.map((h) => h.css), win };
  };

  it("de Product Hunt a Peerlist (un build de antes del 30, abierto después): fuera las dos de PH, dentro los huecos de Peerlist", () => {
    expect(hojaDeInsignia("peerlist", "en-vivo", "peerlist")).toBe('.pl-insignia[data-pl-espera="heroe"]{display:block}.pl-insignia[data-pl-espera="pie"]{display:block}');
    const { css } = ejecutar(guionPrevio("en-vivo")!, INICIO_PEERLIST + DIA);
    expect(css).toEqual([hojaDelGuion("en-vivo", "peerlist")]);
    expect(css[0]).toContain('.ph-insignia[data-ph="heroe"]{display:none}');
    expect(css[0]).toContain('.ph-insignia[data-ph="pie"]{display:none}');
    expect(css[0]).toContain('.pl-insignia[data-pl-espera="heroe"]{display:block}');
    expect(css[0]).toContain('.pl-insignia[data-pl-espera="pie"]{display:block}');
  });

  it("de Peerlist al final (un build de hoy, abierto después del 6-12): fuera las de Peerlist y el pie vuelve a Product Hunt", () => {
    expect(hojaDeInsignia("peerlist", "peerlist", "bivelio")).toBe('.pl-insignia[data-pl="heroe"]{display:none}.pl-insignia[data-pl="pie"]{display:none}');
    const guion = guionPrevio("peerlist")!;
    expect(ejecutar(guion, FIN_CAMPANA - 1).css).toEqual([]);
    const { css, win } = ejecutar(guion, FIN_CAMPANA);
    expect(css).toEqual(['.ph-insignia[data-ph-espera="pie"]{display:block}.pl-insignia[data-pl="heroe"]{display:none}.pl-insignia[data-pl="pie"]{display:none}']);
    expect(win[CLAVE_HOJA_PREVIA]).toBeDefined();
  });

  it("los huecos que enseña el guion son los que pinta el servidor", () => {
    for (const lugar of LUGARES_INSIGNIA) {
      expect(hueco(lugar, "en-vivo")).toContain(`data-pl-espera="${lugar}"`);
      expect(hojaDelGuion("en-vivo", "peerlist")).toContain(`.pl-insignia[data-pl-espera="${lugar}"]{display:block}`);
      expect(hueco(lugar, "peerlist")).toContain(`data-pl="${lugar}"`);
      expect(hojaDelGuion("peerlist", "bivelio")).toContain(`.pl-insignia[data-pl="${lugar}"]{display:none}`);
    }
  });
});

describe("la hoja de estilos de la insignia de Peerlist", () => {
  const css = leer("app/globals.css").replace(/\/\*[\s\S]*?\*\//g, "");

  it("el hueco vacío no se pinta y las reglas del guion pesan lo mismo y llegan después: ganan", () => {
    expect(css).toMatch(/\.pl-insignia\[data-pl-espera\]\s*\{\s*display:\s*none;\s*\}/);
    expect(css).toMatch(/\.pl-insignia\s*\{\s*display:\s*block;/);
    expect(css).toMatch(/\.pl-insignia\[data-oculta\]\s*\{\s*visibility:\s*hidden;\s*\}/);
  });

  it("sin saltos y sin desbordar: la proporción reserva el hueco (también vacío) y encoge si no cabe (320–360 px)", () => {
    const regla = css.match(/\.pl-insignia\s*\{([^}]*)\}/)![1]!;
    expect(regla).toMatch(/width:\s*296px/);
    expect(regla).toMatch(/max-width:\s*100%/);
    expect(regla).toMatch(/aspect-ratio:\s*296 \/ 72/);
    expect(css).toMatch(/\.pl-insignia img\s*\{[^}]*width:\s*100%;\s*height:\s*auto;/);
    // En el pie, al ancho de la de Product Hunt: la columna de marca no crece.
    expect(css).toMatch(/\.lp \.ftr-brand > \.pl-insignia\s*\{\s*align-self:\s*flex-start;\s*width:\s*250px;\s*\}/);
    expect(css).toMatch(/\.lp \.hero-panel \.hpanel-copy > \.pl-insignia\s*\{\s*margin-top:/);
  });
});

describe("cómo arranca y dónde está montado", () => {
  it("useVariante arranca con varianteAlMontar y detecta la hidratación con useSyncExternalStore (como la de Product Hunt)", () => {
    const fuente = leer("app/components/InsigniaDeCampana.tsx").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(fuente).toMatch(/useSyncExternalStore\(sinSuscripcion, \(\) => false, \(\) => true\)/);
    expect(fuente).toContain("useState<Variante>(() => varianteAlMontar(inicial, hidratando, Date.now()))");
    expect(fuente).toContain("useState<Variante>(base)");
  });

  it("la portada y el pie montan el hueco de campaña, no una insignia suelta", () => {
    const portada = leer("app/[locale]/page.tsx").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
    const pie = leer("app/components/Footer.tsx").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
    expect(portada).toContain('<InsigniaDeCampana lugar="heroe" inicial={ventanaPh} nuevaPestana={tn("newTab")} />');
    expect(pie).toContain('<InsigniaDeCampana lugar="pie" inicial={elegirVariante(Date.now())} nuevaPestana={tn("newTab")} />');
    for (const f of [portada, pie]) {
      expect(f).not.toMatch(/<InsigniaProductHunt|<InsigniaPeerlist/);
      expect(f.match(/<InsigniaDeCampana/g)).toHaveLength(1);
    }
  });
});
