// `npx bvsala claude` en Windows, con un claude.exe SIMULADO delante en el PATH
// (claude-simulado.cs) y, después, con solo el shim claude.cmd que deja
// `npm i -g`: ahí bvsala tiene que NEGARSE con guía, no fallar mudo. Y `doctor`,
// que tiene que detectar ese mismo claude.exe.
import assert from "node:assert/strict";
import { resolve } from "node:path";

import { arrancarProveedor, ejecutar, probar } from "./comun.mjs";

const proveedor = await arrancarProveedor();
const PATH_DE_ANTES = process.env.PATH;

/** `npx bvsala …` como se teclea, con `carpeta` la primera del PATH. */
function bvsala(argumentos, carpeta) {
  process.env.PATH = `${resolve(carpeta)};${PATH_DE_ANTES}`;
  process.env.ANTHROPIC_BASE_URL = proveedor.url;
  return ejecutar(`npx --no-install bvsala ${argumentos}`);
}

try {
  await probar("bvsala claude con claude.exe", async () => {
    const { codigo, salida } = await bvsala('claude -p "Hi there"', "con-exe");
    assert.match(salida, /claude simulado: \[-p\]\[Hi there\] -> hola/, salida);
    assert.match(salida, /1 request\(s\) metered/, salida);
    assert.equal(codigo, 0, salida);
    return "pasa por el gateway, medido, con los argumentos intactos";
  });
  await probar("bvsala claude con solo claude.cmd", async () => {
    const { codigo, salida } = await bvsala('claude -p "Hi there"', "con-shim");
    assert.match(salida, /installed as an npm shim/, salida);
    assert.equal(codigo, 127, salida);
    return "se niega y explica cómo instalar el claude.exe nativo";
  });
  await probar("bvsala doctor", async () => {
    const { codigo, salida } = await bvsala("doctor", "con-exe");
    assert.match(salida, /claude: detected/, salida);
    assert.equal(codigo, 0, salida);
    return "detecta el claude.exe";
  });
} finally {
  proveedor.cerrar();
}
