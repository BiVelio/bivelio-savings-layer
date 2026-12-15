import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";

import { valorarTierServido } from "../src/economics/tier-diferido.js";
import {
  CATALOGO,
  clavesRetiradas,
  filaDeCatalogo,
  precioDeLista,
  precioDeListaPropio,
  sinPrecioDeCatalogo,
  tienePrecioDeCatalogo,
  tramosDePrecio,
} from "../src/pricing/catalogo.js";
import { avisosDePreciosDelUsuario, leerFicheroDePrecios, olvidarPreciosDelUsuario } from "../src/pricing/precios-del-usuario.js";
import { tarifaDeTier } from "../src/pricing/tarifas-de-tier.js";
import { createSavingsLayer, OpenAICompatibleProvider } from "../src/index.js";
import { reiniciarAvisos } from "../src/util/warn-once.js";
import { diagnosticoDePrecios } from "../gateway/doctor.js";
import { costeMedido } from "../gateway/medidor.js";
import { arrancarGateway, type GatewayArrancado } from "../gateway/servidor.js";
import { testLicense } from "./helpers/test-license.js";

/**
 * GEMINI-3.7-FLASH, RETIRADO DEL CATÁLOGO DESDE EL 2026-10-08 (versión
 * 2026-12-15), con la misma regla que gemini-3.5-flash.
 *
 * Las notas de versión de Google (https://ai.google.dev/gemini-api/docs/changelog,
 * leídas el 2026-12-15), entrada «October 8, 2026», lo retiran en el mismo
 * anuncio que 3.5 Flash: «`gemini-3.7-flash` is deprecated and has been
 * replaced by `gemini-3.8-flash`. It is no longer available to select in
 * Google AI Studio, and API requests to `gemini-3.7-flash` are automatically
 * routed to `gemini-3.8-flash`.» La página de precios ya no lo lista (las copias
 * de archive.org del 2026-10-08 y del 2026-10-09 lo corroboran), y la de
 * retiradas no dice a qué precio se facturan sus peticiones. Decisión: no se
 * tarifa con el precio de 3.8 (sería una inferencia). Su precio de 2026 vale
 * hasta el 2026-10-07; desde el 2026-10-08 no tiene ninguno, ni en estándar ni
 * en Flex, y lo que pasa entonces es lo de cualquier modelo sin precio, que
 * aquí se fija para él:
 *   · nada se rompe: la petición se reenvía y se contesta igual;
 *   · se dice UNA vez por modelo (consola), no en cada petición;
 *   · no se cobra: ningún dólar `measured`, ningún ahorro acreditado.
 * Y lo que se le dice al usuario es verdad: no está «fuera del catálogo» (el
 * catálogo lo conoce y dice «sin precio»), y un precio puesto a mano en
 * BVSALA_PRICES_FILE NO lo tarifa (`precioDeLista` solo mira el fichero para un
 * id sin clave). Hasta la revisión del 15-12-2026 esta misma versión lo retiraba
 * el 2027-01-01 y le dejaba su precio de 2026 hasta el 31-12: un anuncio, dos
 * fechas.
 * Proveedores e ingesta simulados en 127.0.0.1; nada sale a Internet.
 */

const OCT_07 = Date.parse("2026-10-07T23:59:59Z");
const OCT_08 = Date.parse("2026-10-08T00:00:00Z");
const DIC_15 = Date.parse("2026-12-15T12:00:00Z");
const DIC_31 = Date.parse("2026-12-31T12:00:00Z");
const ENE_04 = Date.parse("2027-01-04T12:00:00Z");
const DE_2026 = { inputPer1k: 0.00075, outputPer1k: 0.00375, cachedInputPer1k: 0.000075 };

let warn: MockInstance<(...args: unknown[]) => void>;
const ENTORNO_ANTES = process.env.BVSALA_PRICES_FILE;
let dirDePrecios: string | null = null;
beforeEach(() => {
  reiniciarAvisos();
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  warn.mockRestore();
  vi.useRealTimers();
  if (ENTORNO_ANTES === undefined) delete process.env.BVSALA_PRICES_FILE;
  else process.env.BVSALA_PRICES_FILE = ENTORNO_ANTES;
  olvidarPreciosDelUsuario();
  if (dirDePrecios) rmSync(dirDePrecios, { recursive: true, force: true });
  dirDePrecios = null;
});

