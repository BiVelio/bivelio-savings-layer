import { afterEach, describe, expect, it, vi } from "vitest";

import { valorarTierServido } from "../src/economics/tier-diferido.js";
import { CATALOGO } from "../src/pricing/catalogo.js";
import {
  DIAS_DE_CAMBIO_DE_PRIMA,
  ESCRITURA_DE_CACHE_GEMINI_4_DESDE,
  PRIMA_ESCRITURA_CACHE,
  primaDeEscritura,
  primaDeEscritura1h,
  primaDeEscrituraAutomatica,
} from "../src/pricing/primas.js";
import { TARIFAS_DE_TIER, TARIFAS_DE_TIER_ANTERIORES, tarifaDeTier, tarifaEstandar } from "../src/pricing/tarifas-de-tier.js";
import { SavingsPipeline } from "../src/pipeline/pipeline.js";
import { TokenizerRegistry } from "../src/tokenizer/registry.js";
import type { Provider, ProviderRequest, ProviderResponse } from "../src/providers/types.js";
import type { SavingsRequest } from "../src/contracts/types.js";
import { usoDeGemini } from "../gateway/gemini.js";
import { costeMedido, mapearUsoChat } from "../gateway/medidor.js";
import { filasPropias } from "../scripts/contraste-catalogo.js";
import { filaDe } from "./helpers/paridad.js";

/**
 * LA ESCRITURA DE CACHÉ DE GEMINI 4, A 1,25× DESDE EL 2027-01-12 (versión
 * 2026-12-15 del catálogo).
 *
 * Fuentes oficiales, leídas el 2026-12-15:
 *   · https://ai.google.dev/gemini-api/docs/pricing: «Starting January 12, 2027,
 *     cache writes on all Gemini 4 models cost 1.25x your service tier's base
 *     input rate.»
 *   · https://ai.google.dev/gemini-api/docs/changelog, «December 11, 2026»: la
 *     misma frase.
 *   · https://ai.google.dev/gemini-api/docs/caching: «Cache writes have no
 *     surcharge today», «Gemini 3 and earlier models: Caching behavior and
 *     pricing do not change», «Batch jobs are not part of this change».
 *
 * Antes del 12-ene nada cambia; desde ese día, la prima estándar (primas.ts) y
 * la escritura de las filas Flex. Y lo que Google no cuenta no se puede
 * tarifar: su `usageMetadata` no trae los tokens escritos.
 */

const ENE_11 = Date.parse("2027-01-11T23:59:59Z");
const ENE_12 = Date.parse("2027-01-12T00:00:00Z");
const DIC_15 = Date.parse("2026-12-15T12:00:00Z");
const GEMINI_4 = ["gemini-4-carbon", "gemini-4-argon", "gemini-4-neon", "gemini-4-hydrogen"] as const;

afterEach(() => {
  vi.useRealTimers();
});

