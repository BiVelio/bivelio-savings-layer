import { describe, expect, it } from "vitest";

import { crearServidorMcp, notaDeCostes, resumenCuentaTodo } from "../gateway/mcp.js";
import { ESQUEMA_ESTADO, ESQUEMA_RESUMEN } from "../gateway/informes-locales.js";

/**
 * 1.2.9 · EL «COSTE POR SESIÓN» DEL MCP YA NO SALE VACÍO SIN EXPLICACIÓN.
 *
 * Hasta la 1.2.8 el resumen del gateway solo contaba las peticiones con
 * `x-bvsala-report: 1`; Claude Code no la manda, así que `session_costs`
 * devolvía cero sesiones con una nota que no decía cómo arreglarlo
 * (incidencia del 14-12-2026). Desde la 1.2.9 el gateway cuenta todo el
 * tráfico de inferencia. El servidor MCP puede hablar con un gateway de
 * cualquiera de las dos épocas: mira su versión y dice la verdad de ese.
 */

const VENTANA = { reports: 0, capacity: 512, maxAgeMinutes: 60 };

const rpc = (id: number, name: string) => JSON.stringify({ jsonrpc: "2.0", id, method: "tools/call", params: { name } });

/** Un gateway de mentira: contesta el estado y el resumen que se le digan. */
function mcpContra(version: unknown, sesiones: unknown[], estadoRoto = false) {
  const pedidas: string[] = [];
  const pedir = (async (url: unknown) => {
    const ruta = new URL(String(url)).pathname;
    pedidas.push(ruta);
    if (ruta === "/_bvsala/v1/status") {
      if (estadoRoto) throw new Error("sin red");
      return new Response(JSON.stringify({ schema: ESQUEMA_ESTADO, gateway: "bvsala", version }), { status: 200 });
    }
    return new Response(
      JSON.stringify({
        schema: ESQUEMA_RESUMEN,
        window: { ...VENTANA, reports: sesiones.length },
        sessions: sesiones,
        toolOutputCompaction: { decisions: 0, applied: 0, byReason: {}, appliedTokensBefore: 0, appliedTokensAfter: 0, tokenBasis: "estimated" },
      }),
      { status: 200 },
    );
  }) as typeof fetch;
  const s = crearServidorMcp({ gateway: "http://127.0.0.1:19160", version: "1.2.9", fetch: pedir });
  const costes = async () => {
    const r = JSON.parse((await s.manejar(rpc(1, "session_costs")))!) as Record<string, any>;
    return r.result as { isError: boolean; structuredContent: Record<string, any>; content: Array<{ text: string }> };
  };
  return { costes, pedidas };
}

const SESION = {
  sessionId: "sess-normal",
  requests: { total: 4, metered: 4, notMetered: 0, pending: 0 },
  costByBasis: { measured: { requests: 4, actualUsd: 0.25, baselineUsd: 0.25, netSavingsUsd: 0 } },
  notMeteredReasons: {},
  models: { "claude-opus-5-5": 3, "claude-haiku-5-5": 1 },
};

describe("resumenCuentaTodo: desde qué versión el resumen cuenta todo el tráfico", () => {
  it.each([
    ["1.2.9", true],
    ["1.2.10", true],
    ["1.3.0", true],
    ["2.0.0", true],
    ["v1.2.9", true],
    ["1.2.9-rc.1", true],
    ["1.2.8", false],
    ["1.1.99", false],
    ["0.5.1", false],
  ])("%s → %s", (v, esperado) => {
    expect(resumenCuentaTodo(v)).toBe(esperado);
  });

  it.each([undefined, null, "", "desconocida", "1.2", 129, {}])("una versión que no se entiende (%s) → null: no se afirma nada", (v) => {
    expect(resumenCuentaTodo(v)).toBeNull();
  });
});

