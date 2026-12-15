import { createServer, type Server } from "node:http";

import { afterEach, describe, expect, it } from "vitest";

import { CanalDeEntitlements, LINEA_CANAL_DE_VUELTA, LINEA_CANAL_SIN_FEATURES, lineaDeVuelta } from "../gateway/entitlements.js";
import {
  CABECERA_GATEWAY_VIVO,
  arrancarGateway,
  esRaizSinRespuesta,
  valorDeGatewayVivo,
  type GatewayArrancado,
} from "../gateway/servidor.js";
import { testLicense } from "./helpers/test-license.js";

/**
 * Dos hallazgos de la auditoría del 15-12-2026 que acaban en lo que el usuario
 * VE (o no ve) en la terminal:
 *
 *   · paquete-H3 · «savings features disabled (fail-closed)» y el 401 de una
 *     clave que ya no vale salían por `log`, y en los envoltorios (`bvsala
 *     claude`…) `log` está callado salvo con BVSALA_GATEWAY_LOG=1: la licencia
 *     de pago se quedaba sin palancas y nadie lo leía. Ahora salen por `warn`,
 *     una vez por caída, con la vuelta a la normalidad también dicha.
 *   · paquete-H7 · `GET /` se reenvía al proveedor (Ollama responde «Ollama is
 *     running» y eso no se toca), pero los proveedores grandes responden a la
 *     raíz con un error (2026-12-15, sin clave: Anthropic y Gemini 404 sin
 *     cuerpo, OpenAI 421, DeepSeek 401) y quien prueba el gateway con un curl
 *     cree que está roto. Con un 4xx del proveedor a la raíz, y solo con él, va
 *     una cabecera que dice que el gateway está vivo y dónde está su estado.
 */

let recursos: (Server | GatewayArrancado)[] = [];
afterEach(async () => {
  for (const r of recursos) {
    if ("cerrar" in r) await r.cerrar();
    else await new Promise((res) => r.close(res));
  }
  recursos = [];
});

const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

function servidor(manejar: (metodo: string, ruta: string) => { estado: number; cuerpo: string; tipo?: string }): Promise<number> {
  return new Promise((resolve) => {
    const s = createServer(async (req, res) => {
      for await (const _ of req) {
        /* consumir */
      }
      const r = manejar(req.method ?? "GET", req.url ?? "/");
      res.writeHead(r.estado, { "content-type": r.tipo ?? "application/json" });
      res.end(req.method === "HEAD" ? undefined : r.cuerpo);
    });
    recursos.push(s);
    s.listen(0, "127.0.0.1", () => resolve((s.address() as { port: number }).port));
  });
}

// ── paquete-H3 ──────────────────────────────────────────────────────────────

