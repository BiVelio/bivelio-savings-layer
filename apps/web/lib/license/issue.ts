import { randomUUID } from "node:crypto";

import type { AdminClient } from "@/lib/supabase/admin";
import { diasDeGracia } from "@/lib/billing/gracia";
import { loadPrivateKey, signCompact } from "./sign";

/**
 * Stripe-driven license issuance. Unlike the internal trial route (which only
 * signs a token), this MINTS the signed token AND persists it to
 * `bvsala.licenses`, so the revocation ledger and the dashboard have a real
 * backing row. The jti is a bare UUID so it fits `licenses.id` (uuid PK == jti).
 *
 * Signing is server-only (LICENSE_PRIVATE_KEY_B64); the SDK verifies offline.
 */
const LICENSE_HEADER = { alg: "EdDSA", typ: "BVL", v: 1 } as const;

/**
 * Features unlocked by the paid PRO plan (subset of the SDK's Feature enum).
 *
 * `context_elision` NACIÓ FUERA de esta lista a propósito: en S4a era el dial
 * del gateway recién montado y solo el anillo interno (la allow-list del trial)
 * lo llevaba. La consecuencia era una trampa silenciosa — el canal de
 * entitlements es FAIL-CLOSED, así que el cliente que PAGA veía la palanca
 * apagada sin un solo error en ningún log: `tiene("context_elision")` devolvía
 * false y el gateway reenviaba el cuerpo intacto. Aquí se cierra: la palanca de
 * elisión es producto de pago y entra en el plan PRO.
 *
 * Ojo al carril: el gateway NO lee el token firmado, lee la fila —
 * `/api/org/entitlements` sirve `licenses.features` en vivo. Añadir el literal
 * aquí solo cubre las licencias NUEVAS; las ya emitidas llevan el array viejo
 * congelado en su columna y necesitan el relleno de `0023_features_pro_palancas.sql`.
 */
export const PRO_FEATURES = [
  "semantic_cache",
  "learned_thresholds",
  "dashboards",
  "long_context_compression",
  "context_elision",
  "cache_ttl_tuning",
  // Palanca C (2026-09-09): igual que cache_ttl_tuning, la llevan las orgs de
  // pago desde la PRÓXIMA licencia; las ya emitidas necesitan el relleno
  // 0026_features_sibling_model_routing.sql (misma razón que 0023). El gateway
  // sigue exigiendo el opt-in local del cliente.
  "sibling_model_routing",
  "per_turn_effort",
  "priority_support",
] as const;

export type Plan = "free" | "pro" | "team" | "enterprise";

export interface IssueInput {
  orgId: string;
  seats: number;
  /** Subscription current_period_end (unix seconds) — the token's hard expiry. */
  periodEndUnix: number;
  /** Extra days the SDK keeps working past expiry. */
  graceDays?: number;
  plan?: Plan;
  features?: readonly string[];
  /** bvsala.subscriptions.id (uuid) this license is billed by. */
  subscriptionId?: string | null;
  stripeInvoiceId?: string | null;
}

/** El plan de la licencia gratuita «Medir» (el mismo valor que `PLAN_MEDIR` en
 *  ./medir.ts, que importa de aquí: no se puede importar al revés). `plan` es
 *  NOT NULL en `bvsala.licenses`, así que `neq` no pierde filas sin plan. */
const PLAN_GRATUITO_MEDIR = "measure";

export interface IssuedLicense {
  jti: string;
  token: string;
  /** Unix seconds. */
  expiresAt: number;
}

/**
 * Mint + persist a license. Throws if the signing key is missing or the DB
 * insert fails (the webhook maps that to a 503 so Stripe retries).
 */
