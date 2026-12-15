#!/usr/bin/env node
/**
 * F0 · EL ESPÍA DE TRÁFICO — proxy local de GRABACIÓN para catalogar la
 * superficie exacta de la API de Anthropic que usa Claude Code (u otra
 * herramienta que respete ANTHROPIC_BASE_URL).
 *
 * Qué es: un passthrough puro. Reenvía cada petición byte a byte a
 * api.anthropic.com, devuelve la respuesta en streaming sin tocarla, y
 * escribe a disco un registro por petición con TODO lo que el gateway de F1
 * necesitará soportar: método, ruta, cabeceras (credenciales REDACTADAS),
 * forma del cuerpo, tipos de evento SSE y los eventos `usage`.
 *
 * Qué NO es: no optimiza, no mide facturación, no altera nada. Cero lógica
 * entre el cliente y el proveedor — si este proxy cambia una coma, el catálogo
 * que produce miente.
 *
 * Uso:
 *   node scripts/espia-anthropic.mjs [puerto]            # por defecto 8402
 *   ANTHROPIC_BASE_URL=http://127.0.0.1:8402 claude -p "Responde solo OK"
 *
 * Entorno:
 *   BVSALA_ESPIA_UPSTREAM     upstream (por defecto https://api.anthropic.com)
 *   BVSALA_ESPIA_MAX_CUERPO   tope de cuerpo grabado por respuesta, en bytes
 *                             (por defecto 4000000; inválido → se ignora y avisa)
 *   BVSALA_ESPIA_MAX_CAPTURA  tamaño al que se ROTA la captura, en bytes (por
 *                             defecto 1073741824 = 1 GiB): se cierra y se abre
 *                             otra. Rotar no borra nada: archivar o borrar las
 *                             capturas viejas lo decide una persona.
 *   BVSALA_ESPIA_MIN_LIBRE    suelo de disco, en bytes (por defecto 5368709120 =
 *                             5 GiB; 0 = sin suelo): con menos espacio libre el
 *                             espía DEJA DE GRABAR (lo dice en el log y cuenta
 *                             lo perdido) pero sigue reenviando, y vuelve a
 *                             grabar solo cuando hay sitio. No llena el disco.
 *   BVSALA_ESPIA_ESPERA_PUERTO=1  si el puerto está ocupado, esperar a que
 *                             quede libre en vez de salir (lo pone el
 *                             LaunchAgent de scripts/launchd/: releva al espía
 *                             suelto que hubiera, sin bucle de rearranques)
 *
 * UN CORTE NO TUMBA EL PROCESO (14-12-2026): un reset del proveedor a mitad de
 * respuesta, o del cliente a mitad de la subida, queda en la captura como un
 * registro con `error` y `corte` (fase, bytes y eventos vistos hasta ahí) y el
 * cliente ve el corte tal cual (502 si aún no habían salido las cabeceras,
 * conexión rota si ya habían salido). Un registro cortado NO lleva `sse` ni
 * `responseBodyBase64`: el arnés los lee como respuesta completa. Lo mismo un
 * SSE de /v1/messages que acaba sin `message_stop` ni evento `error`, aunque el
 * proveedor cerrase sin error: es un turno a medias y el cliente ve el corte.
 *
 * NI EL LOG NI LA CAPTURA PUEDEN PARARLO: registrar no lanza nunca (un log que
 * no se puede escribir se pierde y ya), y una captura que falla (disco lleno,
 * carpeta borrada…) se cierra y se reabre en un fichero NUEVO, con reintento
 * espaciado; mientras tanto el tráfico pasa igual y el log dice cuántos
 * registros se han quedado sin grabar.
 *
 * Las capturas quedan en ~/.bvsala-f0/captura-<timestamp>.jsonl (fichero 600,
 * carpeta 700, sea cual sea el umask de quien lo lance; al arrancar, las
 * capturas y logs viejos que estuvieran más abiertos se pasan a 600) — SOLO en la
 * máquina local. Contienen los prompts de la sesión grabada (son tuyos y no
 * salen de aquí); las credenciales (authorization, x-api-key, cookies) se
 * redactan SIEMPRE antes de escribir.
 */
