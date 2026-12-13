/**
 * EL ALTA DE QUIEN YA TENÍA CUENTA: qué se hace y qué se le dice.
 *
 * El alta con un correo que ya tiene cuenta no crea nada: Supabase devuelve un
 * usuario con `identities` vacío y no manda la confirmación. Desde el
 * 2026-11-16 (decisión del dueño) la pantalla lo dice («Ya tienes una cuenta»)
 * y manda un enlace para entrar. Ese segundo envío puede chocar con el límite
 * de envío de correo de Supabase (`over_email_send_rate_limit`). Hasta el
 * 13-12-2026 ese choque salía como «Demasiados intentos seguidos», sin decir
 * que la cuenta ya existía.
 *
 * OJO: ese código NO prueba que acabe de salir un correo a esa dirección.
 * Supabase lo devuelve en dos casos distintos (internal/api/mail.go):
 *  · la espera por dirección, que comparte reloj con la recuperación: ahí sí
 *    salió un correo hace menos de un minuto;
 *  · el tope de correos por hora de todo el proyecto: ahí no ha salido nada.
 * No se distinguen por el `message` (no es un contrato estable), así que la
 * frase es verdad en los dos: «ahora no podemos enviarte otro enlace; si
 * acabas de recibir uno, úsalo; si no, entra con tu contraseña».
 *
 * Son funciones puras, sin React ni Supabase, para poder probarlas: la llamada
 * a Supabase sigue en AuthForm.
 */

/** Las dos frases de la tarjeta «Ya tienes una cuenta» (claves de `auth.*`). */
export type ClaveDeCuentaExistente = "existingAccountLoginLink" | "existingAccountLinkRecent";

/**
 * ¿La respuesta de `signUp` es la de un correo que ya tenía cuenta? Con la
 * confirmación por correo activada, Supabase devuelve un usuario con
 * `identities` VACÍO (no ausente) y no crea ni envía nada.
 */
export function esAltaDeCuentaExistente(data: { user?: { identities?: readonly unknown[] | null } | null } | null | undefined): boolean {
  const identities = data?.user?.identities;
  return Array.isArray(identities) && identities.length === 0;
}

/**
 * Qué frase toca según cómo acabó `signInWithOtp`:
 *  · sin error, el enlace salió ahora: `existingAccountLoginLink`;
 *  · con el límite de envío de correo no ha salido OTRO enlace (quizá uno hace
 *    un momento, quizá ninguno) y la cuenta existe igualmente:
 *    `existingAccountLinkRecent`;
 *  · cualquier otro error se LANZA, como antes, y el formulario lo enseña.
 */
export function avisoDeCuentaExistente(errorDelEnlace: unknown): ClaveDeCuentaExistente {
  if (!errorDelEnlace) return "existingAccountLoginLink";
  const code = typeof errorDelEnlace === "object" ? (errorDelEnlace as { code?: unknown }).code : undefined;
  if (code === "over_email_send_rate_limit") return "existingAccountLinkRecent";
  throw errorDelEnlace;
}

export type SubvistaDeEnvio = "existente" | "nueva" | "recuperacion";

/**
 * QUÉ SE ENVIÓ. Los avisos de éxito —alta pendiente de confirmar, cuenta que ya
 * existía (#569, con sus dos frases) y enlace de recuperación— son una subvista
 * propia y no una franja sobre un formulario que ya no sirve. Se deduce del
 * texto que el envío dejó en el aviso (todos salen de `t`).
 */
export function subvistaDeEnvio(
  msg: { type: "error" | "info" | "idle"; text: string },
  t: (clave: ClaveDeCuentaExistente | "checkEmail" | "resetEmailSent") => string,
): SubvistaDeEnvio | null {
  if (msg.type !== "info") return null;
  if (msg.text === t("existingAccountLoginLink") || msg.text === t("existingAccountLinkRecent")) return "existente";
  if (msg.text === t("checkEmail")) return "nueva";
  if (msg.text === t("resetEmailSent")) return "recuperacion";
  return null;
}
