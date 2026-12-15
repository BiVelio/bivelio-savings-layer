import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MAX_DINERO_POR_PETICION, MAX_LLAMADAS_POR_PETICION, MAX_TOKENS_POR_PETICION } from "@/lib/metering/usage";

/**
 * LO QUE LA BASE NO ADMITE, EN LA PUERTA (APP-02, auditoría del 15-12-2026).
 *
 * La RPC `ingest_usage_batch` (0037) convierte los recuentos con `::bigint`, y
 * `'0.5'::bigint` lanza: una cuenta gratuita mandaba `avoidedLlm: 0.5` y cada
 * petición era un 500 más un correo crítico, sin límite. Y un cliente sin mala
 * intención era peor: ante un 5xx el emisor publicado reencola el lote al
 * frente y lo reintenta para siempre; ante un 400 lo descarta.
 *
 * Aquí la ruta y `alertar` son los de verdad; la base y la red, de mentira. La
 * RPC de mentira hace lo que hace Postgres con esos valores.
 */

const ORG = "99999999-9999-4999-8999-999999999999";
let guardados: Record<string, unknown>[] = [];
let correos: string[] = [];
let errorDeLaRpc: { code: string; message: string } | null = null;

const ENTEROS = [
  "at", "avoidedLlm", "actualLlm", "baselineInputTokens", "actualInputTokens", "eliminatedInputTokens",
  "compressedInputTokens", "baselineOutputTokens", "actualOutputTokens", "providerCachedInputTokens",
];
/** Los `::bigint` de 0037, los CHECK de 0011 por registro y el `numeric(14,6)` del dinero. */
function comoPostgres(r: Record<string, unknown>): { code: string; message: string } | null {
  for (const c of ENTEROS) {
    const v = r[c] as number;
    if (!Number.isInteger(v)) return { code: "22P02", message: `invalid input syntax for type bigint: "${v}"` };
    if (v > 9.2e18) return { code: "22003", message: `value "${v}" is out of range for type bigint` };
  }
  for (const c of ["baselineCost", "actualCost"]) if ((r[c] as number) >= 1e8) return { code: "22003", message: "numeric field overflow" };
  const [evitadas, hechas] = [r["avoidedLlm"] as number, r["actualLlm"] as number];
  if (evitadas > 1 || evitadas + hechas > 2) return { code: "23514", message: 'violates check constraint "usage_daily_calls_add_up"' };
  return null;
}

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (tabla: string) => ({
      select: () => ({
        eq: () =>
          tabla === "service_accounts"
            ? { maybeSingle: async () => ({ data: { org_id: ORG }, error: null }) }
            : Promise.resolve({
                data: tabla === "licenses" ? [{ revoked: false, expires_at: "2099-01-01T00:00:00Z", grace_days: 14 }] : [],
                error: null,
              }),
      }),
      update: () => ({ eq: async () => ({ error: null }) }),
    }),
    rpc: async (_n: string, args: { records: Record<string, unknown>[] }) => {
      const error = errorDeLaRpc ?? args.records.map(comoPostgres).find((e) => e !== null) ?? null;
      if (error) return { data: null, error };
      guardados.push(...args.records);
      return { data: args.records.length, error: null };
    },
  }),
}));
// `after()` de next/server exige el contexto de una petición real; aquí no lo hay.
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: () => {},
}));

import { olvidarLimitesDeAlerta } from "@/lib/observabilidad/alerta";
import { POST } from "./route";

const registro = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  requestId: `req-${Math.random().toString(36).slice(2)}`,
  model: "claude-haiku-4-5",
  cacheResult: "miss",
  at: Date.now(),
  avoidedLlm: 0,
  actualLlm: 1,
  baselineInputTokens: 10,
  actualInputTokens: 10,
  eliminatedInputTokens: 0,
  compressedInputTokens: 0,
  baselineOutputTokens: 5,
  actualOutputTokens: 5,
  providerCachedInputTokens: 0,
  baselineCost: 0.01,
  actualCost: 0.01,
  netSavings: 0,
  basis: "measured",
  ...extra,
});
async function mandar(...registros: Record<string, unknown>[]) {
  const res = await POST(
    new Request("https://savings.bivelio.com/api/metering/usage", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer bvk_test", "x-bvsala-version": "sdk/1.2.9" },
      body: JSON.stringify(registros),
    }),
  );
  return { status: res.status, cuerpo: (await res.json()) as { error?: string } };
}

