import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";

/**
 * app-H8 (auditoría del 15-12-2026) · LAS RUTAS DE LA API FIJA QUE SOLO
 * ACEPTAN POST RESPONDEN A LO DEMÁS CON 405, `Allow` Y UN CUERPO JSON.
 *
 * Hasta este cambio, un GET a /api/metering/usage, /api/metering/verification,
 * /api/license/measure o /api/license/trial respondía el 405 de Next.js: sin
 * cuerpo, sin `Content-Type` y sin `Allow` (GET, 15-12-2026). El código sigue
 * siendo 405 (el vigilante lo espera en /api/metering/verification) y nada
 * redirige. OPTIONS sigue diciendo lo de antes: 204 con `Allow: OPTIONS, POST`.
 *
 * Nada de esto llama a Supabase ni avisa: los dobles revientan si alguien lo hace.
 */
const prohibido = () => {
  throw new Error("una respuesta 405 no consulta nada");
};
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => prohibido() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => prohibido() }));
vi.mock("@/lib/observabilidad/alerta", () => ({ alertar: async () => prohibido() }));

import { soloAcepta } from "@/lib/api/respuestas";

import * as medir from "./license/measure/route";
import * as prueba from "./license/trial/route";
import * as uso from "./metering/usage/route";
import * as verificacion from "./metering/verification/route";

const WEB = fileURLToPath(new URL("../../", import.meta.url));
type Manejador = (req: Request) => Response | Promise<Response>;

/** Las de la API fija que solo aceptan POST, con su módulo. */
const SOLO_POST: [string, Record<string, unknown>][] = [
  ["/api/metering/usage", uso],
  ["/api/metering/verification", verificacion],
  ["/api/license/measure", medir],
  ["/api/license/trial", prueba],
];

/**
 * Las otras dos del hallazgo, PENDIENTES DEL OK DEL CEO: son el webhook de
 * Stripe y el envío de los correos de acceso (Savings, Privacy, Shield y
 * GPOS), y cualquier cambio en Stripe o en los correos necesita su OK expreso
 * (CLAUDE.md de UnTwice, regla 5). Hasta entonces dan el 405 vacío de Next.js,
 * y esta prueba impide añadírselo sin pasar por aquí. Con el OK: las mismas
 * dos líneas que en las de arriba, y la ruta a `SOLO_POST`.
 */
const PENDIENTES_DEL_OK_DEL_CEO = ["/api/stripe/webhook", "/api/auth/correo"];

describe("app-H8 · 405 con `Allow` y un cuerpo JSON en las rutas de la API fija que solo aceptan POST", () => {
  it("GET, PUT, PATCH y DELETE: 405 (el mismo código de antes), `Allow: OPTIONS, POST`, JSON que dice qué usar, sin caché y sin redirigir; HEAD lo saca Next.js del GET", async () => {
    for (const [ruta, modulo] of SOLO_POST) {
      expect(typeof modulo.POST, `${ruta}: POST sigue ahí`).toBe("function");
      // HEAD no se exporta: Next.js responde a HEAD con el GET, sin cuerpo.
      expect(modulo.HEAD, ruta).toBeUndefined();
      for (const metodo of ["GET", "PUT", "PATCH", "DELETE"]) {
        const manejador = modulo[metodo] as Manejador | undefined;
        expect(typeof manejador, `${ruta} exporta ${metodo}`).toBe("function");
        const res = await manejador!(new Request(`https://savings.bivelio.com${ruta}`, { method: metodo }));
        expect(res.status, `${metodo} ${ruta}`).toBe(405);
        expect(res.headers.get("allow"), `${metodo} ${ruta}`).toBe("OPTIONS, POST");
        expect(res.headers.get("content-type"), `${metodo} ${ruta}`).toBe("application/json");
        expect(res.headers.get("cache-control"), `${metodo} ${ruta}`).toBe("no-store");
        expect(res.headers.get("location"), `${metodo} ${ruta}`).toBeNull();
        expect(await res.json(), `${metodo} ${ruta}`).toEqual({ error: "Method not allowed. Use POST." });
      }
    }
  });

  it("OPTIONS sigue diciendo lo de antes (el 204 que Next.js daba solo): `Allow: OPTIONS, POST`, sin anunciar los métodos que dan 405", async () => {
    for (const [ruta, modulo] of SOLO_POST) {
      const res = await (modulo.OPTIONS as Manejador)(new Request(`https://savings.bivelio.com${ruta}`, { method: "OPTIONS" }));
      expect(res.status, ruta).toBe(204);
      expect(res.headers.get("allow"), ruta).toBe("OPTIONS, POST");
      expect(await res.text(), ruta).toBe("");
    }
  });

  it("`soloAcepta` arma `Allow` con OPTIONS y los métodos, en orden alfabético, y el cuerpo con los métodos que se aceptan", async () => {
    const { noPermitido, opciones } = soloAcepta("POST", "DELETE");
    const res = await noPermitido();
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("DELETE, OPTIONS, POST");
    expect(await res.json()).toEqual({ error: "Method not allowed. Use POST or DELETE." });
    expect((await opciones()).headers.get("allow")).toBe("DELETE, OPTIONS, POST");
  });

  it("⛔ el webhook de Stripe y el envío de los correos siguen como estaban hasta que el CEO dé su OK (regla 5: cambios en Stripe o en los correos)", () => {
    for (const ruta of PENDIENTES_DEL_OK_DEL_CEO) {
      const fuente = readFileSync(`${WEB}app${ruta}/route.ts`, "utf8");
      expect(fuente, ruta).toMatch(/export async function POST\(/);
      expect(fuente, ruta).not.toMatch(/\bas GET\b|function GET\(|soloAcepta/);
    }
  });
});
