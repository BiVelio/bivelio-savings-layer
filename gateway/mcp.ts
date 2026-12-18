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
 *   · `price_lookup`    — el ÚLTIMO precio de lista publicado que guarda el
 *                         catálogo EMPAQUETADO, con la fecha del catálogo (nunca
 *                         `BVSALA_PRICES_FILE`, nunca primas). No promete que sea
 *                         el de hoy ni que el proveedor siga sirviendo el modelo.
 *                         Para otro día, solo si el catálogo lo respalda (ver
 *                         {@link respaldoDelDia}). Estados, campos y textos, los
 *                         del conector público (apps/web/lib/mcp);
 *   · `install_plan`    — el plan de `init --json` para un proyecto: el mismo
 *                         `detectar` y `planear`; lee solo `package.json` de
 *                         verdad (ver {@link sondaDeSoloPackageJson}), no cita
 *                         nada de ellos salvo versiones, mira existencias, y las
 *                         claves solo por existencia;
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
 *   · EL CATÁLOGO, EN UNA PÁGINA. `tools/list` sirve las seis de una vez, sin
 *     `nextCursor`, y las tres que funcionan sin gateway van primero: un cliente
 *     que solo lea la primera página (Cursor 3.10 lo hacía) las ve todas. Cada
 *     esquema de entrada es mínimo: las de gateway no aceptan argumentos; las sin
 *     gateway aceptan argumentos con esquema CERRADO (`additionalProperties:
 *     false`), que se valida aquí a mano antes de hacer nada. Ninguna muta nada ni
 *     sale de la máquina.
 */

import { closeSync, constants, existsSync, fstatSync, openSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, isAbsolute } from "node:path";

import {
  CATALOGO,
  PRECIOS_AL_DIA,
  claveDeCatalogo,
  clavesRetiradas,
  diaUtc,
  precioDeLista,
  sinPrecioDeCatalogo,
  tramoPorLongitud,
  tramosDePrecio,
  type TramoDePrecio,
} from "../src/pricing/catalogo.js";
import { IDS_DE_TERMINAL, recetaDeTerminal } from "./doctor.js";
import { ESQUEMA_RESUMEN, type ResumenLocal } from "./informes-locales.js";
import {
  conFicheros,
  detectar,
  jsonDelPlan,
  leerArgumentosDeInit,
  planear,
  type MotivoSinDeteccion,
  type SondaDeProyecto,
} from "./init.js";
import { CAPAS, MODOS_DE_COMPACTACION, PROVEEDORES_DE } from "./init-fragmentos.js";

/** Las versiones del protocolo MCP que este servidor habla, de la más nueva a la más vieja. */
export const VERSIONES_MCP = ["2025-06-18", "2025-03-26", "2024-11-05"] as const;
/** El puerto por defecto de `bvsala gateway`. */
export const PUERTO_POR_DEFECTO = 8402;
/** Lo más que se lee de una línea: un mensaje más largo es un error, no una espera infinita. */
export const MAX_BYTES_POR_MENSAJE = 1024 * 1024;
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
/** Lo más largo que devuelve `install_plan` (caracteres del texto): por encima, un error que lo dice. */
export const MAX_CARACTERES_DEL_PLAN = 20_000;

