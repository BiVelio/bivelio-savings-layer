import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { MARCA_INICIO } from "../gateway/skill.js";
import { cajaLimpia, exigirBinCompilado, lanzar, type Caja } from "./helpers/bvsala-proceso.js";

/**
 * GW-9 (auditoría del 15-12-2026) · `bvsala skill --project` escribe donde diga
 * el repositorio, que puede ser ajeno: un AGENTS.md (o un .claude) que sea un
 * enlace hacia fuera hacía escribir en cualquier fichero del usuario.
 *
 * Con el bin compilado y enlaces de verdad en el disco.
 */
describe.skipIf(process.platform === "win32")("bvsala skill --project y los enlaces simbólicos", () => {
  let caja: Caja;
  let repo: string;
  let fuera: string;
  beforeAll(() => exigirBinCompilado());
  beforeEach(() => {
    caja = cajaLimpia();
    repo = join(caja.dir, "repo");
    fuera = realpathSync(mkdtempSync(join(tmpdir(), "bvsala-fuera-")));
    mkdirSync(join(repo, ".git"), { recursive: true });
    writeFileSync(join(fuera, "suyo.txt"), "lo del usuario\n");
  });
  afterEach(() => {
    caja.limpiar();
    rmSync(fuera, { recursive: true, force: true });
  });

  async function skill(args: string[], cwd = repo): Promise<{ code: number | null; texto: string }> {
    const p = lanzar(["skill", ...args], caja.env(), cwd);
    const { code } = await p.salida;
    return { code, texto: p.stdout() + p.stderr() };
  }

  it("⛔ AGENTS.md enlazado a un fichero de fuera: no se toca, y se dice adónde apuntaba", async () => {
    symlinkSync(join(fuera, "suyo.txt"), join(repo, "AGENTS.md"));
    const r = await skill(["--codex", "--agents-md", "--project"]);
    expect(readFileSync(join(fuera, "suyo.txt"), "utf8")).toBe("lo del usuario\n");
    expect(r.code).toBe(1);
    expect(r.texto).toContain(`it goes through a symbolic link that leaves this project, to ${join(fuera, "suyo.txt")}`);
  });

  it("⛔ un enlace que da vueltas sobre sí mismo: una frase, no un volcado de error", async () => {
    symlinkSync("AGENTS.md", join(repo, "AGENTS.md"));
    const r = await skill(["--codex", "--agents-md", "--project"]);
    expect(r.code).toBe(1);
    expect(r.texto).toContain("its symbolic links go round in circles");
    expect(r.texto).not.toMatch(/\n\s+at /);
  });

  it("⛔ un enlace roto tampoco crea el fichero al otro lado", async () => {
    symlinkSync(join(fuera, "nuevo.txt"), join(repo, "AGENTS.md"));
    const r = await skill(["--codex", "--agents-md", "--project"]);
    expect(existsSync(join(fuera, "nuevo.txt"))).toBe(false);
    expect(r.code).toBe(1);
  });

  it.each([".claude", ".claude/skills", ".claude/skills/savings-mode"])("⛔ %s enlazado a una carpeta de fuera: no se crea nada en ella", async (carpeta) => {
    mkdirSync(join(repo, carpeta, ".."), { recursive: true });
    symlinkSync(fuera, join(repo, carpeta));
    const r = await skill(["--project"]);
    expect(existsSync(join(fuera, "SKILL.md")) || existsSync(join(fuera, "skills")) || existsSync(join(fuera, "savings-mode"))).toBe(false);
    expect(r.code).toBe(1);
    expect(r.texto).toContain("Nothing was changed");
  });

  // El skill nativo de Codex (--codex) pasa por la misma puerta que el de Claude Code.
  it.each([".agents", ".agents/skills", ".agents/skills/savings-mode"])("⛔ %s enlazado a una carpeta de fuera: --codex no crea nada en ella", async (carpeta) => {
    mkdirSync(join(repo, carpeta, ".."), { recursive: true });
    symlinkSync(fuera, join(repo, carpeta));
    const r = await skill(["--codex", "--project"]);
    expect(existsSync(join(fuera, "SKILL.md")) || existsSync(join(fuera, "skills")) || existsSync(join(fuera, "savings-mode"))).toBe(false);
    expect(r.code).toBe(1);
    expect(r.texto).toContain("it goes through a symbolic link that leaves this project");
    expect(r.texto).toContain("Nothing was changed");
  });

  it("AGENTS.md enlazado a CLAUDE.md, dentro del proyecto: funciona como siempre", async () => {
    writeFileSync(join(repo, "CLAUDE.md"), "# Mis reglas\n");
    symlinkSync("CLAUDE.md", join(repo, "AGENTS.md"));
    expect((await skill(["--codex", "--agents-md", "--project"])).code).toBe(0);
    expect(readFileSync(join(repo, "CLAUDE.md"), "utf8")).toMatch(new RegExp(`^# Mis reglas\\n\\n${MARCA_INICIO}`));
  });

  it("en un monorepo, el AGENTS.md de un paquete enlazado al de la raíz: funciona", async () => {
    const paquete = join(repo, "packages", "a");
    mkdirSync(paquete, { recursive: true });
    writeFileSync(join(repo, "AGENTS.md"), "# Raíz\n");
    symlinkSync("../../AGENTS.md", join(paquete, "AGENTS.md"));
    expect((await skill(["--codex", "--agents-md", "--project"], paquete)).code).toBe(0);
    expect(readFileSync(join(repo, "AGENTS.md"), "utf8")).toContain(MARCA_INICIO);
  });

  it("sin enlaces, y en una carpeta que no es un repositorio: instala los tres", async () => {
    const suelta = join(caja.dir, "suelta");
    mkdirSync(suelta);
    expect((await skill(["--codex", "--agents-md", "--project"], suelta)).code).toBe(0);
    expect((await skill(["--codex", "--project"], suelta)).code).toBe(0);
    expect((await skill(["--project"], suelta)).code).toBe(0);
    expect(existsSync(join(suelta, ".claude", "skills", "savings-mode", "SKILL.md"))).toBe(true);
    expect(existsSync(join(suelta, ".agents", "skills", "savings-mode", "SKILL.md"))).toBe(true);
    expect(readFileSync(join(suelta, "AGENTS.md"), "utf8")).toContain(MARCA_INICIO);
  });

  it("sin --project manda el usuario: un ~/.codex enlazado a sus dotfiles se respeta", async () => {
    symlinkSync(fuera, join(caja.dir, "home", ".codex"));
    expect((await skill(["--codex", "--agents-md"])).code).toBe(0);
    expect(readFileSync(join(fuera, "AGENTS.md"), "utf8")).toContain(MARCA_INICIO);
  });

  it("sin --project manda el usuario: un ~/.agents enlazado a sus dotfiles se respeta", async () => {
    symlinkSync(fuera, join(caja.dir, "home", ".agents"));
    expect((await skill(["--codex"])).code).toBe(0);
    expect(existsSync(join(fuera, "skills", "savings-mode", "SKILL.md"))).toBe(true);
  });
});
