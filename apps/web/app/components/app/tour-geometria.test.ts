import { describe, expect, it } from "vitest";

import {
  ANCHOS,
  ANCHO_DE_HOJA,
  ANCHO_MAXIMO_DE_HOJA,
  CUERPO_MINIMO,
  CUERPO_UTIL,
  ILUMINADO_MINIMO,
  MARGEN,
  MARGEN_DEL_MARCO,
  RELLENO,
  SEPARACION,
  areaComun,
  cabeElDestino,
  cambioDeVentana,
  colocarDialogo,
  desplazamientoParaVer,
  interseccion,
  marcoDelDestino,
  reservaParaElDialogo,
  type Caja,
  type Colocacion,
  type Ventana,
} from "./tour-geometria";

/**
 * LA REGLA DE LAS CAJAS (CEO, 09-12 y 10-12-2026), probada con los números
 * medidos en el panel: el marco cabe en la ventana bajo lo pegajoso con
 * margen, el diálogo nunca tapa su destino ni sale de la ventana, se ilumina al
 * menos 120 px de lo que se señala, el cuerpo deja leer al menos 92 px y lo que
 * no cabe se desliza dentro del diálogo.
 *
 * Varios casos existen para matar una MUTACIÓN concreta del código (revisión
 * del 10-12-2026: siete de trece sobrevivían). Cada uno lo dice en su título.
 */

const BARRA = 56;
/** El techo de un destino del contenido a ≤860 px: la barra y la tira del raíl (medido: 125). */
const TIRA = 125;

/** Un diálogo de verdad: 126 px de cabecera y pie, ~24 px por renglón, ~7,6 px por carácter. */
const CROMO_DE_PRUEBA = 126;
const natural = (caracteres: number) => (w: number) => CROMO_DE_PRUEBA + 24 * Math.ceil((caracteres * 7.6) / (w - 40));
const cromo = () => CROMO_DE_PRUEBA;

const cajaDelDialogo = (c: Colocacion): Caja => ({ top: c.top, left: c.left, right: c.left + c.ancho, bottom: c.top + c.alto });
const caja = (top: number, left: number, right: number, bottom: number): Caja => ({ top, left, right, bottom });
/** Lo que se ilumina del destino: su alto dentro del marco. */
const iluminado = (destino: Caja, marco: Caja | null) => {
  const c = marco ? interseccion(destino, marco) : null;
  return c ? c.bottom - c.top : 0;
};

/** Las comprobaciones de siempre, para cualquier colocación. */
function cumpleLaRegla(c: Colocacion, v: Ventana, techo: number, techoDelMarco = techo, destino?: Caja, n?: number) {
  const d = cajaDelDialogo(c);
  expect(d.left).toBeGreaterThanOrEqual(MARGEN);
  expect(d.right).toBeLessThanOrEqual(v.ancho - MARGEN);
  expect(d.top).toBeGreaterThanOrEqual(techo + MARGEN - 0.5);
  expect(d.bottom).toBeLessThanOrEqual(v.alto - MARGEN + 0.5);
  expect(c.alto).toBeLessThanOrEqual(c.altoMax);
  // La flecha, siempre dentro del borde que mira al destino y lejos de las esquinas.
  if (c.flecha !== undefined) {
    const vertical = c.lado === "abajo" || c.lado === "arriba";
    const largo = vertical ? c.ancho : c.alto;
    expect(c.flecha).toBeGreaterThanOrEqual(18);
    expect(c.flecha).toBeLessThanOrEqual(largo - 18);
    // Y apunta a su marco, no al vacío.
    expect(c.marco).not.toBeNull();
    const punta = (vertical ? c.left : c.top) + c.flecha;
    expect(punta).toBeGreaterThanOrEqual(vertical ? c.marco!.left : c.marco!.top);
    expect(punta).toBeLessThanOrEqual(vertical ? c.marco!.right : c.marco!.bottom);
  }
  // El cuerpo: nunca un diálogo sin cuerpo, y junto al destino, legible.
  if (n !== undefined) {
    const cuerpo = c.alto - CROMO_DE_PRUEBA;
    expect(cuerpo).toBeGreaterThanOrEqual(Math.min(CUERPO_UTIL, n - CROMO_DE_PRUEBA) - 0.5);
    if (c.modo === "junto") expect(cuerpo).toBeGreaterThanOrEqual(Math.min(CUERPO_MINIMO, n - CROMO_DE_PRUEBA) - 0.5);
  }
  if (c.marco) {
    expect(areaComun(d, c.marco)).toBe(0);
    // El techo DE VERDAD de su zona, no solo el borde de la ventana.
    expect(c.marco.top).toBeGreaterThanOrEqual(techoDelMarco + MARGEN_DEL_MARCO - 0.5);
    expect(c.marco.left).toBeGreaterThanOrEqual(MARGEN_DEL_MARCO);
    expect(c.marco.right).toBeLessThanOrEqual(v.ancho - MARGEN_DEL_MARCO);
    expect(c.marco.bottom).toBeLessThanOrEqual(v.alto - MARGEN_DEL_MARCO);
    if (destino) {
      // Junto al destino, el diálogo no toca NADA del destino a la vista.
      const aLaVista = interseccion(destino, caja(techoDelMarco, 0, v.ancho, v.alto));
      if (c.modo === "junto") expect(areaComun(d, aLaVista)).toBe(0);
    }
  }
}

