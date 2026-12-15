import type { CostModel } from "../tokenizer/accounting.js";
import { avisarUnaVez, darPorAvisado } from "../util/warn-once.js";

// ── Node, sin importarlo ─────────────────────────────────────────────────────
//
// `src/` entra también en el bundle del navegador (la demo de la web), y ahí no
// hay ni `process` ni `node:fs`: un import estático del `fs` de Node rompería ese
// bundle (test/revocation.test.ts, «browser-safety invariant»). Este módulo
// pide el `fs` a Node EN EJECUCIÓN y solo si hay Node; en un navegador no hay
// variable de entorno, así que no hay fichero y no hay precios puestos a mano.

/** Un entorno: el de Node, o el que pase una prueba. */
export type Entorno = Readonly<Record<string, string | undefined>>;

const SIN_ENTORNO: Entorno = Object.freeze({});

/** El entorno del proceso donde existe; vacío en un navegador. */
function entornoDelProceso(): Entorno {
  return typeof process !== "undefined" && process.env ? process.env : SIN_ENTORNO;
}

interface FsDeNode {
  readFileSync(ruta: string, codificacion: "utf8"): string;
  statSync(ruta: string): { size: number; isFile(): boolean };
}

/** El `fs` de Node (por `getBuiltinModule`, Node ≥ 20.16; el paquete pide ≥ 20.19), o null. */
function fsDeNode(): FsDeNode | null {
  const pedir = typeof process !== "undefined" ? (process as { getBuiltinModule?: (id: string) => unknown }).getBuiltinModule : undefined;
  if (typeof pedir !== "function") return null;
  try {
    const fs = pedir("node:fs") as Partial<FsDeNode> | undefined;
    return fs && typeof fs.readFileSync === "function" && typeof fs.statSync === "function" ? (fs as FsDeNode) : null;
  } catch {
    return null;
  }
}

/**
 * PRECIOS PUESTOS A MANO POR EL USUARIO — para un modelo que el catálogo aún no
 * tiene.
 *
 * El día que un proveedor saca un modelo, el catálogo (`catalogo.ts`) no tiene
 * su fila hasta la siguiente versión del paquete, y mientras tanto el gateway
 * reenvía ese tráfico sin medirlo («not metered: no list price in the
 * catalog»). Este módulo es la salida: el usuario escribe el precio que él
 * mismo ha leído en la página del proveedor en un fichero JSON local y apunta
 * `BVSALA_PRICES_FILE` a él.
 *
 * Las reglas, y por qué:
 *
 *   · EL CATÁLOGO GANA SIEMPRE. Un precio de aquí solo se usa para un id que el
 *     catálogo NO sabe tarifar. Para un modelo con fila, la entrada del fichero
 *     se ignora y se dice: una fila verificada contra la página oficial no se
 *     sustituye por una cifra tecleada, y la comisión se calcula sobre dinero.
 *   · ID EXACTO, SIN HERENCIA. La entrada `mi-modelo` tarifa `mi-modelo` (y
 *     `vendor/mi-modelo`), no `mi-modelo-mini` ni `mi-modelo-20270101`. Una
 *     versión vecina es otro modelo con otro precio; es la misma regla del
 *     emparejador del catálogo.
 *   · NUNCA ES «LA FILA PROPIA». `precioDeListaPropio` no mira aquí, así que una
 *     repetición de un modelo tarifado a mano no se acredita por referencia y
 *     no tiene tarifa de tier: lo que el usuario teclea mide su coste, no abre
 *     ningún crédito.
 *   · SE DICE. La primera vez que un precio de aquí tarifa algo sale un aviso
 *     por consola con el modelo y las cifras, y `esPrecioDelUsuario` deja que
 *     quien escribe el recibo lo marque.
 *   · SIN RED. Es un fichero local que se lee una vez por proceso; nada se
 *     descarga ni se envía. Cambiarlo pide reiniciar el gateway.
 *   · UN FICHERO ROTO NO ROMPE NADA. Si no se puede leer, o una entrada no pasa
 *     la validación, se avisa y esa parte no se usa: el modelo sigue como
 *     estaba, sin medir. Jamás se adivina una cifra a medias.
 *
 * El formato (USD por MILLÓN de tokens, la unidad en que publican los
 * proveedores):
 *
 *   {
 *     "schema": "bvsala.prices.v1",
 *     "models": {
 *       "claude-nuevo-9-9": { "inputPerMTok": 3, "outputPerMTok": 15, "cacheReadPerMTok": 0.3 }
 *     }
 *   }
 *
 * `cacheReadPerMTok` es opcional: sin él, la lectura de caché se tarifa como
 * entrada normal, que es el lado seguro (nunca infla un ahorro). La escritura
 * de caché sale de la entrada por la prima de la familia del id (`primas.ts`).
 */

