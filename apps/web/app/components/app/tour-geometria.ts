/**
 * DÓNDE VA EL MARCO Y DÓNDE VA EL DIÁLOGO DE LA GUÍA — geometría pura, sin
 * navegador, para poder probarla con los números medidos.
 *
 * POR QUÉ ES NUESTRA Y NO DE LA LIBRERÍA (10-12-2026). El CEO pagó un Pro de
 * verdad, abrió la guía en una ventana de 1288×641 y el marco del paso 3 salía
 * cortado bajo la barra superior, con el diálogo encima del titular. Medido en
 * una copia de trabajo: la librería pinta el marco en coordenadas del
 * DOCUMENTO (`absolute`) aunque todos los destinos viven en el armazón
 * pegajoso, lo mide UNA vez mientras su propio `scrollIntoView` suave aún se
 * mueve (desfases de ±24, +71 y +112 px) y no lo vuelve a medir; en el móvil
 * dejaba el marco 300 px fuera de la pantalla y la página más ancha que la
 * ventana. Desde hoy el marco y el diálogo son `fixed`, se colocan con estas
 * funciones y se vuelven a colocar en cada fotograma en que algo se mueve
 * (scroll, tamaño, fuentes, contenido): ver `TourGuide.tsx`.
 *
 * LA REGLA DE LAS CAJAS (CEO, 09-12 y 10-12-2026): todo lo que se enseña se ve
 * entero; el marco cabe dentro de la ventana —bajo la barra pegajosa— con
 * margen; el diálogo nunca tapa lo que señala, nunca sale de la ventana y, si
 * su texto es largo, se desliza DENTRO del diálogo, nunca la página.
 *
 * Todas las cajas van en coordenadas de la VENTANA (las de
 * `getBoundingClientRect`).
 */

export type Caja = { top: number; left: number; right: number; bottom: number };
export type Ventana = { ancho: number; alto: number };

/** Relleno del marco alrededor de su destino. */
export const RELLENO = 6;
/** Lo más cerca que el marco llega del borde de la ventana o del techo. */
export const MARGEN_DEL_MARCO = 6;
/** Lo más cerca que el diálogo llega del borde de la ventana o del techo. */
export const MARGEN = 12;
/** Aire entre el marco y el diálogo (la flecha vive ahí). */
export const SEPARACION = 14;
/** Los anchos del diálogo junto a su destino, de más a menos cómodo. */
export const ANCHOS = [400, 340, 290] as const;
/** El ancho del diálogo centrado (la bienvenida). */
export const ANCHO_CENTRADO = 440;
/**
 * Lo mínimo del CUERPO del diálogo (el texto, sin cabecera, título ni pie) que
 * tiene que verse para poder leer: cuatro renglones de 15 px (23 px cada uno).
 * Si el texto es más largo, se desliza dentro; con menos sitio no da para
 * leer, y entonces se elige otro lado, otro ancho u otro destino.
 */
export const CUERPO_MINIMO = 92;
/**
 * Lo que ningún diálogo baja nunca de cuerpo: dos renglones. Por debajo la
 * cabecera y el pie se saldrían de su caja. Solo se llega aquí si el destino
 * no cabe ni encima ni debajo (ver `hoja`).
 */
export const CUERPO_UTIL = 46;
/**
 * Lo que mide lo demás del diálogo —cabecera, título y pie— cuando no se puede
 * medir (en el navegador se mide siempre: `cromo(ancho)`). Medido: 151 px con
 * ratón y un título de un renglón, 163 px con el dedo (botones de 44 px).
 */
export const CROMO = 160;
/** Lo mínimo que se ilumina de un destino más alto que esto: nunca menos. */
export const ILUMINADO_MINIMO = 120;
/** Dónde queda el borde de arriba de un destino del contenido al enseñarlo: 16 px bajo el techo. */
export const AIRE_ARRIBA = 16;
/** En estrecho el diálogo es una hoja abajo, a lo ancho. */
export const ANCHO_DE_HOJA = 640;
/**
 * En ancho, la hoja (que solo sale si no cabe a ningún lado) mide como mucho
 * esto: más, y cada renglón pasa de los 95 caracteres y cuesta leerlo.
 */
export const ANCHO_MAXIMO_DE_HOJA = 720;
/** Lo que la hoja se queda, como mucho, de la ventana si no le hace falta más para ser legible. */
export const FRACCION_DE_HOJA = 0.56;

