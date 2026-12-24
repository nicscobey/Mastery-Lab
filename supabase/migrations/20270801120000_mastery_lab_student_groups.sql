-- Student groups (docs/some-students-design.md §4): tables and teams a teacher
-- makes, teams students pick, and lists only the teacher sees. A set belongs to
-- a class; each period has its own groups in it. A student is in one group of a
-- set at most, and can be in any number of sets.

-- -----------------------------------------------------------------------------
-- 1. Tables
-- -----------------------------------------------------------------------------

create table public.student_group_sets (
  id           uuid primary key default gen_random_uuid(),
  teacher_id   uuid not null references public.profiles (id) on delete restrict,
  course_id    uuid not null references public.courses (id) on delete cascade,
  name         text not null check (char_length(btrim(name)) between 1 and 80),
  -- 'tables': the teacher makes them. 'pick': students pick. 'list': only the teacher sees it.
  kind         text not null check (kind in ('tables', 'pick', 'list')),
  -- Students see who's in their group.
  students_see boolean not null default true,
  max_size     integer check (max_size between 2 and 30),
  pick_until   timestamptz,
  created_at   timestamptz not null default now(),
  constraint student_group_sets_list_private check (kind <> 'list' or not students_see),
  constraint student_group_sets_pick check ((kind = 'pick') = (max_size is not null) and (kind = 'pick') = (pick_until is not null))
);
create index student_group_sets_course_idx on public.student_group_sets (course_id);
create index student_group_sets_teacher_idx on public.student_group_sets (teacher_id);

create table public.student_groups (
  id         uuid primary key default gen_random_uuid(),
  set_id     uuid not null references public.student_group_sets (id) on delete cascade,
  class_id   uuid not null references public.classes (id) on delete cascade,
  name       text not null check (char_length(btrim(name)) between 1 and 80),
  position   integer not null check (position >= 1),
  unique (id, set_id, class_id)
);
create index student_groups_set_idx on public.student_groups (set_id, class_id, position);
create index student_groups_class_idx on public.student_groups (class_id);

create table public.student_group_members (
  set_id     uuid not null,
  student_id uuid not null,
  group_id   uuid not null,
  class_id   uuid not null,
  added_at   timestamptz not null default now(),
  primary key (set_id, student_id),
  foreign key (group_id, set_id, class_id) references public.student_groups (id, set_id, class_id) on delete cascade,
  foreign key (class_id, student_id) references public.class_enrollments (class_id, student_id) on delete cascade
);
create index student_group_members_group_idx on public.student_group_members (group_id);
create index student_group_members_student_idx on public.student_group_members (class_id, student_id);

-- Two students mixing never puts together. Only the teacher sees it.
create table public.student_keep_apart (
  course_id  uuid not null references public.courses (id) on delete cascade,
  teacher_id uuid not null references public.profiles (id) on delete restrict,
  student_a  uuid not null references public.profiles (id) on delete cascade,
  student_b  uuid not null references public.profiles (id) on delete cascade,
  primary key (course_id, student_a, student_b),
  check (student_a < student_b)
);
create index student_keep_apart_teacher_idx on public.student_keep_apart (teacher_id);
create index student_keep_apart_a_idx on public.student_keep_apart (student_a);
create index student_keep_apart_b_idx on public.student_keep_apart (student_b);

-- Who has been together in a set before its last mix, for "New partners when possible".
create table public.student_past_partners (
  set_id    uuid not null references public.student_group_sets (id) on delete cascade,
  student_a uuid not null references public.profiles (id) on delete cascade,
  student_b uuid not null references public.profiles (id) on delete cascade,
  times     integer not null default 1 check (times >= 1),
  primary key (set_id, student_a, student_b),
  check (student_a < student_b)
);
create index student_past_partners_a_idx on public.student_past_partners (student_a);
create index student_past_partners_b_idx on public.student_past_partners (student_b);

alter table public.student_group_sets enable row level security;
alter table public.student_groups enable row level security;
alter table public.student_group_members enable row level security;
alter table public.student_keep_apart enable row level security;
alter table public.student_past_partners enable row level security;

