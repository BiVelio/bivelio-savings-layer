import { getLocale, getTranslations } from "next-intl/server";

import { Notice } from "@/app/components/ui";
import { Link } from "@/i18n/navigation";
import { PLANES_EN_VENTA, type PeriodoDePago } from "@/lib/billing/planes";
import { plazoDeLaOferta } from "@/lib/legal/precios-publicados";
import { puede } from "@/lib/org/permisos";
import { Badge } from "@/vendor/affectui/badge-clean";

/** El plan de `?plan=`, solo si es uno de los que se venden; cualquier otra cosa es `null`. */
export function planElegidoDe(pedido: string | string[] | undefined): "pro" | "equipo" | null {
  return typeof pedido === "string" && (PLANES_EN_VENTA as readonly string[]).includes(pedido)
    ? (pedido as "pro" | "equipo")
    : null;
}

/**
 * Los estados de suscripción con los que el checkout se NIEGA a abrir otra
 * compra (`ESTADOS_QUE_BLOQUEAN` en app/api/stripe/checkout/route.ts). Copia a
 * propósito: la ruta es de facturación y no exporta la suya.
 */
const ESTADOS_CON_COMPRA_HECHA: readonly string[] = ["active", "trialing", "past_due", "incomplete"];

/**
 * ¿SOBRA EL AVISO DEL PLAN ELEGIDO? Sobra con un plan ya activo y TAMBIÉN con
 * una suscripción viva o en curso. Un adeudo SEPA deja la suscripción en
 * `incomplete` y la organización en `free` durante días: decir ahí «todavía no
 * se ha comprado nada» es falso y contradice al aviso de pago en proceso.
 */
export function sobraElPlanElegido(ctx: {
  org: { plan: string } | null;
  subscription: { status: string } | null;
}): boolean {
  const yaConPlan = ctx.org?.plan === "pro" || ctx.org?.plan === "enterprise";
  return yaConPlan || (ctx.subscription != null && ESTADOS_CON_COMPRA_HECHA.includes(ctx.subscription.status));
}

/**
 * EL PLAN QUE SE ELIGIÓ EN LA PORTADA, RECOGIDO EN EL RESUMEN.
 *
 * «Elegir Team» lleva a `/signup?next=/<idioma>/dashboard?plan=equipo` (contrato
 * fijado por plan-elegido.test) y el Resumen no tiene selector: quien lee
 * `?plan=` es el de Cuenta. Sin este aviso el plan se perdía por el camino y
 * quien eligió Team acababa ante un selector que arranca en Pro.
 *
 * Solo ENLAZA a `/dashboard/account?plan=…`: no compra nada ni abre el
 * checkout. Si en /pricing se eligió también el periodo (`period=yearly` o
 * `monthly`, ya validado con `periodoElegidoDe`), el enlace lo lleva
 * (`?plan=…&period=…`) y en Cuenta su botón de pago es el principal. A quien
 * no puede comprar (lib/org/permisos) se le dice a quién pedírselo. Rol
 * desconocido (`null`): se le deja el enlace — decide el servidor.
 *
 * Corto, con el mismo criterio que el aviso del alta (PlanElegidoEnAlta): el
 * botón ya dice adónde se va, así que el camino del pago no se cuenta; la
 * oferta va en una línea pequeña tras su distintivo, con la fecha corta y el
 * enlace a sus condiciones (/pricing#oferta), donde sigue todo lo legal.
 */
export async function PlanElegidoNotice({
  plan,
  periodo = null,
  role,
}: {
  plan: "pro" | "equipo";
  periodo?: PeriodoDePago | null;
  role: string | null;
}) {
  const t = await getTranslations("dashboard");
  const tp = await getTranslations("pricingPage");
  const puedeComprar = role == null || puede(role, "comprar");
  // La oferta Black Friday, si está en plazo: se nombra aquí y sus importes se
  // ven en Cuenta, donde se paga (lib/billing/oferta.ts).
  const oferta = plazoDeLaOferta(await getLocale(), Date.now());
  return (
    <Notice
      tono="info"
      role="status"
      titulo={t("overview.planChosen.title", {
        plan: plan === "equipo" ? t("accountPlanStrip.planTeam") : t("accountPlanStrip.planPro"),
      })}
      acciones={
        puedeComprar ? (
          <Link className="btn btn-primary btn-sm" href={{ pathname: "/dashboard/account", query: periodo ? { plan, period: periodo } : { plan } }}>
            {t("overview.planChosen.cta")}
          </Link>
        ) : undefined
      }
    >
      <p>{puedeComprar ? t("overview.planChosen.body") : t("overview.planChosen.askOwner")}</p>
      {oferta ? (
        <p className="ov-plan-oferta">
          <Badge tone="neutral" className="bf-distintivo">
            {t("accountPlanStrip.offerBadge", { pct: oferta.pct })}
          </Badge>{" "}
          {t.rich("overview.planChosen.offer", {
            months: oferta.meses,
            until: oferta.fechaCorta,
            // «Condiciones de la oferta», el nombre de las tarjetas, para un
            // lector de pantalla: «Condiciones» a secas no dice cuáles. En
            // savings, en la misma pestaña: en el panel no hay nada tecleado
            // que perder. En app.untwice.com, `Link` la abre en otra pestaña:
            // /pricing vive en savings, donde no hay sesión (AUTH-M1).
            terms: (c) => (
              <Link href="/pricing#oferta" aria-label={tp("cards.offer.terms")}>
                {c}
              </Link>
            ),
          })}
        </p>
      ) : null}
    </Notice>
  );
}
