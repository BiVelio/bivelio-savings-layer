import { readFileSync } from "node:fs";

import type Stripe from "stripe";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  COLUMNAS_DEL_CSV,
  HISTORIAL,
  cargarHistorial,
  celdaCsv,
  contarHistorial,
  diasHasta,
  enlaceAlPanelDeStripe,
  estadoDelHistorial,
  filaDeLaSuscripcion,
  filasDelHistorial,
  haPagado,
  historialACsv,
  leerSesionesDelPrograma,
  leerSuscripcionesDelPrograma,
  nombreDelCsv,
  proximasEnTerminar,
  resumenDelFallo,
  sesionesSinCompletar,
  sociosDelEntorno,
  terminaPronto,
  type StripeDelHistorial,
} from "./startups-historial";

/**
 * UNTWICE FOR STARTUPS · EL HISTÓRICO DEL PROGRAMA (lib/billing/startups-historial.ts).
 *
 * Lo que se prueba: que un objeto de Stripe se convierte en la fila que se ve
 * (dominio, nombre de facturación, código, estado y desenlace en palabras,
 * fechas, asientos, qué pasa al acabar el año gratis —se le cobra, se le
 * factura sin tarjeta o se cancela sola— y el «emitido por ti»), los totales,
 * las que acaban pronto, las sesiones abiertas sin completar, el CSV (con las
 * fórmulas desactivadas también tras un «;»), los nombres de los socios desde
 * la variable privada, el tope de la paginación, las listas de sesiones por
 * estado, el plazo total y la guarda: quien no emite no recibe NADA y Stripe
 * ni se crea.
 *
 * Stripe es de pega (la forma documentada de Subscription, Customer, Invoice y
 * Checkout.Session); ninguna llamada sale. Los dominios y nombres son de
 * ejemplo.
 */

const AHORA = Date.parse("2027-03-01T10:00:00Z");
const S = (iso: string) => Math.floor(Date.parse(iso) / 1000);
const DIA_S = 24 * 3600;
const YO = "22222222-2222-4222-8222-222222222222";
const OTRO = "33333333-3333-4333-8333-333333333333";
const SIN_SOCIOS = new Map<string, string>();
const CTX = { usuarioId: YO, socios: SIN_SOCIOS, ahoraMs: AHORA };

const cliente = (o: Record<string, unknown> = {}) =>
  ({
    id: "cus_A1",
    object: "customer",
    name: "Acme Robotics SL",
    email: "ana@acme.io",
    address: { country: "ES" },
    default_source: null,
    invoice_settings: { custom_fields: null, default_payment_method: null, footer: null, rendering_options: null },
    ...o,
  }) as unknown as Stripe.Customer;

const factura = (o: Record<string, unknown> = {}) =>
  ({ id: "in_1", object: "invoice", status: "paid", amount_due: 0, amount_paid: 0, created: S("2027-01-04T10:05:00Z"), ...o }) as unknown as Stripe.Invoice;

const sub = (o: Partial<Record<keyof Stripe.Subscription, unknown>> = {}) =>
  ({
    id: "sub_1Acme",
    object: "subscription",
    status: "trialing",
    livemode: true,
    created: S("2027-01-04T10:05:00Z"),
    trial_start: S("2027-01-04T10:05:00Z"),
    trial_end: S("2028-01-04T23:59:59Z"),
    trial_settings: { end_behavior: { missing_payment_method: "cancel" } },
    ended_at: null,
    cancel_at: null,
    cancel_at_period_end: false,
    canceled_at: null,
    cancellation_details: { comment: null, feedback: null, reason: null },
    default_payment_method: null,
    default_source: null,
    latest_invoice: factura(),
    customer: cliente(),
    items: { object: "list", data: [{ id: "si_1", quantity: 10, price: { id: "price_team_y" } }] },
    metadata: { programa: "startups", socio: "p01", dominio: "acme.io", vale_id: "vale_AAAAAAAAAAAAAAAA", emisor: YO, org_id: "o", user_id: "u", plan: "equipo" },
    ...o,
  }) as unknown as Stripe.Subscription;

const sesion = (o: Partial<Record<keyof Stripe.Checkout.Session, unknown>> = {}) =>
  ({
    id: "cs_test_1",
    object: "checkout.session",
    status: "expired",
    livemode: true,
    created: S("2027-02-27T09:00:00Z"),
    expires_at: S("2027-02-28T09:00:00Z"),
    subscription: null,
    customer_details: null,
    customer_email: "bea@beta.dev",
    metadata: { programa: "startups", socio: "p02", dominio: "beta.dev", vale_id: "vale_BBBBBBBBBBBBBBBB", emisor: OTRO, email: "bea@beta.dev" },
    ...o,
  }) as unknown as Stripe.Checkout.Session;

afterEach(() => {
  vi.restoreAllMocks();
});

