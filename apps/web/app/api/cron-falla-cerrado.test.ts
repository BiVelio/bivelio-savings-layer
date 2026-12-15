import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

/**
 * LOS CRONS FALLAN CERRADO, Y LO DICEN EN INGLÉS.
 *
 * Sin CRON_SECRET ninguno de los tres toca nada: 501, alerta crítica y un cuerpo
 * que quien mire los logs de Vercel desde fuera pueda leer. Hasta hoy tres rutas
 * contestaban «cron sin configurar» y la cuarta (invariantes) ya lo decía en
 * inglés; aquí se fija el texto común para que no vuelvan a divergir.
 */

const { alertas } = vi.hoisted(() => ({ alertas: [] as { nivel: string; asunto: string; limite?: { clave: string } }[] }));
vi.mock("@/lib/observabilidad/alerta", () => ({
  alertar: async (a: { nivel: string; asunto: string; limite?: { clave: string } }) => {
    alertas.push(a);
  },
}));
// Sin la clave de servicio, `createAdminClient()` lanza (como en un despliegue sin
// SUPABASE_SERVICE_ROLE_KEY). Las rutas de arriba salen antes de llegar aquí.
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => {
    throw new Error("Supabase service role is not configured.");
  },
}));

const RUTAS = [
  ["cierre-extractos", () => import("./cron/cierre-extractos/route")],
  ["retencion", () => import("./cron/retencion/route")],
  ["facturar-extractos", () => import("./cron/facturar-extractos/route")],
] as const;

function peticion(ruta: string, bearer?: string): Request {
  return new Request(`https://savings.bivelio.com/api/cron/${ruta}`, {
    method: "GET",
    headers: bearer ? { authorization: `Bearer ${bearer}` } : {},
  });
}

const ENTORNO = ["CRON_SECRET", "STRIPE_SECRET_KEY", "BVSALA_COBRO_ASIENTOS"] as const;
const previo: Partial<Record<(typeof ENTORNO)[number], string | undefined>> = {};

beforeEach(() => {
  alertas.length = 0;
  for (const k of ENTORNO) {
    previo[k] = process.env[k];
    delete process.env[k];
  }
  // `billingConfigured` se lee al cargar el módulo: cada test importa fresco.
  vi.resetModules();
});
afterEach(() => {
  for (const k of ENTORNO) {
    if (previo[k] === undefined) delete process.env[k];
    else process.env[k] = previo[k];
  }
});

describe("sin CRON_SECRET: 501, en inglés, y una alerta crítica", () => {
  for (const [nombre, cargar] of RUTAS) {
    it(`/api/cron/${nombre}`, async () => {
      const { GET } = await cargar();
      const res = await GET(peticion(nombre));
      expect(res.status).toBe(501);
      expect(await res.json()).toEqual({ error: "Cron isn't configured (CRON_SECRET unset)." });
      expect(alertas).toHaveLength(1);
      expect(alertas[0]!.nivel).toBe("critico");
    });
  }
});

describe("sin CRON_SECRET, la alerta crítica lleva LÍMITE (revisión del 15-12-2026)", () => {
  // El aviso va ANTES de la autenticación: sin límite, cada GET anónimo —el del
  // vigilante de GitHub incluido, cada 6 h— mandaría su correo crítico. Los seis
  // crons, cada uno con su clave.
  const TODOS = [
    ...RUTAS,
    ["dunning", () => import("./cron/dunning/route")],
    ["invariantes", () => import("./cron/invariantes/route")],
    ["cobrar-asientos", () => import("./cron/cobrar-asientos/route")],
  ] as const;
  for (const [nombre, cargar] of TODOS) {
    it(`/api/cron/${nombre}: 501 y \`limite: { clave: "cron-${nombre}:sin-secreto" }\``, async () => {
      const { GET } = await cargar();
      const res = await GET(peticion(nombre));
      expect(res.status).toBe(501);
      expect(alertas).toHaveLength(1);
      expect(alertas[0]).toMatchObject({ nivel: "critico", limite: { clave: `cron-${nombre}:sin-secreto` } });
    });
  }
});

describe("facturar-extractos sin Stripe", () => {
  it("con Bearer válido pero sin STRIPE_SECRET_KEY responde 501 en inglés, no toca nada y AVISA (crítica, con límite)", async () => {
    process.env.CRON_SECRET = "secreto-de-pruebas";
    vi.resetModules();
    const { GET } = await import("./cron/facturar-extractos/route");
    const res = await GET(peticion("facturar-extractos", "secreto-de-pruebas"));
    expect(res.status).toBe(501);
    expect(await res.json()).toEqual({ error: "Stripe isn't configured (STRIPE_SECRET_KEY unset)." });
    // Hasta el 15-12-2026, ninguna alerta: los extractos del mes no se facturaban y nadie se enteraba.
    expect(alertas).toHaveLength(1);
    expect(alertas[0]!.nivel).toBe("critico");
    expect(alertas[0]!.asunto).toContain("facturar-extractos no ha corrido");
    expect(alertas[0]!.limite?.clave).toBeTruthy();
  });
});

describe("LAS SALIDAS 5xx QUE NO AVISABAN (I5, 15-12-2026): cada una, una alerta crítica con límite", () => {
  it("cobrar-asientos en `vivo` sin Stripe: 501 y alerta", async () => {
    process.env.CRON_SECRET = "secreto-de-pruebas";
    process.env.BVSALA_COBRO_ASIENTOS = "vivo";
    vi.resetModules();
    const { GET } = await import("./cron/cobrar-asientos/route");
    const res = await GET(peticion("cobrar-asientos", "secreto-de-pruebas"));
    expect(res.status).toBe(501);
    expect(alertas).toHaveLength(1);
    expect(alertas[0]!.nivel).toBe("critico");
    expect(alertas[0]!.asunto).toContain("cobrar-asientos no ha corrido");
    expect(alertas[0]!.limite?.clave).toBeTruthy();
  });

  const SIN_BASE = [
    ["invariantes", () => import("./cron/invariantes/route")],
    ["dunning", () => import("./cron/dunning/route")],
  ] as const;
  for (const [nombre, cargar] of SIN_BASE) {
    it(`${nombre} sin cliente de la base: 503 y alerta (antes, un 503 mudo)`, async () => {
      process.env.CRON_SECRET = "secreto-de-pruebas";
      vi.resetModules();
      const { GET } = await cargar();
      const res = await GET(peticion(nombre, "secreto-de-pruebas"));
      expect(res.status).toBe(503);
      expect(await res.json()).toEqual({ error: "store unavailable" });
      expect(alertas).toHaveLength(1);
      expect(alertas[0]!.nivel).toBe("critico");
      expect(alertas[0]!.asunto).toContain(`cron ${nombre} no ha corrido`);
      expect(alertas[0]!.limite?.clave).toBe(`cron-${nombre}:base`);
    });
  }
});
