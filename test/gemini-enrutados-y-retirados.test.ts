import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";

import {
  CATALOGO,
  clavesRetiradas,
  filaDeCatalogo,
  precioDeLista,
  precioDeListaPropio,
  sinPrecioDeCatalogo,
  tramosDePrecio,
  vigenciasIncoherentes,
} from "../src/pricing/catalogo.js";
import { avisosDePreciosDelUsuario, olvidarPreciosDelUsuario } from "../src/pricing/precios-del-usuario.js";
import { tarifaDeTier } from "../src/pricing/tarifas-de-tier.js";
import { createSavingsLayer, OpenAICompatibleProvider } from "../src/index.js";
import { reiniciarAvisos } from "../src/util/warn-once.js";
import { costeMedido } from "../gateway/medidor.js";
import { arrancarGateway, type GatewayArrancado } from "../gateway/servidor.js";
import { testLicense } from "./helpers/test-license.js";

/**
 * TRES FILAS GEMINI QUE YA ESTABAN MAL ANTES DE LA VERSIÓN 2026-12-15 DEL
 * CATÁLOGO, corregidas con la regla de gemini-3.7-flash: un precio solo entra
 * si una página oficial lo publica (URL, fecha y cita en el código).
 *
 *   · gemini-2.5-pro: «API requests to `gemini-2.5-pro` automatically route to
 *     the replacement model, `gemini-3.8-flash`, at Gemini 3.8 Flash rates»,
 *     «Effective December 1, 2026» (https://ai.google.dev/gemini-api/docs/deprecations,
 *     releída el 2026-12-15). Desde ese día, el precio de 3.8 Flash con sus
 *     tramos (diciembre y 2027) en estándar y Flex; hasta el 30-nov, el suyo.
 *   · gemini-2.5-flash: «… route to … `gemini-3.5-flash-lite`, at Gemini 3.5
 *     Flash-Lite rates», el mismo día. La estándar ya coincidía; la caché Flex
 *     baja de $0.03 a $0.02 desde el 1-dic.
 *   · gemini-3.5-flash: enrutado a gemini-3.6-flash SIN precio desde el
 *     2026-10-08 (notas de versión de ese día). Sale de CATALOGO y el catálogo
 *     lo sigue conociendo, sin precio, como a 3.7 desde el mismo día (la misma
 *     entrada de las notas de versión; test/gemini-3-7-flash-retirado.test.ts).
 * Proveedores e ingesta simulados en 127.0.0.1; nada sale a Internet.
 */

const NOV_30 = Date.parse("2026-11-30T12:00:00Z");
const DIC_01 = Date.parse("2026-12-01T00:00:00Z");
const DIC_15 = Date.parse("2026-12-15T12:00:00Z");
const DIC_31 = Date.parse("2026-12-31T23:59:59.999Z");
const ENE_01 = Date.parse("2027-01-01T00:00:00Z");
const ENE_04 = Date.parse("2027-01-04T12:00:00Z");
const OCT_07 = Date.parse("2026-10-07T12:00:00Z");
const OCT_08 = Date.parse("2026-10-08T00:00:00Z");

const PRO_DE_ANTES = { inputPer1k: 0.00125, outputPer1k: 0.01, cachedInputPer1k: 0.000125 };
const FLASH38_2026 = { inputPer1k: 0.00075, outputPer1k: 0.00375, cachedInputPer1k: 0.000075 };
const FLASH38_2027 = { inputPer1k: 0.0015, outputPer1k: 0.0075, cachedInputPer1k: 0.00015 };
const FLASH35_DE_ANTES = { inputPer1k: 0.0015, outputPer1k: 0.009, cachedInputPer1k: 0.00015 };

const tres = (p: { inputPer1k: number; outputPer1k: number; cachedInputPer1k?: number } | undefined) =>
  p === undefined ? undefined : { inputPer1k: p.inputPer1k, outputPer1k: p.outputPer1k, cachedInputPer1k: p.cachedInputPer1k };

