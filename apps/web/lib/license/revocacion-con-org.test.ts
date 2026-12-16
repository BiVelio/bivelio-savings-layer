import { afterEach, describe, expect, it, vi } from "vitest";

import type { AdminClient } from "@/lib/supabase/admin";

/**
 * LA FILA DEL LEDGER LLEVA LA ORGANIZACIÓN (16-12-2026).
 *
 * En la prueba de producción todas las filas de `bvsala.revocations` tenían
 * `org_id` NULL: `revokeLicense` escribía solo `{ jti, reason }`. Ahora recibe
 * la org de la licencia y la escribe. Lo que NO puede cambiar:
 *   1. el ledger se escribe PRIMERO y falla cerrado (si lanza, la fila de
 *      `licenses` sigue `revoked = false` y el reintento la vuelve a elegir);
 *   2. es idempotente por jti (`onConflict: "jti"`, `ignoreDuplicates`);
 *   3. no saber la org NUNCA impide ni retrasa la revocación: una revocación
 *      sin org es aceptable, una que falta no.
 */

vi.mock("./sign", () => ({ loadPrivateKey: () => "k", signCompact: () => "t" }));

const ORG = "22222222-2222-4222-8222-222222222222";
const JTI = "11111111-1111-4111-8111-111111111111";

type Upsert = { fila: Record<string, unknown>; opciones: unknown };

/**
 * Un admin doble que apunta TODO en orden (`pasos`): cada upsert al ledger, cada
 * update de `licenses` y cada lectura de `licenses`. `ledger` decide la respuesta
 * de cada upsert según la fila que llega.
 */
function adminDoble(
  opciones: {
    ledger?: (fila: Record<string, unknown>) => { error: unknown };
    filas?: { id: string; plan: string; subscription_id?: string | null }[];
  } = {},
) {
  const pasos: string[] = [];
  const upserts: Upsert[] = [];
  const admin = {
    from: (tabla: string) => {
      if (tabla === "revocations") {
        return {
          upsert: async (fila: Record<string, unknown>, o: unknown) => {
            pasos.push(`ledger:${String(fila.jti)}:${"org_id" in fila ? String(fila.org_id) : "sin-org"}`);
            upserts.push({ fila, opciones: o });
            return opciones.ledger?.(fila) ?? { error: null };
          },
        };
      }
      if (tabla === "licenses") {
        return {
          select: () => ({ eq: () => ({ eq: async () => ({ data: opciones.filas ?? [], error: null }) }) }),
          update: () => ({
            eq: async (_c: string, id: string) => {
              pasos.push(`fila:${id}`);
              return { error: null };
            },
          }),
        };
      }
      throw new Error(`tabla inesperada: ${tabla}`);
    },
  } as unknown as AdminClient;
  return { admin, pasos, upserts };
}

const IDEMPOTENTE = { onConflict: "jti", ignoreDuplicates: true };

describe("revokeLicense — la fila del ledger lleva la organización", () => {
  it("escribe { jti, reason, org_id } en el ledger, idempotente por jti, y DESPUÉS marca la fila", async () => {
    const d = adminDoble();
    const { revokeLicense } = await import("./issue");
    await expect(revokeLicense(d.admin, JTI, "fraude", ORG)).resolves.toBeUndefined();
    expect(d.upserts).toEqual([{ fila: { jti: JTI, reason: "fraude", org_id: ORG }, opciones: IDEMPOTENTE }]);
    expect(d.pasos).toEqual([`ledger:${JTI}:${ORG}`, `fila:${JTI}`]);
  });

  it("sin org (null) revoca igual: una sola escritura, org_id nulo, y ninguna lectura de más", async () => {
    const d = adminDoble();
    const { revokeLicense } = await import("./issue");
    await expect(revokeLicense(d.admin, JTI, "admin revoke", null)).resolves.toBeUndefined();
    expect(d.upserts).toEqual([{ fila: { jti: JTI, reason: "admin revoke" }, opciones: IDEMPOTENTE }]);
    expect(d.pasos).toEqual([`ledger:${JTI}:sin-org`, `fila:${JTI}`]);
  });

  it("⛔ la base no acepta la org (FK 23503: la org ya no existe): se anota SIN org y la revocación sigue", async () => {
    const d = adminDoble({
      ledger: (fila) => (fila.org_id ? { error: { code: "23503", message: "violates foreign key constraint" } } : { error: null }),
    });
    const { revokeLicense } = await import("./issue");
    await expect(revokeLicense(d.admin, JTI, "subscription canceled", ORG)).resolves.toBeUndefined();
    expect(d.pasos).toEqual([`ledger:${JTI}:${ORG}`, `ledger:${JTI}:sin-org`, `fila:${JTI}`]);
    // Los dos intentos, idempotentes por jti: el segundo no pisa una fila que ya estuviera.
    expect(d.upserts.map((u) => u.opciones)).toEqual([IDEMPOTENTE, IDEMPOTENTE]);
  });

  it("⛔ el ledger falla también sin org: LANZA y no toca la fila (fail-closed, como siempre)", async () => {
    const d = adminDoble({ ledger: () => ({ error: { code: "08006", message: "connection failure" } }) });
    const { revokeLicense } = await import("./issue");
    await expect(revokeLicense(d.admin, JTI, "fraude", ORG)).rejects.toMatchObject({ code: "08006" });
    expect(d.pasos).toEqual([`ledger:${JTI}:${ORG}`, `ledger:${JTI}:sin-org`]);
  });

  it("⛔ con org null y el ledger caído: lanza sin un segundo intento (no hay nada que quitar)", async () => {
    const d = adminDoble({ ledger: () => ({ error: { code: "08006", message: "connection failure" } }) });
    const { revokeLicense } = await import("./issue");
    await expect(revokeLicense(d.admin, JTI, "fraude", null)).rejects.toMatchObject({ code: "08006" });
    expect(d.pasos).toEqual([`ledger:${JTI}:sin-org`]);
  });

  it("re-revocar el mismo jti es inocuo: las dos escrituras van con ignoreDuplicates", async () => {
    const d = adminDoble();
    const { revokeLicense } = await import("./issue");
    await revokeLicense(d.admin, JTI, "fraude", ORG);
    await revokeLicense(d.admin, JTI, "fraude", ORG);
    expect(d.upserts.map((u) => u.opciones)).toEqual([IDEMPOTENTE, IDEMPOTENTE]);
  });
});

