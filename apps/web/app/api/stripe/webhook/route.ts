import { NextResponse } from "next/server";
import type Stripe from "stripe";

import { rechazoEnPausa } from "@/lib/api/pausa";
import { enPausa } from "@/lib/mudanza/pausa";
import { selloDeImpago } from "@/lib/billing/dunning";
import { esFacturaDeComision, decisionDeComision } from "@/lib/billing/facturacion";
import { ESTADOS_CON_PLAN } from "@/lib/billing/plan-de-la-org";
import { ASIENTOS_INCLUIDOS_EQUIPO, planDelPrecio } from "@/lib/billing/planes";
import { motivoDeReemision } from "@/lib/billing/reemision";
import { alertar } from "@/lib/observabilidad/alerta";
import { atribuirPorPrecio, type Atribucion } from "@/lib/stripe/atribucion";
import { createAdminClient, type AdminClient } from "@/lib/supabase/admin";
import { getStripe } from "@/lib/stripe/client";
import { STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, preciosSinComision } from "@/lib/stripe/env";
import { esStale, condicionEscritura, puedeAplicarImpago, fallbackVencimientoUnix } from "@/lib/stripe/guardia-orden";
import {
  issueLicense,
  supersedeLicense,
  currentPaidLicense,
  currentPaidLicenseJti,
  revokeAllLicenses,
  revokeLicense,
} from "@/lib/license/issue";
import { volverAMedir, type VueltaAMedir } from "@/lib/license/medir";
import { cancelaAlFinDelPeriodo } from "@/lib/stripe/cancelacion";

/**
 * Stripe webhook — the ONLY path that issues/re-issues/revokes paid licenses.
 * Verifies the raw-body signature, dedupes on the Stripe event id, and writes
 * control-plane state with the service_role client. Locked billing behaviour:
 *   - checkout.session.completed → link org + issue the first license.
 *   - subscription.updated (seat change) → RE-ISSUE, never revoke (a running
 *     fleet keeps working; the old license is only marked superseded).
 *   - invoice.paid (renewal) → re-issue so expiry tracks the new period.
 *   - invoice.payment_failed → past_due, NO revoke (21-day dunning grace, lib/billing/gracia.ts).
 *   - subscription.deleted → plan=free + REVOKE every paid license, then back to
 *     the free «Measure» license (lib/license/medir.ts#volverAMedir).
 *   - UNA ORG PUEDE TENER VARIAS SUSCRIPCIONES (`subscriptions.org_id` no es
 *     único: el checkout deja comprar otra si la anterior está `unpaid` o
 *     cancelada). Ningún evento de una suscripción baja el plan ni revoca lo de
 *     la org mientras OTRA de la misma org siga viva (ver
 *     `otrasSuscripcionesVivas`); el `deleted` de una de ellas revoca solo las
 *     licencias de la cancelada. Y si otra se ACTIVA mientras una se cancela
 *     (los dos avisos a la vez), la confirmación tras el corte restaura su plan y
 *     deja su licencia de pago como la que se entrega: el estado final no
 *     depende del orden de llegada (ver `otrasSuscripcionesVivas`).
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Admin = AdminClient;

const iso = (unix: number | null | undefined): string | null =>
  unix ? new Date(unix * 1000).toISOString() : null;

const nowUnix = () => Math.floor(Date.now() / 1000);

/**
 * Un error de PostgREST convertido en un `Error` de verdad, para LANZARLO
 * (15-12-2026). supabase-js no lanza: devuelve `{ data: null, error }`, también
 * ante un fallo de red, y leer solo `data` convertía «la base no contesta» en
 * «no hay fila» — un `return` mudo y un 200 que Stripe no reintenta. Lanzado,
 * el `catch` del POST responde 503 con alerta crítica y Stripe reintenta. El
 * mensaje lleva la operación y el código, nunca datos de la fila.
 */
function falloDeLaBase(op: string, error: { code?: string | null; message?: string | null }): Error {
  return new Error(`${op}: la base no contestó (${error.code ?? "sin código"}): ${error.message ?? ""}`);
}

/** Facts the DB rows + license need. current_period_* live on the subscription
 *  ITEM in recent Stripe API versions, not the subscription top-level. */
function subFacts(sub: Stripe.Subscription) {
  const item = sub.items.data[0];
  const cust = sub.customer;
  // Antes de la API 2025-03-31 el periodo iba en la RAÍZ de la suscripción (A2-19).
  // Sin este respaldo, un aviso en ese formato dejaba el fin de periodo en null y
  // la licencia salía con el vencimiento de respaldo de 31 días aunque el cliente
  // tuviera un año pagado. Lo mismo que `invoiceSubId` hace con la factura.
  const raiz = sub as unknown as { current_period_start?: number | null; current_period_end?: number | null };
  // LOS ASIENTOS QUE SE PAGAN, no la cantidad a secas (A2-20). Team cobra una
  // cuota fija con ASIENTOS_INCLUIDOS_EQUIPO incluidos «aunque uses menos». El
  // checkout no deja comprar menos, pero el portal de Stripe sí deja bajar la
  // cantidad (su mínimo es por producto, compartido con Pro): con 4, Stripe sigue
  // cobrando los 10 y la licencia y `subscriptions.seats` decían 4. Pro y el plan
  // cerrado no tienen incluidos: la cantidad tal cual.
  const cantidad = item?.quantity ?? 1;
  const priceId = item?.price?.id ?? null;
  const asientos =
    planDelPrecio(priceId, preciosSinComision()) === "equipo" ? Math.max(cantidad, ASIENTOS_INCLUIDOS_EQUIPO) : cantidad;
  return {
    itemId: item?.id ?? null,
    priceId,
    quantity: asientos,
    periodStart: item?.current_period_start ?? raiz.current_period_start ?? null,
    periodEnd: item?.current_period_end ?? raiz.current_period_end ?? null,
    customerId: typeof cust === "string" ? cust : (cust?.id ?? null),
    orgId: (sub.metadata?.org_id as string | undefined) || null,
  };
}

/** The subscription id an invoice belongs to (Stripe moved it under
 *  invoice.parent.subscription_details in recent API versions). */
function invoiceSubId(inv: Stripe.Invoice): string | null {
  const parent = inv.parent as
    | { subscription_details?: { subscription?: string | { id?: string } | null } | null }
    | null
    | undefined;
  const sd = parent?.subscription_details?.subscription ?? null;
  const fromParent = typeof sd === "string" ? sd : sd && typeof sd === "object" ? (sd.id ?? null) : null;
  if (fromParent) return fromParent;
  const legacy = (inv as unknown as { subscription?: string | { id?: string } | null }).subscription ?? null;
  return typeof legacy === "string" ? legacy : (legacy?.id ?? null);
}

async function audit(
  admin: Admin,
  orgId: string | null,
  eventId: string,
  kind: string,
  detail: Record<string, unknown>,
) {
  try {
    await admin.from("billing_audit").insert({ org_id: orgId, event_id: eventId, kind, detail });
  } catch (err) {
    console.error("[stripe/webhook] audit insert failed:", err);
  }
}

async function ensureOrg(
  admin: Admin,
  orgId: string,
  /**
   * QUIEN COMPRA. Antes no existía este parámetro: la pertenencia se escribía con
   * `user_id: orgId`, y eso solo se sostiene mientras la organización SEA una
   * persona. Con una organización de id propio, esa fila revienta la clave ajena
   * contra `auth.users`, `throw memErr` devuelve 503, Stripe reintenta 72 h y se
   * rinde — y el cliente se queda pagando sin licencia, para siempre.
   */
  ownerUserId: string,
  email: string | null,
  customerId: string | null,
  plan: string,
) {
  const { data } = await admin.from("organizations").select("id").eq("id", orgId).maybeSingle();
  if (data) {
    // SE COMPRUEBA EL ERROR. Antes se descartaba, y ese silencio era el riesgo nº 2
    // del plan: si esta escritura falla —por ejemplo por el `unique` de
    // `stripe_customer_id`, o porque PostgREST aún no ve una columna nueva— el
    // fallo no aparecía aquí sino una línea después, como violación de clave
    // ajena, y sin ninguna pista de la causa real.
    const { error } = await admin
      .from("organizations")
      .update({
        stripe_customer_id: customerId,
        plan,
        ...(email ? { billing_email: email } : {}),
      })
      .eq("id", orgId);
    if (error) throw error;
    // El dueño se rellena aparte y SOLO si falta, para no pisar una transferencia.
    const { error: ownErr } = await admin
      .from("organizations")
      .update({ owner_user_id: ownerUserId })
      .eq("id", orgId)
      .is("owner_user_id", null);
    if (ownErr) throw ownErr;
  } else {
    const { error } = await admin.from("organizations").insert({
      id: orgId,
      name: email || "BiVelio account",
      stripe_customer_id: customerId,
      plan,
      billing_email: email,
      owner_user_id: ownerUserId,
    });
    if (error) throw error;
  }

  // La fila de PERTENENCIA, que faltaba. Sin ella el que acaba de pagar no ve su
  // propio plan: `getOrgContext` resuelve la organización con un join sobre
  // `org_members` (data.ts:74-78), así que `ctx.org` quedaba en null, el panel
  // mostraba "Sin plan activo" y `BillingButtons` le reofrecía comprar — con
  // `checkout` sin guardia, el segundo clic abría una SEGUNDA suscripción real.
  //
  // Se lanza si falla en vez de tragárselo: un cliente que ha pagado y no consta
  // como miembro es exactamente el defecto que esto cierra, así que es preferible
  // devolver 503 y que Stripe reintente.
  //
  // El `user_id` es el de QUIEN COMPRA, no el de la organización. Antes eran lo
  // mismo por convención; ahora la organización tiene id propio y escribir aquí
  // el `orgId` violaría la clave ajena contra `auth.users`.
  const { error: memErr } = await admin
    .from("org_members")
    .upsert(
      { org_id: orgId, user_id: ownerUserId, role: "owner" },
      { onConflict: "org_id,user_id", ignoreDuplicates: true },
    );
  if (memErr) throw memErr;
}

async function setOrgPlan(admin: Admin, orgId: string, plan: string) {
  await admin.from("organizations").update({ plan }).eq("id", orgId);
}

/** Only genuinely-paid statuses carry the pro label (past_due stays pro through
 *  the dunning grace); incomplete/unpaid/canceled/… are free. La lista es
 *  ESTADOS_CON_PLAN (active, trialing, past_due), la misma que leen el cierre, la
 *  facturación y el panel: una sola fuente para «esta suscripción da plan». */
function planForStatus(status: Stripe.Subscription.Status): "pro" | "free" {
  return ESTADOS_CON_PLAN.includes(status) ? "pro" : "free";
}

