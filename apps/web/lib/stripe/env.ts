import type { PlanDePago, PreciosConfigurados } from "@/lib/billing/planes";
import { idsDePreciosAnteriores, unirIds } from "@/lib/billing/precios-anteriores";

// Stripe configuration, read from the environment (mirrors lib/supabase/env.ts).
// The secret + webhook signing secret are SERVER-ONLY; the publishable key is
// public. `billingConfigured` gates the routes so an unconfigured deploy fails
// closed (501) rather than half-working.

export const STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY ?? "";
export const STRIPE_WEBHOOK_SECRET = process.env.STRIPE_WEBHOOK_SECRET ?? "";
export const STRIPE_PRICE_ID_MONTHLY = process.env.STRIPE_PRICE_ID_MONTHLY ?? "";
export const STRIPE_PRICE_ID_YEARLY = process.env.STRIPE_PRICE_ID_YEARLY ?? "";
// LOS PLANES SIN COMISIÓN (2026-09-29, lib/billing/planes.ts). Los dos de arriba
// siguen siendo la modalidad «comision» de siempre (cerrada a clientes nuevos:
// ya no se vende, pero sus suscripciones vivas se reconocen y cobran igual);
// estos cuatro son los Prices de Pro y Equipo que crea el dueño en Stripe.
// Vacíos = el plan no se vende todavía (el checkout responde 501 para ese plan)
// y /pricing pinta la cifra de respaldo de planes.ts.
export const STRIPE_PRICE_ID_PRO_MONTHLY = process.env.STRIPE_PRICE_ID_PRO_MONTHLY ?? "";
export const STRIPE_PRICE_ID_PRO_YEARLY = process.env.STRIPE_PRICE_ID_PRO_YEARLY ?? "";
export const STRIPE_PRICE_ID_TEAM_MONTHLY = process.env.STRIPE_PRICE_ID_TEAM_MONTHLY ?? "";
export const STRIPE_PRICE_ID_TEAM_YEARLY = process.env.STRIPE_PRICE_ID_TEAM_YEARLY ?? "";
// LA OFERTA BLACK FRIDAY (30-11-2026) va en STRIPE_PROMO_BLACK_FRIDAY: el id
// `promo_…` del código promocional de su cupón. NO se exporta desde aquí: la
// lee lib/billing/oferta.ts en cada llamada, para que la fecha de fin y la
// variable se decidan juntas y para no tocar los dobles de este módulo que
// usan las pruebas de las rutas.
export const NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? "";

/** True once the server-side Stripe secret is present. */
export const billingConfigured = Boolean(STRIPE_SECRET_KEY);

/**
 * True only when BOTH the secret AND the webhook signing secret are present.
 * Checkout/portal gate on this so we never charge a customer on a deploy where
 * the webhook — the only path that mints/revokes their license — can't run.
 */
export const billingFullyConfigured = Boolean(STRIPE_SECRET_KEY && STRIPE_WEBHOOK_SECRET);

export type BillingPeriod = "monthly" | "yearly";

/** The Stripe Price id for a billing period (empty string if not configured). */
export function priceIdFor(period: BillingPeriod): string {
  return period === "yearly" ? STRIPE_PRICE_ID_YEARLY : STRIPE_PRICE_ID_MONTHLY;
}

/**
 * The Stripe Price id for a plan and period (empty string if not configured).
 * «comision» is the historical per-seat price above — unchanged.
 */
export function priceIdForPlan(plan: PlanDePago, period: BillingPeriod): string {
  if (plan === "pro") return period === "yearly" ? STRIPE_PRICE_ID_PRO_YEARLY : STRIPE_PRICE_ID_PRO_MONTHLY;
  if (plan === "equipo") return period === "yearly" ? STRIPE_PRICE_ID_TEAM_YEARLY : STRIPE_PRICE_ID_TEAM_MONTHLY;
  return priceIdFor(period);
}

/**
 * Los Prices de los planes SIN comisión (para `planDelPrecio`): los que
 * configura este despliegue MÁS los anteriores de Pro y Equipo
 * (lib/billing/precios-anteriores.ts). Sin estos últimos, al pasar las
 * variables a los productos nuevos, la suscripción Pro viva de 15 € volvería a
 * contar como de la modalidad con comisión.
 */
export function preciosSinComision(): PreciosConfigurados {
  return {
    pro: unirIds([STRIPE_PRICE_ID_PRO_MONTHLY, STRIPE_PRICE_ID_PRO_YEARLY], idsDePreciosAnteriores("pro")),
    equipo: unirIds([STRIPE_PRICE_ID_TEAM_MONTHLY, STRIPE_PRICE_ID_TEAM_YEARLY], idsDePreciosAnteriores("equipo")),
  };
}
