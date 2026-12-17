import { describe, expect, it } from "vitest";

import { GUIAS_DE_TERMINAL } from "./datos.generado";
import {
  HERRAMIENTAS,
  IDS_DE_TERMINAL,
  NOTA_DE_PRECIOS,
  SIN_TRAMO_LARGO,
  TOPE_DE_TEXTO,
  VERSION_DEL_PAQUETE_EN_NPM,
  llamarHerramienta,
  textoParaEmpezar,
  type ResultadoDeHerramienta,
} from "./herramientas";
import { PRECIOS_AL_DIA, filaPropia, parecidas } from "./precios";

/**
 * LAS TRES HERRAMIENTAS DEL CONECTOR PÚBLICO (fase 5A): lo que devuelven, sus
 * topes y lo que nunca sale. La equivalencia de precios con el catálogo del
 * paquete está en test/mcp-remoto-web.test.ts (necesita src/).
 */

const AHORA = Date.parse("2026-12-17T12:00:00Z");
const llamar = (nombre: string, args: Record<string, unknown> = {}, ahora = AHORA) => llamarHerramienta(nombre, args, ahora)!;
const textoDe = (r: ResultadoDeHerramienta) => r.content.map((c) => c.text).join("");
const jsonDe = (r: ResultadoDeHerramienta) => JSON.parse(textoDe(r)) as Record<string, unknown>;

