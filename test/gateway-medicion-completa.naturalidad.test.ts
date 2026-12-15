import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";

import { upstreamEsLaCaptura } from "../gateway/anillo2.js";
import { BuzonDeInformes, CABECERA_ID_DE_PETICION, CABECERA_PIDE_INFORME, resumenLocal, type InformeLocal, type ResumenLocal } from "../gateway/informes-locales.js";
import { resumenCuentaTodo } from "../gateway/mcp.js";
import { ahorroDeHermano, costeMedido, informeMedido, tokensDelPrompt, valorarGemelaPorReferencia } from "../gateway/medidor.js";
import { arrancarGateway } from "../gateway/servidor.js";
import { preciosPara } from "../gateway/sombra.js";
import { BV_SALA_VERSION } from "../src/index.js";
import { tarifarIntento } from "../src/metering/intento.js";
import { precioDeLista } from "../src/pricing/catalogo.js";
import { avisosDePreciosDelUsuario, esPrecioDelUsuario, olvidarPreciosDelUsuario } from "../src/pricing/precios-del-usuario.js";
import { reiniciarAvisos } from "../src/util/warn-once.js";
import { oficialHaciaElMock } from "./helpers/gateway-oficial.js";
import { cerrarRecursos, dormir, ev, hasta, pedir, servidor, type Recurso } from "./helpers/naturalidad.js";

/**
 * 1.2.9 · LA MEDICIÓN, COMPLETA — lo que la revisión independiente del
 * 14-12-2026 encontró a medias:
 *
 *  · Haiku 5.5 se factura por longitud de prompt y el gateway tarifaba siempre
 *    al tramo corto: 100.000 de entrada + 50.000 de lectura + 1M de salida
 *    salía a $0,5105 y la factura es $2,5525.
 *  · Un precio puesto a mano (BVSALA_PRICES_FILE) acreditaba el ahorro de la
 *    rebaja de TTL como `measured`: $30 de «ahorro» con una cifra tecleada.
 *  · Un modelo sin precio perdía también los tokens que el proveedor declaró.
 *  · El resumen local mandaba a la sesión `null` toda petición sin informe.
 *  · La nota del servidor MCP decía «older than 1.2.9» de este mismo gateway.
 *  · El encadenado por la VARIABLE (la función `claude` de la shell de la casa)
 *    no tenía respaldo.
 *
 * Proveedores falsos en local; ninguna prueba llama a un proveedor real.
 */

const HAIKU = "claude-haiku-5-5";

let recursos: Recurso[] = [];
let warn: MockInstance;
let avisos: string[] = [];
let dir: string | null = null;
const ENTORNO_ANTES = process.env.BVSALA_PRICES_FILE;

beforeEach(() => {
  reiniciarAvisos();
  avisos = [];
  warn = vi.spyOn(console, "warn").mockImplementation((...a: unknown[]) => void avisos.push(a.join(" ")));
});
afterEach(async () => {
  warn.mockRestore();
  await cerrarRecursos(recursos);
  recursos = [];
  if (ENTORNO_ANTES === undefined) delete process.env.BVSALA_PRICES_FILE;
  else process.env.BVSALA_PRICES_FILE = ENTORNO_ANTES;
  olvidarPreciosDelUsuario();
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = null;
});

/** Apunta BVSALA_PRICES_FILE a un fichero con estos modelos (USD por millón). */
function preciosAMano(modelos: Record<string, { inputPerMTok: number; outputPerMTok: number; cacheReadPerMTok?: number }>): void {
  dir = mkdtempSync(join(tmpdir(), "bvsala-precios-"));
  const ruta = join(dir, "precios.json");
  writeFileSync(ruta, JSON.stringify({ schema: "bvsala.prices.v1", models: modelos }));
  process.env.BVSALA_PRICES_FILE = ruta;
  olvidarPreciosDelUsuario();
}

type Uso = Record<string, unknown>;
const sse = (model: string, uso: Uso): string =>
  ev("message_start", { message: { id: "msg_medicion", type: "message", role: "assistant", model, content: [], usage: { ...uso, output_tokens: 1 } } }) +
  ev("content_block_start", { index: 0, content_block: { type: "text", text: "" } }) +
  ev("content_block_delta", { index: 0, delta: { type: "text_delta", text: "hola" } }) +
  ev("content_block_stop", { index: 0 }) +
  ev("message_delta", { delta: { stop_reason: "end_turn" }, usage: uso }) +
  ev("message_stop");

