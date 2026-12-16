import { describe, it, expect } from "vitest";

import { agregarAsientos, type FilaAsiento } from "./asientos";
import { VERSION_MINIMA_REFERENCIA } from "../metering/version";
import {
  DIA_MS,
  VERSION_CAMBIOS_ROMPIENTES,
  anteriorA05,
  decidirAvisoBruto,
  decidirAvisoReferencia,
  decidirAvisoVersion,
  estadoVersion,
  pideGuiaMigrar05,
  type AsientoVisto,
} from "./aviso-version";

/**
 * El aviso se decide por DINERO y la versión solo explica. Los dos errores que
 * se prueban son opuestos: gritar sobre un 0.4.16 que mide (falso positivo, al
 * lado de un titular con ahorro > 0) y bendecir como «al día» a un proceso sin
 * palanca (SDK, CI, org sin feature) que lleva una semana a 0 €.
 */
const AHORA = Date.parse("2026-09-07T12:00:00Z");
const hace = (dias: number) => new Date(AHORA - dias * DIA_MS).toISOString();
const MINIMA = "0.4.16";

function asiento(p: Partial<AsientoVisto> = {}): AsientoVisto {
  return {
    seatId: "m-" + "a".repeat(32),
    isCi: false,
    surface: "gateway",
    versionMin: "gateway/0.4.17",
    versionMax: "gateway/0.4.17",
    sinVersion7d: false,
    lastSeenAt: hace(1),
    ahorroMedido7dUsd: 0,
    ahorroReferencia7dUsd: 0,
    conDatos7d: true,
    ...p,
  };
}

