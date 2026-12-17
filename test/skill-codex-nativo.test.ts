import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect } from "vitest";

import {
  instalarSegunFlags,
  instalarSkill,
  instalarSkillCodex,
  LINEAS_PLUGIN_CLAUDE,
  MARCA_FIN,
  MARCA_INICIO,
  NOMBRE_SKILL,
  type FsDeSkill,
  type OpcionesInstalarSkill,
} from "../gateway/skill.js";

/**
 * `bvsala skill --codex`: el skill nativo de Codex. Codex lee skills con el
 * estándar abierto Agent Skills, en `$HOME/.agents/skills` y, en un repositorio,
 * en `$CWD/.agents/skills` (learn.chatgpt.com/docs/build-skills, leída el
 * 17-12-2026). El mismo SKILL.md que Claude Code, byte a byte, con las mismas
 * verjas; el bloque de AGENTS.md pasa a `--codex --agents-md`.
 */

const RAIZ = join(new URL(".", import.meta.url).pathname, "..");
const SKILL = readFileSync(join(RAIZ, "skills", NOMBRE_SKILL, "SKILL.md"), "utf8");

function fsFalso(inicial: Record<string, string> = {}, real: (r: string) => string = (r) => r): FsDeSkill & { disco: Record<string, string> } {
  const disco: Record<string, string> = { ...inicial };
  return {
    disco,
    existe: (r) => r in disco,
    leer: (r) => {
      const v = disco[r];
      if (v === undefined) throw new Error(`ENOENT: ${r}`);
      return v;
    },
    escribir: (r, c) => {
      disco[r] = c;
    },
    crearDir: () => {},
    real,
  };
}

const ORIGEN = join("/paquete", "skills", NOMBRE_SKILL, "SKILL.md");
const GLOBAL = join("/home/u", ".agents", "skills", NOMBRE_SKILL, "SKILL.md");
const DEL_PROYECTO = join("/repo", ".agents", "skills", NOMBRE_SKILL, "SKILL.md");
const AGENTS_GLOBAL = join("/home/u", ".codex", "AGENTS.md");
const AGENTS_PROYECTO = join("/repo", "AGENTS.md");
const BLOQUE = `${MARCA_INICIO}\nlo que sea\n${MARCA_FIN}\n`;

const opciones = (fs: FsDeSkill, extra: Partial<OpcionesInstalarSkill> = {}): OpcionesInstalarSkill => ({
  origenes: ["/paquete"],
  home: "/home/u",
  cwd: "/repo",
  proyecto: false,
  forzar: false,
  fs,
  ...extra,
});

describe("instalarSkillCodex — donde Codex lee los skills", () => {
  it("sin --project, en ~/.agents/skills/savings-mode/SKILL.md, byte a byte", () => {
    const fs = fsFalso({ [ORIGEN]: SKILL });
    const r = instalarSkillCodex(opciones(fs));
    expect(r.ok).toBe(true);
    expect(r.destino).toBe(GLOBAL);
    expect(fs.disco[GLOBAL]).toBe(SKILL);
  });

  it("con --project, en .agents/skills del directorio actual", () => {
    const fs = fsFalso({ [ORIGEN]: SKILL });
    const r = instalarSkillCodex(opciones(fs, { proyecto: true }));
    expect(r.ok).toBe(true);
    expect(r.destino).toBe(DEL_PROYECTO);
    expect(fs.disco[DEL_PROYECTO]).toBe(SKILL);
    expect(fs.disco[GLOBAL]).toBeUndefined();
  });

  it("no toca ni ~/.codex ni ~/.claude: solo escribe el SKILL.md", () => {
    const fs = fsFalso({ [ORIGEN]: SKILL });
    instalarSkillCodex(opciones(fs));
    expect(Object.keys(fs.disco).sort()).toEqual([GLOBAL, ORIGEN].sort());
  });

  it("el mensaje nombra $savings-mode y /skills", () => {
    const fs = fsFalso({ [ORIGEN]: SKILL });
    const r = instalarSkillCodex(opciones(fs));
    expect(r.mensaje).toContain(`[bvsala skill] installed: ${GLOBAL}`);
    expect(r.mensaje).toContain("$savings-mode");
    expect(r.mensaje).toContain("/skills");
    expect(r.mensaje).toContain("Agent Skills");
  });

  it("⛔ una copia distinta no se pisa sin --force; con --force, sí", () => {
    const fs = fsFalso({ [ORIGEN]: SKILL, [GLOBAL]: "editado a mano" });
    const r = instalarSkillCodex(opciones(fs));
    expect(r.ok).toBe(false);
    expect(r.mensaje).toContain("--force");
    expect(fs.disco[GLOBAL]).toBe("editado a mano");
    const r2 = instalarSkillCodex(opciones(fs, { forzar: true }));
    expect(r2.ok).toBe(true);
    expect(fs.disco[GLOBAL]).toBe(SKILL);
  });

  it("reinstalar sin cambios es idempotente", () => {
    const fs = fsFalso({ [ORIGEN]: SKILL, [GLOBAL]: SKILL });
    const r = instalarSkillCodex(opciones(fs));
    expect(r.ok).toBe(true);
    expect(r.mensaje).toContain("up to date");
  });

  it("⛔ con --project no escribe a través de un enlace que sale del proyecto", () => {
    const fuera = "/fuera/savings-mode/SKILL.md";
    const fs = fsFalso({ [ORIGEN]: SKILL }, (r) => (r === DEL_PROYECTO ? fuera : r));
    const r = instalarSkillCodex(opciones(fs, { proyecto: true }));
    expect(r.ok).toBe(false);
    expect(r.mensaje).toContain(`it goes through a symbolic link that leaves this project, to ${fuera}`);
    expect(Object.keys(fs.disco)).toEqual([ORIGEN]);
  });

  it("sin SKILL.md empaquetado: error claro, nada se escribe", () => {
    const fs = fsFalso();
    const r = instalarSkillCodex(opciones(fs));
    expect(r.ok).toBe(false);
    expect(Object.keys(fs.disco)).toEqual([]);
  });
});

