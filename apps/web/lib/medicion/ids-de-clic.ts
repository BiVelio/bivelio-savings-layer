import { HOST_APP } from "@/lib/hosts/reglas";

import { rutaParaVercel } from "./eventos";

/**
 * LOS IDENTIFICADORES DE CLIC DE GOOGLE ADS (`gclid`, `gbraid`, `wbraid`) Y SU
 * CAMINO HASTA LA CONVERSIÓN (migración a app.untwice.com, fase 0, 10-12).
 *
 * La conversión se dispara en /signup/success (ConversionRegistro), y gtag
 * atribuye el clic del anuncio con el identificador que ve en la URL de esa
 * página. Antes se perdía por el camino: el botón de alta era una ruta sin él,
 * el alta no lo metía en el enlace del correo y el callback no lo pasaba. Con
 * las cuentas en otro host (fase 3A) tampoco lo salvaría la cookie `_gcl_*`,
 * que es de cada dominio.
 *
 * El camino, y lo ÚNICO que viaja por él (lo fija ids-de-clic.test.ts):
 *   página pública → enlace a /signup, /login o /dashboard (EnlacesConIdsDeClic)
 *   → /signup → `emailRedirectTo` (AuthForm) → /auth/callback → /signup/success.
 *
 * Reglas:
 *  - SOLO estos tres parámetros, y solo con un valor con forma de identificador
 *    (letras, cifras, `_` y `-`; hasta 256). Ni `utm_*`, ni `fbclid`, ni un
 *    `?email=`: nada más se copia.
 *  - SIN PUNTO en el valor (revisión del 10-12). Los identificadores reales
 *    son base64url y no lo llevan, y el valor acaba dentro del `redirect_to`
 *    que Supabase coteja con su lista de Redirect URLs, donde un `*` no cruza
 *    un `.`: con un punto, una entrada estrecha dejaría de casar y el correo
 *    saldría hacia el Site URL (otro producto). Tampoco puede parecer un host
 *    (`shield.bivelio.com`) a quien clasifica el correo por el redirect.
 *  - Quien ha RECHAZADO la publicidad no lo lleva a ningún sitio: ni en los
 *    enlaces ni en el correo (ids-de-clic-navegador.ts).
 *  - Sin identificadores, NADA cambia: ni un enlace, ni el `emailRedirectTo`,
 *    ni la redirección del callback.
 *  - Un enlace conserva el parámetro que ya lleve, y el resto de su dirección
 *    queda como estaba.
 *
 * Este fichero es la parte pura (sin DOM ni almacenamiento): la usan el
 * navegador (ids-de-clic-navegador.ts) y el callback, que corre en el servidor.
 */

/** Los tres, en el orden en que se escriben. Todos están en PARAMETROS_QUE_SE_QUEDAN (google-ads.ts). */
export const IDS_DE_CLIC = ["gclid", "gbraid", "wbraid"] as const;
export type IdDeClic = (typeof IDS_DE_CLIC)[number];
export type IdsDeClic = Partial<Record<IdDeClic, string>>;

/** Más estrecha que la limpieza de la barra (ID_DE_CLIC en google-ads.ts): aquí, sin punto (ver arriba). */
const VALOR = /^[\w-]{1,256}$/;

/** Los identificadores válidos de una query; de uno repetido, el primero válido. */
export function idsDeClicDe(parametros: URLSearchParams): IdsDeClic {
  const ids: IdsDeClic = {};
  for (const nombre of IDS_DE_CLIC) {
    const valor = parametros.getAll(nombre).find((v) => VALOR.test(v));
    if (valor !== undefined) ids[nombre] = valor;
  }
  return ids;
}

/** Lo mismo desde un texto (`?gclid=…`, o lo guardado en la pestaña). Nunca lanza. */
export function idsDeClicDeTexto(texto: string | null | undefined): IdsDeClic {
  try {
    return idsDeClicDe(new URLSearchParams(texto ?? ""));
  } catch {
    return {};
  }
}

/** `gclid=…&gbraid=…` con los que haya; vacío si no hay ninguno. */
export function idsDeClicComoQuery(ids: IdsDeClic): string {
  const q = new URLSearchParams();
  for (const nombre of IDS_DE_CLIC) {
    const valor = ids[nombre];
    if (valor !== undefined && VALOR.test(valor)) q.append(nombre, valor);
  }
  return q.toString();
}

/** Los de `primero`, y de `despues` solo los que falten. */
export function unirIdsDeClic(primero: IdsDeClic, despues: IdsDeClic): IdsDeClic {
  return idsDeClicDeTexto([idsDeClicComoQuery(primero), idsDeClicComoQuery(despues)].filter(Boolean).join("&"));
}

/**
 * Pone en `destino` los identificadores que no lleve ya. No toca ningún otro
 * parámetro. Lo usa el callback para pasarlos a /signup/success.
 */
export function ponerIdsDeClic(destino: URLSearchParams, ids: IdsDeClic): void {
  for (const nombre of IDS_DE_CLIC) {
    const valor = ids[nombre];
    if (valor !== undefined && VALOR.test(valor) && !destino.has(nombre)) destino.set(nombre, valor);
  }
}

/**
 * Lo que se pega al `emailRedirectTo` del alta, que ya lleva su `?next=…`:
 * `&gclid=…` (parámetros de primer nivel, hermanos de `next`), o nada.
 */
export function sufijoDeIdsDeClic(ids: IdsDeClic): string {
  const q = idsDeClicComoQuery(ids);
  return q ? `&${q}` : "";
}

/** ¿Es la ruta del alta, del acceso o del panel (con o sin idioma)? */
function esRutaDeCuenta(pathname: string): boolean {
  const ruta = rutaParaVercel(pathname).route.replace(/^\/\[locale\](?=\/)/, "");
  return ruta === "/signup" || ruta === "/login" || ruta === "/dashboard" || ruta.startsWith("/dashboard/");
}