describe("decidirAvisoVersion — decide el dinero, explica la versión", () => {
  it("sin asientos: null", () => {
    expect(decidirAvisoVersion([], AHORA, MINIMA)).toBeNull();
  });

  it("todo produce dinero: null aunque la versión sea vieja o no se declare (jamás un falso positivo sobre un 0.4.16 que mide)", () => {
    expect(
      decidirAvisoVersion(
        [asiento({ versionMin: "gateway/0.4.15", versionMax: "gateway/0.4.15", ahorroMedido7dUsd: 0.01 })],
        AHORA,
        MINIMA,
      ),
    ).toBeNull();
    expect(
      decidirAvisoVersion(
        [asiento({ surface: null, versionMin: null, versionMax: null, sinVersion7d: true, ahorroMedido7dUsd: 3 })],
        AHORA,
        MINIMA,
      ),
    ).toBeNull();
  });

  it("versión anterior a la mínima y 0 €: desactualizada («esta versión no lleva la palanca»)", () => {
    const a = decidirAvisoVersion([asiento({ versionMin: "gateway/0.4.15", versionMax: "gateway/0.4.15" })], AHORA, MINIMA);
    expect(a).toEqual({ tipo: "gatewaySinAhorro", activas: 1, desactualizadas: 1, sinDeclarar: 0, sinPalanca: 0, minima: MINIMA, migrar05: true });
  });

  it("sin declarar (gateway anterior al canal) y 0 €: sinDeclarar, sin afirmar nada de la versión", () => {
    const a = decidirAvisoVersion([asiento({ surface: null, versionMin: null, versionMax: null, sinVersion7d: true })], AHORA, MINIMA);
    expect(a).toMatchObject({ desactualizadas: 0, sinDeclarar: 1, sinPalanca: 0 });
  });

  it("sinVersion7d con versión presente (réplica vieja al lado de una nueva) → sinDeclarar, no al día", () => {
    const a = decidirAvisoVersion([asiento({ sinVersion7d: true })], AHORA, MINIMA);
    expect(a).toMatchObject({ desactualizadas: 0, sinDeclarar: 1, sinPalanca: 0 });
  });

  it("≥ mínima y 0 €: sinPalanca; 0.10.0 cuenta como al día (orden numérico, no de cadenas)", () => {
    const a = decidirAvisoVersion(
      [asiento({ versionMin: "gateway/0.10.0", versionMax: "gateway/0.10.0" }), asiento({ seatId: "m-b" })],
      AHORA,
      MINIMA,
    );
    expect(a).toMatchObject({ activas: 2, desactualizadas: 0, sinDeclarar: 0, sinPalanca: 2 });
  });

  it("la mínima del asiento decide con versionMin: min < mínima ≤ max es desactualizada", () => {
    const a = decidirAvisoVersion([asiento({ versionMin: "gateway/0.4.15", versionMax: "gateway/0.4.17" })], AHORA, MINIMA);
    expect(a).toMatchObject({ desactualizadas: 1 });
  });

  it("un SDK no tiene palanca de tarifa: se ignora aunque lleve 0 €", () => {
    expect(decidirAvisoVersion([asiento({ surface: "sdk", versionMin: "sdk/0.4.15", versionMax: "sdk/0.4.15" })], AHORA, MINIMA)).toBeNull();
  });

  it("los asientos de CI se ignoran (cada job es un asiento nuevo)", () => {
    expect(decidirAvisoVersion([asiento({ isCi: true, versionMin: "gateway/0.4.15", versionMax: "gateway/0.4.15" })], AHORA, MINIMA)).toBeNull();
  });

  it("solo cuentan los vistos en los últimos 7 días; fechas inválidas o futuras quedan fuera", () => {
    expect(decidirAvisoVersion([asiento({ lastSeenAt: hace(8) })], AHORA, MINIMA)).toBeNull();
    expect(decidirAvisoVersion([asiento({ lastSeenAt: "no es una fecha" })], AHORA, MINIMA)).toBeNull();
    expect(decidirAvisoVersion([asiento({ lastSeenAt: hace(-1) })], AHORA, MINIMA)).toBeNull();
    expect(decidirAvisoVersion([asiento({ lastSeenAt: hace(7) })], AHORA, MINIMA)).not.toBeNull();
  });

  it("un ahorro NaN o negativo cae del lado que avisa", () => {
    expect(decidirAvisoVersion([asiento({ ahorroMedido7dUsd: Number.NaN })], AHORA, MINIMA)).toMatchObject({ sinPalanca: 1 });
    expect(decidirAvisoVersion([asiento({ ahorroMedido7dUsd: -0.5 })], AHORA, MINIMA)).toMatchObject({ sinPalanca: 1 });
  });

  it("activas cuenta también las que producen; los tres motivos se reparten sin solaparse", () => {
    const a = decidirAvisoVersion(
      [
        asiento({ seatId: "m-1", ahorroMedido7dUsd: 2 }),
        asiento({ seatId: "m-2", versionMin: "gateway/0.4.15", versionMax: "gateway/0.4.15" }),
        asiento({ seatId: "m-3", surface: null, versionMin: null, versionMax: null, sinVersion7d: true }),
        asiento({ seatId: "m-4" }),
        asiento({ seatId: "m-5", isCi: true }),
        asiento({ seatId: "m-6", surface: "sdk", versionMin: "sdk/0.4.17", versionMax: "sdk/0.4.17" }),
      ],
      AHORA,
      MINIMA,
    );
    expect(a).toEqual({ tipo: "gatewaySinAhorro", activas: 4, desactualizadas: 1, sinDeclarar: 1, sinPalanca: 1, minima: MINIMA, migrar05: true });
  });

  it("por defecto usa VERSION_MINIMA_PALANCA_TARIFA (la del espejo)", () => {
    expect(decidirAvisoVersion([asiento({ versionMin: "gateway/0.0.1", versionMax: "gateway/0.0.1" })], AHORA)).toMatchObject({ desactualizadas: 1 });
    expect(decidirAvisoVersion([asiento({ versionMin: "gateway/9999.0.0", versionMax: "gateway/9999.0.0" })], AHORA)).toMatchObject({ sinPalanca: 1 });
  });
});

describe("estadoVersion — el chip de la tarjeta, sin decir nada del dinero", () => {
  it("alDia / desactualizada según versionMin frente a la mínima", () => {
    expect(estadoVersion({ versionMin: "gateway/0.4.16", sinVersion7d: false }, MINIMA)).toBe("alDia");
    expect(estadoVersion({ versionMin: "gateway/0.10.0", sinVersion7d: false }, MINIMA)).toBe("alDia");
    expect(estadoVersion({ versionMin: "gateway/0.4.15", sinVersion7d: false }, MINIMA)).toBe("desactualizada");
  });

  it("desconocida si no hay versión, si algún registro de 7 días vino sin ella, o si lo guardado no casa", () => {
    expect(estadoVersion({ versionMin: null, sinVersion7d: false }, MINIMA)).toBe("desconocida");
    expect(estadoVersion({ versionMin: "gateway/0.4.17", sinVersion7d: true }, MINIMA)).toBe("desconocida");
    expect(estadoVersion({ versionMin: "basura", sinVersion7d: false }, MINIMA)).toBe("desconocida");
  });
});

