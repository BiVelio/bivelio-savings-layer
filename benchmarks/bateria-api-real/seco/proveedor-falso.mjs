// PROVEEDOR FALSO para el ensayo en seco de la batería. Uso: node proveedor-falso.mjs <puerto>
//
// Habla lo justo de la API de Mensajes de Anthropic (JSON y SSE) y devuelve un
// `usage` FALSO pero coherente (con caché de prefijo simulada), para que el arnés,
// el tope de gasto y el informe se puedan probar sin gastar. Nunca escribe una
// credencial: de cada petición guarda solo si traía una y su sha256, en memoria,
// y lo enseña en GET /_falso/estado para que la prueba de fugas pueda demostrar
// que la clave inyectada llegó de verdad hasta aquí.
import { createHash } from "node:crypto";
import { createServer } from "node:http";

const puerto = Number(process.argv[2] ?? 19500);
let n = 0;
const huellas = {};
let sinCredencial = 0;
const prefijosVistos = new Set();
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const sha = (s) => createHash("sha256").update(s).digest("hex");
const ev = (res, tipo, data) => res.write(`event: ${tipo}\ndata: ${JSON.stringify({ type: tipo, ...data })}\n\n`);

function usoFalso(cuerpoTexto, cuerpo) {
  const total = Math.max(8, Math.round(cuerpoTexto.length / 4));
  const salida = Math.min(Number(cuerpo.max_tokens ?? 64), 40);
  if (!cuerpoTexto.includes('"cache_control"')) {
    return { input_tokens: total, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, output_tokens: salida };
  }
  // El «prefijo» es system + tools + el primer mensaje: lo que un cliente marca para caché.
  // Sin las marcas `cache_control`: si cambiar el TTL de una marca rompe o no la caché del
  // proveedor REAL es justo lo que este falso no sabe, así que aquí no influye.
  const sinMarcas = JSON.stringify([cuerpo.model, cuerpo.system ?? null, cuerpo.tools ?? null, cuerpo.messages?.[0] ?? null]).replace(/,?"cache_control":\{[^}]*\}/g, "");
  const prefijo = sha(sinMarcas);
  const cacheable = Math.round(total * 0.9);
  const resto = total - cacheable;
  if (prefijosVistos.has(prefijo)) {
    return { input_tokens: resto, cache_creation_input_tokens: 0, cache_read_input_tokens: cacheable, output_tokens: salida };
  }
  prefijosVistos.add(prefijo);
  const de1h = cuerpoTexto.includes('"ttl":"1h"');
  return {
    input_tokens: resto,
    cache_creation_input_tokens: cacheable,
    cache_read_input_tokens: 0,
    output_tokens: salida,
    cache_creation: { ephemeral_5m_input_tokens: de1h ? 0 : cacheable, ephemeral_1h_input_tokens: de1h ? cacheable : 0 },
  };
}

const server = createServer(async (req, res) => {
  const trozos = [];
  for await (const c of req) trozos.push(c);
  const texto = Buffer.concat(trozos).toString("utf8");
  res.on("error", () => {});
  const url = new URL(req.url, "http://x");
  if (url.pathname === "/_falso/estado") {
    res.writeHead(200, { "content-type": "application/json" });
    return res.end(JSON.stringify({ peticiones: n, sinCredencial, huellasDeCredencial: huellas }));
  }
  const cred = req.headers["x-api-key"] ?? (req.headers.authorization ?? "").replace(/^Bearer\s+/i, "");
  if (cred) huellas[sha(String(cred))] = (huellas[sha(String(cred))] ?? 0) + 1;
  else sinCredencial++;
  if (req.method === "GET" && url.pathname.startsWith("/v1/models")) {
    res.writeHead(200, { "content-type": "application/json" });
    return res.end(JSON.stringify({ data: [{ id: "claude-falso", type: "model" }], has_more: false }));
  }
  if (req.method !== "POST" || !url.pathname.startsWith("/v1/messages")) {
    res.writeHead(404, { "content-type": "application/json" });
    return res.end('{"type":"error","error":{"type":"not_found_error","message":"falso"}}');
  }
  n++;
  let cuerpo = {};
  try {
    cuerpo = JSON.parse(texto);
  } catch {
    res.writeHead(400, { "content-type": "application/json" });
    return res.end('{"type":"error","error":{"type":"invalid_request_error","message":"falso: cuerpo ilegible"}}');
  }
  console.log(`[falso] #${n} POST ${url.pathname} ${cuerpo.model} ${cuerpo.stream ? "stream" : "json"} (${cred ? "con credencial" : "sin credencial"})`);
  const uso = usoFalso(texto, cuerpo);
  const id = `msg_falso_${process.pid}_${n}`;
  const duracion = Math.min(Number(req.headers["x-falso-duracion-ms"] ?? 0) || 0, 3_600_000);
  const base = { id, type: "message", role: "assistant", model: cuerpo.model };
  if (!cuerpo.stream) {
    if (duracion) await dormir(duracion);
    res.writeHead(200, { "content-type": "application/json", "request-id": `req_falso_${n}` });
    return res.end(JSON.stringify({ ...base, content: [{ type: "text", text: "Respuesta del proveedor falso. #### 42" }], stop_reason: "end_turn", stop_sequence: null, usage: uso }));
  }
  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", "request-id": `req_falso_${n}` });
  ev(res, "message_start", { message: { ...base, content: [], stop_reason: null, stop_sequence: null, usage: { ...uso, output_tokens: 1 } } });
  ev(res, "content_block_start", { index: 0, content_block: { type: "text", text: "" } });
  const pasos = Math.max(4, Math.round(duracion / 250));
  for (let i = 0; i < pasos; i++) {
    if (res.destroyed) return;
    ev(res, "content_block_delta", { index: 0, delta: { type: "text_delta", text: `trozo${i} ` } });
    if (i % 8 === 7) ev(res, "ping", {});
    await dormir(duracion ? duracion / pasos : 5);
  }
  ev(res, "content_block_stop", { index: 0 });
  ev(res, "message_delta", { delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: uso.output_tokens } });
  ev(res, "message_stop", {});
  res.end();
});
server.keepAliveTimeout = 0;
server.listen(puerto, "127.0.0.1", () => console.log(`[falso] escuchando en 127.0.0.1:${puerto} pid=${process.pid}`));
