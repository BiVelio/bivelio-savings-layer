import { NextResponse } from "next/server";

import {
  verificarFirma,
  elegirProducto,
  elegirMarca,
  idiomaDe,
  construirEnlace,
  enviosDe,
  sirveProducto,
  VAR_SIN_PRIVACY,
  type CargaHook,
} from "@/lib/correo/auth-hook";
import { componerCorreoAuth } from "@/lib/correo/auth-plantillas";
import { remitenteDe, responderA } from "@/lib/correo/remitente";
import { alertar } from "@/lib/observabilidad/alerta";

/**
 * EL DESTINO DEL «SEND EMAIL HOOK» DE SUPABASE. Cuando el hook está activado en
 * el proyecto compartido, TODOS los correos de auth de la plataforma (altas,
 * recuperaciones, magic links… de GPOS, privacy y savings) pasan por aquí:
 * Supabase ya no manda nada por su cuenta. Los de privacy se pueden cortar con
 * `BVSALA_CORREO_SIN_PRIVACY=1` (lib/correo/auth-hook.ts), apagado por defecto.
 *
 * FAIL-CLOSED, y es deliberado: si esta ruta no puede mandar el correo,
 * devuelve error y GoTrue le enseña un error a quien se estaba registrando —
 * que puede reintentar. La alternativa (200 sin haber enviado) deja a esa
 * persona esperando para siempre un correo que no existe, que es exactamente
 * la clase de silencio que este producto no se permite.
 *
 * SEGURIDAD. La firma Standard Webhooks con el secreto compartido es la única
 * autenticación, y se verifica ANTES de leer nada del cuerpo. Sin firma válida
 * esta ruta no revela ni que existe una cuenta: 401 seco. El token_hash que
 * llega JAMÁS se registra (un log con token_hash es una cuenta ajena abierta).
 *
 * UN CORREO, O DOS. Casi siempre sale uno, a `user.email`. El cambio de correo
 * (email_change) va a la dirección NUEVA, y con «Secure email change» también a
 * la actual, cada uno con su enlace: quién recibe qué lo decide enviosDe
 * (lib/correo/auth-hook.ts), que explica por qué los nombres de los campos del
 * hook engañan.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request): Promise<NextResponse> {
  const secreto = process.env.SUPABASE_SEND_EMAIL_HOOK_SECRET;
  if (!secreto) {
    // Sin secreto configurado el hook no debe estar activado; si lo está, mejor
    // un 501 ruidoso que un 401 que parezca un ataque.
    return NextResponse.json({ error: "Hook not configured." }, { status: 501 });
  }

  const cuerpo = await req.text();
  const cabeceras = {
    id: req.headers.get("webhook-id"),
    timestamp: req.headers.get("webhook-timestamp"),
    signature: req.headers.get("webhook-signature"),
  };
  // VARIOS SECRETOS separados por espacios: para cambiar el secreto del hook
  // con el viejo y el nuevo puestos a la vez un rato (o, si algún día hiciera
  // falta, para que dos proyectos de Supabase llamen a esta ruta a la vez).
  // Con UNO (hoy) se usa tal cual, exactamente como antes. Ver
  // docs/RUNBOOK-INDEPENDENCIA-DE-PRIVACY.md.
  const partes = secreto.split(/\s+/).filter(Boolean);
  const secretos = partes.length > 1 ? partes : [secreto];
  if (!secretos.some((s) => verificarFirma(cuerpo, cabeceras, s).ok)) {
    return NextResponse.json({ error: "Invalid signature." }, { status: 401 });
  }

  let carga: CargaHook = {};
  try {
    carga = JSON.parse(cuerpo) as CargaHook;
  } catch {
    return NextResponse.json({ error: "Invalid payload." }, { status: 400 });
  }

  const datos = carga.email_data ?? {};
  const accion = datos.email_action_type ?? "";
  // A quién va cada correo. Sin destinatario no sale nada: un email_change sin
  // `user.new_email` NUNCA cae en `user.email` (ver enviosDe).
  const envios = accion ? enviosDe(carga) : [];
  if (envios.length === 0) {
    if (accion === "email_change") {
      // Sin dirección ni token en el log.
      console.error("[auth/correo] email_change sin destinatario (user.new_email, o user.email con Secure email change): no se envía nada");
    }
    return NextResponse.json({ error: "Invalid payload." }, { status: 400 });
  }

  const producto = elegirProducto(datos.redirect_to || datos.site_url);
  if (!sirveProducto(producto)) {
    // Con el interruptor encendido, Privacy ya debería mandar sus propios
    // correos. Si llega uno aquí, alguien de Privacy se queda sin su correo: se
    // dice alto, y GoTrue le enseña un error a esa persona (que puede
    // reintentar) en vez de un silencio. Sin destinatario ni token en el log.
    console.error(`[auth/correo] correo de ${producto} con ${VAR_SIN_PRIVACY}=1: no se envía (${accion})`);
    await alertar({
      nivel: "critico",
      asunto: `auth/correo: llegó un correo de Privacy con ${VAR_SIN_PRIVACY}=1 — Privacy sigue usando este hook`,
      detalle: { accion, producto },
    });
    return NextResponse.json({ error: "This hook no longer sends email for this product." }, { status: 422 });
  }
  // Privacy o BiVelio Shield: el nombre del dominio al que lleva el enlace.
  const marca = elegirMarca(producto, datos.redirect_to);
  const idioma = idiomaDe(datos.redirect_to);

  const clave = process.env.RESEND_API_KEY;
  if (!clave) {
    console.error("[auth/correo] RESEND_API_KEY ausente: no se puede mandar el correo de", accion);
    // Sin proveedor de correo NADIE puede registrarse ni recuperar contraseña:
    // eso es crítico y tiene que sonar, no dormir en un log.
    await alertar({ nivel: "critico", asunto: "auth/correo sin RESEND_API_KEY: correos de auth caídos", detalle: { accion, producto } });
    return NextResponse.json({ error: "Email provider not configured." }, { status: 500 });
  }

  // En el orden de enviosDe: en un cambio de correo, primero la dirección NUEVA.
  // Si uno falla, 500 como siempre: GoTrue no guarda el cambio y descarta los
  // dos tokens, así que el correo que ya hubiera salido lleva un enlace que ya no
  // vale, y la persona vuelve a pedir el cambio entero.
  for (const [i, envio] of envios.entries()) {
    // Lo que sale en logs y alertas: la acción, y en un cambio de correo qué
    // mitad (`email_change/nuevo`). Nunca la dirección ni el token.
    const tipo = envio.papel === "unico" ? accion : `${accion}/${envio.papel}`;
    const deCambio = envio.papel === "unico" ? {} : { papel: envio.papel, yaEnviados: i };
    // Con token_hash hay enlace; sin él (reauthentication) se muestra el código.
    const enlace = envio.tokenHash
      ? construirEnlace(producto, datos.redirect_to, envio.tokenHash, accion)
      : "";

    const { asunto, html, texto } = componerCorreoAuth({
      producto,
      marca,
      accion,
      idioma,
      enlace,
      codigo: enlace ? undefined : envio.codigo,
      destinatario: envio.destinatario,
    });

    const cabecerasResend: Record<string, string> = { authorization: `Bearer ${clave}`, "content-type": "application/json" };
    // Solo en el cambio de correo, que manda DOS: si GoTrue reintenta la misma
    // llamada (mismo webhook-id, ya verificado con la firma), Resend no repite el
    // que ya salió. Las demás acciones mandan la petición de siempre, tal cual.
    if (accion === "email_change" && cabeceras.id) {
      cabecerasResend["Idempotency-Key"] = `${cabeceras.id}:${envio.papel}`;
    }

    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: cabecerasResend,
        body: JSON.stringify({
          from: remitenteDe(producto),
          reply_to: responderA(),
          to: [envio.destinatario],
          subject: asunto,
          html,
          text: texto,
        }),
        signal: AbortSignal.timeout(8_000),
      });
      if (!res.ok) {
        // Sin destinatario ni token en el log: basta el tipo y el estado para operar.
        console.error(`[auth/correo] Resend devolvió ${res.status} para ${tipo} (${producto}/${idioma})`);
        // «Habrá que controlarlo» (dueño, 02-09, tras el día en que el límite de
        // 2 correos/hora dejó registros sin correo EN SILENCIO): un fallo de
        // envío es un cliente que no puede entrar — alerta, no solo log. Un 429
        // de Resend además huele a tope de plan: la alerta lo dice.
        await alertar({
          nivel: res.status === 429 ? "critico" : "aviso",
          asunto: `auth/correo: Resend devolvió ${res.status} (${tipo})${res.status === 429 ? " — ¿tope del plan de Resend?" : ""}`,
          detalle: { accion, producto, idioma, status: res.status, ...deCambio },
        });
        return NextResponse.json({ error: "Could not send the email." }, { status: 500 });
      }
    } catch (err) {
      console.error("[auth/correo] envío falló:", err instanceof Error ? err.name : err);
      await alertar({
        nivel: "aviso",
        asunto: "auth/correo: envío a Resend falló (red/timeout)",
        detalle: { accion, producto, error: err instanceof Error ? err.name : String(err), ...deCambio },
      });
      return NextResponse.json({ error: "Could not send the email." }, { status: 500 });
    }
  }

  return NextResponse.json({});
}
