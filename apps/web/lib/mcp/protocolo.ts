import { PRECIOS_AL_DIA } from "./datos.generado";
import { HERRAMIENTAS, llamarHerramienta } from "./herramientas";

/**
 * EL PROTOCOLO DEL CONECTOR MCP PÚBLICO (fase 5A): Streamable HTTP, sin
 * sesiones y solo con respuestas JSON (nunca SSE), hecho a mano y sin
 * dependencias, como el MCP local de `bvsala mcp` (gateway/mcp.ts).
 *
 * POR QUÉ A MANO Y NO CON EL SDK. Este endpoint vive en la misma app que las
 * licencias, Stripe y Supabase. Cada dependencia nueva entra en ese mismo
 * despliegue; tres herramientas de solo lectura sobre datos embebidos no
 * justifican ese riesgo. Y así las respuestas son siempre JSON: sin SSE, un
 * proxy o un túnel no tiene nada que almacenar a medias.
 *
 * LAS DOS ERAS DEL PROTOCOLO (servidor «dual-era», basic/versioning de la
 * especificación 2026-07-28):
 *
 *  - MODERNA (2026-07-28): sin handshake. Cada petición lleva su versión y las
 *    capacidades del cliente en `params._meta`, y las cabeceras
 *    `MCP-Protocol-Version`, `Mcp-Method` y (en `tools/call`) `Mcp-Name`, que
 *    tienen que coincidir con el cuerpo. `server/discover` es obligatorio. Los
 *    resultados llevan `resultType`, y los de lista y descubrimiento, `ttlMs` y
 *    `cacheScope`.
 *  - LEGADO (2025-11-25, 2025-06-18, 2025-03-26 y, por compatibilidad,
 *    2024-11-05 en `initialize`): `initialize` negocia la versión; el servidor
 *    no asigna `Mcp-Session-Id` (es opcional en esas versiones) y cada petición
 *    se atiende sola. 2025-03-26 es la única versión con lotes JSON-RPC («MUST
 *    support receiving JSON-RPC batches»): se aceptan en ella, hasta
 *    `TOPE_DEL_LOTE` mensajes, y en ninguna otra.
 *
 * Lo decide la propia petición: con `_meta` moderno (o `server/discover`), la
 * moderna; con `initialize` o sin `_meta`, la de legado.
 *
 * Esta función es PURA: recibe el método, las cabeceras y el cuerpo ya leído
 * (con su tope) y devuelve estado, cabeceras y cuerpo. La ruta
 * (app/api/mcp/route.ts) pone delante el host, el límite de peticiones y el
 * tope del cuerpo.
 */

export const VERSION_MODERNA = "2026-07-28";
/** Las versiones que se atienden con `_meta` en cada petición. */
export const VERSIONES_MODERNAS: readonly string[] = [VERSION_MODERNA];
/** La única versión con lotes JSON-RPC, y la que se supone cuando falta la cabecera de versión. */
const VERSION_CON_LOTES = "2025-03-26";
/** Las versiones de legado que se negocian con `initialize`, de la más nueva a la más vieja. */
export const VERSIONES_DE_LEGADO: readonly string[] = ["2025-11-25", "2025-06-18", VERSION_CON_LOTES, "2024-11-05"];

/** Lo más que se lee del cuerpo de una petición (la ruta lo corta antes de leerlo entero). */
export const TOPE_DEL_CUERPO = 32 * 1024;
/** Lo más que se atiende en un lote JSON-RPC (solo en 2025-03-26). */
export const TOPE_DEL_LOTE = 10;
/** Cuánto puede un cliente dar por buena la lista de herramientas y el descubrimiento: una hora. */
export const TTL_MS = 3_600_000;

export const NOMBRE_DEL_SERVIDOR = "untwice";
export const TITULO_DEL_SERVIDOR = "UnTwice";
/** La versión del conector (no la del paquete de npm). */
export const VERSION_DEL_CONECTOR = "1.0.0";

