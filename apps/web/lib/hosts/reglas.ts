import { GUIAS } from "@/app/[locale]/guides/lista";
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
 *  - `app.untwice.com`: donde viven las cuentas (acceso, alta, panel, cuenta
 *    y pago) desde el 10-12-2026. En la fase 0 todavía no resolvía.
 *
 * LA REGLA VA AL REVÉS: solo se redirige lo que esta función nombra; todo lo
 * demás se sirve tal cual. Es una función pura (sin `next/*`, sin red) para que
 * `hosts-y-redirecciones.test.ts` pueda recorrer el árbol de rutas entero y
 * comprobar, host por host, que la API, los ficheros y las imágenes
 * `opengraph-image` no se mueven.
 *
 * Tres reglas:
 *
 *  1. EN app.untwice.com (siempre, pero solo en ese host): la portada lleva al
 *     acceso —o al panel, si el navegador trae una cookie de sesión—, y las
 *     páginas públicas (y /llms.txt y /llms-full.txt) llevan, con 307, a su
 *     gemela de untwice.com (la de la regla 3); una guía que no está
 *     publicada, al índice de guías de untwice.com en su idioma; si alguna
 *     volviera a esperar a su gemela, a la misma ruta de savings.bivelio.com.
 *     Las páginas de cuenta, la API y los ficheros se sirven. Ahí no hay
 *     portada: los enlaces «al inicio» de sus páginas salen al sitio público
 *     (`enlaceEnElHostDeCuentas`).
 *  2. LA FASE 3A, detrás de un interruptor APAGADO por defecto
 *     (`BVSALA_CUENTAS_EN_APP_UNTWICE=1`): en savings.bivelio.com y en la copia
 *     de Vercel, las páginas de cuenta y `/auth/callback` llevan a la misma ruta
 *     de app.untwice.com, con la consulta entera. Una ruta de cuenta SIN idioma
 *     (las que imprimen los programas instalados) se lleva el de la cookie
 *     `NEXT_LOCALE`, si la hay, en el mismo salto.
 *
 *  3. LA FASE 4 (sin interruptor: es el despliegue el que la trae o no): en
 *     savings.bivelio.com y en la copia de Vercel, cada página pública de la
 *     tabla `GEMELAS` —todas, /pricing y /privacy incluidas— y los dos
 *     ficheros de la raíz (`FICHEROS_CON_GEMELA`) llevan a su gemela de
 *     untwice.com con 308 y caducidad de un día (`gemelaEnElSitioPublico`,
 *     `CADUCIDAD_DE_LA_MUDANZA`), salvo las que esperan a su gemela
 *     (`ESPERAN_A_SU_GEMELA`). Esa lista está VACÍA desde el 11-12-2026: ese
 *     día UnTwice #17 publicó las guías, el paper, la guía de migración y
 *     /llms*.txt con canónicas propias (comprobado con GET), y desde entonces
 *     se muda TODO lo de la tabla. Una ruta SIN idioma va a la gemela sin
 *     idioma, y es untwice.com quien elige allí el idioma. Las tres
 *     direcciones viejas de la raíz (`/landing.html`, `/.well-known/llms*.txt`:
 *     `DIRECCIONES_VIEJAS`) van, en un solo salto, a la gemela de lo que
 *     sustituyen; en app.untwice.com, con 307, como las públicas.
 *
 * Las de cuenta son 307 («ahora está allí»): el navegador no guarda el 307 y
 * nunca convierte un envío en una visita. Las de la fase 4 son 308 («se ha
 * mudado»: Google pasa la posición a la nueva), pero con `max-age` de un día
 * para que, si hay que deshacerla, cada navegador la olvide en 24 h.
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
/** El sitio público. */
export const HOST_SITIO_PUBLICO = "untwice.com";
/**
 * Los idiomas de la portada de untwice.com que enlazan LOS CORREOS
 * (lib/correo/carcasa-untwice.ts: el logo, «untwice.com» del pie y la línea
 * del sitio en el texto plano) y el logo de las páginas de la app
 * (`urlDeUntwice`, app/components/piel.ts). Son los mismos que
 * `IDIOMAS_DE_LAS_GEMELAS` (más abajo), escritos aquí porque esta constante se
 * lee antes: en, es, ca y fr, cada uno a su portada; los demás, a la inglesa.
 *
 * Hasta el 11-12-2026 se quedaban en en y es aunque untwice.com ya sirviera ca
 * y fr (GET, 11-12-2026: /ca/ y /fr/ dan 200; /de/, 404), porque cambiar los
 * correos necesita el OK expreso del CEO. Ese día lo dio para el pulido final
 * de UnTwice («TIENES MI TOTAL PERMISO», 11-12-2026): desde entonces un correo
 * en catalán o en francés lleva a la portada en su idioma.
 */
export const IDIOMAS_DEL_SITIO_PUBLICO: readonly string[] = ["en", "es", "ca", "fr"];

