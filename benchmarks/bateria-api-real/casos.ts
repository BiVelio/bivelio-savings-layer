/**
 * LA MATRIZ DE CASOS de la batería con API real, y cómo se ejecuta cada uno.
 *
 * Cada caso declara qué comprueba, su coste ESTIMADO (una estimación, basada en
 * las sesiones de suscripción del 14-12-2026 y en las tiradas publicadas de
 * GSM8K; el porqué de cada cifra va en `baseDeLaEstimacion`) y un TECHO propio que
 * el caso hace cumplir por dentro (`--max-budget-usd` de Claude Code,
 * `--presupuesto` del arnés de GSM8K o el freno del cliente).
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import type { Caja } from "./gasto.js";
import { costeDeUso, precioDe, type UsoAnthropic } from "./precios.js";
import { ejecutar, enFondo, entornoBase, esperarUrl, leerJson, puertoLibre } from "./procesos.js";
import type { Clave } from "./secretos.js";
import { TAREA_CORTA, TAREA_LARGA, TAREA_MEDIA, TAREA_SUBAGENTES } from "./tareas.js";

export interface Contexto {
  seco: boolean;
  largo: boolean;
  sinDirecto: boolean;
  /** Raíz del repositorio. */
  repo: string;
  /** Carpeta de trabajo de esta ejecución (logs, proyectos, HOME aislado). */
  dir: string;
  home: string;
  claveAnthropic: Clave;
  claveOpenAI: Clave | null;
  caja: Caja;
  /** `bin.js` del gateway bajo prueba y cómo llamarlo en el informe. */
  gatewayBin: string;
  gatewayEtiqueta: string;
  /** El adaptador del SDK oficial dentro del paquete publicado. */
  adaptadorPublicado: string;
  /** Cómo se lanza Claude Code (el binario real, o `node claude-falso.mjs` en seco). */
  claudeCmd: readonly string[];
  /** URL del proveedor falso (solo en seco). */
  proveedorFalso: string | null;
  siguientePuerto(): number;
  di(linea: string): void;
}

export type Estado = "ok" | "fallo" | "invalido" | "omitido";

export interface Resultado {
  estado: Estado;
  /** Una o dos frases en español llano. */
  resumen: string;
  costeUsd: number;
  fuenteDelCoste: string;
  /**
   * `true` cuando `costeUsd` NO es una medición sino el techo del caso, apuntado como
   * peor caso porque faltó un contador. El informe no lo puede llamar «medido».
   */
  costeNoMedido?: boolean;
  /** Tokens de la sesión según Claude Code, para comparar dos brazos sin el efecto de la caché. */
  tokens?: { modelo: string; entrada: number; cacheEscrita: number; cacheLeida: number; salida: number; costeSinCacheUsd: number | null } | null;
  /** Lo que el gateway o la capa ACREDITAN como ahorro (su propio recibo). */
  ahorroAcreditadoUsd?: number | null;
  /** El ahorro REAL medido contra el brazo de comparación, en proporción (0,31 = 31 %). */
  ahorroRealMedido?: number | null;
  /** Frase sobre si coincide con lo anunciado, con la cita. */
  frenteALoAnunciado?: string;
  detalles: Record<string, unknown>;
}

export interface Caso {
  id: string;
  grupo: "a" | "b" | "c" | "d" | "e";
  titulo: string;
  queComprueba: string;
  estimadoUsd: number;
  techoUsd: number;
  baseDeLaEstimacion: string;
  /** Solo se ejecuta si… */
  requiere?: "openai" | "largo" | "directo";
  ejecutar(ctx: Contexto, techoUsd: number): Promise<Resultado>;
}

// ── El gateway ────────────────────────────────────────────────────────────

interface ResumenDelGateway {
  sessions: {
    requests: { total: number; metered: number; notMetered: number; pending: number };
    costByBasis: Record<string, { requests: number; actualUsd: number; baselineUsd: number; netSavingsUsd: number }>;
    notMeteredReasons: Record<string, number>;
    models: Record<string, number>;
  }[];
}

export interface Recibos {
  /** De `GET /_bvsala/v1/summary`: solo las peticiones que pidieron recibo. */
  conRecibo: { total: number; medidas: number; noMedidas: number; actualUsd: number; netoUsd: number; netoPorBase: Record<string, number>; motivosDeNoMedida: Record<string, number> } | null;
  /** Del log del gateway: TODAS las peticiones que pasaron. */
  log: { medidas: number; usd: number; entrada: number; cacheEscrita: number; cacheEscrita1h: number; cacheLeida: number; salida: number; noMedidas: number; motivosDeNoMedida: string[]; coalescidas: number; sombra: number; suscripcion: number; sinCreditoPorUpstream: number };
  vivoAlFinal: boolean;
  version: string | null;
}

/** Lee del log del gateway (ya filtrado) las líneas de petición. Pura. */
export function leerLogDelGateway(texto: string): Recibos["log"] {
  const r: Recibos["log"] = { medidas: 0, usd: 0, entrada: 0, cacheEscrita: 0, cacheEscrita1h: 0, cacheLeida: 0, salida: 0, noMedidas: 0, motivosDeNoMedida: [], coalescidas: 0, sombra: 0, suscripcion: 0, sinCreditoPorUpstream: 0 };
  for (const cruda of texto.split("\n")) {
    // El build 1.2.9 antepone la hora a cada línea; el publicado 1.2.8, no.
    const l = cruda.replace(/^\d{4}-\d\d-\d\dT[\d:.]+Z\s+/, "");
    if (l.includes("measure (shadow)")) {
      r.sombra++;
      continue;
    }
    if (!l.startsWith("[gateway] ")) continue;
    const m = l.match(/\$([0-9.]+) \(in (\d+), cache↑(\d+)(?: \(1h (\d+)\))? cache↓(\d+), out (\d+)\)/);
    if (m) {
      r.medidas++;
      r.usd += Number(m[1]);
      r.entrada += Number(m[2]);
      r.cacheEscrita += Number(m[3]);
      r.cacheEscrita1h += Number(m[4] ?? 0);
      r.cacheLeida += Number(m[5]);
      r.salida += Number(m[6]);
      if (l.includes("COALESCED")) r.coalescidas++;
      if (l.includes("subscription traffic")) r.suscripcion++;
      if (l.includes("unofficial upstream")) r.sinCreditoPorUpstream++;
    } else if (l.includes("not metered")) {
      r.noMedidas++;
      const motivo = l.slice(l.indexOf("not metered") + 13).slice(0, 110);
      if (!r.motivosDeNoMedida.includes(motivo) && r.motivosDeNoMedida.length < 5) r.motivosDeNoMedida.push(motivo);
    }
  }
  return r;
}

/** Arranca un gateway propio para un caso, ejecuta `f` contra él y devuelve sus recibos. */
export async function conGateway<T>(ctx: Contexto, nombre: string, opciones: Record<string, string>, f: (url: string) => Promise<T>): Promise<{ valor: T; recibos: Recibos }> {
  // Un puerto que ya tiene dueño no se usa: las peticiones (con la clave) irían al proceso ajeno.
  let puerto = ctx.siguientePuerto();
  for (let i = 0; i < 50 && !(await puertoLibre(puerto)); i++) puerto = ctx.siguientePuerto();
  if (!(await puertoLibre(puerto))) throw new Error(`no encuentro un puerto local libre para el gateway de «${nombre}»`);
  const url = `http://127.0.0.1:${puerto}`;
  const log = join(ctx.dir, "logs", `gateway-${nombre}.log`);
  // El gateway NO recibe ninguna clave: la credencial viaja en las cabeceras del cliente.
  const g = enFondo({
    nombre: `gateway-${nombre}`,
    cmd: process.execPath,
    args: [ctx.gatewayBin, "gateway", "--port", String(puerto), ...(ctx.proveedorFalso ? ["--upstream", ctx.proveedorFalso] : [])],
    env: { ...entornoBase(ctx.home), BVSALA_GATEWAY_LOG: "1", ...opciones },
    log,
  });
  try {
    if (!(await esperarUrl(`${url}/_bvsala/v1/status`, 20_000))) throw new Error(`el gateway de «${nombre}» no arrancó en el puerto ${puerto} (mira ${log})`);
    // Quien contesta tiene que ser NUESTRO hijo: si murió (p. ej. no pudo abrir el puerto), el que responde es otro.
    await new Promise((r) => setTimeout(r, 250));
    if (!g.vivo()) throw new Error(`el gateway de «${nombre}» murió al arrancar y en el puerto ${puerto} contesta otro proceso: no se envía nada (mira ${log})`);
    const estado = await leerJson<{ version?: string }>(`${url}/_bvsala/v1/status`);
    const valor = await f(url);
    await new Promise((r) => setTimeout(r, 400));
    const vivo = g.vivo();
    const resumen = vivo ? await leerJson<ResumenDelGateway>(`${url}/_bvsala/v1/summary`) : null;
    await g.parar();
    await new Promise((r) => setTimeout(r, 150));
    let conRecibo: Recibos["conRecibo"] = null;
    if (resumen) {
      conRecibo = { total: 0, medidas: 0, noMedidas: 0, actualUsd: 0, netoUsd: 0, netoPorBase: {}, motivosDeNoMedida: {} };
      for (const s of resumen.sessions ?? []) {
        conRecibo.total += s.requests.total;
        conRecibo.medidas += s.requests.metered;
        conRecibo.noMedidas += s.requests.notMetered;
        for (const [base, c] of Object.entries(s.costByBasis ?? {})) {
          conRecibo.actualUsd += c.actualUsd;
          conRecibo.netoUsd += c.netSavingsUsd;
          conRecibo.netoPorBase[base] = (conRecibo.netoPorBase[base] ?? 0) + c.netSavingsUsd;
        }
        for (const [m, n] of Object.entries(s.notMeteredReasons ?? {})) conRecibo.motivosDeNoMedida[m] = (conRecibo.motivosDeNoMedida[m] ?? 0) + n;
      }
    }
    return { valor, recibos: { conRecibo, log: leerLogDelGateway(existsSync(log) ? readFileSync(log, "utf8") : ""), vivoAlFinal: vivo, version: estado?.version ?? null } };
  } finally {
    await g.parar();
  }
}

