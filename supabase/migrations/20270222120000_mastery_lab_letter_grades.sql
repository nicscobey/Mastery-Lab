-- =============================================================================
-- STEMwise: letter grades (docs/letter-grades-semesters-design.md, step 2).
--
-- The school's letter scale and rounding, which only an admin sets, for every
-- class or for one; and each class's switch for showing letters, which its
-- teacher sets. The letter itself is worked out where the class grade is
-- (lib/class-grade.ts) and never stored. No score or grade changes. The
-- database can (and must) go live before the code.
--
--   public.school_grading              one row: what's applied, and what's waiting
--   public.course_grading              a class with different settings: only what's different
--   courses.show_letters               true = letters beside the class grade
--   private.grading_of                 the settings a class uses (its own over the school's)
--   private.check_grading_settings     refuses anything that isn't a whole scale
--   public.admin_grading               the Admin page: settings, and counts only
--   public.save_grading_draft          save a change, not applied yet (admin)
--   public.apply_grading, undo_grading_draft, clear_course_grading (admin)
--   public.set_course_letters          the class's switch (its teacher)
--   public.course_grading_view         what a teacher sees in Class settings
--   class_grade_of, class_grade_setup, syllabus_of   as before, plus 'letters'
-- =============================================================================

-- What a school starts with: plus and minus, rounded up from .45.
create function private.default_grading()
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select '{"round_up": true, "scale": [
    {"letter": "A", "from": 93}, {"letter": "A−", "from": 90},
    {"letter": "B+", "from": 87}, {"letter": "B", "from": 83}, {"letter": "B−", "from": 80},
    {"letter": "C+", "from": 77}, {"letter": "C", "from": 73}, {"letter": "C−", "from": 70},
    {"letter": "D+", "from": 67}, {"letter": "D", "from": 63}, {"letter": "D−", "from": 60},
    {"letter": "F", "from": 0}]}'::jsonb;
$$;

create table public.school_grading (
  -- STEMwise is one school for now: one row.
  only_row   boolean primary key default true check (only_row),
  settings   jsonb not null,
  -- Saved and not applied yet; null when nothing is waiting.
  draft      jsonb,
  updated_at timestamptz not null default now()
);
comment on table public.school_grading is 'The school''s letter scale and rounding. Set by admins only.';
insert into public.school_grading (settings) values (private.default_grading());

create table public.course_grading (
  course_id  uuid primary key references public.courses (id) on delete cascade,
  -- Only what's different from the school's.
  settings   jsonb not null default '{}'::jsonb,
  draft      jsonb,
  updated_at timestamptz not null default now()
);
comment on table public.course_grading is 'Classes an admin gave different grading settings. Everything not here follows the school.';

-- An admin may read them; everyone else, and every change, goes through the
-- functions below.
alter table public.school_grading enable row level security;
alter table public.course_grading enable row level security;
create policy school_grading_select_admin on public.school_grading
  for select to authenticated using ((select private.is_admin()));
create policy course_grading_select_admin on public.course_grading
  for select to authenticated using ((select private.is_admin()));
revoke all on public.school_grading, public.course_grading from public, anon, authenticated, service_role;
grant select on public.school_grading, public.course_grading to authenticated;

alter table public.courses
  add column show_letters boolean not null default true;
comment on column public.courses.show_letters is 'Letters beside the class grade, for the teacher and the students.';

-- -----------------------------------------------------------------------------
-- The settings
-- -----------------------------------------------------------------------------

-- p_whole: the school's, which must have everything. A class's has only what's different.
create function private.check_grading_settings(p jsonb, p_whole boolean)
returns void
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_row    jsonb;
  v_letter text;
  v_from   numeric;
  v_last   numeric := 101;
  v_seen   text[] := '{}';