describe("primas.ts: 1× hasta el 2027-01-11, 1,25× desde el 2027-01-12, solo en Gemini 4", () => {
  it("la fecha es la de Google, y está entre los días de cambio que ve la huella", () => {
    expect(ESCRITURA_DE_CACHE_GEMINI_4_DESDE).toBe("2027-01-12");
    expect(DIAS_DE_CAMBIO_DE_PRIMA).toContain("2027-01-12");
  });

  it("todo Gemini 4, con o sin prefijo de pasarela, con fila o sin ella", () => {
    for (const m of [...GEMINI_4, "google/gemini-4-carbon", "models/gemini-4-neon", "GEMINI-4-HYDROGEN", "gemini-4-live", "gemini-4"]) {
      for (const f of [primaDeEscritura, primaDeEscrituraAutomatica, primaDeEscritura1h]) {
        expect(f(m, DIC_15), `${m} · ${f.name} · 15-12`).toBe(1);
        expect(f(m, ENE_11), `${m} · ${f.name} · 11-01`).toBe(1);
        expect(f(m, ENE_12), `${m} · ${f.name} · 12-01`).toBe(PRIMA_ESCRITURA_CACHE);
        expect(f(m, new Date(ENE_12)), `${m} · ${f.name} · Date`).toBe(PRIMA_ESCRITURA_CACHE);
      }
    }
  });

  it("Gemini 3 y anteriores no cambian («Caching behavior and pricing do not change»), ni lo que solo se parece", () => {
    for (const m of ["gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.1-pro-preview", "gemini-2.5-pro", "gemini-2.5-flash-lite", "gemini-40-x", "gemini-4.0x"]) {
      expect(primaDeEscritura(m, ENE_12), m).toBe(1);
      expect(primaDeEscrituraAutomatica(m, ENE_12), m).toBe(1);
    }
  });

  it("sin `at`, el día del reloj (como `precioDeLista`)", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(ENE_11);
    expect(primaDeEscritura("gemini-4-carbon")).toBe(1);
    vi.setSystemTime(ENE_12);
    expect(primaDeEscritura("gemini-4-carbon")).toBe(PRIMA_ESCRITURA_CACHE);
    expect(primaDeEscrituraAutomatica("gemini-4-carbon")).toBe(PRIMA_ESCRITURA_CACHE);
  });

  it("los vectores de paridad TS↔Python toman la prima del día de su fila, no la del reloj", () => {
    // test/helpers/paridad.ts: la fila (precio y primas) se resuelve el MISMO
    // día. Con la prima del reloj, regenerar los vectores un día u otro daría
    // ficheros distintos en cuanto entrara un caso de Gemini 4.
    vi.useFakeTimers({ toFake: ["Date"] });
    for (const reloj of [DIC_15, ENE_12]) {
      vi.setSystemTime(reloj);
      expect(filaDe("gemini-4-carbon", DIC_15)?.prima5m, `reloj ${new Date(reloj).toISOString()}`).toBe(1);
      expect(filaDe("gemini-4-carbon", DIC_15)?.prima1h).toBe(1);
      expect(filaDe("gemini-4-carbon", ENE_12)?.prima5m, `reloj ${new Date(reloj).toISOString()}`).toBe(PRIMA_ESCRITURA_CACHE);
      expect(filaDe("gemini-4-carbon", ENE_12)?.prima1h).toBe(PRIMA_ESCRITURA_CACHE);
    }
  });

  it("las demás primas no dependen del día", () => {
    for (const at of [DIC_15, ENE_12]) {
      expect(primaDeEscritura("claude-opus-5-5", at)).toBe(PRIMA_ESCRITURA_CACHE);
      expect(primaDeEscrituraAutomatica("claude-opus-5-5", at)).toBe(1);
      expect(primaDeEscritura1h("claude-opus-5-5", at)).toBe(2);
      expect(primaDeEscritura("gpt-6-sol", at)).toBe(PRIMA_ESCRITURA_CACHE);
      expect(primaDeEscritura("gpt-5.5", at)).toBe(1);
    }
  });
});

