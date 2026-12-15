import type { CostModel } from "../tokenizer/accounting.js";
import { precioDelUsuario } from "./precios-del-usuario.js";

/**
 * LIST PRICES PER MODEL.
 *
 * The layer reports savings in money, and money needs a price. This is the
 * built-in catalogue of published list prices, so the dollar figures mean
 * something without any configuration.
 *
 * ⚠️ A WRONG PRICE HERE IS WORSE THAN NO CATALOGUE. A model that is ABSENT falls
 * back to the illustrative default AND warns, so the customer knows that column
 * is not their invoice. A model that is PRESENT with the wrong price silences
 * that warning and hands over a confident, wrong number. So only models whose
 * published price is known with certainty belong here, and {@link PRECIOS_AL_DIA}
 * records when they were last checked.
 *
 * Prices are USD per 1,000 tokens — the unit of `CostModel` — even though
 * providers publish per million: 1M to 1K is a division by a thousand.
 *
 * `costModels` on the layer config ALWAYS wins over this. A customer with volume
 * discounts, negotiated rates or a different region sets their own and this
 * catalogue stays out of the way.
 */

// LA VERSIÓN DEL CATÁLOGO DE PRECIOS — cambia cada vez que cambia su contenido.
//
// Decisión del dueño (2026-09-29): la versión es el DÍA del último cambio de lo
// que describe (las filas de CATALOGO, sus tramos y vetos, las primas de
// escritura, las tarifas de tier y la clasificación de razonamiento), no el día
// en que alguien releyó una página. Los extractos (`version_precios`), el recibo
// del gateway y la calculadora de la web citan esta fecha: si dos cálculos
// distintos llevan la misma etiqueta, la etiqueta no demuestra nada.
//
// Cuándo se consultó cada fuente sigue en su sitio: el comentario de cada fila
// y el `consultado` de cada tarifa de tier. La fecha de aquí puede ser más
// reciente que muchas de esas lecturas.
//
// La verja: test/version-del-catalogo.test.ts calcula una huella sha256 de todo
// ese contenido y la compara con HUELLAS_DEL_CATALOGO. Si el contenido cambia
// sin subir esta fecha, el test falla y dice qué hacer. La regla entera:
// docs/VERSION-DEL-CATALOGO.md.
//
// Historia:
//   · 2026-09-27 — el catálogo de 2026 con fechas de vigencia (#333), la última
//     vez que se movió esta fecha antes de la regla.
//   · 2026-09-28 — se quita claude-3-haiku (#373). La fecha NO se movió: el
//     contenido de «2026-09-27» dejó de ser uno solo.
//   · 2026-09-29 — fila propia de claude-sonnet-5-5 (#399), y la versión se
//     sube por contenido desde hoy. Primera versión con huella.
//   · 2026-11-19 — filas propias de claude-fable-5-2 y gemini-2.5-flash-lite
//     (N5 de la auditoría), con su fila de lote de Anthropic y su fila Flex de
//     Google en TARIFAS_DE_TIER y su clasificación de razonamiento. Sin haber
//     salido aún, la misma versión recoge también (A2-22) el fin del precio
//     promocional de gpt-5.6-sol: sus filas Flex y Batch rigen hasta el
//     2026-11-30 (antes, el 2026-11-21). Y (A2-6)
//     la lectura de caché de claude-sonnet-5-5, a 0,05× desde el 2026-10-07:
//     $0.10/MTok en estándar y $0.05 en lote, no $0.20 y $0.10. Y (A2-5) filas
//     propias de gpt-5.1, gpt-6.1-sol, gpt-6.1-terra, gpt-6.2-sol,
//     gpt-6.2-astra y la familia Gemini 4 (con el tramo del 1-dic de Carbon y
//     Argon), con sus filas Flex/Batch y su clasificación de razonamiento.
//   · 2026-12-14 — fila propia de claude-haiku-5-5 (1.2.9), con su tramo por
//     LONGITUD DEL PROMPT (más de 100.000 tokens de prompt: 5× en entrada,
//     lectura y salida; TRAMOS_POR_LONGITUD, que entra en la huella desde hoy),
//     su fila de lote de Anthropic y su clasificación de razonamiento. Las
//     filas de claude-fable-5-2, claude-opus-5-5 y claude-sonnet-5-5 se
//     releyeron ese día contra la misma página y no cambian.
//     Y, por subir la versión pasado el 1-dic: la fila de gemini-4-carbon y
//     gemini-4-argon pasa a ser el precio que rige desde ese día ($4 / $20 /
//     $0.20, ya anunciado y tarifado así desde el 1-dic; releído hoy) y el de
//     noviembre queda como tramo anterior (TRAMOS_ANTERIORES). Ninguna
//     petición cambia de precio: ni las de antes del 1-dic ni las de después.
//   · 2026-12-15 — gpt-5.6-sol sube a $5 / $0.50 / $30 desde el 2026-12-01
//     (acabó su precio promocional el 30-nov; la fila de $4 / $0.40 / $20 se
//     quedó sin tocar y tarifaba diciembre por debajo de la factura: V1 de la
//     auditoría del 15-12). La FECHA del corte es INFERIDA, no citada: el
//     2026-11-19 la página decía «GPT-5.6 Sol's promotional pricing is
//     available until November 30, 2026» y el 2026-12-15 da $5 sin promoción;
//     ninguna página oficial dice que el $5 empezara el 1-dic (ver la fila).
//     La fila es el precio nuevo y el promocional queda
//     como tramo anterior; sus filas Flex y Batch, igual ($2.50 / $0.25 /
//     $3.125 / $15 desde el 1-dic, con la de noviembre en
//     TARIFAS_DE_TIER_ANTERIORES, que entra en la huella desde hoy). Las filas
//     Flex de gemini-4-carbon y gemini-4-argon, que caducaban el 30-nov sin
//     relevo, reciben el de diciembre ($2.00 / $10.00 / $0.10). Y la lectura
//     de caché de deepseek-flash y deepseek-v4-pro pasa a su precio de PUNTA
//     ($0.006 y $0.044), como el resto de su fila: la página ya no la publica
//     igual en las dos franjas (V2). Y las filas Flex de gemini-3.8-flash y
//     gemini-3.6-flash, que caducaban el 31-dic sin relevo, reciben la de 2027
//     ($0.75 / $3.75 / $0.075 desde el 2027-01-01, publicada ya en su página;
//     la de 2026 pasa a TARIFAS_DE_TIER_ANTERIORES). Y gemini-3.7-flash se
//     RETIRA del catálogo desde el 2027-01-01, a propósito: la página de
//     precios ya no lo lista y la de retiradas (releída el 2026-12-15) dice
//     que sus peticiones van a gemini-3.8-flash, sin decir a qué precio. Sus
//     filas de 2026 (estándar y Flex) siguen tarifando hasta el 2026-12-31;
//     su tramo estándar de 2027 ($1.50 / $7.50 / $0.15, leído el 2026-09-27)
//     SALE, porque ninguna página oficial viva lo publica ya, y no se tarifa
//     con el precio de 3.8 (sería una inferencia, no una fuente). Desde el
//     1-ene su tráfico no se tarifa («not metered» en el gateway; precio
//     ilustrativo, `estimated`, en el SDK) y no acredita nada. Un precio
//     puesto a mano (BVSALA_PRICES_FILE) tampoco lo tarifa: ese fichero solo
//     vale para ids SIN clave, y el gateway, el arranque y el doctor lo dicen
//     así (`sinPrecioDeCatalogo`, `filaDeCatalogo`). Para seguir midiendo, se
//     pide gemini-3.8-flash, que es adonde Google lo enruta.
//     Sin haber salido aún, la misma versión corrige (revisión del 15-12) dos
//     filas Gemini que ya estaban mal antes de ella, con la misma regla:
//     · gemini-2.5-pro desde el 2026-12-01 al precio de gemini-3.8-flash
//       ($0.75 / $3.75 / $0.075 en 2026 y $1.50 / $7.50 / $0.15 desde el
//       2027-01-01; Flex, la mitad): la página de retiradas dice «API requests
//       to `gemini-2.5-pro` automatically route to the replacement model,
//       `gemini-3.8-flash`, at Gemini 3.8 Flash rates» y «Effective December
//       1, 2026». La fila de $1.25 / $10 / $0.125 queda como tramo anterior,
//       hasta el 30-nov: noviembre no cambia. Diciembre se tarifaba un 67 % de
//       más en entrada y caché y un 167 % de más en salida.
//     · gemini-3.5-flash SALE del catálogo: la página de precios ya no lo
//       lista, y la de retiradas dice que sus peticiones van a
//       gemini-3.6-flash, sin precio. Retirado desde el 2026-10-08, el día de
//       la nota oficial de Google que lo anuncia ya enrutado (la página de
//       retiradas no da fecha). Como ese día es anterior a esta versión, la
//       fila no puede quedarse en CATALOGO (que enseña lo que se cobra el día
//       PRECIOS_AL_DIA): pasa a CLAVES_RETIRADAS, que el catálogo sigue
//       conociendo sin precio (como gemini-3.7-flash desde el 1-ene), con su
//       retirada anotada en RETIRADAS (scripts/contraste-catalogo.ts). Ver el
//       comentario en su sitio, entre las filas Gemini. La MISMA nota del
//       2026-10-08 retira también gemini-3.7-flash, que aquí conserva precio
//       hasta el 31-dic: su fecha está PENDIENTE de decisión (ver ese
//       comentario).
//     Y gemini-2.5-flash, que Google enruta a gemini-3.5-flash-lite «at Gemini
//     3.5 Flash-Lite rates» desde el 2026-12-01: su fila estándar ya coincidía
//     y no cambia; su fila Flex lee la caché a $0.02 desde ese día (la de 3.5
//     Flash-Lite), no a $0.03. Y gemini-4-argon, que Google enruta a
//     gemini-4-carbon «at Gemini 4 Carbon rates» desde el 2026-12-15: sus
//     filas ya eran las de Carbon y no cambian; queda registrado, como los
//     otros dos, en ENRUTADOS (scripts/contraste-catalogo.ts).

/**
 * Version of this price catalogue: the UTC day its content last changed (rows,
 * announced price steps, cache-write premiums, tier rates). Two computations
 * citing the same version were priced with the same content.
 */
export const PRECIOS_AL_DIA = "2026-12-15";

/**
 * Huella sha256 del contenido de cada versión desde que existe la regla, en
 * orden. Solo se AÑADE: la huella de una versión ya publicada no se reescribe
 * nunca, porque hay extractos que citan esa versión con ese contenido. La de
 * {@link PRECIOS_AL_DIA} es la última. Qué entra en la huella, y por qué: el
 * test `test/version-del-catalogo.test.ts` y docs/VERSION-DEL-CATALOGO.md.
 */
export const HUELLAS_DEL_CATALOGO: Readonly<Record<string, string>> = {
  "2026-09-29": "bfbf91f324c7a3c7319db6c816cb7cce545f4a285e1ff0ad4ac9f1b706634a2e",
  "2026-11-03": "e14ffe5559e35c21f2bbb5d4e42639dc2b80cb262cdb2bd6fd27efdc475ee6d8",
  "2026-11-19": "60e7d0dfbc851948a585c78ab47556f0e848d7ce97ddb07bacd9cfa00d2fab8f",
  "2026-12-14": "fd74406284bdd33901c49d522008c5f09b87a8adbe6c99a1de8f085310ef2d7c",
  "2026-12-15": "0229cc1e92915d23d50084110fdc161fd1bb2891f7735efc90ca133910bb4f52",
};

/**
 * Key = the model id as the provider publishes it, without a vendor prefix.
 * Lookup tries the exact id, then the id without its provider prefix, then the
 * LONGEST matching prefix — so `gpt-4o-2024-08-06` inherits `gpt-4o` without
 * having to enumerate every dated snapshot.
 *
 * These are the rows in force on {@link PRECIOS_AL_DIA}. A price change a
 * provider has already announced is applied by {@link precioDeLista} from its
 * effective date, so a request is always priced at the rate of its own day.
 */
