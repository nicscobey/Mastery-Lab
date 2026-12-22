-- =============================================================================
-- STEMwise: the class grade (docs/class-grade-design.md).
--
-- New functions only: no table, column, view, stored score or existing
-- function changes. Can go live before the code.
--
--   private.class_grade_items     one student's graded items in a class, read
--                                 from the gradebook views, so there is one
--                                 set of grading rules
--   private.class_grade_extra     extra credit for stars that counts by now
--   private.class_grade_of        both, with the class's categories, as jsonb
--   public.my_class_grade         the student's own; scores not shared yet are
--                                 blanked here, before anything is returned
--   public.student_class_grade    one student's, for the class's teacher
--   public.class_grade_setup      for the teacher's Grades table: categories,
--                                 extra credit, and which counted scores
--                                 students can't see yet
--
-- The gradebook views show rows only to the class's teacher (auth.uid()).
-- my_class_grade therefore reads them as that teacher, for the length of one
-- statement, inside private.class_grade_items. That function takes the student
-- and returns only their rows; my_class_grade always passes the caller's own
-- id, after checking they are active in the class.
-- =============================================================================

create function private.class_grade_items(p_course_id uuid, p_student_id uuid, p_teacher_id uuid)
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
  if p_course_id is null or p_student_id is null or p_teacher_id is null then
    raise exception 'mastery_lab: class, student and teacher are required' using errcode = '22023';
  end if;
  -- Read as the class's teacher. An error undoes these with the transaction.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_teacher_id, 'role', 'authenticated')::text, true),
          set_config('request.jwt.claim.sub', p_teacher_id::text, true);

  with cells as (
    select 'practice'::text as kind, g.assignment_id as item_id, g.activity_id, g.class_id,
           g.mode = 'graded' as graded, g.opens_at, g.effective_due_at as due_at, g.status::text as status,
           g.grade_pct::numeric as grade_pct, case when g.started then g.current_pct end::numeric as score_pct,
           null::numeric as earned, null::numeric as possible, g.late_deduction::numeric as late_deduction,
           g.policy_on, true as released
      from public.gradebook_cells g
     where g.course_id = p_course_id and g.student_id = p_student_id
    union all
    select 'lab', l.lab_assignment_id, l.activity_id, l.class_id, l.graded, l.opens_at, l.effective_due_at, l.status::text,
           l.grade_pct, l.best_pct, null, null, l.late_deduction, l.policy_on, true
      from public.lab_gradebook_cells l
     where l.course_id = p_course_id and l.student_id = p_student_id
    union all
    -- A test's score is shared when its counted attempt's results are.
    select 'test', x.assessment_assignment_id, x.activity_id, x.class_id, x.graded, x.opens_at, x.effective_close_at, x.status::text,
           x.grade_pct, x.score_percent, x.points_earned, x.points_possible, x.late_deduction, x.policy_on,
           case when x.counted_attempt_id is not null then private.results_released(x.counted_attempt_id)
                else x.score_percent is null end
      from public.test_gradebook_cells x
     where x.course_id = p_course_id and x.student_id = p_student_id and x.live
    union all
    select 'video', w.video_assignment_id, w.activity_id, w.class_id, w.graded, w.opens_at, w.effective_due_at, w.status::text,
           w.grade_pct, w.score_pct, w.points_earned, w.points_possible, w.late_deduction, w.policy_on, true
      from public.video_gradebook_cells w
     where w.course_id = p_course_id and w.student_id = p_student_id and w.live
    union all
    -- A hand-in's score is shared when its graded version's is.
    select 'handin', h.hand_in_assignment_id, h.activity_id, h.class_id, h.graded, h.opens_at, h.effective_due_at, h.status::text,
           h.grade_pct, h.score_pct, h.points_earned, h.points_possible, h.late_deduction, h.policy_on,
           case when h.graded_version_id is not null then private.hand_in_released(h.graded_version_id)
                else h.score_pct is null end
      from public.hand_in_gradebook_cells h
     where h.course_id = p_course_id and h.student_id = p_student_id and h.live
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'kind', c.kind, 'item_id', c.item_id, 'activity_id', c.activity_id, 'class_id', c.class_id,
           'category_id', act.category_id,
           'title', coalesce(rv.title, t.title, v.title, hi.title),
           'test_kind', t.kind, 'lab_id', act.lab_id,
           'review_id', act.review_id, 'assessment_id', act.assessment_id, 'video_id', act.video_id, 'hand_in_id', act.hand_in_id,
           'graded', c.graded, 'opens_at', c.opens_at, 'due_at', c.due_at, 'status', c.status,
           'grade_pct', c.grade_pct, 'score_pct', c.score_pct, 'earned', c.earned, 'possible', c.possible,
           'late_deduction', coalesce(c.late_deduction, 0), 'policy_on', c.policy_on, 'released', c.released,
           'shown', private.unit_shown(act.unit_id)) order by c.opens_at, c.item_id), '[]'::jsonb)
    into v_out
    from cells c
    join public.activities act on act.id = c.activity_id
    left join public.reviews rv on rv.id = act.review_id
    left join public.assessments t on t.id = act.assessment_id
    left join public.videos v on v.id = act.video_id
    left join public.hand_ins hi on hi.id = act.hand_in_id
   where act.archived_at is null and rv.archived_at is null
     and (t.id is null or t.status = 'published')
     -- As the Grades table's columns: still assigned to an open period.
     and case c.kind
           when 'practice' then exists (select 1 from public.assignments a join public.classes k on k.id = a.class_id
                                         where a.review_id = act.review_id and k.course_id = p_course_id
                                           and a.archived_at is null and k.archived_at is null)
           when 'lab' then exists (select 1 from public.lab_assignments a join public.classes k on k.id = a.class_id
                                    where a.activity_id = act.id and a.archived_at is null and k.archived_at is null)
           else true end;

  perform set_config('request.jwt.claims', v_claims, true), set_config('request.jwt.claim.sub', v_sub, true);
  return v_out;
