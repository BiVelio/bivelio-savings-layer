import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";

import { filaDeCatalogo } from "../src/pricing/catalogo.js";
import { VARIABLE_DE_PRECIOS, describirPrecio, leerFicheroDePrecios, type LecturaDePrecios } from "../src/pricing/precios-del-usuario.js";
import { avisoDeNode } from "./node-sin-arreglo.js";
import { FRASE_CLAVE_DE_SERVICIO_Y_PALANCAS, FRASE_DEPENDENCIA_GATEWAY, FRASE_PALANCAS_GATEWAY, GUIA_CLAUDE_CODE_A_MANO, GUIA_INDICE, GUIA_PRECIOS_A_MANO, LO_QUE_ANADE_LA_NUBE, enLineas } from "./textos-publicos.js";

/**
 * `bvsala doctor`: detecta qué terminales de codificación hay en la máquina e
 * imprime, para cada uno, el bloque exacto que lo enruta por el gateway local.
 *
 * Solo imprime. Y de la configuración de los TERMINALES solo mira EXISTENCIA
 * — binarios en el PATH y archivos de configuración de usuario —: no abre ni
 * lee ninguno, y en el informe solo aparecen rutas, jamás contenidos
 * (auth.json, settings con apiKey, etc.).
 *
 * Dos comprobaciones miran algo más, y las dos son de lo NUESTRO (1.2.9):
 *
 *   · `ANTHROPIC_BASE_URL` en el entorno. Si apunta a un puerto de ESTA máquina
 *     y allí no contesta ningún gateway, Claude Code reintenta unos tres
 *     minutos y falla con un «Connection refused» que no nombra a bvsala. El
 *     doctor lo dice arriba del todo, con el arreglo en una línea. La sonda es
 *     un GET a la ruta de estado del gateway en loopback; nunca sale de la
 *     máquina (a un host que no es loopback no se le pregunta nada) y de la
 *     URL solo se imprime el origen, sin credenciales.
 *   · `BVSALA_PRICES_FILE`, el fichero de precios puestos a mano. Es
 *     configuración de bvsala, no de un terminal: se lee y se valida, y el
 *     informe dice qué modelos tarifa y qué entradas se rechazan.
 *
 * La forma del base URL es la trampa central (docs/PASARELA-S3-TERMINALES.md
 * §3): depende del SDK de cada terminal, y una URL copiada de un terminal a
 * otro rompe en silencio (`/v1/v1/messages` → 404 sin medir).
 */
export interface InformeDoctor {
  texto: string;
  /** Ids de los terminales detectados, en el orden del informe. */
  detectados: string[];
}

export interface OpcionesDoctor {
  /** Directorio home; por defecto `os.homedir()`. */
  home?: string;
  /** PATH a sondear; por defecto `process.env.PATH`. */
  path?: string;
  /** Sonda de existencia de rutas; por defecto `fs.existsSync`. */
  existe?: (ruta: string) => boolean;
  /** Sonda de binarios en PATH; por defecto recorre `path` con `existe`, sin spawn. */
  enPath?: (bin: string) => boolean;
  /** El entorno a mirar (`ANTHROPIC_BASE_URL`, `BVSALA_PRICES_FILE`); por defecto `process.env`. */
  env?: NodeJS.ProcessEnv;
  /** Sonda de un origen de loopback; por defecto un GET corto a su ruta de estado. */
  sondear?: (origen: string) => Promise<ResultadoDeSonda>;
  /** Lector del fichero de precios; por defecto `leerFicheroDePrecios`. */
  leerPrecios?: (ruta: string) => LecturaDePrecios;
  /** La versión de Node a juzgar; por defecto la que ejecuta el doctor. */
  node?: string;
}

/** Lo que contestó un origen local: un gateway bvsala, otra cosa, o nadie. */
export type ResultadoDeSonda = "gateway" | "otro" | "nadie";

/** Lo más que espera la sonda. En loopback un gateway vivo contesta en milisegundos. */
export const TOPE_DE_SONDA_MS = 1_500;

const HOSTS_LOCALES: ReadonlySet<string> = new Set(["127.0.0.1", "localhost", "[::1]", "0.0.0.0"]);

/** GET a `/_bvsala/v1/status` del origen: un gateway bvsala contesta JSON con su esquema. */
export async function sondearGateway(origen: string, pedir: typeof fetch = fetch): Promise<ResultadoDeSonda> {
  let r: Response;
  try {
    r = await pedir(`${origen}/_bvsala/v1/status`, {
      method: "GET",
      redirect: "manual",
      signal: AbortSignal.timeout(TOPE_DE_SONDA_MS),
      headers: { accept: "application/json" },
    });
  } catch {
    return "nadie";
  }
  try {
    const json = (await r.json()) as { schema?: unknown } | null;
    return typeof json?.schema === "string" && json.schema.startsWith("bvsala.") ? "gateway" : "otro";
  } catch {
    return "otro";
  }
}

/**
 * Las líneas del doctor sobre `ANTHROPIC_BASE_URL` (vacío si no está puesta).
 * Solo sondea orígenes de ESTA máquina; de la URL imprime el origen, nunca el
 * usuario, la contraseña ni la consulta.
 */
