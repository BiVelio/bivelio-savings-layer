import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ESTADOS_CON_PLAN } from "@/lib/billing/plan-de-la-org";
import { ganaLaEscritura } from "@/lib/stripe/guardia-orden";

/**
 * UNA ORG CON VARIAS SUSCRIPCIONES: EL EVENTO DE LA VIEJA NO BAJA A LA QUE PAGA.
 *
 * `subscriptions.org_id` no es único. El checkout deja comprar otra suscripción
 * cuando la anterior está `unpaid` o cancelada (checkout/route.ts,
 * ESTADOS_QUE_BLOQUEAN), así que una org puede tener varias filas. El caso que
 * encontró la revisión: un Pro pasa a `unpaid`, el cliente compra Team y, más
 * tarde, Stripe cancela el Pro viejo. `handleSubDeleted` hacía `plan = free`,
 * revocaba TODAS las licencias de pago de la org (también la de Team) y la
 * devolvía a Medir mientras Team seguía cobrando. Lo mismo con un `updated`
 * tardío del Pro viejo (`setOrgPlan(planForStatus('unpaid'))` = free).
 *
 * Aquí la base de datos es un doble CON ESTADO (el de webhook-mismo-segundo,
 * con la misma regla de orden en el UPDATE guardado) y las licencias viven en
 * ella, así que se ve de verdad qué queda revocado y qué plan queda escrito.
 */

// --- base de datos falsa CON ESTADO -------------------------------------------
type Fila = Record<string, unknown>;
const db: Record<string, Fila[]> = {};
function reiniciarDb() {
  for (const k of Object.keys(db)) delete db[k];
  for (const t of ["subscriptions", "organizations", "org_members", "licenses", "stripe_events", "billing_audit"]) db[t] = [];
}
reiniciarDb();

/**
 * Las lecturas «¿otra suscripción viva?» (la única lectura de `subscriptions`
 * filtrada por estado que hace el webhook) se cuentan; la que lleve el número
 * de `fallaLaLectura` devuelve error (red caída). En un manejador que baja:
 * 1 = la de ANTES de escribir la fila propia; 2 = la de DESPUÉS, que decide; 3 =
 * la confirmación tras cortar o tras sostener a la superviviente.
 * `vivasPorLectura` guarda cuántas filas vivas (de la org, también la propia)
 * devolvió cada una.
 */
let lecturasDeOtrasVivas = 0;
let fallaLaLectura: number | null = null;
const vivasPorLectura: number[] = [];
/**
 * PAUSAS para fijar un entrelazado cualquiera: un manejador que llega a un punto
 * con pausa avisa (`haLlegado`) y espera a que se abra; entretanto el test hace
 * entrar ENTERO el otro aviso. Cada pausa sirve una sola vez. Puntos:
 *   `sub:<stripe id>`  el UPDATE de la fila de esa suscripción;
 *   `lectura:<n>`      la n-ésima lectura «¿otra viva?»;
 *   `select:licenses`  una lectura de `licenses` del propio webhook (la primera
 *                      del `deleted` es la que elige las candidatas del corte);
 *   `plan:<plan>`      la escritura de ese plan en `organizations`;
 *   `revocarTodas`, `medir`, `emitir`  revokeAllLicenses, volverAMedir, issueLicense;
 *   `revocar:<jti>`    revokeLicense de esa licencia.
 * Todas paran ANTES de ejecutar lo suyo.
 */
const pausas: Record<string, { llego: () => void; abierta: Promise<void> }> = {};
function pausar(clave: string) {
  let llego!: () => void;
  let abrir!: () => void;
  const haLlegado = new Promise<void>((r) => (llego = r));
  const abierta = new Promise<void>((r) => (abrir = r));
  pausas[clave] = { llego, abierta };
  return { haLlegado, abrir };
}
async function pasarPorPausa(clave: string) {
  const p = pausas[clave];
  if (!p) return;
  delete pausas[clave];
  p.llego();
  await p.abierta;
}
/**
 * COMPUERTAS para fijar un entrelazado: si hay una para un `stripe_subscription_id`,
 * el UPDATE de su fila en `subscriptions` espera a que se abra. Sirve para
 * reproducir sin azar la carrera en que el manejador de una suscripción lee a la
 * otra antes de que ésta escriba.
 */
const compuertas: Record<string, Promise<void>> = {};

function tabla(nombre: string) {
  const filas = (db[nombre] ??= []);
  const filtros: ((f: Fila) => boolean)[] = [];
  const igualdades: Record<string, unknown> = {};
  let accion: "select" | "update" | "insert" = "select";
  let filtraPorEstado = false;
  let descendente = false;
  let cambio: Fila = {};
  const q: Record<string, unknown> & { then?: unknown } = {};
  q.select = () => q;
  // Las filas están en orden de inserción, que aquí es el de emisión: «más nueva
  // primero» (`issued_at`/`created_at` descendente) es el orden inverso.
  q.order = (_c: string, o?: { ascending?: boolean }) => ((descendente = o?.ascending === false), q);
  q.limit = () => q;
  q.eq = (c: string, v: unknown) => ((igualdades[c] = v), filtros.push((f) => f[c] === v), q);
  // Como en SQL: `NULL <> x` no es verdadero, así que una fila con la columna nula
  // NO pasa un `.neq`. Con `!==` de JS sí pasaba, y un `.neq` por
  // `stripe_subscription_id` (que dejaría fuera las filas puestas a mano) salía verde.
  q.neq = (c: string, v: unknown) => (filtros.push((f) => f[c] != null && v != null && f[c] !== v), q);
  q.in = (c: string, v: unknown[]) => {
    if (c === "status") filtraPorEstado = true;
    filtros.push((f) => v.includes(f[c]));
    return q;
  };
  q.is = (c: string, v: unknown) => (filtros.push((f) => (f[c] ?? null) === v), q);
  q.like = () => (filtros.push(() => false), q);
  q.or = (cond: string) => {
    const iso = /last_event_at\.lt\."([^"]+)"/.exec(cond)![1]!;
    filtros.push((f) => ganaLaEscritura(iso, (f.last_event_at as string) ?? null, (f.status as string) ?? null));
    return q;
  };
  q.update = (c: Fila) => ((accion = "update"), (cambio = c), q);
  q.insert = (c: Fila) => {
    accion = "insert";
    if (nombre === "subscriptions" && filas.some((f) => f.stripe_subscription_id === c.stripe_subscription_id)) {
      cambio = { __dup: true };
      return q;
    }
    filas.push({ id: `${nombre}-${filas.length + 1}`, ...c });
    cambio = c;
    return q;
  };
  q.upsert = (c: Fila) => {
    filas.push(c);
    return Promise.resolve({ error: null });
  };
  // La única lectura de `subscriptions` por estado que hace el webhook es la de «¿otra viva?».
  const esLecturaDeVivas = () => accion === "select" && nombre === "subscriptions" && filtraPorEstado;
  const ejecutar = (numeroDeLectura: number | null = null) => {
    if (accion === "insert") return cambio.__dup ? { data: null, error: { code: "23505" } } : { data: [filas[filas.length - 1]], error: null };
    if (numeroDeLectura !== null && numeroDeLectura === fallaLaLectura) return { data: null, error: { message: "connection reset" } };
    const sel = filas.filter((f) => filtros.every((p) => p(f)));
    if (descendente) sel.reverse();
    if (accion === "update") sel.forEach((f) => Object.assign(f, cambio));
    if (numeroDeLectura !== null) vivasPorLectura.push(sel.length);
    return { data: sel, error: null };
  };
  q.maybeSingle = async () => {
    const r = ejecutar();
    return { data: (r.data as unknown[] | null)?.[0] ?? null, error: r.error };
  };
  q.then = (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) => {
    const numeroDeLectura = esLecturaDeVivas() ? ++lecturasDeOtrasVivas : null;
    const compuerta =
      accion === "update" && nombre === "subscriptions" ? compuertas[String(igualdades.stripe_subscription_id)] : undefined;
    if (compuerta) return compuerta.then(() => ok(ejecutar()), ko);
    const clave =
      accion === "update" && nombre === "subscriptions"
        ? `sub:${String(igualdades.stripe_subscription_id)}`
        : accion === "update" && nombre === "organizations" && "plan" in cambio
          ? `plan:${String(cambio.plan)}`
          : numeroDeLectura !== null
            ? `lectura:${numeroDeLectura}`
            : accion === "select" && nombre === "licenses"
              ? "select:licenses"
              : null;
    if (clave && pausas[clave]) return pasarPorPausa(clave).then(() => ok(ejecutar(numeroDeLectura)), ko);
    return ok(ejecutar(numeroDeLectura));
  };
  return q;
}

const USUARIO = "11111111-1111-4111-8111-111111111111";
const ORG = "22222222-2222-4222-8222-222222222222";
const T0 = 1_800_000_000; // el Pro ya estaba `unpaid` en la base
const T_TEAM = T0 + 1_000; // el cliente compra Team
const T_TARDE = T0 + 2_000; // un evento del Pro viejo después de la compra
const iso = (u: number) => new Date(u * 1000).toISOString();

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: (n: string) => tabla(n) }) }));
vi.mock("@/lib/stripe/env", () => ({
  billingFullyConfigured: true,
  priceIdFor: () => "price_legado",
  priceIdForPlan: (p: string) => (p === "pro" ? "price_pro" : p === "equipo" ? "price_team" : "price_legado"),
  preciosSinComision: () => ({ pro: ["price_pro"], equipo: ["price_team"] }),
  STRIPE_SECRET_KEY: "sk_test_falsa",
  STRIPE_WEBHOOK_SECRET: "whsec_falsa",
  STRIPE_PRICE_ID_MONTHLY: "price_legado",
  STRIPE_PRICE_ID_YEARLY: "price_legado_anual",
}));
const alertas: { nivel: string; asunto: string; detalle?: Record<string, unknown> }[] = [];
vi.mock("@/lib/observabilidad/alerta", () => ({
  alertar: async (a: { nivel: string; asunto: string; detalle?: Record<string, unknown> }) => {
    alertas.push(a);
  },
}));
// La verja de producto reconoce Pro y Team por el entorno (lib/stripe/atribucion.ts#preciosPropios).
vi.stubEnv("STRIPE_PRICE_ID_PRO_MONTHLY", "price_pro");
vi.stubEnv("STRIPE_PRICE_ID_TEAM_MONTHLY", "price_team");

