import { readFileSync } from "node:fs";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator, type AbstractIntlMessages } from "next-intl";
import { describe, expect, it, vi } from "vitest";

import { getOrgContext, suscripcionQueManda, type OrgContext } from "./data";
import { guiaDelTour } from "./guia-del-tour";
import { planConNombre, planDeLaBarra } from "./plan-de-pago";

/**
 * LA BARRA SUPERIOR Y LA TARJETA DE CUENTA DICEN «PRO» O «TEAM» — con la MISMA
 * lectura del Price que elige la guía del panel (`guia-del-tour.ts`), y «Plan
 * de pago» cuando el Price no permite afirmar cuál. «Gratis» y «Enterprise»,
 * como siempre.
 *
 * Se prueba la lectura (pura), que la barra y la guía no puedan discrepar, y
 * las dos piezas PINTADAS con los mensajes de verdad: la píldora de
 * `AppTopbar` (con lo que recibe el menú de la cuenta y la guía) y el título
 * de `AccountPlanStrip`. Y, porque una organización puede tener varias filas
 * en `subscriptions` (una Pro cancelada y una Team viva), que el Price de una
 * suscripción que no está viva no nombre el plan, y que el panel lea la viva.
 */

const LOCALES = ["ca", "de", "en", "es", "fr", "id", "it", "nl", "pl", "pt", "tr", "vi"] as const;
const mensajesDe = (loc: string) =>
  JSON.parse(readFileSync(new URL(`../../../messages/${loc}.json`, import.meta.url), "utf8")) as AbstractIntlMessages & {
    app: { topbar: { plan: Record<string, string>; planAria: string } };
    dashboard: { accountPlanStrip: Record<string, string>; measurePlan: { planLabel: string } };
  };
const fuente = (ruta: string) => readFileSync(new URL(ruta, import.meta.url), "utf8");

const PRECIOS = { pro: ["price_pro_m", "price_pro_y"], equipo: ["price_team_m", "price_team_y"] };

const estado = vi.hoisted(() => ({
  locale: "es",
  messages: {} as Record<string, unknown>,
  guia: null as null | Record<string, unknown>,
  tags: [] as string[],
}));
const lanzar = (e: Error) => {
  throw e;
};

vi.mock("next-intl/server", () => ({
  getTranslations: async (ns: string | { namespace: string }) =>
    createTranslator({
      locale: estado.locale,
      messages: estado.messages as AbstractIntlMessages,
      namespace: (typeof ns === "string" ? ns : ns.namespace) as never,
      onError: lanzar,
    }),
  getLocale: async () => estado.locale,
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, className }: { children: ReactNode; href: unknown; className?: string }) =>
    createElement("a", { className, href: typeof href === "string" ? href : "#destino" }, children),
}));
// Las piezas de cliente de la barra, de pega: aquí se mira lo que RECIBEN.
vi.mock("@/app/components/LocaleSwitcher", () => ({ LocaleSwitcher: () => null }));
vi.mock("@/app/components/app/TourGuide", () => ({
  TourGuide: (props: Record<string, unknown>) => {
    estado.guia = props;
    return null;
  },
}));
vi.mock("@/app/components/app/CuentaMenu", () => ({
  CuentaMenu: ({ tags }: { tags: { label: string }[] }) => {
    estado.tags = tags.map((t) => t.label);
    return null;
  },
}));
vi.mock("@/lib/dashboard/sidebar-state", () => ({ getSidebarState: async () => null }));
vi.mock("@/app/[locale]/dashboard/components/BillingButtons", () => ({ BillingButtons: () => null }));
vi.mock("@/lib/stripe/env", async (original) => ({
  ...(await original<typeof import("@/lib/stripe/env")>()),
  preciosSinComision: () => PRECIOS,
}));

