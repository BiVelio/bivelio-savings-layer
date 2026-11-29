import { describe, expect, it, vi } from "vitest";

import { formatearPrecio } from "@/lib/format/precio";
import { terminosDeLaOferta, plazoDeLaOferta } from "@/lib/legal/precios-publicados";
import { TARIFAS_RESPALDO } from "@/lib/stripe/pricing";

import {
  CLAVE_FIN_DE_OFERTA,
  CLASE_SIN_OFERTA,
  CLASE_SOLO_OFERTA,
  ESPERA_MAXIMA_MS,
  FIN_DE_LA_OFERTA,
  OFERTA_BLACK_FRIDAY,
  adoptarHojaDelFin,
  codigoDeLaOferta,
  codigoPropioGanaALaOferta,
  dentroDelPlazo,
  esLaPromocionDeLaOferta,
  guionFinDeOferta,
  importeConOferta,
  ofertaActiva,
  portalSinCambioDePrecio,
  programarFinDeOferta,
  promocionDeLaOferta,
  tarifaConOferta,
} from "./oferta";
import { PRECIOS_DE_LOS_PLANES } from "./planes";

/**
 * LA OFERTA BLACK FRIDAY: cuándo está encendida, cuánto se paga con ella y
 * cuándo se apaga sola (lib/billing/oferta.ts).
 *
 * Lo que fijan estas pruebas es lo que la web PROMETE: un precio con la
 * oferta que sale de planes.ts (nunca tecleado), y un plazo que acaba al
 * terminar el 31-12-2026 a las 23:59:59 de Madrid, ni un segundo antes ni uno
 * después. Lo que COBRA Stripe lo decide el cupón; su forma va en el PR.
 */

const CON_VARIABLE = { STRIPE_PROMO_BLACK_FRIDAY: "promo_1BlackFriday85" };
const SIN_VARIABLE = {};
const EN_PLAZO = Date.parse("2026-11-30T09:00:00Z");
const ULTIMO_MS = Date.parse("2026-12-31T22:59:59.999Z");
const PRIMERO_SIN = Date.parse("2026-12-31T23:00:00.000Z");

