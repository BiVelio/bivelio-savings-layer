"use client";

import { useEffect, useId, useRef, useState } from "react";
import { usePathname } from "next/navigation";

import { Link } from "@/i18n/navigation";
import type { Eleccion } from "@/lib/consentimiento/consentimiento";
import { useHost } from "@/lib/consentimiento/host";
import { avisoEnElAcceso, lugarDelAviso, type LugarDelAviso } from "@/lib/consentimiento/lugar-del-aviso";
import { EVENTO_ABRIR_AVISO, guardarEleccion, useConsentimiento } from "@/lib/consentimiento/navegador";
import { rutaParaVercel } from "@/lib/medicion/eventos";
import { RUTAS_CON_GOOGLE_ADS } from "@/lib/medicion/google-ads";

/** `cuerpoCorto`: la primera capa en pantallas estrechas (< 640 px); dice lo mismo, más corto. */
export type TextosDelAviso = { titulo: string; cuerpo: string; cuerpoCorto: string; aceptar: string; rechazar: string; privacidad: string };

/**
 * EL AVISO DE COOKIES DE PUBLICIDAD (decisión del dueño, 23-11; lugar, del
 * CEO, 30-11).
 *
 * UNA FRANJA EN EL FLUJO, no un elemento fijo: nunca tapa nada (ni el botón
 * principal del héroe en un móvil con las barras del navegador, ni un control
 * con el foco: WCAG 2.4.11). Empuja lo que sigue mientras se ve y desaparece
 * al elegir. Sin velo ni bloqueo: la página se puede usar sin elegir, y
 * mientras no se elige Google Ads no se carga (lib/consentimiento).
 * «Aceptar» y «Rechazar» son el mismo botón con distinto texto. No hay
 * casillas.
 *
 * DÓNDE SALE: solo en las páginas donde Google Ads puede correr
 * (RUTAS_CON_GOOGLE_ADS). En el alta, el acceso, el panel… no hay nada que
 * consentir, y no debe empujar su formulario. Al reabrirlo con «Ajustes de
 * cookies» sale donde se pida. La excepción: en app.untwice.com sale también
 * en el acceso y el alta, solo para elegir (avisoEnElAcceso, 10-12); el host
 * se sabe al hidratar, así que el HTML del servidor no cambia.
 *
 * BAJO EL HÉROE, NO BAJO LA CABECERA (pedido del CEO, 30-11: «coloca los
 * cookies debajo de la zona hero y no en el nav bar»). Del 23-11 al 30-11 iba
 * justo bajo la cabecera, encima del héroe, y era lo primero que se leía.
 * Ahora la primera pantalla es la cabecera y el héroe enteros, sin nada que
 * los empuje, y el aviso sale donde el héroe termina, antes de la sección
 * siguiente: en la portada (los 12 idiomas), «Cómo funciona», precios,
 * resultados, el paper, privacidad, la guía de migración, las guías y cada
 * guía. Lo pinta cada página tras su héroe (`lugar="heroe"`,
 * AvisoCookiesBajoElHeroe). Donde no hay héroe —la confirmación del alta— o no
 * hay Google Ads, lo pinta el layout bajo la cabecera, como antes
 * (`lugar="cabecera"`). En cada ruta manda uno solo, el de su lugar
 * (lib/consentimiento/lugar-del-aviso.ts); el otro no pinta nada ni escucha
 * «Ajustes de cookies».
 *
 * SIN SALTOS: en las páginas estáticas el aviso va en el HTML (estado
 * `pendiente`); si ya hay una elección, el guion previo del <head>
 * (guionPrevioDelAviso) lo esconde antes del primer pintado, y al hidratar el
 * componente lo quita.
 *
 * Foco: en la primera visita no se roba (no es un diálogo); su sitio en el
 * HTML es el que se ve, así que el tabulador lo alcanza tras el héroe (o tras
 * la cabecera, donde va bajo ella). Al reabrirlo, el foco va al aviso y la
 * página se desplaza hasta él (si se pidió desde el pie, sube); al elegir
 * vuelve al botón que lo abrió. Si se eligió en la primera visita, el foco
 * sigue donde estaba el aviso: bajo el héroe, en lo que viene tras él; bajo la
 * cabecera, en el destino de «Saltar al contenido» (`idContenido`, el
 * ID_DEL_CONTENIDO que pasa el layout). Escape cierra el aviso reabierto sin
 * cambiar nada.
 */
