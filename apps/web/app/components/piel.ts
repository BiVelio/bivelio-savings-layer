/**
 * WHICH SKIN A ROUTE WEARS (09-12-2026).
 *
 * BiVelio Savings Layer became UnTwice by BiVelio on 08-12-2026. untwice.com
 * tells the story; savings.bivelio.com stays the detailed technical wing and
 * the account site. LEVEL 1 dresses only the PUBLIC pages in the UnTwice
 * family (header, footer, tokens, type). Account screens —sign in, sign up,
 * password reset, invitations and the dashboard— keep the look they had.
 *
 * The skin is decided from the pathname WITHOUT its locale (what next-intl's
 * `usePathname` returns), in the browser and in the static prerender alike:
 * no cookies, no headers, so no public page becomes dynamic because of it.
 *
 * A deny-list, on purpose: an unknown URL is the public 404, which wears the
 * public skin; an unknown URL under an account prefix keeps the account look.
 */
const RUTAS_DE_CUENTA = [
  "/dashboard",
  "/login",
  "/signup",
  "/reset-password",
  "/invitacion",
  // Dev-only galleries that paint pieces of the dashboard.
  "/captura-panel",
  "/captura-cuenta",
  "/captura-estados",
] as const;

const bajo = (pathname: string, ruta: string) => pathname === ruta || pathname.startsWith(`${ruta}/`);

/** Does this route (pathname without locale) wear the UnTwice family skin? */
export function esPaginaPublica(pathname: string): boolean {
  return !RUTAS_DE_CUENTA.some((ruta) => bajo(pathname, ruta));
}

/**
 * Public pages whose header opens on the castle plate (the proposal's page
 * header template: landing, how it works, pricing and benchmarks). The other
 * public pages are dense documents and keep a plain sky.
 */
const RUTAS_CON_ESCENA = ["/", "/how-it-works", "/pricing", "/benchmarks"] as const;

export function tieneEscena(pathname: string): boolean {
  return (RUTAS_CON_ESCENA as readonly string[]).includes(pathname);
}

/** untwice.com is published in English and Spanish; every other locale lands on English. */
export const URL_DE_UNTWICE = "https://untwice.com";
export function urlDeUntwice(locale: string): string {
  return `${URL_DE_UNTWICE}/${locale === "es" ? "es" : "en"}/`;
}

/**
 * The castle plate, day theme. The art is proprietary and is NOT part of this
 * Apache-2.0 repository: it is referenced from untwice.com (allowed in the
 * CSP's img-src, next.config.mjs) and never copied here. It is decoration
 * only: if that host does not answer, the page loses a backdrop and nothing
 * else. The 1280 px file (157 kB) is the only one used, to stay under the
 * 200 kB per media file budget of the public pages.
 */
export const ESCENA_DEL_CASTILLO = `${URL_DE_UNTWICE}/media/plancha-dia-1280.webp`;
