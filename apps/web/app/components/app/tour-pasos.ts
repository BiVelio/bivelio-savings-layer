import { puede } from "@/lib/org/permisos";

/**
 * LAS GUÍAS DEL PANEL, UNA POR PLAN, Y SU MARCA DE «YA VISTA» — la parte pura
 * de `TourGuide`, aparte para poder leerla (y probarla) sin navegador. La
 * geometría (dónde va el marco y dónde el diálogo) vive en `tour-geometria.ts`
 * y lo que dice cada paso, en `tour-textos.ts`.
 *
 * POR QUÉ HAY VARIAS (CEO, 10-12-2026): «tienes que mejorar la propia guía
 * dependiendo del plan que el cliente tenga […] a parte de tener que enseñar
 * más cosas en los planes de pago porque se liberan claramente más opciones».
 * Hasta hoy había UN recorrido de seis pasos para todo el mundo: quien paga Pro
 * veía las mismas seis tarjetas que una cuenta sin licencia. El oficio viene de
 * la guía de Shield (bivelio-privacy-gateway, `tour-pasos.ts`): el plan llega
 * LEÍDO del servidor, cada paso lleva sus destinos en orden de preferencia y la
 * cuenta «Paso n de N» depende del plan y del rol, nunca de lo que haya cargado
 * la página ni del ancho de la ventana.
 *
 * LAS GUÍAS (ver `GUIAS`), en el orden del menú —de arriba abajo—, para que en
 * el móvil la tira avance siempre hacia la derecha:
 *
 *   · Pro y Team → 10 para owner/admin: bienvenida, tu plan (barra superior),
 *     el titular del Resumen, la puesta en marcha, Prueba, Extracto, Equipo,
 *     Máquinas y asientos, gestionar el plan (Cuenta) y «Ver tour». 9 para
 *     `billing` (sin Equipo), 8 para `member` (sin Equipo ni gestión del plan).
 *   · Measure (la licencia gratuita de la nube) → 9 para owner/admin:
 *     bienvenida, titular, la tarjeta de Measure, puesta en marcha, Prueba,
 *     Equipo, Máquinas, tu plan y lo que añade uno de pago (Cuenta) y «Ver
 *     tour». 8 para los demás perfiles.
 *   · Sin plan (ninguna licencia viva) → 7 para owner/admin: bienvenida,
 *     titular, puesta en marcha, Prueba, Equipo, cómo empezar (Cuenta) y «Ver
 *     tour». 6 para los demás.
 *   · Base (el plan NO se pudo leer, o el cobro sigue en curso) → sin nombrar
 *     ningún plan: bienvenida, titular, puesta en marcha, Prueba, Equipo,
 *     Cuenta y «Ver tour».
 *
 * Team se distingue de Pro por el PRECIO de la suscripción
 * (`dashboard/guia-del-tour.ts`): en el panel los dos leen `plan = "pro"`, y lo
 * que cambia es cómo se paga — por eso las dos guías tienen los mismos pasos y
 * cambia el texto de los que hablan de pagar (tu plan, Extracto, Máquinas).
 *
 * LOS DESTINOS son atributos `data-tour` aditivos en componentes que ya
 * existen (la barra superior, el raíl, el titular, la tarjeta de Measure).
 * `tour-pasos.test.ts` comprueba que cada uno existe en el componente que lo
 * pinta: un rediseño que quite uno pone el test en rojo en vez de perder el
 * paso en silencio. Se llaman `data-tour` y NO `data-tg-tour` a propósito: la
 * librería de antes (TourGuideJS, retirada) recogía por su cuenta todo
 * `[data-tg-tour]` del documento.
 */
export type PlanDelTour = "base" | "sinPlan" | "measure" | "pro" | "team";
export const PLANES_DEL_TOUR: readonly PlanDelTour[] = ["base", "sinPlan", "measure", "pro", "team"];

