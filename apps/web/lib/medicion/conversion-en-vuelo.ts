/**
 * LA CONVERSIÓN DEL ALTA, MIENTRAS SALE (auditoría del 10-12, ADS-M2).
 *
 * En /signup/success, quien acepta las cookies y pulsa «Continuar» enseguida
 * se iba antes de que gtag.js llegara a enviar la conversión: el evento se
 * quedaba en la cola `dataLayer` de una página que ya no existía, y la marca
 * de sessionStorage, puesta ANTES de enviar, impedía reintentarlo al volver.
 *
 * Ahora:
 *  - ConversionRegistro pasa a gtag un `event_callback`, que gtag llama
 *    cuando la ha enviado; la marca «ya enviada» se pone DENTRO de ese aviso,
 *    no antes (`conversionEnVuelo`);
 *  - mientras no llega, la conversión está «en vuelo», y «Continuar» espera a
 *    ese aviso antes de irse, con un tope (`ESPERA_MAXIMA_MS`) por si gtag.js
 *    no llega nunca (un bloqueador): nadie se queda atascado.
 *
 * Vale para el documento (una variable): una recarga empieza de cero, y como
 * la conversión va con `transaction_id`, Google no la cuenta dos veces.
 */

/** Lo más que «Continuar» espera a que salga la conversión. */
export const ESPERA_MAXIMA_MS = 1500;

let enVuelo: Promise<void> | null = null;
const enviadasEnEsteDocumento = new Set<string>();

/**
 * Apunta que la conversión de `idTransaccion` va a enviarse ahora. Devuelve el
 * `event_callback` para gtag, que la da por enviada (una sola vez, por mucho
 * que gtag lo llame) y entonces llama a `alSalir` (la marca de
 * sessionStorage). `null` si en este documento ya se envió: no se repite.
 */
export function conversionEnVuelo(idTransaccion: string, alSalir: () => void): (() => void) | null {
  if (enviadasEnEsteDocumento.has(idTransaccion)) return null;
  enviadasEnEsteDocumento.add(idTransaccion);
  let soltar!: () => void;
  const esta = new Promise<void>((resolver) => {
    soltar = resolver;
  });
  enVuelo = esta;
  let salida = false;
  return () => {
    if (salida) return;
    salida = true;
    try {
      alSalir();
    } catch {
      /* sin la marca, una vuelta atrás la repite: transaction_id deduplica */
    }
    if (enVuelo === esta) enVuelo = null;
    soltar();
  };
}

/** ¿Hay una conversión enviada a gtag que gtag aún no ha confirmado? */
export function hayConversionEnVuelo(): boolean {
  return enVuelo !== null;
}

/**
 * Se resuelve cuando sale la conversión en vuelo o, como mucho, a los `tope`
 * milisegundos; sin ninguna en vuelo, enseguida. Nunca se rechaza.
 */
export function esperarALaConversion(tope: number = ESPERA_MAXIMA_MS): Promise<void> {
  const esta = enVuelo;
  if (!esta) return Promise.resolve();
  return new Promise<void>((resolver) => {
    const reloj = setTimeout(resolver, tope);
    void esta.then(() => {
      clearTimeout(reloj);
      resolver();
    });
  });
}

/** Lo que se mira de un clic (los del DOM encajan; las pruebas pasan dobles). */
export type ClicSobreElEnlace = {
  defaultPrevented: boolean;
  button: number;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
};

/**
 * ¿Se retiene este clic en «Continuar» hasta que salga la conversión? Solo un
 * clic normal (botón principal, sin teclas: lo que abre en ESTA pestaña), no
 * anulado ya, con «Aceptar» vigente y una conversión en vuelo. Lo demás sigue
 * su curso de siempre: otra pestaña no cierra esta, y sin consentimiento
 * EtiquetaGoogleAds recarga la página.
 */
export function retenerElClic(clic: ClicSobreElEnlace, conConsentimiento: boolean): boolean {
  if (!conConsentimiento || !hayConversionEnVuelo()) return false;
  return !clic.defaultPrevented && clic.button === 0 && !clic.metaKey && !clic.ctrlKey && !clic.shiftKey && !clic.altKey;
}

/** Lo que se usa del `<a>` de «Continuar» (el del DOM encaja; las pruebas pasan dobles). */
export type EnlaceQueEspera = { readonly href: string; contains(otro: Node | null): boolean };

/**
 * Un clic en la página, visto por «Continuar» (ContinuarTrasLaConversion, en
 * la fase de captura de `window`). Solo si cae DENTRO del enlace y
 * retenerElClic lo permite, lo anula y se va a `href` cuando sale la
 * conversión o, como mucho, a los ESPERA_MAXIMA_MS (`irA`: en la página,
 * `location.assign`). Cualquier otro clic de la página sigue su curso.
 * Devuelve si lo retuvo.
 */
export function alClicEnLaPagina(
  enlace: EnlaceQueEspera | null,
  clic: ClicSobreElEnlace & { readonly target: EventTarget | null; preventDefault(): void },
  conConsentimiento: boolean,
  irA: (href: string) => void,
): boolean {
  if (!enlace || !clic.target || !enlace.contains(clic.target as Node)) return false;
  if (!retenerElClic(clic, conConsentimiento)) return false;
  clic.preventDefault();
  const destino = enlace.href;
  void esperarALaConversion().then(() => irA(destino));
  return true;
}

/** Solo para las pruebas: olvida lo enviado en este documento. */
export function olvidarConversiones(): void {
  enVuelo = null;
  enviadasEnEsteDocumento.clear();
}
