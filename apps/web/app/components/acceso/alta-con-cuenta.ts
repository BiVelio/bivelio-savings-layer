/**
 * EL ALTA DE QUIEN YA TENÍA CUENTA: qué se hace y qué se le dice.
 *
 * El alta con un correo que ya tiene cuenta no crea nada: Supabase devuelve un
 * usuario con `identities` vacío y no manda la confirmación. La pantalla lo
 * dice («Ya tienes una cuenta») desde el 2026-11-16 (decisión del dueño, #569).
 * Aquel día, además, se mandaba sola un enlace para entrar.
 *
 * OPCIÓN D (CEO, 13-12-2026): «LA OPCION D creo que es la mejor verdad? La
 * otra es como que altera una posible vulnerabilidad». Se sigue diciendo la
 * verdad, pero el alta YA NO ENVÍA NADA por su cuenta: cualquiera que escriba
 * una dirección ajena en el alta hacía llegar un correo a ese buzón. Ahora la
 * tarjeta ofrece «Iniciar sesión» (con el destino) y un botón, «Envíame un
 * enlace para entrar»; el enlace solo sale si la persona lo pulsa.
 *
 * Ese envío puede chocar con el límite de correo de Supabase
 * (`over_email_send_rate_limit`). OJO: ese código NO prueba que acabe de salir
 * un correo a esa dirección. Supabase lo devuelve en dos casos distintos
 * (internal/api/mail.go):
 *  · la espera por dirección, que comparte reloj con la recuperación: ahí sí
 *    salió un correo hace menos de un minuto;
 *  · el tope de correos por hora de todo el proyecto: ahí no ha salido nada.
 * No se distinguen por el `message` (no es un contrato estable), así que la
 * frase es verdad en los dos: «ahora no podemos enviarte otro enlace; si
 * acabas de recibir uno, úsalo; si no, entra con tu contraseña».
 *
 * Aquí no hay React: son las decisiones, para poder probarlas. La única
 * llamada a `signInWithOtp` de la web está en `pedirEnlaceDeAcceso`, y AuthForm
 * solo la alcanza desde el botón.
 */

/** La frase de la tarjeta «Ya tienes una cuenta» al llegar (clave de `auth.*`). No dice que se haya enviado nada. */
export type ClaveDeCuentaExistente = "existingAccount";

/**
 * Cómo acabó el enlace que se pidió con el botón (claves de `auth.*`):
 * salió ahora, o Supabase no deja enviar otro en este momento.
 */
export type ClaveDelEnlacePedido = "existingAccountLinkSent" | "existingAccountLinkRecent";

/**
 * Cuánto queda apagado el botón después de pedir el enlace: la ventana de
 * Supabase entre dos correos a la misma dirección (60 s). Antes de eso, otro
 * clic solo podía devolver el límite de envío.
 */
export const ESPERA_DEL_ENLACE_MS = 60_000;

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
 *  · sin error, el enlace salió ahora: `existingAccountLinkSent`;
 *  · con el límite de envío de correo no ha salido OTRO enlace (quizá uno hace
 *    un momento, quizá ninguno): `existingAccountLinkRecent`;
 *  · cualquier otro error se LANZA, y la tarjeta lo enseña como error.
 */
export function avisoDelEnlacePedido(errorDelEnlace: unknown): ClaveDelEnlacePedido {
  if (!errorDelEnlace) return "existingAccountLinkSent";
  const code = typeof errorDelEnlace === "object" ? (errorDelEnlace as { code?: unknown }).code : undefined;
  if (code === "over_email_send_rate_limit") return "existingAccountLinkRecent";
  throw errorDelEnlace;
}

/** Lo que hace falta de `supabase.auth` para pedir el enlace. */
export type AuthDelEnlace = {
  signInWithOtp(credenciales: {
    email: string;
    options: { shouldCreateUser: boolean; emailRedirectTo: string };
  }): Promise<{ error: unknown }>;
};

/**
 * EL ENLACE PARA ENTRAR, CUANDO LA PERSONA LO PIDE (el botón de la tarjeta).
 *
 * `shouldCreateUser: false`: este paso nunca crea una cuenta a nombre de nadie.
 * `emailRedirectTo` es el que el alta calculó al enviar el formulario (el
 * `next` saneado y en el idioma de la página): el enlace lleva al mismo
 * destino que habría tenido la confirmación. El enlace solo lo recibe el
 * dueño del buzón.
 */
export async function pedirEnlaceDeAcceso(auth: AuthDelEnlace, email: string, emailRedirectTo: string): Promise<ClaveDelEnlacePedido> {
  const { error } = await auth.signInWithOtp({
    email,
    options: { shouldCreateUser: false, emailRedirectTo },
  });
  return avisoDelEnlacePedido(error);
}

/** En qué punto está el enlace de la tarjeta «Ya tienes una cuenta». */
export type PasoDelEnlace = "sin-pedir" | "enviando" | "enviado" | "limite" | "error";

/**
 * ¿El botón «Envíame un enlace para entrar» está apagado? Mientras envía, y
 * durante `ESPERA_DEL_ENLACE_MS` después de que Supabase conteste «enviado» o
 * «límite». Tras cualquier otro error se puede reintentar enseguida.
 */
export function botonDelEnlaceApagado(paso: PasoDelEnlace, enEspera: boolean): boolean {
  return paso === "enviando" || enEspera;
}

/**
 * Qué paso queda cuando vence la espera y el botón vuelve a encenderse. El
 * límite vuelve a «sin pedir»: «ahora mismo no podemos enviarte otro enlace»
 * junto a un botón encendido que lo ofrece se contradicen. Lo demás se queda:
 * «te hemos enviado un enlace» sigue siendo verdad pasado el minuto.
 */
export function pasoAlVencerLaEspera(paso: PasoDelEnlace): PasoDelEnlace {
  return paso === "limite" ? "sin-pedir" : paso;
}

/**
 * La frase de la tarjeta: la del límite sustituye a la de llegada (las dos
 * empiezan diciendo que el correo ya tiene cuenta). El «te hemos enviado un
 * enlace» va aparte, como aviso, y solo cuando salió.
 */
export function fraseDeCuentaExistente(paso: PasoDelEnlace): ClaveDeCuentaExistente | "existingAccountLinkRecent" {
  return paso === "limite" ? "existingAccountLinkRecent" : "existingAccount";
}

export type SubvistaDeEnvio = "existente" | "nueva" | "recuperacion";

/**
 * QUÉ PASÓ AL ENVIAR. Los avisos de éxito —alta pendiente de confirmar, cuenta
 * que ya existía y enlace de recuperación— son una subvista propia y no una
 * franja sobre un formulario que ya no sirve. Se deduce del texto que el envío
 * dejó en el aviso (todos salen de `t`).
 */
export function subvistaDeEnvio(
  msg: { type: "error" | "info" | "idle"; text: string },
  t: (clave: ClaveDeCuentaExistente | "checkEmail" | "resetEmailSent") => string,
): SubvistaDeEnvio | null {
  if (msg.type !== "info") return null;
  if (msg.text === t("existingAccount")) return "existente";
  if (msg.text === t("checkEmail")) return "nueva";
  if (msg.text === t("resetEmailSent")) return "recuperacion";
  return null;
}
