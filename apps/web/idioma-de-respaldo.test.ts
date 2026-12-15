import { NextRequest } from "next/server";
import { describe, it, expect } from "vitest";

import { alternativasDe, GUIAS } from "./app/[locale]/guides/registry";
import sitemap from "./app/sitemap";
import { locales } from "./i18n/config";
import { languageAlternates } from "./i18n/site";
import middleware from "./middleware";

/**
 * QUIEN NO HABLA NINGUNO DE NUESTROS IDIOMAS VA A /en, NO A /es (W6, auditoría
 * del lanzamiento, 2026-11-19).
 *
 * El idioma de respaldo era el español: un visitante con el navegador en
 * japonés, chino o ruso —buena parte del público de un lanzamiento
 * internacional— caía en `/es`, y `hreflang="x-default"` le decía lo mismo a
 * los buscadores. El inglés es el respaldo; quien SÍ habla uno de los doce
 * idiomas sigue yendo al suyo, y el español sigue siendo `/es`.
 *
 * Se ejercita el middleware de verdad (next-intl incluido), no una copia de su
 * regla: lo que importa es adónde manda `GET /`.
 */

const pedir = (cabeceras: Record<string, string> = {}, ruta = "/") =>
  middleware(new NextRequest(`https://savings.bivelio.com${ruta}`, { headers: cabeceras }));

const destino = async (cabeceras: Record<string, string> = {}, ruta = "/") => {
  const res = await pedir(cabeceras, ruta);
  expect([307, 308]).toContain(res.status);
  const loc = new URL(res.headers.get("location")!);
  return loc.pathname + loc.search;
};

describe("GET / — a qué idioma se manda al visitante", () => {
  for (const idioma of ["ja", "zh-CN", "zh-TW,zh;q=0.9", "ru", "ko-KR,ko;q=0.9", "sv", "ar", "hi-IN"]) {
    it(`⛔ Accept-Language «${idioma}» (no soportado) → /en`, async () => {
      expect(await destino({ "accept-language": idioma })).toBe("/en");
    });
  }

  it("⛔ sin cabecera de idioma (rastreadores, curl) → /en", async () => {
    expect(await destino()).toBe("/en");
    expect(await destino({ "accept-language": "*" })).toBe("/en");
  });

  it("los doce idiomas soportados siguen yendo al suyo", async () => {
    for (const loc of locales) {
      expect(await destino({ "accept-language": loc }), loc).toBe(`/${loc}`);
    }
  });

  it("las variantes regionales siguen igual: es-ES y es-MX → /es, en-US → /en, pt-BR → /pt, de-AT → /de", async () => {
    expect(await destino({ "accept-language": "es-ES,es;q=0.9,en;q=0.8" })).toBe("/es");
    expect(await destino({ "accept-language": "es-MX" })).toBe("/es");
    expect(await destino({ "accept-language": "en-US,en;q=0.9" })).toBe("/en");
    expect(await destino({ "accept-language": "pt-BR,pt;q=0.9" })).toBe("/pt");
    expect(await destino({ "accept-language": "de-AT" })).toBe("/de");
  });

  it("un idioma no soportado seguido de uno que sí: gana el soportado, no el respaldo", async () => {
    expect(await destino({ "accept-language": "ja,es;q=0.8" })).toBe("/es");
    expect(await destino({ "accept-language": "ru,fr;q=0.7,en;q=0.3" })).toBe("/fr");
  });

  it("quien eligió idioma a mano (cookie NEXT_LOCALE) lo conserva, diga lo que diga el navegador", async () => {
    expect(await destino({ cookie: "NEXT_LOCALE=es", "accept-language": "ja" })).toBe("/es");
    expect(await destino({ cookie: "NEXT_LOCALE=es" })).toBe("/es");
    expect(await destino({ cookie: "NEXT_LOCALE=ca", "accept-language": "en-US" })).toBe("/ca");
  });

  it("las rutas sin prefijo siguen la misma regla y conservan la consulta", async () => {
    expect(await destino({ "accept-language": "ja" }, "/pricing?plan=pro")).toBe("/en/pricing?plan=pro");
    expect(await destino({ "accept-language": "es-ES" }, "/pricing?plan=pro")).toBe("/es/pricing?plan=pro");
  });

  it("⛔ una cabecera larguísima se corta antes de que next-intl la lea (GHSA-xg96-vg5r-gpm6), y los primeros idiomas siguen contando", async () => {
    // Etiquetas distintas e inexistentes, hasta 14 KB: lo que mandaría un atacante.
    const relleno = Array.from({ length: 2000 }, (_, i) => `q${String.fromCharCode(97 + (i % 26), 97 + (Math.floor(i / 26) % 26))}-${100 + (i % 900)}`).join(",");
    expect(relleno.length).toBeGreaterThan(14_000);
    expect(await destino({ "accept-language": `es-ES,es;q=0.9,${relleno}` })).toBe("/es");
    // Sin ninguna coma no hay por dónde cortar: como si no hubiera cabecera.
    expect(await destino({ "accept-language": "e".repeat(14_000) })).toBe("/en");
    // Y a la página le llega ya cortada (next-intl reenvía las cabeceras que ve).
    const res = await pedir({ "accept-language": `es-ES,es;q=0.9,${relleno}` }, "/en/login");
    const reenviada = res.headers.get("x-middleware-request-accept-language")!;
    expect(reenviada.startsWith("es-ES,es;q=0.9,")).toBe(true);
    expect(reenviada.length).toBeLessThanOrEqual(500);
    expect(reenviada.split(",").every((t) => /^(es-ES|es;q=0\.9|q[a-z]{2}-\d{3})$/.test(t))).toBe(true);
  });

  it("una URL que ya trae idioma no se toca: /es sigue siendo /es para todo el mundo", async () => {
    for (const ruta of ["/es", "/es/pricing", "/en", "/vi/how-it-works"]) {
      const res = await pedir({ "accept-language": "ja" }, ruta);
      expect(res.headers.get("location"), ruta).toBeNull();
      expect(res.status, ruta).toBe(200);
    }
  });
});

