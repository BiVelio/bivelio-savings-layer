import { useLocale, useTranslations } from "next-intl";

import { urlDeUntwice } from "@/app/components/piel";
import { UnTwiceLogo } from "@/app/components/UnTwiceLogo";

import { BotonDeTema } from "./BotonDeTema";
import { IdiomasDeAcceso } from "./IdiomasDeAcceso";

/**
 * LA CABECERA DE LAS PANTALLAS DE ACCESO («castillo», 10-12-2026): la marca
 * —«UnTwice.» y «by BiVelio.», que lleva a la portada de untwice.com en el
 * idioma de la página (inglés, español, catalán o francés; si no, inglés)—,
 * los idiomas de untwice.com y, desde el 11-12-2026, el botón del modo
 * noche, a la derecha de los idiomas como en la portada (BotonDeTema). Nada
 * más: aquí se viene a entrar, así que ni el menú público, ni el botón
 * «Iniciar sesión», ni la franja de anuncio, que con sus 36 px hacía bajar
 * 36 px cada pantalla en un portátil (la página mide justo la ventana).
 * «by BiVelio.» ya dice de quién es. La cabecera pública (NavBar) no se
 * pinta en estas rutas (SiteNavGate, con `esPantallaDeAcceso`).
 *
 * Sin directiva: la pintan igual una página de servidor (login, alta, nueva
 * contraseña, confirmación) y un componente de cliente (la invitación, cuyo
 * tramo de mensajes lleva `auth.cabecera`).
 */
export function CabeceraDeAcceso() {
  const locale = useLocale();
  const t = useTranslations("auth.cabecera");
  return (
    <header className="acc-cab">
      <a className="acc-marca" href={urlDeUntwice(locale)} aria-label={t("portada")}>
        <UnTwiceLogo id="acceso" />
      </a>
      <div className="acc-ajustes">
        <IdiomasDeAcceso etiqueta={t("idioma")} />
        <BotonDeTema etiqueta={t("tema")} />
      </div>
    </header>
  );
}
