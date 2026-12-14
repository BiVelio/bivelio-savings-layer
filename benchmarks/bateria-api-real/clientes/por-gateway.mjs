// Clientes del SDK oficial de Anthropic que hablan A TRAVÉS del gateway (o en
// directo, si BATERIA_BASE_URL apunta al proveedor). Uso:
//   node por-gateway.mjs ttl | coalescencia | aguante
// Entorno: ANTHROPIC_API_KEY (la clave; solo aquí), BATERIA_BASE_URL, BATERIA_MODELO,
// BATERIA_SDK_ANTHROPIC, BATERIA_PRECIO, BATERIA_TECHO_USD y los propios de cada modo.
import { randomBytes } from "node:crypto";

import { apuntar, corto, dormir, env, salir, sdkAnthropic, usoMinimo } from "./comun.mjs";

const modo = process.argv[2];
const Anthropic = await sdkAnthropic();
const modelo = env("BATERIA_MODELO", "claude-haiku-4-5");
const duracionFalsa = env("BATERIA_SECO_DURACION_MS");
const cliente = new Anthropic({
  baseURL: env("BATERIA_BASE_URL"),
  maxRetries: 0,
  timeout: 15 * 60_000,
  // x-bvsala-report pide al gateway el recibo de cada petición; hacia el proveedor no viaja.
  defaultHeaders: { "x-bvsala-report": "1", ...(duracionFalsa ? { "x-falso-duracion-ms": duracionFalsa } : {}) },
});
const errores = [];
const peticiones = [];

/** Una petición sin stream; devuelve el mensaje y apunta su id de recibo. */
async function pedir(cuerpo, etiqueta) {
  const t0 = Date.now();
  try {
    const { data, response } = await cliente.messages.create(cuerpo).withResponse();
    const parar = apuntar(data.usage);
    peticiones.push({ etiqueta, ok: true, ms: Date.now() - t0, respuestaId: data.id, reciboId: response.headers.get("x-bvsala-request-id"), uso: usoMinimo(data.usage) });
    return { data, parar };
  } catch (e) {
    errores.push(`${etiqueta}: ${corto(e)}`);
    peticiones.push({ etiqueta, ok: false, ms: Date.now() - t0 });
    return { data: null, parar: false };
  }
}

if (modo === "ttl") {
  // La palanca de TTL (1 h → 5 min) actúa sobre escrituras de caché de 1 h con clave
  // de API. Tres turnos de una conversación con un system grande marcado a 1 h, y
  // una pausa opcional antes del último (más de 5 min = la entrada de 5 min caduca).
  const pausaMs = Number(env("BATERIA_PAUSA_MS", "0"));
  const marca = randomBytes(6).toString("hex"); // prefijo único: las cachés de dos brazos no se mezclan
  const parrafo = "The billing assistant answers in one sentence, cites the policy number, never invents a figure and escalates refunds above the limit. ";
  const system = [{ type: "text", text: `Run ${marca}. ` + parrafo.repeat(Number(env("BATERIA_TTL_REPETICIONES", "230"))), cache_control: { type: "ephemeral", ttl: "1h" } }];
  const mensajes = [];
  const preguntas = ["Can I change plan mid-month?", "And if I downgrade?", "Is the unused part refunded?"];
  for (let i = 0; i < preguntas.length; i++) {
    if (i === preguntas.length - 1 && pausaMs > 0) await dormir(pausaMs);
    mensajes.push({ role: "user", content: preguntas[i] });
    const { data, parar } = await pedir({ model: modelo, max_tokens: 80, system, messages: mensajes }, `turno-${i + 1}`);
    if (!data || parar) break;
    mensajes.push({ role: "assistant", content: data.content.filter((b) => b.type === "text").map((b) => b.text).join("") || "ok" });
  }
  salir({ modo, modelo, pausaMs, peticiones, errores });
}

if (modo === "coalescencia") {
  // N peticiones IDÉNTICAS a la vez. Con BVSALA_GATEWAY_COALESCE=1 el gateway debe
  // hacer una sola llamada al proveedor; sin ella, N.
  const n = Number(env("BATERIA_GEMELAS", "5"));
  const cuerpo = { model: modelo, max_tokens: 60, messages: [{ role: "user", content: `Reply with the single word OK. (${randomBytes(4).toString("hex")})` }] };
  await Promise.all(Array.from({ length: n }, (_, i) => pedir(cuerpo, `gemela-${i + 1}`)));
  const ids = new Set(peticiones.filter((p) => p.ok).map((p) => p.respuestaId));
  salir({ modo, modelo, gemelas: n, respuestasDistintas: ids.size, peticiones, errores });
}

if (modo === "aguante") {
  // Una sesión larga: una petición en stream cada intervalo durante D minutos, en
  // una misma conversación que crece. Cuenta cuántas acaban enteras.
  const minutos = Number(env("BATERIA_AGUANTE_MIN", "60"));
  const cadaMs = Number(env("BATERIA_AGUANTE_CADA_MS", "60000"));
  const fin = Date.now() + minutos * 60_000;
  let enteras = 0;
  let cortadas = 0;
  let i = 0;
  const mensajes = [];
  while (Date.now() < fin) {
    i++;
    mensajes.push({ role: "user", content: `Step ${i}: give me one short sentence about the number ${i}.` });
    const t0 = Date.now();
    try {
      const final = await cliente.messages.stream({ model: modelo, max_tokens: 60, messages: mensajes.slice(-12) }).finalMessage();
      enteras++;
      mensajes.push({ role: "assistant", content: final.content.filter((b) => b.type === "text").map((b) => b.text).join("") || "ok" });
      peticiones.push({ etiqueta: `paso-${i}`, ok: true, ms: Date.now() - t0, respuestaId: final.id, uso: usoMinimo(final.usage) });
      if (apuntar(final.usage)) break;
    } catch (e) {
      cortadas++;
      mensajes.pop();
      errores.push(`paso-${i}: ${corto(e)}`);
      peticiones.push({ etiqueta: `paso-${i}`, ok: false, ms: Date.now() - t0 });
    }
    const queda = fin - Date.now();
    if (queda <= 0) break;
    await dormir(Math.min(cadaMs, queda));
  }
  salir({ modo, modelo, minutos, enteras, cortadas, peticiones: peticiones.slice(-200), errores: errores.slice(0, 20) });
}

errores.push(`modo desconocido: ${modo}`);
salir({ modo, peticiones, errores });
