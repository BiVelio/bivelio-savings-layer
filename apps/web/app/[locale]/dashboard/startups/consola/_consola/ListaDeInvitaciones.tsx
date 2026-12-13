"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";

import type { EstadoDeRenovacionVisible, RenovacionVisible, ResumenVisible } from "@/lib/startups/renovacion";
import { Badge, type BadgeTone } from "@/vendor/affectui/badge-clean";
import { DataTable } from "@/vendor/affectui/data-table-clean";
import { AlertDialog } from "@/vendor/affectui/dialog";
import { Spinner } from "@/vendor/affectui/spinner-clean";

import { claveDeError, llamar } from "./llamar";

/** Una fila de la lista, ya preparada en el servidor (fechas en el idioma de la página). */
export interface FilaDeInvitacion {
  id: string;
  empresa: string;
  dominio: string;
  email: string;
  comunidad: string;
  estado: "pendiente" | "programada" | "enviando" | "enviada" | "activada" | "caducada" | "revocada";
  enviada: string;
  caduca: string;
  activada: string;
  /** Solo de las activadas: qué pasará al acabar su periodo, leído de Stripe (lib/startups/renovacion.ts). */
  renovacion: RenovacionVisible | null;
  ultimoError: string | null;
  puedeReenviar: boolean;
  puedeRevocar: boolean;
}

export const TONO_DEL_ESTADO: Record<FilaDeInvitacion["estado"], BadgeTone> = {
  pendiente: "warning",
  programada: "info",
  enviando: "info",
  enviada: "info",
  activada: "success",
  caducada: "danger",
  revocada: "neutral",
};

/**
 * El tono de la señal de la renovación: la que se renovará, en azul; la que
 * no se renovará porque pidió la baja, en ámbar (un aviso, no una alarma); lo
 * que ya no cuenta (sin tarjeta, en pausa, terminada), en gris; un cobro sin
 * pagar, en rojo. Sin lectura de Stripe no hay insignia: una nota discreta.
 */
export const TONO_DE_LA_RENOVACION: Record<Exclude<EstadoDeRenovacionVisible, "stripe_unavailable">, BadgeTone> = {
  renews: "info",
  will_not_renew: "warning",
  paid_will_not_renew: "warning",
  auto_cancel: "neutral",
  invoice: "warning",
  will_pause: "neutral",
  paid: "success",
  payment_pending: "danger",
  paused: "neutral",
  ended: "neutral",
  other: "neutral",
  not_found: "neutral",
};

const RUTA = "/api/startups/consola/invitaciones";

/**
 * LAS INVITACIONES: empresa y dominio, a quién, de qué comunidad, su estado
 * (pendiente → programada → enviando → enviada → activada | caducada |
 * revocada) y las dos acciones: reenviar (vale nuevo: solo ese vale) y revocar
 * (con confirmación). «Activada» la mira el servidor en Stripe al abrir la
 * página, y con ella si se renovará; arriba, el resumen de las renovaciones
 * (`resumen`, solo con cifras de Stripe).
 */
