import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./i18n/request.ts");

/** @type {import('next').NextConfig} */

// CSP for the whole surface. Las páginas de Next necesitan su script de hidratación
// y estilos inline.
//
// NOTA: `'unsafe-inline'` se justificaba antes por la landing ESTÁTICA
// (public/landing.html), que ya no existe. Sigue haciendo falta por el runtime de
// Next, pero conviene revisar si puede estrecharse — no en este cambio.
//
// `connect-src` SE DERIVA de NEXT_PUBLIC_SUPABASE_URL, no se escribe a mano.
// Antes listaba dos hosts fijos (el proyecto canónico y el dominio propio
// auth.bivelio.com) mientras el código leía el host de una variable de entorno:
// dos fuentes de verdad para el mismo dato. Cambiar la variable a un tercer host
// —o a cualquiera de los dos que no estuviera en la lista— rompía el login en
// silencio, y de la peor manera: el formulario se envía, la CSP bloquea el fetch,
// y el usuario ve un fallo genérico sin nada en el servidor.
//
// El login SÍ llama a Supabase desde el navegador (app/components/AuthForm.tsx es
// "use client" y hace signInWithPassword/signUp tras un import() dinámico). Ese
// import diferido es la razón de que un escaneo de los chunks de la portada no
// vea ninguna llamada a Supabase: el chunk que la contiene no se pide hasta que
// alguien envía el formulario. Quitar el host de connect-src rompería el acceso.
const supabaseOrigin = (() => {
  const raw = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!raw) return null;
  try {
    return new URL(raw).origin;
  } catch {
    throw new Error(`NEXT_PUBLIC_SUPABASE_URL no es una URL válida: ${raw}`);
  }
})();

// Sin la variable (desarrollo local, o un build de solo-marketing) se permiten
// los dos hosts conocidos de la identidad de BiVelio, que es lo que hacía antes.
// Con la variable puesta, la CSP se estrecha sola al host que de verdad se usa.
const authOrigins = supabaseOrigin
  ? [supabaseOrigin]
  : ["https://rsxebsvguppssbociwiu.supabase.co", "https://auth.bivelio.com"];

// La etiqueta de Google Ads (gtag, pedida por el dueño el 02-09 para el
// seguimiento de conversiones) necesita sus hosts en la CSP o se bloquea en
// silencio: el script vive en googletagmanager.com y los pings de conversión
// salen hacia google.com / googleadservices / doubleclick (por script, imagen
// o fetch según el navegador). Los dominios google.<tld> por país no admiten
// comodín de TLD en una CSP: se nombran uno a uno los de los mercados (ver
// `gtagPaises`, 17-11).
//
// 16-09: `ad.doubleclick.net` entra en connect-src e img-src por decisión del
// dueño. El alta en producción dejaba tres errores de consola: el gtag manda
// un `fetch` a ese host (la conversión secundaria) y la CSP lo bloqueaba en
// silencio. La conversión principal ya pasaba; esto cierra el segundo ping.
// Solo en ping, nunca en script-src.
//
// 17-11: el tercer ping, por decisión del dueño. Es la imagen de las listas
// de remarketing (`/pagead/1p-user-list/…`), que el gtag pide a
// www.google.<país> según dónde esté quien visita: desde Andorra,
// www.google.ad; desde España, www.google.es. Bloqueada, ese visitante no
// entraba en las audiencias. Van los mercados de los 12 idiomas de la web;
// un país que no esté aquí sigue sin entrar en la lista (la conversión sí
// pasa, por los hosts de arriba). Solo en ping, nunca en script-src.
const gtagPaises = [
  // Español y catalán: España, Andorra y Latinoamérica.
  "es", "ad", "com.mx", "com.ar", "com.co", "cl", "com.pe",
  // Inglés: Reino Unido, Irlanda, Canadá, Australia.
  "co.uk", "ie", "ca", "com.au",
  // Alemán: Alemania, Austria, Suiza.
  "de", "at", "ch",
  // Francés: Francia, Bélgica, Luxemburgo.
  "fr", "be", "lu",
  // Italiano, portugués (Portugal y Brasil), neerlandés, polaco, turco, vietnamita, indonesio.
  "it", "pt", "com.br", "nl", "pl", "com.tr", "com.vn", "co.id",
].map((tld) => `https://www.google.${tld}`);
const gtagScript = ["https://www.googletagmanager.com", "https://www.googleadservices.com", "https://googleads.g.doubleclick.net"];
const gtagPing = [...gtagScript, "https://www.google.com", "https://ad.doubleclick.net", ...gtagPaises];