const suscripcion = (id: "sub_pro" | "sub_team", status: string, extra: Fila = {}) => ({
  id,
  status,
  cancel_at_period_end: false,
  canceled_at: null,
  customer: "cus_1",
  metadata: { org_id: ORG, user_id: USUARIO },
  items: {
    data: [
      {
        id: `si_${id}`,
        quantity: id === "sub_team" ? 10 : 3,
        price: { id: id === "sub_team" ? "price_team" : "price_pro" },
        current_period_start: T0,
        current_period_end: T0 + 30 * 86400,
      },
    ],
  },
  ...extra,
});

/** Lo que Stripe dice EN VIVO de cada suscripción (lo que devuelve `retrieve`). */
const enVivo: Record<string, Fila> = {};
const construirEvento = vi.fn();
vi.mock("@/lib/stripe/client", () => ({
  getStripe: () => ({
    webhooks: { constructEvent: (...a: unknown[]) => construirEvento(...a) },
    customers: { list: async () => ({ data: [] }) },
    subscriptions: {
      retrieve: async (id: string) => {
        const s = enVivo[id];
        if (!s) throw new Error(`retrieve inesperado: ${id}`);
        return s;
      },
    },
  }),
}));

// --- licencias en la misma base -----------------------------------------------
const vivasDePago = () => db.licenses!.filter((l) => l.org_id === ORG && l.revoked === false && l.plan !== "measure");
/**
 * `issueLicense` CON EL CANDADO DE 0018 (`licenses_una_viva_por_periodo`: una viva
 * por org, caducidad y asientos, de cualquier plan). Si ya hay una viva igual, el
 * INSERT real choca (23505) y lib/license/issue.ts devuelve la existente en vez
 * de crear otra. Sin modelarlo, una re-emisión con los mismos asientos y la misma
 * caducidad salía como licencia NUEVA (la más nueva) y las pruebas daban por
 * buena una restauración que en producción no hace nada.
 */
const emitir = vi.fn(
  async (_a: unknown, i: { orgId: string; seats: number; periodEndUnix: number; subscriptionId?: string | null }) => {
    await pasarPorPausa("emitir");
    const yaViva = db
      .licenses!.filter(
        (l) => l.org_id === i.orgId && l.revoked === false && l.expires_at === i.periodEndUnix && l.seats === i.seats,
      )
      .at(-1);
    if (yaViva) return { jti: yaViva.id as string, token: "t", expiresAt: i.periodEndUnix };
    const id = `lic-${db.licenses!.length + 1}`;
    db.licenses!.push({
      id,
      org_id: i.orgId,
      seats: i.seats,
      expires_at: i.periodEndUnix,
      plan: "pro",
      revoked: false,
      subscription_id: i.subscriptionId ?? null,
    });
    return { jti: id, token: "t", expiresAt: i.periodEndUnix };
  },
);
type OpcionesDeRevocar = { conservarMedir?: boolean; soloEstas?: readonly string[]; tambienLasDe?: string | null };
const revocar = vi.fn(async (_a: unknown, orgId: string, _motivo: string, opts: OpcionesDeRevocar = {}) => {
  await pasarPorPausa("revocarTodas");
  const ids: string[] = [];
  for (const l of db.licenses!) {
    if (l.org_id !== orgId || l.revoked !== false) continue;
    // Como lib/license/issue.ts: con `soloEstas`, solo las de la lista y las de `tambienLasDe`.
    const deLaSuscripcion = opts.tambienLasDe != null && l.subscription_id === opts.tambienLasDe;
    if (opts.soloEstas && !opts.soloEstas.includes(l.id as string) && !deLaSuscripcion) continue;
    if (opts.conservarMedir && l.plan === "measure") continue;
    l.revoked = true;
    ids.push(l.id as string);
  }
  return ids;
});
/** `revokeLicense` (una sola, libro + fila): la que usa el `deleted` cuando la org tiene otra viva.
 *  El 4.º argumento es la org que va a la fila del ledger (16-12-2026). */
const revocarUna = vi.fn(async (_a: unknown, jti: string, _motivo: string, _orgId: string | null) => {
  await pasarPorPausa(`revocar:${jti}`);
  const l = db.licenses!.find((x) => x.id === jti);
  if (l) l.revoked = true;
});
vi.mock("@/lib/license/issue", () => ({
  issueLicense: (...a: unknown[]) => emitir(...(a as Parameters<typeof emitir>)),
  revokeLicense: (...a: unknown[]) => revocarUna(...(a as [unknown, string, string, string | null])),
  supersedeLicense: async (_a: unknown, jti: string) => {
    const l = db.licenses!.find((x) => x.id === jti);
    if (l) l.superseded_at = "ya";
  },
  currentPaidLicense: async () => {
    const l = vivasDePago().at(-1);
    return l ? { jti: l.id as string, seats: l.seats as number, expiresAt: iso(T0 + 30 * 86400) } : null;
  },
  currentPaidLicenseJti: async () => (vivasDePago().at(-1)?.id as string | undefined) ?? null,
  revokeAllLicenses: (...a: unknown[]) => revocar(...(a as [unknown, string, string, OpcionesDeRevocar])),
}));
/** `volverAMedir` CON EL CANDADO DE 0033 (una Medir viva por org): si ya hay una, la conserva y no emite. */
const volverAMedir = vi.fn(async (_a: unknown, orgId: string) => {
  await pasarPorPausa("medir");
  const viva = db.licenses!.find((l) => l.org_id === orgId && l.plan === "measure" && l.revoked === false);
  if (viva) return { resultado: "ya-viva", jti: viva.id as string };
  const id = `lic-medir-${db.licenses!.length + 1}`;
  db.licenses!.push({ id, org_id: orgId, plan: "measure", revoked: false });
  return { resultado: "emitida", jti: id };
});
vi.mock("@/lib/license/medir", () => ({ volverAMedir: (...a: unknown[]) => volverAMedir(...(a as [unknown, string])) }));

// --- envío de avisos ------------------------------------------------------------
let n = 0;
async function enviar(type: string, object: unknown, created: number, id = `evt_${++n}_${type}`) {
  construirEvento.mockReturnValueOnce({ id, type, created, data: { object } });
  const { POST } = await import("./stripe/webhook/route.js");
  return POST(new Request("https://savings.bivelio.com/api/stripe/webhook", { method: "POST", headers: { "stripe-signature": "x" }, body: "{}" }));
}

/** El cliente compra Team: el checkout de una suscripción que Stripe ya tiene activa. */
async function comprarTeam(created = T_TEAM, status = "active") {
  enVivo.sub_team = suscripcion("sub_team", status);
  return enviar(
    "checkout.session.completed",
    {
      id: "cs_team",
      mode: "subscription",
      subscription: "sub_team",
      client_reference_id: USUARIO,
      customer_email: "cliente@example.com",
      amount_total: 9900,
      metadata: { org_id: ORG, user_id: USUARIO, email: "cliente@example.com", plan: "equipo" },
    },
    created,
  );
}

const cancelarPro = (created: number) => {
  const cancelada = suscripcion("sub_pro", "canceled", { canceled_at: created });
  enVivo.sub_pro = cancelada;
  return enviar("customer.subscription.deleted", cancelada, created);
};
const actualizarPro = (status: string, created: number) => {
  const foto = suscripcion("sub_pro", status, status === "canceled" ? { canceled_at: created } : {});
  enVivo.sub_pro = foto;
  return enviar("customer.subscription.updated", foto, created);
};

const plan = () => db.organizations!.find((o) => o.id === ORG)?.plan;
const filaDe = (stripeId: string) => db.subscriptions!.find((s) => s.stripe_subscription_id === stripeId);
const licenciasDeTeam = () => {
  const team = filaDe("sub_team");
  return db.licenses!.filter((l) => team && l.subscription_id === team.id);
};
const auditado = (kind: string) => db.billing_audit!.filter((a) => a.kind === kind);
const licencia = (id: string) => db.licenses!.find((l) => l.id === id);
const avisosDeOtraViva = () => alertas.filter((a) => a.nivel === "aviso" && /otra viva/.test(a.asunto));

/**
 * La org como la deja un Pro que dejó de pagar: su fila en `statusPro`, el plan
 * ya en `free` (el `updated` a `unpaid` lo bajó) y la licencia del Pro todavía
 * viva (el impago no revoca: caduca sola).
 */
function sembrarProQueDejoDePagar(statusPro = "unpaid") {
  db.organizations!.push({ id: ORG, plan: "free", owner_user_id: USUARIO });
  db.subscriptions!.push({
    id: "fila-pro",
    org_id: ORG,
    stripe_subscription_id: "sub_pro",
    status: statusPro,
    seats: 3,
    price_id: "price_pro",
    current_period_end: iso(T0 + 30 * 86400),
    last_event_at: iso(T0),
    past_due_since: null,
  });
  db.licenses!.push({ id: "lic-pro", org_id: ORG, seats: 3, plan: "pro", revoked: false, subscription_id: "fila-pro" });
  enVivo.sub_pro = suscripcion("sub_pro", statusPro);
}

beforeEach(() => {
  reiniciarDb();
  for (const k of Object.keys(enVivo)) delete enVivo[k];
  for (const k of Object.keys(compuertas)) delete compuertas[k];
  for (const k of Object.keys(pausas)) delete pausas[k];
  lecturasDeOtrasVivas = 0;
  vivasPorLectura.length = 0;
  fallaLaLectura = null;
  alertas.length = 0;
  emitir.mockClear();
  revocar.mockClear();
  revocarUna.mockClear();
  volverAMedir.mockClear();
  construirEvento.mockReset();
});

/**
 * LA FILA DEL LEDGER LLEVA LA ORGANIZACIÓN (16-12-2026), en TODOS los escenarios:
 * cada revocación suelta del webhook (`revokeLicense`) pasa la org de la propia
 * licencia, y cada corte por org (`revokeAllLicenses`) la de la org. Sin ella,
 * `bvsala.revocations.org_id` quedaba nulo en todas las filas.
 */
