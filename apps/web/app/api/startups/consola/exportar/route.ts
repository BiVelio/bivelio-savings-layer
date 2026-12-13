import { NextResponse } from "next/server";

import { estadoVisible, filaCsv } from "@/lib/startups/consola";
import { repoDeSupabase } from "@/lib/startups/datos";
import {
  COLUMNAS_CSV_DE_LA_RENOVACION,
  columnasCsvDeLaRenovacion,
  leerElProgramaEnStripe,
  renovacionDeLaInvitacion,
  type ProgramaEnStripe,
} from "@/lib/startups/renovacion";
import { noExiste, siFallaLaBase } from "@/lib/startups/rutas";
import { emisorDeLaPeticion } from "@/lib/startups/servidor";
import { getStripe } from "@/lib/stripe/client";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * GET /api/startups/consola/exportar — las invitaciones en CSV, para el
 * registro privado del programa (paso 3 de la operativa: `link_sent_on`,
 * `link_expires_on`, `vale_id`…). Solo el emisor con la consola encendida;
 * para todos los demás, 404. Cada valor pasa por `valorCsv`: lo que escribe un
 * tercero (la empresa) no se ejecuta como fórmula al abrirlo.
 *
 * LA RENOVACIÓN (el CEO, 13-12-2026: saber si se ingresará el año siguiente):
 * de cada invitación activada, `renewal_status`, `renews_on`,
 * `renewal_amount_eur` y `cancel_requested_on`, de UNA lectura de Stripe en
 * solo lectura y solo si hay alguna activada (lib/startups/renovacion.ts, la
 * misma de la lista). Si Stripe no contesta, el fichero sale igual, con
 * `stripe_unavailable` en esas filas. Aquí no se escribe nada.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const COLUMNAS = [
  "created_on",
  "partner_code",
  "company",
  "domain",
  "email",
  "status",
  "link_sent_on",
  "link_expires_on",
  "vale_id",
  "sends",
  "activation_date",
  "revoked_on",
  "last_error",
  ...COLUMNAS_CSV_DE_LA_RENOVACION,
];

export async function GET(): Promise<NextResponse> {
  const emisor = await emisorDeLaPeticion();
  if (!emisor) return noExiste();
  try {
    const repo = repoDeSupabase(createAdminClient());
    // Todas, por páginas: la API de datos devuelve como mucho 1000 filas por consulta.
    const [invitaciones, comunidades] = await Promise.all([repo.todasLasInvitaciones(), repo.comunidades()]);
    const codigo = new Map(comunidades.map((c) => [c.id, c.codigo]));
    const ahora = Date.now();
    let programa: ProgramaEnStripe | null = null;
    if (invitaciones.some((i) => i.estado === "activada")) {
      try {
        programa = await leerElProgramaEnStripe(getStripe(), ahora);
      } catch (err) {
        console.error("[startups/consola/exportar] no se pudo leer Stripe", { error: err instanceof Error ? err.name : "desconocido" });
      }
    }
    const filas = invitaciones.map((i) =>
      filaCsv([
        i.creada_en,
        codigo.get(i.comunidad_id) ?? "",
        i.empresa,
        i.dominio,
        i.email,
        estadoVisible(i, ahora),
        i.enviada_en ?? "",
        i.caduca_en ?? "",
        i.vale_id ?? "",
        i.envios,
        i.activada_en ?? "",
        i.revocada_en ?? "",
        i.ultimo_error ?? "",
        ...columnasCsvDeLaRenovacion(renovacionDeLaInvitacion(i, programa)),
      ]),
    );
    const csv = [filaCsv(COLUMNAS), ...filas].join("\r\n") + "\r\n";
    const dia = new Date(ahora).toISOString().slice(0, 10);
    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="untwice-startups-${dia}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return siFallaLaBase(err, "startups/consola/exportar");
  }
}

/** Cualquier otro método: no existe (un 405 delataría la ruta). */
async function OTRO(): Promise<NextResponse> {
  return noExiste();
}
export { OTRO as POST, OTRO as PUT, OTRO as PATCH, OTRO as DELETE, OTRO as OPTIONS };
