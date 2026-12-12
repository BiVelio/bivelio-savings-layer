/**
 * EL AVISO DE LA RENOVACIÓN DEL AÑO GRATIS (UnTwice for Startups): «Your free
 * year of UnTwice Cloud Team ends on <fecha>», 30 y 7 días antes
 * (STARTUPS.diasDeAviso). Lo que la app ya promete en la página de Cuenta, en
 * la tarjeta del plan y en el correo de la consola.
 *
 * Los MISMOS cimientos que el correo del año gratis (startups.ts): la carcasa
 * de UnTwice (carcasa-untwice.ts), y se manda con `enviarCorreoDeStartups`
 * (remitente de Savings, respuestas a soporte, la cuenta de Resend de siempre y
 * una clave de idempotencia). Nada nuevo que configurar.
 *
 * SIEMPRE EN INGLÉS (decisión del CEO del 12-12-2026: «la carta hazla en inglés
 * TODO»), como el del año gratis (`IDIOMA_DEL_CORREO`): el idioma de quien lo
 * recibe solo va en el ENLACE del botón (`/<l>/dashboard/account`), para que
 * la app se abra en el suyo.
 *
 * Componer es PURO (sin red ni reloj): la fecha y el importe llegan ya
 * formateados en inglés (lib/startups/avisos.ts). Solo lo llama el cron de los
 * avisos, y solo con BVSALA_STARTUPS_AVISOS=1: con el interruptor apagado no
 * sale ningún correo.
 */

import { correoUntwice, textoUntwice, type AccionCorreo, type OpcionesCarcasa } from "./carcasa-untwice";
import { escapar, type CorreoCompuesto } from "./invitacion";
import { IDIOMA_DEL_CORREO } from "./startups";
import { AVISO_RENOVACION } from "./textos-aviso-renovacion";
import { COMUNES_UNTWICE, PROPIEDAD } from "./textos-untwice";

export interface DatosAvisoDeRenovacion {
  /** El día del final del año gratis (= el de la renovación), ya formateado en inglés, en UTC. */
  fecha: string;
  /** Lo que se cobrará al renovar, ya formateado en inglés (`formatearPrecio`). */
  importe: string;
  /** Los asientos de la suscripción (los 10 del programa, salvo que soporte los cambiara). */
  asientos: number;
  /**
   * `<origen>/<l>/dashboard/account`, donde está “Manage plan”, con `<l>` el
   * idioma de quien lo recibe: la app se abre en el suyo; el correo va en inglés.
   */
  enlace: string;
  /** Los días de aviso, del primero al último (STARTUPS.diasDeAviso: 30 y 7). */
  avisos: readonly [number, number];
}

/** UNA pasada y con función: ni un «{fecha}» que viniera en un valor se vuelve a sustituir, ni «$&» se interpreta. */
function rellenar(plantilla: string, valores: Record<string, string>, valor: (v: string) => string): string {
  return plantilla.replace(/\{([a-z]+)\}/g, (todo, clave: string) => (clave in valores ? valor(valores[clave]!) : todo));
}

const sinNegritas = (s: string) => s.replace(/<\/?b>/g, "");
const tal = (v: string) => v;

/** «Your free year of UnTwice Cloud Team ends on <fecha>», en inglés. Función PURA. */
export function componerAvisoDeRenovacion(d: DatosAvisoDeRenovacion, opciones: OpcionesCarcasa = {}): CorreoCompuesto {
  const t = AVISO_RENOVACION;
  const k = COMUNES_UNTWICE[IDIOMA_DEL_CORREO];
  const valores = {
    fecha: d.fecha,
    importe: d.importe,
    asientos: new Intl.NumberFormat(IDIOMA_DEL_CORREO, { maximumFractionDigits: 0 }).format(d.asientos),
    primero: String(d.avisos[0]),
    ultimo: String(d.avisos[1]),
  };
  const asunto = rellenar(t.asunto, valores, tal);
  const titulo = rellenar(t.titulo, valores, tal);
  const cancelar = rellenar(t.cancelar, valores, tal);
  // El HTML, con lo variable escapado (todo es nuestro, pero la carcasa no se fía); el texto plano, tal cual.
  const cuerpoHtml = `${rellenar(t.cuerpo, valores, escapar)}<br><br>${escapar(cancelar)}`;
  const cuerpoTexto = `${rellenar(sinNegritas(t.cuerpo), valores, tal)}\n\n${cancelar}`;
  const accion: AccionCorreo = { tipo: "boton", enlace: d.enlace, etiqueta: t.boton };
  const letraPequena = [t.seguir, rellenar(t.porQue, valores, tal), t.soporte];
  const pie = { lema: k.lema, propiedad: PROPIEDAD[IDIOMA_DEL_CORREO] };
  const html = correoUntwice(
    {
      idioma: IDIOMA_DEL_CORREO,
      asunto,
      preencabezado: rellenar(t.preencabezado, valores, tal),
      titulo,
      cuerpoHtml,
      accion,
      letraPequena,
      escena: { nombre: "registro-listo", alt: k.arte["registro-listo"] },
      pie,
    },
    opciones,
  );
  const texto = textoUntwice({ titulo, cuerpo: cuerpoTexto, accion, letraPequena, pie, idioma: IDIOMA_DEL_CORREO });
  return { asunto, html, texto };
}