afterEach(() => {
  for (const c of revocarUna.mock.calls) {
    const suya = (licencia(c[1])?.org_id as string | undefined) ?? ORG;
    expect(c[3], `revokeLicense(${c[1]}) sin la org de su licencia`).toBe(suya);
  }
  for (const c of revocar.mock.calls) expect(c[1], "revokeAllLicenses sin la org").toBe(ORG);
});

describe("varias suscripciones · customer.subscription.deleted del Pro viejo", () => {
  it("⛔ llega DESPUÉS de comprar Team: la org sigue en pro, se revoca SOLO la licencia del Pro y no vuelve a Medir", async () => {
    sembrarProQueDejoDePagar("unpaid");
    expect((await comprarTeam()).status).toBe(200);
    expect(plan()).toBe("pro");
    expect(licenciasDeTeam()).toHaveLength(1);

    expect((await cancelarPro(T_TARDE)).status).toBe(200);

    expect(plan()).toBe("pro");
    expect(revocar).not.toHaveBeenCalled(); // nada de revokeAllLicenses: es por org
    expect(volverAMedir).not.toHaveBeenCalled();
    expect(licenciasDeTeam().every((l) => l.revoked === false)).toBe(true);
    // La del Pro cancelado sí se corta (libro + fila, por revokeLicense).
    expect(revocarUna.mock.calls.map((c) => c[1])).toEqual(["lic-pro"]);
    // …con la org de la licencia para la fila del ledger.
    expect(revocarUna.mock.calls.map((c) => c[3])).toEqual([ORG]);
    expect(licencia("lic-pro")!.revoked).toBe(true);
    expect(db.licenses!.some((l) => l.plan === "measure")).toBe(false);
    // La fila del Pro sí queda cancelada: lo que se protege es la org, no la suscripción muerta.
    expect(filaDe("sub_pro")!.status).toBe("canceled");
    expect(filaDe("sub_team")!.status).toBe("active");
    const rastro = auditado("sub_deleted_otra_viva");
    expect(rastro).toHaveLength(1);
    expect(rastro[0]!.detail).toMatchObject({
      otrasVivas: [{ stripeSubId: "sub_team", status: "active" }],
      revokedJtis: ["lic-pro"],
      licenciaSuperviviente: false, // Team ya tiene la suya
    });
    expect(auditado("sub_deleted")).toHaveLength(0);
    expect(avisosDeOtraViva()).toHaveLength(1);
    expect(emitir).toHaveBeenCalledTimes(1); // solo la del checkout de Team
  });

  it("⛔ creado ANTES de la compra pero ENTREGADO después (reintento de Stripe): tampoco baja ni corta lo de Team", async () => {
    // Stripe canceló el Pro en T0+500, la primera entrega falló (5xx) y el
    // reintento llega cuando Team ya está pagado. La guardia de orden lo deja
    // pasar (la fila del Pro solo tenía T0), así que la que decide es la nueva.
    sembrarProQueDejoDePagar("unpaid");
    await comprarTeam();
    expect((await cancelarPro(T0 + 500)).status).toBe(200);
    expect(plan()).toBe("pro");
    expect(revocar).not.toHaveBeenCalled();
    expect(volverAMedir).not.toHaveBeenCalled();
    expect(licenciasDeTeam().every((l) => l.revoked === false)).toBe(true);
    expect(licencia("lic-pro")!.revoked).toBe(true);
    expect(filaDe("sub_pro")!.status).toBe("canceled");
  });

  it("llega ANTES de comprar Team: baja a free y revoca lo del Pro, como hoy; después Team sube a pro con su licencia", async () => {
    sembrarProQueDejoDePagar("unpaid");
    expect((await cancelarPro(T0 + 500)).status).toBe(200);
    expect(plan()).toBe("free");
    expect(revocar).toHaveBeenCalledTimes(1);
    expect(db.licenses!.find((l) => l.id === "lic-pro")!.revoked).toBe(true);
    expect(volverAMedir).toHaveBeenCalledTimes(1);

    expect((await comprarTeam()).status).toBe(200);
    expect(plan()).toBe("pro");
    expect(licenciasDeTeam()).toHaveLength(1);
    expect(licenciasDeTeam()[0]!.revoked).toBe(false);
  });
});

describe("varias suscripciones · customer.subscription.updated del Pro viejo", () => {
  it("⛔ `unpaid` que llega DESPUÉS de comprar Team: la org sigue en pro", async () => {
    sembrarProQueDejoDePagar("unpaid");
    await comprarTeam();
    expect((await actualizarPro("unpaid", T_TARDE)).status).toBe(200);
    expect(plan()).toBe("pro");
    expect(revocar).not.toHaveBeenCalled();
    expect(licenciasDeTeam().every((l) => l.revoked === false)).toBe(true);
    expect(filaDe("sub_pro")!.status).toBe("unpaid");
    expect(auditado("sub_upsert_otra_viva")).toHaveLength(1);
    expect(avisosDeOtraViva()).toHaveLength(1);
    // Un evento de una suscripción sin plan no emite, re-emite ni revoca nada.
    expect(emitir).toHaveBeenCalledTimes(1); // solo la del checkout de Team
    expect(revocarUna).not.toHaveBeenCalled();
  });

  it("⛔ `past_due → unpaid` creado ANTES de la compra y entregado DESPUÉS: la org sigue en pro", async () => {
    // «Un upsert de la fila vieja que llega tarde»: la fila del Pro estaba en
    // past_due a T0; su paso a unpaid (T0+500) se entrega tras el checkout de Team.
    sembrarProQueDejoDePagar("past_due");
    await comprarTeam();
    expect(plan()).toBe("pro");
    expect((await actualizarPro("unpaid", T0 + 500)).status).toBe(200);
    expect(filaDe("sub_pro")!.status).toBe("unpaid");
    expect(plan()).toBe("pro");
  });

  it("⛔ con la foto `canceled` (Stripe ya la canceló) DESPUÉS de comprar Team: la org sigue en pro", async () => {
    sembrarProQueDejoDePagar("unpaid");
    await comprarTeam();
    expect((await actualizarPro("canceled", T_TARDE)).status).toBe(200);
    expect(filaDe("sub_pro")!.status).toBe("canceled");
    expect(plan()).toBe("pro");
    expect(revocar).not.toHaveBeenCalled();
  });

  it("`unpaid` que llega ANTES de comprar Team: baja a free, como hoy; después Team sube a pro", async () => {
    sembrarProQueDejoDePagar("past_due");
    db.organizations![0]!.plan = "pro";
    expect((await actualizarPro("unpaid", T0 + 500)).status).toBe(200);
    expect(plan()).toBe("free");
    expect((await comprarTeam()).status).toBe(200);
    expect(plan()).toBe("pro");
    expect(licenciasDeTeam()).toHaveLength(1);
  });

  it("la subida no cambia: un `updated` activo del propio Team escribe pro aunque el Pro viejo siga `unpaid`", async () => {
    sembrarProQueDejoDePagar("unpaid");
    enVivo.sub_team = suscripcion("sub_team", "active");
    expect((await enviar("customer.subscription.updated", enVivo.sub_team, T_TEAM)).status).toBe(200);
    expect(plan()).toBe("pro");
    expect(auditado("sub_upsert_otra_viva")).toHaveLength(0);
  });
});

describe("una sola suscripción viva: EXACTAMENTE como hoy", () => {
  it("deleted de la única suscripción → plan free, revoca todo lo pagado (conserva Medir) y vuelve a Medir", async () => {
    sembrarProQueDejoDePagar("active");
    db.organizations![0]!.plan = "pro";
    expect((await cancelarPro(T_TARDE)).status).toBe(200);
    expect(plan()).toBe("free");
    expect(revocar).toHaveBeenCalledTimes(1);
    // Solo las candidatas elegidas antes de la lectura que decide el corte (aquí, la
    // del Pro) y las de la propia suscripción cancelada.
    expect((revocar.mock.calls[0] as unknown[])[3]).toEqual({ conservarMedir: true, soloEstas: ["lic-pro"], tambienLasDe: "fila-pro" });
    // La org del corte: revokeAllLicenses la pasa a cada fila del ledger.
    expect(revocar.mock.calls[0]![1]).toBe(ORG);
    expect(db.licenses!.find((l) => l.id === "lic-pro")!.revoked).toBe(true);
    expect(volverAMedir).toHaveBeenCalledTimes(1);
    expect(auditado("sub_deleted")).toHaveLength(1);
    expect(auditado("sub_deleted_otra_viva")).toHaveLength(0);
    // El camino de siempre: revokeAllLicenses, ninguna revocación suelta ni aviso nuevo.
    expect(revocarUna).not.toHaveBeenCalled();
    expect(avisosDeOtraViva()).toHaveLength(0);
    expect(emitir).not.toHaveBeenCalled();
  });

  it("deleted de la única suscripción con una Medir viva de antes: la Medir no es candidata del corte y se conserva (no se emite otra)", async () => {
    // Quien venía de Medir y pagó conserva su Medir (convive con la de pago). Las
    // candidatas del corte son solo las de PAGO; la vuelta a Medir encuentra la
    // suya viva (candado de 0033) y no emite otra.
    sembrarProQueDejoDePagar("active");
    db.organizations![0]!.plan = "pro";
    db.licenses!.unshift({ id: "lic-medir-antes", org_id: ORG, plan: "measure", revoked: false });
    expect((await cancelarPro(T_TARDE)).status).toBe(200);
    expect(plan()).toBe("free");
    expect((revocar.mock.calls[0] as unknown[])[3]).toEqual({ conservarMedir: true, soloEstas: ["lic-pro"], tambienLasDe: "fila-pro" });
    expect(licencia("lic-pro")!.revoked).toBe(true);
    expect(licencia("lic-medir-antes")!.revoked).toBe(false);
    await expect(volverAMedir.mock.results[0]!.value).resolves.toEqual({ resultado: "ya-viva", jti: "lic-medir-antes" });
    expect(db.licenses!.filter((l) => l.plan === "measure")).toHaveLength(1);
    expect(laVigente()?.id).toBe("lic-medir-antes");
  });

  it("updated `unpaid` de la única suscripción → plan free", async () => {
    sembrarProQueDejoDePagar("past_due");
    db.organizations![0]!.plan = "pro";
    expect((await actualizarPro("unpaid", T_TARDE)).status).toBe(200);
    expect(plan()).toBe("free");
    expect(auditado("sub_upsert_otra_viva")).toHaveLength(0);
    expect(avisosDeOtraViva()).toHaveLength(0);
  });

  for (const estadoDeLaOtra of ["unpaid", "canceled", "incomplete", "incomplete_expired", "paused"]) {
    it(`la otra fila en \`${estadoDeLaOtra}\` no cuenta como viva: deleted de Team → free, revoca y Medir`, async () => {
      sembrarProQueDejoDePagar(estadoDeLaOtra);
      await comprarTeam();
      enVivo.sub_team = suscripcion("sub_team", "canceled", { canceled_at: T_TARDE });
      expect((await enviar("customer.subscription.deleted", enVivo.sub_team, T_TARDE)).status).toBe(200);
      expect(plan()).toBe("free");
      expect(revocar).toHaveBeenCalledTimes(1);
      expect(vivasDePago()).toHaveLength(0);
      expect(volverAMedir).toHaveBeenCalledTimes(1);
    });
  }
});

