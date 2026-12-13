import { createHash, timingSafeEqual } from "node:crypto";

import type Stripe from "stripe";

import { locales } from "@/i18n/config";
import { calcularCuota, tarifaDeEquipoDesdeTramos, tarifaPorAsiento, type TarifaDePlan, type TramoDeStripe } from "@/lib/billing/planes";
import { idsDePreciosAnteriores, unirIds } from "@/lib/billing/precios-anteriores";
import { STARTUPS, esCorreoValido, normalizarCorreo } from "@/lib/billing/startups";
import { alAcabarLaPrueba } from "@/lib/billing/startups-historial";
import { componerAvisoDeRenovacion } from "@/lib/correo/aviso-renovacion";
import type { CorreoCompuesto, Idioma, ResultadoEnvio } from "@/lib/correo/invitacion";
import { IDIOMA_DEL_CORREO } from "@/lib/correo/startups";
import { formatearPrecio } from "@/lib/format/precio";
import { HOST_APP } from "@/lib/hosts/reglas";

/**
 * LOS AVISOS DE LA RENOVACIÓN DEL AÑO GRATIS (UnTwice for Startups).
 *
 * La app ya los promete («te lo recordaremos 30 y 7 días antes»: la página de
 * Cuenta, la tarjeta del plan y el correo de la consola). Esto es el envío: un
 * cron DIARIO (GET /api/startups/avisos, Vercel Cron a las 09:00 UTC) que
 *
 *   1. lee de Stripe, SOLO LECTURA, las suscripciones del programa en prueba:
 *      `subscriptions.search({ query: "metadata['programa']:'startups' AND
 *      status:'trialing'", expand: ["data.customer"] })`, todas las páginas;
 *   2. se queda con las que acaban justo a 30 o a 7 días de calendario UTC
 *      (`ventanaDelAviso`) y que SE VAN A COBRAR (`alAcabarLaPrueba`, la misma
 *      lectura que el histórico): sin cancelar (ni `cancel_at_period_end` ni un
 *      `cancel_at` en o antes del final), con tarjeta y con un correo. Sin
 *      tarjeta, depende de `trial_settings`: con `missing_payment_method`
 *      `cancel` (lo que pone el checkout del vale) o `pause` no se cobra nada y
 *      no hay de qué avisar; con cualquier otra cosa (un alta manual sin
 *      «Cancel immediately») Stripe EMITIRÁ la factura del año: sin aviso (el
 *      correo dice «se cobra en tu tarjeta») y con una alerta crítica;
 *   3. vuelve a leer EN VIVO cada una de esas (pocas al día):
 *      `subscriptions.retrieve`, porque la búsqueda de Stripe va con retraso y
 *      una baja de última hora no puede recibir «se renueva»;
 *   4. manda a cada una UN correo (lib/correo/aviso-renovacion.ts), SIEMPRE EN
 *      INGLÉS (decisión del CEO del 12-12-2026: «la carta hazla en inglés
 *      TODO»; la fecha y el importe, también), con la fecha y lo que se
 *      cobrará, leído del Price DE ESA suscripción (no de la tarifa publicada:
 *      renueva con el suyo). Su idioma solo va en el ENLACE del botón
 *      (`/<l>/dashboard/account`, para que la app se abra en el suyo):
 *      `metadata.idioma`, que guarda el checkout del vale al activar; si no
 *      está, el primero de `preferred_locales` del cliente que sea de la app;
 *      si no, inglés.
 *
 * IDEMPOTENTE SIN ESCRIBIR NADA EN STRIPE. Dos piezas:
 *   · la ventana es un DÍA de calendario UTC exacto (30 o 7 días antes del día
 *     del final): mañana esa suscripción ya no está en la ventana, así que un
 *     día no puede repetir el aviso del anterior;
 *   · dentro del día, cada correo lleva la cabecera `Idempotency-Key` de Resend
 *     (`claveDelAviso`: suscripción + ventana + final). Resend guarda la clave
 *     24 h: un reintento del mismo día (la función cortada, un fallo de red, el
 *     cron lanzado a mano otra vez) NO manda un segundo correo. Con la misma
 *     clave y otro cuerpo Resend responde 409: se cuenta como ya enviado.
 * El precio de no escribir: si el cron no corre en TODO el día de la ventana,
 * ese aviso se pierde (queda el otro). Por eso cada fallo es una alerta
 * crítica y el arreglo es relanzarlo ese mismo día. Guardar «aviso enviado» en
 * la metadata de la suscripción lo evitaría, pero es escribir en Stripe: hace
 * falta el OK del CEO, y no está.
 *
 * APAGADO POR DEFECTO. Sin BVSALA_STARTUPS_AVISOS=1 la ruta responde 404 a todo
 * y no se lee nada. No depende de BVSALA_STARTUPS: apagar el programa no
 * termina los años gratis ya activos, y sus avisos tienen que seguir saliendo.
 *
 * NUNCA SE REGISTRA UN CORREO: el resumen lleva solo recuentos, y las alertas,
 * ids de suscripción y motivos. Lo que SE COBRARÁ SIN EL AVISO prometido (sin
 * correo, sin cliente, se facturará sin tarjeta) va en `sinAviso`: alerta
 * crítica para que soporte escriba a la empresa.
 *
 * QUÉ ES DEL PROGRAMA. La cuenta de Stripe es compartida: además de
 * `metadata.programa = startups`, la línea tiene que ser un Price de Team
 * anual (`preciosDeTeamAnual`: STRIPE_PRICE_ID_TEAM_YEARLY y los anteriores de
 * Equipo) y `metadata.plan`, si está, «equipo». Si no, `precio_inesperado`.
 *
 * Todo es puro salvo `leerSuscripcionesEnPrueba` y `ejecutarAvisos`, que
 * reciben Stripe y el envío ya hechos (en las pruebas, falsos).
 */

