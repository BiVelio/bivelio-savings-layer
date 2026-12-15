import { describe, expect, it } from "vitest";

import { CATALOGO, PRECIOS_AL_DIA, precioDeLista } from "../src/pricing/catalogo.js";
import { tarifaDeTier } from "../src/pricing/tarifas-de-tier.js";

/**
 * V1 y V2 de la auditoría del 15-12-2026: los precios releídos ese día en las
 * páginas oficiales (las citas literales, en los comentarios de catalogo.ts y
 * de tarifas-de-tier.ts).
 *
 *   · gpt-5.6-sol (https://developers.openai.com/api/docs/pricing.md, tabla
 *     «Standard»): «| gpt-5.6-sol | $5.00 | $30.00 | $0.50 | $6.25 | … |». Su
 *     precio promocional ($4 / $0.40 / $20) acabó el 30-11-2026 y la fila se
 *     quedó con él: diciembre se tarifaba por debajo de la factura.
 *   · DeepSeek (https://api-docs.deepseek.com/quick_start/pricing): el acierto
 *     de caché va por franja, como la entrada y la salida, y la fila lleva el
 *     de PUNTA: $0.006 (deepseek-flash) y $0.044 (deepseek-v4-pro) por 1M. Las
 *     dos filas llevaban $0.003.
 */

describe("catálogo 2026-12-15", () => {
  it("es la versión del catálogo", () => {
    expect(PRECIOS_AL_DIA).toBe("2026-12-15");
  });

  it("⛔ gpt-5.6-sol: $4 / $0.40 / $20 hasta el 30-11-2026 incluido, $5 / $0.50 / $30 desde el 1-dic", () => {
    expect(precioDeLista("gpt-5.6-sol", Date.parse("2026-11-30T23:59:59Z"))).toEqual({
      inputPer1k: 0.004,
      outputPer1k: 0.02,
      cachedInputPer1k: 0.0004,
    });
    for (const dia of ["2026-12-01T00:00:00Z", "2026-12-15T12:00:00Z"]) {
      expect(precioDeLista("gpt-5.6-sol", Date.parse(dia)), dia).toEqual({ inputPer1k: 0.005, outputPer1k: 0.03, cachedInputPer1k: 0.0005 });
    }
    expect(CATALOGO["gpt-5.6-sol"]).toEqual({ inputPer1k: 0.005, outputPer1k: 0.03, cachedInputPer1k: 0.0005 });
  });

  it("⛔ gpt-5.6-sol Flex y Batch: la mitad de la de lista de su día, también en diciembre", () => {
    const dic = Date.parse("2026-12-15T12:00:00Z");
    for (const tier of ["flex", "batch"] as const) {
      const f = tarifaDeTier("openai", tier, "gpt-5.6-sol", dic);
      expect(f, tier).toBeDefined();
      expect([f!.inputPer1k, f!.cachedInputPer1k, f!.cacheWritePer1k, f!.outputPer1k], tier).toEqual([0.0025, 0.00025, 0.003125, 0.015]);
    }
  });

  it("⛔ DeepSeek: el acierto de caché al precio de PUNTA, como la entrada y la salida de su fila", () => {
    expect(CATALOGO["deepseek-flash"]).toEqual({ inputPer1k: 0.0003, outputPer1k: 0.0012, cachedInputPer1k: 0.000006 });
    expect(CATALOGO["deepseek-v4-pro"]).toEqual({ inputPer1k: 0.00132, outputPer1k: 0.00396, cachedInputPer1k: 0.000044 });
  });

  it("gemini-4-carbon y gemini-4-argon Flex: $2.00 / $10.00 / $0.10 desde el 1-dic (antes se quedaban sin fila)", () => {
    for (const m of ["gemini-4-carbon", "gemini-4-argon"]) {
      const f = tarifaDeTier("google", "flex", m, Date.parse("2026-12-15T12:00:00Z"));
      expect(f, m).toBeDefined();
      expect([f!.inputPer1k, f!.outputPer1k, f!.cachedInputPer1k], m).toEqual([0.002, 0.01, 0.0001]);
    }
  });
});