describe("el marco", () => {
  it("el caso del CEO (1288×641, Pro, paso 3): la tarjeta del raíl, entera y bajo la barra", () => {
    const v = { ancho: 1288, alto: 641 };
    // La tarjeta de puesta en marcha dentro del raíl pegajoso (`.app-nav`, top 72).
    const nav: Caja = { top: 72, left: 12, right: 236, bottom: 613 };
    const tarjeta: Caja = { top: 74, left: 16, right: 232, bottom: 302 };
    const m = marcoDelDestino(tarjeta, v, BARRA, nav)!;
    expect(m.top).toBeGreaterThanOrEqual(BARRA + MARGEN_DEL_MARCO);
    expect(m.top).toBe(tarjeta.top - RELLENO);
    expect(m.bottom).toBe(tarjeta.bottom + RELLENO);
    const c = colocarDialogo({ marco: m, ventana: v, techo: BARRA, natural: natural(420), cromo });
    expect(c.modo).toBe("junto");
    expect(c.lado).toBe("derecha");
    expect(c.completo).toBe(true);
    cumpleLaRegla(c, v, BARRA, BARRA, tarjeta, natural(420)(c.ancho));
  });

  it("el relleno cede antes que el margen: «Ver tour», a 10 px del borde de arriba", () => {
    const m = marcoDelDestino({ top: 10, left: 1100, right: 1200, bottom: 46 }, { ancho: 1288, alto: 641 }, 0)!;
    expect(m.top).toBe(MARGEN_DEL_MARCO);
    expect(m.bottom).toBe(46 + RELLENO);
  });

  it("lo que cae bajo la barra pegajosa no se ilumina; lo que no se ve, no tiene marco", () => {
    const v = { ancho: 1288, alto: 641 };
    const m = marcoDelDestino({ top: 30, left: 300, right: 900, bottom: 300 }, v, BARRA)!;
    expect(m.top).toBe(BARRA + MARGEN_DEL_MARCO);
    expect(marcoDelDestino({ top: -400, left: 300, right: 900, bottom: 20 }, v, BARRA)).toBeNull();
  });

  it("[M11] una fila del raíl medio escondida en su scroll: el marco se recorta a la caja del raíl", () => {
    const v = { ancho: 1288, alto: 641 };
    const nav: Caja = { top: 72, left: 12, right: 236, bottom: 400 };
    // La fila asoma 20 px por debajo del raíl: eso no se ve aunque esté dentro de la ventana.
    const m = marcoDelDestino({ top: 380, left: 16, right: 232, bottom: 420 }, v, BARRA, nav)!;
    expect(m.bottom).toBe(nav.bottom + RELLENO);
    expect(m.top).toBe(380 - RELLENO);
    // Y fuera del todo del raíl, sin marco.
    expect(marcoDelDestino({ top: 500, left: 16, right: 232, bottom: 540 }, v, BARRA, nav)).toBeNull();
  });
});

