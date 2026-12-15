/** Treinta marcas seguidas; las dos kana de media anchura lo son en cuanto se normalizan. */
const RACHA = /[\p{M}ﾞﾟ]{30}(?=[\p{M}ﾞﾟ])/gu;

/**
 * Corta las rachas de marcas combinantes de más de treinta con un U+034F, que no
 * se ve: es el «Stream-Safe Text Format» de Unicode (UAX #15).
 *
 * `String.prototype.normalize` ordena cada racha, y con miles de marcas apiladas
 * sobre una letra cuesta el cuadrado: 50.000 caracteres paraban el proceso 7 s.
 * Ninguna lengua apila más de treinta, así que cualquier otro texto sale igual.
 * Va delante de todo `normalize` sobre texto de quien llama.
 */
export function acotarMarcas(texto: string): string {
  return texto.replace(RACHA, "$&͏");
}