// ── Claude Code ───────────────────────────────────────────────────────────

export interface SesionDeClaude {
  ok: boolean;
  codigo: number | null;
  cortadaPorPlazo: boolean;
  ms: number;
  /** `total_cost_usd` de Claude Code (lo que él calcula con el usage de Anthropic). */
  costeUsd: number | null;
  turnos: number | null;
  /** De dónde dice Claude Code que sacó la credencial (línea `system/init`). */
  origenDeLaClave: string | null;
  uso: UsoAnthropic | null;
  error: string | null;
  respuesta: string;
  /** Coste estimado EN VIVO por el arnés con el usage de cada mensaje (a precio de lista); es un suelo. */
  costeEnVivoUsd: number;
}

/**
 * EL VIGILANTE DE GASTO EN VIVO de una sesión de Claude Code. `--max-budget-usd` solo
 * se comprueba entre turnos y varios subagentes pueden gastar a la vez; este contador
 * suma el usage de cada mensaje `assistant` de la salida `stream-json` (una vez por
 * id de mensaje, quedándose con el mayor) y permite parar la sesión si se pasa.
 * Es un SUELO: el usage de un mensaje a medias trae pocos tokens de salida. Pura.
 */
export function contadorEnVivo(modelo: string): { alimentar(trozo: string): number; total(): number } {
  const porMensaje = new Map<string, number>();
  let resto = "";
  let total = 0;
  return {
    alimentar(trozo: string): number {
      resto += trozo;
      const corte = resto.lastIndexOf("\n");
      if (corte < 0) return total;
      const lineas = resto.slice(0, corte).split("\n");
      resto = resto.slice(corte + 1);
      for (const l of lineas) {
        if (!l.startsWith("{") || !l.includes('"assistant"')) continue;
        try {
          const j = JSON.parse(l) as { type?: string; message?: { id?: string; model?: string; usage?: UsoAnthropic } };
          if (j.type !== "assistant" || !j.message?.id || !j.message.usage) continue;
          const c = costeDeUso(j.message.model ?? modelo, j.message.usage) ?? costeDeUso(modelo, j.message.usage) ?? 0;
          const antes = porMensaje.get(j.message.id) ?? 0;
          if (c > antes) {
            porMensaje.set(j.message.id, c);
            total += c - antes;
          }
        } catch {
          /* línea ilegible */
        }
      }
      return total;
    },
    total: () => total,
  };
}

/**
 * Lo que se apunta en la caja. Si falta un contador fiable (la sesión no escribió su
 * línea de resultado, el cliente no devolvió nada), se apunta el TECHO del caso como
 * peor caso —o lo medido, si es más— y se marca como no medido. Pura.
 */
export function costeParaLaCaja(medidoUsd: number, hayContador: boolean, techoUsd: number): { usd: number; noMedido: boolean } {
  const medido = Number.isFinite(medidoUsd) && medidoUsd > 0 ? medidoUsd : 0;
  if (hayContador) return { usd: medido, noMedido: false };
  return { usd: Math.max(medido, techoUsd), noMedido: true };
}
const SIN_CONTADOR = "SIN CONTADOR FIABLE: se apunta el techo del caso como peor caso (no es una medición)";

/** Lee la salida `stream-json` de Claude Code. Pura. */
export function leerSalidaDeClaude(stdout: string): Pick<SesionDeClaude, "costeUsd" | "turnos" | "origenDeLaClave" | "uso" | "error" | "respuesta"> & { esError: boolean | null } {
  let origen: string | null = null;
  let final: Record<string, unknown> | null = null;
  for (const l of stdout.split("\n")) {
    if (!l.startsWith("{")) continue;
    let j: Record<string, unknown>;
    try {
      j = JSON.parse(l) as Record<string, unknown>;
    } catch {
      continue;
    }
    if (j["type"] === "system" && j["subtype"] === "init" && typeof j["apiKeySource"] === "string") origen = j["apiKeySource"];
    if (j["type"] === "result") final = j;
  }
  if (!final) return { costeUsd: null, turnos: null, origenDeLaClave: origen, uso: null, error: "Claude Code no escribió la línea de resultado", respuesta: "", esError: null };
  const esError = final["is_error"] === true;
  const respuesta = typeof final["result"] === "string" ? final["result"].slice(0, 400) : "";
  return {
    costeUsd: typeof final["total_cost_usd"] === "number" ? final["total_cost_usd"] : null,
    turnos: typeof final["num_turns"] === "number" ? final["num_turns"] : null,
    origenDeLaClave: origen,
    uso: (final["usage"] as UsoAnthropic | undefined) ?? null,
    error: esError ? `${String(final["subtype"] ?? "error")}: ${respuesta.slice(0, 200)}` : null,
    respuesta,
    esError,
  };
}

async function claude(ctx: Contexto, o: { id: string; modelo: string; tarea: string; baseUrl?: string; techoUsd: number; plazoMin: number }): Promise<SesionDeClaude> {
  const proyecto = join(ctx.dir, "proyectos", o.id);
  mkdirSync(proyecto, { recursive: true });
  const [cmd, ...previos] = ctx.claudeCmd;
  const enVivo = contadorEnVivo(o.modelo);
  // Margen del 25 % sobre el techo: por debajo manda el propio --max-budget-usd de Claude Code.
  const limiteEnVivo = Math.max(0.05, o.techoUsd) * 1.25;
  const r = await ejecutar({
    nombre: `claude-${o.id}`,
    cmd: cmd!,
    args: [
      ...previos, "-p", o.tarea, "--model", o.modelo, "--output-format", "stream-json", "--verbose", "--no-session-persistence",
      "--max-budget-usd", Math.max(0.05, o.techoUsd).toFixed(2), "--permission-mode", "acceptEdits",
      "--allowedTools", "Read,Write,Edit,Glob,Grep,Agent,Task,Bash(node:*),Bash(ls:*)",
    ],
    cwd: proyecto,
    // LA CLAVE: solo aquí, en el entorno de este hijo. HOME y CLAUDE_CONFIG_DIR aislados
    // para que no use la sesión de suscripción del Mac ni toque su configuración.
    env: {
      ...entornoBase(ctx.home),
      CLAUDE_CONFIG_DIR: join(ctx.home, ".claude"),
      DISABLE_AUTOUPDATER: "1",
      ANTHROPIC_API_KEY: ctx.claveAnthropic.paraEntorno(),
      ...(o.baseUrl ? { ANTHROPIC_BASE_URL: o.baseUrl, ENABLE_TOOL_SEARCH: "true", ANTHROPIC_CUSTOM_HEADERS: "x-bvsala-report: 1" } : {}),
      ...(ctx.seco ? { BATERIA_SECO_PROVEEDOR: ctx.proveedorFalso!, BATERIA_SECO_LARGA_MS: "3000", ...(process.env["BATERIA_SECO_FUGA"] === "1" ? { BATERIA_SECO_FUGA: "1" } : {}) } : {}),
    },
    log: join(ctx.dir, "logs", `claude-${o.id}.log`),
    plazoMs: o.plazoMin * 60_000,
    vigilar: (trozo) => (enVivo.alimentar(trozo) >= limiteEnVivo ? `el gasto en vivo pasó de ${limiteEnVivo.toFixed(2)} $ (techo ${o.techoUsd.toFixed(2)} $ + 25 %)` : null),
  });
  const leida = leerSalidaDeClaude(r.stdout);
  if (r.cortadoPorVigilante) {
    return { ok: false, codigo: r.codigo, cortadaPorPlazo: false, ms: r.ms, costeUsd: null, turnos: leida.turnos, origenDeLaClave: leida.origenDeLaClave, uso: leida.uso, error: `parada por el arnés: ${r.cortadoPorVigilante}`, respuesta: "", costeEnVivoUsd: enVivo.total() };
  }
  return {
    costeEnVivoUsd: enVivo.total(),
    ok: r.codigo === 0 && !r.cortadoPorPlazo && leida.esError === false,
    codigo: r.codigo,
    cortadaPorPlazo: r.cortadoPorPlazo,
    ms: r.ms,
    costeUsd: leida.costeUsd,
    turnos: leida.turnos,
    origenDeLaClave: leida.origenDeLaClave,
    uso: leida.uso,
    error: r.cortadoPorPlazo ? `cortada por el arnés a los ${o.plazoMin} min` : leida.error ?? (r.codigo === 0 ? null : `Claude Code salió con código ${String(r.codigo)}`),
    respuesta: leida.respuesta,
  };
}

