import type Stripe from "stripe";

/**
 * ¿SE HA ACTIVADO YA? La consola lo mira en Stripe al abrir la lista de
 * invitaciones, en SOLO LECTURA y sin tocar el webhook: de las suscripciones
 * del programa (`metadata['programa']:'startups'`, en cualquier estado, con la
 * MISMA búsqueda que el histórico: lib/startups/renovacion.ts#leerElProgramaEnStripe),
 * el `vale_id` que abrió cada una y el dominio de la empresa. La misma
 * metadata que escribe el checkout (`parametrosDeLaSesion`).
 *
 * Si Stripe no contesta, la consola enseña lo que ya sabía y lo dice: no
 * inventa ni «activada» ni «no activada».
 */
export interface Activacion {
  /** Cuándo se creó la suscripción (unix, segundos). */
  creada: number;
  estado: string;
  /** `metadata.dominio`: la empresa (una vez por dominio), para casar un vale que ya no es el vigente. */
  dominio: string | null;
  /** El id de la suscripción (`sub_…`): con él se lee su renovación. */
  suscripcion: string;
}

/** Los estados de Stripe de una suscripción que ya terminó. */
const TERMINADA: ReadonlySet<string> = new Set(["canceled", "incomplete_expired"]);

/**
 * ¿Gana `nueva` a `previa` cuando las dos casan con el mismo vale o con el
 * mismo dominio? La viva antes que la terminada (una empresa que canceló y
 * volvió); entre dos iguales, la más reciente; a igual fecha, la primera que
 * se vio.
 */
function gana(nueva: Activacion, previa: Activacion): boolean {
  const viva = (a: Activacion) => (TERMINADA.has(a.estado) ? 0 : 1);
  if (viva(nueva) !== viva(previa)) return viva(nueva) > viva(previa);
  return nueva.creada > previa.creada;
}

/**
 * Las activaciones por `vale_id`, de las suscripciones del programa ya leídas
 * (una sola búsqueda por carga de página). Una suscripción sin `vale_id` no
 * casa con ninguna invitación (como siempre).
 */
export function activacionesDe(subs: readonly Stripe.Subscription[]): Map<string, Activacion> {
  const mapa = new Map<string, Activacion>();
  for (const sub of subs) {
    if (!sub?.id) continue;
    const valeId = sub.metadata?.vale_id;
    if (typeof valeId !== "string" || !valeId) continue;
    const dominio = typeof sub.metadata?.dominio === "string" && sub.metadata.dominio ? sub.metadata.dominio : null;
    const nueva: Activacion = { creada: sub.created, estado: sub.status, dominio, suscripcion: sub.id };
    const previa = mapa.get(valeId);
    if (!previa || gana(nueva, previa)) mapa.set(valeId, nueva);
  }
  return mapa;
}

export type ActivacionHallada = { valeId: string; activacion: Activacion };

/** Las activaciones por dominio EXACTO (el de la metadata), con la misma preferencia. */
export function activacionesPorDominio(activaciones: ReadonlyMap<string, Activacion>): Map<string, ActivacionHallada> {
  const porDominio = new Map<string, ActivacionHallada>();
  for (const [valeId, activacion] of activaciones) {
    if (!activacion.dominio) continue;
    const previa = porDominio.get(activacion.dominio);
    if (!previa || gana(activacion, previa.activacion)) porDominio.set(activacion.dominio, { valeId, activacion });
  }
  return porDominio;
}

/**
 * LA REGLA DE CASADO, una sola para las dos lecturas (marcar «activada» y su
 * renovación): por el vale VIGENTE de la invitación y, si no, por su dominio
 * exacto (un reenvío tardío o un enlace hecho a mano: una vez por empresa).
 * La renovación solo añade `buscarSuscripcionVigente` (abajo).
 */
export function buscarActivacion(
  inv: { vale_id: string | null; dominio: string },
  activaciones: ReadonlyMap<string, Activacion>,
  porDominio: ReadonlyMap<string, ActivacionHallada> = activacionesPorDominio(activaciones),
): ActivacionHallada | null {
  const vigente = inv.vale_id ? activaciones.get(inv.vale_id) : undefined;
  if (vigente) return { valeId: inv.vale_id!, activacion: vigente };
  return porDominio.get(inv.dominio) ?? null;
}

/**
 * De qué suscripción se lee la RENOVACIÓN de una invitación activada: la de
 * `buscarActivacion`, salvo que esa ya terminó y la misma empresa (su dominio
 * exacto) tiene otra del programa viva, abierta con otro vale (canceló y
 * volvió con un reenvío o un enlace hecho a mano): entonces la viva, que es la
 * que se renovará o no. Marcar «activada» sigue con `buscarActivacion`.
 */
export function buscarSuscripcionVigente(
  inv: { vale_id: string | null; dominio: string },
  activaciones: ReadonlyMap<string, Activacion>,
  porDominio: ReadonlyMap<string, ActivacionHallada> = activacionesPorDominio(activaciones),
): ActivacionHallada | null {
  const hallada = buscarActivacion(inv, activaciones, porDominio);
  if (!hallada || !TERMINADA.has(hallada.activacion.estado)) return hallada;
  const delDominio = porDominio.get(inv.dominio);
  return delDominio && !TERMINADA.has(delDominio.activacion.estado) ? delDominio : hallada;
}
