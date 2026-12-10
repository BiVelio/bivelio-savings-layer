"use client";

import { useEffect, useRef, useState } from "react";

/** A 1x1 transparent GIF, inline: what <picture> picks on a narrow screen, so
    nothing is requested over the network (the CSP allows img-src data:). */
const NADA = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

/**
 * ONE PIECE OF UNTWICE ART INSIDE A PAGE (level 2c): the courtyard behind the
 * home's receipts, the guardian of the 404.
 *
 * The art is proprietary and is NOT part of this Apache-2.0 repository: `src`
 * is always a file on untwice.com (piel.ts), never a copy. It is decoration:
 * if that host does not answer, the box stays transparent and the page loses
 * nothing else.
 *
 * Same rules as the castle plate behind the top of a page
 * (EscenaDelCastillo.tsx, which stays as level 2a left it), so that the art is
 * never the page's largest contentful paint:
 *
 * 1. NOTHING IN THE HTML. The server and the first client render paint an
 *    empty, `aria-hidden` box of the size the sheet gives it (no layout shift).
 * 2. AFTER `load`. The image is inserted once the window has fired `load`.
 * 3. `desdeAncho`: below that viewport width the <picture> picks an inline,
 *    empty source and the file is never requested. Leave it out only for a
 *    tiny file (the 13 kB guardian).
 * 4. FIRST PAINTED TRANSPARENT, THEN A FADE. The box is revealed
 *    (`data-pintada`) only after `img.decode()` has resolved AND two animation
 *    frames have passed; the reveal is an opacity transition in the sheet,
 *    with reduced motion too.
 */
export function LaminaDeUntwice({ src, ancho, alto, className, desdeAncho }: { src: string; ancho: number; alto: number; className: string; desdeAncho?: number }) {
  const [cargada, setCargada] = useState(false);
  const [pintada, setPintada] = useState(false);
  /** Bumped by every `load` of the image and on unmount: a reveal that was
      waiting for an older load (or for a component that is gone) is dropped. */
  const turno = useRef(0);

  useEffect(() => {
    if (document.readyState === "complete") {
      setCargada(true);
      return;
    }
    const alCargar = () => setCargada(true);
    window.addEventListener("load", alCargar, { once: true });
    return () => window.removeEventListener("load", alCargar);
  }, []);

  useEffect(
    () => () => {
      turno.current += 1;
    },
    [],
  );

  const alCargarLaImagen = (img: HTMLImageElement) => {
    const mio = (turno.current += 1);
    // The empty source (narrow window): nothing to show.
    if (img.currentSrc !== src) {
      setPintada(false);
      return;
    }
    const vigente = () => turno.current === mio && img.currentSrc === src;
    img.decode().then(
      () =>
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            if (vigente()) setPintada(true);
          }),
        ),
      // It could not be decoded: the box stays transparent.
      () => undefined,
    );
  };

  return (
    <div className={className} aria-hidden="true" data-pintada={pintada ? "" : undefined}>
      {cargada ? (
        <picture>
          {desdeAncho ? <source media={`not all and (min-width: ${desdeAncho}px)`} srcSet={NADA} /> : null}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={src} alt="" width={ancho} height={alto} decoding="async" fetchPriority="low" onLoad={(e) => alCargarLaImagen(e.currentTarget)} />
        </picture>
      ) : null}
    </div>
  );
}
