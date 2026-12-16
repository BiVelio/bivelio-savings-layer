import { leerBandera } from "../src/util/banderas.js";

/**
 * EL AVISO DE UN NODE SIN EL ARREGLO DE LOS CERTIFICADOS (SUM-02, auditoría del
 * 15-12-2026).
 *
 * El 21-10-2026 nodejs.org publicó la 22.23.4, la 24.22.1 y la 26.12.1 por, entre
 * otras cosas, «ca-cert (eMudhra Intermediate CA Compromise)»
 * (https://nodejs.org/en/blog/vulnerability/october-2026-security-releases). Un
 * Node anterior da por bueno un certificado firmado con esa autoridad, así que
 * quien esté en la red del usuario puede hacerse pasar por el proveedor, o por
 * savings.bivelio.com, y leer la clave que pasa por el gateway. El fallo es de
 * Node, pero la clave va por nosotros: se dice, y no se para nada.
 *
 *   · 22, 24 y 26: vulnerables por debajo de su versión arreglada.
 *   · 20: vulnerable entera. La última (20.20.2, 24-03-2026) es anterior al
 *     arreglo y la línea acabó el 30-04-2026.
 *   · 21, 23, 25 y las de antes de la 20: acabadas. Ahí solo se afirma lo que es
 *     seguro, que ya no reciben arreglos.
 *
 * Se decide por el NÚMERO DE VERSIÓN y no mirando la lista de raíces: un Node ya
 * arreglado (24.24.0) sigue llevando una raíz de eMudhra, así que tenerla no dice nada.
 *
 * Solo lo usan el gateway, los envoltorios (por stderr) y el doctor (en su
 * informe). Nunca `--version`, `--help`, `mcp` ni `import` del SDK.
 */

/** Con un sí (1, true, yes, on) el aviso no sale, ni al arrancar ni en el doctor. */
export const VARIABLE_CALLAR_AVISO_DE_NODE = "BVSALA_SILENCE_NODE_WARNING";

/** La primera versión con el arreglo de cada línea que aún los recibe. */
const PRIMERA_ARREGLADA: ReadonlyMap<number, string> = new Map([
  [22, "22.23.4"],
  [24, "24.22.1"],
  [26, "26.12.1"],
]);

const instalar = (mayor: number): string => `the latest Node ${mayor} (${PRIMERA_ARREGLADA.get(mayor)} or newer)`;

/** Lo que se recomienda a quien está en una línea acabada. */
export const NODE_RECOMENDADO = `${instalar(24)} or ${instalar(26)}`;

/**
 * El aviso para esta versión de Node, en una línea y sin prefijo; null si lleva
 * el arreglo, si el número no se entiende o si el usuario lo calló. Un valor raro
 * en la variable no calla nada: la propia línea dice cuál es el bueno.
 */
export function avisoDeNode(
  version: string = process.versions.node,
  env: NodeJS.ProcessEnv = process.env,
  versiones: NodeJS.ProcessVersions = process.versions,
): string | null {
  // Deno y Bun declaran el Node que imitan: no hay ningún Node que actualizar.
  if (versiones["deno"] !== undefined || versiones["bun"] !== undefined) return null;
  if (leerBandera(env[VARIABLE_CALLAR_AVISO_DE_NODE]).tipo === "si") return null;
  const partes = /^(\d+)\.(\d+)\.(\d+)/.exec(version);
  if (partes === null) return null;
  const [mayor, menor, parche] = partes.slice(1).map(Number) as [number, number, number];
  const callar = `${VARIABLE_CALLAR_AVISO_DE_NODE}=1 hides this notice.`;

  const arreglada = PRIMERA_ARREGLADA.get(mayor);
  if (arreglada === undefined && mayor !== 20) {
    if (mayor > 26) return null;
    return `Node ${version} no longer gets security fixes. Install ${NODE_RECOMENDADO}. ${callar}`;
  }
  if (arreglada !== undefined) {
    const [, m, p] = arreglada.split(".").map(Number) as [number, number, number];
    if (menor > m || (menor === m && parche >= p)) return null;
  }
  return (
    `Node ${version} lacks the October 2026 fix for a compromised certificate authority: someone on your network could pose as ` +
    "your AI provider or savings.bivelio.com and read the API key or login token you send. " +
    (arreglada === undefined ? `Node 20 no longer gets security fixes: install ${NODE_RECOMENDADO}. ` : `Install ${instalar(mayor)}. `) +
    callar
  );
}
