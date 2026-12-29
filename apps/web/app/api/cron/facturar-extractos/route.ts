import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import type Stripe from "stripe";

import { rechazoEnPausa } from "@/lib/api/pausa";
import {
  claveIdempotencia,
  decidirCargo,
  descripcionDeLinea,
  ensayoDeCargo,
  medioDePagoParaLaFactura,
  metadataDeFactura,
  type EnsayoDeCargo,
  type ExtractoFacturable,
  type FuentesDeMedioDePago,
  type MedioDePago,
} from "@/lib/billing/facturacion";
import { alertar } from "@/lib/observabilidad/alerta";
import { getStripe } from "@/lib/stripe/client";
import { billingConfigured, preciosSinComision, STRIPE_PRICE_ID_MONTHLY, STRIPE_PRICE_ID_YEARLY } from "@/lib/stripe/env";
import {
  COLUMNAS_DE_LA_TERCERA_VERJA,
  idsConComision,
  idsSinComision,
  orgsExentasPorMedir,
  orgsSinComisionPorPlan,
  tuvoComisionEnElPeriodo,
  ESTADOS_CON_PLAN,
  type LicenciaMedirDeOrg,
  type SuscripcionConFinDePeriodo,
  type SuscripcionConPrecio,
  type SuscripcionDeOrg,
} from "@/lib/billing/plan-de-la-org";
import { PLAN_MEDIR } from "@/lib/license/medir";
import { createAdminClient } from "@/lib/supabase/admin";
import { leerTodo } from "@/lib/supabase/leer-todo";

/**
 * Facturación de la comisión (día 1, una hora después del cierre — ver
 * apps/web/vercel.json): convierte en factura de Stripe el `cargo_eur` de cada
 * extracto cerrado del período. La factura se GENERA desde el extracto (línea,
 * importe y metadata salen de él); Stripe pone numeración, PDF, impuestos y el
 * cobro automático. EL MEDIO DE PAGO SE PASA EXPLÍCITAMENTE (el de la
 * suscripción de asientos, si no el predeterminado del cliente): una factura
 * suelta no lo hereda de Checkout, y sin él quedaba abierta (ver
 * medioDePagoDeLaOrg y lib/billing/facturacion.ts).
 *
 * IDEMPOTENTE POR DOS CANDADOS: la fila (org, período) de bvsala.cargos —
 * quien ya la tiene no se refactura — y las claves de idempotencia de Stripe,
 * que impiden la doble factura aunque esta tabla y este proceso fallen a la
 * vez. Relanzable a mano con el mismo Bearer y `?periodo=YYYY-MM`.
 *
 * FALLA CERRADO: sin CRON_SECRET o sin Stripe configurado, 501 y no toca nada.
 * Un fallo con UNA org no bloquea a las demás: se alerta y se sigue.
 *
 * ENSAYO EN SECO (`?seco=1`, mismo Bearer): devuelve, por extracto, qué haría
 * (facturar/omitir/nada/exenta/revisar, céntimos, cliente y de dónde saldría el
 * cobro) sin crear nada en Stripe ni escribir en cargos. Solo LECTURAS de Stripe.
 * «revisar» es la tercera verja: cargo en una organización sin la modalidad con
 * comisión en el período; de verdad no se factura y se alerta.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function autorizado(req: Request): boolean {
  const secreto = process.env.CRON_SECRET;
  if (!secreto) return false;
  const cabecera = req.headers.get("authorization") ?? "";
  const presentado = cabecera.startsWith("Bearer ") ? cabecera.slice(7).trim() : "";
  if (presentado.length === 0) return false;
  return timingSafeEqual(
    createHash("sha256").update(presentado).digest(),
    createHash("sha256").update(secreto).digest(),
  );
}

/**
 * El medio de pago con el que se cobra la factura de comisión: el de la
 * suscripción de asientos (la más reciente con id de Stripe), si no el
 * predeterminado para facturas del cliente. Solo lecturas; cualquier fallo de
 * lectura cuenta como «sin medio» y el llamante lo grita.
 */
