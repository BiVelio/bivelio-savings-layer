import type { MetadataRoute } from "next";

import { SITE_URL } from "@/i18n/site";
import { HOST_SITIO_PUBLICO } from "@/lib/hosts/reglas";

import sitemap from "./sitemap";

/**
 * `/robots.txt`. Antes no existía y devolvía 404, que para un rastreador
 * significa "recorre lo que quieras": exactamente lo contrario de lo que
 * necesitamos, porque bajo este mismo dominio conviven la landing (que sí debe
 * indexarse) y la aplicación (que no).
 *
 * El `noindex` por página es el candado de verdad — `Disallow` solo pide que
 * no se rastree, no impide que una URL enlazada acabe apareciendo. Y los dos NO
 * se suman: si `robots.txt` bloquea una página, el buscador no la descarga y no
 * llega a ver su `noindex` (Google lo dice así). Por eso el acceso, el alta y
 * el cambio de contraseña (`/<idioma>/login`, `/signup`, `/reset-password`) NO
 * van aquí (auditoría SEO, 2026-11-30): llevan `noindex, nofollow` y se enlazan
 * desde todas las páginas públicas («Sign in», el alta desde /pricing).
 * Bloqueadas, podían salir como «Indexada, aunque bloqueada por robots.txt»,
 * sin descripción; rastreables, el `noindex` las saca del índice.
 *
 * FASE 4 (desde el 11-12-2026 las páginas públicas se mudan a untwice.com
 * con 308, todas: ninguna espera ya a su gemela; lib/hosts/reglas.ts):
 *  - `Allow: /` se queda, y ninguna página pública se bloquea: el buscador
 *    tiene que poder pedir cada URL vieja para ver su 308 y pasar su posición
 *    a la nueva. Bloqueada, la URL vieja se quedaría en el índice sin más.
 *  - `Sitemap:` anuncia el de untwice.com, que es donde viven ahora las
 *    páginas. Google admite un sitemap en otro host («The URL doesn't have to
 *    be on the same host as the robots.txt file», su documentación de
 *    robots.txt), y ese sitemap solo lista URL de untwice.com, que es su
 *    propio host: no necesita ningún permiso de savings. Sirve a quien aún
 *    llega aquí (Bing, asistentes, rastreadores que solo conocen savings)
 *    para encontrar el sitio nuevo. El de savings se anuncia solo mientras
 *    liste algo, y desde el 11-12-2026 no lista nada: ese día UnTwice #17
 *    llevó a untwice.com las guías y el paper, que eran lo último que
 *    esperaba a su gemela, y su sitemap los lista (GET). Así que hoy se
 *    anuncia SOLO el de untwice.com; si algo volviera a esperar a su gemela
 *    (`ESPERAN_A_SU_GEMELA`), el de savings volvería a anunciarse solo, sin
 *    tocar este fichero.
 *  - Sin `Host:`: declaraba savings.bivelio.com como el sitio principal, lo
 *    contrario de la mudanza (Google no lo lee: no está entre los campos de
 *    su documentación de robots.txt).
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: [
          "/api/", // route handlers: nada que indexar
          "/auth/", // callback, refresh y signout — llevan tokens en la query
          "/licenses/", // endpoint público de revocaciones, es JSON firmado
          "/*/dashboard", // la aplicación, en cualquier idioma (sin sesión, 307 a /auth/refresh)
          // OJO: `/landing.html` NO va aquí, y es deliberado. Esa página se borró y
          // su URL lleva, con una redirección permanente, a la landing buena (en
          // savings, desde el 11-12-2026, un 308 de un día a untwice.com:
          // `DIRECCIONES_VIEJAS`, lib/hosts/reglas.ts). Un `Disallow` impediría
          // rastrearla, así que Googlebot nunca vería la redirección y la URL vieja
          // podría quedarse en el índice sin contenido. Una redirección permanente
          // ya es la instrucción más fuerte que existe para retirarla.
        ],
      },
    ],
    sitemap: [...(sitemap().length > 0 ? [`${SITE_URL}/sitemap.xml`] : []), `https://${HOST_SITIO_PUBLICO}/sitemap.xml`],
  };
}
