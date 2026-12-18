import { GUIAS_DE_TERMINAL } from "./datos.generado";
import {
  BASE_DEL_PRECIO,
  PRECIOS_AL_DIA,
  claveDeCatalogo,
  fechasDelTramo,
  hoyUtc,
  modelosParecidos,
  porQueNoHereda,
  sinPrecioDesde,
  tramoPorLongitud,
  tramosDelDia,
  usdPorMillon,
} from "./precios";

/**
 * LAS HERRAMIENTAS DEL CONECTOR MCP PÚBLICO (fase 5A, mcp.untwice.com).
 *
 * Tres, de solo lectura, sin cuenta y solo con datos públicos:
 *
 *  - `price_lookup`: el último precio de lista publicado que el catálogo de
 *    precios (el mismo que usa el paquete) guarda de un modelo, con la fecha del
 *    catálogo. No promete que sea el de hoy ni que el modelo siga en servicio.
 *    Sin fecha a elegir y sin heredar el precio de un pariente (precios.ts). Los
 *    estados, campos y textos son los del `price_lookup` de `bvsala mcp`;
 *  - `terminal_guide`: la guía de un terminal o agente de código
 *    (docs/terminales/<id>.md del repositorio público), con la versión
 *    publicada en sus comandos (ver `cabeceraDeGuia`);
 *  - `get_started`: los pasos para empezar, fijados a la versión publicada en npm.
 *
 * Ninguna lee nada del usuario, ninguna escribe, ninguna llama a otro servicio
 * y ninguna guarda nada: son funciones puras sobre datos embebidos al construir
 * (datos.generado.ts). Por eso llevan `readOnlyHint: true`,
 * `destructiveHint: false`, `idempotentHint: true` y `openWorldHint: false`.
 *
 * Los textos están en inglés: los lee el modelo, como los del CLI. Las
 * descripciones dicen lo que hace cada una y cuándo usarla, y nada más (sin
 * pedir al modelo que llame a otras herramientas ni promocionar nada): es lo que
 * pide la lista previa del directorio de Claude.
 */

/** La versión de `@bivelio/savings-layer` que es `latest` en npm. Se sube A MANO cuando la nueva llega a npm, no antes. */
export const VERSION_DEL_PAQUETE_EN_NPM = "1.2.12";

/**
 * El tope de caracteres del texto de un resultado. 40.000 caracteres quedan por
 * debajo de los 25.000 tokens que admite Claude Code y dejan sitio para que
 * crezcan las guías (la más larga, claude-code, ronda los 20.000).
 */
export const TOPE_DE_TEXTO = 40_000;

/** Lo más largo que se acepta como id de modelo. */
export const TOPE_DEL_MODELO = 200;

/** Lo más largo que se acepta como longitud de prompt, en tokens. */
export const TOPE_DE_TOKENS = 10_000_000;

type Propiedad =
  | { type: "string"; description: string; minLength?: number; maxLength?: number; enum?: readonly string[] }
  | { type: "integer"; description: string; minimum: number; maximum: number };

export interface Herramienta {
  name: string;
  title: string;
  description: string;
  inputSchema: { type: "object"; properties: Record<string, Propiedad>; required?: string[]; additionalProperties: false };
  annotations: { title: string; readOnlyHint: true; destructiveHint: false; idempotentHint: true; openWorldHint: false };
}

const anotar = (title: string) =>
  ({ title, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }) as const;

/** Los ids de las guías, en orden. */
export const IDS_DE_TERMINAL: readonly string[] = Object.keys(GUIAS_DE_TERMINAL);

