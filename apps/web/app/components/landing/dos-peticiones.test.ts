import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { BANCO_EN_VIVO } from "@/lib/portada/banco-en-vivo";

import { DOS_PETICIONES as D } from "./dos-peticiones";

/**
 * THE TWO ROWS OF THE HOME'S RECEIPT, AGAINST THE PUBLISHED REPORT.
 *
 * `dos-peticiones.ts` carries the figures by hand (the home does not read
 * `docs/` on Vercel). This gate reads them from the report's JSON and requires
 * them to match; it also pins how the home shows them, so a figure cannot be
 * typed into the page or its messages.
 */
const WEB = join(fileURLToPath(new URL(".", import.meta.url)), "..", "..", "..");
const RAIZ = join(WEB, "..", "..");
const LOCALES = ["ca", "de", "en", "es", "fr", "id", "it", "nl", "pl", "pt", "tr", "vi"];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = any;
const informe: J = JSON.parse(readFileSync(join(RAIZ, D.informe), "utf8"));
const modelo: J = (informe.modelos as J[]).find((m) => m.modelo === D.modelo);
const fila = (numero: number): J => (modelo.ensayos as J[]).find((e) => e.brazo === D.brazo && e.pos === numero - 1);

describe("the home's receipt of two requests is two rows of the published GSM8K run", () => {
  it("is the run the home already cites: GSM8K, 28 Sep 2026, SDK 0.4.31, gpt-4o-mini, measured live", () => {
    expect(D.informe).toBe("docs/benchmarks/2026-09-28/gsm8k-0431.json");
    expect(informe.bateria).toBe("gsm8k");
    expect(informe.fecha).toBe(BANCO_EN_VIVO.fecha);
    expect(informe.modo).toBe("LIVE");
    expect(informe.procedencia.version).toBe(BANCO_EN_VIVO.versionSdk);
    expect(D.modelo).toBe("openai/gpt-4o-mini");
    expect(modelo.estado).toBe("medido");
  });

  it("request #3 went to the provider: tokens, cost and latency are the report's (basis: measured)", () => {
    const f = fila(D.proveedor.numero);
    expect(f.huella).toBe(D.huella);
    expect(f.fuente).toBe("provider");
    expect(f.base).toBe("measured");
    expect(f.llamadas).toBe(1);
    expect(f.entrada).toBe(D.proveedor.entrada);
    expect(f.salida).toBe(D.proveedor.salida);
    expect(f.coste).toBeCloseTo(D.proveedor.costeUsd, 9);
    expect(f.latenciaMs).toBeCloseTo(D.proveedor.latenciaMs, 3);
    // What the receipt prints.
    expect(D.proveedor.costeUsd.toFixed(6)).toBe("0.000184");
    expect(Math.round(D.proveedor.latenciaMs)).toBe(1625);
  });

  it("request #13 is the same request, answered from the exact cache with no provider call (basis: reference)", () => {
    const f = fila(D.atajo.numero);
    expect(f.huella).toBe(D.huella);
    expect(f.clase).toBe("repeticion");
    expect(f.fuente).toBe("exact_cache");
    expect(f.base).toBe("reference");
    expect(f.llamadas).toBe(D.atajo.llamadas);
    expect(f.coste).toBe(D.atajo.costeUsd);
    expect(f.entrada + f.salida).toBe(0);
    expect(f.latenciaMs).toBeCloseTo(D.atajo.latenciaMs, 3);
    expect(Math.round(D.atajo.latenciaMs)).toBe(2);
  });

  it("the component formats the constants and types no figure of its own", () => {
    const src = readFileSync(join(WEB, "app/components/landing/ReciboDeDosPeticiones.tsx"), "utf8");
    expect(src).toContain('import { DOS_PETICIONES as D } from "./dos-peticiones";');
    const jsx = src.slice(src.indexOf("return ("));
    expect(jsx.replace(/\{[^{}]*\}/g, "").replace(/"[^"]*"/g, "")).not.toMatch(/[0-9]/);
  });

  for (const loc of LOCALES) {
    it(`${loc}: the receipt's texts exist and carry no digit (figures arrive as parameters)`, () => {
      const m = JSON.parse(readFileSync(join(WEB, "messages", `${loc}.json`), "utf8"));
      const par = m.landing.pair as Record<string, string>;
      for (const k of ["title", "config", "provider", "shortcut", "measured", "reference", "tokens", "calls", "foot", "aria"]) {
        expect(par[k], `${loc} pair.${k}`).toBeTruthy();
        expect(par[k], `${loc} pair.${k}`).not.toMatch(/[0-9%$]/);
      }
      expect(par.tokens).toContain("{entrada}");
      expect(par.tokens).toContain("{salida}");
      expect(par.calls).toContain("{llamadas}");
      expect(par.foot).toContain("{huella}");
      for (const p of ["{a}", "{b}", "{coste}", "{cero}", "{ms}", "{msAtajo}"]) expect(par.aria, `${loc} aria ${p}`).toContain(p);
    });
  }
});