// 18-11: la insignia oficial de Product Hunt (lanzamiento del 22-11-2026), en
// el pie de todas las páginas desde el lanzamiento y en el héroe de la portada
// la semana del lanzamiento. Es una IMAGEN (un SVG con el recuento de votos)
// que se pide a api.producthunt.com: solo en img-src. Nunca en script-src ni
// en connect-src (la insignia no ejecuta nada ni hace fetch).
const productHuntImg = ["https://api.producthunt.com"];

// 30-11: la insignia oficial de Peerlist, en el héroe de la portada y en el
// pie, sin fecha de fin (dueño, 6-12). Desde el 7-12 es la de «#1 Project of
// the Week», que Peerlist sirve desde su CloudFront (ya no la del recuento de
// votos de peerlist.io, que deja de pedirse). Es una IMAGEN —un SVG— y solo
// entra en img-src. Nunca en script-src, connect-src ni frame-src.
const peerlistImg = ["https://dqy38fnwh4fqs.cloudfront.net"];

// 09-12-2026 (nivel 2a): el arte del castillo de UnTwice (la lámina de día tras
// la cabecera de la portada, cómo funciona, precios y benchmarks). Es
// propietario y NO se copia a este repositorio, que es público y Apache-2.0:
// la página lo pide a untwice.com, la web de la marca (mismo dueño, BiVelio
// Inc). Es una IMAGEN decorativa y solo entra en img-src: nunca en script-src,
// connect-src ni frame-src. Solo se pide en escritorio y después del evento
// `load` (EscenaDelCastillo.tsx). Si ese host no responde, la página pierde un
// fondo y nada más.
const untwiceImg = ["https://untwice.com"];

// Solo en desarrollo: el runtime de `next dev` (React Refresh y los source
// maps) evalúa cadenas y, con la CSP de producción, el navegador lo bloqueaba
// en silencio — ningún componente de cliente llegaba a hidratarse en
// localhost (calculadora en «Cargando…», revelado al hacer scroll sin
// disparar). En producción no se compila con eval y la directiva no sale.
const evalEnDesarrollo = process.env.NODE_ENV !== "production" ? " 'unsafe-eval'" : "";

