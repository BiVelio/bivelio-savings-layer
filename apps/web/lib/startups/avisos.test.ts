import type Stripe from "stripe";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { idsDePreciosAnteriores } from "@/lib/billing/precios-anteriores";
import { STARTUPS, finDelAnoGratis } from "@/lib/billing/startups";
import { filaDeLaSuscripcion } from "@/lib/billing/startups-historial";
import { IDIOMAS, type CorreoCompuesto, type Idioma, type ResultadoEnvio } from "@/lib/correo/invitacion";
import { formatearPrecio } from "@/lib/format/precio";

import {
  AVISOS,
  avisosEncendidos,
  canceladaAntesDeRenovar,
  claveDelAviso,
  cronAutorizado,
  decidirAviso,
  diasDeCalendarioHasta,
  ejecutarAvisos,
  enlaceDeLaCuenta,
  fechaDelFinal,
  haySecretoDelCron,
  idiomaDelAviso,
  importeDeLaRenovacion,
  leerSuscripcionesEnPrueba,
  lineaDelResumen,
  tarifaDelPrecio,
  MOTIVOS_SIN_AVISO,
  preciosDeTeamAnual,
  ventanaDelAviso,
  type StripeDeLosAvisos,
} from "./avisos";

/**
 * LOS AVISOS DE LA RENOVACIÓN DEL AÑO GRATIS (lib/startups/avisos.ts).
 *
 * La ventana (30 y 7 días de calendario UTC, con bisiestos, finales de mes y
 * de año), lo que se salta (cancelada, sin tarjeta, sin correo, precio raro),
 * el idioma, el importe del Price DE LA SUSCRIPCIÓN, la idempotencia (la misma
 * clave en los reintentos del día; un Resend falso que la respeta durante 24 h
 * como el de verdad) y la puerta (interruptor y CRON_SECRET en tiempo
 * constante). Ninguna llamada sale: Stripe y Resend son falsos, y la forma de
 * sus objetos es la documentada.
 */

// El Price de Team anual del despliegue (lo lee `preciosDeTeamAnual` en cada llamada): el de los Price falsos.
beforeEach(() => {
  vi.stubEnv("STRIPE_PRICE_ID_TEAM_YEARLY", "price_team_anual");
});
afterEach(() => {
  vi.unstubAllEnvs();
});

const S = (iso: string) => Math.floor(Date.parse(iso) / 1000);
const MS = (iso: string) => Date.parse(iso);
const DIA_MS = 24 * 3600 * 1000;

/** Los tramos del Price de Team anual (la forma de Stripe: «graduated», incluidos + extra). */
const TRAMOS_TEAM_ANUAL = [
  { up_to: 10, flat_amount: 129_000, unit_amount: 0, flat_amount_decimal: "129000", unit_amount_decimal: "0" },
  { up_to: null, flat_amount: null, unit_amount: 12_000, flat_amount_decimal: null, unit_amount_decimal: "12000" },
];

function precio(o: Partial<Stripe.Price> = {}): Stripe.Price {
  return {
    id: "price_team_anual",
    object: "price",
    billing_scheme: "tiered",
    tiers_mode: "graduated",
    transform_quantity: null,
    currency: "eur",
    unit_amount: null,
    recurring: { interval: "year", interval_count: 1, usage_type: "licensed" },
    ...o,
  } as unknown as Stripe.Price;
}

function cliente(o: Record<string, unknown> = {}): Stripe.Customer {
  return {
    id: "cus_1",
    object: "customer",
    email: "Ana@Acme.io",
    preferred_locales: [],
    invoice_settings: { default_payment_method: null },
    default_source: null,
    ...o,
  } as unknown as Stripe.Customer;
}

const FIN = S("2028-01-04T23:59:59Z");

function sub(o: Record<string, unknown> = {}): Stripe.Subscription {
  return {
    id: "sub_1",
    object: "subscription",
    status: "trialing",
    livemode: true,
    metadata: { programa: "startups", renovacion: "automatica", idioma: "es", socio: "p01", dominio: "acme.io" },
    trial_end: FIN,
    cancel_at_period_end: false,
    cancel_at: null,
    default_payment_method: "pm_card_1",
    default_source: null,
    // Lo que pone el checkout del vale (`parametrosDeLaSesion`).
    trial_settings: { end_behavior: { missing_payment_method: "cancel" } },
    discounts: [],
    automatic_tax: { enabled: false, liability: null, disabled_reason: null },
    default_tax_rates: [],
    customer: cliente(),
    items: { object: "list", data: [{ id: "si_1", object: "subscription_item", quantity: 10, discounts: [], tax_rates: [], price: precio() }] },
    ...o,
  } as unknown as Stripe.Subscription;
}

// ── La puerta ────────────────────────────────────────────────────────────────

describe("la puerta: el interruptor y el secreto del cron", () => {
  it("solo BVSALA_STARTUPS_AVISOS=1 lo enciende (apagado por defecto)", () => {
    expect(avisosEncendidos({})).toBe(false);
    for (const v of ["", "0", "true", "on", "yes", "11", "seco"]) expect(avisosEncendidos({ BVSALA_STARTUPS_AVISOS: v }), v).toBe(false);
    expect(avisosEncendidos({ BVSALA_STARTUPS_AVISOS: "1" })).toBe(true);
    expect(avisosEncendidos({ BVSALA_STARTUPS_AVISOS: " 1 " })).toBe(true);
    // No depende del interruptor del programa: apagarlo no termina los años gratis ya activos.
    expect(avisosEncendidos({ BVSALA_STARTUPS_AVISOS: "1", BVSALA_STARTUPS: "" })).toBe(true);
  });

  it("CRON_SECRET: `Authorization: Bearer <secreto>` exacto, nada más", () => {
    const e = { CRON_SECRET: "secreto-del-cron-de-pega-0123456789" };
    expect(haySecretoDelCron(e)).toBe(true);
    expect(haySecretoDelCron({})).toBe(false);
    expect(haySecretoDelCron({ CRON_SECRET: "   " })).toBe(false);
    expect(cronAutorizado("Bearer secreto-del-cron-de-pega-0123456789", e)).toBe(true);
    for (const malo of [
      null,
      undefined,
      "",
      "Bearer ",
      "Bearer secreto-del-cron-de-pega-012345678",
      "Bearer secreto-del-cron-de-pega-01234567890",
      "Bearer SECRETO-DEL-CRON-DE-PEGA-0123456789",
      "bearer secreto-del-cron-de-pega-0123456789",
      "Basic secreto-del-cron-de-pega-0123456789",
      "secreto-del-cron-de-pega-0123456789",
    ]) {
      expect(cronAutorizado(malo, e), String(malo)).toBe(false);
    }
    // Sin secreto, nadie: ni siquiera un Bearer vacío contra un secreto vacío.
    expect(cronAutorizado("Bearer ", {})).toBe(false);
    expect(cronAutorizado("Bearer x", { CRON_SECRET: "" })).toBe(false);
  });

  it("en tiempo constante: compara huellas SHA-256 con timingSafeEqual (nunca las cadenas)", async () => {
    const { readFileSync } = await import("node:fs");
    const fuente = readFileSync(new URL("./avisos.ts", import.meta.url), "utf8");
    const cuerpo = fuente.slice(fuente.indexOf("export function cronAutorizado"), fuente.indexOf("// ── La ventana"));
    expect(cuerpo).toMatch(/timingSafeEqual\(createHash\("sha256"\)\.update\(presentado\)\.digest\(\), createHash\("sha256"\)\.update\(secreto\)\.digest\(\)\)/);
    expect(cuerpo).not.toMatch(/presentado\s*===|===\s*secreto/);
  });
});

