/**
 * Avisar a un humano de que algo va mal.
 *
 * QUÉ ARREGLA. Todo lo que se rompía en este producto acababa en un
 * `console.error` dentro de una función de Vercel. Esos registros no despiertan a
 * nadie: hay que ir a buscarlos, sabiendo ya que ha pasado algo. O sea que el
 * primer aviso de cualquier fallo era un cliente enfadado — y en un producto
 * fail-closed que cobra por suscripción, "el cliente se entera antes que tú"
 * significa que se entera con su producción parada.
 *
 * DELIBERADAMENTE PEQUEÑO. No hay Sentry, ni una cuenta nueva, ni una dependencia
 * más: un POST a un webhook que ya tengas (Slack, Discord, un Zapier, lo que sea)
 * y, si no hay ninguno configurado, un registro con un prefijo estable que se
 * puede buscar y sobre el que se puede poner una alerta de Vercel. Una
 * herramienta que no está instalada no avisa de nada, así que lo importante es
 * que esto funcione HOY con lo que ya hay.
 */

import { remitenteDeAlertas } from "../correo/remitente";

export type NivelDeAlerta = "critico" | "aviso";

export interface Alerta {
  nivel: NivelDeAlerta;
  /** Qué ha pasado, en una línea legible por una persona a las 3 de la mañana. */
  asunto: string;
  /** Datos para diagnosticar. NUNCA metas aquí un secreto ni un token. */
  detalle?: Record<string, unknown>;
  /**
   * SIN INUNDAR (15-12-2026). Para los fallos que llegan en ráfaga: la base
   * caída hace fallar CADA petición, y Stripe reintenta cada evento; sin
   * límite, cada uno mandaría su correo y el que importa se perdería entre
   * cien iguales. Con `limite`, el correo y el webhook salen como mucho UNA
   * vez por `clave` y por ventana (`ventanaMs`, 15 min por defecto) EN ESTA
   * INSTANCIA; el registro con la MARCA sale SIEMPRE, cada vez, con
   * «(repetida …)» al final cuando no se manda por los canales. Por instancia
   * y en memoria a propósito: sin tabla ni dependencia nueva, y una instancia
   * nueva vuelve a avisar (mejor un correo de más que ninguno).
   *
   * PONLO SIEMPRE que la alerta la pueda provocar una petición de fuera. Si se
   * olvida, queda el tope de respaldo (`TOPE_SIN_LIMITE`), que es una red.
   */
  limite?: { clave: string; ventanaMs?: number };
}

/** Prefijo estable y buscable. No lo cambies: puede haber alertas atadas a él. */
export const MARCA = "[bv-sala:ALERTA]";

/** La ventana del límite si quien llama no da otra. */
export const VENTANA_DEL_LIMITE_MS = 15 * 60_000;

/** Cuándo salió por los canales, por clave. Las escribe el código; algunas llevan el id de una organización, una suscripción o una factura. */
const ultimoEnvio = new Map<string, number>();

/** ¿Toca mandarla por los canales? Si sí, apunta la hora. */
function tocaAvisar(limite: NonNullable<Alerta["limite"]>, ahora: number): boolean {
  const ventana = limite.ventanaMs ?? VENTANA_DEL_LIMITE_MS;
  const antes = ultimoEnvio.get(limite.clave);
  if (antes !== undefined && ahora - antes < ventana) return false;
  // Un tope por las claves que llevan un id: nunca crece sin fin.
  if (ultimoEnvio.size >= 500) ultimoEnvio.clear();
  ultimoEnvio.set(limite.clave, ahora);
  return true;
}

/**
 * EL TOPE DE RESPALDO (APP-01, auditoría del 15-12-2026) para las alertas SIN
 * `limite`. Una sola que se olvidó de ponerlo, en una ruta pública, mandaba un
 * correo por petición anónima, con el cupo de Resend de los correos de alta y de
 * contraseña de tres productos. Por instancia y en memoria, como `limite`.
 *
 * DOS TOPES, porque no puede callar una crítica DISTINTA:
 *  · 10 por ASUNTO y hora. El asunto no basta para decir «es la misma»: dos
 *    clientes que han pagado y no tienen licencia comparten asunto, y salen los
 *    dos. Pero sin este tope, la que inunda gastaría el total y callaría a las
 *    demás.
 *  · 30 en TOTAL por hora y por nivel, para la que lleve algo variable en el
 *    asunto. Los `aviso` cuentan aparte: no pueden gastar el de las críticas.
 *
 * DE DÓNDE SALEN LOS NÚMEROS (leyendo a quien llama, no midiendo tráfico). Sin
 * `limite` quedan las de los crons —una por pasada, y unas pocas una por
 * organización— y las de eventos que firma Stripe, una por cliente: solo suenan
 * cuando algo falla, y con la base o Stripe caídos son una o dos por cron. Más de
 * diez iguales en una hora es UNA avería, no diez casos sueltos; y treinta dejan
 * sitio a las demás aunque haya dos inundando a la vez.
 *
 * El último envío de cada tope LO DICE, y el registro sale siempre.
 */
