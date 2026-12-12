import { createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { readFileSync } from "node:fs";
import { createTranslator, type AbstractIntlMessages } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { firmarVale } from "@/lib/billing/startups";
import { idDelVale, valeAnuladoEnLaConsola } from "@/lib/startups/anulacion";

/**
 * UN VALE DE LA CONSOLA QUE YA NO ES EL VIGENTE DE UNA INVITACIÓN VIVA NO
 * ACTIVA NADA (reenviado, revocado, el de un envío que perdió la carrera). El
 * checkout lo mira DESPUÉS de la firma y de BVSALA_STARTUPS_VALES_ANULADOS, y
 * la página de Cuenta no ofrece el botón.
 *
 *  · Un vale de los enlaces a mano (su id no es `consola_…`) no toca la base.
 *  · Un vale de la consola se mira SIEMPRE, con el interruptor encendido o
 *    apagado: apagar la consola no resucita un enlace revocado.
 *  · Ya no vale: 400 `vale_anulado` (el mismo mensaje que la lista).
 *  · La base sin contestar: 503 (fallo cerrado), sin activar.
 */

const SECRETO = "secreto-de-pega-para-las-pruebas-0123456789";
const EMISOR = "22222222-2222-4222-8222-222222222222";
const CORREO = "ana@acme.io";
const AHORA = Date.parse("2027-01-04T10:00:00Z");
const VALE_ID = "vale_id_de_prueba_0001";

const estado = vi.hoisted(() => ({
  anulado: false as boolean | "falla",
  llamadas: [] as string[],
  locale: "en",
  messages: {} as Record<string, unknown>,
}));

vi.mock("@/lib/startups/anulacion", async (original) => ({
  ...(await original<typeof import("@/lib/startups/anulacion")>()),
  valeAnuladoEnLaConsola: async (id: string) => {
    estado.llamadas.push(id);
    if (estado.anulado === "falla") throw new Error("base caída");
    return estado.anulado;
  },
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: "11111111-1111-1111-1111-111111111111", email: CORREO, email_confirmed_at: "2026-01-01T00:00:00Z" } } }) } }),
}));
vi.mock("@/lib/stripe/env", async (original) => ({
  ...(await original<typeof import("@/lib/stripe/env")>()),
  billingFullyConfigured: true,
  preciosSinComision: () => ({ pro: [], equipo: [] }),
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/observabilidad/alerta", () => ({ alertar: async () => {} }));

const vale = () => firmarVale({ email: CORREO, socio: "p01", dominio: "acme.io", emisor: EMISOR }, { secreto: SECRETO, ahora: AHORA - 3600_000, valeId: VALE_ID }).vale;

async function pedir() {
  const { POST } = await import("./stripe/checkout/route");
  const res = await POST(
    new Request("https://app.untwice.com/api/stripe/checkout", { method: "POST", body: JSON.stringify({ vale: vale() }), headers: { "content-type": "application/json" } }),
  );
  return { status: res.status, cuerpo: (await res.json()) as Record<string, unknown> };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(AHORA);
  estado.anulado = false;
  estado.llamadas = [];
  vi.stubEnv("BVSALA_STARTUPS", "1");
  vi.stubEnv("BVSALA_STARTUPS_SECRETO", SECRETO);
  vi.stubEnv("STRIPE_PORTAL_CONFIGURATION_ID_STARTUPS", "bpc_startups");
  vi.stubEnv("BVSALA_STARTUPS_VALES_ANULADOS", "");
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("el checkout del vale y la anulación de la consola", () => {
  it("anulado en la consola: 400 `vale_anulado`, mirado por su vale_id", async () => {
    estado.anulado = true;
    expect(await pedir()).toMatchObject({ status: 400, cuerpo: { code: "vale_anulado" } });
    expect(estado.llamadas).toEqual([VALE_ID]);
  });

  it("la base no contesta: 503, sin activar (fallo cerrado)", async () => {
    estado.anulado = "falla";
    expect(await pedir()).toMatchObject({ status: 503, cuerpo: { code: "startups_no_configurado" } });
  });

  it("no anulado: sigue su camino (lo siguiente es el Price de Team anual, que aquí no está puesto)", async () => {
    expect(await pedir()).toEqual({ status: 501, cuerpo: { error: "No Stripe price configured for equipo yearly." } });
    expect(estado.llamadas).toEqual([VALE_ID]);
  });
});

describe("valeAnuladoEnLaConsola: solo el vale VIGENTE de una invitación viva, con la consola encendida o apagada", () => {
  it("un vale de los enlaces a mano no toca la base; uno de la consola, siempre", async () => {
    const { valeAnuladoEnLaConsola: real } = await vi.importActual<typeof import("@/lib/startups/anulacion")>("@/lib/startups/anulacion");
    const { nuevoValeIdDeLaConsola } = await import("@/lib/startups/consola");
    const preguntas: string[] = [];
    const conEstado = (e: string | null) => () => ({
      estadoDelVale: async (id: string) => {
        preguntas.push(id);
        return e as never;
      },
    });
    // A mano (22 caracteres, como los de la página de los enlaces): ni se pregunta.
    expect(await real(VALE_ID, conEstado(null))).toBe(false);
    expect(await real("A".repeat(22), conEstado("revocada"))).toBe(false);
    expect(preguntas).toEqual([]);
    const id = nuevoValeIdDeLaConsola();
    // Vivo: enviándose, enviado o ya activado (de esto último se ocupa la guarda de un solo uso de Stripe).
    for (const e of ["enviando", "enviada", "activada"]) expect(await real(id, conEstado(e)), e).toBe(false);
    // Ya no vale: no es el vigente de nadie (reenviado, perdió la carrera, falló el envío) o la invitación se revocó.
    for (const e of [null, "revocada", "pendiente", "programada"]) expect(await real(id, conEstado(e)), String(e)).toBe(true);
    expect(preguntas.every((p) => p === id)).toBe(true);
    // Con el interruptor de la consola apagado se mira igual (la función ni lo lee).
    vi.stubEnv("BVSALA_STARTUPS_CONSOLA", "");
    expect(await real(id, conEstado("revocada"))).toBe(true);
    // La base sin contestar: lanza (quien llama falla cerrado).
    await expect(
      real(id, () => ({
        estadoDelVale: async () => {
          throw new Error("base caída");
        },
      })),
    ).rejects.toThrow();
    // (El mock de arriba es solo para las rutas: la función de verdad es esta.)
    expect(typeof valeAnuladoEnLaConsola).toBe("function");
  });

  it("idDelVale lee el vale_id de un vale (verificado antes por quien llama) y nada más", () => {
    expect(idDelVale(vale())).toBe(VALE_ID);
    for (const malo of ["", "v1.no-es-base64.firma", "v1..", "nada"]) expect(idDelVale(malo)).toBeNull();
  });
});

describe("la página de Cuenta no ofrece el botón de un vale anulado en la consola", () => {
  const mensajes = (loc: string) => JSON.parse(readFileSync(new URL(`../../messages/${loc}.json`, import.meta.url), "utf8")) as AbstractIntlMessages;

  function elementos(arbol: unknown, tipo: unknown): Record<string, unknown>[] {
    const hallados: Record<string, unknown>[] = [];
    const visitar = (n: unknown) => {
      if (Array.isArray(n)) return n.forEach(visitar);
      if (!isValidElement(n)) return;
      const el = n as ReactElement<Record<string, unknown>>;
      if (el.type === tipo) hallados.push(el.props);
      visitar(el.props.children);
    };
    visitar(arbol);
    return hallados;
  }

  beforeEach(() => {
    vi.resetModules();
    vi.doMock("next-intl/server", () => ({
      getTranslations: async (ns: string | { namespace: string }) =>
        createTranslator({ locale: "en", messages: mensajes("en"), namespace: (typeof ns === "string" ? ns : ns.namespace) as never }),
      getLocale: async () => "en",
    }));
    vi.doMock("@/i18n/navigation", () => ({
      Link: ({ children, href }: { children: ReactNode; href: unknown }) => createElement("a", { href: typeof href === "string" ? href : "#" }, children),
    }));
    vi.doMock("@/app/[locale]/dashboard/load", () => ({
      loadDashboard: async () => ({
        user: { id: "11111111-1111-1111-1111-111111111111", email: CORREO, emailConfirmado: true },
        ctx: { org: { name: "Acme", plan: "free" }, role: "owner", seats: null, subscription: null, license: null, serviceAccount: null },
        asientos: { usados: null, rotacionEsteMes: false },
      }),
    }));
    vi.doMock("@/lib/stripe/pricing", async (original) => {
      const real = await original<typeof import("@/lib/stripe/pricing")>();
      return { ...real, tarifasDeLosPlanes: async () => real.TARIFAS_RESPALDO };
    });
  });
  afterEach(() => {
    vi.doUnmock("next-intl/server");
    vi.doUnmock("@/i18n/navigation");
    vi.doUnmock("@/app/[locale]/dashboard/load");
    vi.doUnmock("@/lib/stripe/pricing");
  });

  async function tarjeta() {
    const { default: AccountPage } = await import("@/app/[locale]/dashboard/account/page");
    const { StartupsActivacion } = await import("@/app/[locale]/dashboard/components/StartupsActivacion");
    const arbol = await AccountPage({ searchParams: Promise.resolve({ vale: vale() }) });
    return elementos(arbol, StartupsActivacion)[0] ?? null;
  }

  it("no anulado: lista, con el vale", async () => {
    expect(await tarjeta()).toMatchObject({ estado: "listo", vale: vale() });
  });

  it("anulado en la consola: «anulado», sin vale (no hay botón que lo envíe)", async () => {
    estado.anulado = true;
    expect(await tarjeta()).toMatchObject({ estado: "anulado", vale: null });
  });

  it("la base no contesta: «no disponible», sin botón", async () => {
    estado.anulado = "falla";
    expect(await tarjeta()).toMatchObject({ estado: "no_disponible", vale: null });
  });
});