/** La portada del sitio público en un idioma (la de los correos y el logo: ver arriba); los demás, en inglés. */
export function portadaDelSitioPublico(idioma: string | null | undefined): string {
  const elegido = IDIOMAS_DEL_SITIO_PUBLICO.includes(idioma ?? "") ? idioma : "en";
  return `https://${HOST_SITIO_PUBLICO}/${elegido}/`;
}

/**
 * Una página del sitio público en un idioma, con la cola tal como la sirve
 * untwice.com (`pricing/`, `legal/`, `migrate-to-0.5`: con barra final salvo
 * la guía de migración, que va sin ella). Mismo reparto de idiomas que la
 * portada: en, es, ca y fr a la suya; los demás, a la inglesa. Es lo que
 * enlaza el pie de la app (Footer.tsx), con las mismas columnas que el pie de
 * untwice.com.
 */
export function paginaDelSitioPublico(idioma: string | null | undefined, cola: string): string {
  return portadaDelSitioPublico(idioma) + cola.replace(/^\/+/, "");
}

/** Un fichero de la raíz del sitio público (`/sitemap.xml`, `/llms.txt`), sin idioma. */
export function ficheroDelSitioPublico(nombre: string): string {
  return `https://${HOST_SITIO_PUBLICO}/${nombre.replace(/^\/+/, "")}`;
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
  // Las cuatro de `SOLO_EN_EL_SITIO_PUBLICO` (abajo): la app no las tiene.
  "startups",
  "partners",
  "repeat-check",
  "legal",
]);

/**
 * LAS PÁGINAS PÚBLICAS QUE SOLO EXISTEN EN untwice.com (W3, auditoría del
 * 15-12-2026). La app NO tiene página para ellas: hasta este cambio,
 * `/{L}/startups`, `/{L}/partners`, `/{L}/repeat-check` y `/{L}/legal` daban
 * el 404 de la app en savings.bivelio.com y en app.untwice.com, mientras
 * /pricing y /kit llevaban a untwice.com. Ahora van a su gemela como las demás
 * públicas (fila en `GEMELAS`): 308 de un día desde savings y su copia, 307
 * desde app.untwice.com, con el mismo reparto de idiomas (en, es, ca y fr a la
 * suya; los otros ocho, a la inglesa) y, sin idioma, a la gemela sin idioma,
 * que elige el idioma allí.
 *
 * Comprobado con GET el 15-12-2026: /{en,es,ca,fr}/{startups,partners,
 * repeat-check,legal}/ dan 200 en untwice.com; sin la barra final, 308 a la de
 * barra (la forma de `servidaDe` de UnTwice: con barra, salvo un último
 * segmento con extensión); y /startups/, /partners/, /repeat-check/ y /legal/
 * sin idioma responden 307 a /es/… con `Accept-Language: es` y a /en/… con
 * `Accept-Language: de`.
 *
 * La comparación es EXACTA: `startups/solicitar/<token>` (el formulario de una
 * comunidad, de la app) y `/dashboard/startups` siguen siendo de cuenta, y
 * `/{L}/startups/<otra-cosa>` no es ninguna página (el 404 propio).
 */
export const SOLO_EN_EL_SITIO_PUBLICO: ReadonlySet<string> = new Set(["startups", "partners", "repeat-check", "legal"]);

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
  const { idioma, resto } = leerRuta(pathname);
  if (resto === null) return { idioma, clase: "otra" };
  const ruta = resto.join("/");

  if (resto.length === 0) return { idioma, clase: "portada" };
  // Una imagen no es una página, cuelgue de donde cuelgue (plan §2 F).
  if (IMAGENES_DE_METADATOS.has(resto[resto.length - 1]!)) return { idioma, clase: "otra" };
  if (resto[0] === "dashboard") return { idioma, clase: "cuenta" };
  if (CUENTA_EXACTAS.has(ruta)) return { idioma, clase: "cuenta" };
  if (resto[0] === "invitacion" && resto.length === 2) return { idioma, clase: "cuenta" };
  // UnTwice for Startups: el formulario del enlace privado de una comunidad
  // (con la consola encendida). Es de la app, como la invitación.
  if (resto[0] === "startups" && resto[1] === "solicitar" && resto.length === 3) return { idioma, clase: "cuenta" };
  if (PUBLICAS_EXACTAS.has(ruta)) return { idioma, clase: "publica" };
  if (resto[0] === "guides" && resto.length === 2) return { idioma, clase: "publica" };
  return { idioma, clase: "otra" };
}

/**
 * La ruta como la compara `clasificar` (ver arriba): descodificada entera,
 * partida en segmentos en minúsculas y con el idioma, si lo lleva, aparte.
 * `resto: null` si no se puede descodificar o esconde `.` o `..`.
 */
function leerRuta(pathname: string): { idioma: string | null; resto: string[] | null } {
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
  if (texto === null || resto.some((s) => s === "." || s === "..")) return { idioma, resto: null };
  return { idioma, resto };
}

// ─── Fase 4 · las páginas públicas se mudan a untwice.com (plan v2, §3.4) ────