export const HERRAMIENTAS: readonly Herramienta[] = [
  {
    name: "price_lookup",
    title: "List price of a model",
    description:
      "Looks up the last published list price that the UnTwice price catalog holds for an AI model: USD per million tokens for input, output and cached input, with the catalog key and date. Use it when the user asks what a model costs at list price. It may differ from the provider's price today, and the catalog does not track whether the provider still serves a model. If the catalog already has a later price, it is in nextPrice with its first day. If the model is not in the catalog, or its price there has ended, no price is returned. Not an invoice: no discounts, batch, flex or regional rates.",
    inputSchema: {
      type: "object",
      properties: {
        model: {
          type: "string",
          minLength: 1,
          maxLength: TOPE_DEL_MODELO,
          description:
            "Model id as sent to the provider, with or without a vendor prefix, for example claude-sonnet-5-5 or openai/gpt-6.2-sol. It must be a catalog key or a dated snapshot of one (the key followed by YYYY-MM-DD or YYYYMMDD): a snapshot is priced as its key, without checking that the snapshot exists. For any other id, such as a -preview or -latest alias that is not in the catalog, the answer says why there is no price and lists similar catalog keys.",
        },
        promptTokens: {
          type: "integer",
          minimum: 0,
          maximum: TOPE_DE_TOKENS,
          description: "Prompt length in tokens (fresh input + cache reads + cache writes). It changes the price only for models whose long-prompt rate is in the catalog; for the rest, longPromptRate says that the rate is not in the catalog.",
        },
      },
      required: ["model"],
      additionalProperties: false,
    },
    annotations: anotar("List price of a model"),
  },
  {
    name: "terminal_guide",
    title: "Setup guide for a coding agent",
    description:
      "Returns the UnTwice guide for one coding agent or terminal, in Markdown, from the docs/terminales folder of the public repository: how to route its model requests through the local UnTwice gateway (bvsala) to meter them, what gets metered and the known limits. Use it when the user asks how to set up or meter one of these agents with UnTwice, or what is metered in it. Public documentation only.",
    inputSchema: {
      type: "object",
      properties: {
        terminal: {
          type: "string",
          enum: IDS_DE_TERMINAL,
          description: "The coding agent or terminal. not-supported lists the cases that cannot be metered today, and why.",
        },
      },
      required: ["terminal"],
      additionalProperties: false,
    },
    annotations: anotar("Setup guide for a coding agent"),
  },
  {
    name: "get_started",
    title: "Get started with UnTwice",
    description: `Returns the steps to set up UnTwice (npm package @bivelio/savings-layer) for a coding agent, pinned to version ${VERSION_DEL_PAQUETE_EN_NPM} on npm: check what is installed, the optional savings-mode skill, and how to meter the next session. Use it when the user asks how to install, set up or start using UnTwice. Public documentation: it runs nothing and reads nothing from the user's machine.`,
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: anotar("Get started with UnTwice"),
  },
];

/** El resultado de una herramienta, en la forma de `tools/call`. */
export interface ResultadoDeHerramienta {
  content: { type: "text"; text: string }[];
  isError: boolean;
}

const texto = (t: string, isError = false): ResultadoDeHerramienta => ({ content: [{ type: "text", text: t }], isError });

/**
 * Comprueba los argumentos contra el esquema cerrado de la herramienta. Devuelve
 * el motivo, en inglés (lo lee el modelo para corregirse), o `null`.
 */
export function motivoDeArgumentosInvalidos(h: Herramienta, args: Record<string, unknown>): string | null {
  const { properties, required = [] } = h.inputSchema;
  for (const k of Object.keys(args)) {
    if (!Object.prototype.hasOwnProperty.call(properties, k)) return `Unknown argument "${k.slice(0, 64)}". Allowed: ${Object.keys(properties).join(", ") || "none"}.`;
  }
  for (const k of required) {
    if (args[k] === undefined) return `Missing required argument "${k}".`;
  }
  for (const [k, p] of Object.entries(properties)) {
    const v = args[k];
    if (v === undefined) continue;
    if (p.type === "string") {
      if (typeof v !== "string") return `"${k}" must be a string.`;
      if (p.minLength !== undefined && v.length < p.minLength) return `"${k}" must not be empty.`;
      if (p.maxLength !== undefined && v.length > p.maxLength) return `"${k}" must be at most ${p.maxLength} characters.`;
      if (p.enum !== undefined && !p.enum.includes(v)) return `"${k}" must be one of: ${p.enum.join(", ")}.`;
      // Nada de caracteres de control: un id de modelo nunca los lleva.
      if (/[\u0000-\u001f\u007f]/.test(v)) return `"${k}" must not contain control characters.`;
    } else {
      if (typeof v !== "number" || !Number.isInteger(v)) return `"${k}" must be an integer.`;
      if (v < p.minimum || v > p.maximum) return `"${k}" must be between ${p.minimum} and ${p.maximum}.`;
    }
  }
  return null;
}