export const HERRAMIENTAS: readonly Herramienta[] = [
  // ── Sin gateway y sin red (fase 4): primero, que es lo que sirve recién instalado ──
  {
    name: "price_lookup",
    title: "List price of a model",
    // El primer trozo es, palabra por palabra, la descripción del conector público.
    description:
      "Looks up the last published list price that the UnTwice price catalog holds for an AI model: USD per million tokens for input, output and cached input, with the catalog key and date. Use it when the user asks what a model costs at list price. It may differ from the provider's price today, and the catalog does not track whether the provider still serves a model. If the catalog already has a later price, it is in nextPrice with its first day. If the model is not in the catalog, or its price there has ended, no price is returned. Not an invoice: no discounts, batch, flex or regional rates. " +
      "The catalog is the one bundled with this package: it works with no gateway and no network. " +
      "With `date`, a price comes back only when the catalog has one with dates that cover that day, or the day is between the catalog's version and today: `announced` is a price the provider has already announced for that day, and `unknown_that_day` means the catalog cannot tell, so none is given.",
    inputSchema: {
      type: "object",
      properties: {
        model: {
          type: "string",
          description: "Model id as sent to the provider, with or without a vendor prefix, for example claude-sonnet-5-5 or openai/gpt-6.2-sol. It must be a catalog key or a dated snapshot of one (the key followed by YYYY-MM-DD or YYYYMMDD): a snapshot is priced as its key, without checking that the snapshot exists. For any other id, such as a -preview or -latest alias that is not in the catalog, the answer says why there is no price and lists similar catalog keys.",
          minLength: 1,
          maxLength: MAX_CARACTERES_DE_MODELO,
        },
        date: {
          type: "string",
          description: "UTC day, YYYY-MM-DD. Leave it out for the last published price. Most models have no price history in the catalog: unless the day is between the catalog's version and today, the answer is then unknown_that_day.",
          pattern: "^\\d{4}-\\d{2}-\\d{2}$",
        },
        promptTokens: {
          type: "integer",
          description: "Prompt length in tokens (fresh input + cache reads + cache writes). It changes the price only for models whose long-prompt rate is in the catalog; for the rest, longPromptRate says that the rate is not in the catalog.",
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
      "What `npx @bivelio/savings-layer init` would set up in a JavaScript or TypeScript project, as JSON: the detected stack, the install line, the keys it uses, the files it would create with their content, and a free local check. Works with no gateway and no network. " +
      "It reads only package.json files (a link to a file with another name is not read) and quotes nothing from them but version numbers; of other files it only checks whether they exist. It never opens a .env file and never writes, installs or runs anything. " +
      "In `keys`, `set` means present in this server's environment, never its value: a key kept only in a .env file shows as not set. The command to apply the plan is in `apply`, for the user to run.",
    inputSchema: {
      type: "object",
      properties: {
        dir: {
          type: "string",
          description: "Absolute path of the project (the folder with its package.json), not a network path. Default: the project this server was started in.",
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
  // ── Las que leen un gateway local en marcha ────────────────────────────────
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
// ruta relativa) se comprueba aquí y vuelve igual que un tipo malo: como error de
// la HERRAMIENTA (`isError: true`), que es lo que el modelo lee y puede corregir.
// Las tres versiones del protocolo que se negocian son ambiguas: citan «Invalid
// input data» entre los errores de herramienta e «Invalid arguments» entre los de
// protocolo. Se elige `isError` por la 2026-07-28, que ya no lo es («Input
// validation errors» es error de herramienta); -32602 queda para la herramienta
// desconocida y la petición mal formada.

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

/** Lo que devuelve una herramienta sin gateway: datos, un error de herramienta, o un argumento que no vale (también `isError`, con el nombre de la herramienta delante). */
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
 *
 * El nombre que cuenta es el del fichero REAL, con los enlaces resueltos: un
 * repositorio puede traer un `package.json` que sea un enlace a un `.env`. Los de
 * pnpm siguen valiendo: enlazan la carpeta del paquete, y dentro el fichero se
 * llama igual. Se abre la ruta ya resuelta y sin seguir otro enlace, y el tipo y
 * el tamaño se miran en lo abierto, no en la ruta.
 */
export const sondaDeSoloPackageJson: SondaDeProyecto = {
  leer: (ruta) => {
    if (basename(ruta) !== "package.json") return undefined;
    let fd: number | undefined;
    try {
      const real = realpathSync(ruta);
      if (basename(real) !== "package.json" || !statSync(real).isFile()) return undefined;
      // En Windows estas dos banderas no existen: `undefined | x` es `x`.
      fd = openSync(real, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
      const st = fstatSync(fd);
      if (!st.isFile() || st.size > MAX_BYTES_DE_PACKAGE_JSON) return undefined;
      return readFileSync(fd, "utf8");
    } catch {
      return undefined;
    } finally {
      if (fd !== undefined) closeSync(fd);
    }
  },
  existe: (ruta) => existsSync(ruta),
};

/** El proyecto por defecto: `CLAUDE_PROJECT_DIR` si es absoluto, si no el directorio de trabajo. */
function dirDelProceso(): string {
  const d = process.env.CLAUDE_PROJECT_DIR?.trim();
  return d && isAbsolute(d) ? d : process.cwd();
}

/** Con `promptTokens` y sin tramo largo en el catálogo: que nadie lea el precio corto como el de ese prompt. */
const SIN_TRAMO_LARGO = "not in this catalog: promptTokens did not change the price shown, and the provider may charge more for long prompts";

/**
 * La nota de toda respuesta con un precio, detrás de lo que dice cuál es («Last
 * published list price on record in »…). Palabra por palabra, la del conector
 * público, y al final lo que solo vale aquí.
 */
const notaDePrecio = (q: { tramoLargo: boolean; fechaSinDato: boolean; sinCache: boolean }): string =>
  "the UnTwice price catalog (catalogVersion is the day it last changed), in USD per million tokens; the provider may have changed it since. " +
  "The catalog does not track whether the provider still serves a model: some entries are retired models with their last published price. " +
  "Not an invoice: negotiated discounts, batch, flex and regional rates, cache-write premiums and taxes are not included" +
  (q.tramoLargo
    ? ". Prompts longer than longPromptPrice.appliesOverPromptTokens cost the rate in longPromptPrice; its applied field says whether usdPerMillionTokens is already that rate."
    : ", nor any higher rate the provider may charge for long prompts.") +
  (q.fechaSinDato ? " A null date is one the catalog does not record." : "") +
  (q.sinCache ? " The catalog has no cached-input rate for this model: UnTwice prices its cached tokens as input." : "") +
  " This is the catalog bundled with this package; prices you set by hand (BVSALA_PRICES_FILE) are not read here.";

/**
 * Qué es la cifra de una fila cuando no es, sin más, la tarifa en USD que publica el
 * proveedor. El catálogo lo sabe, pero solo en sus comentarios (src/pricing/catalogo.ts):
 * las filas de DeepSeek van a la tarifa de PUNTA («Off-peak rates are half of the
 * peak rates», también la lectura de caché) y las de GLM, publicadas en yuanes, se
 * convierten a 7,2 CNY/USD. El test compara esta tabla con esos comentarios, fila a
 * fila: si el catálogo añade otra o cambia el cambio, falla.
 */
const BASE_DEL_PRECIO: Readonly<Record<string, string>> = {
  "deepseek-flash": "peak-hour rate; off-peak is half",
  "deepseek-v4-pro": "peak-hour rate; off-peak is half",
  "glm-5.3": "converted from CNY at 7.2 CNY/USD",
  "glm-5.3-flash": "converted from CNY at 7.2 CNY/USD",
  // Alibaba Cloud Model Studio publica qwen-plus por región; la fila del catálogo es la
  // de China continental y «Global», primer tramo (hasta 128K de entrada): $0.115 / $0.287.
  // La internacional (Singapur) es $0.4 / $1.2 (alibabacloud.com/help/en/model-studio/model-pricing, leído el 17-12-2026).
  "qwen-plus": "Chinese mainland and Global deployment rate, for prompts up to 128K tokens; the International (Singapore) rate is higher",
};

/**
 * Los tramos (`clave desde`) cuya fecha de inicio el catálogo marca como INFERIDA,
 * no citada, y de dónde sale. Va junto a la fecha, en `fromBasis`. El test la
 * compara con los comentarios de src/pricing/catalogo.ts.
 */
const INICIO_INFERIDO: Readonly<Record<string, string>> = {
  "gpt-5.6-sol 2026-12-01": "inferred: the day after the announced end of the promotional price; the provider does not state the date",
};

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
 * Hasta `n` claves del catálogo parecidas a un id que no tiene: primero las que lo
 * contienen o están contenidas en él, después por distancia de edición. Solo una
 * pista para quien escribió mal el id: nunca se tarifa con un parecido. También las
 * retiradas: preguntar por ellas dice desde cuándo no tienen precio.
 */
export function modelosParecidos(model: string, n = MAX_PARECIDOS): string[] {
  const barra = model.lastIndexOf("/");
  const x = (barra >= 0 ? model.slice(barra + 1) : model).toLowerCase();
  if (x === "") return [];
  return [...Object.keys(CATALOGO), ...clavesRetiradas()]
    .map((k) => ({ k, contiene: k.includes(x) || x.includes(k), d: distancia(x, k) }))
    .filter((c) => c.contiene || c.d <= Math.floor(Math.max(x.length, c.k.length) / 2))
    .sort((a, b) => Number(b.contiene) - Number(a.contiene) || a.d - b.d || (a.k < b.k ? -1 : a.k > b.k ? 1 : 0))
    .slice(0, n)
    .map((c) => c.k);
}

const alcanceSinGateway = { readOnly: true, gateway: null, network: false } as const;

/**
 * Instantáneas que el proveedor ha publicado con un precio PROPIO, distinto del de
 * la fila que les da el emparejador del catálogo (USD por millón, entrada / salida).
 * No reciben precio, y la respuesta dice por qué:
 *
 *   · `gpt-4o-2024-05-13`: $5 / $15, no los $2.50 / $10 de gpt-4o
 *     (docs/investigacion/2026-09-27/batch-y-fuera-de-punta.md, H8).
 *   · `gpt-4-1106-vision-preview`: $10 / $30, y `gpt-3.5-turbo-0613`: $1.50 / $2.00
 *     («Historical price», https://developers.openai.com/api/docs/deprecations,
 *     leída el 2026-12-17), no los $30 / $60 de gpt-4 ni los $0.50 / $1.50 de
 *     gpt-3.5-turbo.
 *   · `gpt-4-0125-preview`: $10 / $30, el de gpt-4-turbo-preview, que apunta a ella
 *     (https://developers.openai.com/api/docs/models/gpt-4-turbo-preview, leída el
 *     2026-12-17), no los $30 / $60 de gpt-4.
 *
 * Las tres últimas tampoco lo recibirían sin estar aquí: no llevan una fecha entera
 * (ver {@link fechaDeInstantanea}). Están para que la respuesta diga el motivo de
 * verdad. `gpt-4-1106-preview` no está porque no consta un precio publicado suyo. El
 * arreglo de fondo es del catálogo, que sí les da la fila de su pariente.
 */
const INSTANTANEAS_CON_PRECIO_PROPIO: ReadonlySet<string> = new Set([
  "gpt-4o-2024-05-13",
  "gpt-4-1106-vision-preview",
  "gpt-4-0125-preview",
  "gpt-3.5-turbo-0613",
]);

/** El id sin el prefijo de quien lo sirve: `openai/gpt-4.1` → `gpt-4.1`. */
const sinVendedor = (model: string) => model.slice(model.lastIndexOf("/") + 1);

/**
 * El día (`AAAA-MM-DD`) de lo que sigue a la clave en el id de una instantánea, si
 * es una fecha de calendario entera: `2024-08-06` (OpenAI) o `20250929` (Anthropic).
 * `9999-99-99`, `00000000`, `0613`, `latest` o `preview-05-20` no lo son.
 */
function fechaDeInstantanea(sufijo: string): string | undefined {
  const dia = /^\d{8}$/.test(sufijo) ? `${sufijo.slice(0, 4)}-${sufijo.slice(4, 6)}-${sufijo.slice(6)}` : sufijo;
  return /^\d{4}-\d{2}-\d{2}$/.test(dia) && esDiaReal(dia) ? dia : undefined;
}

/**
 * Por qué un id que el emparejador lleva a la fila `clave` NO recibe aquí su precio,
 * o `undefined` si lo recibe: es la clave, o una instantánea suya con una fecha de
 * calendario que no pasa de `limite`.
 *
 * Es más estricto que `precioDeLista`, que para tarifar un informe deja heredar a
 * `-latest`, `-preview` o `-0613`: allí una cifra aproximada vale más que ninguna, y
 * aquí se le da a un agente como el precio de ESE id. La misma regla que
 * `precioDeListaPropio`, y además la fecha tiene que existir.
 */
function porQueNoHereda(model: string, clave: string, limite: string): string | undefined {
  const id = sinVendedor(model);
  if (id === clave) return undefined;
  const fecha = fechaDeInstantanea(id.slice(clave.length + 1));
  if (INSTANTANEAS_CON_PRECIO_PROPIO.has(fecha === undefined ? id : `${clave}-${fecha}`)) {
    return `The catalog has no row for this snapshot. Its provider has published a price of its own for it, different from the price of ${clave}, so that one is not given here.`;
  }
  if (fecha === undefined) {
    return `This id is neither a row of the catalog nor a row followed by the full date of a snapshot (YYYY-MM-DD or YYYYMMDD), so no price is given: it may have a price of its own. The closest row is ${clave}.`;
  }
  if (fecha > limite) return `The date in this id is after ${limite}, so no price is given. The closest row is ${clave}.`;
  return undefined;
}

/** Qué sabe el catálogo del precio de una clave un día concreto. */
export type Respaldo =
  /** El catálogo sabe que ese precio regía (o rige) ese día. */
  | { que: "en-vigor"; tramo: TramoDePrecio }
  /** Un día futuro dentro de un tramo que el proveedor ya ha anunciado con su fecha. */
  | { que: "anunciado"; tramo: TramoDePrecio }
  /** Hay un precio cerca, pero nada dice que fuera el de ese día. */
  | { que: "sin-datos"; tramo: TramoDePrecio; futuro: boolean }
  /** El catálogo conoce el modelo y sabe que ese día no tiene precio (retirado, o el precio acabó). */
  | { que: "sin-precio" };

/**
 * ¿Respalda el catálogo un precio para `dia`? Pura.
 *
 * `precioDeLista` contesta para cualquier día, porque valora peticiones que
 * existieron: un tramo sin `vigenteDesde` rige «desde siempre» y uno sin
 * `vigenteHasta`, «sin fin conocido». Aquí pregunta un agente por el día que
 * quiera, y «no consta» no es «siempre»: claude-sonnet-5-5 leía la caché al doble
 * hasta el 2026-10-06, y claude-haiku-5-5 no existía en 2020. Para afirmar un
 * precio, los dos lados del día tienen que constar:
 *
 *   · que ya regía: el tramo tiene fecha de inicio, o el día no es anterior a la
 *     versión del catálogo (sus filas son las que rigen ese día);
 *   · que seguía rigiendo: el tramo tiene fecha de fin, o el día no pasa de hoy.
 *
 * Un día futuro de un tramo que todavía no ha empezado es lo ANUNCIADO, y se dice así.
 */
export function respaldoDelDia(clave: string, dia: string, hoy: string): Respaldo {
  const tramo = tramosDePrecio(clave).find(
    (t) => (t.vigenteDesde === undefined || dia >= t.vigenteDesde) && (t.vigenteHasta === undefined || dia < t.vigenteHasta),
  );
  if (tramo === undefined) return { que: "sin-precio" };
  const [primero, ultimo] = hoy < PRECIOS_AL_DIA ? [hoy, PRECIOS_AL_DIA] : [PRECIOS_AL_DIA, hoy];
  if (tramo.vigenteDesde !== undefined && tramo.vigenteDesde > ultimo) return { que: "anunciado", tramo };
  if (tramo.vigenteDesde === undefined && dia < primero) return { que: "sin-datos", tramo, futuro: false };
  if (tramo.vigenteHasta === undefined && dia > ultimo) return { que: "sin-datos", tramo, futuro: true };
  return { que: "en-vigor", tramo };
}

/** Las fechas de un tramo como las lee un agente: el último día INCLUIDO, `null` donde el catálogo no tiene fecha, y `fromBasis` si la de inicio es inferida. */
function fechasDelTramo(clave: string, t: TramoDePrecio) {
  const inferida = INICIO_INFERIDO[`${clave} ${t.vigenteDesde}`];
  return {
    from: t.vigenteDesde ?? null,
    ...(inferida !== undefined ? { fromBasis: inferida } : {}),
    lastDay: t.vigenteHasta === undefined ? null : diaUtc(Date.parse(`${t.vigenteHasta}T00:00:00Z`) - 86_400_000),
  };
}

const usdPorMillon = (p: TramoDePrecio["precio"]) => ({
  input: porMillon(p.inputPer1k),
  output: porMillon(p.outputPer1k),
  ...(p.cachedInputPer1k !== undefined ? { cachedInput: porMillon(p.cachedInputPer1k) } : {}),
});

/** `price_lookup`: el último precio de lista publicado que guarda el catálogo EMPAQUETADO. Pura salvo `ahora`. */
export function buscarPrecio(a: Argumentos, ahora: number): SalidaSinGateway {
  const model = String(a.model).trim();
  if (model === "") return { tipo: "argumento", mensaje: "model must not be blank" };
  const fecha = a.date as string | undefined;
  if (fecha !== undefined && !esDiaReal(fecha)) return { tipo: "argumento", mensaje: `date is not a real day: ${fecha}` };
  const hoy = diaUtc(ahora);
  const dia = fecha ?? hoy;
  const at = Date.parse(`${dia}T12:00:00Z`);
  const tokens = a.promptTokens as number | undefined;
  const comun = { scope: alcanceSinGateway, model, lookupDay: dia, catalogVersion: PRECIOS_AL_DIA };
  const resultado = (datos: Record<string, unknown>): SalidaSinGateway => ({ tipo: "resultado", datos });

  // Sin clave, ni se pregunta el precio: `precioDeLista` miraría entonces el
  // fichero del usuario (BVSALA_PRICES_FILE), y esta herramienta solo enseña el
  // catálogo empaquetado. Con clave, `precioDeLista` sale por el tramo del día de
  // esa clave y nunca llega al fichero.
  const clave = claveDeCatalogo(model);
  if (clave === undefined) {
    return resultado({
      status: "not_in_catalog",
      ...comun,
      similar: modelosParecidos(model),
      note:
        "No list price in the catalog for this id (ids are case-sensitive). " +
        "Without one, the gateway forwards its requests and says they are not metered, unless you priced the id by hand in BVSALA_PRICES_FILE.",
    });
  }
  // Antes que nada, si el id es el de esa clave: de un alias no consta nada, ni un
  // precio ni que haya acabado.
  const sinHerencia = porQueNoHereda(model, clave, dia < hoy ? dia : hoy);
  if (sinHerencia !== undefined) {
    return resultado({ status: "not_in_catalog", ...comun, similar: modelosParecidos(model), note: sinHerencia });
  }
  const respaldo = respaldoDelDia(clave, dia, hoy);
  const precio = respaldo.que === "sin-precio" ? undefined : precioDeLista(model, at, tokens);
  if (respaldo.que === "sin-precio" || precio === undefined) {
    const desde = sinPrecioDeCatalogo(model, at)?.desde;
    return resultado({
      status: "no_price_that_day",
      ...comun,
      catalogKey: clave,
      ...(desde !== undefined ? { since: desde } : {}),
      note:
        "The catalog knows this model but has no list price in force on that day" +
        (desde !== undefined ? ` (none since ${desde}: the provider replaced or retired the model, or that price ended)` : "") +
        ". The gateway forwards its requests and reports them as not metered, and a price set by hand does not cover it.",
    });
  }
  const queEs = {
    ...(sinVendedor(model) === clave ? {} : { snapshot: `priced as ${clave}; the snapshot itself is not verified` }),
    ...(Object.hasOwn(BASE_DEL_PRECIO, clave) ? { priceBasis: BASE_DEL_PRECIO[clave]! } : {}),
  };
  const deHoy = respaldoDelDia(clave, hoy, hoy);
  if (respaldo.que === "sin-datos") {
    const conFechas = tramosDePrecio(clave).filter((t) => t.vigenteDesde !== undefined || t.vigenteHasta !== undefined);
    const { lastDay } = fechasDelTramo(clave, respaldo.tramo);
    return resultado({
      status: "unknown_that_day",
      ...comun,
      catalogKey: clave,
      ...(conFechas.length > 0
        ? { ...queEs, recordedPrices: conFechas.map((t) => ({ ...fechasDelTramo(clave, t), usdPerMillionTokens: usdPorMillon(t.precio) })) }
        : {}),
      note:
        (respaldo.futuro
          ? "The catalog has no price announced for that day, so none is given: the last published one can change before then."
          : lastDay !== null
            ? `The catalog has a price whose last day is ${lastDay} but does not record when it started, so it cannot tell whether that price was in force on that day, or whether the model existed yet.`
            : "The catalog does not record what this model cost on that day, so no price is given: it may have been different, or the model may not have existed yet.") +
        (conFechas.length > 0 ? " recordedPrices has every price the catalog holds with a date; null means that date is not recorded." : "") +
        (deHoy.que === "en-vigor" ? " For the last published price, leave date out." : ""),
    });
  }
  const largo = tramoPorLongitud(clave);
  const fechas = fechasDelTramo(clave, respaldo.tramo);
  const tramos = tramosDePrecio(clave);
  const siguiente = tramos[tramos.indexOf(respaldo.tramo) + 1];
  const despues = siguiente && { ...fechasDelTramo(clave, siguiente), usdPerMillionTokens: usdPorMillon(siguiente.precio) };
  // Solo si la fila tiene alguna fecha; un `null` es «el catálogo no la tiene».
  const conAlgunaFecha = fechas.from !== null || fechas.lastDay !== null;
  return resultado({
    status: respaldo.que === "anunciado" ? "announced" : "priced",
    ...comun,
    catalogKey: clave,
    ...queEs,
    ...(tokens !== undefined ? { promptTokens: tokens } : {}),
    usdPerMillionTokens: usdPorMillon(precio),
    ...(conAlgunaFecha ? { inForce: fechas } : {}),
    ...(despues ? { nextPrice: despues } : {}),
    ...(largo !== undefined
      ? {
          longPromptPrice: {
            appliesOverPromptTokens: largo.masDeTokens,
            applied: tokens !== undefined && tokens > largo.masDeTokens,
            usdPerMillionTokens: usdPorMillon(largo.precio),
          },
        }
      : tokens !== undefined
        ? { longPromptRate: SIN_TRAMO_LARGO }
        : {}),
    note:
      (respaldo.que === "anunciado"
        ? `Not in force yet: announced from ${fechas.from}${fechas.lastDay === null ? ", with no end date, so it can change before or after that day" : ` to ${fechas.lastDay}`}. List price from `
        : deHoy.que === "en-vigor" && deHoy.tramo === respaldo.tramo
          ? "Last published list price on record in "
          : "List price for that day, from ") +
      notaDePrecio({
        tramoLargo: largo !== undefined,
        fechaSinDato: conAlgunaFecha && [fechas, despues].some((f) => f?.from === null || f?.lastDay === null),
        sinCache: precio.cachedInputPer1k === undefined,
      }),
  });
}

/**
 * Un texto de `init` en los términos de esta herramienta: aquí no hay `--cwd`, ni
 * `--stack`, ni `--provider`, sino los argumentos `dir`, `stack` y `provider`.
 */
const enTerminosDeMcp = (texto: string) =>
  texto.replaceAll("(--cwd <path>)", "(pass its folder as `dir`)").replace(/--(?=(?:stack|provider|compaction)\b)/g, "");

/**
 * Por qué no hay plan, con las palabras de esta herramienta. Nunca el mensaje de
 * `JSON.parse`: cita un trozo del fichero, y lo que se lee aquí no sale.
 */
function mensajeSinDeteccion(motivo: MotivoSinDeteccion, mensaje: string, dir: string): string {
  if (motivo === "python") return mensaje;
  if (motivo === "json-no-valido") return `the package.json in ${dir} is not valid JSON. Fix it and ask again.`;
  if (motivo === "no-es-un-objeto") return `the package.json in ${dir} is not a JSON object. Fix it and ask again.`;
  return (
    `no package.json in ${dir}. Pass \`dir\`: the absolute path of the project, the folder with its package.json. ` +
    "(A package.json that links to a file with another name, or is over 1 MB, is not read.)"
  );
}

/**
 * Una ruta de red de Windows (`\\servidor\recurso`, también con `//`): abrirla
 * saca tráfico de la máquina, y esta herramienta promete que no. En los demás
 * sistemas `//x` es `/x`, y se rechaza igual para no tener dos reglas.
 */
const esRutaDeRed = (ruta: string) => /^[\\/]{2}/.test(ruta);

/** `install_plan`: el plan de `init --json` para un proyecto. No escribe, no instala, no ejecuta. */
export function planDeInstalacion(a: Argumentos, e: EntornoSinGateway): SalidaSinGateway {
  const dir = (a.dir as string | undefined) ?? e.dirPorDefecto();
  if (esRutaDeRed(dir)) return { tipo: "argumento", mensaje: "dir must be a path on this machine, not a network path (it starts with two slashes)" };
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
  if (!leido.ok) return { tipo: "argumento", mensaje: enTerminosDeMcp(leido.mensaje) };
  const detectado = detectar(leido.valor.cwd, e.sonda);
  if (!detectado.ok) return { tipo: "error", mensaje: mensajeSinDeteccion(detectado.motivo, detectado.mensaje, dir) };
  const planeado = planear(detectado.valor, leido.valor, { node: e.node, env: e.envPuesta });
  if (!planeado.ok) return { tipo: "error", mensaje: enTerminosDeMcp(planeado.mensaje) };
  const conAvisos = { ...planeado.valor, avisos: planeado.valor.avisos.map(enTerminosDeMcp) };
  const plan = JSON.parse(jsonDelPlan(conFicheros(conAvisos, e.sonda), e.version)) as Record<string, unknown>;
  const npx = `npx -y @bivelio/savings-layer@${e.version} init`;
  const opciones = banderas.length ? ` ${banderas.join(" ")}` : "";
  const datos = {
    scope: alcanceSinGateway,
    ...plan,
    apply: {
      command: `${npx} --write${opciones}`,
      cwd: dir,
      note:
        "For the user to run in that folder. It prints this plan, asks before writing and only creates new files: an existing file is never overwritten. " +
        "Without a terminal it needs --yes, which is the user's call. Nothing was written, installed or run to produce this plan.",
    },
  };
  // El plan ronda los 19.000 caracteres en el peor caso; lo que puede pasarlo del
  // tope es una ruta larguísima. Se dice, en vez de que lo corte el cliente.
  if (JSON.stringify(datos).length > MAX_CARACTERES_DEL_PLAN) {
    return {
      tipo: "error",
      mensaje: `the plan is over ${MAX_CARACTERES_DEL_PLAN} characters, so it is not returned here. The user can print it from the project's folder: ${npx} --json${opciones}`,
    };
  }
  return { tipo: "resultado", soloTexto: true, datos };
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

/** The port of a gateway URL, for the hint to start it on that same port; the default one if it cannot be read. */
function puertoDe(url: string): number {
  try {
    const u = new URL(url);
    return u.port ? Number(u.port) : PUERTO_POR_DEFECTO;
  } catch {
    return PUERTO_POR_DEFECTO;
  }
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
        mensaje: `the local gateway at ${o.gateway} is not answering. Start it (bvsala gateway --upstream anthropic --port ${puertoDe(o.gateway)}) or pass --gateway/--port.`,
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
            "UnTwice, local and read-only. With no gateway and no network: price_lookup (the last published list price of a model on record in the catalog of this package, with the catalog's date: not an invoice, and not a promise that it is today's price or that the model is still served; for another day, only when the catalog can back it), " +
            "install_plan (what `npx @bivelio/savings-layer init` would set up in a JavaScript or TypeScript project; it writes nothing and says only whether each key is set) " +
            "and terminal_recipe (how to route a coding terminal through a local gateway). From a running local bvsala gateway: gateway_status, session_costs " +
            "and compaction_opportunities, metadata only. No prompt, answer or key value is ever returned, and nothing can be changed from here.",
        });
      }
      case "ping":
        return ok(id, {});
      case "tools/list":
        // Una sola página: este servidor no da ningún cursor, así que ninguno vale.
        if (params.cursor !== undefined) return fallo(id, ERROR_PARAMETROS, "invalid cursor");
        return ok(id, { tools: HERRAMIENTAS });
      case "tools/call": {
        const nombre = params.name;
        const herramienta = typeof nombre === "string" ? HERRAMIENTAS.find((h) => h.name === nombre) : undefined;
        if (typeof nombre !== "string" || herramienta === undefined) {
          return fallo(id, ERROR_PARAMETROS, `unknown tool: ${typeof nombre === "string" ? nombre.slice(0, 80) : String(nombre)}`);
        }
        const args = params.arguments;
        if (SIN_GATEWAY.has(nombre)) {
          // `arguments` que no es un objeto: la PETICIÓN está mal formada, no un valor.
          if (args !== undefined && (args === null || typeof args !== "object" || Array.isArray(args))) {
            return fallo(id, ERROR_PARAMETROS, `${nombre}: arguments must be an object`);
          }
          const v = validarArgumentos(herramienta.inputSchema, args);
          if (!v.ok) return ok(id, errorDeHerramienta(`${nombre}: ${v.mensaje}`));
          let s: SalidaSinGateway;
          try {
            s = llamarSinGateway(nombre, v.valor);
          } catch (err) {
            // Un fallo inesperado es un error de la herramienta, nunca una excepción
            // que pare la cola de stdio (y con ella todas las respuestas siguientes).
            // Sin el mensaje de la excepción: puede citar lo que se estaba leyendo.
            s = { tipo: "error", mensaje: `${nombre} failed unexpectedly (${err instanceof Error ? err.name : "unknown error"})` };
          }
          if (s.tipo === "argumento") return ok(id, errorDeHerramienta(`${nombre}: ${s.mensaje}`));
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
