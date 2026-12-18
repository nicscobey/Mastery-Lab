-- Speed only: who can read or change what stays exactly the same.
--
-- Row security asks functions like private.can_read_review(id) about each
-- row. PostgreSQL assumes a function costs almost nothing, so it sometimes
-- ran one on every practice in the database to find a student's few. Home
-- then got slower with every practice anyone made (over 8 seconds, and an
-- error, with about 400), and one course import makes about 80. With a
-- realistic cost it looks up the student's own rows first.
--
-- "create or replace function" puts the cost back to the default, so a later
-- migration that replaces one of these needs `cost 5000` too
-- (supabase/tests/catalog.test.mjs checks).
do $$
declare
  v_function regprocedure;
begin
  for v_function in
    select distinct p.oid::regprocedure
      from pg_catalog.pg_proc p
      join pg_catalog.pg_policies pol
        on coalesce(pol.qual, '') || coalesce(pol.with_check, '') ~ ('private\.' || p.proname || '\(')
     where p.pronamespace = 'private'::regnamespace
  loop
    execute format('alter function %s cost 5000', v_function);
  end loop;
end
$$;