const pct = (x: number): string => `${(x * 100).toFixed(1).replace(".", ",")} %`;
const d4 = (x: number | null | undefined): string => (x === null || x === undefined ? "sin dato" : `${x.toFixed(4).replace(".", ",")} $`);

/** ¿Usó la sesión la clave de API? Si Claude Code dice otra cosa, el caso no vale. */
function validezDeLaClave(s: SesionDeClaude, recibos?: Recibos): string | null {
  if (s.origenDeLaClave !== null && !/api[_-]?key/i.test(s.origenDeLaClave)) return `Claude Code no usó la clave de API (origen de la credencial: «${s.origenDeLaClave}»); el caso no mide tráfico con clave`;
  if (recibos && recibos.log.suscripcion > 0) return `el gateway marcó ${recibos.log.suscripcion} petición(es) como tráfico de suscripción; el caso no mide tráfico con clave`;
  return null;
}
/** Si Claude Code no dijo de dónde sacó la credencial, que usó la clave NO está comprobado: se dice. */
const avisoDeOrigen = (sesiones: readonly SesionDeClaude[]): string | null =>
  sesiones.some((s) => s.origenDeLaClave === null) ? "SIN COMPROBAR que la sesión usó la clave de API (Claude Code no escribió de dónde sacó la credencial)" : null;

/** Los tokens de las sesiones de un brazo y lo que costarían SIN caché (toda la entrada a precio normal). */
function tokensDe(modelo: string, sesiones: readonly SesionDeClaude[]): Resultado["tokens"] {
  if (sesiones.length === 0 || sesiones.some((s) => !s.uso)) return null;
  const t = { modelo, entrada: 0, cacheEscrita: 0, cacheLeida: 0, salida: 0, costeSinCacheUsd: null as number | null };
  for (const s of sesiones) {
    t.entrada += s.uso!.input_tokens ?? 0;
    t.cacheEscrita += s.uso!.cache_creation_input_tokens ?? 0;
    t.cacheLeida += s.uso!.cache_read_input_tokens ?? 0;
    t.salida += s.uso!.output_tokens ?? 0;
  }
  t.costeSinCacheUsd = costeDeUso(modelo, { input_tokens: t.entrada + t.cacheEscrita + t.cacheLeida, output_tokens: t.salida });
  return t;
}

const ANUNCIO_GATEWAY =
  "README.md, líneas 39 y 96: «in front of a coding agent, the local gateway measures by default» y «it has no cache». Lo anunciado para un agente de código es medir, no ahorrar";

/** Una sesión de Claude Code a través del gateway, con sus recibos. */
async function sesionPorGateway(ctx: Contexto, id: string, modelo: string, tarea: string, techoUsd: number, plazoMin: number, opciones: Record<string, string> = {}, veces = 1): Promise<Resultado> {
  const { valor: sesiones, recibos } = await conGateway(ctx, id, opciones, async (url) => {
    const s: SesionDeClaude[] = [];
    for (let i = 0; i < veces; i++) {
      const gastado = s.reduce((t, x) => t + (x.costeUsd ?? 0), 0);
      if (i > 0 && gastado >= techoUsd) break;
      s.push(await claude(ctx, { id: veces > 1 ? `${id}-${i + 1}` : id, modelo, tarea, baseUrl: url, techoUsd: techoUsd - gastado, plazoMin }));
    }
    return s;
  });
  const costeClaude = sesiones.reduce((t, s) => t + (s.costeUsd ?? 0), 0);
  // Hay contador si cada sesión dio su total_cost_usd, o si el gateway puso precio a TODO lo que pasó.
  const hayContador = sesiones.every((s) => s.costeUsd !== null) || (recibos.log.medidas > 0 && recibos.log.noMedidas === 0 && recibos.vivoAlFinal);
  const caja = costeParaLaCaja(Math.max(costeClaude, recibos.log.usd, sesiones.reduce((t, s) => t + s.costeEnVivoUsd, 0)), hayContador, techoUsd);
  const coste = hayContador ? Math.max(costeClaude, recibos.log.usd) : caja.usd;
  const invalida = sesiones.map((s) => validezDeLaClave(s, recibos)).find(Boolean) ?? null;
  const aviso = recibos.log.medidas > 0 && recibos.log.suscripcion === 0 ? null : avisoDeOrigen(sesiones);
  const fallos = sesiones.filter((s) => !s.ok);
  const diferencia = costeClaude > 0 && recibos.log.usd > 0 ? Math.abs(recibos.log.usd - costeClaude) / costeClaude : null;
  const cuadra = diferencia !== null && diferencia <= 0.02;
  const neto = recibos.conRecibo?.netoUsd ?? null;
  const partes = [
    fallos.length === 0 ? `Sin cortes: ${sesiones.length} sesión(es) completa(s), ${sesiones.reduce((t, s) => t + (s.turnos ?? 0), 0)} turnos` : `CON FALLOS: ${fallos.map((s) => s.error).join(" · ")}`,
    recibos.vivoAlFinal ? null : "el gateway MURIÓ durante el caso",
    recibos.log.noMedidas > 0 ? `${recibos.log.noMedidas} petición(es) sin medir (${recibos.log.motivosDeNoMedida.join(" | ")})` : null,
    diferencia === null
      ? recibos.log.medidas === 0 && recibos.log.noMedidas > 0
        ? `el gateway no puso precio a ninguna petición, así que no hay recibo que comparar con los ${d4(costeClaude)} de Claude Code`
        : "recibo y factura no se pueden comparar (falta una de las dos cifras)"
      : `recibos del gateway ${d4(recibos.log.usd)} frente a ${d4(costeClaude)} de Claude Code (${cuadra ? "cuadran" : "NO cuadran"}: ${pct(diferencia)} de diferencia)`,
    neto === null || (recibos.conRecibo?.medidas ?? 0) === 0 ? "sin dato del ahorro acreditado (el gateway no dio ningún recibo medido)" : `ahorro que acredita el gateway: ${d4(neto)}`,
    veces > 1 && sesiones.length === veces ? `1.ª pasada ${d4(sesiones[0]!.costeUsd)}, 2.ª ${d4(sesiones[1]!.costeUsd)}` : null,
    aviso,
    hayContador ? null : SIN_CONTADOR,
  ].filter(Boolean);
  const medidasConRecibo = recibos.conRecibo?.medidas ?? 0;
  return {
    estado: invalida ? "invalido" : fallos.length === 0 && recibos.vivoAlFinal ? "ok" : "fallo",
    resumen: (invalida ? `NO VÁLIDO: ${invalida}. ` : "") + partes.join("; ") + ".",
    costeUsd: coste,
    fuenteDelCoste: hayContador ? "el mayor entre total_cost_usd de Claude Code y la suma de recibos del gateway" : SIN_CONTADOR,
    ...(hayContador ? {} : { costeNoMedido: true }),
    tokens: tokensDe(modelo, sesiones),
    // Sin ningún recibo medido, «acreditó 0» no es un dato: es que no hubo nada que acreditar.
    ahorroAcreditadoUsd: medidasConRecibo > 0 ? neto : null,
    frenteALoAnunciado:
      neto === null || medidasConRecibo === 0
        ? `${ANUNCIO_GATEWAY}. SIN COMPROBAR: el gateway no dio ningún recibo medido en este caso, así que no hay nada que comparar con lo anunciado.`
        : Math.abs(neto) < 0.00005
          ? `${ANUNCIO_GATEWAY}. Coincide con lo anunciado en este caso: ${medidasConRecibo} recibo(s) medido(s) y 0 acreditado.${recibos.log.sinCreditoPorUpstream > 0 ? " OJO: el gateway dice que no acredita porque el upstream no es el oficial; eso no dice nada del tráfico real." : ""}`
          : `${ANUNCIO_GATEWAY}. Aquí acreditó ${d4(neto)} en ${medidasConRecibo} recibo(s): compáralo con el coste real frente al mismo caso en directo.`,
    detalles: { gateway: ctx.gatewayEtiqueta, versionDelGateway: recibos.version, opciones, modelo, sesiones: sesiones.map(({ respuesta: _r, ...s }) => s), recibos },
  };
}

