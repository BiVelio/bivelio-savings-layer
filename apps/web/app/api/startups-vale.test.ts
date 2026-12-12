import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { verificarVale } from "@/lib/billing/startups";

/**
 * POST /api/startups/vale — QUIÉN PUEDE EMITIR UN AÑO DE TEAM GRATIS.
 *
 * Solo los correos de BVSALA_STARTUPS_EMISORES, verificados y con el programa
 * encendido. NUNCA la lista de LICENSE_ISSUER_EMAILS («owner + pilots»): un
 * piloto no puede regalar años de Team. Para todos los demás, y con el
 * programa apagado, la ruta no existe (404).
 *
 * El enlace que devuelve se verifica aquí con la misma función que el checkout:
 * vale para ese correo, con el socio, el dominio y el emisor, y no lleva el
 * correo dentro.
 */

const CEO = { id: "33333333-3333-4333-8333-333333333333", email: "ceo@example.com", email_confirmed_at: "2026-01-01T00:00:00Z" };
const SECRETO = "secreto-de-pega-para-las-pruebas-0123456789";
const AHORA = Date.parse("2027-01-04T10:00:00Z");

let usuario: { id: string; email: string; email_confirmed_at: string | null } | null = CEO;
let registro: unknown[][] = [];

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: usuario } }) } }),
}));

async function emitir(cuerpo: unknown) {
  const { POST } = await import("./startups/vale/route");
  const res = await POST(
    new Request("https://app.untwice.com/api/startups/vale", {
      method: "POST",
      body: typeof cuerpo === "string" ? cuerpo : JSON.stringify(cuerpo),
      headers: { "content-type": "application/json" },
    }),
  );
  return { status: res.status, cuerpo: (await res.json()) as Record<string, unknown>, cache: res.headers.get("cache-control") };
}

const BIEN = { email: "Ana@Acme.io", socio: "p01", dominio: "https://www.acme.io/", locale: "es" };

