import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * APP-03 (auditoría del 15-12-2026) · TODA RUTA CON SESIÓN QUE CAMBIA ALGO
 * RECHAZA LO QUE LLEGA DE OTRA WEB (lib/api/origen.ts).
 *
 * Se recorren las rutas que hay en `app/`, no una lista escrita a mano: una
 * ruta nueva que acepte POST, PUT, PATCH o DELETE falla aquí hasta que lleve la
 * comprobación o hasta que alguien la apunte en `SIN_SESION` y diga cómo se
 * autentica. Se prueba llamándola: a una petición de otro subdominio responde
 * sin haber leído siquiera la sesión.
 *
 * Los GET quedan fuera: no cambian nada, salvo los tres a los que se llega desde
 * fuera por diseño (los enlaces de los correos en /auth/callback, el refresco de
 * /auth/refresh y la descarga del skill, que se apunta y se enlaza desde
 * untwice.com).
 */

const visto = vi.hoisted(() => ({ sesion: 0 }));
vi.mock("@/lib/supabase/server", () => {
  const createClient = async () => {
    visto.sesion += 1;
    return { auth: { getUser: async () => ({ data: { user: null } }), signOut: async () => ({ error: null }) } };
  };
  return { createClient, createReadOnlyClient: createClient };
});
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => {
    throw new Error("sin sesión no se abre la base");
  },
}));
// Con la facturación configurada, para que el checkout y el portal lleguen a la sesión.
vi.mock("@/lib/stripe/env", async (real) => ({ ...(await real<Record<string, unknown>>()), billingFullyConfigured: true }));

const WEB = fileURLToPath(new URL("../../", import.meta.url));
const METODOS = ["POST", "PUT", "PATCH", "DELETE"] as const;
type Manejador = (req: Request) => Promise<Response>;

/**
 * LAS QUE NO SE AUTENTICAN CON LA COOKIE, y con qué lo hacen. No llevan la
 * comprobación: a varias las llama otro servidor o un programa. Si una empieza
 * a leer la sesión, la prueba de abajo obliga a sacarla de aquí.
 */
const SIN_SESION: Record<string, string> = {
  "app/api/[...rest]/route.ts": "el 404 de la API",
  "app/licenses/[...rest]/route.ts": "el 404 de las licencias",
  "app/api/auth/correo/route.ts": "la firma del gancho de Supabase",
  "app/api/billing/reconcile/route.ts": "un secreto en la cabecera",
  "app/api/contacto/route.ts": "formulario público, sin cuenta",
  "app/api/license/revoke/route.ts": "un secreto en la cabecera",
  "app/api/mcp/route.ts": "conector MCP público, sin cuenta ni cookie (valida `Origin` él mismo: lib/mcp/protocolo.ts)",
  "app/api/metering/usage/route.ts": "la clave bvk_",
  "app/api/metering/verification/route.ts": "la clave bvk_",
  "app/api/org/invitations/preview/route.ts": "el token de la invitación",
  "app/api/org/invitations/registrar/route.ts": "el token de la invitación",
  "app/api/startups/solicitar/route.ts": "el token del enlace de solicitud",
  "app/api/stripe/webhook/route.ts": "la firma de Stripe",
};

function ficheros(dir: string): string[] {
  return readdirSync(join(WEB, dir), { withFileTypes: true }).flatMap((e) => {
    const ruta = `${dir}/${e.name}`;
    if (e.name === "node_modules" || e.name.startsWith(".")) return [];
    return e.isDirectory() ? ficheros(ruta) : [ruta];
  });
}
const leer = (f: string) => readFileSync(join(WEB, f), "utf8");
const rutas = ficheros("app").filter((f) => /\/route\.(ts|tsx|js|jsx|mjs)$/.test(f));

/** Los métodos que cambian algo y que la ruta exporta de verdad (también los reexportados). */
async function manejadores(fichero: string): Promise<[string, Manejador][]> {
  // Solo se carga la que nombra alguno: las demás no pueden exportarlo.
  if (!/\b(?:POST|PUT|PATCH|DELETE)\b/.test(leer(fichero))) return [];
  const modulo = (await import(/* @vite-ignore */ join(WEB, fichero))) as Record<string, unknown>;
  return METODOS.filter((m) => typeof modulo[m] === "function").map((m) => [m, modulo[m] as Manejador]);
}

/** Todo lo demás: `[fichero, método, manejador]`. */
const conSesion = async (): Promise<[string, string, Manejador][]> => {
  const todas = await Promise.all(
    rutas.filter((f) => !(f in SIN_SESION)).map(async (f) => (await manejadores(f)).map(([m, h]) => [f, m, h] as [string, string, Manejador])),
  );
  return todas.flat();
};

const pedir = (metodo: string, cabeceras: Record<string, string>) =>
  new Request("https://app.untwice.com/api/x", { method: metodo, body: "{}", headers: { "content-type": "application/json", ...cabeceras } });

