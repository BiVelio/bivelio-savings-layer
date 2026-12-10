import { getTranslations } from "next-intl/server";

import Footer from "@/app/components/Footer";
import { LaminaDeUntwice } from "@/app/components/LaminaDeUntwice";
import { GUARDIAN_DE_UNTWICE } from "@/app/components/piel";
import { SegunRuta } from "@/app/components/SegunRuta";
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
 * queda EXACTAMENTE como estaba: bajo /dashboard no hay piel pública.
 */
export async function generateMetadata() {
  const t = await getTranslations("notFound");
  return { title: t("metaTitle") };
}

export default async function NotFound() {
  const t = await getTranslations("notFound");
  const tp = await getTranslations("dashboard");
  const tn = await getTranslations("nav");

  return (
    <div className="lp nf-page">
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
      {/* El pie también va por ruta: bajo /dashboard la 404 no lleva la piel
          pública (piel.ts) y conserva el pie de Savings tal como estaba; en
          el resto, el pie de la familia UnTwice. */}
      <SegunRuta panel={<Footer marca="savings" />} publico={<Footer />} />
    </div>
  );
}
