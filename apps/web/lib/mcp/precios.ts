import {
  CLAVES_RETIRADAS,
  PRECIOS_AL_DIA,
  SIN_FILA_PROPIA,
  TRAMOS,
  TRAMOS_POR_LONGITUD,
  type PrecioPor1k,
} from "./datos.generado";

/**
 * EL PRECIO DE LISTA DE UN MODELO, PARA EL CONECTOR PÚBLICO (fase 5A).
 *
 * Es el MISMO emparejador que `precioDeLista` de src/pricing/catalogo.ts (el
 * `listPrice` público del paquete), copiado aquí porque la web no importa de
 * src/ al ejecutarse. Dos diferencias, a propósito:
 *
 *  - NUNCA mira un fichero de precios del usuario (`BVSALA_PRICES_FILE`): un
 *    servidor público solo enseña el catálogo.
 *  - Las tablas son de prototipo nulo: un id como `constructor` o `__proto__`
 *    no encuentra nada heredado de `Object.prototype`.
 *
 * La verja (test/mcp-remoto-web.test.ts) compara, clave a clave y día a día,
 * lo que dice esto con lo que dice src/pricing/catalogo.ts.
 */

const nulo = <T>(entradas: [string, T][]): Readonly<Record<string, T>> => Object.assign(Object.create(null) as Record<string, T>, Object.fromEntries(entradas));

/** Cada clave apuntando a sí misma, y las vetadas a `null` (como `CLAVES_IDENTIDAD`). */
const TABLA: Readonly<Record<string, string | null>> = nulo<string | null>([
  ...Object.keys(TRAMOS).map((k): [string, string] => [k, k]),
  ...SIN_FILA_PROPIA.map((k): [string, null] => [k, null]),
]);

/** Las claves de más larga a más corta: gana la más específica. */
const CLAVES_POR_LONGITUD: readonly string[] = Object.keys(TABLA).sort((a, b) => b.length - a.length);

/** Lo único de letra que puede seguir a la clave para que el id sea el MISMO modelo. */
const ALIAS_DEL_MISMO_MODELO = /^(?:(?:chat-)?latest|(?:preview|exp)(?:[-_.]\d[\d-]*)?)$/;

const propia = (tabla: Readonly<Record<string, string | null>>, k: string): string | null | undefined =>
  Object.prototype.hasOwnProperty.call(tabla, k) ? tabla[k] : undefined;

/** `buscarPorModelo` de src/pricing/catalogo.ts sobre la tabla de identidad. */
export function claveDeCatalogo(model: string): string | undefined {
  if (!model) return undefined;
  const exacto = propia(TABLA, model);
  if (exacto) return exacto;
  const barra = model.lastIndexOf("/");
  const desnudo = barra >= 0 ? model.slice(barra + 1) : model;
  const porNombre = propia(TABLA, desnudo);
  if (porNombre) return porNombre;
  if (desnudo.includes(":")) return undefined;
  for (const clave of CLAVES_POR_LONGITUD) {
    if (!desnudo.startsWith(clave)) continue;
    const siguiente = desnudo.charAt(clave.length);
    if (siguiente !== "-" && siguiente !== "." && siguiente !== "_") continue;
    const resto = desnudo.slice(clave.length + 1);
    if (/^\d/.test(resto)) return /^\d{4}/.test(resto) ? (propia(TABLA, clave) ?? undefined) : undefined;
    return ALIAS_DEL_MISMO_MODELO.test(resto) ? (propia(TABLA, clave) ?? undefined) : undefined;
  }
  return undefined;
}

/** El precio de una clave el día `dia` (UTC, `AAAA-MM-DD`), o `undefined` si ningún tramo lo cubre. */
function precioEnDia(clave: string, dia: string): PrecioPor1k | undefined {
  const tramos = Object.prototype.hasOwnProperty.call(TRAMOS, clave) ? TRAMOS[clave]! : [];
  for (const t of tramos) {
    if (t.vigenteDesde !== undefined && dia < t.vigenteDesde) continue;
    if (t.vigenteHasta !== undefined && dia >= t.vigenteHasta) continue;
    return t.precio;
  }
  return undefined;
}

function tramoPorLongitud(clave: string): { masDeTokens: number; precio: PrecioPor1k } | undefined {
  return Object.prototype.hasOwnProperty.call(TRAMOS_POR_LONGITUD, clave) ? TRAMOS_POR_LONGITUD[clave] : undefined;
}

/** `precioDeLista` sin el fichero del usuario. */
export function precioDeCatalogo(model: string, dia: string, tokensDelPrompt?: number): PrecioPor1k | undefined {
  const clave = claveDeCatalogo(model);
  if (clave === undefined) return undefined;
  const corto = precioEnDia(clave, dia);
  if (corto === undefined) return undefined;
  const largo = tramoPorLongitud(clave);
  if (largo !== undefined && typeof tokensDelPrompt === "number" && tokensDelPrompt > largo.masDeTokens) return largo.precio;
  return corto;
}

/** `sinPrecioDeCatalogo`: un id que el catálogo conoce pero que ese día no tiene precio. */
export function sinPrecioDeCatalogo(model: string, dia: string): { clave: string; desde?: string } | undefined {
  const clave = claveDeCatalogo(model);
  if (clave === undefined) return undefined;
  if (precioEnDia(clave, dia) !== undefined) return undefined;
  let desde: string | undefined;
  for (const t of TRAMOS[clave] ?? []) {
    if (t.vigenteHasta !== undefined && t.vigenteHasta <= dia && (desde === undefined || t.vigenteHasta > desde)) desde = t.vigenteHasta;
  }
  return desde !== undefined ? { clave, desde } : { clave };
}

/** USD por 1K → USD por 1M, sin el ruido de coma flotante (0.0015 × 1000 = 1.5, no 1.5000000000000002). */
export function porMillon(per1k: number): number {
  return Math.round(per1k * 1e9) / 1e6;
}

/** El día UTC de hoy, `AAAA-MM-DD`. */
export function hoyUtc(ahora: number = Date.now()): string {
  return new Date(ahora).toISOString().slice(0, 10);
}

/** ¿Es `dia` una fecha real `AAAA-MM-DD` (no `2026-02-30`)? */
export function esDiaValido(dia: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) return false;
  const t = Date.parse(`${dia}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === dia;
}

/**
 * Claves parecidas a un id que no está en el catálogo: las que comparten más
 * prefijo, hasta `max`. Solo claves con tramos (las del catálogo y las
 * retiradas): una vetada (`SIN_FILA_PROPIA`) no tiene precio que enseñar.
 */
export function parecidas(model: string, max = 10): string[] {
  const barra = model.lastIndexOf("/");
  const buscado = (barra >= 0 ? model.slice(barra + 1) : model).toLowerCase();
  const comun = (a: string, b: string) => {
    let i = 0;
    while (i < a.length && i < b.length && a[i] === b[i]) i++;
    return i;
  };
  return Object.keys(TRAMOS)
    .map((k) => ({ k, puntos: Math.max(comun(k, buscado), buscado.length >= 3 && k.includes(buscado) ? buscado.length : 0) }))
    .filter((c) => c.puntos >= 3)
    .sort((a, b) => b.puntos - a.puntos || (a.k < b.k ? -1 : a.k > b.k ? 1 : 0))
    .slice(0, max)
    .map((c) => c.k);
}

export { CLAVES_RETIRADAS, PRECIOS_AL_DIA, TRAMOS_POR_LONGITUD };
