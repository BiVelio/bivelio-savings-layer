"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";
import { MAX_ASIENTOS, normalizarAsientos } from "@/lib/billing/asientos";
import type { PeriodoDePago } from "@/lib/billing/planes";
import { Badge } from "@/vendor/affectui/badge-clean";
import { NumberInput } from "@/vendor/affectui/number-input";
import { Spinner } from "@/vendor/affectui/spinner-clean";

/**
 * Los 409 del checkout traen un `code`; el texto en inglés que los acompaña es
 * el respaldo para quien llame a la ruta a mano. Aquí se traduce: es la
 * pantalla exacta que ve quien intenta pagar dos veces, en doce idiomas.
 */
const ERRORES_DEL_CHECKOUT: Record<string, string> = {
  codigo_invalido: "accountPlanStrip.errCodigoInvalido",
  ya_suscrito: "accountPlanStrip.errYaSuscrito",
  pago_en_curso: "accountPlanStrip.errPagoEnCurso",
  suscripcion_en_stripe: "accountPlanStrip.errSuscripcionEnStripe",
  plan_cerrado: "accountPlanStrip.errPlanCerrado",
  // El portal, durante el año gratis de UnTwice for Startups, sin su
  // configuración propia: los cambios pasan por soporte (api/stripe/portal).
  portal_startups_soporte: "accountPlanStrip.errPortalStartups",
};

/** Enteros sin separador de millares: el mismo texto en Node y en el navegador (hidratación). */
const FORMATO_ASIENTOS: Intl.NumberFormatOptions = { useGrouping: false, maximumFractionDigits: 0 };

/** Lo que el panel VENDE (2026-09-29): Pro y Equipo. La modalidad con comisión está cerrada a clientes nuevos. */
type PlanEnVenta = "pro" | "equipo";

/** Las cifras de los dos planes, ya formateadas en el servidor. */
export interface PreciosDelPanel {
  pro: { monthly: string; yearly: string };
  equipo: { monthly: string; yearly: string; incluidos: number; extraMonthly: string };
}

/**
 * LA OFERTA BLACK FRIDAY (lib/billing/oferta.ts), ya formateada en el servidor:
 * lo que se paga con ella, cuántas facturas mensuales cubre y hasta cuándo se
 * contrata. `null` fuera de plazo. El precio de después es el de `precios`.
 */
export interface OfertaDelPanel {
  pct: string;
  meses: number;
  fecha: string;
  pro: { monthly: string; yearly: string };
  equipo: { monthly: string; yearly: string; extraMonthly: string };
}

/**
 * Billing CTAs on the Account card. Users without a plan pick Pro or Team and
 * get monthly/yearly Checkout buttons for it; active subscribers (including
 * those who keep the commission plan) get a Manage-plan button that opens the
 * Stripe Billing Portal. Each posts to the server route and redirects to the
 * hosted Stripe URL it returns.
 */