describe("las tarifas: estándar (entrada × prima) y Flex (1,25 × la entrada Flex)", () => {
  it("estándar: la escritura de cada Gemini 4 pasa de su entrada a 1,25× su entrada el 12-ene", () => {
    for (const m of GEMINI_4) {
      const entrada = CATALOGO[m]!.inputPer1k;
      expect(tarifaEstandar(m, ENE_11)!.cacheWritePer1k, m).toBeCloseTo(entrada, 15);
      expect(tarifaEstandar(m, ENE_12)!.cacheWritePer1k, m).toBeCloseTo(entrada * 1.25, 15);
    }
    // Carbon: $4.00 de entrada → $5.00 por 1M de escritura.
    expect(tarifaEstandar("gemini-4-carbon", ENE_12)!.cacheWritePer1k * 1000).toBeCloseTo(5, 12);
  });

  it("Flex: sin escritura aparte hasta el 11-ene; desde el 12-ene, 1,25 × la entrada Flex ($2.50, $2.50, $1.875, $0.9375)", () => {
    const esperada: Record<(typeof GEMINI_4)[number], number> = {
      "gemini-4-carbon": 2.5,
      "gemini-4-argon": 2.5,
      "gemini-4-neon": 1.875,
      "gemini-4-hydrogen": 0.9375,
    };
    for (const m of GEMINI_4) {
      const antes = tarifaDeTier("google", "flex", m, ENE_11)!;
      const despues = tarifaDeTier("google", "flex", m, ENE_12)!;
      expect(antes.cacheWritePer1k, m).toBeUndefined();
      expect(antes.vigenteHasta, m).toBe("2027-01-11");
      expect(despues, m).toBe(TARIFAS_DE_TIER.google.flex![m]);
      expect(despues.vigenteDesde, m).toBe("2027-01-12");
      expect(despues.cacheWritePer1k! * 1000, m).toBeCloseTo(esperada[m], 12);
      expect(despues.cacheWritePer1k!, m).toBeCloseTo(despues.inputPer1k * 1.25, 15);
      // Lo demás no cambia: entrada, salida y lectura son las de antes.
      expect([despues.inputPer1k, despues.outputPer1k, despues.cachedInputPer1k], m).toEqual([
        antes.inputPer1k,
        antes.outputPer1k,
        antes.cachedInputPer1k,
      ]);
      expect(TARIFAS_DE_TIER_ANTERIORES.google!.flex![m]!.at(-1), m).toBe(antes);
    }
  });

  it("el contraste semanal compara la escritura del día: la de Gemini 4 aparece el 12-ene", () => {
    const de = (dia: string, tramo: string) => filasPropias(dia).find((f) => f.clave === "gemini-4-carbon" && f.tramo === tramo)!.precio;
    expect(de("2027-01-11", "estandar").escritura).toBeCloseTo(0.004, 15);
    expect(de("2027-01-12", "estandar").escritura).toBeCloseTo(0.005, 15);
    expect(de("2027-01-11", "flex").escritura).toBeUndefined();
    expect(de("2027-01-12", "flex").escritura).toBeCloseTo(0.0025, 15);
  });
});

describe("gateway: la escritura que el proveedor CUENTA se tarifa a 1,25× desde el 12-ene", () => {
  const p = CATALOGO["gemini-4-carbon"]!;
  const uso = mapearUsoChat({
    prompt_tokens: 100_000,
    completion_tokens: 2_000,
    prompt_tokens_details: { cached_tokens: 60_000, cache_write_tokens: 30_000 },
  })!;
  const sinEscrituras = (10_000 / 1000) * p.inputPer1k + (60_000 / 1000) * p.cachedInputPer1k! + (2_000 / 1000) * p.outputPer1k;

  it("el 11-ene, a la entrada; el 12-ene, a 1,25× la entrada", () => {
    expect(costeMedido("gemini-4-carbon", uso, ENE_11)!.costeUsd).toBeCloseTo(sinEscrituras + (30_000 / 1000) * p.inputPer1k, 12);
    expect(costeMedido("gemini-4-carbon", uso, ENE_12)!.costeUsd).toBeCloseTo(sinEscrituras + (30_000 / 1000) * p.inputPer1k * 1.25, 12);
    // Gemini 3.8 Flash, el mismo día y el mismo conteo: sin prima (a su precio
    // de 2027, $1.50 / $7.50 / $0.15).
    const flash = costeMedido("gemini-3.8-flash", uso, ENE_12)!;
    expect(flash.costeUsd).toBeCloseTo(
      (10_000 / 1000) * 0.0015 + (60_000 / 1000) * 0.00015 + (30_000 / 1000) * 0.0015 + (2_000 / 1000) * 0.0075,
      12,
    );
  });

  it("LO QUE NO SE CUENTA NO SE TARIFA: el `usageMetadata` de Gemini no trae escrituras, y el coste es el mismo los dos días", () => {
    const nativo = usoDeGemini({ promptTokenCount: 100_000, candidatesTokenCount: 2_000, cachedContentTokenCount: 60_000 })!;
    expect(nativo.cache_creation_input_tokens ?? 0).toBe(0);
    const a = costeMedido("gemini-4-carbon", nativo, ENE_11)!.costeUsd;
    const b = costeMedido("gemini-4-carbon", nativo, ENE_12)!.costeUsd;
    expect(b).toBe(a);
    expect(b).toBeCloseTo((40_000 / 1000) * p.inputPer1k + (60_000 / 1000) * p.cachedInputPer1k! + (2_000 / 1000) * p.outputPer1k, 12);
  });
});

