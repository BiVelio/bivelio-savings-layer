import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { CABECERA } from "@/app/[locale]/paper/contenido";

import { EDICION_PAPER } from "./edicion";

/**
 * La edición que el sitio ENLAZA tiene que ser la que el sitio PINTA: el PDF
 * existe, su versión, su identificador de arXiv y su DOI son los del contenido
 * generado de docs/PAPER.md, y ningún fichero fuente vuelve a enlazar el PDF de
 * una edición anterior.
 *
 * La versión oficial es la de arXiv (arXiv:2612.39856v1, 25-12-2026); el
 * registro v2.3-r1 de Zenodo es el mismo texto y conserva su DOI.
 */
const WEB = join(new URL(".", import.meta.url).pathname, "..", "..");

function fuentes(dir: string, acc: string[] = []): string[] {
  for (const e of readdirSync(dir)) {
    if (e === "node_modules" || e === ".next" || e === "public" || e.startsWith(".")) continue;
    const p = join(dir, e);
    if (statSync(p).isDirectory()) fuentes(p, acc);
    else if (/\.(?:tsx?|mjs|json|css|md|txt)$/.test(e) && !/\.(?:test|spec)\./.test(e)) acc.push(p);
  }
  return acc;
}

describe("artículo de investigación: una sola edición vigente", () => {
  it("el PDF de la constante existe en public/ y es un PDF", () => {
    expect(EDICION_PAPER.pdf).toMatch(/^\/papers\/[\w.-]+\.pdf$/);
    const ruta = join(WEB, "public", EDICION_PAPER.pdf);
    expect(existsSync(ruta), ruta).toBe(true);
    expect(readFileSync(ruta).subarray(0, 5).toString("latin1")).toBe("%PDF-");
    // El nombre del fichero lleva el identificador y la versión de arXiv: una edición nueva no pisa la anterior.
    expect(EDICION_PAPER.pdf).toBe(`/papers/bv-sala-savings-layer-arxiv-${EDICION_PAPER.arxivId}${EDICION_PAPER.arxivVersion}.pdf`);
    expect(EDICION_PAPER.version).toBe(`arXiv:${EDICION_PAPER.arxivId}${EDICION_PAPER.arxivVersion}`);
  });

  it("el PDF es el oficial de arXiv, byte a byte (no se recompila ni se retoca)", () => {
    const bytes = readFileSync(join(WEB, "public", EDICION_PAPER.pdf));
    expect(bytes.length).toBe(338_601);
    expect(createHash("sha256").update(bytes).digest("hex")).toBe("1317e5b29ae2b5f380dec58a1f9c62ba179d5a118c8d500b6c36698ce7b5b0cd");
  });

  it("todo PDF de public/papers es el oficial de arXiv: las rutas antiguas entregan los mismos bytes", () => {
    const dir = join(WEB, "public", "papers");
    const pdfs = readdirSync(dir).filter((f) => f.endsWith(".pdf")).sort();
    expect(pdfs).toContain(EDICION_PAPER.pdf.split("/").pop());
    expect(pdfs).toContain("bv-sala-savings-layer-v2.3-r1.pdf");
    for (const f of pdfs) {
      expect(createHash("sha256").update(readFileSync(join(dir, f))).digest("hex"), f).toBe("1317e5b29ae2b5f380dec58a1f9c62ba179d5a118c8d500b6c36698ce7b5b0cd");
    }
  });

  it("ningún fichero fuente (fuera de las pruebas) enlaza el PDF de una edición anterior", () => {
    const con = fuentes(WEB).filter((f) => /2026-10\.pdf|v2\.3-r1\.pdf/.test(readFileSync(f, "utf8")));
    expect(con.map((f) => f.replace(WEB, "apps/web"))).toEqual([]);
  });

  it("la versión es la de la cabecera del artículo que pinta /paper: la de arXiv, con su categoría", () => {
    const enCabecera = /arXiv:\d{4}\.\d{5}v\d+/.exec(CABECERA.version)?.[0];
    expect(enCabecera).toBe(EDICION_PAPER.version);
    expect(CABECERA.version).toContain(`${EDICION_PAPER.version} [${EDICION_PAPER.arxivCategoria}]`);
    // La cabecera ya no presenta «v2.3-r1» como la edición.
    expect(CABECERA.version).not.toContain(EDICION_PAPER.versionZenodo);
  });

  it("arXiv es la versión oficial: su enlace sale del identificador y el artículo lo cita como tal", () => {
    expect(EDICION_PAPER.arxivId).toBe("2612.39856");
    expect(EDICION_PAPER.urlArxiv).toBe(`https://arxiv.org/abs/${EDICION_PAPER.arxivId}`);
    const contenido = readFileSync(join(WEB, "app/[locale]/paper/contenido.ts"), "utf8");
    const linea = contenido.split("\n").find((l) => l.includes("arXiv (official version)"));
    expect(linea, "línea de arXiv en contenido.ts").toBeTruthy();
    expect(linea).toContain(EDICION_PAPER.urlArxiv);
    expect(linea).toContain(`${EDICION_PAPER.version} [${EDICION_PAPER.arxivCategoria}]`);
    // El DOI de arXiv aún no está registrado: no se enlaza ni se cita como DOI.
    expect(contenido).not.toContain("10.48550");
    expect(JSON.stringify(EDICION_PAPER)).not.toContain("10.48550");
  });

  it("el DOI es el del registro de Zenodo que cita el artículo, y las URL salen de él", () => {
    const contenido = readFileSync(join(WEB, "app/[locale]/paper/contenido.ts"), "utf8");
    const linea = contenido.split("\n").find((l) => l.includes("Zenodo record (the same text"));
    expect(linea, "línea del registro de Zenodo en contenido.ts").toBeTruthy();
    expect(linea).toContain(EDICION_PAPER.urlDoi);
    expect(linea).toContain(EDICION_PAPER.versionZenodo);
    expect(linea).toContain(EDICION_PAPER.licencia);
    expect(EDICION_PAPER.urlDoi).toBe(`https://doi.org/${EDICION_PAPER.doi}`);
    expect(EDICION_PAPER.urlZenodo).toBe(`https://zenodo.org/records/${EDICION_PAPER.doi.split(".").pop()}`);
    expect(EDICION_PAPER.urlTodasLasVersiones).toBe(`https://doi.org/${EDICION_PAPER.doiConcepto}`);
    expect(EDICION_PAPER.doiConcepto).not.toBe(EDICION_PAPER.doi);
  });

  it("la fecha es una fecha ISO válida y las páginas, un entero positivo", () => {
    expect(EDICION_PAPER.fecha).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(Number.isNaN(new Date(`${EDICION_PAPER.fecha}T00:00:00Z`).getTime())).toBe(false);
    expect(Number.isInteger(EDICION_PAPER.paginas) && EDICION_PAPER.paginas > 0).toBe(true);
  });

  it("la tarjeta y /paper toman los enlaces de la constante, no de una URL escrita a mano", () => {
    for (const f of ["app/components/campana/TarjetaPaper.tsx", "app/[locale]/paper/page.tsx", "app/components/BancoPublico.tsx"]) {
      const src = readFileSync(join(WEB, f), "utf8");
      expect(src, f).toContain('from "@/lib/paper/edicion"');
      expect(src, f).not.toMatch(/zenodo\.org|doi\.org|arxiv\.org|\/papers\/[\w.-]+\.pdf/);
    }
  });
});
