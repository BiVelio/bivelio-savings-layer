import { locales } from "@/i18n/config";

/**
 * QUÉ HOST SIRVE QUÉ (migración de las cuentas a app.untwice.com, fase 0).
 *
 * Esta app responde en tres hosts y es LA MISMA en los tres:
 *
 *  - `savings.bivelio.com`: el de siempre. Sirve la API de licencias que llaman
 *    los programas ya instalados, y eso no puede redirigirse NUNCA: una
 *    redirección pierde la clave por el camino y a las 72 h el producto del
 *    cliente deja de funcionar.
 *  - `bivelio-savings-web.vercel.app`: la copia de Vercel. Mismas reglas que
 *    savings, aplicadas aquí y por RUTAS (nunca con la redirección de dominio
 *    entero del panel de Vercel, que se llevaría también la API y los crons).
 *  - `app.untwice.com`: donde vivirán las cuentas (acceso, alta, panel, cuenta
 *    y pago). En la fase 0 todavía no resuelve.
 *
 * LA REGLA VA AL REVÉS: solo se redirige lo que esta función nombra; todo lo
 * demás se sirve tal cual. Es una función pura (sin `next/*`, sin red) para que
 * `hosts-y-redirecciones.test.ts` pueda recorrer el árbol de rutas entero y
 * comprobar, host por host, que la API, los ficheros y las imágenes
 * `opengraph-image` no se mueven.
 *
 * Dos reglas:
 *
 *  1. EN app.untwice.com (siempre, pero solo en ese host): la portada lleva al
 *     acceso —o al panel, si el navegador trae una cookie de sesión—, y las
 *     páginas públicas llevan a la misma ruta de savings.bivelio.com. Las
 *     páginas de cuenta, la API y los ficheros se sirven. Ahí no hay portada:
 *     los enlaces «al inicio» de sus páginas salen al sitio público
 *     (`enlaceEnElHostDeCuentas`).
 *  2. LA FASE 3A, detrás de un interruptor APAGADO por defecto
 *     (`BVSALA_CUENTAS_EN_APP_UNTWICE=1`): en savings.bivelio.com y en la copia
 *     de Vercel, las páginas de cuenta y `/auth/callback` llevan a la misma ruta
 *     de app.untwice.com, con la consulta entera.
 *
 * Todo es 307 («ahora está allí»): el navegador no guarda el 307 y nunca
 * convierte un envío en una visita. Deshacer = vaciar la variable y redesplegar
 * (minutos, no al momento).
 *
 * «Salir» (`/auth/signout`) NO es una redirección: ver `salidaTrasCerrarSesion`.
 */

export const HOST_APP = "app.untwice.com";
export const HOST_SAVINGS = "savings.bivelio.com";
export const HOST_COPIA_VERCEL = "bivelio-savings-web.vercel.app";
/** El sitio público. Hoy solo tiene `/en/` y `/es/` (ca y fr llegan en la fase 4). */
export const HOST_SITIO_PUBLICO = "untwice.com";
export const IDIOMAS_DEL_SITIO_PUBLICO: readonly string[] = ["en", "es"];

/** La portada del sitio público en un idioma; los que aún no tiene, en inglés. */
export function portadaDelSitioPublico(idioma: string | null | undefined): string {
  const elegido = IDIOMAS_DEL_SITIO_PUBLICO.includes(idioma ?? "") ? idioma : "en";
  return `https://${HOST_SITIO_PUBLICO}/${elegido}/`;
}

/** El nombre de la variable que enciende la fase 3A. Solo vale el valor `1`. */
export const INTERRUPTOR_3A = "BVSALA_CUENTAS_EN_APP_UNTWICE";

/**
 * ¿Está encendida la fase 3A? La variable se lee con su nombre literal: en el
 * middleware (Edge) es la única forma que Next garantiza.
 */
export function cuentasEnAppUntwice(valor: string | undefined = process.env.BVSALA_CUENTAS_EN_APP_UNTWICE): boolean {
  return valor === "1";
}

/** Páginas de cuenta que son UNA ruta exacta (detrás del idioma, si lo hay). */
const CUENTA_EXACTAS: ReadonlySet<string> = new Set([
  "login",
  "signup",
  "signup/success",
  "reset-password",
  "captura-cuenta",
  "captura-estados",
  "captura-panel",
]);

