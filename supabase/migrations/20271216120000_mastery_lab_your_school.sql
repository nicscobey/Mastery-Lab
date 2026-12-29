-- Many schools, step 2: each school's own name and look, calendar and choices
-- (docs/many-schools-design.md).
--
--   A school with no color or logo looks as STEMwise always has.
--   The school's calendar is one school_calendars row with no teacher. Each
--   teacher's own calendar is kept the same as it (from_id says which), so
--   everything that reads a teacher's calendar works as it did, and a teacher's
--   own marks still win. Until an admin sets one up, teachers keep their own.
--   Choices start as STEMwise's usual ones, which change nothing.

-- 1. Name and look ------------------------------------------------------------------

alter table public.schools
  add column color text check (color ~ '^#[0-9a-f]{6}$'),
  add column comparison_on boolean not null default true,
  add column comparison_fixed boolean not null default false,
  add column after_close_on boolean not null default false,
  add column after_close_fixed boolean not null default false,
  add column games_on boolean not null default true,
  add column games_fixed boolean not null default false,
  -- Points off late work; null is full credit, marked Late.
  add column late jsonb check (late is null or jsonb_typeof(late) = 'object'),
  add column late_fixed boolean not null default false,
  add column observers_on boolean not null default true,
  add column teachers_make_classes boolean not null default false;

create table public.school_logos (
  id         uuid primary key default gen_random_uuid(),
  school_id  uuid not null unique references public.schools (id) on delete cascade,
  png        bytea not null check (octet_length(png) between 60 and 300000),
  created_at timestamptz not null default now()
);

