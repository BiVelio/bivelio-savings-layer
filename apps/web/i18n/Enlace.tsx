"use client";

import { useLocale } from "next-intl";
import type { ComponentProps } from "react";

import { HOST_APP, enlaceEnElHostDeCuentas } from "@/lib/hosts/reglas";
import { useHost } from "@/lib/hosts/useHost";

import { Link as EnlaceDeNextIntl, getPathname } from "./base";

type Props = ComponentProps<typeof EnlaceDeNextIntl>;

/**
 * EL `Link` DE LA APP. En savings.bivelio.com (y en cualquier host que no sea
 * app.untwice.com) es el de next-intl, con las mismas props: no cambia nada.
 *
 * En app.untwice.com solo viven las cuentas (lib/hosts/reglas.ts), y dos
 * clases de enlace no pueden comportarse como en savings:
 *
 *  - los que van a la portada (logo, «Volver al inicio», «Producto»…): allí no
 *    hay portada, así que son un `<a>` al sitio público, untwice.com;
 *  - los que van a una página pública: la misma ruta, pero como `<a>` normal.
 *    El `Link` de Next la pediría con `fetch` (al precargar y al pulsar), la
 *    respuesta es un 307 a otro origen y la CSP bloquea ese `fetch`.
 *
 * El host solo se sabe en el navegador (las páginas son estáticas): el
 * servidor pinta el enlace de siempre y, al hidratar, `useHost` lo corrige
 * antes del primer pintado y antes de que Next precargue nada. El `href` de
 * los enlaces a páginas públicas no cambia: es el mismo que pinta el servidor.
 */
export function Link(props: Props) {
  const host = useHost();
  const idiomaActivo = useLocale();
  if (host !== HOST_APP) return <EnlaceDeNextIntl {...props} />;

  const { href, locale } = props;
  const idioma = typeof locale === "string" ? locale : idiomaActivo;
  const ruta = typeof href === "string" ? href : (href.pathname ?? "");
  const trato = enlaceEnElHostDeCuentas(ruta, idioma);
  if (trato.tipo === "igual") return <EnlaceDeNextIntl {...props} />;
  // Un `href` en forma de objeto hacia una página pública (hoy no hay ninguno):
  // al menos, sin precarga.
  if (trato.tipo === "sin-next" && typeof href !== "string") return <EnlaceDeNextIntl {...props} prefetch={false} />;

  // Fuera lo que solo entiende el `Link` de Next; lo demás (clase, aria-*,
  // onClick, hijos…) pasa tal cual al `<a>`.
  const {
    href: _href,
    locale: _locale,
    prefetch: _prefetch,
    replace: _replace,
    scroll: _scroll,
    shallow: _shallow,
    passHref: _passHref,
    legacyBehavior: _legacyBehavior,
    onNavigate: _onNavigate,
    as: _as,
    ...resto
  } = props;
  return <a {...resto} href={trato.tipo === "fuera" ? trato.href : getPathname({ href: ruta, locale: idioma })} />;
}
