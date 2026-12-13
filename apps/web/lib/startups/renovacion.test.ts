import type Stripe from "stripe";
import { describe, expect, it, vi } from "vitest";

import {
  COLUMNAS_CSV_DE_LA_RENOVACION,
  RENOVACION,
  centimosDeLaRenovacion,
  columnasCsvDeLaRenovacion,
  finDelPeriodo,
  leerElProgramaEnStripe,
  preciosConTramos,
  programaDesdeSuscripciones,
  renovacionDeLaInvitacion,
  renovacionDeLaSuscripcion,
  renovacionVisible,
  resumenVisible,
  resumirRenovaciones,
  type RenovacionDeLaInvitacion,
  type StripeDeLaConsola,
} from "./renovacion";
import {
  FIN_DEL_ANO_GRATIS,
  PRECIO_DE_TEAM,
  S,
  canceladaEnElPortal,
  clienteDePega,
  precioConTramos,
  precioDeLaBusqueda,
  suscripcionDePega,
} from "./renovacion-de-pega";
import { HISTORIAL } from "@/lib/billing/startups-historial";

import { activacionesDe, buscarActivacion, buscarSuscripcionVigente } from "./stripe";

/**
 * UNTWICE FOR STARTUPS · ¿SE RENOVARÁ? (lib/startups/renovacion.ts)
 *
 * Lo que se prueba: cada estado de la renovación de una suscripción del
 * programa (con la cancelación del portal en sus dos formas: la clásica
 * `cancel_at_period_end` y la flexible, `cancel_at` en el final del año
 * gratis), el importe del Price de la suscripción y cuándo NO se da, el casado
 * con la invitación (por su vale y, si no, por su dominio exacto), el resumen
 * para quien administra, las columnas del CSV y la lectura de Stripe: UNA
 * búsqueda, los tramos de cada Price una sola vez, y si Stripe falla o tarda,
 * un error (nunca una cifra inventada). Stripe es de pega; nada sale.
 */

const AHORA = Date.parse("2026-12-13T20:00:00Z");
const PEDIDA = S("2026-12-13T19:00:00Z");
const PRECIOS = new Map([[PRECIO_DE_TEAM, precioConTramos()]]);

const renovacion = (sub: Stripe.Subscription, precios: ReadonlyMap<string, Stripe.Price> = PRECIOS) => renovacionDeLaSuscripcion(sub, AHORA, precios);

