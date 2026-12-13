/**
 * LA INSIGNIA DE UNTWICE FOR STARTUPS: LOS ENLACES PARA COMPARTIRLA (13-12-2026).
 *
 * CEO: «un popup con una insignia de UnTwice for Startup que los equipos puedan
 * con un link enviar por correo, por linkedin o por twitter y poderlo compartir
 * donde quieran». La ventana es `app/components/app/DistintivoDeStartups.tsx`;
 * aquí solo están las reglas PURAS (sin red, sin navegador, sin base de datos)
 * que construyen lo que se comparte, para poder probarlas una a una.
 *
 * EL CONTRATO CON UNTWICE.COM (fijo). La web sirve la insignia en
 * `/compartido/startups/` (`INSIGNIA.ficheros`), igual para todos los idiomas,
 * y la landing del programa en `/<l>/startups/` para `en`, `es`, `ca` y `fr`.
 * El enlace que se comparte es esa landing, en el idioma de quien comparte (el
 * resto de idiomas, en inglés), con tres parámetros utm y NADA MÁS:
 *
 *   https://untwice.com/<l>/startups/?utm_source=insignia&utm_medium=<canal>&utm_campaign=untwice-for-startups
 *
 * SIN SEGUIMIENTO DE LA PERSONA. Ninguna función de este fichero recibe la
 * organización, la cuenta ni la persona: no pueden ponerlas en un enlace
 * aunque quisieran. El canal (`copiar`, `correo`, `linkedin`, `x`, `web`) es lo
 * único que distingue un enlace de otro, y es el mismo para todas las
 * empresas del programa. Lo vigila lib/startups/insignia.test.ts.
 *
 * Nada de cifras de ahorro: el texto que se comparte lo pone el catálogo
 * (`dashboard.insigniaStartups.texto`) y habla del programa, no del ahorro.
 */

/** La web pública, la que sirve la landing y la insignia. */
const SITIO = "https://untwice.com";
const CARPETA = `${SITIO}/compartido/startups`;

export const INSIGNIA = {
  /** El nombre del programa, igual en todos los idiomas (es una marca). */
  nombre: "UnTwice for Startups",
  /** `utm_source` de todo lo que sale de la insignia. */
  fuente: "insignia",
  /** `utm_campaign` de todo lo que sale de la insignia. */
  campana: "untwice-for-startups",
  /** La cuenta de UnTwice en X (`via=` del enlace para publicar). */
  cuentaDeX: "UnTwiceDev",
  /** Los ficheros de la insignia en untwice.com (el contrato). */
  ficheros: {
    horizontalSvg: `${CARPETA}/insignia-untwice-for-startups.svg`,
    horizontalPng: `${CARPETA}/insignia-untwice-for-startups.png`,
    cuadradaSvg: `${CARPETA}/insignia-untwice-for-startups-cuadrada.svg`,
    cuadradaPng: `${CARPETA}/insignia-untwice-for-startups-cuadrada.png`,
  },
  /** El `<img>` del código para tu web: la horizontal (480 × 160) a la mitad. */
  ancho: 240,
  alto: 80,
} as const;

/** Por dónde sale el enlace: es el `utm_medium`. */
export const CANALES = ["copiar", "correo", "linkedin", "x", "web"] as const;
export type Canal = (typeof CANALES)[number];

/** Los idiomas en que untwice.com tiene la landing del programa. */
export const IDIOMAS_DE_LA_LANDING = ["en", "es", "ca", "fr"] as const;
export type IdiomaDeLaLanding = (typeof IDIOMAS_DE_LA_LANDING)[number];

/**
 * El idioma de la landing para el idioma de la app: `es`, `ca` y `fr` tienen
 * la suya; los otros nueve (y cualquier valor raro), la inglesa. Acepta
 * variantes regionales (`es-MX`, `fr_CA`).
 */
export function idiomaDeLaLanding(locale: string | null | undefined): IdiomaDeLaLanding {
  const base = (locale ?? "").trim().toLowerCase().split(/[-_]/)[0] ?? "";
  return base === "es" || base === "ca" || base === "fr" ? base : "en";
}

/** La landing del programa en ese idioma, sin parámetros. */
export function landingDelPrograma(locale: string | null | undefined): string {
  return `${SITIO}/${idiomaDeLaLanding(locale)}/startups/`;
}