export const CATALOGO: Readonly<Record<string, CostModel>> = {
  // ── OpenAI ────────────────────────────────────────────────────────────────
  // `cachedInputPer1k`: OpenAI bills cached input at 50% on the 4o/4.1 family.
  // Where it is not documented the field is omitted rather than guessed: without
  // it the accountant treats those tokens as normal input, which is the safe
  // side — it never inflates the reported saving.
  "gpt-4.1":       { inputPer1k: 0.002,   outputPer1k: 0.008,  cachedInputPer1k: 0.0005   },
  "gpt-4.1-mini":  { inputPer1k: 0.0004,  outputPer1k: 0.0016, cachedInputPer1k: 0.0001   },
  "gpt-4.1-nano":  { inputPer1k: 0.0001,  outputPer1k: 0.0004, cachedInputPer1k: 0.000025 },
  "gpt-4o":        { inputPer1k: 0.0025,  outputPer1k: 0.01,   cachedInputPer1k: 0.00125  },
  "gpt-4o-mini":   { inputPer1k: 0.00015, outputPer1k: 0.0006, cachedInputPer1k: 0.000075 },
  "gpt-4-turbo":   { inputPer1k: 0.01,    outputPer1k: 0.03 },
  "gpt-4":         { inputPer1k: 0.03,    outputPer1k: 0.06 },
  "gpt-3.5-turbo": { inputPer1k: 0.0005,  outputPer1k: 0.0015 },

  // Revisión del 2026-09-27 contra la tabla «Standard» OFICIAL
  // (https://developers.openai.com/api/docs/pricing): gpt-4.1, 4.1-mini,
  // 4.1-nano, 4o, 4o-mini, gpt-4-turbo (-2024-04-09), gpt-4 (-0613),
  // gpt-3.5-turbo, gpt-5, 5-mini, 5-nano, 5.2, 5.3-codex, 5.4, 5.4-mini,
  // 5.4-nano, 5.5, la familia 5.6 y la serie o coinciden con sus filas. Las
  // codex de 5, 5.1 y 5.2 y gpt-5.1-thinking ya no figuran en esa tabla:
  // conservan su verificación anterior.
  //
  // Fuera a propósito, aunque la página los publica: los pro (gpt-5-pro a
  // gpt-5.5-pro, salida de $120 a $180 por 1M: pasan el techo de salida del
  // ingest, como o1-pro) y los de la tabla aparte «Cyber models» (gpt-5.5-cyber
  // y gpt-5.6-cyber, $12.50 / $1.25 / $75; el changelog oficial dice que su
  // acceso se aprueba aparte, por el programa Daybreak Red). Ninguno lleva fila
  // y los que heredarían la de su pariente están vetados en SIN_FILA_PROPIA,
  // más abajo: caen al respaldo ilustrativo, que avisa.
  //
  // La familia gpt-5 (checked 2026-08-24 against the AI Gateway's `/models`).
  // Cache reads bill at 10% of input here — not the 50% of the 4o family.
  // EVERY visible `gpt-5.x` is listed explicitly on purpose: the separator
  // guard treats `.` as a separator, so a missing `gpt-5.7` would silently
  // inherit `gpt-5`'s price instead of warning — and 5.2/5.4/5.5 already
  // proved the price MOVES between minor versions.
  "gpt-5":              { inputPer1k: 0.00125,  outputPer1k: 0.01,     cachedInputPer1k: 0.000125  },
  "gpt-5-codex":        { inputPer1k: 0.00125,  outputPer1k: 0.01,     cachedInputPer1k: 0.000125  },
  "gpt-5-mini":         { inputPer1k: 0.00025,  outputPer1k: 0.002,    cachedInputPer1k: 0.000025  },
  "gpt-5-nano":         { inputPer1k: 0.00005,  outputPer1k: 0.0004,   cachedInputPer1k: 0.000005  },
  // gpt-5.1 a secas: $1.25 / $0.125 / $10 en la tabla «Standard» oficial
  // (consultada el 2026-11-19, A2-5), la misma lista que gpt-5. Sin esta fila
  // caía al respaldo ilustrativo: la versión menor no hereda la de gpt-5.
  "gpt-5.1":            { inputPer1k: 0.00125,  outputPer1k: 0.01,     cachedInputPer1k: 0.000125  },
  "gpt-5.1-codex":      { inputPer1k: 0.00125,  outputPer1k: 0.01,     cachedInputPer1k: 0.000125  },
  "gpt-5.1-codex-max":  { inputPer1k: 0.00125,  outputPer1k: 0.01,     cachedInputPer1k: 0.000125  },
  "gpt-5.1-codex-mini": { inputPer1k: 0.00025,  outputPer1k: 0.002,    cachedInputPer1k: 0.000025  },
  "gpt-5.1-thinking":   { inputPer1k: 0.00125,  outputPer1k: 0.01,     cachedInputPer1k: 0.000125  },
  "gpt-5.2":            { inputPer1k: 0.00175,  outputPer1k: 0.014,    cachedInputPer1k: 0.000175  },
  "gpt-5.2-codex":      { inputPer1k: 0.00175,  outputPer1k: 0.014,    cachedInputPer1k: 0.000175  },
  "gpt-5.3-codex":      { inputPer1k: 0.00175,  outputPer1k: 0.014,    cachedInputPer1k: 0.000175  },
  "gpt-5.4":            { inputPer1k: 0.0025,   outputPer1k: 0.015,    cachedInputPer1k: 0.00025   },
  "gpt-5.4-mini":       { inputPer1k: 0.00075,  outputPer1k: 0.0045,   cachedInputPer1k: 0.000075  },
  "gpt-5.4-nano":       { inputPer1k: 0.0002,   outputPer1k: 0.00125,  cachedInputPer1k: 0.00002   },
  "gpt-5.5":            { inputPer1k: 0.005,    outputPer1k: 0.03,     cachedInputPer1k: 0.0005    },
  "gpt-5.6-luna":       { inputPer1k: 0.0002,   outputPer1k: 0.0012,   cachedInputPer1k: 0.00002   },
  // sol: el precio que rige desde el 2026-12-01, cuando acabó el promocional
  // ($4 / $0.40 / $20, ahora en TRAMOS_ANTERIORES). OJO, la fecha del corte es
  // una INFERENCIA, no una cita: la página decía el 2026-11-19 «GPT-5.6 Sol's
  // promotional pricing is available until November 30, 2026» y el 2026-12-15
  // da $5 sin promoción, pero ni la página de precios, ni la del modelo, ni el
  // changelog (releídos el 2026-12-15) dicen que el $5 empezara el 1-dic. Se
  // toma el día siguiente al fin anunciado de la promoción. Leído el 2026-12-15 en la
  // página OFICIAL de precios de OpenAI (https://developers.openai.com/api/docs/pricing,
  // versión `.md` descargada tal cual), tabla «Standard pricing data»: «|
  // gpt-5.6-sol | $5.00 | $30.00 | $0.50 | $6.25 | $12.50 | $10.00 | $45.00 |
  // $1.00 | $12.50 | $25.00 |» (entrada, salida, entrada cacheada, escritura de
  // 30 min y de 12 h del contexto corto, y lo mismo del largo). La del modelo
  // (https://developers.openai.com/api/docs/models/gpt-5.6-sol, el mismo día)
  // dice lo mismo: «Input | $5», «Cached input | $0.5», «Cache writes |
  // $6.25», «Output | $30». La escritura de 30 min (1,25×) la pone
  // `primaDeEscritura`; la de 12 h (2,5×) y el contexto largo («Prompts with
  // >272K input tokens are priced at 2x input and 1.5x output for the full
  // request») quedan fuera de la fila, como en gpt-6: tarifarlos al corto
  // infra-mide los dos lados por igual. Es también el precio de ANTES de la
  // promoción: el changelog oficial (https://developers.openai.com/api/docs/changelog,
  // «Aug 21») dice «GPT-5.6 Sol now costs $4 per million input tokens and $20
  // per million output tokens, representing 20% lower input pricing and 33%
  // lower output pricing». Ese tramo previo (del 2026-07-09 al 2026-08-20) no
  // se modela: ninguna petición de entonces se valora hoy, y la fila de
  // entonces tarifaría ese tráfico al promocional, por debajo, nunca por encima.
  // Hasta la versión 2026-12-14 esta fila decía $4 / $20 / $0.40 y tarifaba
  // diciembre un 20 % corto de entrada y un 33 % corto de salida (V1 de la
  // auditoría del 15-12).
  "gpt-5.6-sol":        { inputPer1k: 0.005,    outputPer1k: 0.03,     cachedInputPer1k: 0.0005    },
  "gpt-5.6-terra":      { inputPer1k: 0.002,    outputPer1k: 0.012,    cachedInputPer1k: 0.0002    },
  // (Revisadas el 2026-09-27 contra la tabla «Standard» oficial: 5.6-luna
  // $0.20 / $0.02 / $1.20, 5.6-terra $2 / $0.20 / $12. Releídas el 2026-12-15
  // en la misma tabla, sin cambios: «| gpt-5.6-terra | $2.00 | $12.00 | $0.20
  // |…» y «| gpt-5.6-luna | $0.20 | $1.20 | $0.02 |…». El precio promocional
  // de 5.6-sol —«at least through November 21, 2026» el 2026-09-27, «until
  // November 30, 2026» el 2026-11-19— ya no figura en la página.)

  // La familia gpt-6. Verificada el 2026-09-27 contra la página OFICIAL de
  // precios de OpenAI (https://developers.openai.com/api/docs/pricing, tabla
  // «Standard», columnas de contexto corto, USD por 1M): astra $10 / $1.00 /
  // $50; sol $2 / $0.20 / $10; luna $0.10 / $0.01 / $0.50 (entrada / entrada
  // cacheada / salida). La misma tabla publica la escritura de caché a 1,25×
  // la entrada ($12.50 / $2.50 / $0.125), que NO va en la fila: la pone
  // `primaDeEscritura` (primas.ts), igual que en gpt-5.6. Lanzamientos según
  // el changelog oficial (https://developers.openai.com/api/docs/changelog,
  // consultado el 2026-09-27): astra el 2026-09-03, sol y luna el 2026-09-22.
  // Fuera de la fila, como en gpt-5.5: por encima de 272K tokens de entrada
  // OpenAI cobra la petición ENTERA a 2× entrada y caché y 1,5× salida
  // (https://developers.openai.com/api/docs/models/gpt-6-luna). Tarifar ese
  // tramo al precio corto infra-mide los dos lados por igual; no infla nada.
  "gpt-6-astra":        { inputPer1k: 0.01,     outputPer1k: 0.05,     cachedInputPer1k: 0.001     },
  "gpt-6-sol":          { inputPer1k: 0.002,    outputPer1k: 0.01,     cachedInputPer1k: 0.0002    },
  "gpt-6-luna":         { inputPer1k: 0.0001,   outputPer1k: 0.0005,   cachedInputPer1k: 0.00001   },
  // gpt-6.1 y gpt-6.2 (A2-5). Verificadas el 2026-11-19 contra la tabla
  // «Standard» OFICIAL (https://developers.openai.com/api/docs/pricing, versión
  // `.md` descargada tal cual; columnas de contexto corto, «≤272K input
  // tokens», USD por 1M, entrada / salida / entrada cacheada): 6.2-astra $8 /
  // $40 / $0.40; 6.2-sol y 6.1-sol $2 / $10 / $0.10; 6.1-terra $1 / $5 /
  // $0.05. OJO: la lectura cacheada es el 5 % de la entrada, no el 10 % de
  // gpt-6 y gpt-5.6. La escritura de 30 min es 1,25× la entrada y la pone
  // `primaDeEscritura`, como en gpt-6. Fuera de la fila, como en gpt-6: el
  // contexto largo (2× entrada y caché, 1,5× salida; tarifarlo al corto
  // infra-mide los dos lados por igual), Fast, Ultrafast y los descuentos de
  // las peticiones en segundo plano. Sin estas filas su tráfico caía al
  // respaldo ilustrativo: gpt-6.2-sol se medía unas cuatro veces por debajo de
  // la factura.
  "gpt-6.2-astra":      { inputPer1k: 0.008,    outputPer1k: 0.04,     cachedInputPer1k: 0.0004    },
  "gpt-6.2-sol":        { inputPer1k: 0.002,    outputPer1k: 0.01,     cachedInputPer1k: 0.0001    },
  "gpt-6.1-sol":        { inputPer1k: 0.002,    outputPer1k: 0.01,     cachedInputPer1k: 0.0001    },
  "gpt-6.1-terra":      { inputPer1k: 0.001,    outputPer1k: 0.005,    cachedInputPer1k: 0.00005   },

  // La serie o (razonamiento). Verificada el 2026-09-25 contra la página oficial
  // de precios de OpenAI (developers.openai.com/api/docs/pricing, tabla
  // «Standard», USD por 1M: o3 $2 / $0.50 / $8; o3-mini $1.10 / $0.55 / $4.40;
  // o4-mini $1.10 / $0.275 / $4.40; o3-pro $20 / sin precio cacheado / $80) y,
  // el mismo día, contra la referencia del vigía de precios (hoy el contraste
  // semanal, scripts/contraste-catalogo.ts: model_prices_and_context_window.json
  // de BerriAI/litellm), que da las mismas cifras. o3-pro NO lleva precio de lectura porque la tabla oficial no lo
  // publica: sin él, sus tokens cacheados se tarifan a entrada, el lado que no
  // infla nada.
  //
  // Lo que se queda FUERA a propósito, aunque el tokenizador lo mapee a o200k:
  //   · o1: la tabla oficial dice $15 / $7.50 / $60 (hay fuente), pero su
  //     lectura de caché (0,0075 por 1K) supera TECHO_PRECIO_LECTURA_PER_1K
  //     (0,002, apps/web/lib/metering/techo-precio-lectura.ts), y el invariante
  //     de techo-precio-lectura.test.ts exige que ese techo sea ≥ el MAYOR
  //     cachedInputPer1k de este catálogo. Ese techo es además el recorte del
  //     suelo de la elisión que impide tarifar un borrado de Anthropic a precio
  //     de entrada. Con la fila, o se sube el techo para TODOS (verja más
  //     floja) o se rompe el invariante. Sin subirlo, o1 se podría MEDIR igual
  //     (los registros medidos no tienen techo) y sus referencias fuera de techo
  //     se degradarían a estimated, no darían un 400: es decisión del dueño.
  //   · o1-pro ($150 / $600): su salida supera TECHO_PRECIO_SALIDA_PER_1K (0,08
  //     por 1K) y su invariante gemelo en el mismo test. Mismo motivo.
  //   · o1-mini: ya no figura en la tabla oficial ni en la referencia del vigía.
  //     Sin fuente no hay fila.
  // Ninguna de las tres puede heredar de otra fila (no existe clave `o1`), así
  // que siguen sin precio y el gateway lo dice en su log.
  "o3":      { inputPer1k: 0.002,  outputPer1k: 0.008,  cachedInputPer1k: 0.0005   },
  "o3-mini": { inputPer1k: 0.0011, outputPer1k: 0.0044, cachedInputPer1k: 0.00055  },
  "o3-pro":  { inputPer1k: 0.02,   outputPer1k: 0.08 },
  "o4-mini": { inputPer1k: 0.0011, outputPer1k: 0.0044, cachedInputPer1k: 0.000275 },

  // ── Anthropic ─────────────────────────────────────────────────────────────
  // Anthropic bills a cache read at 10% of the input rate.
  //
  // Toda fila de la generación 4.5 en adelante (Opus 4.5–5.5, Sonnet 4.5–5,
  // Haiku 4.5, Fable/Mythos 5 y 5.1) y Opus 4, Sonnet 4 y Haiku 3.5 se
  // revisaron el 2026-09-27 contra la tabla oficial
  // (https://platform.claude.com/docs/en/about-claude/pricing) y coinciden.
  // Sonnet 5 sigue a $2/$10: la nota 3 de esa tabla dice que el precio de
  // lanzamiento pasó a ser el estándar y la subida a $3/$15 del 2026-09-01 no
  // ocurre. Claude 3.5 Sonnet, 3 Opus y 3 Haiku ya no figuran en esa tabla:
  // conservan su verificación anterior.
  //
  // The 4.5+ Opus generation is listed EXPLICITLY because prefix inheritance
  // here is a 3x LIE: `claude-opus-4-5` would inherit `claude-opus-4`'s
  // $15/$75 while the whole 4.5–5 generation bills $5/$25 (checked 2026-08-24
  // against the AI Gateway's `/models`; matches Anthropic's published cut).
  // This is exactly the traffic a `bvsala claude` gateway meters, so the
  // wrong price would land straight on a customer's panel.
  "claude-opus-4-5":   { inputPer1k: 0.005,  outputPer1k: 0.025, cachedInputPer1k: 0.0005  },
  "claude-opus-4-6":   { inputPer1k: 0.005,  outputPer1k: 0.025, cachedInputPer1k: 0.0005  },
  "claude-opus-4-7":   { inputPer1k: 0.005,  outputPer1k: 0.025, cachedInputPer1k: 0.0005  },
  "claude-opus-4-8":   { inputPer1k: 0.005,  outputPer1k: 0.025, cachedInputPer1k: 0.0005  },
  "claude-opus-5":     { inputPer1k: 0.005,  outputPer1k: 0.025, cachedInputPer1k: 0.0005  },
  // Opus 5.5 NO comparte lista con Opus 5: $4 de entrada, $20 de salida y la
  // LECTURA de caché a 0,05× de la entrada ($0.20/MTok, nota 2 de la tabla),
  // ni el 10% de la casa ni el 0,025× de Fable 5.1. Verificado el 2026-09-27
  // contra la página OFICIAL de precios de Anthropic
  // (https://platform.claude.com/docs/en/about-claude/pricing: «Claude Opus
  // 5.5 | $4 / MTok | $5 / MTok | $8 / MTok | $0.20 / MTok | $20 / MTok»; las
  // escrituras de 5 min y 1 h son 1,25× y 2×, las de `primas.ts`). Sin esta
  // fila el tráfico de Opus 5.5 caía al respaldo ilustrativo (la herencia por
  // versión menor corta `claude-opus-5-5` → `claude-opus-5` a propósito), y
  // con la de Opus 5 se habría medido un 25% más cara de entrada y salida y
  // 2,5 veces más cara de lectura.
  "claude-opus-5-5":   { inputPer1k: 0.004,  outputPer1k: 0.02,  cachedInputPer1k: 0.0002  },
  "claude-opus-4":     { inputPer1k: 0.015,  outputPer1k: 0.075, cachedInputPer1k: 0.0015  },
  "claude-sonnet-4-5": { inputPer1k: 0.003,  outputPer1k: 0.015, cachedInputPer1k: 0.0003  },
  "claude-sonnet-4-6": { inputPer1k: 0.003,  outputPer1k: 0.015, cachedInputPer1k: 0.0003  },
  "claude-sonnet-5":   { inputPer1k: 0.002,  outputPer1k: 0.01,  cachedInputPer1k: 0.0002  },
  // Sonnet 5.5 (lanzado el 2026-09-28, id `claude-sonnet-5-5`, sin fecha: su
  // alias es el mismo id) comparte entrada y salida con Sonnet 5 ($2 / $10) y
  // lee la caché a 0,05× de la entrada ($0.10/MTok), como Opus 5.5. El
  // 2026-09-29 la página oficial decía $0.20 (0,1×, la lista de Sonnet 5); el
  // 2026-10-07 Anthropic la bajó (release notes: «We've lowered the price of
  // prompt cache reads on Claude Sonnet 5.5 from $0.20 USD to $0.10 USD per
  // million tokens: 0.05x the base input price instead of 0.1x. Cache writes
  // and all other prices are unchanged»). Verificado el 2026-11-19 contra la
  // página OFICIAL de precios de Anthropic
  // (https://platform.claude.com/docs/en/about-claude/pricing: «Claude Sonnet
  // 5.5 | $2 / MTok | $2.50 / MTok | $4 / MTok | $0.10 / MTok² | $10 / MTok»,
  // nota 2: «Cache hits and refreshes on Claude Opus 5.5 and Claude Sonnet 5.5
  // are priced at 0.05x the base input price»; sin tramo de contexto largo; las
  // escrituras de 5 min y 1 h son 1,25× y 2×, las de `primas.ts`). Con la
  // lectura al doble, el gasto `measured` de una petición con 9.000 de sus
  // 10.000 tokens de entrada leídos de la caché salía un 18 % por encima de la
  // factura (A2-6). Lo que no se puede escribir aquí: entre el 2026-09-28 y el
  // 2026-10-06 la lectura costó $0.20, y la vigencia solo admite tramos FUTUROS
  // detrás de la fila; una petición de esos nueve días valorada hoy con su fecha
  // sale con la lectura a $0.10. Sin esta fila su tráfico caía al respaldo
  // ilustrativo (la herencia por versión menor corta `claude-sonnet-5-5` →
  // `claude-sonnet-5` a propósito) y su repetición nunca podía ser `reference`.
  "claude-sonnet-5-5": { inputPer1k: 0.002,  outputPer1k: 0.01,  cachedInputPer1k: 0.0001  },
  "claude-fable-5":    { inputPer1k: 0.01,  outputPer1k: 0.05,  cachedInputPer1k: 0.001   },
  // La generación 5.1 de Fable/Mythos factura la LECTURA de caché a 0.025x de
  // la entrada, no al 10% de la casa ($0.25/MTok con entrada a $10) — verificado
  // 2026-09-06 contra la página oficial de prompt caching de Anthropic. Sin
  // estas filas el tráfico 5.1 caería al respaldo ilustrativo (la herencia por
  // versión menor corta a propósito), y con una fila «heredada» del 10% se
  // mediría la lectura 4x más cara de lo real — directo al panel del cliente.
  "claude-fable-5-1":  { inputPer1k: 0.01,   outputPer1k: 0.05,  cachedInputPer1k: 0.00025 },
  "claude-mythos-5-1": { inputPer1k: 0.01,   outputPer1k: 0.05,  cachedInputPer1k: 0.00025 },
  // Fable 5.2 (id `claude-fable-5-2`, sin fecha; lanzado el 2026-11-09) es MÁS
  // BARATO que 5.1 y no comparte lista con ninguna fila: $8 de entrada, $40 de
  // salida y la LECTURA de caché a 0,025× de la entrada ($0.20/MTok, nota 1 de
  // la tabla), como 5.1. Verificado el 2026-11-19 contra la página OFICIAL de
  // precios de Anthropic (https://platform.claude.com/docs/en/about-claude/pricing:
  // «Claude Fable 5.2 | $8 / MTok | $10 / MTok | $16 / MTok | $0.20 / MTok |
  // $40 / MTok»; las escrituras de 5 min y 1 h son 1,25× y 2×, las de
  // `primas.ts`) y contra la del modelo
  // (https://platform.claude.com/docs/en/models/fable-5-2/overview). Contexto de
  // 1M a precio estándar («Claude 4.6 and later models … include the full 1M
  // token context window at standard pricing»): no hay tramo largo. Fuera de
  // la fila, como en Opus 5.5: el modo rápido ($16 / $80) y el 1,1× de
  // `inference_geo: "us"`; tarifar esas peticiones a la lista estándar
  // infra-mide los dos lados por igual y no infla nada. Sin esta fila su tráfico
  // caía al respaldo ilustrativo y salía `estimated` (N5, auditoría del
  // 2026-11-19): la herencia por versión menor corta `claude-fable-5-2` →
  // `claude-fable-5` a propósito, y con la de 5 se habría medido un 25 % más
  // cara de entrada y salida y 5 veces más cara de lectura.
  "claude-fable-5-2":  { inputPer1k: 0.008,  outputPer1k: 0.04,  cachedInputPer1k: 0.0002  },
  // Mythos 5 comparte lista con Fable 5 (misma tabla oficial): lectura al 10%.
  "claude-mythos-5":   { inputPer1k: 0.01,   outputPer1k: 0.05,  cachedInputPer1k: 0.001   },
  "claude-sonnet-4":   { inputPer1k: 0.003,  outputPer1k: 0.015, cachedInputPer1k: 0.0003  },
  "claude-haiku-4-5":  { inputPer1k: 0.001,  outputPer1k: 0.005, cachedInputPer1k: 0.0001  },
  // Haiku 5.5 (id `claude-haiku-5-5`, sin fecha) NO comparte lista con Haiku
  // 4.5: es diez veces más barato y es el único modelo de Anthropic que se
  // factura POR LONGITUD DEL PROMPT. Verificado el 2026-12-14 contra la página
  // OFICIAL de precios de Anthropic
  // (https://platform.claude.com/docs/en/about-claude/pricing, tabla «Model
  // pricing»: «Claude Haiku 5.5 (for prompts up to 100,000 tokens) | $0.10 /
  // MTok | $0.125 / MTok | $0.20 / MTok | $0.01 / MTok | $0.50 / MTok» y
  // «Claude Haiku 5.5 (for prompts over 100,000 tokens) | $0.50 / MTok |
  // $0.625 / MTok | $1 / MTok | $0.05 / MTok | $2.50 / MTok»; las escrituras de
  // 5 min y 1 h son 1,25× y 2× en los dos tramos, las de `primas.ts`; la
  // lectura es el 0,1× de la casa en los dos).
  //
  // ESTA fila es el tramo CORTO (prompt de hasta 100.000 tokens). El largo vive
  // en TRAMOS_POR_LONGITUD, más abajo, y lo aplica `precioDeLista(model, at,
  // tokensDelPrompt)` cuando quien tarifa le pasa la longitud del prompt. Quien
  // NO se la pasa tarifa al corto: en una petición de más de 100.000 tokens
  // mide los dos lados (coste y ahorro) cinco veces por debajo de la factura,
  // nunca por encima. Fuera de la fila, como en las demás: el 1,1× de
  // `inference_geo: "us"`. Sin esta fila su tráfico caía a «no medido» en el
  // gateway (la herencia por versión menor corta `claude-haiku-5-5` →
  // `claude-haiku-4-5` a propósito), y con la de 4.5 se habría medido diez
  // veces más caro.
  "claude-haiku-5-5":  { inputPer1k: 0.0001, outputPer1k: 0.0005, cachedInputPer1k: 0.00001 },
  "claude-3-5-sonnet": { inputPer1k: 0.003,  outputPer1k: 0.015, cachedInputPer1k: 0.0003  },
  "claude-3-5-haiku":  { inputPer1k: 0.0008, outputPer1k: 0.004, cachedInputPer1k: 0.00008 },
  "claude-3-opus":     { inputPer1k: 0.015,  outputPer1k: 0.075, cachedInputPer1k: 0.0015  },
  // `claude-3-haiku` ya NO tiene fila. Anthropic lo retiró del API el
  // 2026-04-20 (anunciado el 2026-02-19; sustituto recomendado
  // claude-haiku-4-5-20251001): https://platform.claude.com/docs/en/about-claude/model-deprecations,
  // consultada el 2026-09-28. Un id retirado no recibe tráfico de nadie que
  // facture, y una fila sin tráfico es una cifra que nadie revisa. Si un
  // cliente aún lo manda, se trata como cualquier modelo fuera de catálogo:
  // precio ilustrativo con aviso y sin referencia comisionable
  // (test/medido-por-referencia.test.ts, «claude-3-haiku, retirado»). Ningún
  // otro id hereda nada: ninguna clave es prefijo de `claude-3-haiku`.

  // ── Google (Gemini) ───────────────────────────────────────────────────────
  // Gemini bills an implicit-cache read at 10% of the input rate, with no write
  // premium — checked 2026-08-24 against the AI Gateway's `/models` metadata
  // (`input_cache_read` = input/10 across the whole family). Prices are the
  // ≤200k-context tier; the long-context surcharge is out of scope here, same
  // as OpenAI's priority tiers.
  //
  // Revisado el 2026-09-27 contra la página OFICIAL de precios de Gemini
  // (https://ai.google.dev/gemini-api/docs/pricing, tier de pago «Standard»,
  // USD por 1M, precio de texto): las filas de abajo coinciden, y la página
  // ANUNCIABA que 3.6, 3.7 y 3.8 Flash doblan su precio el 2027-01-01 («$0.75
  // through December 31, 2026. $1.50 starting January 1, 2027»; salida $3.75 →
  // $7.50; caché $0.075 → $0.15). Esas tres filas llevan su `vigenteHasta` en
  // VIGENCIA_DE_FILA; 3.8 y 3.6, el tramo nuevo en TRAMOS_ANUNCIADOS, más
  // abajo: cada petición se tarifa con el precio de SU fecha.
  //   · 3.8 Flash y 3.6 Flash: $0.75 / $3.75 / $0.075 hasta el 2026-12-31.
  //   · 3.7 Flash: lo mismo hasta el 2026-12-31 y SIN precio desde el
  //     2027-01-01: retirado a propósito (ver su VIGENCIA_DE_FILA).
  //   · 3.1 Flash-Lite: $0.25 / $1.50 / $0.025 (texto; el audio va aparte).
  //   · 3 Flash Preview: $0.50 / $3.00 / $0.05 (texto; el audio va aparte).
  //   · 2.5 Pro: desde el 2026-12-01, el precio de 3.8 Flash (ver su fila).
  //   · 3.5 Flash: ya no tiene fila (ver el comentario tras 3.5 Flash-Lite).
  "gemini-3.8-flash":       { inputPer1k: 0.00075, outputPer1k: 0.00375, cachedInputPer1k: 0.000075 },
  "gemini-3.7-flash":       { inputPer1k: 0.00075, outputPer1k: 0.00375, cachedInputPer1k: 0.000075 },
  "gemini-3.6-flash":       { inputPer1k: 0.00075, outputPer1k: 0.00375, cachedInputPer1k: 0.000075 },
  "gemini-3.1-flash-lite":  { inputPer1k: 0.00025, outputPer1k: 0.0015,  cachedInputPer1k: 0.000025 },
  "gemini-3-flash-preview": { inputPer1k: 0.0005,  outputPer1k: 0.003,   cachedInputPer1k: 0.00005  },
  "gemini-3.5-flash-lite":  { inputPer1k: 0.0003,  outputPer1k: 0.0025,  cachedInputPer1k: 0.00003  },
  // `gemini-3.5-flash` ya NO tiene fila (versión 2026-12-15). Hasta entonces
  // llevaba $1.50 / $9.00 / $0.15, leídos el 2026-09-27. Retirado del catálogo
  // desde el 2026-10-08, a propósito, como gemini-3.7-flash:
  //   · https://ai.google.dev/gemini-api/docs/pricing (redirige a
  //     https://aistudio.google.com/docs/pricing), releída el 2026-12-15, ya no
  //     lo lista (sí 3.5 Flash-Lite, que es otro modelo).
  //   · https://ai.google.dev/gemini-api/docs/deprecations, releída el
  //     2026-12-15, tabla «Gemini 3 models», fila `gemini-3.5-flash`:
  //     «Shutdown date» «N/A», «Recommended replacement» «`gemini-3.6-flash`
  //     (`gemini-3.5-flash` is no longer available in Google AI Studio; the
  //     endpoint is not shutting down and automatically routes API requests to
  //     `gemini-3.6-flash`)». Sin precio y sin fecha.
  //   · La fecha sale de las notas de versión oficiales, donde esa misma página
  //     dice que se anuncian las retiradas («Deprecation announcements are made
  //     on the Release notes page»): https://ai.google.dev/gemini-api/docs/changelog,
  //     releída el 2026-12-15, entrada «October 8, 2026»: «`gemini-3.5-flash`
  //     is deprecated and has been replaced by `gemini-3.6-flash`. It is no
  //     longer available to select in Google AI Studio, and API requests to
  //     `gemini-3.5-flash` are automatically routed to `gemini-3.6-flash`.» Lo
  //     corroboran dos copias de la página de precios en archive.org: la del
  //     2026-10-08 a las 17:54 UTC («Last updated 2026-10-07 UTC») aún lista
  //     Gemini 3.5 Flash; la del 2026-10-09 a las 22:33 UTC («Last updated
  //     2026-10-09 UTC») ya no.
  // Ninguna página dice a qué precio se facturan desde entonces sus peticiones
  // (3.6 Flash cuesta la mitad en entrada y menos de la mitad en salida, pero
  // «el enrutado implica el precio» sería una inferencia, no una fuente). Desde
  // el 2026-10-08 su fila de $1.50 tarifaba un precio que ninguna página dice
  // que se cobre. Como ese día es anterior a esta versión, la fila no puede
  // quedarse en CATALOGO con su fin detrás (CATALOGO enseña lo que se cobra el
  // día PRECIOS_AL_DIA; `vigenciasIncoherentes()`): sale de aquí, y con ella
  // su fila Flex, y su precio de antes pasa a CLAVES_RETIRADAS (más abajo),
  // hasta el 2026-10-07. El catálogo lo sigue CONOCIENDO, sin precio desde el
  // 2026-10-08, igual que a gemini-3.7-flash desde el 2027-01-01: su tráfico
  // se reenvía sin precio («not metered» en el gateway; precio ilustrativo,
  // `estimated`, en el SDK), no acredita nada, y un precio del usuario en
  // BVSALA_PRICES_FILE no lo tarifa. La retirada queda anotada, con su
  // fuente, en RETIRADAS (scripts/contraste-catalogo.ts). Sus ids con sufijo
  // (`gemini-3.5-flash-preview-0715`) siguen siendo suyos, sin precio: no
  // heredan la fila de nadie (3.5 Flash-Lite es otra clave, más larga).
  // PENDIENTE: esa MISMA entrada del «October 8, 2026» retira también
  // gemini-3.7-flash («`gemini-3.7-flash` is deprecated and has been replaced
  // by `gemini-3.8-flash`. It is no longer available to select in Google AI
  // Studio, and API requests to `gemini-3.7-flash` are automatically routed to
  // `gemini-3.8-flash`.»), y las mismas dos copias de archive.org lo
  // corroboran (la del 2026-10-08 aún lista 3.7 Flash, «$0.75 through December
  // 31, 2026. $1.50 starting January 1, 2027.»; la del 2026-10-09, ya no). Pero
  // este catálogo le deja precio hasta el 2026-12-31 y lo retira desde el
  // 2027-01-01 (ver su VIGENCIA_DE_FILA): un anuncio, dos fechas. Esa fecha
  // está pendiente de decisión del CEO: retirar 3.7 también desde el
  // 2026-10-08 (lo que toca los cierres de octubre y noviembre) o dejar escrito
  // por qué conserva precio hasta el 31-12. No se cambia sin ella.
  "gemini-3.1-pro-preview": { inputPer1k: 0.002,   outputPer1k: 0.012,   cachedInputPer1k: 0.0002   },
  // Gemini 2.5 Pro (`gemini-2.5-pro`): desde el 2026-12-01 se factura al
  // precio de Gemini 3.8 Flash. La página de precios ya no lo lista; la de
  // retiradas (https://ai.google.dev/gemini-api/docs/deprecations, que
  // redirige a https://aistudio.google.com/docs/deprecations), releída el
  // 2026-12-15, dice en «Gemini 2.5 Pro models»: «`gemini-2.5-pro` is
  // deprecated and is no longer available to select in Google AI Studio. API
  // requests to `gemini-2.5-pro` automatically route to the replacement model,
  // `gemini-3.8-flash`, at Gemini 3.8 Flash rates», y en su tabla, «Shutdown
  // date» «December 1, 2026» y «Effective December 1, 2026, the endpoint
  // automatically routes API requests to `gemini-3.8-flash`». Las notas de
  // versión (https://ai.google.dev/gemini-api/docs/changelog, «December 1,
  // 2026») dicen lo mismo: «Effective December 1, 2026, API requests to
  // `gemini-2.5-pro` automatically route to `gemini-3.8-flash` at Gemini 3.8
  // Flash rates». Así que esta fila es la de gemini-3.8-flash, cifra a cifra,
  // con sus mismos tramos: $0.75 / $3.75 / $0.075 hasta el 2026-12-31 y $1.50
  // / $7.50 / $0.15 desde el 2027-01-01 (TRAMOS_ANUNCIADOS; la página de
  // precios, misma fecha, «$0.75 through December 31, 2026. $1.50 starting
  // January 1, 2027.»). 3.8 Flash no publica tramo de contexto largo: el de
  // 2.5 Pro (más de 200K) desaparece con él. El precio de antes ($1.25 / $10 /
  // $0.125, prompts de hasta 200K, leído el 2026-09-27) rige hasta el
  // 2026-11-30 en TRAMOS_ANTERIORES: una petición de noviembre no cambia.
  // Hasta la versión 2026-12-14 esta fila decía $1.25 / $10 / $0.125 sin fin
  // y tarifaba diciembre 5/3 de la factura en entrada y caché y 8/3 en salida.
  // El contraste semanal comprueba que la fila siga siendo la de su destino
  // (ENRUTADOS en scripts/contraste-catalogo.ts).
  "gemini-2.5-pro":         { inputPer1k: 0.00075, outputPer1k: 0.00375, cachedInputPer1k: 0.000075 },
  // Gemini 2.5 Flash (`gemini-2.5-flash`): desde el 2026-12-01 se factura al
  // precio de Gemini 3.5 Flash-Lite, y esta fila ya era ese precio, así que no
  // cambia. Releídas el 2026-12-15: la página de retiradas
  // (https://ai.google.dev/gemini-api/docs/deprecations), «Gemini 2.5 Flash
  // models»: «API requests to `gemini-2.5-flash` automatically route to the
  // replacement model, `gemini-3.5-flash-lite`, at Gemini 3.5 Flash-Lite
  // rates», con «Effective December 1, 2026» en su tabla; y la de precios,
  // bloque «Standard» de 3.5 Flash-Lite, columna «Paid Tier»: «$0.30 (text /
  // image / video / audio)», «$2.50», «$0.03». Lo que sí cambia es su fila
  // Flex (lectura de caché $0.02 desde el 1-dic, la de 3.5 Flash-Lite: ver
  // tarifas-de-tier.ts) y el audio, que deja de costar más que el texto.
  // ENRUTADOS en el contraste semanal lo comprueba.
  "gemini-2.5-flash":       { inputPer1k: 0.0003,  outputPer1k: 0.0025,  cachedInputPer1k: 0.00003  },
  // Gemini 2.5 Flash-Lite (`gemini-2.5-flash-lite`, estable). Verificado el
  // 2026-11-19 contra la página OFICIAL de precios de Gemini
  // (https://ai.google.dev/gemini-api/docs/pricing, que hoy redirige a
  // https://aistudio.google.com/docs/pricing), bloque «Standard», columna «Paid
  // Tier», USD por 1M: entrada $0.10 (texto/imagen/vídeo; audio $0.30), salida
  // $0.40 (con thinking), caché de contexto $0.01 (texto/imagen/vídeo; audio
  // $0.03) más $1.00 por 1M y hora de almacenamiento. Precio de texto, como las
  // demás filas Gemini; sin tramo de contexto largo publicado. El almacenamiento
  // de la caché explícita queda fuera, como en sus hermanas. Sin esta fila su
  // tráfico salía `estimated` (N5): desde N4 no hereda la de gemini-2.5-flash,
  // que cuesta el triple de entrada y más de seis veces la salida.
  "gemini-2.5-flash-lite":  { inputPer1k: 0.0001,  outputPer1k: 0.0004,  cachedInputPer1k: 0.00001  },
  // La familia Gemini 4 (A2-5). Verificada el 2026-11-19 contra la página
  // OFICIAL de precios de Gemini (https://ai.google.dev/gemini-api/docs/pricing,
  // que redirige a https://aistudio.google.com/docs/pricing), bloque
  // «Standard», columna «Paid Tier», USD por 1M, entrada / salida (con
  // thinking) / caché de contexto (solo implícita: «explicit caching is not
  // supported»), sin tramo de contexto largo publicado:
  //   · Carbon y Argon: $2.00 / $10.00 / $0.10 «through November 30, 2026» y
  //     $4.00 / $20.00 / $0.20 «starting December 1, 2026». Desde la versión
  //     2026-12-14 del catálogo la FILA es el precio que rige (el de
  //     diciembre: releída ese día, la página ya solo publica $4.00 / $20.00 /
  //     $0.20 para los dos) y el de noviembre es su tramo ANTERIOR, más abajo:
  //     una petición fechada antes del 1-dic se sigue tarifando a $2.00.
  //   · Neon: $3.00 / $15.00 / $0.15.
  //   · Hydrogen: $1.50 / $7.50 / $0.075 (también tiene tier gratuito).
  // Sin estas filas su tráfico salía `estimated` al precio ilustrativo.
  "gemini-4-carbon":        { inputPer1k: 0.004,   outputPer1k: 0.02,    cachedInputPer1k: 0.0002   },
  "gemini-4-argon":         { inputPer1k: 0.004,   outputPer1k: 0.02,    cachedInputPer1k: 0.0002   },
  "gemini-4-neon":          { inputPer1k: 0.003,   outputPer1k: 0.015,   cachedInputPer1k: 0.00015  },
  "gemini-4-hydrogen":      { inputPer1k: 0.0015,  outputPer1k: 0.0075,  cachedInputPer1k: 0.000075 },

  // ── DeepSeek, Qwen, GLM — proveedores chinos ───────────────────────────────
  //
  // DeepSeek (https://api-docs.deepseek.com/quick_start/pricing, consultada el
  // 2026-11-03) publica tarifa POR FRANJA HORARIA: off-peak $0.15/$0.60 y peak
  // el doble ($0.30/$1.20 para deepseek-flash; $0.66/$1.98 y $1.32/$3.96 para
  // deepseek-v4-pro), con peak entre semana (releído el 2026-12-15: «Peak hours
  // are 01:00 - 04:00 and 06:00 - 10:00 UTC, Monday through Friday, excluding
  // Chinese public holidays»; hasta la versión 2026-12-14 este comentario decía
  // «de 01:00 a 10:00», sin el hueco de 04:00 a 06:00). La fila se
  // tarifa al PEAK a propósito: la cifra que sale del catálogo nunca puede
  // acreditar un ahorro de más; en off-peak el informe infra-acredita (el
  // comentario de la línea lo dice).
  //
  // El HIT de caché también va por franja desde que se releyó la página el
  // 2026-12-15 (versión `.md` tal cual, tabla «Model Details», fila
  // «PRICING(2)»): «1M INPUT TOKENS / (CACHE HIT) | OFF-PEAK | $0.003 | $0.022»
  // y «… | PEAK | $0.006 | $0.044» (deepseek-flash | deepseek-v4-pro), con la
  // nota (2) «Off-peak rates are half of the peak rates. Peak hours are 01:00 -
  // 04:00 and 06:00 - 10:00 UTC, Monday through Friday, excluding Chinese
  // public holidays». La fila lleva el de PUNTA, como su entrada y su salida.
  // Hasta la versión 2026-12-14 las dos llevaban $0.003: el fuera de punta de
  // flash y menos de la séptima parte del de v4-pro (el contraste semanal lo
  // tenía en rojo, V2). Entrada y salida, releídas el mismo día, sin cambios.
  // `deepseek-flash` lo sirve ahora DeepSeek-V4.1-Flash-1214 «billed at the
  // Flash price».
  //
  // Qwen / Model Studio (https://www.alibabacloud.com/help/en/model-studio/model-pricing,
  // consultada el 2026-11-03): la caché explícita factura la escritura a 1,25×
  // la entrada y el hit al 10 % de la entrada.
  //
  // GLM / Zhipu (https://docs.bigmodel.cn/cn/guide/start/pricing, consultada el
  // 2026-11-03) publica en CNY: se convierten a USD a 7,2 CNY/USD, la tasa que
  // cita la propia página de facturación internacional. El precio de HIT de
  // caché publicado no distingue modelos en la tabla fuente, así que la fila lo
  // omite: un hit se tarifa a entrada ordinaria (infra-acredita, jamás de más).
  //
  // Moonshot (Kimi) y MiniMax quedan FUERA: sus precios por modelo no se
  // pudieron leer de la página oficial en la revisión del 2026-11-03, y una
  // fila con el precio equivocado es peor que ninguna (ver el aviso de arriba).
  // El tráfico de esos modelos se reenvía y se dice «not metered».
  "deepseek-flash":  { inputPer1k: 0.0003,  outputPer1k: 0.0012, cachedInputPer1k: 0.000006 }, // peak; off-peak half
  "deepseek-v4-pro": { inputPer1k: 0.00132, outputPer1k: 0.00396, cachedInputPer1k: 0.000044 }, // peak; off-peak half
  "qwen3.8-max":     { inputPer1k: 0.002,   outputPer1k: 0.006,   cachedInputPer1k: 0.0002 },
  "qwen3.8-flash":   { inputPer1k: 0.00015, outputPer1k: 0.00047, cachedInputPer1k: 0.000015 },
  "qwen3.7-flash":   { inputPer1k: 0.00003, outputPer1k: 0.00013, cachedInputPer1k: 0.000003 },
  "qwen-flash":      { inputPer1k: 0.00005, outputPer1k: 0.0004,  cachedInputPer1k: 0.000005 },
  "qwen-plus":       { inputPer1k: 0.000115, outputPer1k: 0.000287, cachedInputPer1k: 0.0000115 },
  "glm-5.3":         { inputPer1k: 0.001111, outputPer1k: 0.003889 }, // ¥8/¥28 a 7,2 CNY/USD
  "glm-5.3-flash":   { inputPer1k: 0.000111, outputPer1k: 0.000389 }, // ¥0,8/¥2,8 a 7,2 CNY/USD
};