describe("instrucciones dobles: el skill y el bloque a la vez", () => {
  it("avisa si ~/.codex/AGENTS.md ya tiene el bloque, y no lo toca", () => {
    const fs = fsFalso({ [ORIGEN]: SKILL, [AGENTS_GLOBAL]: `# mías\n\n${BLOQUE}` });
    const r = instalarSkillCodex(opciones(fs));
    expect(r.ok).toBe(true);
    expect(r.mensaje).toContain(`note: ${AGENTS_GLOBAL} still has the savings-mode block`);
    // El bloque va siempre en el prompt; el cuerpo del skill, solo al usarlo.
    expect(r.mensaje).toContain("whenever the skill is used, Codex gets the same instructions twice");
    expect(fs.disco[AGENTS_GLOBAL]).toBe(`# mías\n\n${BLOQUE}`);
  });

  it("avisa también por ./AGENTS.md con --project, y también si ya estaba instalado", () => {
    const fs = fsFalso({ [ORIGEN]: SKILL, [AGENTS_PROYECTO]: BLOQUE, [DEL_PROYECTO]: SKILL });
    const r = instalarSkillCodex(opciones(fs, { proyecto: true }));
    expect(r.ok).toBe(true);
    expect(r.mensaje).toContain("up to date");
    expect(r.mensaje).toContain(`note: ${AGENTS_PROYECTO} still has the savings-mode block`);
  });

  it("sin bloque (o con un AGENTS.md sin marcas), ningún aviso", () => {
    const fs = fsFalso({ [ORIGEN]: SKILL, [AGENTS_GLOBAL]: "# mías\n", [AGENTS_PROYECTO]: `solo ${MARCA_FIN} y luego ${MARCA_INICIO}` });
    const r = instalarSkillCodex(opciones(fs));
    expect(r.mensaje).not.toContain("note:");
  });

  it("un AGENTS.md ilegible no rompe la instalación", () => {
    const fs = fsFalso({ [ORIGEN]: SKILL });
    const leer = fs.leer;
    fs.existe = (r) => r === AGENTS_GLOBAL || r in fs.disco;
    fs.leer = (r) => {
      if (r === AGENTS_GLOBAL) throw new Error("EISDIR");
      return leer(r);
    };
    const r = instalarSkillCodex(opciones(fs));
    expect(r.ok).toBe(true);
    expect(r.mensaje).not.toContain("note:");
  });

  it("y al revés: --agents-md avisa si el skill nativo ya está, sin borrarlo", () => {
    const fs = fsFalso({ [ORIGEN]: SKILL, [GLOBAL]: SKILL });
    const r = instalarSegunFlags(["--codex", "--agents-md"], opciones(fs));
    expect(r.ok).toBe(true);
    expect(r.destino).toBe(AGENTS_GLOBAL);
    expect(r.mensaje).toContain(`note: ${GLOBAL} is the same skill`);
    expect(r.mensaje).toContain("whenever the skill is used, Codex gets the same instructions twice");
    expect(fs.disco[GLOBAL]).toBe(SKILL);
  });
});

