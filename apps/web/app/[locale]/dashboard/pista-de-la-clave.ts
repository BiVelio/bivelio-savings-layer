import type { EstadoMedir } from "./medir";

/**
 * QUÉ SE DICE DEBAJO DE LA CLAVE que entrega «Get your license key →» (paso 1 de
 * /dashboard/install). Función pura, sin next-intl, para poder probarla: el botón
 * solo pinta su estado inicial en `renderToString`.
 *
 * /api/license/current entrega la licencia más nueva sin revocar de la
 * organización, también la gratuita Measure. A esa NO se le dice que se pegue en
 * `createSavingsLayer({ licenseKey })`: con `licenseServerUrl`, una capa con
 * licencia que pasa 72 h sin respuesta de savings.bivelio.com falla cerrada, y
 * Measure no gana nada con ella (WRAP_MEDIR en InstallLicensePanel.tsx). Se le da
 * la pista de Measure (`measurePlan.keyHint`).
 *
 * Salvo que la organización ya pague (`medir === "de-pago"`): una suscripción
 * cuya licencia de pago aún no se ha emitido recibe, mientras tanto, su Measure
 * antigua, y decirle «This organization is on Measure now» sería falso. Entonces
 * la pista de pago, la que corresponde a la receta de pago que le enseña el panel.
 */
export type PistaDeLaClave = "measure" | "pago";

export function pistaDeLaClave(planDeLaClave: string | null | undefined, medir: EstadoMedir | undefined): PistaDeLaClave {
  return planDeLaClave === "measure" && medir !== "de-pago" ? "measure" : "pago";
}

/**
 * ¿HAY QUE VOLVER A PEDIR LA PÁGINA tras recibir la clave? Sí cuando NO es una
 * Measure. Mientras la suscripción está en `incomplete` o el webhook no ha llegado,
 * el panel se pinta como si la organización no pagara (receta sin `licenseKey`,
 * `step1Free`, `finalNoteFree`). Si el pagador recoge luego su clave de pago sin
 * recargar, veía la pista «createSavingsLayer({ licenseKey })» junto a un código
 * sin esa línea. Con la Measure no hace falta: la página ya se pinta sin licencia
 * de pago, y MeasureClaimButton recarga por su cuenta al reclamarla.
 */
export function recargarTrasLaClave(planDeLaClave: string | null | undefined): boolean {
  return planDeLaClave !== "measure";
}
