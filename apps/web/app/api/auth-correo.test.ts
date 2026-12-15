import { createHmac } from "node:crypto";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

import { olvidarLimitesDeAlerta } from "@/lib/observabilidad/alerta";

/**
 * LA RUTA DEL HOOK DE PUNTA A PUNTA: firma → producto/idioma → Resend.
 *
 * Lo innegociable: sin firma válida NO se manda nada (401 antes de tocar el
 * cuerpo), y si Resend falla la respuesta es 5xx — GoTrue debe enterarse de
 * que el correo no salió, porque un 200 hueco deja a alguien esperando un
 * correo que no existe.
 */

const SECRETO_CRUDO = Buffer.from("secreto-de-la-ruta-de-pruebas").toString("base64");

let resendLlamadas: { to: string[]; subject: string; html: string; text: string }[] = [];
/** Las cabeceras de cada llamada a Resend, en el mismo orden que resendLlamadas. */
let resendCabeceras: Headers[] = [];
let resendFalla = false;
/** Para fallos sueltos: el estado HTTP de la llamada i (0, 1…), o un Error si «se cae la red». */
let respuestaDe: ((i: number) => number | Error | undefined) | null = null;

function firmar(cuerpo: string, crudo: string = SECRETO_CRUDO): Headers {
  const id = "msg_route_1";
  const ts = String(Math.floor(Date.now() / 1000));
  const firma = createHmac("sha256", Buffer.from(crudo, "base64"))
    .update(`${id}.${ts}.${cuerpo}`)
    .digest("base64");
  return new Headers({
    "webhook-id": id,
    "webhook-timestamp": ts,
    "webhook-signature": `v1,${firma}`,
    "content-type": "application/json",
  });
}

function peticion(cuerpo: string, cabeceras?: Headers): Request {
  return new Request("https://savings.bivelio.com/api/auth/correo", {
    method: "POST",
    headers: cabeceras ?? firmar(cuerpo),
    body: cuerpo,
  });
}

const CARGA = JSON.stringify({
  user: { email: "alguien@empresa.com" },
  email_data: {
    token_hash: "th_ruta",
    redirect_to: "https://savings.bivelio.com/auth/callback?next=/de/dashboard",
    email_action_type: "signup",
    site_url: "https://app.bivelio.com",
  },
});

beforeEach(() => {
  // El límite de las alertas (una por clave y ventana) vive en el módulo: cada prueba empieza de cero.
  olvidarLimitesDeAlerta();
  resendLlamadas = [];
  resendCabeceras = [];
  resendFalla = false;
  respuestaDe = null;
  process.env.SUPABASE_SEND_EMAIL_HOOK_SECRET = `v1,whsec_${SECRETO_CRUDO}`;
  process.env.RESEND_API_KEY = "re_prueba";
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: RequestInit) => {
      const cuerpo = JSON.parse(String(init?.body)) as { to: string[]; subject: string; html: string; text: string };
      const i = resendLlamadas.length;
      resendLlamadas.push(cuerpo);
      resendCabeceras.push(new Headers(init?.headers));
      const r = respuestaDe?.(i);
      if (r instanceof Error) throw r;
      return new Response(resendFalla ? "{}" : "{}", { status: r ?? (resendFalla ? 500 : 200) });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.SUPABASE_SEND_EMAIL_HOOK_SECRET;
  delete process.env.BVSALA_CORREO_CALLBACK_PRIVACY;
  delete process.env.BVSALA_CORREO_SIN_PRIVACY;
  delete process.env.BVSALA_CORREO_REMITENTE;
  delete process.env.BVSALA_CORREO_RESPONDER_A;
});

/** Una carga de alta con el redirect (y el site_url) que se quiera probar. */
function cargaCon(redirectTo: string, siteUrl = "https://app.bivelio.com"): string {
  return JSON.stringify({
    user: { email: "persona@ejemplo.com" },
    email_data: {
      token_hash: "th_ruta",
      redirect_to: redirectTo,
      email_action_type: "signup",
      site_url: siteUrl,
    },
  });
}

