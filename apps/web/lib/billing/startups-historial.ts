import type Stripe from "stripe";

import { FORMA_DEL_SOCIO, STARTUPS, esEmisorDeStartups } from "./startups";

/**
 * ¿Tiene el cliente un método de pago predeterminado? (`invoice_settings.default_payment_method` o
 * `default_source`). Vivía en ./startups como guarda del checkout; desde #688 el checkout ya no la
 * usa (la tarjeta es obligatoria), pero el histórico la sigue necesitando para decir qué pasará al
 * final del año gratis.
 */
function tieneMetodoDePagoGuardado(cliente: Stripe.Customer | Stripe.DeletedCustomer | null | undefined): boolean {
  if (!cliente || (cliente as Stripe.DeletedCustomer).deleted) return false;
  const c = cliente as Stripe.Customer;
  return Boolean(c.invoice_settings?.default_payment_method) || Boolean(c.default_source);
}

/**
 * UNTWICE FOR STARTUPS · EL HISTÓRICO DEL PROGRAMA.
 *
 * Qué empresas han activado su año gratis, leído de STRIPE en cada visita (la
 * página del emisor es dinámica): ni base de datos ni caché, nada se escribe.
 * Stripe es la autoridad, porque es quien guarda cada suscripción con su
 * metadata del programa (`parametrosDeLaSesion`).
 *
 * Solo lo ve quien puede emitir enlaces (`esEmisorDeStartups` + correo
 * confirmado): `cargarHistorial` lo vuelve a comprobar antes de tocar Stripe,
 * aunque la página ya haya respondido 404 a cualquier otro.
 *
 * LAS LECTURAS (exactas):
 *
 *   · `subscriptions.search({ query: "metadata['programa']:'startups'",
 *     limit: 100, expand: ["data.customer", "data.latest_invoice"], page })`,
 *     en cualquier estado, página a página con `next_page` hasta
 *     `HISTORIAL.maxSuscripciones`. Si Stripe tiene más, se dice («completo:
 *     false»); nunca se pinta como todo. La última factura dice si llegó a
 *     pagar (el desenlace de cada suscripción).
 *   · `checkout.sessions.list({ status, created: { gte: hace 30 días },
 *     limit: 100, starting_after })`, una lista con `status: "open"` y otra con
 *     `status: "expired"` (NUNCA las completadas: la cuenta de Stripe es
 *     compartida y esas traen los datos de los clientes de otros productos),
 *     hasta `HISTORIAL.maxSesiones` revisadas en cada una. La lista no filtra
 *     por metadata, así que aquí se quedan solo las del programa sin
 *     suscripción. Lo que cubre (30 días enteros o solo desde una fecha) va en
 *     el resultado.
 *
 * PLAZOS. Cada petición tiene un corte (`tiempoMaximoMs`) y como mucho un
 * reintento; las dos lecturas juntas, un plazo total (`plazoTotalMs`). Si se
 * agota, lo que falte es un error (el estado de error de la página), nunca un
 * esqueleto que no acaba.
 *
 * FALLO CERRADO. Si la búsqueda de suscripciones falla en CUALQUIER página, o
 * no acaba a tiempo, el histórico entero es un error: nada a medias presentado
 * como completo. Las sesiones son un bloque aparte; si fallan, ese bloque lo
 * dice y el resto sigue.
 *
 * NUNCA SE REGISTRAN CORREOS: del error de Stripe solo se apuntan su tipo, su
 * código, su estado HTTP y el id de la petición.
 *
 * EL REPO ES PÚBLICO: los nombres de los socios no están aquí. Con la variable
 * PRIVADA BVSALA_STARTUPS_SOCIOS («p01=Nombre;p02=Otro»), si está puesta, el
 * nombre sale junto al código; sin ella, solo el código opaco.
 *
 * Todo lo de este módulo es puro salvo `leerSuscripcionesDelPrograma`,
 * `leerSesionesDelPrograma` y `cargarHistorial`, que reciben el cliente de
 * Stripe ya hecho (en las pruebas, uno falso).
 */

export const HISTORIAL = {
  /** La consulta de Stripe Search: todas las suscripciones del programa, en cualquier estado. */
  consulta: `metadata['programa']:'${STARTUPS.programa}'`,
  /** Lo que se expande de cada suscripción: el cliente (nombre, correo, país, tarjeta) y la última factura (si llegó a pagar). */
  expandir: ["data.customer", "data.latest_invoice"],
  /** Lo que se pide por página (el máximo de Stripe). */
  porPagina: 100,
  /** El tope de suscripciones que se leen (5 páginas). Más allá, se avisa. */
  maxSuscripciones: 500,
  /** La ventana de las sesiones de Checkout sin completar. */
  diasDeSesiones: 30,
  /** Los estados de las sesiones que se listan: nunca `complete`. */
  estadosDeSesion: ["open", "expired"],
  /** El tope de sesiones de Checkout que se revisan POR ESTADO (de toda la cuenta, no solo del programa). */
  maxSesiones: 200,
  /** «Próximas en terminar»: años gratis que acaban en estos días (los avisos del plan van a 30 y 7). */
  diasProximas: 35,
  /** La variable privada con los nombres de los socios. */
  socios: "BVSALA_STARTUPS_SOCIOS",
  /** Corte de cada petición a Stripe, en milisegundos. */
  tiempoMaximoMs: 10_000,
  /** Reintentos de red de cada petición (el SDK, por defecto, hace 2). */
  reintentos: 1,
  /** Plazo total de las lecturas: pasado, el histórico es un error (la página no se queda esperando). */
  plazoTotalMs: 20_000,
} as const;

