import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import { VERSION_MEDIR_AHORRA, VERSION_MINIMA_MEDIR } from "@/lib/license/medir-publico";

/**
 * LA WEB DICE LO QUE EL PRODUCTO HACE (dueño, 2026-11-21; auditoría de ahorro
 * con proveedores falsos y grupos m02, m03, m16, m17 de la auditoría de medios).
 *
 *   · El botón principal instala el open source GRATIS y sin clave, que es lo
 *     que ahorra; Measure pasa a segundo (portada y /pricing). Solo cambian
 *     texto, destino y orden: cada posición conserva sus clases.
 *   · Con @bivelio/savings-layer 1.2.5, Measure ahorra: las mismas palancas que
 *     sin clave y el panel con el ahorro real. Las versiones anteriores solo
 *     observan (modo sombra). La versión llega por parámetro.
 *   · Pro no vende «todas las optimizaciones»: las palancas son gratis sin
 *     clave; lo que se paga es la nube (panel de equipo, medición compartida,
 *     asientos y licencias). Solo se cobra el Cloud.
 *   · Las «cachés compartidas» no existen en la nube: fuera del alta y de
 *     «cómo funciona». Compartir caché es gratis con un almacén propio.
 *   · «Todas las palancas locales encendidas» no es cierto: unas van por
 *     defecto y el resto se enciende, una línea cada una.
 *   · La compactación no va por defecto; la tarjeta de Claude Code no promete
 *     ahorro con suscripción.
 *
 * Las claves del panel (dashboard.*) las lleva otro trabajo y no se tocan aquí.
 * Desde qué versión ahorra Measure (`{saves}`, por parámetro; revisión de
 * #610) lo dicen la tarjeta de /pricing y, al reclamar la clave, el panel
 * (`dashboard.measurePlan.body`) en lugar de «la última versión»: es un umbral
 * fijo y no caduca con cada release (textos-que-no-caducan.test.ts). Lo decía
 * también la nota de Measure del alta (`auth.signupMedir`), que se retiró con
 * la propuesta «castillo» (10-12-2026): Measure va ahora en la entradilla del
 * alta, en una frase (`auth.signupSubtitle`).
 */

const LOCALES = ["ca", "de", "en", "es", "fr", "id", "it", "nl", "pl", "pt", "tr", "vi"] as const;
type Loc = (typeof LOCALES)[number];

const crudo = (loc: string) => JSON.parse(readFileSync(new URL(`./${loc}.json`, import.meta.url), "utf8"));
type Plano = Record<string, string>;
function aplanar(o: unknown, p = ""): Plano {
  if (o !== null && typeof o === "object") {
    return Object.entries(o as Record<string, unknown>).reduce<Plano>((acc, [k, v]) => Object.assign(acc, aplanar(v, p ? `${p}.${k}` : k)), {});
  }
  return { [p]: String(o) };
}
const cargar = (loc: string): Plano => aplanar(crudo(loc));
/** Lo público: todo menos el panel, que lleva otro trabajo. */
const publicas = (d: Plano) => Object.entries(d).filter(([k]) => !k.startsWith("dashboard."));

const codigo = (rel: string) =>
  readFileSync(fileURLToPath(new URL(`../${rel}`, import.meta.url)), "utf8")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

/** Las claves que este cambio reescribe: en todos los idiomas existen y no se quedan en inglés. */
const CAMBIADAS = [
  "landing.hero.ctaOss",
  "pricingPage.access.install",
  "pricingPage.cards.medir.unit",
  "pricingPage.cards.medir.summary",
  "pricingPage.plans.medir.body",
  "landing.pricing.plans.medir.body",
  "pricingPage.cards.pro.summary",
  "pricingPage.plans.pro.body",
  "landing.pricing.plans.pro.note",
  "landing.pricing.features.0",
  "auth.signupSubtitle",
  "landing.explica.pasos.3.body",
  "landing.pricing.body",
  "pricingPage.modes.cloud.body",
  "howItWorks.pieces.cloud.account",
  "howItWorks.mBeforeBody",
  "landing.faq.items.2.a",
  "landing.faq.items.6.a",
  "landing.closing.sub",
  "landing.layer.step3Title",
  "landing.layer.step3Body",
  "landing.layer.compactLabel",
  "landing.layer.legendData",
  "howItWorks.caseCodeBody",
  // Verificación final de la 1.2.4 (#614): el botón principal de /how-it-works y
  // el correo de ejemplo del alta, que estaba escrito a mano en inglés.
  "howItWorks.hero.ctaInstall",
  "auth.emailPlaceholder",
] as const;

