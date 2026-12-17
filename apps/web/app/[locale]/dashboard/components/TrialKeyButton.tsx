"use client";

import { useRouter } from "next/navigation";
import { useTranslations, useLocale } from "next-intl";
import { useState } from "react";

import { Spinner } from "@/vendor/affectui/spinner-clean";

import type { EstadoMedir } from "../medir";
import { pistaDeLaClave, recargarTrasLaClave } from "../pista-de-la-clave";
import { CopyButton } from "./CopyButton";

type State = "idle" | "loading" | "done" | "error";

/**
 * License-key issuance (owner/pilot only — gated server-side). BV-SALA is paid:
 * self-serve keys arrive with Stripe checkout. For an allow-listed owner this mints
 * a real signed key and reveals it once; everyone else gets the "checkout coming
 * online" message from the API.
 */
export function TrialKeyButton({
  // Formateados en el servidor por InstallLicensePanel. Ver el comentario de
  // lib/format/precio.ts: formatear también aquí reabriría el error #418.
  monthly,
  yearly,
  oferta = null,
  medir,
}: {
  monthly: string;
  yearly: string;
  /** La oferta Black Friday en curso (Pro, ya formateada en el servidor); `null` fuera de plazo. */
  oferta?: { monthly: string; yearly: string; meses: number } | null;
  /** El plan de la organización visto por el panel (`ctx.medir`): decide la pista con `pistaDeLaClave`. */
  medir?: EstadoMedir;
}) {
  const t = useTranslations("dashboard");
  const locale = useLocale();
  const router = useRouter();
  const [state, setState] = useState<State>("idle");
  const [token, setToken] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  // El plan de la licencia entregada (`measure`, `pro`…): con `medir` decide la
  // pista que va debajo (ver `pistaDeLaClave`).
  const [planDeLaClave, setPlanDeLaClave] = useState<string | null>(null);
  const [msg, setMsg] = useState("");

  async function getKey() {
    setState("loading");
    setMsg("");
    try {
      // 1) La licencia PAGADA, si existe. El webhook de Stripe la emitía y
      // descartaba el token, así que quien pagaba no tenía NINGUNA forma de
      // recogerlo y el SDK, fail-closed, no arrancaba ni una vez. Se pide primero
      // porque es la que corresponde a un cliente de pago; 404 significa
      // simplemente que aún no hay ninguna.
      const actual = await fetch("/api/license/current");
      if (actual.ok) {
        const json = (await actual.json()) as { token?: string; expiresAt?: string; plan?: string };
        if (json.token) {
          setToken(json.token);
          setExpiresAt(json.expiresAt ?? "");
          setPlanDeLaClave(json.plan ?? null);
          setState("done");
          // Una clave de PAGO con la página pintada como si no pagara (la
          // suscripción aún en `incomplete`, o el webhook sin llegar al cargarla):
          // se vuelve a pedir la página para que la receta, el paso 1 y la nota
          // final se pinten con el plan de verdad, como hace MeasureClaimButton.
          // Este botón conserva su estado (la clave sigue a la vista).
          if (recargarTrasLaClave(json.plan)) router.refresh();
          return;
        }
      }

      // 2) Sin licencia de pago: la ruta interna (allow-list del dueño, o el 402
      // que explica que se entra por checkout).
      const res = await fetch("/api/license/trial", { method: "POST" });
      const json = (await res.json()) as {
        token?: string;
        expiresAt?: string;
        plan?: string;
        error?: string;
        code?: string;
      };
      if (!res.ok || !json.token) {
        setState("error");
        // El servidor manda un CÓDIGO y se traduce aquí. Antes se pintaba
        // `json.error` tal cual: una frase en inglés que además decía que el pago
        // de autoservicio «aún no está habilitado» — justo lo que el cliente
        // acababa de usar. Los dos motivos llevan a acciones opuestas, así que
        // cada uno tiene su texto.
        const porCodigo: Record<string, string> = {
          pago_en_curso: t("trialKeyButton.errPaymentPending"),
          sin_suscripcion: t("trialKeyButton.errNoSubscription"),
        };
        setMsg((json.code && porCodigo[json.code]) || t("trialKeyButton.errCreate"));
        return;
      }
      setToken(json.token);
      setExpiresAt(json.expiresAt ?? "");
      setState("done");
      // La ruta interna emite una licencia de pago (Pro, sin `plan` en la
      // respuesta): lo mismo que arriba.
      if (recargarTrasLaClave(json.plan)) router.refresh();
    } catch {
      setState("error");
      setMsg(t("trialKeyButton.errNetwork"));
    }
  }

  if (state === "done") {
    return (
      <div className="trialkey keyreveal">
        <div className="ck-note keyreveal-k">
          {t("trialKeyButton.keyLabel", {
            suffix: expiresAt
              ? t("trialKeyButton.validUntil", { date: new Date(expiresAt).toLocaleDateString(locale) })
              : "",
          })}
        </div>
        <div className="code2 keyreveal-v">
          <span className="keyreveal-token">{token}</span>
          <CopyButton text={token} />
        </div>
        <p className="ck-note keyreveal-n">
          {pistaDeLaClave(planDeLaClave, medir) === "measure"
            ? t("measurePlan.keyHint")
            : t.rich("trialKeyButton.pasteHint", {
                code: () => <code>createSavingsLayer({"{ licenseKey }"})</code>,
              })}
        </p>
      </div>
    );
  }

  return (
    <div className="trialkey">
      <button type="button" className="btn btn-primary sak-btn" onClick={getKey} disabled={state === "loading"}>
        {state === "loading" ? <Spinner size={15} /> : null}
        {state === "loading" ? t("trialKeyButton.issuing") : t("trialKeyButton.getKey")}
      </button>
      {state === "error" ? (
        <p className="ck-note sak-err" role="alert">{msg}</p>
      ) : (
        <p className="ck-note sak-hint">
          {oferta
            ? t("trialKeyButton.priceNoteOffer", {
                monthly: oferta.monthly,
                yearly: oferta.yearly,
                months: oferta.meses,
                afterMonthly: monthly,
                afterYearly: yearly,
              })
            : t("trialKeyButton.priceNote", { monthly, yearly })}
        </p>
      )}
    </div>
  );
}
