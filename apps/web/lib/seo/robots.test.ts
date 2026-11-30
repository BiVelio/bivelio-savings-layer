import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import robots from "@/app/robots";

const WEB = fileURLToPath(new URL("../../", import.meta.url));

/**
 * robots.txt. Un `Disallow` y un `noindex` NO se suman: si robots.txt bloquea
 * una página, el buscador no la descarga y nunca ve su `noindex`, así que una
 * URL enlazada puede quedar «indexada, aunque bloqueada por robots.txt»
 * (auditoría SEO, 2026-11-30).
 */
describe("robots.txt", () => {
  const r = robots();
  const reglas = [r.rules].flat();
  const disallow = reglas.flatMap((g) => [g.disallow ?? []].flat());

  it("un solo grupo para todos, que permite la raíz y declara el sitemap", () => {
    expect(reglas).toHaveLength(1);
    expect(reglas[0]!.userAgent).toBe("*");
    expect(reglas[0]!.allow).toBe("/");
    expect(r.sitemap).toMatch(/^https:\/\/[^/]+\/sitemap\.xml$/);
  });

  it("sigue bloqueando lo que no es una página: route handlers, auth, licencias y el panel", () => {
    for (const ruta of ["/api/", "/auth/", "/licenses/", "/*/dashboard"]) expect(disallow, ruta).toContain(ruta);
  });

  it("⛔ no bloquea el acceso, el alta ni el cambio de contraseña: su noindex tiene que poder leerse", () => {
    for (const pagina of ["login", "signup", "reset-password"]) {
      expect(disallow.some((d) => d.includes(pagina)), pagina).toBe(false);
      // …y el candado de verdad sigue puesto en la página.
      const src = readFileSync(`${WEB}app/[locale]/${pagina}/page.tsx`, "utf8");
      expect(src, pagina).toMatch(/robots:\s*\{\s*index:\s*false,\s*follow:\s*false\s*\}/);
    }
  });

  it("no bloquea lo que tiene que leerse: llms.txt, llms-full.txt, el paper ni las imágenes de marca", () => {
    for (const ruta of ["/llms.txt", "/llms-full.txt", "/papers/", "/brand/", "/favicon.ico", "/en/paper"]) {
      expect(disallow.some((d) => ruta.startsWith(d)), ruta).toBe(false);
    }
  });
});