describe("el estado de la renovación de una suscripción del programa", () => {
  it("en su año gratis, con tarjeta y sin baja: se renovará al final, por 1.290 € (10 asientos de Team anual)", () => {
    expect(renovacion(suscripcionDePega())).toEqual({
      estado: "renews",
      suscripcion: "sub_acme",
      estadoEnStripe: "trialing",
      renuevaEl: FIN_DEL_ANO_GRATIS,
      bajaPedidaEl: null,
      terminaEl: null,
      terminadaEl: null,
      importeCentimos: 129_000,
    });
  });

  it("⛔ canceló en el portal con la facturación FLEXIBLE (cancel_at = final, cancel_at_period_end = false): no se renovará, con el día en que la pidió", () => {
    expect(renovacion(canceladaEnElPortal(PEDIDA))).toMatchObject({
      estado: "will_not_renew",
      bajaPedidaEl: PEDIDA,
      terminaEl: FIN_DEL_ANO_GRATIS,
      renuevaEl: null,
      importeCentimos: null,
    });
  });

  it("canceló con la forma clásica (cancel_at_period_end) o con un cancel_at ANTES del final: tampoco se renovará", () => {
    expect(renovacion(suscripcionDePega({ cancel_at_period_end: true, canceled_at: PEDIDA }))).toMatchObject({
      estado: "will_not_renew",
      bajaPedidaEl: PEDIDA,
      terminaEl: FIN_DEL_ANO_GRATIS,
    });
    const antes = S("2027-06-01T00:00:00Z");
    expect(renovacion(suscripcionDePega({ cancel_at: antes, canceled_at: PEDIDA }))).toMatchObject({ estado: "will_not_renew", terminaEl: antes });
    // Sin `canceled_at` (Stripe no lo da): no se inventa el día de la baja.
    expect(renovacion(canceladaEnElPortal(PEDIDA, { canceled_at: null }))).toMatchObject({ estado: "will_not_renew", bajaPedidaEl: null });
  });

  it("un cancel_at DESPUÉS del final del año gratis no evita el cobro: se renovará, pero SIN importe (Stripe cobraría un periodo más corto)", () => {
    expect(renovacion(suscripcionDePega({ cancel_at: FIN_DEL_ANO_GRATIS + 30 * 86400 }))).toMatchObject({ estado: "renews", importeCentimos: null });
  });

  it("sin tarjeta: se cancelará sola, se facturará (sin la cancelación automática) o se pondrá en pausa — la lectura del histórico", () => {
    const sinTarjeta = { default_payment_method: null };
    expect(renovacion(suscripcionDePega(sinTarjeta))).toMatchObject({ estado: "auto_cancel", terminaEl: FIN_DEL_ANO_GRATIS, importeCentimos: null });
    expect(renovacion(suscripcionDePega({ ...sinTarjeta, trial_settings: null }))).toMatchObject({ estado: "invoice", renuevaEl: FIN_DEL_ANO_GRATIS });
    expect(renovacion(suscripcionDePega({ ...sinTarjeta, trial_settings: { end_behavior: { missing_payment_method: "pause" } } }))).toMatchObject({
      estado: "will_pause",
    });
    // La tarjeta guardada en el CLIENTE también cuenta.
    expect(
      renovacion(suscripcionDePega({ ...sinTarjeta, customer: clienteDePega({ invoice_settings: { default_payment_method: "pm_cliente" } }) })),
    ).toMatchObject({ estado: "renews" });
  });

  it("ya de pago: se renovará al final del periodo pagado (de la línea, o de la raíz en las versiones viejas de la API)", () => {
    const fin = S("2028-12-13T23:59:59Z");
    const pagada = suscripcionDePega({
      status: "active",
      latest_invoice: { id: "in_1", object: "invoice", status: "paid", amount_due: 129_000, amount_paid: 129_000 },
      items: { object: "list", data: [{ id: "si_1", quantity: 10, current_period_end: fin, discounts: [], tax_rates: [], price: precioDeLaBusqueda() }] },
    });
    expect(renovacion(pagada)).toMatchObject({ estado: "paid", renuevaEl: fin, importeCentimos: 129_000 });
    expect(finDelPeriodo({ items: { data: [{}] } } as unknown as Stripe.Subscription)).toBeNull();
    expect(finDelPeriodo({ items: { data: [{}] }, current_period_end: fin } as unknown as Stripe.Subscription)).toBe(fin);
  });

  it("de pago con la baja pedida: no se renovará (las dos formas, `cancelaAlFinDelPeriodo` del webhook)", () => {
    const fin = S("2028-12-13T23:59:59Z");
    const pagada = (o: Partial<Record<keyof Stripe.Subscription, unknown>>) =>
      suscripcionDePega({
        status: "active",
        items: { object: "list", data: [{ id: "si_1", quantity: 10, current_period_end: fin, price: precioDeLaBusqueda() }] },
        ...o,
      });
    expect(renovacion(pagada({ cancel_at: fin, canceled_at: PEDIDA }))).toMatchObject({ estado: "paid_will_not_renew", bajaPedidaEl: PEDIDA, terminaEl: fin });
    expect(renovacion(pagada({ cancel_at_period_end: true, canceled_at: PEDIDA }))).toMatchObject({ estado: "paid_will_not_renew", terminaEl: fin });
    // Una baja programada más allá del periodo en curso: este periodo aún se renueva, sin importe (el siguiente sería más corto).
    expect(renovacion(pagada({ cancel_at: fin + 90 * 86400 }))).toMatchObject({ estado: "paid", importeCentimos: null });
    expect(renovacion(pagada({}))).toMatchObject({ estado: "paid", importeCentimos: 129_000 });
  });

  it("un cobro sin pagar (past_due, unpaid, incomplete): cobro pendiente", () => {
    for (const status of ["past_due", "unpaid", "incomplete"]) {
      expect(renovacion(suscripcionDePega({ status })).estado, status).toBe("payment_pending");
    }
  });

  it("ya terminada (canceled, incomplete_expired): terminada, con el día en que terminó", () => {
    const fin = S("2027-01-02T10:00:00Z");
    expect(renovacion(suscripcionDePega({ status: "canceled", ended_at: fin, canceled_at: fin }))).toMatchObject({ estado: "ended", terminadaEl: fin });
    expect(renovacion(suscripcionDePega({ status: "incomplete_expired", ended_at: null, canceled_at: null }))).toMatchObject({
      estado: "ended",
      terminadaEl: null,
    });
  });

  it("en pausa, y lo que Stripe añada mañana", () => {
    expect(renovacion(suscripcionDePega({ status: "paused" })).estado).toBe("paused");
    expect(renovacion(suscripcionDePega({ status: "algo_nuevo" }))).toMatchObject({ estado: "other", estadoEnStripe: "algo_nuevo" });
  });
});