describe("ofertaActiva: la variable Y el plazo", () => {
  it("dentro de plazo y con STRIPE_PROMO_BLACK_FRIDAY: encendida", () => {
    expect(ofertaActiva(EN_PLAZO, CON_VARIABLE)).toBe(true);
    expect(promocionDeLaOferta(EN_PLAZO, CON_VARIABLE)).toBe("promo_1BlackFriday85");
  });

  it("el último segundo anunciado (23:59:59 de Madrid) entra entero; el siguiente ya no", () => {
    expect(ofertaActiva(ULTIMO_MS, CON_VARIABLE)).toBe(true);
    expect(ofertaActiva(PRIMERO_SIN, CON_VARIABLE)).toBe(false);
    expect(FIN_DE_LA_OFERTA).toBe(PRIMERO_SIN);
    // Y ese último segundo es, en Madrid, las 23:59:59 del 31 de diciembre.
    const madrid = new Intl.DateTimeFormat("es", {
      timeZone: "Europe/Madrid",
      dateStyle: "short",
      timeStyle: "medium",
    }).format(Date.parse(OFERTA_BLACK_FRIDAY.ultimoSegundoUtc));
    expect(madrid).toBe("31/12/26, 23:59:59");
  });

  it("fuera de plazo: apagada aunque la variable siga puesta", () => {
    expect(ofertaActiva(Date.parse("2027-01-01T00:00:00Z"), CON_VARIABLE)).toBe(false);
    expect(promocionDeLaOferta(Date.parse("2027-01-15T12:00:00Z"), CON_VARIABLE)).toBeNull();
  });

  it("sin variable (o vacía): apagada, también dentro de plazo", () => {
    expect(ofertaActiva(EN_PLAZO, SIN_VARIABLE)).toBe(false);
    expect(ofertaActiva(EN_PLAZO, { STRIPE_PROMO_BLACK_FRIDAY: "  " })).toBe(false);
    expect(promocionDeLaOferta(EN_PLAZO, SIN_VARIABLE)).toBeNull();
  });

  it("una variable que no es un id `promo_…` (un código tecleado, un cupón) no enciende nada", () => {
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(codigoDeLaOferta({ STRIPE_PROMO_BLACK_FRIDAY: "BLACKFRIDAY85" })).toBeNull();
    expect(codigoDeLaOferta({ STRIPE_PROMO_BLACK_FRIDAY: "coupon_85" })).toBeNull();
    expect(ofertaActiva(EN_PLAZO, { STRIPE_PROMO_BLACK_FRIDAY: "BLACKFRIDAY85" })).toBe(false);
    aviso.mockRestore();
  });

  it("se recorta: un salto de línea al pegar la variable en Vercel no la apaga", () => {
    expect(codigoDeLaOferta({ STRIPE_PROMO_BLACK_FRIDAY: " promo_1BlackFriday85\n" })).toBe("promo_1BlackFriday85");
  });

  it("un reloj roto (NaN) no deja la web anunciando la oferta", () => {
    expect(dentroDelPlazo(Number.NaN)).toBe(false);
    expect(ofertaActiva(new Date("no es una fecha"), CON_VARIABLE)).toBe(false);
  });

  it("por defecto lee process.env en cada llamada, no al cargar el módulo", () => {
    vi.stubEnv("STRIPE_PROMO_BLACK_FRIDAY", "promo_desdeElEntorno");
    expect(ofertaActiva(EN_PLAZO)).toBe(true);
    vi.stubEnv("STRIPE_PROMO_BLACK_FRIDAY", "");
    expect(ofertaActiva(EN_PLAZO)).toBe(false);
    vi.unstubAllEnvs();
  });
});

describe("los importes con la oferta salen de planes.ts", () => {
  const P = PRECIOS_DE_LOS_PLANES;

  it("85 % menos, al céntimo: Pro 2,25 € / 22,50 €; Team 19,35 € / 193,50 €; asiento adicional 1,80 € / 18 €", () => {
    expect(importeConOferta(P.pro.monthly.asientoCentimos)).toBe(225);
    expect(importeConOferta(P.pro.yearly.asientoCentimos)).toBe(2_250);
    expect(importeConOferta(P.equipo.monthly.fijaCentimos)).toBe(1_935);
    expect(importeConOferta(P.equipo.yearly.fijaCentimos)).toBe(19_350);
    expect(importeConOferta(P.equipo.monthly.asientoCentimos)).toBe(180);
    expect(importeConOferta(P.equipo.yearly.asientoCentimos)).toBe(1_800);
  });

  it("la tarifa con oferta rebaja la cuota y el asiento, y deja igual los asientos incluidos", () => {
    const t = tarifaConOferta(P.equipo.monthly);
    expect(t).toEqual({ ...P.equipo.monthly, fijaCentimos: 1_935, asientoCentimos: 180 });
  });

  it("formateados en español, como los pinta la web", () => {
    const o = terminosDeLaOferta("es", TARIFAS_RESPALDO, EN_PLAZO, CON_VARIABLE)!;
    expect(o).not.toBeNull();
    const f = (c: number) => formatearPrecio("es", { amount: c, currency: "eur" });
    expect(o.pro).toEqual({ mensual: f(225), anual: f(2_250) });
    expect(o.equipo).toEqual({ mensual: f(1_935), anual: f(19_350), extraMensual: f(180), extraAnual: f(1_800) });
    // Lo que se lee en la página, con el espacio duro de Intl.
    expect(o.pro.mensual.replace(/\s/g, " ")).toBe("2,25 €");
    expect(o.pro.anual.replace(/\s/g, " ")).toBe("22,50 €");
    expect(o.equipo.mensual.replace(/\s/g, " ")).toBe("19,35 €");
    expect(o.equipo.anual.replace(/\s/g, " ")).toBe("193,50 €");
    expect(o.equipo.extraMensual.replace(/\s/g, " ")).toBe("1,80 €");
    expect(o.equipo.extraAnual.replace(/\s/g, " ")).toBe("18 €");
    expect(o.pct.replace(/\s/g, " ")).toBe("85 %");
    expect(o.meses).toBe(OFERTA_BLACK_FRIDAY.mesesEnMensual);
    expect(o.fecha).toContain("23:59:59");
    expect(o.fecha).toContain("2026");
    expect(o.horaUtc).toContain("22:59:59");
    expect(o.hasta).toBe(FIN_DE_LA_OFERTA);
  });

  it("fuera de plazo o sin variable no hay términos: las páginas pintan los precios de siempre", () => {
    expect(terminosDeLaOferta("es", TARIFAS_RESPALDO, PRIMERO_SIN, CON_VARIABLE)).toBeNull();
    expect(terminosDeLaOferta("es", TARIFAS_RESPALDO, EN_PLAZO, SIN_VARIABLE)).toBeNull();
    expect(plazoDeLaOferta("en", PRIMERO_SIN, CON_VARIABLE)).toBeNull();
  });

  it("el cupón que se pide en el PR es el que pinta la web: 85 % y 6 facturas mensuales", () => {
    expect(OFERTA_BLACK_FRIDAY.porcentaje).toBe(85);
    expect(OFERTA_BLACK_FRIDAY.mesesEnMensual).toBe(6);
    expect(OFERTA_BLACK_FRIDAY.zonaHoraria).toBe("Europe/Madrid");
  });
});

