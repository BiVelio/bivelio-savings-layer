import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * QUÉ FUNCIONES DE LA BASE PUEDE LLAMAR CUALQUIERA (APP-06, auditoría del
 * 15-12-2026).
 *
 * En PostgreSQL toda función NACE ejecutable por PUBLIC. La 0007 quiso cortarlo
 * con `alter default privileges in schema bvsala revoke execute … from public`,
 * y no lo corta: un privilegio por defecto de un esquema solo puede AÑADIR al
 * global, no quitarle. Así que una función nueva cuya migración olvide su
 * `revoke` se puede llamar por la API de datos con la clave pública, que va en
 * el JS del navegador; si es `security definer`, además se salta la RLS.
 *
 * Aquí se aplican TODAS las migraciones a una base vacía y se le pregunta a
 * PostgreSQL. Si esto falla por una función nueva, lo normal es que a su
 * migración le falte `revoke all on function … from public, anon,
 * authenticated`; solo si de verdad tiene que ser pública se añade a la lista,
 * y con su porqué.
 *
 * Lo que NO dice: cómo está producción. Solo lo que dejan las migraciones.
 */
const connectionString = process.env.BIVELIO_TEST_POSTGRES_URL;

const ABIERTAS: Record<string, string[]> = {
  // Las políticas RLS la llaman con el usuario que consulta, y solo habla de él.
  "bvsala.is_org_member(uuid)": ["anon", "authenticated"],
  // El resumen del banco propio, que el panel pide con la sesión. Es `invoker`: lo filtra la RLS.
  "bvsala.verification_summary(uuid,date,date)": ["authenticated"],
  // Convierte «sdk/1.2.3» en tres enteros para comparar versiones: no lee ninguna tabla.
  // Nadie le quitó PUBLIC en la 0024; la usa `ingest_usage_batch`, no el navegador.
  "bvsala.semver_key(text)": ["PUBLIC", "anon", "authenticated"],
};

const MIGRACIONES = new URL("../db/migrations/", import.meta.url);
const base = `funciones_abiertas_${randomUUID().replaceAll("-", "")}`;
const conBase = (nombre: string) => {
  const url = new URL(connectionString!);
  url.pathname = `/${nombre}`;
  return url.toString();
};

describe.skipIf(!connectionString)("funciones de la base que se pueden llamar sin el service role (BIVELIO_TEST_POSTGRES_URL)", () => {
  let servidor: Client;
  let db: Client;
  const rolesCreados: string[] = [];

  beforeAll(async () => {
    servidor = new Client({ connectionString });
    await servidor.connect();
    // Lo que pone Supabase y las migraciones dan por hecho: sus roles, `auth.users` y `auth.uid()`.
    for (const rol of ["anon", "authenticated", "service_role"]) {
      const { rowCount } = await servidor.query("select 1 from pg_roles where rolname = $1", [rol]);
      if (rowCount) continue;
      await servidor.query(`create role ${rol} nologin`);
      rolesCreados.push(rol);
    }
    await servidor.query(`create database ${base}`);
    db = new Client({ connectionString: conBase(base) });
    await db.connect();
    await db.query(`
      create schema auth;
      create table auth.users (id uuid primary key, email text);
      create function auth.uid() returns uuid language sql stable as 'select null::uuid';
    `);
    for (const fichero of readdirSync(MIGRACIONES).filter((f) => f.endsWith(".sql")).sort()) {
      await db.query(readFileSync(new URL(fichero, MIGRACIONES), "utf8")).catch((err: Error) => {
        throw new Error(`${fichero}: ${err.message}`);
      });
    }
  }, 120_000);

  afterAll(async () => {
    await db?.end();
    await servidor?.query(`drop database if exists ${base} with (force)`);
    for (const rol of rolesCreados) await servidor.query(`drop role ${rol}`);
    await servidor?.end();
  }, 60_000);

  /** Las de los esquemas propios (ni las del sistema, ni el `auth` de arriba, ni las de una extensión). */
  async function abiertas(): Promise<Record<string, string[]>> {
    const { rows } = await db.query<{ funcion: string; quien: string[] }>(`
      select n.nspname || '.' || p.proname || '(' || replace(oidvectortypes(p.proargtypes), ', ', ',') || ')' as funcion,
             array(select r from unnest(array['public', 'anon', 'authenticated']) r
                   where has_function_privilege(r, p.oid, 'execute')) as quien
        from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
       where n.nspname not in ('pg_catalog', 'information_schema', 'auth')
         and not exists (select 1 from pg_depend d
                          where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')
       order by 1`);
    return Object.fromEntries(rows.filter((r) => r.quien.length > 0).map((r) => [r.funcion, r.quien.map((q) => (q === "public" ? "PUBLIC" : q))]));
  }

  it("son exactamente las de la lista", async () => {
    expect(await abiertas()).toEqual(ABIERTAS);
  });

  it("y la prueba lo ve: una función nueva sin su `revoke` nace abierta a cualquiera", async () => {
    await db.query("create function bvsala.recien_creada(p_org uuid) returns int language sql security definer as 'select 1'");
    try {
      expect(await abiertas()).toEqual({ ...ABIERTAS, "bvsala.recien_creada(uuid)": ["PUBLIC", "anon", "authenticated"] });
      await db.query("revoke all on function bvsala.recien_creada(uuid) from public, anon, authenticated");
      expect(await abiertas()).toEqual(ABIERTAS);
    } finally {
      await db.query("drop function bvsala.recien_creada(uuid)");
    }
  });
});