async function sesionDirecta(ctx: Contexto, id: string, modelo: string, tarea: string, techoUsd: number, plazoMin: number, veces = 1): Promise<Resultado> {
  const sesiones: SesionDeClaude[] = [];
  for (let i = 0; i < veces; i++) {
    const gastado = sesiones.reduce((t, x) => t + (x.costeUsd ?? 0), 0);
    if (i > 0 && gastado >= techoUsd) break;
    sesiones.push(await claude(ctx, { id: veces > 1 ? `${id}-${i + 1}` : id, modelo, tarea, techoUsd: techoUsd - gastado, plazoMin }));
  }
  const hayContador = sesiones.every((s) => s.costeUsd !== null);
  const caja = costeParaLaCaja(Math.max(sesiones.reduce((t, s) => t + (s.costeUsd ?? 0), 0), sesiones.reduce((t, s) => t + s.costeEnVivoUsd, 0)), hayContador, techoUsd);
  const coste = hayContador ? sesiones.reduce((t, s) => t + (s.costeUsd ?? 0), 0) : caja.usd;
  const invalida = sesiones.map((s) => validezDeLaClave(s)).find(Boolean) ?? null;
  const aviso = avisoDeOrigen(sesiones);
  const fallos = sesiones.filter((s) => !s.ok);
  return {
    estado: invalida ? "invalido" : fallos.length === 0 ? "ok" : "fallo",
    resumen:
      (invalida ? `NO VÁLIDO: ${invalida}. ` : "") +
      (fallos.length === 0 ? `Sin cortes, en directo: ${sesiones.length} sesión(es), ${sesiones.reduce((t, s) => t + (s.turnos ?? 0), 0)} turnos` : `CON FALLOS en directo: ${fallos.map((s) => s.error).join(" · ")}`) +
      (hayContador ? `; coste según Claude Code ${d4(coste)}` : `; ${SIN_CONTADOR}`) +
      (aviso ? `; ${aviso}` : "") +
      ".",
    costeUsd: coste,
    fuenteDelCoste: hayContador ? "total_cost_usd de Claude Code" : SIN_CONTADOR,
    ...(hayContador ? {} : { costeNoMedido: true }),
    tokens: tokensDe(modelo, sesiones),
    detalles: { modelo, sesiones: sesiones.map(({ respuesta: _r, ...s }) => s) },
  };
}

// ── Clientes (SDK, Python) ────────────────────────────────────────────────

interface SalidaDeCliente {
  peticiones?: { etiqueta?: string; ok: boolean; uso?: UsoAnthropic; respuestaId?: string }[];
  errores?: string[];
  [k: string]: unknown;
}

async function cliente(ctx: Contexto, o: { id: string; guion: string; args?: string[]; modelo: string; baseUrl?: string; techoUsd: number; plazoMin: number; extra?: Record<string, string> }): Promise<{ salida: SalidaDeCliente | null; codigo: number | null; cortado: boolean }> {
  const r = await ejecutar({
    nombre: o.id,
    cmd: process.execPath,
    args: [join(ctx.repo, "benchmarks/bateria-api-real/clientes", o.guion), ...(o.args ?? [])],
    env: {
      ...entornoBase(ctx.home),
      ANTHROPIC_API_KEY: ctx.claveAnthropic.paraEntorno(),
      BATERIA_SDK_ANTHROPIC: join(ctx.repo, "node_modules/@anthropic-ai/sdk/index.mjs"),
      BATERIA_MODELO: o.modelo,
      BATERIA_PRECIO: JSON.stringify(precioDe(o.modelo)),
      BATERIA_TECHO_USD: String(o.techoUsd),
      ...(o.baseUrl ? { BATERIA_BASE_URL: o.baseUrl } : {}),
      ...(o.extra ?? {}),
    },
    log: join(ctx.dir, "logs", `${o.id}.log`),
    plazoMs: o.plazoMin * 60_000,
  });
  let salida: SalidaDeCliente | null = null;
  const ultima = r.stdout.trim().split("\n").filter((l) => l.startsWith("{")).pop();
  if (ultima) {
    try {
      salida = JSON.parse(ultima) as SalidaDeCliente;
    } catch {
      salida = null;
    }
  }
  return { salida, codigo: r.codigo, cortado: r.cortadoPorPlazo };
}

const costeDePeticiones = (modelo: string, ps: readonly { ok: boolean; uso?: UsoAnthropic; evitada?: boolean }[]): number =>
  ps.reduce((t, p) => t + (p.ok && p.uso && !p.evitada ? (costeDeUso(modelo, p.uso) ?? 0) : 0), 0);

const MODELO_MEDIDO = "claude-haiku-4-5";
const ANUNCIO_TTL =
  "docs/benchmarks/2026-10-03/ttl.md: la rebaja de TTL daba un neto de +2,49 % de la factura en una SIMULACIÓN sobre tráfico grabado; con pausas de más de 5 min el propio código avisa de sesiones un +36,5 % a +51,1 % más caras (gateway/servidor.ts)";

async function casoTtl(ctx: Contexto, techoUsd: number): Promise<Resultado> {
  const pausa = ctx.seco ? 1500 : 330_000;
  const brazos = [
    { id: "ttl-defecto-seguido", opciones: {}, pausaMs: 0 },
    { id: "ttl-apagada-seguido", opciones: { BVSALA_GATEWAY_ELISION: "0" }, pausaMs: 0 },
    { id: "ttl-defecto-pausa", opciones: {}, pausaMs: pausa },
    { id: "ttl-apagada-pausa", opciones: { BVSALA_GATEWAY_ELISION: "0" }, pausaMs: pausa },
  ] as const;
  // Los cuatro brazos a la vez (cada uno con su gateway y su prefijo único): la pausa se espera una sola vez.
  const medidos = await Promise.all(
    brazos.map(async (b) => {
      const { valor, recibos } = await conGateway(ctx, b.id, b.opciones, (url) =>
        cliente(ctx, { id: b.id, guion: "por-gateway.mjs", args: ["ttl"], modelo: MODELO_MEDIDO, baseUrl: url, techoUsd: techoUsd / 4, plazoMin: 12, extra: { BATERIA_PAUSA_MS: String(b.pausaMs) } }),
      );
      const ps = valor.salida?.peticiones ?? [];
      return { ...b, sinSalida: valor.salida === null, enteras: ps.filter((x) => x.ok && x.uso).length, peticiones: ps, errores: valor.salida?.errores ?? ["el cliente no devolvió resultado"], costeFacturaUsd: costeDePeticiones(MODELO_MEDIDO, ps), recibos };
    }),
  );
  const de = (id: string) => medidos.find((m) => m.id === id)!;
  // Solo se comparan dos brazos si los DOS hicieron sus 3 turnos: un brazo con una petición fallida sale «más barato» sin serlo.
  const dif = (con: string, sin: string): number | null =>
    de(sin).enteras === 3 && de(con).enteras === 3 && de(sin).costeFacturaUsd > 0 ? (de(sin).costeFacturaUsd - de(con).costeFacturaUsd) / de(sin).costeFacturaUsd : null;
  const seguido = dif("ttl-defecto-seguido", "ttl-apagada-seguido");
  const conPausa = dif("ttl-defecto-pausa", "ttl-apagada-pausa");
  const errores = medidos.flatMap((m) => m.errores);
  const sinContador = medidos.some((m) => m.sinSalida && m.recibos.log.medidas === 0);
  const coste = medidos.reduce((t, m) => t + (m.sinSalida && m.recibos.log.medidas === 0 ? techoUsd / 4 : Math.max(m.costeFacturaUsd, m.recibos.log.usd)), 0);
  const acreditado = medidos.filter((m) => !("BVSALA_GATEWAY_ELISION" in m.opciones)).reduce((t, m) => t + (m.recibos.conRecibo?.netoUsd ?? 0), 0);
  const frase = (x: number | null) => (x === null ? "sin dato" : x >= 0 ? `${pct(x)} más barato con la palanca` : `${pct(-x)} MÁS CARO con la palanca`);
  return {
    estado: errores.length === 0 ? "ok" : "fallo",
    resumen:
      `Tres turnos con un system de caché de 1 h (${MODELO_MEDIDO}), con la palanca de TTL por defecto y apagada. Coste real según el usage de Anthropic: sin pausa, ${frase(seguido)}; con una pausa de ${Math.round(pausa / 1000)} s antes del último turno, ${frase(conPausa)}. ` +
      `El gateway acreditó ${d4(acreditado)} en los brazos con la palanca.` +
      (errores.length ? ` Errores: ${errores.slice(0, 3).join(" · ")}.` : ""),
    costeUsd: coste,
    fuenteDelCoste: sinContador ? SIN_CONTADOR : "usage de Anthropic de cada respuesta a precio de lista (y recibos del gateway, lo mayor)",
    ...(sinContador ? { costeNoMedido: true } : {}),
    ahorroAcreditadoUsd: acreditado,
    ahorroRealMedido: conPausa ?? seguido,
    frenteALoAnunciado: `${ANUNCIO_TTL}. Aquí es una sola conversación corta por brazo: sirve para ver el signo y que el recibo cuadra, no para confirmar el +2,49 %.`,
    detalles: { modelo: MODELO_MEDIDO, pausaMs: pausa, brazos: medidos.map((m) => ({ id: m.id, opciones: m.opciones, costeFacturaUsd: m.costeFacturaUsd, usos: m.peticiones.map((p) => p.uso ?? null), recibos: m.recibos, errores: m.errores })) },
  };
}

