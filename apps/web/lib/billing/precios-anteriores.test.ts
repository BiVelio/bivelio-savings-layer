import { readFileSync } from "node:fs";

import { afterEach, describe, expect, it, vi } from "vitest";

import { planYPeriodoDelPrecio, type PreciosPorPeriodo } from "./cobro-asientos";
import { llevaComision, planDelPrecio } from "./planes";
import { orgsSinComisionPorPlan, tieneHistoriaDeComision } from "./plan-de-la-org";
import {
  PRECIOS_ANTERIORES_DE_SAVINGS,
  PRODUCTOS_ANTERIORES_DE_SAVINGS,
  idsDePreciosAnteriores,
  precioAnterior,
} from "./precios-anteriores";

/**
 * LOS CUATRO CLIENTES DEL CATÁLOGO ANTERIOR NO SE QUEDAN «SIN PLAN».
 *
 * El escenario es el del despliegue de la oferta Black Friday: las variables
 * STRIPE_PRICE_ID_PRO_* y STRIPE_PRICE_ID_TEAM_* pasan a apuntar a los precios
 * de los productos NUEVOS, y STRIPE_PRODUCT_IDS (si se toca) a los productos
 * nuevos. Las suscripciones vivas se quedan en los precios viejos. Cada prueba
 * comprueba uno de los sitios que identifican una suscripción por su precio o
 * su producto: el webhook (atribución y asientos), la exención de comisión del
 * cierre, la facturación y la ingesta, el cron del exceso de asientos y la
 * guardia del checkout (esta, en app/api/checkout-oferta.test.ts).
 */

const PRO_MES = "price_1UcOYr5lUVVCfG5dCXDOXGKS";
const PRO_ANO = "price_1UcOYt5lUVVCfG5dgUbUUMeA";
const TEAM_A = "price_1UcOZX5lUVVCfG5dmqbnMBZF";
const TEAM_B = "price_1UcOZZ5lUVVCfG5dKxh2XQJd";
const COMISION_MES = ["price_1U41Wx5lUVVCfG5dWVP3AVqG", "price_1U2SLD5lUVVCfG5dTrVOZIao"];
const COMISION_ANO = ["price_1U41Wy5lUVVCfG5dkaBZtftf", "price_1U2SNA5lUVVCfG5dpqD5x2AQ"];
const PRODUCTO_MES = "prod_V2XQ3HkuqepJ2O";
const PRODUCTO_ANO = "prod_V2XSsOHaWcyKrZ";

/** Las variables COMO QUEDAN tras el despliegue: todo apunta a lo nuevo. */
const ENTORNO_NUEVO: Record<string, string> = {
  STRIPE_SECRET_KEY: "sk_test_no_se_usa",
  STRIPE_PRICE_ID_MONTHLY: COMISION_MES[0]!,
  STRIPE_PRICE_ID_YEARLY: COMISION_ANO[0]!,
  STRIPE_PRICE_ID_PRO_MONTHLY: "price_pro_nuevo_mes",
  STRIPE_PRICE_ID_PRO_YEARLY: "price_pro_nuevo_ano",
  STRIPE_PRICE_ID_TEAM_MONTHLY: "price_team_nuevo_mes",
  STRIPE_PRICE_ID_TEAM_YEARLY: "price_team_nuevo_ano",
  STRIPE_PRICE_IDS_EXTRA: "",
  STRIPE_PRODUCT_IDS: "prod_pro_nuevo,prod_team_nuevo",
};

async function conEntornoNuevo(extra: Record<string, string> = {}) {
  vi.resetModules();
  for (const [k, v] of Object.entries({ ...ENTORNO_NUEVO, ...extra })) vi.stubEnv(k, v);
  const env = await import("@/lib/stripe/env");
  const atribucion = await import("@/lib/stripe/atribucion");
  return { ...env, ...atribucion };
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("el catálogo anterior, en un único módulo", () => {
  it("lleva los ocho precios y los dos productos que da el dueño, cada uno con su plan", () => {
    expect(idsDePreciosAnteriores("pro").sort()).toEqual([PRO_MES, PRO_ANO].sort());
    expect(idsDePreciosAnteriores("equipo").sort()).toEqual([TEAM_A, TEAM_B].sort());
    expect(idsDePreciosAnteriores("comision").sort()).toEqual([...COMISION_MES, ...COMISION_ANO].sort());
    expect([...PRODUCTOS_ANTERIORES_DE_SAVINGS].sort()).toEqual([PRODUCTO_MES, PRODUCTO_ANO].sort());
  });

  it("sin repetidos y con forma de id de Stripe (ni un secreto: price_ y prod_)", () => {
    const ids = PRECIOS_ANTERIORES_DE_SAVINGS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^price_[A-Za-z0-9]+$/);
    for (const id of PRODUCTOS_ANTERIORES_DE_SAVINGS) expect(id).toMatch(/^prod_[A-Za-z0-9]+$/);
  });

  it("solo hay período donde consta: Pro y la modalidad con comisión; Team, sin él", () => {
    expect(precioAnterior(PRO_MES)?.periodo).toBe("monthly");
    expect(precioAnterior(PRO_ANO)?.periodo).toBe("yearly");
    expect(precioAnterior(TEAM_A)?.periodo).toBeNull();
    expect(precioAnterior(TEAM_B)?.periodo).toBeNull();
    expect(precioAnterior("price_que_no_existe")).toBeNull();
    expect(precioAnterior(null)).toBeNull();
  });
});

