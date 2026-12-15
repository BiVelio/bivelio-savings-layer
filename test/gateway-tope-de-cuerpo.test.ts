import { createServer, request, type Server } from "node:http";
import { connect, type AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { arrancarGateway, leerTopeDeCuerpo, type GatewayArrancado } from "../gateway/servidor.js";

/**
 * GW-4 (auditoría del 15-12-2026) · el gateway juntaba el cuerpo entero de la
 * petición sin límite. Ahora hay un tope, responde 413 en la forma del proveedor
 * y DEJA DE LEER. Por defecto está por encima de lo más grande que acepta un
 * proveedor, así que aquí se prueba con uno pequeño.
 */
const MB = 1_048_576;
let llegaron: number[] = [];
let proveedor: Server;
let gw: GatewayArrancado;
let log: string[] = [];

beforeEach(async () => {
  llegaron = [];
  log = [];
  proveedor = createServer((req, res) => {
    let n = 0;
    req.on("data", (c: Buffer) => (n += c.length));
    req.on("end", () => {
      llegaron.push(n);
      res.writeHead(200, { "content-type": "application/json" });
      res.end("{}");
    });
  });
  await new Promise<void>((r) => proveedor.listen(0, "127.0.0.1", r));
});
afterEach(async () => {
  await gw.cerrar();
  await new Promise((r) => proveedor.close(r));
});

async function montar(topeDeCuerpo?: number): Promise<void> {
  gw = await arrancarGateway({
    puerto: 0,
    upstream: `http://127.0.0.1:${(proveedor.address() as AddressInfo).port}`,
    log: (l) => log.push(l),
    ...(topeDeCuerpo !== undefined ? { topeDeCuerpo } : {}),
  });
}

const enviar = (ruta: string, bytes: number, extra: Record<string, string> = {}): Promise<Response> =>
  fetch(`http://127.0.0.1:${gw.puerto}${ruta}`, { method: "POST", body: Buffer.alloc(bytes, "a"), headers: { "content-type": "application/json", ...extra } });

describe("un cuerpo por encima del tope", () => {
  it.each([
    ["/v1/messages", { type: "error", error: { type: "request_too_large" } }],
    ["/v1/chat/completions", { error: { type: "invalid_request_error", code: "bvsala_gateway_body_too_large" } }],
    ["/v1beta/models/gemini-3.8-flash:generateContent", { error: { code: 413, status: "INVALID_ARGUMENT" } }],
  ])("⛔ %s: 413 en la forma del proveedor, con el motivo, y nada llega al proveedor", async (ruta, forma) => {
    await montar(1 * MB);
    const r = await enviar(ruta, 3 * MB);
    expect(r.status).toBe(413);
    const cuerpo = (await r.json()) as { error: { message: string } };
    expect(cuerpo).toMatchObject(forma);
    expect(cuerpo.error.message).toContain("larger than 1 MB");
    expect(cuerpo.error.message).toContain("BVSALA_GATEWAY_MAX_BODY_MB");
    expect(llegaron).toEqual([]);
    expect(log.filter((l) => l.includes("→ 413"))).toHaveLength(1);
  });

  it("⛔ sin content-length (chunked, sin fin): deja de leer y cierra, aunque el cliente siga mandando", async () => {
    await montar(1 * MB);
    const r = await new Promise<{ recibido: string; enviado: number }>((resolve, reject) => {
      let recibido = "";
      const s = connect({ host: "127.0.0.1", port: gw.puerto }, () => {
        s.write("POST /v1/messages HTTP/1.1\r\nhost: 127.0.0.1\r\ntransfer-encoding: chunked\r\n\r\n");
        const trozo = Buffer.concat([Buffer.from("10000\r\n"), Buffer.alloc(65_536, "a"), Buffer.from("\r\n")]);
        const seguir = (): void => {
          while (!s.destroyed && s.write(trozo));
          if (!s.destroyed) s.once("drain", seguir);
        };
        seguir();
      });
      s.on("data", (d) => (recibido += String(d)));
      s.on("error", () => {}); // el RST del cierre
      s.on("close", () => resolve({ recibido, enviado: s.bytesWritten - s.writableLength }));
      setTimeout(() => reject(new Error("el gateway sigue leyendo")), 10_000).unref();
    });
    expect(r.recibido).toMatch(/^HTTP\/1\.1 413 /);
    // 1 MB leído más lo que cabe en los búferes del sistema: ni de lejos «todo lo que le manden».
    expect(r.enviado).toBeLessThan(16 * MB);
  });

  it("⛔ con un content-length que ya lo dice, no lee ni un byte del cuerpo", async () => {
    await montar(1 * MB);
    const status = await new Promise<number>((resolve, reject) => {
      const req = request(
        { host: "127.0.0.1", port: gw.puerto, path: "/v1/messages", method: "POST", headers: { "content-length": String(3 * MB) } },
        (res) => {
          resolve(res.statusCode ?? 0);
          req.destroy();
        },
      );
      req.on("error", reject);
      req.flushHeaders(); // el cuerpo no se manda nunca: si el gateway lo esperase, esto no acabaría
    });
    expect(status).toBe(413);
  });

  it("el informe local de esa petición se cierra con su motivo, y el gateway sigue sirviendo", async () => {
    await montar(1 * MB);
    const r = await enviar("/v1/messages", 3 * MB, { "x-bvsala-report": "1" });
    const id = r.headers.get("x-bvsala-request-id");
    const informe = (await (await fetch(`http://127.0.0.1:${gw.puerto}/_bvsala/v1/reports/${id}`)).json()) as { status: string; reason: string };
    expect(informe).toMatchObject({ status: "not_metered", reason: "the request body is larger than the gateway's limit (1 MB)" });
    expect((await enviar("/v1/messages", 10)).status).toBe(200);
  });
});

describe("lo que cabe pasa como siempre", () => {
  it("justo en el tope, entero", async () => {
    await montar(1 * MB);
    expect((await enviar("/v1/messages", 1 * MB)).status).toBe(200);
    expect(llegaron).toEqual([1 * MB]);
  });

  it("0 quita el límite, y el de por defecto deja pasar un cuerpo grande", async () => {
    await montar(0);
    expect((await enviar("/v1/files", 8 * MB)).status).toBe(200);
    await gw.cerrar();
    await montar();
    expect((await enviar("/v1/files", 130 * MB)).status).toBe(200); // Messages admite 128 MB
    expect(llegaron).toEqual([8 * MB, 130 * MB]);
  });
});

describe("BVSALA_GATEWAY_MAX_BODY_MB", () => {
  it("el de por defecto cubre los 2 GB por fichero de Gemini; enteros y 0 valen; lo demás es un error que lo dice", () => {
    const porDefecto = leerTopeDeCuerpo(undefined);
    expect(porDefecto.ok && porDefecto.bytes).toBeGreaterThan(2 * 1024 * MB);
    expect(leerTopeDeCuerpo(" ")).toEqual(porDefecto);
    expect(leerTopeDeCuerpo("64")).toEqual({ ok: true, bytes: 64 * MB });
    expect(leerTopeDeCuerpo("0")).toEqual({ ok: true, bytes: 0 });
    for (const malo of ["64MB", "-1", "1.5", "no"]) {
      const r = leerTopeDeCuerpo(malo);
      expect(r.ok === false && r.error, malo).toContain("BVSALA_GATEWAY_MAX_BODY_MB must be a whole number of megabytes");
    }
  });
});
