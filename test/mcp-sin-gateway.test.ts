import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import {
  ERROR_PARAMETROS,
  HERRAMIENTAS,
  MAX_BYTES_DE_PACKAGE_JSON,
  MAX_PARECIDOS,
  PUERTO_POR_DEFECTO,
  SIN_GATEWAY,
  crearServidorMcp,
  modelosParecidos,
  sondaDeSoloPackageJson,
  validarArgumentos,
  type OpcionesDeMcp,
} from "../gateway/mcp.js";
import { IDS_DE_TERMINAL, doctor, recetaDeTerminal } from "../gateway/doctor.js";
import { conFicheros, detectar, jsonDelPlan, planear, type SondaDeProyecto } from "../gateway/init.js";
import { CAPAS, MODOS_DE_COMPACTACION } from "../gateway/init-fragmentos.js";
import { CATALOGO, PRECIOS_AL_DIA, tramoPorLongitud } from "../src/pricing/catalogo.js";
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
 *   2. `price_lookup` dice lo mismo que `listPrice` para cada fila del catálogo,
 *      y nunca lee `BVSALA_PRICES_FILE`.
 *   3. `install_plan` es, campo a campo, el JSON de `init --json`; las claves solo
 *      por existencia, y el canario `bvk_CANARIO_NO_SALE` no sale.
 *   4. `terminal_recipe` son las mismas líneas que `doctor()` para cada terminal.
 *   5. Ninguna respuesta pasa de 20.000 caracteres.
 *   6. El gobierno: solo lectura, esquemas cerrados, 6 herramientas en 3 páginas.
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

