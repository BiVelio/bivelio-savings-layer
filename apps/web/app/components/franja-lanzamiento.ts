import { PLATAFORMAS, finDeTodas, nombreAtado, plataforma } from "@/lib/plataformas-de-lanzamiento";

/**
 * LAS VENTANAS DEL LANZAMIENTO EN PRODUCT HUNT (noviembre–diciembre de 2026).
 *
 * Savings Layer sale en Product Hunt el domingo 22 de noviembre de 2026 a las
 * 9:00 de Andorra, que es medianoche en el Pacífico (el día de PH empieza a las
 * 00:00 PT), y la campaña dura DOS SEMANAS. El lunes 30 sale en Peerlist, que
 * se queda con lo que queda de campaña. Cuatro ventanas, en UTC:
 *
 *   · antes de LANZAMIENTO                → "aviso"    (salimos el día X: avísame)
 *   · de LANZAMIENTO a INICIO_PEERLIST    → "en-vivo"  (ya estamos en Product Hunt)
 *   · de INICIO_PEERLIST a FIN_CAMPANA    → "peerlist" (ya estamos en Peerlist)
 *   · desde FIN_CAMPANA                   → "bivelio"  (la franja de siempre)
 *
 * Las fechas salen del registro de plataformas (lib/plataformas-de-lanzamiento.ts),
 * que es quien decide qué enseñan la FRANJA y la TARJETA (varias plataformas,
 * repartidas al azar en cada carga). Aquí quedan las ventanas que gobiernan
 * las INSIGNIAS oficiales (Product Hunt y Peerlist, héroe y pie) y las
 * utilidades de texto de la franja.
 *
 * Las fronteras son instantes absolutos (ms desde la época), no fechas de
 * calendario: no dependen de la zona horaria del visitante ni del servidor.
 * Todo lo de aquí es puro para poder probar las fronteras al milisegundo.
 */

const PRODUCT_HUNT = plataforma("product-hunt")!;

/** Domingo 22-11-2026, 09:00 en Andorra (CET, UTC+1) = 08:00Z = 00:00 PT. */
export const LANZAMIENTO = PRODUCT_HUNT.desde;
/** Lunes 30-11-2026, 00:00Z: Peerlist toma la franja, el héroe y el pie. */
export const INICIO_PEERLIST = plataforma("peerlist")!.desde;
/**
 * Dos semanas después del 22: la franja de BiVelio vuelve el domingo 6 de
 * diciembre a la misma hora. Es el final de la ÚLTIMA campaña del registro (la
 * de Peerlist), no el `hasta` de Product Hunt, que acaba el 30-11.
 */
export const FIN_CAMPANA = finDeTodas();

/**
 * La página de producto en Product Hunt, con UTM PROPIOS de la web. Los enlaces
 * con `utm_source=linkedin` / `twitter` son los de los posts de esas redes: si
 * se usaran aquí, las visitas de la franja se apuntarían a LinkedIn o a X.
 */
export const URL_PRODUCT_HUNT = PRODUCT_HUNT.ficha.franja;

/** En el orden en que se suceden: el índice es el tiempo. */
export const VARIANTES = ["aviso", "en-vivo", "peerlist", "bivelio"] as const;
export type Variante = (typeof VARIANTES)[number];
/** Dónde empieza cada ventana después de la primera: `VARIANTES[i + 1]` empieza en `FRONTERAS[i]`. */
export const FRONTERAS = [LANZAMIENTO, INICIO_PEERLIST, FIN_CAMPANA] as const;

const instante = (ahora: number | Date) => (typeof ahora === "number" ? ahora : ahora.getTime());

/** Qué franja toca en el instante `ahora`. Cada frontera pertenece a la ventana que EMPIEZA en ella. */
export function elegirVariante(ahora: number | Date): Variante {
  const t = instante(ahora);
  // Un reloj roto (NaN) no debe dejar la web anunciando un lanzamiento pasado.
  if (Number.isNaN(t)) return "bivelio";
  const i = FRONTERAS.findIndex((f) => t < f);
  return VARIANTES[i < 0 ? FRONTERAS.length : i]!;
}