describe("con las variables ya en los productos nuevos, el plan de cada suscripción vieja sigue siendo el suyo", () => {
  it("el Pro de 15 € sigue siendo Pro: sin comisión en el cierre, en la facturación ni en la ingesta", async () => {
    const { preciosSinComision } = await conEntornoNuevo();
    const precios = preciosSinComision();
    expect(planDelPrecio(PRO_MES, precios)).toBe("pro");
    expect(planDelPrecio(PRO_ANO, precios)).toBe("pro");
    expect(llevaComision(planDelPrecio(PRO_MES, precios))).toBe(false);
    // La ingesta (metering/usage) y la exención de Medir (cierre) preguntan esto:
    expect(tieneHistoriaDeComision([{ org_id: "o", price_id: PRO_MES }], precios)).toBe(false);
    // Y la exención por plan del cierre y de la facturación:
    expect(orgsSinComisionPorPlan([{ org_id: "o", price_id: PRO_MES, status: "active" }], precios)).toEqual(new Set(["o"]));
    // Los precios nuevos, también, claro.
    expect(planDelPrecio("price_pro_nuevo_mes", precios)).toBe("pro");
    expect(planDelPrecio("price_team_nuevo_ano", precios)).toBe("equipo");
  });

  it("un Team viejo sigue siendo Equipo: el webhook le cuenta los asientos incluidos (subFacts)", async () => {
    const { preciosSinComision } = await conEntornoNuevo();
    expect(planDelPrecio(TEAM_A, preciosSinComision())).toBe("equipo");
    expect(planDelPrecio(TEAM_B, preciosSinComision())).toBe("equipo");
  });

  it("la modalidad antigua de 4 € sigue llevando su comisión, como hoy", async () => {
    const { preciosSinComision } = await conEntornoNuevo();
    for (const id of [...COMISION_MES, ...COMISION_ANO]) {
      expect(planDelPrecio(id, preciosSinComision())).toBe("comision");
      expect(tieneHistoriaDeComision([{ price_id: id }], preciosSinComision())).toBe(true);
    }
  });

  it("sin NINGUNA variable de Pro/Team, los viejos siguen reconocidos (no dependen del entorno)", async () => {
    const { preciosSinComision } = await conEntornoNuevo({
      STRIPE_PRICE_ID_PRO_MONTHLY: "",
      STRIPE_PRICE_ID_PRO_YEARLY: "",
      STRIPE_PRICE_ID_TEAM_MONTHLY: "",
      STRIPE_PRICE_ID_TEAM_YEARLY: "",
    });
    expect([...preciosSinComision().pro].sort()).toEqual([PRO_MES, PRO_ANO].sort());
    expect([...preciosSinComision().equipo].sort()).toEqual([TEAM_A, TEAM_B].sort());
  });
});

