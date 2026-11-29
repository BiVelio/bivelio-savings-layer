import { readFileSync } from "node:fs";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator, type AbstractIntlMessages } from "next-intl";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { eleccionDelDestino, type EleccionDeAlta } from "@/app/components/acceso/plan-de-alta";
import type { AvisosDelAlta, OfertaDelAlta } from "@/app/components/acceso/PlanElegidoEnAlta";
import { FIN_DE_LA_OFERTA } from "@/lib/billing/oferta";
import { PRECIOS_DE_LOS_PLANES, type PeriodoDePago } from "@/lib/billing/planes";
import type { TarifasDeLosPlanes } from "@/lib/stripe/pricing";
import { terminosDeLaOferta, terminosDeLosPlanes } from "@/lib/legal/precios-publicados";
import { LIMITES_MEDIR, VERSION_MEDIR_AHORRA } from "@/lib/license/medir-publico";

/**
 * m26 · EL ALTA DICE QUÉ PLAN SE ELIGIÓ Y CUÁNTO CUESTA — EN TRES LÍNEAS.
 *
 * Quien pulsaba «Choose Pro» o «Choose Team» llegaba a /signup sin una palabra
 * sobre su plan, y con una nota que le ofrecía empezar gratis con Measure.
 * Ahora, si el `next` trae el plan (`/<idioma>/dashboard?plan=pro|equipo`), el
 * alta lo nombra con su precio —el MISMO que pinta /pricing, leído de sus
 * Prices de Stripe— y retira la nota de Measure. Sin plan, todo queda igual.
 *
 * Con la oferta Black Friday aquel aviso llegó a siete u ocho líneas y echaba
 * el botón de crear cuenta de la pantalla de un portátil (dueño, 29-11-2026:
 * «la pantalla no se adapta y hay demasiado texto»). Ahora son tres: el plan
 * con el distintivo de las tarjetas, el importe (con la oferta, su duración y
 * el precio de después) y, en pequeño, el plazo, el IVA y las condiciones.
 *
 * Se renderiza la página de verdad, con los mensajes reales de los 12 idiomas,
 * para Pro y Team, mensual y anual, con oferta y sin ella. Las tarifas que
 * devuelve el lector de Stripe son a propósito DISTINTAS de las de respaldo:
 * si alguien escribiera el precio a mano, esto fallaría.
 */

const LOCALES = ["ca", "de", "en", "es", "fr", "id", "it", "nl", "pl", "pt", "tr", "vi"] as const;
const PERIODOS: readonly PeriodoDePago[] = ["monthly", "yearly"];
const mensajesDe = (loc: string) =>
  JSON.parse(readFileSync(new URL(`../../../messages/${loc}.json`, import.meta.url), "utf8")) as AbstractIntlMessages & {
    auth: Record<string, unknown> & { signupPlan: Record<string, string> };
    pricingPage: { plans: Record<string, { name: string }> };
  };

/** Lo que «lee Stripe» en este test: ni 15 € ni 129 €, para que no coincida con el respaldo. */
const TARIFAS: TarifasDeLosPlanes = {
  pro: {
    monthly: { fijaCentimos: 0, asientosIncluidos: 0, asientoCentimos: 1_700, currency: "eur" },
    yearly: { fijaCentimos: 0, asientosIncluidos: 0, asientoCentimos: 17_000, currency: "eur" },
  },
  equipo: {
    monthly: { fijaCentimos: 13_900, asientosIncluidos: 10, asientoCentimos: 1_300, currency: "eur" },
    yearly: { fijaCentimos: 139_000, asientosIncluidos: 10, asientoCentimos: 13_000, currency: "eur" },
  },
};

/** Un instante dentro del plazo de la oferta, y el id de código promocional que la enciende. */
const EN_PLAZO = Date.parse("2026-11-30T09:00:00Z");
const PROMO = "promo_PruebaAlta85";

const estado = vi.hoisted(() => ({
  locale: "en",
  messages: {} as Record<string, unknown>,
  eleccion: null as EleccionDeAlta | null,
  tarifas: null as unknown,
  /** El reloj del NAVEGADOR al montar el aviso (el del servidor es `Date.now()`). */
  ahoraEnElNavegador: 0,
}));
const lanzar = (e: Error) => {
  throw e;
};

/** Un traductor de los mensajes reales, sin el tipado de claves (que con JSON leído en el test no existe). */
type Traductor = (clave: string, valores?: Record<string, string | number>) => string;
const traductor = (locale: string, messages: AbstractIntlMessages, namespace: string): Traductor =>
  createTranslator({ locale, messages, namespace: namespace as never, onError: lanzar }) as unknown as Traductor;

