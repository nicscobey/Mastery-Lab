-- =============================================================================
-- STEMwise: closing a semester (docs/letter-grades-semesters-design.md, step 5).
--
-- When a semester ends, a class's teacher presses "My grades are ready", which
-- saves each student's grade as it is then. An admin closes the semester, and
-- from then on that saved grade is the semester's grade: work graded later, or
-- a new weight or due date, doesn't touch it. The teacher can ask for one
-- student's grade to be updated; an admin says yes or no. An admin can reopen
-- a semester. Nothing closes by itself, and nothing is closed by this
-- migration. The database can (and must) go live before the code.
--
--   public.semester_closings        a class's semester: ready, closed
--   public.semester_grades          the saved grades; an earlier one is kept, with when it was replaced
--   public.semester_items           what counted in a closed semester, which stays there
--   public.semester_grade_requests  "Ask to update"
--   public.semester_state           a class's semesters, for its teacher
--   public.mark_semester_ready, undo_semester_ready, request_semester_update (teacher)
--   public.admin_closing, close_semester, reopen_semester, decide_semester_update (admin; counts only, except a request)
--   public.my_semester_grades       a student's own closed grades, once every score in them is shared
--   public.closed_units             units a class page folds up (its teacher and students)
--   item_terms, item_term_view, save_term_dates, clear_term_dates, set_course_runs, set_item_term
--                                   as before, and a closed semester keeps its items
-- =============================================================================

-- `term`: 1 and 2 are the semesters; 11 to 14, the quarters of a school that has them.
create table public.semester_closings (
  course_id  uuid not null references public.courses (id) on delete cascade,
  term       smallint not null check (term in (1, 2, 11, 12, 13, 14)),
  ready_at   timestamptz,
  closed_at  timestamptz,
  closed_by  uuid references public.profiles (id) on delete set null,
  primary key (course_id, term),
  constraint semester_closings_ready_first check (closed_at is null or ready_at is not null)
);

create table public.semester_grades (
  id          uuid primary key default gen_random_uuid(),
  course_id   uuid not null references public.courses (id) on delete cascade,
  term        smallint not null check (term in (1, 2, 11, 12, 13, 14)),
  student_id  uuid not null references public.profiles (id) on delete cascade,
  -- Null: nothing counted.
  percent     numeric check (percent between 0 and 100000),
  letter      text check (char_length(letter) <= 4),
  detail      jsonb not null,
  -- Items in it whose score the student couldn't see when it was saved.
  hidden      uuid[] not null default '{}',
  created_at  timestamptz not null default now(),
  replaced_at timestamptz
);
create unique index semester_grades_current on public.semester_grades (course_id, term, student_id) where replaced_at is null;
create index semester_grades_student_idx on public.semester_grades (student_id);

create table public.semester_items (
  course_id uuid not null references public.courses (id) on delete cascade,
  -- The practice, lab, assessment, video or hand-in in one period.
  item_id   uuid not null,
  term      smallint not null check (term in (1, 2, 11, 12, 13, 14)),
  -- The quarter (11 to 14) or semester exam (21, 22) it counted in, with quarters.
  part      smallint check (part in (11, 12, 13, 14, 21, 22)),
  primary key (course_id, item_id, term)
);

create table public.semester_grade_requests (
  id         uuid primary key default gen_random_uuid(),
  course_id  uuid not null references public.courses (id) on delete cascade,
  term       smallint not null check (term in (1, 2, 11, 12, 13, 14)),
  student_id uuid not null references public.profiles (id) on delete cascade,
  percent    numeric check (percent between 0 and 100000),
  letter     text check (char_length(letter) <= 4),
  detail     jsonb not null,
  hidden     uuid[] not null default '{}',
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  approved   boolean,
  constraint semester_grade_requests_decided check ((decided_at is null) = (approved is null))
);
create unique index semester_grade_requests_waiting on public.semester_grade_requests (course_id, term, student_id) where decided_at is null;
create index semester_grade_requests_student_idx on public.semester_grade_requests (student_id);
create index semester_closings_closed_by_idx on public.semester_closings (closed_by);

