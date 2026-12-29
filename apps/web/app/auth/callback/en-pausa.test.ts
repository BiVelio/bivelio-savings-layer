import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * UN ENLACE DE CORREO ABIERTO CON LAS ESCRITURAS EN PAUSA NO SE GASTA
 * (`BVSALA_SOLO_LECTURA=1`). Vale una sola vez: canjearlo confirmaría la cuenta
 * en la base que se está dejando. Va al login, que lo explica.
 */
const canjes = vi.hoisted(() => ({ n: 0 }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      verifyOtp: async () => (canjes.n++, { error: null }),
      exchangeCodeForSession: async () => (canjes.n++, { error: null }),
    },
  }),
}));

async function abrir(consulta: string) {
  const { GET } = await import("./route");
  const r = await GET(new Request(`https://app.untwice.com/auth/callback?${consulta}`));
  const u = new URL(r.headers.get("location")!);
  return { status: r.status, ruta: u.pathname, consulta: Object.fromEntries(u.searchParams) };
}

beforeEach(() => {
  canjes.n = 0;
  vi.stubEnv("BVSALA_SOLO_LECTURA", "1");
});
afterEach(() => vi.unstubAllEnvs());

describe("/auth/callback en pausa", () => {
  it("⛔ ningún tipo de enlace se canjea", async () => {
    for (const type of ["signup", "invite", "magiclink", "recovery", "email_change", "email"]) {
      const r = await abrir(`token_hash=th_1&type=${type}&next=%2Fde%2Fdashboard%2Faccount`);
      expect(r, type).toEqual({ status: 307, ruta: "/de/login", consulta: { error: "en_pausa", next: "/de/dashboard/account" } });
    }
    expect((await abrir("code=abc&next=%2Fes%2Fdashboard")).consulta.error).toBe("en_pausa");
    expect(canjes.n).toBe(0);
  });

  it("no viaja a la contraseña nueva ni a otra web", async () => {
    expect(await abrir("token_hash=th_1&type=recovery&next=%2Ffr%2Freset-password")).toEqual({ status: 307, ruta: "/fr/login", consulta: { error: "en_pausa" } });
    expect(await abrir("token_hash=th_1&type=signup&next=%2F%2Fevil.example%2Fes")).toEqual({ status: 307, ruta: "/login", consulta: { error: "en_pausa" } });
  });

  it("sin pausa, el mismo enlace se canjea; y sin nada que canjear, el error de siempre", async () => {
    expect((await abrir("next=%2Fes%2Fdashboard")).consulta.error).toBe("auth_callback");
    vi.stubEnv("BVSALA_SOLO_LECTURA", "");
    expect((await abrir("token_hash=th_1&type=signup&next=%2Fde%2Fdashboard")).ruta).toBe("/de/signup/success");
    expect(canjes.n).toBe(1);
  });
});
