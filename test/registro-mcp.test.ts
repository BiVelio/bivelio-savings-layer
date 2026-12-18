import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, it, expect } from "vitest";

/**
 * LA FICHA EN EL REGISTRO OFICIAL DE MCP (registry.modelcontextprotocol.io).
 *
 * El registro solo acepta una ficha que apunte a un paquete de npm si ESE
 * paquete, en ESA versión, lleva un `mcpName` idéntico al `name` de la ficha
 * (https://modelcontextprotocol.io/registry/package-types). Lo que se publica en
 * npm no se puede corregir después: si `mcpName` se pierde o se escribe mal, esa
 * versión no podrá tener ficha nunca. Por eso se comprueba en el PR.
 */

const leer = (ruta: string) => readFileSync(new URL(ruta, import.meta.url), "utf8");
const pkg = JSON.parse(leer("../package.json")) as { name: string; version: string; mcpName?: string };

describe("mcpName en package.json", () => {
  it("es el nombre elegido: el dominio mcp.untwice.com al revés, una barra y `untwice`", () => {
    // Cambiarlo NO renombra la ficha: crea otra y deja la anterior huérfana.
    expect(pkg.mcpName).toBe("com.untwice.mcp/untwice");
    expect(pkg.mcpName!.split("/")[0]!.split(".").reverse().join(".")).toBe("mcp.untwice.com");
  });

  it("cabe en el patrón y en el largo del esquema 2025-12-11 del registro", () => {
    expect(pkg.mcpName).toMatch(/^[a-zA-Z0-9.-]+\/[a-zA-Z0-9._-]+$/);
    expect(pkg.mcpName!.length).toBeLessThanOrEqual(200);
  });
});

interface Ficha {
  $schema: string;
  name: string;
  title: string;
  description: string;
  version: string;
  repository: { url: string; source: string };
  packages: Array<Record<string, unknown> & { identifier: string; version: string }>;
  remotes?: unknown;
}
const ficha = JSON.parse(leer("../server.json")) as Ficha;

describe("server.json, la ficha", () => {
  it("nombre, paquete y las DOS versiones son los de package.json", () => {
    // El PR de versión sube los tres campos a la vez (docs/PUBLISHING.md).
    expect(ficha.name).toBe(pkg.mcpName);
    expect(ficha.version).toBe(pkg.version);
    expect(ficha.packages).toHaveLength(1);
    expect(ficha.packages[0]!.version).toBe(pkg.version);
    expect(ficha.packages[0]!.identifier).toBe(pkg.name);
  });

  it("arranca `npx @bivelio/savings-layer mcp` por stdio, desde el npm público, y no anuncia ningún servidor remoto", () => {
    const p = ficha.packages[0]!;
    expect(p.registryType).toBe("npm");
    expect(p.registryBaseUrl).toBe("https://registry.npmjs.org");
    expect(p.transport).toEqual({ type: "stdio" });
    expect(p.packageArguments).toEqual([{ type: "positional", value: "mcp" }]);
    expect(ficha.remotes).toBeUndefined();
  });

  it("usa el esquema 2025-12-11 y respeta sus largos: título y descripción, 100 caracteres", () => {
    expect(ficha.$schema).toBe("https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json");
    for (const texto of [ficha.title, ficha.description]) {
      expect(texto.length).toBeGreaterThan(0);
      expect(texto.length, texto).toBeLessThanOrEqual(100);
    }
    expect(ficha.repository).toEqual({ url: "https://github.com/BiVelio/bivelio-savings-layer", source: "github" });
  });

  // Una versión publicada en el registro no se puede corregir. Si la descripción
  // anuncia precios, pasos o recetas, el servidor de ESTE paquete tiene que traerlos.
  it.each([
    [/list prices/i, "price_lookup"],
    [/setup steps/i, "install_plan"],
    [/terminal recipes/i, "terminal_recipe"],
    [/cost per session/i, "session_costs"],
  ])("si la descripción dice %s, gateway/mcp.ts tiene la herramienta %s", (anuncia, herramienta) => {
    if (!anuncia.test(ficha.description)) return;
    expect(leer("../gateway/mcp.ts").includes(`name: "${herramienta}"`), `falta ${herramienta}: la ficha anunciaría algo que el paquete no trae`).toBe(true);
  });
});

