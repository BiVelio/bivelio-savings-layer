import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * OBJETIVOS TÁCTILES DE 44 PX (auditoría externa del 30-11, día del
 * lanzamiento en Peerlist).
 *
 * En un móvil (≤ 639 px) sin `pointer: coarse` —o emulado— «Aceptar» y
 * «Rechazar» del aviso de cookies y el «Sign in» de la cabecera medían 36 px de
 * alto, y 40 con puntero grueso; la ✕ de la franja, 44×36; la pausa del
 * carrusel de la tarjeta, 28×28, y sus puntos, 24×24. Todos pasan a 44 px en
 * móvil y con puntero grueso; en escritorio con ratón se quedan como estaban, y
 * en la tarjeta lo que se ve (el punto de 8 px, el círculo de 28 de la pausa)
 * no cambia: solo crece la zona de pulsación.
 *
 * El test resuelve la cascada de globals.css para cada pantalla: evalúa las
 * @media (anchura y tipo de puntero) y se queda con la última declaración de
 * cada selector exacto, como hace el navegador entre reglas de igual
 * especificidad.
 */
const css = readFileSync(fileURLToPath(new URL("../globals.css", import.meta.url)), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

type Regla = { medios: string[]; selectores: string[]; decl: Map<string, string> };

function reglasDe(hoja: string): Regla[] {
  const reglas: Regla[] = [];
  const recorrer = (s: string, medios: string[]) => {
    let i = 0;
    while (i < s.length) {
      const a = s.indexOf("{", i);
      if (a < 0) break;
      const cabeza = s.slice(i, a).split(";").pop()!.trim();
      let prof = 1;
      let j = a + 1;
      for (; j < s.length && prof; j++) prof += s[j] === "{" ? 1 : s[j] === "}" ? -1 : 0;
      const cuerpo = s.slice(a + 1, j - 1);
      if (cabeza.startsWith("@media")) recorrer(cuerpo, [...medios, cabeza.slice(6).trim()]);
      else if (!cabeza.startsWith("@")) {
        const decl = new Map<string, string>();
        for (const d of cuerpo.split(";")) {
          const k = d.indexOf(":");
          if (k > 0) decl.set(d.slice(0, k).trim(), d.slice(k + 1).trim());
        }
        reglas.push({ medios, selectores: cabeza.split(",").map((x) => x.trim()), decl });
      }
      i = j;
    }
  };
  recorrer(hoja, []);
  return reglas;
}
const REGLAS = reglasDe(css);

type Pantalla = { ancho: number; grueso: boolean };
/** Una condición de @media para esa pantalla. Lo que no se entiende (impresión, movimiento reducido…) no aplica. */
function cumple(cond: string, p: Pantalla): boolean {
  return cond.split(",").some((alternativa) =>
    alternativa.split(/\band\b/).every((parte) => {
      const t = parte.trim();
      if (t === "screen" || t === "only screen" || t === "all") return true;
      const m = t.match(/^\(\s*([a-z-]+)\s*:\s*([^)]+?)\s*\)$/);
      if (!m) return false;
      const [, rasgo, valor] = m;
      if (rasgo === "max-width") return p.ancho <= parseFloat(valor);
      if (rasgo === "min-width") return p.ancho >= parseFloat(valor);
      if (rasgo === "pointer") return valor === (p.grueso ? "coarse" : "fine");
      if (rasgo === "hover") return valor === (p.grueso ? "none" : "hover");
      return false;
    }),
  );
}
/** El valor final de una propiedad para un selector exacto en esa pantalla (null si ninguna regla la pone). */
function valor(selector: string, propiedad: string, p: Pantalla): string | null {
  let v: string | null = null;
  for (const r of REGLAS) {
    if (r.selectores.includes(selector) && r.decl.has(propiedad) && r.medios.every((m) => cumple(m, p))) v = r.decl.get(propiedad)!;
  }
  return v;
}
const px = (v: string | null) => (v === null ? 0 : parseFloat(v));
/** El alto mínimo que tendrá la caja: el mayor de `height` y `min-height`. */
const alto = (selector: string, p: Pantalla) => Math.max(px(valor(selector, "height", p)), px(valor(selector, "min-height", p)));

const TACTILES: [string, Pantalla][] = [
  ["móvil de 320 con puntero grueso", { ancho: 320, grueso: true }],
  ["móvil de 360 con puntero grueso", { ancho: 360, grueso: true }],
  ["móvil de 360 sin puntero grueso (o emulado)", { ancho: 360, grueso: false }],
  ["ventana de 639 con ratón", { ancho: 639, grueso: false }],
  ["tableta de 800", { ancho: 800, grueso: true }],
  ["tableta grande de 1280", { ancho: 1280, grueso: true }],
];
const ESCRITORIO: [string, Pantalla][] = [
  ["escritorio de 1280 con ratón", { ancho: 1280, grueso: false }],
  ["ventana de 800 con ratón", { ancho: 800, grueso: false }],
];

