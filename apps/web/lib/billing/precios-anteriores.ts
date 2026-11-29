import type { PeriodoDePago, PlanDePago } from "./planes";

/**
 * EL CATÁLOGO ANTERIOR DE SAVINGS EN STRIPE — lo que hay que seguir
 * reconociendo cuando las variables de entorno apunten a los precios nuevos.
 *
 * POR QUÉ EXISTE (30-11-2026). Para la oferta Black Friday (lib/billing/oferta.ts)
 * el dueño crea en Stripe productos NUEVOS de Savings, uno Pro y uno Team, y
 * STRIPE_PRICE_ID_PRO_* / STRIPE_PRICE_ID_TEAM_* pasan a apuntar a sus precios.
 * Los productos viejos se archivan después, pero sus suscripciones vivas se
 * QUEDAN como están (cuatro clientes: uno en Pro a 15 € y tres en la modalidad
 * antigua de 4 €). Todo lo que identificaba una suscripción por las variables
 * de entorno dejaría de reconocerlas, y cada sitio falla a su manera:
 *
 *   · el webhook descartaría sus eventos como «ajenos» (renovaciones sin
 *     licencia nueva, cancelaciones sin revocar: lib/stripe/atribucion.ts);
 *   · `planDelPrecio` devolvería «comision» para el Pro de 15 €: su ingesta se
 *     trataría como de la modalidad con comisión y el cierre le calcularía una
 *     comisión que su plan no lleva (lib/billing/plan-de-la-org.ts);
 *   · la guardia anti-doble-cobro del checkout le dejaría comprar otra vez;
 *   · el cron del exceso de asientos dejaría de saber su tarifa.
 *
 * Los ids NO son secretos: son el catálogo público de la cuenta (cualquiera
 * los ve en una factura o en una sesión de Checkout). Viven aquí, en un único
 * módulo con su prueba, y no en una variable de entorno que alguien pueda
 * vaciar al cambiar las otras. Se AÑADEN a lo que dicen las variables; nunca
 * las sustituyen.
 *
 * `periodo` es `null` cuando no consta con certeza de qué período es el precio:
 * sin período no se supone una tarifa (lib/billing/cobro-asientos.ts lo deja
 * en `omitido_sin_precio`, que es lo prudente).
 */

export interface PrecioAnterior {
  id: string;
  plan: PlanDePago;
  periodo: PeriodoDePago | null;
  /** Lo que es, para quien lea esto dentro de un año. */
  nota: string;
}

/** «BiVelio Savings Layer - Monthly seat» y «BiVelio Savings Layer - Annual Seat». */
export const PRODUCTOS_ANTERIORES_DE_SAVINGS: readonly string[] = ["prod_V2XQ3HkuqepJ2O", "prod_V2XSsOHaWcyKrZ"];

export const PRECIOS_ANTERIORES_DE_SAVINGS: readonly PrecioAnterior[] = [
  // Pro, con suscripción viva (un cliente a 15 € por asiento y mes).
  { id: "price_1UcOYr5lUVVCfG5dCXDOXGKS", plan: "pro", periodo: "monthly", nota: "Pro, 15 € por asiento y mes" },
  { id: "price_1UcOYt5lUVVCfG5dgUbUUMeA", plan: "pro", periodo: "yearly", nota: "Pro, 150 € por asiento y año" },
  // Team: en Stripe están MAL (por asiento a 0 €, sin tramos). Se reconocen
  // como Equipo para no dejar a nadie «sin plan», pero sin período: el cron
  // del exceso no cobra nada con ellos (y si lo intentara, su verificación
  // contra los tramos publicados lo mandaría a revisión humana).
  { id: "price_1UcOZX5lUVVCfG5dmqbnMBZF", plan: "equipo", periodo: null, nota: "Team (precio mal creado: por asiento a 0 €)" },
  { id: "price_1UcOZZ5lUVVCfG5dKxh2XQJd", plan: "equipo", periodo: null, nota: "Team (precio mal creado: por asiento a 0 €)" },
  // La modalidad antigua con comisión (cerrada a clientes nuevos desde el
  // 29-09-2026), con suscripciones vivas. `planDelPrecio` ya la trata como
  // «comision» por defecto; aquí está para que el webhook y la guardia del
  // checkout la sigan reconociendo como nuestra.
  { id: "price_1U41Wx5lUVVCfG5dWVP3AVqG", plan: "comision", periodo: "monthly", nota: "Modalidad con comisión, 4 € por asiento y mes" },
  { id: "price_1U2SLD5lUVVCfG5dTrVOZIao", plan: "comision", periodo: "monthly", nota: "Modalidad con comisión, 4 € por asiento y mes" },
  { id: "price_1U41Wy5lUVVCfG5dkaBZtftf", plan: "comision", periodo: "yearly", nota: "Modalidad con comisión, 39 € por asiento y año" },
  { id: "price_1U2SNA5lUVVCfG5dpqD5x2AQ", plan: "comision", periodo: "yearly", nota: "Modalidad con comisión, 39 € por asiento y año" },
];

/** Los ids de los precios anteriores; de un plan, si se pide. */
export function idsDePreciosAnteriores(plan?: PlanDePago): string[] {
  return PRECIOS_ANTERIORES_DE_SAVINGS.filter((p) => plan == null || p.plan === plan).map((p) => p.id);
}

/** El precio anterior con ese id, o `null`. */
export function precioAnterior(id: string | null | undefined): PrecioAnterior | null {
  if (!id) return null;
  return PRECIOS_ANTERIORES_DE_SAVINGS.find((p) => p.id === id) ?? null;
}

/** Une listas de ids sin repetir y sin vacíos, en el orden en que llegan. */
export function unirIds(...listas: ReadonlyArray<readonly string[]>): string[] {
  return [...new Set(listas.flat().filter(Boolean))];
}
