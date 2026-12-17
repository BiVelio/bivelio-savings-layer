import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * 17-12-2026 · LA CLAVE MEASURE FUERA DEL CÓDIGO DE LA APP, EN LOS 12 IDIOMAS.
 *
 * Con la Measure como `licenseKey` y `licenseServerUrl`, una capa que pasa 72 h sin
 * respuesta de savings.bivelio.com falla cerrada; el panel ya no la pone en la
 * receta gratis (WRAP_MEDIR). Lo que dicen los textos que acompañan a esa receta:
 *
 *  · quien ya la tiene en BIVELIO_LICENSE_KEY (el consejo antiguo del panel), que la
 *    quite del entorno de la APP; el gateway `bvsala` puede guardarla de respaldo
 *    para arrancar, en su propio entorno (gateway/bin.ts, BIVELIO_LICENSE_KEY);
 *  · hasta la próxima versión, el `init` publicado sigue nombrándola: en Measure se
 *    deja sin poner;
 *  · la receta sin clave de licencia pide la 1.0.0 o posterior (antes, sin
 *    `licenseKey`, la capa fallaba cerrada: CHANGELOG.md, «1.0.0 — the open-core release»);
 *  · las frases absolutas hablan del SDK: el gateway con solo la clave de servicio sí
 *    necesita savings.bivelio.com para arrancar (gateway/license.ts).
 */

const LOCALES = ["ca", "de", "en", "es", "fr", "id", "it", "nl", "pl", "pt", "tr", "vi"] as const;

type Plano = Record<string, string>;
function aplanar(o: unknown, p = ""): Plano {
  if (o !== null && typeof o === "object") {
    return Object.entries(o as Record<string, unknown>).reduce<Plano>((acc, [k, v]) => Object.assign(acc, aplanar(v, p ? `${p}.${k}` : k)), {});
  }
  return { [p]: String(o) };
}
const cargar = (loc: string): Plano => aplanar(JSON.parse(readFileSync(new URL(`./${loc}.json`, import.meta.url), "utf8")));

const NUEVAS = [
  "dashboard.measurePlan.keyHint",
  "dashboard.installLicensePanel.finalNoteFree",
  "dashboard.installLicensePanel.initNoteFree",
  "dashboard.installLicensePanel.initNoteFreeNoPlan",
  "dashboard.installLicensePanel.step1Free",
  "dashboard.installLicensePanel.step2Free",
] as const;

describe("la clave Measure fuera del código de la app", () => {
  const en = cargar("en");

  for (const loc of LOCALES) {
    it(`${loc}: quitarla de BIVELIO_LICENSE_KEY, dejarla sin poner aunque init la nombre, y desde la 1.0.0`, () => {
      const d = cargar(loc);
      const pista = d["dashboard.measurePlan.keyHint"]!;
      expect(pista, loc).toContain("BIVELIO_LICENSE_KEY");
      expect(pista, loc).toContain("bvsala");
      expect(pista, loc).toContain("SDK");
      // Texto plano: el botón lo pinta con t(), sin etiquetas.
      expect(pista, loc).not.toMatch(/<\/?\w+>/);

      const nota = d["dashboard.installLicensePanel.finalNoteFree"]!;
      expect(nota, loc).toContain("<code>BIVELIO_LICENSE_KEY</code>");
      expect(nota, loc).toContain("@bivelio/savings-layer 1.0.0");
      expect(nota, loc).not.toMatch(/\b72\b/);

      for (const k of ["initNoteFree", "initNoteFreeNoPlan"]) {
        const init = d[`dashboard.installLicensePanel.${k}`]!;
        for (const c of ["<code>BIVELIO_LICENSE_KEY</code>", "<code>BIVELIO_SERVICE_KEY</code>", "<code>init</code>"]) {
          expect(init, `${loc} ${k} ${c}`).toContain(c);
        }
        expect(init, `${loc} ${k}`).toContain("savings.bivelio.com");
      }
      // Sin plan: la clave de servicio manda el uso una vez reclamada Measure (botón de arriba).
      expect(d["dashboard.installLicensePanel.initNoteFreeNoPlan"], loc).toContain("Measure");

      // El paso 2 de quien no paga: la clave de servicio, sin licencia que renovar.
      const paso2 = d["dashboard.installLicensePanel.step2Free"]!;
      expect(paso2, loc).toContain("<code>bvk_…</code>");
      expect(paso2, loc).toContain("Measure");
      expect(paso2, loc).not.toContain("BIVELIO_LICENSE_KEY");
      // Las etiquetas que el panel sabe pintar, en orden: el título en <b>, el prefijo
      // de la clave en <code> y el botón «Test my key» en <b>.
      const etiquetas = (t: string) => (t.match(/<\/?\w+>/g) ?? []).join("");
      expect(etiquetas(paso2), loc).toBe(etiquetas("<b>x</b><code>x</code><b>x</b>"));

      expect(d["dashboard.installLicensePanel.step1Free"], loc).toContain("Measure");
      expect(d["landing.faq.items.2.a"], loc).toContain("SDK");

      if (loc !== "en") {
        for (const k of NUEVAS) expect(d[k], `${loc} ${k} se quedó en inglés`).not.toBe(en[k]);
      }
    });
  }

  it("en: las frases exactas", () => {
    expect(en["dashboard.measurePlan.keyHint"]).toBe(
      "This organization is on Measure now. Don't put this key in your app's code: the service key from step 2 alone sends your usage to this dashboard, and with no license key the SDK never stops just because savings.bivelio.com does not answer. If your app's environment already has it as BIVELIO_LICENSE_KEY, remove it from there; only the bvsala gateway may keep it, in its own environment, as a fallback to start. If you upgrade, this page gives you the paid key and how to use it.",
    );
    expect(en["dashboard.installLicensePanel.initNoteFree"]).toBe(
      "On the free Measure plan, leave <code>BIVELIO_LICENSE_KEY</code> unset even if <code>init</code> mentions it: set only <code>BIVELIO_SERVICE_KEY</code>. That alone sends your usage to this dashboard, and with no license key savings.bivelio.com cannot stop your app.",
    );
    expect(en["dashboard.installLicensePanel.initNoteFreeNoPlan"]).toBe(
      "On the free Measure plan, leave <code>BIVELIO_LICENSE_KEY</code> unset even if <code>init</code> mentions it: set only <code>BIVELIO_SERVICE_KEY</code>. That alone sends your usage to this dashboard once your organization has claimed Measure (button above), and with no license key savings.bivelio.com cannot stop your app.",
    );
    expect(en["dashboard.installLicensePanel.step2Free"]).toBe(
      "<b>2 · Create & verify a service-account key</b> — a machine credential (<code>bvk_…</code>) that reports counts-only usage (your seats & savings) to this dashboard. On the free Measure plan it is the only key your app needs. Only its hash is stored. Create one, then <b>Test my key</b> to confirm it's live.",
    );
    expect(en["dashboard.installLicensePanel.step2Free"]).not.toMatch(/renewed license|billing period/);
    expect(en["landing.faq.items.2.a"]).not.toContain("the layer keeps serving");
  });
});