import { createServer } from "node:http";
import {
  mkdirSync,
  chmodSync,
  openSync,
  closeSync,
  fchmodSync,
  fstatSync,
  writeSync,
  readdirSync,
  lstatSync,
  unlinkSync,
  statfsSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

// Las capturas guardan prompts, código y respuestas enteros: nada de lo que
// este proceso cree puede nacer legible por otra cuenta, lo lance quien lo
// lance y con el umask que traiga su shell.
process.umask(0o077);

/**
 * REGISTRAR NO PUEDE LANZAR NI EMITIR, NUNCA. Con `console.*`, un log que no
 * se puede escribir (disco lleno, tubería cerrada) devolvía el fallo como otra
 * excepción no recogida, el manejador global volvía a escribir y el proceso se
 * quedaba vivo pero dando vueltas, sin contestar a nadie: peor que morir,
 * porque launchd no relanza lo que no ha muerto. Aquí se escribe directo al
 * descriptor y lo que falle (ENOSPC, EFBIG, EPIPE, EAGAIN…) se pierde y ya.
 * `d`: 1 = stdout, 2 = stderr. Nunca cabeceras ni cuerpos.
 */
function log(texto, d = 1) {
  try {
    writeSync(d, `${texto}\n`);
  } catch {}
}
const aviso = (texto) => log(texto, 2);
// Tocar los dos streams los deja con oyente de 'error' (si algo de node
// escribe por ellos y falla, no es una excepción) y, si son tuberías, en modo
// no bloqueante: una tubería que nadie lee da EAGAIN en vez de colgar.
for (const s of [() => process.stdout, () => process.stderr]) {
  try {
    s().on("error", () => {});
  } catch {}
}

const PUERTO = Number(process.argv[2] ?? 8402);
const UPSTREAM = process.env.BVSALA_ESPIA_UPSTREAM ?? "https://api.anthropic.com";

/** Un número de bytes del entorno; inválido → el defecto, avisando. */
function bytesDeEntorno(nombre, defecto, { cero = false } = {}) {
  const crudo = process.env[nombre];
  if (crudo === undefined || crudo === "") return defecto;
  const n = Number(crudo);
  if (Number.isFinite(n) && (n > 0 || (cero && n === 0))) return n;
  aviso(`[espia] ${nombre} inválido («${crudo}»); uso ${defecto}`);
  return defecto;
}
/**
 * Tope de cuerpo grabado por respuesta (v2: parametrizable). Por encima, el
 * cuerpo NO se guarda (un cuerpo truncado no sirve para el replay del arnés)
 * pero el registro lo dice con `responseBodyOmitted` en vez de callar — en v1
 * el registro simplemente dejaba de ser replayable sin rastro.
 */
const MAX_CUERPO = bytesDeEntorno("BVSALA_ESPIA_MAX_CUERPO", 4_000_000);
/** Tamaño al que se rota la captura (no borra nada: solo cambia de fichero). */
const MAX_CAPTURA = bytesDeEntorno("BVSALA_ESPIA_MAX_CAPTURA", 1024 ** 3);
/** Suelo de disco: con menos libre, no se graba (0 = sin suelo). */
const MIN_LIBRE = bytesDeEntorno("BVSALA_ESPIA_MIN_LIBRE", 5 * 1024 ** 3, { cero: true });
/** Cada cuánto se reintenta abrir una captura que falló, y se repite el aviso. */
const REINTENTO_MS = 5_000;
const AVISO_MS = 30_000;

const DIR = join(homedir(), ".bvsala-f0");
let fichero = "";
/** Descriptor de la captura abierta, o null si ahora mismo no hay ninguna. */
let fd = null;
let escritos = 0;
let ultimoNombre = "";
let serie = 0;
/** Registros no grabados desde la última escritura buena, y desde el arranque. */
let perdidos = 0;
let perdidosTotal = 0;
let ultimoIntento = 0;
let ultimoAviso = 0;
let motivoFallo = "";
const libre = { at: 0, falta: "" };

/** Lo que va al log (stdout/stderr → espia.log). Nunca cabeceras ni cuerpos. */
function describe(err) {
  const causa = err?.cause?.code ?? err?.code ?? err?.cause?.message;
  const texto = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
  return causa && !texto.includes(causa) ? `${texto} (${causa})` : texto;
}

/**
 * Carpeta 700 y lo que hay dentro en 600, sin fiarse del umask ni de cómo se
 * creó en su día: el modo de `mkdir`/`open` solo vale si el fichero se CREA,
 * así que se fija con chmod (una carpeta que ya existía en 755 se cierra aquí,
 * y las capturas y logs viejos que nacieron 644 también). Solo ficheros
 * normales y nuestros; un enlace no se sigue.
 */
function cerrarPermisos() {
  mkdirSync(DIR, { recursive: true, mode: 0o700 });
  chmodSync(DIR, 0o700);
  let cerrados = 0;
  let capturas = 0;
  let ocupan = 0;
  for (const nombre of readdirSync(DIR)) {
    if (!/^(captura-.*\.jsonl|espia\.log.*)$/.test(nombre)) continue;
    try {
      const ruta = join(DIR, nombre);
      const st = lstatSync(ruta);
      if (!st.isFile()) continue;
      if (nombre.startsWith("captura-")) {
        capturas += 1;
        ocupan += st.size;
      }
      if (st.uid !== process.getuid?.() || (st.mode & 0o177) === 0) continue;
      chmodSync(ruta, 0o600);
      cerrados += 1;
    } catch {}
  }
  if (cerrados) log(`[espia] ${cerrados} ficheros antiguos de ${DIR} pasados a 600`);
  // Rotar no borra: lo acumulado se dice en cada arranque, para que archivar o
  // borrar (decisión de una persona) no dependa de que alguien se acuerde de mirar.
  if (capturas) log(`[espia] ${capturas} capturas anteriores en ${DIR}: ${(ocupan / 1024 ** 3).toFixed(2)} GiB (el espía no archiva ni borra)`);
  // El log lo abre quien lanza el proceso (el `>>` del lanzador o launchd). Si
  // stdout/stderr son ficheros nuestros, quedan también en 600.
  for (const d of [1, 2]) {
    try {
      const st = fstatSync(d);
      if (st.isFile() && st.uid === process.getuid?.()) fchmodSync(d, 0o600);
    } catch {}
  }
}

/**
 * Abre una captura NUEVA (nunca reutiliza una anterior: si la de antes acabó
 * en una línea a medias, esa línea rota se queda sola en su fichero y no
 * contamina el registro siguiente). Lanza si no puede; quien llama decide.
 */
function abrirCaptura() {
  mkdirSync(DIR, { recursive: true, mode: 0o700 });
  chmodSync(DIR, 0o700);
  let nombre = `captura-${new Date().toISOString().replace(/[:.]/g, "-")}`;
  // Dos aperturas en el mismo milisegundo no comparten fichero.
  if (nombre === ultimoNombre) nombre += `-${++serie}`;
  else {
    ultimoNombre = nombre;
    serie = 0;
  }
  const ruta = join(DIR, `${nombre}.jsonl`);
  const nuevo = openSync(ruta, "ax", 0o600);
  try {
    fchmodSync(nuevo, 0o600);
  } catch (err) {
    try {
      closeSync(nuevo);
    } catch {}
    throw err;
  }
  fd = nuevo;
  fichero = ruta;
  escritos = 0;
}

function cerrarCaptura() {
  if (fd === null) return;
  const viejo = fd;
  const vacio = escritos === 0;
  fd = null;
  try {
    closeSync(viejo);
  } catch {}
  // Una captura que no llegó a recibir ni un byte no se deja atrás: con el
  // disco lleno, cada reintento dejaría un fichero vacío más.
  if (vacio) {
    try {
      unlinkSync(fichero);
    } catch {}
  }
}

/** ¿Hay sitio en disco para grabar? Devuelve el motivo si NO (cadena vacía si sí). */
function faltaSitio(ahora) {
  if (!MIN_LIBRE || typeof statfsSync !== "function") return "";
  if (ahora - libre.at < REINTENTO_MS) return libre.falta;
  libre.at = ahora;
  try {
    const st = statfsSync(DIR);
    const bytes = Number(st.bavail) * Number(st.bsize);
    libre.falta =
      bytes < MIN_LIBRE
        ? `quedan ${(bytes / 1024 ** 3).toFixed(1)} GiB libres en disco, menos que el suelo de ${(MIN_LIBRE / 1024 ** 3).toFixed(1)} GiB (BVSALA_ESPIA_MIN_LIBRE): hay que archivar o borrar capturas de ${DIR}`
        : "";
  } catch {
    libre.falta = ""; // no saberlo no es motivo para dejar de grabar
  }
  return libre.falta;
}

/** El registro no se ha grabado: se cuenta y se dice (como mucho cada AVISO_MS). */
function noGrabado(registro, motivo) {
  perdidos += 1;
  perdidosTotal += 1;
  const ahora = Date.now();
  if (perdidos === 1 || ahora - ultimoAviso >= AVISO_MS) {
    ultimoAviso = ahora;
    aviso(
      `[espia] ${new Date(ahora).toISOString()} CAPTURA PARADA: ${perdidos} registros sin grabar (el último, #${registro?.id}; ${perdidosTotal} desde el arranque): ${motivo}. Sigo reenviando; reintento cada ${REINTENTO_MS / 1000} s`,
    );
  }
}

function escribirEntero(buf) {
  let off = 0;
  while (off < buf.length) {
    const n = writeSync(fd, buf, off, buf.length - off);
    off += n;
    escritos += n;
  }
}

/**
 * Una línea por petición. Jamás lanza: perder un registro no corta el tráfico.
 * Escritura síncrona a propósito: se sabe en el acto si ESE registro entró, y
 * un fallo no deja nada a medias en una cola. Si la captura falla se cierra y
 * se prueba UNA vez en un fichero nuevo; si tampoco, se cuenta como perdido y
 * no se vuelve a intentar hasta dentro de REINTENTO_MS.
 */
function grabar(registro) {
  let linea;
  try {
    linea = Buffer.from(`${JSON.stringify(registro)}\n`);
  } catch (err) {
    noGrabado(registro, `registro no serializable: ${describe(err)}`);
    return;
  }
  const ahora = Date.now();
  const sinSitio = faltaSitio(ahora);
  if (sinSitio) {
    noGrabado(registro, sinSitio);
    return;
  }
  let rota = false;
  if (fd !== null && escritos > 0 && escritos + linea.length > MAX_CAPTURA) {
    cerrarCaptura();
    rota = true;
  }
  if (fd === null && !rota && ahora - ultimoIntento < REINTENTO_MS) {
    noGrabado(registro, motivoFallo || "captura cerrada");
    return;
  }
  for (let intento = 0; intento < 2; intento++) {
    let abriendo = false;
    try {
      if (fd === null) {
        abriendo = true;
        abrirCaptura();
        abriendo = false;
        if (rota) log(`[espia] ${new Date(ahora).toISOString()} captura rotada (tope de ${MAX_CAPTURA} B): ${fichero}`);
      }
      escribirEntero(linea);
      if (perdidos) {
        log(`[espia] ${new Date(ahora).toISOString()} CAPTURA REANUDADA en ${fichero} tras ${perdidos} registros sin grabar (${perdidosTotal} desde el arranque)`);
        perdidos = 0;
      }
      return;
    } catch (err) {
      motivoFallo = abriendo
        ? `no puedo abrir una captura nueva en ${DIR}: ${describe(err)}`
        : `no puedo escribir la captura ${fichero}: ${describe(err)}`;
      // Una captura que iba bien y se rompe es un hecho, y se dice aunque el
      // registro acabe entrando en la siguiente (la avería que dura la cuenta
      // `noGrabado`, sin una línea por intento).
      if (!abriendo && intento === 0 && perdidos === 0) {
        aviso(`[espia] ${new Date(ahora).toISOString()} ${motivoFallo}; la cierro y pruebo en una captura nueva`);
      }
      cerrarCaptura();
      rota = false;
      if (abriendo) break; // si no se puede abrir, la segunda vuelta fallaría igual
    }
  }
  ultimoIntento = ahora;
  noGrabado(registro, motivoFallo);
}

// La red se corta: es normal. Lo que no puede pasar es que UN corte tumbe el
// proceso y deje sin API a todas las sesiones encadenadas (14-12-2026). El
// manejador ya recoge sus errores; esto es la red de debajo, para lo que se
// escape por un camino no previsto. Se registra (con `log`, que no lanza: un
// manejador global que lanza se llama a sí mismo sin fin) y NO se sale.
process.on("uncaughtException", (err) => {
  aviso(`[espia] ${new Date().toISOString()} excepción no recogida (sigo vivo): ${err?.stack ?? err}`);
});
process.on("unhandledRejection", (err) => {
  aviso(`[espia] ${new Date().toISOString()} rechazo no manejado (sigo vivo): ${err?.stack ?? err}`);
});

/** Cabeceras cuyo VALOR jamás se escribe a disco. */
const SENSIBLES = new Set(["authorization", "x-api-key", "cookie", "set-cookie", "proxy-authorization"]);

function redactar(headers) {
  const out = {};
  for (const [k, v] of Object.entries(headers)) {
    out[k.toLowerCase()] = SENSIBLES.has(k.toLowerCase()) ? "«presente, redactado»" : v;
  }
  return out;
}

/** Describe la FORMA de un JSON sin perder lo estructural (claves, tipos, tamaños). */
function forma(valor, profundidad = 0) {
  if (valor === null) return "null";
  if (Array.isArray(valor)) {
    return { array: valor.length, ejemplo: valor.length && profundidad < 6 ? forma(valor[0], profundidad + 1) : undefined };
  }
  if (typeof valor === "object") {
    const out = {};
    for (const [k, v] of Object.entries(valor)) out[k] = profundidad < 6 ? forma(v, profundidad + 1) : typeof v;
    return out;
  }
  if (typeof valor === "string") return `string(${valor.length})`;
  return typeof valor;
}

/**
 * v2 · Resumen por tipo de bloque del cuerpo de /v1/messages: cuántos bloques
 * y cuántos bytes serializados pesa cada tipo (tool_result, text, tool_use…),
 * más el peso de system y tools. Solo conteos y tamaños — el contenido ya está
 * en requestBody, esto es el índice para el análisis de S1.
 */
function resumenDeBloques(json) {
  const porTipo = {};
  const anota = (tipo, valor) => {
    const bytes = Buffer.byteLength(typeof valor === "string" ? valor : JSON.stringify(valor ?? ""));
    const t = (porTipo[tipo] ??= { n: 0, bytes: 0 });
    t.n += 1;
    t.bytes += bytes;
  };
  for (const m of json.messages) {
    if (!m || typeof m !== "object") {
      anota("?:invalido", m);
      continue;
    }
    if (typeof m.content === "string") anota(`${m.role}:text`, m.content);
    else if (Array.isArray(m.content)) for (const b of m.content) anota(`${m.role}:${b?.type ?? "?"}`, b);
  }
  if (json.system !== undefined) anota("system", json.system);
  if (Array.isArray(json.tools)) for (const t of json.tools) anota("tools", t);
  return {
    mensajes: json.messages.length,
    porTipo,
    totalBytes: Object.values(porTipo).reduce((s, t) => s + t.bytes, 0),
    context_management: json.context_management !== undefined ? forma(json.context_management) : undefined,
  };
}

/**
 * Cabeceras de salto (RFC 9110 §7.6.1): valen para UNA conexión y no se
 * reenvían. `transfer-encoding` va aquí porque el cuerpo ya se ha leído entero
 * y sale con su content-length.
 */
const SALTO = ["connection", "keep-alive", "proxy-connection", "te", "trailer", "transfer-encoding", "upgrade"];

const clienteFuera = (res) => res.destroyed || res.writableEnded || !res.socket || res.socket.destroyed;

/** Espera a que el cliente vacíe su búfer… o a que se vaya. Nunca se queda colgada. */
function drenado(res) {
  return new Promise((ok) => {
    const fin = () => {
      clearInterval(vigia);
      res.off("drain", fin);
      res.off("close", fin);
      ok();
    };
    // Cinturón: si el 'close' ya se emitió antes de escuchar, lo ve el vigía.
    const vigia = setInterval(() => clienteFuera(res) && fin(), 1000);
    res.on("drain", fin);
    res.on("close", fin);
  });
}

let n = 0;
/** Registros de las peticiones en curso: si paran el proceso, no se pierden. */
const enCurso = new Set();

async function manejar(req, res) {
  const id = ++n;
  const t0 = Date.now();
  const registro = { id, at: new Date().toISOString(), method: req.method };
  enCurso.add(registro);
  let fase = "peticion";
  let ruta = req.url ?? "/";
  let status;
  let esSse = false;
  const eventos = {};
  const usos = [];
  let respuestaBytes = 0;
  let cuerpoRespuesta = [];
  let clienteCerro = false;
  let cola = "";
  // Si el cliente se va ANTES de que el proveedor mande cabeceras, la petición
  // al proveedor se suelta (antes se quedaba abierta hasta el tiempo límite de
  // undici, 300 s, y sin registro). Con la respuesta ya en marcha NO se aborta:
  // se sigue leyendo para grabarla entera, como siempre.
  const aborto = new AbortController();
  // Sin oyente, un 'error' de cualquiera de los dos sockets es una excepción
  // no recogida. El corte en sí lo ve el bucle que esté leyendo.
  req.on("error", () => {});
  res.on("error", () => {});
  res.on("close", () => {
    if (res.writableFinished) return;
    clienteCerro = true;
    if (fase === "conexion-proveedor") aborto.abort();
  });

  try {
    const url = new URL(req.url ?? "/", UPSTREAM);
    ruta = url.pathname;
    registro.path = url.pathname;
    registro.query = url.search || undefined;
    // v2 · correlación de sesión/subagente: el puerto del socket del cliente
    // distingue procesos concurrentes (agente principal vs subagentes) que en
    // v1 se entremezclaban sin nada que los separase salvo el contenido.
    registro.clientPort = req.socket.remotePort;
    registro.requestHeaders = redactar(req.headers);

    fase = "subida-cliente";
    const chunks = [];
    let leidos = 0;
    try {
      for await (const c of req) {
        chunks.push(c);
        leidos += c.length;
      }
    } finally {
      registro.requestBytes = leidos;
    }
    const cuerpo = Buffer.concat(chunks);

    fase = "peticion";
    // El cuerpo completo va aparte (es local y es tuyo); la forma va SIEMPRE.
    let json;
    try {
      json = JSON.parse(cuerpo.toString("utf8"));
      registro.requestShape = forma(json);
      registro.requestBody = json;
      // v2 · metadata del cliente (p.ej. user_id de Claude Code) a mano para
      // correlacionar sin bucear en el cuerpo.
      if (json && typeof json === "object" && json.metadata) registro.requestMeta = json.metadata;
    } catch {
      registro.requestShape = cuerpo.length ? `raw(${cuerpo.length}B)` : "empty";
    }
    // v2 · resumen de bloques por tipo (la cifra clave de S1: ¿cuánto pesan los
    // tool_result?). En su PROPIO try: un cuerpo con messages malformados no
    // puede desdecir el requestShape ya calculado ni tocar el passthrough.
    if (Array.isArray(json?.messages)) {
      try {
        registro.bloques = resumenDeBloques(json);
      } catch {}
    }

    fase = "conexion-proveedor";
    // Passthrough: mismas cabeceras (host aparte), mismo cuerpo, sin tocar nada.
    const h = { ...req.headers };
    delete h.host;
    delete h["content-length"]; // fetch la recalcula; una desincronía rompería el upstream
    // Las cabeceras de SALTO hablan de la conexión cliente→espía, no de la del
    // espía con el proveedor, y no se reenvían. Con «Connection: close»
    // reenviada, undici daba por TERMINADA sin error una respuesta que acababa
    // en RST: un corte se grababa y se entregaba como respuesta completa.
    for (const nombre of String(h.connection ?? "").split(",")) {
      const k = nombre.trim().toLowerCase();
      if (k && k !== "close" && k !== "keep-alive") delete h[k];
    }
    for (const k of SALTO) delete h[k];
    if (clienteCerro) aborto.abort();
    const upstream = await fetch(url, {
      method: req.method,
      headers: h,
      body: ["GET", "HEAD"].includes(req.method ?? "") ? undefined : cuerpo,
      redirect: "manual",
      duplex: "half",
      signal: aborto.signal,
    });

    fase = "respuesta-proveedor";
    status = upstream.status;
    registro.status = upstream.status;
    registro.responseHeaders = redactar(Object.fromEntries(upstream.headers.entries()));

    // Reenvía la respuesta EN STREAMING (crítico para SSE) mientras observa.
    //
    // HALLAZGO F0 nº1: el fetch de Node ya DESCOMPRIME el cuerpo (br/gzip), así
    // que reenviar el `content-encoding` original hace que el cliente intente
    // descomprimir texto plano y muera con BrotliDecompressionError (visto con
    // Claude Code real). Se quitan las cabeceras de transporte; el resto pasa
    // intacto. El gateway de F1 hereda esta misma regla.
    const headRespuesta = Object.fromEntries(upstream.headers.entries());
    delete headRespuesta["content-encoding"];
    delete headRespuesta["content-length"];
    delete headRespuesta["transfer-encoding"];
    res.writeHead(upstream.status, headRespuesta);
    esSse = (upstream.headers.get("content-type") ?? "").includes("text/event-stream");
    let resto = "";

    if (upstream.body) {
      for await (const chunk of upstream.body) {
        respuestaBytes += chunk.length;
        // Si el cliente no lee, se espera a que vacíe antes de leer más del
        // proveedor (antes la respuesta entera se acumulaba en memoria).
        if (!clienteFuera(res) && !res.write(chunk)) await drenado(res);
        if (esSse) {
          const texto = Buffer.from(chunk).toString("utf8");
          cola = (cola + texto).slice(-2048);
          resto += texto;
          let idx;
          while ((idx = resto.indexOf("\n\n")) >= 0) {
            const bloque = resto.slice(0, idx);
            resto = resto.slice(idx + 2);
            const ev = /^event: (.+)$/m.exec(bloque)?.[1];
            if (ev) eventos[ev] = (eventos[ev] ?? 0) + 1;
            const data = /^data: (.+)$/m.exec(bloque)?.[1];
            if (data && (ev === "message_start" || ev === "message_delta")) {
              try {
                const d = JSON.parse(data);
                const usage = d.usage ?? d.message?.usage;
                if (usage) usos.push({ evento: ev, usage });
              } catch {}
            }
          }
        }
        // El cuerpo COMPLETO (también el SSE) se guarda para el arnés de F2
        // (scripts/arnes-pasarela.mjs): sin cuerpos grabados no hay replay.
        // Solo local, con tope parametrizable (BVSALA_ESPIA_MAX_CUERPO).
        if (respuestaBytes <= MAX_CUERPO) cuerpoRespuesta.push(chunk);
        else cuerpoRespuesta = [];
      }
    }
    // Segunda defensa: un SSE de /v1/messages que empezó y se acaba sin
    // `message_stop` ni evento `error` es un turno A MEDIAS aunque el proveedor
    // cerrase sin error (respuesta sin keep-alive que termina en RST: undici la
    // da por buena). Ni se entrega como completa ni se graba como completa.
    if (
      esSse &&
      ruta === "/v1/messages" &&
      status === 200 &&
      eventos.message_start &&
      !eventos.message_stop &&
      !eventos.error &&
      !/event: ?(message_stop|error)\b/.test(cola)
    ) {
      throw new Error("el SSE terminó sin message_stop (el proveedor cerró sin avisar del corte)");
    }
    res.end();

    registro.ms = Date.now() - t0;
    registro.responseBytes = respuestaBytes;
    if (esSse) registro.sse = { eventos, usage: usos };
    // v2 · el cuerpo se guarda también para respuestas NO-SSE (stream:false,
    // count_tokens…): en v1 caían del corpus del arnés, que filtra por
    // responseBodyBase64, y el análisis de S1 no veía su usage.
    if (respuestaBytes <= MAX_CUERPO) {
      registro.responseBodyBase64 = Buffer.concat(cuerpoRespuesta).toString("base64");
      registro.responseStatus = upstream.status;
      if (!esSse) {
        try {
          registro.responseShape = forma(JSON.parse(Buffer.concat(cuerpoRespuesta).toString("utf8")));
        } catch {}
      }
    } else {
      registro.responseBodyOmitted = `supera BVSALA_ESPIA_MAX_CUERPO (${MAX_CUERPO} B); el registro no es replayable`;
    }
    // El cliente se fue antes del final: la respuesta del proveedor se ha
    // grabado entera igualmente (como siempre), pero el registro lo dice.
    if (clienteCerro) registro.clienteCerro = true;
    log(
      `[espia] #${id} ${req.method} ${url.pathname} → ${upstream.status} (${registro.ms}ms, ${respuestaBytes}B${esSse ? `, SSE: ${Object.entries(eventos).map(([k, v]) => `${k}×${v}`).join(" ")}` : ""})`,
    );
  } catch (err) {
    // UN CORTE YA NO TUMBA EL PROCESO (mismo patrón que gateway/servidor.ts).
    // Antes, un reset del proveedor a mitad de respuesta —o del cliente a
    // mitad de la subida— salía del manejador async como rechazo no manejado y
    // Node cerraba el espía entero, con todas las sesiones que pasaban por él.
    const clienteSeFue = fase === "conexion-proveedor" && aborto.signal.aborted;
    registro.ms = Date.now() - t0;
    registro.error = clienteSeFue ? "el cliente se fue antes de que el proveedor contestara" : describe(err);
    if (clienteCerro) registro.clienteCerro = true;
    // Lo visto hasta el corte va bajo `corte`, NO en `sse`/`responseBodyBase64`:
    // el arnés y el análisis leen esos dos campos como una respuesta completa,
    // y un SSE sin su final contaría como turno medido con el consumo a medias.
    registro.corte = {
      fase,
      cabecerasEnviadas: res.headersSent,
      responseBytes: fase === "respuesta-proveedor" ? respuestaBytes : undefined,
      sse: esSse ? { eventos, usage: usos } : undefined,
      responseBodyParcialBase64:
        fase === "respuesta-proveedor" && respuestaBytes > 0 && respuestaBytes <= MAX_CUERPO
          ? Buffer.concat(cuerpoRespuesta).toString("base64")
          : undefined,
    };
    try {
      if (res.headersSent) {
        // Con las cabeceras ya enviadas, el cliente tiene que VER el corte como
        // lo vería sin el espía. `res.end()` cerraría el cuerpo «chunked»
        // limpiamente y una respuesta truncada llegaría como completa.
        res.destroy();
      } else if (!res.destroyed) {
        res.writeHead(502, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            error: fase === "subida-cliente" ? "espia: request aborted" : "espia: upstream unreachable",
            detail: registro.error,
          }),
        );
      }
    } catch {
      res.destroy();
    }
    aviso(
      clienteSeFue
        ? `[espia] #${id} ${req.method} ${ruta} → ${registro.error}: petición al proveedor soltada (sigo vivo)`
        : fase === "conexion-proveedor"
        ? `[espia] #${id} ${req.method} ${ruta} → upstream inalcanzable: ${registro.error}`
        : `[espia] #${id} ${req.method} ${ruta} → CORTE en ${fase}${status ? ` tras ${status}, ${respuestaBytes}B` : ""}: ${registro.error} (sigo vivo)`,
    );
  } finally {
    // (si `parar` ya lo grabó como cortado, no se graba dos veces)
    if (enCurso.delete(registro)) grabar(registro);
  }
}

