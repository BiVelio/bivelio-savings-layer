/**
 * EL CORREO DE UNTWICE FOR STARTUPS: el año gratis, con el enlace personal de
 * activación y los pasos para activarlo. Es el único correo de la consola (el
 * OK del CEO del 12-12-2026 cubre uno): rechazar una solicitud no manda nada.
 *
 * Los MISMOS cimientos que la invitación a un equipo (invitacion.ts): la
 * carcasa de UnTwice (carcasa-untwice.ts), el remitente de Savings
 * (`remitenteDe("savings")`, hoy «UnTwice <no-reply@bivelio.com>»), las
 * respuestas a soporte (`responderA()`) y la cuenta de Resend de siempre
 * (`RESEND_API_KEY`). Nada nuevo que configurar.
 *
 * Componer es PURO (sin red); mandar NUNCA lanza: la invitación ya está en la
 * base y un fallo de Resend se apunta y se reintenta con «Reenviar».
 *
 * La CONSOLA es la única que llama a esto, y solo con BVSALA_STARTUPS_CONSOLA=1
 * (lib/startups/consola.ts): con el interruptor apagado no sale ningún correo.
 *
 * SIEMPRE EN INGLÉS (decisión del CEO del 12-12-2026: «la carta hazla en inglés
 * TODO»): este correo y el aviso de la renovación (aviso-renovacion.ts) salen
 * en inglés a todo el mundo, sea cual sea el idioma de quien lo recibe o el de
 * la consola. El idioma de la persona solo va en el ENLACE (`/<l>/…`), para
 * que la app se abra en el suyo.
 */

import { correoUntwice, textoUntwice, type AccionCorreo, type OpcionesCarcasa } from "./carcasa-untwice";
import { escapar, nombreParaCorreo, type CorreoCompuesto, type Idioma, type ResultadoEnvio } from "./invitacion";
import { remitenteDe, responderA } from "./remitente";
import { ANO_GRATIS } from "./textos-startups";
import { COMUNES_UNTWICE, PROPIEDAD } from "./textos-untwice";

/** El buzón de soporte del programa (D10). */
export const SOPORTE_STARTUPS = "support@bivelio.com";

/**
 * El idioma de los correos de UnTwice for Startups (el año gratis y el aviso de
 * la renovación): inglés, para todo el mundo. El de quien lo recibe va solo en
 * el enlace.
 */
export const IDIOMA_DEL_CORREO = "en" satisfies Idioma;

export interface DatosAnoGratis {
  /** El nombre de la empresa, tal como lo escribieron: se limpia aquí (`nombreParaCorreo`). */
  empresa: string;
  /**
   * `<origen>/<l>/dashboard/account?vale=…`, con `<l>` el idioma de la
   * invitación: la app se abre en el suyo; el correo va en inglés.
   */
  enlace: string;
  /** La validez del vale (STARTUPS.diasDeValidez). */
  dias: number;
  /** Los asientos del programa (STARTUPS.asientos). */
  asientos: number;
  /**
   * Los días antes de la renovación en que avisamos, del primero al último
   * (STARTUPS.diasDeAviso: 30 y 7). Los mismos que dice la página de Cuenta.
   */
  avisos: readonly [number, number];
}

/** UNA pasada y con función: ni un «{asientos}» escrito en el nombre se vuelve a sustituir, ni «$&» se interpreta. */
function rellenar(plantilla: string, valores: Record<string, string>, valor: (v: string) => string): string {
  return plantilla.replace(/\{([a-z]+)\}/g, (todo, clave: string) => (clave in valores ? valor(valores[clave]!) : todo));
}

const sinNegritas = (s: string) => s.replace(/<\/?b>/g, "");

/**
 * «Your free year of UnTwice Cloud Team», en inglés. Función PURA. Los pasos van
 * numerados dentro del párrafo del cuerpo (la carcasa lo pinta en un <p>: una
 * lista ahí no sería HTML válido y algunos clientes la descolocan).
 */
export function componerAnoGratis(d: DatosAnoGratis, opciones: OpcionesCarcasa = {}): CorreoCompuesto {
  const t = ANO_GRATIS;
  const k = COMUNES_UNTWICE[IDIOMA_DEL_CORREO];
  const valores = { empresa: nombreParaCorreo(d.empresa), asientos: String(d.asientos) };
  const pasosHtml = t.pasos.map((p, i) => `<b>${i + 1}.</b> ${escapar(p)}`).join("<br>");
  const pasosTexto = t.pasos.map((p, i) => `${i + 1}. ${p}`).join("\n");
  const cuerpoHtml = `${rellenar(t.cuerpo, valores, escapar)}<br><br><b>${escapar(t.pasosTitulo)}</b><br>${pasosHtml}`;
  const cuerpoTexto = `${rellenar(sinNegritas(t.cuerpo), valores, (v) => v)}\n\n${t.pasosTitulo}\n${pasosTexto}`;
  const accion: AccionCorreo = { tipo: "boton", enlace: d.enlace, etiqueta: t.boton };
  const fin = rellenar(t.fin, { primero: String(d.avisos[0]), ultimo: String(d.avisos[1]) }, (v) => v);
  const letraPequena = [t.caduca.replace("{dias}", String(d.dias)), fin, t.yaPagan, t.soporte, t.ignorar];
  const pie = { lema: k.lema, propiedad: PROPIEDAD[IDIOMA_DEL_CORREO] };
  const html = correoUntwice(
    {
      idioma: IDIOMA_DEL_CORREO,
      asunto: t.asunto,
      preencabezado: t.preencabezado,
      titulo: t.titulo,
      cuerpoHtml,
      accion,
      // El vale es largo: si el botón no funciona, el enlace entero debajo.
      enlaceAlternativo: k.enlaceAlternativo,
      letraPequena,
      escena: { nombre: "invitacion", alt: k.arte.invitacion },
      pie,
    },
    opciones,
  );
  const texto = textoUntwice({ titulo: t.titulo, cuerpo: cuerpoTexto, accion, letraPequena, pie, idioma: IDIOMA_DEL_CORREO });
  return { asunto: t.asunto, html, texto };
}

/**
 * Manda un correo compuesto por la cuenta de Resend de la app. NUNCA lanza.
 * `idempotencia`: la cabecera `Idempotency-Key` de Resend (un reintento con la
 * misma clave no manda un segundo correo). El destinatario no sale en ningún log.
 */
export async function enviarCorreoDeStartups(
  correo: CorreoCompuesto,
  destinatario: string,
  idempotencia: string,
  entorno: Readonly<Record<string, string | undefined>> = process.env,
): Promise<ResultadoEnvio> {
  const clave = entorno.RESEND_API_KEY;
  if (!clave) return { ok: false, motivo: "sin_configurar" };
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        authorization: `Bearer ${clave}`,
        "content-type": "application/json",
        "idempotency-key": idempotencia.slice(0, 256),
      },
      body: JSON.stringify({
        from: remitenteDe("savings", entorno),
        reply_to: responderA(entorno),
        to: [destinatario],
        subject: correo.asunto,
        html: correo.html,
        text: correo.texto,
      }),
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) return { ok: false, motivo: `resend_${res.status}` };
    return { ok: true };
  } catch (err) {
    return { ok: false, motivo: err instanceof Error ? err.name : "desconocido" };
  }
}
