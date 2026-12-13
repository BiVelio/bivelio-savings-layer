import { describe, expect, it } from "vitest";

import { locales } from "@/i18n/config";

import {
  CANALES,
  DESCARGAS,
  INSIGNIA,
  claveDeLaVentana,
  codigoParaTuWeb,
  enlaceDeCorreo,
  enlaceDeLaInsignia,
  enlaceParaLinkedIn,
  enlaceParaX,
  enlacesParaCompartir,
  idiomaDeLaLanding,
  landingDelPrograma,
} from "./insignia";

/**
 * LOS ENLACES DE LA INSIGNIA DE UNTWICE FOR STARTUPS (lib/startups/insignia.ts).
 *
 * Lo que se fija aquí es el contrato con untwice.com y la promesa a quien
 * comparte: la landing de su idioma (es, ca, fr; el resto, en), los tres utm
 * con el canal y NADA MÁS — ni la organización, ni la cuenta, ni la persona —,
 * y cada enlace codificado para el sitio al que va (LinkedIn, X, el correo, el
 * HTML de una web).
 */

const TEXTO = "Formamos parte de UnTwice for Startups: 12 meses de UnTwice Cloud Team gratis.";
const ASUNTO = "Formamos parte de UnTwice for Startups";
/** Un id de organización y un nombre, con forma real, para comprobar que no aparecen en ningún sitio. */
const ORG_ID = "3f2b8c1e-9a4d-4e6f-8b21-5c7d9e0a1b2c";
const ORG_NOMBRE = "Acme Robotics";

/** La landing y sus parámetros, leídos con `URL` (no con expresiones regulares). */
function leer(enlace: string) {
  const u = new URL(enlace);
  return { origen: u.origin, ruta: u.pathname, hash: u.hash, parametros: [...u.searchParams.entries()].sort() };
}

describe("el idioma de la landing", () => {
  it("es, ca y fr tienen la suya; los otros nueve idiomas de la app van a la inglesa", () => {
    const esperado: Record<string, string> = { es: "es", ca: "ca", fr: "fr", en: "en" };
    for (const l of locales) expect(idiomaDeLaLanding(l), l).toBe(esperado[l] ?? "en");
    expect(locales.length).toBe(12);
  });

  it("acepta variantes regionales y mayúsculas; lo que no entiende, en inglés", () => {
    expect(idiomaDeLaLanding("es-MX")).toBe("es");
    expect(idiomaDeLaLanding("FR_ca")).toBe("fr");
    expect(idiomaDeLaLanding(" CA ")).toBe("ca");
    for (const raro of ["", null, undefined, "esp", "xx", "../es", "es/../../admin"]) expect(idiomaDeLaLanding(raro), String(raro)).toBe("en");
  });

  it("la landing es la del contrato, con la barra final", () => {
    expect(landingDelPrograma("es")).toBe("https://untwice.com/es/startups/");
    expect(landingDelPrograma("ca")).toBe("https://untwice.com/ca/startups/");
    expect(landingDelPrograma("fr")).toBe("https://untwice.com/fr/startups/");
    expect(landingDelPrograma("de")).toBe("https://untwice.com/en/startups/");
  });
});

