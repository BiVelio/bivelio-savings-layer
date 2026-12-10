import { eleccionActual } from "@/lib/consentimiento/navegador";

import { idsDeClicComoQuery, idsDeClicDeTexto, sufijoDeIdsDeClic, unirIdsDeClic, type IdsDeClic } from "./ids-de-clic";

/**
 * LOS IDENTIFICADORES DE CLIC, EN EL NAVEGADOR: recordarlos mientras dura la
 * visita y dárselos al alta. Las reglas y el camino, en ids-de-clic.ts. Solo lo
 * importan componentes de cliente.
 *
 * DÓNDE SE RECUERDAN. La web navega sin recargar, y un `<Link>` no arrastra la
 * query: quien entra por `/pricing?gclid=…` y pasa por otra página antes de
 * pulsar «Crear cuenta» ya no lo lleva en la barra. Por eso se guardan:
 *  - siempre, en la MEMORIA DEL DOCUMENTO (una variable: no escribe nada en el
 *    dispositivo y se va con la página);
 *  - y, SOLO CON «ACEPTAR» en el aviso de cookies, en sessionStorage, que
 *    sobrevive a una recarga y dura lo que la pestaña. Sin consentimiento de
 *    publicidad no se escribe nada en el dispositivo (la misma regla que gtag:
 *    lib/consentimiento), y si se rechaza o se retira, se borra.
 * Nada de esto lanza: sin almacenamiento, vale la memoria.
 *
 * CON «RECHAZAR», NADA (revisión del 10-12). Quien ha rechazado la publicidad
 * no verá cargarse gtag en /signup/success, así que el identificador no
 * serviría para nada: ni se recuerda, ni se añade a los enlaces, ni entra en
 * el enlace del correo, aunque esté en la barra. Quien aún NO HA ELEGIDO sí lo
 * lleva: puede aceptar más adelante, hasta en la propia /signup/success.
 */
export const CLAVE_DE_IDS_DE_CLIC = "bv_gads_clic";

let enMemoria: IdsDeClic = {};

function conConsentimiento(): boolean {
  try {
    return eleccionActual() === "granted";
  } catch {
    return false;
  }
}

function rechazado(): boolean {
  try {
    return eleccionActual() === "denied";
  } catch {
    return false;
  }
}

function leerPestana(): IdsDeClic {
  try {
    return idsDeClicDeTexto(sessionStorage.getItem(CLAVE_DE_IDS_DE_CLIC));
  } catch {
    return {};
  }
}

/** Los que se recuerdan en esta visita: los de la memoria y, con consentimiento, los de la pestaña. Con «Rechazar», ninguno. */
export function idsDeClicRecordados(): IdsDeClic {
  if (rechazado()) return {};
  return conConsentimiento() ? unirIdsDeClic(enMemoria, leerPestana()) : enMemoria;
}

/**
 * Recuerda los identificadores de la barra de direcciones (los nuevos mandan
 * sobre los recordados: el último anuncio pulsado es el que cuenta). Se llama
 * en cada página y cada vez que cambia el consentimiento.
 */
export function recordarIdsDeClic(search: string): void {
  try {
    if (rechazado()) {
      enMemoria = {};
      sessionStorage.removeItem(CLAVE_DE_IDS_DE_CLIC);
      return;
    }
    const consentido = conConsentimiento();
    enMemoria = unirIdsDeClic(idsDeClicDeTexto(search), consentido ? unirIdsDeClic(enMemoria, leerPestana()) : enMemoria);
    const texto = idsDeClicComoQuery(enMemoria);
    if (consentido && texto) sessionStorage.setItem(CLAVE_DE_IDS_DE_CLIC, texto);
    else if (!consentido) sessionStorage.removeItem(CLAVE_DE_IDS_DE_CLIC);
  } catch {
    /* sin sessionStorage, vale la memoria del documento */
  }
}

/**
 * Lo que el alta pega a su `emailRedirectTo`: `&gclid=…` con los de la barra
 * y, si faltan, los recordados; vacío si no hay ninguno o si se ha rechazado
 * la publicidad. Nunca lanza.
 */
export function sufijoDeIdsDeClicDelAlta(): string {
  try {
    if (rechazado()) return "";
    return sufijoDeIdsDeClic(unirIdsDeClic(idsDeClicDeTexto(location.search), idsDeClicRecordados()));
  } catch {
    return "";
  }
}

/** Solo para las pruebas: olvida la memoria del documento. */
export function olvidarIdsDeClic(): void {
  enMemoria = {};
}
