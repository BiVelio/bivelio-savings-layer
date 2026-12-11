import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { HOST_APP } from "@/lib/hosts/reglas";
import { rutaParaVercel } from "@/lib/medicion/eventos";
import { RUTAS_CON_GOOGLE_ADS, urlPermiteGoogleAds } from "@/lib/medicion/google-ads";
import { REGLA_SOLO_EN_APP } from "./consentimiento";
import { RUTAS_CON_AVISO_EN_EL_ACCESO, avisoEnElAcceso, lugarDelAviso, type LugarDelAviso } from "./lugar-del-aviso";

/**
 * EL AVISO DE COOKIES EN EL ACCESO Y EL ALTA DE app.untwice.com (migración,
 * fase 0; adenda del plan, punto 2; auditoría del 10-12, ADS-04). La elección
 * es de cada host, y la conversión del alta se cuenta en /signup/success: en
 * el host nuevo hay que poder elegir antes, en /login o /signup. Solo elegir:
 * gtag sigue sin correr en esas páginas. En savings.bivelio.com no cambia nada.
 *
 * Y sin empujar el formulario: va BAJO la tarjeta (lugar `acceso`, lo pinta
 * AccesoShell) y en el HTML, escondido hasta saber el host
 * (`data-host-por-saber`); el guion previo lo muestra antes del primer pintado
 * solo en app.untwice.com.
 */

const APP_WEB = fileURLToPath(new URL("../../", import.meta.url));
const leer = (f: string) => readFileSync(`${APP_WEB}${f}`, "utf8");

const estado = vi.hoisted(() => ({ pathname: "/es", host: null as string | null }));
vi.mock("next/navigation", () => ({ usePathname: () => estado.pathname }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children }: { href: string; children: ReactNode }) => createElement("a", { href }, children),
}));
// El host solo se sabe en el navegador; aquí se da hecho, como tras hidratar
// (`null`: el servidor y la hidratación).
vi.mock("@/lib/hosts/useHost", () => ({ useHost: () => estado.host }));

const { AvisoCookies } = await import("@/app/components/AvisoCookies");

const TEXTOS = { titulo: "T", cuerpo: "C", cuerpoCorto: "c", aceptar: "A", rechazar: "R", privacidad: "P" };
function pintarEn(host: string | null, pathname: string, lugar: LugarDelAviso): string {
  estado.host = host;
  estado.pathname = pathname;
  return renderToStaticMarkup(createElement(AvisoCookies, { textos: TEXTOS, idContenido: "contenido", lugar }));
}
/** Los tres lugares a la vez, como en una página de acceso (el layout, el héroe y AccesoShell). */
const pintar = (host: string | null, pathname: string) => (["cabecera", "heroe", "acceso"] as const).map((l) => pintarEn(host, pathname, l)).join("");

