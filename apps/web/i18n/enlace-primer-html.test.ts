import { readFileSync } from "node:fs";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * EL PRIMER HTML DEL PANEL YA TRAE LOS ENLACES DE SU HOST (AUTH-M1, R2).
 *
 * `useHost` vale `null` en el servidor de las páginas estáticas, y el enlace
 * se corrige al hidratar. En el panel, donde están los botones de pagar, eso
 * dejaba una ventana: en un móvil lento (o sin JavaScript), «condiciones»
 * abría /pricing en la MISMA pestaña y el 307 sacaba al cliente a savings, sin
 * sesión. El layout del panel pasa el host de la petición (`HostDelServidor`)
 * y `useHost` lo usa como valor del servidor: renderToStaticMarkup usa
 * exactamente ese valor, el mismo que verá la hidratación.
 *
 * Aquí `useHost` es el de verdad; solo next-intl y su `Link` son de mentira.
 */

vi.mock("next-intl", () => ({
  useLocale: () => "es",
  useTranslations: () => (clave: string) => (clave === "newTab" ? "(se abre en una pestaña nueva)" : clave),
}));
vi.mock("./base", () => ({
  getPathname: ({ href, locale }: { href: string; locale: string }) => `/${locale}${href}`,
  Link: (props: { href: string; children?: ReactNode }) => createElement("a", { href: `/es${props.href}`, "data-next-intl": "" }, props.children),
}));

const { Link } = await import("./Enlace");
const { HostDelServidor } = await import("@/lib/hosts/HostDelServidor");

const condiciones = createElement(Link as never, { href: "/pricing#oferta", "aria-label": "Condiciones de la oferta" } as never, "condiciones");
const conHost = (host: string | null) => renderToStaticMarkup(createElement(HostDelServidor, { host, children: condiciones }));

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("el servidor pinta el enlace con el host que le pasa el layout del panel", () => {
  it("en app.untwice.com, «condiciones» sale ya en otra pestaña y con su aviso, sin esperar a hidratar", () => {
    expect(conHost("app.untwice.com")).toBe(
      '<a aria-label="Condiciones de la oferta (se abre en una pestaña nueva)" target="_blank" rel="noopener" href="https://untwice.com/es/pricing/#oferta">condiciones</a>',
    );
  });

  it("en savings, sin host (las páginas estáticas) o fuera del proveedor: un <a> normal DIRECTO a la gemela de untwice.com, en la misma pestaña (desde el 11-12-2026 /pricing se ha mudado allí; el Link de Next la pediría con un fetch que la CSP bloquea)", () => {
    const html = '<a aria-label="Condiciones de la oferta" href="https://untwice.com/es/pricing/#oferta">condiciones</a>';
    for (const encendido of ["", "1"]) {
      vi.stubEnv("BVSALA_CUENTAS_EN_APP_UNTWICE", encendido);
      for (const host of ["savings.bivelio.com", "bivelio-savings-web.vercel.app", null, ""]) {
        expect(conHost(host), `${host} [3A ${encendido || "off"}]`).toBe(html);
      }
      expect(renderToStaticMarkup(condiciones)).toBe(html);
    }
  });

  it("el layout del panel pasa a HostDelServidor el host de la petición, pasado por hostDe, envolviendo toda la cáscara", () => {
    const fuente = readFileSync(new URL("../app/[locale]/dashboard/layout.tsx", import.meta.url), "utf8");
    expect(fuente).toMatch(/const host = hostDe\(\(await headers\(\)\)\.get\("host"\)\);/);
    expect(fuente).toMatch(/<HostDelServidor host=\{host\}>\s*<div className="app utp">/);
  });
});
