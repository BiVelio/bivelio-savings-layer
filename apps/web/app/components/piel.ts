import { portadaDelSitioPublico } from "@/lib/hosts/reglas";

/**
 * WHICH SKIN A ROUTE WEARS (09-12-2026).
 *
 * BiVelio Savings Layer became UnTwice by BiVelio on 08-12-2026. untwice.com
 * tells the story; savings.bivelio.com stays the detailed technical wing and
 * the account site.
 *
 * - LEVEL 1 dresses the PUBLIC pages in the UnTwice family (header, footer,
 *   tokens, type).
 * - LEVEL 2A adds the castle plate behind the top of four of them (desktop
 *   only, after the page has loaded) and dresses the ACCESS screens —sign in,
 *   sign up and its confirmation, password reset, invitation— in the same
 *   family: wordmark, colours, type and buttons. Their forms are not touched.
 * - LEVEL 3 dresses the DASHBOARD. It does NOT go through this file: the
 *   dashboard still gets no `.ut` wrapper. Its skin hangs from `.utp`, a class
 *   the dashboard layout puts on its own shell
 *   (app/[locale]/dashboard/untwice-panel.css).
 * - EVERY 404 WEARS THE FAMILY (12-12-2026). Until then a 404 under an
 *   account prefix kept the old look: the Savings «S» logo in the header and
 *   the Savings footer. The CEO saw it under the dashboard: «corrígelo todo y
 *   readáptala a lo nuevo». Now an unknown URL under /login, /signup,
 *   /reset-password or /invitacion is simply a public page (the 404), and the
 *   404 under the dashboard, where the layout puts no wrapper, puts its own
 *   (PielDeLa404.tsx).
 *
 * The skin is decided from the pathname WITHOUT its locale (what next-intl's
 * `usePathname` returns), in the browser and in the static prerender alike:
 * no cookies, no headers, so no public page becomes dynamic because of it.
 *
 * A deny-list, on purpose: an unknown URL is the public 404, which wears the
 * public skin. The account side is the five access screens, by EXACT route
 * (`esPantallaDeAcceso`), and everything under these prefixes.
 */
const PREFIJOS_DE_CUENTA = [
  "/dashboard",
  // Dev-only galleries that paint pieces of the dashboard.
  "/captura-panel",
  "/captura-cuenta",
  "/captura-estados",
] as const;

const bajo = (pathname: string, ruta: string) => pathname === ruta || pathname.startsWith(`${ruta}/`);

/** Does this route (pathname without locale) wear the UnTwice family skin? */
export function esPaginaPublica(pathname: string): boolean {
  return !esPantallaDeAcceso(pathname) && !PREFIJOS_DE_CUENTA.some((ruta) => bajo(pathname, ruta));
}

export const URL_DE_UNTWICE = "https://untwice.com";
/**
 * The untwice.com home in the page's locale: untwice.com is published in
 * English, Spanish, Catalan and French (GET, 11-12-2026: /ca/ and /fr/ answer
 * 200, /de/ 404), and every other locale lands on English. One list for the
 * logo, the emails and the links of the app (`portadaDelSitioPublico`,
 * lib/hosts/reglas.ts). Until 11-12-2026 Catalan and French landed on English.
 */
export function urlDeUntwice(locale: string): string {
  return portadaDelSitioPublico(locale);
}

/**
 * The five access screens, by EXACT route. Exact on purpose: `/login/anything`
 * is a 404 painted without the access frame; since 12-12-2026 it is simply a
 * public page, the public 404 with the family skin (header and footer).
 * Exported for the night mode's pre-paint script (acceso/tema.ts), which sets
 * the browser bar colour on these routes only.
 */
export const PANTALLAS_DE_ACCESO = ["/login", "/signup", "/signup/success", "/reset-password"] as const;

