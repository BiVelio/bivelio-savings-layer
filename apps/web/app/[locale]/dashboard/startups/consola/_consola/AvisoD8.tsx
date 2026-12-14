"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";

import { Notice } from "@/app/components/ui/Notice";
import { Spinner } from "@/vendor/affectui/spinner-clean";

import { claveDeError, llamar } from "./llamar";

/**
 * LA APERTURA EN LA CONSOLA (el nombre viene de D8, que esperaba al 1-1-2027 y
 * quedó sustituida el 14-12-2026: las startups activan ya). Antes de la
 * apertura solo salían los dominios de prueba (los dice) y el resto se guardaba
 * como programado. Desde la apertura todo sale al momento y este aviso solo
 * aparece si quedan programadas: NADA SALE SOLO (no hay cron), el emisor pulsa
 * «Enviar ahora», `porPulsacion` cada vez, y el aviso lo dice así. El servidor
 * vuelve a comprobar la fecha.
 */
export function AvisoD8({
  antes,
  dominiosDePrueba,
  programadas,
  porPulsacion,
}: {
  antes: boolean;
  dominiosDePrueba: string[];
  programadas: number;
  porPulsacion: number;
}) {
  const t = useTranslations("startupsConsola");
  const router = useRouter();
  const [enviando, setEnviando] = useState(false);
  const [mensaje, setMensaje] = useState<{ tipo: "ok" | "error"; texto: string } | null>(null);

  if (!antes && programadas === 0 && !mensaje) return null;

  async function enviarAhora() {
    setEnviando(true);
    setMensaje(null);
    const r = await llamar<{ enviadas?: number; fallidas?: number; restantes?: number }>("/api/startups/consola/invitaciones", {
      accion: "enviar_programadas",
    });
    setEnviando(false);
    if (!r.ok) {
      setMensaje({ tipo: "error", texto: t(claveDeError(r.datos.code), { example: "example.com", max: 0 }) });
      return;
    }
    setMensaje({
      tipo: r.datos.fallidas ? "error" : "ok",
      texto: t("d8.sent", { sent: r.datos.enviadas ?? 0, failed: r.datos.fallidas ?? 0, left: r.datos.restantes ?? 0 }),
    });
    router.refresh();
  }

  return (
    <Notice
      tono={antes ? "info" : "warn"}
      role="note"
      acciones={
        !antes && programadas > 0 ? (
          <button type="button" className="btn btn-primary btn-sm" disabled={enviando} onClick={() => void enviarAhora()}>
            {enviando ? <Spinner size={13} /> : null}
            {t("d8.sendNow")}
          </button>
        ) : null
      }
    >
      {antes ? <p>{t("d8.before", { max: porPulsacion })}</p> : null}
      {antes ? <p>{dominiosDePrueba.length ? t("d8.testDomains", { domains: dominiosDePrueba.join(", ") }) : t("d8.noTestDomains")}</p> : null}
      {programadas > 0 ? <p>{t("d8.scheduled", { count: programadas })}</p> : null}
      {!antes && programadas > 0 ? <p>{t("d8.pressToSend", { max: porPulsacion })}</p> : null}
      {mensaje ? (
        <p className={`equipo-msg ${mensaje.tipo}`} role={mensaje.tipo === "error" ? "alert" : "status"}>
          {mensaje.texto}
        </p>
      ) : null}
    </Notice>
  );
}