const DIA_S = 24 * 3600;
const ANO_S = 365 * DIA_S;
/** Margen entre el final de la prueba y el final de la suscripción para leer «terminó con el año gratis». */
const TOLERANCIA_S = 2 * DIA_S;
const LONGITUD_MAXIMA_DEL_NOMBRE = 80;
const LONGITUD_MAXIMA_DE_UN_DATO = 253;
const FORMA_DE_SUSCRIPCION = /^sub_[A-Za-z0-9]+$/;
const FORMA_DEL_PAIS = /^[A-Z]{2}$/;

type Entorno = Record<string, string | undefined>;

// ── Los socios ───────────────────────────────────────────────────────────────

/**
 * Los nombres de los socios de BVSALA_STARTUPS_SOCIOS («p01=Nombre;p02=Otro»).
 * Solo entradas con un código de forma `pNN` y un nombre no vacío; el primero
 * de cada código gana; los caracteres de control fuera y el nombre recortado a
 * 80. Sin la variable, o mal escrita, un mapa vacío: se ve solo el código.
 */
export function sociosDelEntorno(entorno: Entorno = process.env): ReadonlyMap<string, string> {
  const mapa = new Map<string, string>();
  for (const parte of (entorno[HISTORIAL.socios] ?? "").split(";")) {
    const igual = parte.indexOf("=");
    if (igual < 0) continue;
    const codigo = parte.slice(0, igual).trim().toLowerCase();
    const nombre = parte.slice(igual + 1).replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, LONGITUD_MAXIMA_DEL_NOMBRE).trim();
    if (!FORMA_DEL_SOCIO.test(codigo) || !nombre || mapa.has(codigo)) continue;
    mapa.set(codigo, nombre);
  }
  return mapa;
}

// ── El estado y el desenlace ─────────────────────────────────────────────────

/**
 * El estado en palabras llanas, con el DESENLACE de las que ya no están en el
 * año gratis. Las claves también son las del CSV.
 *
 *   trial: en su año gratis.
 *   paid: de pago (activa).
 *   first_payment_failed: el primer cobro tras el año gratis falló (nunca pagó).
 *   past_due / unpaid: pago atrasado / impagada en una RENOVACIÓN (ya pagó antes).
 *   trial_ended: el año gratis terminó y la suscripción con él, sin pasar a
 *     pago: el desenlace previsto sin tarjeta (D5), no una baja.
 *   cancelled_in_trial: canceló durante el año gratis.
 *   cancelled_after_paying: canceló después de pagar.
 *   cancelled: cancelada, sin datos para decir más (sin prueba, incompleta
 *     caducada, o más allá del primer año).
 *   pending: pendiente de pago · paused: en pausa · other: lo que Stripe añada.
 */
export type EstadoDelHistorial =
  | "trial"
  | "paid"
  | "first_payment_failed"
  | "past_due"
  | "unpaid"
  | "trial_ended"
  | "cancelled_in_trial"
  | "cancelled_after_paying"
  | "cancelled"
  | "pending"
  | "paused"
  | "other";

/**
 * Qué pasará al acabar el año gratis (solo en el año gratis). Las claves
 * también son las del CSV.
 *   charge: tiene tarjeta: Stripe le COBRARÁ el año (D5/C2).
 *   invoice: sin tarjeta y SIN la cancelación automática
 *     (`trial_settings.end_behavior.missing_payment_method` no es «cancel»;
 *     p. ej., un alta manual del respaldo B sin «Cancel immediately»): Stripe
 *     emitirá la factura del año y, sin pago, acabará en impago.
 *   auto_cancel: sin tarjeta: se cancelará sola (C1).
 *   cancel_requested: tiene pedida la baja para el final (o antes).
 *   pause: sin tarjeta: Stripe la pondrá en pausa.
 */
export type AlAcabarLaPrueba = "charge" | "invoice" | "auto_cancel" | "cancel_requested" | "pause";

type SuscripcionParaElEstado = Pick<
  Stripe.Subscription,
  "status" | "trial_end" | "ended_at" | "canceled_at" | "cancellation_details" | "latest_invoice"
>;

function ultimaFactura(sub: Pick<Stripe.Subscription, "latest_invoice">): Stripe.Invoice | null {
  const f = sub.latest_invoice;
  return typeof f === "object" && f !== null ? f : null;
}

/** ¿La última factura es un pago de verdad? Pagada y con importe: la de 0 € del alta del año gratis no cuenta. */
function ultimaFacturaPagada(sub: Pick<Stripe.Subscription, "latest_invoice">): boolean {
  const f = ultimaFactura(sub);
  return f !== null && f.status === "paid" && typeof f.amount_paid === "number" && f.amount_paid > 0;
}

/** ¿La última factura es un cobro que no se pagó? Con importe y sin pagar (abierta, incobrable o anulada). */
function ultimaFacturaSinPagar(sub: Pick<Stripe.Subscription, "latest_invoice">): boolean {
  const f = ultimaFactura(sub);
  return f !== null && f.status !== "paid" && f.status !== "draft" && typeof f.amount_due === "number" && f.amount_due > 0;
}

/**
 * El estado de una suscripción del programa. Lo que se mira, todo de la propia
 * suscripción (sin más llamadas): `status`, `trial_end`, `ended_at` (o
 * `canceled_at`), `cancellation_details.reason` y la última factura expandida.
 * Team es ANUAL: hasta un año después del final de la prueba, la única factura
 * de pago que puede haber es la primera.
 */
