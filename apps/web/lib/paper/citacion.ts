import { CABECERA } from "@/app/[locale]/paper/contenido";
import { absolute, dondeVive, IMAGEN_AL_COMPARTIR } from "@/i18n/site";

import { EDICION_PAPER } from "./edicion";

/**
 * EL ARTÍCULO, LEGIBLE PARA GOOGLE SCHOLAR Y LOS BUSCADORES (auditoría SEO,
 * 2026-11-30). /en/paper no llevaba ni las etiquetas `citation_*` (Highwire
 * Press), que es lo que Google Scholar lee para listar una página como
 * artículo, ni un JSON-LD `ScholarlyArticle`.
 *
 * Cada dato sale de la cabecera generada desde docs/PAPER.md (`CABECERA`) o de
 * la edición vigente (`EDICION_PAPER`): nada se escribe aquí a mano. Solo en
 * /en/paper, la única edición indexable (el `canonical` de las otras once).
 */

/**
 * La URL canónica del artículo: la de /en (ver `generateMetadata` de /paper),
 * donde vive (fase 4, `dondeVive`): desde el 11-12-2026, cuando UnTwice #17
 * lo publicó allí con su canónica propia, https://untwice.com/en/paper/ (la
 * misma canónica que declara esa página: GET, 11-12-2026). Si volviera a
 * esperar a su gemela, la de savings. El PDF se queda en savings (plan §2 E).
 */
export const URL_DEL_ARTICULO = dondeVive(absolute("/en/paper"));

/**
 * Las etiquetas `citation_*` (Highwire Press) de Google Scholar: título, autor,
 * fecha (Scholar la quiere como «AAAA/MM/DD»), el PDF, el identificador de
 * arXiv y el DOI. El DOI sigue siendo el de Zenodo: el de arXiv
 * (10.48550/arXiv.…) aún no está registrado.
 */
export function metaDeCitacion(): Record<string, string> {
  return {
    citation_title: CABECERA.titulo,
    citation_author: CABECERA.autor,
    citation_publication_date: EDICION_PAPER.fecha.replaceAll("-", "/"),
    citation_pdf_url: absolute(EDICION_PAPER.pdf),
    citation_abstract_html_url: URL_DEL_ARTICULO,
    citation_arxiv_id: EDICION_PAPER.arxivId,
    citation_doi: EDICION_PAPER.doi,
    citation_language: "en",
  };
}

/** El JSON-LD `ScholarlyArticle` de /en/paper. */
export function articuloAcademico(descripcion: string) {
  const bivelio = { "@type": "Organization", name: "BiVelio", url: "https://bivelio.com" };
  return {
    "@context": "https://schema.org",
    "@type": "ScholarlyArticle",
    "@id": `${URL_DEL_ARTICULO}#article`,
    headline: CABECERA.titulo,
    name: CABECERA.titulo,
    alternativeHeadline: CABECERA.subtitulo,
    description: descripcion,
    author: { "@type": "Person", name: CABECERA.autor },
    publisher: { ...bivelio, logo: { "@type": "ImageObject", url: absolute("/logo-bivelio.png") } },
    datePublished: EDICION_PAPER.fecha,
    version: EDICION_PAPER.version,
    inLanguage: "en",
    url: URL_DEL_ARTICULO,
    mainEntityOfPage: { "@type": "WebPage", "@id": URL_DEL_ARTICULO },
    identifier: [
      { "@type": "PropertyValue", propertyID: "arXiv", value: EDICION_PAPER.arxivId },
      { "@type": "PropertyValue", propertyID: "DOI", value: EDICION_PAPER.doi },
    ],
    sameAs: [EDICION_PAPER.urlArxiv, EDICION_PAPER.urlDoi, EDICION_PAPER.urlZenodo],
    license: `https://spdx.org/licenses/${EDICION_PAPER.licencia}.html`,
    isAccessibleForFree: true,
    image: absolute(IMAGEN_AL_COMPARTIR.ruta),
    encoding: { "@type": "MediaObject", contentUrl: absolute(EDICION_PAPER.pdf), encodingFormat: "application/pdf" },
  };
}
