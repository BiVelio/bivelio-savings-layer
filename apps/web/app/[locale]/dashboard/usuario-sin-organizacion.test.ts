import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { NextIntlClientProvider, createTranslator, type AbstractIntlMessages } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * EL USUARIO GRATIS RECIÉN REGISTRADO NO TIENE ORGANIZACIÓN (revisión del 17-12-2026).
 *
 * Registrarse no crea la organización: nace al reclamar Measure, al crear la clave
 * de servicio o al pasar por el pago (lib/org/resolver.ts). Hasta entonces
 * `loadDashboard` devolvía un contexto sin `medir`, y el panel de instalación le
 * enseñaba la receta de PAGO, con `licenseKey: process.env.BIVELIO_LICENSE_KEY` y la
 * nota de las 72 h: justo el camino de alta del usuario gratis empezaba por la
 * receta que se para. Sin organización no puede haber suscripción ni licencia, así
 * que su plan es «sin-licencia» y le toca la receta sin clave de licencia. Si
 * resolver la organización FALLA, no se sabe si paga: la receta de siempre.
 *
 * Se ejecuta el `loadDashboard` real con Supabase y el resolver simulados, y su
 * contexto se pinta con el `InstallLicensePanel` real.
 */

const estado = vi.hoisted(() => ({
  locale: "en",
  messages: {} as Record<string, unknown>,
  resolver: "sin-organizacion" as "sin-organizacion" | "falla",
}));

const lanzar = (e: Error) => {
  throw e;
};

vi.mock("next-intl/server", () => ({
  getLocale: async () => estado.locale,
  getTranslations: async (namespace: string) =>
    createTranslator({
      locale: estado.locale,
      messages: estado.messages as AbstractIntlMessages,
      namespace: namespace as never,
      onError: lanzar,
    }),
}));

vi.mock("@/lib/stripe/pricing", async () => {
  const { PRECIOS_DE_LOS_PLANES } = await import("@/lib/billing/planes");
  return { tarifasDeLosPlanes: async () => PRECIOS_DE_LOS_PLANES };
});

// Los botones de Measure y de la clave de servicio refrescan la página al terminar.
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

vi.mock("@/lib/supabase/env", async (original) => ({
  ...(await original<typeof import("@/lib/supabase/env")>()),
  authConfigured: true,
}));
vi.mock("@/lib/supabase/server", () => ({
  createReadOnlyClient: async () => ({
    auth: {
      getUser: async () => ({
        data: { user: { id: "usuario-1", email: "persona@example.com", email_confirmed_at: "2026-12-17T10:00:00Z" } },
      }),
    },
  }),
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/org/resolver", async (original) => ({
  ...(await original<typeof import("@/lib/org/resolver")>()),
  resolverOrgSiExiste: async () => {
    if (estado.resolver === "falla") throw new Error("Supabase no responde");
    return null;
  },
}));

const { loadDashboard } = await import("./load");
const { InstallLicensePanel } = await import("./components/InstallLicensePanel");

const mensajes = JSON.parse(readFileSync(new URL("../../../messages/en.json", import.meta.url), "utf8")) as {
  dashboard: { installLicensePanel: Record<string, string> };
};
const panel = mensajes.dashboard.installLicensePanel;

/** renderToString escapa el apóstrofo y las comillas; los mensajes no. */
const desescapar = (html: string) => html.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&");

async function pintar(ctx: unknown): Promise<string> {
  estado.messages = mensajes as unknown as Record<string, unknown>;
  const arbol = await InstallLicensePanel({ ctx: ctx as never });
  return desescapar(
    renderToString(
      createElement(NextIntlClientProvider, {
        locale: "en",
        messages: estado.messages as AbstractIntlMessages,
        timeZone: "UTC",
        onError: lanzar,
        children: arbol,
      }),
    ),
  );
}

afterEach(() => {
  estado.resolver = "sin-organizacion";
  vi.restoreAllMocks();
});

describe("usuario con sesión y sin organización", () => {
  it("su plan es «sin-licencia» y el panel le da la receta sin clave de licencia", async () => {
    const datos = await loadDashboard();
    expect(datos.user?.id).toBe("usuario-1");
    expect(datos.orgId).toBeNull();
    expect(datos.orgFallo).toBe(false);
    expect(datos.ctx.org).toBeNull();
    expect(datos.ctx.medir).toBe("sin-licencia");

    const html = await pintar(datos.ctx);
    expect(html).not.toContain("licenseKey: process.env.BIVELIO_LICENSE_KEY");
    expect(html).toContain("serviceAccountKey: process.env.BIVELIO_SERVICE_KEY");
    expect(html).toContain(panel["step1Free"]);
    expect(html).not.toContain(panel["step1"]);
    // Sin organización no hay plan: la nota de `init` que manda a reclamar Measure.
    expect(html).toContain(panel["initNoteFreeNoPlan"]);
    expect(html).not.toContain(panel["initNoteFree"]);
    expect(html).toContain(panel["finalNoteFree"]);
    expect(html).toContain(panel["step2Free"]);
    expect(html).not.toContain(panel["renewalNote"]);
    expect(html).not.toContain("<code>LicenseError</code>");
  });

  it("si resolver la organización falla, no se sabe si paga: la receta de siempre", async () => {
    estado.resolver = "falla";
    vi.spyOn(console, "error").mockImplementation(() => {});
    const datos = await loadDashboard();
    expect(datos.orgFallo).toBe(true);
    expect(datos.ctx.medir).toBeUndefined();

    const html = await pintar(datos.ctx);
    expect(html).toContain("licenseKey: process.env.BIVELIO_LICENSE_KEY");
    expect(html).toContain(panel["step1"]);
    expect(html).not.toContain(panel["initNoteFree"]);
    expect(html).not.toContain(panel["initNoteFreeNoPlan"]);
    expect(html).toContain(panel["renewalNote"]);
    expect(html).toContain("<code>LicenseError</code>");
  });
});
