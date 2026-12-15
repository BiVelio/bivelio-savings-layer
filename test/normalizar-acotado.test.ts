import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { normalizar } from "../src/canonicalization/marcas.js";

/**
 * `String.prototype.normalize` cuesta el cuadrado con miles de marcas apiladas, y
 * el texto lo escribe quien usa el producto del cliente. `normalizar` lo acota; esto
 * impide que alguien vuelva a llamar a la de siempre.
 */
function fuentes(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.name === "node_modules" || e.name === "dist") return [];
    const ruta = join(dir, e.name);
    if (e.isDirectory()) return fuentes(ruta);
    return e.name.endsWith(".ts") && !e.name.endsWith(".test.ts") ? [ruta] : [];
  });
}

describe("normalizar texto de quien llama", () => {
  it("nadie en src ni en gateway llama a normalize por su cuenta", () => {
    const llamadas = ["src", "gateway"].flatMap(fuentes).flatMap((f) =>
      readFileSync(f, "utf8").split("\n").filter((l) => /\.normalize\(/.test(l)).map((l) => `${f.replaceAll("\\", "/")}: ${l.trim()}`),
    );
    expect(llamadas).toEqual([
      'src/canonicalization/marcas.ts: return texto.replace(RACHA, "$&\\u034F").normalize(forma);',
      'src/resolvers/resolvers.ts: const plegado = ch.normalize("NFKC"); // un carácter: no hay racha que cortar',
    ]);
  });

  it("un texto de cualquier lengua sale igual que con normalize", () => {
    for (const t of ["", "¿Cuánto debo?", "Tiếng Việt: được", "क्षत्रिय", "ที่นี่", "بِسْمِ ٱللَّٰهِ", "בְּרֵאשִׁית", "བོད་ཡིག", "각".normalize("NFD"), "ｶﾞｷﾞﾊﾟ", "👩‍👩‍👧‍👦 🇪🇸 ❤️", "a" + "\u0301".repeat(30)])
      for (const f of ["NFC", "NFD", "NFKC", "NFKD"] as const) expect(normalizar(t, f)).toBe(t.normalize(f));
  });

  it("cortar dos veces es lo mismo que cortar una", () => {
    const una = normalizar("д" + "\u0316\u0301".repeat(500), "NFD");
    expect(normalizar(una, "NFD")).toBe(una);
    expect(normalizar(normalizar(una, "NFC"), "NFD")).toBe(una);
  });
});