/** La misma web: los tres juegos de cabeceras que puede mandar un navegador. */
const PROPIAS: Record<string, string>[] = [
  { origin: "https://app.untwice.com", "sec-fetch-site": "same-origin" },
  { origin: "https://app.untwice.com" },
  { "sec-fetch-site": "same-origin" },
];
const AJENAS: Record<string, string>[] = [
  { origin: "https://viejo.untwice.com", "sec-fetch-site": "same-site" },
  { origin: "https://viejo.untwice.com" },
  { "sec-fetch-site": "cross-site" },
];

beforeEach(() => {
  visto.sesion = 0;
  // Con el programa y la consola encendidos: apagados dan 404 a todo y la prueba no diría nada.
  vi.stubEnv("BVSALA_STARTUPS", "1");
  vi.stubEnv("BVSALA_STARTUPS_CONSOLA", "1");
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("APP-03 · las rutas con sesión que cambian algo, solo desde la propia web", () => {
  it("se han encontrado las que hay hoy (si el recorrido se rompe, la prueba no pasa en vacío)", async () => {
    const aceptan: string[] = [];
    for (const [f, m, h] of await conSesion()) {
      // Lo que se exporta solo para decir «ese método no» (405, o 404 en lo oculto) no lee la sesión.
      visto.sesion = 0;
      await h(pedir(m, PROPIAS[0]!));
      if (visto.sesion > 0) aceptan.push(`${m} ${f}`);
    }
    expect(aceptan).toEqual(
      expect.arrayContaining([
        "DELETE app/api/org/invitations/route.ts",
        "DELETE app/api/org/members/route.ts",
        "DELETE app/api/service-accounts/route.ts",
        "PATCH app/api/org/members/route.ts",
        "PATCH app/api/org/route.ts",
        "POST app/api/license/measure/route.ts",
        "POST app/api/license/trial/route.ts",
        "POST app/api/org/invitations/accept/route.ts",
        "POST app/api/org/invitations/route.ts",
        "POST app/api/org/transfer/route.ts",
        "POST app/api/service-accounts/route.ts",
        "POST app/api/startups/consola/comunidades/route.ts",
        "POST app/api/startups/consola/invitaciones/route.ts",
        "POST app/api/startups/consola/solicitudes/route.ts",
        "POST app/api/startups/vale/route.ts",
        "POST app/api/stripe/checkout/route.ts",
        "POST app/api/stripe/portal/route.ts",
        "POST app/auth/signout/route.ts",
      ]),
    );
  });

  it("⛔ desde otra web: se rechaza sin leer la sesión ni abrir la base", async () => {
    for (const [f, m, h] of await conSesion()) {
      for (const cabeceras of AJENAS) {
        const r = await h(pedir(m, cabeceras));
        const donde = `${m} ${f} ${JSON.stringify(cabeceras)}`;
        // 403, o 405 en un método que la ruta no acepta. El 404 solo vale en lo de startups,
        // que no dice que existe: en otra ruta sería un interruptor apagado tapando el hueco.
        expect(f.startsWith("app/api/startups/") ? [403, 404, 405] : [403, 405], `${donde}: falta rechazoSiEsDeOtraWeb(req), o la ruta no usa la cookie y va en SIN_SESION`).toContain(r.status);
        if (r.status === 404) expect(await r.json(), donde).toEqual({ error: "Not found." });
        expect(visto.sesion, `${donde}: ha leído la sesión`).toBe(0);
      }
    }
  });

  it("desde la propia web, con cualquiera de las cabeceras que manda un navegador: se atiende", async () => {
    for (const [f, m, h] of await conSesion()) {
      const atendidas: boolean[] = [];
      for (const cabeceras of PROPIAS) {
        visto.sesion = 0;
        const r = await h(pedir(m, cabeceras));
        const cuerpo = r.headers.get("content-type")?.includes("json") ? ((await r.json()) as { code?: string }) : {};
        expect(cuerpo.code, `${m} ${f} ${JSON.stringify(cabeceras)}`).not.toBe("otra_web");
        atendidas.push(visto.sesion > 0);
      }
      expect(new Set(atendidas).size, `${m} ${f}: no trata igual a todos los navegadores`).toBe(1);
    }
  });

  it("las de SIN_SESION existen y no usan la cookie (si una empieza a usarla, tiene que salir de la lista)", async () => {
    for (const f of Object.keys(SIN_SESION)) {
      expect(rutas, f).toContain(f);
      expect((await manejadores(f)).length, `${f} ya no cambia nada: sobra en la lista`).toBeGreaterThan(0);
      expect(leer(f), f).not.toMatch(/supabase\/server|emisorDeLaPeticion/);
    }
  });

  it("no hay Server Actions: si se añade la primera, hay que decidir aquí cómo se comprueba", () => {
    const conAcciones = ["app", "lib", "i18n"]
      .flatMap(ficheros)
      .filter((f) => /\.(ts|tsx|js|jsx|mjs)$/.test(f) && !f.includes(".test."))
      .filter((f) => /^\s*["']use server["']/m.test(leer(f)));
    expect(conAcciones).toEqual([]);
  });
});
