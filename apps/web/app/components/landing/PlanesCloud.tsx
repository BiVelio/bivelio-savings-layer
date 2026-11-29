import type { ComponentProps, ReactNode } from "react";

import { getTranslations } from "next-intl/server";

import { Link } from "@/i18n/navigation";
import { MAX_ASIENTOS } from "@/lib/billing/asientos";
import { CLASE_SIN_OFERTA, CLASE_SOLO_OFERTA, guionFinDeOferta } from "@/lib/billing/oferta";
import type { TerminosDeLaOferta, terminosDeLosPlanes } from "@/lib/legal/precios-publicados";
import { VERSION_MEDIR_AHORRA } from "@/lib/license/medir-publico";
import { PricingPlans, type PricingPlan } from "@/vendor/affectui/pricing-plans";

/**
 * LOS CUATRO PLANES DE SAVINGS CLOUD, COMPARABLES DE UN VISTAZO — Measure, Pro,
 * Team y Enterprise sobre el bloque «Pricing Plans» de affectUI (vendorizado y
 * adaptado en vendor/affectui/pricing-plans). Lo usan la portada (#pricing) y
 * la página de precios publicados (/pricing#plans), con las mismas etiquetas
 * (`pricingPage.cards.*`).
 *
 * NI UNA CIFRA ESCRITA AQUÍ:
 *  · los importes llegan ya formateados de `terminosDeLosPlanes(locale, await
 *    tarifasDeLosPlanes())`, que es lo que lee el cobro;
 *  · los límites de Measure, de `LIMITES_MEDIR` (los pasa la página); la
 *    versión mínima del paquete queda en las condiciones de /pricing#medir, y
 *    la tarjeta dice «la última versión», que no caduca;
 *  · el tope del pago en línea, de `MAX_ASIENTOS`.
 * El precio anual se enseña como lo que es —el cargo anual— con su periodo: la
 * fuente no publica un «equivalente mensual», así que no se divide nada.
 *
 * Los destinos de compra son los de siempre y los decide la página (alta →
 * `next=/{locale}/dashboard?plan=…` → selector del panel → Stripe): aquí no hay
 * checkout. Community NO es una de estas tarjetas: es el motor, y se explica
 * fuera.
 *
 * LA OFERTA BLACK FRIDAY (`oferta`, de `terminosDeLaOferta`; null fuera de
 * plazo). Pro y Team llevan el distintivo, el importe con la oferta en grande,
 * cuánto dura y el precio de después; el asiento adicional de Team, igual.
 * Measure y Enterprise no cambian. SIN precio tachado: ver la decisión en
 * lib/legal/precios-publicados.ts#terminosDeLaOferta. Debajo, en un envoltorio
 * que no se ve, las mismas tarjetas con el precio normal: si la página se
 * generó antes del fin y se abre después, el guion `guionFinDeOferta` cambia
 * unas por otras antes del primer pintado.
 */
type Destino = ComponentProps<typeof Link>["href"];