export async function diagnosticoDeBaseUrl(
  env: NodeJS.ProcessEnv,
  sondear: (origen: string) => Promise<ResultadoDeSonda>,
): Promise<string[]> {
  const valor = (env.ANTHROPIC_BASE_URL ?? "").trim();
  if (valor === "") return [];
  let u: URL;
  try {
    u = new URL(valor);
  } catch {
    return [
      "⚠ ANTHROPIC_BASE_URL is set but is not a URL: Claude Code cannot reach any API with it.",
      "  fix: unset ANTHROPIC_BASE_URL   (then run `bvsala claude`, which sets it by itself)",
      "",
    ];
  }
  const origen = u.origin;
  if (!HOSTS_LOCALES.has(u.hostname)) {
    return [`ANTHROPIC_BASE_URL points at ${origen}: not this machine, so the doctor does not probe it.`, ""];
  }
  const lineas: string[] = [];
  const estado = await sondear(origen);
  if (estado === "gateway") {
    lineas.push(`ANTHROPIC_BASE_URL points at ${origen}: a bvsala gateway answers there.`);
  } else if (estado === "otro") {
    lineas.push(
      `ANTHROPIC_BASE_URL points at ${origen}: something answers there, but it is not a bvsala gateway`,
      "  (another proxy of yours?). Claude Code goes through it, not through bvsala, and nothing is metered here.",
    );
  } else {
    lineas.push(
      `⚠ ANTHROPIC_BASE_URL points at ${origen} and NO gateway answers there.`,
      "  Claude Code will retry for about three minutes and then fail with",
      '  "API Error: Connection refused" - an error that does not mention bvsala.',
      "  fix: unset ANTHROPIC_BASE_URL   (and start sessions with `bvsala claude`: it starts and stops its own gateway)",
      `  or start the gateway that URL expects: bvsala gateway --port ${u.port || "80"}`,
      "  If the variable comes back in every new terminal, it is exported in your shell profile or in the `env` block of",
      `  Claude Code's settings.json: remove it there, or use the guarded snippet in ${GUIA_CLAUDE_CODE_A_MANO}`,
    );
  }
  if (/\/v1\/?$/.test(u.pathname)) {
    lineas.push("⚠ it ends in /v1: Claude Code appends /v1/messages itself, so every request would be a 404. Remove the /v1.");
  }
  lineas.push("");
  return lineas;
}

/** Las líneas del doctor sobre el fichero de precios puestos a mano (vacío si la variable no está puesta). */
export function diagnosticoDePrecios(env: NodeJS.ProcessEnv, leer: (ruta: string) => LecturaDePrecios): string[] {
  const ruta = (env[VARIABLE_DE_PRECIOS] ?? "").trim();
  if (ruta === "") return [];
  const l = leer(ruta);
  if (!l.leido) {
    return [
      `⚠ ${VARIABLE_DE_PRECIOS}=${ruta}: ${l.errores[0]}. No hand-set price is in use.`,
      `  format: ${GUIA_PRECIOS_A_MANO}`,
      "",
    ];
  }
  const lineas = [`${VARIABLE_DE_PRECIOS}=${ruta}: prices set by you, for models the built-in catalogue does not have.`];
  for (const [id, e] of l.modelos) {
    // Tres casos, no dos: un id que el catálogo conoce pero que hoy no tiene
    // precio (una fila retirada, como gemini-3.7-flash desde el 2026-10-08)
    // tampoco se tarifa con la cifra del fichero. Decir «your figure» ahí
    // prometía una medición que no llega.
    const fila = filaDeCatalogo(id);
    lineas.push(
      fila === "con-precio"
        ? `  · ${id}: IGNORED - the catalogue already prices this model, and the catalogue wins.`
        : fila === "sin-precio"
          ? `  · ${id}: IGNORED - the catalogue knows this model but has no published price for it in force today; ` +
            "a hand-set price only applies to models the catalogue does not know, so its requests stay not metered."
          : `  · ${id}: ${describirPrecio(e)}   (your figure, not a verified list price; the gateway says so when it uses it)`,
    );
  }
  for (const e of l.errores) lineas.push(`  ⚠ rejected · ${e}`);
  if (l.modelos.size === 0 && l.errores.length === 0) lineas.push("  (no models in it)");
  lineas.push("  Exact model ids only; read once per gateway run (restart it after editing); nothing is downloaded or sent.", "");
  return lineas;
}

/** Las líneas del doctor sobre un Node sin arreglos de seguridad (vacío si está al día). */
export function diagnosticoDeNode(version: string, env: NodeJS.ProcessEnv): string[] {
  const aviso = avisoDeNode(version, env);
  if (aviso === null) return [];
  return [...enLineas(`⚠ ${aviso}`, 112).map((l, i) => (i === 0 ? l : `  ${l}`)), ""];
}

interface Contexto {
  /** `http://127.0.0.1:PUERTO`, sin `/v1` y sin barra final. */
  base: string;
  /** `http://127.0.0.1:PUERTO/v1`, sin barra final. */
  baseV1: string;
  /** El puerto, para las recetas que arrancan su propio gateway. */
  puerto: number;
  /** Rutas absolutas de las configs del terminal, en el orden de `configs`. */
  rutas: string[];
}

