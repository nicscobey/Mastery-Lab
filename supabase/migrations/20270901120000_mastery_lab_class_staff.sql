-- Co-teachers and helpers (docs/co-teachers-design.md; Nic, 2026-12-24).
--
--   1. Who else teaches a class, in which periods and until when.
--   2. What those people can do: private.act_teacher, which every teacher
--      function asks instead of private.require_role('teacher').
--   3. What they can read: one more select policy on each table.
--   4. Who gave a score or changed a date, now that it can be someone else.
--
-- Every class still has one owner on its rows (teacher_id). Someone who
-- helps with it acts for that owner, and only for the classes and periods
-- they were given. Nobody is added by this migration, so nothing changes
-- until a teacher adds someone. The next migration (20270902120000) moves the
-- functions and views over. Undo: see that file first, then drop what this makes.

-- ---------------------------------------------------------------------------
-- 1. Who else teaches a class
-- ---------------------------------------------------------------------------

create table public.class_staff (
  id             uuid primary key default gen_random_uuid(),
  course_id      uuid not null references public.courses (id) on delete cascade,
  teacher_id     uuid not null references public.profiles (id) on delete cascade,
  -- 'main': the class was handed to them. Its first teacher is then a co-teacher.
  role           text not null check (role in ('main', 'co_teacher', 'helper')),
  -- Off: only the periods in class_staff_periods. A main teacher has them all.
  all_periods    boolean not null default true,
  -- Their last day, in the class's time zone. Null: all year.
  last_day       date,
  -- Students and observers see their name.
  show_name      boolean not null default true,
  -- This class's work to grade is on their Home.
  work_on_home   boolean not null default true,
  -- They've closed "Ms. Rivera added you".
  told_at        timestamptz,
  added_by       uuid references public.profiles (id) on delete set null,
  added_at       timestamptz not null default now(),
  -- Kept after they're gone: files they added are still used in the class.
  ended_at       timestamptz,
  constraint class_staff_main_check check (role <> 'main' or (all_periods and last_day is null))
);
create unique index class_staff_one on public.class_staff (course_id, teacher_id) where ended_at is null;
create unique index class_staff_one_main on public.class_staff (course_id) where role = 'main' and ended_at is null;
create index class_staff_teacher_idx on public.class_staff (teacher_id) where ended_at is null;
create index class_staff_added_by_idx on public.class_staff (added_by);

create table public.class_staff_periods (
  staff_id  uuid not null references public.class_staff (id) on delete cascade,
  class_id  uuid not null references public.classes (id) on delete cascade,
  primary key (staff_id, class_id)
);
create index class_staff_periods_class_idx on public.class_staff_periods (class_id);

alter table public.class_staff enable row level security;
alter table public.class_staff_periods enable row level security;
revoke all on public.class_staff, public.class_staff_periods from public, anon, authenticated;
grant select on public.class_staff, public.class_staff_periods to authenticated;

-- ---------------------------------------------------------------------------
-- 2. What they can do
-- ---------------------------------------------------------------------------

-- The classes someone helps with today: one row for each period, with
-- class_id null for a class that has no periods of theirs left.
create function private.staff_periods(p_teacher_id uuid)
returns table (staff_id uuid, course_id uuid, class_id uuid, owner_id uuid, role text, all_periods boolean)
language sql
stable
set search_path = ''
as $$
  select s.id, s.course_id, c.id, co.teacher_id, s.role, s.all_periods
    from public.class_staff s
    join public.courses co on co.id = s.course_id and co.teacher_id <> s.teacher_id
    left join public.classes c on c.course_id = s.course_id
         and (s.all_periods or exists (select 1 from public.class_staff_periods p where p.staff_id = s.id and p.class_id = c.id))
   where s.teacher_id = p_teacher_id and s.ended_at is null
     and (s.last_day is null or s.last_day >= private.star_school_day(s.course_id));
$$;

-- For policies, views and checks. Each gives '{}' to everyone who helps with
-- no class, and a query works it out once: (select private.shared_...())
-- plpgsql keeps its plan: a function that reads many tables, called for each of
-- a student's tests, asks these thousands of times.
create function private.shared_class_ids()
returns uuid[]
language plpgsql
stable security definer cost 5000
set search_path = ''
as $$
begin
  if not exists (select 1 from public.class_staff s where s.teacher_id = (select auth.uid()) and s.ended_at is null) then
    return '{}';
  end if;
  return (select coalesce(array_agg(p.class_id) filter (where p.class_id is not null), '{}') from private.staff_periods((select auth.uid())) p);
