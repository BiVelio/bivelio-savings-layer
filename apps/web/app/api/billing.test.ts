import { createHash } from "node:crypto";
import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Cobertura de las dos rutas del camino de PAGO. Existen porque una auditoría
 * encontró que `apps/web/app/api/**` no tenía NI UN test, y ahí vivían los dos
 * defectos que impedían lanzar:
 *
 *  B1 — el webhook emitía la licencia y DESCARTABA el token. Nadie podía
 *       recogerlo (0007 saca `licenses.token` del alcance de `authenticated`, no
 *       hay correo, y /api/license/trial da 402 y emite otra licencia distinta),
 *       así que el cliente pagaba y el SDK, fail-closed, no arrancaba nunca.
 *  B2 — nada impedía abrir una SEGUNDA suscripción, y el panel empujaba a
 *       hacerlo porque el webhook no creaba la fila de `org_members`.
 *
 * Se prueba el comportamiento observable de la ruta (código de estado y cuerpo),
 * no su implementación.
 */

// --- doble de cliente Supabase -------------------------------------------------

interface Escenario {
  usuario: { id: string; email?: string } | null;
  /** Organizaciones a las que pertenece la sesión. La entrega de licencia se
   *  decide SOLO por aquí desde que se quitó la siembra CP-0 `new Set([user.id])`,
   *  que era una puerta trasera permanente para el fundador. */
  pertenencias: { org_id: string; role?: string }[];
  licencia: Record<string, unknown> | null;
  suscripcionActiva: Record<string, unknown> | null;
  serviceAccount: Record<string, unknown> | null;
  errorLicencia?: unknown;
  errorSuscripcion?: unknown;
  /** Id de un evento que `bvsala.stripe_events` YA tiene: la guardia de idempotencia debe cortarlo. */
  eventoVisto?: string;
}

/** Id de organización DISTINTO del id del usuario: el caso que el producto
 *  habilita y que ningún fixture cubría. */
const ORG_DEL_CLIENTE = "bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb";

const esc: Escenario = { usuario: null, pertenencias: [], licencia: null, suscripcionActiva: null, serviceAccount: null };

/** El hash que la ruta calcula de una clave de servicio, para que el doble
 *  pueda comprobar de verdad el `.eq("key_hash", …)` que la autentica. */
const hashDe = (clave: string) => createHash("sha256").update(clave).digest("hex");

/** Petición de la vía de SESIÓN (sin cabecera de autorización). */
const peticionSesion = () => new Request("https://savings.bivelio.com/api/license/current");
const peticionPrueba = () => new Request("https://app.untwice.com/api/license/trial", { method: "POST" });
/** Registra cada upsert para poder afirmar que la pertenencia SÍ se escribe. */
const upserts: { tabla: string; fila: unknown }[] = [];
/** Y cada update (la exención de comisión se escribe con uno). */
const updates: { tabla: string; fila: unknown }[] = [];

/** Constructor de consultas encadenable: cada método devuelve `this` y el
 *  terminal resuelve según la tabla que se pidió. */
function tabla(nombre: string) {
  // Los filtros se REGISTRAN y se aplican en el terminal. Antes `eq`/`in` eran
  // no-ops que devolvían `this`, así que el doble entregaba la fila del escenario
  // pasara lo que pasara: se podía sustituir `[sa.org_id]` por la org de otro
  // cliente, borrar el `.eq("key_hash", …)` que autentica la clave de servicio o
  // borrar el `.eq("revoked", false)` que impide re-entregar una licencia
  // revocada, y los tests seguían verdes. Una superficie que sirve credenciales
  // no puede tener el control de acceso sin cobertura.
  const filtros: { col: string; op: "eq" | "in"; val: unknown }[] = [];
  const q: Record<string, unknown> = {};
  const self = () => q;
  for (const m of ["select", "order", "limit", "not", "neq", "like", "or"]) q[m] = self;
  q.eq = (col: string, val: unknown) => {
    filtros.push({ col, op: "eq", val });
    return q;
  };
  q.in = (col: string, val: unknown) => {
    filtros.push({ col, op: "in", val });
    return q;
  };
  const pasa = (fila: Record<string, unknown> | null): boolean =>
    fila != null &&
    filtros.every((f) =>
      f.op === "eq"
        ? fila[f.col] === f.val
        : Array.isArray(f.val) && (f.val as unknown[]).includes(fila[f.col]),
    );
  q.upsert = (fila: unknown) => {
    upserts.push({ tabla: nombre, fila });
    return { ...q, error: null };
  };
  q.insert = (fila: unknown) => {
    upserts.push({ tabla: nombre, fila });
    return { ...q, error: null };
  };
  q.update = (fila: unknown) => {
    updates.push({ tabla: nombre, fila });
    return q;
  };
  q.maybeSingle = async () => {
    if (nombre === "licenses") {
      if (esc.errorLicencia) return { data: null, error: esc.errorLicencia };
      return { data: pasa(esc.licencia) ? esc.licencia : null, error: null };
    }
    if (nombre === "subscriptions") {
      if (esc.errorSuscripcion) return { data: null, error: esc.errorSuscripcion };
      return { data: pasa(esc.suscripcionActiva) ? esc.suscripcionActiva : null, error: null };
    }
    if (nombre === "service_accounts") {
      return { data: pasa(esc.serviceAccount) ? esc.serviceAccount : null, error: null };
    }
    if (nombre === "organizations") return { data: null, error: null };
    if (nombre === "stripe_events") {
      return { data: esc.eventoVisto && pasa({ id: esc.eventoVisto }) ? { id: esc.eventoVisto } : null, error: null };
    }
    return { data: null, error: null };
  };
  // `org_members` sin `.maybeSingle()` devuelve una lista (así lo usa la ruta).
  (q as { then?: unknown }).then = (resolve: (v: unknown) => unknown) =>
    resolve({ data: nombre === "org_members" ? esc.pertenencias : [], error: null });
  return q;
}

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: esc.usuario } }) },
  }),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ from: (n: string) => tabla(n) }),
}));

vi.mock("@/lib/stripe/env", () => ({
  billingFullyConfigured: true,
  priceIdFor: () => "price_test_123",
  // Los planes sin comisión (lib/billing/planes.ts). «comision» es el Price de
  // siempre; Pro y Equipo, los suyos. Sin Prices sin comisión, el cierre y la
  // facturación no consultan planes: son los de antes.
  priceIdForPlan: (plan: string) => (plan === "pro" ? "price_test_pro" : plan === "equipo" ? "price_test_team" : "price_test_123"),
  preciosSinComision: () => ({ pro: [], equipo: [] }),
  STRIPE_SECRET_KEY: "sk_test_x",
  STRIPE_WEBHOOK_SECRET: "whsec_x",
  // El catálogo lo usa la VERJA DE PRODUCTO del webhook: los dos productos de
  // BiVelio comparten cuenta de Stripe y hay que poder distinguir de quién es
  // cada evento. Con el catálogo completo, un evento de precio desconocido se
  // descarta con 200 en vez de reventar contra la clave ajena.
  STRIPE_PRICE_ID_MONTHLY: "price_test_123",
  STRIPE_PRICE_ID_YEARLY: "price_test_anual",
}));