// ═══════════════════════════════════════════════════════════════════════════
// LA VIGENCIA DE CADA FILA — el precio de la FECHA de la petición.
// ═══════════════════════════════════════════════════════════════════════════
//
// Un precio no es de un modelo: es de un modelo EN UNA FECHA. Google ya ha
// anunciado que Gemini 3.6 y 3.8 Flash doblan su precio el 2027-01-01; sin
// fechas, el 1 de enero el catálogo seguiría tarifando a la mitad —baseline y
// real a la vez— y ninguna cifra del informe cuadraría con la factura. Y el día
// que se actualizara la fila, las peticiones de diciembre que aún estuvieran
// por valorar pasarían a tarifarse al precio de enero.
//
// Cada fila de CATALOGO es el precio en vigor el día PRECIOS_AL_DIA. Su
// vigencia vive aquí, en VIGENCIA_DE_FILA, los precios que el proveedor ya
// ha ANUNCIADO para más adelante en TRAMOS_ANUNCIADOS, cada uno con su
// `vigenteDesde`, y los que dejaron de regir en TRAMOS_ANTERIORES, cada uno
// con su `vigenteHasta`. La resolución (`precioDeLista(model, at)`) busca el tramo que
// cubre el día de la petición:
//
//   · días UTC `AAAA-MM-DD`; `vigenteDesde` INCLUIDO, `vigenteHasta` EXCLUIDO
//     (el tramo siguiente empieza el mismo día en que el anterior acaba). Los
//     proveedores anuncian el día, no la hora ni el huso: se toma el día UTC, y
//     las pocas horas de desfase posibles el día del cambio quedan dichas aquí.
//   · sin entrada en VIGENCIA_DE_FILA la fila rige sin límite conocido. Las
//     fechas de LANZAMIENTO no se ponen: un modelo no recibe tráfico antes de
//     existir, y un `vigenteDesde` de lanzamiento solo serviría para que un
//     reloj de prueba (el `now` inyectable del pipeline) cayera en el respaldo.
//   · una fila con `vigenteHasta` y sin tramo detrás deja de tener precio ese
//     día: cae al respaldo ilustrativo, que AVISA. Es la respuesta honesta
//     cuando se sabe que el precio cambió y no a cuánto.
//
// Ni la vigencia ni los tramos se exportan desde el paquete: la tabla pública
// sigue siendo CATALOGO. `vigenciasIncoherentes()` es la verja del test.

