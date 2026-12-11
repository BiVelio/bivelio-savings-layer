import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { alternativasDe, GUIAS, idiomasDe, urlDeGuia } from "@/app/[locale]/guides/registry";
import sitemap from "@/app/sitemap";
import { locales } from "@/i18n/config";
import { dondeVive } from "@/i18n/site";
import { decidir, ESPERAN_A_SU_GEMELA, gemelaEnElSitioPublico, HOST_COPIA_VERCEL, HOST_SAVINGS, IDIOMAS_DE_LAS_GEMELAS } from "@/lib/hosts/reglas";
import { EDICION_PAPER } from "@/lib/paper/edicion";

const WEB = fileURLToPath(new URL("../../", import.meta.url));

/**
 * FASE 4 (plan v2 de la migración, §3.4): una página que se ha mudado a
 * untwice.com (un 308) sale del sitemap de savings, y vuelve si se deshace. El
 * sitemap lo decide con la MISMA tabla que el middleware, así que estas
 * pruebas valen para los dos estados de cada página: `seQueda` dice cuál toca.
 * QUÉ páginas se han mudado hoy lo fija, escrito a mano,
 * hosts-y-redirecciones.test.ts.
 */
const seQueda = (ruta: string) => gemelaEnElSitioPublico(ruta, "") === null;

