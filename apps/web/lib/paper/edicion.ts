/**
 * LA EDICIÓN VIGENTE DEL ARTÍCULO — fuente única.
 *
 * Todo enlace del sitio al artículo de investigación (la tarjeta de /benchmarks,
 * el enlace del método en el banco público y los botones de /paper) sale de
 * aquí. El TEXTO del artículo vive en `docs/PAPER.md` y llega a la web por
 * `app/[locale]/paper/contenido.ts`; `edicion.test.ts` exige que la versión,
 * el identificador de arXiv y el DOI de esta constante cuadren con los de ese
 * contenido y que el PDF exista en `public/`.
 *
 * LA VERSIÓN OFICIAL ES LA DE arXiv (25-12-2026): arXiv:2612.39856v1 [cs.AI],
 * enviada el 16-11-2026. Es el MISMO TEXTO que el registro v2.3-r1 de Zenodo,
 * que conserva su DOI como registro de archivo de esa misma versión. El PDF que
 * se descarga es el de arXiv (lleva su sello en el margen izquierdo). El DOI de
 * arXiv (10.48550/arXiv.2612.39856) aún no está registrado: no se enlaza como
 * DOI; se enlaza la página https://arxiv.org/abs/….
 *
 * Publicar una edición nueva: dejar el PDF en `public/papers/`, cambiar esta
 * constante y regenerar el contenido (`pnpm paper:contenido`). Las rutas de
 * los PDF anteriores (la de v2.3-r1 y la de octubre de 2026) siguen en
 * `public/papers/` porque puede haber enlaces externos, pero el sitio ya no
 * las enlaza y desde el 25-12-2026 entregan los mismos bytes que el PDF
 * oficial de arXiv: todo PDF descargable del artículo es el oficial
 * (`/papers/` queda fuera del middleware, así que no se puede redirigir).
 */
const DOI = "10.5281/zenodo.24278852";
/** El «concept DOI» de Zenodo: resuelve siempre a la última versión y lista todas. */
const DOI_CONCEPTO = "10.5281/zenodo.24278851";
/** El identificador de arXiv, sin versión, y la versión vigente allí. */
const ARXIV_ID = "2612.39856";
const ARXIV_VERSION = "v1";

export const EDICION_PAPER = {
  /** Como se cita la versión oficial: «arXiv:2612.39856v1». */
  version: `arXiv:${ARXIV_ID}${ARXIV_VERSION}`,
  /** Fecha de la edición: el envío de esa versión a arXiv (ISO, UTC). */
  fecha: "2026-11-16",
  paginas: 15,
  /** Ruta servida desde `public/`: el PDF oficial de arXiv, sin modificar. */
  pdf: `/papers/bv-sala-savings-layer-arxiv-${ARXIV_ID}${ARXIV_VERSION}.pdf`,
  arxivId: ARXIV_ID,
  arxivVersion: ARXIV_VERSION,
  /** Categoría principal en arXiv (sin listados cruzados). */
  arxivCategoria: "cs.AI",
  /** La página del artículo en arXiv (siempre la última versión). */
  urlArxiv: `https://arxiv.org/abs/${ARXIV_ID}`,
  /** El mismo texto en Zenodo: así se llama allí esta versión. */
  versionZenodo: "v2.3-r1",
  doi: DOI,
  urlDoi: `https://doi.org/${DOI}`,
  urlZenodo: "https://zenodo.org/records/24278852",
  doiConcepto: DOI_CONCEPTO,
  /** Todas las versiones. */
  urlTodasLasVersiones: `https://doi.org/${DOI_CONCEPTO}`,
  /** Identificador SPDX y cómo se escribe para quien lee. */
  licencia: "CC-BY-4.0",
  licenciaEtiqueta: "CC BY 4.0",
} as const;