describe("el enlace que se comparte", () => {
  it("es exactamente el del contrato", () => {
    expect(enlaceDeLaInsignia("es", "copiar")).toBe(
      "https://untwice.com/es/startups/?utm_source=insignia&utm_medium=copiar&utm_campaign=untwice-for-startups",
    );
    expect(enlaceDeLaInsignia("pl", "web")).toBe(
      "https://untwice.com/en/startups/?utm_source=insignia&utm_medium=web&utm_campaign=untwice-for-startups",
    );
  });

  it("en los 12 idiomas y los 5 canales: untwice.com, la landing, y SOLO los tres utm", () => {
    for (const l of locales) {
      for (const canal of CANALES) {
        const e = leer(enlaceDeLaInsignia(l, canal));
        expect(e.origen).toBe("https://untwice.com");
        expect(e.ruta).toBe(`/${idiomaDeLaLanding(l)}/startups/`);
        expect(e.hash).toBe("");
        expect(e.parametros).toEqual([
          ["utm_campaign", "untwice-for-startups"],
          ["utm_medium", canal],
          ["utm_source", "insignia"],
        ]);
      }
    }
  });

  it("los canales son los cinco del contrato", () => {
    expect([...CANALES]).toEqual(["copiar", "correo", "linkedin", "x", "web"]);
  });

  it("ninguna función recibe la organización: solo el idioma (y los textos)", () => {
    // Si alguien añade un parámetro (la organización, la cuenta), esto salta y
    // obliga a mirar la promesa de «sin seguimiento».
    expect(enlaceDeLaInsignia.length).toBe(2);
    expect(enlaceParaLinkedIn.length).toBe(1);
    expect(enlaceParaX.length).toBe(2);
    expect(enlaceDeCorreo.length).toBe(2);
    expect(codigoParaTuWeb.length).toBe(1);
    expect(enlacesParaCompartir.length).toBe(2);
  });
});

describe("LinkedIn", () => {
  it("su diálogo para compartir, con el enlace de `utm_medium=linkedin` codificado entero", () => {
    const u = new URL(enlaceParaLinkedIn("es"));
    expect(u.origin + u.pathname).toBe("https://www.linkedin.com/sharing/share-offsite/");
    expect([...u.searchParams.keys()]).toEqual(["url"]);
    expect(u.searchParams.get("url")).toBe(enlaceDeLaInsignia("es", "linkedin"));
    // Codificado: los `&` del enlace no se convierten en parámetros de LinkedIn.
    expect(enlaceParaLinkedIn("es")).toContain("url=https%3A%2F%2Funtwice.com%2Fes%2Fstartups%2F%3Futm_source%3Dinsignia%26utm_medium%3Dlinkedin%26");
  });
});

describe("X", () => {
  it("intent/post con el texto, el enlace de `utm_medium=x` y via=UnTwiceDev", () => {
    const u = new URL(enlaceParaX("fr", "Nous faisons partie d’UnTwice for Startups : 12 mois offerts."));
    expect(u.origin + u.pathname).toBe("https://x.com/intent/post");
    expect([...u.searchParams.keys()]).toEqual(["text", "url", "via"]);
    expect(u.searchParams.get("text")).toBe("Nous faisons partie d’UnTwice for Startups : 12 mois offerts.");
    expect(u.searchParams.get("url")).toBe(enlaceDeLaInsignia("fr", "x"));
    expect(u.searchParams.get("via")).toBe("UnTwiceDev");
  });

  it("codifica lo que rompería la URL: &, #, ?, +, espacios y letras no latinas", () => {
    const raro = "A&B #uno ?dos +tres 100% — Ünïcödé ✓ Tiếng Việt";
    const enlace = enlaceParaX("vi", raro);
    expect(new URL(enlace).searchParams.get("text")).toBe(raro);
    expect(enlace).not.toMatch(/[ #+]/);
    expect(enlace).toContain("text=A%26B%20%23uno%20%3Fdos%20%2Btres%20100%25");
  });
});

describe("el correo", () => {
  it("mailto sin destinatario, con asunto y cuerpo (texto, línea en blanco y el enlace de `utm_medium=correo`)", () => {
    const enlace = enlaceDeCorreo("ca", { asunto: ASUNTO, texto: TEXTO });
    expect(enlace.startsWith("mailto:?subject=")).toBe(true);
    const consulta = new URLSearchParams(enlace.slice("mailto:?".length));
    expect([...consulta.keys()]).toEqual(["subject", "body"]);
    expect(consulta.get("subject")).toBe(ASUNTO);
    expect(consulta.get("body")).toBe(`${TEXTO}\r\n\r\n${enlaceDeLaInsignia("ca", "correo")}`);
  });

  it("los espacios van como %20 (un `+` saldría tal cual en el correo) y los saltos, como CRLF", () => {
    const enlace = enlaceDeCorreo("es", { asunto: "Uno dos", texto: "Tres cuatro" });
    expect(enlace).not.toContain("+");
    expect(enlace).toContain("subject=Uno%20dos");
    expect(enlace).toContain("Tres%20cuatro%0D%0A%0D%0Ahttps%3A%2F%2Funtwice.com%2Fes%2Fstartups%2F");
  });
});

describe("el código para tu web", () => {
  it("la insignia horizontal de untwice.com, enlazada a la landing con `utm_medium=web`", () => {
    expect(codigoParaTuWeb("es")).toBe(
      '<a href="https://untwice.com/es/startups/?utm_source=insignia&amp;utm_medium=web&amp;utm_campaign=untwice-for-startups">' +
        '<img src="https://untwice.com/compartido/startups/insignia-untwice-for-startups.svg" alt="UnTwice for Startups" width="240" height="80"></a>',
    );
  });

  it("el navegador lee en el `href` el mismo enlace (los `&amp;` son `&`)", () => {
    for (const l of locales) {
      const href = /<a href="([^"]+)">/.exec(codigoParaTuWeb(l))![1]!.replace(/&amp;/g, "&");
      expect(href).toBe(enlaceDeLaInsignia(l, "web"));
    }
  });
});

