-- Admin › Classes: moving a class to another teacher (docs/admin-pages-design.md
-- §7; Nic, 2026-12-24). Needs co-teachers (20270901120000 to 20270903120000)
-- and Admin › People (20270815120000).
--
--   1. Who a class was moved from and to, and which owners gave theirs away.
--   2. What an owner loses: reading, and every teacher function.
--   3. The admin's list of classes, moving, and undoing a move.
--
-- The rows of a class keep the owner they were made with (teacher_id), as when
-- a teacher hands a class over. The new teacher becomes the class's main
-- teacher (class_staff), so they get everything in it at once and nothing a
-- student did is touched. What's new here is the other half: the owner stops
-- being one of its teachers. Moving it back to the owner undoes both.
--
-- Nothing changes until an admin moves a class. Functions and policies are
-- changed where they stand, from the version in the database, and it stops if
-- one isn't as expected. Undo: move every class back, put the earlier versions
-- of the changed functions back, then drop the "_moved" policies and what this
-- makes.

-- ---------------------------------------------------------------------------
-- 1. Who had a class, and who has it now
-- ---------------------------------------------------------------------------

create table public.class_moves (
  id           bigint generated always as identity primary key,
  -- Classes moved together, for one Undo.
  batch_id     uuid not null,
  course_id    uuid not null references public.courses (id) on delete cascade,
  from_id      uuid references public.profiles (id) on delete set null,
  to_id        uuid references public.profiles (id) on delete set null,
  moved_by     uuid references public.profiles (id) on delete set null,
  at           timestamptz not null default now(),
  undone_at    timestamptz,
  -- The new teacher closed "2 classes are now yours" on Home.
  seen_at      timestamptz
);
create index class_moves_course_idx on public.class_moves (course_id, id desc);
create index class_moves_batch_idx on public.class_moves (batch_id);
create index class_moves_from_idx on public.class_moves (from_id, at desc);
create index class_moves_to_idx on public.class_moves (to_id, at desc);
create index class_moves_moved_by_idx on public.class_moves (moved_by);

-- A class its owner no longer teaches.
create table public.classes_given_away (
  course_id  uuid primary key references public.courses (id) on delete cascade,
  owner_id   uuid not null references public.profiles (id) on delete cascade,
  at         timestamptz not null default now(),
  -- The copy its owner kept: an archived class with no students.
  copy_id    uuid references public.class_copies (id) on delete set null
);
create index classes_given_away_copy_idx on public.classes_given_away (copy_id);
create index classes_given_away_owner_idx on public.classes_given_away (owner_id);

alter table public.class_moves enable row level security;
alter table public.classes_given_away enable row level security;
revoke all on public.class_moves, public.classes_given_away from public, anon, authenticated, service_role;
grant select on public.class_moves, public.classes_given_away to authenticated;
create policy class_moves_select on public.class_moves for select to authenticated using ((select private.is_admin()));
create policy classes_given_away_select on public.classes_given_away for select to authenticated using ((select private.is_admin()));

-- The caller's own classes that were moved to someone else: '{}' for nearly
-- everyone, worked out once for a query.
create function private.given_away_course_ids()
returns uuid[]
language sql
stable security definer cost 5000
set search_path = ''
as $$
  select coalesce(array_agg(g.course_id), '{}') from public.classes_given_away g where g.owner_id = (select auth.uid());
$$;

create function private.given_away_class_ids()
returns uuid[]
language sql
stable security definer cost 5000
set search_path = ''
as $$
  select coalesce(array_agg(c.id), '{}')
    from public.classes_given_away g join public.classes c on c.course_id = g.course_id where g.owner_id = (select auth.uid());
$$;

-- True for something of the caller's that is only in classes they gave away.
-- A skill shared into a class they still have stays theirs to read.
create function private.gave_away(p_kind text, p_id uuid)
returns boolean
language plpgsql
stable security definer cost 5000
set search_path = ''
as $$
declare
  v_courses uuid[] := private.given_away_course_ids();
begin
  if cardinality(v_courses) = 0 or p_id is null then
    return false;
  end if;
  return exists (select 1 from private.refs r where r.kind = p_kind and r.id = p_id and r.course_id = any (v_courses) and r.teacher_id = (select auth.uid()))
     and not exists (select 1 from private.refs r where r.kind = p_kind and r.id = p_id and r.course_id <> all (v_courses) and r.teacher_id = (select auth.uid()));
end;
$$;

