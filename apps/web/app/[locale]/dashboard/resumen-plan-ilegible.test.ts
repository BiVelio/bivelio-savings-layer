import { readFileSync } from "node:fs";
import { isValidElement, type ReactElement } from "react";
import { createTranslator, type AbstractIntlMessages } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { OrgContext } from "./data";

/**
 * LA PORTADA DEL PANEL TAMBIÉN DICE QUE EL PLAN NO SE PUDO LEER (revisión del
 * 15-12-2026). `getOrgContext` marca `ctx.lecturaFallida` cuando una de sus
 * lecturas falla de verdad (plan-ilegible.test.ts), pero solo la Cuenta la
 * leía: la portada mostraba el aviso de lectura fallida solo con `orgFallo`, y
 * el hito «Licencia activa» quedaba pendiente, como si no hubiera licencia —
 * un «sin plan» falso. (La guía del tour: guia-del-tour.test.ts.)
 */

const LOCALES = ["ca", "de", "en", "es", "fr", "id", "it", "nl", "pl", "pt", "tr", "vi"] as const;
const mensajesDe = (loc: string) =>
  JSON.parse(readFileSync(new URL(`../../../messages/${loc}.json`, import.meta.url), "utf8")) as AbstractIntlMessages & {
    dashboard: { overview: { readErrors: Record<string, string> } };
  };

const estado = vi.hoisted(() => ({
  locale: "es",
  messages: {} as Record<string, unknown>,
  ctx: null as unknown,
  orgFallo: false,
}));

vi.mock("next-intl/server", () => ({
  getTranslations: async (ns: string | { namespace: string }) =>
    createTranslator({
      locale: estado.locale,
      messages: estado.messages as AbstractIntlMessages,
      namespace: (typeof ns === "string" ? ns : ns.namespace) as never,
      onError: (e: Error) => {
        throw e;
      },
    }),
  getLocale: async () => estado.locale,
  setRequestLocale: () => {},
}));
vi.mock("@/i18n/navigation", () => ({ Link: () => null }));
vi.mock("@/lib/supabase/env", async (original) => ({ ...(await original<typeof import("@/lib/supabase/env")>()), authConfigured: true }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => null, createReadOnlyClient: async () => null }));
vi.mock("@/app/[locale]/dashboard/load", () => ({
  loadDashboard: async () => ({
    user: { id: "usuario-de-prueba", email: "ana@example.com" },
    ctx: estado.ctx,
    usage: [],
    usageFailed: false,
    porModelo: [],
    porModeloFailed: false,
    sombraPorModelo: [],
    sombraStatus: "empty",
    sombraFailed: false,
    visibilidad: "visible",
    asientos: { usados: null, rotacionEsteMes: false },
    orgId: estado.orgFallo ? null : "99999999-9999-4999-8999-999999999999",
    orgFallo: estado.orgFallo,
  }),
}));

const CON_PLAN: OrgContext = {
  org: { name: "Acme", plan: "pro" },
  role: "owner",
  seats: null,
  subscription: { status: "active", currentPeriodEnd: null, pastDueSince: null },
  license: null,
  serviceAccount: null,
};

/** Todo el texto del árbol que devuelve la página (sin pintar sus componentes). */
const textos = (arbol: unknown): string => {
  const out: string[] = [];
  const visitar = (n: unknown) => {
    if (typeof n === "string" || typeof n === "number") out.push(String(n));
    else if (Array.isArray(n)) n.forEach(visitar);
    else if (isValidElement(n)) visitar((n as ReactElement<{ children?: unknown }>).props.children);
  };
  visitar(arbol);
  return out.join(" ");
};

function usar(locale: string, ctx: OrgContext, orgFallo = false) {
  estado.locale = locale;
  estado.messages = mensajesDe(locale);
  estado.ctx = ctx;
  estado.orgFallo = orgFallo;
}

async function portada() {
  const { default: OverviewPage } = await import("./page");
  return OverviewPage({ searchParams: Promise.resolve({}) });
}

beforeEach(() => {
  usar("es", CON_PLAN);
});

describe("la portada del panel con el contexto leído a medias", () => {
  it.each(LOCALES)("⛔ %s: `ctx.lecturaFallida` (sin `orgFallo`) enseña el aviso de lectura fallida, como `orgFallo`", async (loc) => {
    usar(loc, { ...CON_PLAN, lecturaFallida: true });
    const todo = textos(await portada());
    const m = mensajesDe(loc).dashboard.overview.readErrors;
    expect(todo).toContain(m.title!);
    expect(todo).toContain(m.org!);
  });

  it("con `orgFallo` y `lecturaFallida` a la vez, la línea sale UNA vez", async () => {
    usar("es", { ...CON_PLAN, lecturaFallida: true }, true);
    const todo = textos(await portada());
    const org = mensajesDe("es").dashboard.overview.readErrors.org!;
    expect(todo.split(org)).toHaveLength(2);
  });

  it("todo leído: sin aviso de lectura fallida", async () => {
    const todo = textos(await portada());
    expect(todo).not.toContain(mensajesDe("es").dashboard.overview.readErrors.title!);
  });
});

describe("el hito «Licencia activa» con el contexto leído a medias", () => {
  it("⛔ no se sabe si hay licencia: «no disponible», no un pendiente que dice que falta", async () => {
    const { activationSteps } = await import("./data");
    const pasos = await activationSteps(true, { ...CON_PLAN, lecturaFallida: true }, [], { usageFailed: false, usageHidden: false });
    expect(pasos.find((p) => p.id === "License active")?.status).toBe("unavailable");
  });

  it("todo leído y sin licencia: el pendiente de siempre", async () => {
    const { activationSteps } = await import("./data");
    const pasos = await activationSteps(true, CON_PLAN, [], { usageFailed: false, usageHidden: false });
    expect(pasos.find((p) => p.id === "License active")?.status).toBe("current");
  });
});