export const AVISOS = {
  /** El interruptor: solo «1» lo enciende. */
  interruptor: "BVSALA_STARTUPS_AVISOS",
  /** El secreto del cron: el que Vercel Cron manda como `Authorization: Bearer …`. */
  secreto: "CRON_SECRET",
  /** La ruta y el horario del cron en vercel.json (OK del CEO del 12-12-2026; el interruptor sigue siendo la puerta). */
  ruta: "/api/startups/avisos",
  horario: "0 9 * * *",
  /** Las suscripciones del programa en su año gratis. Stripe Search no filtra por `trial_end`. */
  consulta: `metadata['programa']:'${STARTUPS.programa}' AND status:'trialing'`,
  /** El cliente: su correo, su idioma y su tarjeta predeterminada. */
  expandir: ["data.customer"],
  porPagina: 100,
  /** El tope de suscripciones que se leen (20 páginas). Más allá, alerta: podría faltar un aviso. */
  maxSuscripciones: 2000,
  /** Los días antes del final en que se avisa: los de la app (30 y 7). */
  ventanas: STARTUPS.diasDeAviso,
  /** Pausa entre dos correos: Resend admite 2 por segundo por defecto. */
  pausaEntreEnviosMs: 600,
  /** Corte de cada petición a Stripe, y reintentos de red. */
  tiempoMaximoMs: 10_000,
  reintentos: 1,
  /**
   * Lo que puede durar la pasada, contado desde que EMPIEZA la petición
   * (lectura de Stripe incluida): lo que no salga a tiempo queda pendiente
   * para el reintento del mismo día. Se mira antes de releer y otra vez antes
   * de mandar, así que tras el plazo cabe como mucho una relectura y un Price
   * (10 s + 1 reintento cada uno, ~42 s) o un envío (8 s), y luego las alertas
   * de la ruta (hasta 3, de 8 + 5 s cada una): 210 + 42 + 39 < 300
   * (`maxDuration`).
   */
  plazoDeEnvioMs: 210_000,
  /** El idioma del ENLACE si no se sabe otro (el correo va siempre en inglés). */
  idiomaPorDefecto: "en" as Idioma,
  /** Lo que se cuenta de las alertas (ids, nunca correos). */
  maxIdsEnLaAlerta: 20,
} as const;

type Entorno = Record<string, string | undefined>;

const DIA_S = 24 * 3600;
const DIA_MS = DIA_S * 1000;

// ── La puerta ────────────────────────────────────────────────────────────────

/** ¿Están encendidos los avisos? Solo con BVSALA_STARTUPS_AVISOS=1 exactamente. */
export function avisosEncendidos(entorno: Entorno = process.env): boolean {
  return (entorno[AVISOS.interruptor] ?? "").trim() === "1";
}

/** ¿Hay secreto del cron? (Por existencia: su valor no sale de aquí.) */
export function haySecretoDelCron(entorno: Entorno = process.env): boolean {
  return (entorno[AVISOS.secreto] ?? "").trim().length > 0;
}

