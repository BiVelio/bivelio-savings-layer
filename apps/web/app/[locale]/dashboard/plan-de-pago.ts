import { ESTADOS_CON_PLAN } from "@/lib/billing/plan-de-la-org";
import { planDelPrecio, type PreciosConfigurados } from "@/lib/billing/planes";

import type { OrgContext } from "./data";

/**
 * EL NOMBRE DEL PLAN DE PAGO — una sola lectura para la barra superior, la
 * tarjeta de Cuenta (`AccountPlanStrip`) y la guía del panel
 * (`guia-del-tour.ts`), para que ninguna de las tres pueda nombrar un plan
 * distinto del de las otras dos.
 *
 * El webhook escribe `organizations.plan = "pro"` para TODA suscripción viva:
 * Pro, Team y la modalidad anterior con comisión. Lo único que las distingue
 * es el Price de Stripe de la suscripción (`ctx.subscription.priceId`), leído
 * con `planDelPrecio` contra los Prices de este despliegue
 * (`preciosSinComision()`).
 *
 *   · `"pro"` / `"team"`: la organización está en `pro`, la suscripción
 *     leída está VIVA (`ESTADOS_CON_PLAN`: los estados que dan el plan en el
 *     webhook) y su Price es de Pro o de Team.
 *   · `null`: no se puede afirmar ninguno de los dos — la organización no está
 *     en `pro` (gratis, Enterprise, sin organización), no hay suscripción
 *     leída, la leída no está viva, o su Price no es de Pro ni de Team (la
 *     modalidad con comisión, o un Price que este despliegue no conoce). Quien
 *     llama dice entonces algo genérico y verdadero («Plan de pago»), nunca un
 *     nombre adivinado.
 *
 * POR QUÉ TAMBIÉN EL ESTADO (11-12-2026). Una organización puede tener varias
 * filas en `subscriptions`: el checkout solo bloquea una compra nueva mientras
 * otra está en active/trialing/past_due/incomplete, así que quien dejó caer
 * Pro (cancelada, impagada) puede comprar Team, y la Pro vieja sigue en la
 * tabla. `organizations.plan` dice `pro` por la Team viva; si la fila leída
 * fuera la Pro cancelada, su Price nombraría «Pro» a quien paga Team. El panel
 * ya prefiere la fila viva (`suscripcionQueManda`, `data.ts`); esto es la
 * segunda verja: el Price de una suscripción que no está viva no nombra el
 * plan de nadie.
 */
export type PlanConNombre = "pro" | "team";

export function planConNombre(ctx: OrgContext, precios: PreciosConfigurados): PlanConNombre | null {
  if (ctx.org?.plan !== "pro") return null;
  if (!ctx.subscription || !ESTADOS_CON_PLAN.includes(ctx.subscription.status)) return null;
  const dePago = planDelPrecio(ctx.subscription.priceId ?? null, precios);
  if (dePago === "equipo") return "team";
  if (dePago === "pro") return "pro";
  return null;
}

/**
 * El plan que nombra la píldora de la barra, que también lleva el menú de la
 * cuenta (`AppTopbar` lo traduce: `pro`, `team` y `paid` con los nombres de la
 * tarjeta de Cuenta, `dashboard.accountPlanStrip`; `free` y `enterprise` con
 * `app.topbar.plan`), o `null` cuando no se puede nombrar ningún plan sin
 * mentir:
 *
 *  · sin organización LEÍDA (una lectura fallida no es «el gratuito»);
 *  · con el COBRO EN CURSO: el webhook deja `plan = "free"` mientras la
 *    suscripción está `incomplete` (un adeudo SEPA tarda días), y decir
 *    «Gratis» a quien acaba de comprar, junto al aviso de que su pago se está
 *    tramitando, es contradecirse en la misma pantalla. Mientras dura, no se
 *    pinta plan: el estado lo cuenta BillingStateBanner.
 *
 * De pago: «Pro» o «Team» si el Price lo dice (`planConNombre`); si no, `paid`
 * («Plan de pago»). `enterprise` es un valor propio, puesto a mano. Cualquier
 * otro valor de `organizations.plan` se pinta como `free`, como siempre.
 */
export type PlanDeLaBarra = "free" | "pro" | "team" | "paid" | "enterprise";

export function planDeLaBarra(ctx: OrgContext, precios: PreciosConfigurados): PlanDeLaBarra | null {
  if (!ctx.org) return null;
  const plan = ctx.org.plan;
  if (plan === "enterprise") return "enterprise";
  if (plan === "pro") return planConNombre(ctx, precios) ?? "paid";
  if (ctx.subscription?.status === "incomplete") return null;
  return "free";
}
