import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  GUIA_CLAUDE_CODE_A_MANO,
  GUIA_GARANTIAS,
  GUIA_INDICE,
  GUIA_LOG,
  GUIA_PRECIOS_A_MANO,
  GUIA_WINDOWS,
  URL_GUIAS_DE_TERMINALES,
} from "../gateway/textos-publicos.js";

/**
 * paquete-H1 (auditoría del 15-12-2026) · LOS MENSAJES QUE MANDAN A UNA GUÍA
 * LLEVAN SU URL ENTERA, Y EL ANCLA EXISTE.
 *
 * `bvsala doctor`, el resumen de salida de los envoltorios, el aviso de tráfico
 * degradado y el arranque en Windows decían «docs/terminales/README.md»: una
 * ruta relativa que quien lee la terminal no tiene dónde abrir. Ahora llevan
 * https://github.com/BiVelio/bivelio-savings-layer/blob/main/docs/terminales/…
 * con el ancla de la sección. Este test falla si una línea de código del
 * gateway o del SDK vuelve a citar `docs/` sin la URL delante, o si un ancla
 * deja de existir porque alguien renombró el título.
 */

const RAIZ = fileURLToPath(new URL("..", import.meta.url));

function ficherosTs(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const ruta = join(dir, n);
    if (statSync(ruta).isDirectory()) return ficherosTs(ruta);
    return n.endsWith(".ts") ? [ruta] : [];
  });
}

/** El ancla que GitHub da a un título de Markdown. */
function anclaDeGitHub(titulo: string): string {
  return titulo
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/ /g, "-");
}

/** Las anclas de un fichero de docs/terminales, con su sufijo -1, -2… si se repiten, como GitHub. */
function anclasDe(fichero: string): Set<string> {
  const md = readFileSync(join(RAIZ, "docs", "terminales", fichero), "utf8");
  const vistas = new Map<string, number>();
  const anclas = new Set<string>();
  let enBloque = false;
  for (const linea of md.split("\n")) {
    if (/^\s*```/.test(linea)) enBloque = !enBloque;
    if (enBloque) continue;
    const m = /^#{1,6}\s+(.+?)\s*#*\s*$/.exec(linea);
    if (!m) continue;
    const base = anclaDeGitHub(m[1]!);
    const n = vistas.get(base) ?? 0;
    vistas.set(base, n + 1);
    anclas.add(n === 0 ? base : `${base}-${n}`);
  }
  return anclas;
}

describe("paquete-H1 · las guías por terminal se citan con su URL entera", () => {
  it("la regla de las anclas es la de GitHub (los títulos de verdad de las guías)", () => {
    expect(anclaDeGitHub("2 · Checking that it meters: the gateway log")).toBe("2--checking-that-it-meters-the-gateway-log");
    expect(anclaDeGitHub("Manual: `ANTHROPIC_BASE_URL`")).toBe("manual-anthropic_base_url");
    expect(anclaDeGitHub("3 · Windows")).toBe("3--windows");
  });

  it.each([
    ["GUIA_INDICE", GUIA_INDICE],
    ["GUIA_LOG", GUIA_LOG],
    ["GUIA_PRECIOS_A_MANO", GUIA_PRECIOS_A_MANO],
    ["GUIA_GARANTIAS", GUIA_GARANTIAS],
    ["GUIA_WINDOWS", GUIA_WINDOWS],
    ["GUIA_CLAUDE_CODE_A_MANO", GUIA_CLAUDE_CODE_A_MANO],
  ])("%s apunta a un fichero que existe y a un ancla que existe", (_n, url) => {
    expect(url.startsWith(URL_GUIAS_DE_TERMINALES)).toBe(true);
    const [fichero, ancla] = url.slice(URL_GUIAS_DE_TERMINALES.length).split("#") as [string, string | undefined];
    expect(ancla, url).toBeDefined();
    expect(anclasDe(fichero), url).toContain(ancla);
  });

  it("⛔ ninguna línea de código del gateway ni del SDK cita `docs/` sin la URL de GitHub delante", () => {
    const sueltas: string[] = [];
    for (const f of [...ficherosTs(join(RAIZ, "gateway")), ...ficherosTs(join(RAIZ, "src"))]) {
      readFileSync(f, "utf8")
        .split("\n")
        .forEach((l, i) => {
          if (/^\s*(\/\/|\/?\*)/.test(l)) return; // comentario de línea o de bloque
          const codigo = l.replace(/\s\/\/\s.*$/, ""); // comentario al final de la línea
          for (const m of codigo.matchAll(/(\S*)docs\/[A-Za-z]/g)) {
            const delante = m[1]!;
            // La documentación de otro (https://platform.claude.com/docs/…) es
            // una URL entera; la nuestra, además, la del repositorio público.
            const urlAjena = /https:\/\//.test(delante) && !/github\.com\/BiVelio\//.test(delante);
            const nuestra = /https:\/\/github\.com\/BiVelio\/bivelio-savings-layer\/blob\/main\/$/.test(delante);
            if (!urlAjena && !nuestra) sueltas.push(`${f.slice(RAIZ.length)}:${i + 1}: ${l.trim()}`);
          }
        });
    }
    expect(sueltas).toEqual([]);
  });

  it("los mensajes que antes decían la ruta relativa llevan ahora la URL (doctor, recuento, degradación, Windows)", () => {
    const fuente = (f: string) => readFileSync(join(RAIZ, "gateway", f), "utf8");
    expect(fuente("doctor.ts")).toContain("${GUIA_CLAUDE_CODE_A_MANO}");
    expect(fuente("doctor.ts")).toContain("${GUIA_PRECIOS_A_MANO}");
    expect(fuente("doctor.ts")).toContain("${GUIA_INDICE}");
    expect(fuente("recuento.ts")).toContain("${GUIA_INDICE}");
    expect(fuente("recuento.ts")).toContain("${GUIA_LOG}");
    expect(fuente("degradacion.ts")).toContain("${GUIA_GARANTIAS}");
    expect(fuente("bin.ts").match(/\$\{GUIA_WINDOWS\}/g)).toHaveLength(2);
  });
});
