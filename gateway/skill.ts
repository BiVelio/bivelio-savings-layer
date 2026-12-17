/**
 * `bvsala skill` — instala el skill «savings-mode» en Claude Code y en Codex.
 *
 * Por qué existe: los usuarios de SUSCRIPCIÓN no tienen factura que medir,
 * pero tienen topes (ventana de 5 h + tope semanal). En el corpus real del
 * medidor, la salida del modelo es ~12 % del presupuesto ponderado por dinero
 * siendo <1 % de los tokens, y los tool_results son el mayor quemador del
 * contexto. Un skill (instrucciones, cero proxy, cero ToS) ataca exactamente
 * esas dos masas. El efecto NO se anuncia con cifra hasta medirlo con el
 * gateway (doctrina: medido o nada).
 *
 * Diseño: función pura sobre un FS inyectado — el binario solo la llama.
 */
import { readlinkSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

export interface FsDeSkill {
  existe(ruta: string): boolean;
  leer(ruta: string): string;
  escribir(ruta: string, contenido: string): void;
  crearDir(ruta: string): void;
  /** Dónde acabaría de verdad una escritura en `ruta` ({@link destinoReal}). */
  real(ruta: string): string;
}

/**
 * Dónde acaba una escritura en `ruta`, siguiendo los enlaces como los sigue
 * `writeFileSync`: los de sus carpetas y también los ROTOS, que `realpath` da
 * por inexistentes y por los que una escritura crea el fichero al otro lado.
 */
export function destinoReal(ruta: string, saltos = 0): string {
  if (saltos > 40) throw new Error(`too many symbolic links in ${ruta}`);
  try {
    return realpathSync.native(ruta);
  } catch {
    if (dirname(ruta) === ruta) return ruta; // la raíz: hay discos virtuales de Windows donde realpath falla siempre
    const padre = destinoReal(dirname(ruta), saltos + 1);
    let enlace: string;
    try {
      enlace = readlinkSync(ruta);
    } catch {
      return join(padre, basename(ruta)); // no existe y no es un enlace: se creará ahí
    }
    return destinoReal(resolve(padre, enlace), saltos + 1);
  }
}

export interface OpcionesInstalarSkill {
  /** Raíces candidatas donde buscar el SKILL.md empaquetado, en orden. */
  origenes: string[];
  /** HOME del usuario (para ~/.claude/skills, ~/.agents/skills y ~/.codex). */
  home: string;
  /** Directorio de trabajo (para .claude/skills, .agents/skills o ./AGENTS.md con --project). */
  cwd: string;
  /** true = instalar en el proyecto (el directorio actual) en vez de en el HOME. */
  proyecto: boolean;
  /** true = sobrescribir una instalación previa. */
  forzar: boolean;
  fs: FsDeSkill;
}

export interface ResultadoInstalarSkill {
  ok: boolean;
  /** Ruta del SKILL.md instalado (o existente, si se negó a sobrescribir). */
  destino: string;
  mensaje: string;
}

export const NOMBRE_SKILL = "savings-mode";

/**
 * El proyecto de `cwd`: la carpeta con `.git` más cercana hacia arriba (en un
 * monorepo, `packages/a/AGENTS.md` puede enlazar al de la raíz) o, sin ella,
 * `cwd`. El HOME no cuenta: unos dotfiles en git no lo hacen un proyecto entero.
 */
function raizDelProyecto(o: OpcionesInstalarSkill): string {
  const casa = o.fs.real(o.home);
  for (let d = o.cwd; d !== casa && d !== dirname(d); d = dirname(d)) {
    if (o.fs.existe(join(d, ".git"))) return d;
  }
  return o.cwd;
}

/**
 * La ÚNICA puerta de escritura del instalador. GW-9 · con `--project` el destino
 * lo pone el repositorio, que puede ser ajeno: un `AGENTS.md` (o un `.claude`)
 * que sea un enlace hacia fuera hacía escribir en un fichero cualquiera del
 * usuario. Se sigue el enlace antes de escribir y, si sale del proyecto, no se
 * toca nada. En el HOME los enlaces son del usuario (dotfiles) y se respetan.
 */
function escribirSkill(o: OpcionesInstalarSkill, destino: string, contenido: string, mensaje: string): ResultadoInstalarSkill {
  if (o.proyecto) {
    let real: string;
    try {
      real = o.fs.real(destino);
    } catch {
      return {
        ok: false,
        destino,
        mensaje: `[bvsala skill] not writing ${destino}: its symbolic links go round in circles. Nothing was changed. Replace the link with a real file or folder and run this again.`,
      };
    }
    const dentro = relative(o.fs.real(raizDelProyecto(o)), real);
    if (dentro === ".." || dentro.startsWith(`..${sep}`) || isAbsolute(dentro)) {
      return {
        ok: false,
        destino,
        mensaje:
          `[bvsala skill] not writing ${destino}: it goes through a symbolic link that leaves this project, to ${real}. ` +
          "Nothing was changed. Replace the link with a real file or folder and run this again.",
      };
    }
  }
  o.fs.crearDir(dirname(destino));
  o.fs.escribir(destino, contenido);
  return { ok: true, destino, mensaje };
}

/** El SKILL.md empaquetado, probando las raíces en orden (repo y npm difieren). */
export function origenDelSkill(origenes: string[], fs: Pick<FsDeSkill, "existe">): string | null {
  for (const raiz of origenes) {
    const ruta = join(raiz, "skills", NOMBRE_SKILL, "SKILL.md");
    if (fs.existe(ruta)) return ruta;
  }
  return null;
}

/**
 * LA OPCIÓN --agents-md: Codex también lee skills (estándar abierto Agent
 * Skills; ver {@link instalarSkillCodex}); este bloque es la opción
 * `--codex --agents-md`, SIEMPRE activa, para quien prefiera `AGENTS.md`
 * (global en ~/.codex/, o del repo). La misma disciplina del skill viaja como
 * BLOQUE MARCADO dentro de ese fichero: se genera del propio SKILL.md (una sola
 * fuente, cero deriva), y el instalador solo toca lo que hay entre sus marcas —
 * el resto del AGENTS.md del usuario es sagrado.
 */
export const MARCA_INICIO = "<!-- bvsala:savings-mode:inicio -->";
export const MARCA_FIN = "<!-- bvsala:savings-mode:fin -->";

export function bloqueAgentsMd(skillMd: string): string {
  const cuerpo = skillMd.replace(/^---\n[\s\S]*?\n---\n*/, "").trim();
  return (
    `${MARCA_INICIO}\n${cuerpo}\n\n` +
    // AGENTS.md no tiene activación por descripción: esto va SIEMPRE. Decirlo
    // y dar la salida es parte del contrato.
    `_Always on (AGENTS.md has no activation step). Delete this block to turn it off; \`bvsala skill --codex --agents-md --force\` restores it._\n` +
    `${MARCA_FIN}`
  );
}

export function instalarAgentsMd(o: OpcionesInstalarSkill): ResultadoInstalarSkill {
  const origen = origenDelSkill(o.origenes, o.fs);
  if (!origen) return sinOrigen(o);
  const bloque = bloqueAgentsMd(o.fs.leer(origen));
  const dir = o.proyecto ? o.cwd : join(o.home, ".codex");
  const destino = join(dir, "AGENTS.md");
  const dobles = avisosDeSkillNativo(o);

  if (!o.fs.existe(destino)) {
    return escribirSkill(o, destino, bloque + "\n", mensajeCodex(destino, "installed", dobles));
  }

  const actual = o.fs.leer(destino);
  const ini = actual.indexOf(MARCA_INICIO);
  const fin = actual.indexOf(MARCA_FIN);

  if (ini === -1 || fin === -1 || fin < ini) {
    // Sin bloque nuestro: se AÑADE al final; ni un byte ajeno se toca.
    return escribirSkill(o, destino, actual.trimEnd() + "\n\n" + bloque + "\n", mensajeCodex(destino, "appended to the existing AGENTS.md", dobles));
  }

  const existente = actual.slice(ini, fin + MARCA_FIN.length);
  if (existente === bloque) {
    return { ok: true, destino, mensaje: [`[bvsala skill] already installed and up to date: ${destino}`, ...dobles].join("\n") };
  }
  if (!o.forzar) {
    return {
      ok: false,
      destino,
      mensaje: `[bvsala skill] the savings-mode block in ${destino} has DIFFERENT content — not overwriting it; use --force to update it`,
    };
  }
  return escribirSkill(o, destino, actual.slice(0, ini) + bloque + actual.slice(fin + MARCA_FIN.length), mensajeCodex(destino, "block updated", dobles));
}

function mensajeCodex(destino: string, que: string, notas: string[]): string {
  return [
    `[bvsala skill] ${que}: ${destino}`,
    `[bvsala skill] AGENTS.md is ALWAYS active in Codex (there is no activation step); delete the block to turn it off.`,
    `[bvsala skill] to measure its effect: work a few days with it and a few without, under \`bvsala codex\`, and compare the cost of each request (BVSALA_GATEWAY_LOG=1 logs it), or the dashboard if you use UnTwice Cloud.`,
    ...notas,
  ].join("\n");
}

function sinOrigen(o: OpcionesInstalarSkill): ResultadoInstalarSkill {
  return {
    ok: false,
    destino: "",
    mensaje: `[bvsala skill] cannot find the bundled SKILL.md (roots tried: ${o.origenes.join(", ")})`,
  };
}

/** Las rutas sin repetir: según desde dónde se ejecute, la del HOME y la del directorio coinciden. */
const unicas = (rutas: string[]): string[] => [...new Set(rutas)];

/**
 * Los AGENTS.md que este instalador escribe (~/.codex/AGENTS.md y ./AGENTS.md)
 * y que ya llevan el bloque. Codex lee los dos en este directorio y los mete
 * siempre en el prompt; el cuerpo del skill nativo entra solo cuando se usa, y
 * entonces las mismas instrucciones van dos veces. Solo se avisa; el AGENTS.md
 * del usuario no se toca desde aquí.
 */
function avisosDeBloque(o: OpcionesInstalarSkill): string[] {
  return unicas([join(o.home, ".codex", "AGENTS.md"), join(o.cwd, "AGENTS.md")])
    .filter((ruta) => {
      try {
        if (!o.fs.existe(ruta)) return false;
        const t = o.fs.leer(ruta);
        const ini = t.indexOf(MARCA_INICIO);
        return ini !== -1 && t.indexOf(MARCA_FIN) > ini;
      } catch {
        return false; // ilegible (una carpeta, un enlace roto): no es nuestro bloque
      }
    })
    .map(
      (ruta) =>
        `[bvsala skill] note: ${ruta} still has the savings-mode block; whenever the skill is used, Codex gets the same instructions twice. ` +
        "Delete the block between its marks to keep only the skill.",
    );
}

/** Lo simétrico para `--agents-md`: el skill nativo ya está donde Codex lo lee. */
function avisosDeSkillNativo(o: OpcionesInstalarSkill): string[] {
  return unicas([o.home, o.cwd].map((raiz) => join(raiz, ".agents", "skills", NOMBRE_SKILL, "SKILL.md")))
    .filter((ruta) => o.fs.existe(ruta))
    .map(
      (ruta) =>
        `[bvsala skill] note: ${ruta} is the same skill, and Codex reads it too; whenever the skill is used, Codex gets the same instructions twice. ` +
        `Delete the folder ${dirname(ruta)} to keep only the block.`,
    );
}

/**
 * El cuerpo común de las dos instalaciones de SKILL.md (Claude Code y Codex):
 * la copia byte a byte en `<base>/savings-mode/SKILL.md`, sin pisar una copia
 * distinta sin --force y siempre por {@link escribirSkill}.
 */
function instalarEn(o: OpcionesInstalarSkill, base: string, tras: string[], notas: () => string[]): ResultadoInstalarSkill {
  const origen = origenDelSkill(o.origenes, o.fs);
  if (!origen) return sinOrigen(o);
  const destino = join(base, NOMBRE_SKILL, "SKILL.md");
  const contenido = o.fs.leer(origen);

  if (o.fs.existe(destino) && !o.forzar) {
    const igual = o.fs.leer(destino) === contenido;
    return {
      ok: igual,
      destino,
      mensaje: igual
        ? [`[bvsala skill] already installed and up to date: ${destino}`, ...notas()].join("\n")
        : `[bvsala skill] ${destino} already exists with DIFFERENT content — not overwriting it; use --force to overwrite`,
    };
  }

  return escribirSkill(o, destino, contenido, [`[bvsala skill] installed: ${destino}`, ...tras, ...notas()].join("\n"));
}

/**
 * El mismo skill como plugin de Claude Code, que se actualiza solo con
 * `claude plugin update` (plugins/untwice y .claude-plugin/marketplace.json de
 * este repo). Solo tras la instalación en el HOME: el plugin es del usuario.
 * test/skill-codex-nativo.test.ts exige que el marketplace esté en el repo en
 * cuanto package.json pase de la 1.2.11, si el mensaje lo sigue nombrando.
 */
export const LINEAS_PLUGIN_CLAUDE: readonly string[] = [
  "[bvsala skill] or use it as a Claude Code plugin that updates with `claude plugin update untwice@untwice` (then remove this copy):",
  "[bvsala skill]   claude plugin marketplace add BiVelio/bivelio-savings-layer --sparse .claude-plugin plugins",
  "[bvsala skill]   claude plugin install untwice@untwice",
];

export function instalarSkill(o: OpcionesInstalarSkill): ResultadoInstalarSkill {
  return instalarEn(
    o,
    join(o.proyecto ? o.cwd : o.home, ".claude", "skills"),
    [
      `[bvsala skill] start (or restart) Claude Code and ask for "savings mode" — or let it activate on its own when you mention limits.`,
      `[bvsala skill] to measure its real effect: work a few days with it and a few without, under \`bvsala claude\`, and compare the cost of each request (BVSALA_GATEWAY_LOG=1 logs it), or the dashboard if you use UnTwice Cloud.`,
      ...(o.proyecto ? [] : LINEAS_PLUGIN_CLAUDE),
    ],
    () => [],
  );
}

/**
 * LA PUERTA CODEX: Codex también lee skills, con el estándar abierto Agent
 * Skills: `$HOME/.agents/skills` y, en un repositorio, `$CWD/.agents/skills`
 * (learn.chatgpt.com/docs/build-skills, leída el 17-12-2026). El mismo
 * SKILL.md que Claude Code, byte a byte, con las mismas verjas: no pisa sin
 * --force y con --project no escribe a través de un enlace que sale del
 * proyecto. bvsala no lee CODEX_HOME: la ruta de usuario documentada es
 * ~/.agents/skills. Codex 0.134.0 todavía lee también $CODEX_HOME/skills, pero
 * no está documentado.
 */
export function instalarSkillCodex(o: OpcionesInstalarSkill): ResultadoInstalarSkill {
  return instalarEn(
    o,
    join(o.proyecto ? o.cwd : o.home, ".agents", "skills"),
    [
      "[bvsala skill] Codex reads it from there (open Agent Skills standard). Use it with $savings-mode or pick it in /skills; restart Codex if it does not show.",
      `[bvsala skill] to measure its effect: work a few days with it and a few without, under \`bvsala codex\`, and compare the cost of each request (BVSALA_GATEWAY_LOG=1 logs it), or the dashboard if you use UnTwice Cloud.`,
    ],
    () => avisosDeBloque(o),
  );
}

/**
 * Qué instala `bvsala skill` según sus flags: sin --codex, el skill de Claude
 * Code; con --codex, el skill nativo de Codex; con --codex --agents-md, el
 * bloque de AGENTS.md. `--agents-md` sin `--codex` es un error: en silencio
 * acabaría instalando el de Claude Code.
 */
export function instalarSegunFlags(resto: readonly string[], o: OpcionesInstalarSkill): ResultadoInstalarSkill {
  const codex = resto.includes("--codex");
  const agentsMd = resto.includes("--agents-md");
  if (agentsMd && !codex) {
    return {
      ok: false,
      destino: "",
      mensaje: "[bvsala skill] --agents-md goes with --codex: `bvsala skill --codex --agents-md` writes the AGENTS.md block for Codex. Nothing was changed.",
    };
  }
  return !codex ? instalarSkill(o) : agentsMd ? instalarAgentsMd(o) : instalarSkillCodex(o);
}
