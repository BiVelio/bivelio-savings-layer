/**
 * ¿Termina la suscripción al final del periodo en curso sin renovarse? Clásico: `cancel_at_period_end`.
 * Flexible: `cancel_at` en el fin del periodo (o antes).
 */
export function cancelaAlFinDelPeriodo(
  sub: { cancel_at_period_end?: boolean | null; cancel_at?: number | null },
  periodEnd: number | null,
): boolean {
  if (sub.cancel_at_period_end) return true;
  return sub.cancel_at != null && periodEnd != null && sub.cancel_at <= periodEnd;
}
