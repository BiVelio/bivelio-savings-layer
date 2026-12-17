import { createHash } from "node:crypto";
import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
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
 * - el plugin es SOLO instrucciones: ni `.mcp.json`, ni hooks, ni binarios;
 * - lo que exige el directorio (README de 40 palabras o más, icono PNG
 *   cuadrado, ficheros pequeños y pocos);
 * - la versión: con `version` explícita en plugin.json, un cambio de
 *   contenido sin subirla NO llega a quien ya lo tiene instalado. La tabla
 *   VERSIONES lo impide.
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
 * Huella del contenido publicado por versión de plugin.json. Si cambia
 * cualquiera de los ficheros de `huella()`, hay que subir `version` en
 * plugin.json y añadir aquí la versión nueva con su huella: las anteriores se
 * quedan, porque ya están publicadas.
 */
const VERSIONES: Record<string, string> = {
  "1.0.0": "55e1648279384b1b3c76b863558855f67e88e707a399b7fb851c4d3497ffe943",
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

/** Todas las entradas bajo `dir` (ficheros, carpetas y enlaces), sin seguir enlaces. */
function recorrer(dir: string): string[] {
  const salida: string[] = [];
  for (const nombre of readdirSync(dir)) {
    const ruta = join(dir, nombre);
    salida.push(ruta);
    const st = lstatSync(ruta);
    if (st.isDirectory() && !st.isSymbolicLink()) salida.push(...recorrer(ruta));
  }
  return salida;
}

/**
 * sha256 de lo que el usuario recibe: SKILL.md, README.md, icon.png, LICENSE y
 * plugin.json SIN `version` (la versión no forma parte del contenido: es lo que
 * se sube cuando el contenido cambia). Cada parte va con su nombre y su
 * longitud delante, para que mover bytes de un fichero a otro no dé la misma
 * huella.
 */
function huella(): string {
  const { version: _version, ...sinVersion } = manifiesto;
  const partes: Array<[string, Buffer]> = [
    ["skills/savings-mode/SKILL.md", readFileSync(join(PLUGIN, "skills", "savings-mode", "SKILL.md"))],
    ["README.md", readFileSync(join(PLUGIN, "README.md"))],
    [".claude-plugin/icon.png", readFileSync(ICONO)],
    ["LICENSE", readFileSync(join(PLUGIN, "LICENSE"))],
    [".claude-plugin/plugin.json (sin version)", Buffer.from(JSON.stringify(sinVersion), "utf8")],
  ];
  const h = createHash("sha256");
  for (const [nombre, bytes] of partes) {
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

  it("no lleva .mcp.json, hooks/ ni bin/", () => {
    expect(existsSync(join(PLUGIN, ".mcp.json"))).toBe(false);
    expect(existsSync(join(PLUGIN, "hooks"))).toBe(false);
    expect(existsSync(join(PLUGIN, "bin"))).toBe(false);
    for (const campo of ["mcpServers", "hooks", "lspServers"]) {
      expect(manifiesto, `plugin.json no declara ${campo}`).not.toHaveProperty(campo);
    }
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