describe("2 · price_lookup: lo mismo que listPrice, del catálogo empaquetado y nada más", () => {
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
      expect(r.day).toBe(PRECIOS_AL_DIA);
      expect(r.catalogVersion).toBe(PRECIOS_AL_DIA);
      expect(r.usdPerMillionTokens, k).toEqual({
        input: porMillon(esperado.inputPer1k),
        output: porMillon(esperado.outputPer1k),
        ...(esperado.cachedInputPer1k !== undefined ? { cachedInput: porMillon(esperado.cachedInputPer1k) } : {}),
      });
      expect(r.note).toMatch(/not your invoice/);
    }
  });

  it("instantáneas con fecha, prefijo de proveedor y otro día: la misma clave y el precio de ese día", async () => {
    for (const [model, clave] of [
      ["claude-haiku-4-5-20251001", "claude-haiku-4-5"],
      ["openai/gpt-4.1", "gpt-4.1"],
      ["gpt-4o-2024-08-06", "gpt-4o"],
    ] as const) {
      const r = await precio({ model });
      expect(r.catalogKey, model).toBe(clave);
      expect(r.usdPerMillionTokens.input, model).toBe(porMillon(listPrice(model, ahora)!.inputPer1k));
    }
    for (const date of ["2026-06-01", "2027-02-01"]) {
      for (const k of ["gpt-4.1", "gemini-2.5-flash", "claude-sonnet-4-5"]) {
        const at = Date.parse(`${date}T12:00:00Z`);
        const r = await precio({ model: k, date });
        const esperado = listPrice(k, at);
        expect(r.day).toBe(date);
        if (esperado === undefined) expect(r.status).toBe("no_price_that_day");
        else expect(r.usdPerMillionTokens.output, `${k} ${date}`).toBe(porMillon(esperado.outputPer1k));
      }
    }
  });

  it("el precio por longitud de prompt: el tramo largo solo por encima del umbral, como listPrice", async () => {
    const clave = Object.keys(CATALOGO).find((k) => tramoPorLongitud(k) !== undefined)!;
    const umbral = tramoPorLongitud(clave)!.masDeTokens;
    for (const promptTokens of [0, umbral, umbral + 1, 10_000_000]) {
      const r = await precio({ model: clave, promptTokens });
      expect(r.usdPerMillionTokens.input, String(promptTokens)).toBe(porMillon(listPrice(clave, ahora, promptTokens)!.inputPer1k));
      expect(r.promptLengthTier).toEqual({ overTokens: umbral, promptTokens, applied: promptTokens > umbral });
    }
    expect((await precio({ model: "gpt-4.1" })).promptLengthTier).toBeUndefined();
  });

  it("un modelo retirado: no_price_that_day con la fecha desde la que no tiene precio", async () => {
    const r = await precio({ model: "gemini-3.5-flash" });
    expect(r).toMatchObject({ status: "no_price_that_day", catalogKey: "gemini-3.5-flash", since: "2026-10-08" });
    expect(r.usdPerMillionTokens).toBeUndefined();
    expect(listPrice("gemini-3.5-flash", ahora)).toBeUndefined();
  });

  it("un id que no está: not_in_catalog con hasta 10 parecidos, todos filas del catálogo", async () => {
    const r = await precio({ model: "gpt-4.7" });
    expect(r.status).toBe("not_in_catalog");
    expect(r.catalogKey).toBeUndefined();
    expect(r.similar.length).toBeGreaterThan(0);
    expect(r.similar.length).toBeLessThanOrEqual(MAX_PARECIDOS);
    for (const k of r.similar) expect(Object.keys(CATALOGO)).toContain(k);
    expect(r.similar).toContain("gpt-4.1");
    // Las mayúsculas cuentan (el gateway tampoco lo tarifaría), pero el parecido lo encuentra.
    const may = await precio({ model: "GPT-4.1" });
    expect(may.status).toBe("not_in_catalog");
    expect(may.similar[0]).toBe("gpt-4.1");
    expect(modelosParecidos("zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz")).toEqual([]);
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

  it("argumentos que no valen → -32602, con el motivo", async () => {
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
      expect(r.error?.code, JSON.stringify(args)).toBe(ERROR_PARAMETROS);
      expect(r.error.message, JSON.stringify(args)).toMatch(motivo);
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

describe("3 · install_plan: el JSON de init --json, campo a campo, sin abrir un .env", () => {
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

  it("sin dir: el proyecto por defecto; con uno relativo o una pila imposible: -32602; sin package.json: isError", async () => {
    const { s } = servidor({ dirPorDefecto: () => next, envPuesta: () => false, node: "24.22.1" });
    const r = (await llamar(s, "install_plan")).r.result;
    expect(datos(r).dir).toBe(next);
    expect(datos(r).keys.every((k: { set: boolean }) => k.set === false)).toBe(true);
    for (const [args, motivo] of [
      [{ dir: "relativo/a/nada" }, /dir must be an absolute path/],
      [{ dir: next, stack: "anthropic-sdk", provider: "openai" }, /only works with --provider anthropic/],
      [{ dir: next, stack: "rails" }, /stack must be one of/],
      [{ dir: next, compaction: "max" }, /compaction must be one of/],
      [{ dir: next, write: true }, /unknown argument "write"/],
    ] as const) {
      const e = (await llamar(s, "install_plan", args as Record<string, unknown>)).r;
      expect(e.error?.code, JSON.stringify(args)).toBe(ERROR_PARAMETROS);
      expect(e.error.message).toMatch(motivo);
    }
    const vacio = mkdtempSync(join(tmpdir(), "bvsala-f4-vacio-"));
    creados.push(vacio);
    const sin = (await llamar(s, "install_plan", { dir: vacio })).r.result;
    expect(sin.isError).toBe(true);
    expect(sin.content[0].text).toMatch(/no package\.json in/);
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

  it("un terminal o un puerto que no vale → -32602", async () => {
    const { s } = servidor();
    for (const args of [{}, { terminal: "vim" }, { terminal: "codex", port: 0 }, { terminal: "codex", port: 65536 }, { terminal: "codex", port: "8402" }]) {
      expect((await llamar(s, "terminal_recipe", args)).r.error?.code, JSON.stringify(args)).toBe(ERROR_PARAMETROS);
    }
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
});

// ── 6. Gobierno ──────────────────────────────────────────────────────────────

describe("6 · gobierno: solo lectura, esquemas cerrados, nada que mute", () => {
  it("6 herramientas: las 3 de gateway sin argumentos, las 3 sin gateway con esquema cerrado", () => {
    expect(HERRAMIENTAS.map((h) => h.name)).toEqual(["gateway_status", "session_costs", "compaction_opportunities", "price_lookup", "install_plan", "terminal_recipe"]);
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

  it("tools/list: 3 páginas de 2, en orden, y la última sin nextCursor", async () => {
    const { s } = servidor();
    const paginas: string[][] = [];
    let cursor: string | undefined;
    do {
      const r = JSON.parse((await s.manejar(rpc(paginas.length + 1, "tools/list", cursor === undefined ? undefined : { cursor })))!) as Respuesta;
      paginas.push(r.result.tools.map((t: { name: string }) => t.name));
      cursor = r.result.nextCursor;
    } while (cursor !== undefined && paginas.length < 10);
    expect(paginas).toEqual([
      ["gateway_status", "session_costs"],
      ["compaction_opportunities", "price_lookup"],
      ["install_plan", "terminal_recipe"],
    ]);
  });

  it("las de gateway siguen sin aceptar argumentos; __proto__ y compañía no cuelan", async () => {
    const { s } = servidor();
    for (const n of ["gateway_status", "session_costs", "compaction_opportunities"]) {
      expect((await llamar(s, n, { model: "x" })).r.error).toMatchObject({ code: ERROR_PARAMETROS, message: `${n} takes no arguments` });
    }
    const proto = (await s.manejar('{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"price_lookup","arguments":{"model":"gpt-4.1","__proto__":{"x":1}}}}'))!;
    expect(JSON.parse(proto).error.code).toBe(ERROR_PARAMETROS);
    for (const args of [null, [], "gpt-4.1", 3]) {
      expect((JSON.parse((await s.manejar(rpc(2, "tools/call", { name: "price_lookup", arguments: args })))!) as Respuesta).error.code).toBe(ERROR_PARAMETROS);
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
        rpc(3, "tools/list", { cursor: "p2" }),
        rpc(4, "tools/list", { cursor: "p4" }),
        rpc(5, "tools/call", { name: "price_lookup", arguments: { model: "gpt-4.1" } }),
        rpc(6, "tools/call", { name: "install_plan", arguments: { dir } }),
        rpc(7, "tools/call", { name: "terminal_recipe", arguments: { terminal: "codex", port: 18402 } }),
        rpc(8, "tools/call", { name: "gateway_status", arguments: {} }),
      ],
      { BIVELIO_SERVICE_KEY: CANARIO },
    );
    expect(code, err).toBe(0);
    const l = out.trimEnd().split("\n").map((x) => JSON.parse(x) as Respuesta);
    expect(l.map((x) => x.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    for (const x of l) expect(x.jsonrpc).toBe("2.0");
    expect([...l[1]!.result.tools, ...l[2]!.result.tools, ...l[3]!.result.tools]).toHaveLength(6);
    expect(l[3]!.result.nextCursor).toBeUndefined();
    expect([5, 6, 7].map((i) => l[i - 1]!.result.isError)).toEqual([false, false, false]);
    expect(l[7]!.result.isError).toBe(true);
    expect(l[4]!.result.structuredContent.usdPerMillionTokens.input).toBe(Number((listPrice("gpt-4.1")!.inputPer1k * 1000).toPrecision(12)));
    expect(datos(l[5]!.result).keys.find((k: { name: string }) => k.name === "BIVELIO_SERVICE_KEY").set).toBe(true);
    expect(l[6]!.result.structuredContent.recipe.join("\n")).toContain("http://127.0.0.1:18402/v1");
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