describe("decidirAvisoVersion · el falso positivo del día de la migración", () => {
  it("un asiento SIN datos en 7 días (filas anteriores a 0024) no enciende el banner aunque su ahorro sea 0", () => {
    expect(decidirAvisoVersion([asiento({ conDatos7d: false, ahorroMedido7dUsd: 0 })], AHORA, MINIMA)).toBeNull();
  });

  it("con datos y 0 € sigue avisando — la verja solo excluye lo que no tiene medida", () => {
    expect(decidirAvisoVersion([asiento({ conDatos7d: true, ahorroMedido7dUsd: 0 })], AHORA, MINIMA)).not.toBeNull();
  });
});

/**
 * 0031 · Un gateway al día cuyo ahorro de la semana son repeticiones medidas por
 * referencia NO es un gateway con «0 € medidos»: con COMISIONAR_REFERENCIA,
 * `agregarAsientos` las suma a ahorroMedido7dUsd y el aviso no salta. La
 * decisión sigue siendo la misma (`> 0`); lo que cambia es lo que llega.
 */
describe("decidirAvisoVersion · el ahorro medido por referencia también es dinero (0031)", () => {
  it("gateway ≥ mínima, con datos de 7 días y ahorro SOLO por referencia: null", () => {
    const soloReferencia: FilaAsiento = {
      seatId: "m-ref",
      isCi: false,
      day: new Date(AHORA - DIA_MS).toISOString().slice(0, 10),
      lastSeenAt: hace(1),
      versionMin: "gateway/0.4.17",
      versionMax: "gateway/0.4.17",
      requestsSinVersion: 0,
      measuredBaselineCost: 0,
      measuredActualCost: 0,
      referenceBaselineCost: 0.03,
      referenceActualCost: 0,
    };
    const [con] = agregarAsientos([soloReferencia], AHORA, { incluirReferencia: true });
    expect(con!.conDatos7d).toBe(true);
    expect(decidirAvisoVersion([con!], AHORA, MINIMA)).toBeNull();
    // Y sin el interruptor, el mismo asiento sí avisa: la regla es la del cobro.
    const [sin] = agregarAsientos([soloReferencia], AHORA, { incluirReferencia: false });
    expect(decidirAvisoVersion([sin!], AHORA, MINIMA)).toMatchObject({ sinPalanca: 1 });
  });

  it("con el campo ya agregado: ahorro por referencia > 0 y medido 0 → el aviso lo decide ahorroMedido7dUsd", () => {
    expect(decidirAvisoVersion([asiento({ ahorroMedido7dUsd: 0.03, ahorroReferencia7dUsd: 0.03 })], AHORA, MINIMA)).toBeNull();
  });
});

/**
 * El aviso de la referencia: un SDK por debajo de VERSION_MINIMA_REFERENCIA
 * (0.4.35) ve sus repeticiones entrar como estimated. Decide la VERSIÓN, con la
 * misma verja que el ingest; el gateway y «sin versión» no avisan.
 */