describe("gemini-2.5-pro: al precio de gemini-3.8-flash desde el 1-dic-2026, con sus tramos", () => {
  it("estándar: el suyo hasta el 30-nov, el de 3.8 Flash de 2026 en diciembre y el de 2027 desde el 1-ene", () => {
    expect(CATALOGO["gemini-2.5-pro"]).toEqual(FLASH38_2026);
    expect(tramosDePrecio("gemini-2.5-pro")).toEqual([
      { vigenteHasta: "2026-12-01", precio: PRO_DE_ANTES },
      { vigenteDesde: "2026-12-01", vigenteHasta: "2027-01-01", precio: CATALOGO["gemini-2.5-pro"] },
      { vigenteDesde: "2027-01-01", precio: FLASH38_2027 },
    ]);
    expect(precioDeLista("gemini-2.5-pro", NOV_30)).toEqual(PRO_DE_ANTES);
    for (const at of [DIC_01, DIC_15, DIC_31]) expect(precioDeLista("gemini-2.5-pro", at)).toEqual(FLASH38_2026);
    for (const at of [ENE_01, ENE_04]) expect(precioDeLista("gemini-2.5-pro", at)).toEqual(FLASH38_2027);
    // Cifra a cifra la de su destino, cada día desde el 1-dic; y también con
    // prefijo de pasarela, para la referencia y para un alias que hereda.
    for (const at of [DIC_01, DIC_15, DIC_31, ENE_01, ENE_04]) {
      expect(precioDeLista("google/gemini-2.5-pro", at)).toEqual(precioDeLista("gemini-3.8-flash", at));
      expect(precioDeListaPropio("gemini-2.5-pro", at)).toEqual(precioDeListaPropio("gemini-3.8-flash", at));
      expect(precioDeLista("gemini-2.5-pro-preview", at)).toEqual(precioDeLista("gemini-3.8-flash", at));
    }
    expect(vigenciasIncoherentes()).toEqual([]);
  });

  it("Flex: la suya (con contexto largo) hasta el 30-nov; desde el 1-dic la de 3.8 Flash, cada día, y sin tramo largo", () => {
    const nov = tarifaDeTier("google", "flex", "gemini-2.5-pro", NOV_30)!;
    expect(tres(nov)).toEqual({ inputPer1k: 0.000625, outputPer1k: 0.005, cachedInputPer1k: 0.000125 });
    expect(nov.largo).toBeDefined();
    for (const at of [DIC_01, DIC_15, DIC_31, ENE_01, ENE_04]) {
      const pro = tarifaDeTier("google", "flex", "gemini-2.5-pro", at)!;
      expect(tres(pro), String(new Date(at).toISOString())).toEqual(tres(tarifaDeTier("google", "flex", "gemini-3.8-flash", at)));
      expect(pro.largo).toBeUndefined();
    }
    expect(tres(tarifaDeTier("google", "flex", "gemini-2.5-pro", DIC_15))).toEqual({ inputPer1k: 0.000375, outputPer1k: 0.001875, cachedInputPer1k: 0.0000375 });
    expect(tres(tarifaDeTier("google", "flex", "gemini-2.5-pro", ENE_04))).toEqual(FLASH38_2026);
  });

  it("⛔ el gateway lo mide el 15-12 a $0.75 / $3.75, no a $1.25 / $10 (hasta la versión 2026-12-14, sí)", () => {
    const uso = { input_tokens: 1_000, output_tokens: 100 };
    const pro = costeMedido("gemini-2.5-pro", uso, DIC_15)!;
    expect(pro).toEqual(costeMedido("gemini-3.8-flash", uso, DIC_15));
    expect(pro.costeUsd).toBeCloseTo(1 * 0.00075 + 0.1 * 0.00375, 12);
    expect(costeMedido("gemini-2.5-pro", uso, NOV_30)!.costeUsd).toBeCloseTo(1 * 0.00125 + 0.1 * 0.01, 12);
  });
});

describe("gemini-2.5-flash: al precio de gemini-3.5-flash-lite desde el 1-dic-2026", () => {
  it("estándar: ya coincidía, y coincide cada día (no cambia)", () => {
    expect(CATALOGO["gemini-2.5-flash"]).toEqual(CATALOGO["gemini-3.5-flash-lite"]);
    expect(CATALOGO["gemini-2.5-flash"]).toEqual({ inputPer1k: 0.0003, outputPer1k: 0.0025, cachedInputPer1k: 0.00003 });
    for (const at of [NOV_30, DIC_01, DIC_15, ENE_04]) expect(precioDeLista("gemini-2.5-flash", at)).toEqual(precioDeLista("gemini-3.5-flash-lite", at));
  });

  it("⛔ Flex: la caché a $0.03 hasta el 30-nov y a $0.02 desde el 1-dic, la de 3.5 Flash-Lite", () => {
    expect(tres(tarifaDeTier("google", "flex", "gemini-2.5-flash", NOV_30))).toEqual({ inputPer1k: 0.00015, outputPer1k: 0.00125, cachedInputPer1k: 0.00003 });
    for (const at of [DIC_01, DIC_15, ENE_04]) {
      expect(tres(tarifaDeTier("google", "flex", "gemini-2.5-flash", at))).toEqual(tres(tarifaDeTier("google", "flex", "gemini-3.5-flash-lite", at)));
      expect(tarifaDeTier("google", "flex", "gemini-2.5-flash", at)!.cachedInputPer1k).toBe(0.00002);
    }
  });
});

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

/** BVSALA_PRICES_FILE con una cifra tecleada para 3.5 (la de 3.6 Flash): el fichero NO debe tarifarla. */
function preciosAMano(): string {
  dirDePrecios = mkdtempSync(join(tmpdir(), "bvsala-precios-35-"));
  const ruta = join(dirDePrecios, "precios.json");
  writeFileSync(
    ruta,
    JSON.stringify({
      schema: "bvsala.prices.v1",
      models: { "gemini-3.5-flash": { inputPerMTok: 0.75, outputPerMTok: 3.75 }, "modelo-nuevo-9": { inputPerMTok: 1, outputPerMTok: 2 } },
    }),
  );
  process.env.BVSALA_PRICES_FILE = ruta;
  olvidarPreciosDelUsuario();
  return ruta;
}
const avisosCon = (texto: string): number => warn.mock.calls.filter((c) => String(c[0]).includes(texto)).length;

