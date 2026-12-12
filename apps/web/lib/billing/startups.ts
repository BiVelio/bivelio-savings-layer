import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

import type Stripe from "stripe";

import { locales } from "@/i18n/config";

import { ASIENTOS_INCLUIDOS_EQUIPO } from "./planes";

/**
 * UNTWICE FOR STARTUPS — el mecanismo E: un año de Cloud Team gratis, con un
 * enlace personal firmado y de un solo uso, que se activa con una prueba de
 * Stripe Checkout.
 *
 * CON TARJETA Y RENOVACIÓN AUTOMÁTICA (decisión del CEO del 12-12-2026, que
 * sustituye a la D5 del plan: «la empresa debería verificar que es certera con
 * una tarjeta de débito o crédito … para que cuando acabe el año se le pueda
 * pasar automáticamente los recibos»). Al activar se pide la tarjeta (solo
 * tarjeta: ni SEPA ni otro método) y hoy se cobran 0 €; al final del año gratis el plan Team anual se renueva solo al
 * precio publicado (cuota fija por los asientos incluidos y cada asiento extra
 * aparte, lib/billing/planes.ts) salvo que la empresa cancele antes desde el
 * portal (cancelar al final del periodo = al final de la prueba: no se cobra
 * nada). Los avisos de 30 y 7 días los mandamos nosotros
 * (`STARTUPS.diasDeAviso`; el envío, lib/startups/avisos.ts, apagado: tenerlo
 * encendido es condición para encender el programa), no el ajuste de la
 * cuenta de Stripe. Lo que antes
 * era «sin tarjeta, se cancela sola y vuelve a Measure» ya no vale.
 *
 * Reglas puras (sin red, sin base de datos): el interruptor y las variables,
 * el vale (firmar y verificar), la fecha del final y los parámetros exactos de
 * la sesión de Checkout. Las rutas que los usan:
 *
 *   · POST /api/startups/vale           — emite un enlace (solo los correos de
 *                                          BVSALA_STARTUPS_EMISORES);
 *   · /<l>/dashboard/startups            — la página interna que lo pide;
 *   · /<l>/dashboard/account?vale=…      — donde la empresa lo activa;
 *   · POST /api/stripe/checkout {vale}   — la rama del vale, ANTES de la oferta
 *                                          (lib/billing/oferta.ts no cambia);
 *   · POST /api/stripe/portal            — el portal «startups» durante el año.
 *
 * EL REPO ES PÚBLICO: aquí no hay nombres de programas ni de socios, solo
 * códigos opacos (`p01`…). El mapa código → socio vive en el registro privado.
 *
 * APAGADO POR DEFECTO. Sin BVSALA_STARTUPS=1 el botón no sale, las rutas del
 * vale responden 404 y nada cambia para nadie. Lo que ya esté activo sigue:
 * la prueba vive en Stripe, y el portal la sigue reconociendo mientras
 * STRIPE_PORTAL_CONFIGURATION_ID_STARTUPS esté puesta (`programaAprovisionado`).
 */