begin
  if p is null or jsonb_typeof(p) <> 'object'
     or exists (select 1 from jsonb_object_keys(p) k where k not in ('scale', 'round_up'))
     or (p_whole and not (p ? 'scale' and p ? 'round_up'))
     or (p ? 'round_up' and jsonb_typeof(p -> 'round_up') <> 'boolean')
     or (p ? 'scale' and jsonb_typeof(p -> 'scale') <> 'array') then
    raise exception 'mastery_lab: invalid settings' using errcode = '22023';
  end if;
  if not p ? 'scale' then
    return;
  end if;
  if jsonb_array_length(p -> 'scale') not between 2 and 20 then
    raise exception 'mastery_lab: a letter scale has 2 to 20 letters' using errcode = '22023';
  end if;
  for v_row in select r from jsonb_array_elements(p -> 'scale') with ordinality x(r, n) order by n loop
    if jsonb_typeof(v_row) <> 'object' or jsonb_typeof(v_row -> 'letter') is distinct from 'string'
       or jsonb_typeof(v_row -> 'from') is distinct from 'number'
       or (select count(*) from jsonb_object_keys(v_row)) <> 2 then
      raise exception 'mastery_lab: invalid settings' using errcode = '22023';
    end if;
    v_letter := v_row ->> 'letter';
    v_from := (v_row ->> 'from')::numeric;
    if v_letter <> btrim(v_letter) or char_length(v_letter) not between 1 and 4 then
      raise exception 'mastery_lab: a letter grade is 1 to 4 characters' using errcode = '22023';
    end if;
    if v_letter = any (v_seen) then
      raise exception 'mastery_lab: two rows of the scale have the same letter' using errcode = '22023';
    end if;
    if v_from <> trunc(v_from) or v_from not between 0 and 100 then
      raise exception 'mastery_lab: each letter starts at a whole number from 0 to 100' using errcode = '22023';
    end if;
    if v_from >= v_last then
      raise exception 'mastery_lab: each letter has to start lower than the one above it' using errcode = '22023';
    end if;
    v_seen := v_seen || v_letter;
    v_last := v_from;
  end loop;
  if v_last <> 0 then
    raise exception 'mastery_lab: the lowest letter has to start at 0' using errcode = '22023';
  end if;
end;
$$;