/**
 * LAS OTRAS SUSCRIPCIONES VIVAS DE LA ORG: las que no son `stripeSubId` y están
 * en un estado con plan (ESTADOS_CON_PLAN).
 *
 * Existe porque `subscriptions.org_id` NO es único. El checkout deja comprar otra
 * suscripción cuando la anterior ya no está viva (`unpaid`, cancelada…), así que
 * una org puede tener varias filas. Antes, cualquier evento de la VIEJA bajaba
 * el plan de la org entera: un Pro que pasa a `unpaid`, el cliente compra Team y,
 * semanas después, el `deleted` del Pro viejo dejaba la org en `free`, revocaba
 * la licencia de Team y la devolvía a Medir mientras Team seguía cobrando. Igual
 * un `updated` tardío de la vieja (`unpaid`) con `setOrgPlan('free')`.
 *
 * EN LOS CAMINOS QUE BAJAN SE LEE TRES VECES (ver `handleSubUpsert` y
 * `handleSubDeleted`):
 *   1. ANTES de escribir la fila propia (upsertSub). Si esta lectura falla, LANZA
 *      con nada escrito: 503, alerta crítica del manejador y el reintento de
 *      Stripe entra limpio. Leída solo después, un fallo dejaba la fila ya
 *      `canceled` a ese instante y el reintento del `deleted` llegaba `stale`
 *      (la guardia de orden lo frena): ninguna revocación, nunca.
 *   2. SIEMPRE otra vez DESPUÉS de escribir, y es la que decide. Si las dos
 *      suscripciones se cancelan a la vez (borrar el cliente en Stripe las
 *      cancela todas en el mismo segundo y los avisos llegan en paralelo), cada
 *      manejador vería antes a la otra todavía viva y ninguno revocaría; leyendo
 *      tras su propia escritura, al menos el último en leer la ve ya cancelada y
 *      hace el corte. Si ESTA lectura falla, también lanza (503): la fila propia
 *      ya quedó `canceled` a este instante, y por eso el reintento del `deleted`,
 *      que llega `stale`, vuelve a evaluar el corte (`cancelacionYaEscrita`).
 *   3. Y una última DESPUÉS DE ESCRIBIR EL PLAN (y, en el `deleted`, de revocar
 *      y de la Medir), la CONFIRMACIÓN. La 2 no basta: otra suscripción puede
 *      activarse justo después de ella (un Team en `incomplete` que pasa a
 *      `active`), y su manejador escribir `pro` y emitir su licencia ANTES de que
 *      este escriba `free` y revoque. Si la confirmación la ve viva, se RESTAURA:
 *      plan `pro` y su licencia de pago como la que entrega /api/license/current
 *      (`sostenerALaSuperviviente`, `planDeLaBajada`). Y si se activa después de
 *      la confirmación, todo lo suyo (que va tras escribir su fila) cae después
 *      del corte y prevalece. Para esa pareja de avisos —la cancelación o el
 *      impago de una y la activación de la otra— el estado final es el mismo con
 *      cualquier orden de llegada: lo fijan, punto por punto, las pruebas de
 *      «carrera» de webhook-varias-suscripciones.test.ts, con un doble de la base
 *      que aplica los candados de 0018 y 0033. Hay un caso raro en que el camino
 *      es peor aunque el final sea el mismo: ver `licenciasDePagoVivas`.
 * Sin poder comprobarlo, nunca se baja el plan ni se revoca: el criterio del
 * barrido de impago («falla del lado que no corta el servicio»).
 *
 * Una transacción en la base (una función SQL que bloquee la org) lo resolvería
 * de raíz, pero pide una migración: aquí se converge releyendo después de cada
 * escritura que corta o restaura.
 *
 * El id se filtra aquí y no en la consulta: una fila sin `stripe_subscription_id`
 * (puesta a mano) y viva también cuenta como «otra viva», y un `.neq` de SQL la
 * dejaría fuera (NULL <> x no es verdadero).
 */
interface OtraViva {
  /** `subscriptions.id`: el que llevan sus licencias en `subscription_id`. */
  id: string | null;
  stripeSubId: string | null;
  status: string;
  seats: number | null;
  periodEnd: string | null;
}

async function otrasSuscripcionesVivas(admin: Admin, orgId: string, stripeSubId: string): Promise<OtraViva[]> {
  const { data, error } = await admin
    .from("subscriptions")
    .select("id, stripe_subscription_id, status, seats, current_period_end")
    .eq("org_id", orgId)
    .in("status", [...ESTADOS_CON_PLAN]);
  if (error) {
    throw new Error(
      `no se pudo comprobar si la org ${orgId} tiene otra suscripción viva (no se baja el plan ni se revoca): ${
        (error as { message?: string }).message ?? String(error)
      }`,
    );
  }
  type FilaViva = {
    id?: string | null;
    stripe_subscription_id?: string | null;
    status?: string | null;
    seats?: number | null;
    current_period_end?: string | null;
  };
  return ((data ?? []) as FilaViva[])
    .filter((r) => r.stripe_subscription_id !== stripeSubId && ESTADOS_CON_PLAN.includes(r.status ?? ""))
    .map((r) => ({
      id: r.id ?? null,
      stripeSubId: r.stripe_subscription_id ?? null,
      status: String(r.status),
      seats: typeof r.seats === "number" ? r.seats : null,
      periodEnd: r.current_period_end ?? null,
    }));
}

/** Lo que se deja en el libro y en la alerta: quién sigue viva, sin más. */
const resumenDeVivas = (vivas: OtraViva[]) => vivas.map((v) => ({ stripeSubId: v.stripeSubId, status: v.status }));

/**
 * LAS LICENCIAS DE PAGO VIVAS DE UNA SUSCRIPCIÓN, revocadas una a una por
 * `revokeLicense` (libro primero, luego la fila: el mismo camino que
 * `revokeAllLicenses`). Es el corte del `deleted` cuando la org tiene OTRA
 * suscripción viva: se corta lo de la cancelada y nada más. Antes no se cortaba
 * nada, y si la cancelada era la de más asientos (Team de 10 junto a un Pro de 3)
 * su licencia, la más nueva, seguía siendo la que entrega /api/license/current.
 *
 * Por `subscription_id` (la fila de `subscriptions`), que es como las emite este
 * webhook. Una licencia de pago con `subscription_id` nulo no se toca: no se sabe
 * de cuál es, y cortarla podría dejar sin producto a la que paga.
 *
 * Lanza si no puede leerlas o revocarlas: 503 y Stripe reintenta; el reintento
 * llega `stale` y vuelve a entrar por `cancelacionYaEscrita`, y lo ya revocado no
 * se vuelve a seleccionar (filtra `revoked = false`).
 */
async function revocarLicenciasDeLaSuscripcion(
  admin: Admin,
  orgId: string,
  subRowId: string,
  motivo: string,
): Promise<string[]> {
  const { data, error } = await admin
    .from("licenses")
    .select("id, plan")
    .eq("org_id", orgId)
    .eq("subscription_id", subRowId)
    .eq("revoked", false);
  if (error) throw error;
  // La gratuita «Medir» (`PLAN_MEDIR` de lib/license/medir.ts; literal aquí porque
  // los tests sustituyen ese módulo entero) no es de ninguna suscripción.
  const ids = ((data ?? []) as { id?: string | null; plan?: string | null }[])
    .filter((l) => l.plan !== "measure")
    .map((l) => l.id)
    .filter((x): x is string => Boolean(x));
  // La fila del ledger lleva `orgId`: la lectura de arriba filtra por `org_id`.
  for (const jti of ids) await revokeLicense(admin, jti, motivo, orgId);
  return ids;
}

/**
 * ¿La fila de esta suscripción ya está `canceled` CON ESTE MISMO INSTANTE?
 *
 * Es la señal de que este `deleted` ya se escribió una vez y algo falló después
 * (la segunda lectura de `otrasSuscripcionesVivas`, una revocación, una emisión):
 * el manejador respondió 503 y esto es el reintento de Stripe. `canceled` es
 * pegajoso a igual instante, así que `upsertSub` lo devuelve `stale`; si aquí se
 * descartara, el corte no se haría NUNCA. Cubre también el gemelo concurrente
 * del mismo aviso y un `updated` con la foto ya `canceled` del mismo segundo.
 *
 * Solo el mismo instante: un `canceled` escrito por un evento MÁS NUEVO sigue
 * siendo `stale` y se ignora, como siempre. Todo lo que se repite al volver a
 * evaluar es idempotente (plan, revocación, Medir, licencia de la superviviente).
 */
async function cancelacionYaEscrita(admin: Admin, stripeSubId: string, eventCreated: number): Promise<boolean> {
  const { data, error } = await admin
    .from("subscriptions")
    .select("status, last_event_at")
    .eq("stripe_subscription_id", stripeSubId)
    .maybeSingle();
  if (error) throw error;
  const fila = data as { status?: string | null; last_event_at?: string | null } | null;
  if (fila?.status !== "canceled" || !fila.last_event_at) return false;
  return new Date(fila.last_event_at).getTime() === eventCreated * 1000;
}

/**
 * De las otras suscripciones vivas, la que debe tener licencia si la org se queda
 * sin ninguna de pago: la de más asientos y, a igualdad, la de fin de periodo más
 * lejano. Con una sola superviviente (lo normal) es esa.
 */
function laSuperviviente(vivas: OtraViva[]): OtraViva | null {
  const fin = (v: OtraViva) => (v.periodEnd ? Date.parse(v.periodEnd) || 0 : 0);
  return [...vivas].filter((v) => v.id).sort((a, b) => (b.seats ?? 0) - (a.seats ?? 0) || fin(b) - fin(a))[0] ?? null;
}

/**
 * LAS CANDIDATAS DEL CORTE DE LA ORG: sus licencias de pago vivas, elegidas
 * ANTES de la lectura que decide el corte (la 2 de `otrasSuscripcionesVivas`).
 * El corte revoca solo estas y las de la propia suscripción cancelada
 * (`revokeAllLicenses` con `soloEstas` y `tambienLasDe`).
 *
 * Lo que eso garantiza: el corte no se lleva una licencia emitida DESPUÉS de
 * elegirlas. Y el checkout, el `updated` e `invoice.paid` de una suscripción que
 * se activa emiten siempre DESPUÉS de que su fila quede escrita en un estado con
 * plan: si esa escritura cae antes de la lectura 2, no hay corte de la org; si
 * cae después, su licencia se emite después de elegir las candidatas y no está
 * en la lista.
 *
 * Lo que NO garantiza (raro, y se sana solo): una suscripción que ya tenía una
 * licencia viva de ANTES y vuelve a un estado con plan mientras se cancela la
 * otra (de `unpaid` a `active`, al pagar la factura pendiente). Esa licencia está
 * en la lista, porque en la lectura 2 su suscripción aún no estaba viva, y el
 * corte la revoca. La confirmación tras el corte (la lectura 3) la ve viva y le
 * emite otra (`sostenerALaSuperviviente`).
 *
 * La Medir no entra (la cancelación la conserva). Lanza si no puede leerlas: 503
 * y el reintento vuelve a evaluar.
 */
