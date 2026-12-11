import { escapar } from "./carcasa";
import { HOST_APP, portadaDelSitioPublico } from "../hosts/reglas";
// Solo el TIPO: invitacion.ts importa este módulo.
import type { Idioma } from "./invitacion";
import type { Escena } from "./textos-untwice";

/**
 * LA CARCASA DE UNTWICE — la de los correos de Savings (auth e invitación a un
 * equipo) desde el 10-12-2026. Privacy/Shield y GPOS siguen con las suyas
 * (carcasa.ts y la oscura de auth-plantillas.ts), byte a byte.
 *
 * Es la familia de untwice.com: cielo #E6F2FB, tarjeta blanca, tinta #0A0F1F,
 * la marca «UnTwice.» con su ruta en degradado azul→cian→menta y el botón menta
 * con letra tinta, como «Encuentra tu atajo» en la portada.
 *
 * ROBUSTEZ DE CORREO (lo que la carcasa vieja no tenía):
 *  - documento entero con `lang`, tablas `role="presentation"`, todo el estilo
 *    INLINE. El <style> solo añade (móvil, modo oscuro, la fuente de la marca):
 *    sin él el correo se lee igual. Va en varios bloques porque Gmail tira un
 *    bloque entero si no le gusta algo de él, y así no se lleva los otros;
 *  - Outlook de Windows (motor de Word): tabla fantasma de 600 px, la fuente
 *    del sistema forzada y el botón con el relleno de `mso-text-raise`;
 *  - imágenes bloqueadas: el logo tiene `alt` con el estilo del wordmark y
 *    todos los fondos son colores, no imágenes;
 *  - modo oscuro: con `prefers-color-scheme` (Apple Mail, Outlook de Mac…) la
 *    tarjeta pasa a noche y el logo cambia por su versión de letras claras.
 *    Gmail no lee esa consulta y DA LA VUELTA a los colores él solo: por eso el
 *    logo de día lleva un halo color cielo, invisible sobre fondo claro, que
 *    mantiene legibles las letras tinta cuando el fondo se vuelve oscuro;
 *  - de 320 a 600 px de ancho, y muy por debajo de los 102 KB a partir de los
 *    que Gmail corta el mensaje (un test lo mide para cada acción e idioma).
 */

/** El logo de UnTwice, en PNG (los clientes de correo no pintan SVG) construido
 *  desde la ruta y el wordmark del repo. `/correo/` no pasa por el middleware:
 *  se sirve tal cual en app.untwice.com y en savings.bivelio.com, sin redirigir. */
export const LOGO_UNTWICE = `https://${HOST_APP}/correo/untwice-logo.png`;
export const LOGO_UNTWICE_NOCHE = `https://${HOST_APP}/correo/untwice-logo-noche.png`;
const LOGO_ANCHO = 190;
const LOGO_ALTO = 50;

/**
 * LAS ESCENAS DE untwice.com (los personajes del castillo, enteros) encima de
 * la tarjeta. ENCENDIDAS desde el 10-12-2026: untwice.com las publica en JPG
 * (BiVelio/UnTwice#13, comprobado 200 image/jpeg). Por qué fuera de aquí:
 *
 *  - el dibujo es propiedad de BiVelio y NO entra en este repositorio
 *    Apache-2.0 (app/components/piel.ts): se enlaza desde untwice.com;
 *  - untwice.com solo las sirve hoy en WebP con transparencia. Outlook de
 *    Windows no pinta WebP, y Gmail convierte el WebP a JPG, donde la
 *    transparencia no existe: no se puede mandar sin verlo antes;
 *  - viven en `https://untwice.com/correo/<escena>.jpg` (opacas, fondo
 *    cielo, 21–32 KB). Esas rutas no se cambian NUNCA: los correos ya
 *    enviados las enlazan. Para apagarlas, `false` aquí.
 */
export const ARTE_PUBLICADO = true;
export function urlDeEscena(escena: Escena): string {
  return `https://untwice.com/correo/${escena}.jpg`;
}

