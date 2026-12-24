-- =============================================================================
-- STEMwise: school years (docs/school-years-design.md, steps 1 and 2).
--
-- A school year can be set up before it starts and closed when it's over. An
-- admin closes it once every semester is closed. From then on its classes are
-- for looking back: teachers, students and observers open everything, and
-- nothing in them changes (the next migration refuses it). An admin can reopen
-- the year, or one class. Nothing closes by itself, and nothing is closed by
-- this migration.
--
--   public.school_years           a year that's been set up or closed, and when it gives grades
--   courses.closed_at             the class is closed with its year
--   courses.quarters              "only some quarters", in a school that has them
--   courses.show_questions_after_close, assessments.show_questions_after_close
--                                 whether students keep a test's questions; the test wins over the class
--   public.admin_years            every school year, with its dates and what's still open
--   public.save_school_year       a year's dates, and whether it has semesters, quarters or one grade
--   public.close_school_year, reopen_school_year, reopen_closed_class
--   admin_terms, save_term_dates, clear_term_dates, save_quarter_dates, admin_semester_rules,
--   admin_closing, close_semester, reopen_semester
--                                 as before, and now for any year (p_school_year; null: this one)
-- =============================================================================

create table public.school_years (
  school_year text primary key check (school_year ~ '^2[01][0-9]{2}-[0-9]{2}$'
                                      and right(school_year, 2)::integer = (left(school_year, 4)::integer + 1) % 100),
  -- When this year gives grades; null: what the school's rules say.
  terms       text check (terms in ('year', 'semesters', 'quarters')),
  closed_at   timestamptz,
  closed_by   uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now()
);
alter table public.school_years enable row level security;
revoke all on public.school_years from public, anon, authenticated, service_role;
grant select on public.school_years to authenticated;
create policy school_years_select_admin on public.school_years for select to authenticated using ((select private.is_admin()));

alter table public.courses
  add column closed_at timestamptz,
  add column quarters smallint[],
  add column show_questions_after_close boolean not null default false,
  add constraint courses_quarters_check check (quarters is null or (cardinality(quarters) between 1 and 3 and quarters <@ array[11, 12, 13, 14]::smallint[]));
comment on column public.courses.quarters is 'The quarters the class meets, when it isn''t whole semesters. runs is then the semester they are in, or year.';
alter table public.assessments add column show_questions_after_close boolean;
comment on column public.assessments.show_questions_after_close is 'Null: as the class says.';

-- What closing a class wrote over, so reopening puts it back.
create table private.closed_course_rules (
  course_id uuid primary key references public.courses (id) on delete cascade,
  semesters jsonb,
  grading   jsonb
);
alter table private.closed_course_rules enable row level security;
revoke all on private.closed_course_rules from public, anon, authenticated, service_role;

-- The school's rules, then the year's own choice of terms, then the class's.

create or replace function private.semester_rules_of(p_course_id uuid)
 returns jsonb
 language sql
 stable
 set search_path = ''
as $$
  select private.default_semester_rules()
         || coalesce((select sg.semesters from public.school_grading sg), '{}'::jsonb)
         || coalesce((select jsonb_build_object('terms', y.terms) from public.courses co join public.school_years y on y.school_year = co.school_year
                       where co.id = p_course_id and y.terms is not null), '{}'::jsonb)
         || coalesce((select cg.semesters from public.course_grading cg where cg.course_id = p_course_id), '{}'::jsonb);
$$;


-- A class that meets only some quarters has those, and a semester only when it meets both halves of it.

create or replace function private.class_terms(p_course_id uuid, p_terms term_dates)
 returns SETOF integer
 language sql
 stable
 set search_path = ''
as $$
  select n.t from unnest(array[11, 12, 1, 13, 14, 2]) with ordinality n(t, i) join public.courses co on co.id = p_course_id
   where (p_terms).id is not null and (co.runs = 'year' or co.runs = 's' || private.semester_of(n.t))
     and (n.t < 10 or private.has_quarters(p_course_id, p_terms))
     and (co.quarters is null or not private.has_quarters(p_course_id, p_terms) or n.t = any (co.quarters)
          or (n.t = 1 and co.quarters @> array[11, 12]::smallint[]) or (n.t = 2 and co.quarters @> array[13, 14]::smallint[]))
   order by n.i;
