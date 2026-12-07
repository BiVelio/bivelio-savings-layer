import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { createElement as h, Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { Marcado } from "../../app/components/campana/Marcado";
import { locales } from "../../i18n/config";
import { GradientText, paintedCopy } from "./gradient-text";

/**
 * EL TÍTULO DE LA PORTADA, UNA SOLA VEZ EN EL HTML (30-11-2026).
 *
 * POR QUÉ EXISTE. El Gradient Text pinta la frase dos veces: la real (que da
 * el tamaño, se selecciona y se lee) y, encima, una copia coloreada con el
 * degradado. La copia ya era `aria-hidden`, así que el lector de pantalla oía
 * el <h1> una vez; pero quien saca el TEXTO de la página —buscadores, lectores
 * de IA, la auditoría externa del 30-11— leía «Verify every saving. Verify
 * every saving.». Ahora la copia conserva los mismos elementos y clases (las
 * mismas fuentes y los mismos cortes de línea) y cada trozo de texto es un
 * `<span data-gt="…">` vacío que pinta `content: attr(data-gt)`.
 *
 * El fallo sería mudo en los dos sentidos: si vuelve la copia con texto, el
 * título sale doble en el HTML; si se pierde la regla de CSS, la copia queda
 * en blanco y el acento desaparece de la portada (la frase real está en
 * `color: transparent` en cuanto llega el degradado).
 */
const WEB = fileURLToPath(new URL("../../", import.meta.url));
const lee = (ruta: string) => readFileSync(WEB + ruta, "utf8");

const ENTIDADES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#x27": "'", "#39": "'", nbsp: " " };
const decodifica = (s: string) => s.replace(/&(amp|lt|gt|quot|#x27|#39|nbsp);/g, (_, e: string) => ENTIDADES[e]!);
/** El texto que lee un rastreador: los nodos de texto, sin etiquetas ni atributos. */
const textoDe = (html: string) => decodifica(html.replace(/<[^>]*>/g, ""));

type Heroe = { titleAccent: string; titleMark: string };
const heroeDe = (loc: string) => (JSON.parse(lee(`messages/${loc}.json`)) as { landing: { hero: Heroe } }).landing.hero;

/**
 * El acento como lo pinta `app/[locale]/page.tsx`. `Marcado` es un componente
 * de servidor: al cruzar a este componente de cliente, React ya lo trae
 * resuelto (spans y texto). Aquí se llama igual, antes de pasarlo.
 */
function acento(loc: string) {
  const { titleAccent, titleMark } = heroeDe(loc);
  const marcado = Marcado({ texto: titleAccent, marca: titleMark });
  return {
    texto: titleAccent,
    html: renderToStaticMarkup(h(GradientText, { className: "hero-acento", children: h("span", { className: "u" }, marcado) })),
  };
}

/** El contenido de la capa base y el de la copia coloreada. */
function capas(html: string) {
  const m = /<span class="ui-gt__base">([\s\S]*)<\/span><span class="ui-gt__fill" aria-hidden="true">([\s\S]*)<\/span><\/span>$/.exec(html);
  expect(m, html).not.toBeNull();
  return { base: m![1]!, fill: m![2]! };
}

describe("Gradient Text: la frase está una vez en el HTML", () => {
  it("los doce idiomas", () => {
    expect([...locales].sort()).toEqual(["ca", "de", "en", "es", "fr", "id", "it", "nl", "pl", "pt", "tr", "vi"]);
  });

  for (const loc of locales) {
    it(`${loc}: el texto del acento sale una sola vez, en la capa real`, () => {
      const { texto, html } = acento(loc);
      expect(textoDe(html)).toBe(texto);
      const { base, fill } = capas(html);
      expect(textoDe(base)).toBe(texto);
      // Ni un nodo de texto en la copia coloreada.
      expect(textoDe(fill)).toBe("");
    });

    it(`${loc}: la copia es la misma frase, con los mismos elementos y clases`, () => {
      const { texto, html } = acento(loc);
      const { base, fill } = capas(html);
      // Devolver a cada <span data-gt> su texto reconstruye EXACTAMENTE la capa
      // real: mismo árbol, mismas clases (la serif de `.u`, el `nowrap` del
      // marcador `.mk`) y los mismos trozos, así que corta las líneas igual.
      const repintada = fill.replace(/<span data-gt="([^"]*)"><\/span>/g, "$1");
      expect(repintada).toBe(base);
      const trozos = [...fill.matchAll(/data-gt="([^"]*)"/g)].map((t) => decodifica(t[1]!));
      expect(trozos.join("")).toBe(texto);
      expect(fill).toContain('class="mk"');
    });
  }
});

describe("Gradient Text: la copia sin texto", () => {
  const pinta = (nodo: Parameters<typeof paintedCopy>[0]) => renderToStaticMarkup(h(Fragment, null, paintedCopy(nodo)));

  it("el texto y los números pasan a data-gt; los vacíos y los null no dejan nada", () => {
    expect(pinta(["Verify every ", h("b", { className: "x" }, "saving", 1), "", null, false])).toBe(
      '<span data-gt="Verify every "></span><b class="x"><span data-gt="saving"></span><span data-gt="1"></span></b>',
    );
  });

  it("un elemento sin hijos (un <br>) y los fragmentos se copian tal cual", () => {
    expect(pinta(h(Fragment, null, "a", h("br"), "b"))).toBe('<span data-gt="a"></span><br/><span data-gt="b"></span>');
  });

  it("un componente sin resolver se copia como upstream: repite texto, pero nunca se queda sin color", () => {
    const Cliente = () => h("i", null, "hola");
    expect(pinta(h("span", null, h(Cliente)))).toBe("<span><i>hola</i></span>");
  });
});

describe("Gradient Text: la regla que pinta la copia", () => {
  const regla = /\.ui-gt__fill \[data-gt\]::before \{\s*content: attr\(data-gt\);\s*\}/;

  it("está en la hoja de la pieza y en la hoja pública generada", () => {
    expect(lee("vendor/affectui/gradient-text.css")).toMatch(regla);
    expect(lee("vendor/affectui/affectui.css")).toMatch(regla);
  });

  it("con colores forzados sigue quedando solo el texto real", () => {
    expect(lee("vendor/affectui/gradient-text.css")).toMatch(/@media \(forced-colors: active\) \{\s*\.ui-gt \.ui-gt__fill \{ display: none; \}/);
  });
});
