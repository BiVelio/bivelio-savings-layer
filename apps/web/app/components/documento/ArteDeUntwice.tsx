"use client";

import { useEffect, useRef, useState } from "react";

import { ARTE, type NombreDeArte } from "./arte";

/**
 * ONE PIECE OF UNTWICE ART, LATE, TRANSPARENT FIRST, AND NEVER AN IMAGE
 * ELEMENT (level 2c).
 *
 * The contract of the castle plate of level 2a (../EscenaDelCastillo.tsx),
 * plus one thing the plate did not need:
 *
 * 1. NOTHING IN THE HTML. The server and the first client render paint an
 *    empty, `aria-hidden` box of the art's proportions: the HTML names no
 *    image, and the box already has its size, so nothing moves later.
 * 2. AFTER `load`, AND ONLY ON A WIDE SCREEN. The file is requested once the
 *    window has fired `load` and only while the viewport is at least `desde`
 *    px wide: below that nothing is requested (and the sheet does not paint
 *    the box).
 * 3. FIRST PAINTED TRANSPARENT, THEN A FADE. The box stays at opacity 0 until
 *    the image has decoded, has been drawn AND two animation frames have
 *    passed; the reveal is always an opacity transition, with reduced motion
 *    too (only shorter).
 * 4. DRAWN ON A <canvas>, NOT SHOWN AS AN <img>. Measured on this level: the
 *    transparent first paint keeps the castle plate out of Chrome's
 *    largest-contentful-paint candidates, but it did NOT keep out an
 *    illustration smaller than the viewport: shown as an <img>, the 300 px
 *    illustration of the migration guide became that page's LCP at the moment
 *    it was revealed (72 ms -> 1248 ms on desktop). A canvas is not an LCP
 *    candidate at any size, so the art is decoded off-document and drawn. The
 *    page's largest contentful paint stays its own text, whatever the size of
 *    the drawing.
 *
 * If untwice.com does not answer, nothing is drawn and the box stays
 * transparent.
 */
export function ArteDeUntwice({ arte, desde, className }: { arte: NombreDeArte; desde: number; className?: string }) {
  const { src, ancho, alto } = ARTE[arte];
  const [visible, setVisible] = useState(false);
  const [pintada, setPintada] = useState(false);
  const lienzo = useRef<HTMLCanvasElement>(null);

  // When: after the window's `load`, and only while the screen is wide enough.
  useEffect(() => {
    const ancha = window.matchMedia(`(min-width: ${desde}px)`);
    let cargada = document.readyState === "complete";
    const decidir = () => setVisible(cargada && ancha.matches);
    const alCargar = () => {
      cargada = true;
      decidir();
    };
    decidir();
    if (!cargada) window.addEventListener("load", alCargar, { once: true });
    ancha.addEventListener("change", decidir);
    return () => {
      window.removeEventListener("load", alCargar);
      ancha.removeEventListener("change", decidir);
    };
  }, [desde]);

  // What: fetch, decode off-document, draw, and only then reveal.
  useEffect(() => {
    if (!visible) {
      setPintada(false);
      return;
    }
    let vigente = true;
    let observador: ResizeObserver | undefined;
    const img = new Image();
    img.decoding = "async";
    img.fetchPriority = "low";
    img.src = src;
    img.decode().then(
      () => {
        const c = lienzo.current;
        const ctx = c?.getContext("2d");
        if (!vigente || !c || !ctx) return;
        // Drawn at the size it is shown (times the screen's density, never
        // above the file's own pixels), so the browser does not rescale it again.
        const dibujar = () => {
          const escala = Math.min(1, ((c.clientWidth || ancho) * (window.devicePixelRatio || 1)) / ancho);
          const w = Math.max(1, Math.round(ancho * escala));
          // Drawn again only when the box has GROWN (a wider window): never for less.
          if (w <= c.width) return;
          c.width = w;
          c.height = Math.max(1, Math.round(alto * escala));
          ctx.imageSmoothingQuality = "high";
          ctx.drawImage(img, 0, 0, c.width, c.height);
        };
        dibujar();
        if (typeof ResizeObserver !== "undefined") {
          observador = new ResizeObserver(dibujar);
          observador.observe(c);
        }
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            if (vigente) setPintada(true);
          }),
        );
      },
      // It could not be fetched or decoded: the box stays transparent.
      () => undefined,
    );
    return () => {
      vigente = false;
      observador?.disconnect();
    };
  }, [visible, src, ancho, alto]);

  return (
    <span
      className={className ? `utd-arte ${className}` : "utd-arte"}
      aria-hidden="true"
      data-arte={arte}
      data-pintada={pintada ? "" : undefined}
      style={{ aspectRatio: `${ancho} / ${alto}` }}
    >
      {visible ? <canvas ref={lienzo} width={1} height={1} /> : null}
    </span>
  );
}