export function ListaDeInvitaciones({
  filas,
  stripeSinLeer,
  activacionesSinGuardar = false,
  resumen = null,
}: {
  filas: FilaDeInvitacion[];
  stripeSinLeer: boolean;
  /** Stripe se leyó, pero la base no guardó todas las activaciones (la renovación de las ya activadas sí se enseña). */
  activacionesSinGuardar?: boolean;
  resumen?: ResumenVisible | null;
}) {
  const t = useTranslations("startupsConsola");
  // Las etiquetas que ya usa el histórico del programa (/dashboard/startups) para lo que no es ni renovar ni la baja.
  const h = useTranslations("dashboard.startups.history");
  const router = useRouter();
  const [ocupada, setOcupada] = useState<string | null>(null);
  const [aRevocar, setARevocar] = useState<FilaDeInvitacion | null>(null);
  const [mensaje, setMensaje] = useState<{ tipo: "ok" | "error"; texto: string } | null>(null);

  async function accion(accion: "reenviar" | "revocar", fila: FilaDeInvitacion) {
    setOcupada(fila.id);
    setMensaje(null);
    const r = await llamar<{ envio?: { resultado?: string } }>(RUTA, { accion, id: fila.id });
    setOcupada(null);
    if (!r.ok) {
      setMensaje({ tipo: "error", texto: t(claveDeError(r.datos.code), { example: "example.com", max: 0 }) });
      return;
    }
    if (accion === "reenviar") {
      const resultado = r.datos.envio?.resultado;
      setMensaje(
        resultado === "enviada"
          ? { tipo: "ok", texto: t("result.sent") }
          : resultado === "programada"
            ? { tipo: "ok", texto: t("result.scheduled") }
            : { tipo: "error", texto: t("result.failed") },
      );
    }
    router.refresh();
  }

  /** La señal de la renovación de una activada, en palabras (el importe, detrás). */
  function textoDeLaRenovacion(r: RenovacionVisible): string {
    const conImporte = (texto: string) => (r.importe ? `${texto} · ${r.importe}` : texto);
    switch (r.estado) {
      case "renews":
        return conImporte(r.fecha ? t("renewal.renews", { date: r.fecha }) : t("renewal.renewsNoDate"));
      case "will_not_renew":
      case "paid_will_not_renew":
        return r.pedidaEl
          ? t("renewal.willNotRenew", { date: r.pedidaEl })
          : r.fecha
            ? t("renewal.willNotRenewEnds", { date: r.fecha })
            : t("renewal.willNotRenewNoDate");
      case "auto_cancel":
        return h("willCancel");
      case "invoice":
        return h("willBeInvoiced", { date: r.fecha });
      case "will_pause":
        return h("willPause");
      case "paid":
        return conImporte(r.fecha ? t("renewal.paid", { date: r.fecha }) : t("renewal.paidNoDate"));
      case "payment_pending":
        return t("renewal.paymentPending");
      case "paused":
        return h("statusPaused");
      case "ended":
        return r.fecha ? t("renewal.ended", { date: r.fecha }) : t("renewal.endedNoDate");
      case "not_found":
        return t("renewal.notFound");
      case "stripe_unavailable":
        return t("renewal.unavailable");
      default:
        return h("statusOther", { status: r.estadoEnStripe });
    }
  }

  return (
    <div className="pfc-tarjeta equipo-card">
      <div className="equipo-head">
        <h2 className="equipo-h">{t("list.title")}</h2>
        {filas.length ? (
          <a className="btn btn-ghost btn-sm" href="/api/startups/consola/exportar" download>
            {t("list.export")}
          </a>
        ) : null}
      </div>
      {stripeSinLeer ? (
        <p className="ck-note" role="status">
          {t("list.stripeUnavailable")}
        </p>
      ) : null}
      {activacionesSinGuardar ? (
        <p className="ck-note" role="status">
          {t("list.activationsNotSaved")}
        </p>
      ) : null}
      {resumen ? (
        <div className="stc-renovaciones">
          {/* Cada cifra es su propio trozo: al partirse la línea, ninguna empieza por el separador (lo pone el CSS detrás de cada una). */}
          <p className="stc-renovaciones-cifras">
            <span>{t("renewal.summary", { count: resumen.seRenovaran })}</span>
            <span>{resumen.importe}</span>
            <span>{t("renewal.summaryNotRenewing", { count: resumen.noSeRenovaran })}</span>
            {resumen.cobroPendiente > 0 ? <span>{t("renewal.summaryPending", { count: resumen.cobroPendiente })}</span> : null}
          </p>
          {resumen.sinImporte > 0 ? <p className="ck-note">{t("renewal.summaryNoAmount", { count: resumen.sinImporte })}</p> : null}
          {resumen.tope !== null ? <p className="ck-note">{h("capped", { max: resumen.tope })}</p> : null}
          <p className="ck-note">{t("renewal.summaryNote")}</p>
        </div>
      ) : null}
      {mensaje ? (
        <p className={`equipo-msg ${mensaje.tipo}`} role={mensaje.tipo === "error" ? "alert" : "status"}>
          {mensaje.texto}
        </p>
      ) : null}
      {filas.length === 0 ? (
        <p className="pfc-bandeja">{t("list.empty")}</p>
      ) : (
        <DataTable
          flat
          narrow="stack"
          className="equipo-tabla"
          label={t("list.title")}
          columns={[
            { key: "empresa", label: t("list.company"), lead: true },
            { key: "comunidad", label: t("fields.community"), nowrap: true },
            { key: "estado", label: t("list.status") },
            // Sin `plain`: en el móvil esa celda flota arriba a la derecha, sitio para UN botón, y aquí hay dos.
            { key: "acciones", label: t("list.actions") },
          ]}
          rows={filas.map((f) => ({
            id: f.id,
            cells: {
              empresa: (
                <span className="stc-quien">
                  <b>{f.empresa}</b>
                  <span>{f.dominio}</span>
                  <span className="stc-correo">{f.email}</span>
                </span>
              ),
              comunidad: f.comunidad,
              estado: (
                <span className="equipo-estado">
                  <Badge dot tone={TONO_DEL_ESTADO[f.estado]}>
                    {t(`status.${f.estado}`)}
                  </Badge>
                  <span className="equipo-caduca">
                    {f.estado === "activada"
                      ? t("list.activatedOn", { date: f.activada })
                      : f.estado === "enviada" || f.estado === "caducada"
                        ? `${t("list.sentOn", { date: f.enviada })} · ${t("list.expiresOn", { date: f.caduca })}`
                        : ""}
                  </span>
                  {f.renovacion ? (
                    <span className="stc-renovacion">
                      {f.renovacion.estado === "stripe_unavailable" ? (
                        <span className="equipo-caduca">{textoDeLaRenovacion(f.renovacion)}</span>
                      ) : (
                        <Badge size="sm" tone={TONO_DE_LA_RENOVACION[f.renovacion.estado]}>
                          {textoDeLaRenovacion(f.renovacion)}
                        </Badge>
                      )}
                    </span>
                  ) : null}
                  {f.ultimoError ? <span className="stc-fallo">{t("list.lastError", { reason: f.ultimoError })}</span> : null}
                </span>
              ),
              acciones: (
                <span className="stc-acciones">
                  {f.puedeReenviar ? (
                    <button type="button" className="btn btn-ghost btn-sm" disabled={ocupada !== null} onClick={() => void accion("reenviar", f)}>
                      {ocupada === f.id ? <Spinner size={13} /> : null}
                      {t("list.resend")}
                    </button>
                  ) : null}
                  {f.puedeRevocar ? (
                    <button type="button" className="btn btn-ghost btn-sm" disabled={ocupada !== null} onClick={() => setARevocar(f)}>
                      {t("list.revoke")}
                    </button>
                  ) : null}
                </span>
              ),
            },
          }))}
        />
      )}
      <AlertDialog
        danger
        open={aRevocar !== null}
        onOpenChange={(abierto) => {
          if (!abierto) setARevocar(null);
        }}
        title={t("list.revokeTitle")}
        description={aRevocar ? t("list.revokeBody", { company: aRevocar.empresa }) : ""}
        confirmLabel={t("list.revoke")}
        cancelLabel={t("list.cancel")}
        onConfirm={() => (aRevocar ? accion("revocar", aRevocar) : undefined)}
      />
    </div>
  );
}