async function licenciasDePagoVivas(admin: Admin, orgId: string): Promise<string[]> {
  const { data, error } = await admin.from("licenses").select("id, plan").eq("org_id", orgId).eq("revoked", false);
  if (error) throw error;
  return ((data ?? []) as { id?: string | null; plan?: string | null }[])
    .filter((l) => l.plan !== "measure")
    .map((l) => l.id)
    .filter((x): x is string => Boolean(x));
}

/**
 * LAS LICENCIAS VIVAS DE LA ORG, de cualquier plan, la MÁS NUEVA primero: el
 * mismo orden con que /api/license/current elige la que entrega.
 */
async function licenciasVivasDeLaOrg(
  admin: Admin,
  orgId: string,
): Promise<{ id: string; plan: string | null; subscriptionId: string | null }[]> {
  const { data, error } = await admin
    .from("licenses")
    .select("id, plan, subscription_id")
    .eq("org_id", orgId)
    .eq("revoked", false)
    .order("issued_at", { ascending: false })
    .order("created_at", { ascending: false });
  if (error) throw error;
  return ((data ?? []) as { id?: string | null; plan?: string | null; subscription_id?: string | null }[])
    .filter((l): l is typeof l & { id: string } => Boolean(l.id))
    .map((l) => ({ id: l.id, plan: l.plan ?? null, subscriptionId: l.subscription_id ?? null }));
}

/** ¿Esta suscripción está cobrando? (`past_due` cuenta como viva, pero no cobra.) */
const cobra = (v: OtraViva) => v.status === "active" || v.status === "trialing";

/**
 * EL PLAN QUE DICEN LAS OTRAS VIVAS, para escribirlo: `pro` si alguna está
 * `active` o `trialing`; `free` si no queda ninguna; y NADA (null) si solo quedan
 * en `past_due`. Esa última es a propósito: el barrido de impago
 * (`/api/cron/dunning`) baja a `free` la org cuya `past_due` agotó la gracia SIN
 * tocar la fila, que sigue `past_due` (y cuenta como viva). Escribir `pro` por
 * ella desharía esa degradación, así que con solo `past_due` el plan se deja
 * como esté, que es lo que se hacía antes.
 */
function planQueDicen(vivas: OtraViva[]): "pro" | "free" | null {
  if (vivas.length === 0) return "free";
  return vivas.some(cobra) ? "pro" : null;
}

/**
 * LA MEDIR QUE TAPA A LA LICENCIA DE PAGO de una superviviente que cobra.
 *
 * Si la licencia viva más nueva de la org (la que entrega /api/license/current)
 * es una Medir y alguna de las vivas que cobran tiene su licencia de pago viva,
 * se REVOCA la Medir: así la de pago vuelve a ser la que se entrega. Es lo que
 * deja una carrera en que la otra suscripción se activa y emite su licencia
 * mientras este `deleted` corta: la Medir del corte cae después y la tapa.
 *
 * No se vuelve a emitir la de pago para que quede por encima: saldría con los
 * mismos asientos y la misma caducidad que la que ya tiene (las de la fila de
 * su suscripción), y el candado de 0018 (`licenses_una_viva_por_periodo`: una
 * viva por org, caducidad y asientos, de cualquier plan) haría que
 * `issueLicense` devolviera la existente, más vieja que la Medir.
 *
 * Devuelve el jti de la Medir revocada, o null si no había nada que retirar.
 */
async function retirarLaMedirQueTapa(
  admin: Admin,
  orgId: string,
  vivas: OtraViva[],
  eventId: string,
  motivo: string,
): Promise<string | null> {
  const licencias = await licenciasVivasDeLaOrg(admin, orgId);
  const vigente = licencias[0];
  // La Medir: `PLAN_MEDIR` de lib/license/medir.ts, literal por lo mismo que en
  // `revocarLicenciasDeLaSuscripcion`.
  if (vigente?.plan !== "measure") return null;
  const queCobran = new Set(vivas.filter(cobra).map((v) => v.id));
  const dePago = licencias.find((l) => l.plan !== "measure" && l.subscriptionId !== null && queCobran.has(l.subscriptionId));
  if (!dePago) return null;
  // `vigente` sale de `licenciasVivasDeLaOrg(admin, orgId)`: es de `orgId`.
  await revokeLicense(admin, vigente.id, "superseded by paid license", orgId);
  await audit(admin, orgId, eventId, "medir_retirada_por_pago", { motivo, jti: vigente.id, licenciaDePago: dePago.id });
  return vigente.id;
}

/** Lo que `sostenerALaSuperviviente` ha hecho, para el libro y la alerta. */
interface Sostenida {
  /** La licencia de pago emitida para la superviviente (no tenía ninguna). */
  emitida: string | null;
  /** Si la emitida se revocó al confirmar (la superviviente ya no estaba viva). */
  retirada: boolean;
  /** La Medir revocada porque tapaba a la licencia de una superviviente que cobra. */
  medirRetirada: string | null;
  vivasAlConfirmar: OtraViva[];
}

/**
 * LA ORG SIGUE PAGANDO POR OTRA SUSCRIPCIÓN: su plan y su licencia, CONFIRMADOS.
 *
 *   - Plan `pro` si la que queda está cobrando (`planQueDicen`), aunque la org ya
 *     lo tuviera: en una carrera (o en el reintento de un corte que falló a
 *     medias) este manejador puede haber escrito `free` DESPUÉS de que la
 *     superviviente escribiera `pro`.
 *   - Licencia de la superviviente, con sus asientos y su fin de periodo, si la
 *     org no tiene ninguna de pago viva (lo de siempre).
 *   - Si la tiene pero la tapa una Medir más nueva, se revoca la Medir
 *     (`retirarLaMedirQueTapa`).
 *   - CONFIRMACIÓN, si se ha escrito algo: se vuelve a leer. Si la superviviente
 *     se canceló entretanto (las dos a la vez), la licencia recién emitida se
 *     revoca —el corte de la otra pudo elegir sus candidatas antes de que
 *     existiera— y, si ya no queda ninguna viva, el plan vuelve a `free` y, si se
 *     revocó la Medir, la org vuelve a Medir (el corte de la otra pudo
 *     encontrarla todavía viva y no emitir). El `deleted` de la otra hace el
 *     resto (revocar lo suyo).
 */
async function sostenerALaSuperviviente(
  admin: Admin,
  orgId: string,
  stripeSubIdCancelada: string,
  vivas: OtraViva[],
  eventId: string,
  motivo: string,
): Promise<Sostenida> {
  const plan = planQueDicen(vivas);
  if (plan) await setOrgPlan(admin, orgId, plan);
  const superviviente = laSuperviviente(vivas);
  let emitida: string | null = null;
  let medirRetirada: string | null = null;
  if (superviviente) {
    if (!(await currentPaidLicense(admin, orgId))) {
      const fin = superviviente.periodEnd ? Math.floor(Date.parse(superviviente.periodEnd) / 1000) : NaN;
      const seats = superviviente.seats ?? 1;
      const issued = await issueLicense(admin, {
        orgId,
        seats,
        periodEndUnix: Number.isFinite(fin) ? fin : fallbackVencimientoUnix(nowUnix()),
        subscriptionId: superviviente.id,
      });
      emitida = issued.jti;
      await audit(admin, orgId, eventId, "primera_licencia", { motivo, seats, jti: issued.jti });
    } else {
      medirRetirada = await retirarLaMedirQueTapa(admin, orgId, vivas, eventId, motivo);
    }
  }
  // Sin `pro` escrito ni licencia emitida no hay nada que confirmar (retirar la
  // Medir exige una que cobra, y entonces el plan escrito es `pro`).
  if (plan !== "pro" && !emitida) return { emitida, retirada: false, medirRetirada, vivasAlConfirmar: vivas };
  const vivasAlConfirmar = await otrasSuscripcionesVivas(admin, orgId, stripeSubIdCancelada);
  let retirada = false;
  if (emitida && !vivasAlConfirmar.some((v) => v.id === superviviente?.id)) {
    // `emitida` la acaba de emitir `issueLicense` para `orgId`.
    await revokeLicense(admin, emitida, "subscription canceled", orgId);
    retirada = true;
  }
  if (vivasAlConfirmar.length === 0) {
    if (plan === "pro") await setOrgPlan(admin, orgId, "free");
    // Si se retiró la Medir que tapaba, o la licencia recién emitida para la
    // superviviente (que ya no cobra), la org podría quedarse sin ninguna viva:
    // vuelve a Medir (con el candado de 0033, si ya hay una no se emite otra).
    if (medirRetirada || retirada) await volverAMedirSinRomper(admin, orgId, "cancelacion");
  }
  return { emitida, retirada, medirRetirada, vivasAlConfirmar };
}

/** Lo que se deja en el libro y en la alerta sobre la licencia de la superviviente. */
const resumenDeLaLicencia = (s: Sostenida) => ({
  licenciaSuperviviente: s.emitida !== null,
  ...(s.retirada ? { licenciaRetirada: s.emitida } : {}),
  ...(s.medirRetirada ? { medirRetirada: s.medirRetirada } : {}),
});

/**
 * EL PLAN DE UNA BAJADA (`updated` a un estado sin plan), CONFIRMADO: el que
 * dicen las otras vivas (`planQueDicen`). Tras escribirlo se vuelve a leer y, si
 * la respuesta cambió entretanto (otra que se activa justo después de la lectura
 * 2, o la otra que también baja), se reescribe. Como mucho tres vueltas: cada
 * una necesita OTRO cambio de estado en la org en esos mismos milisegundos, y si
 * aun así no se estabiliza se avisa en crítico. Con solo `past_due` no se escribe
 * nada, como antes.
 *
 * Devuelve las otras vivas de la última lectura.
 */
async function planDeLaBajada(admin: Admin, orgId: string, stripeSubId: string, vivas: OtraViva[]): Promise<OtraViva[]> {
  let actuales = vivas;
  for (let vuelta = 0; vuelta < 3; vuelta++) {
    const plan = planQueDicen(actuales);
    if (plan === null) return actuales;
    await setOrgPlan(admin, orgId, plan);
    const confirmadas = await otrasSuscripcionesVivas(admin, orgId, stripeSubId);
    const otraVez = planQueDicen(confirmadas);
    if (otraVez === null || otraVez === plan) return confirmadas;
    actuales = confirmadas;
  }
  // Lo último que se ha leído, aunque ya sin confirmar.
  const ultimo = planQueDicen(actuales);
  if (ultimo) await setOrgPlan(admin, orgId, ultimo);
  await alertar({
    nivel: "critico",
    asunto: "El plan de la org no se estabiliza tras la bajada de una suscripción: revísalo a mano",
    detalle: { orgId, subId: stripeSubId, otrasVivas: resumenDeVivas(actuales) },
  });
  return actuales;
}

/** Upsert the subscriptions row; returns its id + the seat count BEFORE this
 *  upsert (null when the row is new) so callers can detect a real seat change. */