// ── La ventana ───────────────────────────────────────────────────────────────

describe("la ventana: 30 y 7 días de calendario UTC antes del día del final", () => {
  it("los días de aviso son los que la app promete (30 y 7)", () => {
    expect(AVISOS.ventanas).toEqual([30, 7]);
    expect(AVISOS.ventanas).toBe(STARTUPS.diasDeAviso);
  });

  it("cuenta días de CALENDARIO UTC, no horas: todo el día de la ventana da lo mismo", () => {
    // Final: 4-1-2028 a las 23:59:59 UTC. El aviso de 30 días, el 5-12-2027; el de 7, el 28-12-2027.
    expect(diasDeCalendarioHasta(FIN, MS("2027-12-05T00:00:00.000Z"))).toBe(30);
    expect(diasDeCalendarioHasta(FIN, MS("2027-12-05T09:00:00.000Z"))).toBe(30);
    expect(diasDeCalendarioHasta(FIN, MS("2027-12-05T23:59:59.999Z"))).toBe(30);
    expect(diasDeCalendarioHasta(FIN, MS("2027-12-04T23:59:59.999Z"))).toBe(31);
    expect(diasDeCalendarioHasta(FIN, MS("2027-12-06T00:00:00.000Z"))).toBe(29);
    expect(diasDeCalendarioHasta(FIN, MS("2028-01-04T12:00:00.000Z"))).toBe(0);
    expect(diasDeCalendarioHasta(FIN, MS("2028-01-05T00:00:00.000Z"))).toBe(-1);
    expect(ventanaDelAviso(FIN, MS("2027-12-05T09:00:00Z"))).toBe(30);
    expect(ventanaDelAviso(FIN, MS("2027-12-28T09:00:00Z"))).toBe(7);
    for (const iso of ["2027-12-04T09:00:00Z", "2027-12-06T09:00:00Z", "2027-12-27T09:00:00Z", "2027-12-29T09:00:00Z", "2028-01-04T09:00:00Z", "2028-02-01T09:00:00Z"]) {
      expect(ventanaDelAviso(FIN, MS(iso)), iso).toBeNull();
    }
  });

  // Las fechas esperadas, escritas a mano (no derivadas con Date): final → [día del aviso de 30, día del de 7].
  const CASOS: [string, string, string][] = [
    // Año bisiesto: febrero de 2028 tiene 29 días.
    ["2028-03-01T23:59:59Z", "2028-01-31", "2028-02-23"],
    ["2028-02-29T23:59:59Z", "2028-01-30", "2028-02-22"],
    ["2028-02-28T23:59:59Z", "2028-01-29", "2028-02-21"],
    // Año normal: febrero de 2027 tiene 28.
    ["2027-03-01T23:59:59Z", "2027-01-30", "2027-02-22"],
    ["2029-02-28T23:59:59Z", "2029-01-29", "2029-02-21"],
    // Finales de mes.
    ["2027-03-31T23:59:59Z", "2027-03-01", "2027-03-24"],
    ["2027-05-31T23:59:59Z", "2027-05-01", "2027-05-24"],
    ["2027-07-01T23:59:59Z", "2027-06-01", "2027-06-24"],
    // Cambio de año.
    ["2028-01-04T23:59:59Z", "2027-12-05", "2027-12-28"],
    ["2028-01-01T23:59:59Z", "2027-12-02", "2027-12-25"],
    ["2027-12-31T23:59:59Z", "2027-12-01", "2027-12-24"],
  ];
  for (const [fin, d30, d7] of CASOS) {
    it(`final ${fin.slice(0, 10)}: aviso de 30 el ${d30} y de 7 el ${d7} (a cualquier hora UTC), y ningún otro día`, () => {
      const finS = S(fin);
      for (const hora of ["00:00:00.000", "09:00:00.000", "23:59:59.999"]) {
        expect(ventanaDelAviso(finS, MS(`${d30}T${hora}Z`)), `${d30} ${hora}`).toBe(30);
        expect(ventanaDelAviso(finS, MS(`${d7}T${hora}Z`)), `${d7} ${hora}`).toBe(7);
      }
      // 400 días seguidos a las 09:00 UTC: exactamente dos días con aviso, y son esos.
      const conAviso: string[] = [];
      for (let t = MS(`${d30}T09:00:00Z`) - 200 * DIA_MS; t < MS(`${d30}T09:00:00Z`) + 200 * DIA_MS; t += DIA_MS) {
        if (ventanaDelAviso(finS, t) !== null) conAviso.push(new Date(t).toISOString().slice(0, 10));
      }
      expect(conAviso).toEqual([d30, d7]);
    });
  }

  it("con el final que pone el checkout (`finDelAnoGratis`): activado el 29-02-2028, acaba el 28-02-2029 y avisa el 29-01 y el 21-02", () => {
    const finS = finDelAnoGratis(MS("2028-02-29T15:00:00Z"));
    expect(new Date(finS * 1000).toISOString()).toBe("2029-02-28T23:59:59.000Z");
    expect(ventanaDelAviso(finS, MS("2029-01-29T09:00:00Z"))).toBe(30);
    expect(ventanaDelAviso(finS, MS("2029-02-21T09:00:00Z"))).toBe(7);
  });
});

// ── La decisión ──────────────────────────────────────────────────────────────

