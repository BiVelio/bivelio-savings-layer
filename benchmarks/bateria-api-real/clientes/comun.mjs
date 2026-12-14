// Lo común de los clientes de la batería. Cada cliente es un proceso hijo del
// arnés: recibe la clave SOLO por su entorno (ANTHROPIC_API_KEY), no la imprime
// nunca y devuelve UNA línea JSON por stdout con lo que midió.
import { pathToFileURL } from "node:url";

export const env = (k, d) => process.env[k] ?? d;
export const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

/** El SDK oficial de Anthropic, desde la ruta que da el arnés (el del repositorio). */
export async function sdkAnthropic() {
  const ruta = env("BATERIA_SDK_ANTHROPIC");
  if (!ruta) throw new Error("falta BATERIA_SDK_ANTHROPIC");
  return (await import(pathToFileURL(ruta).href)).default;
}

/** Precio de lista que pasa el arnés (USD por 1K), para el freno propio del cliente. */
const precio = JSON.parse(env("BATERIA_PRECIO", "null"));
const techo = Number(env("BATERIA_TECHO_USD", "0"));
let gastado = 0;
export function costeDe(u) {
  if (!precio || !u) return 0;
  const de1h = u.cache_creation?.ephemeral_1h_input_tokens ?? 0;
  const escritas = u.cache_creation_input_tokens ?? 0;
  return (
    ((u.input_tokens ?? 0) * precio.inputPer1k +
      (u.output_tokens ?? 0) * precio.outputPer1k +
      (u.cache_read_input_tokens ?? 0) * precio.cachedInputPer1k +
      (escritas - de1h) * precio.inputPer1k * 1.25 +
      de1h * precio.inputPer1k * 2) /
    1000
  );
}
/** Suma el coste de una respuesta y dice si el cliente debe parar (techo del caso). */
export function apuntar(u) {
  gastado += costeDe(u);
  return techo > 0 && gastado >= techo;
}
export const gastadoUsd = () => gastado;

/** Un error en una frase, sin cabeceras ni cuerpos (el arnés además lo redacta). */
export const corto = (e) => `${e?.constructor?.name ?? "Error"} status=${e?.status ?? "-"} ${String(e?.message ?? e).slice(0, 160)}`;

export const usoMinimo = (u) =>
  u && {
    input_tokens: u.input_tokens ?? 0,
    output_tokens: u.output_tokens ?? 0,
    cache_read_input_tokens: u.cache_read_input_tokens ?? 0,
    cache_creation_input_tokens: u.cache_creation_input_tokens ?? 0,
    ...(u.cache_creation ? { cache_creation: u.cache_creation } : {}),
  };

export function salir(resultado) {
  process.stdout.write(JSON.stringify({ ...resultado, gastadoSegunElClienteUsd: gastado }) + "\n");
  process.exit(0);
}
