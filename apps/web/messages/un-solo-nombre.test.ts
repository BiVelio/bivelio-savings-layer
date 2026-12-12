import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * m28 · UN SOLO NOMBRE PARA CADA COSA, EN LOS 12 IDIOMAS.
 *
 * En una misma página convivían «BV-SALA», «Savings Layer», «BiVelio Savings
 * Layer», «BiVelio Savings», «Savings» a secas y «Savings Cloud», y el pie
 * abría con el lema corporativo de BiVelio. Quien llega desde Product Hunt no
 * sabía si eran lo mismo. La regla (2026-11-21):
 *   · el producto es «BiVelio Savings Layer» («Savings Layer» como forma corta);
 *   · lo que se paga es «Savings Cloud» (la cuenta, el panel, los planes);
 *     [estos dos nombres cambiaron el 09-12-2026: ver NIVEL 2b, abajo]
 *   · «BV-SALA» queda para el paper, el paquete y el chip del algoritmo del pie
 *     (`landing.footer.badge`, convención de todos los pies BV-*).
 * El logo es la marca dibujada y no es un texto de aquí: «UnTwice by BiVelio» en
 * las páginas públicas y «Savings by BiVelio» en las pantallas de cuenta (abajo).
 *
 * LA MARCA UNTWICE. El 08-12-2026 BiVelio Savings Layer pasó a ser UnTwice by
 * BiVelio. El NIVEL 1 (09-12-2026) cambió la marca DIBUJADA de las páginas
 * públicas (logotipo «UnTwice.», cabecera, pie) sin renombrar el producto en
 * los textos.
 *
 * NIVEL 2b (decisión del dueño, 09-12-2026): LA REGLA DE ARRIBA CAMBIA DE
 * NOMBRES, NO DE FORMA. En los textos de la web:
 *   · el producto es «UnTwice» (antes «BiVelio Savings Layer» / «Savings Layer»);
 *   · lo que se paga es «UnTwice Cloud» (antes «Savings Cloud»);
 *   · «BV-SALA» sigue siendo el motor, donde ya estaba permitido;
 *   · «UnTwice» no se traduce y no lleva ® ni ™.
 * El nombre anterior se dice UNA vez por página, donde quien llega buscándolo
 * lo necesita: la frase del pie («UnTwice (antes BiVelio Savings Layer) es…»),
 * que sale en todas las páginas públicas. Fuera de ahí solo queda en el
 * agradecimiento de Peerlist, que es una cita histórica: el premio se dio a
 * ese nombre y la imagen lo lleva escrito (`NOMBRE_ANTERIOR_PERMITIDO`).
 * No cambian: el paquete (@bivelio/savings-layer), los identificadores de
 * código que salen en los textos (`SavingsReport`, `createSavingsLayer`), el
 * dominio, ni el logo DIBUJADO de las pantallas de cuenta («Savings by
 * BiVelio», `app.topbar.brandAria`: describe la imagen que se ve).
 */

const LOCALES = ["ca", "de", "en", "es", "fr", "id", "it", "nl", "pl", "pt", "tr", "vi"] as const;

type Plano = Record<string, string>;
function aplanar(o: unknown, p = ""): Plano {
  if (o !== null && typeof o === "object") {
    return Object.entries(o as Record<string, unknown>).reduce<Plano>(
      (acc, [k, v]) => Object.assign(acc, aplanar(v, p ? `${p}.${k}` : k)),
      {},
    );
  }
  return { [p]: String(o) };
}
const cargar = (loc: string): Plano => aplanar(JSON.parse(readFileSync(new URL(`./${loc}.json`, import.meta.url), "utf8")));

/**
 * Donde «BV-SALA» puede seguir. Las tres últimas son textos que reescribe o
 * revisa otro trabajo (las cachés compartidas y el plan; Claude y el skill; el
 * aviso de licencia caducada, que reescribe fix/web-textos-auditoria-medios) y
 * no se tocan desde aquí: cuando dejen de decir «BV-SALA», salen de la lista.
 */
const BV_SALA_PERMITIDO = new Set([
  "landing.footer.badge",
  // Clave sin uso en el código (la tarjeta de Pro ya no la pinta).
  "landing.pricing.features.0",
  "dashboard.accountPlanStrip.planBody",
  "dashboard.projectorVerifier.onlyChatBody",
  "dashboard.billingState.expiredBody",
  // Los tres enlaces a LICENSE-CLOUD.md citan el título del documento, que es
  // «BV-SALA Cloud Services Terms»: es una cita, no el nombre del producto.
  "pricingPage.governs",
  "privacyPage.governs",
  "auth.signupLegal",
]);

/**
 * Las únicas cadenas que pueden decir «BiVelio Savings Layer»: la línea del
 * héroe de la portada y la frase del pie (el «antes…», una vez cada una), el
 * agradecimiento de Peerlist (cita histórica) y el texto alternativo de su
 * insignia (`landing.thanks.badgeAlt`: el puente a la ficha de Peerlist, que
 * sigue con ese nombre; en inglés en los doce idiomas hasta el 12-12-2026).
 */
