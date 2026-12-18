import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect } from "vitest";

/**
 * «Codex no tiene skills» era falso: Codex lee skills con el estándar abierto
 * Agent Skills (~/.agents/skills y .agents/skills del repo;
 * learn.chatgpt.com/docs/build-skills, leída el 17-12-2026). Desde la 1.2.12,
 * `bvsala skill --codex` instala ahí el skill y el bloque de AGENTS.md es
 * `--codex --agents-md`. Las frases viejas, escritas aquí tal cual, no vuelven
 * ni a la ayuda, ni al instalador, ni a la guía, ni a los 12 catálogos.
 */

const RAIZ = join(new URL(".", import.meta.url).pathname, "..");
const leer = (ruta: string) => readFileSync(join(RAIZ, ruta), "utf8");

const LOCALES = ["ca", "de", "en", "es", "fr", "id", "it", "nl", "pl", "pt", "tr", "vi"] as const;

/** El principio de la `cxNota` de la 1.2.11 en cada idioma, y las dos frases del código. */
const VIEJAS = [
  "Codex has no skills",
  "Codex no tiene skills",
  "Codex no té skills",
  "Codex n'a pas de skills",
  "Codex n’a pas de skills",
  "Codex hat keine Skills",
  "Codex non ha skills",
  "Codex heeft geen skills",
  "O Codex não tem skills",
  "Codex nie ma skilli",
  "Codex tidak punya skill",
  "Codex'te skill yok",
  "Codex không có skill",
  "Codex CLI no tiene skills",
];

const FICHEROS = [
  "gateway/bin.ts",
  "gateway/skill.ts",
  "docs/SKILL-MODO-AHORRO.md",
  "test/skill-codex-agentsmd.test.ts",
  ...LOCALES.map((l) => `apps/web/messages/${l}.json`),
];

const cxNota = (loc: string): string =>
  (JSON.parse(leer(`apps/web/messages/${loc}.json`)) as { landing: { skill: { cxNota: string } } }).landing.skill.cxNota;

describe("Codex lee skills: ningún texto dice lo contrario", () => {
  for (const f of FICHEROS) {
    it(`${f}: sin las frases viejas`, () => {
      const t = leer(f);
      expect(VIEJAS.filter((v) => t.includes(v))).toEqual([]);
    });
  }

  it("la ayuda de `bvsala skill` dice dónde lo instala --codex y qué hace --agents-md", () => {
    const bin = leer("gateway/bin.ts");
    expect(bin).toContain("skill [--codex [--agents-md]] [--project] [--force]");
    expect(bin).toContain("~/.agents/skills");
    expect(bin).toMatch(/With --codex --agents-md,\s+the same discipline as a marked block in AGENTS\.md/);
  });

  describe("la cxNota de cada idioma describe lo que hace --codex desde la 1.2.12", () => {
    for (const loc of LOCALES) {
      it(loc, () => {
        const t = cxNota(loc);
        expect(t).toContain("~/.agents/skills");
        expect(t).toContain(".agents/skills");
        expect(t).toContain("$savings-mode");
        expect(t).toContain("--agents-md");
        expect(t).toContain("Agent Skills");
        // Ya no promete que --codex escriba en ~/.codex.
        expect(t).not.toContain("~/.codex");
      });
    }
  });

  it("en y es: el texto del plan, literal", () => {
    expect(cxNota("en")).toBe(
      "Codex reads skills too (the open Agent Skills standard): this command installs the same skill in ~/.agents/skills (with --project, .agents/skills here). Use it with $savings-mode. Prefer an always-on block in AGENTS.md? Add --agents-md.",
    );
    expect(cxNota("es")).toBe(
      "Codex también lee skills (el estándar abierto Agent Skills): este comando instala el mismo skill en ~/.agents/skills (con --project, .agents/skills aquí). Úsalo con $savings-mode. ¿Prefieres un bloque siempre activo en AGENTS.md? Añade --agents-md.",
    );
  });
});
