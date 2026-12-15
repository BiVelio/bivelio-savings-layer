import { valorDeBandera } from "../src/util/banderas.js";
import { VARIABLE_CUALQUIER_ORIGEN } from "./procedencia.js";

/**
 * LAS BANDERAS DE SÍ O NO DEL GATEWAY, normalizadas UNA vez al arrancar.
 *
 * bin.ts, envoltorios.ts, anillo2.ts, palanca.ts y hermano.ts las leen como
 * «"1"», «"0"» o ausente. En vez de tocar cada comparación, el arranque deja
 * cada bandera en esa forma canónica: `true`, `yes`, `on`… pasan a «1»;
 * `false`, `no`, `off`… a «0»; una vacía se quita (no está puesta), y una que
 * no se entiende también se quita, con un aviso por stderr que dice qué valor
 * se ignoró y qué valor se aplica (paquete-H2, 15-12-2026). Antes, cualquier
 * cosa que no fuera el texto exacto «1» se leía como «no», y `=0` era el único
 * «no» de la elisión: `OBSERVE_ONLY=true` no observaba nada y `ELISION=off`
 * dejaba las palancas armadas, sin una palabra.
 */

/** Cada bandera de sí o no del gateway y su valor cuando no está puesta. */
export const BANDERAS_DEL_GATEWAY: readonly { readonly nombre: string; readonly porDefecto: boolean }[] = [
  // El log por petición en los envoltorios (y el cartel entero).
  { nombre: "BVSALA_GATEWAY_LOG", porDefecto: false },
  // Paso limpio: ninguna palanca toca el tráfico.
  { nombre: "BVSALA_GATEWAY_OBSERVE_ONLY", porDefecto: false },
  // El freno de emergencia de las palancas: armadas por defecto, «0» las apaga.
  { nombre: "BVSALA_GATEWAY_ELISION", porDefecto: true },
  // Los diales de elisión (miden en pérdida: apagados salvo a mano).
  { nombre: "BVSALA_GATEWAY_DIALES_ELISION", porDefecto: false },
  // La coalescencia de peticiones idénticas en vuelo.
  { nombre: "BVSALA_GATEWAY_COALESCE", porDefecto: false },
  // Pedir el usage a los clientes de Chat Completions que no lo piden.
  { nombre: "BVSALA_GATEWAY_USAGE_INJECT", porDefecto: false },
  // El carril sombra de la elisión (solo con clave de servicio).
  { nombre: "BVSALA_GATEWAY_SHADOW", porDefecto: false },
  // El modelo hermano (palanca C).
  { nombre: "BVSALA_GATEWAY_SIBLING_MODEL", porDefecto: false },
  // Reenviar también lo que pide una web ajena (GW-2, procedencia.ts).
  { nombre: VARIABLE_CUALQUIER_ORIGEN, porDefecto: false },
];

/**
 * Deja cada bandera de {@link BANDERAS_DEL_GATEWAY} en su forma canónica DENTRO
 * de `env` («1», «0» o sin poner) y devuelve los avisos de las que no se
 * entendieron (una línea por bandera). Llamada una sola vez por proceso, así
 * que cada aviso sale una vez.
 */
export function normalizarBanderasDelGateway(env: NodeJS.ProcessEnv): string[] {
  const avisos: string[] = [];
  for (const { nombre, porDefecto } of BANDERAS_DEL_GATEWAY) {
    const crudo = env[nombre];
    if (crudo === undefined) continue;
    const { valor, aviso } = valorDeBandera(nombre, crudo, porDefecto);
    if (aviso !== null || crudo.trim() === "") {
      // Sin poner: rige el valor por defecto, como si nadie la hubiera tocado.
      delete env[nombre];
      if (aviso !== null) avisos.push(aviso);
      continue;
    }
    env[nombre] = valor ? "1" : "0";
  }
  return avisos;
}
