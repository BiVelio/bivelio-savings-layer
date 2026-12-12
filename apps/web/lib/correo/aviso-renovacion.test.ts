import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { STARTUPS } from "@/lib/billing/startups";
import { enlaceDeLaCuenta, fechaDelFinal, importeDeLaRenovacion } from "@/lib/startups/avisos";

import { componerAvisoDeRenovacion, type DatosAvisoDeRenovacion } from "./aviso-renovacion";
import { escapar } from "./carcasa";
import { IDIOMAS, type Idioma } from "./invitacion";
import { AVISO_RENOVACION } from "./textos-aviso-renovacion";
import * as textosDelAnoGratis from "./textos-startups";
import { COMUNES_UNTWICE, PROPIEDAD } from "./textos-untwice";

/**
 * EL AVISO DE LA RENOVACIÓN, EN LOS DOCE IDIOMAS: «Your free year of UnTwice
 * Cloud Team ends on <fecha>. On <fecha> the Team yearly plan renews at
 * <importe> on your card unless you cancel before. Cancel any time from Manage
 * plan; cancelling before costs nothing.» Con el botón a la Cuenta.
 *
 * ICU APARTE. La fecha y el importe se formatean con el Intl de Node, que
 * cambia de una versión de ICU a otra en detalles invisibles (el espacio fino
 * de «1 290 €», el duro de «€ 1.290»). Las pruebas no escriben esas cadenas a
 * mano: las piden a las MISMAS funciones que el cron (`fechaDelFinal`,
 * `importeDeLaRenovacion`), y las dos huellas escritas a mano (en y es)
 * normalizan esos espacios. Y los textos no usan sintaxis de ICU: se rellenan
 * en una sola pasada, sin plurales que dependan de la cifra.
 */

const FIN = Math.floor(Date.parse("2028-01-04T23:59:59Z") / 1000);
const TEAM = { fijaCentimos: 129_000, asientosIncluidos: 10, asientoCentimos: 12_000, currency: "eur" };

function datos(idioma: Idioma, o: Partial<DatosAvisoDeRenovacion> = {}): DatosAvisoDeRenovacion {
  return {
    idioma,
    fecha: fechaDelFinal(FIN, idioma),
    importe: importeDeLaRenovacion(TEAM, 10, idioma),
    asientos: 10,
    enlace: enlaceDeLaCuenta(idioma),
    avisos: STARTUPS.diasDeAviso,
    ...o,
  };
}

/** Los espacios que ICU pone donde quiere (normal, duro, fino) cuentan como uno. */
const plano = (s: string) => s.replace(/[  ]/g, " ");

/** La etiqueta del botón «Gestionar plan» de la app, en ese idioma, sin la flecha. */
function etiquetaDeGestionarPlan(idioma: Idioma): string {
  const m = JSON.parse(readFileSync(new URL(`../../messages/${idioma}.json`, import.meta.url), "utf8")) as {
    dashboard: { accountPlanStrip: { managePlan: string } };
  };
  return m.dashboard.accountPlanStrip.managePlan.replace(/\s*→\s*$/, "");
}

