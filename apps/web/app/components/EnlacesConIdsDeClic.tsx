"use client";

import { useEffect, useRef } from "react";

import { usePathname } from "@/i18n/navigation";
import { useConsentimiento } from "@/lib/consentimiento/navegador";
import { alUsarUnEnlace, reponerEnlace, type EnlacesCambiados } from "@/lib/medicion/ids-de-clic";
import { idsDeClicRecordados, recordarIdsDeClic } from "@/lib/medicion/ids-de-clic-navegador";

import { esPaginaPublica } from "./piel";

/** Los gestos con los que un enlace está a punto de usarse (ratón, dedo, teclado, menú, botón central). */
const GESTOS = ["pointerdown", "mousedown", "touchstart", "focusin", "contextmenu", "auxclick", "click"] as const;

/**
 * LOS ENLACES AL ALTA, AL ACCESO Y AL PANEL LLEVAN EL CLIC DEL ANUNCIO
 * (migración a app.untwice.com, fase 0; adenda del plan, punto 1). Una sola
 * vez, en el layout del idioma. No pinta nada.
 *
 * Hace dos cosas (las reglas, en lib/medicion/ids-de-clic.ts):
 *  1. En CADA página recuerda `gclid`, `gbraid` y `wbraid` si la barra los
 *     trae (ids-de-clic-navegador.ts).
 *  2. En las PÁGINAS PÚBLICAS (piel.ts), cuando un enlace hacia /signup,
 *     /login o /dashboard está a punto de usarse, le añade los que recuerde.
 *     Como herramientas/seguimiento.mjs en untwice.com, pero solo esos tres
 *     parámetros y solo hacia esas páginas.
 *
 * SIN IDENTIFICADORES NO HACE NADA: ni toca un enlace ni cambia un clic. Quien
 * no viene de un anuncio navega exactamente como antes.
 *
 * Con identificadores, el clic normal en uno de esos enlaces es una CARGA
 * NUEVA de la dirección completa. Cambiar el atributo `href` no basta: el
 * `<Link>` de Next navega con su prop, no con el atributo, y la query se
 * perdería (y con ella la atribución, el día que esa ruta redirija a otro
 * host). El atributo se cambia igualmente, en el gesto y no al cargar (nada
 * que desajuste la hidratación), para «abrir en otra pestaña», el botón
 * central y «copiar enlace». `preventDefault` basta para que el `<Link>` no
 * navegue por su cuenta, y la propagación sigue: MedicionWeb cuenta el paso al
 * alta como siempre.
 *
 * CON «RECHAZAR», LOS ENLACES VUELVEN A SER LOS SUYOS (revisión del 10-12).
 * Mientras no hay elección, el foco o el dedo ya pueden haber cambiado un
 * enlace (quien recorre la cabecera con el teclado antes de llegar al aviso).
 * Al rechazar se les repone el `href` que tenían, y un enlace cambiado que se
 * use sin identificadores se repone en ese momento y navega como siempre.
 *
 * Nada de esto puede tirar la página: todo va en try/catch.
 */
export function EnlacesConIdsDeClic() {
  const pathname = usePathname();
  const consentimiento = useConsentimiento();
  const publica = useRef(false);
  publica.current = esPaginaPublica(pathname);
  // Los enlaces a los que ya se les cambió el `href`, con el que tenían; y los mismos, para poder recorrerlos.
  const cambiados = useRef<EnlacesCambiados>(new WeakMap());
  const porReponer = useRef(new Set<HTMLAnchorElement>());

  useEffect(() => {
    recordarIdsDeClic(location.search);
  }, [pathname, consentimiento]);

  useEffect(() => {
    if (consentimiento !== "denied") return;
    try {
      for (const enlace of porReponer.current) reponerEnlace(enlace, cambiados.current);
      porReponer.current.clear();
    } catch {
      /* el clic sobre cada enlace lo repone igualmente */
    }
  }, [consentimiento]);

  useEffect(() => {
    const alUsar = (e: Event) => {
      try {
        if (!publica.current) return;
        const enlace = e.target instanceof Element ? e.target.closest("a[href]") : null;
        if (!(enlace instanceof HTMLAnchorElement)) return;
        alUsarUnEnlace(e as MouseEvent, enlace, {
          href: location.href,
          ids: idsDeClicRecordados(),
          cambiados: cambiados.current,
          ir: (href) => location.assign(href),
        });
        const lista = porReponer.current;
        if (cambiados.current.has(enlace)) {
          // Los que ya no están en el documento no hace falta recordarlos.
          for (const otro of lista) if (!otro.isConnected) lista.delete(otro);
          lista.add(enlace);
        } else lista.delete(enlace);
      } catch {
        /* ante la duda, el enlace sigue su curso */
      }
    };
    // Solo el clic puede anularse; los demás gestos no frenan el desplazamiento.
    for (const gesto of GESTOS) document.addEventListener(gesto, alUsar, { capture: true, passive: gesto !== "click" });
    return () => {
      for (const gesto of GESTOS) document.removeEventListener(gesto, alUsar, { capture: true });
    };
  }, []);

  return null;
}