/** El instante de la próxima frontera estrictamente posterior a `ahora`, o null si ya no quedan. */
export function siguienteFrontera(ahora: number | Date): number | null {
  const t = instante(ahora);
  if (Number.isNaN(t)) return null;
  return FRONTERAS.find((f) => f > t) ?? null;
}

/**
 * La más avanzada de dos variantes. El servidor renderiza con la hora del
 * BUILD (las páginas son estáticas), que siempre es anterior o igual a la hora
 * real: es una cota inferior fiable. Un navegador con el reloj atrasado no
 * debe, por eso, devolver la franja a una ventana que ya pasó.
 */
export function laMasAvanzada(a: Variante, b: Variante): Variante {
  return VARIANTES.indexOf(a) >= VARIANTES.indexOf(b) ? a : b;
}

/** Las variantes que esta página aún puede llegar a enseñar, desde `desde` en adelante. */
export function alcanzables(desde: Variante): readonly Variante[] {
  return VARIANTES.slice(VARIANTES.indexOf(desde));
}

/**
 * Al partir en dos líneas (móvil), el nombre de la plataforma («Product Hunt»)
 * no se separa y la raya se queda con la palabra de antes: nada de «Product /
 * Hunt» ni de una línea que empieza por «—». Espacios de no separación, en
 * todos los idiomas y para todas las plataformas del registro a la vez.
 */
export const atado = (texto: string) =>
  PLATAFORMAS.reduce((t, p) => (p.nombre.includes(" ") ? t.split(p.nombre).join(nombreAtado(p.nombre)) : t), texto).replace(/ ([—–])/g, "\u00A0$1");

/**
 * La fecha, sin cortes de línea feos: ni «22 / listopada» ni «22 de /
 * novembre». Desde el día (el primer número) hasta el final, los espacios
 * pasan a ser de no separación; si el número es lo último («November 22»),
 * también el espacio de antes. El día de la semana queda libre: la línea puede
 * partir antes del día («domenica / 22 novembre», «domingo, / 22 de
 * noviembre»), que es donde parte un buen tipógrafo. Pegarlo todo alargaba el
 * aviso a 3 líneas a 390 px en fr e it.
 */
export function fechaAtada(fecha: string): string {
  const i = fecha.search(/\d/);
  if (i < 0) return fecha;
  const dia = fecha.slice(i);
  const antes = /^\d+\.?$/.test(dia) ? fecha.slice(0, i).replace(/ $/, "\u00A0") : fecha.slice(0, i);
  return antes + dia.replace(/ /g, "\u00A0");
}

/**
 * La última palabra, aparte: va con la flecha en un `white-space: nowrap`
 * para que la flecha nunca se quede sola en la última línea. Un espacio de no
 * separación no basta: Chrome parte igual delante de un SVG en línea.
 */
export function partirCola(texto: string): [string, string] {
  const i = texto.lastIndexOf(" ");
  return i < 0 ? ["", texto] : [texto.slice(0, i + 1), texto.slice(i + 1)];
}

/** setTimeout guarda el retraso en un int32: por encima de ~24,8 días dispara al instante. */
export const RETRASO_MAXIMO = 2 ** 31 - 1;

/**
 * Cuánto esperar para reevaluar la franja: justo hasta cruzar la siguiente
 * frontera (+1 ms, para caer ya dentro de la ventana nueva), recortado al
 * máximo que admite setTimeout. Null: no hay nada más que esperar.
 */
export function esperaHastaLaFrontera(ahora: number | Date): number | null {
  const frontera = siguienteFrontera(ahora);
  if (frontera === null) return null;
  return Math.min(Math.max(frontera - instante(ahora) + 1, 0), RETRASO_MAXIMO);
}

/**
 * La fecha del lanzamiento en el idioma de la página («Sunday, November 22»,
 * «domingo, 22 de noviembre», «22 Kasım Pazar»…), con el día de la semana que
 * le corresponde. Se formatea en hora de Andorra, que es donde son las 9:00;
 * en el Pacífico es la medianoche del MISMO día, así que no cambia de fecha.
 *
 * Se llama en el SERVIDOR y viaja como texto al cliente: si cada lado lo
 * formateara con su propio ICU (Node frente al navegador), una coma de más
 * bastaría para un error de hidratación.
 */