/** Apunta BVSALA_PRICES_FILE a un fichero con estos modelos (USD por millón) y devuelve su ruta. */
function preciosAMano(modelos: Record<string, { inputPerMTok: number; outputPerMTok: number }>): string {
  dirDePrecios = mkdtempSync(join(tmpdir(), "bvsala-precios-37-"));
  const ruta = join(dirDePrecios, "precios.json");
  writeFileSync(ruta, JSON.stringify({ schema: "bvsala.prices.v1", models: modelos }));
  process.env.BVSALA_PRICES_FILE = ruta;
  olvidarPreciosDelUsuario();
  return ruta;
}
/** Una cifra tecleada por el usuario para 3.7 (la de 3.8 en 2027): el fichero NO debe tarifarla. */
const A_MANO_37 = { "gemini-3.7-flash": { inputPerMTok: 1.5, outputPerMTok: 7.5 }, "modelo-nuevo-9": { inputPerMTok: 1, outputPerMTok: 2 } };
const avisosCon = (texto: string): number => warn.mock.calls.filter((c) => String(c[0]).includes(texto)).length;

describe("el catálogo: precio de 2026 hasta el 2026-10-07 incluido, ninguno desde el 2026-10-08", () => {
  it("estándar: ya no es fila de CATALOGO; es una clave retirada con su precio de 2026 hasta el 2026-10-07", () => {
    expect("gemini-3.7-flash" in CATALOGO).toBe(false);
    expect(clavesRetiradas()).toContain("gemini-3.7-flash");
    expect(tramosDePrecio("gemini-3.7-flash")).toEqual([{ vigenteHasta: "2026-10-08", precio: DE_2026 }]);
    for (const m of ["gemini-3.7-flash", "google/gemini-3.7-flash", "gemini-3.7-flash-latest"]) {
      expect(precioDeLista(m, OCT_07), m).toEqual(DE_2026);
      // ⛔ Hasta la revisión del 15-12-2026, el 2026-12-31 aún tenía precio.
      for (const at of [OCT_08, DIC_15, DIC_31, ENE_04]) expect(precioDeLista(m, at), m).toBeUndefined();
    }
    expect(precioDeListaPropio("gemini-3.7-flash", OCT_07)).toEqual(DE_2026);
    expect(precioDeListaPropio("gemini-3.7-flash", OCT_08)).toBeUndefined();
    expect(tienePrecioDeCatalogo("gemini-3.7-flash", DIC_15)).toBe(false);
  });

  it("NO hereda el precio de gemini-3.8-flash, aunque Google enrute allí sus peticiones", () => {
    for (const at of [DIC_15, ENE_04]) {
      expect(precioDeLista("gemini-3.8-flash", at)).toBeDefined();
      expect(precioDeLista("gemini-3.7-flash", at)).toBeUndefined();
    }
  });

  it("el catálogo lo CONOCE sin precio desde el 2026-10-08 (no «fuera del catálogo»), y sabe desde cuándo", () => {
    for (const m of ["gemini-3.7-flash", "google/gemini-3.7-flash", "gemini-3.7-flash-latest"]) {
      expect(sinPrecioDeCatalogo(m, OCT_07), m).toBeUndefined();
      for (const at of [OCT_08, DIC_15, ENE_04]) expect(sinPrecioDeCatalogo(m, at), m).toEqual({ clave: "gemini-3.7-flash", desde: "2026-10-08" });
      expect(filaDeCatalogo(m, OCT_07), m).toBe("con-precio");
      expect(filaDeCatalogo(m, DIC_15), m).toBe("sin-precio");
    }
    // Los de control: un modelo con precio hoy y uno que el catálogo no conoce.
    expect(sinPrecioDeCatalogo("gemini-3.8-flash", DIC_15)).toBeUndefined();
    expect(filaDeCatalogo("gemini-3.8-flash", DIC_15)).toBe("con-precio");
    expect(sinPrecioDeCatalogo("modelo-nuevo-9", DIC_15)).toBeUndefined();
    expect(filaDeCatalogo("modelo-nuevo-9", DIC_15)).toBe(false);
  });

  it("Flex: su fila salió con la estándar (como la de 3.5): ningún día hay tarifa de tier ni ahorro que acreditar", () => {
    for (const at of [OCT_07, OCT_08, DIC_15, ENE_04]) expect(tarifaDeTier("google", "flex", "gemini-3.7-flash", at)).toBeUndefined();
    const uso = { inputTokens: 10_000, outputTokens: 1_000, cachedInputTokens: 0 };
    const entrada = { modelo: "gemini-3.7-flash", uso, tierServido: "flex", origen: "google" as const, tierLeidoDe: "cuerpo" as const };
    expect(valorarTierServido({ ...entrada, ahoraMs: OCT_07 })).toEqual({ ok: false, motivo: "no-tier-price" });
    expect(valorarTierServido({ ...entrada, ahoraMs: DIC_15 })).toEqual({ ok: false, motivo: "no-standard-price" });
  });
});

