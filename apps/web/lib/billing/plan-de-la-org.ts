import { planDelPrecio, llevaComision, type PreciosConfigurados } from "./planes";

/**
 * ¿QUÉ ORGANIZACIONES NO LLEVAN COMISIÓN POR SU PLAN?
 *
 * Pro y Equipo (lib/billing/planes.ts) no llevan comisión. El cierre y la
 * facturación ya saben no cobrarla a una organización EXENTA
 * (`organizations.comision_exenta`); esta pieza añade las que están en un plan
 * sin comisión, para que las dos verjas —el cargo 0 del cierre de las 05:00 y
 * la segunda pasada de las 07:00— las traten igual. El extracto sigue
 * enseñando la comisión que habría aplicado en la modalidad con comisión.
 *
 * Se decide por el PRICE ID de la suscripción (el catálogo de Stripe), no por
 * un metadato: la misma doctrina que lib/stripe/atribucion.ts. Y por defecto
 * NADA cambia: sin Prices de Pro/Equipo configurados, o con un price id que no
 * es de ellos, la organización sigue en la modalidad con comisión — quien la
 * tiene hoy no nota nada.
 */

/** Estados en los que una suscripción da derecho al plan (los de `planForStatus` del webhook). */
export const ESTADOS_CON_PLAN: readonly string[] = ["active", "trialing", "past_due"];

export interface SuscripcionDeOrg {
  org_id: string;
  price_id: string | null;
  status: string;
}

/** Las organizaciones con una suscripción viva en un plan SIN comisión. */
export function orgsSinComisionPorPlan(
  suscripciones: readonly SuscripcionDeOrg[],
  precios: PreciosConfigurados,
): Set<string> {
  const fuera = new Set<string>();
  for (const s of suscripciones) {
    if (!ESTADOS_CON_PLAN.includes(s.status)) continue;
    if (!llevaComision(planDelPrecio(s.price_id, precios))) fuera.add(String(s.org_id));
  }
  return fuera;
}

/** Todos los price ids de planes sin comisión (vacío = no hay nada que consultar). */
export function idsSinComision(precios: PreciosConfigurados): string[] {
  return [...precios.pro, ...precios.equipo];
}

// ── LA LICENCIA GRATUITA «MEDIR» NUNCA LLEVA COMISIÓN ────────────────────────
//
// Hasta la 1.2.3 una organización que solo tenía Medir no podía generar comisión
// por una única razón: la ingesta ponía su ahorro a cero antes de guardarlo
// (`neutralizarParaMedir`). Desde la 1.2.4 Medir ahorra de verdad y ese ahorro
// se GUARDA para su panel, así que el candado ya no puede ser «no hay ahorro»:
// pasa a ser «esta organización no paga comisión», dicho en las dos verjas del
// cobro (el cargo 0 del cierre y la segunda pasada de la facturación).
//
// La comisión es de UNA modalidad cerrada a clientes nuevos desde el 2026-09-29
// (lib/billing/planes.ts), el mismo día que nació Medir. Una organización lleva
// comisión solo si tiene o tuvo una suscripción de esa modalidad; a esas no se
// les toca nada (ni el cierre, ni el extracto, ni la ingesta: ver
// `tieneHistoriaDeComision`). El resto de organizaciones con licencia Medir
// quedan exentas, ahorren lo que ahorren.

/** Una fila de `subscriptions`, en CUALQUIER estado (también canceladas). */
export interface SuscripcionConPrecio {
  org_id?: string;
  price_id?: string | null;
}

/**
 * ¿Tiene o TUVO esta organización la modalidad con comisión? Mira TODAS sus
 * suscripciones, vivas o no: una cancelada sigue contando (su último mes pagado
 * se cierra con comisión, como siempre).
 *
 * Conservador a propósito, como `planDelPrecio`: lo que no es un Price de Pro o
 * de Equipo configurado en este despliegue (un price id desconocido, uno nulo, o
 * un despliegue sin esos Prices) cuenta como comisión. Equivocarse hacia este
 * lado deja a la organización exactamente como estaba antes de la 1.2.4.
 */
