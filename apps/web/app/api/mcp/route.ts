import { NextResponse } from "next/server";

import { noExiste, soloAcepta } from "@/lib/api/respuestas";
import { conectorAdmitidoEn } from "@/lib/mcp/host";
import { CABECERAS_COMUNES, TOPE_DEL_CUERPO, atenderPost } from "@/lib/mcp/protocolo";
import { RateLimiter, ipDe } from "@/lib/rate-limit";

/**
 * EL CONECTOR MCP PÚBLICO (fase 5A): https://mcp.untwice.com/mcp, que el
 * middleware reescribe aquí (lib/mcp/host.ts).
 *
 * Sin cuenta, sin cookie y sin datos de usuarios: tres herramientas de solo
 * lectura sobre datos públicos embebidos al construir (lib/mcp/herramientas.ts).
 * No lee la sesión, no abre Supabase, no llama a Stripe ni manda correos, y no
 * guarda nada: ni la petición ni su IP (el limitador la tiene en memoria
 * durante su ventana de un minuto, y nada más).
 *
 * Delante del protocolo (lib/mcp/protocolo.ts), tres cosas que solo puede hacer
 * la ruta:
 *  1. el host: en app.untwice.com, savings.bivelio.com y su copia de Vercel, el
 *     404 de la API, como si no existiera;
 *  2. el límite de peticiones por IP y global de la instancia (lib/rate-limit.ts,
 *     el cinturón; el airbag es una regla del Vercel Firewall);
 *  3. el tope del cuerpo, que se corta mientras se lee: un cuerpo enorme no
 *     llega entero a memoria.
 *
 * Solo acepta POST: GET y DELETE (el canal SSE y el cierre de sesión de las
 * versiones de legado) responden 405, como pide la especificación 2026-07-28
 * a un servidor sin canal GET ni sesiones.
 */

export const dynamic = "force-dynamic";

/**
 * El límite. Ventana de un minuto: 600 peticiones por IP y 3.000 en total por
 * instancia. Las llamadas de claude.ai llegan desde las IP de salida de
 * Anthropic, que comparten todos sus usuarios, y cada conexión gasta al menos
 * tres (initialize, initialized y tools/list): con 120 por IP bastaban unas 40
 * conexiones por minuto para dejar fuera a los demás. El límite de verdad es
 * una regla del Vercel Firewall; esto es el cinturón.
 */
const LIMITE = new RateLimiter(60_000, 600, 3_000);

const { noPermitido, opciones } = soloAcepta("POST");

type Lectura = { ok: true; texto: string } | { ok: false; motivo: "grande" | "utf8" };

/** Lee el cuerpo como UTF-8 con un tope en bytes, cortando en cuanto se pasa. */
async function leerAcotado(req: Request, tope: number): Promise<Lectura> {
  const declarado = Number(req.headers.get("content-length"));
  if (Number.isFinite(declarado) && declarado > tope) return { ok: false, motivo: "grande" };
  if (!req.body) return { ok: true, texto: "" };
  const lector = req.body.getReader();
  const trozos: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await lector.read();
    if (done) break;
    total += value.byteLength;
    if (total > tope) {
      await lector.cancel().catch(() => {});
      return { ok: false, motivo: "grande" };
    }
    trozos.push(value);
  }
  const todo = new Uint8Array(total);
  let i = 0;
  for (const t of trozos) {
    todo.set(t, i);
    i += t.byteLength;
  }
  try {
    return { ok: true, texto: new TextDecoder("utf-8", { fatal: true }).decode(todo) };
  } catch {
    return { ok: false, motivo: "utf8" };
  }
}

/** El origen de la URL y el de la cabecera `Host`: los dos cuentan como esta misma web. */
function origenesPropios(req: Request): string[] {
  const { origin, protocol } = new URL(req.url);
  const host = req.headers.get("host");
  return host ? [origin, `${protocol}//${host}`, `https://${host}`] : [origin];
}

const errorSinId = (estado: number, message: string, extra: Record<string, string> = {}) =>
  NextResponse.json({ jsonrpc: "2.0", error: { code: -32600, message } }, { status: estado, headers: { ...CABECERAS_COMUNES, ...extra } });

export async function POST(req: Request): Promise<Response> {
  if (!conectorAdmitidoEn(req.headers.get("host"))) return noExiste();
  const ip = ipDe(req);
  const permiso = LIMITE.permitir(ip);
  if (!permiso.ok) return errorSinId(429, "Too many requests. Try again in a minute.", { "Retry-After": "60" });

  const lectura = await leerAcotado(req, TOPE_DEL_CUERPO);
  if (!lectura.ok && lectura.motivo === "grande") return errorSinId(413, `The request body is larger than ${TOPE_DEL_CUERPO} bytes.`);
  if (!lectura.ok) return NextResponse.json({ jsonrpc: "2.0", error: { code: -32700, message: "Parse error: the body is not valid UTF-8." } }, { status: 400, headers: CABECERAS_COMUNES });

  const r = atenderPost({ cabeceras: req.headers, cuerpo: lectura.texto, origenesPropios: origenesPropios(req) });
  // Un lote cuenta por sus mensajes, no como una sola petición: el primero ya
  // está contado arriba. El que cruza el límite se responde; el siguiente, no.
  for (let i = 1; i < (r.mensajes ?? 1); i++) LIMITE.permitir(ip);
  return new Response(r.cuerpo, { status: r.estado, headers: r.cabeceras });
}

const soloPost = (req: Request) => (conectorAdmitidoEn(req.headers.get("host")) ? noPermitido() : Promise.resolve(noExiste()));

export const GET = soloPost;
export const PUT = soloPost;
export const PATCH = soloPost;
export const DELETE = soloPost;
export const OPTIONS = (req: Request) => (conectorAdmitidoEn(req.headers.get("host")) ? opciones() : Promise.resolve(noExiste()));
