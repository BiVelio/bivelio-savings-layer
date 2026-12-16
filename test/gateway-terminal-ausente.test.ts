import { chmodSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { cajaLimpia, exigirBinCompilado, lanzar, type Caja } from "./helpers/bvsala-proceso.js";

/**
 * GW-8 (auditoría del 15-12-2026) · si el terminal no está instalado, el
 * envoltorio se para: no lanza el nombre a secas, que en Windows el sistema busca
 * primero en la carpeta ACTUAL.
 *
 * El bin compilado corre aquí creyendo que está en Windows (solo cambia
 * `process.platform`). Con eso el PATH de la caja, que va con `:`, no es ninguna
 * carpeta para el resolutor de Windows: el terminal «no está». Pero el `spawn` de
 * este sistema SÍ lo encontraría, así que si alguien lo lanza, deja su marca. No
 * prueba qué hace Windows con el nombre a secas: prueba que ya no se le da.
 */
describe.skipIf(process.platform === "win32")("un terminal que no está instalado", () => {
  let caja: Caja;
  beforeAll(() => exigirBinCompilado());
  beforeEach(() => {
    caja = cajaLimpia();
  });
  afterEach(() => caja.limpiar());

  const windows = (): Record<string, string> => {
    const ruta = join(caja.dir, "windows.cjs");
    writeFileSync(ruta, `Object.defineProperty(process, "platform", { value: "win32" });\n`);
    return { NODE_OPTIONS: `--require ${JSON.stringify(ruta)}` };
  };
  const marca = (): string => join(caja.dir, "se-lanzo");
  const chivato = (): string => `require("node:fs").writeFileSync(${JSON.stringify(marca())}, "");`;

  it.each([["claude", "-p", "hola"], ["claude", "--version"], ["codex", "exec", "hola"]])(
    "⛔ en Windows, %s %s: lo dice, sale con 127 y no lanza nada",
    async (...args) => {
      caja.terminal(args[0]!, chivato());
      const p = lanzar(args, caja.env(windows()));
      const { code } = await p.salida;
      expect(existsSync(marca())).toBe(false);
      expect(p.stderr()).toContain(`[bvsala ${args[0]}] could not launch \`${args[0]}\`: not found. Is it installed and on the PATH?`);
      expect(code).toBe(127);
    },
  );

  it.each([["claude", "-p", "hola"], ["claude", "--version"]])("en Windows, con un claude.exe en el PATH, %s %s lo lanza", async (...args) => {
    const bin = join(caja.dir, "solo");
    mkdirSync(bin);
    writeFileSync(join(bin, "claude.exe"), `#!${process.execPath}\n${chivato()}\n`);
    chmodSync(join(bin, "claude.exe"), 0o755);
    const p = lanzar(args, { ...caja.env(windows()), PATH: bin });
    expect((await p.salida).code).toBe(0);
    expect(existsSync(marca())).toBe(true);
  });

  it("en este sistema: mismo final, y un `claude` de la carpeta actual no se ejecuta", async () => {
    const repo = join(caja.dir, "repo");
    mkdirSync(repo);
    writeFileSync(join(repo, "claude"), `#!${process.execPath}\n${chivato()}\n`);
    chmodSync(join(repo, "claude"), 0o755);
    const p = lanzar(["claude", "-p", "hola"], { ...caja.env(), PATH: join(caja.dir, "bin") }, repo);
    expect((await p.salida).code).toBe(127);
    expect(p.stderr()).toContain("Is it installed and on the PATH?");
    expect(existsSync(marca())).toBe(false);
  });
});
