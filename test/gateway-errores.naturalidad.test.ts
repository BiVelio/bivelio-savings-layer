import { createServer } from "node:http";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";

import { CABECERA_ID_DE_PETICION, CABECERA_PIDE_INFORME } from "../gateway/informes-locales.js";
import { arrancarGateway, causaCorta, clasificarFallo, cuerpoDeErrorPropio, formaDeErrorPara } from "../gateway/servidor.js";
import { reiniciarAvisos } from "../src/util/warn-once.js";
import { cerrarRecursos, hasta, pedir, servidor, type Recurso } from "./helpers/naturalidad.js";

/**
 * 1.2.9 · LOS ERRORES PROPIOS DEL GATEWAY, EN LA FORMA DEL PROVEEDOR.
 *
 * El 14-12-2026 los subagentes de Claude Code enseñaron en crudo
 * `{"error":"bvsala gateway: upstream unreachable","detail":"TypeError: fetch
 * failed · cause: Error: connect ECONNREFUSED 127.0.0.1:8402"}`: ni la forma de
 * error de Anthropic ni un mensaje que diga qué hacer. Y esas respuestas salían
 * sin `x-bvsala-request-id` aunque el cliente hubiera pedido su informe.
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

/** Un puerto que estuvo abierto y ya no: conexión rechazada segura. */
function puertoCerrado(): Promise<number> {
  return new Promise((resolve) => {
    const s = createServer();
    s.listen(0, "127.0.0.1", () => {
      const p = (s.address() as { port: number }).port;
      s.close(() => resolve(p));
    });
  });
}