describe("el diálogo junto a su destino", () => {
  it("un destino de la barra superior: el diálogo debajo, nunca encima de la barra", () => {
    const v = { ancho: 1288, alto: 641 };
    const destino = caja(16, 240, 520, 40);
    const m = marcoDelDestino(destino, v, 0)!;
    const c = colocarDialogo({ marco: m, ventana: v, techo: BARRA, natural: natural(520), cromo });
    expect(c.lado).toBe("abajo");
    expect(c.top).toBeGreaterThanOrEqual(BARRA + MARGEN);
    cumpleLaRegla(c, v, BARRA, 0, destino, natural(520)(c.ancho));
  });

  it("texto largo en poco sitio: se desliza DENTRO del diálogo (alto acotado, nunca fuera) y deja leer 92 px", () => {
    const v = { ancho: 1100, alto: 600 };
    const destino = caja(80, 300, 1080, 380);
    const m = marcoDelDestino(destino, v, BARRA)!;
    const c = colocarDialogo({ marco: m, ventana: v, techo: BARRA, natural: natural(2400), cromo });
    expect(c.completo).toBe(false);
    expect(c.alto).toBe(c.altoMax);
    expect(c.alto - CROMO_DE_PRUEBA).toBeGreaterThanOrEqual(CUERPO_MINIMO);
    cumpleLaRegla(c, v, BARRA, BARRA, destino, natural(2400)(c.ancho));
  });

  it("con un orden dado (la tira del móvil apaisado), se respeta: debajo primero", () => {
    const v = { ancho: 768, alto: 1024 };
    const destino = caja(66, 20, 130, 102);
    const m = marcoDelDestino(destino, v, BARRA)!;
    const c = colocarDialogo({ marco: m, ventana: v, techo: BARRA, natural: natural(500), cromo, orden: ["abajo", "derecha"] });
    expect(c.lado).toBe("abajo");
    cumpleLaRegla(c, v, BARRA, BARRA, destino);
  });

  it("[M7] a un lado solo si deja leer: en una ventana de 320 px de alto, ni a la derecha ni a la izquierda", () => {
    // 240 px de área bajo la barra; con 160 px de cromo, un diálogo legible pide 252.
    const v = { ancho: 1288, alto: 320 };
    const m = marcoDelDestino(caja(80, 16, 280, 120), v, BARRA)!;
    const c = colocarDialogo({ marco: m, ventana: v, techo: BARRA, natural: natural(2000), cromo: () => 160 });
    expect(c.modo).toBe("hoja");
  });

  it("[M8] la flecha, acotada a 18 px de las esquinas aunque el destino quede más arriba que el diálogo", () => {
    const v = { ancho: 1288, alto: 900 };
    // Una fila del raíl pegada a la barra: su centro (y = 80) queda por encima del centro de cualquier diálogo alto.
    const m = marcoDelDestino(caja(66, 16, 260, 94), v, BARRA)!;
    const c = colocarDialogo({ marco: m, ventana: v, techo: BARRA, natural: natural(3000), cromo, orden: ["derecha"] });
    expect(c.lado).toBe("derecha");
    expect(c.flecha).toBeGreaterThanOrEqual(18);
    expect(c.flecha).toBeLessThanOrEqual(c.alto - 18);
  });

  it("un botón de la barra superior con texto largo en una ventana baja: debajo o en hoja, nunca a un lado con la flecha al vacío", () => {
    // Medido: «Ver tour» en francés, 667×375; el diálogo se iba a su izquierda, bajo la barra, y la flecha apuntaba a y = 86.
    const v = { ancho: 667, alto: 375 };
    // A la izquierda caben 400 px y todo el alto del área (295), dos más que debajo (293): sin la regla, ganaba el lado.
    const m = marcoDelDestino(caja(12, 560, 600, 50), v, 0)!;
    const c = colocarDialogo({ marco: m, ventana: v, techo: BARRA, natural: natural(700), cromo });
    expect(c.lado === undefined || c.lado === "abajo").toBe(true);
    cumpleLaRegla(c, v, BARRA, 0);
  });

  it("un destino diminuto pegado al borde: debajo no, si la flecha no llega a él (se va a la hoja, sin flecha)", () => {
    const v = { ancho: 1100, alto: 600 };
    const m = marcoDelDestino(caja(200, 2, 14, 230), v, BARRA)!;
    const c = colocarDialogo({ marco: m, ventana: v, techo: BARRA, natural: natural(300), cromo, orden: ["abajo", "arriba"] });
    expect(c.modo).toBe("hoja");
    expect(c.flecha).toBeUndefined();
    cumpleLaRegla(c, v, BARRA);
  });

  it("[M9] si en ningún lado cabe todo el texto, gana el que deja ver MÁS texto", () => {
    const v = { ancho: 1100, alto: 600 };
    // Una fila estrecha del raíl: a su derecha hay toda el área (520 px); debajo, 318.
    const m = marcoDelDestino(caja(200, 16, 250, 240), v, BARRA)!;
    const n = natural(6000);
    const c = colocarDialogo({ marco: m, ventana: v, techo: BARRA, natural: n, cromo });
    expect(c.completo).toBe(false);
    const area = 600 - MARGEN - (BARRA + MARGEN);
    expect(c.alto).toBe(area);
    // Y de los anchos, el que muestra más proporción de su texto: el más ancho.
    expect(c.ancho).toBe(ANCHOS[0]);
  });
});

