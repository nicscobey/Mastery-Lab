-- =============================================================================
-- STEMwise: the Grades page for students and observers (docs/grades-page-design.md).
--
--   courses.show_score_comparison     the teacher's switch: how the class did on a score (on)
--   grade_page_views                  when each person last looked, and whether they hide comparisons
--
--   public.my_grades_page             my_class_grade as it is, plus closed semesters, when things were
--                                     handed in and scored, and the work still to come
--   public.my_score_comparison        five numbers for the class on one item, never whose they are
--   public.mark_grades_seen           for the "New" tag
--   public.set_hide_comparisons       one person's own choice
--   public.set_score_comparison       the teacher's switch
--   public.observer_grades_page       a linked observer's: exactly what the student gets
--   public.observer_score_comparison  the same
--   public.observer_class_grades      the same for each of the student's classes
--
-- An observer's functions check the link, then ask the student's own function
-- as that student, so nothing can show to an observer that the student can't
-- see yet. A comparison needs 10 students' shared scores, never counts the
-- Test student, and shows only to someone whose own score is shared.
--
-- No score or grade changes. Can (and must) go live before the code.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. What's stored
-- -----------------------------------------------------------------------------

alter table public.courses add column show_score_comparison boolean not null default true;
comment on column public.courses.show_score_comparison is
  'Students and their observers see how the class did on each score (needs 10 scores).';

-- Named for the person, not "student_id": an observer has a row too.
create table public.grade_page_views (
  user_id           uuid primary key references public.profiles (id) on delete cascade,
  hide_comparisons  boolean not null default false,
  -- When they last looked at each class's grades: {"<course id>": "<time>"}.
  seen              jsonb not null default '{}'::jsonb check (jsonb_typeof(seen) = 'object')
);
alter table public.grade_page_views enable row level security;
create policy grade_page_views_select on public.grade_page_views
  for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.grade_page_views from public, anon, authenticated, service_role;
grant select on public.grade_page_views to authenticated;

