import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * 1.2.8 · Las fichas de GitHub, npm y PyPI nombran UnTwice (auditoría final del 12-12-2026).
 * Fija lo que la 1.2.8 cambió, para que una edición posterior no lo deshaga sin querer.
 */
const leer = (ruta: string) => readFileSync(new URL(ruta, import.meta.url), "utf8");

describe("1.2.8 · las fichas nombran UnTwice", () => {
  it("el único H1 del README nombra UnTwice", () => {
    const readme = leer("../README.md");
    expect(readme).toContain('<h1 align="center">UnTwice: the savings layer for your LLM bill</h1>');
    expect(readme.match(/<h1\b/g)?.length).toBe(1);
  });

  it("la sección de Python dice que es el cliente de UnTwice, en la fuente y en la página de PyPI", () => {
    const frase = "**This package is the Python client of UnTwice by BiVelio (engine: BV-SALA).**";
    expect(leer("../packages/python/README-python.md")).toContain(frase);
    expect(leer("../packages/python/README.md")).toContain(frase);
  });

  it("npm lleva las palabras clave de las tres fichas", () => {
    const { keywords } = JSON.parse(leer("../package.json")) as { keywords: string[] };
    for (const palabra of ["openai", "anthropic", "gateway", "caching", "prompt-caching", "typescript", "untwice", "bivelio"]) {
      expect(keywords).toContain(palabra);
    }
  });
});
