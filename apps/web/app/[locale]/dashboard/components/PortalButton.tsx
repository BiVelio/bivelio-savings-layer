"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";

import { Spinner } from "@/vendor/affectui/spinner-clean";

import { claveDelErrorDeFacturacion } from "./errores-de-facturacion";

/**
 * Botón al portal de facturación de Stripe, suelto (sin los CTA de compra).
 *
 * Existe aparte de `BillingButtons` porque el aviso de impago tiene que ofrecer
 * la acción que ARREGLA el problema —actualizar la tarjeta— sin arrastrar los
 * botones de comprar, que en ese momento son justo lo que no hay que pulsar.
 */
export function PortalButton({ label }: { label: string }) {
  const t = useTranslations("dashboard");
  const locale = useLocale();
  const [cargando, setCargando] = useState(false);
  const [err, setErr] = useState("");

  async function abrir() {
    setCargando(true);
    setErr("");
    try {
      const res = await fetch("/api/stripe/portal", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ locale }),
      });
      const json = (await res.json().catch(() => ({}))) as { url?: string; error?: string; code?: string };
      if (!res.ok || !json.url) {
        // Los `code` del portal: el año gratis de UnTwice for Startups sin su
        // configuración propia (se gestiona con soporte) y, desde el
        // 15-12-2026, `reintentar` (la base o Stripe no contestan). Se traducen
        // (errores-de-facturacion.ts): antes el 503 salía en inglés en los 12 idiomas.
        const clave = claveDelErrorDeFacturacion(json.code);
        setErr(clave ? t(clave) : json.error || t("accountPlanStrip.checkoutError"));
        setCargando(false);
        return;
      }
      window.location.href = json.url;
    } catch {
      setErr(t("accountPlanStrip.checkoutError"));
      setCargando(false);
    }
  }

  return (
    <div className="billing-cta billing-cta--solo">
      <button type="button" className="btn btn-primary" disabled={cargando} onClick={abrir}>
        {cargando ? <Spinner size={15} /> : null}
        {label}
      </button>
      {err ? (
        <p className="billing-err" role="alert">
          {err}
        </p>
      ) : null}
    </div>
  );
}