alter table public.semester_closings enable row level security;
alter table public.semester_grades enable row level security;
alter table public.semester_items enable row level security;
alter table public.semester_grade_requests enable row level security;
-- The class's teacher only. An admin gets counts, and a student their own shared grade, from the functions below.
create policy semester_closings_select on public.semester_closings for select to authenticated
  using (exists (select 1 from public.courses co where co.id = course_id and co.teacher_id = (select auth.uid())));
create policy semester_grades_select on public.semester_grades for select to authenticated
  using (exists (select 1 from public.courses co where co.id = course_id and co.teacher_id = (select auth.uid())));
create policy semester_items_select on public.semester_items for select to authenticated
  using (exists (select 1 from public.courses co where co.id = course_id and co.teacher_id = (select auth.uid())));
create policy semester_grade_requests_select on public.semester_grade_requests for select to authenticated
  using (exists (select 1 from public.courses co where co.id = course_id and co.teacher_id = (select auth.uid())));
revoke all on public.semester_closings, public.semester_grades, public.semester_items, public.semester_grade_requests
  from public, anon, authenticated, service_role;
grant select on public.semester_closings, public.semester_grades, public.semester_items, public.semester_grade_requests to authenticated;

-- -----------------------------------------------------------------------------
-- What's in a semester, and what's left to do
-- -----------------------------------------------------------------------------

-- As before, and an item a closed semester counted stays in it.
-- `part` is for quarters: null without them.
drop function private.item_terms(uuid, public.term_dates);
create function private.semester_of(p_term integer)
returns integer
language sql
immutable
set search_path = ''
as $$ select case when p_term in (1, 11, 12, 21) then 1 when p_term in (2, 13, 14, 22) then 2 end; $$;

-- What a class can close, in order.
create function private.class_terms(p_course_id uuid, p_terms public.term_dates)
returns setof integer
language sql
stable
set search_path = ''
as $$
  select n.t from generate_series(1, 2) n(t) join public.courses co on co.id = p_course_id
   where (p_terms).id is not null and (co.runs = 'year' or co.runs = 's' || n.t) order by n.t;
$$;

create function private.item_terms(p_course_id uuid, p_terms public.term_dates)
returns table (item_id uuid, class_id uuid, activity_id uuid, term integer, part integer)
language sql
stable
set search_path = ''
as $$
  select x.id, x.class_id, a.id,
         coalesce(si.term,
           case co.runs when 's1' then 1 when 's2' then 2
             else coalesce(a.counts_in::integer, private.term_on(coalesce(x.due_at, x.opens_at), p_terms)) end),
         null::integer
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
    left join lateral (select private.semester_of(i.term) as term from public.semester_items i
                        where i.course_id = p_course_id and i.item_id = x.id order by i.term limit 1) si on true
   where a.course_id = p_course_id;
$$;

-- The semester's last day has come, where the school is.
create function private.term_ended(p_terms public.term_dates, p_term integer)
returns boolean
language sql
stable
set search_path = ''
as $$
  select (now() at time zone (p_terms).time_zone)::date >= case p_term when 1 then (p_terms).s1_ends_on else (p_terms).ends_on end;
$$;