/** El alto con el que un diálogo se puede leer: todo su texto, o el cromo y {@link CUERPO_MINIMO} px de cuerpo. */
export function altoLegible(natural: number, cromo: number): number {
  return Math.min(natural, cromo + CUERPO_MINIMO);
}

export type Lado = "derecha" | "izquierda" | "abajo" | "arriba";

export type Colocacion = {
  modo: "centro" | "junto" | "hoja";
  lado?: Lado;
  top: number;
  left: number;
  ancho: number;
  /** El alto que se le permite (el texto que no quepa se desliza dentro). */
  altoMax: number;
  /** El alto que tendrá: `min(natural, altoMax)`. */
  alto: number;
  /** ¿Cabe todo el texto sin deslizar? */
  completo: boolean;
  /** Dónde apunta la flecha, a lo largo del borde que mira al destino. */
  flecha?: number;
  /** El marco, recortado si la hoja no deja enseñar el destino entero. */
  marco: Caja | null;
};

export const ancho = (c: Caja) => c.right - c.left;
export const alto = (c: Caja) => c.bottom - c.top;

export function inflar(c: Caja, n: number): Caja {
  return { top: c.top - n, left: c.left - n, right: c.right + n, bottom: c.bottom + n };
}

export function interseccion(a: Caja, b: Caja): Caja | null {
  const c = {
    top: Math.max(a.top, b.top),
    left: Math.max(a.left, b.left),
    right: Math.min(a.right, b.right),
    bottom: Math.min(a.bottom, b.bottom),
  };
  return c.right - c.left > 0 && c.bottom - c.top > 0 ? c : null;
}

/** El área común de dos cajas (0 si no se tocan). */
export function areaComun(a: Caja | null, b: Caja | null): number {
  if (!a || !b) return 0;
  const c = interseccion(a, b);
  return c ? ancho(c) * alto(c) : 0;
}

const entre = (v: number, min: number, max: number) => Math.min(Math.max(v, min), Math.max(min, max));

/**
 * EL MARCO: el destino con su relleno, dentro de lo que se puede ver.
 *
 * `techo` es dónde acaba lo pegajoso de arriba PARA ESTE destino: 0 para uno
 * de la barra superior, el borde de la barra para uno del raíl y el de la barra
 * más la tira (a ≤860 px) para uno del contenido, que se desliza por debajo.
 * `caja` es la caja con scroll propio en la que vive (el raíl): lo que quede
 * fuera de ella no se ve aunque esté dentro de la ventana.
 *
 * El relleno cede antes que el margen: el botón «Ver tour» está a 10 px del
 * borde de arriba, y su marco se queda a 6 px de él en vez de salirse.
 * Devuelve `null` si no se ve nada del destino.
 */
export function marcoDelDestino(destino: Caja, ventana: Ventana, techo: number, caja?: Caja | null): Caja | null {
  let limite: Caja | null = {
    top: techo + MARGEN_DEL_MARCO,
    left: MARGEN_DEL_MARCO,
    right: ventana.ancho - MARGEN_DEL_MARCO,
    bottom: ventana.alto - MARGEN_DEL_MARCO,
  };
  if (caja) limite = interseccion(limite, inflar(caja, RELLENO));
  if (!limite) return null;
  const marco = interseccion(inflar(destino, RELLENO), limite);
  return marco && ancho(marco) >= 8 && alto(marco) >= 8 ? marco : null;
}

/**
 * EN QUÉ ORDEN SE PRUEBAN LOS LADOS. Un destino de la barra superior (todo él
 * por encima del techo del diálogo) lo tiene debajo; uno estrecho a la
 * izquierda —una fila del raíl, la tarjeta de puesta en marcha— a su derecha,
 * como un menú que se despliega; el resto (el titular, una tarjeta del
 * Resumen, la tira del móvil apaisado), debajo o encima antes que a un lado.
 */
export function ordenDeLados(marco: Caja, ventana: Ventana, techo: number): Lado[] {
  if (marco.bottom <= techo + 2) return ["abajo", "derecha", "izquierda"];
  if (marco.right <= ventana.ancho * 0.4 && ancho(marco) <= 360) return ["derecha", "abajo", "arriba", "izquierda"];
  return ["abajo", "arriba", "derecha", "izquierda"];
}