export function estadoDelHistorial(sub: SuscripcionParaElEstado, ahoraMs: number): EstadoDelHistorial {
  const finDeLaPrueba = typeof sub.trial_end === "number" ? sub.trial_end : null;
  const pagada = ultimaFacturaPagada(sub);
  const porImpago = sub.cancellation_details?.reason === "payment_failed";
  switch (sub.status) {
    case "trialing":
      return "trial";
    case "active":
      return "paid";
    case "past_due":
    case "unpaid": {
      const ahora = Math.floor(ahoraMs / 1000);
      if (finDeLaPrueba !== null && ahora - finDeLaPrueba < ANO_S && !pagada) return "first_payment_failed";
      return sub.status === "past_due" ? "past_due" : "unpaid";
    }
    case "canceled": {
      const fin = typeof sub.ended_at === "number" ? sub.ended_at : typeof sub.canceled_at === "number" ? sub.canceled_at : null;
      if (finDeLaPrueba === null || fin === null) return "cancelled";
      if (fin < finDeLaPrueba - TOLERANCIA_S) return "cancelled_in_trial";
      if (fin <= finDeLaPrueba + TOLERANCIA_S) return porImpago ? "first_payment_failed" : "trial_ended";
      // Siguió viva después del año gratis: o pagó, o el primer cobro falló.
      if (pagada) return "cancelled_after_paying";
      if (fin - finDeLaPrueba < ANO_S && (porImpago || ultimaFacturaSinPagar(sub))) return "first_payment_failed";
      return "cancelled";
    }
    case "incomplete_expired":
      return "cancelled";
    case "incomplete":
      return "pending";
    case "paused":
      return "paused";
    default:
      return "other";
  }
}

/** ¿Pagó alguna vez? De pago, una renovación atrasada (ya había pagado) o canceló después de pagar. */
export function haPagado(estado: EstadoDelHistorial): boolean {
  return estado === "paid" || estado === "past_due" || estado === "unpaid" || estado === "cancelled_after_paying";
}

// ── Las filas ────────────────────────────────────────────────────────────────

export interface FilaDelHistorial {
  /** El id de la suscripción (`sub_…`). */
  id: string;
  /** El nombre de facturación del cliente de Stripe (puede ser el de una persona), o `null`. */
  empresa: string | null;
  /** El país de facturación del cliente (ISO, dos letras), o `null`. */
  pais: string | null;
  /** `metadata.dominio`: el dato verificado del programa (D9). */
  dominio: string | null;
  /** El correo del cliente de Stripe, o `null`. */
  correo: string | null;
  /** `metadata.socio`: el código opaco. */
  socio: string | null;
  /** El nombre del socio, SOLO si BVSALA_STARTUPS_SOCIOS lo trae. */
  nombreDelSocio: string | null;
  /** `metadata.vale_id` (para cruzar con las sesiones; no se pinta). */
  valeId: string | null;
  estado: EstadoDelHistorial;
  /** El `status` tal cual lo da Stripe. */
  estadoEnStripe: string;
  /** Alta de la suscripción (unix, s). */
  activadaEl: number;
  /** `trial_end` (unix, s): el final PREVISTO del año gratis (Stripe no lo cambia al cancelar). */
  gratisHasta: number | null;
  /** `ended_at` (unix, s), si ya terminó. */
  terminadaEl: number | null;
  /** Se cancelará al final (`cancel_at_period_end` o `cancel_at`). */
  cancelaAlFinal: boolean;
  /** La suma de las cantidades de sus líneas. */
  asientos: number | null;
  /** Tiene un método de pago predeterminado (la suscripción o el cliente). */
  metodoDePago: boolean;
  /** Qué pasará al acabar el año gratis; `null` si no está en él. */
  alAcabar: AlAcabarLaPrueba | null;
  /** Pagó alguna vez (cuenta como convertida). */
  haPagado: boolean;
  /** `metadata.emisor` es quien mira. */
  emitidaPorTi: boolean;
  /** `metadata.emisor` es OTRO emisor (no quien mira). */
  emitidaPorOtro: boolean;
  /** El cliente de Stripe está borrado. */
  clienteBorrado: boolean;
  /** Es de modo de prueba de Stripe (`livemode: false`). */
  modoPrueba: boolean;
  /** La suscripción en el Dashboard de Stripe (con `/test/` en modo de prueba). */
  enlace: string | null;
}

export interface ContextoDeLaFila {
  usuarioId: string;
  socios: ReadonlyMap<string, string>;
  ahoraMs: number;
}

/** Un dato de la metadata o del cliente: recortado, sin controles, nunca más largo que un dominio. */
function dato(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, LONGITUD_MAXIMA_DE_UN_DATO);
  return s === "" ? null : s;
}

/** La suscripción en el Dashboard de Stripe; `null` si el id no tiene forma (nunca una URL armada con cualquier cosa). */
export function enlaceAlPanelDeStripe(id: string, livemode: boolean): string | null {
  if (!FORMA_DE_SUSCRIPCION.test(id)) return null;
  return `https://dashboard.stripe.com/${livemode ? "" : "test/"}subscriptions/${id}`;
}

function idDe(ref: string | { id?: string } | null | undefined): string | null {
  if (!ref) return null;
  return typeof ref === "string" ? ref : (ref.id ?? null);
}

type SuscripcionParaElFinal = Pick<
  Stripe.Subscription,
  "cancel_at_period_end" | "cancel_at" | "trial_end" | "trial_settings" | "default_payment_method" | "default_source" | "customer"
>;

/** ¿Tiene con qué cobrarse? La tarjeta de la suscripción, o la predeterminada del cliente (si no está borrado). */
export function tieneMetodoDePago(sub: Pick<SuscripcionParaElFinal, "default_payment_method" | "default_source" | "customer">): boolean {
  const cliente = typeof sub.customer === "object" && sub.customer !== null ? sub.customer : null;
  return (
    Boolean(idDe(sub.default_payment_method as string | { id?: string } | null)) ||
    Boolean(idDe(sub.default_source as string | { id?: string } | null)) ||
    tieneMetodoDePagoGuardado(cliente)
  );
}

/**
 * Qué hará Stripe al acabar la prueba (`AlAcabarLaPrueba`). PURA, y sin mirar
 * el estado: quien llama sabe que está en prueba. La comparten el histórico (la
 * columna «al acabar») y los avisos de la renovación (lib/startups/avisos.ts: a
 * quién se avisa), para que las dos lecturas no se separen. Sin
 * `trial_settings`, Stripe hace lo de por defecto: emitir la factura.
 */