describe("POST /api/auth/correo", () => {
  it("con firma válida manda el correo del producto y del idioma del redirect", async () => {
    const { POST } = await import("./auth/correo/route");
    const res = await POST(peticion(CARGA));
    expect(res.status).toBe(200);
    expect(resendLlamadas).toHaveLength(1);
    expect(resendLlamadas[0]!.to).toEqual(["alguien@empresa.com"]);
    // Alemán (el next=/de/…) y con el enlace bien construido: & tras la query.
    // CARGA es de Savings: desde el 10-12-2026, la copy de UnTwice (de «du»).
    expect(resendLlamadas[0]!.subject).toBe("Bestätige deine E-Mail-Adresse für UnTwice");
    expect(resendLlamadas[0]!.html).toContain("token_hash=th_ruta");
    expect(resendLlamadas[0]!.html).toContain("type=signup");
  });

  it("⛔ sin firma válida: 401 y CERO correos", async () => {
    const { POST } = await import("./auth/correo/route");
    const cab = firmar(CARGA);
    cab.set("webhook-signature", "v1,AAAA");
    const res = await POST(peticion(CARGA, cab));
    expect(res.status).toBe(401);
    expect(resendLlamadas).toHaveLength(0);
  });

  it("⛔ si Resend falla, la respuesta es 500 — GoTrue debe saber que no salió", async () => {
    resendFalla = true;
    const { POST } = await import("./auth/correo/route");
    const res = await POST(peticion(CARGA));
    expect(res.status).toBe(500);
  });

  it("un alta en shield.bivelio.com sale como BiVelio Shield y con el enlace a shield", async () => {
    const { POST } = await import("./auth/correo/route");
    const res = await POST(peticion(cargaCon("https://shield.bivelio.com/auth/callback?next=/it/dashboard")));
    expect(res.status).toBe(200);
    const c = resendLlamadas[0]!;
    expect(c.subject).toContain("Confermi"); // italiano, por el next=/it/…
    expect(c.html).toContain("BiVelio Shield");
    expect(c.html).toContain("https://shield.bivelio.com/auth/callback?next=%2Fit%2Fdashboard&amp;token_hash=th_ruta&amp;type=signup");
    expect(c.html).not.toContain("#070B14"); // NO la carcasa oscura de GPOS
    expect(c.html).not.toContain("app.bivelio.com");
    expect(c.text.endsWith("BiVelio Shield · shield.bivelio.com")).toBe(true);
  });

  it("un alta en privacy.bivelio.com sale igual que siempre", async () => {
    const { POST } = await import("./auth/correo/route");
    const res = await POST(peticion(cargaCon("https://privacy.bivelio.com/auth/callback?next=/es/dashboard")));
    expect(res.status).toBe(200);
    const c = resendLlamadas[0]!;
    expect(c.html).toContain("BY BIVELIO");
    expect(c.html).toContain("https://privacy.bivelio.com/auth/callback?next=%2Fes%2Fdashboard&amp;token_hash=th_ruta");
    expect(c.html).not.toContain("Shield");
    expect(c.text.endsWith("BiVelio · privacy.bivelio.com")).toBe(true);
  });

  it("un dominio desconocido sigue saliendo como GPOS, como hasta hoy", async () => {
    const { POST } = await import("./auth/correo/route");
    const res = await POST(peticion(cargaCon("https://desconocido.example/auth/callback")));
    expect(res.status).toBe(200);
    expect(resendLlamadas[0]!.html).toContain("#070B14");
    expect(resendLlamadas[0]!.html).not.toContain("Shield");
  });

  it("el interruptor: con la variable a shield, un redirect de privacy roto cae en shield", async () => {
    // «privacy.bivelio.com/…» sin esquema: es privacy, pero no es una URL.
    const roto = cargaCon("privacy.bivelio.com/auth/callback");
    const { POST } = await import("./auth/correo/route");

    await POST(peticion(roto));
    expect(resendLlamadas[0]!.html).toContain("https://privacy.bivelio.com/auth/callback?token_hash=th_ruta");
    expect(resendLlamadas[0]!.html).not.toContain("Shield");

    process.env.BVSALA_CORREO_CALLBACK_PRIVACY = "https://shield.bivelio.com/auth/callback";
    await POST(peticion(roto));
    expect(resendLlamadas[1]!.html).toContain("https://shield.bivelio.com/auth/callback?token_hash=th_ruta");
    expect(resendLlamadas[1]!.html).toContain("BiVelio Shield");
  });

  it("sin secreto configurado responde 501, no 401", async () => {
    delete process.env.SUPABASE_SEND_EMAIL_HOOK_SECRET;
    const { POST } = await import("./auth/correo/route");
    const res = await POST(peticion(CARGA));
    expect(res.status).toBe(501);
    expect(resendLlamadas).toHaveLength(0);
  });
});

