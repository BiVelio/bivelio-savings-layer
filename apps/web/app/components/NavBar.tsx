import { useLocale, useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";

import { AnnouncementBar } from "./AnnouncementBar";
import { fechasDeAviso, guionDeLanzamiento } from "@/lib/plataformas-de-lanzamiento";
import { dentroDelPlazo, guionFinDeOferta } from "@/lib/billing/oferta";

import { elegirVariante, guionPrevio } from "./franja-lanzamiento";
import { LocaleSwitcher } from "./LocaleSwitcher";
import { BivelioWordmark } from "./BivelioWordmark";
import { FinDeOferta } from "./FinDeOferta";
import { MobileMenu, NavCta, NavSections } from "./NavLinks";
import { NavShell } from "./NavShell";
import { urlDeUntwice } from "./piel";
import { SegunPiel } from "./PielPublica";
import { SavingsLogo } from "./SavingsLogo";
import { URL_CORPORATIVA } from "./sitio";
import { NOMBRE_DEL_LOGO, UnTwiceLogo } from "./UnTwiceLogo";

/** La marca «sale del sitio» de la familia UnTwice, junto a un enlace externo. */
function FlechaFuera() {
  return (
    <svg className="ut-fuera" viewBox="0 0 12 12" aria-hidden="true" focusable="false">
      <path d="M3.5 8.5 8.5 3.5M4.25 3.5H8.5v4.25" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * Chrome superior de TODAS las superficies públicas (portada, cómo funciona,
 * resultados, precios, privacidad, paper, migración, acceso y 404): la franja
 * de anuncio y una cabecera pegajosa de 56px —la de bivelio.com— con la marca,
 * el MISMO menú completo en cada página (Producto, Cómo funciona, Resultados,
 * Precios, Código), el idioma y un único CTA tinta de acceso contextual. Por
 * debajo de 1024px el menú vive en el panel del hamburguesa, también en todas
 * las páginas. El dashboard tiene su propio shell (topbar + sidebar).
 *
 * SIN LEER COOKIES, A PROPÓSITO (22-09-2026). Esta barra preguntaba a Supabase
 * por el usuario en cada petición, y leer cookies hace dinámica la ruta entera:
 * la portada y las demás páginas públicas se renderizaban en una función en
 * cada visita en vez de servirse estáticas desde el borde. Quién está dentro lo
 * decide ahora el navegador (`useHaySesion`, dentro de NavCta y MobileMenu).
 * `NavShell` solo añade el estado de desplazamiento, que tampoco lee sesión.
 *
 * DOS PIELES DESDE EL 09-12-2026 (nivel 1 de la familia UnTwice). En las
 * páginas PÚBLICAS la marca es «UnTwice.» «by BiVelio.» y, donde iba el botón
 * «BiVelio.», un enlace a untwice.com; en las pantallas de cuenta la cabecera sigue como estaba, con el
 * logo de Savings y el puente corporativo. Los dos bloques llegan
 * renderizados del servidor y `SegunPiel` elige por la ruta en el navegador
 * (piel.ts): tampoco lee cookies ni cabeceras. El menú hace lo mismo dentro
 * de NavLinks.
 *
 * NIVEL 2A (09-12-2026): en las cinco pantallas de acceso la MARCA de la
 * cabecera pasa a ser también «UnTwice.» (`enAcceso="publica"`), y los colores
 * y la letra los pone la hoja (el envoltorio `.ut`). El menú, el puente
 * corporativo y el botón de acceso de esas pantallas siguen siendo los que
 * eran, con los mismos destinos.
 */
export function NavBar() {
  const locale = useLocale();
  const tn = useTranslations("nav");
  // El reloj del servidor (en páginas estáticas, el del build) y las fechas ya
  // formateadas aquí: el cliente hidrata con lo mismo y después se corrige
  // solo con su propio reloj.
  const construido = Date.now();
  const guion = guionDeLanzamiento(construido);
  const guionInsignia = guionPrevio(elegirVariante(construido));
  // LA OFERTA BLACK FRIDAY (lib/billing/oferta.ts): si esta página se generó
  // dentro de plazo, el fin se aplica en CUALQUIER primera carga (el guion,
  // antes del primer pintado) y también en una navegación con <Link> o en una
  // pestaña abierta a caballo de la hora (FinDeOferta, en el cliente).
  const guionOferta = dentroDelPlazo(construido) ? guionFinDeOferta() : null;
  return (
    <>
      {guionOferta && <script dangerouslySetInnerHTML={{ __html: guionOferta }} />}
      <FinDeOferta />
      {/* Antes de la franja y del primer pintado: el reparto al azar de esta
          carga (qué plataforma va en la franja y cuál en la tarjeta) y, si el
          build es de una ventana que ya pasó, la corrección de lo que se ve.
          Todo con hojas de estilo, sin tocar el DOM. */}
      {guion && <script dangerouslySetInnerHTML={{ __html: guion }} />}
      {guionInsignia && <script dangerouslySetInnerHTML={{ __html: guionInsignia }} />}
      <AnnouncementBar construido={construido} fechas={fechasDeAviso(construido, locale)} />
      <NavShell>
        <div className="site-nav-inner">
          <div className="nav-left">
            <SegunPiel
              enAcceso="publica"
              publica={
                <Link href="/" className="nav-brand ut-marca" aria-label={NOMBRE_DEL_LOGO}>
                  <UnTwiceLogo id="nav" />
                </Link>
              }
              cuenta={
                <Link href="/" className="nav-brand" aria-label="Savings by BiVelio">
                  {/* Cada variante se descarga solo donde se ve: las consultas son
                      las de .nav-logo-full/.nav-logo-mark en globals.css. */}
                  <SavingsLogo variant="full" height={30} className="nav-logo-full" ocultoEn="(max-width: 639px)" />
                  <SavingsLogo variant="mark" height={28} className="nav-logo-mark" ocultoEn="(min-width: 640px)" />
                </Link>
              }
            />
            <NavSections />
          </div>
          <div className="nav-actions">
            <LocaleSwitcher />
            <SegunPiel
              publica={
                // El cruce a la web de la marca: la historia vive en
                // untwice.com; aquí, el detalle técnico y la cuenta. Solo en
                // pantallas anchas; por debajo vive en el menú móvil y en el pie.
                <a className="nav-untwice" href={urlDeUntwice(locale)} target="_blank" rel="noopener noreferrer">
                  untwice.com
                  <FlechaFuera />
                  <span className="sr-only">{tn("newTab")}</span>
                </a>
              }
              cuenta={
                // Puente al sitio corporativo: el secundario canónico junto al
                // primario tinta. Solo en pantallas anchas; por debajo vive
                // dentro del menú móvil y en el pie.
                <a className="btn btn-ghost nav-corp" href={URL_CORPORATIVA}>
                  <BivelioWordmark className="nav-corp-logo" />
                </a>
              }
            />
            <NavCta />
            <MobileMenu />
          </div>
        </div>
      </NavShell>
    </>
  );
}
