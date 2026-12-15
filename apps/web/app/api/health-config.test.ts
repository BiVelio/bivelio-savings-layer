import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { apuntarLatido, horasDesde, leerLatido, TAREAS_CON_LATIDO } from "@/lib/observabilidad/latido";
import { saludDeLosAvisos } from "@/lib/startups/salud-de-los-avisos";

/**
 * GET /api/health/config — LO QUE EL PRODUCTO PROMETE Y NADIE VE QUE FALLA
 * (app-H4 / I6, 15-12-2026).
 *
 * Los avisos de la renovación del año gratis (30 y 7 días antes) los promete
 * la app; los manda un cron diario con un interruptor. Apagado el interruptor,
 * o parado el cron, no salía ningún error: el cron recibe su 404 (o no corre)
 * y nada más. La sonda lo dice con booleanos y las horas desde la última
 * pasada, y el vigilante de GitHub la exige cada 6 h (su correo no depende de
 * Resend).
 */

const AHORA = Date.parse("2027-12-05T12:13:00Z");
const hace = (horas: number) => new Date(AHORA - horas * 3_600_000).toISOString();

const estado = vi.hoisted(() => ({
  /** La última fila de latido (`at`), o null si no hay; `fallo` hace que la base conteste con error. */
  ultimo: null as string | null,
  fallo: false,
  sinCliente: false,
  consultas: 0,
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => {
    if (estado.sinCliente) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not set");
    return {
      from: (tabla: string) => {
        expect(tabla).toBe("billing_audit");
        const filtros: Record<string, unknown> = {};
        const q = {
          select: () => q,
          is: (c: string, v: unknown) => ((filtros[`is:${c}`] = v), q),
          eq: (c: string, v: unknown) => ((filtros[`eq:${c}`] = v), q),
          order: () => q,
          limit: async () => {
            estado.consultas++;
            expect(filtros).toEqual({ "is:org_id": null, "eq:kind": "latido_startups_avisos" });
            if (estado.fallo) return { data: null, error: { code: "08006", message: "connection failure" } };
            return { data: estado.ultimo ? [{ at: estado.ultimo }] : [], error: null };
          },
        };
        return q;
      },
    };
  },
}));

async function sonda() {
  vi.resetModules();
  const { GET } = await import("./health/config/route");
  const res = await GET();
  return { status: res.status, cuerpo: (await res.json()) as { ok: boolean; startups: Record<string, unknown> }, cache: res.headers.get("cache-control") };
}

