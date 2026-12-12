"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";

import { Badge } from "@/vendor/affectui/badge-clean";
import { AlertDialog } from "@/vendor/affectui/dialog";
import { Select } from "@/vendor/affectui/select";
import { Spinner } from "@/vendor/affectui/spinner-clean";
import { TextField } from "@/vendor/affectui/text-field-clean";

import { CopyButton } from "../../../components/CopyButton";
import { llamar } from "./llamar";

export interface FichaDeComunidad {
  id: string;
  codigo: string;
  nombre: string;
  contacto: string;
  modo: "manual" | "auto" | "solo_invitacion";
  dominios: string[];
  notas: string;
  activa: boolean;
  /** El enlace de solicitud vigente; `null` sin enlace. */
  enlace: string | null;
  /** Hay huella pero el secreto ya no la produce: hay que crear uno nuevo. */
  desincronizado: boolean;
  /** Sin invitaciones todavía: su código aún no ha viajado en ningún vale y se puede corregir. */
  codigoEditable: boolean;
}

/** Un ejemplo de la FORMA del código (no una sugerencia: el código sale del registro privado de socios). */
const EJEMPLO_DE_CODIGO = "p12";

const MODOS = ["manual", "auto", "solo_invitacion"] as const;
const RUTA = "/api/startups/consola/comunidades";

interface Valores {
  nombre: string;
  codigo: string;
  contacto: string;
  modo: (typeof MODOS)[number];
  dominios: string;
  notas: string;
}

function FormularioDeComunidad({
  inicial,
  conCodigo,
  codigosEnUso,
  etiqueta,
  alGuardar,
  alCancelar,
}: {
  inicial: Valores;
  conCodigo: boolean;
  codigosEnUso: string[];
  etiqueta: string;
  alGuardar: (v: Valores) => Promise<string | null>;
  alCancelar?: () => void;
}) {
  const t = useTranslations("startupsConsola.communities");
  const [v, setV] = useState<Valores>(inicial);
  const [guardando, setGuardando] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const cambiar = (k: keyof Valores) => (valor: string) => setV((x) => ({ ...x, [k]: valor }));

  async function enviar(ev: FormEvent) {
    ev.preventDefault();
    setGuardando(true);
    setErr(await alGuardar(v));
    setGuardando(false);
  }

  return (
    <form onSubmit={enviar} className="stc-comunidad-form">
      <div className="equipo-form">
        <TextField
          className="equipo-campo equipo-campo--ancho"
          label={t("name")}
          hint={t("nameHint")}
          required
          autoComplete="off"
          value={v.nombre}
          onChange={(e) => cambiar("nombre")(e.target.value)}
        />
        {conCodigo ? (
          <TextField
            className="equipo-campo equipo-campo--ancho"
            label={t("code")}
            hint={
              codigosEnUso.length
                ? `${t("codeHint", { example: EJEMPLO_DE_CODIGO })} ${t("codesInUse", { list: codigosEnUso.join(", ") })}`
                : t("codeHint", { example: EJEMPLO_DE_CODIGO })
            }
            required
            autoComplete="off"
            spellCheck={false}
            value={v.codigo}
            onChange={(e) => cambiar("codigo")(e.target.value)}
          />
        ) : null}
        <TextField
          className="equipo-campo equipo-campo--ancho"
          label={t("contact")}
          type="email"
          autoComplete="off"
          value={v.contacto}
          onChange={(e) => cambiar("contacto")(e.target.value)}
        />
        <Select
          className="equipo-campo"
          size="lg"
          menuMinWidth={320}
          label={t("mode")}
          options={MODOS.map((m) => ({ value: m, label: t(`modes.${m}`) }))}
          value={v.modo}
          onChange={(valor) => setV((x) => ({ ...x, modo: valor as Valores["modo"] }))}
        />
      </div>
      <label className="stc-area">
        <span className="stc-etiqueta">{t("domains")}</span>
        <textarea className="proj-ta" rows={2} spellCheck={false} value={v.dominios} onChange={(e) => cambiar("dominios")(e.target.value)} />
        <span className="ck-note">{t("domainsHint")}</span>
      </label>
      <label className="stc-area">
        <span className="stc-etiqueta">{t("notes")}</span>
        <textarea className="proj-ta" rows={2} maxLength={2000} value={v.notas} onChange={(e) => cambiar("notas")(e.target.value)} />
      </label>
      {err ? (
        <p className="equipo-msg error" role="alert">
          {err}
        </p>
      ) : null}
      <span className="stc-acciones">
        <button type="submit" className="btn btn-primary btn-sm" disabled={guardando}>
          {guardando ? <Spinner size={13} /> : null}
          {etiqueta}
        </button>
        {alCancelar ? (
          <button type="button" className="btn btn-ghost btn-sm" disabled={guardando} onClick={alCancelar}>
            {t("cancel")}
          </button>
        ) : null}
      </span>
    </form>
  );
}