/** Con `promptTokens` y sin tramo largo en el catálogo: que nadie lea el precio corto como el de ese prompt. */
export const SIN_TRAMO_LARGO = "not in this catalog: promptTokens did not change the price shown, and the provider may charge more for long prompts";

/** La nota de un id del que el catálogo no tiene ni la clave ni un pariente. */
const SIN_FILA = "No list price in the catalog for this id (ids are case-sensitive).";

/** La nota de toda respuesta con precio. Palabra por palabra, la del `price_lookup` local, que añade detrás lo suyo. */
export function notaDePrecio(q: { tramoLargo: boolean; fechaSinDato: boolean; sinCache: boolean }): string {
  return (
    "Last published list price on record in the UnTwice price catalog (catalogVersion is the day it last changed), in USD per million tokens; the provider may have changed it since. " +
    "The catalog does not track whether the provider still serves a model: some entries are retired models with their last published price. " +
    "Not an invoice: negotiated discounts, batch, flex and regional rates, cache-write premiums and taxes are not included" +
    (q.tramoLargo
      ? ". Prompts longer than longPromptPrice.appliesOverPromptTokens cost the rate in longPromptPrice; its applied field says whether usdPerMillionTokens is already that rate."
      : ", nor any higher rate the provider may charge for long prompts.") +
    (q.fechaSinDato ? " A null date is one the catalog does not record." : "") +
    (q.sinCache ? " The catalog has no cached-input rate for this model: UnTwice prices its cached tokens as input." : "")
  );
}

/**
 * El último precio de lista publicado que guarda el catálogo. El día de la
 * consulta (UTC) solo elige entre los precios fechados de una clave, y no se
 * puede pedir otro: el catálogo no guarda cuándo salió cada modelo ni todos sus
 * precios anteriores, así que de una fecha libre saldrían cifras falsas dadas
 * por ciertas (claude-opus-5-5 en 2015). En la respuesta se llama `lookupDay`, y
 * no `day`, para que no se lea como el día en que el proveedor cobra ese precio.
 */
function buscarPrecio(args: { model: string; promptTokens?: number }, ahora: number): ResultadoDeHerramienta {
  const dia = hoyUtc(ahora);
  const model = args.model.trim();
  if (!model) return texto(`"model" must not be empty.`, true);
  const comun = { model, lookupDay: dia, catalogVersion: PRECIOS_AL_DIA };
  const salida = (datos: Record<string, unknown>) => texto(JSON.stringify(datos, null, 2));

  const clave = claveDeCatalogo(model);
  const motivo = clave === undefined ? SIN_FILA : porQueNoHereda(model, clave, dia);
  if (clave === undefined || motivo !== undefined) {
    return salida({ status: "not_in_catalog", ...comun, similar: modelosParecidos(model), note: motivo });
  }
  const { tramo, siguiente } = tramosDelDia(clave, dia);
  if (tramo === undefined) {
    const desde = sinPrecioDesde(clave, dia);
    return salida({
      status: "no_price_that_day",
      ...comun,
      catalogKey: clave,
      ...(desde !== undefined ? { since: desde } : {}),
      note:
        "The catalog knows this model but has no list price in force on that day" +
        (desde !== undefined ? ` (none since ${desde}: the provider replaced or retired the model, or that price ended)` : "") +
        ".",
    });
  }
  const tokens = args.promptTokens;
  const largo = tramoPorLongitud(clave);
  const aplicado = largo !== undefined && tokens !== undefined && tokens > largo.masDeTokens;
  const precio = aplicado ? largo.precio : tramo.precio;
  const fechas = fechasDelTramo(clave, tramo);
  const despues = siguiente && { ...fechasDelTramo(clave, siguiente), usdPerMillionTokens: usdPorMillon(siguiente.precio) };
  const conFechas = fechas.from !== null || fechas.lastDay !== null;
  return salida({
    status: "priced",
    ...comun,
    catalogKey: clave,
    ...(model.slice(model.lastIndexOf("/") + 1) === clave ? {} : { snapshot: `priced as ${clave}; the snapshot itself is not verified` }),
    ...(BASE_DEL_PRECIO[clave] !== undefined ? { priceBasis: BASE_DEL_PRECIO[clave] } : {}),
    ...(tokens !== undefined ? { promptTokens: tokens } : {}),
    usdPerMillionTokens: usdPorMillon(precio),
    ...(conFechas ? { inForce: fechas } : {}),
    ...(despues ? { nextPrice: despues } : {}),
    ...(largo !== undefined
      ? { longPromptPrice: { appliesOverPromptTokens: largo.masDeTokens, applied: aplicado, usdPerMillionTokens: usdPorMillon(largo.precio) } }
      : tokens !== undefined
        ? { longPromptRate: SIN_TRAMO_LARGO }
        : {}),
    note: notaDePrecio({
      tramoLargo: largo !== undefined,
      fechaSinDato: conFechas && [fechas, despues].some((f) => f?.from === null || f?.lastDay === null),
      sinCache: precio.cachedInputPer1k === undefined,
    }),
  });
}

