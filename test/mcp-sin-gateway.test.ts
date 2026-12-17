import { spawn, spawnSync } from "node:child_process";
import { existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import {
  ERROR_PARAMETROS,
  HERRAMIENTAS,
  MAX_BYTES_DE_PACKAGE_JSON,
  MAX_CARACTERES_DEL_PLAN,
  MAX_PARECIDOS,
  PUERTO_POR_DEFECTO,
  SIN_GATEWAY,
  VERSIONES_MCP,
  crearServidorMcp,
  modelosParecidos,
  respaldoDelDia,
  sondaDeSoloPackageJson,
  validarArgumentos,
  type OpcionesDeMcp,
} from "../gateway/mcp.js";
import { IDS_DE_TERMINAL, doctor, recetaDeTerminal } from "../gateway/doctor.js";
import { DECLARADO_SIN_VERSION, conFicheros, detectar, jsonDelPlan, planear, type SondaDeProyecto } from "../gateway/init.js";
import { CAPAS, MODOS_DE_COMPACTACION } from "../gateway/init-fragmentos.js";
import { CATALOGO, PRECIOS_AL_DIA, clavesRetiradas, tramoPorLongitud, tramosDePrecio } from "../src/pricing/catalogo.js";
import { olvidarPreciosDelUsuario } from "../src/pricing/precios-del-usuario.js";
import { listPrice } from "../src/index.js";

/**
 * FASE 4 DE AGENTES DE CÓDIGO (17-12-2026): `bvsala mcp` ÚTIL SIN GATEWAY.
 *
 * Tres herramientas nuevas que funcionan sin gateway y sin red, para que el
 * primer clic desde Claude Code, Codex, Cursor o VS Code ya sirva de algo:
 * `price_lookup`, `install_plan` y `terminal_recipe`. Lo que se prueba:
 *
 *   1. SIN RED: un `fetch` espía (el inyectado y el global) no se llama nunca.
 *   2. `price_lookup` da la cifra de `listPrice` para cada fila del catálogo, como
 *      el último precio publicado que consta y no como el de hoy; para otro día,
 *      solo si el catálogo lo respalda; para otro id, solo si es una instantánea
 *      con una fecha que existe; y nunca lee `BVSALA_PRICES_FILE`.
 *   3. `install_plan` es el JSON de `init --json`, con los avisos en los términos
 *      de la herramienta; las claves solo por existencia, y el canario
 *      `bvk_CANARIO_NO_SALE` no sale.
 *   3 bis. Nada de un fichero que no sea un `package.json` de verdad sale de
 *      `install_plan`, ni por un enlace, ni por un error, ni por una versión.
 *   4. `terminal_recipe` son las mismas líneas que `doctor()` para cada terminal.
 *   5. Ninguna respuesta pasa de 20.000 caracteres.
 *   6. El gobierno: solo lectura, esquemas cerrados, 6 herramientas en una página,
 *      las 3 sin gateway primero.
 *   7. De punta a punta, con `tsx gateway/bin.ts mcp` y un puerto cerrado.
 */

const RAIZ = new URL("..", import.meta.url).pathname;
const CANARIO = "bvk_CANARIO_NO_SALE";
const TOPE_DE_RESPUESTA = 20_000;

const rpc = (id: number | string | null, method: string, params?: unknown) =>
  JSON.stringify({ jsonrpc: "2.0", ...(id === null ? {} : { id }), method, ...(params === undefined ? {} : { params }) });

/** Un `fetch` que apunta cada llamada y falla: si alguien lo usa, se nota. */
function fetchEspia() {
  const llamadas: string[] = [];
  const f = ((url: unknown) => {
    llamadas.push(String(url));
    return Promise.reject(new Error("sin red"));
  }) as typeof fetch;
  return { f, llamadas };
}

function servidor(extra: Partial<OpcionesDeMcp> = {}) {
  const espia = fetchEspia();
  const s = crearServidorMcp({ gateway: "http://127.0.0.1:1", version: "9.9.9", fetch: espia.f, ...extra });
  return { s, espia };
}

type Respuesta = Record<string, any>;

/**
 * Los datos de un resultado: `structuredContent` (price_lookup, terminal_recipe)
 * o el JSON del texto (install_plan va solo como texto: ver `soloTexto`).
 * Cuando van los dos, dicen lo mismo.
 */
function datos(result: Respuesta): Respuesta {
  const texto = JSON.parse(result.content[0].text) as Respuesta;
  if (result.structuredContent !== undefined) expect(result.structuredContent).toEqual(texto);
  return texto;
}

async function llamar(s: ReturnType<typeof crearServidorMcp>, name: string, args?: Record<string, unknown>, id = 1) {
  const linea = (await s.manejar(rpc(id, "tools/call", { name, ...(args === undefined ? {} : { arguments: args }) })))!;
  return { linea, r: JSON.parse(linea) as Respuesta };
}

/** Un proyecto de verdad en disco. */
function proyecto(pkg: Record<string, unknown>, extra: Record<string, string> = {}): string {
  const dir = mkdtempSync(join(tmpdir(), "bvsala-f4-"));
  writeFileSync(join(dir, "package.json"), JSON.stringify(pkg));
  for (const [rel, texto] of Object.entries(extra)) {
    mkdirSync(join(dir, rel, ".."), { recursive: true });
    writeFileSync(join(dir, rel), texto);
  }
  return dir;
}

/** El texto de un error de HERRAMIENTA (`isError: true`), que es lo que lee el modelo. */
function errorDeHerramienta(r: Respuesta): string {
  expect(r.error, JSON.stringify(r)).toBeUndefined();
  expect(r.result.isError, JSON.stringify(r)).toBe(true);
  expect(r.result.structuredContent).toBeUndefined();
  return r.result.content[0].text as string;
}

const creados: string[] = [];
afterAll(() => {
  for (const d of creados) rmSync(d, { recursive: true, force: true });
});

// ── 1. Sin red ───────────────────────────────────────────────────────────────

describe("1 · sin red: las tres nuevas no tocan fetch", () => {
  afterEach(() => vi.restoreAllMocks());

  it("ni el fetch inyectado ni el global se llaman, con cualquier argumento", async () => {
    const global = vi.spyOn(globalThis, "fetch").mockImplementation(() => Promise.reject(new Error("sin red")));
    const dir = proyecto({ name: "demo", type: "module", dependencies: { openai: "5.0.0" } });
    creados.push(dir);
    const { s, espia } = servidor();
    const llamadas: Array<[string, Record<string, unknown>]> = [
      ["price_lookup", { model: "gpt-4.1" }],
      ["price_lookup", { model: "no-existe-xyz", date: "2026-01-01" }],
      ["price_lookup", { model: "gemini-3.5-flash" }],
      ["install_plan", { dir }],
      ["install_plan", { dir, compaction: "on" }],
      ["install_plan", { dir: join(dir, "no-hay") }],
      ...IDS_DE_TERMINAL.map((t) => ["terminal_recipe", { terminal: t }] as [string, Record<string, unknown>]),
    ];
    for (const [name, args] of llamadas) {
      const { r } = await llamar(s, name, args);
      expect(r.error, `${name} ${JSON.stringify(args)}`).toBeUndefined();
    }
    expect(espia.llamadas).toEqual([]);
    expect(global).not.toHaveBeenCalled();
  });

  it("y responden sin gateway (puerto cerrado), mientras las de gateway dan isError", async () => {
    const { s } = servidor();
    expect((await llamar(s, "price_lookup", { model: "gpt-4.1" })).r.result.isError).toBe(false);
    expect((await llamar(s, "terminal_recipe", { terminal: "codex", port: 18402 })).r.result.isError).toBe(false);
    const g = (await llamar(s, "gateway_status", {})).r;
    expect(g.result.isError).toBe(true);
    expect(g.result.content[0].text).toMatch(/is not answering/);
  });
});

// ── 2. price_lookup frente a listPrice ───────────────────────────────────────

describe("2 · price_lookup: el último precio publicado del catálogo empaquetado, y nada más", () => {
  const SIN_RETIRADAS = "The catalog does not track whether the provider still serves a model: some entries are retired models with their last published price.";
  const ahora = Date.parse(`${PRECIOS_AL_DIA}T15:00:00Z`);
  const { s } = servidor({ ahora: () => ahora });
  const precio = async (args: Record<string, unknown>) => (await llamar(s, "price_lookup", args)).r.result.structuredContent as Respuesta;
  const porMillon = (x: number) => Number((x * 1000).toPrecision(12));

  it("cada fila del catálogo, el día del catálogo: el precio de listPrice, por millón", async () => {
    for (const k of Object.keys(CATALOGO)) {
      const esperado = listPrice(k, ahora)!;
      const r = await precio({ model: k });
      expect(r.status, k).toBe("priced");
      expect(r.catalogKey, k).toBe(k);
      expect(r.lookupDay).toBe(PRECIOS_AL_DIA);
      expect(r.catalogVersion).toBe(PRECIOS_AL_DIA);
      expect(r.usdPerMillionTokens, k).toEqual({
        input: porMillon(esperado.inputPer1k),
        output: porMillon(esperado.outputPer1k),
        ...(esperado.cachedInputPer1k !== undefined ? { cachedInput: porMillon(esperado.cachedInputPer1k) } : {}),
      });
      expect(r.snapshot, k).toBeUndefined();
      // Lo que no se promete, en TODA respuesta con precio: ni que sea el de hoy, ni
      // que el proveedor siga sirviendo el modelo, ni que sea la factura.
      expect(r.note, k).toContain("Last published list price on record in the UnTwice price catalog (catalogVersion is the day it last changed)");
      expect(r.note, k).toContain("the provider may have changed it since");
      expect(r.note, k).toContain(SIN_RETIRADAS);
      expect(r.note, k).toMatch(/Not an invoice/);
      expect(/The catalog has no cached-input rate/.test(r.note), k).toBe(esperado.cachedInputPer1k === undefined);
    }
  });

  it("⛔ un modelo que su proveedor ya ha apagado sale con su último precio y el aviso, nunca como el precio de hoy", async () => {
    // Retirados el 2026-12-17 según su proveedor; el catálogo no lo anota.
    for (const model of ["claude-sonnet-4-5", "claude-sonnet-4", "claude-opus-4-20250514", "claude-3-opus-20240229", "claude-3-5-sonnet-20240620", "o3", "gpt-4-turbo"]) {
      const r = await precio({ model });
      expect(r.status, model).toBe("priced");
      expect(r.note, model).toContain(SIN_RETIRADAS);
      expect(r.note, model).not.toMatch(/in force today|today's price/);
    }
    const h = HERRAMIENTAS.find((x) => x.name === "price_lookup")!;
    expect(h.description).toContain("the catalog does not track whether the provider still serves a model");
    expect(h.description).toMatch(/^Looks up the last published list price that the UnTwice price catalog holds/);
    expect(h.description).toContain("It may differ from the provider's price today");
    expect(JSON.stringify(h)).not.toMatch(/in force today/);
  });

  it("los ejemplos de la descripción son filas con precio, y ninguno es un modelo retirado o con fecha de apagado", async () => {
    const h = HERRAMIENTAS.find((x) => x.name === "price_lookup")!;
    const ejemplos = /for example (\S+) or (\S+)\. /.exec(h.inputSchema.properties.model!.description)!.slice(1);
    expect(ejemplos).toEqual(["claude-sonnet-5-5", "openai/gpt-6.2-sol"]);
    for (const model of ejemplos) {
      const r = await precio({ model });
      expect(r.status, model).toBe("priced");
      expect(r.snapshot, model).toBeUndefined();
    }
    // Leído el 2026-12-17 en las páginas de retiradas de OpenAI, Anthropic y Google.
    expect(JSON.stringify(h)).not.toMatch(/gpt-4|gpt-5\b|o3|claude-(sonnet|opus)-4|claude-3|gemini-2\.5/);
  });

  it("instantáneas con fecha y prefijo de proveedor: la misma clave, y `snapshot` dice de quién es el precio", async () => {
    for (const [model, clave] of [
      ["claude-haiku-4-5-20251001", "claude-haiku-4-5"],
      ["openai/gpt-4.1", "gpt-4.1"],
      ["gpt-4o-2024-08-06", "gpt-4o"],
    ] as const) {
      const r = await precio({ model });
      expect(r.status, model).toBe("priced");
      expect(r.catalogKey, model).toBe(clave);
      expect(r.usdPerMillionTokens.input, model).toBe(porMillon(listPrice(model, ahora)!.inputPer1k));
      // El prefijo del proveedor no es otro id; una instantánea sí, y se dice.
      expect(r.snapshot, model).toBe(model.endsWith(clave) ? undefined : `priced as ${clave}; the snapshot itself is not verified`);
    }
  });

  /** Un id sin precio aquí: ni cifra, ni clave, y con la clave de su fila entre los parecidos. */
  const sinPrecio = async (model: string, args: Record<string, unknown> = {}) => {
    const r = await precio({ model, ...args });
    expect(r.status, model).toBe("not_in_catalog");
    for (const campo of ["usdPerMillionTokens", "recordedPrices", "catalogKey", "snapshot", "priceBasis"]) expect(r[campo], `${model} ${campo}`).toBeUndefined();
    return r;
  };

  it.each([
    ["gpt-4o-2024-05-13", "gpt-4o"],
    ["openai/gpt-4o-2024-05-13", "gpt-4o"],
    ["gpt-4o-20240513", "gpt-4o"],
    ["gpt-4-1106-vision-preview", "gpt-4"],
    ["gpt-4-0125-preview", "gpt-4"],
    ["gpt-3.5-turbo-0613", "gpt-3.5-turbo"],
  ])("⛔ %s tiene precio propio publicado: no hereda el de %s, y se dice por qué", async (model, clave) => {
    // El emparejador del catálogo sí se lo daría: por eso hace falta la regla.
    expect(listPrice(model, ahora)).toEqual(listPrice(clave, ahora));
    const r = await sinPrecio(model);
    expect(r.note).toContain(`published a price of its own for it, different from the price of ${clave}, so that one is not given`);
    expect(r.similar).toContain(clave);
    expect((await precio({ model: clave })).status).toBe("priced");
  });

  it.each([
    // Parece una fecha y no lo es.
    ["gpt-4.1-9999-99-99", "gpt-4.1"],
    ["claude-opus-5-5-00000000", "claude-opus-5-5"],
    ["gpt-4o-2026-02-30", "gpt-4o"],
    ["gpt-4o-2024-0806", "gpt-4o"],
    // Sin año: no dice de qué día es.
    ["gpt-4-0613", "gpt-4"],
    ["gpt-4-1106-preview", "gpt-4"],
    // Un alias: puede apuntar a otro modelo.
    ["gpt-5-chat-latest", "gpt-5"],
    ["claude-3-5-sonnet-latest", "claude-3-5-sonnet"],
    ["gemini-2.5-pro-preview-05-20", "gemini-2.5-pro"],
    // También el de un modelo cuyo precio acabó: de un alias no consta nada.
    ["gemini-3.5-flash-latest", "gemini-3.5-flash"],
    ["gpt-4.1-2025-04-14-preview", "gpt-4.1"],
  ])("⛔ %s no es una instantánea con fecha de calendario: sin precio, y se nombra la fila de %s", async (model, clave) => {
    const r = await sinPrecio(model);
    expect(r.note).toContain("neither a row of the catalog nor a row followed by the full date of a snapshot");
    expect(r.note).toContain(`The closest row is ${clave}.`);
    expect(r.similar).toContain(clave);
  });

  it("⛔ una instantánea con fecha futura, o posterior al día que se pregunta, no tiene precio", async () => {
    const manana = new Date(ahora + 86_400_000).toISOString().slice(0, 10);
    for (const f of [manana, manana.replaceAll("-", ""), "2099-01-01"]) {
      expect((await sinPrecio(`gpt-4o-${f}`)).note, f).toBe(`The date in this id is after ${PRECIOS_AL_DIA}, so no price is given. The closest row is gpt-4o.`);
    }
    expect((await precio({ model: `gpt-4o-${PRECIOS_AL_DIA}` })).status).toBe("priced");
    // gpt-5.6-sol tiene precio con fecha desde el 2026-12-01; una instantánea del 10, no el día 5.
    expect((await sinPrecio("gpt-5.6-sol-2026-12-10", { date: "2026-12-05" })).note).toMatch(/is after 2026-12-05/);
    expect((await precio({ model: "gpt-5.6-sol-2026-12-10", date: "2026-12-10" })).status).toBe("priced");
    // Lo anunciado para más adelante no cambia la regla: cuenta hoy, no ese día.
    expect((await sinPrecio("gemini-3.8-flash-2026-12-30", { date: "2027-01-02" })).note).toContain(`is after ${PRECIOS_AL_DIA}`);
  });

  it("`priceBasis`: cada fila que el catálogo anota como tarifa de punta o convertida de yuanes, y solo esas", async () => {
    // El catálogo lo dice en el comentario de la línea de cada fila.
    const fuente = readFileSync(join(RAIZ, "src/pricing/catalogo.ts"), "utf8");
    const comentario = new Map([...fuente.matchAll(/^ {2}"([a-z0-9.-]+)":\s*\{ inputPer1k[^}]*\},?[ \t]*(?:\/\/ (.*))?$/gm)].map((m) => [m[1]!, m[2] ?? ""]));
    const vistas: string[] = [];
    for (const k of Object.keys(CATALOGO)) {
      expect(comentario.has(k), k).toBe(true);
      const c = comentario.get(k)!;
      const yuanes = /a (\d+),(\d+) CNY\/USD/.exec(c);
      const region = k === "qwen-plus" ? "Chinese mainland and Global deployment rate, for prompts up to 128K tokens; the International (Singapore) rate is higher" : undefined; // la región no está en el catálogo: Alibaba, 17-12-2026
      const esperado = region ?? (/peak; off-peak half/.test(c) ? "peak-hour rate; off-peak is half" : yuanes ? `converted from CNY at ${yuanes[1]}.${yuanes[2]} CNY/USD` : undefined);
      expect((await precio({ model: k })).priceBasis, k).toBe(esperado);
      if (esperado !== undefined) vistas.push(k);
    }
    expect(vistas.sort()).toEqual(["deepseek-flash", "deepseek-v4-pro", "glm-5.3", "glm-5.3-flash", "qwen-plus"]);
    // «Half» vale para las tres cifras, también la caché: lo dice la misma página que cita el catálogo.
    expect(fuente).toContain("Off-peak rates are half of the peak rates");
    // Una instantánea lleva lo mismo que su clave.
    expect(await precio({ model: "deepseek-flash-20261103" })).toMatchObject({ priceBasis: "peak-hour rate; off-peak is half", snapshot: "priced as deepseek-flash; the snapshot itself is not verified" });
  });

  it("⛔ las propiedades heredadas de Object no son modelos", async () => {
    for (const model of ["constructor", "toString", "valueOf", "hasOwnProperty", "__proto__", "openai/constructor", "openai/__proto__", "isPrototypeOf"]) {
      const r = await precio({ model });
      expect(r.status, model).toBe("not_in_catalog");
      expect(r.catalogKey, model).toBeUndefined();
      expect(r.note, model).not.toMatch(/knows this model/);
    }
  });

  // El reloj de este grupo, dos días después de la versión del catálogo: lo normal.
  const HOY = "2026-12-17";
  const conReloj = servidor({ ahora: () => Date.parse(`${HOY}T09:00:00Z`) }).s;
  const elDia = async (model: string, date?: string) =>
    (await llamar(conReloj, "price_lookup", { model, ...(date === undefined ? {} : { date }) })).r.result.structuredContent as Respuesta;

  it.each([
    // La lectura de caché de Sonnet 5.5 costó el doble hasta el 2026-10-06 (src/pricing/catalogo.ts).
    ["claude-sonnet-5-5", "2026-09-30", /does not record what this model cost/],
    // Haiku 5.5 no existía.
    ["claude-haiku-5-5", "2020-01-01", /may not have existed/],
    ["gpt-4.1", "0000-01-01", /does not record/],
    ["gpt-4.1", "2026-12-14", /does not record/],
    ["gpt-4.1", "2026-12-18", /no price announced/],
    ["gpt-4.1", "9999-12-31", /no price announced/],
    // Con fechas, pero ninguna respalda ese día: el tramo de antes no tiene inicio…
    ["gpt-5.6-sol", "2020-01-01", /last day is 2026-11-30 but does not record when it started/],
    ["gemini-4-carbon", "2026-10-01", /last day is 2026-11-30 but does not record when it started/],
    ["gemini-3.8-flash", "2026-12-01", /last day is 2026-12-31 but does not record when it started/],
    // …y el de hoy no tiene fin, ni nada anunciado detrás.
    ["gpt-5.6-sol", "2027-06-01", /no price announced/],
    ["gpt-5.6-sol", "9999-12-31", /no price announced/],
    // Retirado, en un día de antes de la retirada: la fecha de inicio no consta.
    ["gemini-3.5-flash", "2026-10-01", /last day is 2026-10-07 but does not record when it started/],
  ])("⛔ %s el %s: unknown_that_day, sin un precio para ese día", async (model, date, motivo) => {
    const r = await elDia(model, date);
    expect(r.status).toBe("unknown_that_day");
    expect(r.lookupDay).toBe(date);
    expect(r.usdPerMillionTokens).toBeUndefined();
    expect(r.inForce).toBeUndefined();
    expect(r.note).toMatch(motivo);
    // Sin `date` sí hay precio, y la nota lo dice solo entonces.
    const hoy = (await elDia(model)).status === "priced";
    expect(/For the last published price, leave date out\./.test(r.note)).toBe(hoy);
    expect(r.note).not.toMatch(/in force today/);
  });

  const INFERIDA = "inferred: the day after the announced end of the promotional price; the provider does not state the date";

  it("⛔ `fromBasis`: las fechas de inicio que el catálogo comenta como INFERIDAS, y ninguna más", async () => {
    // El comentario pegado encima de cada fila de VIGENCIA_DE_FILA.
    const fuente = readFileSync(join(RAIZ, "src/pricing/catalogo.ts"), "utf8");
    const vigencias = /const VIGENCIA_DE_FILA[^=]*= \{\n([\s\S]*?)\n\};/.exec(fuente)![1]!;
    const inferidas = [...vigencias.matchAll(/((?: {2}\/\/.*\n)+) {2}"([^"]+)": \{ vigenteDesde: "([\d-]+)"/g)].filter((m) => m[1]!.includes("INFERID")).map((m) => `${m[2]} ${m[3]}`);
    expect(inferidas).toEqual(["gpt-5.6-sol 2026-12-01"]);
    const vistas: string[] = [];
    for (const k of Object.keys(CATALOGO)) {
      const r = await elDia(k);
      for (const f of [r.inForce, r.nextPrice]) if (f?.fromBasis !== undefined) vistas.push(`${k} ${f.from}`);
    }
    expect(vistas).toEqual(inferidas);
    expect((await elDia("gpt-5.6-sol", "2026-12-05")).inForce).toEqual({ from: "2026-12-01", fromBasis: INFERIDA, lastDay: null });
  });

  it("⛔ `nextPrice`: el precio que el catálogo ya tiene detrás, con su fecha (gemini-3.8-flash el 2027-01-01)", async () => {
    const enero = { from: "2027-01-01", lastDay: null, usdPerMillionTokens: { input: 1.5, output: 7.5, cachedInput: 0.15 } };
    for (const [model, date] of [["gemini-3.8-flash", undefined], ["gemini-3.6-flash", undefined], ["gemini-2.5-pro", "2026-12-03"]] as const) {
      const r = await elDia(model, date);
      expect(r, model).toMatchObject({ status: "priced", usdPerMillionTokens: { input: 0.75 }, nextPrice: enero });
      expect(r.note, model).toContain("A null date is one the catalog does not record.");
    }
    // Lo anunciado no tiene otro detrás, y una fila sin fechas tampoco, ni la frase de los `null`.
    expect((await elDia("gemini-3.8-flash", "2027-01-01")).nextPrice).toBeUndefined();
    const sinFechas = await elDia("gpt-4.1");
    expect([sinFechas.inForce, sinFechas.nextPrice]).toEqual([undefined, undefined]);
    expect(sinFechas.note).not.toContain("null date");
  });

  it("unknown_that_day enseña los precios que el catálogo SÍ tiene con fecha, y `null` donde no la tiene", async () => {
    expect((await elDia("gpt-5.6-sol", "2026-11-15")).recordedPrices).toEqual([
      { from: null, lastDay: "2026-11-30", usdPerMillionTokens: { input: 4, output: 20, cachedInput: 0.4 } },
      { from: "2026-12-01", fromBasis: INFERIDA, lastDay: null, usdPerMillionTokens: { input: 5, output: 30, cachedInput: 0.5 } },
    ]);
    expect((await elDia("gpt-4.1", "2026-11-15")).recordedPrices).toBeUndefined();
  });

  it.each([
    // Hoy y cualquier día entre la versión del catálogo y hoy: la fila vigente.
    ["gpt-4.1", HOY, "priced", 2, undefined],
    ["gpt-4.1", "2026-12-15", "priced", 2, undefined],
    // Un tramo con inicio: desde su primer día.
    ["gpt-5.6-sol", "2026-12-01", "priced", 5, { from: "2026-12-01", fromBasis: expect.stringMatching(/^inferred: /), lastDay: null }],
    // Un tramo con fin: hasta su último día, también los que aún no han llegado.
    ["gemini-3.8-flash", "2026-12-31", "priced", 0.75, { from: null, lastDay: "2026-12-31" }],
    ["gemini-2.5-pro", "2026-12-03", "priced", 0.75, { from: "2026-12-01", lastDay: "2026-12-31" }],
    // Lo anunciado, desde su primer día y con su estado propio.
    ["gemini-3.8-flash", "2027-01-01", "announced", 1.5, { from: "2027-01-01", lastDay: null }],
    ["gemini-3.8-flash", "2027-03-01", "announced", 1.5, { from: "2027-01-01", lastDay: null }],
  ])("%s el %s: %s, respaldado por el catálogo", async (model, date, status, input, inForce) => {
    const r = await elDia(model, date);
    expect(r.status).toBe(status);
    expect(r.usdPerMillionTokens.input).toBe(input);
    expect(r.usdPerMillionTokens.output).toBe(porMillon(listPrice(model, Date.parse(`${date}T12:00:00Z`))!.outputPer1k));
    expect(r.inForce).toEqual(inForce);
    if (status === "announced") expect(r.note).toMatch(/^Not in force yet: announced from 2027-01-01, with no end date, so it can change/);
    else expect(r.note).toMatch(/^Last published list price on record in the UnTwice price catalog/);
  });

  it("pasado el 1 de enero, lo anunciado es el último precio; el de diciembre, el de aquel día", async () => {
    const enero = servidor({ ahora: () => Date.parse("2027-01-10T09:00:00Z") }).s;
    const antes = (await llamar(enero, "price_lookup", { model: "gemini-3.8-flash", date: "2026-12-20" })).r.result.structuredContent as Respuesta;
    expect(antes).toMatchObject({ status: "priced", usdPerMillionTokens: { input: 0.75 } });
    expect(antes.note).toMatch(/^List price for that day, from the UnTwice price catalog/);
    const r = (await llamar(enero, "price_lookup", { model: "gemini-3.8-flash" })).r.result.structuredContent as Respuesta;
    expect(r).toMatchObject({ status: "priced", lookupDay: "2027-01-10", usdPerMillionTokens: { input: 1.5 }, inForce: { from: "2027-01-01", lastDay: null } });
  });

  it("⛔ para TODA clave y cualquier día: un precio solo si las fechas del catálogo lo respaldan por los dos lados", () => {
    const dias = ["0000-01-01", "2020-01-01", "2026-06-01", "2026-09-30", "2026-10-07", "2026-10-08", "2026-11-30", "2026-12-01", "2026-12-14", "2026-12-15", "2026-12-16", HOY, "2026-12-18", "2026-12-31", "2027-01-01", "2027-06-01", "9999-12-31"];
    for (const k of [...Object.keys(CATALOGO), ...clavesRetiradas()]) {
      const sinFechas = tramosDePrecio(k).every((t) => t.vigenteDesde === undefined && t.vigenteHasta === undefined);
      for (const dia of dias) {
        const r = respaldoDelDia(k, dia, HOY);
        const enLaVentana = dia >= PRECIOS_AL_DIA && dia <= HOY;
        if (sinFechas) expect(r.que, `${k} ${dia}`).toBe(enLaVentana ? "en-vigor" : "sin-datos");
        if (r.que === "en-vigor") {
          expect(r.tramo.vigenteDesde !== undefined || dia >= PRECIOS_AL_DIA, `${k} ${dia}: sin inicio`).toBe(true);
          expect(r.tramo.vigenteHasta !== undefined || dia <= HOY, `${k} ${dia}: sin fin`).toBe(true);
        }
        if (r.que === "anunciado") expect(r.tramo.vigenteDesde! > HOY && dia >= r.tramo.vigenteDesde!, `${k} ${dia}`).toBe(true);
        // El tramo elegido es el mismo con el que `listPrice` valora ese día.
        if (r.que === "en-vigor" || r.que === "anunciado") expect(r.tramo.precio, `${k} ${dia}`).toEqual(listPrice(k, Date.parse(`${dia}T12:00:00Z`)));
      }
    }
  });

  it("el precio por longitud de prompt: el tramo largo solo por encima del umbral, como listPrice", async () => {
    const clave = Object.keys(CATALOGO).find((k) => tramoPorLongitud(k) !== undefined)!;
    const umbral = tramoPorLongitud(clave)!.masDeTokens;
    const largo = listPrice(clave, ahora, umbral + 1)!;
    const usdLargo = { input: porMillon(largo.inputPer1k), output: porMillon(largo.outputPer1k), cachedInput: porMillon(largo.cachedInputPer1k!) };
    for (const promptTokens of [undefined, 0, umbral, umbral + 1, 10_000_000]) {
      const r = await precio({ model: clave, ...(promptTokens === undefined ? {} : { promptTokens }) });
      expect(r.usdPerMillionTokens.input, String(promptTokens)).toBe(porMillon(listPrice(clave, ahora, promptTokens)!.inputPer1k));
      // El precio largo va siempre dentro, se haya aplicado o no.
      expect(r.longPromptPrice).toEqual({ appliesOverPromptTokens: umbral, applied: (promptTokens ?? 0) > umbral, usdPerMillionTokens: usdLargo });
      expect(r.promptTokens).toBe(promptTokens);
      expect(r.note).toContain("its applied field says whether usdPerMillionTokens is already that rate");
      expect(r.note).not.toContain("nor any higher rate");
    }
    expect((await precio({ model: "gpt-4.1" })).longPromptPrice).toBeUndefined();
  });

  it("⛔ claude-haiku-5-5 sin promptTokens ya dice lo que cuesta por encima de 100.000 tokens", async () => {
    expect(await precio({ model: "claude-haiku-5-5" })).toMatchObject({
      usdPerMillionTokens: { input: 0.1, output: 0.5 },
      longPromptPrice: { appliesOverPromptTokens: 100_000, applied: false, usdPerMillionTokens: { input: 0.5, output: 2.5 } },
    });
  });

  it("⛔ promptTokens en un modelo sin tramo largo en el catálogo: el mismo precio, y `longPromptRate` lo dice", async () => {
    // gpt-5.4 cuesta más por encima de 272.000 tokens, y el catálogo no lo tiene.
    const con = await precio({ model: "gpt-5.4", promptTokens: 500_000 });
    const sin = await precio({ model: "gpt-5.4" });
    expect(con.longPromptRate).toBe("not in this catalog: promptTokens did not change the price shown, and the provider may charge more for long prompts");
    expect(con.note).toContain("nor any higher rate the provider may charge for long prompts.");
    expect(con.usdPerMillionTokens).toEqual(sin.usdPerMillionTokens);
    expect(sin.longPromptRate).toBeUndefined();
    for (const k of Object.keys(CATALOGO)) {
      const r = await precio({ model: k, promptTokens: 1 });
      // Siempre uno de los dos, y nunca los dos: la pregunta tiene respuesta.
      expect([r.longPromptRate !== undefined, r.longPromptPrice !== undefined], k).toEqual(tramoPorLongitud(k) === undefined ? [true, false] : [false, true]);
    }
  });

  it("un modelo retirado: no_price_that_day con la fecha desde la que no tiene precio", async () => {
    const r = await precio({ model: "gemini-3.5-flash" });
    expect(r).toMatchObject({ status: "no_price_that_day", catalogKey: "gemini-3.5-flash", since: "2026-10-08" });
    expect(r.usdPerMillionTokens).toBeUndefined();
    expect(listPrice("gemini-3.5-flash", ahora)).toBeUndefined();
  });

  it("un id que no está: not_in_catalog con hasta 10 parecidos, todos claves del catálogo", async () => {
    const r = await precio({ model: "gpt-4.7" });
    expect(r.status).toBe("not_in_catalog");
    expect(r.catalogKey).toBeUndefined();
    expect(r.similar.length).toBeGreaterThan(0);
    expect(r.similar.length).toBeLessThanOrEqual(MAX_PARECIDOS);
    for (const k of r.similar) expect([...Object.keys(CATALOGO), ...clavesRetiradas()]).toContain(k);
    expect(r.similar).toContain("gpt-4.1");
    // Las mayúsculas cuentan (el gateway tampoco lo tarifaría), pero el parecido lo encuentra.
    const may = await precio({ model: "GPT-4.1" });
    expect(may.status).toBe("not_in_catalog");
    expect(may.similar[0]).toBe("gpt-4.1");
    for (const x of ["zz", "zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz"]) expect(modelosParecidos(x), x).toEqual([]);
    // Uno mal escrito de un modelo sin precio lleva a su clave, que dice desde cuándo no lo tiene.
    expect(modelosParecidos("gemini-3.5-flsh")).toContain("gemini-3.5-flash");
  });

  it("⛔ nunca lee BVSALA_PRICES_FILE: el id que el fichero tarifa sigue fuera del catálogo", async () => {
    const dir = mkdtempSync(join(tmpdir(), "bvsala-f4-precios-"));
    creados.push(dir);
    const fichero = join(dir, "precios.json");
    writeFileSync(fichero, JSON.stringify({ schema: "bvsala.prices.v1", models: { "mi-modelo-propio": { inputPerMTok: 1, outputPerMTok: 2 } } }));
    const antes = process.env.BVSALA_PRICES_FILE;
    vi.spyOn(console, "warn").mockImplementation(() => {});
    process.env.BVSALA_PRICES_FILE = fichero;
    olvidarPreciosDelUsuario();
    try {
      // El fichero funciona: listPrice lo usa…
      expect(listPrice("mi-modelo-propio")).toMatchObject({ inputPer1k: 0.001, outputPer1k: 0.002 });
      // …y price_lookup no.
      const r = await precio({ model: "mi-modelo-propio" });
      expect(r.status).toBe("not_in_catalog");
      expect(JSON.stringify(r)).not.toMatch(/"input":1\b/);
    } finally {
      if (antes === undefined) delete process.env.BVSALA_PRICES_FILE;
      else process.env.BVSALA_PRICES_FILE = antes;
      olvidarPreciosDelUsuario();
      vi.restoreAllMocks();
    }
  });

  it("argumentos que no valen → isError, con el motivo", async () => {
    for (const [args, motivo] of [
      [{}, /missing required argument: model/],
      [{ model: "" }, /at least 1/],
      [{ model: "   " }, /must not be blank/],
      [{ model: "x".repeat(201) }, /at most 200/],
      [{ model: 4 }, /model must be a string/],
      [{ model: "gpt-4.1", date: "2026-02-30" }, /not a real day/],
      [{ model: "gpt-4.1", date: "17-12-2026" }, /date must match/],
      [{ model: "gpt-4.1", promptTokens: -1 }, /between 0 and 10000000/],
      [{ model: "gpt-4.1", promptTokens: 1.5 }, /must be an integer/],
      [{ model: "gpt-4.1", promptTokens: "5" }, /must be an integer/],
      [{ model: "gpt-4.1", extra: 1 }, /unknown argument "extra"/],
    ] as const) {
      const { r } = await llamar(s, "price_lookup", args as Record<string, unknown>);
      expect(errorDeHerramienta(r), JSON.stringify(args)).toMatch(motivo);
      expect(errorDeHerramienta(r)).toMatch(/^price_lookup: /);
    }
  });
});

// ── 3. install_plan frente a init --json ─────────────────────────────────────

/** El JSON de `init --json` calculado en el proceso, con la misma tubería que bin.ts. */
function initJson(dir: string, env: (n: string) => boolean, opciones: Record<string, string> = {}): Record<string, unknown> {
  const sonda: SondaDeProyecto = {
    leer: (r) => {
      try {
        return readFileSync(r, "utf8");
      } catch {
        return undefined;
      }
    },
    existe: existsSync,
  };
  const d = detectar(dir, sonda);
  if (!d.ok) throw new Error(d.mensaje);
  const p = planear(d.valor, { capa: opciones.stack as never, proveedor: opciones.provider as never, compactacion: opciones.compaction as never }, { node: "24.22.1", env });
  if (!p.ok) throw new Error(p.mensaje);
  return JSON.parse(jsonDelPlan(conFicheros(p.valor, sonda), "9.9.9")) as Record<string, unknown>;
}

describe("3 · install_plan: el mismo JSON que init --json, sin abrir un .env", () => {
  let next = "";
  beforeAll(() => {
    next = proyecto(
      { name: "web", private: true, scripts: { dev: "next dev" }, dependencies: { next: "15.1.0", ai: "5.0.0", "@ai-sdk/openai": "2.0.0" }, devDependencies: { typescript: "5.6.0" } },
      {
        "app/page.tsx": "export default function P() { return null }\n",
        "tsconfig.json": "{}\n",
        ".env.local": `BIVELIO_SERVICE_KEY=${CANARIO}\nOPENAI_API_KEY=sk-CANARIO\n`,
        "node_modules/ai/package.json": JSON.stringify({ name: "ai", version: "5.0.7" }),
      },
    );
    creados.push(next);
  });

  const envConClave = (n: string) => n === "BIVELIO_SERVICE_KEY";

  it("igual que init --json en cada campo, para cada combinación de opciones", async () => {
    const { s } = servidor({ envPuesta: envConClave, node: "24.22.1" });
    for (const opciones of [{}, { compaction: "on" }, { compaction: "measure" }, { stack: "sdk", provider: "anthropic" }, { provider: "openai" }] as Array<Record<string, string>>) {
      const r = (await llamar(s, "install_plan", { dir: next, ...opciones })).r.result;
      expect(r.isError, JSON.stringify(opciones)).toBe(false);
      expect(r.structuredContent).toBeUndefined();
      const { scope, apply, ...plan } = datos(r);
      expect(plan, JSON.stringify(opciones)).toEqual(initJson(next, envConClave, opciones));
      expect(scope).toEqual({ readOnly: true, gateway: null, network: false });
      const banderas = Object.entries(opciones).map(([k, v]) => ` --${k} ${v}`).join("");
      expect(apply.command).toBe(`npx -y @bivelio/savings-layer@9.9.9 init --write${banderas}`);
      expect(apply.cwd).toBe(next);
      expect(apply.note).toMatch(/Nothing was written, installed or run/);
    }
  });

  it("⛔ las claves solo por existencia: `set`, nunca el valor; el canario no sale y el .env no se abre", async () => {
    const leidas: string[] = [];
    const sonda: SondaDeProyecto = {
      leer: (r) => {
        leidas.push(r);
        return sondaDeSoloPackageJson.leer(r);
      },
      existe: (r) => sondaDeSoloPackageJson.existe(r),
    };
    const antes = process.env.BIVELIO_SERVICE_KEY;
    process.env.BIVELIO_SERVICE_KEY = CANARIO;
    try {
      // La envPuesta por defecto mira process.env: aquí la clave ESTÁ puesta, con el canario de valor.
      const s = crearServidorMcp({ gateway: "http://127.0.0.1:1", version: "9.9.9", sonda, fetch: fetchEspia().f });
      const { linea, r } = await llamar(s, "install_plan", { dir: next });
      expect(r.result.isError).toBe(false);
      expect(linea).not.toContain(CANARIO);
      expect(linea).not.toContain("sk-CANARIO");
      const claves = datos(r.result).keys as Array<{ name: string; set: boolean }>;
      expect(claves.find((k) => k.name === "BIVELIO_SERVICE_KEY")?.set).toBe(true);
      for (const k of claves) expect(Object.keys(k).sort()).toEqual(["name", "purpose", "set"]);
      expect(leidas.length).toBeGreaterThan(0);
      for (const l of leidas) expect(l.endsWith("package.json"), l).toBe(true);
    } finally {
      if (antes === undefined) delete process.env.BIVELIO_SERVICE_KEY;
      else process.env.BIVELIO_SERVICE_KEY = antes;
    }
  });

  it("⛔ la sonda real solo lee package.json, y no uno gigante", () => {
    expect(sondaDeSoloPackageJson.leer(join(next, ".env.local"))).toBeUndefined();
    expect(sondaDeSoloPackageJson.existe(join(next, ".env.local"))).toBe(true);
    expect(sondaDeSoloPackageJson.leer(join(next, "package.json"))).toContain('"name":"web"');
    const grande = proyecto({ name: "g", description: "x".repeat(MAX_BYTES_DE_PACKAGE_JSON) });
    creados.push(grande);
    expect(sondaDeSoloPackageJson.leer(join(grande, "package.json"))).toBeUndefined();
    // Un directorio que se llama package.json no se lee.
    const raro = mkdtempSync(join(tmpdir(), "bvsala-f4-raro-"));
    creados.push(raro);
    mkdirSync(join(raro, "package.json"));
    expect(sondaDeSoloPackageJson.leer(join(raro, "package.json"))).toBeUndefined();
  });

  it("sin dir: el proyecto por defecto; con uno relativo, de red o una pila imposible, y sin package.json: isError", async () => {
    const { s } = servidor({ dirPorDefecto: () => next, envPuesta: () => false, node: "24.22.1" });
    const r = (await llamar(s, "install_plan")).r.result;
    expect(datos(r).dir).toBe(next);
    expect(datos(r).keys.every((k: { set: boolean }) => k.set === false)).toBe(true);
    for (const [args, motivo] of [
      [{ dir: "relativo/a/nada" }, /dir must be an absolute path/],
      [{ dir: "//servidor/recurso" }, /dir must be a path on this machine, not a network path/],
      [{ dir: "\\\\servidor\\recurso" }, /not a network path/],
      [{ dir: "\\\\?\\UNC\\servidor\\recurso" }, /not a network path/],
      [{ dir: next, stack: "anthropic-sdk", provider: "openai" }, /stack anthropic-sdk only works with provider anthropic/],
      [{ dir: next, stack: "rails" }, /stack must be one of/],
      [{ dir: next, compaction: "max" }, /compaction must be one of/],
      [{ dir: next, write: true }, /unknown argument "write"/],
    ] as const) {
      const e = errorDeHerramienta((await llamar(s, "install_plan", args as Record<string, unknown>)).r);
      expect(e, JSON.stringify(args)).toMatch(motivo);
      // Los nombres son los de esta herramienta, no los de la línea de comandos.
      expect(e).not.toMatch(/--(cwd|stack|provider|compaction)/);
    }
    // Una ruta de red no llega ni a la sonda.
    const tocadas: string[] = [];
    const vigia = servidor({ sonda: { leer: (r) => (tocadas.push(r), undefined), existe: (r) => (tocadas.push(r), false) }, dirPorDefecto: () => "//servidor/recurso" }).s;
    expect(errorDeHerramienta((await llamar(vigia, "install_plan")).r)).toMatch(/not a network path/);
    expect(tocadas).toEqual([]);
    const vacio = mkdtempSync(join(tmpdir(), "bvsala-f4-vacio-"));
    creados.push(vacio);
    const sin = errorDeHerramienta((await llamar(s, "install_plan", { dir: vacio })).r);
    expect(sin).toContain(`no package.json in ${vacio}. Pass \`dir\``);
    expect(sin).not.toMatch(/--cwd/);
  });

  it("la raíz de un monorepo: el aviso dice `dir`, no --cwd", async () => {
    const mono = proyecto({ name: "mono", private: true, workspaces: ["packages/*"] });
    creados.push(mono);
    const { s } = servidor({ envPuesta: () => false, node: "24.22.1" });
    const notas = (datos((await llamar(s, "install_plan", { dir: mono })).r.result).notes as string[]).join("\n");
    expect(notas).toMatch(/monorepo root: run init inside the package that calls the LLM \(pass its folder as `dir`\)/);
    expect(notas).not.toMatch(/--cwd/);
  });

  it("`set` es el entorno del servidor, y la descripción lo dice: una clave solo en .env.local sale sin poner", async () => {
    const { s } = servidor({ envPuesta: () => false, node: "24.22.1" });
    const claves = datos((await llamar(s, "install_plan", { dir: next })).r.result).keys as Array<{ name: string; set: boolean }>;
    // next/.env.local tiene BIVELIO_SERVICE_KEY; el entorno del servidor, no.
    expect(claves.find((k) => k.name === "BIVELIO_SERVICE_KEY")?.set).toBe(false);
    expect(HERRAMIENTAS.find((h) => h.name === "install_plan")!.description).toMatch(/only in a \.env file shows as not set/);
  });
});

// ── 3 bis. Nada de otro fichero ──────────────────────────────────────────────

describe("3 bis · ⛔ install_plan no devuelve contenido de ningún fichero que no sea un package.json de verdad", () => {
  // Inventado. Ni entero ni a trozos: la fuga que se arregló sacaba diez caracteres.
  const SECRETO = "zqFAKEvwSECRETOxkNOSALE9182736450hj";
  const sinRastro = (linea: string) => {
    for (let i = 0; i + 6 <= SECRETO.length; i++) expect(linea, SECRETO.slice(i, i + 6)).not.toContain(SECRETO.slice(i, i + 6));
  };
  const carpeta = () => {
    const d = mkdtempSync(join(tmpdir(), "bvsala-f4-canario-"));
    creados.push(d);
    return d;
  };
  const { s } = servidor({ envPuesta: () => false, node: "24.22.1" });
  const plan = (dir: string) => llamar(s, "install_plan", { dir });

  it.each([
    ["un .env", ".env", `FAKE_SECRET=${SECRETO}\n`],
    ["un fichero que solo tiene el secreto", "token", SECRETO],
    ["un JSON con otro nombre", "credentials.json", JSON.stringify({ token: SECRETO, dependencies: { next: SECRETO, "@bivelio/savings-layer": SECRETO } })],
  ])("package.json enlazado a %s: no se lee", async (_que, nombre, contenido) => {
    const d = carpeta();
    writeFileSync(join(d, nombre), contenido);
    symlinkSync(nombre, join(d, "package.json"));
    expect(sondaDeSoloPackageJson.leer(join(d, "package.json"))).toBeUndefined();
    const { linea, r } = await plan(d);
    expect(errorDeHerramienta(r)).toMatch(/no package\.json in .*links to a file with another name/);
    sinRastro(linea);
    // Tampoco con el enlace de segunda mano, ni por el package.json de una dependencia.
    const e = proyecto({ name: "x", dependencies: { next: "15.1.0" } });
    creados.push(e);
    mkdirSync(join(e, "node_modules", "next"), { recursive: true });
    symlinkSync(join(d, "package.json"), join(e, "node_modules", "next", "package.json"));
    const dep = await plan(e);
    expect(datos(dep.r.result).detected.hostVersion).toBe("15.1.0");
    sinRastro(dep.linea);
  });

  it("un enlace DURO a un .env no se distingue por el nombre, y aun así no sale nada", async () => {
    const d = carpeta();
    writeFileSync(join(d, ".env"), `FAKE_SECRET=${SECRETO}\n`);
    linkSync(join(d, ".env"), join(d, "package.json"));
    const { linea, r } = await plan(d);
    expect(errorDeHerramienta(r)).toBe(`the package.json in ${d} is not valid JSON. Fix it and ask again.`);
    sinRastro(linea);
  });

  it("los enlaces legítimos siguen valiendo: la carpeta de un paquete (pnpm) y otro package.json", async () => {
    const d = proyecto({ name: "web", dependencies: { next: "^15.0.0" } }, { "node_modules/.pnpm/next@15.1.3/node_modules/next/package.json": JSON.stringify({ name: "next", version: "15.1.3" }) });
    creados.push(d);
    symlinkSync(join(".pnpm", "next@15.1.3", "node_modules", "next"), join(d, "node_modules", "next"));
    expect(datos((await plan(d)).r.result).detected).toMatchObject({ host: "next", hostVersion: "15.1.3" });
    const e = carpeta();
    symlinkSync(join(d, "package.json"), join(e, "package.json"));
    expect(datos((await plan(e)).r.result).detected).toMatchObject({ host: "next", hostVersion: "15.0.0" });
  });

  it.each([
    ["roto al principio", `${SECRETO}`],
    ["roto a la mitad", `{"name":"x","token":"${SECRETO}" "otro"}`],
    ["sin cerrar", `{"token":"${SECRETO}`],
    ["una lista", `["${SECRETO}"]`],
    ["un texto", `"${SECRETO}"`],
  ])("un package.json %s: el error es fijo, sin el mensaje de JSON.parse", async (_que, contenido) => {
    const d = carpeta();
    writeFileSync(join(d, "package.json"), contenido);
    const { linea, r } = await plan(d);
    expect(errorDeHerramienta(r)).toMatch(/^the package\.json in \S+ is not (valid JSON|a JSON object)\. Fix it and ask again\.$/);
    sinRastro(linea);
    expect(linea).not.toMatch(/Unexpected|position|token/);
  });

  it.each([
    `git+https://usuario:${SECRETO}@github.com/org/repo.git`,
    `git+https://${SECRETO}@github.com/org/repo.git#semver:^1.2.3`,
    `https://usuario:${SECRETO}@registro.example/savings-layer-1.2.3.tgz?token=${SECRETO}`,
    `git+ssh://git:${SECRETO}@github.com/org/repo.git`,
    `github:usuario:${SECRETO}@org/repo`,
    `npm:${SECRETO}@latest`,
    `file:../${SECRETO}`,
    `1.2.3 ${SECRETO}`,
    SECRETO,
  ])("instalado desde «%s»: ni el usuario, ni la clave, ni sus dígitos", async (fuente) => {
    const d = proyecto({ name: "x", dependencies: { "@bivelio/savings-layer": fuente, next: fuente, ai: fuente } });
    creados.push(d);
    const { linea, r } = await plan(d);
    const { detected, notes } = datos(r.result);
    expect(detected.installed).toBe(DECLARADO_SIN_VERSION);
    expect(detected.hostVersion).toBeNull();
    expect(notes.join("\n")).not.toMatch(/outside what the adapter supports/);
    sinRastro(linea);
    expect(linea).not.toContain("usuario");
  });

  it("una versión o un rango semver sí salen, tal cual", async () => {
    for (const [declarado, instalado] of [["^1.2.11", "1.2.11"], ["*", "*"], [">=1.2 <2", "1.2.0"]] as const) {
      const d = proyecto({ name: "x", dependencies: { "@bivelio/savings-layer": declarado } });
      creados.push(d);
      expect(datos((await plan(d)).r.result).detected.installed, declarado).toBe(instalado);
    }
  });

  it.each([
    ["el secreto", SECRETO],
    ["el secreto detrás de una versión", `15.1.0 ${SECRETO}`],
    ["300.000 caracteres", "9".repeat(300_000)],
    ["300.000 caracteres con forma de versión", `15.1.0-${"a".repeat(300_000)}`],
  ])("la versión de node_modules es %s: se usa la declarada", async (_que, version) => {
    const d = proyecto(
      { name: "x", dependencies: { next: "15.1.0", ai: "^7.0.0", "@bivelio/savings-layer": "^1.2.0" } },
      Object.fromEntries(["next", "ai", "@bivelio/savings-layer"].map((p) => [`node_modules/${p}/package.json`, JSON.stringify({ name: p, version })])),
    );
    creados.push(d);
    const { linea, r } = await plan(d);
    expect(datos(r.result).detected).toMatchObject({ hostVersion: "15.1.0", installed: "1.2.0" });
    sinRastro(linea);
    expect(r.result.content[0].text.length).toBeLessThan(TOPE_DE_RESPUESTA);
  });

  it("y aunque la sonda devolviera otro fichero, el plan no lo cita", async () => {
    for (const texto of [SECRETO, `A=${SECRETO}`, JSON.stringify({ name: SECRETO, scripts: { dev: SECRETO }, type: SECRETO, packageManager: SECRETO, workspaces: SECRETO, version: SECRETO, dependencies: { next: SECRETO, [SECRETO]: SECRETO } })]) {
      const espia = servidor({ envPuesta: () => false, node: "24.22.1", sonda: { leer: () => texto, existe: () => true } }).s;
      sinRastro((await llamar(espia, "install_plan", { dir: "/p/app" })).linea);
    }
    // Ni por una excepción inesperada: el mensaje no se repite.
    const roto = servidor({ sonda: { leer: () => { throw new Error(SECRETO); }, existe: () => true } }).s;
    const { linea, r } = await llamar(roto, "install_plan", { dir: "/p/app" });
    expect(errorDeHerramienta(r)).toBe("install_plan failed unexpectedly (Error)");
    sinRastro(linea);
  });
});

// ── 4. terminal_recipe frente a doctor() ─────────────────────────────────────

/** Las líneas de la sección de un terminal en el informe del doctor, sin la cabecera ni el nombre. */
function lineasDelDoctor(texto: string, id: string): string[] {
  const l = texto.split("\n");
  const i = l.findIndex((x) => x.startsWith(`» ${id}: `));
  if (i < 0) throw new Error(`sin sección para ${id}`);
  const fin = l.indexOf("", i);
  return l.slice(i + 2, fin);
}

describe("4 · terminal_recipe: la receta de doctor() para cada terminal, sin detectar nada", () => {
  it("21 terminales, los del informe y en su orden", async () => {
    expect(IDS_DE_TERMINAL).toHaveLength(21);
    const { texto } = await doctor(8402, { home: "~", path: "", existe: () => false, enPath: () => false, env: {} });
    expect([...texto.matchAll(/^» ([a-z-]+):/gm)].map((m) => m[1])).toEqual(IDS_DE_TERMINAL);
  });

  it("para cada id y puerto, las mismas líneas que doctor() con home «~»", async () => {
    const { s } = servidor();
    for (const puerto of [8402, 18402]) {
      const { texto } = await doctor(puerto, { home: "~", path: "", existe: () => false, enPath: () => false, env: {} });
      for (const id of IDS_DE_TERMINAL) {
        const r = (await llamar(s, "terminal_recipe", { terminal: id, port: puerto })).r.result.structuredContent as Respuesta;
        const receta = recetaDeTerminal(id, puerto)!;
        expect(r.recipe).toEqual(receta.lineas);
        expect(r.check).toBe(receta.comprobar);
        expect([...r.recipe, ...(r.check === null ? [] : [r.check])].map((x: string) => `  ${x}`), `${id} ${puerto}`).toEqual(lineasDelDoctor(texto, id));
        expect(r).toMatchObject({ terminal: id, port: puerto });
      }
    }
  });

  it("puerto por defecto 8402; rutas con «~», nunca el home de verdad", async () => {
    const { s } = servidor();
    const r = (await llamar(s, "terminal_recipe", { terminal: "codex" })).r.result.structuredContent as Respuesta;
    expect(r.port).toBe(PUERTO_POR_DEFECTO);
    expect(r.recipe.join("\n")).toContain("http://127.0.0.1:8402/v1");
    expect(r.recipe.join("\n")).toContain(join("~", ".codex", "auth.json"));
    for (const id of IDS_DE_TERMINAL) {
      const { linea } = await llamar(s, "terminal_recipe", { terminal: id });
      expect(linea).not.toContain(homedir());
    }
  });

  it("un terminal o un puerto que no vale → isError, con los que valen", async () => {
    const { s } = servidor();
    for (const args of [{}, { terminal: "vim" }, { terminal: "codex", port: 0 }, { terminal: "codex", port: 65536 }, { terminal: "codex", port: "8402" }]) {
      expect(errorDeHerramienta((await llamar(s, "terminal_recipe", args)).r), JSON.stringify(args)).toMatch(/^terminal_recipe: /);
    }
    // El modelo lee la lista entera y puede corregirse.
    const texto = errorDeHerramienta((await llamar(s, "terminal_recipe", { terminal: "vim" })).r);
    for (const id of IDS_DE_TERMINAL) expect(texto).toContain(id);
    expect(recetaDeTerminal("vim", 8402)).toBeUndefined();
    expect(() => recetaDeTerminal("codex", 0)).toThrow(RangeError);
  });
});

// ── 5. Tamaño ────────────────────────────────────────────────────────────────

describe("5 · ninguna respuesta pasa de 20.000 caracteres", () => {
  // Lo que se mide es lo que el cliente le da al modelo: el texto del resultado.
  // Claude Code avisa a partir de 10.000 tokens y corta en 25.000, y este texto
  // (casi todo ASCII) no llega a un token por carácter. La línea entera lleva
  // además el escape de JSON y, en price_lookup y terminal_recipe, la copia
  // estructurada: se le pone su propio techo. install_plan va solo como texto por
  // eso: con `--compaction measure` el plan pasa de 18.000 caracteres.
  it("los peores casos de las tres: el texto, menos de 20.000; la línea JSON-RPC entera, menos de 25.000", async () => {
    const next = proyecto(
      { name: "web", scripts: { dev: "next dev" }, dependencies: { next: "15.1.0", ai: "5.0.0", "@ai-sdk/openai": "2.0.0", "@mastra/core": "1.0.0", langchain: "1.0.0", "@langchain/openai": "1.0.0", openai: "5.0.0", "@anthropic-ai/sdk": "0.60.0" }, devDependencies: { typescript: "5.6.0" } },
      { "app/page.tsx": "", ".env.local": "" },
    );
    creados.push(next);
    const { s } = servidor({ envPuesta: () => false, node: "24.22.1" });
    const largos: Array<[string, number]> = [];
    const lineas: Array<[string, number]> = [];
    const medir = async (name: string, args: Record<string, unknown>) => {
      const { linea, r } = await llamar(s, name, args);
      expect(r.error, `${name} ${JSON.stringify(args)}`).toBeUndefined();
      expect(r.result.isError, `${name} ${JSON.stringify(args)}`).toBe(false);
      const texto = (r.result.content as Array<{ text: string }>).map((c) => c.text).join("");
      largos.push([`${name} ${JSON.stringify(args)}`, texto.length]);
      lineas.push([`${name} ${JSON.stringify(args)}`, linea.length]);
    };
    for (const stack of CAPAS) for (const compaction of MODOS_DE_COMPACTACION) await medir("install_plan", { dir: next, stack, compaction });
    for (const terminal of IDS_DE_TERMINAL) await medir("terminal_recipe", { terminal, port: 65535 });
    await medir("price_lookup", { model: "x".repeat(200) });
    await medir("price_lookup", { model: "claude-haiku-5-5", promptTokens: 200_000 });
    const peor = largos.sort((a, b) => b[1] - a[1])[0]!;
    expect(peor[1], peor[0]).toBeLessThan(TOPE_DE_RESPUESTA);
    const peorLinea = lineas.sort((a, b) => b[1] - a[1])[0]!;
    expect(peorLinea[1], peorLinea[0]).toBeLessThan(25_000);
  });

  it("y el tope se impone: con una ruta larguísima, un error que dice cómo verlo en vez de un plan sin límite", async () => {
    const pkg = JSON.stringify({ name: "web", dependencies: { next: "15.1.0", ai: "^7.0.0" }, devDependencies: { typescript: "5.6.0" } });
    const { s } = servidor({ envPuesta: () => false, node: "24.22.1", sonda: { leer: (r) => (r.includes("node_modules") ? undefined : pkg), existe: () => false } });
    const dir = `/${"x".repeat(4090)}`;
    const texto = errorDeHerramienta((await llamar(s, "install_plan", { dir, compaction: "measure" })).r);
    expect(MAX_CARACTERES_DEL_PLAN).toBe(TOPE_DE_RESPUESTA);
    expect(texto).toMatch(/^the plan is over 20000 characters.*npx -y @bivelio\/savings-layer@9\.9\.9 init --json --compaction measure$/);
    // Cualquier respuesta, también un error que nombra la ruta, cabe.
    expect((await llamar(s, "install_plan", { dir })).linea.length).toBeLessThan(25_000);
  });
});

// ── 6. Gobierno ──────────────────────────────────────────────────────────────

describe("6 · gobierno: solo lectura, esquemas cerrados, nada que mute", () => {
  it("6 herramientas: las 3 de gateway sin argumentos, las 3 sin gateway con esquema cerrado", () => {
    expect(HERRAMIENTAS.map((h) => h.name)).toEqual(["price_lookup", "install_plan", "terminal_recipe", "gateway_status", "session_costs", "compaction_opportunities"]);
    expect([...SIN_GATEWAY].sort()).toEqual(["install_plan", "price_lookup", "terminal_recipe"]);
    for (const h of HERRAMIENTAS) {
      expect(h.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false });
      expect(Object.keys(h.annotations).sort()).toEqual(["destructiveHint", "idempotentHint", "openWorldHint", "readOnlyHint", "title"]);
      expect(h.inputSchema.type).toBe("object");
      expect(h.inputSchema.additionalProperties).toBe(false);
      expect(h.name).not.toMatch(/set|enable|disable|start|stop|run|create|delete|update|write|propose|apply|experiment/i);
      for (const p of Object.values(h.inputSchema.properties)) expect(["string", "integer"]).toContain(p.type);
      for (const r of h.inputSchema.required ?? []) expect(Object.keys(h.inputSchema.properties)).toContain(r);
      if (!SIN_GATEWAY.has(h.name)) expect(h.inputSchema).toEqual({ type: "object", properties: {}, additionalProperties: false });
      else expect(Object.keys(h.inputSchema.properties).length).toBeGreaterThan(0);
    }
  });

  it("los enums salen del código, no de una copia: CAPAS, MODOS_DE_COMPACTACION e IDS_DE_TERMINAL", () => {
    const por = (n: string) => HERRAMIENTAS.find((h) => h.name === n)!.inputSchema.properties as Record<string, { enum?: readonly string[] }>;
    expect(por("install_plan").stack!.enum).toEqual(CAPAS);
    expect(por("install_plan").compaction!.enum).toEqual(MODOS_DE_COMPACTACION);
    expect(por("install_plan").provider!.enum).toEqual(["openai", "anthropic"]);
    expect(por("terminal_recipe").terminal!.enum).toEqual(IDS_DE_TERMINAL);
  });

  it("⛔ tools/list: la PRIMERA página ya trae las 6, con las 3 sin gateway delante, y no hay otra", async () => {
    const { s } = servidor();
    // Un cliente que no siga `nextCursor` tiene que ver las que sirven sin gateway.
    const r = JSON.parse((await s.manejar(rpc(1, "tools/list")))!) as Respuesta;
    const nombres = r.result.tools.map((t: { name: string }) => t.name) as string[];
    expect(nombres).toHaveLength(6);
    expect(new Set(nombres.slice(0, 3))).toEqual(SIN_GATEWAY);
    expect(Object.keys(r.result)).toEqual(["tools"]);
  });

  it("las de gateway siguen sin aceptar argumentos; __proto__ y compañía no cuelan", async () => {
    const { s } = servidor();
    for (const n of ["gateway_status", "session_costs", "compaction_opportunities"]) {
      expect((await llamar(s, n, { model: "x" })).r.error).toMatchObject({ code: ERROR_PARAMETROS, message: `${n} takes no arguments` });
    }
    const proto = (await s.manejar('{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"price_lookup","arguments":{"model":"gpt-4.1","__proto__":{"x":1}}}}'))!;
    expect(errorDeHerramienta(JSON.parse(proto) as Respuesta)).toMatch(/unknown argument "__proto__"; accepted: model, date, promptTokens/);
    // Unos `arguments` que no son un objeto son una petición mal formada, no un valor.
    for (const args of [null, [], "gpt-4.1", 3]) {
      expect((JSON.parse((await s.manejar(rpc(2, "tools/call", { name: "price_lookup", arguments: args })))!) as Respuesta).error.code).toBe(ERROR_PARAMETROS);
    }
  });

  it("un argumento que no vale es un error de HERRAMIENTA en las tres versiones del protocolo; la herramienta desconocida, -32602", async () => {
    for (const protocolVersion of VERSIONES_MCP) {
      const { s } = servidor();
      const ini = JSON.parse((await s.manejar(rpc(1, "initialize", { protocolVersion })))!) as Respuesta;
      expect(ini.result.protocolVersion).toBe(protocolVersion);
      const { r } = await llamar(s, "price_lookup", { model: "gpt-4.1", date: "ayer" });
      // La forma de un CallToolResult en las tres: `content` con texto e `isError`.
      expect(r.result).toEqual({ content: [{ type: "text", text: expect.stringMatching(/^price_lookup: date must match/) }], isError: true });
      expect((await llamar(s, "price_lookups", { model: "gpt-4.1" })).r.error).toMatchObject({ code: ERROR_PARAMETROS, message: "unknown tool: price_lookups" });
    }
  });

  it("el validador, a solas", () => {
    const e = HERRAMIENTAS.find((h) => h.name === "terminal_recipe")!.inputSchema;
    expect(validarArgumentos(e, undefined)).toEqual({ ok: false, mensaje: "missing required argument: terminal" });
    expect(validarArgumentos(e, { terminal: "claude", port: 1 })).toMatchObject({ ok: true, valor: { terminal: "claude", port: 1 } });
    expect(validarArgumentos(e, { terminal: "claude", constructor: 1 })).toMatchObject({ ok: false });
    expect(validarArgumentos({ type: "object", properties: {}, additionalProperties: false }, { a: 1 })).toEqual({ ok: false, mensaje: 'unknown argument "a"; it takes none' });
  });

  it("initialize: las instrucciones nombran las seis y dicen que nada cambia", async () => {
    const { s } = servidor();
    const r = JSON.parse((await s.manejar(rpc(1, "initialize", { protocolVersion: "2025-06-18" })))!) as Respuesta;
    for (const h of HERRAMIENTAS) expect(r.result.instructions).toContain(h.name);
    expect(r.result.instructions).toMatch(/nothing can be changed/);
  });
});