export const TOPE_SIN_LIMITE = { porAsunto: 10, total: 30, ventanaMs: 60 * 60_000 } as const;

/** Lo que ha salido sin `limite` en la hora en curso, por nivel. */
const sinLimite = new Map<NivelDeAlerta, { desde: number; total: number; porAsunto: Map<string, number> }>();

/** ¿Cabe en el tope de respaldo? Con `nota` si es la última que cabe. */
function cabeSinLimite(nivel: NivelDeAlerta, asunto: string, ahora: number): { canales: boolean; nota?: string } {
  let hora = sinLimite.get(nivel);
  if (!hora || ahora - hora.desde >= TOPE_SIN_LIMITE.ventanaMs) {
    hora = { desde: ahora, total: 0, porAsunto: new Map() };
    sinLimite.set(nivel, hora);
  }
  const iguales = (hora.porAsunto.get(asunto) ?? 0) + 1;
  if (hora.total >= TOPE_SIN_LIMITE.total || iguales > TOPE_SIN_LIMITE.porAsunto) return { canales: false };
  hora.total += 1;
  hora.porAsunto.set(asunto, iguales);
  if (hora.total === TOPE_SIN_LIMITE.total) {
    return { canales: true, nota: "tope de esta hora: las siguientes, de CUALQUIER asunto sin límite propio, se retienen" };
  }
  if (iguales === TOPE_SIN_LIMITE.porAsunto) {
    return { canales: true, nota: "tope de esta hora: las siguientes con este asunto se retienen" };
  }
  return { canales: true };
}

/** Solo para las pruebas: olvida qué se ha mandado ya. */
export function olvidarLimitesDeAlerta(): void {
  ultimoEnvio.clear();
  sinLimite.clear();
}

/** Buzón por defecto. Decisión del dueño (2026-08-12). Ajustable por entorno. */
const DESTINO_POR_DEFECTO = "support@bivelio.com";
/* Remitente: `remitenteDeAlertas()` (lib/correo/remitente.ts). Por defecto
   «UnTwice <alertas@bivelio.com>» (antes «BiVelio Savings», la misma dirección);
   cualquier dirección del dominio verificado en la cuenta de Resend sirve. */
/** El procedimiento, versionado junto al código que dispara la alerta. */
const MANUAL = "https://github.com/BiVelio/bivelio-savings-layer/blob/main/docs/RUNBOOK-ALERTAS.md";

/**
 * Correo, por la cuenta de Resend que la plataforma YA tiene (dominio
 * `bivelio.com` verificado). Con `fetch` directo y sin SDK: una dependencia más
 * en el camino de un avisador es una cosa más que puede romperse justo cuando
 * hace falta.
 *
 * SOLO LO CRÍTICO LLEGA POR CORREO. Mandar también los avisos entrenaría a
 * ignorarlos, y entonces el correo que importa se pierde entre los que no. Los
 * `aviso` se quedan en el registro y en el webhook, si lo hay.
 */
