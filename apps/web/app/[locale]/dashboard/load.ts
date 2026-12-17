import { cache } from "react";

import { authConfigured } from "@/lib/supabase/env";
// Server Component: cliente de SOLO LECTURA. No puede persistir un token
// rotado, asi que tampoco debe provocar la rotacion — ver server.ts.
import { createReadOnlyClient } from "@/lib/supabase/server";
import { medirAsientos, type MedidaDeAsientos } from "@/lib/billing/asientos-usados";
import { createAdminClient } from "@/lib/supabase/admin";
import { resolverOrgSiExiste, orgParaElPanel } from "@/lib/org/resolver";
import { contarFilasReales, diagnosticar, type Visibilidad } from "@/lib/org/visibilidad";
import { alertar } from "@/lib/observabilidad/alerta";
import {
  getOrgContext,
  getShadowByModel,
  getUsageRollups,
  getUsageByModel,
  type OrgContext,
  type UsageRollup,
  type ModelDia,
  type ShadowModelDia,
  type ShadowReadStatus,
} from "./data";

export interface DashboardData {
  /** `emailConfirmado`: el correo de la sesión está verificado (`email_confirmed_at`). */
  user: { id: string; email: string | null; emailConfirmado: boolean } | null;
  ctx: OrgContext;
  usage: UsageRollup[];
  usageFailed: boolean;
  porModelo: ModelDia[];
  porModeloFailed: boolean;
  sombraPorModelo: ShadowModelDia[];
  sombraStatus: ShadowReadStatus;
  sombraFailed: boolean;
  /** `oculto` significa que las filas existen y este usuario no las ve. */
  visibilidad: Visibilidad;
  asientos: MedidaDeAsientos;
  orgId: string | null;
  orgFallo: boolean;
}

const EMPTY_CTX: OrgContext = {
  org: null,
  role: null,
  seats: null,
  subscription: null,
  license: null,
  serviceAccount: null,
};

/**
 * EL USUARIO CON SESIÓN Y SIN ORGANIZACIÓN (17-12-2026). Registrarse no crea la
 * organización: nace al reclamar Measure, al crear la clave de servicio o al pasar
 * por el pago (lib/org/resolver.ts). Hasta entonces no puede haber suscripción ni
 * licencia, así que `medir` es «sin-licencia» y el panel de instalación le da la
 * receta sin clave de licencia (WRAP_MEDIR): sin esto veía la de pago, con
 * `licenseKey`, que es la que se para a las 72 h sin respuesta de
 * savings.bivelio.com. Si resolver la organización FALLÓ (`orgFallo`) no se sabe
 * si paga: entonces `EMPTY_CTX` sin `medir`, y la receta de siempre.
 */
export function ctxSinOrganizacion(orgFallo: boolean): OrgContext {
  return orgFallo ? EMPTY_CTX : { ...EMPTY_CTX, medir: "sin-licencia" };
}

/** Load the signed-in user + org context + usage once per request. */
export const loadDashboard = cache(async (): Promise<DashboardData> => {
  const SIN_MEDIDA = { usados: null, rotacionEsteMes: false };
  const VACIO = {
    usage: [],
    usageFailed: false,
    porModelo: [],
    porModeloFailed: false,
    sombraPorModelo: [],
    sombraStatus: "empty" as ShadowReadStatus,
    sombraFailed: false,
    visibilidad: "desconocido" as Visibilidad,
    asientos: SIN_MEDIDA,
    orgId: null,
    orgFallo: false,
  };
  if (!authConfigured) return { user: null, ctx: EMPTY_CTX, ...VACIO };
  const supabase = await createReadOnlyClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { user: null, ctx: EMPTY_CTX, ...VACIO };
  let orgId: string | null = null;
  let orgFallo = false;
  try {
    orgId = orgParaElPanel(await resolverOrgSiExiste(createAdminClient(), user.id));
  } catch (err) {
    console.error("[dashboard] no se pudo resolver la organización:", err);
    orgFallo = true;
  }
  if (!orgId) {
    return {
      user: { id: user.id, email: user.email ?? null, emailConfirmado: Boolean(user.email_confirmed_at) },
      ctx: ctxSinOrganizacion(orgFallo),
      ...VACIO,
      orgFallo,
    };
  }
  const [ctx, usage, porModelo, sombra, asientos] = await Promise.all([
    getOrgContext(supabase, orgId, user.id),
    getUsageRollups(supabase, orgId),
    getUsageByModel(supabase, orgId),
    getShadowByModel(supabase, orgId, createAdminClient()),
    medirAsientos(orgId),
  ]);
  let visibilidad: Visibilidad = "con_datos";
  if (!usage.failed && usage.rows.length === 0) {
    const desde = new Date(Date.now() - 120 * 86_400_000).toISOString().slice(0, 10);
    const reales = await contarFilasReales(createAdminClient(), orgId, desde);
    visibilidad = diagnosticar(0, reales);
    if (visibilidad === "oculto") {
      await alertar({
        nivel: "critico",
        asunto: "El panel de un cliente está VACÍO pero sus filas de uso existen (RLS)",
        detalle: { orgId, userId: user.id, filasReales: reales },
        // Por organización: se comprueba en CADA carga del panel, y recargarlo no es un caso nuevo.
        limite: { clave: `panel:vacio:${orgId}`, ventanaMs: 3_600_000 },
      });
    }
  } else if (usage.failed) {
    visibilidad = "desconocido";
  }

  return {
    user: { id: user.id, email: user.email ?? null, emailConfirmado: Boolean(user.email_confirmed_at) },
    ctx,
    usage: usage.rows,
    usageFailed: usage.failed,
    porModelo: porModelo.rows,
    porModeloFailed: porModelo.failed,
    sombraPorModelo: sombra.rows,
    sombraStatus: sombra.status,
    sombraFailed: sombra.failed,
    visibilidad,
    asientos,
    orgId,
    orgFallo: false,
  };
});