async function casoCoalescencia(ctx: Contexto, techoUsd: number): Promise<Resultado> {
  const brazos = [
    { id: "coalescencia-apagada", opciones: {} as Record<string, string> },
    { id: "coalescencia-encendida", opciones: { BVSALA_GATEWAY_COALESCE: "1" } as Record<string, string> },
  ];
  const medidos: { id: string; opciones: Record<string, string>; salida: SalidaDeCliente | null; recibos: Recibos }[] = [];
  for (const b of brazos) {
    const { valor, recibos } = await conGateway(ctx, b.id, b.opciones, (url) =>
      cliente(ctx, { id: b.id, guion: "por-gateway.mjs", args: ["coalescencia"], modelo: MODELO_MEDIDO, baseUrl: url, techoUsd: techoUsd / 2, plazoMin: 5, extra: ctx.seco ? { BATERIA_SECO_DURACION_MS: "600" } : {} }),
    );
    medidos.push({ ...b, salida: valor.salida, recibos });
  }
  const [sin, con] = medidos as [(typeof medidos)[0], (typeof medidos)[0]];
  const errores = medidos.flatMap((m) => m.salida?.errores ?? ["el cliente no devolvió resultado"]);
  // Con coalescencia varias respuestas comparten una llamada: la factura es la de las respuestas DISTINTAS.
  const factura = (m: (typeof medidos)[0]): number => {
    const vistos = new Set<string>();
    let t = 0;
    for (const p of m.salida?.peticiones ?? []) {
      if (!p.ok || !p.uso || !p.respuestaId || vistos.has(p.respuestaId)) continue;
      vistos.add(p.respuestaId);
      t += costeDeUso(MODELO_MEDIDO, p.uso) ?? 0;
    }
    return t;
  };
  const fSin = factura(sin);
  const fCon = factura(con);
  const real = fSin > 0 ? (fSin - fCon) / fSin : null;
  return {
    estado: errores.length === 0 ? "ok" : "fallo",
    resumen:
      `${String(sin.salida?.["gemelas"] ?? "?")} peticiones idénticas a la vez. Sin la opción: ${String(sin.salida?.["respuestasDistintas"] ?? "?")} llamadas al proveedor, ${d4(fSin)}. ` +
      `Con BVSALA_GATEWAY_COALESCE=1: ${String(con.salida?.["respuestasDistintas"] ?? "?")} llamada(s), ${d4(fCon)} (${con.recibos.log.coalescidas} marcadas como coalescidas en el log).` +
      (errores.length ? ` Errores: ${errores.slice(0, 3).join(" · ")}.` : ""),
    costeUsd: medidos.some((m) => m.salida === null) ? Math.max(techoUsd, fSin + fCon) : Math.max(fSin, sin.recibos.log.usd) + Math.max(fCon, con.recibos.log.usd),
    fuenteDelCoste: medidos.some((m) => m.salida === null) ? SIN_CONTADOR : "usage de Anthropic de las respuestas distintas a precio de lista (y recibos del gateway, lo mayor)",
    ...(medidos.some((m) => m.salida === null) ? { costeNoMedido: true } : {}),
    ahorroAcreditadoUsd: con.recibos.conRecibo?.netoUsd ?? null,
    ahorroRealMedido: errores.length === 0 ? real : null,
    frenteALoAnunciado: "README.md, líneas 96-97: el gateway «shares one answer between identical requests in flight only if you switch on coalescing»; apagada por defecto (gateway/servidor.ts, opción `coalescer`). No hay cifra publicada que comparar.",
    detalles: { modelo: MODELO_MEDIDO, brazos: medidos.map((m) => ({ id: m.id, opciones: m.opciones, salida: m.salida, recibos: m.recibos })) },
  };
}

// ── GSM8K (el arnés publicado, tal cual) ──────────────────────────────────

interface ArtefactoGsm8k {
  modo: string;
  procedencia?: { version?: string; origen?: string };
  modelos: {
    modelo: string;
    estado: string;
    motivo?: string;
    nUnicos?: number;
    peticionesCompletadas?: number;
    flujo?: Record<string, number>;
    gasto: { totalUsd: number; porBrazo?: Record<string, number> };
    resumen?: { brazos?: Record<string, { costeUsd?: number; llamadasAlProveedor?: number; peticiones?: number }>; comparaciones?: { brazo: string; ahorroMedido: { point: number; lower: number; upper: number }; costeA: number; costeBrazo: number }[] };
    desglose?: { brazo: string; ahorroTotalUsd: number; ahorroPorNoLlamarUsd: number; ahorroEnLlamadasUsd: number; prefijoNetoUsd: number }[] | null;
  }[];
}

/** Compara lo medido con el intervalo PUBLICADO, con números: sin esto, «coincide» sería una opinión. Pura. */
export function frenteAlIntervaloPublicado(medido: { point: number; lower: number; upper: number }, publicado: { punto: number; inf: number; sup: number }): string {
  const p = (x: number): string => `${(x * 100).toFixed(2).replace(".", ",")} %`;
  const dentro = medido.point >= publicado.inf && medido.point <= publicado.sup;
  const seSolapan = medido.lower <= publicado.sup && medido.upper >= publicado.inf;
  return (
    `COMPROBADO CON NÚMEROS: medido ${p(medido.point)} [${p(medido.lower)}; ${p(medido.upper)}]; publicado ${p(publicado.punto)} [${p(publicado.inf)}; ${p(publicado.sup)}]. ` +
    (dentro
      ? "El valor medido CAE DENTRO del intervalo publicado: la cifra se reproduce."
      : seSolapan
        ? "El valor medido queda FUERA del intervalo publicado, aunque los dos intervalos se solapan: no se puede decir que se reproduzca ni que no."
        : "NO SE REPRODUCE: el valor medido queda fuera del intervalo publicado y los intervalos no se solapan.")
  );
}