describe("a quién se avisa: solo a quien se va a cobrar", () => {
  const HOY_30 = MS("2027-12-05T09:00:00Z");

  it("en la ventana, sin cancelar, con tarjeta y correo: se avisa, con su idioma, su correo, su precio y sus asientos", () => {
    const d = decidirAviso(sub(), HOY_30);
    expect(d).toMatchObject({ tipo: "avisar", ventana: 30, finS: FIN, idioma: "es", destinatario: "ana@acme.io", asientos: 10 });
    expect(d.tipo === "avisar" && d.precio.id).toBe("price_team_anual");
  });

  it("⛔ CANCELADA no se avisa: `cancel_at_period_end`, o `cancel_at` en el final o antes", () => {
    expect(decidirAviso(sub({ cancel_at_period_end: true }), HOY_30)).toEqual({ tipo: "saltar", motivo: "cancelada" });
    expect(decidirAviso(sub({ cancel_at: FIN }), HOY_30)).toEqual({ tipo: "saltar", motivo: "cancelada" });
    expect(decidirAviso(sub({ cancel_at: FIN - 3600 }), HOY_30)).toEqual({ tipo: "saltar", motivo: "cancelada" });
    expect(decidirAviso(sub({ cancel_at: S("2027-12-10T00:00:00Z") }), HOY_30)).toEqual({ tipo: "saltar", motivo: "cancelada" });
    // Una cancelación DESPUÉS de la renovación no la evita: se cobra, y se avisa.
    expect(decidirAviso(sub({ cancel_at: FIN + 30 * 86_400 }), HOY_30).tipo).toBe("avisar");
    expect(canceladaAntesDeRenovar({ cancel_at_period_end: false, cancel_at: null }, FIN)).toBe(false);
  });

  it("sin tarjeta no se avisa (`missing_payment_method: cancel` la cancela sola: «se cobra en tu tarjeta» sería falso); la del cliente cuenta", () => {
    const sinNada = { default_payment_method: null, default_source: null };
    expect(decidirAviso(sub(sinNada), HOY_30)).toEqual({ tipo: "saltar", motivo: "sin_tarjeta" });
    // `pause`: tampoco se cobra nada.
    expect(decidirAviso(sub({ ...sinNada, trial_settings: { end_behavior: { missing_payment_method: "pause" } } }), HOY_30)).toEqual({
      tipo: "saltar",
      motivo: "sin_tarjeta",
    });
    expect(decidirAviso(sub({ ...sinNada, customer: cliente({ invoice_settings: { default_payment_method: "pm_cliente" } }) }), HOY_30).tipo).toBe("avisar");
    expect(decidirAviso(sub({ ...sinNada, customer: cliente({ default_source: "card_viejo" }) }), HOY_30).tipo).toBe("avisar");
    expect(decidirAviso(sub({ ...sinNada, default_source: { id: "src_1" } }), HOY_30).tipo).toBe("avisar");
    expect(decidirAviso(sub({ default_payment_method: { id: "pm_expandido" } }), HOY_30).tipo).toBe("avisar");
  });

  it("⛔ sin tarjeta y SIN la cancelación automática (un alta manual sin «Cancel immediately»): Stripe FACTURARÁ el año; sin aviso y con alerta", () => {
    const sinNada = { default_payment_method: null, default_source: null };
    const facturara = { tipo: "saltar", motivo: "se_facturara_sin_tarjeta" };
    expect(decidirAviso(sub({ ...sinNada, trial_settings: { end_behavior: { missing_payment_method: "create_invoice" } } }), HOY_30)).toEqual(facturara);
    // Sin `trial_settings`, Stripe hace lo de por defecto: emitir la factura.
    expect(decidirAviso(sub({ ...sinNada, trial_settings: null }), HOY_30)).toEqual(facturara);
    expect(decidirAviso(sub({ ...sinNada, trial_settings: undefined }), HOY_30)).toEqual(facturara);
    expect(decidirAviso(sub({ ...sinNada, trial_settings: { end_behavior: {} } }), HOY_30)).toEqual(facturara);
    // Con tarjeta, lo que manda es la tarjeta: se cobra, y se avisa.
    expect(decidirAviso(sub({ trial_settings: { end_behavior: { missing_payment_method: "create_invoice" } } }), HOY_30).tipo).toBe("avisar");
    expect(decidirAviso(sub({ trial_settings: null }), HOY_30).tipo).toBe("avisar");
    // Cancelada antes del final: ni se cobra ni se factura.
    expect(decidirAviso(sub({ ...sinNada, trial_settings: null, cancel_at_period_end: true }), HOY_30)).toEqual({ tipo: "saltar", motivo: "cancelada" });
    // Es una de las que se cobran sin aviso (alerta crítica en la ruta).
    expect(MOTIVOS_SIN_AVISO).toContain("se_facturara_sin_tarjeta");
    expect(MOTIVOS_SIN_AVISO).not.toContain("sin_tarjeta");
  });

  it("la MISMA lectura que el histórico del emisor (`alAcabarLaPrueba`): «charge» se avisa; «invoice», alerta; el resto, nada", () => {
    const CTX = { usuarioId: "u", socios: new Map<string, string>(), ahoraMs: HOY_30 };
    const casos: Record<string, Record<string, unknown>> = {
      "con tarjeta": {},
      "tarjeta del cliente": { default_payment_method: null, customer: cliente({ invoice_settings: { default_payment_method: "pm_c" } }) },
      "sin tarjeta, se cancela": { default_payment_method: null },
      "sin tarjeta, en pausa": { default_payment_method: null, trial_settings: { end_behavior: { missing_payment_method: "pause" } } },
      "sin tarjeta, se factura": { default_payment_method: null, trial_settings: { end_behavior: { missing_payment_method: "create_invoice" } } },
      "sin tarjeta ni ajuste": { default_payment_method: null, trial_settings: null },
      "baja pedida": { cancel_at_period_end: true },
    };
    const esperado = { charge: "avisar", invoice: "se_facturara_sin_tarjeta", auto_cancel: "sin_tarjeta", pause: "sin_tarjeta", cancel_requested: "cancelada" };
    for (const [caso, o] of Object.entries(casos)) {
      const s = sub(o);
      const fila = filaDeLaSuscripcion(s, CTX);
      const d = decidirAviso(s, HOY_30);
      expect(d.tipo === "avisar" ? "avisar" : d.motivo, caso).toBe(esperado[fila.alAcabar as keyof typeof esperado]);
    }
  });

  it("sin cliente leído, cliente borrado o sin correo válido: no se avisa", () => {
    expect(decidirAviso(sub({ customer: "cus_1" }), HOY_30)).toEqual({ tipo: "saltar", motivo: "sin_cliente" });
    expect(decidirAviso(sub({ customer: { id: "cus_1", object: "customer", deleted: true } }), HOY_30)).toEqual({ tipo: "saltar", motivo: "sin_cliente" });
    expect(decidirAviso(sub({ customer: null }), HOY_30)).toEqual({ tipo: "saltar", motivo: "sin_cliente" });
    for (const email of [null, "", "no-es-un-correo", "ana@", "ana @acme.io"]) {
      expect(decidirAviso(sub({ customer: cliente({ email }) }), HOY_30), String(email)).toEqual({ tipo: "saltar", motivo: "sin_correo" });
    }
  });

  it("fuera de la ventana, sin fecha, fuera de prueba o fuera del programa: no se avisa", () => {
    expect(decidirAviso(sub(), MS("2027-12-06T09:00:00Z"))).toEqual({ tipo: "saltar", motivo: "fuera_de_ventana" });
    expect(decidirAviso(sub({ trial_end: null }), HOY_30)).toEqual({ tipo: "saltar", motivo: "sin_fecha" });
    expect(decidirAviso(sub({ status: "active" }), HOY_30)).toEqual({ tipo: "saltar", motivo: "no_esta_en_prueba" });
    expect(decidirAviso(sub({ metadata: { programa: "otro" } }), HOY_30)).toEqual({ tipo: "saltar", motivo: "no_es_del_programa" });
    expect(decidirAviso(sub({ metadata: {} }), HOY_30)).toEqual({ tipo: "saltar", motivo: "no_es_del_programa" });
  });

  it("una suscripción sin la marca `renovacion` (de antes de #688) que SÍ se va a cobrar (tiene tarjeta) también se avisa: manda lo que hará Stripe", () => {
    expect(decidirAviso(sub({ metadata: { programa: "startups" } }), HOY_30).tipo).toBe("avisar");
  });

  it("si no es UNA línea anual con asientos, no se avisa (el texto dice «al año») y se cuenta aparte", () => {
    const linea = (o: Record<string, unknown>) => ({ object: "list", data: [{ id: "si_1", quantity: 10, price: precio(), ...o }] });
    expect(decidirAviso(sub({ items: { object: "list", data: [] } }), HOY_30)).toEqual({ tipo: "saltar", motivo: "precio_inesperado" });
    expect(decidirAviso(sub({ items: { object: "list", data: [linea({}).data[0], { ...linea({}).data[0], id: "si_2" }] } }), HOY_30)).toEqual({
      tipo: "saltar",
      motivo: "precio_inesperado",
    });
    expect(decidirAviso(sub({ items: linea({ price: precio({ recurring: { interval: "month", interval_count: 1 } as Stripe.Price.Recurring }) }) }), HOY_30).tipo).toBe("saltar");
    expect(decidirAviso(sub({ items: linea({ price: precio({ recurring: { interval: "year", interval_count: 2 } as Stripe.Price.Recurring }) }) }), HOY_30).tipo).toBe("saltar");
    expect(decidirAviso(sub({ items: linea({ price: precio({ recurring: null }) }) }), HOY_30).tipo).toBe("saltar");
    for (const quantity of [0, -1, 1.5, null, undefined]) {
      expect(decidirAviso(sub({ items: linea({ quantity }) }), HOY_30), String(quantity)).toEqual({ tipo: "saltar", motivo: "precio_inesperado" });
    }
  });

  it("⛔ la cuenta de Stripe es compartida: solo un Price de Team anual, y `metadata.plan` (si está) «equipo»", () => {
    const linea = (id: string) => ({ object: "list", data: [{ id: "si_1", quantity: 10, discounts: [], tax_rates: [], price: precio({ id }) }] });
    const raro = { tipo: "saltar", motivo: "precio_inesperado" };
    expect(decidirAviso(sub({ items: linea("price_de_otro_producto") }), HOY_30)).toEqual(raro);
    expect(decidirAviso(sub({ metadata: { programa: "startups", plan: "pro" } }), HOY_30)).toEqual(raro);
    expect(decidirAviso(sub({ metadata: { programa: "startups", plan: "equipo" } }), HOY_30).tipo).toBe("avisar");
    // Sin `plan` (un alta manual del respaldo B solo lleva `org_id` y `programa`): manda el Price.
    expect(decidirAviso(sub({ metadata: { programa: "startups" } }), HOY_30).tipo).toBe("avisar");
    // Un Team anterior (lib/billing/precios-anteriores.ts) también es Team.
    const anterior = idsDePreciosAnteriores("equipo")[0]!;
    expect(decidirAviso(sub({ items: linea(anterior) }), HOY_30).tipo).toBe("avisar");
    // Con otra lista (o sin la variable del despliegue), el Price de hoy deja de valer: alerta, nunca un correo.
    expect(decidirAviso(sub(), HOY_30, new Set(["price_otro"]))).toEqual(raro);
    vi.stubEnv("STRIPE_PRICE_ID_TEAM_YEARLY", "");
    expect(decidirAviso(sub(), HOY_30)).toEqual(raro);
  });

  it("`preciosDeTeamAnual`: el del despliegue, leído en cada llamada, y los anteriores de Equipo (ni Pro ni la modalidad con comisión)", () => {
    const p = preciosDeTeamAnual({ STRIPE_PRICE_ID_TEAM_YEARLY: " price_team_nuevo " });
    expect(p.has("price_team_nuevo")).toBe(true);
    for (const id of idsDePreciosAnteriores("equipo")) expect(p.has(id), id).toBe(true);
    for (const id of [...idsDePreciosAnteriores("pro"), ...idsDePreciosAnteriores("comision")]) expect(p.has(id), id).toBe(false);
    expect(preciosDeTeamAnual({}).has("")).toBe(false);
    expect([...preciosDeTeamAnual({})]).toEqual(idsDePreciosAnteriores("equipo"));
  });

  it("⛔ con un descuento o un impuesto que cambiaría lo que se cobra, no se avisa con un importe falso (sin aviso y contado aparte)", () => {
    const linea = (o: Record<string, unknown>) => ({ object: "list", data: [{ id: "si_1", quantity: 10, discounts: [], tax_rates: [], price: precio(), ...o }] });
    const casos: Record<string, Record<string, unknown>> = {
      "descuento de la suscripción": { discounts: ["di_1"] },
      "descuento antiguo (`discount`)": { discount: { id: "di_1", object: "discount" } },
      "descuento de la línea": { items: linea({ discounts: ["di_2"] }) },
      "descuento del cliente": { customer: cliente({ discount: { id: "di_3", object: "discount" } }) },
      "impuesto automático": { automatic_tax: { enabled: true, liability: null, disabled_reason: null } },
      "tipos de impuesto de la suscripción": { default_tax_rates: [{ id: "txr_1", percentage: 21 }] },
      "tipos de impuesto de la línea": { items: linea({ tax_rates: [{ id: "txr_2", percentage: 21 }] }) },
    };
    for (const [caso, o] of Object.entries(casos)) expect(decidirAviso(sub(o), HOY_30), caso).toEqual({ tipo: "saltar", motivo: "precio_inesperado" });
    // Lo que el programa pone de verdad (sin descuentos ni impuestos, y los campos vacíos o nulos): se avisa.
    expect(decidirAviso(sub({ discounts: [], discount: null, default_tax_rates: null, automatic_tax: { enabled: false } }), HOY_30).tipo).toBe("avisar");
  });
});

