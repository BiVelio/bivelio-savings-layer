"use client";

import { useTranslations } from "next-intl";

import { MensajeDeAcceso } from "@/app/components/acceso/AccesoEstado";
import { AccesoShell, type CookiesDelAcceso } from "@/app/components/acceso/AccesoShell";
import { IntroDeAcceso } from "@/app/components/acceso/PersonajeDeAcceso";

/**
 * EL FORMULARIO NO SE PUEDE ABRIR AHORA (15-12-2026): la base no contestó al
 * comprobar el enlace. No es un enlace inventado (eso sigue siendo un 404): se
 * dice «vuelve en unos minutos», en el mismo marco que el formulario, y la
 * página avisa al operador. Sin nombrar a la comunidad ni pintar el token.
 */
export function SolicitudNoDisponible({ cookies }: { cookies?: CookiesDelAcceso }) {
  const t = useTranslations("startupsSolicitud");
  return (
    <AccesoShell personaje="gato" cookies={cookies}>
      <IntroDeAcceso titulo={t("title")} personaje="gato" />
      <MensajeDeAcceso tipo="error" id="sol-no-disponible">
        {t("unavailable")}
      </MensajeDeAcceso>
    </AccesoShell>
  );
}