const cuerpoDe = (model: string, extra: Record<string, unknown> = {}): string =>
  JSON.stringify({ model, max_tokens: 50, stream: true, messages: [{ role: "user", content: "hola" }], ...extra });

/** Un gateway sin claves delante de un proveedor falso que responde con el `usage` que pida el modelo. */
async function montar(usoPorModelo: Record<string, Uso>, opciones: { oficial?: boolean; cortar?: (model: string) => boolean } = {}) {
  const recibidos: string[] = [];
  const up = await servidor(recursos, (_req, res, cuerpo) => {
    const texto = cuerpo.toString("utf8");
    recibidos.push(texto);
    const model = (JSON.parse(texto) as { model: string }).model;
    res.writeHead(200, { "content-type": "text/event-stream" });
    if (opciones.cortar?.(model)) {
      // Cabeceras y medio stream, y la conexión se rompe sin `message_delta`.
      res.write(ev("message_start", { message: { id: "msg_cortado", type: "message", role: "assistant", model, content: [], usage: { input_tokens: 5, output_tokens: 1 } } }));
      setTimeout(() => res.destroy(), 30);
      return;
    }
    res.end(sse(model, usoPorModelo[model] ?? { input_tokens: 12, output_tokens: 7 }));
  });
  const lineas: string[] = [];
  const gw = await arrancarGateway({
    puerto: 0,
    ...(opciones.oficial ? oficialHaciaElMock(up.puerto) : { upstream: `http://127.0.0.1:${up.puerto}` }),
    elision: true,
    log: (l) => lineas.push(l),
  });
  recursos.push(gw);
  const base = `http://127.0.0.1:${gw.puerto}`;
  const resumen = async (): Promise<ResumenLocal> => (await (await fetch(`${base}/_bvsala/v1/summary`)).json()) as ResumenLocal;
  const informe = async (id: string): Promise<InformeLocal> =>
    (await (await fetch(`${base}/_bvsala/v1/reports/${id}?wait_ms=3000`)).json()) as InformeLocal;
  return { gw, lineas, recibidos, resumen, informe };
}

// ─────────────────────────────────────────────────────────────────────────────

