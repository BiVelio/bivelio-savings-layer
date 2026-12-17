import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { GUIAS_DE_TERMINAL, SIN_FILA_PROPIA as SIN_FILA_WEB, TRAMOS } from "../apps/web/lib/mcp/datos.generado.js";
import { VERSION_DEL_PAQUETE_EN_NPM, textoParaEmpezar } from "../apps/web/lib/mcp/herramientas.js";
import { clavePropia as claveWeb, precioPropio as precioWeb, sinPrecioPropio as sinPrecioWeb } from "../apps/web/lib/mcp/precios.js";
import { FRASE_DEPENDENCIA_GATEWAY } from "../gateway/textos-publicos.js";
import { DESTINO, modulo } from "../scripts/mcp-remoto-datos.js";
import {
  PRECIOS_AL_DIA,
  SIN_FILA_PROPIA,
  claveDeCatalogo,
  precioDeListaPropio,
  sinPrecioDeCatalogo,
  tramoPorLongitud,
} from "../src/pricing/catalogo.js";

/**
 * LA VERJA DEL CONECTOR MCP PÚBLICO (fase 5A, apps/web/lib/mcp/).
 *
 * La web no importa de src/ al ejecutarse, así que el conector lleva su copia
 * del catálogo de precios y de las guías por terminal (datos.generado.ts) y su
 * copia del emparejador de modelos (precios.ts). Las dos pueden derivar en
 * silencio; esto lo impide:
 *
 *  1. el módulo generado es BYTE A BYTE lo que genera hoy
 *     scripts/mcp-remoto-datos.ts desde src/ y docs/;
 *  2. el emparejador da, id a id y día a día, lo mismo que `precioDeListaPropio`
 *     (la fila propia del modelo, nunca la de un pariente) y, en los ids con
 *     fila propia, lo mismo que `claveDeCatalogo` y `sinPrecioDeCatalogo`;
 *  3. la versión de npm que nombra el conector existe (está en el CHANGELOG y
 *     no pasa de package.json), y ninguna guía nombra una más nueva;
 *  4. `get_started` cuenta la dependencia de arranque con las palabras del paquete.
 */

const RAIZ = fileURLToPath(new URL("..", import.meta.url));

beforeAll(() => {
  // Ni un fichero de precios del usuario: los dos lados comparan solo el catálogo.
  vi.stubEnv("BVSALA_PRICES_FILE", "");
});
afterAll(() => {
  vi.unstubAllEnvs();
});

describe("1 · el módulo generado", () => {
  it("⛔ es byte a byte lo que genera el script hoy (si falla: pnpm tsx scripts/mcp-remoto-datos.ts)", () => {
    expect(readFileSync(DESTINO, "utf8")).toBe(modulo());
  });

  it("lleva la versión del catálogo y todas las vetadas", () => {
    expect(readFileSync(DESTINO, "utf8")).toContain(`export const PRECIOS_AL_DIA = "${PRECIOS_AL_DIA}";`);
    expect([...SIN_FILA_WEB]).toEqual([...SIN_FILA_PROPIA]);
  });
});