/**
 * ¿Trae la petición `Authorization: Bearer <CRON_SECRET>`? En tiempo constante:
 * se comparan las huellas SHA-256 (`timingSafeEqual` exige la misma longitud, y
 * comparar las cadenas tal cual filtraría la del secreto). Sin secreto, nadie.
 */
export function cronAutorizado(cabecera: string | null | undefined, entorno: Entorno = process.env): boolean {
  const secreto = (entorno[AVISOS.secreto] ?? "").trim();
  if (!secreto) return false;
  const valor = cabecera ?? "";
  const presentado = valor.startsWith("Bearer ") ? valor.slice(7).trim() : "";
  if (!presentado) return false;
  return timingSafeEqual(createHash("sha256").update(presentado).digest(), createHash("sha256").update(secreto).digest());
}

// ── La ventana ───────────────────────────────────────────────────────────────

/**
 * Días de calendario UTC desde hoy hasta el día de `finS` (unix, s): 0 si es
 * hoy, 1 mañana, negativo si ya pasó. El tiempo unix no cuenta segundos
 * intercalares, así que dividir por 86 400 da el día UTC exacto, con años
 * bisiestos y finales de mes incluidos. El año gratis acaba a las 23:59:59 UTC
 * de su día (`finDelAnoGratis`): a cualquier hora del día de la ventana, la
 * cuenta da lo mismo.
 */
export function diasDeCalendarioHasta(finS: number, ahoraMs: number): number {
  return Math.floor(finS / DIA_S) - Math.floor(ahoraMs / DIA_MS);
}

/** La ventana de hoy (30 o 7), o `null` si hoy no toca avisar de este final. */
export function ventanaDelAviso(finS: number, ahoraMs: number): number | null {
  const dias = diasDeCalendarioHasta(finS, ahoraMs);
  return (AVISOS.ventanas as readonly number[]).includes(dias) ? dias : null;
}

/**
 * La clave de idempotencia del correo (cabecera `Idempotency-Key` de Resend):
 * la suscripción, la ventana y el final. La misma en todos los reintentos del
 * día; otra si cambia la ventana o si soporte mueve el final (entonces el aviso
 * nuevo, con la fecha nueva, sí tiene que salir).
 */
export function claveDelAviso(suscripcion: string, ventana: number, finS: number): string {
  return `bvsala-startups-aviso-v1-${suscripcion}-d${ventana}-${finS}`;
}

// ── El idioma ────────────────────────────────────────────────────────────────

function idiomaDeLaApp(valor: unknown): Idioma | null {
  if (typeof valor !== "string") return null;
  const base = valor.trim().toLowerCase().split(/[-_]/)[0] ?? "";
  return (locales as readonly string[]).includes(base) ? (base as Idioma) : null;
}

/**
 * El idioma del ENLACE del aviso (`/<l>/dashboard/account`; el correo va
 * siempre en inglés): el de la activación (`metadata.idioma`, lo guarda el
 * checkout del vale), si no el primero de `preferred_locales` del cliente que
 * sea de la app («pt-BR» → «pt»), y si no, inglés.
 */
export function idiomaDelAviso(
  metadata: Record<string, string> | null | undefined,
  preferidos: readonly string[] | null | undefined,
): Idioma {
  const deLaActivacion = idiomaDeLaApp(metadata?.idioma);
  if (deLaActivacion) return deLaActivacion;
  for (const p of preferidos ?? []) {
    const i = idiomaDeLaApp(p);
    if (i) return i;
  }
  return AVISOS.idiomaPorDefecto;
}

// ── La decisión ──────────────────────────────────────────────────────────────

