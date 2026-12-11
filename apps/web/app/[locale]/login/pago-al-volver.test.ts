import { readFileSync } from "node:fs";
import { createElement, Fragment, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator, type AbstractIntlMessages } from "next-intl";
import { describe, expect, it, vi } from "vitest";

/**
 * BILL-1 · H5 · EL ACCESO AVISA A QUIEN VUELVE DE STRIPE SIN SESIÓN.
 *
 * Con la fase 3A encendida, quien pagó desde una pestaña vieja de savings
 * vuelve a `savings/…/dashboard/account?checkout=success`, el 307 lo lleva a
 * app.untwice.com, allí no tiene sesión y la guardia del panel lo manda a
 * `/{idioma}/login?next=/{idioma}/dashboard/account?checkout=success`. La
 * pantalla de entrar no decía nada del pago: podía creer que había fallado y
 * volver a pagar o pedir la devolución. Ahora le dice que ha vuelto de Stripe,
 * que entre para ver el estado de su plan y que no vuelva a pagar, con un texto
 * fijo y traducido; con `checkout=cancelled`, que no se ha cobrado nada.
 *
 * NUNCA dice que el pago ha llegado: `?checkout=success` no lo prueba (un
 * adeudo SEPA tarda días; un código del 100 % no cobra nada), y el propio panel
 * lo avisa («Volver de Stripe no confirma el pago»). Decirlo aquí sería falso.
 *
 * Se renderiza la página de verdad con los mensajes reales de los 12 idiomas.
 * El aviso lo escribe la página y AuthForm lo pinta antes del formulario (`avisos`).
 */

const LOCALES = ["ca", "de", "en", "es", "fr", "id", "it", "nl", "pl", "pt", "tr", "vi"] as const;
const mensajesDe = (loc: string) =>
  JSON.parse(readFileSync(new URL(`../../../messages/${loc}.json`, import.meta.url), "utf8")) as AbstractIntlMessages & {
    auth: Record<string, string>;
  };

const estado = vi.hoisted(() => ({ locale: "en", messages: {} as Record<string, unknown> }));
const lanzar = (e: Error) => {
  throw e;
};

vi.mock("next-intl/server", () => ({
  getTranslations: async (ns: string | { namespace: string }) =>
    createTranslator({
      locale: estado.locale,
      messages: estado.messages as AbstractIntlMessages,
      namespace: (typeof ns === "string" ? ns : ns.namespace) as never,
      onError: lanzar,
    }),
  setRequestLocale: () => {},
}));
vi.mock("@/i18n/navigation", () => ({ Link: ({ children }: { children: ReactNode }) => createElement("a", null, children) }));
// El formulario pinta en la tarjeta lo que le da la página (titular, avisos y
// pie) alrededor de su <form>: el aviso de Stripe le llega en `avisos`.
vi.mock("@/app/components/AuthForm", () => ({
  default: ({ intro, avisos, pie }: { intro: ReactNode; avisos?: ReactNode; pie?: ReactNode }) =>
    createElement(Fragment, null, intro, avisos, createElement("form", { "data-auth-form": "" }), pie),
}));
vi.mock("@/app/components/acceso/EnlaceConDestino", () => ({
  EnlaceConDestino: ({ children }: { children: ReactNode }) => createElement("a", null, children),
}));
vi.mock("@/app/components/acceso/AccesoShell", () => ({
  AccesoShell: ({ children }: { children: ReactNode }) => createElement("main", null, children),
}));

async function pintar(locale: string, consulta: { error?: string; next?: string | string[] }) {
  estado.locale = locale;
  estado.messages = mensajesDe(locale);
  const { default: LoginPage } = await import("./page.js");
  const pagina = await LoginPage({ params: Promise.resolve({ locale }), searchParams: Promise.resolve(consulta) });
  return renderToStaticMarkup(pagina);
}

/** El texto tal como lo escapa React en el HTML. */
const enHtml = (s: string) => renderToStaticMarkup(createElement("span", null, s)).slice("<span>".length, -"</span>".length);