/**
 * CÓMO SE PAGA, dentro de los planes de pago. `pro` y `team` por el precio de
 * su suscripción; `otro` es todo lo demás que paga (Enterprise por contrato,
 * la modalidad histórica con comisión, un precio que este despliegue no
 * reconoce): de esos la guía no afirma cómo se factura, remite al Extracto.
 */
export type ModalidadDePago = "pro" | "team" | "otro";

export type IdDelPaso =
  | "welcome"
  | "plan"
  | "verdict"
  | "medir"
  | "setup"
  | "proof"
  | "extracto"
  | "team"
  | "machines"
  | "billing"
  | "upgrade"
  | "account"
  | "finish";

/** El selector de un ancla. Un solo sitio que escribe la forma. */
export const ancla = (valor: string) => `[data-tour="${valor}"]`;

/** Los destinos de cada paso, en orden de preferencia. Vacío = centrado. */
const DESTINOS: Record<IdDelPaso, readonly string[]> = {
  welcome: [],
  // La organización y la píldora del plan (`.app-ctx`, barra superior). La
  // píldora se ve en todos los anchos (11-12-2026); si el contexto no se
  // viera, «Cuenta», que dice lo mismo. El texto (`wherePill`) nombra solo la
  // píldora y la barra, nunca el nombre de la organización: en estrecho la
  // barra lo cede antes que nada y puede no verse.
  plan: [ancla("plan"), ancla("nav-account")],
  // El titular del Resumen (las dos ramas de `VerdictHero`).
  verdict: [ancla("verdict")],
  // La tarjeta «Licencia Measure · gratis» (`MedirSavingsCard`).
  medir: [ancla("medir")],
  // La tarjeta de puesta en marcha (owner/admin, más de 860 px); si no, la
  // entrada «Primeros pasos», que está siempre.
  setup: [ancla("setup"), ancla("nav-install")],
  proof: [ancla("nav-proof")],
  extracto: [ancla("nav-extracto")],
  // Solo quien puede gestionar miembros tiene la entrada.
  team: [ancla("nav-team")],
  machines: [ancla("nav-maquinas")],
  // Gestionar el plan (pago), empezar o cambiar de plan (gratis) y la cuenta
  // a secas (base): las tres cosas viven en «Cuenta».
  billing: [ancla("nav-account")],
  upgrade: [ancla("nav-account")],
  account: [ancla("nav-account")],
  // El propio botón «Ver tour», en la barra superior.
  finish: [ancla("tour-launch")],
};

/**
 * EL RESPALDO DE UN DESTINO DEL CONTENIDO que existe pero NO CABE con su
 * explicación al lado (una ventana baja, un móvil, el navegador con zoom; ver
 * `cabeElDestino` en `tour-geometria.ts`): la entrada «Resumen» del raíl, que
 * lleva a él. El paso dice entonces DÓNDE está (variante `overview`) en vez de
 * tapar con el diálogo lo que explica. Si el destino no existe, el paso no sale
 * (no se habla de una tarjeta que no está).
 */
const RESPALDOS: Partial<Record<IdDelPaso, string>> = {
  verdict: ancla("nav-overview"),
  medir: ancla("nav-overview"),
};

/** Las guías, en orden. */
export const GUIAS: Readonly<Record<PlanDelTour, readonly IdDelPaso[]>> = {
  pro: ["welcome", "plan", "verdict", "setup", "proof", "extracto", "team", "machines", "billing", "finish"],
  team: ["welcome", "plan", "verdict", "setup", "proof", "extracto", "team", "machines", "billing", "finish"],
  measure: ["welcome", "verdict", "medir", "setup", "proof", "team", "machines", "upgrade", "finish"],
  sinPlan: ["welcome", "verdict", "setup", "proof", "team", "upgrade", "finish"],
  base: ["welcome", "verdict", "setup", "proof", "team", "account", "finish"],
};

