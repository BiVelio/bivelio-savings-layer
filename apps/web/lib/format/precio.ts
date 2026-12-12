import type { Importe } from "@/lib/stripe/pricing";

/**
 * Formatea el precio de SUSCRIPCIÓN para mostrarlo.
 *
 * NO confundir con `app/[locale]/dashboard/format.ts`, cuyo `money()` fija `"$"` y
 * abrevia a `$1.2k`: ese formatea el GASTO EN TOKENS del proveedor, que está en dólares
 * con razón —es lo que cobra OpenAI— y lo consumen diez componentes del panel. Son dos
 * monedas distintas conviviendo en el mismo producto, y mezclarlas rompería el cálculo
 * de ahorro.
 *
 * DOS REGLAS DE DETERMINISMO, y las dos vienen de un fallo real:
 *
 *  1. El `locale` se pasa SIEMPRE explícito, nunca se infiere del runtime.
 *     `dashboard/format.ts:11-16` documenta que `toLocaleString()` sin locale rompió la
 *     hidratación de React (error #418): el servidor pintaba "1,212" y el navegador en
 *     español "1.212", y esa diferencia de TEXTO tumbaba el componente.
 *  2. Esta función se llama SOLO EN EL SERVIDOR, y a los componentes de cliente les baja
 *     la cadena ya formateada como prop. `Intl.NumberFormat` puede diferir entre la ICU
 *     de Node y la del navegador en detalles invisibles —el tipo de espacio antes del
 *     símbolo, por ejemplo—, así que formatear en los dos lados reabriría exactamente el
 *     mismo problema por otra puerta.
 */
/**
 * Monedas SIN decimales. Stripe las expresa en unidades ENTERAS, no en centésimas,
 * así que dividir entre 100 daría un importe 100 veces menor. Hoy solo cobramos en
 * euros, pero el fallo sería silencioso y de una magnitud absurda el día que no.
 * Lista de Stripe (https://docs.stripe.com/currencies#zero-decimal).
 */
const SIN_DECIMALES = new Set([
  "bif", "clp", "djf", "gnf", "jpy", "kmf", "krw", "mga",
  "pyg", "rwf", "ugx", "vnd", "vuv", "xaf", "xof", "xpf",
]);

export function formatearPrecio(locale: string, importe: Importe): string {
  const codigo = importe.currency.toUpperCase();
  const divisor = SIN_DECIMALES.has(importe.currency.toLowerCase()) ? 1 : 100;
  return formatoDeImporte(locale, {
    currency: codigo,
    // Oculta los decimales SOLO si son cero: "4 €" se lee mejor que "4,00 €" en una
    // tarjeta de precio, pero el día que el importe sea 4,50 € se muestra entero. Un
    // `maximumFractionDigits: 0` fijo lo redondearía a "5 €", que sería mentir — justo
    // lo que este módulo existe para evitar.
    trailingZeroDisplay: "stripIfInteger",
  }).format(importe.amount / divisor);
}

/**
 * EL FORMATO DE UN IMPORTE en el idioma de la página: el `Intl.NumberFormat`
 * de ese idioma (su separador de millares y de decimales, el lugar y el
 * espacio del símbolo), con los millares SIEMPRE agrupados.
 *
 * POR QUÉ «always» (11-12-2026, auditoría final). Para es, it y pl la regla
 * por defecto de CLDR (`minimumGroupingDigits: 2`) no agrupa las cifras de
 * cuatro dígitos: el alta en español decía «1290 € / año» y untwice.com/es/pricing/
 * dice «1.290 €». Con «always», la app dice lo mismo que el sitio en los cuatro
 * idiomas que publica (GET, 11-12-2026: «€1,290», «1.290 €», «1.290 €» y
 * «1 290 €» en en, es, ca y fr) y agrupa igual en los otros ocho
 * (de «1.290 €», it «1.290 €», pt «1 290 €» —el de Portugal, ver
 * `localeDeLosImportes`—, nl «€ 1.290», pl «1 290 €», tr «€1.290», id «€1.290»,
 * vi «1.290 €»). Las cifras de tres dígitos no cambian.
 *
 * Solo en el SERVIDOR, como `formatearPrecio` (ver arriba): «always» es de
 * Intl.NumberFormat v3 y un navegador viejo lo leería como `true`.
 */
export function formatoDeImporte(locale: string, opciones: Intl.NumberFormatOptions & { currency: string }): Intl.NumberFormat {
  return new Intl.NumberFormat(localeDeLosImportes(locale), { ...opciones, style: "currency", useGrouping: "always" });
}

/**
 * EL PORTUGUÉS DE LOS IMPORTES ES EL DE PORTUGAL (auditoría final, 12-12-2026).
 * Los textos en portugués de la web son de Portugal («palavra-passe», «registos»,
 * «Cria a tua conta»), pero `pt` a secas es, para Intl, el de Brasil: «€ 22,50»
 * y «€ 1.290», con el símbolo delante. En Portugal se escribe «22,50 €» y
 * «1 290 €», con el espacio de millares, que es lo que da `pt-PT`. Solo los
 * importes: las fechas en `pt` ya salen como en Portugal («31 de dez.»;
 * `pt-PT` las daría en cifras, «31/12»).
 */
export function localeDeLosImportes(locale: string): string {
  return locale === "pt" ? "pt-PT" : locale;
}