describe("instalarSegunFlags — qué instala cada combinación", () => {
  it("sin flags: el skill de Claude Code, como siempre", () => {
    const fs = fsFalso({ [ORIGEN]: SKILL });
    const r = instalarSegunFlags([], opciones(fs));
    expect(r.destino).toBe(join("/home/u", ".claude", "skills", NOMBRE_SKILL, "SKILL.md"));
  });

  it("--codex: el skill nativo, no el bloque", () => {
    const fs = fsFalso({ [ORIGEN]: SKILL });
    const r = instalarSegunFlags(["--codex"], opciones(fs));
    expect(r.destino).toBe(GLOBAL);
    expect(fs.disco[AGENTS_GLOBAL]).toBeUndefined();
  });

  it("--codex --agents-md: el bloque de AGENTS.md sigue igual que antes", () => {
    const fs = fsFalso({ [ORIGEN]: SKILL });
    // bin.ts pasa --project como `proyecto` en las opciones.
    const r = instalarSegunFlags(["--codex", "--agents-md", "--project"], opciones(fs, { proyecto: true }));
    expect(r.ok).toBe(true);
    expect(r.destino).toBe(AGENTS_PROYECTO);
    expect(fs.disco[AGENTS_PROYECTO]!.startsWith(MARCA_INICIO)).toBe(true);
    expect(fs.disco[DEL_PROYECTO]).toBeUndefined();
  });

  it("⛔ --agents-md sin --codex: error y nada escrito (no instala el de Claude Code en silencio)", () => {
    const fs = fsFalso({ [ORIGEN]: SKILL });
    const r = instalarSegunFlags(["--agents-md"], opciones(fs));
    expect(r.ok).toBe(false);
    expect(r.mensaje).toContain("--agents-md goes with --codex");
    expect(Object.keys(fs.disco)).toEqual([ORIGEN]);
  });
});

describe("Claude Code: la salida del plugin", () => {
  it("tras instalar en el HOME, las líneas del plugin; con --project, no", () => {
    const fs = fsFalso({ [ORIGEN]: SKILL });
    const r = instalarSkill(opciones(fs));
    for (const l of LINEAS_PLUGIN_CLAUDE) expect(r.mensaje).toContain(l);
    const fs2 = fsFalso({ [ORIGEN]: SKILL });
    const r2 = instalarSkill(opciones(fs2, { proyecto: true }));
    expect(r2.mensaje).not.toContain("claude plugin");
  });

  // El mensaje llega a los usuarios con la versión de npm que siga a la 1.2.11:
  // esa versión no puede anunciar un marketplace que el repo no tiene. Mientras
  // package.json diga 1.2.11 (nada publicado con estas líneas) la prueba se
  // salta; el PR de versión la enciende. Si el plugin (PR
  // feat/plugin-claude-code) no está en main para entonces, o se fusiona antes
  // o se quitan LINEAS_PLUGIN_CLAUDE.
  const VERSION = (JSON.parse(readFileSync(join(RAIZ, "package.json"), "utf8")) as { version: string }).version;
  const nombraPlugin = LINEAS_PLUGIN_CLAUDE.join("\n").includes("untwice@untwice");
  it.skipIf(VERSION === "1.2.11" || !nombraPlugin)("⛔ la versión que lleva estas líneas tiene el marketplace y el plugin untwice en el repo", () => {
    const ruta = join(RAIZ, ".claude-plugin", "marketplace.json");
    expect(existsSync(ruta), ".claude-plugin/marketplace.json (el PR del plugin tiene que estar en main antes)").toBe(true);
    const m = JSON.parse(readFileSync(ruta, "utf8")) as { name: string; plugins: { name: string; source: string }[] };
    expect(m.name).toBe("untwice");
    expect(m.plugins.find((p) => p.name === "untwice")?.source).toBe("./plugins/untwice");
    expect(readFileSync(join(RAIZ, "plugins", "untwice", "skills", NOMBRE_SKILL, "SKILL.md"), "utf8")).toBe(SKILL);
  });
});
