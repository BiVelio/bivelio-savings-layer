#!/usr/bin/env node
// `security` DE MENTIRA para el ensayo en seco. Responde a
// `find-generic-password -s <servicio> -w` como el de macOS: la contraseña en una
// línea por stdout, o código 44 si no existe. No toca ningún llavero.
// La clave falsa se arma a trozos para que su texto no esté escrito entero en
// ningún fichero del repositorio (así un grep de la clave completa solo puede
// encontrar una fuga de verdad).
const a = process.argv.slice(2);
const servicio = a[a.indexOf("-s") + 1];
const trozos = {
  "untwice-pruebas-anthropic": ["sk-ant-", "fake-", "PRUEBA", "-0000"],
  "untwice-pruebas-openai": ["sk-", "fake-", "OPENAI-", "PRUEBA", "-0000"],
};
const sinOpenAI = process.env.BATERIA_SECO_SIN_OPENAI === "1";
const sinNada = process.env.BATERIA_SECO_SIN_CLAVE === "1";
if (a[0] !== "find-generic-password" || !a.includes("-w") || !trozos[servicio] || sinNada || (sinOpenAI && servicio.endsWith("openai"))) {
  process.stderr.write("security: SecKeychainSearchCopyNext: The specified item could not be found in the keychain.\n");
  process.exit(44);
}
process.stdout.write(trozos[servicio].join("") + "\n");