describe("1.2.9 · Haiku 5.5 se tarifa al tramo de la longitud de SU prompt, también en el gateway", () => {
  const CORTO = { inputPer1k: 0.0001, outputPer1k: 0.0005, cachedInputPer1k: 0.00001 };
  const LARGO = { inputPer1k: 0.0005, outputPer1k: 0.0025, cachedInputPer1k: 0.00005 };

  it("⛔ costeMedido: 100.000 tokens de prompt van al tramo corto y 100.001 al largo (entrada + lectura + escritura de caché)", () => {
    const justo = costeMedido(HAIKU, { input_tokens: 40_000, cache_read_input_tokens: 50_000, cache_creation_input_tokens: 10_000, output_tokens: 1_000 })!;
    expect(justo.precio).toEqual(CORTO);
    const unoMas = costeMedido(HAIKU, { input_tokens: 40_001, cache_read_input_tokens: 50_000, cache_creation_input_tokens: 10_000, output_tokens: 1_000 })!;
    expect(unoMas.precio).toEqual(LARGO);
    // La longitud cuenta las tres partidas: con solo la entrada fresca (40.001) no pasaría.
    expect(tokensDelPrompt({ input_tokens: 40_001, cache_read_input_tokens: 50_000, cache_creation_input_tokens: 10_000 })).toBe(100_001);
    // Por encima, TODA la petición va al precio largo: cinco veces el corto.
    expect(unoMas.costeUsd / justo.costeUsd).toBeGreaterThan(4.99);
  });

  it("⛔ el caso de la revisión: 100.000 de entrada + 50.000 de lectura + 1M de salida son $2,5525, no $0,5105", () => {
    const m = costeMedido(HAIKU, { input_tokens: 100_000, cache_read_input_tokens: 50_000, output_tokens: 1_000_000 })!;
    expect(m.costeUsd).toBeCloseTo(2.5525, 9);
    expect(m.costeUsd).not.toBeCloseTo(0.5105, 4);
  });

  it("un modelo sin tramo por longitud no cambia: el mismo precio con 1.000 o con 500.000 tokens de prompt", () => {
    const corto = costeMedido("claude-sonnet-4-6", { input_tokens: 1_000, output_tokens: 10 })!;
    const largo = costeMedido("claude-sonnet-4-6", { input_tokens: 500_000, output_tokens: 10 })!;
    expect(largo.precio).toEqual(corto.precio);
  });

  it("⛔ de punta a punta por el gateway: el resumen y la línea del log salen al tramo largo; a 100.000 justos, al corto", async () => {
    const { gw, lineas, resumen } = await montar({
      [HAIKU]: { input_tokens: 100_000, cache_read_input_tokens: 50_000, output_tokens: 1_000_000 },
    });
    expect((await pedir(gw.puerto, { cuerpo: cuerpoDe(HAIKU), cabeceras: { "x-claude-code-session-id": "sesion-haiku-largo" } })).estado).toBe(200);
    expect(await hasta(() => gw.medicion().medidas === 1)).toBe(true);
    const s = (await resumen()).sessions.find((x) => x.sessionId === "sesion-haiku-largo")!;
    expect(s.costByBasis["measured"]!.actualUsd).toBeCloseTo(2.5525, 9);
    expect(lineas.find((l) => l.includes(HAIKU))).toContain("$2.552500");

    const corto = await montar({ [HAIKU]: { input_tokens: 50_000, cache_read_input_tokens: 50_000, output_tokens: 1_000_000 } });
    expect((await pedir(corto.gw.puerto, { cuerpo: cuerpoDe(HAIKU) })).estado).toBe(200);
    expect(await hasta(() => corto.gw.medicion().medidas === 1)).toBe(true);
    // 50 × 0,0001 + 50 × 0,00001 + 1000 × 0,0005
    expect((await corto.resumen()).sessions[0]!.costByBasis["measured"]!.actualUsd).toBeCloseTo(0.5055, 9);
  });

  it("los otros que tarifan una petición usan el mismo tramo: el libro de intentos, la gemela por referencia, el simulador y el hermano", () => {
    // El libro de intentos (src/metering/intento.ts).
    const uso = { basis: "provider_reported", completeness: "complete", inputUncached: 100_000, cacheRead: 50_000, cacheWrite5m: 0, cacheWrite1h: 0, output: 1_000_000 } as const;
    const p = tarifarIntento(HAIKU, uso as never);
    expect(p.state).toBe("priced");
    expect((p as { amountMicroUsd: number }).amountMicroUsd).toBe(2_552_500);
    const pCorto = tarifarIntento(HAIKU, { ...uso, inputUncached: 50_000 } as never);
    expect((pCorto as { amountMicroUsd: number }).amountMicroUsd).toBe(505_500);

    // La gemela coalescida, valorada por referencia: la lectura de caché del tramo de la primaria.
    const primaria = costeMedido(HAIKU, { input_tokens: 150_000, output_tokens: 10 })!;
    const v = valorarGemelaPorReferencia(
      HAIKU,
      primaria,
      { requestId: "r1", at: "2026-12-14T10:00:00.000Z", conContador: true, suscripcion: false, proveedorOficial: true, intacta: true, fallida: false } as never,
      { model: HAIKU, messages: [] },
      { suscripcion: false, entregada: true, tierServido: undefined },
    );
    expect(v.ok).toBe(true);
    if (v.ok) expect(v.credit.cachedInputPer1k).toBe(LARGO.cachedInputPer1k);

    // El simulador del carril sombra.
    expect(preciosPara(HAIKU, undefined, 100_001)!.inputPer1k).toBe(LARGO.inputPer1k);
    expect(preciosPara(HAIKU, undefined, 100_000)!.inputPer1k).toBe(CORTO.inputPer1k);
    expect(preciosPara(HAIKU)!.inputPer1k).toBe(CORTO.inputPer1k);

    // La palanca C tarifa el modelo SOLICITADO con la misma longitud (aquí no hay diferencia que acreditar: mismo modelo).
    expect(ahorroDeHermano({ solicitado: HAIKU, servido: HAIKU } as never, primaria)).toBe(0);
  });
});