// Sin la versión de npm (como la descripción de get_started): cambiaría con cada
// versión publicada; la lleva solo el resultado de get_started.
export const INSTRUCCIONES =
  `Public, read-only reference data about UnTwice (npm package @bivelio/savings-layer): the last published list prices held in its LLM price catalog (dated ${PRECIOS_AL_DIA}), setup guides per coding agent, and pinned setup steps. ` +
  // Sin «stores nothing»: el código no guarda nada, pero la plataforma (Vercel)
  // registra metadatos de las peticiones; eso lo cuenta la política de privacidad.
  "It needs no account and reads nothing from the user's machine.";

const INFO = { name: NOMBRE_DEL_SERVIDOR, title: TITULO_DEL_SERVIDOR, version: VERSION_DEL_CONECTOR } as const;

// Códigos de error (JSON-RPC 2.0 y los reservados por MCP 2026-07-28).
export const ERROR_PARSEO = -32700;
export const ERROR_PETICION = -32600;
export const ERROR_METODO = -32601;
export const ERROR_PARAMETROS = -32602;
export const ERROR_CABECERAS = -32020;
export const ERROR_VERSION = -32022;

const META_VERSION = "io.modelcontextprotocol/protocolVersion";
const META_CAPACIDADES = "io.modelcontextprotocol/clientCapabilities";
const META_SERVIDOR = "io.modelcontextprotocol/serverInfo";

export interface PeticionMcp {
  /** Las cabeceras tal como llegan. */
  cabeceras: Headers;
  /** El cuerpo, ya leído y dentro del tope. */
  cuerpo: string;
  /** Los orígenes que cuentan como «esta misma web» (el de la URL y el de `Host`). */
  origenesPropios: readonly string[];
  /** Para los tests: el instante de «hoy» de `price_lookup`. */
  ahora?: number;
}

export interface RespuestaMcp {
  estado: number;
  cabeceras: Record<string, string>;
  /** `null` = sin cuerpo (202). */
  cuerpo: string | null;
  /** Cuántos mensajes traía el lote, si lo era: la ruta los cuenta todos en el límite de peticiones. */
  mensajes?: number;
}

/** Las cabeceras de toda respuesta del conector. */
export const CABECERAS_COMUNES: Readonly<Record<string, string>> = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex",
};

type Id = string | number;

const json = (estado: number, cuerpo: unknown): RespuestaMcp => ({
  estado,
  cabeceras: { ...CABECERAS_COMUNES, "Content-Type": "application/json" },
  cuerpo: JSON.stringify(cuerpo),
});

const error = (estado: number, id: Id | null, code: number, message: string, data?: unknown): RespuestaMcp =>
  json(estado, { jsonrpc: "2.0", ...(id !== null ? { id } : {}), error: { code, message, ...(data !== undefined ? { data } : {}) } });

const resultado = (id: Id, result: unknown): RespuestaMcp => json(200, { jsonrpc: "2.0", id, result });

const esObjeto = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Una cadena de un cliente, recortada para poder devolverla en un error sin que el error crezca con ella. */
const corta = (s: string) => (s.length > 80 ? `${s.slice(0, 80)}…` : s);

/**
 * El valor de `Mcp-Name` tal como lo compara el servidor: si viene con el
 * centinela `=?base64?…?=` se descodifica (UTF-8). `null` si el base64 no vale.
 */
export function valorDeCabecera(v: string): string | null {
  const m = /^=\?base64\?([A-Za-z0-9+/]*={0,2})\?=$/.exec(v);
  if (!m) return v;
  try {
    const binario = atob(m[1]!);
    return new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(binario, (c) => c.charCodeAt(0)));
  } catch {
    return null;
  }
}

/** ¿Acepta el cliente JSON? Sin `Accept`, sí (los clientes viejos no siempre la mandan). */
function aceptaJson(accept: string | null): boolean {
  if (accept === null || accept.trim() === "") return true;
  return accept
    .split(",")
    .map((t) => t.split(";")[0]!.trim().toLowerCase())
    .some((t) => t === "application/json" || t === "application/*" || t === "*/*");
}

const LISTA_DE_HERRAMIENTAS = HERRAMIENTAS.map((h) => ({ ...h }));

/**
 * Atiende un POST al endpoint MCP. Ver la cabecera del módulo.
 */
