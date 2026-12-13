import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { STARTUPS } from "@/lib/billing/startups";
import { enlaceDeLaCuenta, fechaDelFinal, importeDeLaRenovacion } from "@/lib/startups/avisos";

import { componerAvisoDeRenovacion, type DatosAvisoDeRenovacion } from "./aviso-renovacion";
import { escapar } from "./carcasa";
import { IDIOMAS, type Idioma } from "./invitacion";
import { IDIOMA_DEL_CORREO } from "./startups";
import { AVISO_RENOVACION } from "./textos-aviso-renovacion";
import * as textosDelAnoGratis from "./textos-startups";
import { COMUNES_UNTWICE, PROPIEDAD } from "./textos-untwice";

/**
 * EL AVISO DE LA RENOVACIÓN, SOLO EN INGLÉS (decisión del CEO del 12-12-2026:
 * «la carta hazla en inglés TODO»): «Your free year of UnTwice Cloud Team ends
 * on <fecha>. On <fecha> the Team yearly plan renews at <importe> on your card
 * unless you cancel before. You can cancel free of charge from Manage plan up
 * to the day before the charge; once the second year has been charged, it
 * isn't refunded.» (decisión A del CEO del 13-12-2026). Con el botón a la
 * Cuenta, en el idioma de quien lo recibe: es lo ÚNICO que cambia con su idioma.
 *
 * ICU APARTE. La fecha y el importe se formatean con el Intl de Node, que
 * cambia de una versión de ICU a otra en detalles invisibles (el espacio fino,
 * el duro). Las pruebas no escriben esas cadenas a mano: las piden a las
 * MISMAS funciones que el cron (`fechaDelFinal`, `importeDeLaRenovacion`), y
 * la huella escrita a mano normaliza esos espacios. Y los textos no usan
 * sintaxis de ICU: se rellenan en una sola pasada, sin plurales que dependan
 * de la cifra.
 */

const FIN = Math.floor(Date.parse("2028-01-04T23:59:59Z") / 1000);
const TEAM = { fijaCentimos: 129_000, asientosIncluidos: 10, asientoCentimos: 12_000, currency: "eur" };

function datos(o: Partial<DatosAvisoDeRenovacion> = {}): DatosAvisoDeRenovacion {
  return {
    fecha: fechaDelFinal(FIN),
    importe: importeDeLaRenovacion(TEAM, 10),
    asientos: 10,
    enlace: enlaceDeLaCuenta("en"),
    avisos: STARTUPS.diasDeAviso,
    ...o,
  };
}

/** Los espacios que ICU pone donde quiere (normal, duro, fino) cuentan como uno. */
const plano = (s: string) => s.replace(/[  ]/g, " ");

/** La etiqueta del botón «Manage plan» de la app en inglés, sin la flecha. */
function etiquetaDeGestionarPlan(): string {
  const m = JSON.parse(readFileSync(new URL("../../messages/en.json", import.meta.url), "utf8")) as {
    dashboard: { accountPlanStrip: { managePlan: string } };
  };
  return m.dashboard.accountPlanStrip.managePlan.replace(/\s*→\s*$/, "");
}

