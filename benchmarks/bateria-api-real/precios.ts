/**
 * PRECIOS DE LISTA para el contador de gasto del arnés (no para el producto).
 * Primero el catálogo del producto (src/pricing/catalogo.ts); si el modelo no
 * tiene fila, una tabla propia y citada. Sirve para valorar el `usage` que
 * devuelve el proveedor cuando no hay otro contador (llamadas directas del SDK).
 */
import { claveDeCatalogo, CATALOGO } from "../../src/pricing/catalogo.js";

export interface Precio {
  inputPer1k: number;
  outputPer1k: number;
  cachedInputPer1k: number;
  /** De dónde sale. */
  fuente: string;
}

/**
 * Modelos sin fila en el catálogo del producto a 14-12-2026. Haiku 5.5: 0,10 $ y
 * 0,50 $ por millón (tabla de modelos de la referencia de la API de Claude, en
 * caché a 03-11-2026). Su lectura de caché no figura en esa tabla: se usa 0,1× la
 * entrada, la regla general de Anthropic, y es una INFERENCIA.
 */
export const FUERA_DE_CATALOGO: Record<string, Precio> = {
  "claude-haiku-5-5": {
    inputPer1k: 0.0001,
    outputPer1k: 0.0005,
    cachedInputPer1k: 0.00001,
    fuente: "tabla de modelos de la referencia de la API de Claude (caché del 03-11-2026); lectura de caché inferida a 0,1×",
  },
};

export function precioDe(modelo: string): Precio | null {
  const id = modelo.replace(/^[a-z]+\//, "");
  const clave = claveDeCatalogo(id);
  const fila = clave ? CATALOGO[clave] : undefined;
  if (clave && fila) return { inputPer1k: fila.inputPer1k, outputPer1k: fila.outputPer1k, cachedInputPer1k: fila.cachedInputPer1k ?? fila.inputPer1k, fuente: `catálogo del producto (${clave})` };
  for (const [k, p] of Object.entries(FUERA_DE_CATALOGO)) if (id.startsWith(k)) return p;
  return null;
}

export interface UsoAnthropic {
  input_tokens?: number;
  output_tokens?: number;
  cache_read_input_tokens?: number;
  cache_creation_input_tokens?: number;
  cache_creation?: { ephemeral_5m_input_tokens?: number; ephemeral_1h_input_tokens?: number };
}

/** Coste de lista de un `usage` de Anthropic: escrituras de 5 min a 1,25× y de 1 h a 2×. */
export function costeDeUso(modelo: string, u: UsoAnthropic): number | null {
  const p = precioDe(modelo);
  if (!p) return null;
  const escritas = u.cache_creation_input_tokens ?? 0;
  const de1h = u.cache_creation?.ephemeral_1h_input_tokens ?? 0;
  const de5m = u.cache_creation?.ephemeral_5m_input_tokens ?? Math.max(0, escritas - de1h);
  return (
    ((u.input_tokens ?? 0) * p.inputPer1k +
      (u.output_tokens ?? 0) * p.outputPer1k +
      (u.cache_read_input_tokens ?? 0) * p.cachedInputPer1k +
      de5m * p.inputPer1k * 1.25 +
      de1h * p.inputPer1k * 2) /
    1000
  );
}