$$;


-- The quarter work counts in: by its date, or the one quarter of that semester the class meets.
create function private.quarter_met(p_part integer, p_quarters smallint[])
returns integer
language sql
immutable
set search_path = ''
as $$
  select case when p_quarters is null or p_part = any (p_quarters) or p_part is null or p_part > 20 then p_part
              else coalesce((select q::integer from unnest(p_quarters) q where private.semester_of(q) = private.semester_of(p_part)), p_part) end;
$$;


create or replace function private.item_terms(p_course_id uuid, p_terms term_dates)
 returns TABLE(item_id uuid, class_id uuid, activity_id uuid, term integer, part integer)
 language sql
 stable
 set search_path = ''
as $$
  select x.id, x.class_id, a.id,
         coalesce(si.term,
           case co.runs when 's1' then 1 when 's2' then 2
             else coalesce(a.counts_in::integer, private.term_on(coalesce(x.due_at, x.opens_at), p_terms)) end),
         case when q.on then case
           -- The teacher's pick, unless it's an exam and exams have no share now.
           when si.part is not null and (si.part < 20 or q.exam) then si.part::integer
           when si.term is null and co.runs = 'year' and a.counts_part is not null and (a.counts_part < 20 or q.exam) then a.counts_part::integer
           else private.quarter_met(private.part_on(coalesce(x.due_at, x.opens_at), coalesce(si.term,
             case co.runs when 's1' then 1 when 's2' then 2
               else coalesce(a.counts_in::integer, private.term_on(coalesce(x.due_at, x.opens_at), p_terms)) end), p_terms), co.quarters) end end
    from public.activities a
    join public.courses co on co.id = a.course_id
    cross join (select private.has_quarters(p_course_id, p_terms) as on, private.exam_share(p_course_id) > 0 as exam) q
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
    left join lateral (select private.semester_of(i.term) as term, i.part from public.semester_items i
                        where i.course_id = p_course_id and i.item_id = x.id order by i.part nulls last, i.term limit 1) si on true
   where a.course_id = p_course_id;
$$;

create or replace function private.terms_json(p_terms term_dates, p_course_id uuid)
 returns jsonb
 language sql
 stable
 set search_path = ''
as $$
  select case when (p_terms).id is not null then jsonb_build_object(
    'starts_on', (p_terms).starts_on, 's1_ends_on', (p_terms).s1_ends_on,
    's2_starts_on', (p_terms).s2_starts_on, 'ends_on', (p_terms).ends_on,
    'q1_ends_on', (p_terms).q1_ends_on, 'q3_ends_on', (p_terms).q3_ends_on,
    'quarters', p_course_id is not null and private.has_quarters(p_course_id, p_terms),
    'rules', case when p_course_id is not null then private.semester_rules_of(p_course_id) end,
    'only', (select case co.runs when 's1' then 1 when 's2' then 2 end from public.courses co where co.id = p_course_id),
    'meets', (select to_jsonb(co.quarters) from public.courses co where co.id = p_course_id and private.has_quarters(co.id, p_terms)),
    'today', (now() at time zone (p_terms).time_zone)::date,
    'current', case when (now() at time zone (p_terms).time_zone)::date < (p_terms).s2_starts_on then 1 else 2 end) end;
$$;


-- Dates, rules and closing for any year -----------------------------------------
drop function public.admin_terms();
drop function public.save_term_dates(uuid, date, date, date, date);
drop function public.clear_term_dates(uuid);
drop function public.save_quarter_dates(uuid, date, date);
drop function public.admin_semester_rules();
drop function public.admin_closing();
drop function public.close_semester(uuid, integer);
drop function public.reopen_semester(uuid, integer);
drop function private.courses_on_dates(uuid);