// ─────────────────────────────────────────────────────────────────────────────

describe("1.2.9 · un precio puesto a mano mide el coste y NO abre ningún crédito", () => {
  const LARGO_1H = "contexto ".repeat(2_000);
  const conTtl1h = { messages: [{ role: "user", content: [{ type: "text", text: LARGO_1H, cache_control: { type: "ephemeral", ttl: "1h" } }] }] };
  // Lo que el proveedor declara tras la rebaja: 1.000.000 de tokens escritos a 5 min.
  const USO = {
    input_tokens: 1_000,
    cache_creation_input_tokens: 1_000_000,
    cache_creation: { ephemeral_5m_input_tokens: 1_000_000, ephemeral_1h_input_tokens: 0 },
    cache_read_input_tokens: 0,
    output_tokens: 100,
  };

  it("⛔ informeMedido: con la rebaja de TTL aplicada y un precio a mano, baseline == actual, sin ahorro y `estimated`", () => {
    preciosAMano({ "claude-caro-1": { inputPerMTok: 40, outputPerMTok: 80 } });
    const medido = costeMedido("claude-caro-1", USO)!;
    expect(esPrecioDelUsuario(medido.precio)).toBe(true);
    const rebaja = { rebajadas: 1, yaEran5m: 0, herramientaDeServidor: false };
    const informe = informeMedido("r1", "claude-caro-1", medido, undefined, null, rebaja);
    expect(informe.cost.basis).toBe("estimated");
    expect(informe.cost.netSavingsUsd).toBe(0);
    expect(informe.cost.netSavingsRatio).toBe(0);
    expect(informe.cost.baselineEstimate).toBe(informe.cost.actual);
    expect(informe.cost.actual).toBeCloseTo(medido.costeUsd, 12);
    expect((informe as { nativeSavings?: unknown }).nativeSavings).toBeUndefined();

    // EL CONTROL: el mismo conteo y la misma rebaja con un precio de CATÁLOGO sí acreditan, como siempre.
    const deCatalogo = costeMedido("claude-opus-5", USO)!;
    expect(esPrecioDelUsuario(deCatalogo.precio)).toBe(false);
    const control = informeMedido("r2", "claude-opus-5", deCatalogo, undefined, null, rebaja);
    expect(control.cost.basis).toBe("measured");
    expect(control.cost.netSavingsUsd).toBeGreaterThan(0);
  });

  it("⛔ de punta a punta contra el origen oficial: la rebaja VIAJA, el recibo dice `priceSource: user`, `estimated` y ahorro 0; el log lo dice", async () => {
    preciosAMano({ "claude-caro-1": { inputPerMTok: 40, outputPerMTok: 80 } });
    const { gw, lineas, recibidos, resumen, informe } = await montar({ "claude-caro-1": USO, "claude-opus-5": USO }, { oficial: true });
    const cabeceras = { "x-api-key": "sk-ant-api03-CLAVEFALSADEPRUEBA", [CABECERA_PIDE_INFORME]: "1", "x-claude-code-session-id": "sesion-precio-a-mano" };

    const r = await pedir(gw.puerto, { cuerpo: cuerpoDe("claude-caro-1", conTtl1h), cabeceras });
    expect(r.estado).toBe(200);
    // La palanca se APLICÓ (lo que cambia es el crédito, no lo que el gateway hace).
    expect(recibidos[0]).toContain('"ttl":"5m"');
    const recibo = await informe(String(r.cabeceras[CABECERA_ID_DE_PETICION]));
    expect(recibo.status).toBe("metered");
    expect(recibo.priceSource).toBe("user");
    expect(recibo.report!.cost.basis).toBe("estimated");
    expect(recibo.report!.cost.netSavingsUsd).toBe(0);
    expect(recibo.report!.cost.baselineEstimate).toBe(recibo.report!.cost.actual);
    // 1.000 × $40/M + 1.000.000 × $40/M × 1,25 + 100 × $80/M
    expect(recibo.report!.cost.actual).toBeCloseTo(0.04 + 50 + 0.008, 9);
    const linea = lineas.find((l) => l.includes("claude-caro-1"))!;
    expect(linea).toContain("priced by you (BVSALA_PRICES_FILE), not a verified list price: estimated, no saving credited");
    expect(avisos.join("\n")).toContain("the price YOU set in BVSALA_PRICES_FILE");

    // EL CONTROL, en el mismo gateway: con un modelo de catálogo la misma petición sí acredita y sale `measured`, sin marca.
    // (Otra sesión: en la misma, el segundo turno ya no es un arranque y la palanca no reescribe.)
    const c = await pedir(gw.puerto, { cuerpo: cuerpoDe("claude-opus-5", conTtl1h), cabeceras: { ...cabeceras, "x-claude-code-session-id": "sesion-de-control" } });
    expect(recibidos[1]).toContain('"ttl":"5m"');
    const control = await informe(String(c.cabeceras[CABECERA_ID_DE_PETICION]));
    expect(control.priceSource).toBeUndefined();
    expect(control.report!.cost.basis).toBe("measured");
    expect(control.report!.cost.netSavingsUsd).toBeGreaterThan(0);
    expect(lineas.find((l) => l.includes("claude-opus-5"))).not.toContain("priced by you");

    // El resumen no mezcla: lo tecleado va en `estimated` y nunca suma en `measured`.
    const s = (await resumen()).sessions.find((x) => x.sessionId === "sesion-precio-a-mano")!;
    expect(s.costByBasis["estimated"]).toMatchObject({ requests: 1, netSavingsUsd: 0 });
    expect(s.costByBasis["measured"]).toBeUndefined();
    const sc = (await resumen()).sessions.find((x) => x.sessionId === "sesion-de-control")!;
    expect(sc.costByBasis["measured"]!.requests).toBe(1);
    expect(sc.costByBasis["estimated"]).toBeUndefined();
    // Jamás la credencial en el log.
    expect(lineas.join("\n")).not.toContain("CLAVEFALSADEPRUEBA");
  });
});

