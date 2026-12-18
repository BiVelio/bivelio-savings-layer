import { describe, expect, it } from "vitest";

import { PRECIOS_AL_DIA } from "./datos.generado";
import { HERRAMIENTAS, VERSION_DEL_PAQUETE_EN_NPM } from "./herramientas";
import {
  ERROR_CABECERAS,
  ERROR_METODO,
  ERROR_PARAMETROS,
  ERROR_PARSEO,
  ERROR_PETICION,
  ERROR_VERSION,
  INSTRUCCIONES,
  TOPE_DEL_LOTE,
  TTL_MS,
  VERSION_MODERNA,
  atenderPost,
  valorDeCabecera,
  type RespuestaMcp,
} from "./protocolo";

/**
 * EL PROTOCOLO DEL CONECTOR PÚBLICO (fase 5A), sin servidor: las dos eras
 * (2026-07-28 y las de legado), las cabeceras que la moderna exige, el `Origin`
 * y lo que se rechaza. La ruta (tope, host, límite) se prueba en
 * app/api/mcp/route.test.ts.
 */

const PROPIO = "http://127.0.0.1:3100";

function post(cuerpo: unknown, cabeceras: Record<string, string> = {}): RespuestaMcp {
  return atenderPost({
    cabeceras: new Headers({ "content-type": "application/json", accept: "application/json, text/event-stream", ...cabeceras }),
    cuerpo: typeof cuerpo === "string" ? cuerpo : JSON.stringify(cuerpo),
    origenesPropios: [PROPIO],
    ahora: Date.parse("2026-12-17T12:00:00Z"),
  });
}
const cuerpo = (r: RespuestaMcp) => JSON.parse(r.cuerpo!) as { id?: unknown; result?: Record<string, unknown>; error?: { code: number; message: string; data?: unknown } };

const META = {
  "io.modelcontextprotocol/protocolVersion": VERSION_MODERNA,
  "io.modelcontextprotocol/clientInfo": { name: "prueba", version: "0" },
  "io.modelcontextprotocol/clientCapabilities": {},
};

/** Una petición moderna bien hecha: `_meta` y las tres cabeceras. */
function moderna(id: number | string, method: string, params: Record<string, unknown> = {}, extra: Record<string, string> = {}) {
  const cab: Record<string, string> = { "mcp-protocol-version": VERSION_MODERNA, "mcp-method": method, ...extra };
  if (method === "tools/call" && typeof params.name === "string" && !("mcp-name" in extra)) cab["mcp-name"] = params.name;
  return post({ jsonrpc: "2.0", id, method, params: { ...params, _meta: META } }, cab);
}

