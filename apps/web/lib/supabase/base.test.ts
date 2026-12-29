import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { VARIABLES_DE_LA_BASE, baseElegida, claveDeServicioDe, conexionDe, fallosDeProduccion } from "./base.mjs";

/**
 * QUÉ BASE USA CADA DESPLIEGUE (lib/supabase/base.mjs). Lo que no puede pasar:
 *  · que se junte la dirección de una base con una clave de la otra;
 *  · que, sin variables, se use una base que nadie ha elegido;
 *  · que Producción se construya a medias, o que GitHub y las vistas previas,
 *    que no tienen las variables, dejen de poder construir.
 */

const VIEJA = {
  NEXT_PUBLIC_SUPABASE_URL: "https://vieja.example.com",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "publica-vieja",
  SUPABASE_SERVICE_ROLE_KEY: "servicio-vieja",
};
const NUEVA = {
  NEXT_PUBLIC_UNTWICE_SUPABASE_URL: "https://nueva.example.com",
  NEXT_PUBLIC_UNTWICE_SUPABASE_PUBLISHABLE_KEY: "publica-nueva",
  UNTWICE_SUPABASE_SECRET_KEY: "servicio-nueva",
};
const TODAS = [
  "BVSALA_BASE",
  "BVSALA_SOLO_LECTURA",
  "VERCEL_ENV",
  ...Object.values(VARIABLES_DE_LA_BASE).flatMap((v) => [v.url, v.publica, ...v.servicio]),
];

beforeEach(() => {
  vi.resetModules();
  for (const v of TODAS) vi.stubEnv(v, undefined);
});
afterEach(() => vi.unstubAllEnvs());

const poner = (env: Record<string, string>) => Object.entries(env).forEach(([k, v]) => vi.stubEnv(k, v));

describe("el interruptor", () => {
  it("vacía o «vieja», la de siempre; «nueva», la nueva; lo demás, ninguna", () => {
    for (const v of [undefined, "", "  ", "vieja", " Vieja "]) expect(baseElegida(v), String(v)).toBe("vieja");
    for (const v of ["nueva", "NUEVA "]) expect(baseElegida(v)).toBe("nueva");
    for (const v of ["1", "new", "nuevo", "https://nueva.example.com"]) expect(baseElegida(v), v).toBeNull();
  });

  it("⛔ con los dos juegos puestos, dirección y claves salen SIEMPRE del mismo", () => {
    const env = { ...VIEJA, ...NUEVA, BVSALA_SUPABASE_SECRET_KEY: "propia-vieja" };
    expect(conexionDe(env)).toEqual({ base: "vieja", url: "https://vieja.example.com", clavePublica: "publica-vieja" });
    expect(claveDeServicioDe("vieja", env)).toBe("propia-vieja");
    const nueva = { ...env, BVSALA_BASE: "nueva" };
    expect(conexionDe(nueva)).toEqual({ base: "nueva", url: "https://nueva.example.com", clavePublica: "publica-nueva" });
    expect(claveDeServicioDe("nueva", nueva)).toBe("servicio-nueva");
  });

  it("⛔ lo que falta en la elegida se queda sin poner: nunca se coge de la otra", () => {
    expect(conexionDe({ ...VIEJA, BVSALA_BASE: "nueva" })).toEqual({ base: "nueva", url: "", clavePublica: "" });
    expect(claveDeServicioDe("nueva", { ...VIEJA, BVSALA_SUPABASE_SECRET_KEY: "x" })).toBeUndefined();
    expect(conexionDe(NUEVA)).toEqual({ base: "vieja", url: "", clavePublica: "" });
    expect(claveDeServicioDe("vieja", NUEVA)).toBeUndefined();
    expect(conexionDe({ ...VIEJA, ...NUEVA, BVSALA_BASE: "otra" })).toEqual({ base: null, url: "", clavePublica: "" });
    expect(claveDeServicioDe(null, { ...VIEJA, ...NUEVA })).toBeUndefined();
  });
});

