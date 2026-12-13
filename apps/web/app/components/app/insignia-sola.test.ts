import { readFileSync } from "node:fs";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CAPAS_ENCIMA, ESPERA_PARA_ABRIRSE_MS, claveSiSeAbreSola, programarAperturaSola } from "./insignia-sola";
import { PENDIENTE_DEL_TOUR, claveDelTour } from "./tour-pasos";

/**
 * LA VENTANA DE LA INSIGNIA SE ABRE SOLA UNA VEZ POR ORGANIZACIÓN, Y SIN
 * PISAR A LA GUÍA DEL PANEL (insignia-sola.ts).
 */

const GUIA = claveDelTour("team", "a1b2c3d4e5f60718");
const AMBITO = "0123456789abcdef";

/** Un almacén en memoria con lo que se le dé. */
const almacen = (datos: Record<string, string> = {}): Pick<Storage, "getItem"> => ({
  getItem: (k: string) => (k in datos ? datos[k]! : null),
});
const roto: Pick<Storage, "getItem"> = {
  getItem: () => {
    throw new Error("SecurityError");
  },
};

const base = {
  abrirSola: true,
  ambito: AMBITO,
  local: almacen({ [GUIA]: "finished" }),
  sesion: almacen(),
  pathname: "/dashboard/account",
  claveDeLaGuia: GUIA,
};

describe("cuándo se abre sola", () => {
  it("la primera vez en la organización: devuelve la clave a marcar, con el resumen y nunca un id", () => {
    expect(claveSiSeAbreSola(base)).toBe(`untwice.startups.insignia:${AMBITO}`);
  });

  it("ya abierta en esta organización: no", () => {
    expect(claveSiSeAbreSola({ ...base, local: almacen({ [GUIA]: "seen", [`untwice.startups.insignia:${AMBITO}`]: "2026-12-13" }) })).toBeNull();
  });

  it("abierta en OTRA organización: en esta sí", () => {
    expect(claveSiSeAbreSola({ ...base, local: almacen({ [GUIA]: "seen", "untwice.startups.insignia:ffffffffffffffff": "x" }) })).not.toBeNull();
  });

  it("con la renovación cancelada o sin resumen de la organización: no", () => {
    expect(claveSiSeAbreSola({ ...base, abrirSola: false })).toBeNull();
    expect(claveSiSeAbreSola({ ...base, ambito: null })).toBeNull();
  });

  it("sin almacenamiento, o si leerlo lanza: no (no se podría recordar)", () => {
    expect(claveSiSeAbreSola({ ...base, local: undefined })).toBeNull();
    expect(claveSiSeAbreSola({ ...base, local: roto })).toBeNull();
  });

  it("en el Resumen, con la guía sin ver (arranca sola): esta vez manda la guía", () => {
    expect(claveSiSeAbreSola({ ...base, pathname: "/dashboard", local: almacen() })).toBeNull();
    // Fuera del Resumen la guía no arranca sola: la ventana sí.
    expect(claveSiSeAbreSola({ ...base, pathname: "/dashboard/team", local: almacen() })).not.toBeNull();
  });

  it("en el Resumen, con la guía pedida desde otra ruta: tampoco", () => {
    expect(claveSiSeAbreSola({ ...base, pathname: "/dashboard", sesion: almacen({ [PENDIENTE_DEL_TOUR]: "1" }) })).toBeNull();
    expect(claveSiSeAbreSola({ ...base, pathname: "/dashboard", sesion: roto })).not.toBeNull();
  });

  it("en el Resumen, con la guía ya vista y sin pedir: sí", () => {
    expect(claveSiSeAbreSola({ ...base, pathname: "/dashboard" })).toBe(`untwice.startups.insignia:${AMBITO}`);
  });

  it("la marca de la guía pedida es la que usa la guía", () => {
    expect(PENDIENTE_DEL_TOUR).toBe("bvsala.tour.pendiente");
  });
});

