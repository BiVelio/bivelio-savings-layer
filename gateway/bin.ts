#!/usr/bin/env node
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { normalizarBanderasDelGateway } from "./banderas.js";
import { describirEstadoDeElision } from "./palanca.js";
import { describirEstadoDeEsfuerzo } from "./esfuerzo.js";
import { describirEstadoDeHermano } from "./hermano.js";
import {
  arrancarGateway,
  instalarRedDeSeguridad,
  leerTimeoutDeUpstream,
  leerTopeDeCuerpo,
  TIMEOUT_UPSTREAM_POR_DEFECTO_MS,
  TOPE_DE_CUERPO_POR_DEFECTO_MB,
  VARIABLE_TIMEOUT_UPSTREAM,
  VARIABLE_TOPE_DE_CUERPO,
  type GatewayArrancado,
} from "./servidor.js";
import { resumenDeDegradaciones } from "./degradacion.js";
import {
  argumentoDesconocido,
  decidirArranque,
  flagDePuerto,
  isChildInfoRequest,
  mensajeDeFalloDeArranque,
  retiredNameErrors,
} from "./argumentos.js";
import { LICENSE_SERVER_URL, resolveStartupLicense } from "./license.js";
import {
  envoltorioDe,
  esTerminalConEnvoltorio,
  impedimentoDeEnvoltorio,
  mensajeDeTerminalAusente,
  modoAuthCodex,
  resolverBinarioWindows,
  TERMINALES_CON_ENVOLTORIO,
  upstreamHeredado,
} from "./envoltorios.js";
import { resumenDeMedicion } from "./recuento.js";
import { UMBRAL_REESCRITURA } from "./tarifa.js";
import {
  FRASE_DEPENDENCIA_GATEWAY,
  FRASE_LA_CLAVE_SOLO_ANADE_GATEWAY,
  FRASE_PALANCAS_GATEWAY,
  GUIA_WINDOWS,
  LINEA_MODO_COMUNITARIO,
  LINEA_PALANCAS_SOLO_OBSERVAR,
  LINEA_SOMBRA_SIN_CLAVE,
  LO_QUE_ANADE_LA_NUBE,
  VARIABLE_GATEWAY_SOLO_OBSERVAR,
  enLineas,
  lineaCortaComunitaria,
  lineaDeCoalescencia,
} from "./textos-publicos.js";
import { leerEnrolamiento, planDeAnillo2, upstreamEsLaCaptura } from "./anillo2.js";
import { VARIABLE_CALLAR_AVISO_DE_NODE, avisoDeNode } from "./node-sin-arreglo.js";
import { VARIABLE_CUALQUIER_ORIGEN } from "./procedencia.js";
import { flagDeUpstream, resolverUpstream } from "./upstream.js";
import { connect } from "node:net";

/**
 * ¿Hay alguien escuchando en ese puerto de loopback? Se pregunta ANTES de
 * encadenar: mandar el tráfico a un espía muerto son 502 en cada turno y el
 * dueño se queda sin terminal por un fichero que olvidó borrar.
 */
function puertoEscucha(puerto: number, msTope = 300): Promise<boolean> {
  return new Promise((resolver) => {
    const socket = connect({ port: puerto, host: "127.0.0.1" });
    const cerrar = (vivo: boolean) => {
      socket.destroy();
      resolver(vivo);
    };
    socket.setTimeout(msTope, () => cerrar(false));
    socket.once("connect", () => cerrar(true));
    socket.once("error", () => cerrar(false));
  });
}
import { doctor } from "./doctor.js";
import { conFicheros, detectar, escribirConPermiso, jsonDelPlan, leerArgumentosDeInit, planear, textoDelPlan } from "./init.js";
import { destinoReal, instalarSegunFlags } from "./skill.js";
import { soportaZstd } from "./medidor.js";
import { BV_SALA_VERSION } from "../src/index.js";
import { EMBEDDED_PUBLIC_KEY } from "../src/license/index.js";
import { filaDeCatalogo } from "../src/pricing/catalogo.js";
import { avisosDePreciosDelUsuario } from "../src/pricing/precios-del-usuario.js";

/**
 * El CLI de la pasarela:
 *
 *   `bvsala gateway [--port N] [--upstream U]` — el medidor local para
 *   herramientas que respetan un base URL (Claude Code, el anillo de terminales
 *   compatibles y los SDK oficiales de OpenAI y Anthropic en cualquier lenguaje).
 *   `--upstream` elige el proveedor (gateway/upstream.ts): uno por gateway.
 *
 *   `bvsala claude|codex|goose|qwen|opencode|kilo|copilot|aider [args…]` — cero
 *   configuración: arranca el gateway en un puerto efímero, lanza el terminal
 *   apuntándole y lo apaga al salir, con un resumen de lo medido y lo que no
 *   (tabla en gateway/envoltorios.ts; resumen en gateway/recuento.ts).
 *
 *   `bvsala doctor [--port N]` — detecta terminales instalados e imprime el
 *   bloque de configuración exacto de cada uno (gateway/doctor.ts).
 *
 *   `bvsala init` (y `npx @bivelio/savings-layer init`, porque el paquete tiene un
 *   solo `bin`) — el doctor del SDK: detecta la pila del proyecto e imprime el
 *   código exacto de su adaptador y una comprobación gratuita (gateway/init.ts).
 *
 * El gateway y los envoltorios arrancan SIN LICENCIA en MODO COMUNITARIO (open
 * core): todo el ahorro local, cero telemetría. Con BIVELIO_SERVICE_KEY recogen
 * la licencia de la org y la verifican contra la clave pública embebida
 * (gateway/license.ts); una clave presente pero inválida sigue cerrando la
 * puerta con exit 1 y el arreglo exacto. La ayuda, la versión, el doctor, el
 * skill, init y `bvsala <terminal> --help|-h|--version` no usan el servicio ni
 * la red, y siguen funcionando sin licencia.
 *
 * La decisión «ayuda / versión / arrancar» es una función pura
 * (gateway/argumentos.ts) porque este fichero arranca cosas al importarse y
 * no se puede probar; lo que aquí se hace es ejecutar lo decidido.
 */
const decision = decidirArranque(process.argv.slice(2));

/** Las frases comunes de textos-publicos.ts, al ancho de la ayuda. */
const PIE_DE_PALANCAS = enLineas(
  `${FRASE_PALANCAS_GATEWAY} ${FRASE_LA_CLAVE_SOLO_ANADE_GATEWAY} ${FRASE_DEPENDENCIA_GATEWAY} To only observe, without ` +
    `changing any request, set ${VARIABLE_GATEWAY_SOLO_OBSERVAR}=1.`,
  98,
).join("\n");

/** El umbral de la rebaja de TTL, el MISMO número que decide (gateway/tarifa.ts), en %. */
const UMBRAL_TTL_PCT = Math.round(UMBRAL_REESCRITURA * 100);

