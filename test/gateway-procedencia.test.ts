import { createServer, request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { arrancarGateway, type GatewayArrancado } from "../gateway/servidor.js";

/**
 * GW-2 (auditoría del 15-12-2026) · una página web que el usuario visita no
 * usa su gateway sin una clave, y quien lo usa hoy no nota nada. Hasta la 1.2.10 un
 * POST text/plain con Host y Origin de evil.example llegaba al proveedor.
 *
 * El proveedor es un servidor de verdad en 127.0.0.1 que apunta lo que recibe:
 * lo que se afirma es qué LLEGÓ, no qué devolvió una función.
 */
let recibidas: string[] = [];
let proveedor: Server;
let gateways: GatewayArrancado[] = [];

beforeEach(async () => {
  recibidas = [];
  proveedor = createServer((req, res) => {
    req.resume();
    recibidas.push(`${req.method} ${req.url}`);
    res.writeHead(200, { "content-type": "application/json", "access-control-allow-origin": "*" });
    res.end(req.method === "HEAD" ? undefined : "{}");
  });
  await new Promise<void>((r) => proveedor.listen(0, "127.0.0.1", r));
});
afterEach(async () => {
  for (const g of gateways) await g.cerrar();
  gateways = [];
  await new Promise((r) => proveedor.close(r));
});

const log: string[] = [];
async function montar(extra: { cualquierOrigen?: boolean } = {}): Promise<GatewayArrancado> {
  log.length = 0;
  const gw = await arrancarGateway({
    puerto: 0,
    upstream: `http://127.0.0.1:${(proveedor.address() as AddressInfo).port}`,
    log: (l) => log.push(l),
    ...extra,
  });
  gateways.push(gw);
  return gw;
}

function pedir(puerto: number, cabeceras: Record<string, string>, metodo = "POST", ruta = "/v1/chat/completions"): Promise<{ status: number; cuerpo: string; cors: unknown }> {
  return new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port: puerto, path: ruta, method: metodo, headers: cabeceras }, (res) => {
      let cuerpo = "";
      res.on("data", (c) => (cuerpo += String(c)));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, cuerpo, cors: res.headers["access-control-allow-origin"] }));
    });
    req.on("error", reject);
    req.end(metodo === "POST" ? JSON.stringify({ model: "llama3", messages: [] }) : undefined);
  });
}

const CLAVE = { authorization: "Bearer clave-inventada" };
const SIMPLE = { "content-type": "text/plain" };

