import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  COMMIT_FIJADO,
  DIAS_DE_AVISO_DE_CADUCIDAD,
  ENRUTADOS,
  RETIRADAS,
  REVISADAS,
  SHA256_FIJADO,
  alarmas,
  buscarEnLiteLLM,
  contrastar,
  diasFronteraDe,
  filasCaducadas,
  filasPropias,
  filasQueCaducan,
  hayQueMirar,
  iguales,
  informeEnTexto,
  precioDeLiteLLM,
  retiradaQueLaCubre,
  urlDeLaTabla,
  type TablaLiteLLM,
} from "../scripts/contraste-catalogo.js";
import { CATALOGO, PRECIOS_AL_DIA, clavesRetiradas, precioDeLista, sinPrecioDeCatalogo, tramosDePrecio } from "../src/pricing/catalogo.js";
import {
  TARIFAS_DE_TIER,
  TARIFAS_DE_TIER_ANTERIORES,
  filaDeTierDelDia,
  type OrigenDeTarifa,
  type TablasDeTier,
  type TarifaDeTier,
} from "../src/pricing/tarifas-de-tier.js";

/**
 * E4 · EL CONTRASTE DEL CATÁLOGO, sin red: una tabla de LiteLLM pequeña
 * (test/fixtures/litellm-precios-mini.json) con un caso de cada: coincide,
 * difiere, difiere ya revisado, solo lo publica LiteLLM, la entrada de otro
 * proveedor con el mismo nombre (Vertex, Bedrock) y la instantánea con fecha.
 *
 * Lo que no se negocia: la tabla de LiteLLM es una ALARMA, nunca una fuente.
 * El contraste no toca el catálogo ni propone cifras para pegar.
 */

const TABLA = JSON.parse(
  readFileSync(new URL("./fixtures/litellm-precios-mini.json", import.meta.url), "utf8"),
) as TablaLiteLLM;
const DIA = "2026-09-27";

const fila = (inf: ReturnType<typeof contrastar>, clave: string, tramo = "estandar") =>
  inf.filas.find((f) => f.clave === clave && f.tramo === tramo)!;

describe("buscarEnLiteLLM: la entrada del MISMO proveedor", () => {
  it("la clave tal cual, si es del proveedor", () => {
    expect(buscarEnLiteLLM(TABLA, "gpt-4o-mini", "openai")?.clave).toBe("gpt-4o-mini");
  });

  it("Gemini: la de `gemini/…` (el API de Google), nunca la de Vertex con el mismo nombre", () => {
    expect(buscarEnLiteLLM(TABLA, "gemini-3.8-flash", "google")?.clave).toBe("gemini/gemini-3.8-flash");
  });

  it("sin clave desnuda, la instantánea con fecha MÁS RECIENTE", () => {
    expect(buscarEnLiteLLM(TABLA, "claude-3-5-haiku", "anthropic")?.clave).toBe("claude-3-5-haiku-20241022");
    expect(buscarEnLiteLLM(TABLA, "claude-3-5-sonnet", "anthropic")?.clave).toBe("claude-3-5-sonnet-20241022");
  });

  it("solo en Bedrock → null: el precio de Bedrock no es la factura del API de Anthropic", () => {
    expect(buscarEnLiteLLM(TABLA, "claude-opus-4", "anthropic")).toBeNull();
  });

  it("no confunde una versión menor con una instantánea (`claude-opus-4-5` no es `claude-opus-4`)", () => {
    const t = { "claude-opus-4-5": { litellm_provider: "anthropic", input_cost_per_token: 5e-6, output_cost_per_token: 2.5e-5 } };
    expect(buscarEnLiteLLM(t, "claude-opus-4", "anthropic")).toBeNull();
  });
});

describe("precioDeLiteLLM: por token → por 1K, y el tramo por su sufijo", () => {
  it("estándar, con escrituras a 5 min y a 1 h", () => {
    const p = precioDeLiteLLM(TABLA["claude-haiku-4-5"] as Record<string, unknown>, "estandar");
    expect(p.entrada).toBeCloseTo(0.001, 12);
    expect(p.salida).toBeCloseTo(0.005, 12);
    expect(p.lectura).toBeCloseTo(0.0001, 12);
    expect(p.escritura).toBeCloseTo(0.00125, 12);
    expect(p.escritura1h).toBeCloseTo(0.002, 12);
  });

  it("flex lee `_flex` y batch `_batches`; un campo que no está, no está", () => {
    const flex = precioDeLiteLLM(TABLA["o4-mini"] as Record<string, unknown>, "flex");
    expect(flex).toEqual({ entrada: expect.closeTo(0.00055, 12), salida: expect.closeTo(0.0022, 12), lectura: expect.closeTo(0.0001375, 12) });
    const batch = precioDeLiteLLM(TABLA["gpt-4o-mini"] as Record<string, unknown>, "batch");
    expect(Object.keys(batch).sort()).toEqual(["entrada", "salida"]);
  });

  it("`iguales` absorbe el ruido de multiplicar por mil, no una diferencia de verdad", () => {
    expect(iguales(1.5e-7 * 1000, 0.00015)).toBe(true);
    expect(iguales(1.375e-7 * 1000, 0.000138)).toBe(false);
  });
});

describe("contrastar", () => {
  const inf = contrastar(TABLA, { dia: DIA });

  it("coincide donde las dos tablas dicen lo mismo, también en el tramo batch y con la prima de escritura", () => {
    expect(fila(inf, "gpt-4o-mini").estado).toBe("coincide");
    expect(fila(inf, "gpt-4o-mini", "batch").estado).toBe("coincide");
    expect(fila(inf, "claude-haiku-4-5").estado).toBe("coincide");
    expect(fila(inf, "claude-haiku-4-5", "batch").estado).toBe("coincide");
    expect(fila(inf, "gemini-3.8-flash").estado).toBe("coincide");
  });

  it("⛔ una diferencia sin revisar es ALARMA (una escritura y una salida cambiadas)", () => {
    const haiku35 = fila(inf, "claude-3-5-haiku");
    expect(haiku35.estado).toBe("difiere");
    expect(haiku35.claveLiteLLM).toBe("claude-3-5-haiku-20241022");
    expect(haiku35.diferencias).toEqual([
      { campo: "escritura", tipo: "difiere", nuestro: expect.closeTo(0.001, 12), suyo: expect.closeTo(0.00096, 12) },
    ]);
    const al = alarmas(inf).map(({ fila: f, diferencia: d }) => `${f.clave}/${f.tramo}/${d.campo}`);
    expect(al.sort()).toEqual(["claude-3-5-haiku/estandar/escritura", "claude-sonnet-5/estandar/salida"]);
    expect(inf.resumen.alarmas).toBe(2);
  });

  it("una diferencia ya contrastada con la página oficial no es alarma… mientras LiteLLM diga lo mismo", () => {
    const o4 = fila(inf, "o4-mini", "flex");
    expect(o4.estado).toBe("difiere");
    expect(o4.diferencias[0]!.revision?.veredicto).toBe("nosotros");
    expect(inf.resumen.revisadas).toBe(1);

    // LiteLLM cambia su cifra: la revisión ya no la cubre y vuelve la alarma.
    const cambiada = structuredClone(TABLA) as Record<string, Record<string, unknown>>;
    cambiada["o4-mini"]!["cache_read_input_token_cost_flex"] = 1.36e-7;
    const otra = contrastar(cambiada, { dia: DIA });
    expect(fila(otra, "o4-mini", "flex").diferencias[0]!.revision).toBeUndefined();
    expect(alarmas(otra).some(({ fila: f }) => f.clave === "o4-mini")).toBe(true);
  });

  it("lo que solo publica LiteLLM es informativo (o3-pro sin lectura de caché a propósito)", () => {
    expect(fila(inf, "o3-pro").diferencias).toEqual([{ campo: "lectura", tipo: "solo-suyo", suyo: expect.closeTo(0.005, 12) }]);
    expect(fila(inf, "o3-pro").estado).toBe("coincide");
  });

  it("una entrada de LiteLLM sin fila nuestra no se contrasta: claude-3-haiku, retirado, ya no es del catálogo", () => {
    expect(TABLA["claude-3-haiku-20240307"]).toBeDefined();
    expect(inf.filas.some((f) => f.clave.startsWith("claude-3-haiku") || f.claveLiteLLM === "claude-3-haiku-20240307")).toBe(false);
  });

  it("sin entrada del proveedor → sin referencia, nunca comparado con la de otro", () => {
    expect(fila(inf, "claude-opus-4").estado).toBe("sin-referencia");
    expect(fila(inf, "claude-opus-4").claveLiteLLM).toBeNull();
  });

  it("recorre TODO el catálogo y cada tier vigente", () => {
    const estandar = inf.filas.filter((f) => f.tramo === "estandar").map((f) => f.clave);
    // Las claves retiradas también, los días en que aún tenían precio (el
    // 27-09-2026, gemini-3.5-flash, sin precio desde el 2026-10-08).
    expect(clavesRetiradas()).toContain("gemini-3.5-flash");
    expect(estandar.sort()).toEqual([...Object.keys(CATALOGO), ...clavesRetiradas()].sort());
    const tiers = Object.values(TARIFAS_DE_TIER).flatMap((porTier) => Object.values(porTier).flatMap((filas) => Object.keys(filas)));
    expect(inf.filas.filter((f) => f.tramo !== "estandar")).toHaveLength(tiers.length);
  });
});