/** La variable de entorno que apunta al fichero. */
export const VARIABLE_DE_PRECIOS = "BVSALA_PRICES_FILE";
/** El valor que debe llevar el campo `schema` del fichero. */
export const ESQUEMA_DE_PRECIOS = "bvsala.prices.v1";
/** Lo más que se lee: un fichero de precios son unas líneas, no megas. */
export const MAX_BYTES_DEL_FICHERO = 256 * 1024;
/** Lo más que se acepta: es una salida para modelos nuevos, no un catálogo paralelo. */
export const MAX_MODELOS = 200;

// Los techos son los del ingest (`packages/protocol/src/index.ts`,
// TECHO_PRECIO_ENTRADA_PER_1K 0,04 · TECHO_PRECIO_SALIDA_PER_1K 0,08 ·
// TECHO_PRECIO_LECTURA_PER_1K 0,002), aquí por MILLÓN. Un precio por encima
// haría que el panel rechazara los registros, y sobre todo es casi siempre un
// error de unidad (teclear el precio por millón donde va otra cosa, o al revés).
// Un test los ancla a los del protocolo.
/** Techo de entrada, USD por millón de tokens. */
export const TECHO_ENTRADA_POR_MTOK = 40;
/** Techo de salida, USD por millón de tokens. */
export const TECHO_SALIDA_POR_MTOK = 80;
/** Techo de lectura de caché, USD por millón de tokens. */
export const TECHO_LECTURA_POR_MTOK = 2;

const ID_VALIDO = /^[A-Za-z0-9][A-Za-z0-9._:/@-]{0,199}$/;
const CAMPOS = new Set(["inputPerMTok", "outputPerMTok", "cacheReadPerMTok"]);

/** Un precio aceptado, tal y como lo escribió el usuario (USD por millón). */
export interface EntradaDePrecio {
  readonly inputPerMTok: number;
  readonly outputPerMTok: number;
  readonly cacheReadPerMTok?: number;
}

/** El resultado de validar el contenido de un fichero de precios. */
export interface PreciosValidados {
  /** Las entradas aceptadas, por id exacto. */
  readonly modelos: ReadonlyMap<string, EntradaDePrecio>;
  /** Lo que se rechazó, una frase por problema (en inglés: se enseña al usuario). */
  readonly errores: readonly string[];
}

function esNumeroDePrecio(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v) && v >= 0;
}

/**
 * Valida el JSON ya parseado de un fichero de precios. Pura: no lee disco ni
 * avisa. Una entrada mala se rechaza ENTERA (con su frase) y las demás siguen.
 */
