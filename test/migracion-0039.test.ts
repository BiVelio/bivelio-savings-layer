import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * 0039 — las revocaciones ya anotadas reciben su organización. ESCRITA, SIN
 * APLICAR: aquí se comprueba lo que se puede sin ejecutarla (como en 0035/0036).
 * Lo que importa es lo que NO hace: el ledger es de solo crecer y la lista
 * pública (jti + seq) tiene que salir idéntica antes y después.
 */
const sql = readFileSync(new URL("../db/migrations/0039_revocaciones_con_org.sql", import.meta.url), "utf8");
const codigo = sql
  .split("\n")
  .map((l) => l.replace(/--.*$/, ""))
  .join("\n");
const cabecera = sql.slice(0, sql.indexOf("do $$"));

describe("0039 — relleno de revocations.org_id", () => {
  it("es la ÚNICA 0039 y la siguiente a la 0038", () => {
    const migs = readdirSync(new URL("../db/migrations/", import.meta.url)).filter((f) => /^\d{4}_.*\.sql$/.test(f));
    expect(migs.filter((f) => f.startsWith("0039_"))).toEqual(["0039_revocaciones_con_org.sql"]);
    expect(migs.filter((f) => f.startsWith("0038_"))).toEqual(["0038_startups_consola.sql"]);
  });

  it("la cabecera dice que NO se aplica sola y que necesita el OK expreso del CEO", () => {
    expect(cabecera).toMatch(/SIN APLICAR/);
    expect(cabecera).toMatch(/NO SE APLICA SOLA/);
    expect(cabecera).toMatch(/OK EXPRESO Y NUEVO del CEO/);
  });

  it("exige la base antes de tocar nada", () => {
    const guard = codigo.indexOf("raise exception '0039: base ausente");
    expect(guard).toBeGreaterThan(-1);
    expect(guard).toBeLessThan(codigo.indexOf("update"));
  });

  it("escribe SOLO org_id, solo donde es nulo, y casa por l.id::text = lower(r.jti) (sin castear el jti a uuid)", () => {
    const sentencias = [...codigo.matchAll(/\bupdate\s+bvsala\.(\w+)/g)].map((m) => m[1]);
    expect(sentencias).toEqual(["revocations"]);
    const update = codigo.slice(codigo.indexOf("update bvsala.revocations"));
    const set = /\bset\b([\s\S]*?)\bfrom\b/.exec(update)![1]!;
    expect(set.trim()).toBe("org_id = l.org_id");
    expect(update).toMatch(/from bvsala\.licenses l/);
    expect(update).toMatch(/r\.org_id is null/);
    expect(update).toMatch(/l\.id::text = lower\(r\.jti\)/);
    expect(codigo).not.toMatch(/jti::uuid/);
  });

  it("no toca seq, jti, reason ni revoked_at; no borra, no inserta, no cambia el esquema", () => {
    // El SET es exactamente `org_id = l.org_id` (prueba de arriba); además, ninguna
    // de las otras columnas aparece a la izquierda de una asignación.
    expect(codigo).not.toMatch(/\b(seq|jti|reason|revoked_at)\s*=/);
    expect(codigo).not.toMatch(/\b(delete|truncate|insert|drop|alter|create|grant|revoke)\b/i);
  });
});