create function public.set_hide_comparisons(p_hide boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
begin
  if p_hide is null then
    raise exception 'mastery_lab: say whether to hide them' using errcode = '22023';
  end if;
  insert into public.grade_page_views (user_id, hide_comparisons) values (v_uid, p_hide)
  on conflict (user_id) do update set hide_comparisons = excluded.hide_comparisons;
end;
$$;

create function public.mark_grades_seen(p_course_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
begin
  if cardinality(private.student_periods(p_course_id, v_uid)) = 0 then
    perform private.deny();
  end if;
  insert into public.grade_page_views (user_id, seen) values (v_uid, jsonb_build_object(p_course_id, now()))
  on conflict (user_id) do update set seen = public.grade_page_views.seen || excluded.seen;
end;
$$;

create function public.set_score_comparison(p_course_id uuid, p_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_course_teacher(p_course_id);
  if p_on is null then
    raise exception 'mastery_lab: pick on or off' using errcode = '22023';
  end if;
  update public.courses co set show_score_comparison = p_on where co.id = p_course_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- 2. When things happened, and what's still to come
-- -----------------------------------------------------------------------------

-- For each graded item in p_items (as my_class_grade gives them): when it was
-- handed in or finished, when its score came in, whether it can still be
-- handed in and the most that would earn. Nothing says that a score not
-- shared yet exists.
create function private.grade_item_times(p_course_id uuid, p_student_id uuid, p_items jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_policy jsonb := private.late_policy(p_course_id);
begin
  return (
    with i as (
      select (x ->> 'item_id')::uuid as id, (x ->> 'activity_id')::uuid as activity_id, x ->> 'kind' as kind,
             x ->> 'status' as status, (x ->> 'due_at')::timestamptz as due_at, (x -> 'released') = 'true'::jsonb as released
        from jsonb_array_elements(p_items) x
       where (x -> 'graded') = 'true'::jsonb
    ), t as (
      -- `counted`: when the score came in. Null: at its due date.
      select i.id, x.handed, x.counted, x.closes, x.skills, x.done
        from i cross join lateral (
          select case when ap.best_pct_before_due >= 100 then ap.best_achieved_at
                      when ap.current_pct >= 100 then ap.last_activity_at end as handed,
                 case when ap.best_pct_before_due >= 100 then ap.best_achieved_at
                      when ap.last_activity_at > i.due_at then ap.last_activity_at end as counted,
                 private.practice_lock_at(i.id, p_student_id) as closes,
                 (select count(*) from public.assignment_objectives ao where ao.assignment_id = i.id)::int as skills,
                 (select count(*) from public.objective_mastery om
                    join public.assignment_objectives ao on ao.assignment_id = om.assignment_id and ao.objective_id = om.objective_id
                   where om.assignment_id = i.id and om.student_id = p_student_id and om.is_mastered)::int as done
            from (select 1) o
            left join public.assignment_progress ap on ap.assignment_id = i.id and ap.student_id = p_student_id) x
       where i.kind = 'practice'
      union all
      select i.id, x.handed, greatest(x.handed, x.scored), null, null, null
        from i cross join lateral (
          select max(lt.ended_at) as handed, max(s.scored_at) as scored
            from public.lab_attempts lt left join public.lab_attempt_scores s on s.attempt_id = lt.id
           where lt.assignment_id = i.id and lt.student_id = p_student_id and lt.status = 'handed_in') x
       where i.kind = 'lab'
      union all
      select i.id, x.handed,
             case when i.released then greatest(x.handed, aa.results_released_at, x.graded,
                    case when aa.results_release = 'after_close'
                         then least(now(), greatest(private.test_results_close(aa.id), private.test_student_results_close(aa.id, p_student_id))) end) end,
             private.test_student_close_at(aa.id, p_student_id), null, null
        from i
        join public.assessment_assignments aa on aa.id = i.id
        cross join lateral (
          select max(at.submitted_at) as handed,
                 greatest(max((select max(g.graded_at) from public.assessment_answer_grades g where g.attempt_id = at.id)),
                          max((select max(o.created_at) from public.assessment_score_overrides o where o.attempt_id = at.id))) as graded
            from public.assessment_attempts at
           where at.assignment_id = aa.id and at.student_id = p_student_id and at.status <> 'in_progress' and not at.practice) x
       where i.kind = 'test'
      union all
      select i.id, s.finished_at, coalesce(s.finished_at, case when s.last_answer_at > i.due_at then s.last_answer_at end), null, null, null
        from i cross join lateral private.video_scores(i.id, p_student_id, null) s
       where i.kind = 'video'
      union all
      select i.id, v.handed,
             case when i.released then greatest(g.handed_in_at, g.graded_at, ha.results_released_at,
                    case when private.hand_in_release_of(ha.hand_in_id) = 'after_close'
                         then least(now(), coalesce(private.hand_in_close_at(ha.id, p_student_id), i.due_at)) end) end,
             private.hand_in_close_at(ha.id, p_student_id), null, null
        from i
        join public.hand_in_assignments ha on ha.id = i.id
        cross join lateral (select max(hv.handed_in_at) as handed from public.hand_in_versions hv
                             where hv.assignment_id = ha.id and hv.student_id = p_student_id) v
        left join lateral (select hv.handed_in_at, hg.graded_at from public.hand_in_versions hv
                             join public.hand_in_grades hg on hg.version_id = hv.id and hg.total is not null
                            where hv.assignment_id = ha.id and hv.student_id = p_student_id
                            order by hv.version desc limit 1) g on true
       where i.kind = 'handin'
    )
    select coalesce(jsonb_object_agg(i.id, jsonb_build_object(
             'handed_at', t.handed,
             'counted_at', case when i.released then coalesce(t.counted, i.due_at) end,
             -- When the teacher last changed the score or its status.
             'changed_at', case when i.released then greatest(
                (select max(sc.changed_at) from public.score_changes sc where sc.activity_id = i.activity_id and sc.student_id = p_student_id),
                (select gm.changed_at from public.grade_marks gm
                  where gm.activity_id = i.activity_id and gm.student_id = p_student_id and gm.mark is not null)) end,
             'can_hand_in', late.open,
             -- Null: without a late policy, the teacher decides what late work earns (a hand-in keeps its score).
             'most', case when not late.open then null
                          when v_policy is null then case when i.kind = 'handin' then 100 end
                          when private.late_waived(case i.kind when 'test' then 'assessment' else i.kind end, i.id, p_student_id) then 100
                          else private.late_score(v_policy, 100, private.late_points(v_policy,
                                 case when i.kind = 'test' then coalesce(private.test_student_due_at(i.id, p_student_id), i.due_at) else i.due_at end, now())) end,
             'skills', t.skills, 'skills_done', t.done)), '{}'::jsonb)
      from i
      left join t on t.id = i.id
      cross join lateral (
        select i.status = 'missing' and (t.closes is null or now() < t.closes) and not private.is_late_closed(i.id) as open) late);
end;
$$;

-- Tests and labs that haven't opened but are already on the student's Overview
-- (key dates): the same rule, a shown unit. Rows like my_class_grade's.
create function private.grades_to_come(p_course_id uuid, p_student_id uuid)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_periods uuid[] := private.student_periods(p_course_id, p_student_id);
  v_terms   public.term_dates := private.terms_of(p_course_id);
begin
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
             'kind', x.kind, 'item_id', x.id, 'activity_id', act.id, 'class_id', x.class_id, 'category_id', act.category_id,
             'title', x.title, 'test_kind', x.test_kind, 'lab_id', act.lab_id, 'graded', true, 'points', private.item_points(act.id),
             'opens_at', x.opens_at, 'due_at', x.due_at, 'status', 'not_started', 'released', true,
             'term', it.term, 'part', it.part) order by x.opens_at, x.id), '[]'::jsonb)
      from (
        select 'test' as kind, aa.id, act.id as activity_id, aa.class_id, t.title, t.kind::text as test_kind,
               private.test_student_opens_at(aa.id, p_student_id) as opens_at,
               nullif(private.test_student_close_at(aa.id, p_student_id), 'infinity'::timestamptz) as due_at
          from public.assessment_assignments aa
          join public.assessments t on t.id = aa.assessment_id and t.archived_at is null and t.status = 'published'
          join public.activities act on act.assessment_id = aa.assessment_id and act.course_id = p_course_id
         where aa.class_id = any (v_periods) and aa.archived_at is null and aa.graded
           and private.unit_shown(act.unit_id) and not private.is_excused('test', aa.id, p_student_id)
        union all
        select 'lab', la.id, la.activity_id, la.class_id, null, null, la.opens_at, greatest(la.due_at, coalesce(sd.due_at, la.due_at))
          from public.lab_assignments la
          join public.activities act on act.id = la.activity_id and act.archived_at is null
          left join public.lab_student_deadlines sd on sd.lab_assignment_id = la.id and sd.student_id = p_student_id
         where la.class_id = any (v_periods) and la.archived_at is null and la.graded
           and private.unit_shown(act.unit_id) and not private.is_excused('lab', la.id, p_student_id)) x
      join public.activities act on act.id = x.activity_id
      left join (select t.item_id, t.term, t.part from private.item_terms(p_course_id, v_terms) t where v_terms.id is not null) it on it.item_id = x.id
     where x.opens_at > now());