const server = createServer((req, res) => {
  // `manejar` recoge sus propios errores; este catch es el cinturón.
  manejar(req, res).catch((err) => {
    aviso(`[espia] error fuera del manejador (sigo vivo): ${err?.stack ?? err}`);
    try {
      res.destroy();
    } catch {}
  });
});

// Un cliente que manda basura que no es HTTP: se cierra ese socket y ya.
server.on("clientError", (_err, socket) => {
  try {
    if (socket.writable) socket.end("HTTP/1.1 400 Bad Request\r\nconnection: close\r\n\r\n");
    else socket.destroy();
  } catch {}
});

// Sin timeout de keep-alive: con el defecto (5 s) cada pausa humana cerraba la
// conexión y undici reconectaba con OTRO puerto efímero — el clientPort dejaba
// de correlacionar turnos de una misma conversación (hallazgo de la revisión
// de S1). Es un proxy local de grabación: mantener sockets vivos no cuesta.
server.keepAliveTimeout = 0;

// No conseguir el puerto SÍ es motivo para salir (un espía que no escucha no
// sirve de nada)… salvo bajo el LaunchAgent, que espera a que quede libre: con
// KeepAlive, salir sería un rearranque cada pocos segundos mientras viva el
// espía suelto que lo ocupa.
const ESPERA_PUERTO = process.env.BVSALA_ESPIA_ESPERA_PUERTO === "1";
let avisadoOcupado = false;
server.on("error", (err) => {
  if (err?.code === "EADDRINUSE" && ESPERA_PUERTO && !server.listening) {
    if (!avisadoOcupado) {
      avisadoOcupado = true;
      aviso(`[espia] ${new Date().toISOString()} el puerto ${PUERTO} está ocupado (¿otro espía?); espero a que quede libre`);
    }
    setTimeout(escuchar, 3000);
    return;
  }
  if (!server.listening) {
    aviso(`[espia] no puedo escuchar en 127.0.0.1:${PUERTO}: ${describe(err)}`);
    process.exit(1);
  }
  aviso(`[espia] error del servidor (sigo vivo): ${describe(err)}`);
});