const CIELO = "#E6F2FB";
const TINTA = "#0A0F1F";
const TINTA_SUAVE = "#34466B";
const TENUE = "#5B6B86";
const LINEA = "#CDD9E5";
const MARCA = "#1D47B8";
const BANDEJA = "#F3F8FD";
const LINEA_BANDEJA = "#DCE6F0";
const MENTA = "#5EF2A5";

const TITULAR = "'Plus Jakarta Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const TEXTO = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const MONO = "ui-monospace,SFMono-Regular,Menlo,Consolas,'Liberation Mono',monospace";

export type AccionCorreo =
  | { tipo: "boton"; enlace: string; etiqueta: string }
  | { tipo: "codigo"; codigo: string };

export interface CorreoUntwice {
  idioma: Idioma;
  /** Va al <title> (texto plano). */
  asunto: string;
  /** La línea de vista previa del buzón; vacía = sin ella. */
  preencabezado: string;
  titulo: string;
  /** Ya compuesto por el llamante: las partes variables llegan escapadas (puede llevar <b>…</b>). */
  cuerpoHtml: string;
  accion: AccionCorreo;
  /** La etiqueta del enlace en texto plano bajo el botón; sin ella no se pinta. */
  enlaceAlternativo?: string;
  /** Caducidad e «ignóralo si no has sido tú» (texto plano). */
  letraPequena: string[];
  /** La escena de untwice.com, si está publicada (ver ARTE_PUBLICADO). */
  escena?: { nombre: Escena; alt: string };
  pie: { lema?: string; propiedad: string };
}

export interface OpcionesCarcasa {
  /** Para las vistas previas y los tests; por defecto, ARTE_PUBLICADO. */
  arte?: boolean;
}

const ESTILO_BASE =
  `body{margin:0!important;padding:0!important;width:100%!important;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%}` +
  `@media only screen and (max-width:600px){` +
  `.ut-exterior{padding:20px 10px 28px!important}` +
  `.ut-caja{padding:30px 22px 28px!important}` +
  `.ut-h1{font-size:24px!important}` +
  `.ut-codigo{font-size:22px!important;letter-spacing:0.12em!important}` +
  `}`;

const ESTILO_NOCHE =
  `:root{color-scheme:light dark;supported-color-schemes:light dark}` +
  `@media (prefers-color-scheme:dark){` +
  `.ut-fondo{background-color:#0A0F1F!important}` +
  `.ut-tarjeta{background-color:#111A2E!important;border-color:#26344F!important}` +
  `.ut-tinta{color:#F1F5FB!important}` +
  `.ut-suave{color:#BAC6DA!important}` +
  `.ut-tenue{color:#97A5BE!important}` +
  `.ut-enlace{color:#A3BEFF!important}` +
  `.ut-bandeja{background-color:#0C1424!important;border-color:#26344F!important}` +
  `.ut-raya{border-color:#26344F!important}` +
  `.ut-logo-dia{display:none!important}` +
  `.ut-logo-noche{display:block!important;max-height:none!important;overflow:visible!important}` +
  `}`;

/** Apple Mail convierte fechas y direcciones en enlaces azules; con esto heredan el color. Va
 *  aparte porque Gmail no admite selectores de atributo y tiraría el bloque del móvil con él. */
const ESTILO_APPLE = `a[x-apple-data-detectors]{color:inherit!important;text-decoration:none!important}`;

/** La fuente de la marca, solo como mejora (Apple Mail la carga; el resto usa la del sistema). */
const ESTILO_FUENTE =
  `@media screen{@font-face{font-family:'Plus Jakarta Sans';font-style:normal;font-weight:200 800;font-display:swap;` +
  `src:url(https://${HOST_APP}/fonts/plus-jakarta-sans-latin-wght-normal.woff2) format('woff2')}}`;

/** Lo que va detrás del preencabezado para que la vista previa no siga con el cuerpo. */
const RELLENO_PREENCABEZADO = "&#847;&zwnj;&nbsp;".repeat(60);

