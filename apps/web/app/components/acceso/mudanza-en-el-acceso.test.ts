import { readFileSync } from "node:fs";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider, createTranslator, type AbstractIntlMessages } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RAMAS_DEL_CLIENTE, elegirRamas } from "@/i18n/mensajes-cliente";

/**
 * EL ACCESO DURANTE EL CAMBIO DE BASE. El alta, la recuperación y la contraseña
 * nueva van del navegador a Supabase: el 503 de la API no las frena, así que se
 * cierran aquí. Con la base nueva, el acceso dice qué hacer a quien no se copió.
 * Se renderizan los formularios de verdad, en los 12 idiomas, con SOLO las ramas
 * del catálogo que el tramo `acceso` entrega al navegador.
 */
const LOCALES = ["ca", "de", "en", "es", "fr", "id", "it", "nl", "pl", "pt", "tr", "vi"] as const;
type Mensajes = AbstractIntlMessages & { mantenimiento: Record<"panel" | "acceso" | "guardar" | "enlace" | "cuenta", string> };
const mensajesDe = (loc: string) => JSON.parse(readFileSync(new URL(`../../../messages/${loc}.json`, import.meta.url), "utf8")) as Mensajes;
const lanzar = (e: Error) => {
  throw e;
};
const idioma = vi.hoisted(() => ({ actual: "es" }));

vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }),
  Link: ({ children }: { children: ReactNode }) => createElement("a", null, children),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: async (ns: string) =>
    createTranslator({ locale: idioma.actual, messages: mensajesDe(idioma.actual) as AbstractIntlMessages, namespace: ns as never, onError: lanzar }),
  setRequestLocale: () => {},
}));
vi.mock("@/app/components/acceso/AccesoShell", () => ({ AccesoShell: ({ children }: { children: ReactNode }) => createElement("main", null, children) }));
vi.mock("@/app/components/acceso/cookies-del-acceso", () => ({ cookiesDelAcceso: async () => undefined }));

const enHtml = (s: string) => renderToStaticMarkup(createElement("span", null, s)).slice("<span>".length, -"</span>".length);

beforeEach(() => vi.resetModules());
afterEach(() => vi.unstubAllEnvs());

function envolver(locale: string, hijo: ReactNode) {
  return renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale, messages: elegirRamas(mensajesDe(locale), RAMAS_DEL_CLIENTE.acceso), timeZone: "Europe/Madrid", onError: lanzar } as never,
      hijo,
    ),
  );
}
async function pintar(locale: string, que: "login" | "signup" | "reset") {
  if (que === "reset") {
    const { default: Reset } = await import("../ResetPasswordForm");
    return envolver(locale, createElement(Reset, { intro: null }));
  }
  const { default: AuthForm } = await import("../AuthForm");
  return envolver(locale, createElement(AuthForm, { mode: que, intro: null }));
}
const botonDeEnviar = (html: string) => /<button[^>]*type="submit"[^>]*>/.exec(html)![0];
const cerrado = (html: string) => /\sdisabled=""/.test(botonDeEnviar(html));

describe("apagado (hoy)", () => {
  it("ni un aviso ni un botón apagado", async () => {
    const m = mensajesDe("es").mantenimiento;
    for (const que of ["login", "signup", "reset"] as const) {
      const html = await pintar("es", que);
      for (const texto of Object.values(m)) expect(html).not.toContain(enHtml(texto));
      expect(cerrado(html), que).toBe(false);
    }
  });
});

describe("con las escrituras en pausa", () => {
  beforeEach(() => vi.stubEnv("BVSALA_SOLO_LECTURA", "1"));
  for (const loc of LOCALES) {
    it(`${loc}: el alta y la contraseña nueva están cerradas y lo dicen; entrar sigue abierto`, async () => {
      const aviso = enHtml(mensajesDe(loc).mantenimiento.acceso);
      for (const que of ["login", "signup", "reset"] as const) {
        const html = await pintar(loc, que);
        expect(html, que).toContain(aviso);
        expect(cerrado(html), que).toBe(que !== "login");
      }
    });
  }

  it("la recuperación también: su vista no se puede enviar (es la misma puerta que el alta)", () => {
    const fuente = readFileSync(new URL("../AuthForm.tsx", import.meta.url), "utf8");
    expect(fuente).toContain('const cerrado = pausa && (mode === "signup" || view === "reset");');
    expect(fuente).toMatch(/async function onSubmit\(e: React\.FormEvent\) \{\s*e\.preventDefault\(\);\s*if \(cerrado\) return;/);
  });
});

describe("con la base nueva", () => {
  for (const loc of LOCALES) {
    it(`${loc}: el acceso dice qué hacer si no se reconoce la cuenta; el alta no, y en pausa tampoco`, async () => {
      const texto = enHtml(mensajesDe(loc).mantenimiento.cuenta);
      vi.stubEnv("BVSALA_BASE", "nueva");
      expect(await pintar(loc, "login")).toContain(texto);
      expect(await pintar(loc, "signup")).not.toContain(texto);
      vi.stubEnv("BVSALA_SOLO_LECTURA", "1");
      expect(await pintar(loc, "login")).not.toContain(texto);
    });
  }
});

describe("/login?error=en_pausa", () => {
  for (const loc of LOCALES) {
    it(`${loc}: dice que el enlace no se ha usado, como aviso y no como error`, async () => {
      idioma.actual = loc;
      const { default: LoginPage } = await import("../../[locale]/login/page");
      const html = envolver(loc, await LoginPage({ params: Promise.resolve({ locale: loc }), searchParams: Promise.resolve({ error: "en_pausa" }) }));
      expect(html).toContain(enHtml(mensajesDe(loc).mantenimiento.enlace));
      expect(html).not.toContain('role="alert"');
    });
  }
});
