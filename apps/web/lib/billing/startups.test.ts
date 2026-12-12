import { createHash, createHmac } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  PRUEBA_MAXIMA_S,
  PRUEBA_MINIMA_S,
  STARTUPS,
  busquedasDeUnSoloUso,
  choqueDeIdempotencia,
  claveDeIdempotencia,
  configuracionDelPortalStartups,
  correoDelDominio,
  emisoresDeStartups,
  enElAnoGratis,
  esEmisorDeStartups,
  estadoDelValeEnCuenta,
  falloAlEmitir,
  finDelAnoGratis,
  firmarVale,
  huellaDelCorreo,
  lineasDelCargoDePrueba,
  normalizarDominio,
  parametrosDeLaSesion,
  programaAprovisionado,
  secretoDeStartups,
  startupsEncendido,
  valeAnulado,
  valesAnulados,
  verificarVale,
} from "./startups";
import { quitarValeDeLaBarra, urlSinVale } from "./startups-barra";

/**
 * UNTWICE FOR STARTUPS · LAS REGLAS PURAS (lib/billing/startups.ts).
 *
 * El vale es lo único que separa «un año de Team gratis» de «cualquiera con una
 * URL»: se prueba que una firma tocada, un vale caducado, uno de otro correo o
 * uno que dura más de lo que este código emite no valen; que el correo no viaja
 * (solo su HMAC); y que la fecha del final y los parámetros de Checkout son
 * exactamente los que se pactaron. Sin red y sin claves: el secreto es de pega.
 */

const SECRETO = "s".repeat(40);
const OTRO_SECRETO = "t".repeat(40);
const EMISOR = "11111111-2222-4333-8444-555555555555";
const AHORA = Date.parse("2027-01-04T10:00:00Z");
const DIA = 24 * 3600 * 1000;
const DATOS = { email: "Ana@Acme.io", socio: "p01", dominio: "acme.io", emisor: EMISOR };

const entorno = (o: Record<string, string> = {}) => ({
  BVSALA_STARTUPS: "1",
  BVSALA_STARTUPS_SECRETO: SECRETO,
  BVSALA_STARTUPS_EMISORES: "ceo@example.com",
  STRIPE_PORTAL_CONFIGURATION_ID_STARTUPS: "bpc_startups",
  ...o,
});

/** Firma a mano un contenido cualquiera con el formato del vale: para probar lo que ESTE código no emitiría. */
function firmarAMano(contenido: Record<string, unknown>, secreto = SECRETO): string {
  const cuerpo = Buffer.from(JSON.stringify(contenido)).toString("base64url");
  const clave = createHmac("sha256", secreto).update("bvsala-startups/v1/firma").digest();
  return `v1.${cuerpo}.${createHmac("sha256", clave).update(`v1.${cuerpo}`).digest("base64url")}`;
}
const cuerpoDe = (vale: string) => JSON.parse(Buffer.from(vale.split(".")[1]!, "base64url").toString("utf8")) as Record<string, unknown>;

