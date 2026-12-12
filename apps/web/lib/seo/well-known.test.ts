import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";

import { CADUCIDAD_DE_LA_MUDANZA, DIRECCIONES_VIEJAS, FICHEROS_CON_GEMELA, HOST_APP, HOST_COPIA_VERCEL, HOST_SAVINGS } from "@/lib/hosts/reglas";
import middleware from "@/middleware";

// El config exporta withNextIntl(nextConfig).
import config from "../../next.config.mjs";

/**
 * /.well-known/llms.txt y /.well-known/llms-full.txt llevan a los ficheros de
 * la raíz con una redirección permanente, en vez de acabar en
 * /en/.well-known/llms.txt, que es un 404 (auditoría SEO, 2026-11-30).
 *
 * Desde el 11-12-2026 no es una redirección de next.config.mjs (corría antes
 * que el middleware y daba, en savings.bivelio.com, un salto de más antes del
 * 308 a untwice.com): la decide lib/hosts/reglas.ts (`DIRECCIONES_VIEJAS`). En
 * savings y su copia, un solo 308 de un día a los de untwice.com; en
 * app.untwice.com, 307 allí; en los demás hosts, el 308 de siempre a los de la
 * raíz del mismo host.
 */
const pedir = async (host: string, ruta: string) => {
  const res = await middleware(new NextRequest(`https://${host}${ruta}`, { headers: { host } }));
  return { status: res.status, location: res.headers.get("location"), cache: res.headers.get("cache-control") };
};

describe("/.well-known/llms*.txt", () => {
  it("son direcciones viejas de la regla, con 308 hacia /llms.txt y /llms-full.txt, y next.config.mjs ya no lleva redirecciones", async () => {
    for (const fichero of ["llms.txt", "llms-full.txt"]) {
      expect(DIRECCIONES_VIEJAS.get(`/.well-known/${fichero}`), fichero).toEqual({ raiz: `/${fichero}`, codigo: 308 });
    }
    expect(await (config as { redirects?: () => Promise<unknown[]> }).redirects?.()).toBeUndefined();
  });

  it("en savings.bivelio.com y su copia, UN 308 de un día a los de untwice.com (antes, 308 a /llms.txt y luego otro 308)", async () => {
    for (const host of [HOST_SAVINGS, HOST_COPIA_VERCEL]) {
      for (const fichero of ["llms.txt", "llms-full.txt"]) {
        expect(await pedir(host, `/.well-known/${fichero}`), `${host} ${fichero}`).toEqual({
          status: 308,
          location: `https://untwice.com/${fichero}`,
          cache: CADUCIDAD_DE_LA_MUDANZA,
        });
      }
    }
  });

  it("en app.untwice.com, 307 a los de untwice.com, como /llms*.txt de ese host", async () => {
    for (const fichero of ["llms.txt", "llms-full.txt"]) {
      const r = await pedir(HOST_APP, `/.well-known/${fichero}`);
      expect({ status: r.status, location: r.location }, fichero).toEqual({ status: 307, location: `https://untwice.com/${fichero}` });
    }
  });

  it("en los demás hosts, 308 al route handler de la raíz del mismo host, sin otra redirección en cadena", async () => {
    for (const host of ["localhost:4612", "bivelio-savings-web-git-una-rama-bivelio.vercel.app"]) {
      for (const fichero of ["llms.txt", "llms-full.txt"]) {
        const r = await pedir(host, `/.well-known/${fichero}`);
        expect(r.status, `${host} ${fichero}`).toBe(308);
        expect(new URL(r.location!).pathname, `${host} ${fichero}`).toBe(`/${fichero}`);
        // El destino es el handler de verdad: el middleware lo deja pasar, no es otra dirección vieja.
        expect(FICHEROS_CON_GEMELA.has(`/${fichero}`), fichero).toBe(true);
        expect(DIRECCIONES_VIEJAS.has(`/${fichero}`), fichero).toBe(false);
        const destino = await middleware(new NextRequest(`https://${host}/${fichero}`, { headers: { host } }));
        expect(destino.headers.get("x-middleware-next"), `${host}/${fichero}`).toBe("1");
      }
    }
  });
});