describe("el importe: el de la próxima factura, del Price de la suscripción, o ninguno", () => {
  it("la cuota fija hasta los 10 incluidos y cada asiento más aparte (`calcularCuota`)", () => {
    const con = (quantity: number) =>
      centimosDeLaRenovacion(
        suscripcionDePega({ items: { object: "list", data: [{ id: "si_1", quantity, price: precioDeLaBusqueda() }] } }),
        PRECIOS,
      );
    expect(con(10)).toBe(129_000);
    expect(con(11)).toBe(141_000);
    expect(con(3)).toBe(129_000);
  });

  it("un Price por unidad (sin tramos) se calcula sin leer nada más", () => {
    const porUnidad = precioDeLaBusqueda({ id: "price_unidad", billing_scheme: "per_unit", tiers_mode: null, unit_amount: 15_000 });
    const sub = suscripcionDePega({ items: { object: "list", data: [{ id: "si_1", quantity: 4, price: porUnidad }] } });
    expect(centimosDeLaRenovacion(sub, new Map())).toBe(60_000);
  });

  it("⛔ sin cifra si no se puede decir con seguridad: sin los tramos, mensual, otra moneda, dos líneas, un descuento, un impuesto o sin cliente", () => {
    const linea = (precio: Stripe.Price, extra: Record<string, unknown> = {}) => ({
      object: "list",
      data: [{ id: "si_1", quantity: 10, price: precio, ...extra }],
    });
    const casos: [string, Stripe.Subscription, ReadonlyMap<string, Stripe.Price>][] = [
      ["sin los tramos leídos", suscripcionDePega(), new Map()],
      ["mensual", suscripcionDePega({ items: linea(precioDeLaBusqueda({ recurring: { interval: "month", interval_count: 1 } })) }), PRECIOS],
      ["en dólares", suscripcionDePega(), new Map([[PRECIO_DE_TEAM, precioConTramos({ currency: "usd" })]])],
      [
        "dos líneas",
        suscripcionDePega({
          items: {
            object: "list",
            data: [
              { id: "si_1", quantity: 10, price: precioDeLaBusqueda() },
              { id: "si_2", quantity: 1, price: precioDeLaBusqueda() },
            ],
          },
        }),
        PRECIOS,
      ],
      ["un descuento en la suscripción", suscripcionDePega({ discounts: ["di_1"] }), PRECIOS],
      ["un descuento en la línea", suscripcionDePega({ items: linea(precioDeLaBusqueda(), { discounts: ["di_2"] }) }), PRECIOS],
      ["un impuesto automático", suscripcionDePega({ automatic_tax: { enabled: true } }), PRECIOS],
      ["el cliente sin expandir", suscripcionDePega({ customer: "cus_x" }), PRECIOS],
      ["el cliente borrado", suscripcionDePega({ customer: { id: "cus_x", deleted: true } }), PRECIOS],
      // La SUSCRIPCIÓN se cobra en otra moneda (un Price con varias monedas): la del Price no basta.
      ["la suscripción en dólares con un Price en euros", suscripcionDePega({ currency: "usd" }), PRECIOS],
      ["el cobro en pausa", suscripcionDePega({ pause_collection: { behavior: "void", resumes_at: null } }), PRECIOS],
      ["una baja programada para después de la renovación", suscripcionDePega({ cancel_at: FIN_DEL_ANO_GRATIS + 30 * 86400 }), PRECIOS],
    ];
    for (const [caso, sub, precios] of casos) expect(centimosDeLaRenovacion(sub, precios), caso).toBeNull();
    // Y la renovación sigue diciendo qué pasará, sin cifra.
    expect(renovacion(suscripcionDePega(), new Map())).toMatchObject({ estado: "renews", importeCentimos: null });
    expect(renovacion(suscripcionDePega({ currency: "usd" }))).toMatchObject({ estado: "renews", importeCentimos: null });
    // En euros (lo de siempre), con cifra.
    expect(centimosDeLaRenovacion(suscripcionDePega({ currency: "eur" }), PRECIOS)).toBe(129_000);
  });
});

