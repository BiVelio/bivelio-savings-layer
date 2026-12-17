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
 * Qué es ese precio: el último de lista publicado que guarda el catálogo, con
 * la fecha del catálogo (`PRECIOS_AL_DIA`). No es una promesa de que sea el de
 * hoy ni de que el proveedor siga sirviendo el modelo: el catálogo solo anota
 * como retiradas unas pocas claves, y guarda el precio de otras ya apagadas.
 *
 * Es la MISMA regla que `precioDeListaPropio` de src/pricing/catalogo.ts,
 * copiada aquí porque la web no importa de src/ al ejecutarse: la fila PROPIA
 * del modelo (la clave exacta, con o sin prefijo de proveedor, o una instantánea
 * suya con fecha), nunca la de un pariente.
 *
 * No es `precioDeLista` (el `listPrice` del paquete), que deja que `-preview`,
 * `-latest` y `-exp` hereden la fila de su pariente: para tarifar un informe una
 * aproximación vale; para quien pregunta cuánto cuesta un modelo, sería dar por
 * cierto un precio que el catálogo no tiene. Esos ids salen como «no está», con
 * las claves parecidas.
 *
 * Tampoco mira un fichero de precios del usuario (`BVSALA_PRICES_FILE`): un
 * servidor público solo enseña el catálogo. Y tres diferencias con src/, a
 * propósito:
 *
 *  - Las tablas son de prototipo nulo: un id como `constructor` o `__proto__`
 *    no encuentra nada heredado de `Object.prototype`.
 *  - La fecha de una instantánea tiene que existir en el calendario y no ser
 *    posterior a hoy (`gpt-4.1-9999-99-99` no es de nadie).
 *  - Una instantánea con precio propio publicado, distinto del de su clave, no
 *    recibe el de la clave (`INSTANTANEAS_CON_OTRO_PRECIO`).
 *
 * La verja (test/mcp-remoto-web.test.ts) compara, clave a clave y día a día,
 * lo que dice esto con lo que dice src/pricing/catalogo.ts: solo puede ser más
 * estricto, y solo en esas instantáneas.
 */

const nulo = <T>(entradas: [string, T][]): Readonly<Record<string, T>> => Object.assign(Object.create(null) as Record<string, T>, Object.fromEntries(entradas));

/** Cada clave apuntando a sí misma, y las vetadas a `null` (como `CLAVES_IDENTIDAD`). */
const TABLA: Readonly<Record<string, string | null>> = nulo<string | null>([
  ...Object.keys(TRAMOS).map((k): [string, string] => [k, k]),
  ...SIN_FILA_PROPIA.map((k): [string, null] => [k, null]),
]);

/** Las claves de más larga a más corta: gana la más específica. */
const CLAVES_POR_LONGITUD: readonly string[] = Object.keys(TABLA).sort((a, b) => b.length - a.length);

/** Lo único que puede seguir a la clave: la fecha de una instantánea, `2024-07-18` o `20250929` (como en src/pricing/catalogo.ts). */
const FECHA_DE_INSTANTANEA = /^(\d{4})-?(\d{2})-?(\d{2})$/;

/**
 * Instantáneas (`clave-AAAA-MM-DD`) con precio propio publicado y distinto del
 * de su clave. El catálogo no lo guarda, así que no reciben ninguno.
 *
 *  - gpt-4o-2024-05-13: $5 / $15, frente a $2.50 / $10 de gpt-4o (página de
 *    precios de OpenAI archivada el 2024-10-09:
 *    https://web.archive.org/web/20241009090753/https://openai.com/api/pricing/).
 */
export const INSTANTANEAS_CON_OTRO_PRECIO: readonly string[] = ["gpt-4o-2024-05-13"];

/**
 * Lo que el catálogo sabe de la tarifa de una clave y sus cifras no dicen. Sale
 * de los comentarios de sus filas en src/pricing/catalogo.ts («peak; off-peak
 * half» y «a 7,2 CNY/USD»); la verja exige que las claves sean las mismas.
 */
const PUNTA = "peak-hour rate; off-peak is half";
const DESDE_CNY = "converted from CNY at 7.2 CNY/USD";
export const NOTA_DE_TARIFA: Readonly<Record<string, string>> = nulo<string>([
  ["deepseek-flash", PUNTA],
  ["deepseek-v4-pro", PUNTA],
  ["glm-5.3", DESDE_CNY],
  ["glm-5.3-flash", DESDE_CNY],
]);