export function validarPrecios(json: unknown): PreciosValidados {
  const modelos = new Map<string, EntradaDePrecio>();
  const errores: string[] = [];
  if (json === null || typeof json !== "object" || Array.isArray(json)) {
    return { modelos, errores: ["the file must be a JSON object: { \"schema\": \"bvsala.prices.v1\", \"models\": { … } }"] };
  }
  const raiz = json as Record<string, unknown>;
  if (raiz.schema !== ESQUEMA_DE_PRECIOS) {
    return { modelos, errores: [`"schema" must be "${ESQUEMA_DE_PRECIOS}" (got ${JSON.stringify(raiz.schema) ?? "nothing"})`] };
  }
  for (const k of Object.keys(raiz)) {
    if (k !== "schema" && k !== "models") errores.push(`unknown top-level field ${JSON.stringify(k)}: only "schema" and "models" are read`);
  }
  const m = raiz.models;
  if (m === null || typeof m !== "object" || Array.isArray(m)) {
    return { modelos, errores: [...errores, "\"models\" must be an object: { \"<model id>\": { \"inputPerMTok\": …, \"outputPerMTok\": … } }"] };
  }
  const ids = Object.keys(m);
  if (ids.length > MAX_MODELOS) {
    return { modelos, errores: [...errores, `too many models (${ids.length}); the limit is ${MAX_MODELOS}`] };
  }
  for (const id of ids) {
    const nombre = JSON.stringify(id.length > 80 ? `${id.slice(0, 80)}…` : id);
    if (!ID_VALIDO.test(id)) {
      errores.push(`${nombre}: not a model id (letters, digits and . _ : / @ - only, 200 characters at most)`);
      continue;
    }
    const e = (m as Record<string, unknown>)[id];
    if (e === null || typeof e !== "object" || Array.isArray(e)) {
      errores.push(`${nombre}: must be an object with "inputPerMTok" and "outputPerMTok"`);
      continue;
    }
    const fila = e as Record<string, unknown>;
    const malas: string[] = [];
    for (const k of Object.keys(fila)) {
      if (!CAMPOS.has(k)) malas.push(`unknown field ${JSON.stringify(k)} (the fields are inputPerMTok, outputPerMTok and, optionally, cacheReadPerMTok: USD per million tokens)`);
    }
    const { inputPerMTok: entrada, outputPerMTok: salida, cacheReadPerMTok: lectura } = fila;
    if (!esNumeroDePrecio(entrada)) malas.push("\"inputPerMTok\" must be a number, USD per million input tokens, 0 or more");
    else if (entrada > TECHO_ENTRADA_POR_MTOK) malas.push(`"inputPerMTok" is ${entrada}: above the ${TECHO_ENTRADA_POR_MTOK} USD per million tokens this tool accepts (is it in another unit?)`);
    if (!esNumeroDePrecio(salida)) malas.push("\"outputPerMTok\" must be a number, USD per million output tokens, 0 or more");
    else if (salida > TECHO_SALIDA_POR_MTOK) malas.push(`"outputPerMTok" is ${salida}: above the ${TECHO_SALIDA_POR_MTOK} USD per million tokens this tool accepts (is it in another unit?)`);
    if (lectura !== undefined) {
      if (!esNumeroDePrecio(lectura)) malas.push("\"cacheReadPerMTok\" must be a number, USD per million cached input tokens, 0 or more (or leave it out)");
      else if (lectura > TECHO_LECTURA_POR_MTOK) malas.push(`"cacheReadPerMTok" is ${lectura}: above the ${TECHO_LECTURA_POR_MTOK} USD per million tokens this tool accepts`);
      else if (esNumeroDePrecio(entrada) && lectura > entrada) malas.push(`"cacheReadPerMTok" (${lectura}) is higher than "inputPerMTok" (${entrada}): a cache read is never dearer than fresh input`);
    }
    if (malas.length > 0) {
      for (const f of malas) errores.push(`${nombre}: ${f}`);
      continue;
    }
    modelos.set(id, {
      inputPerMTok: entrada as number,
      outputPerMTok: salida as number,
      ...(lectura !== undefined ? { cacheReadPerMTok: lectura as number } : {}),
    });
  }
  return { modelos, errores };
}

/** Lo que salió de leer el fichero al que apunta `BVSALA_PRICES_FILE`. */
export interface LecturaDePrecios extends PreciosValidados {
  /** La ruta, tal y como venía en la variable. */
  readonly ruta: string;
  /** `false` si el fichero no se pudo leer o no es JSON: entonces no hay ningún modelo. */
  readonly leido: boolean;
}

/**
 * Lee y valida un fichero de precios. No lanza nunca: lo que falla va a
 * `errores`. No avisa y no guarda nada: es lo que usa `bvsala doctor`.
 */
export function leerFicheroDePrecios(ruta: string): LecturaDePrecios {
  const nada = (error: string): LecturaDePrecios => ({ ruta, leido: false, modelos: new Map(), errores: [error] });
  const fs = fsDeNode();
  if (fs === null) return nada("this runtime cannot read local files (it needs Node 20.19 or later)");
  let texto: string;
  try {
    const s = fs.statSync(ruta);
    if (!s.isFile()) return nada("it is not a file");
    if (s.size > MAX_BYTES_DEL_FICHERO) return nada(`it is ${s.size} bytes; a prices file is ${MAX_BYTES_DEL_FICHERO} bytes at most`);
    texto = fs.readFileSync(ruta, "utf8");
  } catch (e) {
    const codigo = (e as { code?: unknown } | null)?.code;
    return nada(codigo === "ENOENT" ? "the file does not exist" : `it cannot be read (${typeof codigo === "string" ? codigo : "error"})`);
  }
  let json: unknown;
  try {
    json = JSON.parse(texto.charCodeAt(0) === 0xfeff ? texto.slice(1) : texto);
  } catch {
    return nada("it is not valid JSON");
  }
  return { ruta, leido: true, ...validarPrecios(json) };
}