export type MotivoParaSaltar =
  /** No lleva `metadata.programa = startups` (la búsqueda ya filtra: es una red). */
  | "no_es_del_programa"
  /** No está en prueba (ídem). */
  | "no_esta_en_prueba"
  /** Sin `trial_end`. */
  | "sin_fecha"
  /** Hoy no toca: no acaba a 30 ni a 7 días. */
  | "fuera_de_ventana"
  /** Cancelada: `cancel_at_period_end`, o `cancel_at` en o antes del final. No se cobrará nada. */
  | "cancelada"
  /** El cliente no está expandido o se borró en Stripe. No se sabe si se cobrará: alerta crítica (`sinAviso`). */
  | "sin_cliente"
  /**
   * Sin tarjeta, y Stripe NO cobrará nada al acabar: `missing_payment_method`
   * `cancel` (la del checkout del vale: la cancela sola) o `pause`. No hay de
   * qué avisar.
   */
  | "sin_tarjeta"
  /**
   * Sin tarjeta y SIN la cancelación automática (`missing_payment_method`
   * `create_invoice`, o sin `trial_settings`, que en Stripe es lo mismo: p. ej.,
   * un alta manual sin «Cancel immediately»). Stripe emitirá la factura del año
   * y, sin pago, acabará en impago. El correo dice «se cobra en tu tarjeta»:
   * sería falso. Sin aviso y con alerta crítica (`sinAviso`): soporte escribe
   * a la empresa.
   */
  | "se_facturara_sin_tarjeta"
  /** Sin un correo con forma de correo, y SÍ se le cobrará: alerta crítica (`sinAviso`). */
  | "sin_correo"
  /**
   * No es UNA línea anual de un Price de Team anual (`preciosDeTeamAnual`), la
   * metadata dice otro `plan`, o lleva un descuento o un impuesto que
   * cambiaría lo que se cobra: el importe del correo no sería el de verdad (y
   * no se inventan cifras), o ni siquiera es del programa (la cuenta de Stripe
   * es compartida). Sin aviso y con una alerta, para mirarlo a mano.
   */
  | "precio_inesperado";

/**
 * Los motivos con los que la suscripción SE COBRARÁ (o facturará) sin el aviso
 * prometido: van a `sinAviso` y a una alerta crítica, para que soporte escriba
 * a la empresa. Relanzar el cron no lo arregla. (`precio_inesperado` tiene su
 * propia alerta: `raras`.)
 */
export const MOTIVOS_SIN_AVISO: readonly MotivoParaSaltar[] = ["sin_cliente", "sin_correo", "se_facturara_sin_tarjeta"];

export type DecisionDelAviso =
  | { tipo: "saltar"; motivo: MotivoParaSaltar }
  | {
      tipo: "avisar";
      ventana: number;
      /** `trial_end` (unix, s). */
      finS: number;
      /** El idioma del ENLACE (`idiomaDelAviso`); el correo va en inglés. */
      idioma: Idioma;
      /** El correo del cliente, normalizado. NUNCA a un registro. */
      destinatario: string;
      precio: Stripe.Price;
      asientos: number;
    };

/**
 * Los Prices de Team ANUAL: el del despliegue (STRIPE_PRICE_ID_TEAM_YEARLY,
 * leído en cada llamada) y los anteriores de Equipo
 * (lib/billing/precios-anteriores.ts, sin período: el filtro «anual» de
 * `decidirAviso` hace el resto). Los ids no son secretos. Sin la variable,
 * solo los anteriores: cada suscripción nueva saldría como
 * `precio_inesperado`, con su alerta (nunca un correo con otro producto).
 */
export function preciosDeTeamAnual(entorno: Entorno = process.env): ReadonlySet<string> {
  return new Set(unirIds([(entorno.STRIPE_PRICE_ID_TEAM_YEARLY ?? "").trim()], idsDePreciosAnteriores("equipo")));
}

const lleno = (x: unknown) => (Array.isArray(x) ? x.length > 0 : Boolean(x));

/**
 * ¿Hay algo que haga que Stripe cobre OTRA cifra que la del Price por los
 * asientos? Un descuento (de la suscripción, de la línea o del cliente) o un
 * impuesto (automático o con tipos fijos). El programa no pone ninguno
 * (`parametrosDeLaSesion`), así que hoy es una red: si soporte añadiera uno,
 * el correo diría un importe falso. La consola la usa igual para no pintar un
 * importe de renovación que no es el que se cobrará (lib/startups/renovacion.ts).
 */
export function importeAlterado(sub: Stripe.Subscription, linea: Stripe.SubscriptionItem, cliente: Stripe.Customer): boolean {
  const legado = (o: object) => (o as { discount?: unknown }).discount;
  return (
    lleno(sub.discounts) ||
    lleno(legado(sub)) ||
    lleno(linea.discounts) ||
    lleno(legado(cliente)) ||
    sub.automatic_tax?.enabled === true ||
    lleno(sub.default_tax_rates) ||
    lleno(linea.tax_rates)
  );
}

/** ¿Se cancelará en o antes del final del año gratis? Entonces no se cobra nada y no hay nada de qué avisar. */
export function canceladaAntesDeRenovar(sub: Pick<Stripe.Subscription, "cancel_at_period_end" | "cancel_at">, finS: number): boolean {
  return sub.cancel_at_period_end === true || (typeof sub.cancel_at === "number" && sub.cancel_at <= finS);
}