describe("CanalDeEntitlements · lo que el usuario no puede perderse sale por `avisar`", () => {
  const URL_FALSA = "http://127.0.0.1:1/api/org/entitlements";

  it("⛔ con licencia de pago, el canal caído dice «disabled (fail-closed)» por `avisar`, UNA vez por caída, y su vuelta también", async () => {
    let estado = 503;
    const avisos: string[] = [];
    const log: string[] = [];
    const canal = new CanalDeEntitlements({
      url: URL_FALSA,
      serviceAccountKey: "bvk_x",
      fetchImpl: (async () =>
        new Response(JSON.stringify(estado === 200 ? { features: ["context_elision"], refreshAfterSeconds: 300 } : { error: "x" }), {
          status: estado,
        })) as typeof fetch,
      log: (l) => log.push(l),
      avisar: (l) => avisos.push(l),
      palancasDependen: () => true,
    });
    for (let i = 0; i < 4; i++) await canal.refrescar();
    expect(avisos.filter((l) => l.includes("savings features disabled (fail-closed)"))).toHaveLength(1);
    expect(log.filter((l) => l.includes("fail-closed"))).toEqual([]);

    estado = 200;
    await canal.refrescar();
    await canal.refrescar();
    expect(avisos.filter((l) => l === LINEA_CANAL_DE_VUELTA)).toHaveLength(1);
    expect(canal.tiene("context_elision")).toBe(true);

    // Otra caída es otro aviso (y otra vuelta).
    estado = 500;
    await canal.refrescar();
    await canal.refrescar();
    expect(avisos.filter((l) => l.includes("savings features disabled (fail-closed)"))).toHaveLength(2);
    estado = 200;
    await canal.refrescar();
    expect(avisos.filter((l) => l === LINEA_CANAL_DE_VUELTA)).toHaveLength(2);
  });

  it("⛔ el 401 (clave que ya no vale) también sale por `avisar`, una vez", async () => {
    const avisos: string[] = [];
    const log: string[] = [];
    const canal = new CanalDeEntitlements({
      url: URL_FALSA,
      serviceAccountKey: "bvk_x",
      fetchImpl: (async () => new Response("{}", { status: 401 })) as typeof fetch,
      log: (l) => log.push(l),
      avisar: (l) => avisos.push(l),
    });
    for (let i = 0; i < 3; i++) await canal.refrescar();
    expect(avisos.filter((l) => l.includes("no longer recognised"))).toHaveLength(1);
    expect(log).toEqual([]);
  });

  it("con Medir (o sin licencia) la nube caída no apaga nada: esa línea sigue en `log`, sin pintar encima del terminal, y no hay «back»", async () => {
    let estado = 503;
    const avisos: string[] = [];
    const log: string[] = [];
    const canal = new CanalDeEntitlements({
      url: URL_FALSA,
      serviceAccountKey: "bvk_x",
      fetchImpl: (async () => new Response(JSON.stringify({ features: [], refreshAfterSeconds: 300 }), { status: estado })) as typeof fetch,
      log: (l) => log.push(l),
      avisar: (l) => avisos.push(l),
      palancasDependen: () => false,
    });
    await canal.refrescar();
    await canal.refrescar();
    expect(log.filter((l) => l.includes("the free Measure license keeps the levers working"))).toHaveLength(1);
    estado = 200;
    await canal.refrescar();
    expect(avisos).toEqual([]);
  });

  // «back to normal» solo cuando lo es. Un 200 que trae `reason` (org bloqueada,
  // licencia revocada) o una lista vacía con licencia de pago NO es la
  // normalidad: hasta el arreglo de la revisión del 15-12-2026 salía igual.
  function canalQueVuelveCon(cuerpo: unknown, opciones: { estadoCaida: number; palancasDependen: boolean }) {
    let estado = opciones.estadoCaida;
    const avisos: string[] = [];
    const canal = new CanalDeEntitlements({
      url: URL_FALSA,
      serviceAccountKey: "bvk_x",
      fetchImpl: (async () => new Response(estado === 200 ? JSON.stringify(cuerpo) : "{}", { status: estado })) as typeof fetch,
      log: () => {},
      avisar: (l) => avisos.push(l),
      palancasDependen: () => opciones.palancasDependen,
    });
    return {
      avisos,
      canal,
      volver: () => {
        estado = 200;
      },
    };
  }

  it("⛔ la vuelta con `reason` (org bloqueada) NO dice «back to normal»: lo dice la transición de licencia", async () => {
    const c = canalQueVuelveCon({ features: [], reason: "org-blocked", refreshAfterSeconds: 300 }, { estadoCaida: 503, palancasDependen: true });
    await c.canal.refrescar();
    c.volver();
    await c.canal.refrescar();
    expect(c.canal.blockReason()).toBe("org-blocked");
    expect(c.avisos.some((l) => l.includes("back to normal"))).toBe(false);
    expect(c.avisos).toHaveLength(1); // solo el «disabled (fail-closed)» de la caída
    // Aunque la lista traiga features: con `reason` el gateway responde 402.
    const d = canalQueVuelveCon({ features: ["context_elision"], reason: "license-revoked" }, { estadoCaida: 500, palancasDependen: true });
    await d.canal.refrescar();
    d.volver();
    await d.canal.refrescar();
    expect(d.avisos.some((l) => l.includes("back to normal"))).toBe(false);
  });

  it("⛔ la vuelta con `features: []` y licencia de pago dice que las palancas siguen apagadas, no «back to normal»", async () => {
    const c = canalQueVuelveCon({ features: [], refreshAfterSeconds: 300 }, { estadoCaida: 503, palancasDependen: true });
    await c.canal.refrescar();
    c.volver();
    await c.canal.refrescar();
    await c.canal.refrescar();
    expect(c.avisos.filter((l) => l === LINEA_CANAL_SIN_FEATURES)).toHaveLength(1);
    expect(c.avisos.some((l) => l.includes("back to normal"))).toBe(false);
  });

  it("con Medir, tras un 401 avisado, una lista vacía SÍ es la normalidad (las palancas no cuelgan de ella)", async () => {
    const c = canalQueVuelveCon({ features: [], refreshAfterSeconds: 300 }, { estadoCaida: 401, palancasDependen: false });
    await c.canal.refrescar();
    c.volver();
    await c.canal.refrescar();
    expect(c.avisos.filter((l) => l === LINEA_CANAL_DE_VUELTA)).toHaveLength(1);
  });

  it("lineaDeVuelta, la regla sola", () => {
    expect(lineaDeVuelta(null, 2, true)).toBe(LINEA_CANAL_DE_VUELTA);
    expect(lineaDeVuelta(null, 0, false)).toBe(LINEA_CANAL_DE_VUELTA);
    expect(lineaDeVuelta(null, 0, true)).toBe(LINEA_CANAL_SIN_FEATURES);
    expect(lineaDeVuelta("org-blocked", 2, true)).toBeNull();
    expect(lineaDeVuelta("license-expired", 0, false)).toBeNull();
  });

  it("sin `avisar`, todo sigue saliendo por `log` (quien construye el canal a mano no pierde nada)", async () => {
    const log: string[] = [];
    const canal = new CanalDeEntitlements({
      url: URL_FALSA,
      serviceAccountKey: "bvk_x",
      fetchImpl: (async () => new Response("{}", { status: 503 })) as typeof fetch,
      log: (l) => log.push(l),
    });
    await canal.refrescar();
    expect(log.filter((l) => l.includes("savings features disabled (fail-closed)"))).toHaveLength(1);
  });
});