async function upsertSub(
  admin: Admin,
  sub: Stripe.Subscription,
  orgId: string,
  eventCreated: number,
): Promise<{ id: string | null; prevSeats: number | null; stale: boolean }> {
  const f = subFacts(sub);
  const { data: existing } = await admin
    .from("subscriptions")
    .select("id, seats, last_event_at, past_due_since")
    .eq("stripe_subscription_id", sub.id)
    .maybeSingle();
  const prevSeats = (existing as { seats?: number } | null)?.seats ?? null;
  const existingId = (existing as { id?: string } | null)?.id ?? null;
  const selloPrevio = (existing as { past_due_since?: string | null } | null)?.past_due_since ?? null;

  // GUARDIA DE ORDEN, primera línea. Stripe no garantiza orden y reintenta
  // durante días lo que respondió 5xx, así que un evento viejo puede reentrar
  // DESPUÉS de uno nuevo. Si el que llega es anterior al último aplicado, no se
  // toca la fila. `event.created` es del ORIGEN, inmutable entre reintentos.
  // La segunda línea —contra la RÁFAGA CONCURRENTE que esta lectura no ve—
  // está en el WHERE del UPDATE de abajo (ver lib/stripe/guardia-orden.ts).
  const lastEventAt = (existing as { last_event_at?: string | null } | null)?.last_event_at ?? null;
  if (esStale(eventCreated, lastEventAt)) {
    return { id: existingId, prevSeats, stale: true };
  }

  const row: Record<string, unknown> = {
    org_id: orgId,
    stripe_subscription_id: sub.id,
    stripe_customer_id: f.customerId,
    stripe_item_id: f.itemId,
    price_id: f.priceId,
    status: sub.status,
    seats: f.quantity,
    current_period_start: iso(f.periodStart),
    current_period_end: iso(f.periodEnd),
    // En modo de facturación «flexible» (el de las suscripciones nuevas de Checkout con la versión de
    // API actual), cancelar en el portal deja `cancel_at_period_end` en false y pone `cancel_at` en el
    // fin del periodo. Las dos formas significan lo mismo para el panel: «no se renovará».
    cancel_at_period_end: cancelaAlFinDelPeriodo(sub, f.periodEnd),
    canceled_at: iso(sub.canceled_at),
    last_event_at: iso(eventCreated),
    // EL SELLO DE IMPAGO SE GESTIONA AQUÍ, y antes no lo gestionaba nadie: se
    // escribía en `invoice.payment_failed` y no se borraba jamás. Al recuperarse
    // el cobro la fila volvía a `active` conservando el sello, y meses después el
    // SIGUIENTE impago se degradaba el día 1 leyendo esa fecha rancia. Ver
    // `selloDeImpago`, que es donde vive la regla y donde la prueban los tests.
    past_due_since: selloDeImpago(sub.status, selloPrevio, new Date().toISOString()),
    updated_at: new Date().toISOString(),
  };
  // Fila NUEVA: insert plano. Si otra entrega concurrente la creó entre nuestra
  // lectura y aquí, el 23505 nos manda al camino del UPDATE guardado — un upsert
  // ciego aquí PISARÍA lo que esa entrega escribió, saltándose la guardia.
  if (!existingId) {
    const { data, error } = await admin.from("subscriptions").insert(row).select("id").maybeSingle();
    if (!error) return { id: (data as { id?: string } | null)?.id ?? null, prevSeats: null, stale: false };
    if ((error as { code?: string }).code !== "23505") throw error;
  }

  // Fila EXISTENTE (o carrera de inserts): comparar-y-escribir en la MISMA
  // instrucción. La condición de frescura viaja en el WHERE; perder la carrera
  // afecta 0 filas y se reporta stale, en vez de pisar al ganador (el caso
  // `past_due` sobre una fila ya `canceled` del banco de pruebas del 27-08).
  const { data: escrito, error: errorUpdate } = await admin
    .from("subscriptions")
    .update(row)
    .eq("stripe_subscription_id", sub.id)
    .or(condicionEscritura(iso(eventCreated)!))
    .select("id");
  if (errorUpdate) throw errorUpdate;
  const filas = (escrito ?? []) as { id?: string }[];
  if (filas.length === 0) return { id: existingId, prevSeats, stale: true };
  return { id: filas[0]?.id ?? existingId, prevSeats, stale: false };
}

// ---------------------------------------------------------------------------
// Event handlers
// ---------------------------------------------------------------------------

/**
 * Red de seguridad de la PRIMERA licencia: si la org esta en estado de pago y NO
 * tiene ninguna licencia viva, se emite aqui.
 *
 * Existe porque `checkout.session.completed` era el UNICO camino que minaba la
 * primera licencia, y eso lo hacia fatalmente fragil: cualquier motivo por el que
 * ese handler no llegara a emitir dejaba al cliente cobrado y sin licencia PARA
 * SIEMPRE (ningun otro handler mina una primera; handleSubUpsert solo re-emite
 * comparando contra una licencia que no existe, e invoice.paid solo atiende
 * `subscription_cycle`). Dos formas reales de que pase, las dos reproducidas:
 *
 *   - FUERA DE ORDEN. Stripe no garantiza orden. Si `customer.subscription.updated`
 *     entra antes que el checkout, adelanta `last_event_at` y el checkout llega
 *     `stale`. Peor: el reintento tras un 503 —que es el mecanismo de recuperacion
 *     DISEnADO (ensureOrg lanza a proposito para que Stripe reintente)— es stale si
 *     cualquier `updated` cayo durante el backoff, responde 200 y Stripe deja de
 *     reintentar: perdida silenciosa y permanente.
 *   - PAGO ASINCRONO. Con SEPA (lo habitual en EUR/Espana, y el checkout no fija
 *     `payment_method_types`) el `retrieve` fresco del checkout devuelve
 *     `incomplete`, asi que no se emite; cuando el adeudo liquida dias despues no
 *     hay ningun handler que mine la primera.
 *
 * Es idempotente y no puede resucitar nada: solo emite si NO hay licencia viva, y
 * quien la llama ya ha comprobado que el estado de la suscripcion es de pago.
 */
async function ensurePrimeraLicencia(
  admin: Admin,
  orgId: string,
  /** Solo hacen falta los asientos y el fin de periodo. */
  f: { quantity: number; periodEnd: number | null },
  subRowId: string | null,
  eventId: string,
  motivo: string,
): Promise<boolean> {
  // Solo cuenta la de PAGO: la gratuita «Medir» de quien venía del plan
  // gratuito no es «ya tiene licencia» (lib/license/issue.ts#currentPaidLicense).
  const cur = await currentPaidLicense(admin, orgId);
  if (cur) return false;
  const issued = await issueLicense(admin, {
    orgId,
    seats: f.quantity,
    periodEndUnix: f.periodEnd ?? fallbackVencimientoUnix(nowUnix()),
    subscriptionId: subRowId,
  });
  await audit(admin, orgId, eventId, "primera_licencia", { motivo, seats: f.quantity, jti: issued.jti });
  return true;
}

async function handleCheckout(admin: Admin, stripe: Stripe, session: Stripe.Checkout.Session, eventId: string, eventCreated: number) {
  if (session.mode !== "subscription") return;
  const orgId = (session.metadata?.org_id as string | undefined) || session.client_reference_id;
  const email = (session.metadata?.email as string | undefined) || session.customer_email || null;
  // QUIÉN COMPRA. `metadata.user_id` lo empezará a poner el checkout en la fase 6;
  // `client_reference_id` ya se pone en TODAS las sesiones (checkout:137) y
  // siempre es el id del usuario, así que cubre las que se crearon con el código
  // viejo y puedan estar todavía en vuelo — un adeudo SEPA tarda días.
  const compradorId = (session.metadata?.user_id as string | undefined) || session.client_reference_id || null;
  const subId = typeof session.subscription === "string" ? session.subscription : session.subscription?.id;
  if (!orgId || !subId) {
    console.error("[stripe/webhook] checkout missing org_id/subscription", { orgId, subId });
    return;
  }
  const sub = await stripe.subscriptions.retrieve(subId);
  // La MISMA guardia que handleInvoicePaid, que aquí faltaba: el retrieve es
  // FRESCO, así que si la suscripción ya no está en estado de pago este evento
  // es un reintento tardío (Stripe reintenta hasta 72 h lo que respondió 5xx) y
  // entre medias se procesó un `deleted`. Sin esto, el reintento ejecutaba
  // ensureOrg('pro') + issueLicense incondicionalmente: la org cancelada volvía
  // a pro con un token vivo y sin revocar hasta period_end + gracia — ingest y
  // SDK reabiertos sin cobro. Va ANTES de ensureOrg para no tocar ni el plan.
  if (planForStatus(sub.status) !== "pro") {
    await audit(admin, orgId, eventId, "checkout_not_active_ignored", { subId, status: sub.status });
    return;
  }
  const f = subFacts(sub);
  if (!compradorId) {
    // Sin saber QUIÉN compra no se puede escribir la pertenencia, y sin ella el
    // que acaba de pagar ve "Sin plan activo" y se le reofrece comprar. Antes esto
    // no podía pasar porque el comprador ERA la organización; ahora sí, así que
    // se falla ruidoso en vez de escribir una fila inventada.
    await alertar({
      nivel: "critico",
      asunto: "Checkout sin poder identificar al comprador: no se ha creado la pertenencia",
      detalle: { orgId, subId, eventId },
    });
    return;
  }
  await ensureOrg(admin, orgId, compradorId, email, f.customerId, "pro");
  // COMPRA A 0 € CON CUPÓN «PARA SIEMPRE» → EXENTA DE COMISIÓN. Un probador con
  // el cupón del 100 % no tiene tarjeta: la factura de comisión del día 1
  // quedaría impagada, saltaría la alerta crítica y Stripe le mandaría
  // recordatorios de cobro por probar. La marca la pone el propio cobro, sin
  // que nadie tenga que acordarse; el dueño la puede quitar (o poner a mano
  // para una cortesía). Ver migración 0028.
  //
  // SOLO si el cupón es «forever» al 100 %: un cupón del 100 % «solo el primer
  // mes» también deja `amount_total` en 0 en ese checkout, y ese cliente PAGA
  // desde el segundo mes — marcarlo exento sería regalarle la comisión para
  // siempre por la aritmética de una factura. Si el cupón no se puede leer,
  // no se marca (mejor una cortesía a mano que una exención por error).
  const descuento = session.total_details?.amount_discount ?? 0;
  if (session.amount_total === 0 && descuento > 0) {
    const cuponRef = session.discounts?.[0]?.coupon ?? null;
    let cupon: Stripe.Coupon | null = null;
    try {
      cupon = typeof cuponRef === "string" ? await stripe.coupons.retrieve(cuponRef) : cuponRef;
    } catch (err) {
      await alertar({
        nivel: "aviso",
        asunto: "Compra a 0 € sin poder leer el cupón: no se marca la exención",
        detalle: { orgId, sessionId: session.id, eventId, motivo: err instanceof Error ? err.message : String(err) },
      });
    }
    const paraSiempre = cupon?.duration === "forever" && cupon.percent_off === 100;
    if (paraSiempre) {
      const { error: errExenta } = await admin
        .from("organizations")
        .update({
          comision_exenta: true,
          exencion_nota: `compra a 0 € con cupón ${cupon!.id} · ${session.id} · ${new Date(eventCreated * 1000).toISOString().slice(0, 10)}`,
        })
        .eq("id", orgId);
      if (errExenta) {
        // No tumba el webhook (la licencia es lo primero), pero no se calla.
        await alertar({
          nivel: "critico",
          asunto: "Compra a 0 € sin poder marcar la exención de comisión",
          detalle: { orgId, sessionId: session.id, eventId, motivo: errExenta.message },
        });
      } else {
        await audit(admin, orgId, eventId, "comision_exenta_por_cupon", { sessionId: session.id, cupon: cupon!.id, descuento });
      }
    } else if (cupon) {
      await audit(admin, orgId, eventId, "compra_a_0_sin_exencion", { sessionId: session.id, cupon: cupon.id, duration: cupon.duration, percent_off: cupon.percent_off });
    }
  } else if ((session.amount_total ?? 0) > 0) {
    // Un pago de verdad LEVANTA la exención que puso una compra a 0 € (un
    // probador que vuelve como cliente). Las cortesías puestas a mano (otra
    // nota) se respetan.
    const { error: errLevantar } = await admin
      .from("organizations")
      .update({ comision_exenta: false, exencion_nota: null })
      .eq("id", orgId)
      .like("exencion_nota", "compra a 0 €%");
    if (errLevantar) console.error("[stripe/webhook] no se pudo levantar la exención:", errLevantar);
  }
  const { id: subRowId, stale } = await upsertSub(admin, sub, orgId, eventCreated);
  // Fuera de orden (la fila ya refleja un evento más nuevo): no se emite OTRA
  // licencia — la que corresponde al estado actual ya la emitió el evento nuevo.
  //
  // PERO este es el único handler que mina la PRIMERA, así que "no re-emitir" no
  // puede significar "no emitir nunca": si la org no tiene ninguna licencia viva,
  // saltarse la emisión aquí deja al que ha pagado sin producto de forma
  // permanente. La red de seguridad emite solo en ese caso.
  if (stale) {
    const emitida = await ensurePrimeraLicencia(admin, orgId, f, subRowId, eventId, "checkout_stale");
    await audit(admin, orgId, eventId, "checkout_stale_ignored", {
      subId,
      created: eventCreated,
      primeraLicenciaEmitida: emitida,
    });
    return;
  }
  // El plan, OTRA VEZ, ahora que la fila ya está escrita. `ensureOrg` lo puso
  // antes (tiene que crear la org antes que la fila), y en ese hueco el corte de
  // OTRA suscripción de la org que se cancela a la vez pudo escribir `free` sin
  // ver todavía esta fila. Escrito después de la fila, como hacen el `updated` y
  // `invoice.paid`, si el corte no la ve en su última lectura esto cae después
  // y prevalece (ver `otrasSuscripcionesVivas`).
  await setOrgPlan(admin, orgId, "pro");
  const issued = await issueLicense(admin, {
    orgId,
    seats: f.quantity,
    periodEndUnix: f.periodEnd ?? fallbackVencimientoUnix(nowUnix()),
    subscriptionId: subRowId,
  });
  await audit(admin, orgId, eventId, "checkout", { subId, seats: f.quantity, jti: issued.jti });
}

