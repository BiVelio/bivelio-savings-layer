import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { GUIAS_DE_TERMINAL, SIN_FILA_PROPIA as SIN_FILA_WEB, TRAMOS } from "../apps/web/lib/mcp/datos.generado.js";
import { VERSION_DEL_PAQUETE_EN_NPM, textoParaEmpezar } from "../apps/web/lib/mcp/herramientas.js";
import {
  BASE_DEL_PRECIO,
  INICIO_INFERIDO,
  INSTANTANEAS_CON_PRECIO_PROPIO,
  claveDeCatalogo as claveWeb,
  porQueNoHereda,
  sinPrecioDesde,
  tramoPorLongitud as largoWeb,
  tramosDelDia,
} from "../apps/web/lib/mcp/precios.js";
import { FRASE_DEPENDENCIA_GATEWAY } from "../gateway/textos-publicos.js";
import { DESTINO, modulo } from "../scripts/mcp-remoto-datos.js";
import {
  PRECIOS_AL_DIA,
  SIN_FILA_PROPIA,
  claveDeCatalogo,
  precioDeLista,
  precioDeListaPropio,
  sinPrecioDeCatalogo,
  tramoPorLongitud,
  tramosDePrecio,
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
 *  2. el emparejador da, id a id, lo mismo que `claveDeCatalogo`, y los precios,
 *     día a día, los de `precioDeListaPropio` (la fila propia del modelo, nunca la
 *     de un pariente) y `sinPrecioDeCatalogo`. Solo es más estricto con las
 *     instantáneas: fecha del calendario, escrita entera, no futura, y sin precio
 *     propio publicado distinto. Y lo que el catálogo solo dice en comentarios
 *     (hora punta, cambio desde yuanes, fecha inferida) está en las mismas claves;
 *  3. la versión de npm que nombra el conector existe (está en el CHANGELOG y
 *     no pasa de package.json), get_started la fija en sus comandos y ninguna
 *     guía nombra una más nueva;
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
    `${k}-2026-02-30`,
    `${k}-99999999`,
    `${k}-2026-0101`,
    `${k}-202601-01`,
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

  ids.push(...INSTANTANEAS_CON_PRECIO_PROPIO, "gpt-4o-2024-08-06");

  /** La fecha que lleva detrás un id, escrita de una de las dos formas que valen. */
  const fechaDe = (id: string) => {
    const m = /-(?:(\d{4})-(\d{2})-(\d{2})|(\d{4})(\d{2})(\d{2}))$/.exec(id);
    return m ? `${m[1] ?? m[4]}-${m[2] ?? m[5]}-${m[3] ?? m[6]}` : undefined;
  };
  /** Lo único en lo que la web es más estricta que el paquete: instantáneas imposibles, con la fecha mal escrita, futuras o con otro precio publicado. */
  const masEstricta = (id: string, dia: string) => {
    if (/-(\d{4}-\d{4}|\d{6}-\d{2})$/.test(id)) return true;
    const fecha = fechaDe(id);
    if (fecha === undefined) return false;
    return fecha === "2026-02-30" || fecha === "9999-99-99" || fecha > dia || INSTANTANEAS_CON_PRECIO_PROPIO.has(id);
  };
  /** La clave si el id recibe su precio. */
  const propia = (id: string, dia: string) => {
    const clave = claveWeb(id);
    return clave !== undefined && porQueNoHereda(id, clave, dia) === undefined ? clave : undefined;
  };

  it("la clave de cada id es la del paquete, y solo la recibe la propia clave o una instantánea con fecha", () => {
    for (const id of ids) expect(claveWeb(id), id).toBe(claveDeCatalogo(id));
    for (const k of Object.keys(TRAMOS)) {
      for (const id of [k, `openai/${k}`]) expect(propia(id, "1970-01-01"), id).toBe(k);
      for (const id of [`${k}-2026-01-01`, `${k}-20260101`]) {
        expect(propia(id, "2026-01-01"), id).toBe(k);
        expect(propia(id, "2025-12-31"), id).toBeUndefined();
      }
      for (const id of [`${k}-2026-02-30`, `${k}-99999999`, `${k}-2026-0101`, `${k}-202601-01`]) expect(propia(id, "9999-12-31"), id).toBeUndefined();
      // Salvo que el catálogo tenga esa clave tal cual (gemini-3-flash-preview).
      for (const id of [`${k}-latest`, `${k}-chat-latest`, `${k}-preview`, `${k}-preview-05-20`, `${k}-exp`]) expect(propia(id, PRECIOS_AL_DIA), id).toBe(id in TRAMOS ? id : undefined);
    }
  });

  it("el precio de cada id en cada día, y desde cuándo no lo tiene", () => {
    let comparados = 0;
    for (const id of ids) {
      for (const dia of dias) {
        const t = Date.parse(`${dia}T12:00:00Z`);
        const clave = propia(id, dia);
        const precio = clave === undefined ? undefined : tramosDelDia(clave, dia).tramo?.precio;
        expect(precio, `${id} ${dia}`).toEqual(masEstricta(id, dia) ? undefined : precioDeListaPropio(id, t));
        if (clave !== undefined && precio === undefined) expect(sinPrecioDeCatalogo(id, t), `${id} ${dia}`).toEqual({ clave, desde: sinPrecioDesde(clave, dia) });
        comparados++;
      }
    }
    expect(comparados).toBeGreaterThan(10_000);
  });

  it("el tramo siguiente es el que va detrás en el catálogo, sin hueco", () => {
    let conSiguiente = 0;
    for (const k of Object.keys(TRAMOS)) {
      const tramos = tramosDePrecio(k);
      for (const dia of dias) {
        const { tramo, siguiente } = tramosDelDia(k, dia);
        if (tramo === undefined) continue;
        const i = tramos.findIndex((t) => t.vigenteDesde === tramo.vigenteDesde && t.vigenteHasta === tramo.vigenteHasta);
        expect(siguiente?.precio, `${k} ${dia}`).toEqual(tramos[i + 1]?.precio);
        if (siguiente === undefined) continue;
        expect(siguiente.vigenteDesde, `${k} ${dia}`).toBe(tramo.vigenteHasta);
        conSiguiente++;
      }
    }
    expect(conSiguiente).toBeGreaterThan(0);
  });

  it("cada instantánea con precio propio cuelga de una clave del catálogo, y el paquete sí le daría el de la clave", () => {
    for (const id of INSTANTANEAS_CON_PRECIO_PROPIO) {
      const clave = claveWeb(id)!;
      expect(precioDeLista(id, Date.parse(`${PRECIOS_AL_DIA}T12:00:00Z`)), id).toEqual(tramosDelDia(clave, PRECIOS_AL_DIA).tramo!.precio);
      expect(porQueNoHereda(id, clave, PRECIOS_AL_DIA), id).toContain("published a price of its own");
    }
  });

  const fuente = readFileSync(join(RAIZ, "src", "pricing", "catalogo.ts"), "utf8");

  it("`priceBasis` va en las claves que el catálogo comenta como hora punta o convertidas desde yuanes, y en ninguna más", () => {
    const esperadas: Record<string, string> = {};
    for (const m of fuente.matchAll(/^ {2}"([^"]+)":\s*\{[^}]*\}, \/\/ (.+)$/gm)) {
      const cambio = /^¥.* a (\d+),(\d+) CNY\/USD$/.exec(m[2]!);
      if (m[2] === "peak; off-peak half") esperadas[m[1]!] = "peak-hour rate; off-peak is half";
      else if (cambio) esperadas[m[1]!] = `converted from CNY at ${cambio[1]}.${cambio[2]} CNY/USD`;
    }
    expect(Object.keys(esperadas).length).toBeGreaterThanOrEqual(4);
    // La región de qwen-plus no está en el catálogo: sale de la página de precios de Alibaba (17-12-2026).
    esperadas["qwen-plus"] = "Chinese mainland and Global deployment rate, for prompts up to 128K tokens; the International (Singapore) rate is higher";
    expect({ ...BASE_DEL_PRECIO }).toEqual(esperadas);
  });

  it("⛔ `fromBasis` va en las fechas que el catálogo comenta como INFERIDAS, y en ninguna más", () => {
    // El comentario pegado encima de cada fila de VIGENCIA_DE_FILA.
    const vigencias = /const VIGENCIA_DE_FILA[^=]*= \{\n([\s\S]*?)\n\};/.exec(fuente)![1]!;
    const inferidas = [...vigencias.matchAll(/((?: {2}\/\/.*\n)+) {2}"([^"]+)": \{ vigenteDesde: "([\d-]+)"/g)].filter((m) => m[1]!.includes("INFERID")).map((m) => `${m[2]} ${m[3]}`);
    expect(inferidas).toEqual(["gpt-5.6-sol 2026-12-01"]);
    expect(Object.keys(INICIO_INFERIDO)).toEqual(inferidas);
    for (const t of Object.values(INICIO_INFERIDO)) expect(t).toMatch(/^inferred: /);
  });

  it("los tramos por longitud son los del paquete", () => {
    for (const k of Object.keys(TRAMOS)) expect(largoWeb(k), k).toEqual(tramoPorLongitud(k));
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

  it("⛔ get_started fija esa versión en sus comandos, y solo esa", () => {
    const versiones = [...textoParaEmpezar().matchAll(/@bivelio\/savings-layer@([\w.-]*\w)/g)].map((m) => m[1]);
    expect(versiones.length).toBeGreaterThan(0);
    expect(new Set(versiones)).toEqual(new Set([VERSION_DEL_PAQUETE_EN_NPM]));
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
