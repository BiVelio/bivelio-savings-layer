"use client";

import { useEffect, useState } from "react";

import { ANCHO_MINIMO_DE_LA_ESCENA, ESCENA_DEL_CASTILLO } from "./piel";

/** A 1x1 transparent GIF, inline: what <picture> picks on a narrow screen, so
    nothing is requested over the network (the CSP allows img-src data:). */
const NADA = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

/**
 * THE CASTLE PLATE BEHIND THE TOP OF A PAGE (level 2a, piel.ts).
 *
 * Decoration, and written so it can never compete with the page's text:
 *
 * 1. NOTHING IN THE HTML. The server and the first client render paint an
 *    empty, `aria-hidden` box: the HTML names no image to fetch early and the
 *    first paint is the one the page had without art.
 * 2. AFTER `load`. The <picture> is inserted once the window has fired its
 *    `load` event (at once when moving between pages with a <Link>, where the
 *    document loaded long ago).
 * 3. NOT ON PHONES. Below 761 px the <picture> picks an inline, empty source:
 *    the plate is never requested, and the sheet does not paint the box.
 * 4. A FADE. The image is transparent until it has decoded, then fades in
 *    (at once with reduced motion).
 *
 * If untwice.com does not answer, `onLoad` never fires and the box stays
 * empty: a plain sky, as in level 1.
 */
export function EscenaDelCastillo({ lado }: { lado: boolean }) {
  const [cargada, setCargada] = useState(false);
  const [pintada, setPintada] = useState(false);

  useEffect(() => {
    if (document.readyState === "complete") {
      setCargada(true);
      return;
    }
    const alCargar = () => setCargada(true);
    window.addEventListener("load", alCargar, { once: true });
    return () => window.removeEventListener("load", alCargar);
  }, []);

  return (
    // The landing's heading is centred; the other three start at the side.
    <div className={lado ? "ut-escena ut-escena--lado" : "ut-escena"} aria-hidden="true" data-pintada={pintada ? "" : undefined}>
      {cargada ? (
        <picture>
          <source media={`(max-width: ${ANCHO_MINIMO_DE_LA_ESCENA - 1}px)`} srcSet={NADA} />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={ESCENA_DEL_CASTILLO} alt="" width={1280} height={720} decoding="async" fetchPriority="low" onLoad={() => setPintada(true)} />
        </picture>
      ) : null}
    </div>
  );
}
