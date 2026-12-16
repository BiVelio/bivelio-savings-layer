import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { ESTADOS_DE_INVITACION, MODOS } from "./consola";

/**
 * 0038 — la consola de UnTwice for Startups. ESCRITA, SIN APLICAR: el
 * repositorio no tiene parser de SQL ni base de pruebas, así que aquí se
 * comprueba lo que se puede sin ejecutarla (como en 0036): la forma léxica, el
 * orden, los privilegios (solo el service role, sin políticas), las
 * restricciones que la consola da por hechas y que la base y el código dicen lo
 * mismo (estados, modos, formas de los ids).
 */
const sql = readFileSync(new URL("../../../../db/migrations/0038_startups_consola.sql", import.meta.url), "utf8");
const codigo = sql
  .split("\n")
  .map((l) => l.replace(/--.*$/, ""))
  .join("\n");
const sinCadenas = codigo.replace(/'(?:[^']|'')*'/g, "''");
/** Las CUATRO del OK del CEO del 12-12-2026, ni una más. */
const TABLAS = ["startups_comunidades", "startups_solicitudes", "startups_invitaciones", "startups_eventos"];

const lista = (re: RegExp) => [...codigo.match(re)![1]!.matchAll(/'([a-z_]+)'/g)].map((x) => x[1]).sort();

describe("0038 — solo las cuatro tablas aprobadas", () => {
  it("crea exactamente startups_comunidades, startups_solicitudes, startups_invitaciones y startups_eventos", () => {
    const creadas = [...codigo.matchAll(/create table if not exists bvsala\.(\w+)/g)].map((m) => m[1]).sort();
    expect(creadas).toEqual([...TABLAS].sort());
    expect(codigo).not.toMatch(/startups_vales/);
  });

  it("no toca ninguna tabla existente (ni alter, ni trigger, ni índice fuera de las suyas)", () => {
    for (const m of codigo.matchAll(/\b(?:alter table|on|truncate|update|insert into|delete from)\s+bvsala\.(\w+)/g)) {
      expect(TABLAS, m[0]).toContain(m[1]);
    }
  });
});