/**
 * EL DIÁLOGO, JUNTO A SU MARCO Y DENTRO DE LA VENTANA.
 *
 * Se prueban los cuatro lados con tres anchos (400, 340 y 290 px) y gana el
 * primero, en el orden de `ordenDeLados`, en el que cabe TODO el texto; si en
 * ninguno cabe entero, el que deja ver más texto (y el resto se desliza dentro
 * del diálogo). Un lado solo cuenta si deja LEER: al menos
 * {@link CUERPO_MINIMO} px de cuerpo además de cabecera, título y pie
 * (`altoLegible`). A un lado o al otro el diálogo nunca toca el marco: lo
 * separan 14 px como mínimo, y la ventana le deja 12 por cada borde —por
 * arriba, bajo la barra superior, que el diálogo no tapa nunca—.
 *
 * Si no cabe en ningún lado (un destino que ocupa casi toda la ventana), o la
 * ventana es estrecha (≤640 px), va en HOJA: una tarjeta abajo (ver `hoja`).
 * Sin destino (la bienvenida), centrado en lo que queda bajo la barra.
 *
 * `natural(ancho)` mide el alto que el diálogo querría con ese ancho, sin
 * tope, y `cromo(ancho)` lo que de ese alto no es cuerpo (en el navegador se
 * miden de verdad; en los tests, funciones).
 */
export function colocarDialogo(e: {
  marco: Caja | null;
  ventana: Ventana;
  /** Dónde acaba lo pegajoso de arriba: el diálogo no sube de aquí. */
  techo: number;
  natural: (ancho: number) => number;
  /** Cabecera, título y pie con ese ancho. Sin medirlo, {@link CROMO}. */
  cromo?: (ancho: number) => number;
  /** El orden de los lados, si el destino lo pide (la tira del raíl: debajo). */
  orden?: readonly Lado[];
}): Colocacion {
  const { ventana, techo, natural } = e;
  const cromo = e.cromo ?? (() => CROMO);
  const area: Caja = {
    top: techo + MARGEN,
    left: MARGEN,
    right: ventana.ancho - MARGEN,
    bottom: ventana.alto - MARGEN,
  };
  const altoDelArea = Math.max(0, alto(area));
  const enHoja = ventana.ancho <= ANCHO_DE_HOJA;

  if (!e.marco) {
    if (enHoja) return hoja(e.marco, ventana, area, natural, cromo);
    const w = Math.min(ANCHO_CENTRADO, ancho(area));
    const n = natural(w);
    const h = Math.min(n, altoDelArea);
    return {
      modo: "centro",
      top: Math.round(area.top + (altoDelArea - h) / 2),
      left: Math.round((ventana.ancho - w) / 2),
      ancho: w,
      altoMax: altoDelArea,
      alto: h,
      completo: n <= altoDelArea,
      marco: null,
    };
  }
  if (enHoja) return hoja(e.marco, ventana, area, natural, cromo);

  const marco = e.marco;
  const cx = (marco.left + marco.right) / 2;
  const cy = (marco.top + marco.bottom) / 2;
  const candidatos: (Colocacion & { orden: number; fraccion: number })[] = [];
  (e.orden ?? ordenDeLados(marco, ventana, techo)).forEach((lado, orden) => {
    for (const w of ANCHOS) {
      if (w > ancho(area)) continue;
      const n = natural(w);
      const legible = altoLegible(n, cromo(w));
      let c: Omit<Colocacion, "modo" | "marco"> | null = null;
      if (lado === "derecha" || lado === "izquierda") {
        const left = lado === "derecha" ? marco.right + SEPARACION : marco.left - SEPARACION - w;
        if (left < area.left || left + w > area.right) continue;
        const h = Math.min(n, altoDelArea);
        if (h < legible) continue;
        const top = entre(cy - h / 2, area.top, area.bottom - h);
        const flecha = entre(cy - top, 18, h - 18);
        // Al lado de verdad: la flecha cae en el marco. Junto a un botón de la
        // barra superior el diálogo no puede subir a su altura (va bajo la
        // barra) y la flecha apuntaría al vacío (medido: «Ver tour» en francés, 667×375).
        if (top + flecha < marco.top || top + flecha > marco.bottom) continue;
        c = { lado, top, left, ancho: w, altoMax: altoDelArea, alto: h, completo: n <= altoDelArea, flecha };
      } else {
        // Debajo empieza en el marco más su aire, pero nunca por encima del
        // área (un destino de la barra superior: el diálogo va bajo la barra).
        const desde = lado === "abajo" ? Math.max(marco.bottom + SEPARACION, area.top) : Math.min(marco.top - SEPARACION, area.bottom);
        const libre = lado === "abajo" ? area.bottom - desde : desde - area.top;
        if (libre < legible) continue;
        const h = Math.min(n, libre);
        const top = lado === "abajo" ? desde : desde - h;
        const left = entre(cx - w / 2, area.left, area.right - w);
        const flecha = entre(cx - left, 18, w - 18);
        if (left + flecha < marco.left || left + flecha > marco.right) continue;
        c = { lado, top, left, ancho: w, altoMax: libre, alto: h, completo: n <= libre, flecha };
      }
      candidatos.push({ ...c, modo: "junto", marco, orden, fraccion: c.alto / Math.max(1, n) });
    }
  });
  const completos = candidatos.filter((c) => c.completo);
  const elegido = completos.length
    ? completos.sort((a, b) => a.orden - b.orden || b.ancho - a.ancho)[0]
    : candidatos.sort((a, b) => b.fraccion - a.fraccion || a.orden - b.orden || b.ancho - a.ancho)[0];
  if (!elegido) return hoja(marco, ventana, area, natural, cromo);
  const { orden: _o, fraccion: _f, ...colocacion } = elegido;
  return { ...colocacion, top: Math.round(colocacion.top), left: Math.round(colocacion.left) };
}

