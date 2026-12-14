import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inspect } from "node:util";

import { describe, expect, it } from "vitest";

import { contadorEnVivo, costeParaLaCaja, frenteAlIntervaloPublicado, leerLogDelGateway, leerSalidaDeClaude, MATRIZ } from "../benchmarks/bateria-api-real/casos.js";
import { Caja } from "../benchmarks/bateria-api-real/gasto.js";
import { costeDeUso } from "../benchmarks/bateria-api-real/precios.js";
import { barrerSecretos, Clave, redactar, REDACTADO } from "../benchmarks/bateria-api-real/secretos.js";

// Claves de mentira, armadas a trozos para que no haya nada con forma de clave escrito entero.
const FALSA = ["sk-ant-", "fake-", "PRUEBA", "-0000"].join("");
const RARA = ["clave", "sin", "forma", "9f3a7c21"].join("_");

describe("batería con API real · filtro de secretos", () => {
  it("borra las formas de clave y las cabeceras de credencial", () => {
    for (const texto of [
      `error: ${FALSA} rechazada`,
      `x-api-key: ${FALSA}`,
      `{"headers":{"x-api-key":"${FALSA}","authorization":"Bearer ${FALSA}"}}`,
      `Authorization: Bearer abc.def-123`,
      `ANTHROPIC_API_KEY=${FALSA}`,
      `Incorrect API key provided: sk-proj-abcd****wxyz`,
    ]) {
      const limpio = redactar(texto);
      expect(limpio).not.toContain(FALSA);
      expect(limpio).not.toMatch(/sk-(ant|proj)-/);
      expect(limpio).not.toContain("abc.def-123");
      expect(limpio).toContain(REDACTADO);
    }
  });

  it("borra el valor exacto de una clave leída aunque no tenga forma de clave", () => {
    const c = new Clave("servicio-de-prueba", RARA);
    expect(redactar(`el hijo dijo ${RARA} sin querer`)).toBe(`el hijo dijo ${REDACTADO} sin querer`);
    expect(c.paraEntorno()).toBe(RARA);
  });

  it("una Clave no enseña su valor al serializarse", () => {
    const c = new Clave("servicio-de-prueba", FALSA);
    for (const s of [String(c), JSON.stringify({ c }), inspect(c), inspect({ c }, { depth: 5, showHidden: true }), `${c}`]) {
      expect(s).not.toContain(FALSA);
    }
    expect(Object.keys(c)).toEqual(["servicio"]);
  });

  it("no toca el texto normal", () => {
    const t = "[gateway] POST /v1/messages · claude-opus-5-5 · $0.293568 (in 2, cache↑35220 (1h 35220) cache↓0, out 590)";
    expect(redactar(t)).toBe(t);
  });
});

describe("batería con API real · tope de gasto", () => {
  it("suma lo medido y no deja pasar un caso que no cabe", () => {
    const caja = new Caja(1);
    expect(caja.cabe(0.6)).toBe(true);
    expect(caja.apuntar("a", 0.6, "prueba").acumuladoUsd).toBeCloseTo(0.6);
    expect(caja.cabe(0.5)).toBe(false);
    expect(caja.cabe(0.4)).toBe(true);
    expect(caja.techoPara(2)).toBeCloseTo(0.4);
    caja.apuntar("b", 0.4, "prueba");
    expect(caja.restanteUsd).toBeCloseTo(0);
    expect(caja.cabe(0.01)).toBe(false);
    expect(caja.techoPara(2)).toBe(0);
  });

  it("un coste ilegible cuenta como 0 y un tope inválido se rechaza", () => {
    const caja = new Caja(5);
    caja.apuntar("x", Number.NaN, "prueba");
    caja.apuntar("y", -3, "prueba");
    expect(caja.acumuladoUsd).toBe(0);
    expect(() => new Caja(0)).toThrow();
    expect(() => new Caja(Number.NaN)).toThrow();
  });

  it("la matriz declara un techo por caso que cubre su estimación", () => {
    expect(new Set(MATRIZ.map((c) => c.id)).size).toBe(MATRIZ.length);
    for (const c of MATRIZ) {
      expect(c.estimadoUsd).toBeGreaterThan(0);
      expect(c.techoUsd).toBeGreaterThanOrEqual(c.estimadoUsd);
    }
  });
});