const ORIGEN_DE_LAS_GUIAS = "https://github.com/BiVelio/bivelio-savings-layer/blob/main/docs/terminales/";

/**
 * LAS GUÍAS, EJECUTABLES PARA QUIEN VIENE DE `get_started`. Las guías de
 * docs/terminales dan por hecho un `bvsala` instalado y nombran el paquete sin
 * versión (en GitHub y en el tarball de npm, como el README); `get_started` solo
 * enseña `npx -y @bivelio/savings-layer@<versión>`. Al servirlas:
 *
 *  - la cabecera dice que `bvsala` es el comando del paquete, cómo instalarlo
 *    con la versión fijada y qué escribir en su lugar sin instalarlo;
 *  - cada mención del paquete sin versión (`npm i -g …`, `npx … init`) sale con
 *    la versión publicada, la misma regla que `get_started` («never @latest»).
 *
 * Lo que no se toca: una URL (…/package/@bivelio/savings-layer), un subpath
 * (@bivelio/savings-layer/ai-sdk) y una mención que ya lleva versión.
 */
export function cabeceraDeGuia(fichero: string, v: string = VERSION_DEL_PAQUETE_EN_NPM): string {
  const npx = `npx -y @bivelio/savings-layer@${v}`;
  return (
    `Source: ${ORIGEN_DE_LAS_GUIAS}${fichero}.md (commands below refer to @bivelio/savings-layer; the version on npm is ${v}).\n\n` +
    `Where a command below runs \`bvsala\`, that is the command of this package, installed with \`npm i -g @bivelio/savings-layer@${v}\`. ` +
    `With no global install, run \`${npx}\` in its place: for example \`${npx} doctor\` instead of \`bvsala doctor\`.\n\n`
  );
}

