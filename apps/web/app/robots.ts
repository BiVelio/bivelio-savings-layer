import type { MetadataRoute } from "next";

import { SITE_URL } from "@/i18n/site";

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
          // su URL responde con un 301 hacia la landing buena. Un `Disallow` impediría
          // rastrearla, así que Googlebot nunca vería la redirección y la URL vieja
          // podría quedarse en el índice sin contenido. Un 301 ya es la instrucción
          // más fuerte que existe para retirarla.
        ],
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
