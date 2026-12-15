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
      expect(diciembre, m).toBe(TARIFAS_DE_TIER.google.flex![m]);
      expect(diciembre.vigenteDesde, m).toBe("2026-12-01");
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
