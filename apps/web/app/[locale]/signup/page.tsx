import { getTranslations, setRequestLocale } from "next-intl/server";

import { Link } from "@/i18n/navigation";

import AuthForm from "@/app/components/AuthForm";
import { AccesoShell } from "@/app/components/acceso/AccesoShell";
import { cookiesDelAcceso } from "@/app/components/acceso/cookies-del-acceso";
import { EnlaceConDestino } from "@/app/components/acceso/EnlaceConDestino";
import { Icono } from "@/app/components/acceso/iconos";
import { PanelDeMarca } from "@/app/components/acceso/PanelDeMarca";
import { PlanElegidoEnAlta, SoloSinPlanElegido } from "@/app/components/acceso/PlanElegidoEnAlta";
import { terminosDeLaOferta, terminosDeLosPlanes } from "@/lib/legal/precios-publicados";
import { LIMITES_MEDIR, VERSION_MEDIR_AHORRA } from "@/lib/license/medir-publico";
import { cuentaCompartidaConLaSuite } from "@/lib/auth/cuenta-compartida";
import { tarifasDeLosPlanes } from "@/lib/stripe/pricing";

// Las dos hojas de las páginas de acceso (el marco, la tarjeta, los campos y
// sus piezas de affectUI): la portada no las carga. Ver la cabecera de
// `app/components/acceso/acceso.css`.
import "@/app/components/acceso/acceso.css";
import "@/vendor/affectui/affectui-acceso.css";

// El precio del plan elegido lo lee Stripe con una caché de una hora, como en
// /pricing: la página se regenera con el mismo ritmo (ISR).
export const revalidate = 3600;

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "auth" });
  // Pantalla de aplicación, no de marketing: fuera del índice.
  return { title: t("signupTitle"), robots: { index: false, follow: false } };
}