describe("la era moderna (2026-07-28)", () => {
  it("server/discover: versiones, capacidades, identidad en _meta, instrucciones y caché pública", () => {
    const r = moderna("d1", "server/discover");
    expect(r.estado).toBe(200);
    expect(r.cabeceras["Content-Type"]).toBe("application/json");
    expect(cuerpo(r)).toEqual({
      jsonrpc: "2.0",
      id: "d1",
      result: {
        resultType: "complete",
        supportedVersions: [VERSION_MODERNA],
        capabilities: { tools: {} },
        _meta: { "io.modelcontextprotocol/serverInfo": { name: "untwice", title: "UnTwice", version: "1.0.0" } },
        instructions: INSTRUCCIONES,
        ttlMs: TTL_MS,
        cacheScope: "public",
      },
    });
  });

  it("tools/list: las tres herramientas, en orden fijo, con resultType, ttlMs y cacheScope", () => {
    const r = cuerpo(moderna(2, "tools/list"));
    expect(r.result!.resultType).toBe("complete");
    expect(r.result!.ttlMs).toBe(TTL_MS);
    expect(r.result!.cacheScope).toBe("public");
    expect((r.result!.tools as { name: string }[]).map((t) => t.name)).toEqual(["price_lookup", "terminal_guide", "get_started"]);
    expect(r.result!.nextCursor).toBeUndefined();
  });

  it("tools/call: resultado completo, con el Mcp-Name en claro o con el centinela base64", () => {
    const claro = cuerpo(moderna(3, "tools/call", { name: "get_started", arguments: {} }));
    expect(claro.result!.resultType).toBe("complete");
    expect(claro.result!.isError).toBe(false);
    const b64 = `=?base64?${btoa("get_started")}?=`;
    expect(cuerpo(moderna(4, "tools/call", { name: "get_started", arguments: {} }, { "mcp-name": b64 })).result!.isError).toBe(false);
  });

  it("⛔ una versión que no se habla: 400 con -32022 y la lista de las que sí", () => {
    const r = post(
      { jsonrpc: "2.0", id: 5, method: "tools/list", params: { _meta: { ...META, "io.modelcontextprotocol/protocolVersion": "1900-01-01" } } },
      { "mcp-protocol-version": "1900-01-01", "mcp-method": "tools/list" },
    );
    expect(r.estado).toBe(400);
    expect(cuerpo(r).error).toEqual({ code: ERROR_VERSION, message: "Unsupported protocol version", data: { supported: [VERSION_MODERNA], requested: "1900-01-01" } });
  });

  it("⛔ cabeceras que faltan o no casan con el cuerpo: 400 con -32020 (HeaderMismatch)", () => {
    const casos: [string, RespuestaMcp][] = [
      ["sin MCP-Protocol-Version", post({ jsonrpc: "2.0", id: 6, method: "tools/list", params: { _meta: META } }, { "mcp-method": "tools/list" })],
      ["versión distinta", moderna(7, "tools/list", {}, { "mcp-protocol-version": "2025-11-25" })],
      ["sin Mcp-Method", post({ jsonrpc: "2.0", id: 8, method: "tools/list", params: { _meta: META } }, { "mcp-protocol-version": VERSION_MODERNA })],
      ["Mcp-Method distinto", moderna(9, "tools/list", {}, { "mcp-method": "tools/call" })],
      ["sin Mcp-Name", post({ jsonrpc: "2.0", id: 10, method: "tools/call", params: { name: "get_started", _meta: META } }, { "mcp-protocol-version": VERSION_MODERNA, "mcp-method": "tools/call" })],
      ["Mcp-Name distinto", moderna(11, "tools/call", { name: "get_started" }, { "mcp-name": "price_lookup" })],
      ["Mcp-Name base64 roto", moderna(12, "tools/call", { name: "get_started" }, { "mcp-name": "=?base64?###?=" })],
    ];
    for (const [caso, r] of casos) {
      expect(r.estado, caso).toBe(400);
      expect(cuerpo(r).error!.code, caso).toBe(ERROR_CABECERAS);
    }
  });

  it("⛔ sin las capacidades del cliente en _meta, o con la versión moderna en la cabecera y sin _meta: 400 con -32602", () => {
    const sinCapacidades = post(
      { jsonrpc: "2.0", id: 13, method: "tools/list", params: { _meta: { "io.modelcontextprotocol/protocolVersion": VERSION_MODERNA } } },
      { "mcp-protocol-version": VERSION_MODERNA, "mcp-method": "tools/list" },
    );
    expect(sinCapacidades.estado).toBe(400);
    expect(cuerpo(sinCapacidades).error!.code).toBe(ERROR_PARAMETROS);
    const sinMeta = post({ jsonrpc: "2.0", id: 14, method: "tools/list" }, { "mcp-protocol-version": VERSION_MODERNA, "mcp-method": "tools/list" });
    expect(sinMeta.estado).toBe(400);
    expect(cuerpo(sinMeta).error!.code).toBe(ERROR_PARAMETROS);
    // server/discover es solo de la moderna: sin _meta, el mismo 400.
    expect(post({ jsonrpc: "2.0", id: 15, method: "server/discover" }).estado).toBe(400);
  });

  it("un método que no existe (también ping, que la moderna quitó): 404 con -32601", () => {
    for (const m of ["ping", "resources/list", "prompts/list", "subscriptions/listen", "logging/setLevel"]) {
      const r = moderna(16, m);
      expect(r.estado, m).toBe(404);
      expect(cuerpo(r).error!.code, m).toBe(ERROR_METODO);
    }
  });

  it("una herramienta que no existe es un error de protocolo (-32602); unos argumentos malos, un resultado con isError", () => {
    const r = moderna(17, "tools/call", { name: "write_file", arguments: {} });
    expect(cuerpo(r).error!.code).toBe(ERROR_PARAMETROS);
    const malos = cuerpo(moderna(18, "tools/call", { name: "price_lookup", arguments: { model: "gpt-4.1", extra: 1 } }));
    expect(malos.result!.isError).toBe(true);
  });
});