/**
 * ¿Hay que avisar HOY a esta suscripción? Función PURA (`preciosDeTeam` es
 * parámetro; por defecto, el del entorno). El orden importa solo para el
 * motivo que se cuenta: lo barato primero (la mayoría están fuera de la
 * ventana), y lo que decide si se cobrará antes que lo demás (una sin tarjeta
 * que se cancela sola no es una alerta, la tenga como la tenga).
 */
export function decidirAviso(
  sub: Stripe.Subscription,
  ahoraMs: number,
  preciosDeTeam: ReadonlySet<string> = preciosDeTeamAnual(),
): DecisionDelAviso {
  const saltar = (motivo: MotivoParaSaltar): DecisionDelAviso => ({ tipo: "saltar", motivo });
  if (sub.metadata?.programa !== STARTUPS.programa) return saltar("no_es_del_programa");
  if (sub.status !== "trialing") return saltar("no_esta_en_prueba");
  const finS = sub.trial_end;
  if (typeof finS !== "number" || !Number.isFinite(finS)) return saltar("sin_fecha");
  const ventana = ventanaDelAviso(finS, ahoraMs);
  if (ventana === null) return saltar("fuera_de_ventana");
  if (canceladaAntesDeRenovar(sub, finS)) return saltar("cancelada");
  const c = sub.customer;
  if (c === null || typeof c !== "object" || (c as Stripe.DeletedCustomer).deleted) return saltar("sin_cliente");
  const cliente = c as Stripe.Customer;
  // Lo que hará Stripe al acabar: la MISMA lectura que el histórico del emisor.
  switch (alAcabarLaPrueba(sub)) {
    case "cancel_requested":
      return saltar("cancelada");
    case "auto_cancel":
    case "pause":
      return saltar("sin_tarjeta");
    case "invoice":
      return saltar("se_facturara_sin_tarjeta");
    case "charge":
      break;
  }
  const destinatario = normalizarCorreo(cliente.email);
  if (!esCorreoValido(destinatario)) return saltar("sin_correo");
  const lineas = sub.items?.data ?? [];
  if (lineas.length !== 1) return saltar("precio_inesperado");
  const linea = lineas[0]!;
  const precio = linea.price;
  const anual = precio?.recurring?.interval === "year" && (precio.recurring.interval_count ?? 1) === 1;
  const asientos = linea.quantity;
  if (!precio || !anual || typeof asientos !== "number" || !Number.isSafeInteger(asientos) || asientos < 1) {
    return saltar("precio_inesperado");
  }
  // La cuenta de Stripe es compartida: la metadata sola no basta para decir «UnTwice Cloud Team» en el correo.
  if (!preciosDeTeam.has(precio.id)) return saltar("precio_inesperado");
  const plan = sub.metadata?.plan;
  if (plan !== undefined && plan !== "equipo") return saltar("precio_inesperado");
  if (importeAlterado(sub, linea, cliente)) return saltar("precio_inesperado");
  return {
    tipo: "avisar",
    ventana,
    finS,
    idioma: idiomaDelAviso(sub.metadata, cliente.preferred_locales),
    destinatario,
    precio,
    asientos,
  };
}

// ── El importe y el enlace ───────────────────────────────────────────────────

/**
 * La tarifa del Price de la suscripción: escalonado «graduated» (Team: cuota
 * fija por los incluidos + cada asiento extra, `tarifaDeEquipoDesdeTramos`) o
 * por unidad sin transformar la cantidad. `null` si no se puede leer con
 * seguridad («volume», `transform_quantity`, tramos de otra forma): entonces NO
 * se manda un importe inventado (el aviso falla y alerta).
 */
export function tarifaDelPrecio(
  precio: Pick<Stripe.Price, "billing_scheme" | "tiers" | "tiers_mode" | "unit_amount" | "currency" | "transform_quantity">,
): TarifaDePlan | null {
  if (!precio.currency) return null;
  if (precio.billing_scheme === "tiered") {
    if (precio.tiers_mode !== "graduated") return null;
    return tarifaDeEquipoDesdeTramos(precio.tiers as TramoDeStripe[] | undefined, precio.currency);
  }
  if (precio.transform_quantity) return null;
  if (typeof precio.unit_amount === "number") return tarifaPorAsiento({ amount: precio.unit_amount, currency: precio.currency });
  return null;
}