-- Handed in and not graded, and graded but not shared, for students in the class now.
create function private.term_left(p_course_id uuid, p_terms public.term_dates, p_term integer)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with items as (
    select it.item_id, it.activity_id, e.student_id
      from private.item_terms(p_course_id, p_terms) it
      join public.classes c on c.id = it.class_id and c.archived_at is null
      join public.class_enrollments e on e.class_id = it.class_id and e.status = 'active'
     where p_term in (it.term, it.part)
       and not exists (select 1 from public.excused_work ew where ew.activity_id = it.activity_id and ew.student_id = e.student_id)
  ), hand_ins as (
    select distinct on (v.assignment_id, v.student_id) v.id, g.total
      from items i
      join public.hand_in_assignments ha on ha.id = i.item_id and ha.archived_at is null
      join public.hand_ins h on h.id = ha.hand_in_id and h.archived_at is null
      join public.hand_in_versions v on v.assignment_id = ha.id and v.student_id = i.student_id
      left join public.hand_in_grades g on g.version_id = v.id
     order by v.assignment_id, v.student_id, v.version desc
  ), tests as (
    select distinct on (at.assignment_id, at.student_id) at.id
      from items i
      join public.assessment_assignments aa on aa.id = i.item_id and aa.archived_at is null
      join public.assessment_attempts at on at.assignment_id = aa.id and at.student_id = i.student_id
       and at.status <> 'in_progress' and not at.practice
     order by at.assignment_id, at.student_id, at.attempt_number desc
  )
  select jsonb_build_object(
    'to_grade', (select count(*) from hand_ins h where h.total is null),
    'unshared', (select count(*) from hand_ins h where h.total is not null and not private.hand_in_released(h.id))
              + (select count(*) from tests t where not private.results_released(t.id)));
$$;

create function private.is_closed(p_course_id uuid, p_term integer)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from public.semester_closings k where k.course_id = p_course_id and k.term = p_term and k.closed_at is not null);
$$;

-- A grade a class's teacher sends: {"student_id", "percent", "letter", "detail", "hidden"}.
create function private.check_semester_grade(p_course_id uuid, p_grade jsonb)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if jsonb_typeof(p_grade) is distinct from 'object'
     or jsonb_typeof(p_grade -> 'percent') not in ('number', 'null')
     or jsonb_typeof(p_grade -> 'letter') not in ('string', 'null')
     or jsonb_typeof(p_grade -> 'detail') is distinct from 'object'
     or jsonb_typeof(p_grade -> 'hidden') is distinct from 'array'
     or pg_column_size(p_grade) > 65536
     or not exists (select 1 from public.class_enrollments e join public.classes c on c.id = e.class_id
                     where c.course_id = p_course_id and e.student_id = (p_grade ->> 'student_id')::uuid) then
    perform private.deny();
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- The teacher
-- -----------------------------------------------------------------------------

