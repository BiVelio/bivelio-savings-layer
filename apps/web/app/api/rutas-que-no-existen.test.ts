import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";

/**
 * app-H9 (auditoría del 15-12-2026) · UNA RUTA DE LA API QUE NO EXISTE RESPONDE
 * 404 EN JSON, NO LA PÁGINA HTML DE LA APP.
 *
 * Hasta este cambio, `savings.bivelio.com/api/no-existe`,
 * `/api/license/no-existe`, `/licenses/no-existe` y
 * `app.untwice.com/api/no-existe` respondían 404 con la página HTML de la app
 * (unos 12 KB, `text/html`; GET, 15-12-2026). Ahora lo atrapan
 * `app/api/[...rest]/route.ts` y `app/licenses/[...rest]/route.ts`.
 *
 * Nada de esto llama a Supabase ni avisa: los dobles revientan si alguien lo hace.
 */
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => {
    throw new Error("un 404 no consulta Supabase");
  },
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => {
    throw new Error("un 404 no consulta Supabase");
  },
}));

import { noExiste as noExisteDeStartups } from "@/lib/startups/rutas";

import * as deLicencias from "../licenses/[...rest]/route";
import * as deLaApi from "./[...rest]/route";
import { GET as getDelVale } from "./startups/vale/route";

const WEB = fileURLToPath(new URL("../../", import.meta.url));
const METODOS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"] as const;
type Manejador = (req: Request) => Response | Promise<Response>;

/** Lo que se compara de una respuesta: código, las cabeceras que importan y el cuerpo. */
async function forma(res: Response) {
  return {
    status: res.status,
    tipo: res.headers.get("content-type"),
    cache: res.headers.get("cache-control"),
    allow: res.headers.get("allow"),
    location: res.headers.get("location"),
    cuerpo: await res.text(),
  };
}

describe("app-H9 · lo que no existe en /api/ y en /licenses/ es un 404 en JSON", () => {
  it("todo método, OPTIONS y HEAD incluidos, responde 404 con `{\"error\":\"Not found.\"}`, JSON, sin caché y sin redirigir", async () => {
    for (const [prefijo, modulo] of [
      ["/api", deLaApi],
      ["/licenses", deLicencias],
    ] as const) {
      for (const metodo of METODOS) {
        const manejador = (modulo as Record<string, unknown>)[metodo] as Manejador | undefined;
        expect(typeof manejador, `${prefijo} exporta ${metodo} (si no, Next.js respondería 405, o 204 a OPTIONS)`).toBe("function");
        const res = await manejador!(new Request(`https://savings.bivelio.com${prefijo}/no-existe/x?y=1`, { method: metodo }));
        expect(await forma(res), `${metodo} ${prefijo}/no-existe/x`).toEqual({
          status: 404,
          tipo: "application/json",
          cache: "no-store",
          allow: null,
          location: null,
          cuerpo: JSON.stringify({ error: "Not found." }),
        });
      }
    }
  });

  it("es EXACTAMENTE el 404 que ya dan las rutas de UnTwice for Startups a quien no es el emisor: así siguen sin delatar que existen", async () => {
    const esperado = await forma(noExisteDeStartups());
    expect(await forma(await (deLaApi.GET as Manejador)(new Request("https://savings.bivelio.com/api/startups/no-existe")))).toEqual(esperado);
    expect(await forma(await getDelVale())).toEqual(esperado);
  });

  it("los dos catch-all son la ÚNICA carpeta dinámica de la raíz de /api/ y de /licenses/ (Next.js da prioridad a toda ruta concreta, así que ninguna que exista pasa por ellos), y no deciden nada por host", () => {
    for (const raiz of ["app/api", "app/licenses"]) {
      const dinamicas = readdirSync(`${WEB}${raiz}`, { withFileTypes: true })
        .filter((e) => e.isDirectory() && e.name.startsWith("["))
        .map((e) => e.name);
      expect(dinamicas, raiz).toEqual(["[...rest]"]);
      const fuente = readFileSync(`${WEB}${raiz}/[...rest]/route.ts`, "utf8");
      expect(fuente, raiz).toContain('from "@/lib/api/respuestas"');
      expect(fuente, raiz).not.toMatch(/hosts\/reglas|redirect|NextResponse\.redirect/);
    }
  });
});