describe("BVSALA_PRICES_FILE no lo tarifa, y el arranque y el doctor lo dicen así", () => {
  /** Solo el reloj, como en el arranque real (`bin.ts` y el doctor preguntan por «hoy»). */
  const relojEn = (ms: number): void => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(ms);
  };

  it("el 15-12-2026 (y el 4-1-2027): precioDeLista sigue sin precio aunque el fichero le ponga uno", () => {
    preciosAMano(A_MANO_37);
    for (const at of [DIC_15, ENE_04]) {
      expect(precioDeLista("gemini-3.7-flash", at)).toBeUndefined();
      expect(costeMedido("gemini-3.7-flash", { input_tokens: 1_000, output_tokens: 100 }, at)).toBeNull();
    }
    // El control: el modelo que el catálogo no conoce sí se tarifa con el fichero.
    expect(precioDeLista("modelo-nuevo-9", DIC_15)).toEqual({ inputPer1k: 0.001, outputPer1k: 0.002 });
  });

  it("el arranque (bin.ts): 3.7 sale IGNORADO y no cuenta como «priced by you»", () => {
    const ruta = preciosAMano(A_MANO_37);
    relojEn(DIC_15);
    const lineas = avisosDePreciosDelUsuario((id) => filaDeCatalogo(id));
    expect(lineas[0]).toBe(
      `[bvsala] BVSALA_PRICES_FILE=${ruta}: 1 model(s) priced by you (modelo-nuevo-9). ` +
        "These are your figures, not verified list prices; the gateway says so when it uses one.",
    );
    const texto = lineas.join("\n");
    expect(texto).toContain(
      '"gemini-3.7-flash" is ignored: the built-in catalogue knows that model but has no published price for it in force today, ' +
        "and a hand-set price only applies to models the catalogue does not know. Its requests are forwarded but not metered.",
    );
    expect(texto).not.toContain('"gemini-3.7-flash" is ignored: the built-in catalogue already prices');
    // Y es esa la clasificación que usa el arranque de verdad.
    const bin = readFileSync(fileURLToPath(new URL("../gateway/bin.ts", import.meta.url)), "utf8");
    expect(bin).toContain("avisosDePreciosDelUsuario((id) => filaDeCatalogo(id))");
  });

  it("el 7-10-2026, con su precio de 2026, el catálogo gana como con cualquier fila", () => {
    preciosAMano(A_MANO_37);
    relojEn(OCT_07);
    expect(avisosDePreciosDelUsuario((id) => filaDeCatalogo(id)).join("\n")).toContain(
      '"gemini-3.7-flash" is ignored: the built-in catalogue already prices that model, and the catalogue wins.',
    );
  });

  it("bvsala doctor, el 15-12-2026: IGNORED, no «your figure»", () => {
    const ruta = preciosAMano(A_MANO_37);
    relojEn(DIC_15);
    const texto = diagnosticoDePrecios({ BVSALA_PRICES_FILE: ruta }, leerFicheroDePrecios).join("\n");
    expect(texto).toContain(
      "· gemini-3.7-flash: IGNORED - the catalogue knows this model but has no published price for it in force today; " +
        "a hand-set price only applies to models the catalogue does not know, so its requests stay not metered.",
    );
    expect(texto).not.toMatch(/gemini-3\.7-flash: \$/);
    expect(texto).toContain("· modelo-nuevo-9: $1 in / $2 out per million tokens");
  });
});

