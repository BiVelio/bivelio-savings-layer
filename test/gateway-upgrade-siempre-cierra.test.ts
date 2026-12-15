import { connect } from "node:net";
import { afterEach, describe, expect, it } from "vitest";

import { arrancarGateway, type GatewayArrancado } from "../gateway/servidor.js";

/**
 * GW-5 (auditoría del 15-12-2026) · un upgrade a WebSocket con la ruta `//`
 * lanzaba al leer la ruta para el log, antes de cerrar: el cliente no recibía
 * nada y la conexión se quedaba abierta para siempre (CLOSE_WAIT).
 */
let gw: GatewayArrancado | null = null;
afterEach(async () => {
  await gw?.cerrar();
  gw = null;
});

/** Manda el handshake y espera a que el SERVIDOR cierre; sin cierre, rechaza. */
function handshake(puerto: number, objetivo: string): Promise<string> {
  return new Promise((resolve, reject) => {
    let recibido = "";
    const tope = setTimeout(() => {
      s.destroy();
      reject(new Error(`el servidor no cerró la conexión; recibido: ${JSON.stringify(recibido)}`));
    }, 3_000);
    const s = connect({ host: "127.0.0.1", port: puerto, allowHalfOpen: true }, () => {
      s.write(`GET ${objetivo} HTTP/1.1\r\nhost: 127.0.0.1\r\nconnection: Upgrade\r\nupgrade: websocket\r\n\r\n`);
    });
    s.on("data", (d) => (recibido += String(d)));
    s.on("end", () => {
      clearTimeout(tope);
      s.destroy();
      resolve(recibido);
    });
    s.on("error", reject);
  });
}

describe("el upgrade a WebSocket siempre responde 426 y cierra", () => {
  // Sin el arreglo, la excepción del manejador sale del proceso: aquí se recoge para que el fallo sea el del test.
  it.each(["//", "///", "http://", "//[", "/v1/responses"])("⛔ GET %s", async (objetivo) => {
    const escapadas: unknown[] = [];
    const previos = process.listeners("uncaughtException");
    process.removeAllListeners("uncaughtException");
    process.on("uncaughtException", (e) => escapadas.push(e));
    try {
      const log: string[] = [];
      gw = await arrancarGateway({ puerto: 0, upstream: "http://127.0.0.1:9", log: (l) => log.push(l) });
      expect(await handshake(gw.puerto, objetivo)).toMatch(/^HTTP\/1\.1 426 Upgrade Required\r\n/);
      expect(log.some((l) => l.includes("→ 426"))).toBe(true);
      expect(escapadas).toEqual([]);
    } finally {
      process.removeAllListeners("uncaughtException");
      for (const p of previos) process.on("uncaughtException", p);
    }
  });

  it("⛔ si el log falla, la conexión se cierra igual", async () => {
    const previos = process.listeners("uncaughtException");
    process.removeAllListeners("uncaughtException");
    process.on("uncaughtException", () => {});
    try {
      gw = await arrancarGateway({
        puerto: 0,
        upstream: "http://127.0.0.1:9",
        log: (l) => {
          if (l.includes("426")) throw new Error("EPIPE");
        },
      });
      expect(await handshake(gw.puerto, "/v1/responses")).toContain("426");
    } finally {
      process.removeAllListeners("uncaughtException");
      for (const p of previos) process.on("uncaughtException", p);
    }
  });
});
