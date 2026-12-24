-- Co-teachers and helpers, part 3 (docs/co-teachers-design.md). Needs 20270902120000.
--
--   1. Adding, changing and removing a class's teachers, and handing it over.
--   2. What the app asks: who may do what in a class, and the classes shared with me.
--   3. "Your teachers", for students and observers.
--   4. Private notes about a student.
--   5. Who is grading what right now.
--
-- Undo: put back the earlier versions of the five functions changed in 3,
-- then drop what this makes.

-- ---------------------------------------------------------------------------
-- 1. A class's teachers
-- ---------------------------------------------------------------------------

-- What's asked for, checked: the role, the periods (null for every one) and the last day.
create function private.set_staff_periods(p_staff public.class_staff, p_class_ids uuid[])
returns void
language plpgsql
set search_path = ''
as $$
begin
  delete from public.class_staff_periods x where x.staff_id = p_staff.id;
  if p_staff.all_periods then
    return;
  end if;
  if coalesce(cardinality(p_class_ids), 0) = 0 then
    raise exception 'mastery_lab: choose at least one period' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_class_ids) x(id)
              where not exists (select 1 from public.classes c where c.id = x.id and c.course_id = p_staff.course_id)) then
    perform private.deny();
  end if;
  insert into public.class_staff_periods (staff_id, class_id) select distinct p_staff.id, x.id from unnest(p_class_ids) x(id);
end;
$$;

create function private.check_staff_choices(p_course_id uuid, p_role text, p_last_day date)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_role is null or p_role not in ('co_teacher', 'helper') then
    raise exception 'mastery_lab: choose co-teacher or helper' using errcode = '22023';
  end if;
  if p_last_day < private.star_school_day(p_course_id) then
    raise exception 'mastery_lab: choose a last day that hasn''t passed' using errcode = '22023';
  end if;
end;
$$;

create function public.add_class_teacher(p_course_id uuid, p_teacher_id uuid, p_role text, p_class_ids uuid[], p_last_day date, p_show_name boolean)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid := private.act_main_teacher(p_course_id);
  v_new   public.class_staff;
begin
  perform private.lock_own_course(p_course_id, v_owner);
  perform private.check_staff_choices(p_course_id, p_role, p_last_day);
  if p_teacher_id is null or not private.user_has_role(p_teacher_id, 'teacher') then
    raise exception 'mastery_lab: choose a teacher at your school' using errcode = '22023';
  end if;
  -- Someone whose last day has passed can be added again.
  update public.class_staff s set ended_at = now()
   where s.course_id = p_course_id and s.teacher_id = p_teacher_id and s.ended_at is null and s.last_day < private.star_school_day(p_course_id);
  if p_teacher_id = v_owner or exists (select 1 from public.class_staff s where s.course_id = p_course_id and s.teacher_id = p_teacher_id and s.ended_at is null) then
    raise exception 'mastery_lab: that person already teaches this class' using errcode = '23505';
  end if;
  insert into public.class_staff (course_id, teacher_id, role, all_periods, last_day, show_name, added_by)
  values (p_course_id, p_teacher_id, p_role, p_class_ids is null, p_last_day, coalesce(p_show_name, true), (select auth.uid()))
  returning * into v_new;
  perform private.set_staff_periods(v_new, p_class_ids);
  return v_new.id;
end;
$$;

-- One person's line, for the main teacher to change. The main teacher's own can't be.
create function private.lock_staff(p_staff_id uuid)
returns public.class_staff
language plpgsql
set search_path = ''
as $$
declare
  v_course uuid := (select s.course_id from public.class_staff s where s.id = p_staff_id);
  v        public.class_staff;
begin
  perform private.lock_own_course(v_course, private.act_main_teacher(v_course));
  select * into v from public.class_staff s where s.id = p_staff_id and s.ended_at is null and s.role <> 'main';
  if v.id is null then
    perform private.deny();
  end if;
  return v;
end;
$$;

