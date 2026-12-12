import type { ReactNode } from "react";
import { notFound } from "next/navigation";

import { MensajesCliente } from "@/i18n/MensajesCliente";
import { puedeUsarLaConsola } from "@/lib/startups/consola";

import { loadDashboard } from "../../load";

/**
 * LA PUERTA DE LA CONSOLA DE STARTUPS, en el layout y no solo en cada página.
 *
 * Una página que llama a `notFound()` se pinta DENTRO de sus layouts: si este
 * layout entregara los textos de la consola sin mirar quién pide, la 404 de un
 * curioso los llevaría en su carga RSC. Por eso la comprobación va aquí, antes
 * del proveedor: para cualquiera que no sea el emisor con la consola
 * encendida, 404 sin un solo texto de la consola. Y por eso los textos van en
 * su propio tramo (`consola`) y no en el del panel, que ven todos.
 */
export default async function LayoutDeLaConsola({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const { user } = await loadDashboard();
  if (!puedeUsarLaConsola(user)) notFound();
  return (
    <MensajesCliente tramo="consola" locale={locale}>
      {children}
    </MensajesCliente>
  );
}
