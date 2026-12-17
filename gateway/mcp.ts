/**
 * `bvsala mcp` — UN SERVIDOR MCP DE SOLO LECTURA sobre los metadatos del gateway
 * LOCAL (plan Caveman 2026-10-14, D12).
 *
 * Un cliente MCP (Claude Code, Codex, un IDE) lo lanza por stdio y puede
 * preguntar, sin salir de la máquina:
 *
 *   · `gateway_status`           — el estado del gateway (`GET /_bvsala/v1/status`);
 *   · `session_costs`            — el coste por sesión del tráfico reciente del
 *                                  gateway, por base de coste y sin mezclarlas.
 *                                  Desde la 1.2.9 el resumen del gateway cuenta
 *                                  TODO el tráfico de inferencia; antes solo las
 *                                  peticiones con `x-bvsala-report`, y con Claude
 *                                  Code de fábrica salía vacío (ver `notaDeCostes`);
 *   · `compaction_opportunities` — las decisiones de la compactación sin pérdida
 *                                  de tool outputs (D03), por código de motivo.
 *
 * Y tres que no necesitan gateway ni red (fase 4 de agentes de código,
 * 17-12-2026), para que el primer uso desde un cliente MCP ya sirva de algo:
 *
 *   · `price_lookup`    — el precio de lista de un modelo en el catálogo
 *                         EMPAQUETADO (nunca `BVSALA_PRICES_FILE`, nunca primas);
 *   · `install_plan`    — el plan de `init --json` para un proyecto: el mismo
 *                         `detectar` y `planear`; lee `package.json` y mira
 *                         existencias, y las claves solo por existencia;
 *   · `terminal_recipe` — la receta de `doctor` para UN terminal, sin detectar,
 *                         leer ni sondear nada.
 *
 * Las reglas, y por qué:
 *
 *   · SOLO LECTURA. No hay herramienta que cambie nada: ni encender una palanca,
 *     ni proponer o lanzar un experimento. Las mutaciones esperan a que exista
 *     la API canónica que las autorice y las audite; hasta entonces, un agente
 *     no tiene por dónde tocar la configuración ni el gasto.
 *   · SOLO METADATOS. Lo que se lee son las rutas locales del gateway, que ya no
 *     llevan contenido: `status` no lleva claves, y `summary` (D12) es una suma
 *     de contadores, bases de coste, modelos y CÓDIGOS de motivo, sin un solo id
 *     de petición ni un byte de prompt, respuesta o tool output.
 *   · SOLO EL GATEWAY LOCAL. El alcance es el proyecto de ESTE gateway: la URL
 *     tiene que ser de loopback (127.0.0.1, localhost, [::1]) y por http. Nada
 *     habla con BiVelio ni con el proveedor.
 *   · SIN DEPENDENCIAS. El SDK de MCP no es una dependencia del paquete, así que
 *     el marco se hace a mano: JSON-RPC 2.0, un mensaje por línea en stdin y
 *     stdout (el transporte stdio de MCP). stdout es SOLO del protocolo; lo
 *     demás, a stderr.
 *   · EL CATÁLOGO, BAJO DEMANDA. `tools/list` pagina (dos herramientas por
 *     página, con `nextCursor`) y cada esquema de entrada es mínimo: las de
 *     gateway no aceptan argumentos; las sin gateway aceptan argumentos con
 *     esquema CERRADO (`additionalProperties: false`), que se valida aquí a mano
 *     antes de hacer nada. Ninguna muta nada ni sale de la máquina.
 */

import { existsSync, readFileSync, statSync } from "node:fs";
import { basename, isAbsolute } from "node:path";

import { CATALOGO, PRECIOS_AL_DIA, claveDeCatalogo, diaUtc, precioDeLista, sinPrecioDeCatalogo, tramoPorLongitud } from "../src/pricing/catalogo.js";
import { IDS_DE_TERMINAL, recetaDeTerminal } from "./doctor.js";
import { ESQUEMA_RESUMEN, type ResumenLocal } from "./informes-locales.js";
import { conFicheros, detectar, jsonDelPlan, leerArgumentosDeInit, planear, type SondaDeProyecto } from "./init.js";
import { CAPAS, MODOS_DE_COMPACTACION, PROVEEDORES_DE } from "./init-fragmentos.js";

/** Las versiones del protocolo MCP que este servidor habla, de la más nueva a la más vieja. */
export const VERSIONES_MCP = ["2025-06-18", "2025-03-26", "2024-11-05"] as const;
/** El puerto por defecto de `bvsala gateway`. */
export const PUERTO_POR_DEFECTO = 8402;
/** Lo más que se lee de una línea: un mensaje más largo es un error, no una espera infinita. */
export const MAX_BYTES_POR_MENSAJE = 1024 * 1024;
const TAMANO_DE_PAGINA = 2;
const TOPE_MS = 5_000;

// Códigos de error de JSON-RPC 2.0.
export const ERROR_PARSEO = -32700;
export const ERROR_PETICION = -32600;
export const ERROR_METODO = -32601;
export const ERROR_PARAMETROS = -32602;

/** Una propiedad de un esquema de entrada: solo texto o entero, que es lo que el validador sabe comprobar. */
export type PropiedadDeEsquema =
  | {
      type: "string";
      description: string;
      minLength?: number;
      maxLength?: number;
      pattern?: string;
      enum?: readonly string[];
    }
  | { type: "integer"; description: string; minimum: number; maximum: number; default?: number };

/** El esquema de entrada de una herramienta: siempre un objeto CERRADO. */
export interface EsquemaDeEntrada {
  type: "object";
  properties: Readonly<Record<string, PropiedadDeEsquema>>;
  required?: readonly string[];
  additionalProperties: false;
}

