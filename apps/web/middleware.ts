import createMiddleware from "next-intl/middleware";
import { NextResponse, type NextRequest } from "next/server";

import { routing } from "./i18n/routing";
import { noExiste } from "./lib/api/respuestas";
import { conDestino } from "./lib/auth/destino";
import { CADUCIDAD_DE_LA_MUDANZA, FICHEROS_CON_GEMELA, HOST_APP, clasificar, decidir, hayCookieDeSesion } from "./lib/hosts/reglas";
import { RUTA_INTERNA_DEL_CONECTOR, decidirEnElHostDelConector, esElHostDelConector } from "./lib/mcp/host";
import { COOKIE_DE_SESION } from "./lib/supabase/env";

// next-intl locale negotiation + bare→/<idioma> redirects (respaldo: /en). This middleware imports NO
// Supabase code, so it stays Edge-safe (the reason the app previously shipped
// without middleware was @supabase/ssr pulling realtime-js/ws into the Edge
// bundle — not a problem here).
const intl = createMiddleware(routing);

// TOPE DEL `Accept-Language` (GHSA-xg96-vg5r-gpm6). next-intl compara cada
// idioma de la cabecera con los nuestros en TODA petición sin la cookie
// NEXT_LOCALE, también en las rutas que ya traen idioma, y cualquiera puede
// mandarla sin cuenta. Con next-intl 4.13.2, 14 KB de cabecera ocupaban el
// servidor 4 s o más (medido en local); la versión arreglada lo deja en decenas
// de ms, pero sigue creciendo con el largo. Por eso se corta antes de que la
// lea. Nuestros doce idiomas, con región y `q`, caben en unos 140 caracteres, y los
// preferidos van primero: lo que se pierde es la cola.
const TOPE_DE_ACCEPT_LANGUAGE = 500;

function conIdiomasAcotados(peticion: NextRequest): NextRequest {
  const pedidos = peticion.headers.get("accept-language");
  if (pedidos && pedidos.length > TOPE_DE_ACCEPT_LANGUAGE) {
    const corte = pedidos.slice(0, TOPE_DE_ACCEPT_LANGUAGE);
    // Por la última coma, para no dejar una etiqueta a medias (sin comas, nada).
    peticion.headers.set("accept-language", corte.slice(0, Math.max(0, corte.lastIndexOf(","))));
  }
  return peticion;
}