function escuchar() {
  server.listen(PUERTO, "127.0.0.1");
}

server.on("listening", () => {
  // Se abre al empezar a escuchar: un espía que no consigue el puerto no deja
  // una captura vacía. Si NO se puede abrir, no se sale: el passthrough no
  // depende de que la grabación funcione (salir aquí, bajo launchd, era un
  // rearranque cada 10 s y un `claude` que no abría). Se dice y se reintenta.
  log(`[espia] ${new Date().toISOString()} escuchando en http://127.0.0.1:${PUERTO} → ${UPSTREAM} (pid ${process.pid})`);
  try {
    cerrarPermisos();
    abrirCaptura();
    log(`[espia] captura: ${fichero}`);
  } catch (err) {
    cerrarCaptura();
    ultimoIntento = Date.now();
    motivoFallo = `no puedo abrir la captura en ${DIR}: ${describe(err)}`;
    aviso(`[espia] ${new Date().toISOString()} SIN CAPTURA: ${motivoFallo}. Reenvío igual, SIN GRABAR, y reintento con cada petición (cada ${REINTENTO_MS / 1000} s como mucho)`);
  }
  log(`[espia] prueba:  ANTHROPIC_BASE_URL=http://127.0.0.1:${PUERTO} claude -p "Responde solo OK"`);
});

// Parada ordenada (launchd manda SIGTERM): lo que estaba en curso queda en la
// captura como cortado antes de salir.
let parando = false;
function parar(senal) {
  if (parando) return;
  parando = true;
  log(`[espia] ${new Date().toISOString()} ${senal}: paro (${enCurso.size} peticiones en curso${perdidosTotal ? `; ${perdidosTotal} registros sin grabar desde el arranque` : ""})`);
  for (const registro of enCurso) {
    registro.error = `espía detenido (${senal}) con la petición en curso`;
    registro.corte = { fase: "parada" };
    grabar(registro);
  }
  enCurso.clear();
  // La captura se escribe en síncrono: no hay nada pendiente que vaciar.
  cerrarCaptura();
  process.exit(0);
}
process.on("SIGTERM", () => parar("SIGTERM"));
process.on("SIGINT", () => parar("SIGINT"));

escuchar();
