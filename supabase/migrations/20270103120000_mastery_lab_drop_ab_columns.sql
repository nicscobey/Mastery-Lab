-- Removes two unused columns: day_types.base and school_periods.meets.
--
-- They held the school calendar's first, A/B-only rotation. Nothing has read
-- or written them since the weekday-times change (20261220140000), where a kind
-- of day's parent and its times replaced them. They were kept so the code live
-- during that deploy kept working.
--
-- It can't be undone: what the columns held goes with them. The check below
-- stops if any function or view still names them.
do $$
declare
  v_found text;
begin
  select string_agg(x.name, ', ') into v_found
    from (
      select p.oid::regprocedure::text as name
        from pg_catalog.pg_proc p
       where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace)
         and (p.prosrc ~ '\mschool_periods\M' and p.prosrc ~ '\mmeets\M'
              or p.prosrc ~ '\mday_types\M' and p.prosrc ~ '\mbase\M')
    ) x;
  if v_found is not null then
    raise exception 'still used by %', v_found;
  end if;
end
$$;

-- No cascade: a view or key that depends on one stops the migration.
alter table public.day_types drop column base;
alter table public.school_periods drop column meets;