export async function issueLicense(
  admin: AdminClient,
  input: IssueInput,
): Promise<IssuedLicense> {
  const privateKey = loadPrivateKey();
  if (!privateKey) throw new Error("LICENSE_PRIVATE_KEY missing");

  const now = Math.floor(Date.now() / 1000);
  // La gracia sale de la constante única del producto, no de un literal. Estaba
  // escrita a mano aquí (14) y otra vez en `0001_init.sql`, sin derivarse de nada;
  // el número tiene que cubrir la ventana de reintentos de Stripe o apagamos a
  // clientes cuyo cobro todavía puede prosperar. Ver `lib/billing/gracia.ts`.
  const graceDays = input.graceDays ?? diasDeGracia();
  const plan: Plan = input.plan ?? "pro";
  const features = [...(input.features ?? PRO_FEATURES)];
  const jti = randomUUID(); // bare uuid == licenses.id
  const expiresAt = input.periodEndUnix;

  const payload = {
    jti,
    org_id: input.orgId,
    plan,
    seats: input.seats,
    features,
    issued_at: now,
    expires_at: expiresAt,
    grace_days: graceDays,
    iss: "bivelio-stripe",
  };
  const token = signCompact(LICENSE_HEADER, payload, privateKey);

  const { error } = await admin.from("licenses").insert({
    id: jti,
    org_id: input.orgId,
    plan,
    seats: input.seats,
    features,
    issued_at: new Date(now * 1000).toISOString(),
    expires_at: new Date(expiresAt * 1000).toISOString(),
    grace_days: graceDays,
    revoked: false,
    token,
    subscription_id: input.subscriptionId ?? null,
    stripe_invoice_id: input.stripeInvoiceId ?? null,
  });
  if (error) {
    // EL CANDADO DE 0018 (única viva por org+caducidad+asientos) convierte la
    // carrera de webhooks —varios manejadores emitiendo la primera licencia a
    // la vez— en un conflicto de unicidad. El perdedor NO falla: devuelve la
    // licencia que ganó, que otorga exactamente lo mismo. Así la emisión es
    // idempotente y el reintento de Stripe tras un 5xx tampoco duplica.
    if ((error as { code?: string }).code === "23505") {
      const existente = await licenciaViva(admin, input.orgId, expiresAt, input.seats);
      if (existente) return existente;
    }
    throw error;
  }

  return { jti, token, expiresAt };
}

/** La licencia viva que ya cubre (org, caducidad, asientos) — la que ganó la carrera. */
async function licenciaViva(
  admin: AdminClient,
  orgId: string,
  expiresAtUnix: number,
  seats: number,
): Promise<IssuedLicense | null> {
  const { data } = await admin
    .from("licenses")
    .select("id, token")
    .eq("org_id", orgId)
    .eq("expires_at", new Date(expiresAtUnix * 1000).toISOString())
    .eq("seats", seats)
    .eq("revoked", false)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const fila = data as { id?: string; token?: string } | null;
  if (!fila?.id || !fila.token) return null;
  return { jti: fila.id, token: fila.token, expiresAt: expiresAtUnix };
}

/**
 * The org's current (newest, non-revoked) PAID license jti — used to supersede
 * the old license when re-issuing after a seat change / renewal.
 *
 * SOLO DE PAGO (auditoría del lanzamiento, 2026-11-19). La gratuita «Medir»
 * (plan `measure`) convive con la de pago y se conserva al pagar; si esta
 * consulta la devolviera, una renovación «sustituiría» la Medir en vez de la de
 * pago anterior. Ver `currentPaidLicense`.
 */