describe("cómo se abre sola (programarAperturaSola)", () => {
  const CLAVE = `untwice.startups.insignia:${AMBITO}`;
  const AHORA = new Date("2026-12-13T15:00:00Z");

  /** Los pasos, apuntando en `orden` lo que pasa y cuándo. */
  function pasos(o: { capa?: boolean; marcaFalla?: boolean } = {}) {
    const orden: string[] = [];
    const marcas: Record<string, string> = {};
    return {
      orden,
      marcas,
      p: {
        hayOtraCapa: () => {
          orden.push("mirar-capas");
          return o.capa === true;
        },
        local: {
          setItem: (k: string, v: string) => {
            if (o.marcaFalla) throw new Error("QuotaExceededError");
            orden.push("marcar");
            marcas[k] = v;
          },
        },
        enfocar: () => orden.push("enfocar"),
        abrir: () => orden.push("abrir"),
        ahora: () => AHORA,
      },
    };
  }

  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("espera a que la página asiente (900 ms) y entonces marca, enfoca el distintivo y abre, por ese orden", () => {
    expect(ESPERA_PARA_ABRIRSE_MS).toBe(900);
    const { orden, marcas, p } = pasos();
    programarAperturaSola(CLAVE, p);
    vi.advanceTimersByTime(ESPERA_PARA_ABRIRSE_MS - 1);
    expect(orden).toEqual([]);
    vi.advanceTimersByTime(1);
    // La marca, ANTES de abrir: una recarga con la ventana abierta no la vuelve
    // a abrir. El foco, en el distintivo antes de abrir: el diálogo se lo
    // devuelve al cerrarse.
    expect(orden).toEqual(["mirar-capas", "marcar", "enfocar", "abrir"]);
    expect(marcas).toEqual({ [CLAVE]: AHORA.toISOString() });
  });

  it("con otra capa encima (la guía, otro diálogo) al vencer la espera: ni marca ni abre (la próxima vez sí podrá)", () => {
    const { orden, marcas, p } = pasos({ capa: true });
    programarAperturaSola(CLAVE, p);
    vi.advanceTimersByTime(ESPERA_PARA_ABRIRSE_MS);
    expect(orden).toEqual(["mirar-capas"]);
    expect(marcas).toEqual({});
  });

  it("si la marca no se puede escribir: no se abre (se abriría en cada carga)", () => {
    const { orden, p } = pasos({ marcaFalla: true });
    programarAperturaSola(CLAVE, p);
    vi.advanceTimersByTime(ESPERA_PARA_ABRIRSE_MS);
    expect(orden).toEqual(["mirar-capas"]);
  });

  it("cancelada antes de que venza (se desmonta o cambia la ruta): no pasa nada", () => {
    const { orden, p } = pasos();
    const cancelar = programarAperturaSola(CLAVE, p);
    vi.advanceTimersByTime(ESPERA_PARA_ABRIRSE_MS - 100);
    cancelar();
    vi.advanceTimersByTime(ESPERA_PARA_ABRIRSE_MS * 5);
    expect(orden).toEqual([]);
  });
});

describe("lo que la apertura sola da por hecho de las demás piezas", () => {
  const leer = (ruta: string) => readFileSync(new URL(ruta, import.meta.url), "utf8");

  it("la raíz de la guía es `.bvt`, la primera de las capas que la frenan", () => {
    expect(CAPAS_ENCIMA).toBe(".bvt, dialog[open]");
    expect(leer("./TourGuide.tsx")).toMatch(/<div ref=\{raiz\} className="bvt"/);
  });

  it("el diálogo devuelve el foco a lo que lo tenía al abrirse (el distintivo, que se enfoca antes)", () => {
    expect(leer("../../../vendor/affectui/dialog.tsx")).toContain("const back = opener.current ?? (document.activeElement as HTMLElement | null);");
  });

  it("el distintivo usa estas dos reglas, sin una copia propia", () => {
    const componente = leer("./DistintivoDeStartups.tsx");
    expect(componente).toContain("claveSiSeAbreSola({");
    expect(componente).toContain("return programarAperturaSola(clave, {");
    expect(componente).toContain("document.querySelector(CAPAS_ENCIMA)");
    expect(componente).not.toMatch(/setTimeout\([^)]*setAbierta\(true\)/s);
  });
});