describe("el guion del navegador retira la oferta de una página generada antes del fin", () => {
  /** Ejecuta el guion con un reloj y un `document` de mentira; devuelve las hojas adoptadas. */
  function ejecutar(ahora: number): string[] {
    const adoptadas: { css: string }[] = [];
    class HojaFalsa {
      css = "";
      replaceSync(css: string) {
        this.css = css;
      }
    }
    const documento = { adoptedStyleSheets: adoptadas as unknown[] };
    const DateFalso = { now: () => ahora };
    new Function("Date", "CSSStyleSheet", "document", "window", guionFinDeOferta())(DateFalso, HojaFalsa, documento, ventana);
    return (documento.adoptedStyleSheets as { css: string }[]).map((h) => h.css);
  }
  let ventana: Record<string, unknown> = {};

  it("antes del fin no toca nada", () => {
    ventana = {};
    expect(ejecutar(ULTIMO_MS)).toEqual([]);
    expect(ventana[CLAVE_FIN_DE_OFERTA]).toBeUndefined();
  });

  it("apunta en la ventana que ya adoptó la hoja, y si ya estaba no la adopta otra vez", () => {
    ventana = {};
    expect(ejecutar(PRIMERO_SIN)).toHaveLength(1);
    expect(ventana[CLAVE_FIN_DE_OFERTA]).toBe(1);
    expect(ejecutar(PRIMERO_SIN)).toHaveLength(0);
  });

  it("desde el fin esconde lo que es solo de la oferta y enseña su gemelo con el precio normal", () => {
    ventana = {};
    const [hoja] = ejecutar(PRIMERO_SIN);
    expect(hoja).toContain(`.${CLASE_SOLO_OFERTA}{display:none!important}`);
    expect(hoja).toContain(`.${CLASE_SIN_OFERTA}{display:contents!important}`);
  });

  it("si el navegador no sabe adoptar hojas, no rompe la página", () => {
    expect(() =>
      new Function("Date", "CSSStyleSheet", "document", "window", guionFinDeOferta())({ now: () => PRIMERO_SIN }, undefined, {}, {}),
    ).not.toThrow();
  });
});

