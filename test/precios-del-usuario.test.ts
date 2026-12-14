import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { CATALOGO, precioDeLista, precioDeListaPropio, tienePrecioDeCatalogo } from "../src/pricing/catalogo.js";
import {
  ESQUEMA_DE_PRECIOS,
  MAX_BYTES_DEL_FICHERO,
  MAX_MODELOS,
  TECHO_ENTRADA_POR_MTOK,
  TECHO_LECTURA_POR_MTOK,
  TECHO_SALIDA_POR_MTOK,
  VARIABLE_DE_PRECIOS,
  avisosDePreciosDelUsuario,
  esPrecioDelUsuario,
  leerFicheroDePrecios,
  lecturaDePreciosDelUsuario,
  olvidarPreciosDelUsuario,
  precioDelUsuario,
  validarPrecios,
} from "../src/pricing/precios-del-usuario.js";
import { tarifaDeTier } from "../src/pricing/tarifas-de-tier.js";
import { reiniciarAvisos } from "../src/util/warn-once.js";
import { costeMedido } from "../gateway/medidor.js";

/**
 * 1.2.9 · PRECIO A MANO PARA UN MODELO QUE EL CATÁLOGO NO TIENE (BVSALA_PRICES_FILE).
 *
 * El día que sale un modelo, el gateway lo reenvía «not metered» hasta la
 * siguiente versión del paquete. Con un JSON local el usuario le pone el precio
 * que ha leído él. Lo que estos tests fijan: el catálogo gana siempre, el id es
 * exacto, un fichero roto no rompe ni inventa nada, y un precio de aquí se
 * reconoce (`esPrecioDelUsuario`) y se avisa.
 */

const NUEVO = "claude-nuevo-9-9";
const fichero = (modelos: unknown) => ({ schema: ESQUEMA_DE_PRECIOS, models: modelos });

