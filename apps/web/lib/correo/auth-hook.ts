import { createHmac, timingSafeEqual } from "node:crypto";

import { HOST_APP } from "@/lib/hosts/reglas";
import type { Base } from "@/lib/supabase/base.mjs";

/**
 * EL «SEND EMAIL HOOK» DE SUPABASE — la mitad de fontanería.
 *
 * POR QUÉ EXISTE. El proyecto de Supabase es COMPARTIDO por tres productos
 * (GPOS en app.bivelio.com, el privacy gateway y esta app), y Supabase solo
 * admite UNA plantilla de correo por proyecto. La que hay es 100 % GPOS, solo
 * en español, y construye el enlace pegando `&token_hash=…` al `redirect_to`
 * — un contrato que funciona únicamente si cada app recuerda meter un `?` en
 * su `emailRedirectTo`, y que cae en un enlace MUERTO cuando el origen no está
 * en la allow list (GoTrue lo sustituye por el site_url pelado, sin `?`).
 *
 * Con el hook, Supabase deja de mandar los correos: nos llama a nosotros con
 * los datos (destinatario, token_hash, redirect_to, tipo de acción) y esta
 * capa decide PRODUCTO por el dominio del redirect, IDIOMA por el locale que
 * viaja en él, construye el enlace con URL de verdad —el `?`/`&` deja de ser
 * responsabilidad de nadie— y envía por Resend con la plantilla del producto.
 *
 * La firma es del estándar «Standard Webhooks», que es lo que Supabase usa
 * para los hooks HTTP: HMAC-SHA256 en base64 sobre `{id}.{timestamp}.{cuerpo}`
 * con el secreto compartido, cabeceras webhook-id / webhook-timestamp /
 * webhook-signature (esta última admite varias firmas separadas por espacio).
 */

export type Producto = "savings" | "privacy" | "gpos";

/** Los tipos de acción que emite GoTrue en email_data.email_action_type. */
export type AccionAuth =
  | "signup"
  | "recovery"
  | "magiclink"
  | "invite"
  | "email_change"
  | "email"
  | "reauthentication"
  | (string & {});

export interface CabecerasFirma {
  id: string | null;
  timestamp: string | null;
  signature: string | null;
}

export type Veredicto = { ok: true } | { ok: false; motivo: string };

/** Tolerancia de reloj: 5 minutos, como recomienda el estándar. */
const TOLERANCIA_S = 300;

/**
 * Verifica la firma Standard Webhooks. El secreto llega como lo entrega
 * Supabase (`v1,whsec_<base64>`); se aceptan también las variantes sin
 * prefijo por si alguien lo pega recortado.
 */
export function verificarFirma(
  cuerpo: string,
  cab: CabecerasFirma,
  secreto: string,
  ahoraMs: number = Date.now(),
): Veredicto {
  if (!cab.id || !cab.timestamp || !cab.signature) return { ok: false, motivo: "cabeceras" };

  const ts = Number(cab.timestamp);
  if (!Number.isFinite(ts)) return { ok: false, motivo: "timestamp" };
  if (Math.abs(ahoraMs / 1000 - ts) > TOLERANCIA_S) return { ok: false, motivo: "reloj" };

  const clave = Buffer.from(secreto.replace(/^v1,/, "").replace(/^whsec_/, ""), "base64");
  if (clave.length === 0) return { ok: false, motivo: "secreto" };
  const esperada = createHmac("sha256", clave)
    .update(`${cab.id}.${cab.timestamp}.${cuerpo}`)
    .digest("base64");
  const esperadaBuf = Buffer.from(esperada);

  // Varias firmas separadas por espacio, cada una `v1,<base64>`.
  for (const parte of cab.signature.split(" ")) {
    const coma = parte.indexOf(",");
    if (coma < 0) continue;
    if (parte.slice(0, coma) !== "v1") continue;
    const firma = Buffer.from(parte.slice(coma + 1));
    if (firma.length === esperadaBuf.length && timingSafeEqual(firma, esperadaBuf)) {
      return { ok: true };
    }
  }
  return { ok: false, motivo: "firma" };
}

