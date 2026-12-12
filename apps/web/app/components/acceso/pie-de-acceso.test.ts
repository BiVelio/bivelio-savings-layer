import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider, type AbstractIntlMessages } from "next-intl";
import { describe, expect, it, vi } from "vitest";

import { HOST_APP } from "@/lib/hosts/reglas";

/**
 * EL PIE DE LAS PANTALLAS DE ACCESO, CON VIDA (CEO, 11-12-2026: «haz esta
 * zona del login de app.untwice.com más sexy, ahora es demasiado seria»).
 * La ruta de la marca con su luz y «Ajustes de cookies» como píldora con la
 * galleta. Lo que NO puede cambiar con eso, y que fija este fichero:
 *
 *  - la línea de propiedad («UnTwice es software propiedad de BiVelio Inc,
 *    EIN 35-2973094.», CEO, 08-12-2026) sale ENTERA, letra a letra, en los 12
 *    idiomas, y en el pie; y en texto corrido: un lector de pantalla la lee
 *    de un tirón (los puntos de la marca, `inline-block`, la partirían en el
 *    árbol de accesibilidad de Chrome: «UnTw i ce …»);
 *  - «Ajustes de cookies» sigue siendo un botón que reabre el aviso, con su
 *    texto como nombre (la galleta no se lee), en app.untwice.com; en
 *    cualquier otro host no queda nada;
 *  - la ruta es decorado: vacía, sin foco y escondida a los lectores, y va
 *    en el aire de encima del pie, sin salirse de él;
 *  - la hoja: letra de 14 px, la píldora de 36 px con ratón y 44 con el dedo,
 *    la galleta en los 12 idiomas (sin excepciones por idioma), y la luz
 *    solo se mueve sin `prefers-reduced-motion`, unas pocas vueltas y con
 *    `transform`.
 *
 * Se pinta el marco de verdad (AccesoShell) con los mensajes reales.
 */

const APP_WEB = fileURLToPath(new URL("../../../", import.meta.url));
const leer = (f: string) => readFileSync(`${APP_WEB}${f}`, "utf8");
const LOCALES = ["ca", "de", "en", "es", "fr", "id", "it", "nl", "pl", "pt", "tr", "vi"] as const;
const mensajesDe = (l: string) =>
  JSON.parse(leer(`messages/${l}.json`)) as AbstractIntlMessages & { auth: { footerOwner: string }; landing: { footer: { cookieSettings: string } } };

const estado = vi.hoisted(() => ({ host: null as string | null }));
vi.mock("@/lib/hosts/useHost", () => ({ useHost: () => estado.host }));
vi.mock("next/navigation", () => ({ usePathname: () => "/es/login" }));
vi.mock("@/i18n/navigation", () => ({
  usePathname: () => "/login",
  Link: ({ href, children }: { href: string; children: ReactNode }) => createElement("a", { href }, children),
}));

const { AccesoShell, conElEinEntero } = await import("./AccesoShell");

const TEXTOS = { titulo: "T", cuerpo: "C", cuerpoCorto: "c", aceptar: "A", rechazar: "R", privacidad: "P" };

function pintar(locale: string, host: string | null) {
  estado.host = host;
  const m = mensajesDe(locale);
  const html = renderToStaticMarkup(
    createElement(NextIntlClientProvider, {
      locale,
      messages: m,
      timeZone: "Europe/Madrid",
      children: createElement(AccesoShell, {
        personaje: "guardian",
        cookies: { ajustes: m.landing.footer.cookieSettings, aviso: { textos: TEXTOS, idContenido: "contenido" }, bajoLaTarjeta: true },
        children: createElement("h1", null, "Entrar"),
      }),
    }),
  );
  const ini = html.indexOf('<footer class="acc-pie">');
  return { m, html, pie: ini === -1 ? "" : html.slice(ini, html.indexOf("</footer>", ini) + "</footer>".length) };
}

/** El texto de un trozo de HTML, sin etiquetas. */
const texto = (h: string) => h.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&#x27;/g, "'").replace(/&quot;/g, '"');

/** Lo que escapa React al pintar texto. */
const escapar = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#x27;");