create function private.school_look(p_school_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object('id', s.id, 'name', s.name, 'short', coalesce(nullif(s.short_name, ''), s.name), 'color', s.color,
                            'logo', (select l.id from public.school_logos l where l.school_id = s.id), 'practice', s.practice)
    from public.schools s where s.id = p_school_id;
$$;

-- For every page: the school being used, how it looks, what I am there, and the
-- schools I can change to. Only people who teach or work at two have any.
create function public.my_schools()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with here as (select private.my_school() as id),
  mine as (
    select s.id, coalesce(nullif(s.short_name, ''), s.name) as short, m.teacher, m.admin,
           exists (select 1 from public.office_staff o where o.school_id = s.id and o.email = private.proven_email(m.user_id)) as office
      from public.school_members m join public.schools s on s.id = m.school_id and s.off_at is null
     where m.user_id = (select auth.uid()))
  select jsonb_build_object(
    'school', (select private.school_look(h.id) from here h),
    'teacher', coalesce((select m.teacher from mine m join here h on h.id = m.id), false),
    'admin', coalesce((select private.is_admin()), false),
    'teachers_make_classes', coalesce((select s.teachers_make_classes from public.schools s join here h on h.id = s.id), false),
    'observers_on', coalesce((select s.observers_on from public.schools s join here h on h.id = s.id), true),
    'schools', coalesce((select jsonb_agg(private.school_look(m.id) || jsonb_build_object('teacher', m.teacher, 'admin', m.admin, 'office', m.office) order by m.short, m.id)
                           from mine m where m.teacher or m.admin or m.office), '[]'::jsonb));
$$;

create function public.choose_school(p_school_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
begin
  if not exists (select 1 from public.school_members m join public.schools s on s.id = m.school_id and s.off_at is null
                  where m.user_id = v_uid and m.school_id = p_school_id) then
    perform private.deny();
  end if;
  perform private.use_school(v_uid, p_school_id);
end;
$$;

-- "4 hand-ins to grade" beside each school, asked when the list opens.
create function public.schools_waiting()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_id  uuid;
  v_n   integer;
  v_out jsonb := '{}';
begin
  for v_id in select m.school_id from public.school_members m join public.schools s on s.id = m.school_id and s.off_at is null
               where m.user_id = v_uid and m.teacher loop
    perform set_config('mastery_lab.at_school', v_id::text, true);
    select coalesce(sum(w.waiting), 0) into v_n from public.work_to_grade() w;
    v_out := v_out || jsonb_build_object(v_id::text, v_n);
  end loop;
  perform set_config('mastery_lab.at_school', '', true);
  return v_out;
end;
$$;

-- A link to a class of mine at my other school: which school, or null.
create function public.class_elsewhere(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select private.school_look(co.school_id) || jsonb_build_object('class', co.name)
    from public.courses co
   where co.id = coalesce((select c.course_id from public.classes c where c.id = p_id), p_id)
     and co.school_id = any (private.schools_aside())
     and co.id in (select private.whole_course_ids((select auth.uid())))
     and exists (select 1 from public.schools s where s.id = co.school_id and s.off_at is null);
$$;

create or replace function public.class_access(p_course_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_role('teacher');
  v_owner uuid := (select co.teacher_id from public.courses co where co.id = p_course_id);
  v_main  uuid;
  v_s     record;
begin
  -- At their other school: out of sight until they change to it (class_elsewhere).
  if (select co.school_id from public.courses co where co.id = p_course_id) = any (private.schools_aside()) then
    return null;
  end if;
  if v_owner = v_uid and p_course_id <> all (private.given_away_course_ids()) then
    v_main := private.main_teacher(p_course_id);
    return jsonb_build_object('owner_id', v_owner, 'role', case when v_main = v_uid then 'main' else 'co_teacher' end, 'all_periods', true,
                              'main', case when v_main <> v_uid then (select p.display_name from public.profiles p where p.id = v_main) end,
                              'shared', exists (select 1 from public.class_staff s where s.course_id = p_course_id and s.ended_at is null));
  end if;
  select p.role, p.all_periods, array_agg(p.class_id) filter (where p.class_id is not null) as class_ids into v_s
    from private.staff_periods(v_uid) p where p.course_id = p_course_id group by p.role, p.all_periods;
  if v_s.role is null then
    return null;
  end if;
  return jsonb_build_object('owner_id', v_owner, 'role', v_s.role, 'all_periods', v_s.all_periods, 'class_ids', coalesce(to_jsonb(v_s.class_ids), '[]'::jsonb),
                            'main', (select p.display_name from public.profiles p where p.id = private.main_teacher(p_course_id)), 'shared', true);
end;
$$;

create or replace function private.school_in_use(p_user_id uuid)
returns uuid
language sql
stable
set search_path = ''
as $$
  select m.school_id
    from public.school_members m join public.schools s on s.id = m.school_id and s.off_at is null
   where m.user_id = p_user_id
   -- at_school: only while schools_waiting counts for each in turn.
   order by (m.school_id::text = current_setting('mastery_lab.at_school', true)) desc nulls last,
            m.chosen desc, m.admin desc, m.teacher desc, m.joined_at desc, m.school_id
   limit 1;
$$;

-- The picture itself, for the menu and the sign-in page. A logo isn't private.
create function public.school_logo(p_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$ select replace(encode(l.png, 'base64'), chr(10), '') from public.school_logos l where l.id = p_id; $$;

create function public.save_school_look(p_name text, p_short_name text, p_color text, p_logo text default null, p_remove_logo boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_role('admin');
  v_school uuid := private.my_school();
  v_png    bytea;
begin
  if coalesce(btrim(p_name), '') = '' or char_length(btrim(p_name)) > 120 then
    raise exception 'mastery_lab: the school''s name needs 1 to 120 characters' using errcode = '22023';
  end if;
  if char_length(btrim(coalesce(p_short_name, ''))) > 40 then
    raise exception 'mastery_lab: the short name can be up to 40 characters' using errcode = '22023';
  end if;
  if p_color is not null and lower(p_color) !~ '^#[0-9a-f]{6}$' then
    raise exception 'mastery_lab: that isn''t a color code' using errcode = '22023';
  end if;
  update public.schools s set name = btrim(p_name), short_name = btrim(coalesce(p_short_name, '')), color = lower(p_color), updated_at = now()
   where s.id = v_school;
  if p_logo is not null then
    begin
      v_png := decode(p_logo, 'base64');
    exception when others then
      v_png := null;
    end;
    -- The app turns every picture into a small PNG first.
    if v_png is null or octet_length(v_png) not between 60 and 300000 or substring(v_png from 1 for 8) <> '\x89504e470d0a1a0a'::bytea then
      raise exception 'mastery_lab: that picture couldn''t be used; try a PNG or JPG' using errcode = '22023';
    end if;
  end if;
  if p_remove_logo or v_png is not null then
    delete from public.school_logos l where l.school_id = v_school;
  end if;
  if v_png is not null then
    insert into public.school_logos (school_id, png) values (v_school, v_png);
  end if;
  return private.school_look(v_school);
end;
$$;

create or replace function public.school_office_contact(p_slug text default null)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('school_name', s.name, 'phone', o.phone, 'email', o.email, 'look', private.school_look(s.id))
    from public.schools s join public.school_office o on o.school_id = s.id
   where s.off_at is null
     -- An address that isn't a school's says nothing about any other.
     and s.id = case when p_slug is not null then (select x.id from public.schools x where x.slug = lower(p_slug))
                     else coalesce(private.my_school(), private.only_school()) end;
$$;

-- 2. One calendar for the whole school -------------------------------------------------

alter table public.school_calendars
  alter column teacher_id drop not null,
  -- The school's calendar that this teacher's is kept the same as.
  add column from_id uuid references public.school_calendars (id) on delete set null,
  -- Who keeps the school's calendar.
  add column kept_by uuid references public.profiles (id) on delete set null,
  add constraint school_calendars_whose check (teacher_id is not null or from_id is null);
create unique index school_calendars_one_for_school on public.school_calendars (school_id, school_year) where teacher_id is null;
create index school_calendars_from_idx on public.school_calendars (from_id) where from_id is not null;
alter table public.day_types add column from_id uuid references public.day_types (id) on delete set null;
create index day_types_from_idx on public.day_types (from_id) where from_id is not null;
alter table public.school_periods add column from_id uuid references public.school_periods (id) on delete set null;
create index school_periods_from_idx on public.school_periods (from_id) where from_id is not null;

create function private.my_school_calendar_ids()
returns uuid[]
language sql
stable
security definer cost 5000
set search_path = ''
as $$ select case when private.is_admin() then (select coalesce(array_agg(c.id), '{}') from public.school_calendars c
                                                 where c.teacher_id is null and c.school_id = private.my_school()) else '{}'::uuid[] end; $$;

create policy school_calendars_school on public.school_calendars for select to authenticated
  using (id = any ((select private.my_school_calendar_ids())::uuid[]));
create policy school_periods_school on public.school_periods for select to authenticated
  using (school_calendar_id = any ((select private.my_school_calendar_ids())::uuid[]));
create policy day_types_school on public.day_types for select to authenticated
  using (school_calendar_id = any ((select private.my_school_calendar_ids())::uuid[]));
create policy school_days_school on public.school_days for select to authenticated
  using (school_calendar_id = any ((select private.my_school_calendar_ids())::uuid[]));
create policy calendar_changes_school on public.calendar_changes for select to authenticated
  using (school_calendar_id = any ((select private.my_school_calendar_ids())::uuid[]));
create policy day_type_time_sets_school on public.day_type_time_sets for select to authenticated
  using (exists (select 1 from public.day_types d where d.id = day_type_time_sets.day_type_id and d.school_calendar_id = any ((select private.my_school_calendar_ids())::uuid[])));
create policy day_type_times_school on public.day_type_times for select to authenticated
  using (exists (select 1 from public.day_types d where d.id = day_type_times.day_type_id and d.school_calendar_id = any ((select private.my_school_calendar_ids())::uuid[])));

create or replace function private.my_calendar(p_calendar_id uuid)
returns school_calendars
language plpgsql
stable
set search_path = ''
as $$
declare
  v_cal public.school_calendars;
begin
  select * into v_cal from public.school_calendars c
   where c.id = p_calendar_id
     and (c.teacher_id = (select auth.uid()) or (c.teacher_id is null and c.school_id = private.my_school() and private.is_admin()));
  if v_cal.id is null then
    perform private.deny();
  end if;
  return v_cal;
end;
$$;

create or replace function private.my_day_type(p_day_type_id uuid)
returns day_types
language plpgsql
stable
set search_path = ''
as $$
declare
  v_d public.day_types;
begin
  select d.* into v_d from public.day_types d join public.school_calendars c on c.id = d.school_calendar_id
   where d.id = p_day_type_id
     and (c.teacher_id = (select auth.uid()) or (c.teacher_id is null and c.school_id = private.my_school() and private.is_admin()));
  if v_d.id is null then
    perform private.deny();
  end if;
  return v_d;
end;
$$;

-- The days and times of a calendar that comes from the school are an admin's to
-- change. A teacher still marks days for their own classes.
create function private.check_not_from_school(p_calendar_id uuid)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if exists (select 1 from public.school_calendars c where c.id = p_calendar_id and c.from_id is not null) then
    raise exception 'mastery_lab: this calendar comes from your school, so only an admin can change it' using errcode = '55000';
  end if;
end;
$$;

-- "Period 3", "Per. 3", "P3" and "3" are the same period.
create function private.period_key(p_name text)
returns text
language sql
immutable
set search_path = ''
as $$ select lower(regexp_replace(btrim(coalesce(p_name, '')), '^(period|per\.?|p)\s*(?=\d)', '', 'i')); $$;

-- Makes each teacher's calendar the same as the school's: kinds of day, periods,
-- times and days. Their own marks stay.
create function private.push_school_calendar(p_calendar_id uuid, p_only uuid default null)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v    public.school_calendars;
  v_to uuid[];
  r    record;
begin
  select * into v from public.school_calendars c where c.id = p_calendar_id;
  if v.teacher_id is not null then
    return;
  end if;
  select coalesce(array_agg(c.id), '{}') into v_to from public.school_calendars c where c.from_id = v.id and (p_only is null or c.id = p_only);
  if v_to = '{}' then
    return;
  end if;
  update public.school_calendars c set time_zone = v.time_zone, first_day = v.first_day, last_day = v.last_day
   where c.id = any (v_to) and (c.time_zone, c.first_day, c.last_day) is distinct from (v.time_zone, v.first_day, v.last_day);

  insert into public.school_periods as t (school_calendar_id, name, position, meets, from_id)
  select k, s.name, s.position, s.meets, s.id from unnest(v_to) k cross join public.school_periods s
   where s.school_calendar_id = v.id
     and not exists (select 1 from public.school_periods x where x.school_calendar_id = k and x.from_id = s.id
                       and (x.name, x.position, x.meets) is not distinct from (s.name, s.position, s.meets))
  on conflict (school_calendar_id, name) do update set position = excluded.position, meets = excluded.meets, from_id = excluded.from_id;

  insert into public.day_types as t (school_calendar_id, title, base, times_set_at, color, in_use, from_id)
  select k, s.title, s.base, s.times_set_at, s.color, s.in_use, s.id from unnest(v_to) k cross join public.day_types s
   where s.school_calendar_id = v.id
     and not exists (select 1 from public.day_types x where x.school_calendar_id = k and x.from_id = s.id
                       and (x.title, x.base, x.times_set_at, x.color, x.in_use) is not distinct from (s.title, s.base, s.times_set_at, s.color, s.in_use))
  on conflict (school_calendar_id, title) do update
    set base = excluded.base, times_set_at = excluded.times_set_at, color = excluded.color, in_use = excluded.in_use, from_id = excluded.from_id;
  update public.day_types t
     set parent_id = (select p.id from public.day_types p where p.school_calendar_id = t.school_calendar_id and p.from_id = s.parent_id)
    from public.day_types s
   where t.school_calendar_id = any (v_to) and s.id = t.from_id
     and t.parent_id is distinct from (select p.id from public.day_types p where p.school_calendar_id = t.school_calendar_id and p.from_id = s.parent_id);

  -- Times, for the kinds of day whose times aren't the same.
  create temporary table if not exists pg_temp.times_to_push (day_type_id uuid, from_id uuid) on commit drop;
  truncate pg_temp.times_to_push;
  insert into pg_temp.times_to_push
  select t.id, t.from_id
    from public.day_types t
    left join lateral (select jsonb_agg(jsonb_build_array(x.weekdays, p.name, y.starts_at, y.ends_at) order by x.weekdays, p.name) as v
                         from public.day_type_time_sets x left join public.day_type_times y on y.set_id = x.id left join public.school_periods p on p.id = y.school_period_id
                        where x.day_type_id = t.id) a on true
    left join lateral (select jsonb_agg(jsonb_build_array(x.weekdays, p.name, y.starts_at, y.ends_at) order by x.weekdays, p.name) as v
                         from public.day_type_time_sets x left join public.day_type_times y on y.set_id = x.id left join public.school_periods p on p.id = y.school_period_id
                        where x.day_type_id = t.from_id) b on true
   where t.school_calendar_id = any (v_to) and t.from_id is not null and a.v is distinct from b.v;
  delete from public.day_type_time_sets x using pg_temp.times_to_push k where x.day_type_id = k.day_type_id;
  insert into public.day_type_time_sets (day_type_id, weekdays)
  select k.day_type_id, s.weekdays from pg_temp.times_to_push k join public.day_type_time_sets s on s.day_type_id = k.from_id;
  insert into public.day_type_times (day_type_id, set_id, school_period_id, starts_at, ends_at)
  select k.day_type_id, n.id, p.id, y.starts_at, y.ends_at
    from pg_temp.times_to_push k
    join public.day_types t on t.id = k.day_type_id
    join public.day_type_time_sets s on s.day_type_id = k.from_id
    join public.day_type_time_sets n on n.day_type_id = k.day_type_id and n.weekdays = s.weekdays
    join public.day_type_times y on y.set_id = s.id
    join public.school_periods p on p.school_calendar_id = t.school_calendar_id and p.from_id = y.school_period_id;

  -- Days: what the school's calendar says, its own marks first.
  for r in
    with want as (
      select x.* from (select distinct on (d.date) d.* from public.school_days d
                        where d.school_calendar_id = v.id order by d.date, (d.source = 'teacher') desc) x
       where x.day_type_id is not null),
    gone as (
      delete from public.school_days d where d.school_calendar_id = any (v_to) and d.source = 'calendar'
         and not exists (select 1 from want n where n.date = d.date)
      returning d.school_calendar_id, d.date),
    changed as (
      insert into public.school_days as d (school_calendar_id, date, source, day_type_id, event_uid, event_title, other_titles)
      select t.school_calendar_id, n.date, 'calendar', t.id, n.event_uid, n.event_title, n.other_titles
        from want n join public.day_types t on t.from_id = n.day_type_id and t.school_calendar_id = any (v_to)
      on conflict (school_calendar_id, date, source) do update
        set day_type_id = excluded.day_type_id, event_uid = excluded.event_uid, event_title = excluded.event_title, other_titles = excluded.other_titles
        where (d.day_type_id, d.event_title, d.other_titles) is distinct from (excluded.day_type_id, excluded.event_title, excluded.other_titles)
      returning d.school_calendar_id, d.date)
    select x.school_calendar_id as id, array_agg(x.date order by x.date) as dates
      from (select * from gone union all select * from changed) x group by 1
  loop
    if exists (select 1 from private.calendar_moves(r.id) m where m.state in ('move', 'earlier')) then
      insert into public.calendar_changes (school_calendar_id, dates) values (r.id, r.dates)
      on conflict (school_calendar_id) where status = 'pending'
      do update set dates = (select array_agg(distinct d order by d) from unnest(public.calendar_changes.dates || excluded.dates) d), detected_at = now();
    end if;
  end loop;
end;
$$;

-- A teacher's calendar starts coming from the school. One they had keeps their own
-- marks, and the periods their classes are linked to.
create function private.follow_school_calendar(p_calendar_id uuid, p_teacher_id uuid)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v    public.school_calendars;
  v_id uuid;
begin
  select * into v from public.school_calendars c where c.id = p_calendar_id;
  select c.id into v_id from public.school_calendars c
   where c.teacher_id = p_teacher_id and c.school_id = v.school_id and c.school_year = v.school_year for update;
  if v_id is null then
    insert into public.school_calendars (teacher_id, school_id, school_year, source, time_zone, from_id)
    values (p_teacher_id, v.school_id, v.school_year, 'manual', v.time_zone, v.id) returning id into v_id;
  else
    update public.school_calendars c
       set from_id = v.id, source = 'manual', google_calendar_id = null, ignored_events = '[]', extra_day_titles = '{}',
           synced_at = null, sync_error = null, sync_failed_since = null
     where c.id = v_id;
    -- The usual week they filled in; the days they marked one by one stay.
    delete from public.school_days d where d.school_calendar_id = v_id and d.source = 'teacher' and d.filled;
    -- Their "Per 3" is the school's "Period 3".
    update public.school_periods t set from_id = s.id, name = s.name
      from public.school_periods s
     where t.school_calendar_id = v_id and s.school_calendar_id = v.id
       and t.id = (select x.id from public.school_periods x where x.school_calendar_id = v_id and private.period_key(x.name) = private.period_key(s.name)
                    order by (x.name = s.name) desc, x.position, x.id limit 1);
    update public.day_types t set from_id = s.id, title = s.title
      from public.day_types s
     where t.school_calendar_id = v_id and s.school_calendar_id = v.id
       and t.id = (select x.id from public.day_types x where x.school_calendar_id = v_id and lower(x.title) = lower(s.title)
                    order by (x.title = s.title) desc, x.first_seen_at, x.id limit 1);
  end if;
  return v_id;
end;
$$;

-- Classes named for a period are linked to it.
create function private.link_periods_by_name(p_calendar_ids uuid[])
returns void
language sql
set search_path = ''
as $$
  update public.classes c
     set school_period_id = (select sp.id from public.school_periods sp where sp.school_calendar_id = k.id and private.period_key(sp.name) = private.period_key(c.section)
                              order by sp.position, sp.id limit 1)
    from public.school_calendars k, public.courses co
   where k.id = any (p_calendar_ids) and c.teacher_id = k.teacher_id and c.school_year = k.school_year and c.archived_at is null and c.school_period_id is null
     and co.id = c.course_id and co.school_id = k.school_id and co.closed_at is null and co.archived_at is null
     and exists (select 1 from public.school_periods sp where sp.school_calendar_id = k.id and private.period_key(sp.name) = private.period_key(c.section));
$$;

create function private.everyone_follows(p_calendar_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_school uuid := (select c.school_id from public.school_calendars c where c.id = p_calendar_id);
begin
  perform private.follow_school_calendar(p_calendar_id, m.user_id) from public.school_members m where m.school_id = v_school and m.teacher;
  perform private.push_school_calendar(p_calendar_id);
  perform private.link_periods_by_name((select array_agg(c.id) from public.school_calendars c where c.from_id = p_calendar_id));
end;
$$;

-- A new teacher gets the school's calendar, and a new class its period's times.
create function private.tg_new_teacher_calendar()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_id uuid;
begin
  for v_id in select c.id from public.school_calendars c
               where c.teacher_id is null and c.school_id = new.school_id and c.school_year >= private.current_school_year() loop
    perform private.push_school_calendar(v_id, private.follow_school_calendar(v_id, new.user_id));
  end loop;
  return null;
end;
$$;
create trigger school_members_calendar after insert on public.school_members
  for each row when (new.teacher) execute function private.tg_new_teacher_calendar();
create trigger school_members_calendar_later after update of teacher on public.school_members
  for each row when (new.teacher and not old.teacher) execute function private.tg_new_teacher_calendar();

create function private.tg_new_class_period()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.school_period_id is null and coalesce(new.section, '') <> '' then
    new.school_period_id := (
      select sp.id from public.school_calendars k join public.school_periods sp on sp.school_calendar_id = k.id
       where k.teacher_id = new.teacher_id and k.from_id is not null and k.school_year = new.school_year and k.school_id = private.course_school(new.course_id)
         and private.period_key(sp.name) = private.period_key(new.section)
       order by sp.position, sp.id limit 1);
  end if;
  return new;
end;
$$;
create trigger classes_school_period before insert on public.classes for each row execute function private.tg_new_class_period();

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
  perform private.check_not_from_school(v_cal.id);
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
  perform private.push_school_calendar(v_cal.id);
  return v_id;
end;
$$;

create or replace function public.delete_day_type(p_day_type_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_d public.day_types := private.my_day_type(p_day_type_id);
begin
  perform private.check_not_from_school(v_d.school_calendar_id);
  if exists (select 1 from public.school_days s where s.day_type_id = v_d.id) then
    raise exception 'mastery_lab: some days are this kind of day, so it can''t be deleted' using errcode = '23514';
  end if;
  update public.school_calendars c set extra_day_titles = array_remove(c.extra_day_titles, v_d.title)
   where c.id = v_d.school_calendar_id;
  -- The teachers' copies too, but for one they marked a day with themselves.
  delete from public.day_types d where d.from_id = v_d.id and not exists (select 1 from public.school_days s where s.day_type_id = d.id);
  delete from public.day_types d where d.id = v_d.id;
end;
$$;

create or replace function public.delete_day_type_time_set(p_day_type_id uuid, p_weekdays integer[])
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_d public.day_types := private.my_day_type(p_day_type_id);
begin
  perform private.check_not_from_school(v_d.school_calendar_id);
  delete from public.day_type_time_sets s
   where s.day_type_id = v_d.id and s.weekdays = private.weekdays_of(p_weekdays);
  if not exists (select 1 from public.day_type_time_sets s where s.day_type_id = v_d.id) then
    update public.day_types d set times_set_at = null where d.id = v_d.id;
  end if;
  perform private.push_school_calendar(v_d.school_calendar_id);
  return v_d.school_calendar_id;
end;
$$;

create or replace function public.save_day_type_times(p_day_type_id uuid, p_times jsonb, p_copied_from_id uuid DEFAULT NULL::uuid, p_weekdays integer[] DEFAULT '{}'::integer[], p_replaces integer[] DEFAULT NULL::integer[])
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
  perform private.check_not_from_school(v_d.school_calendar_id);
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
  perform private.push_school_calendar(v_d.school_calendar_id);
  return v_d.school_calendar_id;
end;
$$;

create or replace function public.fill_school_year(p_calendar_id uuid, p_weekdays uuid[], p_alternate uuid[] DEFAULT NULL::uuid[])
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
  perform private.check_not_from_school(v_cal.id);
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
  perform private.push_school_calendar(v_cal.id);
  return v_n;
end;
$$;

create or replace function public.mark_school_days(p_calendar_id uuid, p_from date, p_to date, p_day_type_id uuid)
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
  perform private.push_school_calendar(v_cal.id);
  return v_n;
end;
$$;

create or replace function public.clear_school_day_marks(p_calendar_id uuid, p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date)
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
  perform private.push_school_calendar(v_cal.id);
  return v_n;
end;
$$;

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
         -- Semester and quarter events, with their dates. One before today that the
         -- feed no longer has is kept, as with days.
         term_events = coalesce((
           select jsonb_agg(jsonb_build_object('title', t.title, 'from', t.f, 'to', t.l) order by t.f, t.title)
             from (select n.title, min(n.date) as f, max(n.date) as l from pg_temp.sync_events n
                    where n.title ~* '\m(semester|sem|quarter|qtr)\M' group by n.title
                   union all
                   select o.v ->> 'title', (o.v ->> 'from')::date, (o.v ->> 'to')::date
                     from jsonb_array_elements(c.term_events) o(v)
                    where (o.v ->> 'to')::date < (now() at time zone c.time_zone)::date
                      and not exists (select 1 from pg_temp.sync_events n where n.title = o.v ->> 'title')
                   order by 2, 1 limit 50) t), '[]'::jsonb),
         first_day = coalesce(c.first_day, (select min(s.date) from public.school_days s
                                             where s.school_calendar_id = c.id and s.source = 'calendar')),
         last_day = coalesce(c.last_day, (select max(s.date) from public.school_days s
                                           where s.school_calendar_id = c.id and s.source = 'calendar')),
         -- The feed's zone is taken on the first sync only; after that it's the teacher's to change.
         time_zone = case when c.synced_at is null and private.valid_time_zone(p_time_zone) then p_time_zone else c.time_zone end,
         synced_at = now(), sync_error = null, sync_failed_since = null
   where c.id = v_cal.id;

  perform private.push_school_calendar(v_cal.id);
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

drop function public.save_school_calendar(text, text, text, text, date, date);
create function public.save_school_calendar(p_school_year text, p_source text, p_google_calendar_id text, p_time_zone text, p_first_day date DEFAULT NULL::date, p_last_day date DEFAULT NULL::date, p_for_school boolean DEFAULT false)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role(case when p_for_school then 'admin' else 'teacher' end::public.app_role);
  v_owner uuid := case when not p_for_school then v_uid end;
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

  select * into v_old from public.school_calendars c where c.teacher_id is not distinct from v_owner and c.school_id = private.my_school() and c.school_year = p_school_year for update;
  perform private.check_not_from_school(v_old.id);
  if v_old.id is null then
    insert into public.school_calendars (kept_by, teacher_id, school_year, source, google_calendar_id, time_zone, first_day, last_day)
    values (case when p_for_school then v_uid end, v_owner, p_school_year, p_source, case when p_source = 'google' then v_gid end, p_time_zone, p_first_day, p_last_day)
    returning id into v_id;
    if p_for_school then
      perform private.everyone_follows(v_id);
    end if;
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
  if p_for_school then
    update public.school_calendars c set kept_by = v_uid where c.id = v_old.id;
    perform private.push_school_calendar(v_old.id);
  end if;
  return v_old.id;
end;
$$;

-- Kinds of day, periods and times, from one calendar into an empty one.
create function private.copy_calendar_parts(p_from_id uuid, p_to_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
begin
  insert into public.school_periods (school_calendar_id, name, position)
  select p_to_id, sp.name, sp.position from public.school_periods sp where sp.school_calendar_id = p_from_id;
  insert into public.day_types (school_calendar_id, title, times_set_at, color, in_use)
  select p_to_id, d.title, d.times_set_at, d.color, false from public.day_types d where d.school_calendar_id = p_from_id;
  perform private.set_day_type_parents(p_to_id);
  insert into public.day_type_time_sets (day_type_id, weekdays)
  select nd.id, s.weekdays
    from public.day_type_time_sets s
    join public.day_types od on od.id = s.day_type_id and od.school_calendar_id = p_from_id
    join public.day_types nd on nd.school_calendar_id = p_to_id and nd.title = od.title;
  insert into public.day_type_times (day_type_id, set_id, school_period_id, starts_at, ends_at)
  select nd.id, ns.id, nsp.id, t.starts_at, t.ends_at
    from public.day_type_times t
    join public.day_type_time_sets os on os.id = t.set_id
    join public.day_types od on od.id = os.day_type_id and od.school_calendar_id = p_from_id
    join public.day_types nd on nd.school_calendar_id = p_to_id and nd.title = od.title
    join public.day_type_time_sets ns on ns.day_type_id = nd.id and ns.weekdays = os.weekdays
    join public.school_periods osp on osp.id = t.school_period_id
    join public.school_periods nsp on nsp.school_calendar_id = p_to_id and nsp.name = osp.name;
end;
$$;

drop function public.copy_last_year_calendar(text);
create function public.copy_last_year_calendar(p_school_year text, p_for_school boolean default false)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role(case when p_for_school then 'admin' else 'teacher' end::public.app_role);
  v_owner uuid := case when not p_for_school then v_uid end;
  v_prev public.school_calendars;
  v_id   uuid;
begin
  if p_school_year is null or p_school_year !~ '^[0-9]{4}-[0-9]{2}$' then
    raise exception 'mastery_lab: a school year like 2026-27' using errcode = '22023';
  end if;
  if exists (select 1 from public.school_calendars c where c.teacher_id is not distinct from v_owner and c.school_id = private.my_school() and c.school_year = p_school_year) then
    raise exception 'mastery_lab: that year already has a school calendar' using errcode = '23505';
  end if;
  select * into v_prev from public.school_calendars c
   where c.teacher_id is not distinct from v_owner and c.school_id = private.my_school() and c.school_year < p_school_year
   order by c.school_year desc limit 1;
  if v_prev.id is null then
    raise exception 'mastery_lab: no earlier school calendar to copy' using errcode = '22023';
  end if;
  insert into public.school_calendars (kept_by, teacher_id, school_year, source, google_calendar_id, time_zone, extra_day_titles)
  values (case when p_for_school then v_uid end, v_owner, p_school_year, v_prev.source, v_prev.google_calendar_id, v_prev.time_zone, v_prev.extra_day_titles)
  returning id into v_id;
  perform private.copy_calendar_parts(v_prev.id, v_id);
  if p_for_school then
    perform private.everyone_follows(v_id);
  end if;
  return v_id;
end;
$$;

-- The first time: the calendars teachers already made, to start the school's from.
create function public.teachers_calendars(p_school_year text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_role('admin');
  v_school uuid := private.my_school();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', c.id, 'teacher', p.display_name, 'source', c.source, 'feed', c.google_calendar_id,
             'kinds', k.kinds, 'with_times', k.with_times,
             'last_day', (select max(d.date) from public.school_days d where d.school_calendar_id = c.id and d.day_type_id is not null))
             order by k.with_times desc, k.kinds desc, p.display_name, c.id)
      from public.school_calendars c join public.profiles p on p.id = c.teacher_id
      cross join lateral (select count(*)::int as kinds, (count(*) filter (where d.times_set_at is not null))::int as with_times
                            from public.day_types d where d.school_calendar_id = c.id and d.in_use) k
     where c.school_id = v_school and c.school_year = p_school_year and c.from_id is null and k.kinds > 0 and private.teaches_at(c.teacher_id, v_school)), '[]'::jsonb);
end;
$$;

create function public.use_calendar_for_school(p_calendar_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_role('admin');
  v_school uuid := private.my_school();
  v        public.school_calendars;
  v_id     uuid;
begin
  select * into v from public.school_calendars c where c.id = p_calendar_id and c.school_id = v_school and c.teacher_id is not null;
  if v.id is null then
    perform private.deny();
  end if;
  if exists (select 1 from public.school_calendars c where c.teacher_id is null and c.school_id = v_school and c.school_year = v.school_year) then
    raise exception 'mastery_lab: the school already has a calendar for that year' using errcode = '23505';
  end if;
  insert into public.school_calendars (kept_by, school_id, school_year, source, google_calendar_id, time_zone, first_day, last_day, extra_day_titles, ignored_events, synced_at, term_events)
  values (v_uid, v_school, v.school_year, v.source, v.google_calendar_id, v.time_zone, v.first_day, v.last_day, v.extra_day_titles, v.ignored_events, v.synced_at, v.term_events)
  returning id into v_id;
  perform private.copy_calendar_parts(v.id, v_id);
  -- Marks on top of a Google Calendar are for that teacher's own classes; a
  -- calendar marked by hand is all marks.
  insert into public.school_days (school_calendar_id, date, source, day_type_id, event_uid, event_title, other_titles, filled)
  select v_id, d.date, d.source, t.id, d.event_uid, d.event_title, d.other_titles, d.filled
    from public.school_days d left join public.day_types o on o.id = d.day_type_id left join public.day_types t on t.school_calendar_id = v_id and t.title = o.title
   where d.school_calendar_id = v.id and (d.source = 'calendar' or v.source = 'manual');
  update public.day_types d set in_use = exists (select 1 from public.school_days s where s.day_type_id = d.id) where d.school_calendar_id = v_id;
  perform private.everyone_follows(v_id);
  return v_id;
end;
$$;

-- Back to each teacher keeping their own, which starts as it is now.
create function public.stop_school_calendar(p_calendar_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('admin');
  v     public.school_calendars := private.my_calendar(p_calendar_id);
begin
  if v.teacher_id is not null then
    perform private.deny();
  end if;
  -- A calendar kept from Google goes on being, by each teacher's own.
  update public.school_calendars c
     set from_id = null, source = v.source, google_calendar_id = v.google_calendar_id, extra_day_titles = v.extra_day_titles, synced_at = v.synced_at
   where c.from_id = v.id;
  update public.school_days d set source = 'teacher'
    from public.school_calendars c
   where v.source = 'manual' and c.id = d.school_calendar_id and c.teacher_id is not null and c.school_id = v.school_id and c.school_year = v.school_year
     and d.source = 'calendar' and not exists (select 1 from public.school_days t where t.school_calendar_id = d.school_calendar_id and t.date = d.date and t.source = 'teacher');
  delete from public.school_calendars c where c.id = v.id;
end;
$$;

-- For the school's calendar page: how many teachers have it, and the due times that
-- the days ahead move. Each teacher says yes to their own.
create function public.school_calendar_use(p_calendar_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('admin');
  v     public.school_calendars := private.my_calendar(p_calendar_id);
begin
  return jsonb_build_object(
    'teachers', (select count(*) from public.school_calendars c where c.from_id = v.id),
    'keeper', (select p.display_name from public.profiles p where p.id = v.kept_by),
    'moves', (select count(*) from public.school_calendars c cross join lateral private.calendar_moves(c.id) m where c.from_id = v.id and m.state in ('move', 'earlier')));
end;
$$;

-- For a teacher whose calendar comes from the school: who keeps it.
create function public.school_calendar_keeper()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select p.display_name
    from public.school_calendars c join public.school_calendars s on s.id = c.from_id join public.profiles p on p.id = s.kept_by
   where c.teacher_id = (select auth.uid()) and c.school_id = private.my_school() order by c.school_year desc limit 1;
$$;

create or replace function public.admin_terms(p_school_year text DEFAULT NULL::text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('admin');
  v_school uuid := private.my_school();
  v_year text := private.require_school_year(p_school_year);
  v_cal  uuid;
begin
  select c.id into v_cal
    from public.school_calendars c
    left join public.school_days d on d.school_calendar_id = c.id and d.day_type_id is not null
   where c.school_year = v_year and c.school_id = v_school
   group by c.id having count(distinct d.date) > 0
   order by (c.teacher_id is null) desc, count(distinct d.date) desc, c.created_at, c.id limit 1;
  return jsonb_build_object(
    'school_year', v_year,
    'dates', (select private.terms_json(t, null) from public.term_dates t where t.course_id is null and t.school_id = v_school and t.school_year = v_year),
    'own', (select coalesce(jsonb_object_agg(t.course_id, private.terms_json(t, null)), '{}'::jsonb)
              from public.term_dates t join public.courses co on co.id = t.course_id
             where co.school_id = v_school and co.school_year = v_year and co.archived_at is null),
    'one_semester', (select coalesce(jsonb_agg(co.id), '[]'::jsonb) from public.courses co
                      where co.school_id = v_school and co.school_year = v_year and co.archived_at is null and co.runs <> 'year'),
    'events', (select coalesce(jsonb_agg(distinct e.v), '[]'::jsonb)
                 from public.school_calendars c cross join lateral jsonb_array_elements(c.term_events) e(v)
                where c.school_year = v_year and c.school_id = v_school),
    -- A teacher's mark for a date wins over the calendar's.
    'days', (select coalesce(jsonb_agg(x.date order by x.date), '[]'::jsonb)
               from (select distinct on (d.date) d.date, d.day_type_id from public.school_days d
                      where d.school_calendar_id = v_cal order by d.date, (d.source = 'teacher') desc) x
              where x.day_type_id is not null),
    'time_zone', coalesce((select c.time_zone from public.school_calendars c where c.id = v_cal), (select s.time_zone from public.schools s where s.id = v_school)));
end;
$$;

create or replace function private.school_time_zone(p_school_id uuid, p_school_year text)
returns text
language sql
stable
set search_path = ''
as $$
  select coalesce(
    (select c.time_zone from public.school_calendars c
      where c.school_year = p_school_year and c.school_id = p_school_id and private.valid_time_zone(c.time_zone)
      group by c.time_zone order by bool_or(c.teacher_id is null) desc, count(*) desc, c.time_zone limit 1),
    (select s.time_zone from public.schools s where s.id = p_school_id), 'America/Los_Angeles');
$$;

-- 3. Choices for classes ----------------------------------------------------------------

-- What a choice changed in a class, to undo it and to tell its teachers.
create table public.school_choice_changes (
  id         bigint generated always as identity primary key,
  batch_id   uuid not null,
  school_id  uuid not null references public.schools (id) on delete cascade,
  course_id  uuid not null references public.courses (id) on delete cascade,
  choice     text not null check (choice in ('late', 'comparison', 'after_close', 'games')),
  was        jsonb not null,
  changed_by uuid references public.profiles (id) on delete set null,
  at         timestamptz not null default now(),
  undone_at  timestamptz
);
create index school_choice_changes_course_idx on public.school_choice_changes (course_id, at desc);
create index school_choice_changes_batch_idx on public.school_choice_changes (batch_id);

-- The one step that can be undone: the choices as they were before the last save.
create table public.school_choice_undo (
  school_id uuid primary key references public.schools (id) on delete cascade,
  batch_id  uuid not null,
  was       jsonb not null,
  at        timestamptz not null default now()
);

create function private.choices_of(s public.schools)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'late', s.late, 'late_fixed', s.late_fixed, 'comparison_on', s.comparison_on, 'comparison_fixed', s.comparison_fixed,
    'after_close_on', s.after_close_on, 'after_close_fixed', s.after_close_fixed, 'games_on', s.games_on, 'games_fixed', s.games_fixed,
    'observers_on', s.observers_on, 'teachers_make_classes', s.teachers_make_classes);
$$;

-- Late work as a class has it, only the part that a school decides. No policy is
-- no credit until the teacher changes it; one with only a grade for missing work
-- leaves late work at full credit.
create function private.late_part(lp public.course_late_policy)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case when lp.applied_at is null or not (lp.late_on or lp.missing_on) then null
              when lp.late_on then jsonb_build_object('late_percent', lp.late_percent, 'late_interval', lp.late_interval, 'lowest_percent', lp.lowest_percent)
              else '{"late_percent": 0, "late_interval": "day", "lowest_percent": 0}'::jsonb end;
$$;

-- No credit until the teacher changes it.
create function private.no_late_credit()
returns jsonb
language sql
immutable
set search_path = ''
as $$ select '{"late_percent": 100, "late_interval": "day", "lowest_percent": 0}'::jsonb; $$;

create function private.clean_choices(p jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_key text;
  v_l   jsonb := p -> 'late';
begin
  foreach v_key in array array['late_fixed', 'comparison_on', 'comparison_fixed', 'after_close_on', 'after_close_fixed', 'games_on', 'games_fixed', 'observers_on', 'teachers_make_classes'] loop
    if jsonb_typeof(p -> v_key) is distinct from 'boolean' then
      raise exception 'mastery_lab: every choice needs an answer' using errcode = '22023';
    end if;
  end loop;
  if v_l is not null and jsonb_typeof(v_l) <> 'null' then
    v_l := private.clean_late_policy(private.late_policy_defaults() || v_l || jsonb_build_object('late_on', true)) - 'missing_on' - 'missing_percent' - 'late_on';
  elsif (p ->> 'late_fixed')::boolean then
    -- The same in every class, also where the teacher gives a grade for missing work.
    v_l := private.no_late_credit();
  else
    v_l := null;
  end if;
  return p || jsonb_build_object('late', v_l);
end;
$$;

-- Whether a choice is the same for every class at this class's school.
create function private.choice_fixed(p_course_id uuid, p_choice text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce((select case p_choice when 'late' then s.late_fixed when 'comparison' then s.comparison_fixed when 'after_close' then s.after_close_fixed when 'games' then s.games_fixed end
                     from public.courses co join public.schools s on s.id = co.school_id where co.id = p_course_id), false);
$$;

create function private.check_choice(p_course_id uuid, p_choice text)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if private.choice_fixed(p_course_id, p_choice) then
    raise exception 'mastery_lab: your school sets this for every class' using errcode = '55000';
  end if;
end;
$$;

-- For a class's settings: what the school decided, and who to ask.
create function public.class_choices_fixed(p_course_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.act_teacher('see', jsonb_build_array(p_course_id));
begin
  return (select jsonb_build_object('late', s.late_fixed, 'comparison', s.comparison_fixed, 'after_close', s.after_close_fixed, 'games', s.games_fixed)
            from public.courses co join public.schools s on s.id = co.school_id where co.id = p_course_id and co.teacher_id = v_uid);
end;
$$;

-- A new class starts with its school's choices. Where one is the same for every
-- class, nothing (a copied class, an import) can bring a different one.
create function private.tg_course_choices()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  s public.schools;
begin
  if coalesce(current_setting('mastery_lab.as_it_was', true), '') = 'on' then
    return new;
  end if;
  select * into s from public.schools x where x.id = new.school_id;
  if tg_op = 'INSERT' or s.comparison_fixed then new.show_score_comparison := s.comparison_on; end if;
  if tg_op = 'INSERT' or s.after_close_fixed then new.show_questions_after_close := s.after_close_on; end if;
  if tg_op = 'INSERT' or s.games_fixed then new.game_quest := s.games_on; new.game_race := s.games_on; end if;
  return new;
end;
$$;
-- After courses_school, which finds the school.
create trigger courses_school_choices before insert or update of show_score_comparison, show_questions_after_close, game_quest, game_race on public.courses
  for each row execute function private.tg_course_choices();

create function private.tg_course_late()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_late jsonb;
begin
  if coalesce(current_setting('mastery_lab.as_it_was', true), '') = 'on' then
    return null;
  end if;
  v_late := (select s.late from public.schools s where s.id = new.school_id);
  if v_late is not null then
    insert into public.course_late_policy (course_id, teacher_id, late_on, late_percent, late_interval, lowest_percent, applied_at, applied_by)
    values (new.id, new.teacher_id, true, (v_late ->> 'late_percent')::numeric, v_late ->> 'late_interval', (v_late ->> 'lowest_percent')::numeric, now(), new.teacher_id);
  end if;
  return null;
end;
$$;
create trigger courses_school_late after insert on public.courses for each row execute function private.tg_course_late();

-- Late work that's the same for every class. A grade for missing work stays the teacher's.
create function private.tg_late_fixed()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  s public.schools;
begin
  if coalesce(current_setting('mastery_lab.as_it_was', true), '') = 'on' then
    return new;
  end if;
  select x.* into s from public.schools x where x.id = private.course_school(new.course_id);
  if not s.late_fixed then
    return new;
  end if;
  new.late_on := s.late is not null;
  if s.late is not null then
    new.late_percent := (s.late ->> 'late_percent')::numeric;
    new.late_interval := s.late ->> 'late_interval';
    new.lowest_percent := (s.late ->> 'lowest_percent')::numeric;
  end if;
  if new.pending is not null then
    new.pending := new.pending || jsonb_build_object('late_on', s.late is not null) || coalesce(s.late, '{}'::jsonb);
  end if;
  return new;
end;
$$;
create trigger course_late_policy_school before insert or update on public.course_late_policy for each row execute function private.tg_late_fixed();

create or replace function public.set_score_comparison(p_course_id uuid, p_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_course_teacher(p_course_id, 'all');
  if p_on is null then
    raise exception 'mastery_lab: pick on or off' using errcode = '22023';
  end if;
  perform private.check_choice(p_course_id, 'comparison');
  update public.courses co set show_score_comparison = p_on where co.id = p_course_id;
end;
$$;

create or replace function public.show_questions_after_close(p_course_id uuid, p_show boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.act_teacher('all', jsonb_build_array(p_course_id));
begin
  if p_show is null then
    perform private.deny();
  end if;
  perform private.lock_own_course(p_course_id, v_uid);
  perform private.check_choice(p_course_id, 'after_close');
  update public.courses co set show_questions_after_close = p_show where co.id = p_course_id;
end;
$$;

create or replace function public.show_test_questions_after_close(p_assessment_id uuid, p_show boolean DEFAULT NULL::boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.act_teacher('all', jsonb_build_array(p_assessment_id));
begin
  if p_show is not null then
    perform private.check_choice((select a.course_id from public.activities a where a.assessment_id = p_assessment_id), 'after_close');
  end if;
  update public.assessments t set show_questions_after_close = p_show where t.id = p_assessment_id and t.teacher_id = v_uid;
  if not found then
    perform private.deny();
  end if;
end;
$$;

create or replace function private.questions_put_away(p_assessment_assignment_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce((
    select co.closed_at is not null and not coalesce(case when not private.choice_fixed(co.id, 'after_close') then t.show_questions_after_close end, co.show_questions_after_close)
      from public.assessment_assignments aa
      join public.assessments t on t.id = aa.assessment_id
      join public.classes c on c.id = aa.class_id
      join public.courses co on co.id = c.course_id
     where aa.id = p_assessment_assignment_id), false);
$$;

create or replace function public.save_game_settings(p_course_id uuid, p_settings jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.act_teacher('all', jsonb_build_array(p_course_id, p_settings));
  v_key text;
  v_val jsonb;
begin
  perform private.lock_own_course(p_course_id, v_uid);
  if p_settings is null or jsonb_typeof(p_settings) <> 'object' then
    raise exception 'mastery_lab: invalid settings' using errcode = '22023';
  end if;
  for v_key, v_val in select * from jsonb_each(p_settings) loop
    if v_key in ('quest', 'race') then
      perform private.check_choice(p_course_id, 'games');
      if jsonb_typeof(v_val) <> 'boolean' then
        raise exception 'mastery_lab: invalid settings' using errcode = '22023';
      end if;
      if v_key = 'quest' then
        update public.courses c set game_quest = v_val::boolean where c.id = p_course_id;
      else
        update public.courses c set game_race = v_val::boolean where c.id = p_course_id;
      end if;
    elsif v_key = 'daily_goal' then
      if jsonb_typeof(v_val) <> 'number' or v_val::numeric <> trunc(v_val::numeric)
         or v_val::numeric not between 5 and 100 then
        raise exception 'mastery_lab: the daily goal must be a whole number from 5 to 100' using errcode = '22023';
      end if;
      update public.courses c set daily_star_goal = v_val::int where c.id = p_course_id;
    else
      raise exception 'mastery_lab: unknown setting %', v_key using errcode = '22023';
    end if;
  end loop;
  return (select jsonb_build_object('quest', c.game_quest, 'race', c.game_race, 'daily_goal', c.daily_star_goal)
            from public.courses c where c.id = p_course_id);
end;
$$;

create or replace function public.create_course(p_name text, p_subject text, p_school_year text, p_period_labels text[], p_late_policy jsonb DEFAULT NULL::jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_class_maker();
  v_year   text := private.require_school_year(p_school_year);
  v_labels text[];
  v_label  text;
  v_course uuid;
  v_class  uuid;
  v_policy jsonb := case when p_late_policy is not null then private.clean_late_policy(p_late_policy) end;
begin
  select coalesce(array_agg(l order by o), '{}') into v_labels
    from (select btrim(x) as l, o from unnest(p_period_labels) with ordinality u(x, o)) s
   where l <> '';
  if cardinality(v_labels) not between 1 and 20 then
    raise exception 'mastery_lab: a class needs 1 to 20 periods' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(v_labels) l where char_length(l) > 60) then
    raise exception 'mastery_lab: a period name can be up to 60 characters' using errcode = '22023';
  end if;
  if (select count(distinct lower(l)) from unnest(v_labels) l) <> cardinality(v_labels) then
    raise exception 'mastery_lab: each period needs a different name' using errcode = '22023';
  end if;

  insert into public.courses (school_id, teacher_id, name, subject, school_year)
  values (private.my_school(), v_uid, btrim(p_name), coalesce(nullif(btrim(p_subject), ''), 'chemistry'), v_year)
  returning id into v_course;

  foreach v_label in array v_labels loop
    insert into public.classes (teacher_id, name, section, school_year, course_id)
    values (v_uid, btrim(p_name), v_label, v_year, v_course)
    returning id into v_class;
    insert into public.class_join_codes (class_id, code) values (v_class, private.generate_join_code());
  end loop;

  -- A new class has no grades to change, so its policy starts applied.
  if private.late_policy_effective(v_policy) is not null then
    insert into public.course_late_policy (course_id, teacher_id, missing_on, missing_percent, late_on, late_percent,
                                           late_interval, lowest_percent, applied_at, applied_by)
    values (v_course, v_uid, (v_policy ->> 'missing_on')::boolean, (v_policy ->> 'missing_percent')::numeric,
            (v_policy ->> 'late_on')::boolean, (v_policy ->> 'late_percent')::numeric,
            v_policy ->> 'late_interval', (v_policy ->> 'lowest_percent')::numeric, now(), v_uid)
    -- The school's usual one is there already.
    on conflict (course_id) do update set missing_on = excluded.missing_on, missing_percent = excluded.missing_percent, late_on = excluded.late_on,
      late_percent = excluded.late_percent, late_interval = excluded.late_interval, lowest_percent = excluded.lowest_percent;
    insert into public.course_late_policy_applies (course_id, teacher_id, before, after, grades_changed)
    values (v_course, v_uid, null, v_policy, 0);
  end if;
  return v_course;
end;
$$;

create or replace function private.require_class_maker()
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  if not private.is_admin() and not coalesce((select s.teachers_make_classes from public.schools s where s.id = private.my_school()), false) then
    raise exception 'mastery_lab: your school''s admin makes the classes' using errcode = '42501';
  end if;
  return v_uid;
end;
$$;

create or replace function private.keep_copy(p_course_id uuid)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_id   uuid;
  v_copy uuid;
begin
  if not exists (select 1 from public.units u where u.course_id = p_course_id) and not exists (select 1 from public.activities a where a.course_id = p_course_id)
     and not exists (select 1 from public.learning_objectives lo where lo.course_id = p_course_id) then
    return null;
  end if;
  -- As the teacher had it, whatever the school chose since.
  perform set_config('mastery_lab.as_it_was', 'on', true);
  insert into public.courses (school_id, teacher_id, name, subject, school_year, runs, quarters)
  select co.school_id, co.teacher_id, left(co.name, 113) || ' (copy)', co.subject, co.school_year, co.runs, co.quarters from public.courses co where co.id = p_course_id
  returning id into v_id;
  perform set_config('mastery_lab.as_it_was', '', true);
  v_copy := (private.copy_course(p_course_id, v_id, null, false) ->> 'copy_id')::uuid;
  update public.courses co set archived_at = now() where co.id = v_id;
  return v_copy;
end;
$$;

-- The classes a choice reaches when it's the same for every class: open ones, this
-- year's and later, that have it different now.
create function private.classes_to_change(p_school_id uuid, p jsonb)
returns table (course_id uuid, choice text, was jsonb)
language sql
stable
set search_path = ''
as $$
  with open_ones as (
    select co.*, private.late_part(lp) as late
      from public.courses co left join public.course_late_policy lp on lp.course_id = co.id
     where co.school_id = p_school_id and co.archived_at is null and co.closed_at is null and co.school_year >= private.current_school_year())
  select x.id, 'late', jsonb_build_object('late', x.late) from open_ones x
   where (p ->> 'late_fixed')::boolean and coalesce(x.late, private.no_late_credit()) is distinct from p -> 'late'
  union all
  select x.id, 'comparison', jsonb_build_object('on', x.show_score_comparison) from open_ones x
   where (p ->> 'comparison_fixed')::boolean and x.show_score_comparison <> (p ->> 'comparison_on')::boolean
  union all
  select x.id, 'after_close', jsonb_build_object('on', x.show_questions_after_close) from open_ones x
   where (p ->> 'after_close_fixed')::boolean and x.show_questions_after_close <> (p ->> 'after_close_on')::boolean
  union all
  select x.id, 'games', jsonb_build_object('quest', x.game_quest, 'race', x.game_race) from open_ones x
   where (p ->> 'games_fixed')::boolean and (x.game_quest <> (p ->> 'games_on')::boolean or x.game_race <> (p ->> 'games_on')::boolean);
$$;

create function private.choice_classes(p_school_id uuid, p jsonb)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('choice', t.choice, 'course_id', co.id, 'class', co.name, 'teacher', pr.display_name) order by t.choice, pr.display_name, co.name, co.id), '[]'::jsonb)
    from private.classes_to_change(p_school_id, p) t join public.courses co on co.id = t.course_id join public.profiles pr on pr.id = private.main_teacher(co.id);
$$;

create function public.school_settings()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_role('admin');
  v_school uuid := private.my_school();
begin
  return (select jsonb_build_object(
    'look', private.school_look(s.id), 'name', s.name, 'short_name', s.short_name, 'slug', s.slug, 'time_zone', s.time_zone,
    'choices', private.choices_of(s),
    'undo', exists (select 1 from public.school_choice_undo u where u.school_id = s.id and u.at > now() - interval '1 day'))
    from public.schools s where s.id = v_school);
end;
$$;

-- Which classes a save would change, before it's saved.
create function public.check_school_choices(p_choices jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('admin');
begin
  return private.choice_classes(private.my_school(), private.clean_choices(p_choices));
end;
$$;

create function private.set_school_choices(p_school_id uuid, p jsonb)
returns void
language sql
set search_path = ''
as $$
  update public.schools s
     set late = nullif(p -> 'late', 'null'::jsonb), late_fixed = (p ->> 'late_fixed')::boolean,
         comparison_on = (p ->> 'comparison_on')::boolean, comparison_fixed = (p ->> 'comparison_fixed')::boolean,
         after_close_on = (p ->> 'after_close_on')::boolean, after_close_fixed = (p ->> 'after_close_fixed')::boolean,
         games_on = (p ->> 'games_on')::boolean, games_fixed = (p ->> 'games_fixed')::boolean,
         observers_on = (p ->> 'observers_on')::boolean, teachers_make_classes = (p ->> 'teachers_make_classes')::boolean, updated_at = now()
   where s.id = p_school_id;
$$;

create function private.set_class_choice(p_course_id uuid, p_choice text, p jsonb)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if p_choice = 'comparison' then
    update public.courses co set show_score_comparison = (p ->> 'on')::boolean where co.id = p_course_id;
  elsif p_choice = 'after_close' then
    update public.courses co set show_questions_after_close = (p ->> 'on')::boolean where co.id = p_course_id;
  elsif p_choice = 'games' then
    update public.courses co set game_quest = (p ->> 'quest')::boolean, game_race = (p ->> 'race')::boolean where co.id = p_course_id;
  else
    p := nullif(p -> 'late', 'null'::jsonb);
    insert into public.course_late_policy as lp (course_id, teacher_id, late_on, late_percent, late_interval, lowest_percent, applied_at, applied_by)
    select co.id, co.teacher_id, p is not null, coalesce((p ->> 'late_percent')::numeric, 10), coalesce(p ->> 'late_interval', 'day'), coalesce((p ->> 'lowest_percent')::numeric, 0), now(), (select auth.uid())
      from public.courses co where co.id = p_course_id
    on conflict (course_id) do update
      set late_on = excluded.late_on, applied_at = excluded.applied_at, applied_by = excluded.applied_by,
          late_percent = case when excluded.late_on then excluded.late_percent else lp.late_percent end,
          late_interval = case when excluded.late_on then excluded.late_interval else lp.late_interval end,
          lowest_percent = case when excluded.late_on then excluded.lowest_percent else lp.lowest_percent end;
  end if;
end;
$$;

create function public.save_school_choices(p_choices jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_role('admin');
  v_school uuid := private.my_school();
  v_new    jsonb := private.clean_choices(p_choices);
  v_old    jsonb;
  v_batch  uuid := gen_random_uuid();
  v_told   jsonb;
  r        record;
begin
  select private.choices_of(s) into v_old from public.schools s where s.id = v_school for update;
  v_told := private.choice_classes(v_school, v_new);
  insert into public.school_choice_changes (batch_id, school_id, course_id, choice, was, changed_by)
  select v_batch, v_school, t.course_id, t.choice, t.was, v_uid from private.classes_to_change(v_school, v_new) t;
  perform private.set_school_choices(v_school, v_new);
  for r in select c.course_id, c.choice from public.school_choice_changes c where c.batch_id = v_batch loop
    perform private.set_class_choice(r.course_id, r.choice, case r.choice
      when 'late' then jsonb_build_object('late', v_new -> 'late') when 'comparison' then jsonb_build_object('on', v_new -> 'comparison_on')
      when 'after_close' then jsonb_build_object('on', v_new -> 'after_close_on') else jsonb_build_object('quest', v_new -> 'games_on', 'race', v_new -> 'games_on') end);
  end loop;
  insert into public.school_choice_undo (school_id, batch_id, was) values (v_school, v_batch, v_old)
  on conflict (school_id) do update set batch_id = excluded.batch_id, was = excluded.was, at = now();
  return v_told;
end;
$$;

create function public.undo_school_choices()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_role('admin');
  v_school uuid := private.my_school();
  v_undo   public.school_choice_undo;
  r        record;
begin
  delete from public.school_choice_undo u where u.school_id = v_school and u.at > now() - interval '1 day' returning * into v_undo;
  if v_undo.school_id is null then
    raise exception 'mastery_lab: there''s nothing to undo' using errcode = 'P0001';
  end if;
  perform private.set_school_choices(v_school, v_undo.was);
  for r in select c.course_id, c.choice, c.was from public.school_choice_changes c join public.courses co on co.id = c.course_id
            where c.batch_id = v_undo.batch_id and co.closed_at is null and co.school_id = v_school loop
    perform private.set_class_choice(r.course_id, r.choice, r.was);
  end loop;
  update public.school_choice_changes c set undone_at = now() where c.batch_id = v_undo.batch_id;
end;
$$;

create or replace function public.teacher_news_events()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  return jsonb_build_object(
    'moves', coalesce((
      select jsonb_agg(jsonb_build_object('id', m.id, 'course', co.name, 'got', m.to_id = v_uid, 'at', m.at,
                                          'course_id', case when private.main_teacher(co.id) = v_uid then co.id end,
                                          'other', (select pr.display_name from public.profiles pr where pr.id = case when m.to_id = v_uid then m.from_id else m.to_id end)) order by m.id desc)
        from public.class_moves m join public.courses co on co.id = m.course_id and co.school_id <> all ((select private.schools_aside())::uuid[])
       where v_uid in (m.from_id, m.to_id) and m.undone_at is null and m.at > now() - interval '14 days'), '[]'::jsonb),
    'left', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.at desc)
        from (
          select at.id as attempt_id, pr.display_name as student, t.id as test_id, t.title, t.kind, c.id as class_id, co.id as course_id, co.name as course,
                 coalesce(nullif(btrim(c.section), ''), c.name) as period, max(ev.occurred_at) as at, count(*)::int as times
            from public.assessment_assignments aa
            join public.assessments t on t.id = aa.assessment_id
            join public.classes c on c.id = aa.class_id and c.archived_at is null
            join public.courses co on co.id = c.course_id and co.school_id <> all ((select private.schools_aside())::uuid[])
            join public.assessment_events ev on ev.assignment_id = aa.id and ev.kind = 'left' and ev.occurred_at > now() - interval '14 days'
            join public.assessment_attempts at on at.id = ev.attempt_id and not at.practice
            join public.profiles pr on pr.id = ev.student_id
           where (aa.teacher_id = v_uid and not coalesce(aa.class_id = any ((select private.given_away_class_ids())::uuid[]), false) or aa.class_id = any (private.home_class_ids())) and not private.is_test_student(ev.student_id)
             and not exists (select 1 from public.assessment_events y where y.excuses_event_id = ev.id)
           group by at.id, pr.display_name, t.id, c.id, co.id
           order by 10 desc limit 50) x), '[]'::jsonb),
    'imports', coalesce((
      select jsonb_agg(jsonb_build_object('id', i.id, 'course_id', i.course_id, 'course', co.name, 'status', i.status, 'at', i.finished_at) order by i.finished_at desc)
        from public.course_imports i join public.courses co on co.id = i.course_id and co.school_id <> all ((select private.schools_aside())::uuid[])
       where i.teacher_id = v_uid and i.course_id <> all (private.given_away_course_ids()) and i.status in ('done', 'failed') and i.finished_at > now() - interval '14 days'), '[]'::jsonb),
    -- An admin made something the same for every class.
    'choices', coalesce((
      select jsonb_agg(jsonb_build_object('id', k.batch_id, 'choice', k.choice, 'courses', k.courses, 'at', k.at) order by k.at desc)
        from (select c.batch_id, c.choice, max(c.at) as at, jsonb_agg(jsonb_build_object('id', co.id, 'name', co.name) order by co.name, co.id) as courses
                from public.school_choice_changes c join public.courses co on co.id = c.course_id and co.school_id <> all ((select private.schools_aside())::uuid[])
               where co.id in (select private.whole_course_ids(v_uid)) and co.archived_at is null and c.undone_at is null and c.at > now() - interval '14 days'
               group by 1, 2) k), '[]'::jsonb),
    -- An admin asks for a semester's grades to be marked ready.
    'reminders', coalesce((
      select jsonb_agg(jsonb_build_object('course_id', co.id, 'course', co.name, 'term', k.term, 'at', k.reminded_at) order by k.reminded_at desc)
        from public.semester_closings k join public.courses co on co.id = k.course_id and co.school_id <> all ((select private.schools_aside())::uuid[])
       where co.id in (select private.whole_course_ids(v_uid)) and co.archived_at is null and k.ready_at is null and k.reminded_at > now() - interval '14 days'), '[]'::jsonb));
end;
$$;

-- Observers, on or off for the whole school. Off hides students from them; the
-- links stay, so on again is as it was.
create view private.open_parent_links as
  select l.* from public.parent_links l
   where not exists (select 1 from public.school_members m where m.user_id = l.student_id)
      or exists (select 1 from public.school_members m join public.schools s on s.id = m.school_id
                  where m.user_id = l.student_id and s.observers_on and s.off_at is null);
revoke all on private.open_parent_links from public, anon, authenticated, service_role;

create or replace function private.can_read_post(p_post_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from public.class_posts p where p.id = p_post_id and (p.teacher_id = (select auth.uid()) and not private.gave_away('post', p.id) or private.shares('post', p.id)))
      or exists (
        select 1 from public.class_posts p
          join public.class_post_periods pp on pp.post_id = p.id
          join public.classes c on c.id = pp.class_id and c.archived_at is null
          join public.class_enrollments ce on ce.class_id = pp.class_id and ce.status = 'active'
         where p.id = p_post_id and p.appears_at <= now()
           and (ce.student_id = (select auth.uid())
                or (private.user_has_role((select auth.uid()), 'parent')
                    and exists (select 1 from private.open_parent_links l
                                 where l.parent_id = (select auth.uid()) and l.student_id = ce.student_id))));
$$;

create or replace function private.family_can_read(p_kind text, p_item_id uuid)
returns boolean
language sql
stable
security definer COST 5000
set search_path = ''
as $$
  select exists (
    select 1
      from (select a.course_id from public.resources r join public.activities a on a.resource_id = r.id
             where p_kind = 'resource' and r.id = p_item_id and r.visible and private.unit_shown(a.unit_id)
            union all
            select a.course_id from public.unit_notes n join public.activities a on a.note_id = n.id
             where p_kind = 'note' and n.id = p_item_id and n.visible and private.unit_shown(a.unit_id)
            union all
            select s.course_id from public.course_syllabi s where p_kind = 'syllabus' and s.id = p_item_id and s.visible) i
      join public.classes c on c.course_id = i.course_id and c.archived_at is null
      join public.class_enrollments ce on ce.class_id = c.id and ce.status = 'active'
      join private.open_parent_links l on l.student_id = ce.student_id
     where not (p_kind = 'note' and exists (select 1 from public.note_waits w where w.note_id = p_item_id and w.class_id = c.id))
       and l.parent_id = (select auth.uid()) and private.user_has_role((select auth.uid()), 'parent'));
$$;

-- The answer key of notes, too.
create or replace function private.can_read_finished(p_note_id uuid)
returns boolean
language sql
stable security definer
cost 5000
set search_path = ''
as $$
  select private.teaches_note(p_note_id)
      or exists (select 1
                   from public.note_gives g
                   join public.unit_notes n on n.id = g.note_id and n.visible
                   join public.activities a on a.note_id = n.id
                   join public.classes c on c.id = g.class_id and c.course_id = a.course_id
                   join public.class_enrollments e on e.class_id = c.id and e.status = 'active'
                  where g.note_id = p_note_id and private.unit_shown(a.unit_id)
                    and not exists (select 1 from public.note_waits w where w.note_id = g.note_id and w.class_id = g.class_id)
                    and (e.student_id = (select auth.uid())
                         or (c.archived_at is null and private.user_has_role((select auth.uid()), 'parent')
                             and exists (select 1 from private.open_parent_links l where l.student_id = e.student_id and l.parent_id = (select auth.uid())))));
$$;

create or replace function private.family_periods(p_student_id uuid, p_course_id uuid)
returns uuid[]
language sql
stable
set search_path = ''
as $$
  select case when p_student_id is not null
                   and private.user_has_role((select auth.uid()), 'parent')
                   and exists (select 1 from private.open_parent_links l where l.parent_id = (select auth.uid()) and l.student_id = p_student_id)
              then private.student_periods(p_course_id, p_student_id)
              else '{}'::uuid[] end;
$$;

create or replace function public.family_class_news()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('parent');
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object('post_id', x.post_id, 'title', x.title, 'body_html', x.body_html, 'appears_at', x.appears_at, 'teacher', x.teacher,
                                        'course', x.course, 'showing', x.showing, 'students', x.students)
                     order by x.appears_at desc, x.post_id)
      from (
        select sp.post_id, sp.title, sp.body_html, sp.appears_at, sp.teacher, min(sp.course) as course, bool_or(sp.showing) as showing,
               jsonb_agg(jsonb_build_object('id', l.student_id, 'name', pr.display_name) order by pr.display_name, l.student_id) as students
          from private.open_parent_links l
          join public.profiles pr on pr.id = l.student_id
          cross join lateral private.student_posts(l.student_id) sp
         where l.parent_id = v_uid
         group by sp.post_id, sp.title, sp.body_html, sp.appears_at, sp.teacher
         order by sp.appears_at desc, sp.post_id
         limit 200) x), '[]'::jsonb);
end;
$$;

-- The schools a student has classes at, by their short names.
create function private.observed_schools(p_student_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(x.short order by x.short), '[]'::jsonb)
    from (select distinct coalesce(nullif(s.short_name, ''), s.name) as short
            from public.school_members m join public.schools s on s.id = m.school_id and s.off_at is null and s.observers_on
           where m.user_id = p_student_id) x;
$$;

create or replace function public.my_linked_students()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', l.student_id, 'name', p.display_name, 'schools', private.observed_schools(l.student_id)) order by p.display_name, l.student_id), '[]'::jsonb)
    from private.open_parent_links l
    join public.profiles p on p.id = l.student_id
   where l.parent_id = (select auth.uid());
$$;

create or replace function public.observed_class_years(p_student_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
begin
  if p_student_id is null
     or not private.user_has_role(v_uid, 'parent')
     or not exists (select 1 from private.open_parent_links l where l.parent_id = v_uid and l.student_id = p_student_id) then
    return '{}'::jsonb;
  end if;
  return coalesce((select jsonb_object_agg(co.id, jsonb_build_object('school_year', co.school_year, 'closed_at', co.closed_at))
                     from public.courses co
                    where exists (select 1 from public.class_enrollments ce join public.classes c on c.id = ce.class_id and c.archived_at is null
                                   where c.course_id = co.id and ce.student_id = p_student_id and ce.status = 'active')), '{}'::jsonb);
end;
$$;

create or replace function public.observer_new_scores(p_student_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_user();
  v_claims text := coalesce(current_setting('request.jwt.claims', true), '');
  v_sub    text := coalesce(current_setting('request.jwt.claim.sub', true), '');
  v_out    jsonb;
begin
  if p_student_id is null or not private.user_has_role(v_uid, 'parent')
     or not exists (select 1 from private.open_parent_links l where l.parent_id = v_uid and l.student_id = p_student_id) then
    return null;
  end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_student_id, 'role', 'authenticated')::text, true),
          set_config('request.jwt.claim.sub', p_student_id::text, true);
  select coalesce(jsonb_agg(jsonb_build_object('assignment_id', m.assignment_id, 'course_id', m.course_id, 'teacher', m.teacher, 'has_note', m.has_note)), '[]'::jsonb)
    into v_out from public.my_scores() m;
  perform set_config('request.jwt.claims', v_claims, true), set_config('request.jwt.claim.sub', v_sub, true);
  return v_out;
end;
$$;

create or replace function public.observer_work(p_student_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
begin
  if p_student_id is null or not private.user_has_role(v_uid, 'parent')
     or not exists (select 1 from private.open_parent_links l where l.parent_id = v_uid and l.student_id = p_student_id) then
    return null;
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('course_id', w.course_id, 'kind', w.kind, 'id', w.id, 'title', w.title, 'lab_id', w.lab_id, 'due_at', w.due_at,
                                        'state', w.state, 'started', w.started, 'excused', w.excused, 'upcoming', w.upcoming)
                     order by w.due_at, w.title, w.id)
      from private.student_work(p_student_id, array(
             select ce.class_id from public.class_enrollments ce
               join public.classes c on c.id = ce.class_id and c.archived_at is null
              where ce.student_id = p_student_id and ce.status = 'active')) w), '[]'::jsonb);
end;
$$;

create or replace function public.parent_student_view(p_student_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
begin
  if p_student_id is null
     or not private.user_has_role(v_uid, 'parent')
     or not exists (select 1 from private.open_parent_links l where l.parent_id = v_uid and l.student_id = p_student_id) then
    return null;
  end if;

  return jsonb_build_object(
    'name', (select p.display_name from public.profiles p where p.id = p_student_id),
    'classes', coalesce((
      select jsonb_agg(jsonb_build_object('course_id', co.id, 'course', co.name, 'period', c.section, 'teacher', tp.display_name,
                                          'missing', (select count(*) from private.student_work(p_student_id, array[c.id]) w
                                                       where w.state = 'past_due' and not w.started))
                       order by co.name, c.section)
        from public.class_enrollments ce
        join public.classes c on c.id = ce.class_id and c.archived_at is null
        join public.courses co on co.id = c.course_id
        join public.profiles tp on tp.id = private.main_teacher(c.course_id)
       where ce.student_id = p_student_id and ce.status = 'active'), '[]'::jsonb),
    'due', private.student_due_events(p_student_id, now() - interval '7 days', now() + interval '21 days'),
    'skills', coalesce((
      select jsonb_agg(jsonb_build_object('course_id', ss.course_id, 'skill', lo.title, 'status', ss.status)
                       order by ss.course_id, lo.title)
        from public.student_skill_status ss
        join public.learning_objectives lo on lo.id = ss.objective_id
       where ss.student_id = p_student_id
         and ss.course_id in (select c.course_id from public.class_enrollments ce
                                join public.classes c on c.id = ce.class_id and c.archived_at is null
                               where ce.student_id = p_student_id and ce.status = 'active')), '[]'::jsonb));
end;
$$;

create or replace function public.make_observer_invitations(p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid      uuid := private.require_office();
  v_row      jsonb;
  v_name     text;
  v_email    text;
  v_students uuid[];
  v_waiting  text[];
  v_who      uuid;
  v_old      uuid;
  v_id       uuid;
  v_code     text;
  v_out      jsonb := '[]'::jsonb;
begin
  if not coalesce((select s.observers_on from public.schools s where s.id = private.my_school()), false) then
    raise exception 'mastery_lab: observers are off for your school' using errcode = '55000';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) not between 1 and 500 then
    raise exception 'mastery_lab: 1 to 500 invitations at a time' using errcode = '22023';
  end if;
  for v_row in select * from jsonb_array_elements(p_rows) loop
    v_name := left(regexp_replace(btrim(coalesce(v_row ->> 'name', '')), '\s+', ' ', 'g'), 80);
    v_email := nullif(lower(btrim(coalesce(v_row ->> 'email', ''))), '');
    if v_name = '' then
      raise exception 'mastery_lab: the observer''s name is required' using errcode = '22023';
    end if;
    if v_email is not null and (v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' or char_length(v_email) > 320) then
      raise exception 'mastery_lab: that isn''t an email address' using errcode = '22023';
    end if;
    select coalesce(array_agg(distinct x::uuid), '{}') into v_students
      from jsonb_array_elements_text(coalesce(v_row -> 'students', '[]'::jsonb)) x;
    select coalesce(array_agg(distinct lower(btrim(x))), '{}') into v_waiting
      from jsonb_array_elements_text(coalesce(v_row -> 'waiting', '[]'::jsonb)) x;
    if exists (select 1 from unnest(v_waiting) w where w !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' or char_length(w) > 320) then
      raise exception 'mastery_lab: that isn''t an email address' using errcode = '22023';
    end if;
    -- Someone who has signed in since the list was checked.
    select v_students || coalesce(array_agg(u.id), '{}') into v_students
      from (select private.user_of_email(w) as id from unnest(v_waiting) w) u
     where private.followable_here(u.id) and u.id <> all (v_students);
    select coalesce(array_agg(w), '{}') into v_waiting
      from unnest(v_waiting) w where not coalesce(private.user_of_email(w) = any (v_students), false);
    if cardinality(v_students) + cardinality(v_waiting) not between 1 and 20 then
      raise exception 'mastery_lab: choose 1 to 20 students' using errcode = '22023';
    end if;
    if exists (select 1 from unnest(v_students) x where not private.followable_here(x)) then
      perform private.deny();
    end if;

    if v_email is not null then
      perform pg_advisory_xact_lock(hashtextextended('mastery_lab:observer:' || v_email, 0));
      if exists (select 1 from unnest(v_students) x where private.proven_email(x) = v_email) or v_email = any (v_waiting) then
        raise exception 'mastery_lab: that email is the student''s own' using errcode = '22023';
      end if;
    end if;
    v_who := case when v_email is null then null else private.user_of_email(v_email) end;

    -- Already an observer: no invitation needed.
    if v_who is not null and private.user_has_role(v_who, 'parent') then
      insert into public.parent_links (parent_id, student_id) select v_who, x from unnest(v_students) x on conflict do nothing;
      if cardinality(v_waiting) > 0 then
        insert into public.observer_invitations (name, email, code_hash, created_by, expires_at, accepted_at, accepted_by)
        values (v_name, v_email, private.hash_code(gen_random_uuid()::text), v_uid, now() + interval '30 days', now(), v_who)
        returning id into v_id;
        insert into public.observer_invitation_students (invitation_id, student_email) select v_id, w from unnest(v_waiting) w;
      end if;
      v_out := v_out || jsonb_build_object('status', 'added',
        'name', (select p.display_name from public.profiles p where p.id = v_who),
        'students', (select coalesce(jsonb_agg(p.display_name order by p.display_name), '[]'::jsonb) from public.profiles p where p.id = any (v_students)),
        'waiting', to_jsonb(v_waiting));
      continue;
    end if;

    -- One waiting invitation for each address: the new one covers the old one's students too.
    v_old := null;
    if v_email is not null then
      update public.observer_invitations i set canceled_at = now()
       where i.email = v_email and i.school_id = private.my_school() and i.accepted_at is null and i.canceled_at is null
      returning i.id into v_old;
    end if;
    v_code := private.new_observer_code();
    insert into public.observer_invitations (name, email, code_hash, created_by, expires_at)
    values (v_name, v_email, private.hash_code(v_code), v_uid, now() + interval '30 days')
    returning id into v_id;
    insert into public.observer_invitation_students (invitation_id, student_id) select v_id, x from unnest(v_students) x;
    insert into public.observer_invitation_students (invitation_id, student_email) select v_id, w from unnest(v_waiting) w;
    insert into public.observer_invitation_students (invitation_id, student_id, student_email)
    select v_id, x.student_id, x.student_email
      from public.observer_invitation_students x where x.invitation_id = v_old and x.removed_at is null
    on conflict do nothing;
    v_out := v_out || (private.invitation_shown(v_id, v_code) || jsonb_build_object('status', 'invited', 'replaced', v_old is not null));
  end loop;
  return v_out;
end;
$$;

-- 4. Attendance, conduct, and who an observer is ----------------------------------------

-- A report from outside class doesn't say whose it is, so it says its school.
alter table public.conduct_reports add column school_id uuid references public.schools (id) on delete restrict;
update public.conduct_reports r set school_id = coalesce(
  (select co.school_id from public.classes c join public.courses co on co.id = c.course_id where c.id = r.class_id), (select s.id from public.schools s));
alter table public.conduct_reports alter column school_id set not null;
create index conduct_reports_school_idx on public.conduct_reports (school_id);

create function private.tg_conduct_school()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.class_id is not null then
    new.school_id := (select co.school_id from public.classes c join public.courses co on co.id = c.course_id where c.id = new.class_id);
  elsif new.school_id is null then
    -- The student's, when they're at one.
    new.school_id := (select case when count(*) = 1 then (array_agg(m.school_id))[1] end from public.school_members m where m.user_id = new.student_id);
  end if;
  return new;
end;
$$;
create trigger a_fill_school before insert or update of class_id, school_id on public.conduct_reports
  for each row execute function private.tg_conduct_school();

create or replace function private.record_reader(p_student_id uuid)
returns text
language sql
stable
set search_path = ''
as $$
  select case
    when p_student_id is null or (select auth.uid()) is null then null
    when p_student_id = (select auth.uid()) then case when private.user_has_role(p_student_id, 'student') then 'student' end
    when private.user_has_role((select auth.uid()), 'parent') then
      (select case when l.relation = 'guardian' then 'guardian' else 'tutor' end
         from private.open_parent_links l where l.parent_id = (select auth.uid()) and l.student_id = p_student_id)
  end;
$$;

-- Not a school that's turned off, nor, for an observer, one with observers off.
create or replace function private.record_classes(p_student_id uuid)
returns table (class_id uuid, course_id uuid, course text, period text, teacher text)
language sql
stable
set search_path = ''
as $$
  select c.id, co.id, co.name, coalesce(c.section, ''), tp.display_name
    from public.class_enrollments ce
    join public.classes c on c.id = ce.class_id and c.archived_at is null
    join public.courses co on co.id = c.course_id and co.archived_at is null and co.closed_at is null
                          and co.school_year = private.current_school_year()
    join public.schools s on s.id = co.school_id and s.off_at is null
                         and (s.observers_on or (select auth.uid()) is null or p_student_id = (select auth.uid()))
    left join public.profiles tp on tp.id = private.main_teacher(c.course_id)
   where ce.student_id = p_student_id and ce.status = 'active';
$$;

create or replace function public.student_record(p_student_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := private.require_user();
  v_reader  text := private.record_reader(p_student_id);
  v_all     boolean := coalesce(v_reader in ('student', 'guardian'), false);
  v_rec     public.student_records;
  v_days    record;
  v_through date;
  v_out     jsonb;
begin
  if v_reader is null then
    return null;
  end if;
  select r.* into v_rec from public.student_records r where r.student_id = p_student_id;
  if v_rec.student_id is null then
    return null;
  end if;
  select d.* into v_days from private.record_days(p_student_id) d;
  -- Never today. Made-up records have no last day of their own.
  v_through := case when v_rec.source = 'made_up' then v_days.today - 1 else least(v_rec.through, v_days.today - 1) end;

  v_out := jsonb_build_object(
    'reader', v_reader, 'source', v_rec.source, 'today', v_days.today,
    'week_from', date_trunc('week', v_days.today::timestamp)::date, 'starts_on', v_days.starts_on, 'span', v_days.span,
    'through', v_through, 'updated_at', v_rec.updated_at, 'failed', coalesce(v_rec.failed_at > v_rec.updated_at, false),
    'classes', coalesce((select jsonb_agg(to_jsonb(c) order by c.course, c.period, c.class_id) from private.record_classes(p_student_id) c), '[]'::jsonb),
    'attendance', coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id, 'class_id', a.class_id, 'on', a.on_date, 'kind', a.kind, 'excused', a.excused)
                       || case when v_all then jsonb_build_object('reason', a.reason, 'place', a.place) else '{}'::jsonb end
                       order by a.on_date desc, c.period, a.kind, a.id)
        from public.attendance_records a
        join private.record_classes(p_student_id) c on c.class_id = a.class_id
       where a.student_id = p_student_id and a.on_date between v_days.starts_on and v_through), '[]'::jsonb));

  if v_all then
    v_out := v_out || jsonb_build_object('conduct', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'class_id', r.class_id, 'on', r.on_date, 'title', r.title,
                                          'description', r.description, 'consequence', r.consequence)
                       order by r.on_date desc, r.id)
        from public.conduct_reports r
       where r.student_id = p_student_id and r.home_contacted_at <= now()
         and r.school_id in (select s.id from public.schools s where s.off_at is null and (s.observers_on or v_reader = 'student'))
         and r.on_date between v_days.starts_on and v_days.today
         and (r.class_id is null or r.class_id in (select c.class_id from private.record_classes(p_student_id) c))), '[]'::jsonb));
  end if;
  return v_out;
end;
$$;

-- Only a school the student is at can say who an observer is to them: another
-- one's invitation, even with that student's email on it, changes nothing.
create or replace function private.settle_relation(p_parent_id uuid, p_student_id uuid)
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_relation text;
  v_at       timestamptz;
begin
  -- Waits for an answer being changed right now (set_invited_relation).
  perform 1 from public.observer_invitation_students x
     join public.observer_invitations i on i.id = x.invitation_id
    where i.accepted_by = p_parent_id and private.at_school(p_student_id, i.school_id) and private.line_is_about(x.student_id, x.student_email, p_student_id)
    order by x.id for share of x;
  select a.relation, a.said_at into v_relation, v_at from (
    select o.relation, o.said_at from public.observer_answers o where o.parent_id = p_parent_id and o.student_id = p_student_id
    union all
    select x.relation, x.relation_at
      from public.observer_invitation_students x
      join public.observer_invitations i on i.id = x.invitation_id
     where i.accepted_by = p_parent_id and private.at_school(p_student_id, i.school_id) and x.relation is not null and (x.removed_at is null or x.relation = 'tutor')
       and private.line_is_about(x.student_id, x.student_email, p_student_id)) a
   order by a.said_at desc, a.relation desc limit 1;
  if v_relation is not null then
    insert into public.observer_answers (parent_id, student_id, relation, said_at) values (p_parent_id, p_student_id, v_relation, v_at)
    on conflict (parent_id, student_id) do update set relation = excluded.relation, said_at = excluded.said_at;
  end if;
  return v_relation;
end;
$$;

create or replace function public.invite_observers(p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_out      jsonb;
  v_n        integer;
  v_row      jsonb;
  v_made     jsonb;
  v_students uuid[];
  v_waiting  text[];
  v_email    text;
  v_who      uuid;
begin
  perform private.require_office();
  if p_rows is null or jsonb_typeof(p_rows) <> 'array'
     or exists (select 1 from jsonb_array_elements(p_rows) x where coalesce(x ->> 'relation', '') not in ('guardian', 'tutor')) then
    raise exception 'mastery_lab: say who each observer is to the student' using errcode = '22023';
  end if;
  v_out := public.make_observer_invitations(p_rows);

  for v_n in 0 .. jsonb_array_length(p_rows) - 1 loop
    v_row := p_rows -> v_n;
    v_made := v_out -> v_n;
    v_email := nullif(lower(btrim(coalesce(v_row ->> 'email', ''))), '');
    select coalesce(array_agg(x::uuid), '{}') into v_students from jsonb_array_elements_text(coalesce(v_row -> 'students', '[]'::jsonb)) x;
    select coalesce(array_agg(lower(btrim(x))), '{}') into v_waiting from jsonb_array_elements_text(coalesce(v_row -> 'waiting', '[]'::jsonb)) x;
    if v_made ->> 'status' = 'invited' then
      -- Kept, with its day, from the invitation this one took over from.
      update public.observer_invitation_students x set relation = o.relation, relation_at = o.relation_at
        from (select distinct on (y.id) y.id, z.relation, z.relation_at
                from public.observer_invitation_students y
                join public.observer_invitations i on i.email = v_email and i.school_id = private.my_school() and i.canceled_at = now() and i.id <> y.invitation_id
                join public.observer_invitation_students z on z.invitation_id = i.id and z.removed_at is null and z.relation is not null
                                                          and (z.student_id = y.student_id or z.student_email = y.student_email)
               where y.invitation_id = (v_made ->> 'id')::uuid
               order by y.id, z.relation_at desc, z.relation desc) o
       where x.id = o.id;
      update public.observer_invitation_students x set relation = v_row ->> 'relation', relation_at = now()
       where x.invitation_id = (v_made ->> 'id')::uuid and private.is_one_of(x.student_id, x.student_email, v_students, v_waiting);
    else
      -- They have an account already.
      v_who := private.user_of_email(v_email);
      perform private.lock_user(v_who);
      update public.observer_invitation_students x set relation = v_row ->> 'relation', relation_at = now()
        from public.observer_invitations i
       where i.id = x.invitation_id and i.accepted_by = v_who and i.school_id = private.my_school() and private.is_one_of(x.student_id, x.student_email, v_students, v_waiting)
         and not coalesce(x.relation = 'tutor' and x.relation_at = now(), false);
      perform private.say_relation(v_who, l.student_id, v_row ->> 'relation')
         from public.parent_links l where l.parent_id = v_who and private.at_school(l.student_id, private.my_school()) and private.is_one_of(l.student_id, null, v_students, v_waiting);
    end if;
  end loop;
  return v_out;
end;
$$;

create or replace function public.set_observer_relation(p_observer_id uuid, p_student_id uuid, p_relation text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_office();
  if p_relation is null or p_relation not in ('guardian', 'tutor') then
    raise exception 'mastery_lab: say who each observer is to the student' using errcode = '22023';
  end if;
  if p_observer_id is null or p_student_id is null then
    perform private.deny();
  end if;
  perform private.lock_user(p_observer_id);
  if not private.at_school(p_student_id, private.my_school())
     or not exists (select 1 from public.parent_links l where l.parent_id = p_observer_id and l.student_id = p_student_id) then
    perform private.deny();
  end if;
  perform private.say_relation(p_observer_id, p_student_id, p_relation);
end;
$$;

create or replace function public.set_invited_relation(p_line_id uuid, p_relation text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_line public.observer_invitation_students;
  v_inv  public.observer_invitations;
begin
  perform private.require_office();
  if p_relation is null or p_relation not in ('guardian', 'tutor') then
    raise exception 'mastery_lab: say who each observer is to the student' using errcode = '22023';
  end if;
  -- The invitation first, as joining does, so one waits for the other.
  select i.* into v_inv from public.observer_invitations i
   where i.school_id = private.my_school()
     and i.id = (select x.invitation_id from public.observer_invitation_students x where x.id = p_line_id) for update;
  if v_inv.id is null then
    perform private.deny();
  end if;
  if v_inv.canceled_at is not null then
    raise exception 'mastery_lab: that invitation was used or taken off the list' using errcode = 'P0002';
  end if;
  update public.observer_invitation_students x set relation = p_relation, relation_at = now() where x.id = p_line_id returning x.* into v_line;
  if v_line.id is null then
    perform private.deny();
  end if;
  -- The same student on it twice, by account and by school email.
  update public.observer_invitation_students x set relation = p_relation, relation_at = now()
   where x.invitation_id = v_inv.id and x.id <> v_line.id
     and case when v_line.student_id is not null then private.line_is_about(x.student_id, x.student_email, v_line.student_id)
              else private.line_is_about(null, v_line.student_email, x.student_id) end;
  if v_inv.accepted_by is not null then
    perform private.say_relation(l.parent_id, l.student_id, p_relation)
       from public.parent_links l
      where l.parent_id = v_inv.accepted_by and private.at_school(l.student_id, private.my_school()) and private.line_is_about(v_line.student_id, v_line.student_email, l.student_id);
  end if;
end;
$$;

create or replace function public.office_observer_relations()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_office();
  return jsonb_build_object(
    'links', coalesce((select jsonb_object_agg(p.parent_id, p.r)
                         from (select l.parent_id, jsonb_object_agg(l.student_id, l.relation) as r
                                 from public.parent_links l where l.relation is not null and private.at_school(l.student_id, private.my_school())
                                  and private.at_school(l.parent_id, private.my_school()) group by l.parent_id) p), '{}'::jsonb),
    'lines', coalesce((select jsonb_object_agg(x.id, x.relation)
                         from public.observer_invitation_students x join public.observer_invitations i on i.id = x.invitation_id
                        where i.school_id = private.my_school() and x.relation is not null and x.removed_at is null and i.canceled_at is null
                          and (i.accepted_at is null or x.student_email is not null)), '{}'::jsonb));
end;
$$;

-- Who may call what ---------------------------------------------------------------------

revoke all on function
  private.school_look(uuid),
  private.observed_schools(uuid),
  private.tg_conduct_school(),
  public.my_schools(),
  public.choose_school(uuid),
  public.schools_waiting(),
  public.class_elsewhere(uuid),
  public.school_logo(uuid),
  public.save_school_look(text, text, text, text, boolean),
  private.my_school_calendar_ids(),
  private.check_not_from_school(uuid),
  private.period_key(text),
  private.push_school_calendar(uuid, uuid),
  private.follow_school_calendar(uuid, uuid),
  private.link_periods_by_name(uuid[]),
  private.everyone_follows(uuid),
  private.tg_new_teacher_calendar(),
  private.tg_new_class_period(),
  public.save_school_calendar(text, text, text, text, date, date, boolean),
  private.copy_calendar_parts(uuid, uuid),
  public.copy_last_year_calendar(text, boolean),
  public.teachers_calendars(text),
  public.use_calendar_for_school(uuid),
  public.stop_school_calendar(uuid),
  public.school_calendar_use(uuid),
  public.school_calendar_keeper(),
  private.choices_of(public.schools),
  private.late_part(public.course_late_policy),
  private.no_late_credit(),
  private.clean_choices(jsonb),
  private.choice_fixed(uuid, text),
  private.check_choice(uuid, text),
  public.class_choices_fixed(uuid),
  private.tg_course_choices(),
  private.tg_course_late(),
  private.tg_late_fixed(),
  private.classes_to_change(uuid, jsonb),
  private.choice_classes(uuid, jsonb),
  public.school_settings(),
  public.check_school_choices(jsonb),
  private.set_school_choices(uuid, jsonb),
  private.set_class_choice(uuid, text, jsonb),
  public.save_school_choices(jsonb),
  public.undo_school_choices()
  from public, anon, authenticated, service_role;
grant execute on function
  public.my_schools(),
  public.choose_school(uuid),
  public.schools_waiting(),
  public.class_elsewhere(uuid),
  public.school_logo(uuid),
  public.save_school_look(text, text, text, text, boolean),
  public.save_school_calendar(text, text, text, text, date, date, boolean),
  public.copy_last_year_calendar(text, boolean),
  public.teachers_calendars(text),
  public.use_calendar_for_school(uuid),
  public.stop_school_calendar(uuid),
  public.school_calendar_use(uuid),
  public.school_calendar_keeper(),
  public.class_choices_fixed(uuid),
  public.school_settings(),
  public.check_school_choices(jsonb),
  public.save_school_choices(jsonb),
  public.undo_school_choices()
  to authenticated;
grant execute on function public.school_logo(uuid) to anon;
-- The policies ask this.
grant execute on function private.my_school_calendar_ids() to authenticated;

-- Read through functions only.
alter table public.school_logos enable row level security;
alter table public.school_choice_changes enable row level security;
alter table public.school_choice_undo enable row level security;
revoke all on public.school_logos, public.school_choice_changes, public.school_choice_undo from public, anon, authenticated, service_role;