/**
 * Los idiomas en que untwice.com tiene las gemelas de las páginas públicas.
 * Comprobado con GET el 11-12-2026: /{en,es,ca,fr}/ y sus how-it-works/,
 * benchmarks/, guides/, las 7 guías, paper/, kit/, pricing/, privacy/ y
 * migrate-to-0.5 dan 200 (las guías, desde UnTwice #17); /de/ da 404. El
 * 15-12-2026, también sus startups/, partners/, repeat-check/ y legal/ (W3).
 * Los otros ocho idiomas de la app (de, id, it, nl, pl, pt, tr, vi) van a la
 * inglesa (plan §3.3).
 */
export const IDIOMAS_DE_LAS_GEMELAS: readonly string[] = ["en", "es", "ca", "fr"];

/**
 * LA TABLA DE LA FASE 4 (plan §3.4), la única: cada página pública de la app
 * (su ruta sin idioma, en minúsculas, como la deja `clasificar`; "" es la
 * portada y "guides/*", cada guía) → su gemela en untwice.com, detrás de
 * `/{idioma}/`. Con barra final, que es como sirve untwice.com (sin ella
 * responde un 308 más), salvo la guía de migración: untwice.com la sirve SIN
 * barra y con ella responde 308 hacia la de sin barra (GET, 11-12-2026). Sin
 * idioma, la misma cola SIN `/{idioma}/` (abajo, «SIN IDIOMA»). Además de
 * estas, los dos FICHEROS DE LA RAÍZ de abajo.
 *
 * /pricing y /privacy ESTÁN, como todas. Decisión del CEO del 11-12-2026: «no
 * dejes nada, lo quiero todo migrado y totalmente controlado». Sus gemelas de
 * untwice.com (/{en,es,ca,fr}/pricing/ y /privacy/, UnTwice #15) dicen lo
 * mismo en lo sustancial (precios, condiciones y la línea de titularidad con
 * el EIN; privacidad añade las cookies de untwice.com y app.untwice.com), y
 * /pricing/ y /privacy/ sin idioma eligen el idioma allí (GET, 11-12-2026).
 *
 * Que una página esté aquí y no en `ESPERAN_A_SU_GEMELA` la muda.
 */
const GEMELAS: ReadonlyMap<string, string> = new Map([
  ["", ""],
  ["how-it-works", "how-it-works/"],
  ["pricing", "pricing/"],
  ["privacy", "privacy/"],
  ["benchmarks", "benchmarks/"],
  ["guides", "guides/"],
  ["guides/*", "guides/*/"],
  ["paper", "paper/"],
  ["migrate-to-0.5", "migrate-to-0.5"],
  ["kit", "kit/"],
  // Las que solo existen en untwice.com (`SOLO_EN_EL_SITIO_PUBLICO`, W3).
  ["startups", "startups/"],
  ["partners", "partners/"],
  ["repeat-check", "repeat-check/"],
  ["legal", "legal/"],
]);

/*
 * SIN IDIOMA, ELIGE untwice.com. Una ruta de la tabla SIN idioma (`/`,
 * `/how-it-works`, `/guides/<guía>`, `/migrate-to-0.5`…) va a su gemela SIN
 * idioma de untwice.com (https://untwice.com/how-it-works/,
 * https://untwice.com/guides/<guía>/, https://untwice.com/migrate-to-0.5…),
 * y no a la inglesa: allí untwice.com elige el idioma (por `Accept-Language`)
 * y cada cual acaba en el suyo. El 308 de un día sigue dependiendo SOLO de la
 * URL, así que se puede guardar.
 *
 * DEPENDE DE untwice.com, Y SE PUBLICA DESPUÉS. Con GET el 11-12-2026, solo
 * la portada, /pricing/ y /privacy/ elegían el idioma allí (307 a /es/… con
 * `Accept-Language: es`); /how-it-works/, /guides/, las guías y
 * /migrate-to-0.5 daban 404, y /benchmarks/, /paper/ y /kit/ llevaban siempre
 * a /en/. Hasta este cambio, esas iban aquí a la inglesa. Que untwice.com elija
 * el idioma en TODA página sin idioma es la rama feat/sin-idioma-negocia de
 * UnTwice: este cambio no se publica antes que el suyo, o esas rutas
 * acabarían en un 404 (y cada navegador guardaría un día el 308 hacia él).
 * Lo comprueba desde fuera el paso (b) del vigilante (`sin_idioma`: el 308 de
 * un día hasta la gemela sin idioma, y `elige_idioma`: que allí
 * `Accept-Language: es` dé 307 a la española, que responde 200). ANTES DE
 * FUSIONAR, la mitad de untwice.com (`elige_idioma`, en cada gemela sin
 * idioma) tiene que pasar contra producción; el 11-12-2026 falla, y debe
 * fallar. La mitad de savings pasa en cuanto este cambio se despliega. Después,
 * si untwice.com dejara de elegir el idioma, llega su correo.
 */

