import { getLocale, getTranslations } from "next-intl/server";

import type { OrgContext } from "../data";
import { planConNombre } from "../plan-de-pago";
import { BillingButtons } from "./BillingButtons";
import { preciosSinComision } from "@/lib/stripe/env";
import { tarifasDeLosPlanes } from "@/lib/stripe/pricing";
import { cuotaDeLaRenovacion, terminosDeLaOferta, terminosDeLosPlanes } from "@/lib/legal/precios-publicados";
import { avisoDeAsientos, DIAS_ACTIVOS_PARA_CONTAR_ASIENTO } from "@/lib/billing/asientos";
import type { PeriodoDePago } from "@/lib/billing/planes";
import { STARTUPS, programaAprovisionado } from "@/lib/billing/startups";
import type { AjusteDeAsientosVisible } from "@/lib/billing/asientos-usados";
import { formatearPrecio } from "@/lib/format/precio";
import { puede } from "@/lib/org/permisos";
import { Notice } from "@/app/components/ui";
import { Link } from "@/i18n/navigation";
import { Avatar } from "@/vendor/affectui/avatar";
import { Badge, type BadgeTone } from "@/vendor/affectui/badge-clean";
import { UsageMeter, type UsageMeterRow } from "@/vendor/affectui/usage-meter";

/** Real account/plan — reads organizations.plan (best-effort), never hardcoded.
 *  Degrades honestly when the schema can't resolve org/seats. */
