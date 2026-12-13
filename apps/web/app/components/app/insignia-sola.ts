import { claveDeLaVentana } from "@/lib/startups/insignia";

import { PENDIENTE_DEL_TOUR, tourVisto } from "./tour-pasos";

/**
 * ¿SE ABRE SOLA LA VENTANA DE LA INSIGNIA DE UNTWICE FOR STARTUPS? (13-12-2026)
 *
 * Una vez por organización, y solo si no estorba. Devuelve la clave de
 * localStorage que hay que marcar al abrirla, o `null` si esta vez no se abre:
 *
 *   · la empresa ha cancelado la renovación, o no hay resumen de la
 *     organización (`abrirSola` / `ambito`);
 *   · no hay almacenamiento, o leerlo lanza: sin poder recordar que ya se
 *     abrió, se abriría en cada carga (como la guía: mejor no insistir);
 *   · ya se abrió en esta organización (la marca existe);
 *   · en el Resumen, la guía del panel manda: si aún no se ha visto (arranca
 *     sola) o está pedida desde otra ruta, esta vez no.
 *
 * Que no haya otra capa encima en el momento de abrirla (la guía ya abierta,
 * otro diálogo) se mira justo antes, al vencer la espera
 * (`programarAperturaSola`).
 */
export function claveSiSeAbreSola(a: {
  abrirSola: boolean;
  ambito: string | null;
  local: Pick<Storage, "getItem"> | undefined;
  sesion: Pick<Storage, "getItem"> | undefined;
  pathname: string;
  claveDeLaGuia: string;
}): string | null {
  if (!a.abrirSola || !a.ambito || !a.local) return null;
  const clave = claveDeLaVentana(a.ambito);
  try {
    if (a.local.getItem(clave) !== null) return null;
  } catch {
    return null;
  }
  if (a.pathname === "/dashboard") {
    let pedida = false;
    try {
      pedida = a.sesion?.getItem(PENDIENTE_DEL_TOUR) === "1";
    } catch {
      pedida = false;
    }
    if (pedida || !tourVisto(a.local, a.claveDeLaGuia)) return null;
  }
  return clave;
}

/** Lo que se espera tras pintar antes de abrirla sola: que la página asiente y la guía, si toca, se adelante. */
export const ESPERA_PARA_ABRIRSE_MS = 900;

/**
 * Lo que tapa la página: la guía del panel (su raíz es `.bvt`, TourGuide.tsx)
 * o cualquier diálogo ya abierto. Con algo de esto encima, no se abre sola.
 */
export const CAPAS_ENCIMA = ".bvt, dialog[open]";

/** Lo que la apertura sola necesita del navegador, por fuera para poder probarla sin él. */
export interface PasosDeLaAperturaSola {
  /** Si hay otra capa encima en ese momento (`CAPAS_ENCIMA`). */
  hayOtraCapa: () => boolean;
  /** Donde queda la marca de «ya se abrió sola» (localStorage). */
  local: Pick<Storage, "setItem">;
  /** Pone el foco en el distintivo: el diálogo lo recuerda y se lo devuelve al cerrarse. */
  enfocar: () => void;
  /** Abre la ventana. */
  abrir: () => void;
  /** La hora de la marca (por defecto, la de ahora). */
  ahora?: () => Date;
}

/**
 * ABRIRLA SOLA, cuando `claveSiSeAbreSola` ha dado su clave. Pasada la espera
 * (`ESPERA_PARA_ABRIRSE_MS`), y por este orden:
 *
 *   1. si hay otra capa encima (la guía, otro diálogo), esta vez no;
 *   2. MARCA la organización ANTES de abrir: una recarga con la ventana
 *      abierta no la vuelve a abrir; si la marca no se puede escribir, no se
 *      abre (sin poder recordarlo se abriría en cada carga);
 *   3. pone el foco en el distintivo, para que el diálogo se lo devuelva al
 *      cerrarse, como si se hubiera abierto desde él;
 *   4. la abre.
 *
 * Devuelve con qué cancelarla (al desmontar o al cambiar de ruta antes de
 * que venza la espera).
 */
export function programarAperturaSola(clave: string, pasos: PasosDeLaAperturaSola): () => void {
  const espera = setTimeout(() => {
    if (pasos.hayOtraCapa()) return;
    try {
      pasos.local.setItem(clave, (pasos.ahora?.() ?? new Date()).toISOString());
    } catch {
      return;
    }
    pasos.enfocar();
    pasos.abrir();
  }, ESPERA_PARA_ABRIRSE_MS);
  return () => clearTimeout(espera);
}
