import type { ReactNode } from "react";

import { MensajesCliente } from "@/i18n/MensajesCliente";

// El formulario público de UnTwice for Startups (/<l>/startups/solicitar/<token>)
// es cliente: traduce con `startupsSolicitud` y el marco de acceso. El layout
// del idioma solo entrega al navegador la barra; ver i18n/mensajes-cliente.ts
// y su test, que vigila que no falte nada.
export default async function LayoutDeStartups({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return (
    <MensajesCliente tramo="solicitud" locale={locale}>
      {children}
    </MensajesCliente>
  );
}
