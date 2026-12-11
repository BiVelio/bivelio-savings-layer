import { beforeEach, describe, expect, it, vi } from "vitest";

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
 * de `fallaLaLectura` devuelve error (red caída). 1 = la de ANTES de escribir la
 * fila propia; 2 = la de DESPUÉS, que solo existe si la primera vio otra viva.
 */
let lecturasDeOtrasVivas = 0;
let fallaLaLectura: number | null = null;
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
  let cambio: Fila = {};
  const q: Record<string, unknown> & { then?: unknown } = {};
  q.select = () => q;
  q.order = () => q;
  q.limit = () => q;
  q.eq = (c: string, v: unknown) => ((igualdades[c] = v), filtros.push((f) => f[c] === v), q);
  q.neq = (c: string, v: unknown) => (filtros.push((f) => f[c] !== v), q);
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
  const ejecutar = () => {
    if (accion === "insert") return cambio.__dup ? { data: null, error: { code: "23505" } } : { data: [filas[filas.length - 1]], error: null };
    // La única lectura de `subscriptions` por estado que hace el webhook es la de «¿otra viva?».
    if (accion === "select" && nombre === "subscriptions" && filtraPorEstado) {
      lecturasDeOtrasVivas += 1;
      if (lecturasDeOtrasVivas === fallaLaLectura) return { data: null, error: { message: "connection reset" } };
    }
    const sel = filas.filter((f) => filtros.every((p) => p(f)));
    if (accion === "update") sel.forEach((f) => Object.assign(f, cambio));
    return { data: sel, error: null };
  };
  q.maybeSingle = async () => {
    const r = ejecutar();
    return { data: (r.data as unknown[] | null)?.[0] ?? null, error: r.error };
  };
  q.then = (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) => {
    const compuerta =
      accion === "update" && nombre === "subscriptions" ? compuertas[String(igualdades.stripe_subscription_id)] : undefined;
    if (compuerta) return compuerta.then(() => ok(ejecutar()), ko);
    return ok(ejecutar());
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
const emitir = vi.fn(async (_a: unknown, i: { orgId: string; seats: number; subscriptionId?: string | null }) => {
  const id = `lic-${db.licenses!.length + 1}`;
  db.licenses!.push({ id, org_id: i.orgId, seats: i.seats, plan: "pro", revoked: false, subscription_id: i.subscriptionId ?? null });
  return { jti: id, token: "t", expiresAt: T0 + 30 * 86400 };
});
const revocar = vi.fn(async (_a: unknown, orgId: string, _motivo: string, opts: { conservarMedir?: boolean } = {}) => {
  const ids: string[] = [];
  for (const l of db.licenses!) {
    if (l.org_id !== orgId || l.revoked !== false) continue;
    if (opts.conservarMedir && l.plan === "measure") continue;
    l.revoked = true;
    ids.push(l.id as string);
  }
  return ids;
});
/** `revokeLicense` (una sola, libro + fila): la que usa el `deleted` cuando la org tiene otra viva. */
const revocarUna = vi.fn(async (_a: unknown, jti: string, _motivo: string) => {
  const l = db.licenses!.find((x) => x.id === jti);
  if (l) l.revoked = true;
});
vi.mock("@/lib/license/issue", () => ({
  issueLicense: (...a: unknown[]) => emitir(...(a as [unknown, { orgId: string; seats: number }])),
  revokeLicense: (...a: unknown[]) => revocarUna(...(a as [unknown, string, string])),
  supersedeLicense: async (_a: unknown, jti: string) => {
    const l = db.licenses!.find((x) => x.id === jti);
    if (l) l.superseded_at = "ya";
  },
  currentPaidLicense: async () => {
    const l = vivasDePago().at(-1);
    return l ? { jti: l.id as string, seats: l.seats as number, expiresAt: iso(T0 + 30 * 86400) } : null;
  },
  currentPaidLicenseJti: async () => (vivasDePago().at(-1)?.id as string | undefined) ?? null,
  revokeAllLicenses: (...a: unknown[]) => revocar(...(a as [unknown, string, string, { conservarMedir?: boolean }])),
}));
const volverAMedir = vi.fn(async (_a: unknown, orgId: string) => {
  db.licenses!.push({ id: `lic-medir-${db.licenses!.length + 1}`, org_id: orgId, plan: "measure", revoked: false });
  return { resultado: "emitida", jti: "m" };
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
  lecturasDeOtrasVivas = 0;
  fallaLaLectura = null;
  alertas.length = 0;
  emitir.mockClear();
  revocar.mockClear();
  revocarUna.mockClear();
  volverAMedir.mockClear();
  construirEvento.mockReset();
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
    expect((revocar.mock.calls[0] as unknown[])[3]).toEqual({ conservarMedir: true });
    expect(db.licenses!.find((l) => l.id === "lic-pro")!.revoked).toBe(true);
    expect(volverAMedir).toHaveBeenCalledTimes(1);
    expect(auditado("sub_deleted")).toHaveLength(1);
    expect(auditado("sub_deleted_otra_viva")).toHaveLength(0);
    // El camino de siempre: revokeAllLicenses, ninguna revocación suelta ni aviso nuevo.
    expect(revocarUna).not.toHaveBeenCalled();
    expect(avisosDeOtraViva()).toHaveLength(0);
    expect(emitir).not.toHaveBeenCalled();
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
    sembrarProQueDejoDePagar("active");
    await comprarTeam();
    expect(plan()).toBe("pro");
    const proImpagada = suscripcion("sub_pro", "unpaid");
    const teamImpagada = suscripcion("sub_team", "unpaid");
    enVivo.sub_pro = proImpagada;
    enVivo.sub_team = teamImpagada;
    const [a, b] = await Promise.all([
      enviar("customer.subscription.updated", proImpagada, T_TARDE),
      enviar("customer.subscription.updated", teamImpagada, T_TARDE),
    ]);
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(filaDe("sub_pro")!.status).toBe("unpaid");
    expect(filaDe("sub_team")!.status).toBe("unpaid");
    // Las dos primeras lecturas vieron a la otra viva (si no, esto no probaría la segunda).
    expect(lecturasDeOtrasVivas).toBe(4);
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
    // espera), así que Team solo corta lo suyo. Después el Pro escribe y su
    // segunda lectura falla: 503. Antes, su reintento llegaba stale y nadie
    // cortaba nunca: plan pro y la licencia del Pro viva hasta caducar.
    sembrarProQueDejoDePagar("active");
    await comprarTeam();
    const proCancelada = suscripcion("sub_pro", "canceled", { canceled_at: T_TARDE });
    const teamCancelada = suscripcion("sub_team", "canceled", { canceled_at: T_TARDE });
    enVivo.sub_pro = proCancelada;
    enVivo.sub_team = teamCancelada;
    let abrir!: () => void;
    compuertas.sub_pro = new Promise<void>((r) => (abrir = r));
    lecturasDeOtrasVivas = 0;
    fallaLaLectura = 4; // Pro-1, Team-1, Team-2 y, la última, Pro-2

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
