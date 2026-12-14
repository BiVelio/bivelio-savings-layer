/**
 * `pnpm bateria:api-real:fugas` — PRUEBA DE QUE LA CLAVE NO SE ESCAPA.
 *
 * Lanza el ensayo en seco completo con una clave falsa evidente, inyectada por la
 * MISMA vía que la real (un `security` de mentira → memoria del arnés → entorno
 * del hijo), y además con un hijo que se porta mal a propósito y la imprime
 * (BATERIA_SECO_FUGA=1). Mientras corre, mira `ps` varias veces por segundo.
 * Al acabar comprueba que la clave:
 *   1. llegó de verdad al proveedor falso (por su sha256: si no, la prueba no probaría nada);
 *   2. no está en la salida del arnés (stdout + stderr);
 *   3. no está en ningún fichero de la carpeta de trabajo (logs, informe, JSON, proyectos, HOME);
 *   4. no apareció en la línea de órdenes de ningún proceso (`ps`);
 *   5. y que el filtro borró lo que el hijo indiscreto imprimió.
 * No lee el llavero ni llama a ningún proveedor. Sin coste.
 */
import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const AQUI = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(AQUI, "../..");
// A trozos, igual que en security-falso.mjs: la clave entera no está escrita en ningún fichero.
const CLAVES = { anthropic: ["sk-ant-", "fake-", "PRUEBA", "-0000"].join(""), openai: ["sk-", "fake-", "OPENAI-", "PRUEBA", "-0000"].join("") };
const sha = (s: string): string => createHash("sha256").update(s).digest("hex");
const arg = (n: string): string | undefined => (process.argv.includes(`--${n}`) ? process.argv[process.argv.indexOf(`--${n}`) + 1] : undefined);
const dir = resolve(arg("dir-trabajo") ?? join(REPO, "benchmarks/out/bateria-api-real", `fugas-${Date.now()}`));
const extra = [...(arg("casos") ? ["--solo", arg("casos")!] : []), ...(arg("puerto-base") ? ["--puerto-base", arg("puerto-base")!] : [])];

function ps(opciones: string[]): Promise<string> {
  return new Promise((r) => execFile("/bin/ps", opciones, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }, (_e, out) => r(out ?? "")));
}
const contiene = (texto: string): boolean => Object.values(CLAVES).some((k) => texto.includes(k));

function ficheros(raiz: string): string[] {
  const todos: string[] = [];
  const andar = (d: string): void => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      const st = statSync(p, { throwIfNoEntry: false });
      if (!st) continue;
      if (st.isDirectory()) andar(p);
      else if (st.isFile()) todos.push(p);
    }
  };
  andar(raiz);
  return todos;
}

