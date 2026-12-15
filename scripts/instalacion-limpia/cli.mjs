// La CLI por las tres vías del README: `npx @bivelio/savings-layer`, `npx bvsala`
// dentro del proyecto y `bvsala` a secas tras `npm i -g`. Las tres tienen que ser
// la misma versión, e `init` tiene que reconocer el proyecto.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { ejecutar, probar } from "./comun.mjs";

const { version } = JSON.parse(readFileSync("node_modules/@bivelio/savings-layer/package.json", "utf8"));

for (const orden of ["npx --no-install @bivelio/savings-layer", "npx --no-install bvsala", "bvsala"]) {
  await probar(`${orden} --version`, async () => {
    const { codigo, salida } = await ejecutar(`${orden} --version`);
    // Una línea, no toda la salida: npm puede colar un aviso suyo por stderr.
    assert.ok(salida.split(/\r?\n/).includes(version), salida);
    assert.equal(codigo, 0, salida);
    return version;
  });
}

await probar("bvsala init", async () => {
  const { codigo, salida } = await ejecutar("npx --no-install bvsala init");
  assert.ok(new RegExp(`installed:\\s+@bivelio/savings-layer ${version.replaceAll(".", "\\.")}`).test(salida), salida);
  assert.equal(codigo, 0, salida);
  return "reconoce el proyecto y la versión instalada";
});