/**
 * LO DE LA TABLA QUE ESPERA A SU GEMELA Y NO SE MUDA, Y POR QUÉ (página, o
 * fichero de la raíz con su `/` delante, → motivo). El plan (§3.4) muda las públicas «página a
 * página, y cada una solo cuando su gemela existe y conserva sus funciones», y
 * el CEO lo quiere todo así: «no dejes nada, lo quiero todo migrado y
 * totalmente controlado» (11-12-2026). Lo que espera aquí no se queda fuera
 * de la mudanza: se muda en cuanto su gemela está, quitando su fila.
 *
 * VACÍA DESDE EL 11-12-2026, CUANDO UnTwice #17 PUBLICÓ GUÍAS, PAPER,
 * MIGRACIÓN Y llms CON CANÓNICAS PROPIAS. Hasta ese día esperaban aquí el
 * índice de guías, las guías, el paper, la guía de migración y /llms*.txt.
 * Lo que se vio con GET ese día, ya con UnTwice #17 en producción: las 28
 * guías (/{en,es,ca,fr}/guides/{las 7}/) dan 200; guides/ y cada guía
 * declaran su canónica en untwice.com, en su idioma; paper/ y
 * migrate-to-0.5, en la edición inglesa de untwice.com
 * (untwice.com/en/paper/ y untwice.com/en/migrate-to-0.5); su sitemap lista
 * 66 URL, las guías y el paper entre ellas, y su llms.txt y su llms-full.txt
 * enlazan las 7 guías en untwice.com. Desde entonces se muda TODO lo de la
 * tabla, y app.untwice.com manda cada página pública a su gemela.
 *
 * EL MECANISMO SE QUEDA (y su prueba, en hosts-y-redirecciones.test.ts, con
 * una lista de ejemplo), para el día que haga falta devolver algo a savings.
 * Mientras algo esté aquí, para ello no cambia nada: savings lo sirve,
 * app.untwice.com lo manda allí (307, como desde la fase 1), el sitemap de
 * savings lo anuncia, sus canónicas vuelven a savings y sus enlaces son el
 * `Link` de siempre.
 *
 * PARA DEVOLVER ALGO A SAVINGS: su fila aquí, con el motivo comprobado con GET
 * y su fecha; la misma página en `ESPERAN` (o el fichero en
 * `FICHEROS_QUE_ESPERAN`) de hosts-y-redirecciones.test.ts, y su fila de la
 * muestra del vigilante (.github/workflows/vigilante.yml, paso (b)) de
 * `mudada` a `espera` (la función `espera` sigue allí, aunque hoy no la use
 * ninguna fila). La prueba de la muestra exige que diga lo mismo que esta
 * tabla: si se olvida un sitio, falla. Para mudarlo otra vez, lo
 * mismo al revés. El middleware, app.untwice.com, el sitemap, las canónicas
 * y los enlaces leen esta tabla.
 */
// Vacía desde el 11-12-2026, cuando UnTwice #17 publicó guías, paper, migración y llms con canónicas propias.
export const ESPERAN_A_SU_GEMELA: ReadonlyMap<string, string> = new Map<string, string>([]);

/**
 * Los ficheros de la raíz (sin idioma) que untwice.com sirve con el mismo
 * nombre, como las rutas EXACTAS de sus route handlers (app/llms.txt,
 * app/llms-full.txt). Los dos responden 200 allí y enlazan las 7 guías en
 * untwice.com (GET, 11-12-2026, con UnTwice #17 ya en producción): se mudan
 * como las páginas.
 */
export const FICHEROS_CON_GEMELA: ReadonlySet<string> = new Set(["/llms.txt", "/llms-full.txt"]);

/**
 * Las guías publicadas (app/[locale]/guides/lista.ts, la única lista). Solo
 * ellas se mudan: `/{L}/guides/{otra-cosa}` es el 404 de savings y se queda
 * ahí, en vez de mandarlo con un 308 de un día a un 404 de untwice.com. En
 * app.untwice.com, que no tiene guías, va con 307 al índice de guías de
 * untwice.com (`indiceDeGuiasParaUnaGuiaSinGemela`).
 */
const GUIAS_PUBLICADAS: ReadonlySet<string> = new Set(GUIAS.map((g) => g.slug));

/**
 * La caducidad del 308 de la fase 4: un día. Un 308 sin ella lo guarda el
 * navegador para siempre (es «permanente»), y entonces quitar la redirección
 * no devolvería a nadie a savings. Con `max-age=86400`, cada navegador la
 * olvida en 24 h (plan §3).
 */
export const CADUCIDAD_DE_LA_MUDANZA = "max-age=86400";

/**
 * ¿Es uno de esos ficheros, escrito como se escriba (`/LLMS.TXT`,
 * `/%6Clms.txt`: Next no los sirve, pero en savings van igual a su gemela)?
 * Su nombre de la lista (`/llms.txt`), o `null`. Para DECIDIR la mudanza.
 * Para dejarlo pasar hasta su handler, el middleware mira la ruta exacta
 * (`FICHEROS_CON_GEMELA.has`).
 */
function ficheroConGemela(pathname: string): string | null {
  const { idioma, resto } = leerRuta(pathname);
  const nombre = resto !== null && resto.length === 1 ? `/${resto[0]}` : null;
  return idioma === null && nombre !== null && FICHEROS_CON_GEMELA.has(nombre) ? nombre : null;
}

