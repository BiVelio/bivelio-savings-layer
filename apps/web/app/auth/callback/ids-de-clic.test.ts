import { describe, expect, it, vi } from "vitest";

/**
 * EL CALLBACK PASA EL CLIC DEL ANUNCIO A /signup/success (migración a
 * app.untwice.com, fase 0). El alta lo mete en el enlace de confirmación como
 * `gclid`, `gbraid` o `wbraid` de primer nivel (AuthForm); aquí se comprueba
 * que llega a la página donde se cuenta la conversión, que no pasa NINGÚN otro
 * parámetro y que, sin ellos, la redirección es exactamente la de antes.
 * El middleware no corre en /auth: lo hace la propia ruta.
 */

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      verifyOtp: async ({ token_hash }: { token_hash: string }) =>
        token_hash.startsWith("th_gastado") ? { error: { message: "Email link is invalid or has expired" } } : { error: null },
      exchangeCodeForSession: async () => ({ error: null }),
    },
  }),
}));

const O = "https://savings.bivelio.com";

async function get(consulta: string, origen = O) {
  const { GET } = await import("./route.js");
  const r = await GET(new Request(`${origen}/auth/callback?${consulta}`));
  return { status: r.status, cruda: r.headers.get("location")!, destino: new URL(r.headers.get("location")!) };
}

describe("/auth/callback · el clic del anuncio sigue hasta la confirmación del alta", () => {
  it("un alta sin identificadores va adonde iba, byte a byte", async () => {
    const r = await get("next=%2Fes%2Fdashboard&token_hash=th_1&type=signup");
    expect(r.status).toBe(307);
    expect(r.cruda).toBe(`${O}/es/signup/success?next=%2Fes%2Fdashboard`);
  });

  it("gclid, gbraid y wbraid pasan, cada uno y los tres juntos", async () => {
    for (const id of ["gclid", "gbraid", "wbraid"]) {
      const r = await get(`next=%2Fes%2Fdashboard&${id}=Cj0KCQ-abc_123&token_hash=th_2&type=signup`);
      expect(r.cruda, id).toBe(`${O}/es/signup/success?next=%2Fes%2Fdashboard&${id}=Cj0KCQ-abc_123`);
    }
    const r = await get("next=%2Fde%2Fdashboard%3Fplan%3Dpro&wbraid=w1&gclid=c1&gbraid=g1&token_hash=th_3&type=signup");
    expect(r.destino.pathname).toBe("/de/signup/success");
    expect([...r.destino.searchParams.entries()]).toEqual([
      ["next", "/de/dashboard?plan=pro"],
      ["gclid", "c1"],
      ["gbraid", "g1"],
      ["wbraid", "w1"],
    ]);
  });

  it("⛔ ningún otro parámetro pasa: ni utm, ni correo, ni el token", async () => {
    const r = await get(
      "next=%2Fes%2Fdashboard&gclid=abc&utm_source=google&utm_campaign=x&email=a%40b.co&fbclid=f&msclkid=m&foo=bar&error=x&token_hash=th_4&type=signup",
    );
    expect([...r.destino.searchParams.keys()]).toEqual(["next", "gclid"]);
    expect(r.cruda).not.toMatch(/token_hash|th_4|type=|utm_|email|fbclid|msclkid|foo/);
  });

  it("⛔ un valor que no tiene forma de identificador no pasa", async () => {
    for (const malo of ["shield.bivelio.com", "Cj0_a.b", "a%40b.co", "%2Fes%2Freset-password", "https%3A%2F%2Fevil.example", "a%20b", "", "x".repeat(257)]) {
      const r = await get(`next=%2Fes%2Fdashboard&gclid=${malo}&token_hash=th_5&type=signup`);
      expect(r.cruda, malo).toBe(`${O}/es/signup/success?next=%2Fes%2Fdashboard`);
    }
  });

  it("un identificador dentro del `next` no se saca de él: solo cuentan los de primer nivel", async () => {
    const r = await get("next=%2Fes%2Fdashboard%3Fgclid%3Ddentro&token_hash=th_6&type=signup");
    expect([...r.destino.searchParams.entries()]).toEqual([["next", "/es/dashboard?gclid=dentro"]]);
  });

  it("los demás enlaces de correo (acceso, recuperación, invitación) y el de OAuth no llevan nada: van a su `next` de siempre", async () => {
    for (const tipo of ["magiclink", "recovery", "invite", "email_change", "email"]) {
      const r = await get(`next=%2Fes%2Fdashboard&gclid=abc&token_hash=th_7&type=${tipo}`);
      expect(r.cruda, tipo).toBe(`${O}/es/dashboard`);
    }
    const oauth = await get("next=%2Fes%2Fdashboard&gclid=abc&code=c1");
    expect(oauth.cruda).toBe(`${O}/es/dashboard`);
  });

  it("un enlace de alta ya gastado va al acceso sin identificadores, como antes; solo lleva su destino", async () => {
    const r = await get("next=%2Fes%2Fdashboard&gclid=abc&token_hash=th_gastado_1&type=signup");
    expect(r.cruda).toBe(`${O}/es/login?error=enlace_usado&next=%2Fes%2Fdashboard`);
  });

  it("en el host nuevo hace lo mismo, sin salir de él", async () => {
    const r = await get("next=%2Fes%2Fdashboard&gbraid=g1&token_hash=th_8&type=signup", "https://app.untwice.com");
    expect(r.cruda).toBe("https://app.untwice.com/es/signup/success?next=%2Fes%2Fdashboard&gbraid=g1");
  });
});
