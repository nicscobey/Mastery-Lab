-- =============================================================================
-- Minimal stand-in for the parts of Supabase the STEMwise migrations depend
-- on. Used ONLY by the embedded test server (lib/embedded.mjs); never applied
-- to a Supabase project. Run as the superuser "supabase_admin".
--
-- Mirrors Supabase where it matters for these tests:
--   * "postgres" is NOT a superuser (CREATEDB, CREATEROLE, BYPASSRLS) and owns
--     the migrated objects, as on Supabase.
--   * anon / authenticated / service_role exist and are granted to postgres.
--   * auth.users is owned by supabase_auth_admin; auth.uid() reads the JWT
--     claims exactly like Supabase's definition.
--   * Supabase's default privileges for objects postgres creates in "public"
--     (which the migrations must neutralise) are reproduced.
-- =============================================================================

create role anon nologin noinherit;
create role authenticated nologin noinherit;
create role service_role nologin noinherit bypassrls;
create role supabase_auth_admin nologin noinherit createrole;
create role postgres login password 'postgres' createdb createrole bypassrls;

grant anon, authenticated, service_role to postgres;
-- Test-only: lets the suite fire the sign-up trigger the way Supabase Auth does.
grant supabase_auth_admin to postgres;

alter database mastery_lab_test owner to postgres;
alter schema public owner to postgres;

create schema extensions authorization postgres;
create extension pgcrypto with schema extensions;
grant usage on schema extensions to anon, authenticated, service_role;

create schema auth authorization supabase_auth_admin;
create table auth.users (
  instance_id         uuid,
  id                  uuid primary key,
  aud                 varchar(255),
  role                varchar(255),
  email               varchar(255) unique,
  email_confirmed_at  timestamptz,
  raw_user_meta_data  jsonb,
  encrypted_password  varchar(255),
  raw_app_meta_data   jsonb,
  confirmation_token  varchar(255),
  recovery_token      varchar(255),
  email_change        varchar(255),
  email_change_token_new varchar(255),
  last_sign_in_at     timestamptz,
  banned_until        timestamptz,
  created_at          timestamptz default now(),
  updated_at          timestamptz default now()
);
alter table auth.users owner to supabase_auth_admin;
-- A person's sign-ins, and the ways they can sign in (Admin › People).
create table auth.sessions (
  id           uuid primary key,
  user_id      uuid not null references auth.users (id) on delete cascade,
  created_at   timestamptz,
  updated_at   timestamptz,
  refreshed_at timestamp
);
alter table auth.sessions owner to supabase_auth_admin;
create table auth.identities (
  id            uuid primary key default gen_random_uuid(),
  provider_id   text not null,
  user_id       uuid not null references auth.users (id) on delete cascade,
  identity_data jsonb not null,
  provider      text not null,
  updated_at    timestamptz
);
alter table auth.identities owner to supabase_auth_admin;

create function auth.uid() returns uuid
language sql stable
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid
$$;
alter function auth.uid() owner to supabase_auth_admin;

grant usage on schema auth to anon, authenticated, service_role, postgres;
grant execute on function auth.uid() to anon, authenticated, service_role, postgres;
-- What the migrations need from auth.users (FK, trigger, reading the email)
-- plus INSERT so test fixtures can create users, and UPDATE for the Test
-- student's password (postgres has both on Supabase).
grant select, insert, update, references, trigger on auth.users to postgres;
grant select, insert, update, delete on auth.sessions, auth.identities to postgres;

grant usage on schema public to anon, authenticated, service_role;
alter default privileges for role postgres in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges for role postgres in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges for role postgres in schema public grant all on functions to anon, authenticated, service_role;

-- Realtime (phase 8b): realtime.messages with RLS on and Supabase's grants,
-- realtime.topic() as Supabase defines it, and a realtime.send() that only
-- stores the message (so tests can read what would have been broadcast).
-- On Supabase the table belongs to supabase_realtime_admin, and postgres may
-- still add policies to it; here postgres owns it, which allows the same.
create schema realtime authorization postgres;
create table realtime.messages (
  id           uuid not null default gen_random_uuid(),
  topic        text not null,
  extension    text not null,
  payload      jsonb,
  event        text,
  private      boolean default false,
  inserted_at  timestamp not null default timezone('utc', clock_timestamp())
);
alter table realtime.messages owner to postgres;
alter table realtime.messages enable row level security;
grant usage on schema realtime to anon, authenticated, service_role;
grant select, insert, update on realtime.messages to anon, authenticated, service_role;

create function realtime.topic() returns text
language sql stable
as $$
  select nullif(current_setting('realtime.topic', true), '')::text;
$$;
alter function realtime.topic() owner to postgres;

create function realtime.send(payload jsonb, event text, topic text, private boolean default true) returns void
language sql
as $$
  insert into realtime.messages (topic, extension, payload, event, private) values (topic, 'broadcast', payload, event, private);
$$;
alter function realtime.send(jsonb, text, text, boolean) owner to postgres;
grant execute on function realtime.topic() to anon, authenticated, service_role;

-- Storage (Canvas course import, question pictures): the two tables and one
-- helper the migrations use, with Supabase's grants and row security on. On
-- Supabase the tables belong to supabase_storage_admin, and postgres may
-- still add policies. `metadata` holds the file's size, as Supabase's does.
create schema storage authorization postgres;
create table storage.buckets (
  id                  text primary key,
  name                text not null,
  public              boolean default false,
  file_size_limit     bigint,
  allowed_mime_types  text[]
);
create table storage.objects (
  id         uuid primary key default gen_random_uuid(),
  bucket_id  text references storage.buckets (id),
  name       text,
  metadata   jsonb,
  created_at timestamptz default now(),
  unique (bucket_id, name)
);
alter table storage.buckets owner to postgres;
alter table storage.objects owner to postgres;
alter table storage.buckets enable row level security;
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[]
language sql immutable
as $$
  select (string_to_array(name, '/'))[1 : array_length(string_to_array(name, '/'), 1) - 1];
$$;
alter function storage.foldername(text) owner to postgres;
grant usage on schema storage to anon, authenticated, service_role;
grant select, insert, update, delete on storage.objects to anon, authenticated, service_role;
grant execute on function storage.foldername(text) to anon, authenticated, service_role;