/** Los pasos de un plan, con sus destinos (para leerlos y probarlos). */
export function pasosDelPlan(plan: PlanDelTour): { id: IdDelPaso; destinos: readonly string[] }[] {
  return GUIAS[plan].map((id) => ({ id, destinos: DESTINOS[id] }));
}

/** Todas las anclas que alguna guía usa (para el test de que existen). */
export const ANCLAS_DE_LAS_GUIAS: readonly string[] = [
  ...new Set([...PLANES_DEL_TOUR.flatMap((p) => pasosDelPlan(p).flatMap((x) => x.destinos)), ...Object.values(RESPALDOS)]),
];

/** La cifra de la derecha de una entrada del raíl (`NavLink`). */
export const CIFRA_DE_LA_ENTRADA = ".app-nav-badge";

/**
 * La variante de un texto, decidida por lo que se VE y por el rol —nunca por
 * los datos—:
 *
 *   · `setup`: `card` con la tarjeta de puesta en marcha a la vista; si no,
 *     `entryKeys` para quien crea claves (owner/admin en estrecho),
 *     `entryView` para quien solo sigue la instalación y `entry` cuando el
 *     rol NO se leyó (sin sesión, o la organización no se pudo leer): ni
 *     «las creas tú» ni «las crea otro», solo dónde está la guía.
 *   · `plan`: `pill` sobre la barra superior; `account` sobre «Cuenta».
 *   · `machines`: `seats` con la cifra «N de M» a la derecha de la entrada,
 *     `noSeats` sin ella (sin uso este mes, o en la tira del móvil, que no
 *     pinta cifras).
 *   · `verdict` y `medir`: `overview` cuando apuntan a la entrada «Resumen»
 *     porque su destino no cabe con la explicación al lado (`RESPALDOS`).
 */
export type Variante = "card" | "entryKeys" | "entryView" | "entry" | "pill" | "account" | "seats" | "noSeats" | "overview";

export type PasoResuelto = {
  id: IdDelPaso;
  /** El selector elegido, o `null` para el paso centrado. */
  destino: string | null;
  variante?: Variante;
};

/** Con menos pasos que éstos no hay nada que enseñar: no sale la guía. */
export const PASOS_MINIMOS = 3;

/**
 * Los pasos que salen para un plan y un rol, con su destino y su variante.
 * Recibe el buscador de destinos (`primerVisible` en el navegador), el de
 * «¿se ve esto?» y el de «¿cabe este destino con su explicación al lado?»
 * (`cabeElDestino` en el navegador) para poder probarla sin navegador.
 *
 * EL ROL DECIDE DOS PASOS, con la misma tabla que las rutas
 * (`lib/org/permisos.ts`): «gestionar el plan» solo para quien puede entrar en
 * la facturación (owner, admin, billing), y Equipo solo si su entrada se ve
 * (owner, admin: el raíl la filtra por `gestionar_miembros`).
 */
export function pasosDelRecorrido(
  plan: PlanDelTour,
  rol: string | null | undefined,
  primero: (selectores: readonly string[]) => string | null,
  ve: (selector: string) => boolean = (s) => primero([s]) !== null,
  cabe: (selector: string) => boolean = () => true,
): PasoResuelto[] {
  const pasos = pasosDelPlan(plan).flatMap((paso): PasoResuelto[] => {
    if (paso.id === "billing" && !puede(rol, "gestionar_facturacion")) return [];
    const destino = paso.destinos.length === 0 ? null : primero(paso.destinos);
    if (paso.destinos.length > 0 && !destino) return [];
    const respaldo = RESPALDOS[paso.id];
    if (destino && respaldo && !cabe(destino)) {
      const otro = primero([respaldo]);
      // Sin la entrada (no debería faltar nunca), el destino de siempre.
      if (otro) return [{ id: paso.id, destino: otro, variante: "overview" }];
    }
    switch (paso.id) {
      case "setup":
        return [
          {
            id: paso.id,
            destino,
            variante:
              destino === ancla("setup")
                ? "card"
                : rol == null
                  ? "entry"
                  : puede(rol, "gestionar_claves")
                    ? "entryKeys"
                    : "entryView",
          },
        ];
      case "plan":
        return [{ id: paso.id, destino, variante: destino === ancla("plan") ? "pill" : "account" }];
      case "machines":
        return [
          { id: paso.id, destino, variante: ve(`${ancla("nav-maquinas")} ${CIFRA_DE_LA_ENTRADA}`) ? "seats" : "noSeats" },
        ];
      default:
        return [{ id: paso.id, destino }];
    }
  });
  return pasos.length < PASOS_MINIMOS ? [] : pasos;
}