interface Terminal {
  id: string;
  nombre: string;
  /** Binario a buscar en el PATH; ausente en extensiones de editor. */
  binario?: string;
  /** Configs de usuario, relativas al home, que se comprueban por existencia. */
  configs: string[];
  /** Las líneas del bloque de configuración. */
  receta: (ctx: Contexto) => string[];
  /** Falso en los que no se pueden detectar (Cline, el BYOK de VS Code, los SDK). */
  detectable: boolean;
  /**
   * La línea de comprobación contra el log, si no es la de /v1/messages: cada
   * terminal lleva la ruta de SU dialecto. `null` solo donde no hay petición de
   * inferencia que buscar en el log (el servidor MCP de Claude Desktop).
   */
  comprobar?: string | null;
  /** El estado de los no detectables, si no es el de una extensión de editor. */
  estadoSinDeteccion?: string;
}

const COMPROBAR =
  "check: the gateway log must show `[gateway] POST /v1/messages …`; " +
  "if you see `/v1/v1/messages`, there is one /v1 too many; if you see a bare `POST /messages`, one is missing.";

/**
 * El prefijo de ruta del base_url de un SDK de OpenAI, por alias de
 * `--upstream`. El gateway cambia solo el ORIGEN y reenvía la ruta que manda el
 * cliente (upstream.ts: `urlHaciaElUpstream`; los alias son orígenes pelados),
 * así que el base_url es el que documenta cada proveedor con
 * `http://127.0.0.1:PUERTO` en lugar de su host. Consultado el 2026-11-22:
 *   · deepseek   api-docs.deepseek.com: base_url `https://api.deepseek.com`, sin ruta;
 *   · moonshot   `https://api.moonshot.cn/v1`;  minimax `/v1` (su doc china da hoy el host
 *                `api.minimax.cn`; el alias apunta a `api.minimaxi.com`, misma ruta);
 *   · qwen       Model Studio: `https://dashscope.aliyuncs.com/compatible-mode/v1`;
 *   · glm        docs.bigmodel.cn: `https://open.bigmodel.cn/api/paas/v4`;
 *   · gemini     `https://generativelanguage.googleapis.com/v1beta/openai/`;
 *   · openrouter openrouter.ai/docs/quickstart: `https://openrouter.ai/api/v1`;
 *   · openai y los servidores locales (Ollama, vLLM, LM Studio): `/v1`.
 * docs/terminales/README.md lleva la misma tabla (un test las compara).
 */
export const PREFIJO_OPENAI_POR_UPSTREAM: ReadonlyArray<readonly [alias: string, prefijo: string]> = [
  ["openai", "/v1"],
  ["deepseek", ""],
  ["moonshot", "/v1"],
  ["minimax", "/v1"],
  ["qwen", "/compatible-mode/v1"],
  ["glm", "/api/paas/v4"],
  ["gemini", "/v1beta/openai"],
  ["openrouter", "/api/v1"],
  ["ollama", "/v1"],
  ["vllm", "/v1"],
  ["lmstudio", "/v1"],
];

/** Los que tienen su propio bloque en el informe (python-openai, ollama-local). */
const LOCALES_U_OPENAI: ReadonlySet<string> = new Set(["openai", "ollama", "vllm", "lmstudio"]);

