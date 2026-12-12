import { readFileSync } from "node:fs";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { idsDePreciosAnteriores } from "./precios-anteriores";

/**
 * A2-20 · EL PORTAL DE STRIPE OFRECE LOS PLANES EN VENTA, NO EL CERRADO.
 *
 * `scripts/provision-portal.mjs` (lo ejecuta el dueño, nunca un agente) solo
 * listaba los dos precios del plan con comisión, cerrado a clientes nuevos, con
 * mínimo 1. Un cliente Pro o Team no podía cambiar de asientos en el portal (su
 * precio no estaba en la lista) y el portal podía ofrecer el plan cerrado.
 *
 * Se ejecuta el script DE VERDAD contra un Stripe falso y se mira qué
 * configuración crearía. Ninguna llamada sale de la máquina.
 */

const creadas: Record<string, unknown>[] = [];
const actualizadas: Record<string, unknown>[] = [];
let hecho: () => void = () => {};
/** El script aprovisiona TRES configuraciones: la de siempre, la de la oferta y la del año gratis (startups). */
const CONFIGURACIONES = 3;
const archivados = new Set<string>();
const contar = () => {
  if (creadas.length + actualizadas.length >= CONFIGURACIONES) hecho();
};

/** Pro y Team cuelgan del MISMO producto que el precio de siempre (provision-planes.mjs). */
const PRODUCTO_DE: Record<string, string> = {
  price_pro_mes: "prod_bvsala",
  price_pro_anio: "prod_bvsala",
  price_team_mes: "prod_bvsala",
  price_team_anio: "prod_bvsala",
  price_legado_mes: "prod_bvsala",
  price_legado_anio: "prod_bvsala_anual",
  // El Pro ANTERIOR de Savings (lib/billing/precios-anteriores.ts), en sus productos viejos.
  price_1UcOYr5lUVVCfG5dCXDOXGKS: "prod_V2XQ3HkuqepJ2O",
  price_1UcOYt5lUVVCfG5dgUbUUMeA: "prod_V2XSsOHaWcyKrZ",
};

vi.mock("stripe", () => ({
  default: class StripeFalso {
    prices = {
      retrieve: async (id: string) => {
        if (!PRODUCTO_DE[id]) throw new Error(`precio desconocido ${id}`);
        return { id, product: PRODUCTO_DE[id], active: !archivados.has(id) };
      },
    };
    billingPortal = {
      configurations: {
        list: async () => ({ data: [] }),
        create: async (c: Record<string, unknown>) => {
          creadas.push(c);
          contar();
          return { id: `bpc_falsa_${creadas.length}` };
        },
        update: async (_id: string, c: Record<string, unknown>) => {
          actualizadas.push(c);
          contar();
          return { id: "bpc_falsa" };
        },
      },
    };
  },
}));

const ENTORNO: Record<string, string> = {
  STRIPE_SECRET_KEY: "sk_test_falsa",
  STRIPE_PRICE_ID_PRO_MONTHLY: "price_pro_mes",
  STRIPE_PRICE_ID_PRO_YEARLY: "price_pro_anio",
  STRIPE_PRICE_ID_TEAM_MONTHLY: "price_team_mes",
  STRIPE_PRICE_ID_TEAM_YEARLY: "price_team_anio",
  // El plan cerrado sigue configurado en la web: el script NO debe ofrecerlo.
  STRIPE_PRICE_ID_MONTHLY: "price_legado_mes",
  STRIPE_PRICE_ID_YEARLY: "price_legado_anio",
};

async function ejecutar(entorno: Record<string, string>) {
  for (const [k, v] of Object.entries(entorno)) vi.stubEnv(k, v);
  const terminado = new Promise<void>((ok) => (hecho = ok));
  await import("../../scripts/provision-portal.mjs");
  await terminado;
}