export async function currentPaidLicenseJti(
  admin: AdminClient,
  orgId: string,
): Promise<string | null> {
  const { data } = await admin
    .from("licenses")
    .select("id")
    .eq("org_id", orgId)
    .eq("revoked", false)
    .neq("plan", PLAN_GRATUITO_MEDIR)
    .order("issued_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return (data as { id?: string } | null)?.id ?? null;
}

/**
 * Revoke a license: mark the row + append to the append-only revocation ledger
 * the SDK polls (idempotent on jti). Never un-revokes — a re-issue always mints
 * a NEW jti.
 *
 * `orgId` — LA ORGANIZACIÓN DE LA LICENCIA, para la fila del ledger (16-12-2026).
 * `revocations.org_id` existe desde 0002, pero aquí solo se escribía `{ jti,
 * reason }`: todas las filas quedaban con la organización nula, y la base no
 * podía contestar «qué se le revocó a esta org» sin cruzar a mano con
 * `licenses`. La lista PÚBLICA no cambia (solo publica `jti` y `seq`).
 *
 * Es OBLIGATORIO y explícito a propósito, no un opcional ni una consulta
 * escondida aquí dentro: así el compilador obliga a cada llamada a decidir, y
 * quien ya sabe la org (el webhook y `revokeAllLicenses`, que eligen las
 * licencias filtrando por `org_id`) no paga una lectura de más antes del ledger.
 * Quien no la sabe (la ruta manual, que solo recibe el jti) la busca ANTES con
 * `orgIdDeLaLicencia`, que nunca lanza y tiene plazo; si no la encuentra, pasa
 * `null`.
 *
 * LA ORGANIZACIÓN NUNCA FRENA UNA REVOCACIÓN. Una revocación sin org_id es
 * aceptable; una revocación que falta, no. Ver `anotarEnElLedger`.
 */
export async function revokeLicense(
  admin: AdminClient,
  jti: string,
  reason: string,
  orgId: string | null,
): Promise<void> {
  // Ledger FIRST — the SDK enforces the revocation ledger, not licenses.revoked.
  // If this throws, the license row stays revoked=false, so a retry re-selects it
  // (revokeAllLicenses filters on revoked=false) and re-ledgers it: fail-CLOSED and
  // self-healing. Only after the ledger is durable do we reflect it on the row.
  await anotarEnElLedger(admin, jti, reason, orgId);
  // LA COLUMNA NO ES SOLO COSMÉTICA, y por eso su fallo NO se traga. El SDK del
  // cliente se para por el LEDGER (ya escrito arriba), sí; pero los DOS candados
  // de SERVIDOR leen esta columna, no el ledger: `/api/license/current` filtra
  // `.eq("revoked", false)` (re-entregaría la credencial revocada) y la ingesta
  // de metering la lee para bloquear (`decideEntitlement`). Si el UPDATE falla y
  // se traga, el operador recibe un 200 mientras el servidor SIGUE sirviendo, y
  // no hay ningún pase que sane la fila. Se reintenta y, si persiste, se LANZA:
  // la ruta manual devuelve 500 (el operador reintenta) y el webhook 5xx (Stripe
  // reintenta). El ledger es idempotente, así que reintentar todo es inocuo.
  let updErr: unknown = null;
  for (let intento = 0; intento < 3; intento++) {
    const { error } = await admin
      .from("licenses")
      .update({ revoked: true, superseded_at: new Date().toISOString() })
      .eq("id", jti);
    if (!error) return;
    updErr = error;
  }
  console.error("[license] revoke: ledgered pero licenses.update falló tras reintentos para", jti, updErr);
  throw new Error(`revoke: no se pudo marcar revoked=true en la fila ${jti}`);
}

/**
 * LA FILA DEL LEDGER, con su organización si se sabe. Idempotente por `jti`
 * (`ignoreDuplicates`: re-revocar no toca la fila que ya está, ni su `seq`).
 *
 * POR QUÉ HAY UN SEGUNDO INTENTO SIN org_id. `revocations.org_id` lleva FK a
 * `organizations` (0002). Un org_id que la base no acepta —la org se borró entre
 * elegir la licencia y revocarla, o un valor que no es un uuid— haría fallar el
 * INSERT entero, y la revocación no llegaría al ledger que lee el SDK: justo lo
 * que no puede pasar. Así que, si la escritura CON organización falla (por la
 * causa que sea), se repite UNA vez SIN ella. Si también falla, se lanza como
 * siempre (fail-closed: la fila de `licenses` sigue `revoked = false` y el
 * reintento la vuelve a elegir). En el camino bueno es una sola escritura.
 * Un intento fallido puede gastar un número de `seq` (igual que ya lo gasta
 * `on conflict do nothing` al re-revocar): el contrato de la lista pública es
 * que `seq` no baje nunca, no que no tenga huecos.
 *
 * Una fila que se quedó sin organización (por este segundo intento o porque es
 * anterior a este cambio) NO se completa desde aquí: la escritura es de las que
 * ignoran duplicados y el ledger solo crece. La rellena 0039, a mano.
 */
async function anotarEnElLedger(
  admin: AdminClient,
  jti: string,
  reason: string,
  orgId: string | null,
): Promise<void> {
  // Sin organización se manda EXACTAMENTE la fila de antes de este cambio
  // ({ jti, reason }), sin la clave org_id: si la columna no la reconociera la
  // capa de la API (p. ej. un esquema en caché desfasado), el reintento seguiría
  // siendo el mismo que funcionaba antes, y la revocación no se perdería.
  const anotar = (org: string | null) =>
    admin
      .from("revocations")
      .upsert(org === null ? { jti, reason } : { jti, reason, org_id: org }, {
        onConflict: "jti",
        ignoreDuplicates: true,
      });
  const { error } = await anotar(orgId);
  if (!error) return;
  if (orgId === null) throw error;
  console.warn(
    "[license] revoke: el ledger no aceptó la organización; se anota sin ella para",
    jti,
    (error as { code?: string }).code ?? "sin código",
  );
  const { error: sinOrg } = await anotar(null);
  if (sinOrg) throw sinOrg;
}

/** Lo más que la ruta manual espera por la organización antes de revocar sin ella. */
export const ESPERA_ORG_DE_LA_LICENCIA_MS = 1500;

/** `licenses.id` es uuid (== jti). Lo que no tiene esta forma no tiene fila. */
const FORMA_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * LA ORGANIZACIÓN DE UNA LICENCIA, para quien revoca sabiendo solo el jti (la
 * ruta manual /api/license/revoke). `licenses.org_id` es NOT NULL, así que si la
 * fila existe la respuesta es exacta.
 *
 * NUNCA LANZA Y TIENE PLAZO: un error de la base, una excepción o una lectura
 * que no vuelve dan `null` (como mucho tras `esperaMs`), y quien llama revoca
 * igual, sin organización. La lectura se hace ANTES del ledger porque la fila
 * nace con su org_id (el ledger no se reescribe); por eso el plazo es corto.
 * Un jti que no tiene forma de uuid ni se consulta: no puede tener fila, y
 * PostgREST contestaría con un error de tipo (22P02).
 */
export async function orgIdDeLaLicencia(
  admin: AdminClient,
  jti: string,
  esperaMs: number = ESPERA_ORG_DE_LA_LICENCIA_MS,
): Promise<string | null> {
  if (!FORMA_UUID.test(jti)) return null;
  const lectura = (async (): Promise<string | null> => {
    const { data, error } = await admin.from("licenses").select("org_id").eq("id", jti).maybeSingle();
    if (error) {
      console.warn("[license] revoke: no se pudo leer la organización de", jti, (error as { code?: string }).code ?? "sin código");
      return null;
    }
    const org = (data as { org_id?: unknown } | null)?.org_id;
    return typeof org === "string" && org !== "" ? org : null;
  })().catch((err: unknown) => {
    console.warn("[license] revoke: la lectura de la organización lanzó para", jti, err);
    return null;
  });
  let reloj: ReturnType<typeof setTimeout> | undefined;
  const plazo = new Promise<null>((resolve) => {
    reloj = setTimeout(() => {
      console.warn("[license] revoke: la organización de", jti, `no llegó en ${esperaMs} ms; se revoca sin ella`);
      resolve(null);
    }, esperaMs);
  });
  try {
    return await Promise.race([lectura, plazo]);
  } finally {
    clearTimeout(reloj);
  }
}

/** Mark a license superseded WITHOUT revoking it (seat increase → old token
 *  keeps working until pickup; we never brick a running fleet on a change). */
export async function supersedeLicense(admin: AdminClient, jti: string): Promise<void> {
  await admin
    .from("licenses")
    .update({ superseded_at: new Date().toISOString() })
    .eq("id", jti);
}

/** The org's current (newest, non-revoked) PAID license — id + the seat count it
 *  was minted with. Used to decide whether a seat change actually needs a re-issue
 *  (comparing against the license, not a subscription row this handler may have
 *  already overwritten, so a retry after a failed issue still re-issues).
 *
 *  ⚠️ LA GRATUITA «MEDIR» NO CUENTA (auditoría del lanzamiento, 2026-11-19). Esta
 *  función es la que contesta «¿esta organización ya tiene SU licencia de pago?»
 *  a la red de seguridad del webhook (`ensurePrimeraLicencia`). Mientras miraba
 *  solo `revoked = false`, la Medir de quien venía del plan gratuito contestaba
 *  «sí»: si el checkout llegaba fuera de orden o tras un reintento, el cliente
 *  pagaba y se quedaba con la licencia gratuita, sin que nada avisara. */
export async function currentPaidLicense(
  admin: AdminClient,
  orgId: string,
): Promise<{ jti: string; seats: number; expiresAt: string | null } | null> {
  const { data } = await admin
    // `expires_at` NO se leía, y por eso el webhook no podía comparar la
    // caducidad de la licencia contra el periodo de la suscripción: solo sabía
    // mirar los asientos. Ver la condición de re-emisión en el webhook.
    .from("licenses")
    .select("id, seats, expires_at")
    .eq("org_id", orgId)
    .eq("revoked", false)
    .neq("plan", PLAN_GRATUITO_MEDIR)
    .order("issued_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const row = data as { id?: string; seats?: number; expires_at?: string | null } | null;
  return row?.id ? { jti: row.id, seats: row.seats ?? 0, expiresAt: row.expires_at ?? null } : null;
}

/**
 * Revoke EVERY non-revoked license for an org — used on cancellation, where no
 * live token may survive. Re-issues leave the superseded predecessor unrevoked
 * (so a running fleet keeps working mid-period), so an org can hold several
 * valid tokens; cancellation must ledger them all, not just the newest.
 */
export async function revokeAllLicenses(
  admin: AdminClient,
  orgId: string,
  reason: string,
  opts: {
    /**
     * Deja viva la licencia gratuita «Medir» (plan `measure`). La cancelación la
     * usa: lo que se corta es lo PAGADO, y la org vuelve a Medir (decisión del
     * dueño, 2026-09-29; lib/license/medir.ts#volverAMedir). Sin esto se revoca
     * todo, que es lo que quiere una revocación por fraude.
     */
    conservarMedir?: boolean;
    /**
     * Solo estas (jti), si siguen vivas. La cancelación del webhook las elige
     * ANTES de comprobar que no queda otra suscripción viva: una licencia emitida
     * después de esa lista (la de otra suscripción que se activa en ese momento)
     * no se revoca. Sin esto se revocan todas las vivas de la org.
     */
    soloEstas?: readonly string[];
    /**
     * Con `soloEstas`: además, TODAS las vivas de esta suscripción
     * (`subscription_id`, la fila de `subscriptions`), estén o no en la lista. La
     * cancelación pasa la suya: una re-emisión de la MISMA suscripción que cae
     * después de elegir la lista no queda viva.
     */
    tambienLasDe?: string | null;
  } = {},
): Promise<string[]> {
  // EL ERROR SE MIRA (15-12-2026). supabase-js no lanza: devuelve `{ data:
  // null, error }`, también ante un fallo de red. Leyendo solo `data`, una
  // lectura fallida era «ninguna licencia viva»: no se revocaba nada, la
  // cancelación se auditaba como hecha y el webhook respondía 200, así que
  // Stripe no reintentaba nunca y las licencias de pago seguían vivas. Ahora
  // lanza: el webhook responde 503 con alerta crítica y Stripe reintenta.
  const { data, error } = await admin
    .from("licenses")
    .select("id, plan, subscription_id")
    .eq("org_id", orgId)
    .eq("revoked", false);
  if (error) {
    throw new Error(`revokeAllLicenses: no se pudieron leer las licencias vivas (${error.code ?? "sin código"}): ${error.message}`);
  }
  const { soloEstas, tambienLasDe } = opts;
  const ids = ((data as { id?: string; plan?: string | null; subscription_id?: string | null }[] | null) ?? [])
    .filter(
      (r) =>
        !soloEstas ||
        (typeof r.id === "string" && soloEstas.includes(r.id)) ||
        (tambienLasDe != null && r.subscription_id === tambienLasDe),
    )
    .filter((r) => !(opts.conservarMedir === true && r.plan === PLAN_GRATUITO_MEDIR))
    .map((r) => r.id)
    .filter((x): x is string => Boolean(x));
  // La org de cada fila del ledger es `orgId`: la lectura de arriba filtra por
  // `org_id`, así que todas estas licencias son suyas.
  for (const jti of ids) await revokeLicense(admin, jti, reason, orgId);
  return ids;
}