// ── El estado del proceso: se lee UNA vez ────────────────────────────────────

/** Los precios aceptados, ya en la unidad de `CostModel` (por 1K) y congelados. */
interface Cargado {
  readonly lectura: LecturaDePrecios;
  readonly precios: ReadonlyMap<string, CostModel>;
}

let cargado: { ruta: string; valor: Cargado } | null = null;
/** Los objetos de precio que salieron de aquí: así se reconoce uno sin ponerle campos de más. */
const DEL_USUARIO = new WeakSet<object>();

// Por millón → por 1K, con la división hecha UNA vez y redondeada a 12
// decimales: 0.3 / 1000 no es representable y arrastraría un 0,00030000000000000003.
const por1k = (porMTok: number): number => Math.round((porMTok / 1_000) * 1e12) / 1e12;

function cargar(env: Entorno): Cargado | null {
  const ruta = (env[VARIABLE_DE_PRECIOS] ?? "").trim();
  if (ruta === "") return null;
  if (cargado !== null && cargado.ruta === ruta) return cargado.valor;
  const lectura = leerFicheroDePrecios(ruta);
  const precios = new Map<string, CostModel>();
  for (const [id, e] of lectura.modelos) {
    const precio: CostModel = Object.freeze({
      inputPer1k: por1k(e.inputPerMTok),
      outputPer1k: por1k(e.outputPerMTok),
      ...(e.cacheReadPerMTok !== undefined ? { cachedInputPer1k: por1k(e.cacheReadPerMTok) } : {}),
    });
    DEL_USUARIO.add(precio);
    precios.set(id, precio);
  }
  const valor: Cargado = { lectura, precios };
  cargado = { ruta, valor };
  return valor;
}

/**
 * Lo que se leyó del fichero de `BVSALA_PRICES_FILE` (una vez por proceso), o
 * `null` si la variable no está puesta.
 */
export function lecturaDePreciosDelUsuario(env: Entorno = entornoDelProceso()): LecturaDePrecios | null {
  return cargar(env)?.lectura ?? null;
}

/** USD por millón, sin ceros de más: `3`, `0.3`, `0.125`. */
const usd = (porMTok: number): string => `$${Number(porMTok.toFixed(6))}`;

/** La descripción de una entrada para un aviso o para el doctor. En inglés. */
export function describirPrecio(e: EntradaDePrecio): string {
  return (
    `${usd(e.inputPerMTok)} in / ${usd(e.outputPerMTok)} out per million tokens` +
    (e.cacheReadPerMTok !== undefined ? `, cache read ${usd(e.cacheReadPerMTok)}` : ", cache reads priced as input")
  );
}

/**
 * Las líneas que hay que enseñar sobre el fichero de precios al ARRANCAR
 * (vacío si la variable no está puesta): que se está usando, cuántos modelos
 * trae, y cada problema. En inglés. No imprime nada: lo imprime quien llama, y
 * por eso los avisos del fichero (ilegible, entradas rechazadas) se dan aquí por
 * dichos: `precioDelUsuario` no los repite con la primera petición. El aviso por
 * MODELO («metering it at the price YOU set») sí sale la primera vez que se usa.
 *
 * @param tieneFila si el catálogo ya tarifa ese id (`true` o `"con-precio"`), si
 *   lo CONOCE pero hoy no tiene precio (`"sin-precio"`: una fila retirada, como
 *   gemini-3.7-flash desde el 2027-01-01; el fichero tampoco lo tarifa, porque
 *   `precioDeLista` solo lo mira para un id sin clave) o si no lo conoce
 *   (`false`). Lo pasa quien llama (`filaDeCatalogo` del catálogo) para que este
 *   módulo no dependa del catálogo (el catálogo depende de él).
 */