/** Lo que se cobrará al renovar, formateado en inglés, el idioma del correo. */
export function importeDeLaRenovacion(tarifa: TarifaDePlan, asientos: number): string {
  const cuota = calcularCuota(tarifa, asientos);
  return formatearPrecio(IDIOMA_DEL_CORREO, { amount: cuota.totalCentimos, currency: cuota.currency });
}

/**
 * El día del final, en inglés (el idioma del correo) y en UTC (el año gratis
 * acaba a las 23:59:59 UTC): el mismo día que la tarjeta del plan.
 */
export function fechaDelFinal(finS: number): string {
  return new Intl.DateTimeFormat(IDIOMA_DEL_CORREO, { dateStyle: "long", timeZone: "UTC" }).format(new Date(finS * 1000));
}

/** El botón: la página de Cuenta en app.untwice.com, donde está “Manage plan”, en el idioma de quien lo recibe. */
export function enlaceDeLaCuenta(idioma: Idioma): string {
  return `https://${HOST_APP}/${idioma}/dashboard/account`;
}

// ── Las lecturas de Stripe ───────────────────────────────────────────────────

/** Lo que este módulo usa de Stripe (el cliente de verdad lo cumple; las pruebas pasan uno falso). SOLO LECTURAS. */
export interface StripeDeLosAvisos {
  subscriptions: {
    search(params: Stripe.SubscriptionSearchParams, options?: Stripe.RequestOptions): Promise<Stripe.ApiSearchResult<Stripe.Subscription>>;
    /** La relectura EN VIVO de las que tocan hoy (la búsqueda va con retraso). */
    retrieve(id: string, params?: Stripe.SubscriptionRetrieveParams, options?: Stripe.RequestOptions): Promise<Stripe.Subscription>;
  };
  prices: {
    retrieve(id: string, params?: Stripe.PriceRetrieveParams, options?: Stripe.RequestOptions): Promise<Stripe.Price>;
  };
}

const OPCIONES: Stripe.RequestOptions = { timeout: AVISOS.tiempoMaximoMs, maxNetworkRetries: AVISOS.reintentos };

/** La relectura: la suscripción con su cliente, como la de la búsqueda (`data.customer`). */
export const RELECTURA: Stripe.SubscriptionRetrieveParams = { expand: ["customer"] };

/**
 * Las suscripciones del programa en prueba, todas las páginas hasta `tope`.
 * `completo: false` si Stripe tiene más (o no dice por dónde seguir). Si una
 * página falla, LANZA: no se manda nada a medias.
 */