describe("qué cuenta como «otra viva»: ESTADOS_CON_PLAN, la lista de plan-de-la-org", () => {
  for (const estadoDeTeam of ESTADOS_CON_PLAN) {
    it(`Team en \`${estadoDeTeam}\` protege a la org del deleted del Pro viejo`, async () => {
      sembrarProQueDejoDePagar("unpaid");
      await comprarTeam();
      filaDe("sub_team")!.status = estadoDeTeam; // p. ej. un impago posterior de Team (past_due)
      await cancelarPro(T_TARDE);
      expect(plan()).toBe("pro");
      expect(revocar).not.toHaveBeenCalled();
    });
  }
});

describe("las dos canceladas A LA VEZ (p. ej. se borra el cliente en Stripe)", () => {
  it("⛔ los dos `deleted` en paralelo: al menos uno corta — plan free y ninguna licencia de pago viva", async () => {
    // Por eso la comprobación va DESPUÉS de escribir la fila propia: si cada
    // manejador mirara antes, los dos verían a la otra todavía `active` y
    // ninguno revocaría. Leyendo tras su propia escritura, el último en leer ve
    // a la otra ya cancelada.
    sembrarProQueDejoDePagar("active");
    await comprarTeam(T_TEAM, "active");
    filaDe("sub_pro")!.status = "active"; // las dos vivas a la vez (el Pro se recuperó de su impago)
    const proCancelada = suscripcion("sub_pro", "canceled", { canceled_at: T_TARDE });
    const teamCancelada = suscripcion("sub_team", "canceled", { canceled_at: T_TARDE });
    enVivo.sub_pro = proCancelada;
    enVivo.sub_team = teamCancelada;
    const [a, b] = await Promise.all([
      enviar("customer.subscription.deleted", proCancelada, T_TARDE),
      enviar("customer.subscription.deleted", teamCancelada, T_TARDE),
    ]);
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(filaDe("sub_pro")!.status).toBe("canceled");
    expect(filaDe("sub_team")!.status).toBe("canceled");
    expect(plan()).toBe("free");
    expect(vivasDePago()).toHaveLength(0);
    expect(volverAMedir).toHaveBeenCalled();
  });
});

describe("si no se puede comprobar si hay otra viva: nunca se corta, y el reintento de Stripe entra limpio", () => {
  const registrado = (id: string) => db.stripe_events!.some((e) => e.id === id);
  const alertaDeLaLectura = () =>
    alertas.some((a) => a.nivel === "critico" && /otra suscripción viva/.test(String(a.detalle?.motivo)));

  it("deleted con Team viva, falla la PRIMERA lectura: 503 sin escribir nada; el reintento no baja ni revoca", async () => {
    sembrarProQueDejoDePagar("unpaid");
    await comprarTeam();
    const cancelada = suscripcion("sub_pro", "canceled", { canceled_at: T_TARDE });
    enVivo.sub_pro = cancelada;
    lecturasDeOtrasVivas = 0;
    fallaLaLectura = 1;
    const r = await enviar("customer.subscription.deleted", cancelada, T_TARDE, "evt_baja_pro");
    expect(r.status).toBe(503);
    expect(alertaDeLaLectura()).toBe(true);
    expect(filaDe("sub_pro")!.status).toBe("unpaid"); // nada escrito
    expect(plan()).toBe("pro");
    expect(revocar).not.toHaveBeenCalled();
    expect(volverAMedir).not.toHaveBeenCalled();
    expect(registrado("evt_baja_pro")).toBe(false);

    expect(revocarUna).not.toHaveBeenCalled();

    fallaLaLectura = null; // Stripe reintenta el MISMO evento
    expect((await enviar("customer.subscription.deleted", cancelada, T_TARDE, "evt_baja_pro")).status).toBe(200);
    expect(filaDe("sub_pro")!.status).toBe("canceled");
    expect(plan()).toBe("pro");
    expect(revocar).not.toHaveBeenCalled();
    expect(licencia("lic-pro")!.revoked).toBe(true);
    expect(licenciasDeTeam().every((l) => l.revoked === false)).toBe(true);
    expect(auditado("sub_deleted_otra_viva")).toHaveLength(1);
    expect(registrado("evt_baja_pro")).toBe(true);
  });

  it("⛔ deleted de la ÚNICA suscripción, falla la lectura: 503, y el reintento corta como siempre (free, revoca, Medir)", async () => {
    // Leída solo DESPUÉS de escribir, la fila quedaba `canceled` a ese instante,
    // el reintento llegaba `stale` y nadie revocaba nunca. Por eso la primera
    // lectura va antes de escribir.
    sembrarProQueDejoDePagar("active");
    db.organizations![0]!.plan = "pro";
    const cancelada = suscripcion("sub_pro", "canceled", { canceled_at: T_TARDE });
    enVivo.sub_pro = cancelada;
    fallaLaLectura = 1;
    expect((await enviar("customer.subscription.deleted", cancelada, T_TARDE, "evt_baja_unica")).status).toBe(503);
    expect(plan()).toBe("pro");
    expect(revocar).not.toHaveBeenCalled();

    fallaLaLectura = null;
    expect((await enviar("customer.subscription.deleted", cancelada, T_TARDE, "evt_baja_unica")).status).toBe(200);
    expect(plan()).toBe("free");
    expect(revocar).toHaveBeenCalledTimes(1);
    expect(vivasDePago()).toHaveLength(0);
    expect(volverAMedir).toHaveBeenCalledTimes(1);
    expect(auditado("sub_deleted_stale_ignored")).toHaveLength(0);
  });

  it("deleted con Team viva, falla la SEGUNDA lectura (tras escribir): 503 y no corta; el reintento (stale) vuelve a evaluar y corta solo lo del Pro", async () => {
    sembrarProQueDejoDePagar("unpaid");
    await comprarTeam();
    const cancelada = suscripcion("sub_pro", "canceled", { canceled_at: T_TARDE });
    enVivo.sub_pro = cancelada;
    lecturasDeOtrasVivas = 0;
    fallaLaLectura = 2;
    expect((await enviar("customer.subscription.deleted", cancelada, T_TARDE, "evt_baja_pro_2")).status).toBe(503);
    expect(alertaDeLaLectura()).toBe(true);
    expect(filaDe("sub_pro")!.status).toBe("canceled"); // ya escrita: el reintento llegará stale
    expect(plan()).toBe("pro");
    expect(revocar).not.toHaveBeenCalled();
    expect(revocarUna).not.toHaveBeenCalled();

    fallaLaLectura = null;
    expect((await enviar("customer.subscription.deleted", cancelada, T_TARDE, "evt_baja_pro_2")).status).toBe(200);
    // Antes se descartaba como stale y el corte no se hacía nunca.
    expect(auditado("sub_deleted_stale_ignored")).toHaveLength(0);
    expect(auditado("sub_deleted_reevaluado")).toHaveLength(1);
    expect(plan()).toBe("pro");
    expect(revocar).not.toHaveBeenCalled();
    expect(licencia("lic-pro")!.revoked).toBe(true);
    expect(licenciasDeTeam().every((l) => l.revoked === false)).toBe(true);
  });

  it("updated sin plan de la única suscripción, falla la lectura: 503 sin bajar; el reintento baja a free", async () => {
    sembrarProQueDejoDePagar("past_due");
    db.organizations![0]!.plan = "pro";
    const foto = suscripcion("sub_pro", "unpaid");
    enVivo.sub_pro = foto;
    fallaLaLectura = 1;
    expect((await enviar("customer.subscription.updated", foto, T_TARDE, "evt_unpaid")).status).toBe(503);
    expect(plan()).toBe("pro");
    expect(filaDe("sub_pro")!.status).toBe("past_due"); // nada escrito

    fallaLaLectura = null;
    expect((await enviar("customer.subscription.updated", foto, T_TARDE, "evt_unpaid")).status).toBe(200);
    expect(plan()).toBe("free");
  });
});

