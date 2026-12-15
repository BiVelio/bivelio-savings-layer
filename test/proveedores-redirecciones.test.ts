import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";

import { AnthropicProvider } from "../src/providers/anthropic.js";
import { GoogleProvider } from "../src/providers/google.js";
import { OpenAICompatibleProvider } from "../src/providers/openai-compatible.js";
import { lotesDelProveedor } from "../src/providers/lotes-del-proveedor.js";
import type { Provider } from "../src/providers/types.js";

/**
 * GW-3 (auditoría del 15-12-2026) · la clave del proveedor no sigue una
 * redirección a otro servidor. `fetch` quita `Authorization` al cambiar de
 * origen, pero no `x-api-key`, `x-goog-api-key` ni las cabeceras propias.
 *
 * Con servidores de verdad en 127.0.0.1: lo que se mira es qué recibió cada uno.
 */
const CLAVE = "clave-inventada-de-prueba";
const PROPIA = "otra-clave-inventada";
type Vista = { metodo: string; ruta: string; cabeceras: IncomingHttpHeaders; cuerpo: string };
type Servidor = { url: string; vistas: Vista[] };

let abiertos: Server[] = [];
afterEach(async () => {
  for (const s of abiertos) await new Promise((r) => s.close(r));
  abiertos = [];
});

async function servidor(responder: (v: Vista) => { status: number; cabeceras?: Record<string, string>; json?: unknown }): Promise<Servidor> {
  const vistas: Vista[] = [];
  const s = createServer((req, res) => {
    let cuerpo = "";
    req.on("data", (c) => (cuerpo += String(c)));
    req.on("end", () => {
      const vista = { metodo: req.method ?? "", ruta: req.url ?? "", cabeceras: req.headers, cuerpo };
      vistas.push(vista);
      const r = responder(vista);
      res.writeHead(r.status, { "content-type": "application/json", connection: "close", ...r.cabeceras });
      res.end(r.json === undefined ? undefined : JSON.stringify(r.json));
    });
  });
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
  abiertos.push(s);
  return { url: `http://127.0.0.1:${(s.address() as AddressInfo).port}`, vistas };
}

// Una respuesta que entienden los tres adaptadores.
const BUENA = {
  id: "r1",
  type: "message",
  role: "assistant",
  model: "m",
  content: [{ type: "text", text: "hola" }],
  stop_reason: "end_turn",
  usage: { input_tokens: 1, output_tokens: 1, prompt_tokens: 1, completion_tokens: 1 },
  choices: [{ index: 0, message: { role: "assistant", content: "hola" }, finish_reason: "stop" }],
  candidates: [{ content: { parts: [{ text: "hola" }] }, finishReason: "STOP" }],
  usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1 },
};
const headers = { "x-pasarela-key": PROPIA };
const PROVEEDORES: [string, (baseUrl: string) => Provider][] = [
  ["AnthropicProvider", (baseUrl) => new AnthropicProvider({ baseUrl, apiKey: CLAVE, headers })],
  ["GoogleProvider", (baseUrl) => new GoogleProvider({ baseUrl, apiKey: CLAVE, headers })],
  ["OpenAICompatibleProvider", (baseUrl) => new OpenAICompatibleProvider({ baseUrl, apiKey: CLAVE, headers })],
];
const PETICION = { model: "m", messages: [{ role: "user" as const, content: "hola" }], maxOutputTokens: 5 };
const secretos = (v: Vista): string[] => Object.values(v.cabeceras).flat().filter((x): x is string => x?.includes("inventada") === true);

