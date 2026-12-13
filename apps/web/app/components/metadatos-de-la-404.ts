import type { Metadata, Viewport } from "next";
import { hasLocale } from "next-intl";
import { getTranslations } from "next-intl/server";

import { MEDIDAS_DE_LA_IMAGEN, imagenDeUntwice } from "@/app/components/acceso/metadatos";
import { COLOR_DE_LA_BARRA } from "@/app/components/acceso/tema";
import { CUENTA_DE_X } from "@/app/components/sitio";
import { metaFor } from "@/i18n/locale-meta";
import { routing } from "@/i18n/routing";

/**
 * LA PESTAÑA Y LA VISTA PREVIA DE LA 404, EN SU IDIOMA (auditoría final,
 * 12-12-2026).
 *
 * En una carga directa Next sirve la 404 con su «cascarón de error» y la pinta
 * en el navegador (TemaDeLa404.tsx). El <head> de ese cascarón lo saca de la
 * 404 (`[locale]/not-found.tsx`): el título salía bien, «Seite nicht gefunden
 * · UnTwice», y la descripción del layout raíz, en inglés y con el nombre
 * viejo. Y al pintarse en el navegador mandaba el <head> de la ruta que se
 * pidió (`[locale]/[...rest]/page.tsx`), sin metadatos propios: la pestaña
 * pasaba a «UnTwice by BiVelio». Ahora las dos dicen lo mismo, esto:
 *
 *  - el título de siempre (`notFound.metaTitle`, «Página no encontrada ·
 *    UnTwice») y como descripción la frase de la página (`notFound.body`),
 *    los dos en el idioma de la URL;
 *  - og:title, og:description, og:locale, og:site_name «UnTwice», la imagen
 *    de la portada de untwice.com en su idioma y la tarjeta grande de X, como
 *    las pantallas de acceso (acceso/metadatos.ts). Sin og:url: la 404 no sabe
 *    su ruta sin leer cabeceras, y leerlas hacía dinámicas todas las páginas
 *    (ver not-found.tsx).
 *
 * El `noindex` lo pone Next en toda 404.
 */
export async function metadatosDeLa404(pedido: string): Promise<Metadata> {
  // Un idioma que no es de la web (la URL lo trae tal cual): el de respaldo.
  const locale = hasLocale(routing.locales, pedido) ? pedido : routing.defaultLocale;
  const t = await getTranslations({ locale, namespace: "notFound" });
  const ta = await getTranslations({ locale, namespace: "auth" });
  const title = t("metaTitle");
  const description = t("body");
  const imagen = imagenDeUntwice(locale);
  // Lo que dibuja la imagen, con las mismas palabras que el alt de las pantallas de acceso.
  const alt = `UnTwice by BiVelio${locale === "fr" ? " :" : ":"} ${ta("escena.linea1")} ${ta("escena.linea2")}`;
  return {
    title,
    description,
    openGraph: {
      type: "website",
      siteName: "UnTwice",
      title,
      description,
      locale: metaFor(locale).ogLocale,
      images: [{ url: imagen, ...MEDIDAS_DE_LA_IMAGEN, alt }],
    },
    twitter: { card: "summary_large_image", site: CUENTA_DE_X, title, description, images: [{ url: imagen, alt }] },
  };
}

/**
 * EL PRIMER FOTOGRAMA DEL CASCARÓN DE ERROR, DEL COLOR DEL SISTEMA. Ese
 * cascarón llega con el <body> vacío y sin hojas de estilo, y el navegador lo
 * pinta en blanco hasta que la página se pinta en él: un destello en una
 * pantalla en modo oscuro, donde la 404 abre de noche si no se eligió otra
 * cosa. Con `color-scheme: light dark` ese fotograma vacío sigue al sistema, y
 * la barra del navegador, también. Solo en el cascarón: la 404 ya pintada lo
 * fija su hoja (globals.css: `:root` claro, y oscuro con la 404 de noche).
 */
export const VISTA_DEL_CASCARON_DE_LA_404: Viewport = {
  colorScheme: "light dark",
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: COLOR_DE_LA_BARRA.noche },
    { media: "(prefers-color-scheme: light)", color: COLOR_DE_LA_BARRA.dia },
  ],
};