function ayuda(): void {
  console.log(`bvsala ${BV_SALA_VERSION} — UnTwice by BiVelio (engine: BV-SALA)

Commands:
  gateway [--port N] [--upstream U] [--verbose]
                         Local saving + metering proxy (default port 8402) for anything that honours a
                         base URL: Claude Code, opencode, Goose, Crush… and the official OpenAI
                         and Anthropic SDKs in any language, Python included.
                         Works out of the box, free, with no keys and zero telemetry (COMMUNITY
                         mode): it meters every request, and one lever is on by default (cache
                         TTL tuning; the others are opt-in, see Environment). On a Claude or
                         ChatGPT subscription, with the defaults, it only measures. BIVELIO_SERVICE_KEY only adds the
                         cloud: ${LO_QUE_ANADE_LA_NUBE}.
                         --upstream openai | anthropic | gemini | deepseek | qwen | glm |
                         moonshot | minimax | openrouter | ollama | vllm | lmstudio | an
                         origin URL (default: anthropic). DeepSeek rewrites Anthropic
                         traffic to its /anthropic endpoint automatically.
                         One gateway talks to ONE upstream: run a second one on another port
                         for the other provider. Behind an origin that is not the provider's
                         own API (a proxy such as LiteLLM), requests are metered but no
                         saving is credited: list prices only hold at the provider's API.
                         --verbose prints the full startup detail (the state of every lever);
                         by default the banner says only what you need to start working.
  claude [args…]         Run Claude Code through the gateway. No configuration needed.
                         An ANTHROPIC_BASE_URL you had already set (a company proxy, LiteLLM…)
                         is never replaced behind your back: the gateway forwards there, or
                         the wrapper stops and says why.
  codex [args…]          Run Codex CLI through the gateway (API key: api.openai.com;
                         ChatGPT auth: chatgpt.com/backend-api/codex, metered at list-price
                         equivalent: a subscription has no per-token invoice).
  goose [args…]          Run Goose (ANTHROPIC_HOST) through the gateway.
  qwen [args…]           Run Qwen Code (ANTHROPIC_BASE_URL) through the gateway.
  opencode [args…]       Run opencode with its anthropic provider through the gateway
                         (OPENCODE_CONFIG_CONTENT; nothing written to disk).
  kilo [args…]           Run the Kilo CLI with its anthropic provider through the gateway
                         (KILO_CONFIG_CONTENT; nothing written to disk).
  copilot [args…]        Run GitHub Copilot CLI through the gateway with your own Anthropic key
                         (BYOK, COPILOT_PROVIDER_TYPE=anthropic). GitHub-hosted models do not
                         use a base URL and are not metered.
  aider [args…]          Run Aider through the gateway: Anthropic models by default
                         (ANTHROPIC_API_BASE); OpenAI with BVSALA_GATEWAY_UPSTREAM=openai.
  gemini [args…]         Run the Gemini CLI through the gateway (GOOGLE_GEMINI_BASE_URL,
                         upstream gemini): usage read from :generateContent responses.
                         Every wrapper prints, on exit, how many requests it metered, what
                         they cost at list price, what the levers saved (or why nothing was
                         saved), and which requests it forwarded without metering, and why.
  doctor [--port N]      Detect installed terminals and print the exact configuration for each.
  skill [--codex [--agents-md]] [--project] [--force]
                         Install the "savings-mode" skill (instructions only): terse output
                         plus surgical tool use to stretch subscription limits. Claude Code:
                         ~/.claude/skills (with --project, .claude/skills here). With --codex,
                         for Codex in ~/.agents/skills (with --project, .agents/skills here),
                         the open Agent Skills location Codex reads. With --codex --agents-md,
                         the same discipline as a marked block in AGENTS.md instead (~/.codex;
                         with --project, ./AGENTS.md), always active. Measure its effect
                         with the gateway; no figure is promised. --project does not write through a
                         symbolic link that leaves the project.
  mcp [--gateway URL | --port N]
                         A read-only MCP server on stdio for your MCP client (Claude Code, Codex,
                         Cursor, VS Code). With no gateway and no network: a model's list price
                         (price_lookup), what init would set up in a project (install_plan, which
                         writes nothing) and the recipe for one terminal (terminal_recipe). From a
                         running local gateway (default http://127.0.0.1:8402): its status, cost
                         per session and tool-output compaction decisions. Metadata only: no
                         request ids, no content, and no tool that changes anything.
  init [--write [--yes]] [--stack S] [--provider P] [--compaction M] [--cwd DIR] [--json]
                         Set up the SDK in a JavaScript/TypeScript project (also:
                         npx @bivelio/savings-layer@latest init). Detects Next.js, Express, the
                         Vercel AI SDK, Mastra, LangChain.js, the Anthropic SDK and the OpenAI SDK,
                         and prints the install line, the keys that are missing, the exact code
                         for your adapter and a free check. Reads package.json files only, never
                         a .env file or a secret's value, and uses no network. It writes nothing
                         unless you pass --write, and then it creates new files only, after
                         asking (--yes without a terminal); an existing file is never overwritten.
                         --stack ai-sdk | mastra | langchain | anthropic-sdk | sdk   (default: detected)
                         --provider openai | anthropic                              (default: detected)
                         --json prints the plan for a script or a coding agent.
                         --compaction off | measure | on                            (default: off)
                           opt-in lossless compaction of JSON tool outputs: "on" adds one option to
                           the wiring where the stack supports it (shown as a diff to review),
                           "measure" adds a module that measures and changes nothing; both add a
                           local check that prints the receipt and the coverage.
  --version | -v         Print the version only.
  --help | -h            This help; also accepted after gateway, doctor, skill or init
                         (\`bvsala gateway --help\` starts nothing; \`bvsala claude --help\` or
                         \`--version\` go straight to the terminal, with no gateway).

  The Spanish spellings --puerto, --proyecto and --forzar were removed in 0.5: they now
  fail with an error that names the English flag.
Environment (on/off flags take 1/0, true/false, yes/no or on/off; any other value is ignored,
with a warning that names it, and the flag keeps its default):
  BIVELIO_SERVICE_KEY    Service key (bvk_…): OPTIONAL. It only adds the cloud: it identifies your
                         organization, collects its license (renewed by itself) and sends usage
                         to your dashboard. With the free Measure license it switches no lever
                         off; with a paid license the levers follow that license, as in 1.2.3
                         (see BVSALA_GATEWAY_ELISION). Without it the gateway runs in COMMUNITY
                         mode: free, metered on this machine, nothing sent to BiVelio.
  BIVELIO_LICENSE_KEY    License key (optional fallback): used only if savings.bivelio.com cannot be
                         reached at start; verified on this machine. Replace it every billing period.
  BVSALA_SEAT_ID         Stable seat identity per replica (optional).
  BVSALA_GATEWAY_UPSTREAM  Alternative upstream: openai | anthropic | an origin URL (default: the
                         terminal's own). --upstream wins over it.
  ${VARIABLE_TIMEOUT_UPSTREAM}
                         How long the gateway waits for the provider, in milliseconds: until the
                         response headers arrive and, after that, between one piece of the body
                         and the next. Default ${TIMEOUT_UPSTREAM_POR_DEFECTO_MS} (${TIMEOUT_UPSTREAM_POR_DEFECTO_MS / 1000} s, what the official Anthropic SDK waits);
                         0 removes the limit. When it runs out the client gets a 504 that says
                         "upstream timed out after N s" (before 1.2.9 Node's 300 s applied and it
                         read "upstream unreachable"). A stream that keeps sending data, pings
                         included, is never cut by it.
  ${VARIABLE_TOPE_DE_CUERPO}
                         The largest request body the gateway accepts, in megabytes. Default
                         ${TOPE_DE_CUERPO_POR_DEFECTO_MB}, above the largest single request of Anthropic, OpenAI and Gemini; 0
                         removes the limit. A larger one gets a 413 and is not read any further.
  ${VARIABLE_CUALQUIER_ORIGEN}
                         =1 also forwards requests without a provider key in their headers that
                         come from a web page on the internet or an HTML file opened from disk,
                         and keyless GETs that call the gateway by a public host name (a tunnel,
                         Tailscale). Off by default: they get a 403. By a public host name, these
                         need it even with a key: an HTML file opened from disk, a web app served
                         over plain http, and any public web app if the address it calls ends in
                         this gateway's own port number. A page that sends any key, even an invented one, gets through
                         if the provider's own CORS allows every site, as vLLM before 0.32 does.
                         Terminals, SDKs, editors, desktop apps, containers and pages served from
                         this machine (localhost, a private IP address, .local) do not need it.
  BVSALA_GATEWAY_COALESCE  =1 enables duplicate-request coalescing (experimental).
  BVSALA_GATEWAY_USAGE_INJECT
                         =1 adds stream_options.include_usage to streamed /v1/chat/completions
                         requests that lack it, so they can be metered. Off by default: the last
                         chunk of those streams then has an empty choices list, which code that
                         reads choices[0] without checking does not expect.
  BVSALA_GATEWAY_SHADOW  =1 enables the shadow lane for context elision (experimental):
                         computes what the elision policy would have saved WITHOUT touching
                         traffic and reports it separately (never counted as a measured saving).
                         Needs BIVELIO_SERVICE_KEY: without one it is ignored (said at startup).
                         Every other lever keeps acting; to turn them ALL off, see the next one.
  BVSALA_GATEWAY_OBSERVE_ONLY
                         =1 puts the gateway in OBSERVE-ONLY mode, on any plan: requests are
                         forwarded byte for byte (no lever, no coalescing, no usage injection),
                         usage is still metered, and what the price levers would have saved is
                         reported separately as an estimate. Off by default: with no keys, with
                         the free Measure license and with a paid one alike, the levers act.
  BVSALA_GATEWAY_ELISION =0 turns OFF every gateway lever (only cache TTL tuning is on by
                         default). With no BiVelio keys (COMMUNITY mode) they are free and need
                         no license, and the free Measure license applies the same levers as no
                         key. With a Pro, Team or Enterprise license the gateway works as in
                         1.2.3: each lever also needs its feature in your organization's license,
                         checked fail-closed (with no service key, or while savings.bivelio.com
                         cannot confirm it, requests travel untouched). A blocked or lapsed
                         license stops the gateway: it answers 402.
                         =0 does not affect the license status check:
                           · context_elision  — adjusts ONLY the context_management block
                             of each /v1/messages; the provider does the trimming. Its dials
                             are OFF unless you also set BVSALA_GATEWAY_DIALES_ELISION=1: they
                             measured as a net loss.
                           · cache_ttl_tuning — lowers the cache-write TTL from 1h (2x the
                             input price) to 5m (1.25x) only on turns where a large part of
                             the request is new (at least ${UMBRAL_TTL_PCT}% of the body: a
                             session's first turn, a compaction); chained turns keep the 1h
                             cache. It does NOT touch a single token the model reads: it
                             changes the rate, not the content. API-key traffic only: a Claude
                             Pro/Max subscription has no write surcharge and travels untouched.
                             It only has something to lower when the client asks for the 1h
                             cache: Claude Code on an API key asks for 5m unless you set
                             promptCacheTtl to 1h, and then the gateway only measures. On our
                             own Claude Code traffic (one organization, a counterfactual
                             replay, not an A/B) it left a net 2.49% of the list-price bill:
                             https://github.com/BiVelio/bivelio-savings-layer/blob/main/docs/benchmarks/2026-10-03/ttl.md
                         When in doubt, the request travels untouched. (Up to 0.4.13 the flag
                         was inverted: "=1 arms". In an A/B always pass it explicitly, =1 or
                         =0, so you do not depend on the installed version.)
  BVSALA_GATEWAY_SIBLING_MODEL
                         =1 serves claude-fable-5 with claude-fable-5-1 (sibling model routing):
                         same input, output and cache-write rates; cache READS drop from
                         0.001 to 0.00025 per 1K tokens (catalog). The saving is the difference
                         of two prices over the same usage: measured without an A/B, and it
                         counts as a measured saving. Free with no keys and with the free
                         Measure license; with a paid license, only if it includes
                         sibling_model_routing (fail-closed), as in 1.2.3.
                         It CHANGES the model you see in the response (/cost, /status), and
                         turning it on mid-thread pays ONE cold write of the prefix (each
                         model has its own cache): start it together with the terminal.
                         Off = unset the variable or =0.
  BVSALA_GATEWAY_EFFORT  =low|medium sets a per-turn effort ceiling (experimental):
                         appends a message with output_config.effort to each /v1/messages
                         without touching the root (does not reset the prefix cache). Free with
                         no keys and with the free Measure license; with a paid license, only if
                         it includes per_turn_effort (fail-closed), as in 1.2.3. Only with
                         claude-fable-5-1, claude-mythos-5-1, claude-opus-5-5 and claude-opus-5,
                         and only when the level is below the model's default (high; medium on
                         claude-opus-5-5): it never raises effort. Any other request travels
                         untouched. It is the only lever that can affect response quality: OFF
                         by default and not yet measured against the quality gate.
  BVSALA_GATEWAY_ESFUERZO, BVSALA_GATEWAY_MODELO_HERMANO
                         Removed in 0.5 (renamed BVSALA_GATEWAY_EFFORT and
                         BVSALA_GATEWAY_SIBLING_MODEL): if either is set, the gateway refuses to
                         start and names the new variable.
  BVSALA_CODEX_AUTH      api-key | chatgpt — forces the Codex auth mode.
  BVSALA_GATEWAY_LOG     =1 shows the per-request log inside the wrappers too, on stderr (silenced
                         by default so it does not overwrite the TUI; the exit summary says what
                         was metered), and the full startup detail, like --verbose. Each log
                         line starts with the UTC time and, for Claude Code, ends with the first
                         8 characters of its session id (and of the subagent's id).
  ${VARIABLE_CALLAR_AVISO_DE_NODE}
                         =1 hides the notice that the gateway, the wrappers and doctor show when the
                         Node.js they run on is missing a security fix that matters for your API key.
  CLAUDE_CODE_ENABLE_GATEWAY_MODEL_DISCOVERY=1  (Claude Code, API key only) your models in /model.

The gateway is open core: it starts with no keys at all (COMMUNITY mode), free, with zero telemetry.
${PIE_DE_PALANCAS}
With a license (service key or offline fallback) an invalid or expired key still fails closed,
and if a live license lapses only NEW requests are refused (HTTP 402) until it is renewed — a
request in flight is never interrupted. Metering is best-effort: with ingestion down, it forwards
and warns. On a Claude or ChatGPT subscription there is no per-token invoice: that traffic is
metered at list-price equivalent and no saving is credited on it.
Your prompts, completions and provider keys never reach BiVelio: what it receives is per-request
usage (token counts, cost, the model id and opaque ids); LICENSE-CLOUD.md §5 lists every field.
More: untwice.com`);
}