describe("el aviso de la renovación, SOLO en inglés", () => {
  it("una sola plantilla, la inglesa, sin campos vacíos: ni una por idioma ni otro idioma del correo", () => {
    expect(IDIOMA_DEL_CORREO).toBe("en");
    for (const idioma of IDIOMAS) expect(AVISO_RENOVACION, idioma).not.toHaveProperty(idioma);
    for (const [campo, valor] of Object.entries(AVISO_RENOVACION)) expect(valor.trim().length, campo).toBeGreaterThan(5);
  });

  it(`la fecha, el importe, los asientos, la tarjeta, cómo cancelar («${etiquetaDeGestionarPlan()}»), el botón a la Cuenta y nada sin rellenar`, () => {
    const d = datos({ enlace: enlaceDeLaCuenta("es") });
    const c = componerAvisoDeRenovacion(d);
    const t = AVISO_RENOVACION;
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
    // “Manage plan”: la MISMA etiqueta que el botón de la app en inglés.
    expect(t.cancelar).toContain(etiquetaDeGestionarPlan());
    expect(c.texto).toContain(etiquetaDeGestionarPlan());
    // Decisión A del CEO (13-12-2026): gratis hasta el día antes del cobro, «antes del
    // <fecha>», y el segundo año, una vez cobrado, no se reembolsa. Ni «any time».
    expect(t.cancelar).toContain("up to the day before the charge, that is, before {fecha}");
    expect(t.cancelar).toContain("Once the second year has been charged, it isn't refunded.");
    for (const parte of [c.html, c.texto]) expect(parte).not.toMatch(/any time/i);
    // Los textos no escriben cifras a mano: llegan por parámetro.
    for (const [campo, valor] of Object.entries(t)) expect(valor.replace(/support@bivelio\.com/, ""), campo).not.toMatch(/\d/);
    expect(t.porQue).toContain("{primero}");
    expect(t.porQue).toContain("{ultimo}");
    // El botón: la página de Cuenta en app.untwice.com, en SU idioma; y el enlace entero en el texto plano.
    expect(c.html).toContain('href="https://app.untwice.com/es/dashboard/account"');
    expect(c.texto).toContain(`${t.boton}:\nhttps://app.untwice.com/es/dashboard/account`);
    // El correo, en inglés aunque el enlace sea de /es/: la carcasa también.
    expect(c.html).toContain('lang="en"');
    expect(c.texto.startsWith(`${t.titulo.replace("{fecha}", d.fecha)}\n`)).toBe(true);
    expect(c.html).toContain(`<b>${escapar(d.fecha)}</b>`);
    expect(c.html).toContain(`<b>${escapar(d.importe)}</b>`);
    expect(Buffer.byteLength(c.html)).toBeLessThan(30 * 1024);
  });

  it("el idioma de quien lo recibe solo cambia el ENLACE: para los doce, el mismo correo en inglés", () => {
    const sinEnlace = (s: string, l: Idioma) => s.split(enlaceDeLaCuenta(l)).join("<enlace>");
    const ingles = componerAvisoDeRenovacion(datos());
    for (const idioma of IDIOMAS) {
      // Un llamador de antes que aún pasara `idioma` tampoco cambia nada.
      const c = componerAvisoDeRenovacion({ ...datos({ enlace: enlaceDeLaCuenta(idioma) }), ...({ idioma } as object) });
      expect(plano(c.asunto), idioma).toBe("Your free year of UnTwice Cloud Team ends on January 4, 2028");
      expect(c.html, idioma).toContain('lang="en"');
      expect(c.html, idioma).toContain(`href="https://app.untwice.com/${idioma}/dashboard/account"`);
      expect(sinEnlace(c.texto, idioma), idioma).toBe(sinEnlace(ingles.texto, "en"));
      expect(sinEnlace(c.html, idioma), idioma).toBe(sinEnlace(ingles.html, "en"));
    }
  });

  it("la huella del texto (la plantilla entera, en inglés)", () => {
    const en = plano(componerAvisoDeRenovacion(datos()).texto.split("\n—\n")[0]!);
    expect(en).toBe(
      [
        "Your free year ends on January 4, 2028",
        "",
        "Your free year of UnTwice Cloud Team ends on January 4, 2028. On January 4, 2028 the Team yearly plan renews automatically at €1,290 a year for 10 seats, charged to your card, unless you cancel before.",
        "",
        "You can cancel free of charge from “Manage plan” on your Account page up to the day before the charge, that is, before January 4, 2028; Team stays until that date. Once the second year has been charged, it isn't refunded.",
        "",
        "Go to my Account:\nhttps://app.untwice.com/en/dashboard/account",
        "",
        "Want to keep Team? You don't need to do anything.",
        "We remind you 30 and 7 days before the renewal, as we told you when you activated it.",
        "Questions? Write to support@bivelio.com.",
        "",
      ].join("\n"),
    );
    expect(plano(componerAvisoDeRenovacion(datos()).asunto)).toBe("Your free year of UnTwice Cloud Team ends on January 4, 2028");
  });

  it("el pie de UnTwice, en inglés: el lema una vez, untwice.com y la línea legal de BiVelio Inc", () => {
    const c = componerAvisoDeRenovacion(datos({ enlace: enlaceDeLaCuenta("de") }));
    expect(c.html).toContain("EIN 35-2973094");
    expect(c.texto).toContain(PROPIEDAD.en);
    expect(c.texto).toMatch(/BiVelio Inc/);
    expect(c.html.split(escapar(COMUNES_UNTWICE.en.lema)).length - 1).toBe(1);
    expect(c.html).toContain(">untwice.com</a>");
  });

  it("todo lo variable va escapado en el HTML (aunque hoy todo sea nuestro) y sin escapar en el texto plano", () => {
    const c = componerAvisoDeRenovacion(datos({ fecha: "<i>x</i> & {importe}", importe: "$& €1" }));
    expect(c.html).not.toContain("<i>x</i>");
    expect(c.html).toContain("&lt;i&gt;x&lt;/i&gt; &amp; {importe}");
    // Una sola pasada: el «{importe}» que traía la fecha no se vuelve a sustituir, ni «$&» se lee como patrón.
    expect(c.texto).toContain("<i>x</i> & {importe}");
    expect(c.texto).toContain("$& €1");
  });

  it("no recibe nada del programa ni del socio: lo que pinta no puede llevar el nombre de una comunidad", () => {
    const c = componerAvisoDeRenovacion({ ...datos(), ...({ socio: "NOMBRE-PRIVADO-CENTINELA", comunidad: "NOMBRE-PRIVADO-CENTINELA" } as object) });
    expect(c.html + c.texto + c.asunto).not.toContain("NOMBRE-PRIVADO-CENTINELA");
  });

  it("es OTRO correo que el del año gratis: la consola sigue teniendo uno solo", () => {
    expect(Object.keys(textosDelAnoGratis).sort()).toEqual(["ANO_GRATIS"]);
  });
});