end;
$$;

create function public.my_grades_page(p_course_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('student');
  v      jsonb := public.my_class_grade(p_course_id);
  v_come jsonb := '[]'::jsonb;
begin
  -- An earlier year shows no grades.
  if (v -> 'current_year') = 'true'::jsonb then
    select coalesce(jsonb_agg(c), '[]'::jsonb) into v_come
      from jsonb_array_elements(private.grades_to_come(p_course_id, v_uid)) c
     where not exists (select 1 from jsonb_array_elements(v -> 'items') i where i ->> 'activity_id' = c ->> 'activity_id');
  end if;
  return v || jsonb_build_object(
    'closed', case when jsonb_typeof(v -> 'terms') = 'object' then public.my_semester_grades(p_course_id) else '[]'::jsonb end,
    'times', private.grade_item_times(p_course_id, v_uid, v -> 'items'),
    'to_come', v_come,
    'comparisons', (select co.show_score_comparison from public.courses co where co.id = p_course_id),
    'teacher', (select p.display_name from public.courses co join public.profiles p on p.id = co.teacher_id where co.id = p_course_id),
    'hide_comparisons', coalesce((select g.hide_comparisons from public.grade_page_views g where g.user_id = v_uid), false),
    'seen_at', (select g.seen -> p_course_id::text from public.grade_page_views g where g.user_id = v_uid));
end;
$$;

-- -----------------------------------------------------------------------------
-- 3. How the class did on one score
-- -----------------------------------------------------------------------------

-- What a real or typed score counts as, exactly as itemGrade in
-- lib/class-grade.ts (supabase/tests/fixtures/score-cases.json checks both).
-- Null: no score of their own (missing, waiting, filled in, excused).
create function private.score_that_counts(
  p_status text, p_grade numeric, p_score numeric, p_late_deduction numeric, p_policy_on boolean,
  p_filled numeric, p_curve numeric, p_curve_over boolean, p_set numeric, p_mark text, p_mark_percent numeric, p_mark_over boolean)
returns numeric
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_empty boolean := p_status in ('missing', 'not_started', 'in_progress', 'score_pending', 'late_score_pending');
  v_mark  text := case when coalesce(p_mark_over, false) or v_empty then p_mark end;
  v_off   numeric := case when v_mark = 'late' then coalesce(p_mark_percent, 0) else 0 end;
  v_whole numeric := case when p_status = 'late' or coalesce(p_late_deduction, 0) > 0 then p_score end;
  v_real  numeric;
begin
  if p_status = 'excused' or p_status = 'score_hidden' or (v_empty and p_set is null) then
    return null;
  end if;
  if p_set is not null then
    v_real := case when v_off > 0 then round(greatest(0, p_set - v_off), 2) else p_set end;
    if v_empty then
      return v_real;
    end if;
  else
    v_real := case when p_status in ('graded', 'late') then coalesce(p_grade, 0)
                   when p_status in ('submitted', 'handed_in') then coalesce(case when p_status = 'submitted' then p_grade end, p_score)
                   when p_status = 'complete' then coalesce(p_grade, 100)
                   when p_status = 'proficient' then 100 end;
    if p_filled is not null and p_status = 'late' and not coalesce(p_policy_on, false) and p_score is not null then
      v_real := greatest(coalesce(v_real, 0), p_score);
    end if;
    if v_real is not null and v_mark in ('late', 'none') then
      v_real := greatest(v_real, coalesce(v_whole, 0));
      if v_off > 0 then
        v_real := round(greatest(0, v_real - v_off), 2);
      end if;
    end if;
  end if;
  if v_real is null or p_curve is null then
    return v_real;
  end if;
  return round(case when coalesce(p_curve_over, false) then v_real + p_curve
                    else greatest(v_real, least(100, v_real + p_curve)) end, 2);
end;
$$;

-- {"state": "off" | "none" | "few" | "shown", "low", "q1", "middle", "q3", "high", "count"}.
-- "none": the caller has no shared score of their own on it.
create function public.my_score_comparison(p_course_id uuid, p_activity_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := private.require_role('student');
  v_course  public.courses;
  v_kind    text;
  v_claims  text := coalesce(current_setting('request.jwt.claims', true), '');
  v_sub     text := coalesce(current_setting('request.jwt.claim.sub', true), '');
  v_mine    boolean;
  v_scores  numeric[];
begin
  if cardinality(private.student_periods(p_course_id, v_uid)) = 0 then
    perform private.deny();
  end if;
  select * into v_course from public.courses co where co.id = p_course_id;
  if not v_course.show_score_comparison then
    return jsonb_build_object('state', 'off');
  end if;
  select a.kind into v_kind from public.activities a where a.id = p_activity_id and a.course_id = p_course_id and a.archived_at is null;
  if v_kind is null then
    return jsonb_build_object('state', 'none');
  end if;

  -- Read as the class's teacher, as private.class_grade_items does.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_course.teacher_id, 'role', 'authenticated')::text, true),
          set_config('request.jwt.claim.sub', v_course.teacher_id::text, true);

  with cells as (
    select g.student_id, g.class_id, g.opens_at, g.status::text as status, g.grade_pct::numeric as grade_pct,
           case when g.started then g.current_pct end::numeric as score_pct, g.late_deduction::numeric as late_deduction, g.policy_on, true as released
      from public.gradebook_cells g
     where v_kind = 'practice' and g.activity_id = p_activity_id and g.live and g.mode = 'graded' and g.enrollment_status = 'active'
    union all
    select l.student_id, l.class_id, l.opens_at, l.status::text, l.grade_pct, l.best_pct, l.late_deduction, l.policy_on, true
      from public.lab_gradebook_cells l
     where v_kind = 'lab' and l.activity_id = p_activity_id and l.live and l.graded and l.enrollment_status = 'active'
    union all
    select x.student_id, x.class_id, x.opens_at, x.status::text, x.grade_pct, x.score_percent, x.late_deduction, x.policy_on,
           case when x.counted_attempt_id is not null then private.results_released(x.counted_attempt_id) else x.score_percent is null end
      from public.test_gradebook_cells x
     where v_kind = 'test' and x.activity_id = p_activity_id and x.live and x.graded and x.enrollment_status = 'active'
    union all
    select w.student_id, w.class_id, w.opens_at, w.status::text, w.grade_pct, w.score_pct, w.late_deduction, w.policy_on, true
      from public.video_gradebook_cells w
     where v_kind = 'video' and w.activity_id = p_activity_id and w.live and w.graded and w.enrollment_status = 'active'
    union all
    select h.student_id, h.class_id, h.opens_at, h.status::text, h.grade_pct, h.score_pct, h.late_deduction, h.policy_on,
           case when h.graded_version_id is not null then private.hand_in_released(h.graded_version_id) else h.score_pct is null end
      from public.hand_in_gradebook_cells h
     where v_kind = 'handin' and h.activity_id = p_activity_id and h.live and h.enrollment_status = 'active'
  ), scored as (
    -- One score a student, whichever period it's in.
    select distinct on (c.student_id) c.student_id,
           private.score_that_counts(c.status, c.grade_pct, c.score_pct, c.late_deduction, c.policy_on,
             f.percent, k.percent, k.allow_over, y.percent, m.mark, m.percent, m.over_score) as score
      from cells c
      left join public.score_changes f on f.activity_id = p_activity_id and f.student_id = c.student_id and f.kind = 'fill'
      left join public.score_changes k on k.activity_id = p_activity_id and k.student_id = c.student_id and k.kind = 'curve'
      left join public.score_changes y on y.activity_id = p_activity_id and y.student_id = c.student_id and y.kind = 'set'
      left join public.grade_marks m on m.activity_id = p_activity_id and m.student_id = c.student_id
     where c.released
     order by c.student_id, c.opens_at desc, c.class_id
  )
  select coalesce(bool_or(s.student_id = v_uid), false),
         array_agg(s.score) filter (where not exists (select 1 from public.test_students ts where ts.student_id = s.student_id))
    into v_mine, v_scores
    from scored s where s.score is not null;

  perform set_config('request.jwt.claims', v_claims, true), set_config('request.jwt.claim.sub', v_sub, true);

  if not v_mine then
    return jsonb_build_object('state', 'none');
  end if;
  if coalesce(cardinality(v_scores), 0) < 10 then
    return jsonb_build_object('state', 'few');
  end if;
  return (select jsonb_build_object('state', 'shown', 'count', count(*),
                   'low', round(min(n), 1), 'high', round(max(n), 1),
                   'q1', round(percentile_cont(0.25) within group (order by n)::numeric, 1),
                   'middle', round(percentile_cont(0.5) within group (order by n)::numeric, 1),
                   'q3', round(percentile_cont(0.75) within group (order by n)::numeric, 1))
            from unnest(v_scores) n);
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. A linked observer's
-- -----------------------------------------------------------------------------

-- What the student's own function gives them. Every caller has checked the
-- link first. An error undoes the change of person with the transaction.
create function private.ask_as_student(p_student_id uuid, p_course_id uuid, p_activity_id uuid default null)
returns jsonb
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_claims text := coalesce(current_setting('request.jwt.claims', true), '');
  v_sub    text := coalesce(current_setting('request.jwt.claim.sub', true), '');
  v_out    jsonb;
begin
  if p_student_id is null or p_course_id is null then
    raise exception 'mastery_lab: student and class are required' using errcode = '22023';
  end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_student_id, 'role', 'authenticated')::text, true),
          set_config('request.jwt.claim.sub', p_student_id::text, true);
  v_out := case when p_activity_id is null then public.my_grades_page(p_course_id)
                else public.my_score_comparison(p_course_id, p_activity_id) end;
  perform set_config('request.jwt.claims', v_claims, true), set_config('request.jwt.claim.sub', v_sub, true);
  return v_out;