export const STARTUPS = {
  /** El interruptor general: solo «1» lo enciende. */
  interruptor: "BVSALA_STARTUPS",
  /** El secreto de la firma (≥ 32 caracteres). No se muestra nunca. */
  secreto: "BVSALA_STARTUPS_SECRETO",
  /** Los correos que pueden emitir enlaces, separados por comas. NO es LICENSE_ISSUER_EMAILS. */
  emisores: "BVSALA_STARTUPS_EMISORES",
  /** La configuración del portal sin cambio de asientos ni de precio (scripts/provision-portal.mjs). */
  portal: "STRIPE_PORTAL_CONFIGURATION_ID_STARTUPS",
  /**
   * Los enlaces anulados, separados por comas: un `vale_id` anula ese enlace, y
   * el id de usuario de un emisor anula todos los que emitió. No es secreta.
   */
  anulados: "BVSALA_STARTUPS_VALES_ANULADOS",
  /** El valor de `metadata.programa` en la sesión y en la suscripción. */
  programa: "startups",
  /** Días que vale un enlace desde que se emite (propuesta del plan, §5.1). */
  diasDeValidez: 14,
  /** Meses naturales del año gratis. */
  meses: 12,
  /** Asientos del programa: los incluidos en Team. Fijos, sin selector. */
  asientos: ASIENTOS_INCLUIDOS_EQUIPO,
  /** El parámetro de la URL que lleva el vale. */
  parametro: "vale",
  /**
   * El valor de `metadata.renovacion` en la sesión y en la suscripción: el año
   * gratis se renueva solo al precio publicado (decisión del 12-12-2026). Una
   * suscripción del programa SIN esta marca es de antes, de cuando no se pedía
   * tarjeta.
   */
  renovacion: "automatica",
  /**
   * Los días antes del final del año gratis en que avisamos de la renovación,
   * del primero al último. Los textos de la app los dicen por parámetro; los
   * avisos los mandamos nosotros, no el ajuste de la cuenta de Stripe (que es de
   * toda la cuenta, compartida con otros productos).
   *
   * EL ENVÍO ESTÁ HECHO, APAGADO (12-12-2026): lib/startups/avisos.ts y GET
   * /api/startups/avisos, un cron diario e idempotente (ya en vercel.json, a
   * las 09:00 UTC) detrás de BVSALA_STARTUPS_AVISOS. ⛔ Sigue siendo CONDICIÓN
   * para encender BVSALA_STARTUPS en producción que esté ENCENDIDO: el OK del
   * CEO al correo (comparte plantilla y remitente con otros productos) y
   * BVSALA_STARTUPS_AVISOS=1. Como muy tarde, a los 11 meses de la primera
   * activación.
   */
  diasDeAviso: [30, 7],
} as const;

/** Lo que Stripe acepta para `subscription_data.trial_end` en Checkout. */
export const PRUEBA_MINIMA_S = 48 * 3600;
export const PRUEBA_MAXIMA_S = 730 * 24 * 3600;

const DIA_S = 24 * 3600;
const LONGITUD_MINIMA_DEL_SECRETO = 32;

type Entorno = Record<string, string | undefined>;

/** ¿Está encendido el programa? Solo con BVSALA_STARTUPS=1 exactamente. */
export function startupsEncendido(entorno: Entorno = process.env): boolean {
  return (entorno[STARTUPS.interruptor] ?? "").trim() === "1";
}

/** El secreto de la firma, o `null` si falta o es corto (fallo cerrado: sin él no se firma ni se verifica). */
export function secretoDeStartups(entorno: Entorno = process.env): string | null {
  const s = (entorno[STARTUPS.secreto] ?? "").trim();
  return s.length >= LONGITUD_MINIMA_DEL_SECRETO ? s : null;
}

/** Normaliza un correo para compararlo: sin espacios y en minúsculas. */
export function normalizarCorreo(email: string | null | undefined): string {
  return (email ?? "").trim().toLowerCase();
}

/** Los correos que pueden emitir. Vacía = nadie (fallo cerrado). */
export function emisoresDeStartups(entorno: Entorno = process.env): ReadonlySet<string> {
  return new Set(
    (entorno[STARTUPS.emisores] ?? "")
      .split(",")
      .map((e) => normalizarCorreo(e))
      .filter(Boolean),
  );
}

/** ¿Puede este correo emitir enlaces? Programa encendido Y correo en la lista. */
export function esEmisorDeStartups(email: string | null | undefined, entorno: Entorno = process.env): boolean {
  const correo = normalizarCorreo(email);
  return startupsEncendido(entorno) && correo !== "" && emisoresDeStartups(entorno).has(correo);
}

const FORMA_DE_CONFIGURACION = /^bpc_[A-Za-z0-9]+$/;

/** La configuración «startups» del portal, o `null` si falta o no tiene forma de id. */
export function configuracionDelPortalStartups(entorno: Entorno = process.env): string | null {
  const c = (entorno[STARTUPS.portal] ?? "").trim();
  return FORMA_DE_CONFIGURACION.test(c) ? c : null;
}

/**
 * ¿Puede haber suscripciones del programa? Con el interruptor encendido, o con
 * la configuración del portal puesta: apagar el interruptor no termina los años
 * gratis ya activos, y su portal tiene que seguir sin cambio de asientos ni de
 * precio. Sin ninguna de las dos (producción hasta el día de la prueba en vivo)
 * nada de esto se mira y todo es como antes.
 */