-- Only the teacher reads the tables. A student reads their own groups through
-- my_groups and pick_teams, so a private list is never sent to anyone else.
create policy student_group_sets_select on public.student_group_sets for select to authenticated
  using (teacher_id = (select auth.uid()));
create policy student_groups_select on public.student_groups for select to authenticated
  using (private.is_class_teacher(class_id));
create policy student_group_members_select on public.student_group_members for select to authenticated
  using (private.is_class_teacher(class_id));
create policy leave_out_test_student on public.student_group_members as restrictive for select to authenticated
  using (student_id is null or student_id <> all ((select private.left_out_students())::uuid[]));
create policy student_keep_apart_select on public.student_keep_apart for select to authenticated
  using (teacher_id = (select auth.uid()));
create policy student_past_partners_select on public.student_past_partners for select to authenticated
  using (exists (select 1 from public.student_group_sets s where s.id = set_id and s.teacher_id = (select auth.uid())));

revoke all on public.student_group_sets, public.student_groups, public.student_group_members,
              public.student_keep_apart, public.student_past_partners from public, anon, authenticated, service_role;
grant select on public.student_group_sets, public.student_groups, public.student_group_members,
                public.student_keep_apart, public.student_past_partners to authenticated;

-- -----------------------------------------------------------------------------
-- 2. The teacher's side
-- -----------------------------------------------------------------------------

-- The teacher's own set, locked: saves to one set go one at a time.
create function private.lock_group_set(p_set_id uuid, p_teacher_id uuid)
returns public.student_group_sets
language plpgsql set search_path = '' as $$
declare
  v public.student_group_sets;
begin
  select * into v from public.student_group_sets s
   where s.id = p_set_id and s.teacher_id = p_teacher_id for no key update;
  if v.id is null then
    perform private.deny();
  end if;
  return v;
end;
$$;

-- The one group a list has in a period.
create function private.list_group(p_set_id uuid, p_class_id uuid)
returns uuid
language plpgsql set search_path = '' as $$
declare
  v_id uuid;
begin
  select g.id into v_id from public.student_groups g where g.set_id = p_set_id and g.class_id = p_class_id order by g.position limit 1;
  if v_id is null then
    insert into public.student_groups (set_id, class_id, name, position)
    select s.id, p_class_id, s.name, 1 from public.student_group_sets s where s.id = p_set_id
    returning id into v_id;
  end if;
  return v_id;
end;
$$;

create function public.save_group_set(p_course_id uuid, p_set_id uuid, p_name text, p_kind text, p_students_see boolean, p_max_size integer, p_pick_until timestamptz)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_course_teacher(p_course_id);
  v     public.student_group_sets;
begin
  if char_length(btrim(coalesce(p_name, ''))) not between 1 and 80 then
    raise exception 'mastery_lab: give the groups a name (80 characters at most)' using errcode = '22023';
  end if;
  if p_kind is null or p_kind not in ('tables', 'pick', 'list') then
    raise exception 'mastery_lab: invalid request' using errcode = '22023';
  end if;
  if p_kind = 'pick' and (p_max_size is null or p_max_size not between 2 and 30 or p_pick_until is null) then
    raise exception 'mastery_lab: teams need a size and a last day to pick' using errcode = '22023';
  end if;
  if p_set_id is null then
    if p_kind = 'pick' and p_pick_until <= now() then
      raise exception 'mastery_lab: the last day to pick has passed' using errcode = '22023';
    end if;
    insert into public.student_group_sets (teacher_id, course_id, name, kind, students_see, max_size, pick_until)
    values (v_uid, p_course_id, btrim(p_name), p_kind, p_kind <> 'list' and coalesce(p_students_see, true),
            case when p_kind = 'pick' then p_max_size end, case when p_kind = 'pick' then p_pick_until end)
    returning * into v;
    return v.id;
  end if;
  v := private.lock_group_set(p_set_id, v_uid);
  if v.course_id <> p_course_id then
    perform private.deny();
  end if;
  -- A list stays a list: its students must never find themselves on it.
  if (v.kind = 'list') <> (p_kind = 'list') then
    raise exception 'mastery_lab: a list only you see can''t become a group students see' using errcode = '22023';
  end if;
  if p_kind = 'pick' and exists (select 1 from public.student_group_members m where m.set_id = v.id
                                  group by m.group_id having count(*) > p_max_size) then
    raise exception 'mastery_lab: a team already has more students than that' using errcode = '22023';
  end if;
  update public.student_group_sets s
     set name = btrim(p_name), kind = p_kind, students_see = p_kind <> 'list' and coalesce(p_students_see, true),
         max_size = case when p_kind = 'pick' then p_max_size end, pick_until = case when p_kind = 'pick' then p_pick_until end
   where s.id = v.id;
  if v.kind = 'list' then
    update public.student_groups g set name = btrim(p_name) where g.set_id = v.id;
  end if;
  return v.id;
