import { createHash, createHmac, randomBytes } from "node:crypto";

import {
  FORMA_DEL_SOCIO,
  correoDelDominio,
  esCorreoValido,
  esEmisorDeStartups,
  normalizarCorreo,
  normalizarDominio,
} from "@/lib/billing/startups";
import { esCorreoDesechable } from "@/lib/license/medir";

/**
 * LA CONSOLA DE UNTWICE FOR STARTUPS — las reglas puras (sin red ni base).
 *
 * La consola es lo que pidió el CEO el 12-12-2026: que el programa funcione
 * solo y que únicamente él tenga, en el menú, una entrada para invitar a las
 * comunidades de los programas de socios. Comunidades con su enlace privado de
 * solicitud, la cola de solicitudes, las invitaciones (una o en lote) que
 * mandan el correo solas, la guarda de la apertura y el registro. El vale es el de siempre
 * (lib/billing/startups.ts): aquí no se firma nada de otra manera.
 *
 * APAGADA POR DEFECTO. Sin BVSALA_STARTUPS_CONSOLA=1 no hay entrada en el menú,
 * todas sus páginas y rutas responden 404 y el formulario público no existe. El
 * checkout solo mira la base para un vale EMITIDO POR LA CONSOLA (su `vale_id`
 * empieza por `consola_`, `esValeDeLaConsola`), que no puede existir sin ella:
 * fusionar esto no cambia nada en producción.
 * Encendida, además hace falta ser emisor (BVSALA_STARTUPS_EMISORES, con
 * BVSALA_STARTUPS=1) y tener el correo verificado: la misma puerta que la
 * página de los enlaces manuales.
 *
 * EL REPO ES PÚBLICO: ningún nombre de socio vive aquí. Los nombres los escribe
 * el emisor en la base (bvsala.startups_comunidades, 0038).
 */

type Entorno = Record<string, string | undefined>;

export const CONSOLA = {
  /** El interruptor: solo «1» la enciende. */
  interruptor: "BVSALA_STARTUPS_CONSOLA",
  /** Los dominios de prueba que recibían el correo antes de la apertura. No es secreta. */
  dominiosDePrueba: "BVSALA_STARTUPS_DOMINIOS_PRUEBA",
  /**
   * LA APERTURA: lo más pronto que la consola manda un correo a una empresa
   * real. D8 (12-12-2026) la puso en el 1-1-2027; el CEO la sustituyó el
   * 14-12-2026, «TIENE QUE ACTIVARSE YA»: una startup aprobada recibe su
   * invitación y activa su año gratis ya. Medianoche UTC del 14-12-2026: ya ha
   * pasado, así que todo sale al momento y lo que quedó `programada` entre el
   * 12 y el 13 lo manda el emisor con «Enviar ahora».
   *
   * El −85 % y el programa siguen sin mezclarse por las otras dos vías: la
   * rama del vale no lleva ni descuento ni códigos (lib/billing/startups.ts) y
   * las condiciones publicadas del −85 % dicen que no se aplica a las
   * suscripciones activadas con UnTwice for Startups (`pricingPage.offer.until` y
   * la nota del panel, `dashboard.accountPlanStrip.offerNote`).
   */
  aperturaMs: Date.UTC(2026, 11, 14, 0, 0, 0),
  /** Líneas por lote: el envío va a ritmo de Resend y la función tiene un tope de tiempo. */
  maxLote: 50,
  /** Programadas que salen por pulsación de «Enviar ahora» (se pulsa otra vez para el resto). */
  maxPorPulsacion: 50,
  /** Pausa entre dos correos: Resend admite 2 por segundo por defecto. */
  pausaEntreEnviosMs: 600,
  /**
   * Una invitación «enviando» más vieja que esto se dio por perdida (la
   * función se cortó entre reservar el envío y apuntar el resultado): se puede
   * reenviar. Holgado frente a los 120 s que dura como mucho una petición.
   */
  envioAtascadoMs: 15 * 60_000,
  /** Lo más largo de cada texto. */
  maxEmpresa: 120,
  maxNombre: 120,
  maxNotas: 2000,
  maxNota: 500,
  maxMotivo: 500,
  maxDominiosPorComunidad: 200,
} as const;

