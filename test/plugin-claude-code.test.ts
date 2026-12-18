import { createHash } from "node:crypto";
import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, it, expect } from "vitest";

/**
 * El plugin de Claude Code `untwice` y su marketplace, en el repo público.
 * Fusionar este directorio en main equivale a PUBLICARLO: quien añade el
 * marketplace (`claude plugin install untwice --marketplace
 * BiVelio/bivelio-savings-layer`) recibe lo que haya aquí. Verjas:
 *
 * - la copia del skill y la licencia no derivan de las canónicas de la raíz
 *   (copia byte a byte, nunca un enlace simbólico: el directorio de Anthropic
 *   no los admite y en Windows fallan);
 * - el plugin es SOLO instrucciones, como promete su README: la lista de
 *   ficheros es CERRADA (FICHEROS_DEL_PLUGIN), y también los campos de los dos
 *   manifiestos y del frontmatter del skill, que pueden declarar componentes
 *   que ejecutan (hooks, servidores MCP o LSP, monitores, comandos…);
 * - lo que exige el directorio (README de 40 palabras o más, icono PNG
 *   cuadrado, ficheros pequeños y pocos);
 * - la versión: con `version` explícita en plugin.json, un cambio de
 *   contenido sin subirla NO llega a quien ya lo tiene instalado. La tabla
 *   VERSIONES lo impide: su huella cubre todos los ficheros de la lista.
 *
 * Si un día cambia `skills/savings-mode/SKILL.md`, se actualizan a la vez la
 * copia de `plugins/untwice/skills/savings-mode/SKILL.md`,
 * `apps/web/lib/skill/contenido.ts` (test/skill-web.test.ts) y la versión del
 * plugin (aquí, en VERSIONES).
 */

const RAIZ = join(new URL(".", import.meta.url).pathname, "..");
const PLUGIN = join(RAIZ, "plugins", "untwice");
const MANIFIESTO = join(PLUGIN, ".claude-plugin", "plugin.json");
const MARKETPLACE = join(RAIZ, ".claude-plugin", "marketplace.json");
const ICONO = join(PLUGIN, ".claude-plugin", "icon.png");
const LINEA_DE_INSTALACION = "claude plugin install untwice --marketplace BiVelio/bivelio-savings-layer";

/**
 * TODO lo que lleva el plugin. Un fichero nuevo no entra sin pasar por aquí, y
 * al entrar cambia la huella: hace falta subir la versión.
 */
const FICHEROS_DEL_PLUGIN = [
  ".claude-plugin/icon.png",
  ".claude-plugin/plugin.json",
  "LICENSE",
  "README.md",
  "skills/savings-mode/SKILL.md",
] as const;

/**
 * Huella del contenido publicado por versión de plugin.json. Si cambia
 * cualquiera de FICHEROS_DEL_PLUGIN, hay que subir `version` en plugin.json y
 * añadir aquí la versión nueva con su huella: las anteriores se quedan, porque
 * ya están publicadas.
 */
const VERSIONES: Record<string, string> = {
  "1.0.0": "bb788e5fce1b0f5437a4ba4d232ba1ea2fd795af19aad9a5cf2bc8709850e118",
};

interface Manifiesto {
  name: string;
  version: string;
  description?: string;
  [campo: string]: unknown;
}

interface EntradaDelMarketplace {
  name: string;
  source: string;
  version?: string;
  description?: string;
  [campo: string]: unknown;
}

interface Marketplace {
  name: string;
  description?: string;
  owner: { name: string };
  plugins: EntradaDelMarketplace[];
}

const manifiesto = JSON.parse(readFileSync(MANIFIESTO, "utf8")) as Manifiesto;
const marketplace = JSON.parse(readFileSync(MARKETPLACE, "utf8")) as Marketplace;

/**
 * Todas las entradas bajo `dir` (ficheros, carpetas y enlaces), sin seguir
 * enlaces. `.DS_Store` no cuenta: lo crea el Finder y .gitignore lo deja fuera.
 */
function recorrer(dir: string): string[] {
  const salida: string[] = [];
  for (const nombre of readdirSync(dir)) {
    if (nombre === ".DS_Store") continue;
    const ruta = join(dir, nombre);
    salida.push(ruta);
    const st = lstatSync(ruta);
    if (st.isDirectory() && !st.isSymbolicLink()) salida.push(...recorrer(ruta));
  }
  return salida;
}

/** Las rutas de los ficheros y enlaces de `dir`, relativas a él, con «/» y en orden. */
const ficherosDe = (dir: string): string[] =>
  recorrer(dir)
    .filter((ruta) => !lstatSync(ruta).isDirectory())
    .map((ruta) => relative(dir, ruta).split(sep).join("/"))
    .sort();