export function tieneHistoriaDeComision(
  suscripciones: readonly SuscripcionConPrecio[],
  precios: PreciosConfigurados,
): boolean {
  return suscripciones.some((s) => llevaComision(planDelPrecio(s.price_id, precios)));
}

/** Una licencia Medir (plan `measure`), viva o no. */
export interface LicenciaMedirDeOrg {
  org_id: string;
  issued_at?: string | null;
}

/**
 * Las organizaciones EXENTAS de comisión por la licencia gratuita Medir en un
 * período: tienen una licencia Medir emitida antes del fin del período y NO
 * tienen ni tuvieron la modalidad con comisión.
 *
 * `finDelPeriodo` es el primer día del período siguiente (YYYY-MM-DD, exclusivo).
 * `suscripciones` son TODAS las filas (cualquier estado), no solo las vivas.
 */
export function orgsExentasPorMedir(
  licenciasMedir: readonly LicenciaMedirDeOrg[],
  suscripciones: readonly SuscripcionConPrecio[],
  precios: PreciosConfigurados,
  finDelPeriodo: string,
): Set<string> {
  const limite = Date.parse(`${finDelPeriodo}T00:00:00Z`);
  const conComision = new Set<string>();
  for (const s of suscripciones) {
    if (s.org_id && tieneHistoriaDeComision([s], precios)) conComision.add(String(s.org_id));
  }
  const exentas = new Set<string>();
  for (const l of licenciasMedir) {
    const emitida = Date.parse(l.issued_at ?? "");
    // Sin fecha legible no se puede situar en el período: no exime (falla hacia «como antes»).
    if (Number.isNaN(emitida) || Number.isNaN(limite) || emitida >= limite) continue;
    const org = String(l.org_id);
    if (!conComision.has(org)) exentas.add(org);
  }
  return exentas;
}

// ── LA TERCERA VERJA: SOLO PAGA COMISIÓN QUIEN TUVO LA MODALIDAD CON COMISIÓN ─
//
// Las dos verjas de arriba son listas NEGATIVAS: eximen a quien está en Pro o
// Equipo, o en Medir sin historia de comisión, y todo lo demás «lleva comisión»
// (`planDelPrecio`). La verificación de la 1.2.4 (21-11-2026), con la cadena
// entera (ingesta → base real → cierre → facturación), encontró 8 caminos por
// los que esa regla factura comisión a quien NUNCA la contrató este mes: Pro en
// `unpaid`, Pro cancelado el día 1 de madrugada, Enterprise o piloto a mano,
// Pro con `price_id` nulo, ex-comisión que pasa por Pro y cancela, Pro sin vuelta
// a Medir, Medir con un precio hecho a mano y ex-comisión en gracia.
//
// Esta verja es la lista POSITIVA: solo se factura comisión a una organización
// con una suscripción de un precio de la modalidad con comisión
// (STRIPE_PRICE_ID_MONTHLY / _YEARLY y STRIPE_PRICE_IDS_EXTRA) cuyo período
// llegue al período facturado. Lo demás no se cobra solo: alerta y revisión
// humana. Solo puede cobrar MENOS que sin ella, nunca más.

/** Una fila de `subscriptions` con su precio y el fin de su período, en CUALQUIER estado. */
export interface SuscripcionConFinDePeriodo {
  price_id?: string | null;
  current_period_end?: string | null;
  /**
   * Para fijar CUÁNDO TERMINÓ una cancelada (ver `finDeLaSuscripcion`): el
   * estado, el día de la baja (0004) y el `event.created` del último evento de
   * Stripe aplicado a la fila (0012). Sin ellos la regla es la de siempre.
   */
  status?: string | null;
  canceled_at?: string | null;
  last_event_at?: string | null;
}

/** Las columnas que la tercera verja y el panel leen de `subscriptions`. */
export const COLUMNAS_DE_LA_TERCERA_VERJA = "price_id, current_period_end, status, canceled_at, last_event_at";