vi.mock("next-intl/server", () => ({
  getTranslations: async (ns: string | { namespace: string }) =>
    createTranslator({
      locale: estado.locale,
      messages: estado.messages as AbstractIntlMessages,
      namespace: (typeof ns === "string" ? ns : ns.namespace) as never,
      onError: lanzar,
    }),
  setRequestLocale: () => {},
}));
vi.mock("@/lib/stripe/pricing", () => ({ tarifasDeLosPlanes: async () => estado.tarifas }));
// Lo que necesita el runtime de Next o un navegador: fuera.
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href }: { children: ReactNode; href?: unknown }) => createElement("a", { href: typeof href === "string" ? href : undefined }, children),
}));
vi.mock("@/app/components/AuthForm", () => ({ default: () => createElement("form") }));
vi.mock("@/app/components/acceso/PanelDeMarca", () => ({ PanelDeMarca: () => null }));
vi.mock("@/app/components/acceso/EnlaceConDestino", () => ({
  EnlaceConDestino: ({ children }: { children: ReactNode }) => createElement("a", null, children),
}));
vi.mock("@/app/components/acceso/AccesoShell", () => ({
  AccesoShell: ({ children }: { children: ReactNode }) => createElement("main", null, children),
}));
// El plan lo lee el navegador al montar (`window.location.search`) y elige la
// oferta con SU reloj; aquí se fijan los dos desde el test y se pintan las
// piezas de verdad.
vi.mock("@/app/components/acceso/PlanElegidoEnAlta", async (original) => {
  const real = await original<typeof import("@/app/components/acceso/PlanElegidoEnAlta")>();
  return {
    ...real,
    PlanElegidoEnAlta: ({ avisos, oferta }: { avisos: AvisosDelAlta; oferta?: OfertaDelAlta | null }) =>
      real.AvisoDelPlan({ eleccion: estado.eleccion, avisos, oferta: real.ofertaQueToca(oferta, estado.ahoraEnElNavegador) }),
    SoloSinPlanElegido: ({ children }: { children: ReactNode }) => real.SinPlan({ eleccion: estado.eleccion, children }),
  };
});

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(EN_PLAZO);
});
afterAll(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

async function pintar(
  locale: string,
  eleccion: EleccionDeAlta | null,
  { oferta = false, tarifas = TARIFAS, ahoraEnElNavegador = EN_PLAZO }: { oferta?: boolean; tarifas?: TarifasDeLosPlanes; ahoraEnElNavegador?: number } = {},
) {
  estado.locale = locale;
  estado.messages = mensajesDe(locale);
  estado.eleccion = eleccion;
  estado.tarifas = tarifas;
  estado.ahoraEnElNavegador = ahoraEnElNavegador;
  vi.stubEnv("STRIPE_PROMO_BLACK_FRIDAY", oferta ? PROMO : "");
  const { default: SignupPage } = await import("./page.js");
  return renderToStaticMarkup(await SignupPage({ params: Promise.resolve({ locale }) }));
}

/** El texto tal como lo escapa React en el HTML. */
const enHtml = (s: string) => renderToStaticMarkup(createElement("span", null, s)).slice("<span>".length, -"</span>".length);

/** Lo que se LEE de un trozo de HTML: sin etiquetas, sin entidades y con los espacios duros de Intl como espacios. */
const legible = (html: string) =>
  html
    .replace(/<[^>]+>/g, "")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/[  ]/g, " ");

/** Las tres líneas del aviso, leídas del HTML de la página (`null` si la línea no está). */
function lineas(html: string) {
  const linea = (clase: string) => {
    const m = new RegExp(`<p class="${clase}">(.*?)</p>`).exec(html);
    return m ? m[1]! : null;
  };
  const nombre = linea("acc-plan-nombre");
  const precio = linea("acc-plan-precio");
  const letra = linea("acc-plan-letra");
  return { nombre, precio, letra, todo: [nombre, precio, letra].filter((l) => l !== null).map((l) => legible(l!)).join(" ") };
}

/** La query que fabrica el enlace «Elegir …» de la portada y de /pricing. */
const consulta = (next: string) => `?${new URLSearchParams({ next })}`;

