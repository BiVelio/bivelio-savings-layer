import { readFileSync } from "node:fs";

import { describe, it, expect } from "vitest";

import { CATALOGO, PRECIOS_AL_DIA, precioDeLista, precioDeListaPropio } from "../src/pricing/catalogo.js";
import {
  TARIFAS_DE_TIER,
  TARIFAS_DE_TIER_AL_DIA,
  TARIFAS_DE_TIER_ANTERIORES,
  filaDeTierDelDia,
  tarifaDeTier,
  vigenciasDeTierIncoherentes,
  type OrigenDeTarifa,
  type TablasDeTier,
  type TarifaDeTier,
} from "../src/pricing/tarifas-de-tier.js";

/**
 * LA TABLA DE TARIFAS POR TIER: QUE NINGUNA FILA PUEDA ESTAR SIN FUENTE, SIN
 * FECHA O SIN CONTRA QUÉ RESTAR.
 *
 * El ahorro de un tier es una resta entre la fila estándar (CATALOGO) y la del
 * tier servido. Una fila de tier sin fila estándar propia no tiene contra qué
 * restar, y una sin página oficial o sin fecha es una cifra sin fuente: las dos
 * cosas que este producto no publica.
 */

const FUENTES: Record<OrigenDeTarifa, string> = {
  openai: "https://developers.openai.com/api/docs/pricing",
  google: "https://ai.google.dev/gemini-api/docs/pricing",
  anthropic: "https://platform.claude.com/docs/en/about-claude/pricing",
  // Los proveedores chinos no tienen tabla de tiers (TARIFAS_DE_TIER vacía):
  // la fuente no se usa, pero el Record tiene que cerrar.
  deepseek: "https://api-docs.deepseek.com/quick_start/pricing",
  qwen: "https://www.alibabacloud.com/help/en/model-studio/model-pricing",
  glm: "https://docs.bigmodel.cn/cn/guide/start/pricing",
};

// El día del catálogo, no el de hoy: las filas de CATALOGO son las que rigen ese
// día, y con el reloj real esta verja se ponía roja SOLA el día en que una fila
// cambiaba de tramo o caducaba (A2-22).
const AL_DIA = Date.parse(`${PRECIOS_AL_DIA}T12:00:00Z`);

const filas = Object.entries(TARIFAS_DE_TIER).flatMap(([origen, porTier]) =>
  Object.entries(porTier).flatMap(([tier, porModelo]) =>
    Object.entries(porModelo).map(([modelo, fila]) => ({
      origen: origen as OrigenDeTarifa,
      tier,
      modelo,
      fila,
    })),
  ),
);

/** Las filas que una nueva relevó (TARIFAS_DE_TIER_ANTERIORES), una por línea. */
const anteriores = Object.entries(TARIFAS_DE_TIER_ANTERIORES).flatMap(([origen, porTier]) =>
  Object.entries(porTier ?? {}).flatMap(([tier, porModelo]) =>
    Object.entries(porModelo).flatMap(([modelo, lista]) =>
      lista.map((fila: TarifaDeTier) => ({ origen: origen as OrigenDeTarifa, tier, modelo, fila })),
    ),
  ),
);

