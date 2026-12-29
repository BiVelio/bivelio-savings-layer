import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * GET /api/health/base — con qué base se construyó este despliegue y si está en
 * pausa. Es lo que se mira antes de promocionar una versión, así que no puede
 * decir «vieja» por defecto cuando no lo sabe, ni enseñar nada de la conexión.
 */
const VARIABLES = {
  NEXT_PUBLIC_SUPABASE_URL: "https://vieja.example.com",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "publica-vieja",
  SUPABASE_SERVICE_ROLE_KEY: "servicio-vieja",
  NEXT_PUBLIC_UNTWICE_SUPABASE_URL: "https://nueva.example.com",
  NEXT_PUBLIC_UNTWICE_SUPABASE_PUBLISHABLE_KEY: "publica-nueva",
  UNTWICE_SUPABASE_SECRET_KEY: "servicio-nueva",
};

beforeEach(() => {
  vi.stubEnv("BVSALA_SUPABASE_SECRET_KEY", undefined);
  for (const [k, v] of Object.entries(VARIABLES)) vi.stubEnv(k, v);
  vi.stubGlobal("fetch", () => {
    throw new Error("la sonda no abre la base");
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function sonda(env: Record<string, string | undefined>) {
  vi.resetModules();
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
  const { GET } = await import("./health/base/route");
  const r = await GET();
  expect(r.headers.get("cache-control")).toBe("no-store");
  const texto = await r.text();
  expect(texto).not.toMatch(/example\.com|publica|servicio/);
  return { status: r.status, cuerpo: JSON.parse(texto) as unknown };
}

describe("GET /api/health/base", () => {
  it("las cuatro versiones del cambio: vieja, vieja en pausa, nueva en pausa y nueva", async () => {
    for (const [base, pausa] of [["vieja", false], ["vieja", true], ["nueva", true], ["nueva", false]] as const) {
      expect(await sonda({ BVSALA_BASE: base === "nueva" ? "nueva" : "", BVSALA_SOLO_LECTURA: pausa ? "1" : "" })).toEqual({ status: 200, cuerpo: { ok: true, base, pausa } });
    }
  });

  it("⛔ si falta algo de la elegida, 503 aunque la otra esté completa; y con un valor raro no dice ninguna", async () => {
    for (const falta of ["NEXT_PUBLIC_UNTWICE_SUPABASE_URL", "NEXT_PUBLIC_UNTWICE_SUPABASE_PUBLISHABLE_KEY", "UNTWICE_SUPABASE_SECRET_KEY"] as const) {
      expect(await sonda({ BVSALA_BASE: "nueva", [falta]: undefined }), falta).toEqual({ status: 503, cuerpo: { ok: false, base: "nueva", pausa: false } });
      vi.stubEnv(falta, VARIABLES[falta]);
    }
    expect(await sonda({ BVSALA_BASE: "new" })).toEqual({ status: 503, cuerpo: { ok: false, base: null, pausa: false } });
  });
});