/**
 * Un tramo de precio: el que rige en [vigenteDesde, vigenteHasta), días UTC
 * `AAAA-MM-DD`. Sin `vigenteDesde`, desde siempre; sin `vigenteHasta`, sin fin
 * conocido.
 */
export interface TramoDePrecio {
  readonly vigenteDesde?: string;
  readonly vigenteHasta?: string;
  readonly precio: CostModel;
}

/** Vigencia de las filas de CATALOGO que tienen fecha de fin anunciada. */
const VIGENCIA_DE_FILA: Readonly<Record<string, { readonly vigenteDesde?: string; readonly vigenteHasta?: string }>> = {
  // https://ai.google.dev/gemini-api/docs/pricing (consultada el 2026-11-19):
  // «$2.00 through November 30, 2026. $4.00 starting December 1, 2026». La
  // fila es el precio de diciembre; el de noviembre, en TRAMOS_ANTERIORES.
  "gemini-4-carbon": { vigenteDesde: "2026-12-01" },
  "gemini-4-argon": { vigenteDesde: "2026-12-01" },
  // https://developers.openai.com/api/docs/pricing (consultada el 2026-11-19):
  // «GPT-5.6 Sol's promotional pricing is available until November 30, 2026».
  // Releída el 2026-12-15: $5.00 / $0.50 / $30.00, sin promoción. La fila es el
  // precio de diciembre; el promocional, en TRAMOS_ANTERIORES. El 2026-12-01
  // es INFERIDO (el día después del fin anunciado de la promoción): ninguna
  // página oficial dice cuándo empezó el $5.
  "gpt-5.6-sol": { vigenteDesde: "2026-12-01" },
  // https://ai.google.dev/gemini-api/docs/pricing (consultada el 2026-09-27):
  // «$0.75 through December 31, 2026. $1.50 starting January 1, 2027».
  "gemini-3.8-flash": { vigenteHasta: "2027-01-01" },
  "gemini-3.6-flash": { vigenteHasta: "2027-01-01" },
  // gemini-2.5-pro: el precio de gemini-3.8-flash desde el 2026-12-01 («Effective
  // December 1, 2026», https://ai.google.dev/gemini-api/docs/deprecations,
  // releída el 2026-12-15; ver su fila), con los mismos tramos que 3.8 Flash:
  // la fila hasta el 2026-12-31, el de 2027 en TRAMOS_ANUNCIADOS y el suyo de
  // antes, hasta el 30-nov, en TRAMOS_ANTERIORES.
  "gemini-2.5-pro": { vigenteDesde: "2026-12-01", vigenteHasta: "2027-01-01" },
  // gemini-3.7-flash: la misma lectura del 2026-09-27 hasta el 31-dic, y SIN
  // tramo detrás: RETIRADO del catálogo desde el 2027-01-01, a propósito
  // (versión 2026-12-15). Releídas ese día:
  //   · https://ai.google.dev/gemini-api/docs/pricing (redirige a
  //     https://aistudio.google.com/docs/pricing) ya no lo lista: ni su precio
  //     de 2026 ni el de 2027.
  //   · https://ai.google.dev/gemini-api/docs/deprecations (redirige a
  //     https://aistudio.google.com/docs/deprecations), tabla «Gemini 3
  //     models», fila `gemini-3.7-flash`: «Release date» «August 13, 2026»,
  //     «Shutdown date» «N/A», «Recommended replacement» «`gemini-3.8-flash`
  //     (`gemini-3.7-flash` is no longer available in Google AI Studio; the
  //     endpoint is not shutting down and automatically routes API requests to
  //     `gemini-3.8-flash`)».
  // Ninguna de las dos dice a qué precio se factura una petición a
  // gemini-3.7-flash desde el 1-ene. Su tramo de 2027 ($1.50 / $7.50 / $0.15)
  // salía de la lectura del 2026-09-27, que ya no se puede reconfirmar, y
  // tarifarla con el precio de gemini-3.8-flash sería una inferencia («el
  // enrutado implica el precio»), no una fuente. Desde el 1-ene su tráfico se
  // reenvía sin precio («not metered» en el gateway; precio ilustrativo,
  // `estimated`, en el SDK) y no acredita nada, Flex incluido; un precio del
  // usuario en BVSALA_PRICES_FILE no lo tarifa (`precioDeLista` solo mira ese
  // fichero para un id sin clave). El contraste
  // semanal lo sabe: RETIRADAS en scripts/contraste-catalogo.ts. Cuando
  // PRECIOS_AL_DIA pase del 2026-12-31, esta fila ya no regirá ese día y
  // `vigenciasIncoherentes()` lo dirá: entonces sale de CATALOGO y pasa a
  // CLAVES_RETIRADAS, como gemini-3.5-flash en la versión 2026-12-15.
  // PENDIENTE (revisión del 15-12): las notas de versión de Google del
  // «October 8, 2026» retiran 3.7 Flash en la misma entrada que 3.5 Flash, y
  // 3.5 Flash está retirado aquí desde el 2026-10-08. Si 3.7 se retira también
  // desde ese día o conserva precio hasta el 31-12 lo decide el CEO (ver el
  // comentario de gemini-3.5-flash, entre las filas Gemini de CATALOGO).
  "gemini-3.7-flash": { vigenteHasta: "2027-01-01" },
};

