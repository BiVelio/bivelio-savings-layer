/**
 * LOS DATOS DEL CONECTOR MCP REMOTO (fase 5A) — `pnpm tsx scripts/mcp-remoto-datos.ts`.
 *
 * El conector público de mcp.untwice.com vive en apps/web, y la web NO importa
 * de src/ ni de docs/ al ejecutarse: el despliegue de Next no arrastra ficheros
 * de fuera de apps/web (lo mismo que el SKILL.md embebido, lib/skill/contenido.ts).
 * Por eso lo que el conector enseña se COPIA aquí a un módulo generado:
 *
 *  - el catálogo de precios de lista (src/pricing/catalogo.ts): los tramos de
 *    cada clave, las retiradas, las vetadas y los tramos por longitud, con la
 *    versión del catálogo (`PRECIOS_AL_DIA`);
 *  - las guías por terminal (docs/terminales/*.md, salvo el README, que es el
 *    índice común y pasa del tope de tamaño), con los enlaces relativos
 *    convertidos en enlaces a GitHub.
 *
 * La verja es test/mcp-remoto-web.test.ts: vuelve a generar el módulo en memoria
 * y exige que sea BYTE-IDÉNTICO al de apps/web. Si el catálogo o una guía
 * cambian, ese test falla y dice que se ejecute este script.
 *
 * Sin red, sin variables de entorno y sin escribir nada más que el módulo.
 */
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  CATALOGO,
  PRECIOS_AL_DIA,
  SIN_FILA_PROPIA,
  clavesRetiradas,
  tramoPorLongitud,
  tramosDePrecio,
} from "../src/pricing/catalogo.js";

const RAIZ = fileURLToPath(new URL("..", import.meta.url));
export const DESTINO = join(RAIZ, "apps", "web", "lib", "mcp", "datos.generado.ts");
const GUIAS = join(RAIZ, "docs", "terminales");
const BASE_GITHUB = "https://github.com/BiVelio/bivelio-savings-layer/blob/main/docs/terminales/";

/** El nombre público de cada guía (el fichero, salvo la que tiene nombre en castellano). */
const ID_DE_GUIA: Readonly<Record<string, string>> = { "no-soportados": "not-supported" };

/** Los enlaces relativos a otra guía (`](codex.md)`, `](README.md#ancla)`) pasan a GitHub; los de ancla sola se quedan. */
export function enlacesAbsolutos(md: string): string {
  return md.replace(/\]\((?!https?:|#|mailto:)([A-Za-z0-9._-]+\.md)(#[^)\s]*)?\)/g, (_m, fichero: string, ancla?: string) => `](${BASE_GITHUB}${fichero}${ancla ?? ""})`);
}

/** Las guías, por id, en orden alfabético. */
export function guias(): Record<string, string> {
  const salida: Record<string, string> = {};
  for (const f of readdirSync(GUIAS).filter((n) => n.endsWith(".md") && n !== "README.md").sort()) {
    const base = f.slice(0, -3);
    salida[ID_DE_GUIA[base] ?? base] = enlacesAbsolutos(readFileSync(join(GUIAS, f), "utf8"));
  }
  return Object.fromEntries(Object.entries(salida).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

/** Los tramos de cada clave con precio en algún día (las del catálogo y las retiradas), en orden alfabético. */
export function tramos(): Record<string, unknown[]> {
  const claves = [...new Set([...Object.keys(CATALOGO), ...clavesRetiradas()])].sort();
  return Object.fromEntries(
    claves.map((k) => [
      k,
      tramosDePrecio(k).map((t) => ({
        ...(t.vigenteDesde !== undefined ? { vigenteDesde: t.vigenteDesde } : {}),
        ...(t.vigenteHasta !== undefined ? { vigenteHasta: t.vigenteHasta } : {}),
        precio: {
          inputPer1k: t.precio.inputPer1k,
          outputPer1k: t.precio.outputPer1k,
          ...(t.precio.cachedInputPer1k !== undefined ? { cachedInputPer1k: t.precio.cachedInputPer1k } : {}),
        },
      })),
    ]),
  );
}

export function porLongitud(): Record<string, unknown> {
  const salida: Record<string, unknown> = {};
  for (const k of Object.keys(CATALOGO).sort()) {
    const t = tramoPorLongitud(k);
    if (t) {
      salida[k] = {
        masDeTokens: t.masDeTokens,
        precio: {
          inputPer1k: t.precio.inputPer1k,
          outputPer1k: t.precio.outputPer1k,
          ...(t.precio.cachedInputPer1k !== undefined ? { cachedInputPer1k: t.precio.cachedInputPer1k } : {}),
        },
      };
    }
  }
  return salida;
}

const json = (v: unknown) => JSON.stringify(v, null, 2);

/** El módulo entero, tal como se escribe. */
export function modulo(): string {
  return `/* eslint-disable */
// GENERADO por scripts/mcp-remoto-datos.ts — NO SE EDITA A MANO.
// La verja (test/mcp-remoto-web.test.ts) exige que sea byte a byte lo que ese
// script genera desde src/pricing/catalogo.ts y docs/terminales/. Si falla:
//   pnpm tsx scripts/mcp-remoto-datos.ts

export interface PrecioPor1k {
  readonly inputPer1k: number;
  readonly outputPer1k: number;
  readonly cachedInputPer1k?: number;
}

export interface TramoDePrecio {
  readonly vigenteDesde?: string;
  readonly vigenteHasta?: string;
  readonly precio: PrecioPor1k;
}

/** La versión del catálogo: el día de su último cambio (src/pricing/catalogo.ts). */
export const PRECIOS_AL_DIA = ${JSON.stringify(PRECIOS_AL_DIA)};

/** Los tramos de precio de cada clave del catálogo, también de las retiradas. */
export const TRAMOS: Readonly<Record<string, readonly TramoDePrecio[]>> = ${json(tramos())};

/** Las claves retiradas: el catálogo las conoce, sin precio desde su último tramo. */
export const CLAVES_RETIRADAS: readonly string[] = ${json([...clavesRetiradas()].sort())};

/** Ids que NO heredan la fila de su pariente (otro precio publicado, o ninguno). */
export const SIN_FILA_PROPIA: readonly string[] = ${json([...SIN_FILA_PROPIA])};

/** El precio de una fila cuando el prompt pasa de \`masDeTokens\`. */
export const TRAMOS_POR_LONGITUD: Readonly<Record<string, { readonly masDeTokens: number; readonly precio: PrecioPor1k }>> = ${json(porLongitud())};

/** Las guías por terminal (docs/terminales/<id>.md), con los enlaces relativos llevados a GitHub. */
export const GUIAS_DE_TERMINAL: Readonly<Record<string, string>> = ${json(guias())};
`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  writeFileSync(DESTINO, modulo());
  console.log(`escrito ${DESTINO}`);
}
