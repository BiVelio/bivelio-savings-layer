"use client";

import { useEffect, useRef, useState } from "react";
import { useLocale } from "next-intl";

import { metaFor } from "@/i18n/locale-meta";
import { usePathname } from "@/i18n/navigation";
import { IDIOMAS_DEL_SITIO_PUBLICO } from "@/lib/hosts/reglas";

import { consultaEnOtroIdioma } from "./consulta-en-otro-idioma";
import { EVENTO_DEL_TEMA } from "./tema";

/**
 * LOS IDIOMAS DE untwice.com, LOS MISMOS Y EN SU ORDEN (11-12-2026; CEO:
 * «tiene que tener … los mismos idiomas que tiene la landing»): EN · ES · CA
 * · FR (`IDIOMAS_DEL_SITIO_PUBLICO`, lib/hosts/reglas.ts). Hasta ese día eran
 * dos, EN | ES. Quien está en otro de los doce idiomas de la app ve también
 * el suyo, el primero y marcado como actual, para saber dónde está.
 *
 * DOS CARAS, SEGÚN EL ANCHO (las pone la hoja, acceso.css):
 *  · desde 600 px, píldoras, una por idioma;
 *  · por debajo, el menú compacto de la portada: una píldora con el idioma
 *    actual («EN ▾») que abre la lista con el nombre de cada uno. En un móvil
 *    no caben cuatro píldoras (cinco en alemán), el botón del tema y la marca
 *    en una fila. Es un <details>: se abre sin esperar a que cargue nada, y
 *    al hidratar se cierra también con Escape, con un clic fuera o al salir
 *    el foco, como en untwice.com.
 *
 * Cada enlace es la MISMA pantalla en el otro idioma y conserva la consulta
 * (`?next=…`, el plan elegido, la invitación, el clic del anuncio, el tema):
 * cambiar de idioma no puede hacer perder lo que se traía. El `next`, además,
 * pasa al idioma nuevo si empezaba por el viejo (`/nl/dashboard?plan=pro` →
 * `/en/dashboard?plan=pro`, desde el 12-12-2026): tras crear la cuenta, el
 * panel se abre en el idioma elegido. El primer pintado
 * lleva el enlace sin consulta —el HTML de una página estática no la conoce—,
 * y al montar se le añade la de la barra de direcciones (como
 * EnlaceConDestino), y otra vez si el botón del tema la cambia (le quita
 * `?tema=`).
 *
 * Cada píldora se lee por su nombre propio («English», «Català»), que
 * contiene lo que se ve (WCAG 2.5.3); el código de dos letras es solo el
 * dibujo. En la lista del menú se ve el nombre entero.
 *
 * Enlaces normales (navegación completa) a propósito: el cambio de idioma
 * recarga el catálogo de mensajes entero, y así no depende del host (en
 * app.untwice.com el `Link` de la app reescribe algunos destinos).
 */
export function IdiomasDeAcceso({ etiqueta }: { etiqueta: string }) {
  const actual = useLocale();
  const ruta = usePathname();
  const [consulta, setConsulta] = useState("");
  const menu = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const leer = () => setConsulta(window.location.search);
    leer();
    window.addEventListener(EVENTO_DEL_TEMA, leer);
    return () => window.removeEventListener(EVENTO_DEL_TEMA, leer);
  }, []);

  // El menú compacto se cierra como el de la portada: Escape (con el foco de
  // vuelta en su botón), un clic fuera o el foco fuera.
  useEffect(() => {
    const cerrarSiFuera = (e: Event) => {
      const m = menu.current;
      if (m?.open && e.target instanceof Node && !m.contains(e.target)) m.open = false;
    };
    const conEscape = (e: KeyboardEvent) => {
      const m = menu.current;
      if (e.key !== "Escape" || !m?.open) return;
      m.open = false;
      m.querySelector("summary")?.focus();
    };
    document.addEventListener("click", cerrarSiFuera);
    document.addEventListener("focusin", cerrarSiFuera);
    document.addEventListener("keydown", conEscape);
    return () => {
      document.removeEventListener("click", cerrarSiFuera);
      document.removeEventListener("focusin", cerrarSiFuera);
      document.removeEventListener("keydown", conEscape);
    };
  }, []);

  const idiomas = idiomasDeAcceso(actual);
  // La consulta, con el `next` en el idioma nuevo si lo traía en el viejo
  // (consulta-en-otro-idioma.ts): el panel se abre luego en el idioma elegido.
  const destino = (idioma: string) => `/${idioma}${ruta === "/" ? "" : ruta}${consultaEnOtroIdioma(consulta, idioma)}`;

  return (
    <nav className="acc-idiomas" aria-label={etiqueta}>
      <div className="acc-idiomas-pildoras">
        {idiomas.map((idioma) =>
          idioma === actual ? (
            <span key={idioma} className="acc-idioma" aria-current="true" lang={idioma}>
              <Rotulo idioma={idioma} />
            </span>
          ) : (
            <a key={idioma} className="acc-idioma" href={destino(idioma)} hrefLang={idioma} lang={idioma}>
              <Rotulo idioma={idioma} />
            </a>
          ),
        )}
      </div>
      <details className="acc-idiomas-menu" ref={menu}>
        <summary className="acc-idioma" lang={actual}>
          <Rotulo idioma={actual} />
          <svg className="acc-idioma-flecha" viewBox="0 0 10 6" aria-hidden="true" focusable="false">
            <path d="M1 1l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </summary>
        <ul className="acc-idiomas-lista">
          {idiomas.map((idioma) => (
            <li key={idioma}>
              {idioma === actual ? (
                <span aria-current="true" lang={idioma}>
                  {metaFor(idioma).native}
                </span>
              ) : (
                <a href={destino(idioma)} hrefLang={idioma} lang={idioma}>
                  {metaFor(idioma).native}
                </a>
              )}
            </li>
          ))}
        </ul>
      </details>
    </nav>
  );
}

/**
 * Los idiomas que se ofrecen en una pantalla de acceso en `actual`: los de
 * untwice.com en su orden y, si la página está en otro, ese delante.
 */
export function idiomasDeAcceso(actual: string): string[] {
  return IDIOMAS_DEL_SITIO_PUBLICO.includes(actual) ? [...IDIOMAS_DEL_SITIO_PUBLICO] : [actual, ...IDIOMAS_DEL_SITIO_PUBLICO];
}

function Rotulo({ idioma }: { idioma: string }) {
  return (
    <>
      <span aria-hidden="true">{idioma.toUpperCase()}</span>
      <span className="sr-only">{metaFor(idioma).native}</span>
    </>
  );
}