/**
 * sha256 de lo que el usuario recibe: todos los FICHEROS_DEL_PLUGIN, con
 * plugin.json SIN `version` (la versión no forma parte del contenido: es lo que
 * se sube cuando el contenido cambia). Cada parte va con su nombre y su
 * longitud delante, para que mover bytes de un fichero a otro no dé la misma
 * huella.
 */
function huella(): string {
  const { version: _version, ...sinVersion } = manifiesto;
  const h = createHash("sha256");
  for (const nombre of FICHEROS_DEL_PLUGIN) {
    const bytes =
      nombre === ".claude-plugin/plugin.json"
        ? Buffer.from(JSON.stringify(sinVersion), "utf8")
        : readFileSync(join(PLUGIN, nombre));
    h.update(`${nombre}\n${bytes.length}\n`);
    h.update(bytes);
  }
  return h.digest("hex");
}

describe("las copias del plugin no derivan de las canónicas de la raíz", () => {
  it("⛔ SKILL.md es BYTE-IDÉNTICO a skills/savings-mode/SKILL.md — si falla, volver a copiarlo y subir la versión", () => {
    const canonico = readFileSync(join(RAIZ, "skills", "savings-mode", "SKILL.md"));
    const copia = readFileSync(join(PLUGIN, "skills", "savings-mode", "SKILL.md"));
    expect(copia.equals(canonico)).toBe(true);
  });

  it("LICENSE es BYTE-IDÉNTICA a la de la raíz (Apache-2.0)", () => {
    const canonica = readFileSync(join(RAIZ, "LICENSE"));
    const copia = readFileSync(join(PLUGIN, "LICENSE"));
    expect(copia.equals(canonica)).toBe(true);
    expect(manifiesto.license).toBe("Apache-2.0");
  });
});

