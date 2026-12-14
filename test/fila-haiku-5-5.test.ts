import { describe, it, expect } from "vitest";

import {
  CATALOGO,
  PRECIOS_AL_DIA,
  claveDeCatalogo,
  precioDeLista,
  precioDeListaPropio,
  tramoPorLongitud,
  vigenciasIncoherentes,
} from "../src/pricing/catalogo.js";
import { primaDeEscritura, primaDeEscritura1h } from "../src/pricing/primas.js";
import { salidaNoRepetible } from "../src/pricing/razonamiento.js";
import { TARIFAS_DE_TIER_AL_DIA, tarifaDeTier } from "../src/pricing/tarifas-de-tier.js";

/**
 * 1.2.9 · LA FILA QUE FALTABA: claude-haiku-5-5, CON SU PRECIO POR LONGITUD.
 *
 * Sin fila, el gateway reenviaba su tráfico «not metered» (incidencia del
 * 2026-12-14: quien usa Haiku 5.5 en Claude Code no veía ni un dólar). Las
 * cifras, USD por 1M, leídas el 2026-12-14 en la página OFICIAL de precios de
 * Anthropic (https://platform.claude.com/docs/en/about-claude/pricing) y aquí
 * divididas entre mil, la unidad de CostModel:
 *
 *   · «Claude Haiku 5.5 (for prompts up to 100,000 tokens)»: entrada $0.10 ·
 *     escritura 5 min $0.125 · escritura 1 h $0.20 · lectura $0.01 · salida $0.50.
 *   · «Claude Haiku 5.5 (for prompts over 100,000 tokens)»: $0.50 · $0.625 ·
 *     $1 · $0.05 · $2.50.
 *   · Lote: $0.05 / $0.25 (hasta 100.000) y $0.25 / $1.25 (por encima).
 *
 * Y las tres filas que el mismo día se releyeron sin cambios: Fable 5.2
 * ($8 / $0.20 / $40), Opus 5.5 ($4 / $0.20 / $20) y Sonnet 5.5 ($2 / $0.10 / $10).
 */

const HAIKU = "claude-haiku-5-5";
const AL_DIA = Date.parse(`${PRECIOS_AL_DIA}T12:00:00Z`);
const CORTO = { inputPer1k: 0.0001, outputPer1k: 0.0005, cachedInputPer1k: 0.00001 };
const LARGO = { inputPer1k: 0.0005, outputPer1k: 0.0025, cachedInputPer1k: 0.00005 };

describe("claude-haiku-5-5 · la fila es la de la página oficial", () => {
  it("fila propia con las cifras publicadas, con y sin prefijo de proveedor", () => {
    expect(CATALOGO[HAIKU]).toEqual(CORTO);
    for (const m of [HAIKU, `anthropic/${HAIKU}`, `openrouter/anthropic/${HAIKU}`]) {
      expect(claveDeCatalogo(m), m).toBe(HAIKU);
      expect(precioDeLista(m, AL_DIA), m).toBe(CATALOGO[HAIKU]);
      expect(precioDeListaPropio(m, AL_DIA), m).toBe(CATALOGO[HAIKU]);
    }
  });

  it("no es la fila de Haiku 4.5 (diez veces más cara) ni la hereda ninguna versión vecina", () => {
    expect(CATALOGO[HAIKU]).not.toEqual(CATALOGO["claude-haiku-4-5"]);
    expect(CATALOGO["claude-haiku-4-5"]!.inputPer1k / CATALOGO[HAIKU]!.inputPer1k).toBeCloseTo(10, 9);
    expect(precioDeLista("claude-haiku-5-6")).toBeUndefined();
    expect(precioDeLista("claude-haiku-5")).toBeUndefined();
    expect(precioDeLista("claude-haiku-5-5x")).toBeUndefined();
    // La instantánea fechada sí es el mismo modelo.
    expect(claveDeCatalogo("claude-haiku-5-5-20261201")).toBe(HAIKU);
    expect(precioDeListaPropio("claude-haiku-5-5-20261201", AL_DIA)).toBe(CATALOGO[HAIKU]);
    // Y Haiku 4.5 sigue siendo Haiku 4.5.
    expect(claveDeCatalogo("claude-haiku-4-5-20251001")).toBe("claude-haiku-4-5");
  });

  it("escrituras de caché: $0.125 (5 min) y $0.20 (1 h) en el tramo corto", () => {
    expect(CATALOGO[HAIKU]!.inputPer1k * primaDeEscritura(HAIKU)).toBeCloseTo(0.000125, 12);
    expect(CATALOGO[HAIKU]!.inputPer1k * primaDeEscritura1h(HAIKU)).toBeCloseTo(0.0002, 12);
  });

  it("razona por defecto: su salida no se acredita por referencia", () => {
    expect(salidaNoRepetible(HAIKU)).toBe("reasoning-model");
  });

  it("lote: la mitad exacta del tramo corto, con su fuente y su fecha", () => {
    const lote = tarifaDeTier("anthropic", "batch", HAIKU, AL_DIA);
    expect(lote).toMatchObject({ inputPer1k: 0.00005, outputPer1k: 0.00025, cachedInputPer1k: 0.000005, cacheWritePer1k: 0.0000625 });
    expect(lote?.fuente).toBe("https://platform.claude.com/docs/en/about-claude/pricing");
    expect(lote?.consultado).toBe("2026-12-14");
    expect(lote!.consultado <= TARIFAS_DE_TIER_AL_DIA).toBe(true);
  });
});