describe("1.2.9 · la forma del error según la ruta", () => {
  it("formaDeErrorPara: manda la ruta; sin ruta conocida, el proveedor; y sin nada, Anthropic", () => {
    const anthropic = "https://api.anthropic.com";
    expect(formaDeErrorPara("/v1/messages", anthropic)).toBe("anthropic");
    expect(formaDeErrorPara("/v1/messages/count_tokens", "https://api.openai.com")).toBe("anthropic");
    expect(formaDeErrorPara("/v1/chat/completions", anthropic)).toBe("openai");
    expect(formaDeErrorPara("/v1/responses", anthropic)).toBe("openai");
    expect(formaDeErrorPara("/backend-api/codex/responses", "https://chatgpt.com")).toBe("openai");
    expect(formaDeErrorPara("/v1/embeddings", anthropic)).toBe("openai");
    expect(formaDeErrorPara("/v1beta/models/gemini-2.5-pro:streamGenerateContent", anthropic)).toBe("gemini");
    expect(formaDeErrorPara("/v1/models", "https://api.openai.com")).toBe("openai");
    expect(formaDeErrorPara("/v1/models", "http://localhost:11434")).toBe("openai");
    expect(formaDeErrorPara("/v1/models", anthropic)).toBe("anthropic");
    expect(formaDeErrorPara("/v1/models", "http://127.0.0.1:8402")).toBe("anthropic");
  });

  it("cuerpoDeErrorPropio: las tres formas, cada una como la de su proveedor", () => {
    expect(JSON.parse(cuerpoDeErrorPropio("anthropic", 502, "api_error", "bvsala gateway: x"))).toEqual({
      type: "error",
      error: { type: "api_error", message: "bvsala gateway: x" },
    });
    expect(JSON.parse(cuerpoDeErrorPropio("openai", 502, "api_error", "bvsala gateway: x"))).toEqual({
      error: { message: "bvsala gateway: x", type: "server_error", param: null, code: "bvsala_gateway_error" },
    });
    expect(JSON.parse(cuerpoDeErrorPropio("openai", 504, "timeout_error", "bvsala gateway: x")).error.code).toBe("bvsala_gateway_timeout");
    expect(JSON.parse(cuerpoDeErrorPropio("gemini", 504, "timeout_error", "bvsala gateway: x"))).toEqual({
      error: { code: 504, message: "bvsala gateway: x", status: "DEADLINE_EXCEEDED" },
    });
  });

  it("clasificarFallo y causaCorta: la causa honda, sin la envoltura de undici", () => {
    const rechazo = new TypeError("fetch failed", { cause: Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:8402"), { code: "ECONNREFUSED" }) });
    expect(clasificarFallo(rechazo)).toBe("rechazada");
    expect(causaCorta(rechazo)).toBe("connect ECONNREFUSED 127.0.0.1:8402");
    const dns = new TypeError("fetch failed", { cause: Object.assign(new Error("getaddrinfo ENOTFOUND no.existe"), { code: "ENOTFOUND" }) });
    expect(clasificarFallo(dns)).toBe("dns");
    const cabeceras = new TypeError("fetch failed", { cause: Object.assign(new Error("Headers Timeout Error"), { code: "UND_ERR_HEADERS_TIMEOUT" }) });
    expect(clasificarFallo(cabeceras)).toBe("timeout-cabeceras");
    expect(causaCorta(cabeceras)).toBe("UND_ERR_HEADERS_TIMEOUT: Headers Timeout Error");
    const cuerpo = new TypeError("terminated", { cause: Object.assign(new Error("Body Timeout Error"), { code: "UND_ERR_BODY_TIMEOUT" }) });
    expect(clasificarFallo(cuerpo)).toBe("timeout-cuerpo");
    expect(clasificarFallo(new Error("otra cosa"))).toBe("otro");
    // `localhost` prueba ::1 y 127.0.0.1: solo es un rechazo si lo son todos los intentos.
    const dos = (codigos: string[]): TypeError =>
      new TypeError("fetch failed", { cause: new AggregateError(codigos.map((c) => Object.assign(new Error(`connect ${c}`), { code: c }))) });
    expect(clasificarFallo(dos(["ECONNREFUSED", "ECONNREFUSED"]))).toBe("rechazada");
    expect(clasificarFallo(dos(["ECONNREFUSED", "ETIMEDOUT"]))).toBe("otro");
    // Acotada y en una línea.
    expect(causaCorta(new Error(`a\nb ${"x".repeat(500)}`))).toHaveLength(160);
    expect(causaCorta(new Error("a\nb"))).toBe("a b");
  });
});

describe("1.2.9 · proveedor caído: un error legible, con la forma de cada dialecto y con el id de la petición", () => {
  it("⛔ /v1/messages → 502 con la forma de Anthropic, mensaje claro, causa corta al final y sin traza de undici", async () => {
    const cerrado = await puertoCerrado();
    const lineas: string[] = [];
    const gw = await arrancarGateway({ puerto: 0, upstream: `http://127.0.0.1:${cerrado}`, log: (l) => lineas.push(l) });
    recursos.push(gw);
    const r = await pedir(gw.puerto);
    expect(r.estado).toBe(502);
    expect(r.cabeceras["content-type"]).toBe("application/json");
    const cuerpo = JSON.parse(r.cuerpo) as Record<string, unknown>;
    expect(Object.keys(cuerpo).sort()).toEqual(["error", "type"]);
    expect(cuerpo.type).toBe("error");
    const error = cuerpo.error as { type: string; message: string };
    expect(Object.keys(error).sort()).toEqual(["message", "type"]);
    expect(error.type).toBe("api_error");
    expect(error.message).toBe(
      `bvsala gateway: upstream unreachable - http://127.0.0.1:${cerrado} refused the connection, so nothing reached the provider. ` +
        `Check that it is running (or the gateway's --upstream) and retry. (cause: connect ECONNREFUSED 127.0.0.1:${cerrado})`,
    );
    expect(r.cuerpo).not.toMatch(/TypeError|fetch failed|detail|\bat \S+:\d+/);
    // Lo que ve el cliente es ASCII: se pega en un issue y en cualquier terminal.
    expect(error.message).toMatch(/^[\x20-\x7E]+$/);
    // Sin pedir informe, ni una cabecera de más.
    expect(r.cabeceras[CABECERA_ID_DE_PETICION]).toBeUndefined();
    // La traza entera sigue en el log, que es donde sirve.
    expect(lineas.join("\n")).toContain("→ 502 upstream unreachable: TypeError: fetch failed · cause: Error: connect ECONNREFUSED");
  });

  it("⛔ el mismo fallo en una ruta de OpenAI sale con la forma de OpenAI, y en una de Gemini con la de Gemini", async () => {
    const cerrado = await puertoCerrado();
    const gw = await arrancarGateway({ puerto: 0, upstream: `http://127.0.0.1:${cerrado}`, log: () => {} });
    recursos.push(gw);
    const chat = await pedir(gw.puerto, { ruta: "/v1/chat/completions" });
    expect(chat.estado).toBe(502);
    const o = JSON.parse(chat.cuerpo) as { error: { message: string; type: string; param: null; code: string }; type?: unknown };
    expect(o.type).toBeUndefined();
    expect(o.error.type).toBe("server_error");
    expect(o.error.param).toBeNull();
    expect(o.error.code).toBe("bvsala_gateway_error");
    expect(o.error.message).toContain("bvsala gateway: upstream unreachable");
    expect((await pedir(gw.puerto, { ruta: "/v1/responses" })).cuerpo).toContain('"type":"server_error"');
    const gemini = await pedir(gw.puerto, { ruta: "/v1beta/models/gemini-2.5-pro:generateContent" });
    const g = JSON.parse(gemini.cuerpo) as { error: { code: number; message: string; status: string } };
    expect(g.error.code).toBe(502);
    expect(g.error.status).toBe("UNAVAILABLE");
    expect(g.error.message).toContain("bvsala gateway: upstream unreachable");
  });

  it("⛔ con x-bvsala-report TODA respuesta de error propia lleva x-bvsala-request-id (502 y 400)", async () => {
    const cerrado = await puertoCerrado();
    const gw = await arrancarGateway({ puerto: 0, upstream: `http://127.0.0.1:${cerrado}`, log: () => {} });
    recursos.push(gw);
    const caido = await pedir(gw.puerto, { cabeceras: { [CABECERA_PIDE_INFORME]: "1" } });
    expect(caido.estado).toBe(502);
    const id = caido.cabeceras[CABECERA_ID_DE_PETICION] as string;
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    const informe = (await (await fetch(`http://127.0.0.1:${gw.puerto}/_bvsala/v1/reports/${id}`)).json()) as { status: string; reason: string };
    expect(informe.status).toBe("not_metered");
    expect(informe.reason).toBe("the request did not get an answer from the provider");
    // Una ruta que no se puede reenviar: 400 propio, con la forma del proveedor y con id.
    const malo = await pedir(gw.puerto, { ruta: "http://[mal", cabeceras: { [CABECERA_PIDE_INFORME]: "1" } });
    expect(malo.estado).toBe(400);
    expect(malo.cabeceras[CABECERA_ID_DE_PETICION]).toMatch(/^[0-9a-f-]{36}$/);
    expect(JSON.parse(malo.cuerpo)).toEqual({
      type: "error",
      error: {
        type: "invalid_request_error",
        message: "bvsala gateway: the request target is not a path this gateway can forward. Nothing was sent to the provider.",
      },
    });
  });

  it("⛔ el cliente se va ANTES de que el proveedor responda: el log dice «client aborted before the provider answered», no «upstream unreachable»", async () => {
    let cerradoElUpstream = false;
    // Acepta la petición y no responde: el cliente se cansa antes.
    const up = await servidor(recursos, (req) => {
      req.socket.on("close", () => (cerradoElUpstream = true));
    });
    const lineas: string[] = [];
    const gw = await arrancarGateway({ puerto: 0, upstream: `http://127.0.0.1:${up.puerto}`, log: (l) => lineas.push(l) });
    recursos.push(gw);
    const r = await pedir(gw.puerto, { cancelarMs: 250 });
    expect(r.estado).toBeNull();
    expect(await hasta(() => lineas.some((l) => l.includes("client aborted")))).toBe(true);
    const todo = lineas.join("\n");
    expect(todo).toContain("[gateway] POST /v1/messages → client aborted before the provider answered; upstream cancelled");
    expect(todo).not.toContain("upstream unreachable");
    expect(todo).not.toContain("AbortError");
    // Y el proveedor deja de trabajar para nadie.
    expect(await hasta(() => cerradoElUpstream)).toBe(true);
  });

  it("los errores DEL PROVEEDOR pasan intactos: 529, 500 y 429 con su cuerpo y su retry-after", async () => {
    const up = await servidor(recursos, (req, res) => {
      const estado = Number(req.headers["x-estado"]);
      res.writeHead(estado, { "content-type": "application/json", ...(estado === 429 ? { "retry-after": "7" } : {}) });
      res.end(JSON.stringify({ type: "error", error: { type: "del_proveedor", message: `fake ${estado}` } }));
    });
    const gw = await arrancarGateway({ puerto: 0, upstream: `http://127.0.0.1:${up.puerto}`, log: () => {} });
    recursos.push(gw);
    for (const estado of [529, 500, 429]) {
      const r = await pedir(gw.puerto, { cabeceras: { "x-estado": String(estado) } });
      expect(r.estado).toBe(estado);
      expect(JSON.parse(r.cuerpo)).toEqual({ type: "error", error: { type: "del_proveedor", message: `fake ${estado}` } });
      if (estado === 429) expect(r.cabeceras["retry-after"]).toBe("7");
    }
  });
});