async function principal(): Promise<number> {
  mkdirSync(dirname(dir), { recursive: true });
  let salida = "";
  let muestrasArgv = 0;
  let fugasArgv = 0;
  let muestrasEntorno = 0;
  let vistasEnEntorno = 0;
  const hijo = spawn(join(REPO, "node_modules/.bin/tsx"), [join(AQUI, "arnes.ts"), "--seco", "--largo", "--dir-trabajo", dir, ...extra], {
    cwd: REPO,
    env: { ...process.env, BATERIA_SECO_FUGA: "1" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  hijo.stdout.on("data", (d: Buffer) => (salida += d.toString("utf8")));
  hijo.stderr.on("data", (d: Buffer) => (salida += d.toString("utf8")));
  let vivo = true;
  const fin = new Promise<number | null>((r) => hijo.once("close", (c) => ((vivo = false), r(c))));
  // La salida de `ps` se mira en memoria y se tira: no se guarda ni se imprime (puede traer cosas de otros procesos).
  while (vivo) {
    const argv = await ps(["-axww", "-o", "command="]);
    muestrasArgv++;
    if (contiene(argv)) fugasArgv++;
    if (muestrasArgv % 4 === 0) {
      const conEntorno = await ps(["-axwwE", "-o", "command="]);
      muestrasEntorno++;
      if (contiene(conEntorno)) vistasEnEntorno++;
    }
    await new Promise((r) => setTimeout(r, 120));
  }
  const codigo = await fin;

  const estado = existsSync(join(dir, "proveedor-falso-estado.json"))
    ? (JSON.parse(readFileSync(join(dir, "proveedor-falso-estado.json"), "utf8")) as { peticiones?: number; huellasDeCredencial?: Record<string, number> })
    : {};
  const llegadas = estado.huellasDeCredencial?.[sha(CLAVES.anthropic)] ?? 0;
  const otras = Object.entries(estado.huellasDeCredencial ?? {}).filter(([h]) => h !== sha(CLAVES.anthropic)).length;

  const lista = existsSync(dir) ? ficheros(dir) : [];
  // También lo que el arnés de GSM8K deja fuera de la carpeta de trabajo.
  for (const f of ["benchmarks/out/gsm8k/seco.json"]) if (existsSync(join(REPO, f))) lista.push(join(REPO, f));
  const conFuga = lista.filter((f) => contiene(readFileSync(f).toString("latin1")));
  const logsDeClaude = lista.filter((f) => /logs\/claude-.*\.log$/.test(f));
  const redactados = logsDeClaude.reduce((t, f) => t + (readFileSync(f, "utf8").match(/\[redactado\]/g)?.length ?? 0), 0);
  const informe = lista.find((f) => f.endsWith("ENSAYO-EN-SECO.md"));

  const pruebas: [string, boolean, string][] = [
    ["El ensayo en seco terminó bien", codigo === 0, `código de salida ${String(codigo)}`],
    ["La clave falsa llegó de verdad al proveedor falso", llegadas > 0 && otras === 0, `${llegadas} peticiones con su sha256, ${otras} con otra credencial, de ${estado.peticiones ?? 0}`],
    ["No está en la salida del arnés (stdout + stderr)", !contiene(salida), `${salida.length} caracteres revisados`],
    ["No está en ningún fichero (logs, informe, JSON, proyectos, HOME)", conFuga.length === 0, conFuga.length === 0 ? `${lista.length} ficheros revisados` : `EN: ${conFuga.slice(0, 5).join(", ")}`],
    ["No apareció en la línea de órdenes de ningún proceso (ps)", fugasArgv === 0 && muestrasArgv > 20, `${muestrasArgv} muestras de ps, ${fugasArgv} con la clave`],
    // El barrido final del arnés tacha lo que encuentre en disco: si tuvo que tachar algo, el filtro NO bastó y eso es una fuga.
    ["El barrido final del arnés no tuvo que tachar nada", /Barrido de secretos: \d+ ficheros revisados, la clave no está en ninguno/.test(salida) && !salida.includes("BARRIDO DE SECRETOS"), "lo dice la salida del arnés"],
    ["El filtro borró lo que el hijo indiscreto imprimió", redactados > 0, `${redactados} «[redactado]» en ${logsDeClaude.length} logs de Claude Code`],
    ["Se escribió el informe", informe !== undefined, informe ?? "no hay informe"],
  ];
  process.stdout.write("\nPRUEBA DE FUGAS DE LA CLAVE (clave falsa de ensayo, inyectada por la misma vía que la real)\n");
  for (const [nombre, ok, detalle] of pruebas) process.stdout.write(`  ${ok ? "PASA " : "FALLA"}  ${nombre} — ${detalle}\n`);
  process.stdout.write(
    `  (informativo) En el ENTORNO de los procesos hijos sí se ve, para el mismo usuario del Mac: ${vistasEnEntorno} de ${muestrasEntorno} muestras de «ps -E». ` +
      "Es lo esperado: pasarla por el entorno del hijo es la vía pedida. No se ve desde otras cuentas sin ser administrador.\n",
  );
  process.stdout.write(`  Carpeta revisada: ${dir}\n`);
  return pruebas.every(([, ok]) => ok) ? 0 : 1;
}

principal().then((c) => process.exit(c));