describe("se cancela la que tiene MÁS asientos: se corta lo suyo, no lo de la que sigue pagando", () => {
  // El hallazgo de la revisión: el Pro (3 asientos) vuelve a `active` porque el
  // cliente paga la factura impagada, Team (10) está `active` y llega el
  // `deleted` de Team. Sin cortar lo de Team, su licencia (la más nueva) seguía
  // siendo la que entrega /api/license/current: 10 asientos pagando 3.
  it("⛔ deleted de Team con el Pro otra vez activo: se revoca SOLO la de Team; la del Pro queda como la de pago vigente", async () => {
    sembrarProQueDejoDePagar("active");
    await comprarTeam();
    expect(plan()).toBe("pro");
    const deTeam = licenciasDeTeam().map((l) => l.id);
    expect(deTeam).toHaveLength(1);

    enVivo.sub_team = suscripcion("sub_team", "canceled", { canceled_at: T_TARDE });
    expect((await enviar("customer.subscription.deleted", enVivo.sub_team, T_TARDE)).status).toBe(200);

    expect(plan()).toBe("pro");
    expect(revocar).not.toHaveBeenCalled();
    expect(volverAMedir).not.toHaveBeenCalled();
    expect(revocarUna.mock.calls.map((c) => c[1])).toEqual(deTeam);
    expect(licenciasDeTeam().every((l) => l.revoked === true)).toBe(true);
    expect(licencia("lic-pro")!.revoked).toBe(false);
    // La licencia de pago viva que queda (la que se entregaría) es la del Pro.
    expect(vivasDePago().map((l) => l.id)).toEqual(["lic-pro"]);
    expect(emitir).toHaveBeenCalledTimes(1); // ninguna nueva: el Pro ya tenía la suya
    expect(auditado("sub_deleted_otra_viva")[0]!.detail).toMatchObject({
      otrasVivas: [{ stripeSubId: "sub_pro", status: "active" }],
      revokedJtis: deTeam,
      licenciaSuperviviente: false,
    });
    expect(avisosDeOtraViva()).toHaveLength(1);
  });

  it("⛔ deleted de Team con el Pro activo SIN licencia propia: se revoca la de Team y se emite la del Pro (sus 3 asientos)", async () => {
    sembrarProQueDejoDePagar("active");
    db.licenses!.length = 0; // el Pro no tiene licencia de pago viva
    await comprarTeam();
    expect(emitir).toHaveBeenCalledTimes(1);

    enVivo.sub_team = suscripcion("sub_team", "canceled", { canceled_at: T_TARDE });
    expect((await enviar("customer.subscription.deleted", enVivo.sub_team, T_TARDE)).status).toBe(200);

    expect(plan()).toBe("pro");
    expect(revocar).not.toHaveBeenCalled();
    expect(licenciasDeTeam().every((l) => l.revoked === true)).toBe(true);
    expect(emitir).toHaveBeenCalledTimes(2);
    const pedido = emitir.mock.calls[1]![1] as unknown as { seats: number; subscriptionId: string | null; periodEndUnix: number };
    expect(pedido).toMatchObject({ seats: 3, subscriptionId: "fila-pro", periodEndUnix: T0 + 30 * 86400 });
    expect(vivasDePago()).toHaveLength(1);
    expect(vivasDePago()[0]!.subscription_id).toBe("fila-pro");
    expect(auditado("primera_licencia")[0]!.detail).toMatchObject({ motivo: "superviviente_de_cancelacion", seats: 3 });
    expect(auditado("sub_deleted_otra_viva")[0]!.detail).toMatchObject({ licenciaSuperviviente: true });
  });

  it("el mismo `deleted` dos veces (gemelo del mismo instante): la segunda vuelve a evaluar y no revoca ni emite nada más", async () => {
    sembrarProQueDejoDePagar("active");
    db.licenses!.length = 0;
    await comprarTeam();
    const cancelada = suscripcion("sub_team", "canceled", { canceled_at: T_TARDE });
    enVivo.sub_team = cancelada;
    expect((await enviar("customer.subscription.deleted", cancelada, T_TARDE, "evt_gemelo_1")).status).toBe(200);
    expect((await enviar("customer.subscription.deleted", cancelada, T_TARDE, "evt_gemelo_2")).status).toBe(200);
    expect(auditado("sub_deleted_reevaluado")).toHaveLength(1);
    expect(revocarUna).toHaveBeenCalledTimes(1);
    expect(emitir).toHaveBeenCalledTimes(2); // la del checkout y la del Pro, una sola vez
    expect(vivasDePago().map((l) => l.subscription_id)).toEqual(["fila-pro"]);
    expect(plan()).toBe("pro");
  });
});

describe("dos `updated` sin plan A LA VEZ con las dos vivas", () => {
  it("⛔ Pro y Team pasan a `unpaid` en paralelo: la org baja a free (la segunda lectura no se puede saltar)", async () => {
    // Cada manejador ve ANTES a la otra todavía viva. Sin volver a mirar tras su
    // propia escritura, ninguno bajaría y la org seguiría en pro sin que nadie pague.
    //
    // El entrelazado se FIJA con pausas: con un `Promise.all` suelto, el doble
    // puede despachar un aviso entero antes que el otro, y entonces el segundo ya
    // ve al primero `unpaid` en su primera lectura: la prueba salía verde aunque
    // se quitara la segunda lectura (la mutación M5).
    sembrarProQueDejoDePagar("active");
    await comprarTeam();
    expect(plan()).toBe("pro");
    const proImpagada = suscripcion("sub_pro", "unpaid");
    const teamImpagada = suscripcion("sub_team", "unpaid");
    enVivo.sub_pro = proImpagada;
    enVivo.sub_team = teamImpagada;
    const escrituraPro = pausar("sub:sub_pro");
    const escrituraTeam = pausar("sub:sub_team");
    const a = enviar("customer.subscription.updated", proImpagada, T_TARDE);
    await escrituraPro.haLlegado; // el Pro ya leyó (a Team viva) y espera para escribir
    const b = enviar("customer.subscription.updated", teamImpagada, T_TARDE);
    await escrituraTeam.haLlegado; // Team ya leyó (al Pro vivo) y espera para escribir
    // Las dos primeras lecturas vieron a las DOS vivas: cada una, a la otra.
    expect(vivasPorLectura).toEqual([2, 2]);
    escrituraPro.abrir();
    escrituraTeam.abrir();
    expect((await a).status).toBe(200);
    expect((await b).status).toBe(200);
    expect(filaDe("sub_pro")!.status).toBe("unpaid");
    expect(filaDe("sub_team")!.status).toBe("unpaid");
    expect(plan()).toBe("free");
    expect(auditado("sub_upsert_otra_viva")).toHaveLength(0);
  });

  it("⛔ el Pro en `past_due` y Team `active` pasan a `unpaid`; los dos leen antes a la otra viva y escriben uno detrás de otro: la org baja a free", async () => {
    // Team, el segundo en escribir, solo ve al Pro ya `unpaid` si vuelve a mirar
    // TRAS su escritura (la lectura 2). Con lo que vio antes (el Pro en
    // `past_due`, que no da para escribir `pro` ni para confirmar: ver
    // `planQueDicen`) dejaría la org en el `pro` que acaba de confirmar el Pro.
    sembrarProQueDejoDePagar("past_due");
    db.organizations![0]!.plan = "pro";
    await comprarTeam();
    const proImpagada = suscripcion("sub_pro", "unpaid");
    const teamImpagada = suscripcion("sub_team", "unpaid");
    enVivo.sub_pro = proImpagada;
    enVivo.sub_team = teamImpagada;
    const escrituraPro = pausar("sub:sub_pro");
    const escrituraTeam = pausar("sub:sub_team");
    const a = enviar("customer.subscription.updated", proImpagada, T_TARDE);
    await escrituraPro.haLlegado;
    const b = enviar("customer.subscription.updated", teamImpagada, T_TARDE);
    await escrituraTeam.haLlegado;
    expect(vivasPorLectura).toEqual([2, 2]);
    escrituraPro.abrir();
    expect((await a).status).toBe(200);
    expect(plan()).toBe("pro"); // el Pro, ya `unpaid`, ve a Team todavía `active`
    escrituraTeam.abrir();
    expect((await b).status).toBe(200);
    expect(filaDe("sub_pro")!.status).toBe("unpaid");
    expect(filaDe("sub_team")!.status).toBe("unpaid");
    expect(plan()).toBe("free");
  });
});

describe("una fila viva puesta A MANO (sin stripe_subscription_id) cuenta como otra viva", () => {
  const sembrarFilaManual = () => {
    db.subscriptions!.push({ id: "fila-manual", org_id: ORG, stripe_subscription_id: null, status: "active", seats: 5, last_event_at: null });
    db.licenses!.push({ id: "lic-manual", org_id: ORG, seats: 5, plan: "pro", revoked: false, subscription_id: "fila-manual" });
  };

  it("deleted de la única suscripción de Stripe: no baja ni revoca la org; solo se corta la licencia de la cancelada", async () => {
    sembrarProQueDejoDePagar("active");
    db.organizations![0]!.plan = "pro";
    sembrarFilaManual();
    expect((await cancelarPro(T_TARDE)).status).toBe(200);
    expect(plan()).toBe("pro");
    expect(revocar).not.toHaveBeenCalled();
    expect(volverAMedir).not.toHaveBeenCalled();
    expect(licencia("lic-pro")!.revoked).toBe(true);
    expect(licencia("lic-manual")!.revoked).toBe(false);
    expect(auditado("sub_deleted_otra_viva")[0]!.detail).toMatchObject({ otrasVivas: [{ stripeSubId: null, status: "active" }] });
  });

  it("updated `unpaid` de la única suscripción de Stripe: la org no baja", async () => {
    sembrarProQueDejoDePagar("past_due");
    db.organizations![0]!.plan = "pro";
    sembrarFilaManual();
    expect((await actualizarPro("unpaid", T_TARDE)).status).toBe(200);
    expect(plan()).toBe("pro");
    expect(auditado("sub_upsert_otra_viva")).toHaveLength(1);
  });
});