describe("la era de legado (initialize)", () => {
  it("initialize negocia la versión pedida si es de legado, o la más nueva de legado; sin Mcp-Session-Id", () => {
    for (const [pedida, dada] of [
      ["2025-11-25", "2025-11-25"],
      ["2025-06-18", "2025-06-18"],
      ["2025-03-26", "2025-03-26"],
      ["2024-11-05", "2024-11-05"],
      ["2099-01-01", "2025-11-25"],
      [VERSION_MODERNA, "2025-11-25"],
    ]) {
      const r = post({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: pedida, capabilities: {}, clientInfo: { name: "c", version: "0" } } });
      expect(r.estado, pedida).toBe(200);
      expect(Object.keys(r.cabeceras).map((k) => k.toLowerCase()), pedida).not.toContain("mcp-session-id");
      expect(cuerpo(r).result, pedida).toEqual({
        protocolVersion: dada,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "untwice", title: "UnTwice", version: "1.0.0" },
        instructions: INSTRUCCIONES,
      });
    }
  });

  it("después: notificación con 202 y sin cuerpo; ping; tools/list y tools/call sin campos de la moderna", () => {
    const n = post({ jsonrpc: "2.0", method: "notifications/initialized" }, { "mcp-protocol-version": "2025-06-18" });
    expect(n.estado).toBe(202);
    expect(n.cuerpo).toBeNull();
    expect(cuerpo(post({ jsonrpc: "2.0", id: 2, method: "ping" }, { "mcp-protocol-version": "2025-06-18" })).result).toEqual({});
    const lista = cuerpo(post({ jsonrpc: "2.0", id: 3, method: "tools/list" }, { "mcp-protocol-version": "2025-06-18" })).result!;
    expect(Object.keys(lista)).toEqual(["tools"]);
    const llamada = cuerpo(post({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "price_lookup", arguments: { model: "gpt-4.1" } } })).result!;
    expect(Object.keys(llamada).sort()).toEqual(["content", "isError"]);
  });

  it("⛔ una MCP-Protocol-Version que no es de ninguna era: 400", () => {
    const r = post({ jsonrpc: "2.0", id: 5, method: "tools/list" }, { "mcp-protocol-version": "1999-01-01" });
    expect(r.estado).toBe(400);
    expect(cuerpo(r).error!.code).toBe(ERROR_PETICION);
  });

  it("un método que no existe: -32601 dentro de un 200, como en las versiones de legado", () => {
    const r = post({ jsonrpc: "2.0", id: 6, method: "resources/list" }, { "mcp-protocol-version": "2025-11-25" });
    expect(r.estado).toBe(200);
    expect(cuerpo(r).error!.code).toBe(ERROR_METODO);
  });
});