function ctx(o: Partial<OrgContext> & { plan?: string; priceId?: string | null; status?: string } = {}): OrgContext {
  const { plan, priceId, status, ...resto } = o;
  return {
    org: plan === undefined ? null : { name: "Acme", plan },
    role: "owner",
    seats: plan === "pro" || plan === "enterprise" ? 10 : null,
    subscription: status || priceId !== undefined ? { status: status ?? "active", currentPeriodEnd: null, pastDueSince: null, priceId } : null,
    license: null,
    serviceAccount: null,
    medir: plan === "pro" || plan === "enterprise" ? "de-pago" : "sin-licencia",
    ...resto,
  } as OrgContext;
}

const PRO = ctx({ plan: "pro", priceId: "price_pro_m" });
const PRO_ANUAL = ctx({ plan: "pro", priceId: "price_pro_y" });
const TEAM = ctx({ plan: "pro", priceId: "price_team_m" });
const TEAM_ANUAL = ctx({ plan: "pro", priceId: "price_team_y" });
/** De pago, con un Price que no es de Pro ni de Team (la modalidad con comisión, o uno que este despliegue no conoce). */
const PRECIO_DESCONOCIDO = ctx({ plan: "pro", priceId: "price_comision_viejo" });
/** De pago, sin suscripción leída (o sin `price_id` en ella). */
const SIN_PRECIO = ctx({ plan: "pro" });
const SIN_PRECIO_EN_LA_SUSCRIPCION = ctx({ plan: "pro", priceId: null });
const SIN_PLAN = ctx({ plan: "free" });
const SIN_ORGANIZACION = ctx();
const ENTERPRISE = ctx({ plan: "enterprise", priceId: "price_team_m" });
const COBRO_EN_CURSO = ctx({ plan: "free", status: "incomplete", priceId: "price_team_m" });
/** De pago con la suscripción en gracia o en prueba: siguen dando el plan (`ESTADOS_CON_PLAN`). */
const TEAM_EN_IMPAGO = ctx({ plan: "pro", status: "past_due", priceId: "price_team_m" });
const PRO_EN_PRUEBA = ctx({ plan: "pro", status: "trialing", priceId: "price_pro_m" });
/**
 * `organizations.plan = "pro"` por OTRA suscripción viva, y la fila leída es una
 * muerta: la Pro cancelada (o impagada, o que nunca se cobró) de quien compró
 * Team después. Su Price no nombra el plan de nadie.
 */
const PRO_CANCELADA = ctx({ plan: "pro", status: "canceled", priceId: "price_pro_m" });
const PRO_IMPAGADA = ctx({ plan: "pro", status: "unpaid", priceId: "price_pro_m" });
const TEAM_CADUCADA = ctx({ plan: "pro", status: "incomplete_expired", priceId: "price_team_m" });
const MUERTAS = [PRO_CANCELADA, PRO_IMPAGADA, TEAM_CADUCADA];

describe("planConNombre — Pro o Team por el Price de la suscripción", () => {
  it("Pro, mensual y anual", () => {
    expect(planConNombre(PRO, PRECIOS)).toBe("pro");
    expect(planConNombre(PRO_ANUAL, PRECIOS)).toBe("pro");
  });

  it("Team, aunque la organización diga `pro` (el webhook escribe `pro` para los dos)", () => {
    expect(planConNombre(TEAM, PRECIOS)).toBe("team");
    expect(planConNombre(TEAM_ANUAL, PRECIOS)).toBe("team");
  });

  it("un Price desconocido, o ninguno, no se adivina", () => {
    expect(planConNombre(PRECIO_DESCONOCIDO, PRECIOS)).toBeNull();
    expect(planConNombre(SIN_PRECIO, PRECIOS)).toBeNull();
    expect(planConNombre(SIN_PRECIO_EN_LA_SUSCRIPCION, PRECIOS)).toBeNull();
  });

  it("en gracia (`past_due`) o en prueba (`trialing`), el plan sigue siendo el suyo", () => {
    expect(planConNombre(TEAM_EN_IMPAGO, PRECIOS)).toBe("team");
    expect(planConNombre(PRO_EN_PRUEBA, PRECIOS)).toBe("pro");
  });

  it("el Price de una suscripción que no está viva no nombra nada (la Pro cancelada de quien paga Team)", () => {
    for (const c of MUERTAS) expect(planConNombre(c, PRECIOS), c.subscription?.status).toBeNull();
  });

  it("sin Prices configurados en el despliegue, tampoco", () => {
    expect(planConNombre(TEAM, { pro: [], equipo: [] })).toBeNull();
    expect(planConNombre(PRO, { pro: [], equipo: [] })).toBeNull();
  });

  it("fuera de `pro` no hay plan de pago con nombre: gratis, sin organización, Enterprise o el cobro en curso", () => {
    for (const c of [SIN_PLAN, SIN_ORGANIZACION, ENTERPRISE, COBRO_EN_CURSO]) expect(planConNombre(c, PRECIOS)).toBeNull();
  });
});

