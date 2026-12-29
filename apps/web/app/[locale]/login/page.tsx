import { getTranslations, setRequestLocale } from "next-intl/server";

import AuthForm from "@/app/components/AuthForm";
import { MensajeDeAcceso } from "@/app/components/acceso/AccesoEstado";
import { AccesoShell } from "@/app/components/acceso/AccesoShell";
import { metadatosDeAcceso } from "@/app/components/acceso/metadatos";
import { cookiesDelAcceso } from "@/app/components/acceso/cookies-del-acceso";
import { EnlaceConDestino } from "@/app/components/acceso/EnlaceConDestino";
import { IntroDeAcceso } from "@/app/components/acceso/PersonajeDeAcceso";
import { pagoDelDestino } from "@/lib/auth/destino";
import { EN_PAUSA } from "@/lib/mudanza/pausa";

// Las dos hojas de las páginas de acceso (el marco, la tarjeta, los campos y
// sus piezas de affectUI): la portada no las carga. Ver la cabecera de
// `app/components/acceso/acceso.css`.
import "@/app/components/acceso/acceso.css";
import "@/vendor/affectui/affectui-acceso.css";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  // Título, descripción en su idioma y vista previa al compartir (imagen de
  // untwice.com). Ver app/components/acceso/metadatos.ts. Pantalla de
  // aplicación, no de marketing: fuera del índice, y el candado, aquí a la vista.
  return { ...(await metadatosDeAcceso(locale, "login")), robots: { index: false, follow: false } };
}

export default async function LoginPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ error?: string; next?: string | string[] }>;
}) {
  const { locale } = await params;
  // /auth/callback rebota aquí con `?error=…` cuando el enlace del correo no se
  // puede canjear. Sin esto el parámetro se tragaba en silencio y el usuario
  // volvía al login sin saber por qué. Se muestra un texto FIJO y traducido, no
  // el valor del query: reflejarlo sería inyectar contenido controlado por quien
  // fabrique la URL.
  const { error, next } = await searchParams;
  // Quien vuelve de Stripe sin sesión en este host (pagó desde una pestaña
  // vieja de savings con la 3A encendida) llega aquí con el destino del pago en
  // `?next=`. Se le dice que ha vuelto de Stripe y que entre para ver el estado
  // de su plan sin volver a pagar (o que no se cobró nada), con un texto FIJO:
  // del `next` solo se mira si es la vuelta de Stripe (BILL-1). No se dice que
  // el pago llegó: `checkout=success` no lo prueba (lib/auth/destino.ts).
  const pago = pagoDelDestino(next);
  setRequestLocale(locale);
  const t = await getTranslations("auth");
  const tm = await getTranslations("mantenimiento");
  return (
    <AccesoShell
      personaje="guardian"
      // En app.untwice.com: el aviso de cookies bajo la tarjeta y «Ajustes de cookies» al pie (AccesoShell).
      cookies={await cookiesDelAcceso(locale, { conAviso: true })}
    >
      <AuthForm
        mode="login"
        intro={
          <IntroDeAcceso
            titulo={t("welcomeBack")}
            personaje="guardian"
            sub={
              // Lo que hay dentro, y nada más: app.untwice.com no nombra otros
              // productos de BiVelio ni «la suite» (decisión del CEO, 11-12-2026;
              // messages/sin-otras-plataformas.test.ts).
              <p className="sub">{t("loginSubtitle")}</p>
            }
          />
        }
        avisos={
          <>
            {/* La vuelta de Stripe: entra para ver el estado del plan y no vuelvas a
                pagar, o no se ha cobrado nada. Antes del formulario, como aviso de estado. */}
            {pago ? <MensajeDeAcceso tipo="info">{pago === "success" ? t("checkoutReturnedSignIn") : t("checkoutCancelledSignIn")}</MensajeDeAcceso> : null}
            {/* `enlace_usado`: un enlace de registro que ya se canjeó (a menudo lo abre
                el filtro de seguridad del correo antes que la persona) o caducó. Ahí no
                hay «enlace nuevo» que pedir: si la cuenta está confirmada, se entra.
                `enlace_acceso_usado`: lo mismo con el enlace para entrar que, desde el
                13-12-2026, pide con un botón en el alta quien ya tenía cuenta (antes
                lo mandaba el alta sola). Aquí tampoco hay dónde pedir otro: se
                entra con la contraseña o se recupera con «¿La olvidaste?». Los tres
                textos son fijos; el valor del query solo se compara. */}
            {error === EN_PAUSA ? (
              // El enlace del correo se abrió con las escrituras en pausa y NO se ha
              // gastado (/auth/callback): no es un error, es «ábrelo otra vez luego».
              <MensajeDeAcceso tipo="info">{tm("enlace")}</MensajeDeAcceso>
            ) : error ? (
              <MensajeDeAcceso tipo="error">{error === "enlace_usado" ? t("signupLinkUsed") : error === "enlace_acceso_usado" ? t("loginLinkUsed") : t("callbackFailed")}</MensajeDeAcceso>
            ) : null}
          </>
        }
        pie={
          // El enlace sale estático (`/signup`) y, ya en el navegador, se lleva el
          // `next` si lo hay: quien venía de una invitación o de elegir un plan no
          // lo pierde al cambiar de pantalla.
          <p className="acc-cruce">
            {t("newToBivelio")} <EnlaceConDestino a="/signup">{t("createAnAccount")}</EnlaceConDestino>
          </p>
        }
      />
    </AccesoShell>
  );
}
