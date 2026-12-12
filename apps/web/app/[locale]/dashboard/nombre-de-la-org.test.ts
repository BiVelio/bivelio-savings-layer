import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

/**
 * EL NOMBRE DE LA ORGANIZACIÓN, EN LA BARRA, NO RECORTA SU TINTA (11-12-2026).
 *
 * Para salir de la vista cuando no le caben ni dos letras («La barra en
 * estrecho», `panel.css`), `.app-org` recorta a la altura de UNA línea y el
 * nombre salta a una segunda que queda fuera. Con `height: 1.3em` fijo, esa
 * línea era la del interlineado de la hoja: con el interlineado de 1,5 de las
 * pautas de espaciado de texto (WCAG 1.4.12) el nombre crecía y la caja no, y
 * se perdían el ogonek, la cedilla y el rabo de la g; y los acentos apilados
 * del vietnamita, con zoom de solo texto o con fuentes del sistema, se salían
 * por arriba. Medido en Chrome (11-12-2026): 241 de 1.776 casos con píxeles
 * recortados antes, 0 después.
 *
 * Lo que este test guarda, sin navegador, es la aritmética de la que depende:
 *   · el alto va en `lh` (la línea que de verdad toca) más el relleno del
 *     nombre arriba y abajo, y el `::before` mide lo mismo (si no, la segunda
 *     línea asoma o el nombre no salta);
 *   · el margen negativo devuelve exactamente ese relleno, para que la barra
 *     siga midiendo una línea (el encaje de #667 y el marco de la guía).
 */
const WEB = fileURLToPath(new URL("../../../", import.meta.url));
const css = readFileSync(`${WEB}app/[locale]/dashboard/panel.css`, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

/**
 * Las declaraciones de todas las reglas con ese selector exacto, en el orden de
 * la hoja (también las de un `@media`): la última de cada propiedad gana, así
 * que un `@media` posterior que cambiara el alto o el relleno se vería aquí.
 */
function regla(selector: string): Record<string, string> {
  const bloques = [...css.matchAll(/(?<=^|[{}])\s*([^{}@]+?)\s*\{([^{}]*)\}/g)].filter((m) => m[1]!.replace(/\s+/g, " ").trim() === selector);
  expect(bloques.length, selector).toBeGreaterThan(0);
  const out: Record<string, string> = {};
  for (const b of bloques) for (const d of b[2]!.split(";")) {
    const i = d.indexOf(":");
    if (i > 0) out[d.slice(0, i).trim()] = d.slice(i + 1).trim();
  }
  return out;
}

describe("el nombre de la organización en la barra", () => {
  const org = regla(".app-topbar .app-ctx .app-org");
  const antes = regla(".app-topbar .app-ctx .app-org::before");
  const nombre = regla(".app-topbar .app-org-nombre");
  const relleno = /^([\d.]+)em$/.exec(nombre["padding-block"] ?? "")?.[1];

  it("el nombre lleva relleno arriba y abajo dentro de lo que recorta", () => {
    expect(relleno, "padding-block del nombre").toBeDefined();
    expect(Number(relleno)).toBeGreaterThanOrEqual(0.25);
    expect(nombre.overflow).toBe("hidden");
  });

  it("la caja mide una línea de verdad (`lh`) más ese relleno, y el `::before` lo mismo", () => {
    const alto = `calc(1lh + ${2 * Number(relleno)}em)`.replace("0.", ".");
    expect(org.height).toBe(alto);
    expect(antes.height).toBe(alto);
  });

  it("el margen negativo devuelve el relleno: en la barra sigue ocupando una línea", () => {
    expect(org["margin-block"]).toBe(`-${relleno}em`.replace("-0.", "-."));
  });
});