revoke all on function private.given_away_course_ids(), private.given_away_class_ids(), private.gave_away(text, uuid) from public, anon, authenticated, service_role;
grant execute on function private.given_away_course_ids(), private.given_away_class_ids(), private.gave_away(text, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. What an owner loses
-- ---------------------------------------------------------------------------

-- Reading. Each table keeps the policies it has; this one takes the moved
-- class's rows away from its owner. Tables read through another table, or
-- through is_class_teacher and the like, follow from those.
do $$
declare
  k constant text := 'coalesce(%s = any ((select private.given_away_course_ids())::uuid[]), false)';
  c constant text := 'coalesce(%s = any ((select private.given_away_class_ids())::uuid[]), false)';
  -- The array is empty for nearly everyone, so the check of each row isn't run.
  g constant text := 'cardinality((select private.given_away_course_ids())) > 0 and private.gave_away(%L, %I)';
  v_rule  text[];
  v_table text;
begin
  create temporary table moved_rules (tbl text, rule text) on commit drop;
  insert into moved_rules values ('courses', format(k, 'id')), ('classes', format(c, 'id'));
  foreach v_table in array array['activities', 'units', 'course_defaults', 'course_late_policy', 'course_late_policy_applies', 'course_shared_skills',
                                 'course_syllabi', 'course_weight_drafts', 'gradebook_categories', 'rubrics', 'star_extra_credit', 'student_accommodations',
                                 'course_imports', 'teacher_contacts'] loop
    insert into moved_rules values (v_table, format(k, 'course_id'));
  end loop;
  foreach v_table in array array['assessment_assignments', 'assessment_attempts', 'assessment_student_settings', 'assignments', 'class_post_periods',
                                 'hand_in_assignments', 'lab_assignments', 'missed_practice_cards', 'missed_practice_skills', 'test_students', 'video_assignments',
                                 'attention_dismissals'] loop
    insert into moved_rules values (v_table, format(c, 'class_id'));
  end loop;
  foreach v_rule slice 1 in array array[
    ['reviews', 'review', 'id'], ['assessments', 'test', 'id'], ['videos', 'video', 'id'], ['hand_ins', 'hand_in', 'id'],
    ['resources', 'resource', 'id'], ['unit_notes', 'note', 'id'], ['class_posts', 'post', 'id'], ['course_dates', 'date', 'id'],
    ['learning_objectives', 'skill', 'id'], ['questions', 'question', 'id'], ['course_import_items', 'import_item', 'id'],
    ['review_objectives', 'review', 'review_id'], ['assessment_items', 'test', 'assessment_id'], ['assessment_question_holds', 'test', 'assessment_id'],
    ['assessment_access_codes', 'test', 'assessment_id'], ['print_sets', 'test', 'assessment_id'], ['video_questions', 'video', 'video_id'],
    ['hand_in_rubrics', 'hand_in', 'hand_in_id'], ['resource_links', 'resource', 'resource_id'],
    ['excused_work', 'activity', 'activity_id'], ['grade_marks', 'activity', 'activity_id'], ['grade_log', 'activity', 'activity_id'],
    ['score_changes', 'activity', 'activity_id'],
    ['assignment_objectives', 'practice_period', 'assignment_id'], ['lab_deadline_changes', 'lab_period', 'lab_assignment_id'],
    ['assessment_assignment_changes', 'test_period', 'assignment_id'], ['assessment_answer_grades', 'test_attempt', 'attempt_id'],
    ['assessment_answer_pages', 'test_attempt', 'attempt_id'], ['assessment_score_overrides', 'test_attempt', 'attempt_id'],
    ['video_question_keys', 'video_question', 'question_id'], ['video_question_number_keys', 'video_question', 'question_id']] loop
    insert into moved_rules values (v_rule[1], format(g, v_rule[2], v_rule[3]));
  end loop;
  for v_rule in select array[r.tbl, r.rule] from moved_rules r loop
    execute format('create policy %I on public.%I as restrictive for select to authenticated using (not (%s))', v_rule[1] || '_moved', v_rule[1], v_rule[2]);
  end loop;
  drop table moved_rules;
end;
$$;

-- Replaces one piece of a function, which must be there exactly p_times.
create function pg_temp.change(p_function text, p_old text, p_new text, p_times integer default 1)
returns void
language plpgsql
as $$
declare
  v_oid oid;
  v_def text;
begin
  select p.oid into strict v_oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname || '.' || p.proname = p_function;
  v_def := pg_get_functiondef(v_oid);
  if (length(v_def) - length(replace(v_def, p_old, ''))) / length(p_old) <> p_times then
    raise exception '% isn''t as expected: % should be there % time(s)', p_function, p_old, p_times;
  end if;
  execute replace(v_def, p_old, p_new);
end;
$$;

-- Every "its owner, or someone who helps with it" becomes "its owner, unless
-- they gave it away, or someone who helps with it".
do $$
declare
  v_me constant text := '(\w+\.teacher_id = (?:\(select auth\.uid\(\)\)|v_uid))';
  v_fn record;
  v_new text;
  v_changed integer := 0;
begin
  for v_fn in select p.oid, n.nspname || '.' || p.proname as name, pg_get_functiondef(p.oid) as def
                from pg_proc p join pg_namespace n on n.oid = p.pronamespace
               where n.nspname in ('public', 'private') and p.prokind = 'f' and p.prosrc ~ 'shared_class_ids|home_class_ids|private\.shares' loop
    v_new := regexp_replace(v_fn.def, v_me || ' or ([\w.]+) = any \(\(select private\.shared_class_ids\(\)\)::uuid\[\]\)',
      '\1 and not coalesce(\2 = any ((select private.given_away_class_ids())::uuid[]), false) or \2 = any ((select private.shared_class_ids())::uuid[])', 'g');
    v_new := regexp_replace(v_new, v_me || ' or ([\w.]+) = any \(private\.home_class_ids\(\)\)',
      '\1 and not coalesce(\2 = any ((select private.given_away_class_ids())::uuid[]), false) or \2 = any (private.home_class_ids())', 'g');
    v_new := regexp_replace(v_new, v_me || ' or private\.shares\((''\w+''), ([\w.]+)\)',
      '\1 and not private.gave_away(\2, \3) or private.shares(\2, \3)', 'g');
    if v_new <> v_fn.def then
      execute v_new;
      v_changed := v_changed + 1;
    end if;
  end loop;
  if v_changed < 35 then
    raise exception 'only % functions changed: co-teachers isn''t as expected', v_changed;
  end if;
end;
$$;

-- The ones that ask in their own way.
select pg_temp.change('private.may_see_class', 'c.teacher_id = (select auth.uid()))', 'c.teacher_id = (select auth.uid()) and c.id <> all ((select private.given_away_class_ids())::uuid[]))');
select pg_temp.change('private.may_see_student', 'co.teacher_id = (select auth.uid()))', 'co.teacher_id = (select auth.uid()) and co.id <> all ((select private.given_away_course_ids())::uuid[]))');
select pg_temp.change('private.late_policy', '(lp.teacher_id = (select auth.uid()) or', '(lp.teacher_id = (select auth.uid()) and lp.course_id <> all (private.given_away_course_ids()) or');
select pg_temp.change('private.video_scores', '(va.teacher_id = (select auth.uid()) or private.may_see_class(', '(private.may_see_class(', 2);
select pg_temp.change('private.can_upload_hand_in', 'v.teacher_id = v_uid or', 'v.teacher_id = v_uid and v.class_id <> all (private.given_away_class_ids()) or');
select pg_temp.change('public.syllabus_of', 'v_course.teacher_id = v_uid or', 'v_course.teacher_id = v_uid and v_course.id <> all (private.given_away_course_ids()) or');
select pg_temp.change('public.closed_units', '(co.teacher_id = v_uid or', '(co.teacher_id = v_uid and co.id <> all (private.given_away_course_ids()) or');
select pg_temp.change('private.test_next_attempt_at', '(v_aa.teacher_id is distinct from (select auth.uid()) and not private.may_see_class(v_aa.class_id))', 'not private.may_see_class(v_aa.class_id)');
select pg_temp.change('public.teacher_class_posts', '(x.teacher_id = v_uid or', '(x.teacher_id = v_uid and not private.gave_away(''post'', x.id) or');
select pg_temp.change('public.teacher_news_events', 'where i.teacher_id = v_uid and', 'where i.teacher_id = v_uid and i.course_id <> all (private.given_away_course_ids()) and');

-- Undoing a move takes away the class that held the old teacher's copy (drop_kept_copy).
select pg_temp.change('private.tg_no_delete', '  raise exception ''mastery_lab: rows in', '  if TG_OP = ''DELETE'' and TG_TABLE_NAME = ''courses''
     and exists (select 1 from public.class_copies k where k.id::text = nullif(current_setting(''mastery_lab.undo_copy'', true), '''')
                    and k.undone_at is not null and k.course_id = (to_jsonb(old) ->> ''id'')::uuid) then
    return old;
  end if;
  raise exception ''mastery_lab: rows in');

-- School years: which classes to copy from, which are empty, and reminders.
select pg_temp.change('public.class_copy_choices', 'co.teacher_id = v_uid and co.id <> p_course_id', 'co.teacher_id = v_uid and co.id <> p_course_id and co.id <> all (private.given_away_course_ids())');
select pg_temp.change('public.my_class_years', 'co.teacher_id = v_uid and co.archived_at is null', 'co.teacher_id = v_uid and co.id <> all (private.given_away_course_ids()) and co.archived_at is null');
select pg_temp.change('public.my_class_years', 'co.teacher_id = v_uid and co.school_year = t.school_year', 'co.teacher_id = v_uid and co.id <> all (private.given_away_course_ids()) and co.school_year = t.school_year');
select pg_temp.change('public.teacher_news_events', 'where co.teacher_id = v_uid and co.archived_at is null', 'where co.teacher_id = v_uid and co.id <> all (private.given_away_course_ids()) and co.archived_at is null');
select pg_temp.change('public.set_course_runs', 'perform private.lock_own_course(p_course_id, v_uid);', 'perform private.require_still_teacher(jsonb_build_array(p_course_id));
  perform private.lock_own_course(p_course_id, v_uid);');

-- Every teacher function: refused when anything it's given is the caller's own,
-- in a class they gave away.
select pg_temp.change('private.act_teacher', '  if not exists (select 1 from public.class_staff s where s.teacher_id = v_uid and s.ended_at is null) then',
  '  if private.any_given_away(v_uid, p_refs, p_level = ''skill'') then
    perform private.deny();
  end if;
  if not exists (select 1 from public.class_staff s where s.teacher_id = v_uid and s.ended_at is null) then');

-- p_change: changing a skill or question itself, which belongs to the class it's
-- from, even when it's also used in a class they still have.
create function private.any_given_away(p_teacher_id uuid, p_refs jsonb, p_change boolean default false)
returns boolean
language plpgsql
stable
set search_path = ''
as $$
declare
  v_courses uuid[] := array(select g.course_id from public.classes_given_away g where g.owner_id = p_teacher_id);
  v_ids     uuid[];
begin
  if cardinality(v_courses) = 0 then
    return false;
  end if;
  v_ids := private.ids_in(p_refs);
  return exists (
           select 1 from private.refs r where r.id = any (v_ids) and r.teacher_id = p_teacher_id
            group by r.kind, r.id having bool_and(coalesce(r.course_id = any (v_courses), false))
                or (p_change and bool_or(r.own and coalesce(r.course_id = any (v_courses), false))))
      -- A student they only had in those classes.
      or exists (
           select 1 from public.class_enrollments e join public.classes c on c.id = e.class_id
            where e.student_id = any (v_ids) and c.teacher_id = p_teacher_id
            group by e.student_id having bool_and(c.course_id = any (v_courses)));
end;
$$;
revoke all on function private.any_given_away(uuid, jsonb, boolean) from public, anon, authenticated, service_role;

-- Teacher functions that stay with the owner (co-teachers can't use them), but
-- are about one class or something in it.
do $$
declare
  v_name text;
  v_refs text;
begin
  for v_name in
    select p.proname from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.prosrc ~ 'private\.require_role\(''teacher''\)' and p.prosrc !~ 'staff_periods|class_staff'
       and p.pronargs > 0 and p.proargtypes::oid[] && array['uuid'::regtype::oid, 'uuid[]'::regtype::oid, 'jsonb'::regtype::oid]
       and p.proname !~ '^admin_' loop
    select string_agg(quote_ident(p.proargnames[a.i]), ', ' order by a.i) into v_refs
      from pg_proc p, generate_subscripts(p.proargnames, 1) a(i)
     where p.pronamespace = 'public'::regnamespace and p.proname = v_name and a.i <= p.pronargs
       and p.proargtypes[a.i - 1] in ('uuid'::regtype, 'uuid[]'::regtype, 'jsonb'::regtype);
    perform pg_temp.change('public.' || v_name, 'private.require_role(''teacher'')', format('private.require_still_teacher(jsonb_build_array(%s))', v_refs));
  end loop;
end;
$$;

create function private.require_still_teacher(p_refs jsonb)
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  if private.any_given_away(v_uid, p_refs) then
    perform private.deny();
  end if;
  return v_uid;
end;
$$;
revoke all on function private.require_still_teacher(jsonb) from public, anon, authenticated, service_role;

-- The class's own teachers: its owner isn't one of them anymore.
select pg_temp.change('public.class_access', 'if v_owner = v_uid then', 'if v_owner = v_uid and p_course_id <> all (private.given_away_course_ids()) then');
select pg_temp.change('public.class_teachers', '''-infinity''::timestamptz as added_at', '''-infinity''::timestamptz as added_at
              where not exists (select 1 from public.classes_given_away g where g.course_id = p_course_id)');
select pg_temp.change('public.hand_over_class', '(p_teacher_id = v_owner or', '(p_teacher_id = v_owner and not exists (select 1 from public.classes_given_away g where g.course_id = p_course_id) or');
select pg_temp.change('public.add_class_teacher', '  if p_teacher_id = v_owner or exists', '  if p_teacher_id = v_owner and exists (select 1 from public.classes_given_away g where g.course_id = p_course_id) then
    raise exception ''mastery_lab: that teacher had this class before, so the school office has to move it back'' using errcode = ''22023'';
  end if;
  if p_teacher_id = v_owner or exists');

-- Admin › People names the teacher a class has now.
select pg_temp.change('public.admin_people', 'select co.teacher_id as id,', 'select private.main_teacher(co.id) as id,');
select pg_temp.change('public.admin_person', 't.id = co.teacher_id', 't.id = private.main_teacher(co.id)');
select pg_temp.change('public.admin_person', 'co.teacher_id = p.id', 'private.main_teacher(co.id) = p.id');
-- So do School years, New classes and next year's list.
select pg_temp.change('public.admin_closing', 'p.id = co.teacher_id', 'p.id = private.main_teacher(co.id)');
select pg_temp.change('public.admin_closing', 't.id = co.teacher_id', 't.id = private.main_teacher(co.id)');
select pg_temp.change('private.year_left', 'p.id = co.teacher_id', 'p.id = private.main_teacher(co.id)');
select pg_temp.change('public.admin_years', 'count(distinct co.teacher_id)', 'count(distinct private.main_teacher(co.id))');
select pg_temp.change('public.admin_start_list', 'co.quarters, co.teacher_id,', 'co.quarters, private.main_teacher(co.id),');
select pg_temp.change('public.admin_start_list', 'p.id = co.teacher_id', 'p.id = private.main_teacher(co.id)');
select pg_temp.change('public.admin_year_classes', '''teacher_id'', co.teacher_id', '''teacher_id'', p.id');
select pg_temp.change('public.admin_year_classes', 'p.id = co.teacher_id', 'p.id = private.main_teacher(co.id)');
-- A new period for a teacher never goes into a class they gave away.
select pg_temp.change('private.make_class', 'where co.teacher_id = p_teacher_id and', 'where co.teacher_id = p_teacher_id and not exists (select 1 from public.classes_given_away g where g.course_id = co.id) and');

drop function pg_temp.change(text, text, text, integer);

-- ---------------------------------------------------------------------------
-- 3. Moving a class
-- ---------------------------------------------------------------------------

-- A test going on in a class: someone hasn't handed in, and still has time.
create function private.test_going_on(p_course_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object('period', coalesce(nullif(btrim(c.section), ''), c.name), 'title', t.title, 'until', max(at.deadline_at))
    from public.classes c
    join public.assessment_attempts at on at.class_id = c.id and at.status = 'in_progress' and not at.practice and at.deadline_at > now()
    join public.assessment_assignments aa on aa.id = at.assignment_id
    join public.assessments t on t.id = aa.assessment_id
   where c.course_id = p_course_id and not private.is_test_student(at.student_id)
   group by c.id, t.id order by max(at.deadline_at) desc limit 1;
$$;
revoke all on function private.test_going_on(uuid) from public, anon, authenticated, service_role;

-- The classes of a school year (this one if left out), for Admin › Classes.
create function public.admin_classes(p_school_year text default null, p_search text default null, p_teacher_id uuid default null, p_limit integer default 50)
returns jsonb
language plpgsql
stable security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_role('admin');
  v_year  text := private.require_school_year(coalesce(p_school_year, private.current_school_year()));
  v_words text[] := regexp_split_to_array(nullif(lower(btrim(left(coalesce(p_search, ''), 200))), ''), '\s+');
begin
  if p_limit is null or p_limit not between 1 and 500 then
    raise exception 'mastery_lab: ask for 1 to 500 rows' using errcode = '22023';
  end if;
  return (
    with mine as materialized (
      select co.id, co.name, co.runs, co.quarters, co.closed_at, p.id as teacher_id, p.display_name as teacher,
             exists (select 1 from public.sign_in_state s where s.user_id = p.id and s.off_at is not null) as teacher_off
        from public.courses co join public.profiles p on p.id = private.main_teacher(co.id)
       where co.school_year = v_year and co.archived_at is null),
    found as materialized (
      select m.* from mine m
       where (p_teacher_id is null or m.teacher_id = p_teacher_id)
         and (v_words is null or not exists (select 1 from unnest(v_words) w where strpos(lower(m.name || ' ' || m.teacher), w) = 0))),
    page as materialized (select f.id from found f order by lower(f.name), lower(f.teacher), f.id limit p_limit),
    -- The page, and every class whose teacher can't sign in (for its banner).
    shown as materialized (
      select g.*, exists (select 1 from page p where p.id = g.id) as listed, jsonb_build_object(
          'id', g.id, 'name', g.name, 'runs', g.runs, 'quarters', to_jsonb(g.quarters), 'closed', g.closed_at is not null, 'teacher_id', g.teacher_id, 'teacher', g.teacher, 'teacher_off', g.teacher_off,
          'periods', (select coalesce(jsonb_agg(coalesce(nullif(btrim(c.section), ''), c.name) order by c.created_at, c.section, c.id), '[]'::jsonb)
                        from public.classes c where c.course_id = g.id and c.archived_at is null),
          'students', (select count(distinct e.student_id) from public.classes c join public.class_enrollments e on e.class_id = c.id and e.status = 'active'
                        where c.course_id = g.id and c.archived_at is null and not private.is_test_student(e.student_id)),
          'last_used', (select greatest(
                          (select max(a.started_at) from public.practice_attempts a where a.class_id in (select c.id from public.classes c where c.course_id = g.id)),
                          (select max(a.started_at) from public.assessment_attempts a where a.class_id in (select c.id from public.classes c where c.course_id = g.id)),
                          (select max(v.handed_in_at) from public.hand_in_versions v where v.class_id in (select c.id from public.classes c where c.course_id = g.id)))),
          'test', private.test_going_on(g.id)) as row
        from mine g where g.teacher_off or g.id in (select p.id from page p))
    select jsonb_build_object(
      'year', v_year,
      'total', (select count(*) from found),
      'teachers', (select coalesce(jsonb_agg(jsonb_build_object('id', x.teacher_id, 'name', x.teacher)
                                             order by lower(regexp_replace(x.teacher, '^.*\s', '')), lower(x.teacher), x.teacher_id), '[]'::jsonb)
                     from (select distinct m.teacher_id, m.teacher from mine m) x),
      'need_teacher', (select coalesce(jsonb_agg(w.row order by lower(w.name), lower(w.teacher), w.id), '[]'::jsonb) from shown w where w.teacher_off),
      'classes', (select coalesce(jsonb_agg(w.row order by lower(w.name), lower(w.teacher), w.id), '[]'::jsonb) from shown w where w.listed)));
end;
$$;

-- Everyone who can be given a class, with what they teach this year.
create function public.admin_teachers()
returns jsonb
language plpgsql
stable security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('admin');
begin
  return (
    select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.display_name, 'classes', coalesce(x.classes, 0), 'students', coalesce(x.students, 0))
                              order by lower(regexp_replace(p.display_name, '^.*\s', '')), lower(p.display_name), p.id), '[]'::jsonb)
      from public.profiles p
      join public.user_roles r on r.user_id = p.id and r.role = 'teacher'
      left join (select private.main_teacher(co.id) as id, count(distinct co.id) as classes,
                        count(distinct e.student_id) filter (where not private.is_test_student(e.student_id)) as students
                   from public.courses co
                   left join public.classes c on c.course_id = co.id and c.archived_at is null
                   left join public.class_enrollments e on e.class_id = c.id and e.status = 'active'
                  where co.archived_at is null and co.school_year = private.current_school_year() group by 1) x on x.id = p.id
     where not exists (select 1 from public.sign_in_state s where s.user_id = p.id and s.off_at is not null));
end;
$$;

-- What an owner keeps of a class they give away: its units, questions and
-- settings, as an archived class with no periods. They can copy from it.
create function private.keep_copy(p_course_id uuid)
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
  insert into public.courses (teacher_id, name, subject, school_year, runs, quarters)
  select co.teacher_id, left(co.name, 113) || ' (copy)', co.subject, co.school_year, co.runs, co.quarters from public.courses co where co.id = p_course_id
  returning id into v_id;
  v_copy := (private.copy_course(p_course_id, v_id, null, false) ->> 'copy_id')::uuid;
  update public.courses co set archived_at = now() where co.id = v_id;
  return v_copy;
end;
$$;

-- Undoing the move takes the copy away again, unless its teacher has already used or changed it.
create function private.drop_kept_copy(p_copy_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_course uuid := (select k.course_id from public.class_copies k where k.id = p_copy_id);
begin
  if exists (select 1 from public.courses co where co.id = v_course and co.archived_at is null)
     or exists (select 1 from public.class_copies k where k.from_id = v_course) then
    return;
  end if;
  perform private.undo_copy(p_copy_id);
  delete from public.courses co where co.id = v_course;
exception when object_not_in_prerequisite_state or foreign_key_violation or restrict_violation then
  -- They keep it.
end;
$$;

-- Gives one class to a teacher. The caller has checked who may.
create function private.set_main_teacher(p_course_id uuid, p_teacher_id uuid, p_by uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_owner uuid := (select co.teacher_id from public.courses co where co.id = p_course_id);
begin
  -- Whoever has it now, and the new teacher if they helped with it.
  update public.class_staff s set ended_at = now()
   where s.course_id = p_course_id and s.ended_at is null and (s.role = 'main' or s.teacher_id = p_teacher_id);
  delete from public.grading_now g using public.activities a where a.id = g.activity_id and a.course_id = p_course_id;
  if p_teacher_id = v_owner then
    delete from public.classes_given_away g where g.course_id = p_course_id;
  else
    -- told_at: Home tells them with "is now yours", not "added you".
    insert into public.class_staff (course_id, teacher_id, role, added_by, told_at) values (p_course_id, p_teacher_id, 'main', p_by, now());
    if not exists (select 1 from public.classes_given_away g where g.course_id = p_course_id) then
      insert into public.classes_given_away (course_id, owner_id, copy_id) values (p_course_id, v_owner, private.keep_copy(p_course_id));
    end if;
  end if;
end;
$$;
revoke all on function private.set_main_teacher(uuid, uuid, uuid), private.keep_copy(uuid), private.drop_kept_copy(uuid) from public, anon, authenticated, service_role;

create function public.admin_move_classes(p_course_ids uuid[], p_teacher_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_role('admin');
  v_batch  uuid := gen_random_uuid();
  v_course record;
  v_from   uuid;
begin
  -- A closed class can change hands: whoever has it can still show it to people.
  perform private.allow_closing();
  if p_course_ids is null or cardinality(p_course_ids) not between 1 and 200 then
    raise exception 'mastery_lab: choose at least one class' using errcode = '22023';
  end if;
  if p_teacher_id is null or not private.user_has_role(p_teacher_id, 'teacher') then
    raise exception 'mastery_lab: choose a teacher at your school' using errcode = '22023';
  end if;
  if exists (select 1 from public.sign_in_state s where s.user_id = p_teacher_id and s.off_at is not null) then
    raise exception 'mastery_lab: that teacher''s sign-in is off, so turn it back on first' using errcode = '22023';
  end if;
  if (select count(distinct co.id) from public.courses co where co.id = any (p_course_ids)) <> (select count(distinct x) from unnest(p_course_ids) x) then
    perform private.deny();
  end if;
  for v_course in select co.id, co.name from public.courses co where co.id = any (p_course_ids) order by co.id for no key update loop
    v_from := private.main_teacher(v_course.id);
    if v_from = p_teacher_id then
      raise exception 'mastery_lab: that teacher already has %', v_course.name using errcode = '22023';
    end if;
    if private.test_going_on(v_course.id) is not null then
      raise exception 'mastery_lab: a period of % is taking a test right now, so try again after it ends', v_course.name using errcode = '55000';
    end if;
    perform private.set_main_teacher(v_course.id, p_teacher_id, v_uid);
    insert into public.class_moves (batch_id, course_id, from_id, to_id, moved_by) values (v_batch, v_course.id, v_from, p_teacher_id, v_uid);
  end loop;
  return v_batch;
end;
$$;

-- Puts the classes of one move back, unless something happened to one since.
create function public.admin_undo_move(p_batch_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('admin');
  v_move record;
  v_copy uuid;
begin
  perform private.allow_closing();
  perform 1 from public.courses co where co.id in (select m.course_id from public.class_moves m where m.batch_id = p_batch_id) order by co.id for no key update;
  if not exists (select 1 from public.class_moves m where m.batch_id = p_batch_id and m.undone_at is null) then
    raise exception 'mastery_lab: that move was already undone' using errcode = '22023';
  end if;
  for v_move in select m.* from public.class_moves m where m.batch_id = p_batch_id and m.undone_at is null order by m.course_id loop
    if v_move.from_id is null or not private.user_has_role(v_move.from_id, 'teacher') or private.main_teacher(v_move.course_id) is distinct from v_move.to_id
       or exists (select 1 from public.class_moves m where m.course_id = v_move.course_id and m.id > v_move.id) then
      raise exception 'mastery_lab: that class has a different teacher since then, so move it again instead' using errcode = '22023';
    end if;
    if private.test_going_on(v_move.course_id) is not null then
      raise exception 'mastery_lab: a period is taking a test right now, so try again after it ends' using errcode = '55000';
    end if;
    v_copy := (select g.copy_id from public.classes_given_away g where g.course_id = v_move.course_id);
    perform private.set_main_teacher(v_move.course_id, v_move.from_id, v_uid);
    if v_copy is not null and v_move.from_id = (select co.teacher_id from public.courses co where co.id = v_move.course_id) then
      perform private.drop_kept_copy(v_copy);
    end if;
    update public.class_moves m set undone_at = now() where m.id = v_move.id;
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Telling both teachers
-- ---------------------------------------------------------------------------

-- "2 classes are now yours" on the new teacher's Home, until they close it.
create function public.my_moved_classes()
returns jsonb
language plpgsql
stable security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', m.id, 'course_id', co.id, 'name', co.name, 'from', f.display_name, 'by', b.display_name, 'at', m.at,
             'periods', (select coalesce(jsonb_agg(coalesce(nullif(btrim(c.section), ''), c.name) order by c.created_at, c.section, c.id), '[]'::jsonb)
                           from public.classes c where c.course_id = co.id and c.archived_at is null),
             'students', (select count(distinct e.student_id) from public.classes c join public.class_enrollments e on e.class_id = c.id and e.status = 'active'
                           where c.course_id = co.id and c.archived_at is null and not private.is_test_student(e.student_id)),
             'next_test', (select jsonb_build_object('title', t.title, 'at', aa.opens_at)
                             from public.classes c join public.assessment_assignments aa on aa.class_id = c.id and aa.archived_at is null and aa.opens_at > now()
                             join public.assessments t on t.id = aa.assessment_id
                            where c.course_id = co.id and c.archived_at is null order by aa.opens_at, t.title limit 1))
             order by lower(co.name), co.id)
      from public.class_moves m
      join public.courses co on co.id = m.course_id
      left join public.profiles f on f.id = m.from_id
      left join public.profiles b on b.id = m.moved_by
     where m.to_id = v_uid and m.undone_at is null and m.seen_at is null and private.main_teacher(co.id) = v_uid
       and m.id = (select max(n.id) from public.class_moves n where n.course_id = m.course_id)), '[]'::jsonb);
end;
$$;

-- "Dismiss" there, and its Undo.
create function public.set_moves_seen(p_move_ids bigint[], p_seen boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  update public.class_moves m set seen_at = case when p_seen then now() end
   where m.id = any (p_move_ids) and m.to_id = v_uid and (m.seen_at is null) = coalesce(p_seen, false);
end;
$$;

-- News, for 14 days: the class someone got, and (without a way into it) the one they gave up.
do $$
declare
  v_def text := pg_get_functiondef('public.teacher_news_events()'::regprocedure);
  v_new text := replace(v_def, $q$return jsonb_build_object(
    'left',$q$, $q$return jsonb_build_object(
    'moves', coalesce((
      select jsonb_agg(jsonb_build_object('id', m.id, 'course', co.name, 'got', m.to_id = v_uid, 'at', m.at,
                                          'course_id', case when private.main_teacher(co.id) = v_uid then co.id end,
                                          'other', (select pr.display_name from public.profiles pr where pr.id = case when m.to_id = v_uid then m.from_id else m.to_id end)) order by m.id desc)
        from public.class_moves m join public.courses co on co.id = m.course_id
       where v_uid in (m.from_id, m.to_id) and m.undone_at is null and m.at > now() - interval '14 days'), '[]'::jsonb),
    'left',$q$);
begin
  if v_new = v_def then
    raise exception 'teacher_news_events isn''t as expected';
  end if;
  execute v_new;
end;
$$;

revoke all on function public.admin_classes(text, text, uuid, integer), public.admin_teachers(), public.admin_move_classes(uuid[], uuid), public.admin_undo_move(uuid),
  public.my_moved_classes(), public.set_moves_seen(bigint[], boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_classes(text, text, uuid, integer), public.admin_teachers(), public.admin_move_classes(uuid[], uuid), public.admin_undo_move(uuid),
  public.my_moved_classes(), public.set_moves_seen(bigint[], boolean)
  to authenticated;
