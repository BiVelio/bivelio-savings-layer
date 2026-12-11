import "./globals.css";
// La 404 es una página pública: lleva la piel de la familia UnTwice (`.ut`).
import "./untwice.css";

import { HOST_SITIO_PUBLICO } from "@/lib/hosts/reglas";

import { LaminaDeUntwice } from "./components/LaminaDeUntwice";
import { GUARDIAN_DE_UNTWICE } from "./components/piel";

/**
 * 404 RAÍZ, fuera de cualquier idioma. Casi nadie la ve: el middleware manda
 * toda URL sin idioma a `/<idioma>/…`, y allí la atrapa `[locale]/[...rest]`.
 * Queda para lo que el middleware no toca —rutas con extensión (`/foo.png`) y
 * prefijos reservados (`/api/…`, `/auth/…`) que no existen— y, sobre todo,
 * para SUSTITUIR la página por defecto de Next: sin este fichero, Next mete su
 * componente («404: This page could not be found», `<h1 class="next-error-h1">`)
 * como fallback del segmento raíz en el payload de TODAS las páginas.
 *
 * Sin idioma negociado no hay traducciones: español (el idioma por defecto
 * del sitio) con una línea en inglés. Pinta su propio <html>/<body> porque el
 * layout raíz es un paso a través: el <html> vive en el layout del idioma,
 * que aquí no se monta. `<a>` a secas y no el Link de next-intl: no hay
 * idioma que conservar. «Volver al inicio» va a la portada de untwice.com sin
 * idioma, que lo negocia allí (GET, 11-12-2026: con `Accept-Language: ca`,
 * 307 a /ca/; sin él, a /en/). Antes era `/`, que en app.untwice.com acababa
 * en el acceso y en savings.bivelio.com, en un 308 a esa misma portada.
 *
 * Con la cara de UnTwice (nivel 2c): la cifra en el degradado de la ruta y el
 * guardián de untwice.com, como la 404 de cada idioma (`.ut-nf`, untwice.css).
 */
export const metadata = { title: "Página no encontrada · UnTwice" };

export default function RootNotFound() {
  return (
    <html lang="es">
      <body>
        <div className="ut">
        <div className="lp nf-page">
          <main className="wrap nf">
            <div className="ut-nf">
              <div className="ut-nf-escena" aria-hidden="true">
                <span className="ut-nf-cifra">404</span>
                <LaminaDeUntwice className="ut-nf-guardian" src={GUARDIAN_DE_UNTWICE} ancho={172} alto={240} />
              </div>
              <p className="kicker">Error 404</p>
              <h1 className="editorial-title editorial-title--lg nf-titulo">Página no encontrada</h1>
              <p className="lede-text nf-lede">
                Esta página no existe o se ha movido. <span lang="en">This page doesn&apos;t exist or has moved.</span>
              </p>
              <div className="nf-acciones">
                <a className="btn btn-primary btn-lg" href={`https://${HOST_SITIO_PUBLICO}/`}>
                  ← Volver al inicio · <span lang="en">Back to home</span>
                </a>
              </div>
            </div>
          </main>
        </div>
        </div>
      </body>
    </html>
  );
}
