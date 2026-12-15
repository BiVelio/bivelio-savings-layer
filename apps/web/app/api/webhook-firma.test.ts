import Stripe from "stripe";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * CUALQUIERA PUEDE LLAMAR AL WEBHOOK; CASI NADIE PUEDE MANDAR UN CORREO
 * (APP-01, auditoría del 15-12-2026).
 *
 * La URL es pública. Cada POST con la firma mala —o sin ella— mandaba una
 * alerta crítica por Resend, con la MISMA clave y el mismo cupo que los correos
 * de alta y de contraseña de los tres productos: 30 peticiones anónimas, 30
 * correos. Aquí la ruta y `alertar` son los de verdad, y la firma la comprueba
 * el SDK de Stripe; solo la red es de mentira.
 */

const SECRETO = "whsec_de_mentira_para_la_prueba";
let llamadas: { url: string; cuerpo: string }[] = [];
let registro: string[] = [];

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: "evt_visto" }, error: null }) }) }),
    }),
  }),
}));

async function enviar(cabeceras: Record<string, string>, cuerpo = "{}") {
  const { POST } = await import("./stripe/webhook/route.js");
  const res = await POST(new Request("https://app.untwice.com/api/stripe/webhook", { method: "POST", headers: cabeceras, body: cuerpo }));
  return { status: res.status, cuerpo: (await res.json()) as Record<string, unknown> };
}
const firmar = (cuerpo: string, secreto: string) =>
  new Stripe("sk_test_de_mentira").webhooks.generateTestHeaderString({ payload: cuerpo, secret: secreto });
const correos = () => llamadas.filter((l) => l.url.includes("resend"));

beforeEach(() => {
  // Módulos nuevos en cada prueba: una instancia recién arrancada, sin límites gastados.
  vi.resetModules();
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_de_mentira");
  vi.stubEnv("STRIPE_WEBHOOK_SECRET", SECRETO);
  vi.stubEnv("RESEND_API_KEY", "re_de_mentira");
  vi.stubEnv("BVSALA_ALERT_WEBHOOK", "https://hooks.example.com/x");
  llamadas = [];
  registro = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    llamadas.push({ url: String(url), cuerpo: String(init.body) });
    return { ok: true, status: 200 } as Response;
  });
  vi.spyOn(console, "error").mockImplementation((...a: unknown[]) => void registro.push(String(a[0])));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("POST /api/stripe/webhook sin firma buena", () => {
  it("⛔ 50 POST anónimos SIN cabecera de firma: 50 respuestas 400, 50 líneas de registro y CERO envíos (ni correo ni webhook)", async () => {
    for (let i = 0; i < 50; i++) {
      const r = await enviar(i % 2 ? {} : { "stripe-signature": "  " });
      expect(r).toEqual({ status: 400, cuerpo: { error: "invalid signature" } });
    }
    expect(llamadas).toEqual([]);
    expect(registro).toHaveLength(50);
    expect(registro[0]).toContain("[stripe/webhook] signature verification failed");
  });

  it("⛔ 50 firmas MALAS distintas: 50 respuestas 400 y UN solo correo; el registro sale siempre", async () => {
    for (let i = 0; i < 50; i++) {
      const cuerpo = JSON.stringify({ id: `evt_${i}` });
      const r = await enviar({ "stripe-signature": i % 2 ? `basura-${i}` : firmar(cuerpo, `whsec_otro_${i}`) }, cuerpo);
      expect(r).toEqual({ status: 400, cuerpo: { error: "invalid signature" } });
    }
    expect(correos()).toHaveLength(1);
    expect(llamadas).toHaveLength(2); // el correo y el webhook, uno de cada
    expect(registro.filter((l) => l.startsWith("[bv-sala:ALERTA]"))).toHaveLength(50);
  });

  it("⛔ un STRIPE_WEBHOOK_SECRET equivocado de verdad (Stripe firma bien, con OTRO secreto) sigue avisando a la primera, aunque antes lleguen anónimos", async () => {
    for (let i = 0; i < 20; i++) await enviar({});
    const cuerpo = JSON.stringify({ id: "evt_1", type: "invoice.paid" });
    const r = await enviar({ "stripe-signature": firmar(cuerpo, "whsec_el_rotado_en_stripe") }, cuerpo);
    expect(r.status).toBe(400);
    expect(correos()).toHaveLength(1);
    expect(correos()[0]!.cuerpo).toContain("STRIPE_WEBHOOK_SECRET");
  });

  it("y vuelve a avisar más tarde si sigue mal: el límite es una ventana, no un «una vez y nunca más»", async () => {
    const ahora = vi.spyOn(Date, "now");
    const t0 = Date.parse("2026-12-15T10:00:00Z");
    ahora.mockReturnValue(t0);
    await enviar({ "stripe-signature": "mala" });
    ahora.mockReturnValue(t0 + 3_600_000);
    await enviar({ "stripe-signature": "mala" });
    expect(correos()).toHaveLength(1);
    ahora.mockReturnValue(t0 + 24 * 3_600_000);
    await enviar({ "stripe-signature": "mala" });
    expect(correos()).toHaveLength(2);
  });

  it("con la firma buena nada cambia: pasa la verja (aquí, un evento ya visto: 200 duplicado), sin alertas", async () => {
    const cuerpo = JSON.stringify({ id: "evt_visto", type: "invoice.paid", object: "event" });
    const r = await enviar({ "stripe-signature": firmar(cuerpo, SECRETO) }, cuerpo);
    expect(r).toEqual({ status: 200, cuerpo: { received: true, duplicate: true } });
    expect(llamadas).toEqual([]);
  });
});
