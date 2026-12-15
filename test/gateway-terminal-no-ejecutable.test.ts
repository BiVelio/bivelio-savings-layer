import { chmodSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { cajaLimpia, exigirBinCompilado, lanzar, type Caja } from "./helpers/bvsala-proceso.js";

/**
 * Un terminal que ESTÁ en el PATH pero el sistema no puede ejecutar (dañado, de
 * otra CPU). `spawn` no avisa por el evento `error`: LANZA. Desde la 1.2.9 la red
 * de seguridad recogía ese error y `bvsala claude` se quedaba colgado para
 * siempre, con el gateway abierto y sin hijo (visto el 15-12-2026).
 */
describe.skipIf(process.platform === "win32")("un terminal instalado que no se puede ejecutar", () => {
  let caja: Caja;
  beforeAll(() => exigirBinCompilado());
  beforeEach(() => {
    caja = cajaLimpia();
  });
  afterEach(() => caja.limpiar());

  async function negarse(args: string[]): Promise<void> {
    const p = lanzar(args, caja.env());
    try {
      const colgado = new Promise<never>((_, reject) => {
        setTimeout(() => reject(new Error(`colgado. stderr:\n${p.stderr()}`)), 10_000).unref();
      });
      const { code } = await Promise.race([p.salida, colgado]);
      expect(p.stderr()).toContain(`[bvsala ${args[0]}] could not launch \`${args[0]}\`: Error: spawn `);
      expect(p.stderr()).toContain("The file may be damaged or built for another CPU: reinstall it.");
      expect(p.stderr()).not.toContain("internal error caught");
      expect(p.stderr()).not.toMatch(/\n\s+at /); // sin traza de Node
      expect(code).toBe(127);
    } finally {
      p.matar();
    }
  }

  // Un enlace que se apunta a sí mismo (ELOOP): lanza igual en Linux y en macOS.
  it.each([["claude", "-p", "hola"], ["claude", "--version"], ["codex", "exec", "hola"]])(
    "⛔ %s %s: lo dice y sale con 127, no se queda colgado",
    async (...args) => {
      symlinkSync(args[0]!, join(caja.dir, "bin", args[0]!));
      await negarse(args);
    },
    20_000,
  );

  // El caso real. Solo en macOS: en Linux, execvp le pasa a /bin/sh lo que no reconoce.
  it.runIf(process.platform === "darwin")("⛔ un binario que no es de esta máquina (ENOEXEC)", async () => {
    const ruta = join(caja.dir, "bin", "claude");
    writeFileSync(ruta, Buffer.from([0xcf, 0xfa, 0xed, 0xfe, 7, 0, 0, 0, 1, 2, 3]));
    chmodSync(ruta, 0o755);
    await negarse(["claude", "-p", "hola"]);
  }, 20_000);
});
