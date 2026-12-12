import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { NextRequest } from "next/server";
import { describe, it, expect } from "vitest";

import { DIRECCIONES_VIEJAS, ESPERAN_A_SU_GEMELA, FICHEROS_CON_GEMELA } from "./lib/hosts/reglas";
import middleware from "./middleware";

/**
 * EL MIDDLEWARE TIENE QUE VER TODA URL QUE NO SEA UN FICHERO.
 *
 * POR QUÉ EXISTE. Con la 0.5.0 publicada, `GET /foo.png`, `/foo.bar`,
 * `/favicon.ico` o `/authors` daban **500** en vez de 404. El `matcher` del
 * middleware excluía «cualquier ruta con un punto» y cualquier ruta que
 * EMPEZARA por `api`, `auth`… (sin barra). Esas URL se saltaban next-intl,
 * `[locale]` recibía «foo.png» como idioma y `Intl.NumberFormat("foo.png")`
 * reventaba antes de que el `notFound()` del layout llegara a contar.
 *
 * El `matcher` tiene que ser un literal (Next lo lee en el build sin ejecutar
 * el módulo), así que no puede derivarse de la carpeta `public/`. Este test es
 * lo que impide que se desincronicen: si alguien añade un fichero a la raíz de
 * `public/` y no lo excluye, el middleware lo mandaría a `/<idioma>/…` y el
 * fichero dejaría de servirse.
 *
 * La conversión a RegExp imita la de Next para este patrón (un único grupo de
 * expresión regular, anclado): lo que de verdad lo valida es `next build` +
 * una petición real, que es lo que se hizo al escribirlo.
 */

const WEB = fileURLToPath(new URL("./", import.meta.url));

function matcher(): RegExp {
  const src = readFileSync(WEB + "middleware.ts", "utf8");
  const m = src.match(/matcher:\s*\[\s*"((?:[^"\\]|\\.)*)"/);
  expect(m, "no se encuentra el matcher en middleware.ts").not.toBeNull();
  // El literal de TS lleva las barras escapadas: «\\.» en el fuente es «\.».
  const patron = JSON.parse(`"${m![1]}"`) as string;
  return new RegExp(`^${patron}$`);
}

const pasaPorElMiddleware = (ruta: string) => matcher().test(ruta);