// ─────────────────────────────────────────────────────────────────────────────

describe("1.2.9 · un modelo sin precio no pierde los tokens, y el resumen no mezcla sesiones", () => {
  it("⛔ el recibo `not_metered` trae el `usage` que declaró el proveedor (antes: report null y nada más)", async () => {
    const { gw, lineas, informe } = await montar({
      "claude-nuevo-9-9": { input_tokens: 1_200, cache_read_input_tokens: 300, cache_creation_input_tokens: 40, output_tokens: 2_000 },
    });
    const r = await pedir(gw.puerto, { cuerpo: cuerpoDe("claude-nuevo-9-9"), cabeceras: { [CABECERA_PIDE_INFORME]: "1" } });
    expect(r.estado).toBe(200);
    const recibo = await informe(String(r.cabeceras[CABECERA_ID_DE_PETICION]));
    expect(recibo.status).toBe("not_metered");
    expect(recibo.reason).toBe('model "claude-nuevo-9-9" has no list price in the catalog');
    expect(recibo.report).toBeNull();
    expect(recibo.usage).toEqual({
      model: "claude-nuevo-9-9",
      inputTokens: 1_200,
      outputTokens: 2_000,
      cacheReadInputTokens: 300,
      cacheCreationInputTokens: 40,
    });
    const linea = lineas.find((l) => l.includes("not metered"))!;
    expect(linea).toContain("provider usage kept: in 1200, cache↑40 cache↓300, out 2000");
    expect(linea).toContain("BVSALA_PRICES_FILE");
  });

  it("un informe medido de siempre conserva exactamente sus campos: ni `usage` ni `priceSource`", async () => {
    const { gw, informe } = await montar({});
    const r = await pedir(gw.puerto, { cuerpo: cuerpoDe("claude-sonnet-4-6"), cabeceras: { [CABECERA_PIDE_INFORME]: "1" } });
    const recibo = await informe(String(r.cabeceras[CABECERA_ID_DE_PETICION]));
    expect(Object.keys(recibo).sort()).toEqual(["path", "reason", "report", "requestId", "responseId", "schema", "status"]);
  });

  it("⛔ una petición sin precio y un stream cortado en vuelo cuentan en SU sesión, no en `null`", async () => {
    const { gw, resumen } = await montar({}, { cortar: (m) => m === "claude-sonnet-4-6" });
    // sesion-A: una medida. sesion-B: un modelo sin precio. sesion-C: un stream que el proveedor corta a medias.
    await pedir(gw.puerto, { cuerpo: cuerpoDe("claude-opus-5"), cabeceras: { "x-claude-code-session-id": "sesion-A" } });
    await pedir(gw.puerto, { cuerpo: cuerpoDe("claude-nuevo-9-9"), cabeceras: { "x-claude-code-session-id": "sesion-B" } });
    const cortada = await pedir(gw.puerto, { cuerpo: cuerpoDe("claude-sonnet-4-6"), cabeceras: { "x-claude-code-session-id": "sesion-C" } });
    expect(cortada.fin).toBe("corte");
    // De una en una (sin sondeos en vuelo cuando el test cierra el gateway).
    let r = await resumen();
    for (let i = 0; i < 200 && !(r.window.reports === 3 && r.sessions.every((s) => s.requests.pending === 0)); i++) {
      await dormir(25);
      r = await resumen();
    }
    expect(r.window.reports).toBe(3);
    const de = (id: string | null) => r.sessions.find((s) => s.sessionId === id);
    expect(de(null)).toBeUndefined();
    expect(de("sesion-A")!.requests).toEqual({ total: 1, metered: 1, notMetered: 0, pending: 0 });
    expect(de("sesion-B")!.requests).toEqual({ total: 1, metered: 0, notMetered: 1, pending: 0 });
    expect(de("sesion-B")!.notMeteredReasons).toEqual({ 'model "claude-nuevo-9-9" has no list price in the catalog': 1 });
    expect(de("sesion-C")!.requests).toEqual({ total: 1, metered: 0, notMetered: 1, pending: 0 });
  });

  it("resumenLocal: sin informe manda la sesión con la que se abrió la entrada; con informe, la del informe; sin ninguna, `null`", () => {
    const libro = new BuzonDeInformes();
    libro.abrir("p1", "/v1/messages", "sesion-B");
    libro.noMedido("p1", "the provider reported no usage");
    libro.abrir("p2", "/v1/messages", "sesion-B");
    libro.abrir("p3", "/v1/messages");
    libro.noMedido("p3", "the provider reported no usage");
    const r = resumenLocal(libro.vigentes(), libro.limite, (id) => libro.sesionDe(id));
    expect(r.sessions.find((s) => s.sessionId === "sesion-B")!.requests).toEqual({ total: 2, metered: 0, notMetered: 1, pending: 1 });
    expect(r.sessions.find((s) => s.sessionId === null)!.requests.total).toBe(1);
    // La sesión guardada no sale en el informe (el resumen no devuelve ids de petición, y el informe no cambia de forma).
    expect(JSON.stringify(libro.porPeticion("p1"))).not.toContain("sesion-B");
    // Sin el tercer argumento, el comportamiento de antes.
    expect(resumenLocal(libro.vigentes(), libro.limite).sessions.map((s) => s.sessionId)).toEqual([null]);
  });
});