describe("la hoja (≤640 px, o cuando no cabe a ningún lado)", () => {
  it(`a ≤${ANCHO_DE_HOJA} px es una hoja abajo, a lo ancho, con 12 px por lado`, () => {
    const v = { ancho: 390, alto: 844 };
    const destino = caja(66, 120, 210, 102);
    const m = marcoDelDestino(destino, v, BARRA)!;
    const c = colocarDialogo({ marco: m, ventana: v, techo: BARRA, natural: natural(600), cromo });
    expect(c.modo).toBe("hoja");
    expect(c.left).toBe(MARGEN);
    expect(c.ancho).toBe(390 - 2 * MARGEN);
    expect(c.top + c.alto).toBe(844 - MARGEN);
    cumpleLaRegla(c, v, BARRA, BARRA, destino);
  });

  it("[M5] el titular de Pro en un móvil de 390×844 (403 px): ENTERO por encima de la hoja, que se queda con el resto", () => {
    const v = { ancho: 390, alto: 844 };
    // Medido: el titular a 16 px de la tira (techo 125), de 141 a 544.
    const destino = caja(141, 16, 374, 544);
    const m = marcoDelDestino(destino, v, TIRA)!;
    const n = natural(900);
    const c = colocarDialogo({ marco: m, ventana: v, techo: TIRA, natural: n, cromo });
    expect(c.modo).toBe("hoja");
    // El marco, sin recortar: todo el destino iluminado.
    expect(c.marco).toEqual(m);
    expect(iluminado(destino, c.marco)).toBe(destino.bottom - destino.top);
    // La hoja empieza bajo el marco y le queda cuerpo para leer.
    expect(c.top).toBeGreaterThanOrEqual(m.bottom + SEPARACION);
    expect(c.alto - CROMO_DE_PRUEBA).toBeGreaterThanOrEqual(CUERPO_MINIMO);
    cumpleLaRegla(c, v, TIRA, TIRA, destino, n(c.ancho));
  });

  it("un destino abajo en la ventana y sitio arriba: la hoja va ARRIBA, bajo la barra, sin tocarlo", () => {
    const v = { ancho: 390, alto: 844 };
    const destino = caja(600, 16, 374, 760);
    const m = marcoDelDestino(destino, v, BARRA)!;
    const c = colocarDialogo({ marco: m, ventana: v, techo: BARRA, natural: natural(600), cromo });
    expect(c.modo).toBe("hoja");
    expect(c.top).toBe(BARRA + MARGEN);
    expect(c.top + c.alto).toBeLessThanOrEqual(m.top - SEPARACION + 0.5);
    expect(c.marco).toEqual(m);
    cumpleLaRegla(c, v, BARRA, BARRA, destino);
  });

  it("[M4] un destino más alto que la ventana: la hoja NUNCA tapa sus primeros 120 px", () => {
    const v = { ancho: 390, alto: 600 };
    const destino = caja(141, 16, 374, 900);
    const m = marcoDelDestino(destino, v, TIRA)!;
    const c = colocarDialogo({ marco: m, ventana: v, techo: TIRA, natural: natural(2400), cromo });
    expect(c.modo).toBe("hoja");
    expect(iluminado(destino, c.marco)).toBeGreaterThanOrEqual(ILUMINADO_MINIMO);
    expect(areaComun(cajaDelDialogo(c), c.marco)).toBe(0);
    cumpleLaRegla(c, v, TIRA, TIRA);
  });

  it("[M4] …y el caso de la revisión (667×375, el titular de 325 px): el diálogo se queda en lo útil, no en 200", () => {
    // Con el código viejo, 200 px de diálogo dejaban 14 px de titular a la vista.
    // La guía ya no llega aquí (`cabeElDestino` elige «Resumen»), pero la geometría no se fía.
    const v = { ancho: 600, alto: 375 };
    const destino = caja(141, 16, 584, 466);
    const m = marcoDelDestino(destino, v, TIRA)!;
    const c = colocarDialogo({ marco: m, ventana: v, techo: TIRA, natural: natural(1200), cromo });
    expect(c.alto).toBeLessThanOrEqual(CROMO_DE_PRUEBA + CUERPO_UTIL);
    expect(c.alto - CROMO_DE_PRUEBA).toBeGreaterThanOrEqual(CUERPO_UTIL);
  });

  it(`en ancho, la hoja usa el ancho de la ventana hasta ${ANCHO_MAXIMO_DE_HOJA} px (no 420: el doble de renglones)`, () => {
    const v = { ancho: 844, alto: 390 };
    const m = marcoDelDestino(caja(133, 16, 828, 444), v, TIRA)!;
    const c = colocarDialogo({ marco: m, ventana: v, techo: TIRA, natural: natural(700), cromo });
    expect(c.modo).toBe("hoja");
    expect(c.ancho).toBe(ANCHO_MAXIMO_DE_HOJA);
    const estrecha = colocarDialogo({ marco: m, ventana: { ancho: 700, alto: 390 }, techo: TIRA, natural: natural(700), cromo });
    expect(estrecha.ancho).toBe(700 - 2 * MARGEN);
  });

  it("la bienvenida, sin destino: centrada bajo la barra (hoja en el móvil)", () => {
    const c = colocarDialogo({ marco: null, ventana: { ancho: 1440, alto: 900 }, techo: BARRA, natural: natural(300), cromo });
    expect(c.modo).toBe("centro");
    expect(c.left).toBe(Math.round((1440 - c.ancho) / 2));
    cumpleLaRegla(c, { ancho: 1440, alto: 900 }, BARRA);
    expect(colocarDialogo({ marco: null, ventana: { ancho: 320, alto: 568 }, techo: BARRA, natural: natural(300), cromo }).modo).toBe("hoja");
  });
});

