import { readFileSync } from "node:fs";
import { isValidElement, type ReactElement } from "react";
import { createTranslator, type AbstractIntlMessages } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Notice } from "@/app/components/ui";

import { AccountPlanStrip } from "./components/AccountPlanStrip";
import { BillingButtons } from "./components/BillingButtons";
import { MENSAJE_DEL_ESTADO, StartupsActivacion } from "./components/StartupsActivacion";
import { getOrgContext, type OrgContext } from "./data";

/**
 * UNA BASE QUE NO CONTESTA NO ES «SIN PLAN» (app-H1 y app-H6, 15-12-2026).
 *
 * supabase-js no lanza: devuelve `{ data: null, error }`, también ante un
 * fallo de red. Las cuatro lecturas del contexto de la organización leían
 * solo `data`, así que un fallo de la base se pintaba como «sin plan» —con los
 * botones de compra a la vista de quien ya paga— y sin dejar rastro. Y la
 * Cuenta no leía `orgFallo`. Ahora: el contexto marca `lecturaFallida`, se
 * registra y se avisa, y la Cuenta dice «no hemos podido leer tu plan» sin
 * ofrecer pagar. El esquema pendiente (tabla o columna que aún no existe)
 * sigue siendo ausencia, no un fallo.
 *
 * Y el vale de UnTwice for Startups: con el programa apagado, `?vale=` ya no
 * se ignora («este enlace ya no está activo»), y el `catch {}` mudo de la
 * comprobación en la consola ahora registra y avisa.
 */

const ORG = "99999999-9999-4999-8999-999999999999";
const USUARIO = "11111111-1111-4111-8111-111111111111";
const LOCALES = ["ca", "de", "en", "es", "fr", "id", "it", "nl", "pl", "pt", "tr", "vi"] as const;
const mensajesDe = (loc: string) =>
  JSON.parse(readFileSync(new URL(`../../../messages/${loc}.json`, import.meta.url), "utf8")) as AbstractIntlMessages & {
    dashboard: { accountPlanStrip: Record<string, string>; startups: Record<string, string> };
  };