export function fechaDelLanzamiento(locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    weekday: "long",
    month: "long",
    day: "numeric",
    timeZone: "Europe/Andorra",
  }).format(LANZAMIENTO);
}

/** Lo que necesita `programarFranja` del entorno: el reloj y los temporizadores (en los tests, falsos). */
export interface Reloj {
  ahora: () => number;
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (id: unknown) => void;
}

/**
 * El motor del cliente, fuera del componente para poder probarlo con relojes
 * falsos. Reevalúa ya (al montar), y programa un temporizador que dispara justo
 * al cruzar la siguiente frontera; `reevaluar` se puede llamar también desde
 * fuera (al volver a la pestaña, por si el equipo durmió y el temporizador se
 * retrasó). La variante nunca retrocede de `inicial` ni de la última vista: un
 * reloj atrasado no devuelve una ventana que ya pasó. `alCambiar` solo se
 * llama cuando la variante cambia. `cancelar` limpia el temporizador.
 */
export function programarFranja(
  inicial: Variante,
  alCambiar: (v: Variante) => void,
  reloj: Reloj,
): { variante: () => Variante; reevaluar: () => void; cancelar: () => void } {
  let actual = inicial;
  let id: unknown;
  let cancelada = false;
  const limpiar = () => {
    if (id !== undefined) reloj.clearTimeout(id);
    id = undefined;
  };
  const reevaluar = () => {
    if (cancelada) return;
    limpiar();
    const ahora = reloj.ahora();
    const v = laMasAvanzada(actual, elegirVariante(ahora));
    if (v !== actual) {
      actual = v;
      alCambiar(v);
    }
    // Con la franja de BiVelio ya no queda nada que esperar, diga lo que diga
    // un reloj atrasado.
    const espera = actual === "bivelio" ? null : esperaHastaLaFrontera(ahora);
    if (espera !== null) id = reloj.setTimeout(reevaluar, espera);
  };
  reevaluar();
  return {
    variante: () => actual,
    reevaluar,
    cancelar: () => {
      cancelada = true;
      limpiar();
    },
  };
}

/*
 * EL PRIMER PINTADO DE LAS INSIGNIAS EN LAS PÁGINAS SIN ISR.
 *
 * Solo la portada y precios se regeneran (revalidate = 3600). Las demás páginas
 * públicas (cómo funciona, privacidad, paper, resultados, migración, alta,
 * contraseña…) son estáticas sin revalidación: su HTML lleva la ventana del
 * BUILD hasta el siguiente despliegue. Darles ISR desde el layout no es seguro:
 * resultados y migración leen ../../docs al renderizar, fuera del trazado de
 * ficheros de la función, y en Vercel la regeneración fallaría.
 *
 * Así que un guion en línea, ANTES de la franja y antes del primer pintado,
 * mira el reloj del navegador y, si la ventana ya pasó de la del build, añade
 * una hoja de estilo construida (`document.adoptedStyleSheets`) que enseña el
 * hueco de la insignia (Product Hunt o Peerlist) donde ya toca y esconde la
 * que ya no toca. No toca el DOM (ni clases ni atributos), así que
 * React hidrata sobre el marcado del servidor sin ninguna discrepancia; al
 * montar, la franja retira la hoja (`retirarHojaPrevia`). Sin soporte de hojas
 * construidas (navegadores de antes de 2023) el guion no hace nada y la
 * insignia se corrige al hidratar. La CSP ya admite guiones en línea
 * ('unsafe-inline', como gtag).
 *
 * Lo que enseñan la franja y la tarjeta lo decide OTRO guion, el del registro
 * de plataformas (`guionDeLanzamiento`), con el mismo mecanismo.
 */

/** Dónde deja el guion la hoja, para que el componente la retire. */
export const CLAVE_HOJA_PREVIA = "__franjaPrevia";

/**
 * El guion en línea para una página construida con la variante `inicial`, o
 * null si ya no puede cambiar (construida después de la campaña, o en una
 * ventana desde la que las insignias ya no cambian). La hoja de cada ventana es
 * la de las insignias de Product Hunt y Peerlist (`hojaDelGuion`). Repite
 * `elegirVariante` con las fronteras escritas como números; el test lo
 * ejecuta en cada frontera y lo compara con la función.
 */
