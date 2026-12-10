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
 *     de app.untwice.com, con la consulta entera. Una ruta de cuenta SIN idioma
 *     (las que imprimen los programas instalados) se lleva el de la cookie
 *     `NEXT_LOCALE`, si la hay, en el mismo salto.
 *
 * Todo es 307 («ahora está allí»): el navegador no guarda el 307 y nunca
 * convierte un envío en una visita.
 *
 * CÓMO SE ENCIENDE Y CÓMO SE APAGA (H7). El valor del interruptor se fija AL
 * CONSTRUIR el despliegue (ver `cuentasEnAppUntwice`) y, además, Vercel ata las
 * variables de entorno a cada despliegue: cambiar la variable en el panel no
 * toca el despliegue que está sirviendo.
 *  - Encender: anotar el despliegue de producción que sirve ahora; poner `1`
 *    (exactamente ese valor) solo en Production; Redeploy; comprobar con curl
 *    que `savings.bivelio.com/en/login` da 307. Si sigue en 200, la variable
 *    no ha llegado a ese despliegue: revisarla, no insistir.
 *  - Apagar rápido: Instant Rollback al despliegue anotado (segundos, no
 *    minutos). Después, quitar la variable, redesplegar y PROMOVER ese
 *    despliegue nuevo, que es lo que vuelve a publicar `main` sola (inferido de
 *    la documentación de Vercel: tras un Instant Rollback, lo que se fusiona en
 *    `main` no se publica hasta promover uno). NO usar «Undo Rollback»:
 *    devolvería el despliegue construido con el interruptor encendido.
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
 * ¿Está encendida la fase 3A? La variable se lee con su nombre literal, y
 * next.config.mjs la declara en `env`: Next escribe su valor como una
 * CONSTANTE al construir, la misma en el middleware, en los route handlers, en
 * las páginas (también las que se generan estáticas en el build) y en el
 * código del navegador (`i18n/Enlace.tsx` la necesita para pintar los enlaces
 * de cuenta). Por eso, dentro de un despliegue, la redirección del middleware
 * y los enlaces de las páginas NO pueden discrepar: es un solo valor,
 * compilado en todas partes. En Vercel no cambia nada respecto a leerla al
 * ejecutar: las variables ya iban atadas a cada despliegue (ver arriba).
 */
export function cuentasEnAppUntwice(valor: string | undefined = process.env.BVSALA_CUENTAS_EN_APP_UNTWICE): boolean {
  return valor === "1";
}

const IDIOMAS: readonly string[] = locales;

/** Un idioma de la lista, tal cual; cualquier otra cosa, `null`. */
export function idiomaValido(idioma: string | null | undefined): string | null {
  return IDIOMAS.includes(idioma ?? "") ? idioma! : null;
}