describe("el matcher del middleware", () => {
  it("las URL con punto que NO son ficheros pasan por next-intl (antes, 500)", () => {
    for (const ruta of ["/foo.png", "/foo.bar", "/favicon.png", "/apple-touch-icon-120x120.png", "/migrate-to-0.5", "/x.y/z"]) {
      expect(pasaPorElMiddleware(ruta), ruta).toBe(true);
    }
  });

  it("un prefijo reservado sin barra no se come la ruta (/authors no es /auth/)", () => {
    for (const ruta of ["/authors", "/apiary", "/licensesx", "/_vercelx", "/datos", "/fontsy"]) {
      expect(pasaPorElMiddleware(ruta), ruta).toBe(true);
    }
  });

  it("las páginas siguen pasando por él, con y sin idioma", () => {
    for (const ruta of ["/", "/es", "/en/pricing", "/pricing", "/en/migrate-to-0.5", "/es/foo.png", "/en/opengraph-image"]) {
      expect(pasaPorElMiddleware(ruta), ruta).toBe(true);
    }
  });

  it("las direcciones viejas de la raíz (/landing.html, /.well-known/llms*.txt) pasan por él: desde el 11-12-2026 es él quien las lleva a su sitio", () => {
    expect([...DIRECCIONES_VIEJAS.keys()].sort()).toEqual(["/.well-known/llms-full.txt", "/.well-known/llms.txt", "/landing.html"]);
    for (const ruta of DIRECCIONES_VIEJAS.keys()) expect(pasaPorElMiddleware(ruta), ruta).toBe(true);
  });

  it("los route handlers sin idioma y lo interno de Next/Vercel quedan fuera", () => {
    for (const ruta of [
      "/api/health",
      "/api/stripe/webhook",
      "/auth/callback",
      "/auth/signout",
      "/licenses/revocations",
      "/_next/static/chunks/main.js",
      "/_vercel/insights/script.js",
      // Los envíos de Vercel Web Analytics (lib/medicion/eventos.ts → RUTAS_DE_VERCEL):
      // sin punto, así que solo los salva el prefijo `_vercel/`.
      "/_vercel/insights/view",
      "/_vercel/insights/event",
      "/robots.txt",
      "/sitemap.xml",
    ]) {
      expect(pasaPorElMiddleware(ruta), ruta).toBe(false);
    }
  });

  it("/favicon.ico es un fichero de public/ y queda fuera, por su ruta exacta (antes: 307 a /en/favicon.ico, un 404)", () => {
    expect(pasaPorElMiddleware("/favicon.ico")).toBe(false);
    for (const ruta of ["/favicon.icox", "/favicon.ico/x", "/en/favicon.ico"]) {
      expect(pasaPorElMiddleware(ruta), ruta).toBe(true);
    }
  });

  it("/apple-touch-icon.png y /apple-touch-icon-precomposed.png son ficheros de public/ y quedan fuera, por su ruta exacta (antes: 307 a /en/… y un 404)", () => {
    // iOS, Safari y los lectores de enlaces los piden en la raíz sin leer el
    // <head> (auditoría final del 12-12-2026). Son el icono de Apple de
    // UnTwice (app/iconos-untwice.test.ts fija que son los mismos bytes).
    for (const ruta of ["/apple-touch-icon.png", "/apple-touch-icon-precomposed.png"]) {
      expect(pasaPorElMiddleware(ruta), ruta).toBe(false);
    }
    for (const ruta of ["/apple-touch-icon.pngx", "/apple-touch-icon.png/x", "/en/apple-touch-icon.png", "/apple-touch-icon-152x152.png"]) {
      expect(pasaPorElMiddleware(ruta), ruta).toBe(true);
    }
  });

  it("/llms.txt y /llms-full.txt pasan por él desde la fase 4 (para mudarse a untwice.com desde savings), y él los deja pasar tal cual donde no se mudan", async () => {
    // Hasta la fase 4 se excluían por su ruta exacta. Ahora el middleware los
    // ve para poder responder el 308 de savings.bivelio.com (el handler es
    // estático, el mismo en todos los hosts, y no puede decidirlo él). En los
    // demás hosts no deben llegar a next-intl, que los llevaría a /en/llms.txt
    // (un 404): el middleware deja pasar SOLO la ruta exacta, la única que
    // llega a su handler. Con algo detrás, o escrita de otra forma
    // (`/LLMS.TXT`, `/%6Clms.txt`), ya no es el fichero: va a next-intl y a la
    // 404 propia, como siempre (dejarla pasar la llevaba a [locale] y a un 500).
    for (const ruta of ["/llms.txt", "/llms-full.txt", "/llms.txt/x", "/llms.txtx", "/llms-full.txt/x", "/en/llms.txt", "/LLMS.TXT"]) {
      expect(pasaPorElMiddleware(ruta), ruta).toBe(true);
    }
    expect([...FICHEROS_CON_GEMELA].sort()).toEqual(["/llms-full.txt", "/llms.txt"]);
    // Desde el 11-12-2026 (UnTwice #17) ninguno espera a su gemela: en
    // app.untwice.com van, con 307, a los de untwice.com (lib/hosts/reglas.ts).
    expect(["/llms.txt", "/llms-full.txt"].filter((r) => ESPERAN_A_SU_GEMELA.has(r)), "desde el 11-12-2026 ninguno espera a su gemela").toEqual([]);
    for (const ruta of ["/llms.txt", "/llms-full.txt"]) {
      const res = await middleware(new NextRequest(`https://app.untwice.com${ruta}`, { headers: { host: "app.untwice.com" } }));
      expect(res.status, ruta).toBe(307);
      expect(res.headers.get("location"), ruta).toBe(`https://untwice.com${ruta}`);
    }
    // En savings.bivelio.com y su copia se mudan: 308 de un día a los de untwice.com,
    // escritos como se escriban (la regla decide como `clasificar`).
    for (const host of ["savings.bivelio.com", "bivelio-savings-web.vercel.app"]) {
      for (const [ruta, destino] of [
        ["/llms.txt", "https://untwice.com/llms.txt"],
        ["/llms-full.txt", "https://untwice.com/llms-full.txt"],
        ["/LLMS.TXT", "https://untwice.com/llms.txt"],
        ["/%6Clms-full.txt", "https://untwice.com/llms-full.txt"],
      ]) {
        const res = await middleware(new NextRequest(`https://${host}${ruta}`, { headers: { host } }));
        expect(res.status, `${host}${ruta}`).toBe(308);
        expect(res.headers.get("location"), `${host}${ruta}`).toBe(destino);
        expect(res.headers.get("cache-control"), `${host}${ruta}`).toBe("max-age=86400");
      }
    }
    // Donde no se mudan (desarrollo y previews), el middleware los deja pasar tal cual.
    for (const host of ["localhost:4612", "bivelio-savings-web-git-una-rama-bivelio.vercel.app"]) {
      for (const ruta of ["/llms.txt", "/llms-full.txt"]) {
        const res = await middleware(new NextRequest(`https://${host}${ruta}`, { headers: { host } }));
        expect(res.status, `${host}${ruta}`).toBe(200);
        expect(res.headers.get("location"), `${host}${ruta}`).toBeNull();
        expect(res.headers.get("x-middleware-next"), `${host}${ruta}`).toBe("1");
      }
      for (const ruta of ["/LLMS.TXT", "/Llms.txt", "/LLMS-FULL.TXT", "/%6Clms.txt", "/llms.txt/x"]) {
        const res = await middleware(new NextRequest(`https://${host}${ruta}`, { headers: { host } }));
        expect(res.headers.get("x-middleware-next"), `${host}${ruta}: no es el handler, no se deja pasar tal cual`).toBeNull();
        expect(res.status, `${host}${ruta}`).toBe(307);
        expect(new URL(res.headers.get("location")!).pathname, `${host}${ruta}`).toMatch(/^\/en\//);
      }
    }
  });

  it("los informes del banco (/benchmarks/data/…/x.json) quedan fuera; /benchmarks sin idioma, no", () => {
    expect(pasaPorElMiddleware("/benchmarks/data/2026-10-01/banco-semanal-5bec174.json")).toBe(false);
    expect(pasaPorElMiddleware("/benchmarks")).toBe(true);
    expect(pasaPorElMiddleware("/en/benchmarks")).toBe(true);
  });

  it("todo route handler fuera de [locale] queda fuera del middleware", () => {
    // Su prefijo estático (hasta el primer segmento dinámico) + algo con punto.
    const handlers: string[] = [];
    const recorrer = (dir: string, ruta: string[]) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        if (e.isDirectory() && e.name !== "[locale]") recorrer(`${dir}/${e.name}`, [...ruta, e.name]);
        else if (e.name === "route.ts") handlers.push(ruta.join("/"));
      }
    };
    recorrer(WEB + "app", []);
    expect(handlers.length).toBeGreaterThan(3);
    for (const h of handlers) {
      // Un handler que ES un fichero de la raíz (app/llms.txt/route.ts) sirve
      // solo esa ruta exacta. Desde la fase 4 es la excepción: pasa por el
      // middleware, que lo muda desde savings o lo deja pasar tal cual.
      if (!h.includes("/") && h.includes(".")) {
        expect(pasaPorElMiddleware(`/${h}`), `app/${h}/route.ts → /${h}`).toBe(true);
        expect(FICHEROS_CON_GEMELA.has(`/${h}`), `app/${h}/route.ts: el middleware lo deja pasar`).toBe(true);
        continue;
      }
      const estatico = h.split("/").filter((s, i, a) => !a.slice(0, i + 1).some((x) => x.startsWith("[")));
      const ruta = `/${[...estatico, "x", "y.json"].join("/")}`;
      expect(pasaPorElMiddleware(ruta), `app/${h}/route.ts → ${ruta}`).toBe(false);
    }
  });

  it("todo lo que hay en la raíz de public/ queda fuera (si no, dejaría de servirse)", () => {
    const entradas = readdirSync(WEB + "public", { withFileTypes: true });
    expect(entradas.length).toBeGreaterThan(0);
    for (const e of entradas) {
      if (e.name.startsWith(".")) continue;
      const ruta = e.isDirectory() ? `/${e.name}/cualquier-cosa.png` : `/${e.name}`;
      expect(pasaPorElMiddleware(ruta), `public/${e.name} → ${ruta}`).toBe(false);
    }
  });
});
