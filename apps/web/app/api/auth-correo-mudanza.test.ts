import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * LOS CORREOS DE ACCESO MIENTRAS UNTWICE CAMBIA DE BASE.
 *
 * Dos proyectos de Supabase llaman a /api/auth/correo, cada uno con su secreto.
 * Lo innegociable: los correos de Shield, Privacy y GPOS salen SIEMPRE, y uno de
 * UnTwice no sale con un enlace que no va a funcionar.
 */
const VIEJO = Buffer.from("secreto-de-pega-de-la-vieja").toString("base64");
const NUEVO = Buffer.from("secreto-de-pega-de-la-nueva").toString("base64");
const DESTINOS = {
  untwice: "https://app.untwice.com/auth/callback?next=/es/dashboard",
  shield: "https://shield.bivelio.com/auth/callback?next=/es/x",
  privacy: "https://privacy.bivelio.com/auth/callback?next=/es/x",
  gpos: "https://app.bivelio.com/auth/callback",
} as const;

let enviados: { to: string[]; subject: string; html: string }[] = [];
let avisos: string[] = [];

beforeEach(() => {
  vi.resetModules();
  enviados = [];
  avisos = [];
  vi.stubEnv("SUPABASE_SEND_EMAIL_HOOK_SECRET", `v1,whsec_${VIEJO}`);
  vi.stubEnv("UNTWICE_SEND_EMAIL_HOOK_SECRET", `v1,whsec_${NUEVO}`);
  vi.stubEnv("RESEND_API_KEY", "re_de_pega");
  vi.stubEnv("BVSALA_ALERT_WEBHOOK", "");
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    enviados.push(JSON.parse(String(init.body)) as (typeof enviados)[number]);
    return new Response("{}", { status: 200 });
  });
  vi.spyOn(console, "warn").mockImplementation((...a: unknown[]) => void avisos.push(a.map((x) => JSON.stringify(x)).join(" ")));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function correo(destino: string, crudo: string, siteUrl = "https://app.bivelio.com") {
  const cuerpo = JSON.stringify({
    user: { email: "persona@example.com" },
    email_data: { token_hash: "th_de_pega", redirect_to: destino, email_action_type: "recovery", site_url: siteUrl },
  });
  const ts = String(Math.floor(Date.now() / 1000));
  const firma = createHmac("sha256", Buffer.from(crudo, "base64")).update(`msg_1.${ts}.${cuerpo}`).digest("base64");
  const { POST } = await import("./auth/correo/route");
  const antes = enviados.length;
  const r = await POST(
    new Request("https://savings.bivelio.com/api/auth/correo", {
      method: "POST",
      headers: { "webhook-id": "msg_1", "webhook-timestamp": ts, "webhook-signature": `v1,${firma}` },
      body: cuerpo,
    }),
  );
  return { status: r.status, cuerpo: (await r.json()) as { code?: string }, salio: enviados.length > antes };
}

/** Las cuatro versiones del cambio de base: [base, pausa]. */
const VERSIONES = [["", ""], ["", "1"], ["nueva", "1"], ["nueva", ""]] as const;
const version = (base: string, pausa: string) => {
  vi.resetModules();
  vi.stubEnv("BVSALA_BASE", base);
  vi.stubEnv("BVSALA_SOLO_LECTURA", pausa);
};

describe("⛔ los otros productos: sus correos salen en las cuatro versiones", () => {
  for (const [base, pausa] of VERSIONES) {
    it(`base ${base || "vieja"}${pausa ? ", en pausa" : ""}: Shield, Privacy, GPOS y un enlace desconocido`, async () => {
      version(base, pausa);
      for (const d of [DESTINOS.shield, DESTINOS.privacy, DESTINOS.gpos, "https://otra.example.com/x", ""]) {
        expect(await correo(d, VIEJO), d).toEqual({ status: 200, cuerpo: {}, salio: true });
      }
      expect(enviados.map((e) => e.html.includes("th_de_pega"))).toEqual([true, true, true, true, true]);
      expect(avisos).toEqual([]);
    });
  }
});