/**
 * LAS COMUNIDADES: crear una (nombre privado, código opaco, contacto, modo de
 * aprobación, dominios admitidos y notas), y por cada una su enlace privado de
 * solicitud (copiar, rotar con confirmación, retirar), editar y pausar.
 */
export function GestorDeComunidades({ comunidades, sinSecreto }: { comunidades: FichaDeComunidad[]; sinSecreto: boolean }) {
  const t = useTranslations("startupsConsola.communities");
  const router = useRouter();
  const [editando, setEditando] = useState<string | null>(null);
  const [ocupada, setOcupada] = useState<string | null>(null);
  const [aRotar, setARotar] = useState<FichaDeComunidad | null>(null);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [formulario, setFormulario] = useState(0);

  const textoDelFallo = (code?: string, invalidos?: string[]) =>
    code === "nombre" || code === "contacto" || code === "modo" || code === "sin_secreto"
      ? t(`errors.${code}`)
      : code === "codigo"
        ? t("errors.codigo", { example: EJEMPLO_DE_CODIGO })
        : code === "codigo_fijo"
          ? t("errors.codigo_fijo")
          : code === "dominios"
            ? t("errors.dominios", { list: (invalidos ?? []).join(", ") })
            : t("errors.generic");

  async function guardar(cuerpo: Record<string, unknown>): Promise<string | null> {
    const r = await llamar<{ invalidos?: string[] }>(RUTA, cuerpo);
    if (!r.ok) return textoDelFallo(r.datos.code, r.datos.invalidos);
    router.refresh();
    return null;
  }

  async function accion(accion: string, id: string) {
    setOcupada(id);
    setMensaje(null);
    const r = await llamar(RUTA, { accion, id });
    setOcupada(null);
    if (!r.ok) setMensaje(textoDelFallo(r.datos.code));
    router.refresh();
  }

  const vacio: Valores = { nombre: "", codigo: "", contacto: "", modo: "manual", dominios: "", notas: "" };
  const codigosEnUso = comunidades.map((c) => c.codigo);

  return (
    <>
      <div className="pfc-tarjeta equipo-card">
        <div className="equipo-head">
          <h2 className="equipo-h">{t("new")}</h2>
        </div>
        <FormularioDeComunidad
          key={formulario}
          inicial={vacio}
          conCodigo
          codigosEnUso={codigosEnUso}
          etiqueta={t("create")}
          alGuardar={async (v) => {
            const err = await guardar({ accion: "crear", ...v });
            if (!err) setFormulario((n) => n + 1);
            return err;
          }}
        />
      </div>

      <div className="pfc-tarjeta equipo-card">
        <div className="equipo-head">
          <h2 className="equipo-h">{t("title")}</h2>
        </div>
        {sinSecreto ? (
          <p className="equipo-msg error" role="note">
            {t("errors.sin_secreto")}
          </p>
        ) : null}
        {mensaje ? (
          <p className="equipo-msg error" role="alert">
            {mensaje}
          </p>
        ) : null}
        {comunidades.length === 0 ? (
          <p className="pfc-bandeja">{t("empty")}</p>
        ) : (
          <ul className="stc-lista">
            {comunidades.map((c) => (
              <li key={c.id} className="stc-fila">
                <div className="stc-fila-cab">
                  <span className="stc-quien">
                    <b>
                      <span className="stc-codigo">{c.codigo}</span> · {c.nombre}
                    </b>
                    <span>{t(`modes.${c.modo}`)}</span>
                    {c.contacto ? <span className="stc-correo">{c.contacto}</span> : null}
                  </span>
                  <Badge dot tone={c.activa ? "success" : "neutral"}>
                    {c.activa ? t("active") : t("paused")}
                  </Badge>
                </div>
                {editando === c.id ? (
                  <FormularioDeComunidad
                    inicial={{
                      nombre: c.nombre,
                      codigo: c.codigo,
                      contacto: c.contacto,
                      modo: c.modo,
                      dominios: c.dominios.join(", "),
                      notas: c.notas,
                    }}
                    conCodigo={c.codigoEditable}
                    codigosEnUso={codigosEnUso.filter((x) => x !== c.codigo)}
                    etiqueta={t("save")}
                    alCancelar={() => setEditando(null)}
                    alGuardar={async (v) => {
                      const err = await guardar({ accion: "editar", id: c.id, ...v });
                      if (!err) setEditando(null);
                      return err;
                    }}
                  />
                ) : (
                  <>
                    {c.dominios.length ? <p className="ck-note">{t("domains")}: {c.dominios.join(", ")}</p> : null}
                    {c.notas ? <p className="ck-note stc-notas">{c.notas}</p> : null}
                    {c.modo !== "solo_invitacion" ? (
                      <div className="stc-enlace">
                        <span className="stc-etiqueta">{t("link")}</span>
                        {c.enlace ? (
                          <>
                            <span className="stc-enlace-fila">
                              <span className="disc-src">{c.enlace}</span>
                              <CopyButton text={c.enlace} />
                            </span>
                            <span className="ck-note">{t("linkHint")}</span>
                            {c.contacto ? (
                              // Abre el correo del propio emisor con el enlace dentro: lo manda él, desde su buzón.
                              <a
                                className="btn btn-ghost btn-sm stc-mailto"
                                href={`mailto:${encodeURIComponent(c.contacto)}?subject=${encodeURIComponent("UnTwice for Startups")}&body=${encodeURIComponent(c.enlace)}`}
                              >
                                {t("emailLink")}
                              </a>
                            ) : null}
                          </>
                        ) : (
                          <span className="ck-note">{c.desincronizado ? t("linkOutOfSync") : t("noLink")}</span>
                        )}
                      </div>
                    ) : null}
                    <span className="stc-acciones">
                      <button type="button" className="btn btn-ghost btn-sm" disabled={ocupada !== null} onClick={() => setEditando(c.id)}>
                        {t("edit")}
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        disabled={ocupada !== null}
                        onClick={() => void accion(c.activa ? "pausar" : "reanudar", c.id)}
                      >
                        {ocupada === c.id ? <Spinner size={13} /> : null}
                        {c.activa ? t("pause") : t("resume")}
                      </button>
                      {c.modo !== "solo_invitacion" ? (
                        c.enlace || c.desincronizado ? (
                          <>
                            <button type="button" className="btn btn-ghost btn-sm" disabled={ocupada !== null} onClick={() => setARotar(c)}>
                              {t("newLink")}
                            </button>
                            <button type="button" className="btn btn-ghost btn-sm" disabled={ocupada !== null} onClick={() => void accion("enlace_retirar", c.id)}>
                              {t("withdraw")}
                            </button>
                          </>
                        ) : (
                          <button type="button" className="btn btn-ghost btn-sm" disabled={ocupada !== null} onClick={() => void accion("enlace_nuevo", c.id)}>
                            {t("createLink")}
                          </button>
                        )
                      ) : null}
                    </span>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      <AlertDialog
        danger
        open={aRotar !== null}
        onOpenChange={(abierto) => {
          if (!abierto) setARotar(null);
        }}
        title={t("newLinkTitle")}
        description={t("newLinkBody")}
        confirmLabel={t("newLink")}
        cancelLabel={t("cancel")}
        onConfirm={() => (aRotar ? accion("enlace_nuevo", aRotar.id) : undefined)}
      />
    </>
  );
}