describe("decidirAvisoReferencia — un SDK por debajo de la mínima de la referencia", () => {
  const sdk = (v: string | null, p: Partial<AsientoVisto> = {}) =>
    asiento({ surface: v ? "sdk" : null, versionMin: v, versionMax: v, ...p });

  it("usa la mínima del espejo del ingest (0.4.35), sin copia propia", () => {
    expect(VERSION_MINIMA_REFERENCIA).toBe("0.4.35");
    expect(decidirAvisoReferencia([sdk("sdk/0.4.28")], AHORA)?.minima).toBe(VERSION_MINIMA_REFERENCIA);
  });

  it("sdk/0.4.28 → aviso, con la versión más antigua para el texto", () => {
    expect(decidirAvisoReferencia([sdk("sdk/0.4.28"), sdk("sdk/0.4.26", { seatId: "otra" })], AHORA)).toEqual({
      tipo: "sdkSinReferencia",
      desactualizadas: 2,
      versionMasAntigua: "sdk/0.4.26",
      minima: "0.4.35",
      migrar05: true,
    });
  });

  it("sdk/0.4.29 y sdk/0.4.30 → aviso: repetían la negativa escrita como texto (#384, en la 0.4.31)", () => {
    for (const v of ["sdk/0.4.29", "sdk/0.4.30"]) {
      expect(decidirAvisoReferencia([sdk(v)], AHORA), v).toMatchObject({ desactualizadas: 1, minima: "0.4.35" });
    }
  });

  it("sdk/0.4.31 → aviso: repetía el content_filter de Gemini, las negativas que #384 no veía y los temas sensibles (en la 0.4.32)", () => {
    expect(decidirAvisoReferencia([sdk("sdk/0.4.31")], AHORA)).toMatchObject({ desactualizadas: 1, minima: "0.4.35" });
  });

  it("sdk/0.4.32 → aviso: repetía las negativas parciales y la carencia tras una disculpa (#422, en la 0.4.33)", () => {
    expect(decidirAvisoReferencia([sdk("sdk/0.4.32")], AHORA)).toMatchObject({ desactualizadas: 1, minima: "0.4.35" });
  });

  it("sdk/0.4.33 y sdk/0.4.34 → aviso: repetían la negativa escrita dentro de una salida estructurada (#431, en la 0.4.35)", () => {
    for (const v of ["sdk/0.4.33", "sdk/0.4.34"]) {
      expect(decidirAvisoReferencia([sdk(v)], AHORA), v).toMatchObject({ desactualizadas: 1, minima: "0.4.35" });
    }
  });

  it("sdk/0.4.35 y posteriores → sin aviso (0.10.0 por orden numérico)", () => {
    for (const v of ["sdk/0.4.35", "sdk/0.4.36", "sdk/0.10.0", "sdk/1.0.0"]) {
      expect(decidirAvisoReferencia([sdk(v)], AHORA), v).toBeNull();
    }
  });

  it("una preliminar de la mínima (sdk/0.4.35-rc.1) avisa: el ingest también la degrada", () => {
    expect(decidirAvisoReferencia([sdk("sdk/0.4.35-rc.1")], AHORA)?.desactualizadas).toBe(1);
  });

  it("gateway → sin aviso, a cualquier versión (no emite referencias comisionables)", () => {
    for (const v of ["gateway/0.4.16", "gateway/0.4.28", "gateway/0.4.35"]) {
      expect(decidirAvisoReferencia([asiento({ surface: "gateway", versionMin: v, versionMax: v })], AHORA), v).toBeNull();
    }
  });

  it("un asiento que mezcla gateway (la menor) y SDK (la mayor) no se atribuye: sin aviso", () => {
    expect(
      decidirAvisoReferencia([asiento({ surface: "sdk", versionMin: "gateway/0.4.20", versionMax: "sdk/0.4.28" })], AHORA),
    ).toBeNull();
  });

  it("sin versión → sin aviso: nunca declaró, o algún registro de 7 días vino sin ella", () => {
    expect(decidirAvisoReferencia([sdk(null)], AHORA)).toBeNull();
    expect(decidirAvisoReferencia([sdk("sdk/0.4.28", { sinVersion7d: true })], AHORA)).toBeNull();
    expect(decidirAvisoReferencia([sdk("basura")], AHORA)).toBeNull();
  });

  it("CI y asientos no vistos en 7 días (o con fecha futura o inválida) no cuentan", () => {
    expect(decidirAvisoReferencia([sdk("sdk/0.4.28", { isCi: true })], AHORA)).toBeNull();
    expect(decidirAvisoReferencia([sdk("sdk/0.4.28", { lastSeenAt: hace(8) })], AHORA)).toBeNull();
    expect(decidirAvisoReferencia([sdk("sdk/0.4.28", { lastSeenAt: hace(-1) })], AHORA)).toBeNull();
    expect(decidirAvisoReferencia([sdk("sdk/0.4.28", { lastSeenAt: "nunca" })], AHORA)).toBeNull();
  });

  it("decide la versión, no el dinero: un SDK 0.4.28 con ahorro medido también avisa", () => {
    expect(decidirAvisoReferencia([sdk("sdk/0.4.28", { ahorroMedido7dUsd: 5 })], AHORA)?.desactualizadas).toBe(1);
  });

  it("con los dos avisos a la vez, ninguno pisa al otro", () => {
    const gatewayViejoSinEuro = asiento({ seatId: "gw", versionMin: "gateway/0.4.15", versionMax: "gateway/0.4.15" });
    const sdkViejo = sdk("sdk/0.4.28", { seatId: "sdk" });
    const sdkAlDia = sdk("sdk/0.4.35", { seatId: "sdk-nuevo" });
    const todos = [gatewayViejoSinEuro, sdkViejo, sdkAlDia];

    const tarifa = decidirAvisoVersion(todos, AHORA, MINIMA);
    const referencia = decidirAvisoReferencia(todos, AHORA);
    // El de tarifa ve solo el gateway, igual que sin los SDK.
    expect(tarifa).toEqual(decidirAvisoVersion([gatewayViejoSinEuro], AHORA, MINIMA));
    expect(tarifa).toMatchObject({ tipo: "gatewaySinAhorro", activas: 1, desactualizadas: 1 });
    // El de referencia ve solo el SDK viejo, igual que sin el gateway.
    expect(referencia).toEqual(decidirAvisoReferencia([sdkViejo], AHORA));
    expect(referencia).toMatchObject({ tipo: "sdkSinReferencia", desactualizadas: 1 });
  });
});