/**
 * LAS DIRECCIONES VIEJAS DE LA RAÍZ: rutas que ya no son nada y llevan a algo
 * de la raíz (ruta → `raiz`, lo que la sustituye, y el `codigo` con que lo
 * hacía next.config.mjs):
 *  - `/landing.html`: la landing estática de antes (public/landing.html), que
 *    se borró (era indexable, anunciaba el precio en dólares cuando Stripe
 *    cobra euros y llevaba el banco de pruebas MOCK antiguo). Su URL lleva a
 *    la landing buena para no romper enlaces de fuera y para que los
 *    buscadores pasen su historia a la nueva. Era un 301 y no un 308 (los dos
 *    son permanentes) porque el 301 lo entiende cualquier cliente viejo o
 *    comprobador de enlaces. Desde el 11-12-2026 ese motivo se abandona A
 *    PROPÓSITO en producción: en savings.bivelio.com y su copia es el 308 de
 *    un día de la mudanza (abajo), como todo lo que se muda: un solo salto, y
 *    la misma caducidad que deja deshacerla en 24 h. El 301 solo queda en
 *    desarrollo y en los previews. A `/` y no a `/es`: el idioma lo elige
 *    quien recibe la portada sin idioma.
 *  - `/.well-known/llms.txt` y `/.well-known/llms-full.txt` (auditoría SEO,
 *    2026-11-30): llmstxt.org los pone en la raíz, pero algunos comprobadores
 *    y agentes los buscan también ahí. Sin esto, next-intl los llevaba a
 *    `/en/.well-known/llms.txt`, un 404.
 *
 * Hasta este cambio (11-12-2026) eran las `redirects()` de next.config.mjs:
 * corren ANTES que el middleware y valen igual en todos los hosts. En savings.bivelio.com
 * eso eran DOS saltos (GET, 11-12-2026): `/landing.html` daba un 301 a `/` y
 * luego el 308 a untwice.com, y `/.well-known/llms.txt`, un 308 a `/llms.txt`
 * y luego el 308 a untwice.com; los primeros, sin la caducidad de un día de
 * la fase 4 (`Cache-Control: public, max-age=0, must-revalidate`). Ahora los
 * decide `decidir`, que es quien conoce el host:
 *  - en savings.bivelio.com y su copia, UN 308 de un día a la gemela de
 *    `raiz` (`gemelaEnElSitioPublico`): `/landing.html` →
 *    https://untwice.com/ (la portada sin idioma: elige untwice.com), y los
 *    de `.well-known`, a https://untwice.com/llms.txt y /llms-full.txt;
 *  - en app.untwice.com, a la misma gemela con 307, como las páginas
 *    públicas y /llms*.txt de ese host (si volviera a esperar a su gemela, a
 *    `raiz` en savings.bivelio.com);
 *  - en los demás hosts (desarrollo, previews), y en savings si la gemela
 *    volviera a esperar, lo de siempre: a `raiz` en el mismo host, con
 *    `codigo`.
 * Se reconocen como las demás (`leerRuta`: mayúsculas, `%`), y la consulta
 * se conserva entera.
 */
export const DIRECCIONES_VIEJAS: ReadonlyMap<string, { raiz: string; codigo: 301 | 308 }> = new Map([
  ["/landing.html", { raiz: "/", codigo: 301 }],
  ["/.well-known/llms.txt", { raiz: "/llms.txt", codigo: 308 }],
  ["/.well-known/llms-full.txt", { raiz: "/llms-full.txt", codigo: 308 }],
]);

/** La fila de `DIRECCIONES_VIEJAS` de una ruta, escrita como se escriba; `null` si no es ninguna. */
function direccionVieja(pathname: string): { raiz: string; codigo: 301 | 308 } | null {
  const { idioma, resto } = leerRuta(pathname);
  if (idioma !== null || resto === null) return null;
  return DIRECCIONES_VIEJAS.get(`/${resto.join("/")}`) ?? null;
}

/**
 * La fila de `GEMELAS` que le toca a una ruta (`pagina`) y su gemela en
 * untwice.com, sin la consulta; `null` si no está en la tabla. El destino se
 * ESCRIBE de nuevo (idioma, minúsculas y barra final de untwice.com), no se
 * copia: el idioma es el mismo si untwice.com lo tiene y, si no, el inglés.
 * Sin idioma, la gemela sin idioma (arriba, «SIN IDIOMA»). Una guía, solo si
 * es una de las publicadas (`GUIAS_PUBLICADAS`).
 */
function filaDeLaMudanza(pathname: string): { pagina: string; gemela: string } | null {
  const { idioma, clase } = clasificar(pathname);
  if (clase !== "portada" && clase !== "publica") return null;
  const resto = leerRuta(pathname).resto!;
  const guia = resto[0] === "guides" && resto.length === 2 ? resto[1]! : null;
  if (guia !== null && !GUIAS_PUBLICADAS.has(guia)) return null;
  const pagina = guia === null ? resto.join("/") : "guides/*";
  const cola = GEMELAS.get(pagina);
  if (cola === undefined) return null;
  const destino = guia === null ? cola : cola.replace("*", () => guia);
  const delante = idioma === null ? "" : `${idiomaDeLaGemela(idioma)}/`;
  return { pagina, gemela: `https://${HOST_SITIO_PUBLICO}/${delante}${destino}` };
}