describe("V2 (15-12-2026) · verde = sin cambios, rojo = hay algo que mirar, sin ruido", () => {
  it("escritura a 0 en LiteLLM con prima 1 (DeepSeek: no hay recargo por escribir) no es alarma: es lo mismo dicho de dos formas", () => {
    // La fixture copia lo que LiteLLM publica hoy para deepseek-flash: escritura 0.
    expect((TABLA["deepseek-flash"] as Record<string, unknown>)["cache_creation_input_token_cost"]).toBe(0);
    const ds = fila(contrastar(TABLA, { dia: DIA }), "deepseek-flash");
    expect(ds.estado).toBe("coincide");
    expect(ds.diferencias.filter((d) => d.campo === "escritura")).toEqual([]);
  });

  it("⛔ pero con recargo (prima 1,25) una escritura a 0 en LiteLLM SÍ es alarma", () => {
    const t: TablaLiteLLM = {
      "claude-haiku-4-5": {
        litellm_provider: "anthropic",
        input_cost_per_token: 1e-6,
        output_cost_per_token: 5e-6,
        cache_read_input_token_cost: 1e-7,
        cache_creation_input_token_cost: 0,
      },
    };
    const al = alarmas(contrastar(t, { dia: DIA })).map(({ fila: f, diferencia: d }) => `${f.clave}/${f.tramo}/${d.campo}`);
    expect(al).toEqual(["claude-haiku-4-5/estandar/escritura"]);
  });

  // Filas SINTÉTICAS para la regla: un hueco de verdad del catálogo no puede
  // ser la fixture (quien lo arreglara tendría que reescribir el test, y así se
  // quedó fijado el de gemini-3.7-flash hasta la revisión del 15-12-2026).
  const sintetica = (f: Partial<TarifaDeTier>): TarifaDeTier => ({
    inputPer1k: 0.001,
    outputPer1k: 0.004,
    fuente: "https://ai.google.dev/gemini-api/docs/pricing",
    consultado: "2026-12-15",
    ...f,
  });
  const SINTETICAS: TablasDeTier = {
    actuales: {
      google: {
        flex: {
          // Caduca el 31-03-2027 y nadie ha puesto detrás la siguiente.
          "modelo-sin-relevo": sintetica({ vigenteHasta: "2027-03-31" }),
          // Caduca el mismo día, pero con relevo: la fila nueva desde el 1-abr.
          "modelo-con-relevo": sintetica({ inputPer1k: 0.002, outputPer1k: 0.008, vigenteDesde: "2027-04-01" }),
        },
      },
    },
    anteriores: {
      google: { flex: { "modelo-con-relevo": [sintetica({ vigenteHasta: "2027-03-31" })] } },
    },
  };
  const ids = (l: { clave: string; tramo: string }[]) => l.map((f) => `${f.clave}/${f.tramo}`);

  it("⛔ una fila caducada sin relevo es ROJO aunque LiteLLM no tenga nada que decir", () => {
    expect(filasCaducadas("2027-04-05", SINTETICAS)).toContainEqual({ clave: "modelo-sin-relevo", origen: "google", tramo: "flex", hasta: "2027-03-31" });
    expect(ids(filasCaducadas("2027-04-05", SINTETICAS))).not.toContain("modelo-con-relevo/flex");
    // El último día con precio, todavía no.
    expect(ids(filasCaducadas("2027-03-31", SINTETICAS))).not.toContain("modelo-sin-relevo/flex");
    const inf = contrastar({}, { dia: "2027-04-05", tablasDeTier: SINTETICAS });
    expect(inf.resumen.alarmas).toBe(0);
    expect(ids(inf.caducadas)).toContain("modelo-sin-relevo/flex");
    expect(hayQueMirar(inf)).toBe(true);
    const texto = informeEnTexto(inf, "vacía");
    expect(texto).toContain("CADUCADAS SIN RELEVO");
    expect(texto).toContain("⛔ modelo-sin-relevo [flex]: último día con precio 2027-03-31");
  });

  it(`⛔ una fila que se queda sin precio en los próximos ${DIAS_DE_AVISO_DE_CADUCIDAD} días, sin relevo, es ROJO ANTES de que pase`, () => {
    // V1 (15-12-2026): las filas de gpt-5.6-sol caducaron el 30-11 sin relevo y
    // el primer aviso posible era el lunes de DESPUÉS. Ahora, el de antes.
    expect(DIAS_DE_AVISO_DE_CADUCIDAD).toBe(14);
    for (const dia of ["2027-03-18", "2027-03-22", "2027-03-31"]) {
      expect(filasQueCaducan(dia, DIAS_DE_AVISO_DE_CADUCIDAD, SINTETICAS), dia).toContainEqual({
        clave: "modelo-sin-relevo",
        origen: "google",
        tramo: "flex",
        hasta: "2027-03-31",
      });
      // La que tiene relevo no avisa: el cambio ya está puesto.
      expect(ids(filasQueCaducan(dia, DIAS_DE_AVISO_DE_CADUCIDAD, SINTETICAS)), dia).not.toContain("modelo-con-relevo/flex");
    }
    // Más de catorce días antes, todavía nada; y una vez caducada sale en
    // `caducadas`, no aquí (no se cuenta dos veces).
    expect(ids(filasQueCaducan("2027-03-16", DIAS_DE_AVISO_DE_CADUCIDAD, SINTETICAS))).not.toContain("modelo-sin-relevo/flex");
    expect(ids(filasQueCaducan("2027-04-01", DIAS_DE_AVISO_DE_CADUCIDAD, SINTETICAS))).not.toContain("modelo-sin-relevo/flex");
    const inf = contrastar({}, { dia: "2027-03-22", tablasDeTier: SINTETICAS });
    expect(ids(inf.porCaducar)).toContain("modelo-sin-relevo/flex");
    expect(inf.resumen.porCaducar).toBe(inf.porCaducar.length);
    expect(hayQueMirar(inf)).toBe(true);
    const texto = informeEnTexto(inf, "vacía");
    expect(texto).toContain("POR CADUCAR SIN RELEVO");
    expect(texto).toContain("⛔ modelo-sin-relevo [flex]: último día con precio 2027-03-31");
  });

  it("⛔ gemini-3.8-flash y gemini-3.6-flash Flex tienen su fila de 2027 ($0.75 / $3.75 / $0.075): el 1-ene no se quedan sin precio", () => {
    // Hasta la revisión del 15-12-2026 caducaban el 31-12 sin relevo y, desde
    // el 1-ene, su Flex dejaba de acreditar (lo que le pasó a gpt-5.6-sol el 1-dic).
    for (const m of ["gemini-3.8-flash", "gemini-3.6-flash"]) {
      expect(ids(filasCaducadas("2027-01-04")), m).not.toContain(`${m}/flex`);
      expect(ids(filasQueCaducan("2026-12-21")), m).not.toContain(`${m}/flex`);
      const dic = filaDeTierDelDia("google", "flex", m, "2026-12-31")!;
      const ene = filaDeTierDelDia("google", "flex", m, "2027-01-01")!;
      expect([dic.inputPer1k, dic.outputPer1k, dic.cachedInputPer1k], m).toEqual([0.000375, 0.001875, 0.0000375]);
      expect([ene.inputPer1k, ene.outputPer1k, ene.cachedInputPer1k], m).toEqual([0.00075, 0.00375, 0.000075]);
      expect(ene.vigenteDesde, m).toBe("2027-01-01");
      expect(ene.consultado, m).toBe("2026-12-15");
    }
  });

  it("⛔ en 2027, la tabla de LiteLLM con el precio de 2026 de gemini-3.8-flash y -3.6-flash no es ALARMA: revisado contra la página (2026-12-15)", () => {
    const de2026 = (): Record<string, unknown> => ({
      litellm_provider: "gemini",
      input_cost_per_token: 7.5e-7,
      output_cost_per_token: 3.75e-6,
      cache_read_input_token_cost: 7.5e-8,
      input_cost_per_token_flex: 3.75e-7,
      output_cost_per_token_flex: 1.875e-6,
      cache_read_input_token_cost_flex: 3.75e-8,
    });
    const t: TablaLiteLLM = { "gemini/gemini-3.8-flash": de2026(), "gemini/gemini-3.6-flash": de2026() };
    const ene = contrastar(t, { dia: "2027-01-04" });
    for (const m of ["gemini-3.8-flash", "gemini-3.6-flash"]) {
      for (const tramo of ["estandar", "flex"]) {
        const f = fila(ene, m, tramo);
        expect(f.estado, `${m}/${tramo}`).toBe("difiere");
        expect(f.diferencias.map((d) => [d.campo, d.revision?.veredicto]), `${m}/${tramo}`).toEqual([
          ["entrada", "nosotros"],
          ["salida", "nosotros"],
          ["lectura", "nosotros"],
        ]);
      }
    }
    expect(alarmas(ene).filter(({ fila: f }) => f.clave === "gemini-3.8-flash" || f.clave === "gemini-3.6-flash")).toEqual([]);
    // En 2026 las cifras coinciden: la revisión no tiene nada que hacer (y no
    // podría tapar una diferencia de verdad de ese año).
    const dic = contrastar(t, { dia: "2026-12-15" });
    expect(fila(dic, "gemini-3.8-flash").estado).toBe("coincide");
    expect(fila(dic, "gemini-3.8-flash", "flex").estado).toBe("coincide");
    expect(dic.resumen.revisadas).toBe(0);
  });

  it("una revisión con `desde` no tapa nada antes de ese día", () => {
    const t: TablaLiteLLM = {
      "gemini/gemini-3.8-flash": { litellm_provider: "gemini", input_cost_per_token: 9e-7, output_cost_per_token: 3.75e-6, cache_read_input_token_cost: 7.5e-8 },
    };
    const revisada = { ...REVISADAS.find((r) => r.clave === "gemini-3.8-flash" && r.tramo === "estandar" && r.campo === "entrada")!, suyo: 0.0009 };
    expect(revisada.desde).toBe("2027-01-01");
    const dic = contrastar(t, { dia: "2026-12-15", revisadas: [revisada] });
    expect(alarmas(dic).map(({ fila: f, diferencia: d }) => `${f.clave}/${f.tramo}/${d.campo}`)).toEqual(["gemini-3.8-flash/estandar/entrada"]);
    const ene = contrastar(t, { dia: "2027-01-04", revisadas: [revisada] });
    const entrada = fila(ene, "gemini-3.8-flash").diferencias.find((d) => d.campo === "entrada")!;
    expect(entrada.revision?.desde).toBe("2027-01-01");
    expect(alarmas(ene).map(({ fila: f, diferencia: d }) => `${f.clave}/${f.tramo}/${d.campo}`)).not.toContain("gemini-3.8-flash/estandar/entrada");
  });

  it("⛔ V1: el 1-dic-2026 gpt-5.6-sol y gemini-4-carbon/-argon ya no se quedan sin fila Flex/Batch (hasta la versión 2026-12-14, sí)", () => {
    for (const dia of ["2026-12-01", "2026-12-15"]) {
      const c = filasCaducadas(dia).map((f) => `${f.clave}/${f.tramo}`);
      expect(c, dia).not.toContain("gpt-5.6-sol/flex");
      expect(c, dia).not.toContain("gpt-5.6-sol/batch");
      expect(c, dia).not.toContain("gemini-4-carbon/flex");
      expect(c, dia).not.toContain("gemini-4-argon/flex");
    }
    // Y hoy, ninguna que no cubra una retirada: el catálogo de este día tiene
    // precio para todo lo que lista. La única sin precio es la de una clave
    // retirada (gemini-3.5-flash, desde el 2026-10-08), y su retirada la cubre.
    expect(filasCaducadas("2026-12-15").filter((f) => !retiradaQueLaCubre(f))).toEqual([]);
    expect(filasCaducadas("2026-12-15").map((f) => `${f.clave}/${f.tramo}`)).toEqual(["gemini-3.5-flash/estandar"]);
  });

  it("cada día se compara la fila de ESE día: noviembre con la promocional de gpt-5.6-sol, diciembre con la de lista", () => {
    const deDiciembre: TablaLiteLLM = {
      "gpt-5.6-sol": {
        litellm_provider: "openai",
        input_cost_per_token: 5e-6,
        output_cost_per_token: 3e-5,
        cache_read_input_token_cost: 5e-7,
        cache_creation_input_token_cost: 6.25e-6,
        input_cost_per_token_flex: 2.5e-6,
        output_cost_per_token_flex: 1.5e-5,
        cache_read_input_token_cost_flex: 2.5e-7,
      },
    };
    const dic = contrastar(deDiciembre, { dia: "2026-12-15" });
    expect(fila(dic, "gpt-5.6-sol").estado).toBe("coincide");
    expect(fila(dic, "gpt-5.6-sol", "flex").estado).toBe("coincide");
    expect(hayQueMirar(dic)).toBe(false);
    const nov = contrastar(deDiciembre, { dia: "2026-11-20" });
    expect(fila(nov, "gpt-5.6-sol").estado).toBe("difiere");
    expect(fila(nov, "gpt-5.6-sol", "flex").estado).toBe("difiere");
    expect(fila(nov, "gpt-5.6-sol", "flex").nuestro.entrada).toBeCloseTo(0.002, 12);
    expect(fila(dic, "gpt-5.6-sol", "flex").nuestro.entrada).toBeCloseTo(0.0025, 12);
    expect(fila(nov, "gpt-5.6-sol").nuestro.entrada).toBeCloseTo(0.004, 12);
    expect(fila(dic, "gpt-5.6-sol").nuestro.entrada).toBeCloseTo(0.005, 12);
  });

  it("sin alarmas, caducadas ni filas por caducar, `--estricto` no tiene nada que decir", () => {
    const vacio = contrastar({}, { dia: "2026-12-15" });
    expect(vacio.resumen).toMatchObject({ alarmas: 0, caducadas: 0, porCaducar: 0 });
    expect(hayQueMirar(vacio)).toBe(false);
    // Y con las tablas sintéticas, lejos de su caducidad, tampoco.
    const lejos = contrastar({}, { dia: "2026-12-15", tablasDeTier: SINTETICAS });
    expect(ids([...lejos.caducadas, ...lejos.porCaducar]).filter((i) => i.startsWith("modelo-"))).toEqual([]);
  });
});