end;
$$;

create function private.shared_course_ids()
returns uuid[]
language plpgsql
stable security definer cost 5000
set search_path = ''
as $$
begin
  if not exists (select 1 from public.class_staff s where s.teacher_id = (select auth.uid()) and s.ended_at is null) then
    return '{}';
  end if;
  return (select coalesce(array_agg(distinct p.course_id), '{}') from private.staff_periods((select auth.uid())) p);
end;
$$;

-- The teachers whose classes those are.
create function private.shared_teacher_ids()
returns uuid[]
language plpgsql
stable security definer cost 5000
set search_path = ''
as $$
begin
  if not exists (select 1 from public.class_staff s where s.teacher_id = (select auth.uid()) and s.ended_at is null) then
    return '{}';
  end if;
  return (select coalesce(array_agg(distinct p.owner_id), '{}') from private.staff_periods((select auth.uid())) p);
end;
$$;

-- Everyone who is or was in those periods.
create function private.shared_student_ids()
returns uuid[]
language plpgsql
stable security definer cost 10000
set search_path = ''
as $$
begin
  if not exists (select 1 from public.class_staff s where s.teacher_id = (select auth.uid()) and s.ended_at is null) then
    return '{}';
  end if;
  return (select coalesce(array_agg(distinct e.student_id), '{}')
      from private.staff_periods((select auth.uid())) p
      join public.class_enrollments e on e.class_id = p.class_id);
end;
$$;

-- The caller's own period, or one they help with.
create function private.may_see_class(p_class_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from public.classes c where c.id = p_class_id and c.teacher_id = (select auth.uid()))
      or p_class_id = any (private.shared_class_ids());
$$;

-- A student of the class the caller may see: any for its owner.
create function private.may_see_student(p_course_id uuid, p_student_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from public.courses co where co.id = p_course_id and co.teacher_id = (select auth.uid()))
      or exists (select 1 from public.class_enrollments e join public.classes c on c.id = e.class_id
                  where c.course_id = p_course_id and e.student_id = p_student_id and c.id = any (private.shared_class_ids()));
$$;

