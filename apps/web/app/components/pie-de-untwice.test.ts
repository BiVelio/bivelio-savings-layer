import { readFileSync } from "node:fs";

import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { HostDelServidor } from "@/lib/hosts/HostDelServidor";
import { ficheroDelSitioPublico, paginaDelSitioPublico } from "@/lib/hosts/reglas";

import { EnlaceAlSitioPublico } from "./EnlaceAlSitioPublico";
import { URL_DE_LINKEDIN, URL_DE_X, URL_DEL_CODIGO } from "./sitio";

// El .tsx puede bajar a `React.createElement`, que Next inyecta y aquí no hay
// (mismo apaño que nvidia-inception.test.ts).
(globalThis as { React?: typeof React }).React = React;

/**
 * EL PIE DE LA APP ES EL DE untwice.com (12-12-2026).
 *
 * El CEO vio en el panel el pie de antes (el logo «S» de Savings, la banda
 * «Mídelo con tu propio tráfico», «BV‑SALA · UnTwice»…) y pidió «corrígelo
 * todo y readáptala a lo nuevo». El pie es ahora el de untwice.com
 * (fuentes/pie/pie.{en,es,ca,fr}.html del repositorio de UnTwice): las mismas
 * columnas, con sus etiquetas y sus destinos, y la banda con su voz. Esto
 * vigila los destinos, el enlace y los textos de los 12 idiomas.
 */
const LOCALES = ["ca", "de", "en", "es", "fr", "id", "it", "nl", "pl", "pt", "tr", "vi"] as const;
type Pie = Record<string, string>;
const pie = (l: string): Pie =>
  (JSON.parse(readFileSync(new URL(`../../messages/${l}.json`, import.meta.url), "utf8")) as { landing: { footer: Pie } }).landing.footer;

