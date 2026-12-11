import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import { SITE_URL } from "@/i18n/site";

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
    for (const s of [r.sitemap].flat()) expect(s).toMatch(/^https:\/\/[^/]+\/sitemap\.xml$/);
  });

  it("fase 4 · anuncia el sitemap de untwice.com (donde viven las páginas) y el propio solo si lista algo; sin `Host:` que declare savings como el sitio principal", () => {
    const sitemaps = [r.sitemap].flat();
    expect(sitemaps).toContain("https://untwice.com/sitemap.xml");
    expect(sitemaps.includes(`${SITE_URL}/sitemap.xml`)).toBe(sitemap().length > 0);
    // Desde el 11-12-2026 el de savings está vacío: UnTwice #17 llevó a
    // untwice.com las guías y el paper, lo último que esperaba a su gemela, y
    // su sitemap los lista. Se anuncia SOLO el de untwice.com.
    expect(sitemap()).toEqual([]);
    expect(sitemaps).toEqual(["https://untwice.com/sitemap.xml"]);
    expect(r.host).toBeUndefined();
  });

  it("⛔ fase 4 · no bloquea ninguna página pública, en ningún idioma: el buscador tiene que poder pedir la URL vieja para ver su 308 a untwice.com", () => {
    const comoRegla = (d: string) => new RegExp(`^${d.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}`);
    const bloqueada = (ruta: string) => disallow.some((d) => comoRegla(d).test(ruta));
    for (const pagina of ["", "/how-it-works", "/pricing", "/privacy", "/benchmarks", "/guides", "/guides/reduce-openai-api-costs", "/paper", "/migrate-to-0.5", "/kit"]) {
      for (const ruta of [pagina || "/", `/en${pagina}`, `/es${pagina}`, `/de${pagina}`]) expect(bloqueada(ruta), ruta).toBe(false);
    }
    // …y la regla de arriba sí reconoce lo que bloquea.
    expect(bloqueada("/es/dashboard")).toBe(true);
    expect(bloqueada("/api/license/current")).toBe(true);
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
