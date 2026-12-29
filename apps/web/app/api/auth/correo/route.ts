import { NextResponse } from "next/server";

import {
  quienFirma,
  motivoParaNoMandar,
  elegirProducto,
  elegirMarca,
  idiomaDe,
  construirEnlace,
  enviosDe,
  sirveProducto,
  VAR_SECRETO_BASE_NUEVA,
  VAR_SIN_PRIVACY,
  type CargaHook,
  type EnvioAuth,
  type PapelEnvio,
} from "@/lib/correo/auth-hook";
import { componerCorreoAuth } from "@/lib/correo/auth-plantillas";
import { remitenteDe, responderA } from "@/lib/correo/remitente";
import { enPausa } from "@/lib/mudanza/pausa";
import { alertar } from "@/lib/observabilidad/alerta";
import { BASE } from "@/lib/supabase/env";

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
  if (!process.env.SUPABASE_SEND_EMAIL_HOOK_SECRET && !process.env[VAR_SECRETO_BASE_NUEVA]?.trim()) {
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
  // Con el secreto de la base vieja (el de siempre) o con el de la nueva, que va
  // en su propia variable (lib/correo/auth-hook.ts, `quienFirma`).
  const firmante = quienFirma(cuerpo, cabeceras);
  if (!firmante) {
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

  // La base nueva es solo de UnTwice: lo que firme nunca es de otro producto,
  // aunque su enlace no se reconozca (que en la vieja quiere decir GPOS).
  const producto = firmante === "nueva" ? "savings" : elegirProducto(datos.redirect_to || datos.site_url);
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
  const motivo = motivoParaNoMandar(producto, firmante, { base: BASE, pausa: enPausa() });
  if (motivo) {
    // Un aviso y no una crítica: durante la mudanza es lo esperado, y la persona
    // ve un error y puede repetirlo. El registro sale siempre: es como se cuentan
    // las altas que alguien intentó en la base que no toca (una pestaña abierta
    // antes del cambio). Sin destinatario ni token.
    await alertar({
      nivel: "aviso",
      asunto: `auth/correo: correo de UnTwice sin enviar (${motivo === "pausa" ? "escrituras en pausa" : "lo firma la base que no toca"})`,
      detalle: { accion, firmante, base: BASE, motivo },
      limite: { clave: `auth-correo:mudanza:${motivo}` },
    });
    // 422 y no 503: GoTrue reintenta por su cuenta un 503 y un 429.
    return NextResponse.json(
      {
        error:
          motivo === "pausa"
            ? "Brief maintenance: please try again in a few minutes."
            : "UnTwice accounts have moved. Reload the page and try again.",
        code: motivo === "pausa" ? "en_pausa" : "otra_base",
      },
      { status: 422 },
    );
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

  /**
   * UN correo por Resend. No lanza ni avisa: devuelve qué pasó, y quien la llama
   * decide qué se registra (nunca la dirección ni el token).
   */
  const mandar = async (envio: EnvioAuth): Promise<Resultado> => {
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
    // Solo en el cambio de correo. Lo ÚNICO que evita es que una REPETICIÓN de
    // la misma petición firmada (mismo webhook-id, dentro de los 5 minutos de
    // tolerancia de la firma) vuelva a mandar los correos. NO deduplica los
    // reintentos de GoTrue: cada intento lleva un webhook-id NUEVO (`msgID :=
    // uuid.Must(uuid.NewV4())` dentro del bucle `for i := range o.hookRetries`,
    // supabase/auth internal/hooks/hookshttp/hookshttp.go), y GoTrue solo
    // reintenta ante un error de red que no sea de plazo o un 429/503 con
    // retry-after, nunca ante nuestro 500. Las demás acciones mandan la petición
    // de siempre, tal cual.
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
      return res.ok ? { ok: true } : { ok: false, status: res.status };
    } catch (err) {
      return { ok: false, error: err };
    }
  };

  if (accion !== "email_change") {
    // Todas las demás acciones: UN correo, y un fallo se cuenta como siempre.
    const r = await mandar(envios[0]!);
    if (r.ok) return NextResponse.json({});
    if ("status" in r) {
      // Sin destinatario ni token en el log: basta el tipo y el estado para operar.
      console.error(`[auth/correo] Resend devolvió ${r.status} para ${accion} (${producto}/${idioma})`);
      // «Habrá que controlarlo» (dueño, 02-09, tras el día en que el límite de
      // 2 correos/hora dejó registros sin correo EN SILENCIO): un fallo de
      // envío es un cliente que no puede entrar — alerta, no solo log. Un 429
      // de Resend además huele a tope de plan: la alerta lo dice.
      //
      // CUALQUIER RESPUESTA DE ERROR DE RESEND ES CRÍTICA (15-12-2026), no solo
      // el 429: un 401/403 es la clave revocada o sin permiso, un 422 el
      // remitente o el dominio rotos, un 5xx Resend caído — en todos, NADIE de
      // GPOS, Privacy ni Savings recibe su correo de acceso. Antes eran «aviso»,
      // que no manda correo. Con límite por código: en una caída fallan todos
      // los envíos a la vez. OJO: la alerta crítica TAMBIÉN sale por Resend
      // (lib/observabilidad/alerta.ts); con la clave rota no llega, y por eso
      // el registro con la MARCA sale siempre.
      await alertar({
        nivel: "critico",
        asunto: `auth/correo: Resend devolvió ${r.status} (${accion})${motivoDeResend(r.status)}`,
        detalle: { accion, producto, idioma, status: r.status },
        limite: { clave: `auth-correo:${r.status}` },
      });
    } else {
      console.error("[auth/correo] envío falló:", r.error instanceof Error ? r.error.name : r.error);
      await alertar({
        nivel: "aviso",
        asunto: "auth/correo: envío a Resend falló (red/timeout)",
        detalle: { accion, producto, error: nombreDelError(r.error) },
      });
    }
    return NextResponse.json({ error: "Could not send the email." }, { status: 500 });
  }

  // EL CAMBIO DE CORREO: sus correos (uno o dos) salen A LA VEZ. GoTrue le da al
  // hook entero 5 s (defaultHTTPHookTimeout, hookshttp.go); uno detrás de otro,
  // dos envíos lentos se los comerían. Se intentan siempre todos —en el array y
  // en los logs, primero la dirección NUEVA— y si falla cualquiera, 500 como
  // siempre: GoTrue no guarda el cambio y descarta los dos tokens, así que el
  // correo que sí hubiera salido lleva un enlace que ya no vale, y la persona
  // vuelve a pedir el cambio entero.
  const resultados = await Promise.allSettled(envios.map((e) => mandar(e)));
  const enviados: PapelEnvio[] = [];
  const fallidos: ({ papel: PapelEnvio; status: number } | { papel: PapelEnvio; error: string })[] = [];
  resultados.forEach((r, i) => {
    const papel = envios[i]!.papel;
    if (r.status === "rejected") fallidos.push({ papel, error: nombreDelError(r.reason) });
    else if (r.value.ok) enviados.push(papel);
    else if ("status" in r.value) fallidos.push({ papel, status: r.value.status });
    else fallidos.push({ papel, error: nombreDelError(r.value.error) });
  });
  if (fallidos.length === 0) return NextResponse.json({});

  // Qué mitad falló y por qué; sin destinatario ni token.
  const queFallo = fallidos.map(
    (f) => `${accion}/${f.papel} (${"status" in f ? `Resend ${f.status}` : `red/timeout: ${f.error}`})`,
  );
  for (const q of queFallo) console.error(`[auth/correo] no salió ${q} (${producto}/${idioma})`);
  const conTope = fallidos.some((f) => "status" in f && f.status === 429);
  // Crítica si Resend RESPONDIÓ con error (cualquier código, como arriba); un
  // corte de red o un timeout solo, aviso: suele ser pasajero y el usuario reintenta.
  const codigos = fallidos.flatMap((f) => ("status" in f ? [f.status] : []));
  await alertar({
    nivel: codigos.length > 0 ? "critico" : "aviso",
    asunto: `auth/correo: el cambio de correo no salió entero — falló ${queFallo.join(" y ")}${conTope ? " — ¿tope del plan de Resend?" : ""}`,
    detalle: { accion, producto, idioma, fallidos, enviados },
    ...(codigos.length > 0 ? { limite: { clave: `auth-correo:${[...new Set(codigos)].sort().join(",")}` } } : {}),
  });
  return NextResponse.json({ error: "Could not send the email." }, { status: 500 });
}

/** Lo que devuelve un envío a Resend: bien, un estado HTTP de error, o la red caída. */
type Resultado = { ok: true } | { ok: false; status: number } | { ok: false; error: unknown };

/** Lo que probablemente significa cada código de Resend, para quien lee la alerta. */
function motivoDeResend(status: number): string {
  if (status === 429) return " — ¿tope del plan de Resend?";
  if (status === 401 || status === 403) return " — ¿RESEND_API_KEY revocada o sin permiso? Nadie recibe su correo de acceso";
  if (status === 422) return " — ¿remitente o dominio rechazados por Resend?";
  if (status >= 500) return " — ¿Resend caído?";
  return "";
}

/** Lo que se registra de un error: su nombre (TypeError, TimeoutError…), nunca su contenido entero. */
function nombreDelError(err: unknown): string {
  return err instanceof Error ? err.name : String(err);
}