/** Una herramienta del catálogo. Todas son de solo lectura. */
interface Herramienta {
  name: string;
  title: string;
  description: string;
  inputSchema: EsquemaDeEntrada;
  annotations: { title: string; readOnlyHint: true; destructiveHint: false; idempotentHint: true; openWorldHint: false };
}

const sinArgumentos = { type: "object", properties: {}, additionalProperties: false } as const;
const anotar = (title: string) =>
  ({ title, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }) as const;

/** Lo más largo que se acepta como id de modelo en `price_lookup`. */
export const MAX_CARACTERES_DE_MODELO = 200;
/** El prompt más largo que se acepta en `price_lookup` (tokens). */
export const MAX_TOKENS_DE_PROMPT = 10_000_000;
/** Cuántos parecidos devuelve `price_lookup` cuando el id no está en el catálogo. */
export const MAX_PARECIDOS = 10;

export const HERRAMIENTAS: readonly Herramienta[] = [
  {
    name: "gateway_status",
    title: "Local gateway status",
    description:
      "Status of the local bvsala gateway: version, upstream origin, license state and plan, whether metering is on, and the report mailbox headers. No keys, no content.",
    inputSchema: sinArgumentos,
    annotations: anotar("Local gateway status"),
  },
  {
    name: "session_costs",
    title: "Cost per session",
    description:
      "Cost per Claude Code session of the inference requests that went through this local gateway recently (a rolling window: the last N requests, one hour at most): requests, metered or not and why, and money per cost basis (measured, reference, estimated…) kept apart, never added together. Counts and USD only: no request ids, no content.",
    inputSchema: sinArgumentos,
    annotations: anotar("Cost per session"),
  },
  {
    name: "compaction_opportunities",
    title: "Tool-output compaction opportunities",
    description:
      "What the lossless-data tool-output compaction decided on the requests in this gateway's mailbox: how many tool outputs were compacted, how many were bypassed and why (reason codes), and the ESTIMATED tokens before and after. Estimates, never a verified saving. Read-only: it proposes nothing and changes nothing.",
    inputSchema: sinArgumentos,
    annotations: anotar("Compaction opportunities"),
  },
  // ── Sin gateway y sin red (fase 4) ─────────────────────────────────────────
  {
    name: "price_lookup",
    title: "List price of a model",
    description:
      "List price of an AI model in USD per million tokens (input, output, and cached input where the provider publishes it), from the price catalog bundled with this package. Works with no gateway and no network. " +
      "Pass the model id as the provider writes it (gpt-4.1, claude-sonnet-4-5, gemini-2.5-pro); dated snapshots and known aliases resolve to their row. " +
      "Optional: date (YYYY-MM-DD, UTC, default today) for a past or announced price, and promptTokens for models billed by prompt length. A list price, not your invoice.",
    inputSchema: {
      type: "object",
      properties: {
        model: {
          type: "string",
          description: "Model id as the provider writes it, with or without a vendor prefix (openai/gpt-4.1).",
          minLength: 1,
          maxLength: MAX_CARACTERES_DE_MODELO,
        },
        date: { type: "string", description: "UTC day to price, YYYY-MM-DD. Default: today.", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
        promptTokens: {
          type: "integer",
          description: "Prompt length in tokens (fresh input + cache reads + cache writes). Only changes the price of models billed by prompt length.",
          minimum: 0,
          maximum: MAX_TOKENS_DE_PROMPT,
        },
      },
      required: ["model"],
      additionalProperties: false,
    },
    annotations: anotar("List price of a model"),
  },
  {
    name: "install_plan",
    title: "Install plan for a project",
    description:
      "What `npx @bivelio/savings-layer init` would set up in a JavaScript or TypeScript project, as JSON: the detected stack, the install line, the keys it needs (only whether each one is set, never its value), the files it would create with their content, and a free local check. Works with no gateway and no network. " +
      "It reads package.json files and checks whether some files exist; it never opens a .env file and never writes, installs or runs anything. The command to apply the plan is in `apply`, for the user to run.",
    inputSchema: {
      type: "object",
      properties: {
        dir: {
          type: "string",
          description: "Absolute path of the project (the folder with its package.json). Default: the project this server was started in.",
          minLength: 1,
          maxLength: 4096,
        },
        stack: { type: "string", description: "Use this stack instead of the detected one.", enum: CAPAS },
        provider: {
          type: "string",
          description: "Use this provider instead of the detected one.",
          enum: [...new Set(Object.values(PROVEEDORES_DE).flat())],
        },
        compaction: {
          type: "string",
          description: "Opt-in lossless compaction of JSON tool outputs: off (default), measure (changes nothing, measures) or on.",
          enum: MODOS_DE_COMPACTACION,
        },
      },
      additionalProperties: false,
    },
    annotations: anotar("Install plan for a project"),
  },
  {
    name: "terminal_recipe",
    title: "Gateway recipe for a terminal",
    description:
      "The exact configuration that routes one coding terminal or SDK (Claude Code, Codex, Cursor, Gemini CLI, Aider, opencode, the OpenAI and Anthropic SDKs…) through a local UnTwice gateway on a given port, as `bvsala doctor` prints it. " +
      "Works with no gateway and no network: it detects, reads and probes nothing. Configuration paths are relative to the home directory (~).",
    inputSchema: {
      type: "object",
      properties: {
        terminal: { type: "string", description: "Terminal id, as in `bvsala doctor`.", enum: IDS_DE_TERMINAL },
        port: {
          type: "integer",
          description: `Port of the local gateway. Default: ${PUERTO_POR_DEFECTO}.`,
          minimum: 1,
          maximum: 65535,
          default: PUERTO_POR_DEFECTO,
        },
      },
      required: ["terminal"],
      additionalProperties: false,
    },
    annotations: anotar("Gateway recipe for a terminal"),
  },
];

/** Las herramientas que no leen el gateway: funcionan sin él y sin red, y son las únicas que aceptan argumentos. */
export const SIN_GATEWAY: ReadonlySet<string> = new Set(["price_lookup", "install_plan", "terminal_recipe"]);

/** Lo que cada código de motivo significa como oportunidad. En inglés: lo lee el agente. */
const OPORTUNIDAD_POR_MOTIVO: Readonly<Record<string, string>> = {
  applied: "already compacted: whitespace removed from strict JSON.",
  not_smaller: "already compact: removing whitespace would not save a token. Nothing to gain.",
  below_threshold: "would save fewer characters than the minimum. Nothing worth changing.",
  not_json: "not a JSON object or array. Out of scope for lossless-data.",
  invalid_json: "looks like JSON but is not strict JSON. Left as is; fixing the tool's output is the only lossless way.",
  duplicate_keys: "JSON with a repeated key: parsers keep only one value, so it cannot be compacted without changing what it says. Fix the tool.",
  invalid_unicode: "contains an unpaired surrogate. Left as is.",
  protected: "a file view or an excepted tool: kept verbatim on purpose (agents edit files by exact match).",
};

// ── La nota de `session_costs`: qué cuenta el resumen de ESTE gateway ────────
//
// Hasta la 1.2.8, `GET /_bvsala/v1/summary` sumaba solo el buzón de informes:
// las peticiones que llegaban con `x-bvsala-report: 1`. Claude Code no manda
// esa cabecera, así que quien instalaba este servidor MCP para ver su coste por
// sesión veía cero sesiones y pensaba que no funcionaba (incidencia del
// 14-12-2026). Desde la 1.2.9 el gateway anota en el resumen TODA petición de
// inferencia. Este servidor puede hablar con un gateway más viejo (los dos se
// instalan por separado en cada máquina), así que mira la versión del gateway y
// dice la verdad de ESE: qué cuenta, y, si es de los viejos, cómo hacer que
// Claude Code mande la cabecera.

/** La primera versión del gateway cuyo resumen cuenta todo el tráfico de inferencia. */
export const RESUMEN_CUENTA_TODO_DESDE = [1, 2, 9] as const;

/** `true`/`false` si la versión se entiende; `null` si no (un gateway sin versión, un texto raro). */
export function resumenCuentaTodo(version: unknown): boolean | null {
  const m = typeof version === "string" ? /^v?(\d{1,6})\.(\d{1,6})\.(\d{1,6})(?:[-+].*)?$/.exec(version.trim()) : null;
  if (!m) return null;
  for (let i = 0; i < 3; i++) {
    const n = Number(m[i + 1]);
    if (n !== RESUMEN_CUENTA_TODO_DESDE[i]) return n > RESUMEN_CUENTA_TODO_DESDE[i]!;
  }
  return true;
}

const NOTA_BASES = "Money is grouped by cost basis and never added across bases: measured and estimated are different things.";
const COMO_ACTIVAR_EN_GATEWAY_VIEJO =
  "This gateway is older than 1.2.9: its summary only counts requests sent with the header x-bvsala-report: 1, and Claude Code does not send it by default. " +
  'Either update bvsala (npm i -g @bivelio/savings-layer@latest) or launch Claude Code with ANTHROPIC_CUSTOM_HEADERS="x-bvsala-report: 1".';

/**
 * La nota que acompaña al coste por sesión. Pura.
 *
 * @param cuentaTodo lo que dijo {@link resumenCuentaTodo} de la versión del gateway.
 * @param ventana la ventana del resumen (cuántas peticiones hay, cuántas caben, cuánto duran).
 * @param sesiones cuántas sesiones trae el resumen.
 */
export function notaDeCostes(
  cuentaTodo: boolean | null,
  ventana: { reports: number; capacity: number; maxAgeMinutes: number },
  sesiones: number,
): string {
  const limites = `the last ${ventana.capacity} requests, ${ventana.maxAgeMinutes} minutes at most`;
  if (cuentaTodo === false) {
    return (
      (sesiones === 0 ? "No sessions here does not mean no traffic. " : "") +
      `${COMO_ACTIVAR_EN_GATEWAY_VIEJO} What is listed is a rolling window (${limites}), not your whole bill. ${NOTA_BASES}`
    );
  }
  const queCuenta =
    cuentaTodo === true
      ? `Every inference request that went through this gateway is counted, whether or not it asked for a report, over a rolling window (${limites}): recent traffic, not your whole bill.`
      : `The gateway did not report a version this server understands, so it cannot tell whether its summary counts every inference request (1.2.9 and later) or only those sent with x-bvsala-report: 1 (before). It is a rolling window (${limites}), not your whole bill.`;
  const vacio =
    sesiones === 0
      ? " No request is in the window: either nothing has gone through this gateway recently, or the terminal is not pointed at it (bvsala claude does it for you; by hand, ANTHROPIC_BASE_URL must be this gateway's URL)." +
        " Note that each `bvsala claude` starts its own gateway on its own port: point --gateway/--port at the one you want to read."
      : "";
  return `${queCuenta}${vacio} ${NOTA_BASES}`;
}

// ── Las herramientas sin gateway (fase 4) ────────────────────────────────────
//
// Las tres son funciones de sus argumentos y de lo que el paquete ya trae (el
// catálogo, `init`, las recetas de `doctor`): ninguna llama a `fetch`, ninguna
// escribe y ninguna lee el entorno salvo lo que se inyecta (la EXISTENCIA de las
// claves para `install_plan`). Los argumentos llegan ya validados contra su
// esquema cerrado; lo que el esquema no puede decir (un día que no existe, una
// ruta relativa) se comprueba aquí y vuelve como -32602, igual que un tipo malo.

/** Los argumentos ya validados de una herramienta. */
export type Argumentos = Readonly<Record<string, string | number>>;

/**
 * Valida `arguments` contra el esquema CERRADO de una herramienta, a mano (el SDK
 * de MCP no es una dependencia): un objeto o nada, ni una clave de más, las
 * obligatorias presentes y cada valor de su tipo y en su rango. Pura.
 */
export function validarArgumentos(esquema: EsquemaDeEntrada, args: unknown): { ok: true; valor: Argumentos } | { ok: false; mensaje: string } {
  const mal = (mensaje: string) => ({ ok: false as const, mensaje });
  const entrada = args === undefined ? {} : args;
  if (entrada === null || typeof entrada !== "object" || Array.isArray(entrada)) return mal("arguments must be an object");
  // Sin prototipo: una clave `__proto__` que llegue en el JSON no toca nada.
  const valor: Record<string, string | number> = Object.create(null) as Record<string, string | number>;
  for (const [clave, v] of Object.entries(entrada)) {
    const p = Object.hasOwn(esquema.properties, clave) ? esquema.properties[clave] : undefined;
    if (p === undefined) {
      const aceptados = Object.keys(esquema.properties);
      return mal(`unknown argument ${JSON.stringify(clave.slice(0, 40))}; ${aceptados.length ? `accepted: ${aceptados.join(", ")}` : "it takes none"}`);
    }
    if (p.type === "integer") {
      if (typeof v !== "number" || !Number.isInteger(v)) return mal(`${clave} must be an integer`);
      if (v < p.minimum || v > p.maximum) return mal(`${clave} must be between ${p.minimum} and ${p.maximum}`);
    } else {
      if (typeof v !== "string") return mal(`${clave} must be a string`);
      const largo = [...v].length;
      if (p.minLength !== undefined && largo < p.minLength) return mal(`${clave} must have at least ${p.minLength} characters`);
      if (p.maxLength !== undefined && largo > p.maxLength) return mal(`${clave} must have at most ${p.maxLength} characters`);
      if (p.pattern !== undefined && !new RegExp(p.pattern, "u").test(v)) return mal(`${clave} must match ${p.pattern}`);
      if (p.enum !== undefined && !p.enum.includes(v)) return mal(`${clave} must be one of: ${p.enum.join(", ")}`);
    }
    valor[clave] = v;
  }
  for (const r of esquema.required ?? []) if (!(r in valor)) return mal(`missing required argument: ${r}`);
  return { ok: true, valor };
}

/** Lo que devuelve una herramienta sin gateway: datos, un error de herramienta, o un argumento que no vale (-32602). */
export type SalidaSinGateway =
  /**
   * `soloTexto`: el JSON va solo como texto, sin `structuredContent` (que el
   * spec deja opcional sin `outputSchema`). Para `install_plan`: con
   * `--compaction measure` el plan pasa de 18.000 caracteres, y repetirlo como
   * texto y como estructura llevaría la respuesta a 40.000 para decir lo mismo.
   */
  | { tipo: "resultado"; datos: Record<string, unknown>; soloTexto?: true }
  | { tipo: "error"; mensaje: string }
  | { tipo: "argumento"; mensaje: string };

/** Lo que las herramientas sin gateway toman del mundo. Todo inyectable para las pruebas. */
export interface EntornoSinGateway {
  /** La versión del paquete: la de `install_plan` y su línea de `npx`. */
  version: string;
  /** Lo único que `install_plan` mira del disco: `package.json` y existencias. */
  sonda: SondaDeProyecto;
  /** ¿Está puesta (y no vacía) esta variable? Solo EXISTENCIA: el valor no sale de aquí. */
  envPuesta: (nombre: string) => boolean;
  /** El proyecto por defecto de `install_plan`. */
  dirPorDefecto: () => string;
  /** Ahora, en ms: el día por defecto de `price_lookup`. */
  ahora: () => number;
  /** La versión de Node que juzga `install_plan`. */
  node: string;
}

/** El `package.json` más grande que `install_plan` lee; uno mayor se trata como ausente. */
export const MAX_BYTES_DE_PACKAGE_JSON = 1024 * 1024;

/**
 * La sonda del disco de `install_plan`: lee SOLO ficheros que se llaman
 * `package.json` (el del proyecto y los de `node_modules/<paquete>`) y de como
 * mucho {@link MAX_BYTES_DE_PACKAGE_JSON}; de todo lo demás, solo si existe.
 * `init` ya no lee nada más; esto lo garantiza también aquí, donde la ruta la
 * elige un agente.
 */
export const sondaDeSoloPackageJson: SondaDeProyecto = {
  leer: (ruta) => {
    if (basename(ruta) !== "package.json") return undefined;
    try {
      const st = statSync(ruta);
      if (!st.isFile() || st.size > MAX_BYTES_DE_PACKAGE_JSON) return undefined;
      return readFileSync(ruta, "utf8");
    } catch {
      return undefined;
    }
  },
  existe: (ruta) => existsSync(ruta),
};

/** El proyecto por defecto: `CLAUDE_PROJECT_DIR` si es absoluto, si no el directorio de trabajo. */
function dirDelProceso(): string {
  const d = process.env.CLAUDE_PROJECT_DIR?.trim();
  return d && isAbsolute(d) ? d : process.cwd();
}

const NOTA_DE_PRECIO =
  "List price from the catalog bundled with this package, in USD per million tokens. It is not your invoice: it leaves out " +
  "negotiated discounts, batch and flex tiers, cache-write premiums and taxes. Prices you set by hand (BVSALA_PRICES_FILE) are not read here.";

/** De USD por 1K (la unidad del catálogo) a USD por millón, sin ruido de coma flotante. */
const porMillon = (porMil: number) => Number((porMil * 1000).toPrecision(12));

/** ¿Es `AAAA-MM-DD` un día que existe (no `2026-02-30`)? */
function esDiaReal(dia: string): boolean {
  const ms = Date.parse(`${dia}T00:00:00Z`);
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === dia;
}

/** Distancia de edición (Levenshtein) entre dos textos cortos. */
function distancia(a: string, b: string): number {
  let previa = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const fila = [i];
    for (let j = 1; j <= b.length; j++) {
      fila[j] = Math.min(previa[j]! + 1, fila[j - 1]! + 1, previa[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    previa = fila;
  }
  return previa[b.length]!;
}

/**
 * Hasta `n` filas del catálogo parecidas a un id que no tiene: primero las que lo
 * contienen o están contenidas en él, después por distancia de edición. Solo una
 * pista para quien escribió mal el id: nunca se tarifa con un parecido.
 */
export function modelosParecidos(model: string, n = MAX_PARECIDOS): string[] {
  const barra = model.lastIndexOf("/");
  const x = (barra >= 0 ? model.slice(barra + 1) : model).toLowerCase();
  if (x === "") return [];
  return Object.keys(CATALOGO)
    .map((k) => ({ k, contiene: k.includes(x) || x.includes(k), d: distancia(x, k) }))
    .filter((c) => c.contiene || c.d <= Math.max(2, Math.floor(Math.max(x.length, c.k.length) / 2)))
    .sort((a, b) => Number(b.contiene) - Number(a.contiene) || a.d - b.d || (a.k < b.k ? -1 : a.k > b.k ? 1 : 0))
    .slice(0, n)
    .map((c) => c.k);
}

const alcanceSinGateway = { readOnly: true, gateway: null, network: false } as const;

/** `price_lookup`: el precio de lista del catálogo EMPAQUETADO. Pura salvo `ahora`. */
export function buscarPrecio(a: Argumentos, ahora: number): SalidaSinGateway {
  const model = String(a.model).trim();
  if (model === "") return { tipo: "argumento", mensaje: "model must not be blank" };
  const fecha = a.date as string | undefined;
  if (fecha !== undefined && !esDiaReal(fecha)) return { tipo: "argumento", mensaje: `date is not a real day: ${fecha}` };
  const dia = fecha ?? diaUtc(ahora);
  const at = Date.parse(`${dia}T12:00:00Z`);
  const tokens = a.promptTokens as number | undefined;
  const comun = { scope: alcanceSinGateway, model, day: dia, catalogVersion: PRECIOS_AL_DIA };

  // Sin clave, ni se pregunta el precio: `precioDeLista` miraría entonces el
  // fichero del usuario (BVSALA_PRICES_FILE), y esta herramienta solo enseña el
  // catálogo empaquetado. Con clave, `precioDeLista` sale por el tramo del día de
  // esa clave y nunca llega al fichero.
  const clave = claveDeCatalogo(model);
  if (clave === undefined) {
    return {
      tipo: "resultado",
      datos: {
        status: "not_in_catalog",
        ...comun,
        similar: modelosParecidos(model),
        note:
          "No list price in the bundled catalog for this id, its dated snapshots or its aliases (ids are case-sensitive). " +
          "Without one, the gateway forwards its requests and says they are not metered, unless you priced the id by hand in BVSALA_PRICES_FILE.",
      },
    };
  }
  const precio = precioDeLista(model, at, tokens);
  if (precio === undefined) {
    const desde = sinPrecioDeCatalogo(model, at)?.desde;
    return {
      tipo: "resultado",
      datos: {
        status: "no_price_that_day",
        ...comun,
        catalogKey: clave,
        ...(desde !== undefined ? { since: desde } : {}),
        note:
          "The catalog knows this model but has no list price in force on that day" +
          (desde !== undefined ? ` (none since ${desde}: retired, or its price ended)` : "") +
          ". Its requests are forwarded and reported as not metered, and a price set by hand does not cover it.",
      },
    };
  }
  const largo = tramoPorLongitud(clave);
  return {
    tipo: "resultado",
    datos: {
      status: "priced",
      ...comun,
      catalogKey: clave,
      usdPerMillionTokens: {
        input: porMillon(precio.inputPer1k),
        output: porMillon(precio.outputPer1k),
        ...(precio.cachedInputPer1k !== undefined ? { cachedInput: porMillon(precio.cachedInputPer1k) } : {}),
      },
      ...(largo !== undefined
        ? {
            promptLengthTier: {
              overTokens: largo.masDeTokens,
              promptTokens: tokens ?? null,
              applied: tokens !== undefined && tokens > largo.masDeTokens,
            },
          }
        : {}),
      note:
        NOTA_DE_PRECIO +
        (precio.cachedInputPer1k === undefined ? " This row has no cached-input rate: cached tokens are priced as input." : ""),
    },
  };
}

/** `install_plan`: el plan de `init --json` para un proyecto. No escribe, no instala, no ejecuta. */
export function planDeInstalacion(a: Argumentos, e: EntornoSinGateway): SalidaSinGateway {
  const dir = (a.dir as string | undefined) ?? e.dirPorDefecto();
  if (!isAbsolute(dir)) return { tipo: "argumento", mensaje: `dir must be an absolute path, got ${JSON.stringify(dir.slice(0, 200))}` };
  const banderas: string[] = [];
  for (const [arg, bandera] of [
    ["stack", "--stack"],
    ["provider", "--provider"],
    ["compaction", "--compaction"],
  ] as const) {
    if (a[arg] !== undefined) banderas.push(bandera, String(a[arg]));
  }
  // El mismo lector de argumentos que `init`: también decide qué pila admite qué proveedor.
  const leido = leerArgumentosDeInit(["--json", "--cwd", dir, ...banderas], dir);
  if (!leido.ok) return { tipo: "argumento", mensaje: leido.mensaje };
  const detectado = detectar(leido.valor.cwd, e.sonda);
  if (!detectado.ok) return { tipo: "error", mensaje: detectado.mensaje };
  const planeado = planear(detectado.valor, leido.valor, { node: e.node, env: e.envPuesta });
  if (!planeado.ok) return { tipo: "error", mensaje: planeado.mensaje };
  const plan = JSON.parse(jsonDelPlan(conFicheros(planeado.valor, e.sonda), e.version)) as Record<string, unknown>;
  return {
    tipo: "resultado",
    soloTexto: true,
    datos: {
      scope: alcanceSinGateway,
      ...plan,
      apply: {
        command: `npx -y @bivelio/savings-layer@${e.version} init --write${banderas.length ? ` ${banderas.join(" ")}` : ""}`,
        cwd: dir,
        note:
          "For the user to run in that folder. It prints this plan, asks before writing and only creates new files: an existing file is never overwritten. " +
          "Without a terminal it needs --yes, which is the user's call. Nothing was written, installed or run to produce this plan.",
      },
    },
  };
}

/** `terminal_recipe`: la receta de `doctor` para un terminal. Pura. */
export function recetaParaTerminal(a: Argumentos): SalidaSinGateway {
  const puerto = (a.port as number | undefined) ?? PUERTO_POR_DEFECTO;
  const r = recetaDeTerminal(String(a.terminal), puerto);
  if (r === undefined) return { tipo: "argumento", mensaje: `terminal must be one of: ${IDS_DE_TERMINAL.join(", ")}` };
  return {
    tipo: "resultado",
    datos: {
      scope: alcanceSinGateway,
      terminal: r.id,
      name: r.nombre,
      port: puerto,
      recipe: r.lineas,
      check: r.comprobar,
      note:
        "Print only: nothing was detected, read or probed. Paths are relative to your home directory (~). " +
        "The gateway starts with no keys at all (free, nothing sent to BiVelio); `bvsala doctor` prints every terminal and which ones are installed.",
    },
  };
}

// ── El marco: JSON-RPC 2.0 ───────────────────────────────────────────────────

type Id = string | number | null;
interface Respuesta {
  jsonrpc: "2.0";
  id: Id;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

const ok = (id: Id, result: unknown): Respuesta => ({ jsonrpc: "2.0", id, result });
const fallo = (id: Id, code: number, message: string): Respuesta => ({ jsonrpc: "2.0", id, error: { code, message } });

function esIdValido(v: unknown): v is string | number {
  return typeof v === "string" || (typeof v === "number" && Number.isFinite(v));
}

export interface OpcionesDeMcp {
  /** La URL BASE del gateway local, ya comprobada (ver {@link urlDelGateway}). */
  gateway: string;
  /** La versión del paquete, para `serverInfo`. */
  version: string;
  /** Inyectable para las pruebas. Por defecto, el `fetch` global. Las herramientas sin gateway no lo usan nunca. */
  fetch?: typeof fetch;
  /** `install_plan`: la sonda del disco. Por defecto, {@link sondaDeSoloPackageJson}. */
  sonda?: SondaDeProyecto;
  /** `install_plan`: ¿está puesta esta variable? Por defecto, la existencia en `process.env`. */
  envPuesta?: (nombre: string) => boolean;
  /** `install_plan`: el proyecto si no se pasa `dir`. Por defecto, `CLAUDE_PROJECT_DIR` o el directorio de trabajo. */
  dirPorDefecto?: () => string;
  /** `price_lookup`: ahora, en ms. Por defecto, `Date.now`. */
  ahora?: () => number;
  /** `install_plan`: la versión de Node. Por defecto, la que ejecuta el servidor. */
  node?: string;
}

/**
 * La URL del gateway a partir de los argumentos de `bvsala mcp`
 * (`--gateway <url>` o `--port <n>`), o el error. Solo loopback y http.
 */
export function urlDelGateway(args: readonly string[]): { ok: true; url: string } | { ok: false; mensaje: string } {
  let url = `http://127.0.0.1:${PUERTO_POR_DEFECTO}`;
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    const v = args[i + 1];
    if (a === "--gateway" && v !== undefined) {
      url = v;
      i++;
    } else if (a === "--port" && v !== undefined) {
      const n = Number(v);
      if (!Number.isInteger(n) || n < 1 || n > 65535) return { ok: false, mensaje: `--port needs a port number, got ${JSON.stringify(v)}` };
      url = `http://127.0.0.1:${n}`;
      i++;
    } else {
      return { ok: false, mensaje: `unknown option: ${a}\nusage: bvsala mcp [--gateway http://127.0.0.1:<port> | --port <port>]` };
    }
  }
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return { ok: false, mensaje: `--gateway is not a URL: ${JSON.stringify(url)}` };
  }
  if (u.protocol !== "http:" || !["127.0.0.1", "localhost", "[::1]"].includes(u.hostname) || u.username || u.password) {
    return {
      ok: false,
      mensaje: "bvsala mcp reads only the local gateway: --gateway must be http://127.0.0.1:<port> (or localhost), without credentials.",
    };
  }
  return { ok: true, url: u.origin };
}

/**
 * El servidor como función de UNA línea a (como mucho) UNA línea: lo que entra
 * por stdin y lo que sale por stdout, sin el transporte. Una notificación (sin
 * `id`) nunca tiene respuesta: devuelve `null`.
 */
export function crearServidorMcp(o: OpcionesDeMcp): { manejar(linea: string): Promise<string | null> } {
  const pedir = o.fetch ?? fetch;
  const entorno: EntornoSinGateway = {
    version: o.version,
    sonda: o.sonda ?? sondaDeSoloPackageJson,
    // Solo EXISTENCIA, como `init`: el valor no se lee más allá de saber si está vacío.
    envPuesta: o.envPuesta ?? ((nombre) => Boolean(process.env[nombre]?.trim())),
    dirPorDefecto: o.dirPorDefecto ?? dirDelProceso,
    ahora: o.ahora ?? Date.now,
    node: o.node ?? process.versions.node,
  };

  /** Las herramientas sin gateway: nunca llaman a `leer()` ni a `fetch`. */
  function llamarSinGateway(nombre: string, a: Argumentos): SalidaSinGateway {
    if (nombre === "price_lookup") return buscarPrecio(a, entorno.ahora());
    if (nombre === "install_plan") return planDeInstalacion(a, entorno);
    return recetaParaTerminal(a);
  }

  async function leer(ruta: string): Promise<{ ok: true; json: unknown } | { ok: false; mensaje: string }> {
    let r: Response;
    try {
      r = await pedir(`${o.gateway}${ruta}`, { method: "GET", signal: AbortSignal.timeout(TOPE_MS), headers: { accept: "application/json" } });
    } catch {
      return {
        ok: false,
        mensaje: `the local gateway at ${o.gateway} is not answering. Start it (bvsala gateway --upstream anthropic) or pass --gateway/--port.`,
      };
    }
    let json: unknown;
    try {
      json = await r.json();
    } catch {
      return { ok: false, mensaje: `the local gateway answered ${r.status} without JSON on ${ruta}` };
    }
    if (!r.ok) {
      // El mensaje de error es del propio gateway (sin contenido). Un 402 es la licencia.
      const m = (json as { error?: { message?: unknown } } | null)?.error?.message;
      return { ok: false, mensaje: `the local gateway answered ${r.status} on ${ruta}${typeof m === "string" ? `: ${m}` : ""}` };
    }
    return { ok: true, json };
  }

  const resultado = (datos: Record<string, unknown>) => ({
    content: [{ type: "text", text: JSON.stringify(datos) }],
    structuredContent: datos,
    isError: false,
  });
  const errorDeHerramienta = (mensaje: string) => ({ content: [{ type: "text", text: mensaje }], isError: true });
  const alcance = { gateway: o.gateway, readOnly: true, note: "metadata of this local gateway only: no request ids, no content" };

  async function resumen(): Promise<{ ok: true; r: ResumenLocal } | { ok: false; mensaje: string }> {
    const l = await leer("/_bvsala/v1/summary");
    if (!l.ok) return l;
    const r = l.json as ResumenLocal;
    if (r?.schema !== ESQUEMA_RESUMEN) {
      return { ok: false, mensaje: `the local gateway does not serve ${ESQUEMA_RESUMEN} (an older bvsala?): update it to use this tool.` };
    }
    return { ok: true, r };
  }

  async function llamar(nombre: string): Promise<unknown> {
    if (nombre === "gateway_status") {
      const l = await leer("/_bvsala/v1/status");
      return l.ok ? resultado({ scope: alcance, status: l.json }) : errorDeHerramienta(l.mensaje);
    }
    if (nombre === "session_costs") {
      const s = await resumen();
      if (!s.ok) return errorDeHerramienta(s.mensaje);
      // La versión del gateway decide qué cuenta su resumen. Si el estado no se
      // puede leer, la nota dice que no se sabe: nunca se afirma de más.
      const estado = await leer("/_bvsala/v1/status");
      const version = estado.ok ? (estado.json as { version?: unknown } | null)?.version : undefined;
      const sesiones = Array.isArray(s.r.sessions) ? s.r.sessions : [];
      return resultado({
        scope: alcance,
        window: s.r.window,
        sessions: sesiones,
        note: notaDeCostes(resumenCuentaTodo(version), s.r.window, sesiones.length),
      });
    }
    // compaction_opportunities
    const s = await resumen();
    if (!s.ok) return errorDeHerramienta(s.mensaje);
    const c = s.r.toolOutputCompaction;
    const oportunidades = Object.entries(c.byReason)
      .sort((a, b) => b[1] - a[1])
      .map(([reason, toolOutputs]) => ({ reason, toolOutputs, meaning: OPORTUNIDAD_POR_MOTIVO[reason] ?? "unknown reason code." }));
    return resultado({
      scope: alcance,
      window: s.r.window,
      toolOutputs: c.decisions,
      applied: c.applied,
      coverage: c.decisions === 0 ? null : Math.round((c.applied / c.decisions) * 1000) / 1000,
      estimatedTokens: { before: c.appliedTokensBefore, after: c.appliedTokensAfter, basis: c.tokenBasis },
      opportunities: oportunidades,
      note:
        c.decisions === 0
          ? "No tool-output decisions in this window. lossless-data runs where the request is built by the SDK (createSavingsLayer with toolOutputCompaction: { profile: 'lossless-data' }); the gateway forwards bytes and does not compact tool outputs. Nothing here is a saving."
          : "Token counts are local estimates, never a verified saving. Experiments (turning a lever on, A/B) are not available here: they wait for the canonical API.",
    });
  }

  async function responder(m: Record<string, unknown>): Promise<Respuesta | null> {
    const tieneId = "id" in m;
    const id: Id = tieneId && esIdValido(m.id) ? m.id : null;
    if (m.jsonrpc !== "2.0" || typeof m.method !== "string" || (tieneId && !esIdValido(m.id))) {
      // Una respuesta del cliente (result/error sin method) no se contesta.
      if (m.jsonrpc === "2.0" && typeof m.method !== "string" && ("result" in m || "error" in m)) return null;
      return fallo(id, ERROR_PETICION, "invalid JSON-RPC 2.0 request");
    }
    const params = (m.params ?? {}) as Record<string, unknown>;
    if (m.params !== undefined && (m.params === null || typeof m.params !== "object" || Array.isArray(m.params))) {
      return tieneId ? fallo(id, ERROR_PARAMETROS, "params must be an object") : null;
    }
    // Las notificaciones no llevan respuesta, ni siquiera de error.
    if (!tieneId) return null;

    switch (m.method) {
      case "initialize": {
        const pedida = params.protocolVersion;
        const version = (VERSIONES_MCP as readonly unknown[]).includes(pedida) ? (pedida as string) : VERSIONES_MCP[0];
        return ok(id, {
          protocolVersion: version,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: "bvsala", title: "UnTwice by BiVelio (local, read-only)", version: o.version },
          instructions:
            "UnTwice, local and read-only. With no gateway and no network: price_lookup (the list price of a model from the catalog in this package, not an invoice), " +
            "install_plan (what `npx @bivelio/savings-layer init` would set up in a JavaScript or TypeScript project; it writes nothing and reads no secret's value) " +
            "and terminal_recipe (how to route a coding terminal through a local gateway). From a running local bvsala gateway: gateway_status, session_costs " +
            "and compaction_opportunities, metadata only. No prompt, answer or key value is ever returned, and nothing can be changed from here.",
        });
      }
      case "ping":
        return ok(id, {});
      case "tools/list": {
        let desde = 0;
        if (params.cursor !== undefined) {
          const c = typeof params.cursor === "string" ? /^p(\d{1,4})$/.exec(params.cursor) : null;
          desde = c ? Number(c[1]) : -1;
          if (desde <= 0 || desde >= HERRAMIENTAS.length) return fallo(id, ERROR_PARAMETROS, "invalid cursor");
        }
        const pagina = HERRAMIENTAS.slice(desde, desde + TAMANO_DE_PAGINA);
        const siguiente = desde + TAMANO_DE_PAGINA;
        return ok(id, { tools: pagina, ...(siguiente < HERRAMIENTAS.length ? { nextCursor: `p${siguiente}` } : {}) });
      }
      case "tools/call": {
        const nombre = params.name;
        const herramienta = typeof nombre === "string" ? HERRAMIENTAS.find((h) => h.name === nombre) : undefined;
        if (typeof nombre !== "string" || herramienta === undefined) {
          return fallo(id, ERROR_PARAMETROS, `unknown tool: ${typeof nombre === "string" ? nombre.slice(0, 80) : String(nombre)}`);
        }
        const args = params.arguments;
        if (SIN_GATEWAY.has(nombre)) {
          const v = validarArgumentos(herramienta.inputSchema, args);
          if (!v.ok) return fallo(id, ERROR_PARAMETROS, `${nombre}: ${v.mensaje}`);
          let s: SalidaSinGateway;
          try {
            s = llamarSinGateway(nombre, v.valor);
          } catch (err) {
            // Un fallo inesperado es un error de la herramienta, nunca una excepción
            // que pare la cola de stdio (y con ella todas las respuestas siguientes).
            s = { tipo: "error", mensaje: `${nombre} failed: ${(err instanceof Error ? err.message : String(err)).slice(0, 200)}` };
          }
          if (s.tipo === "argumento") return fallo(id, ERROR_PARAMETROS, `${nombre}: ${s.mensaje}`);
          if (s.tipo === "error") return ok(id, errorDeHerramienta(s.mensaje));
          return ok(id, s.soloTexto ? { content: [{ type: "text", text: JSON.stringify(s.datos) }], isError: false } : resultado(s.datos));
        }
        if (args !== undefined && (args === null || typeof args !== "object" || Array.isArray(args) || Object.keys(args).length > 0)) {
          return fallo(id, ERROR_PARAMETROS, `${nombre} takes no arguments`);
        }
        return ok(id, await llamar(nombre));
      }
      default:
        return fallo(id, ERROR_METODO, `method not found: ${m.method.slice(0, 80)}`);
    }
  }

  return {
    async manejar(linea: string): Promise<string | null> {
      const texto = linea.replace(/\r$/, "");
      if (texto.trim() === "") return null;
      if (Buffer.byteLength(texto, "utf8") > MAX_BYTES_POR_MENSAJE) {
        return JSON.stringify(fallo(null, ERROR_PETICION, `message larger than ${MAX_BYTES_POR_MENSAJE} bytes`));
      }
      let m: unknown;
      try {
        m = JSON.parse(texto);
      } catch {
        return JSON.stringify(fallo(null, ERROR_PARSEO, "parse error"));
      }
      if (Array.isArray(m)) return JSON.stringify(fallo(null, ERROR_PETICION, "batches are not supported"));
      if (m === null || typeof m !== "object") return JSON.stringify(fallo(null, ERROR_PETICION, "invalid JSON-RPC 2.0 request"));
      const r = await responder(m as Record<string, unknown>);
      return r === null ? null : JSON.stringify(r);
    },
  };
}

/**
 * El transporte stdio: una línea de `entrada`, una respuesta en `salida`, en
 * orden. Termina cuando se cierra la entrada. Una línea más larga que el tope
 * se descarta entera y se contesta con un error.
 */
export function servirPorStdio(
  entrada: NodeJS.ReadableStream,
  salida: NodeJS.WritableStream,
  o: OpcionesDeMcp,
): Promise<void> {
  const servidor = crearServidorMcp(o);
  let resto = "";
  let descartando = false;
  // En orden: cada respuesta espera a la anterior, aunque una herramienta tarde.
  let cola: Promise<void> = Promise.resolve();
  const encolar = (linea: string) => {
    cola = cola.then(async () => {
      const r = await servidor.manejar(linea);
      if (r !== null) salida.write(`${r}\n`);
    });
  };
  return new Promise((resolve) => {
    entrada.setEncoding?.("utf8");
    entrada.on("data", (trozo: string | Buffer) => {
      resto += typeof trozo === "string" ? trozo : trozo.toString("utf8");
      let i: number;
      while ((i = resto.indexOf("\n")) >= 0) {
        const linea = resto.slice(0, i);
        resto = resto.slice(i + 1);
        if (descartando) {
          descartando = false;
          continue;
        }
        encolar(linea);
      }
      if (resto.length > MAX_BYTES_POR_MENSAJE) {
        resto = "";
        if (!descartando) {
          descartando = true;
          encolar("x".repeat(MAX_BYTES_POR_MENSAJE + 1));
        }
      }
    });
    entrada.on("end", () => {
      if (resto !== "" && !descartando) encolar(resto);
      void cola.then(() => resolve());
    });
  });
}
