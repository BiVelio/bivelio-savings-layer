import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator, type AbstractIntlMessages } from "next-intl";
import { describe, expect, it, vi } from "vitest";

import { GUIAS } from "@/app/[locale]/guides/lista";
import { rutaParaVercel } from "@/lib/medicion/eventos";
import { RUTAS_CON_GOOGLE_ADS } from "@/lib/medicion/google-ads";
import { RUTAS_CON_AVISO_BAJO_EL_HEROE, lugarDelAviso, type LugarDelAviso } from "./lugar-del-aviso";

/**
 * EL AVISO DE COOKIES VA BAJO EL HÉROE, NO BAJO LA CABECERA (pedido del CEO,
 * 30-11: «coloca los cookies debajo de la zona hero y no en el nav bar»).
 *
 * Lo que se fija aquí:
 *  - En cada ruta manda UN aviso: el de la página (bajo su héroe) en
 *    RUTAS_CON_AVISO_BAJO_EL_HEROE, el del layout (bajo la cabecera) en las
 *    demás. Se renderizan los dos como los pinta el servidor —y como hidrata el
 *    navegador, con el estado `pendiente`— para varias rutas.
 *  - Cada página de esa lista lo pinta JUSTO tras su héroe, y ninguna otra lo
 *    pinta.
 *  - La confirmación del alta (sin héroe) lo sigue teniendo bajo la cabecera.
 *  - /login y /signup lo tienen bajo la tarjeta del formulario (lugar
 *    `acceso`, lo pinta AccesoShell; solo sale en app.untwice.com:
 *    aviso-en-el-acceso.test.ts).
 */

const APP_WEB = fileURLToPath(new URL("../../", import.meta.url));
const leer = (f: string) => readFileSync(join(APP_WEB, f), "utf8");

const estado = vi.hoisted(() => ({ pathname: "/es", locale: "es", messages: {} as Record<string, unknown> }));
vi.mock("next/navigation", () => ({ usePathname: () => estado.pathname }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children }: { href: string; children: ReactNode }) => createElement("a", { href }, children),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: async (ns: string | { namespace: string }) =>
    createTranslator({
      locale: estado.locale,
      messages: estado.messages as AbstractIntlMessages,
      namespace: (typeof ns === "string" ? ns : ns.namespace) as never,
    }),
}));

const { AvisoCookies } = await import("@/app/components/AvisoCookies");
const { AvisoCookiesBajoElHeroe } = await import("@/app/components/AvisoCookiesBajoElHeroe");

const TEXTOS = { titulo: "T", cuerpo: "C", cuerpoCorto: "c", aceptar: "A", rechazar: "R", privacidad: "P" };
function pintar(pathname: string, lugar: LugarDelAviso): string {
  estado.pathname = pathname;
  return renderToStaticMarkup(createElement(AvisoCookies, { textos: TEXTOS, idContenido: "contenido", lugar }));
}

