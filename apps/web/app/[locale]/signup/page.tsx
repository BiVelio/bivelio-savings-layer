import { getTranslations, setRequestLocale } from "next-intl/server";

import { Link } from "@/i18n/navigation";

import AuthForm from "@/app/components/AuthForm";
import { AccesoShell } from "@/app/components/acceso/AccesoShell";
import { metadatosDeAcceso } from "@/app/components/acceso/metadatos";
import { cookiesDelAcceso } from "@/app/components/acceso/cookies-del-acceso";
import { EnlaceConDestino } from "@/app/components/acceso/EnlaceConDestino";
import { Icono } from "@/app/components/acceso/iconos";
import { IntroDeAcceso } from "@/app/components/acceso/PersonajeDeAcceso";
import { PlanElegidoEnAlta, SoloSinPlanElegido } from "@/app/components/acceso/PlanElegidoEnAlta";
import { terminosDeLaOferta, terminosDeLosPlanes } from "@/lib/legal/precios-publicados";
import { LIMITES_MEDIR } from "@/lib/license/medir-publico";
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
  // Título, descripción en su idioma y vista previa al compartir (imagen de
  // untwice.com). Ver app/components/acceso/metadatos.ts. Pantalla de
  // aplicación, no de marketing: fuera del índice, y el candado, aquí a la vista.
  return { ...(await metadatosDeAcceso(locale, "signup")), robots: { index: false, follow: false } };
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
  /** El separador « · », pegado a lo de antes: una línea nunca empieza por «·». */
  const punto = "\u00a0· ";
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
    precio: precios(planes, `${punto}${sinIva}`),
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
        const durante = (precio: string, despues: string) => `${precio}${punto}${t("signupPlan.offerMonthly", { months: oferta.meses, after: despues })}`;
        const primerAno = (precio: string, despues: string) => `${precio}${punto}${t("signupPlan.offerYearly", { after: despues })}`;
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
          letra: `${t("signupPlan.offerFine", { until: oferta.fechaCorta })}${punto}${sinIva}`,
          condiciones: t("signupPlan.offerTerms"),
          nombreDeCondiciones: `${tp("cards.offer.terms")} ${tn("newTab")}`,
        };
      })()
    : null;
  return (
    <AccesoShell
      personaje="erizo"
      // En app.untwice.com: el aviso de cookies bajo la tarjeta y «Ajustes de cookies» al pie (AccesoShell).
      cookies={await cookiesDelAcceso(locale, { conAviso: true })}
    >
      <AuthForm
        mode="signup"
        intro={
          <IntroDeAcceso
            titulo={t("createYourAccount")}
            personaje="erizo"
            sub={
              // Measure, el plan gratis, en la primera pantalla y en una frase:
              // los límites salen de las constantes que aplica la ingesta
              // (lib/license/medir.ts). Quien llega con Pro o Team elegido no la
              // ve: el aviso del plan ocupa su sitio. Desde qué versión ahorra
              // Measure lo dicen el panel (Instalar, al reclamar la clave) y /pricing.
              <SoloSinPlanElegido>
                <p className="sub">
                  {t("signupSubtitle", {
                    seats: LIMITES_MEDIR.asientos,
                    requests: LIMITES_MEDIR.peticionesDiarias.toLocaleString(locale),
                  })}
                </p>
              </SoloSinPlanElegido>
            }
          />
        }
        avisos={<PlanElegidoEnAlta avisos={avisos} oferta={conOferta} />}
        pie={
          <>
            {/* Estático en el HTML; en el navegador conserva el `next` (el plan
                elegido en la portada o la invitación) al pasar al login. Mientras
                la identidad sea COMPARTIDA con Shield y Privacy, el cruce lo dice:
                quien ya tenga cuenta allí no debe crear otra. El día que se
                separen las cuentas (BVSALA_CUENTA_PROPIA=1,
                lib/auth/cuenta-compartida.ts), la pregunta a secas. */}
            <p className="acc-cruce">
              {cuentaCompartidaConLaSuite() ? t("alreadyHaveAccount") : t("alreadyHaveAccountPlain")}{" "}
              <EnlaceConDestino a="/login">{t("crossSignIn")}</EnlaceConDestino>
            </p>
            {/* El motor es open source y no pide cuenta: la salida tiene que verse
                desde aquí, no descubrirse después de registrarse. El `Link` de la
                app lo pinta ya en el HTML como https://untwice.com/{L}/#sdk-install
                (en, es, ca y fr; los demás, /en/): ni el acceso de app.untwice.com
                ni un salto (lib/hosts/reglas.ts, `enlaceAlSitioPublico`). */}
            <p className="acc-oss">
              <Link href="/#sdk-install">
                {t("openSourceCta")}
                <Icono nombre="flecha" />
              </Link>
            </p>
          </>
        }
      />
    </AccesoShell>
  );
}