// La guardia del panel no ve la URL pedida: se la damos en una cabecera de
// petición (lib/auth/destino.ts), que next-intl reenvía a la página. Así, sin
// sesión, el usuario vuelve tras el acceso a la URL exacta —con su consulta— y
// no a /dashboard a secas.
//
// QUÉ HOST SIRVE QUÉ (lib/hosts/reglas.ts). En savings.bivelio.com, con el
// interruptor de la fase 3A apagado (lo está por defecto), `decidir` responde
// siempre «servir» y esto es lo de antes. En app.untwice.com la portada lleva
// al acceso (o al panel, si hay cookie de sesión: solo se mira su NOMBRE, sin
// Supabase), y las páginas públicas y /llms*.txt a su gemela de untwice.com,
// con 307 (lo que volviera a esperar a su gemela, a savings.bivelio.com).
// Con la 3A, una ruta de cuenta sin idioma se lleva a app.untwice.com el de la
// cookie NEXT_LOCALE (esa cookie es de cada host: allí no existe).
//
// FASE 4 (sin interruptor): en savings.bivelio.com y en su copia de Vercel, las
// páginas públicas (/pricing y /privacy incluidas) y /llms*.txt responden 308
// hacia su gemela de untwice.com con `Cache-Control: max-age=86400`, para que
// el navegador la olvide en un día si hay que deshacerla. Todo, desde el
// 11-12-2026: ese día UnTwice #17 publicó las guías, el paper, la migración y
// /llms*.txt en untwice.com, y la lista de lo que espera a su gemela
// (`ESPERAN_A_SU_GEMELA`), que se seguiría sirviendo aquí, quedó vacía. Una
// ruta sin idioma va a la gemela sin idioma (allí elige untwice.com), y
// /landing.html y /.well-known/llms*.txt, que antes daban un salto más en
// next.config.mjs, van directos a la gemela de lo que sustituyen
// (`DIRECCIONES_VIEJAS`).
export default function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  // mcp.untwice.com (fase 5A) sirve SOLO el conector MCP público: `/mcp` se
  // reescribe a /api/mcp, `/` lleva a untwice.com y lo demás es el 404 de la
  // API (lib/mcp/host.ts). Va lo primero: en ese host no hay idiomas, cuentas
  // ni páginas. El segundo `matcher` de abajo hace que el middleware vea ahí
  // TODA ruta, también /api/, /auth/ y /licenses/.
  if (esElHostDelConector(request.headers.get("host"))) {
    const delConector = decidirEnElHostDelConector(pathname);
    if (delConector.tipo === "conector") return NextResponse.rewrite(new URL(RUTA_INTERNA_DEL_CONECTOR, request.url));
    if (delConector.tipo === "portada") return NextResponse.redirect(delConector.destino, 307);
    return noExiste();
  }
  const conSesion = hayCookieDeSesion(
    request.cookies.getAll().map((c) => c.name),
    COOKIE_DE_SESION,
  );
  const decision = decidir({
    host: request.headers.get("host"),
    pathname,
    search,
    conSesion,
    idiomaElegido: request.cookies.get("NEXT_LOCALE")?.value ?? null,
  });
  if (decision.tipo === "mudada") {
    const mudanza = NextResponse.redirect(decision.destino, 308);
    mudanza.headers.set("Cache-Control", CADUCIDAD_DE_LA_MUDANZA);
    return mudanza;
  }
  if (decision.tipo === "redirigir") return NextResponse.redirect(decision.destino, 307);
  // /landing.html y /.well-known/llms*.txt donde no se mudan (desarrollo,
  // previews): lo de siempre, en el mismo host.
  if (decision.tipo === "direccion-vieja") return NextResponse.redirect(new URL(decision.destino, request.url), decision.codigo);
  // /llms.txt y /llms-full.txt pasan por aquí solo para poder mudarse; donde
  // se sirven (en desarrollo y en los previews; en savings, solo si volvieran
  // a esperar a su gemela), se sirven tal cual (next-intl los llevaría a
  // /en/… y a la 404).
  // Solo la ruta EXACTA, que es la única que llega a su handler: `/LLMS.TXT` o
  // `/%6Clms.txt` acabarían en [locale] con un 500; con next-intl, en la 404.
  if (FICHEROS_CON_GEMELA.has(pathname)) return NextResponse.next();

  const respuesta = intl(conIdiomasAcotados(conDestino(request)));
  if (decision.tipo === "portada-de-app-sin-idioma") {
    // `/` en app.untwice.com: next-intl ya ha elegido idioma (cookie, cabecera
    // o respaldo) y manda a `/<idioma>`. Se le añade el acceso o el panel, en
    // un solo salto.
    const elegido = respuesta.headers.get("location");
    const { idioma } = clasificar(elegido ? new URL(elegido, request.url).pathname : "/");
    respuesta.headers.set("location", `https://${HOST_APP}/${idioma ?? routing.defaultLocale}/${decision.pagina}${search}`);
  }
  return respuesta;
}