describe("SDK: desde el 2026-10-08, precio ilustrativo `estimated`, dicho una vez", () => {
  function capa(ahora: number) {
    let llamadas = 0;
    const fetchImpl = (async (_url: unknown, init?: { body?: unknown }) => {
      llamadas += 1;
      const cuerpo = JSON.parse(String(init?.body)) as { model: string };
      return new Response(
        JSON.stringify({
          model: cuerpo.model,
          choices: [{ index: 0, message: { role: "assistant", content: "Vale." }, finish_reason: "stop" }],
          usage: { prompt_tokens: 1_000, completion_tokens: 100, total_tokens: 1_100 },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as unknown as typeof fetch;
    const layer = createSavingsLayer({
      provider: new OpenAICompatibleProvider({ baseUrl: "https://pasarela.test/v1", apiKey: "k-inventada", fetchImpl }),
      // El reloj de la capa (interno, sin tipo público): el día de la petición.
      now: () => ahora,
    } as never);
    return { layer, llamadas: () => llamadas };
  }
  const pregunta = (texto: string) => ({ model: "google/gemini-3.7-flash", messages: [{ role: "user" as const, content: texto }] });

  it("el 15-12-2026: las dos peticiones se sirven, ninguna sale `measured` y el aviso sale UNA vez", async () => {
    const { layer, llamadas } = capa(DIC_15);
    const a = await layer.generate(pregunta("Primera pregunta."));
    const b = await layer.generate(pregunta("Segunda pregunta, distinta."));
    expect(llamadas()).toBe(2);
    for (const r of [a, b]) {
      expect(r.text).toBe("Vale.");
      expect(r.report.cost.basis).toBe("estimated");
      expect(r.report.traces.find((t) => t.stage === "price")?.detail).toEqual({ priceSource: "illustrative", model: "google/gemini-3.7-flash" });
    }
    expect(avisosCon('no cost model configured for "google/gemini-3.7-flash"')).toBe(1);
  });

  it("el 7-10-2026: su precio de 2026, `measured` y sin aviso", async () => {
    const { layer } = capa(OCT_07);
    const r = await layer.generate(pregunta("Una pregunta."));
    expect(r.report.cost.basis).toBe("measured");
    expect(r.report.cost.actual).toBeCloseTo((1_000 / 1000) * 0.00075 + (100 / 1000) * 0.00375, 12);
    expect(avisosCon("no cost model configured")).toBe(0);
  });
});

describe("gateway: desde el 2026-10-08, «not metered», 0 registros y el aviso una vez", () => {
  let recursos: (Server | GatewayArrancado)[] = [];
  afterEach(async () => {
    for (const r of recursos) {
      if ("cerrar" in r) await r.cerrar();
      else await new Promise((res) => r.close(res));
    }
    recursos = [];
  });

  function escuchar(manejar: (cuerpo: Buffer, url: string, res: ServerResponse) => void): Promise<number> {
    return new Promise((resolve) => {
      const s = createServer(async (req, res) => {
        const trozos: Buffer[] = [];
        for await (const c of req) trozos.push(c as Buffer);
        manejar(Buffer.concat(trozos), req.url ?? "", res);
      });
      recursos.push(s);
      s.listen(0, "127.0.0.1", () => resolve((s.address() as { port: number }).port));
    });
  }

  async function montar() {
    let respondidas = 0;
    const upstream = await escuchar((_cuerpo, _url, res) => {
      respondidas += 1;
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          object: "chat.completion",
          model: "gemini-3.7-flash",
          choices: [{ index: 0, message: { role: "assistant", content: "Vale." }, finish_reason: "stop" }],
          usage: { prompt_tokens: 1_000, completion_tokens: 100 },
        }),
      );
    });
    const lotes: unknown[][] = [];
    const ingesta = await escuchar((cuerpo, url, res) => {
      res.writeHead(url.startsWith("/api/org/entitlements") ? 200 : 202, { "content-type": "application/json" });
      if (url.startsWith("/api/org/entitlements")) return res.end('{"features":[]}');
      lotes.push(JSON.parse(cuerpo.toString("utf8")) as unknown[]);
      res.end('{"ingested":1}');
    });
    const lineas: string[] = [];
    const gw = await arrancarGateway({
      license: testLicense(),
      puerto: 0,
      upstream: `http://127.0.0.1:${upstream}`,
      serviceAccountKey: "bvk_test",
      meteringUrl: `http://127.0.0.1:${ingesta}`,
      seatId: "t",
      log: (l) => lineas.push(l),
    });
    recursos.push(gw);
    const pedir = async (): Promise<Response> =>
      fetch(`http://127.0.0.1:${gw.puerto}/v1/chat/completions`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ model: "gemini-3.7-flash", messages: [{ role: "user", content: "hola" }] }),
      });
    const registros = async (esperados: number): Promise<Record<string, unknown>[]> => {
      await gw.cerrar();
      const t0 = Date.now();
      while (lotes.flat().length < esperados && Date.now() - t0 < 3000) await new Promise((r) => setTimeout(r, 20));
      return lotes.flat() as Record<string, unknown>[];
    };
    return { pedir, registros, lineas, respondidas: () => respondidas };
  }

  /** Solo el reloj: los sockets y los temporizadores siguen siendo los de verdad. */
  const relojEn = (ms: number): void => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(ms);
  };

  it("el 15-12-2026: las respuestas llegan intactas, 0 registros, una línea por petición y UN aviso", async () => {
    relojEn(DIC_15);
    const g = await montar();
    for (let i = 0; i < 2; i++) {
      const r = await g.pedir();
      expect(r.status).toBe(200);
      expect(((await r.json()) as { choices: { message: { content: string } }[] }).choices[0]!.message.content).toBe("Vale.");
    }
    expect(g.respondidas()).toBe(2);
    expect(await g.registros(0)).toEqual([]);
    const noMedidas = g.lineas.filter((l) => l.includes('not metered: model "gemini-3.7-flash" has no list price in the catalog since 2026-10-08'));
    expect(noMedidas).toHaveLength(2);
    // Lo que se le dice es lo que pasa: el fichero de precios no aplica a un
    // modelo del catálogo, así que no se le aconseja.
    for (const l of noMedidas) {
      expect(l).toContain("a catalogue model without a published price: BVSALA_PRICES_FILE does not apply to it)");
      expect(l).not.toContain("set a price with");
    }
    expect(
      avisosCon(
        '[bvsala gateway] model "gemini-3.7-flash" has no published list price in the catalog since 2026-10-08 ' +
          "(its last price ended and none was published after it); its usage is forwarded but not metered, " +
          "and BVSALA_PRICES_FILE does not apply to a catalogue model.",
      ),
    ).toBe(1);
    expect(avisosCon("is not in the price catalog")).toBe(0);
    // El medidor, directo: sin precio no hay coste que poner.
    expect(costeMedido("gemini-3.7-flash", { input_tokens: 1_000, output_tokens: 100 }, DIC_15)).toBeNull();
  });

  it("el 15-12-2026 con BVSALA_PRICES_FILE poniéndole precio: sigue «not metered», 0 registros, y no se usa la cifra", async () => {
    preciosAMano(A_MANO_37);
    relojEn(DIC_15);
    const g = await montar();
    expect((await g.pedir()).status).toBe(200);
    expect(await g.registros(0)).toEqual([]);
    const linea = g.lineas.find((l) => l.includes("not metered"))!;
    expect(linea).toContain('model "gemini-3.7-flash" has no list price in the catalog since 2026-10-08');
    expect(linea).toContain("BVSALA_PRICES_FILE does not apply to it");
    expect(g.lineas.join("\n")).not.toContain("priced by you");
    expect(avisosCon("the price YOU set")).toBe(0);
  });

  it("el 7-10-2026: su precio de 2026, un registro `measured` y ningún aviso", async () => {
    relojEn(OCT_07);
    const g = await montar();
    expect((await g.pedir()).status).toBe(200);
    const regs = await g.registros(1);
    expect(regs).toHaveLength(1);
    expect(regs[0]!["basis"]).toBe("measured");
    expect(regs[0]!["actualCost"] as number).toBeCloseTo((1_000 / 1000) * 0.00075 + (100 / 1000) * 0.00375, 12);
    expect(avisosCon("is not in the price catalog")).toBe(0);
  });
});