describe("el aviso de la renovación, en los doce idiomas", () => {
  it("los doce idiomas tienen su texto, sin campos vacíos", () => {
    expect(Object.keys(AVISO_RENOVACION).sort()).toEqual([...IDIOMAS].sort());
    for (const idioma of IDIOMAS) {
      for (const [campo, valor] of Object.entries(AVISO_RENOVACION[idioma])) expect(valor.trim().length, `${idioma}.${campo}`).toBeGreaterThan(5);
    }
  });

  for (const idioma of IDIOMAS) {
    it(`${idioma}: la fecha, el importe, los asientos, la tarjeta, cómo cancelar («${etiquetaDeGestionarPlan(idioma)}»), el botón a la Cuenta y nada sin rellenar`, () => {
      const d = datos(idioma);
      const c = componerAvisoDeRenovacion(d);
      const t = AVISO_RENOVACION[idioma];
      for (const parte of [c.asunto, c.html, c.texto]) {
        // Nada sin rellenar, nada roto: ni una ficha, ni una llave suelta, ni sintaxis de ICU.
        expect(parte).not.toMatch(/undefined|NaN|\[object|\{[a-z]+\}/);
        expect(parte.replace(/<style>[\s\S]*?<\/style>/g, "")).not.toMatch(/[{}]/);
        expect(parte).toContain(d.fecha);
        // La trampa de siempre (textos-untwice.ts): ni otros productos ni «suite».
        expect(parte).not.toMatch(/Shield|Privacy|suite/i);
        // Nada de lo de antes de #688 ni del cargo de prueba pendiente del CEO.
        expect(parte).not.toMatch(/Measure|0[.,]50/);
      }
      expect(c.asunto).toBe(t.asunto.replace("{fecha}", d.fecha));
      for (const parte of [c.html, c.texto]) {
        expect(parte).toContain(d.importe.replace(/&/g, "&amp;"));
        expect(parte).toMatch(/\b10\b/);
        expect(parte).toContain("support@bivelio.com");
        // Por qué le llega: los días de STARTUPS.diasDeAviso, por parámetro.
        expect(parte).toMatch(/\b30\b[^.]*\b7\b/);
      }
      // La fecha sale en el cuerpo DOS veces (acaba / se renueva) y en «cancelar» otra.
      expect(c.texto.split(d.fecha).length - 1).toBeGreaterThanOrEqual(3);
      // «Gestionar plan»: la MISMA etiqueta que el botón de la app en ese idioma.
      expect(t.cancelar).toContain(etiquetaDeGestionarPlan(idioma));
      expect(c.texto).toContain(etiquetaDeGestionarPlan(idioma));
      // Los textos no escriben cifras a mano: llegan por parámetro.
      for (const [campo, valor] of Object.entries(t)) expect(valor.replace(/support@bivelio\.com/, ""), `${idioma}.${campo}`).not.toMatch(/\d/);
      expect(t.porQue).toContain("{primero}");
      expect(t.porQue).toContain("{ultimo}");
      // El botón: la página de Cuenta en app.untwice.com, en su idioma; y el enlace entero en el texto plano.
      expect(c.html).toContain(`href="https://app.untwice.com/${idioma}/dashboard/account"`);
      expect(c.texto).toContain(`${t.boton}:\nhttps://app.untwice.com/${idioma}/dashboard/account`);
      expect(c.html).toContain(`lang="${idioma}"`);
      expect(c.texto.startsWith(`${t.titulo.replace("{fecha}", d.fecha)}\n`)).toBe(true);
      expect(c.html).toContain(`<b>${escapar(d.fecha)}</b>`);
      expect(c.html).toContain(`<b>${escapar(d.importe)}</b>`);
      expect(Buffer.byteLength(c.html)).toBeLessThan(30 * 1024);
    });
  }

  it("la huella del texto en inglés y en español (la plantilla entera)", () => {
    const en = plano(componerAvisoDeRenovacion(datos("en")).texto.split("\n—\n")[0]!);
    expect(en).toBe(
      [
        "Your free year ends on January 4, 2028",
        "",
        "Your free year of UnTwice Cloud Team ends on January 4, 2028. On January 4, 2028 the Team yearly plan renews automatically at €1,290 a year for 10 seats, charged to your card, unless you cancel before.",
        "",
        "Cancel any time from “Manage plan” on your Account page: Team stays until January 4, 2028, and cancelling before costs nothing.",
        "",
        "Go to my Account:\nhttps://app.untwice.com/en/dashboard/account",
        "",
        "Want to keep Team? You don't need to do anything.",
        "We remind you 30 and 7 days before the renewal, as we told you when you activated it.",
        "Questions? Write to support@bivelio.com.",
        "",
      ].join("\n"),
    );
    const es = plano(componerAvisoDeRenovacion(datos("es")).texto.split("\n—\n")[0]!);
    expect(es).toBe(
      [
        "Tu año gratis termina el 4 de enero de 2028",
        "",
        "Tu año gratis de UnTwice Cloud Team termina el 4 de enero de 2028. El 4 de enero de 2028, el plan Team anual se renueva automáticamente a 1.290 € al año por 10 asientos y se cobra en tu tarjeta, salvo que lo canceles antes.",
        "",
        "Puedes cancelarlo cuando quieras en «Gestionar plan», en tu página de Cuenta: Team sigue hasta el 4 de enero de 2028 y, si lo cancelas antes, no pagas nada.",
        "",
        "Ir a mi Cuenta:\nhttps://app.untwice.com/es/dashboard/account",
        "",
        "¿Quieres seguir con Team? No tienes que hacer nada.",
        "Te lo recordamos 30 y 7 días antes de la renovación, como te dijimos al activarlo.",
        "¿Dudas? Escribe a support@bivelio.com.",
        "",
      ].join("\n"),
    );
    expect(plano(componerAvisoDeRenovacion(datos("en")).asunto)).toBe("Your free year of UnTwice Cloud Team ends on January 4, 2028");
  });

  // La fecha larga empieza por la cifra a secas: en it y ca un artículo pegado delante sale mal según el día
  // («il 8», «del 11», «al 1»: serían l’8, dell’11, a l’1). Y en francés el día 1 es «1er».
  const DIAS_TRAMPA = ["2028-01-01", "2028-01-08", "2028-01-11"];
  const MAL_PEGADO: Partial<Record<Idioma, RegExp>> = {
    it: /(?:^|[\s>(])(?:il|Il|del|al|dal|nel|sul|entro il)\s+(?:<b>)?(?:1|8|11)\s/m,
    ca: /(?:^|[\s>(])(?:el|El|del|al|pel)\s+(?:<b>)?(?:1|8|11)\s/m,
    fr: /(?:^|[\s>(])1 janvier/m,
  };
  for (const [idioma, mal] of Object.entries(MAL_PEGADO) as [Idioma, RegExp][]) {
    it(`${idioma}: la fecha de los días 1, 8 y 11 sin artículo pegado (ni «1 janvier»)`, () => {
      for (const dia of DIAS_TRAMPA) {
        const fecha = fechaDelFinal(Math.floor(Date.parse(`${dia}T23:59:59Z`) / 1000), idioma);
        const c = componerAvisoDeRenovacion(datos(idioma, { fecha }));
        for (const parte of [c.asunto, c.html, c.texto]) expect(plano(parte), `${idioma} ${dia}`).not.toMatch(mal);
        // Y las plantillas no ponen el artículo justo delante de `{fecha}` en ningún campo.
        for (const [campo, valor] of Object.entries(AVISO_RENOVACION[idioma])) {
          expect(valor, `${idioma}.${campo}`).not.toMatch(/\b(?:il|Il|del|al|dal|el|El|pel)\s+(?:<b>)?\{fecha\}/);
        }
      }
    });
  }

  it("lo que dicen de verdad: «il giorno 8 gennaio», «el dia 1 de gener», «le 1er janvier»", () => {
    const fin = (dia: string) => Math.floor(Date.parse(`${dia}T23:59:59Z`) / 1000);
    const it8 = componerAvisoDeRenovacion(datos("it", { fecha: fechaDelFinal(fin("2028-01-08"), "it") }));
    expect(plano(it8.asunto)).toBe("Il tuo anno gratuito di UnTwice Cloud Team termina il giorno 8 gennaio 2028");
    expect(plano(it8.texto)).toContain("fino al giorno 8 gennaio 2028");
    const ca1 = componerAvisoDeRenovacion(datos("ca", { fecha: fechaDelFinal(fin("2028-01-01"), "ca") }));
    expect(plano(ca1.asunto)).toBe("El teu any gratuït d’UnTwice Cloud Team s’acaba el dia 1 de gener del 2028");
    expect(plano(ca1.texto)).toContain("fins al dia 1 de gener del 2028");
    const fr1 = componerAvisoDeRenovacion(datos("fr", { fecha: fechaDelFinal(fin("2028-01-01"), "fr") }));
    expect(plano(fr1.asunto)).toBe("Votre année gratuite d’UnTwice Cloud Team se termine le 1er janvier 2028");
    expect(plano(fr1.texto)).toContain("jusqu’au 1er janvier 2028");
  });

  it("el pie de UnTwice: el lema una vez, untwice.com y la línea legal de BiVelio Inc", () => {
    for (const idioma of IDIOMAS) {
      const c = componerAvisoDeRenovacion(datos(idioma));
      expect(c.html, idioma).toContain("EIN 35-2973094");
      expect(c.texto, idioma).toContain(PROPIEDAD[idioma]);
      expect(c.texto, idioma).toMatch(/BiVelio Inc/);
      expect(c.html.split(escapar(COMUNES_UNTWICE[idioma].lema)).length - 1, idioma).toBe(1);
      expect(c.html, idioma).toContain(">untwice.com</a>");
    }
  });

  it("todo lo variable va escapado en el HTML (aunque hoy todo sea nuestro) y sin escapar en el texto plano", () => {
    const c = componerAvisoDeRenovacion(datos("en", { fecha: "<i>x</i> & {importe}", importe: "$& €1" }));
    expect(c.html).not.toContain("<i>x</i>");
    expect(c.html).toContain("&lt;i&gt;x&lt;/i&gt; &amp; {importe}");
    // Una sola pasada: el «{importe}» que traía la fecha no se vuelve a sustituir, ni «$&» se lee como patrón.
    expect(c.texto).toContain("<i>x</i> & {importe}");
    expect(c.texto).toContain("$& €1");
  });

  it("no recibe nada del programa ni del socio: lo que pinta no puede llevar el nombre de una comunidad", () => {
    const c = componerAvisoDeRenovacion({ ...datos("en"), ...({ socio: "NOMBRE-PRIVADO-CENTINELA", comunidad: "NOMBRE-PRIVADO-CENTINELA" } as object) });
    expect(c.html + c.texto + c.asunto).not.toContain("NOMBRE-PRIVADO-CENTINELA");
  });

  it("es OTRO correo que el del año gratis: la consola sigue teniendo uno solo", () => {
    expect(Object.keys(textosDelAnoGratis).sort()).toEqual(["ANO_GRATIS"]);
  });
});
