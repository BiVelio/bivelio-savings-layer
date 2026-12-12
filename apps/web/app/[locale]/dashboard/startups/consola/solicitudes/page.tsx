import { getTranslations } from "next-intl/server";

import { Notice } from "@/app/components/ui/Notice";
import { mismaEmpresa } from "@/lib/startups/consola";
import { FalloDeBase, type Comunidad, type Invitacion, type Solicitud } from "@/lib/startups/datos";

import { ColaDeSolicitudes, type FilaDeSolicitud } from "../_consola/ColaDeSolicitudes";
import { CabeceraDeLaConsola } from "../_consola/PestanasDeLaConsola";
import { abrirConsola, fechaYHora } from "../_consola/abrir";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "startupsConsola" });
  return { title: t("metaTitle") };
}

const MAX_FILAS = 500;

/**
 * CONSOLA DE STARTUPS · SOLICITUDES: lo que llega por el enlace privado de
 * cada comunidad. Las pendientes primero, con sus avisos: otra solicitud de la
 * misma empresa (su dominio, un padre o un subdominio), ya invitada, o con el
 * campo trampa relleno. Los avisos salen de lo cargado; aprobar lo vuelve a
 * comprobar en la base. Solo el emisor; para cualquier otro, 404.
 */
export default async function SolicitudesPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const { repo } = await abrirConsola();
  const t = await getTranslations({ locale, namespace: "startupsConsola" });

  let solicitudes: Solicitud[];
  let comunidades: Comunidad[];
  let invitaciones: Invitacion[];
  let total: number;
  try {
    [solicitudes, comunidades, invitaciones, total] = await Promise.all([
      repo.solicitudes(MAX_FILAS),
      repo.comunidades(),
      repo.invitaciones(1000),
      repo.contarSolicitudes(),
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
  const porId = new Map(comunidades.map((c) => [c.id, c]));
  const vivas = invitaciones.filter((i) => i.estado !== "revocada").map((i) => i.dominio);
  const orden = { pendiente: 0, aprobada: 1, rechazada: 1 } as const;
  const filas: FilaDeSolicitud[] = [...solicitudes]
    .sort((a, b) => orden[a.estado] - orden[b.estado] || b.creada_en.localeCompare(a.creada_en))
    .map((s) => {
      const c = porId.get(s.comunidad_id);
      return {
        id: s.id,
        empresa: s.empresa,
        web: s.web,
        dominio: s.dominio,
        email: s.email,
        nota: s.nota,
        comunidad: c ? `${c.codigo} · ${c.nombre}` : "—",
        recibida: fechaYHora(locale, s.creada_en),
        estado: s.estado,
        motivo: s.motivo_rechazo,
        trampa: s.trampa,
        otrasDeLaEmpresa: solicitudes.filter((o) => o.id !== s.id && o.estado !== "rechazada" && mismaEmpresa(o.dominio, s.dominio)).length,
        yaInvitada: vivas.some((d) => mismaEmpresa(d, s.dominio)),
      };
    });

  return (
    <>
      <CabeceraDeLaConsola locale={locale} />
      <section className="equipo stc">
        <ColaDeSolicitudes filas={filas} />
        {total > filas.length ? <p className="stc-cuenta">{t("showing", { shown: filas.length, total })}</p> : null}
      </section>
    </>
  );
}
