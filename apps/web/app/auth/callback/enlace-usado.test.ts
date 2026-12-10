import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A2-18 · EL ENLACE DE REGISTRO YA USADO DICE LA VERDAD, EN EL IDIOMA DE QUIEN SE REGISTRÓ.
 *
 * El correo de alta confirma la cuenta con un GET. Los filtros de correo de
 * empresa (Safe Links, Proofpoint…) abren los enlaces antes que la persona, y esa
 * visita gasta el token, que vale una sola vez. Cuando la persona hacía clic,
 * llegaba a `/login?error=auth_callback` —sin idioma, así que en inglés— con
 * «We couldn't validate that link. Request a new one», cuando su cuenta ya estaba
 * confirmada y no hay «enlace nuevo» que pedir para un registro.
 *
 * Ahora un `signup` que no se puede canjear lleva a `/{idioma del next}/login`
 * con el código `enlace_usado`, que pinta un texto propio (ver
 * app/[locale]/login/enlace-usado.test.ts). El resto de tipos sigue igual.
 */

// GoTrue: un token_hash vale UNA vez. El doble lo imita.
const usados = new Set<string>();
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      verifyOtp: async ({ token_hash }: { token_hash: string }) => {
        if (usados.has(token_hash)) return { error: { message: "Email link is invalid or has expired" } };
        usados.add(token_hash);
        return { error: null };
      },
      exchangeCodeForSession: async () => ({ error: { message: "invalid" } }),
    },
  }),
}));

async function get(url: string) {
  const { GET } = await import("./route.js");
  const r = await GET(new Request(url));
  return { status: r.status, destino: new URL(r.headers.get("location")!) };
}

beforeEach(() => usados.clear());

describe("A2-18 · /auth/callback con un enlace de registro ya usado", () => {
  it("⛔ el escáner del correo lo abre primero: la persona llega a SU login con «enlace_usado», no a «auth_callback»", async () => {
    const enlace = "https://savings.bivelio.com/auth/callback?next=%2Fde%2Fdashboard&token_hash=th_falso_1&type=signup";
    const escaner = await get(enlace);
    expect(escaner.destino.pathname).toBe("/de/signup/success");
    const persona = await get(enlace);
    expect(persona.status).toBe(307);
    expect(persona.destino.origin).toBe("https://savings.bivelio.com");
    expect(persona.destino.pathname).toBe("/de/login");
    expect(persona.destino.searchParams.get("error")).toBe("enlace_usado");
  });

  it("sin `next` con idioma, al idioma por defecto", async () => {
    usados.add("th_falso_2");
    const r = await get("https://savings.bivelio.com/auth/callback?token_hash=th_falso_2&type=signup");
    expect(r.destino.pathname).toBe("/en/login");
    expect(r.destino.searchParams.get("error")).toBe("enlace_usado");
  });

  it("un `next` hostil no saca de la web: el idioma sale del next saneado", async () => {
    usados.add("th_falso_3");
    const r = await get("https://savings.bivelio.com/auth/callback?next=%2F%2Fevil.example%2Fes&token_hash=th_falso_3&type=signup");
    expect(r.destino.origin).toBe("https://savings.bivelio.com");
    expect(r.destino.pathname).toBe("/en/login");
  });

  it("AUTH-10 · los demás tipos (recuperación, magic link…) siguen con «auth_callback», pero en el acceso DEL IDIOMA del next", async () => {
    for (const [i, [tipo, next, idioma]] of ([
      ["recovery", "/es/reset-password", "es"],
      ["magiclink", "/ca/dashboard", "ca"],
      ["email", "/fr/dashboard/account?plan=pro", "fr"],
      ["invite", "/de/invitacion/bvi_AbC", "de"],
    ] as const).entries()) {
      const token = `th_usado_${i}`;
      usados.add(token);
      const r = await get(`https://app.untwice.com/auth/callback?next=${encodeURIComponent(next)}&token_hash=${token}&type=${tipo}`);
      expect(r.status, tipo).toBe(307);
      expect(r.destino.origin, tipo).toBe("https://app.untwice.com");
      expect(r.destino.pathname, tipo).toBe(`/${idioma}/login`);
      expect(r.destino.searchParams.get("error"), tipo).toBe("auth_callback");
      expect([...r.destino.searchParams.keys()], tipo).toEqual(["error"]);
    }
  });

  it("AUTH-10 · sin next con idioma (o con uno hostil), /login a secas: elige next-intl, como siempre", async () => {
    usados.add("th_usado_sin");
    const sin = await get("https://savings.bivelio.com/auth/callback?token_hash=th_usado_sin&type=recovery");
    expect(sin.destino.pathname).toBe("/login");
    expect(sin.destino.searchParams.get("error")).toBe("auth_callback");
    usados.add("th_usado_hostil");
    const hostil = await get("https://savings.bivelio.com/auth/callback?next=%2F%2Fevil.example%2Fes&token_hash=th_usado_hostil&type=magiclink");
    expect(hostil.destino.origin).toBe("https://savings.bivelio.com");
    expect(hostil.destino.pathname).toBe("/login");
  });

  it("AUTH-10 · un code de OAuth que no se canjea, o un enlace sin nada, también al acceso del idioma del next", async () => {
    const conCode = await get("https://savings.bivelio.com/auth/callback?code=c_invalido&next=%2Fit%2Fdashboard");
    expect(conCode.destino.pathname).toBe("/it/login");
    expect(conCode.destino.searchParams.get("error")).toBe("auth_callback");
    const vacio = await get("https://savings.bivelio.com/auth/callback?next=%2Fpt%2Fdashboard");
    expect(vacio.destino.pathname).toBe("/pt/login");
    const tipoRaro = await get("https://savings.bivelio.com/auth/callback?token_hash=x&type=otro&next=%2Fnl%2Fdashboard");
    expect(tipoRaro.destino.pathname).toBe("/nl/login");
  });

  it("el primer clic de un registro sigue llevando a la página de éxito (la conversión)", async () => {
    const r = await get("https://savings.bivelio.com/auth/callback?next=%2Fes%2Fdashboard&token_hash=th_falso_5&type=signup");
    expect(r.destino.pathname).toBe("/es/signup/success");
    expect(r.destino.searchParams.get("next")).toBe("/es/dashboard");
  });
});
