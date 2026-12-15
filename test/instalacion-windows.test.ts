import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

const yml = readFileSync(new URL("../.github/workflows/instalacion-windows.yml", import.meta.url), "utf8")
  .split("\n")
  .filter((linea) => !/^\s*#/.test(linea))
  .join("\n");

describe("instalacion-windows.yml — la prueba de instalación en Windows", () => {
  it("se lanza SOLO a mano (decisión del CEO, 15-12-2026: sin ejecuciones automáticas nuevas)", () => {
    const on = /^on:\n((?: .*\n|\n)+)/m.exec(yml);
    expect(on).not.toBeNull();
    expect([...on![1]!.matchAll(/^ {2}["']?(\w+)["']?\s*:/gm)].map((m) => m[1])).toEqual(["workflow_dispatch"]);
  });

  it("no usa secretos y solo puede leer", () => {
    expect(yml).not.toMatch(/\bsecrets\b|github\.token|GITHUB_TOKEN|\bwrite/);
    expect(yml.match(/permissions/g)).toHaveLength(2);
    expect([...yml.matchAll(/^ *permissions:\n((?: +\w[\w-]*: \w+\n)+)/gm)].map((m) => m[1]!.trim())).toEqual([
      "contents: read",
      "contents: read",
    ]);
  });

  it("prueba lo PUBLICADO, en una carpeta fuera del repo", () => {
    expect(yml).toContain('node orden.mjs "npm i @bivelio/savings-layer@$env:VERSION"');
    expect(yml).toContain("$app = Join-Path $env:RUNNER_TEMP");
    expect(yml).not.toMatch(/pnpm|npm ci|npm pack/);
  });
});
