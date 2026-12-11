-- School calendars from a school website's link, and feeds that cover a
-- rolling window (hotfix-calendar-source, 2026-12-10).
--
-- Part 1. save_school_calendar also takes a calendar link (https://...), not
-- only a Google Calendar ID. The link is stored in google_calendar_id (an
-- internal name; up to 300 characters already) with source 'google': the
-- daily sync, "Sync now", switching and copying last year all work on it
-- unchanged. No new column, no change to any table.
--
-- Part 2. A school website's export often covers only a window (Pacifica
-- Christian's starts about two months back). Each sync replaced every synced
-- day, so past days dropped off as the window moved. Now a synced day before
-- today (in the calendar's zone) that the feed no longer has is kept; a past
-- day the feed still has is updated as before; today and later work as now.
--
-- Both are "create or replace" with the same signatures: grants and callers
-- are unchanged.

-- Part 1 ------------------------------------------------------------------------

create or replace function public.save_school_calendar(
  p_school_year text,
  p_source text,
  p_google_calendar_id text,
  p_time_zone text,
  p_first_day date default null,
  p_last_day date default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_old public.school_calendars;
  v_id  uuid;
  v_gid text := nullif(btrim(coalesce(p_google_calendar_id, '')), '');
begin
  if p_school_year is null or p_school_year !~ '^[0-9]{4}-[0-9]{2}$' then
    raise exception 'mastery_lab: a school year like 2026-27' using errcode = '22023';
  end if;
  if p_source is null or p_source not in ('google', 'manual') then
    raise exception 'mastery_lab: unknown calendar source' using errcode = '22023';
  end if;
  -- A Google Calendar ID, or (new) a school website's calendar link: https,
  -- no user:password@, at most 300 characters (the column's limit). The app
  -- fetches a link only under lib/safe-fetch.ts's rules.
  if p_source = 'google' and (v_gid is null or (v_gid !~ '^[^\s/?#]{1,200}@[^\s/?#]{1,100}$'
                                                and v_gid !~ '^https://[^\s/?#@]+(/[^\s]*)?$')) then
    raise exception 'mastery_lab: that doesn''t look like a Calendar ID or a calendar link' using errcode = '22023';
  end if;
  if not private.valid_time_zone(p_time_zone) then
    raise exception 'mastery_lab: unknown time zone' using errcode = '22023';
  end if;
  if p_first_day is not null and p_last_day is not null and p_first_day > p_last_day then
    raise exception 'mastery_lab: the first day of school must be before the last' using errcode = '22023';
  end if;

  select * into v_old from public.school_calendars c where c.teacher_id = v_uid and c.school_year = p_school_year for update;
  if v_old.id is null then
    insert into public.school_calendars (teacher_id, school_year, source, google_calendar_id, time_zone, first_day, last_day)
    values (v_uid, p_school_year, p_source, case when p_source = 'google' then v_gid end, p_time_zone, p_first_day, p_last_day)
    returning id into v_id;
    return v_id;
  end if;

  if (p_source = 'google') is distinct from (v_old.source = 'google')
     or (p_source = 'google' and v_gid is distinct from v_old.google_calendar_id) then
    delete from public.school_days d where d.school_calendar_id = v_old.id and d.source = 'calendar';
    update public.school_calendars c
       set synced_at = null, sync_error = null, sync_failed_since = null, ignored_events = '[]'::jsonb
     where c.id = v_old.id;
  end if;
  update public.school_calendars c
     set source = p_source, google_calendar_id = case when p_source = 'google' then v_gid end,
         time_zone = p_time_zone,
         first_day = coalesce(p_first_day, c.first_day), last_day = coalesce(p_last_day, c.last_day)
   where c.id = v_old.id;
  return v_old.id;
end;
$$;

-- Part 2 ------------------------------------------------------------------------

create or replace function private.apply_calendar_sync(p_calendar_id uuid, p_events jsonb, p_time_zone text)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_cal     public.school_calendars;
  v_before  jsonb;
  v_changed date[];
  v_moves   integer;
  v_days    integer;
begin
  select * into v_cal from public.school_calendars c where c.id = p_calendar_id for update;
  if p_events is null or jsonb_typeof(p_events) <> 'array' or jsonb_array_length(p_events) > 5000 then
    raise exception 'mastery_lab: the calendar has too many events' using errcode = '22023';
  end if;

  create temporary table if not exists pg_temp.sync_events (date date, title text, uid text) on commit drop;
  truncate pg_temp.sync_events;
  insert into pg_temp.sync_events (date, title, uid)
  select (e->>'date')::date, left(private.day_title(e->>'title'), 200), left(e->>'uid', 500)
    from jsonb_array_elements(p_events) e
   where private.day_title(e->>'title') is not null and e->>'date' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$';

  -- What each date resolved to before, to tell which dates changed.
  select coalesce(jsonb_object_agg(d.date::text, d.day_type_id), '{}'::jsonb) into v_before
    from public.school_days d where d.school_calendar_id = v_cal.id and d.source = 'calendar';

  -- New kinds of day.
  insert into public.day_types (school_calendar_id, title, base, color)
  select v_cal.id, t.title, private.day_title_base(t.title), null
    from (select distinct e.title from pg_temp.sync_events e
           where e.title ~* '^day ' or e.title = any (v_cal.extra_day_titles)) t
   order by t.title
  on conflict (school_calendar_id, title) do nothing;
  update public.day_types d set color = private.next_day_type_color(v_cal.id, d.title)
   where d.school_calendar_id = v_cal.id and d.color is null and d.title not in ('Day A', 'Day B');

  -- A feed that only covers a window (a school website's "export" link often
  -- starts a couple of months back) must not wipe the past: a day before
  -- today, in the calendar's zone, that the feed no longer has is kept.
  delete from public.school_days d
   where d.school_calendar_id = v_cal.id and d.source = 'calendar'
     and (d.date >= (now() at time zone v_cal.time_zone)::date
          or exists (select 1 from pg_temp.sync_events e where e.date = d.date));
  -- One day event per date: Q11, the more specific title (the longest sharing
  -- the base of the others), then the first by title; the rest are flagged.
  insert into public.school_days (school_calendar_id, date, source, day_type_id, event_uid, event_title, other_titles)
  select v_cal.id, x.date, 'calendar', dt.id, x.uid, x.title,
         coalesce((select array_agg(distinct o.title order by o.title) from pg_temp.sync_events o
                    where o.date = x.date and o.title <> x.title
                      and (o.title ~* '^day ' or o.title = any (v_cal.extra_day_titles))), '{}')
    from (select distinct on (e.date) e.date, e.title, e.uid
            from pg_temp.sync_events e
           where e.title ~* '^day ' or e.title = any (v_cal.extra_day_titles)
           order by e.date, char_length(e.title) desc, e.title) x
    join public.day_types dt on dt.school_calendar_id = v_cal.id and dt.title = x.title;
  get diagnostics v_days = row_count;

  update public.day_types d
     set in_use = exists (select 1 from public.school_days s where s.day_type_id = d.id)
   where d.school_calendar_id = v_cal.id;

  select array_agg(x.date order by x.date) into v_changed
    from (select s.date from public.school_days s
           where s.school_calendar_id = v_cal.id and s.source = 'calendar'
             and (v_before->>(s.date::text)) is distinct from s.day_type_id::text
          union
          select k::date from jsonb_object_keys(v_before) k
           where not exists (select 1 from public.school_days s
                              where s.school_calendar_id = v_cal.id and s.source = 'calendar' and s.date = k::date)) x;

  update public.school_calendars c
     set ignored_events = coalesce((
           select jsonb_agg(jsonb_build_object('title', i.title, 'days', i.n) order by i.n desc, i.title)
             from (select e.title, count(distinct e.date) as n from pg_temp.sync_events e
                    where not (e.title ~* '^day ' or e.title = any (v_cal.extra_day_titles))
                    group by e.title order by count(distinct e.date) desc, e.title limit 50) i), '[]'::jsonb),
         first_day = coalesce(c.first_day, (select min(s.date) from public.school_days s
                                             where s.school_calendar_id = c.id and s.source = 'calendar')),
         last_day = coalesce(c.last_day, (select max(s.date) from public.school_days s
                                           where s.school_calendar_id = c.id and s.source = 'calendar')),
         -- The feed's zone is taken on the first sync only; after that it's the teacher's to change.
         time_zone = case when c.synced_at is null and private.valid_time_zone(p_time_zone) then p_time_zone else c.time_zone end,
         synced_at = now(), sync_error = null, sync_failed_since = null
   where c.id = v_cal.id;

  select count(*) into v_moves from private.calendar_moves(v_cal.id) m where m.state in ('move', 'earlier');
  if v_moves > 0 and coalesce(cardinality(v_changed), 0) > 0 then
    insert into public.calendar_changes (school_calendar_id, dates)
    values (v_cal.id, v_changed)
    on conflict (school_calendar_id) where status = 'pending'
    do update set dates = (select array_agg(distinct d order by d) from unnest(public.calendar_changes.dates || excluded.dates) d),
                  detected_at = now();
  end if;

  return jsonb_build_object('days', v_days, 'changed_dates', coalesce(to_jsonb(v_changed), '[]'::jsonb), 'moves', v_moves);
end;
$$;
