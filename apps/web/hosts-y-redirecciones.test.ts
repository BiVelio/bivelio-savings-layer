import { existsSync, readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { locales } from "./i18n/config";
import { informesServidos } from "./lib/banco-publico/cargar";
import {
  CADUCIDAD_DE_LA_MUDANZA,
  DIRECCIONES_VIEJAS,
  ESPERAN_A_SU_GEMELA,
  HOST_APP,
  HOST_COPIA_VERCEL,
  HOST_SAVINGS,
  HOST_SITIO_PUBLICO,
  INTERRUPTOR_3A,
  ROBOTS_DE_APP,
  SOLO_EN_EL_SITIO_PUBLICO,
  clasificar,
  cuentasEnAppUntwice,
  decidir,
  enlaceEnElHostDeCuentas,
  directoAlHostDeCuentas,
  enlaceFueraDelHostDeCuentas,
  entradaALaCuenta,
  gemelaEnElSitioPublico,
  hayCookieDeSesion,
  hostDe,
  idiomaDeLaCookie,
  paginaDeSalida,
  salidaTrasCerrarSesion,
  tratoDelEnlace,
} from "./lib/hosts/reglas";
import middleware from "./middleware";
import config from "./next.config.mjs";

/**
 * QUÉ SE REDIRIGE Y QUÉ NO, EN CADA HOST (migración de las cuentas a
 * app.untwice.com, fase 0).
 *
 * LA REGLA VA AL REVÉS: solo se redirige lo que está en la tabla; todo lo demás
 * se sirve. Y lo que NO puede redirigirse nunca es justo lo que nadie mira en
 * un navegador: `/api/license/current` y compañía los llaman los programas ya
 * instalados, y una redirección pierde la clave por el camino (a las 72 h el
 * producto del cliente deja de funcionar); `/api/auth/correo` manda los correos
 * de acceso de Savings, Shield y GPOS; `/api/stripe/webhook` cobra.
 *
 * Por eso esta prueba NO parte de una lista escrita a mano: lee el árbol de
 * `app/` y de `public/`, y para cada ruta que encuentra pregunta a la app de
 * verdad —el middleware real cuando su `matcher` la ve, la guardia de
 * `/auth/callback` cuando no— adónde va, en cada host y con el interruptor de
 * la fase 3A apagado y encendido. Una ruta nueva entra sola en la comprobación;
 * una PÁGINA nueva que no esté ni en la tabla de cuenta ni en la de públicas
 * hace fallar la prueba hasta que alguien decida.
 *
 * Las tablas de aquí abajo están escritas a mano A PROPÓSITO, copiadas del
 * plan (§2, §3.1, §3.2 y §3.4) y no importadas de lib/hosts/reglas.ts: si el
 * código y el plan dejan de decir lo mismo, tiene que notarse.
 *
 * FASE 4 (11-12-2026): las páginas públicas —/pricing y /privacy incluidas,
 * por decisión del CEO de ese día: «no dejes nada, lo quiero todo migrado y
 * totalmente controlado»— y /llms*.txt se mudan a su gemela de untwice.com,
 * con 308 y `Cache-Control: max-age=86400` desde savings.bivelio.com y su
 * copia de Vercel, y con 307 desde app.untwice.com. Cada una cuando su gemela
 * está. Desde el 11-12-2026 están TODAS: ese día UnTwice #17 publicó las
 * guías, el paper, la migración y /llms*.txt con canónicas propias, y la
 * lista de lo que espera (`ESPERAN` y `FICHEROS_QUE_ESPERAN`, aquí abajo)
 * quedó vacía. El mecanismo de la lista tiene su propia prueba, con una lista
 * de ejemplo. Una ruta SIN idioma va a la gemela SIN idioma de untwice.com,
 * que elige allí el idioma (`SIN_IDIOMA`). Toda respuesta 308 del middleware sale de `pedir` con su
 * `Cache-Control` (`cache`), así que cada prueba que espera un 308 fija
 * también la caducidad.
 */

const WEB = fileURLToPath(new URL("./", import.meta.url));

// ─── Las tablas del plan ────────────────────────────────────────────────────

/** §3.1 · Páginas de cuenta, como rutas de `app/[locale]/`. */
const TABLA_3A = [
  "login",
  "signup",
  "signup/success",
  "reset-password",
  "dashboard",
  "dashboard/account",
  "dashboard/install",
  "dashboard/extracto",
  "dashboard/how-it-works",
  "dashboard/proof",
  "dashboard/startups",
  "dashboard/startups/consola/actividad",
  "dashboard/startups/consola/comunidades",
  "dashboard/startups/consola/invitaciones",
  "dashboard/startups/consola/solicitudes",
  "dashboard/team",
  "dashboard/verify",
  "dashboard/your-bench",
  "invitacion/[token]",
  "startups/solicitar/[token]",
  "captura-cuenta",
  "captura-estados",
  "captura-panel",
];

/** §3.2 · Páginas públicas (la portada va aparte). */
const PUBLICAS = ["how-it-works", "pricing", "benchmarks", "guides", "guides/[slug]", "paper", "migrate-to-0.5", "privacy", "kit"];

/**
 * W3 (auditoría del 15-12-2026) · Páginas públicas que SOLO existen en
 * untwice.com: la app no tiene página para ellas (no están en el árbol), pero
 * se tratan como las demás públicas: a su gemela. Hasta ese día daban el 404
 * de la app en savings.bivelio.com y en app.untwice.com. Comprobado con GET
 * el 15-12-2026: /{en,es,ca,fr}/<página>/ dan 200 en untwice.com, y sin idioma
 * eligen el idioma allí (307 a /es/… con `Accept-Language: es`).
 */
const PUBLICAS_SOLO_EN_UNTWICE = ["startups", "partners", "repeat-check", "legal"];

/**
 * Las legales. Desde el 11-12-2026 se mudan como las demás (decisión del CEO:
 * «no dejes nada, lo quiero todo migrado y totalmente controlado»), y sin
 * idioma van a /pricing/ y /privacy/ de untwice.com, que eligen el idioma allí
 * (GET, 11-12-2026).
 */
const LEGALES = ["pricing", "privacy"];

/**
 * §3.4 · FASE 4: la página (ruta de `app/[locale]/`; "" es la portada) → su
 * gemela en untwice.com, detrás de `/{L}/`. Comprobado con GET el 11-12-2026:
 * untwice.com las sirve con barra final y responde 308 a la de barra si falta;
 * la guía de migración, al revés (la sirve SIN barra).
 */
const TABLA_FASE_4: Record<string, string> = {
  "": "",
  "how-it-works": "how-it-works/",
  pricing: "pricing/",
  privacy: "privacy/",
  benchmarks: "benchmarks/",
  guides: "guides/",
  "guides/[slug]": "guides/[slug]/",
  paper: "paper/",
  "migrate-to-0.5": "migrate-to-0.5",
  kit: "kit/",
  // W3: las que solo existen en untwice.com, con barra final (GET, 15-12-2026: sin ella, 308 a la de barra).
  startups: "startups/",
  partners: "partners/",
  "repeat-check": "repeat-check/",
  legal: "legal/",
};
/**
 * §3.4 · «Página a página, y cada una solo cuando su gemela existe y conserva
 * sus funciones»: las de la tabla que AÚN NO se mudan (sus motivos, en
 * `ESPERAN_A_SU_GEMELA` de lib/hosts/reglas.ts). VACÍA desde el 11-12-2026,
 * cuando UnTwice #17 publicó guías, paper, migración y llms con canónicas
 * propias: ese día, con GET, las 28 guías de untwice.com dan 200, y su índice,
 * cada guía, el paper y la migración declaran su canónica en untwice.com.
 * Hasta entonces esperaban aquí "guides", "guides/[slug]", "paper" y
 * "migrate-to-0.5". Para devolver una a savings, se pone aquí, allí y en la
 * muestra del vigilante; el resto de esta prueba se adapta solo, y el
 * mecanismo se prueba aparte con una lista de ejemplo.
 */
const ESPERAN: string[] = [];
/**
 * Lo que esperó a su gemela hasta el 11-12-2026, escrito a mano: desde ese día
 * se muda como todo lo demás (lo fija una prueba, más abajo). Si algo vuelve a
 * esperar, esa prueba falla y obliga a decidir.
 */
const ESPERABAN_HASTA_EL_11_12: string[] = ["guides", "guides/[slug]", "paper", "migrate-to-0.5"];
const FICHEROS_QUE_ESPERABAN_HASTA_EL_11_12 = ["/llms.txt", "/llms-full.txt"];
/** Las que SÍ se mudan: todas las demás (las legales incluidas). */
const MUDADAS = Object.keys(TABLA_FASE_4).filter((p) => !ESPERAN.includes(p));
/** §3.4 · Los dos ficheros de la raíz que también se mudan, con el mismo nombre. */
const FICHEROS_FASE_4 = ["/llms.txt", "/llms-full.txt"];
/**
 * Los que esperan a su gemela (los mismos de `ESPERAN_A_SU_GEMELA`): NINGUNO
 * desde el 11-12-2026. Ese día, con UnTwice #17 en producción, los dos de
 * untwice.com responden 200 y enlazan las 7 guías en untwice.com (GET); hasta
 * entonces esperaban aquí los dos.
 */
const FICHEROS_QUE_ESPERAN: string[] = [];
const FICHEROS_MUDADOS = FICHEROS_FASE_4.filter((f) => !FICHEROS_QUE_ESPERAN.includes(f));
/** Las públicas que se QUEDAN en savings (la portada va aparte): las que esperan a su gemela (hoy, ninguna). */
const QUE_SE_QUEDAN = ESPERAN.filter(Boolean);
/**
 * SIN IDIOMA: TODA página de la tabla va a su gemela SIN idioma de
 * untwice.com (https://untwice.com/how-it-works/, /guides/<guía>/,
 * /migrate-to-0.5…), que elige allí el idioma. Hasta este cambio solo la
 * portada, /pricing y /privacy (las que untwice.com servía así el 11-12-2026,
 * GET); las demás iban a la inglesa. Depende de que untwice.com elija el
 * idioma en toda página sin idioma (rama feat/sin-idioma-negocia de UnTwice),
 * y se publica después.
 */
const SIN_IDIOMA = "https://untwice.com/";
/** Una página (clave de las tablas; "" es la portada) con y sin idioma, como rutas. */
const conYSinIdioma = (pagina: string): string[] => {
  const cola = pagina ? `/${concreta(pagina)}` : "";
  return [cola || "/", ...locales.map((l) => `/${l}${cola}`)];
};
/** Los idiomas de untwice.com (GET, 11-12-2026); los otros ocho van a la inglesa (§3.3). */
const IDIOMAS_DE_UNTWICE = ["en", "es", "ca", "fr"];
const CADUCIDAD = "max-age=86400";

/** §2 A y B · Lo que llaman los programas instalados y otros servicios. */
const API_QUE_NO_SE_MUEVE = [
  "/api/license/current",
  "/licenses/revocations",
  "/api/org/entitlements",
  "/api/metering/usage",
  "/api/metering/verification",
  "/api/stripe/webhook",
  "/api/auth/correo",
  "/api/health/signing",
  "/api/cron/cierre-extractos",
  "/api/cron/cobrar-asientos",
  "/api/cron/dunning",
  "/api/cron/facturar-extractos",
  "/api/cron/invariantes",
  "/api/cron/retencion",
];

// ─── El árbol ───────────────────────────────────────────────────────────────

const MUESTRAS: Record<string, string> = {
  "[token]": "bvi_Zm9vYmFy-123",
  // Una guía publicada (app/[locale]/guides/lista.ts): solo esas se mudan.
  "[slug]": "reduce-openai-api-costs",
  "[fecha]": "2026-10-01",
  "[fichero]": "banco-semanal-5bec174.json",
  // El 404 en JSON de lo que no existe en /api/ y /licenses/ (app-H9): una ruta cualquiera, de dos segmentos.
  "[...rest]": "no-existe/x",
};
const concreta = (ruta: string) =>
  ruta
    .split("/")
    .map((s) => {
      if (!s.startsWith("[")) return s;
      expect(MUESTRAS[s], `falta una muestra para el segmento dinámico ${s}`).toBeDefined();
      return MUESTRAS[s];
    })
    .join("/");

type Arbol = { paginas: string[]; handlers: string[]; imagenes: string[]; ficheros: string[] };

function leerArbol(): Arbol {
  const a: Arbol = { paginas: [], handlers: [], imagenes: [], ficheros: [] };
  const recorrer = (dir: string, ruta: string[]) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) {
        recorrer(`${dir}/${e.name}`, [...ruta, e.name]);
        continue;
      }
      const base = e.name.replace(/\.(tsx?|jsx?)$/, "");
      const enLocale = ruta[0] === "[locale]";
      if (base === "page" && enLocale) a.paginas.push(ruta.slice(1).join("/"));
      else if (base === "page") throw new Error(`una página fuera de [locale]: app/${ruta.join("/")}`);
      else if (base === "route") a.handlers.push(`/${ruta.join("/")}`);
      else if (base === "opengraph-image" || base === "twitter-image") a.imagenes.push([...ruta.slice(enLocale ? 1 : 0), base].join("/"));
      else if (ruta.length === 0 && (base === "robots" || base === "sitemap")) a.handlers.push(base === "robots" ? "/robots.txt" : "/sitemap.xml");
    }
  };
  recorrer(`${WEB}app`, []);
  const publicos = (dir: string, ruta: string[]) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.name.startsWith(".")) continue;
      if (e.isDirectory()) publicos(`${dir}/${e.name}`, [...ruta, e.name]);
      else a.ficheros.push(`/${[...ruta, e.name].join("/")}`);
    }
  };
  publicos(`${WEB}public`, []);
  return a;
}

const ARBOL = leerArbol();

// ─── La app de verdad ───────────────────────────────────────────────────────

function matcher(): RegExp {
  const src = readFileSync(`${WEB}middleware.ts`, "utf8");
  const m = src.match(/matcher:\s*\[\s*"((?:[^"\\]|\\.)*)"/);
  expect(m, "no se encuentra el matcher en middleware.ts").not.toBeNull();
  return new RegExp(`^${JSON.parse(`"${m![1]}"`) as string}$`);
}
const MATCHER = matcher();

// La guardia de /auth/callback es la ruta real; Supabase es un doble que canta
// si alguien canjea un token que tenía que haberse ido a otro host.
const canjes: string[] = [];
let salidas = 0;
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      verifyOtp: async ({ token_hash }: { token_hash: string }) => {
        canjes.push(token_hash);
        return { error: null };
      },
      exchangeCodeForSession: async () => ({ error: { message: "invalid" } }),
      signOut: async () => {
        salidas += 1;
        return { error: null };
      },
    },
  }),
}));

/** `cache`: el `Cache-Control` de un 308 del middleware (la fase 4); en cualquier otra respuesta no aparece. */
type Respuesta = { status: number; location: string | null; cache?: string | null };

type ReglaDeConfig = { source: string; has?: { type: string; value: string }[]; headers?: { key: string; value: string }[]; destination?: string; statusCode?: number; permanent?: boolean };
const cfg = config as unknown as {
  headers: () => Promise<ReglaDeConfig[]>;
  rewrites: () => Promise<{ beforeFiles: ReglaDeConfig[]; afterFiles?: ReglaDeConfig[]; fallback?: ReglaDeConfig[] }>;
  /** Desde el 11-12-2026 no existe (lo fija una prueba de este fichero). */
  redirects?: unknown;
};

/**
 * Adónde manda la app una petición. Devuelve `location: null` cuando se sirve.
 * Una redirección DENTRO del mismo host (next-intl poniendo el idioma, el
 * callback llevando al panel) se devuelve como ruta relativa.
 *
 * Las `redirects()` de next.config.mjs correrían ANTES que el middleware, y
 * esto no las vería. Desde el 11-12-2026 no hay ninguna: `/landing.html` y
 * `/.well-known/llms*.txt` las decide la regla (`DIRECCIONES_VIEJAS`). Si
 * volviera alguna, la prueba «⛔ next.config no lleva NINGUNA redirección»
 * falla antes que nada, y habría que enseñárselas aquí.
 */
async function pedir(host: string, rutaYConsulta: string, encendido: boolean): Promise<Respuesta> {
  vi.stubEnv(INTERRUPTOR_3A, encendido ? "1" : "");
  const url = `https://${host}${rutaYConsulta}`;
  const pathname = new URL(url).pathname;

  let res: Response | null = null;
  if (MATCHER.test(pathname)) {
    res = await middleware(new NextRequest(url, { headers: { host } }));
  } else if (pathname === "/auth/callback") {
    const { GET } = await import("./app/auth/callback/route");
    res = await GET(new Request(url, { headers: { host } }));
  }
  // Fuera del matcher y sin guardia: nada de este cambio puede tocarla. Aun
  // así se pregunta a la regla, que es lo que usaría quien la cableara mañana.
  const regla = decidir({ host, pathname, search: new URL(url).search, cuentasEnApp: encendido });
  if (!res) {
    expect(regla, `${host}${rutaYConsulta}`).toEqual({ tipo: "servir" });
    return { status: 200, location: null };
  }
  const location = res.headers.get("location");
  if (!location) return { status: res.status, location: null };
  const destino = new URL(location, url);
  const cache = res.status === 308 ? { cache: res.headers.get("cache-control") } : {};
  return { status: res.status, location: destino.host === host ? destino.pathname + destino.search : destino.toString(), ...cache };
}

/**
 * La gemela que la tabla de la fase 4 le da a `pagina` (una clave de
 * `TABLA_FASE_4`) en el idioma `loc` (`null` = la ruta sin idioma).
 */
function gemela(pagina: string, loc: string | null, consulta = ""): string {
  if (loc === null) return `${SIN_IDIOMA}${concreta(TABLA_FASE_4[pagina]!)}${consulta}`;
  const L = loc && IDIOMAS_DE_UNTWICE.includes(loc) ? loc : "en";
  return `https://untwice.com/${L}/${concreta(TABLA_FASE_4[pagina]!)}${consulta}`;
}
/** Lo que responde savings.bivelio.com (o su copia) por una página que se ha mudado. */
const mudada = (destino: string): Respuesta => ({ status: 308, location: destino, cache: CADUCIDAD });

afterEach(() => {
  vi.unstubAllEnvs();
  canjes.length = 0;
  salidas = 0;
});

const HOSTS_DE_SAVINGS = [HOST_SAVINGS, HOST_COPIA_VERCEL];
/** Hosts que no son ninguno de los tres: desarrollo y los previews de Vercel. */
const OTROS_HOSTS = ["localhost:4612", "bivelio-savings-web-git-una-rama-bivelio.vercel.app", "untwice.com", "bivelio.com"];
const TODOS = [...HOSTS_DE_SAVINGS, HOST_APP, ...OTROS_HOSTS];
const INTERRUPTOR = [false, true];
const CONSULTA = "?checkout=success&plan=team&gclid=Cj0K_abc-123&next=%2Fes%2Fdashboard%2Faccount";

const fueraDelHost = (r: Respuesta) => r.location !== null && r.location.startsWith("https://");

// ─── Las pruebas ────────────────────────────────────────────────────────────

