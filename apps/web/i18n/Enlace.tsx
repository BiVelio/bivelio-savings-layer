"use client";

import { useLocale, useTranslations } from "next-intl";
import type { ComponentProps } from "react";

import { tratoDelEnlace } from "@/lib/hosts/reglas";
import { useHost } from "@/lib/hosts/useHost";

import { Link as EnlaceDeNextIntl, getPathname } from "./base";

type Props = ComponentProps<typeof EnlaceDeNextIntl>;
type Href = Props["href"];

/**
 * El `href` de un `<a>` normal: la ruta con su idioma, su consulta y su ancla,
 * como la pintaría el `Link` de next-intl. `null` si el objeto apunta a otro
 * sitio (`host`, `protocol`…): eso no es una ruta de la app.
 */
function hrefPlano(href: Href, idioma: string): string | null {
  if (typeof href === "string") return getPathname({ href, locale: idioma });
  if (href.host || href.hostname || href.protocol) return null;
  return getPathname({ href: href.pathname ?? "/", locale: idioma }) + colaDelObjeto(href);
}

/** La `?consulta` y el `#ancla` de un `href` objeto, como los pinta el `Link`. */
function colaDelObjeto(href: Exclude<Href, string>): string {
  let cola = "";
  const { query, search, hash } = href;
  if (typeof search === "string" && search) {
    cola += search.startsWith("?") ? search : `?${search}`;
  } else if (typeof query === "string") {
    if (query) cola += `?${query}`;
  } else if (query) {
    const consulta = new URLSearchParams();
    for (const [clave, valor] of Object.entries(query)) {
      if (Array.isArray(valor)) valor.forEach((v) => consulta.append(clave, String(v)));
      else if (valor != null) consulta.set(clave, String(valor));
    }
    const texto = consulta.toString();
    if (texto) cola += `?${texto}`;
  }
  if (hash) cola += hash.startsWith("#") ? hash : `#${hash}`;
  return cola;
}

/**
 * La ruta SIN idioma que miran las reglas (`tratoDelEnlace`), con su consulta
 * y su ancla también si el `href` es un objeto: `{ pathname: "/pricing",
 * hash: "oferta" }` es `/pricing#oferta`, y su gemela de untwice.com lleva el
 * ancla. Un objeto que apunta a otro sitio (`host`, `protocol`…), solo su ruta.
 */
function rutaDelHref(href: Href): string {
  if (typeof href === "string") return href;
  const ruta = href.pathname ?? "";
  return href.host || href.hostname || href.protocol ? ruta : ruta + colaDelObjeto(href);
}

/**
 * EL `Link` DE LA APP. Casi siempre es el de next-intl, con las mismas props.
 * Cambia solo donde el `Link` de Next acabaría pidiendo con `fetch` una página
 * que se sirve en OTRO host —la respuesta es un 307 a otro origen y la CSP
 * (`connect-src`) bloquea ese `fetch`, al precargar y al pulsar— o donde no
 * hay página a la que ir (lib/hosts/reglas.ts, `tratoDelEnlace`):
 *
 *  - En app.untwice.com, donde solo viven las cuentas:
 *     · los enlaces a la portada (logo, «Volver al inicio», «Producto»…) son
 *       un `<a>` al sitio público, untwice.com;
 *     · los enlaces a una página pública son un `<a>` DIRECTO a su gemela de
 *       untwice.com (sin el 307), y se abren EN OTRA PESTAÑA: la sesión vive
 *       en este host, y quien mira las condiciones junto al botón de pagar no
 *       debe salir de él (AUTH-M1).
 *       Cuando la pestaña nueva la pone esta regla (el enlace no traía
 *       `target`), se avisa a quien usa lector de pantalla con el mismo texto
 *       que el resto de enlaces que abren otra pestaña (`nav.newTab`): detrás
 *       de su `aria-label`, si lo lleva, o en un `sr-only` tras el contenido.
 *  - En cualquier otro host (savings.bivelio.com, su copia de Vercel…), con la
 *    fase 3A ENCENDIDA, los enlaces a una página de cuenta son un `<a>`: en
 *    savings y su copia, directo a app.untwice.com (H6, AUTH-M2). Con la 3A
 *    apagada, no cambia nada: el `Link` de siempre.
 *  - En cualquier otro host también, desde la FASE 4 y sin interruptor, los
 *    enlaces a la portada o a una página que ya se ha mudado a untwice.com (la
 *    tabla de lib/hosts/reglas.ts, menos lo que espere a su gemela: desde el
 *    11-12-2026, nada) son un `<a>` DIRECTO a su gemela de untwice.com, en la
 *    misma pestaña (`enlaceAlSitioPublico`): ni el 308 de savings, ni el
 *    `fetch` del `Link` de Next que la CSP bloquea.
 *
 * EL HOST (`useHost`). En las páginas estáticas (las mismas para los tres
 * hosts) el servidor no lo sabe: pinta el enlace sin host y lo corrige el
 * navegador al hidratar, antes de que Next precargue nada. Hasta entonces (o
 * sin JavaScript) el enlace es el del HTML: en app.untwice.com, uno a la
 * portada o a una página pública va ya a su gemela de untwice.com, solo que
 * en la misma pestaña. Las páginas del panel, donde están los botones de pagar, se
 * pintan en cada petición y su layout pasa el host (`HostDelServidor`): su
 * primer HTML ya trae la pestaña nueva. El interruptor de la 3A, en cambio, es una constante
 * del despliegue (`cuentasEnAppUntwice`), la misma que usa el middleware: el
 * servidor y el navegador lo ven igual.
 */
export function Link(props: Props) {
  const host = useHost();
  const idiomaActivo = useLocale();
  const tn = useTranslations("nav");
  const { href, locale } = props;
  const idioma = typeof locale === "string" ? locale : idiomaActivo;
  const trato = tratoDelEnlace({ ruta: rutaDelHref(href), idioma, host });
  if (trato.tipo === "igual") return <EnlaceDeNextIntl {...props} />;

  // Fuera lo que solo entiende el `Link` de Next; lo demás (clase, aria-*,
  // onClick, target, rel, hijos…) pasa tal cual al `<a>`.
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
  const destino = trato.tipo === "fuera" ? trato.href : hrefPlano(href, idioma);
  // Un objeto que no es una ruta de la app (hoy no hay ninguno): al menos, sin precarga.
  if (destino === null) return <EnlaceDeNextIntl {...props} prefetch={false} />;
  const url = trato.tipo === "fuera" ? destino : trato.origen + destino;
  if (!trato.pestanaNueva) return <a {...resto} href={url} />;
  const pestana = { target: resto.target ?? "_blank", rel: resto.rel ?? "noopener" };
  // El enlace ya decía dónde abrirse: se respeta, y su aviso (si lo hay) es suyo.
  if (resto.target !== undefined) return <a {...resto} {...pestana} href={url} />;
  const aviso = tn("newTab");
  const etiqueta = resto["aria-label"];
  // Con `aria-label`, el contenido no se lee: el aviso va detrás de la etiqueta.
  if (typeof etiqueta === "string" && etiqueta) return <a {...resto} {...pestana} aria-label={`${etiqueta} ${aviso}`} href={url} />;
  return (
    <a {...resto} {...pestana} href={url}>
      {resto.children}
      <span className="sr-only"> {aviso}</span>
    </a>
  );
}
