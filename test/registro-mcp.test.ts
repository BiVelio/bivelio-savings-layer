import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";

/**
 * LA FICHA EN EL REGISTRO OFICIAL DE MCP (registry.modelcontextprotocol.io).
 *
 * El registro solo acepta una ficha que apunte a un paquete de npm si ESE
 * paquete, en ESA versión, lleva un `mcpName` idéntico al `name` de la ficha
 * (https://modelcontextprotocol.io/registry/package-types). Lo que se publica en
 * npm no se puede corregir después: si `mcpName` se pierde o se escribe mal, esa
 * versión no podrá tener ficha nunca. Por eso se comprueba en el PR.
 */

const leer = (ruta: string) => readFileSync(new URL(ruta, import.meta.url), "utf8");
const pkg = JSON.parse(leer("../package.json")) as { name: string; version: string; mcpName?: string };

describe("mcpName en package.json", () => {
  it("es el nombre elegido: el dominio mcp.untwice.com al revés, una barra y `untwice`", () => {
    // Cambiarlo NO renombra la ficha: crea otra y deja la anterior huérfana.
    expect(pkg.mcpName).toBe("com.untwice.mcp/untwice");
    expect(pkg.mcpName!.split("/")[0]!.split(".").reverse().join(".")).toBe("mcp.untwice.com");
  });

  it("cabe en el patrón y en el largo del esquema 2025-12-11 del registro", () => {
    expect(pkg.mcpName).toMatch(/^[a-zA-Z0-9.-]+\/[a-zA-Z0-9._-]+$/);
    expect(pkg.mcpName!.length).toBeLessThanOrEqual(200);
  });
});