describe("objetivos táctiles de 44 px en móvil y con puntero grueso", () => {
  it.each(TACTILES)("%s: aviso de cookies, «Sign in», la ✕ de la franja y los mandos de la tarjeta", (_, p) => {
    // «Aceptar»/«Rechazar» sale de `.btn` (44 con puntero grueso), salvo en la versión compacta, que pone el suyo.
    expect(Math.max(alto(".aviso-cookies-acciones .btn", p), alto(".btn", p))).toBeGreaterThanOrEqual(44);
    expect(alto(".nav-cta", p)).toBeGreaterThanOrEqual(44);
    expect(alto(".announce-close", p)).toBeGreaterThanOrEqual(44);
    expect(px(valor(".announce-close", "width", p))).toBeGreaterThanOrEqual(44);
    // La franja de una línea mide al menos lo que la ✕ (es absoluta: si no, se saldría).
    expect(alto(".announce", p)).toBeGreaterThanOrEqual(alto(".announce-close", p));
    for (const s of [".lz-pausa", ".lz-punto", ".lz-punto[aria-current]"]) {
      expect(px(valor(s, "width", p)), s).toBeGreaterThanOrEqual(44);
      expect(px(valor(s, "height", p)), s).toBeGreaterThanOrEqual(44);
    }
    // La fila de los mandos los contiene, y su centro no se mueve (margen + mitad del alto = 12 + 14).
    expect(px(valor(".lz-mandos", "height", p))).toBeGreaterThanOrEqual(44);
    expect(px(valor(".lz-mandos", "margin-top", p)) + px(valor(".lz-mandos", "height", p)) / 2).toBe(26);
  });

  it.each(ESCRITORIO)("%s: todo como estaba", (_, p) => {
    expect(alto(".aviso-cookies-acciones .btn", p)).toBe(0); // ninguna regla propia: el `.btn` de 40
    expect(alto(".btn", p)).toBe(40);
    expect(alto(".nav-cta", p)).toBe(36);
    expect(alto(".announce-close", p)).toBe(36);
    expect(alto(".announce", p)).toBe(36);
    expect(px(valor(".lz-pausa", "width", p))).toBe(28);
    expect(px(valor(".lz-punto", "width", p))).toBe(24);
    expect(px(valor(".lz-punto[aria-current]", "width", p))).toBe(36);
    expect(px(valor(".lz-mandos", "height", p))).toBe(28);
    expect(px(valor(".lz-mandos", "margin-top", p))).toBe(12);
    expect(valor(".lz-pausa", "padding", p)).toBe("0");
  });

  it.each([...TACTILES, ...ESCRITORIO])("%s: en la tarjeta lo que se ve no cambia de tamaño", (_, p) => {
    expect(valor(".lz-punto::before", "width", p)).toBe("8px");
    expect(valor(".lz-punto::before", "height", p)).toBe("8px");
    expect(valor(".lz-punto[aria-current]::before", "width", p)).toBe("20px");
    expect(valor(".lz-pausa svg", "width", p)).toBe("12px");
    // El círculo de la pausa: la caja menos su relleno, con el fondo recortado al contenido (también al pasar por encima).
    const caja = px(valor(".lz-pausa", "width", p));
    const relleno = px(valor(".lz-pausa", "padding", p));
    expect(caja - 2 * relleno).toBe(28);
    if (relleno > 0) {
      expect(valor(".lz-pausa", "background-clip", p)).toBe("content-box");
      expect(valor(".lz-pausa:hover", "background-clip", p)).toBe("content-box");
      expect(valor(".lz-pausa:hover", "padding", p)).toBe(`${relleno}px`);
    }
  });

  it("el aviso de cookies compacto crece lo justo: dos botones de 44 con 6 px entre ellos y 6 px de margen", () => {
    const movil = { ancho: 360, grueso: false };
    expect(valor(".aviso-cookies-acciones .btn", "min-height", movil)).toBe("44px");
    expect(valor(".aviso-cookies-acciones", "gap", movil)).toBe("6px");
    // Sus márgenes verticales bajan de 8 a 6 px para compensar: 6 + 44 + 6 + 44 + 6 (+1 de filete) = 107 px.
    expect(valor(".aviso-cookies-in", "padding", movil)).toBe("6px 16px");
    // Ya no queda la regla de 40 px con puntero grueso que solo arreglaba media pantalla.
    expect(css).not.toMatch(/\.aviso-cookies-acciones \.btn\s*\{\s*min-height:\s*40px/);
    expect(css).not.toMatch(/\.nav-cta\s*\{\s*min-height:\s*40px/);
  });
});