describe("el aviso en el acceso y el alta", () => {
  it("solo en app.untwice.com (o con el host por saber) y solo en /login y /signup, bajo la tarjeta", () => {
    expect(HOST_APP).toBe("app.untwice.com");
    expect(RUTAS_CON_AVISO_EN_EL_ACCESO).toEqual(["/[locale]/login", "/[locale]/signup"]);
    for (const r of RUTAS_CON_AVISO_EN_EL_ACCESO) {
      expect(lugarDelAviso(r), r).toBe("acceso");
      expect(avisoEnElAcceso(r, HOST_APP), r).toBe(true);
      expect(avisoEnElAcceso(r, null), r).toBe(true);
      for (const host of ["savings.bivelio.com", "bivelio-savings-web.vercel.app", "untwice.com", "www.untwice.com", "app.untwice.com.evil.example", "localhost", ""]) {
        expect(avisoEnElAcceso(r, host), `${r} ${host}`).toBe(false);
      }
    }
    for (const r of ["/[locale]/dashboard", "/[locale]/dashboard/account", "/[locale]/reset-password", "/[locale]/invitacion/[token]", "/[locale]/signup/success", "/[locale]/[...rest]", "/login", "/signup"]) {
      expect(avisoEnElAcceso(r, HOST_APP), r).toBe(false);
      expect(avisoEnElAcceso(r, null), r).toBe(false);
    }
  });

  it("en app.untwice.com se pinta UNO, bajo la tarjeta (lugar `acceso`), en /login y /signup de cualquier idioma", () => {
    for (const ruta of ["/es/login", "/en/signup", "/ca/login", "/fr/signup", "/de/signup"]) {
      const html = pintar(HOST_APP, ruta);
      expect(html, ruta).toMatch(/^<div role="region" class="aviso-cookies" data-lugar="acceso" aria-labelledby="[^"]+" tabindex="-1">/);
      expect(html.match(/class="aviso-cookies"/g), ruta).toHaveLength(1);
      // Con el host ya sabido, sin el atributo que lo esconde.
      expect(html, ruta).not.toContain("data-host-por-saber");
    }
  });

  it("en el servidor (host por saber) va en el HTML, escondido: en app.untwice.com ocupa su sitio desde el primer pintado y no empuja nada al hidratar", () => {
    for (const ruta of ["/es/login", "/es/signup", "/en/signup"]) {
      const html = pintar(null, ruta);
      expect(html, ruta).toMatch(/^<div role="region" class="aviso-cookies" data-lugar="acceso" aria-labelledby="[^"]+" tabindex="-1" data-host-por-saber="">/);
      expect(html.match(/class="aviso-cookies"/g), ruta).toHaveLength(1);
    }
    // La regla que lo esconde (globals.css) y la que lo muestra (el guion previo, solo en app.untwice.com).
    expect(leer("app/globals.css")).toContain("\n[data-host-por-saber] { display: none; }\n");
    expect(REGLA_SOLO_EN_APP).toBe("html [data-host-por-saber]{display:block}");
  });

  it("en app.untwice.com no se pinta en el panel, la contraseña, la invitación ni un 404", () => {
    for (const ruta of ["/es/dashboard", "/es/dashboard/account", "/es/reset-password", "/es/invitacion/abc", "/es/no-existe"]) {
      expect(pintar(HOST_APP, ruta), ruta).toBe("");
      expect(pintar(null, ruta), ruta).toBe("");
    }
  });

  it("en savings.bivelio.com, en su copia de Vercel y en localhost, tras hidratar, todo sigue como estaba", () => {
    for (const host of ["savings.bivelio.com", "bivelio-savings-web.vercel.app", "localhost"]) {
      for (const ruta of ["/es/login", "/es/signup", "/en/login", "/en/signup", "/es/dashboard", "/es/reset-password"]) {
        expect(pintar(host, ruta), `${host} ${ruta}`).toBe("");
      }
      // Donde ya salía, sigue saliendo igual: uno solo, en su lugar.
      expect(pintar(host, "/es/signup/success"), host).toMatch(/^<div role="region" class="aviso-cookies" data-lugar="cabecera"/);
      expect(pintar(host, "/es/pricing"), host).toMatch(/^<div role="region" class="aviso-cookies" data-lugar="heroe"/);
    }
    // Y en el host nuevo y en el servidor las páginas con Google Ads no cambian.
    for (const host of [HOST_APP, null]) {
      expect(pintar(host, "/es/signup/success")).toBe(pintar("savings.bivelio.com", "/es/signup/success"));
      expect(pintar(host, "/es/pricing")).toBe(pintar("savings.bivelio.com", "/es/pricing"));
    }
  });

  it("al elegir bajo la tarjeta, su sitio se queda (invisible e inerte) hasta cambiar de página: la tarjeta no baja (ADS-R3)", () => {
    const aviso = leer("app/components/AvisoCookies.tsx");
    // Solo bajo la tarjeta del acceso, y solo cuando ya se ha visto y se ha cerrado en esta página.
    expect(aviso).toContain('const guardaSuSitio = !visible && hueco && manda && lugar === "acceso";');
    expect(aviso).toContain("if (!visible && !guardaSuSitio) return null;");
    expect(aviso).toContain('if (lugar === "acceso") setHueco(true);');
    // El mismo bloque (mide lo mismo a cualquier ancho), fuera del árbol de accesibilidad y sin foco.
    for (const t of ['data-hueco={guardaSuSitio ? "" : undefined}', "aria-hidden={guardaSuSitio ? true : undefined}", "inert={guardaSuSitio ? true : undefined}", "tabIndex={guardaSuSitio ? undefined : -1}"]) {
      expect(aviso).toContain(t);
    }
    // Lo esconde `visibility` (sigue ocupando su sitio), nunca `display`.
    const css = leer("app/components/acceso/acceso.css");
    const reglas = [...css.matchAll(/(?<!:not\()\[data-hueco\][^{]*\{([^}]*)\}/g)].map((m) => m[1]!.trim());
    expect(reglas).toEqual(["visibility: hidden;"]);
    expect(css).toContain('.acc-col > .aviso-cookies[data-lugar="acceso"][data-hueco] { visibility: hidden; }');
    // En dos columnas el aviso va en el hueco del titular de la escena, que le
    // cede el sitio mientras se ve (y lo recupera al elegir); la plancha no se
    // mueve. Hasta saber el host no se enseña allí, para no coincidir con el titular.
    const dos = css.slice(css.lastIndexOf("@media (min-width: 1024px) and (min-aspect-ratio: 6/5) {"));
    expect(dos).toContain('.acc-col > .aviso-cookies[data-lugar="acceso"] { grid-column: 2; grid-row: 1;');
    expect(dos).toContain('.acc-col > .aviso-cookies[data-lugar="acceso"][data-host-por-saber] { visibility: hidden; }');
    expect(dos).toContain(
      '.acc-cuerpo:has(> .acc-col > .aviso-cookies[data-lugar="acceso"]:not([data-hueco]):not([data-host-por-saber])) :is(.acc-escena-titulo, .acc-lema) { visibility: hidden; }',
    );
    // Antes de elegir no hay hueco: el HTML del servidor es el aviso de siempre.
    expect(pintar(null, "/es/signup")).not.toContain("data-hueco");
    expect(pintar(HOST_APP, "/es/signup")).not.toContain("data-hueco");
  });

  it("es solo la elección: gtag sigue sin poder correr en el acceso ni en el alta, en ningún host", () => {
    for (const r of RUTAS_CON_AVISO_EN_EL_ACCESO) expect(RUTAS_CON_GOOGLE_ADS as readonly string[]).not.toContain(r);
    for (const host of [HOST_APP, "savings.bivelio.com"]) {
      for (const camino of ["/es/login", "/es/signup", "/es/signup?gclid=abc"]) {
        expect(urlPermiteGoogleAds(`https://${host}${camino}`), `${host}${camino}`).toBe(false);
        expect(rutaParaVercel(new URL(`https://${host}${camino}`).pathname).route).toMatch(/^\/\[locale\]\/(login|signup)$/);
      }
    }
  });

  it("el host sale de lib/hosts (un solo `useHost`, un solo HOST_APP) y el aviso lo pinta el marco, bajo la tarjeta", () => {
    expect(() => leer("lib/consentimiento/host.ts")).toThrow();
    const aviso = leer("app/components/AvisoCookies.tsx");
    expect(aviso).toContain('import { useHost } from "@/lib/hosts/useHost";');
    expect(aviso).toContain('const aqui = (RUTAS_CON_GOOGLE_ADS as readonly string[]).includes(ruta) || (lugar === "acceso" && avisoEnElAcceso(ruta, host));');
    for (const f of ["lib/consentimiento/lugar-del-aviso.ts", "lib/medicion/ids-de-clic.ts", "lib/correo/auth-hook.ts", "lib/consentimiento/consentimiento.ts"]) {
      expect(leer(f), f).not.toMatch(/["'`]app\.untwice\.com["'`]/);
    }
    // AccesoShell: la tarjeta, el aviso, el pie y «Ajustes de cookies», en ese
    // orden. «Ajustes de cookies» va en el pie de TODAS las pantallas y el pie
    // no se esconde nunca (acceso.css): solo su línea de propiedad, en una
    // ventana baja.
    const marco = leer("app/components/acceso/AccesoShell.tsx");
    const orden = ["{children}", '<AvisoCookies lugar="acceso"', '<footer className="acc-pie">', '<SoloEnApp className="acc-cookies">'].map((t) => marco.indexOf(t));
    expect(orden.every((i) => i > -1), String(orden)).toBe(true);
    expect([...orden].sort((a, b) => a - b)).toEqual(orden);
    const hoja = leer("app/components/acceso/acceso.css").replace(/\/\*[\s\S]*?\*\//g, "");
    for (const sel of ["acc-pie", "acc-cookies", "acc-ajustes-cookies"]) {
      expect(hoja, sel).not.toMatch(new RegExp(`\\.${sel}\\b[^{]*\\{[^}]*(display: none|visibility: hidden)`));
    }
    // Solo /login y /signup le dan el aviso; las cinco pantallas, «Ajustes de cookies».
    for (const p of ["login", "signup"]) expect(leer(`app/[locale]/${p}/page.tsx`), p).toContain("cookies={await cookiesDelAcceso(locale, { conAviso: true })}");
    for (const p of ["signup/success", "reset-password"]) expect(leer(`app/[locale]/${p}/page.tsx`), p).toContain("cookies={await cookiesDelAcceso(locale)}");
    expect(leer("app/[locale]/invitacion/[token]/page.tsx")).toContain("cookies={await cookiesDelAcceso(locale)}");
    expect(leer("app/[locale]/invitacion/[token]/AceptarInvitacion.tsx")).toContain("cookies={cookies}");
  });

  it("en las pantallas de acceso, el aviso bajo la cabecera va DETRÁS de ella en el DOM: el tabulador sigue el orden que se ve (WCAG 2.4.3)", () => {
    // El layout ya no lo pinta en esas pantallas (quedaba delante de la cabecera de acceso)...
    const layout = leer("app/[locale]/layout.tsx");
    const puerta = layout.indexOf("<FueraDelAcceso>");
    const suyo = layout.indexOf('<AvisoCookies lugar="cabecera"');
    expect(puerta > -1 && suyo > puerta && layout.indexOf("</FueraDelAcceso>") > suyo).toBe(true);
    const gate = leer("app/components/SiteNavGate.tsx");
    expect(gate).toContain("export function FueraDelAcceso(");
    expect(gate).toContain("return esPantallaDeAcceso(pathname) ? null : <>{children}</>;");
    // ...lo pinta el marco: la cabecera, el aviso y el contenido, en ese orden; y la hoja no los reordena.
    const marco = leer("app/components/acceso/AccesoShell.tsx");
    const orden = ["<CabeceraDeAcceso />", '<AvisoCookies lugar="cabecera"', '<main className="acc-cuerpo"'].map((t) => marco.indexOf(t));
    expect(orden.every((i) => i > -1), String(orden)).toBe(true);
    expect([...orden].sort((a, b) => a - b)).toEqual(orden);
    expect(marco).toContain('cookies && !cookies.bajoLaTarjeta ? <AvisoCookies lugar="cabecera"');
    expect(leer("app/components/acceso/acceso.css").replace(/\/\*[\s\S]*?\*\//g, "")).not.toMatch(/[{;\s]order\s*:/);
  });
});