create function public.change_class_teacher(p_staff_id uuid, p_role text, p_class_ids uuid[], p_last_day date, p_show_name boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.class_staff := private.lock_staff(p_staff_id);
begin
  perform private.check_staff_choices(v.course_id, p_role, p_last_day);
  update public.class_staff s
     set role = p_role, all_periods = p_class_ids is null, last_day = p_last_day, show_name = coalesce(p_show_name, true)
   where s.id = v.id returning * into v;
  perform private.set_staff_periods(v, p_class_ids);
end;
$$;

-- What they scored, wrote and added stays.
create function public.remove_class_teacher(p_staff_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.class_staff := private.lock_staff(p_staff_id);
begin
  update public.class_staff s set ended_at = now() where s.id = v.id;
  delete from public.grading_now g using public.activities a
   where g.teacher_id = v.teacher_id and a.id = g.activity_id and a.course_id = v.course_id;
end;
$$;

create function public.leave_class(p_course_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  update public.class_staff s set ended_at = now()
   where s.course_id = p_course_id and s.teacher_id = v_uid and s.ended_at is null and s.role <> 'main';
  if not found then
    perform private.deny();
  end if;
  delete from public.grading_now g using public.activities a where g.teacher_id = v_uid and a.id = g.activity_id and a.course_id = p_course_id;
end;
$$;

-- Makes someone who already teaches the class its main teacher. The one before
-- becomes a co-teacher. The rows of the class keep the owner they have.
create function public.hand_over_class(p_course_id uuid, p_teacher_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid := private.act_main_teacher(p_course_id);
begin
  perform private.lock_own_course(p_course_id, v_owner);
  if p_teacher_id is null or p_teacher_id = private.main_teacher(p_course_id)
     or not (p_teacher_id = v_owner or exists (select 1 from private.staff_periods(p_teacher_id) p where p.course_id = p_course_id)) then
    perform private.deny();
  end if;
  update public.class_staff s set role = 'co_teacher' where s.course_id = p_course_id and s.role = 'main' and s.ended_at is null;
  if p_teacher_id <> v_owner then
    delete from public.class_staff_periods x using public.class_staff s
     where s.id = x.staff_id and s.course_id = p_course_id and s.teacher_id = p_teacher_id and s.ended_at is null;
    update public.class_staff s set role = 'main', all_periods = true, last_day = null, show_name = true
     where s.course_id = p_course_id and s.teacher_id = p_teacher_id and s.ended_at is null;
  end if;
end;
$$;

create function public.dismiss_class_notice(p_course_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.class_staff s set told_at = now()
   where s.course_id = p_course_id and s.teacher_id = private.require_role('teacher') and s.ended_at is null and s.told_at is null;
$$;

create function public.set_class_work_on_home(p_course_id uuid, p_on boolean)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.class_staff s set work_on_home = coalesce(p_on, true)
   where s.course_id = p_course_id and s.teacher_id = private.require_role('teacher') and s.ended_at is null;
$$;

-- ---------------------------------------------------------------------------
-- 2. What the app asks
-- ---------------------------------------------------------------------------

-- What the caller may do in a class. Null: they don't teach it.
create function public.class_access(p_course_id uuid)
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
  if v_owner = v_uid then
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

-- Everyone who teaches a class, the main teacher first, for its settings.
create function public.class_teachers(p_course_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_owner uuid := private.require_course_teacher(p_course_id);
  v_main  uuid := private.main_teacher(p_course_id);
begin
  return (
    select jsonb_agg(jsonb_build_object('staff_id', x.staff_id, 'teacher_id', x.teacher_id, 'name', p.display_name, 'role', x.role, 'all_periods', x.all_periods,
                                        'class_ids', x.class_ids, 'last_day', x.last_day, 'ended', x.ended, 'show_name', x.show_name,
                                        'you', x.teacher_id = (select auth.uid()), 'made_class', x.teacher_id = v_owner)
                     order by x.role <> 'main', x.ended, x.added_at)
      from (select null::uuid as staff_id, v_owner as teacher_id, case when v_main = v_owner then 'main' else 'co_teacher' end as role, true as all_periods,
                   '[]'::jsonb as class_ids, null::date as last_day, false as ended, true as show_name, '-infinity'::timestamptz as added_at
            union all
            select s.id, s.teacher_id, s.role, s.all_periods,
                   coalesce((select jsonb_agg(sp.class_id) from public.class_staff_periods sp where sp.staff_id = s.id), '[]'::jsonb),
                   s.last_day, coalesce(s.last_day < private.star_school_day(p_course_id), false), s.show_name, s.added_at
              from public.class_staff s where s.course_id = p_course_id and s.ended_at is null) x
      join public.profiles p on p.id = x.teacher_id);
end;
$$;

-- The classes other teachers have shared with me.
create function public.my_shared_classes()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'course_id', co.id, 'name', co.name, 'subject', co.subject, 'school_year', co.school_year, 'color', co.color, 'archived_at', co.archived_at,
             'owner_id', co.teacher_id, 'main', pr.display_name, 'role', s.role, 'all_periods', s.all_periods, 'last_day', s.last_day,
             'work_on_home', s.work_on_home, 'told', s.told_at is not null, 'added_by', ab.display_name,
             'periods', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'label', coalesce(nullif(btrim(c.section), ''), c.name), 'archived_at', c.archived_at,
                                                    'students', (select count(*) from public.class_enrollments e where e.class_id = c.id and e.status = 'active'
                                                                    and not private.is_test_student(e.student_id)))
                                                   order by c.section, c.id)
                                    from public.classes c
                                   where c.course_id = co.id and c.id in (select p.class_id from private.staff_periods(v_uid) p)), '[]'::jsonb))
             order by co.name, co.id)
      from public.class_staff s
      join public.courses co on co.id = s.course_id
      join public.profiles pr on pr.id = private.main_teacher(co.id)
      left join public.profiles ab on ab.id = s.added_by
     where s.teacher_id = v_uid and s.id in (select p.staff_id from private.staff_periods(v_uid) p)), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. "Your teachers"