/**
 * EL SECRETO DEL HOOK DE LA BASE NUEVA, EN SU PROPIA VARIABLE. Con el proyecto
 * propio de UnTwice, dos proyectos de Supabase llaman a esta ruta, cada uno con
 * su secreto. El de siempre (`SUPABASE_SEND_EMAIL_HOOK_SECRET`) no se toca: en
 * Vercel no se puede leer, así que añadirle otro obligaría a reescribirlo, y un
 * error dejaría sin correos de acceso a todos los productos. Vacía (hoy) = solo
 * vale el de siempre.
 */
export const VAR_SECRETO_BASE_NUEVA = "UNTWICE_SEND_EMAIL_HOOK_SECRET";

/**
 * Qué base firmó el correo. `ambas` es una mala configuración (el mismo secreto
 * en las dos variables): no se puede saber cuál fue y no se rechaza nada por ello.
 */
export type Firmante = Base | "ambas";

/** Quién firma esta petición, o `null` si la firma no vale con ningún secreto. */
export function quienFirma(cuerpo: string, cab: CabecerasFirma, env: Entorno = process.env): Firmante | null {
  // VARIOS SECRETOS separados por espacios en la variable de siempre: para
  // cambiarlo con el viejo y el nuevo puestos a la vez un rato. Con UNO (hoy) se
  // usa tal cual. Todos son de la base vieja. Ver
  // docs/RUNBOOK-INDEPENDENCIA-DE-PRIVACY.md.
  const viejo = env.SUPABASE_SEND_EMAIL_HOOK_SECRET ?? "";
  const partes = viejo.split(/\s+/).filter(Boolean);
  const vieja = (partes.length > 1 ? partes : viejo ? [viejo] : []).some((s) => verificarFirma(cuerpo, cab, s).ok);
  const nuevo = env[VAR_SECRETO_BASE_NUEVA]?.trim();
  const nueva = Boolean(nuevo) && verificarFirma(cuerpo, cab, nuevo!).ok;
  if (vieja && nueva) return "ambas";
  return vieja ? "vieja" : nueva ? "nueva" : null;
}

/**
 * EL PERMISO DEL ENSAYO, apagado por defecto. Con `BVSALA_CORREO_ENSAYO_BASE_NUEVA=1`,
 * mientras esta app sigue en la base vieja, SÍ salen los correos de UnTwice que
 * firma la nueva: hace falta para probar allí altas y recuperaciones antes del
 * cambio. Se quita al acabar el ensayo. Sin él, tras una vuelta atrás los
 * correos que aún firme la base nueva se rechazan solos.
 */
export const VAR_ENSAYO_BASE_NUEVA = "BVSALA_CORREO_ENSAYO_BASE_NUEVA";

/**
 * ¿POR QUÉ NO DEBE SALIR ESTE CORREO DE UNTWICE? `null` = sale, como siempre.
 *
 * El enlace de un correo solo vale en la base que lo firmó. Si esta app usa la
 * otra, llevaría a un error, y con la pausa de escrituras el enlace no se canjea
 * (/auth/callback) y la cuenta podría no llegar a la copia. Mejor un error ahora
 * que un enlace muerto.
 *
 * SOLO UNTWICE. Privacy, Shield y GPOS siguen en la base vieja y sus correos
 * salen SIEMPRE, con pausa o sin ella y con cualquiera de las dos bases.
 */
export function motivoParaNoMandar(
  producto: Producto,
  firmante: Firmante,
  estado: { base: Base | null; pausa: boolean },
  env: Entorno = process.env,
): "pausa" | "otra_base" | null {
  if (producto !== "savings") return null;
  if (estado.pausa) return "pausa";
  if (firmante === "ambas" || firmante === estado.base) return null;
  if (firmante === "nueva" && estado.base === "vieja" && env[VAR_ENSAYO_BASE_NUEVA]?.trim() === "1") return null;
  return "otra_base";
}

