"use client";

import type { ReactNode } from "react";

import { usePathname } from "@/i18n/navigation";

import { esPaginaPublica, esPantallaDeAcceso } from "./piel";

/**
 * LA PIEL DE LA 404 BAJO EL PANEL (12-12-2026).
 *
 * La familia UnTwice cuelga del envoltorio `.ut` (untwice.css), y ese
 * envoltorio lo pone el layout (PielPublica.tsx) solo en las rutas públicas y
 * en las cinco de acceso. Bajo /dashboard no lo pone, a propósito: el DOM del
 * panel es el de siempre. Pero una URL que no existe bajo /dashboard no pinta
 * el panel: pinta la 404 (not-found.tsx), y sin envoltorio salía con la cara
 * de antes, incluido el pie del logo «S» de Savings. El CEO la vio:
 * «corrígelo todo y readáptala a lo nuevo».
 *
 * Así que la 404 se pone su propio `.ut` justo donde el layout no lo puso, y
 * en ningún otro sitio: nunca hay dos. Con él llevan la familia la 404 entera,
 * su pie (el de untwice.com) y su modo noche (`[data-tema="noche"]
 * .ut:has(.nf-page)`, untwice.css), como la 404 pública. Se decide por la ruta
 * en el navegador, como el resto de la piel: sin cabeceras ni cookies.
 */
export function PielDeLa404({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  if (esPaginaPublica(pathname) || esPantallaDeAcceso(pathname)) return <>{children}</>;
  return <div className="ut">{children}</div>;
}
