import { describe, expect, it } from "vitest";

import { idsConComision, orgsSinComisionEnElPeriodo, tuvoComisionEnElPeriodo } from "./plan-de-la-org";

/**
 * LA TERCERA VERJA, en puro: ¿tuvo esta organización la modalidad CON comisión
 * en el período? Lista POSITIVA de precios y un período que llega al mes.
 * La ruta (facturar-extractos/tercera-verja.test.ts) y el panel del extracto
 * deciden con esta misma función.
 */

const IDS = ["price_com_m", "price_com_y"];

describe("idsConComision", () => {
  it("trocea por comas, recorta y descarta vacíos (un salto de línea final de `vercel env add` no deja fuera a nadie)", () => {
    expect(idsConComision("price_com_m\n", " price_com_y ", " price_a , price_b ,, \n")).toEqual([
      "price_com_m",
      "price_com_y",
      "price_a",
      "price_b",
    ]);
  });
  it("sin nada configurado: lista vacía", () => {
    expect(idsConComision("", undefined, null)).toEqual([]);
  });
});

describe("tuvoComisionEnElPeriodo", () => {
  it("una suscripción de comisión viva que llega al mes: sí", () => {
    expect(tuvoComisionEnElPeriodo([{ price_id: "price_com_m", current_period_end: "2026-12-01T10:00:00Z" }], IDS, "2026-11")).toBe(true);
  });
  it("cancelada a mitad de mes (su período llegaba al mes): sí — su último mes se cierra con comisión", () => {
    expect(tuvoComisionEnElPeriodo([{ price_id: "price_com_m", current_period_end: "2026-11-12T10:00:00Z" }], IDS, "2026-11")).toBe(true);
  });
  it("su período acabó justo al empezar el mes, o antes: no", () => {
    expect(tuvoComisionEnElPeriodo([{ price_id: "price_com_m", current_period_end: "2026-11-01T00:00:00Z" }], IDS, "2026-11")).toBe(false);
    expect(tuvoComisionEnElPeriodo([{ price_id: "price_com_m", current_period_end: "2026-09-01T00:00:00Z" }], IDS, "2026-11")).toBe(false);
  });
  it("sin fecha de fin: sí (no se le quita la comisión a quien la tiene)", () => {
    expect(tuvoComisionEnElPeriodo([{ price_id: "price_com_y", current_period_end: null }], IDS, "2026-11")).toBe(true);
    expect(tuvoComisionEnElPeriodo([{ price_id: "price_com_y" }], IDS, "2026-11")).toBe(true);
  });
  it("una fecha ilegible no cuenta: equivocarse hacia aquí solo deja una factura sin emitir, con su alerta", () => {
    expect(tuvoComisionEnElPeriodo([{ price_id: "price_com_m", current_period_end: "mañana" }], IDS, "2026-11")).toBe(false);
  });
  it("Pro, Equipo, un precio hecho a mano o un price_id nulo NO son la modalidad con comisión", () => {
    for (const price_id of ["price_pro_m", "price_team_m", "price_enterprise_a_mano", null, ""]) {
      expect(tuvoComisionEnElPeriodo([{ price_id, current_period_end: "2026-12-01T10:00:00Z" }], IDS, "2026-11"), String(price_id)).toBe(false);
    }
  });
  it("sin precios de comisión configurados, o con un período ilegible: no", () => {
    expect(tuvoComisionEnElPeriodo([{ price_id: "price_com_m", current_period_end: null }], [], "2026-11")).toBe(false);
    expect(tuvoComisionEnElPeriodo([{ price_id: "price_com_m", current_period_end: null }], IDS, "nov")).toBe(false);
  });
  it("basta con una: ex-comisión (acabó en septiembre) que compra Pro y lo cancela en noviembre: no", () => {
    expect(
      tuvoComisionEnElPeriodo(
        [
          { price_id: "price_com_m", current_period_end: "2026-09-01T00:00:00Z" },
          { price_id: "price_pro_m", current_period_end: "2026-12-01T10:00:00Z" },
        ],
        IDS,
        "2026-11",
      ),
    ).toBe(false);
  });
  it("el price_id de la fila también se recorta", () => {
    expect(tuvoComisionEnElPeriodo([{ price_id: " price_com_m ", current_period_end: "2026-12-01T00:00:00Z" }], IDS, "2026-11")).toBe(true);
  });
});