/** Páginas públicas: una ruta exacta. `guides/<guía>` se trata aparte. */
const PUBLICAS_EXACTAS: ReadonlySet<string> = new Set([
  "how-it-works",
  "pricing",
  "privacy",
  "benchmarks",
  "guides",
  "paper",
  "migrate-to-0.5",
  "kit",
]);

/** Las imágenes que Next sirve por convención en cualquier carpeta de página. */
const IMAGENES_DE_METADATOS: ReadonlySet<string> = new Set(["opengraph-image", "twitter-image"]);

/**
 * Un segmento como lo ve Next: descodificado. Si no se puede, o si esconde una
 * barra (`%2F` no parte un segmento en dos), tal cual llega.
 */
function descodificado(segmento: string): string {
  try {
    const texto = decodeURIComponent(segmento);
    return texto.includes("/") ? segmento : texto;
  } catch {
    return segmento;
  }
}

export type ClaseDeRuta = "portada" | "cuenta" | "publica" | "otra";

/**
 * Clasifica una ruta por lo que ES, no por cómo empieza: `/en/how-it-works` es
 * pública, pero `/en/how-it-works/opengraph-image` (la imagen que incrustan los
 * README de npm y PyPI) no lo es, y se sirve en todos los hosts.
 */
export function clasificar(pathname: string): { idioma: string | null; clase: ClaseDeRuta } {
  // Next descodifica la ruta para elegir la página (`/en/%6Cogin` ES el login):
  // la regla compara lo mismo que Next, o se la podría saltar con un `%`.
  const segmentos = pathname.split("/").filter(Boolean).map(descodificado);
  const idioma = (locales as readonly string[]).includes(segmentos[0] ?? "") ? segmentos[0]! : null;
  const resto = idioma ? segmentos.slice(1) : segmentos;
  const ruta = resto.join("/");

  if (resto.length === 0) return { idioma, clase: "portada" };
  // Una imagen no es una página, cuelgue de donde cuelgue (plan §2 F).
  if (IMAGENES_DE_METADATOS.has(resto[resto.length - 1]!)) return { idioma, clase: "otra" };
  if (resto[0] === "dashboard") return { idioma, clase: "cuenta" };
  if (CUENTA_EXACTAS.has(ruta)) return { idioma, clase: "cuenta" };
  if (resto[0] === "invitacion" && resto.length === 2) return { idioma, clase: "cuenta" };
  if (PUBLICAS_EXACTAS.has(ruta)) return { idioma, clase: "publica" };
  if (resto[0] === "guides" && resto.length === 2) return { idioma, clase: "publica" };
  return { idioma, clase: "otra" };
}

/** Adónde lleva la portada de app.untwice.com: al panel con sesión, al acceso sin ella. */
export type PaginaDeEntrada = "dashboard" | "login";

export type Decision =
  | { tipo: "servir" }
  | { tipo: "redirigir"; destino: string }
  /** `/` en app.untwice.com: next-intl elige el idioma y se va a SU `pagina`. */
  | { tipo: "portada-de-app-sin-idioma"; pagina: PaginaDeEntrada };

/**
 * ¿Trae el navegador una cookie de sesión de Auth? Se mira SOLO el nombre
 * (`sb-<ref>-auth-token`, o sus trozos `.0`, `.1`…; con nombre propio —
 * `NEXT_PUBLIC_BVSALA_COOKIE_SESION`—, solo esa): el middleware corre en Edge y
 * no carga Supabase. El `-code-verifier` del PKCE no es una sesión.
 *
 * NO ES UNA DECISIÓN DE SEGURIDAD: solo elige a qué página lleva la portada de
 * app.untwice.com. Con una cookie caducada, la guardia del panel (en el
 * servidor) manda al acceso como siempre.
 */
export function hayCookieDeSesion(nombres: Iterable<string>, nombrePropio?: string): boolean {
  for (const nombre of nombres) {
    const base = nombre.replace(/\.\d+$/, "");
    if (nombrePropio ? base === nombrePropio : /^sb-.+-auth-token$/.test(base)) return true;
  }
  return false;
}

/** `Host` sin puerto, en minúsculas y sin el punto final de un FQDN. */
export function hostDe(cabecera: string | null | undefined): string {
  return (cabecera ?? "").trim().toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");
}

