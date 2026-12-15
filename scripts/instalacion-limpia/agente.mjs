// `npx bvsala claude` en Windows, con un claude.exe SIMULADO delante en el PATH
// (claude-simulado.cs) y, después, con solo el shim claude.cmd que deja
// `npm i -g`: ahí bvsala tiene que NEGARSE con guía, no fallar mudo.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { resolve } from "node:path";

import { arrancarProveedor, probar } from "./comun.mjs";

const proveedor = await arrancarProveedor();
const PATH_DE_ANTES = process.env.PATH;

/** `npx bvsala claude …` como se teclea, con `carpeta` la primera del PATH. */
function bvsalaClaude(carpeta) {
  process.env.PATH = `${resolve(carpeta)};${PATH_DE_ANTES}`;
  process.env.ANTHROPIC_BASE_URL = proveedor.url;
  const hijo = spawn('npx --no-install bvsala claude -p "Hi there"', { shell: true });
  let salida = "";
  hijo.stdout.on("data", (d) => (salida += d));
  hijo.stderr.on("data", (d) => (salida += d));
  return new Promise((ok, mal) => (hijo.on("close", (codigo) => ok({ codigo, salida })), hijo.on("error", mal)));
}

try {
  await probar("bvsala claude con claude.exe", async () => {
    const { codigo, salida } = await bvsalaClaude("con-exe");
    assert.match(salida, /claude simulado: \[-p\]\[Hi there\] → hola/, salida);
    assert.match(salida, /1 request\(s\) metered/, salida);
    assert.equal(codigo, 0, salida);
    return "pasa por el gateway, medido, con los argumentos intactos";
  });
  await probar("bvsala claude con solo claude.cmd", async () => {
    const { codigo, salida } = await bvsalaClaude("con-shim");
    assert.match(salida, /installed as an npm shim/, salida);
    assert.equal(codigo, 127, salida);
    return "se niega y explica cómo instalar el claude.exe nativo";
  });
} finally {
  proveedor.cerrar();
}