/**
 * LA INDEPENDENCIA DE PRIVACY (docs/RUNBOOK-INDEPENDENCIA-DE-PRIVACY.md). Dos
 * cosas nuevas en esta ruta, las dos APAGADAS por defecto: dejar de mandar los
 * correos de Privacy/Shield (`BVSALA_CORREO_SIN_PRIVACY=1`) y el remitente
 * configurable (`BVSALA_CORREO_REMITENTE` / `BVSALA_CORREO_RESPONDER_A`).
 * Apagadas, la ruta hace exactamente lo de antes; eso es lo primero que se fija.
 */
describe("POST /api/auth/correo — independencia de Privacy", () => {
  /** Los correos que llegan a la persona (las alertas críticas van a soporte por el mismo fetch). */
  const alUsuario = () => resendLlamadas.filter((c) => c.to.includes("persona@ejemplo.com"));
  const cuerpoCompleto = (i: number) => resendLlamadas[i] as unknown as { from: string; reply_to: string };

  it("APAGADO (hoy): privacy y shield salen, con el remitente y el reply_to de siempre", async () => {
    const { POST } = await import("./auth/correo/route");
    for (const r of ["https://privacy.bivelio.com/auth/callback", "https://shield.bivelio.com/auth/callback"]) {
      const res = await POST(peticion(cargaCon(r)));
      expect(res.status, r).toBe(200);
    }
    expect(alUsuario()).toHaveLength(2);
    expect(cuerpoCompleto(0).from).toBe("BiVelio <no-reply@bivelio.com>");
    expect(cuerpoCompleto(0).reply_to).toBe("support@bivelio.com");
  });

  it("solo «1» lo enciende: «0», «true» o vacío dejan todo como siempre", async () => {
    const { POST } = await import("./auth/correo/route");
    for (const v of ["0", "true", "", " "]) {
      process.env.BVSALA_CORREO_SIN_PRIVACY = v;
      const res = await POST(peticion(cargaCon("https://privacy.bivelio.com/auth/callback")));
      expect(res.status, JSON.stringify(v)).toBe(200);
    }
    expect(alUsuario()).toHaveLength(4);
  });

  it("ENCENDIDO: un correo de privacy o de shield NO sale; 422 y alerta crítica a soporte", async () => {
    process.env.BVSALA_CORREO_SIN_PRIVACY = "1";
    const { POST } = await import("./auth/correo/route");
    for (const r of [
      "https://privacy.bivelio.com/auth/callback?next=/es/dashboard",
      "https://shield.bivelio.com/auth/callback",
      "https://bivelio-privacy-gateway-git-rama-x.vercel.app/auth/callback",
    ]) {
      const res = await POST(peticion(cargaCon(r)));
      expect(res.status, r).toBe(422);
    }
    expect(alUsuario()).toHaveLength(0);
    // Cada intento deja una alerta crítica por correo (a support@ por defecto).
    const alertas = resendLlamadas.filter((c) => c.to.includes("support@bivelio.com"));
    expect(alertas).toHaveLength(3);
    expect(alertas[0]!.subject).toContain("Privacy sigue usando este hook");
  });

  it("ENCENDIDO: savings y gpos siguen saliendo igual", async () => {
    process.env.BVSALA_CORREO_SIN_PRIVACY = "1";
    const { POST } = await import("./auth/correo/route");
    expect((await POST(peticion(cargaCon("https://savings.bivelio.com/auth/callback?next=/es/dashboard")))).status).toBe(200);
    expect((await POST(peticion(cargaCon("https://app.bivelio.com/auth/callback")))).status).toBe(200);
    expect(alUsuario()).toHaveLength(2);
  });

  it("el remitente y el reply_to se pueden cambiar; un valor inválido deja los de siempre", async () => {
    const { POST } = await import("./auth/correo/route");
    process.env.BVSALA_CORREO_REMITENTE = "BiVelio Savings <no-reply@correo.savings.bivelio.com>";
    process.env.BVSALA_CORREO_RESPONDER_A = "soporte@savings.bivelio.com";
    await POST(peticion(CARGA));
    expect(cuerpoCompleto(0).from).toBe("BiVelio Savings <no-reply@correo.savings.bivelio.com>");
    expect(cuerpoCompleto(0).reply_to).toBe("soporte@savings.bivelio.com");

    const aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
    process.env.BVSALA_CORREO_REMITENTE = "no-reply@bivelio.com\r\nBcc: x@y.z";
    process.env.BVSALA_CORREO_RESPONDER_A = "esto no es un correo";
    await POST(peticion(CARGA));
    // CARGA es de Savings, que desde el 10-12-2026 sale por defecto como UnTwice.
    expect(cuerpoCompleto(1).from).toBe("UnTwice <no-reply@bivelio.com>");
    expect(cuerpoCompleto(1).reply_to).toBe("support@bivelio.com");
    expect(aviso).toHaveBeenCalled();
    aviso.mockRestore();
  });
});