describe("el casado con la invitación: por su vale vigente y, si no, por su dominio exacto", () => {
  const programa = (subs: Stripe.Subscription[]) => programaDesdeSuscripciones(subs, true, AHORA, PRECIOS);
  const activada = (o: { vale_id?: string | null; dominio?: string; estado?: string } = {}) => ({
    estado: "activada",
    vale_id: "consola_AAAAAAAAAAAAAAAAAAAAAA",
    dominio: "acme.io",
    ...o,
  });

  it("por el vale_id de la metadata", () => {
    const p = programa([suscripcionDePega(), canceladaEnElPortal(PEDIDA, { id: "sub_beta", metadata: { programa: "startups", dominio: "beta.io", vale_id: "consola_BBBBBBBBBBBBBBBBBBBBBB" } })]);
    expect(renovacionDeLaInvitacion(activada(), p)).toMatchObject({ estado: "renews", suscripcion: "sub_acme" });
    expect(renovacionDeLaInvitacion(activada({ vale_id: "consola_BBBBBBBBBBBBBBBBBBBBBB", dominio: "otra.io" }), p)).toMatchObject({
      estado: "will_not_renew",
      suscripcion: "sub_beta",
    });
  });

  it("por el dominio exacto cuando se activó con otro vale (un reenvío tardío o un enlace hecho a mano)", () => {
    const p = programa([canceladaEnElPortal(PEDIDA, { metadata: { programa: "startups", dominio: "acme.io", vale_id: "manual_CCCCCCCCCCCCCCCC" } })]);
    expect(renovacionDeLaInvitacion(activada(), p)).toMatchObject({ estado: "will_not_renew", suscripcion: "sub_acme" });
    // Exacto: ni un subdominio ni otro dominio casan.
    expect(renovacionDeLaInvitacion(activada({ dominio: "eu.acme.io" }), p)).toMatchObject({ estado: "not_found", suscripcion: null });
  });

  it("si la empresa canceló y volvió, la viva gana a la terminada (y es la misma regla que marca «activada»)", () => {
    const vieja = suscripcionDePega({ id: "sub_vieja", status: "canceled", ended_at: S("2026-12-14T00:00:00Z"), created: S("2026-12-14T09:00:00Z") });
    const nueva = suscripcionDePega({ id: "sub_nueva", created: S("2026-12-13T12:00:00Z") });
    const p = programa([vieja, nueva]);
    expect(renovacionDeLaInvitacion(activada(), p)).toMatchObject({ suscripcion: "sub_nueva", estado: "renews" });
    expect(buscarActivacion({ vale_id: "consola_AAAAAAAAAAAAAAAAAAAAAA", dominio: "acme.io" }, activacionesDe([vieja, nueva]))?.activacion.suscripcion).toBe("sub_nueva");
  });

  it("si la del vale ya terminó y la empresa volvió con OTRO vale (mismo dominio), la renovación es la de la viva; y el resumen la cuenta", () => {
    const vieja = suscripcionDePega({ id: "sub_viejo", status: "canceled", ended_at: S("2026-12-05T00:00:00Z"), created: S("2026-12-01T09:00:00Z") });
    const nueva = suscripcionDePega({ id: "sub_nuevo", created: S("2026-12-10T09:00:00Z"), metadata: { programa: "startups", dominio: "acme.io", vale_id: "manual_V2" } });
    const p = programa([vieja, nueva]);
    const r = renovacionDeLaInvitacion(activada(), p);
    expect(r).toMatchObject({ suscripcion: "sub_nuevo", estado: "renews", importeCentimos: 129_000 });
    expect(resumirRenovaciones([r])).toMatchObject({ seRenovaran: 1, importeCentimos: 129_000 });
    // Marcar «activada» sigue con la regla de siempre (por su vale); solo la renovación mira la viva.
    const activaciones = activacionesDe([vieja, nueva]);
    expect(buscarActivacion({ vale_id: "consola_AAAAAAAAAAAAAAAAAAAAAA", dominio: "acme.io" }, activaciones)?.activacion.suscripcion).toBe("sub_viejo");
    expect(buscarSuscripcionVigente({ vale_id: "consola_AAAAAAAAAAAAAAAAAAAAAA", dominio: "acme.io" }, activaciones)?.activacion.suscripcion).toBe("sub_nuevo");
    // Sin otra viva del mismo dominio, la terminada: «Terminada».
    expect(renovacionDeLaInvitacion(activada(), programa([vieja]))).toMatchObject({ suscripcion: "sub_viejo", estado: "ended" });
    // Otra viva de OTRO dominio no cuenta.
    const otra = suscripcionDePega({ id: "sub_otra", metadata: { programa: "startups", dominio: "otra.io", vale_id: "manual_V3" } });
    expect(renovacionDeLaInvitacion(activada(), programa([vieja, otra]))).toMatchObject({ suscripcion: "sub_viejo", estado: "ended" });
    // Si la del vale está viva, manda ella aunque haya otra más nueva del mismo dominio.
    const viva = suscripcionDePega({ id: "sub_del_vale" });
    expect(renovacionDeLaInvitacion(activada(), programa([viva, nueva]))).toMatchObject({ suscripcion: "sub_del_vale" });
  });

  it("⛔ si Stripe tiene más de las que se leen (`completo: false`), una que no casa NO es «no aparece»: «no se ha podido leer»", () => {
    const leidas = [suscripcionDePega()];
    const fuera = activada({ vale_id: "consola_ZZZZZZZZZZZZZZZZZZZZZZ", dominio: "fuera.io" });
    expect(renovacionDeLaInvitacion(fuera, programaDesdeSuscripciones(leidas, true, AHORA, PRECIOS))).toMatchObject({ estado: "not_found" });
    expect(renovacionDeLaInvitacion(fuera, programaDesdeSuscripciones(leidas, false, AHORA, PRECIOS))).toMatchObject({ estado: "stripe_unavailable", suscripcion: null });
    // Las que sí se leyeron dicen lo suyo.
    expect(renovacionDeLaInvitacion(activada(), programaDesdeSuscripciones(leidas, false, AHORA, PRECIOS))).toMatchObject({ estado: "renews" });
    expect(columnasCsvDeLaRenovacion(renovacionDeLaInvitacion(fuera, programaDesdeSuscripciones(leidas, false, AHORA, PRECIOS)))).toEqual([
      "stripe_unavailable",
      "",
      "",
      "",
    ]);
  });

  it("solo de las activadas; sin lectura de Stripe, «no se ha podido leer»; y nada que case, «no aparece»", () => {
    const p = programa([suscripcionDePega()]);
    for (const estado of ["pendiente", "programada", "enviada", "caducada", "revocada"]) expect(renovacionDeLaInvitacion(activada({ estado }), p), estado).toBeNull();
    expect(renovacionDeLaInvitacion(activada(), null)).toMatchObject({ estado: "stripe_unavailable", suscripcion: null, importeCentimos: null });
    expect(renovacionDeLaInvitacion(activada({ vale_id: null, dominio: "nadie.io" }), p)).toMatchObject({ estado: "not_found" });
    // Una suscripción sin vale_id no casa con nada, como al marcar «activada».
    expect(renovacionDeLaInvitacion(activada(), programa([suscripcionDePega({ metadata: { programa: "startups", dominio: "acme.io" } })]))).toMatchObject({
      estado: "not_found",
    });
  });
});