/**
 * ⛔ CUÁNDO TERMINÓ UNA CANCELADA (LICENSE-CLOUD §6(b): comisión solo «if your
 * subscription is on a plan that the Published Pricing lists as carrying a
 * commission»). Una cancelación INMEDIATA conserva el `current_period_end` del
 * ciclo pagado; con esa fecha a secas la verja daba la comisión por viva el mes
 * siguiente y facturaba los días de Pro o de Equipo. El fin sale ahora del
 * estado, la baja y el último evento de Stripe (0012), y nunca pasa del fin de
 * ciclo: solo puede cobrar menos que antes.
 */
describe("tuvoComisionEnElPeriodo · el fin de una cancelada", () => {
  const cancelada = (parcial: Record<string, string | null>) => ({
    price_id: "price_com_m",
    status: "canceled",
    canceled_at: "2026-10-25T08:00:00Z",
    current_period_end: "2026-11-10T09:00:00Z",
    ...parcial,
  });

  it("⛔ cancelada DE INMEDIATO con el ciclo pagado hasta el mes siguiente: ese mes sí, el siguiente NO", () => {
    const inmediata = cancelada({ last_event_at: "2026-10-25T08:00:01Z" });
    expect(tuvoComisionEnElPeriodo([inmediata], IDS, "2026-10")).toBe(true);
    expect(tuvoComisionEnElPeriodo([inmediata], IDS, "2026-11")).toBe(false);
  });

  it("⛔ una anual cancelada de inmediato no lleva comisión en ninguno de los meses que le quedaban de ciclo", () => {
    const anual = cancelada({ price_id: "price_com_y", current_period_end: "2027-03-01T00:00:00Z", last_event_at: "2026-10-25T08:00:01Z" });
    for (const periodo of ["2026-11", "2026-12", "2027-02"]) expect(tuvoComisionEnElPeriodo([anual], IDS, periodo), periodo).toBe(false);
    expect(tuvoComisionEnElPeriodo([anual], IDS, "2026-10")).toBe(true);
  });

  it("cancelada a FIN DE CICLO (la salida del portal): el último mes parcial se cobra, como siempre", () => {
    // `canceled_at` es el día en que se PIDIÓ; la baja llega con el fin de ciclo.
    const aFinDeCiclo = cancelada({ last_event_at: "2026-11-10T09:00:02Z" });
    expect(tuvoComisionEnElPeriodo([aFinDeCiclo], IDS, "2026-11")).toBe(true);
    expect(tuvoComisionEnElPeriodo([aFinDeCiclo], IDS, "2026-12")).toBe(false);
  });

  it("un evento tardío tras la baja no alarga el fin más allá del ciclo pagado", () => {
    const tardio = cancelada({ last_event_at: "2026-12-04T00:00:00Z" });
    expect(tuvoComisionEnElPeriodo([tardio], IDS, "2026-11")).toBe(true);
    expect(tuvoComisionEnElPeriodo([tardio], IDS, "2026-12")).toBe(false);
  });

  it("nunca cobra MÁS que antes: una baja con fecha posterior al fin de ciclo no lo alarga", () => {
    const rara = cancelada({ canceled_at: "2026-12-15T00:00:00Z", last_event_at: "2026-12-15T00:00:01Z" });
    expect(tuvoComisionEnElPeriodo([rara], IDS, "2026-12")).toBe(false);
    expect(tuvoComisionEnElPeriodo([rara], IDS, "2026-11")).toBe(true);
  });

  it("sin last_event_at (fila anterior a 0012), sin estado o sin baja: la regla de siempre", () => {
    expect(tuvoComisionEnElPeriodo([cancelada({ last_event_at: null })], IDS, "2026-11")).toBe(true);
    expect(tuvoComisionEnElPeriodo([cancelada({ status: null, last_event_at: "2026-10-25T08:00:01Z" })], IDS, "2026-11")).toBe(true);
    // Sin la fecha de la baja, el último evento basta para fijar el fin.
    expect(tuvoComisionEnElPeriodo([cancelada({ canceled_at: null, last_event_at: "2026-10-25T08:00:01Z" })], IDS, "2026-11")).toBe(false);
  });

  it("una suscripción viva no se toca aunque su último evento sea de hace meses (anual)", () => {
    const viva = { price_id: "price_com_y", status: "active", current_period_end: "2027-02-03T09:00:00Z", last_event_at: "2026-02-03T09:00:00Z" };
    expect(tuvoComisionEnElPeriodo([viva], IDS, "2026-11")).toBe(true);
    const impagada = { ...viva, status: "unpaid" };
    expect(tuvoComisionEnElPeriodo([impagada], IDS, "2026-11")).toBe(true);
  });
});

