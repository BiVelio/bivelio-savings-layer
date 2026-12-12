"use client";

import type { ReactNode } from "react";

import { HOST_APP, hostDe } from "@/lib/hosts/reglas";
import { useHost } from "@/lib/hosts/useHost";

/**
 * UN ENLACE DEL PIE A untwice.com (12-12-2026), con la URL ya entera
 * (`paginaDelSitioPublico`, lib/hosts/reglas.ts).
 *
 * Se abre como los demás enlaces de la app a una página pública
 * (i18n/Enlace.tsx, AUTH-M1): en app.untwice.com, en OTRA pestaña, porque la
 * sesión vive en ese host, con el aviso para el lector de pantalla
 * (`nav.newTab`, que llega ya traducido en `aviso`); en cualquier otro host,
 * en la misma. El servidor no sabe el host de una página estática: pinta el
 * enlace de la misma pestaña y el navegador lo corrige al hidratar, igual que
 * el `Link` de la app. El destino no cambia nunca: es siempre la página de
 * untwice.com.
 */
export function EnlaceAlSitioPublico({ href, aviso, className, children }: { href: string; aviso: string; className?: string; children: ReactNode }) {
  const host = useHost();
  if (hostDe(host) !== HOST_APP) {
    return (
      <a href={href} className={className}>
        {children}
      </a>
    );
  }
  return (
    <a href={href} className={className} target="_blank" rel="noopener">
      {children}
      <span className="sr-only"> {aviso}</span>
    </a>
  );
}
