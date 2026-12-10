-- =============================================================================
-- School calendar (docs/due-days-design.md Part C: C1 and C2; the "This moves
-- N due times" preview from §3.5). The assigning screens (Part D) are not
-- here: nothing in the app sets a due-day rule yet except set_item_due_day.
--
-- Additive: new tables, new nullable columns, new functions. No existing
-- function, trigger, policy or view changes.
--
--   1. Tables: school_calendars (one per teacher per school year),
--      school_periods, day_types, day_type_times, school_days (synced days
--      and teacher marks), calendar_changes, lab_deadline_changes; new columns
--      classes.school_period_id and due_day / due_rule on the three period
--      tables.
--   2. Reading a day: private.school_day_type, private.day_type_times_of,
--      private.period_meeting, and for teachers public.period_meeting and
--      public.next_class_meetings (America/Los_Angeles by default; every
--      conversion is done by Postgres with the calendar's IANA zone).
--   3. Setup and marking by hand (teacher RPCs).
--   4. The sync: the app reads the public iCal feed and hands the all-day
--      events to sync_school_calendar (as the teacher) or, for the daily cron,
--      to sync_school_calendar_by_key (anon, with CALENDAR_SYNC_KEY; only its
--      SHA-256 is stored, in private.calendar_sync_keys).
--   5. Due times that would move: calendar_moves, apply_calendar_moves,
--      keep_calendar_times, set_item_due_day.
--   6. Privileges.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. Tables
-- -----------------------------------------------------------------------------

create table public.school_calendars (
  id                 uuid primary key default gen_random_uuid(),
  teacher_id         uuid not null references public.profiles (id) on delete cascade,
  school_year        text not null check (school_year ~ '^[0-9]{4}-[0-9]{2}$'),
  source             text not null check (source in ('google', 'manual')),
  google_calendar_id text check (google_calendar_id is null or char_length(google_calendar_id) between 3 and 300),
  time_zone          text not null default 'America/Los_Angeles',
  first_day          date,
  last_day           date,
  -- Other all-day event titles the teacher counts as kinds of day (§2.2).
  extra_day_titles   text[] not null default '{}' check (cardinality(extra_day_titles) <= 50),
  -- From the last sync: [{"title", "days"}] of all-day events that aren't days.
  ignored_events     jsonb not null default '[]'::jsonb,
  synced_at          timestamptz,
  sync_error         text check (sync_error is null or char_length(sync_error) <= 500),
  sync_failed_since  timestamptz,
  created_at         timestamptz not null default now(),
  constraint school_calendars_one_per_year unique (teacher_id, school_year),
  constraint school_calendars_google_id check (source <> 'google' or google_calendar_id is not null),
  constraint school_calendars_days check (first_day is null or last_day is null or first_day <= last_day)
);

-- The slots in the bell schedule: "Period 1" … "Period 7", "Advisory".
create table public.school_periods (
  id                 uuid primary key default gen_random_uuid(),
  school_calendar_id uuid not null references public.school_calendars (id) on delete cascade,
  name               text not null check (char_length(btrim(name)) between 1 and 40),
  position           integer not null default 0,
  -- For display and the guess only: 'A' / 'B' when it only has times on that
  -- base day; null for both or unknown. The rule is always the times.
  meets              text check (meets in ('A', 'B')),
  constraint school_periods_name_unique unique (school_calendar_id, name)
);
create index school_periods_calendar_idx on public.school_periods (school_calendar_id);

-- One per distinct day title ("Day A", "Day B - Minimum Day").
create table public.day_types (
  id                 uuid primary key default gen_random_uuid(),
  school_calendar_id uuid not null references public.school_calendars (id) on delete cascade,
  title              text not null check (char_length(title) between 1 and 200),
  base               text check (base in ('A', 'B')),
  -- Null: a new kind of day, "set its times" (uses its base day meanwhile).
  times_set_at       timestamptz,
  copied_from_id     uuid references public.day_types (id) on delete set null,
  -- The calendar dot: special days get a palette color, plain Day A/B none.
  color              text check (color is null or color = any (private.course_colors())),
  first_seen_at      timestamptz not null default now(),
  -- Q13: false once no date uses it any more (kept with its times).
  in_use             boolean not null default true,
  constraint day_types_title_unique unique (school_calendar_id, title)
);
create index day_types_calendar_idx on public.day_types (school_calendar_id);

-- A school period's times on a kind of day; no row = it doesn't meet.
create table public.day_type_times (
  day_type_id        uuid not null references public.day_types (id) on delete cascade,
  school_period_id   uuid not null references public.school_periods (id) on delete cascade,
  starts_at          time not null,
  ends_at            time not null,
  primary key (day_type_id, school_period_id),
  constraint day_type_times_order check (starts_at < ends_at),
  -- 5 AM to 10 PM: never in a daylight saving gap or overlap.
  constraint day_type_times_hours check (starts_at >= time '05:00' and ends_at <= time '22:00')
);
create index day_type_times_period_idx on public.day_type_times (school_period_id);

-- One row per date with school from the sync, plus teacher marks (which win).
create table public.school_days (
  school_calendar_id uuid not null references public.school_calendars (id) on delete cascade,
  date               date not null,
  source             text not null check (source in ('calendar', 'teacher')),
  -- Null: no school (only a teacher mark).
  day_type_id        uuid references public.day_types (id) on delete cascade,
  event_uid          text check (event_uid is null or char_length(event_uid) <= 500),
  event_title        text check (event_title is null or char_length(event_title) <= 200),
  -- Q11: other day events on the same date (a mistake in the school's calendar).
  other_titles       text[] not null default '{}',
  -- A teacher row written by "Fill from the usual week" (refilling replaces
  -- these and skips hand marks).
  filled             boolean not null default false,
  primary key (school_calendar_id, date, source),
  constraint school_days_calendar_has_type check (source = 'teacher' or day_type_id is not null),
  constraint school_days_filled_by_teacher check (not filled or source = 'teacher')
);
create index school_days_day_type_idx on public.school_days (day_type_id);

-- A sync that would move due times (§3.5): pending until the teacher decides.
-- What moves is worked out again when shown (calendar_moves).
create table public.calendar_changes (
  id                 uuid primary key default gen_random_uuid(),
  school_calendar_id uuid not null references public.school_calendars (id) on delete cascade,
  detected_at        timestamptz not null default now(),
  dates              date[] not null default '{}',
  status             text not null default 'pending' check (status in ('pending', 'applied', 'kept')),
  decided_at         timestamptz,
  constraint calendar_changes_decided check ((status = 'pending') = (decided_at is null))
);
create index calendar_changes_calendar_idx on public.calendar_changes (school_calendar_id, status);
create unique index calendar_changes_one_pending on public.calendar_changes (school_calendar_id) where status = 'pending';

-- Labs get the same kind of log as practice's assignment_deadline_changes.
create table public.lab_deadline_changes (
  id                 bigint generated always as identity primary key,
  lab_assignment_id  uuid not null references public.lab_assignments (id) on delete cascade,
  teacher_id         uuid not null references public.profiles (id) on delete restrict,
  previous_due_at    timestamptz,
  new_due_at         timestamptz,
  reason             text not null check (char_length(btrim(reason)) between 1 and 1000),
  changed_at         timestamptz not null default now()
);
create index lab_deadline_changes_lab_idx on public.lab_deadline_changes (lab_assignment_id);
create index lab_deadline_changes_teacher_idx on public.lab_deadline_changes (teacher_id);

alter table public.classes add column school_period_id uuid references public.school_periods (id) on delete set null;
create index classes_school_period_idx on public.classes (school_period_id);

-- The rule a period row's time was made from (§2.5). Null or 'exact': never
-- moved by calendar changes. Homework: 'start_of_class' or 'end_of_day';
-- quizzes and tests: 'end_of_class' (opens at the start of class, closes at
-- the end).
alter table public.assignments add column due_day date, add column due_rule text,
  add constraint assignments_due_rule check (due_rule in ('start_of_class', 'end_of_day', 'exact')),
  add constraint assignments_due_day_rule check (due_rule is null or due_rule = 'exact' or due_day is not null);
alter table public.lab_assignments add column due_day date, add column due_rule text,
  add constraint lab_assignments_due_rule check (due_rule in ('start_of_class', 'end_of_day', 'exact')),
  add constraint lab_assignments_due_day_rule check (due_rule is null or due_rule = 'exact' or due_day is not null);
alter table public.assessment_assignments add column due_day date, add column due_rule text,
  add constraint assessment_assignments_due_rule check (due_rule in ('end_of_class', 'exact')),
  add constraint assessment_assignments_due_day_rule check (due_rule is null or due_rule = 'exact' or due_day is not null);

alter table public.school_calendars enable row level security;
alter table public.school_periods enable row level security;
alter table public.day_types enable row level security;
alter table public.day_type_times enable row level security;
alter table public.school_days enable row level security;
alter table public.calendar_changes enable row level security;
alter table public.lab_deadline_changes enable row level security;

-- The teacher reads their own; every write goes through the RPCs below.
create policy school_calendars_select on public.school_calendars
  for select to authenticated using (teacher_id = (select auth.uid()));
create policy school_periods_select on public.school_periods
  for select to authenticated
  using (exists (select 1 from public.school_calendars c where c.id = school_calendar_id and c.teacher_id = (select auth.uid())));
create policy day_types_select on public.day_types
  for select to authenticated
  using (exists (select 1 from public.school_calendars c where c.id = school_calendar_id and c.teacher_id = (select auth.uid())));
create policy day_type_times_select on public.day_type_times
  for select to authenticated
  using (exists (select 1 from public.day_types d join public.school_calendars c on c.id = d.school_calendar_id
                  where d.id = day_type_id and c.teacher_id = (select auth.uid())));
create policy school_days_select on public.school_days
  for select to authenticated
  using (exists (select 1 from public.school_calendars c where c.id = school_calendar_id and c.teacher_id = (select auth.uid())));
create policy calendar_changes_select on public.calendar_changes
  for select to authenticated
  using (exists (select 1 from public.school_calendars c where c.id = school_calendar_id and c.teacher_id = (select auth.uid())));
create policy lab_deadline_changes_select on public.lab_deadline_changes
  for select to authenticated using (teacher_id = (select auth.uid()));

-- The daily sync's key: only its SHA-256. Added by hand per environment,
-- like the lab signing key (docs/review/school-calendar.md).
create table private.calendar_sync_keys (
  id          integer generated always as identity primary key,
  key_hash    bytea not null unique,
  created_at  timestamptz not null default now(),
  retired_at  timestamptz
);


-- -----------------------------------------------------------------------------
-- 2. Reading a day
-- -----------------------------------------------------------------------------

-- "Day B – Pep Rally" and "Day B -  Pep Rally" are one title: trimmed, runs of
-- spaces made one, and the dash variants (-, –, —) with the spaces round them
-- made " - ".
create function private.day_title(p_title text)
returns text
language sql
immutable
set search_path = ''
as $$
  select nullif(btrim(regexp_replace(regexp_replace(coalesce(p_title, ''), '\s+', ' ', 'g'),
                                     '\s*[-–—]\s*', ' - ', 'g')), '');
$$;

-- 'A' or 'B' for a title starting with "Day A" / "Day B" (as a word).
create function private.day_title_base(p_title text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when p_title ~* '^day a($|[^[:alnum:]])' then 'A'
              when p_title ~* '^day b($|[^[:alnum:]])' then 'B' end;
$$;

-- Jul 1 – Jun 30: '2026-27'.
create function private.school_year_of(p_date date)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when extract(month from p_date) >= 7
              then to_char(p_date, 'YYYY') || '-' || to_char((p_date + interval '1 year')::date, 'YY')
              else to_char((p_date - interval '1 year')::date, 'YYYY') || '-' || to_char(p_date, 'YY') end;
$$;

create function private.valid_time_zone(p_zone text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_zone is not null and exists (select 1 from pg_catalog.pg_timezone_names z where z.name = p_zone);
$$;

-- The day type of a date: the teacher's mark if there is one (null when it
-- says no school), otherwise the synced day; null = no school.
create function private.school_day_type(p_calendar_id uuid, p_date date)
returns uuid
language sql
stable
set search_path = ''
as $$
  select case when t.date is not null then t.day_type_id else c.day_type_id end
    from (select 1) one
    left join public.school_days t on t.school_calendar_id = p_calendar_id and t.date = p_date and t.source = 'teacher'
    left join public.school_days c on c.school_calendar_id = p_calendar_id and c.date = p_date and c.source = 'calendar';
$$;

-- Whose times a day type uses: its own once set; before that its base day's
-- ("Day B"), provisionally; with no base day, none.
create function private.day_type_times_of(p_day_type_id uuid)
returns table (times_day_type_id uuid, provisional boolean)
language sql
stable
set search_path = ''
as $$
  select d.id, false from public.day_types d where d.id = p_day_type_id and d.times_set_at is not null
  union all
  select b.id, true
    from public.day_types d
    join public.day_types b on b.school_calendar_id = d.school_calendar_id and b.title = 'Day ' || d.base
                           and b.times_set_at is not null and b.id <> d.id
   where d.id = p_day_type_id and d.times_set_at is null
  limit 1;
$$;

-- A period's class meeting on a date, or its next one after it (§2.4): the
-- first date from p_on_date, up to the year's last day (a year ahead before
-- that's known), whose day type has a time for the period's school period.
-- Nothing when the period isn't linked or doesn't meet again this year.
create function private.period_meeting(p_class_id uuid, p_on_date date)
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
      select x.times_day_type_id, x.provisional, tt.starts_at, tt.ends_at into v_t
        from private.day_type_times_of(v_type) x
        join public.day_type_times tt on tt.day_type_id = x.times_day_type_id and tt.school_period_id = v_sp;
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

-- The calendar a teacher's period is linked to (null when not linked).
create function private.class_calendar(p_class_id uuid)
returns uuid
language sql
stable
set search_path = ''
as $$
  select sp.school_calendar_id from public.classes c join public.school_periods sp on sp.id = c.school_period_id
   where c.id = p_class_id;
$$;

-- For the teacher: their period's class on a date, or its next one.
create function public.period_meeting(p_class_id uuid, p_date date)
returns table (meets_on date, starts_at timestamptz, ends_at timestamptz, provisional boolean, day_title text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  if not exists (select 1 from public.classes c where c.id = p_class_id and c.teacher_id = v_uid) then
    perform private.deny();
  end if;
  return query select m.meets_on, m.starts_at, m.ends_at, m.provisional, m.day_title
                 from private.period_meeting(p_class_id, p_date) m;
end;
$$;

-- "Next class" and "In 2 classes": the period's next p_count meetings after
-- today (today in the school's zone), each worked out for this period.
create function public.next_class_meetings(p_class_id uuid, p_count integer default 2)
returns table (n integer, meets_on date, starts_at timestamptz, ends_at timestamptz, provisional boolean, day_title text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('teacher');
  v_cal  public.school_calendars;
  v_from date;
  v_m    record;
begin
  if not exists (select 1 from public.classes c where c.id = p_class_id and c.teacher_id = v_uid) then
    perform private.deny();
  end if;
  if p_count is null or p_count < 1 or p_count > 10 then
    raise exception 'mastery_lab: between 1 and 10 meetings' using errcode = '22023';
  end if;
  select * into v_cal from public.school_calendars sc where sc.id = private.class_calendar(p_class_id);
  if v_cal.id is null then
    return;
  end if;
  v_from := (now() at time zone v_cal.time_zone)::date + 1;
  for i in 1..p_count loop
    select * into v_m from private.period_meeting(p_class_id, v_from);
    exit when v_m.meets_on is null;
    n := i; meets_on := v_m.meets_on; starts_at := v_m.starts_at; ends_at := v_m.ends_at;
    provisional := v_m.provisional; day_title := v_m.day_title;
    return next;
    v_from := v_m.meets_on + 1;
  end loop;
end;
$$;


-- -----------------------------------------------------------------------------
-- 3. Setup and marking by hand
-- -----------------------------------------------------------------------------

create function private.my_calendar(p_calendar_id uuid)
returns public.school_calendars
language plpgsql
stable
set search_path = ''
as $$
declare
  v_cal public.school_calendars;
begin
  select * into v_cal from public.school_calendars c
   where c.id = p_calendar_id and c.teacher_id = (select auth.uid());
  if v_cal.id is null then
    perform private.deny();
  end if;
  return v_cal;
end;
$$;

create function private.my_day_type(p_day_type_id uuid)
returns public.day_types
language plpgsql
stable
set search_path = ''
as $$
declare
  v_d public.day_types;
begin
  select d.* into v_d from public.day_types d join public.school_calendars c on c.id = d.school_calendar_id
   where d.id = p_day_type_id and c.teacher_id = (select auth.uid());
  if v_d.id is null then
    perform private.deny();
  end if;
  return v_d;
end;
$$;

-- The next palette color for a special day (plain "Day A"/"Day B" have none).
create function private.next_day_type_color(p_calendar_id uuid, p_title text)
returns text
language sql
stable
set search_path = ''
as $$
  select case when p_title in ('Day A', 'Day B') then null
              else (private.course_colors())[(
                (select count(*) from public.day_types d
                  where d.school_calendar_id = p_calendar_id and d.color is not null) % 8) + 1] end;
$$;

-- Make or change the teacher's school calendar for a year (setup step 1-2).
-- Changing the Calendar ID drops the old calendar's synced days (the next
-- sync brings the new ones); teacher marks stay.
create function public.save_school_calendar(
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
  if p_source = 'google' and (v_gid is null or v_gid !~ '^[^\s/?#]{1,200}@[^\s/?#]{1,100}$') then
    raise exception 'mastery_lab: that doesn''t look like a Calendar ID' using errcode = '22023';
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

-- Add a kind of day by hand (manual calendars), or count one of the "other
-- events" titles as a kind of day (Google calendars; the next sync uses it).
create function public.add_day_type(p_calendar_id uuid, p_title text)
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
  if v_cal.source = 'google' and private.day_title_base(v_title) is null and v_title !~* '^day ' then
    update public.school_calendars c
       set extra_day_titles = (select array_agg(distinct t) from unnest(c.extra_day_titles || v_title) t)
     where c.id = v_cal.id;
  end if;
  insert into public.day_types (school_calendar_id, title, base, color)
  values (v_cal.id, v_title, private.day_title_base(v_title), private.next_day_type_color(v_cal.id, v_title))
  on conflict (school_calendar_id, title) do update set in_use = public.day_types.in_use
  returning id into v_id;
  return v_id;
end;
$$;

-- A kind of day no date uses can be deleted (its times go with it).
create function public.delete_day_type(p_day_type_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_d public.day_types := private.my_day_type(p_day_type_id);
begin
  if exists (select 1 from public.school_days s where s.day_type_id = v_d.id) then
    raise exception 'mastery_lab: some days are this kind of day, so it can''t be deleted' using errcode = '23514';
  end if;
  update public.school_calendars c set extra_day_titles = array_remove(c.extra_day_titles, v_d.title)
   where c.id = v_d.school_calendar_id;
  delete from public.day_types d where d.id = v_d.id;
end;
$$;

-- A kind of day's bell times (setup step 4, "Edit times"): p_times is
-- [{"period": "Period 3", "starts_at": "09:55", "ends_at": "10:45"}]. The
-- school periods are the union of the rows typed; a period missing from a
-- day doesn't meet that day. Each period's A/B is guessed again from the
-- times. Returns the calendar id.
create function public.save_day_type_times(p_day_type_id uuid, p_times jsonb, p_copied_from_id uuid default null)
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
begin
  if p_times is null or jsonb_typeof(p_times) <> 'array' or jsonb_array_length(p_times) > 30 then
    raise exception 'mastery_lab: at most 30 periods' using errcode = '22023';
  end if;
  if p_copied_from_id is not null and (private.my_day_type(p_copied_from_id)).school_calendar_id <> v_d.school_calendar_id then
    perform private.deny();
  end if;
  delete from public.day_type_times t where t.day_type_id = v_d.id;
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
      insert into public.day_type_times (day_type_id, school_period_id, starts_at, ends_at)
      values (v_d.id, v_sp, (v_row->>'starts_at')::time, (v_row->>'ends_at')::time);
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
  perform private.guess_period_meets(v_d.school_calendar_id);
  return v_d.school_calendar_id;
end;
$$;

-- A school period meets on A days when only A-based kinds of day give it
-- times (and likewise B); otherwise both or unknown.
create function private.guess_period_meets(p_calendar_id uuid)
returns void
language sql
set search_path = ''
as $$
  update public.school_periods sp
     set meets = (select case when count(distinct d.base) = 1 and count(*) filter (where d.base is null) = 0
                              then min(d.base) end
                    from public.day_type_times t join public.day_types d on d.id = t.day_type_id
                   where t.school_period_id = sp.id and d.times_set_at is not null)
   where sp.school_calendar_id = p_calendar_id;
$$;

-- Link a STEMwise period to a school period (setup step 5), or unlink (null).
create function public.link_school_period(p_class_id uuid, p_school_period_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  if not exists (select 1 from public.classes c where c.id = p_class_id and c.teacher_id = v_uid) then
    perform private.deny();
  end if;
  if p_school_period_id is not null and not exists (
       select 1 from public.school_periods sp join public.school_calendars sc on sc.id = sp.school_calendar_id
        join public.classes c on c.id = p_class_id
        where sp.id = p_school_period_id and sc.teacher_id = v_uid and sc.school_year = c.school_year) then
    perform private.deny();
  end if;
  update public.classes c set school_period_id = p_school_period_id where c.id = p_class_id;
end;
$$;

-- "Mark this day…" for a date or a range (shift-click): a kind of day, or no
-- school (p_day_type_id null). Hand marks win over the calendar.
create function public.mark_school_days(p_calendar_id uuid, p_from date, p_to date, p_day_type_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cal public.school_calendars := private.my_calendar(p_calendar_id);
  v_n   integer;
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 400 then
    raise exception 'mastery_lab: pick a day or a range of up to a year' using errcode = '22023';
  end if;
  if p_day_type_id is not null and (private.my_day_type(p_day_type_id)).school_calendar_id <> v_cal.id then
    perform private.deny();
  end if;
  insert into public.school_days (school_calendar_id, date, source, day_type_id, filled)
  select v_cal.id, g::date, 'teacher', p_day_type_id, false
    from generate_series(p_from, p_to, interval '1 day') g
  on conflict (school_calendar_id, date, source)
  do update set day_type_id = excluded.day_type_id, filled = false;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- "Go back to the school calendar": drop hand marks on a range (both null:
-- every mark, "Clear my marks and use the school calendar").
create function public.clear_school_day_marks(p_calendar_id uuid, p_from date default null, p_to date default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cal public.school_calendars := private.my_calendar(p_calendar_id);
  v_n   integer;
begin
  delete from public.school_days d
   where d.school_calendar_id = v_cal.id and d.source = 'teacher'
     and (p_from is null or d.date >= p_from) and (p_to is null or d.date <= p_to);
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- "The usual week" (§3.6): fills the year, first to last day, with a teacher
-- row per date. p_weekdays has 5 entries, Monday to Friday: a kind of day or
-- null (no school); weekends are no school. With p_alternate (two kinds of
-- day), the school weekdays alternate between them instead ("Alternate A and
-- B"). Only fills: refilling replaces what an earlier fill wrote and skips
-- dates marked by hand. Returns how many dates it wrote.
create function public.fill_school_year(p_calendar_id uuid, p_weekdays uuid[], p_alternate uuid[] default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cal  public.school_calendars := private.my_calendar(p_calendar_id);
  v_date date;
  v_dow  integer;
  v_type uuid;
  v_i    integer := 0;
  v_n    integer := 0;
  v_id   uuid;
begin
  if v_cal.first_day is null or v_cal.last_day is null then
    raise exception 'mastery_lab: set the first and last day of school first' using errcode = '22023';
  end if;
  if p_weekdays is null or cardinality(p_weekdays) <> 5 then
    raise exception 'mastery_lab: one choice for each weekday' using errcode = '22023';
  end if;
  if p_alternate is not null and (cardinality(p_alternate) <> 2 or array_position(p_alternate, null) is not null) then
    raise exception 'mastery_lab: pick two kinds of day to alternate' using errcode = '22023';
  end if;
  foreach v_id in array coalesce(p_weekdays, '{}') || coalesce(p_alternate, '{}') loop
    if v_id is not null and (private.my_day_type(v_id)).school_calendar_id <> v_cal.id then
      perform private.deny();
    end if;
  end loop;

  delete from public.school_days d where d.school_calendar_id = v_cal.id and d.source = 'teacher' and d.filled;
  v_date := v_cal.first_day;
  while v_date <= v_cal.last_day loop
    v_dow := extract(isodow from v_date)::integer;
    if not exists (select 1 from public.school_days d
                    where d.school_calendar_id = v_cal.id and d.date = v_date and d.source = 'teacher') then
      v_type := case when v_dow <= 5 then p_weekdays[v_dow] end;
      if v_type is not null and p_alternate is not null then
        v_type := p_alternate[(v_i % 2) + 1];
        v_i := v_i + 1;
      end if;
      insert into public.school_days (school_calendar_id, date, source, day_type_id, filled)
      values (v_cal.id, v_date, 'teacher', v_type, true);
      v_n := v_n + 1;
    elsif p_alternate is not null and (select d.day_type_id from public.school_days d
                                        where d.school_calendar_id = v_cal.id and d.date = v_date and d.source = 'teacher') is not null then
      -- A hand-marked school day still takes its turn in the rotation.
      v_i := v_i + 1;
    end if;
    v_date := v_date + 1;
  end loop;
  return v_n;
end;
$$;

-- "Copy last year's times" (§3.4): a new year's calendar with last year's
-- Calendar ID, school periods and kinds of day with their times. No marks.
create function public.copy_last_year_calendar(p_school_year text)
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
  insert into public.school_periods (school_calendar_id, name, position, meets)
  select v_id, sp.name, sp.position, sp.meets from public.school_periods sp where sp.school_calendar_id = v_prev.id;
  insert into public.day_types (school_calendar_id, title, base, times_set_at, color, in_use)
  select v_id, d.title, d.base, d.times_set_at, d.color, false from public.day_types d where d.school_calendar_id = v_prev.id;
  insert into public.day_type_times (day_type_id, school_period_id, starts_at, ends_at)
  select nd.id, nsp.id, t.starts_at, t.ends_at
    from public.day_type_times t
    join public.day_types od on od.id = t.day_type_id and od.school_calendar_id = v_prev.id
    join public.day_types nd on nd.school_calendar_id = v_id and nd.title = od.title
    join public.school_periods osp on osp.id = t.school_period_id
    join public.school_periods nsp on nsp.school_calendar_id = v_id and nsp.name = osp.name;
  return v_id;
end;
$$;


-- -----------------------------------------------------------------------------
-- 4. The sync
-- -----------------------------------------------------------------------------

create function private.check_calendar_sync_key(p_key text)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_key is null or char_length(p_key) < 32 or not exists (
       select 1 from private.calendar_sync_keys k
        where k.key_hash = extensions.digest(convert_to(p_key, 'UTF8'), 'sha256') and k.retired_at is null) then
    perform private.deny();
  end if;
end;
$$;

-- Store what the feed says (§2.7). p_events: every all-day event in the
-- school year, recurring ones expanded and cancelled ones left out, as
-- [{"date": "2026-12-14", "title": "Day A", "uid": "…"}]. In one transaction:
-- the calendar's synced days are replaced (teacher marks are never touched),
-- new titles become kinds of day (flagged new), titles no date uses any more
-- are hidden (kept with their times), other events are counted, and if due
-- times would move a pending calendar_changes row says so. Returns a summary.
create function private.apply_calendar_sync(p_calendar_id uuid, p_events jsonb, p_time_zone text)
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

  delete from public.school_days d where d.school_calendar_id = v_cal.id and d.source = 'calendar';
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

-- "Sync now" and setup, as the teacher (the app fetched the feed).
create function public.sync_school_calendar(p_calendar_id uuid, p_events jsonb, p_time_zone text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cal public.school_calendars := private.my_calendar(p_calendar_id);
begin
  if v_cal.source <> 'google' then
    raise exception 'mastery_lab: this school calendar is marked by hand' using errcode = '22023';
  end if;
  return private.apply_calendar_sync(v_cal.id, p_events, p_time_zone);
end;
$$;

-- A failed sync keeps the last good days; it only records why, and since when.
create function private.record_sync_error(p_calendar_id uuid, p_error text)
returns void
language sql
set search_path = ''
as $$
  update public.school_calendars c
     set sync_error = left(coalesce(nullif(btrim(p_error), ''), 'The school calendar couldn''t be read.'), 500),
         sync_failed_since = coalesce(c.sync_failed_since, now())
   where c.id = p_calendar_id;
$$;

create function public.record_school_calendar_sync_error(p_calendar_id uuid, p_error text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cal public.school_calendars := private.my_calendar(p_calendar_id);
begin
  perform private.record_sync_error(v_cal.id, p_error);
end;
$$;

-- The daily cron (no signed-in user): which calendars to sync, then each
-- one's events. Without the key these do nothing but refuse.
create function public.calendars_to_sync(p_key text)
returns table (id uuid, google_calendar_id text, school_year text, first_day date, last_day date)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.check_calendar_sync_key(p_key);
  return query
  select c.id, c.google_calendar_id, c.school_year, c.first_day, c.last_day
    from public.school_calendars c
   where c.source = 'google'
     and c.school_year = private.school_year_of((now() at time zone 'America/Los_Angeles')::date)
   order by c.synced_at nulls first, c.id
   limit 500;
end;
$$;

create function public.sync_school_calendar_by_key(p_key text, p_calendar_id uuid, p_events jsonb, p_time_zone text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.check_calendar_sync_key(p_key);
  if not exists (select 1 from public.school_calendars c where c.id = p_calendar_id and c.source = 'google') then
    perform private.deny();
  end if;
  return private.apply_calendar_sync(p_calendar_id, p_events, p_time_zone);
end;
$$;

create function public.record_school_calendar_sync_error_by_key(p_key text, p_calendar_id uuid, p_error text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.check_calendar_sync_key(p_key);
  perform private.record_sync_error(p_calendar_id, p_error);
end;
$$;


-- -----------------------------------------------------------------------------
-- 5. Due times that would move (§3.5)
-- -----------------------------------------------------------------------------

-- Every period row on this calendar with a due-day rule, worked out again
-- from today's days and times, where the result differs from what's stored.
-- state:
--   move      moves when the teacher confirms (ticked)
--   earlier   moves earlier; listed unticked (Q4)
--   past      the due or close time has passed (or would be in the past): stays
--   started   a quiz or test that has opened or been started: stays
--   graded_earlier  graded practice can't move earlier (the deadline rules
--             only move it later): stays
--   no_meeting      the period doesn't meet again this year: stays
create function private.calendar_moves(p_calendar_id uuid)
returns table (kind text, item_id uuid, class_id uuid, title text, period text, due_rule text,
               old_opens_at timestamptz, old_due_at timestamptz, new_opens_at timestamptz, new_due_at timestamptz,
               state text, day_title text, provisional boolean, time_limit_minutes integer)
language sql
stable
set search_path = ''
as $$
  with items as (
    select 'practice'::text as kind, a.id as item_id, a.class_id, r.title, a.due_rule, a.due_day,
           a.opens_at, a.due_at, (a.mode = 'graded') as graded, null::integer as time_limit_minutes, false as started
      from public.assignments a
      join public.reviews r on r.id = a.review_id
     where a.due_rule in ('start_of_class', 'end_of_day') and a.archived_at is null
    union all
    select 'lab', la.id, la.class_id, la.lab_id, la.due_rule, la.due_day,
           la.opens_at, la.due_at, la.graded, null, false
      from public.lab_assignments la
     where la.due_rule in ('start_of_class', 'end_of_day') and la.archived_at is null
    union all
    select t.kind, aa.id, aa.class_id, t.title, aa.due_rule, aa.due_day,
           aa.opens_at, aa.closes_at, aa.graded, t.time_limit_minutes,
           (aa.opens_at <= now() or exists (select 1 from public.assessment_attempts at where at.assignment_id = aa.id))
      from public.assessment_assignments aa
      join public.assessments t on t.id = aa.assessment_id
     where aa.due_rule = 'end_of_class' and aa.archived_at is null
  ),
  worked as (
    select i.*, c.section as period, m.meets_on, m.starts_at, m.ends_at, m.provisional, m.day_title, m.time_zone
      from items i
      join public.classes c on c.id = i.class_id and c.archived_at is null
      join public.school_periods sp on sp.id = c.school_period_id and sp.school_calendar_id = p_calendar_id
      left join lateral private.period_meeting(i.class_id, i.due_day) m on true
  ),
  times as (
    select w.*,
           case when w.kind in ('quiz', 'test') then w.starts_at else w.opens_at end as new_opens,
           case when w.meets_on is null then null
                when w.kind in ('quiz', 'test') then w.ends_at
                when w.due_rule = 'end_of_day' then (w.meets_on + time '23:59') at time zone w.time_zone
                else w.starts_at end as new_due
      from worked w
  )
  select x.kind, x.item_id, x.class_id, x.title, x.period, x.due_rule,
         x.opens_at, x.due_at, x.new_opens, x.new_due,
         case
           when x.due_at is not null and x.due_at <= now() then 'past'
           when x.kind in ('quiz', 'test') and x.started then 'started'
           when x.new_due is null then 'no_meeting'
           when x.new_due <= now() or x.new_opens <= now() and x.kind in ('quiz', 'test') then 'past'
           when x.kind not in ('quiz', 'test') and x.new_due <= x.opens_at then 'past'
           when x.kind = 'practice' and x.graded and x.new_due < x.due_at then 'graded_earlier'
           when x.new_due < x.due_at and x.graded then 'earlier'
           else 'move'
         end,
         x.day_title, coalesce(x.provisional, false), x.time_limit_minutes
    from times x
   where x.new_due is distinct from x.due_at or x.new_opens is distinct from x.opens_at;
$$;

-- The preview for the School calendar page and Needs attention.
create function public.calendar_moves(p_calendar_id uuid)
returns table (kind text, item_id uuid, class_id uuid, title text, period text,
               old_opens_at timestamptz, old_due_at timestamptz, new_opens_at timestamptz, new_due_at timestamptz,
               state text, day_title text, provisional boolean, time_limit_minutes integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_cal public.school_calendars := private.my_calendar(p_calendar_id);
begin
  return query
  select m.kind, m.item_id, m.class_id, m.title, m.period, m.old_opens_at, m.old_due_at, m.new_opens_at, m.new_due_at,
         m.state, m.day_title, m.provisional, m.time_limit_minutes
    from private.calendar_moves(v_cal.id) m
   order by coalesce(m.old_due_at, m.new_due_at), m.title, m.period;
end;
$$;

-- Move one row to its worked-out time, through the same checks as editing
-- it by hand, with the reason in its log.
create function private.move_item(p_kind text, p_item_id uuid, p_opens timestamptz, p_due timestamptz, p_reason text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_a  public.assignments;
  v_la public.lab_assignments;
  v_aa public.assessment_assignments;
begin
  if p_kind = 'practice' then
    select * into v_a from public.assignments a where a.id = p_item_id;
    if v_a.mode = 'graded' then
      perform public.extend_deadline(p_item_id, p_due, p_reason);
    else
      update public.assignments a set due_at = p_due where a.id = p_item_id;
    end if;
  elsif p_kind = 'lab' then
    select * into v_la from public.lab_assignments la where la.id = p_item_id;
    perform public.update_lab_assignment(p_item_id, v_la.opens_at, p_due, v_la.graded, v_la.completion);
    insert into public.lab_deadline_changes (lab_assignment_id, teacher_id, previous_due_at, new_due_at, reason)
    values (p_item_id, v_la.teacher_id, v_la.due_at, p_due, p_reason);
  else
    select * into v_aa from public.assessment_assignments aa where aa.id = p_item_id;
    perform public.update_test_period(p_item_id, p_opens, p_due, v_aa.graded, v_aa.reference_sheet_ids,
                                      v_aa.results_release, v_aa.show_answers);
  end if;
end;
$$;

create function private.move_reason(p_day_title text, p_meets_on timestamptz, p_zone text)
returns text
language sql
stable
set search_path = ''
as $$
  select 'School calendar: ' || coalesce(p_day_title, 'no class that day') || ', '
         || to_char(p_meets_on at time zone p_zone, 'Mon FMDD');
$$;

-- "Move N": moves the rows the teacher ticked (p_items: [{"kind", "id"}])
-- among those that can move now; every other row in the preview that could
-- have moved becomes 'exact', so later syncs don't ask about it again. The
-- pending change is closed. Returns how many moved.
create function public.apply_calendar_moves(p_calendar_id uuid, p_items jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cal  public.school_calendars := private.my_calendar(p_calendar_id);
  v_m    record;
  v_n    integer := 0;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 500 then
    raise exception 'mastery_lab: at most 500 items at once' using errcode = '22023';
  end if;
  for v_m in
    select m.* from private.calendar_moves(v_cal.id) m
     where m.state in ('move', 'earlier')
     order by m.kind, m.item_id
  loop
    if exists (select 1 from jsonb_array_elements(p_items) e
                where e->>'kind' = v_m.kind and e->>'id' = v_m.item_id::text) then
      perform private.move_item(v_m.kind, v_m.item_id, v_m.new_opens_at, v_m.new_due_at,
                                private.move_reason(v_m.day_title, coalesce(v_m.new_opens_at, v_m.new_due_at), v_cal.time_zone));
      v_n := v_n + 1;
    else
      perform private.set_rule_exact(v_m.kind, v_m.item_id);
    end if;
  end loop;
  update public.calendar_changes ch set status = 'applied', decided_at = now()
   where ch.school_calendar_id = v_cal.id and ch.status = 'pending';
  return v_n;
end;
$$;

create function private.set_rule_exact(p_kind text, p_item_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if p_kind = 'practice' then
    update public.assignments a set due_rule = 'exact' where a.id = p_item_id;
  elsif p_kind = 'lab' then
    update public.lab_assignments la set due_rule = 'exact' where la.id = p_item_id;
  else
    update public.assessment_assignments aa set due_rule = 'exact' where aa.id = p_item_id;
  end if;
end;
$$;

-- "Keep the old times": every row that could have moved stays and becomes
-- 'exact'. The pending change is closed as kept.
create function public.keep_calendar_times(p_calendar_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cal public.school_calendars := private.my_calendar(p_calendar_id);
  v_m   record;
  v_n   integer := 0;
begin
  for v_m in select m.* from private.calendar_moves(v_cal.id) m where m.state in ('move', 'earlier') loop
    perform private.set_rule_exact(v_m.kind, v_m.item_id);
    v_n := v_n + 1;
  end loop;
  update public.calendar_changes ch set status = 'kept', decided_at = now()
   where ch.school_calendar_id = v_cal.id and ch.status = 'pending';
  return v_n;
end;
$$;

-- Give one period row a due-day rule and move it to that day's time (what
-- the Assign panel will call, Part D). 'exact' (or null day) just stops it
-- following the calendar.
create function public.set_item_due_day(p_kind text, p_item_id uuid, p_due_day date, p_rule text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_role('teacher');
  v_class uuid;
  v_cal   public.school_calendars;
  v_m     record;
begin
  if p_kind = 'practice' then
    select a.class_id into v_class from public.assignments a where a.id = p_item_id and a.teacher_id = v_uid;
  elsif p_kind = 'lab' then
    select la.class_id into v_class from public.lab_assignments la where la.id = p_item_id and la.teacher_id = v_uid;
  elsif p_kind in ('quiz', 'test') then
    select aa.class_id into v_class from public.assessment_assignments aa where aa.id = p_item_id and aa.teacher_id = v_uid;
  end if;
  if v_class is null then
    perform private.deny();
  end if;
  if p_rule = 'exact' then
    perform private.set_rule_exact(p_kind, p_item_id);
    return jsonb_build_object('rule', 'exact');
  end if;
  if p_due_day is null
     or (p_kind in ('quiz', 'test') and p_rule is distinct from 'end_of_class')
     or (p_kind in ('practice', 'lab') and (p_rule is null or p_rule not in ('start_of_class', 'end_of_day'))) then
    raise exception 'mastery_lab: pick a day and a rule that fits' using errcode = '22023';
  end if;
  select * into v_cal from public.school_calendars sc where sc.id = private.class_calendar(v_class);
  if v_cal.id is null then
    raise exception 'mastery_lab: link this period to a school period first' using errcode = '22023';
  end if;
  if p_kind = 'practice' then
    update public.assignments a set due_day = p_due_day, due_rule = p_rule where a.id = p_item_id;
  elsif p_kind = 'lab' then
    update public.lab_assignments la set due_day = p_due_day, due_rule = p_rule where la.id = p_item_id;
  else
    update public.assessment_assignments aa set due_day = p_due_day, due_rule = p_rule where aa.id = p_item_id;
  end if;
  select m.* into v_m from private.calendar_moves(v_cal.id) m where m.kind = p_kind and m.item_id = p_item_id;
  if not found then
    return jsonb_build_object('rule', p_rule, 'state', 'same');
  end if;
  if v_m.state in ('move', 'earlier') then
    perform private.move_item(p_kind, p_item_id, v_m.new_opens_at, v_m.new_due_at,
                              'Due day set: ' || to_char(p_due_day, 'Mon FMDD'));
  end if;
  return jsonb_build_object('rule', p_rule, 'state', v_m.state, 'opens_at', v_m.new_opens_at, 'due_at', v_m.new_due_at);
end;
$$;


-- -----------------------------------------------------------------------------
-- 6. Privileges
-- -----------------------------------------------------------------------------

revoke all on public.school_calendars, public.school_periods, public.day_types, public.day_type_times,
              public.school_days, public.calendar_changes, public.lab_deadline_changes
  from anon, authenticated, service_role;
grant select on public.school_calendars, public.school_periods, public.day_types, public.day_type_times,
                public.school_days, public.calendar_changes, public.lab_deadline_changes
  to authenticated;
revoke all on private.calendar_sync_keys from public, anon, authenticated, service_role;

revoke all on function
  private.day_title(text),
  private.day_title_base(text),
  private.school_year_of(date),
  private.valid_time_zone(text),
  private.school_day_type(uuid, date),
  private.day_type_times_of(uuid),
  private.period_meeting(uuid, date),
  private.class_calendar(uuid),
  private.my_calendar(uuid),
  private.my_day_type(uuid),
  private.next_day_type_color(uuid, text),
  private.guess_period_meets(uuid),
  private.check_calendar_sync_key(text),
  private.apply_calendar_sync(uuid, jsonb, text),
  private.record_sync_error(uuid, text),
  private.calendar_moves(uuid),
  private.move_item(text, uuid, timestamptz, timestamptz, text),
  private.move_reason(text, timestamptz, text),
  private.set_rule_exact(text, uuid),
  public.period_meeting(uuid, date),
  public.next_class_meetings(uuid, integer),
  public.save_school_calendar(text, text, text, text, date, date),
  public.add_day_type(uuid, text),
  public.delete_day_type(uuid),
  public.save_day_type_times(uuid, jsonb, uuid),
  public.link_school_period(uuid, uuid),
  public.mark_school_days(uuid, date, date, uuid),
  public.clear_school_day_marks(uuid, date, date),
  public.fill_school_year(uuid, uuid[], uuid[]),
  public.copy_last_year_calendar(text),
  public.sync_school_calendar(uuid, jsonb, text),
  public.record_school_calendar_sync_error(uuid, text),
  public.calendars_to_sync(text),
  public.sync_school_calendar_by_key(text, uuid, jsonb, text),
  public.record_school_calendar_sync_error_by_key(text, uuid, text),
  public.calendar_moves(uuid),
  public.apply_calendar_moves(uuid, jsonb),
  public.keep_calendar_times(uuid),
  public.set_item_due_day(text, uuid, date, text)
from public, anon, authenticated, service_role;

grant execute on function
  public.period_meeting(uuid, date),
  public.next_class_meetings(uuid, integer),
  public.save_school_calendar(text, text, text, text, date, date),
  public.add_day_type(uuid, text),
  public.delete_day_type(uuid),
  public.save_day_type_times(uuid, jsonb, uuid),
  public.link_school_period(uuid, uuid),
  public.mark_school_days(uuid, date, date, uuid),
  public.clear_school_day_marks(uuid, date, date),
  public.fill_school_year(uuid, uuid[], uuid[]),
  public.copy_last_year_calendar(text),
  public.sync_school_calendar(uuid, jsonb, text),
  public.record_school_calendar_sync_error(uuid, text),
  public.calendar_moves(uuid),
  public.apply_calendar_moves(uuid, jsonb),
  public.keep_calendar_times(uuid),
  public.set_item_due_day(text, uuid, date, text)
to authenticated;

-- The daily cron has no session: these three refuse without the sync key.
grant execute on function
  public.calendars_to_sync(text),
  public.sync_school_calendar_by_key(text, uuid, jsonb, text),
  public.record_school_calendar_sync_error_by_key(text, uuid, text)
to anon;