export function alAcabarLaPrueba(sub: SuscripcionParaElFinal): AlAcabarLaPrueba {
  const gratisHasta = typeof sub.trial_end === "number" ? sub.trial_end : null;
  // `cancel_at` antes del final de la prueba (o en él): no llega a cobrarse.
  const cancelaAntesDelCobro =
    Boolean(sub.cancel_at_period_end) || (typeof sub.cancel_at === "number" && (gratisHasta === null || sub.cancel_at <= gratisHasta));
  if (cancelaAntesDelCobro) return "cancel_requested";
  if (tieneMetodoDePago(sub)) return "charge";
  const sinTarjeta = sub.trial_settings?.end_behavior?.missing_payment_method ?? "create_invoice";
  if (sinTarjeta === "cancel") return "auto_cancel";
  if (sinTarjeta === "pause") return "pause";
  return "invoice";
}

/** Quién emitió el enlace, frente a quien mira. */
function emisorFrenteA(emisor: string | null, usuarioId: string): { emitidaPorTi: boolean; emitidaPorOtro: boolean } {
  if (emisor === null) return { emitidaPorTi: false, emitidaPorOtro: false };
  const tuya = usuarioId !== "" && emisor.toLowerCase() === usuarioId.toLowerCase();
  return { emitidaPorTi: tuya, emitidaPorOtro: !tuya };
}

export function filaDeLaSuscripcion(sub: Stripe.Subscription, contexto: ContextoDeLaFila): FilaDelHistorial {
  const meta = sub.metadata ?? {};
  const cliente = typeof sub.customer === "object" && sub.customer !== null ? sub.customer : null;
  const borrado = Boolean(cliente && (cliente as Stripe.DeletedCustomer).deleted);
  const vivo = cliente && !borrado ? (cliente as Stripe.Customer) : null;
  const socio = dato(meta.socio);
  const estado = estadoDelHistorial(sub, contexto.ahoraMs);
  const metodoDePago = tieneMetodoDePago(sub);
  const cancelaAlFinal = Boolean(sub.cancel_at_period_end) || typeof sub.cancel_at === "number";
  const gratisHasta = typeof sub.trial_end === "number" ? sub.trial_end : null;
  const alAcabar: AlAcabarLaPrueba | null = estado === "trial" ? alAcabarLaPrueba(sub) : null;
  const cantidades = (sub.items?.data ?? []).map((it) => it.quantity).filter((q): q is number => typeof q === "number");
  const pais = dato(vivo?.address?.country);
  return {
    id: sub.id,
    empresa: dato(vivo?.name),
    pais: pais && FORMA_DEL_PAIS.test(pais) ? pais : null,
    dominio: dato(meta.dominio),
    correo: dato(vivo?.email),
    socio,
    nombreDelSocio: socio ? (contexto.socios.get(socio.toLowerCase()) ?? null) : null,
    valeId: dato(meta.vale_id),
    estado,
    estadoEnStripe: sub.status,
    activadaEl: sub.created,
    gratisHasta,
    terminadaEl: typeof sub.ended_at === "number" ? sub.ended_at : null,
    cancelaAlFinal,
    asientos: cantidades.length > 0 ? cantidades.reduce((a, b) => a + b, 0) : null,
    metodoDePago,
    alAcabar,
    haPagado: haPagado(estado),
    ...emisorFrenteA(dato(meta.emisor), contexto.usuarioId),
    clienteBorrado: borrado,
    modoPrueba: sub.livemode === false,
    enlace: enlaceAlPanelDeStripe(sub.id, sub.livemode !== false),
  };
}

/** Las filas, una por suscripción (sin repetir id), de la más reciente a la más antigua. */
export function filasDelHistorial(subs: readonly Stripe.Subscription[], contexto: ContextoDeLaFila): FilaDelHistorial[] {
  const vistas = new Set<string>();
  const filas: FilaDelHistorial[] = [];
  for (const sub of subs) {
    if (!sub?.id || vistas.has(sub.id)) continue;
    vistas.add(sub.id);
    filas.push(filaDeLaSuscripcion(sub, contexto));
  }
  return filas.sort((a, b) => b.activadaEl - a.activadaEl || a.id.localeCompare(b.id));
}

// ── Los contadores ───────────────────────────────────────────────────────────

/** Por código de socio. Todas las cifras son EMPRESAS distintas (por dominio), como la de arriba. */
export interface PorSocio {
  /** El código, o `null` para las que no lo llevan. */
  socio: string | null;
  nombre: string | null;
  empresas: number;
  enPrueba: number;
  convertidas: number;
  sinPasarAPago: number;
  bajas: number;
}

/**
 * Los totales. Todo cuenta EMPRESAS distintas (por dominio; sin él, por
 * suscripción), salvo `suscripciones` y `proximas`. Una empresa puede salir en
 * dos cifras (canceló y volvió, o pagó y se dio de baja): no son un reparto.
 */
export interface ContadoresDelHistorial {
  empresas: number;
  /** Suscripciones (puede haber más de una por empresa: una cancelada y otra manual, p. ej.). */
  suscripciones: number;
  /** En su año gratis. */
  enPrueba: number;
  /** En el año gratis y con tarjeta: se les cobrará al final (C2). */
  seCobraran: number;
  /** En el año gratis, sin tarjeta y sin la cancelación automática: se les facturará al final. */
  seFacturaran: number;
  /** Convertidas: pagaron alguna vez (de pago, renovación atrasada, o canceló después de pagar). */
  convertidas: number;
  /** De esas, con una renovación atrasada o impagada. */
  conProblemasDePago: number;
  /** No pasaron a pago: el año gratis terminó sin pagar, o el primer cobro falló. */
  sinPasarAPago: number;
  /** De esas, con el primer cobro fallido. */
  primerCobroFallido: number;
  /** Bajas: canceló durante el año gratis, después de pagar, u otra cancelación. */
  bajas: number;
  /** De esas, después de pagar. */
  bajasTrasPagar: number;
  /** En el año gratis y acaban en los próximos `HISTORIAL.diasProximas` días (suscripciones). */
  proximas: number;
  porSocio: PorSocio[];
}