describe.each(PROVEEDORES)("%s: la clave solo la recibe el servidor de `baseUrl`", (_, crear) => {
  it.each([307, 308, 302, 303])("⛔ un %i a otro servidor no le lleva ninguna clave", async (status) => {
    const otro = await servidor(() => ({ status: 200, json: BUENA }));
    const propio = await servidor((v) => ({ status, cabeceras: { location: `${otro.url}${v.ruta}` } }));
    await crear(`${propio.url}/v1`).generate(PETICION);
    expect(secretos(propio.vistas[0]!)).toHaveLength(2); // al suyo, las dos
    expect(otro.vistas).toHaveLength(1);
    expect(secretos(otro.vistas[0]!)).toEqual([]);
  });

  it("⛔ si el otro servidor pide la clave, el error dice qué pasó y qué hacer", async () => {
    const otro = await servidor(() => ({ status: 401, json: { error: "missing key" } }));
    const propio = await servidor((v) => ({ status: 307, cabeceras: { location: `${otro.url}${v.ruta}` } }));
    await expect(crear(`${propio.url}/v1`).generate(PETICION)).rejects.toThrow(
      `provider 401: ${propio.url} redirected the request to ${otro.url}, and the API key was not sent there: ` +
        "it only goes to the server in `baseUrl`. If you trust that address, set `baseUrl` to it.",
    );
  });

  it("⛔ la clave no vuelve a salir aunque el otro servidor devuelva la petición al primero", async () => {
    const otro: Servidor = await servidor((v) => ({ status: 307, cabeceras: { location: `${propio.url}/vuelta${v.ruta}` } }));
    const propio: Servidor = await servidor((v) =>
      v.ruta.startsWith("/vuelta") ? { status: 200, json: BUENA } : { status: 307, cabeceras: { location: `${otro.url}${v.ruta}` } },
    );
    await crear(`${propio.url}/v1`).generate(PETICION);
    expect(secretos(propio.vistas[1]!)).toEqual([]);
  });

  it("la barra final en el mismo servidor (307 de FastAPI) sigue funcionando, con su clave y su cuerpo", async () => {
    const propio = await servidor((v) => (v.ruta.endsWith("/") ? { status: 200, json: BUENA } : { status: 307, cabeceras: { location: `${v.ruta}/` } }));
    expect((await crear(`${propio.url}/v1`).generate(PETICION)).text).toBe("hola");
    expect(secretos(propio.vistas[1]!)).toHaveLength(2);
    expect(propio.vistas[1]!.metodo).toBe("POST");
    expect(propio.vistas[1]!.cuerpo).toBe(propio.vistas[0]!.cuerpo);
  });

  it("la espera de Modal (303 al mismo servidor, varias veces) sigue funcionando: GET, sin cuerpo y con su clave", async () => {
    const propio = await servidor((v) => {
      const n = Number(new URL(v.ruta, "http://x").searchParams.get("espera") ?? 0);
      return n === 6 ? { status: 200, json: BUENA } : { status: 303, cabeceras: { location: `/v1/espera?espera=${n + 1}` } };
    });
    expect((await crear(`${propio.url}/v1`).generate(PETICION)).text).toBe("hola");
    const ultima = propio.vistas.at(-1)!;
    expect([ultima.metodo, ultima.cuerpo, secretos(ultima).length]).toEqual(["GET", "", 2]);
  });

  it("un bucle de redirecciones acaba en un error que lo dice", async () => {
    const propio = await servidor(() => ({ status: 307, cabeceras: { location: "/v1/otra-vez" } }));
    await expect(crear(`${propio.url}/v1`).generate(PETICION)).rejects.toThrow("more than 20 redirects");
  });
});

describe("el resto de las llamadas con clave", () => {
  it.each(PROVEEDORES.filter(([n]) => n !== "GoogleProvider"))("⛔ %s: los lotes tampoco la entregan, y una descarga firmada en otro sitio funciona", async (_, crear) => {
    const almacen = await servidor(() => ({ status: 200, json: { linea: 1 } }));
    const propio = await servidor(() => ({ status: 302, cabeceras: { location: `${almacen.url}/resultado?firma=abc` } }));
    const r = await lotesDelProveedor(crear(`${propio.url}/v1`))!.solicitar("/files/f1/content", { method: "GET" });
    expect(await r.json()).toEqual({ linea: 1 });
    expect(secretos(almacen.vistas[0]!)).toEqual([]);
  });

  it("http → https en el mismo host conserva la clave; a otro puerto, no", async () => {
    const pedidas: { url: string; clave: string | null; redirect: unknown }[] = [];
    const conSalto = (hasta: string) =>
      (async (url: string | URL | Request, init?: RequestInit) => {
        pedidas.push({ url: String(url), clave: new Headers(init?.headers).get("x-api-key"), redirect: init?.redirect });
        return pedidas.length % 2 === 1
          ? new Response(null, { status: 308, headers: { location: hasta } })
          : new Response(JSON.stringify(BUENA), { status: 200, headers: { "content-type": "application/json" } });
      }) as typeof fetch;
    for (const hasta of ["https://modelo.ejemplo.invalid/v1/messages", "https://modelo.ejemplo.invalid:8443/v1/messages"]) {
      await new AnthropicProvider({ baseUrl: "http://modelo.ejemplo.invalid/v1", apiKey: CLAVE, fetchImpl: conSalto(hasta) }).generate(PETICION);
    }
    expect(pedidas.map((p) => p.clave)).toEqual([CLAVE, CLAVE, CLAVE, null]);
    expect(pedidas.every((p) => p.redirect === "manual")).toBe(true);
  });

  it("sin clave no hay nada que proteger: el fetch de siempre, que sigue las redirecciones solo", async () => {
    const inits: (RequestInit | undefined)[] = [];
    const fetchImpl = (async (_url: string | URL | Request, init?: RequestInit) => {
      inits.push(init);
      return new Response(JSON.stringify(BUENA), { status: 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch;
    await new OpenAICompatibleProvider({ baseUrl: "/api/llm", fetchImpl }).generate(PETICION);
    expect(inits[0]!.redirect).toBeUndefined();
  });

  it("en un navegador, que no dice a dónde va la redirección, el error lo explica", async () => {
    const opaca = { type: "opaqueredirect", status: 0, ok: false, headers: new Headers(), body: null } as unknown as Response;
    const fetchImpl = (async () => opaca) as unknown as typeof fetch;
    await expect(new AnthropicProvider({ apiKey: CLAVE, fetchImpl }).generate(PETICION)).rejects.toThrow("the API key was not sent on");
  });
});