export function guionPrevio(inicial: Variante): string | null {
  const i = VARIANTES.indexOf(inicial);
  const hojas: Record<number, string> = {};
  for (let j = i + 1; j < VARIANTES.length; j++) {
    const hoja = hojaDelGuion(inicial, VARIANTES[j]!);
    if (hoja) hojas[j] = hoja;
  }
  if (Object.keys(hojas).length === 0) return null;
  return (
    `try{var t=Date.now(),v=${FRONTERAS.map((f, k) => `t<${f}?${k}:`).join("")}${FRONTERAS.length},h=${JSON.stringify(hojas)}[v];` +
    `if(h){var s=new CSSStyleSheet();s.replaceSync(h);` +
    `document.adoptedStyleSheets=document.adoptedStyleSheets.concat(s);window.${CLAVE_HOJA_PREVIA}=s}}catch(e){}`
  );
}

/** Retira la hoja del guion, si la puso. Se llama después de que el componente pinte lo mismo con su estado. */
export function retirarHojaPrevia(
  doc: { adoptedStyleSheets: CSSStyleSheet[] } = document,
  win: Record<string, unknown> = window as unknown as Record<string, unknown>,
): void {
  const hoja = win[CLAVE_HOJA_PREVIA];
  if (!hoja) return;
  doc.adoptedStyleSheets = doc.adoptedStyleSheets.filter((h) => h !== hoja);
  delete win[CLAVE_HOJA_PREVIA];
}

/*
 * LA INSIGNIA DE PRODUCT HUNT (con las ventanas de arriba).
 *
 * La INSIGNIA oficial (tema light) fue en el HÉROE de la portada y en el PIE
 * de todas las páginas del 22 al 30-11. Desde el 30-11 los dos huecos son de
 * la de Peerlist, sin fecha de fin (ver abajo). Antes del 22 no aparece y su imagen no se pide:
 * el HTML de un build de antes no lleva <img>, solo un hueco vacío de 250×54
 * escondido (`data-ph-espera`) que el guion previo enseña si el reloj ya
 * cruzó; al montar, el componente pone la imagen dentro del hueco.
 */

/** La insignia, tal cual la da Product Hunt (tema light). */
export const INSIGNIA_PH = {
  href: "https://www.producthunt.com/products/bivelio-savings-layer?embed=true&utm_source=badge-featured&utm_medium=badge&utm_campaign=badge-bivelio-savings-layer",
  src: "https://api.producthunt.com/widgets/embed-image/v1/featured.svg?post_id=1321519&theme=light&t=1795000351842",
  width: 250,
  height: 54,
  alt: "BiVelio Savings Layer - Cut LLM costs with an open-source savings layer | Product Hunt",
} as const;

/** El enlace que da Product Hunt para su tarjeta («post embed»). */
export const URL_TARJETA_PH = PRODUCT_HUNT.ficha.tarjeta;

/** La miniatura propia de la tarjeta de plataformas (nada de imgix ni imágenes de terceros). */
export const MINIATURA_PH = "/brand/product-hunt-thumb-2026-11.png";

export const LUGARES_INSIGNIA = ["heroe", "pie"] as const;
export type LugarInsignia = (typeof LUGARES_INSIGNIA)[number];

/*
 * LA INSIGNIA DE PEERLIST (lanzamiento del 30-11-2026; decisión del dueño de
 * ese día). Del registro (`insigniaEnVivo`): la clara en el héroe y la oscura
 * en el pie, en el hueco que fue de la de Product Hunt.
 *
 * SIN FECHA DE FIN (decisión del dueño, 6-12-2026: «la quiero hasta que te
 * diga que la quites»). Iba a salir con la campaña, el 6-12 a las 08:00Z, y
 * salió; ahora sigue en la ventana «peerlist» y en la de siempre («bivelio»).
 * La franja de arriba sí vuelve a la de BiVelio en FIN_CAMPANA. Para quitarla:
 * en `tocaInsignia`, Peerlist vuelve a `v === "peerlist"` y Product Hunt al pie
 * en «bivelio» (`v === "en-vivo" || v === "bivelio"`), como estaba.
 */