describe("el fin en el cliente: también en una navegación con <Link> y en una pestaña abierta a caballo de la hora", () => {
  function relojFalso(inicio: number) {
    let ahora = inicio;
    const pendientes: { id: number; fn: () => void; ms: number }[] = [];
    let siguiente = 1;
    return {
      reloj: {
        ahora: () => ahora,
        setTimeout: (fn: () => void, ms: number) => {
          const id = siguiente++;
          pendientes.push({ id, fn, ms });
          return id;
        },
        clearTimeout: (id: unknown) => {
          const i = pendientes.findIndex((p) => p.id === id);
          if (i >= 0) pendientes.splice(i, 1);
        },
      },
      pendientes,
      avanzar(ms: number) {
        ahora += ms;
        const p = pendientes.shift();
        p?.fn();
      },
    };
  }

  it("ya pasado el fin (una carga de antes del fin abierta después): adopta la hoja al montar", () => {
    const r = relojFalso(PRIMERO_SIN + 20 * 60_000);
    const aplicar = vi.fn();
    programarFinDeOferta(aplicar, r.reloj);
    expect(aplicar).toHaveBeenCalledTimes(1);
    expect(r.pendientes).toHaveLength(0);
  });

  it("antes del fin: programa el temporizador justo hasta el fin, y al cruzarlo adopta la hoja", () => {
    const r = relojFalso(PRIMERO_SIN - 10 * 60_000);
    const aplicar = vi.fn();
    programarFinDeOferta(aplicar, r.reloj);
    expect(aplicar).not.toHaveBeenCalled();
    expect(r.pendientes[0]!.ms).toBe(10 * 60_000);
    r.avanzar(10 * 60_000);
    expect(aplicar).toHaveBeenCalledTimes(1);
  });

  it("⛔ con más de 24,8 días por delante no desborda setTimeout (que dispararía en el acto): espera el tope y vuelve a mirar", () => {
    const r = relojFalso(EN_PLAZO);
    const aplicar = vi.fn();
    programarFinDeOferta(aplicar, r.reloj);
    expect(FIN_DE_LA_OFERTA - EN_PLAZO).toBeGreaterThan(ESPERA_MAXIMA_MS);
    expect(r.pendientes[0]!.ms).toBe(ESPERA_MAXIMA_MS);
    r.avanzar(ESPERA_MAXIMA_MS);
    expect(aplicar).not.toHaveBeenCalled();
    expect(r.pendientes[0]!.ms).toBe(FIN_DE_LA_OFERTA - EN_PLAZO - ESPERA_MAXIMA_MS);
  });

  it("adoptarHojaDelFin adopta la hoja una sola vez por documento, aunque la haya puesto ya el guion", () => {
    class HojaFalsa {
      css = "";
      replaceSync(css: string) {
        this.css = css;
      }
    }
    const doc = { adoptedStyleSheets: [] as CSSStyleSheet[] };
    const win: Record<string, unknown> = {};
    const crear = () => new HojaFalsa() as unknown as CSSStyleSheet;
    adoptarHojaDelFin(doc, win, crear);
    adoptarHojaDelFin(doc, win, crear);
    expect(doc.adoptedStyleSheets).toHaveLength(1);
    expect((doc.adoptedStyleSheets[0] as unknown as HojaFalsa).css).toContain(`.${CLASE_SOLO_OFERTA}{display:none!important}`);
    const yaPuesta = { adoptedStyleSheets: [] as CSSStyleSheet[] };
    adoptarHojaDelFin(yaPuesta, { [CLAVE_FIN_DE_OFERTA]: 1 }, crear);
    expect(yaPuesta.adoptedStyleSheets).toHaveLength(0);
  });
});