describe("env.ts y admin.ts", () => {
  it("sin variables el acceso queda desactivado y el cliente de servicio no se crea, aunque haya clave (era una vista previa con la base real)", async () => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "servicio-vieja");
    const { SUPABASE_URL, authConfigured } = await import("./env");
    expect(SUPABASE_URL).toBe("");
    expect(authConfigured).toBe(false);
    const { createAdminClient } = await import("./admin");
    expect(() => createAdminClient()).toThrow("NEXT_PUBLIC_SUPABASE_URL is not set");
  });

  it("los clientes llaman a la base elegida con la clave de esa base", async () => {
    const vistas: { host: string; clave: string | null }[] = [];
    vi.stubGlobal("fetch", async (url: string | URL | Request, init?: RequestInit) => {
      vistas.push({ host: new URL(String(url)).host, clave: new Headers(init?.headers).get("apikey") });
      return new Response("[]", { status: 200, headers: { "content-type": "application/json" } });
    });
    poner({ ...VIEJA, ...NUEVA });
    try {
      for (const base of ["", "nueva"]) {
        vi.resetModules();
        vi.stubEnv("BVSALA_BASE", base);
        const { createAdminClient } = await import("./admin");
        await createAdminClient().from("licenses").select("id");
      }
    } finally {
      vi.unstubAllGlobals();
    }
    expect(vistas).toEqual([
      { host: "vieja.example.com", clave: "servicio-vieja" },
      { host: "nueva.example.com", clave: "servicio-nueva" },
    ]);
  });
});

