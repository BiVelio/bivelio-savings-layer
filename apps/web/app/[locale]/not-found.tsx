import { getLocale, getTranslations } from "next-intl/server";

import { CabeceraDeLa404DelPanel } from "@/app/components/CabeceraDeLa404DelPanel";
import Footer from "@/app/components/Footer";
import { LaminaDeUntwice } from "@/app/components/LaminaDeUntwice";
import { VISTA_DEL_CASCARON_DE_LA_404, metadatosDeLa404 } from "@/app/components/metadatos-de-la-404";
import { GUARDIAN_DE_UNTWICE } from "@/app/components/piel";
import { PielDeLa404 } from "@/app/components/PielDeLa404";
import { SegunRuta } from "@/app/components/SegunRuta";
import { TemaDeLa404 } from "@/app/components/TemaDeLa404";
import { Link } from "@/i18n/navigation";
import { EmptyState } from "@/vendor/affectui/empty-state-clean";
import { GridBackground } from "@/vendor/affectui/grid-background";
import { TabOverload } from "@/vendor/affectui/tab-overload";

/**
 * LA 404 PROPIA DE LA WEB, en los 12 idiomas y dentro del layout del idioma
 * (cabecera, pie y traducciones heredadas). Llegan aquí las URL que atrapa
 * `[...rest]/page.tsx` y cualquier `notFound()` lanzado bajo `[locale]`.
 *
 * `not-found.tsx` no recibe `params`, así que el idioma sale del contexto de
 * la petición: el layout ya ha llamado a `setRequestLocale` antes de que esto
 * se pinte y `getTranslations` lo resuelve solo.
 *
 * Las URL del panel (`/es/dashboard/lo-que-sea`) también acaban aquí, y a
 * propósito: un `not-found.tsx` dentro de /dashboard no puede dar 404, porque
 * `dashboard/loading.tsx` abre un límite de Suspense y el shell —con su 200—
 * ya se ha enviado cuando la página lanza `notFound()` (Next solo fija el
 * estado cuando el error escapa del shell). Se comprobó con `next start`: el
 * HTML salía con 200 y «Cargando el panel…». Así que el panel no tiene 404
 * propia; esta distingue el caso por la ruta pedida y ofrece la vuelta al
 * resumen. La NavBar pública no se ve bajo /dashboard (SiteNavGate la oculta),
 * de ahí que el botón al panel vaya aquí y no se confíe a la cabecera.
 *
 * SIN `headers()`, DESDE EL 22-09-2026. La distinción por ruta se hacía
 * leyendo la cabecera del middleware, y leer cabeceras en el límite de «no
 * encontrado» hacía DINÁMICO el segmento entero: la portada y las demás
 * páginas públicas perdían el prerender por esta sola llamada (medido con
 * `dynamic = "error"`). Ahora los dos bloques —el del panel y el público— se
 * renderizan aquí con sus textos y `SegunRuta` elige en el navegador cuál se
 * ve, con `usePathname`.
 *
 * LA FORMA (rediseño 2026-11). Corta y de marca: la cifra del error como
 * filigrana, el titular editorial, una frase y la vuelta. La variante pública
 * añade tres destinos reales del menú, con los mismos nombres que en la
 * cabecera (`nav.*`); la del panel, solo la vuelta al resumen y al inicio.
 *
 * LA PÚBLICA, CON LA CARA DE UNTWICE (nivel 2c, 09-12-2026). La variante
 * pública deja el marco de affectUI y pasa a la familia: la cifra en el
 * degradado de la ruta, el guardián de untwice.com junto a ella (decoración:
 * llega tarde, se funde y, si untwice.com no responde, no se echa en falta),
 * el titular, una frase del guardián y las salidas en píldoras. La del panel
 * conserva su contenido (el Empty State de affectUI y la vuelta al resumen).
 *
 * TODA LA 404 CON LA CARA DE UNTWICE (12-12-2026). Bajo /dashboard la 404
 * salía sin la piel de la familia y con el pie de antes: el logo «S» de
 * Savings, «Powered by BiVelio Inc» y el «BiVelio» gigante. El CEO lo vio:
 * «corrígelo todo y readáptala a lo nuevo». Desde hoy hay UN pie, el de
 * untwice.com (Footer.tsx), en las dos variantes, y la del panel se pone el
 * envoltorio `.ut` que el layout no le pone (PielDeLa404.tsx): colores,
 * letra y modo noche, como la pública. Y arriba, su cabecera: el logo de
 * UnTwice, que vuelve al resumen, y el idioma (CabeceraDeLa404DelPanel.tsx);
 * hasta entonces la página abría sin marca, con solo el pie.
 *
 * DE NOCHE Y EN SU IDIOMA (auditoría final, 12-12-2026). En una carga directa
 * Next sirve esta 404 con su «cascarón de error» (`<html id="__next_error__">`,
 * el <body> vacío y el 404) y la pinta en el navegador: el `notFound()` de
 * `[...rest]` sale del primer render del servidor, que no tiene límites de
 * error (el de «no encontrado» es un componente de cliente). Por eso:
 *  - el título, la descripción y la vista previa salen de
 *    metadatos-de-la-404.ts aquí (el <head> del cascarón) y en `[...rest]`
 *    (el que manda al pintarse en el navegador); antes la pestaña pasaba a
 *    «UnTwice by BiVelio» y la descripción era la del layout raíz, en inglés;
 *  - el modo noche lo pone la propia 404 (TemaDeLa404, la regla del guion del
 *    <head>, que aquí no corre), con la paleta de untwice.com (untwice.css,
 *    «The 404 at night»); desde el 12-12-2026, también la del panel.
 *  - El `lang` de <html> lo pone el layout al pintarse; el cascarón del
 *    servidor no lo lleva (es de Next).
 */