beforeEach(() => {
  estado.ultimo = null;
  estado.fallo = false;
  estado.sinCliente = false;
  estado.consultas = 0;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(AHORA);
  vi.stubEnv("BVSALA_STARTUPS", "");
  vi.stubEnv("STRIPE_PORTAL_CONFIGURATION_ID_STARTUPS", "");
  vi.stubEnv("BVSALA_STARTUPS_AVISOS", "");
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("la sonda", () => {
  it("sin programa y sin avisos: 200 ok, y ni toca la base", async () => {
    const r = await sonda();
    expect(r.status).toBe(200);
    expect(r.cache).toBe("no-store");
    expect(r.cuerpo).toEqual({
      ok: true,
      startups: { ok: true, programa: false, avisos: false, horasDesdeLaUltimaPasada: null, motivo: null },
    });
    expect(estado.consultas).toBe(0);
  });

  it("⛔ el programa aprovisionado con los avisos APAGADOS: 503 y el motivo", async () => {
    vi.stubEnv("BVSALA_STARTUPS", "1");
    const r = await sonda();
    expect(r.status).toBe(503);
    expect(r.cuerpo.ok).toBe(false);
    expect(r.cuerpo.startups).toMatchObject({ programa: true, avisos: false, motivo: "avisos_apagados_con_el_programa" });
  });

  it("encendidos y con una pasada hace 3 h: 200 ok, con las horas", async () => {
    vi.stubEnv("BVSALA_STARTUPS", "1");
    vi.stubEnv("BVSALA_STARTUPS_AVISOS", "1");
    estado.ultimo = hace(3.2);
    const r = await sonda();
    expect(r.status).toBe(200);
    expect(r.cuerpo.startups).toEqual({ ok: true, programa: true, avisos: true, horasDesdeLaUltimaPasada: 3.2, motivo: null });
  });

  it("⛔ encendidos y el cron NO ha corrido en más de 26 h: 503", async () => {
    vi.stubEnv("BVSALA_STARTUPS_AVISOS", "1");
    estado.ultimo = hace(27.2);
    const r = await sonda();
    expect(r.status).toBe(503);
    expect(r.cuerpo.startups).toMatchObject({ ok: false, horasDesdeLaUltimaPasada: 27.2, motivo: "avisos_sin_pasada_reciente" });
  });

  it("⛔ encendidos y sin ningún latido: 503 «sin registro»", async () => {
    vi.stubEnv("BVSALA_STARTUPS_AVISOS", "1");
    const r = await sonda();
    expect(r.status).toBe(503);
    expect(r.cuerpo.startups).toMatchObject({ ok: false, horasDesdeLaUltimaPasada: null, motivo: "avisos_sin_registro" });
  });

  it("⛔ la base no contesta (o no hay cliente): 503 «lectura_fallida», nunca un ok", async () => {
    vi.stubEnv("BVSALA_STARTUPS_AVISOS", "1");
    estado.fallo = true;
    expect((await sonda()).cuerpo.startups).toMatchObject({ ok: false, motivo: "lectura_fallida" });
    estado.fallo = false;
    estado.sinCliente = true;
    const r = await sonda();
    expect(r.status).toBe(503);
    expect(r.cuerpo.startups).toMatchObject({ ok: false, motivo: "lectura_fallida" });
  });

  it("ni secretos ni datos: solo estas claves, y ningún valor de variable", async () => {
    vi.stubEnv("BVSALA_STARTUPS", "1");
    vi.stubEnv("BVSALA_STARTUPS_AVISOS", "1");
    vi.stubEnv("BVSALA_STARTUPS_SECRETO", "secreto-que-no-puede-salir-0123456789");
    estado.ultimo = hace(1);
    const r = await sonda();
    expect(Object.keys(r.cuerpo).sort()).toEqual(["ok", "startups"]);
    expect(Object.keys(r.cuerpo.startups).sort()).toEqual(["avisos", "horasDesdeLaUltimaPasada", "motivo", "ok", "programa"]);
    expect(JSON.stringify(r.cuerpo)).not.toContain("secreto-que-no-puede-salir");
  });

  it("una ráfaga de llamadas no es una ráfaga de consultas: la lectura se guarda 60 s en la instancia", async () => {
    vi.stubEnv("BVSALA_STARTUPS_AVISOS", "1");
    estado.ultimo = hace(1);
    vi.resetModules();
    const { GET } = await import("./health/config/route");
    for (let i = 0; i < 5; i++) expect((await GET()).status).toBe(200);
    expect(estado.consultas).toBe(1);
    vi.setSystemTime(AHORA + 61_000);
    await GET();
    expect(estado.consultas).toBe(2);
  });

  it("⛔ el vigilante de GitHub la EXIGE cada 6 h: llama a la sonda de producción y falla si no dice `\"ok\":true` (su correo no depende de Resend)", () => {
    const yml = readFileSync(new URL("../../../../.github/workflows/vigilante.yml", import.meta.url), "utf8");
    const paso = yml.split(/^ {6}- name: /m).find((t) => t.startsWith("Los avisos de la renovación del año gratis"));
    expect(paso, "falta el paso en vigilante.yml").toBeDefined();
    expect(paso).toContain("https://savings.bivelio.com/api/health/config");
    expect(paso).toContain(`grep -q '"ok":true'`);
    expect(paso).toContain("exit 1");
    expect(paso).not.toMatch(/continue-on-error/);
  });

  /**
   * EL PASO DE VERDAD, EJECUTADO (revisión del 15-12-2026): su `run:` tal cual,
   * con `bash -e` como en GitHub, y un `curl` y un `date` de pega delante en
   * el PATH (la sonda responde lo que diga la prueba; «hoy» es la fecha que
   * diga la prueba). Sin la gracia, desplegar ponía el vigilante en rojo hasta
   * que el cron de las 09:00 UTC escribiera el primer latido.
   */
  describe("el paso del vigilante, ejecutado con bash", () => {
    const yml = readFileSync(new URL("../../../../.github/workflows/vigilante.yml", import.meta.url), "utf8");
    const paso = yml.split(/^ {6}- name: /m).find((t) => t.startsWith("Los avisos de la renovación del año gratis"))!;
    const script = paso
      .split(/^ {8}run: \|\n/m)[1]!
      .split("\n")
      .filter((l) => l.startsWith("          ") || l.trim() === "")
      .map((l) => l.slice(10))
      .join("\n");

    function correr(cuerpo: string, hoy: string): { codigo: number | null; salida: string } {
      const dir = mkdtempSync(join(tmpdir(), "vigilante-avisos-"));
      try {
        writeFileSync(join(dir, "curl"), `#!/bin/sh\nprintf '%s' "$CUERPO_DE_PEGA"\n`);
        writeFileSync(join(dir, "date"), `#!/bin/sh\nprintf '%s\\n' "$HOY_DE_PEGA"\n`);
        chmodSync(join(dir, "curl"), 0o755);
        chmodSync(join(dir, "date"), 0o755);
        const r = spawnSync("bash", ["-e", "-c", script], {
          env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, CUERPO_DE_PEGA: cuerpo, HOY_DE_PEGA: hoy },
          encoding: "utf8",
        });
        return { codigo: r.status, salida: `${r.stdout}${r.stderr}` };
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }
    const cuerpoDe = (startups: Record<string, unknown>) => JSON.stringify({ ok: startups.ok, startups });
    const SIN_REGISTRO = cuerpoDe({ ok: false, programa: true, avisos: true, horasDesdeLaUltimaPasada: null, motivo: "avisos_sin_registro" });

    it("el script sale del YAML entero (lee la sonda y termina con `exit 1`)", () => {
      expect(script).toContain("https://savings.bivelio.com/api/health/config");
      expect(script.trimEnd().endsWith("exit 1")).toBe(true);
    });

    it("ok: verde", () => {
      const ok = cuerpoDe({ ok: true, programa: true, avisos: true, horasDesdeLaUltimaPasada: 3, motivo: null });
      expect(correr(ok, "20270105").codigo).toBe(0);
    });

    it("⛔ `avisos_sin_registro` justo después de desplegar (hasta el 23-12-2026 incluido): aviso amarillo, no rojo", () => {
      for (const hoy of ["20261215", "20261223"]) {
        const r = correr(SIN_REGISTRO, hoy);
        expect(r.codigo, hoy).toBe(0);
        expect(r.salida, hoy).toContain("::warning::");
      }
    });

    it("⛔ `avisos_sin_registro` desde el 24-12-2026: rojo (un cron que no ha corrido nunca es justo el fallo que se busca)", () => {
      const r = correr(SIN_REGISTRO, "20261224");
      expect(r.codigo).toBe(1);
      expect(r.salida).toContain("::error::");
    });

    it("⛔ cualquier otro motivo es rojo también dentro de la gracia: apagados con el programa, sin pasada reciente, lectura fallida, o la sonda que no contesta", () => {
      for (const motivo of ["avisos_apagados_con_el_programa", "avisos_sin_pasada_reciente", "lectura_fallida"]) {
        const r = correr(cuerpoDe({ ok: false, programa: true, avisos: motivo !== "avisos_apagados_con_el_programa", horasDesdeLaUltimaPasada: null, motivo }), "20261215");
        expect(r.codigo, motivo).toBe(1);
      }
      expect(correr("", "20261215").codigo).toBe(1);
      expect(correr("<!DOCTYPE html><html>404</html>", "20261215").codigo).toBe(1);
    });
  });

  it("la API que no se mueve no cambia: /api/health/config no está en el middleware (las /api/* no se redirigen en ningún host)", () => {
    const mw = readFileSync(new URL("../../middleware.ts", import.meta.url), "utf8");
    expect(mw).toContain("(?!(?:api|");
  });
});

describe("saludDeLosAvisos (puro)", () => {
  const leido = (en: string | null) => ({ estado: "leido" as const, en });
  it("26 h es el borde: 26,0 aún vale; 26,1 ya no", () => {
    expect(TAREAS_CON_LATIDO.startups_avisos.maxHoras).toBe(26);
    expect(saludDeLosAvisos({ programa: true, avisos: true, latido: leido(hace(26)), ahora: AHORA }).ok).toBe(true);
    expect(saludDeLosAvisos({ programa: true, avisos: true, latido: leido(hace(26.1)), ahora: AHORA }).ok).toBe(false);
  });
  it("sin lectura con los avisos encendidos: no se da por buena", () => {
    expect(saludDeLosAvisos({ programa: false, avisos: true, latido: null, ahora: AHORA })).toMatchObject({ ok: false, motivo: "lectura_fallida" });
  });
  it("horasDesde: null sin fecha o con una ilegible", () => {
    expect(horasDesde(null, AHORA)).toBeNull();
    expect(horasDesde("no-es-una-fecha", AHORA)).toBeNull();
    expect(horasDesde(hace(1.25), AHORA)).toBe(1.3);
  });
});

describe("el latido en billing_audit (lib/observabilidad/latido.ts)", () => {
  it("apuntarLatido LANZA si la base lo rechaza (quien llama decide cómo avisar)", async () => {
    const admin = { from: () => ({ insert: async () => ({ error: { code: "08006", message: "connection failure" } }) }) };
    await expect(apuntarLatido(admin as never, "startups_avisos", { dia: "2027-12-05" })).rejects.toThrow(/latido startups_avisos/);
  });
  it("leerLatido NUNCA lanza: un fallo de la base es `fallo`, no «sin latido»", async () => {
    const lanza = { from: () => { throw new Error("red caída"); } };
    expect(await leerLatido(lanza as never, "startups_avisos")).toEqual({ estado: "fallo", motivo: "red caída" });
  });
});