/**
 * El `href` de un enlace hacia el alta, el acceso o el panel, con los
 * identificadores que le falten; `null` si el enlace se queda como está (no va
 * a una de esas páginas, es de otro sitio, ya los lleva, no hay ninguno o no
 * se puede leer). `href` es el atributo tal cual; `base`, la URL de la página.
 * Lo que el enlace ya llevaba (ruta, query, fragmento) no cambia.
 */
export function enlaceConIdsDeClic(href: string, base: string, ids: IdsDeClic): string | null {
  try {
    if (!href || href.startsWith("#")) return null;
    const pagina = new URL(base);
    const url = new URL(href, pagina);
    const propio = url.origin === pagina.origin;
    // Un enlace absoluto al host de las cuentas (HOST_APP, lib/hosts/reglas.ts)
    // también: hoy ninguno apunta a él, pero el día que los enlaces de alta
    // sean absolutos seguirán llevando el identificador sin tocar este fichero.
    if (!propio && (url.protocol !== "https:" || url.hostname !== HOST_APP)) return null;
    if (!esRutaDeCuenta(url.pathname)) return null;
    const faltan: IdsDeClic = {};
    for (const nombre of IDS_DE_CLIC) if (ids[nombre] !== undefined && !url.searchParams.has(nombre)) faltan[nombre] = ids[nombre];
    const q = idsDeClicComoQuery(faltan);
    if (!q) return null;
    return `${propio ? "" : url.origin}${url.pathname}${url.search ? `${url.search}&` : "?"}${q}${url.hash}`;
  } catch {
    return null;
  }
}

/** Lo que se usa de un `<a>` y de un gesto sobre él (los del DOM encajan; las pruebas pasan dobles). */
export type EnlaceDelDocumento = {
  href: string;
  target: string;
  getAttribute(nombre: string): string | null;
  setAttribute(nombre: string, valor: string): void;
  hasAttribute(nombre: string): boolean;
};
export type GestoSobreUnEnlace = {
  type: string;
  defaultPrevented?: boolean;
  button?: number;
  metaKey?: boolean;
  ctrlKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
  preventDefault(): void;
};

/**
 * Los enlaces a los que se les cambió el `href`: cómo era el atributo (`antes`)
 * y qué se le puso (`puesto`), para poder dejarlos como estaban.
 */
export type EnlacesCambiados = WeakMap<object, { antes: string; puesto: string }>;

/**
 * Deja un enlace cambiado como estaba y lo olvida. Si el atributo ya no es el
 * que se le puso (React lo repuso al cambiar su prop), no se toca: solo se olvida.
 */
export function reponerEnlace(enlace: EnlaceDelDocumento, cambiados: EnlacesCambiados): void {
  const cambio = cambiados.get(enlace);
  if (!cambio) return;
  cambiados.delete(enlace);
  if (enlace.getAttribute("href") === cambio.puesto) enlace.setAttribute("href", cambio.antes);
}

/**
 * Un enlace está a punto de usarse (o se ha pulsado) en una página pública.
 *
 *  - Si va al alta, al acceso o al panel y le faltan identificadores, se le
 *    cambia el atributo `href` y se apunta en `cambiados`, con el que tenía.
 *  - Si el gesto es el CLIC normal sobre un enlace cambiado (ahora o en un
 *    gesto anterior: el puntero baja antes del clic), se anula y se abre su
 *    dirección completa con una carga nueva (`ir`): el `<Link>` de Next
 *    navegaría con su prop, sin la query.
 *  - Si YA NO HAY identificadores (se pulsó «Rechazar» después de cambiarlo)
 *    y el enlace estaba cambiado, se le repone el `href` que tenía y se
 *    olvida: el clic sigue su curso, con la navegación de siempre y sin el
 *    identificador (revisión del 10-12).
 *  - En cualquier otro caso —sin identificadores, otro enlace, clic con tecla
 *    o botón central, `target`, `download`, un clic ya anulado— no hace nada
 *    más: ni anula ni navega.
 */
export function alUsarUnEnlace(
  gesto: GestoSobreUnEnlace,
  enlace: EnlaceDelDocumento,
  pagina: { href: string; ids: IdsDeClic; cambiados: EnlacesCambiados; ir: (href: string) => void },
): void {
  if (idsDeClicComoQuery(pagina.ids) === "") {
    reponerEnlace(enlace, pagina.cambiados);
    return;
  }
  const actual = enlace.getAttribute("href") ?? "";
  const href = enlaceConIdsDeClic(actual, pagina.href, pagina.ids);
  if (href !== null) {
    // Si se cambia por segunda vez (llegó otro identificador), el de antes sigue siendo el primero.
    const previo = pagina.cambiados.get(enlace);
    enlace.setAttribute("href", href);
    pagina.cambiados.set(enlace, { antes: previo && previo.puesto === actual ? previo.antes : actual, puesto: href });
  }
  if (gesto.type !== "click" || !pagina.cambiados.has(enlace)) return;
  // React repuso el atributo (cambió su prop) y ya no hay nada que añadir: el enlace vuelve a ser el suyo.
  if (Object.keys(idsDeClicDeTexto(new URL(enlace.href, pagina.href).search)).length === 0) return;
  if (gesto.defaultPrevented || gesto.button !== 0 || gesto.metaKey || gesto.ctrlKey || gesto.shiftKey || gesto.altKey) return;
  if ((enlace.target && enlace.target !== "_self") || enlace.hasAttribute("download")) return;
  gesto.preventDefault();
  pagina.ir(enlace.href);
}