/**
 * El ahorro EN BRUTO (2026-10-03): un gateway anterior a la 0.5.1 acredita la
 * prima de la rebaja de TTL sin restar los fallos de caché que provoca. El
 * panel lo etiqueta mientras haya máquinas así CON ahorro medido.
 */
describe("decidirAvisoBruto — un gateway que aún no resta los fallos de caché", () => {
  const conAhorro = (v: string | null, p: Partial<AsientoVisto> = {}) =>
    asiento({ versionMin: v, versionMax: v, surface: v ? "gateway" : null, ahorroMedido7dUsd: 12.5, ...p });

  it("sin asientos, o sin ahorro medido: null (sin dinero no hay bruto que etiquetar)", () => {
    expect(decidirAvisoBruto([], AHORA)).toBeNull();
    expect(decidirAvisoBruto([conAhorro("gateway/0.5.0", { ahorroMedido7dUsd: 0 })], AHORA)).toBeNull();
  });

  it("gateway/0.5.0 con ahorro medido → aviso, con la mínima del neto", () => {
    expect(decidirAvisoBruto([conAhorro("gateway/0.5.0"), conAhorro("gateway/0.4.36", { seatId: "otra" })], AHORA)).toEqual({
      tipo: "gatewayAhorroBruto",
      maquinas: 2,
      sinDeclarar: 0,
      minima: "0.5.1",
      // La gateway/0.4.36 es anterior a la 0.5: la nota de la guía sale.
      migrar05: true,
    });
  });

  it("gateway/0.5.1 y posteriores → sin aviso: ya informan el neto", () => {
    for (const v of ["gateway/0.5.1", "gateway/0.5.2", "gateway/0.10.0", "gateway/1.0.0"]) {
      expect(decidirAvisoBruto([conAhorro(v)], AHORA), v).toBeNull();
    }
  });

  it("sin versión declarada pero con ahorro → se etiqueta: no se puede afirmar que sea neto", () => {
    expect(decidirAvisoBruto([conAhorro(null)], AHORA)).toMatchObject({ maquinas: 1, sinDeclarar: 1 });
    expect(decidirAvisoBruto([conAhorro("gateway/0.5.1", { sinVersion7d: true })], AHORA)).toMatchObject({ maquinas: 1, sinDeclarar: 1 });
  });

  it("un SDK, un asiento de CI o uno no visto en 7 días no entran", () => {
    expect(decidirAvisoBruto([conAhorro("sdk/0.4.36", { surface: "sdk" })], AHORA)).toBeNull();
    expect(decidirAvisoBruto([conAhorro("gateway/0.5.0", { isCi: true })], AHORA)).toBeNull();
    expect(decidirAvisoBruto([conAhorro("gateway/0.5.0", { lastSeenAt: hace(9) })], AHORA)).toBeNull();
  });

  it("mezcla: solo cuentan las que siguen en bruto", () => {
    const aviso = decidirAvisoBruto(
      [conAhorro("gateway/0.5.1"), conAhorro("gateway/0.5.0", { seatId: "vieja" }), conAhorro("gateway/0.5.0", { seatId: "sin", ahorroMedido7dUsd: 0 })],
      AHORA,
    );
    expect(aviso).toMatchObject({ maquinas: 1, sinDeclarar: 0 });
  });
});

