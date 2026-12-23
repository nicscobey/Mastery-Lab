-- =============================================================================
-- STEMwise: drop the lowest (docs/letter-grades-semesters-design.md, step 3).
--
-- Each gradebook category says how many of its scores to drop, 0 to start.
-- Which ones is worked out where the class grade is (lib/class-grade.ts) and
-- never stored. A change waits in drop_draft until its teacher applies it, so
-- no grade changes by going live. The database can (and must) go live before
-- the code.
--
--   gradebook_categories.drop_lowest   how many are dropped (applied)
--   gradebook_categories.drop_draft    a change waiting to be applied; null = none
--   public.save_drop_draft             saves a change, not applied yet
--   public.apply_drops, undo_drops     uses it, or forgets it
--   class_grade_of, class_grade_setup, syllabus_of   as before, plus 'drop'
-- =============================================================================

alter table public.gradebook_categories
  add column drop_lowest integer not null default 0 check (drop_lowest between 0 and 20),
  add column drop_draft  integer check (drop_draft between 0 and 20);

-- {"category id": how many}. The same as what's applied: nothing waits.
create function public.save_drop_draft(p_course_id uuid, p_drops jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_id  text;
  v_n   jsonb;
begin
  perform private.lock_own_course(p_course_id, v_uid);
  if p_drops is null or jsonb_typeof(p_drops) <> 'object' then
    raise exception 'mastery_lab: invalid categories' using errcode = '22023';
  end if;
  for v_id, v_n in select k, v from jsonb_each(p_drops) as x(k, v) loop
    if jsonb_typeof(v_n) <> 'number' or v_n::text !~ '^(1?[0-9]|20)$' then
      raise exception 'mastery_lab: drop a whole number of scores, 0 to 20' using errcode = '22023';
    end if;
    update public.gradebook_categories g set drop_draft = nullif(v_n::text::integer, g.drop_lowest)
     where g.id::text = v_id and g.course_id = p_course_id;
    if not found then
      perform private.deny();
    end if;
  end loop;
end;
$$;

create function public.apply_drops(p_course_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  perform private.lock_own_course(p_course_id, v_uid);
  update public.gradebook_categories g set drop_lowest = g.drop_draft, drop_draft = null
   where g.course_id = p_course_id and g.drop_draft is not null;
end;
$$;

create function public.undo_drops(p_course_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  perform private.lock_own_course(p_course_id, v_uid);
  update public.gradebook_categories g set drop_draft = null
   where g.course_id = p_course_id and g.drop_draft is not null;
end;
$$;

create or replace function private.class_grade_of(p_course_id uuid, p_student_id uuid)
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
    'letters', private.letters_of(p_course_id),
    'categories', (select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'weight', g.weight, 'drop', g.drop_lowest) order by g.position), '[]'::jsonb)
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

create or replace function public.class_grade_setup(p_course_id uuid)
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
    'letters', private.letters_of(p_course_id),
    'categories', (select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'weight', g.weight, 'drop', g.drop_lowest) order by g.position), '[]'::jsonb)
                     from public.gradebook_categories g where g.course_id = p_course_id),
    'item_categories', (select coalesce(jsonb_object_agg(a.id, a.category_id), '{}'::jsonb)
                          from public.activities a where a.course_id = p_course_id and a.category_id is not null),
    'item_points', (select coalesce(jsonb_object_agg(a.id, private.item_points(a.id)), '{}'::jsonb)
                      from public.activities a where a.course_id = p_course_id
                       and a.kind in ('practice', 'lab', 'test', 'video', 'handin')),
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

create or replace function public.syllabus_of(p_course_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := (select auth.uid());
  v_course  public.courses;
  v_s       public.course_syllabi;
  v_lp      public.course_late_policy;
  v_teacher boolean;
begin
  select * into v_course from public.courses c where c.id = p_course_id;
  if v_uid is null or v_course.id is null then
    perform private.deny();
  end if;
  v_teacher := v_course.teacher_id = v_uid;
  if not v_teacher and not private.is_course_student(p_course_id) then
    perform private.deny();
  end if;
  select * into v_s from public.course_syllabi s where s.course_id = p_course_id;
  if not v_teacher and (v_s.id is null or not v_s.visible) then
    return null;
  end if;
  select * into v_lp from public.course_late_policy lp where lp.course_id = p_course_id;
  return jsonb_build_object(
    'id', v_s.id,
    'body_html', coalesce(v_s.body_html, ''),
    'visible', coalesce(v_s.visible, false),
    'show_grading', coalesce(v_s.show_grading, true),
    'show_late', coalesce(v_s.show_late, true),
    'show_units', coalesce(v_s.show_units, false),
    'updated_at', v_s.updated_at,
    'weighted', v_course.weighted_categories,
    'letters', private.letters_of(p_course_id),
    'categories', coalesce((select jsonb_agg(jsonb_build_object('name', g.name, 'weight', g.weight, 'drop', g.drop_lowest) order by g.position, g.id)
                              from public.gradebook_categories g where g.course_id = p_course_id), '[]'::jsonb),
    'late', case when v_lp.applied_at is not null then private.late_policy_json(v_lp) end,
    'units', coalesce((select jsonb_agg(u.title order by u.position, u.id)
                         from public.units u where u.course_id = p_course_id), '[]'::jsonb));
end;
$$;

revoke all on function
  public.save_drop_draft(uuid, jsonb), public.apply_drops(uuid), public.undo_drops(uuid)
  from public, anon, authenticated, service_role;
grant execute on function
  public.save_drop_draft(uuid, jsonb), public.apply_drops(uuid), public.undo_drops(uuid)
  to authenticated;
