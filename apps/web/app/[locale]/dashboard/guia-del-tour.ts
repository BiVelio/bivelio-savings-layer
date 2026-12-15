import { createHash } from "node:crypto";

import type { ModalidadDePago, PlanDelTour } from "@/app/components/app/tour-pasos";
import type { PreciosConfigurados } from "@/lib/billing/planes";

import type { OrgContext } from "./data";
import { planConNombre } from "./plan-de-pago";

/**
 * QUÉ GUÍA LE TOCA A QUIEN MIRA — decidido en el SERVIDOR, de la misma lectura
 * que pinta la píldora de la barra (`planDeLaBarra`) y la tarjeta de Measure
 * (`ctx.medir`), para que la guía no pueda contar un plan distinto del que
 * dice la pantalla.
 *
 *   · `base`: sin sesión (un despliegue sin autenticación, en local), la
 *     organización NO se pudo leer (`orgFallo`) o se leyó a medias
 *     (`ctx.lecturaFallida`), o el cobro sigue en curso (`incomplete`:
 *     un adeudo SEPA tarda días). Una lectura fallida no es «el gratuito», y
 *     decir «Gratis» a quien acaba de pagar es contradecirse con el aviso de
 *     cobro: la guía no nombra ningún plan.
 *   · `pro` / `team`: `plan` es `pro` o `enterprise`. Team se reconoce por el
 *     PRECIO de su suscripción (el webhook escribe `pro` para los dos), con la
 *     MISMA lectura que la etiqueta de la barra y la tarjeta de Cuenta
 *     (`planConNombre`, `plan-de-pago.ts`); un precio de Pro da la modalidad
 *     `pro`, y Enterprise, la modalidad con comisión o un precio que este
 *     despliegue no conoce, `otro` (la guía no afirma entonces cómo se
 *     factura: remite al Extracto).
 *   · `measure`: solo la licencia gratuita Measure (`ctx.medir`).
 *   · `sinPlan`: con sesión y sin ninguna licencia viva (también quien aún no
 *     tiene organización).
 *
 * Un plan del esquema que este código no conozca va a `base`, igual que la
 * píldora no inventa un nombre.
 */
export function guiaDelTour(
  e: { conSesion: boolean; ctx: OrgContext; orgFallo: boolean },
  precios: PreciosConfigurados,
): { guia: PlanDelTour; modalidad: ModalidadDePago | null } {
  const BASE = { guia: "base" as const, modalidad: null };
  // `ctx.lecturaFallida` (15-12-2026): la organización se resolvió, pero una
  // lectura de su contexto falló; sin ella, la guía caía en «sin plan».
  if (!e.conSesion || e.orgFallo || e.ctx.lecturaFallida) return BASE;
  const { ctx } = e;
  if (!ctx.org) return { guia: "sinPlan", modalidad: null };
  const plan = ctx.org.plan;
  if (plan === "enterprise") return { guia: "pro", modalidad: "otro" };
  if (plan === "pro") {
    const nombre = planConNombre(ctx, precios);
    if (nombre === "team") return { guia: "team", modalidad: "team" };
    return { guia: "pro", modalidad: nombre === "pro" ? "pro" : "otro" };
  }
  if (plan !== "free") return BASE;
  if (ctx.subscription?.status === "incomplete") return BASE;
  if (ctx.medir === "solo-medir") return { guia: "measure", modalidad: null };
  // Una licencia de pago viva con la organización en `free` (una cancelación
  // a medio procesar): ni «sin plan» ni un plan que la barra no dice.
  if (ctx.medir === "de-pago") return BASE;
  return { guia: "sinPlan", modalidad: null };
}

/**
 * EL ÁMBITO DE LA MARCA «YA VISTA»: un resumen del id de usuario, para que dos
 * cuentas en el mismo navegador no se marquen la una a la otra. Nunca el id ni
 * el correo: 16 cifras hexadecimales de un SHA-256 con prefijo propio, que no
 * sirven para nada fuera de esta clave de `localStorage`.
 */
export function ambitoDelTour(userId: string | null | undefined): string | null {
  if (!userId) return null;
  return createHash("sha256").update(`bvsala-tour:${userId}`).digest("hex").slice(0, 16);
}