describe("m26 · el plan que trae el `next` del alta", () => {
  it("lee Pro y Team del destino que fijan la portada y /pricing, en mensual si no dice otra cosa", () => {
    expect(eleccionDelDestino(consulta("/en/dashboard?plan=pro"))).toEqual({ plan: "pro", periodo: "monthly" });
    expect(eleccionDelDestino(consulta("/de/dashboard?plan=equipo"))).toEqual({ plan: "equipo", periodo: "monthly" });
    expect(eleccionDelDestino("?next=/es/dashboard?plan=equipo")).toEqual({ plan: "equipo", periodo: "monthly" });
    expect(eleccionDelDestino(consulta("/en/dashboard/account?plan=pro"))).toEqual({ plan: "pro", periodo: "monthly" });
  });

  it("con `period=yearly` en el destino, el anual; cualquier otro periodo, el mensual", () => {
    expect(eleccionDelDestino(consulta("/en/dashboard?plan=pro&period=yearly"))).toEqual({ plan: "pro", periodo: "yearly" });
    expect(eleccionDelDestino(consulta("/es/dashboard?period=yearly&plan=equipo"))).toEqual({ plan: "equipo", periodo: "yearly" });
    for (const p of ["monthly", "YEARLY", "anual", "", "yearly "]) {
      expect(eleccionDelDestino(consulta(`/en/dashboard?plan=pro&period=${encodeURIComponent(p)}`)), p).toEqual({ plan: "pro", periodo: "monthly" });
    }
  });

  it("sin plan, con un plan que no se vende o con un destino ajeno, no hay plan", () => {
    for (const q of [
      "",
      "?plan=pro",
      consulta("/en/dashboard"),
      consulta("/en/dashboard?period=yearly"),
      consulta("/en/dashboard?plan=comision"),
      consulta("/en/dashboard?plan=enterprise"),
      consulta("/en/dashboard?plan=PRO"),
      consulta("/es/invitacion/abc?plan=pro"),
      consulta("https://evil.example/dashboard?plan=pro"),
      consulta("//evil.example/dashboard?plan=pro"),
      consulta("/\\evil.example/dashboard?plan=pro"),
    ]) {
      expect(eleccionDelDestino(q), q).toBeNull();
    }
  });
});

describe("el aviso, tal como lo lee quien llega desde las tarjetas (tarifas de siempre)", () => {
  const RESPALDO: TarifasDeLosPlanes = PRECIOS_DE_LOS_PLANES;

  it("es · con la oferta: Pro y Team, mensual y anual", async () => {
    const pro = lineas(await pintar("es", { plan: "pro", periodo: "monthly" }, { oferta: true, tarifas: RESPALDO }));
    expect(legible(pro.nombre!)).toBe("Has elegido Pro Black Friday · −85 %");
    expect(pro.nombre).toContain('class="ui-bdgc bf-distintivo"');
    expect(legible(pro.precio!)).toBe("2,25 € / asiento / mes · 6 meses, después 15 €");
    expect(legible(pro.letra!)).toBe("Hasta el 31 dic, 23:59 (Madrid) · sin IVA · Condiciones");
    expect(pro.letra).toContain('<a href="/pricing#oferta">Condiciones</a>');

    const team = lineas(await pintar("es", { plan: "equipo", periodo: "monthly" }, { oferta: true, tarifas: RESPALDO }));
    expect(legible(team.nombre!)).toBe("Has elegido Team Black Friday · −85 %");
    expect(legible(team.precio!)).toBe("19,35 € / mes con 10 asientos · 6 meses, después 129 €");

    const proAnual = lineas(await pintar("es", { plan: "pro", periodo: "yearly" }, { oferta: true, tarifas: RESPALDO }));
    expect(legible(proAnual.precio!)).toBe("22,50 € / asiento / año · el primer año, después 150 €");
    const teamAnual = lineas(await pintar("es", { plan: "equipo", periodo: "yearly" }, { oferta: true, tarifas: RESPALDO }));
    expect(legible(teamAnual.precio!)).toBe("193,50 € / año con 10 asientos · el primer año, después 1290 €");
  });

  it("en · con la oferta: Pro y Team", async () => {
    const pro = lineas(await pintar("en", { plan: "pro", periodo: "monthly" }, { oferta: true, tarifas: RESPALDO }));
    expect(legible(pro.precio!)).toBe("€2.25 / seat / month · 6 months, then €15");
    expect(legible(pro.letra!)).toBe("Until Dec 31, 11:59 PM (Madrid) · excl. VAT · Terms");
    const team = lineas(await pintar("en", { plan: "equipo", periodo: "monthly" }, { oferta: true, tarifas: RESPALDO }));
    expect(legible(team.nombre!)).toBe("You chose Team Black Friday · −85%");
    expect(legible(team.precio!)).toBe("€19.35 / month with 10 seats · 6 months, then €129");
  });

  it("sin la oferta: el plan y su precio, en dos líneas, sin distintivo ni letra pequeña", async () => {
    const pro = lineas(await pintar("es", { plan: "pro", periodo: "monthly" }, { tarifas: RESPALDO }));
    expect(legible(pro.nombre!)).toBe("Has elegido Pro");
    expect(legible(pro.precio!)).toBe("15 € / asiento / mes");
    expect(pro.letra).toBeNull();
    const team = lineas(await pintar("en", { plan: "equipo", periodo: "yearly" }, { tarifas: RESPALDO }));
    expect(legible(team.nombre!)).toBe("You chose Team");
    expect(legible(team.precio!)).toBe("€1,290 / year with 10 seats");
    expect(team.letra).toBeNull();
  });

  it("una página generada con la oferta y abierta pasado el fin vuelve sola al precio normal", async () => {
    const html = await pintar("es", { plan: "pro", periodo: "monthly" }, { oferta: true, tarifas: RESPALDO, ahoraEnElNavegador: FIN_DE_LA_OFERTA });
    const l = lineas(html);
    expect(legible(l.precio!)).toBe("15 € / asiento / mes");
    expect(l.letra).toBeNull();
    expect(html).not.toContain("Black Friday");
  });
});