describe("sitemap.xml", () => {
  const entradas = sitemap();
  const urls = entradas.map((e) => e.url);
  const rutas = urls.map((u) => new URL(u).pathname);

  it("las cinco páginas en los 12 idiomas, el paper una vez y las guías (índice + una por guía) en cada idioma traducido: todas las que siguen en savings, y ninguna que se haya mudado", () => {
    const paginas = ["", "/how-it-works", "/pricing", "/privacy", "/benchmarks"];
    const quedan = paginas.filter((p) => seQueda(`/en${p}`));
    const paper = seQueda("/en/paper") ? 1 : 0;
    const indice = seQueda("/en/guides") ? idiomasDe().length : 0;
    const guias = GUIAS.reduce((n, g) => n + (seQueda(`/en/guides/${g.slug}`) ? idiomasDe(g.slug).length : 0), 0);
    expect(entradas).toHaveLength(quedan.length * locales.length + paper + indice + guias);
    for (const p of paginas) {
      for (const loc of locales) expect(rutas.includes(`/${loc}${p}`), `/${loc}${p}`).toBe(seQueda(`/${loc}${p}`));
    }
    expect(rutas.filter((r) => r.endsWith("/paper"))).toEqual(paper ? ["/en/paper"] : []);
  });

  it("desde el 11-12-2026 está VACÍO: UnTwice #17 publicó en untwice.com las guías y el paper (lo último que esperaba a su gemela), y todo lo demás, /pricing y /privacy incluidas, ya se había mudado", () => {
    expect(ESPERAN_A_SU_GEMELA.size).toBe(0);
    expect(entradas).toEqual([]);
    for (const p of ["", "/how-it-works", "/pricing", "/privacy", "/benchmarks", "/kit", "/guides", "/guides/reduce-openai-api-costs", "/paper", "/migrate-to-0.5"]) {
      for (const loc of ["es", "en", "de"]) expect(seQueda(`/${loc}${p}`), `/${loc}${p}`).toBe(false);
    }
  });

  it("⛔ ninguna URL que redirige: nada de lo que se ha mudado a untwice.com, en savings ni en su copia, con la 3A apagada o encendida", () => {
    for (const ruta of rutas) {
      for (const host of [HOST_SAVINGS, HOST_COPIA_VERCEL]) {
        for (const cuentasEnApp of [false, true]) {
          expect(decidir({ host, pathname: ruta, search: "", cuentasEnApp }), `${host}${ruta}`).toEqual({ tipo: "servir" });
        }
      }
    }
  });

  it("ninguna URL aparece dos veces", () => {
    const repetidas = urls.filter((u, i) => urls.indexOf(u) !== i);
    expect(repetidas).toEqual([]);
  });

  it("cada guía del registro aparece EXACTAMENTE una vez por idioma traducido (si sigue en savings), con la fecha de su registro y sus hreflang", () => {
    expect(GUIAS.length).toBeGreaterThan(0);
    for (const g of GUIAS) {
      expect(idiomasDe(g.slug), g.slug).toContain("en");
      for (const l of idiomasDe(g.slug)) {
        const suyas = entradas.filter((e) => e.url === urlDeGuia(g.slug, l));
        if (!seQueda(`/${l}/guides/${g.slug}`)) {
          expect(suyas, `${l} ${g.slug}: se ha mudado`).toHaveLength(0);
          continue;
        }
        expect(suyas, `${l} ${g.slug}`).toHaveLength(1);
        expect(suyas[0]!.lastModified, g.slug).toBe(g.updated ?? g.date);
        expect(suyas[0]!.alternates?.languages, g.slug).toEqual(alternativasDe(g.slug));
      }
    }
    // Ninguna copia bajo un idioma sin traducción: su canonical es /en.
    const deGuias = rutas.filter((r) => r.includes("/guides/"));
    expect(deGuias).toHaveLength(GUIAS.reduce((n, g) => n + idiomasDe(g.slug).filter((l) => seQueda(`/${l}/guides/${g.slug}`)).length, 0));
  });

  it("los hreflang de una guía: cada edición que existe y x-default en /en, donde vive (mudada a untwice.com, solo los idiomas que allí existen)", () => {
    for (const slug of [undefined, ...GUIAS.map((g) => g.slug)]) {
      const alt = alternativasDe(slug);
      expect(alt["x-default"]).toBe(dondeVive(urlDeGuia(slug, "en")));
      const mudada = !seQueda(new URL(urlDeGuia(slug, "en")).pathname);
      const idiomas = idiomasDe(slug).filter((l) => !mudada || IDIOMAS_DE_LAS_GEMELAS.includes(l));
      expect(Object.keys(alt).filter((k) => k !== "x-default")).toEqual(idiomas);
      for (const l of idiomas) expect(alt[l], `${slug} ${l}`).toBe(dondeVive(urlDeGuia(slug, l)));
    }
  });

  it("el índice /<idioma>/guides aparece una vez por idioma (si sigue en savings), con la fecha de la guía más reciente", () => {
    const masReciente = GUIAS.map((g) => g.updated ?? g.date)
      .sort()
      .at(-1);
    for (const l of idiomasDe()) {
      const indice = entradas.filter((e) => e.url === urlDeGuia(undefined, l));
      expect(indice, l).toHaveLength(seQueda(`/${l}/guides`) ? 1 : 0);
      if (indice.length) expect(indice[0]!.lastModified).toBe(masReciente);
    }
  });

  it("la guía de migración a la 0.5 sale del sitemap, pero la página sigue publicada", () => {
    expect(rutas.some((r) => r.includes("migrate-to-0.5"))).toBe(false);
    expect(existsSync(`${WEB}app/[locale]/migrate-to-0.5/page.tsx`)).toBe(true);
  });

  it("<lastmod> solo con fecha de contenido exacta: el paper, la de su edición; cada guía y el índice, la de su registro", () => {
    if (seQueda("/en/paper")) expect(entradas.find((e) => e.url.endsWith("/en/paper"))!.lastModified).toBe(EDICION_PAPER.fecha);
    for (const e of entradas.filter((x) => x.url.includes("/guides"))) {
      // Una fecha ISO de día (YYYY-MM-DD) escrita en el registro, nunca un Date del build.
      expect(e.lastModified, e.url).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it("⛔ la portada, how-it-works, pricing, privacy y benchmarks NO llevan <lastmod> (era la fecha del build, inflada en cada despliegue)", () => {
    for (const p of ["", "/how-it-works", "/pricing", "/privacy", "/benchmarks"]) {
      for (const loc of locales) {
        const e = entradas.find((x) => new URL(x.url).pathname === `/${loc}${p}`);
        if (!seQueda(`/${loc}${p}`)) {
          expect(e, `/${loc}${p}: se ha mudado`).toBeUndefined();
          continue;
        }
        expect(e, `/${loc}${p}`).toBeDefined();
        expect(e!.lastModified, `/${loc}${p}`).toBeUndefined();
      }
    }
    // Ninguna entrada lleva la hora de quien genera el sitemap.
    for (const e of entradas) expect(e.lastModified, e.url).not.toBeInstanceOf(Date);
  });
});