end;
$$;

create function public.delete_group_set(p_set_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v public.student_group_sets := private.lock_group_set(p_set_id, private.require_role('teacher'));
begin
  begin
    delete from public.student_group_sets s where s.id = v.id;
  exception when foreign_key_violation or restrict_violation then
    raise exception 'mastery_lab: a hand-in uses these groups. Change who hands it in first.' using errcode = '23503';
  end;
end;
$$;

-- A period's groups, all at once: [{"id": uuid or null, "name": …, "students": [uuid…]}…].
-- A group left out goes; a student in none is in no group. With p_mixed, who sat
-- together before is remembered.
create function public.save_groups(p_set_id uuid, p_class_id uuid, p_groups jsonb, p_mixed boolean default false, p_was jsonb default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid  uuid := private.require_role('teacher');
  v      public.student_group_sets := private.lock_group_set(p_set_id, v_uid);
  v_g    jsonb;
  v_n    integer := 0;
  v_id   uuid;
  v_keep uuid[] := '{}';
begin
  if v.kind = 'list' then
    raise exception 'mastery_lab: invalid request' using errcode = '22023';
  end if;
  if not exists (select 1 from public.classes c where c.id = p_class_id and c.course_id = v.course_id) then
    perform private.deny();
  end if;
  if jsonb_typeof(p_groups) is distinct from 'array' or jsonb_array_length(p_groups) > 60
     or exists (select 1 from jsonb_array_elements(p_groups) g
                 where jsonb_typeof(g) <> 'object' or jsonb_typeof(g -> 'students') is distinct from 'array'
                    or char_length(btrim(coalesce(g ->> 'name', ''))) not between 1 and 80) then
    raise exception 'mastery_lab: give every group a name (80 characters at most)' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_groups) g, jsonb_array_elements_text(g -> 'students') x(id)
              group by x.id having count(*) > 1) then
    raise exception 'mastery_lab: a student can only be in one group' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_groups) g, jsonb_array_elements_text(g -> 'students') x(id)
              where private.is_test_student(x.id::uuid)
                 or not exists (select 1 from public.class_enrollments e
                                 where e.class_id = p_class_id and e.student_id = x.id::uuid and e.status = 'active')) then
    raise exception 'mastery_lab: a student isn''t in this period any more. Reload the page.' using errcode = '22023';
  end if;
  -- p_was: who was in which group when this was worked out, so a student who
  -- picked a team in the meantime isn't taken off it again.
  if p_was is not null and p_was <> coalesce((
       select jsonb_object_agg(m.student_id, m.group_id) from public.student_group_members m
        where m.set_id = v.id and m.class_id = p_class_id), '{}'::jsonb) then
    raise exception 'mastery_lab: someone changed groups just now. Reload the page.' using errcode = '55000';
  end if;
  if coalesce(p_mixed, false) then
    insert into public.student_past_partners as pp (set_id, student_a, student_b)
    select v.id, a.student_id, b.student_id
      from public.student_group_members a
      join public.student_group_members b on b.group_id = a.group_id and a.student_id < b.student_id
     where a.set_id = v.id and a.class_id = p_class_id
    on conflict (set_id, student_a, student_b) do update set times = pp.times + 1;
  end if;
  -- Those who aren't where they were; the rest stay as they are.
  delete from public.student_group_members m
   where m.set_id = v.id and m.class_id = p_class_id
     and not exists (select 1 from jsonb_array_elements(p_groups) g
                      where g ->> 'id' = m.group_id::text and g -> 'students' ? m.student_id::text);
  for v_g in select g from jsonb_array_elements(p_groups) g loop
    v_n := v_n + 1;
    v_id := null;
    if v_g ->> 'id' is not null then
      update public.student_groups g set name = btrim(v_g ->> 'name'), position = v_n
       where g.id = (v_g ->> 'id')::uuid and g.set_id = v.id and g.class_id = p_class_id
      returning g.id into v_id;
    end if;
    if v_id is null then
      insert into public.student_groups (set_id, class_id, name, position)
      values (v.id, p_class_id, btrim(v_g ->> 'name'), v_n) returning id into v_id;
    end if;
    v_keep := v_keep || v_id;
    insert into public.student_group_members (set_id, student_id, group_id, class_id)
    select v.id, x.id::uuid, v_id, p_class_id from jsonb_array_elements_text(v_g -> 'students') x(id)
    on conflict (set_id, student_id) do update set group_id = excluded.group_id, class_id = excluded.class_id;
  end loop;
  delete from public.student_groups g where g.set_id = v.id and g.class_id = p_class_id and g.id <> all (v_keep);
