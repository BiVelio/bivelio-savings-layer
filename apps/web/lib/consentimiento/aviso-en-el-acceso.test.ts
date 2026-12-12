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
    expect(REGLA_SOLO_EN_APP).toBe("html [data-host-por-saber]{display:block}html{--en-app: }");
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

  it("en una columna el acceso le hace sitio, solo en app.untwice.com, mientras el aviso está y sin saltos (11-12)", () => {
    // La marca del host: la pone el guion previo antes del primer pintado, solo en app.untwice.com.
    expect(REGLA_SOLO_EN_APP.endsWith("html{--en-app: }")).toBe(true);
    // La de la pantalla: fija en el HTML (la misma en todos los hosts), solo con el aviso bajo la tarjeta.
    const marco = leer("app/components/acceso/AccesoShell.tsx");
    expect(marco).toContain('data-con-aviso={cookies?.bajoLaTarjeta ? "" : undefined}');
    expect(marco).not.toContain("useHost");
    const css = leer("app/components/acceso/acceso.css").replace(/\/\*[\s\S]*?\*\//g, "");
    // Los dos interruptores nacen de `--en-app`, y solo en esas pantallas.
    expect([...css.matchAll(/--en-app/g)]).toHaveLength(2);
    // Y solo mientras el aviso de esta página está en el HTML: si se elige en
    // /login y se pasa a /signup sin recargar, la marca sigue, pero allí ya no
    // se pinta el aviso y la tarjeta no se compacta.
    expect(css).toContain('.acc-cuerpo[data-con-aviso]:has(> .acc-col > .aviso-cookies[data-lugar="acceso"]) { --acc-app-n: var(--en-app) 1; --acc-app-fuera: var(--en-app) none; }');
    // Fuera de app.untwice.com no existen y cada regla toma su alternativa, que
    // es lo de siempre: 0 para las medidas, `block` para lo que se retira...
    const usos = (v: string) => [...css.matchAll(new RegExp(`var\\(${v}[^)]*\\)`, "g"))].map((m) => m[0]);
    expect(new Set(usos("--acc-app-n"))).toEqual(new Set(["var(--acc-app-n, 0)"]));
    expect(new Set(usos("--acc-app-fuera"))).toEqual(new Set(["var(--acc-app-fuera, block)"]));
    // Los cuatro escalones de aire (A, B, C y D: menos aire donde no cabe)
    // van SIEMPRE multiplicados por `--acc-app-n`: fuera de app.untwice.com no
    // restan nada. Cada uno se lee solo por su interruptor (`--acc-ka`…).
    for (const x of ["a", "b", "c", "d"]) {
      const v = `--acc-${x}`;
      expect([...css.matchAll(new RegExp(`var\\(${v}[,)]`, "g"))], v).toHaveLength(1);
      expect(css, v).toContain(`--acc-k${x}: calc(var(--acc-app-n, 0) * var(${v}, 0));`);
      expect(new Set(usos(`--acc-k${x}`)), v).toEqual(new Set([`var(--acc-k${x}, 0)`]));
    }
    // ...lo que se retira, con poca especificidad (`:where()`, 0-1-0 o 0-2-0),
    // para que donde otra regla ya lo retira (un plan elegido, un error) siga
    // mandando ella. Por orden: el personaje, la entradilla y, el último, el
    // enlace al motor; cada uno por grupo de pantallas (login; login con un
    // error del servidor; login a la vuelta de Stripe; alta sin plan; alta con
    // plan, sin y con la oferta) y los dos textos, además, por idioma (es, en
    // y los demás): cada idioma, en una sola de sus reglas.
    const retiran = [...css.matchAll(/([^{}]+)\{\s*display: var\(--acc-app-fuera, block\);\s*\}/g)].map((m) => m[1]!.trim());
    const G = {
      login: ":not(:has(.acc-legal, > .auth-msg))",
      error: ":not(:has(.acc-legal)):has(> .auth-msg.error)",
      pago: ":not(:has(.acc-legal)):has(> .auth-msg.info)",
      alta: ":has(.acc-legal):not(:has(.acc-plan-elegido))",
      plan: ":has(.acc-plan-elegido):not(:has(.acc-plan-letra))",
      oferta: ":has(.acc-plan-letra)",
    } as const;
    const IDIOMA: Record<string, (l: string) => boolean> = {
      "": () => true,
      ":lang(es)": (l) => l === "es",
      ":lang(en)": (l) => l === "en",
      ":is(:lang(es), :lang(en))": (l) => l === "es" || l === "en",
      ":not(:lang(es), :lang(en))": (l) => l !== "es" && l !== "en",
      ":not(:lang(es))": (l) => l !== "es",
      ":not(:lang(en))": (l) => l !== "en",
    };
    const QUE = [".acc-intro .acc-personaje", ".acc-intro .sub", ".acc-oss"];
    const leidas = retiran.map((sel) => {
      const m = sel.match(/^:where\(\.acc-card(.*)\) (\.acc-intro \.acc-personaje|\.acc-intro \.sub|\.acc-oss)$/);
      expect(m, sel).not.toBeNull();
      const resto = m![1]!;
      const g = (Object.keys(G) as (keyof typeof G)[]).find((k) => resto.endsWith(G[k]) && resto.slice(0, -G[k].length) in IDIOMA);
      expect(g, sel).toBeDefined();
      return { que: QUE.indexOf(m![2]!), g: g!, idioma: resto.slice(0, -G[g!].length) };
    });
    // El orden de sacrificio.
    expect(leidas.map((x) => x.que)).toEqual([...leidas.map((x) => x.que)].sort((a, b) => a - b));
    // El personaje, en los seis grupos y sin idioma; la entradilla, solo donde
    // la hay (sin plan); el motor, si algún día hace falta, solo en las altas
    // (hoy, con el aire D, no hace falta en nada de lo medido: no hay regla).
    expect(leidas.filter((x) => x.que === 0).map((x) => x.g + x.idioma)).toEqual(Object.keys(G));
    expect([...new Set(leidas.filter((x) => x.que === 1).map((x) => x.g))]).toEqual(["login", "error", "pago", "alta"]);
    for (const x of leidas.filter((x) => x.que === 2)) expect(["alta", "plan", "oferta"], x.g).toContain(x.g);
    for (const que of [1, 2])
      for (const g of new Set(leidas.filter((x) => x.que === que).map((x) => x.g)))
        for (const l of ["es", "en", "de", "fr", "ca", "pl"])
          expect(leidas.filter((x) => x.que === que && x.g === g && IDIOMA[x.idioma]!(l)), `${QUE[que]} ${g} ${l}`).toHaveLength(1);
    // El personaje, solo en el móvil (≤ 599 px de ancho), donde es `block`.
    const conPersonaje = [...css.matchAll(/@media ([^{]+)\{[^{}]*\.acc-personaje \{\s*display: var\(--acc-app-fuera/g)].map((m) => m[1]!.trim());
    expect(conPersonaje).toHaveLength(6);
    for (const media of conPersonaje)
      for (const rama of media.split(",")) {
        const ancho = rama.match(/\(max-width: (\d+)px\)/);
        expect(ancho && Number(ancho[1]) <= 599, rama).toBe(true);
      }
    // La letra pequeña de la oferta (el plazo, «no se añade IVA» y el enlace
    // a las condiciones) no se retira nunca en app.untwice.com: solo la
    // retira, como desde #663, un error que leer en una ventana de 768 px de
    // alto o menos, en cualquier host.
    expect(css).not.toMatch(/\.acc-plan-letra \{\s*display: var\(/);
    const conLetra = [...css.matchAll(/@media ([^{]+)\{([^{}]*\.acc-plan-letra[^{}]*)\{\s*display: none;\s*\}/g)];
    expect(conLetra.map((m) => [m[1]!.trim(), m[2]!.trim()])).toEqual([["(max-height: 768px)", '.acc-card:has([role="alert"]) :is(.acc-intro .sub, .acc-oss, .acc-plan-letra)']]);
    // Al aviso mismo solo se le pone `display: none`, nunca un valor que lo
    // muestre: con un error DEL NAVEGADOR (dentro del formulario, cuando el
    // aviso ya se ha visto) en una columna, con cualquier alto. Si se
    // reabre, sale; si ya se eligió, su hueco se queda (no sube nada).
    const alAviso = [...css.matchAll(/([^{}]*\.aviso-cookies\[data-lugar="acceso"\](?:\[[^\]]+\]|:not\(\[[^\]]+\]\))*)\s*\{([^}]*)\}/g)].filter((m) => /display/.test(m[2]!));
    expect(alAviso.map((m) => [m[1]!.trim(), m[2]!.trim()])).toEqual([
      ['.acc-col:has(> .acc-card form [role="alert"]) > .aviso-cookies[data-lugar="acceso"]:not([data-reabierto]):not([data-hueco])', "display: none;"],
    ]);
  });

  it("con el error del servidor (/login?error=…, la primera visita desde el correo) el aviso no cede su sitio (11-12)", () => {
    // El error del servidor va ANTES del formulario (`avisos` de AuthForm); el
    // del navegador, DENTRO. La regla que hace ceder al aviso solo mira dentro
    // del formulario (arriba), así que con el del servidor el aviso se ve.
    const formulario = leer("app/components/AuthForm.tsx");
    const orden = ["{enReset ? null : avisos}", "<form ", '<MensajeDeAcceso tipo={msg.type} id="auth-aviso">'].map((t) => formulario.indexOf(t));
    expect(orden.every((i) => i > -1), String(orden)).toBe(true);
    expect([...orden].sort((a, b) => a - b)).toEqual(orden);
    const login = leer("app/[locale]/login/page.tsx");
    const avisos = login.indexOf("avisos={");
    const errorDelServidor = login.indexOf('<MensajeDeAcceso tipo="error">{error === "enlace_usado"');
    expect(avisos > -1 && errorDelServidor > avisos && login.indexOf("pie={") > errorDelServidor).toBe(true);
    // Y ninguna otra regla de la hoja esconde el aviso de cookies (ni lo deja invisible) por un error.
    const css = leer("app/components/acceso/acceso.css").replace(/\/\*[\s\S]*?\*\//g, "");
    const conAlerta = [...css.matchAll(/([^{}]*\[role="alert"\][^{}]*)\{([^}]*)\}/g)].filter((m) => /aviso-cookies/.test(m[1]!));
    expect(conAlerta.map((m) => m[1]!.trim())).toEqual(['.acc-col:has(> .acc-card form [role="alert"]) > .aviso-cookies[data-lugar="acceso"]:not([data-reabierto]):not([data-hueco])']);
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
    // no se esconde nunca (acceso.css), ni su línea de propiedad (abajo).
    const marco = leer("app/components/acceso/AccesoShell.tsx");
    const orden = ["{children}", '<AvisoCookies lugar="acceso"', '<footer className="acc-pie">', '<SoloEnApp className="acc-cookies">'].map((t) => marco.indexOf(t));
    expect(orden.every((i) => i > -1), String(orden)).toBe(true);
    expect([...orden].sort((a, b) => a - b)).toEqual(orden);
    // Ninguna regla que los pinte A ELLOS (la clase en el último tramo del
    // selector) los esconde. Lo de dentro puede tener su regla: la galleta de
    // la píldora no se pinta por debajo de 768 px (acceso.css).
    const hoja = leer("app/components/acceso/acceso.css").replace(/\/\*[\s\S]*?\*\//g, "");
    const reglasDe = (sel: string) =>
      [...hoja.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1]!.split(",").some((s) => new RegExp(`\\.${sel}(?![\\w-])[^\\s>+~]*$`).test(s.trim())));
    for (const sel of ["acc-pie", "acc-cookies", "acc-ajustes-cookies"]) {
      const suyas = reglasDe(sel);
      expect(suyas.length, sel).toBeGreaterThan(0);
      for (const [, selector, decl] of suyas) expect(decl, `${sel}: ${selector!.trim()}`).not.toMatch(/display:\s*none|visibility:\s*hidden/);
    }
    // Solo /login y /signup le dan el aviso; las cinco pantallas, «Ajustes de cookies».
    for (const p of ["login", "signup"]) expect(leer(`app/[locale]/${p}/page.tsx`), p).toContain("cookies={await cookiesDelAcceso(locale, { conAviso: true })}");
    for (const p of ["signup/success", "reset-password"]) expect(leer(`app/[locale]/${p}/page.tsx`), p).toContain("cookies={await cookiesDelAcceso(locale)}");
    expect(leer("app/[locale]/invitacion/[token]/page.tsx")).toContain("cookies={await cookiesDelAcceso(locale)}");
    expect(leer("app/[locale]/invitacion/[token]/AceptarInvitacion.tsx")).toContain("cookies={cookies}");
  });

  it("la línea de propiedad se ve SIEMPRE, en todos los hosts y tamaños: ninguna regla la esconde (CEO, 08-12-2026)", () => {
    // Texto legal: «UnTwice es software propiedad de BiVelio Inc, EIN 35-2973094», en el pie de las cinco pantallas.
    const marco = leer("app/components/acceso/AccesoShell.tsx");
    // En texto corrido, con «EIN 35-2973094» sin cortes (conElEinEntero),
    // letra a letra la misma: lo fija components/acceso/pie-de-acceso.test.ts
    // en los 12 idiomas, también lo que llega a un lector de pantalla.
    expect(marco).toContain('<p className="acc-dueno">{conElEinEntero(t("footerOwner"))}</p>');
    expect(marco.indexOf('<p className="acc-dueno">')).toBeGreaterThan(marco.indexOf('<footer className="acc-pie">'));
    for (const l of ["es", "en", "de", "fr", "it", "pt", "ca", "nl", "pl", "tr", "vi", "id"]) {
      expect(leer(`messages/${l}.json`), l).toMatch(/"footerOwner": "[^"]*BiVelio Inc[^"]*35-2973094/);
    }
    // Ninguna regla de la hoja la esconde, ni a ella ni al pie que la contiene:
    // ni `display: none` ni un `display` que dependa de una variable (como lo
    // que se retira en app.untwice.com), ni invisible, transparente, recortada,
    // sin alto o sin letra, ni sacada de su sitio.
    const css = leer("app/components/acceso/acceso.css").replace(/\/\*[\s\S]*?\*\//g, "");
    const suyas = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => /\.acc-(dueno|pie)\b/.test(m[1]!));
    expect(suyas.length).toBeGreaterThanOrEqual(3);
    for (const [, sel, decl] of suyas) {
      expect(decl, sel!.trim()).not.toMatch(
        /(^|[;\s])(display:\s*(none|var\()|visibility|opacity|clip|clip-path|overflow|content-visibility|transform|position:\s*(absolute|fixed)|(max-)?height:\s*0|font-size:\s*0|text-indent|color:\s*transparent)/,
      );
    }
    // Ni hay reglas que la nombren con otra clase (por ejemplo, la del pie entero).
    expect(css).not.toMatch(/\bfooter\b[^{]*\{[^}]*(display|visibility)/);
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