const TERMINALES: readonly Terminal[] = [
  {
    id: "claude",
    nombre: "Claude Code",
    binario: "claude",
    configs: [],
    detectable: true,
    receta: ({ base }) => [
      "use `bvsala claude` — starts the gateway on an ephemeral port, launches `claude` pointed at it and shuts it down on exit.",
      // Igual que docs/terminales/claude-code.md. ENABLE_TOOL_SEARCH=true solo
      // cambia algo en Claude Code anterior a la v2.1.304 (la documentación
      // oficial: «Before v2.1.304, tool search was off behind a gateway unless
      // ENABLE_TOOL_SEARCH was true, auto, or auto:N»); después es el valor por
      // defecto y ponerlo no hace daño.
      `by hand: ENABLE_TOOL_SEARCH=true ANTHROPIC_BASE_URL=${base} claude   (no /v1: the client appends /v1/messages)`,
      "  ENABLE_TOOL_SEARCH=true only matters before Claude Code v2.1.304; from that version tool search is on by default behind a gateway.",
      "  by hand the gateway must be running first: with ANTHROPIC_BASE_URL set and no gateway, Claude Code retries for ~3 minutes and fails.",
    ],
  },
  {
    id: "codex",
    nombre: "Codex CLI",
    binario: "codex",
    configs: [join(".codex", "config.toml"), join(".codex", "auth.json")],
    detectable: true,
    // Codex solo habla la Responses API: su línea es la de /responses, no la de Messages.
    comprobar:
      "check: the gateway log must show `[gateway] POST /v1/responses …` (API key) or `POST /backend-api/codex/responses …` " +
      "(ChatGPT); `/v1/v1/responses` means one /v1 too many.",
    // e2e 1.2.4 · la URL a mano sin el upstream mandaba la clave de OpenAI a
    // api.anthropic.com: un gateway sin --upstream habla con Anthropic.
    receta: ({ base, puerto, rutas }) => [
      "use `bvsala codex` — it starts its own gateway with the upstream of your auth mode and resolves the base URL prefix:",
      `  API key             → upstream openai,              openai_base_url=${base}/v1`,
      `  ChatGPT subscription → upstream https://chatgpt.com, openai_base_url=${base}/backend-api/codex   (must end exactly there)`,
      "by hand, the gateway needs that same upstream: a gateway started without --upstream forwards to api.anthropic.com.",
      `  API key: bvsala gateway --upstream openai --port ${puerto}, then codex -c openai_base_url=${base}/v1`,
      `  ChatGPT: bvsala gateway --upstream https://chatgpt.com --port ${puerto}, then codex -c openai_base_url=${base}/backend-api/codex`,
      "  (one gateway per upstream: if another terminal already uses this port, pick another one for Codex and change both)",
      `${rutas[1]}: bvsala doctor only checks whether it exists; nothing ever reads it.`,
    ],
  },
  {
    id: "opencode",
    nombre: "opencode",
    binario: "opencode",
    configs: [join(".config", "opencode", "opencode.json")],
    detectable: true,
    receta: ({ baseV1, rutas }) => [
      "use `bvsala opencode` — routes the `anthropic` provider through the gateway with OPENCODE_CONFIG_CONTENT, which",
      "opencode merges over the global and project files: nothing is written to disk. Other providers go direct.",
      `by hand: ${rutas[0]} → provider.anthropic.options.baseURL (the project's opencode.json overrides the global one). WITH /v1.`,
      "{",
      '  "provider": {',
      '    "anthropic": {',
      `      "options": { "baseURL": "${baseV1}" }`,
      "    }",
      "  }",
      "}",
      'alternative: "baseURL": "{env:BVSALA_BASE_URL}" and export the variable; pitfall: without the variable, baseURL is empty.',
    ],
  },
  {
    id: "kilo",
    nombre: "Kilo Code (CLI, VS Code, JetBrains)",
    binario: "kilo",
    configs: [join(".config", "kilo", "kilo.json"), join(".config", "kilo", "kilo.jsonc")],
    detectable: true,
    receta: ({ baseV1, rutas }) => [
      "use `bvsala kilo` for the CLI — routes the `anthropic` provider (your API key) with KILO_CONFIG_CONTENT: nothing is",
      "written to disk. The Kilo Gateway provider (Kilo's own hosted models) and any other provider go direct.",
      `by hand (the VS Code and JetBrains extensions read the same file): ${rutas[0]} → provider.anthropic.options.baseURL. WITH /v1.`,
      "{",
      '  "provider": {',
      '    "anthropic": {',
      `      "options": { "baseURL": "${baseV1}" }`,
      "    }",
      "  }",
      "}",
    ],
  },
  {
    id: "copilot",
    nombre: "GitHub Copilot CLI (your own key, BYOK)",
    binario: "copilot",
    configs: [join(".copilot", "config.json")],
    detectable: true,
    comprobar:
      "check: the gateway log must show `[gateway] POST /v1/messages …` (anthropic); `/v1/v1/messages` means one /v1 too many.",
    receta: ({ base, baseV1 }) => [
      "only with your own provider key (BYOK). GitHub-hosted models do not use a base URL: nothing to meter there (/usage).",
      "anthropic type: use `bvsala copilot` with your BYOK variables exported — it keeps your model and key and points",
      `COPILOT_PROVIDER_BASE_URL at the gateway. By hand: COPILOT_PROVIDER_TYPE=anthropic COPILOT_PROVIDER_BASE_URL=${base}   (NO /v1)`,
      `openai type [not validated]: COPILOT_PROVIDER_BASE_URL=${baseV1} against \`bvsala gateway --upstream openai\` (WITH /v1).`,
      "It may call the Responses API over WebSocket, which the gateway answers with 426: keep it only if the log shows",
      "POST /v1/responses or /v1/chat/completions lines with a cost; `did not ask for usage` → BVSALA_GATEWAY_USAGE_INJECT=1.",
    ],
  },
  {
    id: "aider",
    nombre: "Aider",
    binario: "aider",
    configs: [".aider.conf.yml"],
    detectable: true,
    receta: ({ base, baseV1 }) => [
      "use `bvsala aider` — Anthropic models by default. Aider calls through litellm, which reads ANTHROPIC_API_BASE",
      "before ANTHROPIC_BASE_URL and appends /v1/messages: NO /v1.",
      `by hand: ANTHROPIC_API_BASE=${base} aider`,
      `OpenAI models: BVSALA_GATEWAY_UPSTREAM=openai bvsala aider --model <OpenAI model>; by hand, OPENAI_API_BASE=${baseV1} (WITH /v1).`,
      "litellm asks for streamed usage only when it talks to api.openai.com itself: through the gateway, streamed OpenAI",
      "replies are metered only with BVSALA_GATEWAY_USAGE_INJECT=1 or aider --no-stream. An --openai-api-base flag or",
      "openai-api-base in .aider.conf.yml overrides the variable.",
    ],
    comprobar:
      "check: the gateway log must show `[gateway] POST /v1/messages …` (Anthropic models) or `POST /v1/chat/completions …` " +
      "(OpenAI models); if you see `/v1/v1/messages`, there is one /v1 too many; if you see a bare `POST /messages`, one is missing.",
  },
  {
    id: "goose",
    nombre: "Goose",
    binario: "goose",
    configs: [join(".config", "goose", "config.yaml")],
    detectable: true,
    receta: ({ base, rutas }) => [
      `mechanism: ANTHROPIC_HOST environment variable (overrides ${rutas[0]}). NO /v1.`,
      `ANTHROPIC_HOST=${base} ANTHROPIC_API_KEY=… goose`,
    ],
  },
  {
    id: "crush",
    nombre: "Crush",
    binario: "crush",
    configs: [join(".config", "crush", "crushrc")],
    detectable: true,
    receta: ({ baseV1, rutas }) => [
      `mechanism: ${rutas[0]} (Bash); crush.json is deprecated. WITH /v1 and NO trailing slash (the Go SDK resolves relative paths: /v1/ → /v1/v1/messages).`,
      `provider add bvsala --type anthropic --base-url ${baseV1} --api-key "$ANTHROPIC_API_KEY"`,
    ],
  },
  {
    id: "qwen",
    nombre: "Qwen Code",
    binario: "qwen",
    configs: [join(".qwen", "settings.json")],
    detectable: true,
    // e2e 1.2.4 · la clave que lee Qwen Code es la anidada (settingsSchema.ts
    // de QwenLM/qwen-code v0.28.3: security.auth.selectedType); el envoltorio
    // ya lo decía así, el doctor y la guía decían `selectedType` en la raíz.
    receta: ({ base, rutas }) => [
      `mechanism: ANTHROPIC_BASE_URL environment variable + the Anthropic auth type: "security": { "auth": { "selectedType": "anthropic" } }`,
      `in ${rutas[0]} (or qwen --auth-type anthropic). NO /v1 (the official TS SDK appends /v1/messages).`,
      "Qwen Code has no default Anthropic model: set ANTHROPIC_MODEL (or model.name in settings.json).",
      `ANTHROPIC_BASE_URL=${base} ANTHROPIC_API_KEY=… ANTHROPIC_MODEL=<Anthropic model id> qwen`,
      `check by hand that ${rutas[0]} has security.auth.selectedType: anthropic — the doctor does not read the file.`,
    ],
  },
  {
    id: "droid",
    nombre: "Droid (Factory)",
    binario: "droid",
    configs: [join(".factory", "settings.json")],
    detectable: true,
    // El mismo bloque que docs/terminales/droid.md (un test los compara). Los
    // campos, de la doc BYOK de Factory (docs.factory.com/cli/byok/overview):
    // `model` es obligatorio y `displayName` es la etiqueta en /model.
    receta: ({ base, rutas }) => [
      `mechanism: ${rutas[0]} → customModels[] with provider "anthropic"; "model" is required and "displayName" is its label in /model.`,
      "NO /v1: Factory's BYOK docs give https://api.anthropic.com for this provider [not validated by hand: check the gateway log].",
      "{",
      '  "customModels": [',
      "    {",
      '      "model": "<Anthropic model id>",',
      '      "displayName": "<display name>",',
      '      "provider": "anthropic",',
      `      "baseUrl": "${base}",`,
      '      "apiKey": "<your Anthropic API key>"',
      "    }",
      "  ]",
      "}",
    ],
  },
  {
    id: "cline",
    nombre: "Cline",
    configs: [],
    detectable: false,
    receta: ({ baseV1 }) => [
      "mechanism: UI → Anthropic provider → tick \"Use custom base URL\". WITH /v1 (Cline defaults to https://api.anthropic.com/v1 and only normalizes the exact official URL).",
      `Base URL: ${baseV1}`,
    ],
  },
  {
    id: "continue",
    nombre: "Continue (cn CLI and IDE extensions)",
    binario: "cn",
    configs: [join(".continue", "config.yaml")],
    detectable: true,
    receta: ({ baseV1, rutas }) => [
      `mechanism: ${rutas[0]} → the model's apiBase. WITH /v1 (Continue adds the trailing slash and resolves \`messages\` against it).`,
      "models:",
      "  - name: <display name>",
      "    provider: anthropic",
      "    model: <Anthropic model id>",
      "    apiKey: <your Anthropic API key>",
      `    apiBase: ${baseV1}`,
    ],
  },
  {
    id: "vscode-copilot",
    nombre: "GitHub Copilot in VS Code (your own key, BYOK)",
    configs: [],
    detectable: false,
    receta: ({ baseV1 }) => [
      "mechanism: Manage Language Models → Add Models → Custom Endpoint, API type Messages; VS Code opens",
      "chatLanguageModels.json. Put the FULL path in the model's url (VS Code uses an explicit /messages path as-is):",
      `"url": "${baseV1}/messages"`,
      "BYOK covers chat and utility tasks: inline suggestions and embeddings stay on GitHub and are not metered here.",
    ],
  },
  {
    id: "gemini",
    nombre: "Gemini CLI",
    binario: "gemini",
    configs: [join(".gemini", "settings.json")],
    detectable: true,
    // El protocolo de Gemini no pasa por /v1/messages: su línea es la de :generateContent.
    comprobar:
      "check: the gateway log must show `[gateway] POST /v1beta/models/<model>:streamGenerateContent …` (or `:generateContent`) with a cost.",
    // e2e 1.2.4 · el envoltorio arranca su gateway en un puerto EFÍMERO: el
    // --port del doctor solo vale para la receta a mano.
    receta: ({ base, puerto }) => [
      "one command: bvsala gemini   (starts its own gateway with --upstream gemini on an ephemeral port and points",
      "GOOGLE_GEMINI_BASE_URL at it; the port below is only for the manual recipe)",
      `manual: start \`bvsala gateway --upstream gemini --port ${puerto}\`, then run the Gemini CLI with GOOGLE_GEMINI_BASE_URL=${base}`,
      "The gateway reads usage from :generateContent / :streamGenerateContent responses and meters models with a",
      "list price; your GEMINI_API_KEY travels in x-goog-api-key, intact, and never reaches BiVelio.",
    ],
  },
  {
    id: "cursor",
    nombre: "Cursor (your own OpenAI-compatible key, BYOK)",
    binario: "cursor",
    configs: [".cursor"],
    detectable: true,
    comprobar:
      "check: the gateway log must show `[gateway] POST /v1/chat/completions …` (another upstream: its own path); nothing in the " +
      "log means Cursor served the request with one of its own models, which never reach a local gateway.",
    receta: ({ baseV1, puerto }) => [
      "mechanism: Cursor → Settings → Models → OpenAI API Base URL override (BYOK: your own API key for OpenAI-compatible models).",
      `start: bvsala gateway --upstream openai --port ${puerto}`,
      `base URL: ${baseV1}   (WITH /v1, for openai; another upstream keeps its provider's own path: see the openai-compat-cn block)`,
      "Only requests Cursor sends with YOUR key to that base URL pass through the gateway; its own models go",
      "through Cursor's servers and cannot reach a gateway on 127.0.0.1 (their usage dashboard meters those).",
    ],
  },
  {
    id: "claude-via-deepseek",
    nombre: "Claude Code with DeepSeek (its Anthropic-format endpoint)",
    configs: [],
    detectable: false,
    estadoSinDeteccion: "no detection: it is a Claude Code configuration, not a new binary",
    comprobar:
      "check: the gateway log must show `[gateway] POST /v1/messages …` with the DeepSeek model id in the line; " +
      "if you see `/v1/v1/messages`, there is one /v1 too many.",
    receta: ({ base, puerto }) => [
      `start: bvsala gateway --upstream deepseek --port ${puerto}   (the gateway rewrites /v1/messages to DeepSeek's /anthropic endpoint)`,
      `env:   ANTHROPIC_BASE_URL=${base}   ANTHROPIC_AUTH_TOKEN="$DEEPSEEK_API_KEY"   ANTHROPIC_MODEL=deepseek-flash`,
      "Why: deepseek-flash cache reads cost $0.003/1M off-peak ($0.006 at peak) and off-peak input $0.15/1M — the cheapest",
      "sibling for Claude traffic, served in Anthropic's own protocol. Metered (at the peak price) for models with a list",
      "price in the catalog.",
    ],
  },
  {
    id: "openai-compat-cn",
    nombre: "DeepSeek, Qwen, GLM, Moonshot, MiniMax, Gemini, OpenRouter — any OpenAI SDK (Chat Completions)",
    configs: [],
    detectable: false,
    estadoSinDeteccion: "no detection: any language, through the SDK's base URL",
    comprobar:
      "check: the gateway log must show `[gateway] POST <base_url path>/chat/completions …` (`POST /v1/chat/completions` with moonshot, " +
      "`POST /compatible-mode/v1/chat/completions` with qwen); a 404 from the provider means the path is not the one it serves.",
    // e2e 1.2.4 · «qwen, glm… work the same» con …/v1 era falso: el gateway
    // reenvía la ruta tal cual a un ORIGEN pelado (upstream.ts), así que cada
    // proveedor necesita su propio prefijo. Ver PREFIJO_OPENAI_POR_UPSTREAM.
    receta: ({ base, puerto }) => [
      `start: bvsala gateway --upstream <alias> --port ${puerto}   (one gateway per upstream)`,
      "base_url: the gateway swaps only the origin and forwards the path as sent, so keep the provider's own path:",
      ...PREFIJO_OPENAI_POR_UPSTREAM.filter(([alias]) => !LOCALES_U_OPENAI.has(alias)).map(
        ([alias, prefijo]) => `  ${alias.padEnd(10)} → ${base}${prefijo}`,
      ),
      `python: client = OpenAI(base_url="${base}/compatible-mode/v1", api_key="…")   (qwen; the SDK appends /chat/completions)`,
      `node:   const client = new OpenAI({ baseURL: "${base}/compatible-mode/v1" })`,
      'streaming: pass stream_options={"include_usage": True} or the stream is forwarded but NOT metered; the last chunk then has an empty choices list.',
      "Metered for models with a list price in the catalog; a model without one is forwarded but not metered.",
    ],
  },
  {
    id: "ollama-local",
    nombre: "Ollama (or vLLM / LM Studio) — local open-weight models",
    configs: [],
    detectable: false,
    estadoSinDeteccion: "no detection: any OpenAI SDK, pointed at your local server through the gateway",
    // SDK de OpenAI contra un modelo sin precio de lista: la línea que sale es
    // la de Chat Completions, y lleva el motivo por el que no se mide.
    comprobar:
      'check: the gateway log must show `[gateway] POST /v1/chat/completions … · not metered: model "…" has no list price in the catalog`; ' +
      "if you see `/v1/v1/chat/completions`, there is one /v1 too many.",
    receta: ({ baseV1, puerto }) => [
      `start: bvsala gateway --upstream ollama --port ${puerto}   (vllm → localhost:8000, lmstudio → localhost:1234)`,
      `python: client = OpenAI(base_url="${baseV1}", api_key="ollama")   (WITH /v1)`,
      "Local models have no list price, so this traffic is forwarded and logged, not metered in dollars:",
      "use it to give coding agents a local free tier while the gateway keeps metering the paid calls.",
    ],
  },
  {
    id: "claude-desktop",
    nombre: "Claude Desktop (MCP: session status and cost)",
    configs: [],
    detectable: false,
    // Solo MCP: Claude Desktop no manda inferencia por el gateway, así que no
    // hay línea `POST …` que buscar en el log.
    comprobar: null,
    estadoSinDeteccion: "no detection: the recipe is a JSON block for claude_desktop_config.json",
    receta: ({ base }) => [
      "mechanism: Claude Desktop → Settings → Developer → Edit Config (claude_desktop_config.json), add this mcpServers entry:",
      `"mcpServers": { "bvsala": { "command": "bvsala", "args": ["mcp", "--gateway", "${base}"] } }`,
      "The MCP server is read-only. With no gateway and no network: list prices, the init plan of a project and",
      "these recipes. From the gateway's local routes: its status, cost per session and tool-output compaction",
      "decisions. Metadata only: no request ids, no content.",
    ],
  },
  // Los SDK oficiales, en cualquier lenguaje: no hay binario ni config que
  // buscar, así que no se detectan; la receta va siempre. Cada URL termina en
  // comillas a propósito (el test de formas de URL las recorta ahí).
  {
    id: "python-openai",
    nombre: "Python, or any OpenAI SDK (Chat Completions)",
    configs: [],
    detectable: false,
    estadoSinDeteccion: "no detection: any language, through the SDK's base URL",
    comprobar:
      "check: the gateway log must show `[gateway] POST /v1/chat/completions …`; if you see `/v1/v1/chat/completions`, there is one /v1 too many.",
    receta: ({ baseV1, puerto }) => [
      `start: bvsala gateway --upstream openai --port ${puerto}   (one gateway per upstream: if Claude Code already uses this port, pick another and change the URL below to match)`,
      `python: client = OpenAI(base_url="${baseV1}")   (WITH /v1: the SDK appends /chat/completions)`,
      `node:   const client = new OpenAI({ baseURL: "${baseV1}" })`,
      'streaming: pass stream_options={"include_usage": True} (Node: stream_options: { include_usage: true }) or the stream is forwarded but NOT metered; the last chunk then has an empty choices list, so read chunk.choices only when it is not empty.',
      "stream=False is metered from the usage in the JSON body, and so is client.responses.create. Cost is priced at the model's list price;",
      "a model without one is forwarded but not metered, and the gateway log says so on every such request.",
    ],
  },
  {
    id: "python-anthropic",
    nombre: "Python, or any Anthropic SDK (Messages)",
    configs: [],
    detectable: false,
    estadoSinDeteccion: "no detection: any language, through the SDK's base URL",
    receta: ({ base, puerto }) => [
      `start: bvsala gateway --port ${puerto}   (Anthropic is the default upstream)`,
      `python: client = Anthropic(base_url="${base}")   (NO /v1: the SDK appends /v1/messages)`,
      `node:   const client = new Anthropic({ baseURL: "${base}" })`,
      "streamed and stream=False requests are both metered.",
    ],
  },
];

