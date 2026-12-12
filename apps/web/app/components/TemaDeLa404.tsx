"use client";

import { useLayoutEffect } from "react";

import { ATRIBUTO_DEL_TEMA, CLAVE_DEL_TEMA, COLOR_DE_LA_BARRA, MARCA_DEL_COLOR, esTema, temaInicial, type Tema } from "./acceso/tema";

/**
 * EL MODO NOCHE DE LA 404, SIN EL GUION DEL <head> (12-12-2026).
 *
 * El tema de untwice.com (`data-tema` en <html>: `ut-tema`, `?tema=` y, sin
 * elección, el sistema; acceso/tema.ts) lo pone antes del primer pintado el
 * guion del <head> del layout. En la 404 de una carga directa ese guion no
 * llega a correr: Next sirve su «cascarón de error» (`<html
 * id="__next_error__">` con el <body> vacío, y el 404 de verdad) y pinta la
 * página en el navegador, donde un <script> que pone React no se ejecuta. Así
 * que la 404 pone el tema ella misma, con la MISMA regla (`temaInicial`), en un
 * efecto de maquetación: corre tras montar y antes de que el navegador pinte,
 * así que el primer fotograma con la página ya sale en su tema.
 *
 * Si el atributo ya está (se llegó a la 404 navegando dentro de la app, con el
 * guion ya corrido, o con el tema elegido en el botón del acceso), se respeta.
 *
 * Y el color de la barra del navegador, como en el acceso: una etiqueta
 * `theme-color` propia (`MARCA_DEL_COLOR`) delante de la del layout, que se
 * va con la 404 (si la puso ella).
 */
export function TemaDeLa404() {
  useLayoutEffect(() => {
    const raiz = document.documentElement;
    const puesto = raiz.getAttribute(ATRIBUTO_DEL_TEMA);
    const tema: Tema = esTema(puesto) ? puesto : temaInicial(leerGuardado(), window.location.search, prefiereOscuro());
    if (puesto !== tema) raiz.setAttribute(ATRIBUTO_DEL_TEMA, tema);

    let meta = document.head.querySelector<HTMLMetaElement>(`meta[${MARCA_DEL_COLOR}]`);
    const laPusoEsta = !meta;
    if (!meta) {
      meta = document.createElement("meta");
      meta.setAttribute("name", "theme-color");
      meta.setAttribute(MARCA_DEL_COLOR, "");
      document.head.insertBefore(meta, document.head.firstChild);
    }
    meta.setAttribute("content", COLOR_DE_LA_BARRA[tema]);
    return () => {
      if (laPusoEsta) meta.remove();
    };
  }, []);
  return null;
}

function leerGuardado(): string | null {
  try {
    return localStorage.getItem(CLAVE_DEL_TEMA);
  } catch {
    return null;
  }
}

function prefiereOscuro(): boolean {
  try {
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  } catch {
    return false;
  }
}