if (decision.tipo === "ayuda") {
  if (decision.desconocido !== undefined) {
    console.error(`[bvsala] unknown command \`${decision.desconocido}\`. The commands are listed below.`);
  }
  ayuda();
  process.exit(decision.salida);
}
if (decision.tipo === "version") {
  // Solo la versión, para que un script (o un probador) la lea sin recortar
  // nada: `bvsala --version` → «0.4.21».
  console.log(BV_SALA_VERSION);
  process.exit(0);
}
const { comando } = decision;
const esEnvoltorio = esTerminalConEnvoltorio(comando);
// Los nombres españoles (--puerto, BVSALA_GATEWAY_ESFUERZO…) se retiraron en
// la 0.5: usarlos es un error que dice el nombre nuevo, ANTES de arrancar nada
// (gateway/argumentos.ts). Lo que va detrás de un terminal envuelto es suyo;
// las variables solo se miran donde se leen, en lo que arranca el gateway.
const resto = decision.resto;
const retirados = retiredNameErrors(esEnvoltorio ? [] : resto, process.env, {
  checkEnv: esEnvoltorio || comando === "gateway",
});
if (retirados.length > 0) {
  for (const error of retirados) console.error(error);
  process.exit(1);
}
// paquete-H2 · las banderas de sí o no (BVSALA_GATEWAY_OBSERVE_ONLY,
// _ELISION, _COALESCE…) aceptan 1/0, true/false, yes/no y on/off, y quedan
// en «1»/«0» para todo lo que las lee después. Un valor que no se entiende se
// ignora (rige el de por defecto) y se dice aquí, una vez, por stderr: antes
// `OBSERVE_ONLY=true` no observaba nada y `ELISION=off` no apagaba nada, sin
// una palabra (gateway/banderas.ts). Solo donde se leen: el gateway y los
// envoltorios, como la verja de nombres retirados de arriba.
if (esEnvoltorio || comando === "gateway") {
  for (const aviso of normalizarBanderasDelGateway(process.env)) console.error(aviso);
}
// A2-16 · un flag que `gateway` o `doctor` no conocen es un error, no un ajuste
// por defecto en silencio (`--upsteam openai` arrancaba contra Anthropic).
if (comando === "gateway" || comando === "doctor") {
  // `--verbose` (1.2.9) es de `gateway` y no lleva valor: se aparta antes de
  // juzgar los demás. En un envoltorio lo de detrás del terminal es del
  // terminal: ahí el detalle se pide con BVSALA_GATEWAY_LOG=1.
  const desconocido = argumentoDesconocido(comando, comando === "gateway" ? resto.filter((a) => a !== "--verbose") : resto);
  if (desconocido !== null) {
    console.error(desconocido);
    process.exit(1);
  }
}
/**
 * El cartel de arranque ENTERO (el estado de cada palanca, el protocolo del
 * A/B): solo con `gateway --verbose` o BVSALA_GATEWAY_LOG=1. Por defecto el
 * cartel dice lo que hace falta para empezar a trabajar (1.2.9).
 */
const verboso = (comando === "gateway" && resto.includes("--verbose")) || process.env.BVSALA_GATEWAY_LOG === "1";
const effortEnv = process.env.BVSALA_GATEWAY_EFFORT;
/** BVSALA_GATEWAY_OBSERVE_ONLY=1: paso limpio, en cualquier plan (servidor.ts `soloObservar`). */
const soloObservar = process.env.BVSALA_GATEWAY_OBSERVE_ONLY === "1";
const siblingModelEnv = process.env.BVSALA_GATEWAY_SIBLING_MODEL;

if (comando === "mcp") {
  // `bvsala mcp` (D12): un servidor MCP de SOLO LECTURA por stdio sobre los
  // metadatos del gateway local (gateway/mcp.ts). Antes del puerto, del upstream y
  // de la verja de licencia: no arranca ningún gateway, solo lee las rutas
  // locales de uno que ya corre (que sí van detrás de su licencia). stdout es del
  // protocolo: cualquier otra cosa, a stderr.
  const { servirPorStdio, urlDelGateway } = await import("./mcp.js");
  const destino = urlDelGateway(resto);
  if (!destino.ok) {
    console.error(`[bvsala mcp] ${destino.mensaje}`);
    process.exit(1);
  }
  await servirPorStdio(process.stdin, process.stdout, { gateway: destino.url, version: BV_SALA_VERSION });
  process.exit(0);
}