describe("el idioma del ENLACE del aviso (el correo va siempre en inglés)", () => {
  it("el de la activación (`metadata.idioma`), si es de la app", () => {
    expect(idiomaDelAviso({ idioma: "ca" }, ["de"])).toBe("ca");
    expect(idiomaDelAviso({ idioma: "vi" }, null)).toBe("vi");
  });
  it("si no, el primero de `preferred_locales` del cliente que sea de la app («pt-BR» → pt)", () => {
    expect(idiomaDelAviso({}, ["ja", "pt-BR", "es"])).toBe("pt");
    expect(idiomaDelAviso({ idioma: "xx" }, ["de-DE"])).toBe("de");
    expect(idiomaDelAviso(null, ["FR"])).toBe("fr");
  });
  it("si no, inglés", () => {
    expect(idiomaDelAviso({}, [])).toBe("en");
    expect(idiomaDelAviso(undefined, undefined)).toBe("en");
    expect(idiomaDelAviso({ idioma: "../x" }, ["ja", "zh-CN"])).toBe("en");
  });
});

describe("el importe: el del Price DE LA SUSCRIPCIÓN, formateado en inglés", () => {
  const team = tarifaDelPrecio(precio({ tiers: TRAMOS_TEAM_ANUAL as unknown as Stripe.Price["tiers"] }))!;

  it("Team anual escalonado: la cuota fija por los 10 incluidos y cada asiento extra aparte", () => {
    expect(team).toEqual({ fijaCentimos: 129_000, asientosIncluidos: 10, asientoCentimos: 12_000, currency: "eur" });
    expect(importeDeLaRenovacion(team, 10)).toBe(formatearPrecio("en", { amount: 129_000, currency: "eur" }));
    expect(importeDeLaRenovacion(team, 12)).toBe(formatearPrecio("en", { amount: 153_000, currency: "eur" }));
    // ICU aparte (espacios finos o duros), las cifras son esas, en inglés.
    expect(importeDeLaRenovacion(team, 10).replace(/[\s  ]/g, "")).toBe("€1,290");
  });

  it("por unidad, también; y si no se puede leer con seguridad, `null` (nunca una cifra inventada)", () => {
    expect(tarifaDelPrecio(precio({ billing_scheme: "per_unit", unit_amount: 15_000 }))).toEqual({
      fijaCentimos: 0,
      asientosIncluidos: 0,
      asientoCentimos: 15_000,
      currency: "eur",
    });
    expect(tarifaDelPrecio(precio({ tiers: undefined }))).toBeNull();
    expect(tarifaDelPrecio(precio({ tiers: [TRAMOS_TEAM_ANUAL[0]] as unknown as Stripe.Price["tiers"] }))).toBeNull();
    expect(tarifaDelPrecio(precio({ billing_scheme: "per_unit", unit_amount: null }))).toBeNull();
    expect(tarifaDelPrecio(precio({ currency: "" }))).toBeNull();
    // «volume» cobra TODOS los asientos al precio del tramo alcanzado: la cuenta de «graduated» no le vale.
    expect(tarifaDelPrecio(precio({ tiers_mode: "volume", tiers: TRAMOS_TEAM_ANUAL as unknown as Stripe.Price["tiers"] }))).toBeNull();
    expect(tarifaDelPrecio(precio({ tiers_mode: null, tiers: TRAMOS_TEAM_ANUAL as unknown as Stripe.Price["tiers"] }))).toBeNull();
    expect(
      tarifaDelPrecio(precio({ billing_scheme: "per_unit", unit_amount: 15_000, transform_quantity: { divide_by: 5, round: "up" } })),
    ).toBeNull();
  });

  it("la fecha, la del día del final en UTC y en inglés; el botón, a la Cuenta en app.untwice.com en el idioma de quien lo recibe", () => {
    expect(fechaDelFinal(FIN)).toBe(new Intl.DateTimeFormat("en", { dateStyle: "long", timeZone: "UTC" }).format(new Date(FIN * 1000)));
    expect(fechaDelFinal(FIN)).toBe("January 4, 2028");
    // 23:59:59 UTC ya es el día siguiente en Madrid: la fecha es la UTC, la del final de verdad.
    expect(fechaDelFinal(S("2028-01-01T23:59:59Z"))).toBe("January 1, 2028");
    expect(enlaceDeLaCuenta("es")).toBe("https://app.untwice.com/es/dashboard/account");
    expect(enlaceDeLaCuenta("vi")).toBe("https://app.untwice.com/vi/dashboard/account");
  });
});

