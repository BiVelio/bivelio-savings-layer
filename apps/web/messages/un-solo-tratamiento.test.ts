import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * UN SOLO TRATAMIENTO POR PÁGINA (auditoría de remates de app.untwice.com,
 * 12-12-2026). Cada pantalla habla a quien la lee de UNA manera:
 *
 *  · En francés, de «vous» en todo el catálogo. El error de /fr/login?error=
 *    auth_callback decía «Demandes-en un nouveau» y la confirmación del enlace
 *    de recuperación, «Vérifie ta boîte», en unas pantallas que tratan de vous;
 *    el panel tenía tres avisos más de tú.
 *  · En alemán, de «du» en lo que ve quien visita las páginas públicas de
 *    app.untwice.com (el acceso, la invitación, la 404 con su cabecera y su pie,
 *    y el aviso de cookies). La 404 decía «Messen Sie es an Ihrem eigenen
 *    Traffic» junto a «Du kannst auch hierhin gehen», y la invitación iba de
 *    «Sie» dentro del marco de acceso, que va de «du».
 *  · En catalán, de «tu» en esas mismas pantallas. La invitación iba de
 *    vós/vosaltres («Inicieu la sessió», «El vostre correu») dentro del marco de
 *    acceso, que va de tu («Reutilitza les respostes que ja vas pagar»).
 *  · La frase del pie de la 404 (`landing.footer.ctaTitle`) tenía el mismo
 *    cruce en portugués (formal entre textos de tu) y en turco (de sen entre
 *    textos de siz).
 *
 * Lo que sigue de usted en el PANEL alemán no lo vigila esta prueba: no es una
 * página pública.
 */

function aplanar(o: unknown, p = ""): Record<string, string> {
  if (o !== null && typeof o === "object") {
    return Object.entries(o as Record<string, unknown>).reduce<Record<string, string>>(
      (acc, [k, v]) => Object.assign(acc, aplanar(v, p ? `${p}.${k}` : k)),
      {},
    );
  }
  return { [p]: String(o) };
}
const cargar = (loc: string) => aplanar(JSON.parse(readFileSync(new URL(`./${loc}.json`, import.meta.url), "utf8")));

/** Lo que ve quien visita las páginas públicas de app.untwice.com: acceso, invitación, 404 (cabecera y pie) y aviso de cookies. */
const PUBLICO = ["auth.", "invitacion.", "notFound.", "cookieBanner.", "nav.", "landing.footer.", "landing.nvidia."];
const publicas = (d: Record<string, string>) => Object.entries(d).filter(([k]) => PUBLICO.some((p) => k.startsWith(p)));

/** Tú en francés: pronombres y posesivos de tú, «t'» elidido, imperativos en -es con «-en»/«-y» y «-toi». */
const TU_FR =
  /(?<![\p{L}\d_])(?:tu|toi|te|ton|ta|tes|tien|tienne|tiens|tiennes)(?![\p{L}\d_])|(?<!\p{L})t['’](?=\p{L})|\p{L}es-(?:en|y)(?!\p{L})|-toi(?!\p{L})/iu;

/** Usted en alemán (con mayúscula: «sie» en minúscula es «ella/ellos/lo»). */
const SIE_DE = /(?<!\p{L})(?:Sie|Ihnen|Ihr|Ihre|Ihrem|Ihren|Ihrer|Ihres)(?!\p{L})/u;

/** Vós/vosaltres en catalán: pronombres y posesivos. */
const VOS_CA = /(?<!\p{L})(?:vostè|vostès|vostre|vostra|vostres|vós|us)(?!\p{L})/iu;
/** Toda palabra en -eu/-iu (la 2.ª del plural: «Inicieu», «Repetiu», «Torneu-ho»…) tiene que ser una de estas, que no lo son. */
const EU_IU_CA = /(?<!\p{L})\p{L}+(?:eu|iu|ïu)(?=-\p{L}|(?!\p{L}))/gu;
const EU_IU_PERMITIDAS = new Set(["teu", "meu", "seu", "correu", "preu", "escriu"]);

describe("un solo tratamiento por página", () => {
  it("fr: de vous en todo el catálogo, también en el acceso, la recuperación y los errores", () => {
    const fr = cargar("fr");
    const conTu = Object.entries(fr)
      .filter(([, v]) => TU_FR.test(v))
      .map(([k, v]) => `${k}: «${v.match(TU_FR)![0]}»`);
    expect(conTu).toEqual([]);
    expect(fr["auth.callbackFailed"]).toBe("Nous n'avons pas pu valider ce lien. Demandez-en un nouveau.");
    expect(fr["auth.resetLinkExpired"]).toBe("Ce lien est invalide ou a expiré. Demandez-en un nouveau.");
    expect(fr["auth.resetEmailSent"]).toBe("Si cet e-mail est enregistré, nous vous avons envoyé un lien. Vérifiez votre boîte de réception.");
  });

  it("de: de du en las páginas públicas (acceso, invitación, 404, cookies)", () => {
    const de = cargar("de");
    const conSie = publicas(de)
      .filter(([, v]) => SIE_DE.test(v))
      .map(([k]) => k);
    expect(conSie).toEqual([]);
    // Las dos frases de la 404 que se cruzaban.
    expect(de["notFound.explore"]).toBe("Du kannst auch hierhin gehen");
    expect(de["landing.footer.ctaTitle"]).toBe("Starte mit einem Workflow. Wachse mit einer gemeinsamen Ansicht.");
  });

  it("ca: de tu en las páginas públicas, como el marco de acceso", () => {
    const ca = cargar("ca");
    const conVos = publicas(ca)
      .filter(([, v]) => VOS_CA.test(v))
      .map(([k]) => k);
    expect(conVos).toEqual([]);
    const plurales = publicas(ca).flatMap(([k, v]) =>
      [...v.matchAll(EU_IU_CA)].map((m) => m[0]).filter((w) => !EU_IU_PERMITIDAS.has(w.toLowerCase())).map((w) => `${k}: ${w}`),
    );
    expect(plurales).toEqual([]);
    // El marco que la invitación comparte con el resto del acceso va de tu.
    expect(ca["auth.escena.lema"]).toMatch(/^Reutilitza /);
  });

  it("la 404 no cruza tratamientos en su frase del pie (pt, tr)", () => {
    // Portugués de tu («Também podes ir para»); turco de siz («Şuraya da gidebilirsiniz»).
    const pt = cargar("pt");
    expect(pt["notFound.explore"]).toBe("Também podes ir para");
    expect(pt["landing.footer.ctaTitle"]).toBe("Começa com um fluxo. Cresce com uma vista partilhada.");
    const tr = cargar("tr");
    expect(tr["notFound.explore"]).toBe("Şuraya da gidebilirsiniz");
    expect(tr["landing.footer.ctaTitle"]).toBe("Tek bir iş akışıyla başlayın. Ortak bir görünümle büyüyün.");
  });
});