describe("LA REGLA, con destinos en cualquier sitio y ventanas bajas, apaisadas y con zoom", () => {
  it("en los tamaños de la prueba de encaje, con el techo de verdad de cada zona", () => {
    const tamanos: Ventana[] = [
      { ancho: 1288, alto: 641 },
      { ancho: 1100, alto: 600 },
      { ancho: 1030, alto: 513 },
      { ancho: 859, alto: 427 },
      { ancho: 844, alto: 390 },
      { ancho: 667, alto: 375 },
      { ancho: 641, alto: 600 },
      { ancho: 1440, alto: 900 },
      { ancho: 1920, alto: 1080 },
      { ancho: 768, alto: 1024 },
      { ancho: 430, alto: 932 },
      { ancho: 390, alto: 844 },
      { ancho: 360, alto: 640 },
      { ancho: 320, alto: 568 },
      { ancho: 320, alto: 480 },
    ];
    // Un generador fijo: la prueba sale igual cada vez.
    let semilla = 7;
    const azar = () => ((semilla = (semilla * 16807) % 2147483647) - 1) / 2147483646;
    let casos = 0;
    for (const v of tamanos) {
      const tira = v.ancho <= 860;
      for (let k = 0; k < 400; k++) {
        const w = 20 + azar() * v.ancho * 0.9;
        const h = 16 + azar() * v.alto * 0.9;
        const left = azar() * (v.ancho - w);
        const top = azar() * v.alto * 1.1 - v.alto * 0.05;
        // Las tres zonas: la barra (techo 0), el raíl (la barra) y el contenido (la barra, y la tira a ≤860 px).
        const zona = azar();
        const techoDelMarco = zona < 0.2 ? 0 : zona < 0.5 ? BARRA : tira ? TIRA : BARRA;
        const techoDelDialogo = zona >= 0.5 ? techoDelMarco : BARRA;
        const destino = { top, left, right: left + w, bottom: top + h };
        const m = marcoDelDestino(destino, v, techoDelMarco);
        const n = natural(Math.round(100 + azar() * 1400));
        const c = colocarDialogo({ marco: m, ventana: v, techo: techoDelDialogo, natural: n, cromo });
        cumpleLaRegla(c, v, techoDelDialogo, techoDelMarco, destino, n(c.ancho));
        casos++;
      }
    }
    expect(casos).toBe(6000);
  });
});