describe("el resumen para quien administra: solo cifras de Stripe", () => {
  const de = (estado: RenovacionDeLaInvitacion["estado"], suscripcion: string | null, importeCentimos: number | null = null): RenovacionDeLaInvitacion => ({
    estado,
    suscripcion,
    estadoEnStripe: null,
    renuevaEl: null,
    bajaPedidaEl: null,
    terminaEl: null,
    terminadaEl: null,
    importeCentimos,
  });

  it("cuenta las que se renovarán con su suma, las que no y los cobros pendientes; cada suscripción una vez", () => {
    expect(
      resumirRenovaciones([
        de("renews", "sub_1", 129_000),
        de("renews", "sub_1", 129_000), // dos invitaciones que casan con la misma suscripción
        de("paid", "sub_2", 141_000),
        de("renews", "sub_3", null),
        de("will_not_renew", "sub_4"),
        de("paid_will_not_renew", "sub_5"),
        de("auto_cancel", "sub_6"),
        de("will_pause", "sub_7"),
        de("invoice", "sub_8"),
        de("payment_pending", "sub_9"),
        de("ended", "sub_10"),
        de("not_found", null),
        de("stripe_unavailable", null),
        null,
      ]),
    ).toEqual({ seRenovaran: 3, importeCentimos: 270_000, sinImporte: 1, noSeRenovaran: 4, cobroPendiente: 1 });
  });

  it("el resumen que se pinta: la suma formateada y, si la lectura se quedó en el tope, el tope (la nota del histórico)", () => {
    const cifras = { seRenovaran: 1, importeCentimos: 129_000, sinImporte: 0, noSeRenovaran: 0, cobroPendiente: 0 };
    const euros = (c: number) => `${c / 100} €`;
    expect(resumenVisible(cifras, true, euros)).toEqual({ seRenovaran: 1, importe: "1290 €", sinImporte: 0, noSeRenovaran: 0, cobroPendiente: 0, tope: null });
    expect(resumenVisible(cifras, false, euros)).toMatchObject({ tope: HISTORIAL.maxSuscripciones });
  });

  it("el caso del CEO: una que se renovará y ninguna que no → «1 empresa · 1.290 € · No se renovarán: 0»; al cancelar, 0 y 1", () => {
    const antes = programaDesdeSuscripciones([suscripcionDePega()], true, AHORA, PRECIOS);
    const inv = { estado: "activada", vale_id: "consola_AAAAAAAAAAAAAAAAAAAAAA", dominio: "acme.io" };
    expect(resumirRenovaciones([renovacionDeLaInvitacion(inv, antes)])).toEqual({ seRenovaran: 1, importeCentimos: 129_000, sinImporte: 0, noSeRenovaran: 0, cobroPendiente: 0 });
    const despues = programaDesdeSuscripciones([canceladaEnElPortal(PEDIDA)], true, AHORA, PRECIOS);
    expect(resumirRenovaciones([renovacionDeLaInvitacion(inv, despues)])).toEqual({ seRenovaran: 0, importeCentimos: 0, sinImporte: 0, noSeRenovaran: 1, cobroPendiente: 0 });
  });
});

