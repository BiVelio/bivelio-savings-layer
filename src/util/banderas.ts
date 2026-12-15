/**
 * LAS BANDERAS DE ENTORNO DE SÍ O NO, LEÍDAS EN UN SOLO SITIO.
 *
 * Hasta la 1.2.9 cada una se comparaba con el texto exacto «1» (o «0»): con
 * `BVSALA_GATEWAY_OBSERVE_ONLY=true` el gateway seguía tocando las peticiones,
 * y con `BVSALA_GATEWAY_ELISION=off` las palancas seguían armadas, sin una
 * palabra (paquete-H2 de la auditoría del 15-12-2026). Ahora:
 *
 *   · sí: `1`, `true`, `yes`, `on`; no: `0`, `false`, `no`, `off`. Sin
 *     distinguir mayúsculas y sin los espacios de los lados;
 *   · vacía o sin poner: la bandera no está puesta y rige su valor por defecto;
 *   · cualquier otro valor NO se adivina: se ignora, rige el valor por defecto
 *     y quien la lee lo AVISA (una vez), diciendo qué valor se ignoró y qué se
 *     aplica. Nunca en silencio.
 *
 * Solo lee texto: no mira el entorno ni imprime nada (este fichero entra en el
 * bundle del navegador).
 */

const SI = new Set(["1", "true", "yes", "on"]);
const NO = new Set(["0", "false", "no", "off"]);

/** Lo que una bandera dice: sí, no, nada (sin poner o vacía) o un valor que no se entiende. */
export type LecturaDeBandera =
  | { readonly tipo: "si" }
  | { readonly tipo: "no" }
  | { readonly tipo: "sin-poner" }
  | { readonly tipo: "no-reconocido"; readonly valor: string };

/** Los valores que se aceptan, para los mensajes. */
export const VALORES_DE_BANDERA = "1/0, true/false, yes/no or on/off";

/** Interpreta el texto de una bandera de sí o no. */
export function leerBandera(valor: string | undefined): LecturaDeBandera {
  if (valor === undefined) return { tipo: "sin-poner" };
  const v = valor.trim().toLowerCase();
  if (v === "") return { tipo: "sin-poner" };
  if (SI.has(v)) return { tipo: "si" };
  if (NO.has(v)) return { tipo: "no" };
  return { tipo: "no-reconocido", valor };
}

/**
 * El valor efectivo de una bandera: el suyo si se entiende, el de por defecto
 * si no está puesta o no se entiende. `aviso` solo viene cuando el valor no se
 * entiende: la línea que hay que enseñar (una vez) al usuario.
 */
export function valorDeBandera(
  nombre: string,
  valor: string | undefined,
  porDefecto: boolean,
): { valor: boolean; aviso: string | null } {
  const l = leerBandera(valor);
  if (l.tipo === "si") return { valor: true, aviso: null };
  if (l.tipo === "no") return { valor: false, aviso: null };
  if (l.tipo === "sin-poner") return { valor: porDefecto, aviso: null };
  return { valor: porDefecto, aviso: avisoDeBanderaNoReconocida(nombre, l.valor, porDefecto) };
}

/** La línea para un valor que no se entiende: qué se ignoró y qué se aplica. */
export function avisoDeBanderaNoReconocida(nombre: string, valor: string, porDefecto: boolean): string {
  // El valor va entre comillas y recortado: puede traer espacios o algo largo
  // pegado por error, y la línea no debe crecer sin límite.
  const visible = JSON.stringify(valor.length > 40 ? `${valor.slice(0, 40)}…` : valor);
  return (
    `[bvsala] ${nombre}=${visible} is not a value this flag understands, so it is ignored and the default applies ` +
    `(${porDefecto ? "on" : "off"}). Use ${VALORES_DE_BANDERA}.`
  );
}