export default async function SignupPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("auth");
  const tp = await getTranslations("pricingPage");
  const tn = await getTranslations("nav");
  // El plan elegido en la portada o en /pricing, con el precio de donde lo lee
  // /pricing. Se pinta en el navegador, y solo si el `next` trae ese plan.
  const planes = terminosDeLosPlanes(locale, await tarifasDeLosPlanes());
  const seats = planes.equipo.incluidos;
  /** «no se añade IVA»: tras el precio sin la oferta y en la letra pequeña con ella. */
  const sinIva = t("signupPlan.exclVat");
  /** El precio de cada plan y periodo, con los importes que se le pasen (los normales o los de la oferta) y lo que vaya detrás. */
  const precios = (p: { pro: { mensual: string; anual: string }; equipo: { mensual: string; anual: string } }, cola = "") => ({
    pro: {
      monthly: t("signupPlan.proMonthly", { price: p.pro.mensual }) + cola,
      yearly: t("signupPlan.proYearly", { price: p.pro.anual }) + cola,
    },
    equipo: {
      monthly: t("signupPlan.teamMonthly", { price: p.equipo.mensual, seats }) + cola,
      yearly: t("signupPlan.teamYearly", { price: p.equipo.anual, seats }) + cola,
    },
  });
  const avisos = {
    titulo: {
      pro: t("signupPlan.chosen", { plan: tp("plans.pro.name") }),
      equipo: t("signupPlan.chosen", { plan: tp("plans.team.name") }),
    },
    // Sin la oferta (sin la variable, o pasado el plazo), el «no se añade IVA» va tras
    // el precio: si no, el alta dejaría de decirlo justo cuando se apaga la oferta.
    precio: precios(planes, ` · ${sinIva}`),
  };
  // Con la oferta Black Friday en plazo: el distintivo de las tarjetas, el
  // importe con la oferta, cuánto dura y el precio de después y, en pequeño,
  // hasta cuándo (hora de Madrid), que no se añade IVA y el enlace a sus condiciones, en
  // otra pestaña y con el nombre de las tarjetas para un lector de pantalla
  // («Condiciones de la oferta»: «Condiciones» a secas no dice cuáles). El
  // componente vuelve al aviso normal si se abre pasado el fin (lib/billing/oferta.ts).
  const oferta = terminosDeLaOferta(locale, await tarifasDeLosPlanes(), Date.now());
  const conOferta = oferta
    ? (() => {
        const rebajado = precios(oferta);
        const durante = (precio: string, despues: string) => `${precio} · ${t("signupPlan.offerMonthly", { months: oferta.meses, after: despues })}`;
        const primerAno = (precio: string, despues: string) => `${precio} · ${t("signupPlan.offerYearly", { after: despues })}`;
        return {
          hasta: oferta.hasta,
          distintivo: tp("cards.offer.badge", { pct: oferta.pct }),
          precio: {
            pro: {
              monthly: durante(rebajado.pro.monthly, planes.pro.mensual),
              yearly: primerAno(rebajado.pro.yearly, planes.pro.anual),
            },
            equipo: {
              monthly: durante(rebajado.equipo.monthly, planes.equipo.mensual),
              yearly: primerAno(rebajado.equipo.yearly, planes.equipo.anual),
            },
          },
          letra: `${t("signupPlan.offerFine", { until: oferta.fechaCorta })} · ${sinIva}`,
          condiciones: t("signupPlan.offerTerms"),
          nombreDeCondiciones: `${tp("cards.offer.terms")} ${tn("newTab")}`,
        };
      })()
    : null;
  return (
    <AccesoShell
      lateral={<PanelDeMarca locale={locale} />}
      etiquetaLateral={t("panel.receiptMeta")}
      // En app.untwice.com: el aviso de cookies bajo la tarjeta y «Ajustes de cookies» al pie (AccesoShell).
      cookies={await cookiesDelAcceso(locale, { conAviso: true })}
      pie={
        <Link href="/" className="acc-volver">
          {t("backToVerifier")}
        </Link>
      }
    >
      <div className="acc-intro">
        <h1>{t("createYourAccount")}</h1>
        {/* Desde #634 la entradilla ya no habla de la suite («Una cuenta BiVelio
            para la nube…»): la cuenta compartida la dice la nota de abajo, que
            sí va detrás de BVSALA_CUENTA_PROPIA. */}
        <p className="sub">{t("signupSubtitle")}</p>
      </div>
      <PlanElegidoEnAlta avisos={avisos} oferta={conOferta} />
      <AuthForm mode="signup" />
      {/* Estático en el HTML; en el navegador conserva el `next` (el plan
          elegido en la portada o la invitación) al pasar al login. */}
      <p className="auth-alt acc-cruce">
        {t("alreadyHaveAccount")} <EnlaceConDestino a="/login">{t("signIn")}</EnlaceConDestino>
      </p>
      <div className="acc-notas">
        {/* También se puede empezar gratis con Medir: límites desde las
            constantes que aplica la ingesta (lib/license/medir.ts), y desde qué
            versión del paquete ahorra (las anteriores solo observan). Quien
            llega con Pro o Team elegido no la ve: ya ha decidido pagar. */}
        <SoloSinPlanElegido>
          <p className="acc-nota">
            {t("signupMedir", {
              seats: LIMITES_MEDIR.asientos,
              requests: LIMITES_MEDIR.peticionesDiarias.toLocaleString(locale),
              saves: VERSION_MEDIR_AHORRA,
            })}
          </p>
        </SoloSinPlanElegido>
        {/* Mientras la identidad sea COMPARTIDA con el resto de la suite (Shield,
            Privacy, la app de BiVelio), quien ya tenga cuenta allí no debe crear
            otra. El día que se separen las cuentas (BVSALA_CUENTA_PROPIA=1,
            lib/auth/cuenta-compartida.ts) la nota sería falsa y no se pinta. */}
        {cuentaCompartidaConLaSuite() ? <p className="acc-nota">{t("signupSsoNote")}</p> : null}
      </div>
      {/* El motor es open source y no pide cuenta: la salida tiene que verse
          desde aquí, no descubrirse después de registrarse. */}
      <p className="acc-oss">
        <span className="acc-oss-q">{t("openSourceQuestion")}</span>
        <Link href="/#sdk-install" className="acc-oss-a">
          {t("openSourceLink")}
          <Icono nombre="flecha" />
        </Link>
      </p>
    </AccesoShell>
  );
}
