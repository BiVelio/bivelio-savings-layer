import { readFileSync } from "node:fs";
import { isValidElement, type ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FalloDeBase } from "@/lib/startups/datos";

/**
 * EL FORMULARIO PÚBLICO DE UNTWICE FOR STARTUPS CON LA BASE CAÍDA (app-H5,
 * 15-12-2026). Antes, un fallo al leer la comunidad acababa en el mismo 404
 * que un enlace inventado: quien traía un enlace bueno creía que no valía, y
 * el operador no se enteraba (un `console.error` y nada más). Ahora: se
 * registra, alerta crítica con límite, y «vuelve en unos minutos» en el marco
 * del formulario. El 404 se queda para lo que de verdad no existe.
 */

const TOKEN = "t".repeat(43);
const NO_EXISTE = /NEXT_HTTP_ERROR_FALLBACK;404|NEXT_NOT_FOUND/;
const LOCALES = ["ca", "de", "en", "es", "fr", "id", "it", "nl", "pl", "pt", "tr", "vi"] as const;

const estado = vi.hoisted(() => ({
  comunidad: "lanza" as "lanza" | null | { activa: boolean; modo: string; enlace_huella: string | null },
  alertas: [] as { nivel: string; asunto: string; detalle?: Record<string, unknown>; limite?: { clave: string } }[],
}));

vi.mock("next-intl/server", () => ({ getTranslations: async () => () => "", setRequestLocale: () => {} }));
vi.mock("@/app/components/acceso/cookies-del-acceso", () => ({ cookiesDelAcceso: async () => undefined }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/observabilidad/alerta", () => ({
  alertar: async (a: (typeof estado.alertas)[number]) => {
    estado.alertas.push(a);
  },
}));
vi.mock("@/lib/startups/datos", async (original) => ({
  ...(await original<typeof import("@/lib/startups/datos")>()),
  repoDeSupabase: () => ({
    comunidadPorHuella: async () => {
      if (estado.comunidad === "lanza") throw new FalloDeBase("comunidad_por_huella", "08006");
      return estado.comunidad;
    },
  }),
}));

const tipoDe = (arbol: unknown) => (isValidElement(arbol) ? (arbol as ReactElement).type : null);

async function abrir() {
  const { default: Pagina } = await import("./solicitar/[token]/page");
  return Pagina({ params: Promise.resolve({ locale: "en", token: TOKEN }) });
}

beforeEach(() => {
  estado.comunidad = "lanza";
  estado.alertas.length = 0;
  vi.stubEnv("BVSALA_STARTUPS_CONSOLA", "1");
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("/<l>/startups/solicitar/<token> con la base caída", () => {
  it("⛔ NO es un 404: la página «no disponible», registro y alerta CRÍTICA con límite, sin el token", async () => {
    const { SolicitudNoDisponible } = await import("./solicitar/[token]/SolicitudNoDisponible");
    const arbol = await abrir();
    expect(tipoDe(arbol)).toBe(SolicitudNoDisponible);
    expect(console.error).toHaveBeenCalled();
    expect(estado.alertas).toHaveLength(1);
    expect(estado.alertas[0]).toMatchObject({ nivel: "critico", limite: { clave: "startups-solicitar:base" } });
    expect(JSON.stringify(estado.alertas)).not.toContain(TOKEN);
    expect(JSON.stringify(estado.alertas)).toContain("comunidad_por_huella");
  });

  it("una comunidad que no existe (o en pausa) sigue siendo 404, sin alerta", async () => {
    estado.comunidad = null;
    await expect(abrir()).rejects.toThrow(NO_EXISTE);
    estado.comunidad = { activa: false, modo: "auto", enlace_huella: "h" };
    await expect(abrir()).rejects.toThrow(NO_EXISTE);
    expect(estado.alertas).toEqual([]);
  });

  it("el texto existe en los 12 idiomas y remite a soporte", () => {
    for (const loc of LOCALES) {
      const m = JSON.parse(readFileSync(new URL(`../../../messages/${loc}.json`, import.meta.url), "utf8")) as { startupsSolicitud: Record<string, string> };
      expect(m.startupsSolicitud.unavailable, loc).toMatch(/support@bivelio\.com/);
    }
  });
});