/**
 * ¿De qué producto es este correo? Por el dominio del redirect que mandó la
 * app. Los previews de Vercel también se reconocen (bivelio-savings-…,
 * bivelio-privacy-…): un alta desde un preview recibe el correo del producto
 * correcto aunque GoTrue haya degradado el redirect al site_url.
 *
 * shield.bivelio.com (y sus previews bivelio-shield-…) es el MISMO producto
 * que privacy.bivelio.com con su nombre nuevo, BiVelio Shield (decisión del
 * dueño, 2026-11-15: la web se muda a shield y privacy no se apaga nunca).
 * Sin esta línea, el primer alta en shield caería en «cualquier cosa
 * desconocida» y recibiría el correo de GPOS con un enlace a app.bivelio.com.
 */
export function elegirProducto(redirectTo: string | null | undefined): Producto {
  const s = (redirectTo ?? "").toLowerCase();
  // Lo PRIMERO, el host exacto de las cuentas nuevas de Savings: lo que venga en
  // su ruta o en su query (un `&gclid=bivelio-shield` fabricado) no lo cambia.
  if (HOSTS_SAVINGS_NUEVOS.has(hostDe(s))) return "savings";
  // Las reglas de siempre, ahora sobre el HOST del redirect y no sobre la URL entera.
  const h = dondeSeBuscaElProducto(s);
  if (h.includes("savings.bivelio.com") || h.includes("bivelio-savings")) return "savings";
  if (h.includes("privacy.bivelio.com") || h.includes("bivelio-privacy")) return "privacy";
  if (h.includes("shield.bivelio.com") || h.includes("bivelio-shield")) return "privacy";
  // app.bivelio.com, el site_url de respaldo y cualquier cosa desconocida.
  return "gpos";
}

/**
 * LA MUDANZA DE LAS CUENTAS DE SAVINGS A app.untwice.com (decisión del dueño,
 * 2026-12-10). El día que ese dominio exista, un alta hecha allí manda su
 * redirect con ese host, que no contiene «savings.bivelio.com»: sin esto caería
 * en «cualquier cosa desconocida» y recibiría el correo de GPOS.
 *
 * Dos cautelas, porque esta función la comparten tres productos:
 *  - se mira el HOST de la URL, exacto, no si la cadena lo contiene: un
 *    `?next=https://app.untwice.com/…` dentro del redirect de otro producto, o
 *    un `app.untwice.com.otro.example`, no cuentan;
 *  - se mira lo PRIMERO (revisión del 10-12), y las tres reglas de siempre miran
 *    el host del redirect, no la URL entera. El alta de Savings mete en el
 *    redirect el identificador del anuncio (`&gclid=…`, letras, cifras, `_` y
 *    `-`): mirando la cadena entera, un `?gclid=bivelio-shield` fabricado hacía
 *    que un alta en app.untwice.com recibiera el correo de Privacy, o ninguno
 *    con BVSALA_CORREO_SIN_PRIVACY=1. Un redirect cuyo HOST es hoy de Savings o
 *    de Privacy/Shield lo sigue siendo; app.bivelio.com no cambia.
 */
const HOSTS_SAVINGS_NUEVOS: ReadonlySet<string> = new Set([HOST_APP]);

/**
 * El host de una URL https sin puerto ni usuario, en minúsculas; cadena vacía en
 * cualquier otro caso (otro esquema, puerto, user@ o algo que no es una URL), igual
 * que exige callbackPorDefecto para construir enlaces.
 */
function hostDe(url: string): string {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" || u.port || u.username || u.password) return "";
    return u.hostname.toLowerCase();
  } catch {
    return "";
  }
}

/**
 * Dónde buscan las reglas por subcadena: en el host, si el redirect es una URL
 * http(s) (que es lo que mandan las tres apps); si no lo es —vacío, sin esquema,
 * otro esquema—, en lo que haya antes de la query, como hasta ahora. Nunca en
 * la query ni en el fragmento: ahí escribe el visitante.
 */