end;
$$;

-- Null for anyone not linked to this student, and for a class they aren't in.
create function public.observer_grades_page(p_student_id uuid, p_course_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
begin
  if cardinality(private.family_periods(p_student_id, p_course_id)) = 0 then
    return null;
  end if;
  -- Their own choice to hide comparisons, and nothing about when the student looked.
  return private.ask_as_student(p_student_id, p_course_id) || jsonb_build_object(
    'seen_at', null,
    'hide_comparisons', coalesce((select g.hide_comparisons from public.grade_page_views g where g.user_id = v_uid), false));
end;
$$;

create function public.observer_score_comparison(p_student_id uuid, p_course_id uuid, p_activity_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform private.require_user();
  if p_activity_id is null or cardinality(private.family_periods(p_student_id, p_course_id)) = 0 then
    return null;
  end if;
  return private.ask_as_student(p_student_id, p_course_id, p_activity_id);
end;
$$;

-- Every class the student is in now: {"<course id>": what observer_grades_page gives}.
create function public.observer_class_grades(p_student_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_course uuid;
  v_out    jsonb := '{}'::jsonb;
begin
  perform private.require_user();
  for v_course in
    select distinct c.course_id
      from public.class_enrollments ce join public.classes c on c.id = ce.class_id and c.archived_at is null
     where ce.student_id = p_student_id and ce.status = 'active'
  loop
    -- Checks the link for each; none, no classes.
    if cardinality(private.family_periods(p_student_id, v_course)) > 0 then
      v_out := v_out || jsonb_build_object(v_course, private.ask_as_student(p_student_id, v_course));
    end if;
  end loop;
  return v_out;
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. Privileges
-- -----------------------------------------------------------------------------

revoke all on function
  private.grade_item_times(uuid, uuid, jsonb),
  private.grades_to_come(uuid, uuid),
  private.score_that_counts(text, numeric, numeric, numeric, boolean, numeric, numeric, boolean, numeric, text, numeric, boolean),
  private.ask_as_student(uuid, uuid, uuid),
  public.set_hide_comparisons(boolean),
  public.mark_grades_seen(uuid),
  public.set_score_comparison(uuid, boolean),
  public.my_grades_page(uuid),
  public.my_score_comparison(uuid, uuid),
  public.observer_grades_page(uuid, uuid),
  public.observer_score_comparison(uuid, uuid, uuid),
  public.observer_class_grades(uuid)
from public, anon, authenticated, service_role;

grant execute on function
  public.set_hide_comparisons(boolean),
  public.mark_grades_seen(uuid),
  public.set_score_comparison(uuid, boolean),
  public.my_grades_page(uuid),
  public.my_score_comparison(uuid, uuid),
  public.observer_grades_page(uuid, uuid),
  public.observer_score_comparison(uuid, uuid, uuid),
  public.observer_class_grades(uuid)
to authenticated;