/**
 * Precios ANUNCIADOS por el proveedor que aún no están en vigor, detrás de la
 * fila de CATALOGO de su modelo. Con la misma forma de fila (`inputPer1k`,
 * `outputPer1k`, `cachedInputPer1k`) para que las verjas que leen este fichero
 * como texto —los techos del ingest— también los vean.
 */
const TRAMOS_ANUNCIADOS: Readonly<Record<string, readonly TramoDePrecio[]>> = {
  // https://ai.google.dev/gemini-api/docs/pricing (consultada el 2026-09-27),
  // tier de pago «Standard», USD por 1M, «starting January 1, 2027»: entrada
  // $1.50, salida $7.50, caché $0.15 — el doble exacto de hoy en las tres.
  // Releída el 2026-12-15 (redirige a https://aistudio.google.com/docs/pricing):
  // 3.8 y 3.6 Flash dicen lo mismo («$1.50 starting January 1, 2027», «$7.50
  // …», «$0.15 …»). gemini-3.7-flash ya NO figura en la página: su tramo de
  // 2027, que salía de la lectura del 2026-09-27, se quitó en la versión
  // 2026-12-15 (retirado desde el 2027-01-01; ver su VIGENCIA_DE_FILA).
  "gemini-3.8-flash": [
    { vigenteDesde: "2027-01-01", precio: { inputPer1k: 0.0015, outputPer1k: 0.0075, cachedInputPer1k: 0.00015 } },
  ],
  "gemini-3.6-flash": [
    { vigenteDesde: "2027-01-01", precio: { inputPer1k: 0.0015, outputPer1k: 0.0075, cachedInputPer1k: 0.00015 } },
  ],
  // gemini-2.5-pro va «at Gemini 3.8 Flash rates» desde el 2026-12-01 (ver su
  // fila): en 2027, el de 3.8 Flash de arriba, cifra a cifra.
  "gemini-2.5-pro": [
    { vigenteDesde: "2027-01-01", precio: { inputPer1k: 0.0015, outputPer1k: 0.0075, cachedInputPer1k: 0.00015 } },
  ],
};

