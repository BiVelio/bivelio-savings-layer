import type { TarifaDePlan } from "./planes";

/**
 * LA OFERTA BLACK FRIDAY DE SAVINGS — su fuente única.
 *
 * Decisión del dueño (29-11-2026, para el lanzamiento en Peerlist del 30-11):
 *
 *   · Un 85 % de descuento en Pro y en Team, también en el asiento adicional de
 *     Team. Measure (gratis) y Enterprise no cambian.
 *   · Pago mensual: las 6 primeras facturas. Pago anual: la primera factura,
 *     la del primer año. Después, el precio normal.
 *   · En Stripe es UN cupón: `percent_off` 85, `duration: "repeating"`,
 *     `duration_in_months` 6. A una suscripción anual eso le cubre su primera
 *     factura entera (la siguiente llega a los 12 meses, ya sin cupón).
 *   · Se contrata con la oferta hasta el 31-12-2026 a las 23:59:59 de
 *     Europe/Madrid, que es 22:59:59 UTC. Desde el segundo siguiente la web
 *     vuelve sola a los precios normales y el checkout deja de aplicar el
 *     código. Quien ya se suscribió conserva lo que le quede de sus 6 meses o
 *     de su primer año: el cupón va en SU suscripción.
 *
 * SE ENCIENDE con STRIPE_PROMO_BLACK_FRIDAY (el id `promo_…` del código
 * promocional del cupón, en Vercel) y SE APAGA sola al pasar la fecha, o antes
 * si se borra la variable. Sin la variable, todo es exactamente como antes.
 *
 * El porcentaje vive aquí para PINTAR la oferta; lo que se cobra lo decide el
 * cupón de Stripe. Si un día no coinciden, la web miente: por eso la descripción
 * del PR pide crear el cupón con este mismo porcentaje y esta misma duración.
 */
export const OFERTA_BLACK_FRIDAY = {
  /** Lo que se apunta en la metadata de la sesión y de la suscripción. */
  id: "black_friday_2026",
  /** `percent_off` del cupón. */
  porcentaje: 85,
  /** `duration_in_months` del cupón: las facturas mensuales que cubre. */
  mesesEnMensual: 6,
  /** El último segundo en que se puede contratar con la oferta: 31-12-2026, 23:59:59 en Madrid. */
  ultimoSegundoUtc: "2026-12-31T22:59:59Z",
  /** La zona en la que se anuncia el plazo. */
  zonaHoraria: "Europe/Madrid",
  /** La variable de entorno con el código promocional. */
  variable: "STRIPE_PROMO_BLACK_FRIDAY",
} as const;

/** El descuento como fracción (0,85), para formatearlo como porcentaje del idioma. */
export const FRACCION_DE_DESCUENTO: number = OFERTA_BLACK_FRIDAY.porcentaje / 100;

/**
 * El primer instante SIN oferta (exclusivo): el segundo 23:59:59 de Madrid
 * entra entero en el plazo anunciado, así que la oferta acaba al empezar el
 * siguiente — 23:00:00.000 UTC del 31-12-2026.
 */
export const FIN_DE_LA_OFERTA: number = Date.parse(OFERTA_BLACK_FRIDAY.ultimoSegundoUtc) + 1000;

/** Un id de código promocional de Stripe; cualquier otra cosa no enciende nada. */
const FORMA_DE_PROMOCION = /^promo_[A-Za-z0-9]+$/;

type Entorno = Record<string, string | undefined>;

let avisado = false;

/**
 * El id `promo_…` de STRIPE_PROMO_BLACK_FRIDAY, o `null` si no está o no tiene
 * forma de id. Se lee en CADA llamada (no al cargar el módulo) para que la
 * variable y la fecha se decidan juntas.
 */
