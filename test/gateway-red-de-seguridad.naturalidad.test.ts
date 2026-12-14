import { EventEmitter } from "node:events";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeAll, describe, expect, it } from "vitest";

import { describirErrorSinSecretos, instalarRedDeSeguridad } from "../gateway/servidor.js";
import { cajaLimpia, exigirBinCompilado, lanzar, type Caja } from "./helpers/bvsala-proceso.js";

/**
 * 1.2.9 · LA RED DE SEGURIDAD DEL PROCESO.
 *
 * El 14-12-2026 el espía de I+D murió porque un reset de red escapó de un
 * handler async y Node cerró el proceso entero, con todas las sesiones dentro.
 * El gateway no tenía `process.on('uncaughtException')` ni
 * `'unhandledRejection'`: lo protegía un único try/catch. Aquí se demuestra con
 * el bin compilado que un error sin recoger ya no lo mata y que lo que se
 * registra no lleva secretos.
 */

describe("1.2.9 · instalarRedDeSeguridad — registra y no mata", () => {
  it("una línea por error, con su clase, sin secretos; con tope para un fallo en bucle", () => {
    const proceso = new EventEmitter();
    const lineas: string[] = [];
    instalarRedDeSeguridad(proceso as never, (l) => lineas.push(l));
    expect(proceso.listenerCount("uncaughtException")).toBe(1);
    expect(proceso.listenerCount("unhandledRejection")).toBe(1);

    proceso.emit("uncaughtException", Object.assign(new TypeError("terminated"), { code: "UND_ERR_SOCKET" }));
    proceso.emit("unhandledRejection", new Error("invalid header: Authorization: Bearer sk-ant-api03-SECRETOSECRETOSECRETO x-api-key bvk_live_ABCDEF123456"));
    proceso.emit("unhandledRejection", "una cadena suelta");
    expect(lineas).toHaveLength(3);
    expect(lineas[0]).toContain("[bvsala gateway] internal error caught (uncaughtException); the gateway keeps running.");
    expect(lineas[0]).toContain("TypeError [UND_ERR_SOCKET]: terminated");
    expect(lineas[1]).toContain("internal error caught (unhandledRejection)");
    expect(lineas[1]).not.toMatch(/SECRETO|ABCDEF123456|sk-ant|bvk_live/);
    expect(lineas[1]).toContain("[hidden]");
    expect(lineas[2]).toContain("una cadena suelta");
    // Cada una en UNA línea.
    for (const l of lineas) expect(l).not.toContain("\n");

    // Un fallo en bucle no inunda la terminal: 20 seguidas y luego una de cada 100.
    for (let i = 0; i < 500; i++) proceso.emit("uncaughtException", new Error("bucle"));
    expect(lineas.length).toBeLessThan(3 + 20 + 6);
    expect(lineas.join("\n")).toContain("from now on only one in 100 is printed");
  });

  it("describirErrorSinSecretos: nombre, código, mensaje acotado y un marco de la traza; nunca la traza entera", () => {
    const e = new RangeError(`mensaje ${"largo ".repeat(200)}`);
    const d = describirErrorSinSecretos(e);
    expect(d.startsWith("RangeError: mensaje largo")).toBe(true);
    expect(d.length).toBeLessThan(600);
    expect(d.split(" at ").length).toBeLessThanOrEqual(2);
    expect(describirErrorSinSecretos(undefined)).toBe("undefined: undefined");
    expect(describirErrorSinSecretos({ code: "EPIPE" })).toBe("object [EPIPE]: ");
    // Un token largo sin prefijo conocido también se tapa.
    expect(describirErrorSinSecretos(new Error(`token ${"A1b2".repeat(15)}`))).not.toContain("A1b2A1b2");
  });
});

describe.skipIf(process.platform === "win32")("1.2.9 · el bin compilado sobrevive a un error sin recoger", () => {
  let caja: Caja;
  beforeAll(() => exigirBinCompilado());
  afterEach(() => caja?.limpiar());

  it("⛔ un rechazo sin manejar y una excepción sin capturar DENTRO del proceso del gateway: se registran y sigue sirviendo", async () => {
    caja = cajaLimpia();
    // Un módulo precargado en el MISMO proceso del gateway: a la señal SIGUSR2
    // provoca los dos fallos que mataron al espía (y que con la 1.2.8 matan al
    // gateway: exit 1 con la traza de Node).
    const precarga = join(caja.dir, "provocar.mjs");
    writeFileSync(
      precarga,
      `process.on("SIGUSR2", () => {
         Promise.reject(Object.assign(new TypeError("terminated"), { code: "ECONNRESET", cabecera: "x-api-key: sk-ant-api03-NOSEDEBEVER0123456789" }));
         setTimeout(() => { throw new Error("read ECONNRESET with Bearer sk-ant-api03-NOSEDEBEVER0123456789"); }, 50);
       });`,
    );
    const p = lanzar(["gateway", "--port", "0"], caja.env({ NODE_OPTIONS: `--import ${pathToFileURL(precarga).href}` }));
    try {
      const m = await p.esperar(/listening on http:\/\/127\.0\.0\.1:(\d+)/);
      const puerto = Number(m[1]);
      await p.esperar(/point your terminal at it.*\n/);
      expect((await fetch(`http://127.0.0.1:${puerto}/_bvsala/v1/status`)).status).toBe(200);

      process.kill(p.hijo.pid!, "SIGUSR2");
      await p.esperar(/internal error caught \(uncaughtException\)/);
      const err = p.stderr();
      expect(err).toContain("[bvsala gateway] internal error caught (unhandledRejection); the gateway keeps running.");
      expect(err).toContain("TypeError [ECONNRESET]: terminated");
      expect(err).toContain("[bvsala gateway] internal error caught (uncaughtException); the gateway keeps running.");
      // Ni la clave del mensaje ni propiedades del error (una cabecera) llegan al registro.
      expect(p.stdout() + err).not.toMatch(/NOSEDEBEVER|sk-ant-api03/);

      // Sigue vivo y sirviendo, con el mismo pid.
      expect(p.hijo.exitCode).toBeNull();
      const estado = await fetch(`http://127.0.0.1:${puerto}/_bvsala/v1/status`);
      expect(estado.status).toBe(200);
      expect(((await estado.json()) as { gateway: string }).gateway).toBe("bvsala");
    } finally {
      p.matar();
    }
  }, 30_000);

  it("un fallo de ARRANQUE sigue saliendo con su mensaje y exit 1 (la red se pone con el gateway ya escuchando)", async () => {
    caja = cajaLimpia();
    const primero = lanzar(["gateway", "--port", "0"], caja.env());
    try {
      const m = await primero.esperar(/listening on http:\/\/127\.0\.0\.1:(\d+)/);
      const segundo = lanzar(["gateway", "--port", m[1]!], caja.env());
      const fin = await segundo.salida;
      expect(fin.code).toBe(1);
      expect(segundo.stderr()).toContain(`port ${m[1]} is already in use`);
      expect(segundo.stderr()).not.toContain("internal error caught");
    } finally {
      primero.matar();
    }
  }, 30_000);
});
