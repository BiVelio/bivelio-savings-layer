import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";

import { CABECERA_ID_DE_PETICION, CABECERA_PIDE_INFORME, type InformeLocal } from "../gateway/informes-locales.js";
import {
  MOTIVO_CORTE_DEL_PROVEEDOR,
  TIMEOUT_UPSTREAM_POR_DEFECTO_MS,
  VARIABLE_TIMEOUT_UPSTREAM,
  arrancarGateway,
  leerTimeoutDeUpstream,
  motivoDeTiempoAgotado,
} from "../gateway/servidor.js";
import { reiniciarAvisos } from "../src/util/warn-once.js";
import { CIERRE, DELTA, DELTA_FINAL, INICIO_SSE, cerrarRecursos, dormir, ev, hasta, pedir, servidor, type Recurso } from "./helpers/naturalidad.js";

/**
 * 1.2.9 · LOS TIEMPOS DE ESPERA HACIA EL PROVEEDOR (incidente del 14-12-2026).
 *
 * Hasta la 1.2.8 el fetch al proveedor no fijaba ningún tiempo: regían los
 * 300 s de Node. Medido aquel día con la 1.2.8 publicada: un proveedor que
 * tarda 360 s en mandar las cabeceras (una respuesta sin stream de un modelo
 * que razona largo) daba «502 upstream unreachable» a los 300,8 s, y 360 s sin
 * un byte a mitad de stream cortaban la conexión sin código HTTP y con el log
 * culpando al proveedor. Directo al proveedor, las dos respuestas llegaban.
 *
 * Aquí no se esperan 10 minutos: se comprueba que el defecto es 600 s y que el
 * valor configurado es el que de verdad rige (con uno corto).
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

describe("1.2.9 · el tiempo de espera hacia el proveedor: 600 s por defecto y configurable", () => {
  it("⛔ el defecto son 600 s (lo que espera el SDK oficial de Anthropic), no los 300 s de Node", () => {
    expect(TIMEOUT_UPSTREAM_POR_DEFECTO_MS).toBe(600_000);
    expect(leerTimeoutDeUpstream(undefined)).toEqual({ ok: true, ms: 600_000 });
    expect(leerTimeoutDeUpstream("")).toEqual({ ok: true, ms: 600_000 });
    expect(VARIABLE_TIMEOUT_UPSTREAM).toBe("BVSALA_GATEWAY_UPSTREAM_TIMEOUT_MS");
  });

  it("la variable: milisegundos enteros, 0 quita el límite, y lo ilegible es un error dicho (nunca un defecto en silencio)", () => {
    expect(leerTimeoutDeUpstream("900000")).toEqual({ ok: true, ms: 900_000 });
    expect(leerTimeoutDeUpstream(" 1500 ")).toEqual({ ok: true, ms: 1500 });
    expect(leerTimeoutDeUpstream("0")).toEqual({ ok: true, ms: 0 });
    for (const malo of ["10m", "-5", "1.5", "600s", "abc"]) {
      const r = leerTimeoutDeUpstream(malo);
      expect(r.ok, malo).toBe(false);
      if (!r.ok) {
        expect(r.error).toContain("BVSALA_GATEWAY_UPSTREAM_TIMEOUT_MS must be a whole number of milliseconds");
        // El valor mal puesto no se repite: una clave pegada en la variable equivocada no acaba en stderr.
        expect(r.error).not.toContain(malo);
      }
    }
  });

  it("⛔ el agente que viaja con CADA fetch al proveedor lleva los 600 s por defecto en cabeceras y en cuerpo", async () => {
    const up = await servidor(recursos, (_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end("{}");
    });
    const vistos: unknown[] = [];
    const espia: typeof fetch = (url, init) => {
      vistos.push((init as { dispatcher?: unknown } | undefined)?.dispatcher);
      return fetch(url, init);
    };
    const gw = await arrancarGateway({ puerto: 0, upstream: `http://127.0.0.1:${up.puerto}`, log: () => {}, fetchImpl: espia });
    recursos.push(gw);
    expect((await pedir(gw.puerto)).estado).toBe(200);
    expect(vistos).toHaveLength(1);
    const agente = vistos[0] as Record<symbol, unknown>;
    expect(agente, "el fetch al proveedor salió sin dispatcher propio").toBeDefined();
    expect(typeof (agente as unknown as { dispatch?: unknown }).dispatch).toBe("function");
    // Las opciones con las que se construyó el Agent de undici.
    const opciones = Object.getOwnPropertySymbols(agente)
      .map((s) => agente[s])
      .find((v) => v !== null && typeof v === "object" && "headersTimeout" in (v as object)) as
      | { headersTimeout: number; bodyTimeout: number }
      | undefined;
    expect(opciones, "este Node no deja leer las opciones del Agent").toBeDefined();
    expect(opciones!.headersTimeout).toBe(600_000);
    expect(opciones!.bodyTimeout).toBe(600_000);
  });

  it("⛔ proveedor colgado antes de las cabeceras: 504 «upstream timed out after 1 s» con la forma de Anthropic, no «502 upstream unreachable»", async () => {
    // Acepta la petición y no responde nunca.
    const up = await servidor(recursos, () => {});
    const lineas: string[] = [];
    const gw = await arrancarGateway({
      puerto: 0,
      upstream: `http://127.0.0.1:${up.puerto}`,
      log: (l) => lineas.push(l),
      upstreamTimeoutMs: 1000,
    });
    recursos.push(gw);
    const r = await pedir(gw.puerto, { cabeceras: { [CABECERA_PIDE_INFORME]: "1" } });
    expect(r.estado).toBe(504);
    // undici mira sus temporizadores cada segundo: 1 s configurado son entre 1 y ~2,5 s reales. Jamás 300.
    expect(r.ms).toBeGreaterThanOrEqual(900);
    expect(r.ms).toBeLessThan(6000);
    const cuerpo = JSON.parse(r.cuerpo) as { type: string; error: { type: string; message: string } };
    expect(cuerpo.type).toBe("error");
    expect(cuerpo.error.type).toBe("timeout_error");
    expect(cuerpo.error.message).toContain("bvsala gateway: upstream timed out after 1 s");
    expect(cuerpo.error.message).toContain("the gateway stopped waiting (the provider did not cut it)");
    expect(cuerpo.error.message).toContain("BVSALA_GATEWAY_UPSTREAM_TIMEOUT_MS");
    expect(cuerpo.error.message).not.toContain("unreachable");
    expect(cuerpo.error.message).not.toMatch(/TypeError|fetch failed/);
    // El cliente puede casar la petición con su informe: el 504 lleva el id.
    const id = r.cabeceras[CABECERA_ID_DE_PETICION] as string;
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    const informe = (await (await fetch(`http://127.0.0.1:${gw.puerto}/_bvsala/v1/reports/${id}?wait_ms=2000`)).json()) as InformeLocal;
    expect(informe.status).toBe("not_metered");
    expect(informe.reason).toBe("the gateway timed out after 1 s waiting for the provider's answer");
    const todo = lineas.join("\n");
    expect(todo).toContain("[gateway] POST /v1/messages → 504 upstream timed out after 1 s: ");
    expect(todo).toContain("HeadersTimeoutError");
    expect(todo).not.toContain("upstream unreachable");
  });

  it("⛔ las cabeceras del proveedor llegan al cliente EN CUANTO llegan (flushHeaders), no con el primer byte del cuerpo", async () => {
    const up = await servidor(recursos, async (_req, res) => {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.flushHeaders();
      await dormir(1200);
      res.end(INICIO_SSE + DELTA("hola") + DELTA_FINAL + CIERRE);
    });
    const gw = await arrancarGateway({ puerto: 0, upstream: `http://127.0.0.1:${up.puerto}`, log: () => {} });
    recursos.push(gw);
    const r = await pedir(gw.puerto);
    expect(r.estado).toBe(200);
    expect(r.fin).toBe("end");
    // Hasta la 1.2.8 el 200 llegaba a los ~1200 ms, con el primer trozo.
    expect(r.msCabeceras!).toBeLessThan(700);
    expect(r.ms).toBeGreaterThanOrEqual(1100);
    expect(r.cuerpo).toContain("message_stop");
  });

  it("⛔ silencio a mitad de stream más largo que el límite: el cliente ya vio el 200, ve el corte, y log e informe dicen que esperó el GATEWAY", async () => {
    const up = await servidor(recursos, (_req, res) => {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write(INICIO_SSE + DELTA("uno "));
      // …y se queda mudo con el stream abierto.
    });
    const lineas: string[] = [];
    const gw = await arrancarGateway({
      puerto: 0,
      upstream: `http://127.0.0.1:${up.puerto}`,
      log: (l) => lineas.push(l),
      upstreamTimeoutMs: 1000,
    });
    recursos.push(gw);
    const r = await pedir(gw.puerto, { cabeceras: { [CABECERA_PIDE_INFORME]: "1" } });
    expect(r.estado).toBe(200);
    expect(r.msCabeceras!).toBeLessThan(700);
    expect(r.fin).toBe("corte");
    expect(r.ms).toBeGreaterThanOrEqual(900);
    expect(r.ms).toBeLessThan(6000);
    const motivo = motivoDeTiempoAgotado(1000);
    expect(motivo).toBe("the gateway timed out after 1 s without data from the provider, before its final usage");
    const linea = lineas.find((l) => l.includes("not metered"));
    expect(linea, lineas.join("\n")).toBeDefined();
    expect(linea).toContain(`[gateway] POST /v1/messages → 200 (stream) · not metered: ${motivo} · detail: `);
    expect(linea).toContain("BodyTimeoutError");
    // No se culpa al proveedor de un corte que hizo el gateway.
    expect(lineas.join("\n")).not.toContain(MOTIVO_CORTE_DEL_PROVEEDOR);
    const id = r.cabeceras[CABECERA_ID_DE_PETICION] as string;
    const informe = (await (await fetch(`http://127.0.0.1:${gw.puerto}/_bvsala/v1/reports/${id}?wait_ms=2000`)).json()) as InformeLocal;
    expect(informe.reason).toBe(motivo);
    expect(gw.medicion().noMedidas).toEqual({ [motivo]: 1 });
  });

  it("un stream MÁS LARGO que el límite pero con bytes regulares (pings) pasa entero: el límite es de silencio, no de duración", async () => {
    const up = await servidor(recursos, async (_req, res) => {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write(INICIO_SSE);
      for (let i = 0; i < 9; i++) {
        await dormir(300);
        res.write(ev("ping"));
      }
      res.end(DELTA("fin") + DELTA_FINAL + CIERRE);
    });
    const lineas: string[] = [];
    const gw = await arrancarGateway({
      puerto: 0,
      upstream: `http://127.0.0.1:${up.puerto}`,
      log: (l) => lineas.push(l),
      upstreamTimeoutMs: 1000,
    });
    recursos.push(gw);
    const r = await pedir(gw.puerto);
    expect(r.fin).toBe("end");
    expect(r.ms).toBeGreaterThanOrEqual(2600);
    expect(r.cuerpo).toContain("message_stop");
    expect(await hasta(() => gw.medicion().medidas === 1)).toBe(true);
    expect(lineas.join("\n")).not.toContain("timed out");
  });

  it("una respuesta SIN stream que tarda más que los 300 s de antes ya no depende de Node: con el límite por encima, llega", async () => {
    // El mismo caso del incidente a escala: el proveedor tarda 1,5 s en mandar
    // las cabeceras; con un límite de 1 s daría 504 (test de arriba) y con uno
    // de 3 s llega entera. Es el límite configurado el que manda.
    const up = await servidor(recursos, async (_req, res) => {
      await dormir(1500);
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ id: "msg_lenta", type: "message", model: "claude-sonnet-4-6", content: [], usage: { input_tokens: 5, output_tokens: 9 } }));
    });
    const gw = await arrancarGateway({ puerto: 0, upstream: `http://127.0.0.1:${up.puerto}`, log: () => {}, upstreamTimeoutMs: 3000 });
    recursos.push(gw);
    const r = await pedir(gw.puerto, { cuerpo: JSON.stringify({ model: "claude-sonnet-4-6", max_tokens: 50, messages: [] }) });
    expect(r.estado).toBe(200);
    expect(r.ms).toBeGreaterThanOrEqual(1400);
    expect(JSON.parse(r.cuerpo)).toMatchObject({ id: "msg_lenta" });
    expect(gw.medicion().medidas).toBe(1);
  });
});