export function esPantallaDeAcceso(pathname: string): boolean {
  return (
    (PANTALLAS_DE_ACCESO as readonly string[]).includes(pathname) ||
    /^\/invitacion\/[^/]+$/.test(pathname) ||
    // UnTwice for Startups: the public application form of a partner's private
    // link, also by exact route. Anything else under /startups/solicitar is the
    // public 404 with the family skin, like an unknown URL under /invitacion.
    /^\/startups\/solicitar\/[^/]+$/.test(pathname)
  );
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

/**
 * THE CASTLE PLATE, day theme (level 2a). The art is proprietary and is NOT
 * part of this Apache-2.0 repository: it is referenced from untwice.com
 * (allowed in the CSP's img-src and nowhere else, next.config.mjs) and never
 * copied here. It is decoration only: if that host does not answer, the page
 * loses a backdrop and nothing else. The 1280 px file (157 kB) is the only one
 * used, to stay under the 200 kB per media file budget of the public pages.
 *
 * IT MUST NEVER BE THE LARGEST CONTENTFUL PAINT. In level 1 it was tried as a
 * plain image in the HTML and became the LCP of those four pages on a
 * throttled phone (1.7 s -> 4.6 s on the landing). So now
 * (EscenaDelCastillo.tsx): below `ANCHO_MINIMO_DE_LA_ESCENA` it is not
 * downloaded at all, and above it the image is inserted only after the
 * window's `load` event, is first painted at opacity 0 and is revealed with
 * an opacity transition (reduced motion included) only after it has decoded
 * and two animation frames have passed.
 *
 * WHAT THE CODE GUARANTEES AND WHAT IT DOES NOT. Guaranteed here: no request
 * below that width, nothing before `load`, and opacity 0 for the image's
 * first frames in every mode. NOT guaranteed here: that a browser leaves an
 * image first painted at opacity 0 out of its LCP candidates. Chrome does
 * today; that is the browser's behaviour, checked by measuring (1440 with and
 * without reduced motion, and 390), not something a unit test can prove. If
 * this component changes, measure again.
 */
export const ESCENA_DEL_CASTILLO = `${URL_DE_UNTWICE}/media/plancha-dia-1280.webp`;
/** The plate exists from this viewport width up (px). Mirrored in untwice.css. */
export const ANCHO_MINIMO_DE_LA_ESCENA = 761;

/**
 * THE GUARDIAN OF THE 404 (level 2c): one character of untwice.com, standing
 * still. Referenced from untwice.com like the plate, never copied here. It is
 * tiny (13 kB, 172 x 240), so it is the one piece of art phones get too; it
 * still arrives after `load` and fades in (LaminaDeUntwice.tsx).
 */
export const GUARDIAN_DE_UNTWICE = `${URL_DE_UNTWICE}/media/sprites/pose/guardian-reposo.webp`;

/**
 * THE ART OF THE ACCESS SCREENS («castillo», 10-12-2026): the WHOLE castle
 * plate next to the form on desktop, and whole characters standing still on
 * phones (acceso/EscenaDeAcceso.tsx, acceso/PersonajeDeAcceso.tsx).
 * Referenced from untwice.com exactly like the plate above and never copied
 * here: this repository is public (Apache-2.0) and the art is proprietary.
 *
 * Unlike on the public pages, here the plate is not a backdrop behind text:
 * it is a picture of its own beside the card, whole (16:9, never cropped,
 * never veiled). It is a plain `<img loading="lazy">`: where the access sheet
 * does not show it (a phone, a short window) nothing is downloaded, and it is
 * never preloaded. The three sizes are the ones untwice.com publishes; the
 * plate is drawn from about 430 to 1820 CSS px wide, so a large Retina window
 * needs the 2560 one. Natural sizes, measured on the published files.
 */
export const PLANCHA_DE_ACCESO = {
  ancho: 1280,
  alto: 720,
  src: `${URL_DE_UNTWICE}/media/plancha-dia-1280.webp`,
  srcSet: [1280, 1920, 2560].map((w) => `${URL_DE_UNTWICE}/media/plancha-dia-${w}.webp ${w}w`).join(", "),
} as const;

/**
 * THE SAME PLATE AT NIGHT (11-12-2026): the access screens' night mode shows
 * the night plate untwice.com publishes for its own night mode, with the same
 * three sizes (1280×720, 1920×1080, 2560×1440, measured on the published
 * files). Same rules as the day one: referenced, never copied, a lazy `<img>`.
 * Only the plate of the theme in use is displayed, so only that one is
 * downloaded (acceso.css, «El modo noche»).
 */
export const PLANCHA_DE_ACCESO_NOCHE = {
  ancho: 1280,
  alto: 720,
  src: `${URL_DE_UNTWICE}/media/plancha-noche-1280.webp`,
  srcSet: [1280, 1920, 2560].map((w) => `${URL_DE_UNTWICE}/media/plancha-noche-${w}.webp ${w}w`).join(", "),
} as const;

/** The four characters of untwice.com, standing still, with their natural size. */
export const PERSONAJES_DE_UNTWICE = {
  erizo: { src: `${URL_DE_UNTWICE}/media/sprites/pose/erizo-reposo.webp`, ancho: 186, alto: 240 },
  gato: { src: `${URL_DE_UNTWICE}/media/sprites/pose/gato-reposo.webp`, ancho: 167, alto: 240 },
  guardian: { src: GUARDIAN_DE_UNTWICE, ancho: 172, alto: 240 },
  conejo: { src: `${URL_DE_UNTWICE}/media/sprites/pose/conejo-reposo.webp`, ancho: 156, alto: 240 },
} as const;
export type PersonajeDeUntwice = keyof typeof PERSONAJES_DE_UNTWICE;
