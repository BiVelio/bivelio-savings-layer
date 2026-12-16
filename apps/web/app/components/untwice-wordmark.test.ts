import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * THE «UnTwice.» WORDMARK AND ITS LOCKUP.
 *
 * The wordmark is drawn, not typed: a brand-colour circle over the «i» and a
 * brand-colour final period (app/untwice.css). Its geometry was measured on
 * Plus Jakarta Sans and is the same as on untwice.com: a hand edit that moves
 * a number puts the dot inside the stem or off the baseline, and nothing else
 * would notice. This pins the numbers, the markup the drawing needs and the
 * honesty rules of the lockup.
 */
const leer = (ruta: string) => readFileSync(new URL(ruta, import.meta.url), "utf8");
const css = leer("../untwice.css");
const marca = leer("./UnTwiceWordmark.tsx");
const logo = leer("./UnTwiceLogo.tsx");
/** The declarations of one rule, by its exact selector. */
function regla(selector: string): string {
  const i = css.indexOf(`\n${selector} {`);
  expect(i, selector).toBeGreaterThan(-1);
  return css.slice(i, css.indexOf("}", i));
}

describe("«UnTwice.» wordmark", () => {
  it("the dots are one brand colour, like «BiVelio.» on bivelio.com (day theme)", () => {
    expect(regla(".wm")).toContain("--wm-dot: #00A9CC;");
    expect(regla(".wm-i::before, .wm-dot::before")).toContain("background: var(--wm-dot);");
  });

  it("the circle is .21 em, over the «i» and on the baseline for the period", () => {
    expect(regla(".wm-i::before, .wm-dot::before")).toContain("width: .21em; height: .21em; border-radius: 50%;");
    expect(regla(".wm-i::before")).toContain("margin: 0 -.235em 0 .025em; top: -.565em;");
    expect(regla(".wm-dot::before")).toContain("margin: 0 -.305em 0 .095em;");
  });

  it("the letter's own dot is not painted: the «i» is filled only up to .672 em", () => {
    expect(regla(".wm-i")).toContain("100% .672em");
    expect(regla(".wm-i")).toContain("background-clip: text;");
  });

  it("the letters stay real text, so copy, search and screen readers get the word", () => {
    expect(marca).toContain('UnTw<span className="wm-i">i</span>ce<span className="wm-dot">.</span>');
    expect(marca).toContain('B<span className="wm-i">i</span>Vel<span className="wm-i">i</span>o<span className="wm-dot">.</span>');
    // No dotless «ı» in the markup: it would be copied as "UnTwıce".
    expect(marca.replace(/\/\*[\s\S]*?\*\//g, "")).not.toContain("ı");
  });

  it("forced colours and print fall back to the plain letters", () => {
    expect(css).toMatch(/@media print, \(forced-colors: active\) \{\s*\.wm-i, \.wm-dot \{[^}]*background: none;/);
  });

  it("no ® or ™ anywhere in the lockup", () => {
    for (const fuente of [marca, logo]) expect(fuente.replace(/\/\*[\s\S]*?\*\//g, "")).not.toMatch(/[®™]/);
  });
});

describe("UnTwice lockup", () => {
  it("its accessible name is «UnTwice by BiVelio», read once", () => {
    expect(logo).toContain('export const NOMBRE_DEL_LOGO = "UnTwice by BiVelio";');
    // The drawing and the words are hidden; the link that wraps them carries the name.
    expect(logo).toMatch(/<span className=\{\[\s*"ut-logo"[^>]*aria-hidden="true">/);
    for (const f of ["./NavBar.tsx", "./Footer.tsx"]) expect(leer(f), f).toContain("aria-label={NOMBRE_DEL_LOGO}");
  });

  it("the gradient is in user space, so the straight shortcut line is painted, and each logo has its own id", () => {
    expect(logo).toContain('gradientUnits="userSpaceOnUse" x1="10" y1="0" x2="110" y2="0"');
    const ids = ["./NavBar.tsx", "./Footer.tsx", "../[locale]/page.tsx"].flatMap((f) => [...leer(f).matchAll(/<UnTwiceLogo id="([^"]+)"/g)].map((m) => m[1]));
    expect(ids).toEqual(["nav", "pie", "heroe"]);
  });

  it("the header shows the UnTwice lockup on every route that paints it: the Savings logo of the account routes is gone (12-12-2026)", () => {
    const nav = leer("./NavBar.tsx");
    expect(nav).toContain('<Link href="/" className="nav-brand ut-marca" aria-label={NOMBRE_DEL_LOGO}>');
    expect(nav).not.toMatch(/Savings by BiVelio|SavingsLogo/);
  });
});

describe("the home hero carries one pill", () => {
  // Owner's decision (09-12-2026): above the headline only the cross-link to
  // untwice.com stays; the «UnTwice Measured on every call.» label is gone.
  const portada = leer("../[locale]/page.tsx");
  const heroe = portada.slice(portada.indexOf('className="hpanel-copy"'), portada.indexOf("<h1>"));
  it("the cross-link to untwice.com is the only element above the h1", () => {
    expect(heroe.match(/className="ut-cruce"/g)).toHaveLength(1);
    expect(heroe).toContain('<UnTwiceLogo id="heroe" />');
    expect(heroe.match(/<(a|p|div|span) className="[^"]*"/g)?.filter((e) => !e.includes("ut-cruce"))).toEqual([]);
  });
  it("the second label and its styles are gone", () => {
    expect(portada).not.toContain("hero-sello");
    expect(portada).not.toMatch(/on every call/i);
    for (const hoja of ["../globals.css", "../untwice.css"]) expect(leer(hoja)).not.toContain("hero-sello");
  });
});

describe("the umbrella footer", () => {
  const pie = leer("./Footer.tsx");

  it("shows the ownership line and keeps what is only the app's", () => {
    // Con las palabras del pie del acceso y la sede de siempre detrás (12-12-2026).
    expect(pie).toContain('lineaDePropiedadDelPie(ta("footerOwner"), t("footer.ownership"))');
    // The CTA band, the campaign badge and the cookie settings button stay.
    expect(pie).toContain('className="ftr-cta"');
    expect(pie).toContain("<InsigniaDeCampana");
    expect(pie).toContain("<AjustesCookies");
  });

  it("mirrors untwice.com's footer: its three columns, in its order, to its pages (12-12-2026)", () => {
    // Read from fuentes/pie/pie.{en,es,ca,fr}.html in the UnTwice repository.
    // Without «Migrate to 0.5» since 16-12-2026, as untwice.com's footer (UnTwice #40).
    const colas = ["how-it-works/", "pricing/", "benchmarks/", "guides/", "paper/", "privacy/", "kit/"];
    expect(pie).not.toContain('sitio("migrate-to-0.5")');
    let desde = pie.indexOf("const untwice: Destino[] = [");
    for (const cola of colas) {
      const i = pie.indexOf(`href: sitio("${cola}")`, desde);
      expect(i, cola).toBeGreaterThan(desde);
      desde = i;
    }
    expect(pie.indexOf("href: URL_DEL_CODIGO", desde)).toBeGreaterThan(desde);
    const legal = pie.slice(pie.indexOf("const legal: Destino[] = ["));
    expect(legal.indexOf('sitio("legal/")')).toBeLessThan(legal.indexOf('sitio("pricing/")'));
    expect(legal.indexOf('sitio("pricing/")')).toBeLessThan(legal.indexOf('sitio("privacy/")'));
    expect(legal.indexOf('sitio("privacy/")')).toBeLessThan(legal.indexOf("...LEGAL_DOCS.map"));
    // No product link stays on this app's own routes, and none to savings.bivelio.com.
    // (`corporateUrl("/privacy", …)` is bivelio.com's privacy policy, not a route of this app.)
    expect(pie.replace(/corporateUrl\("\/[a-z-]+"/g, "")).not.toMatch(/"\/(?:how-it-works|benchmarks|paper|migrate-to-0\.5|guides|pricing|privacy|#measured|#pricing)"/);
    const codigo = pie.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    expect(codigo).not.toMatch(/savings\.bivelio\.com|urlDeUntwice/);
  });

  it("the giant glass word is «UnTwice.», signed «by BiVelio.»", () => {
    expect(pie).toMatch(/className="ftr-wordmark"[^>]*>\s*<UnTwiceWordmark \/>/);
    expect(pie).toMatch(/className="ftr-cristal-firma">\s*by <BivelioFirma \/>/);
  });
});
