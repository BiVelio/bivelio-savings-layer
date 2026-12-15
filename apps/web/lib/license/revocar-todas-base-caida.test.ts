import { describe, expect, it, vi } from "vitest";

import type { AdminClient } from "@/lib/supabase/admin";

/**
 * revokeAllLicenses CON LA LECTURA FALLIDA (app-H2, 15-12-2026).
 *
 * La cancelación (`customer.subscription.deleted`) revoca lo de pago con
 * revokeAllLicenses. Su lectura de las licencias vivas miraba solo `data`
 * (supabase-js no lanza: devuelve `{ data: null, error }`), así que si fallaba
 * no se revocaba NADA, la cancelación se auditaba como hecha y el webhook
 * respondía 200: Stripe no reintentaba y las licencias de pago seguían vivas.
 * Ahora LANZA, y el webhook responde 503 con alerta crítica (Stripe reintenta).
 */

vi.mock("./sign", () => ({ loadPrivateKey: () => "k", signCompact: () => "t" }));

function adminDoble(lectura: { data: unknown; error: unknown }) {
  const tocadas: string[] = [];
  const admin = {
    from: (tabla: string) => {
      tocadas.push(tabla);
      if (tabla === "licenses") {
        const q: Record<string, unknown> & { then?: unknown } = {
          select: () => q,
          eq: () => q,
          update: () => ({ eq: async () => ({ error: null }) }),
          then: (ok: (v: unknown) => unknown) => Promise.resolve(lectura).then(ok),
        };
        return q;
      }
      if (tabla === "revocations") return { upsert: async () => ({ error: null }) };
      throw new Error(`tabla inesperada: ${tabla}`);
    },
  } as unknown as AdminClient;
  return { admin, tocadas };
}

describe("revokeAllLicenses", () => {
  it("⛔ la lectura de las licencias vivas falla: LANZA, y no revoca nada a ciegas", async () => {
    const d = adminDoble({ data: null, error: { code: "08006", message: "connection failure" } });
    const { revokeAllLicenses } = await import("./issue");
    await expect(revokeAllLicenses(d.admin, "org-1", "subscription canceled")).rejects.toThrow(/licencias vivas.*08006/);
    expect(d.tocadas).toEqual(["licenses"]);
  });

  it("la lectura va bien: revoca las vivas (ledger primero) y devuelve sus jti", async () => {
    const d = adminDoble({ data: [{ id: "jti-1", plan: "pro", subscription_id: "s1" }], error: null });
    const { revokeAllLicenses } = await import("./issue");
    await expect(revokeAllLicenses(d.admin, "org-1", "subscription canceled")).resolves.toEqual(["jti-1"]);
    expect(d.tocadas).toEqual(["licenses", "revocations", "licenses"]);
  });

  it("ninguna viva (de verdad, sin error): devuelve [] sin tocar nada más", async () => {
    const d = adminDoble({ data: [], error: null });
    const { revokeAllLicenses } = await import("./issue");
    await expect(revokeAllLicenses(d.admin, "org-1", "subscription canceled")).resolves.toEqual([]);
    expect(d.tocadas).toEqual(["licenses"]);
  });
});
