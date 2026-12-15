import { describe, expect, it } from "vitest";

import type { OrgContext } from "./data";
import { ambitoDelTour, guiaDelTour } from "./guia-del-tour";

/**
 * QUÉ GUÍA LE TOCA A QUIEN MIRA, de la misma lectura que la píldora de la
 * barra: un plan que no se leyó no es «el gratuito», y Team se reconoce por el
 * precio de su suscripción (el webhook escribe `pro` para los dos).
 */

const PRECIOS = { pro: ["price_pro_m", "price_pro_y"], equipo: ["price_team_m", "price_team_y"] };

function ctx(o: Partial<OrgContext> & { plan?: string; priceId?: string | null; status?: string } = {}): OrgContext {
  const { plan, priceId, status, ...resto } = o;
  return {
    org: plan === undefined ? null : { name: "Org", plan },
    role: "owner",
    seats: null,
    subscription: status || priceId !== undefined ? { status: status ?? "active", currentPeriodEnd: null, pastDueSince: null, priceId } : null,
    license: null,
    medir: "sin-licencia",
    ...resto,
  } as OrgContext;
}

const guia = (c: OrgContext, e: { conSesion?: boolean; orgFallo?: boolean } = {}) =>
  guiaDelTour({ conSesion: e.conSesion ?? true, orgFallo: e.orgFallo ?? false, ctx: c }, PRECIOS);

describe("guiaDelTour", () => {
  it("Pro por su precio", () => {
    expect(guia(ctx({ plan: "pro", priceId: "price_pro_m" }))).toEqual({ guia: "pro", modalidad: "pro" });
    expect(guia(ctx({ plan: "pro", priceId: "price_pro_y" }))).toEqual({ guia: "pro", modalidad: "pro" });
  });

  it("Team por su precio, aunque la organización diga `pro`", () => {
    expect(guia(ctx({ plan: "pro", priceId: "price_team_m" }))).toEqual({ guia: "team", modalidad: "team" });
  });

  it("de pago con un precio que no se reconoce (o sin leerlo): guía de pago sin afirmar cómo se factura", () => {
    expect(guia(ctx({ plan: "pro", priceId: "price_comision_viejo" }))).toEqual({ guia: "pro", modalidad: "otro" });
    expect(guia(ctx({ plan: "pro" }))).toEqual({ guia: "pro", modalidad: "otro" });
    expect(guia(ctx({ plan: "enterprise", priceId: "price_pro_m" }))).toEqual({ guia: "pro", modalidad: "otro" });
  });

  it("Measure, solo con la licencia gratuita", () => {
    expect(guia(ctx({ plan: "free", medir: "solo-medir" }))).toEqual({ guia: "measure", modalidad: null });
  });

  it("sin licencia, o sin organización aún: cómo empezar", () => {
    expect(guia(ctx({ plan: "free", medir: "sin-licencia" }))).toEqual({ guia: "sinPlan", modalidad: null });
    expect(guia(ctx())).toEqual({ guia: "sinPlan", modalidad: null });
  });

  it("lo que no se pudo leer, o un cobro en curso, NO es el gratuito: la base, que no nombra plan", () => {
    expect(guia(ctx({ plan: "pro" }), { orgFallo: true })).toEqual({ guia: "base", modalidad: null });
    expect(guia(ctx({ plan: "free" }), { conSesion: false })).toEqual({ guia: "base", modalidad: null });
    expect(guia(ctx({ plan: "free", status: "incomplete", medir: "solo-medir" }))).toEqual({ guia: "base", modalidad: null });
    expect(guia(ctx({ plan: "free", medir: "de-pago" }))).toEqual({ guia: "base", modalidad: null });
    expect(guia(ctx({ plan: "platino" }))).toEqual({ guia: "base", modalidad: null });
    // ⛔ La organización se resolvió pero su contexto se leyó a medias
    // (`lecturaFallida`, 15-12-2026): ni «sin plan» (la membresía no llegó) ni
    // un plan que quizá no es el suyo.
    expect(guia(ctx({ lecturaFallida: true }))).toEqual({ guia: "base", modalidad: null });
    expect(guia(ctx({ plan: "free", lecturaFallida: true }))).toEqual({ guia: "base", modalidad: null });
  });
});

describe("ambitoDelTour", () => {
  it("un resumen estable y corto, que no contiene el id", () => {
    const id = "6f1c0d2e-1111-4a4a-9b9b-123456789abc";
    const a = ambitoDelTour(id)!;
    expect(a).toMatch(/^[0-9a-f]{16}$/);
    expect(ambitoDelTour(id)).toBe(a);
    expect(ambitoDelTour("otra-persona")).not.toBe(a);
    expect(id).not.toContain(a);
  });
  it("sin sesión, sin ámbito", () => {
    expect(ambitoDelTour(null)).toBeNull();
    expect(ambitoDelTour("")).toBeNull();
  });
});