describe("dónde va el aviso", () => {
  it("las páginas con el aviso bajo el héroe son páginas con Google Ads; la confirmación del alta, no (no tiene héroe)", () => {
    for (const r of RUTAS_CON_AVISO_BAJO_EL_HEROE) expect(RUTAS_CON_GOOGLE_ADS as readonly string[], r).toContain(r);
    const resto = RUTAS_CON_GOOGLE_ADS.filter((r) => !(RUTAS_CON_AVISO_BAJO_EL_HEROE as readonly string[]).includes(r));
    expect(resto).toEqual(["/[locale]/signup/success"]);
    expect(lugarDelAviso("/[locale]/signup/success")).toBe("cabecera");
    for (const r of RUTAS_CON_AVISO_BAJO_EL_HEROE) expect(lugarDelAviso(r), r).toBe("heroe");
  });

  it("las rutas reales, en todos los idiomas, caen en su lugar; un 404 o una página sin anuncios, bajo la cabecera", () => {
    const slug = GUIAS[0]!.slug;
    for (const l of ["es", "en", "de", "vi"]) {
      for (const camino of ["", "/how-it-works", "/pricing", "/benchmarks", "/paper", "/privacy", "/migrate-to-0.5", "/guides", `/guides/${slug}`]) {
        expect(lugarDelAviso(rutaParaVercel(`/${l}${camino}`).route), `/${l}${camino}`).toBe("heroe");
      }
      for (const camino of ["/signup/success", "/dashboard", "/reset-password", "/invitacion/abc", "/no-existe", "/guides/no-existe"]) {
        expect(lugarDelAviso(rutaParaVercel(`/${l}${camino}`).route), `/${l}${camino}`).toBe("cabecera");
      }
      for (const camino of ["/signup", "/login"]) {
        expect(lugarDelAviso(rutaParaVercel(`/${l}${camino}`).route), `/${l}${camino}`).toBe("acceso");
      }
    }
  });

  it("en cada ruta pinta un solo aviso, el de su lugar (lo mismo en el servidor que al hidratar)", () => {
    const slug = GUIAS[0]!.slug;
    for (const ruta of ["/es", "/en", "/de/pricing", "/es/how-it-works", "/es/benchmarks", "/es/paper", "/es/privacy", "/es/migrate-to-0.5", "/es/guides", `/es/guides/${slug}`]) {
      expect(pintar(ruta, "cabecera"), ruta).toBe("");
      expect(pintar(ruta, "acceso"), ruta).toBe("");
      const html = pintar(ruta, "heroe");
      expect(html, ruta).toMatch(/^<div role="region" class="aviso-cookies" data-lugar="heroe" aria-labelledby="[^"]+" tabindex="-1">/);
    }
    expect(pintar("/es/signup/success", "heroe")).toBe("");
    expect(pintar("/es/signup/success", "acceso")).toBe("");
    expect(pintar("/es/signup/success", "cabecera")).toMatch(/^<div role="region" class="aviso-cookies" data-lugar="cabecera"/);
    // Sin Google Ads no hay nada que preguntar (solo sale al reabrirlo).
    for (const ruta of ["/es/no-existe", "/es/dashboard", "/es/reset-password"]) {
      expect(pintar(ruta, "cabecera") + pintar(ruta, "heroe") + pintar(ruta, "acceso"), ruta).toBe("");
    }
    // En /login y /signup, ni bajo la cabecera ni bajo un héroe: bajo la
    // tarjeta, y en el HTML del servidor escondido hasta saber el host (solo
    // se ve en app.untwice.com).
    for (const ruta of ["/es/signup", "/es/login"]) {
      expect(pintar(ruta, "cabecera") + pintar(ruta, "heroe"), ruta).toBe("");
      expect(pintar(ruta, "acceso"), ruta).toMatch(/^<div role="region" class="aviso-cookies" data-lugar="acceso" [^>]*data-host-por-saber="">/);
    }
  });

  it("el aviso de la página lleva los textos del catálogo, en el idioma de la página", async () => {
    for (const l of ["es", "de"]) {
      estado.locale = l;
      estado.messages = JSON.parse(leer(`messages/${l}.json`)) as Record<string, unknown>;
      estado.pathname = `/${l}`;
      const textos = (estado.messages.cookieBanner ?? {}) as Record<string, string>;
      const html = renderToStaticMarkup(await AvisoCookiesBajoElHeroe());
      expect(html).toContain('data-lugar="heroe"');
      for (const k of ["title", "accept", "reject", "privacy"]) expect(html, `${l} ${k}`).toContain(textos[k]!);
    }
  });

  it("solo escucha «Ajustes de cookies» el aviso que manda en la ruta", () => {
    const src = leer("app/components/AvisoCookies.tsx");
    expect(src).toContain("const manda = lugarDelAviso(ruta) === lugar;");
    expect(src).toMatch(/useEffect\(\(\) => \{\s*if \(!manda\) return;[^]*addEventListener\(EVENTO_ABRIR_AVISO, abrir\);[^]*\}, \[manda\]\);/);
    expect(src).toContain("const visible = manda && (reabierto ||");
    // Al reabrirlo se enfoca y la página va hasta él (desde el pie, sube).
    expect(src).toMatch(/focus\(\{ preventScroll: true \}\);\s*seccion\.current\?\.scrollIntoView\(\{ block: "nearest" \}\);/);
    // Un <div role="region">, no un <section>: las reglas de `.lp section` no le tocan.
    expect(src).not.toContain("<section");
    // Elegido en la primera visita bajo el héroe, el foco sigue en lo que venía tras él.
    expect(src).toContain('if (lugar === "heroe" && siguiente instanceof HTMLElement) enfocarSinSaltar(siguiente);');
    // Y bajo la tarjeta del acceso, en lo que viene tras él (el pie).
    expect(src).toContain('else if (lugar === "acceso" && siguiente instanceof HTMLElement) enfocarSinSaltar(siguiente);');
  });
});