describe("las descargas", () => {
  it("son los cuatro ficheros del contrato, en untwice.com/compartido/startups/", () => {
    expect(DESCARGAS.map((d) => d.url)).toEqual([
      "https://untwice.com/compartido/startups/insignia-untwice-for-startups.png",
      "https://untwice.com/compartido/startups/insignia-untwice-for-startups.svg",
      "https://untwice.com/compartido/startups/insignia-untwice-for-startups-cuadrada.png",
      "https://untwice.com/compartido/startups/insignia-untwice-for-startups-cuadrada.svg",
    ]);
    expect(INSIGNIA.ficheros.horizontalSvg).toBe(DESCARGAS[1].url);
  });
});

describe("sin seguimiento de la persona", () => {
  it("todo lo que se comparte, en los 12 idiomas, lleva solo la landing y los utm: ni la organización ni nadie", () => {
    for (const l of locales) {
      const todo = enlacesParaCompartir(l, { texto: TEXTO, asunto: ASUNTO });
      // Los enlaces de dentro (el del correo, LinkedIn, X y el de la web), descodificados.
      const internos = [
        todo.copiar,
        new URLSearchParams(todo.correo.slice("mailto:?".length)).get("body")!.split("\r\n").pop()!,
        new URL(todo.linkedin).searchParams.get("url")!,
        new URL(todo.x).searchParams.get("url")!,
        /<a href="([^"]+)">/.exec(todo.codigo)![1]!.replace(/&amp;/g, "&"),
      ];
      for (const e of internos) {
        const { parametros } = leer(e);
        expect(parametros.map(([k]) => k), `${l}: ${e}`).toEqual(["utm_campaign", "utm_medium", "utm_source"]);
      }
      const junto = decodeURIComponent(Object.values(todo).join(" "));
      for (const prohibido of [ORG_ID, ORG_NOMBRE, "org_id", "orgId", "org=", "user", "email", "?ref=", "&ref="]) {
        expect(junto, `${l}: ${prohibido}`).not.toContain(prohibido);
      }
    }
  });

  it("la marca de «ya se abrió» lleva el resumen opaco que le pasan, nunca un id", () => {
    expect(claveDeLaVentana("0123456789abcdef")).toBe("untwice.startups.insignia:0123456789abcdef");
  });
});

describe("ninguna cifra de ahorro ni nombres que no tocan", () => {
  it("en lo que este módulo escribe por su cuenta", () => {
    const todo = JSON.stringify([INSIGNIA, DESCARGAS, codigoParaTuWeb("es"), enlaceDeLaInsignia("es", "web")]);
    expect(todo).not.toMatch(/\bYC\b|Y Combinator|Shield|GPOS|Privacy|ahorr|saving/i);
  });
});