create or replace function private.courses_on_dates(p_course_id uuid, p_school_year text)
 returns uuid[]
 language sql
 stable
 set search_path = ''
as $$
  select case when p_course_id is not null then array[p_course_id] else
    (select coalesce(array_agg(co.id), '{}') from public.courses co
      where co.school_year = p_school_year
        and not exists (select 1 from public.term_dates t where t.course_id = co.id)) end;
$$;

create or replace function public.admin_terms(p_school_year text default null)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('admin');
  v_year text := private.require_school_year(p_school_year);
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

create or replace function public.save_term_dates(p_course_id uuid, p_starts_on date, p_s1_ends_on date, p_s2_starts_on date, p_ends_on date, p_school_year text default null)
 returns void
 language plpgsql
 security definer
 set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('admin');
  v_year text := private.require_school_year(p_school_year);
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
  perform private.dates_can_change(private.courses_on_dates(p_course_id, v_year));
  perform private.year_is_open(v_year);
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

create or replace function public.clear_term_dates(p_course_id uuid, p_school_year text default null)
 returns void
 language plpgsql
 security definer
 set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('admin');
  v_year text := private.require_school_year(p_school_year);
begin
  perform private.year_is_open(coalesce((select co.school_year from public.courses co where co.id = p_course_id), v_year));
  perform private.dates_can_change(private.courses_on_dates(p_course_id, v_year));
  if p_course_id is null then
    delete from public.term_dates t where t.course_id is null and t.school_year = v_year;
  else
    delete from public.term_dates t where t.course_id = p_course_id;
  end if;
end;
$$;

create or replace function public.save_quarter_dates(p_course_id uuid, p_q1_ends_on date, p_q3_ends_on date, p_school_year text default null)
 returns void
 language plpgsql
 security definer
 set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('admin');
  v_year text := private.require_school_year(p_school_year);
  v_row  public.term_dates;
begin
  perform private.year_is_open(v_year);
  select * into v_row from public.term_dates t
   where t.school_year = v_year and t.course_id is not distinct from p_course_id for update;
  if v_row.id is null then
    raise exception 'mastery_lab: save the semester dates first' using errcode = '55000';
  end if;
  if p_q1_ends_on is null or p_q3_ends_on is null
     or not (p_q1_ends_on >= v_row.starts_on and p_q1_ends_on < v_row.s1_ends_on
             and p_q3_ends_on >= v_row.s2_starts_on and p_q3_ends_on < v_row.ends_on) then
    raise exception 'mastery_lab: Quarter 1 has to end inside Semester 1, and Quarter 3 inside Semester 2' using errcode = '22023';
  end if;
  if (v_row.q1_ends_on, v_row.q3_ends_on) is not distinct from (p_q1_ends_on, p_q3_ends_on) then
    return;
  end if;
  perform private.dates_can_change(private.courses_on_dates(p_course_id, v_year));
  update public.term_dates t set q1_ends_on = p_q1_ends_on, q3_ends_on = p_q3_ends_on, updated_at = now() where t.id = v_row.id;
end;
$$;

create or replace function public.admin_semester_rules(p_school_year text default null)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('admin');
  v_year text := private.require_school_year(p_school_year);
  v_own  jsonb := coalesce((select jsonb_build_object('terms', y.terms) from public.school_years y where y.school_year = v_year and y.terms is not null), '{}'::jsonb);
begin
  return (select jsonb_build_object(
    'settings', private.default_semester_rules() || sg.semesters || v_own,
    'draft', private.default_semester_rules() || sg.semesters_draft,
    'classes', (select coalesce(jsonb_object_agg(cg.course_id, jsonb_build_object('settings', cg.semesters, 'draft', cg.semesters_draft)), '{}'::jsonb)
                  from public.course_grading cg join public.courses co on co.id = cg.course_id
                 where co.archived_at is null and co.school_year = v_year))
    from public.school_grading sg);
end;
$$;

