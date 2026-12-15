import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeAll, describe, expect, it } from "vitest";

import { doctor } from "../gateway/doctor.js";
import { VARIABLE_CALLAR_AVISO_DE_NODE, avisoDeNode } from "../gateway/node-sin-arreglo.js";
import { BV_SALA_VERSION } from "../src/index.js";
import { BIN, RAIZ, cajaLimpia, exigirBinCompilado, lanzar, type Caja } from "./helpers/bvsala-proceso.js";

/**
 * SUM-02 (auditoría del 15-12-2026) · UN NODE SIN EL ARREGLO DE LA AUTORIDAD DE
 * CERTIFICACIÓN COMPROMETIDA SE DICE, Y NO ROMPE NADA.
 *
 * Los números son los de nodejs.org (blog de seguridad del 21-10-2026): 22.23.4,
 * 24.22.1 y 26.12.1 llevan el arreglo; la 20 no lo tendrá. La versión siempre va
 * INYECTADA: ningún caso depende del Node que ejecute la suite.
 */

const RIESGO = /lacks the October 2026 fix for a compromised certificate authority: someone on your network could pose as your AI provider/;
const SIN_ARREGLOS = /no longer gets security fixes/;

describe("avisoDeNode: decide el número de versión", () => {
  it.each([
    ["20.20.2", "Node 20 no longer gets security fixes: install the latest Node 24 (24.22.1 or newer) or the latest Node 26 (26.12.1 or newer)."],
    ["20.19.0", "Node 20 no longer gets security fixes: install the latest Node 24 (24.22.1 or newer) or the latest Node 26 (26.12.1 or newer)."],
    ["22.23.3", "Install the latest Node 22 (22.23.4 or newer)."],
    ["22.9.9", "Install the latest Node 22 (22.23.4 or newer)."],
    ["24.22.0", "Install the latest Node 24 (24.22.1 or newer)."],
    ["26.12.0", "Install the latest Node 26 (26.12.1 or newer)."],
  ])("⛔ %s es vulnerable: dice el riesgo y qué instalar", (version, instalar) => {
    const aviso = avisoDeNode(version, {});
    expect(aviso).toMatch(RIESGO);
    expect(aviso).toContain(`Node ${version} `);
    expect(aviso).toContain(instalar);
    expect(aviso).toContain(`${VARIABLE_CALLAR_AVISO_DE_NODE}=1 hides this notice.`);
    expect(aviso).not.toContain("\n");
  });

  it.each(["22.23.4", "22.24.0", "24.22.1", "24.24.0", "26.12.1", "26.15.0", "27.0.0-alpha.0.3.0", "28.0.0"])(
    "⛔ %s lleva el arreglo: ni una palabra",
    (version) => expect(avisoDeNode(version, {})).toBeNull(),
  );

  it.each(["18.20.8", "21.7.3", "23.11.1", "25.9.0"])("%s: solo lo seguro, que ya no recibe arreglos", (version) => {
    const aviso = avisoDeNode(version, {});
    expect(aviso).toMatch(SIN_ARREGLOS);
    expect(aviso).not.toMatch(RIESGO);
    expect(aviso).toContain("Install the latest Node 24 (24.22.1 or newer) or the latest Node 26 (26.12.1 or newer).");
  });

  it("en Deno y en Bun no sale: el Node que declaran es el que imitan", () => {
    for (const otro of ["deno", "bun"]) {
      expect(avisoDeNode("20.20.2", {}, { ...process.versions, [otro]: "2.9.8" })).toBeNull();
    }
  });

  it("un número que no se entiende no acusa a nadie", () => {
    for (const v of ["", "desconocida", "24"]) expect(avisoDeNode(v, {})).toBeNull();
  });

  it("la variable lo calla con cualquier sí; con un no, vacía o un valor raro, sigue saliendo", () => {
    for (const v of ["1", "true", "YES", " on "]) expect(avisoDeNode("20.20.2", { [VARIABLE_CALLAR_AVISO_DE_NODE]: v }), v).toBeNull();
    for (const v of ["0", "false", "", "quizás"]) expect(avisoDeNode("20.20.2", { [VARIABLE_CALLAR_AVISO_DE_NODE]: v }), v).toMatch(RIESGO);
  });
});

describe("bvsala doctor lo dice en su informe", () => {
  const informe = async (node: string, env: NodeJS.ProcessEnv = {}) =>
    (await doctor(8402, { home: "/no-existe", path: "", existe: () => false, env, node })).texto;

  it("arriba, antes de las recetas; y nada con un Node al día o con la variable puesta", async () => {
    const texto = await informe("22.23.3");
    expect(texto.replace(/\s+/g, " ")).toContain(`⚠ ${avisoDeNode("22.23.3", {})}`);
    expect(texto.indexOf("⚠ Node 22.23.3")).toBeLessThan(texto.indexOf("» "));
    const alDia = await informe("22.23.4");
    expect(alDia).not.toContain("⚠");
    expect(await informe("22.23.3", { [VARIABLE_CALLAR_AVISO_DE_NODE]: "1" })).toBe(alDia);
  });
});

