"use client";

import { useEffect, useSyncExternalStore } from "react";

import { ATRIBUTO_DEL_TEMA, CLAVE_DEL_TEMA, COLOR_DE_LA_BARRA, EVENTO_DEL_TEMA, MARCA_DEL_COLOR, PARAMETRO_DEL_TEMA, esTema, temaInicial, type Tema } from "./tema";

/**
 * EL BOTÓN DEL MODO NOCHE DE LAS PANTALLAS DE ACCESO (11-12-2026): el de
 * untwice.com, en forma y en sitio —un círculo de 44 px a la derecha de los
 * idiomas, con el sol que se vuelve luna— y con su comportamiento (tema.ts):
 * un interruptor (`aria-pressed`) con la etiqueta «Modo noche» en el idioma
 * de la página, que guarda la elección en `ut-tema`.
 *
 * Sale del servidor como «día» (el HTML es el mismo para todos) y al hidratar
 * lee el tema que el guion del <head> ya puso en <html>: lo que se ve no
 * cambia, porque el sol o la luna los pinta la hoja según ese atributo
 * (acceso.css, «El modo noche»); solo cambia `aria-pressed`.
 *
 * Al pulsarlo:
 *  · cambia el atributo de <html> en el mismo fotograma, con las transiciones
 *    de la página apagadas dos fotogramas (como untwice.com, `cambio-tema`):
 *    todo cambia a la vez y solo gira el dibujo del botón;
 *  · lo guarda en `ut-tema` (si el navegador deja);
 *  · si la URL traía `?tema=`, lo quita de la URL: desde ahí manda lo elegido,
 *    y el cambio de idioma, que conserva la consulta, no lo deshace;
 *  · ajusta el color de la barra del navegador (`theme-color`).
 * Y se pone al día si se elige en otra pestaña (evento `storage`) o al volver
 * con «atrás» a una página guardada en memoria (`pageshow`), como la portada.
 *
 * LA PLANCHA DEL OTRO TEMA, LISTA ANTES DEL CLIC. Solo se descarga la plancha
 * que se ve (la otra va con `display: none` y `loading="lazy"`). Al acercar el
 * ratón o el foco al botón, si la plancha de ahora se está viendo, la otra
 * pasa a `loading="eager"` y el navegador la pide (la misma medida, por su
 * `srcset`): al pulsar ya está. Como hace untwice.com con la suya. Donde la
 * plancha no se ve (un móvil), no se pide nada.
 */
export function BotonDeTema({ etiqueta }: { etiqueta: string }) {
  const noche = useSyncExternalStore(suscribirse, esDeNoche, deDiaEnElServidor);

  // Si el guion del <head> no llegó a correr (una CSP sin guiones en línea,
  // un bloqueador), el tema se pone aquí, con la misma regla: tarde y con
  // destello, pero el botón y la noche siguen funcionando.
  useEffect(() => {
    if (document.documentElement.hasAttribute(ATRIBUTO_DEL_TEMA)) return;
    let oscuro = false;
    try {
      oscuro = window.matchMedia("(prefers-color-scheme: dark)").matches;
    } catch {
      // Sin matchMedia, de día.
    }
    ponerTema(temaInicial(leerGuardado(), window.location.search, oscuro));
  }, []);

  // El color de la barra del navegador sigue al tema mientras se ve el acceso,
  // y se va con él (al panel, tras entrar, se llega sin recargar).
  useEffect(() => {
    ponerColorDeLaBarra(noche ? "noche" : "dia");
  }, [noche]);
  useEffect(() => quitarColorDeLaBarra, []);

  return (
    <button
      type="button"
      className="acc-tema"
      aria-pressed={noche}
      aria-label={etiqueta}
      onClick={() => cambiarDeTema(noche ? "dia" : "noche")}
      onPointerEnter={prepararLaOtraPlancha}
      onFocus={prepararLaOtraPlancha}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <defs>
          <mask id="acc-luna">
            <rect width="24" height="24" fill="#fff" />
            <circle className="acc-tema-sombra" cx="16" cy="8" r="7" fill="#000" />
          </mask>
        </defs>
        <circle cx="12" cy="12" r="6.2" fill="currentColor" mask="url(#acc-luna)" />
        <g className="acc-tema-rayos" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <line x1="12" y1="1.5" x2="12" y2="3.5" />
          <line x1="12" y1="20.5" x2="12" y2="22.5" />
          <line x1="1.5" y1="12" x2="3.5" y2="12" />
          <line x1="20.5" y1="12" x2="22.5" y2="12" />
          <line x1="4.6" y1="4.6" x2="6" y2="6" />
          <line x1="18" y1="18" x2="19.4" y2="19.4" />
          <line x1="4.6" y1="19.4" x2="6" y2="18" />
          <line x1="18" y1="6" x2="19.4" y2="4.6" />
        </g>
      </svg>
    </button>
  );
}