describe("lo que se pinta y lo que se exporta", () => {
  const fecha = (s: number) => new Intl.DateTimeFormat("es", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(s * 1000));
  const euros = (c: number) => `${c / 100} €`;

  it("la fecha de cada línea: la de la renovación, la del final o la de cuando terminó; y el día de la baja aparte", () => {
    expect(renovacionVisible(renovacion(suscripcionDePega()), fecha, euros)).toEqual({
      estado: "renews",
      fecha: "13 dic 2027",
      pedidaEl: "",
      importe: "1290 €",
      estadoEnStripe: "trialing",
    });
    expect(renovacionVisible(renovacion(canceladaEnElPortal(PEDIDA)), fecha, euros)).toMatchObject({
      estado: "will_not_renew",
      fecha: "13 dic 2027",
      pedidaEl: "13 dic 2026",
      importe: "",
    });
    expect(renovacionVisible({ ...renovacion(suscripcionDePega({ status: "canceled", ended_at: S("2027-01-02T10:00:00Z") })) }, fecha, euros)).toMatchObject({
      estado: "ended",
      fecha: "2 ene 2027",
    });
    expect(renovacionVisible(renovacionDeLaInvitacion({ estado: "activada", vale_id: null, dominio: "x.io" }, null)!, fecha, euros)).toEqual({
      estado: "stripe_unavailable",
      fecha: "",
      pedidaEl: "",
      importe: "",
      estadoEnStripe: "",
    });
  });

  it("las cuatro columnas del CSV: estado, fecha e importe de la renovación, y el día de la baja", () => {
    expect(COLUMNAS_CSV_DE_LA_RENOVACION).toEqual(["renewal_status", "renews_on", "renewal_amount_eur", "cancel_requested_on"]);
    expect(columnasCsvDeLaRenovacion(null)).toEqual(["", "", "", ""]);
    expect(columnasCsvDeLaRenovacion(renovacion(suscripcionDePega()))).toEqual(["renews", "2027-12-13", "1290.00", ""]);
    expect(columnasCsvDeLaRenovacion(renovacion(suscripcionDePega(), new Map()))).toEqual(["renews", "2027-12-13", "", ""]);
    expect(columnasCsvDeLaRenovacion(renovacion(canceladaEnElPortal(PEDIDA)))).toEqual(["will_not_renew", "", "", "2026-12-13"]);
    expect(columnasCsvDeLaRenovacion(renovacion(suscripcionDePega({ status: "canceled", ended_at: PEDIDA })))).toEqual(["ended", "", "", ""]);
    expect(columnasCsvDeLaRenovacion(renovacionDeLaInvitacion({ estado: "activada", vale_id: null, dominio: "x.io" }, null))).toEqual([
      "stripe_unavailable",
      "",
      "",
      "",
    ]);
  });
});