describe("session_costs contra un gateway 1.2.9: tráfico normal de Claude Code, sin x-bvsala-report", () => {
  it("devuelve las sesiones y dice que cuenta TODA petición de inferencia", async () => {
    const { costes, pedidas } = mcpContra("1.2.9", [SESION]);
    const r = await costes();
    expect(r.isError).toBe(false);
    expect(r.structuredContent.sessions).toEqual([SESION]);
    expect(JSON.parse(r.content[0]!.text)).toEqual(r.structuredContent);
    const nota = r.structuredContent.note as string;
    expect(nota).toContain("Every inference request that went through this gateway is counted, whether or not it asked for a report");
    expect(nota).toContain("the last 512 requests, 60 minutes at most");
    expect(nota).toContain("not your whole bill");
    expect(nota).toContain("never added across bases");
    // Ya no dice que solo cuenta lo que lleva la cabecera: en este gateway no es verdad.
    expect(nota).not.toMatch(/Only requests sent with the header|older than 1\.2\.9/);
    expect(pedidas.sort()).toEqual(["/_bvsala/v1/status", "/_bvsala/v1/summary"]);
  });

  it("sin tráfico en la ventana lo dice, y dice qué mirar (el terminal no apunta aquí; cada `bvsala claude` tiene su puerto)", async () => {
    const { costes } = mcpContra("1.2.9", []);
    const nota = (await costes()).structuredContent.note as string;
    expect(nota).toContain("No request is in the window");
    expect(nota).toContain("the terminal is not pointed at it");
    expect(nota).toContain("each `bvsala claude` starts its own gateway on its own port");
    expect(nota).not.toContain("ANTHROPIC_CUSTOM_HEADERS");
  });
});

describe("session_costs contra un gateway anterior (1.2.8): vacío con Claude Code de fábrica", () => {
  it("dice por qué sale vacío y las dos formas de arreglarlo", async () => {
    const { costes } = mcpContra("1.2.8", []);
    const r = await costes();
    expect(r.isError).toBe(false);
    expect(r.structuredContent.sessions).toEqual([]);
    const nota = r.structuredContent.note as string;
    expect(nota).toContain("No sessions here does not mean no traffic.");
    expect(nota).toContain("This gateway is older than 1.2.9: its summary only counts requests sent with the header x-bvsala-report: 1");
    expect(nota).toContain("npm i -g @bivelio/savings-layer@latest");
    expect(nota).toContain('ANTHROPIC_CUSTOM_HEADERS="x-bvsala-report: 1"');
    expect(nota).not.toContain("Every inference request");
  });

  it("con sesiones (alguien sí mandó la cabecera) sigue avisando de que no es todo el tráfico", async () => {
    const { costes } = mcpContra("1.2.8", [SESION]);
    const nota = (await costes()).structuredContent.note as string;
    expect(nota).not.toContain("No sessions here does not mean no traffic.");
    expect(nota).toContain("only counts requests sent with the header x-bvsala-report: 1");
  });
});

describe("session_costs cuando no se sabe la versión del gateway", () => {
  it.each([
    ["el estado no contesta", "1.2.9", true],
    ["la versión no se entiende", "mi-fork", false],
  ])("%s: da los datos y NO afirma qué cuenta", async (_n, version, roto) => {
    const { costes } = mcpContra(version, [SESION], roto);
    const r = await costes();
    expect(r.isError).toBe(false);
    expect(r.structuredContent.sessions).toEqual([SESION]);
    const nota = r.structuredContent.note as string;
    expect(nota).toContain("did not report a version this server understands");
    expect(nota).not.toContain("Every inference request that went through this gateway is counted");
  });
});

describe("notaDeCostes es pura y usa la ventana que el gateway declara", () => {
  it("los límites salen del resumen, no de una constante de este servidor", () => {
    expect(notaDeCostes(true, { reports: 3, capacity: 2048, maxAgeMinutes: 30 }, 1)).toContain("the last 2048 requests, 30 minutes at most");
  });
});
