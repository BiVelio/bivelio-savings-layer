"use client";

import { useState, type FormEvent } from "react";
import { useLocale, useTranslations } from "next-intl";

import { locales } from "@/i18n/config";
import { Select } from "@/vendor/affectui/select";
import { Spinner } from "@/vendor/affectui/spinner-clean";
import { TextField } from "@/vendor/affectui/text-field-clean";
import { CopyButton } from "./CopyButton";

/** Los ejemplos que enseñan los textos: un código opaco y un dominio de ejemplo, nunca uno real. */
const EJEMPLO_DE_CODIGO = "p01";
const EJEMPLO_DE_DOMINIO = "example.com";

/** Los `code` de `POST /api/startups/vale` (claves de `dashboard.startups.links`). */
const ERRORES: Record<string, string> = {
  correo: "errEmail",
  socio: "errPartner",
  dominio: "errDomain",
  correo_desechable: "errDisposable",
};

interface Emitido {
  url: string;
  valeId: string;
  caduca: string;
  email: string;
}

/**
 * El formulario interno de UnTwice for Startups: correo de trabajo, código
 * opaco del programa y dominio de la empresa → enlace personal para el correo
 * B. Debajo, el enlace con su botón de copiar, su caducidad y su `vale_id` para
 * el registro privado. Nada se guarda aquí: el registro lo lleva soporte.
 */
export function EmisorDeVales({ idiomaPorDefecto }: { idiomaPorDefecto: string }) {
  const t = useTranslations("dashboard.startups.links");
  const locale = useLocale();
  const [email, setEmail] = useState("");
  const [socio, setSocio] = useState("");
  const [dominio, setDominio] = useState("");
  const [idioma, setIdioma] = useState(idiomaPorDefecto);
  const [enviando, setEnviando] = useState(false);
  const [err, setErr] = useState("");
  // El correo no es del dominio de la empresa (D9): se avisa y solo se crea el
  // enlace si quien emite lo confirma con el segundo botón.
  const [dominioDistinto, setDominioDistinto] = useState(false);
  const [emitido, setEmitido] = useState<Emitido | null>(null);

  const ejemplo = (clave: string) => t(clave, { example: clave === "errDomain" ? EJEMPLO_DE_DOMINIO : EJEMPLO_DE_CODIGO });

  async function emitir(ev?: FormEvent, aunAsi = false) {
    ev?.preventDefault();
    setEnviando(true);
    setErr("");
    setDominioDistinto(false);
    setEmitido(null);
    try {
      const res = await fetch("/api/startups/vale", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, socio, dominio, locale: idioma, ...(aunAsi ? { dominioDistinto: true } : {}) }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        url?: string;
        valeId?: string;
        caduca?: string;
        code?: string;
        dominio?: string;
        dominioDelCorreo?: string;
      };
      if (json.code === "dominio_distinto") {
        setDominioDistinto(true);
        setErr(t("errDomainMismatch", { emailDomain: json.dominioDelCorreo ?? "", domain: json.dominio ?? "" }));
        return;
      }
      if (!res.ok || !json.url || !json.valeId || !json.caduca) {
        const clave = json.code ? ERRORES[json.code] : undefined;
        setErr(clave ? ejemplo(clave) : t("errGeneric"));
        return;
      }
      setEmitido({ url: json.url, valeId: json.valeId, caduca: json.caduca, email: email.trim().toLowerCase() });
    } catch {
      setErr(t("errGeneric"));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <section className="equipo">
      <div className="pfc-tarjeta equipo-card">
        <form onSubmit={emitir} className="equipo-form">
          <TextField
            className="equipo-campo equipo-campo--ancho"
            label={t("email")}
            type="email"
            required
            autoComplete="off"
            value={email}
            onChange={(ev) => { setEmail(ev.target.value); setDominioDistinto(false); }}
          />
          <TextField
            className="equipo-campo"
            label={t("partner")}
            hint={t("partnerHint", { example: EJEMPLO_DE_CODIGO })}
            required
            autoComplete="off"
            spellCheck={false}
            value={socio}
            onChange={(ev) => { setSocio(ev.target.value); setDominioDistinto(false); }}
          />
          <TextField
            className="equipo-campo equipo-campo--ancho"
            label={t("domain")}
            hint={t("domainHint", { example: EJEMPLO_DE_DOMINIO })}
            required
            autoComplete="off"
            spellCheck={false}
            value={dominio}
            onChange={(ev) => { setDominio(ev.target.value); setDominioDistinto(false); }}
          />
          <Select
            className="equipo-campo"
            size="lg"
            label={t("locale")}
            options={locales.map((l) => ({ value: l, label: l.toUpperCase() }))}
            value={idioma}
            onChange={(valor) => setIdioma(valor)}
          />
          <button type="submit" className="btn btn-primary equipo-enviar" disabled={enviando}>
            {enviando ? <Spinner size={15} /> : null}
            {enviando ? t("creating") : t("create")}
          </button>
        </form>
        {err ? (
          <p className="billing-err" role="alert">
            {err}
          </p>
        ) : null}
        {dominioDistinto ? (
          <button type="button" className="btn btn-ghost" disabled={enviando} onClick={() => void emitir(undefined, true)}>
            {t("createAnyway")}
          </button>
        ) : null}
      </div>
      {emitido ? (
        <div className="pfc-tarjeta equipo-card" role="status">
          <div className="equipo-head">
            <h2 className="equipo-h">{t("created", { email: emitido.email })}</h2>
            <CopyButton text={emitido.url} />
          </div>
          <p className="disc-src">{emitido.url}</p>
          <p className="ck-note acct-line">
            {t("expires", {
              date: new Intl.DateTimeFormat(locale, { dateStyle: "long", timeStyle: "long", timeZone: "UTC" }).format(
                new Date(emitido.caduca),
              ),
            })}{" "}
            {t("reference", { id: emitido.valeId })}
          </p>
        </div>
      ) : null}
    </section>
  );
}
