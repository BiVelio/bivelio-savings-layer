"use client";

import { useEffect, useRef, type ReactNode } from "react";

import { eleccionActual } from "@/lib/consentimiento/navegador";
import { alClicEnLaPagina } from "@/lib/medicion/conversion-en-vuelo";

/**
 * «CONTINUAR» EN LA CONFIRMACIÓN DEL ALTA, SIN PERDER LA CONVERSIÓN
 * (auditoría del 10-12, ADS-M2).
 *
 * Es el mismo `<a>` de siempre (mismo HTML, navegación dura: `href` ya trae
 * su prefijo de idioma). Lo único nuevo: si se pulsa con la conversión de
 * Google Ads aún EN VUELO —quien acaba de pulsar «Aceptar» y sigue sin
 * esperar—, el clic se retiene hasta que gtag confirma el envío
 * (`event_callback`) o, como mucho, ESPERA_MAXIMA_MS (1,5 s), y entonces se va
 * con una carga nueva, como habría hecho EtiquetaGoogleAds. Sin conversión en
 * vuelo no hace nada: el clic sigue su curso de siempre. Lo decide
 * `alClicEnLaPagina` (lib/medicion/conversion-en-vuelo.ts, con sus pruebas):
 * solo los clics DENTRO de este enlace; los del resto de la página, nunca.
 *
 * Escucha en la fase de captura de `window`, antes que EtiquetaGoogleAds
 * (captura de `document`), que navegaría en el acto: ese ve el clic ya
 * anulado y no hace nada. La propagación sigue: MedicionWeb lo cuenta igual.
 * Nada de esto puede romper el botón: ante cualquier fallo, el enlace sigue.
 */
export function ContinuarTrasLaConversion({ href, className, children }: { href: string; className?: string; children: ReactNode }) {
  const enlace = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    const alClic = (e: MouseEvent) => {
      try {
        alClicEnLaPagina(enlace.current, e, eleccionActual() === "granted", (destino) => location.assign(destino));
      } catch {
        /* ante la duda, el enlace sigue su curso */
      }
    };
    window.addEventListener("click", alClic, true);
    return () => window.removeEventListener("click", alClic, true);
  }, []);
  return (
    <a ref={enlace} className={className} href={href}>
      {children}
    </a>
  );
}
