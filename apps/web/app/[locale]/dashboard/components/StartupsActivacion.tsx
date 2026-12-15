"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";

import { Notice } from "@/app/components/ui";
import { quitarValeDeLaBarra } from "@/lib/billing/startups-barra";
import { Spinner } from "@/vendor/affectui/spinner-clean";

/**
 * EstadoDelValeEnCuenta (lib/billing/startups.ts) más `cancelado`: vuelve de
 * Stripe sin haber activado (la URL de cancelación no lleva el vale); y
 * `cerrado`: trae un vale con el programa apagado (BVSALA_STARTUPS), así que
 * ese enlace ya no activa nada (15-12-2026).
 */
export type EstadoDeLaTarjeta =
  | "listo"
  | "invalido"
  | "caducado"
  | "otro_correo"
  | "anulado"
  | "ya_activo"
  | "ya_suscrito"
  | "solo_propietario"
  | "no_disponible"
  | "cancelado"
  | "cerrado";

/** El mensaje de cada estado que no es «listo» (claves de `dashboard`). */
export const MENSAJE_DEL_ESTADO: Record<Exclude<EstadoDeLaTarjeta, "listo">, string> = {
  invalido: "startups.invalid",
  caducado: "startups.expired",
  otro_correo: "startups.otherEmail",
  anulado: "startups.revoked",
  ya_activo: "startups.alreadyActive",
  ya_suscrito: "startups.alreadyPlan",
  solo_propietario: "startups.ownerOnly",
  no_disponible: "startups.unavailable",
  cancelado: "startups.cancelled",
  cerrado: "startups.closed",
};

/** Los `code` del checkout del vale, traducidos (claves de `dashboard`). */
export const ERRORES_DEL_VALE: Record<string, string> = {
  vale_invalido: "startups.invalid",
  vale_caducado: "startups.expired",
  vale_otro_correo: "startups.otherEmail",
  vale_anulado: "startups.revoked",
  vale_usado: "startups.used",
  activacion_en_curso: "startups.inProgress",
  startups_solo_propietario: "startups.ownerOnly",
  correo_desechable: "startups.disposable",
  correo_sin_verificar: "startups.notVerified",
  startups_no_configurado: "startups.unavailable",
  no_encontrado: "startups.unavailable",
  ya_suscrito: "startups.alreadyPlan",
  pago_en_curso: "accountPlanStrip.errPagoEnCurso",
  suscripcion_en_stripe: "accountPlanStrip.errSuscripcionEnStripe",
};

/**
 * UNTWICE FOR STARTUPS EN LA PÁGINA DE CUENTA: el botón «Activa tu año gratis
 * de Team», o por qué no se puede.
 *
 * Antes del botón, LAS CONDICIONES EN CLARO (decisión del 12-12-2026): se pide
 * tarjeta para verificar la empresa, hoy se pagan 0 €, el día del final el plan
 * Team anual se renueva solo al precio publicado salvo que se cancele antes,
 * cómo se cancela y que avisamos antes. Las cifras llegan formateadas del
 * servidor (`renovacion`), de los Prices de Team: aquí no se escribe ninguna.
 *
 * El vale llega del servidor SOLO si está listo para activarse. Al montar, se
 * quita `?vale=` de la barra de direcciones (lib/billing/startups-barra.ts):
 * así no se queda en el historial ni en un enlace copiado. Lo decide todo el
 * servidor: aquí no se verifica nada, solo se pinta y se envía.
 */
export function StartupsActivacion({
  estado,
  vale = null,
  fin,
  asientos,
  renovacion,
  avisos,
}: {
  estado: EstadoDeLaTarjeta;
  /** El vale, solo con `estado === "listo"`. */
  vale?: string | null;
  /** La fecha del final del año gratis, ya formateada en el servidor. */
  fin: string;
  asientos: number;
  /** Lo que se paga hoy y al renovar, ya formateado en el servidor (lib/legal/precios-publicados.ts). */
  renovacion: { hoy: string; anual: string; extraAnual: string };
  /** Los días de antelación de los avisos de la renovación, del primero al último (`STARTUPS.diasDeAviso`). */
  avisos: readonly [number, number];
}) {
  const t = useTranslations("dashboard");
  const locale = useLocale();
  const [cargando, setCargando] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    quitarValeDeLaBarra(window);
  }, []);

  async function activar() {
    if (!vale) return;
    setCargando(true);
    setErr("");
    try {
      const res = await fetch("/api/stripe/checkout", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ vale, locale }),
      });
      const json = (await res.json().catch(() => ({}))) as { url?: string; error?: string; code?: string };
      if (!res.ok || !json.url) {
        const clave = json.code ? ERRORES_DEL_VALE[json.code] : undefined;
        setErr(clave ? t(clave) : json.error || t("startups.error"));
        setCargando(false);
        return;
      }
      window.location.href = json.url;
    } catch {
      setErr(t("startups.error"));
      setCargando(false);
    }
  }

  if (estado !== "listo" || !vale) {
    const clave = MENSAJE_DEL_ESTADO[estado === "listo" ? "invalido" : estado];
    const tono = estado === "ya_activo" ? "ok" : estado === "cancelado" || estado === "solo_propietario" ? "info" : "warn";
    return (
      <Notice tono={tono} role="status" titulo={t("startups.eyebrow")} className="acct-banner">
        {t(clave)}
      </Notice>
    );
  }

  return (
    <section className="equipo acct-banner" aria-labelledby="startups-titulo">
      <div className="pfc-tarjeta equipo-card">
        <div className="equipo-head">
          <div>
            <p className="acct-k">{t("startups.eyebrow")}</p>
            <h2 id="startups-titulo" className="equipo-h">
              {t("startups.title")}
            </h2>
          </div>
        </div>
        <p className="acct-line">{t("startups.body", { seats: asientos, date: fin, today: renovacion.hoy })}</p>
        <p className="acct-line">
          {t("startups.renewal", { date: fin, price: renovacion.anual, seats: asientos, extra: renovacion.extraAnual })}
        </p>
        <p className="acct-line">
          {t("startups.cancel", { date: fin, firstReminder: avisos[0], lastReminder: avisos[1] })}
        </p>
        <p className="ck-note acct-line">{t("startups.note", { seats: asientos })}</p>
        <div className="billing-cta">
          <div className="acct-buy">
            <button type="button" className="btn btn-primary" disabled={cargando} aria-busy={cargando || undefined} onClick={activar}>
              {cargando ? <Spinner size={15} /> : null}
              {t("startups.activate")}
            </button>
          </div>
          {err ? (
            <p className="billing-err" role="alert">
              {err}
            </p>
          ) : null}
        </div>
      </div>
    </section>
  );
}
