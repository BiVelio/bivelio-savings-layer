import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import { CUENTA_DE_X } from "@/app/components/sitio";
import { metaFor } from "@/i18n/locale-meta";
import { HOST_APP, HOST_SITIO_PUBLICO, IDIOMAS_DEL_SITIO_PUBLICO } from "@/lib/hosts/reglas";

/**
 * LO QUE SE VE AL COMPARTIR UNA PANTALLA DE ACCESO (auditoría final, 11-12-2026).
 *
 * El acceso, el alta (también con un plan elegido: es la misma página) y la
 * contraseña nueva de app.untwice.com se pegan en Slack, WhatsApp, LinkedIn o
 * un correo. Hasta hoy salían con la descripción por defecto del layout raíz,
 * en inglés en los doce idiomas («UnTwice by BiVelio (formerly BiVelio
 * Savings Layer) — …»), y sin og:title ni og:image: una URL pelada. Ahora:
 *
 *  - el título y una descripción breve en el idioma de la página
 *    (`auth.metaDescription*` en messages/*.json, de tú donde la app ya habla
 *    de tú);
 *  - og:title, og:description, og:url (la página en app.untwice.com), og:locale
 *    y og:site_name «UnTwice», y la tarjeta grande de X;
 *  - la imagen de la portada de untwice.com en su idioma (la og:image que
 *    publica untwice.com/{en,es,ca,fr}/; GET, 11-12-2026: las cuatro dan 200
 *    image/jpeg, 1200×630, 139–145 KB). Los otros ocho idiomas, la inglesa,
 *    como la portada a la que llevan sus enlaces (`IDIOMAS_DEL_SITIO_PUBLICO`).
 *
 * Siguen FUERA DEL ÍNDICE (`noindex, nofollow`): son pantallas de aplicación.
 * Una vista previa no las indexa; el `X-Robots-Tag` de app.untwice.com
 * (next.config.mjs) tampoco cambia.
 */

/** Las pantallas que se comparten: su ruta (sin idioma) → sus claves en `auth`. */
const PANTALLAS = {
  login: { titulo: "signinTitle", descripcion: "metaDescriptionSignin" },
  signup: { titulo: "signupTitle", descripcion: "metaDescriptionSignup" },
  "reset-password": { titulo: "newPasswordTitle", descripcion: "metaDescriptionNewPassword" },
} as const;

export type PantallaDeAcceso = keyof typeof PANTALLAS;

/** Las medidas de la imagen de untwice.com (comprobadas con GET el 11-12-2026). */
export const MEDIDAS_DE_LA_IMAGEN = { width: 1200, height: 630, type: "image/jpeg" } as const;

/**
 * La imagen al compartir de untwice.com en un idioma: la de su portada
 * (`/compartido/og/untwice-1200x630-{es,ca,fr}.jpg`, la inglesa sin sufijo);
 * los idiomas que untwice.com no publica, la inglesa.
 */
export function imagenDeUntwice(idioma: string): string {
  const elegido = IDIOMAS_DEL_SITIO_PUBLICO.includes(idioma) ? idioma : "en";
  return `https://${HOST_SITIO_PUBLICO}/compartido/og/untwice-1200x630${elegido === "en" ? "" : `-${elegido}`}.jpg`;
}

/** Los metadatos de una pantalla de acceso, en su idioma (ver arriba). */
export async function metadatosDeAcceso(locale: string, pantalla: PantallaDeAcceso): Promise<Metadata> {
  const t = await getTranslations({ locale, namespace: "auth" });
  const claves = PANTALLAS[pantalla];
  const title = t(claves.titulo);
  const description = t(claves.descripcion);
  const imagen = imagenDeUntwice(locale);
  // Lo que dibuja la imagen, con las palabras de la escena del acceso («¿Por qué pagar dos veces?»).
  // En francés, espacio fino antes de los dos puntos, como el alt de untwice.com/fr/.
  const alt = `UnTwice by BiVelio${locale === "fr" ? "\u00a0:" : ":"} ${t("escena.linea1")} ${t("escena.linea2")}`;
  return {
    title,
    description,
    // Pantalla de aplicación, no de marketing: fuera del índice.
    robots: { index: false, follow: false },
    openGraph: {
      type: "website",
      siteName: "UnTwice",
      title,
      description,
      url: `https://${HOST_APP}/${locale}/${pantalla}`,
      locale: metaFor(locale).ogLocale,
      images: [{ url: imagen, ...MEDIDAS_DE_LA_IMAGEN, alt }],
    },
    // `site`: la cuenta de X de UnTwice (13-12-2026).
    twitter: { card: "summary_large_image", site: CUENTA_DE_X, title, description, images: [{ url: imagen, alt }] },
  };
}