export async function leerSuscripcionesEnPrueba(
  stripe: StripeDeLosAvisos,
  tope: number = AVISOS.maxSuscripciones,
): Promise<{ subs: Stripe.Subscription[]; completo: boolean }> {
  const subs: Stripe.Subscription[] = [];
  let page: string | undefined;
  const paginas = Math.ceil(tope / AVISOS.porPagina);
  for (let i = 0; i < paginas; i++) {
    const r = await stripe.subscriptions.search(
      { query: AVISOS.consulta, limit: AVISOS.porPagina, expand: [...AVISOS.expandir], ...(page ? { page } : {}) },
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

// ── La pasada ────────────────────────────────────────────────────────────────

export interface DependenciasDeLosAvisos {
  stripe: StripeDeLosAvisos;
  /** `enviarCorreoDeStartups`: Resend con `Idempotency-Key`; NUNCA lanza. */
  enviar: (correo: CorreoCompuesto, destinatario: string, idempotencia: string) => Promise<ResultadoEnvio>;
  /** El reloj de la pasada (ms): decide la ventana. */
  ahora: number;
  /** Ensayo: decide y compone, pero no manda nada. */
  seco?: boolean;
  esperar?: (ms: number) => Promise<void>;
  /** El reloj de pared, para el plazo del envío. */
  reloj?: () => number;
  /**
   * Cuándo empezó la petición, en el reloj de pared (`reloj`): el plazo cuenta
   * desde ahí, lectura de Stripe incluida. Sin él, desde que empieza la pasada
   * (antes de leer).
   */
  inicio?: number;
  plazoDeEnvioMs?: number;
  tope?: number;
  /** Los Prices de Team anual que se aceptan (por defecto, `preciosDeTeamAnual()`). */
  preciosDeTeam?: ReadonlySet<string>;
}

export interface ResumenDeLosAvisos {
  /** El día UTC de la pasada. */
  dia: string;
  ensayo: boolean;
  ventanas: readonly number[];
  revisadas: number;
  /** `false`: Stripe tenía más de `AVISOS.maxSuscripciones` (alerta). */
  completo: boolean;
  /** Las que tocaba avisar hoy, por ventana («30», «7»). */
  enVentana: Record<string, number>;
  enviados: number;
  /** Resend respondió 409 a la clave de idempotencia: ya se había mandado (o se está mandando). */
  yaEnviados: number;
  /** En ensayo, los que se habrían mandado. */
  ensayados: number;
  fallos: number;
  /** Se acabó el plazo antes de mandarlos: los manda el reintento del mismo día. */
  pendientes: number;
  saltadas: Partial<Record<MotivoParaSaltar, number>>;
}

export interface FalloDelAviso {
  suscripcion: string;
  ventana: number;
  motivo: string;
}

export interface ResultadoDeLosAvisos {
  resumen: ResumenDeLosAvisos;
  /** Ids y motivos, para la alerta. Nunca un correo. */
  fallos: FalloDelAviso[];
  /** Las que tocaban y no salieron por el plazo. */
  pendientes: string[];
  /** Los ids de las saltadas por `precio_inesperado` (merecen una mirada humana). */
  raras: string[];
  /**
   * Las que hoy tocaba avisar y SE COBRARÁN (o facturarán) sin el aviso
   * (`MOTIVOS_SIN_AVISO`): ids, ventana y motivo, nunca un correo. Alerta
   * crítica: soporte escribe a la empresa (relanzar no lo arregla).
   */
  sinAviso: FalloDelAviso[];
}

/**
 * UNA PASADA: lee, decide, relee en vivo las que tocan, compone y manda. Lanza
 * solo si la lectura de las suscripciones falla (entonces no se manda nada);
 * un correo (o una relectura) que falla no para a los demás.
 */
export async function ejecutarAvisos(d: DependenciasDeLosAvisos): Promise<ResultadoDeLosAvisos> {
  const esperar = d.esperar ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const reloj = d.reloj ?? Date.now;
  const plazo = d.plazoDeEnvioMs ?? AVISOS.plazoDeEnvioMs;
  // El plazo cuenta desde la petición (o, como muy tarde, desde aquí): la lectura de Stripe también gasta los 300 s.
  const inicio = d.inicio ?? reloj();
  const sinTiempo = () => reloj() - inicio > plazo;
  const preciosDeTeam = d.preciosDeTeam ?? preciosDeTeamAnual();
  const { subs, completo } = await leerSuscripcionesEnPrueba(d.stripe, d.tope);

  const resumen: ResumenDeLosAvisos = {
    dia: new Date(d.ahora).toISOString().slice(0, 10),
    ensayo: Boolean(d.seco),
    ventanas: AVISOS.ventanas,
    revisadas: 0,
    completo,
    enVentana: Object.fromEntries(AVISOS.ventanas.map((v) => [String(v), 0])),
    enviados: 0,
    yaEnviados: 0,
    ensayados: 0,
    fallos: 0,
    pendientes: 0,
    saltadas: {},
  };
  const fallos: FalloDelAviso[] = [];
  const pendientes: string[] = [];
  const raras: string[] = [];
  const sinAviso: FalloDelAviso[] = [];
  const preciosLeidos = new Map<string, Promise<Stripe.Price>>();
  const vistas = new Set<string>();
  let enviadosEnEstaPasada = 0;

  const contarEnVentana = (ventana: number) => {
    resumen.enVentana[String(ventana)] = (resumen.enVentana[String(ventana)] ?? 0) + 1;
  };
  const anotarSalto = (s: Stripe.Subscription, motivo: MotivoParaSaltar) => {
    resumen.saltadas[motivo] = (resumen.saltadas[motivo] ?? 0) + 1;
    if (motivo === "precio_inesperado") raras.push(s.id);
    if (MOTIVOS_SIN_AVISO.includes(motivo)) {
      // Estos motivos llegan después de la ventana: `trial_end` es un número y la ventana, la de hoy.
      const ventana = typeof s.trial_end === "number" ? (ventanaDelAviso(s.trial_end, d.ahora) ?? 0) : 0;
      sinAviso.push({ suscripcion: s.id, ventana, motivo });
    }
  };
  const quedaPendiente = (id: string) => {
    resumen.pendientes++;
    pendientes.push(id);
  };

  for (const sub of subs) {
    // Stripe Search puede devolver la misma en dos páginas si cambia entre una y otra.
    if (vistas.has(sub.id)) continue;
    vistas.add(sub.id);
    resumen.revisadas++;
    const previa = decidirAviso(sub, d.ahora, preciosDeTeam);
    if (previa.tipo === "saltar") {
      anotarSalto(sub, previa.motivo);
      continue;
    }

    if (sinTiempo()) {
      contarEnVentana(previa.ventana);
      quedaPendiente(sub.id);
      continue;
    }

    // La búsqueda de Stripe va con retraso (segundos, más en una incidencia): una baja de hace un
    // momento no puede recibir «se renueva». Se decide otra vez con la suscripción EN VIVO.
    let viva: Stripe.Subscription;
    try {
      viva = await d.stripe.subscriptions.retrieve(sub.id, RELECTURA, OPCIONES);
    } catch {
      contarEnVentana(previa.ventana);
      resumen.fallos++;
      fallos.push({ suscripcion: sub.id, ventana: previa.ventana, motivo: "relectura_fallida" });
      continue;
    }
    const decision = decidirAviso(viva, d.ahora, preciosDeTeam);
    if (decision.tipo === "saltar") {
      anotarSalto(viva, decision.motivo);
      continue;
    }
    contarEnVentana(decision.ventana);

    // El importe, del Price DE ESTA suscripción (con sus tramos: una lectura por Price y pasada).
    let tarifa: TarifaDePlan | null;
    try {
      let precio = decision.precio;
      if (precio.billing_scheme === "tiered" && !precio.tiers) {
        let lectura = preciosLeidos.get(precio.id);
        if (!lectura) {
          lectura = d.stripe.prices.retrieve(precio.id, { expand: ["tiers"] }, OPCIONES);
          preciosLeidos.set(precio.id, lectura);
        }
        precio = await lectura;
      }
      tarifa = tarifaDelPrecio(precio);
    } catch {
      tarifa = null;
    }
    if (!tarifa) {
      resumen.fallos++;
      fallos.push({ suscripcion: sub.id, ventana: decision.ventana, motivo: "precio_ilegible" });
      continue;
    }

    // El correo, en inglés; su idioma, solo en el enlace.
    const correo = componerAvisoDeRenovacion({
      fecha: fechaDelFinal(decision.finS),
      importe: importeDeLaRenovacion(tarifa, decision.asientos),
      asientos: decision.asientos,
      enlace: enlaceDeLaCuenta(decision.idioma),
      avisos: STARTUPS.diasDeAviso,
    });
    if (d.seco) {
      resumen.ensayados++;
      continue;
    }

    // Otra vez el plazo: la relectura y el Price pueden haberse comido el margen (el envío solo empieza a tiempo).
    if (sinTiempo()) {
      quedaPendiente(sub.id);
      continue;
    }
    if (enviadosEnEstaPasada > 0) await esperar(AVISOS.pausaEntreEnviosMs);
    enviadosEnEstaPasada++;
    let r: ResultadoEnvio;
    try {
      r = await d.enviar(correo, decision.destinatario, claveDelAviso(sub.id, decision.ventana, decision.finS));
    } catch (err) {
      // `enviarCorreoDeStartups` no lanza; si otro envío lo hiciera, cuenta como fallo y los demás siguen.
      r = { ok: false, motivo: err instanceof Error ? err.name : "desconocido" };
    }
    if (r.ok) resumen.enviados++;
    else if (r.motivo === "resend_409") resumen.yaEnviados++;
    else {
      resumen.fallos++;
      fallos.push({ suscripcion: sub.id, ventana: decision.ventana, motivo: r.motivo.slice(0, 40) });
    }
  }
  return { resumen, fallos, pendientes, raras, sinAviso };
}

/** La línea del registro de cada pasada: recuentos, sin correos ni ids. */
export function lineaDelResumen(r: ResumenDeLosAvisos): string {
  const saltadas = Object.entries(r.saltadas)
    .map(([k, v]) => `${k}=${v}`)
    .join(",");
  // En el orden de los avisos (30 y luego 7): las claves numéricas de un objeto salen de menor a mayor.
  const ventanas = r.ventanas.map((v) => `${v}d=${r.enVentana[String(v)] ?? 0}`).join(",");
  return (
    `[startups/avisos] dia=${r.dia} ensayo=${r.ensayo} revisadas=${r.revisadas} completo=${r.completo} ` +
    `ventana(${ventanas}) enviados=${r.enviados} ya_enviados=${r.yaEnviados} ensayados=${r.ensayados} ` +
    `fallos=${r.fallos} pendientes=${r.pendientes} saltadas(${saltadas})`
  );
}