describe("price_lookup", () => {
  it("un modelo con precio: USD por millón, clave, día de la consulta y versión del catálogo", () => {
    const r = llamar("price_lookup", { model: "claude-haiku-5-5" });
    expect(r.isError).toBe(false);
    const j = jsonDe(r);
    expect(j).toMatchObject({ model: "claude-haiku-5-5", lookupDay: "2026-12-17", catalogVersion: PRECIOS_AL_DIA, status: "priced", catalogKey: "claude-haiku-5-5" });
    expect(j.usdPerMillionTokens).toEqual({ input: 0.1, output: 0.5, cachedInput: 0.01 });
    // Con tramo por longitud: se dice, y con promptTokens por encima se aplica.
    expect(j.longPromptPrice).toEqual({ appliesOverPromptTokens: 100000, usdPerMillionTokens: { input: 0.5, output: 2.5, cachedInput: 0.05 } });
    const largo = jsonDe(llamar("price_lookup", { model: "claude-haiku-5-5", promptTokens: 150000 }));
    expect(largo.usdPerMillionTokens).toEqual({ input: 0.5, output: 2.5, cachedInput: 0.05 });
    // Su tramo largo está en el catálogo, y su id es la clave: ni un aviso de más.
    for (const k of ["longPromptRate", "snapshot", "rateNote"]) expect(largo, k).not.toHaveProperty(k);
  });

  it("⛔ el precio se presenta como el último publicado que guarda el catálogo, con su fecha: ni «de hoy» ni de un modelo en servicio", () => {
    const h = HERRAMIENTAS.find((x) => x.name === "price_lookup")!;
    expect(h.description).toContain("the last published list price that the UnTwice price catalog holds");
    expect(h.description).toContain("with the catalog key and the catalog date");
    expect(h.description).toContain("the catalog does not track whether the provider still serves a model");
    expect(NOTA_DE_PRECIOS).toContain("as of catalogVersion");
    expect(NOTA_DE_PRECIOS).toContain(
      "The catalog does not track whether the provider still serves a model: some entries are retired models with their last published price.",
    );
    for (const t of [h.description, NOTA_DE_PRECIOS]) expect(t).not.toMatch(/today's|current price|in force/i);
    // Modelos que su proveedor ya apagó y el catálogo conserva: con precio, y con la nota y la fecha del catálogo.
    for (const model of ["o3", "gpt-5", "gpt-4-turbo", "claude-3-opus"]) {
      expect(jsonDe(llamar("price_lookup", { model })), model).toMatchObject({ status: "priced", catalogVersion: PRECIOS_AL_DIA, note: NOTA_DE_PRECIOS });
    }
  });

  it("los ids de ejemplo de la descripción tienen precio, y son de modelos activos", () => {
    const h = HERRAMIENTAS.find((x) => x.name === "price_lookup")!;
    const ejemplos = /for example (\S+) or (\S+)\. /.exec(h.inputSchema.properties.model!.description)!.slice(1);
    // Activos en las páginas oficiales de retiradas de Anthropic y OpenAI, leídas el 2026-12-17.
    expect(ejemplos).toEqual(["claude-sonnet-5-5", "openai/gpt-6.2-sol"]);
    for (const model of ejemplos) expect(jsonDe(llamar("price_lookup", { model })).status, model).toBe("priced");
  });

  it("con prefijo de proveedor e instantánea con fecha, la misma clave, y dice que la instantánea no está comprobada", () => {
    const j = jsonDe(llamar("price_lookup", { model: "openai/gpt-5.6-sol-2026-11-01" }));
    expect(j).toMatchObject({
      status: "priced",
      catalogKey: "gpt-5.6-sol",
      lookupDay: "2026-12-17",
      snapshot: "priced as gpt-5.6-sol; the snapshot itself is not verified",
    });
    expect(jsonDe(llamar("price_lookup", { model: "claude-sonnet-4-5-20250929" })).snapshot).toBe("priced as claude-sonnet-4-5; the snapshot itself is not verified");
    // La clave, con o sin prefijo, no es una instantánea.
    for (const model of ["gpt-5.6-sol", "openai/gpt-5.6-sol"]) expect(jsonDe(llamar("price_lookup", { model })), model).not.toHaveProperty("snapshot");
  });

  it("⛔ una fecha que no existe o futura no es una instantánea: not_in_catalog, con la clave entre las parecidas", () => {
    for (const [model, clave] of [
      ["gpt-4.1-9999-99-99", "gpt-4.1"],
      ["claude-opus-5-5-00000000", "claude-opus-5-5"],
      ["gpt-4.1-2026-02-30", "gpt-4.1"],
      ["claude-opus-5-5-20261301", "claude-opus-5-5"],
      ["gpt-4o-2099-01-01", "gpt-4o"],
      ["gpt-4.1-2026-12-18", "gpt-4.1"],
    ] as const) {
      const j = jsonDe(llamar("price_lookup", { model }));
      expect(j.status, model).toBe("not_in_catalog");
      expect(j, model).not.toHaveProperty("usdPerMillionTokens");
      expect(j.similar, model).toContain(clave);
    }
    // La de hoy (UTC) y el 29 de febrero de un bisiesto sí son fechas.
    for (const model of ["gpt-4.1-2026-12-17", "gpt-4o-2024-02-29"]) expect(jsonDe(llamar("price_lookup", { model })).status, model).toBe("priced");
  });

  it("⛔ una instantánea con precio propio publicado, distinto del de su clave, no recibe el de la clave", () => {
    for (const model of ["gpt-4o-2024-05-13", "openai/gpt-4o-2024-05-13", "gpt-4o-20240513"]) {
      const j = jsonDe(llamar("price_lookup", { model }));
      expect(j, model).toMatchObject({ status: "not_in_catalog", snapshot: "published at a different price than gpt-4o; that price is not in this catalog" });
      expect(j, model).not.toHaveProperty("usdPerMillionTokens");
    }
    expect(jsonDe(llamar("price_lookup", { model: "gpt-4o-2024-08-06" }))).toMatchObject({ status: "priced", catalogKey: "gpt-4o" });
  });

  it("lo que el catálogo sabe de la tarifa: DeepSeek es la de hora punta; GLM viene de yuanes", () => {
    for (const [model, rateNote] of [
      ["deepseek-flash", "peak-hour rate; off-peak is half"],
      ["deepseek-v4-pro", "peak-hour rate; off-peak is half"],
      ["glm-5.3", "converted from CNY at 7.2 CNY/USD"],
      ["glm-5.3-flash", "converted from CNY at 7.2 CNY/USD"],
    ] as const) {
      expect(jsonDe(llamar("price_lookup", { model })), model).toMatchObject({ status: "priced", rateNote });
    }
    expect(jsonDe(llamar("price_lookup", { model: "gpt-4.1" }))).not.toHaveProperty("rateNote");
  });

  it("⛔ promptTokens en un modelo sin tramo largo en el catálogo: lo dice junto al precio", () => {
    const j = jsonDe(llamar("price_lookup", { model: "gpt-5.4", promptTokens: 500000 }));
    expect(j).toMatchObject({ promptTokens: 500000, usdPerMillionTokens: { input: 2.5, output: 15 }, longPromptRate: SIN_TRAMO_LARGO });
    expect(SIN_TRAMO_LARGO).toMatch(/^not in this catalog: /);
    expect(jsonDe(llamar("price_lookup", { model: "gpt-5.4" }))).not.toHaveProperty("longPromptRate");
  });

  it("de los precios con fecha del catálogo, el que toca el día de la consulta: gpt-5.6-sol en noviembre (promoción) y en diciembre", () => {
    const nov = jsonDe(llamar("price_lookup", { model: "gpt-5.6-sol" }, Date.parse("2026-11-15T12:00:00Z")));
    const dic = jsonDe(llamar("price_lookup", { model: "gpt-5.6-sol" }, Date.parse("2026-12-15T12:00:00Z")));
    expect(nov).toMatchObject({ lookupDay: "2026-11-15", usdPerMillionTokens: { input: 4, output: 20, cachedInput: 0.4 } });
    expect(dic).toMatchObject({ lookupDay: "2026-12-15", usdPerMillionTokens: { input: 5, output: 30, cachedInput: 0.5 } });
  });

  it("⛔ no hay precio de otro día: con `date`, un error que no da ninguna cifra", () => {
    // Antes daba por ciertos precios que el catálogo no sabe: estos tres.
    for (const [model, date] of [["claude-opus-5-5", "2015-01-01"], ["o3", "2025-05-01"], ["gpt-4.1", "2099-01-01"]]) {
      const r = llamar("price_lookup", { model, date });
      expect(r.isError, model).toBe(true);
      expect(textoDe(r), model).toBe('Unknown argument "date". Allowed: model, promptTokens.');
    }
    const h = HERRAMIENTAS.find((x) => x.name === "price_lookup")!;
    expect(Object.keys(h.inputSchema.properties)).toEqual(["model", "promptTokens"]);
  });

  it("⛔ un alias (-preview, -latest, -exp) no hereda el precio de su pariente: not_in_catalog, con el pariente entre los parecidos", () => {
    for (const [id, pariente] of [
      ["gemini-2.5-flash-preview-05-20", "gemini-2.5-flash"],
      ["google/gemini-2.5-flash-preview", "gemini-2.5-flash"],
      ["gpt-5-preview", "gpt-5"],
      ["gpt-5-chat-latest", "gpt-5"],
      ["claude-sonnet-5-5-latest", "claude-sonnet-5-5"],
      ["gemini-2.5-pro-exp-03-25", "gemini-2.5-pro"],
    ] as const) {
      const j = jsonDe(llamar("price_lookup", { model: id }));
      expect(j.status, id).toBe("not_in_catalog");
      expect(j.usdPerMillionTokens, id).toBeUndefined();
      expect(j.similar, id).toContain(pariente);
    }
    // Una clave del catálogo que YA lleva -preview en el nombre sí tiene su precio.
    expect(jsonDe(llamar("price_lookup", { model: "gemini-3-flash-preview" }))).toMatchObject({ status: "priced", catalogKey: "gemini-3-flash-preview" });
  });

  it("una clave retirada: no_price_today, desde cuándo, y retired", () => {
    const j = jsonDe(llamar("price_lookup", { model: "gemini-3.5-flash" }));
    expect(j).toMatchObject({ status: "no_price_today", catalogKey: "gemini-3.5-flash", since: "2026-10-08", retired: true });
    expect(j.usdPerMillionTokens).toBeUndefined();
  });

  it("un modelo que no está: not_in_catalog con parecidos; un id vetado tampoco hereda", () => {
    const j = jsonDe(llamar("price_lookup", { model: "claude-sonnet-9-9" }));
    expect(j.status).toBe("not_in_catalog");
    expect((j.similar as string[]).length).toBeGreaterThan(0);
    expect((j.similar as string[]).length).toBeLessThanOrEqual(10);
    expect((j.similar as string[]).every((k) => k.startsWith("claude-"))).toBe(true);
    expect(jsonDe(llamar("price_lookup", { model: "gpt-5.5-pro" })).status).toBe("not_in_catalog");
    expect(jsonDe(llamar("price_lookup", { model: "gpt-4o-mini:free" })).status).toBe("not_in_catalog");
    // Los parecidos son claves con precio (o retiradas): nunca una vetada, que no lo tiene.
    expect(parecidas("gpt-5.5-pro-max")).not.toContain("gpt-5.5-pro");
    expect(parecidas("gpt-5.5-pro-max")).toContain("gpt-5.5");
  });

  it("⛔ nombres de Object.prototype no encuentran nada", () => {
    for (const m of ["constructor", "__proto__", "toString", "hasOwnProperty", "x/constructor"]) {
      expect(filaPropia(m, "2026-12-17"), m).toBeUndefined();
      expect(jsonDe(llamar("price_lookup", { model: m })).status, m).toBe("not_in_catalog");
    }
    expect(parecidas("zz")).toEqual([]);
  });

  it("⛔ argumentos fuera del esquema: isError con el motivo, sin lanzar", () => {
    const casos: Record<string, unknown>[] = [
      {},
      { model: "" },
      { model: "x".repeat(201) },
      { model: 42 },
      { model: "gpt-4.1", date: "2026-12-17" },
      { model: "gpt-4.1", promptTokens: -1 },
      { model: "gpt-4.1", promptTokens: 1.5 },
      { model: "gpt-4.1", promptTokens: 10_000_001 },
      { model: "gpt-4.1", otra: true },
      { model: "gpt\u0000-4.1" },
      { model: "   " },
    ];
    for (const args of casos) {
      const r = llamar("price_lookup", args);
      expect(r.isError, JSON.stringify(args)).toBe(true);
      expect(textoDe(r).length, JSON.stringify(args)).toBeLessThan(300);
    }
  });
});

describe("terminal_guide", () => {
  it("hay una guía por fichero de docs/terminales (sin el README), y cada id está en el enum del esquema", () => {
    expect(IDS_DE_TERMINAL).toEqual(Object.keys(GUIAS_DE_TERMINAL));
    expect(IDS_DE_TERMINAL).toEqual(expect.arrayContaining(["claude-code", "codex", "cursor", "copilot", "gemini", "not-supported"]));
    const esquema = HERRAMIENTAS.find((h) => h.name === "terminal_guide")!.inputSchema.properties.terminal;
    expect(esquema).toMatchObject({ type: "string", enum: IDS_DE_TERMINAL });
  });

  it("devuelve el Markdown con su origen en GitHub; ninguna pasa del tope", () => {
    for (const id of IDS_DE_TERMINAL) {
      const r = llamar("terminal_guide", { terminal: id });
      expect(r.isError, id).toBe(false);
      const t = textoDe(r);
      expect(t.length, id).toBeLessThanOrEqual(TOPE_DE_TEXTO);
      expect(t, id).toContain("https://github.com/BiVelio/bivelio-savings-layer/blob/main/docs/terminales/");
      expect(t, id).toContain(GUIAS_DE_TERMINAL[id]);
    }
  });

  it("⛔ ningún enlace relativo a otra guía (no llevaría a ninguna parte fuera del repositorio)", () => {
    for (const [id, md] of Object.entries(GUIAS_DE_TERMINAL)) {
      expect(md.match(/\]\((?!https?:|#|mailto:)[^)]*\.md/g) ?? [], id).toEqual([]);
    }
  });

  it("⛔ un terminal que no existe: isError", () => {
    expect(llamar("terminal_guide", { terminal: "vim" }).isError).toBe(true);
    expect(llamar("terminal_guide", {}).isError).toBe(true);
  });
});

describe("get_started", () => {
  it("todos los comandos fijan la versión publicada; ninguno usa @latest", () => {
    const t = textoDe(llamar("get_started"));
    expect(t).toBe(textoParaEmpezar());
    const versiones = [...t.matchAll(/@bivelio\/savings-layer@([\w.-]*\w)/g)].map((m) => m[1]);
    expect(versiones.length).toBeGreaterThanOrEqual(5);
    expect(new Set(versiones)).toEqual(new Set([VERSION_DEL_PAQUETE_EN_NPM]));
    // «never @latest» sí sale, como regla; lo que no sale es un comando con @latest.
    expect(t).not.toMatch(/savings-layer@latest/);
    expect(t.length).toBeLessThanOrEqual(TOPE_DE_TEXTO);
  });

  it("mira la clave solo por existencia, y dice que no ejecuta ni lee nada", () => {
    const t = textoParaEmpezar("9.8.7");
    expect(t).toContain('[ -n "${BIVELIO_SERVICE_KEY:-}" ] && echo set || echo unset');
    expect(t).toContain("it runs nothing and reads nothing from the user's machine");
    expect(t).toContain("@bivelio/savings-layer@9.8.7 doctor");
  });

  it("dice qué palanca viene encendida, cómo apagarla y de qué depende el arranque con clave", () => {
    const t = textoParaEmpezar();
    expect(t).toContain("One lever is on by default, cache TTL tuning.");
    expect(t).toContain("With BVSALA_GATEWAY_OBSERVE_ONLY=1 no lever is applied and every request is forwarded byte for byte.");
    expect(t).toContain("With BIVELIO_SERVICE_KEY set, the gateway needs savings.bivelio.com to start");
  });

  it("⛔ no acepta argumentos", () => {
    expect(llamar("get_started", { agent: "claude" }).isError).toBe(true);
  });
});

describe("lo que nunca sale de ninguna herramienta", () => {
  it("⛔ ni claves, ni rutas de una máquina, ni nada que dependa de quién pregunta", () => {
    const salidas = [
      textoDe(llamar("get_started")),
      ...IDS_DE_TERMINAL.map((id) => textoDe(llamar("terminal_guide", { terminal: id }))),
      textoDe(llamar("price_lookup", { model: "gpt-4.1" })),
    ];
    for (const s of salidas) {
      expect(s).not.toMatch(/bvk_[A-Za-z0-9]{8,}|sk-[A-Za-z0-9]{16,}|sk-ant-|BEGIN [A-Z ]*PRIVATE KEY/);
      expect(s).not.toMatch(/\/Users\/[a-z]|\/home\/[a-z]+\//);
    }
  });

  it("cada descripción dice cuándo usar la herramienta (lista previa del directorio de Claude)", () => {
    for (const h of HERRAMIENTAS) expect(h.description, h.name).toMatch(/ Use it when the user asks [^.]+\. /);
  });

  it("las descripciones no piden llamar a otras herramientas ni promocionan nada", () => {
    for (const h of HERRAMIENTAS) {
      expect(h.description, h.name).not.toMatch(/\b(call|use|invoke) (the )?(other|another|next) tool|always|must call|best|leading|#1/i);
      expect(h.description.length, h.name).toBeLessThan(600);
    }
  });
});
