/**
 * LOS `code` DE LAS RUTAS DE COBRO QUE EL PANEL TRADUCE (checkout y portal).
 *
 * Las rutas acompañan cada `code` de un texto en inglés: es el respaldo para
 * quien las llame a mano. El panel no lo enseña: lo traduce a la clave de su
 * catálogo (`dashboard.*`), porque es la pantalla exacta que ve quien intenta
 * pagar o gestionar su plan, en doce idiomas.
 *
 * `reintentar` (15-12-2026): un fallo pasajero del portal (la base o Stripe no
 * contestan, api/stripe/portal). Antes los botones enseñaban `error` tal cual,
 * así que salía «Could not open the billing portal. Try again in a moment.» en
 * inglés en los doce idiomas. Ahora, el «Algo salió mal — inténtalo de nuevo.»
 * de siempre, en el idioma de la página: el mismo estado honesto (falló,
 * reintenta), distinto de «no hay suscripción».
 */
export const ERRORES_DE_FACTURACION: Readonly<Record<string, string>> = {
  codigo_invalido: "accountPlanStrip.errCodigoInvalido",
  ya_suscrito: "accountPlanStrip.errYaSuscrito",
  pago_en_curso: "accountPlanStrip.errPagoEnCurso",
  suscripcion_en_stripe: "accountPlanStrip.errSuscripcionEnStripe",
  plan_cerrado: "accountPlanStrip.errPlanCerrado",
  // El portal, durante el año gratis de UnTwice for Startups, sin su
  // configuración propia: los cambios pasan por soporte (api/stripe/portal).
  portal_startups_soporte: "accountPlanStrip.errPortalStartups",
  reintentar: "accountPlanStrip.checkoutError",
};

/** La clave del catálogo (`dashboard.*`) para un `code` de las rutas de cobro, o `undefined` si no se conoce. */
export function claveDelErrorDeFacturacion(code: string | undefined): string | undefined {
  return code && Object.hasOwn(ERRORES_DE_FACTURACION, code) ? ERRORES_DE_FACTURACION[code] : undefined;
}