export async function generateMetadata() {
  // Título, descripción y vista previa en el idioma de la URL, los mismos que
  // da `[...rest]/page.tsx` (metadatos-de-la-404.ts). Estos son los que lleva el
  // <head> del cascarón de error con el que Next sirve la 404.
  return metadatosDeLa404(await getLocale());
}

// El primer fotograma del cascarón, del color del sistema (metadatos-de-la-404.ts).
export const viewport = VISTA_DEL_CASCARON_DE_LA_404;

export default async function NotFound() {
  const t = await getTranslations("notFound");
  const tp = await getTranslations("dashboard");
  const tn = await getTranslations("nav");

  return (
    <PielDeLa404>
      <div className="lp nf-page">
        {/* El modo noche de untwice.com, también en una carga directa, donde el
            guion del <head> no corre (TemaDeLa404.tsx). En las dos variantes. */}
        <TemaDeLa404 />
        {/* Arriba, la marca. La 404 pública lleva la cabecera del layout; la
            del panel no lleva ninguna (SiteNavGate la oculta en /dashboard y
            el layout del panel no la envuelve), así que se pone la suya: el
            logo de UnTwice, que vuelve al resumen, y el idioma
            (CabeceraDeLa404DelPanel.tsx, 12-12-2026). */}
        <SegunRuta panel={<CabeceraDeLa404DelPanel />} publico={null} />
        <main className="wrap nf">
          {/* La del panel conserva el Empty State de affectUI a escala de
              página, con «Tab Overload» sobre la rejilla que deriva despacio.
              La pública es la de la familia UnTwice (`.ut-nf`, untwice.css). */}
          <SegunRuta
            panel={
              <GridBackground className="nf-fondo">
                <EmptyState
                  className="nf-vacio"
                  size="page"
                  art={<TabOverload label={t("artAlt")} />}
                  eyebrow={t("eyebrow")}
                  titleAs="h1"
                  title={tp("estado.noExisteTitulo")}
                  text={tp("estado.noExisteCuerpo")}
                  action={
                    <>
                      <Link href="/dashboard" className="btn btn-primary btn-lg">
                        {tp("estado.volverAlResumen")}
                      </Link>
                      <Link href="/" className="btn btn-ghost btn-lg">
                        {t("home")}
                      </Link>
                    </>
                  }
                />
              </GridBackground>
            }
            publico={
              <div className="ut-nf">
                <div className="ut-nf-escena" aria-hidden="true">
                  <span className="ut-nf-cifra">404</span>
                  <LaminaDeUntwice className="ut-nf-guardian" src={GUARDIAN_DE_UNTWICE} ancho={172} alto={240} />
                </div>
                <p className="kicker">{t("eyebrow")}</p>
                <h1 className="editorial-title editorial-title--lg nf-titulo">{t("title")}</h1>
                <p className="lede-text nf-lede">{t("body")}</p>
                <p className="ut-nf-puerta">{t("gate")}</p>
                <div className="nf-acciones">
                  <Link href="/" className="btn btn-primary btn-lg">
                    {t("home")}
                  </Link>
                </div>
                <nav className="nf-destinos ut-nf-destinos" aria-label={t("explore")}>
                  <span className="nf-destinos-t">{t("explore")}</span>
                  <Link href="/how-it-works">{tn("howItWorks")}</Link>
                  <Link href="/benchmarks">{tn("benchmarks")}</Link>
                  <Link href="/pricing">{tn("pricing")}</Link>
                </nav>
              </div>
            }
          />
        </main>
        {/* Un solo pie, el de la familia UnTwice (el de untwice.com), en las
            dos variantes. */}
        <Footer />
      </div>
    </PielDeLa404>
  );
}
