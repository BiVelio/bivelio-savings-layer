import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { InsigniaDeStartups } from "./SelloDeStartups";

/**
 * LA INSIGNIA DE LA VENTANA ES LA DEL CONTRATO (revisión del 13-12-2026).
 *
 * La ventana pinta en línea la insignia horizontal
 * (SelloDeStartups.tsx#InsigniaDeStartups), copiada del fichero que sirve
 * untwice.com en /compartido/startups/insignia-untwice-for-startups.svg. Las
 * descargas y el código para tu web enlazan a ese fichero, así que si la web
 * lo retoca y la app no, se enseñaría una insignia y se descargaría otra.
 *
 *   · Siempre: el comparador hace lo que dice (iguala lo que solo cambia la
 *     forma de escribir el SVG y separa lo que cambia el dibujo).
 *   · Con UNTWICE_INSIGNIA_SVG=<ruta o URL https>: compara la insignia de la
 *     ventana con ESE fichero, elemento a elemento. Antes de fusionar, con el
 *     de la rama de untwice.com; después de desplegar, con
 *     https://untwice.com/compartido/startups/insignia-untwice-for-startups.svg.
 *     Sin la variable no se mira nada fuera del repositorio (y esta prueba se
 *     da por omitida, no por pasada).
 */

/** Atributos que no dibujan: nombres, accesibilidad y el tamaño de la caja exterior. */
const NO_DIBUJAN = new Set(["id", "class", "role", "aria-label", "aria-hidden", "focusable", "xmlns", "xmlns:xlink", "version"]);
/** Elementos que no dibujan. */
const NO_PINTAN = new Set(["title", "desc", "metadata"]);

/** «#FFF» y «#ffffff» son el mismo color. */
const color = (c: string) => (c.length === 4 ? `#${[...c.slice(1)].map((x) => x + x).join("")}` : c).toLowerCase();

/**
 * Un valor como lo lee el navegador: cada `url(#…)` por el ORDEN en que se
 * define ese id (los prefijos de la app no son los del fichero), los colores
 * en minúsculas y con seis cifras, y cada número escrito de cualquier forma
 * («.55», «0.550», «1,2», «1.5.5») como número, separado por espacios. Los
 * colores van antes que los números: «#1e3a5f» no es «1e3».
 */
