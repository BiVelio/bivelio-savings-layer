/**
 * Destinos fijos del chrome público que no dependen del idioma.
 *
 * El repositorio del motor open source: lo enlazan «Código» en la cabecera y
 * la columna Savings del pie, y el centro de evidencia (/benchmarks) junto a
 * sus descargas. `Footer` solo lo omite si recibe `sinGitHub`, que hoy no pasa
 * ninguna página.
 */
export const URL_DEL_CODIGO = "https://github.com/BiVelio/bivelio-savings-layer";

/**
 * LAS REDES DE UNTWICE (13-12-2026, encargo del CEO: «ya tenemos cuenta»).
 * Las URL van tal cual las dio, sin barra final y sin `www` en x.com. Las usan
 * el pie (los iconos de X y LinkedIn; el de GitHub es `URL_DEL_CODIGO`), los
 * datos estructurados del software (`sameAs`) y la tarjeta de X de las páginas
 * que se comparten (`twitter:site`). Las cuentas de BiVelio como empresa no
 * van aquí: siguen en el nodo de la organización (lib/seo/datos-estructurados.ts).
 */
export const URL_DE_X = "https://x.com/UnTwiceDev";
export const URL_DE_LINKEDIN = "https://www.linkedin.com/company/untwice";
/** La cuenta de X de UnTwice como la quiere `twitter:site`: con la arroba. */
export const CUENTA_DE_X = "@UnTwiceDev";

/** La web de la compañía (sin idioma: bivelio.com negocia el suyo). */
export const URL_CORPORATIVA = "https://bivelio.com";