describe("el código de la oferta se reconoce aunque se borre la variable", () => {
  it("por su id, o por la marca oferta=black_friday_2026 en el código o en su cupón", () => {
    expect(esLaPromocionDeLaOferta({ id: "promo_1BlackFriday85" }, null, CON_VARIABLE)).toBe(true);
    expect(esLaPromocionDeLaOferta({ id: "promo_otro", metadata: { oferta: "black_friday_2026" } }, null, SIN_VARIABLE)).toBe(true);
    expect(esLaPromocionDeLaOferta({ id: "promo_otro" }, { metadata: { oferta: "black_friday_2026" } }, SIN_VARIABLE)).toBe(true);
    expect(esLaPromocionDeLaOferta({ id: "promo_probadores" }, { percent_off: 100, duration: "forever" }, CON_VARIABLE)).toBe(false);
  });
});

describe("un código propio gana a la oferta solo si no deja peor al comprador", () => {
  it("personal (restringido a ese cliente): gana siempre", () => {
    expect(codigoPropioGanaALaOferta({ percent_off: 10, duration: "once" }, true)).toBe(true);
    expect(codigoPropioGanaALaOferta(null, true)).toBe(true);
  });
  it("el de los probadores (100 %, para siempre) gana; uno igual de 6 meses también", () => {
    expect(codigoPropioGanaALaOferta({ percent_off: 100, duration: "forever" }, false)).toBe(true);
    expect(codigoPropioGanaALaOferta({ percent_off: 85, duration: "repeating", duration_in_months: 6 }, false)).toBe(true);
  });
  it("uno peor, más corto, de una sola factura o de importe fijo: gana la oferta", () => {
    expect(codigoPropioGanaALaOferta({ percent_off: 20, duration: "forever" }, false)).toBe(false);
    expect(codigoPropioGanaALaOferta({ percent_off: 100, duration: "once" }, false)).toBe(false);
    expect(codigoPropioGanaALaOferta({ percent_off: 90, duration: "repeating", duration_in_months: 3 }, false)).toBe(false);
    expect(codigoPropioGanaALaOferta({ percent_off: null, duration: "forever" }, false)).toBe(false);
  });
});

describe("el portal sin cambio de precio, mientras dura lo rebajado de una suscripción con la oferta", () => {
  const ALTA = Date.parse("2026-12-01T10:00:00Z") / 1000;
  const conOferta = (interval: "month" | "year") => ({
    status: "active",
    start_date: ALTA,
    metadata: { oferta: "black_friday_2026" },
    items: { data: [{ price: { recurring: { interval } } }] },
  });
  it("mensual: dentro de sus 6 meses, sí; pasados (más un día de margen), no", () => {
    expect(portalSinCambioDePrecio(conOferta("month"), Date.parse("2027-04-25T10:00:00Z"))).toBe(true);
    expect(portalSinCambioDePrecio(conOferta("month"), Date.parse("2027-06-01T12:00:00Z"))).toBe(true);
    expect(portalSinCambioDePrecio(conOferta("month"), Date.parse("2027-06-02T10:00:01Z"))).toBe(false);
  });
  it("anual: todo el primer año que cubrió su primera factura", () => {
    expect(portalSinCambioDePrecio(conOferta("year"), Date.parse("2027-08-01T10:00:00Z"))).toBe(true);
    expect(portalSinCambioDePrecio(conOferta("year"), Date.parse("2027-12-02T10:00:01Z"))).toBe(false);
  });
  it("sin la oferta, o ya cancelada: el portal de siempre; sin fecha de alta, restringido", () => {
    expect(portalSinCambioDePrecio({ ...conOferta("month"), metadata: {} }, Date.parse("2027-01-01T00:00:00Z"))).toBe(false);
    expect(portalSinCambioDePrecio({ ...conOferta("month"), status: "canceled" }, Date.parse("2027-01-01T00:00:00Z"))).toBe(false);
    expect(portalSinCambioDePrecio({ ...conOferta("month"), start_date: null }, Date.parse("2030-01-01T00:00:00Z"))).toBe(true);
  });
});