/** ¿Está encendida la consola? Solo con BVSALA_STARTUPS_CONSOLA=1 exactamente. */
export function consolaEncendida(entorno: Entorno = process.env): boolean {
  return (entorno[CONSOLA.interruptor] ?? "").trim() === "1";
}

/**
 * ¿Puede esta persona usar la consola? Encendida, emisor (lo que exige
 * BVSALA_STARTUPS=1 y estar en BVSALA_STARTUPS_EMISORES) y con el correo
 * verificado. Para todos los demás la consola no existe.
 */
export function puedeUsarLaConsola(
  usuario: { email: string | null | undefined; emailConfirmado: boolean } | null | undefined,
  entorno: Entorno = process.env,
): boolean {
  return consolaEncendida(entorno) && puedeUsarLosEnlacesAMano(usuario, entorno);
}

/**
 * ¿Puede esta persona abrir la página de los enlaces a mano y el histórico del
 * programa (/dashboard/startups)? Emisor (BVSALA_STARTUPS=1 y en
 * BVSALA_STARTUPS_EMISORES) y con el correo verificado. No pide la consola:
 * esa página existía antes que ella y no depende de su interruptor.
 */
export function puedeUsarLosEnlacesAMano(
  usuario: { email: string | null | undefined; emailConfirmado: boolean } | null | undefined,
  entorno: Entorno = process.env,
): boolean {
  return Boolean(usuario) && usuario!.emailConfirmado && esEmisorDeStartups(usuario!.email, entorno);
}

/** Qué entradas del programa lleva el raíl. */
export interface StartupsEnElRail {
  /** Las cuatro páginas de la consola (Comunidades, Invitaciones, Solicitudes, Actividad). */
  consola: boolean;
  /** La página de los enlaces a mano y el histórico de empresas (/dashboard/startups). */
  enlacesAMano: boolean;
}

/**
 * LO QUE EL RAÍL ENSEÑA DEL PROGRAMA A ESTA PERSONA, decidido en el SERVIDOR
 * con las mismas puertas que las páginas a las que lleva: la consola con
 * `puedeUsarLaConsola` y los enlaces a mano con `puedeUsarLosEnlacesAMano`.
 * `null` para cualquiera que no sea emisor: entonces el raíl no recibe nada
 * del programa, ni la cabecera ni una sola entrada.
 */
export function startupsEnElRail(
  usuario: { email: string | null | undefined; emailConfirmado: boolean } | null | undefined,
  entorno: Entorno = process.env,
): StartupsEnElRail | null {
  const consola = puedeUsarLaConsola(usuario, entorno);
  const enlacesAMano = puedeUsarLosEnlacesAMano(usuario, entorno);
  return consola || enlacesAMano ? { consola, enlacesAMano } : null;
}

// ── Las comunidades ──────────────────────────────────────────────────────────

export const MODOS = ["manual", "auto", "solo_invitacion"] as const;
export type ModoDeComunidad = (typeof MODOS)[number];

export function esModo(m: unknown): m is ModoDeComunidad {
  return typeof m === "string" && (MODOS as readonly string[]).includes(m);
}

/** ¿Es un código de comunidad? El mismo formato que el `socio` del vale. */
export function esCodigoDeComunidad(c: unknown): c is string {
  return typeof c === "string" && FORMA_DEL_SOCIO.test(c);
}

/**
 * El código lo escribe SIEMPRE el emisor (12-12-2026): su registro privado de
 * socios ya reparte códigos (olas, marketplaces, el de sus pruebas) y uno
 * puesto aquí «por orden» podría ser el de otro socio. El código viaja en cada
 * vale y en Stripe (`socio`) y no se puede cambiar cuando la comunidad ya tiene
 * invitaciones. `null` si falta o no tiene forma.
 */
