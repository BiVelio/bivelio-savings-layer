"use client";

import { useEffect, useState } from "react";
import { useLocale } from "next-intl";

import { metaFor } from "@/i18n/locale-meta";
import { usePathname } from "@/i18n/navigation";

/**
 * EL IDIOMA EN LA CABECERA DE ACCESO: dos píldoras, EN | ES, como en
 * untwice.com. Quien está en otro de los doce idiomas ve también el suyo,
 * marcado como actual, para saber dónde está.
 *
 * Cada píldora es la MISMA pantalla en el otro idioma y conserva la consulta
 * (`?next=…`, el plan elegido, la invitación, el clic del anuncio): cambiar de
 * idioma no puede hacer perder lo que se traía. El primer pintado lleva el
 * enlace sin consulta —el HTML de una página estática no la conoce—, y al
 * montar se le añade la de la barra de direcciones (como EnlaceConDestino).
 *
 * Cada una se lee por su nombre propio («English», «Español»), que contiene
 * lo que se ve (WCAG 2.5.3); el código de dos letras es solo el dibujo.
 *
 * Enlaces normales (navegación completa) a propósito: el cambio de idioma
 * recarga el catálogo de mensajes entero, y así no depende del host (en
 * app.untwice.com el `Link` de la app reescribe algunos destinos).
 */
export function IdiomasDeAcceso({ etiqueta }: { etiqueta: string }) {
  const actual = useLocale();
  const ruta = usePathname();
  const [consulta, setConsulta] = useState("");

  useEffect(() => {
    setConsulta(window.location.search);
  }, []);

  const idiomas = [...(actual === "en" || actual === "es" ? [] : [actual]), "en", "es"];
  const destino = (idioma: string) => `/${idioma}${ruta === "/" ? "" : ruta}${consulta}`;

  return (
    <nav className="acc-idiomas" aria-label={etiqueta}>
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
    </nav>
  );
}

function Rotulo({ idioma }: { idioma: string }) {
  return (
    <>
      <span aria-hidden="true">{idioma.toUpperCase()}</span>
      <span className="sr-only">{metaFor(idioma).native}</span>
    </>
  );
}