describe("planDeLaBarra — la clave de la etiqueta de la barra", () => {
  it("pro y team por su Price", () => {
    expect(planDeLaBarra(PRO, PRECIOS)).toBe("pro");
    expect(planDeLaBarra(PRO_ANUAL, PRECIOS)).toBe("pro");
    expect(planDeLaBarra(TEAM, PRECIOS)).toBe("team");
    expect(planDeLaBarra(TEAM_ANUAL, PRECIOS)).toBe("team");
  });

  it("de pago sin poder afirmar cuál: la etiqueta genérica de siempre", () => {
    expect(planDeLaBarra(PRECIO_DESCONOCIDO, PRECIOS)).toBe("paid");
    expect(planDeLaBarra(SIN_PRECIO, PRECIOS)).toBe("paid");
    expect(planDeLaBarra(SIN_PRECIO_EN_LA_SUSCRIPCION, PRECIOS)).toBe("paid");
    // La fila leída no está viva: «Plan de pago», nunca el nombre de la muerta.
    for (const c of MUERTAS) expect(planDeLaBarra(c, PRECIOS), c.subscription?.status).toBe("paid");
  });

  it("en gracia o en prueba, con su nombre", () => {
    expect(planDeLaBarra(TEAM_EN_IMPAGO, PRECIOS)).toBe("team");
    expect(planDeLaBarra(PRO_EN_PRUEBA, PRECIOS)).toBe("pro");
  });

  it("sin plan, Gratis; Enterprise, Enterprise (aunque su Price sea el de Team)", () => {
    expect(planDeLaBarra(SIN_PLAN, PRECIOS)).toBe("free");
    expect(planDeLaBarra(ENTERPRISE, PRECIOS)).toBe("enterprise");
  });

  it("sin organización leída, o con el cobro en curso, ninguna", () => {
    expect(planDeLaBarra(SIN_ORGANIZACION, PRECIOS)).toBeNull();
    expect(planDeLaBarra(COBRO_EN_CURSO, PRECIOS)).toBeNull();
  });

  it("la barra y la guía no pueden discrepar: Team con Team, Pro con Pro", () => {
    const todos = [PRO, PRO_ANUAL, TEAM, TEAM_ANUAL, PRECIO_DESCONOCIDO, SIN_PRECIO, SIN_PRECIO_EN_LA_SUSCRIPCION, SIN_PLAN, ENTERPRISE, COBRO_EN_CURSO, TEAM_EN_IMPAGO, PRO_EN_PRUEBA, ...MUERTAS];
    for (const c of todos) {
      const barra = planDeLaBarra(c, PRECIOS);
      const { guia, modalidad } = guiaDelTour({ conSesion: true, orgFallo: false, ctx: c }, PRECIOS);
      expect(barra === "team", JSON.stringify(c.subscription)).toBe(guia === "team");
      expect(barra === "pro", JSON.stringify(c.subscription)).toBe(guia === "pro" && modalidad === "pro");
      if (barra === "paid") expect({ guia, modalidad }).toEqual({ guia: "pro", modalidad: "otro" });
    }
  });
});