-- ---------------------------------------------------------------------------

-- How to reach one of a class's teachers. A co-teacher uses the details they gave for all their classes.
create function private.teacher_card(p_course_id uuid, p_teacher_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
           'name', p.display_name,
           'email', nullif(coalesce(t.email, u.email), ''),
           'room', coalesce(t.room, ''),
           'office_hours', coalesce(t.office_hours, ''),
           'booking_url', t.booking_url,
           'note_html', coalesce(t.note_html, ''))
    from public.profiles p
    left join auth.users u on u.id = p.id
    left join lateral (
      select x.* from public.teacher_contacts x
       where x.teacher_id = p.id and (x.course_id = p_course_id or x.course_id is null)
       order by x.course_id is null
       limit 1) t on true
   where p.id = p_teacher_id;
$$;

create or replace function private.contact_of(p_course_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select private.teacher_card(p_course_id, private.main_teacher(p_course_id));
$$;

-- The class's other teachers whose names are shown, for students in these periods.
create function private.other_teacher_cards(p_course_id uuid, p_class_ids uuid[])
returns jsonb
language sql
stable
set search_path = ''
as $$
  -- A helper is a name: families write to the teachers.
  select coalesce(jsonb_agg(case when x.role = 'helper' then (select jsonb_build_object('name', p.display_name) from public.profiles p where p.id = x.teacher_id)
                                 else private.teacher_card(p_course_id, x.teacher_id) end
                            || jsonb_build_object('role', x.role, 'periods', case when not x.all_periods then x.periods end)
                            order by x.role <> 'co_teacher', x.added_at), '[]'::jsonb)
    from (select co.teacher_id, 'co_teacher' as role, true as all_periods, null::jsonb as periods, '-infinity'::timestamptz as added_at
            from public.courses co where co.id = p_course_id and private.main_teacher(co.id) <> co.teacher_id
          union all
          select s.teacher_id, s.role, s.all_periods,
                 (select jsonb_agg(coalesce(nullif(btrim(c.section), ''), c.name) order by c.section, c.id)
                    from public.class_staff_periods sp join public.classes c on c.id = sp.class_id where sp.staff_id = s.id and c.id = any (p_class_ids)),
                 s.added_at
            from public.class_staff s
           where s.course_id = p_course_id and s.ended_at is null and s.show_name and s.role <> 'main'
             and (s.last_day is null or s.last_day >= private.star_school_day(p_course_id))
             and (s.all_periods or exists (select 1 from public.class_staff_periods sp where sp.staff_id = s.id and sp.class_id = any (p_class_ids)))) x;
$$;

create function pg_temp.change(p_function text, p_old text, p_new text)
returns void
language plpgsql
as $$
declare
  v_def text;
begin
  select pg_get_functiondef(p.oid) into strict v_def from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname || '.' || p.proname = p_function;
  if (length(v_def) - length(replace(v_def, p_old, ''))) / length(p_old) <> 1 then
    raise exception '% isn''t as expected: % should be there once', p_function, p_old;
  end if;
  execute replace(v_def, p_old, p_new);
end;
$$;

select pg_temp.change('public.my_class_overview', 'private.class_overview(p_course_id, v_uid, v_periods)',
  'private.class_overview(p_course_id, v_uid, v_periods) || jsonb_build_object(''teachers'', private.other_teacher_cards(p_course_id, v_periods))');
select pg_temp.change('public.family_class_overview', '''student'', (select', '''teachers'', private.other_teacher_cards(p_course_id, v_periods), ''student'', (select');

-- Setting up the Overview: someone who helps sees and changes their own details.
select pg_temp.change('public.class_overview_setup', '''contact'', private.contact_of(p_course_id)',
  '''contact'', private.teacher_card(p_course_id, (select auth.uid())), ''others'', private.other_teacher_cards(p_course_id, v_periods), ''main'', private.main_teacher(p_course_id) = (select auth.uid()), ''main_contact'', private.contact_of(p_course_id)');
select pg_temp.change('public.class_overview_setup', 'u.id = v_uid', 'u.id = (select auth.uid())');
select pg_temp.change('public.class_overview_setup', 't.teacher_id = v_uid and (t.course_id', 't.teacher_id = (select auth.uid()) and (t.course_id');
select pg_temp.change('public.class_overview_setup', 't.teacher_id = v_uid and t.course_id <>', 't.teacher_id = (select auth.uid()) and t.course_id <>');
select pg_temp.change('public.save_teacher_contact', 'perform private.lock_own_course(p_course_id, v_uid);',
  '-- Someone who helps with the class has one set of details, for every class.
  if private.act_teacher(''see'', jsonb_build_array(p_course_id)) = v_uid then
    perform private.lock_own_course(p_course_id, v_uid);
  else
    p_everywhere := true;
  end if;');
select pg_temp.change('public.save_teacher_contact', 'delete from public.teacher_contacts t where t.teacher_id = v_uid;',
  'delete from public.teacher_contacts t where t.teacher_id = v_uid
       and (t.course_id is null or exists (select 1 from public.courses co where co.id = p_course_id and co.teacher_id = v_uid));');
drop function pg_temp.change(text, text, text);

-- The main teacher's name for each of a student's classes.
create function public.my_class_teachers()
returns table (course_id uuid, name text)
language sql
stable
security definer
set search_path = ''
as $$
  select x.course_id, p.display_name
    from (select distinct c.course_id from public.class_enrollments e join public.classes c on c.id = e.class_id
           where e.student_id = (select auth.uid())) x
    join public.profiles p on p.id = private.main_teacher(x.course_id);
$$;

-- ---------------------------------------------------------------------------
-- 4. Private notes
-- ---------------------------------------------------------------------------

create table public.student_notes (
  id          uuid primary key default gen_random_uuid(),
  course_id   uuid not null references public.courses (id) on delete cascade,
  student_id  uuid not null references public.profiles (id) on delete cascade,
  author_id   uuid not null references public.profiles (id) on delete cascade,
  body        text not null check (char_length(btrim(body)) between 1 and 2000),
  -- Off: only the author. On: the class's teachers. Never the student or observers.
  shared      boolean not null default false,
  created_at  timestamptz not null default now()
);
create index student_notes_class_idx on public.student_notes (course_id, student_id);
create index student_notes_student_idx on public.student_notes (student_id);
create index student_notes_author_idx on public.student_notes (author_id);

-- "Show while I grade": each person's own choice.
create table public.student_note_pins (
  note_id     uuid not null references public.student_notes (id) on delete cascade,
  teacher_id  uuid not null references public.profiles (id) on delete cascade,
  primary key (note_id, teacher_id)
);
create index student_note_pins_teacher_idx on public.student_note_pins (teacher_id);

-- Read only through the functions below, so no page can show a note by mistake.
alter table public.student_notes enable row level security;
alter table public.student_note_pins enable row level security;
revoke all on public.student_notes, public.student_note_pins from public, anon, authenticated;
create policy student_notes_none on public.student_notes for select to authenticated using (false);
create policy leave_out_test_student on public.student_notes as restrictive for select to authenticated
  using (student_id is null or student_id <> all ((select private.left_out_students())::uuid[]));
create policy student_note_pins_none on public.student_note_pins for select to authenticated using (false);

-- The class's notes the caller may read, once they're known to teach the student.
create function private.notes_for_me(p_course_id uuid, p_student_id uuid)
returns setof public.student_notes
language sql
stable
set search_path = ''
as $$
  select n.* from public.student_notes n
   where n.course_id = p_course_id and (p_student_id is null or n.student_id = p_student_id)
     and (n.author_id = (select auth.uid()) or n.shared)
     and private.may_see_student(p_course_id, n.student_id);
$$;

-- The caller teaches this student in this class.
create function private.require_student_teacher(p_course_id uuid, p_student_id uuid)
returns uuid
language plpgsql
stable
set search_path = ''
as $$
begin
  perform private.require_course_teacher(p_course_id, 'see', p_student_id);
  if private.is_test_student(p_student_id)
     or not exists (select 1 from public.class_enrollments e join public.classes c on c.id = e.class_id
                     where c.course_id = p_course_id and e.student_id = p_student_id) then
    perform private.deny();
  end if;
  return (select auth.uid());
end;
$$;

create function public.student_notes_of(p_course_id uuid, p_student_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_student_teacher(p_course_id, p_student_id);
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', n.id, 'body', n.body, 'shared', n.shared, 'created_at', n.created_at, 'mine', n.author_id = v_uid, 'author', p.display_name,
                                        'pinned', exists (select 1 from public.student_note_pins x where x.note_id = n.id and x.teacher_id = v_uid))
                     order by n.created_at desc, n.id)
      from private.notes_for_me(p_course_id, p_student_id) n join public.profiles p on p.id = n.author_id), '[]'::jsonb);
end;
$$;

-- How many notes the caller can read on each student, for the class's student list.
create function public.student_note_counts(p_course_id uuid)
returns table (student_id uuid, notes integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_course_teacher(p_course_id);
  return query select n.student_id, count(*)::integer from private.notes_for_me(p_course_id, null) n group by n.student_id;
end;
$$;

-- The notes the caller wants beside a student's work while grading it.
create function public.notes_while_grading(p_course_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_course_teacher(p_course_id);
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', n.id, 'student_id', n.student_id, 'body', n.body, 'shared', n.shared, 'created_at', n.created_at,
                                        'mine', n.author_id = (select auth.uid()), 'author', p.display_name) order by n.created_at desc, n.id)
      from private.notes_for_me(p_course_id, null) n
      join public.student_note_pins x on x.note_id = n.id and x.teacher_id = (select auth.uid())
      join public.profiles p on p.id = n.author_id), '[]'::jsonb);
end;
$$;

-- p_written_at puts a deleted note back with the time it had.
create function public.add_student_note(p_course_id uuid, p_student_id uuid, p_body text, p_shared boolean, p_pinned boolean default false, p_written_at timestamptz default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_student_teacher(p_course_id, p_student_id);
  v_id  uuid;
begin
  if char_length(btrim(coalesce(p_body, ''))) not between 1 and 2000 then
    raise exception 'mastery_lab: a note is up to 2,000 characters' using errcode = '22023';
  end if;
  if (select count(*) from public.student_notes n where n.course_id = p_course_id and n.student_id = p_student_id and n.author_id = v_uid) >= 200 then
    raise exception 'mastery_lab: that''s a lot of notes. Delete one you don''t need first' using errcode = '22023';
  end if;
  insert into public.student_notes (course_id, student_id, author_id, body, shared, created_at)
  values (p_course_id, p_student_id, v_uid, btrim(p_body), coalesce(p_shared, false), least(coalesce(p_written_at, now()), now()))
  returning id into v_id;
  if p_pinned then
    insert into public.student_note_pins (note_id, teacher_id) values (v_id, v_uid);
  end if;
  return v_id;
end;
$$;

-- Its author's to delete, and gone for good.
create function public.delete_student_note(p_note_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  delete from public.student_notes n where n.id = p_note_id and n.author_id = v_uid;
  if not found then
    perform private.deny();
  end if;
end;
$$;

create function public.show_note_while_grading(p_note_id uuid, p_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v     public.student_notes;
begin
  select * into v from public.student_notes n where n.id = p_note_id;
  if v.id is null or not exists (select 1 from private.notes_for_me(v.course_id, v.student_id) n where n.id = v.id) then
    perform private.deny();
  end if;
  if coalesce(p_on, false) then
    insert into public.student_note_pins (note_id, teacher_id) values (v.id, v_uid) on conflict do nothing;
  else
    delete from public.student_note_pins x where x.note_id = v.id and x.teacher_id = v_uid;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Who is grading what right now
-- ---------------------------------------------------------------------------

-- One line for each person: the student's work they have open. Good for 90
-- seconds; the grader says it again every 30, only in a class more than one person teaches.
create table public.grading_now (
  teacher_id   uuid primary key references public.profiles (id) on delete cascade,
  activity_id  uuid not null references public.activities (id) on delete cascade,
  student_id   uuid not null references public.profiles (id) on delete cascade,
  seen_at      timestamptz not null default now()
);
create index grading_now_activity_idx on public.grading_now (activity_id);
create index grading_now_student_idx on public.grading_now (student_id);
alter table public.grading_now enable row level security;
revoke all on public.grading_now from public, anon, authenticated;
create policy grading_now_none on public.grading_now for select to authenticated using (false);
create policy leave_out_test_student on public.grading_now as restrictive for select to authenticated
  using (student_id is null or student_id <> all ((select private.left_out_students())::uuid[]));

-- Says which student's work the caller has open (null: none now), and gives
-- back what the others have open on the same item.
create function public.grading_open(p_activity_id uuid, p_student_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := (select auth.uid());
  v_owner uuid := private.act_teacher('grade', jsonb_build_array(p_activity_id, p_student_id));
  v_course uuid;
begin
  select a.course_id into v_course from public.activities a where a.id = p_activity_id and a.teacher_id = v_owner;
  if v_course is null or (p_student_id is not null and not exists (
       select 1 from public.class_enrollments e join public.classes c on c.id = e.class_id where c.course_id = v_course and e.student_id = p_student_id)) then
    perform private.deny();
  end if;
  if p_student_id is null then
    delete from public.grading_now g where g.teacher_id = v_uid;
  else
    insert into public.grading_now as g (teacher_id, activity_id, student_id) values (v_uid, p_activity_id, p_student_id)
    on conflict (teacher_id) do update set activity_id = excluded.activity_id, student_id = excluded.student_id, seen_at = now();
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('student_id', g.student_id, 'name', p.display_name) order by g.seen_at)
      from public.grading_now g join public.profiles p on p.id = g.teacher_id
     where g.activity_id = p_activity_id and g.teacher_id <> v_uid and g.seen_at > now() - interval '90 seconds'
       and private.may_see_student(v_course, g.student_id)), '[]'::jsonb);
end;
$$;

-- Names for "who graded this", from ids on the class's own rows.
create function public.class_teacher_names(p_course_id uuid)
returns table (id uuid, name text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_owner uuid := private.require_course_teacher(p_course_id);
begin
  return query
    select p.id, p.display_name from public.profiles p
     where p.id = v_owner or p.id in (select s.teacher_id from public.class_staff s where s.course_id = p_course_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. A hand-in score's history
-- ---------------------------------------------------------------------------

-- Every score a hand-in was given, and who gave it. The grader saves as they
-- type, so one person's changes within ten minutes are one line. Read with
-- hand_in_history only; it goes when the hand-in does. In a group, a student's
-- own score (member_total) is the one that counts.
create table public.hand_in_score_log (
  id          bigint generated always as identity primary key,
  version_id  uuid not null references public.hand_in_versions (id) on delete cascade,
  -- Null: the account is gone.
  done_by     uuid references public.profiles (id) on delete set null,
  -- Null: the score was taken away.
  total       numeric(7,2),
  logged_at   timestamptz not null default now()
);
create index hand_in_score_log_version_idx on public.hand_in_score_log (version_id, id);
create index hand_in_score_log_done_by_idx on public.hand_in_score_log (done_by);
alter table public.hand_in_score_log enable row level security;
revoke all on public.hand_in_score_log from anon, authenticated;

create function private.tg_hand_in_score_log()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_was  numeric := case when tg_op = 'UPDATE' then coalesce(old.member_total, old.total) end;
  v_now  numeric := coalesce(new.member_total, new.total);
  v_last public.hand_in_score_log;
begin
  if v_now is not distinct from v_was then
    return null;
  end if;
  -- Scored before there was a history: its first line is that score.
  if v_was is not null and not exists (select 1 from public.hand_in_score_log l where l.version_id = new.version_id) then
    insert into public.hand_in_score_log (version_id, done_by, total, logged_at)
    values (new.version_id, coalesce(old.done_by, old.teacher_id), v_was, coalesce(old.graded_at, old.updated_at));
  end if;
  select * into v_last from public.hand_in_score_log l where l.version_id = new.version_id order by l.id desc limit 1;
  if v_last.done_by = new.done_by and v_last.logged_at > now() - interval '10 minutes' then
    update public.hand_in_score_log l set total = v_now, logged_at = now() where l.id = v_last.id;
  elsif v_now is not null or v_last.id is not null then
    insert into public.hand_in_score_log (version_id, done_by, total) values (new.version_id, new.done_by, v_now);
  end if;
  return null;
end;
$$;
create trigger hand_in_score_log after insert or update of total, member_total on public.hand_in_grades
  for each row execute function private.tg_hand_in_score_log();

-- Oldest first. A score from before there was a history shows as its one line.
create function public.hand_in_history(p_version_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_owner uuid := private.act_teacher('see', jsonb_build_array(p_version_id));
begin
  if not exists (select 1 from public.hand_in_versions v where v.id = p_version_id and v.teacher_id = v_owner) then
    perform private.deny();
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', x.done_by, 'name', p.display_name, 'total', x.total, 'at', x.logged_at) order by x.at_id)
      from (select l.id as at_id, l.done_by, l.total, l.logged_at from public.hand_in_score_log l where l.version_id = p_version_id
            union all
            select 0, coalesce(g.done_by, g.teacher_id), coalesce(g.member_total, g.total), coalesce(g.graded_at, g.updated_at) from public.hand_in_grades g
             where g.version_id = p_version_id and g.total is not null and not exists (select 1 from public.hand_in_score_log l where l.version_id = p_version_id)) x
      left join public.profiles p on p.id = x.done_by), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

revoke all on function
  private.tg_hand_in_score_log(), private.set_staff_periods(public.class_staff, uuid[]), private.check_staff_choices(uuid, text, date), private.lock_staff(uuid),
  private.teacher_card(uuid, uuid), private.other_teacher_cards(uuid, uuid[]), private.notes_for_me(uuid, uuid), private.require_student_teacher(uuid, uuid),
  public.add_class_teacher(uuid, uuid, text, uuid[], date, boolean), public.change_class_teacher(uuid, text, uuid[], date, boolean),
  public.remove_class_teacher(uuid), public.leave_class(uuid), public.hand_over_class(uuid, uuid), public.dismiss_class_notice(uuid),
  public.set_class_work_on_home(uuid, boolean), public.class_access(uuid), public.class_teachers(uuid), public.my_shared_classes(), public.my_class_teachers(),
  public.student_notes_of(uuid, uuid), public.student_note_counts(uuid), public.notes_while_grading(uuid),
  public.add_student_note(uuid, uuid, text, boolean, boolean, timestamptz), public.delete_student_note(uuid), public.show_note_while_grading(uuid, boolean),
  public.grading_open(uuid, uuid), public.class_teacher_names(uuid), public.hand_in_history(uuid)
from public, anon, authenticated, service_role;

grant execute on function
  public.add_class_teacher(uuid, uuid, text, uuid[], date, boolean), public.change_class_teacher(uuid, text, uuid[], date, boolean),
  public.remove_class_teacher(uuid), public.leave_class(uuid), public.hand_over_class(uuid, uuid), public.dismiss_class_notice(uuid),
  public.set_class_work_on_home(uuid, boolean), public.class_access(uuid), public.class_teachers(uuid), public.my_shared_classes(), public.my_class_teachers(),
  public.student_notes_of(uuid, uuid), public.student_note_counts(uuid), public.notes_while_grading(uuid),
  public.add_student_note(uuid, uuid, text, boolean, boolean, timestamptz), public.delete_student_note(uuid), public.show_note_while_grading(uuid, boolean),
  public.grading_open(uuid, uuid), public.class_teacher_names(uuid), public.hand_in_history(uuid)
to authenticated;
