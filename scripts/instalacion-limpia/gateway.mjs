// El gateway recién instalado, arrancado con `npx bvsala gateway`, con los SDK
// oficiales de OpenAI y Anthropic por delante, en Node y (si se pasa el
// ejecutable: `node gateway.mjs python`) en Python.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";

import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { arrancarProveedor, probar } from "./comun.mjs";

const PUERTO = 18402;
const GATEWAY = `http://127.0.0.1:${PUERTO}`;
const EN_WINDOWS = process.platform === "win32";
const CHAT = { model: "gpt-4o-mini", messages: [{ role: "user", content: "Hi" }] };
const MENSAJE = { model: "claude-opus-5-5", max_tokens: 64, messages: [{ role: "user", content: "Hi" }] };

const proveedor = await arrancarProveedor();
// `shell: true` porque en Windows `npx` es npx.cmd: es lo que teclea la gente.
const gateway = spawn(`npx --no-install bvsala gateway --upstream ${proveedor.url} --port ${PUERTO}`, {
  shell: true,
  detached: !EN_WINDOWS,
});
let registro = "";
gateway.stdout.on("data", (d) => (registro += d));
gateway.stderr.on("data", (d) => (registro += d));

async function listo() {
  for (let i = 0; i < 60; i++) {
    const r = await fetch(`${GATEWAY}/_bvsala/v1/status`).catch(() => null);
    if (r?.status === 200) return;
    await new Promise((ok) => setTimeout(ok, 500));
  }
  throw new Error(`el gateway no contestó en 30 s. Lo que dijo:\n${registro}`);
}

/** Lo que el gateway anotó de esa petición: tiene que haberla MEDIDO, y al precio de lista. */
async function costeDe(response) {
  const id = response.headers.get("x-bvsala-request-id");
  const informe = await (await fetch(`${GATEWAY}/_bvsala/v1/reports/${id}?wait_ms=5000`)).json();
  assert.equal(informe.status, "metered", JSON.stringify(informe));
  return informe.report.cost.actual;
}
const casi = (real, esperado) => assert.ok(Math.abs(real - esperado) < 1e-9, `coste ${real}, se esperaba ${esperado}`);

try {
  await probar("El gateway arranca", async () => {
    await listo();
    return registro.split(/\r?\n/)[0];
  });
  // Sin gateway no hay nada más que probar: un solo error, el de verdad.
  if (!process.exitCode) {
    const opciones = { apiKey: "prueba", maxRetries: 0, defaultHeaders: { "x-bvsala-report": "1" } };
    const openai = new OpenAI({ ...opciones, baseURL: `${GATEWAY}/v1` });
    const anthropic = new Anthropic({ ...opciones, baseURL: GATEWAY });

    await probar("SDK de OpenAI por el gateway", async () => {
      const { data, response } = await openai.chat.completions.create(CHAT).withResponse();
      assert.equal(data.choices[0].message.content, "hola");
      casi(await costeDe(response), 12 * 0.15e-6 + 3 * 0.6e-6);
      let texto = "";
      const stream = await openai.chat.completions.create({ ...CHAT, stream: true, stream_options: { include_usage: true } });
      for await (const c of stream) texto += c.choices[0]?.delta.content ?? "";
      assert.equal(texto, "hola");
      return "con y sin streaming, medido al precio de lista";
    });

    await probar("SDK de Anthropic por el gateway", async () => {
      const { data, response } = await anthropic.messages.create(MENSAJE).withResponse();
      assert.equal(data.content[0].text, "hola");
      casi(await costeDe(response), 12 * 4e-6 + 3 * 20e-6);
      assert.equal(await anthropic.messages.stream(MENSAJE).finalText(), "hola");
      return "con y sin streaming, medido al precio de lista";
    });

    const python = process.argv[2];
    if (python) {
      await probar("SDK de Python por el gateway", async () => {
        // Asíncrono a propósito: el proveedor falso vive en ESTE proceso, y un
        // spawnSync lo dejaría sin contestar hasta que Python se rindiera.
        const hijo = spawn(python, ["gateway.py", GATEWAY]);
        let salida = "";
        hijo.stdout.on("data", (d) => (salida += d));
        hijo.stderr.on("data", (d) => (salida += d));
        const codigo = await new Promise((ok, mal) => (hijo.on("close", ok), hijo.on("error", mal)));
        assert.equal(codigo, 0, salida);
        return salida.trim();
      });
    }
  }
} finally {
  // Con `shell: true` el proceso directo es el intérprete: hay que parar el árbol.
  if (EN_WINDOWS) spawnSync("taskkill", ["/pid", String(gateway.pid), "/T", "/F"]);
  else process.kill(-gateway.pid, "SIGTERM");
  proveedor.cerrar();
}
