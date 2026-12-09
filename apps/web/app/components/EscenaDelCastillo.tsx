"use client";

import { useEffect, useRef, useState } from "react";

import { ANCHO_MINIMO_DE_LA_ESCENA, ESCENA_DEL_CASTILLO } from "./piel";

/** A 1x1 transparent GIF, inline: what <picture> picks on a narrow screen, so
    nothing is requested over the network (the CSP allows img-src data:). */
const NADA = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

/**
 * THE CASTLE PLATE BEHIND THE TOP OF A PAGE (level 2a, piel.ts).
 *
 * Decoration, and written so it does not compete with the page's text:
 *
 * 1. NOTHING IN THE HTML. The server and the first client render paint an
 *    empty, `aria-hidden` box: the HTML names no image to fetch early and the
 *    first paint is the one the page had without art.
 * 2. AFTER `load`. The <picture> is inserted once the window has fired its
 *    `load` event (at once when moving between pages with a <Link>, where the
 *    document loaded long ago).
 * 3. NOT ON PHONES. Below 761 px the <picture> picks an inline, empty source:
 *    the plate is never requested, and the sheet does not paint the box. The
 *    source's media query is the exact negation of the sheet's, so no width
 *    (fractional ones included) downloads a plate it will not show.
 * 4. FIRST PAINTED TRANSPARENT, THEN A FADE. The box is at opacity 0 while
 *    the image loads, decodes and is laid out; it is revealed
 *    (`data-pintada`) only after `img.decode()` has resolved AND two animation
 *    frames have passed, and the reveal is always an opacity transition, with
 *    reduced motion too (a fade is not motion; it is only shorter there). So
 *    the image's first frames are at opacity 0 in every mode, which is what
 *    keeps Chrome from taking it as a largest-contentful-paint candidate.
 *    Revealing it in the very frame it was first painted, without a
 *    transition, made it the LCP with reduced motion (~330 ms -> ~950 ms).
 * 5. ONLY THE PLATE REVEALS. The empty source fires `load` too: it never sets
 *    `data-pintada`, and it clears it, so widening a narrow window fades the
 *    plate in like a first visit instead of popping it in.
 *
 * If untwice.com does not answer, the image never loads and the box stays
 * transparent: a plain sky, as in level 1.
 */
export function EscenaDelCastillo({ lado }: { lado: boolean }) {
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
    if (img.currentSrc !== ESCENA_DEL_CASTILLO) {
      setPintada(false);
      return;
    }
    const vigente = () => turno.current === mio && img.currentSrc === ESCENA_DEL_CASTILLO;
    img.decode().then(
      () =>
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            if (vigente()) setPintada(true);
          }),
        ),
      // It could not be decoded (or the source changed meanwhile, and then its
      // own `load` decides): the box stays transparent.
      () => undefined,
    );
  };

  return (
    // The landing's heading is centred; the other three start at the side.
    <div className={lado ? "ut-escena ut-escena--lado" : "ut-escena"} aria-hidden="true" data-pintada={pintada ? "" : undefined}>
      {cargada ? (
        <picture>
          <source media={`not all and (min-width: ${ANCHO_MINIMO_DE_LA_ESCENA}px)`} srcSet={NADA} />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={ESCENA_DEL_CASTILLO} alt="" width={1280} height={720} decoding="async" fetchPriority="low" onLoad={(e) => alCargarLaImagen(e.currentTarget)} />
        </picture>
      ) : null}
    </div>
  );
}
