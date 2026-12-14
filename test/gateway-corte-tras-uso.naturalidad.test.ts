import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";

import { CABECERA_ID_DE_PETICION, CABECERA_PIDE_INFORME, type InformeLocal } from "../gateway/informes-locales.js";
import { ObservadorSse, costeMedido } from "../gateway/medidor.js";
import { resumenDeMedicion } from "../gateway/recuento.js";
import { MOTIVO_CORTE_DEL_PROVEEDOR, arrancarGateway } from "../gateway/servidor.js";
import { reiniciarAvisos } from "../src/util/warn-once.js";
import { DELTA, DELTA_FINAL, INICIO_SSE, MODELO, USO_FINAL, cerrarRecursos, hasta, pedir, servidor, type Recurso } from "./helpers/naturalidad.js";

/**
 * 1.2.9 · UN CORTE DESPUÉS DEL CONSUMO FINAL SE MIDE (hallazgo 12 del incidente
 * del 14-12-2026).
 *
 * Anthropic manda el consumo definitivo en `message_delta` y después un
 * `message_stop` vacío. Si la conexión se corta entre los dos, la respuesta
 * está generada y facturada entera. Hasta la 1.2.8 quedaba «not metered: the
 * provider cut the answer before its final usage», que no era verdad: el
 * consumo final había llegado. Reproducido con la 1.2.8 publicada (modo
 * `corte-tras-uso` de la batería).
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

describe("1.2.9 · ObservadorSse.usoFinalDelProveedor — el contador final, aunque falte message_stop", () => {
  const inicio = 'event: message_start\ndata: {"type":"message_start","message":{"usage":{"input_tokens":10,"output_tokens":1}}}\n\n';
  const delta = 'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":42}}\n\n';

  it("⛔ con el message_delta y su usage ya hay contador final; el estricto (usageFinal) sigue pidiendo message_stop", () => {
    const o = new ObservadorSse();
    o.observar(inicio);
    expect(o.usoFinalDelProveedor()).toBeNull();
    const cortado = new ObservadorSse();
    cortado.observar(inicio + delta);
    expect(cortado.usoFinalDelProveedor()).toEqual({ input_tokens: 10, output_tokens: 42 });
    // La respuesta no está COMPLETA: las reglas que lo exigen (gemelas por referencia) no cambian.
    expect(cortado.usageFinal()).toBeNull();
  });

  it("solo con message_start (output_tokens: 1 de marcador) no hay nada que medir", () => {
    const o = new ObservadorSse();
    o.observar(inicio + 'event: content_block_delta\ndata: {"delta":{"type":"text_delta","text":"hola"}}\n\n');
    expect(o.usage()).toEqual({ input_tokens: 10, output_tokens: 1 });
    expect(o.usoFinalDelProveedor()).toBeNull();
  });

  it("un message_delta SIN usage (o con uno que no es un objeto) no cuenta como contador final", () => {
    const sin = new ObservadorSse();
    sin.observar(inicio + 'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn"}}\n\n');
    expect(sin.usoFinalDelProveedor()).toBeNull();
    const raro = new ObservadorSse();
    raro.observar(inicio + 'event: message_delta\ndata: {"type":"message_delta","usage":"no-es-objeto"}\n\n');
    expect(raro.usoFinalDelProveedor()).toBeNull();
    const partido = new ObservadorSse();
    partido.observar(inicio + 'event: message_delta\ndata: {"type":"message_delta","usage":{"output_to');
    expect(partido.usoFinalDelProveedor()).toBeNull();
  });

  it("con el stream completo, los dos dicen lo mismo", () => {
    const o = new ObservadorSse();
    o.observar(inicio + delta + "event: message_stop\ndata: {}\n\n");
    expect(o.usoFinalDelProveedor()).toEqual(o.usageFinal());
    expect(o.usageFinal()).toEqual({ input_tokens: 10, output_tokens: 42 });
  });
});

describe("1.2.9 · el proveedor corta tras el message_delta con usage y antes de message_stop", () => {
  /** Todo hasta el message_delta con su usage, y un reset del socket sin message_stop. */
  const upstreamQueCortaTrasElUso = (rst: boolean) =>
    servidor(recursos, (_req, res) => {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write(INICIO_SSE + DELTA("hola") + DELTA_FINAL);
      setTimeout(() => (rst ? res.socket?.resetAndDestroy() : res.destroy()), 30);
    });

  for (const rst of [true, false]) {
    it(`⛔ (${rst ? "RST" : "FIN"}) se mide con ese usage: log, informe y resumen; el cliente sigue viendo el corte`, async () => {
      const up = await upstreamQueCortaTrasElUso(rst);
      const lineas: string[] = [];
      const gw = await arrancarGateway({ puerto: 0, upstream: `http://127.0.0.1:${up.puerto}`, log: (l) => lineas.push(l) });
      recursos.push(gw);
      const r = await pedir(gw.puerto, { cabeceras: { [CABECERA_PIDE_INFORME]: "1" } });
      expect(r.estado).toBe(200);
      // El cliente ve el corte de transporte, como lo vería sin gateway: no un final falso.
      expect(r.fin).toBe("corte");
      expect(r.cuerpo).toContain("message_delta");
      expect(r.cuerpo).not.toContain("message_stop");

      const id = r.cabeceras[CABECERA_ID_DE_PETICION] as string;
      const informe = (await (await fetch(`http://127.0.0.1:${gw.puerto}/_bvsala/v1/reports/${id}?wait_ms=2000`)).json()) as InformeLocal;
      expect(informe.status, JSON.stringify(informe)).toBe("metered");
      expect(informe.reason).toBeNull();
      const esperado = costeMedido(MODELO, USO_FINAL)!.costeUsd;
      expect(esperado).toBeGreaterThan(0);
      expect(informe.report!.cost.actual).toBeCloseTo(esperado, 12);

      const e = gw.medicion();
      expect(e.medidas).toBe(1);
      expect(e.noMedidas).toEqual({});
      const todo = lineas.join("\n");
      expect(todo).not.toContain("not metered");
      expect(todo).not.toContain(MOTIVO_CORTE_DEL_PROVEEDOR);
      expect(todo).toContain("→ 200 (stream) · the provider closed the connection after the final usage; metered anyway · detail: ");
      expect(todo).toMatch(/\[gateway\] POST \/v1\/messages +· claude-sonnet-4-6 · \$[\d.]+ \(in 12, .*out 7\)/);
      expect(resumenDeMedicion(e, "gateway")).not.toContain(MOTIVO_CORTE_DEL_PROVEEDOR);
    });
  }

  it("cuando de verdad NO llegó el consumo final, sigue sin medirse y el motivo es el de siempre", async () => {
    const up = await servidor(recursos, (_req, res) => {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write(INICIO_SSE + DELTA("uno ") + DELTA("dos "));
      setTimeout(() => res.socket?.resetAndDestroy(), 30);
    });
    const lineas: string[] = [];
    const gw = await arrancarGateway({ puerto: 0, upstream: `http://127.0.0.1:${up.puerto}`, log: (l) => lineas.push(l) });
    recursos.push(gw);
    const r = await pedir(gw.puerto);
    expect(r.fin).toBe("corte");
    expect(await hasta(() => lineas.some((l) => l.includes("not metered")))).toBe(true);
    expect(lineas.join("\n")).toContain(`→ 200 (stream) · not metered: ${MOTIVO_CORTE_DEL_PROVEEDOR} · detail: `);
    expect(gw.medicion().medidas).toBe(0);
    expect(gw.medicion().noMedidas).toEqual({ [MOTIVO_CORTE_DEL_PROVEEDOR]: 1 });
  });

  it("el cliente cierra tras el message_delta con usage (sin esperar a message_stop): también se mide", async () => {
    const up = await servidor(recursos, (_req, res) => {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write(INICIO_SSE + DELTA("hola") + DELTA_FINAL);
      // …y el proveedor se queda con el stream abierto: quien corta es el cliente.
    });
    const lineas: string[] = [];
    const gw = await arrancarGateway({ puerto: 0, upstream: `http://127.0.0.1:${up.puerto}`, log: (l) => lineas.push(l) });
    recursos.push(gw);
    const r = await pedir(gw.puerto, { cancelarMs: 300 });
    expect(r.estado).toBe(200);
    expect(await hasta(() => gw.medicion().medidas === 1)).toBe(true);
    expect(lineas.join("\n")).toContain("client closed after the final usage; metered anyway");
  });
});