describe("arrancarGateway · el fail-closed de la licencia de pago llega a `warn` aunque el log esté callado", () => {
  it("⛔ plataforma respondiendo 503, `log` mudo (como un envoltorio): UNA línea por `warn`, y el tráfico sigue", async () => {
    const plataforma = await servidor((_m, ruta) =>
      ruta === "/api/org/entitlements" ? { estado: 503, cuerpo: '{"error":"down"}' } : { estado: 202, cuerpo: '{"ingested":0}' },
    );
    const upstream = await servidor(() => ({
      estado: 200,
      cuerpo: JSON.stringify({ id: "m", type: "message", usage: { input_tokens: 10, output_tokens: 2 } }),
    }));
    const avisos: string[] = [];
    const g = await arrancarGateway({
      license: testLicense(),
      puerto: 0,
      upstream: `http://127.0.0.1:${upstream}`,
      serviceAccountKey: "bvk_test",
      meteringUrl: `http://127.0.0.1:${plataforma}/api/metering/usage`,
      entitlementsTtlMs: 30,
      log: () => {},
      warn: (l) => avisos.push(l),
    });
    recursos.push(g);
    for (let i = 0; i < 4; i++) {
      await dormir(50);
      const r = await fetch(`http://127.0.0.1:${g.puerto}/v1/messages`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ model: "claude-sonnet-4-5", max_tokens: 8, messages: [{ role: "user", content: "hola" }] }),
      });
      expect(r.status).toBe(200);
      await r.text();
    }
    expect(avisos.filter((l) => l.includes("savings features disabled (fail-closed)"))).toHaveLength(1);
  });
});

// ── paquete-H7 ──────────────────────────────────────────────────────────────

