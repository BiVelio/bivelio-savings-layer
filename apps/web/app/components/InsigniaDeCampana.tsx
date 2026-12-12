"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

import {
  INSIGNIA_PEERLIST,
  TEMA_PEERLIST,
  insigniaAlcanzable,
  programarFranja,
  tocaInsignia,
  varianteAlMontar,
  type LugarInsignia,
  type Variante,
} from "./franja-lanzamiento";
import { InsigniaProductHunt } from "./ProductHunt";

/** Nada a lo que suscribirse: solo interesa si el render es de hidratación (como en ProductHunt.tsx). */
const sinSuscripcion = () => () => {};
const useHidratando = () => useSyncExternalStore(sinSuscripcion, () => false, () => true);

/**
 * La variante en el cliente, con el mismo motor y las mismas reglas que la de
 * Product Hunt (ProductHunt.tsx): `base` es la de la carga, fija desde el
 * primer render, y `activa` la que toca ahora (un temporizador la cambia al
 * cruzar una frontera con la pestaña abierta).
 */
function useVariante(inicial: Variante): { base: Variante; activa: Variante } {
  const hidratando = useHidratando();
  const [base, setBase] = useState<Variante>(() => varianteAlMontar(inicial, hidratando, Date.now()));
  const [activa, setActiva] = useState<Variante>(base);
  useEffect(() => {
    const motor = programarFranja(inicial, setActiva, {
      ahora: () => Date.now(),
      setTimeout: (fn, ms) => window.setTimeout(fn, ms),
      clearTimeout: (id) => window.clearTimeout(id as number),
    });
    setBase(motor.variante());
    const alVolver = () => {
      if (document.visibilityState === "visible") motor.reevaluar();
    };
    document.addEventListener("visibilitychange", alVolver);
    return () => {
      motor.cancelar();
      document.removeEventListener("visibilitychange", alVolver);
    };
  }, [inicial]);
  return { base, activa };
}

/**
 * LA INSIGNIA OFICIAL DE PEERLIST: desde el 7-12-2026, la de «#1 Project of the
 * Week» (antes, la del lanzamiento del 30-11 con el recuento de votos). La
 * clara en el héroe de la portada y la oscura en el pie (decisión del dueño),
 * desde el 30-11 y SIN FECHA DE FIN: sigue hasta que el dueño diga que se
 * quite (decisión del 6-12-2026; ver `tocaInsignia`).
 *
 * Mismo mecanismo que la de Product Hunt, para que funcione en páginas
 * estáticas: según la ventana de la CARGA, el enlace con la imagen, un hueco
 * vacío y escondido (`data-pl-espera`, sin <img>) que el guion previo de NavBar
 * enseña antes del primer pintado si el reloj ya cruzó, o nada. Si alguna vez
 * deja de tocar con la pestaña abierta, se vuelve invisible SIN soltar su sitio.
 *
 * Cada SVG pesa ~100 KB, así que se pide SIEMPRE en diferido y con prioridad
 * baja: no compite con el LCP y en el pie no se pide hasta que se acerca.
 * `width`/`height` reservan el hueco (sin saltos). Solo como <img>: el
 * CloudFront de Peerlist va únicamente en img-src.
 *
 * Privacidad: la imagen se pide al CloudFront de Peerlist, que recibe la IP de
 * quien visita y, como mucho, el origen como referer. El enlace, con
 * `noreferrer`, no manda ninguno.
 *
 * `alt`: su texto alternativo en el idioma de la página
 * (`landing.thanks.badgeAlt`, auditoría de remates del 12-12-2026: iba en
 * inglés en los doce idiomas). Llega ya escrito del servidor, como `nuevaPestana`.
 */
export function InsigniaPeerlist({ lugar, inicial, nuevaPestana, alt }: { lugar: LugarInsignia; inicial: Variante; nuevaPestana: string; alt: string }) {
  const { base, activa } = useVariante(inicial);
  if (!insigniaAlcanzable(lugar, base, "peerlist")) return null;
  if (!tocaInsignia(lugar, base, "peerlist")) return <span className="pl-insignia" data-pl-espera={lugar} aria-hidden="true" />;
  const oculta = !tocaInsignia(lugar, activa, "peerlist");
  const i = INSIGNIA_PEERLIST;
  return (
    <a
      className="pl-insignia"
      data-pl={lugar}
      data-oculta={oculta || undefined}
      aria-hidden={oculta || undefined}
      href={i.href}
      target="_blank"
      rel="noopener noreferrer"
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- la insignia
          oficial, servida por Peerlist (SVG de su código de inserción):
          next/image no puede ni debe tocarla. */}
      <img
        src={i[TEMA_PEERLIST[lugar]]}
        width={i.width}
        height={i.height}
        alt={alt}
        loading="lazy"
        decoding="async"
        fetchPriority="low"
        referrerPolicy="strict-origin-when-cross-origin"
      />
      <span className="sr-only"> {nuevaPestana}</span>
    </a>
  );
}

/**
 * EL HUECO DE LA INSIGNIA DE CAMPAÑA, en el héroe (bajo los botones) y en el
 * pie (cerrando la columna de marca): la de Product Hunt y la de Peerlist se
 * turnan en el MISMO sitio, como mucho una a la vez (`tocaInsignia`):
 *
 *   · héroe y pie: Product Hunt del 22 al 30-11; Peerlist desde el 30-11, sin
 *     fecha de fin (decisión del dueño del 6-12-2026).
 */
export function InsigniaDeCampana({
  lugar,
  inicial,
  nuevaPestana,
  altPeerlist,
}: {
  lugar: LugarInsignia;
  inicial: Variante;
  nuevaPestana: string;
  altPeerlist: string;
}) {
  return (
    <>
      <InsigniaPeerlist lugar={lugar} inicial={inicial} nuevaPestana={nuevaPestana} alt={altPeerlist} />
      <InsigniaProductHunt lugar={lugar} inicial={inicial} nuevaPestana={nuevaPestana} />
    </>
  );
}
