import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";

import { CONSOLA } from "@/lib/startups/consola";

/**
 * EL −85 % Y UNTWICE FOR STARTUPS NO SE MEZCLAN, Y EL PROGRAMA ESTÁ ABIERTO
 * (decisión del CEO del 14-12-2026, «TIENE QUE ACTIVARSE YA»; sustituye a D8).
 *
 * D8 esperaba al 1-1-2027 porque las condiciones publicadas del −85 % valen
 * para «new Pro or Team subscriptions started from your account until…», y una
 * activación del programa en diciembre lo sería. Al abrir ya, se aplica la
 * alternativa que D8 dejó escrita: las condiciones dicen, en los 12 idiomas
 * y también en la nota del panel que va junto a los botones de pago, que la
 * oferta no se aplica a las suscripciones activadas con UnTwice for Startups. (Que el checkout del vale no lleva ni descuento ni códigos lo
 * prueba app/api/checkout-startups.test.ts.)
 */

const DIR = new URL(".", import.meta.url).pathname;
const LOCALES = ["ca", "de", "en", "es", "fr", "id", "it", "nl", "pl", "pt", "tr", "vi"] as const;

type Arbol = { [k: string]: string | Arbol };
const cargar = (loc: string) => JSON.parse(readFileSync(`${DIR}${loc}.json`, "utf8")) as Arbol;
const en = (a: Arbol, ruta: string) => ruta.split(".").reduce<string | Arbol>((o, k) => (o as Arbol)[k]!, a);
function textos(o: string | Arbol): string[] {
  return typeof o === "string" ? [o] : Object.values(o).flatMap(textos);
}

describe("las condiciones del −85 % dejan fuera a UnTwice for Startups", () => {
  // Las dos notas de condiciones de la app. `offerNote` es la que se ve de
  // verdad: sale en el panel, junto a los botones de pago. `offer.until` es el
  // párrafo de /pricing, que en producción redirige a untwice.com (allí la
  // frase la pone el repositorio de la web); se mantiene igual por coherencia.
  const NOTA = "dashboard.accountPlanStrip.offerNote";
  const HASTA = "pricingPage.offer.until";

  it("en y es lo dicen con la frase acordada: al final del párrafo «hasta cuándo» y en la nota del panel, antes del enlace", () => {
    expect(en(cargar("en"), HASTA)).toMatch(
      /or your first year\. Does not apply to subscriptions activated through UnTwice for Startups\.$/,
    );
    expect(en(cargar("es"), HASTA)).toMatch(
      /o de su primer año\. No se aplica a las suscripciones activadas a través de UnTwice for Startups\.$/,
    );
    expect(en(cargar("en"), NOTA)).toContain(
      "Does not stack with other codes. Does not apply to subscriptions activated through UnTwice for Startups. <terms>",
    );
    expect(en(cargar("es"), NOTA)).toContain(
      "No se acumula con otros códigos. No se aplica a las suscripciones activadas a través de UnTwice for Startups. <terms>",
    );
  });

  it.each(LOCALES)("%s: el párrafo «hasta cuándo» nombra el programa una vez, sin traducir, en su última frase", (loc) => {
    const hasta = en(cargar(loc), HASTA) as string;
    expect(hasta.split("UnTwice for Startups")).toHaveLength(2);
    // Es la última frase: así «desde ese momento» sigue pegado a la fecha.
    const frases = hasta.split(". ");
    const ultima = frases[frases.length - 1]!;
    expect(ultima).toContain("UnTwice for Startups");
    expect(ultima).not.toContain("{");
    expect(ultima.endsWith(".")).toBe(true);
  });

  it.each(LOCALES)("%s: la nota del panel, junto a los botones de pago, nombra el programa una vez y antes del enlace a las condiciones", (loc) => {
    const nota = en(cargar(loc), NOTA) as string;
    expect(nota.split("UnTwice for Startups")).toHaveLength(2);
    const frase = nota.split(". ").find((f) => f.includes("UnTwice for Startups"))!;
    expect(frase).not.toContain("{");
    expect(nota.indexOf("{until}")).toBeLessThan(nota.indexOf("UnTwice for Startups"));
    expect(nota.indexOf("UnTwice for Startups")).toBeLessThan(nota.indexOf("<terms>"));
  });

  it("la frase está traducida: fuera del inglés no queda la inglesa", () => {
    const inglesa = "Does not apply to subscriptions activated through";
    for (const loc of LOCALES) {
      for (const ruta of [HASTA, NOTA]) {
        expect((en(cargar(loc), ruta) as string).includes(inglesa), `${loc} ${ruta}`).toBe(loc === "en");
      }
    }
  });
});

describe("el programa está abierto: ningún texto de la consola manda esperar a enero", () => {
  it("la apertura ya no es el 1-1-2027", () => {
    expect(new Date(CONSOLA.aperturaMs).toISOString()).toBe("2026-12-14T00:00:00.000Z");
  });

  it.each(LOCALES)("%s: la consola no nombra 2027 ni enero como fecha de envío", (loc) => {
    for (const t of textos(en(cargar(loc), "startupsConsola"))) {
      expect(t).not.toMatch(/2027/);
    }
  });
});