/** Los ids de terminal del informe, en su orden: el enum de `terminal_recipe` (gateway/mcp.ts). */
export const IDS_DE_TERMINAL: readonly string[] = TERMINALES.map((t) => t.id);

/** La receta de UN terminal, tal cual la imprime `doctor` debajo de su título. */
export interface RecetaDeTerminal {
  id: string;
  nombre: string;
  /** Las líneas del bloque, sin la sangría del informe. */
  lineas: string[];
  /** La línea `check:`, o `null` donde no hay petición de inferencia que buscar (Claude Desktop). */
  comprobar: string | null;
}

/**
 * La receta de un terminal para un puerto, SIN detectar nada: no mira el PATH, ni
 * el home, ni el entorno, ni sondea ningún puerto. Pura. Las rutas de configuración
 * salen relativas al home (`~/.codex/auth.json`), nunca resueltas: así no viaja el
 * home de nadie. Son las mismas líneas que `doctor()` con `home: "~"` (un test las
 * compara terminal a terminal). `undefined` si el id no es de {@link IDS_DE_TERMINAL}.
 */
export function recetaDeTerminal(id: string, puerto: number): RecetaDeTerminal | undefined {
  if (!Number.isInteger(puerto) || puerto < 1 || puerto > 65535) {
    throw new RangeError(`[bvsala doctor] invalid port: ${String(puerto)}`);
  }
  const t = TERMINALES.find((x) => x.id === id);
  if (t === undefined) return undefined;
  const base = `http://127.0.0.1:${puerto}`;
  return {
    id: t.id,
    nombre: t.nombre,
    lineas: t.receta({ base, baseV1: `${base}/v1`, puerto, rutas: t.configs.map((c) => join("~", c)) }),
    comprobar: t.comprobar === null ? null : (t.comprobar ?? COMPROBAR),
  };
}