describe("el interruptor y las variables", () => {
  it("APAGADO por defecto: solo BVSALA_STARTUPS=1 lo enciende", () => {
    expect(startupsEncendido({})).toBe(false);
    for (const v of ["", "0", "true", "yes", "on", "2"]) expect(startupsEncendido({ BVSALA_STARTUPS: v }), v).toBe(false);
    expect(startupsEncendido({ BVSALA_STARTUPS: "1" })).toBe(true);
    expect(startupsEncendido({ BVSALA_STARTUPS: " 1 " })).toBe(true);
  });

  it("sin secreto, o con uno corto, no hay secreto (fallo cerrado)", () => {
    expect(secretoDeStartups({})).toBeNull();
    expect(secretoDeStartups({ BVSALA_STARTUPS_SECRETO: "corto" })).toBeNull();
    expect(secretoDeStartups({ BVSALA_STARTUPS_SECRETO: SECRETO })).toBe(SECRETO);
  });

  it("⛔ emisores: SU lista, nunca LICENSE_ISSUER_EMAILS; vacía = nadie; y con el programa apagado, nadie", () => {
    expect(emisoresDeStartups({ BVSALA_STARTUPS_EMISORES: " CEO@Example.com , ,otra@example.com" })).toEqual(
      new Set(["ceo@example.com", "otra@example.com"]),
    );
    expect(esEmisorDeStartups("ceo@example.com", entorno())).toBe(true);
    expect(esEmisorDeStartups("CEO@EXAMPLE.COM", entorno())).toBe(true);
    expect(esEmisorDeStartups("piloto@example.com", entorno({ LICENSE_ISSUER_EMAILS: "piloto@example.com" }))).toBe(false);
    expect(esEmisorDeStartups("ceo@example.com", entorno({ BVSALA_STARTUPS_EMISORES: "" }))).toBe(false);
    expect(esEmisorDeStartups("ceo@example.com", entorno({ BVSALA_STARTUPS: "" }))).toBe(false);
    expect(esEmisorDeStartups("", entorno({ BVSALA_STARTUPS_EMISORES: "," }))).toBe(false);
  });

  it("la configuración del portal solo vale con forma de id; aprovisionado = interruptor o portal", () => {
    expect(configuracionDelPortalStartups({ STRIPE_PORTAL_CONFIGURATION_ID_STARTUPS: "bpc_123abc" })).toBe("bpc_123abc");
    expect(configuracionDelPortalStartups({ STRIPE_PORTAL_CONFIGURATION_ID_STARTUPS: "cualquier cosa" })).toBeNull();
    expect(configuracionDelPortalStartups({})).toBeNull();
    expect(programaAprovisionado({})).toBe(false);
    expect(programaAprovisionado({ BVSALA_STARTUPS: "1" })).toBe(true);
    // Apagado el interruptor, los años gratis activos siguen con su portal.
    expect(programaAprovisionado({ STRIPE_PORTAL_CONFIGURATION_ID_STARTUPS: "bpc_123abc" })).toBe(true);
  });
});