describe("0038 — forma y orden", () => {
  it("es la ÚNICA 0038 y la siguiente a la 0037", () => {
    const migs = readdirSync(new URL("../../../../db/migrations/", import.meta.url)).filter((f) => /^\d{4}_.*\.sql$/.test(f));
    expect(migs.filter((f) => f.startsWith("0038_"))).toEqual(["0038_startups_consola.sql"]);
    expect(migs.filter((f) => f.startsWith("0037_"))).toHaveLength(1);
    // Justo después de la 0037. Antes exigía ser la ÚLTIMA de la carpeta, y eso
    // rompía con cualquier migración posterior (la 0039, el relleno del ledger).
    const orden = migs.sort();
    const la0037 = orden.findIndex((f) => f.startsWith("0037_"));
    expect(orden[la0037 + 1]).toBe("0038_startups_consola.sql");
  });

  it("empieza por el guard de la base, antes de crear nada; no exige 0036/0037 (no toca ninguna RPC)", () => {
    const guard = codigo.indexOf("raise exception '0038: base ausente");
    expect(guard).toBeGreaterThan(-1);
    expect(guard).toBeLessThan(codigo.indexOf("create table"));
    expect(codigo).not.toMatch(/ingest_usage_batch|usage_daily|presupuesto_/);
  });

  it("léxicamente sana: paréntesis equilibrados, cuerpos $fn$ cerrados, todo en bvsala, sin public ni extensiones", () => {
    let nivel = 0;
    for (const c of sinCadenas) {
      if (c === "(") nivel += 1;
      if (c === ")") nivel -= 1;
      expect(nivel).toBeGreaterThanOrEqual(0);
    }
    expect(nivel).toBe(0);
    expect((codigo.match(/\$fn\$/g) ?? []).length % 2).toBe(0);
    expect((codigo.match(/\$\$/g) ?? []).length).toBe(2);
    for (const m of codigo.matchAll(/create (?:table if not exists|or replace function|(?:unique )?index if not exists \S+\s+on|trigger \S+\s+before update on) (\S+?)[\s(]/g)) {
      expect(m[1]!.startsWith("bvsala."), m[0]).toBe(true);
    }
    expect(codigo).not.toMatch(/\bpublic\.|create extension|drop table|truncate|delete from/i);
  });

  it("idempotente: todo con if not exists / or replace / drop trigger if exists", () => {
    expect(codigo.match(/create table (?!if not exists)/g)).toBeNull();
    expect(codigo.match(/create (?:unique )?index (?!if not exists)/g)).toBeNull();
    const triggers = [...codigo.matchAll(/create trigger (\S+)/g)].map((m) => m[1]);
    for (const t of triggers) expect(codigo, t).toContain(`drop trigger if exists ${t} on`);
  });

  it("la marcha atrás está escrita (en comentario) y en orden inverso de dependencias", () => {
    const orden = TABLAS.slice().reverse().map((t) => sql.indexOf(`--   drop table if exists bvsala.${t};`));
    for (const i of orden) expect(i).toBeGreaterThan(-1);
    expect([...orden].sort((a, b) => a - b)).toEqual(orden);
  });
});

describe("0038 — privilegios: solo el service role, sin políticas", () => {
  it("RLS activa en las cinco tablas, nada para anon ni authenticated, y ninguna política", () => {
    for (const t of TABLAS) {
      expect(codigo).toMatch(new RegExp(`alter table bvsala\\.${t}\\s+enable row level security`));
      expect(codigo).toMatch(new RegExp(`revoke all on bvsala\\.${t}\\s+from anon, authenticated, service_role`));
    }
    expect(codigo).not.toMatch(/create policy/i);
    expect(codigo).not.toMatch(/grant [^;]* to [^;]*(anon|authenticated)/i);
  });

  it("el service role lee y escribe; el registro solo crece (sin update ni delete); nadie borra", () => {
    for (const t of TABLAS.filter((t) => t !== "startups_eventos")) {
      expect(codigo).toMatch(new RegExp(`grant select, insert, update on bvsala\\.${t}\\s+to service_role`));
    }
    expect(codigo).toMatch(/grant select, insert\s+on bvsala\.startups_eventos\s+to service_role/);
    expect(codigo).not.toMatch(/grant [^;]*delete/i);
  });

  it("las funciones de los triggers no se ejecutan desde fuera", () => {
    expect(codigo).toContain("revoke all on function bvsala.startups_tocar_actualizada() from public, anon, authenticated");
    expect([...codigo.matchAll(/create or replace function (\S+)\(/g)].map((m) => m[1])).toEqual(["bvsala.startups_tocar_actualizada"]);
    expect(codigo.match(/security definer/g)).toBeNull();
  });
});

describe("0038 — lo que la consola da por hecho", () => {
  it("una solicitud por dominio Y dirección (una no deja fuera a otra); una invitación viva por dominio y por solicitud", () => {
    expect(codigo).toMatch(/create unique index if not exists startups_solicitudes_dominio_correo\s+on bvsala\.startups_solicitudes \(dominio, email\);/);
    expect(codigo).not.toMatch(/on bvsala\.startups_solicitudes \(dominio\);/);
    expect(codigo).toMatch(/startups_invitaciones_un_dominio_vivo\s+on bvsala\.startups_invitaciones \(dominio\) where estado <> 'revocada'/);
    expect(codigo).toMatch(/startups_invitaciones_una_por_solicitud\s+on bvsala\.startups_invitaciones \(solicitud_id\) where solicitud_id is not null and estado <> 'revocada'/);
    expect(codigo).toContain("constraint startups_comunidades_codigo_unico unique (codigo)");
    expect(codigo).toMatch(/startups_comunidades_enlace_huella\s+on bvsala\.startups_comunidades \(enlace_huella\) where enlace_huella is not null/);
  });

  it("los estados y los modos son los mismos que en el código", () => {
    expect(lista(/estado in \(('pendiente', 'programada'[^)]*)\)/)).toEqual([...ESTADOS_DE_INVITACION].sort());
    expect(lista(/modo in \(('manual'[^)]*)\)/)).toEqual([...MODOS].sort());
    expect(lista(/estado in \(('pendiente', 'aprobada'[^)]*)\)/)).toEqual(["aprobada", "pendiente", "rechazada"]);
  });

  it("las formas: código p01…, vale_id del vale, huella hex 64, los doce idiomas", () => {
    expect(codigo).toContain("codigo ~ '^p[0-9]{2,4}$'");
    expect(codigo.match(/'\^\[A-Za-z0-9_-\]\{16,64\}\$'/g)?.length).toBe(1);
    expect(codigo).toContain("enlace_huella ~ '^[0-9a-f]{64}$'");
    for (const m of codigo.matchAll(/idioma in \(([^)]*)\)/g)) {
      expect([...m[1]!.matchAll(/'([a-z]{2})'/g)].map((x) => x[1]).sort()).toEqual(["ca", "de", "en", "es", "fr", "id", "it", "nl", "pl", "pt", "tr", "vi"]);
    }
  });

  it("el registro no admite una dirección de correo (ningún «@» en el detalle) y crece por identidad", () => {
    expect(codigo).toContain("position('@' in detalle::text) = 0");
    expect(codigo).toMatch(/startups_eventos \(\s+id\s+bigint generated always as identity primary key/);
  });

  it("el vale VIGENTE: único entre todas las invitaciones (el checkout lo busca por ahí) y con sus fechas cuando se envía", () => {
    expect(codigo).toMatch(/create unique index if not exists startups_invitaciones_vale_vigente\s+on bvsala\.startups_invitaciones \(vale_id\) where vale_id is not null;/);
    expect(codigo).toMatch(/estado not in \('enviando', 'enviada', 'activada', 'caducada'\) or \(vale_id is not null and caduca_en is not null and vale_emitido_en is not null\)/);
  });

  it("la versión de cada invitación, para los cambios que compiten", () => {
    expect(codigo).toMatch(/version\s+integer not null default 0 check \(version >= 0\)/);
  });

  it("la trampa del formulario se guarda; el rechazo no avisa a nadie (sin columna de aviso)", () => {
    expect(codigo).toMatch(/trampa\s+boolean not null default false/);
    expect(codigo).not.toMatch(/notificada/);
  });
});