export type Peticion = {
  /** La cabecera `Host` tal cual llega. */
  host: string | null | undefined;
  pathname: string;
  /** La consulta con su `?`, o cadena vacía. Se conserva SIEMPRE entera. */
  search: string;
  /** El interruptor de la fase 3A; por defecto, lo que diga el entorno. */
  cuentasEnApp?: boolean;
  /** ¿Trae cookie de sesión? (`hayCookieDeSesion`). Solo cuenta en la portada de app.untwice.com. */
  conSesion?: boolean;
};

export function decidir({ host, pathname, search, cuentasEnApp = cuentasEnAppUntwice(), conSesion = false }: Peticion): Decision {
  const h = hostDe(host);

  if (h === HOST_APP) {
    const { idioma, clase } = clasificar(pathname);
    if (clase === "portada") {
      // Sin sesión, DIRECTO al acceso. Antes iba siempre al panel, y su guardia
      // devolvía al acceso tras cuatro saltos (/{L} → panel → /auth/refresh →
      // /login → /{L}/login): un enlace «al inicio» parecía un bucle.
      const pagina: PaginaDeEntrada = conSesion ? "dashboard" : "login";
      return idioma
        ? { tipo: "redirigir", destino: `https://${HOST_APP}/${idioma}/${pagina}${search}` }
        : { tipo: "portada-de-app-sin-idioma", pagina };
    }
    if (clase === "publica") return { tipo: "redirigir", destino: `https://${HOST_SAVINGS}${pathname}${search}` };
    return { tipo: "servir" };
  }

  if (cuentasEnApp && (h === HOST_SAVINGS || h === HOST_COPIA_VERCEL)) {
    // El enlace de los correos. El middleware no corre en /auth: esta rama la
    // usa la propia ruta (app/auth/callback/route.ts) antes de canjear nada.
    if (pathname === "/auth/callback") return { tipo: "redirigir", destino: `https://${HOST_APP}${pathname}${search}` };
    if (clasificar(pathname).clase === "cuenta") {
      return { tipo: "redirigir", destino: `https://${HOST_APP}${pathname}${search}` };
    }
  }

  return { tipo: "servir" };
}

export type EnlaceEnApp =
  /** Se queda como está: el `Link` de Next. */
  | { tipo: "igual" }
  /** Lleva a una página pública (otro host, tras un 307): un `<a>` normal a la misma ruta. */
  | { tipo: "sin-next" }
  /** «Al inicio»: un `<a>` normal al sitio público. */
  | { tipo: "fuera"; href: string };

/**
 * QUÉ HACER CON UN ENLACE INTERNO CUANDO LA PÁGINA SE VE EN app.untwice.com
 * (lo aplica `i18n/Enlace.tsx`, y solo en ese host). `ruta` es el `href` del
 * `Link` de la app, sin idioma (`/`, `/#offers`, `/pricing#oferta`).
 *
 *  - A la portada (logo, «Volver al inicio», «Producto»…): ese host no tiene
 *    portada, así que sale al sitio público, `https://untwice.com/{L}/`, con su
 *    `#ancla` si la lleva.
 *  - A una página pública: se sirve en otro host. El enlace apunta a la misma
 *    ruta (el 307 de `decidir` lo lleva: dónde vive cada página se decide en
 *    un solo sitio), pero como `<a>` normal. El `Link` de Next la pediría con
 *    `fetch` —al precargarla y otra vez al pulsar—, ese `fetch` acaba en otro
 *    origen y la CSP (`connect-src`) lo bloquea: un error en la consola por
 *    enlace, y una petición al middleware para nada.
 */