export function BillingButtons({
  isActive,
  // Ya formateados en el servidor. Este componente NO llama al formateador: la ICU
  // de Node y la del navegador pueden diferir en detalles invisibles, y esa
  // diferencia de texto es la que rompe la hidratación (error #418).
  precios,
  codigo = null,
  oferta = null,
  periodo = null,
}: {
  isActive: boolean;
  precios: PreciosDelPanel;
  /** Código de promoción pre-aplicado al pagar (enlace de los probadores). */
  codigo?: string | null;
  /**
   * La oferta Black Friday en curso. Con ella no se acumulan: el checkout aplica
   * el `codigo` solo si es personal o no deja peor al comprador, y si no la
   * oferta. El panel dice esa regla en vez de prometer el código.
   */
  oferta?: OfertaDelPanel | null;
  /**
   * EL PERIODO QUE SE ELIGIÓ EN /pricing (`?period=monthly|yearly`, ya
   * validado en el servidor con `periodoElegidoDe`). Su botón va PRIMERO —en la
   * página y en el orden de tabulación— y con el estilo principal; el otro
   * sigue ahí, secundario. Sin él (`null`), como siempre: primero el mensual.
   * Llega como prop y no se lee en un efecto para que el HTML del servidor ya
   * salga en su orden: sin salto de botones al hidratar.
   */
  periodo?: PeriodoDePago | null;
}) {
  const t = useTranslations("dashboard");
  const locale = useLocale();
  const [loading, setLoading] = useState<string | null>(null);
  const [err, setErr] = useState("");
  /**
   * ASIENTOS. No existía: los dos botones mandaban solo el periodo, así que
   * TODO checkout arrancaba en 1 aunque la ruta lleva desde el principio
   * aceptando `seats`. El comprador de una empresa se llevaba una licencia de un
   * asiento creyendo que había cubierto a su equipo, y solo podía corregirlo si
   * se acordaba de subir la cantidad en la pantalla alojada de Stripe.
   *
   * Se guarda como TEXTO, no como número: con `number` en el estado, borrar el
   * campo para teclear "12" lo convierte en 0 o NaN a mitad de la edición y el
   * botón parpadea deshabilitado. Se normaliza al enviar.
   */
  const [seats, setSeats] = useState("1");
  const [plan, setPlan] = useState<PlanEnVenta>("pro");
  /**
   * EL PLAN QUE SE ELIGIÓ EN LA PORTADA. «Elegir Equipo» lleva a
   * `/signup?next=/<idioma>/dashboard?plan=equipo`, y ese `next` sobrevive al
   * registro. Sin esto el selector arrancaba siempre en Pro y quien había
   * pulsado Equipo tenía que volver a elegirlo. Se lee en un efecto y no con
   * `useSearchParams()` por lo mismo que en AuthForm: el hook exige un
   * `<Suspense>`. Solo preselecciona: no compra nada ni abre el checkout.
   */
  useEffect(() => {
    const pedido = new URLSearchParams(window.location.search).get("plan");
    if (pedido === "equipo") {
      setPlan("equipo");
      setSeats((s) => String(Math.max(precios.equipo.incluidos, normalizarAsientos(s))));
    }
  }, [precios.equipo.incluidos]);
  // Equipo no baja de los asientos incluidos (el checkout tampoco lo deja): se
  // enseña el número que de verdad se va a comprar.
  const minimo = plan === "equipo" ? precios.equipo.incluidos : 1;
  const asientos = Math.max(minimo, normalizarAsientos(seats));

  async function go(endpoint: string, body: Record<string, unknown>, key: string) {
    setLoading(key);
    setErr("");
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...body, locale, ...(codigo ? { codigo } : {}) }),
      });
      const json = (await res.json().catch(() => ({}))) as { url?: string; error?: string; code?: string };
      if (!res.ok || !json.url) {
        const clave = json.code ? ERRORES_DEL_CHECKOUT[json.code] : undefined;
        setErr(clave ? t(clave) : json.error || t("accountPlanStrip.checkoutError"));
        setLoading(null);
        return;
      }
      window.location.href = json.url;
    } catch {
      setErr(t("accountPlanStrip.checkoutError"));
      setLoading(null);
    }
  }

  /**
   * LOS DOS BOTONES DE PAGO. El principal (`btn-primary`) es el del periodo
   * elegido en /pricing; sin elección, el mensual, como siempre. El principal
   * va PRIMERO en el HTML, así que es también el primero al tabular, y el otro
   * sigue a su lado como secundario (`btn-ghost`). Lo que mandan al checkout no
   * cambia: su periodo, el plan y los asientos.
   */
  const principal: PeriodoDePago = periodo ?? "monthly";
  const botonMensual = (
    <button
      key="monthly"
      type="button"
      className={principal === "monthly" ? "btn btn-primary" : "btn btn-ghost"}
      disabled={loading !== null}
      onClick={() => go("/api/stripe/checkout", { plan, period: "monthly", seats: asientos }, "m")}
    >
      {loading === "m" ? <Spinner size={15} /> : null}
      {oferta
        ? plan === "equipo"
          ? t("accountPlanStrip.offerCheckoutTeamMonthly", { monthly: oferta.equipo.monthly, months: oferta.meses })
          : t("accountPlanStrip.offerCheckoutMonthly", { monthly: oferta.pro.monthly, months: oferta.meses })
        : plan === "equipo"
          ? t("accountPlanStrip.checkoutTeamMonthly", { monthly: precios.equipo.monthly, included: precios.equipo.incluidos })
          : t("accountPlanStrip.checkoutMonthly", { monthly: precios.pro.monthly })}
    </button>
  );
  const botonAnual = (
    <button
      key="yearly"
      type="button"
      className={principal === "yearly" ? "btn btn-primary" : "btn btn-ghost"}
      disabled={loading !== null}
      onClick={() => go("/api/stripe/checkout", { plan, period: "yearly", seats: asientos }, "y")}
    >
      {loading === "y" ? <Spinner size={15} /> : null}
      {oferta
        ? plan === "equipo"
          ? t("accountPlanStrip.offerCheckoutTeamYearly", { yearly: oferta.equipo.yearly })
          : t("accountPlanStrip.offerCheckoutYearly", { yearly: oferta.pro.yearly })
        : plan === "equipo"
          ? t("accountPlanStrip.checkoutTeamYearly", { yearly: precios.equipo.yearly, included: precios.equipo.incluidos })
          : t("accountPlanStrip.checkoutYearly", { yearly: precios.pro.yearly })}
    </button>
  );

  return (
    <div className="billing-cta">
      {isActive ? (
        <div className="acct-manage">
          <p className="acct-manage-t">{t("accountPlanStrip.manageBody")}</p>
          <button
            type="button"
            className="btn btn-primary"
            disabled={loading !== null}
            aria-busy={loading === "portal" || undefined}
            onClick={() => go("/api/stripe/portal", {}, "portal")}
          >
            {loading === "portal" ? <Spinner size={15} /> : null}
            {t("accountPlanStrip.managePlan")}
          </button>
        </div>
      ) : (
        <>
          <h3 className="acct-h">{t("accountPlanStrip.pickTitle")}</h3>
          <div className="acct-pick" role="radiogroup" aria-label={t("accountPlanStrip.planPickLabel")}>
            {(["pro", "equipo"] as const).map((p) => (
              <label key={p} className="acct-opt">
                <input
                  type="radio"
                  name="bv-plan"
                  value={p}
                  checked={plan === p}
                  onChange={() => {
                    setPlan(p);
                    if (p === "equipo") setSeats(String(Math.max(precios.equipo.incluidos, normalizarAsientos(seats))));
                  }}
                />
                <span className="acct-opt-body">
                  <span className="acct-opt-name">
                    {p === "pro" ? t("accountPlanStrip.planPro") : t("accountPlanStrip.planTeam")}
                    {oferta ? (
                      <>
                        {" "}
                        <Badge tone="neutral" className="bf-distintivo">
                          {t("accountPlanStrip.offerBadge", { pct: oferta.pct })}
                        </Badge>
                      </>
                    ) : null}
                  </span>
                  <span className="acct-opt-price">
                    {oferta
                      ? p === "pro"
                        ? t("accountPlanStrip.offerProPrice", {
                            monthly: oferta.pro.monthly,
                            yearly: oferta.pro.yearly,
                            months: oferta.meses,
                            afterMonthly: precios.pro.monthly,
                            afterYearly: precios.pro.yearly,
                          })
                        : t("accountPlanStrip.offerTeamPrice", {
                            monthly: oferta.equipo.monthly,
                            yearly: oferta.equipo.yearly,
                            months: oferta.meses,
                            afterMonthly: precios.equipo.monthly,
                            afterYearly: precios.equipo.yearly,
                            included: precios.equipo.incluidos,
                          })
                      : p === "pro"
                        ? t("accountPlanStrip.planProPrice", { monthly: precios.pro.monthly, yearly: precios.pro.yearly })
                        : t("accountPlanStrip.planTeamPrice", {
                            monthly: precios.equipo.monthly,
                            yearly: precios.equipo.yearly,
                            included: precios.equipo.incluidos,
                          })}
                  </span>
                </span>
              </label>
            ))}
          </div>
          {plan === "equipo" ? (
            <p className="ck-note acct-line">
              {oferta
                ? t("accountPlanStrip.offerTeamHint", {
                    included: precios.equipo.incluidos,
                    extra: oferta.equipo.extraMonthly,
                    months: oferta.meses,
                    after: precios.equipo.extraMonthly,
                  })
                : t("accountPlanStrip.teamHint", { included: precios.equipo.incluidos, extra: precios.equipo.extraMonthly })}
            </p>
          ) : null}
          {/* LA UNIDAD, JUNTO AL SELECTOR: lo que se compra son máquinas o
              identidades de servicio, no personas. */}
          <div className="acct-qty">
            <label htmlFor="bv-seats" className="acct-qty-label">
              <span className="acct-qty-name">{t("accountPlanStrip.seatsLabel")}</span>
              <span className="acct-unit">{t("accountPlanStrip.seatUnit")}</span>
            </label>
            {/* Number Input de affectUI: − y +, flechas y tecleo libre. El contrato
                es el del `<input type=number>` que sustituye (lo fija
                campo-asientos.test.ts), porque lo que salga de aquí va a Stripe:
                 · `integer`: un texto con separadores («1,5», «1 2», «1,000») no se
                   lee — antes se les quitaba la coma y «2,5» compraba 25 —; al salir
                   el campo vuelve a la última cantidad válida.
                 · `jumpKeys={false}`: Inicio/Fin/RePág/AvPág no saltan a 1 ni a
                   MAX_ASIENTOS; con Fin, un comprador pasaba de 1 a 500 de una tecla.
                 · el valor se emite MIENTRAS se teclea, así el resumen y los dos
                   botones nunca guardan una cantidad más vieja que la del campo.
                Se guarda como texto en el mismo estado de siempre y se normaliza
                con `normalizarAsientos` al enviar. */}
            <NumberInput
              id="bv-seats"
              className="acct-qty-input"
              size="lg"
              locale={locale}
              formatOptions={FORMATO_ASIENTOS}
              min={minimo}
              max={MAX_ASIENTOS}
              step={1}
              integer
              jumpKeys={false}
              value={asientos}
              onValueChange={(v) => setSeats(String(v ?? minimo))}
              // Igual que el <input type=number> de main: al salir, el estado crudo
              // pasa a ser lo normalizado. Sin esto, «Team, escribe 5, sal, elige
              // Pro» enviaba 5 (o 1) donde main enviaba 10, porque el componente
              // solo emite cuando el valor cambia respecto al `value` ya ajustado.
              onBlur={() => setSeats(String(asientos))}
              stepLabels={{ decrease: t("accountPlanStrip.seatsLess"), increase: t("accountPlanStrip.seatsMore") }}
              aria-describedby="bv-seats-hint"
            />
          </div>
          {/* El aviso, EN EL PUNTO DE COMPRA. Estaba solo en el README, que es
              donde no lo lee quien está decidiendo cuántos asientos paga. */}
          <p id="bv-seats-hint" className="ck-note acct-line">
            {t("accountPlanStrip.seatsHint")}
          </p>
          {codigo ? (
            <p className="ck-note acct-line">
              {/* Con la oferta, el checkout elige UNO: el código si es personal
                  o no deja peor al comprador, si no la oferta
                  (lib/billing/oferta.ts#codigoPropioGanaALaOferta). El panel no
                  puede saberlo sin preguntar a Stripe, así que dice la regla. */}
              {oferta
                ? t("accountPlanStrip.offerWithCode", { codigo })
                : t("accountPlanStrip.codigoAplicado", { codigo })}
            </p>
          ) : null}
          {/* EL RESUMEN no multiplica nada: el importe lo calcula y lo enseña
              Stripe antes de pagar. Aquí solo se repite QUÉ se va a comprar. */}
          <div className="acct-summary" role="status">
            <span className="acct-k">{t("accountPlanStrip.summaryLabel")}</span>
            <span className="acct-summary-v">
              {t("accountPlanStrip.summary", {
                plan: plan === "pro" ? t("accountPlanStrip.planPro") : t("accountPlanStrip.planTeam"),
                seats: asientos,
              })}
            </span>
            <span className="acct-summary-n">{t("accountPlanStrip.summaryNote")}</span>
          </div>
          {/* La oferta, junto a los botones que la aplican: cuánto, cuánto dura,
              hasta cuándo y que no se acumula, con sus condiciones completas. */}
          {oferta ? (
            <p className="ck-note acct-line">
              {t.rich("accountPlanStrip.offerNote", {
                b: (c) => <b>{c}</b>,
                pct: oferta.pct,
                months: oferta.meses,
                until: oferta.fecha,
                terms: (c) => <Link href="/pricing#oferta">{c}</Link>,
              })}
            </p>
          ) : null}
          <div className="acct-buy">
            {principal === "yearly" ? [botonAnual, botonMensual] : [botonMensual, botonAnual]}
          </div>
        </>
      )}
      {err ? (
        <p className="billing-err" role="alert">
          {err}
        </p>
      ) : null}
    </div>
  );
}