describe("una web ajena recibe un 403 y nada llega al proveedor", () => {
  it.each<[string, Record<string, string>, string?]>([
    ["el caso de la auditoría: text/plain con Host y Origin ajenos", { ...SIMPLE, host: "evil.example:8402", origin: "http://evil.example:8402" }],
    ["un POST simple desde otra web", { ...SIMPLE, origin: "https://evil.example", "sec-fetch-site": "cross-site" }],
    ["la misma, con un navegador que no manda Sec-Fetch-Site", { ...SIMPLE, origin: "https://evil.example" }],
    ["desde un iframe aislado, que no da su dirección", { ...SIMPLE, origin: "null", "sec-fetch-site": "cross-site" }],
    ["una web servida en una IP pública", { ...SIMPLE, origin: "http://203.0.113.7" }],
    ["un GET sin Origin (una imagen)", { "sec-fetch-site": "cross-site", "sec-fetch-mode": "no-cors", "sec-fetch-dest": "image" }, "GET"],
    ["un formulario o un sendBeacon de un navegador que callara el Origin", { ...SIMPLE, "sec-fetch-site": "cross-site", "sec-fetch-mode": "no-cors", "sec-fetch-dest": "empty" }],
    ["un GET a un nombre público que resuelve a 127.0.0.1", { host: "evil.example" }, "GET"],
    ["un POST de un navegador a un nombre público, sin Origin", { ...SIMPLE, host: "evil.example", "sec-fetch-site": "same-origin" }],
    ["el permiso previo (OPTIONS) de una web que no trae clave", { origin: "https://evil.example", "access-control-request-headers": "content-type" }, "OPTIONS"],
    // Con rebinding el navegador cree estar en casa y no pide permiso: la clave puede ser inventada.
    ["rebinding con una clave inventada", { ...CLAVE, host: "evil.example:8402", origin: "http://evil.example:8402" }],
    ["rebinding con dos subdominios: la página en uno, el gateway en el otro", { ...CLAVE, host: "b.evil.example:8402", origin: "http://a.evil.example:8402" }],
    ["lo mismo con puntos finales y mayúsculas", { ...CLAVE, host: "B.evil.example.:8402", origin: "HTTP://a.evil.example" }],
    ["un sendBeacon de Safari desde un fichero abierto del disco", { ...SIMPLE, origin: "file://", "sec-fetch-site": "cross-site", "sec-fetch-mode": "no-cors" }],
    ["rebinding con una clave inventada y el Origin callado", { ...CLAVE, host: "evil.example:8402", origin: "null" }],
  ])("⛔ %s", async (_, cabeceras, metodo) => {
    const gw = await montar();
    const r = await pedir(gw.puerto, cabeceras, metodo);
    expect(r.status).toBe(403);
    expect(r.cors).toBeUndefined();
    expect(recibidas).toEqual([]);
  });

  it("⛔ el 403 va en una línea, en la forma del proveedor, y dice qué pasó y cómo permitirlo; el log también", async () => {
    const gw = await montar();
    const cabeceras = { ...SIMPLE, origin: "https://evil.example" };
    const openai = JSON.parse((await pedir(gw.puerto, cabeceras)).cuerpo) as { error: { message: string; code: string } };
    expect(openai.error.code).toBe("bvsala_gateway_forbidden");
    expect(openai.error.message).toBe(
      "bvsala gateway: refused, because this request comes from the web page https://evil.example. Nothing was sent to the provider. " +
        "If that is you, restart the gateway with BVSALA_GATEWAY_ALLOW_ANY_ORIGIN=1.",
    );
    const anthropic = JSON.parse((await pedir(gw.puerto, cabeceras, "POST", "/v1/messages")).cuerpo) as { type: string; error: { type: string } };
    expect(anthropic).toMatchObject({ type: "error", error: { type: "permission_error" } });
    const gemini = JSON.parse((await pedir(gw.puerto, cabeceras, "POST", "/v1beta/models/gemini-3.8-flash:generateContent")).cuerpo) as unknown;
    expect(gemini).toMatchObject({ error: { code: 403, status: "PERMISSION_DENIED" } });
    expect(log.some((l) => l.includes("→ 403") && l.includes("https://evil.example") && l.includes("BVSALA_GATEWAY_ALLOW_ANY_ORIGIN=1"))).toBe(true);
  });

  it("⛔ rebinding desde una página https a la que el usuario abrió su red local: el Host trae el puerto del gateway", async () => {
    const gw = await montar();
    const r = await pedir(gw.puerto, { ...CLAVE, host: `b.evil.example:${gw.puerto}`, origin: "https://a.evil.example" });
    expect(r.status).toBe(403);
    expect(recibidas).toEqual([]);
  });

  it("BVSALA_GATEWAY_ALLOW_ANY_ORIGIN=1 lo permite todo, como hasta la 1.2.10", async () => {
    const gw = await montar({ cualquierOrigen: true });
    expect((await pedir(gw.puerto, { ...SIMPLE, host: "evil.example:8402", origin: "http://evil.example:8402" })).status).toBe(200);
  });
});

