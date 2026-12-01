-- =============================================================================
-- Minimal stand-in for the parts of Supabase the Mastery Lab migrations depend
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
  created_at          timestamptz default now(),
  updated_at          timestamptz default now()
);
alter table auth.users owner to supabase_auth_admin;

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
-- plus INSERT so test fixtures can create users.
grant select, insert, references, trigger on auth.users to postgres;

grant usage on schema public to anon, authenticated, service_role;
alter default privileges for role postgres in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges for role postgres in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges for role postgres in schema public grant all on functions to anon, authenticated, service_role;
