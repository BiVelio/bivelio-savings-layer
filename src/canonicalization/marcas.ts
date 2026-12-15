/**
 * Treinta marcas combinantes seguidas. Las dos kana de media anchura lo son en
 * cuanto se normalizan; el U+034F no cuenta, porque es el que corta la racha.
 */
const RACHA = /(?:[^\P{M}\u034F]|[\uFF9E\uFF9F]){30}(?=[^\P{M}\u034F]|[\uFF9E\uFF9F])/gu;

/**
 * `String.prototype.normalize` sin el coste al cuadrado, y la ÚNICA forma de
 * normalizar texto de quien llama (lo vigila test/normalizar-acotado.test.ts).
 *
 * El motor ordena cada racha de marcas, y con miles apiladas sobre una letra
 * 50.000 caracteres paraban el proceso varios segundos. Aquí las rachas de más de
 * treinta se cortan con un U+034F, que no se ve: es el «Stream-Safe Text Format»
 * de Unicode (UAX #15). Ninguna lengua apila más de treinta, así que cualquier
 * otro texto sale igual que con `normalize`.
 *
 * Cortar y normalizar van en el mismo paso a propósito: un signo borrado entre
 * los dos vuelve a juntar las rachas.
 */
export function normalizar(texto: string, forma: "NFC" | "NFD" | "NFKC" | "NFKD"): string {
  return texto.replace(RACHA, "$&\u034F").normalize(forma);
}