describe("RETIRADAS (15-12-2026) · sin precio a propósito no es un olvido, y no tapa nada más", () => {
  // Lo que LiteLLM (main del 2026-12-15) publica para gemini-3.7-flash: el
  // precio de 2026, en estándar y en Flex.
  const de2026 = (): Record<string, unknown> => ({
    litellm_provider: "gemini",
    input_cost_per_token: 7.5e-7,
    output_cost_per_token: 3.75e-6,
    cache_read_input_token_cost: 7.5e-8,
    input_cost_per_token_flex: 3.75e-7,
    output_cost_per_token_flex: 1.875e-6,
    cache_read_input_token_cost_flex: 3.75e-8,
  });
  const T: TablaLiteLLM = { "gemini/gemini-3.7-flash": de2026() };
  const ids = (l: { clave: string; tramo: string }[]) => l.map((f) => `${f.clave}/${f.tramo}`).sort();
  const DE_37 = ["gemini-3.7-flash/estandar", "gemini-3.7-flash/flex"];
  // Y gemini-3.5-flash, retirado desde el 2026-10-08 (versión 2026-12-15): solo
  // su estándar, porque su fila Flex salió con ella del catálogo.
  const DE_35 = ["gemini-3.5-flash/estandar"];
  const SIN_37 = RETIRADAS.filter((r) => r.clave !== "gemini-3.7-flash");
  const sintetica = (f: Partial<TarifaDeTier>): TarifaDeTier => ({
    inputPer1k: 0.001,
    outputPer1k: 0.004,
    fuente: "https://ai.google.dev/gemini-api/docs/pricing",
    consultado: "2026-12-15",
    ...f,
  });
  // Filas INVENTADAS que se quedan sin precio cerca de la retirada de 3.7: una
  // de otra clave el MISMO día, y una de la MISMA clave (otro tier) otro día.
  const INVENTADAS: TablasDeTier = {
    actuales: {
      google: {
        flex: { "inventada-dic": sintetica({ vigenteHasta: "2026-12-31" }) },
        batch: { "gemini-3.7-flash": sintetica({ vigenteHasta: "2026-12-24" }) },
      },
    },
    anteriores: {},
  };

  it("⛔ el 21-12 y el 28-12, gemini-3.7-flash no está «por caducar»: su retirada está registrada y sale aparte, en verde", () => {
    for (const dia of ["2026-12-21", "2026-12-28"]) {
      const inf = contrastar(T, { dia });
      // Sin el registro estas dos filas serían rojo; con él, no.
      expect(ids(filasQueCaducan(dia)).filter((i) => i.startsWith("gemini-3.7-flash/")), dia).toEqual(DE_37);
      expect(ids(inf.porCaducar), dia).toEqual([]);
      expect(ids(inf.caducadas), dia).toEqual([]);
      expect(ids(inf.retiradas), dia).toEqual([...DE_35, ...DE_37]);
      for (const r of inf.retiradas.filter((x) => x.clave === "gemini-3.7-flash")) {
        expect(r.hasta, dia).toBe("2026-12-31");
        expect(r.retirada.desde, dia).toBe("2027-01-01");
      }
      expect(inf.resumen.retiradas, dia).toBe(3);
      expect(inf.resumen.alarmas, dia).toBe(0);
      expect(hayQueMirar(inf), dia).toBe(false);
      const texto = informeEnTexto(inf, "fixture");
      expect(texto, dia).toContain("Retiradas a propósito");
      expect(texto, dia).toContain("✓ gemini-3.7-flash [flex]: último día con precio 2026-12-31, sin precio desde 2027-01-01");
      expect(texto, dia).toContain("is no longer available in Google AI Studio");
      expect(texto, dia).not.toContain("⛔ gemini-3.7-flash");
    }
  });

  it("⛔ en 2027 (4-1 y después), ni alarma ni caducada: no tiene precio que comparar con LiteLLM y su retirada lo dice", () => {
    for (const dia of ["2027-01-01", "2027-01-04", "2027-06-07"]) {
      const inf = contrastar(T, { dia });
      expect(inf.filas.filter((f) => f.clave === "gemini-3.7-flash"), dia).toEqual([]);
      expect(inf.resumen.alarmas, dia).toBe(0);
      expect(ids(inf.caducadas), dia).toEqual([]);
      expect(ids(inf.retiradas), dia).toEqual([...DE_35, ...DE_37]);
      expect(hayQueMirar(inf), dia).toBe(false);
    }
  });

  it("⛔ sin el registro, la misma retirada SÍ avisa: lo que la calla es la retirada anotada, no la fecha", () => {
    const dic = contrastar(T, { dia: "2026-12-21", retiradas: SIN_37 });
    expect(ids(dic.porCaducar)).toEqual(DE_37);
    expect(ids(dic.caducadas)).toEqual([]);
    expect(hayQueMirar(dic)).toBe(true);
    const ene = contrastar(T, { dia: "2027-01-04", retiradas: SIN_37 });
    expect(ids(ene.caducadas)).toEqual(DE_37);
    expect(hayQueMirar(ene)).toBe(true);
    // Sin ninguna, también gemini-3.5-flash.
    expect(ids(contrastar(T, { dia: "2027-01-04", retiradas: [] }).caducadas)).toEqual([...DE_35, ...DE_37]);
  });

  it("⛔ gemini-3.5-flash (versión 2026-12-15): sin precio desde el 2026-10-08 y retirada anotada; sin la anotación, ROJO cada lunes", () => {
    for (const dia of ["2026-12-15", "2026-12-21", "2026-12-28", "2027-01-04"]) {
      const inf = contrastar(T, { dia });
      const suya = inf.retiradas.filter((r) => r.clave === "gemini-3.5-flash");
      expect(ids(suya), dia).toEqual(DE_35);
      expect(suya[0]!.hasta, dia).toBe("2026-10-07");
      expect(suya[0]!.retirada.desde, dia).toBe("2026-10-08");
      expect(inf.filas.filter((f) => f.clave === "gemini-3.5-flash"), dia).toEqual([]);
      const sinLaSuya = contrastar(T, { dia, retiradas: RETIRADAS.filter((r) => r.clave !== "gemini-3.5-flash") });
      expect(ids(sinLaSuya.caducadas), dia).toEqual(DE_35);
      expect(hayQueMirar(sinLaSuya), dia).toBe(true);
    }
    // El día antes de la retirada aún tenía precio, y se comparaba; ese día ya
    // sale como retirada próxima (verde), y tres semanas antes, todavía no.
    const antes = contrastar({}, { dia: "2026-10-07" });
    expect(antes.filas.some((f) => f.clave === "gemini-3.5-flash" && f.tramo === "estandar")).toBe(true);
    expect(ids(antes.retiradas.filter((r) => r.clave === "gemini-3.5-flash"))).toEqual(DE_35);
    expect(ids(antes.porCaducar)).not.toContain("gemini-3.5-flash/estandar");
    expect(contrastar({}, { dia: "2026-09-16" }).retiradas.filter((r) => r.clave === "gemini-3.5-flash")).toEqual([]);
  });

  it("⛔ con filas INVENTADAS: otra fila que acaba el mismo día, u otra de la misma clave que acaba otro día, siguen en rojo", () => {
    const dic = contrastar(T, { dia: "2026-12-21", tablasDeTier: INVENTADAS });
    // La de otra clave que acaba el mismo 31-12, y la de la misma clave que
    // acaba el 24-12 (no el 31): las dos por caducar, rojo.
    expect(ids(dic.porCaducar)).toEqual(["gemini-3.7-flash/batch", "inventada-dic/flex"]);
    expect(retiradaQueLaCubre({ clave: "gemini-3.7-flash", origen: "google", tramo: "batch", hasta: "2026-12-24" })).toBeUndefined();
    expect(hayQueMirar(dic)).toBe(true);
    // Y solo la estándar de 3.7, que sí acaba el 31-12, queda como retirada
    // (con la de 3.5, que nada tiene que ver).
    expect(ids(dic.retiradas)).toEqual([...DE_35, "gemini-3.7-flash/estandar"]);

    const ene = contrastar(T, { dia: "2027-01-04", tablasDeTier: INVENTADAS });
    expect(ids(ene.caducadas)).toEqual(["gemini-3.7-flash/batch", "inventada-dic/flex"]);
    expect(ids(ene.retiradas)).toEqual([...DE_35, "gemini-3.7-flash/estandar"]);
    expect(hayQueMirar(ene)).toBe(true);
    const texto = informeEnTexto(ene, "vacía");
    expect(texto).toContain("⛔ inventada-dic [flex]: último día con precio 2026-12-31");
    expect(texto).toContain("⛔ gemini-3.7-flash [batch]: último día con precio 2026-12-24");
  });

  it("una retirada INVENTADA cubre su fila y solo la suya; con otra fecha no cubre nada", () => {
    const base = RETIRADAS[0]!;
    const deLaInventada = { ...base, clave: "inventada-dic", desde: "2027-01-01" };
    const inf = contrastar(T, { dia: "2026-12-21", tablasDeTier: INVENTADAS, retiradas: [deLaInventada] });
    expect(ids(inf.retiradas)).toEqual(["inventada-dic/flex"]);
    // Sin la de 3.7 en el registro, su estándar vuelve a ser rojo.
    expect(ids(inf.porCaducar)).toContain("gemini-3.7-flash/estandar");
    const otraFecha = contrastar(T, { dia: "2026-12-21", tablasDeTier: INVENTADAS, retiradas: [{ ...deLaInventada, desde: "2027-02-01" }] });
    expect(ids(otraFecha.porCaducar)).toContain("inventada-dic/flex");
    expect(otraFecha.retiradas).toEqual([]);
  });

  it("⛔ gemini-3.5-flash y gemini-3.7-flash: un anuncio (notas de versión del 8-oct), dos fechas; mientras sea así, el código y el CHANGELOG lo dicen PENDIENTE", () => {
    // Revisión del 15-12: la misma entrada «October 8, 2026» de
    // https://ai.google.dev/gemini-api/docs/changelog retira los dos. 3.5 sale
    // desde ese día; 3.7 conserva precio hasta el 31-12. Esa diferencia la
    // decide el CEO, y hasta entonces no puede quedar callada.
    const r35 = RETIRADAS.find((r) => r.clave === "gemini-3.5-flash")!;
    const r37 = RETIRADAS.find((r) => r.clave === "gemini-3.7-flash")!;
    expect(r35.desde).toBe("2026-10-08");
    expect(r35.fuente).toBe("https://ai.google.dev/gemini-api/docs/changelog");
    if (r37.desde === r35.desde) return; // decidido: retirados el mismo día
    expect(r37.desde).toBe("2027-01-01");
    expect(r35.nota).toMatch(/PENDIENTE: la misma entrada del «October 8, 2026» retira gemini-3\.7-flash/);
    expect(r37.nota).toMatch(/PENDIENTE[\s\S]*«October 8, 2026», en la misma entrada que gemini-3\.5-flash/);
    const catalogo = readFileSync(new URL("../src/pricing/catalogo.ts", import.meta.url), "utf8");
    const de35 = catalogo.slice(catalogo.indexOf("// `gemini-3.5-flash` ya NO tiene fila"), catalogo.indexOf('"gemini-3.1-pro-preview":'));
    const plano35 = de35.replace(/\n\s*\/\/\s?/g, " ");
    expect(plano35).toContain("PENDIENTE: esa MISMA entrada del «October 8, 2026» retira también gemini-3.7-flash");
    expect(plano35).toContain(
      "«`gemini-3.7-flash` is deprecated and has been replaced by `gemini-3.8-flash`. It is no longer available to select in " +
        "Google AI Studio, and API requests to `gemini-3.7-flash` are automatically routed to `gemini-3.8-flash`.»",
    );
    expect(plano35).toContain("pendiente de decisión del CEO");
    const de37 = catalogo.slice(catalogo.indexOf("// gemini-3.7-flash: la misma lectura del 2026-09-27"), catalogo.indexOf('"gemini-3.7-flash": { vigenteHasta'));
    expect(de37.replace(/\n\s*\/\/\s?/g, " ")).toContain("PENDIENTE (revisión del 15-12)");
    const changelog = readFileSync(new URL("../CHANGELOG.md", import.meta.url), "utf8");
    const i = changelog.indexOf("- **`gemini-3.5-flash` has had no price since 2026-10-08**");
    const entrada = changelog.slice(i, changelog.indexOf("\n- **", i + 1)).replace(/\s+/g, " ");
    expect(i).toBeGreaterThan(0);
    expect(entrada).toContain("The same October 8 release note also retires `gemini-3.7-flash`");
    expect(entrada).toContain("That date is pending a decision");
  });

  it("⛔ y al revés: cada clave retirada del catálogo tiene su retirada anotada, con la fecha en que se quedó sin precio", () => {
    expect(clavesRetiradas().length).toBeGreaterThan(0);
    for (const k of clavesRetiradas()) {
      const r = RETIRADAS.find((x) => x.clave === k);
      expect(r, `${k}: clave retirada sin entrada en RETIRADAS`).toBeDefined();
      expect(r!.desde, k).toBe(tramosDePrecio(k).at(-1)!.vigenteHasta);
    }
  });

  it("cada retirada del registro: fuente oficial, fecha, cita literal, y cubre EXACTAMENTE las filas de su clave que se quedan sin precio ese día", () => {
    expect(RETIRADAS.length).toBeGreaterThan(0);
    for (const r of RETIRADAS) {
      expect(r.fuente, r.clave).toMatch(/^https:\/\/(developers\.openai\.com|platform\.claude\.com|ai\.google\.dev|api-docs\.deepseek\.com)\//);
      expect(r.consultado, r.clave).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(r.desde, r.clave).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(r.cita.length, r.clave).toBeGreaterThan(40);
      expect(r.nota.length, r.clave).toBeGreaterThan(40);
      const dentro = TARIFAS_DE_TIER_Y_ANTERIORES().filter((x) => x.clave === r.clave);
      if (!(r.clave in CATALOGO)) {
        // Ya se quitó la fila (el paso siguiente, cuando PRECIOS_AL_DIA pasa
        // de la fecha; gemini-3.5-flash en la versión 2026-12-15): es una clave
        // retirada que el catálogo sigue conociendo, y no le queda fila de tier.
        expect(clavesRetiradas(), r.clave).toContain(r.clave);
        expect(dentro, r.clave).toEqual([]);
        expect(r.desde <= PRECIOS_AL_DIA, r.clave).toBe(true);
      } else {
        expect(r.desde > PRECIOS_AL_DIA, `${r.clave}: retirada antes de la versión y todavía fila de CATALOGO`).toBe(true);
      }
      expect(sinPrecioDeCatalogo(r.clave, Date.parse(`${r.desde}T12:00:00Z`)), r.clave).toEqual({ clave: r.clave, desde: r.desde });
      const antes = new Date(Date.parse(`${r.desde}T12:00:00Z`) - 86_400_000);
      expect(precioDeLista(r.clave, antes), `${r.clave} tiene precio el día antes de ${r.desde}`).toBeDefined();
      expect(precioDeLista(r.clave, Date.parse(`${r.desde}T12:00:00Z`)), `${r.clave} sin precio desde ${r.desde}`).toBeUndefined();
      // Todas las filas suyas sin precio ese día las cubre la retirada (la
      // estándar entre ellas), y ninguna fila de tier suya sigue viva.
      const suyas = filasCaducadas(r.desde).filter((f) => f.clave === r.clave);
      expect(suyas.map((f) => f.tramo), r.clave).toContain("estandar");
      for (const f of suyas) expect(retiradaQueLaCubre(f), `${r.clave}/${f.tramo}`).toBe(r);
      for (const x of dentro) expect(filaDeTierDelDia(x.origen, x.tier, r.clave, r.desde), `${r.clave}/${x.tier}`).toBeUndefined();
      expect(contrastar({}, { dia: r.desde }).caducadas.filter((f) => f.clave === r.clave), r.clave).toEqual([]);
    }
  });
});

/** Cada (origen, tier, clave) con fila de tier, la vigente o una anterior. */
function TARIFAS_DE_TIER_Y_ANTERIORES(): { origen: OrigenDeTarifa; tier: string; clave: string }[] {
  const out: { origen: OrigenDeTarifa; tier: string; clave: string }[] = [];
  for (const tabla of [TARIFAS_DE_TIER, TARIFAS_DE_TIER_ANTERIORES] as const) {
    for (const [origen, porTier] of Object.entries(tabla)) {
      for (const [tier, porClave] of Object.entries(porTier ?? {})) {
        for (const clave of Object.keys(porClave ?? {})) out.push({ origen: origen as OrigenDeTarifa, tier, clave });
      }
    }
  }
  return out;
}

describe("ENRUTADOS (15-12-2026) · un modelo facturado «at <destino> rates» tiene que llevar las filas de su destino", () => {
  // LiteLLM main del 2026-12-15 para los dos: aún el precio de antes del 1-dic.
  const LITELLM_DIC: TablaLiteLLM = {
    "gemini/gemini-2.5-pro": {
      litellm_provider: "gemini",
      input_cost_per_token: 1.25e-6,
      output_cost_per_token: 1e-5,
      cache_read_input_token_cost: 1.25e-7,
      input_cost_per_token_flex: 6.25e-7,
      output_cost_per_token_flex: 5e-6,
      cache_read_input_token_cost_flex: 1.25e-7,
    },
    "gemini/gemini-2.5-flash": {
      litellm_provider: "gemini",
      input_cost_per_token: 3e-7,
      output_cost_per_token: 2.5e-6,
      cache_read_input_token_cost: 3e-8,
      input_cost_per_token_flex: 1.5e-7,
      output_cost_per_token_flex: 1.25e-6,
      cache_read_input_token_cost_flex: 3e-8,
    },
  };
  // Las filas Flex de antes de la versión 2026-12-15, sin fin: lo que había.
  const go = (p: Pick<TarifaDeTier, "inputPer1k" | "outputPer1k" | "cachedInputPer1k">): TarifaDeTier => ({
    ...p,
    fuente: "https://ai.google.dev/gemini-api/docs/pricing",
    consultado: "2026-09-27",
  });
  const flexDeAntes = (): TablasDeTier => ({
    actuales: {
      ...TARIFAS_DE_TIER,
      google: {
        ...TARIFAS_DE_TIER.google,
        flex: {
          ...TARIFAS_DE_TIER.google.flex,
          "gemini-2.5-pro": go({ inputPer1k: 0.000625, outputPer1k: 0.005, cachedInputPer1k: 0.000125 }),
          "gemini-2.5-flash": go({ inputPer1k: 0.00015, outputPer1k: 0.00125, cachedInputPer1k: 0.00003 }),
        },
      },
    },
    anteriores: {
      ...TARIFAS_DE_TIER_ANTERIORES,
      google: Object.fromEntries(
        Object.entries(TARIFAS_DE_TIER_ANTERIORES.google ?? {}).map(([tier, porClave]) => [
          tier,
          Object.fromEntries(Object.entries(porClave).filter(([k]) => k !== "gemini-2.5-pro" && k !== "gemini-2.5-flash")),
        ]),
      ),
    },
  });
  const id = (d: { clave: string; tramo: string; campo: string }) => `${d.clave}/${d.tramo}/${d.campo}`;

  // «Effective December 1, 2026» → "2026-12-01": el día que dice la cita.
  const MESES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const diaDeLaCita = (cita: string): string | undefined => {
    const m = /Effective (\w+) (\d{1,2}), (\d{4})/.exec(cita);
    if (!m || !MESES.includes(m[1]!)) return undefined;
    return `${m[3]}-${String(MESES.indexOf(m[1]!) + 1).padStart(2, "0")}-${m[2]!.padStart(2, "0")}`;
  };
  // Los enrutados que rigen el día `dia`.
  const vigentesEl = (dia: string) => ENRUTADOS.filter((e) => e.desde <= dia).map((e) => e.clave).sort();

  it("los de Google, con su fuente, su fecha y la cita con el precio («at … rates») y el día, que es su `desde`", () => {
    expect(ENRUTADOS.map((e) => `${e.clave}→${e.destino}@${e.desde}`).sort()).toEqual([
      "gemini-2.5-flash→gemini-3.5-flash-lite@2026-12-01",
      "gemini-2.5-pro→gemini-3.8-flash@2026-12-01",
      "gemini-4-argon→gemini-4-carbon@2026-12-15",
    ]);
    for (const e of ENRUTADOS) {
      expect(e.fuente, e.clave).toMatch(/^https:\/\/(developers\.openai\.com|platform\.claude\.com|ai\.google\.dev|api-docs\.deepseek\.com)\//);
      expect(e.consultado, e.clave).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(e.cita, e.clave).toMatch(/ at .+ rates/);
      // La fecha de la cita es la de su `desde`, sea cual sea (no una fija).
      expect(diaDeLaCita(e.cita), e.clave).toBe(e.desde);
      expect(e.clave in CATALOGO && e.destino in CATALOGO, e.clave).toBe(true);
    }
  });

  it("⛔ la fecha se lee de la cita: un `desde` que no es el de su cita no pasa", () => {
    expect(diaDeLaCita("Effective December 1, 2026, the endpoint")).toBe("2026-12-01");
    expect(diaDeLaCita("Effective December 15, 2026, it will")).toBe("2026-12-15");
    expect(diaDeLaCita("sin fecha")).toBeUndefined();
    const argon = ENRUTADOS.find((e) => e.clave === "gemini-4-argon")!;
    expect(diaDeLaCita(argon.cita)).toBe("2026-12-15");
    expect(diaDeLaCita(argon.cita)).not.toBe("2026-12-01");
  });

  it("⛔ en la versión 2026-12-15, cada día desde el 1-dic sus filas son las de su destino: verde, y salen como comprobados", () => {
    for (const dia of ["2026-12-01", "2026-12-14", "2026-12-15", "2026-12-21", "2026-12-28", "2026-12-31", "2027-01-01", "2027-01-04", "2027-06-07"]) {
      const inf = contrastar(LITELLM_DIC, { dia });
      expect(inf.desalineados, dia).toEqual([]);
      expect(inf.enrutados.map((e) => e.clave).sort(), dia).toEqual(vigentesEl(dia));
      expect(inf.resumen.desalineados, dia).toBe(0);
      // Y lo que LiteLLM aún dice de antes está revisado: ni una alarma suya.
      expect(alarmas(inf).filter(({ fila: f }) => f.clave.startsWith("gemini-2.5-")), dia).toEqual([]);
      expect(hayQueMirar(inf), dia).toBe(false);
      expect(informeEnTexto(inf, "fixture"), dia).toContain("✓ gemini-2.5-pro → gemini-3.8-flash desde 2026-12-01");
    }
    // gemini-4-argon solo desde el 15-12, su día.
    expect(vigentesEl("2026-12-14")).not.toContain("gemini-4-argon");
    expect(vigentesEl("2026-12-15")).toContain("gemini-4-argon");
  });

  it("⛔ y en CADA día en que cambia una fila de la clave o de su destino (catálogo y tiers, actuales y anteriores), no solo en una lista fija", () => {
    for (const e of ENRUTADOS) {
      const dias = diasFronteraDe(e);
      expect(dias[0], e.clave).toBe(e.desde);
      for (const dia of dias) {
        const inf = contrastar(LITELLM_DIC, { dia, enrutados: [e] });
        expect(inf.desalineados, `${e.clave} el ${dia}`).toEqual([]);
        expect(inf.enrutados.map((x) => x.clave), `${e.clave} el ${dia}`).toEqual([e.clave]);
      }
    }
    // Las fronteras de hoy: el cambio de 2027 de 3.8 Flash (estándar y Flex) está.
    const pro = ENRUTADOS.find((x) => x.clave === "gemini-2.5-pro")!;
    expect(diasFronteraDe(pro)).toEqual(["2026-12-01", "2027-01-01"]);
  });

  it("⛔ un tramo FUTURO que se añade al destino y no a la clave sale en su frontera, aunque ningún día de una lista fija caiga en él", () => {
    // Una Flex promocional INVENTADA de gemini-3.8-flash del 2027-02-01 al
    // 2027-02-28, con la de 2027 detrás; gemini-2.5-pro no la recibe.
    const flex38 = TARIFAS_DE_TIER.google.flex!["gemini-3.8-flash"]!;
    const flex38Desde = { ...flex38, vigenteDesde: "2027-03-01" };
    const promo = { ...flex38, inputPer1k: flex38.inputPer1k / 2, vigenteDesde: "2027-02-01", vigenteHasta: "2027-02-28" };
    const antes38 = TARIFAS_DE_TIER_ANTERIORES.google!.flex!["gemini-3.8-flash"]!;
    const conPromo: TablasDeTier = {
      actuales: { ...TARIFAS_DE_TIER, google: { ...TARIFAS_DE_TIER.google, flex: { ...TARIFAS_DE_TIER.google.flex, "gemini-3.8-flash": flex38Desde } } },
      anteriores: {
        ...TARIFAS_DE_TIER_ANTERIORES,
        google: {
          ...TARIFAS_DE_TIER_ANTERIORES.google,
          flex: {
            ...TARIFAS_DE_TIER_ANTERIORES.google!.flex,
            "gemini-3.8-flash": [...antes38, { ...flex38, vigenteDesde: "2027-01-01", vigenteHasta: "2027-01-31" }, promo],
          },
        },
      },
    };
    const pro = ENRUTADOS.find((x) => x.clave === "gemini-2.5-pro")!;
    // La lista fija de días del test de arriba no cae en febrero: verde.
    for (const dia of ["2026-12-01", "2026-12-15", "2026-12-31", "2027-01-01", "2027-01-04", "2027-06-07"]) {
      expect(contrastar(LITELLM_DIC, { dia, enrutados: [pro], tablasDeTier: conPromo }).desalineados, dia).toEqual([]);
    }
    // Las fronteras sí: el 2027-02-01 es una, y ese día es rojo.
    const dias = diasFronteraDe(pro, conPromo);
    expect(dias).toEqual(["2026-12-01", "2027-01-01", "2027-02-01", "2027-03-01"]);
    const rojos = dias.filter((dia) => contrastar(LITELLM_DIC, { dia, enrutados: [pro], tablasDeTier: conPromo }).desalineados.length > 0);
    expect(rojos).toEqual(["2027-02-01"]);
    const feb = contrastar(LITELLM_DIC, { dia: "2027-02-01", enrutados: [pro], tablasDeTier: conPromo });
    expect(feb.desalineados.map(id)).toEqual(["gemini-2.5-pro/flex/entrada"]);
    expect(hayQueMirar(feb)).toBe(true);
  });

  it("⛔ gemini-4-argon: desde el 15-12, si la fila de gemini-4-carbon cambia y la suya no, ROJO; antes de ese día, no se mira", () => {
    const flexCarbon = TARIFAS_DE_TIER.google.flex!["gemini-4-carbon"]!;
    const carbonCambiada: TablasDeTier = {
      actuales: {
        ...TARIFAS_DE_TIER,
        google: { ...TARIFAS_DE_TIER.google, flex: { ...TARIFAS_DE_TIER.google.flex, "gemini-4-carbon": { ...flexCarbon, outputPer1k: flexCarbon.outputPer1k * 1.5 } } },
      },
      anteriores: TARIFAS_DE_TIER_ANTERIORES,
    };
    const dia15 = contrastar({}, { dia: "2026-12-15", tablasDeTier: carbonCambiada });
    expect(dia15.desalineados.map(id)).toEqual(["gemini-4-argon/flex/salida"]);
    expect(hayQueMirar(dia15)).toBe(true);
    expect(informeEnTexto(dia15, "fixture")).toContain("⛔ gemini-4-argon [flex] salida: nuestro $10/1M · gemini-4-carbon $15/1M");
    expect(contrastar({}, { dia: "2026-12-14", tablasDeTier: carbonCambiada }).desalineados).toEqual([]);
    // Con las tablas de verdad, verde y comprobado.
    const hoy = contrastar({}, { dia: "2026-12-15" });
    expect(hoy.desalineados).toEqual([]);
    expect(informeEnTexto(hoy, "fixture")).toContain("✓ gemini-4-argon → gemini-4-carbon desde 2026-12-15");
  });

  it("⛔ con las filas de ANTES de esta versión, ROJO desde el 1-dic: así se habría visto gemini-2.5-pro el primer lunes", () => {
    // Las filas Flex de antes (inyectables); la estándar de gemini-2.5-pro de
    // antes se reproduce enrutándolo a un destino con OTRO precio (3.5 Flash-Lite).
    const dic = contrastar(LITELLM_DIC, { dia: "2026-12-07", tablasDeTier: flexDeAntes() });
    expect(dic.desalineados.map(id).sort()).toEqual([
      "gemini-2.5-flash/flex/lectura",
      "gemini-2.5-pro/flex/entrada",
      "gemini-2.5-pro/flex/lectura",
      "gemini-2.5-pro/flex/salida",
    ]);
    expect(hayQueMirar(dic)).toBe(true);
    const texto = informeEnTexto(dic, "fixture");
    expect(texto).toContain("ENRUTADOS CON OTRO PRECIO");
    expect(texto).toContain("⛔ gemini-2.5-flash [flex] lectura: nuestro $0.03/1M · gemini-3.5-flash-lite $0.02/1M");
    const otroDestino = { ...ENRUTADOS.find((e) => e.clave === "gemini-2.5-pro")!, destino: "gemini-3.5-flash-lite" };
    const est = contrastar(LITELLM_DIC, { dia: "2026-12-07", enrutados: [otroDestino] });
    expect(est.desalineados.filter((d) => d.tramo === "estandar").map(id).sort()).toEqual([
      "gemini-2.5-pro/estandar/entrada",
      "gemini-2.5-pro/estandar/escritura",
      "gemini-2.5-pro/estandar/lectura",
      "gemini-2.5-pro/estandar/salida",
    ]);
    expect(hayQueMirar(est)).toBe(true);
  });

  it("⛔ un tramo que el destino tiene y la clave no (o al revés) también es rojo", () => {
    const sinFlex: TablasDeTier = {
      ...flexDeAntes(),
      actuales: {
        ...TARIFAS_DE_TIER,
        google: {
          ...TARIFAS_DE_TIER.google,
          flex: Object.fromEntries(Object.entries(TARIFAS_DE_TIER.google.flex!).filter(([k]) => k !== "gemini-2.5-flash")),
        },
      },
    };
    const inf = contrastar({}, { dia: "2026-12-15", tablasDeTier: sinFlex });
    const d = inf.desalineados.find((x) => x.clave === "gemini-2.5-flash")!;
    expect(d).toMatchObject({ tramo: "flex", campo: "fila", tieneLaClave: false, tieneElDestino: true });
    expect(hayQueMirar(inf)).toBe(true);
  });

  it("antes del día del enrutado no se mira nada: el 30-11 gemini-2.5-pro aún tenía su precio y no es rojo", () => {
    const nov = contrastar(LITELLM_DIC, { dia: "2026-11-30" });
    expect(nov.desalineados).toEqual([]);
    expect(nov.enrutados).toEqual([]);
    expect(fila(nov, "gemini-2.5-pro").estado).toBe("coincide");
    expect(fila(nov, "gemini-2.5-pro", "flex").estado).toBe("coincide");
    expect(fila(nov, "gemini-2.5-flash", "flex").estado).toBe("coincide");
    expect(hayQueMirar(nov)).toBe(false);
  });
});

describe("⛔ ALARMA, nunca fuente", () => {
  it("contrastar no toca el catálogo ni las tarifas de tier", () => {
    const antes = JSON.stringify([CATALOGO, TARIFAS_DE_TIER]);
    const cambiada = structuredClone(TABLA) as Record<string, Record<string, unknown>>;
    cambiada["gpt-4o-mini"]!["input_cost_per_token"] = 9e-6;
    contrastar(cambiada, { dia: DIA });
    expect(JSON.stringify([CATALOGO, TARIFAS_DE_TIER])).toBe(antes);
  });

  it("el informe dice ALARMA y no ofrece cifras para pegar en el catálogo", () => {
    const texto = informeEnTexto(contrastar(TABLA, { dia: DIA }), "fixture");
    expect(texto).toContain("ALARMA");
    expect(texto).toContain("⛔ claude-3-5-haiku [estandar] escritura");
    expect(texto).toContain("es una alarma, no una fuente");
    expect(texto).not.toMatch(/inputPer1k|línea lista|outputPer1k/);
  });

  it("el script no escribe en src/: solo en la evidencia o donde diga --salida", () => {
    const fuente = readFileSync(new URL("../scripts/contraste-catalogo.ts", import.meta.url), "utf8");
    const escrituras = [...fuente.matchAll(/writeFileSync\(([^,]+),/g)].map((m) => m[1]);
    expect(escrituras).toEqual(["d"]);
    expect(fuente).toContain('join(dirname(fileURLToPath(import.meta.url)), "..", "benchmarks", "evidencia"');
  });
});

describe("lo revisado y lo fijado", () => {
  it("cada revisión cita una URL oficial y una fecha, y apunta a una fila, tramo y campo nuestros", () => {
    for (const r of REVISADAS) {
      expect(r.fuente).toMatch(/^https:\/\/(developers\.openai\.com|platform\.claude\.com|ai\.google\.dev)\//);
      expect(r.consultado).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(r.nota.length).toBeGreaterThan(20);
      // Una revisión con `desde` se mira contra nuestra fila de ESE día (y se
      // leyó antes: es un precio anunciado). Salvo la de un ENRUTADO, que
      // corrige un cambio ya pasado y lleva su mismo `desde` (versión 2026-12-15).
      if (r.desde !== undefined) {
        expect(r.desde).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        const deUnEnrutado = ENRUTADOS.some((e) => e.clave === r.clave && e.desde === r.desde && e.fuente === r.fuente);
        expect(r.consultado < r.desde || deUnEnrutado, `${r.clave}/${r.tramo}/${r.campo}`).toBe(true);
      }
      const propias = filasPropias(r.desde ?? DIA);
      const p = propias.find((f) => f.clave === r.clave && f.tramo === r.tramo);
      expect(p?.precio[r.campo], `${r.clave}/${r.tramo}/${r.campo}`).toBeDefined();
      // Revisada = sigue siendo distinta de la nuestra; si no, sobra.
      expect(iguales(p!.precio[r.campo]!, r.suyo)).toBe(false);
    }
  });

  it("la referencia está fijada a un commit y una suma, y la evidencia del día es de ese commit", () => {
    expect(COMMIT_FIJADO).toMatch(/^[0-9a-f]{40}$/);
    expect(SHA256_FIJADO).toMatch(/^[0-9a-f]{64}$/);
    expect(urlDeLaTabla(COMMIT_FIJADO)).toBe(
      `https://raw.githubusercontent.com/BerriAI/litellm/${COMMIT_FIJADO}/model_prices_and_context_window.json`,
    );
    const evidencia = JSON.parse(
      readFileSync(new URL("../benchmarks/evidencia/contraste-catalogo-2026-09-27.json", import.meta.url), "utf8"),
    ) as { referencia: { commit: string; sha256: string }; resumen: { alarmas: number } };
    expect(evidencia.referencia.commit).toBe(COMMIT_FIJADO);
    expect(evidencia.referencia.sha256).toBe(SHA256_FIJADO);
    expect(evidencia.resumen.alarmas).toBe(0);
  });
});
