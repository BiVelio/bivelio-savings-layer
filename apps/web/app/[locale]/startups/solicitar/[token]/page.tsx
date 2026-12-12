import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { cookiesDelAcceso } from "@/app/components/acceso/cookies-del-acceso";
import { PRECIOS_DE_LOS_PLANES } from "@/lib/billing/planes";
import { STARTUPS } from "@/lib/billing/startups";
import { formatearPrecio } from "@/lib/format/precio";
import { admiteSolicitudes, consolaEncendida, esFormaDeToken, huellaDeToken } from "@/lib/startups/consola";
import { repoDeSupabase } from "@/lib/startups/datos";
import { createAdminClient } from "@/lib/supabase/admin";

import { FormularioDeSolicitud } from "./FormularioDeSolicitud";

// Las dos hojas de las páginas de acceso (el marco, la tarjeta, los campos y
// sus piezas de affectUI), como la invitación. Ver la cabecera de
// `app/components/acceso/acceso.css`.
import "@/app/components/acceso/acceso.css";
import "@/vendor/affectui/affectui-acceso.css";

/**
 * EL FORMULARIO PÚBLICO DE UNTWICE FOR STARTUPS: el enlace privado que el
 * emisor da a cada comunidad. Sin sesión. La página NO nombra a la comunidad
 * ni a ningún socio: dice «UnTwice for Startups» y nada más.
 *
 * Solo existe con BVSALA_STARTUPS_CONSOLA=1 y con un token de una comunidad
 * activa que admite solicitudes; si no, 404 (lo mismo para un token
 * inventado, retirado o de una comunidad en pausa: nadie sabe qué hubo).
 * Mirarlo es una LECTURA: un escáner de enlaces que lo abra no cambia nada.
 * La solicitud se manda por POST desde el cliente (/api/startups/solicitar).
 */
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "startupsSolicitud" });
  // Lleva una credencial en la URL: fuera del índice.
  return { title: t("metaTitle"), robots: { index: false, follow: false }, referrer: "no-referrer" as const };
}

export default async function PaginaDeSolicitud({ params }: { params: Promise<{ locale: string; token: string }> }) {
  const { locale, token } = await params;
  setRequestLocale(locale);
  // El interruptor primero: con la consola apagada esta ruta no existe (404), pase lo que pase en la URL.
  if (!consolaEncendida()) notFound();
  // Next ya decodifica el segmento; un token base64url nunca necesita otra pasada, y una secuencia
  // rota («%») no debe convertirse en un 500.
  if (!esFormaDeToken(token)) notFound();
  const crudo = token;
  let admite = false;
  try {
    const comunidad = await repoDeSupabase(createAdminClient()).comunidadPorHuella(huellaDeToken(crudo));
    admite = comunidad !== null && admiteSolicitudes(comunidad);
  } catch (err) {
    console.error("[startups/solicitar] no se pudo leer la comunidad", { error: err instanceof Error ? err.name : "desconocido" });
  }
  if (!admite) notFound();
  // Lo que se paga hoy al activar (#688): cero en la moneda de Team anual, la de
  // la renovación. Sin leer Stripe: esta página es pública y no lo necesita.
  const hoy = formatearPrecio(locale, { amount: 0, currency: PRECIOS_DE_LOS_PLANES.equipo.yearly.currency });
  return <FormularioDeSolicitud token={crudo} avisos={STARTUPS.diasDeAviso} hoy={hoy} cookies={await cookiesDelAcceso(locale)} />;
}
