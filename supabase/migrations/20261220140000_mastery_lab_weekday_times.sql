-- Kinds of day for any school's schedule (2026-12-10, branch
-- calendar-weekday-times; docs/due-days-design.md §2.2–2.4).
--
-- 1. Bell times by weekday. A kind of day has sets of times: the default
--    ("Every weekday") and optional sets for some weekdays (one set can
--    cover several, e.g. Mon & Fri). A date uses its kind of day's set for
--    that weekday, else the default (private.day_times). A period meets on
--    a date only if that date's times include it.
-- 2. No Day A / Day B in the database. A kind of day whose title is
--    "<another kind> - <anything>" ("Day B - Pep Rally", "Day 3 - Minimum
--    Day", "Red - Late Start") has that kind as its parent and borrows its
--    times (flagged) until its own are set. private.day_title_base,
--    private.guess_period_meets and private.next_day_type_color go;
--    day_types.base and school_periods.meets are no longer used but stay
--    until a later migration, so the code live before this deploy keeps
--    working while the new code rolls out.
-- 3. calendars_to_sync also returns each calendar's kinds of day, so the
--    daily sync can count timed events whose title starts with one.
--
-- Existing times become each kind of day's default set; nothing else moves.

-- -----------------------------------------------------------------------------
-- 1. Tables
-- -----------------------------------------------------------------------------

alter table public.day_types add column parent_id uuid references public.day_types (id) on delete set null;
create index day_types_parent_idx on public.day_types (parent_id);
comment on column public.day_types.parent_id is
  'The kind of day this one starts with ("Day B" for "Day B - Pep Rally"): its times are borrowed until this one has its own.';
comment on column public.day_types.base is 'Unused since 20261220140000 (see parent_id); to be dropped.';
comment on column public.school_periods.meets is 'Unused since 20261220140000; to be dropped.';

-- ISO weekdays, sorted, no repeats; null when one isn't 1-7.
create function private.weekdays_of(p_days integer[])
returns smallint[]
language sql
immutable
set search_path = ''
as $$
  select case when p_days is null then '{}'::smallint[]
              when exists (select 1 from unnest(p_days) w where w is null or w not between 1 and 7) then null
              else coalesce((select array_agg(distinct w::smallint order by w::smallint) from unnest(p_days) w), '{}') end;
$$;

create function private.valid_weekdays(p_days smallint[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_days is not null and p_days = private.weekdays_of(p_days::integer[]);
$$;

create function private.weekday_name(p_day integer)
returns text
language sql
immutable
set search_path = ''
as $$
  select (array['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'])[p_day];
$$;

-- A kind of day's sets of bell times: weekdays '{}' is the default ("Every
-- weekday"); the others hold the weekdays with their own times. A set with no
-- times means no period meets on those days.
create table public.day_type_time_sets (
  id           uuid primary key default gen_random_uuid(),
  day_type_id  uuid not null references public.day_types (id) on delete cascade,
  weekdays     smallint[] not null default '{}' check (private.valid_weekdays(weekdays)),
  created_at   timestamptz not null default now(),
  constraint day_type_time_sets_unique unique (day_type_id, weekdays)
);
alter table public.day_type_time_sets enable row level security;
create policy day_type_time_sets_select on public.day_type_time_sets
  for select to authenticated
  using (exists (select 1 from public.day_types d join public.school_calendars c on c.id = d.school_calendar_id
                  where d.id = day_type_id and c.teacher_id = (select auth.uid())));
revoke all on public.day_type_time_sets from anon, authenticated, service_role;
grant select on public.day_type_time_sets to authenticated;

-- Today's times become each kind of day's default set.
alter table public.day_type_times add column set_id uuid references public.day_type_time_sets (id) on delete cascade;
insert into public.day_type_time_sets (day_type_id)
select d.id from public.day_types d
 where d.times_set_at is not null or exists (select 1 from public.day_type_times t where t.day_type_id = d.id);
update public.day_type_times t set set_id = s.id
  from public.day_type_time_sets s where s.day_type_id = t.day_type_id and s.weekdays = '{}';
alter table public.day_type_times alter column set_id set not null;
alter table public.day_type_times drop constraint day_type_times_pkey;
alter table public.day_type_times add primary key (set_id, school_period_id);
create index day_type_times_day_type_idx on public.day_type_times (day_type_id);


-- -----------------------------------------------------------------------------
-- 2. Kinds of day: parents, colors, which titles are days
-- -----------------------------------------------------------------------------

-- Each kind of day's parent: the longest other kind of day its title starts
-- with, followed by " - " (titles are already normalized by private.day_title).
create function private.set_day_type_parents(p_calendar_id uuid)
returns void
language sql
set search_path = ''
as $$
  update public.day_types d
     set parent_id = (select p.id from public.day_types p
                       where p.school_calendar_id = d.school_calendar_id and p.id <> d.id
                         and char_length(d.title) > char_length(p.title) + 3
                         and lower(left(d.title, char_length(p.title) + 3)) = lower(p.title) || ' - '
                       order by char_length(p.title) desc, p.title
                       limit 1)
   where d.school_calendar_id = p_calendar_id;
$$;

-- The calendar dot: a kind of day with a parent (a special day) gets the next
-- palette color; a kind of its own ("Day A", "Day 3", "Red") gets none.
create function private.color_day_types(p_calendar_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_n  integer;
  v_id uuid;
begin
  select count(*) into v_n from public.day_types d where d.school_calendar_id = p_calendar_id and d.color is not null;
  for v_id in
    select d.id from public.day_types d
     where d.school_calendar_id = p_calendar_id and d.color is null and d.parent_id is not null
     order by d.first_seen_at, d.title
  loop
    update public.day_types d set color = (private.course_colors())[(v_n % 8) + 1] where d.id = v_id;
    v_n := v_n + 1;
  end loop;
end;
$$;

-- Whether an event title is a school day: "Day …", a title the teacher
-- counts as a kind of day, or "<kind of day> - <anything>".
create function private.is_day_title(p_cal public.school_calendars, p_title text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_title ~* '^day '
      or p_title = any (p_cal.extra_day_titles)
      or exists (select 1 from unnest(p_cal.extra_day_titles) x(t)
                  where lower(left(p_title, char_length(x.t) + 3)) = lower(x.t) || ' - ')
      or exists (select 1 from public.day_types k
                  where k.school_calendar_id = p_cal.id and lower(left(p_title, char_length(k.title) + 3)) = lower(k.title) || ' - ');
$$;

select private.set_day_type_parents(c.id) from public.school_calendars c;


-- -----------------------------------------------------------------------------
-- 3. Reading a date's times
-- -----------------------------------------------------------------------------

-- The bell times on a date of a kind of day: the kind's own or, failing that,
-- the nearest parent's (provisional). Within a kind: its set for that
-- weekday, else its default set; a kind with neither passes to its parent. A
-- chosen set with no times means no period meets.
create function private.day_times(p_day_type_id uuid, p_date date)
returns table (school_period_id uuid, starts_at time, ends_at time, times_day_type_id uuid, provisional boolean)
language sql
stable
set search_path = ''
as $$
  with recursive chain (id, depth) as (
    select p_day_type_id, 0
    union all
    select d.parent_id, c.depth + 1
      from chain c join public.day_types d on d.id = c.id
     where d.parent_id is not null and c.depth < 20
  ), pick as (
    select c.id, c.depth, s.id as set_id
      from chain c join public.day_type_time_sets s on s.day_type_id = c.id
     where extract(isodow from p_date)::smallint = any (s.weekdays) or s.weekdays = '{}'
     order by c.depth, cardinality(s.weekdays) = 0, s.id
     limit 1
  )
  select t.school_period_id, t.starts_at, t.ends_at, pick.id, pick.depth > 0
    from pick join public.day_type_times t on t.set_id = pick.set_id;
$$;

create or replace function private.period_meeting(p_class_id uuid, p_on_date date)
returns table (meets_on date, starts_at timestamptz, ends_at timestamptz, provisional boolean,
               day_type_id uuid, day_title text, time_zone text)
language plpgsql
stable
set search_path = ''
as $$
declare
  v_sp   uuid;
  v_cal  public.school_calendars;
  v_date date := p_on_date;
  v_end  date;
  v_type uuid;
  v_t    record;
begin
  select c.school_period_id into v_sp from public.classes c where c.id = p_class_id;
  if v_sp is null or p_on_date is null then
    return;
  end if;
  select sc.* into v_cal from public.school_calendars sc
    join public.school_periods sp on sp.school_calendar_id = sc.id
   where sp.id = v_sp;
  v_end := coalesce(v_cal.last_day, p_on_date + 366);
  while v_date <= v_end loop
    v_type := private.school_day_type(v_cal.id, v_date);
    if v_type is not null then
      select x.times_day_type_id, x.provisional, x.starts_at, x.ends_at into v_t
        from private.day_times(v_type, v_date) x
       where x.school_period_id = v_sp;
      if found then
        meets_on := v_date;
        starts_at := (v_date + v_t.starts_at) at time zone v_cal.time_zone;
        ends_at := (v_date + v_t.ends_at) at time zone v_cal.time_zone;
        provisional := v_t.provisional;
        day_type_id := v_type;
        day_title := (select d.title from public.day_types d where d.id = v_type);
        time_zone := v_cal.time_zone;
        return next;
        return;
      end if;
    end if;
    v_date := v_date + 1;
  end loop;
end;
$$;

drop function private.day_type_times_of(uuid);


-- -----------------------------------------------------------------------------
-- 4. Setting times; kinds of day by hand; copying last year
-- -----------------------------------------------------------------------------

drop function public.save_day_type_times(uuid, jsonb, uuid);

-- A kind of day's bell times for some weekdays (p_weekdays, ISO 1 = Monday
-- … 7 = Sunday; empty = "Every weekday", the default set). p_times is
-- [{"period": "Period 3", "starts_at": "09:55", "ends_at": "10:45"}]; a
-- period missing from the set doesn't meet on those days. A weekday belongs
-- to at most one set of a kind of day. p_replaces: the weekdays the set had
-- before, when the teacher changed them. Returns the calendar id.
create function public.save_day_type_times(
  p_day_type_id uuid,
  p_times jsonb,
  p_copied_from_id uuid default null,
  p_weekdays integer[] default '{}',
  p_replaces integer[] default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_d   public.day_types := private.my_day_type(p_day_type_id);
  v_row jsonb;
  v_name text;
  v_sp  uuid;
  v_pos integer;
  v_w   smallint[] := private.weekdays_of(p_weekdays);
  v_set uuid;
  v_taken text;
begin
  if v_w is null then
    raise exception 'mastery_lab: weekdays are 1 (Monday) to 7 (Sunday)' using errcode = '22023';
  end if;
  if p_times is null or jsonb_typeof(p_times) <> 'array' or jsonb_array_length(p_times) > 30 then
    raise exception 'mastery_lab: at most 30 periods' using errcode = '22023';
  end if;
  if p_copied_from_id is not null and (private.my_day_type(p_copied_from_id)).school_calendar_id <> v_d.school_calendar_id then
    perform private.deny();
  end if;
  -- Editing a set can change its weekdays: the set it was is replaced.
  if p_replaces is not null then
    delete from public.day_type_time_sets s
     where s.day_type_id = v_d.id and s.weekdays = private.weekdays_of(p_replaces) and s.weekdays <> v_w;
  end if;
  select string_agg(private.weekday_name(w), ', ' order by w) into v_taken
    from public.day_type_time_sets s cross join unnest(s.weekdays) w
   where s.day_type_id = v_d.id and s.weekdays <> v_w and w = any (v_w);
  if v_taken is not null then
    raise exception 'mastery_lab: % already has its own times on this kind of day', v_taken using errcode = '22023';
  end if;
  insert into public.day_type_time_sets (day_type_id, weekdays) values (v_d.id, v_w)
  on conflict (day_type_id, weekdays) do update set weekdays = excluded.weekdays
  returning id into v_set;
  delete from public.day_type_times t where t.set_id = v_set;
  for v_row in select * from jsonb_array_elements(p_times) loop
    v_name := btrim(regexp_replace(coalesce(v_row->>'period', ''), '\s+', ' ', 'g'));
    if v_name = '' or char_length(v_name) > 40 then
      raise exception 'mastery_lab: each row needs a period name' using errcode = '22023';
    end if;
    select sp.id into v_sp from public.school_periods sp
     where sp.school_calendar_id = v_d.school_calendar_id and lower(sp.name) = lower(v_name);
    if v_sp is null then
      select coalesce(max(sp.position), 0) + 1 into v_pos from public.school_periods sp
       where sp.school_calendar_id = v_d.school_calendar_id;
      insert into public.school_periods (school_calendar_id, name, position)
      values (v_d.school_calendar_id, v_name, v_pos) returning id into v_sp;
    end if;
    begin
      insert into public.day_type_times (day_type_id, set_id, school_period_id, starts_at, ends_at)
      values (v_d.id, v_set, v_sp, (v_row->>'starts_at')::time, (v_row->>'ends_at')::time);
    exception
      when unique_violation then
        raise exception 'mastery_lab: % is in the list twice', v_name using errcode = '22023';
      when check_violation then
        raise exception 'mastery_lab: % must start before it ends, between 5 AM and 10 PM', v_name using errcode = '22023';
      when invalid_datetime_format or datetime_field_overflow or not_null_violation then
        raise exception 'mastery_lab: % needs a start and end time', v_name using errcode = '22023';
    end;
  end loop;
  update public.day_types d set times_set_at = now(), copied_from_id = coalesce(p_copied_from_id, d.copied_from_id)
   where d.id = v_d.id;
  return v_d.school_calendar_id;
end;
$$;

-- Remove one set of a kind of day's times ("Every weekday" too). With no set
-- left the kind of day borrows its parent's times again, or is "Times not set".
create function public.delete_day_type_time_set(p_day_type_id uuid, p_weekdays integer[])
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_d public.day_types := private.my_day_type(p_day_type_id);
begin
  delete from public.day_type_time_sets s
   where s.day_type_id = v_d.id and s.weekdays = private.weekdays_of(p_weekdays);
  if not exists (select 1 from public.day_type_time_sets s where s.day_type_id = v_d.id) then
    update public.day_types d set times_set_at = null where d.id = v_d.id;
  end if;
  return v_d.school_calendar_id;
end;
$$;

create or replace function public.add_day_type(p_calendar_id uuid, p_title text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cal   public.school_calendars := private.my_calendar(p_calendar_id);
  v_title text := private.day_title(p_title);
  v_id    uuid;
begin
  if v_title is null or char_length(v_title) > 200 then
    raise exception 'mastery_lab: a name for the kind of day is required' using errcode = '22023';
  end if;
  if (select count(*) from public.day_types d where d.school_calendar_id = v_cal.id) >= 100 then
    raise exception 'mastery_lab: at most 100 kinds of day' using errcode = '22023';
  end if;
  if v_cal.source = 'google' and v_title !~* '^day ' then
    update public.school_calendars c
       set extra_day_titles = (select array_agg(distinct t) from unnest(c.extra_day_titles || v_title) t)
     where c.id = v_cal.id;
  end if;
  insert into public.day_types (school_calendar_id, title)
  values (v_cal.id, v_title)
  on conflict (school_calendar_id, title) do update set in_use = public.day_types.in_use
  returning id into v_id;
  perform private.set_day_type_parents(v_cal.id);
  perform private.color_day_types(v_cal.id);
  return v_id;
end;
$$;

create or replace function public.copy_last_year_calendar(p_school_year text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('teacher');
  v_prev public.school_calendars;
  v_id   uuid;
begin
  if p_school_year is null or p_school_year !~ '^[0-9]{4}-[0-9]{2}$' then
    raise exception 'mastery_lab: a school year like 2026-27' using errcode = '22023';
  end if;
  if exists (select 1 from public.school_calendars c where c.teacher_id = v_uid and c.school_year = p_school_year) then
    raise exception 'mastery_lab: that year already has a school calendar' using errcode = '23505';
  end if;
  select * into v_prev from public.school_calendars c
   where c.teacher_id = v_uid and c.school_year < p_school_year
   order by c.school_year desc limit 1;
  if v_prev.id is null then
    raise exception 'mastery_lab: no earlier school calendar to copy' using errcode = '22023';
  end if;
  insert into public.school_calendars (teacher_id, school_year, source, google_calendar_id, time_zone, extra_day_titles)
  values (v_uid, p_school_year, v_prev.source, v_prev.google_calendar_id, v_prev.time_zone, v_prev.extra_day_titles)
  returning id into v_id;
  insert into public.school_periods (school_calendar_id, name, position)
  select v_id, sp.name, sp.position from public.school_periods sp where sp.school_calendar_id = v_prev.id;
  insert into public.day_types (school_calendar_id, title, times_set_at, color, in_use)
  select v_id, d.title, d.times_set_at, d.color, false from public.day_types d where d.school_calendar_id = v_prev.id;
  perform private.set_day_type_parents(v_id);
  insert into public.day_type_time_sets (day_type_id, weekdays)
  select nd.id, s.weekdays
    from public.day_type_time_sets s
    join public.day_types od on od.id = s.day_type_id and od.school_calendar_id = v_prev.id
    join public.day_types nd on nd.school_calendar_id = v_id and nd.title = od.title;
  insert into public.day_type_times (day_type_id, set_id, school_period_id, starts_at, ends_at)
  select nd.id, ns.id, nsp.id, t.starts_at, t.ends_at
    from public.day_type_times t
    join public.day_type_time_sets os on os.id = t.set_id
    join public.day_types od on od.id = os.day_type_id and od.school_calendar_id = v_prev.id
    join public.day_types nd on nd.school_calendar_id = v_id and nd.title = od.title
    join public.day_type_time_sets ns on ns.day_type_id = nd.id and ns.weekdays = os.weekdays
    join public.school_periods osp on osp.id = t.school_period_id
    join public.school_periods nsp on nsp.school_calendar_id = v_id and nsp.name = osp.name;
  return v_id;
end;
$$;



-- -----------------------------------------------------------------------------
-- 5. The sync
-- -----------------------------------------------------------------------------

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
  insert into public.day_types (school_calendar_id, title)
  select v_cal.id, t.title
    from (select distinct e.title from pg_temp.sync_events e
           where private.is_day_title(v_cal, e.title)) t
   order by t.title
  on conflict (school_calendar_id, title) do nothing;
  -- "<kind> - <anything>" borrows that kind's times until its own are set.
  perform private.set_day_type_parents(v_cal.id);
  perform private.color_day_types(v_cal.id);

  -- A feed that only covers a window (a school website's "export" link often
  -- starts a couple of months back) must not wipe the past: a day before
  -- today, in the calendar's zone, that the feed no longer has is kept.
  delete from public.school_days d
   where d.school_calendar_id = v_cal.id and d.source = 'calendar'
     and (d.date >= (now() at time zone v_cal.time_zone)::date
          or exists (select 1 from pg_temp.sync_events e where e.date = d.date));
  -- One day event per date: Q11, the more specific title (the longest), then
  -- the first by title; the rest are flagged.
  insert into public.school_days (school_calendar_id, date, source, day_type_id, event_uid, event_title, other_titles)
  select v_cal.id, x.date, 'calendar', dt.id, x.uid, x.title,
         coalesce((select array_agg(distinct o.title order by o.title) from pg_temp.sync_events o
                    where o.date = x.date and o.title <> x.title
                      and private.is_day_title(v_cal, o.title)), '{}')
    from (select distinct on (e.date) e.date, e.title, e.uid
            from pg_temp.sync_events e
           where private.is_day_title(v_cal, e.title)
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
                    where not private.is_day_title(v_cal, e.title)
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

drop function public.calendars_to_sync(text);

create function public.calendars_to_sync(p_key text)
returns table (id uuid, google_calendar_id text, school_year text, first_day date, last_day date, day_titles text[])
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.check_calendar_sync_key(p_key);
  return query
  select c.id, c.google_calendar_id, c.school_year, c.first_day, c.last_day,
         coalesce((select array_agg(d.title order by d.title) from public.day_types d where d.school_calendar_id = c.id), '{}')
           || c.extra_day_titles
    from public.school_calendars c
   where c.source = 'google'
     and c.school_year = private.school_year_for((now() at time zone 'America/Los_Angeles')::date)
   order by c.synced_at nulls first, c.id
   limit 500;
end;
$$;

drop function private.guess_period_meets(uuid);
drop function private.next_day_type_color(uuid, text);
drop function private.day_title_base(text);


-- -----------------------------------------------------------------------------
-- 6. Privileges
-- -----------------------------------------------------------------------------

revoke all on function
  private.weekdays_of(integer[]),
  private.valid_weekdays(smallint[]),
  private.weekday_name(integer),
  private.set_day_type_parents(uuid),
  private.color_day_types(uuid),
  private.is_day_title(public.school_calendars, text),
  private.day_times(uuid, date),
  public.save_day_type_times(uuid, jsonb, uuid, integer[], integer[]),
  public.delete_day_type_time_set(uuid, integer[]),
  public.calendars_to_sync(text)
from public, anon, authenticated, service_role;

grant execute on function
  public.save_day_type_times(uuid, jsonb, uuid, integer[], integer[]),
  public.delete_day_type_time_set(uuid, integer[])
to authenticated;

-- The daily cron has no session: it refuses without the sync key.
grant execute on function public.calendars_to_sync(text) to anon;