end;
$$;

-- On a list, or off it.
create function public.set_on_list(p_set_id uuid, p_class_id uuid, p_student_ids uuid[], p_on boolean)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_role('teacher');
  v     public.student_group_sets := private.lock_group_set(p_set_id, v_uid);
  v_id  uuid;
begin
  if v.kind <> 'list' or p_on is null or coalesce(cardinality(p_student_ids), 0) not between 1 and 200 then
    raise exception 'mastery_lab: invalid request' using errcode = '22023';
  end if;
  if not exists (select 1 from public.classes c where c.id = p_class_id and c.course_id = v.course_id) then
    perform private.deny();
  end if;
  if not p_on then
    delete from public.student_group_members m where m.set_id = v.id and m.class_id = p_class_id and m.student_id = any (p_student_ids);
    return;
  end if;
  if exists (select 1 from unnest(p_student_ids) x(id)
              where private.is_test_student(x.id)
                 or not exists (select 1 from public.class_enrollments e
                                 where e.class_id = p_class_id and e.student_id = x.id and e.status = 'active')) then
    raise exception 'mastery_lab: a student isn''t in this period any more. Reload the page.' using errcode = '22023';
  end if;
  v_id := private.list_group(v.id, p_class_id);
  insert into public.student_group_members (set_id, student_id, group_id, class_id)
  select v.id, x.id, v_id, p_class_id from unnest(p_student_ids) x(id)
  on conflict (set_id, student_id) do update set group_id = excluded.group_id, class_id = excluded.class_id
   where student_group_members.group_id <> excluded.group_id;
end;
$$;

create function public.set_keep_apart(p_course_id uuid, p_student_a uuid, p_student_b uuid, p_apart boolean)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_course_teacher(p_course_id);
begin
  if p_apart is null or p_student_a is null or p_student_b is null or p_student_a = p_student_b
     or (select count(distinct e.student_id) from public.class_enrollments e join public.classes c on c.id = e.class_id
          where c.course_id = p_course_id and e.student_id in (p_student_a, p_student_b)) <> 2 then
    raise exception 'mastery_lab: choose two students in this class' using errcode = '22023';
  end if;
  if p_apart then
    insert into public.student_keep_apart (course_id, teacher_id, student_a, student_b)
    values (p_course_id, v_uid, least(p_student_a, p_student_b), greatest(p_student_a, p_student_b))
    on conflict do nothing;
  else
    delete from public.student_keep_apart k
     where k.course_id = p_course_id and k.student_a = least(p_student_a, p_student_b) and k.student_b = greatest(p_student_a, p_student_b);
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- 3. A student who leaves a period or moves to another
-- -----------------------------------------------------------------------------