describe("los nombres en los 12 idiomas", () => {
  it.each(LOCALES)("%s: Pro y Team son marca, iguales en todas partes; los de pago viven en UN solo sitio", (loc) => {
    const m = mensajesDe(loc);
    const cuenta = m.dashboard.accountPlanStrip;
    expect(cuenta.planPro).toBe("Pro");
    expect(cuenta.planTeam).toBe("Team");
    expect(cuenta.paidPlan).not.toMatch(/^(Pro|Team)$/);
    // La barra solo guarda los que no son de pago: los de pago los toma de la
    // tarjeta de Cuenta, y no hay una segunda copia que se desincronice.
    expect(Object.keys(m.app.topbar.plan).sort()).toEqual(["enterprise", "free"]);
    expect(m.app.topbar.plan.enterprise).toBe("Enterprise");
    // El nombre accesible de la píldora lleva la palabra «plan» del idioma.
    expect(m.app.topbar.planAria).toContain("{plan}");
    expect(m.app.topbar.planAria.replace("{plan}", "").trim()).not.toBe("");
  });
});

/**
 * La píldora: lo que se VE (el `aria-hidden`) y lo que se OYE (el `sr-only`).
 * `null` si no hay píldora.
 */
const pildoraDe = (html: string) => {
  const m = /<span class="app-plan"><span class="sr-only">([^<]*)<\/span><span aria-hidden="true">([^<]*)<\/span><\/span>/.exec(html);
  if (m) return { visto: m[2]!, oido: m[1]! };
  // Una píldora con otra forma tiene que poner el test en rojo, no pasar como «sin píldora».
  expect(html).not.toContain('class="app-plan"');
  return null;
};

async function pintarBarra(loc: string, c: OrgContext) {
  estado.locale = loc;
  estado.messages = mensajesDe(loc);
  estado.guia = null;
  estado.tags = [];
  const { AppTopbar } = await import("@/app/components/app/AppTopbar");
  const { guia, modalidad } = guiaDelTour({ conSesion: true, orgFallo: false, ctx: c }, PRECIOS);
  const html = renderToStaticMarkup(
    await AppTopbar({ email: "ana@acme.test", plan: planDeLaBarra(c, PRECIOS), orgName: c.org?.name ?? "", role: c.role, guia, modalidad }),
  );
  // `as`: el mock de TourGuide lo rellena al pintar, y TypeScript no sigue esa
  // asignación (para él sigue siendo el `null` de arriba).
  const recibidas = estado.guia as Record<string, unknown> | null;
  const p = pildoraDe(html);
  return { html, pildora: p?.visto ?? null, oido: p?.oido ?? null, tags: estado.tags, nombres: (recibidas?.nombres ?? {}) as Record<string, string> };
}

