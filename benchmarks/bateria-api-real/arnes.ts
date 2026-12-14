/**
 * `pnpm bateria:api-real` — BATERÍA DE PRUEBAS CON API DE PAGO REAL (14-12-2026).
 *
 *   (sin banderas)            enseña el plan y los costes estimados; no lee ninguna clave ni gasta nada
 *   --autorizo-gasto-real     lee la clave del llavero y lanza la batería contra los proveedores reales
 *   --seco                    todo contra un proveedor falso local, con un Claude Code de mentira;
 *                             no lee el llavero (usa un `security` de mentira con una clave falsa)
 *   --tope-usd N              tope de gasto de la batería (por defecto 30)
 *   --gateway-bin RUTA        prueba ESE gateway (dist/gateway/bin.js de un build local) en vez del publicado
 *   --version-publicada V     versión de npm del gateway y del SDK publicados (por defecto, la de package.json)
 *   --largo                   añade la sesión de aguante de 60 minutos
 *   --sin-directo             no repite los casos de Claude Code en directo (la mitad de gasto, sin comparación)
 *   --directo-primero         en cada par del grupo a, lanza antes el brazo en directo (el segundo brazo de un par se
 *                             beneficia de la caché de Anthropic que calentó el primero; con dos tiradas, una en cada
 *                             orden, ese sesgo se ve)
 *   --solo a1,b2 | --grupos a,c    solo esos casos o grupos
 *   --dir-trabajo RUTA        dónde van logs, proyectos y el HOME aislado (por defecto benchmarks/out/bateria-api-real/<fecha-hora>)
 *   --informe RUTA            dónde escribir el informe
 *   --puerto-base N           primer puerto local (por defecto 19500)
 *   --claude-bin RUTA         el binario de Claude Code (por defecto, el primer `claude` ejecutable del PATH)
 *
 * LA CLAVE. Solo `secretos.ts` la lee (`security find-generic-password -s
 * untwice-pruebas-anthropic -w`), solo en tiempo de ejecución y solo con
 * --autorizo-gasto-real. Vive en memoria y sale únicamente hacia el entorno del
 * proceso hijo que la usa. Toda salida pasa por el filtro de secretos.
 *
 * EL TOPE. Antes de cada caso se comprueba que su coste estimado cabe; dentro de
 * cada caso manda su techo (lo que queda del tope, como mucho). Tras cada caso se
 * suma el coste medido y se imprime el acumulado. El límite DURO es el del
 * espacio de trabajo en la consola de Anthropic.
 */