describe("POST /api/auth/correo — varios secretos (el viejo y el nuevo mientras se cambia el secreto)", () => {
  const OTRO = Buffer.from("secreto-del-proyecto-propio").toString("base64");

  it("con UN secreto (hoy) una firma con otro secreto sigue siendo 401", async () => {
    const { POST } = await import("./auth/correo/route");
    const res = await POST(peticion(CARGA, firmar(CARGA, OTRO)));
    expect(res.status).toBe(401);
    expect(resendLlamadas).toHaveLength(0);
  });

  it("con DOS separados por espacio, vale la firma de cualquiera de los dos; una tercera no", async () => {
    process.env.SUPABASE_SEND_EMAIL_HOOK_SECRET = `v1,whsec_${SECRETO_CRUDO} v1,whsec_${OTRO}`;
    const { POST } = await import("./auth/correo/route");
    expect((await POST(peticion(CARGA, firmar(CARGA)))).status).toBe(200);
    expect((await POST(peticion(CARGA, firmar(CARGA, OTRO)))).status).toBe(200);
    const tercero = Buffer.from("un-tercero").toString("base64");
    expect((await POST(peticion(CARGA, firmar(CARGA, tercero)))).status).toBe(401);
    expect(resendLlamadas).toHaveLength(2);
  });
});

/**
 * EL CAMBIO DE CORREO (email_change), arreglado el 10-12-2026. Antes salía UN
 * correo a `user.email` (la dirección ACTUAL) con `token_hash`, que es el de la
 * NUEVA: con «Secure email change» el cambio no se completaba nunca, y sin él la
 * dirección nueva quedaba confirmada desde el buzón viejo sin haberse probado.
 * Quién recibe qué lo decide enviosDe (lib/correo/auth-hook.ts).
 */