describe("quien usa el gateway hoy no nota nada: todo esto sigue llegando al proveedor", () => {
  it.each<[string, Record<string, string>, string?]>([
    ["un SDK o un terminal (sin Origin)", { "content-type": "application/json" }],
    ["el fetch de Node, que manda sec-fetch-mode", { "sec-fetch-mode": "cors", "accept-language": "*" }],
    ["localhost como Host", { host: "localhost:8402" }],
    // Contenedores y red propia: nadie de fuera puede dar esos nombres.
    ["Docker Desktop", { host: "host.docker.internal:8402" }],
    ["Podman", { host: "host.containers.internal:8402" }],
    ["el nombre de un servicio de compose", { host: "bvsala_gateway:8402" }],
    ["una IP de la red local", { host: "192.168.1.20:8402" }],
    ["una IP pública a propósito", { host: "203.0.113.7:8402" }],
    ["IPv6", { host: "[::1]:8402" }],
    ["el nombre del Mac en la red", { host: "mac-mini.local:8402" }],
    // Túneles y proxies inversos con nombre público: traen la clave del proveedor.
    ["Cursor por un túnel", { ...CLAVE, host: "abc123.ngrok-free.app" }],
    ["Claude Code por un proxy inverso", { "x-api-key": "clave-inventada", host: "gateway.miempresa.example" }],
    ["un cliente de Ollama por Tailscale, sin clave", { "content-type": "application/json", host: "mac.tail1.ts.net" }],
    ["el fetch de Node por un túnel, con la clave en la URL", { "sec-fetch-mode": "cors", host: "abc123.ngrok-free.app" }],
    ["la sonda de vida de Claude Code por un proxy inverso, sin clave", { host: "gateway.miempresa.example" }, "HEAD"],
    // Editores y aplicaciones de escritorio: su Origin no es el de una web.
    ["una webview de VS Code", { origin: "vscode-webview://0abc", "sec-fetch-site": "cross-site" }],
    ["la ventana de VS Code", { origin: "vscode-file://vscode-app", "sec-fetch-site": "cross-site" }],
    ["Obsidian", { origin: "app://obsidian.md", "sec-fetch-site": "cross-site" }],
    ["Electron con file://, si manda Origin", { origin: "file://", "sec-fetch-site": "cross-site" }],
    // Lo que mandan de verdad Electron 28, 35 y 41 con loadFile o con webSecurity: false.
    ["Electron con loadFile", { "sec-fetch-site": "cross-site", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty" }],
    ["Electron con loadFile, pidiendo los modelos", { "sec-fetch-site": "cross-site", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty" }, "GET"],
    ["el proceso principal de Electron por Tailscale, sin clave", { host: "mac.tail1.ts.net", "sec-fetch-site": "none", "sec-fetch-mode": "no-cors", "sec-fetch-dest": "empty" }],
    ["Tauri en macOS", { origin: "tauri://localhost", "sec-fetch-site": "cross-site" }],
    ["Tauri en Windows", { origin: "http://tauri.localhost", "sec-fetch-site": "cross-site" }],
    ["la ventana de un plugin de JetBrains", { origin: "http://continue", "sec-fetch-site": "cross-site" }],
    ["una extensión del navegador", { origin: "chrome-extension://abcdefgh", "sec-fetch-site": "cross-site" }],
    // Webs de esta máquina y de la red propia, en cualquier puerto.
    ["una web local en otro puerto", { origin: "http://localhost:3000", "sec-fetch-site": "cross-site" }],
    ["la misma por IP", { origin: "http://127.0.0.1:5173", "sec-fetch-site": "same-site" }],
    ["una web local de Laravel Valet", { origin: "http://miapp.test", "sec-fetch-site": "cross-site" }],
    ["su permiso previo", { origin: "http://localhost:3000", "access-control-request-headers": "content-type" }, "OPTIONS"],
    ["Open WebUI en la red de casa", { origin: "http://192.168.1.20:3000", "sec-fetch-site": "cross-site" }],
    ["escribir la dirección en el navegador", { "sec-fetch-site": "none", "sec-fetch-mode": "navigate" }, "GET"],
    ["seguir un enlace al gateway desde otra web", { "sec-fetch-site": "cross-site", "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" }, "GET"],
    // Una web donde el usuario puso su clave, y un HTML suelto abierto del disco.
    // Sin clave por un nombre público (Ollama por Tailscale): ninguno de estos Origin puede ser de una web ajena.
    ["Obsidian por Tailscale, sin clave", { host: "mac.tail1.ts.net", origin: "app://obsidian.md", "sec-fetch-site": "cross-site" }],
    ["un webview de VS Code por Tailscale, sin clave", { host: "mac.tail1.ts.net", origin: "vscode-webview://abc" }],
    ["una extensión por Tailscale, sin clave", { host: "mac.tail1.ts.net", origin: "chrome-extension://abc", "sec-fetch-site": "none" }],
    ["una página de localhost por Tailscale, sin clave", { host: "mac.tail1.ts.net", origin: "http://localhost:3000", "sec-fetch-site": "cross-site" }],
    ["una web de casa en .home, sin clave", { origin: "http://nas.home:3000" }],
    ["una web de la oficina en .corp, sin clave", { origin: "http://ia.corp:3000" }],
    ["una web https con la clave del usuario, por un túnel", { ...CLAVE, host: "abc123.ngrok-free.app", origin: "https://chat.example", "sec-fetch-site": "cross-site" }],
    ["una web local con la clave del usuario, por un túnel", { ...CLAVE, host: "abc123.ngrok-free.app", origin: "http://localhost:3000", "sec-fetch-site": "cross-site" }],
    ["una web pública con la clave del usuario", { ...CLAVE, origin: "https://chat.example", "sec-fetch-site": "cross-site" }],
    ["su permiso previo", { origin: "https://chat.example", "access-control-request-headers": "authorization,content-type" }, "OPTIONS"],
    ["un HTML del disco con la clave del usuario", { "x-goog-api-key": "clave-inventada", origin: "null", "sec-fetch-site": "cross-site" }],
  ])("%s", async (_, cabeceras, metodo = "POST") => {
    const gw = await montar();
    expect((await pedir(gw.puerto, cabeceras, metodo)).status).toBe(200);
    expect(recibidas).toEqual([`${metodo} /v1/chat/completions`]);
  });
});
