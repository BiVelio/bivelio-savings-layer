"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";

import { locales } from "@/i18n/config";
import { Select } from "@/vendor/affectui/select";
import { Spinner } from "@/vendor/affectui/spinner-clean";
import { TextField } from "@/vendor/affectui/text-field-clean";

import { claveDeError, llamar } from "./llamar";

/** Lo que el formulario sabe de cada comunidad (solo las activas). */
export interface ComunidadElegible {
  id: string;
  etiqueta: string;
}

const EJEMPLO_DE_DOMINIO = "example.com";
const RUTA = "/api/startups/consola/invitaciones";

type Mensaje = { tipo: "ok" | "error"; texto: string } | null;

interface ResultadoDelLote {
  enviadas: number;
  programadas: number;
  fallidas: number;
  errores: { linea: number; fallo: string }[];
}

/**
 * INVITAR: una empresa (correo, empresa, dominio, comunidad, idioma) o un lote
 * pegado («email, dominio, empresa» por línea). Cada invitación manda su
 * correo sola (antes de la apertura del 14-12-2026 quedaba programada). Después, la lista de
 * abajo se refresca desde el servidor.
 */
export function InvitarStartup({
  comunidades,
  idiomaPorDefecto,
  maxLote,
}: {
  comunidades: ComunidadElegible[];
  idiomaPorDefecto: string;
  maxLote: number;
}) {
  const t = useTranslations("startupsConsola");
  const router = useRouter();
  const opcionesDeComunidad = comunidades.map((c) => ({ value: c.id, label: c.etiqueta }));
  const opcionesDeIdioma = locales.map((l) => ({ value: l, label: l.toUpperCase() }));
  const error = (code?: string) => t(claveDeError(code), { example: EJEMPLO_DE_DOMINIO, max: maxLote });

  // Una sola
  const [email, setEmail] = useState("");
  const [empresa, setEmpresa] = useState("");
  const [dominio, setDominio] = useState("");
  const [comunidad, setComunidad] = useState(comunidades[0]?.id ?? "");
  const [idioma, setIdioma] = useState(idiomaPorDefecto);
  const [otroDominio, setOtroDominio] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [mensaje, setMensaje] = useState<Mensaje>(null);

  // En lote
  const [texto, setTexto] = useState("");
  const [comunidadLote, setComunidadLote] = useState(comunidades[0]?.id ?? "");
  const [idiomaLote, setIdiomaLote] = useState(idiomaPorDefecto);
  const [enviandoLote, setEnviandoLote] = useState(false);
  const [mensajeLote, setMensajeLote] = useState<Mensaje>(null);
  const [lote, setLote] = useState<ResultadoDelLote | null>(null);

  async function invitar(ev: FormEvent) {
    ev.preventDefault();
    setEnviando(true);
    setMensaje(null);
    const r = await llamar<{ envio?: { resultado?: string } }>(RUTA, {
      accion: "invitar",
      comunidadId: comunidad,
      email,
      empresa,
      dominio,
      idioma,
      permitirOtroDominio: otroDominio,
    });
    setEnviando(false);
    if (!r.ok) {
      setMensaje({ tipo: "error", texto: error(r.datos.code) });
      return;
    }
    const resultado = r.datos.envio?.resultado;
    setMensaje(
      resultado === "enviada"
        ? { tipo: "ok", texto: t("result.sent") }
        : resultado === "programada"
          ? { tipo: "ok", texto: t("result.scheduled") }
          : { tipo: "error", texto: t("result.failed") },
    );
    setEmail("");
    setEmpresa("");
    setDominio("");
    setOtroDominio(false);
    router.refresh();
  }

  async function invitarLote(ev: FormEvent) {
    ev.preventDefault();
    setEnviandoLote(true);
    setMensajeLote(null);
    setLote(null);
    const r = await llamar<ResultadoDelLote>(RUTA, { accion: "lote", comunidadId: comunidadLote, idioma: idiomaLote, texto });
    setEnviandoLote(false);
    if (!r.ok) {
      setMensajeLote({ tipo: "error", texto: error(r.datos.code) });
      return;
    }
    setLote(r.datos);
    if (r.datos.errores.length === 0) setTexto("");
    router.refresh();
  }

  if (comunidades.length === 0) {
    return (
      <div className="pfc-tarjeta equipo-card">
        <h2 className="equipo-h">{t("invite.title")}</h2>
        <p className="ck-note">{t("invite.noCommunities")}</p>
      </div>
    );
  }

  return (
    <>
      <div className="pfc-tarjeta equipo-card">
        <div className="equipo-head">
          <h2 className="equipo-h">{t("invite.title")}</h2>
        </div>
        <form onSubmit={invitar} className="equipo-form">
          <TextField
            className="equipo-campo equipo-campo--ancho"
            label={t("fields.email")}
            type="email"
            required
            autoComplete="off"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <TextField
            className="equipo-campo equipo-campo--ancho"
            label={t("fields.company")}
            required
            autoComplete="off"
            value={empresa}
            onChange={(e) => setEmpresa(e.target.value)}
          />
          <TextField
            className="equipo-campo equipo-campo--ancho"
            label={t("fields.domain")}
            required
            autoComplete="off"
            spellCheck={false}
            placeholder={EJEMPLO_DE_DOMINIO}
            value={dominio}
            onChange={(e) => setDominio(e.target.value)}
          />
          <Select
            className="equipo-campo"
            size="lg"
            label={t("fields.community")}
            options={opcionesDeComunidad}
            value={comunidad}
            onChange={(v) => setComunidad(v)}
          />
          <Select className="equipo-campo" size="lg" label={t("fields.locale")} options={opcionesDeIdioma} value={idioma} onChange={(v) => setIdioma(v)} />
          <label className="stc-check">
            <input type="checkbox" checked={otroDominio} onChange={(e) => setOtroDominio(e.target.checked)} />
            <span>{t("invite.otherDomain")}</span>
          </label>
          <button type="submit" className="btn btn-primary equipo-enviar" disabled={enviando}>
            {enviando ? <Spinner size={15} /> : null}
            {enviando ? t("sending") : t("invite.submit")}
          </button>
        </form>
        {mensaje ? (
          <p className={`equipo-msg ${mensaje.tipo}`} role={mensaje.tipo === "error" ? "alert" : "status"}>
            {mensaje.texto}
          </p>
        ) : null}
      </div>

      <div className="pfc-tarjeta equipo-card">
        <div className="equipo-head">
          <h2 className="equipo-h">{t("bulk.title")}</h2>
        </div>
        <form onSubmit={invitarLote} className="stc-lote">
          <label className="stc-area">
            <span className="stc-etiqueta">{t("bulk.label")}</span>
            <textarea
              className="proj-ta"
              rows={6}
              spellCheck={false}
              placeholder={"ana@example.com, example.com, Example Inc"}
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              aria-describedby="stc-lote-ayuda"
              required
            />
            <span className="ck-note" id="stc-lote-ayuda">
              {t("bulk.hint", { max: maxLote })}
            </span>
          </label>
          <div className="equipo-form">
            <Select
              className="equipo-campo"
              size="lg"
              label={t("fields.community")}
              options={opcionesDeComunidad}
              value={comunidadLote}
              onChange={(v) => setComunidadLote(v)}
            />
            <Select className="equipo-campo" size="lg" label={t("fields.locale")} options={opcionesDeIdioma} value={idiomaLote} onChange={(v) => setIdiomaLote(v)} />
            <button type="submit" className="btn btn-primary equipo-enviar" disabled={enviandoLote}>
              {enviandoLote ? <Spinner size={15} /> : null}
              {enviandoLote ? t("sending") : t("bulk.submit")}
            </button>
          </div>
        </form>
        {mensajeLote ? (
          <p className={`equipo-msg ${mensajeLote.tipo}`} role="alert">
            {mensajeLote.texto}
          </p>
        ) : null}
        {lote ? (
          <div role="status" className="stc-resultado">
            <p className={`equipo-msg ${lote.errores.length ? "error" : "ok"}`}>
              {t("bulk.summary", { sent: lote.enviadas, scheduled: lote.programadas, failed: lote.errores.length })}
            </p>
            {lote.errores.length ? (
              <ul className="stc-errores">
                {lote.errores.map((e) => (
                  <li key={`${e.linea}-${e.fallo}`}>{t("bulk.line", { line: e.linea, reason: error(e.fallo) })}</li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
      </div>
    </>
  );
}
