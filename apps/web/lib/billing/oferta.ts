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

export function guionFinDeOferta(): string {
  const hoja = `.${CLASE_SOLO_OFERTA}{display:none!important}.${CLASE_SIN_OFERTA}{display:contents!important}`;
  return (
    `try{if(Date.now()>=${FIN_DE_LA_OFERTA}){var s=new CSSStyleSheet();s.replaceSync(${JSON.stringify(hoja)});` +
    `document.adoptedStyleSheets=document.adoptedStyleSheets.concat(s)}}catch(e){}`
  );
}
