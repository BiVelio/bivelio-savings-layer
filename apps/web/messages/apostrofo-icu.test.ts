import { readFileSync } from "node:fs";

import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

/**
 * EL APÓSTROFO RECTO DELANTE DE UNA ETIQUETA O DE UN PARÁMETRO (auditoría final de
 * app.untwice.com, 12-12-2026). En ICU MessageFormat, un «'» pegado a «<» o a «{»
 * abre un literal: la etiqueta deja de serlo y la pantalla enseña el texto en
 * crudo. Así, el alta en italiano decía «e l<privacy>informativa sulla
 * privacy</privacy>» sin enlace a la política que el visitante acepta. En catalán,
 * francés e italiano el apóstrofo de elisión va tipográfico («’»), que ICU no lee
 * como comilla. Esta prueba impide que vuelva.
 */

const LOCALES = ["ca", "de", "en", "es", "fr", "id", "it", "nl", "pl", "pt", "tr", "vi"] as const;
const crudo = (loc: string) => JSON.parse(readFileSync(new URL(`./${loc}.json`, import.meta.url), "utf8"));

function aplanar(o: unknown, p = ""): Record<string, string> {
  if (o !== null && typeof o === "object") {
    return Object.entries(o as Record<string, unknown>).reduce<Record<string, string>>((acc, [k, v]) => Object.assign(acc, aplanar(v, p ? `${p}.${k}` : k)), {});
  }
  return { [p]: String(o) };
}

describe("ningún apóstrofo recto anula una etiqueta o un parámetro", () => {
  for (const loc of LOCALES) {
    it(`${loc}: sin «'» pegado a «<» ni a «{»`, () => {
      const malos = Object.entries(aplanar(crudo(loc))).filter(([, v]) => /'(?=[<{])/.test(v)).map(([k]) => k);
      expect(malos).toEqual([]);
    });
  }

  it("el alta en italiano enlaza los términos y la política de privacidad", () => {
    const t = createTranslator({ locale: "it", messages: crudo("it"), namespace: "auth" as never });
    const partes = (t as unknown as { rich: (k: string, v: Record<string, (c: unknown) => string>) => unknown }).rich("signupLegal", {
      terms: (c) => `[T:${String(c)}]`,
      privacy: (c) => `[P:${String(c)}]`,
    });
    const texto = (Array.isArray(partes) ? partes : [partes]).join("");
    expect(texto).toContain("[P:informativa sulla privacy]");
    expect(texto).toContain("[T:BV-SALA Cloud Services Terms]");
    expect(texto).not.toMatch(/<\/?privacy>/);
  });
});
