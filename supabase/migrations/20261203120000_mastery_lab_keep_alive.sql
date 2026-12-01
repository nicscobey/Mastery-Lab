-- =============================================================================
-- Mastery Lab — 17: keep-alive for the free Supabase plan
--
-- Approved change (2026-12-01): free projects pause after a week of low
-- activity. A daily Vercel Cron job (app/api/keep-alive) calls this function
-- with the publishable key, i.e. as `anon`, so the project sees one real
-- database request a day.
--
--   * public.keep_alive(): reads nothing, writes nothing, returns true.
--     SECURITY INVOKER, so it runs with anon's own (empty) privileges.
--   * The only thing `anon` can execute. Grants rule (design §8) becomes:
--     anon may execute keep_alive() and nothing else.
--
-- Unchanged: no table, view, sequence or private-schema access for anon;
-- authenticated's 52 RPCs; service_role still has nothing.
-- =============================================================================

create function public.keep_alive()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select true;
$$;

revoke all on function public.keep_alive() from public, anon, authenticated, service_role;
grant execute on function public.keep_alive() to anon;