describe("m26 · /signup con y sin plan elegido, en los 12 idiomas", () => {
  for (const loc of LOCALES) {
    const m = mensajesDe(loc);
    const t = traductor(loc, m, "auth");
    const tc = traductor(loc, m, "pricingPage.cards");
    const planes = terminosDeLosPlanes(loc, TARIFAS);
    const oferta = terminosDeLaOferta(loc, TARIFAS, EN_PLAZO, { STRIPE_PROMO_BLACK_FRIDAY: PROMO })!;
    const nombres = { pro: m.pricingPage.plans.pro!.name, equipo: m.pricingPage.plans.team!.name };
    const seats = planes.equipo.incluidos;
    const medir = t("signupMedir", { seats: LIMITES_MEDIR.asientos, requests: LIMITES_MEDIR.peticionesDiarias.toLocaleString(loc), saves: VERSION_MEDIR_AHORRA });
    const clave = (plan: "pro" | "equipo", periodo: PeriodoDePago) => `signupPlan.${plan === "pro" ? "pro" : "team"}${periodo === "monthly" ? "Monthly" : "Yearly"}`;
    const importe = (de: typeof planes | typeof oferta, plan: "pro" | "equipo", periodo: PeriodoDePago) => de[plan][periodo === "monthly" ? "mensual" : "anual"];
    /** La línea del precio que tiene que salir, con los mismos mensajes y cifras que la página. */
    const precioSin = (plan: "pro" | "equipo", periodo: PeriodoDePago) => t(clave(plan, periodo), { price: importe(planes, plan, periodo), seats });
    const precioCon = (plan: "pro" | "equipo", periodo: PeriodoDePago) =>
      `${t(clave(plan, periodo), { price: importe(oferta, plan, periodo), seats })} · ${
        periodo === "monthly"
          ? t("signupPlan.offerMonthly", { months: oferta.meses, after: importe(planes, plan, periodo) })
          : t("signupPlan.offerYearly", { after: importe(planes, plan, periodo) })
      }`;

    it(`${loc}: sin plan, la página de siempre — con Measure y sin aviso de plan`, async () => {
      const html = await pintar(loc, null, { oferta: true });
      expect(html).toContain(enHtml(medir));
      expect(html).not.toContain("acc-plan-elegido");
      expect(html).not.toContain("Black Friday");
    });

    for (const plan of ["pro", "equipo"] as const) {
      for (const periodo of PERIODOS) {
        const otro = plan === "pro" ? "equipo" : "pro";

        it(`${loc} · ${plan} · ${periodo} · sin oferta: el plan y su precio de Stripe, sin Measure`, async () => {
          const html = await pintar(loc, { plan, periodo });
          const l = lineas(html);
          expect(html).toMatch(/class="auth-msg info acc-plan-elegido" role="status"/);
          expect(l.nombre).toBe(`<span>${enHtml(t("signupPlan.chosen", { plan: nombres[plan] }))}</span>`);
          expect(l.precio).toBe(enHtml(precioSin(plan, periodo)));
          expect(l.precio).toContain(enHtml(importe(planes, plan, periodo)));
          if (plan === "equipo") expect(l.precio).toContain(seats);
          expect(l.letra).toBeNull();
          expect(html).not.toContain("bf-distintivo");
          expect(html).not.toContain(enHtml(t("signupPlan.chosen", { plan: nombres[otro] })));
          expect(html).not.toContain(enHtml(medir));
        });

        it(`${loc} · ${plan} · ${periodo} · con oferta: distintivo, importe rebajado, duración, precio de después y la letra pequeña`, async () => {
          const html = await pintar(loc, { plan, periodo }, { oferta: true });
          const l = lineas(html);
          // Línea 1: el plan y el MISMO distintivo de las tarjetas.
          expect(l.nombre).toContain(enHtml(t("signupPlan.chosen", { plan: nombres[plan] })));
          expect(l.nombre).toContain(`<span class="ui-bdgc__label">${enHtml(tc("offer.badge", { pct: oferta.pct }))}</span>`);
          // Línea 2: con la oferta, cuánto dura y el precio de después.
          expect(l.precio).toBe(enHtml(precioCon(plan, periodo)));
          expect(l.precio).toContain(enHtml(importe(oferta, plan, periodo)));
          expect(l.precio).toContain(enHtml(importe(planes, plan, periodo)));
          // Línea 3: hasta cuándo, con la fecha corta del idioma, y el enlace a las condiciones.
          expect(l.letra).toContain(enHtml(t("signupPlan.offerFine", { until: oferta.fechaCorta })));
          expect(l.letra).toContain(`<a href="/pricing#oferta">${enHtml(t("signupPlan.offerTerms"))}</a>`);
          expect(html).not.toContain(enHtml(medir));
          // COMPACTO: ni el camino del pago, ni la fecha larga con segundos.
          expect(l.todo).not.toMatch(/Stripe/);
          expect(l.todo).not.toContain(legible(oferta.fecha));
          expect(l.todo.length, l.todo).toBeLessThanOrEqual(170);
        });
      }
    }

    it(`${loc}: los textos del aviso llevan sus variables y ninguna cifra escrita a mano`, () => {
      const a = m.auth.signupPlan;
      expect(a.chosen).toContain("{plan}");
      for (const k of ["proMonthly", "proYearly", "teamMonthly", "teamYearly"]) expect(a[k], `${loc} ${k}`).toContain("{price}");
      for (const k of ["teamMonthly", "teamYearly"]) expect(a[k], `${loc} ${k}`).toContain("{seats}");
      expect(a.offerMonthly).toMatch(/\{months, plural,/);
      expect(a.offerMonthly).toContain("{after}");
      expect(a.offerYearly).toContain("{after}");
      expect(a.offerFine).toContain("{until}");
      for (const [k, v] of Object.entries(a)) expect(v, `${loc} signupPlan.${k}`).not.toMatch(/[0-9€$]/);
      // Los textos largos de antes no vuelven.
      for (const k of ["signupPlanPro", "signupPlanTeam", "signupPlanProOffer", "signupPlanTeamOffer"]) expect(m.auth, `${loc} ${k}`).not.toHaveProperty(k);
    });

    it(`${loc}: la entradilla del alta es UNA frase (la cuenta compartida y el open source ya los dicen las notas de abajo)`, () => {
      const entradilla = m.auth.signupSubtitle as string;
      expect(entradilla.trim().split(/[.!?…]\s+/), entradilla).toHaveLength(1);
      expect(entradilla.length, entradilla).toBeLessThanOrEqual(100);
    });
  }

  it("el precio sale de donde lo lee /pricing, no de una cifra en la página", () => {
    const leer = (f: string) => readFileSync(new URL(f, import.meta.url), "utf8");
    const alta = leer("./page.tsx");
    const precios = leer("../pricing/page.tsx");
    const lectura = "terminosDeLosPlanes(locale, await tarifasDeLosPlanes())";
    expect(precios).toContain(lectura);
    expect(alta).toContain(lectura);
    expect(alta).toContain("planes.pro.mensual");
    expect(alta).toContain("planes.pro.anual");
    expect(alta).toContain("planes.equipo.mensual");
    expect(alta).toContain("planes.equipo.anual");
    expect(alta).toContain("planes.equipo.incluidos");
    // La fecha corta y el distintivo, de la oferta y de las tarjetas.
    expect(alta).toContain("oferta.fechaCorta");
    expect(alta).toContain('tp("cards.offer.badge", { pct: oferta.pct })');
    // Como /pricing, se regenera con la caché del precio (una hora).
    expect(alta).toMatch(/export const revalidate = 3600;/);
  });
});