/** Recorre el PATH directorio a directorio con `existe`; nunca lanza procesos. */
function buscadorEnPath(path: string, existe: (ruta: string) => boolean): (bin: string) => boolean {
  const dirs = path.split(delimiter).filter((d) => d.length > 0);
  const sufijos = process.platform === "win32" ? ["", ".exe", ".cmd", ".bat"] : [""];
  return (bin) => dirs.some((dir) => sufijos.some((s) => existe(join(dir, bin + s))));
}

export async function doctor(puerto: number, opts: OpcionesDoctor = {}): Promise<InformeDoctor> {
  if (!Number.isInteger(puerto) || puerto < 1 || puerto > 65535) {
    throw new RangeError(`[bvsala doctor] invalid port: ${String(puerto)}`);
  }
  const home = opts.home ?? homedir();
  const existe = opts.existe ?? existsSync;
  const enPath = opts.enPath ?? buscadorEnPath(opts.path ?? process.env.PATH ?? "", existe);

  const env = opts.env ?? process.env;
  const base = `http://127.0.0.1:${puerto}`;
  const baseV1 = `${base}/v1`;
  const detectados: string[] = [];
  // Lo que puede dejar al usuario sin terminal va ARRIBA, antes de las recetas.
  const delEntorno = [
    ...diagnosticoDeNode(opts.node ?? process.versions.node, env),
    ...(await diagnosticoDeBaseUrl(env, opts.sondear ?? ((o) => sondearGateway(o)))),
    ...diagnosticoDePrecios(env, opts.leerPrecios ?? leerFicheroDePrecios),
  ];
  const lineas: string[] = [
    `bvsala doctor — local gateway at ${base}`,
    "Print only: it writes no configuration. Detection by existence (binaries on the PATH and",
    "user configuration files); the contents of a file are never read.",
    "The gateway starts with no keys at all (COMMUNITY mode: free, nothing sent to BiVelio) and meters every request.",
    FRASE_PALANCAS_GATEWAY,
    `BIVELIO_SERVICE_KEY only adds the cloud (${LO_QUE_ANADE_LA_NUBE}).`,
    ...enLineas(FRASE_CLAVE_DE_SERVICIO_Y_PALANCAS, 112),
    ...enLineas(FRASE_DEPENDENCIA_GATEWAY, 112),
    "",
    ...delEntorno,
  ];

  for (const t of TERMINALES) {
    const rutas = t.configs.map((c) => join(home, c));
    const enElPath = t.binario !== undefined && enPath(t.binario);
    const presentes = rutas.filter((r) => existe(r));
    const detectado = enElPath || presentes.length > 0;
    if (detectado) detectados.push(t.id);

    let estado: string;
    if (!t.detectable) {
      estado = t.estadoSinDeteccion ?? "no automatic detection (editor extension)";
    } else if (detectado) {
      const pistas = [
        ...(enElPath ? [`binary \`${t.binario}\` on PATH`] : []),
        ...presentes.map((r) => `config present: ${r}`),
      ];
      estado = `detected — ${pistas.join("; ")}`;
    } else {
      estado = "not detected";
    }

    lineas.push(`» ${t.id}: ${estado}`);
    lineas.push(`  ${t.nombre}`);
    for (const l of t.receta({ base, baseV1, puerto, rutas })) lineas.push(`  ${l}`);
    if (t.comprobar !== null) lineas.push(`  ${t.comprobar ?? COMPROBAR}`);
    lineas.push("");
  }

  lineas.push(
    "BYOK rule: the recipes for the third-party terminals (opencode, Kilo, Copilot, Aider, Goose, Crush, Qwen Code, Droid,",
    "Cline, Continue) are for API keys. Never route the OAuth of a Claude Pro/Max subscription through the gateway from a",
    "third-party harness - Anthropic forbids it. Claude Code and Codex on a subscription are routed and metered at",
    "list-price equivalent (there is no per-token invoice) and no saving is credited on that traffic.",
    "Any language through the gateway: it measures every request whose usage it can read (Anthropic Messages, OpenAI Chat",
    "Completions and Responses) for models with a list price, and its log line says when one is not metered. The saving",
    "levers of the SDK (npm) are TypeScript; the gateway's own levers apply to Anthropic /v1/messages, free and with no key.",
    `Per-terminal guides: ${GUIA_INDICE}`,
  );

  return { texto: lineas.join("\n"), detectados };
}
