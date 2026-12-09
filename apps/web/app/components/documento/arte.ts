import { URL_DE_UNTWICE } from "../piel";

/**
 * THE UNTWICE ART OF THE TECHNICAL PAGES (level 2c, 09-12-2026).
 *
 * The characters and the illustrations are proprietary and are NOT part of
 * this Apache-2.0 repository: every file is referenced from untwice.com (the
 * CSP's img-src allows that host and no other, next.config.mjs) and never
 * copied here, exactly like the castle plate of level 2a (../piel.ts).
 *
 * All of it is decoration, `aria-hidden` and drawn on a canvas
 * (ArteDeUntwice.tsx): if untwice.com does not answer, the page loses a
 * drawing and nothing else.
 *
 * WEIGHT. The four characters are still poses of 12 to 15 kB. The one
 * illustration used (`instalar`, 152 kB) is under the 200 kB per media file
 * budget of the public pages; the other three illustrations of untwice.com
 * (211 to 217 kB) are over it and are not used.
 *
 * `ancho` and `alto` are the file's pixels: the box is reserved from them, so
 * nothing moves when the image arrives (CLS 0).
 */
const MEDIA = `${URL_DE_UNTWICE}/media`;

export const ARTE = {
  /** The guardian, standing: what stays inside, verification, terms. */
  guardian: { src: `${MEDIA}/sprites/pose/guardian-reposo.webp`, ancho: 172, alto: 240 },
  /** The guardian reading: the paper, the public bench. */
  lector: { src: `${MEDIA}/sprites/pose/guardian-leer.webp`, ancho: 202, alto: 240 },
  /** The hedgehog with its satchel and a letter: the guides. */
  erizo: { src: `${MEDIA}/sprites/pose/erizo-reposo.webp`, ancho: 186, alto: 240 },
  /** The cat carrying a letter: the request on its way. */
  gato: { src: `${MEDIA}/sprites/pose/gato-reposo.webp`, ancho: 167, alto: 240 },
  /** The rabbit carrying a letter. */
  conejo: { src: `${MEDIA}/sprites/pose/conejo-reposo.webp`, ancho: 156, alto: 240 },
  /** The guardian plumbing a pipe into the wall: installing, migrating. */
  instalar: { src: `${MEDIA}/ilustraciones/instalar.webp`, ancho: 1200, alto: 896 },
} as const;

export type NombreDeArte = keyof typeof ARTE;

/**
 * From which viewport width (px) each kind of art exists. Below it the image
 * is never requested and the sheet does not paint its box. Mirrored in
 * app/untwice-documento.css (arte.test.ts keeps the two in step).
 *
 * - A character beside a notice: from 761 px, the width from which level 2a
 *   paints the castle plate.
 * - A page-head illustration: from 1240 px, where the page head has a free
 *   column at the end of its text in the twelve languages (below that the
 *   text reaches into that column and the drawing would sit over it).
 */
export const ANCHO_MINIMO_DEL_PERSONAJE = 761;
export const ANCHO_MINIMO_DE_LA_CABECERA = 1240;
/** The privacy folder (and so its guardian) exists from this width: globals.css, `.priv-hero-arte`. */
export const ANCHO_MINIMO_DE_LA_CARPETA = 900;
