// `node orden.mjs "npm i …"`: ejecuta una orden y deja su anotación. Si falla, el
// error va en la anotación y no solo en el log.
import { ejecutar, probar } from "./comun.mjs";

const orden = process.argv[2];
await probar(orden, async () => {
  const { codigo, salida } = await ejecutar(orden, { segundos: 300 });
  console.log(salida);
  if (codigo !== 0) throw new Error(`salió con ${codigo}. Lo último que dijo:\n${salida.slice(-2500)}`);
  return "bien";
});