create or replace function public.apply_semester_rules(p_course_id uuid)
 returns void
 language plpgsql
 security definer
 set search_path = ''
as $$
declare
  v_uid    uuid := private.require_role('admin');
  v_before jsonb;
begin
  select coalesce(jsonb_object_agg(co.id, private.semester_rules_of(co.id) ->> 'terms'), '{}'::jsonb) into v_before
    from public.courses co where co.school_year = private.current_school_year() and (p_course_id is null or co.id = p_course_id);
  if p_course_id is null then
    update public.school_grading sg set semesters = sg.semesters_draft, semesters_draft = null, updated_at = now() where sg.semesters_draft is not null;
    if found then
      -- The rules' own choice of terms is for this year from now on.
      update public.school_years y set terms = null where y.school_year = private.current_school_year() and y.closed_at is null;
    end if;
  else
    update public.course_grading cg set semesters = cg.semesters_draft, semesters_draft = null, updated_at = now()
     where cg.course_id = p_course_id and cg.semesters_draft is not null;
  end if;
  perform private.dates_can_change(array(select b.key::uuid from jsonb_each_text(v_before) b
                                          where private.semester_rules_of(b.key::uuid) ->> 'terms' <> b.value));
end;
$$;

create or replace function public.admin_closing(p_school_year text default null)
 returns jsonb
 language plpgsql
 security definer
 set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('admin');
  v_year text := private.require_school_year(p_school_year);
begin
  return jsonb_build_object(
    'classes', (select coalesce(jsonb_agg(x.v order by x.term, x.name, x.id), '[]'::jsonb) from (
                  select n.t as term, co.name, co.id, jsonb_build_object(
                           'course_id', co.id, 'name', co.name, 'teacher', p.display_name, 'term', n.t,
                           'ready_at', k.ready_at, 'closed_at', k.closed_at)
                         || case when k.ready_at is null then private.term_left(co.id, d.t, n.t) else '{}'::jsonb end as v
                    from public.courses co
                    join public.profiles p on p.id = private.main_teacher(co.id)
                    cross join lateral (select private.terms_of(co.id) as t) d
                    cross join lateral private.class_terms(co.id, d.t) n(t)
                    left join public.semester_closings k on k.course_id = co.id and k.term = n.t
                   where co.school_year = v_year and co.archived_at is null and (d.t).id is not null
                     and private.term_ended(d.t, n.t)) x),
    'requests', (select coalesce(jsonb_agg(jsonb_build_object(
                          'id', r.id, 'class', co.name, 'teacher', t.display_name, 'student', p.display_name, 'term', r.term,
                          'percent', r.percent, 'letter', r.letter, 'old_percent', g.percent, 'old_letter', g.letter, 'reason', r.detail ->> 'reason') order by r.created_at), '[]'::jsonb)
                   from public.semester_grade_requests r
                   join public.courses co on co.id = r.course_id
                   join public.profiles t on t.id = private.main_teacher(co.id)
                   join public.profiles p on p.id = r.student_id
                   left join public.semester_grades g on g.course_id = r.course_id and g.term = r.term and g.student_id = r.student_id and g.replaced_at is null
                  where r.decided_at is null and co.school_year = v_year and private.is_closed(r.course_id, r.term)));
end;
$$;

create or replace function public.close_semester(p_course_id uuid, p_term integer, p_school_year text default null)
 returns integer
 language plpgsql
 security definer
 set search_path = ''
as $$
declare
  v_uid    uuid := private.require_role('admin');
  v_year   text := coalesce((select co.school_year from public.courses co where co.id = p_course_id), private.require_school_year(p_school_year));
  v_course uuid;
  v_n      integer := 0;