/**
 * ¿Se ve? Existe, ocupa SITIO —ancho y alto, no solo una caja vacía que
 * quede en la barra— y no está dentro de un
 * `[hidden]` (React deja lo que llega por streaming en un `<div hidden>` hasta
 * el fotograma siguiente).
 */
export function seVe(el: Pick<Element, "getBoundingClientRect" | "closest"> | null): boolean {
  if (!el) return false;
  const r = el.getBoundingClientRect();
  if (r.width < 4 || r.height < 4) return false;
  return el.closest("[hidden]") === null;
}

/** El primer selector cuyo elemento se ve. */
export function primerVisible(selectores: readonly string[], raiz: Pick<Document, "querySelector"> = document): string | null {
  for (const selector of selectores) {
    if (seVe(raiz.querySelector(selector))) return selector;
  }
  return null;
}

/* ── La marca de «ya vista» ─────────────────────────────────────────────── */

/**
 * UNA MARCA POR PLAN Y POR PERSONA, en el navegador de quien mira: quien pasa
 * de Measure a Pro ve la guía de su plan nuevo una vez (la vieja no le contó
 * lo que ahora tiene), y dos cuentas en el mismo navegador no se marcan la una
 * a la otra. El ámbito es un resumen del id de usuario que calcula el
 * servidor, nunca el id ni el correo. `v2` porque la `v1` era la guía única de
 * antes: una marca suya no dice nada de éstas, y por eso quien ya pagaba ve la
 * guía nueva una vez.
 *
 * Es una marca funcional y no sale del navegador: no hay analítica de la guía.
 */
export const CLAVE_DEL_TOUR = "bvsala.tour.v2";

/**
 * La marca de sesión de «guía pedida desde otra ruta» (sessionStorage): la
 * pone «Ver tour» fuera del Resumen y la lee la guía al llegar a él. Aquí, y
 * no dentro de TourGuide, para que la ventana de la insignia de UnTwice for
 * Startups (DistintivoDeStartups) sepa que esa vez manda la guía.
 */
export const PENDIENTE_DEL_TOUR = "bvsala.tour.pendiente";

export function claveDelTour(plan: PlanDelTour, ambito?: string | null): string {
  return ambito ? `${CLAVE_DEL_TOUR}:${plan}:${ambito}` : `${CLAVE_DEL_TOUR}:${plan}`;
}

/** Lo que se guarda: vista al empezar, y al salir si se terminó o se saltó. */
export type EstadoDelTour = "seen" | "finished" | "skipped";

/**
 * ¿Ya la vio? Sin almacén, o si leerlo lanza, se responde «sí»: mejor no
 * ofrecer la guía que ofrecerla en cada carga a quien navega en privado.
 */
export function tourVisto(almacen: Pick<Storage, "getItem"> | undefined, clave: string): boolean {
  try {
    return almacen ? almacen.getItem(clave) !== null : true;
  } catch {
    return true;
  }
}

export function marcarTour(almacen: Pick<Storage, "setItem"> | undefined, clave: string, estado: EstadoDelTour): void {
  try {
    almacen?.setItem(clave, estado);
  } catch {
    /* un navegador que no deja guardar no rompe el panel */
  }
}
