-- 0038 — la consola de UnTwice for Startups. ESCRITA, SIN APLICAR.
--
-- QUÉ ES. Lo que la consola del emisor (/<l>/dashboard/startups/*, solo los
-- correos de BVSALA_STARTUPS_EMISORES y con BVSALA_STARTUPS_CONSOLA=1) necesita
-- guardar para que el programa funcione solo: las COMUNIDADES que reparten el
-- programa (aceleradoras, fondos, incubadoras), las SOLICITUDES que llegan por
-- su enlace privado, las INVITACIONES que mandan el enlace personal por correo
-- y el REGISTRO de cada acción.
--
-- CUATRO TABLAS, exactamente las del OK del CEO del 12-12-2026 («OK para 4
-- tablas nuevas en el esquema bvsala: startups_comunidades,
-- startups_solicitudes, startups_invitaciones y startups_eventos»). No toca
-- ninguna tabla existente.
--
--   startups_comunidades   código opaco (p01…), nombre privado, contacto, modo
--                          (manual | auto | solo_invitacion), dominios
--                          admitidos, notas, pausa y la versión de su enlace de
--                          solicitud (el enlace NO se guarda: se deriva con el
--                          secreto; aquí solo su huella SHA-256, para buscarlo)
--   startups_solicitudes   lo que manda una empresa desde ese enlace; una por
--                          dominio Y dirección (el correo no está verificado:
--                          una solicitud no le quita el sitio a la empresa de
--                          verdad, que llega a la cola junto a la otra)
--   startups_invitaciones  a quién se manda el año gratis, su vale VIGENTE y en
--                          qué estado está (pendiente → programada → enviando
--                          → enviada → activada | caducada | revocada); UNA
--                          viva por dominio
--   startups_eventos       quién hizo qué y cuándo; sin correos (lo impone un
--                          CHECK) y sin poder reescribirse
--
-- LOS VALES NO TIENEN TABLA. Un vale de la consola (`vale_id` = `consola_…`)
-- solo activa algo mientras es el `vale_id` VIGENTE de una invitación en
-- `enviando`, `enviada` o `activada` (el checkout lo mira por el índice único
-- de `vale_id`). Reenviar cambia el vigente; revocar cambia el estado. No hay
-- lista de anulados que pueda quedarse corta ni que copiar a mano.
--
-- CARRERAS. Cada invitación lleva `version`, y la consola cambia una fila solo
-- «si la versión sigue siendo la que leyó». Reservar el envío (estado
-- `enviando`, con el vale nuevo como vigente) es uno de esos cambios: dos
-- pulsaciones a la vez no pueden mandar dos correos.
--
-- LOS NOMBRES DE LOS SOCIOS VIVEN AQUÍ Y SOLO AQUÍ. El repositorio es público:
-- ni esta migración ni el código llevan un nombre de programa; los escribe el
-- emisor en la base.
--
-- SOLO EL SERVICE ROLE. RLS activa y SIN políticas: anon y authenticated no
-- leen ni escriben nada (se les quita el SELECT que 0001 da por defecto). La
-- consola entra con el cliente de servicio DESPUÉS de comprobar que quien pide
-- es el emisor. El registro admite SELECT e INSERT y nada más.
--
-- NUMERACIÓN Y GUARD: va después de 0037, pero NO depende de 0036 ni de 0037
-- (no toca `ingest_usage_batch`, `usage_daily` ni ninguna RPC: regla 1
-- intacta), así que el guard solo exige la base. Aplicarla con 0036/0037 aún
-- sin aplicar es una excepción a la regla 2 que decide el dueño: no puede
-- regresar nada, porque no redefine nada. Idempotente: correrla dos veces no
-- cambia nada la segunda.
--
-- ORDEN DE DESPLIEGUE: esta migración ANTES de encender BVSALA_STARTUPS_CONSOLA.
-- Con el interruptor apagado el código no la lee nunca (el checkout solo la
-- mira para un vale de la consola, que no existe sin ella): fusionar el código
-- sin aplicarla no cambia nada.
--
-- MARCHA ATRÁS (solo el dueño, y solo si nunca se encendió o se acepta perder
-- el registro). Primero apagar BVSALA_STARTUPS_CONSOLA y redesplegar. Apagar la
-- consola NO resucita ningún enlace revocado: el checkout sigue mirando estas
-- tablas para los vales de la consola. Después de borrarlas, un enlace de la
-- consola que aún no haya caducado (14 días como mucho) no activa nada: el
-- checkout falla cerrado («no disponible») hasta que caduca. Después:
--
--   drop table if exists bvsala.startups_eventos;
--   drop table if exists bvsala.startups_invitaciones;
--   drop table if exists bvsala.startups_solicitudes;
--   drop table if exists bvsala.startups_comunidades;
--   drop function if exists bvsala.startups_tocar_actualizada();
--
-- (Los años gratis ya activados viven en Stripe y no dependen de estas tablas.)

-- Diagnóstico: to_regclass('bvsala.startups_comunidades') is not null
--   and to_regclass('bvsala.startups_solicitudes') is not null
--   and to_regclass('bvsala.startups_invitaciones') is not null
--   and to_regclass('bvsala.startups_eventos') is not null

do $$
begin
  if to_regclass('bvsala.organizations') is null then
    raise exception '0038: base ausente (bvsala.organizations)';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- La fecha de la última modificación, en las tres tablas que se editan.
-- ---------------------------------------------------------------------------
create or replace function bvsala.startups_tocar_actualizada()
returns trigger
language plpgsql
set search_path = bvsala, pg_temp
as $fn$
begin
  new.actualizada_en := now();
  return new;
end
$fn$;

-- ---------------------------------------------------------------------------
-- Las comunidades (los socios del programa).
-- ---------------------------------------------------------------------------
create table if not exists bvsala.startups_comunidades (
  id              uuid primary key default gen_random_uuid(),
  -- El código opaco que viaja en el vale y en Stripe (`socio`). Nunca un nombre.
  codigo          text not null check (codigo ~ '^p[0-9]{2,4}$'),
  -- El nombre privado: solo lo ve el emisor en la consola.
  nombre          text not null check (char_length(nombre) between 1 and 120),
  contacto_email  text check (contacto_email is null or (char_length(contacto_email) <= 254 and contacto_email ~ '^[^[:space:]@]+@[^[:space:]@]+$')),
  -- manual: cada solicitud la aprueba el emisor; auto: se aprueba sola si el
  -- dominio EXACTO está en `dominios` y es la primera de su empresa;
  -- solo_invitacion: sin enlace de solicitud.
  modo            text not null default 'manual' check (modo in ('manual', 'auto', 'solo_invitacion')),
  dominios        text[] not null default '{}'
                  check (cardinality(dominios) <= 200 and array_to_string(dominios, ',') ~ '^([a-z0-9.-]{4,253}(,[a-z0-9.-]{4,253})*)?$'),
  notas           text check (notas is null or char_length(notas) <= 2000),
  activa          boolean not null default true,
  -- El enlace de solicitud: la última versión emitida (rotar = +1; nunca baja,
  -- para que un enlace retirado no vuelva a valer) y la huella SHA-256 del
  -- token vigente, para encontrar la comunidad sin guardar el token. Sin
  -- huella = sin enlace (retirado o «solo invitación»).
  enlace_version  integer check (enlace_version is null or enlace_version >= 1),
  enlace_huella   text check (enlace_huella is null or enlace_huella ~ '^[0-9a-f]{64}$'),
  -- Quién la creó: el emisor. Es el `emisor` de los vales que se aprueban solos.
  creada_por      uuid not null,
  creada_en       timestamptz not null default now(),
  actualizada_en  timestamptz not null default now(),
  constraint startups_comunidades_codigo_unico unique (codigo),
  constraint startups_comunidades_enlace_con_version check (enlace_huella is null or enlace_version is not null)
);
create unique index if not exists startups_comunidades_enlace_huella
  on bvsala.startups_comunidades (enlace_huella) where enlace_huella is not null;

drop trigger if exists startups_comunidades_actualizada on bvsala.startups_comunidades;
create trigger startups_comunidades_actualizada
  before update on bvsala.startups_comunidades
  for each row execute function bvsala.startups_tocar_actualizada();

-- ---------------------------------------------------------------------------
-- Las solicitudes (el formulario público del enlace de cada comunidad).
-- ---------------------------------------------------------------------------
create table if not exists bvsala.startups_solicitudes (
  id              uuid primary key default gen_random_uuid(),
  comunidad_id    uuid not null references bvsala.startups_comunidades(id) on delete restrict,
  empresa         text not null check (char_length(empresa) between 1 and 120),
  web             text not null check (char_length(web) between 4 and 255),
  -- El dominio de la web, normalizado (lib/billing/startups.ts#normalizarDominio).
  dominio         text not null check (char_length(dominio) between 4 and 253 and dominio ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$'),
  -- Hace falta para mandarle su enlace. No sale nunca en el registro.
  email           text not null check (char_length(email) <= 254 and email ~ '^[^[:space:]@]+@[^[:space:]@]+$'),
  nota            text check (nota is null or char_length(nota) <= 500),
  idioma          text not null default 'en' check (idioma in ('en', 'es', 'ca', 'fr', 'it', 'de', 'pt', 'tr', 'nl', 'pl', 'id', 'vi')),
  estado          text not null default 'pendiente' check (estado in ('pendiente', 'aprobada', 'rechazada')),
  -- Lo escribe el emisor y solo lo ve él: a la empresa no se le manda nada.
  motivo_rechazo  text check (motivo_rechazo is null or char_length(motivo_rechazo) <= 500),
  -- Llegó con el campo trampa del formulario relleno: nunca se aprueba sola.
  trampa          boolean not null default false,
  -- null con `resuelta_en` puesta = la aprobó la regla de la comunidad (modo auto).
  resuelta_por    uuid,
  resuelta_en     timestamptz,
  creada_en       timestamptz not null default now(),
  actualizada_en  timestamptz not null default now(),
  constraint startups_solicitudes_resuelta check ((estado = 'pendiente') = (resuelta_en is null)),
  constraint startups_solicitudes_motivo check (motivo_rechazo is null or estado = 'rechazada')
);
-- La misma dirección no pide dos veces para el mismo dominio. Distintas
-- direcciones de la misma empresa sí (el correo no está verificado: la primera
-- no puede dejar fuera a la de verdad); el emisor las ve juntas en la cola, y
-- «una vez por empresa» lo cierra la invitación (una viva por dominio).
create unique index if not exists startups_solicitudes_dominio_correo
  on bvsala.startups_solicitudes (dominio, email);
create index if not exists startups_solicitudes_por_estado
  on bvsala.startups_solicitudes (estado, creada_en desc);
create index if not exists startups_solicitudes_por_comunidad
  on bvsala.startups_solicitudes (comunidad_id);

drop trigger if exists startups_solicitudes_actualizada on bvsala.startups_solicitudes;
create trigger startups_solicitudes_actualizada
  before update on bvsala.startups_solicitudes
  for each row execute function bvsala.startups_tocar_actualizada();

-- ---------------------------------------------------------------------------
-- Las invitaciones (el correo con el enlace personal).
-- ---------------------------------------------------------------------------
create table if not exists bvsala.startups_invitaciones (
  id              uuid primary key default gen_random_uuid(),
  comunidad_id    uuid not null references bvsala.startups_comunidades(id) on delete restrict,
  solicitud_id    uuid references bvsala.startups_solicitudes(id) on delete set null,
  empresa         text not null check (char_length(empresa) between 1 and 120),
  dominio         text not null check (char_length(dominio) between 4 and 253 and dominio ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$'),
  -- Hace falta para mandar y reenviar. No sale nunca en el registro.
  email           text not null check (char_length(email) <= 254 and email ~ '^[^[:space:]@]+@[^[:space:]@]+$'),
  idioma          text not null default 'en' check (idioma in ('en', 'es', 'ca', 'fr', 'it', 'de', 'pt', 'tr', 'nl', 'pl', 'id', 'vi')),
  -- `caducada` se deduce al leer (enviada + caduca_en pasada); se admite por si
  -- un día se guarda. `programada`: retenida por D8 hasta el 1-1-2027.
  -- `enviando`: el envío reservado (el vale nuevo ya es el vigente).
  estado          text not null default 'pendiente'
                  check (estado in ('pendiente', 'programada', 'enviando', 'enviada', 'activada', 'caducada', 'revocada')),
  -- El vale VIGENTE (su id): el ÚNICO de esta invitación que activa algo.
  vale_id         text check (vale_id is null or vale_id ~ '^[A-Za-z0-9_-]{16,64}$'),
  vale_emitido_en timestamptz,
  caduca_en       timestamptz,
  enviada_en      timestamptz,
  envios          integer not null default 0 check (envios >= 0),
  -- El motivo del último envío fallido (un código: `resend_429`, `sin_configurar`…).
  ultimo_error    text check (ultimo_error is null or ultimo_error ~ '^[a-z0-9_]{1,40}$'),
  activada_en     timestamptz,
  revocada_en     timestamptz,
  -- null = la aprobó sola la regla de la comunidad.
  creada_por      uuid,
  creada_en       timestamptz not null default now(),
  actualizada_en  timestamptz not null default now(),
  -- Sube con cada cambio: la consola escribe «si la versión sigue siendo N».
  version         integer not null default 0 check (version >= 0),
  constraint startups_invitaciones_con_vale check (
    estado not in ('enviando', 'enviada', 'activada', 'caducada') or (vale_id is not null and caduca_en is not null and vale_emitido_en is not null)
  ),
  constraint startups_invitaciones_enviada check (
    estado not in ('enviada', 'activada', 'caducada') or enviada_en is not null
  ),
  constraint startups_invitaciones_activada check ((estado = 'activada') = (activada_en is not null)),
  constraint startups_invitaciones_revocada check ((estado = 'revocada') = (revocada_en is not null))
);
-- Una invitación viva por empresa (dominio). Revocar libera el dominio.
create unique index if not exists startups_invitaciones_un_dominio_vivo
  on bvsala.startups_invitaciones (dominio) where estado <> 'revocada';
create unique index if not exists startups_invitaciones_una_por_solicitud
  on bvsala.startups_invitaciones (solicitud_id) where solicitud_id is not null and estado <> 'revocada';
-- Un vale es el vigente de UNA invitación como mucho; el checkout lo busca por aquí.
create unique index if not exists startups_invitaciones_vale_vigente
  on bvsala.startups_invitaciones (vale_id) where vale_id is not null;
create index if not exists startups_invitaciones_por_estado
  on bvsala.startups_invitaciones (estado, creada_en desc);
create index if not exists startups_invitaciones_por_comunidad
  on bvsala.startups_invitaciones (comunidad_id);

drop trigger if exists startups_invitaciones_actualizada on bvsala.startups_invitaciones;
create trigger startups_invitaciones_actualizada
  before update on bvsala.startups_invitaciones
  for each row execute function bvsala.startups_tocar_actualizada();

-- ---------------------------------------------------------------------------
-- El registro de la consola: quién, qué y cuándo. Sin correos.
-- ---------------------------------------------------------------------------
create table if not exists bvsala.startups_eventos (
  id              bigint generated always as identity primary key,
  creado_en       timestamptz not null default now(),
  -- El usuario que lo hizo; null = el formulario público o la regla automática.
  actor           uuid,
  accion          text not null check (accion ~ '^[a-z_]{3,40}$'),
  comunidad_id    uuid references bvsala.startups_comunidades(id) on delete set null,
  solicitud_id    uuid references bvsala.startups_solicitudes(id) on delete set null,
  invitacion_id   uuid references bvsala.startups_invitaciones(id) on delete set null,
  -- Códigos, dominios, ids y cuentas. NUNCA una dirección de correo: sin «@».
  detalle         jsonb not null default '{}'::jsonb
                  check (jsonb_typeof(detalle) = 'object' and octet_length(detalle::text) <= 2000 and position('@' in detalle::text) = 0)
);
create index if not exists startups_eventos_por_fecha
  on bvsala.startups_eventos (creado_en desc);

-- ---------------------------------------------------------------------------
-- Privilegios: solo el service role, y el registro solo crece.
-- ---------------------------------------------------------------------------
alter table bvsala.startups_comunidades  enable row level security;
alter table bvsala.startups_solicitudes  enable row level security;
alter table bvsala.startups_invitaciones enable row level security;
alter table bvsala.startups_eventos      enable row level security;

revoke all on bvsala.startups_comunidades  from anon, authenticated, service_role;
revoke all on bvsala.startups_solicitudes  from anon, authenticated, service_role;
revoke all on bvsala.startups_invitaciones from anon, authenticated, service_role;
revoke all on bvsala.startups_eventos      from anon, authenticated, service_role;

grant select, insert, update on bvsala.startups_comunidades  to service_role;
grant select, insert, update on bvsala.startups_solicitudes  to service_role;
grant select, insert, update on bvsala.startups_invitaciones to service_role;
grant select, insert         on bvsala.startups_eventos      to service_role;

revoke all on function bvsala.startups_tocar_actualizada() from public, anon, authenticated;