/** Alertas emitidas (doble de `alertar`): un manejador que revienta tiene que avisar. */
const alertas: { nivel: string; asunto: string; detalle?: Record<string, unknown> }[] = [];
vi.mock("@/lib/observabilidad/alerta", () => ({
  alertar: async (a: { nivel: string; asunto: string; detalle?: Record<string, unknown> }) => {
    alertas.push(a);
  },
}));

const crearSesion = vi.fn(async () => ({ url: "https://checkout.stripe.com/c/test" }));
const construirEvento = vi.fn();
const suscripcionStripe = {
  id: "sub_123",
  status: "active",
  cancel_at_period_end: false,
  canceled_at: null,
  customer: "cus_123",
  metadata: {},
  items: {
    data: [
      {
        id: "si_1",
        quantity: 2,
        price: { id: "price_test_123" },
        current_period_start: 1_800_000_000,
        current_period_end: 1_802_592_000,
      },
    ],
  },
};
/**
 * Lo que Stripe dice EN VIVO de la suscripción cuando el webhook la lee con
 * `retrieve`. `null` = `suscripcionStripe`. Desde A2-17 los avisos
 * `customer.subscription.created/updated` también la leen en vivo antes de
 * guardar; en el caso normal Stripe dice lo mismo que el aviso, y eso es lo que
 * fija `enviar` en «los seis manejadores» (webhook-mismo-segundo.test.ts prueba
 * el caso en que NO coinciden).
 */
let suscripcionEnVivo: Record<string, unknown> | null = null;
vi.mock("@/lib/stripe/client", () => ({
  getStripe: () => ({
    checkout: { sessions: { create: crearSesion } },
    webhooks: { constructEvent: (...a: unknown[]) => construirEvento(...a) },
    // La guardia contra el webhook muerto pregunta a Stripe por el correo y por
    // el cliente; aquí Stripe no sabe nada, que es el caso que estos tests miran.
    customers: { list: async () => ({ data: [] }) },
    subscriptions: { retrieve: async () => suscripcionEnVivo ?? suscripcionStripe, list: async () => ({ data: [] }) },
    // Los cupones que el webhook resuelve para decidir la exención (0028).
    coupons: {
      retrieve: async (id: string) => ({ id, percent_off: 100, duration: id === "cup_once" ? "once" : "forever" }),
    },
  }),
}));

// La emisión real necesita la clave Ed25519 del servidor; aquí solo interesa que
// la PERTENENCIA se escriba, así que se sustituye por un doble. Es un espía para
// poder afirmar también cuándo NO debe emitirse (checkout reentregado).
const emitirLicencia = vi.fn(async () => ({ jti: "jti-1", token: "bvl.t", expiresAt: 1_802_592_000 }));
/** Espía de la revocación total: la cancelación tiene que llamarla, el impago NO. */
const revocar = vi.fn(async () => ["jti-vieja"]);
/** Lo que ve el webhook al preguntar "¿esta org ya tiene licencia viva?" — es lo
 *  que decide si la red de seguridad de la PRIMERA licencia entra o no. */
let licenciaVigente: { jti: string; seats: number; plan?: string } | null = null;
/** La de PAGO: la gratuita «Medir» (plan `measure`) no cuenta, que es lo que
 *  hace la consulta real (`.neq("plan", "measure")`, probada en
 *  lib/license/licencia-de-pago.test.ts). */
const licenciaDePago = () => (licenciaVigente?.plan === "measure" ? null : licenciaVigente);
/** Qué licencias se marcan como sustituidas. */
const sustituidas: string[] = [];
vi.mock("@/lib/license/issue", () => ({
  issueLicense: (...a: unknown[]) => emitirLicencia(...(a as [])),
  supersedeLicense: async (_admin: unknown, jti: string) => {
    sustituidas.push(jti);
  },
  // Los nombres de antes del 2026-11-19, que NO distinguían la Medir: se dejan
  // en el doble para que, si alguien vuelve a llamarlos, las pruebas de «la
  // Medir no cuenta» fallen por lo que tienen que fallar.
  currentLicense: async () => licenciaVigente,
  currentLicenseJti: async () => licenciaVigente?.jti ?? null,
  currentPaidLicense: async () => licenciaDePago(),
  currentPaidLicenseJti: async () => licenciaDePago()?.jti ?? null,
  revokeAllLicenses: (...a: unknown[]) => revocar(...(a as [])),
}));

/** La vuelta a Medir tras la cancelación (decisión del dueño, 2026-09-29). */
const volverAMedir = vi.fn(async () => ({ resultado: "emitida", jti: "jti-medir" }));
vi.mock("@/lib/license/medir", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/license/medir")>()),
  volverAMedir: (...a: unknown[]) => volverAMedir(...(a as [])),
}));

beforeEach(() => {
  volverAMedir.mockClear();
  volverAMedir.mockImplementation(async () => ({ resultado: "emitida", jti: "jti-medir" }));
  esc.usuario = { id: "11111111-1111-4111-8111-111111111111", email: "cliente@example.com" };
  // ⚠️ LA ORGANIZACIÓN NO ES EL USUARIO. Antes los fixtures los hacían coincidir,
  // y por eso la siembra CP-0 `new Set([user.id])` de license/current pasaba
  // desapercibida: era una puerta trasera permanente para el fundador y ningún
  // test podía verla.
  // CON ROL. Sin él, la fase 7 deniega —y hace bien: `puede(undefined, …)` es
  // false. Los fixtures que no lo llevaban dieron 403 en bloque, que es
  // exactamente la garantía que se buscaba.
  esc.pertenencias = [{ org_id: ORG_DEL_CLIENTE, role: "owner" }];
  esc.licencia = null;
  esc.suscripcionActiva = null;
  esc.serviceAccount = null;
  esc.errorLicencia = undefined;
  esc.errorSuscripcion = undefined;
  upserts.length = 0;
  alertas.length = 0;
  crearSesion.mockClear();
  emitirLicencia.mockClear();
  revocar.mockClear();
  esc.eventoVisto = undefined;
  licenciaVigente = null;
  sustituidas.length = 0;
  suscripcionStripe.status = "active";
  suscripcionEnVivo = null;
  suscripcionStripe.items.data[0]!.price = { id: "price_test_123" };
});

// --- B1: la licencia pagada se puede recoger -----------------------------------

