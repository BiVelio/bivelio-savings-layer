import type Stripe from "stripe";

import { STARTUPS } from "@/lib/billing/startups";

/**
 * ¿SE HA ACTIVADO YA? La consola lo mira en Stripe al abrir la lista de
 * invitaciones, en SOLO LECTURA y sin tocar el webhook: una búsqueda de las
 * suscripciones del programa (`metadata['programa']:'startups'`, en cualquier
 * estado) y, de cada una, el `vale_id` que la abrió y el dominio de la empresa.
 * La misma metadata que escribe el checkout (`parametrosDeLaSesion`).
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
}

export const CONSULTA_DEL_PROGRAMA = `metadata['programa']:'${STARTUPS.programa}'`;

export async function activacionesEnStripe(
  stripe: Pick<Stripe, "subscriptions">,
  opciones: { maxPaginas?: number } = {},
): Promise<Map<string, Activacion>> {
  const mapa = new Map<string, Activacion>();
  const maxPaginas = opciones.maxPaginas ?? 5;
  let pagina: string | undefined;
  for (let i = 0; i < maxPaginas; i++) {
    const r = await stripe.subscriptions.search({ query: CONSULTA_DEL_PROGRAMA, limit: 100, ...(pagina ? { page: pagina } : {}) });
    for (const sub of r.data) {
      const valeId = sub.metadata?.vale_id;
      const dominio = typeof sub.metadata?.dominio === "string" && sub.metadata.dominio ? sub.metadata.dominio : null;
      if (typeof valeId === "string" && valeId && !mapa.has(valeId)) mapa.set(valeId, { creada: sub.created, estado: sub.status, dominio });
    }
    if (!r.has_more || !r.next_page) break;
    pagina = r.next_page;
  }
  return mapa;
}