async function medioDePagoDeLaOrg(
  supabase: ReturnType<typeof createAdminClient>,
  stripe: Stripe,
  orgId: string,
  clienteStripe: string,
): Promise<MedioDePago> {
  let suscripcion: FuentesDeMedioDePago["suscripcion"] = null;
  const { data: fila } = await supabase
    .schema("bvsala")
    .from("subscriptions")
    .select("stripe_subscription_id, current_period_end")
    .eq("org_id", orgId)
    .not("stripe_subscription_id", "is", null)
    .order("current_period_end", { ascending: false, nullsFirst: false })
    .limit(1)
    .maybeSingle();
  const subId = (fila as { stripe_subscription_id?: string | null } | null)?.stripe_subscription_id ?? null;
  if (subId) {
    try {
      suscripcion = await stripe.subscriptions.retrieve(subId);
    } catch (err) {
      console.error(`[facturar-extractos] suscripción ${subId} ilegible en Stripe:`, err);
    }
  }
  let cliente: FuentesDeMedioDePago["cliente"] = null;
  try {
    const c = await stripe.customers.retrieve(clienteStripe);
    cliente = c.deleted ? null : (c as Stripe.Customer);
  } catch (err) {
    console.error(`[facturar-extractos] cliente ${clienteStripe} ilegible en Stripe:`, err);
  }
  return medioDePagoParaLaFactura({ suscripcion, cliente });
}

/** El período anterior al actual (el que cerró el cron de las 5:00). */
function periodoAnterior(ahora: Date): string {
  return new Date(Date.UTC(ahora.getUTCFullYear(), ahora.getUTCMonth() - 1, 1)).toISOString().slice(0, 7);
}