beforeEach(() => {
  usuario = { ...CEO };
  registro = [];
  vi.resetModules();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(AHORA);
  vi.stubEnv("BVSALA_STARTUPS", "1");
  vi.stubEnv("BVSALA_STARTUPS_SECRETO", SECRETO);
  vi.stubEnv("BVSALA_STARTUPS_EMISORES", "ceo@example.com");
  vi.stubEnv("LICENSE_ISSUER_EMAILS", "");
  vi.spyOn(console, "info").mockImplementation((...a: unknown[]) => {
    registro.push(a);
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("POST /api/startups/vale: quién", () => {
  it("⛔ con el programa APAGADO no existe: 404, también para el emisor", async () => {
    vi.stubEnv("BVSALA_STARTUPS", "");
    const r = await emitir(BIEN);
    expect(r.status).toBe(404);
    expect(r.cuerpo).not.toHaveProperty("url");
  });

  it("⛔ sin sesión: 404, la misma respuesta que para quien no es emisor (nadie sabe que aquí hay algo)", async () => {
    usuario = null;
    const r = await emitir(BIEN);
    expect(r.status).toBe(404);
    expect(r.cuerpo).toEqual({ error: "Not found." });
  });

  it("⛔ cualquier otro método también es 404 (no 405), encendido o apagado", async () => {
    const ruta = await import("./startups/vale/route");
    for (const apagado of [false, true]) {
      if (apagado) vi.stubEnv("BVSALA_STARTUPS", "");
      for (const metodo of ["GET", "PUT", "PATCH", "DELETE"] as const) {
        const res = await (ruta[metodo] as () => Promise<Response>)();
        expect(res.status, `${metodo} ${apagado ? "apagado" : "encendido"}`).toBe(404);
      }
    }
  });

  it("⛔ quien no está en BVSALA_STARTUPS_EMISORES: 404 (la ruta no existe para él)", async () => {
    usuario = { ...CEO, id: "44444444-4444-4444-8444-444444444444", email: "cliente@acme.io" };
    const r = await emitir(BIEN);
    expect(r.status).toBe(404);
    expect(r.cuerpo).not.toHaveProperty("url");
  });

  it("⛔ LICENSE_ISSUER_EMAILS («owner + pilots») NO da permiso para emitir", async () => {
    usuario = { ...CEO, id: "55555555-5555-4555-8555-555555555555", email: "piloto@example.com" };
    vi.stubEnv("LICENSE_ISSUER_EMAILS", "piloto@example.com,ceo@example.com");
    expect((await emitir(BIEN)).status).toBe(404);
  });

  it("⛔ con la lista vacía no emite nadie (fallo cerrado)", async () => {
    vi.stubEnv("BVSALA_STARTUPS_EMISORES", "");
    expect((await emitir(BIEN)).status).toBe(404);
  });

  it("⛔ el emisor con el correo sin verificar tampoco", async () => {
    usuario = { ...CEO, email_confirmed_at: null };
    expect((await emitir(BIEN)).status).toBe(404);
  });

  it("sin secreto (o corto): 501, sin enlace", async () => {
    vi.stubEnv("BVSALA_STARTUPS_SECRETO", "corto");
    const r = await emitir(BIEN);
    expect(r.status).toBe(501);
    expect(r.cuerpo).not.toHaveProperty("url");
  });
});

describe("POST /api/startups/vale: qué", () => {
  it("emite un enlace personal a /<l>/dashboard/account?vale=…, que vale para ESE correo durante 14 días", async () => {
    const r = await emitir(BIEN);
    expect(r.status).toBe(200);
    expect(r.cache).toBe("no-store");
    const url = new URL(String(r.cuerpo.url));
    expect(url.origin).toBe("https://app.untwice.com");
    expect(url.pathname).toBe("/es/dashboard/account");
    expect([...url.searchParams.keys()]).toEqual(["vale"]);
    const vale = url.searchParams.get("vale")!;
    const ok = verificarVale(vale, "ana@acme.io", { secreto: SECRETO, ahora: AHORA });
    expect(ok.ok).toBe(true);
    if (!ok.ok) return;
    // El dominio, normalizado: `https://www.acme.io/` es `acme.io` (un solo uso por empresa).
    expect(ok.vale).toMatchObject({ p: "p01", d: "acme.io", r: CEO.id, i: r.cuerpo.valeId });
    expect(r.cuerpo).toMatchObject({ socio: "p01", dominio: "acme.io", dias: 14, caduca: "2027-01-18T10:00:00.000Z" });
    expect(verificarVale(vale, "otra@acme.io", { secreto: SECRETO, ahora: AHORA })).toEqual({ ok: false, motivo: "otro_correo" });
  });

  it("⛔ ni el enlace, ni la respuesta, ni el registro llevan el correo", async () => {
    const r = await emitir(BIEN);
    const vale = new URL(String(r.cuerpo.url)).searchParams.get("vale")!;
    expect(Buffer.from(vale.split(".")[1]!, "base64url").toString("utf8")).not.toMatch(/ana|@/i);
    expect(JSON.stringify(r.cuerpo)).not.toMatch(/ana@/i);
    expect(registro).toHaveLength(1);
    expect(JSON.stringify(registro)).not.toMatch(/ana@|v1\./i);
    expect(JSON.stringify(registro)).toContain(String(r.cuerpo.valeId));
  });

  it("un idioma que no es de la app cae en inglés", async () => {
    const r = await emitir({ ...BIEN, locale: "ja" });
    expect(new URL(String(r.cuerpo.url)).pathname).toBe("/en/dashboard/account");
  });

  it("⛔ D9: el correo, del dominio de la empresa; si no, 400 `dominio_distinto` (con los dos dominios) y sin enlace", async () => {
    for (const email of ["ana@acme.co", "ana@gmail.com", "ana@notacme.io"]) {
      const r = await emitir({ ...BIEN, email });
      expect(r.status, email).toBe(400);
      expect(r.cuerpo.code, email).toBe("dominio_distinto");
      expect(r.cuerpo.dominio).toBe("acme.io");
      expect(r.cuerpo.dominioDelCorreo).toBe(email.split("@")[1]);
      expect(r.cuerpo).not.toHaveProperty("url");
    }
    expect(registro).toHaveLength(0);
    // Un subdominio de la empresa vale; un `dominioDistinto` que no sea `true` exacto, no fuerza nada.
    expect((await emitir({ ...BIEN, email: "ana@eu.acme.io" })).status).toBe(200);
    expect((await emitir({ ...BIEN, email: "ana@acme.co", dominioDistinto: "true" })).status).toBe(400);
  });

  it("forzado a sabiendas (`dominioDistinto: true`): se emite, y la respuesta y el registro lo dicen", async () => {
    const r = await emitir({ ...BIEN, email: "ana@acmehq.com", dominioDistinto: true });
    expect(r.status).toBe(200);
    expect(r.cuerpo.dominioDistinto).toBe(true);
    const vale = new URL(String(r.cuerpo.url)).searchParams.get("vale")!;
    expect(verificarVale(vale, "ana@acmehq.com", { secreto: SECRETO, ahora: AHORA }).ok).toBe(true);
    expect(JSON.stringify(registro)).toContain('"dominioDistinto":true');
    expect(JSON.stringify(registro)).not.toContain("ana@");
    // Y sin forzar, con el correo del dominio, `dominioDistinto` es false.
    expect((await emitir(BIEN)).cuerpo.dominioDistinto).toBe(false);
  });

  it("⛔ datos que no valen: 400 con el campo, sin enlace", async () => {
    for (const [cuerpo, code] of [
      [{ ...BIEN, email: "no-es-un-correo" }, "correo"],
      [{ ...BIEN, socio: "Nombre Del Programa" }, "socio"],
      [{ ...BIEN, dominio: "localhost" }, "dominio"],
      [{ ...BIEN, email: "ana@mailinator.com" }, "correo_desechable"],
    ] as const) {
      const r = await emitir(cuerpo);
      expect(r.status, code).toBe(400);
      expect(r.cuerpo.code).toBe(code);
      expect(r.cuerpo).not.toHaveProperty("url");
    }
    expect((await emitir("esto no es json")).status).toBe(400);
    expect((await emitir("null")).status).toBe(400);
    expect((await emitir("[]")).status).toBe(400);
  });
});