/**
 * LA GEMELA DE UNA PÁGINA PÚBLICA O DE UN FICHERO DE LA RAÍZ EN untwice.com
 * (fase 4), con la consulta entera; `null` si la ruta no se muda: no está en
 * la tabla o espera a su gemela (`esperan`, por defecto `ESPERAN_A_SU_GEMELA`;
 * las pruebas pasan un conjunto vacío para fijar el destino de todas). Decide
 * como `clasificar` (mayúsculas, `%`, `%2F`…), así que una imagen
 * `opengraph-image` o `twitter-image` nunca se muda (las incrustan los README
 * de npm y PyPI), ni nada de la API.
 */
export function gemelaEnElSitioPublico(pathname: string, search: string, esperan: { has(pagina: string): boolean } = ESPERAN_A_SU_GEMELA): string | null {
  const fichero = ficheroConGemela(pathname);
  if (fichero !== null) return esperan.has(fichero) ? null : `https://${HOST_SITIO_PUBLICO}${fichero}${search}`;
  const fila = filaDeLaMudanza(pathname);
  return fila === null || esperan.has(fila.pagina) ? null : fila.gemela + search;
}

/**
 * EN app.untwice.com, UNA GUÍA QUE NO ESTÁ PUBLICADA (`/{L}/guides/<otra-cosa>`,
 * app-H10, auditoría del 15-12-2026): el índice de guías de untwice.com en su
 * idioma (la gemela de `/{L}/guides`: en, es, ca y fr a la suya, los demás a la
 * inglesa; sin idioma, el índice sin idioma, que elige el idioma allí), con la
 * consulta. Hasta este cambio iba con 307 a la misma ruta de
 * savings.bivelio.com, que da su 404: un salto a un dominio que se retira para
 * acabar en nada (GET, 15-12-2026: /es/guides/no-existe y
 * /es/guides/primeros-pasos). Así lo hace también untwice.com con su guía no
 * publicada (/guias/primeros-pasos/ → /{L}/guides/).
 *
 * `null` si la ruta no es una guía sin gemela (cualquier otra pública tiene
 * fila en `GEMELAS`) o si el índice volviera a esperar a su gemela: entonces,
 * lo de siempre (la misma ruta de savings). En savings.bivelio.com y su copia
 * no cambia nada: la guía que no existe es su 404, sin el 308 de un día.
 */
function indiceDeGuiasParaUnaGuiaSinGemela(pathname: string, idioma: string | null, search: string, esperan: { has(pagina: string): boolean }): string | null {
  const resto = leerRuta(pathname).resto;
  if (resto === null || resto.length !== 2 || resto[0] !== "guides" || filaDeLaMudanza(pathname) !== null) return null;
  return gemelaEnElSitioPublico(idioma ? `/${idioma}/guides` : "/guides", search, esperan);
}

/** El idioma de la gemela: el mismo si untwice.com lo tiene; si no, o sin idioma, el inglés. */
function idiomaDeLaGemela(idioma: string | null | undefined): string {
  return idioma && IDIOMAS_DE_LAS_GEMELAS.includes(idioma) ? idioma : "en";
}

/** La portada de untwice.com en un idioma: la suya si la tiene (en, es, ca, fr); si no, la inglesa. */
function portadaDeLaGemela(idioma: string | null | undefined): string {
  return `https://${HOST_SITIO_PUBLICO}/${idiomaDeLaGemela(idioma)}/`;
}

/** Adónde lleva la portada de app.untwice.com: al panel con sesión, al acceso sin ella. */
export type PaginaDeEntrada = "dashboard" | "login";

export type Decision =
  | { tipo: "servir" }
  /** 307, sin caché: «ahora está allí». */
  | { tipo: "redirigir"; destino: string }
  /** Fase 4: 308 con `Cache-Control: CADUCIDAD_DE_LA_MUDANZA` (un día): «se ha mudado». */
  | { tipo: "mudada"; destino: string }
  /** `/` en app.untwice.com: next-intl elige el idioma y se va a SU `pagina`. */
  | { tipo: "portada-de-app-sin-idioma"; pagina: PaginaDeEntrada }
  /**
   * Una dirección vieja de la raíz (`DIRECCIONES_VIEJAS`) donde no se muda: a
   * `destino` (ruta y consulta) en el MISMO host, con su `codigo` de siempre.
   */
  | { tipo: "direccion-vieja"; destino: string; codigo: 301 | 308 };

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
  /**
   * Las páginas de la tabla que esperan a su gemela; por defecto,
   * `ESPERAN_A_SU_GEMELA`. El middleware usa siempre esa: el parámetro existe
   * para que la prueba del mecanismo lo ejerza aunque hoy la lista esté vacía.
   */
  esperan?: { has(pagina: string): boolean };
};