describe("AppTopbar pinta el nombre del plan", () => {
  it.each([
    ["Pro", PRO],
    ["Team", TEAM],
    ["Team", TEAM_ANUAL],
    ["Team", TEAM_EN_IMPAGO],
    ["Plan de pago", PRECIO_DESCONOCIDO],
    ["Plan de pago", SIN_PRECIO],
    ["Plan de pago", PRO_CANCELADA],
    ["Gratis", SIN_PLAN],
    ["Enterprise", ENTERPRISE],
  ] as const)("«%s»", async (esperado, c) => {
    const { pildora, oido, tags, nombres } = await pintarBarra("es", c);
    expect(pildora).toBe(esperado);
    // El lector de pantalla oye «Plan: …», no «Acme Team» de corrido.
    expect(oido).toBe(`Plan: ${esperado}`);
    // El menú de la cuenta y la guía dicen lo mismo que la píldora.
    expect(tags).toContain(esperado);
    expect(nombres.pill).toBe(esperado);
    expect(nombres.plan).toBe(esperado);
  });

  it("sin organización leída o con el cobro en curso, no hay píldora", async () => {
    for (const c of [SIN_ORGANIZACION, COBRO_EN_CURSO]) {
      const { html, pildora } = await pintarBarra("es", c);
      expect(pildora).toBeNull();
      expect(html).not.toContain("Gratis");
    }
  });

  it("en Measure la píldora dice Gratis y la guía nombra la licencia", async () => {
    const { pildora, nombres } = await pintarBarra("es", ctx({ plan: "free", medir: "solo-medir" }));
    expect(pildora).toBe("Gratis");
    expect(nombres.plan).toBe(mensajesDe("es").dashboard.measurePlan.planLabel);
  });

  it.each(LOCALES)("%s: Pro, Team y la genérica del idioma, con su nombre accesible", async (loc) => {
    const m = mensajesDe(loc);
    const pro = await pintarBarra(loc, PRO);
    expect(pro.pildora).toBe("Pro");
    expect(pro.oido).toBe(m.app.topbar.planAria.replace("{plan}", "Pro"));
    expect((await pintarBarra(loc, TEAM)).pildora).toBe("Team");
    expect((await pintarBarra(loc, PRECIO_DESCONOCIDO)).pildora).toBe(m.dashboard.accountPlanStrip.paidPlan);
    expect((await pintarBarra(loc, SIN_PLAN)).pildora).toBe(m.app.topbar.plan.free);
  });
});

async function pintarTarjeta(loc: string, c: OrgContext) {
  estado.locale = loc;
  estado.messages = mensajesDe(loc);
  const { AccountPlanStrip } = await import("./components/AccountPlanStrip");
  const html = renderToStaticMarkup(await AccountPlanStrip({ email: "ana@acme.test", ctx: c }));
  const m = /<h2 id="acct-plan-titulo"[^>]*>([^<]*)<\/h2>/.exec(html);
  return m ? m[1] : null;
}

describe("AccountPlanStrip pinta el nombre del plan", () => {
  it.each([
    ["Pro", PRO],
    ["Pro", PRO_ANUAL],
    ["Team", TEAM],
    ["Plan de pago", PRECIO_DESCONOCIDO],
    ["Plan de pago", SIN_PRECIO],
    ["Plan de pago", PRO_CANCELADA],
    ["Enterprise", ENTERPRISE],
  ] as const)("«%s»", async (esperado, c) => {
    expect(await pintarTarjeta("es", c)).toBe(esperado);
  });

  it("sin plan, el texto de siempre", async () => {
    expect(await pintarTarjeta("es", SIN_PLAN)).toBe(mensajesDe("es").dashboard.accountPlanStrip.noActivePlan);
  });

  it("en inglés también", async () => {
    expect(await pintarTarjeta("en", TEAM)).toBe("Team");
    expect(await pintarTarjeta("en", PRECIO_DESCONOCIDO)).toBe("Paid plan");
  });
});

describe("una sola lectura del Price", () => {
  it("la barra, la tarjeta, la guía y el layout no leen el Price por su cuenta", () => {
    for (const f of ["./guia-del-tour.ts", "./layout.tsx", "./components/AccountPlanStrip.tsx", "../../components/app/AppTopbar.tsx"]) {
      expect(fuente(f), f).not.toMatch(/planDelPrecio|priceId/);
    }
    expect(fuente("./plan-de-pago.ts")).toContain("planDelPrecio(ctx.subscription.priceId");
    expect(fuente("./guia-del-tour.ts")).toContain("planConNombre(ctx, precios)");
    expect(fuente("./components/AccountPlanStrip.tsx")).toContain("planConNombre(ctx, preciosSinComision())");
    expect(fuente("./layout.tsx")).toContain("planDeLaBarra(ctx, precios)");
  });
});

/**
 * QUÉ FILA LEE EL PANEL CUANDO HAY VARIAS. La consulta era `.limit(1)` sin
 * `order`: con una Pro cancelada y una Team viva, Postgres devolvía cualquiera.
 * `suscripcionQueManda` prefiere la viva y, si no la hay, la más reciente, sin
 * depender del orden en que lleguen las filas.
 */
