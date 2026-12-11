import { describe, expect, it } from "vitest";

// El config exporta withNextIntl(nextConfig); `redirects()` sigue siendo la nuestra.
import config from "../../next.config.mjs";

type Redireccion = { source: string; destination: string; statusCode?: number; permanent?: boolean };

/**
 * /.well-known/llms.txt y /.well-known/llms-full.txt llevan a los ficheros de
 * la raíz con una redirección permanente, en vez de acabar en
 * /en/.well-known/llms.txt, que es un 404 (auditoría SEO, 2026-11-30).
 */
describe("/.well-known/llms*.txt", () => {
  it("redirigen con 308 a /llms.txt y /llms-full.txt", async () => {
    const reglas = await (config as { redirects: () => Promise<Redireccion[]> }).redirects();
    for (const fichero of ["llms.txt", "llms-full.txt"]) {
      const r = reglas.find((x) => x.source === `/.well-known/${fichero}`);
      expect(r, fichero).toBeDefined();
      expect(r!.destination).toBe(`/${fichero}`);
      expect(r!.statusCode).toBe(308);
    }
  });

  it("el destino es la ruta de verdad: un route handler de la raíz, sin otra redirección de next.config en cadena", async () => {
    const reglas = await (config as { redirects: () => Promise<Redireccion[]> }).redirects();
    const destinos = reglas.filter((x) => x.source.startsWith("/.well-known/")).map((x) => x.destination);
    expect(destinos).toEqual(["/llms.txt", "/llms-full.txt"]);
    // Ninguna redirección en cadena: el destino no es a su vez origen de otra.
    for (const d of destinos) expect(reglas.some((x) => x.source === d), d).toBe(false);
  });
});