async function casoGsm8k(ctx: Contexto, id: string, modelo: string, techoUsd: number, anuncio: string, publicado?: { punto: number; inf: number; sup: number }): Promise<Resultado> {
  const esOpenAI = modelo.startsWith("openai/");
  const topeDuroDelArnes = esOpenAI ? 0.8 : 1.25;
  const presupuesto = Math.min(techoUsd, topeDuroDelArnes);
  const t0 = Date.now();
  const clave = esOpenAI ? ctx.claveOpenAI! : ctx.claveAnthropic;
  const r = await ejecutar({
    nombre: id,
    cmd: join(ctx.repo, "node_modules/.bin/tsx"),
    args: [
      "benchmarks/publicados/gsm8k/arnes.ts", "--modelos", modelo, "--desde-fuente", "--omitir-sin-red", "--presupuesto", presupuesto.toFixed(2),
      ...(ctx.seco ? ["--seco", "--n-unicos", "20"] : []),
    ],
    cwd: ctx.repo,
    // El arnés de GSM8K lee la clave SOLO de estas variables (benchmarks/modelos.ts).
    env: {
      ...entornoBase(ctx.home),
      ...(esOpenAI
        ? { BVSALA_DEMO_OPENAI_BASE_URL: "https://api.openai.com/v1", BVSALA_DEMO_OPENAI_API_KEY: clave.paraEntorno() }
        : { BVSALA_DEMO_ANTHROPIC_BASE_URL: "https://api.anthropic.com/v1", BVSALA_DEMO_ANTHROPIC_API_KEY: clave.paraEntorno() }),
    },
    log: join(ctx.dir, "logs", `${id}.log`),
    plazoMs: 45 * 60_000,
  });
  const ruta = join(ctx.repo, "benchmarks/out/gsm8k", ctx.seco ? "seco.json" : "resultado.json");
  if (r.codigo !== 0 || !existsSync(ruta) || statSync(ruta).mtimeMs < t0) {
    return {
      estado: "fallo",
      resumen: `El arnés de GSM8K no terminó (código ${String(r.codigo)}${r.cortadoPorPlazo ? ", cortado por plazo" : ""}). Mira logs/${id}.log. Como no dejó artefacto, se apunta su presupuesto entero (${d4(presupuesto)}) como gasto posible.`,
      costeUsd: ctx.seco ? 0 : presupuesto,
      fuenteDelCoste: "sin artefacto: el presupuesto del caso, como peor caso",
      ...(ctx.seco ? {} : { costeNoMedido: true }),
      frenteALoAnunciado: anuncio,
      detalles: { modelo, codigo: r.codigo },
    };
  }
  copyFileSync(ruta, join(ctx.dir, `${id}.json`));
  const art = JSON.parse(readFileSync(ruta, "utf8")) as ArtefactoGsm8k;
  const m = art.modelos.find((x) => x.modelo === modelo);
  if (!m || !m.resumen?.comparaciones) {
    return {
      estado: "fallo",
      resumen: `GSM8K con ${modelo}: ${m ? `${m.estado}${m.motivo ? ` (${m.motivo})` : ""}` : "el artefacto no trae este modelo"}.`,
      costeUsd: m?.gasto.totalUsd ?? 0,
      fuenteDelCoste: "contador de gasto del arnés de GSM8K (usage del proveedor a precio de lista)",
      frenteALoAnunciado: anuncio,
      detalles: { modelo, estado: m?.estado ?? null, motivo: m?.motivo ?? null },
    };
  }
  const comp = Object.fromEntries(m.resumen.comparaciones.map((c) => [c.brazo, c]));
  const B = comp["B"];
  const costeA = B?.costeA ?? 0;
  const desB = m.desglose?.find((x) => x.brazo === "B");
  const puntos = (x: number | undefined) => (x === undefined || costeA <= 0 ? "sin dato" : `${((x / costeA) * 100).toFixed(1).replace(/^-0\.0$/, "0.0").replace(".", ",")} puntos`);
  const llamadasB = m.resumen.brazos?.["B"]?.llamadasAlProveedor;
  return {
    estado: m.estado === "medido" ? "ok" : "fallo",
    resumen:
      `GSM8K con ${modelo} (${m.peticionesCompletadas ?? "?"} peticiones, ${m.flujo?.["repeticion"] ?? "?"} repeticiones exactas; capa desde el fuente ${art.procedencia?.version ?? "?"}): ` +
      (B ? `la capa (brazo B) costó ${d4(B.costeBrazo)} frente a ${d4(B.costeA)} en directo: ${pct(B.ahorroMedido.point)} de ahorro [${pct(B.ahorroMedido.lower)}; ${pct(B.ahorroMedido.upper)}], con ${llamadasB ?? "?"} llamadas al proveedor. ` : "sin brazo B. ") +
      (desB ? `Desglose de B: ${puntos(desB.ahorroPorNoLlamarUsd)} por no llamar (caché de la capa) y ${puntos(desB.ahorroEnLlamadasUsd)} en las llamadas que sí hizo (caché de prefijo del proveedor). ` : "") +
      (comp["S"] ? `Con caché semántica (S): ${pct(comp["S"].ahorroMedido.point)}. ` : "") +
      (comp["E"] ? `Todo junto (E): ${pct(comp["E"].ahorroMedido.point)}. ` : "") +
      (m.estado !== "medido" ? `Estado del arnés: ${m.estado}${m.motivo ? ` (${m.motivo})` : ""}.` : ""),
    costeUsd: m.gasto.totalUsd,
    fuenteDelCoste: "contador de gasto del arnés de GSM8K (usage del proveedor a precio de lista, todos los brazos)",
    // La diferencia A − B es el ahorro REAL medido, no algo que la capa «acredite» en un recibo: no se pone como acreditado.
    ahorroRealMedido: B?.ahorroMedido.point ?? null,
    frenteALoAnunciado:
      anuncio +
      (ctx.seco
        ? " (Ensayo en seco: no se compara nada con lo publicado.)"
        : m.estado !== "medido" || !B
          ? ` SIN COMPROBAR: la tirada no acabó como «medido» (${m.estado}), así que no se compara con lo publicado.`
          : publicado
            ? ` ${frenteAlIntervaloPublicado(B.ahorroMedido, publicado)} El reparto 24,8 + 5,2 + 1,5 NO se comprueba aquí: hay que casarlo a mano con el desglose de arriba.`
            : " No se comprueba automáticamente contra lo publicado (no hay intervalo publicado que usar): compara las cifras a mano."),
    detalles: { modelo, estado: m.estado, flujo: m.flujo, gasto: m.gasto, comparaciones: m.resumen.comparaciones, desglose: m.desglose ?? null, artefacto: `${id}.json` },
  };
}

async function casoSdkRepetidas(ctx: Contexto, techoUsd: number): Promise<Resultado> {
  const modelo = "claude-haiku-5-5";
  const { salida } = await cliente(ctx, {
    id: "c3-sdk-adaptador", guion: "sdk-repetidas.mjs", modelo, techoUsd, plazoMin: 20,
    ...(ctx.seco ? { baseUrl: ctx.proveedorFalso! } : {}),
    extra: { BATERIA_ADAPTADOR: ctx.adaptadorPublicado, BATERIA_LLAMADAS: "20" },
  });
  type Ll = { ok: boolean; uso?: UsoAnthropic; evitada?: boolean; repetida?: boolean; informe?: { cost?: { netSavingsUsd?: number } } };
  const directo = (salida?.["directo"] as Ll[] | undefined) ?? [];
  const capa = (salida?.["capa"] as Ll[] | undefined) ?? [];
  const errores = salida?.errores ?? ["el cliente no devolvió resultado"];
  const cD = costeDePeticiones(modelo, directo);
  const cC = costeDePeticiones(modelo, capa);
  const evitadas = capa.filter((l) => l.evitada).length;
  const repetidas = capa.filter((l) => l.repetida).length;
  const acreditado = capa.reduce((t, l) => t + (l.informe?.cost?.netSavingsUsd ?? 0), 0);
  const real = cD > 0 ? (cD - cC) / cD : null;
  return {
    estado: errores.length === 0 && directo.length > 0 && capa.length > 0 ? "ok" : "fallo",
    resumen:
      `El paquete publicado como middleware del SDK oficial de Anthropic (${modelo}), ${capa.length} llamadas con ${repetidas} repeticiones exactas: la capa evitó ${evitadas} llamada(s). ` +
      `Coste real según el usage: ${d4(cC)} con la capa frente a ${d4(cD)} en directo` + (real === null ? "." : ` (${pct(real)} de ahorro real).`) +
      (errores.length ? ` Errores: ${errores.slice(0, 3).join(" · ")}.` : ""),
    costeUsd: salida === null ? Math.max(techoUsd, cD + cC) : cD + cC,
    fuenteDelCoste: salida === null ? SIN_CONTADOR : `usage de Anthropic a precio de lista (${precioDe(modelo)?.fuente ?? "sin precio"})`,
    ...(salida === null ? { costeNoMedido: true } : {}),
    ahorroAcreditadoUsd: acreditado,
    // Con errores en cualquiera de los brazos la comparación no vale.
    ahorroRealMedido: errores.length === 0 && directo.length === capa.length ? real : null,
    frenteALoAnunciado: "README.md, líneas 37-38: «the TypeScript SDK serves repeated calls from its cache instead of paying for them again». Con un 30 % de repeticiones exactas se espera que evite esas llamadas; no hay cifra publicada para este flujo pequeño (la de 31,50 % es la de GSM8K).",
    detalles: { modelo, llamadas: capa.length, repetidas, evitadas, costeDirectoUsd: cD, costeConCapaUsd: cC, errores },
  };
}