describe("claude-haiku-5-5 · el precio por longitud del prompt", () => {
  it("el tramo largo es el publicado: 5× en entrada, lectura y salida, por encima de 100.000 tokens", () => {
    const t = tramoPorLongitud(HAIKU);
    expect(t).toEqual({ masDeTokens: 100_000, precio: LARGO });
    expect(t!.precio.inputPer1k * primaDeEscritura(HAIKU)).toBeCloseTo(0.000625, 12);
    expect(t!.precio.inputPer1k * primaDeEscritura1h(HAIKU)).toBeCloseTo(0.001, 12);
  });

  it("el umbral es estricto: 100.000 justos paga el corto, 100.001 el largo", () => {
    expect(precioDeLista(HAIKU, AL_DIA, 100_000)).toEqual(CORTO);
    expect(precioDeLista(HAIKU, AL_DIA, 100_001)).toEqual(LARGO);
    expect(precioDeLista(HAIKU, AL_DIA, 9_000)).toEqual(CORTO);
    expect(precioDeLista(HAIKU, AL_DIA, 900_000)).toEqual(LARGO);
    expect(precioDeListaPropio(`anthropic/${HAIKU}`, AL_DIA, 250_000)).toEqual(LARGO);
    expect(precioDeListaPropio("claude-haiku-5-5-20261201", AL_DIA, 250_000)).toEqual(LARGO);
  });

  it("sin longitud (o con una que no es un número) rige el corto: la fila de siempre", () => {
    expect(precioDeLista(HAIKU, AL_DIA)).toBe(CATALOGO[HAIKU]);
    expect(precioDeLista(HAIKU, AL_DIA, Number.NaN)).toBe(CATALOGO[HAIKU]);
    expect(precioDeLista(HAIKU, AL_DIA, undefined)).toBe(CATALOGO[HAIKU]);
  });

  it("ningún otro modelo cambia de precio por la longitud", () => {
    for (const k of Object.keys(CATALOGO)) {
      if (k === HAIKU) continue;
      expect(tramoPorLongitud(k), k).toBeUndefined();
      expect(precioDeLista(k, AL_DIA, 900_000), k).toBe(precioDeLista(k, AL_DIA));
    }
  });

  it("la vigencia y los tramos siguen coherentes", () => {
    expect(vigenciasIncoherentes()).toEqual([]);
  });
});

describe("releídas el 2026-12-14 contra la página oficial, sin cambios", () => {
  it.each([
    ["claude-fable-5-2", { inputPer1k: 0.008, outputPer1k: 0.04, cachedInputPer1k: 0.0002 }],
    ["claude-opus-5-5", { inputPer1k: 0.004, outputPer1k: 0.02, cachedInputPer1k: 0.0002 }],
    ["claude-sonnet-5-5", { inputPer1k: 0.002, outputPer1k: 0.01, cachedInputPer1k: 0.0001 }],
  ] as const)("%s", (id, oficial) => {
    expect(CATALOGO[id]).toEqual(oficial);
    expect(precioDeLista(id, AL_DIA)).toBe(CATALOGO[id]);
  });
});