if (comando === "init") {
  // Antes del puerto, del upstream y de la verja de licencia: init es onboarding,
  // no usa la red ni el servicio, y tiene que funcionar ANTES de tener la clave.
  const leido = leerArgumentosDeInit(resto, process.cwd());
  if (!leido.ok) {
    console.error(`[bvsala init] ${leido.mensaje}`);
    process.exit(1);
  }
  const opciones = leido.valor;
  const sonda = {
    leer: (ruta: string) => {
      try {
        return readFileSync(ruta, "utf8");
      } catch {
        return undefined;
      }
    },
    existe: existsSync,
  };
  const detectado = detectar(opciones.cwd, sonda);
  if (!detectado.ok) {
    console.error(`[bvsala init] ${detectado.mensaje}`);
    process.exit(1);
  }
  const planeado = planear(detectado.valor, opciones, {
    node: process.versions.node,
    // Solo EXISTENCIA: el valor no se lee más allá de saber si está vacío.
    env: (nombre) => Boolean(process.env[nombre]?.trim()),
  });
  if (!planeado.ok) {
    console.error(`[bvsala init] ${planeado.mensaje}`);
    process.exit(1);
  }
  const plan = conFicheros(planeado.valor, sonda);
  if (opciones.json) {
    console.log(jsonDelPlan(plan, BV_SALA_VERSION));
    process.exit(0);
  }
  // `@latest`: con una versión anterior ya instalada en el proyecto, `npx` a secas
  // ejecutaría la local, que puede no tener `init`.
  console.log(
    textoDelPlan(plan, `bvsala init · UnTwice by BiVelio ${BV_SALA_VERSION}`, "npx @bivelio/savings-layer@latest init", {
      escribira: opciones.escribir,
    }),
  );
  if (!opciones.escribir) process.exit(0);
  console.log("");
  const { createInterface } = await import("node:readline/promises");
  const r = await escribirConPermiso(plan, {
    si: opciones.si,
    esTerminal: Boolean(process.stdin.isTTY),
    preguntar: async (pregunta) => {
      const rl = createInterface({ input: process.stdin, output: process.stdout });
      try {
        return await rl.question(pregunta);
      } finally {
        rl.close();
      }
    },
    crearDir: (ruta) => mkdirSync(ruta, { recursive: true }),
    crearExclusivo: (ruta, contenido) => writeFileSync(ruta, contenido, { flag: "wx" }),
  });
  for (const l of r.lineas) (r.salida === 0 ? console.log : console.error)(l);
  process.exit(r.salida);
}

if (comando === "skill") {
  // El SKILL.md empaquetado vive en <raíz>/skills/; desde dist/gateway/bin.js
  // la raíz es ../../, y ejecutado con tsx desde gateway/ es ../ — se prueban
  // ambas por existencia en vez de adivinar el layout.
  const aqui = dirname(fileURLToPath(import.meta.url));
  const opciones = {
    origenes: [join(aqui, "..", ".."), join(aqui, "..")],
    home: homedir(),
    cwd: process.cwd(),
    proyecto: resto.includes("--project"),
    forzar: resto.includes("--force"),
    fs: {
      existe: existsSync,
      leer: (ruta: string) => readFileSync(ruta, "utf8"),
      escribir: (ruta: string, contenido: string) => writeFileSync(ruta, contenido),
      crearDir: (ruta: string) => mkdirSync(ruta, { recursive: true }),
      real: destinoReal,
    },
  };
  // Sin --codex, el skill de Claude Code de siempre. Codex lee skills
  // (~/.agents/skills, .agents/skills; learn.chatgpt.com/docs/build-skills,
  // leída el 17-12-2026): --codex instala ahí el mismo SKILL.md; con
  // --agents-md, el bloque de AGENTS.md, siempre activo.
  const r = instalarSegunFlags(resto, opciones);
  console.log(r.mensaje);
  process.exit(r.ok ? 0 : 1);
}

// Envoltorios: puerto efímero; `gateway`: 8402 o --port (0 = efímero, lo usa
// el arnés F2); `doctor`: 1–65535 (imprime URLs — un puerto 0 no señala nada).
// `--port N` y `--port=N` (gateway/argumentos.ts). En un envoltorio todo lo que
// va detrás del terminal es del terminal: ahí no se mira.
const flagPuerto = esEnvoltorio ? ({ tipo: "ausente" } as const) : flagDePuerto(resto);
if (flagPuerto.tipo === "error") {
  console.error(`[bvsala ${comando}] invalid port: ${flagPuerto.valor} (use --port N or --port=N)`);
  process.exit(1);
}
const puerto = esEnvoltorio ? 0 : flagPuerto.tipo === "puerto" ? flagPuerto.puerto : 8402;
if (!Number.isInteger(puerto) || (comando === "doctor" ? puerto < 1 : puerto < 0) || puerto > 65535) {
  console.error(`[bvsala ${comando}] invalid port: ${puerto}`);
  process.exit(1);
}

if (comando === "doctor") {
  if (resto.includes("--write")) {
    console.error("[bvsala doctor] --write does not exist yet: the doctor only prints; copy the block by hand.");
    process.exit(1);
  }
  const informe = await doctor(puerto);
  console.log(informe.texto);
  process.exit(0);
}

/**
 * `bvsala claude --help`, `-h` o `--version`: una PREGUNTA al terminal hijo, no
 * una sesión. Va directa al binario, sin gateway ni licencia: no pasa tráfico
 * que medir, y exigir la clave para leer la ayuda de Claude Code sería un muro
 * absurdo. Hereda el entorno sin tocarlo y sale con el código del hijo.
 */
