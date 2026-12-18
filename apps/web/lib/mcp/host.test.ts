import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";

import { HOST_APP, HOST_COPIA_VERCEL, HOST_SAVINGS } from "@/lib/hosts/reglas";
import middleware from "@/middleware";

import { HOST_DEL_CONECTOR, conectorAdmitidoEn, decidirEnElHostDelConector, esElHostDelConector, nombreDeHost } from "./host";

/**
 * mcp.untwice.com SIRVE SOLO EL CONECTOR (fase 5A), y el conector no responde
 * en los hosts de las cuentas y las licencias. Se prueba el middleware DE
 * VERDAD (como hosts-y-redirecciones.test.ts), con la cabecera `Host`.
 */

const pedir = (host: string, ruta: string) => middleware(new NextRequest(`https://${host}${ruta}`, { headers: { host } }));

describe("las decisiones, sin servidor", () => {
  it("el host se compara sin puerto y en minúsculas, como `has` de Next", () => {
    expect(nombreDeHost("MCP.UnTwice.com:443")).toBe(HOST_DEL_CONECTOR);
    expect(esElHostDelConector("mcp.untwice.com")).toBe(true);
    expect(esElHostDelConector("mcp.untwice.com.evil.example")).toBe(false);
    expect(esElHostDelConector("xmcp.untwice.com")).toBe(false);
    expect(esElHostDelConector(null)).toBe(false);
  });

  it("solo /mcp es el conector; / va a untwice.com; lo demás no existe", () => {
    expect(decidirEnElHostDelConector("/mcp")).toEqual({ tipo: "conector" });
    expect(decidirEnElHostDelConector("/")).toEqual({ tipo: "portada", destino: "https://untwice.com/" });
    for (const r of ["/mcp/x", "/MCP", "/api/mcp", "/api/license/current", "/en/login", "/auth/callback", "/licenses/revocations", "/robots.txt", "/llms.txt"]) {
      expect(decidirEnElHostDelConector(r), r).toEqual({ tipo: "no-existe" });
    }
  });

  it("⛔ el endpoint no responde en app.untwice.com, savings.bivelio.com ni su copia; sí en localhost, previews y mcp.untwice.com", () => {
    for (const h of [HOST_APP, HOST_SAVINGS, HOST_COPIA_VERCEL, `${HOST_SAVINGS}:443`, "APP.UNTWICE.COM", "", null]) expect(conectorAdmitidoEn(h), String(h)).toBe(false);
    for (const h of ["mcp.untwice.com", "localhost:3100", "127.0.0.1:3100", "bivelio-savings-web-git-una-rama-bivelio.vercel.app"]) expect(conectorAdmitidoEn(h), h).toBe(true);
  });
});

describe("el middleware en mcp.untwice.com", () => {
  it("/mcp se reescribe a /api/mcp, sin redirigir", async () => {
    const r = await pedir("mcp.untwice.com", "/mcp");
    expect(r.headers.get("x-middleware-rewrite")).toBe("https://mcp.untwice.com/api/mcp");
    expect(r.headers.get("location")).toBeNull();
  });

  it("/ lleva a untwice.com con 307", async () => {
    const r = await pedir("mcp.untwice.com", "/");
    expect(r.status).toBe(307);
    expect(r.headers.get("location")).toBe("https://untwice.com/");
  });

  it("⛔ todo lo demás es el 404 de la API: ni la API de licencias, ni las páginas, ni /auth", async () => {
    for (const ruta of ["/api/license/current", "/api/mcp", "/licenses/revocations", "/en/login", "/es/dashboard", "/auth/callback", "/robots.txt", "/llms.txt", "/favicon.ico", "/x"]) {
      const r = await pedir("mcp.untwice.com", ruta);
      expect(r.status, ruta).toBe(404);
      expect(await r.json(), ruta).toEqual({ error: "Not found." });
      expect(r.headers.get("x-middleware-rewrite"), ruta).toBeNull();
    }
  });

  it("en los demás hosts no cambia nada: /mcp sigue siendo una página más para next-intl", async () => {
    const r = await pedir(HOST_SAVINGS, "/mcp");
    expect(r.headers.get("x-middleware-rewrite")).not.toBe("https://savings.bivelio.com/api/mcp");
  });

  it("el segundo matcher, solo con ese host, está en middleware.ts tal cual", () => {
    const src = readFileSync(fileURLToPath(new URL("../../middleware.ts", import.meta.url)), "utf8");
    expect(src).toContain('{ source: "/:path*", has: [{ type: "host", value: "mcp\\\\.untwice\\\\.com" }] }');
    // La expresión de `has` casa el host exacto y nada más (Next la ancla con ^…$).
    const re = new RegExp("^" + "mcp\\.untwice\\.com" + "$");
    expect(re.test("mcp.untwice.com")).toBe(true);
    expect(re.test("mcpxuntwice.com")).toBe(false);
    expect(re.test("evil.mcp.untwice.com")).toBe(false);
  });
});