export async function PlanesCloud({
  planes,
  medir,
  nombres,
  destinos,
  enPrecios = false,
  grupo,
  oferta = null,
}: {
  planes: ReturnType<typeof terminosDeLosPlanes>;
  /** Límites de Measure, ya en el idioma de la página. */
  medir: { seats: number; requests: string };
  nombres: { medir: string; pro: string; team: string; enterprise: string };
  /** Los destinos de alta de Pro y Team (el contrato `signup?next=`), que fija la página. */
  destinos: { pro: Destino; team: Destino };
  /** En /pricing las condiciones de cada plan están en la misma página. */
  enPrecios?: boolean;
  /** `name` del selector de periodo (único por página). */
  grupo: string;
  /** La oferta en curso, ya formateada; `null` fuera de plazo. */
  oferta?: TerminosDeLaOferta | null;
}) {
  const c = await getTranslations("pricingPage.cards");

  const condiciones = (ancla: string, extra?: ReactNode) => (
    <>
      {extra}
      {enPrecios ? (
        <a className="plan-terms" href={`#${ancla}`}>
          {c("terms")}
        </a>
      ) : (
        <Link className="plan-terms" href={`/pricing#${ancla}`}>
          {c("terms")}
        </Link>
      )}
    </>
  );
  const sinComision = { label: c("commission"), value: c("none") };
  // El enlace a las condiciones de la oferta (en /pricing#oferta), en Pro y Team.
  const condicionesDeLaOferta = (
    <span className="plan-nota">
      {enPrecios ? (
        <a className="plan-terms" href="#oferta">
          {c("offer.terms")}
        </a>
      ) : (
        <Link className="plan-terms" href="/pricing#oferta">
          {c("offer.terms")}
        </Link>
      )}
    </span>
  );

  const lista: PricingPlan[] = [
    {
      id: "medir",
      name: nombres.medir,
      price: { amount: c("free"), per: c("noCard") },
      unit: c("medir.unit"),
      // Desde qué versión ahorra Measure (las anteriores solo observan), por parámetro.
      summary: c("medir.summary", { saves: VERSION_MEDIR_AHORRA }),
      limits: [
        { label: c("seats"), value: c("upTo", { n: medir.seats }) },
        { label: c("requestsDay"), value: c("upTo", { n: medir.requests }) },
        sinComision,
      ],
      action: (
        <Link className="btn ghost btn-block" href="/signup">
          {c("medir.cta")}
        </Link>
      ),
      footer: condiciones("medir", <span className="plan-nota">{c("medir.version")}</span>),
    },
    {
      id: "pro",
      name: nombres.pro,
      featured: true,
      price: {
        monthly: { amount: planes.pro.mensual, per: c("perSeatMonth"), charge: c("chargeMonthly") },
        yearly: { amount: planes.pro.anual, per: c("perSeatYear"), charge: c("chargeYearly") },
      },
      unit: c("unitSeat"),
      summary: c("pro.summary"),
      limits: [{ label: c("seats"), value: c("seatsChosen") }, sinComision],
      action: (
        <Link className="btn btn-block" href={destinos.pro}>
          {c("pro.cta")}
        </Link>
      ),
      footer: condiciones("pro"),
    },
    {
      id: "team",
      name: nombres.team,
      price: {
        monthly: { amount: planes.equipo.mensual, per: c("perMonth"), charge: c("chargeMonthly") },
        yearly: { amount: planes.equipo.anual, per: c("perYear"), charge: c("chargeYearly") },
      },
      unit: c("team.unit", { included: planes.equipo.incluidos }),
      summary: c("team.summary"),
      limits: [
        { label: c("included"), value: planes.equipo.incluidos },
        {
          label: c("extraSeat"),
          value: {
            monthly: c("amountMonthly", { amount: planes.equipo.extraMensual }),
            yearly: c("amountYearly", { amount: planes.equipo.extraAnual }),
          },
        },
        sinComision,
      ],
      action: (
        <Link className="btn ghost btn-block" href={destinos.team}>
          {c("team.cta")}
        </Link>
      ),
      footer: condiciones("team"),
    },
    {
      id: "enterprise",
      name: nombres.enterprise,
      price: { amount: c("custom"), per: c("byContract") },
      unit: c("enterprise.unit"),
      summary: c("enterprise.summary"),
      limits: [{ label: c("seats"), value: c("moreThan", { n: MAX_ASIENTOS }) }],
      action: (
        <a className="btn ghost btn-block" href="mailto:support@bivelio.com">
          {c("enterprise.cta")}
        </a>
      ),
      footer: condiciones("enterprise"),
    },
  ];

  const labels = { period: c("period"), monthly: c("monthly"), yearly: c("yearly") };
  if (!oferta) {
    return (
      <div className="planes-cloud">
        <PricingPlans plans={lista} name={grupo} ariaLabel={c("listLabel")} labels={labels} />
        <p className="planes-nota">{c("provider")}</p>
      </div>
    );
  }

  // Las mismas tarjetas, con la oferta en Pro y Team. Ni una cifra aquí: los
  // importes con descuento llegan formateados en `oferta`, el precio de
  // después es el de `planes`, y los meses van al plural ICU del mensaje.
  const distintivo = c("offer.badge", { pct: oferta.pct });
  const conOferta: PricingPlan[] = lista.map((plan) => {
    if (plan.id === "pro") {
      return {
        ...plan,
        badge: distintivo,
        badgeTone: "offer",
        price: {
          monthly: {
            amount: oferta.pro.mensual,
            per: c("perSeatMonth"),
            charge: c("chargeMonthly"),
            note: c("offer.monthly", { months: oferta.meses, amount: planes.pro.mensual }),
          },
          yearly: {
            amount: oferta.pro.anual,
            per: c("perSeatYear"),
            charge: c("chargeYearly"),
            note: c("offer.yearly", { amount: planes.pro.anual }),
          },
        },
        footer: condiciones("pro", condicionesDeLaOferta),
      };
    }
    if (plan.id === "team") {
      return {
        ...plan,
        badge: distintivo,
        badgeTone: "offer",
        price: {
          monthly: {
            amount: oferta.equipo.mensual,
            per: c("perMonth"),
            charge: c("chargeMonthly"),
            note: c("offer.monthly", { months: oferta.meses, amount: planes.equipo.mensual }),
          },
          yearly: {
            amount: oferta.equipo.anual,
            per: c("perYear"),
            charge: c("chargeYearly"),
            note: c("offer.yearly", { amount: planes.equipo.anual }),
          },
        },
        limits: [
          { label: c("included"), value: planes.equipo.incluidos },
          {
            label: c("extraSeat"),
            value: {
              monthly: c("offer.extraMonthly", {
                amount: oferta.equipo.extraMensual,
                months: oferta.meses,
                after: planes.equipo.extraMensual,
              }),
              yearly: c("offer.extraYearly", { amount: oferta.equipo.extraAnual, after: planes.equipo.extraAnual }),
            },
          },
          sinComision,
        ],
        footer: condiciones("team", condicionesDeLaOferta),
      };
    }
    return plan;
  });

  return (
    <div className="planes-cloud">
      {/* Antes de las tarjetas: si el reloj del navegador ya pasó el fin, se
          ven las del precio normal (lib/billing/oferta.ts#guionFinDeOferta). */}
      <script dangerouslySetInnerHTML={{ __html: guionFinDeOferta() }} />
      <div className={CLASE_SOLO_OFERTA}>
        <PricingPlans plans={conOferta} name={grupo} ariaLabel={c("listLabel")} labels={labels} />
      </div>
      <div className={CLASE_SIN_OFERTA}>
        <PricingPlans plans={lista} name={`${grupo}-normal`} ariaLabel={c("listLabel")} labels={labels} />
      </div>
      <p className="planes-nota">{c("provider")}</p>
    </div>
  );
}
