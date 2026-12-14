// EL SDK DE TYPESCRIPT TAL COMO LO INSTALA UN CLIENTE: el paquete publicado
// (@bivelio/savings-layer/anthropic-sdk) como middleware del SDK oficial de
// Anthropic, con llamadas repetidas. Dos brazos con las MISMAS peticiones:
// «directo» (SDK oficial solo) y «capa» (con el middleware). 30 % de repeticiones
// exactas, como el diseño del GSM8K publicado, pero pequeño (BATERIA_LLAMADAS).
// Entorno: ANTHROPIC_API_KEY, BATERIA_BASE_URL (ausente = api.anthropic.com),
// BATERIA_MODELO, BATERIA_SDK_ANTHROPIC, BATERIA_ADAPTADOR (ruta del adaptador publicado).
import { randomBytes } from "node:crypto";
import { pathToFileURL } from "node:url";

import { apuntar, corto, env, salir, sdkAnthropic, usoMinimo } from "./comun.mjs";

const Anthropic = await sdkAnthropic();
const { anthropicSavings } = await import(pathToFileURL(env("BATERIA_ADAPTADOR")).href);
const modelo = env("BATERIA_MODELO", "claude-haiku-5-5");
const n = Number(env("BATERIA_LLAMADAS", "20"));
const baseURL = env("BATERIA_BASE_URL");
const marca = randomBytes(4).toString("hex");

// El flujo: 70 % de preguntas únicas y 30 % de repeticiones EXACTAS de una anterior.
const unicas = Math.round(n * 0.7);
const flujo = [];
for (let i = 0; i < unicas; i++) flujo.push(`[${marca}] In one short sentence: what is ${i + 3} times ${i + 7}?`);
for (let i = 0; flujo.length < n; i++) flujo.push(flujo[(i * 2) % unicas]);

const informes = [];
const capa = anthropicSavings({ silenceWarnings: true, onReport: (r) => informes.push(r) });
const errores = [];

async function brazo(nombre, conCapa) {
  const cliente = new Anthropic({ ...(baseURL ? { baseURL } : {}), maxRetries: 1, timeout: 120_000, ...(conCapa ? { middleware: [capa.middleware] } : {}) });
  const llamadas = [];
  for (let i = 0; i < flujo.length; i++) {
    const antes = informes.length;
    const t0 = Date.now();
    try {
      const m = await cliente.messages.create({ model: modelo, max_tokens: 80, messages: [{ role: "user", content: flujo[i] }] });
      const inf = conCapa && informes.length > antes ? informes.at(-1) : null;
      const evitada = (inf?.calls?.avoidedLlm ?? 0) > 0;
      // Solo cuenta como gasto lo que de verdad llamó al proveedor.
      const parar = evitada ? false : apuntar(m.usage);
      llamadas.push({
        i, repetida: i >= unicas, ok: true, ms: Date.now() - t0, respuestaId: m.id, evitada, uso: usoMinimo(m.usage),
        ...(inf ? { informe: { calls: inf.calls, cost: inf.cost } } : {}),
      });
      if (parar) break;
    } catch (e) {
      errores.push(`${nombre} #${i}: ${corto(e)}`);
      llamadas.push({ i, repetida: i >= unicas, ok: false, ms: Date.now() - t0 });
    }
  }
  return llamadas;
}

const directo = await brazo("directo", false);
const conCapa = await brazo("capa", true);
try {
  capa.close();
} catch {
  /* nada */
}
salir({ modelo, peticionesPorBrazo: flujo.length, unicas, repetidas: flujo.length - unicas, directo, capa: conCapa, errores });