/**
 * LA NOTA DE LA GUÍA DE MIGRACIÓN, SOLO CUANDO TOCA (16-12-2026). Con el paquete
 * en la 1.2, «¿Actualizas desde una versión anterior a la 0.5?» en cada aviso
 * distraía. Sale solo si alguna máquina DEL AVISO declara una versión anterior
 * a la 0.5.0; sin versión no se afirma nada.
 */
describe("pideGuiaMigrar05 — ¿alguna máquina declara una versión anterior a la 0.5.0?", () => {
  const v = (versionMin: string | null) => ({ versionMin });

  it("la frontera es la 0.5.0, la de los cambios rompientes", () => {
    expect(VERSION_CAMBIOS_ROMPIENTES).toBe("0.5.0");
  });

  it("ninguna anterior a la 0.5 → sin nota (0.10.0 y 1.2.11 por orden numérico, no de cadenas)", () => {
    expect(pideGuiaMigrar05([])).toBe(false);
    expect(pideGuiaMigrar05([v("gateway/0.5.0"), v("sdk/0.5.1"), v("gateway/0.10.0"), v("sdk/1.2.11")])).toBe(false);
  });

  it("una gateway/0.4.x → nota, aunque las demás estén al día", () => {
    expect(pideGuiaMigrar05([v("gateway/1.2.11"), v("gateway/0.4.36")])).toBe(true);
    expect(anteriorA05("gateway/0.4.16")).toBe(true);
  });

  it("una sdk/0.4.x → nota", () => {
    expect(pideGuiaMigrar05([v("sdk/0.4.35")])).toBe(true);
    expect(anteriorA05("sdk/0.0.1")).toBe(true);
  });

  it("sin versión, o con una que no casa → sin nota: no se puede mostrar que sea anterior a la 0.5", () => {
    expect(pideGuiaMigrar05([v(null)])).toBe(false);
    expect(pideGuiaMigrar05([v("basura"), v(""), v("gateway/0.4"), v("cli/0.4.20")])).toBe(false);
    expect(anteriorA05(undefined)).toBe(false);
  });

  it("exactamente la 0.5.0 → sin nota: ya cruzó los cambios rompientes", () => {
    for (const ver of ["gateway/0.5.0", "sdk/0.5.0", "0.5.0"]) expect(anteriorA05(ver), ver).toBe(false);
  });

  it("una preliminar de la 0.5.0 (rc, beta) → sin nota: la 0.5.0-rc.1 (#434) ya traía los cambios rompientes", () => {
    for (const ver of ["gateway/0.5.0-rc.1", "sdk/0.5.0-beta", "sdk/0.5.0-beta.2"]) expect(anteriorA05(ver), ver).toBe(false);
    // Una preliminar ANTERIOR a la 0.5.0 sí es de antes de la ruptura.
    expect(anteriorA05("sdk/0.4.35-rc.1")).toBe(true);
  });

  it("el prefijo no cuenta: una versión sin él (el canal no la sella nunca) se compara igual que en estadoVersion", () => {
    expect(anteriorA05("0.4.20")).toBe(true);
    expect(anteriorA05("1.2.11")).toBe(false);
  });
});