async function porCorreo(nivel: NivelDeAlerta, asunto: string, detalle?: Record<string, unknown>) {
  if (nivel !== "critico") return;
  const clave = process.env.RESEND_API_KEY;
  if (!clave) return;
  const destino = (process.env.BVSALA_ALERT_EMAIL || DESTINO_POR_DEFECTO)
    .split(",")
    .map((d) => d.trim())
    .filter(Boolean);
  if (destino.length === 0) return;

  // EL CORREO LLEVA SU PROPIO MANUAL. Una alerta sin procedimiento es ansiedad a
  // las tres de la mañana: quien la recibe tiene que saber qué mirar y qué hacer
  // sin ir a buscarlo, y lo primero de casi todas es reenviar el evento en Stripe.
  const cuerpo = [
    `<p><b>${escapar(asunto)}</b></p>`,
    `<pre style="background:#f6f6f6;padding:12px;border-radius:6px;overflow:auto">${escapar(
      JSON.stringify(detalle ?? {}, null, 2),
    )}</pre>`,
    `<p><b>Qué hacer:</b> <a href="${MANUAL}">manual de alertas</a>. ` +
      `Casi todas se reparan <b>reenviando el evento en Stripe</b> ` +
      `(Developers → Events → el id de arriba → Resend); los handlers son ` +
      `idempotentes, así que reenviar no duplica licencias ni cobra dos veces. ` +
      `<b>Ojo:</b> si el evento YA se procesó una vez, el webhook lo corta como ` +
      `duplicado y devuelve 200 sin hacer nada — hay que borrar antes su fila de ` +
      `<code>bvsala.stripe_events</code>. El manual lo explica.</p>`,
    `<p style="color:#666;font-size:12px">savings.bivelio.com · ${new Date().toISOString()}</p>`,
  ].join("");

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${clave}`, "content-type": "application/json" },
    body: JSON.stringify({
      from: remitenteDeAlertas(),
      to: destino,
      subject: `🔴 BV-SALA: ${asunto}`,
      html: cuerpo,
    }),
    signal: AbortSignal.timeout(8_000),
  });
  if (!res.ok) console.error(`${MARCA} el correo no salió (${res.status})`);
}

/** El detalle lo componemos nosotros, pero puede traer texto de un error ajeno. */
function escapar(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * Manda la alerta. NUNCA lanza y NUNCA bloquea más de unos segundos: esto se
 * llama desde caminos que ya están gestionando un fallo, y un avisador que rompe
 * lo que estaba intentando avisar es peor que no tener avisador.
 */
export async function alertar({ nivel, asunto, detalle, limite }: Alerta): Promise<void> {
  const { canales, nota } = limite
    ? { canales: tocaAvisar(limite, Date.now()), nota: undefined }
    : cabeSinLimite(nivel, asunto, Date.now());
  // El registro va SIEMPRE, haya webhook o no, y también la repetida: es la red de la red.
  const callada = limite
    ? `(repetida: ya avisada por correo/webhook en esta instancia; clave ${limite.clave})`
    : "(retenida: tope por hora de las alertas sin límite propio en esta instancia)";
  const linea = `${MARCA}[${nivel}] ${asunto}${canales ? "" : ` ${callada}`}`;
  if (nivel === "critico") console.error(linea, detalle ?? {});
  else console.warn(linea, detalle ?? {});
  if (!canales) return;
  if (nota) {
    asunto = `${asunto} — ${nota}`;
    detalle = { ...detalle, retenidas: `Puede haber más: búscalas en los registros de Vercel por ${MARCA}` };
  }

  // Los dos canales van EN PARALELO y ninguno puede tumbar al otro: si el webhook
  // está caído, el correo tiene que salir igual, y al revés. `allSettled` porque
  // aquí un fallo no se propaga nunca — se está gestionando otro fallo ya.
  await Promise.allSettled([
    porCorreo(nivel, asunto, detalle).catch((err) =>
      console.error(`${MARCA} no se pudo enviar el correo:`, err instanceof Error ? err.message : err),
    ),
    porWebhook(nivel, asunto, detalle),
  ]);
}

async function porWebhook(nivel: NivelDeAlerta, asunto: string, detalle?: Record<string, unknown>) {
  const url = process.env.BVSALA_ALERT_WEBHOOK;
  if (!url) return;

  try {
    // Formato de Slack (`text`), que es el que aceptan también Discord con
    // `/slack`, Mattermost y la mayoría de los recolectores. Se manda además el
    // objeto entero por si el receptor sabe leerlo.
    const cuerpo = {
      text: `${nivel === "critico" ? "🔴" : "🟠"} ${asunto}\n\`\`\`${JSON.stringify(detalle ?? {}, null, 1)}\`\`\``,
      nivel,
      asunto,
      detalle: detalle ?? {},
      producto: "bv-sala",
    };
    // Con timeout: un webhook que no responde no puede colgar un cron nocturno
    // ni, peor, una petición del cliente.
    const corte = AbortSignal.timeout(5_000);
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(cuerpo),
      signal: corte,
    });
    if (!res.ok) {
      // Se registra, pero no se relanza: el fallo del avisador no puede
      // convertirse en el fallo del que avisaba.
      console.error(`${MARCA} el webhook respondió ${res.status}`);
    }
  } catch (err) {
    console.error(`${MARCA} no se pudo entregar la alerta:`, err instanceof Error ? err.message : err);
  }
}
