import { createServer, request as peticionHttp, type IncomingMessage, type Server, type ServerResponse } from "node:http";

import type { GatewayArrancado } from "../../gateway/servidor.js";

/**
 * Utilidades de las pruebas de la 1.2.9 («trabajar con naturalidad», incidente
 * del 14-12-2026): proveedores falsos en local y un cliente HTTP crudo que
 * distingue «llegaron las cabeceras» de «llegó el cuerpo». Ninguna llama a un
 * proveedor real.
 */

export type Recurso = Server | GatewayArrancado | { cerrar: () => Promise<void> | void };

export async function cerrarRecursos(recursos: Recurso[]): Promise<void> {
  for (const r of recursos.reverse()) {
    if ("cerrar" in r) await r.cerrar();
    else {
      r.closeAllConnections();
      await new Promise((res) => r.close(res));
    }
  }
}

export const ev = (tipo: string, datos: Record<string, unknown> = {}): string =>
  `event: ${tipo}\ndata: ${JSON.stringify({ type: tipo, ...datos })}\n\n`;

export const MODELO = "claude-sonnet-4-6";
export const USO_INICIAL = { input_tokens: 12, output_tokens: 1 };
export const USO_FINAL = { input_tokens: 12, output_tokens: 7 };

export const INICIO_SSE =
  ev("message_start", { message: { id: "msg_naturalidad", type: "message", role: "assistant", model: MODELO, content: [], usage: USO_INICIAL } }) +
  ev("content_block_start", { index: 0, content_block: { type: "text", text: "" } });
export const DELTA = (texto: string): string => ev("content_block_delta", { index: 0, delta: { type: "text_delta", text: texto } });
export const DELTA_FINAL = ev("content_block_stop", { index: 0 }) + ev("message_delta", { delta: { stop_reason: "end_turn" }, usage: USO_FINAL });
export const CIERRE = ev("message_stop");
export const SSE_COMPLETO = INICIO_SSE + DELTA("hola") + DELTA_FINAL + CIERRE;

export const CUERPO = JSON.stringify({ model: MODELO, max_tokens: 50, stream: true, messages: [{ role: "user", content: "hola" }] });

/** Un servidor HTTP en un puerto libre (o en `puerto`), apuntado para cerrarse. */
export function servidor(
  recursos: Recurso[],
  manejar: (req: IncomingMessage, res: ServerResponse, cuerpo: Buffer) => void | Promise<void>,
  puerto = 0,
): Promise<{ puerto: number; server: Server }> {
  return new Promise((resolve, reject) => {
    const s = createServer((req, res) => {
      const trozos: Buffer[] = [];
      req.on("data", (c: Buffer) => trozos.push(c));
      req.on("end", () => void manejar(req, res, Buffer.concat(trozos)));
      req.on("error", () => {});
      res.on("error", () => {});
    });
    s.keepAliveTimeout = 0;
    s.once("error", reject);
    recursos.push(s);
    s.listen(puerto, "127.0.0.1", () => resolve({ puerto: (s.address() as { port: number }).port, server: s }));
  });
}

export const dormir = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export interface Recibido {
  estado: number | null;
  cabeceras: Record<string, string | string[] | undefined>;
  /** Milisegundos desde el envío hasta que llegaron las cabeceras (null si no llegaron). */
  msCabeceras: number | null;
  ms: number;
  cuerpo: string;
  /** "end" = respuesta completa; "corte" = la conexión se rompió a medias; "error:…" = ni cabeceras. */
  fin: string;
}

/** Un POST crudo (sin fetch): cuándo llegan las cabeceras, y si el cuerpo acabó o se cortó. */
export function pedir(
  puerto: number,
  opts: { ruta?: string; cabeceras?: Record<string, string>; cuerpo?: string; cancelarMs?: number; metodo?: string } = {},
): Promise<Recibido> {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const cuerpo = opts.cuerpo ?? CUERPO;
    const r: Recibido = { estado: null, cabeceras: {}, msCabeceras: null, ms: 0, cuerpo: "", fin: "" };
    let hecho = false;
    const acabar = (fin: string): void => {
      if (hecho) return;
      hecho = true;
      r.fin = fin;
      r.ms = Date.now() - t0;
      resolve(r);
    };
    const req = peticionHttp(
      {
        host: "127.0.0.1",
        port: puerto,
        path: opts.ruta ?? "/v1/messages",
        method: opts.metodo ?? "POST",
        agent: false,
        headers: { "content-type": "application/json", "content-length": Buffer.byteLength(cuerpo), ...opts.cabeceras },
      },
      (res) => {
        r.estado = res.statusCode ?? null;
        r.cabeceras = res.headers;
        r.msCabeceras = Date.now() - t0;
        res.on("data", (c: Buffer) => (r.cuerpo += c.toString("utf8")));
        res.on("end", () => acabar("end"));
        res.on("error", () => acabar("corte"));
        res.on("close", () => acabar(res.complete ? "end" : "corte"));
      },
    );
    req.on("error", (e) => acabar(`error:${(e as NodeJS.ErrnoException).code ?? e.message}`));
    if (opts.cancelarMs !== undefined) setTimeout(() => req.destroy(), opts.cancelarMs);
    req.end(cuerpo);
  });
}

/** Espera (con tope) a que `cond` sea verdad; devuelve si lo fue. */
export async function hasta(cond: () => boolean, ms = 3000): Promise<boolean> {
  const fin = Date.now() + ms;
  while (Date.now() < fin) {
    if (cond()) return true;
    await dormir(15);
  }
  return cond();
}