const propia = (tabla: Readonly<Record<string, string | null>>, k: string): string | null | undefined =>
  Object.prototype.hasOwnProperty.call(tabla, k) ? tabla[k] : undefined;

/** `AAAA-MM-DD` si lo que sigue a la clave es una fecha que existe en el calendario, o `undefined`. */
function fechaDeCalendario(resto: string): string | undefined {
  const m = FECHA_DE_INSTANTANEA.exec(resto);
  if (!m) return undefined;
  const dia = `${m[1]}-${m[2]}-${m[3]}`;
  const t = Date.parse(`${dia}T00:00:00Z`);
  // El 30 de febrero, según el motor, o no se lee o se lee como otro día.
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === dia ? dia : undefined;
}

/** La clave de la que cuelga un id y, si es una instantánea, su fecha (`AAAA-MM-DD`). */
function partir(model: string): { clave: string; fecha?: string } | undefined {
  if (!model) return undefined;
  const exacto = propia(TABLA, model);
  if (exacto) return { clave: exacto };
  const barra = model.lastIndexOf("/");
  const desnudo = barra >= 0 ? model.slice(barra + 1) : model;
  const porNombre = propia(TABLA, desnudo);
  if (porNombre) return { clave: porNombre };
  if (desnudo.includes(":")) return undefined;
  for (const candidata of CLAVES_POR_LONGITUD) {
    if (!desnudo.startsWith(candidata)) continue;
    const siguiente = desnudo.charAt(candidata.length);
    if (siguiente !== "-" && siguiente !== "." && siguiente !== "_") continue;
    // La clave más larga que casa decide: si lo que sigue no es una fecha, es
    // otro modelo o un alias, y no se prueba con una clave más corta.
    const fecha = fechaDeCalendario(desnudo.slice(candidata.length + 1));
    const clave = propia(TABLA, candidata);
    return fecha !== undefined && clave ? { clave, fecha } : undefined;
  }
  return undefined;
}

/**
 * La clave del catálogo que es la fila PROPIA de un id, o `undefined`.
 * `instantanea` dice que el id no es la clave, sino ella con una fecha detrás:
 * nadie ha comprobado que esa instantánea exista, y quien responda lo dice.
 * `hoy` (UTC, `AAAA-MM-DD`) descarta las de fecha futura.
 */
export function filaPropia(model: string, hoy: string): { clave: string; instantanea: boolean } | undefined {
  const p = partir(model);
  if (p === undefined) return undefined;
  if (p.fecha === undefined) return { clave: p.clave, instantanea: false };
  if (p.fecha > hoy || INSTANTANEAS_CON_OTRO_PRECIO.includes(`${p.clave}-${p.fecha}`)) return undefined;
  return { clave: p.clave, instantanea: true };
}

/** La clave de una instantánea con precio propio publicado y distinto (`INSTANTANEAS_CON_OTRO_PRECIO`), o `undefined`. */
export function claveConOtroPrecio(model: string): string | undefined {
  const p = partir(model);
  return p?.fecha !== undefined && INSTANTANEAS_CON_OTRO_PRECIO.includes(`${p.clave}-${p.fecha}`) ? p.clave : undefined;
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

/**
 * `precioDeListaPropio`: el precio de la fila propia de `model` el día `dia`.
 *
 * El catálogo no sabe cuándo salió cada modelo: el primer tramo de una clave no
 * lleva fecha de inicio, porque para tarifar no hace falta. Por eso el conector
 * solo consulta con el día en que se le pregunta (herramientas.ts), que elige
 * entre los precios fechados del catálogo: de otro día saldría una cifra que
 * nadie ha comprobado.
 */
export function precioPropio(model: string, dia: string, tokensDelPrompt?: number): PrecioPor1k | undefined {
  const clave = filaPropia(model, dia)?.clave;
  if (clave === undefined) return undefined;
  const corto = precioEnDia(clave, dia);
  if (corto === undefined) return undefined;
  const largo = tramoPorLongitud(clave);
  if (largo !== undefined && typeof tokensDelPrompt === "number" && tokensDelPrompt > largo.masDeTokens) return largo.precio;
  return corto;
}

/** Un id con fila propia que ese día no tiene precio (una clave retirada), y desde cuándo. */
export function sinPrecioPropio(model: string, dia: string): { clave: string; desde?: string } | undefined {
  const clave = filaPropia(model, dia)?.clave;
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