export function decidir({
  host,
  pathname,
  search,
  cuentasEnApp = cuentasEnAppUntwice(),
  conSesion = false,
  idiomaElegido = null,
  esperan = ESPERAN_A_SU_GEMELA,
}: Peticion): Decision {
  const h = hostDe(host);

  // Las direcciones viejas de la raíz, directas a la gemela de lo que
  // sustituyen: un salto y no dos (ver `DIRECCIONES_VIEJAS`).
  const vieja = direccionVieja(pathname);
  if (vieja !== null) {
    const gemela = gemelaEnElSitioPublico(vieja.raiz, search, esperan);
    if (h === HOST_APP) return { tipo: "redirigir", destino: gemela ?? `https://${HOST_SAVINGS}${vieja.raiz}${search}` };
    if (gemela && (h === HOST_SAVINGS || h === HOST_COPIA_VERCEL)) return { tipo: "mudada", destino: gemela };
    return { tipo: "direccion-vieja", destino: `${vieja.raiz}${search}`, codigo: vieja.codigo };
  }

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
    // Las públicas, a donde vivan: las que se han mudado (fase 4: desde el
    // 11-12-2026, todas, /pricing y /privacy incluidas), directas a su gemela
    // de untwice.com (sin pasar por savings: un salto). Una guía que no está
    // publicada, al índice de guías (`indiceDeGuiasParaUnaGuiaSinGemela`). Lo
    // que volviera a esperar a su gemela (`ESPERAN_A_SU_GEMELA`, hoy vacía), a
    // la misma ruta de savings, como desde la fase 1. Con 307 en todos los
    // casos (plan §3.2): este host no se indexa y nada se guarda.
    if (clase === "publica") {
      const destino =
        gemelaEnElSitioPublico(pathname, search, esperan) ??
        indiceDeGuiasParaUnaGuiaSinGemela(pathname, idioma, search, esperan) ??
        `https://${HOST_SAVINGS}${pathname}${search}`;
      return { tipo: "redirigir", destino };
    }
    // /llms.txt y /llms-full.txt, igual y también con 307: a los de
    // untwice.com (si volvieran a esperar a su gemela, a los de savings).
    const fichero = ficheroConGemela(pathname);
    if (fichero !== null) {
      return { tipo: "redirigir", destino: gemelaEnElSitioPublico(pathname, search, esperan) ?? `https://${HOST_SAVINGS}${fichero}${search}` };
    }
    return { tipo: "servir" };
  }

  if (h === HOST_SAVINGS || h === HOST_COPIA_VERCEL) {
    // Fase 4: las públicas cuya gemela de untwice.com ya está lista, con 308 de un día.
    const gemela = gemelaEnElSitioPublico(pathname, search, esperan);
    if (gemela) return { tipo: "mudada", destino: gemela };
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
  /**
   * Un `<a>` normal al sitio público (`href` completo): la portada o una página
   * pública que se ha mudado a untwice.com, directa a su gemela, sin pasar por
   * ninguna redirección (`enlaceAlSitioPublico`). `pestanaNueva`: se abre en
   * otra pestaña.
   */
  | { tipo: "fuera"; href: string; pestanaNueva: boolean };

/** La ruta de un `href` sin su `?consulta` ni su `#ancla`, o `null` si no es una ruta interna. */
function rutaDelEnlace(ruta: string): string | null {
  if (!ruta.startsWith("/") || ruta.startsWith("//")) return null;
  const corte = ruta.search(/[?#]/);
  return corte === -1 ? ruta : ruta.slice(0, corte);
}

/**
 * ADÓNDE LLEVA EN untwice.com UN ENLACE INTERNO DE LA APP a la portada o a una
 * página pública (`/`, `/#sdk-install`, `/pricing#oferta`, `/kit?x=1`), en un
 * idioma: a su gemela (`gemelaEnElSitioPublico`, la tabla de la fase 4), en
 * ese idioma si untwice.com lo tiene (en, es, ca, fr) y si no en inglés, con
 * la consulta y el ancla del enlace. Los ficheros de la raíz (`/llms.txt`), al
 * suyo. `null` si la ruta no está mudada: una página de cuenta, la API, una
 * guía que no existe o lo que espere a su gemela (`ESPERAN_A_SU_GEMELA`).
 *
 * Es la URL FINAL, sin saltos: un enlace relativo (`/es/#sdk-install`) en
 * app.untwice.com acababa en el acceso (allí la portada lleva al login) y, en
 * savings.bivelio.com, en un 308. Las anclas existen en untwice.com (GET,
 * 11-12-2026): #sdk-install, #offers, #measured y #pricing en la portada,
 * #oferta y #commission en /pricing/, #website en /privacy/, #skill,
 * #install-sdk, #install-gateway, #verify, #ledgers y #explica en
 * /how-it-works/, y #gateway-ttl y #compat en /benchmarks/.
 */
export function enlaceAlSitioPublico(ruta: string, idioma: string, esperan: { has(pagina: string): boolean } = ESPERAN_A_SU_GEMELA): string | null {
  const pathname = rutaDelEnlace(ruta);
  if (pathname === null) return null;
  const cola = ruta.slice(pathname.length);
  const almohadilla = cola.indexOf("#");
  const search = almohadilla === -1 ? cola : cola.slice(0, almohadilla);
  const ancla = almohadilla === -1 ? "" : cola.slice(almohadilla);
  const conIdioma = ficheroConGemela(pathname) !== null ? pathname : `/${idiomaDeLaGemela(idioma)}${pathname === "/" ? "" : pathname}`;
  const gemela = gemelaEnElSitioPublico(conIdioma, search, esperan);
  return gemela === null ? null : gemela + ancla;
}

/**
 * QUÉ HACER CON UN ENLACE INTERNO CUANDO LA PÁGINA SE VE EN app.untwice.com
 * (lo aplica `i18n/Enlace.tsx`, y solo en ese host). `ruta` es el `href` del
 * `Link` de la app, sin idioma (`/`, `/#offers`, `/pricing#oferta`).
 *
 *  - A la portada (logo, «Volver al inicio», «Producto»…): ese host no tiene
 *    portada, así que sale al sitio público, `https://untwice.com/{L}/`, con su
 *    `#ancla` si la lleva: en, es, ca y fr a la suya; los demás idiomas, a la
 *    inglesa (`IDIOMAS_DE_LAS_GEMELAS`).
 *  - A una página pública: se sirve en otro host. Desde el 11-12-2026 el
 *    enlace va DIRECTO a su gemela de untwice.com (`enlaceAlSitioPublico`),
 *    sin el 307 de `decidir`: el mismo destino, decidido con la misma tabla y
 *    sin salto. Si no tuviera gemela (una guía que no existe, o algo que
 *    volviera a esperarla), un `<a>` a la misma ruta, que el 307 lleva.
 *    Nunca el `Link` de Next: la pediría con `fetch` —al precargarla y otra
 *    vez al pulsar—, ese `fetch` acaba en otro origen y la CSP (`connect-src`)
 *    lo bloquea: un error en la consola por enlace.
 *    Y EN OTRA PESTAÑA (AUTH-M1): la sesión vive en este host y no en
 *    untwice.com ni en savings.bivelio.com. Quien mira «condiciones» junto al
 *    botón de pagar no debe salir de la pestaña donde ha entrado.
 */
export function enlaceEnElHostDeCuentas(ruta: string, idioma: string): TratoDelEnlace {
  const pathname = rutaDelEnlace(ruta);
  if (pathname === null) return { tipo: "igual" };
  const { clase } = clasificar(pathname);
  if (clase === "portada") {
    // La portada sale siempre, aunque algún día esperase a su gemela: aquí no hay otra.
    const href = enlaceAlSitioPublico(ruta, idioma) ?? portadaDeLaGemela(idioma) + ruta.slice(pathname.length);
    return { tipo: "fuera", href, pestanaNueva: false };
  }
  if (clase !== "publica") return { tipo: "igual" };
  const gemela = enlaceAlSitioPublico(ruta, idioma);
  return gemela === null ? { tipo: "sin-next", origen: "", pestanaNueva: true } : { tipo: "fuera", href: gemela, pestanaNueva: true };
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
 * Con la 3A APAGADA, nada para las de cuenta: el `Link` de siempre (las de la
 * fase 4, abajo, sí cambian).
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
 *
 * FASE 4, SIN INTERRUPTOR: un enlace a la portada o a una página que ya se ha
 * mudado a untwice.com (desde el 11-12-2026, todas las públicas; lo que
 * volviera a esperar a su gemela seguiría con el `Link`) es SIEMPRE un `<a>`
 * normal DIRECTO a su gemela de untwice.com (`enlaceAlSitioPublico`), en la
 * misma pestaña. Directo, y no a la misma ruta de este host (como hasta el
 * 11-12-2026), por las páginas de cuenta: son estáticas, el servidor las pinta
 * SIN saber el host (`useHost` vale `null`) y ese primer HTML es el que se ve
 * en app.untwice.com hasta que hidrata (o siempre, sin JavaScript). Con la
 * ruta relativa, «Instala el motor open source sin cuenta» del alta
 * (`/es/#sdk-install`) acababa en el acceso. Y en savings, el `Link` de Next
 * la precargaría con `fetch`, recibiría el 308 a untwice.com y la CSP lo
 * bloquearía (un error en la consola por enlace). En desarrollo y en los
 * previews, esos enlaces salen también a untwice.com: la página de aquí ya no
 * es la que se publica.
 */
export function enlaceFueraDelHostDeCuentas(
  ruta: string,
  idioma: string,
  host: string | null | undefined,
  cuentasEnApp: boolean = cuentasEnAppUntwice(),
): TratoDelEnlace {
  const pathname = rutaDelEnlace(ruta);
  const gemela = pathname === null ? null : enlaceAlSitioPublico(ruta, idioma);
  if (gemela !== null) return { tipo: "fuera", href: gemela, pestanaNueva: false };
  if (!cuentasEnApp) return { tipo: "igual" };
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
  return hostDe(host) === HOST_APP ? enlaceEnElHostDeCuentas(ruta, idioma) : enlaceFueraDelHostDeCuentas(ruta, idioma, host, cuentasEnApp);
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
