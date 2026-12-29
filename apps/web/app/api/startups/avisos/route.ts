import { NextResponse } from "next/server";

import { rechazoEnPausa } from "@/lib/api/pausa";
import { programaAprovisionado } from "@/lib/billing/startups";
import { resumenDelFallo } from "@/lib/billing/startups-historial";
import { enviarCorreoDeStartups } from "@/lib/correo/startups";
import { alertar } from "@/lib/observabilidad/alerta";
import { apuntarLatido } from "@/lib/observabilidad/latido";
import {
  AVISOS,
  avisosEncendidos,
  cronAutorizado,
  ejecutarAvisos,
  haySecretoDelCron,
  lineaDelResumen,
  type ResultadoDeLosAvisos,
} from "@/lib/startups/avisos";
import { json, noExiste } from "@/lib/startups/rutas";
import { getStripe } from "@/lib/stripe/client";
import { billingConfigured } from "@/lib/stripe/env";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * GET /api/startups/avisos — LOS AVISOS DE LA RENOVACIÓN DEL AÑO GRATIS (30 y 7
 * días antes), una vez al día. Las reglas: lib/startups/avisos.ts.
 *
 * La llama Vercel Cron cada día a las 09:00 UTC (apps/web/vercel.json, OK del
 * CEO del 12-12-2026), con `Authorization: Bearer $CRON_SECRET`. Con
 * BVSALA_STARTUPS_AVISOS apagado esa llamada recibe un 404 y no hace nada: el
 * interruptor sigue siendo la puerta. También se puede lanzar a mano con la
 * misma cabecera; `?seco=1` decide y compone sin mandar nada.
 *
 * NO EXISTE (404, sin decir por qué) con BVSALA_STARTUPS_AVISOS apagado, sin la
 * cabecera buena, y con cualquier otro método. Encendido y sin CRON_SECRET,
 * también 404, con una alerta crítica (una por instancia: la URL la puede
 * llamar cualquiera) porque los avisos prometidos no van a salir.
 *
 * Con la cabecera buena: 501 sin Stripe o sin Resend (alerta); 502 si Stripe no
 * contesta (alerta, nada enviado: relanzar hoy); 207 si algún correo falló
 * (alerta con los ids: relanzar hoy, los enviados no se repiten); 200 si todo
 * fue bien. El cuerpo es el resumen: recuentos, sin correos. Aparte, y sin
 * cambiar el código: una alerta crítica con los ids de las que SE COBRARÁN sin
 * el aviso (sin correo, sin cliente, se facturará sin tarjeta), y una de aviso
 * con las de un precio que no es Team anual.
 *
 * NADA EN SILENCIO (15-12-2026). Apagados con el programa APROVISIONADO (puede
 * haber años gratis activos), la llamada diaria sigue recibiendo su 404, pero
 * ahora con una alerta crítica (una al día por instancia): la app promete esos
 * avisos y no van a salir. Y cada pasada COMPLETA (no en seco) apunta su
 * latido (lib/observabilidad/latido.ts), que /api/health/config enseña y el
 * vigilante de GitHub exige: si el cron deja de correr, se ve.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

let avisadoSinSecreto = false;