export function enlaceEnElHostDeCuentas(ruta: string, idioma: string): EnlaceEnApp {
  if (!ruta.startsWith("/") || ruta.startsWith("//")) return { tipo: "igual" };
  const corte = ruta.search(/[?#]/);
  const pathname = corte === -1 ? ruta : ruta.slice(0, corte);
  const almohadilla = ruta.indexOf("#");
  const { clase } = clasificar(pathname);
  if (clase === "portada") {
    return { tipo: "fuera", href: portadaDelSitioPublico(idioma) + (almohadilla === -1 ? "" : ruta.slice(almohadilla)) };
  }
  return clase === "publica" ? { tipo: "sin-next" } : { tipo: "igual" };
}

/** Lo mismo, desde un `Request` de un route handler (que no pasa por el middleware). */
export function decidirPeticion(request: Request): Decision {
  const url = new URL(request.url);
  return decidir({ host: request.headers.get("host") ?? url.host, pathname: url.pathname, search: url.search });
}

/**
 * «Salir» desde una pestaña vieja de savings.bivelio.com, con la fase 3A
 * encendida: adónde llevar DESPUÉS de cerrar la sesión. `null` = lo de siempre
 * (303 a `/login` en el mismo host): interruptor apagado, app.untwice.com o
 * cualquier otro host.
 *
 * No puede ser una redirección. «Salir» es un formulario POST y la página que
 * lo envía lleva `form-action 'self'` (next.config.mjs); Chrome aplica esa
 * directiva también a las redirecciones del envío, y la política que cuenta es
 * la de la pestaña, cargada ANTES de encender el interruptor: ni un 303 directo
 * ni cambiar la CSP al encenderlo la arreglan. Por eso la ruta responde 200
 * con una página mínima que lleva allí (`paginaDeSalida`).
 */
export function salidaTrasCerrarSesion(request: Request, cuentasEnApp: boolean = cuentasEnAppUntwice()): string | null {
  if (!cuentasEnApp) return null;
  const h = hostDe(request.headers.get("host") ?? new URL(request.url).host);
  if (h !== HOST_SAVINGS && h !== HOST_COPIA_VERCEL) return null;
  const idioma = idiomaDeQuienSale(request, h);
  return `https://${HOST_APP}${idioma ? `/${idioma}` : ""}/login`;
}

/**
 * El idioma que tenía elegido quien pulsa «Salir»: el de su cookie
 * `NEXT_LOCALE` (next-intl la guarda cuando el idioma no es el del navegador)
 * o, si no la hay, el de la página desde la que sale (el `Referer`, si es de
 * este mismo host; con la `Referrer-Policy: strict-origin` de hoy llega sin
 * ruta, así que es solo un respaldo). La cookie es de cada host: en
 * app.untwice.com no existe, y sin esto el acceso saldría en el idioma del
 * navegador y no en el elegido. Solo vale un idioma de la lista; si no hay,
 * `null` (`/login` a secas, y elige next-intl allí, por el navegador).
 */
function idiomaDeQuienSale(request: Request, host: string): string | null {
  const valido = (idioma: string | null | undefined) => ((locales as readonly string[]).includes(idioma ?? "") ? idioma! : null);
  for (const trozo of (request.headers.get("cookie") ?? "").split(";")) {
    const igual = trozo.indexOf("=");
    if (igual === -1 || trozo.slice(0, igual).trim() !== "NEXT_LOCALE") continue;
    const deLaCookie = valido(trozo.slice(igual + 1).trim());
    if (deLaCookie) return deLaCookie;
  }
  try {
    const origen = new URL(request.headers.get("referer") ?? "");
    return hostDe(origen.host) === host ? valido(clasificar(origen.pathname).idioma) : null;
  } catch {
    return null; // Sin `Referer`, o ilegible.
  }
}

/** La página de «Salir» de arriba: lleva a `destino` sin script y deja un enlace. */
export function paginaDeSalida(destino: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><meta http-equiv="refresh" content="0;url=${destino}"><title>Signed out</title></head><body><p>Signed out. <a href="${destino}">Continue to sign in</a></p></body></html>`;
}

/**
 * El `robots.txt` de app.untwice.com. Deja rastrear las páginas A PROPÓSITO: lo
 * que saca una URL del índice es el `X-Robots-Tag: noindex` que ese host pone
 * en toda respuesta (next.config.mjs), y un buscador solo lo ve si puede pedir
 * la página. Con `Disallow: /` no la pide, y una URL enlazada (untwice.com
 * enlazará /login, /signup y /dashboard) puede salir como «Indexada, aunque
 * bloqueada por robots.txt». Es lo mismo que explica `app/robots.ts`. Lo que
 * nadie enlaza y lleva tokens se bloquea igual que en savings.bivelio.com.
 */
export const ROBOTS_DE_APP = "User-agent: *\nDisallow: /api/\nDisallow: /auth/\nDisallow: /licenses/\n";