/**
 * Precios que YA NO rigen, delante de la fila de CATALOGO de su modelo. Existen
 * para que subir la versión del catálogo pasado el día de un cambio anunciado
 * no cambie el precio de las peticiones de antes: la fila pasa a ser el precio
 * nuevo (es la tabla pública, y debe enseñar lo que se cobra el día
 * PRECIOS_AL_DIA) y el viejo se queda aquí, con su `vigenteHasta`. Hasta la
 * versión 2026-12-14 no hizo falta ninguno: ningún cambio anunciado había
 * llegado todavía a su fecha con el catálogo por detrás.
 */
const TRAMOS_ANTERIORES: Readonly<Record<string, readonly TramoDePrecio[]>> = {
  // https://ai.google.dev/gemini-api/docs/pricing (consultada el 2026-11-19),
  // tier de pago «Standard», USD por 1M, «through November 30, 2026»: entrada
  // $2.00, salida $10.00, caché $0.10 — la mitad exacta de la fila de hoy. Eran
  // la fila de CATALOGO hasta la versión 2026-11-19.
  "gemini-4-carbon": [
    { vigenteHasta: "2026-12-01", precio: { inputPer1k: 0.002, outputPer1k: 0.01, cachedInputPer1k: 0.0001 } },
  ],
  "gemini-4-argon": [
    { vigenteHasta: "2026-12-01", precio: { inputPer1k: 0.002, outputPer1k: 0.01, cachedInputPer1k: 0.0001 } },
  ],
  // https://developers.openai.com/api/docs/pricing (consultada el 2026-09-27 y
  // el 2026-11-19), tabla «Standard», USD por 1M: entrada $4, entrada cacheada
  // $0.40, salida $20 — el precio PROMOCIONAL, «until November 30, 2026». Era
  // la fila de CATALOGO hasta la versión 2026-12-14.
  "gpt-5.6-sol": [
    { vigenteHasta: "2026-12-01", precio: { inputPer1k: 0.004, outputPer1k: 0.02, cachedInputPer1k: 0.0004 } },
  ],
  // https://ai.google.dev/gemini-api/docs/pricing (consultada el 2026-09-27),
  // tier de pago «Standard», prompts de hasta 200K, USD por 1M: entrada $1.25,
  // salida $10.00, caché $0.125. Era la fila de CATALOGO hasta la versión
  // 2026-12-14; rige hasta el 2026-11-30, el día antes de que Google empezara a
  // enrutar gemini-2.5-pro a gemini-3.8-flash a su precio («Effective December
  // 1, 2026»).
  "gemini-2.5-pro": [
    { vigenteHasta: "2026-12-01", precio: { inputPer1k: 0.00125, outputPer1k: 0.01, cachedInputPer1k: 0.000125 } },
  ],
};

/**
 * Claves que YA NO son fila de CATALOGO porque el proveedor retiró el modelo
 * ANTES de la versión del catálogo, pero que el catálogo sigue CONOCIENDO: sus
 * tramos, todos vencidos, valoran las peticiones de sus días, y desde el
 * primer día sin precio el id es «conocido sin precio»
 * (`sinPrecioDeCatalogo`), como gemini-3.7-flash desde el 2027-01-01, y no
 * «fuera del catálogo». La diferencia importa por dos cosas: el aviso dice
 * desde cuándo, y un precio puesto a mano en `BVSALA_PRICES_FILE` NO lo
 * tarifa (el catálogo gana siempre, también cuando dice «no hay precio»).
 *
 * Un modelo retirado DESPUÉS de la versión se queda en CATALOGO con su
 * `vigenteHasta` (gemini-3.7-flash) hasta que una versión posterior lo pase
 * aquí. Interno: la tabla pública sigue siendo CATALOGO. La verja
 * (`vigenciasIncoherentes`) exige que ninguna tenga precio el día del
 * catálogo y que su retirada esté anotada en RETIRADAS del contraste semanal
 * (eso, test/contraste-catalogo.test.ts).
 */
const CLAVES_RETIRADAS: Readonly<Record<string, readonly TramoDePrecio[]>> = {
  // https://ai.google.dev/gemini-api/docs/pricing (consultada el 2026-09-27),
  // tier de pago «Standard», USD por 1M: entrada $1.50, salida $9.00, caché
  // $0.15. Era fila de CATALOGO hasta la versión 2026-12-14. Rige hasta el
  // 2026-10-07: desde el 2026-10-08 Google enruta sus peticiones a
  // gemini-3.6-flash sin decir a qué precio (ver el comentario entre las filas
  // Gemini de CATALOGO, con las citas).
  "gemini-3.5-flash": [
    { vigenteHasta: "2026-10-08", precio: { inputPer1k: 0.0015, outputPer1k: 0.009, cachedInputPer1k: 0.00015 } },
  ],
};

/** Las claves retiradas que el catálogo sigue conociendo, sin precio desde su último tramo. Interno: tests, contraste y huella. */
export function clavesRetiradas(): readonly string[] {
  return Object.keys(CLAVES_RETIRADAS).sort();
}

/**
 * Los tramos de cada clave, en orden: los que ya no rigen, la fila de CATALOGO
 * —el MISMO objeto, para que `precioDeLista(k)` siga siendo `CATALOGO[k]`
 * mientras rija— con su vigencia, y detrás los anunciados. Y los de las claves
 * retiradas, que solo tienen tramos vencidos.
 */
const TRAMOS: Readonly<Record<string, readonly TramoDePrecio[]>> = Object.fromEntries([
  ...Object.keys(CATALOGO).map((k) => [
    k,
    [...(TRAMOS_ANTERIORES[k] ?? []), { ...VIGENCIA_DE_FILA[k], precio: CATALOGO[k]! }, ...(TRAMOS_ANUNCIADOS[k] ?? [])] as const,
  ]),
  ...Object.entries(CLAVES_RETIRADAS),
]);

/** Los tramos de una clave de catálogo, también de una retirada (vacío si no es clave). Interno: para tests y diagnósticos. */
export function tramosDePrecio(clave: string): readonly TramoDePrecio[] {
  return TRAMOS[clave] ?? [];
}

/** El mayor instante que `Date` sabe representar, en ms (±8,64e15). */
const MAX_FECHA_MS = 8.64e15;

/**
 * El día UTC `AAAA-MM-DD` de un instante. Sin instante, o con uno que no es una
 * fecha representable (NaN, ±Infinity), el de ahora: el precio de hoy es el
 * único que se puede defender cuando no se sabe cuándo fue la petición.
 */
export function diaUtc(at?: Date | number): string {
  const ms = at instanceof Date ? at.getTime() : at;
  const t = typeof ms === "number" && Number.isFinite(ms) && Math.abs(ms) <= MAX_FECHA_MS ? ms : Date.now();
  return new Date(t).toISOString().slice(0, 10);
}

/** El precio de una CLAVE de catálogo el día `dia`, o `undefined` si ninguno de sus tramos lo cubre. */
function precioEnDia(clave: string, dia: string): CostModel | undefined {
  for (const t of TRAMOS[clave] ?? []) {
    if (t.vigenteDesde !== undefined && dia < t.vigenteDesde) continue;
    if (t.vigenteHasta !== undefined && dia >= t.vigenteHasta) continue;
    return t.precio;
  }
  return undefined;
}

// ── EL PRECIO POR LONGITUD DEL PROMPT ───────────────────────────────────────
//
// Hasta Haiku 5.5 ninguna fila con tramo de contexto largo lo llevaba aquí: el
// de gpt-5.4 en adelante y el de Gemini por encima de 200K son 2× y se quedaron
// fuera («tarifarlo al corto infra-mide los dos lados por igual»). El de Haiku
// 5.5 es 5× y empieza en 100.000 tokens, una longitud que un agente de código
// alcanza en una sesión normal: dejarlo fuera sería enseñar la quinta parte de
// la factura. Por eso es el primero que se modela.
//
// La regla del proveedor, literal (página oficial de precios, «Long context
// pricing», leída el 2026-12-14): «Claude Haiku 5.5 is priced by prompt length:
// a request whose prompt is over 100,000 tokens pays higher prices. A request's
// prompt length counts all of its input tokens, including cache reads and cache
// writes. Each request is priced on its own: a request over the threshold pays
// the higher prices even when part of its prompt is a cache hit». O sea:
//   · la longitud es entrada fresca + caché leída + caché escrita;
//   · el umbral es ESTRICTO (más de 100.000; con 100.000 justos rige el corto);
//   · por encima, TODA la petición va al precio largo, no solo el exceso.

/** El precio de una fila cuando el prompt de la petición pasa de `masDeTokens`. */
export interface TramoPorLongitud {
  /** El prompt (entrada fresca + caché leída + caché escrita) debe SUPERAR esta cifra. */
  readonly masDeTokens: number;
  readonly precio: CostModel;
}

/** Filas de CATALOGO que el proveedor factura más caras por encima de una longitud de prompt. */
const TRAMOS_POR_LONGITUD: Readonly<Record<string, TramoPorLongitud>> = {
  // «Claude Haiku 5.5 (for prompts over 100,000 tokens) | $0.50 / MTok | $0.625
  // / MTok | $1 / MTok | $0.05 / MTok | $2.50 / MTok»
  // (https://platform.claude.com/docs/en/about-claude/pricing, 2026-12-14).
  "claude-haiku-5-5": {
    masDeTokens: 100_000,
    precio: { inputPer1k: 0.0005, outputPer1k: 0.0025, cachedInputPer1k: 0.00005 },
  },
};

