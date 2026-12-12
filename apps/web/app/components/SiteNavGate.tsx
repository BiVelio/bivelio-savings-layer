"use client";

import { usePathname } from "@/i18n/navigation";
import type { ReactNode } from "react";

import { esPantallaDeAcceso } from "./piel";

/**
 * Hides the marketing/top NavBar on the dashboard, which has its own topbar +
 * sidebar shell, and on the five access screens, which have their own header
 * (brand and language only: CabeceraDeAcceso, «castillo», 10-12-2026) and no
 * announcement band. Wrapping the (async, server) NavBar as children keeps the
 * auth check server-side while gating visibility by route on the client.
 *
 * A 404 under /dashboard is hidden here too: by the route alone this gate
 * cannot tell the dashboard from its 404. That 404 paints its own minimal
 * header instead (CabeceraDeLa404DelPanel.tsx, 12-12-2026).
 */
export function SiteNavGate({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  if (pathname === "/dashboard" || pathname.startsWith("/dashboard/")) return null;
  if (esPantallaDeAcceso(pathname)) return null;
  return <>{children}</>;
}

/**
 * Lo que el layout pinta bajo la cabecera pública y que en las cinco
 * pantallas de acceso pinta su propio marco, tras SU cabecera (AccesoShell):
 * el aviso de cookies del lugar `cabecera`. Pintado aquí quedaría delante de
 * la cabecera de acceso en el DOM, y el tabulador y el lector de pantalla lo
 * encontrarían antes que lo que se ve encima (WCAG 2.4.3).
 */
export function FueraDelAcceso({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return esPantallaDeAcceso(pathname) ? null : <>{children}</>;
}
