"use client";

import { useState, type FormEvent } from "react";
import { useLocale, useTranslations } from "next-intl";

import { AccesoEnviado, MensajeDeAcceso } from "@/app/components/acceso/AccesoEstado";
import { AccesoShell, type CookiesDelAcceso } from "@/app/components/acceso/AccesoShell";
import { Icono } from "@/app/components/acceso/iconos";
import { IntroDeAcceso } from "@/app/components/acceso/PersonajeDeAcceso";
import { EN_PAUSA } from "@/lib/mudanza/pausa";
import { Button } from "@/vendor/affectui/button-clean";
import { TextField } from "@/vendor/affectui/text-field-clean";

/** Los `code` de POST /api/startups/solicitar con texto propio (claves de `startupsSolicitud.errors`). */
const ERRORES = new Set(["empresa", "dominio", "correo", "dominio_distinto", "correo_gratuito", "correo_desechable", "limite"]);

/**
 * PEDIR EL AÑO GRATIS DESDE EL ENLACE DE UNA COMUNIDAD. Empresa, web, correo de
 * trabajo (del dominio de la web, D9) y, si quiere, una nota sobre su
 * programa. La página no nombra a la comunidad: solo «UnTwice for Startups».
 *
 * `sol_extra` es el campo trampa: fuera de la vista y del tabulador, y con un
 * nombre, un id y una etiqueta que ningún navegador reconoce como teléfono,
 * dirección o nombre (un autorrelleno no lo toca). Si llega relleno, la
 * solicitud se guarda igual, marcada, y el emisor la ve aparte. El token va en
 * la ruta y no se pinta nunca.
 *
 * Antes de pedir, lo mismo que dirán el correo y la Cuenta (#688): activar pide
 * una tarjeta (`hoy`: 0 en la moneda de Team anual, ya formateado) y a los 12
 * meses el plan Team anual se renueva solo salvo que se cancele, con los avisos
 * de `avisos` días antes (STARTUPS.diasDeAviso). Los dos los pasa la página:
 * este componente es de cliente y no importa lib/billing/startups.ts.
 */
export function FormularioDeSolicitud({
  token,
  avisos,
  hoy,
  cookies,
}: {
  token: string;
  avisos: readonly [number, number];
  hoy: string;
  cookies?: CookiesDelAcceso;
}) {
  const t = useTranslations("startupsSolicitud");
  const tm = useTranslations("mantenimiento");
  const locale = useLocale();
  const [empresa, setEmpresa] = useState("");
  const [web, setWeb] = useState("");
  const [email, setEmail] = useState("");
  const [nota, setNota] = useState("");
  const [extra, setExtra] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hecha, setHecha] = useState<string | null>(null);

  async function enviar(ev: FormEvent) {
    ev.preventDefault();
    setEnviando(true);
    setError(null);
    try {
      const res = await fetch("/api/startups/solicitar", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token, empresa, web, email, nota, idioma: locale, sol_extra: extra }),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; code?: string };
      if (res.ok && json.ok) {
        setHecha(email.trim());
        return;
      }
      if (json.code === EN_PAUSA) {
        setError(tm("guardar"));
        return;
      }
      setError(t(json.code && ERRORES.has(json.code) ? `errors.${json.code}` : "errors.generic"));
    } catch {
      setError(t("errors.generic"));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <AccesoShell personaje="gato" cookies={cookies}>
      <IntroDeAcceso titulo={t("title")} sub={<p className="sub">{t("intro")}</p>} personaje="gato" />
      {hecha ? (
        <AccesoEnviado icono="hecho" tono="ok" titulo={t("doneTitle")}>
          {t("done", { email: hecha })}
        </AccesoEnviado>
      ) : (
        <form onSubmit={enviar} noValidate aria-busy={enviando || undefined}>
          {error ? (
            <MensajeDeAcceso tipo="error" id="sol-aviso">
              {error}
            </MensajeDeAcceso>
          ) : null}
          <TextField
            className="acc-campo"
            id="sol-empresa"
            label={t("company")}
            icon={<Icono nombre="organizacion" />}
            autoComplete="organization"
            required
            maxLength={120}
            value={empresa}
            onChange={(e) => setEmpresa(e.target.value)}
          />
          <TextField
            className="acc-campo"
            id="sol-web"
            label={t("website")}
            hint={t("websiteHint")}
            autoComplete="url"
            inputMode="url"
            spellCheck={false}
            required
            maxLength={255}
            value={web}
            onChange={(e) => setWeb(e.target.value)}
          />
          <TextField
            className="acc-campo"
            id="sol-email"
            label={t("email")}
            hint={t("emailHint")}
            type="email"
            icon={<Icono nombre="correo" />}
            autoComplete="email"
            required
            maxLength={254}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <TextField
            className="acc-campo"
            id="sol-nota"
            label={t("note")}
            hint={t("noteHint")}
            autoComplete="off"
            maxLength={500}
            value={nota}
            onChange={(e) => setNota(e.target.value)}
          />
          <div className="sol-tarro" aria-hidden="true">
            <label htmlFor="sol-extra">{t("trap")}</label>
            <input
              id="sol-extra"
              name="sol_extra"
              type="text"
              tabIndex={-1}
              autoComplete="off"
              data-1p-ignore="true"
              data-lpignore="true"
              value={extra}
              onChange={(e) => setExtra(e.target.value)}
            />
          </div>
          <Button className="acc-enviar" type="submit" variant="primary" size="xl" block loading={enviando}>
            {enviando ? t("sending") : t("submit")}
          </Button>
          <p className="acc-legal">{t("renewal", { today: hoy, first: avisos[0], last: avisos[1] })}</p>
          <p className="acc-legal">
            {t.rich("terms", { privacy: (c) => <a href={`/${locale}/privacy`}>{c}</a> })}
          </p>
        </form>
      )}
    </AccesoShell>
  );
}
