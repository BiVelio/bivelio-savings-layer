/**
 * EL CORREO QUE LLEVA EL ALTA, 12-12-2026.
 *
 * LO QUE PASABA. Quien no tenía cuenta y pedía restablecer la contraseña veía
 * «Revisa tu bandeja» y esperaba un correo que no iba a llegar. El CEO lo vio
 * así, sin cuenta: «debería decir que esta dirección no existe».
 *
 * LO QUE ESTA PANTALLA DICE, Y LO QUE NO. La tarjeta «Revisa tu bandeja» es la
 * MISMA para cualquier dirección: esta pantalla no dice si la dirección tiene
 * cuenta (la cuenta es la de BiVelio, compartida con otros productos). Eso NO
 * quiere decir que el producto lo oculte del todo, y no hay que venderlo así:
 *  · el alta lo dice a quien escriba cualquier dirección y cualquier contraseña
 *    («Ya tienes una cuenta» frente a «Confirma tu correo», AuthForm);
 *  · y una segunda petición de recuperación dentro del plazo de reenvío puede
 *    dar «demasiados intentos» solo si la cuenta existe (deducido de cómo
 *    responde GoTrue en /recover; no se ha probado contra Supabase).
 * Decir aquí «no existe» pediría una consulta al proyecto de Supabase
 * compartido: es decisión del CEO (regla 5), y solo tiene sentido si el alta
 * se trata igual.
 *
 * LA SALIDA. Bajo la dirección, «¿No te llega nada en unos minutos? Puede que
 * aún no tengas cuenta con este correo» y «Crear una cuenta», que lleva al
 * alta con la dirección ya escrita y con el `next` de siempre
 * (EnlaceConDestino). Si la cuenta sí existía, el alta ya sabe qué hacer:
 * lo dice y ofrece iniciar sesión o pedir un enlace para entrar sin
 * contraseña (AuthForm, «existente»; desde el 13-12-2026 no lo manda sola).
 *
 * POR QUÉ LA DIRECCIÓN NO VA EN LA URL. El botón la deja en la memoria de la
 * página (`dejarCorreoParaElAlta`) justo cuando Next navega por su cuenta al
 * alta (`onNavigate` del `Link`), y el formulario del alta la recoge al
 * montar (`tomarCorreoParaElAlta`), una sola vez. Así no sale del navegador
 * ni se queda en él. Lo que se midió con la URL (Playwright, 12-12):
 *  · en la consulta (`?email=`), el clic y la precarga del `Link` la mandan
 *    al servidor (`GET /es/signup?…&email=…&_rsc=…`: registros de Vercel), y
 *    Next la guarda en el árbol de `history.state` aunque se quite de la barra;
 *  · en el ancla (`#email=`) no llega al servidor, pero Next guarda la URL de
 *    la navegación, con su ancla, en ese mismo árbol (la marca «refresh»).
 * Es lo que hace el resto del repositorio, que saca los correos de las URL
 * (`urlSinDatos` para Vercel Analytics, la limpieza de EtiquetaGoogleAds).
 * Lo que se pierde: con Ctrl/Cmd+clic o clic central (pestaña nueva) Next no
 * navega, no se deja nada y el alta abre vacía, como antes; igual si la
 * navegación acaba en una carga completa.
 *
 * UN `?email=` DIRECTO también se lee (nada de esta web lo pone): ese ya llegó
 * al servidor y Next guarda la consulta del primer pintado en su estado del
 * historial; aquí solo se quita de la barra. Como cualquiera fabrica un
 * `/signup?email=…`, el valor (y el que deja el botón):
 *  · se normaliza: sin espacios alrededor, en NFC y en minúsculas (Supabase
 *    las guarda así);
 *  · solo vale si tiene forma de correo: una parte local sin espacios, sin
 *    caracteres de control o de formato (los invisibles, las marcas de
 *    dirección) y sin los separadores de una lista de direcciones, y un
 *    dominio con etiquetas de letras, cifras y guiones; 254 caracteres como
 *    mucho;
 *  · si sobra, o si hay dos `email`, se descarta: el campo queda vacío, como
 *    siempre;
 *  · solo va al `value` del campo (React lo pone como propiedad, nunca como
 *    HTML) y nunca a otro sitio de la página;
 *  · y se quita de la barra en cuanto se lee (`history.replaceState`): no se
 *    queda en un enlace copiado de la barra ni en una captura. Los idiomas
 *    (IdiomasDeAcceso) leyeron la consulta al montar, antes de que se
 *    quitara, así que cambiar de idioma la conserva en ese caso.
 */