/** El botón menta, a prueba de clientes: tabla + relleno de Outlook con `mso-text-raise`. */
function botonMenta(enlace: string, etiqueta: string): string {
  return (
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:28px 0 0 0"><tr>` +
    `<td align="center" bgcolor="${MENTA}" style="border-radius:999px;background-color:${MENTA};` +
    `background-image:linear-gradient(180deg,#7CF6B9 0%,#4FE69A 100%);box-shadow:0 10px 24px -12px rgba(16,150,90,.55)">` +
    `<a href="${escapar(enlace)}" target="_blank" style="display:inline-block;padding:15px 30px;font-family:${TITULAR};` +
    `font-size:16px;line-height:20px;font-weight:800;color:${TINTA};text-decoration:none;border-radius:999px;mso-padding-alt:0">` +
    `<!--[if mso]><i style="mso-font-width:150%;mso-text-raise:30pt" hidden>&emsp;</i><span style="mso-text-raise:15pt;"><![endif]-->` +
    `${escapar(etiqueta)}&nbsp;<span aria-hidden="true">&rarr;</span>` +
    `<!--[if mso]></span><i style="mso-font-width:150%;" hidden>&emsp;&#8203;</i><![endif]-->` +
    `</a></td></tr></table>`
  );
}

/**
 * El código de un solo uso, grande y en una bandeja (cuando no hay enlace).
 * Supabase deja configurar de 6 a 10 cifras: con 10, a 26 px y sin el <style>
 * del móvil, cabe en una pantalla de 375; con él (22 px), en una de 320.
 */
function bandejaCodigo(codigo: string): string {
  return (
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0 0 0"><tr>` +
    `<td class="ut-bandeja" bgcolor="${BANDEJA}" style="padding:16px 22px;background-color:${BANDEJA};border:1px solid ${LINEA_BANDEJA};border-radius:14px">` +
    `<p class="ut-tinta ut-codigo" style="margin:0;font-family:${MONO};font-size:26px;line-height:34px;letter-spacing:0.16em;font-weight:700;color:${TINTA}">${escapar(codigo)}</p>` +
    `</td></tr></table>`
  );
}

/** El enlace entero en texto, para cuando el botón no funciona. */
function enlaceEnTexto(enlace: string, etiqueta: string): string {
  return (
    `<p class="ut-tenue" style="margin:24px 0 6px 0;font-family:${TEXTO};font-size:13px;line-height:1.5;color:${TENUE}">${escapar(etiqueta)}</p>` +
    `<p style="margin:0;font-family:${MONO};font-size:12px;line-height:1.55;word-break:break-all">` +
    `<a class="ut-enlace" href="${escapar(enlace)}" target="_blank" style="color:${MARCA};text-decoration:none;word-break:break-all">${escapar(enlace)}</a></p>`
  );
}

/** La pastilla en degradado sobre el titular (la ruta de la marca, en pequeño). */
const PASTILLA =
  `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 18px 0"><tr>` +
  `<td width="44" height="6" bgcolor="#22C9EE" style="width:44px;height:6px;font-size:0;line-height:0;mso-line-height-rule:exactly;border-radius:3px;` +
  `background-color:#22C9EE;background-image:linear-gradient(90deg,#2563FF 0%,#22C9EE 55%,#5EF2A5 100%)">&nbsp;</td>` +
  `</tr></table>`;

function logo(portada: string): string {
  const estilo = `display:block;border:0;width:${LOGO_ANCHO}px;height:auto;font-family:${TITULAR};font-size:24px;line-height:${LOGO_ALTO}px;font-weight:800`;
  return (
    `<a href="${escapar(portada)}" target="_blank" style="text-decoration:none">` +
    `<img class="ut-logo-dia" src="${LOGO_UNTWICE}" width="${LOGO_ANCHO}" height="${LOGO_ALTO}" alt="UnTwice" style="${estilo};color:${TINTA}" />` +
    `<!--[if !mso]><!--><div class="ut-logo-noche" style="display:none;max-height:0;overflow:hidden;mso-hide:all">` +
    `<img src="${LOGO_UNTWICE_NOCHE}" width="${LOGO_ANCHO}" height="${LOGO_ALTO}" alt="UnTwice" style="${estilo};color:#F1F5FB" />` +
    `</div><!--<![endif]-->` +
    `</a>`
  );
}

