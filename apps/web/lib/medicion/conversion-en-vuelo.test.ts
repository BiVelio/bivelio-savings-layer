import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { enviarConversionRegistro } from "@/app/components/ConversionRegistro";
import {
  ESPERA_MAXIMA_MS,
  alClicEnLaPagina,
  conversionEnVuelo,
  esperarALaConversion,
  hayConversionEnVuelo,
  olvidarConversiones,
  retenerElClic,
} from "./conversion-en-vuelo";

/**
 * «CONTINUAR» JUSTO DESPUÉS DE «ACEPTAR» NO PIERDE LA CONVERSIÓN (auditoría
 * del 10-12, ADS-M2). En /signup/success la conversión se envía al aceptar,
 * pero gtag.js aún tiene que llegar; quien pulsaba «Continuar» enseguida se
 * iba antes, y la marca de sessionStorage, puesta antes de enviar, impedía
 * reintentarlo. Ahora la marca va en el `event_callback` de gtag y
 * «Continuar» espera a ese aviso, como mucho 1,5 s.
 */

const APP_WEB = fileURLToPath(new URL("../../", import.meta.url));
const leer = (f: string) => readFileSync(`${APP_WEB}${f}`, "utf8");

const NORMAL = { defaultPrevented: false, button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false };

beforeEach(() => {
  olvidarConversiones();
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("la conversión en vuelo", () => {
  it("la marca se pone cuando gtag confirma el envío, no antes, y una sola vez", () => {
    const marca = vi.fn();
    const alSalir = conversionEnVuelo("u1", marca)!;
    expect(alSalir).toBeTypeOf("function");
    expect(hayConversionEnVuelo()).toBe(true);
    expect(marca).not.toHaveBeenCalled();
    alSalir();
    expect(marca).toHaveBeenCalledTimes(1);
    expect(hayConversionEnVuelo()).toBe(false);
    // gtag puede llamar al callback más de una vez (su propio tope): no repite.
    alSalir();
    expect(marca).toHaveBeenCalledTimes(1);
  });

  it("en el mismo documento la misma cuenta no se envía dos veces (un efecto que se repite)", () => {
    expect(conversionEnVuelo("u1", () => {})).not.toBeNull();
    expect(conversionEnVuelo("u1", () => {})).toBeNull();
  });

  it("si la marca no se puede escribir (sessionStorage bloqueado), la conversión sale igual", () => {
    const alSalir = conversionEnVuelo("u1", () => {
      throw new Error("bloqueado");
    })!;
    expect(() => alSalir()).not.toThrow();
    expect(hayConversionEnVuelo()).toBe(false);
  });

  it("esperar: sin nada en vuelo, enseguida; con una, hasta que sale", async () => {
    let listo = false;
    void esperarALaConversion().then(() => (listo = true));
    await vi.advanceTimersByTimeAsync(0);
    expect(listo).toBe(true);

    const alSalir = conversionEnVuelo("u1", () => {})!;
    listo = false;
    void esperarALaConversion().then(() => (listo = true));
    await vi.advanceTimersByTimeAsync(300);
    expect(listo).toBe(false);
    alSalir();
    await vi.advanceTimersByTimeAsync(0);
    expect(listo).toBe(true);
  });

  it("esperar tiene tope: si gtag.js no llega nunca (un bloqueador), a los 1,5 s se sigue", async () => {
    expect(ESPERA_MAXIMA_MS).toBe(1500);
    conversionEnVuelo("u1", () => {});
    let listo = false;
    void esperarALaConversion().then(() => (listo = true));
    await vi.advanceTimersByTimeAsync(ESPERA_MAXIMA_MS - 1);
    expect(listo).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(listo).toBe(true);
  });

  it("solo se retiene un clic normal, con «Aceptar» vigente y una conversión en vuelo", () => {
    expect(retenerElClic(NORMAL, true)).toBe(false); // nada en vuelo
    const alSalir = conversionEnVuelo("u1", () => {})!;
    expect(retenerElClic(NORMAL, true)).toBe(true);
    expect(retenerElClic(NORMAL, false)).toBe(false);
    for (const otro of [{ defaultPrevented: true }, { button: 1 }, { metaKey: true }, { ctrlKey: true }, { shiftKey: true }, { altKey: true }]) {
      expect(retenerElClic({ ...NORMAL, ...otro }, true), JSON.stringify(otro)).toBe(false);
    }
    alSalir();
    expect(retenerElClic(NORMAL, true)).toBe(false);
  });
});

/**
 * Lo que hace la página, con dobles del DOM (la suite corre en Node): un clic
 * que se puede anular, un `<a>` que dice qué contiene y un gtag que apunta lo
 * que recibe y no llama a su `event_callback` hasta que la prueba quiere.
 */
function clicEn(target: object) {
  return {
    ...NORMAL,
    target: target as EventTarget,
    preventDefault() {
      this.defaultPrevented = true;
    },
  };
}
const DENTRO = { nodo: "el texto de «Continuar»" };
const AL_LADO = { nodo: "un botón del aviso de cookies, junto a «Continuar»" };
const HREF = "https://app.untwice.com/es/dashboard";
const ENLACE = { href: HREF, contains: (otro: unknown) => otro === DENTRO || otro === ENLACE };

describe("«Continuar» con la conversión en vuelo (el clic de verdad)", () => {
  it("un clic DENTRO del enlace se retiene y se va en cuanto gtag confirma el envío, sin esperar al tope", async () => {
    const alSalir = conversionEnVuelo("u1", () => {})!;
    const irA = vi.fn();
    for (const target of [DENTRO, ENLACE]) {
      const clic = clicEn(target);
      expect(alClicEnLaPagina(ENLACE, clic, true, irA)).toBe(true);
      expect(clic.defaultPrevented).toBe(true);
    }
    await vi.advanceTimersByTimeAsync(300);
    expect(irA).not.toHaveBeenCalled();
    // gtag confirma (el `event_callback`): se va ya, a 300 ms, no a los 1,5 s.
    alSalir();
    await vi.advanceTimersByTimeAsync(0);
    expect(irA).toHaveBeenCalledTimes(2);
    expect(irA).toHaveBeenCalledWith(HREF);
  });

  it("si gtag no confirma nunca (un bloqueador), se va a los 1,5 s", async () => {
    conversionEnVuelo("u1", () => {});
    const irA = vi.fn();
    alClicEnLaPagina(ENLACE, clicEn(DENTRO), true, irA);
    await vi.advanceTimersByTimeAsync(ESPERA_MAXIMA_MS - 1);
    expect(irA).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(irA).toHaveBeenCalledTimes(1);
  });

  it("un clic FUERA del enlace sigue su curso, aunque haya una conversión en vuelo", async () => {
    conversionEnVuelo("u1", () => {});
    const irA = vi.fn();
    const clic = clicEn(AL_LADO);
    expect(alClicEnLaPagina(ENLACE, clic, true, irA)).toBe(false);
    expect(clic.defaultPrevented).toBe(false);
    await vi.advanceTimersByTimeAsync(ESPERA_MAXIMA_MS * 2);
    expect(irA).not.toHaveBeenCalled();
  });

  it("sin conversión en vuelo, sin «Aceptar» o sin enlace, el clic sigue su curso", async () => {
    const irA = vi.fn();
    const sinNada = clicEn(DENTRO);
    expect(alClicEnLaPagina(ENLACE, sinNada, true, irA)).toBe(false);
    expect(sinNada.defaultPrevented).toBe(false);
    conversionEnVuelo("u1", () => {});
    const sinConsentimiento = clicEn(DENTRO);
    expect(alClicEnLaPagina(ENLACE, sinConsentimiento, false, irA)).toBe(false);
    expect(sinConsentimiento.defaultPrevented).toBe(false);
    const sinEnlace = clicEn(DENTRO);
    expect(alClicEnLaPagina(null, sinEnlace, true, irA)).toBe(false);
    expect(sinEnlace.defaultPrevented).toBe(false);
    const conCtrl = { ...clicEn(DENTRO), ctrlKey: true };
    expect(alClicEnLaPagina(ENLACE, conCtrl, true, irA)).toBe(false);
    await vi.advanceTimersByTimeAsync(ESPERA_MAXIMA_MS * 2);
    expect(irA).not.toHaveBeenCalled();
  });
});

describe("el envío de la conversión (ConversionRegistro, con un gtag de mentira)", () => {
  function almacenDePrueba() {
    const datos = new Map<string, string>();
    return { datos, almacen: { getItem: (k: string) => datos.get(k) ?? null, setItem: (k: string, v: string) => void datos.set(k, v) } };
  }
  function gtagDePrueba() {
    const llamadas: unknown[][] = [];
    return { llamadas, gtag: (...a: unknown[]) => void llamadas.push(a) };
  }

  it("envía con event_callback; la marca NO está hasta que gtag llama al callback, y entonces sí", () => {
    const { datos, almacen } = almacenDePrueba();
    const { llamadas, gtag } = gtagDePrueba();
    enviarConversionRegistro("u1", gtag, () => almacen);
    expect(llamadas).toHaveLength(1);
    const [evento, nombre, datosDelEvento] = llamadas[0] as [string, string, Record<string, unknown>];
    expect([evento, nombre]).toEqual(["event", "conversion"]);
    expect(datosDelEvento).toMatchObject({ send_to: "AW-18425303387/EoOQCI6C4OwcENui79FE", value: 1.0, currency: "USD", transaction_id: "u1" });
    // gtag aún no ha confirmado: sin marca y en vuelo.
    expect(datos.has("bv_conv_registro_u1")).toBe(false);
    expect(hayConversionEnVuelo()).toBe(true);
    (datosDelEvento.event_callback as () => void)();
    expect(datos.get("bv_conv_registro_u1")).toBe("1");
    expect(hayConversionEnVuelo()).toBe(false);
  });

  it("con la marca ya puesta (vuelta atrás en la misma pestaña) no se envía", () => {
    const { datos, almacen } = almacenDePrueba();
    datos.set("bv_conv_registro_u1", "1");
    const { llamadas, gtag } = gtagDePrueba();
    enviarConversionRegistro("u1", gtag, () => almacen);
    expect(llamadas).toHaveLength(0);
    expect(hayConversionEnVuelo()).toBe(false);
  });

  it("sin confirmación, un segundo efecto en el mismo documento no la repite ni pone la marca", () => {
    const { datos, almacen } = almacenDePrueba();
    const { llamadas, gtag } = gtagDePrueba();
    enviarConversionRegistro("u1", gtag, () => almacen);
    enviarConversionRegistro("u1", gtag, () => almacen);
    expect(llamadas).toHaveLength(1);
    expect(datos.size).toBe(0);
  });

  it("con sessionStorage bloqueado se envía igual (transaction_id deduplica) y el callback no rompe", () => {
    const bloqueado = () => {
      throw new Error("bloqueado");
    };
    const { llamadas, gtag } = gtagDePrueba();
    enviarConversionRegistro("u1", gtag, bloqueado);
    expect(llamadas).toHaveLength(1);
    const datosDelEvento = llamadas[0]![2] as { event_callback: () => void };
    expect(() => datosDelEvento.event_callback()).not.toThrow();
    expect(hayConversionEnVuelo()).toBe(false);
  });
});

describe("dónde se usa", () => {
  it("ConversionRegistro, solo con «Aceptar» y gtag, envía con enviarConversionRegistro y la marca de sessionStorage", () => {
    const src = leer("app/components/ConversionRegistro.tsx");
    expect(src).toContain("enviarConversionRegistro(idTransaccion, w.gtag, () => sessionStorage);");
    expect(src.indexOf('if (consentimiento !== "granted") return;')).toBeLessThan(src.indexOf("enviarConversionRegistro(idTransaccion, w.gtag"));
    expect(src.indexOf("if (!w.gtag) return;")).toBeLessThan(src.indexOf("enviarConversionRegistro(idTransaccion, w.gtag"));
    // La única escritura de la marca es la del callback.
    expect(src.match(/\.setItem\(/g)).toHaveLength(1);
  });

  it("«Continuar» de /signup/success es el mismo enlace, que espera a la conversión en vuelo antes de irse", () => {
    const pagina = leer("app/[locale]/signup/success/page.tsx");
    expect(pagina).toContain('<ContinuarTrasLaConversion className="btn btn-primary btn-block" href={destino}>');
    expect(pagina).not.toContain('<a className="btn btn-primary btn-block"');
    const boton = leer("app/components/acceso/ContinuarTrasLaConversion.tsx");
    // En la captura de `window`: antes que EtiquetaGoogleAds, que navegaría en el acto.
    expect(boton).toContain('window.addEventListener("click", alClic, true);');
    // El clic lo decide alClicEnLaPagina (probado arriba), con el enlace de verdad y la elección vigente.
    expect(boton).toContain('alClicEnLaPagina(enlace.current, e, eleccionActual() === "granted", (destino) => location.assign(destino));');
    expect(boton).toContain("<a ref={enlace} className={className} href={href}>");
    // Sin cortar la propagación: MedicionWeb lo cuenta igual, y EtiquetaGoogleAds lo ve ya anulado.
    expect(boton).not.toContain("stopPropagation");
    expect(leer("app/components/EtiquetaGoogleAds.tsx")).toContain("if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;");
  });
});