const SIN_PAGO: ReadonlySet<EstadoDelHistorial> = new Set(["trial_ended", "first_payment_failed"]);
const BAJAS: ReadonlySet<EstadoDelHistorial> = new Set(["cancelled_in_trial", "cancelled_after_paying", "cancelled"]);

/** ¿Acaba el año gratis de esta fila en los próximos `dias` días (y aún no ha acabado)? */
export function terminaPronto(fila: FilaDelHistorial, ahoraMs: number, dias: number = HISTORIAL.diasProximas): boolean {
  if (fila.estado !== "trial" || fila.gratisHasta === null) return false;
  const ahora = Math.floor(ahoraMs / 1000);
  return fila.gratisHasta > ahora && fila.gratisHasta - ahora <= dias * DIA_S;
}

/**
 * Días de calendario (UTC) que faltan hasta `hasta` (unix, s): 0 si es hoy (o
 * ya pasó), 1 si es mañana. Por días de calendario y no por horas: el año
 * gratis acaba a las 23:59:59 UTC de su día, y a media tarde de ese mismo día
 * «termina hoy», no «en 1 día».
 */
export function diasHasta(hasta: number, ahoraMs: number): number {
  return Math.max(0, Math.floor(hasta / DIA_S) - Math.floor(ahoraMs / 1000 / DIA_S));
}

function claveDeEmpresa(f: FilaDelHistorial): string {
  return f.dominio ? `d:${f.dominio.toLowerCase()}` : `s:${f.id}`;
}

type Grupos = Record<"empresas" | "enPrueba" | "seCobraran" | "seFacturaran" | "convertidas" | "conProblemasDePago" | "sinPasarAPago" | "primerCobroFallido" | "bajas" | "bajasTrasPagar", Set<string>>;

function gruposVacios(): Grupos {
  return {
    empresas: new Set(),
    enPrueba: new Set(),
    seCobraran: new Set(),
    seFacturaran: new Set(),
    convertidas: new Set(),
    conProblemasDePago: new Set(),
    sinPasarAPago: new Set(),
    primerCobroFallido: new Set(),
    bajas: new Set(),
    bajasTrasPagar: new Set(),
  };
}

function anotar(g: Grupos, f: FilaDelHistorial): void {
  const clave = claveDeEmpresa(f);
  g.empresas.add(clave);
  if (f.estado === "trial") g.enPrueba.add(clave);
  if (f.alAcabar === "charge") g.seCobraran.add(clave);
  if (f.alAcabar === "invoice") g.seFacturaran.add(clave);
  if (f.haPagado) g.convertidas.add(clave);
  if (f.estado === "past_due" || f.estado === "unpaid") g.conProblemasDePago.add(clave);
  if (SIN_PAGO.has(f.estado)) g.sinPasarAPago.add(clave);
  if (f.estado === "first_payment_failed") g.primerCobroFallido.add(clave);
  if (BAJAS.has(f.estado)) g.bajas.add(clave);
  if (f.estado === "cancelled_after_paying") g.bajasTrasPagar.add(clave);
}

export function contarHistorial(filas: readonly FilaDelHistorial[], ahoraMs: number): ContadoresDelHistorial {
  const todo = gruposVacios();
  const porSocio = new Map<string, { socio: string | null; nombre: string | null; g: Grupos }>();
  let proximas = 0;
  for (const f of filas) {
    anotar(todo, f);
    if (terminaPronto(f, ahoraMs)) proximas++;
    const k = f.socio ?? "";
    const grupo = porSocio.get(k) ?? { socio: f.socio, nombre: f.nombreDelSocio, g: gruposVacios() };
    anotar(grupo.g, f);
    porSocio.set(k, grupo);
  }
  return {
    empresas: todo.empresas.size,
    suscripciones: filas.length,
    enPrueba: todo.enPrueba.size,
    seCobraran: todo.seCobraran.size,
    seFacturaran: todo.seFacturaran.size,
    convertidas: todo.convertidas.size,
    conProblemasDePago: todo.conProblemasDePago.size,
    sinPasarAPago: todo.sinPasarAPago.size,
    primerCobroFallido: todo.primerCobroFallido.size,
    bajas: todo.bajas.size,
    bajasTrasPagar: todo.bajasTrasPagar.size,
    proximas,
    porSocio: [...porSocio.values()]
      .map(({ socio, nombre, g }) => ({
        socio,
        nombre,
        empresas: g.empresas.size,
        enPrueba: g.enPrueba.size,
        convertidas: g.convertidas.size,
        sinPasarAPago: g.sinPasarAPago.size,
        bajas: g.bajas.size,
      }))
      // Más empresas primero; «sin código» al final; a igualdad, por código.
      .sort((a, b) => (a.socio === null ? 1 : 0) - (b.socio === null ? 1 : 0) || b.empresas - a.empresas || (a.socio ?? "").localeCompare(b.socio ?? "")),
  };
}

/** Las que acaban pronto, de la que menos le queda a la que más. */
export function proximasEnTerminar(filas: readonly FilaDelHistorial[], ahoraMs: number): FilaDelHistorial[] {
  return filas.filter((f) => terminaPronto(f, ahoraMs)).sort((a, b) => (a.gratisHasta ?? 0) - (b.gratisHasta ?? 0));
}

// ── Las sesiones sin completar ───────────────────────────────────────────────

export interface SesionSinCompletar {
  id: string;
  dominio: string | null;
  correo: string | null;
  socio: string | null;
  nombreDelSocio: string | null;
  /** abierta: aún se puede completar · caducada: ya no. */
  estado: "abierta" | "caducada";
  creadaEl: number;
  caducaEl: number;
  emitidaPorTi: boolean;
  emitidaPorOtro: boolean;
  modoPrueba: boolean;
}