/** Pone la versión `v` a cada mención del paquete que no la lleva (ni en una URL ni en un subpath). */
export function conVersionFijada(md: string, v: string = VERSION_DEL_PAQUETE_EN_NPM): string {
  return md.replace(/(?<![\w/.-])@bivelio\/savings-layer(?![\w@/"'-])/g, `@bivelio/savings-layer@${v}`);
}

function guia(id: string): ResultadoDeHerramienta {
  const md = Object.prototype.hasOwnProperty.call(GUIAS_DE_TERMINAL, id) ? GUIAS_DE_TERMINAL[id] : undefined;
  if (md === undefined) return texto(`Unknown terminal "${id.slice(0, 64)}". Use one of: ${IDS_DE_TERMINAL.join(", ")}.`, true);
  const fichero = id === "not-supported" ? "no-soportados" : id;
  return texto(cabeceraDeGuia(fichero) + conVersionFijada(md));
}

/** El texto de `get_started`. Sale de la sección «For coding agents» de la fase 0. */
export function textoParaEmpezar(v: string = VERSION_DEL_PAQUETE_EN_NPM): string {
  const npx = `npx -y @bivelio/savings-layer@${v}`;
  return [
    `# Set up UnTwice for a coding agent (@bivelio/savings-layer@${v})`,
    "",
    "UnTwice by BiVelio is an Apache-2.0 TypeScript SDK and a local gateway (bvsala). The gateway runs on the user's machine and meters a coding agent's own model requests: on exit it prints how many requests it metered and what they cost at list price.",
    "",
    "These steps are for the user to review and run. This connector only returns text: it runs nothing and reads nothing from the user's machine.",
    "",
    "## Safe setup",
    "",
    `- Pin the package version: @bivelio/savings-layer@${v}, never @latest.`,
    "- Never read, print or copy a secret, an API key or a .env file. Check BIVELIO_SERVICE_KEY only by whether it is set: `[ -n \"${BIVELIO_SERVICE_KEY:-}\" ] && echo set || echo unset`.",
    "- Never set a base URL permanently in a shell profile or a settings file.",
    "- Ask the user before writing any file.",
    "",
    "## Steps",
    "",
    `1. Check what is installed: \`${npx} doctor\` detects the coding agents on the machine and prints the exact setup for each. It only prints.`,
    `2. Optional, the savings-mode skill: one Markdown file of instructions, with no program and no network. \`${npx} skill\` writes ~/.claude/skills/savings-mode/SKILL.md for Claude Code (with --project, .claude/skills in the current directory). For Codex, \`${npx} skill --codex\` writes the same file to ~/.agents/skills/savings-mode/SKILL.md (with --project, .agents/skills in the current directory), where Codex reads skills: use it with $savings-mode. For a marked block in ~/.codex/AGENTS.md instead (with --project, ./AGENTS.md), always on, add --agents-md. Source: https://github.com/BiVelio/bivelio-savings-layer/blob/main/skills/savings-mode/SKILL.md`,
    `3. Meter the next session: the user starts it with \`${npx} claude\` (also codex, gemini, qwen, aider, goose, opencode, kilo, copilot). Without a BiVelio key it runs in COMMUNITY mode and sends nothing to BiVelio; with BIVELIO_SERVICE_KEY set, it also sends usage to the user's BiVelio dashboard. A session that is already running is not metered.`,
    "",
    "## What it can change, and what it needs",
    "",
    "- One lever is on by default, cache TTL tuning. It only acts on Anthropic API-key traffic that asks for the 1-hour cache, where it can lower the cache lifetime a request asks for from one hour to five minutes; it never changes the content the model reads. With BVSALA_GATEWAY_OBSERVE_ONLY=1 no lever is applied and every request is forwarded byte for byte.",
    "- With BIVELIO_SERVICE_KEY set, the gateway needs savings.bivelio.com to start (or a valid BIVELIO_LICENSE_KEY as a fallback); once running it keeps serving without it. With no key there is no such dependency.",
    "",
    "Website: https://untwice.com · Source code: https://github.com/BiVelio/bivelio-savings-layer · Package: https://www.npmjs.com/package/@bivelio/savings-layer",
    "",
  ].join("\n");
}

/**
 * Ejecuta una herramienta. `null` si no existe (eso es un error de protocolo,
 * -32602, no un resultado). Los argumentos inválidos son un resultado con
 * `isError: true`, para que el modelo pueda corregirse (especificación de tools).
 */
export function llamarHerramienta(nombre: string, args: Record<string, unknown>, ahora: number = Date.now()): ResultadoDeHerramienta | null {
  const h = HERRAMIENTAS.find((x) => x.name === nombre);
  if (!h) return null;
  const motivo = motivoDeArgumentosInvalidos(h, args);
  if (motivo) return texto(motivo, true);
  let r: ResultadoDeHerramienta;
  if (h.name === "price_lookup") r = buscarPrecio(args as { model: string; promptTokens?: number }, ahora);
  else if (h.name === "terminal_guide") r = guia(args.terminal as string);
  else r = texto(textoParaEmpezar());
  // El tope, también en ejecución: los tests lo garantizan para todo lo embebido,
  // pero un resultado que se pase no sale entero ni cortado a medias.
  if (r.content.some((c) => c.text.length > TOPE_DE_TEXTO)) return texto(`The result is larger than ${TOPE_DE_TEXTO} characters and was not returned.`, true);
  return r;
}