async function handleSubUpsert(
  admin: Admin,
  stripe: Stripe,
  fotoDelEvento: Stripe.Subscription,
  eventId: string,
  isUpdate: boolean,
  eventCreated: number,
) {
  // LA SUSCRIPCIÓN FRESCA, no la foto del evento (A2-17). Una compra con tarjeta
  // manda varios avisos en el MISMO segundo y Stripe no garantiza el orden; el de
  // `created` lleva la foto del momento de crear, que puede decir `incomplete`.
  // A igual instante la guardia de orden deja escribir, así que si ese aviso se
  // procesaba el último dejaba la fila `incomplete` y la org `free` a quien ya
  // había pagado. Con la lectura fresca, como ya hacen el checkout e
  // `invoice.paid`, lo que se guarda es lo que Stripe tiene AHORA. Si no se puede
  // leer, lanza: 503 y Stripe reintenta.
  //
  // Salvo `canceled`: la cancelación la resuelve SOLO `customer.subscription.deleted`
  // (revoca y devuelve a Medir). Si aquí se escribiera `canceled`, el `deleted` del
  // mismo segundo encontraría la fila ya cancelada, la guardia lo frenaría
  // (`canceled` es pegajoso a igual instante) y no revocaría nada. En ese caso se
  // aplica la foto del evento, como siempre, y el `deleted` hace su trabajo.
  const fresca = await stripe.subscriptions.retrieve(fotoDelEvento.id);
  const sub = fresca.status === "canceled" ? fotoDelEvento : fresca;
  const f = subFacts(sub);
  if (!f.orgId) {
    // Se responde 200, asi que Stripe NO reintenta y el evento queda marcado como
    // visto: el desajuste es PERMANENTE. Quien acaba de subir de 5 a 20 asientos
    // ya paga 20 en Stripe y su licencia firmada sigue diciendo 5.
    await alertar({
      nivel: "critico",
      asunto: "Cambio de suscripcion SIN org_id: ni asientos ni periodo se han aplicado",
      detalle: { subId: sub.id, status: sub.status, seats: f.quantity, eventId, esActualizacion: isUpdate },
      // Por suscripción: su dueño puede cambiar de asientos en el portal cuantas veces quiera.
      limite: { clave: `stripe-webhook:sub-sin-org:${sub.id}` },
    });
    return;
  }
  // Si este evento BAJARÍA el plan, primera lectura de «¿otra viva?» ANTES de
  // escribir nada (ver `otrasSuscripcionesVivas`): un fallo aquí es un 503 limpio.
  const bajaria = planForStatus(sub.status) !== "pro";
  if (bajaria) await otrasSuscripcionesVivas(admin, f.orgId, sub.id);
  const { id: subRowId, stale } = await upsertSub(admin, sub, f.orgId, eventCreated);
  // Evento fuera de orden: la fila ya refleja uno más nuevo. NO se toca el plan ni
  // se reemite — aplicarlo des-cancelaría la org o revertiría un cambio de asientos.
  if (stale) {
    await audit(admin, f.orgId, eventId, "sub_upsert_stale_ignored", { status: sub.status, created: eventCreated });
    return;
  }
  const active = sub.status === "active" || sub.status === "trialing";
  if (!bajaria) {
    // La subida, igual que siempre: esta suscripción está viva.
    await setOrgPlan(admin, f.orgId, "pro");
  } else {
    // La BAJADA solo si no queda otra suscripción viva en la org. Un `updated`
    // del Pro viejo (`unpaid`, o un aviso tardío) no puede dejar en `free` a la
    // org que ya paga Team. Esta rama no revoca ni re-emite nada: con un estado
    // sin plan, ni la red de la primera licencia ni la re-emisión de abajo entran.
    // Se lee SIEMPRE después de escribir la fila propia: dos bajadas simultáneas
    // no pueden protegerse la una a la otra, y una suscripción que se activa
    // mientras tanto (la primera lectura aún no la veía) sí cuenta. Y el plan que
    // sale de esa lectura se CONFIRMA después de escribirlo (`planDeLaBajada`):
    // si otra se activa justo después de la lectura, su `pro` podría caer antes
    // que este `free`.
    const otrasVivasAlEscribir = await otrasSuscripcionesVivas(admin, f.orgId, sub.id);
    const otrasVivas = await planDeLaBajada(admin, f.orgId, sub.id, otrasVivasAlEscribir);
    if (otrasVivas.length > 0) {
      const resumen = resumenDeVivas(otrasVivas);
      await audit(admin, f.orgId, eventId, "sub_upsert_otra_viva", {
        subId: sub.id,
        status: sub.status,
        otrasVivas: resumen,
        ...(otrasVivasAlEscribir.length === 0 ? { carrera: true } : {}),
      });
      // Se avisa, no solo se audita: una fila que se quedó viva por error (un
      // `deleted` perdido o descartado) bloquearía la bajada para siempre, y en
      // `billing_audit` no lo vería nadie.
      await alertar({
        nivel: "aviso",
        asunto: "Suscripción sin plan que NO baja la org porque tiene otra viva",
        detalle: { orgId: f.orgId, subId: sub.id, status: sub.status, eventId, otrasVivas: resumen },
      });
    }
  }

  // Red de seguridad de la primera licencia. Este es el handler que ve la
  // transición `incomplete -> active` de un pago asíncrono (SEPA), que es justo
  // cuando el checkout ya decidió no emitir. Si acaba de emitirla, lleva los
  // asientos correctos y no hay nada más que hacer.
  if (
    planForStatus(sub.status) === "pro" &&
    (await ensurePrimeraLicencia(admin, f.orgId, f, subRowId, eventId, `sub_${sub.status}`))
  ) {
    return;
  }

  // SE RE-EMITE CUANDO LA LICENCIA DEJA DE REFLEJAR LO PAGADO, no solo cuando
  // cambian los asientos. La condición anterior (`f.quantity !== cur.seats`) tenía
  // un agujero de dinero: un cliente que pasa de mensual a anual con los MISMOS
  // asientos no cambia la cantidad, así que nadie re-emitía y su licencia
  // conservaba la caducidad mensual — pagaba doce meses y el SDK se le paraba
  // hacia el día 51. (`handleInvoicePaid` tampoco lo cubre: ignora toda factura
  // que no sea `subscription_cycle`.) Ver `motivoDeReemision`.
  //
  // Se compara contra la CURRENT LICENSE, no contra la fila de la suscripción que
  // acabamos de sobrescribir, para que un reintento tras una emisión fallida
  // vuelva a intentarlo. Y NUNCA se revoca al cambiar: se supersede, así la flota
  // en marcha sigue funcionando hasta que recoja la nueva.
  const cur = isUpdate && active ? await currentPaidLicense(admin, f.orgId) : null;
  const motivo = motivoDeReemision({
    asientosNuevos: f.quantity,
    finDePeriodoUnix: f.periodEnd,
    licencia: cur,
  });
  if (cur && motivo) {
    await supersedeLicense(admin, cur.jti);
    const issued = await issueLicense(admin, {
      orgId: f.orgId,
      seats: f.quantity,
      periodEndUnix: f.periodEnd ?? fallbackVencimientoUnix(nowUnix()),
      subscriptionId: subRowId,
    });
    await audit(admin, f.orgId, eventId, "reissue", {
      motivo,
      from: cur.seats,
      to: f.quantity,
      caducidadAnterior: cur.expiresAt,
      jti: issued.jti,
    });
  } else {
    await audit(admin, f.orgId, eventId, "sub_upsert", { status: sub.status, seats: f.quantity });
  }
}