begin
  for v_course in
    select k.course_id from public.semester_closings k join public.courses co on co.id = k.course_id
     where k.term = p_term and k.ready_at is not null and k.closed_at is null
       and co.school_year = v_year and co.closed_at is null and (p_course_id is null or k.course_id = p_course_id)
     order by k.course_id for update of k
  loop
    insert into public.semester_items (course_id, item_id, term, part)
    select v_course, it.item_id, p_term, it.part from private.item_terms(v_course, private.terms_of(v_course)) it where p_term in (it.term, it.part)
    on conflict (course_id, item_id, term) do nothing;
    update public.semester_closings k set closed_at = now(), closed_by = v_uid where k.course_id = v_course and k.term = p_term;
    v_n := v_n + 1;
  end loop;
  if v_n = 0 then
    raise exception 'mastery_lab: the teacher has not said their grades are ready' using errcode = '55000';
  end if;
  return v_n;
end;
$$;

create or replace function public.reopen_semester(p_course_id uuid, p_term integer, p_school_year text default null)
 returns integer
 language plpgsql
 security definer
 set search_path = ''
as $$
declare
  v_uid     uuid := private.require_role('admin');
  v_year    text := coalesce((select co.school_year from public.courses co where co.id = p_course_id), private.require_school_year(p_school_year));
  v_courses uuid[];
begin
  if exists (select 1 from public.courses co where co.school_year = v_year and co.closed_at is not null and (p_course_id is null or co.id = p_course_id)) then
    raise exception 'mastery_lab: reopen the school year first, then its semesters' using errcode = '55000';
  end if;
  select coalesce(array_agg(k.course_id), '{}') into v_courses
    from public.semester_closings k join public.courses co on co.id = k.course_id
   where k.term = p_term and k.closed_at is not null
     and co.school_year = v_year and (p_course_id is null or k.course_id = p_course_id);
  delete from public.semester_items i where i.course_id = any (v_courses) and i.term = p_term;
  delete from public.semester_grade_requests r where r.course_id = any (v_courses) and r.term = p_term and r.decided_at is null;
  -- closed_by stays, so the grades it had are kept when new ones are saved.
  update public.semester_closings k set closed_at = null, ready_at = null where k.course_id = any (v_courses) and k.term = p_term;
  return cardinality(v_courses);
end;
$$;


create function private.year_is_open(p_school_year text)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if exists (select 1 from public.school_years y where y.school_year = p_school_year and y.closed_at is not null) then
    raise exception 'mastery_lab: that school year is closed' using errcode = '55000';
  end if;
end;
$$;

