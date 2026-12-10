"use client";

import { useEffect } from "react";

import { useConsentimiento } from "@/lib/consentimiento/navegador";
import { conversionEnVuelo } from "@/lib/medicion/conversion-en-vuelo";

/**
 * El disparo de la conversión de Google Ads («Registro»), y SOLO aquí: en la
 * página exclusiva de confirmación a la que el callback redirige cuando el
 * verifyOtp de un `signup` ha ido bien. La regla del dueño (02-09): «registro
 * enviado ≠ conversión; cuenta verificada = conversión».
 *
 * Conteo limpio por tres capas:
 *  - `transaction_id` = id del usuario: Google Ads DEDUPLICA conversiones con
 *    el mismo transaction_id, así que una recarga o una revisita de la página
 *    no cuenta dos veces al mismo registrado.
 *  - sessionStorage evita el re-disparo en navegación de vuelta dentro de la
 *    misma pestaña sin gastar red.
 *  - `window.gtag` puede no existir (adblock, CSP de empresa): se comprueba y
 *    la página funciona igual — perder un ping de marketing jamás rompe UX.
 *
 * SOLO CON CONSENTIMIENTO (23-11): sin «Aceptar» en el aviso de cookies no
 * hay gtag ni conversión. Si se acepta en esta misma página, dispara entonces:
 * EtiquetaGoogleAds va antes en el árbol y define `window.gtag` en el mismo
 * pase.
 *
 * LA MARCA, CUANDO DE VERDAD SALE (auditoría del 10-12, ADS-M2): la marca de
 * sessionStorage se pone en el `event_callback` de gtag, que llega cuando
 * gtag.js ha enviado el evento, no antes. Mientras tanto la conversión está
 * «en vuelo» y «Continuar» (ContinuarTrasLaConversion) espera a que salga,
 * con un tope (lib/medicion/conversion-en-vuelo.ts). El envío va aparte
 * (`enviarConversionRegistro`) para poder probarlo con un gtag de mentira
 * (conversion-en-vuelo.test.ts).
 */
export function ConversionRegistro({ idTransaccion }: { idTransaccion: string }) {
  const consentimiento = useConsentimiento();
  useEffect(() => {
    if (consentimiento !== "granted") return;
    const w = window as { gtag?: Gtag };
    if (!w.gtag) return;
    enviarConversionRegistro(idTransaccion, w.gtag, () => sessionStorage);
  }, [idTransaccion, consentimiento]);
  return null;
}

type Gtag = (...args: unknown[]) => void;

/**
 * Envía la conversión de `idTransaccion` a gtag, salvo que esta pestaña ya la
 * enviara (la marca de `almacen`, sessionStorage en la página). La marca se
 * pone SOLO en el `event_callback`, cuando gtag confirma el envío; hasta
 * entonces la conversión queda «en vuelo» (conversionEnVuelo).
 */
export function enviarConversionRegistro(idTransaccion: string, gtag: Gtag, almacen: () => Pick<Storage, "getItem" | "setItem">): void {
  const marca = `bv_conv_registro_${idTransaccion}`;
  try {
    if (almacen().getItem(marca)) return;
  } catch {
    // sessionStorage bloqueado: seguimos — transaction_id ya deduplica.
  }
  // `null`: ya se envió en este documento (el efecto se repitió).
  const alSalir = conversionEnVuelo(idTransaccion, () => almacen().setItem(marca, "1"));
  if (!alSalir) return;
  gtag("event", "conversion", {
    send_to: "AW-18425303387/EoOQCI6C4OwcENui79FE",
    value: 1.0,
    currency: "USD",
    transaction_id: idTransaccion,
    event_callback: alSalir,
  });
}
