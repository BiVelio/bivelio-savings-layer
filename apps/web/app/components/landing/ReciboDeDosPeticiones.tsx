import { BANCO_EN_VIVO } from "@/lib/portada/banco-en-vivo";

import { DOS_PETICIONES as D } from "./dos-peticiones";

/**
 * THE RECEIPT OF TWO REQUESTS — the paper ticket of untwice.com, drawn in
 * HTML and CSS (`.ut-tique`, untwice.css), in the home's scene (level 2c).
 *
 * Two rows of the published GSM8K run (dos-peticiones.ts, gated against the
 * report): the request that went to the provider and what it cost, and the
 * same request again, answered from the cache. Every figure is formatted here
 * from those constants for the page's locale; the messages carry none.
 *
 * One image for a screen reader (`role="img"`): the sentence in `aria` says
 * the whole receipt, with the basis of each figure.
 */
type Traductor = (clave: string, valores?: Record<string, string | number>) => string;

export function ReciboDeDosPeticiones({ t, locale }: { t: Traductor; locale: string }) {
  const entero = new Intl.NumberFormat(locale, { maximumFractionDigits: 0, useGrouping: "always" });
  const usd = new Intl.NumberFormat(locale, { style: "currency", currency: "USD", currencyDisplay: "narrowSymbol", minimumFractionDigits: 6, maximumFractionDigits: 6 });
  const ms = new Intl.NumberFormat(locale, { style: "unit", unit: "millisecond", maximumFractionDigits: 0, useGrouping: "always" });
  const modelo = D.modelo.split("/").pop() ?? "";
  const coste = usd.format(D.proveedor.costeUsd);
  const cero = usd.format(D.atajo.costeUsd);
  const msProveedor = ms.format(D.proveedor.latenciaMs);
  const msAtajo = ms.format(D.atajo.latenciaMs);
  const a = `#${D.proveedor.numero}`;
  const b = `#${D.atajo.numero}`;

  return (
    <div className="ut-tique" role="img" aria-label={t("aria", { a, b, coste, cero, ms: msProveedor, msAtajo })}>
      <div className="ut-tique-cab">
        <span>{t("title")}</span>
        <span lang="en">UnTwice</span>
      </div>
      <div className="ut-tique-sub">
        {BANCO_EN_VIVO.bateria} · {modelo} · {t("config")} · {BANCO_EN_VIVO.fecha}
      </div>
      <hr />
      <div className="ut-tique-fila">
        <span>{a}</span>
        <span>
          <span className="ut-tique-via" data-via="proveedor">
            {t("provider")}
          </span>
          <span className="ut-tique-base">{t("measured")}</span>
        </span>
        <span>{coste}</span>
        <span className="ut-tique-det">
          {t("tokens", { entrada: entero.format(D.proveedor.entrada), salida: entero.format(D.proveedor.salida) })} · {msProveedor}
        </span>
      </div>
      <div className="ut-tique-fila">
        <span>{b}</span>
        <span>
          <span className="ut-tique-via" data-via="atajo">
            {t("shortcut")}
          </span>
          <span className="ut-tique-base">{t("reference")}</span>
        </span>
        <span>{cero}</span>
        <span className="ut-tique-det">
          {t("calls", { llamadas: entero.format(D.atajo.llamadas) })} · {msAtajo}
        </span>
      </div>
      <hr />
      <div className="ut-tique-pie">{t("foot", { huella: D.huella })}</div>
    </div>
  );
}