export function programaAprovisionado(entorno: Entorno = process.env): boolean {
  return startupsEncendido(entorno) || configuracionDelPortalStartups(entorno) !== null;
}

// ── Las formas de cada dato ──────────────────────────────────────────────────

/** El código opaco del socio: `p` y de 2 a 4 cifras. Nunca un nombre. */
export const FORMA_DEL_SOCIO = /^p[0-9]{2,4}$/;
/** Un dominio en minúsculas, con al menos un punto (vale `prueba-01.invalid`). */
const FORMA_DEL_DOMINIO = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/;
const FORMA_DEL_CORREO = /^[^\s@]{1,64}@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/;
const FORMA_DEL_ID = /^[A-Za-z0-9_-]{16,64}$/;
const FORMA_DE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BASE64URL = /^[A-Za-z0-9_-]+$/;
/** Un vale mide ~300 caracteres; nada de leer megas de una URL. */
const LONGITUD_MAXIMA_DEL_VALE = 1024;

/** ¿Tiene forma de correo? (No dice si existe: eso lo prueba quien inicia sesión con él.) */
export function esCorreoValido(email: string): boolean {
  return FORMA_DEL_CORREO.test(normalizarCorreo(email));
}

/**
 * El dominio de la web de la empresa, normalizado: sin esquema, sin ruta, sin
 * puerto, sin `www.` delante y en minúsculas. `null` si no es un dominio. Se
 * normaliza para que `www.acme.com` y `acme.com` sean la MISMA empresa en la
 * guarda de un solo uso.
 */