function dondeSeBuscaElProducto(s: string): string {
  try {
    const u = new URL(s);
    if ((u.protocol === "https:" || u.protocol === "http:") && u.hostname) return u.hostname;
  } catch {
    /* no es una URL: se mira el texto */
  }
  return s.split(/[?#]/, 1)[0] ?? "";
}

import { IDIOMAS, type Idioma } from "./invitacion";

/**
 * El idioma viaja dentro del redirect (p. ej. `…/auth/callback?next=/en/dashboard`
 * o `…?next=%2Fes%2F…`). Se busca el primer segmento que sea uno de los doce.
 * Sin pista → español, que es el idioma de la plataforma.
 */
export function idiomaDe(redirectTo: string | null | undefined): Idioma {
  let s = redirectTo ?? "";
  try {
    s = decodeURIComponent(s);
  } catch {
    /* un %-escape roto no impide buscar en la cadena tal cual */
  }
  const m = s.match(/(?:^|[/=])([a-z]{2})(?=[/&?#]|$)/g);
  for (const trozo of m ?? []) {
    const cand = trozo.replace(/^[/=]/, "");
    if ((IDIOMAS as string[]).includes(cand)) return cand as Idioma;
  }
  return "es";
}

/** El callback por defecto de cada producto, para cuando el redirect llega vacío o roto. */
const CALLBACK_POR_DEFECTO: Record<Producto, string> = {
  savings: "https://savings.bivelio.com/auth/callback",
  privacy: "https://privacy.bivelio.com/auth/callback",
  gpos: "https://app.bivelio.com/auth/callback",
};

/** Lo que leemos del entorno; `process.env` en producción, un objeto en los tests. */
export type Entorno = Readonly<Record<string, string | undefined>>;

/**
 * EL INTERRUPTOR DEL DÍA DEL CAMBIO DE DOMINIO. Vacía (hoy), el callback por
 * defecto de privacy sigue siendo privacy.bivelio.com; el día que la web pase
 * a shield.bivelio.com basta con poner aquí `https://shield.bivelio.com/auth/callback`
 * en Vercel y redesplegar — sin tocar código. Deshacer = borrarla.
 */
export const VAR_CALLBACK_PRIVACY = "BVSALA_CORREO_CALLBACK_PRIVACY";

/**
 * EL INTERRUPTOR DE LA INDEPENDENCIA: dejar de mandar los correos de Privacy.
 *
 * Hoy esta ruta es el Send Email Hook de TODO el proyecto de Supabase
 * compartido, así que también manda las altas, recuperaciones y magic links de
 * Privacy y de BiVelio Shield. Eso ata Privacy a Savings: si cae esta web o su
 * Resend, en Privacy nadie puede darse de alta ni recuperar la contraseña.
 *
 * Con `BVSALA_CORREO_SIN_PRIVACY=1` un correo de Privacy/Shield NO sale de aquí:
 * la ruta responde con error y avisa en crítico, porque si llega uno es que
 * Privacy sigue usando este hook. Solo se enciende cuando Privacy ya manda sus
 * propios correos de auth (proyecto propio o hook propio); encenderlo antes deja
 * a Privacy sin correos. Vacía o con cualquier otro valor (hoy) = como siempre.
 * Deshacer = borrarla y redesplegar.
 */
export const VAR_SIN_PRIVACY = "BVSALA_CORREO_SIN_PRIVACY";

/** ¿Manda esta ruta los correos de este producto? Hoy, todos. */
export function sirveProducto(producto: Producto, env: Entorno = process.env): boolean {
  return !(producto === "privacy" && env[VAR_SIN_PRIVACY]?.trim() === "1");
}

/** Los únicos dominios donde vive el producto privacy (el nombre viejo y el nuevo). */
const HOSTS_PRIVACY: ReadonlySet<string> = new Set(["privacy.bivelio.com", "shield.bivelio.com"]);

/**
 * El callback por defecto del producto, con el de privacy configurable. Un
 * valor que no sea un https a uno de los dos dominios de privacy se IGNORA
 * (y se avisa en el registro): una errata en la variable no puede mandar
 * enlaces de sesión a otro sitio; como mucho deja el de siempre, que sigue
 * vivo porque privacy.bivelio.com no se apaga.
 */
export function callbackPorDefecto(producto: Producto, env: Entorno = process.env): string {
  const configurado = producto === "privacy" ? env[VAR_CALLBACK_PRIVACY]?.trim() : "";
  if (configurado) {
    try {
      const u = new URL(configurado);
      if (u.protocol === "https:" && HOSTS_PRIVACY.has(u.hostname) && !u.port && !u.username && !u.password) {
        return u.toString();
      }
    } catch {
      /* cae al aviso de abajo */
    }
    console.warn(`[auth/correo] ${VAR_CALLBACK_PRIVACY} no es un https a privacy/shield.bivelio.com: se usa el callback de siempre`);
  }
  return CALLBACK_POR_DEFECTO[producto];
}

/** Adónde lleva el enlace: el redirect de la app si es una URL, si no el callback por defecto. */
function destinoDelEnlace(producto: Producto, redirectTo: string | null | undefined, env: Entorno): URL {
  if (redirectTo) {
    try {
      return new URL(redirectTo);
    } catch {
      /* redirect roto: al callback del producto */
    }
  }
  return new URL(callbackPorDefecto(producto, env));
}

/**
 * Con qué NOMBRE se presenta el correo. Privacy y BiVelio Shield son el mismo
 * producto (misma cuenta, mismas licencias) con dos nombres mientras dura la
 * mudanza de dominio, y el correo lleva el nombre del dominio al que apunta
 * su enlace: un alta en privacy.bivelio.com recibe el correo de siempre; una
 * en shield.bivelio.com, el de BiVelio Shield. El día del cambio la web nueva
 * manda sus redirects a shield y los correos cambian de nombre solos.
 */
export type Marca = Producto | "shield";

export function elegirMarca(
  producto: Producto,
  redirectTo: string | null | undefined,
  env: Entorno = process.env,
): Marca {
  if (producto !== "privacy") return producto;
  const host = destinoDelEnlace(producto, redirectTo, env).hostname.toLowerCase();
  return host === "shield.bivelio.com" || host.startsWith("bivelio-shield") ? "shield" : "privacy";
}

/**
 * El enlace del correo, construido con URL de verdad. Aquí muere el contrato
 * frágil de la plantilla vieja: daba igual si el redirect traía `?` o no —
 * URLSearchParams pone `?` o `&` según toque, siempre bien.
 */
export function construirEnlace(
  producto: Producto,
  redirectTo: string | null | undefined,
  tokenHash: string,
  tipo: string,
  env: Entorno = process.env,
): string {
  const url = destinoDelEnlace(producto, redirectTo, env);
  // El site_url pelado («https://app.bivelio.com») no es un callback: se le da
  // la ruta que sus tres apps comparten.
  if (url.pathname === "/" && !url.search) url.pathname = "/auth/callback";
  url.searchParams.set("token_hash", tokenHash);
  url.searchParams.set("type", tipo);
  return url.toString();
}

/** La carga útil del hook, en lo que usamos de ella. */
export interface CargaHook {
  user?: {
    /** La dirección de la cuenta (en email_change, la ACTUAL). */
    email?: string;
    /**
     * La dirección NUEVA de un cambio de correo pendiente (models.User.EmailChange,
     * json `new_email`). Puede venir en CUALQUIER acción si hay un cambio a medias:
     * solo email_change la usa (enviosDe).
     */
    new_email?: string;
  };
  email_data?: {
    token?: string;
    token_hash?: string;
    /** Solo en email_change con «Secure email change» activado. Ver enviosDe. */
    token_new?: string;
    /** Solo en email_change con «Secure email change» activado. Ver enviosDe. */
    token_hash_new?: string;
    redirect_to?: string;
    email_action_type?: string;
    site_url?: string;
  };
}

/** Para quién es cada correo: el de siempre, o una de las dos mitades de un cambio de correo. */
export type PapelEnvio = "unico" | "actual" | "nuevo";

/** Un correo que hay que mandar: a quién, con qué enlace o código, y qué papel juega. */
export interface EnvioAuth {
  destinatario: string;
  /** El token_hash del enlace; vacío si el correo solo lleva código (reauthentication). */
  tokenHash: string;
  /** El código de un solo uso, que se enseña cuando no hay enlace. */
  codigo: string | undefined;
  papel: PapelEnvio;
}

/**
 * QUÉ CORREOS SALEN DE UNA CARGA DEL HOOK, y a quién. Función PURA.
 *
 * Toda acción que no sea email_change: UN correo a `user.email` con `token_hash`
 * y `token`, exactamente lo de siempre (papel «unico»).
 *
 * email_change es la excepción, y tiene trampa. La documentación del Send Email
 * Hook (https://supabase.com/docs/guides/auth/auth-hooks/send-email-hook, leída
 * el 10-12-2026) lo dice así, literal:
 *
 *   «Caution: The token hash field names are reversed due to backward compatibility.»
 *   «- `token_hash_new` → use with the current email address (`user.email`) and `token`»
 *   «- `token_hash` → use with the new email address (`user.new_email`) and `token_new`»
 *   «Do not assume the `_new` suffix refers to the new email address.»
 *
 * y GoTrue lo confirma (internal/api/mail.go, sendEmail, comentario
 * «BUG(cstockton)»: TokenHashNew = Hash(CurEmail, Token), TokenHash =
 * Hash(NewEmail, TokenNew)). Por eso:
 *
 *  - «Secure email change» ACTIVADO (llega `token_hash_new`): DOS correos, los
 *    dos con verificación de tipo email_change, cada uno con su pareja cruzada:
 *      a la NUEVA  (`user.new_email`) → enlace `token_hash`,     código `token_new`;
 *      a la ACTUAL (`user.email`)     → enlace `token_hash_new`, código `token`.
 *    El cambio solo se completa cuando se confirman los dos.
 *  - DESACTIVADO (sin `token_hash_new`): UN correo, a la NUEVA, con `token_hash`
 *    y `token` (GoTrue pone ahí el código y el hash de la dirección nueva; la doc
 *    admite también `token_new`: «Use `token` with `token_hash` or `token_new`
 *    with `token_hash`, depending on which fields are present in the payload.»).
 *  - Sin `user.new_email`: NINGUNO (la ruta responde 400). Nunca se cae a
 *    `user.email`: eso es justo el error que esto corrige — mandar a la
 *    dirección vieja el enlace que confirma la nueva la da por buena sin haberla
 *    probado.
 *
 * El orden importa: primero la NUEVA. Si esa dirección no admite correo, falla
 * antes de molestar a la actual con un cambio que no va a poder completarse.
 */
export function enviosDe(carga: CargaHook): EnvioAuth[] {
  const actual = carga.user?.email ?? "";
  const datos = carga.email_data ?? {};
  if (datos.email_action_type !== "email_change") {
    if (!actual) return [];
    return [{ destinatario: actual, tokenHash: datos.token_hash ?? "", codigo: datos.token, papel: "unico" }];
  }

  const nueva = carga.user?.new_email ?? "";
  if (!nueva) return [];
  if (datos.token_hash_new) {
    // GoTrue solo manda token_hash_new si la cuenta TIENE dirección actual; sin
    // ella, un correo solo a la nueva dejaría el cambio sin poder completarse.
    if (!actual) return [];
    return [
      { destinatario: nueva, tokenHash: datos.token_hash ?? "", codigo: datos.token_new, papel: "nuevo" },
      { destinatario: actual, tokenHash: datos.token_hash_new, codigo: datos.token, papel: "actual" },
    ];
  }
  return [{ destinatario: nueva, tokenHash: datos.token_hash ?? "", codigo: datos.token || datos.token_new, papel: "nuevo" }];
}