// ─────────────────────────────────────────────────────────────────────────────

describe("1.2.9+ · el servidor MCP no llama «viejo» a este gateway", () => {
  it("⛔ la versión que declara este build es de las que cuentan todo el tráfico en el resumen", () => {
    expect(BV_SALA_VERSION).toBe("1.2.10");
    expect(resumenCuentaTodo(BV_SALA_VERSION)).toBe(true);
    expect(resumenCuentaTodo("1.2.8")).toBe(false);
  });
});

// ─────────────────────────────────────────────────────────────────────────────

describe("1.2.9 · upstreamEsLaCaptura — cuándo la VARIABLE de upstream es el espía del anillo 2", () => {
  const enrolamiento = { activo: true, espia: 18402 };
  it("⛔ solo la variable de entorno que es exactamente http://127.0.0.1:<espía> con el enrolamiento activo", () => {
    expect(upstreamEsLaCaptura({ enrolamiento, upstream: "http://127.0.0.1:18402", origen: "env" })).toBe(true);
    expect(upstreamEsLaCaptura({ enrolamiento, upstream: "http://127.0.0.1:18402/", origen: "env" })).toBe(true);
  });
  it("⛔ un --upstream explícito jamás, aunque sea la misma dirección: es una elección del usuario y no salta", () => {
    expect(upstreamEsLaCaptura({ enrolamiento, upstream: "http://127.0.0.1:18402", origen: "flag" })).toBe(false);
  });
  it("ni sin enrolamiento (un cliente), ni pausado, ni otro puerto, host, esquema, ruta o credenciales", () => {
    expect(upstreamEsLaCaptura({ enrolamiento: null, upstream: "http://127.0.0.1:18402", origen: "env" })).toBe(false);
    expect(upstreamEsLaCaptura({ enrolamiento: { activo: false, espia: 18402 }, upstream: "http://127.0.0.1:18402", origen: "env" })).toBe(false);
    for (const u of [
      "http://127.0.0.1:18403",
      "http://localhost:18402",
      "http://10.0.0.5:18402",
      "https://127.0.0.1:18402",
      "http://127.0.0.1:18402/v1",
      "http://127.0.0.1:18402/?a=1",
      "http://u:p@127.0.0.1:18402",
      "https://api.anthropic.com",
      "no es una url",
      "",
    ]) {
      expect(upstreamEsLaCaptura({ enrolamiento, upstream: u, origen: "env" }), u).toBe(false);
    }
    expect(upstreamEsLaCaptura({ enrolamiento, upstream: undefined, origen: "none" })).toBe(false);
  });
});

