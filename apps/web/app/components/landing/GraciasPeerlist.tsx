import type { CSSProperties } from "react";

import { plataforma } from "@/lib/plataformas-de-lanzamiento";

export type TextosDeGracias = {
  kicker: string;
  titulo: string;
  texto: string;
  boton: string;
  alt: string;
  nuevaPestana: string;
};

/** La imagen de agradecimiento que da Peerlist Launchpad (tema claro: la web es solo clara), en WebP. */
export const IMAGEN_GRACIAS = {
  src: "/brand/peerlist-gracias-640.webp",
  srcSet: "/brand/peerlist-gracias-640.webp 640w, /brand/peerlist-gracias-1200.webp 1200w",
  width: 1200,
  height: 1200,
} as const;

/**
 * GRACIAS — el agradecimiento a quienes apoyaron el lanzamiento en Peerlist,
 * donde Savings fue el proyecto n.º 1 de la semana (decisión del dueño,
 * 7-12-2026: «hay que agradecer claramente todos los supports»). Al final de
 * la portada, después del cierre y justo antes de la tarjeta «Find us on …».
 *
 * · La imagen es la que genera Peerlist con las fotos de quienes apoyaron,
 *   servida DESDE LA WEB (public/brand, WebP de 640 y 1200 px): no se pide
 *   nada a terceros y no pasa por la optimización de imágenes de Vercel.
 *   En diferido: está al final de la página.
 * · El botón, en el verde de Peerlist del registro de plataformas (texto
 *   tinta, AA), lleva a la ficha del proyecto.
 */
export function GraciasPeerlist({ t }: { t: TextosDeGracias }) {
  const pl = plataforma("peerlist")!;
  const color = { "--lz-fondo": pl.color.fondo, "--lz-texto": pl.color.texto, "--lz-realce": pl.color.realce } as CSSProperties;
  return (
    <section className="gracias-sec" id="thanks" aria-labelledby="gracias-titulo">
      <div className="gracias-tarjeta rv">
        <div className="gracias-texto">
          <span className="eyebrow">{t.kicker}</span>
          <h2 id="gracias-titulo">{t.titulo}</h2>
          <p>{t.texto}</p>
          <a className="ph-boton" style={color} href={pl.ficha.tarjeta} target="_blank" rel="noopener">
            {t.boton}
            <span className="sr-only"> {t.nuevaPestana}</span>
          </a>
        </div>
        <figure className="gracias-imagen">
          {/* eslint-disable-next-line @next/next/no-img-element -- WebP ya
              optimizado en public/brand: sin next/image no hay transformación
              (ni coste) de Vercel por una imagen fija. */}
          <img
            src={IMAGEN_GRACIAS.src}
            srcSet={IMAGEN_GRACIAS.srcSet}
            sizes="(min-width: 900px) 420px, 88vw"
            width={IMAGEN_GRACIAS.width}
            height={IMAGEN_GRACIAS.height}
            alt={t.alt}
            loading="lazy"
            decoding="async"
          />
        </figure>
      </div>
    </section>
  );
}
