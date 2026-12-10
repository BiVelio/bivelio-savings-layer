import createMiddleware from "next-intl/middleware";
import { NextResponse, type NextRequest } from "next/server";

import { routing } from "./i18n/routing";
import { conDestino } from "./lib/auth/destino";
import { HOST_APP, clasificar, decidir, hayCookieDeSesion } from "./lib/hosts/reglas";
import { COOKIE_DE_SESION } from "./lib/supabase/env";

// next-intl locale negotiation + bare→/<idioma> redirects (respaldo: /en). This middleware imports NO
// Supabase code, so it stays Edge-safe (the reason the app previously shipped
// without middleware was @supabase/ssr pulling realtime-js/ws into the Edge
// bundle — not a problem here).
const intl = createMiddleware(routing);

// La guardia del panel no ve la URL pedida: se la damos en una cabecera de
// petición (lib/auth/destino.ts), que next-intl reenvía a la página. Así, sin
// sesión, el usuario vuelve tras el acceso a la URL exacta —con su consulta— y
// no a /dashboard a secas.
//
// QUÉ HOST SIRVE QUÉ (lib/hosts/reglas.ts). En savings.bivelio.com, con el
// interruptor de la fase 3A apagado (lo está por defecto), `decidir` responde
// siempre «servir» y esto es lo de antes. En app.untwice.com la portada lleva
// al acceso (o al panel, si hay cookie de sesión: solo se mira su NOMBRE, sin
// Supabase) y las páginas públicas a savings.bivelio.com. Con la 3A, una ruta
// de cuenta sin idioma se lleva a app.untwice.com el de la cookie NEXT_LOCALE
// (esa cookie es de cada host: allí no existe).
export default function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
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
  if (decision.tipo === "redirigir") return NextResponse.redirect(decision.destino, 307);

  const respuesta = intl(conDestino(request));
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
  // `/apple-touch-icon.png`, `/migrate-to-0.5`— se saltaba el middleware, nadie le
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
  // app/llms-full.txt) y se excluyen por su ruta EXACTA, no como prefijo: así
  // `/llms.txt/loquesea` sigue pasando por next-intl y acaba en la 404 propia.
  //
  // `favicon.ico` (public/) existe desde la auditoría SEO del 2026-11-30: Bing,
  // las vistas previas de enlaces y muchos asistentes lo piden en la raíz sin
  // leer el <head>, y antes recibían un 307 a /en/favicon.ico, que es un 404.
  matcher: [
    "/((?!(?:api|auth|licenses|benchmarks/data|_next|_vercel|brand|correo|data|fonts|measure|papers|vendor|videos)/|(?:robots\\.txt|sitemap\\.xml|llms\\.txt|llms-full\\.txt|favicon\\.ico|logo-bivelio\\.png|nvidia-inception-program\\.svg)$).*)",
  ],
};