export async function AccountPlanStrip({
  email,
  ctx,
  /**
   * Asientos USADOS este mes. `null` = no se ha podido medir (que no es cero).
   * Antes solo se pintaban los PAGADOS, así que ni el cliente podía ver que se
   * estaba pasando ni nosotros enseñárselo — y el dato lo calcula
   * `billable_seats` desde el primer día.
   */
  asientos = { usados: null, rotacionEsteMes: false },
  // Acaba de pagar y la activación está en curso: se ocultan los botones de
  // compra. Reofrecérselos en ese momento es la vía directa al doble cobro, y la
  // guardia del servidor no lo frena mientras la suscripción está `incomplete`.
  ocultarCompra = false,
  codigo = null,
  periodo = null,
  sinBotonesDeCompra = false,
  lecturaFallida = false,
}: {
  email: string;
  ctx: OrgContext;
  asientos?: { usados: number | null; rotacionEsteMes: boolean; ajusteMesPasado?: AjusteDeAsientosVisible | null };
  ocultarCompra?: boolean;
  /** Código de promoción que se pre-aplica al pagar (enlace de los probadores). */
  codigo?: string | null;
  /** El periodo elegido en /pricing (`?period=`, ya validado): su botón de pago va primero y como principal. */
  periodo?: PeriodoDePago | null;
  /**
   * UnTwice for Startups: hay un año gratis listo para activarse en la tarjeta
   * de arriba. Sin plan activo, no se pintan los botones de pago (la acción es
   * activar, no pagar); con plan activo, el portal sigue como siempre.
   */
  sinBotonesDeCompra?: boolean;
  /**
   * NO SE HA PODIDO LEER EL PLAN (15-12-2026): la base no contestó al resolver
   * la organización o al leer su contexto. No es «sin plan»: la tarjeta lo
   * dice, sin nombre de plan, y NO ofrece pagar (a quien ya paga se le
   * ofrecería pagar otra vez). Recargar lo arregla si era pasajero.
   */
  lecturaFallida?: boolean;
}) {
  const t = await getTranslations("dashboard");
  // El precio se formatea en SERVIDOR y baja como cadena a los botones, que son de
  // cliente. Formatear en los dos lados reabriría el error de hidratación #418: la
  // ICU de Node y la del navegador no siempre coinciden en detalles invisibles.
  const locale = await getLocale();
  // Lo que se VENDE es Pro y Equipo (2026-09-29); la modalidad con comisión está
  // cerrada a clientes nuevos. Las cifras, de sus Prices (o del respaldo).
  const tarifas = await tarifasDeLosPlanes();
  const planes = terminosDeLosPlanes(locale, tarifas);
  // La oferta Black Friday, con el reloj de ESTA petición (la página es
  // dinámica): `null` fuera de plazo o sin STRIPE_PROMO_BLACK_FRIDAY.
  const oferta = terminosDeLaOferta(locale, tarifas, Date.now());
  const incluidos = tarifas.equipo.monthly.asientosIncluidos;
  const plan = ctx.org?.plan;
  const isActive = plan === "pro" || plan === "enterprise";
  const seatsUsados = asientos.usados;
  const aviso = avisoDeAsientos({
    planActivo: isActive,
    usados: seatsUsados,
    pagados: ctx.seats,
    rotacionEsteMes: asientos.rotacionEsteMes,
  });
  // EL NOMBRE DEL PLAN, SIN INVENTARLO. El webhook escribe `plan = "pro"` para
  // TODA suscripción viva — Pro, Team y la modalidad anterior con comisión —:
  // solo el Price de la suscripción las distingue. «Pro» o «Team» cuando ese
  // Price es de uno de los dos, con la MISMA lectura que la barra superior y la
  // guía (`planConNombre`, dashboard/plan-de-pago.ts); si no se puede afirmar
  // (la comisión, un Price desconocido, sin suscripción leída o con la leída
  // ya muerta), «Plan de pago», y el detalle queda en el portal de
  // facturación. «Enterprise» sí es un valor propio, puesto a mano.
  const nombre = planConNombre(ctx, preciosSinComision());
  const planLabel = lecturaFallida
    ? "—"
    : isActive
    ? plan === "enterprise"
      ? "Enterprise"
      : nombre === "team"
        ? t("accountPlanStrip.planTeam")
        : nombre === "pro"
          ? t("accountPlanStrip.planPro")
          : t("accountPlanStrip.paidPlan")
    : ctx.medir === "solo-medir"
      ? t("measurePlan.planLabel")
      : t("accountPlanStrip.noActivePlan");
  // EL ESTADO REAL, CON PALABRAS. `past_due` mapea a plan «pro»: sin esto la
  // tarjeta diría «Pro» a secas mientras corre la gracia. Solo se nombran los
  // estados que la suscripción trae de verdad; cualquier otro no se inventa.
  const estadoSub = ctx.subscription?.status;
  // EL AÑO GRATIS DE UNTWICE FOR STARTUPS: una suscripción en prueba (`trialing`)
  // no se cobra hasta el final de la prueba, que es su fin de periodo. Se dice con
  // su fecha y con lo que viene después («Team · Gratis hasta el … · después,
  // <cuota>/año») en vez de «Suscripción activa»: desde el 12-12-2026 el año
  // gratis pide tarjeta y se renueva solo al precio publicado de Team anual. La
  // cuota, la de los asientos de ESTA suscripción (`ctx.seats`; los 10 del
  // programa si no se han leído), con las tarifas de Team anual de su Price o
  // del respaldo (`cuotaDeLaRenovacion`, con su deuda conocida). Solo con el
  // programa aprovisionado (lib/billing/startups.ts#programaAprovisionado): sin
  // él, nada de esta tarjeta cambia.
  const finDelAnoGratis =
    estadoSub === "trialing" && ctx.subscription?.currentPeriodEnd && programaAprovisionado()
      ? new Intl.DateTimeFormat(locale, { dateStyle: "long", timeZone: "UTC" }).format(new Date(ctx.subscription.currentPeriodEnd))
      : null;
  const asientosDelAno = ctx.seats ?? STARTUPS.asientos;
  const cuotaAlRenovar = finDelAnoGratis ? cuotaDeLaRenovacion(locale, tarifas, asientosDelAno) : "";
  // CANCELADO EN EL PORTAL: la suscripción sigue `trialing` hasta el final, con
  // `cancel_at_period_end`. La tarjeta dice que no se renovará y que no se
  // cobrará nada, en vez de seguir anunciando la cuota: si no, la empresa no
  // tiene forma de ver que su cancelación ha funcionado.
  const anoCancelado = finDelAnoGratis !== null && ctx.subscription?.cancelAtPeriodEnd === true;
  const estado: { texto: string; tono: "ok" | "warn" | "danger" | "neutro" } = lecturaFallida
    ? { texto: t("accountPlanStrip.readFailedStatus"), tono: "warn" }
    : ocultarCompra
    ? { texto: t("accountPlanStrip.statusPending"), tono: "warn" }
    : estadoSub === "past_due"
      ? { texto: t("accountPlanStrip.statusPastDue"), tono: "danger" }
      : estadoSub === "incomplete"
        ? { texto: t("accountPlanStrip.statusIncomplete"), tono: "warn" }
        : finDelAnoGratis
          ? anoCancelado
            ? { texto: t("accountPlanStrip.statusFreeUntilCancelled", { date: finDelAnoGratis }), tono: "neutro" }
            : { texto: t("accountPlanStrip.statusFreeUntil", { date: finDelAnoGratis, price: cuotaAlRenovar }), tono: "ok" }
          : isActive
            ? { texto: t("accountPlanStrip.statusActive"), tono: "ok" }
            : { texto: t("accountPlanStrip.statusNone"), tono: "neutro" };
  const nombreDelRol =
    ctx.role === "owner"
      ? t("equipo.rolOwner")
      : ctx.role === "admin"
        ? t("equipo.rolAdmin")
        : ctx.role === "billing"
          ? t("equipo.rolBilling")
          : ctx.role === "member"
            ? t("equipo.rolMember")
            : null;
  // QUIÉN VE LOS BOTONES QUE MUEVEN DINERO (lib/org/permisos). Con plan activo
  // la acción es el portal (`gestionar_facturacion`); sin plan, la compra
  // (`comprar`). A quien no puede se le dice a quién pedírselo, en su idioma, en
  // vez de un botón que acaba en un 403. Rol desconocido (`null`): se deja como
  // estaba — el servidor es la autoridad y aquí no se adivina.
  const puedeLaAccion = ctx.role == null || puede(ctx.role, isActive ? "gestionar_facturacion" : "comprar");
  const num = (n: number) => n.toLocaleString(locale);
  // `null` (no se pudo medir) y `0` (los días 1 y 2 de cada mes el cero es del
  // calendario) NO se pintan como cero: van como «—» con su porqué al lado.
  const hayUso = seatsUsados != null && seatsUsados > 0;
  const proporcion =
    hayUso && ctx.seats != null && ctx.seats > 0 ? Math.min(100, Math.round((seatsUsados / ctx.seats) * 100)) : null;
  // EL MEDIDOR (Usage Meter de affectUI, reducido a asientos). Todo sale de dos
  // lecturas reales: contratados (`ctx.seats`) y en uso (`billable_seats`). Lo
  // único que se calcula es su resta. Sin lectura no hay barra ni porcentaje.
  const porEncima = aviso === "exceso" || aviso === "rotado";
  const exceso = hayUso && ctx.seats != null && seatsUsados > ctx.seats ? seatsUsados - ctx.seats : 0;
  const libres = hayUso && ctx.seats != null && seatsUsados <= ctx.seats ? ctx.seats - seatsUsados : null;
  const filasDelMedidor: UsageMeterRow[] = [
    { label: t("accountPlanStrip.seatsContracted"), value: ctx.seats != null ? num(ctx.seats) : "—", swatch: "plain" },
    ...(hayUso ? [{ label: t("accountPlanStrip.seatsUsed"), value: num(seatsUsados), swatch: "used" as const }] : []),
    ...(exceso > 0
      ? [{ label: t("accountPlanStrip.seatsExtra"), value: num(exceso), swatch: "over" as const }]
      : libres != null
        ? [{ label: t("accountPlanStrip.seatsFree"), value: num(libres), swatch: "free" as const }]
        : []),
  ];
  const tonoDelEstado: Record<typeof estado.tono, BadgeTone> = { ok: "success", warn: "warning", danger: "danger", neutro: "neutral" };
  return (
    <div className="cards plan acct pcu-cta">
      <section className="card acct-main" aria-labelledby="acct-plan-titulo">
        <header className="acct-head">
          <div className="acct-head-txt">
            <p className="acct-k">{t("accountPlanStrip.plan")}</p>
            <h2 id="acct-plan-titulo" className="acct-plan-name">{planLabel}</h2>
          </div>
          <p className="acct-status" data-tone={estado.tono}>
            <span className="sr-only">{t("accountPlanStrip.statusLabel")}: </span>
            <Badge size="lg" tone={tonoDelEstado[estado.tono]} dot live={ocultarCompra}>
              {estado.texto}
            </Badge>
          </p>
        </header>

        {/* CONTRATADOS vs EN USO, con la unidad al lado de la cifra: un asiento
            es una máquina o una identidad de servicio, nunca una persona. */}
        {isActive ? (
          <UsageMeter
            className="acct-seats"
            title={t("accountPlanStrip.seatsTitle")}
            unit={t("accountPlanStrip.seatUnit")}
            figure={hayUso ? num(seatsUsados) : undefined}
            figureLabel={t("accountPlanStrip.seatsUsed")}
            missing={
              seatsUsados == null
                ? t("accountPlanStrip.seatsUnknown")
                : t("accountPlanStrip.seatsNotYet", { dias: DIAS_ACTIVOS_PARA_CONTAR_ASIENTO })
            }
            share={
              proporcion != null && ctx.seats != null && hayUso
                ? (seatsUsados / ctx.seats).toLocaleString(locale, { style: "percent", maximumFractionDigits: 0 })
                : undefined
            }
            state={porEncima ? "over" : "ok"}
            used={proporcion != null && hayUso ? seatsUsados : null}
            limit={ctx.seats}
            meterLabel={
              hayUso && ctx.seats != null
                ? `${t("accountPlanStrip.seatsUsed")}: ${num(seatsUsados)} · ${t("accountPlanStrip.seatsContracted")}: ${num(ctx.seats)}`
                : undefined
            }
            rows={filasDelMedidor}
          />
        ) : null}

        {/* USADOS vs PAGADOS. `seatsUsados != null` se repite aunque
            `avisoDeAsientos` ya lo garantice: el compilador no puede seguir esa
            garantía a través de la variable. */}
        {aviso === "exceso" && seatsUsados != null && ctx.seats != null ? (
          <Notice tono="warn" titulo={t("accountPlanStrip.overTitle")}>
            {t("accountPlanStrip.seatsOver", { used: seatsUsados, paid: ctx.seats })}
            {/* «Gestionar plan» solo se le nombra a quien tiene ese botón. */}
            {puedeLaAccion ? <> {t("accountPlanStrip.seatsOverManage")}</> : null}
          </Notice>
        ) : aviso === "rotado" && seatsUsados != null ? (
          /* Rotó la clave este mes: el recuento está inflado porque el seat_id
             sale de un HMAC con esa clave. Se explica en vez de pedirle dinero. */
          <Notice tono="info" role="note">
            {t("accountPlanStrip.seatsRotated", { used: seatsUsados })}
          </Notice>
        ) : null}
        {/* EL MES CERRADO: lo que se usó frente a lo pagado y lo que eso añade
            (cron cobrar-asientos, 0034). Solo si se cobró o está por cobrarse:
            un ensayo en seco o una revisión humana no se enseñan como un cargo. */}
        {asientos.ajusteMesPasado ? (
          <Notice tono="info" role="note" titulo={t("accountPlanStrip.lastMonthTitle")}>
            {t("accountPlanStrip.seatsLastMonth", {
              period: asientos.ajusteMesPasado.periodo,
              used: asientos.ajusteMesPasado.usados,
              paid: asientos.ajusteMesPasado.pagados,
              extra: asientos.ajusteMesPasado.exceso,
              amount: formatearPrecio(locale, { amount: asientos.ajusteMesPasado.importeCentimos, currency: "eur" }),
            })}
          </Notice>
        ) : null}

        {/* El año gratis: cuándo acaba, que ese día se renueva solo al precio
            publicado, CÓMO SE CANCELA («Gestionar plan», al final del periodo =
            al final de la prueba: no se cobra nada), que avisamos antes y que
            durante el año los asientos y el plan no se cambian desde el portal.
            Ya cancelado: que Team sigue hasta ese día y que no se cobra nada. */}
        {finDelAnoGratis ? (
          <p className="ck-note acct-line">
            {anoCancelado
              ? t("accountPlanStrip.freeYearCancelledNote", { date: finDelAnoGratis })
              : t("accountPlanStrip.freeYearNote", {
                  date: finDelAnoGratis,
                  price: cuotaAlRenovar,
                  seats: asientosDelAno,
                  firstReminder: STARTUPS.diasDeAviso[0],
                  lastReminder: STARTUPS.diasDeAviso[1],
                })}
          </p>
        ) : null}

        {/* LA ACCIÓN, SEGÚN EL CONTEXTO. Con la activación pendiente NO hay
            botones de compra: es la regla contra el doble cobro, y se dice. */}
        {lecturaFallida ? (
          <Notice tono="warn" role="status">
            {t("accountPlanStrip.readFailedBody")}
          </Notice>
        ) : ocultarCompra ? (
          <Notice tono="warn" role="status" titulo={t("accountPlanStrip.pendingTitle")}>
            {t("accountPlanStrip.pendingBody")}
          </Notice>
        ) : !puedeLaAccion ? (
          <Notice tono="info" role="note">
            {t("accountPlanStrip.roleNote")}
          </Notice>
        ) : sinBotonesDeCompra && !isActive ? null : (
          <BillingButtons
            codigo={codigo}
            isActive={isActive}
            periodo={periodo}
            oferta={
              oferta
                ? {
                    pct: oferta.pct,
                    meses: oferta.meses,
                    fecha: oferta.fecha,
                    pro: { monthly: oferta.pro.mensual, yearly: oferta.pro.anual },
                    equipo: {
                      monthly: oferta.equipo.mensual,
                      yearly: oferta.equipo.anual,
                      extraMonthly: oferta.equipo.extraMensual,
                    },
                  }
                : null
            }
            precios={{
              pro: { monthly: planes.pro.mensual, yearly: planes.pro.anual },
              equipo: {
                monthly: planes.equipo.mensual,
                yearly: planes.equipo.anual,
                incluidos,
                extraMonthly: planes.equipo.extraMensual,
              },
            }}
          />
        )}

        {/* NO SE AÑADE IVA, Y HAY QUE DECIRLO (decisión del CEO del 10-12-2026:
            «somos empresa B2B no tenemos IVA en ninguna jurisdiccion»; sin
            Stripe Tax). El importe anunciado es el final para empresas. */}
        <p className="ck-note acct-tax">{t("accountPlanStrip.taxNote")}</p>
        <details className="acct-more">
          <summary>{t("accountPlanStrip.howBilledTitle")}</summary>
          <p>
            {t("accountPlanStrip.planBody", {
              monthly: planes.pro.mensual,
              yearly: planes.pro.anual,
              teamMonthly: planes.equipo.mensual,
              included: incluidos,
            })}
          </p>
          {/* Mientras dura la oferta, estos son los precios de DESPUÉS: se dice,
              con el enlace a sus condiciones, para que el panel no dé dos cifras
              sin explicar cuál es cuál. */}
          {oferta ? (
            <p>
              {t.rich("accountPlanStrip.planBodyOffer", {
                pct: oferta.pct,
                months: oferta.meses,
                until: oferta.fecha,
                terms: (c) => <Link href="/pricing#oferta">{c}</Link>,
              })}
            </p>
          ) : null}
        </details>
      </section>

      <aside className="card acct-side" aria-label={t("account.eyebrow")}>
        <div className="acct-id">
          <Avatar size={40} name={email.split("@")[0]?.replace(/[._+-]+/g, " ")} seed={email} />
          <div className="acct-id-txt">
            <p className="acct-k">{t("accountPlanStrip.signedInAs")}</p>
            <p className="acct-email">{email}</p>
          </div>
        </div>
        <dl className="acct-facts">
          {ctx.org ? (
            <div>
              <dt>{t("accountPlanStrip.orgLabel")}</dt>
              <dd>{ctx.org.name}</dd>
            </div>
          ) : null}
          {nombreDelRol ? (
            <div>
              <dt>{t("accountPlanStrip.roleLabel")}</dt>
              <dd>
                <Badge size="md" tone={ctx.role === "owner" ? "info" : "neutral"}>
                  {nombreDelRol}
                </Badge>
              </dd>
            </div>
          ) : null}
        </dl>
        {/* Solo el estado: sin «una sola cuenta de BiVelio, compartida en toda la
            suite» desde el 11-12-2026 (messages/sin-otras-plataformas.test.ts). */}
        {ctx.org ? null : <p className="acct-side-note">{t("accountPlanStrip.personalNote")}</p>}
        {/* MIEMBROS ≠ ASIENTOS: las personas se gestionan en Equipo, aparte de lo
            que se paga. El enlace solo para quien puede abrir esa página. */}
        <p className="acct-side-note">
          {t("accountPlanStrip.membersNote")}
          {puede(ctx.role, "gestionar_miembros") ? (
            <>
              {" "}
              <Link href="/dashboard/team">{t("accountPlanStrip.membersLink")}</Link>
            </>
          ) : null}
        </p>
      </aside>
    </div>
  );
}
