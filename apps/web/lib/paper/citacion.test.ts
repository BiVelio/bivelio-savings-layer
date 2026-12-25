import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { CABECERA } from "@/app/[locale]/paper/contenido";
import { absolute, dondeVive } from "@/i18n/site";
import { serializarJsonLd } from "@/lib/seo/datos-estructurados";

import { articuloAcademico, metaDeCitacion, URL_DEL_ARTICULO } from "./citacion";
import { EDICION_PAPER } from "./edicion";

const PUBLIC = fileURLToPath(new URL("../../public", import.meta.url));

/**
 * /en/paper, legible para Google Scholar (`citation_*`) y para los buscadores
 * (`ScholarlyArticle`): cada dato sale de la cabecera del artículo o de la
 * edición vigente, nunca escrito a mano.
 */
describe("las etiquetas citation_* del artículo", () => {
  const meta = metaDeCitacion();

  it("lleva las cuatro que Google Scholar exige: título, autor, fecha y PDF", () => {
    expect(meta.citation_title).toBe(CABECERA.titulo);
    expect(meta.citation_author).toBe(CABECERA.autor);
    // Scholar quiere la fecha con barras: «2026/11/16», no «2026-11-16».
    expect(meta.citation_publication_date).toMatch(/^\d{4}\/\d{2}\/\d{2}$/);
    expect(meta.citation_publication_date).toBe(EDICION_PAPER.fecha.replaceAll("-", "/"));
    expect(meta.citation_pdf_url).toMatch(/^https:\/\//);
    expect(meta.citation_pdf_url!.endsWith(EDICION_PAPER.pdf)).toBe(true);
  });

  it("el PDF que anuncia existe en public/ y es el de la edición vigente", () => {
    expect(existsSync(`${PUBLIC}${EDICION_PAPER.pdf}`)).toBe(true);
    // La edición vigente es la de arXiv: el fichero lleva su identificador y su versión.
    expect(meta.citation_pdf_url).toContain(`arxiv-${EDICION_PAPER.arxivId}${EDICION_PAPER.arxivVersion}.pdf`);
  });

  it("el identificador de arXiv, el DOI y la página del resumen son los de la edición indexable", () => {
    expect(meta.citation_arxiv_id).toBe("2612.39856");
    expect(meta.citation_arxiv_id).toBe(EDICION_PAPER.arxivId);
    // El DOI es el de Zenodo: el de arXiv (10.48550/…) aún no está registrado.
    expect(meta.citation_doi).toBe(EDICION_PAPER.doi);
    expect(meta.citation_doi).toMatch(/^10\.5281\/zenodo\./);
    expect(meta.citation_abstract_html_url).toBe(URL_DEL_ARTICULO);
    // La de /en/paper, donde vive (fase 4): desde el 11-12-2026 (UnTwice #17), su gemela de untwice.com.
    expect(URL_DEL_ARTICULO).toBe(dondeVive(absolute("/en/paper")));
    expect(URL_DEL_ARTICULO).toBe("https://untwice.com/en/paper/");
  });
});

describe("el JSON-LD ScholarlyArticle", () => {
  const datos = articuloAcademico("Descripción de prueba");

  it("tipo, título, autor, fecha, versión e idioma de la cabecera y la edición", () => {
    expect(datos["@context"]).toBe("https://schema.org");
    expect(datos["@type"]).toBe("ScholarlyArticle");
    expect(datos.headline).toBe(CABECERA.titulo);
    expect(datos.author).toEqual({ "@type": "Person", name: CABECERA.autor });
    expect(datos.datePublished).toBe(EDICION_PAPER.fecha);
    expect(datos.version).toBe(EDICION_PAPER.version);
    expect(datos.inLanguage).toBe("en");
    expect(datos.description).toBe("Descripción de prueba");
  });

  it("apunta a la página canónica, a arXiv, al DOI y al PDF", () => {
    expect(datos.url).toBe(URL_DEL_ARTICULO);
    expect(datos.mainEntityOfPage["@id"]).toBe(URL_DEL_ARTICULO);
    expect(datos.identifier).toEqual([
      { "@type": "PropertyValue", propertyID: "arXiv", value: EDICION_PAPER.arxivId },
      { "@type": "PropertyValue", propertyID: "DOI", value: EDICION_PAPER.doi },
    ]);
    expect(datos.sameAs[0]).toBe("https://arxiv.org/abs/2612.39856");
    expect(datos.sameAs).toContain(EDICION_PAPER.urlDoi);
    // El DOI de arXiv no se enlaza mientras no esté registrado.
    expect(JSON.stringify(datos)).not.toContain("10.48550");
    expect(datos.encoding.contentUrl).toBe(metaDeCitacion().citation_pdf_url);
    expect(datos.license).toBe(`https://spdx.org/licenses/${EDICION_PAPER.licencia}.html`);
  });

  it("se serializa sin `<` que pueda cerrar el <script>", () => {
    expect(serializarJsonLd(datos)).not.toContain("<");
  });
});