/** El tramo por longitud de una clave de catálogo, si lo tiene. Interno: para tests, diagnósticos y la huella. */
export function tramoPorLongitud(clave: string): TramoPorLongitud | undefined {
  return TRAMOS_POR_LONGITUD[clave];
}

/**
 * El precio de una CLAVE el día `dia` para un prompt de `tokensDelPrompt`
 * tokens. Sin longitud (o con una que no es un número), el tramo corto: es el
 * precio de la fila, el que siempre se ha devuelto.
 */
function precioEnDiaYLongitud(clave: string, dia: string, tokensDelPrompt?: number): CostModel | undefined {
  const corto = precioEnDia(clave, dia);
  if (corto === undefined) return undefined;
  const largo = TRAMOS_POR_LONGITUD[clave];
  if (largo !== undefined && typeof tokensDelPrompt === "number" && tokensDelPrompt > largo.masDeTokens) return largo.precio;
  return corto;
}

const DIA = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Lo que está mal en la vigencia, como lista de frases (vacía = coherente). La
 * verja del test: una fecha mal escrita o un tramo solapado no rompe nada en
 * tiempo de ejecución —simplemente tarifaría con el tramo equivocado—, así que
 * se para aquí.
 */
export function vigenciasIncoherentes(): string[] {
  const malas: string[] = [];
  for (const k of [...Object.keys(VIGENCIA_DE_FILA), ...Object.keys(TRAMOS_ANUNCIADOS), ...Object.keys(TRAMOS_ANTERIORES)]) {
    if (!(k in CATALOGO)) malas.push(`${k}: tiene vigencia o tramos pero no es fila de CATALOGO`);
  }
  for (const [k, t] of Object.entries(TRAMOS_POR_LONGITUD)) {
    if (!(k in CATALOGO)) malas.push(`${k}: tiene tramo por longitud pero no es fila de CATALOGO`);
    if (!Number.isInteger(t.masDeTokens) || t.masDeTokens <= 0) malas.push(`${k}: umbral de longitud no válido «${t.masDeTokens}»`);
    // Un tramo por longitud detrás de una fila con precio anunciado para más
    // adelante necesitaría su propia vigencia, y hoy no la tiene.
    if (k in VIGENCIA_DE_FILA || k in TRAMOS_ANUNCIADOS || k in TRAMOS_ANTERIORES) malas.push(`${k}: tramo por longitud y vigencia a la vez no está soportado`);
  }
  for (const [k, tramos] of Object.entries(TRAMOS)) {
    tramos.forEach((t, i) => {
      for (const f of [t.vigenteDesde, t.vigenteHasta]) {
        if (f !== undefined && (!DIA.test(f) || diaUtc(Date.parse(`${f}T00:00:00Z`)) !== f)) {
          malas.push(`${k}[${i}]: fecha no válida «${f}»`);
        }
      }
      if (t.vigenteDesde !== undefined && t.vigenteHasta !== undefined && t.vigenteDesde >= t.vigenteHasta) {
        malas.push(`${k}[${i}]: vigenteDesde ${t.vigenteDesde} no es anterior a vigenteHasta ${t.vigenteHasta}`);
      }
      const siguiente = tramos[i + 1];
      if (siguiente) {
        // Contiguos: el tramo siguiente empieza EXACTAMENTE donde acaba este. Un
        // hueco dejaría días sin precio; un solape, dos precios para un día.
        if (t.vigenteHasta === undefined || siguiente.vigenteDesde !== t.vigenteHasta) {
          malas.push(`${k}[${i}→${i + 1}]: los tramos no son contiguos (${t.vigenteHasta ?? "sin fin"} → ${siguiente.vigenteDesde ?? "sin inicio"})`);
        }
      }
    });
  }
  // La fila de CATALOGO es la que rige el día del catálogo: si no, la tabla
  // pública estaría enseñando un precio que ese día no se cobraba.
  for (const k of Object.keys(CATALOGO)) {
    if (precioEnDia(k, PRECIOS_AL_DIA) !== CATALOGO[k]) malas.push(`${k}: la fila de CATALOGO no rige el ${PRECIOS_AL_DIA}`);
  }
  // Y una clave retirada no tiene precio ese día (si lo tuviera, sería fila de
  // CATALOGO), ni es a la vez fila, veto o tramo por longitud.
  for (const [k, tramos] of Object.entries(CLAVES_RETIRADAS)) {
    if (k in CATALOGO) malas.push(`${k}: retirada y fila de CATALOGO a la vez`);
    if (SIN_FILA_PROPIA.includes(k)) malas.push(`${k}: retirada y vetada (SIN_FILA_PROPIA) a la vez`);
    if (k in TRAMOS_POR_LONGITUD) malas.push(`${k}: retirada con tramo por longitud`);
    if (tramos.length === 0) malas.push(`${k}: retirada sin ningún tramo`);
    if (tramos.at(-1)?.vigenteHasta === undefined) malas.push(`${k}: retirada sin fin (vigenteHasta) en su último tramo`);
    if (precioEnDia(k, PRECIOS_AL_DIA) !== undefined) malas.push(`${k}: retirada pero con precio el ${PRECIOS_AL_DIA}`);
  }
  return malas;
}

/**
 * Busca una entrada por identificador de modelo: exacto, sin prefijo de
 * proveedor, y por último el prefijo MÁS LARGO que case.
 *
 * ES GENÉRICA PORQUE HAY DOS CATÁLOGOS POR MODELO, no porque quede elegante:
 * éste (precios) y el de deltas de salida medidos del codebook
 * (`constraints/codebook-evidencia.ts`). La segunda copia escrita a mano de esta
 * búsqueda divergiría de la primera —este repo ya pagó dos copias de una cuenta
 * que se separaron— y la divergencia aquí es cara: el corte por separador es lo
 * único que impide que `gpt-4` case con `gpt-4o`, que cuesta doce veces menos.
 *
 * @param model el id tal y como lo pasa el llamante, con o sin prefijo de vendor.
 */
export function buscarPorModelo<T>(
  catalogo: Readonly<Record<string, T>>,
  clavesPorLongitud: readonly string[],
  model: string,
): T | undefined {
  if (!model) return undefined;
  const exacto = catalogo[model];
  if (exacto) return exacto;

  // "openai/gpt-4o-mini" -> "gpt-4o-mini"
  const barra = model.lastIndexOf("/");
  const desnudo = barra >= 0 ? model.slice(barra + 1) : model;
  const porNombre = catalogo[desnudo];
  if (porNombre) return porNombre;

  // Dated snapshots: `gpt-4o-2024-08-06`, `claude-sonnet-4-5-20250929`. DOS
  // cortes, no uno.
  //
  // (1) El siguiente carácter debe ser un separador, o `gpt-4` casaría `gpt-4o`,
  //     que cuesta doce veces menos, y nadie se enteraría.
  //
  // (2) Y lo que viene DESPUÉS del separador decide si esto es una instantánea
  //     de ESTE modelo o directamente OTRO modelo:
  //       · empieza por LETRA  → alias o variante (`-latest`, `-preview`): es el
  //         mismo modelo con otro nombre, hereda.
  //       · empieza por DÍGITO → o es una FECHA (cuatro o más dígitos seguidos:
  //         `20250929`, `2024-08-06`), que hereda, o es una VERSIÓN MENOR
  //         (`-4-9`, `.5-preview`, `-32k`), que es otro modelo con otro precio y
  //         NO puede heredar.
  //
  // Sin el corte (2), un `claude-opus-4-9` que Anthropic saque mañana heredaría
  // en silencio el 0,015/0,075 de `claude-opus-4` — el TRIPLE del precio real de
  // la familia 4.5 (0,005/0,025). Y un precio inflado no se cancela en el
  // cociente: el ahorro en euros sale 3x, y la comisión se calcula sobre euros.
  // Medido contra el catálogo de hoy: `claude-opus-4-9` → 0,015 antes de esto.
  //
  // Enumerar modelos (lo que hizo #116) tapa los que ya existen; esto tapa los
  // que aún no. La regla del PR #95 original exigía año SIEMPRE, y por eso
  // rompía `claude-3-5-sonnet-latest` y `gpt-5-chat-latest`, que hoy heredan
  // BIEN. Un modelo sin precio cae al respaldo ilustrativo, que se declara; un
  // modelo con precio EQUIVOCADO no se declara, y es lo que hay que evitar.
  //
  // TRES CORTES MÁS (auditoría del 2026-11-19, N4). Los tres devuelven
  // `undefined` —«sin precio», que se declara— donde antes se seguía buscando
  // hasta dar con la fila de un pariente MÁS CORTO, que es otro modelo:
  //
  // (3) Un id con «:» lleva una VARIANTE de quien lo sirve (`:free`, `:flex`,
  //     `:extended`, `:thinking` en OpenRouter; la etiqueta en Ollama) y esa
  //     variante tiene otro precio —`:free` cuesta cero—. `gpt-4o-mini:free` no
  //     pasaba el separador de `gpt-4o-mini`, el bucle seguía y casaba `gpt-4o`
  //     por «-mini:free»: 16 veces su precio, sin aviso. No hereda de nadie; con
  //     fila exacta (o `costModels` del cliente) sí tiene precio.
  //
  // (4) La clave MÁS LARGA que es prefijo del id decide, y decide sola. Si no
  //     pasa sus cortes, el id es otro modelo de esa rama y una clave más corta
  //     tampoco lo describe.
  //
  // (5) Un sufijo de LETRA solo hereda si es un ALIAS conocido del mismo modelo
  //     (`-latest`, `-chat-latest`, `-preview`, `-exp` y sus variantes con
  //     fecha). Cualquier otra palabra es otro modelo u otra modalidad:
  //     `gemini-2.5-flash-lite` heredaba `gemini-2.5-flash` (3× su entrada),
  //     `gpt-4o-mini-tts` y `-transcribe` la fila de texto, `gpt-4o-realtime-…`
  //     la de `gpt-4o`.
  //
  // (4-bis) «Prefijo» es prefijo por PIEZAS, no por caracteres: una clave que
  // casa solo hasta la mitad de una pieza del id no es prefijo suyo y no
  // decide nada; se sigue con la siguiente. Hacía falta desde la fila de
  // `claude-fable-5-2` (2026-11-19): la instantánea fechada de Fable 5
  // (`claude-fable-5-20260401`) empieza, carácter a carácter, por
  // `claude-fable-5-2`, y con el corte (1) como final se quedaba sin precio en
  // vez de heredar el de `claude-fable-5`. Un id que solo casa así no puede
  // acabar en la fila de otra clave por error: la clave más corta tiene que
  // pasar sus propios cortes (1), (2) y (5).
  if (desnudo.includes(":")) return undefined;
  for (const clave of clavesPorLongitud) {
    if (!desnudo.startsWith(clave)) continue;
    const siguiente = desnudo.charAt(clave.length);
    if (siguiente !== "-" && siguiente !== "." && siguiente !== "_") continue;
    const resto = desnudo.slice(clave.length + 1);
    if (/^\d/.test(resto)) return /^\d{4}/.test(resto) ? catalogo[clave] : undefined;
    return ALIAS_DEL_MISMO_MODELO.test(resto) ? catalogo[clave] : undefined;
  }
  return undefined;
}

/** Lo único de letra que puede seguir a la clave para que el id sea el MISMO
 *  modelo: `latest`, `chat-latest`, `preview`, `exp`, o estos con su fecha o
 *  número de revisión (`preview-05-20`, `preview-2025-06-05`, `exp-0827`). */
const ALIAS_DEL_MISMO_MODELO = /^(?:(?:chat-)?latest|(?:preview|exp)(?:[-_.]\d[\d-]*)?)$/;

/** Claves ordenadas de más larga a más corta, para que gane la más específica. */
export function clavesPorLongitud(catalogo: Readonly<Record<string, unknown>>): string[] {
  return Object.keys(catalogo).sort((a, b) => b.length - a.length);
}

/**
 * Ids que NO pueden heredar la fila de un pariente por prefijo, aunque el
 * emparejador se la daría: son OTRO modelo con otro precio (un sufijo de letra
 * es «alias» para `buscarPorModelo`), y heredar callaría el aviso de «sin
 * precio» con una cifra equivocada. Aquí dan `undefined`, que es la respuesta
 * honesta: se reenvían y se dice que no se miden. El veto alcanza también a sus
 * alias y sus instantáneas (`gpt-5-pro-2025-10-06`, `…-latest`), porque la
 * clave vetada es la más larga que casa. Interno: la tabla pública sigue siendo
 * `CATALOGO`.
 */