/** El parámetro de la URL del alta que trae la dirección. */
export const PARAMETRO_DEL_CORREO = "email";

/** RFC 5321: una dirección no pasa de 254 caracteres; la parte local, de 64. */
const LONGITUD_MAXIMA = 254;

/**
 * La forma de una dirección. Parte local: sin espacios, sin «@», sin
 * caracteres de control (`\p{Cc}`) ni de formato (`\p{Cf}`) y sin los
 * separadores de una lista (`"<>()[]\,;:`). Dominio: etiquetas de letras
 * ASCII, cifras y guiones (un IDN llega en punycode, `xn--…`) y un nivel
 * superior de dos o más caracteres que empieza por letra.
 */
const FORMA_DEL_CORREO =
  /^[^\s@"<>()[\]\\,;:\p{Cc}\p{Cf}]{1,64}@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/u;

/**
 * La dirección lista para el campo del alta, o `null` si no tiene forma de
 * correo. Sirve para la de la URL y para la que se escribió en la
 * recuperación. Mira solo la forma: si tiene cuenta, aquí no se sabe.
 */
export function correoParaElAlta(valor: string | null | undefined): string | null {
  if (typeof valor !== "string") return null;
  const correo = valor.trim().normalize("NFC").toLowerCase();
  if (correo.length === 0 || correo.length > LONGITUD_MAXIMA) return null;
  return FORMA_DEL_CORREO.test(correo) ? correo : null;
}

/**
 * LA DIRECCIÓN QUE EL BOTÓN DEJA PARA EL ALTA: una variable del módulo, en la
 * memoria de esta página y de nadie más (no se guarda en ningún almacén del
 * navegador). Solo se escribe y se lee en el navegador: en el servidor el
 * módulo lo comparten todas las peticiones.
 */
let correoPendiente: string | null = null;

/** La deja el botón «Crear una cuenta» cuando Next navega al alta. Sin forma de correo, no se deja nada. */
export function dejarCorreoParaElAlta(correo: string | null | undefined): void {
  if (typeof window === "undefined") return;
  correoPendiente = correoParaElAlta(correo);
}

/** La recoge el alta al montar: una vez, y se borra. */
export function tomarCorreoParaElAlta(): string | null {
  if (typeof window === "undefined") return null;
  const correo = correoPendiente;
  correoPendiente = null;
  return correo;
}

/**
 * La dirección que trae la consulta de un enlace directo
 * (`window.location.search`), ya normalizada, o `null`. Con dos `email` en la
 * misma URL no se elige ninguno.
 */
export function correoDeLaConsulta(consulta: string): string | null {
  const valores = new URLSearchParams(consulta).getAll(PARAMETRO_DEL_CORREO);
  return valores.length === 1 ? correoParaElAlta(valores[0]) : null;
}

/**
 * La dirección de la página (ruta, consulta y ancla) SIN el `email`, para
 * `history.replaceState`; `null` si no lo llevaba (no hay nada que cambiar).
 * El resto de la consulta —el `next` con su plan y su periodo, el tema, el
 * clic del anuncio— conserva sus valores y su orden (URLSearchParams puede
 * escribirlos con otra codificación: `/` como `%2F`, que se lee igual).
 */
export function direccionSinCorreo(href: string): string | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  if (!url.searchParams.has(PARAMETRO_DEL_CORREO)) return null;
  url.searchParams.delete(PARAMETRO_DEL_CORREO);
  return `${url.pathname}${url.search}${url.hash}`;
}
