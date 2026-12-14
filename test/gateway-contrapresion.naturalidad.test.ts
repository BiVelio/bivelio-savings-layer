import { connect } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";

import { arrancarGateway } from "../gateway/servidor.js";
import { reiniciarAvisos } from "../src/util/warn-once.js";
import { CUERPO, cerrarRecursos, dormir, hasta, servidor, type Recurso } from "./helpers/naturalidad.js";

/**
 * 1.2.9 · CONTRAPRESIÓN. `res.write()` ignoraba su valor de retorno: si el
 * cliente deja de leer y el proveedor sigue mandando, el gateway se tragaba la
 * respuesta ENTERA en memoria. Medido el 14-12-2026 con la 1.2.8 publicada: de
 * 37 MB a 519 MB de RSS en 8 s con 300 MB de SSE y un cliente parado.
 *
 * Aquí se mide lo mismo sin mirar el RSS (que en vitest es de todo el proceso):
 * cuánto consiguió ENTREGAR el proveedor falso mientras el cliente no leía. Con
 * contrapresión, lo que cabe en los búferes de dos sockets; sin ella, todo.
 */

let recursos: Recurso[] = [];
let warn: MockInstance;
beforeEach(() => {
  reiniciarAvisos();
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(async () => {
  warn.mockRestore();
  await cerrarRecursos(recursos);
  recursos = [];
});

const TOTAL = 80 * 1024 * 1024;
const TROZO = Buffer.alloc(64 * 1024, "x");

describe("1.2.9 · contrapresión: un cliente que no lee frena al proveedor, no llena la memoria del gateway", () => {
  it("⛔ con el cliente parado el gateway deja de leer del proveedor; cuando vuelve a leer, llega todo y entero", async () => {
    let entregado = 0;
    let terminado = false;
    const up = await servidor(recursos, (_req, res) => {
      res.writeHead(200, { "content-type": "application/octet-stream" });
      const empujar = (): void => {
        while (entregado < TOTAL) {
          entregado += TROZO.length;
          // El proveedor falso SÍ respeta la contrapresión: solo cuenta lo que su socket aceptó.
          if (!res.write(TROZO)) {
            res.once("drain", empujar);
            return;
          }
        }
        terminado = true;
        res.end();
      };
      empujar();
    });
    const gw = await arrancarGateway({ puerto: 0, upstream: `http://127.0.0.1:${up.puerto}`, log: () => {} });
    recursos.push(gw);

    // Un cliente crudo que pide y NO lee.
    let recibido = 0;
    const s = connect(gw.puerto, "127.0.0.1");
    s.on("error", () => {});
    s.on("data", (c: Buffer) => (recibido += c.length));
    await new Promise<void>((resolve) => s.once("connect", () => resolve()));
    s.pause();
    s.write(`POST /v1/cosa HTTP/1.1\r\nhost: 127.0.0.1\r\ncontent-type: application/json\r\ncontent-length: ${Buffer.byteLength(CUERPO)}\r\nconnection: close\r\n\r\n${CUERPO}`);

    // Tiempo de sobra para que, sin contrapresión, pasen los 80 MB (en local son cientos de MB/s).
    await dormir(1500);
    const conElClienteParado = entregado;
    // Lo que cabe en los búferes de los sockets del camino (unos pocos MB), no la respuesta entera.
    expect(conElClienteParado, `el proveedor entregó ${Math.round(conElClienteParado / 1048576)} MB con el cliente parado`).toBeLessThan(
      TOTAL / 2,
    );
    expect(terminado).toBe(false);

    // El cliente vuelve a leer: la respuesta sigue donde estaba y llega completa.
    s.resume();
    expect(await hasta(() => terminado && recibido >= TOTAL, 20_000)).toBe(true);
    expect(entregado).toBe(TOTAL);
    // El cuerpo llega con el encuadre «chunked»: como mínimo, todos los bytes.
    expect(recibido).toBeGreaterThanOrEqual(TOTAL);
    s.destroy();
  }, 40_000);

  it("si el cliente se va mientras el gateway espera a que lea, se aborta el proveedor y el gateway sigue sirviendo", async () => {
    let cerradoElUpstream = false;
    let entregado = 0;
    const up = await servidor(recursos, (req, res) => {
      if (req.url === "/v1/sana") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end('{"ok":true}');
        return;
      }
      res.writeHead(200, { "content-type": "application/octet-stream" });
      res.on("close", () => (cerradoElUpstream = true));
      const empujar = (): void => {
        while (entregado < TOTAL && !res.destroyed) {
          entregado += TROZO.length;
          if (!res.write(TROZO)) {
            res.once("drain", empujar);
            return;
          }
        }
      };
      empujar();
    });
    const lineas: string[] = [];
    const gw = await arrancarGateway({ puerto: 0, upstream: `http://127.0.0.1:${up.puerto}`, log: (l) => lineas.push(l) });
    recursos.push(gw);
    const s = connect(gw.puerto, "127.0.0.1");
    s.on("error", () => {});
    await new Promise<void>((resolve) => s.once("connect", () => resolve()));
    s.pause();
    s.write(`POST /v1/cosa HTTP/1.1\r\nhost: 127.0.0.1\r\ncontent-length: ${Buffer.byteLength(CUERPO)}\r\n\r\n${CUERPO}`);
    await dormir(600);
    s.destroy();
    expect(await hasta(() => cerradoElUpstream, 5000), "el upstream siguió abierto tras irse el cliente").toBe(true);
    expect(entregado).toBeLessThan(TOTAL);
    expect(await hasta(() => lineas.some((l) => l.includes("client aborted")), 3000)).toBe(true);
    const r = await fetch(`http://127.0.0.1:${gw.puerto}/v1/sana`);
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true });
  }, 20_000);
});