async function handleSubDeleted(admin: Admin, sub: Stripe.Subscription, eventId: string, eventCreated: number) {
  const f = subFacts(sub);
  if (!f.orgId) {
    // Mudo hasta ahora. Aqui el error va en la direccion contraria a los otros
    // dos —nadie se queda sin producto— pero seguimos sirviendo a quien ya no
    // paga, y sin rastro de que ha pasado.
    await alertar({
      nivel: "aviso",
      asunto: "Cancelacion SIN org_id: no se ha revocado ninguna licencia",
      detalle: { subId: sub.id, eventId },
    });
    return;
  }
  // Primera lectura de «¿otra viva?» ANTES de escribir la fila: si falla, 503 con
  // nada escrito y el reintento de Stripe entra limpio. Leída solo después, el
  // reintento encontraría la fila ya `canceled` a este instante y llegaría
  // `stale`: nadie revocaría nunca (ver `otrasSuscripcionesVivas`).
  await otrasSuscripcionesVivas(admin, f.orgId, sub.id);
  const { id: subRowId, stale } = await upsertSub(admin, sub, f.orgId, eventCreated);
  // Un `deleted` viejo que reentra tras un evento más nuevo no debe revocar: la
  // suscripción podría haberse recreado. La guardia de orden lo frena.
  //
  // SALVO que la fila ya esté `canceled` con ESTE MISMO instante: es este mismo
  // `deleted`, que ya escribió y falló después (503), y si se descartara el corte
  // no se haría nunca. Se vuelve a evaluar entero (ver `cancelacionYaEscrita`).
  if (stale) {
    if (!(await cancelacionYaEscrita(admin, sub.id, eventCreated))) {
      await audit(admin, f.orgId, eventId, "sub_deleted_stale_ignored", { subId: sub.id, created: eventCreated });
      return;
    }
    await audit(admin, f.orgId, eventId, "sub_deleted_reevaluado", { subId: sub.id, created: eventCreated });
  }
  // OTRA SUSCRIPCIÓN VIVA EN LA ORG: se cancela ESTA (su fila ya quedó `canceled`
  // arriba), pero la org sigue pagando por la otra. Ni plan `free`, ni corte de
  // todas las licencias de la org (se llevaría la de la que paga), ni vuelta a
  // Medir (una Medir nueva sería la licencia MÁS NUEVA y /api/license/current la
  // entregaría en lugar de la de pago).
  //
  // Lo que SÍ se corta: las licencias de ESTA suscripción. Si se quedaran vivas,
  // la de la cancelada —si es la más nueva— seguiría siendo la que entrega
  // /api/license/current (un Team de 10 cancelado sirviendo 10 asientos a quien
  // ya solo paga un Pro de 3), y el barrido de impago, que mira la licencia de
  // toda la org, no degradaría a la superviviente. Y si con eso la org se queda
  // sin licencia de pago, se emite la de la superviviente
  // (`sostenerALaSuperviviente`, que además confirma).
  //
  // Se lee SIEMPRE después de escribir esta fila: si las dos se cancelan a la
  // vez, cada una vería antes a la otra viva y ninguna cortaría; y si otra se
  // activa mientras tanto (la primera lectura aún no la veía), el corte no debe
  // llevarse a la org que acaba de pagar.
  //
  // Las candidatas del corte se eligen ANTES de esa lectura: así el corte no se
  // lleva la licencia que emita una suscripción que se activa mientras tanto
  // (`licenciasDePagoVivas`, con lo que eso garantiza y lo que no).
  const candidatas = await licenciasDePagoVivas(admin, f.orgId);
  const otrasVivas = await otrasSuscripcionesVivas(admin, f.orgId, sub.id);
  if (otrasVivas.length > 0) {
    const revocadas = subRowId
      ? await revocarLicenciasDeLaSuscripcion(admin, f.orgId, subRowId, "subscription canceled")
      : [];
    const sostenida = await sostenerALaSuperviviente(
      admin,
      f.orgId,
      sub.id,
      otrasVivas,
      eventId,
      "superviviente_de_cancelacion",
    );
    const resumen = resumenDeVivas(otrasVivas);
    const licencia = resumenDeLaLicencia(sostenida);
    await audit(admin, f.orgId, eventId, "sub_deleted_otra_viva", {
      subId: sub.id,
      otrasVivas: resumen,
      revokedJtis: revocadas,
      ...licencia,
    });
    // Se avisa, no solo se audita: una fila que se quedó viva por error (un
    // `deleted` perdido o descartado) evitaría para siempre el corte de la org.
    await alertar({
      nivel: "aviso",
      asunto: "Cancelada una suscripción de una org con otra viva: solo se corta lo de la cancelada",
      detalle: {
        orgId: f.orgId,
        subId: sub.id,
        eventId,
        otrasVivas: resumen,
        revokedJtis: revocadas,
        ...licencia,
        ...(subRowId ? {} : { sinFilaPropia: true }),
      },
    });
    return;
  }
  await setOrgPlan(admin, f.orgId, "free");
  // Revoke EVERY live PAID token (re-issues leave superseded predecessors
  // unrevoked), not just the newest — else a canceled org keeps PRO on an older
  // license. A live free «Measure» license is kept: the org goes back to it.
  // Solo las CANDIDATAS, elegidas antes de la lectura que ha decidido el corte
  // (una licencia emitida después es de una suscripción que se acaba de activar),
  // Y TODAS las de ESTA suscripción, sean o no candidatas: un `updated`, un
  // checkout o un `invoice.paid` de la cancelada que escribió su fila antes que
  // este `deleted` y re-emite justo después de elegirlas no deja viva una
  // licencia de pago de una suscripción cancelada (la lectura 3 no la limpiaría:
  // excluye la propia suscripción).
  const revoked = await revokeAllLicenses(admin, f.orgId, "subscription canceled", {
    conservarMedir: true,
    soloEstas: candidatas,
    tambienLasDe: subRowId,
  });
  // LA VUELTA A MEDIR (decisión del dueño, 2026-09-29): tras cortar lo pagado, la
  // org sigue viendo lo que habría ahorrado. DESPUÉS de revocar (la Medir nueva
  // es la más nueva, la que entrega /api/license/current). Un fallo aquí NO
  // deshace la cancelación ni pide reintento a Stripe: se alerta y la org puede
  // reclamarla desde el panel (/api/license/measure).
  const medir = await volverAMedirSinRomper(admin, f.orgId, "cancelacion");
  // LA CONFIRMACIÓN, después de cortar (la lectura 3 de `otrasSuscripcionesVivas`).
  // Si otra suscripción se activó justo después de la lectura de arriba, su
  // manejador pudo escribir `pro` y emitir su licencia ANTES de este `free` y de
  // esta Medir: se restaura el plan `pro` y, si la Medir del corte tapa a su
  // licencia (la más nueva es la que se entrega), se revoca la Medir; si la
  // superviviente se ha quedado sin licencia de pago, se le emite
  // (`sostenerALaSuperviviente`).
  const vivasTrasCortar = await otrasSuscripcionesVivas(admin, f.orgId, sub.id);
  if (vivasTrasCortar.length === 0) {
    await audit(admin, f.orgId, eventId, "sub_deleted", { subId: sub.id, revokedJtis: revoked, medir });
    return;
  }
  const sostenida = await sostenerALaSuperviviente(
    admin,
    f.orgId,
    sub.id,
    vivasTrasCortar,
    eventId,
    "superviviente_tras_carrera",
  );
  const resumen = resumenDeVivas(vivasTrasCortar);
  const detalle = {
    subId: sub.id,
    otrasVivas: resumen,
    revokedJtis: revoked,
    medir,
    ...resumenDeLaLicencia(sostenida),
    otrasVivasAlConfirmar: resumenDeVivas(sostenida.vivasAlConfirmar),
  };
  await audit(admin, f.orgId, eventId, "sub_deleted_carrera", detalle);
  await alertar({
    nivel: "aviso",
    asunto: "Cancelación cruzada con la activación de otra suscripción de la org: se restaura su plan y su licencia",
    detalle: { orgId: f.orgId, eventId, ...detalle },
  });
}

/** `volverAMedir` sin que su fallo tumbe el corte de lo pagado: alerta y sigue. */
async function volverAMedirSinRomper(admin: Admin, orgId: string, via: string): Promise<VueltaAMedir | { resultado: "fallo" }> {
  try {
    return await volverAMedir(admin, orgId);
  } catch (err) {
    await alertar({
      nivel: "aviso",
      asunto: "La org ha dejado de pagar y NO se le ha podido emitir la licencia Medir",
      detalle: { orgId, via, motivo: err instanceof Error ? err.message : String(err) },
    });
    return { resultado: "fallo" };
  }
}

/**
 * El ciclo de vida del cargo de comisión (bvsala.cargos). A diferencia de la
 * suscripción de asientos, aquí NO hay licencia que emitir ni plan que tocar:
 * solo el estado del cobro. Un fallo de pago alerta — la comisión es dinero ya
 * ganado por el cliente (su ahorro), y un impago aquí es rarísimo y grave.
 */
async function handleComisionResuelta(
  admin: Admin,
  invoice: Stripe.Invoice,
  eventId: string,
  estado: "pagado" | "fallido",
) {
  const orgId = invoice.metadata?.["bvsala_org_id"] ?? null;
  const periodo = invoice.metadata?.["bvsala_periodo"] ?? null;
  if (!orgId || !periodo) {
    await alertar({
      nivel: "aviso",
      asunto: "Factura de comisión sin (org, período) en metadata",
      detalle: { invoiceId: invoice.id, eventId, estado },
    });
    return;
  }
  // GUARDIA DE ORDEN: `pagado` es PEGAJOSO. Stripe reentrega eventos durante días
  // y sin orden, así que un `payment_failed` reentregado tarde puede llegar
  // DESPUÉS de un `invoice.paid` ya aplicado; sin esta verja pisaría `pagado` con
  // `fallido` y dispararía una alerta crítica de cobro fallido por un cargo que
  // SÍ se cobró. Una factura pagada es terminal para ese cobro (un retry que
  // prospera emite `paid`), así que `pagado` gana: el `fallido` solo se aplica si
  // el cargo no está ya pagado. El `paid` se aplica siempre.
  let q = admin
    .from("cargos")
    .update({ estado, detalle: { eventId, invoiceId: invoice.id }, actualizado_en: new Date().toISOString() })
    .eq("org_id", orgId)
    .eq("periodo", periodo);
  if (estado === "fallido") q = q.neq("estado", "pagado");
  // `.select()` para saber si el update REALMENTE se aplicó: un `fallido`
  // frenado por la verja (el cargo ya estaba pagado) devuelve 0 filas, y en ese
  // caso NO se alerta de cobro fallido — lo estaría por un cobro que sí entró.
  const { data, error } = await q.select("org_id");
  if (error) {
    await alertar({
      nivel: "critico",
      asunto: "El estado del cargo de comisión no se pudo actualizar",
      detalle: { orgId, periodo, estado, invoiceId: invoice.id, motivo: error.message },
    });
    return;
  }
  const aplicado = ((data ?? []) as unknown[]).length > 0;
  const decision = decisionDeComision(estado, aplicado);
  if (decision.alertarFallo) {
    await alertar({
      nivel: "critico",
      asunto: "Cobro de la comisión FALLIDO",
      detalle: { orgId, periodo, invoiceId: invoice.id },
      // Por factura: quien la paga puede reintentar con la misma tarjeta mala cuantas veces quiera.
      limite: { clave: `stripe-webhook:comision-fallida:${invoice.id}` },
    });
  }
  await audit(admin, orgId, eventId, decision.auditKind, { periodo, invoiceId: invoice.id });
}