export async function GET(req: Request): Promise<NextResponse> {
  // El plazo de la pasada cuenta desde aquí (lectura de Stripe incluida): maxDuration corta a los 300 s.
  const inicio = Date.now();
  if (!avisosEncendidos()) {
    if (programaAprovisionado()) {
      await alertar({
        nivel: "critico",
        asunto:
          "Avisos de renovación de UnTwice for Startups APAGADOS con el programa aprovisionado: la app promete avisar 30 y 7 días antes y no sale ninguno (BVSALA_STARTUPS_AVISOS)",
        detalle: { ruta: AVISOS.ruta },
        // La URL es pública y el cron la llama a diario: una al día por instancia basta.
        limite: { clave: "startups-avisos:apagados", ventanaMs: 24 * 3_600_000 },
      });
    }
    return noExiste();
  }
  if (!haySecretoDelCron()) {
    if (!avisadoSinSecreto) {
      avisadoSinSecreto = true;
      await alertar({
        nivel: "critico",
        asunto: "Avisos de renovación de UnTwice for Startups encendidos SIN CRON_SECRET: no sale ningún aviso",
        detalle: { ruta: AVISOS.ruta },
      });
    }
    return noExiste();
  }
  if (!cronAutorizado(req.headers.get("authorization"))) return noExiste();
  const pausa = rechazoEnPausa();
  if (pausa) return pausa;

  const seco = new URL(req.url).searchParams.get("seco") === "1";
  if (!billingConfigured || (!seco && !process.env.RESEND_API_KEY)) {
    const falta = !billingConfigured ? "STRIPE_SECRET_KEY" : "RESEND_API_KEY";
    await alertar({
      nivel: "critico",
      asunto: `Avisos de renovación de UnTwice for Startups: falta ${falta}, no sale ningún aviso`,
      detalle: { ruta: AVISOS.ruta },
    });
    return json({ error: `Reminders aren't configured (${falta} unset).` }, 501);
  }

  let resultado: ResultadoDeLosAvisos;
  try {
    resultado = await ejecutarAvisos({
      stripe: getStripe(),
      enviar: (correo, destinatario, idempotencia) => enviarCorreoDeStartups(correo, destinatario, idempotencia),
      ahora: Date.now(),
      inicio,
      seco,
    });
  } catch (err) {
    const resumen = resumenDelFallo(err);
    console.error("[startups/avisos] no se pudieron leer las suscripciones:", resumen);
    await alertar({
      nivel: "critico",
      asunto: "Avisos de renovación de UnTwice for Startups: Stripe no contestó, HOY no ha salido ningún aviso (relanzar hoy)",
      detalle: { ruta: AVISOS.ruta, ...resumen },
    });
    return json({ error: "Could not read the program's subscriptions from Stripe." }, 502);
  }

  const { resumen, fallos, pendientes, raras, sinAviso } = resultado;
  console.info(lineaDelResumen(resumen));
  const cortar = (ids: string[]) => ids.slice(0, AVISOS.maxIdsEnLaAlerta);
  if (fallos.length > 0 || pendientes.length > 0 || !resumen.completo) {
    await alertar({
      nivel: "critico",
      asunto:
        "Avisos de renovación de UnTwice for Startups: algunos avisos de HOY no han salido (relanzar hoy; los ya enviados no se repiten)",
      detalle: {
        ruta: AVISOS.ruta,
        dia: resumen.dia,
        fallos: fallos.slice(0, AVISOS.maxIdsEnLaAlerta),
        pendientes: cortar(pendientes),
        completo: resumen.completo,
      },
    });
  }
  if (sinAviso.length > 0) {
    // Relanzar no lo arregla: hace falta que soporte escriba a la empresa (por eso no cambia el 200).
    await alertar({
      nivel: "critico",
      asunto:
        "Avisos de renovación de UnTwice for Startups: suscripciones que se cobrarán (o facturarán) SIN el aviso prometido (escribir a la empresa)",
      detalle: { ruta: AVISOS.ruta, dia: resumen.dia, suscripciones: sinAviso.slice(0, AVISOS.maxIdsEnLaAlerta) },
    });
  }
  if (raras.length > 0) {
    await alertar({
      nivel: "aviso",
      asunto: "Avisos de renovación de UnTwice for Startups: suscripciones del programa con un precio que no es Team anual (sin aviso)",
      detalle: { ruta: AVISOS.ruta, suscripciones: cortar(raras) },
    });
  }
  const parcial = fallos.length > 0 || pendientes.length > 0 || !resumen.completo;
  // EL LATIDO: solo una pasada de verdad (no en seco) y completa. Una parcial ya
  // tiene su alerta y su relanzamiento; si nadie la relanza, la falta de latido
  // lo dirá. Que no se guarde NO cambia la respuesta (los avisos ya salieron):
  // se registra y se avisa, y el vigilante verá el latido atrasado.
  if (!seco && !parcial) {
    try {
      await apuntarLatido(createAdminClient(), "startups_avisos", {
        dia: resumen.dia,
        enviados: resumen.enviados,
        yaEnviados: resumen.yaEnviados,
      });
    } catch (err) {
      const motivo = err instanceof Error ? err.message : String(err);
      console.error("[startups/avisos] no se pudo apuntar el latido:", motivo);
      await alertar({
        nivel: "aviso",
        asunto: "Avisos de renovación de UnTwice for Startups: la pasada fue bien pero su latido no se guardó (/api/health/config la verá atrasada)",
        detalle: { ruta: AVISOS.ruta, dia: resumen.dia, motivo },
        limite: { clave: "startups-avisos:latido" },
      });
    }
  }
  return json(resumen, parcial ? 207 : 200);
}

/** Cualquier otro método: no existe (un 405, o el 204 de OPTIONS, delataría la ruta). */
async function OTRO(): Promise<NextResponse> {
  return noExiste();
}
export { OTRO as POST, OTRO as PUT, OTRO as PATCH, OTRO as DELETE, OTRO as OPTIONS, OTRO as HEAD };