describe("SDK: la prima de Gemini 4 la cobra el proveedor por su cuenta, a los DOS lados del libro", () => {
  class Fijo implements Provider {
    readonly id = "fijo";
    constructor(private readonly usage: ProviderResponse["usage"]) {}
    async generate(_req: ProviderRequest): Promise<ProviderResponse> {
      return { text: "ok", usage: this.usage };
    }
  }
  const capa = (usage: ProviderResponse["usage"], ahora: number) =>
    new SavingsPipeline({ provider: new Fijo(usage), tokenizer: new TokenizerRegistry(), devUnlicensed: true, now: () => ahora } as never);
  const peticion = { model: "google/gemini-4-neon", messages: [{ role: "user", content: "hola" }] } as SavingsRequest;
  const base = { inputTokens: 20_000, outputTokens: 200, cachedInputTokens: 0 };

  it("el 12-ene: `actual` y `baselineEstimate` llevan el 0,25× de las escrituras; el ahorro no se mueve", async () => {
    const sin = (await capa(base, ENE_12).generate(peticion)).report.cost;
    const con = (await capa({ ...base, cacheWriteInputTokens: 16_000 }, ENE_12).generate(peticion)).report.cost;
    const prima = (16_000 / 1000) * CATALOGO["gemini-4-neon"]!.inputPer1k * 0.25;
    expect(con.actual).toBeCloseTo(sin.actual + prima, 10);
    expect(con.baselineEstimate).toBeCloseTo(sin.baselineEstimate + prima, 10);
    expect(con.baselineEstimate - con.actual).toBeCloseTo(sin.baselineEstimate - sin.actual, 10);
  });

  it("el 11-ene: las escrituras no cambian nada (Gemini no las cobra aparte)", async () => {
    const sin = (await capa(base, ENE_11).generate(peticion)).report.cost;
    const con = (await capa({ ...base, cacheWriteInputTokens: 16_000 }, ENE_11).generate(peticion)).report.cost;
    expect(con.actual).toBe(sin.actual);
    expect(con.baselineEstimate).toBe(sin.baselineEstimate);
  });
});

describe("Flex: el ahorro del tier con la escritura de cada día", () => {
  const entrada = { modelo: "gemini-4-carbon", tierServido: "flex", origen: "google" as const, tierLeidoDe: "cuerpo" as const };

  it("con el contador de escrituras, el 12-ene cada escritura ahorra 1,25 × (estándar − Flex)", () => {
    const uso = { inputTokens: 100_000, outputTokens: 1_000, cachedInputTokens: 20_000, cacheWriteInputTokens: 50_000 };
    const v = valorarTierServido({ ...entrada, uso, ahoraMs: ENE_12 });
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    const esperado =
      (30_000 / 1000) * (0.004 - 0.002) + (20_000 / 1000) * (0.0002 - 0.0001) + (50_000 / 1000) * (0.005 - 0.0025) + (1_000 / 1000) * (0.02 - 0.01);
    expect(v.importe).toBeCloseTo(esperado, 9);
    expect(v.basis).toBe("measured");
  });

  it("sin el contador (lo normal en Gemini), el 12-ene la cifra deja de ser `measured` y no pasa de la menor diferencia", () => {
    const uso = { inputTokens: 100_000, outputTokens: 1_000, cachedInputTokens: 20_000 };
    const antes = valorarTierServido({ ...entrada, uso, ahoraMs: ENE_11 });
    const despues = valorarTierServido({ ...entrada, uso, ahoraMs: ENE_12 });
    expect(antes.ok && despues.ok).toBe(true);
    if (!antes.ok || !despues.ok) return;
    // El 11-ene escribir ES entrada: todo desglosado, `measured`.
    expect(antes.basis).toBe("measured");
    // El 12-ene los 80.000 sin desglosar pueden ser entrada o escritura: el
    // suelo (la entrada, 0,002 por 1K de diferencia) y `estimated`.
    expect(despues.basis).toBe("estimated");
    expect(despues.importe).toBeCloseTo(antes.importe, 9);
  });
});