-- What each id belongs to: its owner, its class (course_id) and, when it
-- belongs to one period, that period (class_id). own is false for a skill
-- shared into the class from another one. A row with no course_id belongs to
-- no class, so someone who helps can't use it. Every table with an id of its
-- own is here, or named in supabase/tests/co-teachers.test.mjs with the reason
-- it isn't.
create view private.refs as
  select 'course' as kind, co.id, co.teacher_id, co.id as course_id, null::uuid as class_id, true as own from public.courses co
  union all select 'class', c.id, c.teacher_id, c.course_id, c.id, true from public.classes c
  union all select 'unit', u.id, u.teacher_id, u.course_id, null, true from public.units u
  union all select 'activity', a.id, a.teacher_id, a.course_id, null, true from public.activities a
  union all select 'review', r.id, r.teacher_id, a.course_id, null, true from public.reviews r left join public.activities a on a.review_id = r.id
  union all select 'test', t.id, t.teacher_id, a.course_id, null, true from public.assessments t left join public.activities a on a.assessment_id = t.id
  union all select 'video', v.id, v.teacher_id, a.course_id, null, true from public.videos v left join public.activities a on a.video_id = v.id
  union all select 'hand_in', h.id, h.teacher_id, a.course_id, null, true from public.hand_ins h left join public.activities a on a.hand_in_id = h.id
  union all select 'resource', r.id, r.teacher_id, a.course_id, null, true from public.resources r left join public.activities a on a.resource_id = r.id
  union all select 'note', n.id, n.teacher_id, a.course_id, null, true from public.unit_notes n left join public.activities a on a.note_id = n.id
  union all select 'date', d.id, d.teacher_id, u.course_id, null, true from public.course_dates d join public.units u on u.id = d.unit_id
  union all select 'category', g.id, g.teacher_id, g.course_id, null, true from public.gradebook_categories g
  union all select 'stars', x.id, x.teacher_id, x.course_id, null, true from public.star_extra_credit x
  union all select 'rubric', r.id, r.teacher_id, r.course_id, null, true from public.rubrics r
  union all select 'syllabus', s.id, s.teacher_id, s.course_id, null, true from public.course_syllabi s
  union all select 'import', i.id, i.teacher_id, i.course_id, null, true from public.course_imports i
  union all select 'import_item', x.id, x.teacher_id, i.course_id, null, true from public.course_import_items x join public.course_imports i on i.id = x.import_id
  union all select 'contact', t.id, t.teacher_id, t.course_id, null, true from public.teacher_contacts t
  union all select 'group_set', s.id, s.teacher_id, s.course_id, null, true from public.student_group_sets s
  union all select 'group', g.id, c.teacher_id, c.course_id, c.id, true from public.student_groups g join public.classes c on c.id = g.class_id
  -- Skills and their questions, in the class they're from and the ones they're shared into.
  union all select 'skill', o.id, o.teacher_id, o.course_id, null, true from public.learning_objectives o
  union all select 'skill', x.objective_id, x.teacher_id, x.course_id, null, false from public.course_shared_skills x
  union all select 'question', q.id, q.teacher_id, o.course_id, null, true from public.questions q join public.learning_objectives o on o.id = q.objective_id
  union all select 'question', q.id, q.teacher_id, x.course_id, null, false from public.questions q join public.course_shared_skills x on x.objective_id = q.objective_id
  union all select 'choice', ch.id, q.teacher_id, o.course_id, null, true
              from public.question_choices ch join public.questions q on q.id = ch.question_id join public.learning_objectives o on o.id = q.objective_id
  union all select 'choice', ch.id, q.teacher_id, x.course_id, null, false
              from public.question_choices ch join public.questions q on q.id = ch.question_id join public.course_shared_skills x on x.objective_id = q.objective_id
  union all select 'passage', p.id, p.teacher_id, o.course_id, null, true from public.question_passages p join public.learning_objectives o on o.id = p.objective_id
  union all select 'passage', p.id, p.teacher_id, x.course_id, null, false from public.question_passages p join public.course_shared_skills x on x.objective_id = p.objective_id
  union all select 'test_item', i.id, i.teacher_id, a.course_id, null, true from public.assessment_items i left join public.activities a on a.assessment_id = i.assessment_id
  union all select 'print_set', s.id, s.teacher_id, a.course_id, null, true from public.print_sets s left join public.activities a on a.assessment_id = s.assessment_id
  union all select 'video_question', q.id, q.teacher_id, a.course_id, null, true from public.video_questions q left join public.activities a on a.video_id = q.video_id
  union all select 'video_choice', ch.id, q.teacher_id, a.course_id, null, true
              from public.video_question_choices ch join public.video_questions q on q.id = ch.question_id left join public.activities a on a.video_id = q.video_id
  -- Assigned to a period, and what its students did.
  union all select 'practice_period', x.id, c.teacher_id, c.course_id, c.id, true from public.assignments x join public.classes c on c.id = x.class_id
  union all select 'test_period', x.id, c.teacher_id, c.course_id, c.id, true from public.assessment_assignments x join public.classes c on c.id = x.class_id
  union all select 'lab_period', x.id, c.teacher_id, c.course_id, c.id, true from public.lab_assignments x join public.classes c on c.id = x.class_id
  union all select 'video_period', x.id, c.teacher_id, c.course_id, c.id, true from public.video_assignments x join public.classes c on c.id = x.class_id
  union all select 'hand_in_period', x.id, c.teacher_id, c.course_id, c.id, true from public.hand_in_assignments x join public.classes c on c.id = x.class_id
  union all select 'test_attempt', x.id, c.teacher_id, c.course_id, c.id, true from public.assessment_attempts x join public.classes c on c.id = x.class_id
  union all select 'answer_page', g.id, c.teacher_id, c.course_id, c.id, true
              from public.assessment_answer_pages g join public.assessment_attempts x on x.id = g.attempt_id join public.classes c on c.id = x.class_id
  union all select 'practice_attempt', x.id, c.teacher_id, c.course_id, c.id, true from public.practice_attempts x join public.classes c on c.id = x.class_id
  union all select 'practice_card', i.id, c.teacher_id, c.course_id, c.id, true
              from public.attempt_items i join public.assignments x on x.id = i.assignment_id join public.classes c on c.id = x.class_id
  union all select 'missed_card', x.id, c.teacher_id, c.course_id, c.id, true from public.missed_practice_cards x join public.classes c on c.id = x.class_id
  union all select 'lab_attempt', x.id, c.teacher_id, c.course_id, c.id, true from public.lab_attempts x join public.classes c on c.id = x.class_id
  union all select 'version', x.id, c.teacher_id, c.course_id, c.id, true from public.hand_in_versions x join public.classes c on c.id = x.class_id
  union all select 'mark', x.id, c.teacher_id, c.course_id, c.id, true from public.hand_in_marks x join public.classes c on c.id = x.class_id
  union all select 'page', x.id, c.teacher_id, c.course_id, c.id, true from public.hand_in_pages x join public.classes c on c.id = x.class_id
  union all select 'post', x.post_id, c.teacher_id, c.course_id, c.id, true from public.class_post_periods x join public.classes c on c.id = x.class_id;