/**
 * Las sesiones de Checkout del programa que se abrieron y no acabaron en una
 * suscripción: abiertas o caducadas, sin `subscription`, y de una empresa (por
 * dominio o por `vale_id`) que tampoco tiene suscripción en el histórico (si la
 * completó luego con otra sesión, ya sale arriba). Una por dominio, la más
 * reciente. El correo: el de la metadata (el de quien inició sesión para
 * activar), el que escribió en Stripe o el de la sesión.
 */
export function sesionesSinCompletar(
  sesiones: readonly Stripe.Checkout.Session[],
  filas: readonly FilaDelHistorial[],
  contexto: ContextoDeLaFila,
): SesionSinCompletar[] {
  const dominios = new Set(filas.map((f) => f.dominio?.toLowerCase()).filter((d): d is string => Boolean(d)));
  const vales = new Set(filas.map((f) => f.valeId).filter((v): v is string => Boolean(v)));
  const ahora = Math.floor(contexto.ahoraMs / 1000);
  const porEmpresa = new Map<string, SesionSinCompletar>();
  for (const s of sesiones) {
    const meta = s?.metadata ?? {};
    if (meta.programa !== STARTUPS.programa) continue;
    if (s.status === "complete" || s.subscription) continue;
    const dominio = dato(meta.dominio);
    const valeId = dato(meta.vale_id);
    if ((dominio && dominios.has(dominio.toLowerCase())) || (valeId && vales.has(valeId))) continue;
    const socio = dato(meta.socio);
    const fila: SesionSinCompletar = {
      id: s.id,
      dominio,
      correo: dato(meta.email) ?? dato(s.customer_details?.email) ?? dato(s.customer_email),
      socio,
      nombreDelSocio: socio ? (contexto.socios.get(socio.toLowerCase()) ?? null) : null,
      estado: s.status === "open" && s.expires_at > ahora ? "abierta" : "caducada",
      creadaEl: s.created,
      caducaEl: s.expires_at,
      ...emisorFrenteA(dato(meta.emisor), contexto.usuarioId),
      modoPrueba: s.livemode === false,
    };
    const clave = dominio ? `d:${dominio.toLowerCase()}` : valeId ? `v:${valeId}` : `s:${s.id}`;
    const previa = porEmpresa.get(clave);
    if (!previa || fila.creadaEl > previa.creadaEl) porEmpresa.set(clave, fila);
  }
  return [...porEmpresa.values()].sort((a, b) => b.creadaEl - a.creadaEl || a.id.localeCompare(b.id));
}

// ── El CSV ───────────────────────────────────────────────────────────────────

/** Lo que abre una fórmula en una hoja de cálculo (también en ancho completo). */
const ABRE_FORMULA = "=+\\-@＝＋－＠";
/**
 * Lo que una hoja de cálculo puede tomar por separador de celdas o de filas: la
 * coma, el punto y coma (el separador de listas de es, fr, de, it, pt, nl, pl,
 * tr…), la barra, el tabulador y los saltos de línea.
 */
const SEPARA = ",;|\\t\\r\\n";
const FORMULA_AL_PRINCIPIO = new RegExp(`^[\\s"]*[${ABRE_FORMULA}]`);
const FORMULA_TRAS_UN_SEPARADOR = new RegExp(`([${SEPARA}][\\s"]*)(?=[${ABRE_FORMULA}])`, "g");

/**
 * Una celda de CSV a salvo de la inyección de fórmulas (la receta de OWASP,
 * y algo más):
 *
 *   · lo que empieza (tras espacios o comillas) por = + - @, o por un
 *     tabulador o un retorno, lleva un apóstrofo delante, y la hoja de cálculo
 *     lo lee como texto;
 *   · lo mismo DENTRO del valor, tras cualquier carácter que pueda hacer de
 *     separador: una hoja de cálculo en español abre el fichero partiendo por
 *     «;», y «Acme;=HYPERLINK(…)» sería una celda nueva que empieza por «=».
 *     Con el apóstrofo, esa celda también es texto;
 *   · TODAS las celdas entre comillas (las de dentro, dobladas).
 *
 * El nombre de una empresa lo escribe quien paga en Stripe: ninguna fórmula
 * suya puede llegar viva a Excel, se abra como se abra el fichero.
 */
export function celdaCsv(v: string | number | boolean | null | undefined): string {
  if (v === null || v === undefined) return '""';
  let s = typeof v === "boolean" ? (v ? "yes" : "no") : String(v);
  if (FORMULA_AL_PRINCIPIO.test(s) || /^[\t\r\n]/.test(s)) s = `'${s}`;
  s = s.replace(FORMULA_TRAS_UN_SEPARADOR, "$1'");
  return `"${s.replace(/"/g, '""')}"`;
}

const fechaCsv = (s: number | null): string => (s === null ? "" : new Date(s * 1000).toISOString().slice(0, 10));

export const COLUMNAS_DEL_CSV = [
  "domain",
  "billing_name",
  "billing_country",
  "email",
  "partner_code",
  "partner_name",
  "status",
  "stripe_status",
  "activated_on",
  "free_until",
  "ended_on",
  "at_free_year_end",
  "seats",
  "payment_method_on_file",
  "ever_paid",
  "cancels_at_end",
  "issued_by_you",
  "test_mode",
  "subscription_id",
  "stripe_url",
] as const;

/**
 * El CSV del histórico: la misma tabla que se ve, con claves estables en inglés
 * (es un fichero para máquinas, como los demás del panel), separado por comas,
 * fechas ISO en UTC. La cabecera es la PRIMERA línea (sin líneas de
 * comentario, que Excel y Sheets leerían como datos); si no está completo, lo
 * dice el nombre del fichero (`nombreDelCsv`). BOM delante para que Excel lea
 * bien los acentos de los nombres; CRLF entre filas (RFC 4180).
 */