describe("la tabla de tarifas por tier", () => {
  it("no está vacía (si lo estuviera, este test no protegería nada)", () => {
    expect(filas.length).toBeGreaterThan(10);
  });

  it.each(filas.map((f) => [`${f.origen}/${f.tier}/${f.modelo}`, f] as const))(
    "%s tiene fila estándar PROPIA en CATALOGO",
    (_n, f) => {
      expect(CATALOGO[f.modelo], `${f.modelo} no está en CATALOGO`).toBeDefined();
      expect(precioDeListaPropio(f.modelo, AL_DIA)).toBe(CATALOGO[f.modelo]);
    },
  );

  it.each(filas.map((f) => [`${f.origen}/${f.tier}/${f.modelo}`, f] as const))(
    "%s cita la página oficial de su proveedor y una fecha válida",
    (_n, f) => {
      expect(f.fila.fuente).toBe(FUENTES[f.origen]);
      expect(f.fila.consultado).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(Number.isNaN(Date.parse(f.fila.consultado))).toBe(false);
      expect(f.fila.consultado <= TARIFAS_DE_TIER_AL_DIA).toBe(true);
      if (f.fila.vigenteHasta) {
        expect(f.fila.vigenteHasta).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(f.fila.vigenteHasta >= f.fila.consultado).toBe(true);
      }
      if (f.fila.vigenteDesde) expect(f.fila.vigenteDesde).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    },
  );

  it.each(anteriores.map((f) => [`${f.origen}/${f.tier}/${f.modelo} (hasta ${f.fila.vigenteHasta})`, f] as const))(
    "la fila anterior %s también cita su página oficial y la fecha en que se leyó",
    (_n, f) => {
      expect(f.fila.fuente).toBe(FUENTES[f.origen]);
      expect(f.fila.consultado).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(f.fila.vigenteHasta! >= f.fila.consultado).toBe(true);
    },
  );

  it("⛔ las vigencias encajan: cada anterior acaba el día antes de la que la releva, sin hueco ni solape", () => {
    expect(anteriores.length).toBeGreaterThan(0);
    expect(vigenciasDeTierIncoherentes()).toEqual([]);
  });

  it("⛔ también ENTRE anteriores (versión 2026-12-15: gemini-2.5-pro tiene dos): un hueco o un solape entre ellas es rojo", () => {
    const f = (x: Partial<TarifaDeTier>): TarifaDeTier => ({
      inputPer1k: 0.001,
      outputPer1k: 0.002,
      fuente: FUENTES.google,
      consultado: "2026-09-27",
      ...x,
    });
    const con = (lista: TarifaDeTier[]): TablasDeTier => ({
      actuales: { google: { flex: { "modelo-x": f({ vigenteDesde: "2027-01-01" }) } } },
      anteriores: { google: { flex: { "modelo-x": lista } } } as TablasDeTier["anteriores"],
    });
    // Las de verdad: la suya hasta el 30-nov y la de diciembre, contiguas.
    expect(TARIFAS_DE_TIER_ANTERIORES.google?.flex?.["gemini-2.5-pro"]?.map((x) => [x.vigenteDesde ?? null, x.vigenteHasta])).toEqual([
      [null, "2026-11-30"],
      ["2026-12-01", "2026-12-31"],
    ]);
    expect(vigenciasDeTierIncoherentes(con([f({ vigenteHasta: "2026-11-30" }), f({ vigenteDesde: "2026-12-01", vigenteHasta: "2026-12-31" })]))).toEqual([]);
    // Un hueco (la de diciembre empieza el 2): rojo.
    const hueco = vigenciasDeTierIncoherentes(con([f({ vigenteHasta: "2026-11-30" }), f({ vigenteDesde: "2026-12-02", vigenteHasta: "2026-12-31" })]));
    expect(hueco.join("\n")).toMatch(/modelo-x: una fila anterior rige desde 2026-12-02 y ninguna otra anterior acaba el día antes/);
    // Un solape (la de antes acaba el 5-dic): rojo.
    const solape = vigenciasDeTierIncoherentes(con([f({ vigenteHasta: "2026-12-05" }), f({ vigenteDesde: "2026-12-01", vigenteHasta: "2026-12-31" })]));
    expect(solape.join("\n")).toMatch(/modelo-x: dos filas anteriores se solapan/);
  });

  it("cada fila se busca con la MISMA regla que la referencia: un pariente no hereda", () => {
    // Sufijo de letra, versión menor y vendor: solo la fila propia o su
    // instantánea con fecha.
    expect(tarifaDeTier("openai", "flex", "gpt-5-mini")).toBeDefined();
    expect(tarifaDeTier("openai", "flex", "openai/gpt-5-mini")).toBeDefined();
    expect(tarifaDeTier("openai", "flex", "gpt-5-mini-2025-08-07")).toBeDefined();
    expect(tarifaDeTier("openai", "flex", "gpt-5-mini-latest")).toBeUndefined();
    // gpt-5.3 no tiene fila propia (sí gpt-5.3-codex): la versión menor no
    // hereda la de gpt-5. (Aquí estaba gpt-5.1, que desde el 2026-11-19 tiene
    // fila propia en CATALOGO y por eso también en Flex y Batch, A2-5.)
    expect(tarifaDeTier("openai", "flex", "gpt-5.3")).toBeUndefined();
    expect(tarifaDeTier("openai", "flex", "gpt-5.1")).toBe(TARIFAS_DE_TIER.openai.flex!["gpt-5.1"]);
    // gpt-6.2 no tiene fila Flex publicada: solo de lote.
    expect(tarifaDeTier("openai", "flex", "gpt-6.2-sol")).toBeUndefined();
    expect(tarifaDeTier("openai", "batch", "gpt-6.2-sol")).toBe(TARIFAS_DE_TIER.openai.batch!["gpt-6.2-sol"]);
    expect(tarifaDeTier("google", "flex", "gemini-3.8-flash-lite")).toBeUndefined();
    expect(tarifaDeTier("google", "flex", "gemini-2.5-flash-image")).toBeUndefined();
    // gemini-2.5-flash-lite entró con fila propia (N5, 2026-11-19): la suya, no
    // la de gemini-2.5-flash.
    expect(tarifaDeTier("google", "flex", "gemini-2.5-flash-lite")).toBe(TARIFAS_DE_TIER.google.flex!["gemini-2.5-flash-lite"]);
    expect(tarifaDeTier("google", "flex", "gemini-2.5-flash-lite")).not.toBe(TARIFAS_DE_TIER.google.flex!["gemini-2.5-flash"]);
    // El origen es parte de la clave: un modelo de Google no tiene fila en OpenAI.
    expect(tarifaDeTier("openai", "flex", "gemini-2.5-pro")).toBeUndefined();
  });

  it("Anthropic: toda fila de lote es EXACTAMENTE la mitad de la estándar, en los cuatro componentes", () => {
    // «All usage is charged at 50% of the standard API prices» (guía de batch
    // processing) y «These multipliers stack with … the Batch API discount»
    // (página de precios): la lectura y la escritura de caché en lote no tienen
    // columna propia y salen de esas dos frases. Si alguien teclea una fila que
    // no es la mitad, esto lo caza.
    const filasDeLote = Object.entries(TARIFAS_DE_TIER.anthropic.batch!);
    expect(filasDeLote.length).toBeGreaterThan(10);
    for (const [modelo, f] of filasDeLote) {
      const s = CATALOGO[modelo]!;
      const mitad = (x: number) => x / 2;
      expect(f.inputPer1k, modelo).toBeCloseTo(mitad(s.inputPer1k), 12);
      expect(f.outputPer1k, modelo).toBeCloseTo(mitad(s.outputPer1k), 12);
      expect(f.cachedInputPer1k, modelo).toBeCloseTo(mitad(s.cachedInputPer1k!), 12);
      expect(f.cacheWritePer1k, modelo).toBeCloseTo(mitad(s.inputPer1k * 1.25), 12);
    }
  });

  it("las filas de A2-5 (2026-11-19): Flex y Batch a la mitad exacta de la estándar en cada componente, como dicen las tablas oficiales", () => {
    // OpenAI: «Flex pricing data» y «Batch pricing data»; gpt-6.2 solo en Batch.
    // Google: pestaña «Flex» de cada Gemini 4, caché incluida.
    const casos: [OrigenDeTarifa, "flex" | "batch", string][] = [
      ["openai", "flex", "gpt-5.1"],
      ["openai", "batch", "gpt-5.1"],
      ["openai", "flex", "gpt-6.1-sol"],
      ["openai", "batch", "gpt-6.1-sol"],
      ["openai", "flex", "gpt-6.1-terra"],
      ["openai", "batch", "gpt-6.1-terra"],
      ["openai", "batch", "gpt-6.2-sol"],
      ["openai", "batch", "gpt-6.2-astra"],
      ["google", "flex", "gemini-4-carbon"],
      ["google", "flex", "gemini-4-argon"],
      ["google", "flex", "gemini-4-neon"],
      ["google", "flex", "gemini-4-hydrogen"],
    ];
    for (const [origen, tier, m] of casos) {
      // La fila y la estándar del día en que se leyeron: la Flex de noviembre de
      // Carbon y Argon vive desde el 2026-12-15 en TARIFAS_DE_TIER_ANTERIORES, y
      // desde la versión 2026-12-14 su fila de CATALOGO es ya la de diciembre.
      const f = filaDeTierDelDia(origen, tier, m, "2026-11-19")!;
      const s = precioDeListaPropio(m, Date.parse("2026-11-19T12:00:00Z"))!;
      const ctx = `${origen}/${tier}/${m}`;
      expect(f.consultado, ctx).toBe("2026-11-19");
      expect(f.inputPer1k, ctx).toBeCloseTo(s.inputPer1k / 2, 12);
      expect(f.outputPer1k, ctx).toBeCloseTo(s.outputPer1k / 2, 12);
      expect(f.cachedInputPer1k, ctx).toBeCloseTo(s.cachedInputPer1k! / 2, 12);
      // Escritura: 1,25× la entrada del tier en gpt-6.x; gpt-5.1 y Gemini no la publican.
      if (m.startsWith("gpt-6")) expect(f.cacheWritePer1k, ctx).toBeCloseTo(f.inputPer1k * 1.25, 12);
      else expect(f.cacheWritePer1k, ctx).toBeUndefined();
    }
    // Carbon y Argon doblan el 1-dic: la Flex de noviembre rige hasta el 30-nov
    // incluido y desde el 1-dic la de diciembre, la mitad exacta de su estándar
    // de diciembre. Hasta la versión 2026-12-14 no había fila de diciembre: el
    // 1-dic la Flex dejaba de acreditar sin decir nada (V1/V2, 15-12-2026).
    for (const m of ["gemini-4-carbon", "gemini-4-argon"]) {
      const noviembre = tarifaDeTier("google", "flex", m, Date.parse("2026-11-30T23:00:00Z"))!;
      expect(noviembre.vigenteHasta, m).toBe("2026-11-30");
      expect(noviembre.inputPer1k, m).toBeCloseTo(0.001, 12);
      const diciembre = tarifaDeTier("google", "flex", m, Date.parse("2026-12-01T00:00:01Z"))!;
      // Desde la revisión del 15-12, la de diciembre rige hasta el 2027-01-11:
      // el 12-ene la releva la misma con escritura de caché (test aparte).
      expect(diciembre, m).toBe(TARIFAS_DE_TIER_ANTERIORES.google!.flex![m]![1]);
      expect(diciembre.vigenteDesde, m).toBe("2026-12-01");
      expect(diciembre.vigenteHasta, m).toBe("2027-01-11");
      expect(diciembre.cacheWritePer1k, m).toBeUndefined();
      expect(diciembre.consultado, m).toBe("2026-12-15");
      const s = precioDeListaPropio(m, Date.parse("2026-12-15T12:00:00Z"))!;
      expect(diciembre.inputPer1k, m).toBeCloseTo(s.inputPer1k / 2, 12);
      expect(diciembre.outputPer1k, m).toBeCloseTo(s.outputPer1k / 2, 12);
      expect(diciembre.cachedInputPer1k, m).toBeCloseTo(s.cachedInputPer1k! / 2, 12);
      expect([diciembre.inputPer1k, diciembre.outputPer1k, diciembre.cachedInputPer1k]).toEqual([0.002, 0.01, 0.0001]);
    }
  });

  it("gpt-5.6-sol: el precio promocional de Flex y Batch rige hasta el 30-11-2026 incluido (A2-22)", () => {
    // https://developers.openai.com/api/docs/pricing, releída el 2026-11-19:
    // «GPT-5.6 Sol's promotional pricing is available until November 30, 2026».
    // Antes caducaba el 2026-11-21 y el 22 (el día del lanzamiento) la propiedad
    // de lotes se ponía roja sola.
    const ultimo = Date.parse("2026-11-30T23:00:00Z");
    const siguiente = Date.parse("2026-12-01T00:00:01Z");
    for (const tier of ["flex", "batch"] as const) {
      const promo = TARIFAS_DE_TIER_ANTERIORES.openai![tier]!["gpt-5.6-sol"]![0]!;
      expect(promo.vigenteHasta, tier).toBe("2026-11-30");
      expect(promo.inputPer1k, tier).toBeCloseTo(0.002, 12);
      expect(tarifaDeTier("openai", tier, "gpt-5.6-sol", Date.parse("2026-11-22T12:00:00Z")), tier).toBe(promo);
      expect(tarifaDeTier("openai", tier, "gpt-5.6-sol", ultimo), tier).toBe(promo);
      // V1 (15-12-2026) · desde el 1-dic, la de lista de la página leída ese día.
      // Hasta la versión 2026-12-14 esto era `undefined`: Flex y Batch dejaban
      // de acreditar el 1-dic sin una palabra.
      const nueva = tarifaDeTier("openai", tier, "gpt-5.6-sol", siguiente)!;
      expect(nueva, tier).toBe(TARIFAS_DE_TIER.openai[tier]!["gpt-5.6-sol"]);
      expect(nueva.vigenteDesde, tier).toBe("2026-12-01");
      expect(nueva.consultado, tier).toBe("2026-12-15");
      expect([nueva.inputPer1k, nueva.cachedInputPer1k, nueva.cacheWritePer1k, nueva.outputPer1k], tier).toEqual([
        0.0025, 0.00025, 0.003125, 0.015,
      ]);
      expect(nueva.largo!.estandar, tier).toEqual({ inputPer1k: 0.01, cachedInputPer1k: 0.001, cacheWritePer1k: 0.0125, outputPer1k: 0.045 });
      expect(nueva.largo!.tier, tier).toEqual({ inputPer1k: 0.005, cachedInputPer1k: 0.0005, cacheWritePer1k: 0.00625, outputPer1k: 0.0225 });
    }
    // La fila estándar sigue el mismo corte: el 30-11, la promocional (tramo
    // anterior); el 1-dic, la de CATALOGO. Cada tier se resta contra la de su día.
    expect(precioDeLista("gpt-5.6-sol", ultimo)).toEqual({ inputPer1k: 0.004, outputPer1k: 0.02, cachedInputPer1k: 0.0004 });
    expect(precioDeLista("gpt-5.6-sol", siguiente)).toBe(CATALOGO["gpt-5.6-sol"]);
    expect(CATALOGO["gpt-5.6-sol"]).toEqual({ inputPer1k: 0.005, outputPer1k: 0.03, cachedInputPer1k: 0.0005 });
  });

  it("una fila con `vigenteHasta` deja de existir al día siguiente; con relevo, rige la nueva (filas SINTÉTICAS)", () => {
    // La regla, con filas inventadas: un hueco de verdad del catálogo no puede
    // ser la fixture (hasta la revisión del 15-12-2026 lo era gemini-3.7-flash,
    // y quien le pusiera relevo tenía que reescribir este test).
    const base = { inputPer1k: 0.001, outputPer1k: 0.004, fuente: "https://ai.google.dev/gemini-api/docs/pricing", consultado: "2026-12-15" };
    const sinRelevo: TarifaDeTier = { ...base, vigenteHasta: "2027-03-31" };
    const anterior: TarifaDeTier = { ...base, vigenteHasta: "2027-03-31" };
    const nueva: TarifaDeTier = { ...base, inputPer1k: 0.002, vigenteDesde: "2027-04-01" };
    const tablas: TablasDeTier = {
      actuales: { google: { flex: { a: sinRelevo, b: nueva } } },
      anteriores: { google: { flex: { b: [anterior] } } },
    };
    expect(filaDeTierDelDia("google", "flex", "a", "2027-03-31", tablas)).toBe(sinRelevo);
    expect(filaDeTierDelDia("google", "flex", "a", "2027-04-01", tablas)).toBeUndefined();
    expect(filaDeTierDelDia("google", "flex", "b", "2027-03-31", tablas)).toBe(anterior);
    expect(filaDeTierDelDia("google", "flex", "b", "2027-04-01", tablas)).toBe(nueva);
    // Sin tablas, las de verdad: ninguna de estas claves existe ahí.
    expect(filaDeTierDelDia("google", "flex", "a", "2027-03-31")).toBeUndefined();
  });

  it("⛔ gemini-3.8-flash y gemini-3.6-flash Flex: $0.375 / $1.875 / $0.0375 hasta el 31-12-2026 incluido, $0.75 / $3.75 / $0.075 desde el 1-ene-2027", () => {
    // Página oficial releída el 2026-12-15, pestaña «Flex»: «$0.375 through
    // December 31, 2026. $0.75 starting January 1, 2027.» (y $1.875 → $3.75,
    // $0.0375 → $0.075). Hasta esa revisión la fila caducaba el 31-12 sin
    // relevo y, desde el 1-ene, el Flex de los dos dejaba de acreditar.
    for (const m of ["gemini-3.8-flash", "gemini-3.6-flash"]) {
      const ultimo = tarifaDeTier("google", "flex", m, Date.parse("2026-12-31T23:00:00Z"))!;
      expect(ultimo.vigenteHasta, m).toBe("2026-12-31");
      expect([ultimo.inputPer1k, ultimo.outputPer1k, ultimo.cachedInputPer1k], m).toEqual([0.000375, 0.001875, 0.0000375]);
      expect(ultimo, m).toBe(TARIFAS_DE_TIER_ANTERIORES.google!.flex![m]![0]);
      const enero = tarifaDeTier("google", "flex", m, Date.parse("2027-01-01T00:00:01Z"))!;
      expect(enero, m).toBe(TARIFAS_DE_TIER.google.flex![m]);
      expect(enero.vigenteDesde, m).toBe("2027-01-01");
      expect(enero.consultado, m).toBe("2026-12-15");
      expect([enero.inputPer1k, enero.outputPer1k, enero.cachedInputPer1k], m).toEqual([0.00075, 0.00375, 0.000075]);
      // La mitad exacta de su estándar de ESE día (el tramo de 2027, $1.50 / $7.50 / $0.15).
      const s = precioDeListaPropio(m, Date.parse("2027-01-01T12:00:00Z"))!;
      expect(enero.inputPer1k, m).toBeCloseTo(s.inputPer1k / 2, 12);
      expect(enero.outputPer1k, m).toBeCloseTo(s.outputPer1k / 2, 12);
      expect(enero.cachedInputPer1k, m).toBeCloseTo(s.cachedInputPer1k! / 2, 12);
    }
  });
});

