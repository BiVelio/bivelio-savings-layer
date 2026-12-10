import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { rutaParaVercel } from "@/lib/medicion/eventos";
import { RUTAS_CON_GOOGLE_ADS, urlPermiteGoogleAds } from "@/lib/medicion/google-ads";
import { HOST_CON_AVISO_EN_EL_ACCESO, RUTAS_CON_AVISO_EN_EL_ACCESO, avisoEnElAcceso, lugarDelAviso } from "./lugar-del-aviso";

/**
 * EL AVISO DE COOKIES EN EL ACCESO Y EL ALTA DE app.untwice.com (migración,
 * fase 0; adenda del plan, punto 2). La elección es de cada host, y la
 * conversión del alta se cuenta en /signup/success: en el host nuevo hay que
 * poder elegir antes, en /login o /signup. Solo elegir: gtag sigue sin correr
 * en esas páginas. En savings.bivelio.com no cambia nada.
 */

const APP_WEB = fileURLToPath(new URL("../../", import.meta.url));

const estado = vi.hoisted(() => ({ pathname: "/es", host: null as string | null }));
vi.mock("next/navigation", () => ({ usePathname: () => estado.pathname }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children }: { href: string; children: ReactNode }) => createElement("a", { href }, children),
}));
// El host solo se sabe en el navegador; aquí se da hecho, como tras hidratar.
vi.mock("./host", () => ({ useHost: () => estado.host }));

const { AvisoCookies } = await import("@/app/components/AvisoCookies");

const TEXTOS = { titulo: "T", cuerpo: "C", cuerpoCorto: "c", aceptar: "A", rechazar: "R", privacidad: "P" };
function pintar(host: string | null, pathname: string): string {
  estado.host = host;
  estado.pathname = pathname;
  const en = (lugar: "cabecera" | "heroe") => renderToStaticMarkup(createElement(AvisoCookies, { textos: TEXTOS, idContenido: "contenido", lugar }));
  return en("cabecera") + en("heroe");
}

describe("el aviso en el acceso y el alta", () => {
  it("solo en app.untwice.com y solo en /login y /signup", () => {
    expect(HOST_CON_AVISO_EN_EL_ACCESO).toBe("app.untwice.com");
    expect(RUTAS_CON_AVISO_EN_EL_ACCESO).toEqual(["/[locale]/login", "/[locale]/signup"]);
    for (const r of RUTAS_CON_AVISO_EN_EL_ACCESO) {
      expect(avisoEnElAcceso(r, "app.untwice.com"), r).toBe(true);
      expect(lugarDelAviso(r), r).toBe("cabecera");
      for (const host of ["savings.bivelio.com", "bivelio-savings-web.vercel.app", "untwice.com", "www.untwice.com", "app.untwice.com.evil.example", "localhost", "", null]) {
        expect(avisoEnElAcceso(r, host), `${r} ${host}`).toBe(false);
      }
    }
    for (const r of ["/[locale]/dashboard", "/[locale]/dashboard/account", "/[locale]/reset-password", "/[locale]/invitacion/[token]", "/[locale]/[...rest]", "/login", "/signup"]) {
      expect(avisoEnElAcceso(r, "app.untwice.com"), r).toBe(false);
    }
  });

  it("en app.untwice.com se pinta, bajo la cabecera, en /login y /signup de cualquier idioma", () => {
    for (const ruta of ["/es/login", "/en/signup", "/ca/login", "/fr/signup", "/de/signup"]) {
      const html = pintar("app.untwice.com", ruta);
      expect(html, ruta).toMatch(/^<div role="region" class="aviso-cookies" data-lugar="cabecera"/);
      expect(html.match(/class="aviso-cookies"/g), ruta).toHaveLength(1);
    }
  });

  it("en app.untwice.com no se pinta en el panel, la contraseña, la invitación ni un 404", () => {
    for (const ruta of ["/es/dashboard", "/es/dashboard/account", "/es/reset-password", "/es/invitacion/abc", "/es/no-existe"]) {
      expect(pintar("app.untwice.com", ruta), ruta).toBe("");
    }
  });

  it("en savings.bivelio.com, en su copia de Vercel y en el servidor (host desconocido) todo sigue como estaba", () => {
    for (const host of ["savings.bivelio.com", "bivelio-savings-web.vercel.app", null]) {
      for (const ruta of ["/es/login", "/es/signup", "/en/login", "/en/signup", "/es/dashboard", "/es/reset-password"]) {
        expect(pintar(host, ruta), `${host} ${ruta}`).toBe("");
      }
      // Donde ya salía, sigue saliendo igual: uno solo, en su lugar.
      expect(pintar(host, "/es/signup/success"), String(host)).toMatch(/^<div role="region" class="aviso-cookies" data-lugar="cabecera"/);
      expect(pintar(host, "/es/pricing"), String(host)).toMatch(/^<div role="region" class="aviso-cookies" data-lugar="heroe"/);
    }
    // Y en el host nuevo las páginas con Google Ads no cambian.
    expect(pintar("app.untwice.com", "/es/signup/success")).toBe(pintar("savings.bivelio.com", "/es/signup/success"));
    expect(pintar("app.untwice.com", "/es/pricing")).toBe(pintar("savings.bivelio.com", "/es/pricing"));
  });

  it("es solo la elección: gtag sigue sin poder correr en el acceso ni en el alta, en ningún host", () => {
    for (const r of RUTAS_CON_AVISO_EN_EL_ACCESO) expect(RUTAS_CON_GOOGLE_ADS as readonly string[]).not.toContain(r);
    for (const host of ["app.untwice.com", "savings.bivelio.com"]) {
      for (const camino of ["/es/login", "/es/signup", "/es/signup?gclid=abc"]) {
        expect(urlPermiteGoogleAds(`https://${host}${camino}`), `${host}${camino}`).toBe(false);
        expect(rutaParaVercel(new URL(`https://${host}${camino}`).pathname).route).toMatch(/^\/\[locale\]\/(login|signup)$/);
      }
    }
  });

  it("el host se lee al hidratar (en el servidor es `null`): el HTML estático no cambia y no hay desajuste", () => {
    const hook = readFileSync(`${APP_WEB}lib/consentimiento/host.ts`, "utf8");
    expect(hook).toMatch(/useSyncExternalStore\(\s*sinCambios,\s*\(\) => location\.hostname\.toLowerCase\(\),\s*\(\) => null,\s*\)/);
    const src = readFileSync(`${APP_WEB}app/components/AvisoCookies.tsx`, "utf8");
    expect(src).toContain("const aqui = (RUTAS_CON_GOOGLE_ADS as readonly string[]).includes(ruta) || avisoEnElAcceso(ruta, host);");
  });
});
