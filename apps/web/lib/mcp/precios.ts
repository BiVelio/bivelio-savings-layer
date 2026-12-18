import { PRECIOS_AL_DIA, SIN_FILA_PROPIA, TRAMOS, TRAMOS_POR_LONGITUD, type PrecioPor1k, type TramoDePrecio } from "./datos.generado";

/**
 * EL PRECIO DE LISTA DE UN MODELO, PARA EL CONECTOR PÚBLICO (fase 5A).
 *
 * Qué es ese precio: el último de lista publicado que guarda el catálogo, con
 * la fecha del catálogo (`PRECIOS_AL_DIA`). No es una promesa de que sea el de
 * hoy ni de que el proveedor siga sirviendo el modelo: el catálogo guarda el
 * precio de modelos ya apagados.
 *
 * LA MISMA RESPUESTA QUE EL `price_lookup` DE `bvsala mcp` (gateway/mcp.ts): los
 * mismos estados, campos, textos y parecidos para el mismo id el mismo día. La
 * web no importa de src/ ni de gateway/ al ejecutarse, así que lleva su copia de
 * las reglas y de los textos. Aquel añade `scope`, los días distintos de hoy
 * (`date`) y lo que solo importa con un gateway al lado.
 *
 * Un precio sale solo si el id es una clave del catálogo, con o sin prefijo de
 * proveedor, o una instantánea suya con una fecha de calendario entera. No es
 * `precioDeLista` (el `listPrice` del paquete), que deja que `-preview`,
 * `-latest` y `-exp` hereden la fila de su pariente: para tarifar un informe una
 * aproximación vale; para quien pregunta cuánto cuesta un modelo, sería dar por
 * cierto un precio que el catálogo no tiene.
 *
 * La verja (test/mcp-remoto-web.test.ts) compara, id a id y día a día, lo que
 * dice esto con lo que dice src/pricing/catalogo.ts: solo puede ser más
 * estricto, y solo en las instantáneas.
 */

// Las tablas son de prototipo nulo: un id como `constructor` o `__proto__` no
// encuentra nada heredado de `Object.prototype`.
const nulo = <T>(entradas: [string, T][]): Readonly<Record<string, T>> => Object.assign(Object.create(null) as Record<string, T>, Object.fromEntries(entradas));

/** Cada clave apuntando a sí misma, y las vetadas a `null` (como `CLAVES_IDENTIDAD` en src/pricing/catalogo.ts). */
const CLAVES: Readonly<Record<string, string | null>> = nulo<string | null>([
  ...Object.keys(TRAMOS).map((k): [string, string] => [k, k]),
  ...SIN_FILA_PROPIA.map((k): [string, null] => [k, null]),
]);

/** Las claves de más larga a más corta: gana la más específica. */
const CLAVES_POR_LONGITUD: readonly string[] = Object.keys(CLAVES).sort((a, b) => b.length - a.length);

/** Lo único de letra que puede seguir a la clave para que el id sea un alias suyo (como en src/pricing/catalogo.ts). */
const ALIAS_DEL_MISMO_MODELO = /^(?:(?:chat-)?latest|(?:preview|exp)(?:[-_.]\d[\d-]*)?)$/;

/** El id sin el prefijo de quien lo sirve: `openai/gpt-4.1` → `gpt-4.1`. */
const sinVendedor = (model: string) => model.slice(model.lastIndexOf("/") + 1);

/**
 * La clave del catálogo de la que cuelga un id: `claveDeCatalogo` de
 * src/pricing/catalogo.ts, copiada. También la de un alias, que no recibe su
 * precio ({@link porQueNoHereda}): sirve para decir por qué.
 */
export function claveDeCatalogo(model: string): string | undefined {
  const id = sinVendedor(model);
  const exacta = CLAVES[model] ?? CLAVES[id];
  if (exacta) return exacta;
  if (id.includes(":")) return undefined;
  for (const clave of CLAVES_POR_LONGITUD) {
    if (!id.startsWith(clave)) continue;
    const siguiente = id.charAt(clave.length);
    if (siguiente !== "-" && siguiente !== "." && siguiente !== "_") continue;
    // La clave más larga que casa decide: si lo que sigue no es una fecha ni un
    // alias, es otro modelo, y no se prueba con una clave más corta.
    const resto = id.slice(clave.length + 1);
    const suyo = /^\d/.test(resto) ? /^\d{4}/.test(resto) : ALIAS_DEL_MISMO_MODELO.test(resto);
    return suyo ? (CLAVES[clave] ?? undefined) : undefined;
  }
  return undefined;
}

