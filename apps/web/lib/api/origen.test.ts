import { describe, expect, it, vi } from "vitest";

import { procedenciaDe, rechazoSiEsDeOtraWeb } from "./origen";

/**
 * APP-03 (auditoría del 15-12-2026): desde qué web llega una petición con la
 * cookie de sesión. Aquí, el criterio; que lo lleven todas las rutas, en
 * app/api/origen-en-las-rutas.test.ts.
 */
const pedir = (url: string, cabeceras: Record<string, string>) => new Request(url, { method: "POST", headers: cabeceras });

/** Cada sitio desde el que se usa la app, con la URL que ve la ruta. */
const SITIOS = [
  "https://app.untwice.com",
  "https://savings.bivelio.com",
  "https://bivelio-savings-web.vercel.app",
  "https://bivelio-savings-web-git-una-rama-bivelio.vercel.app",
  "http://localhost:3000",
];

describe("procedenciaDe", () => {
  it("la propia web, en cada host: con las dos cabeceras, solo con Origin o solo con Sec-Fetch-Site", () => {
    for (const sitio of SITIOS) {
      const url = `${sitio}/api/org/members`;
      expect(procedenciaDe(pedir(url, { origin: sitio, "sec-fetch-site": "same-origin" })), sitio).toBe("propia");
      expect(procedenciaDe(pedir(url, { origin: sitio })), sitio).toBe("propia");
      expect(procedenciaDe(pedir(url, { "sec-fetch-site": "same-origin" })), sitio).toBe("propia");
    }
  });

  it("⛔ otra web, también un subdominio del mismo sitio u otro de los hosts de la app", () => {
    const url = "https://app.untwice.com/api/org/members";
    const ajenas: Record<string, string>[] = [
      { origin: "https://viejo.untwice.com", "sec-fetch-site": "same-site" },
      { origin: "https://atacante.example", "sec-fetch-site": "cross-site" },
      { "sec-fetch-site": "same-site" },
      { "sec-fetch-site": "cross-site" },
      // Navegadores sin Sec-Fetch-Site.
      { origin: "https://viejo.untwice.com" },
      { origin: "https://untwice.com" },
      { origin: "https://savings.bivelio.com" },
      { origin: "https://app.untwice.com.atacante.example" },
      { origin: "https://app.untwice.com:8443" },
      { origin: "http://app.untwice.com" },
      // Un documento sin origen (iframe con sandbox, `data:`).
      { origin: "null" },
      // Sec-Fetch-Site manda: no lo puede escribir la página.
      { origin: "https://app.untwice.com", "sec-fetch-site": "same-site" },
    ];
    for (const cabeceras of ajenas) expect(procedenciaDe(pedir(url, cabeceras)), JSON.stringify(cabeceras)).toBe("ajena");
  });

  it("sin ninguna de las dos, o con `none`, no hay una web detrás: desconocida", () => {
    const url = "https://app.untwice.com/api/org/members";
    expect(procedenciaDe(pedir(url, {}))).toBe("desconocida");
    expect(procedenciaDe(pedir(url, { "sec-fetch-site": "none" }))).toBe("desconocida");
  });

  it("en local, Next.js escribe `localhost` en la URL aunque se entre por 127.0.0.1: cuenta la cabecera Host", () => {
    const url = "http://localhost:3000/api/org/members";
    expect(procedenciaDe(pedir(url, { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000" }))).toBe("propia");
    expect(procedenciaDe(pedir(url, { host: "127.0.0.1:3000", origin: "http://127.0.0.1:4000" }))).toBe("ajena");
  });
});

describe("rechazoSiEsDeOtraWeb", () => {
  it("403 con código y sin caché para otra web; `null` (sigue) para la propia y para lo desconocido", async () => {
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
    const url = "https://app.untwice.com/api/org/members";
    const r = rechazoSiEsDeOtraWeb(pedir(url, { "sec-fetch-site": "same-site" }));
    expect(r?.status).toBe(403);
    expect(r?.headers.get("cache-control")).toBe("no-store");
    expect(await r?.json()).toMatchObject({ code: "otra_web" });
    expect(aviso).toHaveBeenCalledTimes(1);
    expect(rechazoSiEsDeOtraWeb(pedir(url, { "sec-fetch-site": "same-origin" }))).toBeNull();
    expect(rechazoSiEsDeOtraWeb(pedir(url, {}))).toBeNull();
    expect(aviso).toHaveBeenCalledTimes(1);
    aviso.mockRestore();
  });
});