export async function GET(req: Request): Promise<NextResponse> {
  if (!process.env.CRON_SECRET) {
    // FALLO CERRADO, PERO NO SILENCIOSO (2026-09-12).
    // Con límite (15-12-2026): este aviso va ANTES de la autenticación, así que
    // sin CRON_SECRET cualquier GET anónimo —también el del vigilante— mandaría su
    // correo crítico. Una vez por ventana basta; el registro sale siempre.
    await alertar({
      nivel: "critico",
      asunto: "cron facturar-extractos no ha corrido: CRON_SECRET sin definir",
      detalle: { ruta: "/api/cron/facturar-extractos" },
      limite: { clave: "cron-facturar-extractos:sin-secreto" },
    });
    return NextResponse.json({ error: "Cron isn't configured (CRON_SECRET unset)." }, { status: 501 });
  }
  if (!autorizado(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const pausa = rechazoEnPausa();
  if (pausa) return pausa;
  if (!billingConfigured) {
    // FALLO CERRADO, PERO NO MUDO (15-12-2026): con el Bearer bueno y sin Stripe,
    // los extractos del mes NO se facturan. Solo pasa en un despliegue mal
    // configurado (los crons solo corren en producción).
    await alertar({
      nivel: "critico",
      asunto: "cron facturar-extractos no ha corrido: STRIPE_SECRET_KEY sin definir",
      detalle: { ruta: "/api/cron/facturar-extractos" },
      limite: { clave: "cron-facturar-extractos:sin-stripe" },
    });
    return NextResponse.json({ error: "Stripe isn't configured (STRIPE_SECRET_KEY unset)." }, { status: 501 });
  }

  const supabase = createAdminClient();
  const stripe = getStripe();
  const params = new URL(req.url).searchParams;
  const pedido = params.get("periodo");
  const periodo = pedido && /^\d{4}-\d{2}$/.test(pedido) ? pedido : periodoAnterior(new Date());
  const seco = params.get("seco") === "1";

  // Los extractos del período. Se leen TODOS los de cargo > 0 aunque luego se
  // omitan: la omisión con causa también se registra. PAGINADO: con >1000
  // extractos con cargo, un select a secas se dejaría orgs SIN facturar en
  // silencio (PostgREST corta a 1000). Igual para cargos, abajo.
  let extractos: ExtractoFacturable[];
  try {
    extractos = await leerTodo<ExtractoFacturable>(() =>
      supabase
        .schema("bvsala")
        .from("extractos")
        .select("org_id, periodo, es_calibracion, cargo_eur, ahorro_medido_eur, base_medida_eur, ratio")
        .eq("periodo", periodo)
        .gt("cargo_eur", 0)
        // Orden estable para la paginación por OFFSET (ver cierre-extractos).
        .order("org_id", { ascending: true }),
    );
  } catch (error) {
    console.error("[facturar-extractos] lectura de extractos falló:", error);
    await alertar({
      nivel: "critico",
      asunto: "Facturación de la comisión NO ejecutada: no se pudieron leer los extractos",
      detalle: { periodo, motivo: error instanceof Error ? error.message : String(error) },
    });
    return NextResponse.json({ error: "extractos read failed" }, { status: 500 });
  }
  if (extractos.length === 0) return NextResponse.json({ periodo, seco, facturadas: 0, omitidas: 0 });

  // El candado local: cargos ya registrados de este período.
  let yaRegistrados: { org_id: unknown }[];
  try {
    yaRegistrados = await leerTodo<{ org_id: unknown }>(() =>
      supabase
        .schema("bvsala")
        .from("cargos")
        .select("org_id")
        .eq("periodo", periodo)
        .order("org_id", { ascending: true }),
    );
  } catch (errCargos) {
    console.error("[facturar-extractos] lectura de cargos falló:", errCargos);
    await alertar({
      nivel: "critico",
      asunto: "Facturación de la comisión NO ejecutada: no se pudo leer el candado de cargos",
      detalle: { periodo, motivo: errCargos instanceof Error ? errCargos.message : String(errCargos) },
    });
    return NextResponse.json({ error: "cargos read failed" }, { status: 500 });
  }
  const conCargo = new Set(yaRegistrados.map((c) => String(c.org_id)));

  let facturadas = 0;
  let omitidas = 0;
  const fallos: string[] = [];
  const ensayo: EnsayoDeCargo[] = [];

  for (const fila of extractos) {
    const e: ExtractoFacturable = {
      org_id: String(fila.org_id),
      periodo: String(fila.periodo),
      es_calibracion: Boolean(fila.es_calibracion),
      cargo_eur: Number(fila.cargo_eur ?? 0),
      ahorro_medido_eur: Number(fila.ahorro_medido_eur ?? 0),
      base_medida_eur: Number(fila.base_medida_eur ?? 0),
      ratio: Number(fila.ratio ?? 0),
    };
    try {
      // El cliente de Stripe: el de la organización (0001). El webhook de la
      // suscripción de asientos lo mantiene; una org sin él no tiene medio de
      // pago y se registra como omitida — el panel y la alerta lo enseñan.
      const { data: org } = await supabase
        .schema("bvsala")
        .from("organizations")
        .select("stripe_customer_id, comision_exenta")
        .eq("id", e.org_id)
        .maybeSingle();
      const cliente = (org as { stripe_customer_id?: string | null } | null)?.stripe_customer_id ?? null;
      // SEGUNDA VERJA de la exención (la primera es el cargo 0 del cierre): una
      // cortesía marcada entre el cierre de las 05:00 y esta pasada de las 07:00
      // no se factura. Como la calibración, dos verjas.
      // Y la de los planes SIN comisión (Pro y Equipo): un cliente que pasó a
      // uno de ellos entre el cierre y esta pasada tampoco recibe factura.
      let sinComisionPorPlan = false;
      const precios = preciosSinComision();
      if (idsSinComision(precios).length > 0) {
        const { data: subs, error: errSubs } = await supabase
          .schema("bvsala")
          .from("subscriptions")
          .select("org_id, price_id, status")
          .eq("org_id", e.org_id)
          .in("status", [...ESTADOS_CON_PLAN]);
        // Falla CERRADA, como el resto de la verja: sin poder leer el plan no se factura.
        if (errSubs) throw new Error(`plan de ${e.org_id} ilegible: ${errSubs.message}`);
        sinComisionPorPlan = orgsSinComisionPorPlan((subs ?? []) as SuscripcionDeOrg[], precios).has(e.org_id);
      }
      // Y la de la licencia gratuita MEDIR (1.2.4): una organización con Medir y
      // sin historia de comisión NUNCA recibe factura de comisión, diga lo que
      // diga el extracto. La primera verja es el cargo 0 del cierre; esta
      // cubre un extracto cerrado antes de ese cambio o por cualquier otra vía.
      const finDelPeriodo = (() => {
        const [a, m] = e.periodo.split("-").map(Number);
        return new Date(Date.UTC(a!, m!, 1)).toISOString().slice(0, 10);
      })();
      const { data: licMedir, error: errMedir } = await supabase
        .schema("bvsala")
        .from("licenses")
        .select("org_id, issued_at")
        .eq("org_id", e.org_id)
        .eq("plan", PLAN_MEDIR);
      // Falla CERRADA, como el resto de la verja: sin poder leerlo no se factura.
      if (errMedir) throw new Error(`licencia Medir de ${e.org_id} ilegible: ${errMedir.message}`);
      let exentaPorMedir = false;
      if (((licMedir ?? []) as LicenciaMedirDeOrg[]).length > 0) {
        const { data: todas, error: errTodas } = await supabase
          .schema("bvsala")
          .from("subscriptions")
          .select("org_id, price_id")
          .eq("org_id", e.org_id);
        if (errTodas) throw new Error(`suscripciones de ${e.org_id} ilegibles: ${errTodas.message}`);
        exentaPorMedir = orgsExentasPorMedir(
          (licMedir ?? []) as LicenciaMedirDeOrg[],
          (todas ?? []) as SuscripcionConPrecio[],
          precios,
          finDelPeriodo,
        ).has(e.org_id);
      }
      if ((org as { comision_exenta?: boolean } | null)?.comision_exenta || sinComisionPorPlan || exentaPorMedir) {
        if (seco) ensayo.push(ensayoDeCargo(e, "exenta", undefined));
        else console.warn(`[facturar-extractos] ${e.org_id} ${e.periodo}: organización exenta de comisión, no se factura`);
        continue;
      }

      const decision = decidirCargo(e, cliente, conCargo.has(e.org_id));

      // TERCERA VERJA (verificación de la 1.2.4, 21-11-2026): la lista POSITIVA.
      // Las dos de arriba eximen a quien se sabe que no lleva comisión; esta solo
      // deja facturar (o registrar como omitido) a quien TUVO la modalidad con
      // comisión en el período: una suscripción con uno de SUS precios cuyo
      // período llega a este mes. Sin ella (Pro en `unpaid`, Pro cancelado el
      // día 1 de madrugada, Enterprise a mano, `price_id` nulo, ex-comisión que
      // pasó por Pro…) no hay factura ni fila en cargos: se alerta y lo revisa
      // una persona. Solo cobra MENOS que sin ella, nunca más. Ver
      // `tuvoComisionEnElPeriodo` en lib/billing/plan-de-la-org.ts.
      if (decision.accion !== "nada") {
        const preciosComision = idsConComision(STRIPE_PRICE_ID_MONTHLY, STRIPE_PRICE_ID_YEARLY, process.env.STRIPE_PRICE_IDS_EXTRA);
        let conModalidad = false;
        if (preciosComision.length > 0) {
          // Con estado, baja y último evento: una cancelada DE INMEDIATO termina
          // el día de la baja, no en el fin de ciclo que tenía pagado.
          const { data: subsCom, error: errCom } = await supabase
            .schema("bvsala")
            .from("subscriptions")
            .select(COLUMNAS_DE_LA_TERCERA_VERJA)
            .eq("org_id", e.org_id);
          // Falla CERRADA, como el resto de la verja: sin poder leerlo no se factura.
          if (errCom) throw new Error(`modalidad de ${e.org_id} ilegible: ${errCom.message}`);
          conModalidad = tuvoComisionEnElPeriodo((subsCom ?? []) as SuscripcionConFinDePeriodo[], preciosComision, e.periodo);
        }
        if (!conModalidad) {
          if (seco) ensayo.push(ensayoDeCargo(e, "sin_modalidad", undefined));
          else
            await alertar({
              nivel: "critico",
              asunto: "Extracto con cargo de comisión en una organización SIN la modalidad con comisión: no se factura, revisar",
              detalle: {
                orgId: e.org_id,
                periodo: e.periodo,
                cargoEur: e.cargo_eur,
                preciosDeComisionConfigurados: preciosComision.length,
              },
            });
          continue;
        }
      }

      if (seco) {
        const medio = decision.accion === "facturar" ? await medioDePagoDeLaOrg(supabase, stripe, e.org_id, decision.clienteStripe) : undefined;
        ensayo.push(ensayoDeCargo(e, decision, medio));
        continue;
      }
      if (decision.accion === "nada") continue;

      if (decision.accion === "omitir") {
        await supabase.schema("bvsala").from("cargos").upsert(
          {
            org_id: e.org_id,
            periodo: e.periodo,
            importe_eur: e.cargo_eur,
            estado: decision.estado,
            detalle: { motivo: decision.estado },
          },
          { onConflict: "org_id,periodo", ignoreDuplicates: true },
        );
        omitidas += 1;
        if (decision.estado === "omitido_sin_cliente") {
          // CRÍTICO (2026-09-13): un cargo con dinero que no se factura y solo
          // deja un aviso en el log es dinero que nadie va a reclamar.
          await alertar({
            nivel: "critico",
            asunto: "Cargo de comisión SIN cliente de Stripe: no se ha facturado",
            detalle: { orgId: e.org_id, periodo: e.periodo, cargoEur: e.cargo_eur },
          });
        }
        continue;
      }

      // 0) El medio de pago, explícito: una factura suelta no hereda el de
      //    Checkout. Sin ninguno se emite igual (el cliente puede pagarla desde el
      //    enlace alojado) pero se GRITA antes, no en la alerta de impago.
      const medio = await medioDePagoDeLaOrg(supabase, stripe, e.org_id, decision.clienteStripe);
      if (!medio) {
        await alertar({
          nivel: "critico",
          asunto: "Factura de comisión SIN medio de pago: quedará abierta y el cobro automático fallará",
          detalle: { orgId: e.org_id, periodo: e.periodo, cliente: decision.clienteStripe, centimos: decision.centimos },
        });
      }
      // 1) Borrador de factura con cobro automático. `pending_invoice_items_behavior:
      //    "exclude"`: SOLO lleva la línea que se le añade abajo — jamás arrastra
      //    items pendientes ajenos a este cargo.
      const factura = await stripe.invoices.create(
        {
          customer: decision.clienteStripe,
          ...(medio ? { default_payment_method: medio.id } : {}),
          currency: "eur",
          collection_method: "charge_automatically",
          auto_advance: true,
          pending_invoice_items_behavior: "exclude",
          metadata: metadataDeFactura(e),
          description: `BV-SALA savings commission — ${e.periodo}`,
        },
        { idempotencyKey: claveIdempotencia(e.org_id, e.periodo, "factura") },
      );
      // 2) La única línea, generada desde el extracto.
      await stripe.invoiceItems.create(
        {
          customer: decision.clienteStripe,
          invoice: factura.id,
          amount: decision.centimos,
          currency: "eur",
          description: descripcionDeLinea(e),
          metadata: metadataDeFactura(e),
        },
        { idempotencyKey: claveIdempotencia(e.org_id, e.periodo, "linea") },
      );
      // 3) Finalizar: Stripe numera, genera el PDF y cobra (auto_advance).
      const final = await stripe.invoices.finalizeInvoice(factura.id!);

      const { error: errInsert } = await supabase.schema("bvsala").from("cargos").upsert(
        {
          org_id: e.org_id,
          periodo: e.periodo,
          importe_eur: e.cargo_eur,
          estado: "facturado",
          stripe_invoice_id: final.id,
          // La URL alojada y el PDF van al detalle porque el panel los enlaza:
          // el cliente audita su factura desde el historial, sin pedirla a nadie.
          detalle: {
            numero: final.number ?? null,
            centimos: decision.centimos,
            hosted_invoice_url: final.hosted_invoice_url ?? null,
            invoice_pdf: final.invoice_pdf ?? null,
          },
        },
        { onConflict: "org_id,periodo", ignoreDuplicates: true },
      );
      // La factura EXISTE aunque la fila no se pudiera escribir: eso es lo que
      // hay que gritar, porque el candado local quedaría cojo (el de Stripe no).
      if (errInsert) {
        await alertar({
          nivel: "critico",
          asunto: "Factura de comisión emitida pero el cargo NO quedó registrado",
          detalle: { orgId: e.org_id, periodo: e.periodo, invoiceId: final.id, motivo: errInsert.message },
        });
      }
      facturadas += 1;
    } catch (err) {
      fallos.push(e.org_id);
      console.error(`[facturar-extractos] la org ${e.org_id} falló:`, err);
      await alertar({
        nivel: "critico",
        asunto: "La facturación de la comisión está fallando",
        detalle: { orgId: e.org_id, periodo: e.periodo, motivo: err instanceof Error ? err.message : String(err) },
      });
    }
  }

  if (seco) return NextResponse.json({ periodo, seco: true, ensayo });
  return NextResponse.json({ periodo, facturadas, omitidas, fallos: fallos.length });
}