describe("un `deleted` que ya escribió su fila y falló después: el reintento (stale) vuelve a evaluar el corte", () => {
  it("⛔ las dos canceladas a la vez y falla la SEGUNDA lectura de una: el reintento corta (free, nada de pago vivo, Medir)", async () => {
    // El entrelazado de la revisión, fijado con una compuerta: el Pro lee a Team
    // viva; Team lee al Pro vivo ANTES y DESPUÉS de escribir (la escritura del Pro
    // espera), así que Team solo corta lo suyo y confirma (al Pro, todavía vivo).
    // Después el Pro escribe y su segunda lectura falla: 503. Antes, su reintento
    // llegaba stale y nadie cortaba nunca: plan pro y la licencia del Pro viva
    // hasta caducar.
    sembrarProQueDejoDePagar("active");
    await comprarTeam();
    const proCancelada = suscripcion("sub_pro", "canceled", { canceled_at: T_TARDE });
    const teamCancelada = suscripcion("sub_team", "canceled", { canceled_at: T_TARDE });
    enVivo.sub_pro = proCancelada;
    enVivo.sub_team = teamCancelada;
    let abrir!: () => void;
    compuertas.sub_pro = new Promise<void>((r) => (abrir = r));
    lecturasDeOtrasVivas = 0;
    fallaLaLectura = 5; // Pro-1, Team-1, Team-2, Team-confirmación y, la última, Pro-2

    const delPro = enviar("customer.subscription.deleted", proCancelada, T_TARDE, "evt_par_pro");
    const rTeam = await enviar("customer.subscription.deleted", teamCancelada, T_TARDE, "evt_par_team");
    abrir();
    const rPro = await delPro;

    expect(rTeam.status).toBe(200);
    expect(rPro.status).toBe(503);
    expect(auditado("sub_deleted_otra_viva")).toHaveLength(1); // el de Team, que vio al Pro vivo
    expect(filaDe("sub_pro")!.status).toBe("canceled");
    expect(filaDe("sub_team")!.status).toBe("canceled");
    expect(plan()).toBe("pro");
    expect(licencia("lic-pro")!.revoked).toBe(false);

    fallaLaLectura = null; // Stripe reintenta el evento del Pro
    expect((await enviar("customer.subscription.deleted", proCancelada, T_TARDE, "evt_par_pro")).status).toBe(200);
    expect(auditado("sub_deleted_reevaluado")).toHaveLength(1);
    expect(plan()).toBe("free");
    expect(vivasDePago()).toHaveLength(0);
    expect(volverAMedir).toHaveBeenCalledTimes(1);
  });

  it("⛔ deleted de la ÚNICA suscripción que falla al revocar: el reintento corta como siempre", async () => {
    sembrarProQueDejoDePagar("active");
    db.organizations![0]!.plan = "pro";
    const cancelada = suscripcion("sub_pro", "canceled", { canceled_at: T_TARDE });
    enVivo.sub_pro = cancelada;
    revocar.mockRejectedValueOnce(new Error("revocations: connection reset"));
    expect((await enviar("customer.subscription.deleted", cancelada, T_TARDE, "evt_unica_falla")).status).toBe(503);
    expect(filaDe("sub_pro")!.status).toBe("canceled");
    expect(licencia("lic-pro")!.revoked).toBe(false);

    expect((await enviar("customer.subscription.deleted", cancelada, T_TARDE, "evt_unica_falla")).status).toBe(200);
    expect(auditado("sub_deleted_stale_ignored")).toHaveLength(0);
    expect(auditado("sub_deleted_reevaluado")).toHaveLength(1);
    expect(plan()).toBe("free");
    expect(revocar).toHaveBeenCalledTimes(2);
    expect(vivasDePago()).toHaveLength(0);
    expect(volverAMedir).toHaveBeenCalledTimes(1);
  });

  it("la guardia de orden no se afloja: si la fila está `canceled` por un evento MÁS NUEVO, el deleted sigue siendo stale y no toca nada", async () => {
    sembrarProQueDejoDePagar("active");
    db.organizations![0]!.plan = "pro";
    Object.assign(filaDe("sub_pro")!, { status: "canceled", last_event_at: iso(T_TARDE + 10) });
    const cancelada = suscripcion("sub_pro", "canceled", { canceled_at: T_TARDE });
    enVivo.sub_pro = cancelada;
    expect((await enviar("customer.subscription.deleted", cancelada, T_TARDE)).status).toBe(200);
    expect(auditado("sub_deleted_stale_ignored")).toHaveLength(1);
    expect(auditado("sub_deleted_reevaluado")).toHaveLength(0);
    expect(revocar).not.toHaveBeenCalled();
    expect(revocarUna).not.toHaveBeenCalled();
    expect(plan()).toBe("pro");
  });
});

// --- LA CARRERA DE LA REVISIÓN DE #666 ------------------------------------------
//
// El Pro está `active` con su licencia y Team ya existe en `incomplete` (su pago
// está en curso). Llegan a la vez el `deleted` del Pro y el `updated` de Team que
// pasa a `active`. El caso reproducido: la lectura de «¿otra viva?» del Pro (ya
// tras escribir su fila) no ve ninguna; el `updated` de Team escribe `pro` y emite
// su licencia; DESPUÉS el Pro escribe `free` y su revocación por org se lleva la
// licencia nueva de Team, que sigue cobrando. Sea cual sea el orden de llegada y
// el punto en que un aviso adelanta al otro, el final tiene que ser el mismo.

function sembrarCarrera(statusPro = "active") {
  sembrarProQueDejoDePagar(statusPro);
  db.organizations![0]!.plan = "pro";
  db.subscriptions!.push({
    id: "fila-team",
    org_id: ORG,
    stripe_subscription_id: "sub_team",
    status: "incomplete",
    seats: 10,
    price_id: "price_team",
    current_period_end: iso(T0 + 30 * 86400),
    last_event_at: iso(T_TEAM),
    past_due_since: null,
  });
  enVivo.sub_team = suscripcion("sub_team", "active");
}
const activarTeam = () => enviar("customer.subscription.updated", enVivo.sub_team, T_TARDE);

/**
 * `primero` arranca y se para en `clave`; entonces `segundo` entra ENTERO; luego
 * `primero` sigue. Falla si `primero` termina sin pasar por la pausa (la prueba no
 * probaría el entrelazado que dice).
 */
async function mientrasEspera(clave: string, primero: () => Promise<Response>, segundo: () => Promise<Response>) {
  const pausa = pausar(clave);
  const r1 = primero();
  await Promise.race([
    pausa.haLlegado,
    r1.then(() => {
      throw new Error(`el primer aviso no pasó por «${clave}»`);
    }),
  ]);
  const r2 = await segundo();
  pausa.abrir();
  return [await r1, r2] as const;
}

/** La licencia que entregaría /api/license/current: la viva más nueva, de cualquier plan. */
const laVigente = () => db.licenses!.filter((l) => l.org_id === ORG && l.revoked === false).at(-1);

/** Lo que tiene que quedar SIEMPRE tras la carrera del `deleted`, llegue lo que llegue antes. */
function laOrgSiguePagandoTeam() {
  expect(plan()).toBe("pro");
  expect(filaDe("sub_pro")!.status).toBe("canceled");
  expect(filaDe("sub_team")!.status).toBe("active");
  expect(licencia("lic-pro")!.revoked).toBe(true);
  // Team tiene licencia y NINGUNA suya se ha revocado.
  expect(licenciasDeTeam().length).toBeGreaterThan(0);
  expect(licenciasDeTeam().filter((l) => l.revoked !== false)).toEqual([]);
  // Lo de pago que queda vivo es todo de Team.
  expect(vivasDePago().every((l) => l.subscription_id === "fila-team")).toBe(true);
  // Y lo que se entrega es de pago y de Team, no la Medir del corte.
  expect(laVigente()).toMatchObject({ plan: "pro", subscription_id: "fila-team" });
}

describe("⛔ carrera: el `deleted` del Pro y el `updated` de Team (incomplete → active) a la vez", () => {
  it("el caso de la revisión: el Pro ya leyó (ninguna viva) y se para antes de escribir `free`; Team se activa entera", async () => {
    sembrarCarrera();
    const [rPro, rTeam] = await mientrasEspera("plan:free", () => cancelarPro(T_TARDE), activarTeam);
    expect(rPro.status).toBe(200);
    expect(rTeam.status).toBe(200);
    laOrgSiguePagandoTeam();
    // El corte solo se llevó la del Pro: la de Team se emitió después de elegir las candidatas.
    expect((revocar.mock.calls[0] as unknown[])[3]).toEqual({ conservarMedir: true, soloEstas: ["lic-pro"], tambienLasDe: "fila-pro" });
    await expect(revocar.mock.results[0]!.value).resolves.toEqual(["lic-pro"]);
    expect(auditado("sub_deleted")).toHaveLength(0);
    expect(auditado("sub_deleted_carrera")).toHaveLength(1);
    expect(auditado("sub_deleted_carrera")[0]!.detail).toMatchObject({
      otrasVivas: [{ stripeSubId: "sub_team", status: "active" }],
      otrasVivasAlConfirmar: [{ stripeSubId: "sub_team", status: "active" }],
    });
    expect(alertas.some((a) => a.nivel === "aviso" && /Cancelación cruzada/.test(a.asunto))).toBe(true);
    // La licencia de Team (10 asientos, la caducidad de su fila) no se vuelve a
    // emitir por encima de la Medir del corte: el candado de 0018 devolvería la
    // misma, más vieja que la Medir. Lo que se hace es retirar la Medir.
    expect(emitir).toHaveBeenCalledTimes(1); // solo la re-emisión del `updated` de Team
    const medirDelCorte = db.licenses!.find((l) => l.plan === "measure")!;
    expect(medirDelCorte.revoked).toBe(true);
    expect(revocarUna.mock.calls.map((c) => c[1])).toEqual([medirDelCorte.id]);
    // La Medir retirada se anota en el ledger con su org.
    expect(revocarUna.mock.calls.map((c) => [c[2], c[3]])).toEqual([["superseded by paid license", ORG]]);
    expect(auditado("medir_retirada_por_pago")).toHaveLength(1);
    expect(auditado("sub_deleted_carrera")[0]!.detail).toMatchObject({
      medirRetirada: medirDelCorte.id,
      licenciaSuperviviente: false,
    });
  });

  it("el `deleted` entra entero ANTES que el `updated`", async () => {
    sembrarCarrera();
    expect((await cancelarPro(T_TARDE)).status).toBe(200);
    expect(plan()).toBe("free");
    expect((await activarTeam()).status).toBe(200);
    laOrgSiguePagandoTeam();
  });

  it("el `updated` entra entero ANTES que el `deleted`", async () => {
    sembrarCarrera();
    expect((await activarTeam()).status).toBe(200);
    expect((await cancelarPro(T_TARDE)).status).toBe(200);
    laOrgSiguePagandoTeam();
    expect(revocar).not.toHaveBeenCalled();
    expect(volverAMedir).not.toHaveBeenCalled();
  });

  // Cada punto del `deleted` en que el `updated` de Team puede colarse entero.
  // «select:licenses» es la elección de las candidatas del corte: el `updated` que
  // entra ahí (después de que el `deleted` escriba su fila y antes de la lectura 2)
  // fija que las candidatas se eligen ANTES de la lectura 2. Elegidas después, la
  // licencia que Team emite entre la lectura 2 y la elección se revocaría.
  for (const clave of ["sub:sub_pro", "select:licenses", "lectura:2", "plan:free", "revocarTodas", "medir", "lectura:3"]) {
    it(`el \`deleted\` se para en «${clave}» y el \`updated\` de Team entra entero`, async () => {
      sembrarCarrera();
      const [rPro, rTeam] = await mientrasEspera(clave, () => cancelarPro(T_TARDE), activarTeam);
      expect(rPro.status).toBe(200);
      expect(rTeam.status).toBe(200);
      laOrgSiguePagandoTeam();
    });
  }

  // Y cada punto del `updated` de Team en que el `deleted` puede colarse entero.
  for (const clave of ["sub:sub_team", "plan:pro", "emitir"]) {
    it(`el \`updated\` de Team se para en «${clave}» y el \`deleted\` del Pro entra entero`, async () => {
      sembrarCarrera();
      const [rTeam, rPro] = await mientrasEspera(clave, activarTeam, () => cancelarPro(T_TARDE));
      expect(rPro.status).toBe(200);
      expect(rTeam.status).toBe(200);
      laOrgSiguePagandoTeam();
    });
  }

  it("⛔ con el CHECKOUT de Team (no el `updated`): se para antes de escribir su fila y el `deleted` entra entero", async () => {
    // `ensureOrg` escribe `pro` ANTES de la fila; el corte del Pro, que aún no la
    // ve, escribe `free` después. Por eso el checkout vuelve a escribir el plan
    // tras su fila.
    sembrarCarrera();
    const [rTeam, rPro] = await mientrasEspera("sub:sub_team", () => comprarTeam(T_TARDE), () => cancelarPro(T_TARDE));
    expect(rTeam.status).toBe(200);
    expect(rPro.status).toBe(200);
    laOrgSiguePagandoTeam();
  });
});