create function private.tg_groups_follow_enrollment()
returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v record;
begin
  if new.status = 'removed' then
    -- Their place at a table is free. A list keeps them, in case they come back.
    delete from public.student_group_members m using public.student_group_sets s
     where s.id = m.set_id and s.kind <> 'list' and m.class_id = new.class_id and m.student_id = new.student_id;
    return new;
  end if;
  if private.is_test_student(new.student_id) then
    return new;
  end if;
  -- In another period of the class now: the lists they're on come along.
  for v in
    select m.set_id from public.student_group_members m
      join public.student_group_sets s on s.id = m.set_id and s.kind = 'list'
      join public.classes c on c.course_id = s.course_id and c.id = new.class_id
     where m.student_id = new.student_id and m.class_id <> new.class_id
       and not exists (select 1 from public.class_enrollments e
                        where e.class_id = m.class_id and e.student_id = m.student_id and e.status = 'active')
  loop
    delete from public.student_group_members m where m.set_id = v.set_id and m.student_id = new.student_id;
    insert into public.student_group_members (set_id, student_id, group_id, class_id)
    values (v.set_id, new.student_id, private.list_group(v.set_id, new.class_id), new.class_id);
  end loop;
  return new;
end;
$$;
create trigger class_enrollments_groups after insert or update of status on public.class_enrollments
  for each row execute function private.tg_groups_follow_enrollment();

-- -----------------------------------------------------------------------------
-- 4. The student's side
-- -----------------------------------------------------------------------------

-- The student's groups, with the names of who's in them, and the teams they can
-- still pick. Never a list, and never a set the teacher keeps to themselves.
create function public.my_groups()
returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'set_id', s.id, 'name', s.name, 'kind', s.kind, 'course_id', s.course_id, 'course', co.name, 'class_id', e.class_id,
           'teacher', tp.display_name,
           'max_size', s.max_size, 'pick_until', s.pick_until, 'picking', s.kind = 'pick' and s.pick_until > now(),
           'group_id', g.id, 'group', g.name,
           'members', case when g.id is null then '[]'::jsonb else (
             select jsonb_agg(jsonb_build_object('id', m2.student_id, 'name', p.display_name, 'me', m2.student_id = e.student_id)
                              order by m2.student_id <> e.student_id, p.display_name)
               from public.student_group_members m2 join public.profiles p on p.id = m2.student_id
              where m2.group_id = g.id) end) order by s.created_at, s.id), '[]'::jsonb)
    from public.class_enrollments e
    join public.classes c on c.id = e.class_id and c.archived_at is null
    join public.courses co on co.id = c.course_id and co.archived_at is null
    join public.student_group_sets s on s.course_id = c.course_id and s.kind <> 'list'
    join public.profiles tp on tp.id = s.teacher_id
    left join public.student_group_members m on m.set_id = s.id and m.student_id = e.student_id and m.class_id = e.class_id
    left join public.student_groups g on g.id = m.group_id
   where e.student_id = private.require_role('student') and e.status = 'active'
     and ((s.students_see and g.id is not null) or (s.kind = 'pick' and s.pick_until > now()));
$$;

-- The period of the class this student is in, for a set whose teams students pick now.
create function private.my_pick_period(p_set_id uuid, p_student_id uuid)
returns uuid
language plpgsql set search_path = '' as $$
declare
  v_set   public.student_group_sets;
  v_class uuid;
begin
  select * into v_set from public.student_group_sets s where s.id = p_set_id and s.kind = 'pick';
  select c.id into v_class from public.class_enrollments e
    join public.classes c on c.id = e.class_id and c.archived_at is null
   where c.course_id = v_set.course_id and e.student_id = p_student_id and e.status = 'active'
   order by c.id limit 1;
  if v_set.id is null or v_class is null then
    perform private.deny();
  end if;
  return v_class;
end;
$$;

create function public.pick_teams(p_set_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid   uuid := private.require_role('student');
  v_class uuid := private.my_pick_period(p_set_id, v_uid);
begin
  return (
    select jsonb_build_object(
      'set_id', s.id, 'name', s.name, 'course_id', s.course_id, 'course', co.name, 'teacher', tp.display_name,
      'max_size', s.max_size, 'pick_until', s.pick_until, 'open', s.pick_until > now(),
      'mine', (select m.group_id from public.student_group_members m where m.set_id = s.id and m.student_id = v_uid),
      'teams', coalesce((
        select jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'members', coalesce((
                 select jsonb_agg(p.display_name order by m.added_at, p.display_name)
                   from public.student_group_members m join public.profiles p on p.id = m.student_id
                  where m.group_id = g.id), '[]'::jsonb)) order by g.position, g.id)
          from public.student_groups g where g.set_id = s.id and g.class_id = v_class and (s.students_see or s.pick_until > now())), '[]'::jsonb))
      from public.student_group_sets s
      join public.courses co on co.id = s.course_id
      join public.profiles tp on tp.id = s.teacher_id
     where s.id = p_set_id);