describe("el pie de acceso: la línea de propiedad", () => {
  for (const l of LOCALES) {
    it(`${l}: sale entera, en texto corrido y dentro del pie, con «EIN 35-2973094» sin cortes`, () => {
      const { m, pie } = pintar(l, null);
      expect(pie, l).not.toBe("");
      const dueno = /<p class="acc-dueno">([\s\S]*?)<\/p>/.exec(pie);
      expect(dueno, l).not.toBeNull();
      expect(texto(dueno![1]!)).toBe(m.auth.footerOwner);
      expect(texto(dueno![1]!)).toMatch(/BiVelio Inc, EIN 35-2973094/);
      // EXACTAMENTE el texto, y como única etiqueta dentro el <span> en línea
      // del EIN: ni los puntos de la marca (`wm`, `wm-i`) ni otra caja que
      // trocee la línea para los lectores de pantalla.
      expect(dueno![1], l).toBe(escapar(m.auth.footerOwner).replace("EIN 35-2973094", '<span class="ut-nb">EIN 35-2973094</span>'));
    });
  }

  it("lo que lee un lector de pantalla: la clase del EIN solo quita los cortes, no cambia la caja (sigue en línea)", () => {
    // Un `inline-block` (como `.wm-i`) es una caja aparte en el árbol de
    // accesibilidad de Chrome; un <span> en línea, no.
    const hojas = ["app/untwice.css", "app/globals.css", "app/components/acceso/acceso.css"].map((f) => leer(f).replace(/\/\*[\s\S]*?\*\//g, ""));
    const reglas = hojas.flatMap((h) => [...h.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((r) => /\.ut-nb(?![\w-])/.test(r[1]!)));
    expect(reglas.map((r) => `${r[1]!.trim()} {${r[2]}}`)).toEqual([".ut-nb { white-space: nowrap; }"]);
  });

  it("conElEinEntero no cambia ni una letra, tampoco sin el EIN, y solo envuelve el EIN", () => {
    const html = (n: ReturnType<typeof conElEinEntero>) => renderToStaticMarkup(createElement("p", null, ...n));
    for (const l of LOCALES) expect(texto(html(conElEinEntero(mensajesDe(l).auth.footerOwner))), l).toBe(mensajesDe(l).auth.footerOwner);
    for (const s of ["", "Sin número.", "EIN 35-2973094", "UnTwice UnTwice BiVelio"]) expect(texto(html(conElEinEntero(s))), s).toBe(s);
    expect(html(conElEinEntero("UnTwice es de BiVelio Inc, EIN 35-2973094."))).toBe('<p>UnTwice es de BiVelio Inc, <span class="ut-nb">EIN 35-2973094</span>.</p>');
    expect(html(conElEinEntero("UnTwice es de BiVelio."))).toBe("<p>UnTwice es de BiVelio.</p>");
  });
});

describe("el pie de acceso: la ruta y «Ajustes de cookies»", () => {
  it("la ruta es decorado: vacía, escondida a los lectores y antes de la línea de propiedad", () => {
    const { pie } = pintar("es", null);
    expect(pie).toMatch(/^<footer class="acc-pie"><span class="acc-ruta" aria-hidden="true"><\/span><p class="acc-dueno">/);
  });

  it("en app.untwice.com: un botón con su texto por nombre, la galleta escondida a los lectores, y detrás de la línea de propiedad", () => {
    for (const l of LOCALES) {
      const { m, pie } = pintar(l, HOST_APP);
      const boton = /<p class="acc-cookies"><button type="button" class="acc-ajustes-cookies">(<svg [^>]*>[\s\S]*?<\/svg>)([^<]*)<\/button><\/p>/.exec(pie);
      expect(boton, l).not.toBeNull();
      expect(boton![1]).toMatch(/^<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" focusable="false">/);
      expect(texto(boton![2]!), l).toBe(m.landing.footer.cookieSettings);
      expect(pie.indexOf('<p class="acc-dueno">'), l).toBeLessThan(pie.indexOf('<p class="acc-cookies">'));
    }
  });

  it("el botón reabre el aviso: es de tipo botón y llama a abrirAvisoDeCookies", () => {
    const fuente = leer("app/components/AjustesCookies.tsx");
    expect(fuente).toContain('<button type="button" className={className} onClick={abrirAvisoDeCookies}>');
    expect(fuente).toContain('import { abrirAvisoDeCookies } from "@/lib/consentimiento/navegador";');
  });

  it("antes de saber el host va escondido hasta que el guion previo lo enseña; en cualquier otro host no queda nada", () => {
    expect(pintar("es", null).pie).toContain('<p class="acc-cookies" data-host-por-saber="">');
    for (const host of ["savings.bivelio.com", "localhost", "untwice.com"]) {
      const { pie } = pintar("es", host);
      expect(pie, host).not.toContain("acc-cookies");
      expect(pie, host).toContain('<p class="acc-dueno">');
    }
  });
});

describe("el pie de acceso: la hoja", () => {
  const hoja = leer("app/components/acceso/acceso.css").replace(/\/\*[\s\S]*?\*\//g, "");
  const regla = (sel: string) => {
    const m = new RegExp(`\\n${sel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\{([^}]*)\\}`).exec(hoja);
    return m ? m[1]! : "";
  };

  it("la línea de propiedad y la píldora, en letra de 14 px; la píldora, de 44 px y de 36 solo con ratón", () => {
    expect(regla(".acc-dueno")).toMatch(/font-size: 14px/);
    expect(regla(".acc-ajustes-cookies")).toMatch(/font: 600 14px\//);
    expect(regla(".acc-ajustes-cookies")).toMatch(/min-height: 44px/);
    expect(hoja).toContain("@media (pointer: fine) { .acc-ajustes-cookies { min-height: 36px; } }");
  });

  it("la luz de la ruta solo se mueve sin `prefers-reduced-motion`, tres vueltas y se para, con `transform`; su @keyframes vive en la hoja global", () => {
    expect(regla(".acc-ruta::after")).toMatch(/display: none/);
    expect(regla(".acc-ruta::after")).not.toMatch(/animation/);
    expect(hoja).toMatch(/@media \(prefers-reduced-motion: no-preference\) \{\s*\.acc-ruta::after \{ display: block; animation: acc-viaje 7\.5s cubic-bezier\([^)]*\) 1\.5s 3; \}/);
    expect(hoja).not.toMatch(/acc-viaje[^;]*infinite/);
    expect(hoja).not.toMatch(/@keyframes/);
    const viaje = /@keyframes acc-viaje \{(.*)\}\s*$/m.exec(leer("app/globals.css"));
    expect(viaje).not.toBeNull();
    expect(viaje![1]).toMatch(/transform: translateX/);
    expect(viaje![1]).not.toMatch(/background-position/);
  });

  it("la ruta no recibe el ratón ni mide nada, y va en el aire de encima del pie: la luz no se sale de su franja", () => {
    expect(regla(".acc-ruta")).toMatch(/position: absolute; top: 0;/);
    expect(regla(".acc-ruta")).toMatch(/pointer-events: none;/);
    expect(regla(".acc-ruta")).toMatch(/overflow: hidden;/);
    // La franja: el aire de encima del pie y 4 px más; la raya, en medio.
    expect(regla(".acc-ruta")).toMatch(/height: calc\(var\(--acc-pie-aire, 12px\) \+ 4px\);/);
    expect(regla(".acc-pie")).toMatch(/padding-top: var\(--acc-pie-aire, 12px\);/);
    expect(regla(".acc-pie")).toMatch(/position: relative;/);
    expect(hoja).toMatch(/\.acc-ruta::before \{[^}]*top: calc\(50% - 3px\); height: 6px;/);
    // El relleno de arriba del pie se cambia SOLO con la variable (si no, la
    // raya ya no estaría en medio del aire).
    expect([...hoja.matchAll(/([^{}]*\.acc-pie[^{}]*)\{([^{}]*)\}/g)].filter((r) => /padding-top/.test(r[2]!)).map((r) => r[1]!.trim())).toEqual([".acc-pie"]);
    // La tira de personajes baja lo mismo que la raya, para pisarla.
    expect(regla(".acc-tira")).toMatch(/translate: 0 calc\(var\(--acc-pie-aire, 12px\) \/ 2 - 1px\);/);
  });

  it("la galleta, en los 12 idiomas: ninguna regla por idioma en el pie", () => {
    expect(hoja).not.toMatch(/\.acc-(ajustes-cookies|pie|dueno|cookies)[^{]*:lang\(/);
    expect(hoja).toMatch(/@media \(min-width: 768px\) \{\s*\.acc-pie \{ column-gap: 8px; \}\s*\.acc-ajustes-cookies \{ gap: 5px; padding-inline: 8px; \}\s*\.acc-ajustes-cookies svg \{ display: block; \}\s*\}/);
    expect(regla(".acc-ajustes-cookies svg")).toMatch(/width: 14px; height: 14px;/);
  });

  // Con estas longitudes (12-12-2026), la galleta cabe en los 12 idiomas sin
  // partir la línea de propiedad en una línea más (acceso.css, «Ajustes de
  // cookies» al pie); al polaco le sobran 3 px. Si una crece, hay que volver a
  // medir el pie en dos columnas (de 1238 a 1599 px de ancho, el pie de
  // 460 px) en ese idioma, con ratón y con el dedo, y luego subir aquí la cifra.
  const LARGOS: Record<(typeof LOCALES)[number], [number, number]> = {
    ca: [23, 63], de: [20, 65], en: [15, 57], es: [18, 61], fr: [22, 65], id: [17, 65],
    it: [19, 66], nl: [19, 64], pl: [24, 66], pt: [21, 64], tr: [14, 65], vi: [14, 65],
  };
  it("ni «Ajustes de cookies» ni la línea de propiedad crecen en ningún idioma sin volver a medir el pie", () => {
    for (const l of LOCALES) {
      const m = mensajesDe(l);
      expect([m.landing.footer.cookieSettings.length, m.auth.footerOwner.length], l).toEqual(LARGOS[l]);
    }
  });
});