-- "No semesters" for a year is a choice too, so its dates say when it starts and ends either way.
create function public.save_school_year(p_school_year text, p_terms text, p_dates jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('admin');
  v_year text := private.require_school_year(p_school_year);
  v_was  jsonb;
begin
  perform private.year_is_open(v_year);
  if p_terms is null or p_terms not in ('year', 'semesters', 'quarters') then
    raise exception 'mastery_lab: choose once a year, every semester or every quarter' using errcode = '22023';
  end if;
  select coalesce(jsonb_object_agg(co.id, private.semester_rules_of(co.id) ->> 'terms'), '{}'::jsonb) into v_was
    from public.courses co where co.school_year = v_year;
  insert into public.school_years (school_year, terms) values (v_year, p_terms)
  on conflict (school_year) do update set terms = excluded.terms;
  perform public.save_term_dates(null, (p_dates ->> 'starts_on')::date, (p_dates ->> 's1_ends_on')::date,
                                 (p_dates ->> 's2_starts_on')::date, (p_dates ->> 'ends_on')::date, v_year);
  if p_terms = 'quarters' then
    perform public.save_quarter_dates(null, (p_dates ->> 'q1_ends_on')::date, (p_dates ->> 'q3_ends_on')::date, v_year);
  end if;
  perform private.dates_can_change(array(select w.key::uuid from jsonb_each_text(v_was) w
                                          where private.semester_rules_of(w.key::uuid) ->> 'terms' <> w.value));
end;
$$;

-- Every year with classes, dates or a row of its own, newest first; counts only.
create function public.admin_years()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('admin');
begin
  return jsonb_build_object('current', private.current_school_year(), 'years', (
    select coalesce(jsonb_agg(jsonb_build_object(
             'school_year', n.y,
             'classes', (select count(*) from public.courses co where co.school_year = n.y and co.archived_at is null),
             'teachers', (select count(distinct private.main_teacher(co.id)) from public.courses co where co.school_year = n.y and co.archived_at is null),
             'students', (select count(distinct e.student_id) from public.courses co join public.classes c on c.course_id = co.id
                            join public.class_enrollments e on e.class_id = c.id and e.status = 'active'
                           where co.school_year = n.y and co.archived_at is null and not private.is_test_student(e.student_id)),
             'closed_at', y.closed_at,
             'closed_by', (select p.display_name from public.profiles p where p.id = y.closed_by),
             'reopened', y.closed_at is not null and exists (select 1 from public.courses co where co.school_year = n.y and co.archived_at is null and co.closed_at is null),
             'terms', coalesce(y.terms, (select private.default_semester_rules() || sg.semesters from public.school_grading sg) ->> 'terms'),
             'dates', (select private.terms_json(t, null) from public.term_dates t where t.course_id is null and t.school_year = n.y),
             'left', case when y.closed_at is null then private.year_left(n.y) end)
             order by n.y desc), '[]'::jsonb)
      from (select co.school_year as y from public.courses co
            union select t.school_year from public.term_dates t where t.course_id is null
            union select s.school_year from public.school_years s
            union select private.current_school_year()) n
      left join public.school_years y on y.school_year = n.y));
end;
$$;

-- Semesters nobody has closed: class, teacher, which one, and whether it's over and ready.
create function private.year_left(p_school_year text)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('course_id', co.id, 'name', co.name, 'teacher', p.display_name, 'term', n.t,
                                               'ended', private.term_ended(d.t, n.t), 'ready', k.ready_at is not null)
                            order by n.t, co.name, co.id), '[]'::jsonb)
    from public.courses co
    join public.profiles p on p.id = private.main_teacher(co.id)
    cross join lateral (select private.terms_of(co.id) as t) d
    cross join lateral private.class_terms(co.id, d.t) n(t)
    left join public.semester_closings k on k.course_id = co.id and k.term = n.t
   where co.school_year = p_school_year and co.archived_at is null and co.closed_at is null and k.closed_at is null;
$$;

-- Tells the "closed class" triggers that this is an admin closing or reopening.
create function private.allow_closing()
returns void
language sql
set search_path = ''
as $$ select set_config('mastery_lab.closing', 'on', true); $$;

