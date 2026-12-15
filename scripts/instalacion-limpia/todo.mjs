// LA MISMA PRUEBA QUE instalacion-windows.yml, EN EL ORDENADOR DE UNA PERSONA.
// En PowerShell o en cmd, con Node 20.19 o posterior:
//
//   curl.exe -L -o prueba.mjs <URL de este fichero en raw.githubusercontent.com>
//   node prueba.mjs
//
// Baja el resto de los scripts, lo hace todo en una carpeta temporal que borra al
// acabar (tampoco deja el paquete instalado global) y escribe un informe corto:
// en el Escritorio y en el portapapeles. Sin claves y sin gasto.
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
const env = {};
for (const [nombre, valor] of Object.entries(process.env)) {
  if (!/^(BIVELIO|BVSALA|ANTHROPIC|OPENAI|CLAUDE|npm_config)_/i.test(nombre) && nombre.toUpperCase() !== "PATH") env[nombre] = valor;
}
// La carpeta de Node se queda siempre: con nvm, npm y un claude global viven ahí mismo.
const deNode = dirname(process.execPath);
const sinClaude = (dir) => dir && !["claude", "claude.exe", "claude.cmd"].some((f) => existsSync(join(dir, f)));
const delUsuario = (process.env.PATH ?? "").split(delimiter).filter(sinClaude);
env.PATH = [EN_WINDOWS ? global_ : join(global_, "bin"), ...delUsuario, deNode].join(delimiter);
env.npm_config_prefix = global_;
env.PYTHONUTF8 = "1";

const lineas = [];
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
      const hay = spawnSync("python -c \"import sys; sys.exit(sys.version_info < (3, 10))\"", { shell: true, env }).status === 0;
      const python = resolve(app, EN_WINDOWS ? "py/Scripts/python.exe" : "py/bin/python");
      const listo = hay && orden("python -m venv py") && orden(`"${python}" -m pip install bivelio-savings-layer openai anthropic`);
      if (!hay) lineas.push("--     Python 3.10 o posterior no está instalado: esa parte no se prueba");
      paso("gateway", "gateway.mjs", ...(listo ? [python] : []));
    }
    if (EN_WINDOWS) {
      const compilar =
        "New-Item -ItemType Directory -Force con-exe, con-shim | Out-Null; " +
        "Set-Content -Encoding Ascii con-shim\\claude.cmd '@echo off'; " +
        "Add-Type -TypeDefinition (Get-Content -Raw -Encoding UTF8 claude-simulado.cs) " +
        "-OutputAssembly (Join-Path (Get-Location) 'con-exe\\claude.exe') -OutputType ConsoleApplication";
      const r = spawnSync("powershell.exe", ["-NoProfile", "-Command", compilar], { cwd: app, env, encoding: "utf8" });
      if (existsSync(join(app, "con-exe", "claude.exe"))) paso("bvsala claude", "agente.mjs");
      else anotar(false, "claude.exe simulado (fallo de la prueba, no de UnTwice)", `${r.stderr ?? r.error}`.slice(0, 800));
    }
    if (orden("npm i -g @bivelio/savings-layer@latest")) paso("CLI", "cli.mjs");
  }
} catch (err) {
  anotar(false, "la prueba se paró", String(err?.stack ?? err));
}

const fallos = lineas.filter((l) => l.startsWith("FALLA")).length;
const total = lineas.filter((l) => /^(BIEN|FALLA)/.test(l)).length;
const informe = [
  "=== PRUEBA DE UNTWICE ===",
  `${nombreDelSistema()} ${release()} · ${process.platform} ${process.arch} · Node ${process.version} · ${new Date().toISOString()}`,
  ...lineas,
  fallos === 0 ? `RESULTADO: TODO BIEN (${total} de ${total})` : `RESULTADO: FALLAN ${fallos} DE ${total}`,
].join("\n");

const ps = (guion) => spawnSync("powershell.exe", ["-NoProfile", "-Command", guion], { encoding: "utf8" }).stdout?.trim();
const escritorio = EN_WINDOWS ? ps("[Console]::OutputEncoding=[Text.Encoding]::UTF8; [Environment]::GetFolderPath('Desktop')") : "";
const fichero = join(escritorio && existsSync(escritorio) ? escritorio : aqui, "resultado-untwice.txt");
writeFileSync(fichero, `﻿${informe.replace(/\n/g, "\r\n")}\r\n`); // con BOM: Bloc de notas y PowerShell 5.1 lo leen bien
if (EN_WINDOWS) {
  ps(`Get-Content -Raw -Encoding UTF8 -LiteralPath '${fichero.replace(/'/g, "''")}' | Set-Clipboard`);
  spawn("notepad.exe", [fichero], { detached: true, stdio: "ignore" }).on("error", () => {}).unref();
}
try {
  process.chdir(aqui);
  rmSync(raiz, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
} catch {
  /* un antivirus puede tenerla abierta: es una carpeta temporal */
}
console.log(`\n${informe.split("\n").at(-1)}`);
console.log(`Informe guardado en ${fichero}${EN_WINDOWS ? " y copiado al portapapeles: pégalo donde te lo hayan pedido." : ""}`);
process.exitCode = fallos === 0 ? 0 : 1;
