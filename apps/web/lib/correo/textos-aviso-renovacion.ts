/**
 * EL TEXTO DEL AVISO DE LA RENOVACIÓN DEL AÑO GRATIS (UnTwice for Startups):
 * «Your free year of UnTwice Cloud Team ends on <fecha>». Es el aviso que la
 * app YA promete (la página de Cuenta, la tarjeta del plan y el correo de la
 * consola: «te lo recordaremos 30 y 7 días antes»). Lo manda el cron diario de
 * lib/startups/avisos.ts, solo con BVSALA_STARTUPS_AVISOS=1.
 *
 * Fichero APARTE de textos-startups.ts a propósito: aquel es «el ÚNICO correo
 * de la consola» (un test lo vigila) y este no es de la consola, es de la
 * renovación. Hace falta el OK del CEO para encenderlo: comparte carcasa y
 * remitente con los demás correos de UnTwice.
 *
 * SOLO EN INGLÉS (decisión del CEO del 12-12-2026: «la carta hazla en inglés
 * TODO»): sale en inglés a todo el mundo, sea cual sea su idioma; la fecha y
 * el importe, también en inglés. El idioma de quien lo recibe solo va en el
 * ENLACE del botón (`/<l>/dashboard/account`), para que la app se abra en el
 * suyo. Por eso aquí hay UNA plantilla y no una por idioma.
 *
 * LO QUE DICE, Y NADA MÁS (decisión del CEO del 12-12-2026, #688): el año
 * gratis acaba el <fecha>; ese día el plan Team anual se renueva solo al
 * precio de su suscripción (`{importe}`, por `{asientos}` asientos) y se cobra
 * en su tarjeta, salvo que cancele antes; se cancela gratis desde
 * “Manage plan” (la MISMA etiqueta que el botón de la app en inglés: un test la
 * compara con messages/en.json) hasta el día antes del cobro, y Team sigue
 * hasta esa fecha; una vez cobrado, el segundo año no se reembolsa (decisión A
 * del CEO del 13-12-2026); para seguir no hay que hacer nada. Por qué le
 * llega: avisamos `{primero}` y `{ultimo}` días antes (STARTUPS.diasDeAviso).
 *
 * REGLAS:
 *  - ninguna cifra escrita a mano: la fecha, el importe, los asientos y los
 *    días de aviso llegan por parámetro (`{fecha}`, `{importe}`, `{asientos}`,
 *    `{primero}`, `{ultimo}`), ya formateados en inglés;
 *  - sin plurales de ICU: ningún texto pone una palabra que cambie con la
 *    cifra salvo «days» tras `{primero}`/`{ultimo}` (30 y 7) y los asientos
 *    (10 o más en el programa, como la página de Cuenta);
 *  - nada de «vuelve a Measure» (lo de antes de #688) ni del cargo de prueba de
 *    0,50 € (pendiente del CEO, no se promete);
 *  - ningún nombre de programa ni de socio: el repositorio es público;
 *  - la trampa de siempre: /Shield|Privacy|suite/i está prohibido en todo el
 *    correo.
 */

export interface PlantillaAvisoDeRenovacion {
  /** `{fecha}`. Todo lo que lleva es nuestro (ningún dato que escriba un tercero). */
  asunto: string;
  /** `{fecha}`. */
  preencabezado: string;
  /** `{fecha}`. */
  titulo: string;
  /** `{fecha}` (dos veces, la primera en <b>), `{importe}` (en <b>) y `{asientos}`. */
  cuerpo: string;
  /** Cómo se cancela: gratis desde “Manage plan” (la etiqueta de la app en inglés) hasta el día antes del cobro (antes de `{fecha}`); y que el segundo año, una vez cobrado, no se reembolsa. */
  cancelar: string;
  /** Para seguir con Team no hay que hacer nada. */
  seguir: string;
  /** Por qué le llega: `{primero}` y `{ultimo}` días antes (STARTUPS.diasDeAviso). */
  porQue: string;
  boton: string;
  soporte: string;
}

export const AVISO_RENOVACION: PlantillaAvisoDeRenovacion = {
  asunto: "Your free year of UnTwice Cloud Team ends on {fecha}",
  preencabezado: "Cancel before {fecha} and you pay nothing. To keep Team, you don't need to do anything.",
  titulo: "Your free year ends on {fecha}",
  cuerpo:
    "Your free year of UnTwice Cloud Team ends on <b>{fecha}</b>. On {fecha} the Team yearly plan renews automatically at <b>{importe}</b> a year for {asientos} seats, charged to your card, unless you cancel before.",
  cancelar:
    "You can cancel free of charge from “Manage plan” on your Account page up to the day before the charge, that is, before {fecha}; Team stays until that date. Once the second year has been charged, it isn't refunded.",
  seguir: "Want to keep Team? You don't need to do anything.",
  porQue: "We remind you {primero} and {ultimo} days before the renewal, as we told you when you activated it.",
  boton: "Go to my Account",
  soporte: "Questions? Write to support@bivelio.com.",
};