const NOMBRE_ANTERIOR_PERMITIDO = new Set(["landing.hero.antes", "landing.footer.tagline", "landing.thanks.body", "landing.thanks.alt", "landing.thanks.badgeAlt"]);

/** Cómo se dice «antes» en cada idioma, tal como va en la frase del pie. */
const ANTES: Record<(typeof LOCALES)[number], string> = {
  ca: "abans",
  de: "früher",
  en: "formerly",
  es: "antes",
  fr: "anciennement",
  id: "sebelumnya",
  it: "in precedenza",
  nl: "voorheen",
  pl: "dawniej",
  pt: "antes",
  tr: "eski adıyla",
  vi: "trước đây là",
};

/** Los identificadores de código que salen en los textos y no son el nombre del producto. */
const IDENTIFICADORES = /SavingsReport|createSavingsLayer/g;

/** Textos donde «Savings» a secas nombraba el producto o el panel. */
const ANTES_SAVINGS_A_SECAS = [
  "landing.explica.pasos.0.body",
  "landing.explica.pasos.1.body",
  "landing.faq.items.3.a",
  "auth.successBody",
  "app.tour.steps.welcome.title",
  "dashboard.proof.diagramB",
  "dashboard.yourBench.readout.armB",
  "landing.ways.title",
  "landing.ways.cloud.account",
  "landing.step2.body",
  "landing.step2.videoCaption",
  "landing.faq.items.1.a",
  // (`invitacion.arteAlt` estaba aquí: la ilustración de la invitación dejó
  // las pantallas de acceso con la propuesta «castillo», 10-12-2026.)
  "howItWorks.metaDescription",
  "howItWorks.beam.lede",
  "howItWorks.pieces.title",
  "howItWorks.pieces.tablist",
];
/** «Savings» que no va seguido de Layer, Cloud ni Report (ni pegado a otra palabra). */
const SAVINGS_A_SECAS = /(?<![\w-])Savings(?![\w-])(?! (?:Layer|Cloud|Report))|Savings-(?!Cloud-)/;

