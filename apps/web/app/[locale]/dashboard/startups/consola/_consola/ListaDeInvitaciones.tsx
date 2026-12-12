"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";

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

const RUTA = "/api/startups/consola/invitaciones";

/**
 * LAS INVITACIONES: empresa y dominio, a quién, de qué comunidad, su estado
 * (pendiente → programada → enviando → enviada → activada | caducada |
 * revocada) y las dos acciones: reenviar (vale nuevo: solo ese vale) y revocar
 * (con confirmación). «Activada» la mira el servidor en Stripe al abrir la
 * página.
 */
export function ListaDeInvitaciones({ filas, stripeSinLeer }: { filas: FilaDeInvitacion[]; stripeSinLeer: boolean }) {
  const t = useTranslations("startupsConsola");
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
