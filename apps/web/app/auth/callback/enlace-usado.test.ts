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
 * app/[locale]/login/enlace-usado.test.ts).
 *
 * EL ENLACE PARA ENTRAR, IGUAL, Y NINGUNO PIERDE EL DESTINO (13-12-2026). En el
 * alta, quien ya tenía cuenta puede pedir un enlace de acceso (`magiclink`), al que el
 * filtro del correo le hace lo mismo. Llegaba a «auth_callback» («Solicita uno
 * nuevo», y en el login no hay dónde pedirlo) y sin el `next`: quien venía con
 * un vale entraba con su contraseña y aterrizaba en el panel a secas. Ahora:
 *  · `magiclink` y `email` → `enlace_acceso_usado`, con el `next`, solo si el
 *    error es `otp_expired` (gastado o caducado); otro fallo → `auth_callback`,
 *    también con el `next`;
 *  · `signup` → `enlace_usado`, con el `next`;
 *  · `invite` → `auth_callback`, con el `next`;
 *  · `recovery` → `auth_callback`, sin `next` (el suyo es /reset-password);
 *  · un `next` que el guardián rechaza no viaja, ni convertido en `/dashboard`.
 */

// GoTrue: un token_hash vale UNA vez. El doble lo imita.
const usados = new Set<string>();
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      verifyOtp: async ({ token_hash }: { token_hash: string }) => {
        // Un fallo pasajero (el límite por IP de /verify): el enlace sigue valiendo.
        if (token_hash.startsWith("th_pasajero")) return { error: { message: "Request rate limit reached", code: "over_request_rate_limit", status: 429 } };
        // Gastado o caducado: GoTrue responde siempre 403 `otp_expired`.
        if (usados.has(token_hash)) return { error: { message: "Email link is invalid or has expired", code: "otp_expired", status: 403 } };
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
    // Y con su destino: al entrar con la contraseña se llega adonde se iba.
    expect(persona.destino.searchParams.get("next")).toBe("/de/dashboard");
    expect([...persona.destino.searchParams.keys()]).toEqual(["error", "next"]);
  });

  it("sin `next` con idioma, al idioma por defecto", async () => {
    usados.add("th_falso_2");
    const r = await get("https://savings.bivelio.com/auth/callback?token_hash=th_falso_2&type=signup");
    expect(r.destino.pathname).toBe("/en/login");
    expect(r.destino.searchParams.get("error")).toBe("enlace_usado");
    // Sin `next` en el enlace no se inventa uno.
    expect([...r.destino.searchParams.keys()]).toEqual(["error"]);
  });

  it("un `next` hostil no saca de la web: el idioma sale del next saneado", async () => {
    usados.add("th_falso_3");
    const r = await get("https://savings.bivelio.com/auth/callback?next=%2F%2Fevil.example%2Fes&token_hash=th_falso_3&type=signup");
    expect(r.destino.origin).toBe("https://savings.bivelio.com");
    expect(r.destino.pathname).toBe("/en/login");
    // El `next` rechazado no viaja, ni como el `/dashboard` por defecto del guardián.
    expect([...r.destino.searchParams.keys()]).toEqual(["error"]);
  });

  it("AUTH-10 · el enlace para entrar (magiclink, email) gastado o caducado: «enlace_acceso_usado», en el idioma del next y CON el destino", async () => {
    for (const [i, [tipo, next, idioma]] of ([
      ["magiclink", "/ca/dashboard", "ca"],
      ["magiclink", "/es/dashboard/account?vale=vale_de_prueba", "es"],
      ["email", "/fr/dashboard/account?plan=pro", "fr"],
    ] as const).entries()) {
      const token = `th_acceso_${i}`;
      usados.add(token);
      const r = await get(`https://app.untwice.com/auth/callback?next=${encodeURIComponent(next)}&token_hash=${token}&type=${tipo}`);
      expect(r.status, tipo).toBe(307);
      expect(r.destino.origin, tipo).toBe("https://app.untwice.com");
      expect(r.destino.pathname, tipo).toBe(`/${idioma}/login`);
      expect(r.destino.searchParams.get("error"), tipo).toBe("enlace_acceso_usado");
      expect(r.destino.searchParams.get("next"), tipo).toBe(next);
      expect([...r.destino.searchParams.keys()], tipo).toEqual(["error", "next"]);
    }
  });

  it("un fallo pasajero al canjear el enlace de acceso NO dice «ya se ha usado»: aviso general, con el destino", async () => {
    for (const [i, tipo] of (["magiclink", "email"] as const).entries()) {
      const next = "/es/dashboard/account?vale=vale_de_prueba";
      const r = await get(`https://app.untwice.com/auth/callback?next=${encodeURIComponent(next)}&token_hash=th_pasajero_${i}&type=${tipo}`);
      expect(r.status, tipo).toBe(307);
      expect(r.destino.pathname, tipo).toBe("/es/login");
      expect(r.destino.searchParams.get("error"), tipo).toBe("auth_callback");
      expect(r.destino.searchParams.get("next"), tipo).toBe(next);
      expect([...r.destino.searchParams.keys()], tipo).toEqual(["error", "next"]);
    }
  });

  it("AUTH-10 · la invitación sigue con «auth_callback», ahora con su destino; la recuperación y el cambio de correo, sin `next`", async () => {
    usados.add("th_invite");
    const invitacion = await get("https://app.untwice.com/auth/callback?next=%2Fde%2Finvitacion%2Fbvi_AbC&token_hash=th_invite&type=invite");
    expect(invitacion.destino.pathname).toBe("/de/login");
    expect(invitacion.destino.searchParams.get("error")).toBe("auth_callback");
    expect(invitacion.destino.searchParams.get("next")).toBe("/de/invitacion/bvi_AbC");
    expect([...invitacion.destino.searchParams.keys()]).toEqual(["error", "next"]);

    for (const [tipo, next, idioma] of [
      ["recovery", "/es/reset-password", "es"],
      ["email_change", "/it/dashboard/account", "it"],
    ] as const) {
      usados.add(`th_${tipo}`);
      const r = await get(`https://app.untwice.com/auth/callback?next=${encodeURIComponent(next)}&token_hash=th_${tipo}&type=${tipo}`);
      expect(r.status, tipo).toBe(307);
      expect(r.destino.origin, tipo).toBe("https://app.untwice.com");
      expect(r.destino.pathname, tipo).toBe(`/${idioma}/login`);
      expect(r.destino.searchParams.get("error"), tipo).toBe("auth_callback");
      expect([...r.destino.searchParams.keys()], tipo).toEqual(["error"]);
    }
  });

  it("la página de nueva contraseña nunca viaja como destino, tampoco con un enlace de acceso o de alta", async () => {
    for (const [i, [tipo, next]] of ([
      ["magiclink", "/es/reset-password"],
      ["email", "/reset-password"],
      ["signup", "/es/reset-password?x=1"],
      ["invite", "/fr/reset-password/"],
    ] as const).entries()) {
      usados.add(`th_clave_${i}`);
      const r = await get(`https://app.untwice.com/auth/callback?next=${encodeURIComponent(next)}&token_hash=th_clave_${i}&type=${tipo}`);
      expect([...r.destino.searchParams.keys()], `${tipo} ${next}`).toEqual(["error"]);
    }
  });

  it("un `next` hostil no viaja con el enlace de acceso: ni fuera de la web, ni como `/dashboard`", async () => {
    for (const [i, hostil] of ["//evil.example/es", "https://evil.example/es/dashboard", "/\\evil.example", "/\t/evil.example", "es/dashboard", ""].entries()) {
      usados.add(`th_hostil_${i}`);
      const r = await get(`https://app.untwice.com/auth/callback?next=${encodeURIComponent(hostil)}&token_hash=th_hostil_${i}&type=magiclink`);
      expect(r.destino.origin, hostil).toBe("https://app.untwice.com");
      expect(r.destino.pathname, hostil).toBe("/login");
      expect(r.destino.searchParams.get("error"), hostil).toBe("enlace_acceso_usado");
      expect([...r.destino.searchParams.keys()], hostil).toEqual(["error"]);
    }
    // Un `/dashboard` pedido de verdad sí viaja: no es el valor por defecto del guardián.
    usados.add("th_panel");
    const panel = await get("https://app.untwice.com/auth/callback?next=%2Fdashboard&token_hash=th_panel&type=magiclink");
    expect(panel.destino.pathname).toBe("/login");
    expect(panel.destino.searchParams.get("next")).toBe("/dashboard");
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
    expect(hostil.destino.searchParams.get("error")).toBe("enlace_acceso_usado");
    expect([...hostil.destino.searchParams.keys()]).toEqual(["error"]);
  });

  it("AUTH-10 · un code de OAuth que no se canjea, o un enlace sin nada, también al acceso del idioma del next", async () => {
    const conCode = await get("https://savings.bivelio.com/auth/callback?code=c_invalido&next=%2Fit%2Fdashboard");
    expect(conCode.destino.pathname).toBe("/it/login");
    expect(conCode.destino.searchParams.get("error")).toBe("auth_callback");
    // El OAuth y el enlace sin nada no cambian: sin `next`.
    expect([...conCode.destino.searchParams.keys()]).toEqual(["error"]);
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
