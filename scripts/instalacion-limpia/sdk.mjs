// El SDK recién instalado: el ejemplo del README TAL CUAL se publicó en npm, y
// la misma pregunta dos veces. Se ejecuta desde la carpeta vacía del developer.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

import { createSavingsLayer, OpenAICompatibleProvider } from "@bivelio/savings-layer";
import { arrancarProveedor, probar } from "./comun.mjs";

const PAQUETE = "node_modules/@bivelio/savings-layer";
const { version } = JSON.parse(readFileSync(`${PAQUETE}/package.json`, "utf8"));

await probar("Ejemplo del README", () => {
  const bloques = [...readFileSync(`${PAQUETE}/README.md`, "utf8").matchAll(/```ts\r?\n([\s\S]*?)```/g)].map((m) => m[1]);
  const ejemplo = bloques.find((b) => b.includes("What is 2 + 2 * 3?"));
  assert.ok(ejemplo, "el README publicado ya no trae el ejemplo de «2 + 2 * 3»");
  writeFileSync("ejemplo.mts", ejemplo); // lo compila después el paso de TypeScript
  writeFileSync("ejemplo.mjs", ejemplo);
  const salida = execFileSync(process.execPath, ["ejemplo.mjs"], { encoding: "utf8", timeout: 60_000 });
  assert.deepEqual(salida.trim().split(/\r?\n/), ["8", "1", "estimated"]);
  return `@bivelio/savings-layer ${version} · node ${process.version} · ${process.platform} ${process.arch} · ${process.cwd()}`;
});

await probar("La misma pregunta, dos veces", async () => {
  const proveedor = await arrancarProveedor();
  try {
    const layer = createSavingsLayer({
      provider: new OpenAICompatibleProvider({ baseUrl: `${proveedor.url}/v1`, apiKey: "prueba" }),
    });
    const pregunta = {
      model: "openai/gpt-4o-mini",
      messages: [{ role: "user", content: "Explain how tides work in one paragraph." }],
    };
    const primera = await layer.generate(pregunta);
    const segunda = await layer.generate(pregunta);
    assert.deepEqual([primera.text, segunda.text], ["hola", "hola"]);
    assert.equal(proveedor.cuenta.openai, 1, "la segunda llamada igual también se pagó");
    assert.equal(segunda.report.calls.avoidedLlm, 1);
    return "2 preguntas iguales, 1 llamada pagada";
  } finally {
    proveedor.cerrar();
  }
});