create function private.grading_of(p_course_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce((select sg.settings from public.school_grading sg), private.default_grading())
         || coalesce((select cg.settings from public.course_grading cg where cg.course_id = p_course_id), '{}'::jsonb);
$$;

-- What the class grade needs for its letter; null when the class shows none.
create function private.letters_of(p_course_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select case when co.show_letters then private.grading_of(co.id) end
    from public.courses co where co.id = p_course_id;
$$;

-- -----------------------------------------------------------------------------
-- The admin
-- -----------------------------------------------------------------------------

-- Everything the Admin page's Grading section shows. Of classes: their name,
-- teacher, and how many students, never who or their grades.
create function public.admin_grading()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('admin');
begin
  return (
    with classes as (
      select co.id, co.name, co.show_letters,
             (select p.display_name from public.profiles p where p.id = co.teacher_id) as teacher,
             (select count(distinct e.student_id) from public.class_enrollments e join public.classes c on c.id = e.class_id
               where c.course_id = co.id and c.archived_at is null and e.status = 'active') as students,
             cg.course_id is not null as own, cg.settings, cg.draft
        from public.courses co
        left join public.course_grading cg on cg.course_id = co.id
       where co.archived_at is null and co.school_year = private.current_school_year())
    select jsonb_build_object(
      'default', private.default_grading(),
      'settings', sg.settings,
      'draft', sg.draft,
      'classes', (select coalesce(jsonb_agg(jsonb_build_object(
                           'id', k.id, 'name', k.name, 'teacher', k.teacher, 'students', k.students, 'letters', k.show_letters,
                           'own', k.own, 'settings', coalesce(k.settings, '{}'::jsonb), 'draft', k.draft)
                           order by k.name, k.teacher, k.id), '[]'::jsonb) from classes k))
      from public.school_grading sg);
end;
$$;

-- Saves a change without applying it: for the school (p_course_id null) or for
-- one class. The same as what's applied: nothing is waiting.
create function public.save_grading_draft(p_course_id uuid, p_settings jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('admin');
begin
  perform private.check_grading_settings(p_settings, p_course_id is null);
  if p_course_id is null then
    update public.school_grading sg
       set draft = nullif(p_settings, sg.settings), updated_at = now() where sg.only_row;
    return;
  end if;
  if not exists (select 1 from public.courses co where co.id = p_course_id) then
    perform private.deny();
  end if;
  insert into public.course_grading as cg (course_id, draft) values (p_course_id, nullif(p_settings, '{}'::jsonb))
  on conflict (course_id) do update set draft = nullif(p_settings, cg.settings), updated_at = now();
end;
$$;

create function public.apply_grading(p_course_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('admin');
begin
  if p_course_id is null then
    update public.school_grading sg set settings = sg.draft, draft = null, updated_at = now() where sg.draft is not null;
  else
    update public.course_grading cg set settings = cg.draft, draft = null, updated_at = now()
     where cg.course_id = p_course_id and cg.draft is not null;
  end if;
end;
$$;

create function public.undo_grading_draft(p_course_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('admin');
begin
  if p_course_id is null then
    update public.school_grading sg set draft = null, updated_at = now() where sg.only_row;
  else
    update public.course_grading cg set draft = null, updated_at = now() where cg.course_id = p_course_id;
    -- Never applied, so there's nothing different left.
    delete from public.course_grading cg where cg.course_id = p_course_id and cg.settings = '{}'::jsonb;
  end if;
end;
$$;

-- "Go back to the school's settings", right away.
create function public.clear_course_grading(p_course_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('admin');
begin
  delete from public.course_grading cg where cg.course_id = p_course_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- The teacher
-- -----------------------------------------------------------------------------

create function public.set_course_letters(p_course_id uuid, p_on boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  perform private.lock_own_course(p_course_id, v_uid);
  if p_on is null then
    raise exception 'mastery_lab: choose on or off' using errcode = '22023';
  end if;
  update public.courses co set show_letters = p_on where co.id = p_course_id;
  return p_on;
end;
$$;

-- What the class uses, whether or not its letters are on.
create function public.course_grading_view(p_course_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_course_teacher(p_course_id);
  return private.grading_of(p_course_id) || jsonb_build_object(
    'show_letters', (select co.show_letters from public.courses co where co.id = p_course_id),
    'own', exists (select 1 from public.course_grading cg where cg.course_id = p_course_id and cg.settings <> '{}'::jsonb));
end;
$$;

-- -----------------------------------------------------------------------------
-- The class grade and the syllabus say which letters to use
-- -----------------------------------------------------------------------------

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
    'categories', (select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'weight', g.weight) order by g.position), '[]'::jsonb)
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
    'categories', coalesce((select jsonb_agg(jsonb_build_object('name', g.name, 'weight', g.weight) order by g.position, g.id)
                              from public.gradebook_categories g where g.course_id = p_course_id), '[]'::jsonb),
    'late', case when v_lp.applied_at is not null then private.late_policy_json(v_lp) end,
    'units', coalesce((select jsonb_agg(u.title order by u.position, u.id)
                         from public.units u where u.course_id = p_course_id), '[]'::jsonb));
end;
$$;

revoke all on function
  private.default_grading(), private.check_grading_settings(jsonb, boolean), private.grading_of(uuid), private.letters_of(uuid),
  public.admin_grading(), public.save_grading_draft(uuid, jsonb), public.apply_grading(uuid), public.undo_grading_draft(uuid),
  public.clear_course_grading(uuid), public.set_course_letters(uuid, boolean), public.course_grading_view(uuid)
  from public, anon, authenticated, service_role;
grant execute on function
  public.admin_grading(), public.save_grading_draft(uuid, jsonb), public.apply_grading(uuid), public.undo_grading_draft(uuid),
  public.clear_course_grading(uuid), public.set_course_letters(uuid, boolean), public.course_grading_view(uuid)
  to authenticated;