export function historialACsv(filas: readonly FilaDelHistorial[]): string {
  const lineas = [COLUMNAS_DEL_CSV.map(celdaCsv).join(",")];
  for (const f of filas) {
    lineas.push(
      [
        f.dominio,
        f.empresa,
        f.pais,
        f.correo,
        f.socio,
        f.nombreDelSocio,
        f.estado,
        f.estadoEnStripe,
        fechaCsv(f.activadaEl),
        fechaCsv(f.gratisHasta),
        fechaCsv(f.terminadaEl),
        f.alAcabar,
        f.asientos,
        f.metodoDePago,
        f.haPagado,
        f.cancelaAlFinal,
        f.emitidaPorTi,
        f.modoPrueba,
        f.id,
        f.enlace,
      ]
        .map(celdaCsv)
        .join(","),
    );
  }
  return `﻿${lineas.join("\r\n")}\r\n`;
}

/**
 * `untwice-startups-AAAA-MM-DD.csv`, con la fecha (UTC) en que se leyó; si
 * Stripe tenía más de las que se leen, `…-first-500.csv`: que el fichero no
 * pase por completo cuando no lo es.
 */
export function nombreDelCsv(generadoEn: number, completo = true): string {
  const dia = new Date(generadoEn).toISOString().slice(0, 10);
  return `untwice-startups-${dia}${completo ? "" : `-first-${HISTORIAL.maxSuscripciones}`}.csv`;
}

// ── Las lecturas de Stripe ───────────────────────────────────────────────────

/** Lo que este módulo usa de Stripe (el cliente de verdad lo cumple; las pruebas pasan uno falso). */
export interface StripeDelHistorial {
  subscriptions: {
    search(params: Stripe.SubscriptionSearchParams, options?: Stripe.RequestOptions): Promise<Stripe.ApiSearchResult<Stripe.Subscription>>;
  };
  checkout: {
    sessions: {
      list(params: Stripe.Checkout.SessionListParams, options?: Stripe.RequestOptions): Promise<Stripe.ApiList<Stripe.Checkout.Session>>;
    };
  };
}

const OPCIONES: Stripe.RequestOptions = { timeout: HISTORIAL.tiempoMaximoMs, maxNetworkRetries: HISTORIAL.reintentos };

function errorDePlazo(): Error {
  return Object.assign(new Error("historial: plazo agotado"), { type: "PlazoAgotado" });
}

/** Antes de cada petición: si el plazo total ya se agotó, no se pide nada más. */
function comprobarPlazo(senal: AbortSignal | undefined): void {
  if (senal?.aborted) throw errorDePlazo();
}

/**
 * Todas las suscripciones del programa, hasta `tope`. `completo: false` si
 * Stripe dice que hay más (o si dice que hay más y no da por dónde seguir). Si
 * una página falla, o se agota el plazo (`senal`), LANZA: quien llama no pinta
 * nada a medias. Solo usa la búsqueda: la consola de startups la reutiliza
 * (lib/startups/renovacion.ts) con un cliente que no lista sesiones.
 */
export async function leerSuscripcionesDelPrograma(
  stripe: Pick<StripeDelHistorial, "subscriptions">,
  tope: number = HISTORIAL.maxSuscripciones,
  senal?: AbortSignal,
): Promise<{ subs: Stripe.Subscription[]; completo: boolean }> {
  const subs: Stripe.Subscription[] = [];
  let page: string | undefined;
  const paginasMaximas = Math.ceil(tope / HISTORIAL.porPagina);
  for (let i = 0; i < paginasMaximas; i++) {
    comprobarPlazo(senal);
    const r = await stripe.subscriptions.search(
      { query: HISTORIAL.consulta, limit: HISTORIAL.porPagina, expand: [...HISTORIAL.expandir], ...(page ? { page } : {}) },
      OPCIONES,
    );
    subs.push(...r.data);
    if (subs.length > tope) return { subs: subs.slice(0, tope), completo: false };
    if (!r.has_more) return { subs, completo: true };
    if (!r.next_page) return { subs, completo: false };
    page = r.next_page;
  }
  return { subs, completo: false };
}

/** Las sesiones de UN estado, de la más reciente a la más antigua, hasta `tope`. */
async function leerSesionesConEstado(
  stripe: StripeDelHistorial,
  status: Stripe.Checkout.SessionListParams.Status,
  ventana: number,
  tope: number,
  senal: AbortSignal | undefined,
): Promise<{ sesiones: Stripe.Checkout.Session[]; desde: number; completo: boolean }> {
  const sesiones: Stripe.Checkout.Session[] = [];
  let despuesDe: string | undefined;
  for (;;) {
    comprobarPlazo(senal);
    const r = await stripe.checkout.sessions.list(
      {
        status,
        created: { gte: ventana },
        limit: Math.min(HISTORIAL.porPagina, tope - sesiones.length),
        ...(despuesDe ? { starting_after: despuesDe } : {}),
      },
      OPCIONES,
    );
    sesiones.push(...r.data);
    const ultima = r.data.at(-1);
    if (!r.has_more || !ultima) return { sesiones, desde: ventana, completo: true };
    if (sesiones.length >= tope) {
      const masAntigua = sesiones.reduce((m, s) => Math.min(m, s.created), Number.POSITIVE_INFINITY);
      return { sesiones, desde: Math.max(ventana, masAntigua), completo: false };
    }
    despuesDe = ultima.id;
  }
}

/**
 * Las sesiones de Checkout abiertas y caducadas de los últimos `dias` días
 * (dos listas, una por estado, nunca las completadas), hasta `tope` revisadas
 * en cada una. `desde`: desde cuándo cubren de verdad las dos (los 30 días
 * enteros, o una fecha más reciente si alguna llegó al tope con más por leer).
 * Lanza si Stripe falla o si se agota el plazo.
 */