describe("gemini-3.5-flash: retirado desde el 2026-10-08, conocido sin precio", () => {
  it("ya no es fila de CATALOGO; es una clave retirada con su precio de antes hasta el 2026-10-07", () => {
    expect("gemini-3.5-flash" in CATALOGO).toBe(false);
    expect(clavesRetiradas()).toEqual(["gemini-3.5-flash", "gemini-3.7-flash"]);
    expect(tramosDePrecio("gemini-3.5-flash")).toEqual([{ vigenteHasta: "2026-10-08", precio: FLASH35_DE_ANTES }]);
    for (const m of ["gemini-3.5-flash", "google/gemini-3.5-flash", "gemini-3.5-flash-preview-0715"]) {
      expect(precioDeLista(m, OCT_07), m).toEqual(FLASH35_DE_ANTES);
      for (const at of [OCT_08, DIC_15, ENE_04]) expect(precioDeLista(m, at), m).toBeUndefined();
      expect(sinPrecioDeCatalogo(m, DIC_15), m).toEqual({ clave: "gemini-3.5-flash", desde: "2026-10-08" });
      expect(filaDeCatalogo(m, OCT_07), m).toBe("con-precio");
      expect(filaDeCatalogo(m, DIC_15), m).toBe("sin-precio");
    }
    // No hereda el de 3.6 Flash, aunque Google enrute allí sus peticiones, ni
    // se traga a 3.5 Flash-Lite.
    expect(precioDeLista("gemini-3.6-flash", DIC_15)).toBeDefined();
    expect(precioDeLista("gemini-3.5-flash-lite", DIC_15)).toEqual(CATALOGO["gemini-3.5-flash-lite"]);
    // Sin fila Flex: no acredita nada.
    expect(tarifaDeTier("google", "flex", "gemini-3.5-flash", DIC_15)).toBeUndefined();
  });

  it("⛔ BVSALA_PRICES_FILE no lo tarifa (es del catálogo), y el arranque lo dice", () => {
    const ruta = preciosAMano();
    expect(precioDeLista("gemini-3.5-flash", DIC_15)).toBeUndefined();
    expect(costeMedido("gemini-3.5-flash", { input_tokens: 1_000, output_tokens: 100 }, DIC_15)).toBeNull();
    expect(precioDeLista("modelo-nuevo-9", DIC_15)).toEqual({ inputPer1k: 0.001, outputPer1k: 0.002 });
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(DIC_15);
    const texto = avisosDePreciosDelUsuario((id) => filaDeCatalogo(id)).join("\n");
    expect(texto).toContain(`BVSALA_PRICES_FILE=${ruta}: 1 model(s) priced by you (modelo-nuevo-9).`);
    expect(texto).toContain('"gemini-3.5-flash" is ignored: the built-in catalogue knows that model but has no published price for it in force today');
  });

  it("SDK, el 15-12: se sirve, `estimated` con el precio ilustrativo y el aviso una vez", async () => {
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
      now: () => DIC_15,
    });
    for (const texto of ["Primera pregunta.", "Segunda pregunta, distinta."]) {
      const r = await layer.generate({ model: "google/gemini-3.5-flash", messages: [{ role: "user", content: texto }] });
      expect(r.text).toBe("Vale.");
      expect(r.report.cost.basis).toBe("estimated");
    }
    expect(llamadas).toBe(2);
    expect(avisosCon('no cost model configured for "google/gemini-3.5-flash"')).toBe(1);
  });

  describe("gateway, el 15-12: «not metered», 0 registros, y el aviso dice desde cuándo", () => {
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

    it("las respuestas llegan intactas, ningún registro, y la línea dice «since 2026-10-08»", async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(DIC_15);
      const upstream = await escuchar((_cuerpo, _url, res) => {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            object: "chat.completion",
            model: "gemini-3.5-flash",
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
      const r = await fetch(`http://127.0.0.1:${gw.puerto}/v1/chat/completions`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ model: "gemini-3.5-flash", messages: [{ role: "user", content: "hola" }] }),
      });
      expect(r.status).toBe(200);
      expect(((await r.json()) as { choices: { message: { content: string } }[] }).choices[0]!.message.content).toBe("Vale.");
      await gw.cerrar();
      await new Promise((res) => setTimeout(res, 50));
      expect(lotes.flat()).toEqual([]);
      const linea = lineas.find((l) => l.includes("not metered"))!;
      expect(linea).toContain('model "gemini-3.5-flash" has no list price in the catalog since 2026-10-08');
      expect(linea).toContain("BVSALA_PRICES_FILE does not apply to it");
      expect(avisosCon("is not in the price catalog")).toBe(0);
    });
  });
});
