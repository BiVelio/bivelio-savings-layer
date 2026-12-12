import { Suspense } from "react";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";

import { CabeceraDePagina } from "@/app/components/app/CabeceraDePagina";
import { Link } from "@/i18n/navigation";
import { puedeUsarLaConsola, puedeUsarLosEnlacesAMano } from "@/lib/startups/consola";
import { STARTUPS } from "@/lib/billing/startups";
import { EmisorDeVales } from "../components/EmisorDeVales";
import { HistorialCargando, HistorialDelPrograma } from "../components/HistorialDeStartups";
import { loadDashboard } from "../load";

// Dinámica y sin caché: el histórico se lee de Stripe en cada visita.
export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "dashboard" });
  return { title: t("startups.links.metaTitle") };
}

/**
 * UNTWICE FOR STARTUPS · LA PÁGINA INTERNA QUE EMITE LOS ENLACES.
 *
 * Solo para los correos de BVSALA_STARTUPS_EMISORES (no LICENSE_ISSUER_EMAILS),
 * verificados, y con el programa encendido; para cualquier otro, y con el
 * programa apagado, no existe (404). Al emisor el raíl se la ofrece en su
 * sección «UnTwice for Startups» (AppSidebar), con esta MISMA puerta
 * (`puedeUsarLosEnlacesAMano`, vía `startupsEnElRail`): a nadie más le llega la
 * entrada. La ruta que firma (`POST /api/startups/vale`) vuelve a comprobarlo
 * todo: esta página solo pinta el formulario.
 *
 * Debajo, el HISTÓRICO DEL PROGRAMA (qué empresas se han suscrito), leído de
 * Stripe en cada visita con la misma guarda (`cargarHistorial` la vuelve a
 * mirar antes de tocar Stripe), en un `<Suspense>` para que el formulario no
 * espere a Stripe. Ver lib/billing/startups-historial.ts.
 */
export default async function StartupsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const { user } = await loadDashboard();
  // Lo mismo que la ruta que firma: en la lista Y con el buzón verificado.
  if (!user || !puedeUsarLosEnlacesAMano(user)) notFound();
  const t = await getTranslations({ locale, namespace: "dashboard" });
  // Esta página solo CREA el enlace: no manda ningún correo. La consola sí (si está encendida).
  const tc = await getTranslations({ locale, namespace: "startupsConsola" });
  const conConsola = puedeUsarLaConsola(user);
  return (
    <>
      <CabeceraDePagina
        rotulo={t("startups.eyebrow")}
        titulo={t("startups.links.title")}
        entradilla={t("startups.links.intro", { days: STARTUPS.diasDeValidez })}
        aside={
          conConsola ? (
            <Link href="/dashboard/startups/consola/invitaciones" className="btn btn-ghost btn-sm">
              {tc("openConsole")}
            </Link>
          ) : undefined
        }
      />
      <p className="ck-note">{conConsola ? tc("manualNoteConsole") : tc("manualNote")}</p>
      <EmisorDeVales idiomaPorDefecto={locale} />
      <Suspense fallback={<HistorialCargando locale={locale} />}>
        <HistorialDelPrograma usuario={user} locale={locale} />
      </Suspense>
    </>
  );
}
