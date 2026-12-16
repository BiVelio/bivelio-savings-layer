import { describe, expect, it, vi } from "vitest";

/**
 * El banco del 16-12-2026 (657cc324) vio el trabajo de la capa de la PRIMERA
 * petición en 525 ms: compilaba ahí las reglas de las preguntas personales. Ahora
 * se compilan al crear la capa; importar el paquete sigue sin hacerlo.
 */
describe("las reglas de la política se compilan al crear la capa, no en la primera petición", () => {
  it("importar no las compila; createSavingsLayer sí", async () => {
    vi.resetModules(); // que no dependa de lo que otro fichero haya compilado antes en este proceso
    const { reglasCompiladas } = await import("../src/policy/primera-persona.js");
    const { createSavingsLayer } = await import("../src/index.js");
    expect(reglasCompiladas()).toBe(false);
    createSavingsLayer({ provider: { id: "x", async generate() { return { text: "ok", usage: { inputTokens: 1, outputTokens: 1 } }; } } as never });
    expect(reglasCompiladas()).toBe(true);
  });
});