describe.skipIf(process.platform === "win32")("el bin compilado", () => {
  let caja: Caja;
  beforeAll(() => exigirBinCompilado());
  afterEach(() => caja?.limpiar());

  const correr = (args: string[], version: string, extra: Record<string, string> = {}) =>
    spawnSync(process.execPath, [BIN, ...args], {
      env: caja.env({ ...caja.node(version), ...extra }),
      input: "",
      encoding: "utf8",
      timeout: 20_000,
    });

  it.each([
    ["20.20.2", {}, 1],
    ["25.9.0", {}, 1],
    ["20.20.2", { [VARIABLE_CALLAR_AVISO_DE_NODE]: "1" }, 0],
    ["26.12.1", {}, 0],
  ] as const)("⛔ `bvsala gateway` en Node %s %j: el cartel de dos líneas por stdout y %i aviso por stderr", async (version, extra, avisos) => {
    caja = cajaLimpia();
    const p = lanzar(["gateway", "--port", "0"], caja.env({ ...caja.node(version), ...extra }));
    try {
      await p.esperar(/point your terminal at it.*\n/);
      expect(p.stdout().trimEnd().split("\n"), p.stdout()).toHaveLength(2);
      expect(p.stderr()).toBe(avisos === 0 ? "" : `[bvsala] WARNING: ${avisoDeNode(version, {})}\n`);
    } finally {
      p.matar();
    }
  });

  it("⛔ `bvsala claude` en un Node vulnerable: avisa por stderr, el terminal corre igual y su stdout sale intacto", () => {
    caja = cajaLimpia();
    caja.terminal("claude", 'console.log(JSON.stringify({ ok: true })); process.exit(3);');
    const r = correr(["claude", "-p", "hola"], "24.22.0");
    expect(r.status, r.stderr).toBe(3);
    expect(r.stdout).toBe('{"ok":true}\n');
    expect(r.stderr.split("\n").filter((l) => RIESGO.test(l))).toEqual([`[bvsala] WARNING: ${avisoDeNode("24.22.0", {})}`]);
  });

  it("⛔ `--version`, `--help`, `mcp`, `init --json` y `claude --version` no llevan el aviso en ninguna salida", () => {
    caja = cajaLimpia();
    caja.terminal("claude", 'console.log("9.9.9 (Claude Code)");');
    for (const args of [["--version"], ["--help"], ["gateway", "--help"], ["mcp"], ["init", "--json", "--cwd", caja.dir], ["claude", "--version"]]) {
      const r = correr(args, "20.20.2");
      expect(r.stdout + r.stderr, args.join(" ")).not.toMatch(/\[bvsala\] WARNING|compromised certificate|no longer gets security/);
      if (args[0] === "--version") expect([r.stdout, r.stderr]).toEqual([`${BV_SALA_VERSION}\n`, ""]);
      if (args[0] === "mcp") expect([r.status, r.stdout, r.stderr]).toEqual([0, "", ""]);
    }
    // La variable que lo calla está documentada en la ayuda.
    expect(correr(["--help"], "20.20.2").stdout).toContain(VARIABLE_CALLAR_AVISO_DE_NODE);
  });

  it("⛔ importar el SDK no dice nada, y el aviso ni siquiera viaja en su código", () => {
    caja = cajaLimpia();
    const sdk = join(RAIZ, "dist", "index.js");
    const r = spawnSync(
      process.execPath,
      ["--input-type=module", "-e", `const m = await import(${JSON.stringify(pathToFileURL(sdk).href)}); m.createSavingsLayer({ provider: m.createMockProvider?.() ?? { generate() {} } });`],
      { env: caja.env(caja.node("20.20.2")), encoding: "utf8", timeout: 20_000 },
    );
    expect([r.status, r.stdout, r.stderr]).toEqual([0, "", ""]);
    expect(readFileSync(sdk, "utf8")).not.toContain(VARIABLE_CALLAR_AVISO_DE_NODE);
  });
});

describe("los workflows no construyen ni publican con un Node sin el arreglo", () => {
  const dir = join(RAIZ, ".github", "workflows");
  const exactas = (f: string) => [...readFileSync(join(dir, f), "utf8").matchAll(/node-version: (\d+\.\d+\.\d+)/g)].map((m) => m[1]!);
  const minimo = (JSON.parse(readFileSync(join(RAIZ, "package.json"), "utf8")) as { engines: { node: string } }).engines.node.replace(">=", "");

  it("⛔ toda versión exacta lleva el arreglo, salvo el último paso de ci.yml: la mínima de `engines`", () => {
    const ci = exactas("ci.yml");
    expect(ci.pop()).toBe(minimo);
    for (const f of readdirSync(dir).filter((n) => n.endsWith(".yml"))) {
      for (const v of f === "ci.yml" ? ci : exactas(f)) expect(avisoDeNode(v, {}), `${f}: ${v}`).toBeNull();
    }
    // Lo que se publica se prueba con el mismo Node que cada PR.
    expect(ci).toHaveLength(1);
    expect([exactas("publish.yml"), exactas("publish-postgres.yml")]).toEqual([ci, ci]);
  });
});
