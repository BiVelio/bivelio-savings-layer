import { afterEach, describe, expect, it, vi } from "vitest";

import { STARTUPS, firmarVale, parametrosDeLaSesion } from "@/lib/billing/startups";

import { IDIOMAS } from "./invitacion";
import { componerAnoGratis, enviarCorreoDeStartups, SOPORTE_STARTUPS } from "./startups";
import * as textos from "./textos-startups";
import { ANO_GRATIS } from "./textos-startups";

/**
 * EL CORREO DE UNTWICE FOR STARTUPS: «Your free year of UnTwice Cloud Team»
 * (con el enlace personal y los pasos). Doce idiomas, el asunto fijo, lo que
 * escribe un tercero escapado, el enlace entero en el texto plano, los cinco
 * pasos numerados, lo mismo que la activación desde #688 (tarjeta, 0 € hoy,
 * renovación automática salvo que se cancele, avisos 30 y 7 días antes) y las palabras prohibidas de
 * siempre fuera.
 */

const ENLACE = "https://app.untwice.com/es/dashboard/account?vale=v1.eyJ2IjoxfQ.firma_de_pega-123";
const base = { empresa: "Acme S.L.", enlace: ENLACE, dias: 14, asientos: 10, avisos: STARTUPS.diasDeAviso };