describe("¿cabe el destino del contenido con su explicación? (si no, la guía apunta a «Resumen»)", () => {
  // Medido en el panel (10-12-2026): cromo 151 px con ratón, 163 con el dedo.
  it("cabe: el titular de Pro en 1288×641, en 1440×900, en 390×844 y en 430×932", () => {
    expect(cabeElDestino({ destino: caja(72, 344, 1232, 341), ventana: { ancho: 1288, alto: 641 }, techo: BARRA, cromo: 151 })).toBe(true);
    expect(cabeElDestino({ destino: caja(72, 344, 1384, 341), ventana: { ancho: 1440, alto: 900 }, techo: BARRA, cromo: 151 })).toBe(true);
    expect(cabeElDestino({ destino: caja(141, 16, 374, 544), ventana: { ancho: 390, alto: 844 }, techo: TIRA, cromo: 163 })).toBe(true);
    expect(cabeElDestino({ destino: caja(454, 16, 414, 857), ventana: { ancho: 430, alto: 932 }, techo: TIRA, cromo: 163 })).toBe(true);
  });

  it("no cabe: 859×427 (1288×641 al 150 %), 844×390, 667×375, 320×480, y el titular de Measure (681 px) en 390×844", () => {
    expect(cabeElDestino({ destino: caja(133, 16, 843, 444), ventana: { ancho: 859, alto: 427 }, techo: TIRA, cromo: 151 })).toBe(false);
    expect(cabeElDestino({ destino: caja(133, 16, 828, 444), ventana: { ancho: 844, alto: 390 }, techo: TIRA, cromo: 163 })).toBe(false);
    expect(cabeElDestino({ destino: caja(141, 16, 651, 466), ventana: { ancho: 667, alto: 375 }, techo: TIRA, cromo: 163 })).toBe(false);
    expect(cabeElDestino({ destino: caja(141, 16, 304, 604), ventana: { ancho: 320, alto: 480 }, techo: TIRA, cromo: 163 })).toBe(false);
    expect(cabeElDestino({ destino: caja(141, 16, 374, 822), ventana: { ancho: 390, alto: 844 }, techo: TIRA, cromo: 163 })).toBe(false);
  });

  it("lo decide el alto LIBRE, no el ancho: el mismo titular cabe con 641 px de alto y no con 513", () => {
    // A lo ancho del contenido (del raíl, 288 px, al borde): no hay lado libre.
    const titular = caja(72, 300, 1014, 322);
    expect(cabeElDestino({ destino: titular, ventana: { ancho: 1030, alto: 641 }, techo: BARRA, cromo: 151 })).toBe(true);
    expect(cabeElDestino({ destino: titular, ventana: { ancho: 1030, alto: 513 }, techo: BARRA, cromo: 151 })).toBe(false);
  });

  it("un destino estrecho del contenido cabe con el diálogo a un lado aunque sea más alto que la ventana", () => {
    expect(cabeElDestino({ destino: caja(72, 300, 700, 1400), ventana: { ancho: 1288, alto: 641 }, techo: BARRA, cromo: 151 })).toBe(true);
    // En estrecho no hay lado: la hoja va a lo ancho.
    expect(cabeElDestino({ destino: caja(72, 16, 200, 1400), ventana: { ancho: 600, alto: 900 }, techo: BARRA, cromo: 151 })).toBe(false);
  });

  it("un destino al final de la página no sube hasta el techo: cuenta lo que la página aún puede bajar", () => {
    const tarjeta = caja(500, 16, 374, 780);
    const v = { ancho: 390, alto: 844 };
    // Con página de sobra, sube hasta 16 px bajo la tira y cabe.
    expect(cabeElDestino({ destino: tarjeta, ventana: v, techo: TIRA, cromo: 163 })).toBe(true);
    // Sin página que bajar, se queda donde está y la hoja no cabe debajo.
    expect(cabeElDestino({ destino: tarjeta, ventana: v, techo: TIRA, cromo: 163, restante: 0 })).toBe(false);
    // Con 300 px que bajar, sube a 200 y cabe.
    expect(cabeElDestino({ destino: tarjeta, ventana: v, techo: TIRA, cromo: 163, restante: 300 })).toBe(true);
  });
});