async function casoPython(ctx: Contexto, techoUsd: number): Promise<Resultado> {
  const { valor: r, recibos } = await conGateway(ctx, "d1-python", {}, (url) =>
    ejecutar({
      nombre: "d1-python",
      cmd: "python3",
      args: [join(ctx.repo, "benchmarks/bateria-api-real/clientes/python-gateway.py")],
      env: { ...entornoBase(ctx.home), PYTHONPATH: join(ctx.repo, "packages/python/src"), ANTHROPIC_API_KEY: ctx.claveAnthropic.paraEntorno(), BATERIA_BASE_URL: url, BATERIA_MODELO: MODELO_MEDIDO },
      log: join(ctx.dir, "logs", "d1-python.log"),
      plazoMs: 10 * 60_000,
    }),
  );
  let s: { bvsala?: string; peticiones?: { ok: boolean; entera?: boolean }[]; recibos?: { status: string }[]; totales?: { actual_cost_usd: number; metered: number; requests: number; net_savings_usd_by_basis: Record<string, number> }; errores?: string[] } | null = null;
  try {
    s = JSON.parse(r.stdout.trim().split("\n").filter((l) => l.startsWith("{")).pop() ?? "null");
  } catch {
    s = null;
  }
  const errores = s?.errores ?? [`el cliente de Python no devolvió resultado (código ${String(r.codigo)})`];
  const enteras = (s?.peticiones ?? []).filter((p) => p.ok && p.entera).length;
  const neto = Object.values(s?.totales?.net_savings_usd_by_basis ?? {}).reduce((a, b) => a + b, 0);
  const medido = Math.max(s?.totales?.actual_cost_usd ?? 0, recibos.log.usd);
  // El cliente de Python no cuenta tokens: el único contador son los recibos del gateway. Si no hay ninguno, no hay contador.
  const hayContador = recibos.log.medidas > 0 && recibos.log.noMedidas === 0;
  const coste = costeParaLaCaja(medido, hayContador, techoUsd).usd;
  return {
    estado: errores.length === 0 && enteras === (s?.peticiones?.length ?? -1) ? "ok" : "fallo",
    resumen:
      `Python (bvsala ${s?.bvsala ?? "?"}) contra el gateway: ${enteras} de ${s?.peticiones?.length ?? 0} peticiones enteras (con y sin stream), ${s?.totales?.metered ?? 0} recibos medidos de ${s?.totales?.requests ?? 0}, ` +
      `coste según totals() ${d4(s?.totales?.actual_cost_usd)} frente a ${d4(recibos.log.usd)} en el log del gateway; ahorro acreditado ${d4(neto)}.` +
      (errores.length ? ` Errores: ${errores.slice(0, 3).join(" · ")}.` : ""),
    costeUsd: coste,
    fuenteDelCoste: hayContador ? "recibos del gateway (totals() del cliente de Python y log, lo mayor)" : SIN_CONTADOR,
    ...(hayContador ? {} : { costeNoMedido: true }),
    ahorroAcreditadoUsd: neto,
    frenteALoAnunciado: `${ANUNCIO_GATEWAY}. La petición repetida no debe salir de ninguna caché del gateway.`,
    detalles: { modelo: MODELO_MEDIDO, salida: s, recibos },
  };
}

async function casoAguante(ctx: Contexto, techoUsd: number): Promise<Resultado> {
  const minutos = ctx.seco ? 0.1 : 60;
  const { valor, recibos } = await conGateway(ctx, "e1-aguante", {}, (url) =>
    cliente(ctx, {
      id: "e1-aguante", guion: "por-gateway.mjs", args: ["aguante"], modelo: MODELO_MEDIDO, baseUrl: url, techoUsd, plazoMin: minutos + 10,
      extra: { BATERIA_AGUANTE_MIN: String(minutos), BATERIA_AGUANTE_CADA_MS: ctx.seco ? "1000" : "60000" },
    }),
  );
  const s = valor.salida;
  const enteras = Number(s?.["enteras"] ?? 0);
  const cortadas = Number(s?.["cortadas"] ?? 0);
  const errores = s?.errores ?? ["el cliente no devolvió resultado"];
  const hayContador = s !== null || (recibos.log.medidas > 0 && recibos.log.noMedidas === 0);
  // El cliente solo devuelve las últimas 200 peticiones, pero lleva su propia suma de todas.
  const coste = costeParaLaCaja(Math.max(costeDePeticiones(MODELO_MEDIDO, s?.peticiones ?? []), Number(s?.["gastadoSegunElClienteUsd"] ?? 0), recibos.log.usd), hayContador, techoUsd).usd;
  return {
    estado: s && cortadas === 0 && enteras > 0 && recibos.vivoAlFinal ? "ok" : "fallo",
    resumen:
      `Sesión de ${String(minutos).replace(".", ",")} min por el gateway, una petición en stream cada ${ctx.seco ? "segundo" : "minuto"}: ${enteras} enteras, ${cortadas} cortadas; el gateway ${recibos.vivoAlFinal ? "siguió vivo" : "MURIÓ"}; ${recibos.log.medidas} recibos, ${recibos.log.noMedidas} sin medir.` +
      (errores.length ? ` Errores: ${errores.slice(0, 3).join(" · ")}.` : ""),
    costeUsd: coste,
    fuenteDelCoste: hayContador ? "usage de Anthropic a precio de lista y recibos del gateway, lo mayor" : SIN_CONTADOR,
    ...(hayContador ? {} : { costeNoMedido: true }),
    ahorroAcreditadoUsd: recibos.conRecibo?.netoUsd ?? null,
    frenteALoAnunciado: "No hay cifra anunciada. Informe del 14-12-2026 (uso natural): el gateway corta a los 300 s sin bytes; aquí cada petición es corta, así que ese fallo no debería aparecer.",
    detalles: { modelo: MODELO_MEDIDO, minutos, enteras, cortadas, recibos, errores },
  };
}

// ── La matriz ─────────────────────────────────────────────────────────────

const SESIONES_1412 = "sesiones de suscripción del 14-12-2026 con la misma tarea, a precio de lista";

function parDeClaude(n: number, nombre: string, modelo: string, tarea: string, estimado: number, techo: number, base: string, plazoMin: number, veces = 1): Caso[] {
  const que = veces > 1 ? "que la segunda pasada no se corta y que cada pasada tiene su recibo, y da el coste de cada una. Que el gateway no sirva nada de una caché propia NO se demuestra aquí: solo se infiere de que la segunda pasada también tiene coste y recibos" : "que no hay cortes, que la suma de recibos del gateway coincide con la factura (usage de Anthropic según Claude Code) y qué ahorro acredita el gateway por defecto";
  return [
    {
      id: `a${n}`, grupo: "a", titulo: `Claude Code con clave · ${nombre} · por el gateway`, queComprueba: `Comprueba ${que}.`,
      estimadoUsd: estimado, techoUsd: techo, baseDeLaEstimacion: base,
      ejecutar: (ctx, t) => sesionPorGateway(ctx, `a${n}`, modelo, tarea, t, plazoMin, {}, veces),
    },
    {
      id: `a${n}d`, grupo: "a", titulo: `Claude Code con clave · ${nombre} · en directo`, queComprueba: `La misma sesión sin gateway, para comparar el coste real con el caso a${n}.`,
      estimadoUsd: estimado, techoUsd: techo, baseDeLaEstimacion: base, requiere: "directo",
      ejecutar: (ctx, t) => sesionDirecta(ctx, `a${n}d`, modelo, tarea, t, plazoMin, veces),
    },
  ];
}

function brazoDeOpcion(id: string, titulo: string, modelo: string, tarea: string, opciones: Record<string, string>, estimado: number, techo: number, base: string, que: string): Caso {
  return {
    id, grupo: "b", titulo, queComprueba: que, estimadoUsd: estimado, techoUsd: techo, baseDeLaEstimacion: base,
    ejecutar: (ctx, t) => sesionPorGateway(ctx, id, modelo, tarea, t, 25, opciones),
  };
}

const BASE_MEDIA = "inferida: la misma tarea costó 1,44–1,76 $ con Fable el 14-12-2026; Opus 5.5 cuesta la mitad por token";

