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

/** untwice.com is published in English and Spanish; every other locale lands on English. */
export const URL_DE_UNTWICE = "https://untwice.com";
export function urlDeUntwice(locale: string): string {
  return `${URL_DE_UNTWICE}/${locale === "es" ? "es" : "en"}/`;
}

/*
 * NO ART IN LEVEL 1. A first version painted UnTwice's castle plate behind the
 * top of the landing, how it works, pricing and benchmarks, fetched from
 * untwice.com. It was removed before merging (09-12-2026): measured with a
 * throttled phone, the plate became the largest contentful paint of those four
 * pages (1.7 s -> 4.6 s on the landing) and added 16-24 % to their first load.
 * The castle art belongs to level 2 of the proposal, with its own performance
 * budget; this site's CSP therefore allows no image from untwice.com.
 */