/** EL enlace que se comparte: la landing con los tres utm del canal, y nada más. */
export function enlaceDeLaInsignia(locale: string | null | undefined, canal: Canal): string {
  const consulta = new URLSearchParams({ utm_source: INSIGNIA.fuente, utm_medium: canal, utm_campaign: INSIGNIA.campana });
  return `${landingDelPrograma(locale)}?${consulta.toString()}`;
}

/** Compartir en LinkedIn: su diálogo para compartir un enlace (lee la vista previa de la landing). */
export function enlaceParaLinkedIn(locale: string | null | undefined): string {
  return `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(enlaceDeLaInsignia(locale, "linkedin"))}`;
}

/** Publicar en X: el texto, el enlace y `via=UnTwiceDev` (X añade «vía @UnTwiceDev»). */
export function enlaceParaX(locale: string | null | undefined, texto: string): string {
  return (
    `https://x.com/intent/post?text=${encodeURIComponent(texto)}` +
    `&url=${encodeURIComponent(enlaceDeLaInsignia(locale, "x"))}` +
    `&via=${INSIGNIA.cuentaDeX}`
  );
}

/**
 * Enviar por correo: un `mailto:` sin destinatario (lo pone quien envía), con
 * asunto y cuerpo. El cuerpo es el texto, una línea en blanco y el enlace.
 * Todo con `encodeURIComponent` (los espacios, `%20`: un `+` saldría tal cual
 * en el correo) y los saltos de línea como CRLF, como pide el RFC 6068.
 */
export function enlaceDeCorreo(locale: string | null | undefined, { asunto, texto }: { asunto: string; texto: string }): string {
  const cuerpo = `${texto}\r\n\r\n${enlaceDeLaInsignia(locale, "correo")}`;
  return `mailto:?subject=${encodeURIComponent(asunto)}&body=${encodeURIComponent(cuerpo)}`;
}

/** Escapa un valor para ponerlo entre comillas en un atributo HTML. */
function atributo(valor: string): string {
  return valor.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * El código para tu web: la insignia horizontal de untwice.com, enlazada a la
 * landing con `utm_medium=web`. Los `&` del enlace van como `&amp;`, que es lo
 * correcto dentro de un atributo HTML (el navegador los lee como `&`).
 */
export function codigoParaTuWeb(locale: string | null | undefined): string {
  const href = atributo(enlaceDeLaInsignia(locale, "web"));
  const src = atributo(INSIGNIA.ficheros.horizontalSvg);
  return `<a href="${href}"><img src="${src}" alt="${atributo(INSIGNIA.nombre)}" width="${INSIGNIA.ancho}" height="${INSIGNIA.alto}"></a>`;
}

/** Las cuatro descargas de la insignia, en el orden en que se ofrecen. */
export const DESCARGAS = [
  { forma: "horizontal", formato: "PNG", url: INSIGNIA.ficheros.horizontalPng },
  { forma: "horizontal", formato: "SVG", url: INSIGNIA.ficheros.horizontalSvg },
  { forma: "cuadrada", formato: "PNG", url: INSIGNIA.ficheros.cuadradaPng },
  { forma: "cuadrada", formato: "SVG", url: INSIGNIA.ficheros.cuadradaSvg },
] as const satisfies readonly { forma: "horizontal" | "cuadrada"; formato: "PNG" | "SVG"; url: string }[];

/**
 * Todo lo que ofrece la ventana, de una vez: el enlace para copiar, el correo,
 * LinkedIn, X y el código para tu web. Recibe el idioma y los textos ya
 * traducidos; nada de la organización.
 */
export function enlacesParaCompartir(
  locale: string | null | undefined,
  textos: { texto: string; asunto: string },
): { copiar: string; correo: string; linkedin: string; x: string; codigo: string } {
  return {
    copiar: enlaceDeLaInsignia(locale, "copiar"),
    correo: enlaceDeCorreo(locale, { asunto: textos.asunto, texto: textos.texto }),
    linkedin: enlaceParaLinkedIn(locale),
    x: enlaceParaX(locale, textos.texto),
    codigo: codigoParaTuWeb(locale),
  };
}

/** La clave de localStorage que recuerda que la ventana ya se abrió sola en esta organización. */
export const CLAVE_DE_LA_VENTANA = "untwice.startups.insignia";

/** La clave de una organización: su `ambito` (un resumen opaco, nunca el id). */
export function claveDeLaVentana(ambito: string): string {
  return `${CLAVE_DE_LA_VENTANA}:${ambito}`;
}
