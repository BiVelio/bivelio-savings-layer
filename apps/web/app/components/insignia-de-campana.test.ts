import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { plataforma } from "@/lib/plataformas-de-lanzamiento";

import { InsigniaDeCampana, InsigniaPeerlist } from "./InsigniaDeCampana";
import {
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
/** El texto alternativo llega del servidor, ya traducido (`landing.thanks.badgeAlt`). */
const ALT = "UnTwice (antes BiVelio Savings Layer), proyecto n.º 1 de la semana en Peerlist";

const peerlist = (lugar: LugarInsignia, inicial: Variante) => renderToString(createElement(InsigniaPeerlist, { lugar, inicial, nuevaPestana: NUEVA, alt: ALT }));
const hueco = (lugar: LugarInsignia, inicial: Variante) => renderToString(createElement(InsigniaDeCampana, { lugar, inicial, nuevaPestana: NUEVA, altPeerlist: ALT }));

describe("cuándo va cada insignia", () => {
  // 6-12-2026 (decisión del dueño): la de Peerlist se queda sin fecha de fin,
  // «hasta que te diga que la quites». La franja sí acaba en FIN_CAMPANA.
  it("Peerlist: en el héroe y en el pie desde el 30-11 00:00Z, sin fecha de fin", () => {
    for (const lugar of LUGARES_INSIGNIA) {
      expect(VARIANTES.map((v) => tocaInsignia(lugar, v, "peerlist"))).toEqual([false, false, true, true]);
      expect(tocaInsignia(lugar, elegirVariante(INICIO_PEERLIST - 1), "peerlist")).toBe(false);
      expect(tocaInsignia(lugar, elegirVariante(INICIO_PEERLIST), "peerlist")).toBe(true);
      expect(tocaInsignia(lugar, elegirVariante(FIN_CAMPANA - 1), "peerlist")).toBe(true);
      expect(tocaInsignia(lugar, elegirVariante(FIN_CAMPANA), "peerlist")).toBe(true);
      expect(tocaInsignia(lugar, elegirVariante(FIN_CAMPANA + 365 * DIA), "peerlist")).toBe(true);
    }
    // Sus fechas son las del registro.
    expect([INICIO_PEERLIST, FIN_CAMPANA]).toEqual([plataforma("peerlist")!.desde, plataforma("peerlist")!.hasta]);
  });

  it("en cada sitio y en cada ventana, como mucho UNA: comparten el hueco", () => {
    const quien = (lugar: LugarInsignia, v: Variante) => INSIGNIAS.filter((de) => tocaInsignia(lugar, v, de));
    expect(VARIANTES.map((v) => quien("heroe", v))).toEqual([[], ["product-hunt"], ["peerlist"], ["peerlist"]]);
    expect(VARIANTES.map((v) => quien("pie", v))).toEqual([[], ["product-hunt"], ["peerlist"], ["peerlist"]]);
  });

  it("qué puede llegar a enseñar una página según su build", () => {
    for (const lugar of LUGARES_INSIGNIA) {
      expect(insigniaAlcanzable(lugar, "aviso", "peerlist")).toBe(true);
      expect(insigniaAlcanzable(lugar, "en-vivo", "peerlist")).toBe(true);
      expect(insigniaAlcanzable(lugar, "peerlist", "peerlist")).toBe(true);
      expect(insigniaAlcanzable(lugar, "bivelio", "peerlist")).toBe(true);
    }
  });
});

describe("la insignia es la oficial de Peerlist, tal cual", () => {
  it("la del registro; la clara en el héroe (marfil) y la oscura en el pie", () => {
    expect(INSIGNIA_PEERLIST).toBe(plataforma("peerlist")!.insigniaEnVivo);
    expect(TEMA_PEERLIST).toEqual({ heroe: "claro", pie: "oscuro" });
    expect(INSIGNIA_PEERLIST.claro).toMatch(/project-week-rank-one-light\.svg$/);
    expect(INSIGNIA_PEERLIST.oscuro).toMatch(/project-week-rank-one-dark\.svg$/);
    expect([INSIGNIA_PEERLIST.width, INSIGNIA_PEERLIST.height]).toEqual([271, 64]);
  });
});

describe("el HTML del servidor de la de Peerlist", () => {
  it("en su ventana: el enlace con la imagen de Peerlist, en diferido, de baja prioridad y con su hueco de 271×64", () => {
    for (const lugar of LUGARES_INSIGNIA) {
      const html = peerlist(lugar, "peerlist");
      const src = lugar === "heroe" ? INSIGNIA_PEERLIST.claro : INSIGNIA_PEERLIST.oscuro;
      expect(html).toContain(`class="pl-insignia" data-pl="${lugar}"`);
      expect(html).toContain(`href="${INSIGNIA_PEERLIST.href}"`);
      expect(html).toContain('target="_blank" rel="noopener noreferrer"');
      expect(html).toContain(`src="${amp(src)}"`);
      expect(html).toContain('width="271" height="64"');
      // El alt, el que da la página en su idioma; ya no se marca como inglés.
      expect(html).toContain(`alt="${ALT}"`);
      expect(html).not.toContain('lang="en"');
      // ~100 KB por SVG: SIEMPRE en diferido, también en el héroe, y sin <link rel="preload">.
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
    expect(peerlist("heroe", "peerlist")).not.toContain("rank-one-dark");
    expect(peerlist("pie", "peerlist")).not.toContain("rank-one-light");
  });

  it("en un build de antes del 30-11: un hueco vacío y escondido, SIN imagen (no se pide)", () => {
    for (const lugar of LUGARES_INSIGNIA) {
      for (const inicial of ["aviso", "en-vivo"] as const) {
        const html = peerlist(lugar, inicial);
        expect(html).toBe(`<span class="pl-insignia" data-pl-espera="${lugar}" aria-hidden="true"></span>`);
        expect(html).not.toContain("<img");
        expect(html).not.toContain("cloudfront.net");
      }
    }
  });

  it("después de la campaña: sigue igual, con su imagen y su tema", () => {
    for (const lugar of LUGARES_INSIGNIA) expect(peerlist(lugar, "bivelio")).toBe(peerlist(lugar, "peerlist"));
  });
});

describe("el texto alternativo de la insignia de Peerlist, en el idioma de la página", () => {
  // Auditoría de remates (12-12-2026): el alt iba en inglés en los doce idiomas
  // (también en la 404 de cada uno, en el pie). Ahora es del catálogo.
  const IDIOMAS = ["ca", "de", "en", "es", "fr", "id", "it", "nl", "pl", "pt", "tr", "vi"] as const;
  const altDe = (loc: string) =>
    (JSON.parse(leer(`messages/${loc}.json`)) as { landing: { thanks: { badgeAlt?: string } } }).landing.thanks.badgeAlt;

  it("está en los 12 idiomas, dice el nombre de hoy, el anterior y Peerlist, y fuera del inglés no es el inglés", () => {
    const en = altDe("en");
    expect(en).toBe("UnTwice (formerly BiVelio Savings Layer) — #1 Project of the Week on Peerlist");
    for (const loc of IDIOMAS) {
      const alt = altDe(loc);
      expect(alt?.trim().length, loc).toBeGreaterThan(20);
      expect(alt, loc).toMatch(/^UnTwice \(.+ BiVelio Savings Layer\)/);
      expect(alt, loc).toContain("Peerlist");
      if (loc !== "en") expect(alt, loc).not.toBe(en);
    }
  });

  it("la imagen lleva el alt que le pasa la página, sin `lang=\"en\"`", () => {
    for (const lugar of LUGARES_INSIGNIA) {
      const html = hueco(lugar, "bivelio");
      expect(html).toContain(`alt="${ALT}"`);
      expect(html).not.toMatch(/<img[^>]*\slang=/);
    }
    const fuente = leer("app/components/InsigniaDeCampana.tsx").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(fuente).toContain("alt={alt}");
    expect(fuente).not.toMatch(/\.alt\b/);
  });
});

describe("el hueco de campaña: una imagen como mucho, la que toca", () => {
  const imagenes = (html: string) => [...html.matchAll(/<img [^>]*src="([^"]+)"/g)].map((m) => m[1]!.replace(/&amp;/g, "&"));

  it("héroe: Product Hunt del 22 al 30-11; desde el 30-11, Peerlist (clara), sin fecha de fin", () => {
    expect(imagenes(hueco("heroe", "aviso"))).toEqual([]);
    expect(imagenes(hueco("heroe", "en-vivo"))).toEqual([INSIGNIA_PH.src]);
    expect(imagenes(hueco("heroe", "peerlist"))).toEqual([INSIGNIA_PEERLIST.claro]);
    expect(imagenes(hueco("heroe", "bivelio"))).toEqual([INSIGNIA_PEERLIST.claro]);
  });

  it("pie: Product Hunt del 22 al 30-11; desde el 30-11, Peerlist (oscura), sin fecha de fin", () => {
    expect(imagenes(hueco("pie", "aviso"))).toEqual([]);
    expect(imagenes(hueco("pie", "en-vivo"))).toEqual([INSIGNIA_PH.src]);
    expect(imagenes(hueco("pie", "peerlist"))).toEqual([INSIGNIA_PEERLIST.oscuro]);
    expect(imagenes(hueco("pie", "bivelio"))).toEqual([INSIGNIA_PEERLIST.oscuro]);
    // La de Product Hunt ya no vuelve: ni imagen ni hueco esperando.
    for (const v of ["peerlist", "bivelio"] as const) expect(hueco("pie", v)).not.toContain("ph-insignia");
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

  it("de Peerlist a después de la campaña (un build de la campaña, abierto después del 6-12): nada que cambiar, no hay guion", () => {
    expect(hojaDeInsignia("peerlist", "peerlist", "bivelio")).toBe("");
    expect(hojaDelGuion("peerlist", "bivelio")).toBe("");
    expect(guionPrevio("peerlist")).toBeNull();
  });

  it("los huecos que enseña el guion son los que pinta el servidor", () => {
    for (const lugar of LUGARES_INSIGNIA) {
      expect(hueco(lugar, "en-vivo")).toContain(`data-pl-espera="${lugar}"`);
      expect(hojaDelGuion("en-vivo", "peerlist")).toContain(`.pl-insignia[data-pl-espera="${lugar}"]{display:block}`);
      expect(hueco(lugar, "peerlist")).toContain(`data-pl="${lugar}"`);
      expect(hueco(lugar, "bivelio")).toContain(`data-pl="${lugar}"`);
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
    // El hueco, a la medida de la insignia del registro (271×64 desde el 7-12).
    const { width: an, height: al } = INSIGNIA_PEERLIST;
    expect(regla).toMatch(new RegExp(`(^|[^-])width:\\s*${an}px`));
    expect(regla).toMatch(/max-width:\s*100%/);
    expect(regla).toMatch(new RegExp(`aspect-ratio:\\s*${an} / ${al}`));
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
    expect(portada).toContain('<InsigniaDeCampana lugar="heroe" inicial={ventanaPh} nuevaPestana={tn("newTab")} altPeerlist={t("thanks.badgeAlt")} />');
    expect(pie).toContain('<InsigniaDeCampana lugar="pie" inicial={elegirVariante(Date.now())} nuevaPestana={tn("newTab")} altPeerlist={t("thanks.badgeAlt")} />');
    // `t` es el espacio `landing` en los dos.
    for (const f of [portada, pie]) expect(f).toContain('const t = await getTranslations("landing");');
    for (const f of [portada, pie]) {
      expect(f).not.toMatch(/<InsigniaProductHunt|<InsigniaPeerlist/);
      expect(f.match(/<InsigniaDeCampana/g)).toHaveLength(1);
    }
  });
});