/** ¿Es `AAAA-MM-DD` un día que existe (no `2026-02-30`)? */
function esDiaReal(dia: string): boolean {
  const ms = Date.parse(`${dia}T00:00:00Z`);
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === dia;
}

/**
 * El día (`AAAA-MM-DD`) de lo que sigue a la clave en el id de una instantánea, si
 * es una fecha de calendario entera: `2024-08-06` (OpenAI) o `20250929` (Anthropic).
 * `2025-0929`, `9999-99-99`, `0613` o `latest` no lo son.
 */
function fechaDeInstantanea(sufijo: string): string | undefined {
  const dia = /^\d{8}$/.test(sufijo) ? `${sufijo.slice(0, 4)}-${sufijo.slice(4, 6)}-${sufijo.slice(6)}` : sufijo;
  return /^\d{4}-\d{2}-\d{2}$/.test(dia) && esDiaReal(dia) ? dia : undefined;
}

/**
 * Instantáneas que el proveedor ha publicado con un precio PROPIO, distinto del de
 * la clave de la que cuelgan (USD por millón, entrada / salida). El catálogo no lo
 * guarda, así que no reciben ninguno y la respuesta dice por qué:
 *
 *  - gpt-4o-2024-05-13: $5 / $15, no los $2.50 / $10 de gpt-4o (página de precios de
 *    OpenAI archivada el 2024-10-09:
 *    https://web.archive.org/web/20241009090753/https://openai.com/api/pricing/).
 *  - gpt-4-1106-vision-preview: $10 / $30, y gpt-3.5-turbo-0613: $1.50 / $2.00
 *    («Historical price», https://developers.openai.com/api/docs/deprecations,
 *    leída el 2026-12-17), no los $30 / $60 de gpt-4 ni los $0.50 / $1.50 de
 *    gpt-3.5-turbo.
 *  - gpt-4-0125-preview: $10 / $30, el de gpt-4-turbo-preview, que apunta a ella
 *    (https://developers.openai.com/api/docs/models/gpt-4-turbo-preview, leída el
 *    2026-12-17), no los $30 / $60 de gpt-4.
 */
export const INSTANTANEAS_CON_PRECIO_PROPIO: ReadonlySet<string> = new Set([
  "gpt-4o-2024-05-13",
  "gpt-4-1106-vision-preview",
  "gpt-4-0125-preview",
  "gpt-3.5-turbo-0613",
]);

/**
 * Por qué un id que cuelga de `clave` NO recibe aquí su precio, o `undefined` si lo
 * recibe: es la clave, o una instantánea suya con una fecha de calendario que no
 * pasa de `limite`.
 */
export function porQueNoHereda(model: string, clave: string, limite: string): string | undefined {
  const id = sinVendedor(model);
  if (id === clave) return undefined;
  const fecha = fechaDeInstantanea(id.slice(clave.length + 1));
  if (INSTANTANEAS_CON_PRECIO_PROPIO.has(fecha === undefined ? id : `${clave}-${fecha}`)) {
    return `The catalog has no row for this snapshot. Its provider has published a price of its own for it, different from the price of ${clave}, so that one is not given here.`;
  }
  if (fecha === undefined) {
    return `This id is neither a row of the catalog nor a row followed by the full date of a snapshot (YYYY-MM-DD or YYYYMMDD), so no price is given: it may have a price of its own. The closest row is ${clave}.`;
  }
  if (fecha > limite) return `The date in this id is after ${limite}, so no price is given. The closest row is ${clave}.`;
  return undefined;
}

/**
 * Qué es la cifra de una fila cuando no es, sin más, la tarifa en USD que publica el
 * proveedor. Sale de los comentarios de sus filas en src/pricing/catalogo.ts («peak;
 * off-peak half» y «a 7,2 CNY/USD»); la verja exige que las claves sean las mismas.
 */
const PUNTA = "peak-hour rate; off-peak is half";
const DESDE_CNY = "converted from CNY at 7.2 CNY/USD";
export const BASE_DEL_PRECIO: Readonly<Record<string, string>> = nulo<string>([
  ["deepseek-flash", PUNTA],
  ["deepseek-v4-pro", PUNTA],
  ["glm-5.3", DESDE_CNY],
  ["glm-5.3-flash", DESDE_CNY],
  // Alibaba publica qwen-plus por región; la fila es la de China continental y «Global»,
  // primer tramo (hasta 128K). La internacional (Singapur) es $0.4 / $1.2 (17-12-2026).
  ["qwen-plus", "Chinese mainland and Global deployment rate, for prompts up to 128K tokens; the International (Singapore) rate is higher"],
]);