export const INSIGNIA_PEERLIST = plataforma("peerlist")!.insigniaEnVivo!;
export const TEMA_PEERLIST: Record<LugarInsignia, "claro" | "oscuro"> = { heroe: "claro", pie: "oscuro" };

/** Las insignias que se turnan en el mismo hueco del héroe y del pie. */
export const INSIGNIAS = ["product-hunt", "peerlist"] as const;
export type DeInsignia = (typeof INSIGNIAS)[number];

/** Cómo se marca cada una en el HTML: su clase y su atributo (`data-ph="pie"`, `data-ph-espera="pie"`…). */
export const MARCA_INSIGNIA: Record<DeInsignia, { clase: string; dato: string }> = {
  "product-hunt": { clase: "ph-insignia", dato: "data-ph" },
  peerlist: { clase: "pl-insignia", dato: "data-pl" },
};

/**
 * ¿Va la insignia `de` en `lugar` durante la ventana `v`? En cada lugar, como
 * mucho una a la vez:
 *   · Product Hunt: en el héroe y en el pie, solo en vivo (22–30-11).
 *   · Peerlist: en el héroe y en el pie desde el 30-11, sin fecha de fin
 *     (decisión del dueño del 6-12-2026; ver arriba cómo quitarla).
 * Hoy es igual en los dos lugares; `lugar` se queda para cuando vuelvan a
 * diferir.
 */
export function tocaInsignia(lugar: LugarInsignia, v: Variante, de: DeInsignia = "product-hunt"): boolean {
  if (de === "peerlist") return v === "peerlist" || v === "bivelio";
  return lugar === "heroe" ? v === "en-vivo" : v === "en-vivo";
}

/** ¿Puede llegar a ir la insignia `de` en `lugar` en una página construida en `desde`? */
export function insigniaAlcanzable(lugar: LugarInsignia, desde: Variante, de: DeInsignia = "product-hunt"): boolean {
  return alcanzables(desde).some((v) => tocaInsignia(lugar, v, de));
}

/**
 * La variante con la que ARRANCA un componente cliente de las insignias:
 *   · al hidratar, la del servidor (`inicial`), para que el marcado coincida;
 *     si el build es viejo, el guion previo ya enseñó antes del primer pintado
 *     lo que toca y el componente lo alcanza al montar;
 *   · montado después (navegación dentro de la web), ya la del reloj del
 *     navegador: el guion no vuelve a actuar —su hoja se retiró en la primera
 *     carga— y el payload RSC puede ser de un build viejo, así que partir de
 *     `inicial` pintaría primero lo que ya pasó y lo cambiaría al montar.
 * Nunca retrocede de `inicial` (un reloj atrasado no devuelve una ventana pasada).
 */
export function varianteAlMontar(inicial: Variante, hidratando: boolean, ahora: number | Date): Variante {
  return hidratando ? inicial : laMasAvanzada(inicial, elegirVariante(ahora));
}

/**
 * Lo que la hoja del guion previo hace con la insignia `de` al pasar de
 * `desde` a `hasta`: enseña el hueco donde ya toca (vacío: la imagen la pone
 * el componente al montar) y esconde la que ya no toca.
 */
export function hojaDeInsignia(de: DeInsignia, desde: Variante, hasta: Variante): string {
  if (VARIANTES.indexOf(hasta) <= VARIANTES.indexOf(desde)) return "";
  const { clase, dato } = MARCA_INSIGNIA[de];
  const reglas: string[] = [];
  for (const lugar of LUGARES_INSIGNIA) {
    const antes = tocaInsignia(lugar, desde, de);
    const ahora = tocaInsignia(lugar, hasta, de);
    if (!antes && ahora) reglas.push(`.${clase}[${dato}-espera="${lugar}"]{display:block}`);
    if (antes && !ahora) reglas.push(`.${clase}[${dato}="${lugar}"]{display:none}`);
  }
  return reglas.join("");
}

/** La de la insignia de Product Hunt. */
export const hojaProductHunt = (desde: Variante, hasta: Variante): string => hojaDeInsignia("product-hunt", desde, hasta);

/** La hoja completa del guion previo: las dos insignias. */
export function hojaDelGuion(desde: Variante, hasta: Variante): string {
  return INSIGNIAS.map((de) => hojaDeInsignia(de, desde, hasta)).join("");
}
