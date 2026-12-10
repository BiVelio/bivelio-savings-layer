import { existsSync, readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { locales } from "./i18n/config";
import {
  HOST_APP,
  HOST_COPIA_VERCEL,
  HOST_SAVINGS,
  HOST_SITIO_PUBLICO,
  INTERRUPTOR_3A,
  ROBOTS_DE_APP,
  clasificar,
  cuentasEnAppUntwice,
  decidir,
  enlaceEnElHostDeCuentas,
  directoAlHostDeCuentas,
  enlaceFueraDelHostDeCuentas,
  entradaALaCuenta,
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
 * Las dos tablas de aquí abajo están escritas a mano A PROPÓSITO, copiadas del
 * plan (§3.1 y §3.2) y no importadas de lib/hosts/reglas.ts: si el código y el
 * plan dejan de decir lo mismo, tiene que notarse.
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
  "dashboard/team",
  "dashboard/verify",
  "dashboard/your-bench",
  "invitacion/[token]",
  "captura-cuenta",
  "captura-estados",
  "captura-panel",
];

/** §3.2 · Páginas públicas (la portada va aparte). */
const PUBLICAS = ["how-it-works", "pricing", "benchmarks", "guides", "guides/[slug]", "paper", "migrate-to-0.5", "privacy", "kit"];

/** §2 H y §3.5 · Las legales: en savings.bivelio.com se sirven, sin redirección. */
const LEGALES = ["pricing", "privacy"];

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
  "[slug]": "reducir-la-factura-de-openai",
  "[fecha]": "2026-10-01",
  "[fichero]": "banco-semanal-5bec174.json",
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

type Respuesta = { status: number; location: string | null };

type ReglaDeConfig = { source: string; has?: { type: string; value: string }[]; headers?: { key: string; value: string }[]; destination?: string; statusCode?: number; permanent?: boolean };
const cfg = config as unknown as {
  headers: () => Promise<ReglaDeConfig[]>;
  rewrites: () => Promise<{ beforeFiles: ReglaDeConfig[]; afterFiles?: ReglaDeConfig[]; fallback?: ReglaDeConfig[] }>;
  redirects: () => Promise<ReglaDeConfig[]>;
};

/**
 * Adónde manda la app una petición. Devuelve `location: null` cuando se sirve.
 * Una redirección DENTRO del mismo host (next-intl poniendo el idioma, el
 * callback llevando al panel) se devuelve como ruta relativa.
 *
 * Como en Next, las redirecciones de next.config.mjs van ANTES que el
 * middleware: `/migrate-to-0.5` sin idioma nunca llega a él. Todas son de
 * fuente exacta y sin condición (lo fija la última prueba de este fichero).
 */
async function pedir(host: string, rutaYConsulta: string, encendido: boolean): Promise<Respuesta> {
  vi.stubEnv(INTERRUPTOR_3A, encendido ? "1" : "");
  const url = `https://${host}${rutaYConsulta}`;
  const pathname = new URL(url).pathname;

  const delConfig = (await cfg.redirects()).find((r) => r.source === pathname);
  if (delConfig) {
    return { status: delConfig.statusCode ?? (delConfig.permanent ? 308 : 307), location: delConfig.destination! + new URL(url).search };
  }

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
  return { status: res.status, location: destino.host === host ? destino.pathname + destino.search : destino.toString() };
}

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
    for (const p of PUBLICAS) {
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
    expect(await pedir(HOST_APP, "/en/%70ricing?plan=pro", false)).toEqual({ status: 307, location: `https://${HOST_SAVINGS}/en/%70ricing?plan=pro` });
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
    for (const p of PUBLICAS) {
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
        for (const host of TODOS) {
          for (const encendido of INTERRUPTOR) {
            expect(decidir({ host, pathname: v, search: CONSULTA, cuentasEnApp: encendido, idiomaElegido: "ca" }), `${host}${v}`).toEqual(
              // El enlace de los correos es la única ruta de la API que la 3A mueve, y solo tal cual.
              v === "/auth/callback" && encendido && HOSTS_DE_SAVINGS.includes(host)
                ? { tipo: "redirigir", destino: `https://${HOST_APP}/auth/callback${CONSULTA}` }
                : { tipo: "servir" },
            );
          }
        }
      }
    }
  });

  it("H4 · ⛔ las legales (/pricing, /privacy), escritas como se escriban, nunca son páginas de cuenta ni salen de savings", () => {
    for (const legal of LEGALES) {
      for (const ruta of [`/${legal}`, ...locales.map((l) => `/${l}/${legal}`)]) {
        for (const v of variantes(ruta)) {
          expect(clasificar(v).clase, v).toBe("publica");
          for (const host of [...HOSTS_DE_SAVINGS, ...OTROS_HOSTS]) {
            for (const encendido of INTERRUPTOR) {
              expect(decidir({ host, pathname: v, search: CONSULTA, cuentasEnApp: encendido, idiomaElegido: "ca" }), `${host}${v}`).toEqual({ tipo: "servir" });
            }
          }
          // En app.untwice.com, a la MISMA ruta de savings, tal cual se escribió.
          expect(decidir({ host: HOST_APP, pathname: v, search: CONSULTA }), v).toEqual({
            tipo: "redirigir",
            destino: `https://${HOST_SAVINGS}${v}${CONSULTA}`,
          });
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
          // La ÚNICA excepción de toda la tabla es el enlace de los correos, y
          // tiene su prueba más abajo.
          if (ruta === "/auth/callback" && encendido && HOSTS_DE_SAVINGS.includes(host)) continue;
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

describe("⛔ las páginas legales (/pricing y /privacy) no salen de savings.bivelio.com", () => {
  it("en savings.bivelio.com y en la copia de Vercel se sirven, con el interruptor apagado o encendido", async () => {
    for (const host of [...HOSTS_DE_SAVINGS, ...OTROS_HOSTS]) {
      for (const encendido of INTERRUPTOR) {
        for (const legal of LEGALES) {
          for (const loc of locales) {
            expect(await pedir(host, `/${loc}/${legal}${CONSULTA}`, encendido), `${host}/${loc}/${legal}`).toEqual({ status: 200, location: null });
          }
          // Sin idioma: next-intl lo pone, en el mismo host. Nada más.
          const r = await pedir(host, `/${legal}${CONSULTA}`, encendido);
          expect(r, `${host}/${legal}`).toEqual({ status: 307, location: `/en/${legal}${CONSULTA}` });
        }
      }
    }
  });

  it("en app.untwice.com su único destino posible es la propia página legal de savings.bivelio.com (plan §3.2)", async () => {
    for (const encendido of INTERRUPTOR) {
      for (const legal of LEGALES) {
        for (const ruta of [`/${legal}`, ...locales.map((l) => `/${l}/${legal}`)]) {
          expect(await pedir(HOST_APP, ruta + CONSULTA, encendido), ruta).toEqual({
            status: 307,
            location: `https://${HOST_SAVINGS}${ruta}${CONSULTA}`,
          });
        }
      }
    }
  });
});

describe("interruptor APAGADO (lo de hoy): savings.bivelio.com no manda a nadie a ningún sitio", () => {
  it("ninguna página —de cuenta, pública o portada— sale del host, y las que ya traen idioma se sirven", async () => {
    for (const host of [...HOSTS_DE_SAVINGS, ...OTROS_HOSTS]) {
      for (const pagina of ["", ...TABLA_3A, ...PUBLICAS]) {
        const cola = pagina ? `/${concreta(pagina)}` : "";
        for (const loc of locales) {
          expect(await pedir(host, `/${loc}${cola}${CONSULTA}`, false), `${host}/${loc}${cola}`).toEqual({ status: 200, location: null });
        }
        // Sin idioma: lo de siempre, next-intl lleva a /en/… en el mismo host
        // (a `/migrate-to-0.5` la lleva antes next.config, con su 301).
        expect(await pedir(host, `${cola || "/"}${CONSULTA}`, false), `${host}${cola || "/"}`).toEqual({
          status: cola === "/migrate-to-0.5" ? 301 : 307,
          location: `/en${cola}${CONSULTA}`,
        });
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
      // Las públicas, la portada y la API no se mueven, con cookie o sin ella.
      expect(await conCookie(host, "/pricing", "NEXT_LOCALE=ca")).toEqual({ status: 307, location: `https://${host}/ca/pricing` });
      expect((await conCookie(host, "/ca/pricing", "NEXT_LOCALE=ca")).location).toBeNull();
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

  it("las páginas públicas y la portada de savings.bivelio.com siguen donde están (eso es la fase 4)", async () => {
    for (const host of HOSTS_DE_SAVINGS) {
      for (const pagina of ["", ...PUBLICAS]) {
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

  it("los enlaces «al inicio» salen al sitio público: es → /es/, en → /en/, y los demás idiomas → /en/ hasta la fase 4", () => {
    expect(HOST_SITIO_PUBLICO).toBe("untwice.com");
    for (const loc of locales) {
      const portada = `https://untwice.com/${loc === "es" ? "es" : "en"}/`;
      expect(enlaceEnElHostDeCuentas("/", loc), loc).toEqual({ tipo: "fuera", href: portada });
      expect(enlaceEnElHostDeCuentas("/#offers", loc), loc).toEqual({ tipo: "fuera", href: `${portada}#offers` });
      expect(enlaceEnElHostDeCuentas("/#sdk-install", loc), loc).toEqual({ tipo: "fuera", href: `${portada}#sdk-install` });
      expect(enlaceEnElHostDeCuentas("/?x=1#offers", loc), loc).toEqual({ tipo: "fuera", href: `${portada}#offers` });
    }
    expect(enlaceEnElHostDeCuentas("/", "xx")).toEqual({ tipo: "fuera", href: "https://untwice.com/en/" });
  });

  it("los enlaces a páginas públicas dejan de ser un Link de Next (ni precarga ni fetch al pulsar) y se abren EN OTRA PESTAÑA (AUTH-M1); los de cuenta y los de fuera se quedan como están", () => {
    for (const pagina of PUBLICAS) {
      const ruta = `/${concreta(pagina)}`;
      for (const cola of ["", "#oferta", "?plan=pro", "?plan=pro#oferta"]) {
        expect(enlaceEnElHostDeCuentas(ruta + cola, "es"), ruta + cola).toEqual({ tipo: "sin-next", origen: "", pestanaNueva: true });
        // Igual con la 3A encendida o apagada: en app.untwice.com el interruptor no cuenta.
        for (const encendido of INTERRUPTOR) {
          expect(tratoDelEnlace({ ruta: ruta + cola, idioma: "es", host: HOST_APP, cuentasEnApp: encendido })).toEqual({ tipo: "sin-next", origen: "", pestanaNueva: true });
        }
      }
    }
    for (const pagina of TABLA_3A) {
      expect(enlaceEnElHostDeCuentas(`/${concreta(pagina)}?next=%2Fes`, "es"), pagina).toEqual({ tipo: "igual" });
    }
    for (const ruta of ["https://untwice.com/", "//evil.com", "mailto:a@b.c", "#ancla", "", "/api/health", "/no-existe"]) {
      expect(enlaceEnElHostDeCuentas(ruta, "es"), ruta).toEqual({ tipo: "igual" });
    }
  });

  it("cada página pública va a la MISMA ruta y consulta de savings.bivelio.com, con 307", async () => {
    for (const encendido of INTERRUPTOR) {
      for (const pagina of PUBLICAS) {
        const cola = `/${concreta(pagina)}`;
        for (const ruta of [cola, ...locales.map((l) => `/${l}${cola}`)]) {
          // `/migrate-to-0.5` sin idioma no llega al middleware: next.config la
          // manda antes (301) a /en/migrate-to-0.5, en el mismo host, y de ahí
          // sale hacia savings como las demás. Dos saltos, mismo final.
          if (ruta === "/migrate-to-0.5") {
            expect(await pedir(HOST_APP, ruta + CONSULTA, encendido), ruta).toEqual({ status: 301, location: `/en/migrate-to-0.5${CONSULTA}` });
            continue;
          }
          expect(await pedir(HOST_APP, ruta + CONSULTA, encendido), ruta).toEqual({
            status: 307,
            location: `https://${HOST_SAVINGS}${ruta}${CONSULTA}`,
          });
        }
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
  const OTROS_ENLACES = ["/", "/#offers", "/pricing", "/pricing#oferta", "/how-it-works", "/guides/una-guia", "/api/skill/descargar", "/no-existe", "https://untwice.com/", "//evil.com", "#ancla"];

  it("interruptor APAGADO: ningún enlace cambia, en ningún host que no sea app.untwice.com (también mientras el host no se sabe)", () => {
    for (const host of [null, ...HOSTS_DE_SAVINGS, ...OTROS_HOSTS]) {
      for (const ruta of [...ENLACES_DE_CUENTA, ...OTROS_ENLACES]) {
        expect(tratoDelEnlace({ ruta, idioma: "es", host, cuentasEnApp: false }), `${host} ${ruta}`).toEqual({ tipo: "igual" });
      }
      expect(entradaALaCuenta(host, "es", false), String(host)).toBeNull();
      expect(directoAlHostDeCuentas("/api/skill/descargar", host, false), String(host)).toBeNull();
    }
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
      // Lo que no es de cuenta, igual que siempre.
      for (const ruta of OTROS_ENLACES) expect(tratoDelEnlace({ ruta, idioma: "es", host, cuentasEnApp: true }), `${host} ${ruta}`).toEqual({ tipo: "igual" });
    }
  });

  it("interruptor ENCENDIDO: mientras el host no se sabe (el servidor) o en otro host, un <a> a la ruta de este host (sin JavaScript, el 307 la lleva igual)", () => {
    for (const host of [null, undefined, ...OTROS_HOSTS]) {
      for (const ruta of ENLACES_DE_CUENTA) {
        expect(enlaceFueraDelHostDeCuentas(ruta, host, true), `${host} ${ruta}`).toEqual({ tipo: "sin-next", origen: "", pestanaNueva: false });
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

  it("⛔ next.config no lleva ninguna redirección con condición de host ni hacia otro dominio", async () => {
    // Las redirecciones del config corren ANTES que todo y no las ve el resto
    // de esta prueba: las de host se deciden en lib/hosts/reglas.ts y solo ahí.
    for (const encendido of ["", "1"]) {
      vi.stubEnv(INTERRUPTOR_3A, encendido);
      for (const r of await cfg.redirects()) {
        expect(r.has, r.source).toBeUndefined();
        // `pedir` las aplica por fuente exacta: ninguna puede llevar patrón.
        expect(/[:*(]/.test(r.source), r.source).toBe(false);
        expect(r.destination!.startsWith("/"), r.source).toBe(true);
        expect(r.source.startsWith("/api") || r.source.startsWith("/auth") || r.source.startsWith("/licenses"), r.source).toBe(false);
      }
    }
  });
});
