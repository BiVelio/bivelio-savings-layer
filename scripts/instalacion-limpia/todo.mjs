// LA MISMA PRUEBA QUE instalacion-windows.yml, EN EL ORDENADOR DE UNA PERSONA.
// En PowerShell o en cmd, con Node 20.19 o posterior:
//
//   curl.exe -fL -o prueba.mjs <URL de este fichero en raw.githubusercontent.com>
//   node prueba.mjs
//
// Baja el resto de los scripts, lo hace todo en una carpeta temporal que borra al
// acabar (tampoco deja el paquete instalado global; sí las cachés de npm y pip) y
// escribe un informe corto: en el Escritorio y en el portapapeles, sin el nombre
// de usuario. Sin claves y sin gasto.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { release, tmpdir, version as nombreDelSistema } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";

// Fijado a un commit: lo que se ejecuta es lo que se revisó.
const ORIGEN = "https://raw.githubusercontent.com/BiVelio/bivelio-savings-layer/f4e190920e01b76758370740803a110fd0f3eb92/scripts/instalacion-limpia/";
const FICHEROS = ["comun.mjs", "orden.mjs", "sdk.mjs", "gateway.mjs", "gateway.py", "agente.mjs", "cli.mjs", "claude-simulado.cs"];
const EN_WINDOWS = process.platform === "win32";

const aqui = process.cwd();
const raiz = mkdtempSync(join(tmpdir(), "untwice-"));
const app = join(raiz, "Juan Pérez", "mi app"); // espacio y tilde, como muchos usuarios de Windows
const global_ = join(raiz, "global");
mkdirSync(app, { recursive: true });
mkdirSync(global_);

// Nada de la configuración de quien lo ejecuta: ni sus claves ni su Claude Code.
// PSModulePath tampoco: heredado de PowerShell 7, rompe Add-Type y Set-Clipboard en 5.1.
const env = {};
for (const [nombre, valor] of Object.entries(process.env)) {
  if (!/^(BIVELIO|BVSALA|ANTHROPIC|OPENAI|CLAUDE|npm_config)_/i.test(nombre) && !["PATH", "PSMODULEPATH"].includes(nombre.toUpperCase())) env[nombre] = valor;
}
// La carpeta de Node se queda siempre: con nvm, npm y un claude global viven ahí mismo.
const deNode = dirname(process.execPath);
const sinClaude = (dir) => dir && !["claude", "claude.exe", "claude.cmd"].some((f) => existsSync(join(dir, f)));
const delUsuario = (process.env.PATH ?? "").split(delimiter).filter(sinClaude);
env.PATH = [EN_WINDOWS ? global_ : join(global_, "bin"), ...delUsuario, deNode].join(delimiter);
env.npm_config_prefix = global_;
env.PYTHONUTF8 = "1";

const powershell = (guion, cwd = raiz) =>
  spawnSync("powershell.exe", ["-NoProfile", "-Command", guion], { cwd, env, encoding: "utf8", timeout: 120_000 });

const lineas = [];
let sinPython = "";
const anotar = (bien, que, detalle) => {
  const linea = `${bien ? "BIEN " : "FALLA"}  ${que}${detalle ? `: ${detalle}` : ""}`;
  lineas.push(linea);
  console.log(linea);
};
const claro = (t) => t.replace(/%2C/g, ",").replace(/%3A/g, ":").replace(/%0D/g, "").replace(/%0A/g, "\n       ").replace(/%25/g, "%");

/** Ejecuta un script de la prueba y traduce sus anotaciones a líneas del informe. */
function paso(que, script, ...args) {
  const r = spawnSync(process.execPath, [script, ...args], { cwd: app, env, encoding: "utf8", timeout: 600_000 });
  const salida = `${r.stdout ?? ""}${r.stderr ?? ""}`;
  const anotaciones = [...salida.matchAll(/^::(notice|error) title=(.*?)::(.*)$/gm)];
  for (const [, tipo, titulo, texto] of anotaciones) anotar(tipo === "notice", claro(titulo), claro(texto));
  const fallo = r.status !== 0;
  if (fallo && !anotaciones.some((a) => a[1] === "error")) anotar(false, que, `salió con ${r.status ?? r.signal}. ${salida.slice(-1500)}`);
  return !fallo;
}
const orden = (texto) => paso(texto, "orden.mjs", texto);