describe("el año gratis, en los doce idiomas", () => {
  it("los asuntos, fijos (nada que escriba un tercero)", () => {
    const asuntos = Object.fromEntries(IDIOMAS.map((i) => [i, componerAnoGratis({ ...base, empresa: "URGENT pay now", idioma: i }).asunto]));
    expect(asuntos).toEqual({
      es: "Tu año gratis de UnTwice Cloud Team",
      en: "Your free year of UnTwice Cloud Team",
      ca: "El teu any gratuït d’UnTwice Cloud Team",
      de: "Dein kostenloses Jahr UnTwice Cloud Team",
      fr: "Votre année gratuite d’UnTwice Cloud Team",
      id: "Tahun gratis UnTwice Cloud Team untuk Anda",
      it: "Il tuo anno gratuito di UnTwice Cloud Team",
      nl: "Je gratis jaar UnTwice Cloud Team",
      pl: "Twój darmowy rok UnTwice Cloud Team",
      pt: "O teu ano grátis de UnTwice Cloud Team",
      tr: "UnTwice Cloud Team ile ücretsiz yılın",
      vi: "Năm miễn phí UnTwice Cloud Team của bạn",
    });
    for (const a of Object.values(asuntos)) expect(a).not.toContain("URGENT");
  });

  for (const idioma of IDIOMAS) {
    it(`${idioma}: completo, con el enlace, los 14 días, los 10 asientos, los cinco pasos numerados, soporte y sin huecos`, () => {
      const c = componerAnoGratis({ ...base, idioma });
      const t = ANO_GRATIS[idioma];
      for (const parte of [c.html, c.texto]) {
        expect(parte).not.toMatch(/undefined|\[object|\{(empresa|asientos|dias|primero|ultimo)\}/);
        expect(parte).toContain("Acme S.L.");
        expect(parte).toContain(SOPORTE_STARTUPS);
        expect(parte).toContain("14");
        expect(parte).toContain("10");
        // La trampa de siempre (textos-untwice.ts): ni otros productos ni «suite».
        expect(parte).not.toMatch(/Shield|Privacy|suite/i);
        // Nada de lo de antes de #688: ni «vuelve a Measure».
        expect(parte).not.toMatch(/Measure/);
      }
      expect(t.pasos).toHaveLength(5);
      for (const [i, paso] of t.pasos.entries()) {
        expect(c.texto).toContain(`${i + 1}. ${paso}`);
        expect(c.html).toContain(`<b>${i + 1}.</b> `);
      }
      // El paso de Stripe dice «0» (hoy no se paga nada) y nombra a Stripe.
      expect(t.pasos[3]).toMatch(/Stripe/);
      expect(t.pasos[3]).toMatch(/0\s?€|€\s?0/);
      expect(t.fin).toMatch(/12/);
      // Los avisos de #688 (30 y 7 días antes), por parámetro: los de STARTUPS, no escritos a mano.
      expect(t.fin).toContain("{primero}");
      expect(t.fin).toContain("{ultimo}");
      expect(t.fin).not.toMatch(/\b(30|7)\b/);
      for (const parte of [c.html, c.texto]) expect(parte).toMatch(/\b30\b[^.]*\b7\b/);
      expect(c.texto).toContain(t.yaPagan);
      expect(c.html).toContain(`lang="${idioma}"`);
      // El botón lleva el enlace (escapado en el atributo) y el texto plano, entero.
      expect(c.html).toContain(`href="${ENLACE}"`);
      expect(c.texto).toContain(`${t.boton}:\n${ENLACE}`);
      expect(c.texto.startsWith(t.titulo)).toBe(true);
      expect(Buffer.byteLength(c.html)).toBeLessThan(30 * 1024);
    });
  }

  it("el nombre de la empresa lo escribe un tercero: escapado y sin nada que se convierta en enlace", () => {
    const c = componerAnoGratis({ ...base, empresa: '<img src=x onerror=alert(1)> visit evil.example "now"', idioma: "en" });
    expect(c.html).not.toContain("<img src=x");
    expect(c.html).not.toContain("evil.example");
    expect(c.html).toContain("&lt;img");
    expect(c.texto).not.toContain("evil.example");
  });

  it("el cuerpo en texto plano, en inglés y en español (la plantilla entera)", () => {
    const en = componerAnoGratis({ ...base, idioma: "en" }).texto.split("\n—\n")[0];
    expect(en).toBe(
      [
        "Your free year of UnTwice Cloud Team",
        "",
        "Acme S.L. is in UnTwice for Startups: 12 months of Cloud Team with 10 seats, free. You pay €0 today.",
        "",
        "How to activate it, step by step:",
        "1. Press the button below.",
        "2. Sign in to UnTwice, or create your account, with this same email address. If we ask you to confirm it, open the confirmation email and then open this link again.",
        "3. On your Account page, press the button to activate your free Team year. If your company already has an UnTwice organization, only its owner can do this.",
        "4. On the Stripe page, enter your billing address and a debit or credit card to verify your company. You pay €0 today.",
        "5. That's it: Team is active for 12 months.",
        "",
        `Activate my free year:\n${ENLACE}`,
        "",
        "The link is personal to this email address, works once and expires in 14 days.",
        "One free year per company. After 12 months, the Team yearly plan renews automatically at its published price and is charged to that card, unless you cancel before. We'll remind you 30 and 7 days before. You can cancel any time from your Account page, and if you cancel before the 12 months are up, you pay nothing.",
        "Does your organization already have a paid plan? Then this link can't start the free year: write to support@bivelio.com and we'll agree its start with you.",
        "Questions? Write to support@bivelio.com.",
        "If you weren't expecting this email, ignore it: nothing will happen.",
        "",
      ].join("\n"),
    );
    const es = componerAnoGratis({ ...base, idioma: "es" }).texto.split("\n—\n")[0];
    expect(es).toBe(
      [
        "Tu año gratis de UnTwice Cloud Team",
        "",
        "Acme S.L. entra en UnTwice for Startups: 12 meses de Cloud Team con 10 asientos, gratis. Hoy pagas 0 €.",
        "",
        "Cómo activarlo, paso a paso:",
        "1. Pulsa el botón de abajo.",
        "2. Inicia sesión en UnTwice, o crea tu cuenta, con esta misma dirección de correo. Si te pedimos que la confirmes, abre el correo de confirmación y vuelve a abrir este enlace.",
        "3. En tu página de Cuenta, pulsa el botón para activar tu año gratis de Team. Si tu empresa ya tiene una organización en UnTwice, solo puede hacerlo quien tiene el perfil de propietario.",
        "4. En la página de Stripe, escribe tu dirección de facturación y una tarjeta de débito o de crédito para verificar tu empresa. Hoy pagas 0 €.",
        "5. Listo: Team queda activo durante 12 meses.",
        "",
        `Activar mi año gratis:\n${ENLACE}`,
        "",
        "El enlace es personal para esta dirección, sirve una sola vez y caduca en 14 días.",
        "Un año gratis por empresa. A los 12 meses, el plan Team anual se renueva automáticamente a su precio publicado y se cobra en esa tarjeta, salvo que lo canceles antes. Te lo recordaremos 30 y 7 días antes. Puedes cancelarlo cuando quieras desde tu página de Cuenta y, si lo cancelas antes de que pasen los 12 meses, no pagas nada.",
        "¿Tu organización ya tiene un plan de pago? Entonces este enlace no puede empezar el año gratis: escríbenos a support@bivelio.com y acordamos contigo cuándo empieza.",
        "¿Dudas? Escribe a support@bivelio.com.",
        "Si no esperabas este correo, ignóralo: no pasará nada.",
        "",
      ].join("\n"),
    );
  });

  it("el correo dice lo mismo que la activación de #688: tarjeta, 0 € hoy y renovación automática; nunca «sin tarjeta»", () => {
    const en = componerAnoGratis({ ...base, idioma: "en" }).texto;
    expect(en).toMatch(/debit or credit card/);
    expect(en).toMatch(/renews automatically at its published price/);
    expect(en).toMatch(/if you cancel before the 12 months are up, you pay nothing/);
    expect(en).toMatch(/We'll remind you 30 and 7 days before/);
    expect(en).not.toMatch(/no card|without a card|Nothing is charged|payment method/i);
    const es = componerAnoGratis({ ...base, idioma: "es" }).texto;
    expect(es).toMatch(/tarjeta de débito o de crédito/);
    expect(es).toMatch(/se renueva automáticamente/);
    expect(es).toMatch(/Te lo recordaremos 30 y 7 días antes/);
    expect(es).not.toMatch(/no hace falta tarjeta|sin tarjeta|No se cobra nada|método de pago/i);
  });

  // La activación que este correo explica: desde #688 (15447dff) pide tarjeta
  // (`payment_method_collection: always`, solo tarjeta) y se renueva sola. Con
  // main ya fusionado la prueba no se salta nunca: si el checkout dejara de
  // pedir tarjeta, correo y checkout dejarían de decir lo mismo y esto falla.
  const vale = firmarVale(
    { email: "ana@acme.io", socio: "p12", dominio: "acme.io", emisor: "33333333-3333-4333-8333-333333333333" },
    { secreto: "secreto-de-pega-para-las-pruebas-0123456789", ahora: Date.parse("2027-01-04T10:00:00Z") },
  ).contenido;
  const sesion = parametrosDeLaSesion({
    vale,
    price: "price_team_anual",
    orgId: "o",
    userId: "u",
    email: "ana@acme.io",
    trialEnd: Math.floor(Date.parse("2028-01-04T23:59:59Z") / 1000),
    successUrl: "https://app.untwice.com/ok",
    cancelUrl: "https://app.untwice.com/no",
  });
  it("con el checkout de #688 (pide tarjeta), cada idioma del correo habla de la tarjeta en el paso de Stripe", () => {
    expect(sesion.payment_method_collection).toBe("always");
    expect(sesion.payment_method_types).toEqual(["card"]);
    expect(sesion.subscription_data?.metadata).toMatchObject({ programa: STARTUPS.programa, renovacion: "automatica" });
    expect((STARTUPS as Record<string, unknown>).renovacion).toBe("automatica");
    expect(STARTUPS.diasDeAviso).toEqual([30, 7]);
    for (const idioma of IDIOMAS) expect(ANO_GRATIS[idioma].pasos[3].length, idioma).toBeGreaterThan(40);
  });

  it("es el ÚNICO correo de la consola (el OK cubre uno): no hay plantilla de rechazo ni de confirmación", () => {
    expect(Object.keys(textos).sort()).toEqual(["ANO_GRATIS"]);
  });

  it("no recibe el nombre de la comunidad: nada de lo que el correo pinta sale de la base de socios", () => {
    // Las únicas entradas: empresa (la escribe quien solicita), enlace, días, asientos e idioma.
    const c = componerAnoGratis({ ...base, idioma: "en", ...({ comunidad: "NOMBRE-PRIVADO-CENTINELA", nombre: "NOMBRE-PRIVADO-CENTINELA" } as object) });
    expect(c.html + c.texto + c.asunto).not.toContain("NOMBRE-PRIVADO-CENTINELA");
  });
});

describe("mandar: por la cuenta de Resend de la app, con clave de idempotencia y sin lanzar", () => {
  afterEach(() => vi.restoreAllMocks());

  it("sin RESEND_API_KEY no sale nada: `sin_configurar`", async () => {
    const f = vi.spyOn(globalThis, "fetch");
    expect(await enviarCorreoDeStartups({ asunto: "a", html: "b", texto: "c" }, "ana@acme.io", "k", {})).toEqual({ ok: false, motivo: "sin_configurar" });
    expect(f).not.toHaveBeenCalled();
  });

  it("remitente de Savings, respuestas a soporte, el destinatario y la clave de idempotencia", async () => {
    const f = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 200 }));
    const r = await enviarCorreoDeStartups({ asunto: "Asunto", html: "<p>h</p>", texto: "t" }, "ana@acme.io", "bvsala-startups-abc", {
      RESEND_API_KEY: "re_de_pega",
    });
    expect(r).toEqual({ ok: true });
    const [url, init] = f.mock.calls[0]!;
    expect(url).toBe("https://api.resend.com/emails");
    const h = (init as RequestInit).headers as Record<string, string>;
    expect(h["idempotency-key"]).toBe("bvsala-startups-abc");
    const cuerpo = JSON.parse(String((init as RequestInit).body));
    expect(cuerpo).toMatchObject({ from: "UnTwice <no-reply@bivelio.com>", reply_to: "support@bivelio.com", to: ["ana@acme.io"], subject: "Asunto" });
  });

  it("un fallo de Resend o de red es un resultado, no una excepción", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response("{}", { status: 429 }));
    expect(await enviarCorreoDeStartups({ asunto: "a", html: "b", texto: "c" }, "a@b.io", "k", { RESEND_API_KEY: "x" })).toEqual({ ok: false, motivo: "resend_429" });
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(Object.assign(new Error("t"), { name: "TimeoutError" }));
    expect(await enviarCorreoDeStartups({ asunto: "a", html: "b", texto: "c" }, "a@b.io", "k", { RESEND_API_KEY: "x" })).toEqual({ ok: false, motivo: "TimeoutError" });
  });
});