describe("validarPrecios", () => {
  it("acepta la forma documentada, con y sin lectura de caché", () => {
    const v = validarPrecios(fichero({ [NUEVO]: { inputPerMTok: 3, outputPerMTok: 15, cacheReadPerMTok: 0.3 }, "otro-modelo": { inputPerMTok: 0, outputPerMTok: 0 } }));
    expect(v.errores).toEqual([]);
    expect(v.modelos.get(NUEVO)).toEqual({ inputPerMTok: 3, outputPerMTok: 15, cacheReadPerMTok: 0.3 });
    expect(v.modelos.get("otro-modelo")).toEqual({ inputPerMTok: 0, outputPerMTok: 0 });
  });

  it.each([
    ["no es un objeto", [], /must be a JSON object/],
    ["sin schema", { models: {} }, /"schema" must be "bvsala\.prices\.v1"/],
    ["schema de otra versión", { schema: "bvsala.prices.v2", models: {} }, /"schema" must be/],
    ["models no es un objeto", { schema: ESQUEMA_DE_PRECIOS, models: [] }, /"models" must be an object/],
  ])("rechaza el fichero entero: %s", (_n, json, patron) => {
    const v = validarPrecios(json);
    expect(v.modelos.size).toBe(0);
    expect(v.errores.join("\n")).toMatch(patron);
  });

  it.each([
    ["unidad equivocada (por 1K con el nombre viejo)", { inputPer1k: 0.003, outputPer1k: 0.015 }, /unknown field "inputPer1k"/],
    ["falta la salida", { inputPerMTok: 3 }, /"outputPerMTok" must be a number/],
    ["precio negativo", { inputPerMTok: -1, outputPerMTok: 15 }, /"inputPerMTok" must be a number/],
    ["precio en texto", { inputPerMTok: "3", outputPerMTok: 15 }, /"inputPerMTok" must be a number/],
    ["NaN no es JSON, pero null sí llega", { inputPerMTok: null, outputPerMTok: 15 }, /"inputPerMTok" must be a number/],
    ["entrada por encima del techo", { inputPerMTok: TECHO_ENTRADA_POR_MTOK + 0.01, outputPerMTok: 15 }, /above the 40 USD/],
    ["salida por encima del techo", { inputPerMTok: 3, outputPerMTok: 3000 }, /above the 80 USD/],
    ["lectura por encima del techo", { inputPerMTok: 30, outputPerMTok: 60, cacheReadPerMTok: TECHO_LECTURA_POR_MTOK + 1 }, /above the 2 USD/],
    ["lectura más cara que la entrada", { inputPerMTok: 0.1, outputPerMTok: 1, cacheReadPerMTok: 0.5 }, /never dearer than fresh input/],
    ["no es un objeto", 3, /must be an object/],
  ])("rechaza la entrada mala y conserva la buena: %s", (_n, mala, patron) => {
    const v = validarPrecios(fichero({ malo: mala, [NUEVO]: { inputPerMTok: 3, outputPerMTok: 15 } }));
    expect(v.modelos.has("malo")).toBe(false);
    expect(v.modelos.has(NUEVO)).toBe(true);
    expect(v.errores.join("\n")).toMatch(patron);
    expect(v.errores.every((e) => e.startsWith('"malo"'))).toBe(true);
  });

  it("un id que no es un id de modelo se rechaza, y un campo de más arriba se dice", () => {
    const v = validarPrecios({ schema: ESQUEMA_DE_PRECIOS, extra: 1, models: { "con espacio": { inputPerMTok: 1, outputPerMTok: 1 }, "": { inputPerMTok: 1, outputPerMTok: 1 } } });
    expect(v.modelos.size).toBe(0);
    expect(v.errores.join("\n")).toMatch(/unknown top-level field "extra"/);
    expect(v.errores.filter((e) => /not a model id/.test(e))).toHaveLength(2);
  });

  it("más modelos que el tope: no se acepta ninguno", () => {
    const muchos = Object.fromEntries(Array.from({ length: MAX_MODELOS + 1 }, (_, i) => [`m-${i}`, { inputPerMTok: 1, outputPerMTok: 1 }]));
    const v = validarPrecios(fichero(muchos));
    expect(v.modelos.size).toBe(0);
    expect(v.errores.join("\n")).toMatch(/too many models/);
  });

  it("los techos son los del ingest (packages/protocol), por millón", () => {
    const protocolo = readFileSync(fileURLToPath(new URL("../packages/protocol/src/index.ts", import.meta.url)), "utf8");
    const techo = (nombre: string) => Number(new RegExp(`const ${nombre} = ([0-9.]+);`).exec(protocolo)![1]) * 1_000;
    expect(TECHO_ENTRADA_POR_MTOK).toBe(techo("TECHO_PRECIO_ENTRADA_PER_1K"));
    expect(TECHO_SALIDA_POR_MTOK).toBe(techo("TECHO_PRECIO_SALIDA_PER_1K"));
    expect(TECHO_LECTURA_POR_MTOK).toBe(techo("TECHO_PRECIO_LECTURA_PER_1K"));
  });
});