describe("el webhook sigue atribuyéndose los eventos del catálogo anterior", () => {
  it("renovación del Pro viejo, con producto conocido y STRIPE_PRODUCT_IDS ya en los nuevos: NUESTRO", async () => {
    const { atribuirPorPrecio } = await conEntornoNuevo();
    expect(atribuirPorPrecio(PRO_MES, PRODUCTO_MES)).toBe("nuestro");
    expect(atribuirPorPrecio(PRO_ANO, PRODUCTO_ANO)).toBe("nuestro");
    expect(atribuirPorPrecio(COMISION_MES[1], PRODUCTO_MES)).toBe("nuestro");
  });

  it("sin producto en el evento, el precio viejo basta", async () => {
    const { atribuirPorPrecio } = await conEntornoNuevo();
    for (const id of [PRO_MES, PRO_ANO, TEAM_A, TEAM_B, ...COMISION_MES, ...COMISION_ANO]) {
      expect(atribuirPorPrecio(id, null), id).toBe("nuestro");
    }
  });

  it("un precio viejo desconocido sobre un producto viejo: nuestro por el producto", async () => {
    const { atribuirPorPrecio } = await conEntornoNuevo();
    expect(atribuirPorPrecio("price_viejo_que_nadie_apunto", PRODUCTO_ANO)).toBe("nuestro");
  });

  it("⛔ un precio NUEVO cuyo producto aún no está en STRIPE_PRODUCT_IDS no se descarta como ajeno", async () => {
    // Si al crear los productos nuevos nadie actualiza STRIPE_PRODUCT_IDS, la
    // regla de antes («el producto manda») descartaba el primer cobro Pro.
    const { atribuirPorPrecio } = await conEntornoNuevo({ STRIPE_PRODUCT_IDS: PRODUCTO_MES });
    expect(atribuirPorPrecio("price_pro_nuevo_mes", "prod_pro_nuevo")).toBe("nuestro");
    expect(atribuirPorPrecio("price_team_nuevo_ano", "prod_team_nuevo")).toBe("nuestro");
  });

  it("⛔ y lo de otro producto de la cuenta sigue siendo ajeno", async () => {
    const { atribuirPorPrecio } = await conEntornoNuevo();
    expect(atribuirPorPrecio("price_de_shield", "prod_shield")).toBe("ajeno");
    expect(atribuirPorPrecio("price_de_shield", null)).toBe("ajeno");
  });

  it("la guardia del checkout reconoce precios y productos viejos además de los del entorno", async () => {
    const { preciosReconocidos, productosReconocidos, preciosPropios } = await conEntornoNuevo();
    expect(preciosReconocidos()).toEqual(expect.arrayContaining([PRO_MES, PRO_ANO, TEAM_A, TEAM_B, ...COMISION_MES, ...COMISION_ANO]));
    expect(preciosReconocidos()).toEqual(expect.arrayContaining(["price_pro_nuevo_mes", "price_team_nuevo_ano"]));
    expect(productosReconocidos()).toEqual(expect.arrayContaining([PRODUCTO_MES, PRODUCTO_ANO, "prod_pro_nuevo", "prod_team_nuevo"]));
    // `preciosPropios` sigue siendo SOLO el entorno: con él mide la atribución si el catálogo está completo.
    expect(preciosPropios()).not.toContain(PRO_MES);
  });
});

describe("el cron del exceso de asientos sigue sabiendo la tarifa del Pro viejo", () => {
  const NUEVOS: PreciosPorPeriodo = {
    pro: { monthly: "price_pro_nuevo_mes", yearly: "price_pro_nuevo_ano" },
    equipo: { monthly: "price_team_nuevo_mes", yearly: "price_team_nuevo_ano" },
    comision: { monthly: COMISION_MES[0]!, yearly: COMISION_ANO[0]! },
  };

  it("Pro viejo mensual y anual: su plan y su período, como cuando era la variable", () => {
    expect(planYPeriodoDelPrecio(PRO_MES, NUEVOS)).toEqual({ plan: "pro", periodoPago: "monthly" });
    expect(planYPeriodoDelPrecio(PRO_ANO, NUEVOS)).toEqual({ plan: "pro", periodoPago: "yearly" });
  });

  it("Team viejo: sin período no se supone tarifa (omitido, como hoy un precio desconocido)", () => {
    expect(planYPeriodoDelPrecio(TEAM_A, NUEVOS)).toBeNull();
  });

  it("⛔ la modalidad con comisión NO se rellena desde aquí: solo cobra exceso por lo que digan las variables", () => {
    expect(planYPeriodoDelPrecio(COMISION_MES[0], NUEVOS)).toEqual({ plan: "comision", periodoPago: "monthly" });
    expect(planYPeriodoDelPrecio(COMISION_MES[1], NUEVOS)).toBeNull();
  });
});

describe("y los sitios que identifican una suscripción usan estas piezas, no una copia", () => {
  const leer = (f: string) => readFileSync(new URL(`../../${f}`, import.meta.url), "utf8");

  it("webhook: los asientos de Equipo con preciosSinComision() y la atribución con atribuirPorPrecio", () => {
    const w = leer("app/api/stripe/webhook/route.ts");
    expect(w).toContain("planDelPrecio(priceId, preciosSinComision())");
    expect(w).toContain("atribuirPorPrecio(item?.price?.id ?? null, producto ?? null)");
  });

  it("checkout: la guardia anti-doble-cobro con preciosReconocidos y productosReconocidos", () => {
    const c = leer("app/api/stripe/checkout/route.ts");
    expect(c).toContain("...preciosReconocidos()");
    expect(c).toContain("new Set(productosReconocidos())");
  });

  it("cierre, facturación, extracto e ingesta: la exención por plan con preciosSinComision()", () => {
    for (const f of [
      "app/api/cron/cierre-extractos/route.ts",
      "app/api/cron/facturar-extractos/route.ts",
      "app/[locale]/dashboard/extracto/page.tsx",
      "app/api/metering/usage/route.ts",
    ]) {
      expect(leer(f), f).toContain("preciosSinComision()");
    }
  });

  it("cron del exceso de asientos: la tarifa con planYPeriodoDelPrecio", () => {
    expect(leer("app/api/cron/cobrar-asientos/route.ts")).toContain("planYPeriodoDelPrecio(sub.price_id, precios)");
  });
});