end;
$$;

-- Join a team, switch to it, start a new one (p_group_id null, p_name given), or
-- leave (both null). An empty team stays, for someone else to join.
create function public.pick_team(p_set_id uuid, p_group_id uuid, p_name text default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid   uuid := private.require_role('student');
  v_class uuid := private.my_pick_period(p_set_id, v_uid);
  v       public.student_group_sets;
  v_id    uuid := p_group_id;
  v_n     integer;
begin
  -- One pick at a time in a set, so the last spot goes to one student.
  select * into v from public.student_group_sets s where s.id = p_set_id for no key update;
  if v.kind <> 'pick' then
    perform private.deny();
  end if;
  if private.is_test_student(v_uid) then
    raise exception 'mastery_lab: the test student can look, but not join a team' using errcode = '55000';
  end if;
  if v.pick_until <= now() then
    raise exception 'mastery_lab: the time to pick a team has passed' using errcode = '55000';
  end if;
  if v_id is not null then
    if not exists (select 1 from public.student_groups g where g.id = v_id and g.set_id = v.id and g.class_id = v_class) then
      raise exception 'mastery_lab: that team is gone. Reload the page.' using errcode = '22023';
    end if;
    select count(*)::int into v_n from public.student_group_members m where m.group_id = v_id and m.student_id <> v_uid;
    if v_n >= v.max_size then
      raise exception 'mastery_lab: that team is full' using errcode = '55000';
    end if;
  elsif p_name is not null then
    if char_length(btrim(p_name)) not between 1 and 40 then
      raise exception 'mastery_lab: give the team a name (40 characters at most)' using errcode = '22023';
    end if;
    if exists (select 1 from public.student_groups g where g.set_id = v.id and g.class_id = v_class and lower(g.name) = lower(btrim(p_name))) then
      raise exception 'mastery_lab: there''s a team with that name already' using errcode = '22023';
    end if;
    select count(*)::int into v_n from public.student_groups g where g.set_id = v.id and g.class_id = v_class;
    if v_n >= 60 then
      raise exception 'mastery_lab: there are too many teams already' using errcode = '22023';
    end if;
    insert into public.student_groups (set_id, class_id, name, position)
    select v.id, v_class, btrim(p_name), coalesce(max(g.position), 0) + 1
      from public.student_groups g where g.set_id = v.id and g.class_id = v_class
    returning id into v_id;
  end if;
  delete from public.student_group_members m where m.set_id = v.id and m.student_id = v_uid and m.group_id is distinct from v_id;
  if v_id is not null then
    insert into public.student_group_members (set_id, student_id, group_id, class_id)
    values (v.id, v_uid, v_id, v_class) on conflict (set_id, student_id) do nothing;
  end if;
  return public.pick_teams(p_set_id);
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. Privileges
-- -----------------------------------------------------------------------------

revoke all on function
  private.lock_group_set(uuid, uuid), private.list_group(uuid, uuid), private.tg_groups_follow_enrollment(), private.my_pick_period(uuid, uuid)
  from public, anon, authenticated, service_role;
revoke all on function
  public.save_group_set(uuid, uuid, text, text, boolean, integer, timestamptz), public.delete_group_set(uuid),
  public.save_groups(uuid, uuid, jsonb, boolean, jsonb), public.set_on_list(uuid, uuid, uuid[], boolean),
  public.set_keep_apart(uuid, uuid, uuid, boolean), public.my_groups(), public.pick_teams(uuid), public.pick_team(uuid, uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function
  public.save_group_set(uuid, uuid, text, text, boolean, integer, timestamptz), public.delete_group_set(uuid),
  public.save_groups(uuid, uuid, jsonb, boolean, jsonb), public.set_on_list(uuid, uuid, uuid[], boolean),
  public.set_keep_apart(uuid, uuid, uuid, boolean), public.my_groups(), public.pick_teams(uuid), public.pick_team(uuid, uuid, text)
  to authenticated;
