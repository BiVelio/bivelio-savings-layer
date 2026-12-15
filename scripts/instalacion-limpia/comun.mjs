// Piezas comunes de la prueba de instalación limpia (ver instalacion-windows.yml).
//
// EL RESULTADO SALE COMO ANOTACIÓN (`::notice` / `::error`), no solo en el log:
// así el veredicto de cada paso se lee en la página del run sin abrir los logs.
import { spawn } from "node:child_process";
import { createServer } from "node:http";

const enUnaLinea = (texto) => String(texto).replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
// En el TÍTULO, el runner corta además por las comas y los dos puntos.
const enTitulo = (texto) => enUnaLinea(texto).replace(/:/g, "%3A").replace(/,/g, "%2C");

export async function probar(titulo, fn) {
  try {
    console.log(`::notice title=${enTitulo(titulo)}::${enUnaLinea((await fn()) ?? "bien")}`);
  } catch (err) {
    console.log(`::error title=${enTitulo(titulo)}::${enUnaLinea(String(err?.stack ?? err).slice(0, 3000))}`);
    process.exitCode = 1;
  }
}

/**
 * Ejecuta una orden y devuelve { codigo, salida } (stdout y stderr juntos). Si no
 * termina a tiempo, falla CON lo que llevara dicho: un cuelgue que solo mata el
 * límite del trabajo no deja ninguna pista.
 *
 * Con texto, pasa por el intérprete (en Windows `npx` es npx.cmd: es lo que
 * teclea la gente). Con una lista, se lanza el ejecutable tal cual.
 */
export function ejecutar(orden, { segundos = 90, env = process.env } = {}) {
  return new Promise((ok, mal) => {
    const hijo = Array.isArray(orden) ? spawn(orden[0], orden.slice(1), { env }) : spawn(orden, { shell: true, env });
    let salida = "";
    hijo.stdout.on("data", (d) => (salida += d));
    hijo.stderr.on("data", (d) => (salida += d));
    const reloj = setTimeout(() => {
      mal(new Error(`${orden} no terminó en ${segundos} s. Lo último que dijo:\n${salida.slice(-2500)}`));
      pararArbol(hijo.pid);
    }, segundos * 1000);
    hijo.on("error", mal);
    hijo.on("close", (codigo) => (clearTimeout(reloj), ok({ codigo, salida })));
  });
}

/** Con `shell: true` el proceso directo es el intérprete: en Windows hay que parar el árbol. */
export function pararArbol(pid) {
  if (process.platform === "win32") spawn("taskkill", ["/pid", String(pid), "/T", "/F"]);
  else process.kill(pid, "SIGTERM");
}

const USO_OPENAI = { prompt_tokens: 12, completion_tokens: 3, total_tokens: 15 };
const USO_ANTHROPIC = { input_tokens: 12, output_tokens: 3, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };

/**
 * Un proveedor FALSO en 127.0.0.1 con los dos protocolos (Chat Completions y
 * Messages), con y sin streaming. Ni claves ni gasto: lo único que se prueba es
 * que el paquete publicado se instala, arranca y mide en esta máquina.
 */
export function arrancarProveedor(puerto = 0) {
  const cuenta = { openai: 0, anthropic: 0 };
  const servidor = createServer((req, res) => {
    let cuerpo = "";
    req.on("data", (trozo) => (cuerpo += trozo));
    req.on("end", () => {
      const pide = cuerpo ? JSON.parse(cuerpo) : {};
      const json = (valor) => res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(valor));
      const sse = () => res.writeHead(200, { "content-type": "text/event-stream" });
      if (req.method === "POST" && req.url.startsWith("/v1/chat/completions")) {
        cuenta.openai += 1;
        const base = { id: `c${cuenta.openai}`, created: 1, model: pide.model };
        if (!pide.stream) {
          const choices = [{ index: 0, message: { role: "assistant", content: "hola" }, finish_reason: "stop" }];
          return json({ ...base, object: "chat.completion", choices, usage: USO_OPENAI });
        }
        sse();
        const trozo = (extra) => res.write(`data: ${JSON.stringify({ ...base, object: "chat.completion.chunk", ...extra })}\n\n`);
        trozo({ choices: [{ index: 0, delta: { content: "ho" }, finish_reason: null }] });
        trozo({ choices: [{ index: 0, delta: { content: "la" }, finish_reason: null }] });
        trozo({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] });
        if (pide.stream_options?.include_usage) trozo({ choices: [], usage: USO_OPENAI });
        return res.end("data: [DONE]\n\n");
      }
      if (req.method === "POST" && req.url.startsWith("/v1/messages")) {
        cuenta.anthropic += 1;
        const mensaje = { id: `m${cuenta.anthropic}`, type: "message", role: "assistant", model: pide.model, stop_sequence: null };
        if (!pide.stream) {
          return json({ ...mensaje, content: [{ type: "text", text: "hola" }], stop_reason: "end_turn", usage: USO_ANTHROPIC });
        }
        sse();
        const evento = (type, datos) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...datos })}\n\n`);
        evento("message_start", { message: { ...mensaje, content: [], stop_reason: null, usage: { ...USO_ANTHROPIC, output_tokens: 1 } } });
        evento("content_block_start", { index: 0, content_block: { type: "text", text: "" } });
        evento("content_block_delta", { index: 0, delta: { type: "text_delta", text: "hola" } });
        evento("content_block_stop", { index: 0 });
        evento("message_delta", { delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 3 } });
        evento("message_stop", {});
        return res.end();
      }
      return res.writeHead(404).end("{}");
    });
  });
  return new Promise((resolve, reject) => {
    servidor.once("error", reject);
    servidor.listen(puerto, "127.0.0.1", () => {
      const cerrar = () => (servidor.closeAllConnections(), servidor.close());
      resolve({ url: `http://127.0.0.1:${servidor.address().port}`, cuenta, cerrar });
    });
  });
}
