import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { metadata } from "./layout";

/**
 * EL FAVICON DE LA APP ES EL DE UNTWICE (11-12-2026).
 *
 * app.untwice.com enseñaba en la pestaña la «S» degradada de Savings mientras
 * untwice.com enseña la marca de ruta de UnTwice. Pedido del CEO: «cambia el
 * favicon y pon el de UnTwice». El juego (SVG, PNG de 32 y 192, el de Apple de
 * 180 con fondo blanco opaco, y `public/favicon.ico` con 16/32/48) se generó
 * aparte a partir del favicon que sirve untwice.com/es/; aquí se fija:
 *   · que el layout raíz declara esos cuatro y solo esos, con su tipo y tamaño;
 *   · que los ficheros existen y son ESOS bytes (sha256), con las medidas que
 *     declara el layout;
 *   · que `public/favicon.ico` ya no es el de Savings;
 *   · que los ficheros viejos siguen en `public/brand/` (algo de fuera puede
 *     enlazarlos) pero el código de la app ya no los pide.
 * Nombres NUEVOS a propósito (`untwice-…`): un navegador que guardó
 * `/brand/favicon-32.png` no reutiliza su caché.
 */

const PUBLIC = fileURLToPath(new URL("../public/", import.meta.url));
const WEB = fileURLToPath(new URL("../", import.meta.url));
const bytes = (ruta: string) => readFileSync(join(PUBLIC, ruta.replace(/^\//, "")));
const sha256 = (b: Buffer) => createHash("sha256").update(b).digest("hex");

/** Lo que declara el layout, con los sha256 del juego generado (LEEME del juego). */
const ICONOS = {
  svg: { url: "/brand/untwice-favicon.svg", sha: "7c36c08046f995e401eee0c464a4c21e64e243ae991eb63c32a1251611eb80d1" },
  png32: { url: "/brand/untwice-favicon-32.png", sha: "84f447fd63162cbd37773a3a6aa31a15055aa95eb7d6d74cafa69f18d45d8185" },
  png192: { url: "/brand/untwice-favicon-192.png", sha: "301af80c888896138936a050685f94a1e3830fc7f59c81ba3429a855f860ed6f" },
  apple: { url: "/brand/untwice-apple-touch-icon.png", sha: "94aed351a516dbf2b907c4f50b99d4d070ff7b7256b1ef6d7ccf2256063a785c" },
} as const;
const ICO_UNTWICE = "eba37023b11405ad9308c7fa59166a1117e41b39504a15d520ddb5aeb4ad31a2";
/** El `public/favicon.ico` de Savings hasta el 11-12-2026. */
const ICO_SAVINGS = "f9566263dda3e46c8368198375eac6a80ff75ec7ac77d3256b82b305480d8507";
const VIEJOS = ["/brand/favicon-32.png", "/brand/favicon-192.png", "/brand/apple-touch-icon.png"];

/** Ancho, alto y tipo de color de un PNG (cabecera IHDR). */
function png(b: Buffer) {
  expect(b.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  expect(b.subarray(12, 16).toString("ascii")).toBe("IHDR");
  return { ancho: b.readUInt32BE(16), alto: b.readUInt32BE(20), color: b[25] };
}

describe("el layout raíz declara el favicon de UnTwice", () => {
  it("SVG + PNG 32 + PNG 192 para la pestaña y 180 para Apple, y nada más", () => {
    expect(metadata.icons).toEqual({
      icon: [
        { url: ICONOS.svg.url, type: "image/svg+xml" },
        { url: ICONOS.png32.url, sizes: "32x32", type: "image/png" },
        { url: ICONOS.png192.url, sizes: "192x192", type: "image/png" },
      ],
      apple: { url: ICONOS.apple.url, sizes: "180x180", type: "image/png" },
    });
  });

  it("cada fichero existe y es el del juego de UnTwice (sha256)", () => {
    for (const { url, sha } of Object.values(ICONOS)) {
      expect(existsSync(join(PUBLIC, url)), url).toBe(true);
      expect(sha256(bytes(url)), url).toBe(sha);
    }
  });

  it("las medidas son las que declara el layout; el de Apple, opaco (iOS pinta de negro la transparencia)", () => {
    expect(png(bytes(ICONOS.png32.url))).toEqual({ ancho: 32, alto: 32, color: 6 });
    expect(png(bytes(ICONOS.png192.url))).toEqual({ ancho: 192, alto: 192, color: 6 });
    // Tipo de color 2: RGB sin canal alfa.
    expect(png(bytes(ICONOS.apple.url))).toEqual({ ancho: 180, alto: 180, color: 2 });
  });

  it("el SVG es la marca de ruta de untwice.com: viewBox cuadrado, sus tres colores, sin data URI ni script", () => {
    const svg = bytes(ICONOS.svg.url).toString("utf8");
    expect(svg).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 -28 120 120">/);
    for (const color of ["#2f6bff", "#22d3ee", "#5ef2a5"]) expect(svg).toContain(color);
    expect(svg).not.toMatch(/<script|data:|href=/i);
  });
});

describe("public/favicon.ico (el que piden Bing y las vistas previas sin leer el <head>)", () => {
  it("es el de UnTwice, con 16, 32 y 48 px, y ya no el de Savings", () => {
    const ico = bytes("/favicon.ico");
    expect(sha256(ico)).toBe(ICO_UNTWICE);
    expect(sha256(ico)).not.toBe(ICO_SAVINGS);
    // ICONDIR: reservado 0, tipo 1 (icono), 3 entradas de 16 bytes.
    expect([ico.readUInt16LE(0), ico.readUInt16LE(2), ico.readUInt16LE(4)]).toEqual([0, 1, 3]);
    const lados = [0, 1, 2].map((i) => ico[6 + i * 16]);
    expect(lados).toEqual([16, 32, 48]);
  });
});

describe("los iconos de Apple en la raíz (los que se piden sin leer el <head>)", () => {
  it("/apple-touch-icon.png y /apple-touch-icon-precomposed.png son el de Apple de UnTwice, byte a byte", () => {
    // Auditoría final del 12-12-2026: iOS, Safari y los lectores de enlaces
    // los piden en la raíz y recibían un 307 a /en/… y un 404. El middleware
    // no los toca (middleware-matcher.test.ts) y se sirven en los tres hosts
    // (hosts-y-redirecciones.test.ts).
    for (const ruta of ["/apple-touch-icon.png", "/apple-touch-icon-precomposed.png"]) {
      expect(existsSync(join(PUBLIC, ruta)), ruta).toBe(true);
      expect(sha256(bytes(ruta)), ruta).toBe(ICONOS.apple.sha);
      expect(png(bytes(ruta)), ruta).toEqual({ ancho: 180, alto: 180, color: 2 });
    }
  });
});

describe("los ficheros de la «S» de Savings", () => {
  it("siguen en public/brand/ (algo de fuera puede enlazarlos)", () => {
    for (const ruta of VIEJOS) expect(existsSync(join(PUBLIC, ruta)), ruta).toBe(true);
  });

  it("ningún fichero de la app los pide ya", () => {
    const NOMBRES = /\/brand\/(?:favicon-32\.png|favicon-192\.png|apple-touch-icon\.png)/;
    const hallados: string[] = [];
    const recorrer = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        if (["node_modules", ".next", "public", "vendor"].includes(e.name) || e.name.startsWith(".")) continue;
        const ruta = join(dir, e.name);
        if (e.isDirectory()) recorrer(ruta);
        else if (/\.(ts|tsx|mjs|js|json|css)$/.test(e.name) && !e.name.includes(".test.")) {
          if (NOMBRES.test(readFileSync(ruta, "utf8"))) hallados.push(relative(WEB, ruta));
        }
      }
    };
    recorrer(WEB);
    expect(hallados).toEqual([]);
  });
});
