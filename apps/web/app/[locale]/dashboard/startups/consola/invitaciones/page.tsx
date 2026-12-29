import { getTranslations } from "next-intl/server";

import { Notice } from "@/app/components/ui/Notice";
import { formatearPrecio } from "@/lib/format/precio";
import { enPausa } from "@/lib/mudanza/pausa";
import { anotarActivaciones } from "@/lib/startups/acciones";
import { CONSOLA, antesDeLaApertura, dominiosDePrueba, envioAtascado, estadoVisible, puedeReenviar, puedeRevocar } from "@/lib/startups/consola";
import { FalloDeBase, type Comunidad, type Invitacion } from "@/lib/startups/datos";
import {
  leerElProgramaEnStripe,
  renovacionDeLaInvitacion,
  renovacionVisible,
  resumenVisible,
  resumirRenovaciones,
  type ProgramaEnStripe,
  type ResumenVisible,
} from "@/lib/startups/renovacion";
import { contextoDeVerdad } from "@/lib/startups/servidor";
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
 * Stripe y en solo lectura, sin tocar el webhook; y de cada activada, si se
 * renovará (con su fecha e importe), si no (la baja pedida en el portal) o si
 * ya terminó, con el resumen para quien administra arriba de la lista
 * (lib/startups/renovacion.ts). UNA sola búsqueda de Stripe por carga, y solo
 * si hay algo enviado o activado que mirar.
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

  // Las activaciones y las renovaciones, de UNA lectura de Stripe, y solo si hay algo enviado o activado que mirar.
  // Leer Stripe y guardar en la base las activaciones fallan por separado: un fallo de la base no borra lo leído de Stripe.
  let stripeSinLeer = false;
  let activacionesSinGuardar = false;
  let programa: ProgramaEnStripe | null = null;
  if (invitaciones.some((i) => i.estado === "enviada" || i.estado === "activada")) {
    try {
      programa = await leerElProgramaEnStripe(getStripe(), ahora);
    } catch (err) {
      console.error("[startups/consola] no se pudieron leer las activaciones en Stripe", { error: err instanceof Error ? err.name : "desconocido" });
      stripeSinLeer = true;
    }
  }
  // Con las escrituras en pausa no se anotan: se quedan «enviada» y se anotarán al abrir la página después.
  if (programa && !enPausa() && invitaciones.some((i) => i.estado === "enviada")) {
    try {
      invitaciones = await anotarActivaciones({ ...contextoDeVerdad(await origenDeLaPagina()), repo }, invitaciones, programa.activaciones);
    } catch (err) {
      console.error("[startups/consola] no se pudieron guardar las activaciones", { error: err instanceof Error ? err.name : "desconocido" });
      activacionesSinGuardar = true;
    }
  }

  const fechaDeStripe = (s: number) => fechaCorta(locale, new Date(s * 1000).toISOString());
  const euros = (centimos: number) => formatearPrecio(locale, { amount: centimos, currency: "eur" });
  const renovaciones = new Map(invitaciones.map((i) => [i.id, renovacionDeLaInvitacion(i, programa)]));
  const activadas = [...renovaciones.values()].filter((r) => r !== null);
  // El resumen, solo con lo que Stripe ha dicho: sin lectura, nada (la nota de arriba lo explica).
  const resumen: ResumenVisible | null = programa && activadas.length > 0 ? resumenVisible(resumirRenovaciones(activadas), programa.completo, euros) : null;

  const porId = new Map(comunidades.map((c) => [c.id, c]));
  const filas: FilaDeInvitacion[] = invitaciones.map((i) => {
    const estado = estadoVisible(i, ahora);
    const c = porId.get(i.comunidad_id);
    const r = renovaciones.get(i.id);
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
      renovacion: r ? renovacionVisible(r, fechaDeStripe, euros) : null,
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
        <ListaDeInvitaciones filas={filas} stripeSinLeer={stripeSinLeer} activacionesSinGuardar={activacionesSinGuardar} resumen={resumen} />
        {total > filas.length ? <p className="stc-cuenta">{t("showing", { shown: filas.length, total })}</p> : null}
      </section>
    </>
  );
}