const estado = vi.hoisted(() => ({
  locale: "es",
  messages: {} as Record<string, unknown>,
  ctx: null as unknown,
  orgFallo: false,
  startups: false,
  /** Lo que devuelve la comprobación del vale en la consola: un booleano, o lanza. */
  valeEnLaConsola: "lanza" as "lanza" | boolean,
  alertas: [] as { nivel: string; asunto: string; detalle?: Record<string, unknown>; limite?: { clave: string } }[],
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
vi.mock("@/lib/observabilidad/alerta", () => ({
  alertar: async (a: (typeof estado.alertas)[number]) => {
    estado.alertas.push(a);
  },
}));
vi.mock("@/lib/stripe/pricing", async (original) => {
  const real = await original<typeof import("@/lib/stripe/pricing")>();
  return { ...real, tarifasDeLosPlanes: async () => real.TARIFAS_RESPALDO };
});
vi.mock("@/app/[locale]/dashboard/load", () => ({
  loadDashboard: async () => ({
    user: { id: USUARIO, email: "ana@example.com", emailConfirmado: true },
    ctx: estado.ctx,
    asientos: { usados: null, rotacionEsteMes: false },
    orgId: estado.orgFallo ? null : ORG,
    orgFallo: estado.orgFallo,
  }),
}));
vi.mock("@/lib/billing/startups", async (original) => {
  const real = await original<typeof import("@/lib/billing/startups")>();
  return {
    ...real,
    startupsEncendido: () => estado.startups,
    // El vale ya verificado y listo: lo que se prueba es lo que viene DESPUÉS.
    estadoDelValeEnCuenta: () => "listo",
  };
});
vi.mock("@/lib/startups/anulacion", () => ({
  idDelVale: () => "consola_vale_de_prueba_0001",
  valeAnuladoEnLaConsola: async () => {
    if (estado.valeEnLaConsola === "lanza") throw new Error("base: estado_del_vale (08006)");
    return estado.valeEnLaConsola;
  },
}));

const SIN_PLAN: OrgContext = { org: { name: "Acme", plan: "free" }, role: "owner", seats: null, subscription: null, license: null, serviceAccount: null };
const PRO: OrgContext = {
  ...SIN_PLAN,
  org: { name: "Acme", plan: "pro" },
  subscription: { status: "active", currentPeriodEnd: null, pastDueSince: null },
};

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

function usar(locale: string, ctx: OrgContext = SIN_PLAN) {
  estado.locale = locale;
  estado.messages = mensajesDe(locale);
  estado.ctx = ctx;
}

async function cuenta(consulta: Record<string, string> = {}) {
  const { default: AccountPage } = await import("./account/page");
  return AccountPage({ searchParams: Promise.resolve(consulta) });
}

beforeEach(() => {
  estado.orgFallo = false;
  estado.startups = false;
  estado.valeEnLaConsola = "lanza";
  estado.alertas.length = 0;
  usar("es");
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

/** Un cliente de Supabase de pega: cada tabla devuelve lo que diga `respuestas` (o vacío). */
function supabaseDe(respuestas: Record<string, { data: unknown; error: unknown }>) {
  const consulta = (tabla: string) => {
    const r = respuestas[tabla] ?? { data: tabla === "org_members" ? null : [], error: null };
    const q: Record<string, unknown> = {
      select: () => q,
      order: () => q,
      limit: () => q,
      eq: () => q,
      maybeSingle: async () => r,
      then: (ok: (v: unknown) => unknown) => Promise.resolve(r).then(ok),
    };
    return q;
  };
  return { schema: () => ({ from: consulta }), from: consulta } as never;
}

describe("getOrgContext: un fallo de la base se marca, se registra y se avisa", () => {
  const MIEMBRO = { data: { role: "owner", organizations: { name: "Acme", plan: "pro" } }, error: null };

  it("⛔ la suscripción no se puede leer (la base no contesta): `lecturaFallida`, registro y alerta (aviso, con límite)", async () => {
    const ctx = await getOrgContext(
      supabaseDe({ org_members: MIEMBRO, subscriptions: { data: null, error: { code: "", message: "TypeError: fetch failed" } } }),
      ORG,
      USUARIO,
    );
    expect(ctx.lecturaFallida).toBe(true);
    expect(ctx.subscription).toBeNull();
    expect(console.error).toHaveBeenCalled();
    expect(estado.alertas).toHaveLength(1);
    expect(estado.alertas[0]).toMatchObject({ nivel: "aviso", limite: { clave: "panel:contexto-de-la-org" } });
    expect(estado.alertas[0]!.detalle).toMatchObject({ orgId: ORG, fallos: [{ tabla: "subscriptions" }] });
    // Sin el usuario ni su correo en la alerta.
    expect(JSON.stringify(estado.alertas)).not.toContain(USUARIO);
  });

  it("⛔ la membresía devuelve error (no una fila vacía): también es un fallo, no «sin organización»", async () => {
    const ctx = await getOrgContext(supabaseDe({ org_members: { data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } } }), ORG, USUARIO);
    expect(ctx.lecturaFallida).toBe(true);
    expect(ctx.org).toBeNull();
  });

  it("el ESQUEMA PENDIENTE (tabla o columna que aún no existe) sigue siendo ausencia, sin marca ni alerta", async () => {
    const ctx = await getOrgContext(
      supabaseDe({
        org_members: MIEMBRO,
        subscriptions: { data: null, error: { code: "PGRST205", message: "Could not find the table 'bvsala.subscriptions' in the schema cache" } },
        service_accounts: { data: null, error: { code: "42703", message: "column service_accounts.last_used_at does not exist" } },
      }),
      ORG,
      USUARIO,
    );
    expect(ctx.lecturaFallida).toBeUndefined();
    expect(ctx.org?.name).toBe("Acme");
    expect(estado.alertas).toEqual([]);
  });

  it("todo bien: sin marca ni alerta", async () => {
    const ctx = await getOrgContext(supabaseDe({ org_members: MIEMBRO }), ORG, USUARIO);
    expect(ctx.lecturaFallida).toBeUndefined();
    expect(estado.alertas).toEqual([]);
  });
});

describe("la tarjeta del plan con el plan ilegible", () => {
  it.each(LOCALES)("%s: sin nombre de plan, «no se ha podido leer» y SIN botones de pago, aunque el contexto diga «sin plan»", async (loc) => {
    usar(loc);
    const arbol = await AccountPlanStrip({ email: "ana@example.com", ctx: SIN_PLAN, lecturaFallida: true });
    const m = mensajesDe(loc).dashboard.accountPlanStrip;
    expect(elementos(arbol, BillingButtons)).toEqual([]);
    const avisos = elementos(arbol, Notice).map((n) => textos(n.children));
    expect(avisos).toContain(m.readFailedBody);
    const todo = textos(arbol);
    expect(todo).toContain(m.readFailedStatus);
    expect(todo).not.toContain(m.noActivePlan);
  });

  it("sin la marca, la tarjeta de siempre: con botones de pago", async () => {
    const arbol = await AccountPlanStrip({ email: "ana@example.com", ctx: SIN_PLAN });
    expect(elementos(arbol, BillingButtons)).toHaveLength(1);
  });
});

describe("la Cuenta pasa la marca a la tarjeta", () => {
  it("⛔ `orgFallo` (la organización no se resolvió): la tarjeta no ofrece pagar", async () => {
    estado.orgFallo = true;
    const [tarjeta] = elementos(await cuenta(), AccountPlanStrip);
    expect(tarjeta).toMatchObject({ lecturaFallida: true });
  });

  it("⛔ `ctx.lecturaFallida` (una lectura del contexto falló): la tarjeta no ofrece pagar", async () => {
    usar("es", { ...PRO, lecturaFallida: true });
    const [tarjeta] = elementos(await cuenta(), AccountPlanStrip);
    expect(tarjeta).toMatchObject({ lecturaFallida: true });
  });

  it("todo leído: la marca va en falso", async () => {
    const [tarjeta] = elementos(await cuenta(), AccountPlanStrip);
    expect(tarjeta).toMatchObject({ lecturaFallida: false });
  });
});

describe("el vale de UnTwice for Startups en la Cuenta (app-H6)", () => {
  it("⛔ programa APAGADO y `?vale=` en la URL: «este enlace ya no está activo», en vez de no decir nada", async () => {
    estado.startups = false;
    const [tarjeta] = elementos(await cuenta({ vale: "vale.firmado.x" }), StartupsActivacion);
    expect(tarjeta).toMatchObject({ estado: "cerrado", vale: null });
    expect(MENSAJE_DEL_ESTADO.cerrado).toBe("startups.closed");
    for (const loc of LOCALES) expect(mensajesDe(loc).dashboard.startups.closed, loc).toMatch(/support@bivelio\.com/);
  });

  it("programa apagado y SIN vale: la Cuenta de siempre, sin tarjeta del programa", async () => {
    expect(elementos(await cuenta(), StartupsActivacion)).toEqual([]);
  });

  it("⛔ la consola no contesta al comprobar el vale: «no disponible» para la persona, y registro y alerta CRÍTICA (con límite) para el operador", async () => {
    estado.startups = true;
    const [tarjeta] = elementos(await cuenta({ vale: "vale.firmado.x" }), StartupsActivacion);
    expect(tarjeta).toMatchObject({ estado: "no_disponible", vale: null });
    expect(console.error).toHaveBeenCalled();
    expect(estado.alertas).toHaveLength(1);
    expect(estado.alertas[0]).toMatchObject({ nivel: "critico", limite: { clave: "cuenta:vale-consola" } });
    expect(JSON.stringify(estado.alertas)).not.toContain("vale.firmado.x");
  });

  it("la consola contesta que es el vigente: el botón de siempre (listo), sin alerta", async () => {
    estado.startups = true;
    estado.valeEnLaConsola = false;
    const [tarjeta] = elementos(await cuenta({ vale: "vale.firmado.x" }), StartupsActivacion);
    expect(tarjeta).toMatchObject({ estado: "listo", vale: "vale.firmado.x" });
    expect(estado.alertas).toEqual([]);
  });

  it("⛔ con el plan ilegible no se ofrece activar (no se sabe si ya tiene uno): «no disponible»", async () => {
    estado.startups = true;
    estado.valeEnLaConsola = false;
    estado.orgFallo = true;
    const [tarjeta] = elementos(await cuenta({ vale: "vale.firmado.x" }), StartupsActivacion);
    expect(tarjeta).toMatchObject({ estado: "no_disponible", vale: null });
  });
});