create function private.close_course(p_course_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  r record;
begin
  perform 1 from public.courses co where co.id = p_course_id for no key update;
  perform 1 from public.classes c where c.course_id = p_course_id order by c.id for no key update;
  -- Work still open ends as it is: a test is handed in, a practice stops.
  for r in select at.id from public.assessment_attempts at join public.classes c on c.id = at.class_id
            where c.course_id = p_course_id and at.status = 'in_progress' order by at.id for update of at loop
    perform private.grade_assessment_attempt(r.id, 'submitted_by_timer', '{"reason": "year_closed"}'::jsonb);
  end loop;
  for r in select pa.assignment_id, pa.student_id from public.practice_attempts pa join public.classes c on c.id = pa.class_id
            where c.course_id = p_course_id and pa.status = 'in_progress' order by private.student_lock_key(pa.assignment_id, pa.student_id) loop
    perform private.lock_student(r.assignment_id, r.student_id);
    perform private.abandon_attempts(r.assignment_id, r.student_id, 'class_archived');
  end loop;
  update public.class_join_codes j set enabled = false from public.classes c where c.id = j.class_id and c.course_id = p_course_id and j.enabled;
  -- Its rules stay as they were, whatever the school chooses later.
  insert into private.closed_course_rules (course_id, semesters, grading)
  select p_course_id, cg.semesters, cg.settings from (select 1) one left join public.course_grading cg on cg.course_id = p_course_id
  on conflict (course_id) do nothing;
  insert into public.course_grading as cg (course_id, semesters, settings)
  values (p_course_id, private.semester_rules_of(p_course_id), private.grading_of(p_course_id))
  on conflict (course_id) do update set semesters = excluded.semesters, settings = excluded.settings;
  update public.courses co set closed_at = now() where co.id = p_course_id;
end;
$$;

create function private.reopen_course(p_course_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
begin
  update public.courses co set closed_at = null where co.id = p_course_id and co.closed_at is not null;
  update public.course_grading cg set semesters = coalesce(k.semesters, '{}'::jsonb), settings = coalesce(k.grading, '{}'::jsonb)
    from private.closed_course_rules k where k.course_id = p_course_id and cg.course_id = p_course_id;
  delete from private.closed_course_rules k where k.course_id = p_course_id;
end;
$$;

create function public.close_school_year(p_school_year text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_role('admin');
  v_year   text := private.require_school_year(p_school_year);
  v_course uuid;
  v_n      integer := 0;
begin
  if v_year > private.current_school_year() then
    raise exception 'mastery_lab: that school year hasn''t started' using errcode = '55000';
  end if;
  insert into public.school_years (school_year) values (v_year) on conflict (school_year) do nothing;
  perform 1 from public.school_years y where y.school_year = v_year for update;
  if private.year_left(v_year) <> '[]'::jsonb then
    raise exception 'mastery_lab: close every semester first' using errcode = '55000';
  end if;
  perform private.allow_closing();
  for v_course in select co.id from public.courses co where co.school_year = v_year and co.archived_at is null and co.closed_at is null order by co.id loop
    perform private.close_course(v_course);
    v_n := v_n + 1;
  end loop;
  update public.school_years y set closed_at = coalesce(y.closed_at, now()), closed_by = v_uid where y.school_year = v_year;
  return v_n;
end;
$$;

create function public.reopen_school_year(p_school_year text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_role('admin');
  v_course uuid;
begin
  update public.school_years y set closed_at = null, closed_by = null where y.school_year = p_school_year and y.closed_at is not null;
  if not found then
    raise exception 'mastery_lab: that school year is already open' using errcode = '55000';
  end if;
  perform private.allow_closing();
  for v_course in select co.id from public.courses co where co.school_year = p_school_year and co.closed_at is not null order by co.id loop
    perform private.reopen_course(v_course);
  end loop;
end;
$$;

-- One class of a closed year. Closing the year again closes it too.
create function public.reopen_closed_class(p_course_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('admin');
begin
  perform 1 from public.courses co where co.id = p_course_id and co.closed_at is not null for update;
  if not found then
    raise exception 'mastery_lab: that class is already open' using errcode = '55000';
  end if;
  perform private.allow_closing();
  perform private.reopen_course(p_course_id);
end;
$$;

revoke all on function
  private.quarter_met(integer, smallint[]), private.courses_on_dates(uuid, text), private.year_is_open(text), private.year_left(text),
  private.allow_closing(), private.close_course(uuid), private.reopen_course(uuid),
  public.admin_terms(text), public.save_term_dates(uuid, date, date, date, date, text), public.clear_term_dates(uuid, text),
  public.save_quarter_dates(uuid, date, date, text), public.admin_semester_rules(text), public.admin_closing(text),
  public.close_semester(uuid, integer, text), public.reopen_semester(uuid, integer, text),
  public.save_school_year(text, text, jsonb), public.admin_years(), public.close_school_year(text), public.reopen_school_year(text),
  public.reopen_closed_class(uuid)
  from public, anon, authenticated, service_role;
grant execute on function
  public.admin_terms(text), public.save_term_dates(uuid, date, date, date, date, text), public.clear_term_dates(uuid, text),
  public.save_quarter_dates(uuid, date, date, text), public.admin_semester_rules(text), public.admin_closing(text),
  public.close_semester(uuid, integer, text), public.reopen_semester(uuid, integer, text),
  public.save_school_year(text, text, jsonb), public.admin_years(), public.close_school_year(text), public.reopen_school_year(text),
  public.reopen_closed_class(uuid)
  to authenticated;
