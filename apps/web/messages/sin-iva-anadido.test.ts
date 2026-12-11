import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * AL PAGAR NO SE AÑADE IVA (decisión del CEO, 10-12-2026: «somos empresa B2B
 * no tenemos IVA en ninguna jurisdiccion»; sin Stripe Tax).
 *
 * Hasta entonces la web decía «IVA no incluido», «sin IVA», que «se aplica la
 * inversión del sujeto pasivo» y que Stripe confirmaba el importe «con
 * impuestos». Nada de eso es verdad: el precio anunciado es el final para
 * empresas. Este test falla si algún catálogo vuelve a decir que el IVA va
 * aparte o a hablar de la inversión del sujeto pasivo.
 *
 * El NIF-IVA que pide el pago sigue (sale en la factura): `pricingPage.seat.vat`
 * lo nombra, sin dar a entender que se cobre IVA.
 */

const LOCALES = ["ca", "de", "en", "es", "fr", "id", "it", "nl", "pl", "pt", "tr", "vi"] as const;
type Locale = (typeof LOCALES)[number];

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

/** Cómo se nombra el IVA en cada idioma. */
const IVA: Record<Locale, RegExp> = {
  ca: /\bIVA\b/,
  de: /\bMwSt\./,
  en: /\bVAT\b/,
  es: /\bIVA\b/,
  fr: /\bTVA\b/,
  id: /\bPPN\b/,
  it: /\bIVA\b/,
  nl: /\bbtw\b/,
  pl: /\bVAT\b/,
  pt: /\bIVA\b/,
  tr: /\bKDV\b/,
  vi: /\bVAT\b/,
};

/**
 * Lo que ya no se puede decir, en cada idioma: que el IVA no está incluido, va
 * aparte o se suma, que el precio es neto o «antes de impuestos», que se aplica
 * la inversión del sujeto pasivo, o que el importe lleva impuestos. No solo las
 * frases que hubo: también las formas habituales de decir lo mismo (las caza el
 * último bloque de tests). `\s+` en lugar de cada espacio: así también casa el
 * espacio duro de «excl. VAT» o «IVA esclusa». Sin palabras sueltas como
 * «netto» o «zusätzlich»: salen en textos que no hablan del IVA («Netto-Ersparnis»,
 * «zusätzlich genutzte Seats»). «HT» y «TTC» distinguen mayúsculas.
 */