describe("la clave de idempotencia", () => {
  it("la misma en los reintentos; otra si cambia la ventana, la suscripción o el final", () => {
    const k = claveDelAviso("sub_1", 30, FIN);
    expect(k).toBe(`bvsala-startups-aviso-v1-sub_1-d30-${FIN}`);
    expect(claveDelAviso("sub_1", 30, FIN)).toBe(k);
    expect(claveDelAviso("sub_1", 7, FIN)).not.toBe(k);
    expect(claveDelAviso("sub_2", 30, FIN)).not.toBe(k);
    expect(claveDelAviso("sub_1", 30, FIN + 86_400)).not.toBe(k);
    // Cabe en la cabecera de Resend (256) y no lleva nada personal.
    expect(claveDelAviso(`sub_${"A".repeat(60)}`, 30, FIN).length).toBeLessThan(256);
    expect(k).not.toMatch(/@/);
  });
});

// ── La pasada ────────────────────────────────────────────────────────────────

/** Stripe falso: SOLO las tres lecturas que usa el módulo (búsqueda, relectura y precio). Nada más existe. */
function stripeFalso(
  paginas: Stripe.Subscription[][],
  o: {
    fallarEnPagina?: number;
    fallarPrecio?: boolean;
    sinNextPage?: boolean;
    /** Lo que devuelve la relectura EN VIVO, por id (si no, la misma de la búsqueda). */
    vivas?: Record<string, Stripe.Subscription>;
    fallarRelecturaDe?: string;
    alBuscar?: () => void;
  } = {},
) {
  const busquedas: Stripe.SubscriptionSearchParams[] = [];
  const relecturas: { id: string; params?: Stripe.SubscriptionRetrieveParams }[] = [];
  const preciosLeidos: { id: string; params?: Stripe.PriceRetrieveParams }[] = [];
  const stripe: StripeDeLosAvisos = {
    subscriptions: {
      search: async (params) => {
        busquedas.push(params);
        o.alBuscar?.();
        const i = params.page ? Number(params.page.replace("pagina_", "")) : 0;
        if (i === o.fallarEnPagina) throw Object.assign(new Error("Stripe caído (cliente ana@acme.io)"), { type: "StripeConnectionError" });
        const hayMas = i < paginas.length - 1;
        return {
          object: "search_result",
          url: "/v1/subscriptions/search",
          data: paginas[i] ?? [],
          has_more: hayMas,
          next_page: hayMas && !o.sinNextPage ? `pagina_${i + 1}` : null,
        } as unknown as Stripe.ApiSearchResult<Stripe.Subscription>;
      },
      retrieve: async (id, params) => {
        relecturas.push({ id, params });
        if (id === o.fallarRelecturaDe) throw Object.assign(new Error("Stripe caído (cliente ana@acme.io)"), { type: "StripeConnectionError" });
        const viva = o.vivas?.[id] ?? paginas.flat().find((x) => x.id === id);
        if (!viva) throw new Error("No such subscription");
        return viva;
      },
    },
    prices: {
      retrieve: async (id, params) => {
        preciosLeidos.push({ id, params });
        if (o.fallarPrecio) throw new Error("precio caído");
        return precio({ id, tiers: TRAMOS_TEAM_ANUAL as unknown as Stripe.Price["tiers"] });
      },
    },
  };
  return { stripe, busquedas, relecturas, preciosLeidos };
}

/** Resend falso que guarda las claves de idempotencia 24 h, como el de verdad: misma clave y mismo cuerpo, la respuesta de antes sin mandar otro; otro cuerpo, 409. */
function resendFalso(reloj: () => number, o: { fallarPara?: string } = {}) {
  const claves = new Map<string, { cuerpo: string; en: number }>();
  const entregados: { destinatario: string; clave: string; correo: CorreoCompuesto }[] = [];
  const llamadas: string[] = [];
  const enviar = async (correo: CorreoCompuesto, destinatario: string, clave: string): Promise<ResultadoEnvio> => {
    llamadas.push(clave);
    if (o.fallarPara && clave.includes(o.fallarPara)) return { ok: false, motivo: "resend_500" };
    const cuerpo = JSON.stringify([correo, destinatario]);
    const previa = claves.get(clave);
    if (previa && reloj() - previa.en < 24 * 3600 * 1000) return previa.cuerpo === cuerpo ? { ok: true } : { ok: false, motivo: "resend_409" };
    claves.set(clave, { cuerpo, en: reloj() });
    entregados.push({ destinatario, clave, correo });
    return { ok: true };
  };
  return { enviar, entregados, llamadas };
}

const sinEsperar = async () => {};

