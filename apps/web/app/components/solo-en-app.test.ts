import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { HOST_APP } from "@/lib/hosts/reglas";

/**
 * LO QUE SOLO EXISTE EN app.untwice.com (SoloEnApp): «Ajustes de cookies» al
 * pie del acceso y del panel (auditoría del 10-12, ADS-M1). En el HTML va
 * escondido hasta saber el host; en app.untwice.com se queda, en los demás
 * desaparece. savings.bivelio.com no cambia.
 */

const APP_WEB = fileURLToPath(new URL("../../", import.meta.url));

const estado = vi.hoisted(() => ({ host: null as string | null }));
vi.mock("@/lib/hosts/useHost", () => ({ useHost: () => estado.host }));

const { SoloEnApp } = await import("./SoloEnApp");
const { AjustesCookies } = await import("./AjustesCookies");

function pintar(host: string | null, etiqueta?: "p" | "footer") {
  estado.host = host;
  const boton = createElement(AjustesCookies, { className: "acc-ajustes-cookies", texto: "Cookie settings" });
  return renderToStaticMarkup(createElement(SoloEnApp, { etiqueta, className: "acc-cookies", children: boton }));
}

describe("SoloEnApp", () => {
  it("en el servidor (host por saber) va en el HTML, escondido", () => {
    expect(pintar(null)).toBe('<p class="acc-cookies" data-host-por-saber=""><button type="button" class="acc-ajustes-cookies">Cookie settings</button></p>');
    expect(pintar(null, "footer")).toMatch(/^<footer class="acc-cookies" data-host-por-saber="">/);
  });

  it("en app.untwice.com se queda, ya sin el atributo que lo esconde", () => {
    expect(pintar(HOST_APP)).toBe('<p class="acc-cookies"><button type="button" class="acc-ajustes-cookies">Cookie settings</button></p>');
  });

  it("en cualquier otro host no queda nada", () => {
    for (const host of ["savings.bivelio.com", "bivelio-savings-web.vercel.app", "localhost", "untwice.com", "app.untwice.com.evil.example"]) {
      expect(pintar(host), host).toBe("");
    }
  });

  it("las hojas: ningún estilo propio le da `display` (lo esconde globals.css y lo muestra el guion previo)", () => {
    const leer = (f: string) => readFileSync(`${APP_WEB}${f}`, "utf8");
    // Las reglas cuyo selector es la clase sola (la del elemento que se esconde).
    const reglasDe = (css: string, clase: string) => [...css.matchAll(new RegExp(`\\n\\.${clase}\\s*\\{([^}]*)\\}`, "g"))].map((m) => m[1]!);
    for (const [hoja, clase] of [
      ["app/components/acceso/acceso.css", "acc-cookies"],
      ["app/[locale]/dashboard/panel.css", "app-pie-cookies"],
    ] as const) {
      const reglas = reglasDe(leer(hoja), clase);
      expect(reglas.length, `${hoja} ${clase}`).toBeGreaterThan(0);
      for (const r of reglas) expect(r, `${hoja} ${clase}`).not.toMatch(/\bdisplay\s*:/);
    }
  });
});