/** El idioma de la cookie `NEXT_LOCALE` en una cabecera `Cookie`, si es uno de la lista. */
export function idiomaDeLaCookie(cabecera: string | null | undefined): string | null {
  for (const trozo of (cabecera ?? "").split(";")) {
    const igual = trozo.indexOf("=");
    if (igual === -1 || trozo.slice(0, igual).trim() !== "NEXT_LOCALE") continue;
    const elegido = idiomaValido(trozo.slice(igual + 1).trim());
    if (elegido) return elegido;
  }
  return null;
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

export type ClaseDeRuta = "portada" | "cuenta" | "publica" | "otra";

/**
 * Clasifica una ruta por lo que ES, no por cómo empieza: `/en/how-it-works` es
 * pública, pero `/en/how-it-works/opengraph-image` (la imagen que incrustan los
 * README de npm y PyPI) no lo es, y se sirve en todos los hosts.
 *
 * COMPARA LO MISMO QUE NEXT USA PARA ELEGIR LA PÁGINA (H4), o la regla se
 * saltaría con una mayúscula o un `%`:
 *  - la ruta se descodifica ENTERA antes de partirla: `/en/%6Cogin` es el
 *    acceso, y `%2F` es una barra para Next (en producción, `/en/login%2F`
 *    sirve el acceso y `/en/dashboard%2Faccount` llega a la guardia del panel);
 *  - los segmentos se comparan en minúsculas: en producción las rutas no
 *    distinguen mayúsculas (visto: `/en/LOGIN`, `/Login` y
 *    `/en/Dashboard/account` sirven esas páginas; Next declara
 *    `caseSensitive: false` en su manifiesto de rutas porque
 *    `experimental.caseSensitiveRoutes` está apagado). El idioma se devuelve
 *    en su forma de la lista (`/EN/login` → `en`; next-intl lo corrige igual).
 * Solo sirve para DECIDIR: quien redirige usa siempre la ruta y la consulta
 * originales (el token de una invitación distingue mayúsculas).
 *
 * Una ruta que no se puede descodificar (Next responde 400) o que esconde `.`
 * o `..` tras un `%2F` no es ninguna página de la tabla: «otra», se sirve.
 */
export function clasificar(pathname: string): { idioma: string | null; clase: ClaseDeRuta } {
  let texto: string | null;
  try {
    texto = decodeURIComponent(pathname);
  } catch {
    texto = null;
  }
  const segmentos = (texto ?? pathname)
    .split("/")
    .filter(Boolean)
    .map((s) => s.toLowerCase());
  const idioma = idiomaValido(segmentos[0]);
  const resto = idioma ? segmentos.slice(1) : segmentos;
  const ruta = resto.join("/");

  if (texto === null || resto.some((s) => s === "." || s === "..")) return { idioma, clase: "otra" };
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
  /**
   * El valor de la cookie `NEXT_LOCALE` (el idioma elegido en ESTE host). Solo
   * cuenta con la 3A, en una ruta de cuenta sin idioma (`idiomaValido`).
   */
  idiomaElegido?: string | null;
};

export function decidir({
  host,
  pathname,
  search,
  cuentasEnApp = cuentasEnAppUntwice(),
  conSesion = false,
  idiomaElegido = null,
}: Peticion): Decision {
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
    const { idioma, clase } = clasificar(pathname);
    if (clase === "cuenta") {
      // Sin idioma en la ruta (`/dashboard/install`, que imprimen los programas
      // instalados): hoy next-intl, aquí, elegiría el de la cookie NEXT_LOCALE.
      // Esa cookie es de este host y en app.untwice.com no existe, así que se
      // pone delante en el mismo salto (H9). Sin cookie válida, la ruta tal
      // cual, y allí elige next-intl por el navegador, como haría aquí.
      const delante = idioma ? null : idiomaValido(idiomaElegido);
      return { tipo: "redirigir", destino: `https://${HOST_APP}${delante ? `/${delante}` : ""}${pathname}${search}` };
    }
  }

  return { tipo: "servir" };
}

export type TratoDelEnlace =
  /** Se queda como está: el `Link` de next-intl, con sus props. */
  | { tipo: "igual" }
  /**
   * Un `<a>` normal (sin el `Link` de Next: ni precarga ni `fetch` al pulsar) a
   * la MISMA ruta, con su idioma. `origen`: `""` en este mismo host, o
   * `https://app.untwice.com` para ir allí directo. `pestanaNueva`: se abre en
   * otra pestaña.
   */
  | { tipo: "sin-next"; origen: string; pestanaNueva: boolean }
  /** «Al inicio»: un `<a>` normal al sitio público (`href` completo). */
  | { tipo: "fuera"; href: string };

