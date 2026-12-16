-- 0039 — las revocaciones ya anotadas reciben su organización (relleno). ESCRITA, SIN APLICAR.
--
-- ⚠️ NO SE APLICA SOLA. Ninguna CI ni ningún despliegue corre esta carpeta
-- contra producción (scripts/produccion/aplicar-migraciones.sh solo conoce
-- 0029–0031). Correrla en producción necesita el OK EXPRESO Y NUEVO del CEO,
-- y entonces se aplica como dice docs/RUNBOOK-MIGRACIONES-PROD.md (diagnóstico
-- primero, hora para PITR, una transacción).
--
-- EL FALLO (prueba en producción del 16-12-2026): todas las filas de
-- `bvsala.revocations` tienen `org_id` NULL. La columna existe desde 0002 (FK a
-- `organizations`, `on delete set null`), pero `revokeLicense`
-- (apps/web/lib/license/issue.ts) solo escribía `{ jti, reason }`. La lista
-- pública firmada (/licenses/revocations) no lo nota: publica solo `jti` y
-- `seq`. Lo que se pierde es poder contestar desde la base «qué se le revocó a
-- esta organización».
--
-- El arreglo tiene DOS mitades y esta es la segunda:
--   1) apps/web/lib/license/issue.ts — `revokeLicense` recibe la org y la
--      escribe en la fila del ledger; cubre las revocaciones A PARTIR DE AHORA.
--   2) esta migración — las YA ANOTADAS la toman de su licencia
--      (`licenses.id` == jti).
--
-- TIPOS: `licenses.id` es uuid (0001) y `revocations.jti` es text (0002). Se
-- compara `l.id::text = r.jti` y NO `r.jti::uuid = l.id`: un jti que no tenga
-- forma de uuid haría fallar el cast y abortaría la transacción entera. Así,
-- simplemente no casa. `uuid::text` sale en minúsculas con guiones, que es como
-- se emiten los jti (`randomUUID()`); el jti se pasa por `lower()` por si alguno
-- llegó en mayúsculas por la ruta manual (Postgres lee el uuid igual en los dos casos).
--
-- QUÉ NO TOCA, a propósito: ni `seq`, ni `jti`, ni `reason`, ni `revoked_at`
-- (solo se escribe `org_id`), no borra nada y no añade filas. El ledger es de
-- solo crecer (0002) y la lista pública, su `seq` y su etag salen idénticos
-- antes y después. Una fila cuya licencia ya no existe (la org se borró y la
-- licencia cayó en cascada) se queda con `org_id` NULL, que es lo correcto: su
-- organización ya no está.
--
-- Idempotente: solo toca filas con `org_id` NULL, así que correrla dos veces no
-- cambia nada la segunda.
--
-- Diagnóstico (antes: cuántas faltan; después: 0):
--   select count(*) from bvsala.revocations r
--     join bvsala.licenses l on l.id::text = lower(r.jti)
--    where r.org_id is null;

do $$
begin
  if to_regclass('bvsala.revocations') is null or to_regclass('bvsala.licenses') is null then
    raise exception '0039: base ausente (bvsala.revocations o bvsala.licenses)';
  end if;
end $$;

update bvsala.revocations r
   set org_id = l.org_id
  from bvsala.licenses l
 where r.org_id is null
   and l.id::text = lower(r.jti);