describe("la construcción (next.config.mjs)", () => {
  type Config = { env: Record<string, string>; headers: () => Promise<{ headers: { key: string; value: string }[] }[]> };
  const construir = async () => (await import("../../next.config.mjs")).default as unknown as Config;
  const connectSrc = async (c: Config) =>
    (await c.headers())[0]!.headers
      .find((h) => h.key === "Content-Security-Policy")!
      .value.split("; ")
      .find((d) => d.startsWith("connect-src"))!;

  it("GitHub (sin VERCEL_ENV) y las vistas previas construyen sin variables, y la CSP no deja llamar a ningún Supabase", async () => {
    for (const entorno of [undefined, "preview", "development"]) {
      vi.resetModules();
      vi.stubEnv("VERCEL_ENV", entorno);
      const csp = await connectSrc(await construir());
      expect(csp, String(entorno)).not.toMatch(/supabase|auth\.bivelio/);
      expect(csp).toMatch(/^connect-src 'self' https:/);
    }
  });

  it("⛔ Producción sin variables: falla, y dice cuáles faltan", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    await expect(construir()).rejects.toThrow(/NEXT_PUBLIC_SUPABASE_URL.*NEXT_PUBLIC_SUPABASE_ANON_KEY.*SUPABASE_SERVICE_ROLE_KEY/);
  });

  it("Producción con las de siempre: construye igual que hoy, contra la base vieja y sin pausa", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    poner(VIEJA);
    const c = await construir();
    expect(await connectSrc(c)).toMatch(/^connect-src 'self' https:\/\/vieja\.example\.com https:/);
    expect(c.env).toMatchObject({ BVSALA_BASE: "", BVSALA_SOLO_LECTURA: "" });
  });

  it("Producción con la nueva: la CSP deja pasar SOLO la nueva", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    poner({ ...VIEJA, ...NUEVA, BVSALA_BASE: "nueva" });
    const csp = await connectSrc(await construir());
    expect(csp).toContain("https://nueva.example.com");
    expect(csp).not.toContain("vieja.example.com");
  });

  it("⛔ «nueva» con las variables de la vieja y sin las suyas: Producción falla", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    poner({ ...VIEJA, BVSALA_BASE: "nueva" });
    await expect(construir()).rejects.toThrow(/NEXT_PUBLIC_UNTWICE_SUPABASE_URL/);
  });

  it("⛔ un valor que no se entiende, una dirección repetida o una clave secreta en la pública: Producción falla", () => {
    expect(fallosDeProduccion({ ...VIEJA, ...NUEVA })).toEqual([]);
    expect(fallosDeProduccion({ ...VIEJA, ...NUEVA, BVSALA_BASE: "nueva", BVSALA_SOLO_LECTURA: "1" })).toEqual([]);
    expect(fallosDeProduccion({ ...VIEJA, BVSALA_BASE: "new" })).toHaveLength(1);
    expect(fallosDeProduccion({ ...VIEJA, BVSALA_SOLO_LECTURA: "true" })).toHaveLength(1);
    expect(fallosDeProduccion({ ...VIEJA, NEXT_PUBLIC_SUPABASE_URL: "http://vieja.example.com" })).toHaveLength(1);
    expect(fallosDeProduccion({ ...VIEJA, ...NUEVA, BVSALA_BASE: "nueva", NEXT_PUBLIC_UNTWICE_SUPABASE_URL: `${VIEJA.NEXT_PUBLIC_SUPABASE_URL}/` })).toHaveLength(1);
    expect(fallosDeProduccion({ ...VIEJA, NEXT_PUBLIC_SUPABASE_ANON_KEY: "sb_secret_pegada_aqui" })).toHaveLength(1);
  });

  /** Una clave antigua de Supabase inventada: un JWT con su `role`, sin firma que valga. */
  const jwt = (role: string) => [{ alg: "HS256", typ: "JWT" }, { iss: "supabase", role, nota: "¿ñ?~~" }].map((p) => Buffer.from(JSON.stringify(p)).toString("base64url")).join(".") + ".firma-de-pega";
  const LAS_DOS = { ...VIEJA, ...NUEVA };

  it("⛔ una clave de servicio antigua (JWT) en la variable pública: Producción falla, en las dos bases", async () => {
    expect(fallosDeProduccion({ ...VIEJA, NEXT_PUBLIC_SUPABASE_ANON_KEY: jwt("service_role") })).toEqual(["NEXT_PUBLIC_SUPABASE_ANON_KEY lleva una clave SECRETA"]);
    const nueva = { ...LAS_DOS, BVSALA_BASE: "nueva", NEXT_PUBLIC_UNTWICE_SUPABASE_PUBLISHABLE_KEY: jwt("service_role") };
    expect(fallosDeProduccion(nueva)).toEqual(["NEXT_PUBLIC_UNTWICE_SUPABASE_PUBLISHABLE_KEY lleva una clave SECRETA"]);
    vi.stubEnv("VERCEL_ENV", "production");
    poner(nueva);
    const error = await construir().then(() => null, (e: Error) => e);
    expect(error?.message).toMatch(/lleva una clave SECRETA/);
    expect(error?.message).not.toContain(jwt("service_role"));
  });

  it("⛔ una clave pública en la casilla de la secreta: Producción falla y dice en cuál", () => {
    for (const clave of ["sb_publishable_de_pega", jwt("anon")]) {
      expect(fallosDeProduccion({ ...LAS_DOS, BVSALA_BASE: "nueva", UNTWICE_SUPABASE_SECRET_KEY: clave })).toEqual(["UNTWICE_SUPABASE_SECRET_KEY lleva una clave PÚBLICA"]);
      expect(fallosDeProduccion({ ...VIEJA, SUPABASE_SERVICE_ROLE_KEY: clave })).toEqual(["SUPABASE_SERVICE_ROLE_KEY lleva una clave PÚBLICA"]);
      expect(fallosDeProduccion({ ...VIEJA, BVSALA_SUPABASE_SECRET_KEY: clave })).toEqual(["BVSALA_SUPABASE_SECRET_KEY lleva una clave PÚBLICA"]);
    }
  });

  it("⛔ «nueva» con una clave de la vieja: Producción falla; y con la vieja elegida, da igual lo que haya en las nuevas", () => {
    const conPropia = { ...LAS_DOS, BVSALA_SUPABASE_SECRET_KEY: "propia-vieja" };
    for (const [nombre, clave] of [
      ["NEXT_PUBLIC_UNTWICE_SUPABASE_PUBLISHABLE_KEY", "publica-vieja"],
      ["UNTWICE_SUPABASE_SECRET_KEY", "servicio-vieja"],
      ["UNTWICE_SUPABASE_SECRET_KEY", " propia-vieja "],
    ] as const) {
      const env = { ...conPropia, [nombre]: clave };
      expect(fallosDeProduccion({ ...env, BVSALA_BASE: "nueva" }), clave).toEqual([`${nombre} lleva una clave de la base vieja`]);
      expect(fallosDeProduccion(env), clave).toEqual([]);
    }
  });

  it("cada clave en su sitio pasa: las antiguas (JWT), las de ahora y las que no se reconocen", () => {
    expect(fallosDeProduccion({ ...VIEJA, NEXT_PUBLIC_SUPABASE_ANON_KEY: jwt("anon"), SUPABASE_SERVICE_ROLE_KEY: jwt("service_role") })).toEqual([]);
    expect(fallosDeProduccion({ ...LAS_DOS, BVSALA_BASE: "nueva", NEXT_PUBLIC_UNTWICE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_de_pega", UNTWICE_SUPABASE_SECRET_KEY: "sb_secret_de_pega" })).toEqual([]);
    expect(fallosDeProduccion({ ...VIEJA, NEXT_PUBLIC_SUPABASE_ANON_KEY: "a.b.c", SUPABASE_SERVICE_ROLE_KEY: "a.%%.c" })).toEqual([]);
  });

  it("⛔ ningún mensaje lleva el valor de una variable: puede ser una clave pegada donde no toca", async () => {
    const pegada = "sb_secret_pegada_aqui";
    const fallos = fallosDeProduccion({ BVSALA_BASE: "nueva", BVSALA_SOLO_LECTURA: pegada, NEXT_PUBLIC_UNTWICE_SUPABASE_URL: pegada, NEXT_PUBLIC_UNTWICE_SUPABASE_PUBLISHABLE_KEY: pegada });
    expect(fallos.length).toBeGreaterThan(3);
    expect(fallos.join()).not.toContain(pegada);
    expect(fallosDeProduccion({ BVSALA_BASE: pegada }).join()).not.toContain(pegada);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", pegada);
    const error = await construir().then(() => null, (e: Error) => e);
    expect(error?.message).toMatch(/no es una URL válida/);
    expect(error?.message).not.toContain(pegada);
  });
});

describe("sin dirección de reserva en el código", () => {
  const RAIZ = fileURLToPath(new URL("../../../../", import.meta.url));
  const ficheros = (dir: string): string[] =>
    readdirSync(join(RAIZ, dir), { withFileTypes: true }).flatMap((e) => {
      const f = `${dir}/${e.name}`;
      if (e.name === "node_modules" || e.name.startsWith(".")) return [];
      return e.isDirectory() ? ficheros(f) : [f];
    });

  it("⛔ ni la app ni los guiones de producción llevan escrito un proyecto de Supabase", () => {
    const con = [...ficheros("apps/web/app"), ...ficheros("apps/web/lib"), "apps/web/next.config.mjs", "apps/web/middleware.ts", ...ficheros("scripts/produccion")]
      .filter((f) => /\.(ts|tsx|mjs|sh)$/.test(f) && !f.includes(".test."))
      .filter((f) => /[a-z]{20}\.supabase\.co|rsxebs|\bREF=["']?[a-z]{20}\b/.test(readFileSync(join(RAIZ, f), "utf8")));
    expect(con.map((f) => relative(".", f))).toEqual([]);
  });

  it("los guiones de producción se niegan a correr sin REF", () => {
    for (const f of ficheros("scripts/produccion")) {
      expect(readFileSync(join(RAIZ, f), "utf8"), f).toContain('"${REF:?');
    }
  });
});