export function AvisoCookies({ textos, idContenido, lugar }: { textos: TextosDelAviso; idContenido: string; lugar: LugarDelAviso }) {
  const estado = useConsentimiento();
  const pathname = usePathname();
  const host = useHost();
  const [reabierto, setReabierto] = useState(false);
  const seccion = useRef<HTMLDivElement>(null);
  const disparador = useRef<HTMLElement | null>(null);
  const idTitulo = useId();

  const ruta = rutaParaVercel(pathname ?? "/").route;
  const manda = lugarDelAviso(ruta) === lugar;

  useEffect(() => {
    if (!manda) return;
    const abrir = () => {
      disparador.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setReabierto(true);
    };
    window.addEventListener(EVENTO_ABRIR_AVISO, abrir);
    return () => window.removeEventListener(EVENTO_ABRIR_AVISO, abrir);
  }, [manda]);

  const aqui = (RUTAS_CON_GOOGLE_ADS as readonly string[]).includes(ruta) || avisoEnElAcceso(ruta, host);
  const visible = manda && (reabierto || (aqui && (estado === "sin-eleccion" || estado === "pendiente")));

  useEffect(() => {
    if (!visible || !reabierto) return;
    // Sin el desplazamiento del foco, que cada navegador alinea a su manera:
    // lo justo para verlo entero, bajo la cabecera pegajosa (scroll-padding-top).
    seccion.current?.focus({ preventScroll: true });
    seccion.current?.scrollIntoView({ block: "nearest" });
  }, [visible, reabierto]);

  if (!visible) return null;

  const cerrar = (dentro: boolean) => {
    // Lo que viene tras el aviso, leído antes de que desaparezca.
    const siguiente = seccion.current?.nextElementSibling ?? null;
    setReabierto(false);
    const volver = disparador.current;
    disparador.current = null;
    if (volver && volver.isConnected) volver.focus();
    else if (dentro) {
      if (lugar === "heroe" && siguiente instanceof HTMLElement) enfocarSinSaltar(siguiente);
      else document.getElementById(idContenido)?.focus();
    }
  };

  const elegir = (eleccion: Eleccion) => {
    const dentro = !!seccion.current?.contains(document.activeElement);
    // Si gtag estaba cargado y se rechaza, EtiquetaGoogleAds recarga la página.
    guardarEleccion(eleccion);
    cerrar(dentro);
  };

  return (
    <div
      ref={seccion}
      role="region"
      className="aviso-cookies"
      data-lugar={lugar}
      aria-labelledby={idTitulo}
      tabIndex={-1}
      data-reabierto={reabierto ? "" : undefined}
      onKeyDown={(e) => {
        if (e.key === "Escape" && reabierto && estado !== "sin-eleccion") cerrar(true);
      }}
    >
      <div className="aviso-cookies-in">
        <p className="aviso-cookies-c">
          <strong className="aviso-cookies-t" id={idTitulo}>
            {textos.titulo}.
          </strong>{" "}
          <span className="aviso-cookies-largo">{textos.cuerpo}</span>
          <span className="aviso-cookies-corto">{textos.cuerpoCorto}</span>{" "}
          <Link href="/privacy#website">{textos.privacidad}</Link>
        </p>
        <div className="aviso-cookies-acciones">
          <button type="button" className="btn ghost" onClick={() => elegir("denied")}>
            {textos.rechazar}
          </button>
          <button type="button" className="btn ghost" onClick={() => elegir("granted")}>
            {textos.aceptar}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Lleva el foco a `el` —la sección que sigue al aviso bajo el héroe— sin
 * desplazar la página: al cerrarse el aviso, esa sección sube a donde estaba.
 * Si no se puede enfocar, se le da `tabindex="-1"` mientras tenga el foco
 * (como el destino de «Saltar al contenido»), sin anillo
 * (`[data-tras-aviso-cookies]` en globals.css); el siguiente Tab sigue por
 * ella.
 */
function enfocarSinSaltar(el: HTMLElement) {
  if (!el.hasAttribute("tabindex")) {
    el.setAttribute("tabindex", "-1");
    el.setAttribute("data-tras-aviso-cookies", "");
    el.addEventListener(
      "blur",
      () => {
        el.removeAttribute("tabindex");
        el.removeAttribute("data-tras-aviso-cookies");
      },
      { once: true },
    );
  }
  el.focus({ preventScroll: true });
}