function escena(e: NonNullable<CorreoUntwice["escena"]>): string {
  // Fuera de Outlook de Windows (no hace falta allí y ahorra la descarga).
  // Decorativa: alt vacío. Con las imágenes bloqueadas, su descripción salía
  // como primera línea de la tarjeta, encima del título (revisión del #658).
  // `e.alt` se conserva en los textos por si un día se usa en otra parte.
  void e.alt;
  return (
    `<!--[if !mso]><!--><img src="${urlDeEscena(e.nombre)}" width="598" alt="" ` +
    `style="display:block;width:100%;max-width:598px;height:auto;border:0;border-radius:21px 21px 0 0;background-color:${CIELO};` +
    `font-family:${TEXTO};font-size:13px;line-height:1.4;color:${TINTA_SUAVE}" /><!--<![endif]-->`
  );
}

/** Una palabra sin cortes (la dirección de quien invita, un nombre largo) se parte
 *  en vez de ensanchar el correo más que la pantalla. */
const PARTIR = "overflow-wrap:anywhere;word-break:break-word";

/** «EIN 35-2973094» no se parte por el guion en una pantalla estrecha. */
function sinPartirElEin(html: string): string {
  return html.replace(/EIN \d{2}-\d{7}/, (ein) => `<span style="white-space:nowrap">${ein}</span>`);
}