export function normalizarDominio(entrada: string | null | undefined): string | null {
  let d = (entrada ?? "").trim().toLowerCase();
  d = d.replace(/^[a-z][a-z0-9+.-]*:\/\//, "");
  d = d.split(/[/?#]/)[0] ?? "";
  d = d.replace(/:\d+$/, "").replace(/\.$/, "");
  if (d.startsWith("www.")) d = d.slice(4);
  return FORMA_DEL_DOMINIO.test(d) ? d : null;
}

// ── El vale ──────────────────────────────────────────────────────────────────

/** Lo que lleva un vale, tal cual viaja (JSON en base64url, firmado). */
export interface ContenidoDelVale {
  /** Versión del formato. */
  v: 1;
  /** HMAC del correo (con una clave derivada del secreto), nunca el correo ni un hash simple. */
  e: string;
  /** Código opaco del socio (`p01`…). */
  p: string;
  /** Dominio de la empresa, normalizado. */
  d: string;
  /** `vale_id`: aleatorio, para la guarda de un solo uso y el registro. */
  i: string;
  /** Quién lo emitió: su id de usuario. */
  r: string;
  /** Emitido (unix, segundos). */
  t: number;
  /** Caduca (unix, segundos). */
  x: number;
}

export interface DatosParaEmitir {
  email: string;
  socio: string;
  dominio: string;
  /** El id de usuario de quien emite. */
  emisor: string;
}

export type FalloAlEmitir = "correo" | "socio" | "dominio" | "emisor";

/**
 * Claves derivadas del secreto, una por uso: la huella del correo y la firma
 * no comparten clave, así que una nunca sirve para fabricar la otra.
 */
function claveDerivada(secreto: string, uso: "correo" | "firma"): Buffer {
  return createHmac("sha256", secreto).update(`bvsala-startups/v1/${uso}`).digest();
}

/** La huella del correo: HMAC, no un hash simple (que se revierte con un diccionario de correos). */
export function huellaDelCorreo(secreto: string, email: string): string {
  return createHmac("sha256", claveDerivada(secreto, "correo")).update(normalizarCorreo(email)).digest("base64url");
}

function firmar(secreto: string, cuerpo: string): string {
  return createHmac("sha256", claveDerivada(secreto, "firma")).update(`v1.${cuerpo}`).digest("base64url");
}

/** Comparación en tiempo constante de dos cadenas (base64url). */
function iguales(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Comprueba los datos para emitir; devuelve el primer campo que no vale, o `null`. */
export function falloAlEmitir(datos: DatosParaEmitir): FalloAlEmitir | null {
  if (!esCorreoValido(datos.email)) return "correo";
  if (!FORMA_DEL_SOCIO.test(datos.socio)) return "socio";
  if (normalizarDominio(datos.dominio) === null) return "dominio";
  if (!FORMA_DE_UUID.test(datos.emisor)) return "emisor";
  return null;
}

/**
 * Firma un vale. Lanza si los datos no valen (la ruta los comprueba antes con
 * `falloAlEmitir` y responde 400). `ahora` en milisegundos.
 */
export function firmarVale(
  datos: DatosParaEmitir,
  opciones: { secreto: string; ahora: number; valeId?: string },
): { vale: string; valeId: string; caduca: number; contenido: ContenidoDelVale } {
  const fallo = falloAlEmitir(datos);
  if (fallo) throw new Error(`firmarVale: dato no válido (${fallo})`);
  const valeId = opciones.valeId ?? randomBytes(16).toString("base64url");
  if (!FORMA_DEL_ID.test(valeId)) throw new Error("firmarVale: vale_id no válido");
  const t = Math.floor(opciones.ahora / 1000);
  const contenido: ContenidoDelVale = {
    v: 1,
    e: huellaDelCorreo(opciones.secreto, datos.email),
    p: datos.socio,
    d: normalizarDominio(datos.dominio)!,
    i: valeId,
    r: datos.emisor.toLowerCase(),
    t,
    x: t + STARTUPS.diasDeValidez * DIA_S,
  };
  const cuerpo = Buffer.from(JSON.stringify(contenido)).toString("base64url");
  return { vale: `v1.${cuerpo}.${firmar(opciones.secreto, cuerpo)}`, valeId, caduca: contenido.x, contenido };
}

export type MotivoDeRechazo = "invalido" | "caducado" | "otro_correo";
export type VerificacionDelVale = { ok: true; vale: ContenidoDelVale } | { ok: false; motivo: MotivoDeRechazo };

function contenidoConForma(o: unknown): ContenidoDelVale | null {
  if (o === null || typeof o !== "object") return null;
  const c = o as Record<string, unknown>;
  const entero = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n > 0;
  if (c.v !== 1) return null;
  if (typeof c.e !== "string" || !BASE64URL.test(c.e) || c.e.length !== 43) return null;
  if (typeof c.p !== "string" || !FORMA_DEL_SOCIO.test(c.p)) return null;
  if (typeof c.d !== "string" || normalizarDominio(c.d) !== c.d) return null;
  if (typeof c.i !== "string" || !FORMA_DEL_ID.test(c.i)) return null;
  if (typeof c.r !== "string" || !FORMA_DE_UUID.test(c.r)) return null;
  if (!entero(c.t) || !entero(c.x)) return null;
  return { v: 1, e: c.e, p: c.p, d: c.d, i: c.i, r: c.r, t: c.t, x: c.x };
}

/**
 * Verifica un vale contra el correo de la SESIÓN, en este orden: forma y firma
 * (`invalido`), caducidad (`caducado`) y correo (`otro_correo`). Un vale con la
 * firma buena pero con una vida más larga que la que emite este código, o
 * emitido en el futuro, tampoco vale. El reloj, en milisegundos.
 */
export function verificarVale(
  vale: string | null | undefined,
  emailDeLaSesion: string | null | undefined,
  opciones: { secreto: string; ahora: number },
): VerificacionDelVale {
  const invalido = { ok: false, motivo: "invalido" } as const;
  if (typeof vale !== "string" || vale.length === 0 || vale.length > LONGITUD_MAXIMA_DEL_VALE) return invalido;
  const partes = vale.split(".");
  if (partes.length !== 3 || partes[0] !== "v1") return invalido;
  const [, cuerpo, firma] = partes as [string, string, string];
  if (!BASE64URL.test(cuerpo) || !BASE64URL.test(firma)) return invalido;
  if (!iguales(firma, firmar(opciones.secreto, cuerpo))) return invalido;
  let contenido: ContenidoDelVale | null;
  try {
    contenido = contenidoConForma(JSON.parse(Buffer.from(cuerpo, "base64url").toString("utf8")));
  } catch {
    return invalido;
  }
  if (!contenido) return invalido;
  const ahora = Math.floor(opciones.ahora / 1000);
  // Firmado por nosotros pero imposible con este código: o viene del futuro
  // (más de 5 min de desfase) o dura más de lo que este código emite.
  if (contenido.t > ahora + 300 || contenido.x <= contenido.t || contenido.x - contenido.t > STARTUPS.diasDeValidez * DIA_S) {
    return invalido;
  }
  if (ahora >= contenido.x) return { ok: false, motivo: "caducado" };
  const correo = normalizarCorreo(emailDeLaSesion);
  if (!correo || !iguales(contenido.e, huellaDelCorreo(opciones.secreto, correo))) return { ok: false, motivo: "otro_correo" };
  return { ok: true, vale: contenido };
}

/**
 * LA ANULACIÓN DE UN ENLACE. El vale no se guarda en ninguna base (fase 1), así
 * que sin esto la única palanca sería rotar el secreto, que anula TODOS los
 * enlaces pendientes. Con BVSALA_STARTUPS_VALES_ANULADOS:
 *
 *   · un `vale_id` anula ese enlace (enviado a quien no era, filtrado…);
 *   · el id de usuario de un emisor anula todos los que emitió (sacarlo de
 *     BVSALA_STARTUPS_EMISORES solo le impide emitir más).
 *
 * Se mira DESPUÉS de verificar la firma, en el checkout y en la página de Cuenta.
 */
export function valesAnulados(entorno: Entorno = process.env): ReadonlySet<string> {
  return new Set(
    (entorno[STARTUPS.anulados] ?? "")
      .split(",")
      .map((v) => v.trim())
      .filter(Boolean),
  );
}

/** ¿Está anulado este vale, por su `vale_id` o por quien lo emitió? */
export function valeAnulado(vale: Pick<ContenidoDelVale, "i" | "r">, entorno: Entorno = process.env): boolean {
  const anulados = valesAnulados(entorno);
  if (anulados.size === 0) return false;
  if (anulados.has(vale.i)) return true;
  for (const a of anulados) if (a.toLowerCase() === vale.r) return true;
  return false;
}

/**
 * ¿Es el correo del dominio de la empresa (o de un subdominio suyo)? D9 pide que
 * el correo de trabajo sea del mismo dominio que la web: el dominio es la llave
 * de «una vez por empresa», y un `acme.co` por `acme.com` la debilita sin avisar.
 * `dominio` ya normalizado.
 */
export function correoDelDominio(email: string, dominio: string): boolean {
  const correo = normalizarCorreo(email);
  const arroba = correo.lastIndexOf("@");
  if (arroba < 0 || !dominio) return false;
  const delCorreo = correo.slice(arroba + 1);
  return delCorreo === dominio || delCorreo.endsWith(`.${dominio}`);
}

// ── El año gratis ────────────────────────────────────────────────────────────

/**
 * El final del año gratis: la MISMA fecha del año siguiente, al final de ese
 * día (23:59:59 UTC), en segundos. Mejor que sumar 365 días, que con un 29 de
 * febrero por medio deja un día menos. El 29-02 cae en el 28-02 del año
 * siguiente: nunca más de 12 meses naturales. Al final del día y no a la hora
 * exacta para que dos peticiones del mismo día pidan EXACTAMENTE lo mismo a
 * Stripe (la clave de idempotencia de la sesión depende de ello).
 *
 * Lanza si el resultado se sale de lo que Stripe acepta (≥ 48 h, ≤ 730 días).
 */
export function finDelAnoGratis(ahoraMs: number): number {
  const d = new Date(ahoraMs);
  if (Number.isNaN(d.getTime())) throw new Error("finDelAnoGratis: reloj no válido");
  const ano = d.getUTCFullYear() + 1;
  const mes = d.getUTCMonth();
  const ultimoDelMes = new Date(Date.UTC(ano, mes + 1, 0)).getUTCDate();
  const fin = Math.floor(Date.UTC(ano, mes, Math.min(d.getUTCDate(), ultimoDelMes), 23, 59, 59) / 1000);
  const ahora = Math.floor(ahoraMs / 1000);
  if (fin - ahora < PRUEBA_MINIMA_S || fin - ahora > PRUEBA_MAXIMA_S) {
    throw new Error("finDelAnoGratis: fuera de lo que Stripe admite");
  }
  return fin;
}

/** ¿Está esta suscripción en su año gratis del programa? En prueba Y con `programa=startups`. */
export function enElAnoGratis(sub: { status?: string | null; metadata?: Record<string, string> | null }): boolean {
  return sub.status === "trialing" && sub.metadata?.programa === STARTUPS.programa;
}

// ── Las búsquedas de Stripe ──────────────────────────────────────────────────

/**
 * Las búsquedas de la guarda de un solo uso (Stripe Search, en cualquier
 * estado): el mismo `vale_id`, el mismo dominio dentro del programa y, con la
 * organización, la misma organización dentro del programa (cubre también un
 * alta manual del respaldo B, que lleva `org_id` y `programa`, y una segunda
 * activación de la misma organización con un vale de otro dominio). Los valores
 * ya tienen forma validada (sin comillas ni barras), así que no hay nada que
 * escapar. La búsqueda tarda hasta un minuto en ver lo nuevo: por eso la guarda
 * de suscripción viva del checkout sigue delante, y la clave de idempotencia
 * por dominio (`claveDeIdempotencia`) impide dos sesiones abiertas a la vez.
 */
export function busquedasDeUnSoloUso(vale: Pick<ContenidoDelVale, "i" | "d">, orgId?: string): string[] {
  if (!FORMA_DEL_ID.test(vale.i) || normalizarDominio(vale.d) !== vale.d) {
    throw new Error("busquedasDeUnSoloUso: vale sin forma");
  }
  if (orgId !== undefined && !FORMA_DE_UUID.test(orgId)) throw new Error("busquedasDeUnSoloUso: organización sin forma");
  return [
    `metadata['vale_id']:'${vale.i}'`,
    `metadata['programa']:'${STARTUPS.programa}' AND metadata['dominio']:'${vale.d}'`,
    ...(orgId !== undefined ? [`metadata['programa']:'${STARTUPS.programa}' AND metadata['org_id']:'${orgId}'`] : []),
  ];
}

// ── La sesión de Checkout ────────────────────────────────────────────────────

/**
 * EL HUECO DEL CARGO DE PRUEBA — PENDIENTE DEL CEO, NO IMPLEMENTADO.
 *
 * Si el CEO decide AÑADIR un cargo de prueba (0,50 € que se devuelven) además
 * de la tarjeta, entra aquí y solo aquí en la sesión: una línea de pago único
 * (un Price de 0,50 € sin `recurring`) que, según la documentación de Stripe,
 * Checkout cobra en el acto aunque la suscripción empiece en prueba (NO
 * comprobado: probarlo en modo test antes de usarlo). Hoy devuelve una lista
 * VACÍA y la sesión es exactamente la de siempre: 0 € hoy.
 *
 * Lo que haría falta además, el día que se decida (nada de esto existe):
 *   · el Price de 0,50 € (lo crea el dueño en Stripe) y su variable;
 *   · el reembolso de ese cargo al completarse la sesión (webhook);
 *   · los textos que dicen «0 € hoy» (`today` en dashboard.startups.body y en
 *     dashboard.checkoutBanner.successPendingStartups);
 *   · las pruebas que fijan los parámetros exactos (startups.test.ts y
 *     checkout-startups.test.ts), que hoy exigen UNA sola línea.
 * Cambiar las líneas cambia los parámetros: la clave de idempotencia del
 * dominio (`claveDeIdempotencia`) respondería 409 a una sesión abierta antes
 * del cambio durante sus 24 h, que es lo correcto.
 */
export function lineasDelCargoDePrueba(): Stripe.Checkout.SessionCreateParams.LineItem[] {
  return [];
}

export interface EntradaDeLaSesion {
  vale: ContenidoDelVale;
  /** El Price de Team anual. */
  price: string;
  orgId: string;
  userId: string;
  email: string;
  /** El cliente de Stripe de la organización, si ya lo tiene. */
  customer?: string;
  /** `subscription_data.trial_end`, de `finDelAnoGratis`. */
  trialEnd: number;
  successUrl: string;
  cancelUrl: string;
  /**
   * El idioma de la app en el que se activa (uno de i18n/config.ts). Va a la
   * metadata de la SUSCRIPCIÓN (`idioma`): es el idioma del ENLACE de los
   * avisos de la renovación (lib/startups/avisos.ts; el correo va siempre en
   * inglés). Otro valor, o ninguno, no se guarda.
   */
  idioma?: string;
}

/**
 * Los parámetros EXACTOS de la sesión de Checkout del vale. Lo que importa:
 *
 *   · Team anual, cantidad fija (sin `adjustable_quantity`);
 *   · `payment_method_collection: always`: el método de pago SE PIDE SIEMPRE,
 *     aunque hoy se cobren 0 € (decisión del 12-12-2026: verifica la empresa y
 *     deja cobrar la renovación). Checkout lo guarda como el de la suscripción;
 *   · `payment_method_types: ["card"]`: y ese método es una TARJETA de débito o
 *     de crédito, nada más. Sin fijarlo, Checkout ofrece todo lo que tenga
 *     encendido la cuenta (compartida con otros productos), y en euros eso
 *     incluye SEPA: el año se activaría con un IBAN, sin tarjeta que verificar,
 *     y la renovación saldría por adeudo. Apple Pay y Google Pay siguen saliendo
 *     (son tarjetas). La alternativa, una `payment_method_configuration` propia
 *     solo con tarjeta, no hace falta mientras esto baste;
 *   · prueba hasta `trialEnd`; al final, el plan anual SE RENUEVA y se cobra en
 *     esa tarjeta, salvo que la empresa haya cancelado antes (portal «startups»,
 *     cancelar al final del periodo);
 *   · `missing_payment_method: cancel` se queda como red: si al final de la
 *     prueba ya no hay tarjeta (la quitaron), se cancela en vez de emitir la
 *     factura entera y dejar la suscripción en impago;
 *   · SIN `discounts` y SIN `allow_promotion_codes`: ni la oferta del −85 % ni
 *     ningún código (el año gratis no se acumula);
 *   · Adaptive Pricing apagado: Checkout enseña euros y una conversión se
 *     cobra en euros;
 *   · la metadata del programa (con `renovacion=automatica`) en la sesión y en
 *     la suscripción, además de la de siempre (`org_id`, `user_id`, `plan`),
 *     que es la que lee el webhook;
 *   · en la suscripción, además, el `idioma` de la activación: el del enlace de
 *     los avisos de la renovación (30 y 7 días antes; el correo, en inglés),
 *     que no tienen otro sitio del que sacarlo (la organización no guarda
 *     idioma).
 */
export function parametrosDeLaSesion(e: EntradaDeLaSesion): Stripe.Checkout.SessionCreateParams {
  const programa = {
    programa: STARTUPS.programa,
    socio: e.vale.p,
    dominio: e.vale.d,
    vale_id: e.vale.i,
    emisor: e.vale.r,
    renovacion: STARTUPS.renovacion,
  };
  const idioma: Record<string, string> = e.idioma !== undefined && (locales as readonly string[]).includes(e.idioma) ? { idioma: e.idioma } : {};
  return {
    mode: "subscription",
    line_items: [{ price: e.price, quantity: STARTUPS.asientos }, ...lineasDelCargoDePrueba()],
    ...(e.customer ? { customer: e.customer } : { customer_email: e.email }),
    billing_address_collection: "required",
    tax_id_collection: { enabled: true },
    ...(e.customer ? { customer_update: { address: "auto", name: "auto" } } : {}),
    client_reference_id: e.userId,
    metadata: { org_id: e.orgId, user_id: e.userId, email: e.email, plan: "equipo", ...programa },
    subscription_data: {
      metadata: { org_id: e.orgId, user_id: e.userId, plan: "equipo", ...programa, ...idioma },
      trial_end: e.trialEnd,
      trial_settings: { end_behavior: { missing_payment_method: "cancel" } },
    },
    payment_method_collection: "always",
    payment_method_types: ["card"],
    adaptive_pricing: { enabled: false },
    success_url: e.successUrl,
    cancel_url: e.cancelUrl,
  };
}

/**
 * LA CLAVE DE IDEMPOTENCIA DE LA SESIÓN: SOLO EL DOMINIO. Es lo que impide
 * tener dos sesiones de Checkout del año gratis abiertas a la vez para la misma
 * empresa. Las guardas de un solo uso y de suscripción viva solo ven
 * suscripciones que ya existen, y una sesión sigue completable 24 h: con una
 * clave que cambiara con los parámetros (otra organización, otro idioma, otro
 * día, otro vale del mismo dominio), un mismo vale abría varias sesiones y,
 * completadas una tras otra, daban varios años gratis.
 *
 * Con la clave por dominio, Stripe:
 *   · devuelve la MISMA sesión si los parámetros son idénticos (doble clic, o
 *     volver a abrir el enlace el mismo día: la sesión abierta, no otra);
 *   · responde `idempotency_error` si cambian (`choqueDeIdempotencia`): el
 *     checkout dice «ya hay una activación en curso» (409).
 * Stripe guarda la clave al menos 24 h y la sesión caduca a las 24 h (el valor
 * por defecto, que no se toca): nunca hay más de una sesión completable por
 * dominio. Una vez completada, mandan la guarda de suscripción viva y las
 * búsquedas. Sin el dominio en claro (solo su huella) y con prefijo propio: la
 * cuenta de Stripe se comparte con otros productos.
 */
export function claveDeIdempotencia(dominio: string): string {
  if (normalizarDominio(dominio) !== dominio) throw new Error("claveDeIdempotencia: dominio sin forma");
  return `bvsala-startups-v1-${createHash("sha256").update(dominio).digest("hex").slice(0, 32)}`;
}

/**
 * ¿Es este error de Stripe un choque con la clave de idempotencia? Dos casos:
 * la misma clave con otros parámetros (`idempotency_error`, que el SDK convierte
 * en `StripeIdempotencyError`) y la misma clave en una petición que aún no ha
 * terminado (`idempotency_key_in_use`). Los dos quieren decir «ya hay una
 * activación de esta empresa en curso».
 */
export function choqueDeIdempotencia(err: unknown): boolean {
  if (err === null || typeof err !== "object") return false;
  const e = err as { type?: unknown; rawType?: unknown; code?: unknown };
  return e.type === "StripeIdempotencyError" || e.rawType === "idempotency_error" || e.code === "idempotency_key_in_use";
}

// ── La tarjeta de la página de Cuenta ────────────────────────────────────────

/**
 * Lo que enseña la página de Cuenta con `?vale=`. El servidor (el checkout) es
 * la autoridad: esto solo evita ofrecer un botón que va a acabar en un rechazo,
 * y explica por qué con palabras.
 */
export type EstadoDelValeEnCuenta =
  | "listo"
  | "invalido"
  | "caducado"
  | "otro_correo"
  | "anulado"
  | "ya_activo"
  | "ya_suscrito"
  | "solo_propietario"
  | "no_disponible";

/** Los estados con los que el checkout responde 409 (los mismos que su guarda). */
const ESTADOS_VIVOS: ReadonlySet<string> = new Set(["active", "trialing", "past_due", "incomplete"]);

export function estadoDelValeEnCuenta(a: {
  vale: string;
  email: string | null | undefined;
  ahora: number;
  /** El estado de la suscripción que manda en la organización (`ctx.subscription.status`). */
  estadoDeLaSuscripcion: string | null | undefined;
  /** `organizations.plan` es de pago (pro o enterprise). */
  planActivo: boolean;
  /**
   * Es el PROPIETARIO de la organización (o aún no tiene: se crea al activar, y
   * nace con él de propietario). Solo el propietario activa: con `billing` o
   * `admin` bastaba con que otra organización te invitara para ponerle a ella
   * el año gratis de tu empresa. El checkout aplica la misma regla.
   */
  esPropietario: boolean;
  entorno?: Entorno;
}): EstadoDelValeEnCuenta {
  const entorno = a.entorno ?? process.env;
  const secreto = secretoDeStartups(entorno);
  if (!secreto || !configuracionDelPortalStartups(entorno)) return "no_disponible";
  const r = verificarVale(a.vale, a.email, { secreto, ahora: a.ahora });
  if (!r.ok) return r.motivo;
  if (valeAnulado(r.vale, entorno)) return "anulado";
  if (a.estadoDeLaSuscripcion === "trialing") return "ya_activo";
  if (a.planActivo || ESTADOS_VIVOS.has(a.estadoDeLaSuscripcion ?? "")) return "ya_suscrito";
  if (!a.esPropietario) return "solo_propietario";
  return "listo";
}
