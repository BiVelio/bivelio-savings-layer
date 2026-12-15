/**
 * PRIMAS DE ESCRITURA DE CACHÉ — un solo domicilio.
 *
 * Estos dos números multiplican cada euro que se factura: la comisión sale de
 * `sobrecosteEvitado`, que es exactamente la diferencia entre ellos
 * (gateway/medidor.ts). Hasta hoy vivían DUPLICADOS y fuera de `src/pricing/`:
 * `PRIMA_ESCRITURA_CACHE`/`PRIMA_ESCRITURA_CACHE_1H` en gateway/medidor.ts y
 * otra vez, con otro nombre, como `PRIMA_5M`/`PRIMA_1H` en gateway/tarifa.ts.
 * Dos copias del mismo hecho es como este repositorio ya se quemó una vez: un
 * script tarifó el corpus con fable-5 al precio de Haiku y la factura salió
 * $279 en vez de $1.232,91.
 *
 * Viven aquí, y no en `gateway/`, porque `src/` no puede importar de `gateway/`
 * —la frontera está escrita en src/pipeline/elision.ts— y el punto de
 * equilibrio de la elisión (src/pricing/aptitud-de-elision.ts) las necesita.
 * Los ficheros de `gateway/` las re-exportan, así que ningún llamante cambia.
 *
 * HONESTIDAD: esto DEDUPLICA el literal. Sigue siendo un número tecleado, pero
 * ahora es UNO, y el contraste semanal del catálogo (scripts/contraste-catalogo.ts)
 * compara la escritura que sale de él (entrada × prima) con la de LiteLLM.
 *
 * POR FECHA (versión 2026-12-15 del catálogo): una prima puede empezar un día,
 * como un precio. Las tres funciones toman el instante de la petición (`at`,
 * epoch ms o `Date`; por defecto, ahora) y lo resuelven al día UTC, igual que
 * `precioDeLista`. Hoy hay un solo cambio con fecha: la escritura de caché de
 * Gemini 4 desde el 2027-01-12 ({@link ESCRITURA_DE_CACHE_GEMINI_4_DESDE}).
 */
import { diaUtc } from "./catalogo.js";

/**
 * Prima de ESCRITURA de caché (TTL 5m, el defecto): crear una entrada de
 * prompt cache se factura a 1,25× el precio de entrada (precio público). La
 * LECTURA usa `cachedInputPer1k` del catálogo.
 */
export const PRIMA_ESCRITURA_CACHE = 1.25;

/**
 * Prima de escritura con TTL 1h: 2× el precio de entrada (precio público).
 * Claude Code la negocia vía `extended-cache-ttl-2025-04-11`; tarifarla a
 * 1,25× infra-medía el coste real.
 */
export const PRIMA_ESCRITURA_CACHE_1H = 2;

