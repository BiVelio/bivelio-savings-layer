import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { afterEach, describe, expect, it, vi } from "vitest";

import { BANDERAS_DEL_GATEWAY, normalizarBanderasDelGateway } from "../gateway/banderas.js";
import { leerBandera, valorDeBandera } from "../src/util/banderas.js";
import { configDesdeEntorno } from "../src/transformador/operacion.js";
import { createSavingsLayer } from "../src/pipeline/create.js";
import { createMockProvider } from "../src/providers/mock.js";
import { LicenseError } from "../src/license/errors.js";
import { reiniciarAvisos } from "../src/util/warn-once.js";

/**
 * paquete-H2 (auditoría del 15-12-2026) · LAS BANDERAS DE SÍ O NO ENTIENDEN LO
 * QUE LA GENTE ESCRIBE, Y LO QUE NO ENTIENDEN LO DICEN.
 *
 * Hasta la 1.2.9 cada bandera se comparaba con el texto exacto «1» (o «0»):
 * `BVSALA_GATEWAY_OBSERVE_ONLY=true` dejaba las palancas actuando y
 * `BVSALA_GATEWAY_ELISION=off` no apagaba ninguna, sin una palabra. Ahora
 * 1/0, true/false, yes/no y on/off, sin distinguir mayúsculas; lo demás se
 * ignora con UN aviso que dice qué valor se ignoró y qué rige.
 */

const SI = ["1", "true", "TRUE", "True", "yes", "YES", "on", "On", " on ", "true\n"];
const NO = ["0", "false", "FALSE", "no", "No", "off", "OFF", " 0 "];
const RAROS = ["2", "sí", "enable", "enabled", "y", "n", "verdadero", "1.0", "--", "onn"];

describe("leerBandera / valorDeBandera", () => {
  it.each(SI)("%j es sí", (v) => {
    expect(leerBandera(v)).toEqual({ tipo: "si" });
    expect(valorDeBandera("X", v, false)).toEqual({ valor: true, aviso: null });
  });

  it.each(NO)("%j es no", (v) => {
    expect(leerBandera(v)).toEqual({ tipo: "no" });
    expect(valorDeBandera("X", v, true)).toEqual({ valor: false, aviso: null });
  });

  it("sin poner o vacía: rige el valor por defecto, sin aviso", () => {
    for (const v of [undefined, "", "   "]) {
      expect(valorDeBandera("X", v, true)).toEqual({ valor: true, aviso: null });
      expect(valorDeBandera("X", v, false)).toEqual({ valor: false, aviso: null });
    }
  });

  it.each(RAROS)("%j no se adivina: rige el valor por defecto, y el aviso dice qué se ignoró y qué rige", (v) => {
    const apagada = valorDeBandera("BVSALA_X", v, false);
    expect(apagada.valor).toBe(false);
    expect(apagada.aviso).toContain(`BVSALA_X=${JSON.stringify(v)}`);
    expect(apagada.aviso).toContain("ignored");
    expect(apagada.aviso).toContain("the default applies (off)");
    expect(apagada.aviso).toContain("1/0, true/false, yes/no or on/off");
    const encendida = valorDeBandera("BVSALA_X", v, true);
    expect(encendida.valor).toBe(true);
    expect(encendida.aviso).toContain("the default applies (on)");
  });

  it("un valor larguísimo no hace una línea larguísima", () => {
    const { aviso } = valorDeBandera("BVSALA_X", "x".repeat(5000), false);
    expect(aviso!.length).toBeLessThan(300);
  });
});