describe("mover lo justo", () => {
  it("la página solo se mueve si el destino no se ve entero bajo el techo", () => {
    const v = { ancho: 1288, alto: 641 };
    expect(desplazamientoParaVer({ top: 120, left: 0, right: 10, bottom: 400 }, v, BARRA, 0, 0)).toBeNull();
    expect(desplazamientoParaVer({ top: 700, left: 0, right: 10, bottom: 900 }, v, BARRA, 0, 100)).toBe(100 + 700 - (BARRA + 16));
    expect(desplazamientoParaVer({ top: 20, left: 0, right: 10, bottom: 200 }, v, BARRA, 0, 0)).toBe(0);
  });

  it("[M12] 430×932: el titular cabía en la ventana desnuda, pero no sobre la hoja: la página sube", () => {
    // Medido en la revisión: sin mover la página, la hoja tapaba el 68 % del titular.
    const v = { ancho: 430, alto: 932 };
    const titular = caja(454, 16, 414, 857);
    expect(desplazamientoParaVer(titular, v, TIRA, 0, 0)).toBeNull();
    const y = desplazamientoParaVer(titular, v, TIRA, reservaParaElDialogo(340), 0);
    expect(y).toBe(454 - (TIRA + 16));
    // Ya arriba y con sitio para la hoja debajo, no se mueve.
    expect(desplazamientoParaVer(caja(141, 16, 414, 544), v, TIRA, reservaParaElDialogo(340), 313)).toBeNull();
  });

  it("la barra de direcciones del móvil (alto ±100 px) no cuenta como otra ventana; un giro, sí", () => {
    expect(cambioDeVentana({ ancho: 390, alto: 844 }, { ancho: 390, alto: 760 })).toBe(false);
    expect(cambioDeVentana({ ancho: 390, alto: 844 }, { ancho: 844, alto: 390 })).toBe(true);
    expect(cambioDeVentana({ ancho: 1288, alto: 641 }, { ancho: 1288, alto: 900 })).toBe(true);
  });

  it("[M13] un ancho distinto es otra ventana aunque el alto no cambie", () => {
    expect(cambioDeVentana({ ancho: 1288, alto: 641 }, { ancho: 1100, alto: 641 })).toBe(true);
    expect(cambioDeVentana({ ancho: 390, alto: 844 }, { ancho: 391, alto: 844 })).toBe(true);
  });
});