describe("el árbol de rutas es el que las tablas del plan describen", () => {
  it("toda página de app/[locale] está en la tabla de cuenta, en la de públicas, o es la portada o la 404", () => {
    const conocidas = new Set(["", "[...rest]", ...TABLA_3A, ...PUBLICAS]);
    expect(ARBOL.paginas.filter((p) => !conocidas.has(p)), "página nueva: decide si es de cuenta o pública (plan §3)").toEqual([]);
  });

  it("toda fila de las tablas existe en el árbol (una tabla que nombra una página borrada miente)", () => {
    for (const p of [...TABLA_3A, ...PUBLICAS]) expect(ARBOL.paginas, p).toContain(p);
    for (const p of API_QUE_NO_SE_MUEVE) expect(ARBOL.handlers, p).toContain(p);
    expect(ARBOL.imagenes).toContain("how-it-works/opengraph-image");
    expect(ARBOL.ficheros.some((f) => f.startsWith("/correo/")), "los ficheros de /correo/").toBe(true);
    expect(ARBOL.handlers.length).toBeGreaterThan(30);
    expect(ARBOL.ficheros.length).toBeGreaterThan(10);
  });

  it("la regla clasifica cada página como la tabla, con y sin idioma", () => {
    for (const p of TABLA_3A) {
      expect(clasificar(`/${concreta(p)}`).clase, p).toBe("cuenta");
      for (const loc of locales) expect(clasificar(`/${loc}/${concreta(p)}`), `${loc}/${p}`).toEqual({ idioma: loc, clase: "cuenta" });
    }
    for (const p of [...PUBLICAS, ...PUBLICAS_SOLO_EN_UNTWICE]) {
      expect(clasificar(`/${concreta(p)}`).clase, p).toBe("publica");
      for (const loc of locales) expect(clasificar(`/${loc}/${concreta(p)}`).clase, `${loc}/${p}`).toBe("publica");
    }
    expect(clasificar("/").clase).toBe("portada");
    for (const loc of locales) expect(clasificar(`/${loc}`)).toEqual({ idioma: loc, clase: "portada" });
  });

  it("una ruta codificada se clasifica como la página que Next va a servir (no se salta la regla con un %)", async () => {
    expect(clasificar("/en/%6Cogin")).toEqual({ idioma: "en", clase: "cuenta" });
    expect(clasificar("/%65n/d%61shboard/account")).toEqual({ idioma: "en", clase: "cuenta" });
    expect(clasificar("/en/%70ricing")).toEqual({ idioma: "en", clase: "publica" });
    // `%2F` ES una barra para Next (H4, visto en producción: /en/login%2F sirve
    // el acceso y /en/dashboard%2Faccount llega a la guardia del panel).
    expect(clasificar("/en/signup%2Fsuccess")).toEqual({ idioma: "en", clase: "cuenta" });
    expect(clasificar("/en/login%2F")).toEqual({ idioma: "en", clase: "cuenta" });
    expect(clasificar("/en/dashboard%2Faccount")).toEqual({ idioma: "en", clase: "cuenta" });
    expect(clasificar("/en%2Flogin")).toEqual({ idioma: "en", clase: "cuenta" });
    expect(clasificar("/en/guides%2Funa-guia")).toEqual({ idioma: "en", clase: "publica" });
    // …pero nunca convierte la API en una página.
    expect(clasificar("/en/api%2Flogin").clase).toBe("otra");
    expect(clasificar("/api%2Flicense%2Fcurrent").clase).toBe("otra");
    // `.` y `..` escondidos tras un `%2F` no son ninguna página de la tabla.
    expect(clasificar("/en/dashboard%2F..%2F..%2Fapi%2Flicense%2Fcurrent").clase).toBe("otra");
    expect(clasificar("/en/pricing%2F.%2Fx").clase).toBe("otra");
    // Una secuencia rota no rompe nada (Next responde 400): no es ninguna página.
    expect(clasificar("/en/%E0%A4%A").clase).toBe("otra");
    expect(clasificar("/en/login%")).toEqual({ idioma: "en", clase: "otra" });
    expect(clasificar("/en/%6Cogin%")).toEqual({ idioma: "en", clase: "otra" });

    for (const host of HOSTS_DE_SAVINGS) {
      expect(await pedir(host, "/en/%6Cogin?next=%2Fes%2Fdashboard", true), host).toEqual({
        status: 307,
        location: `https://${HOST_APP}/en/%6Cogin?next=%2Fes%2Fdashboard`,
      });
      expect(await pedir(host, "/en/%6Cogin", false), host).toEqual({ status: 200, location: null });
    }
    expect(await pedir(HOST_APP, "/en/%70ricing?plan=pro", false)).toEqual({ status: 307, location: "https://untwice.com/en/pricing/?plan=pro" });
    for (const host of HOSTS_DE_SAVINGS) expect(await pedir(host, "/en/%70ricing?plan=pro", false), host).toEqual(mudada("https://untwice.com/en/pricing/?plan=pro"));
    // La API no se mueve tampoco codificada.
    for (const host of TODOS) expect(decidir({ host, pathname: "/%61pi/license/current", search: "", cuentasEnApp: true }), host).toEqual({ tipo: "servir" });
  });

  it("lo que se parece a una página y no lo es, no se clasifica como tal", () => {
    for (const ruta of [
      "/en/how-it-works/opengraph-image",
      "/en/opengraph-image",
      "/en/dashboard/opengraph-image",
      "/en/dashboard/account/twitter-image",
      "/en/invitacion/opengraph-image",
      "/en/guides/opengraph-image",
      "/en/guides/twitter-image",
      "/opengraph-image",
      "/en/login/otra-cosa",
      "/en/signup/success/x",
      "/en/invitacion",
      "/en/invitacion/a/b",
      "/en/guides/a/b",
      "/en/dashboards",
      "/en/pricing.html",
      "/api/license/current",
      "/api/dashboard",
      "/auth/callback",
      "/benchmarks/data/2026-10-01/x.json",
      "/xx/login",
      "/en/LOGIN/otra-cosa",
      "/EN/HOW-IT-WORKS/OPENGRAPH-IMAGE",
      "/en/Dashboard/OpenGraph-Image",
      "/API/license/current",
      "/Auth/Callback",
    ]) {
      expect(clasificar(ruta).clase, ruta).toBe("otra");
    }
  });

  /** Variantes de una ruta que Next sirve igual: mayúsculas, un carácter codificado, `%2F` en vez de `/`. */
  const variantes = (ruta: string): string[] => {
    const segs = ruta.split("/");
    const ultima = segs.length - 1;
    const conBarraCodificada = ultima >= 2 ? `${segs.slice(0, ultima).join("/")}%2F${segs[ultima]}` : ruta;
    const primeraLetra = ruta.search(/[a-z]/i);
    const conLetraCodificada =
      primeraLetra === -1 ? ruta : `${ruta.slice(0, primeraLetra)}%${ruta.charCodeAt(primeraLetra).toString(16).toUpperCase()}${ruta.slice(primeraLetra + 1)}`;
    const alternada = ruta.replace(/[a-z]/gi, (c, i: number) => (i % 2 ? c.toUpperCase() : c.toLowerCase()));
    return [ruta, ruta.toUpperCase(), alternada, conBarraCodificada, conLetraCodificada];
  };

  it("H4 · con mayúsculas o codificadas, las páginas de cuenta y públicas se clasifican como Next las sirve, y el idioma sale en su forma de la lista", () => {
    for (const p of TABLA_3A) {
      for (const ruta of [`/${concreta(p)}`, ...locales.map((l) => `/${l}/${concreta(p)}`)]) {
        for (const v of variantes(ruta)) expect(clasificar(v).clase, v).toBe("cuenta");
      }
    }
    for (const p of [...PUBLICAS, ...PUBLICAS_SOLO_EN_UNTWICE]) {
      for (const ruta of [`/${concreta(p)}`, ...locales.map((l) => `/${l}/${concreta(p)}`)]) {
        for (const v of variantes(ruta)) expect(clasificar(v).clase, v).toBe("publica");
      }
    }
    expect(clasificar("/Login")).toEqual({ idioma: null, clase: "cuenta" });
    expect(clasificar("/en/LOGIN")).toEqual({ idioma: "en", clase: "cuenta" });
    expect(clasificar("/EN/login")).toEqual({ idioma: "en", clase: "cuenta" });
    expect(clasificar("/Es/Dashboard/account")).toEqual({ idioma: "es", clase: "cuenta" });
    expect(clasificar("/en/Invitacion/bvi_AbC")).toEqual({ idioma: "en", clase: "cuenta" });
    expect(clasificar("/en/PRICING")).toEqual({ idioma: "en", clase: "publica" });
    expect(clasificar("/EN")).toEqual({ idioma: "en", clase: "portada" });
  });

  it("H4 · ⛔ ningún route handler, fichero de public/ ni imagen opengraph-image se clasifica como página, escrito como se escriba", () => {
    const imagenes = [...ARBOL.imagenes, "how-it-works/twitter-image", "dashboard/opengraph-image", "login/opengraph-image", "pricing/opengraph-image"];
    const rutas = [
      ...ARBOL.handlers.map(concreta),
      ...ARBOL.ficheros,
      ...imagenes.flatMap((i) => [`/${i}`, ...locales.map((l) => `/${l}/${i}`)]),
    ];
    expect(rutas.length).toBeGreaterThan(100);
    for (const ruta of rutas) {
      for (const v of variantes(ruta)) {
        expect(clasificar(v).clase, v).toBe("otra");
        // Los dos ficheros de la raíz de la fase 4 (/llms.txt, /llms-full.txt),
        // escritos como se escriban, se mudan desde savings y su copia (308) y
        // desde app.untwice.com (307); nada más. Si volvieran a esperar a su
        // gemela, savings y su copia los servirían, y app.untwice.com los
        // mandaría allí (307).
        const fichero = FICHEROS_FASE_4.find((f) => f === decodeURIComponent(v).toLowerCase());
        const espera = fichero !== undefined && FICHEROS_QUE_ESPERAN.includes(fichero);
        for (const host of TODOS) {
          for (const encendido of INTERRUPTOR) {
            expect(decidir({ host, pathname: v, search: CONSULTA, cuentasEnApp: encendido, idiomaElegido: "ca" }), `${host}${v}`).toEqual(
              // El enlace de los correos es la única ruta de la API que la 3A mueve, y solo tal cual.
              v === "/auth/callback" && encendido && HOSTS_DE_SAVINGS.includes(host)
                ? { tipo: "redirigir", destino: `https://${HOST_APP}/auth/callback${CONSULTA}` }
                : fichero && !espera && HOSTS_DE_SAVINGS.includes(host)
                  ? { tipo: "mudada", destino: `https://untwice.com${fichero}${CONSULTA}` }
                  : fichero && host === HOST_APP
                    ? { tipo: "redirigir", destino: `https://${espera ? HOST_SAVINGS : "untwice.com"}${fichero}${CONSULTA}` }
                    : { tipo: "servir" },
            );
          }
        }
      }
    }
  });

  it("H4 · las legales (/pricing, /privacy), escritas como se escriban, nunca son páginas de cuenta: van a su gemela EXACTA de untwice.com (sin idioma, a la que elige el idioma allí)", () => {
    for (const legal of LEGALES) {
      for (const loc of [null, ...locales]) {
        const ruta = loc ? `/${loc}/${legal}` : `/${legal}`;
        const destino = gemela(legal, loc, CONSULTA);
        for (const v of variantes(ruta)) {
          expect(clasificar(v).clase, v).toBe("publica");
          for (const encendido of INTERRUPTOR) {
            for (const host of HOSTS_DE_SAVINGS) {
              expect(decidir({ host, pathname: v, search: CONSULTA, cuentasEnApp: encendido, idiomaElegido: "ca" }), `${host}${v}`).toEqual({ tipo: "mudada", destino });
            }
            // En app.untwice.com, directa a la gemela, con 307.
            expect(decidir({ host: HOST_APP, pathname: v, search: CONSULTA, cuentasEnApp: encendido }), v).toEqual({ tipo: "redirigir", destino });
            // En desarrollo y en los previews, se sirven ahí.
            for (const host of OTROS_HOSTS) {
              expect(decidir({ host, pathname: v, search: CONSULTA, cuentasEnApp: encendido, idiomaElegido: "ca" }), `${host}${v}`).toEqual({ tipo: "servir" });
            }
          }
        }
      }
    }
  });
});

describe("⛔ lo que no se redirige NUNCA: API, ficheros, opengraph-image", () => {
  it("ningún route handler redirige a otro host, en ningún host, con el interruptor apagado o encendido", async () => {
    for (const handler of ARBOL.handlers) {
      const ruta = concreta(handler);
      for (const host of TODOS) {
        for (const encendido of INTERRUPTOR) {
          // Las ÚNICAS excepciones de toda la tabla son el enlace de los correos
          // (3A) y los dos ficheros de la raíz de la fase 4 (/llms.txt,
          // /llms-full.txt) desde app.untwice.com y, cuando se mudan, desde
          // savings y su copia; cada una tiene su prueba más abajo.
          if (ruta === "/auth/callback" && encendido && HOSTS_DE_SAVINGS.includes(host)) continue;
          if (FICHEROS_FASE_4.includes(ruta) && host === HOST_APP) continue;
          if (FICHEROS_MUDADOS.includes(ruta) && HOSTS_DE_SAVINGS.includes(host)) continue;
          // El callback de verdad necesita un token para no acabar en /login.
          const consulta = ruta === "/auth/callback" ? "?token_hash=th_1&type=magiclink&next=%2Fen%2Fdashboard" : CONSULTA;
          const r = await pedir(host, ruta + consulta, encendido);
          expect(fueraDelHost(r), `${host}${ruta} [3A ${encendido ? "ON" : "off"}] → ${r.location}`).toBe(false);
          if (ruta !== "/auth/callback") expect(r.location, `${host}${ruta}`).toBeNull();
        }
      }
    }
  });

  it("solo tres route handlers conocen la regla de hosts: el enlace de los correos, «Salir» y el robots de app.untwice.com", () => {
    // `pedir` solo ejecuta el middleware y /auth/callback; del resto de la API
    // comprueba la regla. Si mañana otra ruta decide por host, tiene que
    // aparecer aquí y traer su propia prueba.
    const conRegla: string[] = [];
    const buscar = (dir: string, ruta: string[]) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        if (e.isDirectory()) buscar(`${dir}/${e.name}`, [...ruta, e.name]);
        else if (/^route\.(tsx?|jsx?)$/.test(e.name) && /hosts\/reglas/.test(readFileSync(`${dir}/${e.name}`, "utf8"))) {
          conRegla.push(`/${ruta.join("/")}`);
        }
      }
    };
    buscar(`${WEB}app`, []);
    expect(conRegla.sort()).toEqual(["/api/robots-de-app", "/auth/callback", "/auth/signout"]);
  });

  it("la API de licencias y lo que llaman Stripe, Supabase y los crons se sirve en savings.bivelio.com sin redirección", async () => {
    for (const ruta of API_QUE_NO_SE_MUEVE) {
      for (const encendido of INTERRUPTOR) {
        for (const host of TODOS) {
          expect(await pedir(host, ruta, encendido), `${host}${ruta} [3A ${encendido ? "ON" : "off"}]`).toEqual({ status: 200, location: null });
          expect(decidir({ host, pathname: ruta, search: "?x=1", cuentasEnApp: encendido })).toEqual({ tipo: "servir" });
        }
        // Nada por debajo de /api, /licenses ni /correo, exista hoy o no.
        for (const sub of [`${ruta}/x`, "/api/dashboard", "/api/login", "/licenses/login", "/correo/logo.png", "/correo/dashboard"]) {
          for (const host of TODOS) {
            expect(await pedir(host, sub, encendido), `${host}${sub}`).toEqual({ status: 200, location: null });
          }
        }
      }
    }
  });

  it("ningún fichero de public/ redirige (logo de los correos, fuentes, papers, datos del banco…)", async () => {
    for (const fichero of ARBOL.ficheros) {
      // Ninguno pasa por el middleware (lo fija también middleware-matcher.test.ts).
      expect(MATCHER.test(fichero), `${fichero} no debe pasar por el middleware`).toBe(false);
      for (const host of TODOS) {
        for (const encendido of INTERRUPTOR) {
          expect(await pedir(host, fichero, encendido), `${host}${fichero}`).toEqual({ status: 200, location: null });
        }
      }
    }
  });

  it("ninguna imagen opengraph-image/twitter-image redirige, en ningún idioma ni host (las incrustan los README de npm y PyPI)", async () => {
    // Las del árbol, más las que Next sirve por convención aunque hoy no existan.
    const imagenes = new Set([
      ...ARBOL.imagenes,
      "opengraph-image",
      "twitter-image",
      "how-it-works/twitter-image",
      "pricing/opengraph-image",
      "guides/opengraph-image",
      "guides/twitter-image",
      "guides/reducir-la-factura-de-openai/opengraph-image",
      "dashboard/opengraph-image",
      "dashboard/account/twitter-image",
      "invitacion/opengraph-image",
      "login/opengraph-image",
    ]);
    for (const imagen of imagenes) {
      for (const loc of locales) {
        for (const host of TODOS) {
          for (const encendido of INTERRUPTOR) {
            const r = await pedir(host, `/${loc}/${imagen}`, encendido);
            expect(r, `${host}/${loc}/${imagen} [3A ${encendido ? "ON" : "off"}]`).toEqual({ status: 200, location: null });
          }
        }
      }
    }
  });
});

describe("las páginas legales (/pricing y /privacy) se mudan a untwice.com desde el 11-12-2026 (decisión del CEO: «no dejes nada, lo quiero todo migrado y totalmente controlado»)", () => {
  /** Escritos a mano: en, es, ca y fr, a la suya; los otros ocho, a la inglesa; sin idioma, a la que elige el idioma en untwice.com. */
  const DESTINO: Record<string, string> = Object.fromEntries(
    [null, ...locales].map((loc) => [loc ?? "", loc === null ? "" : `${IDIOMAS_DE_UNTWICE.includes(loc) ? loc : "en"}/`]),
  );

  it("en savings.bivelio.com y en la copia de Vercel, 308 de un día a su gemela EXACTA, con la consulta entera, con el interruptor apagado o encendido", async () => {
    expect(DESTINO["es"]).toBe("es/");
    expect(DESTINO["it"]).toBe("en/");
    expect(DESTINO[""]).toBe("");
    for (const host of HOSTS_DE_SAVINGS) {
      for (const encendido of INTERRUPTOR) {
        for (const legal of LEGALES) {
          for (const loc of [null, ...locales]) {
            const ruta = loc ? `/${loc}/${legal}` : `/${legal}`;
            expect(await pedir(host, ruta + CONSULTA, encendido), `${host}${ruta}`).toEqual(mudada(`https://untwice.com/${DESTINO[loc ?? ""]}${legal}/${CONSULTA}`));
            expect(await pedir(host, ruta, encendido), `${host}${ruta}`).toEqual(mudada(`https://untwice.com/${DESTINO[loc ?? ""]}${legal}/`));
          }
        }
      }
    }
  });

  it("en app.untwice.com, directas a la misma gemela con 307 (sin pasar por savings: un salto)", async () => {
    for (const encendido of INTERRUPTOR) {
      for (const legal of LEGALES) {
        for (const loc of [null, ...locales]) {
          const ruta = loc ? `/${loc}/${legal}` : `/${legal}`;
          expect(await pedir(HOST_APP, ruta + CONSULTA, encendido), ruta).toEqual({ status: 307, location: `https://untwice.com/${DESTINO[loc ?? ""]}${legal}/${CONSULTA}` });
        }
      }
    }
  });

  it("la LICENSE-CLOUD.md (§5 y §6) cita EXACTAMENTE la gemela sin idioma de /privacy y /pricing (decisión del CEO, 11-12-2026: precios y privacidad viven en untwice.com): quien siga la dirección vieja de savings acaba en la misma página", async () => {
    const licencia = readFileSync(`${WEB}../../LICENSE-CLOUD.md`, "utf8").replace(/\s+/g, " ");
    expect(licencia).toContain(`is further described at ${gemela("privacy", null)}.`);
    expect(licencia).toContain(`as published at ${gemela("pricing", null)} (the "Published Pricing")`);
    expect(licencia).not.toMatch(/savings\.bivelio\.com\/(pricing|privacy)/);
    for (const legal of LEGALES) {
      expect(gemelaEnElSitioPublico(`/${legal}`, ""), legal).toBe(`https://untwice.com/${legal}/`);
      for (const host of HOSTS_DE_SAVINGS) expect(await pedir(host, `/${legal}`, false), `${host}/${legal}`).toEqual(mudada(`https://untwice.com/${legal}/`));
    }
  });

  it("en desarrollo y en los previews se sirven ahí (con idioma, 200; sin idioma, next-intl pone /en en el mismo host)", async () => {
    for (const host of OTROS_HOSTS) {
      for (const encendido of INTERRUPTOR) {
        for (const legal of LEGALES) {
          for (const loc of locales) {
            expect(await pedir(host, `/${loc}/${legal}${CONSULTA}`, encendido), `${host}/${loc}/${legal}`).toEqual({ status: 200, location: null });
          }
          expect(await pedir(host, `/${legal}${CONSULTA}`, encendido), `${host}/${legal}`).toEqual({ status: 307, location: `/en/${legal}${CONSULTA}` });
        }
      }
    }
  });
});

