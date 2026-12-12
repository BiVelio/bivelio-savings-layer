import { getTranslations } from "next-intl/server";

import { Notice } from "@/app/components/ui/Notice";
import { anotarActivaciones } from "@/lib/startups/acciones";
import { CONSOLA, antesDeLaApertura, dominiosDePrueba, envioAtascado, estadoVisible, puedeReenviar, puedeRevocar } from "@/lib/startups/consola";
import { FalloDeBase, type Comunidad, type Invitacion } from "@/lib/startups/datos";
import { contextoDeVerdad } from "@/lib/startups/servidor";
import { activacionesEnStripe } from "@/lib/startups/stripe";
import { getStripe } from "@/lib/stripe/client";

import { AvisoD8 } from "../_consola/AvisoD8";
import { InvitarStartup } from "../_consola/InvitarStartup";
import { ListaDeInvitaciones, type FilaDeInvitacion } from "../_consola/ListaDeInvitaciones";
import { CabeceraDeLaConsola } from "../_consola/PestanasDeLaConsola";
import { abrirConsola, fechaCorta, origenDeLaPagina } from "../_consola/abrir";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "startupsConsola" });
  return { title: t("metaTitle") };
}

/** Las que se pintan (las más nuevas); la exportación las lleva todas. */
const MAX_FILAS = 500;

/**
 * CONSOLA DE STARTUPS · INVITACIONES. Solo el emisor con la consola encendida
 * (`abrirConsola`); para cualquier otro, 404.
 *
 * Invitar (una o un lote) manda el correo con el enlace personal; la lista
 * dice en qué estado está cada una. «Activada» se mira aquí, al abrir, en
 * Stripe y en solo lectura (`activacionesEnStripe`), sin tocar el webhook.
 */
export default async function InvitacionesPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const { repo } = await abrirConsola();
  const t = await getTranslations({ locale, namespace: "startupsConsola" });
  const ahora = Date.now();

  let invitaciones: Invitacion[];
  let comunidades: Comunidad[];
  let programadas: number;
  let total: number;
  try {
    [invitaciones, comunidades, programadas, total] = await Promise.all([
      repo.invitaciones(MAX_FILAS),
      repo.comunidades(),
      repo.contarProgramadas(),
      repo.contarInvitaciones(),
    ]);
  } catch (err) {
    if (!(err instanceof FalloDeBase)) throw err;
    return (
      <>
        <CabeceraDeLaConsola locale={locale} />
        <Notice tono="danger">{t("dbError")}</Notice>
      </>
    );
  }

  // Las activaciones, de Stripe y solo si hay algo enviado que mirar.
  let stripeSinLeer = false;
  if (invitaciones.some((i) => i.estado === "enviada")) {
    try {
      const activaciones = await activacionesEnStripe(getStripe());
      invitaciones = await anotarActivaciones({ ...contextoDeVerdad(await origenDeLaPagina()), repo }, invitaciones, activaciones);
    } catch (err) {
      console.error("[startups/consola] no se pudieron leer las activaciones en Stripe", { error: err instanceof Error ? err.name : "desconocido" });
      stripeSinLeer = true;
    }
  }

  const porId = new Map(comunidades.map((c) => [c.id, c]));
  const filas: FilaDeInvitacion[] = invitaciones.map((i) => {
    const estado = estadoVisible(i, ahora);
    const c = porId.get(i.comunidad_id);
    return {
      id: i.id,
      empresa: i.empresa,
      dominio: i.dominio,
      email: i.email,
      comunidad: c ? `${c.codigo} · ${c.nombre}` : "—",
      estado,
      enviada: fechaCorta(locale, i.enviada_en),
      caduca: fechaCorta(locale, i.caduca_en),
      activada: fechaCorta(locale, i.activada_en),
      ultimoError: i.ultimo_error,
      puedeReenviar: puedeReenviar(estado, envioAtascado(i, ahora)),
      puedeRevocar: puedeRevocar(estado),
    };
  });

  return (
    <>
      <CabeceraDeLaConsola locale={locale} />
      <section className="equipo stc">
        <AvisoD8 antes={antesDeLaApertura(ahora)} dominiosDePrueba={dominiosDePrueba()} programadas={programadas} porPulsacion={CONSOLA.maxPorPulsacion} />
        <InvitarStartup
          comunidades={comunidades.filter((c) => c.activa).map((c) => ({ id: c.id, etiqueta: `${c.codigo} · ${c.nombre}` }))}
          idiomaPorDefecto={locale}
          maxLote={CONSOLA.maxLote}
        />
        <ListaDeInvitaciones filas={filas} stripeSinLeer={stripeSinLeer} />
        {total > filas.length ? <p className="stc-cuenta">{t("showing", { shown: filas.length, total })}</p> : null}
      </section>
    </>
  );
}