export function codigoPedido(c: unknown): string | null {
  const pedido = typeof c === "string" ? c.trim().toLowerCase() : "";
  return esCodigoDeComunidad(pedido) ? pedido : null;
}

/**
 * Una lista de dominios escrita a mano (comas, saltos de línea o espacios):
 * normalizada, sin repetidos y con lo que no es un dominio aparte, para
 * decírselo a quien la escribe en vez de tirarlo en silencio.
 */
export function listaDeDominios(texto: string | readonly string[] | null | undefined): { dominios: string[]; invalidos: string[] } {
  const trozos = (Array.isArray(texto) ? texto.join(",") : String(texto ?? ""))
    .split(/[\s,;]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  const dominios: string[] = [];
  const invalidos: string[] = [];
  for (const t of trozos) {
    const d = normalizarDominio(t);
    if (!d) invalidos.push(t.slice(0, 80));
    else if (!dominios.includes(d)) dominios.push(d);
  }
  return { dominios, invalidos };
}

/** ¿Está el dominio en la lista, él o un dominio del que es subdominio? (Los dominios de prueba de antes de la apertura.) */
export function dominioEnLista(dominio: string, lista: readonly string[]): boolean {
  const d = normalizarDominio(dominio);
  if (!d) return false;
  return lista.some((l) => d === l || d.endsWith(`.${l}`));
}

/**
 * «UNA VEZ POR EMPRESA» MIRA LA FAMILIA DEL DOMINIO: él, los dominios de los
 * que es subdominio y sus subdominios. `eu.acme.com` es la misma empresa que
 * `acme.com`: quien controla el DNS de acme.com puede crear buzones en cada
 * subdominio, y sin esto pediría un año por cada uno. Los padres, con dos
 * etiquetas como mínimo (nunca `com`).
 */
export function padresDelDominio(dominio: string): string[] {
  const etiquetas = dominio.split(".");
  const padres: string[] = [];
  for (let i = 1; i <= etiquetas.length - 2; i++) padres.push(etiquetas.slice(i).join("."));
  return padres;
}

/** ¿Son la misma empresa? Iguales, o uno subdominio del otro. */
export function mismaEmpresa(a: string, b: string): boolean {
  return a === b || a.endsWith(`.${b}`) || b.endsWith(`.${a}`);
}

/**
 * ¿Admite solicitudes por su enlace? Activa, con enlace, y sin ser «solo
 * invitación». Si no, la página pública da 404: nadie sabe que hubo algo.
 */
export function admiteSolicitudes(c: { activa: boolean; modo: string; enlace_huella: string | null }): boolean {
  return c.activa && c.modo !== "solo_invitacion" && c.enlace_huella !== null;
}

/**
 * Lo que pasa con una solicitud nueva: en modo `auto`, con el dominio EXACTO
 * en la lista de la comunidad (un subdominio no: `eu.acme.com` no se aprueba
 * solo porque esté `acme.com`), sin el campo trampa relleno y siendo la
 * primera de su empresa (ni una invitación viva ni otra solicitud pendiente o
 * aprobada en la familia del dominio), se aprueba sola; si no, espera al
 * emisor, que la ve en la cola con sus avisos.
 */
export function decidirSolicitud(
  c: { modo: string; dominios: readonly string[] },
  dominio: string,
  contexto: { trampa?: boolean; primeraDeSuEmpresa?: boolean } = {},
): "aprobar" | "pendiente" {
  const d = normalizarDominio(dominio);
  if (!d || c.modo !== "auto" || !c.dominios.includes(d)) return "pendiente";
  if (contexto.trampa || contexto.primeraDeSuEmpresa === false) return "pendiente";
  return "aprobar";
}

// ── El enlace privado de solicitud de cada comunidad ─────────────────────────

/**
 * EL TOKEN DEL ENLACE DE SOLICITUD. No se guarda: se DERIVA del secreto del
 * programa con su propia clave (`…/solicitud`, distinta de la del correo y de
 * la de la firma del vale, así que no sirve para fabricar ninguna de las dos),
 * el id de la comunidad y la versión del enlace. La base solo guarda su huella
 * SHA-256, para encontrar la comunidad. Así el emisor puede volver a ver y
 * copiar el enlace cuando quiera, y quien lea la base no lo puede rehacer.
 * Rotar = subir la versión; retirarlo = versión nula. Rotar el secreto cambia
 * todos (la consola lo detecta: la huella deja de casar).
 */
function claveDeSolicitudes(secreto: string): Buffer {
  return createHmac("sha256", secreto).update("bvsala-startups/v1/solicitud").digest();
}

export function tokenDeSolicitud(secreto: string, comunidadId: string, version: number): string {
  if (!Number.isSafeInteger(version) || version < 1) throw new Error("tokenDeSolicitud: versión no válida");
  return createHmac("sha256", claveDeSolicitudes(secreto)).update(`${comunidadId}.${version}`).digest("base64url");
}

/** La huella que se guarda (hex, 64). */
export function huellaDeToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

const FORMA_DEL_TOKEN = /^[A-Za-z0-9_-]{43}$/;
export function esFormaDeToken(t: unknown): t is string {
  return typeof t === "string" && FORMA_DEL_TOKEN.test(t);
}

/** El enlace que el emisor da a la comunidad. La página no nombra a nadie. */
export function enlaceDeSolicitud(origen: string, locale: string, token: string): string {
  return `${origen}/${locale}/startups/solicitar/${token}`;
}

/**
 * El token VIGENTE de una comunidad, para enseñarlo en la consola: `null` sin
 * enlace (retirado o nunca creado) y `"desincronizado"` si el que se deriva
 * hoy no casa con la huella guardada (se rotó el secreto: hay que crear uno
 * nuevo, y el viejo ya no se puede enseñar).
 */
export function tokenVigente(
  secreto: string,
  c: { id: string; enlace_version: number | null; enlace_huella: string | null },
): string | "desincronizado" | null {
  if (!c.enlace_huella || !c.enlace_version) return null;
  const token = tokenDeSolicitud(secreto, c.id, c.enlace_version);
  return huellaDeToken(token) === c.enlace_huella ? token : "desincronizado";
}

/** La versión del enlace siguiente: nunca reutiliza una (un enlace retirado no vuelve a valer). */
export function siguienteVersion(actual: number | null): number {
  return (actual ?? 0) + 1;
}

// ── La apertura (14-12-2026; sustituye a D8, que esperaba al 1-1-2027) ───────

/** Los dominios de prueba (BVSALA_STARTUPS_DOMINIOS_PRUEBA, separados por comas), normalizados. */
export function dominiosDePrueba(entorno: Entorno = process.env): string[] {
  return listaDeDominios(entorno[CONSOLA.dominiosDePrueba] ?? "").dominios;
}

export function esDominioDePrueba(dominio: string, entorno: Entorno = process.env): boolean {
  return dominioEnLista(dominio, dominiosDePrueba(entorno));
}

/** El dominio de una dirección de correo (normalizado), o `null`. */
export function dominioDelCorreo(email: string): string | null {
  const e = normalizarCorreo(email);
  const arroba = e.lastIndexOf("@");
  return arroba < 0 ? null : normalizarDominio(e.slice(arroba + 1));
}

/** ¿Aún no ha llegado la apertura? Desde el 14-12-2026, nunca: el programa está abierto. */
export function antesDeLaApertura(ahoraMs: number): boolean {
  return ahoraMs < CONSOLA.aperturaMs;
}

/**
 * ¿Se manda ya, o se programa para la apertura? DESDE LA APERTURA (14-12-2026)
 * TODO SALE YA, también a empresas reales. Antes de ella solo salía lo que era
 * de prueba POR LOS DOS LADOS: el dominio de la empresa Y el del destinatario
 * (una invitación suelta puede llevar otro dominio de correo a sabiendas). El
 * resto quedaba `programada`, a la espera de que el emisor pulse «Enviar
 * ahora» (no hay cron: hay una regla contra crons nuevos).
 */
export function decidirEnvio(dominio: string, email: string, ahoraMs: number, entorno: Entorno = process.env): "enviar" | "programar" {
  if (!antesDeLaApertura(ahoraMs)) return "enviar";
  const delCorreo = dominioDelCorreo(email);
  return esDominioDePrueba(dominio, entorno) && delCorreo !== null && esDominioDePrueba(delCorreo, entorno) ? "enviar" : "programar";
}

// ── Los datos de una invitación o de una solicitud ───────────────────────────

/**
 * Un texto escrito por alguien, listo para guardar: sin controles ni
 * invisibles (incluidos los de dirección), con los espacios juntos y cortado.
 *
 * Se recorta también ANTES de normalizar: llega de un formulario público, y con
 * miles de marcas sobre una letra `normalize` cuesta el cuadrado del texto.
 */
export function limpiarTexto(crudo: unknown, max: number): string {
  if (typeof crudo !== "string") return "";
  const limpio = crudo
    .trimStart()
    .slice(0, 4 * max + 1_000)
    .replace(/[\uD800-\uDBFF]$/, "") // sin medio emoji al cortar
    .normalize("NFKC")
    .replace(/[\u0000-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u2028-\u202f\u2060-\u2069\ufeff]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return Array.from(limpio).slice(0, max).join("").trim();
}

/**
 * Los correos gratuitos no son el dominio de una empresa. Con la web en
 * `gmail.com` y el correo en `gmail.com`, D9 casaría y «una vez por empresa»
 * sería «una vez por Gmail».
 */
const DOMINIOS_DE_CORREO_GRATUITO: ReadonlySet<string> = new Set([
  "gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "live.com", "msn.com", "yahoo.com", "ymail.com",
  "icloud.com", "me.com", "mac.com", "aol.com", "proton.me", "protonmail.com", "pm.me", "gmx.com", "gmx.net",
  "gmx.de", "web.de", "mail.com", "yandex.com", "yandex.ru", "mail.ru", "qq.com", "163.com", "126.com",
  "zoho.com", "tutanota.com", "tuta.io", "fastmail.com", "hey.com", "naver.com", "seznam.cz", "wp.pl",
  "o2.pl", "interia.pl", "libero.it", "orange.fr", "free.fr", "laposte.net", "t-online.de", "btinternet.com",
]);

export function esDominioGratuito(dominio: string): boolean {
  const d = normalizarDominio(dominio);
  return d !== null && DOMINIOS_DE_CORREO_GRATUITO.has(d);
}

/**
 * La parte local de una dirección a la que se puede MANDAR (la misma regla que
 * las invitaciones a un equipo): sin comas, punto y coma, `<>`, comillas ni
 * nada que un servidor de correo lea como otra dirección o como una cabecera.
 * `+etiqueta` sí (team+startup01@…).
 */
const PARTE_LOCAL_ENVIABLE = /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/;

function esDestinatario(email: string): boolean {
  const arroba = email.lastIndexOf("@");
  return arroba > 0 && arroba <= 64 && PARTE_LOCAL_ENVIABLE.test(email.slice(0, arroba));
}

export type FalloDeDatos =
  | "correo"
  | "dominio"
  | "empresa"
  | "correo_desechable"
  | "correo_gratuito"
  | "dominio_distinto";

/**
 * Comprueba los datos de una invitación o de una solicitud. Normaliza y
 * devuelve el primer fallo. D9: el correo, del dominio de la web (o de un
 * subdominio suyo); el emisor puede saltárselo a sabiendas en una invitación
 * suelta (`permitirOtroDominio`), nunca en un lote ni en el formulario público.
 */
export function comprobarDatos(
  entrada: { email: unknown; dominio: unknown; empresa: unknown },
  opciones: { permitirOtroDominio?: boolean; empresaPorDefecto?: boolean } = {},
): { ok: true; email: string; dominio: string; empresa: string } | { ok: false; fallo: FalloDeDatos } {
  const email = normalizarCorreo(typeof entrada.email === "string" ? entrada.email : "");
  if (!esCorreoValido(email) || email.length > 254 || !esDestinatario(email)) return { ok: false, fallo: "correo" };
  const dominio = normalizarDominio(typeof entrada.dominio === "string" ? entrada.dominio : "");
  if (!dominio || dominio.length > 253) return { ok: false, fallo: "dominio" };
  let empresa = limpiarTexto(entrada.empresa, CONSOLA.maxEmpresa);
  if (!empresa && opciones.empresaPorDefecto) empresa = dominio;
  if (!empresa) return { ok: false, fallo: "empresa" };
  if (esCorreoDesechable(email)) return { ok: false, fallo: "correo_desechable" };
  if (esDominioGratuito(dominio)) return { ok: false, fallo: "correo_gratuito" };
  if (!opciones.permitirOtroDominio && !correoDelDominio(email, dominio)) return { ok: false, fallo: "dominio_distinto" };
  return { ok: true, email, dominio, empresa };
}

// ── El lote: «email, dominio, empresa» por línea ─────────────────────────────

export interface FilaDeLote {
  linea: number;
  email: string;
  dominio: string;
  empresa: string;
}
export type FalloDeLote = FalloDeDatos | "formato" | "repetida";
export interface ErrorDeLote {
  linea: number;
  fallo: FalloDeLote;
}

/**
 * Lee lo que el emisor pega: una empresa por línea, «email, dominio, empresa»
 * (coma, punto y coma o tabulador). La empresa puede llevar comas (va la
 * última) y si falta se usa el dominio. Se saltan las líneas vacías, las que
 * empiezan por «#» y una cabecera (una primera línea sin «@» que nombra el
 * correo). Una empresa repetida en el mismo lote (mismo dominio o mismo correo)
 * se marca en la segunda aparición. Más de `CONSOLA.maxLote` líneas útiles:
 * `demasiadas`, y no se lee nada.
 */
export function leerLote(texto: string): { filas: FilaDeLote[]; errores: ErrorDeLote[]; demasiadas: boolean } {
  const lineas = String(texto ?? "").split(/\r\n|\r|\n/);
  const utiles: { linea: number; texto: string }[] = [];
  lineas.forEach((l, i) => {
    const t = l.trim();
    if (!t || t.startsWith("#")) return;
    if (utiles.length === 0 && !t.includes("@") && /e-?mail|correo|mail/i.test(t)) return;
    utiles.push({ linea: i + 1, texto: t });
  });
  if (utiles.length > CONSOLA.maxLote) return { filas: [], errores: [], demasiadas: true };

  const filas: FilaDeLote[] = [];
  const errores: ErrorDeLote[] = [];
  const vistos = new Set<string>();
  for (const { linea, texto: t } of utiles) {
    const partes = t.split(/[,;\t]/).map((p) => p.trim());
    if (partes.length < 2 || !partes[0]!.includes("@")) {
      errores.push({ linea, fallo: "formato" });
      continue;
    }
    const r = comprobarDatos({ email: partes[0], dominio: partes[1], empresa: partes.slice(2).join(", ") }, { empresaPorDefecto: true });
    if (!r.ok) {
      errores.push({ linea, fallo: r.fallo });
      continue;
    }
    if (vistos.has(`d:${r.dominio}`) || vistos.has(`e:${r.email}`)) {
      errores.push({ linea, fallo: "repetida" });
      continue;
    }
    vistos.add(`d:${r.dominio}`);
    vistos.add(`e:${r.email}`);
    filas.push({ linea, email: r.email, dominio: r.dominio, empresa: r.empresa });
  }
  return { filas, errores, demasiadas: false };
}

// ── Los estados de una invitación ────────────────────────────────────────────

export const ESTADOS_DE_INVITACION = ["pendiente", "programada", "enviando", "enviada", "activada", "caducada", "revocada"] as const;
export type EstadoDeInvitacion = (typeof ESTADOS_DE_INVITACION)[number];

/**
 * El estado que se enseña: `caducada` no se guarda, se deduce (enviada y con
 * la caducidad del vale vigente ya pasada). `enviando` es la reserva del envío:
 * dura lo que tarda el correo en salir.
 */
export function estadoVisible(inv: { estado: string; caduca_en: string | null }, ahoraMs: number): EstadoDeInvitacion {
  const e = (ESTADOS_DE_INVITACION as readonly string[]).includes(inv.estado) ? (inv.estado as EstadoDeInvitacion) : "pendiente";
  if (e === "enviada" && inv.caduca_en && Date.parse(inv.caduca_en) <= ahoraMs) return "caducada";
  return e;
}

/** ¿Se quedó a medias el envío (`enviando` desde hace más de `CONSOLA.envioAtascadoMs`)? */
export function envioAtascado(inv: { estado: string; vale_emitido_en: string | null }, ahoraMs: number): boolean {
  if (inv.estado !== "enviando") return false;
  const desde = inv.vale_emitido_en ? Date.parse(inv.vale_emitido_en) : Number.NaN;
  return !Number.isFinite(desde) || ahoraMs - desde > CONSOLA.envioAtascadoMs;
}

/**
 * Lo que se puede hacer desde cada estado. Reenviar = un vale NUEVO, y solo
 * ese vale (el vigente de la invitación) sirve: los anteriores dejan de valer
 * en cuanto se reserva el envío. Revocar = la invitación revocada (su vale ya
 * no activa nada) y el dominio libre. Una activada ya no se toca desde aquí: su
 * año vive en Stripe. Un envío en curso no se reenvía (saldrían dos correos)
 * salvo que se haya quedado atascado.
 */
export function puedeReenviar(e: EstadoDeInvitacion, atascado = false): boolean {
  return e === "pendiente" || e === "enviada" || e === "caducada" || (e === "enviando" && atascado);
}
export function puedeRevocar(e: EstadoDeInvitacion): boolean {
  return e === "pendiente" || e === "programada" || e === "enviando" || e === "enviada" || e === "caducada";
}

// ── Los vales de la consola ──────────────────────────────────────────────────

/**
 * EL `vale_id` DE UN VALE DE LA CONSOLA: `consola_` y 22 caracteres al azar
 * (30 en total). Los de la página de los enlaces a mano son los de siempre
 * (22, `firmarVale` sin `valeId`), así que nunca se confunden: el checkout solo
 * pregunta a la base por un vale de la consola, y un vale de la consola solo
 * vale mientras sea el VIGENTE de una invitación no revocada
 * (lib/startups/anulacion.ts). Lo demás (reenviado, de un envío que perdió la
 * carrera, de una invitación revocada) no activa nada, sin listas de anulados.
 */
const FORMA_DEL_VALE_DE_LA_CONSOLA = /^consola_[A-Za-z0-9_-]{22}$/;

export function esValeDeLaConsola(valeId: unknown): valeId is string {
  return typeof valeId === "string" && FORMA_DEL_VALE_DE_LA_CONSOLA.test(valeId);
}

export function nuevoValeIdDeLaConsola(): string {
  return `consola_${randomBytes(16).toString("base64url")}`;
}

/** Un motivo de fallo, como código corto para la base (`^[a-z0-9_]{1,40}$`). */
export function codigoDeFallo(motivo: unknown): string {
  const c = String(motivo ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
  return c || "desconocido";
}

// ── La exportación (CSV) ─────────────────────────────────────────────────────

/**
 * Un valor de CSV que una hoja de cálculo no ejecuta: lo que empieza por
 * `= + - @` (o un tabulador o retorno) se abre como fórmula, así que se le
 * antepone «'»; y lo que lleva comas, comillas o saltos va entre comillas, con
 * las comillas dobladas. La empresa y la nota las escribe un tercero.
 */
export function valorCsv(v: unknown): string {
  let s = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]|^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function filaCsv(valores: readonly unknown[]): string {
  return valores.map(valorCsv).join(",");
}