/**
 * Primer día UTC (AAAA-MM-DD, inclusive) en que Google cobra la ESCRITURA de
 * caché de los modelos Gemini 4 a 1,25× la entrada del tier servido. Antes de
 * ese día, Gemini no cobra recargo por escribir (prima 1).
 *
 * Fuentes oficiales, leídas el 2026-12-15:
 *   · https://ai.google.dev/gemini-api/docs/pricing (redirige a
 *     https://aistudio.google.com/docs/pricing), aviso de cabecera: «Starting
 *     January 12, 2027, cache writes on all Gemini 4 models cost 1.25x your
 *     service tier's base input rate. In exchange, prompt caching becomes more
 *     predictable with a default minimum 5-minute TTL for the 95% read discount
 *     (0.05x). You can opt out of cache writes ahead of time.»
 *   · https://ai.google.dev/gemini-api/docs/changelog, entrada «December 11,
 *     2026»: «Starting January 12, 2027, cache writes on all Gemini 4 models
 *     cost 1.25x your service tier's base input rate.»
 *   · https://ai.google.dev/gemini-api/docs/caching, «Upcoming Gemini 4
 *     caching and pricing changes»: «Paid cache writes: Tokens written to the
 *     cache are billed at 1.25x your service tier's base input rate», «Cache
 *     writes have no surcharge today», «Automatic caching: Caching stays
 *     enabled by default. Without any request changes, eligible context is
 *     written to the cache with a 5-minute TTL at the 1.25x write rate», «Cache
 *     read pricing: Cached reads remain at a 95% discount», «Gemini 3 and
 *     earlier models: Caching behavior and pricing do not change» y «Batch
 *     API: Batch jobs are not part of this change and continue to use free
 *     implicit caching with no cache-write charges for now».
 *
 * Qué se sigue de ahí, y nada más:
 *   · «all Gemini 4 models»: todo id `gemini-4` o `gemini-4-…` (Carbon, Argon,
 *     Neon, Hydrogen y los que no tienen fila), con o sin prefijo de pasarela.
 *     No `gemini-3.*` ni anteriores.
 *   · «your service tier's base input rate»: la prima multiplica la entrada
 *     del tier SERVIDO. En estándar, la fila de CATALOGO (`entrada × prima`);
 *     en Flex, `cacheWritePer1k` de su fila en tarifas-de-tier.ts, desde el
 *     mismo día. Batch queda fuera por la última cita (y la capa no tiene
 *     superficie de lotes para Gemini).
 *   · Es AUTOMÁTICA: la escribe el proveedor sin que nadie la pida, como la de
 *     OpenAI desde GPT-5.6 ({@link primaDeEscrituraAutomatica}).
 *   · La LECTURA no cambia: la fila de CATALOGO ya la tiene a 0,05× la entrada.
 *
 * LO QUE NO SE PUEDE MEDIR: el `usageMetadata` de Gemini
 * (https://ai.google.dev/api/generate-content, leída el 2026-12-15) trae
 * `promptTokenCount` y `cachedContentTokenCount`, y ningún campo con los
 * tokens ESCRITOS. Donde el proveedor no los dice, no hay tokens a los que
 * aplicar esta prima: la escritura se tarifa como entrada normal (1×), por
 * debajo de la factura, nunca por encima.
 */
export const ESCRITURA_DE_CACHE_GEMINI_4_DESDE = "2027-01-12";

/**
 * Los días UTC en que cambia alguna prima de escritura, en orden. Para la
 * huella de la versión del catálogo (test/version-del-catalogo.test.ts): la
 * prima de cada modelo se evalúa el día del catálogo y cada uno de estos días.
 */
export const DIAS_DE_CAMBIO_DE_PRIMA: readonly string[] = [ESCRITURA_DE_CACHE_GEMINI_4_DESDE];

/** ¿Es un modelo Gemini 4 (`gemini-4`, `gemini-4-carbon`…)? Sobre el id ya desnudo. */
function esGemini4(m: string): boolean {
  return /^gemini-4(?:-|$)/.test(m);
}

/** ¿Cobra Google la escritura de caché de este id (desnudo) a 1,25× el día de `at`? */
function esGemini4ConPrimaDeEscritura(m: string, at?: Date | number): boolean {
  return esGemini4(m) && diaUtc(at) >= ESCRITURA_DE_CACHE_GEMINI_4_DESDE;
}

/** El id en minúsculas y sin prefijo de pasarela (`openai/gpt-6-luna` → `gpt-6-luna`). */
function desnudo(model: string): string {
  const m = model.toLowerCase();
  const barra = m.lastIndexOf("/");
  return barra >= 0 ? m.slice(barra + 1) : m;
}

/**
 * ¿Es un GPT de OpenAI de la 5.6 en adelante (5.6, 5.7…, toda la familia 6 y
 * las que vengan)? Son los que cobran la escritura de caché a 1,25×.
 *
 * Fuente: https://developers.openai.com/api/docs/guides/prompt-caching
 * (consultada el 2026-09-27): «For GPT-5.6 and later, cache writes cost 1.25×
 * the standard, uncached input-token rate». La guía describe dos modos
 * (`prompt_cache_options.mode`: `implicit`, con el breakpoint al final del
 * último mensaje elegible, y `explicit`, sin escrituras si no hay breakpoints)
 * y NO dice cuál rige cuando la petición no pide ninguno; la tarifa de la
 * escritura es la misma en los dos. La tabla oficial de precios lo confirma
 * fila a fila con su columna «Cache
 * writes» (gpt-6-astra $12.50, gpt-6-sol $2.50, gpt-6-luna $0.125, la familia
 * 5.6 igual, sobre entradas de $10, $2 y $0.10). Antes de esto el patrón era
 * `^gpt-5\.6` y la familia gpt-6 salía a 1×: el gateway medía sus escrituras
 * un 20% por debajo de la factura.
 *
 * Por VERSIÓN, no por nombre, para que un gpt-6.1 o un gpt-7 no caigan en el
 * 1× por no estar en una lista: `gpt-4o`, `gpt-4.1`, `gpt-5`, `gpt-5-mini`,
 * `gpt-5.5` y `gpt-oss-*` siguen fuera.
 */