describe("los de UnTwice, según quién los firma", () => {
  it("base vieja sin pausa (hoy): el de la vieja sale; el de la nueva, no", async () => {
    version("", "");
    expect(await correo(DESTINOS.untwice, VIEJO)).toMatchObject({ status: 200, salio: true });
    expect(await correo(DESTINOS.untwice, NUEVO)).toMatchObject({ status: 422, cuerpo: { code: "otra_base" }, salio: false });
  });

  it("en el ensayo (BVSALA_CORREO_ENSAYO_BASE_NUEVA=1) sale también el de la nueva, y solo sin pausa", async () => {
    vi.stubEnv("BVSALA_CORREO_ENSAYO_BASE_NUEVA", "1");
    version("", "");
    expect(await correo(DESTINOS.untwice, NUEVO)).toMatchObject({ status: 200, salio: true });
    version("", "1");
    expect(await correo(DESTINOS.untwice, NUEVO)).toMatchObject({ status: 422, salio: false });
    // El permiso es del ensayo: tras el cambio no deja pasar los de la vieja.
    version("nueva", "");
    expect(await correo(DESTINOS.untwice, VIEJO)).toMatchObject({ status: 422, salio: false });
  });

  it("⛔ en pausa no sale ninguno, lo firme quien lo firme: el enlace no se podría canjear", async () => {
    for (const base of ["", "nueva"]) {
      version(base, "1");
      for (const s of [VIEJO, NUEVO]) {
        expect(await correo(DESTINOS.untwice, s)).toMatchObject({ status: 422, cuerpo: { code: "en_pausa" }, salio: false });
      }
    }
  });

  it("base nueva: el de la nueva sale; el de la vieja da un error claro y deja un aviso sin la dirección ni el token", async () => {
    version("nueva", "");
    expect(await correo(DESTINOS.untwice, NUEVO)).toMatchObject({ status: 200, salio: true });
    expect(await correo(DESTINOS.untwice, VIEJO)).toMatchObject({ status: 422, cuerpo: { code: "otra_base" }, salio: false });
    expect(avisos).toHaveLength(1);
    expect(avisos[0]).toContain("lo firma la base que no toca");
    expect(avisos[0]).not.toMatch(/persona@|th_de_pega/);
  });

  it("lo que firma la nueva es siempre de UnTwice: con un enlace desconocido no sale la plantilla de GPOS", async () => {
    version("nueva", "");
    expect(await correo("", NUEVO, "")).toMatchObject({ status: 200, salio: true });
    expect(enviados[0]!.subject).toContain("UnTwice");
    expect(enviados[0]!.html).toContain("https://savings.bivelio.com/auth/callback");
  });
});

describe("el segundo secreto, en su variable", () => {
  it("sin la variable nueva, la firma de la nueva no vale (401) y lo de siempre sigue igual", async () => {
    vi.stubEnv("UNTWICE_SEND_EMAIL_HOOK_SECRET", undefined);
    expect(await correo(DESTINOS.untwice, NUEVO)).toMatchObject({ status: 401, salio: false });
    expect(await correo(DESTINOS.untwice, VIEJO)).toMatchObject({ status: 200, salio: true });
    expect(await correo(DESTINOS.shield, VIEJO)).toMatchObject({ status: 200, salio: true });
  });

  it("una firma con cualquier otro secreto: 401 en las cuatro versiones", async () => {
    for (const [base, pausa] of VERSIONES) {
      version(base, pausa);
      expect(await correo(DESTINOS.shield, Buffer.from("otro").toString("base64"))).toMatchObject({ status: 401, salio: false });
    }
  });

  it("con ninguno de los dos, 501; con solo el nuevo, funciona", async () => {
    vi.stubEnv("SUPABASE_SEND_EMAIL_HOOK_SECRET", undefined);
    version("nueva", "");
    expect(await correo(DESTINOS.untwice, NUEVO)).toMatchObject({ status: 200 });
    vi.stubEnv("UNTWICE_SEND_EMAIL_HOOK_SECRET", undefined);
    expect(await correo(DESTINOS.untwice, NUEVO)).toMatchObject({ status: 501 });
  });

  it("el mismo secreto en las dos por error: no se puede saber quién firma, y no se corta nada", async () => {
    vi.stubEnv("UNTWICE_SEND_EMAIL_HOOK_SECRET", `v1,whsec_${VIEJO}`);
    version("nueva", "");
    for (const d of Object.values(DESTINOS)) expect(await correo(d, VIEJO), d).toMatchObject({ status: 200, salio: true });
    expect(enviados[3]!.html).toContain("app.bivelio.com");
  });
});