describe("los socios: nombres solo desde BVSALA_STARTUPS_SOCIOS", () => {
  it("lee «p01=Nombre;p02=Otro», con espacios, mayúsculas en el código y un «=» dentro del nombre", () => {
    const m = sociosDelEntorno({ BVSALA_STARTUPS_SOCIOS: " p01 = Socio Uno ; P02=Socio=Dos;p003=Tres " });
    expect([...m.entries()]).toEqual([
      ["p01", "Socio Uno"],
      ["p02", "Socio=Dos"],
      ["p003", "Tres"],
    ]);
  });

  it("descarta lo que no tiene forma: sin «=», código que no es pNN, nombre vacío; el primero de cada código gana", () => {
    const m = sociosDelEntorno({ BVSALA_STARTUPS_SOCIOS: "p01=Uno;basura;x01=Nope;p1=Corto;p02=;p01=Repetido;;p04=\u0007Con\u0000control" });
    expect([...m.entries()]).toEqual([
      ["p01", "Uno"],
      ["p04", "Concontrol"],
    ]);
  });

  it("sin la variable, o vacía: ningún nombre (solo los códigos opacos)", () => {
    expect(sociosDelEntorno({}).size).toBe(0);
    expect(sociosDelEntorno({ BVSALA_STARTUPS_SOCIOS: "" }).size).toBe(0);
  });

  it("recorta un nombre larguísimo a 80 caracteres", () => {
    expect(sociosDelEntorno({ BVSALA_STARTUPS_SOCIOS: `p01=${"x".repeat(300)}` }).get("p01")).toHaveLength(80);
  });

  it("el repo público no lleva el mapa: en el código solo está el ejemplo de la variable", () => {
    const fuente = readFileSync(new URL("./startups-historial.ts", import.meta.url), "utf8");
    const nombres = new Set([...fuente.matchAll(/p\d{2,4}=([^;»"'`\s]+)/g)].map((m) => m[1]));
    expect([...nombres].sort()).toEqual(["Nombre", "Otro"]);
  });
});

describe("de una suscripción de Stripe a una fila", () => {
  it("la fila de un año gratis recién activado (sin tarjeta y con la cancelación automática)", () => {
    const f = filaDeLaSuscripcion(sub(), CTX);
    expect(f).toEqual({
      id: "sub_1Acme",
      empresa: "Acme Robotics SL",
      pais: "ES",
      dominio: "acme.io",
      correo: "ana@acme.io",
      socio: "p01",
      nombreDelSocio: null,
      valeId: "vale_AAAAAAAAAAAAAAAA",
      estado: "trial",
      estadoEnStripe: "trialing",
      activadaEl: S("2027-01-04T10:05:00Z"),
      gratisHasta: S("2028-01-04T23:59:59Z"),
      terminadaEl: null,
      cancelaAlFinal: false,
      asientos: 10,
      metodoDePago: false,
      alAcabar: "auto_cancel",
      haPagado: false,
      emitidaPorTi: true,
      emitidaPorOtro: false,
      clienteBorrado: false,
      modoPrueba: false,
      enlace: "https://dashboard.stripe.com/subscriptions/sub_1Acme",
    });
  });

  it("con el nombre del socio si la variable lo trae", () => {
    expect(filaDeLaSuscripcion(sub(), { ...CTX, socios: new Map([["p01", "Socio Uno"]]) }).nombreDelSocio).toBe("Socio Uno");
  });

  it("el país de facturación: solo un código ISO de dos letras", () => {
    expect(filaDeLaSuscripcion(sub({ customer: cliente({ address: { country: "Spain" } }) }), CTX).pais).toBeNull();
    expect(filaDeLaSuscripcion(sub({ customer: cliente({ address: null }) }), CTX).pais).toBeNull();
  });

  it("el aviso D5/C2: en el año gratis y con tarjeta predeterminada (del cliente o de la suscripción) → se le cobrará", () => {
    const delCliente = filaDeLaSuscripcion(sub({ customer: cliente({ invoice_settings: { default_payment_method: "pm_1" } }) }), CTX);
    expect(delCliente.metodoDePago).toBe(true);
    expect(delCliente.alAcabar).toBe("charge");
    expect(filaDeLaSuscripcion(sub({ customer: cliente({ default_source: "card_1" }) }), CTX).alAcabar).toBe("charge");
    expect(filaDeLaSuscripcion(sub({ default_payment_method: "pm_2" }), CTX).alAcabar).toBe("charge");
    expect(filaDeLaSuscripcion(sub({ default_payment_method: { id: "pm_3", object: "payment_method" } }), CTX).alAcabar).toBe("charge");
  });

  it("sin tarjeta y SIN la cancelación automática (respaldo B sin «Cancel immediately»): se le facturará", () => {
    const sinCancelar = filaDeLaSuscripcion(sub({ trial_settings: { end_behavior: { missing_payment_method: "create_invoice" } } }), CTX);
    expect([sinCancelar.metodoDePago, sinCancelar.alAcabar]).toEqual([false, "invoice"]);
    // Sin `trial_settings`, Stripe hace lo de por defecto: emitir la factura. También es el aviso.
    expect(filaDeLaSuscripcion(sub({ trial_settings: null }), CTX).alAcabar).toBe("invoice");
    expect(filaDeLaSuscripcion(sub({ trial_settings: { end_behavior: { missing_payment_method: "pause" } } }), CTX).alAcabar).toBe("pause");
    // Con tarjeta, lo que manda es la tarjeta: se le cobra.
    expect(
      filaDeLaSuscripcion(sub({ default_payment_method: "pm_1", trial_settings: { end_behavior: { missing_payment_method: "create_invoice" } } }), CTX).alAcabar,
    ).toBe("charge");
  });

  it("con la baja pedida antes del cobro: ni se cobra ni se factura; después del cobro, sí se cobra; de pago, nada", () => {
    const tarjeta = { default_payment_method: "pm_1" };
    expect(filaDeLaSuscripcion(sub({ ...tarjeta, cancel_at_period_end: true }), CTX).alAcabar).toBe("cancel_requested");
    expect(filaDeLaSuscripcion(sub({ ...tarjeta, cancel_at: S("2027-06-01T00:00:00Z") }), CTX).alAcabar).toBe("cancel_requested");
    expect(filaDeLaSuscripcion(sub({ trial_settings: null, cancel_at_period_end: true }), CTX).alAcabar).toBe("cancel_requested");
    // Un `cancel_at` DESPUÉS del final de la prueba no evita el primer cobro.
    expect(filaDeLaSuscripcion(sub({ ...tarjeta, cancel_at: S("2028-06-01T00:00:00Z") }), CTX).alAcabar).toBe("charge");
    const dePago = filaDeLaSuscripcion(sub({ ...tarjeta, status: "active" }), CTX);
    expect([dePago.metodoDePago, dePago.alAcabar, dePago.haPagado]).toEqual([true, null, true]);
  });

  it("un cliente sin expandir o borrado: sin nombre, correo ni país, y el borrado se marca", () => {
    const sinExpandir = filaDeLaSuscripcion(sub({ customer: "cus_A1" }), CTX);
    expect([sinExpandir.empresa, sinExpandir.correo, sinExpandir.pais, sinExpandir.clienteBorrado]).toEqual([null, null, null, false]);
    const borrado = filaDeLaSuscripcion(sub({ customer: { id: "cus_A1", object: "customer", deleted: true } }), CTX);
    expect([borrado.empresa, borrado.correo, borrado.clienteBorrado, borrado.metodoDePago]).toEqual([null, null, true, false]);
  });

  it("«emitido por ti» si `metadata.emisor` es quien mira (sin distinguir mayúsculas); «por otro» si es otro; ninguno sin emisor", () => {
    const deOtro = filaDeLaSuscripcion(sub(), { ...CTX, usuarioId: OTRO });
    expect([deOtro.emitidaPorTi, deOtro.emitidaPorOtro]).toEqual([false, true]);
    expect(filaDeLaSuscripcion(sub(), { ...CTX, usuarioId: YO.toUpperCase() }).emitidaPorTi).toBe(true);
    const sinEmisor = filaDeLaSuscripcion(sub({ metadata: { programa: "startups" } }), CTX);
    expect([sinEmisor.emitidaPorTi, sinEmisor.emitidaPorOtro]).toEqual([false, false]);
    expect(filaDeLaSuscripcion(sub(), { ...CTX, usuarioId: "" }).emitidaPorTi).toBe(false);
  });

  it("modo de prueba: el enlace lleva /test/; un id sin forma no da enlace", () => {
    expect(filaDeLaSuscripcion(sub({ livemode: false }), CTX).enlace).toBe("https://dashboard.stripe.com/test/subscriptions/sub_1Acme");
    expect(filaDeLaSuscripcion(sub({ livemode: false }), CTX).modoPrueba).toBe(true);
    expect(enlaceAlPanelDeStripe("sub_../../x", true)).toBeNull();
    expect(enlaceAlPanelDeStripe("javascript:alert(1)", true)).toBeNull();
  });

  it("asientos: la suma de las líneas; sin cantidades, null (nunca un 0 inventado)", () => {
    expect(filaDeLaSuscripcion(sub({ items: { data: [{ quantity: 10 }, { quantity: 2 }] } }), CTX).asientos).toBe(12);
    expect(filaDeLaSuscripcion(sub({ items: { data: [{}] } }), CTX).asientos).toBeNull();
  });

  it("filas: sin repetir id y de la más reciente a la más antigua", () => {
    const filas = filasDelHistorial(
      [sub({ id: "sub_1Viejo", created: 100 }), sub({ id: "sub_1Nuevo", created: 300 }), sub({ id: "sub_1Viejo", created: 100 }), sub({ id: "sub_1Medio", created: 200 })],
      CTX,
    );
    expect(filas.map((f) => f.id)).toEqual(["sub_1Nuevo", "sub_1Medio", "sub_1Viejo"]);
  });
});

describe("el estado y el desenlace en palabras", () => {
  // El año gratis de estas acabó el 4-01-2027; «ahora» es el 1-03-2027.
  const FIN = S("2027-01-04T23:59:59Z");
  const tras = (dias: number) => FIN + dias * DIA_S;
  const terminada = (o: Record<string, unknown>) => sub({ status: "canceled", trial_end: FIN, ...o });
  const estado = (o: Record<string, unknown>) => estadoDelHistorial(sub({ trial_end: FIN, ...o }), AHORA);

  it("los estados sencillos", () => {
    expect(["trialing", "active", "incomplete", "incomplete_expired", "paused", "algo_nuevo"].map((status) => estado({ status }))).toEqual([
      "trial",
      "paid",
      "pending",
      "cancelled",
      "paused",
      "other",
    ]);
  });

  it("terminó con el año gratis (sin tarjeta, D5): «año gratis terminado», no una baja", () => {
    expect(estadoDelHistorial(terminada({ ended_at: FIN, canceled_at: FIN }), AHORA)).toBe("trial_ended");
    // Unos minutos o un día de margen siguen siendo el final del año gratis.
    expect(estadoDelHistorial(terminada({ ended_at: tras(1) }), AHORA)).toBe("trial_ended");
    expect(estadoDelHistorial(terminada({ ended_at: FIN - 3600 }), AHORA)).toBe("trial_ended");
  });

  it("canceló durante el año gratis", () => {
    expect(estadoDelHistorial(terminada({ ended_at: S("2026-09-10T00:00:00Z") }), AHORA)).toBe("cancelled_in_trial");
  });

  it("canceló después de pagar: la última factura está pagada y con importe", () => {
    const pagada = factura({ status: "paid", amount_due: 129000, amount_paid: 129000, created: FIN });
    expect(estadoDelHistorial(terminada({ ended_at: tras(30), latest_invoice: pagada }), AHORA)).toBe("cancelled_after_paying");
  });

  it("el primer cobro falló: en impago dentro del primer año, o cancelada por impago o con la factura sin pagar", () => {
    const abierta = factura({ status: "open", amount_due: 129000, amount_paid: 0, created: FIN });
    expect(estado({ status: "past_due", latest_invoice: abierta })).toBe("first_payment_failed");
    expect(estado({ status: "unpaid", latest_invoice: abierta })).toBe("first_payment_failed");
    expect(estadoDelHistorial(terminada({ ended_at: tras(20), cancellation_details: { reason: "payment_failed" } }), AHORA)).toBe("first_payment_failed");
    expect(estadoDelHistorial(terminada({ ended_at: tras(20), latest_invoice: abierta, cancellation_details: { reason: "cancellation_requested" } }), AHORA)).toBe(
      "first_payment_failed",
    );
    // Justo al final del año gratis, por impago (sin reintentos): primer cobro fallido, no «año gratis terminado».
    expect(estadoDelHistorial(terminada({ ended_at: FIN, cancellation_details: { reason: "payment_failed" } }), AHORA)).toBe("first_payment_failed");
  });

  it("una renovación atrasada (más de un año después del año gratis) es pago atrasado, no el primer cobro", () => {
    const masTarde = Date.parse("2028-02-01T00:00:00Z");
    expect(estadoDelHistorial(sub({ status: "past_due", trial_end: FIN }), masTarde)).toBe("past_due");
    expect(estadoDelHistorial(sub({ status: "unpaid", trial_end: FIN }), masTarde)).toBe("unpaid");
  });

  it("sin datos para decir más: cancelada a secas", () => {
    expect(estadoDelHistorial(terminada({ trial_end: null, ended_at: tras(1) }), AHORA)).toBe("cancelled");
    expect(estadoDelHistorial(terminada({ ended_at: null, canceled_at: null }), AHORA)).toBe("cancelled");
    // Después del año gratis, sin factura expandida ni motivo de impago: no se inventa que pagó.
    expect(estadoDelHistorial(terminada({ ended_at: tras(20), latest_invoice: "in_1", cancellation_details: { reason: "cancellation_requested" } }), AHORA)).toBe("cancelled");
  });

  it("pagó alguna vez: de pago, renovación atrasada o canceló después de pagar; nunca el primer cobro fallido ni el año gratis", () => {
    expect((["paid", "past_due", "unpaid", "cancelled_after_paying"] as const).every(haPagado)).toBe(true);
    expect((["trial", "first_payment_failed", "trial_ended", "cancelled_in_trial", "cancelled", "pending"] as const).some(haPagado)).toBe(false);
  });

  it("la fila de una terminada: «terminó el» y su estado", () => {
    const f = filaDeLaSuscripcion(terminada({ ended_at: FIN }), CTX);
    expect([f.estado, f.terminadaEl, f.gratisHasta, f.alAcabar, f.haPagado]).toEqual(["trial_ended", FIN, FIN, null, false]);
  });
});

describe("los totales y las que acaban pronto", () => {
  const FIN = S("2027-01-04T23:59:59Z");
  const meta = (dominio: string, socio?: string) => ({ programa: "startups", dominio, ...(socio ? { socio } : {}) });
  const pagada = factura({ status: "paid", amount_due: 129000, amount_paid: 129000, created: FIN });
  const filas = filasDelHistorial(
    [
      sub({ id: "sub_1A", metadata: meta("a.io", "p01"), trial_end: S("2027-03-20T23:59:59Z") }),
      sub({ id: "sub_1B", metadata: meta("b.io", "p01"), default_payment_method: "pm_1", trial_end: S("2027-03-02T23:59:59Z") }),
      sub({ id: "sub_1C", status: "active", metadata: meta("c.io", "p02") }),
      sub({ id: "sub_1D", status: "past_due", trial_end: FIN, metadata: meta("d.io", "p02") }),
      sub({ id: "sub_1E", status: "canceled", trial_end: S("2027-12-01T23:59:59Z"), ended_at: S("2027-02-01T00:00:00Z"), metadata: meta("e.io", "p02") }),
      // La misma empresa que E, otra vez (un alta manual después de cancelar), sin la cancelación automática.
      sub({ id: "sub_1E2", metadata: meta("e.io", "p02"), trial_settings: null, trial_end: S("2027-12-01T23:59:59Z") }),
      sub({ id: "sub_1F", metadata: meta("f.io"), trial_end: S("2027-04-04T23:59:59Z") }),
      sub({ id: "sub_1G", status: "canceled", trial_end: FIN, ended_at: FIN, metadata: meta("g.io", "p01") }),
      sub({ id: "sub_1H", status: "canceled", trial_end: S("2026-01-04T23:59:59Z"), ended_at: S("2026-06-01T00:00:00Z"), latest_invoice: pagada, metadata: meta("h.io", "p02") }),
    ],
    CTX,
  );

  it("cuenta EMPRESAS distintas por cifra: en su año gratis, convertidas, sin pasar a pago, bajas; y lo que pasará al acabar", () => {
    const c = contarHistorial(filas, AHORA);
    expect({ ...c, porSocio: undefined }).toEqual({
      empresas: 8,
      suscripciones: 9,
      enPrueba: 4, // a, b, e (la segunda), f
      seCobraran: 1, // b
      seFacturaran: 1, // e (sin la cancelación automática)
      convertidas: 2, // c (de pago) y h (canceló después de pagar)
      conProblemasDePago: 0, // d es el primer cobro, no una renovación
      sinPasarAPago: 2, // d (primer cobro fallido) y g (año gratis terminado)
      primerCobroFallido: 1,
      bajas: 2, // e (durante el año gratis) y h (después de pagar)
      bajasTrasPagar: 1,
      proximas: 3,
      porSocio: undefined,
    });
  });

  it("por código: las mismas cifras, por empresas; más empresas primero, «sin código» al final", () => {
    expect(contarHistorial(filas, AHORA).porSocio).toEqual([
      { socio: "p02", nombre: null, empresas: 4, enPrueba: 1, convertidas: 2, sinPasarAPago: 1, bajas: 2 },
      { socio: "p01", nombre: null, empresas: 3, enPrueba: 2, convertidas: 0, sinPasarAPago: 1, bajas: 0 },
      { socio: null, nombre: null, empresas: 1, enPrueba: 1, convertidas: 0, sinPasarAPago: 0, bajas: 0 },
    ]);
  });

  it("las próximas: solo en el año gratis, sin las ya pasadas, la que menos le queda primero", () => {
    expect(proximasEnTerminar(filas, AHORA).map((f) => f.id)).toEqual(["sub_1B", "sub_1A", "sub_1F"]);
    const pasada = filaDeLaSuscripcion(sub({ trial_end: S("2027-02-28T23:59:59Z") }), CTX);
    expect(terminaPronto(pasada, AHORA)).toBe(false);
    const enElBorde = filaDeLaSuscripcion(sub({ trial_end: Math.floor(AHORA / 1000) + 35 * DIA_S }), CTX);
    expect(terminaPronto(enElBorde, AHORA)).toBe(true);
    const fuera = filaDeLaSuscripcion(sub({ trial_end: Math.floor(AHORA / 1000) + 35 * DIA_S + 1 }), CTX);
    expect(terminaPronto(fuera, AHORA)).toBe(false);
  });

  it("los días que faltan, por días de calendario en UTC: hoy 0, mañana 1", () => {
    expect(diasHasta(S("2027-03-01T23:59:59Z"), AHORA)).toBe(0);
    expect(diasHasta(S("2027-03-02T23:59:59Z"), AHORA)).toBe(1);
    expect(diasHasta(S("2027-03-31T23:59:59Z"), AHORA)).toBe(30);
    expect(diasHasta(S("2027-02-01T23:59:59Z"), AHORA)).toBe(0);
  });

  it("sin filas: todo a cero y ninguna próxima", () => {
    expect(contarHistorial([], AHORA)).toMatchObject({ empresas: 0, suscripciones: 0, enPrueba: 0, convertidas: 0, bajas: 0, porSocio: [] });
  });
});

describe("las sesiones abiertas sin completar", () => {
  const filas = filasDelHistorial([sub()], CTX);

  it("solo las del programa, sin suscripción y no completas; abierta si aún no caduca", () => {
    const r = sesionesSinCompletar(
      [
        sesion(),
        sesion({ id: "cs_otro_producto", metadata: { plan: "pro" } }),
        sesion({ id: "cs_completa", status: "complete", subscription: "sub_x", metadata: { programa: "startups", dominio: "gamma.dev" } }),
        sesion({ id: "cs_con_sub", status: "expired", subscription: "sub_y", metadata: { programa: "startups", dominio: "delta.dev" } }),
        sesion({ id: "cs_abierta", status: "open", expires_at: S("2027-03-02T09:00:00Z"), metadata: { programa: "startups", dominio: "omega.dev", emisor: YO, socio: "p03" } }),
      ],
      filas,
      CTX,
    );
    // Mismo `created`: a igualdad, por id.
    expect(r.map((s) => [s.id, s.estado, s.dominio, s.emitidaPorTi, s.emitidaPorOtro])).toEqual([
      ["cs_abierta", "abierta", "omega.dev", true, false],
      ["cs_test_1", "caducada", "beta.dev", false, true],
    ]);
  });

  it("fuera las de una empresa que ya tiene suscripción (por dominio o por vale), aunque esa sesión caducara", () => {
    const r = sesionesSinCompletar(
      [
        sesion({ id: "cs_acme_dominio", metadata: { programa: "startups", dominio: "ACME.io" } }),
        sesion({ id: "cs_acme_vale", metadata: { programa: "startups", dominio: "otra.io", vale_id: "vale_AAAAAAAAAAAAAAAA" } }),
      ],
      filas,
      CTX,
    );
    expect(r).toEqual([]);
  });

  it("una por dominio, la más reciente; el correo de la metadata primero", () => {
    const r = sesionesSinCompletar(
      [
        sesion({ id: "cs_vieja", created: S("2027-02-10T00:00:00Z") }),
        sesion({ id: "cs_nueva", created: S("2027-02-20T00:00:00Z"), customer_details: { email: "otro@beta.dev" } }),
      ],
      filas,
      CTX,
    );
    expect(r.map((s) => [s.id, s.correo])).toEqual([["cs_nueva", "bea@beta.dev"]]);
    const sinMeta = sesionesSinCompletar([sesion({ metadata: { programa: "startups", dominio: "beta.dev" }, customer_details: { email: "c@beta.dev" } })], filas, CTX);
    expect(sinMeta[0]!.correo).toBe("c@beta.dev");
  });
});

/** Parte una línea como lo haría una hoja de cálculo que NO respeta las comillas (lo peor): por `sep`, sin más. */
const partirSinComillas = (linea: string, sep: string) => linea.split(sep);

/** Parte una línea de CSV como dice el RFC 4180 (comillas dobladas dentro), por comas. */
function partirCsv(linea: string): string[] {
  const celdas: string[] = [];
  let actual = "";
  let dentro = false;
  for (let i = 0; i < linea.length; i++) {
    const c = linea[i]!;
    if (dentro) {
      if (c === '"' && linea[i + 1] === '"') {
        actual += '"';
        i++;
      } else if (c === '"') dentro = false;
      else actual += c;
    } else if (c === '"') dentro = true;
    else if (c === ",") {
      celdas.push(actual);
      actual = "";
    } else actual += c;
  }
  celdas.push(actual);
  return celdas;
}

/** ¿Empieza este trozo (quitando espacios y comillas) por algo que abre una fórmula? */
const abreFormula = (trozo: string) => /^[\s"]*[=+\-@＝＋－＠]/.test(trozo);

describe("el CSV", () => {
  it("neutraliza las fórmulas al principio: = + - @, tabulador y retorno (también tras espacios o comillas)", () => {
    expect(celdaCsv("=HYPERLINK(\"http://x\",\"y\")")).toBe(`"'=HYPERLINK(""http://x"",""y"")"`);
    expect(celdaCsv("+34 600")).toBe(`"'+34 600"`);
    expect(celdaCsv("-2+3")).toBe(`"'-2+3"`);
    expect(celdaCsv("@SUM(A1)")).toBe(`"'@SUM(A1)"`);
    expect(celdaCsv("\tcmd")).toBe(`"'\tcmd"`);
    expect(celdaCsv("  =1")).toBe(`"'  =1"`);
    expect(celdaCsv("＝1")).toBe(`"'＝1"`);
    expect(celdaCsv('"=1"')).toBe(`"'""=1"""`);
  });

  it("y DENTRO del valor, tras cualquier separador posible: «;» (Excel en español), «,», «|», tabulador o salto", () => {
    expect(celdaCsv("Acme;=1+1;")).toBe(`"Acme;'=1+1;"`);
    expect(celdaCsv("x;@SUM(1)")).toBe(`"x;'@SUM(1)"`);
    expect(celdaCsv("Acme;=cmd|' /C calc'!A0;")).toBe(`"Acme;'=cmd|' /C calc'!A0;"`);
    expect(celdaCsv("Acme; =IMAGE(1)")).toBe(`"Acme; '=IMAGE(1)"`);
    expect(celdaCsv('Acme;"=1+1"')).toBe(`"Acme;""'=1+1"""`);
    expect(celdaCsv("a,=1")).toBe(`"a,'=1"`);
    expect(celdaCsv("a|+1")).toBe(`"a|'+1"`);
    expect(celdaCsv("a\r=1")).toBe(`"a\r'=1"`);
    expect(celdaCsv("\r=1")).toBe(`"'\r'=1"`);
  });

  it("todas las celdas entre comillas (OWASP); los textos normales, tal cual dentro", () => {
    expect(celdaCsv("Acme Robotics SL")).toBe(`"Acme Robotics SL"`);
    expect(celdaCsv("Acme, Inc.")).toBe(`"Acme, Inc."`);
    expect(celdaCsv('Dice "hola"')).toBe(`"Dice ""hola"""`);
    expect(celdaCsv(10)).toBe(`"10"`);
    expect(celdaCsv(true)).toBe(`"yes"`);
    expect(celdaCsv(null)).toBe(`""`);
    expect(celdaCsv("a@b.io")).toBe(`"a@b.io"`);
    expect(celdaCsv("my-site.io")).toBe(`"my-site.io"`);
  });

  it("un nombre de empresa malicioso no abre ninguna fórmula, se parta la línea por «,» (bien) o por «;» (Excel en español)", () => {
    const malos = ["Acme;=IMAGE(CHAR(104)&C5);", "Acme;=HYPERLINK(CHAR(104)&C5);", "x;@SUM(1)", "y; -2+3", 'z;"=1"', "w|=1", "=1;+2;-3;@4"];
    for (const nombre of malos) {
      const filas = filasDelHistorial([sub({ customer: cliente({ name: nombre }) })], CTX);
      const linea = historialACsv(filas).slice(1).split("\r\n")[1]!;
      // Bien partida (por comas, con comillas): una celda, la de la empresa, con el texto.
      const celdas = partirCsv(linea);
      expect(celdas).toHaveLength(COLUMNAS_DEL_CSV.length);
      expect(celdas[1]!.replace(/'/g, "")).toBe(nombre.replace(/'/g, ""));
      // Partida a lo bruto por «;» o por «|»: ningún trozo empieza por algo que abra una fórmula.
      for (const sep of [";", "|", ","]) {
        for (const trozo of partirSinComillas(linea, sep)) expect(abreFormula(trozo), `${sep} ${trozo}`).toBe(false);
      }
    }
  });

  it("la cabecera es la PRIMERA línea (sin comentarios), fechas ISO, una fila por suscripción", () => {
    const filas = filasDelHistorial([sub({ customer: cliente({ name: "=cmd|' /C calc'!A0" }) })], { ...CTX, socios: new Map([["p01", "Socio Uno"]]) });
    const csv = historialACsv(filas);
    expect(csv.startsWith("﻿")).toBe(true);
    expect(csv).not.toContain("#");
    const lineas = csv.slice(1).trimEnd().split("\r\n");
    expect(lineas[0]).toBe(COLUMNAS_DEL_CSV.map((c) => `"${c}"`).join(","));
    expect(lineas[1]).toBe(
      [
        "acme.io",
        "'=cmd|' /C calc'!A0",
        "ES",
        "ana@acme.io",
        "p01",
        "Socio Uno",
        "trial",
        "trialing",
        "2027-01-04",
        "2028-01-04",
        "",
        "auto_cancel",
        "10",
        "no",
        "no",
        "no",
        "yes",
        "no",
        "sub_1Acme",
        "https://dashboard.stripe.com/subscriptions/sub_1Acme",
      ]
        .map((c) => `"${c}"`)
        .join(","),
    );
    expect(lineas).toHaveLength(2);
  });

  it("el nombre del fichero lleva la fecha de la lectura; si no está completo, lo dice el nombre", () => {
    expect(nombreDelCsv(AHORA)).toBe("untwice-startups-2027-03-01.csv");
    expect(nombreDelCsv(AHORA, false)).toBe(`untwice-startups-2027-03-01-first-${HISTORIAL.maxSuscripciones}.csv`);
  });
});

/** Un Stripe de pega con N suscripciones del programa, en páginas de 100, y una lista de sesiones (filtrada por estado, como Stripe). */
function stripeDePega(
  o: {
    subs?: number;
    sesiones?: Stripe.Checkout.Session[];
    fallarEnLaPagina?: number;
    fallarSesiones?: boolean;
    sinNextPage?: boolean;
    /** Cada página de suscripciones tarda esto (ms). */
    lentitud?: number;
    /** La búsqueda (o la lista de sesiones) no contesta nunca. */
    colgarBusqueda?: boolean;
    colgarSesiones?: boolean;
  } = {},
) {
  const todas = Array.from({ length: o.subs ?? 0 }, (_, i) => sub({ id: `sub_1N${i}`, created: 1_000_000 + i }));
  const busquedas: Stripe.SubscriptionSearchParams[] = [];
  const opciones: (Stripe.RequestOptions | undefined)[] = [];
  const listados: Stripe.Checkout.SessionListParams[] = [];
  const nunca = new Promise<never>(() => {});
  const stripe: StripeDelHistorial = {
    subscriptions: {
      search: async (params, opts) => {
        busquedas.push(params);
        opciones.push(opts);
        if (o.colgarBusqueda) return nunca;
        if (o.lentitud) await new Promise((r) => setTimeout(r, o.lentitud));
        const pagina = params.page ? Number(params.page.replace("pag_", "")) : 0;
        if (o.fallarEnLaPagina === pagina) throw Object.assign(new Error("Stripe dijo algo con ana@acme.io"), { type: "StripeAPIError", statusCode: 500, requestId: "req_1" });
        const limite = params.limit ?? 10;
        const data = todas.slice(pagina * limite, (pagina + 1) * limite);
        const has_more = (pagina + 1) * limite < todas.length;
        return { object: "search_result", url: "/v1/subscriptions/search", data, has_more, next_page: has_more && !o.sinNextPage ? `pag_${pagina + 1}` : null } as Stripe.ApiSearchResult<Stripe.Subscription>;
      },
    },
    checkout: {
      sessions: {
        list: async (params) => {
          listados.push(params);
          if (o.colgarSesiones) return nunca;
          if (o.fallarSesiones) throw Object.assign(new Error("caído"), { type: "StripeConnectionError" });
          const lista = (o.sesiones ?? []).filter((s) => !params.status || s.status === params.status);
          const desde = params.starting_after ? lista.findIndex((s) => s.id === params.starting_after) + 1 : 0;
          const data = lista.slice(desde, desde + (params.limit ?? 10));
          return { object: "list", url: "/v1/checkout/sessions", data, has_more: desde + data.length < lista.length } as Stripe.ApiList<Stripe.Checkout.Session>;
        },
      },
    },
  };
  return { stripe, busquedas, opciones, listados };
}

describe("la lectura de Stripe: paginación con tope, sesiones por estado", () => {
  it("la consulta exacta, de 100 en 100, con el cliente y la última factura expandidos, un corte de tiempo y un solo reintento", async () => {
    const { stripe, busquedas, opciones } = stripeDePega({ subs: 150 });
    const r = await leerSuscripcionesDelPrograma(stripe);
    expect(r.subs).toHaveLength(150);
    expect(r.completo).toBe(true);
    expect(busquedas).toEqual([
      { query: "metadata['programa']:'startups'", limit: 100, expand: ["data.customer", "data.latest_invoice"] },
      { query: "metadata['programa']:'startups'", limit: 100, expand: ["data.customer", "data.latest_invoice"], page: "pag_1" },
    ]);
    expect(opciones[0]).toEqual({ timeout: HISTORIAL.tiempoMaximoMs, maxNetworkRetries: 1 });
  });

  it("exactamente 500: completo, en 5 páginas", async () => {
    const { stripe, busquedas } = stripeDePega({ subs: 500 });
    const r = await leerSuscripcionesDelPrograma(stripe);
    expect([r.subs.length, r.completo, busquedas.length]).toEqual([500, true, 5]);
  });

  it("más de 500: se para en 500 (5 páginas) y dice que NO está completo", async () => {
    const { stripe, busquedas } = stripeDePega({ subs: 731 });
    const r = await leerSuscripcionesDelPrograma(stripe);
    expect([r.subs.length, r.completo, busquedas.length]).toEqual([500, false, 5]);
  });

  it("con otro tope que no es múltiplo de 100, recorta y avisa", async () => {
    const { stripe } = stripeDePega({ subs: 260 });
    const r = await leerSuscripcionesDelPrograma(stripe, 150);
    expect([r.subs.length, r.completo]).toEqual([150, false]);
  });

  it("has_more sin next_page: no se inventa el resto, se dice incompleto", async () => {
    const { stripe, busquedas } = stripeDePega({ subs: 250, sinNextPage: true });
    const r = await leerSuscripcionesDelPrograma(stripe);
    expect([r.subs.length, r.completo, busquedas.length]).toEqual([100, false, 1]);
  });

  it("si falla una página, lanza (nada a medias)", async () => {
    const { stripe } = stripeDePega({ subs: 250, fallarEnLaPagina: 1 });
    await expect(leerSuscripcionesDelPrograma(stripe)).rejects.toThrow();
  });

  it("con el plazo ya agotado, no pide ninguna página más", async () => {
    const { stripe, busquedas } = stripeDePega({ subs: 250 });
    const control = new AbortController();
    control.abort();
    await expect(leerSuscripcionesDelPrograma(stripe, 500, control.signal)).rejects.toMatchObject({ type: "PlazoAgotado" });
    expect(busquedas).toHaveLength(0);
  });

  it("sesiones: SOLO abiertas y caducadas (nunca las completadas de toda la cuenta), con la ventana de 30 días", async () => {
    const { stripe, listados } = stripeDePega({ sesiones: [sesion(), sesion({ id: "cs_completa", status: "complete" }), sesion({ id: "cs_abierta", status: "open" })] });
    const r = await leerSesionesDelPrograma(stripe, AHORA);
    const ventana = Math.floor(AHORA / 1000) - 30 * DIA_S;
    expect(listados).toEqual([
      { status: "open", created: { gte: ventana }, limit: 100 },
      { status: "expired", created: { gte: ventana }, limit: 100 },
    ]);
    expect(listados.every((l) => l.status === "open" || l.status === "expired")).toBe(true);
    expect(r.sesiones.map((s) => s.id).sort()).toEqual(["cs_abierta", "cs_test_1"]);
    expect([r.revisadas, r.completo, r.desde]).toEqual([2, true, ventana]);
  });

  it("sesiones: si una lista llega al tope, cubre solo desde la más antigua revisada de esa lista", async () => {
    const caducadas = Array.from({ length: 250 }, (_, i) => sesion({ id: `cs_${i}`, created: S("2027-02-28T00:00:00Z") - i * 3600, metadata: {} }));
    const { stripe, listados } = stripeDePega({ sesiones: caducadas });
    const r = await leerSesionesDelPrograma(stripe, AHORA, { tope: 200 });
    const ventana = Math.floor(AHORA / 1000) - 30 * DIA_S;
    expect(listados.filter((l) => l.status === "expired")).toEqual([
      { status: "expired", created: { gte: ventana }, limit: 100 },
      { status: "expired", created: { gte: ventana }, limit: 100, starting_after: "cs_99" },
    ]);
    expect([r.revisadas, r.completo, r.desde]).toEqual([200, false, S("2027-02-28T00:00:00Z") - 199 * 3600]);
  });
});

describe("la guarda y el histórico entero (cargarHistorial)", () => {
  const ENTORNO = { BVSALA_STARTUPS: "1", BVSALA_STARTUPS_EMISORES: "ceo@example.com", BVSALA_STARTUPS_SOCIOS: "p01=Socio Uno" };
  const EMISOR = { id: YO, email: "CEO@example.com", emailConfirmado: true };

  it("quien no emite no recibe nada, y Stripe ni se crea", async () => {
    const fabrica = vi.fn(() => stripeDePega({ subs: 3 }).stripe);
    const casos = [
      null,
      { id: OTRO, email: "otra@example.com", emailConfirmado: true },
      { ...EMISOR, emailConfirmado: false },
      { ...EMISOR, email: null },
    ];
    for (const usuario of casos) {
      expect(await cargarHistorial({ usuario, stripe: fabrica, ahora: AHORA, entorno: ENTORNO })).toEqual({ tipo: "sin_acceso" });
    }
    // Con el programa apagado, tampoco el emisor.
    expect(await cargarHistorial({ usuario: EMISOR, stripe: fabrica, ahora: AHORA, entorno: { ...ENTORNO, BVSALA_STARTUPS: "0" } })).toEqual({ tipo: "sin_acceso" });
    expect(fabrica).not.toHaveBeenCalled();
  });

  it("el emisor recibe filas, totales, próximas, sesiones y el CSV; los nombres de socio salen de la variable", async () => {
    const { stripe } = stripeDePega({ subs: 2, sesiones: [sesion()] });
    const h = await cargarHistorial({ usuario: EMISOR, stripe: () => stripe, ahora: AHORA, entorno: ENTORNO });
    if (h.tipo !== "ok") throw new Error(h.tipo);
    expect(h.filas).toHaveLength(2);
    expect(h.filas[0]!.nombreDelSocio).toBe("Socio Uno");
    expect(h.completo).toBe(true);
    expect(h.contadores.suscripciones).toBe(2);
    expect(h.sesiones).toMatchObject({ tipo: "ok", completo: true, dias: 30 });
    expect(h.csv).toContain("Socio Uno");
    expect(h.generadoEn).toBe(AHORA);
  });

  it("si las suscripciones fallan: error entero (sin datos a medias), y el registro no lleva correos ni el mensaje", async () => {
    const consola = vi.spyOn(console, "error").mockImplementation(() => {});
    const { stripe } = stripeDePega({ subs: 250, fallarEnLaPagina: 2 });
    expect(await cargarHistorial({ usuario: EMISOR, stripe: () => stripe, ahora: AHORA, entorno: ENTORNO })).toEqual({ tipo: "error" });
    const registrado = JSON.stringify(consola.mock.calls);
    expect(registrado).not.toContain("@");
    expect(registrado).toContain("req_1");
  });

  it("sin cliente de Stripe (falta la clave): error, no un 500", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const h = await cargarHistorial({
      usuario: EMISOR,
      stripe: () => {
        throw new Error("STRIPE_SECRET_KEY is not set");
      },
      ahora: AHORA,
      entorno: ENTORNO,
    });
    expect(h).toEqual({ tipo: "error" });
  });

  it("si solo fallan las sesiones: las empresas siguen (completas) y el bloque de sesiones dice error", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { stripe } = stripeDePega({ subs: 1, fallarSesiones: true });
    const h = await cargarHistorial({ usuario: EMISOR, stripe: () => stripe, ahora: AHORA, entorno: ENTORNO });
    expect(h).toMatchObject({ tipo: "ok", completo: true, sesiones: { tipo: "error" } });
  });

  it("el plazo total: si Stripe no contesta, error (no un esqueleto sin fin), y se registra como plazo agotado", async () => {
    const consola = vi.spyOn(console, "error").mockImplementation(() => {});
    const { stripe } = stripeDePega({ subs: 1, colgarBusqueda: true });
    const antes = Date.now();
    expect(await cargarHistorial({ usuario: EMISOR, stripe: () => stripe, ahora: AHORA, entorno: ENTORNO, plazoMs: 40 })).toEqual({ tipo: "error" });
    expect(Date.now() - antes).toBeLessThan(2000);
    expect(JSON.stringify(consola.mock.calls)).toContain("PlazoAgotado");
  });

  it("el plazo total corta también la paginación: no se piden más páginas cuando se agota", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { stripe, busquedas } = stripeDePega({ subs: 450, lentitud: 30 });
    expect(await cargarHistorial({ usuario: EMISOR, stripe: () => stripe, ahora: AHORA, entorno: ENTORNO, plazoMs: 45 })).toEqual({ tipo: "error" });
    const pedidas = busquedas.length;
    await new Promise((r) => setTimeout(r, 150));
    expect(busquedas.length).toBe(pedidas);
    expect(pedidas).toBeLessThan(5);
  });

  it("si solo las sesiones no contestan a tiempo: las empresas siguen y el bloque de sesiones dice error", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { stripe } = stripeDePega({ subs: 1, colgarSesiones: true });
    const h = await cargarHistorial({ usuario: EMISOR, stripe: () => stripe, ahora: AHORA, entorno: ENTORNO, plazoMs: 40 });
    expect(h).toMatchObject({ tipo: "ok", completo: true, sesiones: { tipo: "error" } });
  });

  it("el resumen del fallo solo lleva tipo, código, estado HTTP e id de petición", () => {
    expect(resumenDelFallo(Object.assign(new Error("ana@acme.io"), { type: "StripeAPIError", code: "x", statusCode: 500, requestId: "req_9", raw: { email: "ana@acme.io" } }))).toEqual({
      type: "StripeAPIError",
      code: "x",
      statusCode: 500,
      requestId: "req_9",
    });
    expect(resumenDelFallo(undefined)).toEqual({ type: null, code: null, statusCode: null, requestId: null });
  });
});