// ── 7. De punta a punta ──────────────────────────────────────────────────────

describe("7 · de punta a punta: `tsx gateway/bin.ts mcp` con el puerto del gateway cerrado", () => {
  const TSX = join(RAIZ, "node_modules/.bin/tsx");
  const BIN = join(RAIZ, "gateway/bin.ts");
  let dir = "";
  let casa = "";

  beforeAll(() => {
    dir = proyecto({ name: "demo", type: "module", dependencies: { openai: "5.0.0" } }, { ".env": `BIVELIO_SERVICE_KEY=${CANARIO}\n` });
    casa = mkdtempSync(join(tmpdir(), "bvsala-f4-casa-"));
    creados.push(dir, casa);
  });

  function mcp(lineas: string[], env: Record<string, string> = {}, cwd = RAIZ): Promise<{ code: number; out: string; err: string }> {
    const hijo = spawn(TSX, [BIN, "mcp", "--port", "1"], {
      cwd,
      env: { PATH: process.env.PATH ?? "", HOME: casa, ...env },
      stdio: ["pipe", "pipe", "pipe"],
    });
    let out = "";
    let err = "";
    hijo.stdout.on("data", (b: Buffer) => (out += b.toString("utf8")));
    hijo.stderr.on("data", (b: Buffer) => (err += b.toString("utf8")));
    const fin = new Promise<number>((r) => hijo.on("close", (c) => r(c ?? -1)));
    hijo.stdin.end(lineas.join("\n") + "\n");
    return fin.then((code) => ({ code, out, err }));
  }

  it("stdin → stdout: 6 herramientas, las 3 nuevas sin isError, gateway_status con isError, y nada más en stdout", async () => {
    const { code, out, err } = await mcp(
      [
        rpc(1, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "0" } }),
        rpc(null, "notifications/initialized"),
        rpc(2, "tools/list"),
        rpc(3, "tools/call", { name: "price_lookup", arguments: { model: "gpt-4.1" } }),
        rpc(4, "tools/call", { name: "install_plan", arguments: { dir } }),
        rpc(5, "tools/call", { name: "terminal_recipe", arguments: { terminal: "codex", port: 18402 } }),
        rpc(6, "tools/call", { name: "gateway_status", arguments: {} }),
      ],
      { BIVELIO_SERVICE_KEY: CANARIO },
    );
    expect(code, err).toBe(0);
    const l = out.trimEnd().split("\n").map((x) => JSON.parse(x) as Respuesta);
    expect(l.map((x) => x.id)).toEqual([1, 2, 3, 4, 5, 6]);
    for (const x of l) expect(x.jsonrpc).toBe("2.0");
    expect(l[1]!.result.tools).toHaveLength(6);
    expect(l[1]!.result.nextCursor).toBeUndefined();
    expect([3, 4, 5].map((i) => l[i - 1]!.result.isError)).toEqual([false, false, false]);
    expect(l[5]!.result.isError).toBe(true);
    expect(l[2]!.result.structuredContent.usdPerMillionTokens.input).toBe(Number((listPrice("gpt-4.1")!.inputPer1k * 1000).toPrecision(12)));
    expect(datos(l[3]!.result).keys.find((k: { name: string }) => k.name === "BIVELIO_SERVICE_KEY").set).toBe(true);
    expect(l[4]!.result.structuredContent.recipe.join("\n")).toContain("http://127.0.0.1:18402/v1");
    expect(out).not.toContain(CANARIO);
    expect(out).not.toContain(casa);
  }, 90_000);

  it("install_plan es el JSON de `bvsala init --json` del mismo proyecto, salvo scope y apply", async () => {
    const env = { PATH: process.env.PATH ?? "", HOME: casa, BIVELIO_SERVICE_KEY: CANARIO };
    const init = spawnSync(TSX, [BIN, "init", "--json", "--cwd", dir], { cwd: RAIZ, env, encoding: "utf8", timeout: 60_000 });
    expect(init.status, init.stderr).toBe(0);
    const { out } = await mcp([rpc(1, "tools/call", { name: "install_plan", arguments: { dir } })], { BIVELIO_SERVICE_KEY: CANARIO });
    const { scope, apply, ...plan } = datos((JSON.parse(out.trim()) as Respuesta).result);
    expect(plan).toEqual(JSON.parse(init.stdout));
    expect(scope.network).toBe(false);
    expect(apply.command).toMatch(/^npx -y @bivelio\/savings-layer@\d+\.\d+\.\d+\S* init --write$/);
  }, 90_000);

  it("sin dir: CLAUDE_PROJECT_DIR si lo hay; si no, el directorio de trabajo", async () => {
    const conVariable = await mcp([rpc(1, "tools/call", { name: "install_plan" })], { CLAUDE_PROJECT_DIR: dir });
    expect(datos((JSON.parse(conVariable.out.trim()) as Respuesta).result).dir).toBe(dir);
    const enElDir = await mcp([rpc(1, "tools/call", { name: "install_plan" })], {}, dir);
    // El directorio de trabajo es el real (en macOS, /tmp es /private/tmp).
    expect(datos((JSON.parse(enElDir.out.trim()) as Respuesta).result).dir).toBe(realpathSync(dir));
  }, 90_000);
});