/** La ruta de un `href` sin su `?consulta` ni su `#ancla`, o `null` si no es una ruta interna. */
function rutaDelEnlace(ruta: string): string | null {
  if (!ruta.startsWith("/") || ruta.startsWith("//")) return null;
  const corte = ruta.search(/[?#]/);
  return corte === -1 ? ruta : ruta.slice(0, corte);
}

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
 *    Y EN OTRA PESTAÑA (AUTH-M1): la sesión vive en este host y no en
 *    savings.bivelio.com. Quien mira «condiciones» junto al botón de pagar no
 *    debe salir de la pestaña donde ha entrado, o acabaría pagando en savings
 *    tras volver a teclear la contraseña.
 */
export function enlaceEnElHostDeCuentas(ruta: string, idioma: string): TratoDelEnlace {
  const pathname = rutaDelEnlace(ruta);
  if (pathname === null) return { tipo: "igual" };
  const almohadilla = ruta.indexOf("#");
  const { clase } = clasificar(pathname);
  if (clase === "portada") {
    return { tipo: "fuera", href: portadaDelSitioPublico(idioma) + (almohadilla === -1 ? "" : ruta.slice(almohadilla)) };
  }
  return clase === "publica" ? { tipo: "sin-next", origen: "", pestanaNueva: true } : { tipo: "igual" };
}

/**
 * Con la 3A encendida, en savings.bivelio.com o en su copia de Vercel: la
 * misma `ruta` en app.untwice.com, en absoluto. En cualquier otro caso
 * (apagada, app.untwice.com, otro host o un host aún desconocido), `null`.
 * Es la regla de `decidir`, vista desde un enlace: ir directo ahorra el salto.
 */
export function directoAlHostDeCuentas(ruta: string, host: string | null | undefined, cuentasEnApp: boolean = cuentasEnAppUntwice()): string | null {
  const h = hostDe(host);
  return cuentasEnApp && (h === HOST_SAVINGS || h === HOST_COPIA_VERCEL) ? `https://${HOST_APP}${ruta}` : null;
}

/**
 * QUÉ HACER CON UN ENLACE INTERNO EN CUALQUIER OTRO HOST (H6, AUTH-M2).
 *
 * Con la 3A APAGADA, nada: el `Link` de siempre, sin ninguna diferencia.
 *
 * Con la 3A ENCENDIDA, un enlace a una página de CUENTA (acceso, alta, panel,
 * invitación…) deja de ser un `Link` de Next. Ese `Link` la pediría con `fetch`
 * —al precargarla y al pulsar—, la respuesta es el 307 a app.untwice.com y la
 * CSP (`connect-src`) bloquea ese `fetch`: un error en la consola por página
 * vista y un salto de más. Es un `<a>` normal:
 *  - en savings.bivelio.com y en su copia, directo a app.untwice.com, un salto;
 *  - mientras el host no se sabe (el servidor, y el navegador al hidratar), a
 *    la ruta de este host: sin JavaScript, el 307 la lleva igual.
 * El interruptor es una constante del despliegue (`cuentasEnAppUntwice`): el
 * enlace y el middleware dicen siempre lo mismo.
 */
export function enlaceFueraDelHostDeCuentas(ruta: string, host: string | null | undefined, cuentasEnApp: boolean = cuentasEnAppUntwice()): TratoDelEnlace {
  if (!cuentasEnApp) return { tipo: "igual" };
  const pathname = rutaDelEnlace(ruta);
  if (pathname === null || clasificar(pathname).clase !== "cuenta") return { tipo: "igual" };
  return { tipo: "sin-next", origen: directoAlHostDeCuentas("", host, cuentasEnApp) ?? "", pestanaNueva: false };
}

/** Lo que hace `i18n/Enlace.tsx` con un enlace, según el host (`null` = aún no se sabe). */
export function tratoDelEnlace({
  ruta,
  idioma,
  host,
  cuentasEnApp = cuentasEnAppUntwice(),
}: {
  ruta: string;
  idioma: string;
  host: string | null | undefined;
  cuentasEnApp?: boolean;
}): TratoDelEnlace {
  return hostDe(host) === HOST_APP ? enlaceEnElHostDeCuentas(ruta, idioma) : enlaceFueraDelHostDeCuentas(ruta, host, cuentasEnApp);
}

/**
 * EL BOTÓN «ENTRAR» / «PANEL» DE LA CABECERA, fuera de app.untwice.com (M1).
 * Con la 3A, en savings y su copia, va a la portada de app.untwice.com en el
 * idioma de la página: allí la portada ya elige el panel (si hay cookie de
 * sesión EN ESE host) o el acceso. La cabecera de savings solo ve las cookies
 * de savings: sin esto, quien ya tiene sesión en app.untwice.com vería
 * «Entrar», caería en el formulario y teclearía la contraseña otra vez. `null`
 * = el enlace de siempre (`/dashboard` o `/login`). No se redirige `/login`
 * según la cookie: con una caducada, haría bucle con la guardia del panel.
 */
export function entradaALaCuenta(host: string | null | undefined, idioma: string, cuentasEnApp: boolean = cuentasEnAppUntwice()): string | null {
  const elegido = idiomaValido(idioma);
  return directoAlHostDeCuentas(elegido ? `/${elegido}` : "/", host, cuentasEnApp);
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
  const deLaCookie = idiomaDeLaCookie(request.headers.get("cookie"));
  if (deLaCookie) return deLaCookie;
  try {
    const origen = new URL(request.headers.get("referer") ?? "");
    return hostDe(origen.host) === host ? clasificar(origen.pathname).idioma : null;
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
