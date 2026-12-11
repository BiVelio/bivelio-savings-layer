import { getTranslations, setRequestLocale } from "next-intl/server";

import ResetPasswordForm from "@/app/components/ResetPasswordForm";
import { AccesoShell } from "@/app/components/acceso/AccesoShell";
import { metadatosDeAcceso } from "@/app/components/acceso/metadatos";
import { cookiesDelAcceso } from "@/app/components/acceso/cookies-del-acceso";
import { EnlaceConDestino } from "@/app/components/acceso/EnlaceConDestino";
import { IntroDeAcceso } from "@/app/components/acceso/PersonajeDeAcceso";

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
  return { ...(await metadatosDeAcceso(locale, "reset-password")), robots: { index: false, follow: false } };
}

export default async function ResetPasswordPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("auth");
  return (
    // En app.untwice.com, «Ajustes de cookies» al pie (AccesoShell).
    <AccesoShell personaje="gato" cookies={await cookiesDelAcceso(locale)}>
      <ResetPasswordForm
        intro={<IntroDeAcceso titulo={t("newPasswordHeading")} personaje="gato" />}
        pie={
          <p className="acc-cruce">
            <EnlaceConDestino a="/login" className="acc-volver">
              {t("backToLogin")}
            </EnlaceConDestino>
          </p>
        }
      />
    </AccesoShell>
  );
}