describe("la lectura de Stripe: una búsqueda por carga, los tramos una vez, y nada inventado si falla", () => {
  function stripeDePega(o: { subs?: Stripe.Subscription[]; buscar?: () => Promise<unknown>; leerPrecio?: (id: string) => Promise<Stripe.Price> } = {}) {
    const llamadas = { busquedas: 0, precios: [] as string[], parametros: [] as unknown[] };
    const stripe = {
      subscriptions: {
        search: async (params: unknown) => {
          llamadas.busquedas++;
          llamadas.parametros.push(params);
          if (o.buscar) return o.buscar();
          return { object: "search_result", data: o.subs ?? [], has_more: false, next_page: null, url: "/v1/subscriptions/search" };
        },
      },
      prices: {
        retrieve: async (id: string) => {
          llamadas.precios.push(id);
          if (o.leerPrecio) return o.leerPrecio(id);
          return precioConTramos({ id });
        },
      },
    } as unknown as StripeDeLaConsola;
    return { stripe, llamadas };
  }

  it("UNA búsqueda para todas las suscripciones (la del histórico) y UNA lectura por Price distinto; la siguiente carga, ninguna", async () => {
    const subs = [suscripcionDePega(), suscripcionDePega({ id: "sub_b", metadata: { programa: "startups", dominio: "b.io", vale_id: "consola_B" } }), canceladaEnElPortal(PEDIDA, { id: "sub_c" })];
    const { stripe, llamadas } = stripeDePega({ subs });
    const memoria = new Map<string, Stripe.Price>();
    const p = await leerElProgramaEnStripe(stripe, AHORA, { memoria });
    expect(llamadas.busquedas).toBe(1);
    expect(llamadas.parametros[0]).toMatchObject({ query: "metadata['programa']:'startups'", limit: 100, expand: ["data.customer", "data.latest_invoice"] });
    expect(llamadas.precios).toEqual([PRECIO_DE_TEAM]);
    expect(p.renovaciones.get("sub_acme")).toMatchObject({ estado: "renews", importeCentimos: 129_000 });
    expect(p.renovaciones.get("sub_c")).toMatchObject({ estado: "will_not_renew" });
    await leerElProgramaEnStripe(stripe, AHORA, { memoria });
    expect(llamadas.busquedas).toBe(2);
    expect(llamadas.precios).toEqual([PRECIO_DE_TEAM]);
  });

  it("los tramos: solo de las vivas, como mucho `maxPrecios` Prices, y un Price que falla se queda sin cifra", async () => {
    const conPrecio = (id: string, status = "trialing") =>
      suscripcionDePega({ id: `sub_${id}`, status, items: { object: "list", data: [{ id: "si", quantity: 10, price: precioDeLaBusqueda({ id }) }] } });
    const ids = Array.from({ length: RENOVACION.maxPrecios + 2 }, (_, i) => `price_${i}`);
    const { stripe, llamadas } = stripeDePega({ leerPrecio: async (id) => (id === "price_0" ? Promise.reject(new Error("caído")) : precioConTramos({ id })) });
    const precios = await preciosConTramos(stripe, [...ids.map((id) => conPrecio(id)), conPrecio("price_terminada", "canceled")], new Map());
    expect(llamadas.precios).toHaveLength(RENOVACION.maxPrecios);
    expect(llamadas.precios).not.toContain("price_terminada");
    expect(precios.has("price_0")).toBe(false);
    expect(precios.has("price_1")).toBe(true);
  });

  it("⛔ si falla la lectura de los Prices, los estados siguen y solo faltan los importes", async () => {
    const { stripe } = stripeDePega({ subs: [suscripcionDePega()], leerPrecio: async () => Promise.reject(new Error("caído")) });
    const p = await leerElProgramaEnStripe(stripe, AHORA, { memoria: new Map() });
    expect(p.renovaciones.get("sub_acme")).toMatchObject({ estado: "renews", importeCentimos: null });
  });

  it("⛔ si la búsqueda falla, LANZA: la página dice que no pudo leer Stripe, sin estados inventados", async () => {
    const { stripe } = stripeDePega({ buscar: async () => Promise.reject(Object.assign(new Error("caído"), { type: "StripeConnectionError" })) });
    await expect(leerElProgramaEnStripe(stripe, AHORA, { memoria: new Map() })).rejects.toMatchObject({ type: "StripeConnectionError" });
  });

  it("⛔ si Stripe no acaba a tiempo, LANZA con el plazo agotado (la página no se queda esperando)", async () => {
    vi.useFakeTimers();
    try {
      const { stripe } = stripeDePega({ buscar: () => new Promise(() => {}) });
      const lectura = leerElProgramaEnStripe(stripe, AHORA, { plazoMs: 1_000, memoria: new Map() });
      const comprobacion = expect(lectura).rejects.toMatchObject({ type: "PlazoAgotado" });
      await vi.advanceTimersByTimeAsync(1_000);
      await comprobacion;
    } finally {
      vi.useRealTimers();
    }
  });
});