export function atenderPost(p: PeticionMcp): RespuestaMcp {
  // 1. El `Origin` (transporte Streamable HTTP, «Security»): presente y de otra
  //    web, 403. Sin él pasa: quien llama desde un servidor (Claude, el Inspector,
  //    un IDE) no lo manda, y aquí no hay cookie ni cuenta que proteger.
  const origen = p.cabeceras.get("origin");
  if (origen !== null && !p.origenesPropios.includes(origen)) {
    return error(403, null, ERROR_PETICION, "Forbidden: this endpoint does not accept requests from another website.");
  }
  // 2. El tipo de lo que llega y de lo que se acepta.
  const tipo = (p.cabeceras.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
  if (tipo !== "application/json") return error(415, null, ERROR_PETICION, "Content-Type must be application/json.");
  if (!aceptaJson(p.cabeceras.get("accept"))) return error(406, null, ERROR_PETICION, "This server only answers with application/json.");

  // 3. El mensaje: un objeto JSON-RPC o, en 2025-03-26, un lote pequeño.
  let mensaje: unknown;
  try {
    mensaje = JSON.parse(p.cuerpo);
  } catch {
    return error(400, null, ERROR_PARSEO, "Parse error: the body is not valid JSON.");
  }
  if (Array.isArray(mensaje)) return atenderLote(mensaje, p);
  if (!esMensaje(mensaje)) return error(400, null, ERROR_PETICION, "Invalid request: expected a JSON-RPC 2.0 request or notification.");
  return atenderMensaje(mensaje, p);
}

type Mensaje = Record<string, unknown> & { method: string };

/** ¿Es una petición o una notificación JSON-RPC 2.0? (Una respuesta no: este servidor no pregunta nada.) */
const esMensaje = (v: unknown): v is Mensaje => esObjeto(v) && v.jsonrpc === "2.0" && typeof v.method === "string";

const esId = (v: unknown): v is Id => typeof v === "string" || (typeof v === "number" && Number.isFinite(v));

/** Lo mismo, dentro de un lote: ahí un `id` que no vale no se puede contestar por separado. */
const esMensajeDeLote = (v: unknown): v is Mensaje => esMensaje(v) && (!("id" in v) || esId(v.id));

/**
 * ¿Es de la era moderna? `initialize` es siempre de legado; `server/discover` y
 * todo lo que lleve la versión en `_meta`, de la moderna. Una petición sin
 * `_meta` que dice en la cabecera una versión moderna también va a la moderna,
 * que la rechaza por falta de `_meta` (400), como pide la especificación.
 */
function esModerna(metodo: string, meta: Record<string, unknown> | undefined, cabeceraDeVersion: string | null): boolean {
  return (
    metodo !== "initialize" &&
    (metodo === "server/discover" || (meta !== undefined && META_VERSION in meta) || (cabeceraDeVersion !== null && VERSIONES_MODERNAS.includes(cabeceraDeVersion)))
  );
}

const metaDe = (params: unknown): Record<string, unknown> | undefined => (esObjeto(params) && esObjeto(params._meta) ? params._meta : undefined);

/**
 * Un lote JSON-RPC, solo en 2025-03-26. Los lotes se quitaron en 2025-06-18, la
 * misma versión que trajo la cabecera `MCP-Protocol-Version`: sin cabecera se
 * supone 2025-03-26 y se aceptan; con otra versión, no. Un lote vacío,
 * demasiado largo, con algo que no es una petición o una notificación, con
 * `initialize` o con un mensaje de la era moderna se rechaza ENTERO. Lo demás:
 * una lista con una respuesta por petición, en orden, o 202 si solo había
 * notificaciones.
 */
function atenderLote(lote: unknown[], p: PeticionMcp): RespuestaMcp {
  const version = p.cabeceras.get("mcp-protocol-version");
  if (version !== null && version !== VERSION_CON_LOTES) {
    return error(400, null, ERROR_PETICION, `Batch requests are only supported in protocol version ${VERSION_CON_LOTES}: send one JSON-RPC message per POST.`);
  }
  if (lote.length === 0) return error(400, null, ERROR_PETICION, "Invalid request: the batch is empty.");
  if (lote.length > TOPE_DEL_LOTE) return error(400, null, ERROR_PETICION, `Batch too large: at most ${TOPE_DEL_LOTE} messages per POST.`);
  if (!lote.every(esMensajeDeLote)) return error(400, null, ERROR_PETICION, "Invalid request: every message in a batch must be a JSON-RPC 2.0 request or notification.");
  if (lote.some((m) => esModerna(m.method, metaDe(m.params), null))) {
    return error(400, null, ERROR_PETICION, `Batch requests are only supported in protocol version ${VERSION_CON_LOTES}: send one JSON-RPC message per POST.`);
  }
  // «The initialize request MUST NOT be part of a JSON-RPC batch» (2025-03-26, lifecycle).
  if (lote.some((m) => m.method === "initialize")) return error(400, null, ERROR_PETICION, "Invalid request: initialize must not be part of a batch.");
  const cuerpos = lote.map((m) => atenderMensaje(m, p).cuerpo).filter((c): c is string => c !== null);
  if (cuerpos.length === 0) return { estado: 202, cabeceras: { ...CABECERAS_COMUNES }, cuerpo: null, mensajes: lote.length };
  return { estado: 200, cabeceras: { ...CABECERAS_COMUNES, "Content-Type": "application/json" }, cuerpo: `[${cuerpos.join(",")}]`, mensajes: lote.length };
}

/** Un mensaje suelto, o uno de un lote. */
function atenderMensaje(mensaje: Mensaje, p: PeticionMcp): RespuestaMcp {
  const metodo = mensaje.method;
  // Una notificación (sin `id`): se acepta y no se contesta. Este servidor no
  // tiene nada que hacer con ninguna (`notifications/initialized` incluida).
  if (!("id" in mensaje)) return { estado: 202, cabeceras: { ...CABECERAS_COMUNES }, cuerpo: null };
  const id = mensaje.id;
  if (!esId(id)) return error(400, null, ERROR_PETICION, "Invalid request: the id must be a string or a number.");
  if (mensaje.params !== undefined && !esObjeto(mensaje.params)) {
    return error(400, id, ERROR_PARAMETROS, "Invalid params: params must be an object.");
  }
  const params = (mensaje.params ?? {}) as Record<string, unknown>;

  const meta = metaDe(params);
  const cabeceraDeVersion = p.cabeceras.get("mcp-protocol-version");
  return esModerna(metodo, meta, cabeceraDeVersion)
    ? atenderModerna(id, metodo, params, meta, p.cabeceras, p.ahora)
    : atenderDeLegado(id, metodo, params, cabeceraDeVersion, p.ahora);
}

function llamar(id: Id, params: Record<string, unknown>, ahora: number | undefined, extra: Record<string, unknown>): RespuestaMcp {
  if (typeof params.name !== "string") return error(200, id, ERROR_PARAMETROS, "Invalid params: name must be a string.");
  if (params.arguments !== undefined && !esObjeto(params.arguments)) return error(200, id, ERROR_PARAMETROS, "Invalid params: arguments must be an object.");
  const r = llamarHerramienta(params.name, (params.arguments ?? {}) as Record<string, unknown>, ahora);
  if (r === null) return error(200, id, ERROR_PARAMETROS, `Unknown tool: ${corta(params.name)}`);
  return resultado(id, { ...extra, ...r });
}

function listar(id: Id, params: Record<string, unknown>, extra: Record<string, unknown>): RespuestaMcp {
  // Una sola página: cualquier cursor es uno que este servidor no ha dado.
  if (params.cursor !== undefined) return error(200, id, ERROR_PARAMETROS, "Invalid params: unknown cursor.");
  return resultado(id, { ...extra, tools: LISTA_DE_HERRAMIENTAS });
}

/** La era moderna (2026-07-28). */
function atenderModerna(
  id: Id,
  metodo: string,
  params: Record<string, unknown>,
  meta: Record<string, unknown> | undefined,
  cabeceras: Headers,
  ahora: number | undefined,
): RespuestaMcp {
  const version = meta?.[META_VERSION];
  if (typeof version !== "string") {
    return error(400, id, ERROR_PARAMETROS, `Invalid params: _meta["${META_VERSION}"] is required.`);
  }
  const cabecera = cabeceras.get("mcp-protocol-version");
  if (cabecera === null) return error(400, id, ERROR_CABECERAS, "Header mismatch: the MCP-Protocol-Version header is required.");
  if (cabecera !== version) {
    return error(400, id, ERROR_CABECERAS, `Header mismatch: MCP-Protocol-Version header '${corta(cabecera)}' does not match the body value '${corta(version)}'.`);
  }
  if (!VERSIONES_MODERNAS.includes(version)) {
    return error(400, id, ERROR_VERSION, "Unsupported protocol version", { supported: [...VERSIONES_MODERNAS], requested: corta(version) });
  }
  if (!esObjeto(meta?.[META_CAPACIDADES])) {
    return error(400, id, ERROR_PARAMETROS, `Invalid params: _meta["${META_CAPACIDADES}"] is required.`);
  }
  const metodoEnCabecera = cabeceras.get("mcp-method");
  if (metodoEnCabecera === null) return error(400, id, ERROR_CABECERAS, "Header mismatch: the Mcp-Method header is required.");
  if (metodoEnCabecera !== metodo) {
    return error(400, id, ERROR_CABECERAS, `Header mismatch: Mcp-Method header '${corta(metodoEnCabecera)}' does not match the body value '${corta(metodo)}'.`);
  }
  if (metodo === "tools/call") {
    const nombre = cabeceras.get("mcp-name");
    if (nombre === null) return error(400, id, ERROR_CABECERAS, "Header mismatch: the Mcp-Name header is required for tools/call.");
    const descodificado = valorDeCabecera(nombre);
    if (descodificado === null || descodificado !== params.name) {
      return error(400, id, ERROR_CABECERAS, "Header mismatch: the Mcp-Name header does not match params.name.");
    }
  }

  const comun = { resultType: "complete", _meta: { [META_SERVIDOR]: INFO } };
  const cacheable = { ttlMs: TTL_MS, cacheScope: "public" };
  switch (metodo) {
    case "server/discover":
      return resultado(id, {
        ...comun,
        supportedVersions: [...VERSIONES_MODERNAS],
        capabilities: { tools: {} },
        instructions: INSTRUCCIONES,
        ...cacheable,
      });
    case "tools/list":
      return listar(id, params, { ...comun, ...cacheable });
    case "tools/call":
      return llamar(id, params, ahora, comun);
    default:
      // En la moderna, un método que no existe es un 404 con -32601: así lo
      // distingue el cliente del 404 de un servidor HTTP+SSE viejo.
      return error(404, id, ERROR_METODO, `Method not found: ${corta(metodo)}`);
  }
}

/** La era de legado (de 2024-11-05 a 2025-11-25). */
function atenderDeLegado(id: Id, metodo: string, params: Record<string, unknown>, cabeceraDeVersion: string | null, ahora: number | undefined): RespuestaMcp {
  if (metodo === "initialize") {
    const pedida = params.protocolVersion;
    const protocolVersion = typeof pedida === "string" && VERSIONES_DE_LEGADO.includes(pedida) ? pedida : VERSIONES_DE_LEGADO[0]!;
    return resultado(id, {
      protocolVersion,
      capabilities: { tools: { listChanged: false } },
      serverInfo: INFO,
      instructions: INSTRUCCIONES,
    });
  }
  // Desde 2025-06-18 el cliente repite la versión negociada en la cabecera; una
  // que no se ha negociado aquí es un 400. Sin cabecera, 2025-03-26.
  if (cabeceraDeVersion !== null && !VERSIONES_DE_LEGADO.includes(cabeceraDeVersion)) {
    return error(400, id, ERROR_PETICION, `Unsupported MCP-Protocol-Version: ${corta(cabeceraDeVersion)}. Supported: ${[...VERSIONES_MODERNAS, ...VERSIONES_DE_LEGADO].join(", ")}.`);
  }
  switch (metodo) {
    case "ping":
      return resultado(id, {});
    case "tools/list":
      return listar(id, params, {});
    case "tools/call":
      return llamar(id, params, ahora, {});
    default:
      return error(200, id, ERROR_METODO, `Method not found: ${corta(metodo)}`);
  }
}