const esDeNoche = () => document.documentElement.getAttribute(ATRIBUTO_DEL_TEMA) === "noche";
const deDiaEnElServidor = () => false;

function suscribirse(avisar: () => void) {
  // Otra pestaña (la portada no: es otro origen) eligió un tema.
  const alGuardarse = (e: StorageEvent) => {
    if (e.key === CLAVE_DEL_TEMA && esTema(e.newValue)) ponerTema(e.newValue);
  };
  // Vuelta con «atrás» a una página guardada en memoria: lo elegido mientras tanto.
  const alVolver = (e: PageTransitionEvent) => {
    if (!e.persisted) return;
    const guardado = leerGuardado();
    if (guardado) ponerTema(guardado);
  };
  window.addEventListener(EVENTO_DEL_TEMA, avisar);
  window.addEventListener("storage", alGuardarse);
  window.addEventListener("pageshow", alVolver);
  return () => {
    window.removeEventListener(EVENTO_DEL_TEMA, avisar);
    window.removeEventListener("storage", alGuardarse);
    window.removeEventListener("pageshow", alVolver);
  };
}

function leerGuardado(): Tema | null {
  try {
    const guardado = localStorage.getItem(CLAVE_DEL_TEMA);
    return esTema(guardado) ? guardado : null;
  } catch {
    return null;
  }
}

/** Pone el tema en <html>, con las transiciones apagadas dos fotogramas, y avisa. */
function ponerTema(tema: Tema) {
  const raiz = document.documentElement;
  if (raiz.getAttribute(ATRIBUTO_DEL_TEMA) === tema) return;
  raiz.setAttribute("data-tema-cambiando", "");
  raiz.setAttribute(ATRIBUTO_DEL_TEMA, tema);
  requestAnimationFrame(() => requestAnimationFrame(() => raiz.removeAttribute("data-tema-cambiando")));
  window.dispatchEvent(new Event(EVENTO_DEL_TEMA));
}

function cambiarDeTema(tema: Tema) {
  try {
    localStorage.setItem(CLAVE_DEL_TEMA, tema);
  } catch {
    // Sin almacenamiento, el tema vale para esta página.
  }
  const url = new URL(window.location.href);
  if (url.searchParams.has(PARAMETRO_DEL_TEMA)) {
    url.searchParams.delete(PARAMETRO_DEL_TEMA);
    // Con `null`, como pide Next: él conserva su estado y se entera de la URL nueva.
    window.history.replaceState(null, "", url);
  }
  ponerTema(tema);
}

function ponerColorDeLaBarra(tema: Tema) {
  let meta = document.head.querySelector<HTMLMetaElement>(`meta[${MARCA_DEL_COLOR}]`);
  if (!meta) {
    meta = document.createElement("meta");
    meta.setAttribute("name", "theme-color");
    meta.setAttribute(MARCA_DEL_COLOR, "");
    document.head.insertBefore(meta, document.head.firstChild);
  }
  meta.setAttribute("content", COLOR_DE_LA_BARRA[tema]);
}

function quitarColorDeLaBarra() {
  document.head.querySelector(`meta[${MARCA_DEL_COLOR}]`)?.remove();
}

function prepararLaOtraPlancha() {
  const planchas = [...document.querySelectorAll<HTMLImageElement>("img.acc-plancha")];
  if (!planchas.some((p) => p.getClientRects().length > 0)) return;
  for (const p of planchas) if (p.loading === "lazy") p.loading = "eager";
}