/*
 * LOS DOS WORKFLOWS. Se leen como texto, igual que en cadena-de-suministro.test.ts
 * (no hay parser de YAML entre las dependencias), y sus scripts se EJECUTAN con
 * `curl` y `mcp-publisher` de mentira: ni red, ni registro, ni claves.
 */
const sinComentarios = (t: string) => t.split("\n").filter((l) => !/^\s*#/.test(l)).join("\n");
const crudo = {
  publicar: leer("../.github/workflows/publish-mcp.yml"),
  estado: leer("../.github/workflows/estado-mcp.yml"),
};
const flujo = { publicar: sinComentarios(crudo.publicar), estado: sinComentarios(crudo.estado) };

function trabajo(texto: string, nombre: string): string {
  const lineas = texto.split("\n");
  const inicio = lineas.indexOf(`  ${nombre}:`);
  if (inicio < 0) throw new Error(`no hay un trabajo '${nombre}'`);
  const fin = lineas.findIndex((l, i) => i > inicio && (/^ {2}[A-Za-z0-9_-]+:\s*$/.test(l) || /^\S/.test(l)));
  return lineas.slice(inicio, fin < 0 ? undefined : fin).join("\n");
}
const pasos = (bloque: string) => bloque.split(/\n(?= {6}- )/).slice(1);
function paso(bloque: string, nombre: string): string {
  const p = pasos(bloque).find((s) => s.includes(`- name: ${nombre}`));
  if (!p) throw new Error(`no hay un paso '${nombre}'`);
  return p;
}
function scriptDe(p: string): string {
  const i = p.indexOf("run: |\n");
  if (i < 0) throw new Error("el paso no tiene un `run: |`");
  const lineas = p.slice(i + "run: |\n".length).split("\n");
  const sangria = /^ */.exec(lineas[0]!)![0].length;
  return lineas.map((l) => l.slice(sangria)).join("\n");
}

const preparar = trabajo(flujo.publicar, "preparar");
const publicar = trabajo(flujo.publicar, "publicar");
const estado = trabajo(flujo.estado, "estado");
const DESCARGA = "mcp-publisher, con la versión y el sha256 fijados";
const ENTRAR = "Entrar en el registro con la clave de untwice.com";

describe("la clave del registro no sale del paso que la usa", () => {
  it.each([
    ["publish-mcp.yml", flujo.publicar, publicar],
    ["estado-mcp.yml", flujo.estado, estado],
  ])("%s: un solo secreto, en el `env` del paso de entrar, dentro del entorno mcp-registry", (_fichero, texto, bloque) => {
    expect(texto.match(/secrets\./g)).toHaveLength(1);
    const entrar = paso(bloque, ENTRAR);
    expect(entrar).toMatch(/\n {8}env:\n {10}MCP_PRIVATE_KEY: \$\{\{ secrets\.MCP_PRIVATE_KEY \}\}\n {8}run: \|\n/);
    expect(bloque).toMatch(/^ {4}environment: mcp-registry$/m);
    // Ni en la línea de órdenes ni en un fichero.
    expect(texto).not.toMatch(/--private-key/);
  });

  it("nada por defecto, sin OIDC, y el trabajo sin aprobación no nombra ni el entorno ni el secreto", () => {
    for (const texto of Object.values(flujo)) {
      expect(texto).toMatch(/^permissions: \{\}$/m);
      expect(texto).not.toMatch(/id-token|github-oidc|: write/);
    }
    expect(preparar).not.toMatch(/environment:|secrets|MCP_PRIVATE_KEY/);
    expect(publicar).toMatch(/^ {4}permissions:\n {6}contents: read\n {4}steps:$/m);
    expect(estado).toMatch(/^ {4}permissions: \{\}$/m);
  });

  it("los trabajos con la clave no instalan nada ni ejecutan otra acción que checkout, sin dejar credenciales", () => {
    for (const bloque of [publicar, estado]) expect(bloque).not.toMatch(/\b(?:npm|pnpm|npx|yarn|pip|brew|apt(?:-get)?) /);
    expect([...publicar.matchAll(/uses: ([^\s@]+)@/g)].map((m) => m[1])).toEqual(["actions/checkout"]);
    expect(estado).not.toMatch(/uses:/);
    expect(flujo.publicar.match(/uses: actions\/checkout@/g)?.length).toBe(flujo.publicar.match(/persist-credentials: false/g)?.length);
  });

  it("cada acción, fijada por el SHA de su commit y al mismo que publish.yml (SUM-05)", () => {
    const usos = [...Object.values(crudo).join("\n").matchAll(/^\s*(?:- )?uses:\s*(.+)$/gm)].map((m) => m[1]!.trim());
    expect(usos.length).toBeGreaterThan(0);
    const npm = leer("../.github/workflows/publish.yml");
    for (const uso of usos) {
      expect(uso).toMatch(/^[\w.-]+\/[\w.-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/);
      expect(npm, uso).toContain(`uses: ${uso}`);
    }
  });

  it("mcp-publisher: versión exacta y sha256, los mismos en los dos ficheros, y la misma descarga en los tres trabajos", () => {
    const fijado = (t: string) => /^ {2}MCP_PUBLISHER_VERSION: (v\d+\.\d+\.\d+)\n {2}MCP_PUBLISHER_SHA256: ([0-9a-f]{64})$/m.exec(t)?.slice(1);
    expect(fijado(flujo.publicar)).toBeDefined();
    expect(fijado(flujo.estado)).toEqual(fijado(flujo.publicar));
    const descargas = [preparar, publicar, estado].map((b) => scriptDe(paso(b, DESCARGA)).trim());
    expect(new Set(descargas).size).toBe(1);
    for (const t of Object.values(flujo)) expect(t).not.toMatch(/releases\/latest/);
    for (const b of [preparar, publicar, estado]) expect(b.indexOf(DESCARGA)).toBeLessThan(b.indexOf("./mcp-publisher "));
  });
});

describe("publish-mcp.yml corre solo detrás de una Release de npm en verde, o a mano desde main", () => {
  it("se dispara con `publish`, que es como se llama publish.yml", () => {
    expect(flujo.publicar).toMatch(/^on:\n {2}workflow_run:\n {4}workflows: \[publish\]\n {4}types: \[completed\]\n {2}workflow_dispatch:$/m);
    expect(leer("../.github/workflows/publish.yml")).toMatch(/^name: publish$/m);
  });

  it("la condición: ni en rojo, ni saltada, ni un `publish` que no venga de una Release de este repositorio", () => {
    const expresion = /^ {4}if: >-\n((?: {6}.*\n)+)/m.exec(preparar)![1]!.replace(/\s*\n\s*/g, " ").trim();
    const cuerpo = /^\$\{\{ (.+) \}\}$/.exec(expresion)![1]!;
    // La sintaxis de esta condición (==, &&, || y paréntesis) vale igual en JavaScript.
    const corre = new Function("github", `return (${cuerpo})`) as (github: unknown) => boolean;
    const REPO = "BiVelio/bivelio-savings-layer";
    const tras = (conclusion: string, event: string, full_name = REPO) =>
      corre({ event_name: "workflow_run", ref: "refs/heads/main", repository: REPO, event: { workflow_run: { conclusion, event, head_repository: { full_name } } } });
    const aMano = (ref: string) => corre({ event_name: "workflow_dispatch", ref, repository: REPO, event: {} });

    expect(tras("success", "release")).toBe(true);
    expect(tras("failure", "release")).toBe(false);
    expect(tras("skipped", "release")).toBe(false); // una Release py-v*, pg-v* o paper-v*
    expect(tras("success", "pull_request", "alguien/fork")).toBe(false); // un PR con su propio workflow `publish`
    expect(tras("success", "push")).toBe(false);
    expect(aMano("refs/heads/main")).toBe(true);
    expect(aMano("refs/heads/otra")).toBe(false);
  });

  it("lee los ficheros del commit de la Release, y no el último de main", () => {
    expect(flujo.publicar.match(/ref: \$\{\{ github\.event\.workflow_run\.head_sha \|\| github\.sha \}\}/g)).toHaveLength(2);
  });

  it("solo se pide la aprobación si `preparar` dice que toca, y después de todas sus comprobaciones", () => {
    expect(publicar).toMatch(/^ {4}needs: preparar\n {4}if: \$\{\{ needs\.preparar\.outputs\.publicar == 'si' \}\}$/m);
    expect(preparar).toMatch(/^ {6}publicar: \$\{\{ steps\.version\.outputs\.publicar \}\}$/m);
    const ps = pasos(preparar);
    const i = ps.findIndex((p) => p.includes("id: version"));
    expect(i).toBe(1); // justo detrás del checkout
    expect(ps.length).toBeGreaterThan(i + 1);
    for (const p of ps.slice(i + 1)) expect(p).toContain("if: ${{ steps.version.outputs.publicar == 'si' }}");
  });

  it("los dos entran con untwice.com, donde está el TXT, y ese dominio da permiso sobre la ficha", () => {
    // Entrar con un dominio da permiso sobre su nombre al revés y lo que cuelga de él:
    // com.untwice/* y com.untwice.*. mcp.untwice.com no sirve: lleva un CNAME, sin TXT.
    for (const texto of Object.values(flujo)) {
      expect([...texto.matchAll(/login dns --domain (\S+)/g)].map((m) => m[1])).toEqual(["untwice.com"]);
    }
    expect(pkg.mcpName!.startsWith("com.untwice.")).toBe(true);
  });

  it("valida, espera a npm y solo entonces entra y publica, sin nada entre entrar y publicar", () => {
    const orden = ["validate server.json", "wait-for-npm", "login dns --domain untwice.com", "publish --skip-existing server.json", "/v0.1/servers/"].map((c) => flujo.publicar.indexOf(c));
    expect(orden.every((i) => i >= 0)).toBe(true);
    expect([...orden].sort((a, b) => a - b)).toEqual(orden);
    const nombres = pasos(publicar).map((p) => /- name: (.+)/.exec(p)?.[1]);
    expect(nombres.indexOf("Publicar la ficha")).toBe(nombres.indexOf(ENTRAR) + 1);
  });
});

describe("los scripts de los pasos, ejecutados", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "registro-mcp-"));
    mkdirSync(join(dir, "bin"));
    ejecutable("bin/sleep", "exit 0"); // los reintentos no esperan…
    ejecutable("bin/seq", "echo 1; echo 2"); // …y son dos
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  function ejecutable(ruta: string, cuerpo: string): void {
    writeFileSync(join(dir, ruta), `#!/bin/bash\n${cuerpo}\n`);
    chmodSync(join(dir, ruta), 0o755);
  }
  /** `curl` de mentira: deja `contenido` donde diga --output y apunta sus argumentos. */
  function curlQueDeja(contenido: string | Buffer): void {
    writeFileSync(join(dir, "respuesta"), contenido);
    ejecutable("bin/curl", `printf '%s\\n' "$@" >> curl.txt\nwhile [ $# -gt 0 ]; do if [ "$1" = "--output" ]; then cp respuesta "$2"; fi; shift; done`);
  }
  /** Como GitHub Actions en Linux (`bash -e`), y SIN heredar el entorno: aquí no entra ninguna clave de nadie. */
  function ejecutar(script: string, env: Record<string, string> = {}): { ok: boolean; salida: string; outputs: string } {
    writeFileSync(join(dir, "outputs"), "");
    const PATH = [join(dir, "bin"), join(process.execPath, ".."), "/usr/bin", "/bin", "/usr/sbin", "/sbin"].join(":");
    const r = spawnSync("bash", ["-e", "-c", script], { cwd: dir, encoding: "utf8", env: { PATH, HOME: dir, GITHUB_OUTPUT: join(dir, "outputs"), ...env } });
    return { ok: r.status === 0, salida: `${r.stdout}${r.stderr}`, outputs: readFileSync(join(dir, "outputs"), "utf8") };
  }
  const conFicheros = (p: object, s: object) => {
    writeFileSync(join(dir, "package.json"), JSON.stringify(p));
    writeFileSync(join(dir, "server.json"), JSON.stringify(s));
  };

  it.each([
    ["1.2.13", "si"],
    ["1.2.13-rc.1", "no"],
    ["2.0.0-beta.0", "no"],
  ])("la versión %s: publicar=%s", (version, publica) => {
    conFicheros({ ...pkg, version }, ficha);
    const r = ejecutar(scriptDe(paso(preparar, "La versión, y si toca publicarla")));
    expect(r.ok, r.salida).toBe(true);
    expect(r.outputs).toBe(`version=${version}\npublicar=${publica}\n`);
  });

  it("los ficheros de este commit casan; con una versión sin subir o sin mcpName, para", () => {
    const script = scriptDe(paso(preparar, "server.json y package.json dicen lo mismo"));
    copyFileSync(fileURLToPath(new URL("../package.json", import.meta.url)), join(dir, "package.json"));
    copyFileSync(fileURLToPath(new URL("../server.json", import.meta.url)), join(dir, "server.json"));
    expect(ejecutar(script).ok).toBe(true);

    conFicheros({ ...pkg, version: "9.9.9" }, ficha);
    expect(ejecutar(script)).toMatchObject({ ok: false, salida: expect.stringContaining("la versión: 9.9.9") });
    conFicheros({ ...pkg, version: "9.9.9" }, { ...ficha, version: "9.9.9" });
    expect(ejecutar(script)).toMatchObject({ ok: false, salida: expect.stringContaining("la versión del paquete") });
    conFicheros({ ...pkg, mcpName: undefined }, ficha);
    expect(ejecutar(script)).toMatchObject({ ok: false, salida: expect.stringContaining("mcpName y name") });
  });

  it("un mcp-publisher que no sea el del sha256 fijado ni siquiera se descomprime", () => {
    const script = scriptDe(paso(publicar, DESCARGA));
    writeFileSync(join(dir, "mcp-publisher"), "binario");
    expect(spawnSync("tar", ["czf", "bueno.tar.gz", "mcp-publisher"], { cwd: dir }).status).toBe(0);
    rmSync(join(dir, "mcp-publisher"));
    const bueno = readFileSync(join(dir, "bueno.tar.gz"));
    const env = { MCP_PUBLISHER_VERSION: "v1.8.34", MCP_PUBLISHER_SHA256: createHash("sha256").update(bueno).digest("hex") };

    curlQueDeja(Buffer.concat([bueno, Buffer.from("x")]));
    expect(ejecutar(script, env)).toMatchObject({ ok: false, salida: expect.stringContaining("mcp-publisher.tar.gz: FAILED") });
    expect(existsSync(join(dir, "mcp-publisher"))).toBe(false);

    curlQueDeja(bueno);
    const r = ejecutar(script, env);
    expect(r.ok, r.salida).toBe(true);
    expect(readFileSync(join(dir, "mcp-publisher"), "utf8")).toBe("binario");
    expect(readFileSync(join(dir, "curl.txt"), "utf8")).toContain("/releases/download/v1.8.34/mcp-publisher_linux_amd64.tar.gz");
  });

  it("una versión que está en npm SIN mcpName no llega a la aprobación", () => {
    const script = scriptDe(paso(preparar, "La versión está en npm, con su mcpName"));
    conFicheros(pkg, ficha);
    ejecutable("mcp-publisher", "exit 0");
    curlQueDeja(JSON.stringify({ name: pkg.name, version: pkg.version }));
    expect(ejecutar(script, { VERSION: pkg.version })).toMatchObject({ ok: false, salida: expect.stringContaining("Hace falta publicar otra versión") });
    curlQueDeja(JSON.stringify({ name: pkg.name, version: pkg.version, mcpName: pkg.mcpName }));
    expect(ejecutar(script, { VERSION: pkg.version }).ok).toBe(true);
    ejecutable("mcp-publisher", "exit 1"); // no apareció en npm a tiempo
    expect(ejecutar(script, { VERSION: pkg.version }).ok).toBe(false);
  });

  it.each([["publish-mcp.yml", publicar], ["estado-mcp.yml", estado]])("%s: sin el secreto para con el motivo; con él, la clave no va en los argumentos", (_f, bloque) => {
    const script = scriptDe(paso(bloque, ENTRAR));
    ejecutable("mcp-publisher", `printf '%s\\n' "$@" > args.txt`);
    expect(ejecutar(script, { MCP_PRIVATE_KEY: "" })).toMatchObject({ ok: false, salida: expect.stringContaining("no tiene el secreto MCP_PRIVATE_KEY") });
    expect(existsSync(join(dir, "args.txt"))).toBe(false);
    const r = ejecutar(script, { MCP_PRIVATE_KEY: "valor-de-prueba" });
    expect(r.ok, r.salida).toBe(true);
    expect(readFileSync(join(dir, "args.txt"), "utf8")).toBe("login\ndns\n--domain\nuntwice.com\n");
    expect(r.salida).not.toContain("valor-de-prueba");
  });

  it("después de publicar exige que el registro sirva ESA versión y activa", () => {
    const script = scriptDe(paso(publicar, "El registro sirve la ficha, activa"));
    conFicheros(pkg, ficha);
    const respuesta = (version: string, status: string) =>
      JSON.stringify({ server: { version }, _meta: { "io.modelcontextprotocol.registry/official": { status } } });
    curlQueDeja(respuesta("1.2.13", "active"));
    expect(ejecutar(script, { VERSION: "1.2.13" }).ok).toBe(true);
    expect(readFileSync(join(dir, "curl.txt"), "utf8")).toContain("/v0.1/servers/com.untwice.mcp%2Funtwice/versions/1.2.13\n");
    for (const mala of [respuesta("1.2.13", "deleted"), respuesta("1.2.12", "active"), "{}"]) {
      curlQueDeja(mala);
      expect(ejecutar(script, { VERSION: "1.2.13" }).ok, mala).toBe(false);
    }
  });

  it.each([
    ["1.2.13", "deprecated", true, "Use 1.2.14"],
    ["1.2.13", "deleted", true, "Wrong metadata"],
    ["1.2.13", "active", true, ""],
    ["1.2.13", "active", false, "un mensaje"],
    ["1.2.13", "deprecated", false, ""],
    ["1.2.13", "deprecated", false, "x".repeat(501)],
    ["1.2.13", "otro", false, "motivo"],
    ["9.9.9-x", "deleted", true, "Not published by us"],
    ["1.2.13-", "deleted", false, "motivo"],
    ["1.2.13 -x", "deleted", false, "motivo"],
    ["latest", "deprecated", false, "motivo"],
    ["1.2.13\n--all-versions", "deprecated", false, "motivo"],
    ["--all-versions", "deleted", false, "motivo"],
  ])("estado-mcp.yml con la versión %j y %s: vale = %s, con el mensaje %j", (VERSION, ESTADO, vale, MENSAJE) => {
    expect(ejecutar(scriptDe(paso(estado, "Las entradas valen")), { VERSION, ESTADO, MENSAJE }).ok).toBe(vale);
  });

  it("estado-mcp.yml cambia UNA versión de NUESTRA ficha, y pasa el mensaje entero", () => {
    const script = scriptDe(paso(estado, "Cambiar el estado"));
    ejecutable("mcp-publisher", `printf '%s\\n' "$@" > args.txt`);
    const args = (env: Record<string, string>) => (ejecutar(script, env), readFileSync(join(dir, "args.txt"), "utf8").trimEnd().split("\n"));
    expect(args({ VERSION: "1.2.13", ESTADO: "deprecated", MENSAJE: 'Use 1.2.14; "$(id)"' })).toEqual([
      "status", "--status", "deprecated", "--message", 'Use 1.2.14; "$(id)"', pkg.mcpName, "1.2.13",
    ]);
    expect(args({ VERSION: "1.2.13", ESTADO: "active", MENSAJE: "" })).toEqual(["status", "--status", "active", pkg.mcpName, "1.2.13"]);
    expect(flujo.estado).not.toMatch(/--all-versions/);
    // Las entradas no se interpolan nunca en un script.
    for (const p of pasos(estado)) if (p.includes("run: |")) expect(scriptDe(p)).not.toMatch(/\$\{\{/);
  });
});

describe("docs/PUBLISHING.md", () => {
  const doc = leer("../docs/PUBLISHING.md");
  it("dice que el PR de versión sube también los dos `version` de server.json, y cómo relanzar la ficha", () => {
    expect(doc).toMatch(/both `version` fields of `server\.json`/);
    expect(doc).toContain("gh workflow run publish-mcp.yml --repo BiVelio/bivelio-savings-layer --ref main");
    expect(doc).toContain("gh workflow run estado-mcp.yml --repo BiVelio/bivelio-savings-layer --ref main");
  });
});