async function handleInvoicePaid(admin: Admin, stripe: Stripe, invoice: Stripe.Invoice, eventId: string, eventCreated: number) {
  const subId = invoiceSubId(invoice);
  if (!subId) return;
  const sub = await stripe.subscriptions.retrieve(subId);
  const f = subFacts(sub);
  if (!f.orgId) {
    // ERA UN `return` MUDO: ni log, ni auditoría, ni nada. Y es el peor sitio
    // donde callar, porque `invoice.paid` es el ÚNICO camino que re-emite la
    // licencia con el periodo nuevo: si se sale por aquí, el cliente PAGA el mes
    // siguiente y su token conserva la caducidad del anterior. Se responde 200,
    // así que Stripe no reintenta y ningún otro handler lo recoge — el SDK se le
    // para al agotar la gracia, semanas después, sin que nadie lo haya visto.
    await alertar({
      nivel: "critico",
      asunto: "Renovación cobrada SIN org_id: la licencia NO se ha re-emitido",
      detalle: { subId, invoiceId: invoice.id, eventId, billingReason: invoice.billing_reason },
      // Por suscripción: el arreglo (ponerle su org_id) es uno, por muchas facturas que genere.
      limite: { clave: `stripe-webhook:cobro-sin-org:${subId}` },
    });
    return;
  }
  const { id: subRowId } = await upsertSub(admin, sub, f.orgId, eventCreated);
  // `invoice.paid` retrieve() la suscripción FRESCA de Stripe, así que no reabre
  // una cancelada por un snapshot viejo: solo pasa a pro si de verdad está activa.
  // Y si no lo está, sale SIN tocar el plan ni las licencias: con varias
  // suscripciones en la org, la factura de la vieja no puede bajar a nadie.
  if (planForStatus(sub.status) !== "pro") {
    await audit(admin, f.orgId, eventId, "invoice_paid_not_active", { subId, status: sub.status });
    return;
  }
  await setOrgPlan(admin, f.orgId, "pro");

  // Un cobro de verdad LEVANTA la exención que puso una compra a 0 € (#273 solo
  // lo hacía en un checkout NUEVO; un probador que pasa a pagar no vuelve por
  // checkout: su cupón caduca y la siguiente renovación se cobra por aquí). Las
  // cortesías puestas a mano (otra nota) se respetan. Una factura a 0 € (cupón
  // vivo) no toca nada.
  if ((invoice.amount_paid ?? 0) > 0) {
    const { error: errLevantar } = await admin
      .from("organizations")
      .update({ comision_exenta: false, exencion_nota: null })
      .eq("id", f.orgId)
      .like("exencion_nota", "compra a 0 €%");
    if (errLevantar) console.error("[stripe/webhook] no se pudo levantar la exención en invoice.paid:", errLevantar);
  }

  // La primera factura (`subscription_create`) no renueva nada, así que no
  // supersede ni re-emite. Pero SÍ es la confirmación de cobro de un pago
  // asíncrono, y para entonces el checkout puede haber decidido no emitir por
  // `incomplete`: la red de seguridad cubre ese caso y no hace nada si ya hay
  // licencia. Antes esta rama salía en la primera línea del handler y ese
  // camino no lo recogía nadie.
  if (invoice.billing_reason !== "subscription_cycle") {
    const emitida = await ensurePrimeraLicencia(
      admin, f.orgId, f, subRowId, eventId, `invoice_${invoice.billing_reason ?? "sin_motivo"}`,
    );
    if (!emitida) {
      await audit(admin, f.orgId, eventId, "invoice_paid_no_cycle", { subId, reason: invoice.billing_reason });
    }
    return;
  }

  const oldJti = await currentPaidLicenseJti(admin, f.orgId);
  if (oldJti) await supersedeLicense(admin, oldJti);
  const invId = typeof invoice.id === "string" ? invoice.id : null;
  const issued = await issueLicense(admin, {
    orgId: f.orgId,
    seats: f.quantity,
    periodEndUnix: f.periodEnd ?? fallbackVencimientoUnix(nowUnix()),
    subscriptionId: subRowId,
    stripeInvoiceId: invId,
  });
  await audit(admin, f.orgId, eventId, "invoice_paid", { subId, jti: issued.jti });
}

async function handleInvoiceFailed(admin: Admin, invoice: Stripe.Invoice, eventId: string, eventCreated: number) {
  const subId = invoiceSubId(invoice);
  if (!subId) return;
  // past_due + sello; NO se revoca. La gracia la cuenta el barrido diario
  // `/api/cron/dunning` (apps/web/vercel.json), que degrada el plan solo a los
  // que la han pasado. Ese cron NO existía cuando este comentario lo prometía:
  // `past_due_since` se sellaba aquí y no se leía en ningún sitio, así que una
  // org en impago conservaba "pro" indefinidamente y el panel se lo pintaba con
  // toda normalidad. Los días de gracia salen de `lib/billing/gracia.ts`.
  // `error` SE MIRA: sin esto, la base caída era «no hay fila» y el impago se
  // perdía con un 200 (el `return` de abajo). Ahora lanza → 503 → Stripe reintenta.
  const { data, error: errLectura } = await admin
    .from("subscriptions")
    .select("id, org_id, status, last_event_at, past_due_since")
    .eq("stripe_subscription_id", subId)
    .maybeSingle();
  if (errLectura) throw falloDeLaBase("invoice.payment_failed: lectura de subscriptions", errLectura);
  const row = data as {
    id?: string;
    org_id?: string;
    status?: string | null;
    last_event_at?: string | null;
    past_due_since?: string | null;
  } | null;
  if (!row?.id) return;
  // Este handler era el ÚNICO que escribía estado sin la guardia de orden: un
  // `payment_failed` reentregado tras el `deleted` resucitaba la fila a
  // `past_due` y reabría ingest y reconcile de una org cancelada (hallazgo VIVO
  // de la re-verificación del 02-09). `canceled` es terminal para esa
  // suscripción; la regla vive en puedeAplicarImpago (primera línea, en
  // memoria) y en el WHERE del UPDATE (segunda línea, contra la ráfaga).
  if (!puedeAplicarImpago(row.status ?? null, row.last_event_at ?? null, eventCreated)) {
    await audit(admin, row.org_id ?? null, eventId, "invoice_failed_ignorado", {
      subId,
      status: row.status ?? null,
      created: eventCreated,
    });
    return;
  }
  const { data: escrito, error: errEscritura } = await admin
    .from("subscriptions")
    .update({
      status: "past_due",
      past_due_since: row.past_due_since ?? new Date().toISOString(),
      last_event_at: iso(eventCreated),
      updated_at: new Date().toISOString(),
    })
    .eq("id", row.id)
    .neq("status", "canceled")
    .or(condicionEscritura(iso(eventCreated)!))
    .select("id");
  // Un UPDATE que FALLA no es una «carrera» perdida: sin esto se auditaba como
  // `invoice_failed_ignorado` y el impago no se sellaba nunca. Lanza → 503.
  if (errEscritura) throw falloDeLaBase("invoice.payment_failed: escritura de past_due", errEscritura);
  const aplicado = ((escrito ?? []) as { id?: string }[]).length > 0;
  await audit(admin, row.org_id ?? null, eventId, aplicado ? "invoice_failed" : "invoice_failed_ignorado", {
    subId,
    ...(aplicado ? {} : { status: "carrera", created: eventCreated }),
  });
}

// ---------------------------------------------------------------------------

/**
 * De qué producto es este evento. Se resuelve SIEMPRE desde el objeto
 * Subscription: sus items llevan un `price` completo en todas las versiones del
 * SDK, mientras que las líneas de factura no (`invoice.lines.data[*].price` no
 * existe en stripe 22.x — es `pricing.price_details.price`).
 */
async function atribuirEvento(stripe: Stripe, event: Stripe.Event): Promise<Atribucion> {
  let sub: Stripe.Subscription | null = null;
  try {
    switch (event.type) {
      case "customer.subscription.created":
      case "customer.subscription.updated":
      case "customer.subscription.deleted":
        sub = event.data.object as Stripe.Subscription;
        break;
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded": {
        const ses = event.data.object as Stripe.Checkout.Session;
        const id = typeof ses.subscription === "string" ? ses.subscription : ses.subscription?.id;
        if (id) sub = await stripe.subscriptions.retrieve(id);
        break;
      }
      case "invoice.paid":
      case "invoice.payment_failed": {
        const id = invoiceSubId(event.data.object as Stripe.Invoice);
        if (id) sub = await stripe.subscriptions.retrieve(id);
        break;
      }
      default:
        return "nuestro"; // los que no manejamos caen en el `default` del switch
    }
  } catch (err) {
    // Si no se puede resolver la suscripción NO se descarta: sin señal se
    // procesa y se avisa. Descartar ante un fallo de red sería tirar un cobro.
    console.error("[stripe/webhook] no se pudo atribuir el evento:", err);
    return "sin_senal";
  }
  const item = sub?.items.data[0];
  const producto = typeof item?.price?.product === "string" ? item.price.product : item?.price?.product?.id;
  return atribuirPorPrecio(item?.price?.id ?? null, producto ?? null);
}