describe("1.2.9 · los avisos del fichero de precios salen UNA vez: al arrancar, y no otra vez con la primera petición", () => {
  it("tras avisosDePreciosDelUsuario, precioDelUsuario no repite las entradas rechazadas; el aviso por modelo sí sale", () => {
    dir = mkdtempSync(join(tmpdir(), "bvsala-precios-"));
    const ruta = join(dir, "precios.json");
    writeFileSync(
      ruta,
      JSON.stringify({ schema: "bvsala.prices.v1", models: { "claude-nuevo-9-9": { inputPerMTok: 3, outputPerMTok: 15 }, neg: { inputPerMTok: -1, outputPerMTok: 1 } } }),
    );
    process.env.BVSALA_PRICES_FILE = ruta;
    olvidarPreciosDelUsuario();
    const alArrancar = avisosDePreciosDelUsuario();
    expect(alArrancar.filter((l) => l.includes("rejected"))).toHaveLength(1);
    expect(avisos).toEqual([]);
    expect(precioDeLista("claude-nuevo-9-9")).toBeDefined();
    expect(avisos.filter((a) => a.includes("rejected"))).toEqual([]);
    expect(avisos.filter((a) => a.includes("the price YOU set in BVSALA_PRICES_FILE"))).toHaveLength(1);
  });

  it("sin el aviso de arranque (el SDK, que no tiene cartel), la primera consulta sigue diciéndolo", () => {
    dir = mkdtempSync(join(tmpdir(), "bvsala-precios-"));
    const ruta = join(dir, "precios.json");
    writeFileSync(ruta, JSON.stringify({ schema: "bvsala.prices.v1", models: { ok: { inputPerMTok: 3, outputPerMTok: 15 }, neg: { inputPerMTok: -1, outputPerMTok: 1 } } }));
    process.env.BVSALA_PRICES_FILE = ruta;
    olvidarPreciosDelUsuario();
    expect(precioDeLista("ok")).toBeDefined();
    expect(avisos.filter((a) => a.includes("rejected"))).toHaveLength(1);
  });
});

describe("precioDeLista sigue sin longitud devolviendo el tramo corto (contrato público `listPrice`)", () => {
  it("sin el tercer argumento, el precio de la fila", () => {
    expect(precioDeLista(HAIKU)).toEqual({ inputPer1k: 0.0001, outputPer1k: 0.0005, cachedInputPer1k: 0.00001 });
  });
});
