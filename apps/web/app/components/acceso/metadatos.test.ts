import { readFileSync } from "node:fs";
import { createTranslator, type AbstractIntlMessages } from "next-intl";
import { describe, expect, it, vi } from "vitest";

/**
 * LO QUE SE VE AL COMPARTIR EL ACCESO, EL ALTA Y LA CONTRASEÑA NUEVA
 * (auditoría final, 11-12-2026). Las 60 páginas (12 idiomas × acceso, alta,
 * alta con plan Pro o Team —la misma página— y contraseña nueva) salían con la
 * descripción por defecto en inglés y sin og:title ni og:image.
 */

const LOCALES = ["ca", "de", "en", "es", "fr", "id", "it", "nl", "pl", "pt", "tr", "vi"] as const;
const mensajesDe = (loc: string) => JSON.parse(readFileSync(new URL(`../../../messages/${loc}.json`, import.meta.url), "utf8")) as AbstractIntlMessages;

vi.mock("next-intl/server", () => ({
  getTranslations: async ({ locale, namespace }: { locale: string; namespace: string }) =>
    createTranslator({ locale, messages: mensajesDe(locale), namespace: namespace as never }),
}));

const { metadatosDeAcceso, imagenDeUntwice, MEDIDAS_DE_LA_IMAGEN } = await import("./metadatos");

const PANTALLAS = [
  ["login", "signinTitle", "metaDescriptionSignin"],
  ["signup", "signupTitle", "metaDescriptionSignup"],
  ["reset-password", "newPasswordTitle", "metaDescriptionNewPassword"],
] as const;

const OG_LOCALE: Record<(typeof LOCALES)[number], string> = {
  ca: "ca_ES",
  de: "de_DE",
  en: "en_US",
  es: "es_ES",
  fr: "fr_FR",
  id: "id_ID",
  it: "it_IT",
  nl: "nl_NL",
  pl: "pl_PL",
  pt: "pt_PT",
  tr: "tr_TR",
  vi: "vi_VN",
};

/** La descripción por defecto del layout raíz, en inglés: la que salía en los 12 idiomas. */
const POR_DEFECTO = "UnTwice by BiVelio (formerly BiVelio Savings Layer)";

describe("metadatos de las pantallas de acceso", () => {
  it("la imagen es la og:image de la portada de untwice.com en su idioma (en, es, ca, fr); los demás, la inglesa", () => {
    expect(imagenDeUntwice("en")).toBe("https://untwice.com/compartido/og/untwice-1200x630.jpg");
    expect(imagenDeUntwice("es")).toBe("https://untwice.com/compartido/og/untwice-1200x630-es.jpg");
    expect(imagenDeUntwice("ca")).toBe("https://untwice.com/compartido/og/untwice-1200x630-ca.jpg");
    expect(imagenDeUntwice("fr")).toBe("https://untwice.com/compartido/og/untwice-1200x630-fr.jpg");
    for (const l of ["de", "id", "it", "nl", "pl", "pt", "tr", "vi"]) expect(imagenDeUntwice(l), l).toBe("https://untwice.com/compartido/og/untwice-1200x630.jpg");
    expect(MEDIDAS_DE_LA_IMAGEN).toEqual({ width: 1200, height: 630, type: "image/jpeg" });
  });

  for (const loc of LOCALES) {
    it(`${loc}: título, descripción en su idioma, og:* y tarjeta grande de X, sin salir de noindex`, async () => {
      const auth = (mensajesDe(loc) as { auth: Record<string, unknown> }).auth as Record<string, string> & { escena: { linea1: string; linea2: string } };
      for (const [pantalla, kTitulo, kDescripcion] of PANTALLAS) {
        const m = await metadatosDeAcceso(loc, pantalla);
        const donde = `${loc} ${pantalla}`;
        const titulo = auth[kTitulo]!;
        const descripcion = auth[kDescripcion]!;
        expect(m.title, donde).toBe(titulo);
        expect(m.description, donde).toBe(descripcion);
        expect(descripcion, donde).not.toContain(POR_DEFECTO);
        expect(descripcion, donde).toContain("UnTwice");
        // Breve: lo que enseñan las vistas previas sin cortar.
        expect(descripcion.length, donde).toBeLessThanOrEqual(170);
        expect(m.robots, donde).toEqual({ index: false, follow: false });

        const og = m.openGraph as Record<string, unknown> & { images: { url: string; alt: string }[] };
        expect(og.type, donde).toBe("website");
        expect(og.siteName, donde).toBe("UnTwice");
        expect(og.title, donde).toBe(titulo);
        expect(og.description, donde).toBe(descripcion);
        expect(og.url, donde).toBe(`https://app.untwice.com/${loc}/${pantalla}`);
        expect(og.locale, donde).toBe(OG_LOCALE[loc]);
        expect(og.images, donde).toEqual([
          { url: imagenDeUntwice(loc), width: 1200, height: 630, type: "image/jpeg", alt: `UnTwice by BiVelio${loc === "fr" ? "\u00a0:" : ":"} ${auth.escena.linea1} ${auth.escena.linea2}` },
        ]);

        const tw = m.twitter as Record<string, unknown> & { images: { url: string }[] };
        expect(tw.card, donde).toBe("summary_large_image");
        // La cuenta de X de UnTwice (13-12-2026).
        expect(tw.site, donde).toBe("@UnTwiceDev");
        expect(tw.title, donde).toBe(titulo);
        expect(tw.description, donde).toBe(descripcion);
        expect(tw.images[0]!.url, donde).toBe(imagenDeUntwice(loc));
      }
    });
  }

  it("las tres páginas los usan (el alta con plan es la misma página que el alta)", () => {
    for (const [pagina, pantalla] of [
      ["login", "login"],
      ["signup", "signup"],
      ["reset-password", "reset-password"],
    ]) {
      const src = readFileSync(new URL(`../../[locale]/${pagina}/page.tsx`, import.meta.url), "utf8");
      expect(src, pagina).toContain(`return { ...(await metadatosDeAcceso(locale, "${pantalla}")), robots: { index: false, follow: false } };`);
    }
  });
});
