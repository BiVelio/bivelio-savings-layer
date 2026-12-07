import { readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { plataforma } from "@/lib/plataformas-de-lanzamiento";

import { GraciasPeerlist, IMAGEN_GRACIAS, type TextosDeGracias } from "./GraciasPeerlist";

/**
 * GRACIAS (7-12-2026): el agradecimiento a quienes apoyaron el lanzamiento en
 * Peerlist, donde Savings fue el proyecto n.º 1 de la semana. Lo que no puede
 * romperse: la imagen se sirve desde la web (ligera y sin terceros), el texto
 * está en los doce idiomas y la sección está montada en la portada.
 */

const WEB = fileURLToPath(new URL("../../../", import.meta.url));
const LOCALES = ["ca", "de", "en", "es", "fr", "id", "it", "nl", "pl", "pt", "tr", "vi"] as const;
const CLAVES = ["kicker", "title", "body", "cta", "alt"] as const;

const T: TextosDeGracias = {
  kicker: "Peerlist Launchpad · #1 Project of the Week",
  titulo: "Thank you to everyone who supported us",
  texto: "BiVelio Savings Layer was the #1 Project of the Week on Peerlist.",
  boton: "See the project on Peerlist",
  alt: "BiVelio Savings Layer, #1 Project of the Week on Peerlist Launchpad",
  nuevaPestana: "(opens in a new tab)",
};

describe("la sección de agradecimiento a Peerlist", () => {
  const html = renderToStaticMarkup(createElement(GraciasPeerlist, { t: T }));

  it("un título que la nombra, el texto, y el botón a la ficha del proyecto en el verde de Peerlist", () => {
    expect(html).toContain('<section class="gracias-sec" id="thanks" aria-labelledby="gracias-titulo">');
    expect(html).toContain(`<h2 id="gracias-titulo">${T.titulo}</h2>`);
    expect(html).toContain(`<p>${T.texto}</p>`);
    const pl = plataforma("peerlist")!;
    expect(html).toContain(`href="${pl.ficha.tarjeta}" target="_blank" rel="noopener"`);
    expect(html).toContain(`--lz-fondo:${pl.color.fondo}`);
    expect(html).toContain(`<span class="sr-only"> ${T.nuevaPestana}</span>`);
  });

  it("la imagen, desde la web, en diferido, con su tamaño reservado y su texto alternativo", () => {
    expect(html.match(/<img/g)).toHaveLength(1);
    expect(html).toContain(`src="${IMAGEN_GRACIAS.src}"`);
    expect(html).toContain(`width="1200" height="1200"`);
    expect(html).toContain(`alt="${T.alt}"`);
    expect(html).toContain('loading="lazy"');
    // Nada de terceros: ni CloudFront ni Peerlist sirven esta imagen.
    for (const url of [IMAGEN_GRACIAS.src, ...IMAGEN_GRACIAS.srcSet.split(",").map((s) => s.trim().split(" ")[0]!)]) {
      expect(url.startsWith("/brand/")).toBe(true);
    }
  });

  it("los WebP existen y pesan poco (la imagen original de Peerlist, en PNG, pesaba ~640 KB)", () => {
    expect(statSync(`${WEB}public/brand/peerlist-gracias-640.webp`).size).toBeLessThan(60_000);
    expect(statSync(`${WEB}public/brand/peerlist-gracias-1200.webp`).size).toBeLessThan(150_000);
  });

  it("los textos, en los doce idiomas y sin dejar ninguno vacío", () => {
    for (const loc of LOCALES) {
      const m = JSON.parse(readFileSync(`${WEB}messages/${loc}.json`, "utf8")) as { landing: { thanks: Record<string, string> } };
      for (const k of CLAVES) expect(m.landing.thanks[k]?.trim().length, `${loc}: landing.thanks.${k}`).toBeGreaterThan(3);
      expect(m.landing.thanks.alt, loc).toContain("BiVelio Savings Layer");
      expect(m.landing.thanks.alt, loc).toContain("Thank you for your support!");
    }
  });

  it("está montada en la portada, antes de la tarjeta de las plataformas", () => {
    const portada = readFileSync(`${WEB}app/[locale]/page.tsx`, "utf8");
    const gracias = portada.indexOf("<GraciasPeerlist");
    expect(gracias).toBeGreaterThan(0);
    expect(gracias).toBeLessThan(portada.indexOf("<TarjetaLanzamiento"));
  });
});