beforeEach(() => {
  olvidarLimitesDeAlerta();
  guardados = [];
  correos = [];
  errorDeLaRpc = null;
  vi.stubEnv("RESEND_API_KEY", "re_de_mentira");
  vi.stubEnv("BVSALA_ALERT_WEBHOOK", "");
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    correos.push(String(init.body));
    return { ok: true, status: 200 } as Response;
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("⛔ lo que ningún cliente nuestro manda: 400 claro, sin llegar a la base y sin alerta", () => {
  const casos: [string, Record<string, unknown>, RegExp][] = [
    ["avoidedLlm con decimales", { avoidedLlm: 0.5 }, /"avoidedLlm" must be a whole number/],
    ["actualLlm con decimales", { actualLlm: 1.5 }, /"actualLlm" must be a whole number/],
    ["avoidedLlm de 2 (una petición se evita o no)", { avoidedLlm: 2 }, /"avoidedLlm" is out of range/],
    ["llamadas disparatadas", { actualLlm: MAX_LLAMADAS_POR_PETICION + 1 }, /"actualLlm" is out of range/],
    ["tokens por encima de bigint", { baselineInputTokens: 1e30 }, /"baselineInputTokens" is out of range/],
    ["tokens que caben en bigint pero no en un día", { actualOutputTokens: Number.MAX_SAFE_INTEGER }, /"actualOutputTokens" is out of range/],
    ["tokens un punto por encima del máximo", { compressedInputTokens: MAX_TOKENS_POR_PETICION + 1 }, /out of range/],
    ["dinero que no cabe en la columna", { baselineCost: 1e8 }, /"baselineCost" is out of range/],
    ["dinero un punto por encima del máximo", { actualCost: MAX_DINERO_POR_PETICION + 1 }, /"actualCost" is out of range/],
  ];
  for (const [nombre, campos, mensaje] of casos) {
    it(nombre, async () => {
      for (let i = 0; i < 10; i++) {
        const r = await mandar(registro(campos));
        expect(r.status).toBe(400);
        expect(r.cuerpo.error).toMatch(mensaje);
      }
      expect(guardados).toEqual([]);
      expect(correos).toEqual([]);
    });
  }
});

describe("lo que un cliente publicado SÍ puede mandar de buena fe: entra, ajustado a lo que la base guarda", () => {
  it("⛔ tokens con decimales (un tokenizador propio que devuelve text.length / 4): 202, redondeados, y el dinero intacto", async () => {
    const r = await mandar(
      registro({
        baselineInputTokens: 100.5,
        actualInputTokens: 12.25,
        eliminatedInputTokens: 3.75,
        compressedInputTokens: 1e-7,
        baselineOutputTokens: 7.5,
        actualOutputTokens: 6.4,
        providerCachedInputTokens: 2.6,
        baselineCost: 0.0123456789,
      }),
      registro(),
    );
    expect(r.status).toBe(202);
    expect(guardados).toHaveLength(2);
    expect(guardados[0]).toMatchObject({
      baselineInputTokens: 101,
      actualInputTokens: 12,
      eliminatedInputTokens: 4,
      compressedInputTokens: 0,
      baselineOutputTokens: 8,
      actualOutputTokens: 6,
      providerCachedInputTokens: 3,
      baselineCost: 0.0123456789,
    });
    expect(correos).toEqual([]);
  });

  it("⛔ `at` con fracción de milisegundo (un reloj propio con performance.now()): 202, truncado al milisegundo", async () => {
    const at = Date.now();
    expect((await mandar(registro({ at: at + 0.25 }))).status).toBe(202);
    expect(guardados[0]!["at"]).toBe(at);
  });

  it("⛔ 3 o 4 llamadas en una petición (sondeo + cascada + reparación): 202, guardadas como 2, el máximo que el CHECK de 0011 admite siempre", async () => {
    expect((await mandar(registro({ actualLlm: 4 }))).status).toBe(202);
    expect(guardados[0]!["actualLlm"]).toBe(2);
    expect((await mandar(registro({ avoidedLlm: 1, actualLlm: 2 }))).status).toBe(202);
    expect(guardados[1]).toMatchObject({ avoidedLlm: 1, actualLlm: 1 });
  });

  it("los máximos, justos, entran; y lo normal no se toca", async () => {
    const justo = registro({ baselineInputTokens: MAX_TOKENS_POR_PETICION, baselineCost: MAX_DINERO_POR_PETICION });
    const normal = registro({ actualLlm: 2 });
    expect((await mandar(justo, normal)).status).toBe(202);
    expect(guardados[0]).toMatchObject({ baselineInputTokens: MAX_TOKENS_POR_PETICION, baselineCost: MAX_DINERO_POR_PETICION });
    expect(guardados[1]).toMatchObject(normal);
  });
});

describe("si la base falla de verdad, alerta con límite", () => {
  it("⛔ 40 lotes que fallan: 40 respuestas 500 (el cliente reintenta) y UN correo", async () => {
    errorDeLaRpc = { code: "57014", message: "canceling statement due to statement timeout" };
    for (let i = 0; i < 40; i++) expect((await mandar(registro())).status).toBe(500);
    expect(correos).toHaveLength(1);
  });

  it("⛔ un fallo DISTINTO no queda tapado por el anterior", async () => {
    errorDeLaRpc = { code: "22003", message: "numeric field overflow" };
    await mandar(registro());
    errorDeLaRpc = { code: "42883", message: "function does not exist" };
    await mandar(registro());
    expect(correos).toHaveLength(2);
    expect(correos[1]).toContain("function does not exist");
  });
});