console.log("Probando UnTwice en este ordenador. Tarda unos minutos; no cierres la ventana.\n");
try {
  for (const f of FICHEROS) {
    const r = await fetch(ORIGEN + f);
    if (!r.ok) throw new Error(`no pude bajar ${f}: ${r.status}`);
    writeFileSync(join(app, f), Buffer.from(await r.arrayBuffer()));
  }
  if (orden("npm init -y") && orden("npm i @bivelio/savings-layer@latest")) {
    paso("SDK", "sdk.mjs");
    if (orden("npm i -D typescript @types/node")) {
      orden("npx --no-install tsc --noEmit --strict --module nodenext --target es2022 --types node ejemplo.mts");
    }
    if (orden("npm i openai @anthropic-ai/sdk")) {
      // Python es opcional. En Windows sin Python, `python` es un enlace a la tienda.
      const hay = spawnSync("python -c \"import sys; sys.exit(sys.version_info < (3, 10))\"", { shell: true, env, timeout: 60_000 }).status === 0;
      const python = resolve(app, EN_WINDOWS ? "py/Scripts/python.exe" : "py/bin/python");
      const entorno = hay && orden("python -m venv py");
      // El Python de la tienda de Windows crea el entorno en una copia privada que nadie más ve.
      const visible = entorno && existsSync(python);
      const listo = visible && orden(`"${python}" -m pip install bivelio-savings-layer openai anthropic`);
      if (!hay) sinPython = "Python 3.10 o posterior no está instalado o no está en el PATH";
      else if (entorno && !visible) sinPython = "el Python de la tienda de Windows no sirve para esta prueba";
      if (sinPython) lineas.push(`--     ${sinPython}: esa parte no se prueba`);
      paso("gateway", "gateway.mjs", ...(listo ? [python] : []));
    }
    if (EN_WINDOWS) {
      const compilar =
        "New-Item -ItemType Directory -Force con-exe, con-shim | Out-Null; " +
        "Set-Content -Encoding Ascii con-shim\\claude.cmd '@echo off'; " +
        "Add-Type -TypeDefinition (Get-Content -Raw -Encoding UTF8 claude-simulado.cs) " +
        "-OutputAssembly (Join-Path (Get-Location) 'con-exe\\claude.exe') -OutputType ConsoleApplication";
      const r = powershell(compilar, app);
      const exe = join(app, "con-exe", "claude.exe");
      // Compilado no es ejecutable: Smart App Control o un antivirus pueden bloquearlo.
      const bloqueado = existsSync(exe) && spawnSync(exe, { env, encoding: "utf8", timeout: 30_000 }).error;
      if (existsSync(exe) && !bloqueado) paso("bvsala claude", "agente.mjs");
      else anotar(false, "claude.exe simulado (fallo de la prueba, no de UnTwice)", `${bloqueado || r.stderr || r.error}`.slice(0, 800));
    }
    if (orden("npm i -g @bivelio/savings-layer@latest")) paso("CLI", "cli.mjs");
  }
} catch (err) {
  anotar(false, "la prueba se paró", `${err?.stack ?? err}${err?.cause ? ` · causa: ${err.cause.code ?? err.cause}` : ""}`);
}

const fallos = lineas.filter((l) => l.startsWith("FALLA")).length;
const total = lineas.filter((l) => /^(BIEN|FALLA)/.test(l)).length;
const informe = [
  "=== PRUEBA DE UNTWICE ===",
  `${nombreDelSistema()} ${release()} · ${process.platform} ${process.arch} · Node ${process.version} · ${new Date().toISOString()}`,
  ...lineas,
  `${fallos === 0 ? `RESULTADO: TODO BIEN (${total} de ${total})` : `RESULTADO: FALLAN ${fallos} DE ${total}`}${sinPython ? " · sin probar Python" : ""}`,
]
  .join("\n")
  .replace(/([a-z]:[\\/]+users[\\/]+)[^\\/\r\n"]+/gi, "$1<usuario>"); // se va a pegar en un chat

// Al Escritorio; si un antivirus no deja, aquí; y si no, a la carpeta temporal.
const escritorio = EN_WINDOWS
  ? powershell("[Console]::OutputEncoding=[Text.Encoding]::UTF8; [Environment]::GetFolderPath('Desktop')").stdout?.trim()
  : "";
let fichero = "";
for (const carpeta of [escritorio, aqui, tmpdir()]) {
  if (fichero || !carpeta || !existsSync(carpeta)) continue;
  try {
    const destino = join(carpeta, "resultado-untwice.txt");
    writeFileSync(destino, `\ufeff${informe.replace(/\n/g, "\r\n")}\r\n`); // con BOM: Bloc de notas y PowerShell 5.1 lo leen bien
    fichero = destino;
  } catch {
    /* la siguiente */
  }
}
let copiado = false;
if (EN_WINDOWS && fichero) {
  const guion = `$ErrorActionPreference='Stop'; Get-Content -Raw -Encoding UTF8 -LiteralPath '${fichero.replace(/'/g, "''")}' | Set-Clipboard`;
  copiado = powershell(guion).status === 0;
  spawn("notepad.exe", [fichero], { detached: true, stdio: "ignore" }).on("error", () => {}).unref();
}
try {
  process.chdir(aqui);
  rmSync(raiz, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
} catch {
  /* se dice abajo */
}
if (existsSync(raiz)) console.log(`\nNo he podido borrar la carpeta de la prueba; puedes borrarla tú: ${raiz}`);
if (!fichero) console.log(`\nNo he podido guardar el informe. Cópialo de aquí:\n\n${informe}`);
console.log(`\n${informe.split("\n").at(-1)}`);
if (fichero) console.log(`Informe guardado en ${fichero}`);
if (copiado) console.log("Ya está copiado: pégalo donde te lo hayan pedido.");
else if (fichero) console.log("No lo he podido copiar solo: ábrelo, selecciona todo (Ctrl+A) y cópialo (Ctrl+C).");
process.exitCode = fallos === 0 ? 0 : 1;
