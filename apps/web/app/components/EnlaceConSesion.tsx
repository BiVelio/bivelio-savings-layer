"use client";

import { useLocale } from "next-intl";
import type { ReactNode } from "react";

import { directoAlHostDeCuentas, idiomaValido } from "@/lib/hosts/reglas";
import { useHost } from "@/lib/hosts/useHost";

/**
 * UN `<a>` A UNA RUTA QUE PIDE LA SESIÓN Y NO ES UNA PÁGINA (hoy, la descarga
 * del skill, `/api/skill/descargar`: sin sesión manda al acceso).
 *
 * Con la fase 3A, la sesión vive en app.untwice.com y no en savings.bivelio.com.
 * Desde savings, la ruta de este host no vería la sesión de app, mandaría a
 * `/login`, el 307 llevaría a app.untwice.com y allí se pediría la contraseña
 * otra vez aunque la sesión siguiera viva (M1). En savings y su copia, con la
 * 3A, el enlace va directo a la misma ruta de app.untwice.com
 * (`directoAlHostDeCuentas`); en cualquier otro caso, y antes de saber el host,
 * es la ruta de siempre. La API no se redirige nunca: solo cambia el enlace.
 *
 * Cuando va directo, lleva el idioma de la página en `?idioma=`. En
 * app.untwice.com no hay cookie `NEXT_LOCALE` (es de cada host): sin esto,
 * quien no tiene sesión allí acabaría en un acceso en el idioma del navegador y
 * no en el de la página que leía. La ruta solo lo usa para elegir
 * `/{idioma}/login`. Con la 3A apagada, el enlace es exactamente el de siempre.
 */
export function EnlaceConSesion({ ruta, className, children }: { ruta: string; className?: string; children: ReactNode }) {
  const directo = directoAlHostDeCuentas(ruta, useHost());
  const idioma = idiomaValido(useLocale());
  const href = directo === null ? ruta : idioma ? `${directo}${directo.includes("?") ? "&" : "?"}idioma=${idioma}` : directo;
  return (
    <a className={className} href={href}>
      {children}
    </a>
  );
}