export function codigoDeLaOferta(entorno: Entorno = process.env): string | null {
  const crudo = (entorno[OFERTA_BLACK_FRIDAY.variable] ?? "").trim();
  if (!crudo) return null;
  if (FORMA_DE_PROMOCION.test(crudo)) return crudo;
  if (!avisado) {
    avisado = true;
    // Sin el valor: es un id público, pero un log no es sitio para repetirlo.
    console.warn(`[bvsala] ${OFERTA_BLACK_FRIDAY.variable} no tiene forma de id «promo_…»: la oferta queda APAGADA.`);
  }
  return null;
}

const instante = (ahora: number | Date) => (typeof ahora === "number" ? ahora : ahora.getTime());

/** ¿Está la oferta en plazo en el instante `ahora`? Solo la fecha (para los guiones del navegador y las pruebas). */
export function dentroDelPlazo(ahora: number | Date): boolean {
  const t = instante(ahora);
  // Un reloj roto (NaN) no debe dejar la web anunciando una oferta.
  return !Number.isNaN(t) && t < FIN_DE_LA_OFERTA;
}

/** ¿Se vende con la oferta en el instante `ahora`? Variable presente Y dentro de plazo. */
export function ofertaActiva(ahora: number | Date = Date.now(), entorno: Entorno = process.env): boolean {
  return codigoDeLaOferta(entorno) !== null && dentroDelPlazo(ahora);
}

/** El código promocional que el checkout tiene que aplicar en `ahora`, o `null` si no toca. */
export function promocionDeLaOferta(ahora: number | Date = Date.now(), entorno: Entorno = process.env): string | null {
  return dentroDelPlazo(ahora) ? codigoDeLaOferta(entorno) : null;
}

/** Lo que hace falta de un código promocional de Stripe para reconocer el de la oferta. */
export interface PromocionVista {
  id: string;
  metadata?: Record<string, string> | null;
}
/** Lo que hace falta de un cupón de Stripe para compararlo con la oferta. */
export interface CuponVisto {
  percent_off?: number | null;
  duration?: string | null;
  duration_in_months?: number | null;
  metadata?: Record<string, string> | null;
}

/**
 * ¿Es este el código de la oferta? Por su id (STRIPE_PROMO_BLACK_FRIDAY) o por
 * la marca `oferta=black_friday_2026` en la metadata del código o de su cupón.
 * La marca se comprueba aunque alguien borre la variable: sin ella, pasado el
 * plazo, un `?codigo=` con el código legible de la oferta (el que circula desde
 * el lanzamiento) seguiría valiendo, porque su cupón cubre los productos nuevos.
 */
export function esLaPromocionDeLaOferta(
  promocion: PromocionVista,
  cupon: CuponVisto | null,
  entorno: Entorno = process.env,
): boolean {
  if (promocion.id === codigoDeLaOferta(entorno)) return true;
  return promocion.metadata?.oferta === OFERTA_BLACK_FRIDAY.id || cupon?.metadata?.oferta === OFERTA_BLACK_FRIDAY.id;
}

/**
 * ¿Gana el código PROPIO del comprador a la oferta? No se acumulan (Stripe aplica
 * un solo descuento), así que hay que elegir uno, y la oferta no puede dejar
 * peor a quien ya tenía algo mejor pactado:
 *
 *   · un código PERSONAL (restringido a ese cliente de Stripe) es un trato hecho
 *     a mano para él: gana siempre;
 *   · un código general gana si descuenta AL MENOS el mismo porcentaje durante AL
 *     MENOS el mismo tiempo: «para siempre», o «repeating» de 6 meses o más. El
 *     de los probadores (100 %, «para siempre») gana; uno del 100 % de un solo
 *     mes, no (es una factura frente a seis).
 *
 * Todo lo demás —un código peor, uno de importe fijo, uno que no existe— deja la
 * oferta. Lo dicen /pricing#oferta y el panel.
 */
export function codigoPropioGanaALaOferta(cupon: CuponVisto | null, personal: boolean): boolean {
  if (personal) return true;
  if (!cupon || cupon.percent_off == null || cupon.percent_off < OFERTA_BLACK_FRIDAY.porcentaje) return false;
  if (cupon.duration === "forever") return true;
  return cupon.duration === "repeating" && (cupon.duration_in_months ?? 0) >= OFERTA_BLACK_FRIDAY.mesesEnMensual;
}

