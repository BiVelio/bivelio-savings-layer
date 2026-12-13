import { readFileSync } from "node:fs";
import { createTranslator, type AbstractIntlMessages } from "next-intl";
import { describe, expect, it, vi } from "vitest";

import { COLOR_DE_LA_BARRA } from "./acceso/tema";

/**
 * LA 404 DE app.untwice.com: EN SU IDIOMA Y CON EL MODO NOCHE (auditoría
 * final, 12-12-2026).
 *
 * En una carga directa Next sirve la 404 con su «cascarón de error» (`<html
 * id="__next_error__">`, el <body> vacío) y la pinta en el navegador. Lo
 * comprobado ese día en producción y con `next start`:
 *  - la pestaña pasaba de «Seite nicht gefunden · UnTwice» a «UnTwice by
 *    BiVelio» al pintarse, y la descripción era la del layout raíz, en inglés y
 *    con el nombre viejo;
 *  - la 404 salía de día siempre: el guion del tema del <head> del layout no
 *    corre en ese cascarón.
 * El render de verdad solo lo valida `next build` + `next start` (y una
 * captura de día y de noche); aquí se fija lo que lo hace posible.
 */

const LOCALES = ["ca", "de", "en", "es", "fr", "id", "it", "nl", "pl", "pt", "tr", "vi"] as const;
const leer = (ruta: string) => readFileSync(new URL(ruta, import.meta.url), "utf8");
const mensajesDe = (loc: string) => JSON.parse(leer(`../../messages/${loc}.json`)) as AbstractIntlMessages;

vi.mock("next-intl/server", () => ({
  getTranslations: async ({ locale, namespace }: { locale: string; namespace: string }) =>
    createTranslator({ locale, messages: mensajesDe(locale), namespace: namespace as never }),
}));

const { metadatosDeLa404, VISTA_DEL_CASCARON_DE_LA_404 } = await import("./metadatos-de-la-404");

describe("los metadatos de la 404", () => {
  for (const loc of LOCALES) {
    it(`${loc}: el título y la descripción en su idioma, con og:* y la tarjeta grande de X`, async () => {
      const nf = (mensajesDe(loc) as { notFound: Record<string, string> }).notFound;
      const m = await metadatosDeLa404(loc);
      expect(m.title).toBe(nf.metaTitle);
      expect(m.description).toBe(nf.body);
      // Nunca la descripción por defecto del layout raíz (en inglés, con el nombre viejo).
      expect(String(m.description)).not.toMatch(/formerly|Savings Layer/);
      const og = m.openGraph as { title: string; description: string; siteName: string; images: { url: string; alt: string }[] };
      expect(og.title).toBe(nf.metaTitle);
      expect(og.description).toBe(nf.body);
      expect(og.siteName).toBe("UnTwice");
      expect(og.images[0]!.url).toMatch(/^https:\/\/untwice\.com\/compartido\/og\/untwice-1200x630(-es|-ca|-fr)?\.jpg$/);
      expect((m.twitter as { card: string }).card).toBe("summary_large_image");
      expect((m.twitter as { site: string }).site).toBe("@UnTwiceDev");
    });
  }

  it("un idioma que no es de la web cae en el de respaldo, sin romper", async () => {
    const m = await metadatosDeLa404("xx");
    expect(m.title).toBe((mensajesDe("en") as { notFound: { metaTitle: string } }).notFound.metaTitle);
  });

  it("los dan las dos: la 404 (el <head> del cascarón) y la ruta que se pidió (el que manda al pintarse)", () => {
    const nf = leer("../[locale]/not-found.tsx");
    expect(nf).toContain("return metadatosDeLa404(await getLocale());");
    expect(nf).toContain("export const viewport = VISTA_DEL_CASCARON_DE_LA_404;");
    const resto = leer("../[locale]/[...rest]/page.tsx");
    expect(resto).toContain("return metadatosDeLa404(locale);");
    expect(resto).toMatch(/notFound\(\);/);
  });

  it("el cascarón vacío sigue al sistema: `light dark` y la barra de cada tema", () => {
    expect(VISTA_DEL_CASCARON_DE_LA_404.colorScheme).toBe("light dark");
    expect(VISTA_DEL_CASCARON_DE_LA_404.themeColor).toEqual([
      { media: "(prefers-color-scheme: dark)", color: COLOR_DE_LA_BARRA.noche },
      { media: "(prefers-color-scheme: light)", color: COLOR_DE_LA_BARRA.dia },
    ]);
  });
});