describe("el fichero de BVSALA_PRICES_FILE", () => {
  let dir: string;
  let avisos: string[];
  const antes = process.env[VARIABLE_DE_PRECIOS];

  const escribir = (contenido: unknown, nombre = "precios.json"): string => {
    const ruta = join(dir, nombre);
    writeFileSync(ruta, typeof contenido === "string" ? contenido : JSON.stringify(contenido));
    return ruta;
  };
  const usar = (ruta: string) => {
    process.env[VARIABLE_DE_PRECIOS] = ruta;
    olvidarPreciosDelUsuario();
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "bvsala-precios-"));
    avisos = [];
    reiniciarAvisos();
    olvidarPreciosDelUsuario();
    delete process.env[VARIABLE_DE_PRECIOS];
    vi.spyOn(console, "warn").mockImplementation((m: unknown) => void avisos.push(String(m)));
  });
  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(dir, { recursive: true, force: true });
    if (antes === undefined) delete process.env[VARIABLE_DE_PRECIOS];
    else process.env[VARIABLE_DE_PRECIOS] = antes;
    olvidarPreciosDelUsuario();
    reiniciarAvisos();
  });

  it("sin la variable, nada cambia: un modelo sin fila sigue sin precio y no se avisa", () => {
    expect(lecturaDePreciosDelUsuario()).toBeNull();
    expect(precioDeLista(NUEVO)).toBeUndefined();
    expect(precioDelUsuario(NUEVO)).toBeUndefined();
    expect(avisosDePreciosDelUsuario()).toEqual([]);
    expect(avisos).toEqual([]);
  });

  it("un modelo sin fila se tarifa con el precio del usuario, por 1K y marcado como suyo", () => {
    usar(escribir(fichero({ [NUEVO]: { inputPerMTok: 3, outputPerMTok: 15, cacheReadPerMTok: 0.3 } })));
    const p = precioDeLista(NUEVO);
    expect(p).toEqual({ inputPer1k: 0.003, outputPer1k: 0.015, cachedInputPer1k: 0.0003 });
    expect(esPrecioDelUsuario(p)).toBe(true);
    expect(precioDeLista(`anthropic/${NUEVO}`)).toBe(p);
    // Y un precio de catálogo no lo es.
    expect(esPrecioDelUsuario(precioDeLista("claude-opus-5-5"))).toBe(false);
    expect(esPrecioDelUsuario(undefined)).toBe(false);
    expect(esPrecioDelUsuario({ ...p! })).toBe(false);
  });

  it("avisa UNA vez por modelo, con las cifras y diciendo que el precio lo puso el usuario", () => {
    usar(escribir(fichero({ [NUEVO]: { inputPerMTok: 3, outputPerMTok: 15 } })));
    precioDeLista(NUEVO);
    precioDeLista(NUEVO);
    precioDeLista(`anthropic/${NUEVO}`);
    expect(avisos).toHaveLength(1);
    expect(avisos[0]).toContain(`model "${NUEVO}" is not in the price catalogue`);
    expect(avisos[0]).toContain("the price YOU set in BVSALA_PRICES_FILE");
    expect(avisos[0]).toContain("$3 in / $15 out per million tokens, cache reads priced as input");
    expect(avisos[0]).toContain("Not a verified list price");
  });

  it("el gateway mide con él: costeMedido deja de devolver null y su precio es el del usuario", () => {
    const uso = { input_tokens: 1_000, output_tokens: 2_000, cache_read_input_tokens: 10_000 };
    expect(costeMedido(NUEVO, uso)).toBeNull();
    usar(escribir(fichero({ [NUEVO]: { inputPerMTok: 3, outputPerMTok: 15, cacheReadPerMTok: 0.3 } })));
    const m = costeMedido(NUEVO, uso);
    // 1.000 × $3/M + 10.000 × $0.30/M + 2.000 × $15/M = 0,003 + 0,003 + 0,03
    expect(m?.costeUsd).toBeCloseTo(0.036, 12);
    expect(esPrecioDelUsuario(m?.precio)).toBe(true);
  });

  it("EL CATÁLOGO GANA: una entrada para un modelo con fila se ignora y se dice", () => {
    usar(escribir(fichero({ "claude-opus-5-5": { inputPerMTok: 0.01, outputPerMTok: 0.01 }, [NUEVO]: { inputPerMTok: 3, outputPerMTok: 15 } })));
    expect(precioDeLista("claude-opus-5-5")).toBe(CATALOGO["claude-opus-5-5"]);
    expect(precioDeLista("claude-opus-5-5-20260901")).toBe(CATALOGO["claude-opus-5-5"]);
    expect(tienePrecioDeCatalogo("claude-opus-5-5")).toBe(true);
    expect(tienePrecioDeCatalogo(NUEVO)).toBe(false);
    const lineas = avisosDePreciosDelUsuario(tienePrecioDeCatalogo);
    expect(lineas[0]).toContain(`1 model(s) priced by you (${NUEVO})`);
    expect(lineas.join("\n")).toContain('"claude-opus-5-5" is ignored: the built-in catalogue already prices that model');
  });

  it("ID EXACTO: ni la versión vecina, ni la instantánea, ni el sufijo heredan el precio a mano", () => {
    usar(escribir(fichero({ [NUEVO]: { inputPerMTok: 3, outputPerMTok: 15 } })));
    for (const id of [`${NUEVO}-mini`, `${NUEVO}-20270101`, "claude-nuevo-9", `${NUEVO}:free`, "claude-nuevo-9-10"]) {
      expect(precioDeLista(id), id).toBeUndefined();
    }
  });

  it("nunca es «la fila propia»: sin crédito por referencia y sin tarifa de tier", () => {
    usar(escribir(fichero({ [NUEVO]: { inputPerMTok: 3, outputPerMTok: 15, cacheReadPerMTok: 0.3 } })));
    expect(precioDeLista(NUEVO)).toBeDefined();
    expect(precioDeListaPropio(NUEVO)).toBeUndefined();
    expect(tarifaDeTier("anthropic", "batch", NUEVO)).toBeUndefined();
  });

  it.each([
    ["no existe", () => join(tmpdir(), "bvsala-no-existe-precios.json"), /the file does not exist/],
    ["no es JSON", () => "{ esto no es json", /it is not valid JSON/],
    ["es demasiado grande", () => " ".repeat(MAX_BYTES_DEL_FICHERO + 1), /bytes at most/],
  ])("un fichero que %s no rompe nada: sin precio, y se avisa una vez", (nombre, contenido, patron) => {
    const c = contenido();
    usar(nombre === "no existe" ? c : escribir(c));
    expect(precioDeLista(NUEVO)).toBeUndefined();
    expect(precioDeLista(NUEVO)).toBeUndefined();
    expect(avisos).toHaveLength(1);
    expect(avisos[0]).toMatch(patron);
    expect(avisos[0]).toContain("No hand-set price is in use");
    expect(lecturaDePreciosDelUsuario()?.leido).toBe(false);
    // El catálogo no se entera.
    expect(precioDeLista("claude-opus-5-5")).toBe(CATALOGO["claude-opus-5-5"]);
  });

  it("un directorio en vez de un fichero también se dice", () => {
    const l = leerFicheroDePrecios(dir);
    expect(l.leido).toBe(false);
    expect(l.errores[0]).toBe("it is not a file");
  });

  it("una entrada rechazada se avisa y las demás se usan", () => {
    usar(escribir(fichero({ [NUEVO]: { inputPerMTok: 3, outputPerMTok: 15 }, roto: { inputPerMTok: 3000, outputPerMTok: 15 } })));
    expect(precioDeLista("roto")).toBeUndefined();
    expect(precioDeLista(NUEVO)).toBeDefined();
    expect(avisos.join("\n")).toMatch(/rejected · "roto": "inputPerMTok" is 3000: above the 40 USD/);
    expect(avisosDePreciosDelUsuario().join("\n")).toContain('rejected · "roto"');
  });

  it("se lee UNA vez por proceso: cambiar el fichero pide reiniciar", () => {
    const ruta = escribir(fichero({ [NUEVO]: { inputPerMTok: 3, outputPerMTok: 15 } }));
    usar(ruta);
    expect(precioDeLista(NUEVO)?.inputPer1k).toBe(0.003);
    writeFileSync(ruta, JSON.stringify(fichero({ [NUEVO]: { inputPerMTok: 6, outputPerMTok: 30 } })));
    expect(precioDeLista(NUEVO)?.inputPer1k).toBe(0.003);
    olvidarPreciosDelUsuario();
    expect(precioDeLista(NUEVO)?.inputPer1k).toBe(0.006);
  });

  it("un BOM al principio (ficheros guardados en Windows) no impide leerlo", () => {
    usar(escribir(`﻿${JSON.stringify(fichero({ [NUEVO]: { inputPerMTok: 3, outputPerMTok: 15 } }))}`));
    expect(precioDeLista(NUEVO)?.outputPer1k).toBe(0.015);
  });
});
