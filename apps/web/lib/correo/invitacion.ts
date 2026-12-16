/**
 * EL CORREO DE INVITACIÓN. El único correo que este producto manda a alguien que
 * no es el equipo de BiVelio, y por eso el único que se escribe con este cuidado.
 *
 * Va por la cuenta de Resend que la plataforma YA tiene, con el dominio
 * `bivelio.com` verificado — la misma que usa `lib/observabilidad/alerta.ts`. No
 * hay infraestructura nueva: era la condición para que las invitaciones fuesen
 * automáticas en vez de un enlace que alguien copia a mano.
 *
 * EL TRATAMIENTO. Hasta el 10-12-2026 era formal en los doce idiomas (correo
 * B2B a alguien que no nos conoce) y decía BiVelio. Desde entonces Savings es
 * UnTwice y sus correos hablan como untwice.com: de tú en español, llano en
 * inglés, y en los otros diez con el tratamiento de la app en
 * `messages/<idioma>.json`. Los textos viven en textos-untwice.ts
 * (`INVITACION_UNTWICE`).
 *
 * NO se le mete al destinatario ningún dato de la organización que no sea su
 * nombre: ni el gasto, ni los asientos, ni quién más está dentro. Un correo se
 * reenvía, y el destinatario todavía no ha aceptado nada.
 */

import { escapar } from "./carcasa";
import { correoUntwice, textoUntwice, type AccionCorreo, type OpcionesCarcasa } from "./carcasa-untwice";
import { remitenteDe, responderA } from "./remitente";
import { COMUNES_UNTWICE, ESCENA_DE, INVITACION_UNTWICE, PROPIEDAD } from "./textos-untwice";

export type Idioma =
  | "es" | "en" | "ca" | "de" | "fr" | "id" | "it" | "nl" | "pl" | "pt" | "tr" | "vi";

export const IDIOMAS: Idioma[] = ["es", "en", "ca", "de", "fr", "id", "it", "nl", "pl", "pt", "tr", "vi"];

export function idiomaValido(x: string | null | undefined): Idioma {
  return (IDIOMAS as string[]).includes(x ?? "") ? (x as Idioma) : "es";
}

/** El escape vive ahora en la carcasa compartida (carcasa.ts); se re-exporta
 *  desde aquí para no mover a los importadores existentes. */
export { escapar };

/** Lo más largo que puede salir el nombre de la organización en el correo. */
export const MAX_NOMBRE_EN_CORREO = 60;

/**
 * EL NOMBRE DE LA ORGANIZACIÓN, TAL COMO PUEDE IR EN UN CORREO A UN TERCERO.
 *
 * Lo escribe el usuario y sale con nuestro remitente, así que no puede llevar
 * nada que un cliente de correo convierta en ENLACE (los clientes enlazan solos
 * cualquier cosa con forma de URL, de dominio o de dirección), ni ser tan largo
 * que quepa un mensaje entero. Se le quitan los esquemas (`https://`), las
 * arrobas y el punto de lo que parezca un dominio («evil.example» → «evil
 * example»), y se recorta. Un nombre normal —«Acme S.L.», «Talleres Ruiz»— pasa
 * intacto.
 */