describe("el modo noche de la 404", () => {
  const hoja = leer("../untwice.css");
  const global = leer("../globals.css");
  const bloque = (sel: string) => {
    const i = hoja.indexOf(`${sel} {`);
    expect(i, sel).toBeGreaterThan(-1);
    const cuerpo = hoja.slice(i + sel.length + 2, hoja.indexOf("}", i));
    return new Map(
      cuerpo
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .split(";")
        .map((d) => d.trim())
        .filter(Boolean)
        .map((d) => [d.slice(0, d.indexOf(":")).trim(), d.slice(d.indexOf(":") + 1).trim()] as [string, string]),
    );
  };

  it("la pone la propia 404, con la regla del guion, en las dos variantes (la del panel también, desde el 12-12-2026)", () => {
    const nf = leer("../[locale]/not-found.tsx");
    // Una sola vez, fuera de la elección por ruta: la 404 del panel lleva
    // desde el 12-12-2026 la piel de la familia (PielDeLa404.tsx) y su noche.
    expect(nf.match(/<TemaDeLa404 \/>/g)).toHaveLength(1);
    expect(nf.indexOf("<TemaDeLa404 />")).toBeLessThan(nf.indexOf("<SegunRuta"));
    expect(nf.indexOf("<PielDeLa404>")).toBeLessThan(nf.indexOf("<TemaDeLa404 />"));
    const tema = leer("./TemaDeLa404.tsx");
    expect(tema).toMatch(/^"use client";/);
    expect(tema).toContain("useLayoutEffect");
    expect(tema).toContain("temaInicial(leerGuardado(), window.location.search, prefiereOscuro())");
    // Lo ya puesto (el guion, o el botón del acceso) se respeta.
    expect(tema).toContain("esTema(puesto) ? puesto :");
  });

  it("la paleta de la noche de untwice.com, colgada del envoltorio de la 404 y de nada más", () => {
    const noche = bloque('[data-tema="noche"] .ut:has(.nf-page)');
    expect(noche.get("--bg")).toBe(COLOR_DE_LA_BARRA.noche);
    expect(noche.get("--ink")).toBe("#FFFFFF");
    expect(noche.get("--ink-soft")).toBe("#CFD8EE");
    expect(noche.get("--surface")).toBe("#0E1640");
    expect(noche.get("--surface-2")).toBe("#0A1030");
    expect(noche.get("color-scheme")).toBe("dark");
    // Lo que de día lleva una tinta fija: el logo, la palabra gigante y su firma.
    expect(noche.get("--ut-logo-tinta")).toBe("#FFFFFF");
    expect(noche.get("--ut-cristal-tinta")).toBe("#111A48");
    expect(noche.get("--ut-firma-tinta")).toBe("#FFFFFF");
    expect(hoja).toContain("color: var(--ut-logo-tinta, #0A0F1F);");
    expect(hoja).toContain("color: var(--ut-cristal-tinta, #FFFFFF);");
    expect(hoja).toContain("color: var(--ut-firma-tinta, #0A0F1F);");
    // Toda regla de noche de esta hoja es de la 404.
    for (const linea of hoja.split("\n").filter((l) => l.includes('[data-tema="noche"]') && l.includes("{"))) {
      expect(linea.startsWith('[data-tema="noche"] .ut:has(.nf-page)'), linea).toBe(true);
    }
    // La página detrás y el `color-scheme` del documento, en globals.css, solo con la 404 pública.
    expect(global).toContain('html[data-tema="noche"]:has(.ut .nf-page) { color-scheme: dark; background: #070B22; }');
  });

  it("contraste AA: la tinta y la tinta suave sobre el cielo, la bandeja y la hoja de la noche", () => {
    const lin = (c: number) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    const lum = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16)));
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const ratio = (a: string, b: string) => {
      const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
      return (x! + 0.05) / (y! + 0.05);
    };
    const noche = bloque('[data-tema="noche"] .ut:has(.nf-page)');
    for (const fondo of ["--bg", "--surface", "--surface-2", "--surface-3"]) {
      for (const tinta of ["--ink", "--ink-soft", "--brand"]) {
        expect(ratio(noche.get(tinta)!, noche.get(fondo)!), `${tinta} sobre ${fondo}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});
