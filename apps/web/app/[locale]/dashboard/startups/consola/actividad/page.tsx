import { getTranslations } from "next-intl/server";

import { Notice } from "@/app/components/ui/Notice";
import { FalloDeBase, type Evento } from "@/lib/startups/datos";
import { DataTable } from "@/vendor/affectui/data-table-clean";

import { CabeceraDeLaConsola } from "../_consola/PestanasDeLaConsola";
import { abrirConsola, fechaYHora } from "../_consola/abrir";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "startupsConsola" });
  return { title: t("metaTitle") };
}

/** Las acciones con nombre propio en `startupsConsola.activity.actions`. */
const ACCIONES = new Set([
  "comunidad_crear",
  "comunidad_editar",
  "comunidad_pausar",
  "comunidad_reanudar",
  "enlace_nuevo",
  "enlace_retirar",
  "solicitud",
  "solicitud_repetida",
  "auto_sin_emisor",
  "aprobar",
  "aprobar_auto",
  "rechazar",
  "invitar",
  "programar",
  "enviar",
  "envio_fallido",
  "reenviar",
  "revocar",
  "activada",
  "enviar_programadas",
]);

/** «Sobre qué»: código, dominio, vale y motivo, lo que haya. Nunca un correo (el registro no los guarda). */
function sobre(e: Evento, trampa: string): string {
  const d = e.detalle ?? {};
  return [d.socio, d.dominio, d.vale_id ? `vale_id ${d.vale_id}` : null, d.motivo, d.trampa === true ? trampa : null]
    .filter((x): x is string => typeof x === "string" && x.length > 0)
    .join(" · ");
}

/**
 * CONSOLA DE STARTUPS · ACTIVIDAD: el registro de la consola (quién, qué,
 * cuándo). No hay lista de vales anulados que copiar: un vale de la consola
 * solo vale mientras es el vigente de una invitación viva, y el checkout lo
 * mira en la base con la consola encendida o apagada. Para cualquier otro que
 * no sea el emisor, 404.
 */
export default async function ActividadPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const { emisorId, repo } = await abrirConsola();
  const t = await getTranslations({ locale, namespace: "startupsConsola" });

  let eventos: Evento[];
  try {
    eventos = await repo.eventos(300);
  } catch (err) {
    if (!(err instanceof FalloDeBase)) throw err;
    return (
      <>
        <CabeceraDeLaConsola locale={locale} />
        <Notice tono="danger">{t("dbError")}</Notice>
      </>
    );
  }

  const quien = (e: Evento) =>
    e.actor === emisorId
      ? t("activity.you")
      : e.actor
        ? e.actor.slice(0, 8)
        : e.accion === "solicitud" || e.accion === "solicitud_repetida"
          ? t("activity.publicForm")
          : t("activity.automatic");

  return (
    <>
      <CabeceraDeLaConsola locale={locale} />
      <section className="equipo stc">
        <div className="pfc-tarjeta equipo-card">
          <div className="equipo-head">
            <h2 className="equipo-h">{t("activity.title")}</h2>
          </div>
          {eventos.length === 0 ? (
            <p className="pfc-bandeja">{t("activity.empty")}</p>
          ) : (
            <DataTable
              flat
              dense
              narrow="stack"
              className="equipo-tabla"
              label={t("activity.title")}
              columns={[
                { key: "cuando", label: t("activity.when"), nowrap: true, lead: true },
                { key: "quien", label: t("activity.who"), nowrap: true },
                { key: "que", label: t("activity.what") },
                { key: "sobre", label: t("activity.about"), mono: true },
              ]}
              rows={eventos.map((e) => ({
                id: String(e.id),
                cells: {
                  cuando: fechaYHora(locale, e.creado_en),
                  quien: quien(e),
                  que: ACCIONES.has(e.accion) ? t(`activity.actions.${e.accion}`) : e.accion,
                  sobre: sobre(e, t("activity.trap")),
                },
              }))}
            />
          )}
        </div>
      </section>
    </>
  );
}