function lanzarSinGateway(terminal: typeof comando, args: string[]): Promise<never> {
  if (!esTerminalConEnvoltorio(terminal)) process.exit(1);
  let bin = envoltorioDe(terminal, 0, [], {}).bin;
  if (process.platform === "win32") {
    const resuelto = resolverBinarioWindows(bin);
    if (resuelto.tipo === "exe") {
      bin = resuelto.ruta;
    } else if (resuelto.tipo === "solo-shim") {
      console.error(
        `[bvsala ${terminal}] \`${bin}\` is installed as an npm shim (${resuelto.ruta}) and Windows cannot ` +
          "launch it safely with arguments (CVE-2024-27980). Install it with its native installer " +
          `(which leaves a ${bin}.exe on the PATH) or use the manual recipe in ${GUIA_WINDOWS}`,
      );
      process.exit(127);
    } else {
      console.error(mensajeDeTerminalAusente(terminal, bin));
      process.exit(127);
    }
  }
  const hijo = lanzarTerminal(terminal, bin, bin, args, process.env, () => process.exit(127));
  hijo?.on("exit", (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
  return new Promise<never>(() => {});
}

/**
 * Lanza el terminal hijo. `spawn` falla de dos maneras: si no encuentra el
 * binario, avisa por el evento `error`; si lo encuentra pero el sistema no sabe
 * ejecutarlo (dañado, o de otra CPU: ENOEXEC, EFTYPE en Windows), LANZA en el
 * acto. Eso último lo recogía la red de seguridad de la 1.2.9 y `bvsala claude`
 * se quedaba colgado para siempre, con el gateway abierto y sin hijo. Las dos
 * acaban igual: un mensaje y `salir` (exit 127). Devuelve null si no arrancó.
 */
function lanzarTerminal(
  terminal: string,
  bin: string,
  ruta: string,
  args: string[],
  env: NodeJS.ProcessEnv,
  salir: () => void,
): ChildProcess | null {
  const fallo = (cual: string, err: unknown, pista: string): void => {
    console.error(`[bvsala ${terminal}] could not launch \`${cual}\`: ${String(err)}.${pista}`);
    salir();
  };
  try {
    const hijo = spawn(ruta, args, { stdio: "inherit", env });
    hijo.on("error", (err) => fallo(bin, err, " Is it installed and on the PATH?"));
    return hijo;
  } catch (err) {
    // Estos errores no traen la ruta: en Windows se dice cuál de los .exe es. Y la
    // pista, solo si el problema es el fichero (no con E2BIG, ETXTBSY o EPERM);
    // -86 es «Bad CPU type» en macOS, que Node no tiene con nombre.
    const { code, errno } = err as NodeJS.ErrnoException;
    const esElFichero = ["ENOEXEC", "EFTYPE", "ELOOP"].includes(code ?? "") || errno === -86;
    fallo(ruta, err, esElFichero ? " The file may be damaged or built for another CPU: reinstall it." : "");
    return null;
  }
}
if (esEnvoltorio && isChildInfoRequest(resto)) await lanzarSinGateway(comando, resto);

// Lo que impide un envoltorio (Copilot sin BYOK, una config inline ilegible de
// opencode o Kilo) se dice AQUÍ: antes de la licencia, de la red y del gateway.
// Arrancar para no medir nada sería cobrar un asiento por un proxy vacío.
if (esEnvoltorio) {
  const impedimento = impedimentoDeEnvoltorio(comando);
  if (impedimento) {
    console.error(`[bvsala ${comando}] ${impedimento}`);
    process.exit(1);
  }
}

// `--upstream` solo es de `gateway`: en los envoltorios todo lo que va detrás
// del terminal es del terminal (gateway/argumentos.ts). La variable de entorno
// vale para los dos, y el flag manda sobre ella. Se resuelve DESPUÉS del
// doctor: una variable mal puesta no puede impedir que el doctor imprima.
const flagUpstream = comando === "gateway" ? flagDeUpstream(resto) : undefined;
const up = resolverUpstream({ flag: flagUpstream, env: process.env.BVSALA_GATEWAY_UPSTREAM });
if (!up.ok) {
  console.error(up.error);
  process.exit(1);
}

// El tiempo de espera hacia el proveedor (1.2.9): un valor ilegible es un error
// dicho ANTES de arrancar nada, como un flag desconocido.
const timeoutUpstream = leerTimeoutDeUpstream(process.env[VARIABLE_TIMEOUT_UPSTREAM]);
if (!timeoutUpstream.ok) {
  console.error(timeoutUpstream.error);
  process.exit(1);
}

// Lo mismo con el tope del cuerpo de una petición (GW-4).
const topeDeCuerpo = leerTopeDeCuerpo(process.env[VARIABLE_TOPE_DE_CUERPO]);
if (!topeDeCuerpo.ok) {
  console.error(topeDeCuerpo.error);
  process.exit(1);
}

// El base URL que el usuario YA tenía en la variable del terminal (un proxy de
// empresa, LiteLLM, z.ai…): jamás se pisa para mandar su sesión, y el token de
// ese proxy, a api.anthropic.com. O ese origen pasa a ser el upstream de este
// gateway, o no se arranca y se dice por qué (gateway/envoltorios.ts). Antes
// de la licencia y de la red, como los demás impedimentos.
// El modo de auth de Codex se lee por EXISTENCIA/enum de ~/.codex/auth.json —
// jamás se registra. Decide el destino de Codex y si un OPENAI_BASE_URL previo
// se puede respetar (A2-12).
const modoCodex =
  comando === "codex"
    ? modoAuthCodex({ leerAuth: () => readFileSync(join(homedir(), ".codex", "auth.json"), "utf8") })
    : undefined;
const heredado = esEnvoltorio
  ? upstreamHeredado(comando, process.env, up.upstream, modoCodex)
  : ({ tipo: "ninguno" } as const);
if (heredado.tipo === "impedimento") {
  console.error(`[bvsala ${comando}] ${heredado.error}`);
  process.exit(1);
}
/** Lo que el usuario eligió como destino: la variable de bvsala o, sin ella, el base URL que ya tenía. */
const upstreamDelUsuario = up.upstream ?? (heredado.tipo === "usar" ? heredado.upstream : undefined);

// SUM-02 · un Node sin el arreglo de la autoridad de certificación comprometida:
// una línea por stderr y se sigue igual. Aquí, con los errores de configuración
// ya dichos y antes de la primera conexión que lleva una clave (la licencia).
const avisoNode = avisoDeNode();
if (avisoNode !== null) console.error(`[bvsala] WARNING: ${avisoNode}`);

// ── LA LICENCIA (ahora OPCIONAL: open core) ───────────────────────────────
// Antes del envoltorio, del anillo 2 y de cualquier lectura de fichero. Sin
// clave de servicio NI licenseKey el gateway arranca en MODO COMUNITARIO (todo
// el ahorro local, cero telemetría). Con clave de servicio la licencia se
// recoge SIEMPRE online (la ata a su org); BIVELIO_LICENSE_KEY es el respaldo
// cuando savings.bivelio.com no responde. La URL es SIEMPRE la de producción:
// BVSALA_METERING_URL ya no redirige ni la licencia ni el canal.
const serviceAccountKey = process.env.BIVELIO_SERVICE_KEY?.trim() || undefined;
const licencia = await resolveStartupLicense({
  serviceAccountKey,
  licenseKey: process.env.BIVELIO_LICENSE_KEY,
  licenseServerUrl: LICENSE_SERVER_URL,
  publicKey: EMBEDDED_PUBLIC_KEY,
});
if (!licencia.ok) {
  console.error(`[bvsala ${comando}] ${licencia.message}`);
  process.exit(1);
}

// La tabla decide destino y variables; bin.ts solo ejecuta.
const envoltorio = esEnvoltorio
  ? envoltorioDe(comando, 0, resto, {
      modoCodex,
      ...(up.upstream ? { upstreamElegido: up.upstream } : {}),
    })
  : null;

// En modo envoltorio el hijo ES un TUI dueño de la terminal: el log por
// petición del gateway se imprimía encima y se pisaban las palabras (visto en
// vivo con el diálogo de confianza de Claude Code). Silencio por defecto —
// el sitio para mirar es el panel — y BVSALA_GATEWAY_LOG=1 lo recupera para
// depurar. `bvsala gateway` a secas sigue logueando: ahí el log es el producto.
const silencioso = esEnvoltorio && process.env.BVSALA_GATEWAY_LOG !== "1";
// A2-10 · en modo envoltorio el STDOUT es del terminal hijo: `bvsala claude -p …
// --output-format json | jq` tiene que recibir el JSON de Claude Code y nada
// más. Toda línea propia (arranque, licencia, medición, palancas, la nota del
// terminal y el log por petición con BVSALA_GATEWAY_LOG=1) va a stderr. `bvsala
// gateway` a secas sigue en stdout: ahí el log es el producto.
const salida: (linea: string) => void = esEnvoltorio ? (l) => console.error(l) : (l) => console.log(l);
// Anillo 2 · el encadenado al espía NO puede depender de cómo se lanzó la
// sesión: vivía en una función del .zshrc y toda sesión nacida por otro camino
// se medía pero no entraba en el corpus (2026-09-06: las dos sesiones vivas,
// sin encadenar). El fichero lo hereda cualquier arranque. Solo la casa lo
// tiene. Codex queda fuera: su upstream no habla el protocolo del espía.
const enrolamientoAnillo2 = envoltorio?.upstream
  ? null
  : leerEnrolamiento(() =>
      readFileSync(process.env.BVSALA_ANILLO2_FICHERO ?? join(homedir(), ".bvsala", "anillo2.json"), "utf8"),
    );
// 1.2.9 · la función `claude` de la shell de la casa encadena con la VARIABLE
// (BVSALA_GATEWAY_UPSTREAM=http://127.0.0.1:<espía>), no con el fichero. Si la
// variable es exactamente el espía del enrolamiento activo, el upstream lo
// impuso el anillo 2 igual que si lo hubiera puesto el fichero.
const upstreamEsCaptura = upstreamEsLaCaptura({
  enrolamiento: enrolamientoAnillo2,
  upstream: up.upstream,
  origen: up.origen,
});
const planAnillo2 = planDeAnillo2({
  enrolamiento: enrolamientoAnillo2,
  ...(upstreamEsCaptura ? { upstreamEsCaptura: true } : {}),
  espiaVivo: enrolamientoAnillo2 !== null && (await puertoEscucha(enrolamientoAnillo2.espia)),
  upstreamEnv: upstreamDelUsuario,
  ...(up.origen !== "none" ? { upstreamOrigen: up.origen } : {}),
  elisionEnv: process.env.BVSALA_GATEWAY_ELISION,
  hoyUtcIso: new Date().toISOString().slice(0, 10),
});
const upstreamPedido = upstreamDelUsuario ?? planAnillo2.upstream;
// 1.2.9 · ¿el upstream lo IMPUSO el enrolamiento (y no el usuario)? Solo
// entonces el gateway tiene respaldo: si el espía rechaza la conexión a mitad
// de sesión, esa petición va al origen que habría habido sin encadenar. Un
// upstream elegido por el usuario (flag, variable o su base URL) jamás. La
// única variable que cuenta como impuesta es la que apunta exactamente al
// espía del enrolamiento activo (`upstreamEsCaptura`, arriba); un `--upstream`
// explícito nunca.
const directoSinEncadenar = envoltorio?.upstream ?? "https://api.anthropic.com";
const encadenadoPorElAnillo2 =
  (upstreamDelUsuario === undefined && planAnillo2.upstream !== undefined) || upstreamEsCaptura;
const elisionPedida = process.env.BVSALA_GATEWAY_ELISION ?? planAnillo2.elision;

let arranque: GatewayArrancado;
try {
  arranque = await arrancarGateway({
    puerto,
    // Callado también en los avisos de «no medido»: un console.warn se pinta
    // encima del TUI igual que el log.
    ...(silencioso ? { log: () => {}, avisosDeNoMedido: false } : esEnvoltorio ? { log: salida } : {}),
    // El cartel comunitario lo imprime bin.ts (LINEA_MODO_COMUNITARIO, abajo):
    // el aviso del servidor salía además y el arranque decía dos veces
    // «COMMUNITY MODE (open core)» con dos textos distintos (e2e del 22-11).
    avisoComunitario: false,
    // La licencia ya verificada, y la base del control plane para el canal, las
    // revocaciones y el renovador. Un arranque OFFLINE pide recogida inmediata.
    // Sin licencia (modo comunitario) no se pasa nada: arrancarGateway lo arma.
    ...(licencia.license
      ? {
          license: {
            token: licencia.license.token,
            publicKey: EMBEDDED_PUBLIC_KEY,
            licenseServerUrl: LICENSE_SERVER_URL,
            checkOnStart: licencia.source === "offline",
          },
        }
      : {}),
    // Las transiciones de licencia NO se silencian en los envoltorios: un 402 a
    // mitad de sesión tiene que decir por qué y dónde se arregla.
    warn: (l: string) => console.error(l),
    // Solo en modo con clave: la identidad de la org para el metering.
    ...(serviceAccountKey ? { serviceAccountKey } : {}),
    ...(process.env.BVSALA_SEAT_ID ? { seatId: process.env.BVSALA_SEAT_ID } : {}),
    ...(upstreamPedido
      ? { upstream: upstreamPedido }
      : envoltorio?.upstream
        ? { upstream: envoltorio.upstream }
        : {}),
    // Cada línea del log por petición, con su hora (UTC): sin ella no se puede
    // situar un corte en el tiempo leyendo el log.
    horaEnElLog: true,
    upstreamTimeoutMs: timeoutUpstream.ms,
    topeDeCuerpo: topeDeCuerpo.bytes,
    cualquierOrigen: process.env[VARIABLE_CUALQUIER_ORIGEN] === "1",
    ...(encadenadoPorElAnillo2 ? { respaldoDeCaptura: { directo: directoSinEncadenar } } : {}),
    ...(process.env.BVSALA_GATEWAY_COALESCE === "1" ? { coalescer: true } : {}),
    // Opt-in: pedir el usage por los clientes de Chat Completions que no lo
    // piden. Cambia la forma del último chunk (choices: []), así que nunca por
    // defecto.
    ...(process.env.BVSALA_GATEWAY_USAGE_INJECT === "1" ? { usageInject: true } : {}),
    ...(process.env.BVSALA_GATEWAY_SHADOW === "1" ? { sombra: true } : {}),
    // El modo SOLO-OBSERVAR: paso limpio, en cualquier plan. No es
    // BVSALA_GATEWAY_SHADOW (que solo estima la elisión con el resto actuando).
    ...(soloObservar ? { soloObservar: true } : {}),
    // S4a · las palancas, ARMADAS POR DEFECTO: el ahorro en el terminal tiene que
    // funcionar SOLO. Sin claves y con Medir el servidor las concede localmente;
    // con una licencia de pago, como en la 1.2.3, cada una pide su feature en la
    // licencia de la org (fail-closed). `BVSALA_GATEWAY_ELISION=0` sigue siendo el
    // freno de emergencia que las apaga todas de golpe.
    elision: elisionPedida !== "0",
    // S4a-B · los DIALES, APAGADOS desde el 2026-09-09. Hasta hoy iban en la
    // misma bandera que la rebaja de TTL, así que no se podía apagar la palanca
    // que pierde sin apagar la que gana. Medida en pérdida por tres vías
    // independientes (simulador honesto +49 % de coste, carril sombra en
    // producción los días 08 y 09, y R = 4,05 frente a R* = 0,0127 en
    // fable-5-1). El brazo del anillo 2 ya NO las arma: mientras el A/B calcule
    // el brazo una sola vez al arrancar el proceso, una sesión que cruza la
    // medianoche corre con la bandera de ayer y no hay observación de control
    // limpia. Se encienden a mano y a sabiendas.
    ...(process.env.BVSALA_GATEWAY_DIALES_ELISION === "1" ? { dialesElision: true } : {}),
    // Palanca C · el MODELO HERMANO (decisión del dueño, 2026-09-09: «haz el C»).
    // Opt-in explícito del cliente porque cambia el `model` de la respuesta; sin
    // claves y con Medir no pide ningún feature; con una licencia de pago, el
    // feature `sibling_model_routing` sigue verjando (fail-closed, como en la 1.2.3)
    // y `BVSALA_GATEWAY_ELISION=0` la apaga con las demás. NO la arma el anillo 2:
    // el ahorro se mide sin contrafactual, no hay A/B que hacer.
    ...(siblingModelEnv === "1" ? { modeloHermano: true } : {}),
    // Palanca D · el techo de esfuerzo por turno. Es del OPERADOR: la palanca no
    // adivina qué turno merece pensar menos. Solo cambia la VÍA por la que se
    // aplica —un mensaje añadido, que NO reinicia la caché de prefijo, en vez del
    // campo de la raíz, que sí— y verja por modelo, porque fuera de fable-5-1,
    // mythos-5-1, opus-5-5 y opus-5 es un 400. Y solo REBAJA: un nivel igual o
    // superior al defecto del modelo deja la petición intacta.
    ...(effortEnv ? { esfuerzo: effortEnv } : {}),
    // Solo para desarrollo y pruebas: redirigir la INGESTA de metering (y solo
    // ella: la licencia y el canal van siempre a savings.bivelio.com). En
    // producción no se toca.
    ...(process.env.BVSALA_METERING_URL ? { meteringUrl: process.env.BVSALA_METERING_URL } : {}),
  });
} catch (err) {
  // El escenario más probable para un probador es lanzarlo dos veces (el 8402
  // por defecto). Hasta 0.4.20 esto era un rechazo sin manejar: la traza cruda
  // de Node («node:net … listen EADDRINUSE …») y exit 1 sin una palabra del
  // producto. Una sola línea, sin traza, con la salida (--port M o apagar el
  // otro proceso), y exit 1.
  console.error(`[bvsala ${comando}] ${mensajeDeFalloDeArranque(err, comando, puerto)}`);
  process.exit(1);
}

// 1.2.9 · LA RED DE SEGURIDAD. Con el gateway ya escuchando (un fallo de
// arranque sigue saliendo con su mensaje y exit 1): un error sin recoger en
// cualquier camino asíncrono se registra —sin cabeceras, cuerpos ni secretos— y
// el proceso sigue sirviendo. El espía de I+D murió el 14-12-2026 justo por no
// tenerla, con todas las sesiones dentro.
instalarRedDeSeguridad(process, (l) => console.error(l));

const upstreamEfectivo = upstreamPedido ?? envoltorio?.upstream ?? "https://api.anthropic.com";
salida(`[bvsala gateway] v${BV_SALA_VERSION} listening on http://127.0.0.1:${arranque.puerto} → ${upstreamEfectivo}`);
// 1.2.9 · EL CARTEL DE FÁBRICA, EN DOS LÍNEAS: dónde escucha (arriba) y qué
// hace (esta). En `bvsala gateway` la segunda acaba con la receta para apuntar
// el terminal (`segundaDelCartel`, más abajo): son dos líneas en total, no dos
// y una tercera. Solo cuando NADA se ha tocado: sin claves, sin aviso de licencia,
// sin `--verbose`, sin solo-observar y sin ninguna variable de palanca puesta.
// En cuanto algo de eso cambia, cada cosa vuelve a decir su línea, como siempre:
// lo que el usuario pidió se confirma y un aviso no se resume jamás.
const cartelCorto =
  licencia.source === "community" &&
  !licencia.lineIsWarning &&
  licencia.warnings.length === 0 &&
  !serviceAccountKey &&
  !verboso &&
  !soloObservar &&
  process.env.BVSALA_GATEWAY_ELISION === undefined &&
  process.env.BVSALA_GATEWAY_DIALES_ELISION !== "1" &&
  planAnillo2.elision === undefined;
/**
 * La segunda línea del cartel corto de `bvsala gateway`, retenida hasta saber
 * la receta de apuntado: se imprimen JUNTAS, en una sola línea (la última del
 * arranque). En un envoltorio no hay receta —el terminal ya va apuntado— y la
 * línea sale aquí mismo.
 */
let segundaDelCartel: string | null = null;
if (cartelCorto) {
  const corta = `[bvsala gateway] ${lineaCortaComunitaria(comando === "gateway")}`;
  if (esEnvoltorio) salida(corta);
  else segundaDelCartel = corta;
} else {
  // Sin claves, la primera línea es la de textos-publicos.ts: la de license.ts
  // decía «every local saving lever on», y en el gateway va UNA por defecto.
  (licencia.lineIsWarning ? console.error : salida)(
    `[bvsala gateway] ${licencia.source === "community" ? LINEA_MODO_COMUNITARIO : licencia.line}`,
  );
  for (const w of licencia.warnings) console.error(`[bvsala gateway] ${w}`);
  salida(
    serviceAccountKey
      ? "[bvsala gateway] metering: ON (service key present: usage also goes to your dashboard)"
      : verboso
        ? "[bvsala gateway] metering: LOCAL ONLY (community mode, no BiVelio service key): every request is measured on " +
          "this machine with the provider's usage and nothing is sent to BiVelio · per-request reports with x-bvsala-report"
        : "[bvsala gateway] metering: LOCAL ONLY - every request is measured on this machine with the provider's own usage",
  );
}
// 1.2.9 · el fichero de precios puestos a mano (BVSALA_PRICES_FILE), dicho AL
// ARRANCAR: que se está usando, cuántos modelos tarifa y cada problema. Antes
// un fichero roto solo se veía al llegar la primera petición de un modelo sin
// fila. Por stderr: son cifras del usuario, no precios verificados, y un
// fichero ilegible es un aviso. Sin la variable no imprime nada.
// Un id que el catálogo conoce pero que hoy no tiene precio (una fila retirada,
// como gemini-3.7-flash desde el 2026-10-08) sale como IGNORADO, no como «priced
// by you»: `precioDeLista` no mira el fichero para un id con clave.
for (const l of avisosDePreciosDelUsuario((id) => filaDeCatalogo(id))) console.error(l);
if (verboso && timeoutUpstream.ms !== TIMEOUT_UPSTREAM_POR_DEFECTO_MS) {
  salida(`[bvsala gateway] upstream timeout: ${timeoutUpstream.ms} ms (${VARIABLE_TIMEOUT_UPSTREAM}; default ${TIMEOUT_UPSTREAM_POR_DEFECTO_MS})`);
}
if (heredado.tipo === "usar") console.error(`[bvsala ${comando}] ${heredado.aviso}`);
if (process.env.BVSALA_METERING_URL) {
  console.error(
    `[bvsala gateway] WARNING: BVSALA_METERING_URL=${process.env.BVSALA_METERING_URL} redirects usage reporting away ` +
      "from savings.bivelio.com (development only): your dashboard will not see this usage. The license and the " +
      "entitlements channel still use savings.bivelio.com.",
  );
}
if (up.aviso) console.error(up.aviso);
if (process.env.BVSALA_GATEWAY_USAGE_INJECT === "1") {
  // La clave de servicio la garantiza la verja de licencia, así que aquí la
  // medición siempre está encendida y la inyección también.
  salida(
    "[bvsala gateway] usage injection: ON (BVSALA_GATEWAY_USAGE_INJECT=1) — streamed chat completions without " +
      "stream_options get include_usage; their last chunk has an empty choices list.",
  );
}
if (process.env.BVSALA_GATEWAY_COALESCE === "1") {
  // Como las demás opciones: una bandera puesta tiene que verse al arrancar, no
  // solo cuando llega el primer duplicado (e2e del 22-11). En solo-observar la
  // coalescencia no actúa (servidor.ts, `enMedicion`), y se dice.
  salida(`[bvsala gateway] ${lineaDeCoalescencia(soloObservar)}`);
}
if (process.env.BVSALA_GATEWAY_SHADOW === "1" && !serviceAccountKey) {
  // El carril sombra solo existe con emisor (servidor.ts, `carrilSombra`): sin
  // clave de servicio se ignora. No cambia nada; solo deja de ser mudo.
  console.error(`[bvsala gateway] ${LINEA_SOMBRA_SIN_CLAVE}`);
}
{
  // El brazo del A/B (anillo 2) dicho en voz alta al arrancar: un día entero de
  // «palanca» corrió sin clave en un terminal viejo y fue control en silencio.
  // A2-29 · el open core rompió la suposición de antes (que la verja de
  // licencia garantizaba la clave). Sin ninguna clave (modo comunitario)
  // las palancas las concede este proceso, gratis: la línea no habla de
  // licencias. Con la licencia Medir (1.2.4) las palancas son las mismas y
  // también se conceden localmente, con o sin clave de servicio. Con una
  // licencia de PAGO, como en la 1.2.3, manda la licencia de la org: solo una
  // licencia de pago offline SIN clave de servicio deja al gateway sin canal.
  const comunidad = licencia.license === null;
  const medir = licencia.license?.payload.plan === "measure";
  const hayCanal = comunidad || medir || serviceAccountKey !== undefined;
  if (soloObservar) {
    // En modo solo-observar no actúa ninguna palanca (servidor.ts, `enMedicion`):
    // una sola línea que lo dice, en vez de «TTL tuning ON» y «ARMED» encima.
    salida(`[bvsala gateway] ${LINEA_PALANCAS_SOLO_OBSERVAR}`);
  } else {
    // 1.2.9 · EL CARTEL, CORTO. Hasta la 1.2.8 el arranque de fábrica eran
    // tres líneas largas de estado interno («context elision dials OFF»,
    // «sibling model routing: OFF», «per-turn effort: OFF») antes de poder
    // trabajar. Lo que el gateway HACE no cambia; cambia lo que se dice:
    //   · un AVISO (una palanca que se cree encendida y no lo está) sale
    //     siempre, por stderr, como hasta ahora;
    //   · una palanca que el usuario tocó (su variable está puesta) dice su
    //     estado: es la confirmación de lo que pidió;
    //   · con una licencia de pago la línea del canal sale entera: de ella
    //     depende qué palancas actúan;
    //   · el estado de fábrica se resume en UNA línea, y el detalle queda para
    //     `--verbose` o BVSALA_GATEWAY_LOG=1.
    const dialesAMano = process.env.BVSALA_GATEWAY_DIALES_ELISION === "1";
    const estado = describirEstadoDeElision(elisionPedida, hayCanal, dialesAMano, comunidad, medir);
    const deFabrica = (comunidad || medir) && process.env.BVSALA_GATEWAY_ELISION === undefined && !dialesAMano;
    if (estado.aviso || verboso || !deFabrica) {
      (estado.aviso ? console.error : salida)(`[bvsala gateway] ${estado.linea}`);
    } else if (!cartelCorto) {
      // (Con el cartel corto esto ya va dicho en su segunda línea.)
      salida(
        "[bvsala gateway] levers: one is on by default (cache TTL tuning) and it only acts on Anthropic API-key traffic " +
          "that asks for the 1-hour cache; on a Claude or ChatGPT subscription this run only measures. " +
          `Full detail: ${comando === "gateway" ? "--verbose or " : ""}BVSALA_GATEWAY_LOG=1`,
      );
    }
    // Palanca C dicha en voz alta, por la misma razón: una bandera puesta en un
    // terminal sin clave (o con el canal cerrado) es control en silencio.
    const estadoHermano = describirEstadoDeHermano(siblingModelEnv, hayCanal, elisionPedida !== "0", comunidad, medir);
    if (estadoHermano.aviso || verboso || siblingModelEnv !== undefined) {
      (estadoHermano.aviso ? console.error : salida)(`[bvsala gateway] ${estadoHermano.linea}`);
    }
    // Palanca D dicha en voz alta por la misma razón que las otras: una palanca
    // que se cree encendida y no lo está es la trampa muda que ya costó un A/B.
    const estadoEsfuerzo = describirEstadoDeEsfuerzo(effortEnv, hayCanal, elisionPedida !== "0", comunidad, medir);
    if (estadoEsfuerzo.aviso || verboso || effortEnv !== undefined) {
      (estadoEsfuerzo.aviso ? console.error : salida)(`[bvsala gateway] ${estadoEsfuerzo.linea}`);
    }
  }
  if (planAnillo2.linea) {
    // El protocolo entero del A/B, solo en detalle; por defecto, la versión corta.
    const lineaAnillo2 = planAnillo2.aviso || verboso ? planAnillo2.linea : (planAnillo2.lineaCorta ?? planAnillo2.linea);
    (planAnillo2.aviso ? console.error : salida)(`[bvsala gateway] ${lineaAnillo2}`);
  }
}
if (up.upstream && envoltorio?.upstream && up.upstream !== envoltorio.upstream) {
  // Un BVSALA_GATEWAY_UPSTREAM heredado del .zshrc (p.ej. el de Claude Code)
  // mandaría el tráfico de Codex a un host que no habla su protocolo. Se
  // compara el origen ya resuelto: `openai` y https://api.openai.com son el mismo.
  console.error(
    `[bvsala ${comando}] WARNING: BVSALA_GATEWAY_UPSTREAM=${up.upstream} overrides this terminal's upstream ` +
      `(${envoltorio.upstream}). If that is not what you want, unset the variable.`,
  );
}
if (comando === "codex" && !soportaZstd()) {
  console.error(
    `[bvsala codex] WARNING: this Node (${process.version}) cannot decompress zstd and Codex sends its body in zstd: ` +
      "traffic passes through but is NOT metered. Use Node >= 22.15.",
  );
}

/**
 * Lo que el log callado no pudo decir, una sola vez por proceso (el hijo que
 * sale y un Ctrl-C pueden llegar los dos): el tráfico degradado y lo medido. Una
 * sesión entera sin medir (terminal mal apuntado, stream sin usage, modelo sin
 * precio) solo se ve aquí. Por stderr: el stdout del hijo puede ir a un fichero.
 */
let resumido = false;
function imprimirResumenes(): void {
  if (resumido) return;
  resumido = true;
  const degradado = resumenDeDegradaciones(arranque.degradaciones());
  if (degradado) console.error(degradado);
  console.error(
    resumenDeMedicion(arranque.medicion(), comando, {
      logVisible: !silencioso,
      soloObservar,
      palancasApagadas: elisionPedida === "0",
    }),
  );
}

/** El terminal envuelto, mientras viva: las señales se deciden con él (A2-11). */
let hijoDelEnvoltorio: ChildProcess | null = null;
if (envoltorio && esEnvoltorio) {
  // La tabla se calculó con puerto 0 (aún no había gateway): se recalcula con
  // el puerto REAL. Hereda la terminal entera (stdio inherit: el TUI funciona
  // tal cual) y muere con el hijo.
  const final = envoltorioDe(comando, arranque.puerto, resto, {
    ...(envoltorio.upstream ? { modoCodex: envoltorio.upstream.includes("chatgpt.com") ? "chatgpt" : "api-key" } : {}),
    ...(up.upstream ? { upstreamElegido: up.upstream } : {}),
  });
  // Con un endpoint heredado en Codex (A2-12) la nota «routes to
  // api.openai.com/v1» sería falsa: el aviso de arriba ya dice adónde va.
  if (final.nota && !(comando === "codex" && heredado.tipo === "usar")) console.error(`[bvsala ${comando}] ${final.nota}`);
  // Windows: spawn no resuelve shims .cmd/.bat y lanzarlos con args no es
  // seguro (ver resolverBinarioWindows). El .exe se ejecuta por ruta directa;
  // con solo-shim nos negamos con guía en vez de fallar con un ENOENT mudo.
  let binAEjecutar = final.bin;
  if (process.platform === "win32") {
    const resuelto = resolverBinarioWindows(final.bin);
    if (resuelto.tipo === "exe") {
      binAEjecutar = resuelto.ruta;
    } else if (resuelto.tipo === "solo-shim") {
      console.error(
        `[bvsala ${comando}] \`${final.bin}\` is installed as an npm shim (${resuelto.ruta}) and Windows cannot ` +
          "launch it safely with arguments (CVE-2024-27980). Install it with its native installer " +
          `(which leaves a ${final.bin}.exe on the PATH) or use the manual recipe in ${GUIA_WINDOWS}`,
      );
      await arranque.cerrar();
      process.exit(127);
    } else {
      console.error(mensajeDeTerminalAusente(comando, final.bin));
      await arranque.cerrar();
      process.exit(127);
    }
  }
  // A2-12 · Codex con un OPENAI_BASE_URL propio que el gateway ya respeta (le
  // reenvía a ese origen): la variable también apunta al gateway, para que el
  // tráfico pase por él lea Codex el `-c` o la variable.
  const envDelHijo =
    comando === "codex" && heredado.tipo === "usar"
      ? { ...final.env, OPENAI_BASE_URL: `http://127.0.0.1:${arranque.puerto}/v1` }
      : final.env;
  const hijo = lanzarTerminal(comando, final.bin, binAEjecutar, final.args, { ...process.env, ...envDelHijo }, () => {
    void arranque.cerrar().then(() => process.exit(127));
  });
  hijoDelEnvoltorio = hijo;
  hijo?.on("exit", (code, signal) => {
    // El terminal ya soltó la pantalla: es el momento de decir lo que el log
    // callado del envoltorio no pudo (tráfico degradado, degradacion.ts).
    imprimirResumenes();
    void arranque.cerrar().then(() => process.exit(code ?? (signal ? 1 : 0)));
  });
} else {
  // La última línea dice cómo apuntar AL upstream que se eligió: la receta de
  // Claude Code delante de un gateway de OpenAI sería un 404 garantizado. Sin
  // elección (`up.upstream` vacío) el destino es Anthropic, directo o a través
  // del espía del anillo 2, y la línea es la de siempre.
  const host = new URL(upstreamEfectivo).hostname;
  // Con el cartel corto la receta cierra su segunda línea; si no, va en la suya.
  const prefijoDeReceta = segundaDelCartel === null ? "[bvsala gateway] " : `${segundaDelCartel} · `;
  if (host === "api.openai.com") {
    console.log(
      `${prefijoDeReceta}point your SDK at it: base_url=http://127.0.0.1:${arranque.puerto}/v1 (OpenAI SDKs) · ` +
        "streamed chat completions are metered when the request sets stream_options.include_usage · bvsala doctor for recipes",
    );
  } else if (host === "api.anthropic.com" || up.upstream === undefined) {
    console.log(
      `${prefijoDeReceta}point your terminal at it (or use \`bvsala ${TERMINALES_CON_ENVOLTORIO.join("|")}\`):  ` +
        // ENABLE_TOOL_SEARCH=true como en docs/terminales/claude-code.md: solo
        // importa en Claude Code anterior a v2.1.304 (ahí, sin ella y contra un
        // host que no es el oficial, mandaba todas las definiciones de
        // herramientas en cada petición); en los posteriores es inofensiva.
        `ENABLE_TOOL_SEARCH=true ANTHROPIC_BASE_URL=http://127.0.0.1:${arranque.puerto} claude   ·   bvsala doctor for the others`,
    );
  } else {
    console.log(
      `${prefijoDeReceta}point your client at http://127.0.0.1:${arranque.puerto} plus the path prefix it already uses ` +
        "(for example /v1) · bvsala doctor for recipes",
    );
  }
}

let parando = false;
const parar = async (senal: "SIGINT" | "SIGTERM"): Promise<void> => {
  // A2-15 · la SEGUNDA señal sale ya, sin esperar a nada: con un stream
  // atascado, el primer Ctrl-C dejaba de escuchar pero el proceso seguía vivo y
  // un segundo Ctrl-C tampoco lo cerraba. (cerrar() además corta las conexiones
  // que no terminan en unos segundos.)
  if (parando) process.exit(senal === "SIGINT" ? 130 : 143);
  parando = true;
  imprimirResumenes();
  await arranque.cerrar();
  process.exit(0);
};
if (hijoDelEnvoltorio !== null) {
  // A2-11 · en modo envoltorio el gateway vive lo que viva el terminal. Ctrl-C
  // llega a TODO el grupo en primer plano: Aider y Goose lo usan para cortar la
  // respuesta en curso y seguir trabajando, y apagar aquí el gateway dejaba al
  // agente vivo con todas sus peticiones siguientes en ECONNREFUSED. El hijo ya
  // recibe la señal de la terminal (reenviarla sería un segundo Ctrl-C, que en
  // Aider es salir), así que aquí no se hace nada: el gateway se cierra en el
  // `exit` del hijo, con su código. SIGTERM (un kill, un supervisor) no viene de
  // la terminal: se reenvía al hijo y se espera su salida.
  const hijo = hijoDelEnvoltorio;
  process.on("SIGINT", () => {});
  process.on("SIGTERM", () => {
    hijo.kill("SIGTERM");
  });
} else {
  process.on("SIGINT", () => void parar("SIGINT"));
  process.on("SIGTERM", () => void parar("SIGTERM"));
}