describe("m28 · un solo nombre", () => {
  for (const loc of LOCALES) {
    describe(loc, () => {
      const d = cargar(loc);

      it("«BV-SALA» no nombra el producto fuera del chip del pie", () => {
        const fuera = Object.entries(d)
          .filter(([k, v]) => /BV[-‑]SALA/.test(v) && !BV_SALA_PERMITIDO.has(k))
          .map(([k]) => k);
        expect(fuera).toEqual([]);
      });

      it("ni «BiVelio Savings» suelto ni «Savings» a secas donde se nombraba el producto o el panel", () => {
        for (const [k, v] of Object.entries(d)) expect(v, `${loc} ${k}`).not.toMatch(/BiVelio Savings(?! (?:Layer|Cloud))/);
        for (const k of ANTES_SAVINGS_A_SECAS) {
          expect(d[k], `${loc} ${k}`).toBeTruthy();
          expect(d[k], `${loc} ${k}`).not.toMatch(SAVINGS_A_SECAS);
        }
      });

      it("el nombre anterior solo queda en el héroe de la portada, la frase del pie y el agradecimiento y la insignia de Peerlist", () => {
        const fuera = Object.entries(d)
          .filter(([k, v]) => /Savings[ -]Layer/.test(v.replace(IDENTIFICADORES, "")) && !NOMBRE_ANTERIOR_PERMITIDO.has(k))
          .map(([k]) => k);
        expect(fuera).toEqual([]);
      });

      it("la nube es «UnTwice Cloud»: «Savings Cloud» ya no se dice en ninguna cadena", () => {
        const fuera = Object.entries(d)
          .filter(([, v]) => /Savings[ -]Cloud/.test(v))
          .map(([k]) => k);
        expect(fuera).toEqual([]);
        expect(d["landing.ways.cloud.name"]).toBe("UnTwice Cloud");
        expect(d["pricingPage.modes.cloud.name"]).toBe("UnTwice Cloud");
      });

      it("«UnTwice» se escribe siempre igual, sin traducir y sin ® ni ™", () => {
        const mal = Object.entries(d)
          .filter(([, v]) => /untwice/i.test(v))
          .filter(([, v]) => (v.match(/untwice/gi) ?? []).some((m) => m !== "UnTwice") || /UnTwice\s*[®™]/.test(v))
          .map(([k]) => k);
        expect(mal).toEqual([]);
      });

      it("fuera de los identificadores de código, «Savings» ya no queda en ningún texto (el panel lleva el logotipo de UnTwice desde el nivel 3)", () => {
        // En inglés «savings» es además una palabra corriente («Savings over the
        // base»): ahí se vigila el nombre (las dos pruebas de arriba), no la palabra.
        if (loc === "en") return;
        const fuera = Object.entries(d)
          .filter(([k, v]) => !NOMBRE_ANTERIOR_PERMITIDO.has(k) && /Savings/.test(v.replace(IDENTIFICADORES, "")))
          .map(([k]) => k);
        expect(fuera).toEqual([]);
        expect(d["app.topbar.brandAria"]).toMatch(/^UnTwice by BiVelio — /);
      });

      it("la línea de propiedad dice de quién es UnTwice, con el EIN, sin ® ni ™", () => {
        const frase = d["landing.footer.ownership"]!;
        expect(frase.startsWith("UnTwice")).toBe(true);
        expect(frase).toMatch(/BiVelio Inc\b.*EIN 35-2973094\./);
        expect(frase).toContain("Delaware");
        expect(frase).not.toMatch(/[®™]/);
      });

      it("el héroe de la portada dice el nombre anterior una vez, con el mismo «antes» que el pie", () => {
        // Quien llega desde una ficha llamada «BiVelio Savings Layer» (Peerlist,
        // Product Hunt, DevHunt) tiene que ver el puente arriba, no solo en el pie.
        expect(d["landing.hero.antes"]).toBe(`UnTwice, ${ANTES[loc]} BiVelio Savings Layer.`);
      });

      it("la cuenta se llama de una sola manera: «UnTwice Cloud»", () => {
        // Antes convivían «UnTwice account» (la descarga del skill) y «UnTwice
        // Cloud account» (el alta y la portada). Es la misma cuenta.
        for (const k of ["landing.skill.aiCuenta", "auth.successBody", "landing.ways.cloud.account"]) {
          expect(d[k], `${loc} ${k}`).toMatch(/UnTwice[ -]Cloud/);
        }
      });

      it("el pie presenta el producto por su nombre, sin el lema corporativo", () => {
        const frase = d["landing.footer.tagline"]!;
        // El nombre de hoy, en negrita, y el anterior UNA vez, entre paréntesis.
        expect(frase).toContain(`<b>UnTwice</b> (${ANTES[loc]} BiVelio Savings Layer)`);
        expect(frase.match(/BiVelio Savings Layer/g)).toHaveLength(1);
        expect(frase).not.toMatch(/BV[-‑]SALA/);
        // El lema era la primera frase, delante del nombre: ahora el nombre abre.
        expect(frase.indexOf("<b>UnTwice</b>")).toBeLessThanOrEqual("O ".length);
      });
    });
  }

  /**
   * Los metadatos que no salen del catálogo: el `og:site_name` de cada página,
   * el título por defecto y el de la 404 raíz. Se leen como texto porque son
   * literales del código, iguales en los 12 idiomas.
   */
  it("metadatos del código: og:site_name «UnTwice» en todas las páginas, y el nombre anterior solo en la descripción por defecto", () => {
    const APP = new URL("../app/", import.meta.url);
    const paginas = (readdirSync(APP, { recursive: true }) as string[]).filter((p) => /\.tsx?$/.test(p) && !/\.test\.tsx?$/.test(p));
    const sitios = paginas.flatMap((p) => [...readFileSync(new URL(p, APP), "utf8").matchAll(/siteName: "([^"]*)"/g)].map((m) => m[1]));
    expect(sitios.length).toBeGreaterThanOrEqual(9);
    expect([...new Set(sitios)]).toEqual(["UnTwice"]);

    const raiz = readFileSync(new URL("layout.tsx", APP), "utf8");
    expect(raiz).toContain('title: "UnTwice by BiVelio",');
    expect(raiz).toContain('"UnTwice by BiVelio (formerly BiVelio Savings Layer) — a provider-neutral LLM cost optimizer.');
    expect(readFileSync(new URL("not-found.tsx", APP), "utf8")).toContain('title: "Página no encontrada · UnTwice"');
  });

  it("en: el lema corporativo ya no está en el pie", () => {
    expect(cargar("en")["landing.footer.tagline"]).not.toMatch(/operating system/i);
  });
});

describe("m28 · el «antes…» de la portada", () => {
  it("la portada lo pinta una vez, en el héroe y bajo la entradilla; ninguna otra página lo usa", () => {
    const APP = new URL("../app/", import.meta.url);
    const fuentes = (readdirSync(APP, { recursive: true }) as string[]).filter((p) => /\.tsx$/.test(p) && !/\.test\.tsx$/.test(p));
    const usan = fuentes.filter((p) => /hero\.antes/.test(readFileSync(new URL(p, APP), "utf8")));
    expect(usan).toEqual(["[locale]/page.tsx"]);
    const portada = readFileSync(new URL("[locale]/page.tsx", APP), "utf8");
    expect(portada.match(/t\("hero\.antes"\)/g)).toHaveLength(1);
    const lede = portada.indexOf('t("hero.sub")');
    const antes = portada.indexOf('t("hero.antes")');
    const cta = portada.indexOf('className="hero-cta"');
    expect(lede).toBeGreaterThan(-1);
    expect(antes).toBeGreaterThan(lede);
    expect(cta).toBeGreaterThan(antes);
  });
});