/**
 * Hasta cuándo llegó una suscripción (ms UTC), o `null` si no hay fecha.
 *
 * Por defecto, su `current_period_end`. Pero una CANCELADA DE INMEDIATO conserva
 * el `current_period_end` del ciclo que tenía pagado —a menudo del mes
 * siguiente, o de meses después si era anual—, aunque terminó el día de la
 * baja. Con la fecha de fin de ciclo a secas, la tercera verja la daba por viva
 * el mes siguiente y facturaba comisión sobre los días en que la organización
 * ya estaba en Pro o en Equipo (que sí miden ahorro). Por eso, para una fila
 * `canceled` con `last_event_at`:
 *
 *   fin = min(current_period_end, max(canceled_at, min(current_period_end, last_event_at)))
 *
 * · `last_event_at` NO es el instante exacto de la baja: es el `event.created`
 *   del ÚLTIMO evento de Stripe aplicado a la fila. El webhook escribe el
 *   `status` que trae la suscripción en CUALQUIER evento que la lleva
 *   (`customer.subscription.created/updated/deleted`, el checkout, el
 *   `invoice.paid` que la relee), no solo en el de baja; y `canceled` solo es
 *   pegajoso frente a un evento del MISMO segundo (lib/stripe/guardia-orden.ts):
 *   uno estrictamente posterior sobre una suscripción ya cancelada vuelve a
 *   escribir `canceled` y ADELANTA `last_event_at`.
 * · Y también puede quedar ANTES del fin real: un evento VIEJO (creado antes de
 *   la baja y entregado tarde) que relee una suscripción ya cancelada en Stripe
 *   escribe `canceled` con su propio `event.created`, y hasta que se aplica el
 *   `deleted` la fila dice `canceled` con un `last_event_at` anterior a la
 *   baja. En una cancelada a fin de ciclo (`canceled_at` es el día en que se
 *   PIDIÓ) la fórmula da entonces un fin anterior al real. Ese error falla
 *   hacia «no facturar y alertar»: la tercera verja no emite la factura y deja
 *   su alerta para revisarla a mano; nunca cobra de más.
 * · LÍMITE CONOCIDO: si un evento posterior a la baja mueve `last_event_at`, el
 *   fin se alarga con él hasta, como mucho, `current_period_end`, y entonces la
 *   corrección se queda en la regla de main (cobra como antes, nunca más). El
 *   arreglo limpio es guardar el `ended_at` de Stripe en su propia columna, y
 *   eso es una migración: fuera de este alcance.
 * · Cancelada a fin de ciclo: el evento llega en `current_period_end` y el fin
 *   es esa fecha, como siempre, con `cancel_at_period_end` a true o a false.
 * · Nunca pasa de `current_period_end`: solo puede ADELANTAR el fin, es decir,
 *   cobrar menos que antes, nunca más.
 * · Sin `last_event_at` (fila anterior a 0012) o sin estado: la regla de siempre.
 */
function finDeLaSuscripcion(s: SuscripcionConFinDePeriodo): number | null {
  const finDeCiclo = Date.parse(s.current_period_end ?? "");
  if (Number.isNaN(finDeCiclo)) return null;
  if (s.status !== "canceled") return finDeCiclo;
  const ultimoEvento = Date.parse(s.last_event_at ?? "");
  if (Number.isNaN(ultimoEvento)) return finDeCiclo;
  const baja = Date.parse(s.canceled_at ?? "");
  const fin = Number.isNaN(baja) ? Math.min(finDeCiclo, ultimoEvento) : Math.max(baja, Math.min(finDeCiclo, ultimoEvento));
  return Math.min(finDeCiclo, fin);
}

/**
 * Los price ids de la modalidad CON comisión: cada argumento puede traer varios
 * separados por comas (STRIPE_PRICE_IDS_EXTRA); se trocean, se recortan y se
 * descartan los vacíos. Un salto de línea final en la variable de entorno no
 * puede dejar fuera a nadie.
 */