describe("batería con API real · lectura de contadores", () => {
  it("lee del log del gateway los recibos, lo no medido y las marcas", () => {
    const log = [
      "[bvsala gateway] v1.2.8 listening on http://127.0.0.1:19501",
      "[gateway] POST /v1/messages  · claude-opus-5-5 · $0.293568 (in 2, cache↑35220 (1h 35220) cache↓0, out 590)",
      // Con la hora delante, como la escribe el build 1.2.9.
      "2026-12-14T17:13:46.095Z [gateway] POST /v1/messages · COALESCED (call avoided) · claude-haiku-4-5 · $0.000100 (in 10, cache↑0 cache↓5, out 3)",
      '[gateway] POST /v1/messages → 200 (stream) · not metered: model "claude-haiku-5-5" has no list price in the catalog',
      "[gateway] measure (shadow) · claude-opus-5-5 · cache TTL 1h→5m on 100 written tok · this call would have cost $0.1 instead of $0.2 (not applied)",
    ].join("\n");
    const r = leerLogDelGateway(log);
    expect(r.medidas).toBe(2);
    expect(r.usd).toBeCloseTo(0.293668, 6);
    expect(r.cacheEscrita1h).toBe(35220);
    expect(r.cacheLeida).toBe(5);
    expect(r.salida).toBe(593);
    expect(r.noMedidas).toBe(1);
    expect(r.coalescidas).toBe(1);
    expect(r.sombra).toBe(1);
  });

  it("lee la salida stream-json de Claude Code", () => {
    const out = [
      JSON.stringify({ type: "system", subtype: "init", apiKeySource: "ANTHROPIC_API_KEY" }),
      "ruido que no es JSON",
      JSON.stringify({ type: "result", subtype: "success", is_error: false, total_cost_usd: 0.33, num_turns: 5, result: "PASS", usage: { input_tokens: 8 } }),
    ].join("\n");
    const r = leerSalidaDeClaude(out);
    expect(r).toMatchObject({ costeUsd: 0.33, turnos: 5, origenDeLaClave: "ANTHROPIC_API_KEY", esError: false, error: null });
    expect(leerSalidaDeClaude("nada").error).toMatch(/no escribió/);
  });

  it("valora un usage de Anthropic a precio de lista, con escrituras de 5 min y de 1 h", () => {
    // claude-haiku-4-5: 1 $ / 5 $ por millón, lectura 0,10 $.
    const c = costeDeUso("claude-haiku-4-5", { input_tokens: 1000, output_tokens: 1000, cache_read_input_tokens: 1000, cache_creation_input_tokens: 2000, cache_creation: { ephemeral_5m_input_tokens: 1000, ephemeral_1h_input_tokens: 1000 } });
    expect(c).toBeCloseTo(0.001 + 0.005 + 0.0001 + 0.00125 + 0.002, 8);
    expect(costeDeUso("modelo-inventado-9", { input_tokens: 1 })).toBeNull();
    expect(costeDeUso("claude-haiku-5-5", { input_tokens: 1_000_000 })).toBeCloseTo(0.1, 6);
  });
});

describe("batería con API real · añadidos de la revisión", () => {
  // Una clave larga de mentira, armada a trozos (40+ caracteres, como una de verdad).
  const LARGA = ["sk-ant-", "fake-", "REVISION-", "abcdefghij", "klmnopqrst", "uvwxyz0123", "456789"].join("");

  it("borra también la cola y la cabeza de una clave larga, y el barrido la tacha en disco", () => {
    new Clave("servicio-de-prueba", LARGA);
    const cola = LARGA.slice(-20);
    expect(redactar(`{"customApiKeyResponses":{"approved":["${cola}"]}}`)).not.toContain(cola);
    const dir = mkdtempSync(join(tmpdir(), "bateria-barrido-"));
    try {
      writeFileSync(join(dir, "limpio.txt"), "nada que ver aquí\n");
      writeFileSync(join(dir, "entera.json"), `{"k":"${LARGA}"}`);
      writeFileSync(join(dir, "trozo.json"), `{"approved":["${cola}"]}`);
      const b = barrerSecretos([dir]);
      expect(b.revisados).toBe(3);
      expect(b.tachados.map((r) => r.split("/").pop()).sort()).toEqual(["entera.json", "trozo.json"]);
      expect(readFileSync(join(dir, "entera.json"), "utf8")).toBe(`{"k":"${REDACTADO}"}`);
      expect(readFileSync(join(dir, "trozo.json"), "utf8")).not.toContain(cola.slice(0, 16));
      expect(readFileSync(join(dir, "limpio.txt"), "utf8")).toBe("nada que ver aquí\n");
      expect(barrerSecretos([dir]).tachados).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("sin contador se apunta el techo, y se marca como no medido", () => {
    expect(costeParaLaCaja(0.33, true, 1)).toEqual({ usd: 0.33, noMedido: false });
    expect(costeParaLaCaja(0, false, 6)).toEqual({ usd: 6, noMedido: true });
    expect(costeParaLaCaja(7.5, false, 6)).toEqual({ usd: 7.5, noMedido: true });
    expect(costeParaLaCaja(Number.NaN, false, 2)).toEqual({ usd: 2, noMedido: true });
  });

  it("el contador en vivo suma cada mensaje una vez y se queda con su mayor usage", () => {
    const c = contadorEnVivo("claude-haiku-4-5");
    const linea = (id: string, out: number): string => JSON.stringify({ type: "assistant", message: { id, model: "claude-haiku-4-5", usage: { input_tokens: 1000, output_tokens: out } } }) + "\n";
    const l1 = linea("m1", 0);
    c.alimentar(l1.slice(0, 20));
    expect(c.total()).toBe(0);
    c.alimentar(l1.slice(20));
    expect(c.total()).toBeCloseTo(0.001, 8);
    c.alimentar(linea("m1", 1000)); // el mismo mensaje, con más salida: no se suma dos veces
    expect(c.total()).toBeCloseTo(0.006, 8);
    c.alimentar(linea("m2", 0) + "ruido\n" + JSON.stringify({ type: "result", total_cost_usd: 9 }) + "\n");
    expect(c.total()).toBeCloseTo(0.007, 8);
  });

  it("«se reproduce» solo si el valor medido cae dentro del intervalo publicado", () => {
    const pub = { punto: 0.315, inf: 0.2574, sup: 0.3675 };
    expect(frenteAlIntervaloPublicado({ point: 0.3, lower: 0.25, upper: 0.35 }, pub)).toMatch(/CAE DENTRO/);
    expect(frenteAlIntervaloPublicado({ point: 0.2, lower: 0.15, upper: 0.26 }, pub)).toMatch(/FUERA del intervalo publicado, aunque/);
    expect(frenteAlIntervaloPublicado({ point: 0.1, lower: 0.05, upper: 0.15 }, pub)).toMatch(/NO SE REPRODUCE/);
  });
});