function valor(v: string, orden: ReadonlyMap<string, number>): string {
  return v
    .replace(/url\(#([^)]+)\)/g, (_, id: string) => `url(ref:${orden.get(id) ?? "?"})`)
    .replace(/#[0-9a-f]{6}\b|#[0-9a-f]{3}\b|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi, (t) => (t.startsWith("#") ? color(t) : ` ${Number(t)} `))
    .replace(/,/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * El dibujo de un SVG como lista de elementos: profundidad, etiqueta y sus
 * atributos de dibujo, ordenados y con los valores normalizados (`valor`). De
 * la raíz solo cuenta su `viewBox`.
 */
function dibujoDe(svg: string): string[] {
  const limpio = svg.replace(/<!--[\s\S]*?-->/g, "").replace(/<\?[\s\S]*?\?>/g, "");
  const ATRIBUTO = /([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  const ids = [...limpio.matchAll(/\sid\s*=\s*(?:"([^"]+)"|'([^']+)')/g)].map((m) => (m[1] ?? m[2])!);
  const orden = new Map(ids.map((id, i) => [id, i]));
  const elementos: string[] = [];
  let profundidad = 0;
  let saltando = 0;
  for (const m of limpio.matchAll(/<(\/?)([a-zA-Z][\w:-]*)((?:\s+[\w:-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g)) {
    const [, cierre, etiqueta, crudos, solo] = m;
    if (cierre) {
      profundidad--;
      if (saltando > 0) saltando--;
      continue;
    }
    const pinta = !NO_PINTAN.has(etiqueta!) && saltando === 0;
    if (!pinta && !solo) saltando++;
    if (pinta) {
      const atributos = [...crudos!.matchAll(ATRIBUTO)]
        .map((a) => [a[1]!, a[2] ?? a[3] ?? ""] as const)
        .filter(([n]) => !NO_DIBUJAN.has(n) && !(etiqueta === "svg" && n !== "viewBox"))
        .map(([n, v]) => `${n}=${valor(v, orden)}`)
        .sort();
      elementos.push(`${profundidad}:${etiqueta} ${atributos.join(" ")}`);
    }
    if (!solo) profundidad++;
  }
  return elementos;
}

/** La insignia de la ventana, tal como la pinta la app. */
const insigniaDeLaApp = () => renderToStaticMarkup(createElement(InsigniaDeStartups, { id: "contrato", etiqueta: "UnTwice for Startups" }));

describe("el comparador de insignias", () => {
  const BASE =
    '<svg class="a" viewBox="0 0 480 160" width="480" height="160" role="img" aria-label="x"><defs><linearGradient id="a-ruta" x1="0" x2="1"><stop offset=".55" stop-color="#22C9EE"/></linearGradient></defs>' +
    '<g transform="translate(53 62.675) scale(.55)"><path d="M1 2L3 4" stroke="url(#a-ruta)" stroke-width="8"/></g><path fill="#fff" d="M1.50 2Z"/></svg>';

  it("iguala lo que solo cambia la escritura: ids, comas, ceros, comillas, mayúsculas, título, comentarios y la caja exterior", () => {
    const otraEscritura =
      '<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" viewBox="0,0,480,160" width="960"><title>UnTwice for Startups</title><!-- copia --><defs><linearGradient id="r" x1="0.0" x2="1"><stop offset="0.55" stop-color="#22c9ee"></stop></linearGradient></defs>' +
      `<g transform="translate(53,62.675) scale(0.55)"><path d="M1,2 L3,4" stroke="url(#r)" stroke-width="8.0"></path></g><path d='M1.5 2Z' fill='#FFFFFF'/></svg>`;
    expect(dibujoDe(otraEscritura)).toEqual(dibujoDe(BASE));
  });

  it.each([
    ["otro color", BASE.replace('fill="#fff"', 'fill="#eee"')],
    ["otro trazo", BASE.replace('d="M1.50 2Z"', 'd="M1.6 2Z"')],
    ["otra caja (viewBox)", BASE.replace('viewBox="0 0 480 160"', 'viewBox="0 0 512 512"')],
    ["un elemento de más", BASE.replace("</svg>", '<circle cx="1" cy="1" r="1"/></svg>')],
    ["otra escala de la ruta", BASE.replace("scale(.55)", "scale(.6)")],
    ["la ruta fuera de su grupo (sin la escala)", BASE.replace('scale(.55)"><path d="M1 2L3 4" stroke="url(#a-ruta)" stroke-width="8"/></g>', 'scale(.55)"></g><path d="M1 2L3 4" stroke="url(#a-ruta)" stroke-width="8"/>')],
  ])("separa lo que cambia el dibujo: %s", (_, cambiado) => {
    expect(dibujoDe(cambiado)).not.toEqual(dibujoDe(BASE));
  });

  it("un color no se lee como número («#007acc» no es «#7acc», ni «#1e3a5f» es «1e3»)", () => {
    const leidos = (c: string) => dibujoDe(BASE.replace('stop-color="#22C9EE"', `stop-color="${c}"`)).join(" ");
    expect(leidos("#007ACC")).toContain("stop-color=#007acc");
    expect(leidos("#1e3a5f")).toContain("stop-color=#1e3a5f");
    expect(leidos("#FFF")).toContain("stop-color=#ffffff");
  });

  it("lee la insignia de la ventana entera: su caja, sus degradados y los tres textos en trazos", () => {
    const dibujo = dibujoDe(insigniaDeLaApp());
    expect(dibujo[0]).toBe("0:svg viewBox=0 0 480 160");
    expect(dibujo.length).toBeGreaterThan(25);
    expect(dibujo.filter((e) => /:path .*fill=#(?:ffffff|c9d6f7|5ef2a5)/.test(e))).toHaveLength(3);
    // Ningún `url(#…)` sin su degradado.
    expect(dibujo.join("\n")).not.toContain("url(ref:?)");
  });
});

const FICHERO = process.env.UNTWICE_INSIGNIA_SVG?.trim() ?? "";

describe("la insignia de la ventana y la del fichero de untwice.com", () => {
  it.skipIf(FICHERO === "")(`son el mismo dibujo (UNTWICE_INSIGNIA_SVG=${FICHERO || "…"})`, async () => {
    const svg = FICHERO.startsWith("https://")
      ? await fetch(FICHERO).then(async (r) => {
          expect(r.status, `${FICHERO} devuelve ${r.status}`).toBe(200);
          expect(r.headers.get("content-type") ?? "").toContain("image/svg+xml");
          return r.text();
        })
      : readFileSync(FICHERO, "utf8");
    const delFichero = dibujoDe(svg);
    expect(delFichero[0]).toBe("0:svg viewBox=0 0 480 160");
    expect(dibujoDe(insigniaDeLaApp())).toEqual(delFichero);
  });
});