describe("cada página con héroe lo pinta justo tras él", () => {
  /** Lo que sigue a `desde` en el fuente, sin espacios ni comentarios JSX. */
  const loQueSigue = (src: string, desde: number) => src.slice(desde).replace(/^(\s|\{\/\*[^]*?\*\/\})+/, "").slice(0, 40);
  const tras = (src: string, ancla: string, cierre: string) => {
    const a = src.indexOf(ancla);
    expect(a, ancla).toBeGreaterThan(-1);
    const c = src.indexOf(cierre, a);
    expect(c, cierre).toBeGreaterThan(-1);
    return loQueSigue(src, c + cierre.length);
  };
  const ficheroDe = (ruta: string) => `app${ruta}/page.tsx`;

  for (const ruta of RUTAS_CON_AVISO_BAJO_EL_HEROE) {
    it(ruta, () => {
      const src = leer(ficheroDe(ruta));
      if (ruta === "/[locale]") {
        expect(tras(src, '<section className="hero hero-panel"', "</section>")).toMatch(/^<AvisoCookiesBajoElHeroe \/>/);
      } else if (ruta === "/[locale]/privacy") {
        expect(tras(src, 'className="terms-hero priv-hero"', "</GridBackground>")).toMatch(/^<AvisoCookiesBajoElHeroe \/>/);
      } else if (ruta === "/[locale]/benchmarks") {
        // El héroe lo pinta BancoPublico, que deja un hueco justo tras él.
        expect(src).toContain("trasElHeroe={<AvisoCookiesBajoElHeroe />}");
        expect(tras(leer("app/components/BancoPublico.tsx"), "<HeroeDeCampana", "</HeroeDeCampana>")).toMatch(/^\{trasElHeroe\}/);
      } else {
        expect(tras(src, "<HeroeDeCampana", "</HeroeDeCampana>")).toMatch(/^<AvisoCookiesBajoElHeroe \/>/);
      }
      expect(src.match(/<AvisoCookiesBajoElHeroe \/>/g)).toHaveLength(1);
    });
  }

  it("ninguna otra página lo pinta (si no, saldrían dos o ninguno)", () => {
    const con: string[] = [];
    const recorrer = (dir: string) => {
      for (const n of readdirSync(dir)) {
        const p = join(dir, n);
        if (statSync(p).isDirectory()) recorrer(p);
        else if (p.endsWith(".tsx") && readFileSync(p, "utf8").includes("<AvisoCookiesBajoElHeroe")) con.push(relative(APP_WEB, p));
      }
    };
    recorrer(join(APP_WEB, "app"));
    expect(con.sort()).toEqual(RUTAS_CON_AVISO_BAJO_EL_HEROE.map(ficheroDe).sort());
  });

  it("el layout pinta el suyo bajo la cabecera, solo para su lugar", () => {
    const layout = leer("app/[locale]/layout.tsx");
    expect(layout).toContain('<AvisoCookies lugar="cabecera" textos={textosDelAviso(tc)} idContenido={ID_DEL_CONTENIDO} />');
    expect(leer("app/components/AvisoCookiesBajoElHeroe.tsx")).toContain('<AvisoCookies lugar="heroe"');
  });

  it("la hoja: tarjeta en el flujo, sin filete doble en las páginas de documento, y no se imprime", () => {
    const css = leer("app/globals.css");
    const bloque = css.slice(css.indexOf("/* ==== AVISO DE COOKIES"), css.indexOf("/* ==== FIN AVISO DE COOKIES"));
    expect(bloque).toMatch(/\.aviso-cookies\[data-lugar="heroe"\] \{[^}]*margin-block:[^}]*border: 1px solid var\(--line\);[^}]*\}/);
    expect(bloque).toContain(".lp.terms-page.doc-page .heroe-campana + .aviso-cookies + .doc-grid { border-top: 0; }");
    expect(bloque).toContain("[data-tras-aviso-cookies]:focus { outline: none; }");
    expect(bloque).toMatch(/@media print \{ \.aviso-cookies \{ display: none !important; \} \}/);
  });
});