describe("los lotes JSON-RPC: solo en 2025-03-26, y pequeños", () => {
  const ping = (id: number) => ({ jsonrpc: "2.0", id, method: "ping" });
  const V = { "mcp-protocol-version": "2025-03-26" };
  const lista = (r: RespuestaMcp) => JSON.parse(r.cuerpo!) as { id?: unknown; result?: Record<string, unknown>; error?: { code: number } }[];

  it("sin cabecera de versión o con 2025-03-26: una respuesta por petición, en orden; las notificaciones no se contestan", () => {
    for (const cab of [{}, V]) {
      const r = post(
        [
          ping(1),
          { jsonrpc: "2.0", method: "notifications/initialized" },
          { jsonrpc: "2.0", id: "dos", method: "tools/list" },
          { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "price_lookup", arguments: { model: "gpt-4.1" } } },
          { jsonrpc: "2.0", id: 4, method: "resources/list" },
        ],
        cab,
      );
      expect(r.estado).toBe(200);
      expect(r.cabeceras["Content-Type"]).toBe("application/json");
      expect(r.cabeceras["Cache-Control"]).toBe("no-store");
      expect(r.mensajes).toBe(5);
      const l = lista(r);
      expect(l.map((m) => m.id)).toEqual([1, "dos", 3, 4]);
      expect(l[0]!.result).toEqual({});
      expect(l[1]!.result!.tools).toHaveLength(3);
      expect(l[2]!.result!.isError).toBe(false);
      expect(l[3]!.error!.code).toBe(ERROR_METODO);
    }
    // Con un solo mensaje, también una lista (JSON-RPC 2.0, «Batch»).
    expect(lista(post([ping(1)]))).toEqual([{ jsonrpc: "2.0", id: 1, result: {} }]);
  });

  it("solo notificaciones: 202 sin cuerpo", () => {
    const r = post([{ jsonrpc: "2.0", method: "notifications/initialized" }, { jsonrpc: "2.0", method: "notifications/cancelled" }], V);
    expect(r.estado).toBe(202);
    expect(r.cuerpo).toBeNull();
    expect(r.mensajes).toBe(2);
  });

  it("⛔ en cualquier otra versión, o con un mensaje de la era moderna: 400", () => {
    for (const v of ["2025-06-18", "2025-11-25", "2024-11-05", VERSION_MODERNA, "1999-01-01"]) {
      const r = post([ping(1)], { "mcp-protocol-version": v, "mcp-method": "ping" });
      expect(r.estado, v).toBe(400);
      expect(cuerpo(r).error!.code, v).toBe(ERROR_PETICION);
    }
    expect(post([{ jsonrpc: "2.0", id: 1, method: "tools/list", params: { _meta: META } }]).estado).toBe(400);
    expect(post([ping(1), { jsonrpc: "2.0", id: 2, method: "server/discover" }]).estado).toBe(400);
  });

  it("⛔ vacío, más largo que el tope, con initialize o con algo que no es una petición: 400 entero, con un solo error", () => {
    const casos: [string, unknown[]][] = [
      ["vacío", []],
      ["largo", Array.from({ length: TOPE_DEL_LOTE + 1 }, (_, i) => ping(i))],
      ["initialize", [{ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26" } }, ping(2)]],
      ["una respuesta", [ping(1), { jsonrpc: "2.0", id: 2, result: {} }]],
      ["un número", [ping(1), 7]],
      ["otro lote dentro", [[ping(1)]]],
      ["id nulo", [ping(1), { jsonrpc: "2.0", id: null, method: "ping" }]],
    ];
    for (const [caso, lote] of casos) {
      const r = post(lote, V);
      expect(r.estado, caso).toBe(400);
      expect(cuerpo(r).error!.code, caso).toBe(ERROR_PETICION);
    }
    expect(post(Array.from({ length: TOPE_DEL_LOTE }, (_, i) => ping(i)), V).estado).toBe(200);
  });
});

describe("lo que se rechaza antes de mirar la era", () => {
  it("⛔ un Origin de otra web: 403, con un error JSON-RPC sin id (también `null`)", () => {
    for (const origen of ["https://evil.example", "null", "https://mcp.untwice.com.evil.example"]) {
      const r = post({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }, { origin: origen });
      expect(r.estado, origen).toBe(403);
      expect(cuerpo(r).id, origen).toBeUndefined();
    }
    // El propio y la ausencia de Origin pasan.
    expect(post({ jsonrpc: "2.0", id: 1, method: "ping" }, { origin: PROPIO }).estado).toBe(200);
    expect(post({ jsonrpc: "2.0", id: 1, method: "ping" }).estado).toBe(200);
  });

  it("⛔ Content-Type que no es JSON: 415; Accept sin JSON: 406; sin Accept, pasa", () => {
    expect(post({ jsonrpc: "2.0", id: 1, method: "ping" }, { "content-type": "text/plain" }).estado).toBe(415);
    expect(post({ jsonrpc: "2.0", id: 1, method: "ping" }, { accept: "text/event-stream" }).estado).toBe(406);
    const sinAccept = atenderPost({ cabeceras: new Headers({ "content-type": "application/json; charset=utf-8" }), cuerpo: '{"jsonrpc":"2.0","id":1,"method":"ping"}', origenesPropios: [] });
    expect(sinAccept.estado).toBe(200);
  });

  it("⛔ JSON roto (-32700), un mensaje que no es JSON-RPC, una respuesta o un id nulo: 400", () => {
    const casos: [string, string, number][] = [
      ["roto", "{", ERROR_PARSEO],
      ["sin jsonrpc", JSON.stringify({ id: 1, method: "ping" }), ERROR_PETICION],
      ["respuesta", JSON.stringify({ jsonrpc: "2.0", id: 1, result: {} }), ERROR_PETICION],
      ["id nulo", JSON.stringify({ jsonrpc: "2.0", id: null, method: "ping" }), ERROR_PETICION],
      ["id objeto", JSON.stringify({ jsonrpc: "2.0", id: {}, method: "ping" }), ERROR_PETICION],
      ["params lista", JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping", params: [] }), ERROR_PARAMETROS],
    ];
    for (const [caso, texto, code] of casos) {
      const r = post(texto);
      expect(r.estado, caso).toBe(400);
      expect(cuerpo(r).error!.code, caso).toBe(code);
    }
  });

  it("los errores no devuelven entera una cadena enorme del cliente", () => {
    const largo = "x".repeat(5_000);
    const r = post({ jsonrpc: "2.0", id: 1, method: largo });
    expect(r.cuerpo!.length).toBeLessThan(400);
  });

  it("toda respuesta lleva no-store, nosniff y noindex", () => {
    for (const r of [post({ jsonrpc: "2.0", id: 1, method: "ping" }), post("{"), post({ jsonrpc: "2.0", method: "notifications/initialized" })]) {
      expect(r.cabeceras["Cache-Control"]).toBe("no-store");
      expect(r.cabeceras["X-Content-Type-Options"]).toBe("nosniff");
      expect(r.cabeceras["X-Robots-Tag"]).toBe("noindex");
    }
  });
});

describe("valorDeCabecera (el centinela =?base64?…?=)", () => {
  it("descodifica UTF-8 y deja tal cual lo que no lleva centinela", () => {
    expect(valorDeCabecera("get_started")).toBe("get_started");
    expect(valorDeCabecera(`=?base64?${btoa(String.fromCharCode(...new TextEncoder().encode("Hola, 世界")))}?=`)).toBe("Hola, 世界");
    expect(valorDeCabecera("=?base64?/w==?=")).toBeNull(); // 0xFF no es UTF-8
  });
});

describe("las instrucciones del servidor", () => {
  it("⛔ no prometen precios de hoy: los últimos publicados que guarda el catálogo, con su fecha", () => {
    expect(INSTRUCCIONES).toContain(`the last published list prices held in its LLM price catalog (dated ${PRECIOS_AL_DIA})`);
    expect(INSTRUCCIONES).not.toMatch(/today/i);
  });

  it("⛔ no llevan la versión de npm ni el skill: la versión va solo en el resultado de get_started", () => {
    expect(INSTRUCCIONES).toContain("(npm package @bivelio/savings-layer)");
    expect(INSTRUCCIONES).not.toContain(VERSION_DEL_PAQUETE_EN_NPM);
    expect(INSTRUCCIONES).not.toMatch(/\d+\.\d+\.\d+|savings-mode|\bskills?\b/i);
  });
});

describe("la lista de herramientas que ve el cliente", () => {
  it("cada una con title, las cuatro anotaciones de solo lectura y un esquema cerrado", () => {
    for (const h of HERRAMIENTAS) {
      expect(h.title.length, h.name).toBeGreaterThan(0);
      expect(h.annotations, h.name).toEqual({ title: h.title, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false });
      expect(h.inputSchema.type, h.name).toBe("object");
      expect(h.inputSchema.additionalProperties, h.name).toBe(false);
      expect(h.name.length, h.name).toBeLessThanOrEqual(64);
      expect(h.name, h.name).toMatch(/^[a-z_]+$/);
    }
  });
});