describe("la nota de la guía en cada aviso: solo las máquinas de ese aviso", () => {
  it("aviso de tarifa: una desactualizada (siempre anterior a la 0.5 con la mínima 0.4.16) → nota", () => {
    expect(decidirAvisoVersion([asiento({ versionMin: "gateway/0.4.15", versionMax: "gateway/0.4.15" })], AHORA, MINIMA)?.migrar05).toBe(true);
  });

  it("aviso de tarifa: una sin declarar SIN versión → aviso, pero sin nota", () => {
    const a = decidirAvisoVersion([asiento({ surface: null, versionMin: null, versionMax: null, sinVersion7d: true })], AHORA, MINIMA);
    expect(a).toMatchObject({ sinDeclarar: 1, migrar05: false });
  });

  it("aviso de tarifa: una sin declarar que SÍ declara una 0.4 (réplica vieja al lado) → nota; con una 1.2, no", () => {
    expect(decidirAvisoVersion([asiento({ sinVersion7d: true })], AHORA, MINIMA)).toMatchObject({ sinDeclarar: 1, migrar05: true });
    expect(
      decidirAvisoVersion([asiento({ versionMin: "gateway/1.2.11", versionMax: "gateway/1.2.11", sinVersion7d: true })], AHORA, MINIMA),
    ).toMatchObject({ sinDeclarar: 1, migrar05: false });
  });

  it("aviso de tarifa: las «al día» sin ahorro no encienden la nota, ni siquiera una 0.4 (el aviso no les pide actualizar)", () => {
    expect(decidirAvisoVersion([asiento({ versionMin: "gateway/0.4.17", versionMax: "gateway/0.4.17" })], AHORA, MINIMA)).toMatchObject({
      sinPalanca: 1,
      migrar05: false,
    });
    expect(decidirAvisoVersion([asiento({ versionMin: "gateway/1.2.11", versionMax: "gateway/1.2.11" })], AHORA, MINIMA)).toMatchObject({
      sinPalanca: 1,
      migrar05: false,
    });
  });

  it("aviso de tarifa: una 0.4 que mide dinero no está en el aviso y no enciende su nota", () => {
    const a = decidirAvisoVersion(
      [
        asiento({ seatId: "vieja-que-ahorra", versionMin: "gateway/0.4.15", versionMax: "gateway/0.4.15", ahorroMedido7dUsd: 4 }),
        asiento({ seatId: "nueva-sin-ahorro", versionMin: "gateway/1.2.11", versionMax: "gateway/1.2.11" }),
      ],
      AHORA,
      MINIMA,
    );
    expect(a).toMatchObject({ activas: 2, desactualizadas: 0, sinPalanca: 1, migrar05: false });
  });

  it("aviso de bruto: una gateway/0.5.0 que aún informa el bruto → aviso, pero sin nota (ya está en la 0.5)", () => {
    const a = decidirAvisoBruto([asiento({ versionMin: "gateway/0.5.0", versionMax: "gateway/0.5.0", ahorroMedido7dUsd: 3 })], AHORA);
    expect(a).toMatchObject({ maquinas: 1, migrar05: false });
  });

  it("aviso de bruto: una gateway/0.4.x con ahorro → nota; sin versión → aviso sin nota", () => {
    expect(decidirAvisoBruto([asiento({ versionMin: "gateway/0.4.36", versionMax: "gateway/0.4.36", ahorroMedido7dUsd: 3 })], AHORA)?.migrar05).toBe(true);
    expect(
      decidirAvisoBruto([asiento({ surface: null, versionMin: null, versionMax: null, sinVersion7d: true, ahorroMedido7dUsd: 3 })], AHORA),
    ).toMatchObject({ maquinas: 1, sinDeclarar: 1, migrar05: false });
  });

  it("aviso de bruto: un SDK 0.4 al lado no es una máquina de este aviso y no enciende su nota", () => {
    const a = decidirAvisoBruto(
      [
        asiento({ seatId: "gw", versionMin: "gateway/0.5.0", versionMax: "gateway/0.5.0", ahorroMedido7dUsd: 3 }),
        asiento({ seatId: "sdk", surface: "sdk", versionMin: "sdk/0.4.28", versionMax: "sdk/0.4.28", ahorroMedido7dUsd: 3 }),
      ],
      AHORA,
    );
    expect(a).toMatchObject({ maquinas: 1, migrar05: false });
  });

  it("aviso de referencia: un SDK por debajo de la 0.4.35 es siempre anterior a la 0.5 → nota", () => {
    for (const ver of ["sdk/0.4.28", "sdk/0.4.34", "sdk/0.4.35-rc.1"]) {
      expect(decidirAvisoReferencia([asiento({ surface: "sdk", versionMin: ver, versionMax: ver })], AHORA)?.migrar05, ver).toBe(true);
    }
  });
});
