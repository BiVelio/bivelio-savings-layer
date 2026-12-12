import { useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";

import { LocaleSwitcher } from "./LocaleSwitcher";
import { NavShell } from "./NavShell";
import { SkipLink, SkipTarget } from "./SkipLink";
import { UnTwiceLogo } from "./UnTwiceLogo";

/**
 * LA CABECERA DE LA 404 DEL PANEL (12-12-2026).
 *
 * Una URL que no existe bajo /dashboard pinta la 404 (not-found.tsx) FUERA
 * del layout del panel: sin su barra (AppTopbar), y sin la cabecera pública,
 * que SiteNavGate oculta en todo /dashboard porque no puede saber, por la
 * ruta, si lo que se pinta es el panel o su 404. Así que la página se abría
 * sin marca arriba: ni logo, ni idioma; solo el pie. Las demás pantallas
 * abren con el logo de UnTwice.
 *
 * Esta es la cabecera mínima de esa 404, la del panel: el logo «UnTwice.»
 * «by BiVelio.», que lleva al resumen como el de la barra del panel (con su
 * mismo nombre, `app.topbar.brandAria`), y el selector de idioma. Nada más:
 * quien está aquí venía del panel, y la 404 ya ofrece la vuelta al resumen
 * y al inicio. Va con la caja y las clases de la cabecera pública (NavShell,
 * `site-nav-inner`, `nav-brand ut-marca`), que viven en globals.css y
 * untwice.css: la 404 no carga hojas propias (la causa, en affectui.css).
 *
 * Con su «Saltar al contenido» delante y su destino detrás, como la pública:
 * en la 404 del panel no se pinta ningún otro (ni el del layout público ni
 * el del panel), así que el `id` del destino sigue siendo único.
 *
 * La elige `SegunRuta` en el navegador (not-found.tsx): en la 404 pública no
 * se pinta, porque allí ya está la cabecera del layout.
 */
export function CabeceraDeLa404DelPanel() {
  const a = useTranslations("app.topbar");
  return (
    <>
      <SkipLink />
      <NavShell>
        <div className="site-nav-inner">
          <div className="nav-left">
            <Link href="/dashboard" className="nav-brand ut-marca" aria-label={a("brandAria")}>
              <UnTwiceLogo id="nf-panel" />
            </Link>
          </div>
          <div className="nav-actions">
            <LocaleSwitcher />
          </div>
        </div>
      </NavShell>
      <SkipTarget />
    </>
  );
}
