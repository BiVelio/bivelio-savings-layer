"use client";

import { useEffect } from "react";

import { adoptarHojaDelFin, programarFinDeOferta } from "@/lib/billing/oferta";

/**
 * EL FIN DE LA OFERTA BLACK FRIDAY EN EL CLIENTE (lib/billing/oferta.ts).
 *
 * El guion en línea (`guionFinDeOferta`) solo corre cuando el HTML se carga
 * entero. Esto cubre lo demás: una navegación con `<Link>` hacia una carga RSC
 * o ISR de antes del fin (React no ejecuta un `<script>` que inserta él) y una
 * pestaña abierta a caballo de la hora. Al montar, adopta la hoja si ya pasó el
 * fin; si no, programa un temporizador hasta el fin, y vuelve a mirar al volver
 * a la pestaña (por si el equipo durmió y el temporizador se retrasó).
 *
 * No toca el texto ni el DOM: solo adopta la misma hoja, así que no rompe la
 * hidratación. Lo monta la barra de navegación, que está en todas las páginas
 * públicas, y no pinta nada.
 */
export function FinDeOferta() {
  useEffect(() => {
    const motor = programarFinDeOferta(() => adoptarHojaDelFin(), {
      ahora: () => Date.now(),
      setTimeout: (fn, ms) => window.setTimeout(fn, ms),
      clearTimeout: (id) => window.clearTimeout(id as number),
    });
    const alVolver = () => {
      if (document.visibilityState === "visible") motor.reevaluar();
    };
    document.addEventListener("visibilitychange", alVolver);
    return () => {
      motor.cancelar();
      document.removeEventListener("visibilitychange", alVolver);
    };
  }, []);
  return null;
}