describe("revokeAllLicenses — cada fila del ledger lleva la org", () => {
  it("todas las licencias revocadas se anotan con el orgId (ledger antes que la fila, en cada una)", async () => {
    const d = adminDoble({
      filas: [
        { id: "pago-1", plan: "pro" },
        { id: "pago-0", plan: "pro" },
        { id: "medir", plan: "measure" },
      ],
    });
    const { revokeAllLicenses } = await import("./issue");
    expect(await revokeAllLicenses(d.admin, ORG, "subscription canceled", { conservarMedir: true })).toEqual(["pago-1", "pago-0"]);
    expect(d.upserts.map((u) => u.fila)).toEqual([
      { jti: "pago-1", reason: "subscription canceled", org_id: ORG },
      { jti: "pago-0", reason: "subscription canceled", org_id: ORG },
    ]);
    expect(d.pasos).toEqual([`ledger:pago-1:${ORG}`, "fila:pago-1", `ledger:pago-0:${ORG}`, "fila:pago-0"]);
  });
});

describe("orgIdDeLaLicencia — nunca lanza y tiene plazo", () => {
  /** Un admin cuya lectura `licenses.select("org_id").eq("id", jti).maybeSingle()` hace lo que diga `leer`. */
  function adminDeLectura(leer: () => Promise<{ data: unknown; error: unknown }>) {
    const lecturas: string[] = [];
    const admin = {
      from: (tabla: string) => {
        if (tabla !== "licenses") throw new Error(`tabla inesperada: ${tabla}`);
        return {
          select: (cols: string) => ({
            eq: (c: string, v: string) => ({
              maybeSingle: () => {
                lecturas.push(`${cols}|${c}=${v}`);
                return leer();
              },
            }),
          }),
        };
      },
    } as unknown as AdminClient;
    return { admin, lecturas };
  }

  afterEach(() => {
    vi.useRealTimers();
  });

  it("devuelve licenses.org_id de la fila del jti", async () => {
    const d = adminDeLectura(async () => ({ data: { org_id: ORG }, error: null }));
    const { orgIdDeLaLicencia } = await import("./issue");
    await expect(orgIdDeLaLicencia(d.admin, JTI)).resolves.toBe(ORG);
    expect(d.lecturas).toEqual([`org_id|id=${JTI}`]);
  });

  it("sin fila: null", async () => {
    const d = adminDeLectura(async () => ({ data: null, error: null }));
    const { orgIdDeLaLicencia } = await import("./issue");
    await expect(orgIdDeLaLicencia(d.admin, JTI)).resolves.toBeNull();
  });

  it("la base devuelve error: null, sin lanzar", async () => {
    const d = adminDeLectura(async () => ({ data: null, error: { code: "08006", message: "connection failure" } }));
    const { orgIdDeLaLicencia } = await import("./issue");
    await expect(orgIdDeLaLicencia(d.admin, JTI)).resolves.toBeNull();
  });

  it("la lectura LANZA: null, sin lanzar", async () => {
    const d = adminDeLectura(async () => {
      throw new Error("fetch failed");
    });
    const { orgIdDeLaLicencia } = await import("./issue");
    await expect(orgIdDeLaLicencia(d.admin, JTI)).resolves.toBeNull();
  });

  it("la lectura NO VUELVE: null al agotar el plazo, no se queda esperando", async () => {
    vi.useFakeTimers();
    const d = adminDeLectura(() => new Promise(() => {}));
    const { orgIdDeLaLicencia, ESPERA_ORG_DE_LA_LICENCIA_MS } = await import("./issue");
    const resultado = orgIdDeLaLicencia(d.admin, JTI);
    await vi.advanceTimersByTimeAsync(ESPERA_ORG_DE_LA_LICENCIA_MS);
    await expect(resultado).resolves.toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("si la lectura gana al plazo, el reloj se apaga (no queda un temporizador colgando)", async () => {
    vi.useFakeTimers();
    const d = adminDeLectura(async () => ({ data: { org_id: ORG }, error: null }));
    const { orgIdDeLaLicencia } = await import("./issue");
    await expect(orgIdDeLaLicencia(d.admin, JTI)).resolves.toBe(ORG);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("un jti sin forma de uuid ni se consulta (licenses.id es uuid: no puede tener fila)", async () => {
    const d = adminDeLectura(async () => {
      throw new Error("no debería consultarse");
    });
    const { orgIdDeLaLicencia } = await import("./issue");
    await expect(orgIdDeLaLicencia(d.admin, "no-es-un-uuid")).resolves.toBeNull();
    expect(d.lecturas).toEqual([]);
  });

  it("un org_id que no es texto (fila rara): null", async () => {
    const d = adminDeLectura(async () => ({ data: { org_id: 42 }, error: null }));
    const { orgIdDeLaLicencia } = await import("./issue");
    await expect(orgIdDeLaLicencia(d.admin, JTI)).resolves.toBeNull();
  });
});