describe("FASE 4 (plan §3.4): página a página, las públicas de savings.bivelio.com y su copia se mudan a untwice.com con 308 de un día", () => {
  /** La tabla del código sin la lista de espera: el destino de cada página (desde el 11-12-2026, el mismo que con ella). */
  const SIN_ESPERAS = new Set<string>();

  it("la tabla de la fase 4 y la lista de espera reparten TODAS las públicas del árbol y la portada, sin repetir ninguna; las legales están en la tabla", () => {
    expect([...MUDADAS, ...ESPERAN].sort()).toEqual(["", ...PUBLICAS, ...PUBLICAS_SOLO_EN_UNTWICE].sort());
    expect(MUDADAS.length + ESPERAN.length).toBe(PUBLICAS.length + PUBLICAS_SOLO_EN_UNTWICE.length + 1);
    for (const legal of LEGALES) expect(Object.keys(TABLA_FASE_4), legal).toContain(legal);
    expect(CADUCIDAD_DE_LA_MUDANZA).toBe(CADUCIDAD);
  });

  it("la lista de espera del código es la de aquí (páginas y ficheros), y cada cosa que espera dice por qué y cuándo se vio", () => {
    const delCodigo = [...ESPERAN_A_SU_GEMELA.keys()].map((p) => (p === "guides/*" ? "guides/[slug]" : p));
    expect(delCodigo.sort()).toEqual([...ESPERAN, ...FICHEROS_QUE_ESPERAN].sort());
    expect(ESPERAN_A_SU_GEMELA.size).toBe(ESPERAN.length + FICHEROS_QUE_ESPERAN.length);
    for (const [pagina, motivo] of ESPERAN_A_SU_GEMELA) {
      expect(motivo.length, `motivo de «${pagina}»`).toBeGreaterThan(40);
      expect(motivo, `motivo de «${pagina}»: comprobado con GET y fechado`).toMatch(/GET, \d{2}-\d{2}-\d{4}/);
    }
    for (const fichero of FICHEROS_QUE_ESPERAN) expect(FICHEROS_FASE_4, fichero).toContain(fichero);
  });

  it("desde el 11-12-2026 (UnTwice #17 en producción) NADA espera a su gemela: las guías, el paper, la migración y /llms*.txt se mudan con 308 de un día desde savings y su copia, y van con 307 directos a untwice.com desde app.untwice.com, nunca a savings", async () => {
    expect([...ESPERAN_A_SU_GEMELA.keys()]).toEqual([]);
    expect(ESPERAN).toEqual([]);
    expect(FICHEROS_QUE_ESPERAN).toEqual([]);
    for (const pagina of ESPERABAN_HASTA_EL_11_12) expect(MUDADAS, pagina).toContain(pagina);
    for (const fichero of FICHEROS_QUE_ESPERABAN_HASTA_EL_11_12) expect(FICHEROS_MUDADOS, fichero).toContain(fichero);
    for (const encendido of INTERRUPTOR) {
      for (const pagina of ESPERABAN_HASTA_EL_11_12) {
        const cola = `/${concreta(pagina)}`;
        for (const loc of [null, ...locales]) {
          const ruta = loc ? `/${loc}${cola}` : cola;
          for (const host of HOSTS_DE_SAVINGS) expect(await pedir(host, ruta + CONSULTA, encendido), `${host}${ruta}`).toEqual(mudada(gemela(pagina, loc, CONSULTA)));
          expect(await pedir(HOST_APP, ruta + CONSULTA, encendido), `${HOST_APP}${ruta}`).toEqual({ status: 307, location: gemela(pagina, loc, CONSULTA) });
        }
      }
      for (const fichero of FICHEROS_QUE_ESPERABAN_HASTA_EL_11_12) {
        for (const host of HOSTS_DE_SAVINGS) expect(await pedir(host, fichero + CONSULTA, encendido), `${host}${fichero}`).toEqual(mudada(`https://untwice.com${fichero}${CONSULTA}`));
        expect(await pedir(HOST_APP, fichero + CONSULTA, encendido), `${HOST_APP}${fichero}`).toEqual({ status: 307, location: `https://untwice.com${fichero}${CONSULTA}` });
      }
    }
    // Las gemelas, escritas a mano (las mismas que se comprobaron con GET ese día: 200).
    expect(gemela("guides", "ca")).toBe("https://untwice.com/ca/guides/");
    expect(gemela("guides/[slug]", "fr")).toBe("https://untwice.com/fr/guides/reduce-openai-api-costs/");
    expect(gemela("guides/[slug]", "de")).toBe("https://untwice.com/en/guides/reduce-openai-api-costs/");
    expect(gemela("paper", "es")).toBe("https://untwice.com/es/paper/");
    expect(gemela("paper", null)).toBe("https://untwice.com/paper/");
    expect(gemela("migrate-to-0.5", null)).toBe("https://untwice.com/migrate-to-0.5");
    expect(gemela("guides/[slug]", null)).toBe("https://untwice.com/guides/reduce-openai-api-costs/");
  });

  it("el MECANISMO de la lista de espera sigue funcionando, para el día que haga falta devolver una página a savings (aquí, con una lista de ejemplo)", () => {
    const claveDelCodigo = (p: string) => (p === "guides/[slug]" ? "guides/*" : p);
    for (const pagina of Object.keys(TABLA_FASE_4)) {
      const espera = new Set([claveDelCodigo(pagina)]);
      const cola = pagina ? `/${concreta(pagina)}` : "";
      for (const loc of [null, ...locales]) {
        const ruta = loc ? `/${loc}${cola}` : cola || "/";
        // Esa página deja de mudarse: savings la sirve, y app.untwice.com la manda a savings, a la MISMA ruta.
        expect(gemelaEnElSitioPublico(ruta, CONSULTA, espera), ruta).toBeNull();
        for (const host of HOSTS_DE_SAVINGS) {
          expect(decidir({ host, pathname: ruta, search: CONSULTA, cuentasEnApp: true, esperan: espera }), `${host}${ruta}`).toEqual({ tipo: "servir" });
        }
        if (pagina !== "") {
          expect(decidir({ host: HOST_APP, pathname: ruta, search: CONSULTA, esperan: espera }), ruta).toEqual({ tipo: "redirigir", destino: `https://${HOST_SAVINGS}${ruta}${CONSULTA}` });
        }
        // …y solo esa: las demás siguen yendo a su gemela.
        for (const otra of Object.keys(TABLA_FASE_4).filter((o) => o !== pagina)) {
          const suya = otra ? `/${loc ?? "es"}/${concreta(otra)}` : `/${loc ?? "es"}`;
          expect(gemelaEnElSitioPublico(suya, "", espera), `${pagina} espera; ${suya}`).toBe(gemela(otra, loc ?? "es"));
        }
      }
    }
    // Los ficheros de la raíz no dependen de las páginas de la lista, solo de su propia fila (`/llms.txt`).
    expect(gemelaEnElSitioPublico("/llms.txt", "", new Set(Object.keys(TABLA_FASE_4).map(claveDelCodigo)))).toBe("https://untwice.com/llms.txt");
    for (const fichero of FICHEROS_FASE_4) {
      const espera = new Set([fichero]);
      expect(gemelaEnElSitioPublico(fichero, CONSULTA, espera), fichero).toBeNull();
      expect(gemelaEnElSitioPublico(fichero, CONSULTA, SIN_ESPERAS), fichero).toBe(`https://untwice.com${fichero}${CONSULTA}`);
      for (const host of HOSTS_DE_SAVINGS) expect(decidir({ host, pathname: fichero, search: CONSULTA, esperan: espera }), `${host}${fichero}`).toEqual({ tipo: "servir" });
      expect(decidir({ host: HOST_APP, pathname: fichero, search: CONSULTA, esperan: espera }), fichero).toEqual({ tipo: "redirigir", destino: `https://${HOST_SAVINGS}${fichero}${CONSULTA}` });
      for (const otro of FICHEROS_FASE_4.filter((o) => o !== fichero)) expect(gemelaEnElSitioPublico(otro, "", espera), `${fichero} espera; ${otro}`).toBe(`https://untwice.com${otro}`);
    }
  });

  it("cada página que YA se muda, en los 12 idiomas y sin idioma, va con 308 y `Cache-Control: max-age=86400` a su gemela EXACTA, con la consulta entera, con la 3A apagada o encendida", async () => {
    expect(MUDADAS.length).toBeGreaterThan(0);
    for (const host of HOSTS_DE_SAVINGS) {
      for (const encendido of INTERRUPTOR) {
        for (const pagina of MUDADAS) {
          const cola = pagina ? `/${concreta(pagina)}` : "";
          for (const loc of [null, ...locales]) {
            const ruta = loc ? `/${loc}${cola}` : cola || "/";
            expect(await pedir(host, ruta + CONSULTA, encendido), `${host}${ruta}`).toEqual(mudada(gemela(pagina, loc, CONSULTA)));
            // Y sin consulta, sin inventarse un «?».
            expect(await pedir(host, ruta, encendido), `${host}${ruta}`).toEqual(mudada(gemela(pagina, loc)));
          }
        }
        for (const fichero of FICHEROS_MUDADOS) {
          expect(await pedir(host, fichero + CONSULTA, encendido), `${host}${fichero}`).toEqual(mudada(`https://untwice.com${fichero}${CONSULTA}`));
          expect(await pedir(host, fichero, encendido), `${host}${fichero}`).toEqual(mudada(`https://untwice.com${fichero}`));
        }
      }
    }
  });

  it("⛔ si algo volviera a esperar a su gemela (hoy, nada), savings lo serviría como siempre (con idioma, 200; sin idioma, next-intl pone /en en el mismo host), con la 3A apagada o encendida; y un fichero que esperase, tal cual", async () => {
    for (const host of HOSTS_DE_SAVINGS) {
      for (const encendido of INTERRUPTOR) {
        for (const fichero of FICHEROS_QUE_ESPERAN) {
          expect(await pedir(host, fichero + CONSULTA, encendido), `${host}${fichero}`).toEqual({ status: 200, location: null });
          expect(gemelaEnElSitioPublico(fichero, ""), fichero).toBeNull();
        }
        for (const pagina of ESPERAN) {
          const cola = pagina ? `/${concreta(pagina)}` : "";
          for (const loc of locales) {
            expect(await pedir(host, `/${loc}${cola}${CONSULTA}`, encendido), `${host}/${loc}${cola}`).toEqual({ status: 200, location: null });
          }
          expect(await pedir(host, `${cola || "/"}${CONSULTA}`, encendido), `${host}${cola || "/"}`).toEqual({ status: 307, location: `/en${cola}${CONSULTA}` });
          expect(gemelaEnElSitioPublico(`/es${cola}`, ""), pagina).toBeNull();
        }
      }
    }
  });

  /**
   * Los destinos, escritos a mano, de TODA la tabla (`[página, ruta, gemela]`):
   * se comprueban en la regla sin lista de espera y, los de las que ya se
   * mudan (desde el 11-12-2026, todas), además en el middleware de verdad.
   */
  const DESTINOS: [string, string, string][] = [
    ["", "/", "https://untwice.com/"],
    ["", "/?gclid=Cj0K_abc", "https://untwice.com/?gclid=Cj0K_abc"],
    ["", "/en", "https://untwice.com/en/"],
    ["", "/es", "https://untwice.com/es/"],
    ["", "/ca", "https://untwice.com/ca/"],
    ["", "/fr", "https://untwice.com/fr/"],
    ["", "/de", "https://untwice.com/en/"],
    ["", "/vi?utm_source=x", "https://untwice.com/en/?utm_source=x"],
    ["pricing", "/pricing", "https://untwice.com/pricing/"],
    ["pricing", "/pricing?plan=team&gclid=1", "https://untwice.com/pricing/?plan=team&gclid=1"],
    ["pricing", "/en/pricing", "https://untwice.com/en/pricing/"],
    ["pricing", "/es/pricing", "https://untwice.com/es/pricing/"],
    ["pricing", "/ca/pricing?plan=pro", "https://untwice.com/ca/pricing/?plan=pro"],
    ["pricing", "/fr/pricing", "https://untwice.com/fr/pricing/"],
    ["pricing", "/de/pricing", "https://untwice.com/en/pricing/"],
    ["privacy", "/privacy", "https://untwice.com/privacy/"],
    ["privacy", "/en/privacy", "https://untwice.com/en/privacy/"],
    ["privacy", "/es/privacy", "https://untwice.com/es/privacy/"],
    ["privacy", "/ca/privacy", "https://untwice.com/ca/privacy/"],
    ["privacy", "/fr/privacy", "https://untwice.com/fr/privacy/"],
    ["privacy", "/it/privacy", "https://untwice.com/en/privacy/"],
    ["how-it-works", "/how-it-works", "https://untwice.com/how-it-works/"],
    ["how-it-works", "/es/how-it-works", "https://untwice.com/es/how-it-works/"],
    ["how-it-works", "/fr/how-it-works?gclid=1&x=%2F", "https://untwice.com/fr/how-it-works/?gclid=1&x=%2F"],
    ["how-it-works", "/it/how-it-works", "https://untwice.com/en/how-it-works/"],
    ["benchmarks", "/benchmarks", "https://untwice.com/benchmarks/"],
    ["benchmarks", "/en/benchmarks", "https://untwice.com/en/benchmarks/"],
    ["benchmarks", "/es/benchmarks?gclid=1&x=%2F", "https://untwice.com/es/benchmarks/?gclid=1&x=%2F"],
    ["benchmarks", "/ca/benchmarks", "https://untwice.com/ca/benchmarks/"],
    ["benchmarks", "/fr/benchmarks", "https://untwice.com/fr/benchmarks/"],
    ["benchmarks", "/pt/benchmarks", "https://untwice.com/en/benchmarks/"],
    ["kit", "/kit", "https://untwice.com/kit/"],
    ["kit", "/kit?a=b", "https://untwice.com/kit/?a=b"],
    ["kit", "/en/kit", "https://untwice.com/en/kit/"],
    ["kit", "/es/kit", "https://untwice.com/es/kit/"],
    ["kit", "/ca/kit?a=b", "https://untwice.com/ca/kit/?a=b"],
    ["kit", "/fr/kit", "https://untwice.com/fr/kit/"],
    ["kit", "/de/kit", "https://untwice.com/en/kit/"],
    ["guides", "/guides", "https://untwice.com/guides/"],
    ["guides", "/es/guides", "https://untwice.com/es/guides/"],
    ["guides", "/tr/guides", "https://untwice.com/en/guides/"],
    ["guides/[slug]", "/guides/reduce-openai-api-costs", "https://untwice.com/guides/reduce-openai-api-costs/"],
    ["guides/[slug]", "/ca/guides/claude-code-cost-per-request", "https://untwice.com/ca/guides/claude-code-cost-per-request/"],
    ["guides/[slug]", "/nl/guides/deduplicate-llm-requests", "https://untwice.com/en/guides/deduplicate-llm-requests/"],
    ["paper", "/paper", "https://untwice.com/paper/"],
    ["paper", "/paper?utm_source=arxiv", "https://untwice.com/paper/?utm_source=arxiv"],
    ["paper", "/es/paper", "https://untwice.com/es/paper/"],
    ["paper", "/pl/paper", "https://untwice.com/en/paper/"],
    ["migrate-to-0.5", "/migrate-to-0.5", "https://untwice.com/migrate-to-0.5"],
    ["migrate-to-0.5", "/fr/migrate-to-0.5", "https://untwice.com/fr/migrate-to-0.5"],
    ["migrate-to-0.5", "/id/migrate-to-0.5", "https://untwice.com/en/migrate-to-0.5"],
    // W3: las que solo existen en untwice.com (GET, 15-12-2026).
    ["startups", "/startups", "https://untwice.com/startups/"],
    ["startups", "/en/startups", "https://untwice.com/en/startups/"],
    ["startups", "/es/startups?utm_source=x", "https://untwice.com/es/startups/?utm_source=x"],
    ["startups", "/de/startups", "https://untwice.com/en/startups/"],
    ["partners", "/partners", "https://untwice.com/partners/"],
    ["partners", "/ca/partners", "https://untwice.com/ca/partners/"],
    ["partners", "/fr/partners", "https://untwice.com/fr/partners/"],
    ["partners", "/it/partners", "https://untwice.com/en/partners/"],
    ["repeat-check", "/repeat-check?a=b", "https://untwice.com/repeat-check/?a=b"],
    ["repeat-check", "/en/repeat-check", "https://untwice.com/en/repeat-check/"],
    ["repeat-check", "/es/repeat-check", "https://untwice.com/es/repeat-check/"],
    ["repeat-check", "/pt/repeat-check", "https://untwice.com/en/repeat-check/"],
    ["legal", "/legal", "https://untwice.com/legal/"],
    ["legal", "/fr/legal", "https://untwice.com/fr/legal/"],
    ["legal", "/ca/legal", "https://untwice.com/ca/legal/"],
    ["legal", "/vi/legal", "https://untwice.com/en/legal/"],
  ];

  it("los destinos, escritos a mano: en, es, ca y fr a los suyos; los otros ocho idiomas, a la inglesa; TODA ruta sin idioma, a su gemela sin idioma de untwice.com (que elige el idioma allí)", async () => {
    // Cada página de la tabla tiene, escrito a mano, su destino sin idioma, y es la gemela sin `/{idioma}/`.
    for (const p of Object.keys(TABLA_FASE_4)) {
      const sinIdioma = DESTINOS.filter(([pagina, ruta]) => pagina === p && clasificar(ruta.split("?")[0]!).idioma === null);
      expect(sinIdioma.length, `falta un destino sin idioma escrito a mano para «${p}»`).toBeGreaterThan(0);
      for (const [, , destino] of sinIdioma) expect(destino, p).not.toMatch(/^https:\/\/untwice\.com\/(en|es|ca|fr)\//);
    }
    for (const p of Object.keys(TABLA_FASE_4)) expect(DESTINOS.some(([pagina]) => pagina === p), `falta un destino escrito a mano para «${p}»`).toBe(true);
    for (const [pagina, ruta, destino] of DESTINOS) {
      const [pathname, search = ""] = ruta.split(/(?=\?)/);
      expect(gemelaEnElSitioPublico(pathname!, search, SIN_ESPERAS), ruta).toBe(destino);
      for (const host of HOSTS_DE_SAVINGS) {
        const r = await pedir(host, ruta, false);
        if (MUDADAS.includes(pagina)) expect(r, `${host}${ruta}`).toEqual(mudada(destino));
        else expect(fueraDelHost(r), `${host}${ruta} espera a su gemela → ${r.location}`).toBe(false);
      }
    }
    for (const [fichero, ruta, destino] of [
      ["/llms.txt", "/llms.txt", "https://untwice.com/llms.txt"],
      ["/llms-full.txt", "/llms-full.txt?x=1", "https://untwice.com/llms-full.txt?x=1"],
    ] as const) {
      const [pathname, search = ""] = ruta.split(/(?=\?)/);
      expect(gemelaEnElSitioPublico(pathname!, search, SIN_ESPERAS), ruta).toBe(destino);
      for (const host of HOSTS_DE_SAVINGS) {
        expect(await pedir(host, ruta, false), `${host}${ruta}`).toEqual(FICHEROS_MUDADOS.includes(fichero) ? mudada(destino) : { status: 200, location: null });
      }
    }
  });

  it("H4 · escritas como se escriban (mayúsculas, %, %2F) van a la gemela en minúsculas; una imagen, una ruta rota o una subpágina que no existe se quedan", async () => {
    const casos: [string, string, string][] = [
      ["how-it-works", "/EN/HOW-IT-WORKS", "https://untwice.com/en/how-it-works/"],
      ["pricing", "/EN/PRICING", "https://untwice.com/en/pricing/"],
      ["pricing", "/Pricing?Plan=Pro", "https://untwice.com/pricing/?Plan=Pro"],
      ["privacy", "/es/%70rivacy", "https://untwice.com/es/privacy/"],
      ["privacy", "/PRIVACY/", "https://untwice.com/privacy/"],
      ["benchmarks", "/Es/Benchmarks?A=B", "https://untwice.com/es/benchmarks/?A=B"],
      ["benchmarks", "/en/%62enchmarks", "https://untwice.com/en/benchmarks/"],
      ["benchmarks", "/FR/benchmarks/", "https://untwice.com/fr/benchmarks/"],
      ["kit", "/CA/KIT", "https://untwice.com/ca/kit/"],
      ["kit", "/%65s/kit", "https://untwice.com/es/kit/"],
      ["guides/[slug]", "/es/Guides/Reduce-OpenAI-API-Costs", "https://untwice.com/es/guides/reduce-openai-api-costs/"],
      ["guides/[slug]", "/en/guides%2Fclaude-code-cost-per-request", "https://untwice.com/en/guides/claude-code-cost-per-request/"],
      ["paper", "/en/%70aper", "https://untwice.com/en/paper/"],
      ["how-it-works", "/en/how-it-works/", "https://untwice.com/en/how-it-works/"],
      ["how-it-works", "/HOW-IT-WORKS", "https://untwice.com/how-it-works/"],
      ["guides/[slug]", "/Guides/Reduce-OpenAI-API-Costs?A=B", "https://untwice.com/guides/reduce-openai-api-costs/?A=B"],
      ["migrate-to-0.5", "/MIGRATE-TO-0.5", "https://untwice.com/migrate-to-0.5"],
      ["kit", "/%6Bit/", "https://untwice.com/kit/"],
      ["startups", "/EN/STARTUPS", "https://untwice.com/en/startups/"],
      ["partners", "/es/%70artners/", "https://untwice.com/es/partners/"],
      ["repeat-check", "/Repeat-Check?X=Y", "https://untwice.com/repeat-check/?X=Y"],
      ["legal", "/fr%2Flegal", "https://untwice.com/fr/legal/"],
    ];
    for (const [pagina, ruta, destino] of casos) {
      const [pathname, search = ""] = ruta.split(/(?=\?)/);
      expect(gemelaEnElSitioPublico(pathname!, search, SIN_ESPERAS), ruta).toBe(destino);
      if (!MUDADAS.includes(pagina)) continue;
      for (const host of HOSTS_DE_SAVINGS) expect(await pedir(host, ruta, false), `${host}${ruta}`).toEqual(mudada(destino));
    }
    for (const host of HOSTS_DE_SAVINGS) {
      for (const [fichero, ruta, destino] of [
        ["/llms.txt", "/LLMS.TXT", "https://untwice.com/llms.txt"],
        ["/llms-full.txt", "/%6Clms-full.txt", "https://untwice.com/llms-full.txt"],
      ] as const) {
        expect(gemelaEnElSitioPublico(ruta, "", SIN_ESPERAS), ruta).toBe(destino);
        const r = await pedir(host, ruta, false);
        if (FICHEROS_MUDADOS.includes(fichero)) expect(r, `${host}${ruta}`).toEqual(mudada(destino));
        else expect(r.status !== 308 && !fueraDelHost(r), `${host}${ruta} espera a su gemela → ${r.status} ${r.location}`).toBe(true);
      }
      for (const ruta of [
        "/en/how-it-works/opengraph-image",
        "/es/guides/reduce-openai-api-costs/opengraph-image",
        "/en/benchmarks/opengraph-image",
        "/es/kit/opengraph-image",
        "/en/opengraph-image",
        "/en/guides/%E0%A4%A",
        "/en/guides/una/otra",
        // Una guía que no está publicada es el 404 de savings, no un 308 de un día a un 404 de untwice.com.
        "/en/guides/not-a-guide",
        "/fr/guides/reducir-la-factura-de-openai",
        "/en/guides/a%20b",
        "/en/guides/%3Cscript%3E",
        "/en/how-it-works/x",
        "/en/benchmarks/x",
        "/en/kit/x",
        "/en/llms.txt",
        "/llms.txt/x",
        "/en/paper%2F..%2Fpricing",
        "/en/benchmarks%2F..%2Fpricing",
        // W3: solo la página exacta se muda; lo que cuelga de ella es el 404 propio.
        "/en/startups/x",
        "/en/startups/solicitar",
        "/en/partners/x",
        "/en/repeat-check/muestras",
        "/en/legal/x",
        "/en/startups/opengraph-image",
      ]) {
        const r = await pedir(host, ruta, false);
        expect(r.status, `${host}${ruta}`).not.toBe(308);
        expect(fueraDelHost(r), `${host}${ruta} → ${r.location}`).toBe(false);
        expect(gemelaEnElSitioPublico(ruta, "", SIN_ESPERAS), ruta).toBeNull();
      }
    }
  });

  it("el destino solo depende de la URL (por eso se puede guardar un día): ni la cookie de sesión, ni NEXT_LOCALE, ni Accept-Language lo cambian", async () => {
    const pide = async (host: string, ruta: string, cabeceras: Record<string, string>) => {
      const res = await middleware(new NextRequest(`https://${host}${ruta}`, { headers: { host, ...cabeceras } }));
      return { status: res.status, location: res.headers.get("location"), cache: res.headers.get("cache-control"), vary: res.headers.get("vary") };
    };
    for (const host of HOSTS_DE_SAVINGS) {
      for (const ruta of ["/", "/es", "/benchmarks", "/es/benchmarks", "/de/kit?x=1", "/kit", "/pricing", "/es/privacy", "/how-it-works", "/guides/reduce-openai-api-costs", "/migrate-to-0.5", ...FICHEROS_MUDADOS, ...DIRECCIONES_VIEJAS.keys()]) {
        const base = await pide(host, ruta, {});
        expect(base.status, ruta).toBe(308);
        expect(base.cache, ruta).toBe(CADUCIDAD);
        expect(base.vary, ruta).toBeNull();
        for (const cabeceras of [
          { cookie: "NEXT_LOCALE=ca; sb-abcdefghijklmnop-auth-token.0=base64-xxx" },
          { "accept-language": "fr-FR,fr;q=0.9" },
          { "accept-language": "ja", cookie: "NEXT_LOCALE=es" },
        ] as Record<string, string>[]) {
          expect(await pide(host, ruta, cabeceras), `${ruta} ${JSON.stringify(cabeceras)}`).toEqual(base);
        }
      }
    }
  });

  /**
   * LA LISTA DE LO QUE NO SE MUDA, ruta a ruta (plan §2, A–H, y las páginas de
   * cuenta, que son la fase 3A). Escrita a mano a propósito; la prueba de
   * abajo comprueba además que cada ruta de la API y cada fichero existen de
   * verdad en el árbol, para que la lista no mienta.
   */
  const API_DEL_PLAN = [
    // §2 A · lo que llaman los programas instalados.
    "/api/license/current", "/licenses/revocations", "/api/org/entitlements", "/api/metering/usage", "/api/metering/verification",
    // §2 B · otros servicios: Stripe, Supabase (correos de todos los productos), los crons y el vigilante.
    "/api/stripe/webhook", "/api/auth/correo", "/api/cron/cierre-extractos", "/api/cron/cobrar-asientos", "/api/cron/dunning",
    "/api/cron/facturar-extractos", "/api/cron/invariantes", "/api/cron/retencion", "/api/health/signing",
    // §2 C · el resto de la API.
    "/api/license/trial", "/api/license/measure", "/api/license/revoke", "/api/org", "/api/org/invitations", "/api/org/invitations/accept",
    "/api/org/invitations/preview", "/api/org/invitations/registrar", "/api/org/members", "/api/org/reference-hits",
    "/api/org/shadow-opportunities", "/api/org/transfer", "/api/org/verification-pairs", "/api/stripe/checkout", "/api/stripe/portal",
    "/api/billing/reconcile", "/api/skill/descargar", "/api/contacto", "/api/service-accounts",
    // §2 D · sesión (y el enlace de los correos).
    "/auth/refresh", "/auth/signout", "/auth/callback",
  ];
  const FICHEROS_DEL_PLAN = [
    // §2 E · carpetas y ficheros sueltos (una muestra real de cada carpeta).
    "/benchmarks/data/2026-10-01/banco-semanal-5bec174.json", "/brand/og-image-2026-12.jpg", "/brand/og-image.png", "/correo/untwice-logo.png",
    "/correo/logo-savings.png", "/data/ab-live.json", "/fonts/geist-latin-wght-normal.woff2", "/measure/reproduce.mjs",
    "/papers/bv-sala-savings-layer-arxiv-2612.39856v1.pdf", "/papers/bv-sala-savings-layer-v2.3-r1.pdf", "/vendor/bv-sala.js", "/videos/explica-1.mp4", "/favicon.ico", "/logo-bivelio.png",
    "/nvidia-inception-program.svg",
    // El favicon de UnTwice (11-12-2026, app/iconos-untwice.test.ts): lo pide el <head> de cada página, en los tres hosts.
    "/brand/untwice-favicon.svg", "/brand/untwice-favicon-32.png", "/brand/untwice-favicon-192.png", "/brand/untwice-apple-touch-icon.png",
    // Los dos de Apple en la raíz (12-12-2026): iOS y los lectores de enlaces los piden sin leer el <head>.
    "/apple-touch-icon.png", "/apple-touch-icon-precomposed.png",
    // §2 G · raíz.
    "/robots.txt", "/sitemap.xml",
  ];
  // §2 F · las imágenes que incrustan los README de npm y PyPI, también bajo las páginas que se mudan.
  const IMAGENES_DEL_PLAN = ["en", "es", "ca", "fr"].flatMap((l) =>
    ["how-it-works/opengraph-image", "opengraph-image", "twitter-image", "benchmarks/opengraph-image", "kit/opengraph-image", "guides/opengraph-image", "paper/twitter-image"].map((i) => `/${l}/${i}`),
  );
  // Las que esperan a su gemela (la portada incluida, si esperase), con y sin idioma, y los
  // ficheros que esperan: NADA desde el 11-12-2026 (UnTwice #17). Hasta ese día, las guías, el
  // paper, la migración y /llms*.txt. Las legales (§2 H) tampoco: se mudan desde el 11-12-2026
  // (decisión del CEO).
  const PAGINAS_QUE_SE_QUEDAN = [...ESPERAN.flatMap(conYSinIdioma), ...FICHEROS_QUE_ESPERAN];
  /**
   * §2 E · LOS INFORMES JSON DEL BANCO QUE ENLAZA untwice.com: las 24 URL de
   * savings.bivelio.com/benchmarks/data/… que aparecían en las páginas de
   * untwice.com (sus 32 URL del sitemap, más el paper, el índice de guías, la
   * migración y llms*.txt) el 11-12-2026, escritas a mano. Las 24 respondían
   * 200 en producción ese día (GET). Aquí: siguen sin mudarse en ningún host
   * y el build las genera (`informesServidos`).
   */
  const INFORMES_QUE_ENLAZA_UNTWICE = [
    "2026-09-28/bfcl-0431-claude-piloto.json", "2026-09-28/bfcl-0431-claude.json", "2026-09-28/bfcl-0431-gama-alta.json",
    "2026-09-28/bfcl-0431.json", "2026-09-28/bfcl.json", "2026-09-28/gsm8k-0431-claude.json", "2026-09-28/gsm8k-0431-gama-alta.json",
    "2026-09-28/gsm8k-0431.json", "2026-09-28/gsm8k.json", "2026-09-28/mt-bench-0431-claude.json", "2026-09-28/mt-bench-0431-gama-alta.json",
    "2026-09-28/mt-bench-0431.json", "2026-09-28/mt-bench.json", "2026-09-28/xstest-0431-claude.json", "2026-09-28/xstest-0431-gama-alta.json",
    "2026-09-28/xstest-0431.json", "2026-09-29/banco-semanal-105fe13.json", "2026-09-29/banco-semanal-d650c59.json",
    "2026-09-29/banco-semanal.json", "2026-09-29/sondas.json", "2026-09-30/banco-semanal-ca621e2.json",
    "2026-10-01/banco-semanal-5bec174.json", "2026-10-01/banco-semanal-b349d7a-gemini-31-pro-jornada-1.json",
    "2026-10-02/banco-semanal-b349d7a-gemini-31-pro-jornada-2.json",
  ].map((f) => `/benchmarks/data/${f}`);

  it("§2 E · los 24 informes JSON que enlaza untwice.com se siguen sirviendo en savings: el build los genera y ningún host los redirige", async () => {
    expect(INFORMES_QUE_ENLAZA_UNTWICE).toHaveLength(24);
    const servidos = new Set(informesServidos().map(({ fecha, fichero }) => `/benchmarks/data/${fecha}/${fichero}`));
    for (const ruta of INFORMES_QUE_ENLAZA_UNTWICE) {
      expect(servidos.has(ruta), `${ruta}: el build no lo genera`).toBe(true);
      expect(MATCHER.test(ruta), `${ruta} no debe pasar por el middleware`).toBe(false);
      for (const host of TODOS) {
        for (const encendido of INTERRUPTOR) {
          expect(await pedir(host, ruta, encendido), `${host}${ruta}`).toEqual({ status: 200, location: null });
        }
      }
    }
  });
  // Las de cuenta, con y sin idioma (su cambio es la 3A, con su interruptor).
  const CUENTA = TABLA_3A.flatMap(conYSinIdioma);

  it("⛔ lo que NO se muda, ruta a ruta, en savings.bivelio.com, en su copia y en app.untwice.com, con la 3A apagada o encendida: la API, los crons, /auth, /correo, los ficheros (los informes JSON y los PDF del paper incluidos), las imágenes, robots, el sitemap, lo que espere a su gemela (hoy, nada) y las de cuenta", async () => {
    for (const ruta of API_DEL_PLAN) expect(ARBOL.handlers.map(concreta), ruta).toContain(ruta);
    for (const ruta of FICHEROS_DEL_PLAN.filter((f) => !["/robots.txt", "/sitemap.xml"].includes(f) && !f.startsWith("/benchmarks/data/"))) {
      expect(ARBOL.ficheros, ruta).toContain(ruta);
    }
    const rutas = [...API_DEL_PLAN, ...FICHEROS_DEL_PLAN, ...INFORMES_QUE_ENLAZA_UNTWICE, ...IMAGENES_DEL_PLAN, ...PAGINAS_QUE_SE_QUEDAN, ...CUENTA];
    expect(rutas.length).toBeGreaterThan(300);
    for (const host of [...HOSTS_DE_SAVINGS, HOST_APP]) {
      for (const encendido of INTERRUPTOR) {
        for (const ruta of rutas) {
          const consulta = ruta === "/auth/callback" ? "?token_hash=th_1&type=magiclink&next=%2Fen%2Fdashboard" : CONSULTA;
          const r = await pedir(host, ruta + consulta, encendido);
          const donde = `${host}${ruta} [3A ${encendido ? "ON" : "off"}] → ${r.status} ${r.location}`;
          expect(r.status, donde).not.toBe(308);
          expect(r.location ?? "", donde).not.toMatch(/^https:\/\/untwice\.com/);
          expect(decidir({ host, pathname: ruta, search: consulta, cuentasEnApp: encendido }).tipo, donde).not.toBe("mudada");
          // Nada de esto sale del host, salvo, con la 3A y desde savings o su
          // copia, las de cuenta y el enlace de los correos (a app.untwice.com:
          // su prueba está más abajo), y, desde app.untwice.com, lo que espere
          // a su gemela (hoy, nada), que iría a la MISMA ruta de savings (307,
          // como desde la fase 1). Ahí no hay más salidas.
          const loLlevaLa3A = encendido && host !== HOST_APP && (CUENTA.includes(ruta) || ruta === "/auth/callback");
          const esperaYEstaEnApp = host === HOST_APP && PAGINAS_QUE_SE_QUEDAN.includes(ruta);
          if (esperaYEstaEnApp) expect(r, donde).toEqual({ status: 307, location: `https://${HOST_SAVINGS}${ruta}${consulta}` });
          else if (!loLlevaLa3A) expect(fueraDelHost(r), donde).toBe(false);
          // Lo de la API y los ficheros, además, se sirve tal cual: ni siquiera dentro del host.
          if (!CUENTA.includes(ruta) && !PAGINAS_QUE_SE_QUEDAN.includes(ruta) && !ruta.startsWith("/auth/")) expect(r, donde).toEqual({ status: 200, location: null });
        }
      }
    }
  });
});

describe("interruptor APAGADO (lo de hoy): savings.bivelio.com no manda a nadie a app.untwice.com", () => {
  it("ninguna página de cuenta (ni ninguna que esperase a su gemela: hoy, ninguna) sale del host, y las que ya traen idioma se sirven", async () => {
    for (const host of [...HOSTS_DE_SAVINGS, ...OTROS_HOSTS]) {
      for (const pagina of [...TABLA_3A, ...ESPERAN]) {
        const cola = pagina ? `/${concreta(pagina)}` : "";
        for (const loc of locales) {
          expect(await pedir(host, `/${loc}${cola}${CONSULTA}`, false), `${host}/${loc}${cola}`).toEqual({ status: 200, location: null });
        }
        // Sin idioma: lo de siempre, next-intl lleva a /en/… en el mismo host
        // (también /migrate-to-0.5, que hasta la fase 4 llevaba next.config con un 301).
        expect(await pedir(host, `${cola || "/"}${CONSULTA}`, false), `${host}${cola || "/"}`).toEqual({ status: 307, location: `/en${cola}${CONSULTA}` });
      }
    }
  });

  it("en un preview de Vercel, localhost u otro dominio tampoco se muda ninguna pública: se sirven ahí (la fase 4 es solo de savings y su copia)", async () => {
    for (const host of OTROS_HOSTS) {
      for (const encendido of INTERRUPTOR) {
        for (const pagina of Object.keys(TABLA_FASE_4)) {
          const cola = pagina ? `/${concreta(pagina)}` : "";
          for (const loc of locales) {
            expect(await pedir(host, `/${loc}${cola}${CONSULTA}`, encendido), `${host}/${loc}${cola}`).toEqual({ status: 200, location: null });
          }
          // Sin idioma, next-intl pone el suyo en el mismo host (también a
          // /migrate-to-0.5, que hasta la fase 4 llevaba next.config con un 301).
          expect(await pedir(host, `${cola || "/"}${CONSULTA}`, encendido), `${host}${cola || "/"}`).toEqual({ status: 307, location: `/en${cola}${CONSULTA}` });
        }
        for (const fichero of FICHEROS_FASE_4) {
          expect(await pedir(host, fichero + CONSULTA, encendido), `${host}${fichero}`).toEqual({ status: 200, location: null });
        }
      }
    }
  });

  it("el enlace de los correos se canjea en el host al que llega", async () => {
    for (const host of [...HOSTS_DE_SAVINGS, ...OTROS_HOSTS]) {
      const r = await pedir(host, "/auth/callback?token_hash=th_apagado&type=magiclink&next=%2Fes%2Fdashboard%2Faccount", false);
      expect(r, host).toEqual({ status: 307, location: "/es/dashboard/account" });
      expect(canjes, host).toEqual(["th_apagado"]);
      canjes.length = 0;
    }
  });

  it("solo el valor «1» lo enciende", () => {
    for (const v of [undefined, "", "0", "false", "true", "on", "yes", " 1", "1 ", "01"]) expect(cuentasEnAppUntwice(v), String(v)).toBe(false);
    expect(cuentasEnAppUntwice("1")).toBe(true);
    vi.stubEnv(INTERRUPTOR_3A, "");
    expect(cuentasEnAppUntwice()).toBe(false);
    vi.stubEnv(INTERRUPTOR_3A, "1");
    expect(cuentasEnAppUntwice()).toBe(true);
  });
});

describe("interruptor ENCENDIDO (fase 3A): las páginas de cuenta van a su gemela de app.untwice.com", () => {
  it("cada página de la tabla §3.1 va EXACTAMENTE a la misma ruta, con la consulta entera y 307, en los doce idiomas y sin idioma", async () => {
    for (const host of HOSTS_DE_SAVINGS) {
      for (const pagina of TABLA_3A) {
        const cola = `/${concreta(pagina)}`;
        for (const ruta of [cola, ...locales.map((l) => `/${l}${cola}`)]) {
          expect(await pedir(host, ruta + CONSULTA, true), `${host}${ruta}`).toEqual({
            status: 307,
            location: `https://${HOST_APP}${ruta}${CONSULTA}`,
          });
          // Y sin consulta, sin inventarse un «?».
          expect((await pedir(host, ruta, true)).location, `${host}${ruta}`).toBe(`https://${HOST_APP}${ruta}`);
        }
      }
    }
  });

  it("H4 · con mayúsculas o %2F también van a app.untwice.com, SIEMPRE a la ruta y la consulta originales (el token de una invitación distingue mayúsculas)", async () => {
    for (const host of HOSTS_DE_SAVINGS) {
      for (const ruta of [
        "/Login",
        "/en/LOGIN",
        "/en/Login?next=%2Fes%2Fdashboard",
        "/EN/login",
        "/en/login%2F",
        "/en/Dashboard/account?checkout=success",
        "/en/DASHBOARD/account",
        "/en/dashboard%2Faccount?plan=pro",
        "/es/Signup/Success",
        "/es/invitacion/bvi_AbCdEf-XyZ?x=Y",
        "/es/Invitacion/bvi_AbCdEf-XyZ",
      ]) {
        expect(await pedir(host, ruta, true), `${host}${ruta}`).toEqual({ status: 307, location: `https://${HOST_APP}${ruta}` });
        // Apagado, se sirven (o next-intl pone el idioma) en el mismo host, como hoy.
        expect(fueraDelHost(await pedir(host, ruta, false)), `${host}${ruta}`).toBe(false);
      }
    }
  });

  it("H9 · una ruta de cuenta SIN idioma se lleva a app.untwice.com el de la cookie NEXT_LOCALE, en el mismo salto", async () => {
    const conCookie = async (host: string, ruta: string, cookie: string, encendido = true) => {
      vi.stubEnv(INTERRUPTOR_3A, encendido ? "1" : "");
      const res = await middleware(new NextRequest(`https://${host}${ruta}`, { headers: { host, cookie } }));
      return { status: res.status, location: res.headers.get("location") };
    };
    for (const host of HOSTS_DE_SAVINGS) {
      for (const ruta of ["/login", "/signup", "/dashboard", "/dashboard/install", "/dashboard/account", "/Dashboard/install", "/invitacion/bvi_AbC"]) {
        for (const loc of locales) {
          expect(await conCookie(host, ruta + CONSULTA, `bv_consent=granted; NEXT_LOCALE=${loc}`), `${host}${ruta} ${loc}`).toEqual({
            status: 307,
            location: `https://${HOST_APP}/${loc}${ruta}${CONSULTA}`,
          });
        }
        // Sin cookie, o con una que no es un idioma de la lista: la ruta tal cual (allí elige next-intl, por el navegador).
        for (const cookie of ["", "NEXT_LOCALE=xx", "NEXT_LOCALE=EN", 'NEXT_LOCALE="><script>', "XNEXT_LOCALE=es", "NEXT_LOCALE=es/../evil"]) {
          expect(await conCookie(host, ruta, cookie), `${host}${ruta} [${cookie}]`).toEqual({ status: 307, location: `https://${HOST_APP}${ruta}` });
        }
      }
      // Con idioma en la ruta, manda la ruta: la cookie no cambia nada.
      expect(await conCookie(host, "/es/dashboard/install", "NEXT_LOCALE=ca")).toEqual({ status: 307, location: `https://${HOST_APP}/es/dashboard/install` });
      // Las públicas se mudan a untwice.com sin mirar la cookie (el 308 solo depende de la URL).
      expect(await conCookie(host, "/pricing", "NEXT_LOCALE=ca")).toEqual({ status: 308, location: "https://untwice.com/pricing/" });
      expect(await conCookie(host, "/ca/pricing", "NEXT_LOCALE=es")).toEqual({ status: 308, location: "https://untwice.com/ca/pricing/" });
      expect(await conCookie(host, "/how-it-works", "NEXT_LOCALE=ca")).toEqual({ status: 308, location: "https://untwice.com/how-it-works/" });
      // Apagado: lo de hoy, next-intl elige en este host por la cookie.
      expect(await conCookie(host, "/dashboard/install", "NEXT_LOCALE=ca", false)).toEqual({ status: 307, location: `https://${host}/ca/dashboard/install` });
    }
    // En app.untwice.com y en los demás hosts la cookie no saca a nadie del host.
    for (const host of [HOST_APP, ...OTROS_HOSTS]) {
      const r = await conCookie(host, "/dashboard/install", "NEXT_LOCALE=ca");
      expect(r.location, host).toBe(`https://${host}/ca/dashboard/install`);
    }
    // La regla pura: solo un idioma de la lista, y solo sin idioma en la ruta.
    expect(decidir({ host: HOST_SAVINGS, pathname: "/login", search: "", cuentasEnApp: true, idiomaElegido: "fr" })).toEqual({ tipo: "redirigir", destino: `https://${HOST_APP}/fr/login` });
    expect(decidir({ host: HOST_SAVINGS, pathname: "/login", search: "", cuentasEnApp: true, idiomaElegido: "ja" })).toEqual({ tipo: "redirigir", destino: `https://${HOST_APP}/login` });
    expect(decidir({ host: HOST_SAVINGS, pathname: "/login", search: "", cuentasEnApp: false, idiomaElegido: "fr" })).toEqual({ tipo: "servir" });
    expect(idiomaDeLaCookie("a=1; NEXT_LOCALE=xx; NEXT_LOCALE=pt")).toBe("pt");
    expect(idiomaDeLaCookie("NEXT_LOCALE= de ")).toBe("de");
    expect(idiomaDeLaCookie(null)).toBeNull();
  });

  it("todo lo que cuelga del panel también, aunque la página no exista todavía", async () => {
    for (const host of HOSTS_DE_SAVINGS) {
      const ruta = "/es/dashboard/una/pagina/nueva?codigo=BF85";
      expect(await pedir(host, ruta, true)).toEqual({ status: 307, location: `https://${HOST_APP}${ruta}` });
    }
  });

  it("⛔ /auth/callback va a app.untwice.com con la consulta ENTERA y sin gastar el token", async () => {
    const consulta = "?token_hash=th_de_un_solo_uso&type=signup&next=%2Fca%2Fdashboard%2Faccount%3Fcodigo%3DBF85&gclid=Cj0K_abc-123";
    for (const host of HOSTS_DE_SAVINGS) {
      const r = await pedir(host, `/auth/callback${consulta}`, true);
      expect(r, host).toEqual({ status: 307, location: `https://${HOST_APP}/auth/callback${consulta}` });
      expect(canjes, "el token se canjea en app.untwice.com, no aquí").toEqual([]);
    }
  });

  it("en app.untwice.com y en los demás hosts el enlace se canjea donde llega (si no, sería un bucle)", async () => {
    for (const host of [HOST_APP, ...OTROS_HOSTS]) {
      const r = await pedir(host, "/auth/callback?token_hash=th_app&type=magiclink&next=%2Fes%2Fdashboard", true);
      expect(r, host).toEqual({ status: 307, location: "/es/dashboard" });
      expect(canjes, host).toEqual(["th_app"]);
      canjes.length = 0;
    }
  });

  it("una pública que esperase a su gemela (hoy, ninguna) seguiría en savings.bivelio.com: la 3A no la mueve (las demás son la fase 4, arriba)", async () => {
    for (const host of HOSTS_DE_SAVINGS) {
      for (const pagina of ESPERAN) {
        const cola = pagina ? `/${concreta(pagina)}` : "";
        for (const loc of locales) {
          expect(await pedir(host, `/${loc}${cola}${CONSULTA}`, true), `${host}/${loc}${cola}`).toEqual({ status: 200, location: null });
        }
      }
    }
  });

  it("un preview de Vercel, localhost u otro dominio no redirigen nada: solo los dos hosts nombrados", async () => {
    for (const host of OTROS_HOSTS) {
      for (const pagina of TABLA_3A) {
        const ruta = `/es/${concreta(pagina)}${CONSULTA}`;
        expect(await pedir(host, ruta, true), `${host}${ruta}`).toEqual({ status: 200, location: null });
      }
    }
  });
});

describe("app.untwice.com (plan §3.2), igual con el interruptor apagado que encendido", () => {
  it("las páginas de cuenta se SIRVEN ahí (nunca rebotan a savings: sería un bucle con la 3A)", async () => {
    for (const encendido of INTERRUPTOR) {
      for (const pagina of TABLA_3A) {
        for (const loc of locales) {
          const ruta = `/${loc}/${concreta(pagina)}${CONSULTA}`;
          expect(await pedir(HOST_APP, ruta, encendido), ruta).toEqual({ status: 200, location: null });
        }
        // Sin idioma (las imprimen los programas instalados): lo elige next-intl, ahí mismo.
        const ruta = `/${concreta(pagina)}${CONSULTA}`;
        expect(await pedir(HOST_APP, ruta, encendido), ruta).toEqual({ status: 307, location: `/en${ruta}` });
      }
    }
  });

  /** Las cookies de una sesión de Supabase, como las deja `@supabase/ssr` (a trozos). */
  const CON_SESION = "NEXT_LOCALE=es; sb-abcdefghijklmnop-auth-token.0=base64-xxx; sb-abcdefghijklmnop-auth-token.1=yyy";
  const enApp = async (rutaYConsulta: string, cabeceras: Record<string, string> = {}) => {
    const res = await middleware(new NextRequest(`https://${HOST_APP}${rutaYConsulta}`, { headers: { host: HOST_APP, ...cabeceras } }));
    return { status: res.status, location: res.headers.get("location") };
  };

  it("/<idioma> SIN sesión va directo al acceso de ese idioma, en un solo salto y con la consulta (no al panel: serían 4 saltos de vuelta al acceso)", async () => {
    for (const encendido of INTERRUPTOR) {
      for (const loc of locales) {
        expect(await pedir(HOST_APP, `/${loc}`, encendido), loc).toEqual({ status: 307, location: `/${loc}/login` });
        expect(await pedir(HOST_APP, `/${loc}${CONSULTA}`, encendido), loc).toEqual({ status: 307, location: `/${loc}/login${CONSULTA}` });
        // El destino se SIRVE: la cadena acaba ahí.
        expect(await pedir(HOST_APP, `/${loc}/login${CONSULTA}`, encendido), loc).toEqual({ status: 200, location: null });
      }
    }
  });

  it("/<idioma> CON cookie de sesión va al panel de ese idioma, con la consulta", async () => {
    for (const loc of locales) {
      expect(await enApp(`/${loc}`, { cookie: CON_SESION }), loc).toEqual({ status: 307, location: `https://${HOST_APP}/${loc}/dashboard` });
      expect(await enApp(`/${loc}${CONSULTA}`, { cookie: CON_SESION }), loc).toEqual({
        status: 307,
        location: `https://${HOST_APP}/${loc}/dashboard${CONSULTA}`,
      });
    }
  });

  it("/ va al acceso (sin sesión) o al panel (con ella) en el idioma que elige next-intl, en un solo salto", async () => {
    const raiz = (cabeceras: Record<string, string>, consulta = "") => enApp(`/${consulta}`, cabeceras);
    expect(await raiz({})).toEqual({ status: 307, location: `https://${HOST_APP}/en/login` });
    expect(await raiz({ "accept-language": "ja" })).toEqual({ status: 307, location: `https://${HOST_APP}/en/login` });
    expect(await raiz({ "accept-language": "es-ES,es;q=0.9" })).toEqual({ status: 307, location: `https://${HOST_APP}/es/login` });
    expect(await raiz({ cookie: "NEXT_LOCALE=ca", "accept-language": "en-US" })).toEqual({ status: 307, location: `https://${HOST_APP}/ca/login` });
    expect(await raiz({ "accept-language": "fr" }, CONSULTA)).toEqual({ status: 307, location: `https://${HOST_APP}/fr/login${CONSULTA}` });

    expect(await raiz({ cookie: CON_SESION, "accept-language": "en-US" })).toEqual({ status: 307, location: `https://${HOST_APP}/es/dashboard` });
    expect(await raiz({ cookie: "sb-abcdefghijklmnop-auth-token=zzz", "accept-language": "fr" }, CONSULTA)).toEqual({
      status: 307,
      location: `https://${HOST_APP}/fr/dashboard${CONSULTA}`,
    });
  });

  it("la cookie de sesión se reconoce por su nombre; el code-verifier del PKCE y las cookies ajenas no cuentan", () => {
    for (const nombres of [["sb-abc-auth-token"], ["NEXT_LOCALE", "sb-abc-auth-token.0", "sb-abc-auth-token.1"]]) {
      expect(hayCookieDeSesion(nombres), nombres.join()).toBe(true);
    }
    for (const nombres of [[], ["NEXT_LOCALE"], ["sb-abc-auth-token-code-verifier"], ["bv_consent"], ["xsb-abc-auth-token"], ["sb--auth-token"]]) {
      expect(hayCookieDeSesion(nombres), nombres.join()).toBe(false);
    }
    // Con nombre propio (NEXT_PUBLIC_BVSALA_COOKIE_SESION) solo cuenta ESA.
    expect(hayCookieDeSesion(["bvsala-auth-token.0"], "bvsala-auth-token")).toBe(true);
    expect(hayCookieDeSesion(["bvsala-auth-token"], "bvsala-auth-token")).toBe(true);
    expect(hayCookieDeSesion(["sb-abc-auth-token", "bvsala-auth-token-code-verifier"], "bvsala-auth-token")).toBe(false);
    // Sin cookie, la regla pura va al acceso: es el valor por defecto.
    expect(decidir({ host: HOST_APP, pathname: "/es", search: "" })).toEqual({ tipo: "redirigir", destino: `https://${HOST_APP}/es/login` });
    expect(decidir({ host: HOST_APP, pathname: "/", search: "", conSesion: true })).toEqual({ tipo: "portada-de-app-sin-idioma", pagina: "dashboard" });
  });

  it("la cookie de sesión no cambia NADA en savings.bivelio.com ni en los demás hosts", async () => {
    for (const encendido of INTERRUPTOR) {
      vi.stubEnv(INTERRUPTOR_3A, encendido ? "1" : "");
      for (const host of [...HOSTS_DE_SAVINGS, ...OTROS_HOSTS]) {
        for (const ruta of ["/", "/es", "/es/pricing", "/es/login", "/es/dashboard"]) {
          const pide = async (cookie: string) => {
            const res = await middleware(new NextRequest(`https://${host}${ruta}`, { headers: { host, cookie } }));
            return { status: res.status, location: res.headers.get("location") };
          };
          expect(await pide(CON_SESION), `${host}${ruta}`).toEqual(await pide("NEXT_LOCALE=es"));
        }
      }
    }
  });

  it("los enlaces «al inicio» salen al sitio público: en, es, ca y fr a la suya (las sirve untwice.com desde la fase 4), y los demás idiomas a /en/", () => {
    expect(HOST_SITIO_PUBLICO).toBe("untwice.com");
    const fuera = (href: string) => ({ tipo: "fuera", href, pestanaNueva: false });
    for (const loc of locales) {
      const portada = `https://untwice.com/${IDIOMAS_DE_UNTWICE.includes(loc) ? loc : "en"}/`;
      expect(enlaceEnElHostDeCuentas("/", loc), loc).toEqual(fuera(portada));
      expect(enlaceEnElHostDeCuentas("/#offers", loc), loc).toEqual(fuera(`${portada}#offers`));
      expect(enlaceEnElHostDeCuentas("/#sdk-install", loc), loc).toEqual(fuera(`${portada}#sdk-install`));
      // La consulta viaja con el enlace, como en cualquier otra gemela.
      expect(enlaceEnElHostDeCuentas("/?x=1#offers", loc), loc).toEqual(fuera(`${portada}?x=1#offers`));
    }
    expect(enlaceEnElHostDeCuentas("/", "xx")).toEqual(fuera("https://untwice.com/en/"));
  });

  it("los enlaces a páginas públicas van DIRECTOS a su gemela de untwice.com (sin el 307), sin el Link de Next (ni precarga ni fetch al pulsar), y se abren EN OTRA PESTAÑA (AUTH-M1); los de cuenta y los de fuera se quedan como están", () => {
    for (const pagina of [...PUBLICAS, ...PUBLICAS_SOLO_EN_UNTWICE]) {
      const ruta = `/${concreta(pagina)}`;
      for (const [cola, consulta, ancla] of [["", "", ""], ["#oferta", "", "#oferta"], ["?plan=pro", "?plan=pro", ""], ["?plan=pro#oferta", "?plan=pro", "#oferta"]]) {
        for (const loc of locales) {
          const esperado = { tipo: "fuera", href: gemela(pagina, loc, consulta) + ancla, pestanaNueva: true };
          expect(enlaceEnElHostDeCuentas(ruta + cola, loc), `${loc} ${ruta + cola}`).toEqual(esperado);
          // Igual con la 3A encendida o apagada: en app.untwice.com el interruptor no cuenta.
          for (const encendido of INTERRUPTOR) {
            expect(tratoDelEnlace({ ruta: ruta + cola, idioma: loc, host: HOST_APP, cuentasEnApp: encendido })).toEqual(esperado);
          }
        }
      }
    }
    // Lo que no tiene gemela (una guía que no existe) sigue siendo un <a> a la misma ruta, que el 307 lleva al índice de guías (app-H10).
    expect(enlaceEnElHostDeCuentas("/guides/una-guia", "es")).toEqual({ tipo: "sin-next", origen: "", pestanaNueva: true });
    for (const pagina of TABLA_3A) {
      expect(enlaceEnElHostDeCuentas(`/${concreta(pagina)}?next=%2Fes`, "es"), pagina).toEqual({ tipo: "igual" });
    }
    for (const ruta of ["https://untwice.com/", "//evil.com", "mailto:a@b.c", "#ancla", "", "/api/health", "/no-existe"]) {
      expect(enlaceEnElHostDeCuentas(ruta, "es"), ruta).toEqual({ tipo: "igual" });
    }
  });

  it("una pública que esperase a su gemela (hoy, ninguna: desde el 11-12-2026 todas van a untwice.com; el mecanismo tiene además su prueba arriba) iría a la MISMA ruta y consulta de savings.bivelio.com, con 307", async () => {
    for (const encendido of INTERRUPTOR) {
      for (const pagina of QUE_SE_QUEDAN) {
        const cola = `/${concreta(pagina)}`;
        for (const ruta of [cola, ...locales.map((l) => `/${l}${cola}`)]) {
          expect(await pedir(HOST_APP, ruta + CONSULTA, encendido), ruta).toEqual({
            status: 307,
            location: `https://${HOST_SAVINGS}${ruta}${CONSULTA}`,
          });
        }
      }
    }
  });

  it("fase 4 · las que se han mudado van DIRECTAS a su gemela de untwice.com, con 307 y la consulta (sin pasar por savings: un solo salto)", async () => {
    expect(MUDADAS.filter(Boolean).length).toBeGreaterThan(0);
    for (const encendido of INTERRUPTOR) {
      for (const pagina of MUDADAS.filter(Boolean)) {
        const cola = `/${concreta(pagina)}`;
        for (const loc of [null, ...locales]) {
          const ruta = loc ? `/${loc}${cola}` : cola;
          expect(await pedir(HOST_APP, ruta + CONSULTA, encendido), ruta).toEqual({ status: 307, location: gemela(pagina, loc, CONSULTA) });
          expect(await pedir(HOST_APP, ruta, encendido), ruta).toEqual({ status: 307, location: gemela(pagina, loc) });
        }
      }
      // La portada de este host sigue siendo el acceso o el panel (arriba), y
      // los ficheros de la raíz van a los de untwice.com, también con 307 (si
      // volvieran a esperar a su gemela, a los de savings).
      expect(await pedir(HOST_APP, "/es", encendido)).toEqual({ status: 307, location: "/es/login" });
      for (const fichero of FICHEROS_FASE_4) {
        const donde = FICHEROS_QUE_ESPERAN.includes(fichero) ? `https://${HOST_SAVINGS}` : "https://untwice.com";
        expect(await pedir(HOST_APP, fichero + CONSULTA, encendido), fichero).toEqual({ status: 307, location: `${donde}${fichero}${CONSULTA}` });
        expect(await pedir(HOST_APP, fichero, encendido), fichero).toEqual({ status: 307, location: `${donde}${fichero}` });
      }
    }
  });

  it("una ruta que no existe se queda en su host (la 404 propia), no rebota", async () => {
    for (const encendido of INTERRUPTOR) {
      expect(await pedir(HOST_APP, "/es/no-existe", encendido)).toEqual({ status: 200, location: null });
    }
  });

  it("el host se reconoce con puerto, en mayúsculas o con punto final; un subdominio parecido no cuela", () => {
    for (const h of ["app.untwice.com", "APP.UnTwice.com", "app.untwice.com:443", "app.untwice.com."]) expect(hostDe(h), h).toBe(HOST_APP);
    for (const h of ["app.untwice.com.evil.com", "xapp.untwice.com", "untwice.com", "app-untwice.com", "", null, undefined]) {
      expect(hostDe(h), String(h)).not.toBe(HOST_APP);
      expect(decidir({ host: h, pathname: "/en/pricing", search: "", cuentasEnApp: true })).toEqual({ tipo: "servir" });
    }
  });
});

describe("los enlaces de cuenta fuera de app.untwice.com (H6, AUTH-M2, M1)", () => {
  const ENLACES_DE_CUENTA = ["/login", "/signup", "/signup?next=%2Fes%2Fdashboard%3Fplan%3Dpro", "/dashboard", "/dashboard/account#plan", "/dashboard/install", "/invitacion/bvi_AbC", "/reset-password"];
  const OTROS_ENLACES = ["/api/skill/descargar", "/no-existe", "https://untwice.com/", "//evil.com", "#ancla"];
  /**
   * Fase 4: enlaces a páginas de la tabla (`[página, enlace]`). Las que ya se
   * han mudado (desde el 11-12-2026, todas) son un `<a>`; las que esperasen a
   * su gemela, el `Link` de siempre.
   */
  const ENLACES_DE_LA_FASE_4: [string, string][] = [
    ["", "/"],
    ["", "/#offers"],
    ["", "/?x=1#offers"],
    ["pricing", "/pricing"],
    ["pricing", "/pricing#oferta"],
    ["pricing", "/pricing?plan=pro#oferta"],
    ["privacy", "/privacy"],
    ["how-it-works", "/how-it-works"],
    ["how-it-works", "/how-it-works#donde"],
    ["benchmarks", "/benchmarks"],
    ["benchmarks", "/benchmarks#compat"],
    ["kit", "/kit"],
    ["kit", "/kit?x=1"],
    ["guides", "/guides"],
    ["guides/[slug]", "/guides/reduce-openai-api-costs"],
    ["paper", "/paper"],
    ["migrate-to-0.5", "/migrate-to-0.5"],
    ["startups", "/startups"],
    ["partners", "/partners#programas"],
    ["repeat-check", "/repeat-check"],
    ["legal", "/legal"],
  ];

  it("interruptor APAGADO: ningún enlace de cuenta ni de lo que se queda cambia, en ningún host que no sea app.untwice.com (también mientras el host no se sabe)", () => {
    for (const host of [null, ...HOSTS_DE_SAVINGS, ...OTROS_HOSTS]) {
      for (const ruta of [...ENLACES_DE_CUENTA, ...OTROS_ENLACES]) {
        expect(tratoDelEnlace({ ruta, idioma: "es", host, cuentasEnApp: false }), `${host} ${ruta}`).toEqual({ tipo: "igual" });
      }
      expect(entradaALaCuenta(host, "es", false), String(host)).toBeNull();
      expect(directoAlHostDeCuentas("/api/skill/descargar", host, false), String(host)).toBeNull();
    }
  });

  /**
   * Adónde lleva cada enlace de la fase 4 en es, de y fr, escrito a mano (no
   * con la función que se prueba): la gemela de untwice.com, con la consulta y
   * el ancla del enlace; de va a la inglesa.
   */
  const DESTINOS_DE_LA_FASE_4: Record<string, Record<"es" | "de" | "fr", string>> = {
    "/": { es: "https://untwice.com/es/", de: "https://untwice.com/en/", fr: "https://untwice.com/fr/" },
    "/#offers": { es: "https://untwice.com/es/#offers", de: "https://untwice.com/en/#offers", fr: "https://untwice.com/fr/#offers" },
    "/?x=1#offers": { es: "https://untwice.com/es/?x=1#offers", de: "https://untwice.com/en/?x=1#offers", fr: "https://untwice.com/fr/?x=1#offers" },
    "/pricing": { es: "https://untwice.com/es/pricing/", de: "https://untwice.com/en/pricing/", fr: "https://untwice.com/fr/pricing/" },
    "/pricing#oferta": { es: "https://untwice.com/es/pricing/#oferta", de: "https://untwice.com/en/pricing/#oferta", fr: "https://untwice.com/fr/pricing/#oferta" },
    "/pricing?plan=pro#oferta": {
      es: "https://untwice.com/es/pricing/?plan=pro#oferta",
      de: "https://untwice.com/en/pricing/?plan=pro#oferta",
      fr: "https://untwice.com/fr/pricing/?plan=pro#oferta",
    },
    "/privacy": { es: "https://untwice.com/es/privacy/", de: "https://untwice.com/en/privacy/", fr: "https://untwice.com/fr/privacy/" },
    "/how-it-works": { es: "https://untwice.com/es/how-it-works/", de: "https://untwice.com/en/how-it-works/", fr: "https://untwice.com/fr/how-it-works/" },
    "/how-it-works#donde": {
      es: "https://untwice.com/es/how-it-works/#donde",
      de: "https://untwice.com/en/how-it-works/#donde",
      fr: "https://untwice.com/fr/how-it-works/#donde",
    },
    "/benchmarks": { es: "https://untwice.com/es/benchmarks/", de: "https://untwice.com/en/benchmarks/", fr: "https://untwice.com/fr/benchmarks/" },
    "/benchmarks#compat": {
      es: "https://untwice.com/es/benchmarks/#compat",
      de: "https://untwice.com/en/benchmarks/#compat",
      fr: "https://untwice.com/fr/benchmarks/#compat",
    },
    "/kit": { es: "https://untwice.com/es/kit/", de: "https://untwice.com/en/kit/", fr: "https://untwice.com/fr/kit/" },
    "/kit?x=1": { es: "https://untwice.com/es/kit/?x=1", de: "https://untwice.com/en/kit/?x=1", fr: "https://untwice.com/fr/kit/?x=1" },
    "/guides": { es: "https://untwice.com/es/guides/", de: "https://untwice.com/en/guides/", fr: "https://untwice.com/fr/guides/" },
    "/guides/reduce-openai-api-costs": {
      es: "https://untwice.com/es/guides/reduce-openai-api-costs/",
      de: "https://untwice.com/en/guides/reduce-openai-api-costs/",
      fr: "https://untwice.com/fr/guides/reduce-openai-api-costs/",
    },
    "/paper": { es: "https://untwice.com/es/paper/", de: "https://untwice.com/en/paper/", fr: "https://untwice.com/fr/paper/" },
    "/migrate-to-0.5": { es: "https://untwice.com/es/migrate-to-0.5", de: "https://untwice.com/en/migrate-to-0.5", fr: "https://untwice.com/fr/migrate-to-0.5" },
    "/startups": { es: "https://untwice.com/es/startups/", de: "https://untwice.com/en/startups/", fr: "https://untwice.com/fr/startups/" },
    "/partners#programas": {
      es: "https://untwice.com/es/partners/#programas",
      de: "https://untwice.com/en/partners/#programas",
      fr: "https://untwice.com/fr/partners/#programas",
    },
    "/repeat-check": { es: "https://untwice.com/es/repeat-check/", de: "https://untwice.com/en/repeat-check/", fr: "https://untwice.com/fr/repeat-check/" },
    "/legal": { es: "https://untwice.com/es/legal/", de: "https://untwice.com/en/legal/", fr: "https://untwice.com/fr/legal/" },
    "/llms.txt": { es: "https://untwice.com/llms.txt", de: "https://untwice.com/llms.txt", fr: "https://untwice.com/llms.txt" },
    "/llms-full.txt": { es: "https://untwice.com/llms-full.txt", de: "https://untwice.com/llms-full.txt", fr: "https://untwice.com/llms-full.txt" },
  };

  it("fase 4 · un enlace a la portada o a una página que YA se ha mudado es SIEMPRE un <a> DIRECTO a su gemela de untwice.com, en la misma pestaña, fuera de app.untwice.com y mientras el host no se sabe (el primer HTML de las páginas estáticas, el que ve app.untwice.com antes de hidratar); a una que esperase a su gemela (hoy, ninguna), el Link de siempre", () => {
    for (const p of Object.keys(TABLA_FASE_4)) expect(ENLACES_DE_LA_FASE_4.some(([pagina]) => pagina === p), `falta un enlace a «${p}»`).toBe(true);
    for (const host of [null, undefined, ...HOSTS_DE_SAVINGS, "SAVINGS.bivelio.com:443", ...OTROS_HOSTS]) {
      for (const encendido of INTERRUPTOR) {
        for (const [pagina, ruta] of [...ENLACES_DE_LA_FASE_4, ...FICHEROS_FASE_4.map((f): [string, string] => ["", f])]) {
          const mudado = FICHEROS_FASE_4.includes(ruta) ? FICHEROS_MUDADOS.includes(ruta) : MUDADAS.includes(pagina);
          for (const idioma of ["es", "de", "fr"] as const) {
            expect(tratoDelEnlace({ ruta, idioma, host, cuentasEnApp: encendido }), `${host} ${idioma} ${ruta}`).toEqual(
              mudado ? { tipo: "fuera", href: DESTINOS_DE_LA_FASE_4[ruta]![idioma], pestanaNueva: false } : { tipo: "igual" },
            );
          }
        }
      }
    }
    // Y es la misma gemela a la que el middleware muda esa ruta en savings: el enlace y la redirección dicen lo mismo.
    for (const [, ruta] of ENLACES_DE_LA_FASE_4) {
      const [camino, cola = ""] = ruta.split(/(?=[?#])/, 2) as [string, string?];
      const consulta = cola.startsWith("?") ? cola.split("#")[0]! : "";
      const ancla = ruta.includes("#") ? ruta.slice(ruta.indexOf("#")) : "";
      const pathname = `/es${camino}`.replace(/\/$/, "");
      const r = decidir({ host: HOST_SAVINGS, pathname, search: consulta });
      expect(r.tipo === "mudada" ? r.destino + ancla : null, ruta).toBe(DESTINOS_DE_LA_FASE_4[ruta]!.es);
    }
    // Y esa ruta, en savings, es la que el middleware muda (o sirve): el enlace y la redirección dicen lo mismo.
    for (const [pagina, ruta] of ENLACES_DE_LA_FASE_4) {
      const pathname = `/es${ruta.split(/[?#]/)[0]}`.replace(/\/$/, "");
      expect(decidir({ host: HOST_SAVINGS, pathname, search: "" }).tipo, pathname).toBe(MUDADAS.includes(pagina) ? "mudada" : "servir");
    }
    // En app.untwice.com, el mismo destino: la portada en la misma pestaña y las públicas, en otra.
    expect(tratoDelEnlace({ ruta: "/", idioma: "es", host: HOST_APP })).toEqual({ tipo: "fuera", href: "https://untwice.com/es/", pestanaNueva: false });
    expect(tratoDelEnlace({ ruta: "/", idioma: "fr", host: HOST_APP })).toEqual({ tipo: "fuera", href: "https://untwice.com/fr/", pestanaNueva: false });
    expect(tratoDelEnlace({ ruta: "/how-it-works", idioma: "es", host: HOST_APP })).toEqual({ tipo: "fuera", href: "https://untwice.com/es/how-it-works/", pestanaNueva: true });
    expect(tratoDelEnlace({ ruta: "/benchmarks", idioma: "de", host: HOST_APP })).toEqual({ tipo: "fuera", href: "https://untwice.com/en/benchmarks/", pestanaNueva: true });
  });

  it("el enlace «Instala el motor open source sin cuenta» del alta (`/#sdk-install`) lleva a untwice.com/{L}/#sdk-install en los 12 idiomas y en cualquier host, nunca al acceso de app.untwice.com", () => {
    for (const loc of locales) {
      const esperado = `https://untwice.com/${IDIOMAS_DE_UNTWICE.includes(loc) ? loc : "en"}/#sdk-install`;
      for (const host of [null, HOST_APP, ...HOSTS_DE_SAVINGS, ...OTROS_HOSTS]) {
        const trato = tratoDelEnlace({ ruta: "/#sdk-install", idioma: loc, host, cuentasEnApp: true });
        expect(trato.tipo === "fuera" ? trato.href : null, `${host} ${loc}`).toBe(esperado);
      }
    }
    // La ruta relativa de antes, en app.untwice.com, acaba en el acceso: por eso no se puede pintar.
    expect(decidir({ host: HOST_APP, pathname: "/es", search: "" })).toEqual({ tipo: "redirigir", destino: "https://app.untwice.com/es/login" });
  });

  it("interruptor ENCENDIDO: en savings y su copia, un <a> DIRECTO a app.untwice.com (un salto, sin fetch que choque con la CSP)", () => {
    for (const host of [...HOSTS_DE_SAVINGS, "SAVINGS.bivelio.com:443"]) {
      for (const ruta of ENLACES_DE_CUENTA) {
        expect(tratoDelEnlace({ ruta, idioma: "es", host, cuentasEnApp: true }), `${host} ${ruta}`).toEqual({
          tipo: "sin-next",
          origen: `https://${HOST_APP}`,
          pestanaNueva: false,
        });
      }
      // Lo que no es de cuenta (ni se ha mudado), igual que siempre.
      for (const ruta of OTROS_ENLACES) expect(tratoDelEnlace({ ruta, idioma: "es", host, cuentasEnApp: true }), `${host} ${ruta}`).toEqual({ tipo: "igual" });
    }
  });

  it("interruptor ENCENDIDO: mientras el host no se sabe (el servidor) o en otro host, un <a> a la ruta de este host (sin JavaScript, el 307 la lleva igual)", () => {
    for (const host of [null, undefined, ...OTROS_HOSTS]) {
      for (const ruta of ENLACES_DE_CUENTA) {
        expect(enlaceFueraDelHostDeCuentas(ruta, "es", host, true), `${host} ${ruta}`).toEqual({ tipo: "sin-next", origen: "", pestanaNueva: false });
      }
    }
    // Y la ruta de este host acaba, en savings, en la misma de app.untwice.com: el enlace y el middleware dicen lo mismo.
    for (const ruta of ["/es/login", "/es/signup?next=%2Fes%2Fdashboard%3Fplan%3Dpro", "/es/dashboard/install"]) {
      const [pathname, search = ""] = ruta.split(/(?=\?)/);
      expect(decidir({ host: HOST_SAVINGS, pathname: pathname!, search, cuentasEnApp: true })).toEqual({ tipo: "redirigir", destino: `https://${HOST_APP}${ruta}` });
    }
  });

  it("M1 · «Entrar»/«Panel» de la cabecera va, con la 3A, a la portada de app.untwice.com en el idioma de la página (que elige panel o acceso con la sesión de allí)", () => {
    for (const host of HOSTS_DE_SAVINGS) {
      for (const loc of locales) expect(entradaALaCuenta(host, loc, true), loc).toBe(`https://${HOST_APP}/${loc}`);
      expect(entradaALaCuenta(host, "xx", true)).toBe(`https://${HOST_APP}/`);
      expect(directoAlHostDeCuentas("/api/skill/descargar", host, true)).toBe(`https://${HOST_APP}/api/skill/descargar`);
    }
    for (const host of [null, HOST_APP, ...OTROS_HOSTS]) {
      expect(entradaALaCuenta(host, "es", true), String(host)).toBeNull();
      expect(directoAlHostDeCuentas("/api/skill/descargar", host, true), String(host)).toBeNull();
    }
  });

  it("⛔ el interruptor es una constante del despliegue: next.config.mjs lo declara en `env`, así Next escribe el MISMO valor en el middleware, las páginas y el navegador", () => {
    const env = (config as unknown as { env?: Record<string, string> }).env;
    expect(env).toBeDefined();
    expect(Object.keys(env!)).toContain(INTERRUPTOR_3A);
    expect(env![INTERRUPTOR_3A]).toBe(process.env[INTERRUPTOR_3A] ?? "");
    // Y se lee con su nombre literal (lo que Next sustituye al construir).
    const fuente = readFileSync(`${WEB}lib/hosts/reglas.ts`, "utf8");
    expect(fuente).toContain("process.env.BVSALA_CUENTAS_EN_APP_UNTWICE");
    expect(fuente).not.toMatch(/process\.env\[/);
  });

  it("H7 · cómo se apaga: Instant Rollback (segundos), nunca «vaciar y redesplegar» como vuelta atrás ni «Undo Rollback»", () => {
    for (const fichero of ["lib/hosts/reglas.ts", ".env.local.example"]) {
      const texto = readFileSync(`${WEB}${fichero}`, "utf8").replace(/\s+/g, " ");
      expect(texto, fichero).toContain("Instant Rollback");
      expect(texto, fichero).toMatch(/Undo Rollback/);
      expect(texto, fichero).not.toMatch(/deshacer = vaciar/i);
      expect(texto, fichero).not.toMatch(/minutos, no al momento/);
    }
  });
});

describe("«Salir» (/auth/signout): plan §3.1, última fila", () => {
  const salir = async (host: string, encendido: boolean, cabeceras: Record<string, string> = {}) => {
    vi.stubEnv(INTERRUPTOR_3A, encendido ? "1" : "");
    const { POST } = await import("./app/auth/signout/route");
    return POST(new Request(`https://${host}/auth/signout`, { method: "POST", headers: { host, ...cabeceras } }));
  };

  it("interruptor apagado: lo de hoy en todos los hosts, 303 a /login del mismo host", async () => {
    for (const host of TODOS) {
      salidas = 0;
      const res = await salir(host, false);
      expect(res.status, host).toBe(303);
      expect(res.headers.get("location"), host).toBe(`https://${host}/login`);
      expect(salidas, host).toBe(1);
    }
  });

  it("interruptor encendido, en savings y su copia: cierra la sesión y responde una PÁGINA que lleva a app.untwice.com/login", async () => {
    for (const host of HOSTS_DE_SAVINGS) {
      salidas = 0;
      const res = await salir(host, true);
      // ⛔ Ni 303 ni ninguna otra redirección: el formulario sale de una pestaña
      // con `form-action 'self'` y Chrome bloquearía el salto a otro origen.
      expect(res.status, host).toBe(200);
      expect(res.headers.get("location"), host).toBeNull();
      expect(res.headers.get("content-type"), host).toMatch(/^text\/html/);
      expect(res.headers.get("cache-control"), host).toBe("no-store");
      const html = await res.text();
      expect(html).toBe(paginaDeSalida(`https://${HOST_APP}/login`));
      expect(html).toContain(`<meta http-equiv="refresh" content="0;url=https://${HOST_APP}/login">`);
      expect(html).toContain(`<a href="https://${HOST_APP}/login">`);
      expect(html).not.toContain("<script");
      expect(salidas, "la sesión se cierra antes de responder").toBe(1);
    }
  });

  it("interruptor encendido: el acceso de app.untwice.com sale en el idioma que el usuario tenía en savings (su cookie NEXT_LOCALE o, sin ella, la página de la que sale)", async () => {
    for (const host of HOSTS_DE_SAVINGS) {
      const destino = async (cabeceras: Record<string, string>) => {
        const html = await (await salir(host, true, cabeceras)).text();
        return /content="0;url=([^"]+)"/.exec(html)?.[1];
      };
      for (const loc of locales) {
        expect(await destino({ referer: `https://${host}/${loc}/dashboard/account?x=1` }), loc).toBe(`https://${HOST_APP}/${loc}/login`);
        expect(await destino({ cookie: `bv_consent=granted; NEXT_LOCALE=${loc}; otra=1` }), loc).toBe(`https://${HOST_APP}/${loc}/login`);
      }
      // Manda la cookie (lo elegido); la página de la que sale, solo si no hay cookie válida.
      // Con `Referrer-Policy: strict-origin` el Referer llega sin ruta: la cookie es lo que cuenta.
      expect(await destino({ referer: `https://${host}/ca/dashboard`, cookie: "NEXT_LOCALE=fr" })).toBe(`https://${HOST_APP}/fr/login`);
      expect(await destino({ referer: `https://${host}/`, cookie: "NEXT_LOCALE=fr" })).toBe(`https://${HOST_APP}/fr/login`);
      expect(await destino({ referer: `https://${host}/ca/dashboard`, cookie: "NEXT_LOCALE=xx" })).toBe(`https://${HOST_APP}/ca/login`);
      expect(await destino({ referer: `https://${host}/` })).toBe(`https://${HOST_APP}/login`);
      // ⛔ Nada que no sea un idioma de la lista llega a la URL: ni de la cookie ni de un Referer ajeno.
      for (const cabeceras of [
        {},
        { cookie: "NEXT_LOCALE=xx" },
        { cookie: "NEXT_LOCALE=es/../evil" },
        { cookie: 'NEXT_LOCALE="><script>' },
        { cookie: "XNEXT_LOCALE=es" },
        { referer: "https://evil.com/es/dashboard" },
        { referer: "no es una url" },
        { referer: `https://${host}/%22%3E/dashboard` },
      ] as Record<string, string>[]) {
        expect(await destino(cabeceras), JSON.stringify(cabeceras)).toBe(`https://${HOST_APP}/login`);
      }
    }
    // Apagado, o en app.untwice.com: lo de siempre, lleve el idioma que lleve.
    for (const [host, encendido] of [[HOST_SAVINGS, false], [HOST_APP, true]] as const) {
      const res = await salir(host, encendido, { referer: `https://${host}/ca/dashboard`, cookie: "NEXT_LOCALE=ca" });
      expect(res.status, host).toBe(303);
      expect(res.headers.get("location"), host).toBe(`https://${host}/login`);
    }
  });

  it("interruptor encendido, en app.untwice.com y en los demás hosts: 303 a /login ahí mismo", async () => {
    for (const host of [HOST_APP, ...OTROS_HOSTS]) {
      salidas = 0;
      const res = await salir(host, true);
      expect(res.status, host).toBe(303);
      expect(res.headers.get("location"), host).toBe(`https://${host}/login`);
      expect(salidas, host).toBe(1);
    }
  });

  it("la CSP sigue con form-action 'self' y nada más (por eso «Salir» no puede redirigir a otro origen)", async () => {
    for (const encendido of ["", "1"]) {
      vi.stubEnv(INTERRUPTOR_3A, encendido);
      const csp = (await cfg.headers())[0].headers!.find((h) => h.key === "Content-Security-Policy")!.value;
      expect(csp.split("; ")).toContain("form-action 'self'");
    }
    expect(salidaTrasCerrarSesion(new Request(`https://${HOST_SAVINGS}/auth/signout`, { headers: { host: `${HOST_SAVINGS}:443` } }), true)).toBe(`https://${HOST_APP}/login`);
    expect(salidaTrasCerrarSesion(new Request(`https://${HOST_SAVINGS}/auth/signout`, { headers: { host: HOST_SAVINGS } }), false)).toBeNull();
  });
});

describe("robots y noindex de app.untwice.com (next.config.mjs), sin tocar los de savings", () => {
  type Regla = ReglaDeConfig;
  /** La condición de host, compilada como lo hace Next: anclada por los dos lados. */
  const soloEnApp = (r: Regla) => {
    expect(r.has, "la regla tiene que llevar condición de host").toHaveLength(1);
    expect(r.has![0].type).toBe("host");
    const re = new RegExp(`^${r.has![0].value}$`);
    expect(re.test(HOST_APP)).toBe(true);
    for (const h of [HOST_SAVINGS, HOST_COPIA_VERCEL, "untwice.com", "appxuntwice.com", "app.untwice.com.evil.com", "localhost"]) {
      expect(re.test(h), h).toBe(false);
    }
  };

  it("X-Robots-Tag: noindex va en toda respuesta de app.untwice.com y en ninguna otra", async () => {
    const reglas = await cfg.headers();
    const conNoindex = reglas.filter((r) => r.headers?.some((h) => h.key.toLowerCase() === "x-robots-tag"));
    expect(conNoindex).toHaveLength(1);
    expect(conNoindex[0].source).toBe("/:path*");
    expect(conNoindex[0].headers).toEqual([{ key: "X-Robots-Tag", value: "noindex" }]);
    soloEnApp(conNoindex[0]);
    // Las cabeceras de savings: la regla de siempre, la primera y sin condición.
    expect(reglas[0].has).toBeUndefined();
    expect(reglas[0].headers!.some((h) => h.key === "X-Robots-Tag")).toBe(false);
  });

  it("/robots.txt de app.untwice.com deja rastrear las páginas (para que se lea el noindex); el de savings sigue siendo app/robots.ts", async () => {
    const { beforeFiles, afterFiles = [], fallback = [] } = await cfg.rewrites();
    expect([...afterFiles, ...fallback]).toEqual([]);
    expect(beforeFiles).toHaveLength(1);
    expect(beforeFiles[0].source).toBe("/robots.txt");
    expect(beforeFiles[0].destination).toBe("/api/robots-de-app");
    soloEnApp(beforeFiles[0]);
    expect(existsSync(`${WEB}app/robots.ts`)).toBe(true);

    const { GET } = await import("./app/api/robots-de-app/route");
    const robots = (host: string) => GET(new Request(`https://${host}/robots.txt`, { headers: { host } }));
    const res = robots(HOST_APP);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toMatch(/^text\/plain/);
    expect(await res.text()).toBe(ROBOTS_DE_APP);
    // `Disallow: /` impediría leer el `X-Robots-Tag: noindex` (app/robots.ts lo
    // explica): las páginas se dejan rastrear, y lo que lleva tokens no.
    expect(ROBOTS_DE_APP).toBe("User-agent: *\nDisallow: /api/\nDisallow: /auth/\nDisallow: /licenses/\n");
    expect(ROBOTS_DE_APP.split("\n")).not.toContain("Disallow: /");
    // En cualquier otro host la dirección no existe, como antes de este cambio.
    for (const host of [...HOSTS_DE_SAVINGS, ...OTROS_HOSTS]) {
      const fuera = robots(host);
      expect(fuera.status, host).toBe(404);
      expect(await fuera.text(), host).toBe("");
    }
  });

  it("⛔ next.config no lleva NINGUNA redirección desde el 11-12-2026 (/landing.html y /.well-known/llms*.txt las decide la regla)", () => {
    // Las redirecciones del config corren ANTES que todo y valen igual en todos
    // los hosts: lo que depende del host se decide en lib/hosts/reglas.ts y
    // solo ahí. Hasta el 11-12-2026 había tres (`DIRECCIONES_VIEJAS`), y en
    // savings eran un salto de más antes del 308 a untwice.com. `pedir` no las
    // ve: si volviera alguna, esto falla, y hay que enseñársela a `pedir` y
    // decidir por qué no basta la regla.
    expect(cfg.redirects).toBeUndefined();
  });
});

describe("las direcciones viejas de la raíz (/landing.html, /.well-known/llms*.txt): UN salto a la gemela de lo que sustituyen (hasta el 11-12-2026, dos: next.config.mjs y luego el 308)", () => {
  /** Escritas a mano: `[dirección vieja, su gemela en untwice.com, código de siempre, lo que sustituye en la raíz]`. */
  const VIEJAS: [string, string, 301 | 308, string][] = [
    ["/landing.html", "https://untwice.com/", 301, "/"],
    ["/.well-known/llms.txt", "https://untwice.com/llms.txt", 308, "/llms.txt"],
    ["/.well-known/llms-full.txt", "https://untwice.com/llms-full.txt", 308, "/llms-full.txt"],
  ];
  /** Lo que NO es ninguna dirección vieja, aunque se le parezca: no se toca. */
  const PARECIDAS = ["/en/landing.html", "/landing.html/x", "/landing.htm", "/.well-known/llms.txt/x", "/.well-known/otra.txt", "/.well-known", "/es/.well-known/llms.txt"];

  it("la tabla del código es la de aquí, y lo que sustituye cada una es la portada o un fichero que se muda", () => {
    expect([...DIRECCIONES_VIEJAS].map(([vieja, { raiz, codigo }]) => [vieja, raiz, codigo])).toEqual(VIEJAS.map(([vieja, , codigo, raiz]) => [vieja, raiz, codigo]));
    for (const [, , , raiz] of VIEJAS) expect(raiz === "/" || FICHEROS_FASE_4.includes(raiz), raiz).toBe(true);
  });

  it("en savings.bivelio.com y su copia, UN 308 de un día a su gemela EXACTA de untwice.com (la portada, sin idioma: allí se elige), con la consulta entera, con la 3A apagada o encendida", async () => {
    for (const host of HOSTS_DE_SAVINGS) {
      for (const encendido of INTERRUPTOR) {
        for (const [vieja, destino] of VIEJAS) {
          expect(await pedir(host, vieja, encendido), `${host}${vieja}`).toEqual(mudada(destino));
          expect(await pedir(host, vieja + CONSULTA, encendido), `${host}${vieja}`).toEqual(mudada(destino + CONSULTA));
        }
        // Escritas como se escriban (como las demás de la regla).
        expect(await pedir(host, "/LANDING.HTML", encendido)).toEqual(mudada("https://untwice.com/"));
        expect(await pedir(host, "/.Well-Known/%6Clms.txt?x=1", encendido)).toEqual(mudada("https://untwice.com/llms.txt?x=1"));
      }
    }
  });

  it("en app.untwice.com, a la misma gemela con 307, como las páginas públicas y /llms*.txt de ese host", async () => {
    for (const encendido of INTERRUPTOR) {
      for (const [vieja, destino] of VIEJAS) {
        expect(await pedir(HOST_APP, vieja + CONSULTA, encendido), vieja).toEqual({ status: 307, location: destino + CONSULTA });
        expect(await pedir(HOST_APP, vieja, encendido), vieja).toEqual({ status: 307, location: destino });
      }
    }
  });

  it("en desarrollo y en los previews, lo de siempre: a lo que sustituyen en el MISMO host, con su código (301 la landing, 308 los de .well-known), y ahí la cadena acaba bien", async () => {
    for (const host of OTROS_HOSTS) {
      for (const encendido of INTERRUPTOR) {
        for (const [vieja, , codigo, raiz] of VIEJAS) {
          // (`pedir` da el `Cache-Control` de todo 308: aquí, ninguno; el de un día es solo de la mudanza.)
          const cache = codigo === 308 ? { cache: null } : {};
          expect(await pedir(host, vieja + CONSULTA, encendido), `${host}${vieja}`).toEqual({ status: codigo, location: raiz + CONSULTA, ...cache });
          expect(decidir({ host, pathname: vieja, search: "", cuentasEnApp: encendido }), `${host}${vieja}`).toEqual({ tipo: "direccion-vieja", destino: raiz, codigo });
        }
        // El destino no es otra dirección vieja: /llms.txt se sirve, y / lo lleva next-intl a /en.
        expect(await pedir(host, "/llms.txt", encendido), host).toEqual({ status: 200, location: null });
        expect(await pedir(host, "/llms-full.txt", encendido), host).toEqual({ status: 200, location: null });
        expect(await pedir(host, "/", encendido), host).toEqual({ status: 307, location: "/en" });
      }
    }
  });

  it("si su gemela volviera a esperar, savings haría lo de siempre (el salto en el mismo host) y app.untwice.com las mandaría a savings", () => {
    for (const [vieja, , codigo, raiz] of VIEJAS) {
      const espera = new Set([raiz === "/" ? "" : raiz]);
      for (const host of HOSTS_DE_SAVINGS) {
        expect(decidir({ host, pathname: vieja, search: CONSULTA, esperan: espera }), `${host}${vieja}`).toEqual({ tipo: "direccion-vieja", destino: raiz + CONSULTA, codigo });
      }
      expect(decidir({ host: HOST_APP, pathname: vieja, search: CONSULTA, esperan: espera }), vieja).toEqual({ tipo: "redirigir", destino: `https://${HOST_SAVINGS}${raiz}${CONSULTA}` });
    }
  });

  it("lo que se les parece y no es ninguna no se toca: ni se muda ni sale del host", async () => {
    for (const ruta of PARECIDAS) {
      for (const host of TODOS) {
        const tipo = decidir({ host, pathname: ruta, search: "", cuentasEnApp: false }).tipo;
        expect(tipo === "mudada" || tipo === "direccion-vieja", `${host}${ruta}: ${tipo}`).toBe(false);
        const r = await pedir(host, ruta, false);
        expect(r.status, `${host}${ruta}`).not.toBe(308);
        expect(fueraDelHost(r), `${host}${ruta} → ${r.location}`).toBe(false);
      }
    }
  });
});

describe("W3 · las páginas que solo existen en untwice.com (/startups, /partners, /repeat-check, /legal) van a su gemela, como /pricing y /kit (hasta el 15-12-2026, el 404 de la app)", () => {
  /** Escrito a mano: en, es, ca y fr a la suya; los otros ocho, a la inglesa; sin idioma, a la gemela sin idioma (elige untwice.com). */
  const destino = (pagina: string, loc: string | null, consulta = "") =>
    `https://untwice.com/${loc === null ? "" : `${["en", "es", "ca", "fr"].includes(loc) ? loc : "en"}/`}${pagina}/${consulta}`;

  it("la lista del código es la de aquí; ninguna es una página de la app (si alguien la crea, la prueba del árbol obliga a decidir), y cada una tiene su fila, con barra final", () => {
    expect([...SOLO_EN_EL_SITIO_PUBLICO].sort()).toEqual([...PUBLICAS_SOLO_EN_UNTWICE].sort());
    for (const pagina of PUBLICAS_SOLO_EN_UNTWICE) {
      expect(ARBOL.paginas, pagina).not.toContain(pagina);
      expect(PUBLICAS, pagina).not.toContain(pagina);
      expect(TABLA_FASE_4[pagina], pagina).toBe(`${pagina}/`);
    }
    expect(destino("legal", "it")).toBe("https://untwice.com/en/legal/");
    expect(destino("startups", null, "?x=1")).toBe("https://untwice.com/startups/?x=1");
  });

  it("en savings.bivelio.com y su copia, 308 de un día a su gemela EXACTA; en app.untwice.com, 307 a la misma; en los 12 idiomas y sin idioma, con la consulta, con la 3A apagada o encendida", async () => {
    for (const pagina of PUBLICAS_SOLO_EN_UNTWICE) {
      for (const loc of [null, ...locales]) {
        const ruta = loc ? `/${loc}/${pagina}` : `/${pagina}`;
        for (const encendido of INTERRUPTOR) {
          for (const host of HOSTS_DE_SAVINGS) {
            expect(await pedir(host, ruta + CONSULTA, encendido), `${host}${ruta}`).toEqual(mudada(destino(pagina, loc, CONSULTA)));
            expect(await pedir(host, ruta, encendido), `${host}${ruta}`).toEqual(mudada(destino(pagina, loc)));
          }
          expect(await pedir(HOST_APP, ruta + CONSULTA, encendido), `${HOST_APP}${ruta}`).toEqual({ status: 307, location: destino(pagina, loc, CONSULTA) });
        }
      }
    }
  });

  it("los enlaces internos a ellas van DIRECTOS a la gemela (sin salto): en app.untwice.com en otra pestaña, como las demás públicas; fuera de ese host, en la misma", () => {
    for (const pagina of PUBLICAS_SOLO_EN_UNTWICE) {
      for (const loc of locales) {
        expect(tratoDelEnlace({ ruta: `/${pagina}`, idioma: loc, host: HOST_APP }), `${loc} ${pagina}`).toEqual({ tipo: "fuera", href: destino(pagina, loc), pestanaNueva: true });
        for (const host of [null, ...HOSTS_DE_SAVINGS]) {
          expect(tratoDelEnlace({ ruta: `/${pagina}`, idioma: loc, host }), `${host} ${loc} ${pagina}`).toEqual({ tipo: "fuera", href: destino(pagina, loc), pestanaNueva: false });
        }
      }
    }
  });

  it("no chocan con lo de la app: /startups/solicitar/<token> y /dashboard/startups siguen siendo de cuenta, y lo que cuelga de las cuatro no es ninguna página (se queda en su host: la 404 propia)", async () => {
    for (const loc of [null, "es", "de"]) {
      const delante = loc ? `/${loc}` : "";
      for (const cuenta of [`${delante}/startups/solicitar/bvs_AbC-123`, `${delante}/dashboard/startups`, `${delante}/dashboard/startups/consola/solicitudes`]) {
        expect(clasificar(cuenta).clase, cuenta).toBe("cuenta");
        for (const host of [...HOSTS_DE_SAVINGS, HOST_APP]) {
          expect(decidir({ host, pathname: cuenta, search: CONSULTA, cuentasEnApp: false }), `${host}${cuenta}`).toEqual({ tipo: "servir" });
        }
        // Con la 3A, como toda página de cuenta: a la MISMA ruta de app.untwice.com, nunca a untwice.com.
        for (const host of HOSTS_DE_SAVINGS) {
          expect(decidir({ host, pathname: cuenta, search: CONSULTA, cuentasEnApp: true }), `${host}${cuenta}`).toEqual({ tipo: "redirigir", destino: `https://${HOST_APP}${cuenta}${CONSULTA}` });
        }
      }
      for (const otra of [`${delante}/startups/solicitar`, `${delante}/startups/x`, `${delante}/startups/solicitar/a/b`, `${delante}/partners/x`, `${delante}/repeat-check/muestras/a.json`, `${delante}/legal/terms`, `${delante}/startups/opengraph-image`]) {
        expect(clasificar(otra).clase, otra).toBe("otra");
        for (const host of TODOS) {
          for (const encendido of INTERRUPTOR) {
            expect(decidir({ host, pathname: otra, search: "", cuentasEnApp: encendido }), `${host}${otra}`).toEqual({ tipo: "servir" });
          }
        }
      }
    }
  });
});

describe("app-H10 · en app.untwice.com, una guía que no está publicada va al índice de guías de untwice.com en su idioma (hasta el 15-12-2026, a un 404 de savings.bivelio.com)", () => {
  /** `[ruta en app.untwice.com, destino]`, escritos a mano. */
  const CASOS: [string, string][] = [
    ["/es/guides/no-existe", "https://untwice.com/es/guides/"],
    ["/es/guides/primeros-pasos?utm_source=x", "https://untwice.com/es/guides/?utm_source=x"],
    ["/en/guides/not-a-guide", "https://untwice.com/en/guides/"],
    ["/ca/guides/reducir-la-factura-de-openai", "https://untwice.com/ca/guides/"],
    ["/fr/guides/x", "https://untwice.com/fr/guides/"],
    ["/de/guides/no-existe", "https://untwice.com/en/guides/"],
    ["/vi/guides/no-existe", "https://untwice.com/en/guides/"],
    ["/FR/Guides/No-Existe", "https://untwice.com/fr/guides/"],
    ["/guides/no-existe", "https://untwice.com/guides/"],
    ["/guides/no-existe?a=b", "https://untwice.com/guides/?a=b"],
  ];

  it("con 307 al índice en su idioma (en, es, ca y fr al suyo; los demás, al inglés; sin idioma, al índice sin idioma, que elige allí), con la consulta, por el middleware de verdad, con la 3A apagada o encendida", async () => {
    for (const [ruta, destino] of CASOS) {
      for (const encendido of INTERRUPTOR) {
        const r = await pedir(HOST_APP, ruta, encendido);
        expect(r, ruta).toEqual({ status: 307, location: destino });
        expect(r.location, ruta).not.toContain(HOST_SAVINGS);
      }
      // Es la gemela del índice de guías de ese idioma: la misma tabla.
      const [pathname] = ruta.split("?");
      const idioma = clasificar(pathname!).idioma;
      expect(destino.split("?")[0], ruta).toBe(gemela("guides", idioma));
    }
  });

  it("una guía publicada sigue yendo a su gemela, y lo que no es una guía (/guides/a/b, una imagen) se queda en el host: la 404 propia", async () => {
    for (const encendido of INTERRUPTOR) {
      expect(await pedir(HOST_APP, "/es/guides/reduce-openai-api-costs", encendido)).toEqual({ status: 307, location: "https://untwice.com/es/guides/reduce-openai-api-costs/" });
      for (const ruta of ["/es/guides/a/b", "/es/guides/opengraph-image", "/es/guides/no-existe/opengraph-image", "/es/guides/%E0%A4%A"]) {
        expect(await pedir(HOST_APP, ruta, encendido), ruta).toEqual({ status: 200, location: null });
      }
    }
  });

  it("en savings.bivelio.com y su copia no cambia: la guía que no existe es su 404, sin el 308 de un día", async () => {
    for (const host of HOSTS_DE_SAVINGS) {
      for (const encendido of INTERRUPTOR) {
        expect(await pedir(host, "/es/guides/no-existe", encendido), host).toEqual({ status: 200, location: null });
      }
    }
  });

  it("con la lista de espera: si el índice de guías volviera a esperar a su gemela, irían a la misma ruta de savings, como antes; si solo esperasen las guías publicadas, la que no existe seguiría yendo al índice", () => {
    expect(decidir({ host: HOST_APP, pathname: "/es/guides/no-existe", search: "?x=1", esperan: new Set(["guides"]) })).toEqual({
      tipo: "redirigir",
      destino: `https://${HOST_SAVINGS}/es/guides/no-existe?x=1`,
    });
    expect(decidir({ host: HOST_APP, pathname: "/es/guides/no-existe", search: "?x=1", esperan: new Set(["guides/*"]) })).toEqual({
      tipo: "redirigir",
      destino: "https://untwice.com/es/guides/?x=1",
    });
    expect(decidir({ host: HOST_APP, pathname: "/es/guides/reduce-openai-api-costs", search: "", esperan: new Set(["guides/*"]) })).toEqual({
      tipo: "redirigir",
      destino: `https://${HOST_SAVINGS}/es/guides/reduce-openai-api-costs`,
    });
  });
});

describe("el VIGILANTE (.github/workflows/vigilante.yml) vigila desde fuera lo mismo que dice la tabla", () => {
  const YML = readFileSync(`${WEB}../../.github/workflows/vigilante.yml`, "utf8");
  /** Las filas de una función de la muestra (`mudada RUTA GEMELA`), como `[ruta, segundo campo]`. */
  const filas = (funcion: string): [string, string][] =>
    [...YML.matchAll(new RegExp(`^\\s*${funcion}\\s+(\\S+)\\s+(\\S+)\\s*$`, "gm"))].map((m) => [m[1]!, m[2]!]);
  /** El cuerpo de una función de varias líneas del paso (b) (`nombre() {` … `}`); "" si no está. */
  const cuerpoDe = (funcion: string): string => new RegExp(`^ {10}${funcion}\\(\\) \\{\\n([\\s\\S]*?)^ {10}\\}$`, "m").exec(YML)?.[1] ?? "";
  /** Las ocho rutas que el CEO pidió vigilar en la muestra del paso (b). */
  const MUESTRA_PEDIDA = ["/en/how-it-works", "/es/benchmarks", "/ca/guides", "/fr/guides/reduce-openai-api-costs", "/de/paper", "/es/pricing", "/it/privacy", "/llms.txt"];
  /** W3 (15-12-2026): una fila por página que solo existe en untwice.com (en, es, uno de los ocho que van al inglés, fr). */
  const MUESTRA_W3 = ["/en/startups", "/es/partners", "/pt/repeat-check", "/fr/legal"];

  it("sin trabajos ni crons nuevos: un solo trabajo (`vigilar`) y un solo cron, cada 6 h", () => {
    expect(YML.match(/^\s*- cron:/gm)).toHaveLength(1);
    expect(YML).toMatch(/^\s*- cron: "13 \*\/6 \* \* \*"$/m);
    const trabajos = YML.split(/^jobs:\s*$/m)[1]!;
    expect([...trabajos.matchAll(/^ {2}([\w-]+):\s*$/gm)].map((m) => m[1])).toEqual(["vigilar"]);
  });

  it("paso (b): la muestra lleva las ocho rutas pedidas y las cuatro de W3, y cada fila dice lo que la tabla dice HOY: «mudada» = 308 a su gemela EXACTA; «espera» = savings la sirve, y la gemela anotada es la que tendrá. Desde el 11-12-2026, todas «mudada»", () => {
    const mudadas = filas("mudada");
    const esperan = filas("espera");
    expect([...mudadas, ...esperan].map(([ruta]) => ruta).sort()).toEqual([...MUESTRA_PEDIDA, ...MUESTRA_W3].sort());
    expect(mudadas.length, "alguna fila ya se muda").toBeGreaterThan(0);
    // Lo que la tabla dice hoy (ESPERAN_A_SU_GEMELA vacía): ninguna fila espera.
    expect(esperan, "desde el 11-12-2026 (UnTwice #17) no espera ninguna fila").toEqual([]);
    expect(mudadas).toEqual([
      ["/en/how-it-works", "https://untwice.com/en/how-it-works/"],
      ["/es/benchmarks", "https://untwice.com/es/benchmarks/"],
      ["/ca/guides", "https://untwice.com/ca/guides/"],
      ["/fr/guides/reduce-openai-api-costs", "https://untwice.com/fr/guides/reduce-openai-api-costs/"],
      ["/de/paper", "https://untwice.com/en/paper/"],
      ["/es/pricing", "https://untwice.com/es/pricing/"],
      ["/it/privacy", "https://untwice.com/en/privacy/"],
      ["/llms.txt", "https://untwice.com/llms.txt"],
      ["/en/startups", "https://untwice.com/en/startups/"],
      ["/es/partners", "https://untwice.com/es/partners/"],
      ["/pt/repeat-check", "https://untwice.com/en/repeat-check/"],
      ["/fr/legal", "https://untwice.com/fr/legal/"],
    ]);
    // Cada página de W3 tiene su fila (y su idioma va donde dice la tabla).
    for (const pagina of PUBLICAS_SOLO_EN_UNTWICE) expect(mudadas.some(([ruta]) => ruta.endsWith(`/${pagina}`)), pagina).toBe(true);
    for (const host of HOSTS_DE_SAVINGS) {
      for (const encendido of INTERRUPTOR) {
        for (const [ruta, destino] of mudadas) {
          expect(decidir({ host, pathname: ruta, search: "", cuentasEnApp: encendido }), `${host}${ruta}`).toEqual({ tipo: "mudada", destino });
        }
        for (const [ruta] of esperan) {
          expect(decidir({ host, pathname: ruta, search: "", cuentasEnApp: encendido }), `${host}${ruta}: la tabla ya la muda; cambia «espera» por «mudada»`).toEqual({ tipo: "servir" });
        }
      }
    }
    for (const [ruta, destino] of esperan) expect(gemelaEnElSitioPublico(ruta, "", new Set()), ruta).toBe(destino);
    // Lo que espera, en la muestra, es justo lo que espera en la tabla (de lo que la muestra toca).
    for (const ruta of [...MUESTRA_PEDIDA, ...MUESTRA_W3]) {
      const espera = gemelaEnElSitioPublico(ruta, "") === null;
      expect(esperan.some(([r]) => r === ruta), `${ruta}: la tabla dice ${espera ? "que espera" : "que se muda"}`).toBe(espera);
    }
  });

  it("paso (b), en la copia de Vercel: una sola fila, /es, con el mismo 308 de un día que en savings (`mudanza`, la misma comprobación de la caducidad); la tabla dice lo mismo en los dos hosts", () => {
    const enLaCopia = filas("mudada_en_la_copia");
    expect(enLaCopia).toEqual([["/es", "https://untwice.com/es/"]]);
    for (const encendido of INTERRUPTOR) {
      for (const [ruta, destino] of enLaCopia) {
        expect(decidir({ host: HOST_COPIA_VERCEL, pathname: ruta, search: "", cuentasEnApp: encendido }), ruta).toEqual({ tipo: "mudada", destino });
        expect(decidir({ host: HOST_SAVINGS, pathname: ruta, search: "", cuentasEnApp: encendido }), ruta).toEqual({ tipo: "mudada", destino });
      }
    }
    // Las dos funciones son la misma comprobación (308 EXACTO, `max-age=86400` y la gemela en 200), cada una en su host.
    expect(YML).toContain(`mudada() { mudanza "https://savings.bivelio.com$1" "$2"; }`);
    expect(YML).toContain(`mudada_en_la_copia() { mudanza "https://${HOST_COPIA_VERCEL}$1" "$2"; }`);
    expect(YML).toContain(`mudanza() { salto_de_un_dia "$1" "$2"; responde "$2"; }`);
    expect(cuerpoDe("salto_de_un_dia")).toContain(`[ "$lectura" = "308 $2" ]`);
    expect(cuerpoDe("salto_de_un_dia")).toContain("grep -qi '^cache-control:.*max-age=86400'");
    expect(cuerpoDe("responde")).toContain(`[ "$codigo" = "200" ]`);
  });

  it("paso (b), SIN idioma: cada fila `sin_idioma` es una ruta sin idioma que la tabla manda con el 308 de un día a su gemela SIN idioma, y allí untwice.com tiene que elegir el idioma (con `Accept-Language: es`, 307 a la española, que es la que la tabla da a /es/<ruta>, y esa en 200). Antes de que UnTwice publique feat/sin-idioma-negocia, en producción estas filas fallan, y deben fallar", () => {
    const sinIdioma = filas("sin_idioma");
    expect(sinIdioma).toEqual([
      ["/how-it-works", "https://untwice.com/how-it-works/"],
      ["/benchmarks", "https://untwice.com/benchmarks/"],
      ["/guides/reduce-openai-api-costs", "https://untwice.com/guides/reduce-openai-api-costs/"],
      ["/migrate-to-0.5", "https://untwice.com/migrate-to-0.5"],
      ["/pricing", "https://untwice.com/pricing/"],
      ["/privacy", "https://untwice.com/privacy/"],
    ]);
    // Las dos que cita la LICENSE-CLOUD.md (§5 y §6), escritas como allí.
    expect(sinIdioma).toContainEqual(["/pricing", gemela("pricing", null)]);
    expect(sinIdioma).toContainEqual(["/privacy", gemela("privacy", null)]);
    for (const [ruta, destino] of sinIdioma) {
      expect(clasificar(ruta).idioma, ruta).toBeNull();
      expect(destino, ruta).not.toMatch(/^https:\/\/untwice\.com\/(en|es|ca|fr)\//);
      for (const host of HOSTS_DE_SAVINGS) {
        for (const encendido of INTERRUPTOR) {
          expect(decidir({ host, pathname: ruta, search: "", cuentasEnApp: encendido }), `${host}${ruta}`).toEqual({ tipo: "mudada", destino });
        }
      }
      // La española que espera el paso (`es/` delante de la cola, como hace el shell) es la gemela que la tabla da a /es<ruta>.
      const espanola = `https://untwice.com/es/${destino.slice("https://untwice.com/".length)}`;
      expect(decidir({ host: HOST_SAVINGS, pathname: `/es${ruta}`, search: "" }), ruta).toEqual({ tipo: "mudada", destino: espanola });
    }
    // La función: el mismo salto que `mudada` (308 EXACTO y `max-age=86400`), y luego la elección del idioma
    // allí (`elige_idioma`, aparte: es la mitad de untwice.com, la que tiene que pasar antes de fusionar).
    expect(YML).toContain(`sin_idioma() { salto_de_un_dia "https://savings.bivelio.com$1" "$2"; elige_idioma "$2"; }`);
    const elige = cuerpoDe("elige_idioma");
    expect(elige).toContain('espanola="https://untwice.com/es/${1#https://untwice.com/}"');
    expect(elige).toContain("-H 'Accept-Language: es'");
    expect(elige).toContain(`[ "$lectura" = "307 $espanola" ]`);
    expect(elige).toContain(`responde "$espanola"`);
  });

  it("paso (b), DESDE app.untwice.com (W3 y app-H10): cada fila `desde_app` es una ruta que ese host manda con 307 EXACTO a su gemela de untwice.com (que tiene que responder 200): las cuatro de W3 y una guía que no existe, que va al índice de guías en su idioma", () => {
    const desdeApp = filas("desde_app");
    expect(desdeApp).toEqual([
      ["/es/startups", "https://untwice.com/es/startups/"],
      ["/ca/partners", "https://untwice.com/ca/partners/"],
      ["/en/repeat-check", "https://untwice.com/en/repeat-check/"],
      ["/de/legal", "https://untwice.com/en/legal/"],
      ["/es/guides/no-existe", "https://untwice.com/es/guides/"],
    ]);
    for (const pagina of PUBLICAS_SOLO_EN_UNTWICE) expect(desdeApp.some(([ruta]) => ruta.endsWith(`/${pagina}`)), pagina).toBe(true);
    for (const [ruta, destino] of desdeApp) {
      for (const encendido of INTERRUPTOR) {
        expect(decidir({ host: HOST_APP, pathname: ruta, search: "", cuentasEnApp: encendido }), ruta).toEqual({ tipo: "redirigir", destino });
      }
    }
    // La función: 307 EXACTO desde app.untwice.com, y la gemela en 200 (la misma `responde` que las demás filas).
    const cuerpo = cuerpoDe("desde_app");
    expect(cuerpo).toContain(`"https://app.untwice.com$1"`);
    expect(cuerpo).toContain(`[ "$lectura" = "307 $2" ]`);
    expect(cuerpo).toContain(`responde "$2"`);
    expect(cuerpo).not.toMatch(/-X|--data|-d /);
  });

  /** Los pasos del trabajo, en orden: su nombre y su `if:` (o `null`). */
  const pasos = (): { nombre: string; si: string | null; sigueSiFalla: boolean }[] => {
    const trozos = YML.split(/^ {6}- name: /m).slice(1);
    return trozos.map((t) => ({
      nombre: t.split("\n")[0]!.trim(),
      si: /^ {8}if: (.+)$/m.exec(t)?.[1]?.trim() ?? null,
      sigueSiFalla: /^ {8}continue-on-error:/m.test(t),
    }));
  };

  it("el orden: lo crítico (firma, revocaciones, (c), candados y los avisos de la renovación) va ANTES que lo de untwice.com ((d), (a) y (b)), y cada paso salvo el primero corre aunque falle otro (`if: ${{ !cancelled() }}`); ninguno lleva continue-on-error, así que si falla cualquiera el trabajo acaba en rojo y sale el correo", () => {
    const lista = pasos();
    const nombres = lista.map((p) => p.nombre);
    expect(nombres).toEqual([
      "La pareja de claves de firma es la correcta",
      "La lista de revocaciones se sirve firmada",
      "La API de licencias, las revocaciones, la sonda de firma y el resto de lo que no se mueve no redirigen",
      "Los candados siguen cerrados",
      "Los avisos de la renovación del año gratis están encendidos y su cron ha corrido en las últimas 26 h",
      "app.untwice.com y las imágenes de los correos responden",
      "El acceso de savings va a app.untwice.com (307 de /es/login a app.untwice.com/es/login)",
      "La portada de savings se ha mudado (308 a untwice.com/es/) y untwice.com/es/ responde",
      "Una muestra de la fase 4 va a su gemela EXACTA de untwice.com (y la gemela responde), o se sirve en savings mientras la espera",
      "Todas las páginas del sitemap de untwice.com responden 200",
      "El vigilante sigue encendido (el 1 y el 15 de cada mes se reactiva a sí mismo; repo público)",
    ]);
    const donde = (prefijo: string) => {
      const i = nombres.findIndex((n) => n.startsWith(prefijo));
      expect(i, prefijo).toBeGreaterThanOrEqual(0);
      return i;
    };
    const criticos = ["La pareja de claves de firma", "La lista de revocaciones", "La API de licencias", "Los candados", "Los avisos de la renovación"].map(donde);
    const deUntwice = ["app.untwice.com y las imágenes", "El acceso de savings", "La portada de savings", "Una muestra de la fase 4"].map(donde);
    expect(Math.max(...criticos)).toBeLessThan(Math.min(...deUntwice));
    expect(lista[0]!.si).toBeNull();
    for (const p of lista.slice(1)) expect(p.si, p.nombre).toBe("${{ !cancelled() }}");
    for (const p of lista) expect(p.sigueSiFalla, p.nombre).toBe(false);
    // Sin pasos de aviso que puedan romperse: el aviso es el correo de GitHub por un trabajo en rojo.
    expect(YML).not.toMatch(/failure\(\)|always\(\)/);
  });

  it("V3 (15-12-2026): cada página del sitemap de untwice.com responde 200 sin redirección, y un sitemap ilegible o casi vacío también avisa; solo GET, en el mismo trabajo (sin crons ni workflows nuevos)", () => {
    const paso = YML.split(/^ {6}- name: /m).find((t) => t.startsWith("Todas las páginas del sitemap de untwice.com"));
    expect(paso).toBeDefined();
    const cuerpo = paso!.split("\n").filter((l) => !l.trim().startsWith("#")).join("\n");
    expect(cuerpo).toContain("https://untwice.com/sitemap.xml");
    expect(cuerpo).toMatch(/\[ "\$total" -ge 40 \] \|\| \{ echo "::error::[^\n]*; exit 1; \}/);
    expect(cuerpo).toContain('[ "$codigo" = "200" ] || { echo "::error::$url devolvió $codigo"; fallos=$((fallos + 1)); }');
    expect(cuerpo).toContain("for url in $paginas; do");
    // La última orden decide el resultado: nada detrás que lo tape.
    const ordenes = cuerpo.split("\n").map((l) => l.trim()).filter(Boolean);
    expect(ordenes.at(-1)).toBe('[ "$fallos" -eq 0 ]');
    expect(cuerpo).not.toMatch(/\|\|\s*true|exit 0|\bhead\b/);
    // curl sin seguir redirecciones (ni -L suelto ni dentro de -sL / -Ls): una página que pasa a redirigir también avisa.
    expect(cuerpo).not.toMatch(/curl[^\n]*\s-[a-zA-Z]*L|--location/);
    // Solo GET.
    expect(cuerpo).not.toMatch(/-X\s*POST|--request|--data|--json|--form|--upload-file|\s-F\b|\s-d|\s-T\b/);
    // Un solo cron (el de cada 6 h): la vigilancia de untwice.com no añade ejecuciones.
    expect(YML.match(/^\s*- cron:/gm)).toHaveLength(1);
  });

  it("paso (a): savings.bivelio.com/es → 308 a https://untwice.com/es/, como la tabla", () => {
    expect(YML).toContain(`[ "$lectura" = "308 https://untwice.com/es/" ]`);
    for (const host of HOSTS_DE_SAVINGS) expect(decidir({ host, pathname: "/es", search: "" })).toEqual({ tipo: "mudada", destino: "https://untwice.com/es/" });
  });

  it("paso (c): TODA la API que no se mueve (app-H11 y V4: también /api/org/entitlements y /api/metering/verification), el webhook de Stripe, el envío de los correos, los logos de /correo/ y un informe de /benchmarks/data/ no redirigen en ningún host, y cada una con el código que da sin credenciales a un GET", () => {
    const sinRedireccion = filas("sin_redireccion");
    expect(sinRedireccion).toEqual([
      ["/api/license/current", "401"],
      ["/licenses/revocations", "200"],
      ["/api/health/signing", "200"],
      ["/api/org/entitlements", "401"],
      ["/api/metering/verification", "405"],
      ["/api/stripe/webhook", "405"],
      ["/api/auth/correo", "405"],
      ["/correo/untwice-logo.png", "200"],
      ["/correo/logo-savings.png", "200"],
      ["/benchmarks/data/2026-09-28/gsm8k-0431.json", "200"],
    ]);
    // Los cinco que llaman los programas instalados (MAPA.md de UnTwice, «API que no se mueve nunca»), todos.
    for (const ruta of ["/api/license/current", "/licenses/revocations", "/api/org/entitlements", "/api/metering/usage", "/api/metering/verification"]) {
      // /api/metering/usage va en los candados, con su POST de siempre (sin clave: 401).
      if (ruta === "/api/metering/usage") expect(YML).toContain("comprobar \"metering sin clave\" https://savings.bivelio.com/api/metering/usage POST 401");
      else expect(sinRedireccion.map(([r]) => r), ruta).toContain(ruta);
    }
    // Ningún POST nuevo: el único es el de siempre, el de los candados (y las filas de (c) son GET: `sin_redireccion` no lleva `-X`).
    const codigo = YML.split("\n").filter((l) => !l.trim().startsWith("#")).join("\n");
    expect([...codigo.matchAll(/^\s*comprobar "[^"]+"\s+(\S+)\s+POST\s+\d{3}\s*$/gm)].map((m) => m[1]), "un solo POST, el de siempre").toEqual([
      "https://savings.bivelio.com/api/metering/usage",
    ]);
    expect(codigo.match(/-X\b|--request|--data|\s-d\s/g), "el único método explícito es el `-X \"$3\"` de los candados").toEqual(["-X"]);
    const servidos = new Set(informesServidos().map(({ fecha, fichero }) => `/benchmarks/data/${fecha}/${fichero}`));
    for (const [ruta, codigo] of sinRedireccion) {
      if (ruta.startsWith("/api/") || ruta.startsWith("/licenses/")) expect(API_QUE_NO_SE_MUEVE, ruta).toContain(ruta);
      else if (ruta.startsWith("/benchmarks/data/")) expect(servidos.has(ruta), `${ruta}: el build no lo genera`).toBe(true);
      else expect(ARBOL.ficheros, ruta).toContain(ruta);
      // Un 405 a un GET es una ruta sin GET de verdad: o no lo exporta, o exporta el 405 de lib/api/respuestas.ts.
      if (codigo === "405") {
        const fuente = readFileSync(`${WEB}app${ruta}/route.ts`, "utf8");
        expect(fuente, ruta).toMatch(/export async function POST\(/);
        expect(fuente, ruta).not.toMatch(/export (async )?function GET\(/);
      }
      for (const host of TODOS) {
        for (const encendido of INTERRUPTOR) expect(decidir({ host, pathname: ruta, search: "", cuentasEnApp: encendido }), `${host}${ruta}`).toEqual({ tipo: "servir" });
      }
    }
  });

  it("los candados: cada cron de /api/cron/ está, con un GET sin credencial que tiene que dar 401 (app-H11: faltaba cobrar-asientos)", () => {
    const candados = [...YML.matchAll(/^\s*comprobar "[^"]+"\s+https:\/\/savings\.bivelio\.com(\S+)\s+(GET|POST)\s+(\d{3})\s*$/gm)].map((m) => [m[1]!, m[2]!, m[3]!]);
    const crons = ARBOL.handlers.filter((h) => h.startsWith("/api/cron/"));
    expect(crons.length).toBeGreaterThan(5);
    for (const cron of crons) expect(candados, cron).toContainEqual([cron, "GET", "401"]);
    expect(candados).toContainEqual(["/api/cron/cobrar-asientos", "GET", "401"]);
  });

  it("I10 · el vigilante se mantiene encendido en un repo público: el 1 y el 15 de cada mes (y a mano) se reactiva a sí mismo con `gh workflow enable`, con el único permiso que hace falta (`actions: write`), y solo a sí mismo", () => {
    // El permiso, en el trabajo y solo ese: el resto del GITHUB_TOKEN queda en `none`.
    expect(YML.match(/^\s*permissions:/gm)).toHaveLength(1);
    expect(YML).toMatch(/^ {2}vigilar:\n {4}runs-on: ubuntu-latest\n(?: {4}#.*\n)* {4}permissions:\n {6}actions: write\n {4}steps:$/m);
    expect(YML).not.toMatch(/contents: write|write-all|id-token|pull-requests: write/);
    // Se puede lanzar a mano (y así reactivarlo sin esperar al día 1 o 15).
    expect(YML).toMatch(/^ {2}workflow_dispatch:\s*$/m);
    const sinComentarios = (t: string) => t.split("\n").filter((l) => !l.trim().startsWith("#")).join("\n");
    const pasosConGh = YML.split(/^ {6}- name: /m).filter((t) => sinComentarios(t).includes("gh workflow"));
    expect(pasosConGh).toHaveLength(1);
    const paso = pasosConGh[0]!;
    expect(paso).toMatch(/^El vigilante sigue encendido/);
    expect(paso).toContain("if: ${{ !cancelled() }}");
    expect(paso).toContain("GH_TOKEN: ${{ github.token }}");
    expect(paso).toContain(`gh workflow enable vigilante.yml --repo "$GITHUB_REPOSITORY"`);
    // Solo este workflow (reactivar otro desharía un apagado hecho a propósito), y es el fichero que se lee aquí.
    expect([...sinComentarios(YML).matchAll(/gh workflow (\w+) (\S+)/g)].map((m) => `${m[1]} ${m[2]}`)).toEqual(["enable vigilante.yml"]);
    expect(existsSync(`${WEB}../../.github/workflows/vigilante.yml`)).toBe(true);
    // Cuándo: el 1 y el 15 (UTC), o al lanzarlo a mano; los demás días sale sin llamar a nada.
    expect(paso).toContain("dia=$(date -u +%d)");
    expect(paso).toContain(`[ "$GITHUB_EVENT_NAME" != "workflow_dispatch" ] && [ "$dia" != "01" ] && [ "$dia" != "15" ]`);
    // Si no lo consigue, el trabajo acaba en rojo (y llega el correo): sin `continue-on-error` ni `|| true`.
    expect(paso).toContain("exit 1");
    expect(paso).not.toMatch(/\|\| true|continue-on-error/);
  });

  it("paso (d): con la 3A encendida, savings /es/login → 307 a https://app.untwice.com/es/login", () => {
    expect(YML).toContain(`[ "$lectura" = "307 https://app.untwice.com/es/login" ]`);
    for (const host of HOSTS_DE_SAVINGS) {
      expect(decidir({ host, pathname: "/es/login", search: "", cuentasEnApp: true })).toEqual({ tipo: "redirigir", destino: `https://${HOST_APP}/es/login` });
    }
  });
});