/**
 * Los tramos (`clave desde`) cuya fecha de inicio el catálogo marca como INFERIDA,
 * no citada, y de dónde sale. Va junto a la fecha, en `fromBasis`. La verja la
 * compara con los comentarios de src/pricing/catalogo.ts.
 */
export const INICIO_INFERIDO: Readonly<Record<string, string>> = nulo<string>([
  ["gpt-5.6-sol 2026-12-01", "inferred: the day after the announced end of the promotional price; the provider does not state the date"],
]);

/** El tramo de una clave que rige el día `dia` (UTC, `AAAA-MM-DD`) y el que va detrás, si los hay. */
export function tramosDelDia(clave: string, dia: string): { tramo?: TramoDePrecio; siguiente?: TramoDePrecio } {
  const tramos = TRAMOS[clave] ?? [];
  const i = tramos.findIndex((t) => (t.vigenteDesde === undefined || dia >= t.vigenteDesde) && (t.vigenteHasta === undefined || dia < t.vigenteHasta));
  return i < 0 ? {} : { tramo: tramos[i], siguiente: tramos[i + 1] };
}

/** El primer día sin precio de una clave que el día `dia` no tiene ninguno. */
export function sinPrecioDesde(clave: string, dia: string): string | undefined {
  return (TRAMOS[clave] ?? [])
    .map((t) => t.vigenteHasta)
    .filter((f): f is string => f !== undefined && f <= dia)
    .sort()
    .at(-1);
}

/** El precio de una clave cuando el prompt pasa de `masDeTokens`, si el catálogo lo tiene. */
export function tramoPorLongitud(clave: string): { readonly masDeTokens: number; readonly precio: PrecioPor1k } | undefined {
  return Object.prototype.hasOwnProperty.call(TRAMOS_POR_LONGITUD, clave) ? TRAMOS_POR_LONGITUD[clave] : undefined;
}

/** De USD por 1K (la unidad del catálogo) a USD por millón, sin ruido de coma flotante. */
const porMillon = (porMil: number) => Number((porMil * 1000).toPrecision(12));

export const usdPorMillon = (p: PrecioPor1k) => ({
  input: porMillon(p.inputPer1k),
  output: porMillon(p.outputPer1k),
  ...(p.cachedInputPer1k !== undefined ? { cachedInput: porMillon(p.cachedInputPer1k) } : {}),
});

/** Las fechas de un tramo como las lee un agente: el último día INCLUIDO, `null` donde el catálogo no tiene fecha, y `fromBasis` si la de inicio es inferida. */
export function fechasDelTramo(clave: string, t: TramoDePrecio) {
  const inferida = INICIO_INFERIDO[`${clave} ${t.vigenteDesde}`];
  return {
    from: t.vigenteDesde ?? null,
    ...(inferida !== undefined ? { fromBasis: inferida } : {}),
    lastDay: t.vigenteHasta === undefined ? null : hoyUtc(Date.parse(`${t.vigenteHasta}T00:00:00Z`) - 86_400_000),
  };
}

/** El día UTC de un instante, `AAAA-MM-DD`; sin instante, el de hoy. */
export function hoyUtc(ahora: number = Date.now()): string {
  return new Date(ahora).toISOString().slice(0, 10);
}

/** Distancia de edición (Levenshtein) entre dos textos cortos. */
function distancia(a: string, b: string): number {
  let previa = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const fila = [i];
    for (let j = 1; j <= b.length; j++) {
      fila[j] = Math.min(previa[j]! + 1, fila[j - 1]! + 1, previa[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    previa = fila;
  }
  return previa[b.length]!;
}

/**
 * Hasta `n` claves del catálogo parecidas a un id que no tiene: primero las que lo
 * contienen o están contenidas en él, después por distancia de edición. Solo una
 * pista: nunca se tarifa con un parecido. Una vetada (`SIN_FILA_PROPIA`) no sale.
 */
export function modelosParecidos(model: string, n = 10): string[] {
  const x = sinVendedor(model).toLowerCase();
  if (x === "") return [];
  return Object.keys(TRAMOS)
    .map((k) => ({ k, contiene: k.includes(x) || x.includes(k), d: distancia(x, k) }))
    .filter((c) => c.contiene || c.d <= Math.floor(Math.max(x.length, c.k.length) / 2))
    .sort((a, b) => Number(b.contiene) - Number(a.contiene) || a.d - b.d || (a.k < b.k ? -1 : a.k > b.k ? 1 : 0))
    .slice(0, n)
    .map((c) => c.k);
}

export { PRECIOS_AL_DIA };
