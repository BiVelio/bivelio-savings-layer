import { getTranslations } from "next-intl/server";

import { AvisoCookies, type TextosDelAviso } from "./AvisoCookies";
import { ID_DEL_CONTENIDO } from "./SkipLink";

/** Los textos del aviso (`cookieBanner`), del servidor: el aviso no pide mensajes al cliente. */
export function textosDelAviso(tc: (clave: "title" | "body" | "bodyShort" | "accept" | "reject" | "privacy") => string): TextosDelAviso {
  return { titulo: tc("title"), cuerpo: tc("body"), cuerpoCorto: tc("bodyShort"), aceptar: tc("accept"), rechazar: tc("reject"), privacidad: tc("privacy") };
}

/**
 * El aviso de cookies BAJO EL HÉROE (pedido del CEO, 30-11). Cada página de
 * RUTAS_CON_AVISO_BAJO_EL_HEROE lo pinta justo después de su héroe entero y
 * antes de la sección siguiente; en esas rutas el del layout no pinta nada.
 * El porqué y las garantías (en el flujo, sin saltos, foco, Escape), en
 * AvisoCookies.tsx.
 */
export async function AvisoCookiesBajoElHeroe() {
  const tc = await getTranslations("cookieBanner");
  return <AvisoCookies lugar="heroe" textos={textosDelAviso(tc)} idContenido={ID_DEL_CONTENIDO} />;
}
