import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * LA RUTA DEL CONECTOR MCP PÚBLICO (fase 5A): lo que solo hace la ruta (el
 * host, el límite, el tope del cuerpo y los métodos), y una conversación
 * entera en cada era, de punta a punta. Nada de esto abre Supabase, Stripe ni
 * el correo: los dobles revientan si alguien lo intenta.
 */
const prohibido = () => {
  throw new Error("el conector público no abre la base, ni la sesión, ni el correo");
};
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => prohibido(), createReadOnlyClient: async () => prohibido() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => prohibido() }));
vi.mock("@/lib/observabilidad/alerta", () => ({ alertar: async () => prohibido() }));

type Ruta = typeof import("./route");
let ruta: Ruta;
beforeEach(async () => {
  // Un módulo nuevo en cada prueba: el limitador vive en el módulo.
  vi.resetModules();
  ruta = await import("./route");
});

const URL_LOCAL = "http://127.0.0.1:3100/api/mcp";

function post(cuerpo: string | object, cabeceras: Record<string, string> = {}, url = URL_LOCAL): Promise<Response> {
  const host = new URL(url).host;
  return ruta.POST(
    new Request(url, {
      method: "POST",
      headers: { host, "content-type": "application/json", accept: "application/json, text/event-stream", "x-forwarded-for": "203.0.113.7", ...cabeceras },
      body: typeof cuerpo === "string" ? cuerpo : JSON.stringify(cuerpo),
    }),
  );
}

describe("el host", () => {
  it("⛔ en app.untwice.com, savings.bivelio.com y su copia: el 404 de la API, en todos los métodos", async () => {
    for (const host of ["app.untwice.com", "savings.bivelio.com", "bivelio-savings-web.vercel.app"]) {
      const url = `https://${host}/api/mcp`;
      const r = await post({ jsonrpc: "2.0", id: 1, method: "ping" }, {}, url);
      expect(r.status, host).toBe(404);
      expect(await r.json(), host).toEqual({ error: "Not found." });
      for (const m of ["GET", "PUT", "PATCH", "DELETE", "OPTIONS"] as const) {
        const res = await ruta[m](new Request(url, { method: m, headers: { host } }));
        expect(res.status, `${m} ${host}`).toBe(404);
      }
    }
  });

  it("en mcp.untwice.com (adonde lo reescribe el middleware), en localhost y en un preview, responde", async () => {
    for (const url of ["https://mcp.untwice.com/api/mcp", URL_LOCAL, "https://bivelio-savings-web-git-una-rama-bivelio.vercel.app/api/mcp"]) {
      const r = await post({ jsonrpc: "2.0", id: 1, method: "ping" }, {}, url);
      expect(r.status, url).toBe(200);
    }
  });
});

describe("los métodos HTTP", () => {
  it("GET y DELETE (y PUT, PATCH): 405 con Allow: OPTIONS, POST; OPTIONS: 204", async () => {
    for (const m of ["GET", "PUT", "PATCH", "DELETE"] as const) {
      const r = await ruta[m](new Request(URL_LOCAL, { method: m, headers: { host: "127.0.0.1:3100" } }));
      expect(r.status, m).toBe(405);
      expect(r.headers.get("allow"), m).toBe("OPTIONS, POST");
    }
    const o = await ruta.OPTIONS(new Request(URL_LOCAL, { method: "OPTIONS", headers: { host: "127.0.0.1:3100" } }));
    expect(o.status).toBe(204);
    expect(o.headers.get("access-control-allow-origin")).toBeNull();
  });
});