describe("GET / · el gateway no tapa la raíz del proveedor, pero dice que está vivo cuando el proveedor responde con un 4xx", () => {
  async function gatewayHacia(upstream: number, log: string[]): Promise<GatewayArrancado> {
    const g = await arrancarGateway({
      license: testLicense(),
      puerto: 0,
      upstream: `http://127.0.0.1:${upstream}`,
      log: (l) => log.push(l),
    });
    recursos.push(g);
    return g;
  }

  it("la regla, sola: raíz, GET o HEAD, un 4xx del proveedor; nada más", () => {
    // Lo que responden hoy a la raíz, sin clave: Anthropic y Gemini 404, OpenAI
    // 421, DeepSeek 401. Con cualquiera de ellos, la pista.
    for (const estado of [400, 401, 403, 404, 405, 421, 499]) {
      expect(esRaizSinRespuesta("GET", "/", estado), String(estado)).toBe(true);
      expect(esRaizSinRespuesta("HEAD", "/", estado), String(estado)).toBe(true);
    }
    // Ollama («Ollama is running», 200), una redirección o un 5xx: sin pista.
    for (const estado of [200, 204, 301, 302, 399, 500, 502, 503]) {
      expect(esRaizSinRespuesta("GET", "/", estado), String(estado)).toBe(false);
    }
    expect(esRaizSinRespuesta("POST", "/", 404)).toBe(false);
    expect(esRaizSinRespuesta("POST", "/", 421)).toBe(false);
    expect(esRaizSinRespuesta("GET", "/v1/models", 404)).toBe(false);
    expect(esRaizSinRespuesta("GET", "/v1/models", 401)).toBe(false);
    expect(valorDeGatewayVivo(404)).toMatch(/^bvsala \S+ is running; this 404 comes from the provider; gateway status: GET \/_bvsala\/v1\/status$/);
    expect(valorDeGatewayVivo(421)).toMatch(/; this 421 comes from the provider;/);
    // Una cabecera HTTP: solo ASCII imprimible.
    expect(valorDeGatewayVivo(401)).toMatch(/^[\x20-\x7e]+$/);
  });

  it("⛔ el proveedor responde 404 en «/» (Anthropic, Gemini): el 404 y su cuerpo llegan igual, con la cabecera y la pista en el log", async () => {
    const upstream = await servidor(() => ({ estado: 404, cuerpo: '{"error":"not found"}' }));
    const log: string[] = [];
    const g = await gatewayHacia(upstream, log);
    const r = await fetch(`http://127.0.0.1:${g.puerto}/`);
    expect(r.status).toBe(404);
    expect(await r.text()).toBe('{"error":"not found"}');
    expect(r.headers.get(CABECERA_GATEWAY_VIVO)).toBe(valorDeGatewayVivo(404));
    expect(log.find((l) => l.includes("GET / → 404"))).toContain("this gateway is running; its status is at /_bvsala/v1/status");

    const h = await fetch(`http://127.0.0.1:${g.puerto}/`, { method: "HEAD" });
    expect(h.status).toBe(404);
    expect(h.headers.get(CABECERA_GATEWAY_VIVO)).toBe(valorDeGatewayVivo(404));
  });

  it.each([
    [421, "OpenAI", '{"error":{"message":"Misdirected Request"}}'],
    [401, "DeepSeek", '{"error":{"message":"Authentication Fails"}}'],
  ])("⛔ el proveedor responde %i en «/» (%s): el código y su cuerpo llegan igual, con la cabecera y la pista en el log", async (estado, _quien, cuerpo) => {
    const upstream = await servidor(() => ({ estado, cuerpo }));
    const log: string[] = [];
    const g = await gatewayHacia(upstream, log);
    const r = await fetch(`http://127.0.0.1:${g.puerto}/`);
    expect(r.status).toBe(estado);
    expect(await r.text()).toBe(cuerpo);
    expect(r.headers.get(CABECERA_GATEWAY_VIVO)).toBe(valorDeGatewayVivo(estado));
    expect(log.find((l) => l.includes(`GET / → ${estado}`))).toContain("this gateway is running; its status is at /_bvsala/v1/status");
  });

  it("un 5xx del proveedor en «/» viaja sin la pista: no se puede decir que todo va bien", async () => {
    const upstream = await servidor(() => ({ estado: 503, cuerpo: "{}" }));
    const g = await gatewayHacia(upstream, []);
    const r = await fetch(`http://127.0.0.1:${g.puerto}/`);
    expect(r.status).toBe(503);
    await r.text();
    expect(r.headers.get(CABECERA_GATEWAY_VIVO)).toBeNull();
  });

  it("⛔ Ollama en «/»: «Ollama is running» llega tal cual, sin cabecera nuestra", async () => {
    const upstream = await servidor(() => ({ estado: 200, cuerpo: "Ollama is running", tipo: "text/plain; charset=utf-8" }));
    const log: string[] = [];
    const g = await gatewayHacia(upstream, log);
    const r = await fetch(`http://127.0.0.1:${g.puerto}/`);
    expect(r.status).toBe(200);
    expect(await r.text()).toBe("Ollama is running");
    expect(r.headers.get(CABECERA_GATEWAY_VIVO)).toBeNull();
  });

  it("un 404 en otra ruta, o un POST a «/», viaja sin cabecera: la pista es solo para quien prueba la raíz", async () => {
    const upstream = await servidor(() => ({ estado: 404, cuerpo: "{}" }));
    const g = await gatewayHacia(upstream, []);
    const otra = await fetch(`http://127.0.0.1:${g.puerto}/v1/nada`);
    expect(otra.status).toBe(404);
    await otra.text();
    expect(otra.headers.get(CABECERA_GATEWAY_VIVO)).toBeNull();
    const post = await fetch(`http://127.0.0.1:${g.puerto}/`, { method: "POST", body: "{}" });
    expect(post.status).toBe(404);
    await post.text();
    expect(post.headers.get(CABECERA_GATEWAY_VIVO)).toBeNull();
  });

  it("el estado del gateway sigue en /_bvsala/v1/status, sin pasar por el proveedor", async () => {
    let llamadas = 0;
    const upstream = await servidor(() => {
      llamadas += 1;
      return { estado: 404, cuerpo: "{}" };
    });
    const g = await gatewayHacia(upstream, []);
    const r = await fetch(`http://127.0.0.1:${g.puerto}/_bvsala/v1/status`);
    expect(r.status).toBe(200);
    await r.text();
    expect(llamadas).toBe(0);
  });
});