/**
 * LA HOJA: a lo ancho (con 12 px por lado) en estrecho; en ancho, de
 * {@link ANCHO_MAXIMO_DE_HOJA} px como mucho y al lado contrario del destino.
 *
 * Primero, el destino ENTERO a la vista y el diálogo sin tocarlo: la hoja va
 * abajo con el hueco que queda bajo el marco si ahí cabe legible (todo su
 * texto, o {@link CUERPO_MINIMO} px de cuerpo y el resto deslizándose dentro);
 * si no, ARRIBA, bajo la barra, con el hueco que queda sobre el marco.
 *
 * Si ni así (un destino más alto que la ventana: la guía elige antes otro
 * destino para que no pase —`cabeElDestino`—, pero la geometría no se fía), la
 * hoja va abajo, crece hasta ser legible y como mucho el 56 % de la ventana, y
 * el marco se recorta por encima de ella con su separación. Manda el destino:
 * la hoja NUNCA tapa los primeros {@link ILUMINADO_MINIMO} px de lo que
 * señala, aunque eso le deje menos cuerpo del legible —salvo que el diálogo
 * dejara de ser un diálogo ({@link CUERPO_UTIL})—.
 */
function hoja(
  marco: Caja | null,
  ventana: Ventana,
  area: Caja,
  natural: (ancho: number) => number,
  cromo: (ancho: number) => number,
): Colocacion {
  const estrecha = ventana.ancho <= ANCHO_DE_HOJA;
  const w = estrecha ? ancho(area) : Math.min(ANCHO_MAXIMO_DE_HOJA, ancho(area));
  const n = natural(w);
  const c = cromo(w);
  const legible = altoLegible(n, c);
  const left = estrecha
    ? area.left
    : marco && (marco.left + marco.right) / 2 < ventana.ancho / 2
      ? area.right - w
      : area.left;
  const libreAbajo = marco ? area.bottom - (marco.bottom + SEPARACION) : alto(area);
  const libreArriba = marco ? marco.top - SEPARACION - area.top : Number.NEGATIVE_INFINITY;
  let h: number;
  let arriba = false;
  if (libreAbajo >= legible) h = Math.min(n, libreAbajo);
  else if (libreArriba >= legible) {
    h = Math.min(n, libreArriba);
    arriba = true;
  } else {
    // Lo que la hoja puede medir sin tapar los primeros 120 px del destino
    // (el marco empieza RELLENO px por encima de él).
    const guardado = marco ? marco.top + Math.min(alto(marco), ILUMINADO_MINIMO + RELLENO) : area.top - SEPARACION;
    const tope = area.bottom - SEPARACION - guardado;
    const deseado = Math.max(legible, Math.round(ventana.alto * FRACCION_DE_HOJA));
    const util = Math.min(n, c + CUERPO_UTIL);
    h = Math.min(n, Math.max(libreAbajo, util, Math.min(tope, deseado)));
  }
  h = Math.max(0, Math.min(h, alto(area)));
  const top = arriba ? area.top : area.bottom - h;
  let recortado = marco;
  if (marco && !arriba && marco.bottom > top - SEPARACION) {
    const bottom = top - SEPARACION;
    recortado = bottom - marco.top >= 8 ? { ...marco, bottom } : null;
  }
  return {
    modo: "hoja",
    top: Math.round(top),
    left: Math.round(left),
    ancho: w,
    altoMax: Math.round(h),
    alto: Math.round(h),
    completo: n <= h,
    marco: recortado,
  };
}