function esGptConPrimaDeEscritura(m: string): boolean {
  const v = /^gpt-(\d+)(?:\.(\d+))?(?![\d.])/.exec(m);
  if (!v) return false;
  const mayor = Number(v[1]);
  const menor = v[2] === undefined ? 0 : Number(v[2]);
  return mayor > 5 || (mayor === 5 && menor >= 6);
}

/**
 * Prima de escritura de caché por modelo, el día de `at` (por defecto, hoy).
 * OpenAI cachea la entrada pero no cobra por escribirla hasta la 5.5 (de la
 * 5.6 en adelante sí, 1,25×); el resto de OpenAI no tiene prima — cobrar
 * 1,25× sería inventar de más. Gemini tampoco, salvo Gemini 4 desde el
 * 2027-01-12 (1,25×: {@link ESCRITURA_DE_CACHE_GEMINI_4_DESDE}). Los
 * proveedores chinos (DeepSeek, Qwen, GLM) tampoco: su caché es implícita y
 * sin recargo de escritura. Se mira el id SIN prefijo de pasarela:
 * `openai/gpt-4o` no es Anthropic.
 */
export function primaDeEscritura(model: string, at?: Date | number): number {
  const m = desnudo(model);
  if (m.startsWith("gpt-") || m.startsWith("o1") || m.startsWith("o3") || m.startsWith("o4")) {
    return esGptConPrimaDeEscritura(m) ? PRIMA_ESCRITURA_CACHE : 1;
  }
  if (m.startsWith("gemini")) return esGemini4ConPrimaDeEscritura(m, at) ? PRIMA_ESCRITURA_CACHE : 1;
  if (m.startsWith("deepseek-") || m.startsWith("qwen") || m.startsWith("glm-")) return 1;
  return PRIMA_ESCRITURA_CACHE;
}

/**
 * La prima de escritura que el proveedor cobra POR SU CUENTA, marque o no
 * marque nadie la caché, el día de `at` (por defecto, hoy): 1,25× en los GPT
 * de la 5.6 en adelante y en Gemini 4 desde el 2027-01-12 («Caching stays
 * enabled by default. Without any request changes, eligible context is
 * written to the cache with a 5-minute TTL at the 1.25x write rate»), 1 en el
 * resto.
 *
 * Es otra pregunta que `primaDeEscritura`, y la diferencia vale dinero. En
 * Anthropic la escritura la PROVOCA quien pone `cache_control`: si la pone la
 * capa, la prima es coste de la capa y va solo al `actual`. En OpenAI la caché
 * es implícita: el proveedor escribe el prefijo en cada fallo, y la
 * `prompt_cache_key` que manda la capa solo enruta. Esa prima la habría pagado
 * igual la petición sin capa, así que va a los DOS lados (baseline y real): el
 * `actual` cuadra con la factura y el ahorro no se mueve ni un céntimo.
 */
export function primaDeEscrituraAutomatica(model: string, at?: Date | number): number {
  const m = desnudo(model);
  return esGptConPrimaDeEscritura(m) || esGemini4ConPrimaDeEscritura(m, at) ? PRIMA_ESCRITURA_CACHE : 1;
}

/**
 * Prima de escritura con TTL de 1 HORA. Es EXCLUSIVA de Anthropic: solo
 * Anthropic ofrece ese TTL y solo Anthropic emite su desglose. Donde no existe
 * devuelve la prima normal del modelo, no un 2× inventado.
 *
 * Por qué importa y no es un detalle: el simulador de sombra cobraba 2× la
 * escritura de 1h a TODO el mundo. Sobre un modelo de OpenAI eso mueve el punto
 * de equilibrio de la elisión de 0,111111 a 0,052632 — más del doble de
 * estricto— y la verja cerraría donde debería abrir.
 */
export function primaDeEscritura1h(model: string, at?: Date | number): number {
  const m = model.toLowerCase();
  if (m.startsWith("claude") || m.startsWith("anthropic/") || desnudo(m).startsWith("claude")) return PRIMA_ESCRITURA_CACHE_1H;
  return primaDeEscritura(model, at);
}