revoke all on private.refs from public, anon, authenticated, service_role;

-- True for something in a class the caller helps with: one of their periods',
-- or the class's own.
create function private.shares(p_kind text, p_id uuid)
returns boolean
language plpgsql
stable security definer cost 5000
set search_path = ''
as $$
declare
  v_courses uuid[] := private.shared_course_ids();
begin
  if cardinality(v_courses) = 0 then
    return false;
  end if;
  return exists (select 1 from private.refs r
                  where r.kind = p_kind and r.id = p_id and r.course_id = any (v_courses)
                    and (r.class_id is null or r.class_id = any (private.shared_class_ids())));
end;
$$;

-- Every id in what a function was given: '["uuid", {"student_id": "uuid"}]'.
create function private.ids_in(p_refs jsonb)
returns uuid[]
language sql
immutable
set search_path = ''
as $$
  select coalesce(array_agg(distinct (x #>> '{}')::uuid), '{}')
    from jsonb_path_query(p_refs, 'strict $.** ? (@.type() == "string")') x
   where x #>> '{}' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
$$;

-- Who the caller acts for, given every id a function was called with:
--   the class's owner, when they help with the class and may do this;
--   otherwise the caller, as before.
-- A teacher function goes on to check that each thing is the owner's, as it
-- always has, so anything not allowed here is "not found or not permitted".
--
-- p_level: 'see' and 'grade' for everyone who helps; 'edit' for co-teachers;
-- 'skill' for a co-teacher changing a skill or question itself, only in the
-- class it's from; 'all' for a co-teacher with every period.
--
-- EVERY id is checked. One in another class, another period or another
-- teacher's hands, and the caller is only themselves.
create function private.act_teacher(p_level text, p_refs jsonb)
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_role('teacher');
  v_owner  uuid;
  v_owners integer;
  v_ids    uuid[];
begin
  if p_level is null or p_level not in ('see', 'grade', 'edit', 'skill', 'all') then
    raise exception 'mastery_lab: unknown level %', p_level using errcode = '22023';
  end if;
  if not exists (select 1 from public.class_staff s where s.teacher_id = v_uid and s.ended_at is null) then
    return v_uid;
  end if;
  v_ids := private.ids_in(p_refs);
  select count(distinct r.teacher_id), (array_agg(r.teacher_id))[1] into v_owners, v_owner
    from private.refs r where r.id = any (v_ids);
  -- Only a student: the one teacher they share, unless the student is the caller's own too.
  if v_owners = 0 and not exists (select 1 from public.class_enrollments e join public.classes c on c.id = e.class_id
                                   where e.student_id = any (v_ids) and c.teacher_id = v_uid) then
    select count(distinct p.owner_id), (array_agg(p.owner_id))[1] into v_owners, v_owner
      from private.staff_periods(v_uid) p join public.class_enrollments e on e.class_id = p.class_id where e.student_id = any (v_ids);
  end if;
  if v_owners <> 1 or v_owner = v_uid then
    return v_uid;
  end if;

  if exists (
       with mine as (
         select p.course_id, p.class_id, p.all_periods from private.staff_periods(v_uid) p
          where p.owner_id = v_owner
            and (p_level in ('see', 'grade') or p.role in ('main', 'co_teacher'))
            and (p_level <> 'all' or p.all_periods)
       ), found as (
         select r.kind, r.id,
                exists (select 1 from mine m where m.course_id = r.course_id and (r.class_id is null or m.class_id = r.class_id))
                  and (r.own or p_level <> 'skill') as ok
           from private.refs r where r.id = any (v_ids)
       )
       -- News that also goes to a period they don't have isn't theirs to change.
       select 1 from found f group by f.kind, f.id having not case when f.kind = 'post' and p_level <> 'see' then bool_and(f.ok) else bool_or(f.ok) end)
     or exists (
       -- A student is one of their periods'.
       select 1 from public.profiles pr
        where pr.id = any (v_ids) and pr.id <> v_owner
          and not exists (select 1 from public.class_enrollments e join private.staff_periods(v_uid) p on p.class_id = e.class_id
                           where e.student_id = pr.id and p.owner_id = v_owner)) then
    return v_uid;
  end if;
  return v_owner;
end;
$$;

-- The class's main teacher: whoever it was handed to, or the one who made it.
create function private.main_teacher(p_course_id uuid)
returns uuid
language sql
stable
set search_path = ''
as $$
  select coalesce((select s.teacher_id from public.class_staff s where s.course_id = p_course_id and s.role = 'main' and s.ended_at is null),
                  (select co.teacher_id from public.courses co where co.id = p_course_id));
$$;

-- For what only the main teacher does. Returns the owner on the class's rows.
create function private.act_main_teacher(p_course_id uuid)
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  if private.main_teacher(p_course_id) is distinct from v_uid then
    perform private.deny();
  end if;
  return (select co.teacher_id from public.courses co where co.id = p_course_id);
end;
$$;

create or replace function private.require_course_teacher(p_course_id uuid)
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  v_uid uuid := private.act_teacher('see', jsonb_build_array(p_course_id));
begin
  if not exists (select 1 from public.courses co where co.id = p_course_id and co.teacher_id = v_uid) then
    perform private.deny();
  end if;
  return v_uid;
end;
$$;

-- The same for one student, or for a change to the whole class.
create function private.require_course_teacher(p_course_id uuid, p_level text, p_student_id uuid default null)
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  v_uid uuid := private.act_teacher(p_level, jsonb_build_array(p_course_id, p_student_id));
begin
  if not exists (select 1 from public.courses co where co.id = p_course_id and co.teacher_id = v_uid) then
    perform private.deny();
  end if;
  return v_uid;
end;
$$;

-- Files a co-teacher adds are their own, and the class's pages may use them.
create function private.works_with(p_owner_id uuid, p_other_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_owner_id = p_other_id
      or exists (select 1 from public.class_staff s join public.courses co on co.id = s.course_id
                  where s.teacher_id = p_other_id and co.teacher_id = p_owner_id);
$$;

-- ---------------------------------------------------------------------------
-- 3. What they can read
-- ---------------------------------------------------------------------------

-- Each table keeps the policy it has. This adds a second one beside it, for
-- people who help with the class. Ids are worked out once for a query, and
-- are '{}' for everyone else.
do $$
declare
  k constant text := 'any ((select private.shared_course_ids())::uuid[])';
  c constant text := 'any ((select private.shared_class_ids())::uuid[])';
  t constant text := 'any ((select private.shared_teacher_ids())::uuid[])';
  s constant text := 'any ((select private.shared_student_ids())::uuid[])';
  -- table => condition. "@period": its class_id is one of theirs. "@class": its course_id is.
  v_rules jsonb := jsonb_build_object(
    'courses', 'id = ' || k,
    'classes', 'id = ' || c,
    'activities', '@class', 'units', '@class', 'course_defaults', '@class', 'course_late_policy', '@class', 'course_late_policy_applies', '@class',
    'course_shared_skills', '@class', 'course_syllabi', '@class', 'course_weight_drafts', '@class', 'gradebook_categories', '@class',
    'rubrics', '@class', 'student_group_sets', '@class', 'work_recipients', '@period',
    'student_keep_apart', 'course_id = ' || k || ' and student_a = ' || s || ' and student_b = ' || s,
    'student_past_partners', 'student_a = ' || s || ' and student_b = ' || s || ' and exists (select 1 from public.student_group_sets x where x.id = set_id and x.course_id = ' || k || ')',
    'star_extra_credit', '@class', 'semester_closings', '@class', 'semester_items', '@class',
    'assessment_assignments', '@period', 'assessment_attempts', '@period', 'assessment_student_settings', '@period', 'assignments', '@period',
    'class_post_periods', '@period', 'course_date_periods', '@period', 'hand_in_assignments', '@period', 'lab_assignments', '@period',
    'missed_practice_cards', '@period', 'missed_practice_skills', '@period', 'test_students', '@period', 'video_assignments', '@period',
    'semester_grades', 'course_id = ' || k || ' and student_id = ' || s,
    'semester_grade_requests', 'course_id = ' || k || ' and student_id = ' || s,
    'student_accommodations', 'course_id = ' || k || ' and student_id = ' || s,
    'profiles', 'id = ' || s || ' or id = ' || t) || jsonb_build_object(
    -- One item of a class.
    'reviews', '@item review_id', 'assessments', '@item assessment_id', 'videos', '@item video_id', 'hand_ins', '@item hand_in_id',
    'resources', '@item resource_id', 'unit_notes', '@item note_id',
    'review_objectives', '@of review_id', 'assessment_items', '@of assessment_id', 'assessment_question_holds', '@of assessment_id',
    'assessment_access_codes', '@of assessment_id', 'print_sets', '@of assessment_id', 'video_questions', '@of video_id',
    'hand_in_rubrics', '@of hand_in_id', 'resource_links', '@of resource_id',
    -- Work of one student on one item.
    'excused_work', '@score', 'grade_marks', '@score', 'grade_log', '@score', 'score_changes', '@score',
    'learning_objectives', 'kind = ''skill'' and teacher_id = ' || t || ' and private.shares(''skill'', id)',
    'questions', 'teacher_id = ' || t || ' and private.shares(''skill'', objective_id)',
    'class_posts', 'teacher_id = ' || t || ' and private.shares(''post'', id)',
    'course_dates', 'teacher_id = ' || t || ' and exists (select 1 from public.units u where u.id = unit_id and u.course_id = ' || k || ')',
    'lab_deadline_changes', 'exists (select 1 from public.lab_assignments x where x.id = lab_assignment_id and x.class_id = ' || c || ')',
    'assessment_assignment_changes', 'exists (select 1 from public.assessment_assignments x where x.id = assignment_id and x.class_id = ' || c || ')',
    'print_versions', 'exists (select 1 from public.print_sets x where x.id = set_id and x.teacher_id = ' || t || ')',
    'grade_override_internal_notes', 'exists (select 1 from public.grade_overrides g join public.assignments x on x.id = g.assignment_id where g.id = override_id and x.class_id = ' || c || ')',
    'attention_dismissals', 'teacher_id = ' || t || ' and student_id = ' || s || ' and (class_id is null or class_id = ' || c || ')',
    'watch_dismissals', 'teacher_id = ' || t || ' and student_id = ' || s,
    'late_waivers', 'teacher_id = ' || t || ' and student_id = ' || s);
  v_table text;
  v_rule  text;
begin
  foreach v_table in array array['assessment_answer_grades', 'assessment_answer_pages', 'assessment_score_overrides', 'assessment_attempt_scores'] loop
    v_rules := v_rules || jsonb_build_object(v_table,
      'exists (select 1 from public.assessment_attempts x where x.id = attempt_id and x.class_id = ' || c || ')');
  end loop;
  foreach v_table in array array['assignment_result_discrepancies', 'result_discrepancy_reviews', 'carried_progress', 'carried_progress_steps', 'grade_overrides',
                                 'mastery_snapshots', 'objective_mastery', 'question_responses', 'attempt_items'] loop
    v_rules := v_rules || jsonb_build_object(v_table,
      'exists (select 1 from public.assignments x where x.id = assignment_id and x.class_id = ' || c || ')');
  end loop;
  foreach v_table in array array['question_accepted_answers', 'question_answer_keys', 'question_blank_keys', 'question_choice_keys', 'question_choices',
                                 'question_number_keys', 'question_number_rules', 'question_specs'] loop
    v_rules := v_rules || jsonb_build_object(v_table,
      'exists (select 1 from public.questions x where x.id = question_id and x.teacher_id = ' || t || ')');
  end loop;
  foreach v_table in array array['video_question_choices', 'video_question_keys', 'video_question_number_keys'] loop
    v_rules := v_rules || jsonb_build_object(v_table,
      'exists (select 1 from public.video_questions x where x.id = question_id and x.teacher_id = ' || t || ')');
  end loop;

  for v_table, v_rule in select * from jsonb_each_text(v_rules) loop
    v_rule := case
      when v_rule = '@class' then 'course_id = ' || k
      when v_rule = '@period' then 'class_id = ' || c
      when v_rule = '@score' then 'student_id = ' || s || ' and exists (select 1 from public.activities x where x.id = activity_id and x.course_id = ' || k || ')'
      when v_rule like '@item %' then format('teacher_id = %s and exists (select 1 from public.activities x where x.%I = %I.id and x.course_id = %s)', t, substr(v_rule, 7), v_table, k)
      when v_rule like '@of %' then format('teacher_id = %s and exists (select 1 from public.activities x where x.%I = %I.%I and x.course_id = %s)', t, substr(v_rule, 5), v_table, substr(v_rule, 5), k)
      else v_rule end;
    execute format('create policy %I on public.%I for select to authenticated using (%s)', v_table || '_shared', v_table, v_rule);
  end loop;
end;
$$;

-- The class's teachers, for the people who teach it.
create policy class_staff_select on public.class_staff for select to authenticated
  using (teacher_id = (select auth.uid())
         or course_id = any ((select private.shared_course_ids())::uuid[])
         or exists (select 1 from public.courses co where co.id = course_id and co.teacher_id = (select auth.uid())));
create policy class_staff_periods_select on public.class_staff_periods for select to authenticated
  using (exists (select 1 from public.class_staff s where s.id = staff_id));

-- ---------------------------------------------------------------------------
-- 4. Who did it
-- ---------------------------------------------------------------------------

-- teacher_id, changed_by and created_by stay the class's owner, which older
-- checks need. done_by is the person signed in. Null: before this, the owner.
create function private.tg_done_by()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' or to_jsonb(new) - 'done_by' is distinct from to_jsonb(old) - 'done_by' then
    new.done_by := coalesce((select auth.uid()), new.done_by);
  end if;
  return new;
end;
$$;

do $$
declare
  v_table text;
begin
  foreach v_table in array array['hand_in_grades', 'assessment_answer_grades', 'assessment_score_overrides', 'grade_overrides',
                                 'assessment_assignment_changes', 'assignment_deadline_changes'] loop
    execute format('alter table public.%I add column done_by uuid references public.profiles (id) on delete set null', v_table);
    execute format('create index %I on public.%I (done_by) where done_by is not null', v_table || '_done_by_idx', v_table);
    execute format('create trigger %I before insert or update on public.%I for each row execute function private.tg_done_by()', v_table || '_done_by', v_table);
  end loop;
end;
$$;

-- A line in a score's history carries whoever made the change, so the owner
-- reads it by the class it's in.
create policy grade_log_owner on public.grade_log for select to authenticated
  using (exists (select 1 from public.activities x where x.id = activity_id and x.teacher_id = (select auth.uid())));

revoke all on function
  private.staff_periods(uuid), private.shared_class_ids(), private.shared_course_ids(), private.shared_teacher_ids(), private.shared_student_ids(),
  private.may_see_class(uuid), private.may_see_student(uuid, uuid), private.shares(text, uuid), private.ids_in(jsonb), private.act_teacher(text, jsonb),
  private.main_teacher(uuid), private.act_main_teacher(uuid), private.require_course_teacher(uuid, text, uuid), private.works_with(uuid, uuid), private.tg_done_by()
from public, anon, authenticated, service_role;
grant execute on function
  private.shared_class_ids(), private.shared_course_ids(), private.shared_teacher_ids(), private.shared_student_ids(), private.shares(text, uuid)
to authenticated;