export function idsConComision(...variables: ReadonlyArray<string | null | undefined>): string[] {
  return variables
    .flatMap((v) => (v ?? "").split(","))
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * ¿Tuvo esta organización la modalidad con comisión en el período `YYYY-MM`?
 * Sí si alguna de sus suscripciones lleva uno de `ids` y su fin
 * (`finDeLaSuscripcion`: el `current_period_end`, o el día de la baja si se
 * canceló de inmediato) es POSTERIOR al primer instante del período (o es nulo:
 * sin fecha, no se le quita la comisión a quien la tiene). Una fecha ilegible no
 * cuenta: equivocarse hacia este lado solo deja una factura sin emitir, con su
 * alerta.
 */
export function tuvoComisionEnElPeriodo(
  suscripciones: readonly SuscripcionConFinDePeriodo[],
  ids: readonly string[],
  periodo: string,
): boolean {
  return tuvoComisionDesde(suscripciones, ids, Date.parse(`${periodo}-01T00:00:00Z`));
}

/**
 * La misma regla con un instante cualquiera (ms UTC): ¿alguna suscripción de
 * la modalidad con comisión tiene su período abierto DESPUÉS de `desdeMs`? El
 * panel la usa para no decir «nunca se factura» sobre días que sí entran en una
 * comisión.
 */
export function tuvoComisionDesde(
  suscripciones: readonly SuscripcionConFinDePeriodo[],
  ids: readonly string[],
  desdeMs: number,
): boolean {
  if (ids.length === 0 || Number.isNaN(desdeMs)) return false;
  return suscripciones.some((s) => {
    const precio = (s.price_id ?? "").trim();
    if (!precio || !ids.includes(precio)) return false;
    if (s.current_period_end == null || s.current_period_end === "") return true;
    const fin = finDeLaSuscripcion(s);
    return fin !== null && fin > desdeMs;
  });
}

/** Una fila de `subscriptions` de cualquier organización, para el cierre. */
export interface SuscripcionDeOrgConFin extends SuscripcionConFinDePeriodo {
  org_id?: string | null;
}

/**
 * Estados de una suscripción que ya TERMINÓ y no vuelve: solo una fila de
 * comisión en uno de ellos puede contar como «no llega al período».
 */
export const ESTADOS_TERMINADOS: readonly string[] = ["canceled", "incomplete_expired"];

/**
 * Estados de un Pro o Equipo que llegó a ACTIVARSE (vivo, en impago o ya
 * cancelado). Fuera quedan `incomplete` e `incomplete_expired`: el checkout que
 * nunca se pagó.
 */
export const ESTADOS_DE_UN_PLAN_ACTIVADO: readonly string[] = ["active", "trialing", "past_due", "unpaid", "canceled"];

/**
 * ¿Llega este Pro o Equipo ACTIVADO al período que empieza en `inicioMs`?
 *
 *   · vivo o en impago (active, trialing, past_due, unpaid): su
 *     `current_period_end`, legible, es igual o posterior al inicio;
 *   · cancelado: su fin (`finDeLaSuscripcion`), legible, es posterior al primer
 *     instante del período.
 * Lo demás no llega: otro estado, una fecha ilegible o un período ilegible.
 * Un Pro cancelado en junio, o un Equipo impagado cuyo ciclo se quedó en junio,
 * no dicen nada de noviembre: esa organización sigue como en main.
 */
function proOEquipoLlegaAlPeriodo(s: SuscripcionConFinDePeriodo, inicioMs: number): boolean {
  if (Number.isNaN(inicioMs) || !ESTADOS_DE_UN_PLAN_ACTIVADO.includes(s.status ?? "")) return false;
  if (s.status === "canceled") {
    const fin = finDeLaSuscripcion(s);
    return fin !== null && fin > inicioMs;
  }
  const finDeCiclo = Date.parse(s.current_period_end ?? "");
  return !Number.isNaN(finDeCiclo) && finDeCiclo >= inicioMs;
}

/**
 * LAS QUE EL CIERRE YA PUEDE SELLAR A 0: organizaciones que la tercera verja
 * nunca facturaría en el período y de las que no hay nada que revisar.
 *
 * Hasta aquí el cierre solo daba cargo 0 al Pro o Equipo VIVO en el instante del
 * cierre. Un Pro cancelado a mitad de mes o un Equipo `unpaid` se sellaban CON
 * cargo; la tercera verja paraba la factura, pero el extracto inmutable le
 * enseñaba al cliente una comisión «pendiente» que nadie le iba a cobrar, y cada
 * mes saltaba una alerta crítica. El precio publicado dice lo contrario: Pro y
 * Team no la llevan nunca, y su extracto la enseña solo como referencia.
 *
 * Entra la organización que cumple TODO esto, y nada más:
 *   · TODAS sus filas son de un Price conocido —Pro o Equipo, o de la lista de
 *     comisión—, leído con su `price_id` tal cual, sin recortar, como
 *     `planDelPrecio` en main;
 *   · tiene al menos un Pro o Equipo que llegó a ACTIVARSE
 *     (`ESTADOS_DE_UN_PLAN_ACTIVADO`) y que LLEGA al período
 *     (`proOEquipoLlegaAlPeriodo`): un checkout de Pro abandonado
 *     (`incomplete`, `incomplete_expired`) no es historia de Pro, y un Pro
 *     cancelado o un Equipo impagado meses antes no dicen nada de este mes;
 *   · todas sus filas de comisión están TERMINADAS (`ESTADOS_TERMINADOS`) y con
 *     un `current_period_end` legible, y ninguna llega al período
 *     (`tuvoComisionEnElPeriodo`). Una de comisión VIVA (active, past_due,
 *     trialing, unpaid…) con un `current_period_end` rancio en la base, o una
 *     con la fecha ilegible, deja duda: no se puede dar por acabada.
 * Es la misma decisión que la tercera verja, adelantada al cierre SOLO donde no
 * hay duda. Todo lo demás sigue EXACTAMENTE como en main (se sella con cargo y
 * la tercera verja lo para con su alerta para revisarlo a mano):
 *   · un Price desconocido o nulo en cualquier fila;
 *   · sin ninguna suscripción (Enterprise o piloto a mano), o con solo un
 *     checkout de Pro abandonado o solo una comisión cancelada hace meses;
 *   · un Pro o Equipo que terminó ANTES del período (cancelado en junio, o
 *     impagado con su ciclo parado en junio) y ahorro medido este mes: cargo y
 *     alerta de la tercera verja, como en main;
 *   · una de comisión viva o con fecha ilegible, aunque su fecha no llegue;
 *   · una de comisión que llega al período, sola o junto a Pro o Equipo: el mes
 *     mixto sigue exactamente como antes.
 * Nunca cambia lo que se factura: solo lo que dice el extracto sellado.
 */
export function orgsSinComisionEnElPeriodo(
  suscripciones: readonly SuscripcionDeOrgConFin[],
  precios: PreciosConfigurados,
  idsComision: readonly string[],
  periodo: string,
): Set<string> {
  const porOrg = new Map<string, SuscripcionDeOrgConFin[]>();
  for (const s of suscripciones) {
    if (!s.org_id) continue;
    const id = String(s.org_id);
    porOrg.set(id, [...(porOrg.get(id) ?? []), s]);
  }
  const inicioDelPeriodo = Date.parse(`${periodo}-01T00:00:00Z`);
  // El price_id tal cual, sin recortar: Pro o Equipo exactamente como los
  // reconoce `planDelPrecio` en main; con espacios, la fila es desconocida.
  const esComision = (s: SuscripcionDeOrgConFin) => idsComision.includes(s.price_id ?? "");
  const esProOEquipo = (s: SuscripcionDeOrgConFin) => !llevaComision(planDelPrecio(s.price_id, precios));
  const fuera = new Set<string>();
  for (const [org, filas] of porOrg) {
    const todasConocidas = filas.every((s) => esProOEquipo(s) || esComision(s));
    const conProOEquipoEnElPeriodo = filas.some((s) => esProOEquipo(s) && proOEquipoLlegaAlPeriodo(s, inicioDelPeriodo));
    const comisionTerminada = filas
      .filter(esComision)
      .every((s) => ESTADOS_TERMINADOS.includes(s.status ?? "") && !Number.isNaN(Date.parse(s.current_period_end ?? "")));
    if (todasConocidas && conProOEquipoEnElPeriodo && comisionTerminada && !tuvoComisionEnElPeriodo(filas, idsComision, periodo)) {
      fuera.add(org);
    }
  }
  return fuera;
}