describe("⛔ carrera: el `updated` del Pro a `unpaid` y el de Team (incomplete → active) a la vez", () => {
  /** Aquí no se revoca nada (el impago tiene gracia): solo cuenta el plan. */
  function sigueEnPro() {
    expect(plan()).toBe("pro");
    expect(filaDe("sub_pro")!.status).toBe("unpaid");
    expect(filaDe("sub_team")!.status).toBe("active");
    expect(revocar).not.toHaveBeenCalled();
    expect(revocarUna).not.toHaveBeenCalled();
    expect(licenciasDeTeam().some((l) => l.revoked === false)).toBe(true);
    expect(laVigente()).toMatchObject({ plan: "pro", subscription_id: "fila-team" });
  }
  const impagoPro = () => actualizarPro("unpaid", T_TARDE);

  it("el del Pro entra entero ANTES", async () => {
    sembrarCarrera();
    expect((await impagoPro()).status).toBe(200);
    expect(plan()).toBe("free");
    expect((await activarTeam()).status).toBe(200);
    sigueEnPro();
  });

  it("el de Team entra entero ANTES", async () => {
    sembrarCarrera();
    expect((await activarTeam()).status).toBe(200);
    expect((await impagoPro()).status).toBe(200);
    sigueEnPro();
  });

  for (const clave of ["sub:sub_pro", "lectura:2", "plan:free", "lectura:3"]) {
    it(`el del Pro se para en «${clave}» y el de Team entra entero`, async () => {
      sembrarCarrera();
      const [rPro, rTeam] = await mientrasEspera(clave, impagoPro, activarTeam);
      expect(rPro.status).toBe(200);
      expect(rTeam.status).toBe(200);
      sigueEnPro();
    });
  }

  for (const clave of ["sub:sub_team", "plan:pro"]) {
    it(`el de Team se para en «${clave}» y el del Pro entra entero`, async () => {
      sembrarCarrera();
      const [rTeam, rPro] = await mientrasEspera(clave, activarTeam, impagoPro);
      expect(rPro.status).toBe(200);
      expect(rTeam.status).toBe(200);
      sigueEnPro();
    });
  }
});

describe("⛔ las dos canceladas a la vez y la licencia de la superviviente", () => {
  it("el Pro ve a Team viva y se para antes de sostenerla; Team se cancela entera: al seguir, el Pro no deja ni `pro` ni licencia de pago viva", async () => {
    // El corte de Team eligió sus candidatas antes de que el Pro emitiera la
    // licencia de la «superviviente»: sin la confirmación, esa licencia (de una
    // suscripción cancelada) quedaba viva y era la que se entregaba.
    sembrarProQueDejoDePagar("active");
    await comprarTeam();
    const proCancelada = suscripcion("sub_pro", "canceled", { canceled_at: T_TARDE });
    const teamCancelada = suscripcion("sub_team", "canceled", { canceled_at: T_TARDE });
    enVivo.sub_pro = proCancelada;
    enVivo.sub_team = teamCancelada;
    const [rPro, rTeam] = await mientrasEspera(
      "plan:pro",
      () => enviar("customer.subscription.deleted", proCancelada, T_TARDE),
      () => enviar("customer.subscription.deleted", teamCancelada, T_TARDE),
    );
    expect(rPro.status).toBe(200);
    expect(rTeam.status).toBe(200);
    expect(plan()).toBe("free");
    expect(vivasDePago()).toHaveLength(0);
    expect(laVigente()?.plan).toBe("measure");
    expect(auditado("sub_deleted_otra_viva")[0]!.detail).toMatchObject({ licenciaSuperviviente: true });
    expect(auditado("sub_deleted_otra_viva")[0]!.detail).toHaveProperty("licenciaRetirada");
    // La licencia de la superviviente, retirada al confirmar, va al ledger con su org.
    const retirada = (auditado("sub_deleted_otra_viva")[0]!.detail as { licenciaRetirada: string }).licenciaRetirada;
    const suRevocacion = revocarUna.mock.calls.filter((c) => c[1] === retirada);
    expect(suRevocacion.map((c) => [c[2], c[3]])).toEqual([["subscription canceled", ORG]]);
  });
});

describe("el doble de la base compara como SQL (para que una fila puesta a mano no se pierda sin que nadie lo vea)", () => {
  it("`NULL <> x` no es verdadero: una fila con `stripe_subscription_id` nulo NO pasa un `.neq`", async () => {
    // Con `!==` de JS sí pasaba, y filtrar «las otras» con un `.neq` en la
    // consulta (la mutación M7, que deja fuera las filas puestas a mano) salía verde.
    db.subscriptions!.push(
      { id: "a-mano", stripe_subscription_id: null },
      { id: "otra", stripe_subscription_id: "sub_team" },
      { id: "propia", stripe_subscription_id: "sub_pro" },
    );
    const consulta = tabla("subscriptions") as unknown as {
      select: (c: string) => { neq: (c: string, v: unknown) => PromiseLike<{ data: Fila[] }> };
    };
    const { data } = await consulta.select("id").neq("stripe_subscription_id", "sub_pro");
    expect(data.map((f) => f.id)).toEqual(["otra"]);
  });

  it("⛔ `deleted` del Pro con Team en `incomplete` y una fila viva puesta A MANO: la org no baja ni pierde la licencia de esa fila", async () => {
    sembrarCarrera();
    db.subscriptions!.push({ id: "fila-manual", org_id: ORG, stripe_subscription_id: null, status: "active", seats: 5, last_event_at: null });
    db.licenses!.push({ id: "lic-manual", org_id: ORG, seats: 5, plan: "pro", revoked: false, subscription_id: "fila-manual" });
    expect((await cancelarPro(T_TARDE)).status).toBe(200);
    expect(plan()).toBe("pro");
    expect(revocar).not.toHaveBeenCalled();
    expect(licencia("lic-manual")!.revoked).toBe(false);
    expect(licencia("lic-pro")!.revoked).toBe(true);
  });
});

describe("una `past_due` que el barrido de impago ya bajó a free no vuelve a pro por el evento de OTRA suscripción", () => {
  // `/api/cron/dunning` baja a `free` (y devuelve a Medir) la org cuya `past_due`
  // agotó la gracia, SIN tocar la fila: sigue `past_due`, que cuenta como viva.
  // El evento de otra suscripción de la org no puede deshacer esa degradación
  // escribiendo `pro`, ni emitirle una licencia de pago nueva (con una válida, el
  // barrido ya no la volvería a bajar).
  function sembrarProDegradadoPorImpago() {
    db.organizations!.push({ id: ORG, plan: "free", owner_user_id: USUARIO });
    db.subscriptions!.push(
      {
        id: "fila-pro",
        org_id: ORG,
        stripe_subscription_id: "sub_pro",
        status: "past_due",
        seats: 3,
        price_id: "price_pro",
        current_period_end: iso(T0 + 30 * 86400),
        last_event_at: iso(T0),
        past_due_since: iso(T0),
      },
      {
        id: "fila-team",
        org_id: ORG,
        stripe_subscription_id: "sub_team",
        status: "unpaid",
        seats: 10,
        price_id: "price_team",
        current_period_end: iso(T0 + 30 * 86400),
        last_event_at: iso(T_TEAM),
        past_due_since: null,
      },
    );
    db.licenses!.push(
      { id: "lic-pro", org_id: ORG, seats: 3, plan: "pro", revoked: false, subscription_id: "fila-pro" },
      { id: "lic-team", org_id: ORG, seats: 10, plan: "pro", revoked: false, subscription_id: "fila-team" },
      { id: "lic-medir", org_id: ORG, plan: "measure", revoked: false },
    );
  }

  it("`deleted` de Team: la org sigue en free, sin licencia de pago nueva; solo se corta lo de Team", async () => {
    sembrarProDegradadoPorImpago();
    enVivo.sub_team = suscripcion("sub_team", "canceled", { canceled_at: T_TARDE });
    expect((await enviar("customer.subscription.deleted", enVivo.sub_team, T_TARDE)).status).toBe(200);
    expect(plan()).toBe("free");
    expect(emitir).not.toHaveBeenCalled();
    expect(licencia("lic-team")!.revoked).toBe(true);
    expect(licencia("lic-pro")!.revoked).toBe(false); // caduca sola: el impago no revoca
    expect(laVigente()?.id).toBe("lic-medir");
    expect(auditado("sub_deleted_otra_viva")).toHaveLength(1);
  });

  it("`updated` de Team a `unpaid`: la org sigue en free", async () => {
    sembrarProDegradadoPorImpago();
    filaDe("sub_team")!.status = "past_due";
    expect((await enviar("customer.subscription.updated", (enVivo.sub_team = suscripcion("sub_team", "unpaid")), T_TARDE)).status).toBe(200);
    expect(plan()).toBe("free");
    expect(emitir).not.toHaveBeenCalled();
  });
});