describe("hreflang x-default → /en", () => {
  /** El primer segmento de la ruta de una URL: su idioma (en savings o, si la página se ha mudado, en untwice.com). */
  const idiomaDe = (url: string) => new URL(url).pathname.split("/")[1];

  it("⛔ en el mapa de alternativas de la portada y de las páginas públicas", () => {
    expect(idiomaDe(languageAlternates()["x-default"]!)).toBe("en");
    expect(new URL(languageAlternates("pricing")["x-default"]!).pathname).toMatch(/^\/en\/pricing\/?$/);
    // …y cada idioma sigue apuntando a sí mismo (si la página se ha mudado a
    // untwice.com, solo los idiomas que allí existen: i18n/site.ts).
    for (const ruta of ["", "how-it-works", "pricing", "privacy", "benchmarks"]) {
      const mapa = languageAlternates(ruta);
      expect(Object.keys(mapa).length, ruta).toBeGreaterThan(4);
      for (const [loc, url] of Object.entries(mapa)) if (loc !== "x-default") expect(idiomaDe(url), `${ruta} ${loc}`).toBe(loc);
    }
    for (const loc of locales.filter((l) => l !== "en")) expect(languageAlternates()[loc] ?? "", loc).not.toMatch(/\/en\/?$/);
  });

  it("⛔ en todas las entradas del sitemap que declaran alternativas (desde el 11-12-2026 no queda ninguna: todo se ha mudado a untwice.com) y en las de las guías", () => {
    for (const entrada of sitemap().filter((e) => e.alternates?.languages)) {
      const xDefault = (entrada.alternates!.languages as Record<string, string>)["x-default"]!;
      expect(idiomaDe(xDefault), entrada.url).toBe("en");
    }
    for (const slug of [undefined, ...GUIAS.map((g) => g.slug)]) expect(idiomaDe(alternativasDe(slug)["x-default"]!), slug ?? "índice").toBe("en");
  });

  it("⛔ el middleware NO pone cabecera Link de hreflang: el único juego es el del <head> y el sitemap", async () => {
    // next-intl la ponía por defecto con `x-default` en la URL sin prefijo (un
    // 307) y, en /paper, doce idiomas cuyo canonical es /en/paper: otro juego
    // de hreflang distinto del de la página (i18n/routing.ts, `alternateLinks`).
    for (const ruta of ["/es", "/en", "/en/paper", "/es/paper", "/fr/pricing", "/en/guides", "/en/migrate-to-0.5"]) {
      const res = await pedir({ "accept-language": "ja" }, ruta);
      expect(res.headers.get("link"), ruta).toBeNull();
    }
  });
});