/** Lo que hace falta de una suscripción de Stripe para decidir el portal. */
export interface SuscripcionVista {
  status: string;
  start_date?: number | null;
  metadata?: Record<string, string> | null;
  items?: { data: { price?: { recurring?: { interval?: string | null } | null } | null }[] } | null;
}

const ESTADOS_TERMINADOS: ReadonlySet<string> = new Set(["canceled", "incomplete_expired"]);

/** `ms` más `meses` meses de calendario, en UTC (como cuenta Stripe la duración de un cupón). */
function sumarMeses(ms: number, meses: number): number {
  const d = new Date(ms);
  d.setUTCMonth(d.getUTCMonth() + meses);
  return d.getTime();
}

/**
 * ¿Hay que abrirle a esta suscripción el portal SIN cambio de precio?
 *
 * El cupón cuenta TIEMPO (6 meses desde el alta), no facturas, y el portal
 * factura en el acto (`always_invoice`). Así que un cliente mensual con la
 * oferta que pasa a anual dentro de sus 6 meses se llevaría el −85 % sobre un
 * año entero, y uno anual que pasa a mensual se llevaría un crédito calculado
 * sobre un año que pagó rebajado. Ninguna de las dos cosas es lo publicado ni
 * lo decidido.
 *
 * Mientras dure lo rebajado —6 meses desde el alta en mensual; el primer año
 * entero en anual, que es lo que cubrió su primera factura—, más un día de
 * margen, la suscripción con la oferta (`metadata.oferta`) solo puede cambiar
 * de asientos en el portal. Sin `start_date` se restringe: lo prudente.
 */
export function portalSinCambioDePrecio(sub: SuscripcionVista, ahora: number | Date = Date.now()): boolean {
  if (sub.metadata?.oferta !== OFERTA_BLACK_FRIDAY.id) return false;
  if (ESTADOS_TERMINADOS.has(sub.status)) return false;
  if (sub.start_date == null) return true;
  const anual = sub.items?.data.some((it) => it.price?.recurring?.interval === "year") ?? false;
  const hasta = sumarMeses(sub.start_date * 1000, anual ? 12 : OFERTA_BLACK_FRIDAY.mesesEnMensual) + 24 * 3600 * 1000;
  return instante(ahora) < hasta;
}

/**
 * Un importe (en céntimos) con el descuento de la oferta, redondeado al
 * céntimo como lo redondea Stripe. Los de hoy son exactos: 1.500 → 225,
 * 15.000 → 2.250, 12.900 → 1.935, 129.000 → 19.350, 1.200 → 180, 12.000 → 1.800.
 */
export function importeConOferta(centimos: number): number {
  return Math.round((centimos * (100 - OFERTA_BLACK_FRIDAY.porcentaje)) / 100);
}

/** La tarifa de un plan con la oferta: la cuota fija y el asiento, rebajados; los asientos incluidos, igual. */
export function tarifaConOferta(tarifa: TarifaDePlan): TarifaDePlan {
  return {
    ...tarifa,
    fijaCentimos: importeConOferta(tarifa.fijaCentimos),
    asientoCentimos: importeConOferta(tarifa.asientoCentimos),
  };
}

/**
 * EL FIN DE LA OFERTA EN EL NAVEGADOR. La portada, /pricing y el alta son
 * estáticas con ISR de una hora: sin esto, una página generada a las 23:30 del
 * 31-12 seguiría anunciando la oferta hasta pasada la medianoche, mientras el
 * checkout ya cobra el precio normal.
 *
 * Mismo patrón que la franja del lanzamiento (app/components/franja-lanzamiento.ts):
 * un guion en línea, antes del primer pintado, que con el reloj del navegador
 * ya pasado el fin adopta una hoja que esconde lo que es solo de la oferta
 * (`.bf-oferta`) y enseña su gemelo con el precio normal (`.bf-normal`, un
 * envoltorio que por defecto no se ve: ver globals.css). Sin tocar el DOM, así
 * que no rompe la hidratación.
 */