describe("el vale: firmar y verificar", () => {
  it("un vale recién firmado vale para su correo (sin distinguir mayúsculas ni espacios)", () => {
    const { vale, valeId, caduca, contenido } = firmarVale(DATOS, { secreto: SECRETO, ahora: AHORA });
    const r = verificarVale(vale, "  ana@acme.IO ", { secreto: SECRETO, ahora: AHORA + DIA });
    expect(r).toEqual({ ok: true, vale: contenido });
    expect(contenido).toMatchObject({ v: 1, p: "p01", d: "acme.io", i: valeId, r: EMISOR, t: AHORA / 1000 });
    expect(caduca - AHORA / 1000).toBe(STARTUPS.diasDeValidez * 24 * 3600);
    expect(vale.length).toBeLessThan(400);
    expect(vale).toMatch(/^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
  });

  it("⛔ el correo NO viaja en el vale, ni un hash simple (reversible con un diccionario): solo su HMAC", () => {
    const { vale } = firmarVale(DATOS, { secreto: SECRETO, ahora: AHORA });
    const crudo = Buffer.from(vale.split(".")[1]!, "base64url").toString("utf8");
    expect(crudo).not.toMatch(/ana|@/i);
    const e = cuerpoDe(vale).e as string;
    expect(e).toBe(huellaDelCorreo(SECRETO, "ana@acme.io"));
    for (const algoritmo of ["sha256", "sha1", "md5"]) {
      expect(e).not.toBe(createHash(algoritmo).update("ana@acme.io").digest("base64url"));
    }
    // Con otro secreto, otra huella: sin el secreto no se puede comprobar un correo.
    expect(huellaDelCorreo(OTRO_SECRETO, "ana@acme.io")).not.toBe(e);
  });

  it("⛔ otro correo: `otro_correo`, también sin correo de sesión", () => {
    const { vale } = firmarVale(DATOS, { secreto: SECRETO, ahora: AHORA });
    expect(verificarVale(vale, "eva@acme.io", { secreto: SECRETO, ahora: AHORA })).toEqual({ ok: false, motivo: "otro_correo" });
    expect(verificarVale(vale, null, { secreto: SECRETO, ahora: AHORA })).toEqual({ ok: false, motivo: "otro_correo" });
  });

  it("⛔ caducidad: vale hasta el último segundo de sus 14 días, no después", () => {
    const { vale, caduca } = firmarVale(DATOS, { secreto: SECRETO, ahora: AHORA });
    expect(verificarVale(vale, DATOS.email, { secreto: SECRETO, ahora: caduca * 1000 - 1000 }).ok).toBe(true);
    expect(verificarVale(vale, DATOS.email, { secreto: SECRETO, ahora: caduca * 1000 })).toEqual({ ok: false, motivo: "caducado" });
    expect(verificarVale(vale, DATOS.email, { secreto: SECRETO, ahora: AHORA + 30 * DIA })).toEqual({ ok: false, motivo: "caducado" });
  });

  it("⛔ manipulado: cualquier cambio en el cuerpo, la firma o el secreto es `invalido`", () => {
    const { vale } = firmarVale(DATOS, { secreto: SECRETO, ahora: AHORA });
    const [v, cuerpo, firma] = vale.split(".") as [string, string, string];
    const conOtroDominio = Buffer.from(JSON.stringify({ ...cuerpoDe(vale), d: "otra.io" })).toString("base64url");
    const conMasDias = Buffer.from(JSON.stringify({ ...cuerpoDe(vale), x: (cuerpoDe(vale).x as number) + 365 * 86400 })).toString("base64url");
    const otraFirma = firma.slice(0, -1) + (firma.endsWith("A") ? "B" : "A");
    for (const malo of [
      `${v}.${conOtroDominio}.${firma}`,
      `${v}.${conMasDias}.${firma}`,
      `${v}.${cuerpo}.${otraFirma}`,
      `v2.${cuerpo}.${firma}`,
      `${v}.${cuerpo}`,
      `${v}.${cuerpo}.${firma}.extra`,
      `${v}.${cuerpo}.`,
      vale.slice(0, -5),
      "",
      "x".repeat(5000),
      "v1.%%%.%%%",
    ]) {
      expect(verificarVale(malo, DATOS.email, { secreto: SECRETO, ahora: AHORA }), malo.slice(0, 40)).toEqual({ ok: false, motivo: "invalido" });
    }
    expect(verificarVale(vale, DATOS.email, { secreto: OTRO_SECRETO, ahora: AHORA })).toEqual({ ok: false, motivo: "invalido" });
    expect(verificarVale(undefined, DATOS.email, { secreto: SECRETO, ahora: AHORA })).toEqual({ ok: false, motivo: "invalido" });
  });

  it("⛔ bien firmado pero imposible con este código (dura más de 14 días, viene del futuro o sin forma): `invalido`", () => {
    const base = cuerpoDe(firmarVale(DATOS, { secreto: SECRETO, ahora: AHORA }).vale);
    const t = AHORA / 1000;
    for (const contenido of [
      { ...base, x: t + 400 * 86400 },
      { ...base, t: t + 3600, x: t + 3600 + 86400 },
      { ...base, x: t },
      { ...base, p: "Programa de alguien" },
      { ...base, d: "https://acme.io" },
      { ...base, r: "no-es-un-uuid" },
      { ...base, v: 2 },
      { ...base, e: "corta" },
    ]) {
      expect(verificarVale(firmarAMano(contenido), DATOS.email, { secreto: SECRETO, ahora: AHORA }), JSON.stringify(contenido).slice(0, 60)).toEqual({
        ok: false,
        motivo: "invalido",
      });
    }
    // Y el control: el mismo contenido sin tocar, firmado a mano, sí vale (el formato de la prueba es el de verdad).
    expect(verificarVale(firmarAMano(base), DATOS.email, { secreto: SECRETO, ahora: AHORA }).ok).toBe(true);
  });

  it("dos vales para la misma empresa tienen ids distintos; el id se puede fijar", () => {
    const a = firmarVale(DATOS, { secreto: SECRETO, ahora: AHORA });
    const b = firmarVale(DATOS, { secreto: SECRETO, ahora: AHORA });
    expect(a.valeId).not.toBe(b.valeId);
    expect(firmarVale(DATOS, { secreto: SECRETO, ahora: AHORA, valeId: "id_fijo_de_prueba_0001" }).valeId).toBe("id_fijo_de_prueba_0001");
  });

  it("los datos para emitir: correo, código opaco (nunca un nombre), dominio y emisor", () => {
    expect(falloAlEmitir(DATOS)).toBeNull();
    expect(falloAlEmitir({ ...DATOS, email: "no-es-un-correo" })).toBe("correo");
    expect(falloAlEmitir({ ...DATOS, socio: "Nombre Del Socio" })).toBe("socio");
    expect(falloAlEmitir({ ...DATOS, socio: "p1" })).toBe("socio");
    expect(falloAlEmitir({ ...DATOS, dominio: "localhost" })).toBe("dominio");
    expect(falloAlEmitir({ ...DATOS, emisor: "ceo" })).toBe("emisor");
    expect(() => firmarVale({ ...DATOS, socio: "x" }, { secreto: SECRETO, ahora: AHORA })).toThrow();
  });

  it("⛔ anular un enlace: por su `vale_id` o, todos los de un emisor, por su id de usuario (sin tocar el secreto)", () => {
    const { contenido } = firmarVale(DATOS, { secreto: SECRETO, ahora: AHORA, valeId: "vale_id_de_prueba_0001" });
    expect(valeAnulado(contenido, {})).toBe(false);
    expect(valeAnulado(contenido, { BVSALA_STARTUPS_VALES_ANULADOS: "" })).toBe(false);
    expect(valeAnulado(contenido, { BVSALA_STARTUPS_VALES_ANULADOS: "otro_vale_id_de_prueba_9" })).toBe(false);
    expect(valeAnulado(contenido, { BVSALA_STARTUPS_VALES_ANULADOS: " otro_vale_id_de_prueba_9 , vale_id_de_prueba_0001 " })).toBe(true);
    // El emisor, en mayúsculas o minúsculas: anula todo lo que emitió.
    expect(valeAnulado(contenido, { BVSALA_STARTUPS_VALES_ANULADOS: EMISOR.toUpperCase() })).toBe(true);
    // El vale_id distingue mayúsculas (es base64url): otro id no anula este.
    expect(valeAnulado(contenido, { BVSALA_STARTUPS_VALES_ANULADOS: "VALE_ID_DE_PRUEBA_0001" })).toBe(false);
    expect(valesAnulados({ BVSALA_STARTUPS_VALES_ANULADOS: "a, ,b," })).toEqual(new Set(["a", "b"]));
  });

  it("D9: el correo, del dominio de la empresa o de un subdominio suyo", () => {
    expect(correoDelDominio("Ana@Acme.io", "acme.io")).toBe(true);
    expect(correoDelDominio("ana@eu.acme.io", "acme.io")).toBe(true);
    expect(correoDelDominio("ana@acme.co", "acme.com")).toBe(false);
    expect(correoDelDominio("ana@notacme.io", "acme.io")).toBe(false);
    expect(correoDelDominio("ana@gmail.com", "acme.io")).toBe(false);
    expect(correoDelDominio("ana@acme.io", "app.acme.io")).toBe(false);
    expect(correoDelDominio("sin-arroba", "acme.io")).toBe(false);
  });

  it("el dominio se normaliza: www, esquema, ruta, puerto y mayúsculas fuera (la prueba en vivo usa un .invalid)", () => {
    expect(normalizarDominio("https://www.Acme.IO/about?x=1")).toBe("acme.io");
    expect(normalizarDominio("acme.io:443")).toBe("acme.io");
    expect(normalizarDominio("app.acme.co.uk.")).toBe("app.acme.co.uk");
    expect(normalizarDominio("prueba-01.invalid")).toBe("prueba-01.invalid");
    for (const malo of ["", "acme", "acme..io", "-acme.io", "acme.io'", "acme io.com", "a'.b"]) {
      expect(normalizarDominio(malo), malo).toBeNull();
    }
  });
});

describe("el final del año gratis", () => {
  const fin = (iso: string) => new Date(finDelAnoGratis(Date.parse(iso)) * 1000).toISOString();

  it("la MISMA fecha del año siguiente, al final del día (UTC)", () => {
    expect(fin("2027-01-04T10:00:00Z")).toBe("2028-01-04T23:59:59.000Z");
    expect(fin("2027-12-31T23:30:00Z")).toBe("2028-12-31T23:59:59.000Z");
  });

  it("no 365 días: con un 29 de febrero por medio, la misma fecha sigue siendo la misma", () => {
    // 2027-03-01 + 365 días = 2028-02-29: un día menos. La misma fecha es el 1 de marzo.
    expect(fin("2027-03-01T08:00:00Z")).toBe("2028-03-01T23:59:59.000Z");
  });

  it("el 29 de febrero cae en el 28 del año siguiente: nunca más de 12 meses naturales", () => {
    expect(fin("2028-02-29T12:00:00Z")).toBe("2029-02-28T23:59:59.000Z");
  });

  it("siempre dentro de lo que Stripe admite (≥ 48 h, ≤ 730 días)", () => {
    for (let d = Date.parse("2026-12-01T00:00:00Z"); d < Date.parse("2029-01-01T00:00:00Z"); d += 7 * DIA + 3_600_000) {
      const s = finDelAnoGratis(d) - Math.floor(d / 1000);
      expect(s).toBeGreaterThanOrEqual(PRUEBA_MINIMA_S);
      expect(s).toBeLessThanOrEqual(PRUEBA_MAXIMA_S);
    }
    expect(() => finDelAnoGratis(Number.NaN)).toThrow();
  });
});

describe("Stripe: las búsquedas y la sesión", () => {
  const contenido = firmarVale(DATOS, { secreto: SECRETO, ahora: AHORA, valeId: "vale_id_de_prueba_0001" }).contenido;

  it("un solo uso: el mismo vale_id, el mismo dominio o la misma organización dentro del programa, en cualquier estado", () => {
    expect(busquedasDeUnSoloUso(contenido)).toEqual([
      "metadata['vale_id']:'vale_id_de_prueba_0001'",
      "metadata['programa']:'startups' AND metadata['dominio']:'acme.io'",
    ]);
    // Con la organización: también un alta manual del respaldo B (org_id + programa).
    expect(busquedasDeUnSoloUso(contenido, "99999999-9999-4999-8999-999999999999")).toEqual([
      "metadata['vale_id']:'vale_id_de_prueba_0001'",
      "metadata['programa']:'startups' AND metadata['dominio']:'acme.io'",
      "metadata['programa']:'startups' AND metadata['org_id']:'99999999-9999-4999-8999-999999999999'",
    ]);
    expect(() => busquedasDeUnSoloUso({ i: "x' OR '1", d: "acme.io" })).toThrow();
    expect(() => busquedasDeUnSoloUso({ i: "vale_id_de_prueba_0001", d: "acme.io' OR 'x" })).toThrow();
    expect(() => busquedasDeUnSoloUso(contenido, "x' OR '1")).toThrow();
  });

  it("⛔ los parámetros EXACTOS de Checkout: Team anual × 10 fijo, TARJETA SIEMPRE, prueba que se renueva sola, sin descuentos, sin Adaptive Pricing", () => {
    const p = parametrosDeLaSesion({
      vale: contenido,
      price: "price_team_anual",
      orgId: "org-1",
      userId: "user-1",
      email: "ana@acme.io",
      trialEnd: 1_830_000_000,
      successUrl: "https://app.untwice.com/en/dashboard/account?checkout=success",
      cancelUrl: "https://app.untwice.com/en/dashboard/account?checkout=cancelled&programa=startups",
    });
    expect(p).toEqual({
      mode: "subscription",
      line_items: [{ price: "price_team_anual", quantity: 10 }],
      customer_email: "ana@acme.io",
      billing_address_collection: "required",
      tax_id_collection: { enabled: true },
      client_reference_id: "user-1",
      metadata: {
        org_id: "org-1",
        user_id: "user-1",
        email: "ana@acme.io",
        plan: "equipo",
        programa: "startups",
        socio: "p01",
        dominio: "acme.io",
        vale_id: "vale_id_de_prueba_0001",
        emisor: EMISOR,
        renovacion: "automatica",
      },
      subscription_data: {
        metadata: {
          org_id: "org-1",
          user_id: "user-1",
          plan: "equipo",
          programa: "startups",
          socio: "p01",
          dominio: "acme.io",
          vale_id: "vale_id_de_prueba_0001",
          emisor: EMISOR,
          renovacion: "automatica",
        },
        trial_end: 1_830_000_000,
        trial_settings: { end_behavior: { missing_payment_method: "cancel" } },
      },
      payment_method_collection: "always",
      payment_method_types: ["card"],
      adaptive_pricing: { enabled: false },
      success_url: "https://app.untwice.com/en/dashboard/account?checkout=success",
      cancel_url: "https://app.untwice.com/en/dashboard/account?checkout=cancelled&programa=startups",
    });
    expect(p).not.toHaveProperty("discounts");
    expect(p).not.toHaveProperty("allow_promotion_codes");
    expect(p.line_items![0]).not.toHaveProperty("adjustable_quantity");
    expect(STARTUPS.asientos).toBe(10);
    // La decisión del 12-12-2026, una a una: tarjeta siempre (verifica la empresa
    // y deja cobrar la renovación), la red de `missing_payment_method: cancel` si
    // la quitan, y la marca de la renovación automática en los DOS sitios.
    expect(p.payment_method_collection).toBe("always");
    // Y ese método es una TARJETA: sin fijarlo, en euros Checkout ofrece SEPA y
    // el año se activaría con un IBAN (y la renovación saldría por adeudo).
    expect(p.payment_method_types).toEqual(["card"]);
    expect(p).not.toHaveProperty("payment_method_configuration");
    expect(p.subscription_data!.trial_settings).toEqual({ end_behavior: { missing_payment_method: "cancel" } });
    expect((p.metadata as Record<string, string>).renovacion).toBe("automatica");
    expect((p.subscription_data!.metadata as Record<string, string>).renovacion).toBe("automatica");
  });

  it("⛔ el hueco del cargo de prueba (0,50 € devueltos) existe y está VACÍO: pendiente del CEO, hoy no se cobra nada", () => {
    expect(lineasDelCargoDePrueba()).toEqual([]);
    const p = parametrosDeLaSesion({
      vale: contenido,
      price: "price_team_anual",
      orgId: "org-1",
      userId: "user-1",
      email: "ana@acme.io",
      trialEnd: 1_830_000_000,
      successUrl: "s",
      cancelUrl: "c",
    });
    // UNA sola línea: la suscripción. Ningún cargo de pago único.
    expect(p.line_items).toEqual([{ price: "price_team_anual", quantity: 10 }]);
    expect(p).not.toHaveProperty("payment_intent_data");
    expect(p).not.toHaveProperty("invoice_creation");
  });

  it("los avisos de la renovación: 30 y 7 días antes, del primero al último", () => {
    expect(STARTUPS.diasDeAviso).toEqual([30, 7]);
    expect(STARTUPS.renovacion).toBe("automatica");
  });

  it("el idioma de la activación va SOLO a la metadata de la suscripción (el de los avisos de la renovación); uno que no es de la app, no", () => {
    const base = {
      vale: contenido,
      price: "price_team_anual",
      orgId: "org-1",
      userId: "user-1",
      email: "ana@acme.io",
      trialEnd: 1_830_000_000,
      successUrl: "s",
      cancelUrl: "c",
    };
    const sinIdioma = parametrosDeLaSesion(base);
    for (const idioma of ["es", "en", "ca", "fr", "de", "it", "pt", "nl", "pl", "tr", "id", "vi"]) {
      const p = parametrosDeLaSesion({ ...base, idioma });
      expect((p.subscription_data!.metadata as Record<string, string>).idioma, idioma).toBe(idioma);
      // La sesión (y su metadata) no cambia: solo la suscripción lleva el idioma.
      expect(p.metadata).toEqual(sinIdioma.metadata);
      expect({ ...p, subscription_data: { ...p.subscription_data, metadata: sinIdioma.subscription_data!.metadata } }).toEqual(sinIdioma);
    }
    for (const raro of ["../x", "EN", "pt-BR", "ja", ""]) {
      expect(parametrosDeLaSesion({ ...base, idioma: raro }), raro).toEqual(sinIdioma);
    }
    expect(sinIdioma.subscription_data!.metadata).not.toHaveProperty("idioma");
  });

  it("con el cliente de la organización, se reutiliza y se le guardan dirección y nombre", () => {
    const p = parametrosDeLaSesion({
      vale: contenido,
      price: "price_team_anual",
      orgId: "org-1",
      userId: "user-1",
      email: "ana@acme.io",
      customer: "cus_org",
      trialEnd: 1_830_000_000,
      successUrl: "s",
      cancelUrl: "c",
    });
    expect(p.customer).toBe("cus_org");
    expect(p).not.toHaveProperty("customer_email");
    expect(p.customer_update).toEqual({ address: "auto", name: "auto" });
  });

  it("⛔ la clave de idempotencia es SOLO el dominio: ni el vale, ni la organización, ni el idioma, ni el día la cambian", () => {
    const a = claveDeIdempotencia("acme.io");
    expect(a).toBe(claveDeIdempotencia("acme.io"));
    expect(a).not.toBe(claveDeIdempotencia("acme.com"));
    expect(a).toMatch(/^bvsala-startups-v1-[0-9a-f]{32}$/);
    // El dominio no va en claro (la cuenta de Stripe se comparte), solo su huella.
    expect(a).not.toContain("acme");
    expect(a).toBe(`bvsala-startups-v1-${createHash("sha256").update("acme.io").digest("hex").slice(0, 32)}`);
    // Solo un dominio ya normalizado: `www.acme.io` sería otra clave para la misma empresa.
    expect(() => claveDeIdempotencia("www.acme.io")).toThrow();
    expect(() => claveDeIdempotencia("Acme.io")).toThrow();
  });

  it("el choque con la clave: el `idempotency_error` del SDK y la petición igual aún en curso; nada más", () => {
    // La forma de StripeIdempotencyError (stripe-node: `type` es el nombre de la clase, `rawType` el de la API).
    expect(choqueDeIdempotencia({ type: "StripeIdempotencyError", rawType: "idempotency_error", statusCode: 400 })).toBe(true);
    expect(choqueDeIdempotencia({ rawType: "idempotency_error" })).toBe(true);
    expect(choqueDeIdempotencia({ type: "StripeInvalidRequestError", rawType: "invalid_request_error", code: "idempotency_key_in_use", statusCode: 409 })).toBe(true);
    expect(choqueDeIdempotencia({ type: "StripeInvalidRequestError", code: "resource_missing" })).toBe(false);
    expect(choqueDeIdempotencia(new Error("stripe caído"))).toBe(false);
    expect(choqueDeIdempotencia(null)).toBe(false);
    expect(choqueDeIdempotencia("idempotency_error")).toBe(false);
  });

  it("en el año gratis = `trialing` Y `programa=startups`", () => {
    expect(enElAnoGratis({ status: "trialing", metadata: { programa: "startups" } })).toBe(true);
    expect(enElAnoGratis({ status: "active", metadata: { programa: "startups" } })).toBe(false);
    expect(enElAnoGratis({ status: "trialing", metadata: {} })).toBe(false);
    expect(enElAnoGratis({ status: "trialing", metadata: null })).toBe(false);
  });
});

describe("la tarjeta de Cuenta: qué enseñar con ?vale=", () => {
  const { vale } = firmarVale(DATOS, { secreto: SECRETO, ahora: AHORA });
  const estado = (o: Partial<Parameters<typeof estadoDelValeEnCuenta>[0]> = {}) =>
    estadoDelValeEnCuenta({
      vale,
      email: DATOS.email,
      ahora: AHORA,
      estadoDeLaSuscripcion: null,
      planActivo: false,
      esPropietario: true,
      entorno: entorno(),
      ...o,
    });

  it("listo, o el motivo exacto para no ofrecer el botón", () => {
    expect(estado()).toBe("listo");
    expect(estado({ vale: vale.slice(0, -3) })).toBe("invalido");
    expect(estado({ ahora: AHORA + 15 * DIA })).toBe("caducado");
    expect(estado({ email: "otra@acme.io" })).toBe("otro_correo");
    expect(estado({ estadoDeLaSuscripcion: "trialing" })).toBe("ya_activo");
    for (const s of ["active", "past_due", "incomplete"]) expect(estado({ estadoDeLaSuscripcion: s }), s).toBe("ya_suscrito");
    expect(estado({ planActivo: true })).toBe("ya_suscrito");
    expect(estado({ estadoDeLaSuscripcion: "canceled" })).toBe("listo");
    expect(estado({ esPropietario: false })).toBe("solo_propietario");
  });

  it("⛔ un enlace anulado (por su vale_id o por su emisor) no ofrece el botón", () => {
    const { vale: conId, contenido } = firmarVale(DATOS, { secreto: SECRETO, ahora: AHORA });
    expect(estado({ vale: conId })).toBe("listo");
    expect(estado({ vale: conId, entorno: entorno({ BVSALA_STARTUPS_VALES_ANULADOS: contenido.i }) })).toBe("anulado");
    expect(estado({ vale: conId, entorno: entorno({ BVSALA_STARTUPS_VALES_ANULADOS: EMISOR }) })).toBe("anulado");
    // La firma va antes: un vale falso sigue siendo `invalido`, se anule lo que se anule.
    expect(estado({ vale: conId.slice(0, -3), entorno: entorno({ BVSALA_STARTUPS_VALES_ANULADOS: contenido.i }) })).toBe("invalido");
  });

  it("sin secreto o sin el portal «startups», no se ofrece activar", () => {
    expect(estado({ entorno: entorno({ BVSALA_STARTUPS_SECRETO: "" }) })).toBe("no_disponible");
    expect(estado({ entorno: entorno({ STRIPE_PORTAL_CONFIGURATION_ID_STARTUPS: "" }) })).toBe("no_disponible");
  });
});

describe("el vale sale de la barra de direcciones", () => {
  it("se quita `vale` y se conserva todo lo demás (ruta, otros parámetros, ancla)", () => {
    expect(urlSinVale("https://app.untwice.com/es/dashboard/account?vale=v1.a.b")).toBe("/es/dashboard/account");
    expect(urlSinVale("https://app.untwice.com/es/dashboard/account?period=yearly&vale=v1.a.b#plan")).toBe(
      "/es/dashboard/account?period=yearly#plan",
    );
    expect(urlSinVale("https://app.untwice.com/es/dashboard/account?checkout=success")).toBeNull();
    expect(urlSinVale("no es una url")).toBeNull();
  });

  it("con `replaceState` (sin recargar ni añadir historial) y conservando el estado del router", () => {
    const llamadas: unknown[][] = [];
    const estadoDelRouter = { __NA: true };
    const ventana = {
      location: { href: "https://app.untwice.com/en/dashboard/account?vale=v1.a.b&x=1" },
      history: { state: estadoDelRouter, replaceState: (...a: unknown[]) => llamadas.push(a) },
    };
    expect(quitarValeDeLaBarra(ventana)).toBe(true);
    expect(llamadas).toEqual([[estadoDelRouter, "", "/en/dashboard/account?x=1"]]);
    // Sin vale no se toca nada; si el navegador lanza, no se rompe la página.
    expect(quitarValeDeLaBarra({ ...ventana, location: { href: "https://app.untwice.com/en/dashboard/account" } })).toBe(false);
    expect(
      quitarValeDeLaBarra({
        ...ventana,
        history: {
          state: null,
          replaceState: () => {
            throw new Error("SecurityError");
          },
        },
      }),
    ).toBe(false);
    expect(llamadas).toHaveLength(1);
  });
});