export function avisosDePreciosDelUsuario(
  tieneFila: (model: string) => boolean | "con-precio" | "sin-precio" = () => false,
  env: Entorno = entornoDelProceso(),
): string[] {
  const l = lecturaDePreciosDelUsuario(env);
  if (l === null) return [];
  const lineas: string[] = [];
  darPorAvisado(`precios-del-usuario:fichero:${l.ruta}`);
  darPorAvisado(`precios-del-usuario:errores:${l.ruta}`);
  if (!l.leido) {
    lineas.push(`[bvsala] ${VARIABLE_DE_PRECIOS}=${l.ruta}: ${l.errores[0]}. No hand-set price is in use.`);
    return lineas;
  }
  const fila = new Map([...l.modelos.keys()].map((id) => [id, tieneFila(id)] as const));
  const usados = [...fila].filter(([, f]) => f === false).map(([id]) => id);
  lineas.push(
    `[bvsala] ${VARIABLE_DE_PRECIOS}=${l.ruta}: ${usados.length} model(s) priced by you` +
      (usados.length > 0 ? ` (${usados.join(", ")})` : "") +
      ". These are your figures, not verified list prices; the gateway says so when it uses one.",
  );
  for (const [id, f] of fila) {
    if (f === false) continue;
    lineas.push(
      f === "sin-precio"
        ? `[bvsala] ${VARIABLE_DE_PRECIOS}: "${id}" is ignored: the built-in catalogue knows that model but has no published price ` +
            "for it in force today, and a hand-set price only applies to models the catalogue does not know. " +
            "Its requests are forwarded but not metered."
        : `[bvsala] ${VARIABLE_DE_PRECIOS}: "${id}" is ignored: the built-in catalogue already prices that model, and the catalogue wins.`,
    );
  }
  for (const e of l.errores) lineas.push(`[bvsala] ${VARIABLE_DE_PRECIOS}: rejected · ${e}`);
  return lineas;
}

/**
 * El precio que el usuario puso a mano para `model`, o `undefined`.
 *
 * Solo id exacto (con o sin prefijo de proveedor). La primera vez que un modelo
 * se tarifa así sale un aviso por consola; los problemas del fichero salen una
 * vez, la primera vez que se consulta. NO comprueba el catálogo: quien llama
 * (`precioDeLista`) solo llega aquí cuando el catálogo no tiene precio.
 */
export function precioDelUsuario(model: string, env: Entorno = entornoDelProceso()): CostModel | undefined {
  if (!model) return undefined;
  const c = cargar(env);
  if (c === null) return undefined;
  if (!c.lectura.leido) {
    avisarUnaVez(
      `precios-del-usuario:fichero:${c.lectura.ruta}`,
      `[bvsala] ${VARIABLE_DE_PRECIOS}=${c.lectura.ruta}: ${c.lectura.errores[0]}. No hand-set price is in use.`,
    );
    return undefined;
  }
  if (c.lectura.errores.length > 0) {
    avisarUnaVez(
      `precios-del-usuario:errores:${c.lectura.ruta}`,
      c.lectura.errores.map((e) => `[bvsala] ${VARIABLE_DE_PRECIOS}: rejected · ${e}`).join("\n"),
    );
  }
  const barra = model.lastIndexOf("/");
  const id = c.precios.has(model) ? model : barra >= 0 && c.precios.has(model.slice(barra + 1)) ? model.slice(barra + 1) : undefined;
  if (id === undefined) return undefined;
  avisarUnaVez(
    `precios-del-usuario:modelo:${id}`,
    `[bvsala] model "${id}" is not in the price catalogue; metering it at the price YOU set in ${VARIABLE_DE_PRECIOS} ` +
      `(${describirPrecio(c.lectura.modelos.get(id)!)}). Not a verified list price.`,
  );
  return c.precios.get(id);
}

/** ¿Salió este precio del fichero del usuario (y no del catálogo)? Para marcarlo en el recibo. */
export function esPrecioDelUsuario(precio: CostModel | null | undefined): boolean {
  return precio !== null && precio !== undefined && DEL_USUARIO.has(precio);
}

/** Solo para tests: olvida lo leído, para que la siguiente consulta vuelva a leer el fichero. */
export function olvidarPreciosDelUsuario(): void {
  cargado = null;
}