describe("⛔ los comentarios que dicen cuánto cuesta la caché Flex dicen lo de su día (revisión del 15-12-2026)", () => {
  // Desde el 2026-12-01 Google factura gemini-2.5-pro y gemini-2.5-flash a las
  // tarifas de 3.8 Flash y 3.5 Flash-Lite: su caché Flex dejó de costar lo
  // mismo que la estándar. El test se actualizó; dos comentarios, no.
  const leer = (ruta: string): string => readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");
  // Un bloque de líneas `//`, sin las barras, en una sola línea.
  const plano = (lineas: readonly string[]): string =>
    lineas.map((l) => l.replace(/^\s*\/\/\s?/, "")).join(" ").replace(/\s+/g, " ");
  const escapar = (id: string): string => id.replace(/[.]/g, "\\.");
  // `gemini-2.5-flash` no es `gemini-2.5-flash-lite`, ni `gpt-5.4` es `gpt-5.4-mini`.
  const menciona = (texto: string, id: string): boolean => new RegExp(`(?<![\\w.-])${escapar(id)}(?![\\w-]|\\.\\d)`).test(texto);
  const frasesCon = (texto: string, id: string): string[] => texto.split(/(?<=[.;])\s+/).filter((f) => menciona(f, id));
  const FECHA = /\d{4}-\d{2}-\d{2}/;
  const FLEX = (["google", "openai"] as const).flatMap((origen) => Object.keys(TARIFAS_DE_TIER[origen].flex ?? {}).map((clave) => ({ origen, clave })));

  // Las filas Flex cuya lectura de caché cuesta, el día `dia`, lo mismo que la
  // estándar (`igual`) o más de la mitad sin llegar a ella (`encima`).
  function conjuntos(dia: string): { igual: string[]; encima: string[] } {
    const t = Date.parse(`${dia}T12:00:00Z`);
    const igual: string[] = [];
    const encima: string[] = [];
    for (const { origen, clave } of FLEX) {
      const f = tarifaDeTier(origen, "flex", clave, t);
      const e = precioDeLista(clave, t);
      if (f?.cachedInputPer1k === undefined || e?.cachedInputPer1k === undefined) continue;
      const r = f.cachedInputPer1k / e.cachedInputPer1k;
      if (Math.abs(r - 1) < 1e-9) igual.push(clave);
      else if (r > 0.5 + 1e-9) encima.push(clave);
    }
    return { igual, encima };
  }

  // Los dos primeros puntos de «POR QUÉ UNA TABLA Y NO UN FACTOR».
  function puntos(): [string, string] {
    const lineas = leer("src/pricing/tarifas-de-tier.ts").split("\n");
    const i = lineas.findIndex((l) => l.includes("── POR QUÉ UNA TABLA Y NO UN FACTOR"));
    const j = lineas.findIndex((l, k) => k > i && l.includes("Las dos cosas sobre-acreditaban"));
    const bloque = lineas.slice(i + 1, j);
    const inicios = bloque.flatMap((l, k) => (/^\/\/\s+·/.test(l.trimStart()) ? [k] : []));
    expect(inicios).toHaveLength(2);
    return [plano(bloque.slice(inicios[0], inicios[1])), plano(bloque.slice(inicios[1]))];
  }

  it("tarifas-de-tier.ts nombra cada modelo que cobra la caché Flex igual que la estándar o por encima de la mitad, y fecha lo que cambió el 1-dic", () => {
    const [igual, encima] = puntos();
    const nov = conjuntos("2026-11-30");
    const hoy = conjuntos(TARIFAS_DE_TIER_AL_DIA);
    // Lo que se está fijando: el 1-dic, gemini-2.5-pro y gemini-2.5-flash dejan
    // de cobrarla igual, y gemini-2.5-flash pasa a cobrarla por encima de la mitad.
    expect(nov.igual).toEqual(expect.arrayContaining(["gemini-2.5-pro", "gemini-2.5-flash"]));
    expect(hoy.igual).not.toContain("gemini-2.5-pro");
    expect(hoy.igual).not.toContain("gemini-2.5-flash");
    expect(hoy.encima).toContain("gemini-2.5-flash");
    for (const [texto, antes, ahora] of [
      [igual, nov.igual, hoy.igual],
      [encima, nov.encima, hoy.encima],
    ] as const) {
      for (const id of new Set([...antes, ...ahora])) {
        expect(menciona(texto, id), `${id} no sale en «${texto.slice(0, 70)}…»`).toBe(true);
        if (antes.includes(id) !== ahora.includes(id)) {
          expect(frasesCon(texto, id).some((f) => FECHA.test(f)), `${id} cambió el 1-dic y ninguna frase que lo nombra lleva fecha`).toBe(true);
        }
      }
      // Un modelo de la tabla que se nombra y HOY no es del conjunto solo puede ir en una frase con fecha.
      for (const { clave } of FLEX) {
        if (menciona(texto, clave) && !ahora.includes(clave)) {
          expect(frasesCon(texto, clave).every((f) => FECHA.test(f)), `${clave} se nombra sin fecha y hoy no lo es`).toBe(true);
        }
      }
    }
  });

  it("tier-diferido.ts fecha lo que dice de la caché Flex de gemini-2.5-flash, y sus cifras salen de las tablas de cada día", () => {
    const texto = plano(leer("src/economics/tier-diferido.ts").split("\n").filter((l) => l.trimStart().startsWith("//")));
    const frases = frasesCon(texto, "gemini-2.5-flash");
    expect(frases.length).toBeGreaterThan(0);
    for (const f of frases) expect(f, "una frase sobre gemini-2.5-flash sin fecha").toMatch(FECHA);
    expect(texto).toContain("hasta el 2026-11-30, la lectura cacheada costaba lo mismo en Flex que en estándar (diferencia 0)");
    // Por 1M: la entrada se acredita entera a la diferencia de entrada; la
    // factura, el 10 % a esa diferencia y el 90 % a la de la caché.
    const veces = (dia: string): number => {
      const t = Date.parse(`${dia}T12:00:00Z`);
      const e = precioDeLista("gemini-2.5-flash", t)!;
      const f = tarifaDeTier("google", "flex", "gemini-2.5-flash", t)!;
      const dEntrada = e.inputPer1k - f.inputPer1k;
      const dCache = e.cachedInputPer1k! - f.cachedInputPer1k!;
      return dEntrada / (0.1 * dEntrada + 0.9 * dCache);
    };
    expect(veces("2026-11-30")).toBeCloseTo(10, 9);
    expect(texto).toContain("se acreditaba diez veces lo que trae la factura");
    expect(veces(TARIFAS_DE_TIER_AL_DIA)).toBeCloseTo(6.25, 9);
    expect(texto).toContain("se acreditaría 6,25 veces lo que trae la factura");
    const m = /la lectura cuesta (\d+,\d+) en estándar frente a (\d+,\d+) en Flex/.exec(texto);
    expect(m).not.toBeNull();
    const hoy = Date.parse(`${TARIFAS_DE_TIER_AL_DIA}T12:00:00Z`);
    expect(Number(m![1]!.replace(",", ".")) / 1000).toBeCloseTo(precioDeLista("gemini-2.5-flash", hoy)!.cachedInputPer1k!, 12);
    expect(Number(m![2]!.replace(",", ".")) / 1000).toBeCloseTo(tarifaDeTier("google", "flex", "gemini-2.5-flash", hoy)!.cachedInputPer1k!, 12);
  });
});
