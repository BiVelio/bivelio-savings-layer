"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";

import { Badge, type BadgeTone } from "@/vendor/affectui/badge-clean";
import { Spinner } from "@/vendor/affectui/spinner-clean";

import { claveDeError, llamar } from "./llamar";

export interface FilaDeSolicitud {
  id: string;
  empresa: string;
  web: string;
  dominio: string;
  email: string;
  nota: string | null;
  comunidad: string;
  recibida: string;
  estado: "pendiente" | "aprobada" | "rechazada";
  motivo: string | null;
  /** Llegó con el campo trampa relleno (quizá un robot, quizá una persona con un autorrelleno raro). */
  trampa: boolean;
  /** Otras solicitudes (no rechazadas) de la misma empresa: su dominio, un padre o un subdominio. */
  otrasDeLaEmpresa: number;
  /** La empresa ya tiene una invitación viva. */
  yaInvitada: boolean;
}

const TONO: Record<FilaDeSolicitud["estado"], BadgeTone> = { pendiente: "warning", aprobada: "success", rechazada: "neutral" };
const RUTA = "/api/startups/consola/solicitudes";

/**
 * LA COLA DE SOLICITUDES. Cada una: la empresa, su web, el correo, la
 * comunidad por la que llegó y lo que contó de su programa, con sus avisos
 * (otra solicitud de la misma empresa, ya invitada, campo trampa relleno: el
 * correo de una solicitud no está verificado, así que la misma empresa puede
 * llegar dos veces y es el emisor quien elige). Aprobar crea la invitación y
 * manda el correo (antes de la apertura lo programaba). Rechazar pide un motivo opcional, que
 * solo ve el emisor: a la empresa no se le manda nada.
 */
export function ColaDeSolicitudes({ filas }: { filas: FilaDeSolicitud[] }) {
  const t = useTranslations("startupsConsola");
  const router = useRouter();
  const [ocupada, setOcupada] = useState<string | null>(null);
  const [rechazando, setRechazando] = useState<string | null>(null);
  const [motivo, setMotivo] = useState("");
  const [mensaje, setMensaje] = useState<{ tipo: "ok" | "error"; texto: string } | null>(null);

  const error = (code?: string) => t(claveDeError(code), { example: "example.com", max: 0 });

  async function aprobar(id: string) {
    setOcupada(id);
    setMensaje(null);
    const r = await llamar<{ envio?: { resultado?: string } }>(RUTA, { accion: "aprobar", id });
    setOcupada(null);
    if (!r.ok) return setMensaje({ tipo: "error", texto: error(r.datos.code) });
    const resultado = r.datos.envio?.resultado;
    setMensaje(
      resultado === "enviada"
        ? { tipo: "ok", texto: t("result.sent") }
        : resultado === "programada"
          ? { tipo: "ok", texto: t("result.scheduled") }
          : { tipo: "error", texto: t("result.failed") },
    );
    router.refresh();
  }

  async function rechazar(id: string) {
    setOcupada(id);
    setMensaje(null);
    const r = await llamar(RUTA, { accion: "rechazar", id, motivo });
    setOcupada(null);
    if (!r.ok) return setMensaje({ tipo: "error", texto: error(r.datos.code) });
    setRechazando(null);
    setMotivo("");
    setMensaje({ tipo: "ok", texto: t("applications.rejected") });
    router.refresh();
  }

  return (
    <div className="pfc-tarjeta equipo-card">
      <div className="equipo-head">
        <h2 className="equipo-h">{t("applications.title")}</h2>
      </div>
      {mensaje ? (
        <p className={`equipo-msg ${mensaje.tipo}`} role={mensaje.tipo === "error" ? "alert" : "status"}>
          {mensaje.texto}
        </p>
      ) : null}
      {filas.length === 0 ? (
        <p className="pfc-bandeja">{t("applications.empty")}</p>
      ) : (
        <ul className="stc-lista">
          {filas.map((s) => (
            <li key={s.id} className="stc-fila">
              <div className="stc-fila-cab">
                <span className="stc-quien">
                  <b>{s.empresa}</b>
                  <span>{s.dominio}</span>
                  <span className="stc-correo">{s.email}</span>
                </span>
                <Badge dot tone={TONO[s.estado]}>
                  {t(`applications.status.${s.estado}`)}
                </Badge>
              </div>
              <dl className="stc-ficha">
                <div>
                  <dt>{t("applications.website")}</dt>
                  <dd>{s.web}</dd>
                </div>
                <div>
                  <dt>{t("fields.community")}</dt>
                  <dd>{s.comunidad}</dd>
                </div>
                {s.nota ? (
                  <div>
                    <dt>{t("applications.note")}</dt>
                    <dd>{s.nota}</dd>
                  </div>
                ) : null}
                {s.motivo ? (
                  <div>
                    <dt>{t("applications.reason")}</dt>
                    <dd>{s.motivo}</dd>
                  </div>
                ) : null}
              </dl>
              <p className="equipo-caduca">{t("applications.received", { date: s.recibida })}</p>
              {s.estado === "pendiente" && (s.yaInvitada || s.otrasDeLaEmpresa > 0 || s.trampa) ? (
                <span className="stc-avisos">
                  {s.yaInvitada ? <Badge tone="warning">{t("applications.alreadyInvited")}</Badge> : null}
                  {s.otrasDeLaEmpresa > 0 ? <Badge tone="warning">{t("applications.sameCompany", { count: s.otrasDeLaEmpresa })}</Badge> : null}
                  {s.trampa ? <Badge tone="neutral">{t("applications.trap")}</Badge> : null}
                </span>
              ) : null}
              {s.estado === "pendiente" ? (
                rechazando === s.id ? (
                  <div className="stc-rechazo">
                    <label className="stc-area">
                      <span className="stc-etiqueta">{t("applications.reason")}</span>
                      <textarea className="proj-ta" rows={2} maxLength={500} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
                      <span className="ck-note">{t("applications.reasonHint")}</span>
                    </label>
                    <span className="stc-acciones">
                      <button type="button" className="btn btn-primary btn-sm" disabled={ocupada !== null} onClick={() => void rechazar(s.id)}>
                        {ocupada === s.id ? <Spinner size={13} /> : null}
                        {t("applications.confirmReject")}
                      </button>
                      <button type="button" className="btn btn-ghost btn-sm" disabled={ocupada !== null} onClick={() => setRechazando(null)}>
                        {t("list.cancel")}
                      </button>
                    </span>
                  </div>
                ) : (
                  <span className="stc-acciones">
                    <button type="button" className="btn btn-primary btn-sm" disabled={ocupada !== null} onClick={() => void aprobar(s.id)}>
                      {ocupada === s.id ? <Spinner size={13} /> : null}
                      {t("applications.approve")}
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      disabled={ocupada !== null}
                      onClick={() => {
                        setRechazando(s.id);
                        setMotivo("");
                      }}
                    >
                      {t("applications.reject")}
                    </button>
                  </span>
                )
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