export async function leerSesionesDelPrograma(
  stripe: StripeDelHistorial,
  ahoraMs: number,
  opciones: { dias?: number; tope?: number; senal?: AbortSignal } = {},
): Promise<{ sesiones: Stripe.Checkout.Session[]; desde: number; completo: boolean; revisadas: number }> {
  const dias = opciones.dias ?? HISTORIAL.diasDeSesiones;
  const tope = opciones.tope ?? HISTORIAL.maxSesiones;
  const ventana = Math.floor(ahoraMs / 1000) - dias * DIA_S;
  const porEstado = await Promise.all(
    HISTORIAL.estadosDeSesion.map((status) => leerSesionesConEstado(stripe, status, ventana, tope, opciones.senal)),
  );
  const sesiones = porEstado.flatMap((r) => r.sesiones);
  return {
    sesiones,
    desde: Math.max(...porEstado.map((r) => r.desde)),
    completo: porEstado.every((r) => r.completo),
    revisadas: sesiones.length,
  };
}

// ── El histórico entero ──────────────────────────────────────────────────────

export type SesionesDelHistorial =
  | { tipo: "ok"; filas: SesionSinCompletar[]; desde: number; completo: boolean; dias: number }
  | { tipo: "error" };

export type Historial =
  | { tipo: "sin_acceso" }
  | { tipo: "error" }
  | {
      tipo: "ok";
      filas: FilaDelHistorial[];
      contadores: ContadoresDelHistorial;
      proximas: FilaDelHistorial[];
      /** `false`: Stripe tiene más de `HISTORIAL.maxSuscripciones`; se dice en la página y en el nombre del CSV. */
      completo: boolean;
      generadoEn: number;
      sesiones: SesionesDelHistorial;
      csv: string;
    };

/** Lo que se registra de un fallo de Stripe: nunca el mensaje (puede llevar datos), nunca un correo. */
export function resumenDelFallo(err: unknown): Record<string, string | number | null> {
  const e = (err ?? {}) as { type?: unknown; code?: unknown; statusCode?: unknown; requestId?: unknown };
  const texto = (v: unknown) => (typeof v === "string" ? v.slice(0, 80) : null);
  return {
    type: texto(e.type),
    code: texto(e.code),
    statusCode: typeof e.statusCode === "number" ? e.statusCode : null,
    requestId: texto(e.requestId),
  };
}

/**
 * El histórico para quien mira. Sin acceso (no es emisor, correo sin
 * confirmar, programa apagado): `sin_acceso`, y Stripe NI SE CREA. Con acceso:
 * las dos lecturas en paralelo, con un plazo total (`plazoMs`); si las
 * suscripciones fallan o no acaban a tiempo, `error` entero.
 */
export async function cargarHistorial(a: {
  usuario: { id: string; email: string | null; emailConfirmado: boolean } | null | undefined;
  stripe: () => StripeDelHistorial;
  ahora: number;
  entorno?: Entorno;
  plazoMs?: number;
}): Promise<Historial> {
  const entorno = a.entorno ?? process.env;
  const usuario = a.usuario;
  if (!usuario?.emailConfirmado || !esEmisorDeStartups(usuario.email, entorno)) return { tipo: "sin_acceso" };
  let stripe: StripeDelHistorial;
  try {
    stripe = a.stripe();
  } catch (err) {
    console.error("[startups/historial] sin cliente de Stripe:", resumenDelFallo(err));
    return { tipo: "error" };
  }
  // El plazo total: al agotarse, se cortan las dos lecturas (y no piden más páginas).
  const control = new AbortController();
  const corte = new Promise<never>((_, rechazar) => {
    control.signal.addEventListener("abort", () => rechazar(errorDePlazo()), { once: true });
  });
  corte.catch(() => {});
  const reloj = setTimeout(() => control.abort(), a.plazoMs ?? HISTORIAL.plazoTotalMs);
  let subs: PromiseSettledResult<Awaited<ReturnType<typeof leerSuscripcionesDelPrograma>>>;
  let sesiones: PromiseSettledResult<Awaited<ReturnType<typeof leerSesionesDelPrograma>>>;
  try {
    [subs, sesiones] = await Promise.allSettled([
      Promise.race([leerSuscripcionesDelPrograma(stripe, HISTORIAL.maxSuscripciones, control.signal), corte]),
      Promise.race([leerSesionesDelPrograma(stripe, a.ahora, { senal: control.signal }), corte]),
    ]);
  } finally {
    clearTimeout(reloj);
  }
  if (subs.status === "rejected") {
    console.error("[startups/historial] no se pudieron leer las suscripciones:", resumenDelFallo(subs.reason));
    return { tipo: "error" };
  }
  const contexto: ContextoDeLaFila = { usuarioId: usuario.id, socios: sociosDelEntorno(entorno), ahoraMs: a.ahora };
  const filas = filasDelHistorial(subs.value.subs, contexto);
  let bloqueDeSesiones: SesionesDelHistorial;
  if (sesiones.status === "rejected") {
    console.error("[startups/historial] no se pudieron leer las sesiones:", resumenDelFallo(sesiones.reason));
    bloqueDeSesiones = { tipo: "error" };
  } else {
    bloqueDeSesiones = {
      tipo: "ok",
      filas: sesionesSinCompletar(sesiones.value.sesiones, filas, contexto),
      desde: sesiones.value.desde,
      completo: sesiones.value.completo,
      dias: HISTORIAL.diasDeSesiones,
    };
  }
  return {
    tipo: "ok",
    filas,
    contadores: contarHistorial(filas, a.ahora),
    proximas: proximasEnTerminar(filas, a.ahora),
    completo: subs.value.completo,
    generadoEn: a.ahora,
    sesiones: bloqueDeSesiones,
    csv: historialACsv(filas),
  };
}