-- Null without semesters. `grades`: the saved ones, students who have left included.
create function public.semester_state(p_course_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_course_teacher(p_course_id);
  v_terms public.term_dates := private.terms_of(p_course_id);
begin
  if v_terms.id is null then
    return null;
  end if;
  return jsonb_build_object(
    'terms', (select jsonb_agg(jsonb_build_object('term', n.t, 'ended', private.term_ended(v_terms, n.t),
                                                  'ready_at', k.ready_at, 'closed_at', k.closed_at)
                               || case when private.term_ended(v_terms, n.t) and k.closed_at is null
                                       then private.term_left(p_course_id, v_terms, n.t) else '{}'::jsonb end order by n.t)
                from private.class_terms(p_course_id, v_terms) n(t)
                left join public.semester_closings k on k.course_id = p_course_id and k.term = n.t),
    'grades', (select coalesce(jsonb_agg(jsonb_build_object(
                        'term', g.term, 'student_id', g.student_id, 'name', p.display_name, 'percent', g.percent, 'letter', g.letter, 'detail', g.detail,
                        'here', exists (select 1 from public.class_enrollments e join public.classes c on c.id = e.class_id
                                         where c.course_id = p_course_id and c.archived_at is null and e.student_id = g.student_id and e.status = 'active'))
                        order by p.display_name, g.student_id), '[]'::jsonb)
                 from public.semester_grades g
                 join public.profiles p on p.id = g.student_id
                 join public.semester_closings k on k.course_id = g.course_id and k.term = g.term and k.ready_at is not null
                where g.course_id = p_course_id and g.replaced_at is null),
    -- The latest for each student and semester.
    'requests', (select coalesce(jsonb_agg(jsonb_build_object('term', r.term, 'student_id', r.student_id, 'percent', r.percent, 'letter', r.letter,
                                                              'approved', r.approved)), '[]'::jsonb)
                   from (select distinct on (q.term, q.student_id) q.* from public.semester_grade_requests q
                          where q.course_id = p_course_id order by q.term, q.student_id, q.created_at desc) r));
end;
$$;

-- "My grades are ready", with every student's grade as the teacher sees it. Again, to save them again before it's closed.
create function public.mark_semester_ready(p_course_id uuid, p_term integer, p_grades jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_role('teacher');
  v_terms public.term_dates;
  v_grade jsonb;
begin
  perform private.lock_own_course(p_course_id, v_uid);
  v_terms := private.terms_of(p_course_id);
  if p_term is null or p_term not in (select private.class_terms(p_course_id, v_terms)) then
    perform private.deny();
  end if;
  if not private.term_ended(v_terms, p_term) then
    raise exception 'mastery_lab: the semester has not ended yet' using errcode = '55000';
  end if;
  if private.is_closed(p_course_id, p_term) then
    raise exception 'mastery_lab: the semester is already closed' using errcode = '55000';
  end if;
  if jsonb_typeof(p_grades) is distinct from 'array' or jsonb_array_length(p_grades) > 2000 then
    perform private.deny();
  end if;
  for v_grade in select g.v from jsonb_array_elements(p_grades) g(v) loop
    perform private.check_semester_grade(p_course_id, v_grade);
  end loop;
  -- Grades that were closed once are kept, as replaced; ones that never were aren't.
  delete from public.semester_grades g
   where g.course_id = p_course_id and g.term = p_term and g.replaced_at is null
     and exists (select 1 from public.semester_closings k where k.course_id = p_course_id and k.term = p_term and k.closed_by is null);
  update public.semester_grades g set replaced_at = now()
   where g.course_id = p_course_id and g.term = p_term and g.replaced_at is null;
  insert into public.semester_grades (course_id, term, student_id, percent, letter, detail, hidden)
  select p_course_id, p_term, (g.v ->> 'student_id')::uuid, (g.v ->> 'percent')::numeric, g.v ->> 'letter', g.v -> 'detail',
         array(select (h.v)::uuid from jsonb_array_elements_text(g.v -> 'hidden') h(v))
    from jsonb_array_elements(p_grades) g(v);
  insert into public.semester_closings (course_id, term, ready_at) values (p_course_id, p_term, now())
  on conflict (course_id, term) do update set ready_at = now(), closed_by = null;
end;
$$;

create function public.undo_semester_ready(p_course_id uuid, p_term integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  perform private.lock_own_course(p_course_id, v_uid);
  if private.is_closed(p_course_id, p_term) then
    raise exception 'mastery_lab: the semester is already closed' using errcode = '55000';
  end if;
  update public.semester_closings k set ready_at = null where k.course_id = p_course_id and k.term = p_term;
end;
$$;

-- "Ask to update": one student's grade in a closed semester. Asking again replaces what was asked.
create function public.request_semester_update(p_course_id uuid, p_term integer, p_grade jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  perform private.lock_own_course(p_course_id, v_uid);
  if not private.is_closed(p_course_id, p_term) then
    raise exception 'mastery_lab: the semester is open, so its grades update by themselves' using errcode = '55000';
  end if;
  perform private.check_semester_grade(p_course_id, p_grade);
  delete from public.semester_grade_requests r
   where r.course_id = p_course_id and r.term = p_term and r.student_id = (p_grade ->> 'student_id')::uuid and r.decided_at is null;
  insert into public.semester_grade_requests (course_id, term, student_id, percent, letter, detail, hidden)
  values (p_course_id, p_term, (p_grade ->> 'student_id')::uuid, (p_grade ->> 'percent')::numeric, p_grade ->> 'letter', p_grade -> 'detail',
          array(select (h.v)::uuid from jsonb_array_elements_text(p_grade -> 'hidden') h(v)));
end;
$$;

-- -----------------------------------------------------------------------------
-- The admin
-- -----------------------------------------------------------------------------

-- Each class's semesters: ready, closed, and how much is left, as counts. The
-- one exception is a request, which names the student and has both grades.
create function public.admin_closing()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('admin');
  v_year text := private.current_school_year();
begin
  return jsonb_build_object(
    'classes', (select coalesce(jsonb_agg(x.v order by x.term, x.name, x.id), '[]'::jsonb) from (
                  select n.t as term, co.name, co.id, jsonb_build_object(
                           'course_id', co.id, 'name', co.name, 'teacher', p.display_name, 'term', n.t,
                           'ready_at', k.ready_at, 'closed_at', k.closed_at)
                         || case when k.ready_at is null then private.term_left(co.id, d.t, n.t) else '{}'::jsonb end as v
                    from public.courses co
                    join public.profiles p on p.id = co.teacher_id
                    cross join lateral (select private.terms_of(co.id) as t) d
                    cross join lateral private.class_terms(co.id, d.t) n(t)
                    left join public.semester_closings k on k.course_id = co.id and k.term = n.t
                   where co.school_year = v_year and co.archived_at is null and (d.t).id is not null
                     and private.term_ended(d.t, n.t)) x),
    'requests', (select coalesce(jsonb_agg(jsonb_build_object(
                          'id', r.id, 'class', co.name, 'teacher', t.display_name, 'student', p.display_name, 'term', r.term,
                          'percent', r.percent, 'letter', r.letter, 'old_percent', g.percent, 'old_letter', g.letter) order by r.created_at), '[]'::jsonb)
                   from public.semester_grade_requests r
                   join public.courses co on co.id = r.course_id
                   join public.profiles t on t.id = co.teacher_id
                   join public.profiles p on p.id = r.student_id
                   left join public.semester_grades g on g.course_id = r.course_id and g.term = r.term and g.student_id = r.student_id and g.replaced_at is null
                  where r.decided_at is null and private.is_closed(r.course_id, r.term)));
end;
$$;

-- One class, or (null) every class that's ready. Returns how many closed.
create function public.close_semester(p_course_id uuid, p_term integer)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_role('admin');
  v_course uuid;
  v_n      integer := 0;
begin
  for v_course in
    select k.course_id from public.semester_closings k join public.courses co on co.id = k.course_id
     where k.term = p_term and k.ready_at is not null and k.closed_at is null
       and co.school_year = private.current_school_year() and (p_course_id is null or k.course_id = p_course_id)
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

-- One class, or (null) every class. Its teacher presses "My grades are ready" again.
create function public.reopen_semester(p_course_id uuid, p_term integer)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := private.require_role('admin');
  v_courses uuid[];
begin
  select coalesce(array_agg(k.course_id), '{}') into v_courses
    from public.semester_closings k join public.courses co on co.id = k.course_id
   where k.term = p_term and k.closed_at is not null
     and co.school_year = private.current_school_year() and (p_course_id is null or k.course_id = p_course_id);
  delete from public.semester_items i where i.course_id = any (v_courses) and i.term = p_term;
  delete from public.semester_grade_requests r where r.course_id = any (v_courses) and r.term = p_term and r.decided_at is null;
  -- closed_by stays, so the grades it had are kept when new ones are saved.
  update public.semester_closings k set closed_at = null, ready_at = null where k.course_id = any (v_courses) and k.term = p_term;
  return cardinality(v_courses);
end;
$$;

create function public.decide_semester_update(p_request_id uuid, p_approve boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('admin');
  v_req public.semester_grade_requests;
begin
  if p_approve is null then
    perform private.deny();
  end if;
  update public.semester_grade_requests r set decided_at = now(), approved = p_approve
   where r.id = p_request_id and r.decided_at is null and private.is_closed(r.course_id, r.term)
  returning * into v_req;
  if v_req.id is null then
    raise exception 'mastery_lab: the request has changed; reload the page' using errcode = '55000';
  end if;
  if p_approve then
    update public.semester_grades g set replaced_at = now()
     where g.course_id = v_req.course_id and g.term = v_req.term and g.student_id = v_req.student_id and g.replaced_at is null;
    insert into public.semester_grades (course_id, term, student_id, percent, letter, detail, hidden)
    values (v_req.course_id, v_req.term, v_req.student_id, v_req.percent, v_req.letter, v_req.detail, v_req.hidden);
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- The student
-- -----------------------------------------------------------------------------

-- Closed semesters only. `grade` null and `waiting` true: a score in it isn't
-- shared yet. Both off: they had no grade in it.
create function public.my_semester_grades(p_course_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := (select auth.uid());
  v_teacher uuid;
begin
  select co.teacher_id into v_teacher from public.courses co
   where co.id = p_course_id
     and exists (select 1 from public.class_enrollments e join public.classes c on c.id = e.class_id
                  where c.course_id = co.id and e.student_id = v_uid and e.status = 'active');
  if v_uid is null or v_teacher is null then
    perform private.deny();
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
                    'term', k.term, 'waiting', x.waiting,
                    'grade', case when g.id is not null and not x.waiting
                                  then jsonb_build_object('percent', g.percent, 'letter', g.letter, 'detail', g.detail) end) order by k.term), '[]'::jsonb)
            from public.semester_closings k
            left join public.semester_grades g on g.course_id = k.course_id and g.term = k.term and g.student_id = v_uid and g.replaced_at is null
            cross join lateral (
              -- Shown only once each of them says it's shared: one that's gone doesn't.
              select exists (select 1 from unnest(coalesce(g.hidden, '{}')) h(id)
                              where not exists (select 1 from jsonb_array_elements(private.class_grade_items(p_course_id, v_uid, v_teacher)) i(v)
                                                 where (i.v ->> 'item_id')::uuid = h.id and (i.v ->> 'released')::boolean)) as waiting) x
           where k.course_id = p_course_id and k.closed_at is not null);
end;
$$;

-- Units to fold up: every graded item in them, in every open period, counts in
-- a closed semester. {"unit id": 1}. No item is named.
create function public.closed_units(p_course_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := (select auth.uid());
  v_terms public.term_dates;
begin
  if v_uid is null or not (exists (select 1 from public.courses co where co.id = p_course_id and co.teacher_id = v_uid)
                           or exists (select 1 from public.class_enrollments e join public.classes c on c.id = e.class_id
                                       where c.course_id = p_course_id and e.student_id = v_uid and e.status = 'active')) then
    perform private.deny();
  end if;
  v_terms := private.terms_of(p_course_id);
  if v_terms.id is null then
    return '{}'::jsonb;
  end if;
  return (select coalesce(jsonb_object_agg(x.unit_id, x.term), '{}'::jsonb)
            from (select a.unit_id, max(it.term) as term
                    from private.item_terms(p_course_id, v_terms) it
                    join public.activities a on a.id = it.activity_id
                    join public.classes c on c.id = it.class_id and c.archived_at is null
                    join public.courses co on co.id = p_course_id
                   where a.unit_id is not null and a.unit_id is distinct from co.current_unit_id
                   group by a.unit_id
                  having bool_and(private.is_closed(p_course_id, it.term))) x);
end;
$$;

-- -----------------------------------------------------------------------------
-- A closed semester stays as it is
-- -----------------------------------------------------------------------------

-- Refuses while a class these dates reach has a closed semester; one that's
-- only ready isn't any more, since other work may count.
create function private.dates_can_change(p_course_ids uuid[])
returns void
language plpgsql
set search_path = ''
as $$
begin
  if exists (select 1 from public.semester_closings k where k.course_id = any (p_course_ids) and k.closed_at is not null) then
    raise exception 'mastery_lab: reopen the closed semester before you change this' using errcode = '55000';
  end if;
  update public.semester_closings k set ready_at = null where k.course_id = any (p_course_ids) and k.ready_at is not null;
end;
$$;
create function private.courses_on_dates(p_course_id uuid)
returns uuid[]
language sql
stable
set search_path = ''
as $$
  select case when p_course_id is not null then array[p_course_id] else
    (select coalesce(array_agg(co.id), '{}') from public.courses co
      where co.school_year = private.current_school_year()
        and not exists (select 1 from public.term_dates t where t.course_id = co.id)) end;
$$;

create or replace function public.save_term_dates(p_course_id uuid, p_starts_on date, p_s1_ends_on date, p_s2_starts_on date, p_ends_on date)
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
  perform private.dates_can_change(private.courses_on_dates(p_course_id));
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

create or replace function public.clear_term_dates(p_course_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('admin');
begin
  perform private.dates_can_change(private.courses_on_dates(p_course_id));
  if p_course_id is null then
    delete from public.term_dates t where t.course_id is null and t.school_year = private.current_school_year();
  else
    delete from public.term_dates t where t.course_id = p_course_id;
  end if;
end;
$$;

create or replace function public.set_course_runs(p_course_id uuid, p_runs text)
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
  if not exists (select 1 from public.courses co where co.id = p_course_id and co.runs = p_runs) then
    perform private.dates_can_change(array[p_course_id]);
  end if;
  update public.courses co set runs = p_runs where co.id = p_course_id and co.runs <> p_runs;
end;
$$;

create or replace function public.set_item_term(p_activity_id uuid, p_term integer)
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
  -- Neither out of a closed semester nor into one.
  if exists (select 1 from public.activities a
               join public.semester_closings k on k.course_id = a.course_id and k.closed_at is not null
              where a.id = p_activity_id and a.teacher_id = v_uid
                and (k.term = p_term
                     or exists (select 1 from private.item_terms(a.course_id, private.terms_of(a.course_id)) it
                                 where it.activity_id = a.id and k.term in (it.term, it.part)))) then
    raise exception 'mastery_lab: that semester is closed, so what counts in it can''t change' using errcode = '55000';
  end if;
  update public.activities a set counts_in = p_term where a.id = p_activity_id and a.teacher_id = v_uid;
  if not found then
    perform private.deny();
  end if;
end;
$$;

create or replace function public.item_term_view(p_activity_id uuid)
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
    -- It counted in a semester that's closed.
    'closed', (select max(it.term) from private.item_terms(v_act.course_id, v_terms) it
                where it.activity_id = v_act.id and private.is_closed(v_act.course_id, it.term)),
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

revoke all on function
  private.semester_of(integer), private.class_terms(uuid, public.term_dates),
  private.item_terms(uuid, public.term_dates), private.term_ended(public.term_dates, integer), private.term_left(uuid, public.term_dates, integer),
  private.is_closed(uuid, integer), private.check_semester_grade(uuid, jsonb), private.dates_can_change(uuid[]), private.courses_on_dates(uuid),
  public.semester_state(uuid), public.mark_semester_ready(uuid, integer, jsonb), public.undo_semester_ready(uuid, integer),
  public.request_semester_update(uuid, integer, jsonb), public.admin_closing(), public.close_semester(uuid, integer),
  public.reopen_semester(uuid, integer), public.decide_semester_update(uuid, boolean), public.my_semester_grades(uuid),
  public.closed_units(uuid)
  from public, anon, authenticated, service_role;
grant execute on function
  public.semester_state(uuid), public.mark_semester_ready(uuid, integer, jsonb), public.undo_semester_ready(uuid, integer),
  public.request_semester_update(uuid, integer, jsonb), public.admin_closing(), public.close_semester(uuid, integer),
  public.reopen_semester(uuid, integer), public.decide_semester_update(uuid, boolean), public.my_semester_grades(uuid),
  public.closed_units(uuid)
  to authenticated;