/**
 * ¿SE PUEDE ENSEÑAR ESTE DESTINO DEL CONTENIDO CON SU EXPLICACIÓN AL LADO?
 *
 * Un destino del contenido (el titular del Resumen, la tarjeta de Measure) se
 * desliza hasta quedar {@link AIRE_ARRIBA} px bajo el techo pegajoso. Cabe si,
 * ahí, el diálogo legible (su cromo y {@link CUERPO_MINIMO} px de cuerpo) va
 * DEBAJO sin tapar nada de él —el destino entero por encima—, o a un LADO con
 * su ancho más estrecho y al menos {@link ILUMINADO_MINIMO} px del destino a
 * la vista.
 *
 * Si no cabe (una ventana baja, un móvil, el navegador con zoom: el titular de
 * 311 px en 859×427), la guía apunta a la entrada del armazón que lleva a él
 * —«Resumen» en el raíl— y lo dice con su variante de texto, en vez de tapar
 * con el diálogo lo que está explicando. Lo decide el alto LIBRE medido, no el
 * ancho: 1288×641 cabe y 1030×513 no.
 */
export function cabeElDestino(e: {
  destino: Caja;
  ventana: Ventana;
  techo: number;
  /** Cabecera, título y pie del diálogo (medidos). */
  cromo: number;
  /** Lo que la página aún puede bajar: un destino al final de ella no sube hasta el techo. */
  restante?: number;
}): boolean {
  const { destino, ventana, techo } = e;
  const legible = e.cromo + CUERPO_MINIMO;
  const h = alto(destino);
  const arriba = Math.max(techo + AIRE_ARRIBA, destino.top - (e.restante ?? Number.POSITIVE_INFINITY));
  if (arriba + h + RELLENO + SEPARACION + legible + MARGEN <= ventana.alto) return true;
  if (ventana.ancho <= ANCHO_DE_HOJA) return false;
  const estrecho = ANCHOS[ANCHOS.length - 1];
  const hueco = Math.max(
    destino.left - RELLENO - SEPARACION - MARGEN,
    ventana.ancho - MARGEN - SEPARACION - RELLENO - destino.right,
  );
  const visto = Math.min(h, ventana.alto - MARGEN_DEL_MARCO - arriba);
  return hueco >= estrecho && ventana.alto - techo - 2 * MARGEN >= legible && visto >= Math.min(h, ILUMINADO_MINIMO);
}

/**
 * ¿CAMBIÓ LA VENTANA LO BASTANTE PARA VOLVER A ENSEÑAR EL DESTINO? Un ancho
 * distinto sí; el alto, solo si cambia más de 150 px: la barra de direcciones
 * de un móvil aparece y desaparece al desplazar (50-100 px) y no debe mover la
 * página. (De Shield, `cambioDeVentana`.)
 */
export function cambioDeVentana(antes: Ventana, ahora: Ventana): boolean {
  return antes.ancho !== ahora.ancho || Math.abs(antes.alto - ahora.alto) > 150;
}

/**
 * CUÁNTO HAY QUE DESPLAZAR LA PÁGINA para que un destino del CONTENIDO quede a
 * la vista: su borde de arriba a {@link AIRE_ARRIBA} px del techo pegajoso,
 * salvo que ya se vea entero entre el techo y lo que reserve abajo el diálogo
 * (`reservaParaElDialogo`: la hoja en el móvil, o el diálogo debajo). Sin esa
 * reserva, un titular que cabía en la ventana «desnuda» se daba por visto y la
 * hoja le tapaba dos tercios (430×932). Devuelve el `scrollY` nuevo, o `null`
 * si no hace falta moverla.
 */
export function desplazamientoParaVer(destino: Caja, ventana: Ventana, techo: number, reservaAbajo: number, scrollY: number): number | null {
  const arriba = techo + AIRE_ARRIBA;
  const abajo = ventana.alto - reservaAbajo;
  if (destino.top >= arriba && destino.bottom <= abajo) return null;
  return Math.max(0, Math.round(scrollY + destino.top - arriba));
}

/**
 * LO QUE HAY QUE DEJAR LIBRE BAJO UN DESTINO DEL CONTENIDO para que quepa su
 * diálogo debajo (o la hoja): su alto natural, su aire con el marco, el relleno
 * del marco y el margen de la ventana.
 */
export function reservaParaElDialogo(natural: number): number {
  return natural + RELLENO + SEPARACION + MARGEN;
}