import { execFileSync } from "node:child_process";
import { accessSync, constants, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { MATRIZ, type Caso, type Contexto } from "./casos.js";
import { Caja, usd } from "./gasto.js";
import { escribirInforme, type Fila } from "./informe.js";
import { apuntarPidsEn, enFondo, entornoBase, esperarUrl, pararTodo, puertoLibre } from "./procesos.js";
import { barrerSecretos, instalarFiltroGlobal, leerClaveDelLlavero, redactar, SERVICIO_ANTHROPIC, SERVICIO_OPENAI, type Clave } from "./secretos.js";

instalarFiltroGlobal();
// Un error que nadie recoge lo imprime Node por su cuenta, SIN pasar por el filtro: se recoge aquí y sale redactado y corto.
for (const suceso of ["uncaughtException", "unhandledRejection"] as const) {
  process.on(suceso, (e: unknown) => {
    try {
      pararTodo();
      process.stderr.write(`La batería falló (${suceso}): ${redactar(String((e as Error)?.message ?? e)).slice(0, 400)}\n`);
    } finally {
      process.exit(1);
    }
  });
}

const AQUI = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(AQUI, "../..");
const args = process.argv.slice(2);
const bandera = (n: string): boolean => args.includes(`--${n}`);
const valor = (n: string): string | undefined => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const di = (s: string): void => {
  process.stdout.write(`${s}\n`);
};

const CONOCIDAS = ["autorizo-gasto-real", "seco", "tope-usd", "gateway-bin", "version-publicada", "largo", "sin-directo", "directo-primero", "solo", "grupos", "dir-trabajo", "informe", "puerto-base", "claude-bin", "plan"];

function seleccion(): Caso[] {
  const solo = valor("solo")?.split(",").map((s) => s.trim());
  const grupos = valor("grupos")?.split(",").map((s) => s.trim());
  const elegidos = MATRIZ.filter((c) => (!solo || solo.includes(c.id)) && (!grupos || grupos.includes(c.grupo)));
  if (!bandera("directo-primero")) return elegidos;
  // Cada «aNd» pasa delante de su «aN».
  const orden = [...elegidos];
  for (let i = 0; i + 1 < orden.length; i++) {
    if (orden[i + 1]!.id === `${orden[i]!.id}d`) {
      [orden[i], orden[i + 1]] = [orden[i + 1]!, orden[i]!];
      i++;
    }
  }
  return orden;
}

function ensenarPlan(casos: readonly Caso[], tope: number, conLargo: boolean, sinDirecto: boolean): void {
  di("");
  di("MATRIZ DE CASOS (los costes son ESTIMACIONES, no mediciones)");
  let total = 0;
  for (const c of casos) {
    const fuera = (c.requiere === "largo" && !conLargo) || (c.requiere === "directo" && sinDirecto);
    if (!fuera && c.requiere !== "openai") total += c.estimadoUsd;
    di(`  ${c.id.padEnd(4)} ~${usd(c.estimadoUsd, 2).padStart(7)}  (techo ${usd(c.techoUsd, 2)})  ${c.titulo}${c.requiere === "openai" ? "  [solo con clave de OpenAI]" : ""}${fuera ? "  [no se lanza con estas banderas]" : ""}`);
  }
  const openai = casos.filter((c) => c.requiere === "openai").reduce((t, c) => t + c.estimadoUsd, 0);
  di(`  TOTAL ESTIMADO: ~${usd(total, 2)}${openai ? ` (+ ~${usd(openai, 2)} en OpenAI si hay clave)` : ""} · tope del arnés: ${usd(tope, 2)}`);
  di("");
}

/** El primer `claude` EJECUTABLE del PATH (un fichero, no la función de la shell). */
function buscarClaude(): string | null {
  for (const d of [...(process.env["PATH"] ?? "").split(delimiter), join(process.env["HOME"] ?? "", ".local/bin")]) {
    const p = join(d, "claude");
    try {
      accessSync(p, constants.X_OK);
      if (statSync(p).isFile()) return p;
    } catch {
      /* siguiente */
    }
  }
  return null;
}

/** Instala (si falta) el paquete PUBLICADO de npm en la carpeta de salida y devuelve su raíz. */
function paquetePublicado(version: string): string {
  const dir = join(REPO, "benchmarks/out/bateria-api-real", `publicada-${version}`);
  const raiz = join(dir, "node_modules/@bivelio/savings-layer");
  if (!existsSync(join(raiz, "dist/gateway/bin.js"))) {
    mkdirSync(dir, { recursive: true });
    if (!existsSync(join(dir, "package.json"))) writeFileSync(join(dir, "package.json"), '{"name":"bateria-publicada","private":true}\n');
    di(`· instalo @bivelio/savings-layer@${version} de npm en ${dir} (solo la primera vez)`);
    execFileSync("npm", ["install", "--prefix", dir, "--no-audit", "--no-fund", "--ignore-scripts", "--silent", `@bivelio/savings-layer@${version}`], { stdio: ["ignore", "ignore", "ignore"], timeout: 180_000 });
  }
  const instalada = (JSON.parse(readFileSync(join(raiz, "package.json"), "utf8")) as { version: string }).version;
  if (instalada !== version) throw new Error(`se pidió la ${version} y npm dejó la ${instalada}`);
  return raiz;
}

async function principal(): Promise<number> {
  const desconocida = args.find((a) => a.startsWith("--") && !CONOCIDAS.includes(a.slice(2)));
  if (desconocida) {
    di(`Bandera desconocida: ${desconocida}. Las que hay están al principio de benchmarks/bateria-api-real/arnes.ts.`);
    return 2;
  }
  const seco = bandera("seco");
  const autorizado = bandera("autorizo-gasto-real");
  const largo = bandera("largo");
  const sinDirecto = bandera("sin-directo");
  if (bandera("tope-usd") && valor("tope-usd") === undefined) {
    di("--tope-usd necesita una cifra (con punto decimal, p. ej. --tope-usd 1.5).");
    return 2;
  }
  const caja = new Caja(Number(valor("tope-usd") ?? 30));
  const casos = seleccion();
  const pedidos = valor("solo")?.split(",").map((x) => x.trim()) ?? [];
  const noExisten = pedidos.filter((id) => !MATRIZ.some((c) => c.id === id));
  if (noExisten.length) {
    di(`--solo: no existe(n) ${noExisten.join(", ")}. Casos que hay: ${MATRIZ.map((c) => c.id).join(", ")}.`);
    return 2;
  }
  if (casos.length === 0) {
    di("Ningún caso coincide con --solo / --grupos.");
    return 2;
  }
  if (seco && autorizado) {
    di("--seco y --autorizo-gasto-real no van juntos: o ensayo, o gasto real.");
    return 2;
  }

  di("BATERÍA CON API DE PAGO REAL · UnTwice" + (seco ? " · ENSAYO EN SECO (sin proveedores reales, sin llavero)" : ""));
  di(`Tope de gasto de este arnés: ${usd(caja.topeUsd, 2)}. AVISO: este tope es un freno del arnés, no una garantía.`);
  di("El LÍMITE DURO es el del espacio de trabajo de pruebas en la consola de Anthropic: compruébalo antes de lanzar.");
  ensenarPlan(casos, caja.topeUsd, largo, sinDirecto);

  if (!seco && (!autorizado || bandera("plan"))) {
    di("No se ha leído ninguna clave ni se ha gastado nada.");
    di("Para lanzarla de verdad:  pnpm bateria:api-real --autorizo-gasto-real");
    di("Para ensayarla sin gastar: pnpm bateria:api-real --seco");
    return 0;
  }

  // ── La carpeta de trabajo y el HOME aislado ──────────────────────────────
  const ahora = new Date();
  const sello = ahora.toISOString().replace(/[:T]/g, "-").slice(0, 19);
  const dir = resolve(valor("dir-trabajo") ?? join(REPO, "benchmarks/out/bateria-api-real", `${seco ? "seco" : "real"}-${sello}`));
  const home = join(dir, "home");
  mkdirSync(join(home, ".claude"), { recursive: true });
  mkdirSync(join(dir, "logs"), { recursive: true });
  apuntarPidsEn(join(dir, "pids.txt"));
  di(`Carpeta de trabajo: ${dir}`);

  // ── La clave: solo aquí, solo ahora ─────────────────────────────────────
  const security = seco ? join(AQUI, "seco/security-falso.mjs") : "/usr/bin/security";
  const leida = await leerClaveDelLlavero(SERVICIO_ANTHROPIC, security);
  if (!leida.ok) {
    di(`NO HAY CLAVE: ${leida.motivo}.`);
    di(`Guárdala tú (pide la clave por teclado, no queda en el historial):  security add-generic-password -U -a "$USER" -s ${SERVICIO_ANTHROPIC} -w`);
    di("No se ha gastado nada.");
    return 3;
  }
  const claveAnthropic: Clave = leida.clave;
  const leidaOpenAI = await leerClaveDelLlavero(SERVICIO_OPENAI, security);
  const claveOpenAI = leidaOpenAI.ok ? leidaOpenAI.clave : null;
  di(`Clave de Anthropic: leída del llavero${seco ? " DE MENTIRA (clave falsa de ensayo)" : ""} (${String(claveAnthropic)}). Clave de OpenAI: ${claveOpenAI ? "leída" : "no hay; el caso de gpt-4o-mini no se lanza"}.`);

  // ── El gateway y el SDK bajo prueba ─────────────────────────────────────
  const version = valor("version-publicada") ?? (JSON.parse(readFileSync(join(REPO, "package.json"), "utf8")) as { version: string }).version;
  const publicado = paquetePublicado(version);
  const gatewayLocal = valor("gateway-bin");
  if (gatewayLocal && !existsSync(gatewayLocal)) {
    di(`--gateway-bin: no existe ${gatewayLocal}`);
    return 2;
  }
  const gatewayBin = gatewayLocal ? resolve(gatewayLocal) : join(publicado, "dist/gateway/bin.js");
  const gatewayEtiqueta = gatewayLocal ? `build local (${resolve(gatewayLocal)})` : `publicado en npm (@bivelio/savings-layer ${version})`;

  let claudeCmd: string[];
  let claudeEtiqueta: string;
  if (seco) {
    claudeCmd = [process.execPath, join(AQUI, "seco/claude-falso.mjs")];
    claudeEtiqueta = "de mentira (seco/claude-falso.mjs)";
  } else {
    const bin = valor("claude-bin") ?? buscarClaude();
    if (!bin) {
      di("No encuentro el binario de Claude Code en el PATH. Pásalo con --claude-bin. No se ha gastado nada.");
      return 2;
    }
    claudeCmd = [bin];
    let v = "versión desconocida";
    try {
      v = execFileSync(bin, ["--version"], { encoding: "utf8", timeout: 20_000, env: entornoBase(home) }).trim().slice(0, 60);
    } catch {
      /* sin versión */
    }
    claudeEtiqueta = `${bin} (${v})`;
  }

  let puerto = Number(valor("puerto-base") ?? 19500);
  const reservados = (p: number) => p >= 8402 && p <= 8410;
  const siguientePuerto = (): number => {
    do puerto++;
    while (reservados(puerto));
    return puerto;
  };

  // ── En seco: el proveedor falso ─────────────────────────────────────────
  let proveedorFalso: string | null = null;
  if (seco) {
    while (!(await puertoLibre(puerto))) puerto++;
    const p = puerto;
    const f = enFondo({ nombre: "proveedor-falso", cmd: process.execPath, args: [join(AQUI, "seco/proveedor-falso.mjs"), String(p)], env: entornoBase(home), log: join(dir, "logs", "proveedor-falso.log") });
    proveedorFalso = `http://127.0.0.1:${p}`;
    if (!(await esperarUrl(`${proveedorFalso}/_falso/estado`, 10_000))) {
      di(`El proveedor falso no arrancó en el puerto ${p}.`);
      await f.parar();
      return 4;
    }
    di(`Proveedor falso en ${proveedorFalso} (pid ${f.pid}).`);
  }

  const ctx: Contexto = {
    seco, largo, sinDirecto, repo: REPO, dir, home, claveAnthropic, claveOpenAI, caja, gatewayBin, gatewayEtiqueta,
    adaptadorPublicado: join(publicado, "dist/adapters/anthropic-sdk.js"),
    claudeCmd, proveedorFalso, siguientePuerto, di,
  };

  // ── Los casos, uno tras otro ────────────────────────────────────────────
  const filas: Fila[] = [];
  const t0 = Date.now();
  let interrumpida = false;
  let motivoDeParada = "la batería se interrumpió antes";
  const alInterrumpir = (): void => {
    interrumpida = true;
    di("\nInterrumpida: paro los procesos que lancé y escribo el informe con lo que hay.");
    pararTodo();
  };
  process.once("SIGINT", alInterrumpir);
  process.once("SIGTERM", alInterrumpir);

  for (const caso of casos) {
    const motivo = interrumpida
      ? motivoDeParada
      : caso.requiere === "largo" && !largo
        ? "solo con --largo"
        : caso.requiere === "directo" && sinDirecto
          ? "lanzada con --sin-directo"
          : caso.requiere === "openai" && !claveOpenAI
            ? `no hay clave «${SERVICIO_OPENAI}» en el llavero`
            : !caja.cabe(caso.estimadoUsd)
              ? `no cabe en el tope: quedan ${usd(caja.restanteUsd, 2)} y se estima en ${usd(caso.estimadoUsd, 2)}`
              : null;
    if (motivo) {
      di(`— ${caso.id} · ${caso.titulo}: NO SE EJECUTA (${motivo}).`);
      filas.push({ caso, resultado: null, noEjecutado: motivo });
      continue;
    }
    const techo = caja.techoPara(caso.techoUsd);
    di(`▶ ${caso.id} · ${caso.titulo}  (estimado ~${usd(caso.estimadoUsd, 2)}, techo ${usd(techo, 2)})`);
    let resultado;
    try {
      resultado = await caso.ejecutar(ctx, techo);
    } catch (e) {
      // Un error del arnés no debe tumbar la batería ni filtrar nada: mensaje corto y redactado.
      resultado = {
        estado: "fallo" as const,
        resumen: `El arnés falló en este caso: ${redactar(String((e as Error)?.message ?? e)).slice(0, 300)}`,
        // Sin contador fiable se apunta el techo entero: el tope prefiere pasarse de prudente.
        costeUsd: seco ? 0 : techo,
        fuenteDelCoste: "sin contador: se apunta el techo del caso como peor caso",
        ...(seco ? {} : { costeNoMedido: true }),
        detalles: {},
      };
    }
    const apunte = caja.apuntar(caso.id, resultado.costeUsd, resultado.fuenteDelCoste);
    filas.push({ caso, resultado, apunte });
    di(`  ${resultado.estado.toUpperCase()} · ${resultado.resumen}`);
    di(`  ${resultado.costeNoMedido ? "coste APUNTADO (techo, NO medido)" : "coste medido"} ${usd(resultado.costeUsd)} · GASTO ACUMULADO ${usd(caja.acumuladoUsd)} de ${usd(caja.topeUsd, 2)}`);
    if (caja.restanteUsd <= 0) di("  TOPE ALCANZADO: no se lanza ningún caso más.");
    if (resultado.estado === "invalido" && !interrumpida) {
      // Si una sesión no usó la clave, las siguientes tampoco medirían lo que dicen: no se gasta más.
      interrumpida = true;
      motivoDeParada = `el caso ${caso.id} salió NO VÁLIDO (no midió tráfico con clave de API); no se lanza nada más hasta revisarlo`;
      di(`  LA BATERÍA SE PARA AQUÍ: ${motivoDeParada}.`);
    }
  }

  if (proveedorFalso) {
    // Solo huellas (sha256) y contadores: sirve a la prueba de fugas para demostrar que la clave llegó hasta aquí.
    const estado = await fetch(`${proveedorFalso}/_falso/estado`).then((r) => r.text()).catch(() => "{}");
    writeFileSync(join(dir, "proveedor-falso-estado.json"), estado);
  }
  const parados = pararTodo();
  if (parados.length) di(`Procesos parados por PID al acabar: ${parados.join(", ")}.`);

  // ── El informe ──────────────────────────────────────────────────────────
  const fecha = ahora.toISOString().slice(0, 10);
  let rutaInforme = resolve(
    valor("informe") ?? (seco ? join(dir, `${fecha}-bateria-api-real-ENSAYO-EN-SECO.md`) : join(process.env["HOME"] ?? dir, "Documents/unTwice/incidencias", `${fecha}-bateria-api-real.md`)),
  );
  // Un informe anterior (el humo, la tirada con la otra versión del gateway) no se pisa.
  for (let n = 2; existsSync(rutaInforme) && n < 100; n++) rutaInforme = rutaInforme.replace(/(-\d+)?\.md$/, `-${n}.md`);
  const noMedidoUsd = filas.reduce((t, f) => t + (f.resultado?.costeNoMedido ? (f.apunte?.usd ?? 0) : 0), 0);
  const informe = redactar(
    escribirInforme({
      fecha: `${fecha.slice(8, 10)}-${fecha.slice(5, 7)}-${fecha.slice(0, 4)}`,
      seco, topeUsd: caja.topeUsd, gastoUsd: caja.acumuladoUsd, noMedidoUsd, directoPrimero: bandera("directo-primero"), gateway: gatewayEtiqueta, claudeCode: claudeEtiqueta,
      comando: `pnpm bateria:api-real ${args.join(" ")}`.trim(), conOpenAI: claveOpenAI !== null, largo, dir, filas, minutos: (Date.now() - t0) / 60_000,
    }),
  );
  mkdirSync(dirname(rutaInforme), { recursive: true });
  writeFileSync(rutaInforme, informe);
  writeFileSync(join(dir, "resultados.json"), redactar(JSON.stringify({ seco, gateway: gatewayEtiqueta, topeUsd: caja.topeUsd, gastoUsd: caja.acumuladoUsd, apuntes: caja.apuntes, casos: filas.map((f) => ({ id: f.caso.id, titulo: f.caso.titulo, noEjecutado: f.noEjecutado ?? null, resultado: f.resultado })) }, null, 2)));
  // El barrido final: lo que los hijos escribieron ELLOS en disco no pasó por el filtro.
  const barrido = barrerSecretos([dir, join(REPO, "benchmarks/out/gsm8k"), rutaInforme]);
  di("");
  di(
    barrido.tachados.length === 0
      ? `Barrido de secretos: ${barrido.revisados} ficheros revisados, la clave no está en ninguno.`
      : `BARRIDO DE SECRETOS: la clave (o un trozo) estaba en ${barrido.tachados.length} fichero(s) escritos por un proceso hijo y se ha TACHADO: ${barrido.tachados.slice(0, 8).join(", ")}. Dalo por expuesta en este Mac: revócala en la consola.`,
  );
  if (barrido.sinRevisar.length) di(`Barrido de secretos: ${barrido.sinRevisar.length} fichero(s) SIN REVISAR (demasiado grandes o ilegibles): ${barrido.sinRevisar.slice(0, 5).join(", ")}.`);
  di(`GASTO APUNTADO TOTAL: ${usd(caja.acumuladoUsd)} de ${usd(caja.topeUsd, 2)}${noMedidoUsd > 0 ? ` (de ellos ${usd(noMedidoUsd)} son techos apuntados sin contador, NO medidos)` : ""}${seco ? " (falso: ensayo en seco)" : ""}.`);
  di(`Informe: ${rutaInforme}`);
  di(`Detalle en JSON y logs: ${dir}`);
  const malos = filas.filter((f) => f.resultado && f.resultado.estado !== "ok").length;
  return malos > 0 ? 1 : 0;
}

principal()
  .then((codigo) => {
    pararTodo();
    setTimeout(() => process.exit(codigo), 300);
  })
  .catch((e) => {
    pararTodo();
    process.stderr.write(`La batería falló: ${redactar(String((e as Error)?.message ?? e)).slice(0, 400)}\n`);
    setTimeout(() => process.exit(1), 300);
  });