const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${evalEnDesarrollo} ${gtagScript.join(" ")}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: ${gtagPing.join(" ")} ${productHuntImg.join(" ")} ${peerlistImg.join(" ")} ${untwiceImg.join(" ")}`,
  "font-src 'self'",
  `connect-src 'self' ${authOrigins.join(" ")} ${gtagPing.join(" ")}`,
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "upgrade-insecure-requests",
].join("; ");

// REFERRER-POLICY `strict-origin` (23-11, revisión del PR #618). Antes era
// `strict-origin-when-cross-origin`: hacia otros sitios, lo mismo (solo el
// origen); DENTRO del sitio, la URL entera de la página anterior. Esa URL es el
// `document.referrer` de la siguiente, y la etiqueta de Google Ads lo manda tal
// cual (`dr` de /ccm/collect), así que llegar al panel desde una invitación
// le entregaba el token (`/es/invitacion/bvi_…`), y desde un 404, lo que se
// hubiera tecleado. Con `strict-origin` la página anterior es solo el origen,
// dentro y fuera. Nada del sitio lee la cabecera Referer (lib/medicion/google-ads.ts).
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), interest-cohort=()" },
  { key: "Content-Security-Policy", value: csp },
];

// El host de las cuentas (lib/hosts/reglas.ts → HOST_APP; este fichero es .mjs
// y no puede importarlo: hosts-y-redirecciones.test.ts comprueba que coinciden).
const SOLO_EN_APP = [{ type: "host", value: "app\\.untwice\\.com" }];

const nextConfig = {
  reactStrictMode: true,
  // EL INTERRUPTOR DE LA FASE 3A, UN SOLO VALOR POR DESPLIEGUE (lib/hosts/reglas.ts,
  // `cuentasEnAppUntwice`). Declararlo aquí hace que Next escriba su valor como
  // una constante al construir, la MISMA en el middleware, los route handlers,
  // las páginas estáticas y el código del navegador. Así los enlaces de cuenta
  // (i18n/Enlace.tsx) y las redirecciones del middleware no pueden discrepar
  // dentro de un despliegue. No es un secreto: vale «1» o nada.
  env: { BVSALA_CUENTAS_EN_APP_UNTWICE: process.env.BVSALA_CUENTAS_EN_APP_UNTWICE ?? "" },
  // apps/web is a standalone project (its own lockfile); trace from here, not the
  // SDK repo root — silences the multi-lockfile warning and keeps traces tight.
  outputFileTracingRoot: import.meta.dirname,
  // La captura del panel del héroe (assets/portada/) es la imagen más grande
  // de la primera pantalla: AVIF primero, WebP después y el PNG de reserva.
  images: { formats: ["image/avif", "image/webp"], qualities: [75, 80] },
  // NOTE: no Edge/Node middleware for session refresh. @supabase/ssr in Edge
  // middleware pulls in realtime-js/ws (Edge-unsupported → deploy fails), and
  // Node middleware in Next 15.5 (experimental.nodeMiddleware) deploys but fails
  // at runtime (500s every route). Auth works without it — the browser client
  // refreshes tokens; server components/routes validate on the Node runtime.
  // Re-add proper session-refresh middleware on Next 16 (proxy.ts, Node runtime).
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // app.untwice.com (migración de las cuentas, fase 0): ahí solo hay
      // cuentas, así que nada se indexa. Solo con ese host: en
      // savings.bivelio.com las cabeceras son las de arriba, sin cambios.
      { source: "/:path*", has: SOLO_EN_APP, headers: [{ key: "X-Robots-Tag", value: "noindex" }] },
    ];
  },
  // `/robots.txt` de app.untwice.com (lib/hosts/reglas.ts). Va como reescritura
  // con condición de host y `beforeFiles` (antes que `app/robots.ts`), para que
  // el robots.txt de savings.bivelio.com siga siendo el mismo fichero estático.
  async rewrites() {
    return {
      beforeFiles: [{ source: "/robots.txt", has: SOLO_EN_APP, destination: "/api/robots-de-app" }],
    };
  },
  /**
   * La landing de marketing ES la página React de `app/[locale]/page.tsx`. Hubo una
   * versión estática previa en `public/landing.html` que se quedó publicada por
   * inercia: nadie la enlazaba, pero era alcanzable por URL, `robots.ts` no la
   * bloqueaba —así que era indexable— y anunciaba el precio en DÓLARES cuando Stripe
   * cobra euros. Además llevaba incrustado el banco de pruebas MOCK antiguo.
   *
   * Se ha borrado, y su URL se redirige en vez de dar 404 para no romper enlaces
   * externos y para que los buscadores trasladen el histórico a la página buena.
   *
   * Se fija `statusCode: 301` explícitamente en vez de `permanent: true`, que en Next
   * emite **308**. Los dos son permanentes y Google los trata igual, pero el 301 lo
   * entiende cualquier cliente viejo o comprobador de enlaces. Son mutuamente
   * excluyentes: o uno, o el otro.
   *
   * Destino `/` y no `/es`: el middleware negocia el idioma del visitante. Mandar a
   * `/es` serviría español a quien llegue desde un enlace en inglés, que es otra
   * variante del mismo problema que esto viene a cerrar.
   */
  /*
   * `/migrate-to-0.5` SIN IDIOMA ya no se redirige aquí (fase 4, 11-12-2026).
   * Aquí iba con un 301 a `/en/migrate-to-0.5` en el mismo host: el `matcher`
   * del middleware excluía entonces toda ruta con un punto, y ya no. Ahora la
   * ve el middleware, como a cualquier otra página: en savings.bivelio.com
   * y su copia es un solo 308 a la gemela inglesa de untwice.com
   * (https://untwice.com/en/migrate-to-0.5), y no dos saltos (este 301 y
   * luego el 308); en app.untwice.com, un 307 allí mismo. En los demás hosts
   * (desarrollo, previews), y si volviera a esperar a su gemela
   * (`ESPERAN_A_SU_GEMELA`, lib/hosts/reglas.ts, vacía desde el 11-12-2026),
   * next-intl le pone el idioma (307, en el mismo host; la página existe en
   * los doce, con la canónica en /en).
   */
  /*
   * `/.well-known/llms.txt` y `/.well-known/llms-full.txt` (auditoría SEO,
   * 2026-11-30). La propuesta de llmstxt.org pone los ficheros en la raíz, pero
   * algunos comprobadores y agentes los buscan también ahí. Sin esto, next-intl
   * los llevaba a `/en/.well-known/llms.txt`, que es un 404: una redirección que
   * acaba en 404 es peor que un 404. Las redirecciones de aquí corren ANTES del
   * middleware, así que su `matcher` no cambia.
   */
  async redirects() {
    return [
      { source: "/landing.html", destination: "/", statusCode: 301 },
      { source: "/.well-known/llms.txt", destination: "/llms.txt", statusCode: 308 },
      { source: "/.well-known/llms-full.txt", destination: "/llms-full.txt", statusCode: 308 },
    ];
  },
};

export default withNextIntl(nextConfig);