export const MATRIZ: readonly Caso[] = [
  ...parDeClaude(1, "Opus 5.5, tarea corta", "claude-opus-5-5", TAREA_CORTA, 0.35, 1.0, `0,33 $ medidos en las ${SESIONES_1412}`, 10),
  ...parDeClaude(2, "Fable 5.2, tarea corta", "claude-fable-5-2", TAREA_CORTA, 0.65, 1.5, `0,63 $ medidos en las ${SESIONES_1412}`, 10),
  ...parDeClaude(3, "Sonnet 5.5, tarea corta", "claude-sonnet-5-5", TAREA_CORTA, 0.18, 0.6, "inferida: la mitad que Opus 5.5 por su precio por token", 10),
  ...parDeClaude(4, "Haiku 5.5, tarea corta", "claude-haiku-5-5", TAREA_CORTA, 0.02, 0.2, "inferida del precio por token (0,10 $ / 0,50 $ por millón); el gateway 1.2.8 no tiene precio para este modelo y debería decir «not metered»", 10),
  ...parDeClaude(5, "Opus 5.5, 3 subagentes en paralelo", "claude-opus-5-5", TAREA_SUBAGENTES, 0.85, 2.0, `0,84 $ medidos en las ${SESIONES_1412}`, 15),
  ...parDeClaude(6, "Opus 5.5, la misma tarea dos veces", "claude-opus-5-5", TAREA_CORTA, 0.57, 1.5, `0,33 $ + 0,22 $ medidos en las ${SESIONES_1412}`, 10, 2),
  ...parDeClaude(7, "Fable 5.2, respuesta larga (~10 min)", "claude-fable-5-2", TAREA_LARGA, 3.6, 6.0, `3,42 $ y 3,71 $ medidos en las ${SESIONES_1412}`, 30),
  {
    id: "b1", grupo: "b", titulo: "Opción del gateway · rebaja de TTL de caché (1 h → 5 min), la única encendida por defecto",
    queComprueba: "La misma conversación (system con caché de 1 h, 3 turnos) con la palanca por defecto y con BVSALA_GATEWAY_ELISION=0, sin pausa y con una pausa de 5 min y medio: diferencia de coste REAL (usage de Anthropic) y lo que acredita el gateway.",
    estimadoUsd: 0.12, techoUsd: 0.5, baseDeLaEstimacion: "inferida: 12 peticiones de unos 6.500 tokens con Haiku 4.5 (1 $ / 5 $ por millón; escritura de 1 h a 2×)",
    ejecutar: casoTtl,
  },
  {
    id: "b2", grupo: "b", titulo: "Opción del gateway · coalescencia de duplicados en vuelo (BVSALA_GATEWAY_COALESCE=1)",
    queComprueba: "5 peticiones idénticas a la vez, con la opción apagada (por defecto) y encendida: cuántas llamadas paga de verdad el proveedor y la diferencia de coste real.",
    estimadoUsd: 0.01, techoUsd: 0.1, baseDeLaEstimacion: "inferida: 10 peticiones mínimas con Haiku 4.5",
    ejecutar: casoCoalescencia,
  },
  brazoDeOpcion("b3", "Opción del gateway · sesión media de Opus 5.5 con todo por defecto (brazo de control)", "claude-opus-5-5", TAREA_MEDIA, {}, 0.8, 2.0, BASE_MEDIA, "El brazo de control de b4, b5 y b6: la misma sesión de 6 módulos con el gateway tal como se instala."),
  brazoDeOpcion("b4", "Opción del gateway · la misma sesión con las palancas apagadas (BVSALA_GATEWAY_ELISION=0)", "claude-opus-5-5", TAREA_MEDIA, { BVSALA_GATEWAY_ELISION: "0" }, 0.8, 2.0, BASE_MEDIA, "Diferencia de coste real frente a b3: lo que aporta (o cuesta) la palanca de TTL en una sesión de Claude Code con clave."),
  brazoDeOpcion("b5", "Opción del gateway · la misma sesión en solo-observar (BVSALA_GATEWAY_OBSERVE_ONLY=1)", "claude-opus-5-5", TAREA_MEDIA, { BVSALA_GATEWAY_OBSERVE_ONLY: "1" }, 0.8, 2.0, BASE_MEDIA, "Paso limpio: el cuerpo viaja intacto y el gateway apunta en sombra lo que las palancas habrían ahorrado. Se compara esa sombra con la diferencia real entre b3 y b4."),
  brazoDeOpcion("b6", "Opción del gateway · la misma sesión con techo de esfuerzo (BVSALA_GATEWAY_EFFORT=low)", "claude-opus-5-5", TAREA_MEDIA, { BVSALA_GATEWAY_EFFORT: "low" }, 0.6, 2.0, BASE_MEDIA, "Diferencia de coste real frente a b3 con el esfuerzo rebajado sin reiniciar la caché, y si la tarea sigue saliendo bien."),
  brazoDeOpcion("b7", "Opción del gateway · modelo hermano, control (claude-fable-5 sin la opción)", "claude-fable-5", TAREA_CORTA, {}, 0.8, 1.8, "inferida: 0,63 $ con Fable 5.2 × 1,25 (Fable 5 cuesta 10 $ / 50 $ por millón)", "El brazo de control de b8."),
  brazoDeOpcion("b8", "Opción del gateway · modelo hermano encendido (BVSALA_GATEWAY_SIBLING_MODEL=1)", "claude-fable-5", TAREA_CORTA, { BVSALA_GATEWAY_SIBLING_MODEL: "1" }, 0.75, 1.8, "inferida, como b7", "Las peticiones a claude-fable-5 viajan con claude-fable-5-1 (lectura de caché más barata): diferencia de coste real frente a b7 y lo que acredita el gateway."),
  {
    id: "c1", grupo: "c", titulo: "SDK de TypeScript · el diseño del GSM8K publicado contra Anthropic (claude-haiku-4-5)",
    queComprueba: "El arnés publicado de GSM8K tal cual (benchmarks/publicados/gsm8k/arnes.ts): 100 problemas únicos, 200 peticiones, 30 % de repeticiones exactas, brazos directo / capa / semántica / todo. Ahorro real y su desglose.",
    estimadoUsd: 0.75, techoUsd: 1.25, baseDeLaEstimacion: "0,73 $ medidos en la tirada publicada (docs/benchmarks/2026-09-28/gsm8k-0431-claude.json); 1,25 $ es el tope duro del propio arnés",
    ejecutar: (ctx, t) =>
      casoGsm8k(ctx, "c1-gsm8k-anthropic", "anthropic/claude-haiku-4-5", t,
        "docs/benchmarks/2026-09-28/gsm8k-0431-claude.json: 32,19 % con claude-haiku-4-5 y la capa 0.4.31 (la tirada se cortó por presupuesto en 116 peticiones). README.md, línea 115, solo cita gpt-4o-mini y claude-sonnet-5. Aquí la capa es el fuente actual, no el paquete 0.4.31."),
  },
  {
    id: "c2", grupo: "c", titulo: "SDK de TypeScript · el GSM8K publicado tal cual (gpt-4o-mini)", requiere: "openai",
    queComprueba: "Si se reproduce el −31,5 % publicado y su desglose, con el mismo arnés, la misma semilla y el mismo flujo.",
    estimadoUsd: 0.13, techoUsd: 0.8, baseDeLaEstimacion: "0,125 $ medidos en la tirada publicada (docs/benchmarks/2026-09-28/gsm8k-0431.json); 0,80 $ es el tope duro del propio arnés",
    ejecutar: (ctx, t) =>
      casoGsm8k(ctx, "c2-gsm8k-openai", "openai/gpt-4o-mini", t,
        "README.md, línea 115: «31.50 % (gpt-4o-mini)», intervalo [25,74; 36,75] (docs/PAPER.md). DECISIONES.md: «El 31,5 % de GSM8K se reparte en 24,8 + 5,2 + 1,5 puntos». Aquí la capa es el fuente actual, no el paquete 0.4.31 de la tirada publicada: si la cifra cambia, puede ser por la versión.",
        { punto: 0.315, inf: 0.2574, sup: 0.3675 }),
  },
  {
    id: "c3", grupo: "c", titulo: "SDK de TypeScript · el paquete publicado como middleware del SDK oficial de Anthropic (Haiku 5.5)",
    queComprueba: "Lo que instala un cliente: 20 llamadas con 6 repeticiones exactas, con y sin la capa. Cuántas llamadas evita y el ahorro real según el usage de Anthropic.",
    estimadoUsd: 0.01, techoUsd: 0.1, baseDeLaEstimacion: "inferida: 40 llamadas mínimas con Haiku 5.5",
    ejecutar: casoSdkRepetidas,
  },
  {
    id: "d1", grupo: "d", titulo: "Cliente de Python contra el gateway con tráfico real",
    queComprueba: "4 peticiones (con y sin stream, una repetida) por el gateway, y que el paquete bvsala de Python lee el estado, los recibos y los totales.",
    estimadoUsd: 0.01, techoUsd: 0.1, baseDeLaEstimacion: "inferida: 4 peticiones mínimas con Haiku 4.5",
    ejecutar: casoPython,
  },
  {
    id: "e1", grupo: "e", titulo: "Aguante · sesión de 60 minutos por el gateway", requiere: "largo",
    queComprueba: "Una petición en stream por minuto durante una hora, en una conversación que crece: ninguna cortada, el gateway vivo al final y un recibo por petición.",
    estimadoUsd: 0.1, techoUsd: 0.5, baseDeLaEstimacion: "inferida: 60 peticiones de pocos cientos de tokens con Haiku 4.5",
    ejecutar: casoAguante,
  },
];