describe("los destinos del pie, en untwice.com", () => {
  it("en, es, ca y fr van a su edición; los otros ocho idiomas, a la inglesa", () => {
    for (const l of ["en", "es", "ca", "fr"]) expect(paginaDelSitioPublico(l, "legal/")).toBe(`https://untwice.com/${l}/legal/`);
    for (const l of ["de", "id", "it", "nl", "pl", "pt", "tr", "vi"]) expect(paginaDelSitioPublico(l, "kit/")).toBe("https://untwice.com/en/kit/");
    // La guía de migración, sin barra final, como la sirve untwice.com.
    expect(paginaDelSitioPublico("es", "migrate-to-0.5")).toBe("https://untwice.com/es/migrate-to-0.5");
    expect(paginaDelSitioPublico("es", "/pricing/")).toBe("https://untwice.com/es/pricing/");
    expect(ficheroDelSitioPublico("sitemap.xml")).toBe("https://untwice.com/sitemap.xml");
    expect(ficheroDelSitioPublico("/llms.txt")).toBe("https://untwice.com/llms.txt");
  });

  it("el pie no enlaza ninguna página de savings.bivelio.com ni ninguna ruta propia de producto", () => {
    const fuente = readFileSync(new URL("./Footer.tsx", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    expect(fuente).not.toMatch(/savings\.bivelio\.com/);
    // Las únicas rutas de la app: el logotipo (la portada, que en todos los hosts sale a untwice.com) y el alta.
    expect([...fuente.matchAll(/<Link [^>]*href="([^"]+)"/g)].map((m) => m[1])).toEqual(["/signup", "/"]);
  });

  it("sin «Migrar a la 0.5» (16-12-2026): con el paquete en la 1.2 distraía; la página sigue, la enlazan los README", () => {
    // El pie de untwice.com ya la quitó (UnTwice #40). La ruta, sus redirecciones y
    // las reglas de host de /migrate-to-0.5 no cambian: las vigilan sus propios tests.
    const fuente = readFileSync(new URL("./Footer.tsx", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    expect(fuente).not.toMatch(/migrate-to-0\.5|migrateTo05/);
  });

  it("las redes del pie son las de UnTwice: X, LinkedIn y GitHub, en ese orden (13-12-2026)", () => {
    expect([URL_DE_X, URL_DE_LINKEDIN, URL_DEL_CODIGO]).toEqual([
      "https://x.com/UnTwiceDev",
      "https://www.linkedin.com/company/untwice",
      "https://github.com/BiVelio/bivelio-savings-layer",
    ]);
    const fuente = readFileSync(new URL("./Footer.tsx", import.meta.url), "utf8");
    const redes = fuente.slice(fuente.indexOf("const SOCIALS = ["), fuente.indexOf("] as const;", fuente.indexOf("const SOCIALS = [")));
    expect([...redes.matchAll(/href: (\w+), clave: "([^"]+)", Icon: (\w+)/g)].map((m) => [m[1], m[2], m[3]])).toEqual([
      ["URL_DE_X", "footer.socialX", "XIcon"],
      ["URL_DE_LINKEDIN", "footer.socialLinkedIn", "LinkedInIcon"],
      ["URL_DEL_CODIGO", "footer.socialGitHub", "GitHubIcon"],
    ]);
    // Ni la organización de GitHub ni el LinkedIn de BiVelio: esos son de la empresa.
    expect(fuente).not.toMatch(/linkedin\.com\/company\/bivelio|github\.com\/BiVelio"/);
    expect(fuente).toContain('target="_blank" rel="noopener noreferrer me"');
  });
});

describe("el enlace a untwice.com se abre como los demás enlaces de la app a una página pública", () => {
  const pintar = (host: string | null) =>
    renderToStaticMarkup(
      React.createElement(HostDelServidor, {
        host,
        children: React.createElement(EnlaceAlSitioPublico, { href: "https://untwice.com/es/pricing/", aviso: "(se abre en una pestaña nueva)", children: "Precios" }),
      }),
    );

  it("en app.untwice.com, en otra pestaña y avisándolo (AUTH-M1)", () => {
    expect(pintar("app.untwice.com")).toBe(
      '<a href="https://untwice.com/es/pricing/" target="_blank" rel="noopener">Precios<span class="sr-only"> (se abre en una pestaña nueva)</span></a>',
    );
  });

  it("en cualquier otro host, o sin saberlo (las páginas estáticas), en la misma", () => {
    for (const host of [null, "savings.bivelio.com", "localhost"]) expect(pintar(host)).toBe('<a href="https://untwice.com/es/pricing/">Precios</a>');
  });
});

describe("los textos del pie, en los 12 idiomas", () => {
  const NUEVAS = ["colUntwice", "whatLeaves", "kit", "legalNotice", "sitemap"];

  for (const l of LOCALES) {
    it(`${l}: las claves nuevas, la banda con la voz de untwice.com y nada de Savings fuera del «antes…» del lema`, () => {
      const f = pie(l);
      for (const k of NUEVAS) expect(f[k]?.trim(), `${l} ${k}`).toBeTruthy();
      expect(f.colUntwice).toBe("UnTwice");
      expect("colSavings" in f).toBe(false);
      // «Migrar a la 0.5» salió del pie el 16-12-2026 y su texto con él.
      expect("migrateTo05" in f, l).toBe(false);
      expect(f.benchmarks).toBe("Benchmarks");
      // El chip del motor, como en untwice.com.
      expect(f.badge).toBe("BV‑SALA · by BiVelio");
      // La banda: el alta gratis con Measure, sin «Savings» ni el SavingsReport de antes.
      expect(f.ctaStart).toContain("Measure");
      for (const k of ["ctaTitle", "ctaSub", "ctaStart", "trust"]) expect(f[k], `${l} ${k}`).not.toMatch(/Savings/);
      expect(f.trust).toContain("Apache-2.0");
      for (const [k, v] of Object.entries(f)) {
        if (k !== "tagline") expect(v, `${l} ${k}`).not.toMatch(/Savings/);
        // ICU: un apóstrofo recto delante de `{` o `<` abriría una cita.
        expect(v, `${l} ${k}`).not.toMatch(/'[{<]/);
      }
      // La columna y su primer enlace no se llaman igual.
      expect(f.colLegal).not.toBe(f.legalNotice);
      expect(f.colLegal).not.toBe(f.legalCenter);
    });
  }

  it("en, es, ca y fr dicen lo mismo que el pie de untwice.com", () => {
    expect(pie("en")).toMatchObject({ legalNotice: "Legal notice", whatLeaves: "What leaves your infrastructure", kit: "Brand and press kit", sitemap: "Sitemap" });
    expect(pie("es")).toMatchObject({ legalNotice: "Aviso legal", whatLeaves: "Qué sale de tu infraestructura", kit: "Kit de marca y prensa", sitemap: "Mapa del sitio" });
    expect(pie("ca")).toMatchObject({ legalNotice: "Avís legal", whatLeaves: "Què surt de la teva infraestructura", kit: "Kit de marca i premsa", sitemap: "Mapa del web" });
    expect(pie("fr")).toMatchObject({ legalNotice: "Mentions légales", whatLeaves: "Ce qui sort de votre infrastructure", kit: "Kit de marque et presse", sitemap: "Plan du site", colLegal: "Informations légales" });
    expect(pie("en").trust).toBe("Open-source engine · Apache-2.0 · Traffic travels straight from your application to the provider · No telemetry by default");
    expect(pie("es").ctaTitle).toBe("Empieza con un flujo. Crece con una vista compartida.");
  });
});
