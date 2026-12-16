import { describe, it, expect, vi } from "vitest";

import type { AdminClient } from "@/lib/supabase/admin";

/**
 * revokeLicense escribe el LEDGER primero (de él depende el SDK del cliente) y
 * DESPUÉS marca `licenses.revoked = true`. De esa COLUMNA dependen los dos
 * candados de SERVIDOR (`/api/license/current` y la ingesta de metering), así
 * que su fallo NO puede tragarse: antes devolvía 200 mientras el servidor seguía
 * sirviendo. Ahora reintenta y, si persiste, LANZA (fail-closed).
 */

vi.mock("./sign", () => ({ loadPrivateKey: () => "k", signCompact: () => "t" }));

/** Un admin doble: el upsert del ledger siempre va bien; el update de la fila
 *  falla las primeras `fallosUpdate` veces y luego funciona. */
function adminDoble(fallosUpdate: number) {
  let updates = 0;
  let ledgerUpserts = 0;
  const admin = {
    from: (tabla: string) => {
      if (tabla === "revocations") {
        return { upsert: async () => { ledgerUpserts++; return { error: null }; } };
      }
      if (tabla === "licenses") {
        return {
          update: () => ({
            eq: async () => {
              updates++;
              return { error: updates <= fallosUpdate ? { message: "update falló", code: "XX000" } : null };
            },
          }),
        };
      }
      throw new Error(`tabla inesperada: ${tabla}`);
    },
  } as unknown as AdminClient;
  return { admin, updates: () => updates, ledgerUpserts: () => ledgerUpserts };
}

describe("revokeLicense — la columna revoked no se traga si falla", () => {
  it("caso feliz: ledger + fila, sin lanzar", async () => {
    const d = adminDoble(0);
    const { revokeLicense } = await import("./issue");
    await expect(revokeLicense(d.admin, "jti-1", "fraude", "org-1")).resolves.toBeUndefined();
    expect(d.ledgerUpserts()).toBe(1);
    expect(d.updates()).toBe(1);
  });

  it("se auto-cura si el update falla una vez y luego funciona (no lanza)", async () => {
    const d = adminDoble(1);
    const { revokeLicense } = await import("./issue");
    await expect(revokeLicense(d.admin, "jti-2", "fraude", "org-1")).resolves.toBeUndefined();
    expect(d.updates()).toBe(2); // reintentó
  });

  it("⛔ si el update falla SIEMPRE, LANZA (fail-closed: el servidor no puede quedar sirviendo)", async () => {
    const d = adminDoble(99);
    const { revokeLicense } = await import("./issue");
    await expect(revokeLicense(d.admin, "jti-3", "fraude", "org-1")).rejects.toBeTruthy();
    expect(d.ledgerUpserts()).toBe(1); // el ledger SÍ quedó (el SDK del cliente ya se para)
    expect(d.updates()).toBe(3); // agotó los reintentos
  });

  it("⛔ si el LEDGER falla, lanza antes de tocar la fila", async () => {
    const admin = {
      from: (tabla: string) =>
        tabla === "revocations"
          ? { upsert: async () => ({ error: { message: "ledger caído" } }) }
          : { update: () => ({ eq: async () => { throw new Error("no debería llegar aquí"); } }) },
    } as unknown as AdminClient;
    const { revokeLicense } = await import("./issue");
    await expect(revokeLicense(admin, "jti-4", "fraude", "org-1")).rejects.toBeTruthy();
  });
});

describe("revokeAllLicenses — la cancelación conserva la Medir", () => {
  function adminConFilas(filas: { id: string; plan: string; subscription_id?: string | null }[]) {
    const ledger: string[] = [];
    const admin = {
      from: (tabla: string) => {
        if (tabla === "revocations") {
          return { upsert: async (f: { jti: string }) => { ledger.push(f.jti); return { error: null }; } };
        }
        return {
          select: () => ({ eq: () => ({ eq: async () => ({ data: filas, error: null }) }) }),
          update: () => ({ eq: async () => ({ error: null }) }),
        };
      },
    } as unknown as AdminClient;
    return { admin, ledger };
  }
  const filas = [
    { id: "pago-1", plan: "pro" },
    { id: "pago-0", plan: "pro" },
    { id: "medir", plan: "measure" },
  ];

  it("por defecto revoca TODO (fraude, orden del operador), también la Medir", async () => {
    const { revokeAllLicenses } = await import("./issue");
    const d = adminConFilas(filas);
    expect(await revokeAllLicenses(d.admin, "org", "fraude")).toEqual(["pago-1", "pago-0", "medir"]);
    expect(d.ledger).toEqual(["pago-1", "pago-0", "medir"]);
  });

  it("con `conservarMedir` revoca solo lo PAGADO: la Medir sigue viva para la vuelta", async () => {
    const { revokeAllLicenses } = await import("./issue");
    const d = adminConFilas(filas);
    expect(await revokeAllLicenses(d.admin, "org", "subscription canceled", { conservarMedir: true })).toEqual(["pago-1", "pago-0"]);
    expect(d.ledger).not.toContain("medir");
  });

  it("con `soloEstas` revoca solo las de la lista que siguen vivas: una emitida después no se toca", async () => {
    const { revokeAllLicenses } = await import("./issue");
    const d = adminConFilas([...filas, { id: "pago-nueva", plan: "pro" }]);
    expect(
      await revokeAllLicenses(d.admin, "org", "subscription canceled", {
        conservarMedir: true,
        soloEstas: ["pago-1", "pago-0", "medir", "ya-revocada"],
      }),
    ).toEqual(["pago-1", "pago-0"]);
    expect(d.ledger).toEqual(["pago-1", "pago-0"]);
  });

  it("con `soloEstas` vacía no revoca nada", async () => {
    const { revokeAllLicenses } = await import("./issue");
    const d = adminConFilas(filas);
    expect(await revokeAllLicenses(d.admin, "org", "subscription canceled", { soloEstas: [] })).toEqual([]);
    expect(d.ledger).toEqual([]);
  });

  it("con `tambienLasDe` revoca además TODAS las vivas de esa suscripción, estén o no en `soloEstas` (pero la Medir se conserva)", async () => {
    const { revokeAllLicenses } = await import("./issue");
    const d = adminConFilas([
      { id: "pago-1", plan: "pro", subscription_id: "fila-b" },
      { id: "pago-2", plan: "pro", subscription_id: "fila-a" },
      { id: "pago-3", plan: "pro", subscription_id: "fila-c" },
      { id: "pago-4", plan: "pro", subscription_id: null },
      { id: "medir", plan: "measure", subscription_id: null },
    ]);
    expect(
      await revokeAllLicenses(d.admin, "org", "subscription canceled", {
        conservarMedir: true,
        soloEstas: ["pago-1"],
        tambienLasDe: "fila-a",
      }),
    ).toEqual(["pago-1", "pago-2"]);
    expect(d.ledger).toEqual(["pago-1", "pago-2"]);
  });

  it("`tambienLasDe` nulo no hace coincidir las licencias sin suscripción", async () => {
    const { revokeAllLicenses } = await import("./issue");
    const d = adminConFilas([
      { id: "pago-1", plan: "pro", subscription_id: null },
      { id: "pago-2", plan: "pro", subscription_id: "fila-a" },
    ]);
    expect(await revokeAllLicenses(d.admin, "org", "subscription canceled", { soloEstas: [], tambienLasDe: null })).toEqual([]);
    expect(d.ledger).toEqual([]);
  });
});