describe("los topes", () => {
  it("⛔ un cuerpo de más de 32 KiB: 413, también sin Content-Length", async () => {
    const grande = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping", params: { relleno: "x".repeat(40_000) } });
    expect((await post(grande)).status).toBe(413);
    const enTrozos = new ReadableStream<Uint8Array>({
      start(c) {
        for (let i = 0; i < 40; i++) c.enqueue(new TextEncoder().encode("x".repeat(1024)));
        c.close();
      },
    });
    const r = await ruta.POST(
      new Request(URL_LOCAL, { method: "POST", headers: { host: "127.0.0.1:3100", "content-type": "application/json" }, body: enTrozos, duplex: "half" } as RequestInit),
    );
    expect(r.status).toBe(413);
  });

  it("⛔ un cuerpo que no es UTF-8: 400 con -32700", async () => {
    const r = await ruta.POST(new Request(URL_LOCAL, { method: "POST", headers: { host: "127.0.0.1:3100", "content-type": "application/json" }, body: new Uint8Array([0x7b, 0xff, 0x7d]) }));
    expect(r.status).toBe(400);
    expect(((await r.json()) as { error: { code: number } }).error.code).toBe(-32700);
  });

  it("⛔ más de 600 por minuto desde una IP: 429 con Retry-After; otra IP sigue pasando", async () => {
    const estados: number[] = [];
    for (let i = 0; i < 610; i++) estados.push((await post({ jsonrpc: "2.0", id: i, method: "ping" })).status);
    expect(estados.filter((s) => s === 200)).toHaveLength(600);
    expect(estados.slice(600).every((s) => s === 429)).toBe(true);
    const r = await post({ jsonrpc: "2.0", id: 1, method: "ping" });
    expect(r.headers.get("retry-after")).toBe("60");
    expect((await post({ jsonrpc: "2.0", id: 1, method: "ping" }, { "x-forwarded-for": "198.51.100.9" })).status).toBe(200);
  }, 120_000);

  it("⛔ un lote cuenta por sus mensajes, no como una petición", async () => {
    const lote = Array.from({ length: 10 }, (_, i) => ({ jsonrpc: "2.0", id: i, method: "ping" }));
    const estados: number[] = [];
    for (let i = 0; i < 62; i++) estados.push((await post(lote)).status);
    expect(estados.filter((s) => s === 200)).toHaveLength(60);
    expect(estados.slice(60)).toEqual([429, 429]);
  }, 120_000);

  it("⛔ el tope global de la instancia: 3.000 por minuto entre todas las IP", async () => {
    const lote = Array.from({ length: 10 }, (_, i) => ({ jsonrpc: "2.0", id: i, method: "ping" }));
    for (let ip = 1; ip <= 5; ip++) {
      for (let i = 0; i < 60; i++) expect((await post(lote, { "x-forwarded-for": `198.51.100.${ip}` })).status).toBe(200);
    }
    expect((await post({ jsonrpc: "2.0", id: 1, method: "ping" }, { "x-forwarded-for": "198.51.100.6" })).status).toBe(429);
  }, 120_000);
});

describe("de punta a punta", () => {
  it("legado: initialize → notifications/initialized → tools/list → tools/call", async () => {
    const init = await post({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "prueba", version: "0" } } });
    expect(init.status).toBe(200);
    expect(init.headers.get("content-type")).toBe("application/json");
    expect(init.headers.get("mcp-session-id")).toBeNull();
    expect(((await init.json()) as { result: { protocolVersion: string } }).result.protocolVersion).toBe("2025-06-18");
    const v = { "mcp-protocol-version": "2025-06-18" };
    const n = await post({ jsonrpc: "2.0", method: "notifications/initialized" }, v);
    expect(n.status).toBe(202);
    expect(await n.text()).toBe("");
    const lista = (await (await post({ jsonrpc: "2.0", id: 2, method: "tools/list" }, v)).json()) as { result: { tools: { name: string }[] } };
    expect(lista.result.tools.map((t) => t.name)).toEqual(["price_lookup", "terminal_guide", "get_started"]);
    const llamada = (await (await post({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "terminal_guide", arguments: { terminal: "codex" } } }, v)).json()) as {
      result: { isError: boolean; content: { text: string }[] };
    };
    expect(llamada.result.isError).toBe(false);
    expect(llamada.result.content[0]!.text).toContain("# Codex CLI through the gateway");
  });

  it("moderna: server/discover y tools/call sin handshake", async () => {
    const meta = { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {} };
    const d = await post({ jsonrpc: "2.0", id: "a", method: "server/discover", params: { _meta: meta } }, { "mcp-protocol-version": "2026-07-28", "mcp-method": "server/discover" });
    expect(d.status).toBe(200);
    expect(((await d.json()) as { result: { supportedVersions: string[] } }).result.supportedVersions).toEqual(["2026-07-28"]);
    const c = await post(
      { jsonrpc: "2.0", id: "b", method: "tools/call", params: { name: "price_lookup", arguments: { model: "gpt-4.1" }, _meta: meta } },
      { "mcp-protocol-version": "2026-07-28", "mcp-method": "tools/call", "mcp-name": "price_lookup" },
    );
    const j = (await c.json()) as { result: { resultType: string; isError: boolean } };
    expect(j.result.resultType).toBe("complete");
    expect(j.result.isError).toBe(false);
  });

  it("⛔ desde otra web (Origin ajeno): 403 antes de mirar nada", async () => {
    const r = await post({ jsonrpc: "2.0", id: 1, method: "ping" }, { origin: "https://evil.example" });
    expect(r.status).toBe(403);
  });
});