beforeEach(() => {
  creadas.length = 0;
  actualizadas.length = 0;
  archivados.clear();
  vi.resetModules();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

type Producto = { product: string; prices: string[]; adjustable_quantity: { enabled: boolean; minimum: number; maximum: number } };
const productosDe = (c: Record<string, unknown>) =>
  (c.features as { subscription_update: { products: Producto[] } }).subscription_update.products;

describe("A2-20 · provision-portal.mjs ofrece Pro y Team y deja fuera el plan cerrado", () => {
  it("⛔ el portal lista los cuatro precios en venta y los Pro anteriores, y ninguno del plan cerrado", async () => {
    await ejecutar(ENTORNO);
    expect(creadas).toHaveLength(3);
    const productos = productosDe(creadas[0]!);
    const precios = productos.flatMap((p) => p.prices).sort();
    expect(precios).toEqual(
      ["price_1UcOYr5lUVVCfG5dCXDOXGKS", "price_1UcOYt5lUVVCfG5dgUbUUMeA", "price_pro_anio", "price_pro_mes", "price_team_anio", "price_team_mes"].sort(),
    );
    expect(precios).not.toContain("price_legado_mes");
    expect(precios).not.toContain("price_legado_anio");
    // Agrupados por producto (Stripe exige un producto por entrada): el de
    // siempre y los dos viejos del Pro anterior.
    expect(productos.map((p) => p.product).sort()).toEqual(["prod_V2XQ3HkuqepJ2O", "prod_V2XSsOHaWcyKrZ", "prod_bvsala"].sort());
  });

  it("⛔ el cliente Pro anterior de 15 € sigue pudiendo cambiar asientos: su precio está en la lista mientras siga activo", async () => {
    await ejecutar(ENTORNO);
    // Las dos que dejan cambiar la suscripción (la de startups no lleva productos).
    for (const conf of creadas.slice(0, 2)) {
      const viejo = productosDe(conf).find((p) => p.product === "prod_V2XQ3HkuqepJ2O");
      expect(viejo?.prices).toEqual(["price_1UcOYr5lUVVCfG5dCXDOXGKS"]);
    }
  });

  it("un precio Pro anterior ya ARCHIVADO se salta (y el script no falla)", async () => {
    archivados.add("price_1UcOYt5lUVVCfG5dgUbUUMeA");
    await ejecutar(ENTORNO);
    const precios = productosDe(creadas[0]!).flatMap((p) => p.prices);
    expect(precios).toContain("price_1UcOYr5lUVVCfG5dCXDOXGKS");
    expect(precios).not.toContain("price_1UcOYt5lUVVCfG5dgUbUUMeA");
  });

  it("⛔ la configuración de la OFERTA solo deja cambiar asientos: ni mensual <-> anual ni de plan", async () => {
    await ejecutar(ENTORNO);
    const marcas = creadas.map((c) => (c.metadata as Record<string, string>).bvsala_portal);
    expect(marcas).toEqual(["v1", "v1-oferta", "v1-startups"]);
    const su = (c: Record<string, unknown>) =>
      (c.features as { subscription_update: { default_allowed_updates: string[]; proration_behavior: string; products: Producto[] } }).subscription_update;
    expect(su(creadas[1]!).default_allowed_updates).toEqual(["quantity"]);
    // Los mismos productos y el mismo cobro en el acto que la de siempre.
    expect(su(creadas[1]!).products).toEqual(su(creadas[0]!).products);
    expect(su(creadas[1]!).proration_behavior).toBe("always_invoice");
  });

  it("⛔ la configuración del AÑO GRATIS (startups) no deja cambiar nada de la suscripción: ni asientos ni precio", async () => {
    await ejecutar(ENTORNO);
    const startups = creadas[2]!;
    expect((startups.metadata as Record<string, string>).bvsala_portal).toBe("v1-startups");
    const f = startups.features as Record<string, Record<string, unknown>>;
    // Desactivada EXPLÍCITAMENTE: al actualizar una configuración existente, lo
    // que no se manda se queda como estaba.
    expect(f.subscription_update).toEqual({ enabled: false });
    // Lo que sí hace falta durante el año: añadir la tarjeta para seguir, las
    // facturas, los datos y cancelar al final del periodo (el de la prueba).
    expect(f.payment_method_update).toEqual({ enabled: true });
    expect(f.invoice_history).toEqual({ enabled: true });
    expect(f.customer_update!.enabled).toBe(true);
    expect(f.subscription_cancel!.enabled).toBe(true);
    expect(f.subscription_cancel!.mode).toBe("at_period_end");
    // Las otras dos no cambian.
    const su = (c: Record<string, unknown>) => (c.features as { subscription_update: { enabled: boolean; default_allowed_updates: string[] } }).subscription_update;
    expect(su(creadas[0]!).default_allowed_updates).toEqual(["quantity", "price"]);
    expect(su(creadas[1]!).default_allowed_updates).toEqual(["quantity"]);
  });

  it("imprime las TRES variables para Vercel, la de startups incluida (los ids no son secretos)", async () => {
    const lineas: string[] = [];
    (console.log as unknown as { mockImplementation: (fn: (...a: unknown[]) => void) => void }).mockImplementation((...a: unknown[]) => {
      lineas.push(a.map(String).join(" "));
    });
    await ejecutar(ENTORNO);
    // `ejecutar` vuelve al crear la tercera; lo impreso llega justo después.
    await vi.waitFor(() => expect(lineas.join("\n")).toContain("STRIPE_PORTAL_CONFIGURATION_ID_STARTUPS="));
    const salida = lineas.join("\n");
    expect(salida).toContain("STRIPE_PORTAL_CONFIGURATION_ID=bpc_falsa_1");
    expect(salida).toContain("STRIPE_PORTAL_CONFIGURATION_ID_OFERTA=bpc_falsa_2");
    expect(salida).toContain("STRIPE_PORTAL_CONFIGURATION_ID_STARTUPS=bpc_falsa_3");
  });

  it("los Pro anteriores del script son exactamente los de lib/billing/precios-anteriores.ts", () => {
    const fuente = readFileSync(new URL("../../scripts/provision-portal.mjs", import.meta.url), "utf8");
    const lista = /const PRECIOS_PRO_ANTERIORES = \[([^\]]*)\]/.exec(fuente)?.[1] ?? "";
    const ids = [...lista.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    expect(ids.sort()).toEqual(idsDePreciosAnteriores("pro").sort());
  });

  it("se pueden cambiar asientos (el mínimo del portal es por producto: el suelo de Team lo pone el webhook)", async () => {
    await ejecutar(ENTORNO);
    for (const p of productosDe(creadas[0]!)) {
      expect(p.adjustable_quantity).toEqual({ enabled: true, minimum: 1, maximum: 500 });
    }
    const su = (creadas[0]!.features as { subscription_update: { enabled: boolean; default_allowed_updates: string[] } }).subscription_update;
    expect(su.enabled).toBe(true);
    expect(su.default_allowed_updates).toEqual(["quantity", "price"]);
  });

  it("sin los cuatro precios de Pro y Team no configura nada", async () => {
    const salir = vi.spyOn(process, "exit").mockImplementation(((codigo?: number) => {
      hecho();
      throw new Error(`exit ${codigo}`);
    }) as never);
    const { STRIPE_PRICE_ID_TEAM_YEARLY: _fuera, ...incompleto } = ENTORNO;
    vi.stubEnv("STRIPE_PRICE_ID_TEAM_YEARLY", "");
    await expect(ejecutar(incompleto)).rejects.toThrow("exit 1");
    expect(salir).toHaveBeenCalledWith(1);
    expect(creadas).toHaveLength(0);
    expect(actualizadas).toHaveLength(0);
  });
});