describe("GET /api/license/current — B1: la licencia pagada llega al cliente", () => {
  it("devuelve el token de la licencia vigente a su dueño", async () => {
    esc.licencia = {
      id: "lic-1",
      org_id: ORG_DEL_CLIENTE,
      plan: "pro",
      seats: 3,
      token: "bvl.header.payload.sig",
      revoked: false,
      expires_at: "2026-12-31T00:00:00.000Z",
      grace_days: 14,
    };
    const { GET } = await import("./license/current/route.js");
    const res = await GET(peticionSesion());
    expect(res.status).toBe(200);
    const body = (await res.json()) as { token?: string; seats?: number; plan?: string };
    // ESTE es el defecto B1: antes el token no era recuperable por ninguna vía.
    expect(body.token).toBe("bvl.header.payload.sig");
    expect(body.seats).toBe(3);
    expect(body.plan).toBe("pro");
  });

  it("no cachea la respuesta: es una credencial", async () => {
    esc.licencia = {
      id: "lic-1",
      org_id: ORG_DEL_CLIENTE,
      plan: "pro",
      seats: 1,
      token: "t",
      revoked: false,
      expires_at: "2026-12-31T00:00:00.000Z",
      grace_days: 14,
    };
    const { GET } = await import("./license/current/route.js");
    const res = await GET(peticionSesion());
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("404 cuando no hay licencia, sin filtrar nada", async () => {
    const { GET } = await import("./license/current/route.js");
    const res = await GET(peticionSesion());
    expect(res.status).toBe(404);
    expect(JSON.stringify(await res.json())).not.toContain("bvl.");
  });

  it("401 sin sesión — el token jamás se sirve a un anónimo", async () => {
    esc.usuario = null;
    esc.licencia = { id: "l", org_id: "o", plan: "pro", seats: 1, token: "SECRETO", revoked: false, expires_at: "x", grace_days: 14 };
    const { GET } = await import("./license/current/route.js");
    const res = await GET(peticionSesion());
    expect(res.status).toBe(401);
    expect(JSON.stringify(await res.json())).not.toContain("SECRETO");
  });

  it("⛔ NO entrega la licencia de la organización cuyo id ES el del usuario, si ya no pertenece", async () => {
    // LA PUERTA TRASERA QUE SE CERRO. La ruta sembraba el conjunto de
    // organizaciones con `new Set([user.id])` por la convencion CP-0, asi que el
    // fundador podria descargarse el token firmado COMPLETO de su antigua
    // organizacion PARA SIEMPRE — aunque se le hubiera sacado de `org_members` o
    // se hubiera transferido la propiedad, que es justo el escenario que el
    // trabajo de organizaciones existe para habilitar.
    //
    // Aqui la licencia existe y su org_id ES el id del usuario, pero el usuario ya
    // no pertenece a esa organizacion. Tiene que salir 401.
    esc.pertenencias = [];
    esc.licencia = {
      id: "l", org_id: esc.usuario!.id, plan: "pro", seats: 1,
      token: "SECRETO", revoked: false, expires_at: "2099-01-01", grace_days: 21,
    };
    const { GET } = await import("./license/current/route.js");
    const res = await GET(new Request("https://savings.bivelio.com/api/license/current"));
    expect(res.status).toBe(401);
    expect(JSON.stringify(await res.json())).not.toContain("SECRETO");
  });

  it("una licencia revocada sin token no se entrega como si fuera válida", async () => {
    esc.licencia = { id: "l", org_id: ORG_DEL_CLIENTE, plan: "pro", seats: 1, token: null, revoked: false, expires_at: "x", grace_days: 14 };
    const { GET } = await import("./license/current/route.js");
    expect((await GET(peticionSesion())).status).toBe(404);
  });
});

// --- la RENOVACIÓN también llega: vía máquina con la clave de servicio ---------

describe("GET /api/license/current — vía máquina (bvk_): la renovación se recoge sin humanos", () => {
  const conBvk = (clave: string) =>
    new Request("https://savings.bivelio.com/api/license/current", {
      headers: { authorization: `Bearer ${clave}` },
    });

  it("una clave de servicio válida recibe el token vigente de SU org", async () => {
    esc.usuario = null; // sin sesión: es una máquina, no un humano
    esc.serviceAccount = { org_id: "org-maquina", key_hash: hashDe("bvk_test_123") };
    esc.licencia = {
      id: "lic-renovada",
      org_id: "org-maquina",
      plan: "pro",
      seats: 2,
      token: "bvl.renovado",
      revoked: false,
      expires_at: "2027-01-31T00:00:00.000Z",
      grace_days: 14,
    };
    const { GET } = await import("./license/current/route.js");
    const res = await GET(conBvk("bvk_test_123"));
    expect(res.status).toBe(200);
    expect(((await res.json()) as { token?: string }).token).toBe("bvl.renovado");
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("una bvk_ desconocida: 401 y ni rastro del token", async () => {
    esc.serviceAccount = null;
    esc.licencia = { id: "l", org_id: "o", plan: "pro", seats: 1, token: "SECRETO", revoked: false, expires_at: "x", grace_days: 14 };
    const { GET } = await import("./license/current/route.js");
    const res = await GET(conBvk("bvk_falsa"));
    expect(res.status).toBe(401);
    expect(JSON.stringify(await res.json())).not.toContain("SECRETO");
  });

  it("una bvk_ EQUIVOCADA no vale aunque existan claves de servicio: 401", async () => {
    // Discrimina "la ruta filtra por key_hash" de "el fixture no tenía nada":
    // aquí SÍ hay una clave registrada, pero es la de otra máquina. Sin esta
    // prueba, borrar el `.eq("key_hash", …)` de la ruta pasaba desapercibido.
    esc.serviceAccount = { org_id: "org-maquina", key_hash: hashDe("bvk_la_buena") };
    esc.licencia = {
      id: "l", org_id: "org-maquina", plan: "pro", seats: 1,
      token: "SECRETO", revoked: false, expires_at: "x", grace_days: 14,
    };
    const { GET } = await import("./license/current/route.js");
    const res = await GET(conBvk("bvk_la_equivocada"));
    expect(res.status).toBe(401);
    expect(JSON.stringify(await res.json())).not.toContain("SECRETO");
  });

  it("una licencia REVOCADA no se re-entrega, ni por sesión ni por bvk_", async () => {
    // El plano de control no puede seguir sirviendo una credencial revocada:
    // es lo que convierte una revocación manual en efectiva.
    esc.serviceAccount = { org_id: "org-maquina", key_hash: hashDe("bvk_test_123") };
    esc.licencia = {
      id: "l", org_id: "org-maquina", plan: "pro", seats: 1,
      token: "TOKEN-REVOCADO", revoked: true, expires_at: "x", grace_days: 14,
    };
    const { GET } = await import("./license/current/route.js");
    const res = await GET(conBvk("bvk_test_123"));
    expect(res.status).toBe(404);
    expect(JSON.stringify(await res.json())).not.toContain("TOKEN-REVOCADO");
  });

  it("sin sesión y sin bvk_, sigue siendo 401 (la vía de sesión no se relajó)", async () => {
    esc.usuario = null;
    const { GET } = await import("./license/current/route.js");
    const res = await GET(new Request("https://savings.bivelio.com/api/license/current"));
    expect(res.status).toBe(401);
  });
});

// --- B2: no se puede pagar dos veces -------------------------------------------

function peticionCheckout() {
  return new Request("https://savings.bivelio.com/api/stripe/checkout", {
    method: "POST",
    body: JSON.stringify({ period: "monthly", seats: 1, locale: "es" }),
    headers: { "content-type": "application/json" },
  });
}

describe("POST /api/stripe/checkout — B2: guardia anti-doble-cobro", () => {
  it("409 si la organización YA tiene una suscripción activa, y NO llama a Stripe", async () => {
    esc.suscripcionActiva = { id: "sub-row-1", org_id: ORG_DEL_CLIENTE, status: "active" };
    const { POST } = await import("./stripe/checkout/route.js");
    const res = await POST(peticionCheckout());
    expect(res.status).toBe(409);
    // Lo esencial: ni siquiera se crea la sesión, así que no hay segundo cobro.
    expect(crearSesion).not.toHaveBeenCalled();
  });

  it("también bloquea en past_due y trialing, no solo en active", async () => {
    for (const status of ["past_due", "trialing"]) {
      esc.suscripcionActiva = { id: "sub-row-1", org_id: ORG_DEL_CLIENTE, status };
      const { POST } = await import("./stripe/checkout/route.js");
      expect((await POST(peticionCheckout())).status).toBe(409);
    }
    expect(crearSesion).not.toHaveBeenCalled();
  });

  // El agujero de verdad, y el único que no necesita ninguna carrera para darse:
  // un adeudo SEPA deja la suscripción en `incomplete` DURANTE DÍAS. El panel
  // muestra "Sin plan activo" (planForStatus manda incomplete a free) y reofrece
  // comprar; el comprador, que no ve nada de lo que pagó, pulsa otra vez. Antes
  // de esto la guardia no miraba `incomplete`, así que se abría una segunda
  // suscripción real y liquidaban las dos.
  it("bloquea con un pago SEPA en vuelo (`incomplete`): es el doble cobro del camino normal", async () => {
    esc.suscripcionActiva = { id: "sub-row-1", org_id: ORG_DEL_CLIENTE, status: "incomplete" };
    const { POST } = await import("./stripe/checkout/route.js");
    const res = await POST(peticionCheckout());
    expect(res.status).toBe(409);
    expect(crearSesion).not.toHaveBeenCalled();
  });

  it("a quien tiene el pago en vuelo le dice que espere, no que gestione un plan que aún no tiene", async () => {
    esc.suscripcionActiva = { id: "sub-row-1", org_id: ORG_DEL_CLIENTE, status: "incomplete" };
    const { POST } = await import("./stripe/checkout/route.js");
    const cuerpo = (await (await POST(peticionCheckout())).json()) as { error: string };
    expect(cuerpo.error).toMatch(/still being processed/i);
    expect(cuerpo.error).not.toMatch(/Manage plan/i);
  });

  // `unpaid` queda FUERA a propósito: Stripe ya agotó los reintentos, no hay
  // dinero en vuelo, y bloquear aquí dejaría al cliente sin salida desde la web.
  it("NO bloquea en `unpaid`: ahí no hay cobro en curso y el cliente necesita poder comprar", async () => {
    esc.suscripcionActiva = { id: "sub-row-1", org_id: ORG_DEL_CLIENTE, status: "unpaid" };
    const { POST } = await import("./stripe/checkout/route.js");
    expect((await POST(peticionCheckout())).status).toBe(200);
    expect(crearSesion).toHaveBeenCalledTimes(1);
  });

  it("deja pasar el primer pago cuando no hay suscripción", async () => {
    const { POST } = await import("./stripe/checkout/route.js");
    const res = await POST(peticionCheckout());
    expect(res.status).toBe(200);
    expect(crearSesion).toHaveBeenCalledTimes(1);
  });

  it("falla CERRADA si no puede comprobar el estado: bloquea antes que arriesgar un doble cobro", async () => {
    esc.errorSuscripcion = { message: "connection reset" };
    const { POST } = await import("./stripe/checkout/route.js");
    const res = await POST(peticionCheckout());
    expect(res.status).toBe(503);
    expect(crearSesion).not.toHaveBeenCalled();
  });

  it("401 sin sesión", async () => {
    esc.usuario = null;
    const { POST } = await import("./stripe/checkout/route.js");
    expect((await POST(peticionCheckout())).status).toBe(401);
    expect(crearSesion).not.toHaveBeenCalled();
  });
});

// --- B2 (otra mitad): el que paga consta como miembro de su organización -------

describe("POST /api/stripe/webhook — una compra a 0 € con cupón deja la org EXENTA de comisión (0028)", () => {
  const orgId = "22222222-2222-4222-8222-222222222222";
  const compradorId = "aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa";
  const checkout = (extra: Record<string, unknown>) => ({
    id: "evt_exenta",
    type: "checkout.session.completed",
    created: 1_800_000_000,
    data: {
      object: {
        id: "cs_test_0",
        mode: "subscription",
        metadata: { org_id: orgId, email: "probador@example.com", user_id: compradorId },
        client_reference_id: compradorId,
        subscription: "sub_123",
        ...extra,
      },
    },
  });
  const enviar = async (evento: unknown) => {
    updates.length = 0;
    construirEvento.mockReturnValueOnce(evento);
    const { POST } = await import("./stripe/webhook/route.js");
    return POST(new Request("https://savings.bivelio.com/api/stripe/webhook", { method: "POST", headers: { "stripe-signature": "x" }, body: "{}" }));
  };
  it("total 0 con descuento de un cupón FOREVER al 100 % → organizations.update con comision_exenta", async () => {
    const res = await enviar(checkout({ amount_total: 0, total_details: { amount_discount: 400 }, discounts: [{ coupon: "cup_forever" }] }));
    expect(res.status).toBe(200);
    const exenta = updates.find((u) => u.tabla === "organizations" && (u.fila as { comision_exenta?: boolean }).comision_exenta === true);
    expect(exenta).toBeDefined();
    expect(String((exenta!.fila as { exencion_nota: string }).exencion_nota)).toContain("cs_test_0");
  });
  it("⛔ un cupón del 100 % de UN SOLO MES también deja el total a 0, y NO marca: ese cliente paga desde el segundo mes", async () => {
    const res = await enviar(checkout({ amount_total: 0, total_details: { amount_discount: 400 }, discounts: [{ coupon: "cup_once" }] }));
    expect(res.status).toBe(200);
    expect(updates.some((u) => u.tabla === "organizations" && (u.fila as { comision_exenta?: boolean }).comision_exenta === true)).toBe(false);
  });
  it("una compra normal (total > 0) NO marca nada, y LEVANTA una exención puesta por una compra a 0 €", async () => {
    const res = await enviar(checkout({ amount_total: 400, total_details: { amount_discount: 0 } }));
    expect(res.status).toBe(200);
    expect(updates.some((u) => u.tabla === "organizations" && (u.fila as { comision_exenta?: boolean }).comision_exenta === true)).toBe(false);
    expect(updates.some((u) => u.tabla === "organizations" && (u.fila as { comision_exenta?: boolean }).comision_exenta === false)).toBe(true);
  });
  it("total 0 SIN descuento (precio 0 de verdad) tampoco marca: la exención es del cupón", async () => {
    const res = await enviar(checkout({ amount_total: 0, total_details: { amount_discount: 0 } }));
    expect(res.status).toBe(200);
    expect(updates.some((u) => u.tabla === "organizations" && (u.fila as { comision_exenta?: boolean }).comision_exenta === true)).toBe(false);
  });
});

describe("POST /api/stripe/webhook — B2: la pertenencia se crea al pagar", () => {
  it("un checkout completado escribe la fila de org_members", async () => {
    const orgId = "22222222-2222-4222-8222-222222222222";
    const compradorId = "aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa";
    const evento = {
      id: "evt_1",
      type: "checkout.session.completed",
      data: {
        object: {
          mode: "subscription",
          // ⚠️ EL COMPRADOR Y LA ORGANIZACION SON DISTINTOS, que es el caso que
          // este cambio habilita. Antes el fixture los hacia coincidir y por eso
          // `user_id: orgId` pasaba los tests: la convencion estaba codificada
          // tambien aqui, no solo en el codigo.
          metadata: { org_id: orgId, email: "cliente@example.com", user_id: compradorId },
          client_reference_id: compradorId,
          subscription: "sub_123",
        },
      },
    };
    construirEvento.mockReturnValueOnce(evento);

    const { POST } = await import("./stripe/webhook/route.js");
    const res = await POST(
      new Request("https://savings.bivelio.com/api/stripe/webhook", {
        method: "POST",
        body: "{}",
        headers: { "stripe-signature": "t=1,v1=x" },
      }),
    );
    expect(res.status).toBe(200);

    // EL DEFECTO: `ensureOrg` solo escribía en `organizations`. Sin esta fila,
    // getOrgContext resuelve la org con un join sobre org_members, ctx.org queda
    // null, el panel muestra "Sin plan activo" y reofrece el checkout.
    const pertenencia = upserts.find((u) => u.tabla === "org_members");
    expect(pertenencia, "el webhook debe crear la pertenencia del que paga").toBeTruthy();
    // La pertenencia lleva el id del COMPRADOR, no el de la organizacion. Escribir
    // aqui el orgId —como se hacia— violaria la clave ajena contra `auth.users` en
    // cuanto la organizacion tenga id propio: 503, Stripe reintenta 72 h y se
    // rinde, y el cliente se queda pagando sin licencia para siempre.
    expect(pertenencia!.fila).toMatchObject({ org_id: orgId, user_id: compradorId, role: "owner" });
    expect((pertenencia!.fila as Record<string, unknown>).user_id, "jamás el org id").not.toBe(orgId);
  });
});

// --- un checkout.session.completed reentregado no reabre una org cancelada -----

describe("POST /api/stripe/webhook — el reintento tardío de un checkout no resucita una org", () => {
  const orgId = "33333333-3333-4333-8333-333333333333";
  const eventoCheckout = () => ({
    id: "evt_replay",
    type: "checkout.session.completed",
    created: 1_700_000_000,
    data: {
      object: {
        mode: "subscription",
        metadata: { org_id: orgId, email: "cliente@example.com" },
        client_reference_id: orgId,
        subscription: "sub_123",
      },
    },
  });
  const dispara = async () => {
    const { POST } = await import("./stripe/webhook/route.js");
    return POST(
      new Request("https://savings.bivelio.com/api/stripe/webhook", {
        method: "POST",
        body: "{}",
        headers: { "stripe-signature": "t=1,v1=x" },
      }),
    );
  };

  it("con la suscripción YA cancelada: ni plan pro, ni pertenencia, ni licencia", async () => {
    // El escenario: el primer intento del evento respondió 503, Stripe reintenta
    // hasta 72 h y entre medias se procesó subscription.deleted. El retrieve
    // fresco devuelve la suscripción cancelada.
    suscripcionStripe.status = "canceled";
    construirEvento.mockReturnValueOnce(eventoCheckout());
    const res = await dispara();
    expect(res.status).toBe(200); // reconocido y registrado, pero SIN efectos
    expect(emitirLicencia).not.toHaveBeenCalled();
    expect(upserts.find((u) => u.tabla === "org_members")).toBeFalsy();
    expect(upserts.find((u) => u.tabla === "organizations")).toBeFalsy();
  });

  it("fuera de orden pero la org YA tiene licencia: no se emite otra", async () => {
    esc.suscripcionActiva = { id: "sub-row-1", org_id: orgId, stripe_subscription_id: "sub_123", seats: 2, last_event_at: "2099-01-01T00:00:00.000Z" };
    licenciaVigente = { jti: "ya-existe", seats: 2 };
    construirEvento.mockReturnValueOnce(eventoCheckout());
    const res = await dispara();
    expect(res.status).toBe(200);
    expect(emitirLicencia).not.toHaveBeenCalled();
  });

  it("fuera de orden y SIN licencia: se emite igual — si no, el que paga se queda sin producto", async () => {
    // `checkout.session.completed` es el ÚNICO camino que mina la PRIMERA
    // licencia. Un `customer.subscription.updated` que se adelante (Stripe no
    // garantiza orden) adelanta `last_event_at` y deja el checkout stale; si la
    // guardia de orden se aplicara también a la primera emisión, la org quedaría
    // cobrada, con plan pro y CERO filas en `licenses`, y el SDK moriría con
    // LicenseError de forma permanente.
    esc.suscripcionActiva = { id: "sub-row-1", org_id: orgId, stripe_subscription_id: "sub_123", seats: 2, last_event_at: "2099-01-01T00:00:00.000Z" };
    licenciaVigente = null;
    construirEvento.mockReturnValueOnce(eventoCheckout());
    const res = await dispara();
    expect(res.status).toBe(200);
    expect(emitirLicencia).toHaveBeenCalledTimes(1);
  });

  it("⛔ fuera de orden y con SOLO la gratuita Medir: se emite la de pago y queda auditado (W7)", async () => {
    // Quien venía del plan gratuito tiene una Medir viva. La red de seguridad
    // la tomaba por «ya tiene licencia» y no emitía: el cliente pagaba y se
    // quedaba con la gratuita, con un 200 a Stripe y nada que lo delatase.
    esc.suscripcionActiva = { id: "sub-row-1", org_id: orgId, stripe_subscription_id: "sub_123", seats: 2, last_event_at: "2099-01-01T00:00:00.000Z" };
    licenciaVigente = { jti: "jti-medir", seats: 1, plan: "measure" };
    construirEvento.mockReturnValueOnce(eventoCheckout());
    const res = await dispara();
    expect(res.status).toBe(200);
    expect(emitirLicencia).toHaveBeenCalledTimes(1);
    const pedido = (emitirLicencia.mock.calls[0] as unknown[])[1] as { orgId?: string; seats?: number; plan?: string };
    expect(pedido).toMatchObject({ orgId, seats: 2 });
    expect(pedido.plan ?? "pro").not.toBe("measure");
    const auditado = upserts.find(
      (u) => u.tabla === "billing_audit" && (u.fila as { kind?: string }).kind === "checkout_stale_ignored",
    );
    expect((auditado!.fila as { detail: { primeraLicenciaEmitida?: boolean } }).detail.primeraLicenciaEmitida).toBe(true);
    // La Medir no se toca: ni se sustituye ni se revoca.
    expect(sustituidas).toEqual([]);
    expect(revocar).not.toHaveBeenCalled();
  });

  it("fuera de orden y con una de PAGO viva además de la Medir: no se emite otra", async () => {
    esc.suscripcionActiva = { id: "sub-row-1", org_id: orgId, stripe_subscription_id: "sub_123", seats: 2, last_event_at: "2099-01-01T00:00:00.000Z" };
    licenciaVigente = { jti: "jti-pro", seats: 2, plan: "pro" };
    construirEvento.mockReturnValueOnce(eventoCheckout());
    const res = await dispara();
    expect(res.status).toBe(200);
    expect(emitirLicencia).not.toHaveBeenCalled();
  });

  it("el camino feliz sigue emitiendo la licencia (el cobro no se rompió)", async () => {
    construirEvento.mockReturnValueOnce(eventoCheckout());
    const res = await dispara();
    expect(res.status).toBe(200);
    expect(emitirLicencia).toHaveBeenCalledTimes(1);
  });
});

// --- los dos textos que decían al que paga que no se le puede vender ----------

/**
 * En el momento exacto en que un cliente pagaba y venía a por su clave, la ruta
 * respondía con una frase fija en inglés: «Subscription checkout is coming online
 * — self-serve license keys aren't issued yet». Copia fósil de cuando el checkout
 * no existía. Ahora devuelve un CÓDIGO que el cliente traduce, y distingue los dos
 * motivos, que llevan a acciones OPUESTAS: a quien ya pagó no se le puede sugerir
 * que pague otra vez.
 */
describe("POST /api/license/trial — el 402 dice el motivo, no una frase en inglés", () => {
  const sinAllowList = () => {
    delete process.env.LICENSE_ISSUER_EMAILS; // fail-closed: no emite a nadie
  };

  it("con un pago en curso responde `pago_en_curso` y NO invita a pagar de nuevo", async () => {
    sinAllowList();
    esc.suscripcionActiva = { id: "s1", org_id: ORG_DEL_CLIENTE, status: "incomplete" };
    const { POST } = await import("./license/trial/route.js");
    const res = await POST(peticionPrueba());
    expect(res.status).toBe(402);
    const body = (await res.json()) as { code?: string; error?: string };
    expect(body.code).toBe("pago_en_curso");
    // Lo que NO debe volver a aparecer nunca:
    expect(JSON.stringify(body)).not.toContain("coming online");
  });

  it("sin suscripción responde `sin_suscripcion`", async () => {
    sinAllowList();
    esc.suscripcionActiva = null;
    const { POST } = await import("./license/trial/route.js");
    const res = await POST(peticionPrueba());
    expect(res.status).toBe(402);
    expect(((await res.json()) as { code?: string }).code).toBe("sin_suscripcion");
  });

  it("si no se puede comprobar, falla hacia el lado que NO provoca un segundo cobro", async () => {
    sinAllowList();
    esc.errorSuscripcion = { message: "connection reset" };
    const { POST } = await import("./license/trial/route.js");
    const res = await POST(peticionPrueba());
    expect(((await res.json()) as { code?: string }).code).toBe("pago_en_curso");
  });
});


// --- la verja de producto: dos productos comparten la cuenta de Stripe --------

describe("POST /api/stripe/webhook — un evento de OTRO producto no se procesa ni se registra", () => {
  const AJENO = "price_DE_PRIVACY_GATEWAY";
  const eventoAjeno = (tipo: string, precio = AJENO) => ({
    id: "evt_de_otro_producto",
    type: tipo,
    created: 1_700_000_000,
    data: {
      object: tipo.startsWith("checkout")
        ? { mode: "subscription", metadata: { org_id: "2a81de77-8aa5-492e-8915-18b65104e67c" }, subscription: "sub_ajena" }
        : { id: "sub_ajena", status: "active", customer: "cus_x", metadata: { org_id: "2a81de77-8aa5-492e-8915-18b65104e67c" },
            items: { data: [{ id: "si_x", quantity: 2, price: { id: precio }, current_period_start: 1, current_period_end: 2 }] } },
    },
  });
  const dispara = async (tipo: string, precio = AJENO) => {
    construirEvento.mockReturnValue(eventoAjeno(tipo, precio));
    const { POST } = await import("./stripe/webhook/route.js");
    return POST(new Request("https://savings.bivelio.com/api/stripe/webhook", {
      method: "POST", body: "{}", headers: { "stripe-signature": "t=1,v1=x" },
    }));
  };

  it("responde 200 para que Stripe DEJE de reintentar", async () => {
    // El incidente del 2026-08-12: una suscripción real de BV-PRGA llegaba aquí,
    // se intentaba insertar con un `org_id` que no existe en `bvsala`, la clave
    // ajena lo reventaba y la ruta devolvía 503. Stripe reintenta ~3 días y
    // después DESHABILITA el endpoint — y ahí se cae el cobro entero.
    suscripcionStripe.items.data[0]!.price = { id: "price_DE_PRIVACY_GATEWAY" };
    const res = await dispara("customer.subscription.created");
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ignored: "otro producto" });
  });

  it("NO escribe absolutamente nada", async () => {
    suscripcionStripe.items.data[0]!.price = { id: "price_DE_PRIVACY_GATEWAY" };
    await dispara("customer.subscription.created");
    expect(upserts, "un evento ajeno no puede tocar nuestras tablas").toHaveLength(0);
  });

  it("⛔ NO lo registra en stripe_events, y eso es lo que hace el error reparable", async () => {
    // La comprobación de duplicados corta ANTES del manejador, así que un evento
    // registrado ya no se reprocesa ni reenviándolo desde Stripe. Si algún día la
    // verja se equivoca y descarta algo NUESTRO, no haberlo registrado es lo
    // único que permite arreglarlo: se corrige la regla y se reenvía.
    suscripcionStripe.items.data[0]!.price = { id: "price_DE_PRIVACY_GATEWAY" };
    await dispara("customer.subscription.created");
    expect(upserts.find((u) => u.tabla === "stripe_events")).toBeUndefined();
  });

  it("un evento con NUESTRO precio sí se procesa", async () => {
    // El control positivo: sin él, esta verja podría estar descartándolo todo — y
    // de hecho la primera versión de este test estaba mal, porque para un evento
    // de suscripción el precio viaja en el PROPIO evento, no en el `retrieve`.
    const res = await dispara("customer.subscription.created", "price_test_123");
    expect(res.status).toBe(200);
    expect(await res.json()).not.toMatchObject({ ignored: "otro producto" });
  });
});

describe("POST /api/stripe/webhook — un manejador que revienta AVISA, no solo devuelve 503", () => {
  it("⛔ si la emisión de la licencia lanza: 503 (Stripe reintenta) y alerta CRÍTICA con el id y el tipo del evento", async () => {
    emitirLicencia.mockRejectedValueOnce(new Error("kms caído"));
    construirEvento.mockReturnValueOnce({
      id: "evt_revienta",
      type: "checkout.session.completed",
      created: 1_800_000_000,
      data: {
        object: {
          id: "cs_revienta",
          mode: "subscription",
          metadata: { org_id: "22222222-2222-4222-8222-222222222222", email: "cliente@example.com", user_id: "aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa" },
          client_reference_id: "aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa",
          subscription: "sub_123",
          amount_total: 400,
          total_details: { amount_discount: 0 },
        },
      },
    });
    const { POST } = await import("./stripe/webhook/route.js");
    const res = await POST(new Request("https://savings.bivelio.com/api/stripe/webhook", { method: "POST", headers: { "stripe-signature": "x" }, body: "{}" }));
    expect(res.status).toBe(503);
    const alerta = alertas.find((a) => a.nivel === "critico" && /webhook de Stripe falló/.test(a.asunto));
    expect(alerta).toBeDefined();
    expect(alerta!.detalle).toMatchObject({ eventId: "evt_revienta", tipo: "checkout.session.completed" });
  });
});

describe("POST /api/stripe/webhook — una renovación COBRADA levanta la exención de comisión del cupón", () => {
  const orgId = "22222222-2222-4222-8222-222222222222";
  const factura = (amount_paid: number) => ({
    id: "evt_renovacion",
    type: "invoice.paid",
    created: 1_800_000_000,
    data: { object: { id: "in_1", subscription: "sub_123", amount_paid, billing_reason: "subscription_cycle", metadata: {} } },
  });
  const enviar = async (evento: unknown) => {
    updates.length = 0;
    suscripcionStripe.metadata = { org_id: orgId };
    construirEvento.mockReturnValueOnce(evento);
    const { POST } = await import("./stripe/webhook/route.js");
    const res = await POST(new Request("https://savings.bivelio.com/api/stripe/webhook", { method: "POST", headers: { "stripe-signature": "x" }, body: "{}" }));
    suscripcionStripe.metadata = {};
    return res;
  };
  const levanta = () => updates.some((u) => u.tabla === "organizations" && (u.fila as { comision_exenta?: boolean }).comision_exenta === false);
  it("amount_paid > 0 en un ciclo → organizations.update con comision_exenta=false (solo si la nota era «compra a 0 €»)", async () => {
    const res = await enviar(factura(400));
    expect(res.status).toBe(200);
    expect(levanta()).toBe(true);
  });
  it("una factura a 0 € (el cupón sigue vivo) NO toca la exención", async () => {
    const res = await enviar(factura(0));
    expect(res.status).toBe(200);
    expect(levanta()).toBe(false);
  });
});

/**
 * LOS SEIS MANEJADORES QUE NO TENÍAN PRUEBA DE RUTA (plan de lanzamiento, fase 1;
 * auditoría del 13-09). Todos tenían lógica pura con pruebas unitarias, pero
 * ninguno había pasado por la ruta HTTP real con la guardia de producto, la de
 * idempotencia y la de orden delante. El primer impago real no debería ser la
 * primera vez que el manejador de impago corre de punta a punta.
 */
describe("POST /api/stripe/webhook — los seis manejadores que no tenían prueba de ruta", () => {
  const orgId = "22222222-2222-4222-8222-222222222222";
  const compradorId = "aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa";
  const item = (quantity: number) => ({ id: "si_1", quantity, price: { id: "price_test_123" }, current_period_start: 1_800_000_000, current_period_end: 1_802_592_000 });
  const suscripcion = (extra: Record<string, unknown> = {}) => ({
    id: "sub_123", status: "active", cancel_at_period_end: false, canceled_at: null, customer: "cus_123",
    metadata: { org_id: orgId },
    items: { data: [item(2)] },
    ...extra,
  });
  const evento = (type: string, object: unknown, id = `evt_${type.replace(/\W/g, "_")}`) => ({ id, type, created: 1_800_000_100, data: { object } });
  const enviar = async (ev: unknown) => {
    updates.length = 0;
    upserts.length = 0;
    // El caso normal: Stripe, preguntado en vivo, dice lo mismo que el aviso de suscripción.
    const { type, data } = ev as { type: string; data: { object: Record<string, unknown> } };
    if (type === "customer.subscription.created" || type === "customer.subscription.updated") suscripcionEnVivo = data.object;
    construirEvento.mockReturnValueOnce(ev);
    const { POST } = await import("./stripe/webhook/route.js");
    return POST(new Request("https://savings.bivelio.com/api/stripe/webhook", { method: "POST", headers: { "stripe-signature": "x" }, body: "{}" }));
  };
  const planEscrito = (plan: string) => updates.some((u) => u.tabla === "organizations" && (u.fila as { plan?: string }).plan === plan);

  it("customer.subscription.created (activa) sin licencia previa → plan pro y la PRIMERA licencia", async () => {
    licenciaVigente = null;
    const res = await enviar(evento("customer.subscription.created", suscripcion()));
    expect(res.status).toBe(200);
    expect(planEscrito("pro")).toBe(true);
    expect(emitirLicencia).toHaveBeenCalledTimes(1);
  });

  it("⛔ customer.subscription.created (activa) con SOLO la gratuita Medir → se emite la primera de pago (W7)", async () => {
    licenciaVigente = { jti: "jti-medir", seats: 1, plan: "measure" };
    const res = await enviar(evento("customer.subscription.created", suscripcion()));
    expect(res.status).toBe(200);
    expect(emitirLicencia).toHaveBeenCalledTimes(1);
    expect(upserts.some((u) => u.tabla === "billing_audit" && (u.fila as { kind?: string }).kind === "primera_licencia")).toBe(true);
    expect(sustituidas).toEqual([]);
  });

  it("⛔ invoice.paid de la PRIMERA factura con SOLO la gratuita Medir → se emite la de pago (W7)", async () => {
    esc.suscripcionActiva = { id: "sub-row-1", org_id: orgId, stripe_subscription_id: "sub_123", status: "active", last_event_at: null, past_due_since: null };
    licenciaVigente = { jti: "jti-medir", seats: 1, plan: "measure" };
    suscripcionStripe.metadata = { org_id: orgId };
    try {
      const res = await enviar(evento("invoice.paid", { id: "in_primera", subscription: "sub_123", billing_reason: "subscription_create", amount_paid: 800 }));
      expect(res.status).toBe(200);
      expect(emitirLicencia).toHaveBeenCalledTimes(1);
      expect(sustituidas).toEqual([]);
    } finally {
      suscripcionStripe.metadata = {};
    }
  });

  it("⛔ una renovación nunca «sustituye» la Medir: solo la de pago anterior (W7)", async () => {
    esc.suscripcionActiva = { id: "sub-row-1", org_id: orgId, stripe_subscription_id: "sub_123", status: "active", last_event_at: null, past_due_since: null };
    licenciaVigente = { jti: "jti-medir", seats: 1, plan: "measure" };
    suscripcionStripe.metadata = { org_id: orgId };
    try {
      await enviar(evento("invoice.paid", { id: "in_ciclo", subscription: "sub_123", billing_reason: "subscription_cycle", amount_paid: 800 }));
      expect(sustituidas).toEqual([]);
      expect(emitirLicencia).toHaveBeenCalledTimes(1);

      emitirLicencia.mockClear();
      licenciaVigente = { jti: "jti-pro-anterior", seats: 2, plan: "pro" };
      await enviar(evento("invoice.paid", { id: "in_ciclo_2", subscription: "sub_123", billing_reason: "subscription_cycle", amount_paid: 800 }, "evt_ciclo_2"));
      expect(sustituidas).toEqual(["jti-pro-anterior"]);
      expect(emitirLicencia).toHaveBeenCalledTimes(1);
    } finally {
      suscripcionStripe.metadata = {};
    }
  });

  it("customer.subscription.updated con MÁS asientos → la licencia vigente se sustituye por una con los asientos nuevos", async () => {
    licenciaVigente = { jti: "jti-vieja", seats: 2 };
    const res = await enviar(evento("customer.subscription.updated", suscripcion({ items: { data: [item(5)] } })));
    expect(res.status).toBe(200);
    expect(emitirLicencia).toHaveBeenCalledTimes(1);
    const pedido = (emitirLicencia.mock.calls[0] as unknown[] | undefined)?.[1] as { seats?: number } | undefined;
    expect(pedido?.seats).toBe(5);
  });

  it("customer.subscription.deleted → plan free y se revocan TODAS las licencias", async () => {
    licenciaVigente = { jti: "jti-vieja", seats: 2 };
    const res = await enviar(evento("customer.subscription.deleted", suscripcion({ status: "canceled", canceled_at: 1_800_000_050 })));
    expect(res.status).toBe(200);
    expect(planEscrito("free")).toBe(true);
    expect(revocar).toHaveBeenCalledTimes(1);
    expect(emitirLicencia).not.toHaveBeenCalled();
  });

  it("customer.subscription.deleted → tras revocar lo PAGADO (la Medir se conserva), la org vuelve a Medir", async () => {
    licenciaVigente = { jti: "jti-vieja", seats: 2 };
    const orden: string[] = [];
    revocar.mockImplementationOnce(async () => {
      orden.push("revocar");
      return ["jti-vieja"];
    });
    volverAMedir.mockImplementationOnce(async () => {
      orden.push("medir");
      return { resultado: "emitida", jti: "jti-medir" };
    });
    const res = await enviar(evento("customer.subscription.deleted", suscripcion({ status: "canceled", canceled_at: 1_800_000_050 })));
    expect(res.status).toBe(200);
    expect(orden).toEqual(["revocar", "medir"]);
    // Las opciones EXACTAS. Este doble no tiene filas en `licenses` (candidatas: ninguna)
    // ni id de la fila de la suscripción; las candidatas con licencias de verdad y
    // `tambienLasDe` las prueban webhook-varias-suscripciones y revoke-fila.
    expect((revocar.mock.calls.at(-1) as unknown[])[3]).toEqual({ conservarMedir: true, soloEstas: [], tambienLasDe: null });
    expect((volverAMedir.mock.calls.at(-1) as unknown[])[1]).toBe(orgId);
    // Jamás una licencia de PAGO nueva.
    expect(emitirLicencia).not.toHaveBeenCalled();
  });

  it("customer.subscription.deleted → si la Medir no se puede emitir, la cancelación sigue en pie (200) y se alerta", async () => {
    licenciaVigente = { jti: "jti-vieja", seats: 2 };
    volverAMedir.mockImplementationOnce(async () => {
      throw new Error("LICENSE_PRIVATE_KEY missing");
    });
    const res = await enviar(evento("customer.subscription.deleted", suscripcion({ status: "canceled", canceled_at: 1_800_000_050 })));
    expect(res.status).toBe(200);
    expect(planEscrito("free")).toBe(true);
    expect(revocar).toHaveBeenCalled();
  });

  it("invoice.payment_failed NO devuelve a Medir: el impago tiene gracia (lo hace el barrido al degradar)", async () => {
    esc.suscripcionActiva = { id: "sub-row-1", org_id: orgId, stripe_subscription_id: "sub_123", status: "active", last_event_at: null, past_due_since: null };
    await enviar(evento("invoice.payment_failed", { id: "in_1", subscription: "sub_123", billing_reason: "subscription_cycle" }));
    expect(volverAMedir).not.toHaveBeenCalled();
  });

  it("checkout.session.async_payment_succeeded (SEPA confirmado tarde) → emite la primera licencia como un checkout completado", async () => {
    licenciaVigente = null;
    const res = await enviar(evento("checkout.session.async_payment_succeeded", {
      id: "cs_sepa", mode: "subscription", subscription: "sub_123", client_reference_id: compradorId,
      metadata: { org_id: orgId, email: "sepa@example.com", user_id: compradorId },
      amount_total: 400, total_details: { amount_discount: 0 },
    }));
    expect(res.status).toBe(200);
    expect(emitirLicencia).toHaveBeenCalledTimes(1);
    expect(upserts.some((u) => u.tabla === "org_members")).toBe(true);
  });

  it("invoice.payment_failed (de asientos, no de comisión) → la suscripción pasa a past_due y NO se revoca ni se emite nada", async () => {
    esc.suscripcionActiva = { id: "sub-row-1", org_id: orgId, stripe_subscription_id: "sub_123", status: "active", last_event_at: null, past_due_since: null };
    const res = await enviar(evento("invoice.payment_failed", { id: "in_fallida", subscription: "sub_123", metadata: {}, amount_due: 400 }));
    expect(res.status).toBe(200);
    expect(updates.some((u) => u.tabla === "subscriptions" && (u.fila as { status?: string }).status === "past_due")).toBe(true);
    expect(revocar).not.toHaveBeenCalled();
    expect(emitirLicencia).not.toHaveBeenCalled();
  });

  it("un evento que stripe_events YA tiene → 200 con duplicate:true y NINGÚN efecto", async () => {
    esc.eventoVisto = "evt_repetido";
    licenciaVigente = null;
    const res = await enviar(evento("customer.subscription.created", suscripcion(), "evt_repetido"));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ received: true, duplicate: true });
    expect(emitirLicencia).not.toHaveBeenCalled();
    expect(updates.length).toBe(0);
    expect(upserts.length).toBe(0);
  });
});