describe("el gateway: cada bandera, normalizada a «1»/«0» antes de que nadie la lea", () => {
  it("la lista son las nueve banderas de sí o no, cada una con su valor por defecto", () => {
    expect(Object.fromEntries(BANDERAS_DEL_GATEWAY.map((b) => [b.nombre, b.porDefecto]))).toEqual({
      BVSALA_GATEWAY_LOG: false,
      BVSALA_GATEWAY_OBSERVE_ONLY: false,
      BVSALA_GATEWAY_ELISION: true,
      BVSALA_GATEWAY_DIALES_ELISION: false,
      BVSALA_GATEWAY_COALESCE: false,
      BVSALA_GATEWAY_USAGE_INJECT: false,
      BVSALA_GATEWAY_SHADOW: false,
      BVSALA_GATEWAY_SIBLING_MODEL: false,
      BVSALA_GATEWAY_ALLOW_ANY_ORIGIN: false,
    });
  });

  it.each(BANDERAS_DEL_GATEWAY.map((b) => [b.nombre, b.porDefecto] as const))(
    "%s: sí → «1», no → «0», vacía → sin poner, rara → sin poner y UN aviso",
    (nombre, porDefecto) => {
      for (const v of SI) {
        const env: NodeJS.ProcessEnv = { [nombre]: v };
        expect(normalizarBanderasDelGateway(env), v).toEqual([]);
        expect(env[nombre], v).toBe("1");
      }
      for (const v of NO) {
        const env: NodeJS.ProcessEnv = { [nombre]: v };
        expect(normalizarBanderasDelGateway(env), v).toEqual([]);
        expect(env[nombre], v).toBe("0");
      }
      const vacia: NodeJS.ProcessEnv = { [nombre]: "" };
      expect(normalizarBanderasDelGateway(vacia)).toEqual([]);
      expect(nombre in vacia).toBe(false);
      for (const v of RAROS) {
        const env: NodeJS.ProcessEnv = { [nombre]: v };
        const avisos = normalizarBanderasDelGateway(env);
        expect(avisos, v).toHaveLength(1);
        expect(avisos[0], v).toContain(`${nombre}=${JSON.stringify(v)}`);
        expect(avisos[0], v).toContain(`the default applies (${porDefecto ? "on" : "off"})`);
        expect(nombre in env, v).toBe(false);
      }
    },
  );

  it("no toca nada más del entorno, y cada aviso sale una vez por bandera", () => {
    const env: NodeJS.ProcessEnv = {
      BVSALA_GATEWAY_OBSERVE_ONLY: "si",
      BVSALA_GATEWAY_COALESCE: "quizás",
      BVSALA_GATEWAY_EFFORT: "low",
      BVSALA_GATEWAY_UPSTREAM: "openai",
      PATH: "/bin",
    };
    const avisos = normalizarBanderasDelGateway(env);
    expect(avisos).toHaveLength(2);
    expect(env).toEqual({ BVSALA_GATEWAY_EFFORT: "low", BVSALA_GATEWAY_UPSTREAM: "openai", PATH: "/bin" });
    // Una segunda pasada ya no tiene nada que decir.
    expect(normalizarBanderasDelGateway(env)).toEqual([]);
  });

  it("⛔ ninguna comparación con «1»/«0» del gateway lee una bandera que no esté en la lista", () => {
    // Si alguien añade mañana `process.env.BVSALA_GATEWAY_NUEVA === "1"` sin
    // meterla en BANDERAS_DEL_GATEWAY, `=true` volvería a leerse «no» en silencio.
    const dir = fileURLToPath(new URL("../gateway/", import.meta.url));
    const nombres = new Set(BANDERAS_DEL_GATEWAY.map((b) => b.nombre));
    const sueltas: string[] = [];
    for (const f of readdirSync(dir).filter((n) => n.endsWith(".ts"))) {
      const fuente = readFileSync(`${dir}${f}`, "utf8");
      for (const m of fuente.matchAll(/\b(BVSALA_[A-Z_]+)\s*[!=]==\s*"[01]"/g)) {
        if (!nombres.has(m[1]!)) sueltas.push(`${f}: ${m[0]}`);
      }
    }
    expect(sueltas).toEqual([]);
  });
});

describe("el SDK", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    reiniciarAvisos();
  });

  it("BVSALA_TRANSFORMADOR: yes/no y on/off por igual; un valor raro apaga y lo dice", () => {
    for (const v of ["yes", "TRUE", "1", "on"]) {
      expect(configDesdeEntorno({ BVSALA_TRANSFORMADOR: v, BVSALA_TRANSFORMADOR_VERSION: "v1" }).config.encendido, v).toBe(true);
    }
    for (const v of ["no", "False", "0", "off", ""]) {
      const r = configDesdeEntorno({ BVSALA_TRANSFORMADOR: v, BVSALA_TRANSFORMADOR_VERSION: "v1" });
      expect(r.config.encendido, v).toBe(false);
      expect(r.avisos, v).toEqual([]);
    }
    const raro = configDesdeEntorno({ BVSALA_TRANSFORMADOR: "encendido", BVSALA_TRANSFORMADOR_VERSION: "v1" });
    expect(raro.config.encendido).toBe(false);
    expect(raro.avisos).toHaveLength(1);
    expect(raro.avisos[0]).toContain('BVSALA_TRANSFORMADOR="encendido"');
    expect(raro.avisos[0]).toContain("the default applies (off)");
  });

  // Sin clave el SDK es comunitario y funciona igual: la puerta de desarrollo
  // solo cambia algo ante una licencia que no vale. Aquí, una caducada.
  const pedir = async () => {
    const caducada = { isEntitled: () => false, isActive: () => false, status: () => "expired" as const };
    const layer = createSavingsLayer({ provider: createMockProvider(), licenseGate: caducada } as never);
    return layer.generate({ model: "gpt-4o-mini", messages: [{ role: "user", content: "hola" }] });
  };

  it("sin la variable, la licencia caducada corta (la prueba de que la de abajo abre algo)", async () => {
    vi.stubEnv("BVSALA_DEV_OPEN", "");
    await expect(pedir()).rejects.toBeInstanceOf(LicenseError);
  });

  it("BVSALA_DEV_OPEN=true abre como =1 (desde el fuente)", async () => {
    vi.stubEnv("BVSALA_DEV_OPEN", "true");
    await expect(pedir()).resolves.toBeDefined();
  });

  it("BVSALA_DEV_OPEN con un valor raro no abre nada, y lo dice UNA vez", async () => {
    vi.stubEnv("BVSALA_DEV_OPEN", "please");
    const avisos = vi.spyOn(console, "warn").mockImplementation(() => {});
    await expect(pedir()).rejects.toBeInstanceOf(LicenseError);
    await expect(pedir()).rejects.toBeInstanceOf(LicenseError);
    const lineas = avisos.mock.calls.map((c) => String(c[0])).filter((l) => l.includes("BVSALA_DEV_OPEN"));
    expect(lineas).toEqual([
      '[bvsala] BVSALA_DEV_OPEN="please" is not a value this flag understands, so it is ignored and the default applies (off). Use 1/0, true/false, yes/no or on/off.',
    ]);
  });
});