/**
 * EL CIERRE SELLA A 0 LO QUE LA TERCERA VERJA NUNCA FACTURARÍA, solo si no hay
 * ninguna duda: todas las filas de la organización con Price conocido y ninguna
 * de comisión que llegue al período. Antes un Pro cancelado o un Equipo impagado
 * se sellaba CON cargo, «pendiente» para siempre en su extracto.
 */
describe("orgsSinComisionEnElPeriodo", () => {
  const PRECIOS = { pro: ["price_pro_m", "price_pro_y"], equipo: ["price_team_m"] };
  const fila = (org_id: string, parcial: Record<string, string | null>) => ({ org_id, current_period_end: "2026-12-01T10:00:00Z", ...parcial });
  const sinComision = (filas: Array<Record<string, string | null>>, periodo = "2026-11", ids: readonly string[] = IDS) =>
    [...orgsSinComisionEnElPeriodo(filas, PRECIOS, ids, periodo)].sort();

  it("⛔ Pro cancelado a mitad de mes y Equipo impagado: cargo 0 (la verja ya no les factura)", () => {
    expect(
      sinComision([
        fila("pro-cancelado", { price_id: "price_pro_m", status: "canceled", canceled_at: "2026-11-20T10:00:00Z", last_event_at: "2026-11-20T10:00:01Z" }),
        fila("equipo-impagado", { price_id: "price_team_m", status: "unpaid" }),
      ]),
    ).toEqual(["equipo-impagado", "pro-cancelado"]);
  });

  it("la modalidad con comisión, viva o cancelada a mitad de mes, NO entra: se sella con su cargo, como siempre", () => {
    expect(
      sinComision([
        fila("viva", { price_id: "price_com_m", status: "active" }),
        fila("cancelada", { price_id: "price_com_m", status: "canceled", current_period_end: "2026-11-12T10:00:00Z" }),
      ]),
    ).toEqual([]);
  });

  it("⛔ ex-comisión cancelada de inmediato en octubre que pasa por Pro y lo cancela en noviembre: noviembre a 0, octubre no", () => {
    const filas = [
      fila("org", {
        price_id: "price_com_m",
        status: "canceled",
        canceled_at: "2026-10-25T08:00:00Z",
        current_period_end: "2026-11-10T09:00:00Z",
        last_event_at: "2026-10-25T08:00:01Z",
      }),
      fila("org", { price_id: "price_pro_m", status: "canceled", canceled_at: "2026-11-20T10:00:00Z", last_event_at: "2026-11-20T10:00:01Z" }),
    ];
    expect(sinComision(filas, "2026-11")).toEqual(["org"]);
    expect(sinComision(filas, "2026-10")).toEqual([]);
  });

  it("el mes MIXTO (comisión que llega al período y Pro, vivo o no) no cambia: no entra", () => {
    const comisionHastaEl10 = fila("mixta", {
      price_id: "price_com_m",
      status: "canceled",
      canceled_at: "2026-10-25T08:00:00Z",
      current_period_end: "2026-11-10T09:00:00Z",
      last_event_at: "2026-11-10T09:00:02Z",
    });
    expect(sinComision([comisionHastaEl10, fila("mixta", { price_id: "price_pro_m", status: "canceled" })])).toEqual([]);
    expect(sinComision([comisionHastaEl10, fila("mixta", { price_id: "price_pro_m", status: "active" })])).toEqual([]);
  });

  it("un Price desconocido o nulo en CUALQUIER fila: no entra (la tercera verja decide, con su alerta)", () => {
    expect(
      sinComision([
        fila("rara", { price_id: "price_pro_m", status: "canceled" }),
        fila("rara", { price_id: "price_hecho_a_mano", status: "active" }),
        fila("nula", { price_id: "price_team_m", status: "unpaid" }),
        fila("nula", { price_id: null, status: "active" }),
      ]),
    ).toEqual([]);
  });

  it("sin ninguna suscripción (Enterprise o piloto a mano) no aparece: sigue como antes", () => {
    expect(sinComision([])).toEqual([]);
    expect(sinComision([{ price_id: "price_pro_m", status: "canceled", current_period_end: null }])).toEqual([]);
  });

  it("ex-comisión que acabó en septiembre y cancela Pro en noviembre (caso 20): cargo 0", () => {
    expect(
      sinComision([
        fila("org", { price_id: "price_com_m", status: "canceled", current_period_end: "2026-09-01T00:00:00Z" }),
        fila("org", { price_id: "price_pro_m", status: "canceled" }),
      ]),
    ).toEqual(["org"]);
  });

  it("⛔ una comisión VIVA con current_period_end rancio NO se da por acabada: activa, past_due, trialing o unpaid, no entra", () => {
    // El fin de ciclo en la base se quedó en octubre (un evento perdido), pero
    // la suscripción de comisión sigue viva en Stripe: sellar a 0 sería
    // inmutable y sin alerta. Sigue como en main: cargo y revisión.
    const proCancelado = (org: string) =>
      fila(org, { price_id: "price_pro_m", status: "canceled", canceled_at: "2026-11-20T10:00:00Z", last_event_at: "2026-11-20T10:00:01Z" });
    const comisionRancia = (org: string, status: string) =>
      fila(org, { price_id: "price_com_m", status, current_period_end: "2026-10-15T09:00:00Z", last_event_at: "2026-09-15T09:00:01Z" });
    const filas = ["active", "past_due", "trialing", "unpaid"].flatMap((status) => [comisionRancia(status, status), proCancelado(status)]);
    expect(sinComision(filas)).toEqual([]);
  });

  it("⛔ una comisión con current_period_end ilegible (o nulo), o sin estado, NO se da por acabada: no entra", () => {
    const proCancelado = (org: string) => fila(org, { price_id: "price_pro_m", status: "canceled" });
    expect(
      sinComision([
        fila("ilegible", { price_id: "price_com_m", status: "canceled", current_period_end: "no-es-una-fecha" }),
        proCancelado("ilegible"),
        fila("nula", { price_id: "price_com_m", status: "canceled", current_period_end: null }),
        proCancelado("nula"),
        fila("sin-estado", { price_id: "price_com_m", status: null, current_period_end: "2026-09-01T00:00:00Z" }),
        proCancelado("sin-estado"),
        fila("incompleta", { price_id: "price_com_m", status: "incomplete", current_period_end: "2026-09-01T00:00:00Z" }),
        proCancelado("incompleta"),
      ]),
    ).toEqual([]);
  });

  it("una comisión TERMINADA (canceled o incomplete_expired) con fecha legible que no llega, junto a un Pro activado: entra", () => {
    expect(
      sinComision([
        fila("cancelada", { price_id: "price_com_m", status: "canceled", current_period_end: "2026-09-01T00:00:00Z" }),
        fila("cancelada", { price_id: "price_pro_m", status: "unpaid" }),
        fila("expirada", { price_id: "price_com_m", status: "incomplete_expired", current_period_end: "2026-09-01T00:00:00Z" }),
        fila("expirada", { price_id: "price_team_m", status: "canceled" }),
      ]),
    ).toEqual(["cancelada", "expirada"]);
  });

  it("⛔ sin un Pro o Equipo que llegara a ACTIVARSE no entra: checkout de Pro abandonado, o solo una comisión cancelada hace meses (como en main)", () => {
    expect(
      sinComision([
        // Enterprise o piloto a mano con un checkout de Pro que nunca se pagó.
        fila("checkout-abandonado", { price_id: "price_pro_m", status: "incomplete" }),
        fila("checkout-expirado", { price_id: "price_pro_y", status: "incomplete_expired" }),
        // Solo una comisión cancelada hace meses: ni Pro ni Equipo.
        fila("ex-comision", { price_id: "price_com_m", status: "canceled", current_period_end: "2026-06-01T00:00:00Z" }),
        // Las dos cosas juntas tampoco.
        fila("las-dos", { price_id: "price_com_m", status: "canceled", current_period_end: "2026-06-01T00:00:00Z" }),
        fila("las-dos", { price_id: "price_team_m", status: "incomplete_expired" }),
      ]),
    ).toEqual([]);
  });

  it("Pro o Equipo activado en cualquiera de sus estados (active, trialing, past_due, unpaid, canceled): entra", () => {
    const estados = ["active", "trialing", "past_due", "unpaid", "canceled"];
    expect(sinComision(estados.map((status) => fila(status, { price_id: "price_team_m", status })))).toEqual([...estados].sort());
  });

  it("⛔ un Pro cancelado en JUNIO no dice nada de noviembre: con ahorro medido en noviembre NO entra (cargo y alerta, como en main)", () => {
    const filas = [
      // Cancelado de inmediato en junio, con el ciclo pagado hasta julio.
      fila("inmediata", {
        price_id: "price_pro_m",
        status: "canceled",
        canceled_at: "2026-06-15T10:00:00Z",
        current_period_end: "2026-07-10T09:00:00Z",
        last_event_at: "2026-06-15T10:00:01Z",
      }),
      // Cancelado a fin de ciclo en junio (sin último evento: la regla de siempre).
      fila("fin-de-ciclo", { price_id: "price_pro_y", status: "canceled", canceled_at: "2026-06-01T10:00:00Z", current_period_end: "2026-06-30T09:00:00Z" }),
    ];
    expect(sinComision(filas, "2026-11")).toEqual([]);
    // El mes en que terminó, sí: ahí el Pro llega al período.
    expect(sinComision(filas, "2026-06")).toEqual(["fin-de-ciclo", "inmediata"]);
  });

  it("⛔ ex-comisión de junio y Pro cancelado en junio: noviembre NO entra (como en main)", () => {
    const filas = [
      fila("org", { price_id: "price_com_m", status: "canceled", canceled_at: "2026-06-02T08:00:00Z", current_period_end: "2026-06-10T09:00:00Z", last_event_at: "2026-06-02T08:00:01Z" }),
      fila("org", { price_id: "price_pro_m", status: "canceled", canceled_at: "2026-06-20T10:00:00Z", current_period_end: "2026-07-02T09:00:00Z", last_event_at: "2026-06-20T10:00:01Z" }),
    ];
    expect(sinComision(filas, "2026-11")).toEqual([]);
  });

  it("⛔ Equipo IMPAGADO desde junio (su ciclo se quedó en junio): noviembre NO entra; el impagado cuyo ciclo llega a noviembre, sí", () => {
    expect(
      sinComision([
        fila("impagado-desde-junio", { price_id: "price_team_m", status: "unpaid", current_period_end: "2026-06-15T08:00:00Z", last_event_at: "2026-06-15T08:00:01Z" }),
        fila("impagado-en-noviembre", { price_id: "price_team_m", status: "unpaid", current_period_end: "2026-11-15T08:00:00Z", last_event_at: "2026-11-15T08:00:01Z" }),
        fila("impagado-sin-fecha", { price_id: "price_team_m", status: "unpaid", current_period_end: null }),
      ]),
    ).toEqual(["impagado-en-noviembre"]);
  });

  it("basta con que UN Pro o Equipo llegue al período: Pro cancelado en junio y Equipo impagado en noviembre, entra", () => {
    expect(
      sinComision([
        fila("org", { price_id: "price_pro_m", status: "canceled", canceled_at: "2026-06-15T10:00:00Z", current_period_end: "2026-07-10T09:00:00Z", last_event_at: "2026-06-15T10:00:01Z" }),
        fila("org", { price_id: "price_team_m", status: "unpaid", current_period_end: "2026-11-20T08:00:00Z" }),
      ]),
    ).toEqual(["org"]);
  });

  it("el borde del período: cancelado justo al empezar el mes NO llega; vivo o impagado con el ciclo justo en el inicio, sí", () => {
    expect(
      sinComision([
        fila("cancelado-en-el-borde", { price_id: "price_pro_m", status: "canceled", current_period_end: "2026-11-01T00:00:00Z" }),
        fila("impagado-en-el-borde", { price_id: "price_pro_m", status: "unpaid", current_period_end: "2026-11-01T00:00:00Z" }),
        fila("cancelado-ilegible", { price_id: "price_pro_m", status: "canceled", current_period_end: "no-es-una-fecha" }),
      ]),
    ).toEqual(["impagado-en-el-borde"]);
    expect(sinComision([fila("org", { price_id: "price_pro_m", status: "unpaid" })], "nov")).toEqual([]);
  });

  it("el price_id NO se recorta: un Pro con espacios es un Price desconocido, como en `planDelPrecio` de main", () => {
    expect(
      sinComision([
        fila("con-espacios", { price_id: " price_pro_m ", status: "canceled", canceled_at: "2026-11-20T10:00:00Z", last_event_at: "2026-11-20T10:00:01Z" }),
        fila("equipo-con-salto", { price_id: "price_team_m\n", status: "unpaid" }),
      ]),
    ).toEqual([]);
  });

  it("sin precios de comisión configurados, una fila de comisión es desconocida: esa org no entra; la de solo Pro, sí", () => {
    expect(
      sinComision(
        [fila("legado", { price_id: "price_com_m", status: "active" }), fila("pro", { price_id: "price_pro_y", status: "canceled" })],
        "2026-11",
        [],
      ),
    ).toEqual(["pro"]);
  });
});