describe("BILL-1 · /login?next=…/dashboard/account?checkout=…", () => {
  for (const loc of LOCALES) {
    it(`${loc}: avisa de la vuelta de Stripe (success) o de que no se cobró nada (cancelled), como aviso de estado y antes del formulario`, async () => {
      const a = mensajesDe(loc).auth;
      expect(a.checkoutReturnedSignIn, `${loc}: falta auth.checkoutReturnedSignIn`).toBeTruthy();
      expect(a.checkoutCancelledSignIn, `${loc}: falta auth.checkoutCancelledSignIn`).toBeTruthy();
      expect(a.checkoutReturnedSignIn).not.toBe(a.checkoutCancelledSignIn);

      const pagado = await pintar(loc, { next: `/${loc}/dashboard/account?checkout=success` });
      expect(pagado).toContain(enHtml(a.checkoutReturnedSignIn!));
      expect(pagado).not.toContain(enHtml(a.checkoutCancelledSignIn!));
      expect(pagado).toContain('role="status"');
      expect(pagado.indexOf(enHtml(a.checkoutReturnedSignIn!))).toBeLessThan(pagado.indexOf("data-auth-form"));

      const cancelado = await pintar(loc, { next: `/${loc}/dashboard/account?checkout=cancelled` });
      expect(cancelado).toContain(enHtml(a.checkoutCancelledSignIn!));
      expect(cancelado).not.toContain(enHtml(a.checkoutReturnedSignIn!));
    });
  }

  it("es/ca/en/fr: el texto, que no afirma ningún cobro; sin cifras y sin la frase prohibida", () => {
    const es = mensajesDe("es").auth;
    const en = mensajesDe("en").auth;
    expect(es.checkoutReturnedSignIn).toBe("Has vuelto de Stripe. Entra para ver el estado de tu plan; no vuelvas a pagar.");
    expect(es.checkoutCancelledSignIn).toBe("No se ha cobrado nada.");
    expect(en.checkoutReturnedSignIn).toBe("You're back from Stripe. Sign in to see your plan's status; don't pay again.");
    expect(en.checkoutCancelledSignIn).toBe("Nothing has been charged.");
    expect(mensajesDe("ca").auth.checkoutReturnedSignIn).toBe("Has tornat de Stripe. Entra per veure l'estat del teu pla; no tornis a pagar.");
    expect(mensajesDe("fr").auth.checkoutReturnedSignIn).toBe(
      "Vous revenez de Stripe. Connectez-vous pour voir l'état de votre forfait ; ne payez pas à nouveau.",
    );
    // Lo que el aviso NO puede decir: que el pago ha llegado (era el texto anterior).
    expect(es.checkoutReturnedSignIn).not.toMatch(/recibido|cobrado/i);
    expect(en.checkoutReturnedSignIn).not.toMatch(/received|charged|paid/i);
    for (const loc of LOCALES) {
      const a = mensajesDe(loc).auth;
      for (const texto of [a.checkoutReturnedSignIn!, a.checkoutCancelledSignIn!]) {
        expect(texto, loc).not.toMatch(/\d/);
        expect(texto.toLowerCase(), loc).not.toContain("never pay twice");
        expect(texto.toLowerCase(), loc).not.toContain("twice");
      }
    }
  });

  it("sin la vuelta de Stripe no hay aviso; y un error del enlace se sigue enseñando a la vez", async () => {
    const a = mensajesDe("es").auth;
    for (const next of [undefined, "/es/dashboard", "/es/dashboard/account", "/es/dashboard?checkout=success", "//evil.com/es/dashboard/account?checkout=success"]) {
      const html = await pintar("es", next === undefined ? {} : { next });
      expect(html, String(next)).not.toContain(enHtml(a.checkoutReturnedSignIn!));
      expect(html, String(next)).not.toContain('role="status"');
    }
    const ambos = await pintar("es", { error: "auth_callback", next: "/es/dashboard/account?checkout=success" });
    expect(ambos).toContain(enHtml(a.checkoutReturnedSignIn!));
    expect(ambos).toContain(enHtml(a.callbackFailed!));
    // Lo que trae el next no se refleja nunca en la página.
    const raro = await pintar("es", { next: '/es/dashboard/account?checkout=success&x="><script>x</script>' });
    expect(raro).toContain(enHtml(a.checkoutReturnedSignIn!));
    expect(raro).not.toContain("<script>x</script>");
  });
});