export function nombreParaCorreo(crudo: string): string {
  const limpio = crudo
    // Antes de normalizar: con miles de marcas sobre una letra cuesta el cuadrado.
    .trimStart()
    .slice(0, 1_000)
    .replace(/[\uD800-\uDBFF]$/, "") // sin medio emoji al cortar
    .normalize("NFKC")
    // Controles e invisibles (incluidos los de dirección de texto).
    .replace(/[\u0000-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u2028-\u202f\u2060-\u2069\ufeff]/g, " ")
    .replace(/[a-z][a-z0-9+.-]*:\/\//gi, " ")
    .replace(/[@/\\]/g, " ")
    // Punto seguido de dos o más letras o cifras = forma de dominio. «S.L.» y
    // «S.A.» no lo son (una sola letra entre puntos).
    .replace(/(?<=[\p{L}\p{N}])[.。．｡](?=[\p{L}\p{N}-]{2,})/gu, " ")
    .replace(/(?<=\p{N})[.:](?=\p{N})/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  const corto = Array.from(limpio).slice(0, MAX_NOMBRE_EN_CORREO).join("").trim();
  return corto || "BiVelio";
}

export interface DatosInvitacion {
  org: string;
  quienInvita: string;
  rol: string;
  enlace: string;
  dias: number;
  idioma: Idioma;
}

export interface CorreoCompuesto {
  asunto: string;
  html: string;
  texto: string;
}

/**
 * Compone el correo. Función PURA: no manda nada, así que se puede probar el
 * contenido —incluido que el nombre de la organización va escapado— sin red.
 *
 * En la carcasa de UnTwice (carcasa-untwice.ts) y con sus textos desde el
 * 10-12-2026: la invitación a un equipo es un correo de Savings.
 */
export function componerInvitacion(d: DatosInvitacion, opciones: OpcionesCarcasa = {}): CorreoCompuesto {
  const t = INVITACION_UNTWICE[d.idioma];
  const k = COMUNES_UNTWICE[d.idioma];
  const valores = {
    quien: d.quienInvita,
    org: nombreParaCorreo(d.org),
    rol: (t.roles as Record<string, string>)[d.rol] ?? d.rol,
  };
  // UNA pasada y con función: ni un «{org}» escrito por quien invita se vuelve a
  // sustituir, ni un «$&» o «$'» en un nombre se interpreta como patrón.
  const rellenar = (plantilla: string, valor: (v: string) => string) =>
    plantilla.replace(/\{(quien|org|rol)\}/g, (_, clave: keyof typeof valores) => valor(valores[clave]));

  const asunto = t.asunto; // fijo de plantilla: nada del usuario (ver `PlantillaInvitacionUntwice.asunto`)
  // El HTML, con lo variable escapado; el texto plano, con los valores tal cual
  // (sin «&amp;») y sin las negritas de la plantilla.
  const cuerpoHtml = rellenar(t.cuerpo, escapar);
  const cuerpoTexto = rellenar(t.cuerpo.replace(/<\/?b>/g, ""), (v) => v);
  const caduca = t.caduca.replace("{dias}", String(d.dias));
  const accion: AccionCorreo = { tipo: "boton", enlace: d.enlace, etiqueta: t.boton };
  const pie = { lema: k.lema, propiedad: PROPIEDAD[d.idioma] };
  const letraPequena = [caduca, t.ignorar];

  // El enlace va solo en el botón (petición del propietario del 27-08-2026,
  // sin dirección suelta debajo). El texto plano lo lleva siempre entero.
  const html = correoUntwice(
    {
      idioma: d.idioma,
      asunto,
      // Fijo como el asunto (la vista previa sale al lado): nada del usuario.
      preencabezado: t.preencabezado,
      titulo: t.titulo,
      cuerpoHtml,
      accion,
      // Sin la URL desnuda bajo el botón (pedido del dueño, 2026-08-27).
      letraPequena,
      escena: { nombre: ESCENA_DE.equipo, alt: k.arte[ESCENA_DE.equipo] },
      pie,
    },
    opciones,
  );

  const texto = textoUntwice({ titulo: t.titulo, cuerpo: cuerpoTexto, accion, letraPequena, pie, idioma: d.idioma });

  return { asunto, html, texto };
}

/* El remitente (`remitenteDe("savings")`, por defecto `no-reply@`, porque nadie lee las
   respuestas a ese buzón) y `reply_to` (`responderA()`, por defecto el soporte
   real, para que quien conteste llegue a alguien): lib/correo/remitente.ts. */

export type ResultadoEnvio = { ok: true } | { ok: false; motivo: string };

/**
 * Manda el correo. NUNCA lanza: quien llama ya ha creado la invitación en la base,
 * y que el correo no salga no puede deshacer eso ni devolver un 500 — se le dice
 * a quien invita que lo reenvíe, que es una operación que existe.
 */
export async function enviarInvitacion(
  d: DatosInvitacion,
  destinatario: string,
): Promise<ResultadoEnvio> {
  const clave = process.env.RESEND_API_KEY;
  if (!clave) return { ok: false, motivo: "sin_configurar" };

  const { asunto, html, texto } = componerInvitacion(d);
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${clave}`, "content-type": "application/json" },
      body: JSON.stringify({
        from: remitenteDe("savings"),
        reply_to: responderA(),
        to: [destinatario],
        subject: asunto,
        html,
        text: texto,
      }),
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) return { ok: false, motivo: `resend_${res.status}` };
    return { ok: true };
  } catch (err) {
    return { ok: false, motivo: err instanceof Error ? err.name : "desconocido" };
  }
}