/** El correo entero, listo para Resend. Función PURA: todo lo variable llega escapado o se escapa aquí. */
export function correoUntwice(c: CorreoUntwice, opciones: OpcionesCarcasa = {}): string {
  const portada = portadaDelSitioPublico(c.idioma);
  const conArte = (opciones.arte ?? ARTE_PUBLICADO) && Boolean(c.escena);
  const accion = c.accion.tipo === "boton" ? botonMenta(c.accion.enlace, c.accion.etiqueta) : bandejaCodigo(c.accion.codigo);
  const alternativo =
    c.accion.tipo === "boton" && c.enlaceAlternativo ? enlaceEnTexto(c.accion.enlace, c.enlaceAlternativo) : "";
  const letra = c.letraPequena
    .map(
      (l, i) =>
        `<p class="ut-tenue" style="margin:${i === 0 ? "0" : "6px"} 0 0 0;font-family:${TEXTO};font-size:13px;line-height:1.6;color:${TENUE}">${escapar(l)}</p>`,
    )
    .join("");

  return [
    `<!DOCTYPE html>`,
    `<html lang="${c.idioma}" dir="ltr" xmlns="http://www.w3.org/1999/xhtml" xmlns:o="urn:schemas-microsoft-com:office:office">`,
    `<head>`,
    `<meta charset="utf-8">`,
    `<meta name="viewport" content="width=device-width,initial-scale=1">`,
    `<meta name="x-apple-disable-message-reformatting">`,
    `<meta name="format-detection" content="telephone=no,date=no,address=no,email=no,url=no">`,
    `<meta name="color-scheme" content="light dark">`,
    `<meta name="supported-color-schemes" content="light dark">`,
    `<title>${escapar(c.asunto)}</title>`,
    `<!--[if mso]><noscript><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml></noscript>` +
      `<style>table,td,h1,p,a,span{font-family:'Segoe UI',Arial,sans-serif!important}</style><![endif]-->`,
    `<style>${ESTILO_BASE}</style>`,
    `<style>${ESTILO_APPLE}</style>`,
    `<style>${ESTILO_NOCHE}</style>`,
    `<style>${ESTILO_FUENTE}</style>`,
    `</head>`,
    `<body class="ut-fondo" style="margin:0;padding:0;background-color:${CIELO}">`,
    c.preencabezado
      ? `<div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;mso-hide:all;font-size:1px;line-height:1px;color:${CIELO}">` +
        `${escapar(c.preencabezado)}${RELLENO_PREENCABEZADO}</div>`
      : "",
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="ut-fondo" bgcolor="${CIELO}" style="background-color:${CIELO}">`,
    `<tr><td align="center" class="ut-exterior" style="padding:32px 16px 40px 16px">`,
    `<!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" align="center"><tr><td><![endif]-->`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;margin:0 auto">`,
    // El logo, sobre el cielo, como la cabecera de untwice.com.
    `<tr><td align="left" style="padding:0 4px 20px 4px">${logo(portada)}</td></tr>`,
    // La tarjeta.
    `<tr><td class="ut-tarjeta" bgcolor="#FFFFFF" style="background-color:#FFFFFF;border:1px solid ${LINEA};border-radius:22px;` +
      `box-shadow:0 18px 40px -28px rgba(20,40,90,.35)">`,
    conArte && c.escena ? escena(c.escena) : "",
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>`,
    `<td class="ut-caja" align="left" style="padding:36px 40px 34px 40px">`,
    PASTILLA,
    `<h1 class="ut-tinta ut-h1" style="margin:0 0 12px 0;font-family:${TITULAR};font-size:28px;line-height:1.2;font-weight:800;` +
      `letter-spacing:-0.02em;color:${TINTA};${PARTIR}">${escapar(c.titulo)}</h1>`,
    `<p class="ut-suave" style="margin:0;font-family:${TEXTO};font-size:16px;line-height:1.6;color:${TINTA_SUAVE};${PARTIR}">${c.cuerpoHtml}</p>`,
    accion,
    alternativo,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:28px 0 0 0"><tr>` +
      `<td class="ut-raya" style="border-top:1px solid #E3EAF2;padding:18px 0 0 0">${letra}</td></tr></table>`,
    `</td></tr></table>`,
    `</td></tr>`,
    // El pie: el lema (una vez), el sitio y la línea legal.
    `<tr><td align="left" style="padding:24px 4px 0 4px">`,
    c.pie.lema
      ? `<p class="ut-suave" style="margin:0 0 8px 0;font-family:${TEXTO};font-size:13px;line-height:1.5;color:${TINTA_SUAVE}">${escapar(c.pie.lema)}</p>`
      : "",
    `<p style="margin:0 0 6px 0;font-family:${TEXTO};font-size:13px;line-height:1.5">` +
      `<a class="ut-enlace" href="${escapar(portada)}" target="_blank" style="color:${MARCA};text-decoration:none;font-weight:600">untwice.com</a></p>`,
    `<p class="ut-tenue" style="margin:0;font-family:${TEXTO};font-size:12px;line-height:1.6;color:${TENUE}">${sinPartirElEin(escapar(c.pie.propiedad))}</p>`,
    `</td></tr>`,
    `</table>`,
    `<!--[if mso]></td></tr></table><![endif]-->`,
    `</td></tr></table>`,
    `</body>`,
    `</html>`,
  ].join("\n");
}

/** El texto plano del mismo correo (paridad con el HTML: mismo orden, el enlace entero). */
export function textoUntwice(c: {
  titulo: string;
  cuerpo: string;
  accion: AccionCorreo;
  letraPequena: string[];
  pie: { lema?: string; propiedad: string };
  idioma: Idioma;
}): string {
  const accion = c.accion.tipo === "boton" ? `${c.accion.etiqueta}:\n${c.accion.enlace}` : c.accion.codigo;
  return [
    c.titulo,
    "",
    c.cuerpo,
    "",
    accion,
    "",
    ...c.letraPequena,
    "",
    "—",
    ...(c.pie.lema ? [c.pie.lema] : []),
    portadaDelSitioPublico(c.idioma),
    c.pie.propiedad,
  ].join("\n");
}