describe("los botones: instalar gratis primero, Measure después, mismas clases", () => {
  it("portada: el héroe lleva a #sdk-install con «Install free» y deja Measure de segundo", () => {
    const src = codigo("app/[locale]/page.tsx");
    const cta = src.slice(src.indexOf('className="hero-cta"'), src.indexOf('className="hpanel-shot"'));
    expect(cta).toMatch(/^className="hero-cta">\s*<a className="btn" href="#sdk-install">\s*\{t\("hero\.ctaOss"\)\}\s*<\/a>\s*<Link className="btn ghost hero-oss" href="\/signup">\s*\{t\("hero\.ctaStart"\)\}\s*<\/Link>/);
  });

  it("/pricing: instalar gratis (btn), Measure (btn ghost) y el código (btn btn-quiet)", () => {
    const src = codigo("app/[locale]/pricing/page.tsx");
    const acc = src.slice(src.indexOf('className="precios-acciones"'), src.indexOf("terms-governs"));
    expect(acc).toMatch(/<Link className="btn" href="\/#sdk-install">\s*\{t\("access\.install"\)\}\s*<\/Link>/);
    expect(acc).toMatch(/<Link className="btn ghost" href="\/signup">\s*\{t\("cards\.medir\.cta"\)\}\s*<\/Link>/);
    expect(acc).toMatch(/<a className="btn btn-quiet" href=\{URL_DEL_CODIGO\}[^>]*>\s*\{t\("access\.code"\)\}/);
    expect([...acc.matchAll(/className="([^"]+)"/g)].map((m) => m[1])).toEqual(["precios-acciones", "btn", "btn ghost", "btn btn-quiet", "sr-only"]);
  });

  it("en/es: el texto del botón principal dice gratis", () => {
    const en = cargar("en");
    const es = cargar("es");
    expect(en["landing.hero.ctaOss"]).toBe("Install free");
    expect(en["pricingPage.access.install"]).toBe("Install free");
    expect(es["landing.hero.ctaOss"]).toBe("Instalar gratis");
    expect(es["pricingPage.access.install"]).toBe("Instalar gratis");
  });
});

describe("Measure con la 1.2.5: ahorra, y las versiones anteriores solo observan", () => {
  it("la versión que ahorra es la 1.2.5 y la mínima que reconoce la licencia sigue siendo la 0.4.33", () => {
    // La 1.2.4 no llegó a publicarse en npm: la primera publicada en la que
    // Measure ahorra es la 1.2.5.
    expect(VERSION_MEDIR_AHORRA).toBe("1.2.5");
    expect(VERSION_MINIMA_MEDIR).toBe("0.4.33");
  });

  it("la tarjeta (PlanesCloud) y las condiciones de /pricing reciben la versión por parámetro", () => {
    expect(codigo("app/components/landing/PlanesCloud.tsx")).toContain('summary: c("medir.summary", { saves: VERSION_MEDIR_AHORRA })');
    expect(codigo("app/[locale]/pricing/page.tsx")).toMatch(/t\.rich\("plans\.medir\.body", \{[^}]*saves: VERSION_MEDIR_AHORRA,/);
  });

  for (const loc of LOCALES) {
    it(`${loc}: tarjeta y condiciones se formatean con la versión, sin números escritos a mano`, () => {
      const d = cargar(loc);
      for (const k of ["pricingPage.cards.medir.summary", "pricingPage.plans.medir.body"]) {
        expect(d[k], `${loc} ${k}`).toContain("{saves}");
        expect(d[k], `${loc} ${k}`).toContain("@bivelio/savings-layer");
        expect(d[k], `${loc} ${k}`).not.toMatch(/[0-9]/);
      }
      expect(d["pricingPage.plans.medir.body"]).toContain("{version}");
      const t = createTranslator({ locale: loc, messages: crudo(loc), onError: (e) => { throw e; } });
      const tarjeta = (t as unknown as (k: string, p: object) => string)("pricingPage.cards.medir.summary", { saves: VERSION_MEDIR_AHORRA });
      expect(tarjeta).toContain("@bivelio/savings-layer 1.2.5");
      const condiciones = JSON.stringify(
        (t as unknown as { rich: (k: string, p: object) => unknown }).rich("pricingPage.plans.medir.body", {
          b: (c: unknown) => c,
          seats: 5,
          requests: "20.000",
          version: VERSION_MINIMA_MEDIR,
          saves: VERSION_MEDIR_AHORRA,
        }),
      );
      for (const v of ["1.2.5", "0.4.33", "20.000"]) expect(condiciones, `${loc} ${v}`).toContain(v);
    });
  }

  it("en/es: la tarjeta y los textos que presentan Measure ya no dicen que solo mide en sombra", () => {
    const en = cargar("en");
    const es = cargar("es");
    const PRESENTAN = ["auth.signupSubtitle", "pricingPage.cards.medir.unit", "pricingPage.cards.medir.summary", "pricingPage.modes.cloud.body", "howItWorks.pieces.cloud.account", "howItWorks.mBeforeBody", "landing.faq.items.2.a", "landing.closing.sub"];
    for (const k of PRESENTAN) {
      expect(en[k], k).not.toMatch(/shadow/i);
      expect(es[k], k).not.toMatch(/sombra/i);
    }
    expect(en["pricingPage.cards.medir.unit"]).toBe("The free cloud plan, for small teams.");
    // 17-12-2026 · «with a Measure key»: la receta del panel para Measure no lleva clave
    // de licencia, y sin ella, desde la 1.0.0, la capa corre en modo comunitario y ahorra.
    expect(en["pricingPage.cards.medir.summary"]).toBe(
      "The dashboard with what you really save, and exactly the same levers as with no key. Saves with @bivelio/savings-layer {saves} or later; older versions only observe with a Measure key.",
    );
    // Las condiciones sí nombran la sombra: es lo que hacen las versiones anteriores.
    expect(en["pricingPage.plans.medir.body"]).toContain("only observe with a Measure key: shadow mode");
    expect(en["pricingPage.plans.medir.body"]).not.toMatch(/cloud levers need Pro or Team/);
    expect(es["pricingPage.plans.medir.body"]).not.toMatch(/palancas de nube necesitan Pro o Team/);
  });
});

describe("revisión de #610: el panel y «cómo funciona» dicen lo que hace Measure con la 1.2.5", () => {
  /** La frase de #608 que cerraba el alta: «funciona con la última versión», sin decir desde cuál ahorra. */
  const ULTIMA: Record<Loc, string> = {
    ca: "Funciona amb la darrera versió",
    de: "funktioniert mit der neuesten Version",
    en: "works with the latest version",
    es: "Funciona con la última versión",
    fr: "fonctionne avec la dernière version",
    id: "Berfungsi dengan versi terbaru",
    it: "Funziona con l'ultima versione",
    nl: "werkt met de nieuwste versie",
    pl: "Działa z najnowszą wersją",
    pt: "Funciona com a versão mais recente",
    tr: "en son sürümüyle çalışır",
    vi: "Hoạt động với phiên bản mới nhất",
  };

  it("el panel, al reclamar la clave de Measure, pasa la versión que ahorra por parámetro, desde la constante", () => {
    expect(codigo("app/[locale]/dashboard/components/MeasureClaimButton.tsx")).toContain('t("body", { seats, saves: VERSION_MEDIR_AHORRA })');
    // El alta ya no lo dice (propuesta «castillo», 10-12-2026): su entradilla
    // es la frase de Measure, sin versiones.
    expect(codigo("app/[locale]/signup/page.tsx")).not.toMatch(/VERSION_MEDIR_AHORRA|signupMedir/);
  });

  for (const loc of LOCALES) {
    it(`${loc}: el panel dice desde qué versión ahorra y que las anteriores solo observan, sin versiones escritas`, () => {
      const d = cargar(loc);
      expect(d, loc).not.toHaveProperty(["auth.signupMedir"]);
      const alta = d["dashboard.measurePlan.body"]!;
      expect(alta).toContain("@bivelio/savings-layer {saves}");
      expect(alta).not.toContain(ULTIMA[loc]);
      expect(alta).not.toContain("{version}");
      // (Sí lleva «1 organización»: es la condición del plan, no una versión.)
      expect(alta).not.toMatch(/\d+\.\d+/);
      // La misma frase que la tarjeta de Measure: «ahorra con {saves}…; las anteriores solo observan».
      const tarjeta = d["pricingPage.cards.medir.summary"]!;
      const desdeTarjeta = tarjeta.slice(tarjeta.indexOf("@bivelio/savings-layer {saves}"));
      expect(alta.endsWith(desdeTarjeta), `${loc}: ${alta}`).toBe(true);
      const t = createTranslator({ locale: loc, messages: crudo(loc), onError: (e) => { throw e; } });
      const pintado = (t as unknown as (k: string, p: object) => string)("dashboard.measurePlan.body", { seats: 5, saves: VERSION_MEDIR_AHORRA });
      expect(pintado).toContain("@bivelio/savings-layer 1.2.5");
    });
  }

  it("en/es: el texto exacto del cierre en el panel", () => {
    // 17-12-2026 · lo que solo observa es una versión anterior CON una clave de Measure.
    expect(cargar("en")["dashboard.measurePlan.body"]).toMatch(/ It saves with @bivelio\/savings-layer \{saves\} or later; older versions only observe with a Measure key\.$/);
    expect(cargar("es")["dashboard.measurePlan.body"]).toMatch(/ Ahorra con @bivelio\/savings-layer \{saves\} o posterior; las versiones anteriores solo observan con una clave de Measure\.$/);
  });

  it("/how-it-works: la tarjeta «antes de instalar», que nombra Measure, ya no lleva la insignia «modo sombra»", () => {
    const src = codigo("app/components/HowItWorks.tsx");
    const antes = src.slice(src.indexOf('{t("mBeforeK")}'), src.indexOf('{t("mAfterK")}'));
    expect(antes).toContain("{t(\"mBeforeBody\")}");
    expect(antes).not.toContain('tipo="sombra"');
    expect(antes).not.toContain("evidence.sombra");
    // La cifra de antes de instalar sale del banco público, como dice el texto.
    expect(antes).toContain('<EvidenceBadge tipo="benchmark" label={tUi("evidence.benchmark")} />');
    expect(cargar("en")["howItWorks.mBeforeBody"]).toContain("the public bench");
  });
});

describe("Pro y Team: se paga la nube, no las palancas (m02)", () => {
  it("en: ningún texto público dice «Every optimization»; Pro dice lo que se paga y que las palancas son gratis", () => {
    const en = cargar("en");
    expect(publicas(en).filter(([, v]) => /every (BV.SALA )?optimization/i.test(v)).map(([k]) => k)).toEqual([]);
    // La tarjeta no promete «Everything in Measure»: con una licencia de pago el
    // recorte del SDK y las palancas del gateway tienen sus reglas (están en las
    // condiciones de Pro). Lo que se paga es la nube de Measure, a más escala.
    expect(en["pricingPage.cards.pro.summary"]).toBe(
      "Measure's cloud, for more machines and requests: team dashboard, shared measurement, seats and licences. The engine and its levers stay free without a key. A flat fee, due whether or not you save.",
    );
    expect(en["pricingPage.plans.pro.body"]).toContain("The engine and its levers stay free without a key.");
    expect(en["pricingPage.plans.pro.body"]).toContain("<b>No commission</b>");
  });

  it("es: tampoco «todas las optimizaciones»", () => {
    const es = cargar("es");
    expect(publicas(es).filter(([, v]) => /todas las optimizaciones/i.test(v)).map(([k]) => k)).toEqual([]);
    expect(es["pricingPage.cards.pro.summary"]).toContain("El motor y sus palancas siguen gratis sin clave.");
  });

  it("ningún idioma abre la tarjeta de Pro con «todo lo de Measure»", () => {
    const TODO: Record<Loc, RegExp> = {
      ca: /^Tot el de Measure/,
      de: /^Alles aus Measure/,
      en: /^Everything in Measure/,
      es: /^Todo lo de Measure/,
      fr: /^Tout ce qu.offre Measure/,
      id: /^Semua yang ada di Measure/,
      it: /^Tutto ciò che offre Measure/,
      nl: /^Alles van Measure/,
      pl: /^Wszystko z Measure/,
      pt: /^Tudo o que o Measure/,
      tr: /^Measure'daki her şey/,
      vi: /^Mọi thứ của Measure/,
    };
    for (const loc of LOCALES) {
      const resumen = cargar(loc)["pricingPage.cards.pro.summary"];
      expect(resumen, loc).not.toMatch(TODO[loc]);
      expect(resumen, loc).toContain("Measure");
    }
  });
});

describe("las cachés compartidas no existen en la nube (m03)", () => {
  /** «Cachés compartidas» en cada idioma, como lo decía la web hasta el 2026-11-21. */
  const COMPARTIDAS: Record<Loc, RegExp> = {
    ca: /memòries cau compartides/i,
    de: /geteilte Caches/i,
    en: /shared caches?/i,
    es: /cachés compartidas/i,
    fr: /caches partagées/i,
    id: /cache bersama/i,
    it: /cache condivise/i,
    nl: /gedeelde caches/i,
    pl: /współdzielone pamięci podręczne/i,
    pt: /caches partilhadas/i,
    tr: /paylaşılan önbellekler/i,
    vi: /cache dùng chung/i,
  };
  for (const loc of LOCALES) {
    it(`${loc}: ningún texto público las ofrece`, () => {
      expect(publicas(cargar(loc)).filter(([, v]) => COMPARTIDAS[loc].test(v)).map(([k]) => k)).toEqual([]);
    });
  }

  it("en/es: el alta y «cómo funciona» dicen lo que la nube sí da, y compartir caché es gratis con un almacén propio", () => {
    const en = cargar("en");
    const es = cargar("es");
    // El alta empieza por Measure, el plan gratis, sin tarjeta (propuesta
    // «castillo», 10-12-2026); lo que se paga lo dicen Pro y Team.
    expect(en["auth.signupSubtitle"]).toBe("Start free with Measure: no card, up to {seats}\u00a0seats and {requests}\u00a0requests a day.");
    expect(es["auth.signupSubtitle"]).toBe("Empieza gratis con Measure: sin tarjeta, hasta {seats}\u00a0asientos y {requests}\u00a0peticiones al día.");
    expect(en["pricingPage.cards.pro.summary"]).toContain("team dashboard, shared measurement, seats and licences");
    expect(en["landing.explica.pasos.3.body"]).toContain("Two machines can share a cache for free with a store you run (Redis, for example).");
    expect(es["landing.explica.pasos.3.body"]).toContain("Dos máquinas pueden compartir caché gratis con un almacén tuyo (Redis, por ejemplo).");
  });
});

describe("qué va encendido por defecto (m17) y la compactación (m16)", () => {
  it("en: nadie dice «every local lever on» ni «the levers are on»", () => {
    expect(publicas(cargar("en")).filter(([, v]) => /every local (saving )?lever|levers are on/i.test(v)).map(([k]) => k)).toEqual([]);
  });

  it("es: nadie dice «todas las palancas locales encendidas» ni «las palancas están encendidas»", () => {
    expect(publicas(cargar("es")).filter(([, v]) => /palancas locales encendidas|palancas están encendidas|cada palanca local/i.test(v)).map(([k]) => k)).toEqual([]);
  });

  it("en/es: la tarjeta de open core dice cuáles van por defecto y que el resto se enciende", () => {
    const en = cargar("en")["landing.explica.pasos.3.body"]!;
    expect(en).toContain("Every lever is included and free, with no key.");
    // La serialización compacta también va encendida (pipeline.ts, `toggles.serialization !== false`),
    // y el README la nombra: la lista pública es la misma en los dos sitios (verificación final, #614).
    expect(en).toContain(
      "On by default: exact cache, in-flight deduplication, local resolvers, prompt-cache placement, trimming of superseded tool results and compact serialization of the structured data you pass.",
    );
    expect(en).toContain("The rest you switch on, one line each.");
    const es = cargar("es")["landing.explica.pasos.3.body"]!;
    expect(es).toContain("Todas las palancas vienen incluidas y gratis, sin clave.");
    expect(es).toContain("Las demás se encienden con una línea cada una.");
  });

  it("en/es: el paso 3 de la animación no dice «datos compactados» como si fuera por defecto", () => {
    const en = cargar("en");
    const es = cargar("es");
    expect(en["landing.layer.step3Title"]).not.toMatch(/compact/i);
    expect(es["landing.layer.step3Title"]).not.toMatch(/compact/i);
    expect(en["landing.layer.step3Body"]).toContain("Compacting tool outputs is a lever you switch on.");
    expect(es["landing.layer.step3Body"]).toContain("Compactar las salidas de herramientas es una palanca que enciendes tú.");
  });
});

describe("Claude Code: con suscripción el gateway no toca el tráfico y el skill no está medido", () => {
  /** La primera frase vieja: el skill «estira el mismo tope semanal». */
  const VIEJA: Record<Loc, string> = {
    ca: "estira el mateix topall setmanal",
    de: "dehnt dasselbe Wochenlimit",
    en: "stretches the same weekly cap",
    es: "estira el mismo tope semanal",
    fr: "étire le même plafond hebdomadaire",
    id: "merenggangkan batas mingguan yang sama",
    it: "allunga lo stesso tetto settimanale",
    nl: "rekt dezelfde weeklimiet op",
    pl: "rozciąga ten sam tygodniowy limit",
    pt: "estica o mesmo teto semanal",
    tr: "aynı haftalık limiti esnetir",
    vi: "kéo giãn chính giới hạn tuần ấy",
  };
  for (const loc of LOCALES) {
    it(`${loc}: la tarjeta ya no dice que el skill estira el tope y nombra savings-mode`, () => {
      const t = cargar(loc)["howItWorks.caseCodeBody"]!;
      expect(t).not.toContain(VIEJA[loc]);
      expect(t).toContain("savings-mode");
    });
  }

  it("en/es: con suscripción, el gateway no cambia el tráfico (con lo que trae por defecto) y mide en local, gratis", () => {
    // «Con lo que trae por defecto»: con una palanca opcional (modelo hermano,
    // esfuerzo) el gateway sí reescribe peticiones de suscripción; el cartel y el
    // resumen al salir de la 1.2.4 ya lo dicen así (verificación final, #614).
    expect(cargar("en")["howItWorks.caseCodeBody"]).toMatch(/^On a subscription the fee is flat, and with the defaults the gateway changes nothing in your traffic: it measures each session's spend on your machine, free, at list price\. For the caps there is the savings-mode skill, free, with its effect not measured yet\. /);
    expect(cargar("es")["howItWorks.caseCodeBody"]).toMatch(/^Con suscripción la cuota es fija, y por defecto el gateway no cambia nada de tu tráfico: mide en tu máquina, gratis, lo que gasta cada sesión a precio de lista\. /);
  });
});

describe("los 12 idiomas", () => {
  const en = cargar("en");
  for (const loc of LOCALES) {
    it(`${loc}: las claves cambiadas existen${loc === "en" ? "" : " y no se quedaron en inglés"}`, () => {
      const d = cargar(loc);
      for (const k of CAMBIADAS) expect(d[k], `${loc} ${k}`).toBeTruthy();
      if (loc !== "en") expect(CAMBIADAS.filter((k) => d[k] === en[k])).toEqual([]);
    });
  }
});

/**
 * VERIFICACIÓN FINAL DE LA 1.2.4 (#614, 2026-11-21): lo que aún quedaba en la web.
 *
 *   · BLOQUEANTE: el botón principal del héroe de /how-it-works seguía diciendo
 *     «Install open source» en los 12 idiomas, mientras la portada y /pricing ya
 *     decían «Install free». Ahora es el mismo texto que el de la portada.
 *   · La tarjeta de Claude Code: «con lo que trae por defecto» el gateway no
 *     cambia el tráfico de una suscripción (con una palanca opcional sí), y al
 *     salir la 1.2.4 dice también el gasto a precio de lista y el ahorro por base.
 *   · La tarjeta de open core nombra las seis palancas que van por defecto, como
 *     el README: faltaba la serialización compacta.
 *   · La FAQ y la clave de Measure de la portada remitían a unas «condiciones»
 *     que no dan ninguna versión; ahora dicen desde cuál ahorra (por parámetro
 *     donde se puede formatear, y la página de precios en la FAQ, que va en crudo).
 *   · de: «Seats» en todo lo público, como las tarjetas (antes «5 Sitze»).
 *   · El correo de ejemplo del alta estaba escrito a mano en inglés.
 */
describe("verificación final de la 1.2.4 (#614): lo que quedaba en la web", () => {
  /** El texto del botón de la portada en cada idioma (landing.hero.ctaOss). */
  const GRATIS: Record<Loc, string> = {
    ca: "Instal·lar gratis",
    de: "Kostenlos installieren",
    en: "Install free",
    es: "Instalar gratis",
    fr: "Installer gratuitement",
    id: "Pasang gratis",
    it: "Installa gratis",
    nl: "Gratis installeren",
    pl: "Zainstaluj za darmo",
    pt: "Instalar grátis",
    tr: "Ücretsiz kurun",
    vi: "Cài miễn phí",
  };
  /** Lo que decía el botón de /how-it-works hasta hoy. */
  const OPEN_SOURCE: Record<Loc, string> = {
    ca: "Instal·lar open source",
    de: "Open Source installieren",
    en: "Install open source",
    es: "Instalar open source",
    fr: "Installer l'open source",
    id: "Pasang open source",
    it: "Installa l'open source",
    nl: "Open source installeren",
    pl: "Zainstaluj open source",
    pt: "Instalar open source",
    tr: "Açık kaynağı kur",
    vi: "Cài đặt mã nguồn mở",
  };
  /** La base del ahorro, con las palabras de landing.devs.cards.1.body en cada idioma. */
  // Las tres bases que da el resumen de salida de la 1.2.5 (gateway/recuento.ts,
  // `fraseDeDinero`): measured, by reference y estimated. «Medido o estimado» se
  // dejaba fuera la de referencia (repetidas evitadas con BVSALA_GATEWAY_COALESCE=1).
  const BASE: Record<Loc, string> = {
    ca: "(mesurat, per referència o estimat)",
    de: "(gemessen, per Referenz oder geschätzt)",
    en: "(measured, by reference or estimated)",
    es: "(medido, por referencia o estimado)",
    fr: "(mesuré, par référence ou estimé)",
    id: "(terukur, berdasarkan referensi, atau estimasi)",
    it: "(misurato, per riferimento o stimato)",
    nl: "(gemeten, via referentie of geschat)",
    pl: "(zmierzone, przez odniesienie lub szacowane)",
    pt: "(medido, por referência ou estimado)",
    tr: "(ölçülen, referansla veya tahmini)",
    vi: "(đo được, theo tham chiếu hay ước tính)",
  };
  /** La sexta palanca por defecto, la serialización compacta. */
  const SERIALIZACION: Record<Loc, RegExp> = {
    ca: /serialització compacta/,
    de: /kompakte Serialisierung/,
    en: /compact serialization/,
    es: /serialización compacta/,
    fr: /sérialisation compacte/,
    id: /serialisasi ringkas/,
    it: /serializzazione compatta/,
    nl: /compacte serialisatie/,
    pl: /zwarta serializacja/,
    pt: /serialização compacta/,
    tr: /kompakt serileştirilmesi/,
    vi: /tuần tự hóa gọn/,
  };
  /** La FAQ remitía a sus «condiciones» para la versión, y no dan ninguna. */
  const FAQ_VIEJA: Record<Loc, string> = {
    ca: "la versió mínima és a les seves condicions",
    de: "die Mindestversion steht in seinen Bedingungen",
    en: "the minimum version is in its terms",
    es: "la versión mínima está en sus condiciones",
    fr: "la version minimale figure dans ses conditions",
    id: "versi minimumnya ada di ketentuannya",
    it: "la versione minima è nelle sue condizioni",
    nl: "de minimale versie staat in de voorwaarden",
    pl: "minimalna wersja jest w jego warunkach",
    pt: "a versão mínima está nas suas condições",
    tr: "en düşük sürüm koşullarında yazar",
    vi: "phiên bản tối thiểu có trong điều khoản",
  };

  it("/how-it-works: el primer botón del héroe lleva a la instalación con hero.ctaInstall", () => {
    const src = codigo("app/[locale]/how-it-works/page.tsx");
    const acciones = src.slice(src.indexOf("acciones={"), src.indexOf("</GridBackground>"));
    expect(acciones).toMatch(/^acciones=\{\s*<>\s*<a className="btn btn-lg" href="#install-sdk">\s*\{t\("hero\.ctaInstall"\)\}\s*<\/a>/);
  });

  for (const loc of LOCALES) {
    it(`${loc}: el botón de /how-it-works dice lo mismo que el de la portada y /pricing`, () => {
      const d = cargar(loc);
      expect(d["landing.hero.ctaOss"]).toBe(GRATIS[loc]);
      expect(d["howItWorks.hero.ctaInstall"]).toBe(d["landing.hero.ctaOss"]);
      expect(d["howItWorks.hero.ctaInstall"]).toBe(d["pricingPage.access.install"]);
      expect(publicas(d).filter(([, v]) => v === OPEN_SOURCE[loc]).map(([k]) => k)).toEqual([]);
    });

    it(`${loc}: Claude Code — «por defecto» no cambia el tráfico, y al salir da el ahorro por base`, () => {
      const t = cargar(loc)["howItWorks.caseCodeBody"]!;
      expect(t).toContain(BASE[loc]);
      // La frase de la suscripción es la primera; «por defecto» va dentro de ella.
      const primera = t.slice(0, t.indexOf(":"));
      expect(primera, loc).toMatch(/defaults|por defecto|per defecte|Standardeinstellungen|par défaut|pengaturan bawaan|impostazioni predefinite|standaardinstellingen|ustawieniach domyślnych|por defeito|varsayılan ayarlarla|cấu hình mặc định/);
    });

    it(`${loc}: la tarjeta de open core nombra la serialización compacta entre las que van por defecto`, () => {
      expect(cargar(loc)["landing.explica.pasos.3.body"]).toMatch(SERIALIZACION[loc]);
    });

    it(`${loc}: la FAQ y la clave de Measure de la portada dicen desde qué versión ahorra`, () => {
      const d = cargar(loc);
      const faq = d["landing.faq.items.2.a"]!;
      expect(faq).not.toContain(FAQ_VIEJA[loc]);
      expect(faq).not.toMatch(/[0-9]/);
      const medir = d["landing.pricing.plans.medir.body"]!;
      expect(medir).toContain("@bivelio/savings-layer {saves}");
      const t = createTranslator({ locale: loc, messages: crudo(loc), onError: (e) => { throw e; } });
      const pintado = (t as unknown as (k: string, p: object) => string)("landing.pricing.plans.medir.body", {
        seats: 5,
        requests: "20.000",
        version: VERSION_MINIMA_MEDIR,
        saves: VERSION_MEDIR_AHORRA,
      });
      expect(pintado).toContain("@bivelio/savings-layer 1.2.5");
      expect(pintado).toContain("0.4.33");
    });

    it(`${loc}: el correo de ejemplo del alta está traducido, igual que el de la llamada de 15 min`, () => {
      const d = cargar(loc);
      expect(d["auth.emailPlaceholder"]).toBe(d["landing.cta15.placeholder"]);
      expect(d["auth.emailPlaceholder"]).toMatch(/^[^@\s]+@[^@\s]+\.[a-z]+$/);
    });
  }

  it("en/es: el texto exacto del cierre de la FAQ de Measure", () => {
    // 17-12-2026 · «con una clave de Measure»: la receta del panel para Measure ya no
    // lleva clave de licencia. Lo que solo observa es una versión anterior a VERSION_MEDIR_AHORRA (1.2.5)
    // CON esa clave; sin clave, desde la 1.0.0, corre en modo comunitario (CHANGELOG).
    expect(cargar("en")["landing.faq.items.2.a"]).toMatch(/ Older versions of the package only observe with a Measure key; the pricing page says from which version it saves\.$/);
    expect(cargar("es")["landing.faq.items.2.a"]).toMatch(/ Con versiones antiguas del paquete, una clave de Measure solo observa; la página de precios dice desde qué versión ahorra\.$/);
  });

  it("AuthForm pide el correo de ejemplo a los mensajes, no en inglés a mano", () => {
    const src = codigo("app/components/AuthForm.tsx");
    expect(src).toContain('placeholder={t("emailPlaceholder")}');
    expect(src).not.toContain("you@company.com");
  });

  it("de: «Seats» en todo lo público, como en las tarjetas; ningún «Sitz»/«Sitze»", () => {
    expect(publicas(cargar("de")).filter(([, v]) => /\bSitze?\b/.test(v)).map(([k]) => k)).toEqual([]);
    expect(cargar("de")["pricingPage.plans.medir.body"]).toContain("<b>{seats} Seats</b>");
  });
});

/**
 * MEASURE = EXACTAMENTE LO MISMO QUE SIN CLAVE (decisión del dueño, 21-11-2026
 * 21:45 UTC). Hasta esa hora la 1.2.4 tenía una excepción: con cualquier clave,
 * Measure incluida, el recorte de resultados de herramientas sustituidos solo
 * actuaba dentro de un bucle de herramientas en Anthropic. El dueño la quitó
 * para Measure: «en modo gratis y open source debemos poder dar el servicio
 * que decimos». La excepción queda SOLO para las licencias de pago (Pro, Team,
 * Enterprise), y la web la cuenta donde están sus condiciones: Pro en /pricing
 * (Team es «lo mismo que Pro»). Por eso:
 *   · donde Measure se ofrece, «exactamente las mismas palancas», sin la forma
 *     corta vieja («una excepción para el recorte, ver el README»);
 *   · sus condiciones dicen que el recorte va incluido y no dan la excepción;
 *   · la excepción, en todo lo público, solo en las condiciones de Pro.
 * Las claves del panel (dashboard.measurePlan.*) las cambia otra rama.
 * Las condiciones tampoco dicen que el ahorro real se mida todo «con el
 * contador del proveedor»: el panel enseña lo medido y lo estimado aparte
 * (dashboard.measurePlan.card.realContext).
 */
describe("Measure aplica exactamente las mismas palancas que sin clave; el recorte, excepción solo de pago", () => {
  /** La forma corta vieja: ya no va en ningún texto público. */
  const VIEJA: Record<Loc, string> = {
    ca: "(amb una excepció en el retall de resultats d'eines, explicada al README)",
    de: "(mit einer Ausnahme beim Kürzen von Tool-Ergebnissen, siehe README)",
    en: "(one exception for tool-result trimming, see the README)",
    es: "(con una excepción en el recorte de resultados de herramientas, explicada en el README)",
    fr: "(avec une exception pour l'élagage des résultats d'outils, voir le README)",
    id: "(dengan satu pengecualian untuk pemangkasan hasil alat, lihat README)",
    it: "(con un'eccezione per il taglio dei risultati degli strumenti, vedi il README)",
    nl: "(met één uitzondering voor het inkorten van toolresultaten, zie de README)",
    pl: "(z jednym wyjątkiem dotyczącym przycinania wyników narzędzi, opisanym w README)",
    pt: "(com uma exceção no corte de resultados de ferramentas, descrita no README)",
    tr: "(tek istisna araç sonuçlarının kırpılmasında, bkz. README)",
    vi: "(có một ngoại lệ về việc cắt bớt kết quả công cụ, xem README)",
  };
  /** «Exactamente las mismas palancas», en cada idioma. */
  const EXACTA: Record<Loc, RegExp> = {
    ca: /exactament les mateixes palanques/i,
    de: /genau (dieselben|denselben) Hebel/i,
    en: /exactly the same levers/i,
    es: /exactamente las mismas palancas/i,
    fr: /exactement les mêmes leviers/i,
    id: /tuas yang persis sama/i,
    it: /esattamente le stesse leve/i,
    nl: /precies dezelfde hendels/i,
    pl: /dokładnie (te same|tymi samymi) dźwign/i,
    pt: /exatamente as mesmas alavancas/i,
    tr: /birebir aynı/i,
    vi: /đòn bẩy y hệt/i,
  };
  /** La excepción del recorte (las palabras del README de la 1.2.4): solo con licencia de pago. */
  const SOLO_PAGO: Record<Loc, RegExp> = {
    ca: /només actua dins d'un bucle d'eines a Anthropic/,
    de: /ausschließlich innerhalb einer Tool-Schleife auf Anthropic/,
    en: /only acts inside a tool loop on Anthropic/,
    es: /solo actúa dentro de un bucle de herramientas en Anthropic/,
    fr: /n'agit qu'à l'intérieur d'une boucle d'outils sur Anthropic/,
    id: /hanya bekerja di dalam loop alat di Anthropic/,
    it: /agisce solo dentro un ciclo di strumenti su Anthropic/,
    nl: /alleen binnen een toollus op Anthropic/,
    pl: /działa tylko wewnątrz pętli narzędzi na Anthropic/,
    pt: /só atua dentro de um ciclo de ferramentas na Anthropic/,
    tr: /yalnızca Anthropic'teki bir araç döngüsü içinde çalışır/,
    vi: /chỉ hoạt động bên trong một vòng lặp công cụ trên Anthropic/,
  };
  const OFRECEN = [
    "landing.pricing.plans.medir.body",
    "landing.faq.items.2.a",
    "landing.closing.sub",
    "pricingPage.cards.medir.summary",
  ] as const;

  for (const loc of LOCALES) {
    it(`${loc}: donde se ofrece Measure y en sus condiciones, exactamente las mismas palancas, sin excepción`, () => {
      const d = cargar(loc);
      for (const k of [...OFRECEN, "pricingPage.plans.medir.body"]) {
        expect(d[k], `${loc} ${k}`).toMatch(EXACTA[loc]);
        expect(d[k], `${loc} ${k}`).not.toContain(VIEJA[loc]);
        expect(d[k], `${loc} ${k}`).not.toMatch(SOLO_PAGO[loc]);
      }
      // Sigue formateando (ICU) con los apóstrofos.
      const t = createTranslator({ locale: loc, messages: crudo(loc), onError: (e) => { throw e; } });
      const tarjeta = (t as unknown as (k: string, p: object) => string)("pricingPage.cards.medir.summary", { saves: VERSION_MEDIR_AHORRA });
      expect(tarjeta).toMatch(EXACTA[loc]);
    });

    it(`${loc}: la excepción del recorte, en lo público, solo en las condiciones de Pro (licencia de pago)`, () => {
      const d = cargar(loc);
      expect(d["pricingPage.plans.pro.body"], loc).toMatch(SOLO_PAGO[loc]);
      expect(publicas(d).filter(([k, v]) => k !== "pricingPage.plans.pro.body" && SOLO_PAGO[loc].test(v)).map(([k]) => k), loc).toEqual([]);
      expect(publicas(d).filter(([, v]) => v.includes(VIEJA[loc])).map(([k]) => k), loc).toEqual([]);
    });
  }

  it("en/es: ningún texto público dice «the same levers» / «las mismas palancas» sin «exactly» / «exactamente»", () => {
    const en = cargar("en");
    const es = cargar("es");
    expect(publicas(en).filter(([, v]) => /same levers/i.test(v) && !/exactly the same levers/i.test(v)).map(([k]) => k)).toEqual([]);
    expect(publicas(es).filter(([, v]) => /mismas palancas/i.test(v) && !/exactamente las mismas palancas/i.test(v)).map(([k]) => k)).toEqual([]);
    expect(publicas(en).filter(([, v]) => /one exception for tool-result trimming|except that trimming/i.test(v)).map(([k]) => k)).toEqual([]);
    expect(cargar("en")["pricingPage.plans.medir.body"]).toContain("exactly the same levers as the open core with no key, trimming of superseded tool results included");
  });

  it("en/es: las condiciones dan el ahorro real con lo medido y lo estimado aparte, no todo «con el contador del proveedor»", () => {
    const en = cargar("en")["pricingPage.plans.medir.body"]!;
    const es = cargar("es")["pricingPage.plans.medir.body"]!;
    expect(en).toContain("your real savings, measured and estimated kept apart;");
    expect(en).not.toContain("measured with your provider's own counter");
    expect(es).toContain("tu ahorro real, con lo medido y lo estimado por separado;");
    expect(es).not.toContain("medido con el contador de tu proveedor");
  });
});