describe("una pasada: lee, decide, compone y manda", () => {
  it("lee SOLO con la búsqueda del programa en prueba (con el cliente expandido), página a página", async () => {
    const { stripe, busquedas } = stripeFalso([[sub({ id: "sub_a" })], [sub({ id: "sub_b" })], [sub({ id: "sub_c" })]]);
    const r = await leerSuscripcionesEnPrueba(stripe);
    expect(r.subs.map((s) => s.id)).toEqual(["sub_a", "sub_b", "sub_c"]);
    expect(r.completo).toBe(true);
    expect(busquedas).toEqual([
      { query: "metadata['programa']:'startups' AND status:'trialing'", limit: 100, expand: ["data.customer"] },
      { query: "metadata['programa']:'startups' AND status:'trialing'", limit: 100, expand: ["data.customer"], page: "pagina_1" },
      { query: "metadata['programa']:'startups' AND status:'trialing'", limit: 100, expand: ["data.customer"], page: "pagina_2" },
    ]);
  });

  it("más de lo que cabe, o Stripe sin `next_page`: `completo: false` (la ruta alerta)", async () => {
    const tres = [[sub({ id: "sub_a" })], [sub({ id: "sub_b" })], [sub({ id: "sub_c" })]];
    expect((await leerSuscripcionesEnPrueba(stripeFalso(tres).stripe, 1)).completo).toBe(false);
    expect((await leerSuscripcionesEnPrueba(stripeFalso(tres, { sinNextPage: true }).stripe)).completo).toBe(false);
  });

  it("si una página falla, LANZA y no se manda nada", async () => {
    const { stripe } = stripeFalso([[sub({ id: "sub_a" })], [sub({ id: "sub_b" })]], { fallarEnPagina: 1 });
    const r = resendFalso(() => 0);
    await expect(ejecutarAvisos({ stripe, enviar: r.enviar, ahora: MS("2027-12-05T09:00:00Z"), esperar: sinEsperar })).rejects.toThrow();
    expect(r.llamadas).toEqual([]);
  });

  it("manda a las que tocan, con su clave, su fecha y su importe, en inglés y con su idioma en el enlace; salta y cuenta las demás", async () => {
    const hoy = MS("2027-12-05T09:00:00Z");
    const fin7 = S("2027-12-12T23:59:59Z");
    const subs = [
      sub({ id: "sub_30_es" }),
      sub({ id: "sub_7_en", trial_end: fin7, metadata: { programa: "startups" }, customer: cliente({ email: "bo@beta.dev", preferred_locales: [] }) }),
      sub({ id: "sub_fuera", trial_end: S("2028-03-01T23:59:59Z") }),
      sub({ id: "sub_cancelada", cancel_at_period_end: true }),
      sub({ id: "sub_sin_tarjeta", default_payment_method: null }),
      sub({ id: "sub_mensual", items: { object: "list", data: [{ id: "si", quantity: 10, price: precio({ recurring: { interval: "month", interval_count: 1 } as Stripe.Price.Recurring }) }] } }),
    ];
    const { stripe, preciosLeidos, relecturas } = stripeFalso([subs]);
    const r = resendFalso(() => hoy);
    const esperas: number[] = [];
    const res = await ejecutarAvisos({ stripe, enviar: r.enviar, ahora: hoy, esperar: async (ms) => void esperas.push(ms) });

    expect(r.entregados.map((e) => [e.destinatario, e.clave])).toEqual([
      ["ana@acme.io", claveDelAviso("sub_30_es", 30, FIN)],
      ["bo@beta.dev", claveDelAviso("sub_7_en", 7, fin7)],
    ]);
    const [es, en] = r.entregados.map((e) => e.correo);
    // La de `metadata.idioma: "es"`: el correo en inglés (fecha e importe incluidos); su idioma, solo en el enlace.
    expect(es!.asunto).toBe("Your free year of UnTwice Cloud Team ends on January 4, 2028");
    expect(es!.texto).toContain(formatearPrecio("en", { amount: 129_000, currency: "eur" }));
    expect(es!.html).toContain('lang="en"');
    expect(es!.html).toContain('href="https://app.untwice.com/es/dashboard/account"');
    expect(en!.asunto).toBe("Your free year of UnTwice Cloud Team ends on December 12, 2027");
    expect(en!.html).toContain('href="https://app.untwice.com/en/dashboard/account"');
    // El Price se lee UNA vez por pasada (con sus tramos), aunque lo compartan dos suscripciones.
    expect(preciosLeidos).toEqual([{ id: "price_team_anual", params: { expand: ["tiers"] } }]);
    // La pausa de Resend entre dos correos (2 por segundo), y no antes del primero.
    expect(esperas).toEqual([AVISOS.pausaEntreEnviosMs]);
    expect(res.resumen).toEqual({
      dia: "2027-12-05",
      ensayo: false,
      ventanas: [30, 7],
      revisadas: 6,
      completo: true,
      enVentana: { "30": 1, "7": 1 },
      enviados: 2,
      yaEnviados: 0,
      ensayados: 0,
      fallos: 0,
      pendientes: 0,
      saltadas: { fuera_de_ventana: 1, cancelada: 1, sin_tarjeta: 1, precio_inesperado: 1 },
    });
    expect(res.raras).toEqual(["sub_mensual"]);
    expect(res.fallos).toEqual([]);
    expect(res.sinAviso).toEqual([]);
    // Solo se releen EN VIVO las dos que tocaban (con su cliente), no las 6.
    expect(relecturas).toEqual([
      { id: "sub_30_es", params: { expand: ["customer"] } },
      { id: "sub_7_en", params: { expand: ["customer"] } },
    ]);
  });

  it("cada idioma recibe el MISMO correo en inglés: su idioma (de la activación o de Stripe) solo va en el enlace", async () => {
    const hoy = MS("2027-12-05T09:00:00Z");
    const subs = IDIOMAS.map((l, i) =>
      // La mitad con el idioma de la activación; la otra, sin él y con el de `preferred_locales` del cliente.
      i % 2 === 0
        ? sub({ id: `sub_${l}`, metadata: { programa: "startups", idioma: l }, customer: cliente({ id: `cus_${l}`, email: `ana@${l}.example.io` }) })
        : sub({ id: `sub_${l}`, metadata: { programa: "startups" }, customer: cliente({ id: `cus_${l}`, email: `ana@${l}.example.io`, preferred_locales: [`${l}-XX`] }) }),
    );
    const { stripe } = stripeFalso([subs]);
    const r = resendFalso(() => hoy);
    const res = await ejecutarAvisos({ stripe, enviar: r.enviar, ahora: hoy, esperar: sinEsperar });
    expect(res.resumen.enviados).toBe(IDIOMAS.length);
    expect(r.entregados.map((e) => e.destinatario)).toEqual(IDIOMAS.map((l) => `ana@${l}.example.io`));
    const sinEnlace = (s: string, l: Idioma) => s.split(enlaceDeLaCuenta(l)).join("<enlace>");
    const ingles = r.entregados[IDIOMAS.indexOf("en")]!.correo;
    for (const [i, l] of IDIOMAS.entries()) {
      const c = r.entregados[i]!.correo;
      expect(c.asunto, l).toBe("Your free year of UnTwice Cloud Team ends on January 4, 2028");
      expect(c.html, l).toContain('lang="en"');
      expect(c.html, l).toContain(`href="https://app.untwice.com/${l}/dashboard/account"`);
      expect(c.texto, l).toContain(`Go to my Account:\nhttps://app.untwice.com/${l}/dashboard/account`);
      expect(c.texto, l).toContain(formatearPrecio("en", { amount: 129_000, currency: "eur" }));
      expect(sinEnlace(c.texto, l), l).toBe(sinEnlace(ingles.texto, "en"));
      expect(sinEnlace(c.html, l), l).toBe(sinEnlace(ingles.html, "en"));
    }
  });

  it("⛔ la búsqueda va con retraso: se decide otra vez con la suscripción EN VIVO (cancelada hace un momento: no recibe «se renueva»)", async () => {
    const hoy = MS("2027-12-05T09:00:00Z");
    const subs = [sub({ id: "sub_a" }), sub({ id: "sub_b", customer: cliente({ email: "bo@beta.dev" }) }), sub({ id: "sub_c", customer: cliente({ email: "cu@gamma.dev" }) })];
    const vivas = {
      // Canceló desde «Gestionar plan» justo antes de la pasada.
      sub_a: sub({ id: "sub_a", cancel_at_period_end: true }),
      // Soporte movió el final: el aviso sale con la fecha y la clave NUEVAS (si sigue en ventana)…
      sub_b: sub({ id: "sub_b", customer: cliente({ email: "bo@beta.dev" }), trial_end: S("2027-12-12T23:59:59Z") }),
      // …y si ya no está en ventana, hoy no toca.
      sub_c: sub({ id: "sub_c", trial_end: S("2028-03-01T23:59:59Z") }),
    };
    const { stripe } = stripeFalso([subs], { vivas });
    const r = resendFalso(() => hoy);
    const res = await ejecutarAvisos({ stripe, enviar: r.enviar, ahora: hoy, esperar: sinEsperar });
    expect(r.entregados.map((e) => [e.destinatario, e.clave])).toEqual([["bo@beta.dev", claveDelAviso("sub_b", 7, S("2027-12-12T23:59:59Z"))]]);
    expect(res.resumen).toMatchObject({ revisadas: 3, enviados: 1, enVentana: { "30": 0, "7": 1 }, saltadas: { cancelada: 1, fuera_de_ventana: 1 } });
  });

  it("si la relectura falla, NO se manda con lo de la búsqueda: fallo `relectura_fallida` (alerta y relanzar hoy) y los demás siguen", async () => {
    const hoy = MS("2027-12-05T09:00:00Z");
    const { stripe } = stripeFalso([[sub({ id: "sub_a" }), sub({ id: "sub_b", customer: cliente({ email: "bo@beta.dev" }) })]], { fallarRelecturaDe: "sub_a" });
    const r = resendFalso(() => hoy);
    const res = await ejecutarAvisos({ stripe, enviar: r.enviar, ahora: hoy, esperar: sinEsperar });
    expect(r.entregados.map((e) => e.destinatario)).toEqual(["bo@beta.dev"]);
    expect(res.fallos).toEqual([{ suscripcion: "sub_a", ventana: 30, motivo: "relectura_fallida" }]);
    expect(res.resumen).toMatchObject({ enviados: 1, fallos: 1, enVentana: { "30": 2 } });
    expect(JSON.stringify(res)).not.toMatch(/@/);
  });

  it("⛔ las que SE COBRARÁN sin el aviso (sin correo, sin cliente, se facturará sin tarjeta) van a `sinAviso` con id, ventana y motivo; las que no se cobran, no", async () => {
    const hoy = MS("2027-12-05T09:00:00Z");
    const fin7 = S("2027-12-12T23:59:59Z");
    const sinTarjeta = { default_payment_method: null };
    const subs = [
      sub({ id: "sub_factura", ...sinTarjeta, trial_settings: { end_behavior: { missing_payment_method: "create_invoice" } } }),
      sub({ id: "sub_sin_correo", trial_end: fin7, customer: cliente({ email: null }) }),
      sub({ id: "sub_sin_cliente", customer: "cus_sin_expandir" }),
      sub({ id: "sub_se_cancela", ...sinTarjeta }),
      sub({ id: "sub_cancelada", cancel_at_period_end: true }),
      sub({ id: "sub_fuera", ...sinTarjeta, trial_settings: null, trial_end: S("2028-03-01T23:59:59Z") }),
    ];
    const { stripe, relecturas } = stripeFalso([subs]);
    const r = resendFalso(() => hoy);
    const res = await ejecutarAvisos({ stripe, enviar: r.enviar, ahora: hoy, esperar: sinEsperar });
    expect(r.llamadas).toEqual([]);
    expect(relecturas).toEqual([]);
    expect(res.sinAviso).toEqual([
      { suscripcion: "sub_factura", ventana: 30, motivo: "se_facturara_sin_tarjeta" },
      { suscripcion: "sub_sin_correo", ventana: 7, motivo: "sin_correo" },
      { suscripcion: "sub_sin_cliente", ventana: 30, motivo: "sin_cliente" },
    ]);
    expect(res.resumen.saltadas).toEqual({ se_facturara_sin_tarjeta: 1, sin_correo: 1, sin_cliente: 1, sin_tarjeta: 1, cancelada: 1, fuera_de_ventana: 1 });
    expect(JSON.stringify(res)).not.toMatch(/@/);
  });

  it("⛔ IDEMPOTENTE: el cron del día relanzado (o dos veces a la vez) no manda un segundo correo; el día siguiente ya no toca", async () => {
    let ahora = MS("2027-12-05T09:00:00Z");
    const { stripe } = stripeFalso([[sub()]]);
    const r = resendFalso(() => ahora);
    const correr = () => ejecutarAvisos({ stripe, enviar: r.enviar, ahora, esperar: sinEsperar });
    expect((await correr()).resumen.enviados).toBe(1);
    ahora = MS("2027-12-05T15:00:00Z");
    expect((await correr()).resumen.enviados).toBe(1); // Resend devuelve la respuesta de antes…
    ahora = MS("2027-12-05T23:59:59Z");
    await Promise.all([correr(), correr()]);
    expect(r.entregados).toHaveLength(1); // …y no manda otro.
    ahora = MS("2027-12-06T00:00:01Z");
    const manana = await correr();
    expect(manana.resumen.saltadas).toEqual({ fuera_de_ventana: 1 });
    expect(r.entregados).toHaveLength(1);
  });

  it("⛔ un año entero de crons diarios (y su reintento de la tarde): exactamente DOS correos, el de 30 y el de 7 días", async () => {
    for (const activacion of ["2027-01-04T10:00:00Z", "2027-02-28T10:00:00Z", "2028-02-29T10:00:00Z", "2027-03-31T10:00:00Z", "2027-12-31T22:00:00Z"]) {
      const finS = finDelAnoGratis(MS(activacion));
      let ahora = MS(activacion);
      const { stripe } = stripeFalso([[sub({ trial_end: finS })]]);
      const r = resendFalso(() => ahora);
      const dias: string[] = [];
      for (let dia = Math.floor(MS(activacion) / DIA_MS) + 1; dia <= Math.floor(finS / 86_400) + 2; dia++) {
        for (const hora of [9, 15]) {
          ahora = dia * DIA_MS + hora * 3600 * 1000;
          const antes = r.entregados.length;
          await ejecutarAvisos({ stripe, enviar: r.enviar, ahora, esperar: sinEsperar });
          if (r.entregados.length > antes) dias.push(new Date(ahora).toISOString().slice(0, 13));
        }
      }
      expect(r.entregados.map((e) => e.clave), activacion).toEqual([claveDelAviso("sub_1", 30, finS), claveDelAviso("sub_1", 7, finS)]);
      const dia30 = new Date((Math.floor(finS / 86_400) - 30) * DIA_MS).toISOString().slice(0, 10);
      const dia7 = new Date((Math.floor(finS / 86_400) - 7) * DIA_MS).toISOString().slice(0, 10);
      expect(dias, activacion).toEqual([`${dia30}T09`, `${dia7}T09`]);
    }
  });

  it("Resend responde 409 a la clave (otro cuerpo el mismo día): se cuenta como ya enviado, no como fallo", async () => {
    const hoy = MS("2027-12-05T09:00:00Z");
    const { stripe } = stripeFalso([[sub()]]);
    const enviar = vi.fn(async (): Promise<ResultadoEnvio> => ({ ok: false, motivo: "resend_409" }));
    const res = await ejecutarAvisos({ stripe, enviar, ahora: hoy, esperar: sinEsperar });
    expect(res.resumen).toMatchObject({ enviados: 0, yaEnviados: 1, fallos: 0 });
    expect(res.fallos).toEqual([]);
  });

  it("un correo que falla no para a los demás; el fallo lleva el id y el motivo, NUNCA el correo", async () => {
    const hoy = MS("2027-12-05T09:00:00Z");
    const { stripe } = stripeFalso([[sub({ id: "sub_a" }), sub({ id: "sub_b", customer: cliente({ email: "bo@beta.dev" }) })]]);
    const r = resendFalso(() => hoy, { fallarPara: "sub_a" });
    const res = await ejecutarAvisos({ stripe, enviar: r.enviar, ahora: hoy, esperar: sinEsperar });
    expect(r.entregados.map((e) => e.destinatario)).toEqual(["bo@beta.dev"]);
    expect(res.fallos).toEqual([{ suscripcion: "sub_a", ventana: 30, motivo: "resend_500" }]);
    expect(res.resumen).toMatchObject({ enviados: 1, fallos: 1 });
    expect(JSON.stringify(res)).not.toMatch(/@/);
    expect(lineaDelResumen(res.resumen)).not.toMatch(/@/);
  });

  it("un envío que LANZA (no debería: `enviarCorreoDeStartups` no lanza) cuenta como fallo y no para la pasada", async () => {
    const hoy = MS("2027-12-05T09:00:00Z");
    const { stripe } = stripeFalso([[sub({ id: "sub_a" }), sub({ id: "sub_b" })]]);
    const enviar = vi
      .fn<(c: CorreoCompuesto, d: string, k: string) => Promise<ResultadoEnvio>>()
      .mockRejectedValueOnce(Object.assign(new Error("ana@acme.io"), { name: "TypeError" }))
      .mockResolvedValueOnce({ ok: true });
    const res = await ejecutarAvisos({ stripe, enviar, ahora: hoy, esperar: sinEsperar });
    expect(res.fallos).toEqual([{ suscripcion: "sub_a", ventana: 30, motivo: "TypeError" }]);
    expect(res.resumen).toMatchObject({ enviados: 1, fallos: 1 });
  });

  it("sin poder leer el Price: no se manda un importe inventado (fallo `precio_ilegible`, con alerta en la ruta)", async () => {
    const hoy = MS("2027-12-05T09:00:00Z");
    const { stripe } = stripeFalso([[sub()]], { fallarPrecio: true });
    const r = resendFalso(() => hoy);
    const res = await ejecutarAvisos({ stripe, enviar: r.enviar, ahora: hoy, esperar: sinEsperar });
    expect(r.llamadas).toEqual([]);
    expect(res.fallos).toEqual([{ suscripcion: "sub_1", ventana: 30, motivo: "precio_ilegible" }]);
  });

  it("un Price por unidad no se vuelve a leer; los asientos de más se cobran (y se dicen)", async () => {
    const hoy = MS("2027-12-05T09:00:00Z");
    const porUnidad = precio({ id: "price_unidad", billing_scheme: "per_unit", unit_amount: 15_000 });
    const { stripe, preciosLeidos } = stripeFalso([
      [sub({ items: { object: "list", data: [{ id: "si", quantity: 3, price: porUnidad }] }, metadata: { programa: "startups", idioma: "en" } })],
    ]);
    const r = resendFalso(() => hoy);
    // Un Price de Team por unidad (como los anteriores de lib/billing/precios-anteriores.ts): en la lista que se acepta.
    await ejecutarAvisos({ stripe, enviar: r.enviar, ahora: hoy, esperar: sinEsperar, preciosDeTeam: new Set(["price_unidad"]) });
    expect(preciosLeidos).toEqual([]);
    expect(r.entregados[0]!.correo.texto).toContain(`${formatearPrecio("en", { amount: 45_000, currency: "eur" })} a year for 3 seats`);
  });

  it("en ENSAYO (`seco`) decide y compone, pero no manda nada", async () => {
    const hoy = MS("2027-12-05T09:00:00Z");
    const { stripe } = stripeFalso([[sub(), sub({ id: "sub_2" })]]);
    const r = resendFalso(() => hoy);
    const res = await ejecutarAvisos({ stripe, enviar: r.enviar, ahora: hoy, seco: true, esperar: sinEsperar });
    expect(r.llamadas).toEqual([]);
    expect(res.resumen).toMatchObject({ ensayo: true, ensayados: 2, enviados: 0, enVentana: { "30": 2, "7": 0 } });
  });

  it("la misma suscripción en dos páginas se cuenta y se avisa UNA vez", async () => {
    const hoy = MS("2027-12-05T09:00:00Z");
    const { stripe } = stripeFalso([[sub()], [sub()]]);
    const enviar = vi.fn(async (): Promise<ResultadoEnvio> => ({ ok: true }));
    const res = await ejecutarAvisos({ stripe, enviar, ahora: hoy, esperar: sinEsperar });
    expect(enviar).toHaveBeenCalledTimes(1);
    expect(res.resumen.revisadas).toBe(1);
  });

  it("si se acaba el plazo, lo que falta queda PENDIENTE (lo manda el reintento del mismo día, con la misma clave)", async () => {
    const hoy = MS("2027-12-05T09:00:00Z");
    const { stripe } = stripeFalso([[sub({ id: "sub_a" }), sub({ id: "sub_b" }), sub({ id: "sub_c" })]]);
    let pared = 0;
    const enviar = vi.fn(async (): Promise<ResultadoEnvio> => {
      pared += 150_000;
      return { ok: true };
    });
    const res = await ejecutarAvisos({ stripe, enviar, ahora: hoy, esperar: sinEsperar, reloj: () => pared, plazoDeEnvioMs: 240_000 });
    expect(enviar).toHaveBeenCalledTimes(2);
    expect(res.pendientes).toEqual(["sub_c"]);
    expect(res.resumen).toMatchObject({ enviados: 2, pendientes: 1 });
  });

  it("⛔ el plazo cuenta desde que EMPIEZA la petición: una lectura de Stripe lenta se come el margen y lo que falta queda PENDIENTE", async () => {
    const hoy = MS("2027-12-05T09:00:00Z");
    let pared = 1_000;
    // La búsqueda tarda 250 s (páginas lentas, reintentos): ya no hay tiempo para mandar nada.
    const { stripe, relecturas } = stripeFalso([[sub({ id: "sub_a" }), sub({ id: "sub_b" })]], { alBuscar: () => (pared += 250_000) });
    const enviar = vi.fn(async (): Promise<ResultadoEnvio> => ({ ok: true }));
    const res = await ejecutarAvisos({ stripe, enviar, ahora: hoy, esperar: sinEsperar, reloj: () => pared, plazoDeEnvioMs: 240_000 });
    expect(enviar).not.toHaveBeenCalled();
    expect(relecturas).toEqual([]);
    expect(res.pendientes).toEqual(["sub_a", "sub_b"]);
    expect(res.resumen).toMatchObject({ enviados: 0, pendientes: 2, enVentana: { "30": 2 } });
  });

  it("el plazo también cuenta el tiempo de la ruta antes de la pasada (`inicio`), y se mira otra vez antes de mandar", async () => {
    const hoy = MS("2027-12-05T09:00:00Z");
    // La petición empezó hace 239 s: queda margen para releer, pero la relectura tarda 5 s y ya no se manda.
    let pared = 239_000;
    const { stripe } = stripeFalso([[sub({ id: "sub_a" })]]);
    const relectura = stripe.subscriptions.retrieve;
    stripe.subscriptions.retrieve = async (...a) => {
      pared += 5_000;
      return relectura(...a);
    };
    const enviar = vi.fn(async (): Promise<ResultadoEnvio> => ({ ok: true }));
    const res = await ejecutarAvisos({ stripe, enviar, ahora: hoy, esperar: sinEsperar, reloj: () => pared, inicio: 0, plazoDeEnvioMs: 240_000 });
    expect(enviar).not.toHaveBeenCalled();
    expect(res.pendientes).toEqual(["sub_a"]);
    expect(res.resumen).toMatchObject({ enviados: 0, pendientes: 1, enVentana: { "30": 1 } });
  });

  it("la línea del registro: recuentos, sin correos ni ids", async () => {
    const hoy = MS("2027-12-05T09:00:00Z");
    const { stripe } = stripeFalso([[sub({ id: "sub_secreto_123" })]]);
    const res = await ejecutarAvisos({ stripe, enviar: async () => ({ ok: true }), ahora: hoy, esperar: sinEsperar });
    const linea = lineaDelResumen(res.resumen);
    expect(linea).toBe(
      "[startups/avisos] dia=2027-12-05 ensayo=false revisadas=1 completo=true ventana(30d=1,7d=0) enviados=1 ya_enviados=0 ensayados=0 fallos=0 pendientes=0 saltadas()",
    );
    expect(linea).not.toMatch(/@|sub_/);
  });
});