export const CLASE_SOLO_OFERTA = "bf-oferta";
export const CLASE_SIN_OFERTA = "bf-normal";
/** La hoja del fin: esconde lo de la oferta y enseña su gemelo con el precio normal. */
export const HOJA_FIN_DE_OFERTA = `.${CLASE_SOLO_OFERTA}{display:none!important}.${CLASE_SIN_OFERTA}{display:contents!important}`;
/** Dónde apunta la página que ya adoptó la hoja (el guion o el componente), para no adoptarla dos veces. */
export const CLAVE_FIN_DE_OFERTA = "__bfFinDeOferta";

export function guionFinDeOferta(): string {
  return (
    `try{if(Date.now()>=${FIN_DE_LA_OFERTA}&&!window.${CLAVE_FIN_DE_OFERTA}){var s=new CSSStyleSheet();s.replaceSync(${JSON.stringify(HOJA_FIN_DE_OFERTA)});` +
    `document.adoptedStyleSheets=document.adoptedStyleSheets.concat(s);window.${CLAVE_FIN_DE_OFERTA}=1}}catch(e){}`
  );
}

/**
 * EL FIN EN EL CLIENTE, además del guion. El guion en línea solo corre cuando el
 * HTML se carga entero: React no ejecuta un `<script>` que inserta él, así que
 * en una navegación con `<Link>` hacia una carga RSC de antes del fin, o en una
 * pestaña abierta a caballo de la hora, la oferta se seguiría viendo. Esto lo
 * monta la barra de navegación (todas las páginas públicas): al montar adopta
 * la hoja si ya pasó el fin y, si no, programa un temporizador hasta el fin.
 *
 * `setTimeout` desborda por encima de 2^31-1 ms (unos 24,8 días) y dispara EN
 * EL ACTO: con más espera que eso se programa el tope y se vuelve a mirar.
 */
export const ESPERA_MAXIMA_MS = 2 ** 31 - 1;

export interface RelojDelFin {
  ahora: () => number;
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (id: unknown) => void;
}

export function programarFinDeOferta(aplicar: () => void, reloj: RelojDelFin): { reevaluar: () => void; cancelar: () => void } {
  let id: unknown;
  let hecho = false;
  const reevaluar = () => {
    if (hecho) return;
    if (id !== undefined) reloj.clearTimeout(id);
    id = undefined;
    const ahora = reloj.ahora();
    if (Number.isNaN(ahora) || ahora >= FIN_DE_LA_OFERTA) {
      hecho = true;
      aplicar();
      return;
    }
    id = reloj.setTimeout(reevaluar, Math.min(FIN_DE_LA_OFERTA - ahora, ESPERA_MAXIMA_MS));
  };
  reevaluar();
  return {
    reevaluar,
    cancelar: () => {
      hecho = true;
      if (id !== undefined) reloj.clearTimeout(id);
      id = undefined;
    },
  };
}

/** Adopta la hoja del fin, una sola vez por documento (la haya puesto o no el guion). */
export function adoptarHojaDelFin(
  doc: { adoptedStyleSheets: CSSStyleSheet[] } = document,
  win: Record<string, unknown> = window as unknown as Record<string, unknown>,
  crearHoja: () => CSSStyleSheet = () => new CSSStyleSheet(),
): void {
  if (win[CLAVE_FIN_DE_OFERTA]) return;
  try {
    const hoja = crearHoja();
    hoja.replaceSync(HOJA_FIN_DE_OFERTA);
    doc.adoptedStyleSheets = [...doc.adoptedStyleSheets, hoja];
    win[CLAVE_FIN_DE_OFERTA] = 1;
  } catch {
    /* sin hojas construidas (navegadores de antes de 2023): el panel y el pago ya cobran el precio normal */
  }
}