export const config = {
  // Corre en TODA ruta salvo las que no son páginas: los route handlers sin
  // idioma (api/, auth/, licenses/, y benchmarks/data/, que sirve los informes
  // `.json` del banco), lo interno de Next y Vercel, las carpetas
  // y ficheros de `public/` y los ficheros de metadatos de la raíz.
  //
  // POR QUÉ NO «cualquier ruta con un punto», que era la regla anterior (la que
  // recomienda next-intl): una URL con punto que NO es un fichero —`/foo.png`,
  // `/apple-touch-icon-120x120.png`, `/migrate-to-0.5`— se saltaba el middleware, nadie le
  // negociaba idioma y `[locale]` la recibía como si «foo.png» fuera un idioma.
  // El layout llama a `notFound()`, pero la página se pinta a la vez y
  // `Intl.NumberFormat("foo.png")` revienta: 500 en vez de 404. Lo mismo con
  // los prefijos sin barra (`/authors` caía en `auth`, `/apiary` en `api`).
  //
  // Ahora se enumera lo que de verdad es un fichero. Todo lo demás pasa por
  // next-intl, que lo lleva a `/<idioma>/…` y allí lo atrapa la 404 propia.
  // Si se añade algo a la raíz de `public/`, hay que añadirlo aquí:
  // middleware-matcher.test.ts lo comprueba leyendo la carpeta.
  //
  // `llms.txt` y `llms-full.txt` son route handlers de la raíz (app/llms.txt,
  // app/llms-full.txt) generados al construir. Desde la fase 4 SÍ pasan por el
  // middleware: en savings.bivelio.com y su copia se mudan a los de untwice.com
  // (un 308 que el propio handler no puede dar, porque es estático y el mismo
  // en todos los hosts), y en app.untwice.com van allí con 307. En los demás
  // hosts (desarrollo, previews) y si volvieran a esperar a su gemela
  // (`ESPERAN_A_SU_GEMELA`, vacía desde el 11-12-2026), el middleware los
  // deja pasar sin tocarlos (`FICHEROS_CON_GEMELA`, solo la ruta exacta); en
  // ese caso, en app.untwice.com irían, con 307, a los de savings. Ahí,
  // `/llms.txt/loquesea` y `/LLMS.TXT` siguen yendo a next-intl y a la 404
  // propia.
  //
  // `/landing.html` y `/.well-known/llms*.txt` (`DIRECCIONES_VIEJAS`) también
  // pasan por él, y no deben excluirse: desde el 11-12-2026 es él quien los
  // lleva a su sitio (antes, `redirects()` de next.config.mjs).
  //
  // `favicon.ico` (public/) existe desde la auditoría SEO del 2026-11-30: Bing,
  // las vistas previas de enlaces y muchos asistentes lo piden en la raíz sin
  // leer el <head>, y antes recibían un 307 a /en/favicon.ico, que es un 404.
  //
  // `apple-touch-icon.png` y `apple-touch-icon-precomposed.png` (public/), desde
  // la auditoría final del 12-12-2026: iOS, Safari y los lectores de enlaces los
  // piden en la raíz sin leer el <head>, y recibían un 307 a /en/… y un 404. Son
  // el icono de Apple de UnTwice (public/brand/untwice-apple-touch-icon.png,
  // los mismos bytes: app/iconos-untwice.test.ts), servidos tal cual en los
  // tres hosts.
  //
  // EL SEGUNDO, SOLO EN mcp.untwice.com (fase 5A, lib/mcp/host.ts): ahí el
  // middleware ve TODA ruta, también las que el primero deja fuera, para que
  // ese host no sirva nada más que el conector (ni la API de licencias, ni
  // /auth/, ni los ficheros). Next compara `has` de tipo host como expresión
  // regular anclada, sin puerto y en minúsculas. En los demás hosts no cambia
  // nada: el primero sigue siendo el único que casa.
  matcher: [
    "/((?!(?:api|auth|licenses|benchmarks/data|_next|_vercel|brand|correo|data|fonts|measure|papers|vendor|videos)/|(?:robots\\.txt|sitemap\\.xml|favicon\\.ico|apple-touch-icon\\.png|apple-touch-icon-precomposed\\.png|logo-bivelio\\.png|nvidia-inception-program\\.svg)$).*)",
    { source: "/:path*", has: [{ type: "host", value: "mcp\\.untwice\\.com" }] },
  ],
};
