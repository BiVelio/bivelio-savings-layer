import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * LA RUTA MANUAL DE REVOCACIÓN ANOTA LA ORGANIZACIÓN (16-12-2026), con el
 * `lib/license/issue.ts` DE VERDAD (no un doble) y solo la base falsa.
 *
 * La ruta solo recibe el jti: busca `licenses.org_id` antes de revocar y la pasa
 * a `revokeLicense`. Esa búsqueda no puede impedir ni retrasar la revocación: si
 * falla, lanza o no vuelve, la revocación se hace igual con `org_id` nulo. Y el
 * ledger sigue siendo lo PRIMERO que se escribe.
 */

const ORG = "22222222-2222-4222-8222-222222222222";
const JTI = "11111111-1111-4111-8111-111111111111";

/** Lo que pasa en la base, en orden. */
const pasos: string[] = [];
const ledger: Record<string, unknown>[] = [];
let leerOrg: () => Promise<{ data: unknown; error: unknown }> = async () => ({ data: { org_id: ORG }, error: null });
let respuestaLedger: (fila: Record<string, unknown>) => { error: unknown } = () => ({ error: null });

const baseFalsa = {
  from: (tabla: string) => {
    if (tabla === "revocations") {
      return {
        upsert: async (fila: Record<string, unknown>, opciones: unknown) => {
          pasos.push(`ledger:${"org_id" in fila ? String(fila.org_id) : "sin-org"}`);
          ledger.push({ ...fila, opciones });
          return respuestaLedger(fila);
        },
      };
    }
    if (tabla === "licenses") {
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: () => {
              pasos.push("leer-org");
              return leerOrg();
            },
          }),
        }),
        update: (cambio: Record<string, unknown>) => ({
          eq: async (_c: string, id: string) => {
            pasos.push(`fila:${id}:revoked=${String(cambio.revoked)}`);
            return { error: null };
          },
        }),
      };
    }
    throw new Error(`tabla inesperada: ${tabla}`);
  },
};
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => baseFalsa }));

const peticion = (cuerpo: unknown) =>
  new Request("https://savings.bivelio.com/api/license/revoke", {
    method: "POST",
    body: JSON.stringify(cuerpo),
    headers: { authorization: "Bearer token-admin-de-test", "content-type": "application/json" },
  });

const IDEMPOTENTE = { onConflict: "jti", ignoreDuplicates: true };

describe("POST /api/license/revoke — la fila del ledger lleva la organización de la licencia", () => {
  beforeEach(() => {
    process.env.LICENSE_ADMIN_TOKEN = "token-admin-de-test";
    pasos.length = 0;
    ledger.length = 0;
    leerOrg = async () => ({ data: { org_id: ORG }, error: null });
    respuestaLedger = () => ({ error: null });
  });
  afterEach(() => {
    delete process.env.LICENSE_ADMIN_TOKEN;
    vi.useRealTimers();
  });

  it("busca la org por el jti y la escribe en el ledger; ledger ANTES que la fila", async () => {
    const { POST } = await import("./license/revoke/route.js");
    const res = await POST(peticion({ jti: JTI, reason: "chargeback" }));
    expect(res.status).toBe(200);
    expect(ledger).toEqual([{ jti: JTI, reason: "chargeback", org_id: ORG, opciones: IDEMPOTENTE }]);
    expect(pasos).toEqual(["leer-org", `ledger:${ORG}`, `fila:${JTI}:revoked=true`]);
  });

  it("⛔ la lectura de la org devuelve ERROR: revoca igual, con org_id nulo", async () => {
    leerOrg = async () => ({ data: null, error: { code: "08006", message: "connection failure" } });
    const { POST } = await import("./license/revoke/route.js");
    const res = await POST(peticion({ jti: JTI }));
    expect(res.status).toBe(200);
    expect(ledger).toEqual([{ jti: JTI, reason: "admin revoke", opciones: IDEMPOTENTE }]);
    expect(pasos).toEqual(["leer-org", "ledger:sin-org", `fila:${JTI}:revoked=true`]);
  });

  it("⛔ la lectura de la org LANZA: revoca igual, con org_id nulo (no es un 500)", async () => {
    leerOrg = async () => {
      throw new Error("fetch failed");
    };
    const { POST } = await import("./license/revoke/route.js");
    const res = await POST(peticion({ jti: JTI }));
    expect(res.status).toBe(200);
    expect(pasos).toEqual(["leer-org", "ledger:sin-org", `fila:${JTI}:revoked=true`]);
  });

  it("⛔ la lectura de la org NO VUELVE: al agotar el plazo revoca igual, con org_id nulo", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    leerOrg = () => new Promise(() => {});
    const { ESPERA_ORG_DE_LA_LICENCIA_MS } = await import("@/lib/license/issue");
    const { POST } = await import("./license/revoke/route.js");
    const respuesta = POST(peticion({ jti: JTI }));
    await vi.advanceTimersByTimeAsync(ESPERA_ORG_DE_LA_LICENCIA_MS);
    const res = await respuesta;
    expect(res.status).toBe(200);
    expect(pasos).toEqual(["leer-org", "ledger:sin-org", `fila:${JTI}:revoked=true`]);
  });

  it("⛔ la base rechaza la org en el ledger (FK): se anota sin ella y la revocación sigue", async () => {
    respuestaLedger = (fila) => (fila.org_id ? { error: { code: "23503", message: "fk" } } : { error: null });
    const { POST } = await import("./license/revoke/route.js");
    const res = await POST(peticion({ jti: JTI }));
    expect(res.status).toBe(200);
    expect(pasos).toEqual(["leer-org", `ledger:${ORG}`, "ledger:sin-org", `fila:${JTI}:revoked=true`]);
  });

  it("⛔ el ledger cae del todo: 500 y la fila NO se marca (fail-closed, como siempre)", async () => {
    respuestaLedger = () => ({ error: { code: "08006", message: "connection failure" } });
    const { POST } = await import("./license/revoke/route.js");
    const res = await POST(peticion({ jti: JTI }));
    expect(res.status).toBe(500);
    expect(pasos.some((p) => p.startsWith("fila:"))).toBe(false);
  });
});