const PROHIBIDO: Record<Locale, readonly RegExp[]> = {
  en: [
    /\b(?:VAT|tax(?:es)?)\s+(?:is\s+|are\s+)?(?:not\s+included|excluded|exclusive|extra|on\s+top)/i,
    /excl(?:\.|uding|udes?|uded)?\s+(?:of\s+)?(?:VAT|tax(?:es)?)\b/i,
    /\bex\.?\s+VAT\b|exclusive\s+of\s+(?:VAT|tax(?:es)?)\b|net\s+of\s+(?:VAT|tax(?:es)?)\b/i,
    /(?:\bplus|\+)\s*(?:applicable\s+)?(?:VAT|tax(?:es)?)\b/i,
    /(?:\bnot|n['’]t)\s+include\s+(?:the\s+)?(?:VAT|tax(?:es)?)\b/i,
    /\bbefore\s+(?:VAT|tax(?:es)?)\b|\bpre-?tax\b/i,
    /\bwith\s+taxes|\btaxes\s+included|\bincluding\s+taxes/i,
  ],
  es: [
    /IVA\s+(?:no\s+(?:está\s+)?incluido|excluido|aparte)/i,
    /sin\s+IVA|excluido\s+(?:el\s+)?IVA|no\s+incluyen?\s+(?:el\s+)?IVA/i,
    /(?:más|\+)\s*(?:el\s+)?IVA/i,
    /impuestos\s+(?:no\s+incluidos|excluidos|aparte|incluidos)|(?:con|más)\s+impuestos|antes\s+de\s+impuestos/i,
    /sujeto\s+pasivo/i,
  ],
  ca: [
    /IVA\s+(?:no\s+(?:està\s+)?inclòs|exclòs|a\s+part)/i,
    /sense\s+IVA|exclòs\s+(?:l['’])?IVA|no\s+inclou(?:en)?\s+(?:l['’])?IVA/i,
    /(?:més|\+)\s*(?:l['’])?IVA/i,
    /impostos\s+(?:no\s+inclosos|exclosos|a\s+part|inclosos)|(?:amb|més)\s+impostos|abans\s+d['’]impostos/i,
    /subjecte\s+passiu/i,
  ],
  fr: [
    /TVA\s+(?:non\s+(?:comprise|incluse)|en\s+sus|exclue)/i,
    /hors\s+(?:TVA|taxes?)\b/i,
    /\b(?:HT|TTC)\b/,
    /(?:\bplus|\+)\s*(?:la\s+)?TVA/i,
    /n['’]inclu(?:t|ent)\s+pas\s+(?:la\s+)?TVA|ne\s+comprenn?(?:d|ent)\s+pas\s+(?:la\s+)?TVA/i,
    /autoliquidation|taxes\s+comprises|toutes\s+taxes/i,
  ],
  de: [
    /zzgl\.|zuzüglich/i,
    /(?:ohne|exkl\.?|exklusive)\s+(?:der\s+)?(?:MwSt|Mehrwertsteuer|Umsatzsteuer|USt\.?(?![-\w]))/i,
    /(?:MwSt\.?|Mehrwertsteuer|Umsatzsteuer)\s+(?:ist\s+|wird\s+)?(?:nicht\s+(?:enthalten|inbegriffen|inklusive)|zusätzlich|extra|separat)/i,
    /Netto(?:preis|betr[aä]g)/i,
    /(?:\bplus|\+)\s*(?:MwSt|USt\b)/i,
    /Steuerschuldnerschaft|inklusive\s+Steuern|inkl\.\s+Steuern|mit\s+Steuern|vor\s+Steuern/i,
  ],
  id: [
    /(?:belum|tidak)\s+termasuk\s+(?:PPN|pajak)|termasuk\s+pajak/i,
    /(?:\bditambah|\bplus|\+)\s*(?:PPN|pajak)\b/i,
    /di\s+luar\s+(?:PPN|pajak)|sebelum\s+pajak/i,
  ],
  it: [
    /IVA\s+(?:esclusa|non\s+(?:è\s+)?(?:inclusa|compresa)|a\s+parte)/i,
    /esclus[ao]\s+(?:l['’])?IVA|senza\s+IVA/i,
    /(?:più|\+)\s*(?:l['’])?IVA/i,
    /non\s+(?:includ|comprend)(?:e|ono)\s+(?:l['’])?IVA/i,
    /imposte\s+(?:escluse|non\s+incluse|incluse)|con\s+le\s+imposte|inversione\s+contabile/i,
  ],
  nl: [
    /excl(?:\.|usief)?\s+(?:de\s+)?btw|zonder\s+btw/i,
    /btw\s+(?:is\s+)?(?:niet\s+inbegrepen|exclusief|komt\s+er\s*(?:nog\s+)?bij)/i,
    /(?:\bplus|\+)\s*btw/i,
    /verleggingsregeling|btw\s+verlegd|inclusief\s+belasting/i,
  ],
  pl: [
    /bez\s+VAT|nie\s+(?:zawiera(?:ją)?|obejmuj(?:e|ą))\s+(?:podatku\s+)?VAT/i,
    /(?:\bplus|\+)\s*VAT|doliczon\w*\s+VAT|VAT\s+(?:jest\s+|zostanie\s+|będzie\s+)?dolicza/i,
    /cen[ayi]?\s+netto|kwot[ayi]?\s+netto/i,
    /odwrotne\s+obciążenie|z\s+podatkami/i,
  ],
  pt: [
    /IVA\s+(?:não\s+(?:está\s+)?incluído|excluído|à\s+parte)/i,
    /sem\s+IVA|não\s+inclu(?:i|em)\s+(?:o\s+)?IVA/i,
    /(?:mais|\+)\s*(?:o\s+)?IVA/i,
    /impostos\s+(?:não\s+incluídos|excluídos|à\s+parte|incluídos)|com\s+impostos/i,
    /autoliquidação/i,
  ],
  tr: [
    /KDV\s+(?:hariç|dahil\s+değil|ayrıca)|KDV['’]?siz/i,
    /(?:\+|artı)\s*KDV/i,
    /tersine\s+ödeme|vergiler\s+(?:dahil|hariç)/i,
  ],
  vi: [
    /(?:chưa|không)\s+(?:bao\s+)?gồm\s+(?:VAT|thuế)|gồm\s+thuế/i,
    /chưa\s+(?:có\s+|tính\s+)?VAT|\+\s*VAT/i,
    /trước\s+thuế/i,
  ],
};

/**
 * Los patrones de un idioma y, en todos, los del inglés: «reverse charge» se
 * coló sin traducir en cuatro catálogos, y lo mismo podría pasar con «excl. VAT».
 */
const prohibidoEn = (loc: Locale): readonly RegExp[] => (loc === "en" ? PROHIBIDO.en : [...PROHIBIDO[loc], ...PROHIBIDO.en]);

/** Cómo nombra cada idioma el NIF-IVA que pide el pago. */
const NIF_IVA: Record<Locale, string> = {
  ca: "NIF-IVA",
  de: "USt-IdNr.",
  en: "VAT number",
  es: "NIF-IVA",
  fr: "numéro de TVA",
  id: "nomor PPN",
  it: "partita IVA",
  nl: "btw-nummer",
  pl: "numer VAT",
  pt: "número de IVA",
  tr: "KDV numaran",
  vi: "mã số VAT",
};

/** «Reverse charge» se colaba sin traducir en de, id, tr y vi. */
const INVERSION = /reverse[\s-]?charge/i;

/** Las claves que hablan del IVA (las de antes, ahora con el texto nuevo). */
const CLAVES_DEL_IVA = [
  "auth.signupPlan.exclVat",
  "dashboard.accountPlanStrip.taxNote",
  "landing.pricing.taxNote",
  "pricingPage.offer.scope",
  "pricingPage.seat.vat",
  "pricingPage.cards.provider",
] as const;

describe("al pagar no se añade IVA (CEO, 10-12-2026)", () => {
  for (const loc of LOCALES) {
    it(`${loc}: ningún texto dice que el IVA va aparte, ni habla de inversión del sujeto pasivo`, () => {
      const d = cargar(loc);
      for (const [k, v] of Object.entries(d)) {
        for (const r of prohibidoEn(loc)) expect(v, `${loc} ${k}`).not.toMatch(r);
        expect(v, `${loc} ${k}`).not.toMatch(INVERSION);
      }
    });

    it(`${loc}: las notas del IVA lo nombran, y el resumen del pago ya no habla de impuestos`, () => {
      const d = cargar(loc);
      for (const k of CLAVES_DEL_IVA) {
        expect(d[k], `${loc} ${k}`).toBeTruthy();
        expect(d[k], `${loc} ${k}`).toMatch(IVA[loc]);
      }
      // La misma nota en la portada y en la cuenta.
      expect(d["landing.pricing.taxNote"]).toBe(d["dashboard.accountPlanStrip.taxNote"]);
      // El NIF-IVA se sigue pidiendo (va en la factura).
      expect(d["pricingPage.seat.vat"], `${loc} pricingPage.seat.vat`).toContain(NIF_IVA[loc]);
      const resumen = d["dashboard.accountPlanStrip.summaryNote"]!;
      expect(resumen).toContain("Stripe");
      expect(resumen, `${loc} summaryNote`).not.toMatch(IVA[loc]);
      expect(resumen, `${loc} summaryNote`).not.toMatch(/tax|impuest|impost|Steuer|pajak|belasting|podat|vergi|thuế/i);
    });
  }

  it("en y es: el texto propuesto por el CEO", () => {
    const en = cargar("en");
    const es = cargar("es");
    expect(en["dashboard.accountPlanStrip.taxNote"]).toBe("Final prices for businesses: no VAT is added at checkout.");
    expect(es["dashboard.accountPlanStrip.taxNote"]).toBe("Precios finales para empresas: al pagar no se añade IVA.");
    expect(en["dashboard.accountPlanStrip.summaryNote"]).toBe("Stripe confirms the exact amount before you pay.");
    expect(es["dashboard.accountPlanStrip.summaryNote"]).toBe("Stripe confirma el importe exacto antes de pagar.");
    expect(en["auth.signupPlan.exclVat"]).toBe("no VAT added");
    expect(es["auth.signupPlan.exclVat"]).toBe("no se añade IVA");
    expect(en["pricingPage.offer.scope"]).toMatch(/<b>Final prices for businesses: no VAT is added at checkout\.<\/b>$/);
    expect(es["pricingPage.offer.scope"]).toMatch(/<b>Precios finales para empresas: al pagar no se añade IVA\.<\/b>$/);
  });

  it("el README (y con él llms-full.txt) tampoco dice que el IVA va aparte", () => {
    const readme = readFileSync(new URL("../../../README.md", import.meta.url), "utf8");
    for (const r of PROHIBIDO.en) expect(readme).not.toMatch(r);
    expect(readme).not.toMatch(INVERSION);
    expect(readme).toContain("no VAT added at checkout");
  });

  /**
   * EL DETECTOR CAZA LAS FORMAS HABITUALES, no solo las frases que hubo: si un
   * patrón se rompe o se queda corto, este bloque falla antes de que un texto
   * nuevo vuelva a decir que el IVA va aparte.
   */
  const FORMAS_HABITUALES: Record<Locale, readonly string[]> = {
    en: ["Prices are VAT exclusive.", "Taxes not included.", "VAT is not included.", "Amounts exclude VAT.", "€15 excl. VAT", "€15 ex VAT", "plus VAT", "Prices do not include VAT.", "prices before tax", "with taxes", "VAT extra"],
    es: ["IVA excluido.", "Impuestos aparte.", "IVA no incluido.", "Importes sin IVA.", "Los importes no incluyen IVA.", "15 € + IVA", "más IVA", "impuestos no incluidos", "con impuestos"],
    ca: ["IVA exclòs.", "Imports sense IVA.", "IVA no inclòs.", "No inclouen l’IVA.", "més IVA", "impostos a part"],
    fr: ["Prix HT, hors taxes.", "hors TVA", "TVA non comprise", "15 € TTC", "plus la TVA", "Les montants n’incluent pas la TVA."],
    de: ["Nettopreise, MwSt. wird zusätzlich berechnet.", "zzgl. MwSt.", "zuzüglich MwSt.", "ohne MwSt.", "exkl. MwSt.", "MwSt. nicht enthalten", "Preise vor Steuern"],
    id: ["Harga tidak termasuk PPN.", "belum termasuk PPN", "termasuk pajak", "di luar PPN", "ditambah PPN"],
    it: ["IVA non inclusa.", "IVA esclusa", "esclusa IVA", "più IVA", "I prezzi non includono l’IVA.", "senza IVA"],
    nl: ["Prijzen zonder btw.", "excl. btw", "exclusief btw", "btw niet inbegrepen", "plus btw"],
    pl: ["Ceny netto.", "bez VAT", "nie zawierają VAT", "VAT jest doliczany", "plus VAT"],
    pt: ["IVA não incluído.", "sem IVA", "Os valores não incluem IVA.", "mais IVA", "IVA à parte"],
    tr: ["KDV hariç.", "KDV dahil değil", "KDV'siz fiyatlar", "+KDV", "KDV ayrıca"],
    vi: ["Giá không bao gồm VAT.", "chưa gồm VAT", "chưa bao gồm thuế", "giá trước thuế", "chưa có VAT"],
  };

  for (const loc of LOCALES) {
    it(`${loc}: el detector caza las formas habituales de decir que el IVA va aparte`, () => {
      for (const frase of FORMAS_HABITUALES[loc]) {
        expect(
          prohibidoEn(loc).some((r) => r.test(frase)),
          `${loc}: «${frase}» debería estar prohibida`,
        ).toBe(true);
      }
    });
  }
});
