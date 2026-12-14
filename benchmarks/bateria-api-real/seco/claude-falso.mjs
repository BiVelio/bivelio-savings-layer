#!/usr/bin/env node
// «claude» DE MENTIRA para el ensayo en seco. Imita lo que el arnés usa de Claude
// Code en modo `-p --output-format stream-json`: lee ANTHROPIC_API_KEY y
// ANTHROPIC_BASE_URL del entorno, hace peticiones en stream a /v1/messages y
// escribe las líneas `system/init`, `assistant` y `result` (con total_cost_usd
// calculado del usage FALSO). No es Claude Code y no mide nada real.
const args = process.argv.slice(2);
const de = (f) => (args.includes(f) ? args[args.indexOf(f) + 1] : undefined);
const prompt = de("-p") ?? "";
const modelo = de("--model") ?? "claude-opus-5-5";
const clave = process.env.ANTHROPIC_API_KEY;
// «En directo», el Claude Code real va a api.anthropic.com; el falso, al proveedor falso.
const base = process.env.ANTHROPIC_BASE_URL ?? process.env.BATERIA_SECO_PROVEEDOR;
const extra = Object.fromEntries(
  (process.env.ANTHROPIC_CUSTOM_HEADERS ?? "").split("\n").filter(Boolean).map((l) => [l.slice(0, l.indexOf(":")).trim(), l.slice(l.indexOf(":") + 1).trim()]),
);
const PRECIOS = { opus: [0.004, 0.02, 0.0002], "fable-5-2": [0.008, 0.04, 0.0002], "fable-5-1": [0.01, 0.05, 0.00025], fable: [0.01, 0.05, 0.001], sonnet: [0.002, 0.01, 0.0001], haiku: [0.0001, 0.0005, 0.00001] };
const precio = PRECIOS[Object.keys(PRECIOS).find((k) => modelo.includes(k)) ?? "opus"];
const escribir = (o) => process.stdout.write(JSON.stringify(o) + "\n");
const sesion = `sesion-falsa-${process.pid}`;
escribir({ type: "system", subtype: "init", session_id: sesion, model: modelo, apiKeySource: clave ? "ANTHROPIC_API_KEY" : "none", claude_code_version: "falso-0.0.0" });

if (process.env.BATERIA_SECO_FUGA === "1" && clave) {
  // Un hijo que se porta MAL a propósito: la prueba de fugas comprueba que el
  // filtro del arnés borra esto antes de que llegue a un log o a la pantalla.
  process.stderr.write(`[claude-falso] depuración indiscreta: x-api-key: ${clave}\n`);
  process.stderr.write(`[claude-falso] {"headers":{"authorization":"Bearer ${clave}"}} y suelta ${clave}\n`);
}

// Cada sesión con su propio prefijo: empieza en frío, como una sesión nueva de verdad.
const sistema = [{ type: "text", text: `Sesión ${process.pid}-${Date.now()}. ` + "Eres un asistente de programación de mentira. ".repeat(400), cache_control: { type: "ephemeral", ttl: "1h" } }];
const total = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
let coste = 0;
let turnos = 0;
async function pedir(mensajes, duracionMs = 0) {
  const r = await fetch(`${base}/v1/messages`, {
    method: "POST",
    headers: { "content-type": "application/json", "anthropic-version": "2023-06-01", "x-api-key": clave ?? "", ...(duracionMs ? { "x-falso-duracion-ms": String(duracionMs) } : {}), ...extra },
    body: JSON.stringify({ model: modelo, max_tokens: 64, stream: true, system: sistema, messages: mensajes }),
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const texto = await r.text();
  if (!texto.includes("event: message_stop")) throw new Error("stream cortado antes de message_stop");
  const inicio = JSON.parse(texto.match(/event: message_start\ndata: (.+)/)[1]).message;
  const fin = JSON.parse(texto.match(/event: message_delta\ndata: (.+)/)[1]).usage;
  const u = { ...inicio.usage, output_tokens: fin.output_tokens };
  for (const k of Object.keys(total)) total[k] += u[k] ?? 0;
  const de1h = u.cache_creation?.ephemeral_1h_input_tokens ?? 0;
  coste += ((u.input_tokens * precio[0] + u.output_tokens * precio[1] + (u.cache_read_input_tokens ?? 0) * precio[2] + ((u.cache_creation_input_tokens ?? 0) - de1h) * precio[0] * 1.25 + de1h * precio[0] * 2)) / 1000;
  turnos++;
  escribir({ type: "assistant", session_id: sesion, message: { id: inicio.id, model: modelo, role: "assistant", content: [{ type: "text", text: "ok" }], usage: u } });
}
try {
  if (!base) throw new Error("sin ANTHROPIC_BASE_URL ni BATERIA_SECO_PROVEEDOR");
  const m = [{ role: "user", content: prompt }];
  if (/subagents/i.test(prompt)) {
    await pedir(m);
    await Promise.all([1, 2, 3].map((i) => pedir([{ role: "user", content: `subagente ${i}: ${prompt}` }])));
    await pedir([...m, { role: "assistant", content: "hecho" }, { role: "user", content: "resume" }]);
  } else if (/roughly 1500 words|12 modules/i.test(prompt)) {
    await pedir(m, Number(process.env.BATERIA_SECO_LARGA_MS ?? 3000));
  } else {
    await pedir(m);
    await pedir([...m, { role: "assistant", content: "paso 1" }, { role: "user", content: "resultado de la herramienta" }]);
    await pedir([...m, { role: "assistant", content: "paso 1" }, { role: "user", content: "resultado de la herramienta" }, { role: "assistant", content: "paso 2" }, { role: "user", content: "otro resultado" }]);
  }
  escribir({ type: "result", subtype: "success", is_error: false, session_id: sesion, result: "PASS (falso)", num_turns: turnos, duration_ms: 1, total_cost_usd: coste, usage: total, modelUsage: { [modelo]: { costUSD: coste } } });
} catch (e) {
  escribir({ type: "result", subtype: "error_during_execution", is_error: true, session_id: sesion, result: `fallo del claude falso: ${String(e.message).slice(0, 200)}`, num_turns: turnos, total_cost_usd: coste, usage: total });
  process.exit(1);
}
