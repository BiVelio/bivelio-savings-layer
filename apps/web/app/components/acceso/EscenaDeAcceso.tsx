import type { CSSProperties } from "react";
import { useTranslations } from "next-intl";

import { PLANCHA_DE_ACCESO, PLANCHA_DE_ACCESO_NOCHE, type PersonajeDeUntwice } from "@/app/components/piel";

import { PersonajeDeAcceso } from "./PersonajeDeAcceso";

/** Los cuatro personajes, en el orden en que salen en la tira. */
const ORDEN: readonly PersonajeDeUntwice[] = ["erizo", "gato", "guardian", "conejo"];

/**
 * El ancho al que se pinta la plancha, para que el navegador elija entre
 * 1280, 1920 y 2560: en dos columnas, la ventana menos la columna de la
 * tarjeta; en una, casi la ventana entera (hasta 1200 px).
 */
const TAMANOS = "(min-width: 1024px) and (min-aspect-ratio: 6/5) calc(100vw - 620px), min(1200px, calc(100vw - 32px))";

/**
 * LA ESCENA DE LAS PANTALLAS DE ACCESO («castillo», 10-12-2026): lo que la
 * portada de untwice.com cuenta, junto al formulario. El título de la portada
 * («¿Por qué pagar / dos veces?», con el subrayado de la ruta), su lema y la
 * plancha del castillo ENTERA.
 *
 * QUÉ SE VE LO DECIDE LA HOJA, no un guion (acceso.css): la escena es un
 * contenedor de tamaño y enseña lo que cabe ENTERO en el hueco que deja la
 * tarjeta. A la derecha en un escritorio apaisado; debajo de la tarjeta en
 * una tableta (título, lema y plancha; o la plancha sola); en un móvil, una
 * tira de tres personajes enteros —los que no van junto al titular— y, si
 * hay sitio, el lema encima; si no cabe nada entero, nada. Nunca un trozo de
 * dibujo, nunca a caballo del borde de la ventana, nunca velado.
 *
 * El arte se pide a untwice.com (piel.ts), con `loading="lazy"`: lo que la
 * hoja no enseña no se descarga.
 *
 * DE NOCHE, LA PLANCHA DE NOCHE (11-12-2026): la misma que enseña untwice.com
 * en su modo noche, a la misma medida. Van las dos en el cuadro y la hoja
 * enseña la del tema (`data-tema` en <html>; acceso.css, «El modo noche»):
 * la otra no se pinta, y por ser perezosa tampoco se descarga hasta que el
 * botón del tema la prepara (BotonDeTema). Los personajes son los mismos de
 * día y de noche (como en la portada).
 */
export function EscenaDeAcceso({ personaje }: { personaje: PersonajeDeUntwice }) {
  const t = useTranslations("auth.escena");
  const tira = ORDEN.filter((p) => p !== personaje);
  // Las dos líneas del título no se parten (el subrayado va bajo la segunda):
  // la hoja saca su letra del ancho según la más larga del idioma.
  const letras = { "--acc-escena-letras": Math.max(t("linea1").length, t("linea2").length) } as CSSProperties;
  return (
    <aside className="acc-escena" aria-labelledby="acc-escena-titulo">
      <div className="acc-escena-marco" style={letras}>
        <p className="acc-escena-titulo" id="acc-escena-titulo">
          <span className="acc-escena-linea">{t("linea1")}</span>{" "}
          <span className="acc-escena-linea acc-escena-ultima">
            {t("linea2")}
            <Subrayado />
          </span>
        </p>
        <p className="acc-lema">{t("lema")}</p>
        <figure className="acc-cuadro">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            className="acc-plancha acc-plancha--dia"
            src={PLANCHA_DE_ACCESO.src}
            srcSet={PLANCHA_DE_ACCESO.srcSet}
            sizes={TAMANOS}
            width={PLANCHA_DE_ACCESO.ancho}
            height={PLANCHA_DE_ACCESO.alto}
            alt=""
            loading="lazy"
            decoding="async"
          />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            className="acc-plancha acc-plancha--noche"
            src={PLANCHA_DE_ACCESO_NOCHE.src}
            srcSet={PLANCHA_DE_ACCESO_NOCHE.srcSet}
            sizes={TAMANOS}
            width={PLANCHA_DE_ACCESO_NOCHE.ancho}
            height={PLANCHA_DE_ACCESO_NOCHE.alto}
            alt=""
            loading="lazy"
            decoding="async"
          />
        </figure>
      </div>
      <div className="acc-tira-grupo">
        <p className="acc-tira-lema">{t("lema")}</p>
        <div className="acc-tira" aria-hidden="true">
          {tira.map((p) => (
            <PersonajeDeAcceso key={p} nombre={p} />
          ))}
        </div>
      </div>
    </aside>
  );
}

/** El subrayado de la ruta bajo «dos veces?»: del azul al menta, con sus dos paradas. */
function Subrayado() {
  return (
    <svg className="acc-escena-subrayado" viewBox="0 0 200 20" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="acc-g-subrayado" gradientUnits="userSpaceOnUse" x1="10" y1="0" x2="190" y2="0">
          <stop offset="0" stopColor="#2f6bff" />
          <stop offset=".55" stopColor="#22d3ee" />
          <stop offset="1" stopColor="#5ef2a5" />
        </linearGradient>
      </defs>
      <line x1="10" y1="10" x2="190" y2="10" stroke="url(#acc-g-subrayado)" strokeWidth="5" strokeLinecap="round" />
      <circle cx="10" cy="10" r="7" fill="#2f6bff" />
      <circle cx="190" cy="10" r="7" fill="#5ef2a5" />
    </svg>
  );
}
