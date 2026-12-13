/**
 * EL TEXTO DEL CORREO DE UNTWICE FOR STARTUPS (la consola del emisor):
 * «Your free year of UnTwice Cloud Team», con el enlace personal de activación
 * (`/<l>/dashboard/account?vale=…`). Lo manda la consola sola al invitar, al
 * aprobar una solicitud y al reenviar. Es el ÚNICO correo nuevo que cubre el
 * OK del CEO del 12-12-2026 («un correo automático nuevo con el enlace
 * personal», que explique «paso a paso como poder verificarse»): no hay correo
 * de rechazo ni de confirmación.
 *
 * SOLO EN INGLÉS (decisión del CEO del 12-12-2026: «la carta hazla en inglés
 * TODO»): sale en inglés a todo el mundo, sea cual sea el idioma de quien lo
 * recibe o el de la consola. El idioma de la invitación solo va en el ENLACE
 * (`/<l>/…`), para que la app se abra en el suyo. Por eso aquí hay UNA
 * plantilla y no una por idioma.
 *
 * REGLAS (las de la carcasa, y las del programa):
 *  - el ASUNTO es fijo: nada que escriba un tercero (el nombre de la empresa lo
 *    escribe quien solicita) llega al asunto;
 *  - ninguna cifra inventada: 12 meses y los asientos de Team son el programa
 *    (D2); el plazo del enlace, `{dias}`, es el del vale (14); el precio no se
 *    dice aquí (lo dice la página de Cuenta, con el de verdad);
 *  - LO MISMO QUE LA ACTIVACIÓN (#688, el cambio de D5 del 12-12-2026): hoy
 *    0 €, se pide una tarjeta de débito o de crédito para verificar la empresa
 *    y, a los 12 meses, el plan Team anual se renueva solo al precio publicado
 *    salvo que se cancele antes, con los avisos de 30 y 7 días antes
 *    (`STARTUPS.diasDeAviso`, por parámetro, como en la página de Cuenta).
 *    Nada de «sin tarjeta» ni de «vuelve a Measure»: lo vigila startups.test.ts;
 *  - CÓMO SE CANCELA (decisión A del CEO del 13-12-2026): gratis desde
 *    “Manage plan” hasta el día antes del cobro; una vez cobrado, el segundo
 *    año no se reembolsa. Lo mismo que la Cuenta, con las mismas palabras que
 *    la app en inglés;
 *  - los pasos, numerados: abrir el enlace, entrar con ESTA dirección (y
 *    confirmarla si se pide), activar (si la organización ya existe, solo su
 *    propietario), Stripe (dirección de facturación y tarjeta, 0 €) y listo;
 *  - quien ya paga un plan escribe a soporte (D7); una vez por empresa (D2);
 *  - soporte, support@bivelio.com (D10);
 *  - ningún nombre de programa ni de socio: el repositorio es público;
 *  - la trampa de siempre: /Shield|Privacy|suite/i está prohibido en todo el
 *    correo.
 */

export interface PlantillaAnoGratis {
  /** FIJO, sin sustituciones. */
  asunto: string;
  preencabezado: string;
  titulo: string;
  /** `{empresa}` (una vez, en <b>) y `{asientos}`. */
  cuerpo: string;
  /** El título de los pasos. */
  pasosTitulo: string;
  /** Los cinco pasos, en orden (se numeran al componer). */
  pasos: readonly [string, string, string, string, string];
  boton: string;
  /** `{dias}`. */
  caduca: string;
  /**
   * Una vez por empresa y cómo sigue a los 12 meses (renovación, los avisos,
   * cómo cancelar gratis hasta el día antes del cobro y que, una vez cobrado,
   * el segundo año no se reembolsa). `{primero}` y `{ultimo}`: los días de
   * aviso antes de la renovación (STARTUPS.diasDeAviso, 30 y 7), los mismos
   * que dice la Cuenta.
   */
  fin: string;
  /** D7: quien ya tiene un plan de pago no usa el enlace, escribe a soporte. */
  yaPagan: string;
  soporte: string;
  ignorar: string;
}

export const ANO_GRATIS: PlantillaAnoGratis = {
  asunto: "Your free year of UnTwice Cloud Team",
  preencabezado: "Your personal link to activate 12 months of Cloud Team, free.",
  titulo: "Your free year of UnTwice Cloud Team",
  cuerpo: "<b>{empresa}</b> is in UnTwice for Startups: 12 months of Cloud Team with {asientos} seats, free. You pay €0 today.",
  pasosTitulo: "How to activate it, step by step:",
  pasos: [
    "Press the button below.",
    "Sign in to UnTwice, or create your account, with this same email address. If we ask you to confirm it, open the confirmation email and then open this link again.",
    "On your Account page, press the button to activate your free Team year. If your company already has an UnTwice organization, only its owner can do this.",
    "On the Stripe page, enter your billing address and a debit or credit card to verify your company. You pay €0 today.",
    "That's it: Team is active for 12 months.",
  ],
  boton: "Activate my free year",
  caduca: "The link is personal to this email address, works once and expires in {dias} days.",
  fin: "One free year per company. After 12 months, the Team yearly plan renews automatically at its published price and is charged to that card, unless you cancel before. We'll remind you {primero} and {ultimo} days before. You can cancel free of charge from “Manage plan” on your Account page up to the day before the charge. Once the second year has been charged, it isn't refunded.",
  yaPagan: "Does your organization already have a paid plan? Then this link can't start the free year: write to support@bivelio.com and we'll agree its start with you.",
  soporte: "Questions? Write to support@bivelio.com.",
  ignorar: "If you weren't expecting this email, ignore it: nothing will happen.",
};