const fila = (status: string, price_id: string, created_at: string) => ({ status, price_id, created_at, seats: 1 });
const PRO_VIEJA_CANCELADA = fila("canceled", "price_pro_m", "2026-10-01T10:00:00Z");
const TEAM_VIVA = fila("active", "price_team_m", "2026-11-15T10:00:00Z");

describe("suscripcionQueManda — la viva antes que una muerta", () => {
  it("la viva, venga en el orden que venga", () => {
    expect(suscripcionQueManda([PRO_VIEJA_CANCELADA, TEAM_VIVA])).toBe(TEAM_VIVA);
    expect(suscripcionQueManda([TEAM_VIVA, PRO_VIEJA_CANCELADA])).toBe(TEAM_VIVA);
  });

  it("también si la viva es la más vieja (una impagada que se volvió a cobrar)", () => {
    const viejaViva = fila("past_due", "price_pro_m", "2026-09-01T10:00:00Z");
    const nuevaMuerta = fila("incomplete_expired", "price_team_m", "2026-12-01T10:00:00Z");
    expect(suscripcionQueManda([nuevaMuerta, viejaViva])).toBe(viejaViva);
  });

  it("sin ninguna viva, la más reciente: la compra en curso antes que la cancelada", () => {
    const enCurso = fila("incomplete", "price_team_m", "2026-12-10T10:00:00Z");
    expect(suscripcionQueManda([PRO_VIEJA_CANCELADA, enCurso])).toBe(enCurso);
    expect(suscripcionQueManda([enCurso, PRO_VIEJA_CANCELADA])).toBe(enCurso);
  });

  it("con varias vivas, la más reciente", () => {
    const otra = fila("trialing", "price_pro_m", "2026-12-05T10:00:00Z");
    expect(suscripcionQueManda([TEAM_VIVA, otra])).toBe(otra);
  });

  it("sin filas, ninguna", () => {
    expect(suscripcionQueManda([])).toBeNull();
  });
});

describe("getOrgContext con una Pro cancelada y una Team viva", () => {
  const ORG = "99999999-9999-4999-8999-999999999999";
  const USUARIO = "11111111-1111-4111-8111-111111111111";
  /** Doble mínimo de supabase-js: devuelve las filas en el orden dado e ignora `order`, como lo haría una base sin él. */
  function doble(suscripciones: Record<string, unknown>[]) {
    const consulta = (tabla: string) => {
      const filas: Record<string, unknown>[] =
        tabla === "org_members"
          ? [{ role: "owner", organizations: { name: "Acme", plan: "pro" } }]
          : tabla === "subscriptions"
            ? suscripciones
            : [];
      const q: Record<string, unknown> = {
        select: () => q,
        order: () => q,
        limit: () => q,
        eq: () => q,
        maybeSingle: async () => ({ data: filas[0] ?? null, error: null }),
        then: (res: (v: { data: unknown; error: null }) => unknown) => res({ data: filas, error: null }),
      };
      return q;
    };
    return { schema: () => ({ from: consulta }), from: consulta } as never;
  }

  it.each([
    ["la cancelada primero", [PRO_VIEJA_CANCELADA, TEAM_VIVA]],
    ["la viva primero", [TEAM_VIVA, PRO_VIEJA_CANCELADA]],
  ])("%s: el panel lee la Team viva y la barra dice Team", async (_, filas) => {
    const c = await getOrgContext(doble(filas), ORG, USUARIO);
    expect(c.subscription).toMatchObject({ status: "active", priceId: "price_team_m" });
    expect(planDeLaBarra(c, PRECIOS)).toBe("team");
    expect(guiaDelTour({ conSesion: true, orgFallo: false, ctx: c }, PRECIOS)).toEqual({ guia: "team", modalidad: "team" });
  });
});