describe("⛔ el `deleted` y una re-emisión de la MISMA suscripción que cae justo después de elegir las candidatas", () => {
  it("el corte también revoca la licencia que la cancelada emite tras la elección: no queda viva ninguna de pago", async () => {
    // Un `updated` del propio Pro (sube a 5 asientos) escribe su fila ANTES que el
    // `deleted` y re-emite DESPUÉS de que el `deleted` elija sus candidatas. Solo
    // con las candidatas, esa licencia de una suscripción cancelada quedaba viva
    // y era la que se entregaba (la lectura 3 no la ve: excluye la propia).
    sembrarProQueDejoDePagar("active");
    db.organizations![0]!.plan = "pro";
    const proConCinco = {
      ...suscripcion("sub_pro", "active"),
      items: {
        data: [
          {
            id: "si_sub_pro",
            quantity: 5,
            price: { id: "price_pro" },
            current_period_start: T0,
            current_period_end: T0 + 30 * 86400,
          },
        ],
      },
    };
    enVivo.sub_pro = proConCinco;
    const emision = pausar("emitir");
    const subida = enviar("customer.subscription.updated", proConCinco, T_TARDE - 10);
    await emision.haLlegado; // el `updated` ya escribió la fila (5 asientos) y va a emitir

    const cancelada = suscripcion("sub_pro", "canceled", { canceled_at: T_TARDE });
    enVivo.sub_pro = cancelada;
    const corte = pausar("revocarTodas");
    const baja = enviar("customer.subscription.deleted", cancelada, T_TARDE);
    await corte.haLlegado; // el `deleted` ya eligió las candidatas y va a revocar

    emision.abrir();
    expect((await subida).status).toBe(200);
    const deLaSubida = db.licenses!.find((l) => l.seats === 5)!;
    expect(deLaSubida).toMatchObject({ subscription_id: "fila-pro", revoked: false });

    corte.abrir();
    expect((await baja).status).toBe(200);
    expect((revocar.mock.calls[0] as unknown[])[3]).toEqual({
      conservarMedir: true,
      soloEstas: ["lic-pro"],
      tambienLasDe: "fila-pro",
    });
    expect(deLaSubida.revoked).toBe(true);
    expect(licencia("lic-pro")!.revoked).toBe(true);
    expect(vivasDePago()).toEqual([]);
    expect(plan()).toBe("free");
    expect(laVigente()?.plan).toBe("measure");
  });
});

describe("una sola `past_due` de las otras: el `updated` que baja deja el plan como está", () => {
  it("org en `pro`, Team en `past_due` y el Pro pasa a `unpaid`: el plan sigue `pro` (no se escribe `free`)", async () => {
    // `past_due` cuenta como viva pero no cobra (`planQueDicen` → null): con solo
    // ella no se escribe ningún plan, como antes de #666. Escribir `free` aquí
    // bajaría a una org que sigue dentro de la gracia de impago de Team.
    sembrarProQueDejoDePagar("active");
    db.organizations![0]!.plan = "pro";
    db.subscriptions!.push({
      id: "fila-team",
      org_id: ORG,
      stripe_subscription_id: "sub_team",
      status: "past_due",
      seats: 10,
      price_id: "price_team",
      current_period_end: iso(T0 + 30 * 86400),
      last_event_at: iso(T_TEAM),
      past_due_since: iso(T_TEAM),
    });
    expect((await actualizarPro("unpaid", T_TARDE)).status).toBe(200);
    expect(filaDe("sub_pro")!.status).toBe("unpaid");
    expect(plan()).toBe("pro");
    expect(auditado("sub_upsert_otra_viva")[0]!.detail).toMatchObject({
      otrasVivas: [{ stripeSubId: "sub_team", status: "past_due" }],
    });
    expect(revocar).not.toHaveBeenCalled();
    expect(emitir).not.toHaveBeenCalled();
  });
});

describe("⛔ la Medir retirada y la superviviente que se cancela a la vez", () => {
  it("el Pro retira la Medir que tapa a la licencia de Team y, antes de confirmar, Team se cancela entera: la org vuelve a Medir", async () => {
    // El corte de Team encuentra la Medir todavía viva (no emite otra) y después el
    // Pro la revoca. Sin volver a Medir en la confirmación, la org se quedaba sin
    // ninguna licencia viva.
    sembrarProQueDejoDePagar("active");
    db.organizations![0]!.plan = "pro";
    db.subscriptions!.push({
      id: "fila-team",
      org_id: ORG,
      stripe_subscription_id: "sub_team",
      status: "active",
      seats: 10,
      price_id: "price_team",
      current_period_end: iso(T0 + 30 * 86400),
      last_event_at: iso(T_TEAM),
      past_due_since: null,
    });
    db.licenses!.push(
      { id: "lic-team", org_id: ORG, seats: 10, plan: "pro", revoked: false, subscription_id: "fila-team" },
      // Más nueva que la de Team: la que se entregaría.
      { id: "lic-medir", org_id: ORG, plan: "measure", revoked: false },
    );
    const proCancelada = suscripcion("sub_pro", "canceled", { canceled_at: T_TARDE });
    const teamCancelada = suscripcion("sub_team", "canceled", { canceled_at: T_TARDE });
    enVivo.sub_pro = proCancelada;
    enVivo.sub_team = teamCancelada;
    const [rPro, rTeam] = await mientrasEspera(
      "revocar:lic-medir",
      () => enviar("customer.subscription.deleted", proCancelada, T_TARDE),
      () => enviar("customer.subscription.deleted", teamCancelada, T_TARDE),
    );
    expect(rPro.status).toBe(200);
    expect(rTeam.status).toBe(200);
    expect(plan()).toBe("free");
    expect(vivasDePago()).toEqual([]);
    expect(licencia("lic-medir")!.revoked).toBe(true);
    expect(laVigente()).toMatchObject({ plan: "measure", revoked: false });
    expect(volverAMedir.mock.results.length).toBe(2);
    await expect(volverAMedir.mock.results[0]!.value).resolves.toMatchObject({ resultado: "ya-viva", jti: "lic-medir" });
    await expect(volverAMedir.mock.results[1]!.value).resolves.toMatchObject({ resultado: "emitida" });
    expect(auditado("sub_deleted_otra_viva")[0]!.detail).toMatchObject({ medirRetirada: "lic-medir" });
  });
});

describe("el caso raro documentado en `licenciasDePagoVivas`: Team vuelve de `unpaid` con su licencia de antes", () => {
  it("el corte del Pro revoca esa licencia (era candidata) y la confirmación le emite otra: el estado final es el bueno", async () => {
    sembrarProQueDejoDePagar("active");
    db.organizations![0]!.plan = "pro";
    db.subscriptions!.push({
      id: "fila-team",
      org_id: ORG,
      stripe_subscription_id: "sub_team",
      status: "unpaid",
      seats: 10,
      price_id: "price_team",
      current_period_end: iso(T0 + 30 * 86400),
      last_event_at: iso(T_TEAM),
      past_due_since: null,
    });
    db.licenses!.push({
      id: "lic-team",
      org_id: ORG,
      seats: 10,
      expires_at: T0 + 30 * 86400,
      plan: "pro",
      revoked: false,
      subscription_id: "fila-team",
    });
    enVivo.sub_team = suscripcion("sub_team", "active");
    const [rPro, rTeam] = await mientrasEspera("plan:free", () => cancelarPro(T_TARDE), activarTeam);
    expect(rPro.status).toBe(200);
    expect(rTeam.status).toBe(200);
    // El camino: la licencia de antes de Team cae con el corte…
    expect(licencia("lic-team")!.revoked).toBe(true);
    // …y el final es el de siempre: plan pro y una licencia de pago de Team viva, la que se entrega.
    expect(plan()).toBe("pro");
    expect(licencia("lic-pro")!.revoked).toBe(true);
    expect(vivasDePago()).toHaveLength(1);
    expect(laVigente()).toMatchObject({ plan: "pro", subscription_id: "fila-team", seats: 10 });
    expect(auditado("primera_licencia")[0]!.detail).toMatchObject({ motivo: "superviviente_tras_carrera", seats: 10 });
  });
});

describe("el doble de la base aplica los candados de 0018 y 0033 (sin ellos, las pruebas de carrera daban por buena una restauración que en producción no hace nada)", () => {
  it("0018: emitir otra igual (org, caducidad, asientos) mientras la primera vive devuelve la MISMA; revocada, emite otra", async () => {
    const pedido = { orgId: ORG, seats: 10, periodEndUnix: T0 + 30 * 86400, subscriptionId: "fila-team" };
    const a = await emitir(null, pedido);
    const b = await emitir(null, { ...pedido, subscriptionId: "otra" });
    expect(b.jti).toBe(a.jti);
    expect(db.licenses).toHaveLength(1);
    expect((await emitir(null, { ...pedido, seats: 3 })).jti).not.toBe(a.jti);
    licencia(a.jti)!.revoked = true;
    expect((await emitir(null, pedido)).jti).not.toBe(a.jti);
  });

  it("0033: con una Medir viva, volver a Medir la conserva y no emite otra", async () => {
    db.licenses!.push({ id: "lic-medir", org_id: ORG, plan: "measure", revoked: false });
    await expect(volverAMedir(null, ORG)).resolves.toEqual({ resultado: "ya-viva", jti: "lic-medir" });
    expect(db.licenses!.filter((l) => l.plan === "measure")).toHaveLength(1);
  });
});
