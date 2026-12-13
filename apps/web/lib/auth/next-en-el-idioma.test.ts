import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { localeDelNext, safeNextPath } from "@/app/auth/safe-next";
import { idiomaDe } from "@/lib/correo/auth-hook";
import { locales } from "@/i18n/config";
import { nextEnElIdioma } from "./next-en-el-idioma";

/**
 * QUIEN CAMBIA DE IDIOMA EN EL ALTA RECIBE EL CORREO EN EL QUE ELIGIÓ
 * (auditoría del 10-12, ADS-M3). El selector de idioma conserva la query, y
 * con ella un `next` en el idioma de antes; AuthForm lo pone en el de la
 * página antes de pedir un correo.
 */

const APP_WEB = fileURLToPath(new URL("../../", import.meta.url));

describe("nextEnElIdioma", () => {
  it("cambia el prefijo de idioma por el de la página, y nada más", () => {
    expect(nextEnElIdioma("/en/dashboard?plan=pro", "es")).toBe("/es/dashboard?plan=pro");
    expect(nextEnElIdioma("/en/dashboard?plan=pro&periodo=anual#x", "ca")).toBe("/ca/dashboard?plan=pro&periodo=anual#x");
    expect(nextEnElIdioma("/de/invitacion/bvi_9f2c1e0b7a", "fr")).toBe("/fr/invitacion/bvi_9f2c1e0b7a");
    expect(nextEnElIdioma("/en", "es")).toBe("/es");
    expect(nextEnElIdioma("/en?x=1", "es")).toBe("/es?x=1");
    expect(nextEnElIdioma("/es/dashboard", "es")).toBe("/es/dashboard");
    // Un `en` que no es el primer segmento no se toca.
    expect(nextEnElIdioma("/es/guides/en", "fr")).toBe("/fr/guides/en");
    expect(nextEnElIdioma("/es/dashboard?lang=en&next=/en/x", "it")).toBe("/it/dashboard?lang=en&next=/en/x");
  });

  it("sin prefijo, se lo pone si va a una página que lo lleva (también el `/dashboard` de respaldo de safeNextPath)", () => {
    expect(nextEnElIdioma("/dashboard", "es")).toBe("/es/dashboard");
    expect(nextEnElIdioma(safeNextPath("//evil.example"), "de")).toBe("/de/dashboard");
    expect(nextEnElIdioma("/dashboard/install?x=1", "es")).toBe("/es/dashboard/install?x=1");
    expect(nextEnElIdioma("/pricing#oferta", "es")).toBe("/es/pricing#oferta");
    expect(nextEnElIdioma("/", "es")).toBe("/es");
  });

  it("lo demás queda tal cual: rutas sin idioma, ficheros, un idioma escrito con %, un idioma de la página que no existe", () => {
    for (const next of ["/auth/callback?next=%2Fes%2Fdashboard", "/api/license/current", "/llms.txt", "/%65s/dashboard", "/es/dashboard"]) {
      expect(nextEnElIdioma(next, "xx"), next).toBe(next);
    }
    for (const next of ["/auth/callback?next=%2Fes%2Fdashboard", "/api/license/current", "/llms.txt", "/%65s/dashboard"]) {
      expect(nextEnElIdioma(next, "es"), next).toBe(next);
    }
  });

  it("el correo y la confirmación salen en el idioma de la página", () => {
    for (const l of locales) {
      const next = nextEnElIdioma("/en/dashboard?plan=pro", l);
      expect(localeDelNext(next, locales), l).toBe(l);
      const redirect = `https://savings.bivelio.com/auth/callback?next=${encodeURIComponent(next)}&gclid=Cj0KCQ-abc_123`;
      expect(idiomaDe(redirect), l).toBe(l);
    }
  });

  it("AuthForm lo aplica antes de los dos destinos de correo del alta: la confirmación y el enlace para entrar que se pide con el botón", () => {
    const src = readFileSync(`${APP_WEB}app/components/AuthForm.tsx`, "utf8");
    const linea = "const nextSignup = encodeURIComponent(destino ? nextEnElIdioma(destino, locale) : `/${locale}/dashboard`);";
    expect(src).toContain(linea);
    const i = src.indexOf(linea);
    expect(i).toBeLessThan(src.indexOf("supabase.auth.signUp("));
    // Opción D (13-12-2026): el alta ya no manda el enlace; guarda adónde llevaría, y lo manda el botón.
    expect(src.indexOf("setRedirectDelEnlace(")).toBeGreaterThan(-1);
    expect(i).toBeLessThan(src.indexOf("setRedirectDelEnlace("));
    expect(src.match(/auth\/callback\?next=\$\{nextSignup\}/g)).toHaveLength(2);
    // La recuperación ya iba en el idioma de la página.
    expect(src).toContain("const next = encodeURIComponent(`/${locale}/reset-password`);");
  });
});