end;
$$;

-- Extra credit for stars that counts now: its due date has passed for the
-- student, or it has none and the teacher shows it. The same rule for the
-- teacher and the student, and never one the student can't see.
create function private.class_grade_extra(p_course_id uuid, p_student_id uuid)
returns table (student_id uuid, item_id uuid, category_id uuid, title text, points numeric, possible numeric)
language sql
stable
set search_path = ''
as $$
  select r.student_id, x.id, x.category_id, coalesce(u.title, rv.title, 'Practice'), r.points, x.points
    from private.star_extra_credit_rows(p_course_id, p_student_id) r
    join public.star_extra_credit x on x.id = r.item_id
    left join public.units u on u.id = x.unit_id
    left join public.reviews rv on rv.id = x.review_id
   where r.points > 0 and (r.due_at <= now() or (r.due_at is null and x.show_before_due));
$$;

create function private.class_grade_of(p_course_id uuid, p_student_id uuid)
returns jsonb
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_course public.courses;
begin
  select * into v_course from public.courses co where co.id = p_course_id;
  if v_course.id is null then
    perform private.deny();
  end if;
  return jsonb_build_object(
    'current_year', v_course.school_year = private.current_school_year(),
    'weighted', v_course.weighted_categories,
    'categories', (select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'weight', g.weight) order by g.position), '[]'::jsonb)
                     from public.gradebook_categories g where g.course_id = p_course_id),
    -- The student's open periods here, for work they have in more than one.
    'periods', (select coalesce(jsonb_agg(c.id order by c.section, c.id), '[]'::jsonb)
                  from public.class_enrollments e join public.classes c on c.id = e.class_id
                 where c.course_id = p_course_id and c.archived_at is null
                   and e.student_id = p_student_id and e.status = 'active'),
    'items', private.class_grade_items(p_course_id, p_student_id, v_course.teacher_id),
    'extra', (select coalesce(jsonb_agg(jsonb_build_object('id', x.item_id, 'category_id', x.category_id, 'title', x.title,
                                                           'points', x.points, 'possible', x.possible) order by x.title, x.item_id), '[]'::jsonb)
                from private.class_grade_extra(p_course_id, p_student_id) x));
end;
$$;

-- The student's own class grade. A score the teacher hasn't shared is
-- blanked, and says no more than the item's own page does: a test is
-- "score_hidden"; a hand-in looks the same whether or not it's graded yet.
create function public.my_class_grade(p_course_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
  v     jsonb;
begin
  if not exists (select 1 from public.class_enrollments e join public.classes c on c.id = e.class_id
                  where c.course_id = p_course_id and e.student_id = v_uid and e.status = 'active' and c.archived_at is null) then
    perform private.deny();
  end if;
  v := private.class_grade_of(p_course_id, v_uid);
  return jsonb_set(v, '{items}', (
    select coalesce(jsonb_agg(
             case when (i -> 'released') = 'true'::jsonb then i
                  else i || jsonb_build_object(
                    'released', false, 'grade_pct', null, 'score_pct', null, 'earned', null, 'possible', null, 'late_deduction', 0,
                    'status', case when i ->> 'kind' <> 'handin' then 'score_hidden'
                                   when i ->> 'status' in ('late', 'late_score_pending') then 'late_score_pending'
                                   else 'score_pending' end) end order by n), '[]'::jsonb)
      from jsonb_array_elements(v -> 'items') with ordinality x(i, n)
     -- Work in a unit that isn't shown, or that hasn't opened, is listed only once it counts.
     where ((i -> 'shown') = 'true'::jsonb and (i ->> 'opens_at')::timestamptz <= now())
        or ((i -> 'released') = 'true'::jsonb and jsonb_typeof(i -> 'grade_pct') = 'number')));
end;
$$;

-- One student's class grade, for the class's teacher (everything, with
-- "released" saying which scores the student can see).
create function public.student_class_grade(p_course_id uuid, p_student_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform private.require_course_teacher(p_course_id);
  if not exists (select 1 from public.class_enrollments e join public.classes c on c.id = e.class_id
                  where c.course_id = p_course_id and e.student_id = p_student_id) then
    perform private.deny();
  end if;
  return private.class_grade_of(p_course_id, p_student_id);
end;
$$;

-- For the Grades table, whose cells the page already reads from the views.
create function public.class_grade_setup(p_course_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform private.require_course_teacher(p_course_id);
  return jsonb_build_object(
    'weighted', (select co.weighted_categories from public.courses co where co.id = p_course_id),
    'categories', (select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'weight', g.weight) order by g.position), '[]'::jsonb)
                     from public.gradebook_categories g where g.course_id = p_course_id),
    'item_categories', (select coalesce(jsonb_object_agg(a.id, a.category_id), '{}'::jsonb)
                          from public.activities a where a.course_id = p_course_id and a.category_id is not null),
    'extra', (select coalesce(jsonb_agg(jsonb_build_object('student_id', x.student_id, 'category_id', x.category_id, 'points', x.points)), '[]'::jsonb)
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

revoke all on function private.class_grade_items(uuid, uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function private.class_grade_extra(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function private.class_grade_of(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function public.my_class_grade(uuid) from public, anon, authenticated, service_role;
revoke all on function public.student_class_grade(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function public.class_grade_setup(uuid) from public, anon, authenticated, service_role;
grant execute on function public.my_class_grade(uuid) to authenticated;
grant execute on function public.student_class_grade(uuid, uuid) to authenticated;
grant execute on function public.class_grade_setup(uuid) to authenticated;
