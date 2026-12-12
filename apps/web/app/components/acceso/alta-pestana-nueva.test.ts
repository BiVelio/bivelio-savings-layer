import { readFileSync } from "node:fs";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider, type AbstractIntlMessages } from "next-intl";
import { describe, expect, it, vi } from "vitest";

import { RAMAS_DEL_CLIENTE, elegirRamas } from "@/i18n/mensajes-cliente";

/**
 * LOS ENLACES DEL ALTA QUE ABREN OTRA PESTAÑA LO DICEN (auditoría de remates de
 * app.untwice.com, 12-12-2026). Bajo el botón de /signup, «BV-SALA Cloud
 * Services Terms» y «política de privacidad» se abren en otra pestaña (leerlos
 * no borra lo tecleado), pero un lector de pantalla no lo anunciaba, al
 * contrario que el enlace del aviso de cookies o los destinos de la 404. Ahora
 * llevan lo mismo que esos (i18n/Enlace.tsx): `nav.newTab` en un `sr-only`
 * detrás del texto del enlace.
 *
 * («Condiciones» de la oferta, en el aviso del plan elegido, ya lo decía en su
 * `aria-label`: plan-en-el-alta.test.ts.)
 *
 * Se renderiza el formulario de verdad, en los 12 idiomas, con SOLO las ramas
 * del catálogo que el tramo `acceso` entrega al navegador.
 */

const LOCALES = ["ca", "de", "en", "es", "fr", "id", "it", "nl", "pl", "pt", "tr", "vi"] as const;
const mensajesDe = (loc: string) =>
  JSON.parse(readFileSync(new URL(`../../../messages/${loc}.json`, import.meta.url), "utf8")) as AbstractIntlMessages & {
    nav: { newTab: string };
  };
const lanzar = (e: Error) => {
  throw e;
};

vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }),
  Link: ({ children, href, ...resto }: { children: ReactNode; href?: unknown }) =>
    createElement("a", { href: typeof href === "string" ? href : undefined, ...resto }, children),
}));

const { default: AuthForm } = await import("../AuthForm");

/** El texto tal como lo escapa React en el HTML. */
const enHtml = (s: string) => renderToStaticMarkup(createElement("span", null, s)).slice("<span>".length, -"</span>".length);

function pintarAlta(locale: string) {
  const mensajes = mensajesDe(locale);
  return renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale, messages: elegirRamas(mensajes, RAMAS_DEL_CLIENTE.acceso), timeZone: "Europe/Madrid", onError: lanzar } as never,
      createElement(AuthForm, { mode: "signup", intro: null }),
    ),
  );
}

describe("el alta avisa de los enlaces que abren otra pestaña", () => {
  for (const loc of LOCALES) {
    it(`${loc}: las condiciones de la nube y la política de privacidad llevan «${mensajesDe(loc).nav.newTab}»`, () => {
      const html = pintarAlta(loc);
      const legal = /<p class="acc-legal">(.*?)<\/p>/.exec(html)?.[1];
      expect(legal, "sin la línea legal").toBeTruthy();
      const enlaces = [...legal!.matchAll(/<a [^>]*>(.*?)<\/a>/g)];
      expect(enlaces).toHaveLength(2);
      const aviso = `<span class="sr-only"> ${enHtml(mensajesDe(loc).nav.newTab)}</span>`;
      for (const [entero, dentro] of enlaces) {
        expect(entero).toContain('target="_blank"');
        // Detrás del texto del enlace, una sola vez.
        expect(dentro!.endsWith(aviso), dentro).toBe(true);
        expect(dentro!.split(aviso)).toHaveLength(2);
      }
    });
  }
});
