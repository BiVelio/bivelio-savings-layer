import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { locales } from "@/i18n/config";
import { safeNextPath } from "@/app/auth/safe-next";

import { consultaEnOtroIdioma } from "./consulta-en-otro-idioma";

/**
 * EL SELECTOR DE IDIOMAS DEL ACCESO LLEVA EL `next` AL IDIOMA NUEVO
 * (auditoría final, 12-12-2026). En /nl/signup?next=/nl/dashboard?plan=pro,
 * pasar a English conservaba `next=%2Fnl%2Fdashboard…`, y tras crear la cuenta
 * el panel se abría en neerlandés.
 */
const siguiente = (consulta: string) => new URLSearchParams(consulta).get("next");

describe("consultaEnOtroIdioma", () => {
  it("cambia el idioma del `next` y conserva el plan, el periodo y lo demás", () => {
    const consulta = "?next=%2Fnl%2Fdashboard%3Fplan%3Dpro%26period%3Dyearly";
    const r = consultaEnOtroIdioma(consulta, "en");
    expect(siguiente(r)).toBe("/en/dashboard?plan=pro&period=yearly");
    expect(r).toBe("?next=%2Fen%2Fdashboard%3Fplan%3Dpro%26period%3Dyearly");
  });

  it("con Team, la invitación, el ancla, el clic del anuncio y el tema", () => {
    expect(siguiente(consultaEnOtroIdioma("?next=%2Fde%2Fdashboard%3Fplan%3Dequipo", "fr"))).toBe("/fr/dashboard?plan=equipo");
    expect(siguiente(consultaEnOtroIdioma("?next=%2Fes%2Finvitacion%2Fbvi_abc", "ca"))).toBe("/ca/invitacion/bvi_abc");
    expect(siguiente(consultaEnOtroIdioma("?next=%2Fit%2Fdashboard%2Faccount%23plan", "es"))).toBe("/es/dashboard/account#plan");
    const r = new URLSearchParams(consultaEnOtroIdioma("?gclid=Cj0K-x_1&next=%2Fpt%2Fdashboard%3Fplan%3Dpro&tema=noche", "en"));
    expect([...r.entries()]).toEqual([
      ["gclid", "Cj0K-x_1"],
      ["next", "/en/dashboard?plan=pro"],
      ["tema", "noche"],
    ]);
  });

  it("el idioma solo, sin ruta detrás, también", () => {
    expect(siguiente(consultaEnOtroIdioma("?next=%2Fnl", "en"))).toBe("/en");
    expect(siguiente(consultaEnOtroIdioma("?next=%2Fnl%3Fx%3D1", "en"))).toBe("/en?x=1");
  });

  it("de cualquiera de los doce a cualquiera de los doce", () => {
    for (const de of locales) {
      for (const a of locales) {
        const r = consultaEnOtroIdioma(`?next=${encodeURIComponent(`/${de}/dashboard?plan=pro`)}`, a);
        expect(siguiente(r), `${de} → ${a}`).toBe(`/${a}/dashboard?plan=pro`);
      }
    }
  });

  it("sin nada que cambiar, la consulta vuelve tal cual, carácter a carácter", () => {
    for (const consulta of [
      "",
      "?",
      "?plan=pro",
      "?tema=noche&gclid=a%20b",
      // Ya en el idioma de destino.
      "?next=%2Fen%2Fdashboard%3Fplan%3Dpro",
      // Sin idioma delante, u otro primer segmento que no es un idioma.
      "?next=%2Fdashboard%3Fplan%3Dpro",
      "?next=%2Fenx%2Fdashboard",
      "?next=%2Fdashboard%2Fen",
      // No es una ruta propia: no se toca (safeNextPath la descarta después).
      "?next=%2F%2Fnl.evil.com%2Fdashboard",
      "?next=https%3A%2F%2Fevil.com%2Fnl%2Fdashboard",
      "?next=nl%2Fdashboard",
      "?next=",
    ]) {
      expect(consultaEnOtroIdioma(consulta, "en"), consulta).toBe(consulta);
    }
  });

  it("nunca convierte un destino propio en uno de fuera", () => {
    for (const next of ["/nl/dashboard", "/nl//evil.com", "/nl/\\evil.com", "/nl/..//evil.com", "/nl?x=//evil.com"]) {
      const r = siguiente(consultaEnOtroIdioma(`?next=${encodeURIComponent(next)}`, "en"))!;
      expect(r.startsWith("/en"), next).toBe(true);
      // Lo que no era seguro antes tampoco lo es después, y lo seguro sigue siéndolo.
      expect(safeNextPath(r).startsWith("/"), next).toBe(true);
      expect(safeNextPath(r) === "/dashboard", next).toBe(safeNextPath(next) === "/dashboard");
    }
  });

  it("el selector del acceso la usa en cada enlace", () => {
    const fuente = readFileSync(new URL("./IdiomasDeAcceso.tsx", import.meta.url), "utf8");
    expect(fuente).toContain("${consultaEnOtroIdioma(consulta, idioma)}");
  });
});