describe("POST /api/auth/correo — cambio de correo (email_change)", () => {
  const ACTUAL = "actual@ejemplo.com";
  const NUEVA = "nueva@ejemplo.com";
  /** Todo lo que no puede aparecer en un log ni en una alerta. */
  const SENSIBLE = [ACTUAL, NUEVA, "111111", "222222", "333333", "th_de_la_nueva", "th_de_la_actual"];
  const SAVINGS = "https://savings.bivelio.com/auth/callback?next=/es/dashboard";
  const SHIELD = "https://shield.bivelio.com/auth/callback?next=/es/dashboard";
  const GPOS = "https://app.bivelio.com/auth/callback";

  /** La carga tal como la manda GoTrue (ver enviosDe): con o sin «Secure email change». */
  function cambio(redirect: string, seguro: boolean, user: Record<string, string> = { email: ACTUAL, new_email: NUEVA }): string {
    return JSON.stringify({
      user,
      email_data: seguro
        ? {
            token: "111111",
            token_hash: "th_de_la_nueva",
            token_new: "222222",
            token_hash_new: "th_de_la_actual",
            redirect_to: redirect,
            email_action_type: "email_change",
            site_url: "https://app.bivelio.com",
          }
        : {
            token: "333333",
            token_hash: "th_de_la_nueva",
            redirect_to: redirect,
            email_action_type: "email_change",
            site_url: "https://app.bivelio.com",
          },
    });
  }

  const alUsuario = () => resendLlamadas.filter((c) => c.to.includes(ACTUAL) || c.to.includes(NUEVA));

  it.each([
    ["savings", SAVINGS, "Confirma el cambio de correo en UnTwice"],
    ["shield", SHIELD, "Acción pendiente en su cuenta de BiVelio"],
    ["gpos", GPOS, "Acción pendiente en su cuenta de BiVelio"],
  ])("Secure email change ACTIVADO (%s): dos correos, primero la nueva, cada uno con SU enlace", async (_p, redirect, asunto) => {
    const { POST } = await import("./auth/correo/route");
    const res = await POST(peticion(cambio(redirect, true)));
    expect(res.status).toBe(200);
    expect(resendLlamadas).toHaveLength(2);
    const [aLaNueva, aLaActual] = resendLlamadas as [(typeof resendLlamadas)[0], (typeof resendLlamadas)[0]];

    expect(aLaNueva.to).toEqual([NUEVA]);
    expect(aLaNueva.text).toContain("token_hash=th_de_la_nueva&type=email_change");
    expect(aLaNueva.html).toContain("token_hash=th_de_la_nueva&amp;type=email_change");
    expect(aLaActual.to).toEqual([ACTUAL]);
    expect(aLaActual.text).toContain("token_hash=th_de_la_actual&type=email_change");
    expect(aLaActual.html).toContain("token_hash=th_de_la_actual&amp;type=email_change");

    // ⛔ token_hash_new nunca va a la nueva, ni token_hash a la actual.
    expect(`${aLaNueva.html}${aLaNueva.text}`).not.toContain("th_de_la_actual");
    expect(`${aLaActual.html}${aLaActual.text}`).not.toContain("th_de_la_nueva");

    // La misma plantilla y la misma copy en los dos: solo cambia el enlace.
    expect(aLaNueva.subject).toBe(asunto);
    expect(aLaActual.subject).toBe(asunto);
    expect(aLaActual.html.split("th_de_la_actual").join("th_de_la_nueva")).toBe(aLaNueva.html);
    expect(aLaActual.text.split("th_de_la_actual").join("th_de_la_nueva")).toBe(aLaNueva.text);

    // La clave solo evita que una REPETICIÓN de esta misma petición firmada (mismo
    // webhook-id, dentro de los 5 minutos de tolerancia de la firma) vuelva a
    // mandar los correos. No deduplica los reintentos de GoTrue: cada intento
    // lleva un webhook-id nuevo, y GoTrue no reintenta ante nuestro 500.
    expect(resendCabeceras[0]!.get("idempotency-key")).toBe("msg_route_1:nuevo");
    expect(resendCabeceras[1]!.get("idempotency-key")).toBe("msg_route_1:actual");
  });

  it.each([
    ["savings", SAVINGS],
    ["shield", SHIELD],
    ["gpos", GPOS],
  ])("Secure email change DESACTIVADO (%s): un solo correo, a la NUEVA", async (_p, redirect) => {
    const { POST } = await import("./auth/correo/route");
    const res = await POST(peticion(cambio(redirect, false)));
    expect(res.status).toBe(200);
    expect(resendLlamadas).toHaveLength(1);
    expect(resendLlamadas[0]!.to).toEqual([NUEVA]);
    expect(resendLlamadas[0]!.text).toContain("token_hash=th_de_la_nueva&type=email_change");
    expect(resendCabeceras[0]!.get("idempotency-key")).toBe("msg_route_1:nuevo");
  });

  it("⛔ sin user.new_email: 400 y CERO correos — nunca cae en user.email", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { POST } = await import("./auth/correo/route");
    for (const seguro of [true, false]) {
      expect((await POST(peticion(cambio(SAVINGS, seguro, { email: ACTUAL })))).status, String(seguro)).toBe(400);
      expect((await POST(peticion(cambio(SHIELD, seguro, { email: ACTUAL, new_email: "" })))).status, String(seguro)).toBe(400);
    }
    // Con Secure email change y sin la actual, tampoco: el cambio no podría completarse.
    expect((await POST(peticion(cambio(GPOS, true, { new_email: NUEVA })))).status).toBe(400);
    expect(resendLlamadas).toHaveLength(0);
    error.mockRestore();
  });

  it("los correos del cambio salen A LA VEZ: GoTrue le da al hook entero 5 s", async () => {
    let enVuelo = 0;
    let maximo = 0;
    const empezados: string[][] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        empezados.push((JSON.parse(String(init?.body)) as { to: string[] }).to);
        enVuelo += 1;
        maximo = Math.max(maximo, enVuelo);
        await new Promise((r) => setTimeout(r, 20));
        enVuelo -= 1;
        return new Response("{}", { status: 200 });
      }),
    );
    const { POST } = await import("./auth/correo/route");
    expect((await POST(peticion(cambio(SAVINGS, true)))).status).toBe(200);
    expect(maximo).toBe(2);
    // El orden en que arrancan sigue siendo el del array: primero la nueva.
    expect(empezados).toEqual([[NUEVA], [ACTUAL]]);
  });

  it.each([
    // Desde el 15-12-2026, una RESPUESTA de error de Resend (cualquier código) es crítica; un corte de red, aviso.
    ["falla la nueva", (i: number) => (i === 0 ? 422 : undefined), ["nuevo"], "critico"],
    ["falla la actual", (i: number) => (i === 1 ? 500 : undefined), ["actual"], "critico"],
    ["fallan las dos", (i: number) => (i <= 1 ? 500 : undefined), ["nuevo", "actual"], "critico"],
    ["se cae la red en la actual", (i: number) => (i === 1 ? new TypeError("fetch failed") : undefined), ["actual"], "aviso"],
  ] as const)("⛔ %s: se intentan LAS DOS, 500, y la alerta dice qué mitad falló", async (_caso, falla, mitades, nivel) => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
    respuestaDe = falla;
    const { POST } = await import("./auth/correo/route");
    const res = await POST(peticion(cambio(SHIELD, true)));
    expect(res.status).toBe(500);
    // Las dos al usuario; con una crítica, la alerta a soporte va por el mismo fetch, detrás.
    expect(resendLlamadas.filter((c) => !c.to.includes("support@bivelio.com")).map((c) => c.to)).toEqual([[NUEVA], [ACTUAL]]);

    const espia = nivel === "critico" ? error : aviso;
    const alertas = espia.mock.calls.map((a) => String(a[0])).filter((l) => l.startsWith("[bv-sala:ALERTA]"));
    expect(alertas).toHaveLength(1);
    expect(alertas[0]).toContain(`[bv-sala:ALERTA][${nivel}]`);
    expect(alertas[0]).toContain("el cambio de correo no salió entero");
    for (const papel of ["nuevo", "actual"] as const) {
      if ((mitades as readonly string[]).includes(papel)) expect(alertas[0]).toContain(`email_change/${papel}`);
      else expect(alertas[0]).not.toContain(`email_change/${papel}`);
    }
    const detalle = espia.mock.calls.find((a) => String(a[0]).startsWith("[bv-sala:ALERTA]"))![1] as {
      fallidos: { papel: string }[];
      enviados: string[];
    };
    expect(detalle.fallidos.map((f) => f.papel)).toEqual(mitades);
    expect(detalle.enviados).toEqual(["nuevo", "actual"].filter((p) => !(mitades as readonly string[]).includes(p)));
    error.mockRestore();
    aviso.mockRestore();
  });

  it("⛔ las demás acciones fallan como siempre: un solo intento, el mismo log y la misma alerta", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { POST } = await import("./auth/correo/route");

    resendFalla = true;
    expect((await POST(peticion(CARGA))).status).toBe(500);
    // Un solo intento al usuario; la segunda llamada es la alerta CRÍTICA a soporte (15-12-2026: un 500 de Resend ya no es «aviso»).
    expect(resendLlamadas.filter((c) => !c.to.includes("support@bivelio.com"))).toHaveLength(1);
    expect(resendLlamadas.filter((c) => c.to.includes("support@bivelio.com"))).toHaveLength(1);
    expect(error).toHaveBeenCalledWith("[auth/correo] Resend devolvió 500 para signup (savings/de)");
    expect(error).toHaveBeenCalledWith("[bv-sala:ALERTA][critico] auth/correo: Resend devolvió 500 (signup) — ¿Resend caído?", {
      accion: "signup",
      producto: "savings",
      idioma: "de",
      status: 500,
    });

    resendFalla = false;
    resendLlamadas = [];
    respuestaDe = () => new TypeError("fetch failed");
    expect((await POST(peticion(CARGA))).status).toBe(500);
    expect(resendLlamadas).toHaveLength(1);
    expect(error).toHaveBeenCalledWith("[auth/correo] envío falló:", "TypeError");
    expect(aviso).toHaveBeenCalledWith("[bv-sala:ALERTA][aviso] auth/correo: envío a Resend falló (red/timeout)", {
      accion: "signup",
      producto: "savings",
      error: "TypeError",
    });
    error.mockRestore();
    aviso.mockRestore();
  });

  it("con BVSALA_CORREO_SIN_PRIVACY=1, un cambio de correo de Privacy/Shield hace lo mismo que un alta: 422, alerta y CERO correos", async () => {
    process.env.BVSALA_CORREO_SIN_PRIVACY = "1";
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { POST } = await import("./auth/correo/route");
    const alta = await POST(peticion(cargaCon("https://shield.bivelio.com/auth/callback?next=/es/dashboard")));
    const asuntoDelAlta = resendLlamadas.at(-1)!.subject;
    for (const r of [SHIELD, "https://privacy.bivelio.com/auth/callback?next=/es/dashboard"]) {
      for (const seguro of [true, false]) {
        const res = await POST(peticion(cambio(r, seguro)));
        expect(res.status, `${r} ${seguro}`).toBe(alta.status);
        expect(res.status).toBe(422);
      }
    }
    expect(alUsuario()).toHaveLength(0);
    const alertas = resendLlamadas.filter((c) => c.to.includes("support@bivelio.com"));
    expect(alertas).toHaveLength(5); // la del alta y las cuatro del cambio
    for (const a of alertas) expect(a.subject).toBe(asuntoDelAlta);
    error.mockRestore();
  });

  it("⛔ ni las direcciones ni los tokens aparecen en un log ni en una alerta", async () => {
    const espias = (["error", "warn", "log", "info", "debug"] as const).map((m) =>
      vi.spyOn(console, m).mockImplementation(() => {}),
    );
    const { POST } = await import("./auth/correo/route");

    respuestaDe = (i) => (i === 1 ? 500 : undefined); // falla la actual
    expect((await POST(peticion(cambio(SAVINGS, true)))).status).toBe(500);
    resendLlamadas = [];
    respuestaDe = (i) => (i === 0 ? 429 : undefined); // tope de Resend: alerta crítica por correo
    expect((await POST(peticion(cambio(SHIELD, true)))).status).toBe(500);
    const alertaDel429 = resendLlamadas.filter((c) => c.to.includes("support@bivelio.com"));
    expect(alertaDel429).toHaveLength(1);
    resendLlamadas = [];
    respuestaDe = (i) => (i === 1 ? new TypeError("fetch failed") : undefined); // se cae la red
    expect((await POST(peticion(cambio(GPOS, true)))).status).toBe(500);
    respuestaDe = null;
    expect((await POST(peticion(cambio(SAVINGS, true, { email: ACTUAL })))).status).toBe(400);
    process.env.BVSALA_CORREO_SIN_PRIVACY = "1";
    expect((await POST(peticion(cambio(SHIELD, false)))).status).toBe(422);
    const alertaDePrivacy = resendLlamadas.filter((c) => c.to.includes("support@bivelio.com"));
    delete process.env.BVSALA_CORREO_SIN_PRIVACY;
    delete process.env.RESEND_API_KEY;
    expect((await POST(peticion(cambio(SAVINGS, false)))).status).toBe(500);

    const registrado = espias
      .flatMap((s) => s.mock.calls)
      .map((args) => args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" "))
      .join("\n");
    // Se ha registrado algo, y dice QUÉ mitad falló…
    expect(registrado).toContain("email_change/actual");
    expect(registrado).toContain("email_change/nuevo");
    // …pero ni una dirección ni un token, tampoco en el cuerpo de las alertas por correo.
    const alertas = [...alertaDel429, ...alertaDePrivacy].map((c) => `${c.subject}${c.html}`).join("\n");
    expect(alertas).not.toBe("");
    for (const s of SENSIBLE) {
      expect(registrado, s).not.toContain(s);
      expect(alertas, s).not.toContain(s);
    }
    for (const s of espias) s.mockRestore();
  });

  it("⛔ las demás acciones: la petición a Resend de siempre, sin Idempotency-Key", async () => {
    const { POST } = await import("./auth/correo/route");
    // Aunque haya un cambio de correo a medias (new_email en la carga).
    const conPendiente = JSON.stringify({ ...JSON.parse(CARGA), user: { email: "alguien@empresa.com", new_email: NUEVA } });
    for (const c of [CARGA, conPendiente]) {
      expect((await POST(peticion(c))).status).toBe(200);
    }
    expect(resendLlamadas.map((c) => c.to)).toEqual([["alguien@empresa.com"], ["alguien@empresa.com"]]);
    expect(resendLlamadas[1]).toEqual(resendLlamadas[0]);
    for (const cab of resendCabeceras) {
      expect([...cab.keys()]).toEqual(["authorization", "content-type"]);
    }
  });
});
