-- =============================================================================
-- STEMwise: semester dates (docs/letter-grades-semesters-design.md, step 4).
--
-- An admin's semester dates for a school year, for every class or for one.
-- Until they press "Use these dates" there are none, and a class grade covers
-- the whole year, as before. With them, each graded item counts in one
-- semester: its due date's in that period (an assessment's closing time), else
-- the day it opened, unless its teacher picked. No stored score or grade
-- changes. The database can (and must) go live before the code.
--
--   public.term_dates                  the dates: one row for the school each year, or for a class
--   courses.runs                       'year', or one semester only ('s1', 's2')
--   activities.counts_in               the teacher's choice of semester; null = by date
--   school_calendars.term_events       semester and quarter events from the sync, with their dates
--   private.terms_of, term_on, item_terms, extra_term
--   public.admin_terms                 what the Admin page needs to suggest dates (admin)
--   public.save_term_dates, clear_term_dates (admin)
--   public.set_course_runs, set_item_term, item_term_view (the class's teacher)
--   class_grade_of, class_grade_setup  as before, plus each item's semester
--   apply_calendar_sync                as before, plus term_events
-- =============================================================================

create table public.term_dates (
  id           uuid primary key default gen_random_uuid(),
  school_year  text not null check (school_year ~ '^[0-9]{4}-[0-9]{2}$'),
  -- Null: the whole school.
  course_id    uuid unique references public.courses (id) on delete cascade,
  starts_on    date not null,
  s1_ends_on   date not null,
  s2_starts_on date not null,
  ends_on      date not null,
  time_zone    text not null default 'America/Los_Angeles',
  updated_at   timestamptz not null default now(),
  constraint term_dates_order check (starts_on <= s1_ends_on and s1_ends_on < s2_starts_on and s2_starts_on <= ends_on)
);
create unique index term_dates_one_per_year on public.term_dates (school_year) where course_id is null;

alter table public.term_dates enable row level security;
create policy term_dates_select_admin on public.term_dates
  for select to authenticated using ((select private.is_admin()));
revoke all on public.term_dates from public, anon, authenticated, service_role;
grant select on public.term_dates to authenticated;

alter table public.courses add column runs text not null default 'year' check (runs in ('year', 's1', 's2'));
alter table public.activities add column counts_in smallint check (counts_in in (1, 2));
alter table public.school_calendars add column term_events jsonb not null default '[]'::jsonb;

-- -----------------------------------------------------------------------------
-- Which semester
-- -----------------------------------------------------------------------------

-- The dates a class uses: its own, else its school year's. None without them.
create function private.terms_of(p_course_id uuid)
returns public.term_dates
language sql
stable
set search_path = ''
as $$
  select t.* from public.courses co join public.term_dates t
      on t.course_id = co.id or (t.course_id is null and t.school_year = co.school_year)
   where co.id = p_course_id
   order by t.course_id nulls last limit 1;
$$;

-- Everything up to the end of Semester 1's last day is Semester 1; the rest,
-- the break included, is Semester 2.
create function private.term_on(p_at timestamptz, p_terms public.term_dates)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case when (p_at at time zone (p_terms).time_zone)::date <= (p_terms).s1_ends_on then 1 else 2 end;
$$;

-- Each item in each period (an assignment's id) and its semester. By the
-- period's own date, so one student's later Due doesn't move it. A class that
-- runs for one semester has all its work there.
create function private.item_terms(p_course_id uuid, p_terms public.term_dates)
returns table (item_id uuid, class_id uuid, activity_id uuid, term integer)
language sql
stable
set search_path = ''
as $$
  select x.id, x.class_id, a.id, 
         case co.runs when 's1' then 1 when 's2' then 2
           else coalesce(a.counts_in::integer, private.term_on(coalesce(x.due_at, x.opens_at), p_terms)) end
    from public.activities a
    join public.courses co on co.id = a.course_id
    join lateral (
      select s.id, s.class_id, s.due_at, s.opens_at from public.assignments s where s.review_id = a.review_id
      union all
      select s.id, s.class_id, s.due_at, s.opens_at from public.lab_assignments s where s.activity_id = a.id
      union all
      select s.id, s.class_id, s.closes_at, s.opens_at from public.assessment_assignments s where s.assessment_id = a.assessment_id
      union all
      select s.id, s.class_id, s.due_at, s.opens_at from public.video_assignments s where s.video_id = a.video_id
      union all
      select s.id, s.class_id, s.due_at, s.opens_at from public.hand_in_assignments s where s.hand_in_id = a.hand_in_id
    ) x on true
    join public.classes c on c.id = x.class_id and c.course_id = p_course_id
   where a.course_id = p_course_id;
$$;

-- Extra credit for stars counts with its practice: by the last due date in the
-- student's periods, else the day the extra credit was set up.
create function private.extra_term(p_item_id uuid, p_student_id uuid, p_terms public.term_dates)
returns integer
language sql
stable
set search_path = ''
as $$
  select coalesce(
    (select case co.runs when 's1' then 1 when 's2' then 2 end from public.courses co where co.id = x.course_id),
    (select ac.counts_in::integer from public.activities ac where ac.review_id = x.review_id and ac.course_id = x.course_id),
    private.term_on(coalesce(
      (select max(a.due_at)
         from public.activities ac
         join public.assignments a on a.review_id = ac.review_id
         join public.classes c on c.id = a.class_id and c.course_id = x.course_id
         join public.class_enrollments e on e.class_id = a.class_id and e.student_id = p_student_id
        where ac.course_id = x.course_id and (ac.review_id = x.review_id or ac.unit_id = x.unit_id)),
      x.created_at), p_terms))
    from public.star_extra_credit x where x.id = p_item_id;
$$;

-- For the pages. Semester 1 is the current one until Semester 2 starts. `only`:
-- the one a class runs for.
create function private.terms_json(p_terms public.term_dates, p_course_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select case when (p_terms).id is not null then jsonb_build_object(
    'starts_on', (p_terms).starts_on, 's1_ends_on', (p_terms).s1_ends_on,
    's2_starts_on', (p_terms).s2_starts_on, 'ends_on', (p_terms).ends_on,
    'only', (select case co.runs when 's1' then 1 when 's2' then 2 end from public.courses co where co.id = p_course_id),
    'today', (now() at time zone (p_terms).time_zone)::date,
    'current', case when (now() at time zone (p_terms).time_zone)::date < (p_terms).s2_starts_on then 1 else 2 end) end;
$$;

-- -----------------------------------------------------------------------------
-- The admin
-- -----------------------------------------------------------------------------

-- This school year's dates, the classes with their own, and what teachers'
-- school calendars say: semester events, and the school days for an even
-- split. No teacher is named, and nothing here is about a student.
create function public.admin_terms()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('admin');
  v_year text := private.current_school_year();
  v_cal  uuid;
begin
  select c.id into v_cal
    from public.school_calendars c
    left join public.school_days d on d.school_calendar_id = c.id and d.day_type_id is not null
   where c.school_year = v_year
   group by c.id having count(distinct d.date) > 0
   order by count(distinct d.date) desc, c.created_at, c.id limit 1;
  return jsonb_build_object(
    'school_year', v_year,
    'dates', (select private.terms_json(t, null) from public.term_dates t where t.course_id is null and t.school_year = v_year),
    'own', (select coalesce(jsonb_object_agg(t.course_id, private.terms_json(t, null)), '{}'::jsonb)
              from public.term_dates t join public.courses co on co.id = t.course_id
             where co.school_year = v_year and co.archived_at is null),
    'one_semester', (select coalesce(jsonb_agg(co.id), '[]'::jsonb) from public.courses co
                      where co.school_year = v_year and co.archived_at is null and co.runs <> 'year'),
    'events', (select coalesce(jsonb_agg(distinct e.v), '[]'::jsonb)
                 from public.school_calendars c cross join lateral jsonb_array_elements(c.term_events) e(v)
                where c.school_year = v_year),
    -- A teacher's mark for a date wins over the calendar's.
    'days', (select coalesce(jsonb_agg(x.date order by x.date), '[]'::jsonb)
               from (select distinct on (d.date) d.date, d.day_type_id from public.school_days d
                      where d.school_calendar_id = v_cal order by d.date, (d.source = 'teacher') desc) x
              where x.day_type_id is not null),
    'time_zone', coalesce((select c.time_zone from public.school_calendars c where c.id = v_cal), 'America/Los_Angeles'));
end;
$$;

-- "Use these dates", for the school (p_course_id null) or for one class.
create function public.save_term_dates(p_course_id uuid, p_starts_on date, p_s1_ends_on date, p_s2_starts_on date, p_ends_on date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('admin');
  v_year text := private.current_school_year();
  v_zone text;
begin
  if p_starts_on is null or p_s1_ends_on is null or p_s2_starts_on is null or p_ends_on is null then
    raise exception 'mastery_lab: fill in all four dates' using errcode = '22023';
  end if;
  if not (p_starts_on <= p_s1_ends_on and p_s1_ends_on < p_s2_starts_on and p_s2_starts_on <= p_ends_on) then
    raise exception 'mastery_lab: the dates have to go in order: Semester 1 starts, ends, then Semester 2 starts and ends' using errcode = '22023';
  end if;
  if private.school_year_for(p_starts_on) <> v_year or private.school_year_for(p_ends_on) <> v_year then
    raise exception 'mastery_lab: the dates have to be in this school year, July to June' using errcode = '22023';
  end if;
  v_zone := coalesce((select c.time_zone from public.school_calendars c
                       where c.school_year = v_year and private.valid_time_zone(c.time_zone)
                       group by c.time_zone order by count(*) desc, c.time_zone limit 1), 'America/Los_Angeles');
  if p_course_id is null then
    insert into public.term_dates (school_year, starts_on, s1_ends_on, s2_starts_on, ends_on, time_zone)
    values (v_year, p_starts_on, p_s1_ends_on, p_s2_starts_on, p_ends_on, v_zone)
    on conflict (school_year) where course_id is null do update
      set starts_on = excluded.starts_on, s1_ends_on = excluded.s1_ends_on, s2_starts_on = excluded.s2_starts_on,
          ends_on = excluded.ends_on, time_zone = excluded.time_zone, updated_at = now();
    return;
  end if;
  if not exists (select 1 from public.courses co where co.id = p_course_id and co.school_year = v_year) then
    perform private.deny();
  end if;
  insert into public.term_dates (school_year, course_id, starts_on, s1_ends_on, s2_starts_on, ends_on, time_zone)
  values (v_year, p_course_id, p_starts_on, p_s1_ends_on, p_s2_starts_on, p_ends_on, v_zone)
  on conflict (course_id) do update
    set starts_on = excluded.starts_on, s1_ends_on = excluded.s1_ends_on, s2_starts_on = excluded.s2_starts_on,
        ends_on = excluded.ends_on, time_zone = excluded.time_zone, updated_at = now();
end;
$$;

-- The school goes back to one grade for the year; a class, to the school's dates.
create function public.clear_term_dates(p_course_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('admin');
begin
  if p_course_id is null then
    delete from public.term_dates t where t.course_id is null and t.school_year = private.current_school_year();
  else
    delete from public.term_dates t where t.course_id = p_course_id;
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- The teacher
-- -----------------------------------------------------------------------------

create function public.set_course_runs(p_course_id uuid, p_runs text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  perform private.lock_own_course(p_course_id, v_uid);
  if p_runs is null or p_runs not in ('year', 's1', 's2') then
    raise exception 'mastery_lab: choose all year, Semester 1 or Semester 2' using errcode = '22023';
  end if;
  update public.courses co set runs = p_runs where co.id = p_course_id and co.runs <> p_runs;
end;
$$;

-- "Counts in". Null: by its date again.
create function public.set_item_term(p_activity_id uuid, p_term integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  if p_term is not null and p_term not in (1, 2) then
    raise exception 'mastery_lab: choose Semester 1 or Semester 2' using errcode = '22023';
  end if;
  update public.activities a set counts_in = p_term where a.id = p_activity_id and a.teacher_id = v_uid;
  if not found then
    perform private.deny();
  end if;
end;
$$;

-- An item's semester, for its own page: null when the class has no semesters.
create function public.item_term_view(p_activity_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_role('teacher');
  v_act   public.activities;
  v_terms public.term_dates;
begin
  select * into v_act from public.activities a where a.id = p_activity_id and a.teacher_id = v_uid;
  if v_act.id is null then
    perform private.deny();
  end if;
  v_terms := private.terms_of(v_act.course_id);
  if v_terms.id is null or exists (select 1 from public.courses co where co.id = v_act.course_id and co.runs <> 'year') then
    return null;
  end if;
  return jsonb_build_object(
    'counts_in', (select a.counts_in from public.activities a where a.id = p_activity_id),
    -- By date alone, in each open period.
    'by_date', (select coalesce(jsonb_agg(distinct private.term_on(coalesce(x.due_at, x.opens_at), v_terms)), '[]'::jsonb)
                  from (select s.class_id, s.due_at, s.opens_at from public.assignments s
                         where s.review_id = v_act.review_id and s.archived_at is null
                        union all select s.class_id, s.due_at, s.opens_at from public.lab_assignments s
                         where s.activity_id = v_act.id and s.archived_at is null
                        union all select s.class_id, s.closes_at, s.opens_at from public.assessment_assignments s
                         where s.assessment_id = v_act.assessment_id
                        union all select s.class_id, s.due_at, s.opens_at from public.video_assignments s
                         where s.video_id = v_act.video_id
                        union all select s.class_id, s.due_at, s.opens_at from public.hand_in_assignments s
                         where s.hand_in_id = v_act.hand_in_id) x
                  join public.classes c on c.id = x.class_id and c.course_id = v_act.course_id and c.archived_at is null),
    'has_due', v_act.kind = 'test' or exists (
                 select 1 from public.assignments s where s.review_id = v_act.review_id and s.archived_at is null and s.due_at is not null
                 union all select 1 from public.lab_assignments s where s.activity_id = v_act.id and s.archived_at is null and s.due_at is not null
                 union all select 1 from public.video_assignments s where s.video_id = v_act.video_id and s.due_at is not null
                 union all select 1 from public.hand_in_assignments s where s.hand_in_id = v_act.hand_in_id and s.due_at is not null));
end;
$$;

-- -----------------------------------------------------------------------------
-- The class grade says which semester each item is in
-- -----------------------------------------------------------------------------

create or replace function private.class_grade_of(p_course_id uuid, p_student_id uuid)
returns jsonb
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_course public.courses;
  v_terms  public.term_dates;
begin
  select * into v_course from public.courses co where co.id = p_course_id;
  if v_course.id is null then
    perform private.deny();
  end if;
  v_terms := private.terms_of(p_course_id);
  return jsonb_build_object(
    'terms', private.terms_json(v_terms, p_course_id),
    'current_year', v_course.school_year = private.current_school_year(),
    'weighted', v_course.weighted_categories,
    'letters', private.letters_of(p_course_id),
    'categories', (select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'weight', g.weight, 'drop', g.drop_lowest) order by g.position), '[]'::jsonb)
                     from public.gradebook_categories g where g.course_id = p_course_id),
    -- The student's open periods here, for work they have in more than one.
    'periods', (select coalesce(jsonb_agg(c.id order by c.section, c.id), '[]'::jsonb)
                  from public.class_enrollments e join public.classes c on c.id = e.class_id
                 where c.course_id = p_course_id and c.archived_at is null
                   and e.student_id = p_student_id and e.status = 'active'),
    'items', (select coalesce(jsonb_agg(i.v || jsonb_build_object('term', t.term) order by i.n), '[]'::jsonb)
                from jsonb_array_elements(private.class_grade_items(p_course_id, p_student_id, v_course.teacher_id)) with ordinality i(v, n)
                left join (select it.item_id, it.term from private.item_terms(p_course_id, v_terms) it where v_terms.id is not null) t
                       on t.item_id = (i.v ->> 'item_id')::uuid),
    'extra', (select coalesce(jsonb_agg(jsonb_build_object('id', x.item_id, 'category_id', x.category_id, 'title', x.title,
                                                           'points', x.points, 'possible', x.possible,
                                                           'term', case when v_terms.id is not null then private.extra_term(x.item_id, p_student_id, v_terms) end) order by x.title, x.item_id), '[]'::jsonb)
                from private.class_grade_extra(p_course_id, p_student_id) x));
end;
$$;

create or replace function public.class_grade_setup(p_course_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_terms public.term_dates;
begin
  perform private.require_course_teacher(p_course_id);
  v_terms := private.terms_of(p_course_id);
  return jsonb_build_object(
    'terms', private.terms_json(v_terms, p_course_id),
    'item_terms', (select coalesce(jsonb_object_agg(it.item_id, it.term), '{}'::jsonb)
                     from private.item_terms(p_course_id, v_terms) it where v_terms.id is not null),
    'weighted', (select co.weighted_categories from public.courses co where co.id = p_course_id),
    'letters', private.letters_of(p_course_id),
    'categories', (select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'weight', g.weight, 'drop', g.drop_lowest) order by g.position), '[]'::jsonb)
                     from public.gradebook_categories g where g.course_id = p_course_id),
    'item_categories', (select coalesce(jsonb_object_agg(a.id, a.category_id), '{}'::jsonb)
                          from public.activities a where a.course_id = p_course_id and a.category_id is not null),
    'item_points', (select coalesce(jsonb_object_agg(a.id, private.item_points(a.id)), '{}'::jsonb)
                      from public.activities a where a.course_id = p_course_id
                       and a.kind in ('practice', 'lab', 'test', 'video', 'handin')),
    'extra', (select coalesce(jsonb_agg(jsonb_build_object('student_id', x.student_id, 'category_id', x.category_id, 'points', x.points,
                                                           'term', case when v_terms.id is not null then private.extra_term(x.item_id, x.student_id, v_terms) end)), '[]'::jsonb)
                from private.class_grade_extra(p_course_id, null) x),
    -- Counted scores the student can't see yet: "period:item:student".
    'hidden', (select coalesce(jsonb_agg(h.k), '[]'::jsonb) from (
                 select t.class_id || ':' || t.activity_id || ':' || t.student_id as k
                   from public.test_gradebook_cells t
                  where t.course_id = p_course_id and t.live and t.counted_attempt_id is not null
                    and not private.results_released(t.counted_attempt_id)
                 union all
                 select g.class_id || ':' || g.activity_id || ':' || g.student_id
                   from public.hand_in_gradebook_cells g
                  where g.course_id = p_course_id and g.live and g.graded_version_id is not null
                    and not private.hand_in_released(g.graded_version_id)) h));
end;
$$;

-- -----------------------------------------------------------------------------
-- The calendar sync keeps semester events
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

revoke all on function
  private.terms_of(uuid), private.term_on(timestamptz, public.term_dates), private.item_terms(uuid, public.term_dates),
  private.extra_term(uuid, uuid, public.term_dates), private.terms_json(public.term_dates, uuid),
  public.admin_terms(), public.save_term_dates(uuid, date, date, date, date), public.clear_term_dates(uuid),
  public.set_course_runs(uuid, text), public.set_item_term(uuid, integer), public.item_term_view(uuid)
  from public, anon, authenticated, service_role;
grant execute on function
  public.admin_terms(), public.save_term_dates(uuid, date, date, date, date), public.clear_term_dates(uuid),
  public.set_course_runs(uuid, text), public.set_item_term(uuid, integer), public.item_term_view(uuid)
  to authenticated;