export async function POST(req: Request): Promise<NextResponse> {
  if (!STRIPE_SECRET_KEY || !STRIPE_WEBHOOK_SECRET) {
    // FALLO CERRADO, PERO NO MUDO (15-12-2026). Sin las dos claves no se procesa
    // NINGÚN evento: ni altas, ni renovaciones, ni cancelaciones. Stripe
    // reintenta ~3 días y después deshabilita el endpoint. Con límite: la URL es
    // pública y cualquiera puede llamarla.
    await alertar({
      nivel: "critico",
      asunto: "Webhook de Stripe SIN configurar (STRIPE_SECRET_KEY o STRIPE_WEBHOOK_SECRET): no se procesa ningún evento",
      detalle: { ruta: "/api/stripe/webhook", falta: !STRIPE_SECRET_KEY ? "STRIPE_SECRET_KEY" : "STRIPE_WEBHOOK_SECRET" },
      limite: { clave: "stripe-webhook:sin-configurar" },
    });
    return NextResponse.json({ error: "Billing webhook isn't configured." }, { status: 501 });
  }

  // SIN CABECERA DE FIRMA NO ES STRIPE (APP-01, 15-12-2026): Stripe la manda
  // siempre, también con el secreto equivocado. Es un escaneo o alguien
  // probando, no dice nada de nuestro secreto y no merece ni correo ni webhook:
  // una línea y el mismo 400. Antes cada POST anónimo mandaba un correo crítico
  // con el cupo de Resend de los correos de alta y de contraseña.
  const sig = req.headers.get("stripe-signature")?.trim();
  if (!sig) {
    console.error("[stripe/webhook] signature verification failed: no stripe-signature header");
    return NextResponse.json({ error: "invalid signature" }, { status: 400 });
  }
  const body = await req.text(); // RAW body — required for signature verification
  const stripe = getStripe();

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(body, sig, STRIPE_WEBHOOK_SECRET);
  } catch (err) {
    // Una firma suelta es un escaneo de internet y no significa nada. Un RITMO
    // sostenido significa que `STRIPE_WEBHOOK_SECRET` esta mal o se roto sin
    // redesplegar — y entonces la tuberia ENTERA esta muerta: ningun checkout
    // mina licencia, ninguna renovacion re-emite, ninguna cancelacion revoca.
    // Stripe reintenta unos tres dias y despues DESHABILITA el endpoint; pasado
    // ese plazo los eventos se pierden para siempre. De ahi que se avise aunque
    // el caso benigno sea comun: el coste de callar es toda la cartera a la vez.
    //
    // CON LÍMITE, Y MÁS LARGO QUE LOS DE AL LADO (APP-01): una firma inventada la
    // puede mandar cualquiera, todo el día. Con los 15 minutos de siempre serían
    // 96 correos al día por instancia, del cupo que comparten los correos de alta;
    // con seis horas, cuatro. El secreto mal puesto avisa a la primera igual, y
    // vuelve a avisar varias veces dentro de los tres días que reintenta Stripe.
    console.error("[stripe/webhook] signature verification failed:", err);
    await alertar({
      nivel: "critico",
      asunto: "Webhook de Stripe con firma invalida: revisa STRIPE_WEBHOOK_SECRET",
      detalle: {
        motivo: err instanceof Error ? err.message : String(err),
        comprobar: "Stripe → Webhooks → este endpoint: si hay entregas fallidas con 400, el secreto está mal; si no las hay, es alguien de fuera",
      },
      limite: { clave: "stripe-webhook:firma", ventanaMs: 6 * 3_600_000 },
    });
    return NextResponse.json({ error: "invalid signature" }, { status: 400 });
  }

  // ESCRITURAS EN PAUSA (lib/mudanza/pausa.ts): 503 sin abrir la base, y Stripe
  // reenvía el evento después (reintenta ~3 días). LO DE OTRO PRODUCTO SIGUE CON
  // SU 200: la verja de abajo no necesita la base, así que aquí va delante. Lo que
  // no se puede atribuir puede ser nuestro: 503 también, y se decide al reenviarlo.
  if (enPausa()) {
    if ((await atribuirEvento(stripe, event)) === "ajeno") {
      return NextResponse.json({ received: true, ignored: "otro producto" });
    }
    return rechazoEnPausa()!;
  }

  // Idempotency (at-least-once): skip an event we've already fully recorded, so a
  // normal Stripe redelivery is a no-op. We record AFTER the handler succeeds (see
  // below) so a crash/timeout mid-handler leaves NO record → Stripe retries →
  // reprocess. Dropping a paid checkout would be far worse than the alternative:
  // a rare CONCURRENT duplicate may process twice → at most two valid licenses,
  // and revokeAllLicenses ledgers both on cancel, so the duplicate is benign.
  //
  // DENTRO DEL `try`, Y CON `error` (15-12-2026). `createAdminClient()` estaba
  // fuera: sin la clave de servicio lanzaba y salía un 500 sin alerta. Y la
  // lectura miraba solo `data`: supabase-js no lanza, así que con la base caída
  // el evento seguía adelante sin saber si ya se había procesado, y el `catch`
  // de abajo no saltaba nunca. Ahora los dos caen aquí: 503 (Stripe reintenta)
  // y alerta crítica, con límite porque en una caída llegan en ráfaga.
  let admin: Admin;
  try {
    admin = createAdminClient();
    const { data: seen, error: errVisto } = await admin
      .from("stripe_events")
      .select("id")
      .eq("id", event.id)
      .maybeSingle();
    if (errVisto) throw falloDeLaBase("stripe_events: comprobación de duplicados", errVisto);
    if (seen) return NextResponse.json({ received: true, duplicate: true });
  } catch (err) {
    const motivo = err instanceof Error ? err.message : String(err);
    console.error("[stripe/webhook] idempotency check failed:", motivo);
    await alertar({
      nivel: "critico",
      asunto: "Webhook de Stripe: la base no contesta, los eventos NO se procesan (Stripe reintentará)",
      detalle: { eventId: event.id, tipo: event.type, motivo },
      limite: { clave: "stripe-webhook:base" },
    });
    return NextResponse.json({ error: "store unavailable" }, { status: 503 });
  }

  // ───────────────────────────────────────────────────────────────────────────
  // LA VERJA DE PRODUCTO. BV-SALA y BV-PRGA comparten la MISMA cuenta de Stripe,
  // y Stripe entrega por TIPO de evento, no por producto: este endpoint recibe
  // también los del otro. Los dos usan la clave `metadata.org_id`, con uuids de
  // esquemas distintos, así que un evento ajeno llegaba hasta el insert y la
  // clave ajena contra `bvsala.organizations` lo reventaba → 503 → Stripe
  // reintenta durante ~3 días y después DESHABILITA el endpoint. Ahí se cae el
  // cobro entero, y sin dar la cara.
  //
  // ⚠️ UN EVENTO DESCARTADO NO SE REGISTRA EN `stripe_events`, Y ESO ES EL PUNTO.
  // La comprobación de duplicados de más arriba corta ANTES del manejador, así
  // que un evento registrado ya no se puede reprocesar ni reenviándolo desde
  // Stripe. Si algún día esta regla se equivoca y descarta algo NUESTRO, no
  // registrarlo es lo único que deja el error reparable: se corrige la regla, se
  // reenvía el evento y se procesa. Registrarlo lo haría irreversible.
  const veredicto = await atribuirEvento(stripe, event);
  if (veredicto === "ajeno") {
    // 200 para que Stripe deje de reintentar. Sin alerta: las ventas del otro
    // producto son constantes y esto sería una alarma diaria que enseñaría a
    // ignorar el canal.
    return NextResponse.json({ received: true, ignored: "otro producto" });
  }
  if (veredicto === "sin_senal") {
    // NO se descarta: se procesa Y se avisa. Aquí puede haber un evento NUESTRO
    // con el catálogo mal configurado o el metadato roto, y ése es justo el fallo
    // que no se puede silenciar.
    await alertar({
      nivel: "aviso",
      asunto: "Evento de Stripe que no se ha podido atribuir: se procesa igual",
      detalle: { eventId: event.id, tipo: event.type },
    });
  }

  try {
    switch (event.type) {
      // `async_payment_succeeded` es la liquidación de un pago diferido (SEPA, y
      // el checkout no fija `payment_method_types`, así que en EUR/España es un
      // camino normal). Lleva el mismo objeto de sesión y handleCheckout ya hace
      // `retrieve` fresco, de modo que ahora sí llega a emitir cuando el adeudo
      // se confirma días después.
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded":
        await handleCheckout(admin, stripe, event.data.object as Stripe.Checkout.Session, event.id, event.created);
        break;
      case "customer.subscription.created":
        await handleSubUpsert(admin, stripe, event.data.object as Stripe.Subscription, event.id, false, event.created);
        break;
      case "customer.subscription.updated":
        await handleSubUpsert(admin, stripe, event.data.object as Stripe.Subscription, event.id, true, event.created);
        break;
      case "customer.subscription.deleted":
        await handleSubDeleted(admin, event.data.object as Stripe.Subscription, event.id, event.created);
        break;
      case "invoice.paid": {
        const inv = event.data.object as Stripe.Invoice;
        // Las facturas de la COMISIÓN no llevan suscripción: sin esta rama caían
        // en el `return` mudo de subId nulo y el cargo se quedaba en "facturado"
        // para siempre, pagado o no.
        if (esFacturaDeComision(inv.metadata)) await handleComisionResuelta(admin, inv, event.id, "pagado");
        else await handleInvoicePaid(admin, stripe, inv, event.id, event.created);
        break;
      }
      case "invoice.payment_failed": {
        const inv = event.data.object as Stripe.Invoice;
        if (esFacturaDeComision(inv.metadata)) await handleComisionResuelta(admin, inv, event.id, "fallido");
        else await handleInvoiceFailed(admin, inv, event.id, event.created);
        break;
      }
      default:
        break; // ignore other event types
    }
  } catch (err) {
    console.error(`[stripe/webhook] handler failed for ${event.type}:`, err);
    // Stripe reintenta ~3 días y luego DESHABILITA el endpoint; hasta hoy este
    // 503 solo dejaba una línea en el log. Un manejador que falla es un cobro
    // sin licencia, una renovación sin token o una cancelación sin revocar.
    //
    // CON LÍMITE, POR TIPO DE EVENTO (15-12-2026). Desde que la base caída
    // también llega aquí (revokeAllLicenses y handleInvoiceFailed lanzan), una
    // base que falla a medias —la lectura de duplicados pasa y la siguiente
    // no— haría que CADA evento y CADA reintento de Stripe mandara su correo
    // crítico. Una vez por tipo y ventana basta: el registro de arriba sale
    // siempre, y un tipo distinto que falle avisa por su cuenta.
    await alertar({
      nivel: "critico",
      asunto: `El webhook de Stripe falló al procesar ${event.type}`,
      detalle: { eventId: event.id, tipo: event.type, motivo: err instanceof Error ? err.message : String(err) },
      limite: { clave: `stripe-webhook:handler:${event.type}` },
    });
    return NextResponse.json({ error: "handler failed" }, { status: 503 });
  }

  // Record ONLY after success: a failed/crashed handler stays unrecorded and is
  // retried by Stripe; a normal redelivery is deduped by the check above.
  // El evento YA se procesó: el 200 se mantiene pase lo que pase aquí. Un
  // duplicado concurrente (23505) es benigno (dup licenses are revoked on
  // cancel). Cualquier otro error se registra y avisa: sin la fila, una
  // reentrega lo reprocesaría (los handlers son idempotentes, así que no rompe
  // nada, pero no se traga en silencio).
  try {
    const { error: errApunte } = await admin.from("stripe_events").insert({ id: event.id, type: event.type });
    if (errApunte && errApunte.code !== "23505") throw falloDeLaBase("stripe_events: apunte del evento", errApunte);
  } catch (err) {
    const motivo = err instanceof Error ? err.message : String(err);
    console.error("[stripe/webhook] no se pudo apuntar el evento procesado:", motivo);
    await alertar({
      nivel: "aviso",
      asunto: "Webhook de Stripe: evento procesado pero sin apuntar en stripe_events (una reentrega lo reprocesará)",
      detalle: { eventId: event.id, tipo: event.type, motivo },
      limite: { clave: "stripe-webhook:apunte" },
    });
  }
  return NextResponse.json({ received: true });
}