export const SIN_FILA_PROPIA: readonly string[] = [
  // OpenAI, sin precio publicado: la página oficial no los lista (comprobado el
  // 2026-09-25 y de nuevo el 2026-09-27; la tabla comunitaria de LiteLLM
  // puede listarlos, pero no es la factura de nadie). Sin veto, `o3-deep-research`
  // heredaría `o3` y se tarifaría a un quinto de lo que factura.
  "o3-deep-research",
  "o4-mini-deep-research",

  // OpenAI, CON precio publicado pero distinto del de la fila que heredarían.
  // https://developers.openai.com/api/docs/pricing (consultada el 2026-09-27),
  // USD por 1M, entrada / entrada cacheada / salida:
  //   · tabla «Standard»: gpt-5.5-pro y gpt-5.4-pro $30 / — / $180 (contexto
  //     < 272K), gpt-5.2-pro $21 / — / $168, gpt-5-pro $15 / — / $120. Heredaban
  //     gpt-5.5 ($5 / $30), gpt-5.4, gpt-5.2 y gpt-5: seis y ocho veces por
  //     debajo. No llevan fila porque su salida (0,12–0,18 por 1K) pasa
  //     TECHO_PRECIO_SALIDA_PER_1K (0,08), como o1-pro.
  //   · tabla «Cyber models»: gpt-5.5-cyber $12.50 / $1.25 / $75. Heredaba
  //     gpt-5.5 al 40 %. (gpt-5.6-cyber, en la misma tabla, no hereda nada: la
  //     versión menor corta el emparejador y cae al respaldo ilustrativo.)
  "gpt-5.5-pro",
  "gpt-5.4-pro",
  "gpt-5.2-pro",
  "gpt-5-pro",
  "gpt-5.5-cyber",

  // Google: OTRA MODALIDAD con otro precio publicado, que heredaría la fila de
  // texto de su pariente. https://ai.google.dev/gemini-api/docs/pricing
  // (consultada el 2026-09-27), tier de pago «Standard», USD por 1M:
  //   · gemini-3.8-flash-tts: entrada $0.50 (texto), salida $9.00 (audio),
  //     caché $0.125 — heredaba gemini-3.8-flash ($0.75 / $3.75 / $0.075).
  //   · gemini-3.8-flash-lite-tts: $0.50 / $6.00 (audio) / $0.125 — heredaba
  //     la misma fila.
  //   · gemini-3.1-flash-lite-image: salida de IMAGEN a $30.00 — heredaba
  //     gemini-3.1-flash-lite ($1.50 de salida).
  // Con la herencia, la entrada del TTS salía 1,5× (y con ella el ahorro en
  // dólares de las palancas de entrada) y la salida de audio o imagen muy por
  // debajo de la factura. `gemini-3.1-flash-lite-preview` NO se veta: es alias
  // del mismo modelo y hereda con razón.
  "gemini-3.8-flash-tts",
  "gemini-3.8-flash-lite-tts",
  "gemini-3.1-flash-lite-image",
];

/**
 * El catálogo con las ids vetadas a null: lo que de verdad consulta la
 * búsqueda. Las claves retiradas también están, con su último precio: la
 * búsqueda solo mira si la clave existe (el precio sale de sus tramos, y
 * vencidos no dan ninguno), y así un id retirado y sus instantáneas siguen
 * siendo «conocidos sin precio» y no heredan la fila de un pariente.
 */
const TABLA_DE_BUSQUEDA: Readonly<Record<string, CostModel | null>> = {
  ...Object.fromEntries(Object.entries(CLAVES_RETIRADAS).map(([k, tramos]) => [k, tramos.at(-1)!.precio])),
  ...CATALOGO,
  ...Object.fromEntries(SIN_FILA_PROPIA.map((k) => [k, null])),
};

/** Keys longest-first, so the most specific prefix wins: `claude-haiku-4-5`
 *  before `claude-haiku`. */
const CLAVES_POR_LONGITUD = clavesPorLongitud(TABLA_DE_BUSQUEDA);

/**
 * The list price for a model on the day of the request, or `undefined` when
 * the catalogue has no price for it in force that day.
 *
 * One exception, opt-in: for an id the catalogue has NO row for, the price the
 * user set by hand in the local file `BVSALA_PRICES_FILE` points to, if any
 * (exact id only; see `precios-del-usuario.ts`). A catalogue row always wins,
 * and `esPrecioDelUsuario` tells the two apart.
 *
 * @param model the id as the caller passes it, with or without a vendor prefix.
 * @param at when the request was made (epoch ms or a `Date`); defaults to now.
 *   Prices resolve per UTC day, so a price change the provider has announced
 *   applies from its effective date.
 * @param tokensDelPrompt the request's prompt length in tokens (fresh input +
 *   cache reads + cache writes). Only matters for a model the provider prices
 *   by prompt length (today `claude-haiku-5-5`, over 100,000 tokens). Omitted,
 *   the short-prompt price is returned.
 */
export function precioDeLista(model: string, at?: Date | number, tokensDelPrompt?: number): CostModel | undefined {
  // La CLAVE sale del mismo emparejador de siempre (con las vetadas a null); el
  // PRECIO, del tramo de esa clave que cubre el día de la petición y, donde el
  // proveedor factura por longitud, la longitud de su prompt.
  const clave = claveDeCatalogo(model);
  if (clave !== undefined) return precioEnDiaYLongitud(clave, diaUtc(at), tokensDelPrompt);
  // Sin fila (id nuevo, versión vecina, id vetado): el precio que el usuario
  // haya puesto A MANO para ese id exacto en `BVSALA_PRICES_FILE`, si lo hay
  // (`precios-del-usuario.ts`). El catálogo gana siempre: aquí solo se llega
  // cuando no tiene clave para el id. Una fila que EXISTE pero no rige ese día
  // (precio caducado sin tramo detrás) no cae aquí: sigue sin precio.
  return precioDelUsuario(model);
}

/**
 * ¿Tiene `model` un precio de CATÁLOGO hoy (suyo o heredado)? No mira los
 * precios puestos a mano. Para decirle al usuario que una entrada de su
 * fichero de precios se ignora porque el catálogo ya la cubre.
 */
export function tienePrecioDeCatalogo(model: string, at?: Date | number): boolean {
  const clave = claveDeCatalogo(model);
  return clave !== undefined && precioEnDia(clave, diaUtc(at)) !== undefined;
}

/**
 * Un id que el catálogo CONOCE (tiene clave, suya o heredada) pero que ese día
 * no tiene ningún precio: una fila caducada sin tramo detrás, como
 * gemini-3.7-flash desde el 2027-01-01 (retirado a propósito: ver su
 * VIGENCIA_DE_FILA), o una clave retirada (CLAVES_RETIRADAS), como
 * gemini-3.5-flash desde el 2026-10-08. Devuelve la clave y, si lo hay, el día UTC desde el que no
 * tiene precio (el `vigenteHasta` del último tramo ya vencido). `undefined` si
 * el id no tiene clave, o si la tiene y ese día tiene precio.
 *
 * Existe para decir la verdad sobre ese tráfico: no está «fuera del catálogo»,
 * y un precio puesto a mano (`BVSALA_PRICES_FILE`) NO lo tarifa, porque
 * `precioDeLista` solo mira el fichero del usuario para un id SIN clave (el
 * catálogo gana siempre, también cuando lo que dice es «no hay precio»).
 */
export function sinPrecioDeCatalogo(model: string, at?: Date | number): { clave: string; desde?: string } | undefined {
  const clave = claveDeCatalogo(model);
  if (clave === undefined) return undefined;
  const dia = diaUtc(at);
  if (precioEnDia(clave, dia) !== undefined) return undefined;
  let desde: string | undefined;
  for (const t of TRAMOS[clave] ?? []) {
    if (t.vigenteHasta !== undefined && t.vigenteHasta <= dia && (desde === undefined || t.vigenteHasta > desde)) desde = t.vigenteHasta;
  }
  return desde !== undefined ? { clave, desde } : { clave };
}

/**
 * Qué dice el catálogo de un id ESE día, para clasificar una entrada del fichero
 * de precios del usuario: `"con-precio"` (lo tarifa el catálogo), `"sin-precio"`
 * (lo conoce pero no tiene precio ese día: el fichero tampoco lo tarifa) o
 * `false` (no lo conoce: el fichero sí lo tarifa).
 */
export function filaDeCatalogo(model: string, at?: Date | number): "con-precio" | "sin-precio" | false {
  if (tienePrecioDeCatalogo(model, at)) return "con-precio";
  return sinPrecioDeCatalogo(model, at) !== undefined ? "sin-precio" : false;
}

/** Catálogo de identidad: cada clave apuntando a sí misma (y las vetadas a null). Se calcula UNA vez. */
const CLAVES_IDENTIDAD: Readonly<Record<string, string | null>> = Object.fromEntries(
  Object.keys(TABLA_DE_BUSQUEDA).map((k) => [k, TABLA_DE_BUSQUEDA[k] === null ? null : k]),
);

/**
 * La CLAVE de catálogo de un modelo — no su precio.
 *
 * Existe para que cualquier tabla indexada POR MODELO (hoy la aptitud de
 * elisión, `pricing/aptitud-de-elision.ts`) use el mismo emparejador que los
 * precios en vez de escribir el suyo. Ya hay tres copias a mano de esta
 * búsqueda en el repo, y la cabecera de `buscarPorModelo` explica por qué la
 * cuarta sería cara: el corte por separador es lo único que impide que
 * `gpt-4` case con `gpt-4o`, que cuesta doce veces menos.
 *
 * Comportamiento que importa, y que los tests fijan:
 *   claveDeCatalogo("claude-haiku-4-5-20251001") === "claude-haiku-4-5"
 *   claveDeCatalogo("claude-fable-5-1")          === "claude-fable-5-1"  (NUNCA "claude-fable-5")
 *   claveDeCatalogo("claude-fable-6")            === undefined
 *
 * Ese segundo caso es el que evita repetir el error que ya costó dinero aquí:
 * las dos generaciones de la familia leen la caché a precios distintos
 * (0,001 frente a 0,00025) y confundirlas mueve el veredicto de una palanca.
 */
export function claveDeCatalogo(model: string): string | undefined {
  return buscarPorModelo(CLAVES_IDENTIDAD, CLAVES_POR_LONGITUD, model) ?? undefined;
}

/** Lo único que puede seguir a la clave para que el id sea el MISMO modelo:
 *  una fecha de instantánea, `2024-07-18` (OpenAI) o `20250929` (Anthropic). */
const FECHA_DE_INSTANTANEA = /^\d{4}-?\d{2}-?\d{2}$/;

/**
 * El precio de lista de un modelo SOLO si es SU fila del catálogo: el id es la
 * clave (con o sin prefijo de proveedor) o una instantánea con fecha de ella.
 *
 * `precioDeLista` deja que un id con sufijo de LETRA herede la fila de su
 * pariente (`-latest`, `-preview`), porque para TARIFAR un informe una cifra
 * aproximada vale más que el precio ilustrativo. Para la referencia no: el
 * sufijo también puede ser otro modelo más barato. `gemini-2.5-flash-lite`
 * heredaba la fila de `gemini-2.5-flash`, y una repetición suya se valoraba al
 * triple de su entrada cacheada real y a unas seis veces su salida: un crédito
 * 2,4 veces mayor que la llamada que reemplazaba, dentro de la base de
 * comisión. Una referencia es un suelo o no es nada, así que cualquier id que no
 * sea exactamente la fila da `undefined` y L6 lo rechaza (`no-cached-price`).
 * El alias legítimo que se pierde (`-latest`) solo cuesta que su repetición
 * siga `estimated`; el cliente lo recupera declarando `costModels`.
 *
 * Vive aquí, y no en src/pipeline/referencia.ts (que la reexporta), porque el
 * gateway valora su gemela coalescida con la MISMA regla (Parte G) y no puede
 * importar del pipeline. Interno: src/index.ts no la reexporta.
 */
export function precioDeListaPropio(model: string, at?: Date | number, tokensDelPrompt?: number): CostModel | undefined {
  const clave = claveDeCatalogo(model);
  if (clave === undefined) return undefined;
  const barra = model.lastIndexOf("/");
  const desnudo = barra >= 0 ? model.slice(barra + 1) : model;
  if (clave !== model && clave !== desnudo) {
    // `buscarPorModelo` ya garantiza que tras la clave viene un separador.
    if (!FECHA_DE_INSTANTANEA.test(desnudo.slice(clave.length + 1))) return undefined;
  }
  // La fila PROPIA, al precio del día de la petición (ver la vigencia arriba)
  // y, si se da, de la longitud de su prompt.
  return precioEnDiaYLongitud(clave, diaUtc(at), tokensDelPrompt);
}