describe("2 · el emparejador de la web dice lo mismo que el del paquete", () => {
  const claves = [...Object.keys(TRAMOS), ...SIN_FILA_PROPIA];
  // Cada clave, y las formas en que llega un id: con prefijo de proveedor, con
  // instantánea fechada, con alias del mismo modelo, con variante y con versión menor.
  const ids = claves.flatMap((k) => [
    k,
    `openai/${k}`,
    `vendor/sub/${k}`,
    `${k}-2026-01-01`,
    `${k}-20260101`,
    `${k}-latest`,
    `${k}-chat-latest`,
    `${k}-preview`,
    `${k}-preview-05-20`,
    `${k}-exp`,
    `${k}-mini`,
    `${k}-tts`,
    `${k}:free`,
    `${k}-9`,
    `${k}.5`,
    `${k}_x`,
    k.toUpperCase(),
  ]);
  ids.push("", "gpt", "claude", "gemini-9", "o3-deep-research-2026-01-01", "mistral-large");
  // Cada borde de cada tramo, el día de antes, el del catálogo y dos lejanos.
  const dias = new Set<string>([PRECIOS_AL_DIA, "2024-01-01", "2026-01-01", "2030-06-30"]);
  for (const tramos of Object.values(TRAMOS)) {
    for (const t of tramos) {
      for (const f of [t.vigenteDesde, t.vigenteHasta]) {
        if (!f) continue;
        dias.add(f);
        dias.add(new Date(Date.parse(`${f}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10));
      }
    }
  }

  it("la clave de cada id: la del paquete, o ninguna si la heredaría de un pariente", () => {
    let propias = 0;
    for (const id of ids) {
      const clave = claveWeb(id);
      if (clave === undefined) continue;
      propias++;
      expect(clave, id).toBe(claveDeCatalogo(id));
    }
    expect(propias).toBeGreaterThanOrEqual(5 * Object.keys(TRAMOS).length);
    for (const k of Object.keys(TRAMOS)) {
      for (const id of [k, `openai/${k}`, `${k}-2026-01-01`, `${k}-20260101`]) expect(claveWeb(id), id).toBe(k);
      // Salvo que el catálogo tenga esa clave tal cual (gemini-3-flash-preview).
      for (const id of [`${k}-latest`, `${k}-chat-latest`, `${k}-preview`, `${k}-preview-05-20`, `${k}-exp`]) expect(claveWeb(id), id).toBe(id in TRAMOS ? id : undefined);
    }
  });

  it("el precio de cada id en cada día, con y sin prompt largo", () => {
    let comparados = 0;
    for (const id of ids) {
      for (const dia of dias) {
        const t = Date.parse(`${dia}T12:00:00Z`);
        for (const tokens of [undefined, 100_000, 100_001, 5_000_000]) {
          expect(precioWeb(id, dia, tokens), `${id} ${dia} ${tokens}`).toEqual(precioDeListaPropio(id, t, tokens));
          comparados++;
        }
      }
    }
    expect(comparados).toBeGreaterThan(10_000);
  });

  it("lo que el catálogo conoce sin precio ese día", () => {
    for (const id of ids) {
      for (const dia of dias) {
        const esperado = claveWeb(id) === undefined ? undefined : sinPrecioDeCatalogo(id, Date.parse(`${dia}T12:00:00Z`));
        expect(sinPrecioWeb(id, dia), `${id} ${dia}`).toEqual(esperado);
      }
    }
  });

  it("los tramos por longitud son los del paquete", () => {
    for (const k of Object.keys(TRAMOS)) {
      const t = tramoPorLongitud(k);
      if (t) expect(precioWeb(k, PRECIOS_AL_DIA, t.masDeTokens + 1), k).toEqual(t.precio);
    }
  });
});

describe("3 · la versión de npm que nombra el conector", () => {
  const mayor = (a: string, b: string) => {
    const x = a.split(".").map(Number);
    const y = b.split(".").map(Number);
    for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i]! > y[i]!;
    return false;
  };

  it("está publicada: tiene su sección en el CHANGELOG y no pasa de package.json", () => {
    const pkg = JSON.parse(readFileSync(join(RAIZ, "package.json"), "utf8")) as { version: string };
    expect(mayor(VERSION_DEL_PAQUETE_EN_NPM, pkg.version), `${VERSION_DEL_PAQUETE_EN_NPM} > ${pkg.version}`).toBe(false);
    expect(readFileSync(join(RAIZ, "CHANGELOG.md"), "utf8")).toMatch(new RegExp(`^## ${VERSION_DEL_PAQUETE_EN_NPM.replace(/\./g, "\\.")} — `, "m"));
  });

  it("⛔ ninguna guía embebida nombra una versión del paquete más nueva que esa", () => {
    for (const [id, md] of Object.entries(GUIAS_DE_TERMINAL)) {
      for (const m of md.matchAll(/@bivelio\/savings-layer@(\d+\.\d+\.\d+)/g)) {
        expect(mayor(m[1]!, VERSION_DEL_PAQUETE_EN_NPM), `${id}: ${m[0]}`).toBe(false);
      }
    }
  });
});

describe("4 · lo que get_started dice de la dependencia de arranque", () => {
  it("es, palabra por palabra, lo que dice el paquete (gateway/textos-publicos.ts)", () => {
    const frase = "BIVELIO_SERVICE_KEY set, the gateway needs savings.bivelio.com to start (or a valid BIVELIO_LICENSE_KEY as a fallback); once running it keeps serving without it. With no key there is no such dependency.";
    expect(FRASE_DEPENDENCIA_GATEWAY).toContain(frase);
    expect(textoParaEmpezar()).toContain(frase);
  });
});