describe("los dos manifiestos", () => {
  it("el plugin se llama untwice y lleva version explícita", () => {
    expect(manifiesto.name).toBe("untwice");
    expect(manifiesto.version).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("el marketplace se llama untwice, tiene description y una sola entrada que apunta al plugin", () => {
    expect(marketplace.name).toBe("untwice");
    // Sin description en la raíz, `claude plugin validate --strict .` falla.
    expect(typeof marketplace.description).toBe("string");
    expect(marketplace.description!.length).toBeGreaterThan(0);
    expect(marketplace.owner.name).toBe("BiVelio Inc.");
    expect(marketplace.plugins).toHaveLength(1);
    const entrada = marketplace.plugins[0]!;
    expect(entrada.name).toBe("untwice");
    expect(entrada.name).toBe(manifiesto.name);
    expect(entrada.source).toBe("./plugins/untwice");
  });

  it("la entrada del marketplace NO lleva version: la versión vive solo en plugin.json", () => {
    // En los dos sitios, el validador avisa; y la de plugin.json es la que manda.
    expect(marketplace.plugins[0]).not.toHaveProperty("version");
  });
});

describe("el plugin es solo instrucciones", () => {
  it("no hay .mcp.json en la raíz del repo (lo cargaría cualquiera que abra el repo en Claude Code)", () => {
    expect(existsSync(join(RAIZ, ".mcp.json"))).toBe(false);
  });

  it("⛔ lleva EXACTAMENTE los ficheros de la lista: ni hooks, ni .mcp.json, ni monitores, ni scripts, ni otro skill", () => {
    expect(ficherosDe(PLUGIN)).toEqual([...FICHEROS_DEL_PLUGIN].sort());
  });

  it("en plugins/ y .claude-plugin/ no hay nada más: son las dos carpetas de --sparse", () => {
    expect(readdirSync(join(RAIZ, "plugins")).filter((n) => n !== ".DS_Store")).toEqual(["untwice"]);
    expect(ficherosDe(join(RAIZ, ".claude-plugin"))).toEqual(["marketplace.json"]);
  });

  it("⛔ plugin.json solo lleva campos descriptivos: ninguno que declare un componente", () => {
    // Lista cerrada y no de prohibidos: Claude Code añade tipos de componente
    // (hooks, mcpServers, lspServers, monitors, commands, agents, workflows,
    // channels, experimental…) y una lista de prohibidos se queda vieja.
    const descriptivos = ["name", "displayName", "version", "description", "author", "homepage", "repository", "license", "keywords"];
    expect(Object.keys(manifiesto).filter((campo) => !descriptivos.includes(campo))).toEqual([]);
  });

  it("⛔ la entrada del marketplace tampoco declara componentes (también puede)", () => {
    expect(Object.keys(marketplace).sort()).toEqual(["description", "name", "owner", "plugins"]);
    expect(Object.keys(marketplace.plugins[0]!).sort()).toEqual(["category", "description", "name", "source"]);
  });

  it("⛔ SKILL.md no ejecuta nada al cargarse: frontmatter con name y description, y ni un !`comando`", () => {
    // El frontmatter de un skill admite hooks y allowed-tools, y Claude Code
    // ejecuta !`comando` y los bloques ```! del cuerpo antes de leerlo.
    const skill = readFileSync(join(PLUGIN, "skills", "savings-mode", "SKILL.md"), "utf8");
    const fm = skill.match(/^---\n([\s\S]*?)\n---\n/);
    expect(fm, "frontmatter YAML").toBeTruthy();
    expect(fm![1]!.split("\n").map((linea) => linea.slice(0, linea.indexOf(":")))).toEqual(["name", "description"]);
    expect(skill).not.toMatch(/!`|```!/);
  });

  it("ningún fichero tiene permiso de ejecución", () => {
    if (process.platform === "win32") return;
    for (const f of FICHEROS_DEL_PLUGIN) expect(lstatSync(join(PLUGIN, f)).mode & 0o111, f).toBe(0);
  });

  it("no hay ningún enlace simbólico dentro de plugins/untwice (lstat, sin seguirlos)", () => {
    const enlaces = recorrer(PLUGIN)
      .filter((ruta) => lstatSync(ruta).isSymbolicLink())
      .map((ruta) => relative(RAIZ, ruta));
    expect(enlaces).toEqual([]);
  });

  it("el tarball de npm no cambia: files de package.json no incluye plugins/ ni .claude-plugin/", () => {
    const pkg = JSON.parse(readFileSync(join(RAIZ, "package.json"), "utf8")) as { files: string[] };
    for (const entrada of pkg.files) {
      expect(entrada.replace(/^\.\//, "")).not.toMatch(/^(plugins|\.claude-plugin)(\/|$)/);
    }
  });
});

describe("lo que pide el directorio de Anthropic", () => {
  it("el README tiene 40 palabras o más fuera de los bloques de código y la línea de instalación", () => {
    const readme = readFileSync(join(PLUGIN, "README.md"), "utf8");
    const sinBloques = readme
      .replace(/^```[\s\S]*?^```/gm, "") // bloques con vallas
      .split("\n")
      .filter((linea) => !/^( {4}|\t)/.test(linea)) // bloques sangrados
      .join("\n");
    const palabras = sinBloques.split(/\s+/).filter((p) => /[\p{L}\p{N}]/u.test(p));
    expect(palabras.length).toBeGreaterThanOrEqual(40);
    expect(readme).toContain(LINEA_DE_INSTALACION);
    expect(readme).toContain(`/plugin install untwice --marketplace BiVelio/bivelio-savings-layer`);
    // La alternativa que no deja en disco todos los ficheros del repositorio.
    // Con --sparse, Claude Code 2.1.348 clona además con --filter=blob:none:
    // 248 KiB en lugar de 19 MiB (comprobado el 18-12-2026). El README no
    // promete tamaños: solo que deja fuera del disco casi todo el repositorio.
    expect(readme).toContain("claude plugin marketplace add BiVelio/bivelio-savings-layer --sparse .claude-plugin plugins");
    expect(readme).toContain(`claude plugin install ${manifiesto.name}@${marketplace.name}`);
  });

  it("icon.png es un PNG cuadrado de entre 512 y 2.048 px y pesa menos de 2 MB", () => {
    const png = readFileSync(ICONO);
    expect(png.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(true);
    // El primer bloque es IHDR: anchura y altura en big-endian, en 16 y 20.
    expect(png.subarray(12, 16).toString("latin1")).toBe("IHDR");
    const ancho = png.readUInt32BE(16);
    const alto = png.readUInt32BE(20);
    expect(ancho).toBe(alto);
    expect(ancho).toBeGreaterThanOrEqual(512);
    expect(ancho).toBeLessThanOrEqual(2048);
    expect(png.length).toBeLessThan(2 * 1024 * 1024);
  });

  it("cada fichero pesa menos de 256 KiB y hay 512 como mucho", () => {
    const ficheros = recorrer(PLUGIN).filter((ruta) => lstatSync(ruta).isFile());
    expect(ficheros.length).toBeGreaterThan(0);
    expect(ficheros.length).toBeLessThanOrEqual(512);
    for (const ruta of ficheros) {
      expect(lstatSync(ruta).size, relative(RAIZ, ruta)).toBeLessThan(256 * 1024);
    }
  });
});

describe("la versión del plugin sigue al contenido", () => {
  it("⛔ la huella del contenido es la registrada para la version de plugin.json", () => {
    const v = manifiesto.version;
    expect(VERSIONES[v], `la versión ${v} no está en VERSIONES: sube version en plugin.json y añádela aquí`).toBeDefined();
    expect(huella(), "el contenido del plugin cambió: sube version en plugin.json y añádela aquí").toBe(VERSIONES[v]);
  });
});
