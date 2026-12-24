-- Work for only some students (docs/some-students-design.md §2 and §3). Each
-- period's assignment is given to everyone, to everyone except a few, or only to
-- some. A student who isn't given it never sees it, and it never counts for them.
-- Work assigned before this is given to everyone, as it was.

-- -----------------------------------------------------------------------------
-- 1. Tables
-- -----------------------------------------------------------------------------

-- No row: everyone. 'except': everyone but those in work_not_given, and anyone
-- who joins later gets it. 'only': a student who joins later doesn't. With a
-- group, whoever is added to it gets this too, until it's due.
create table public.work_recipients (
  assignment_id uuid primary key,
  kind          text not null check (kind in ('practice', 'test', 'lab', 'video', 'handin')),
  class_id      uuid not null references public.classes (id) on delete cascade,
  teacher_id    uuid not null references public.profiles (id) on delete restrict,
  mode          text not null check (mode in ('except', 'only')),
  group_id      uuid references public.student_groups (id) on delete set null,
  updated_at    timestamptz not null default now()
);
create index work_recipients_class_idx on public.work_recipients (class_id);
create index work_recipients_teacher_idx on public.work_recipients (teacher_id);
create index work_recipients_group_idx on public.work_recipients (group_id) where group_id is not null;

-- Who doesn't get it: every one of them, whichever the mode.
create table public.work_not_given (
  assignment_id   uuid not null references public.work_recipients (assignment_id) on delete cascade,
  student_id      uuid not null references public.profiles (id) on delete cascade,
  class_id        uuid not null references public.classes (id) on delete cascade,
  since           timestamptz not null default now(),
  -- A test they were in the middle of when it was taken away: paused, and going
  -- again with the same time left if it's given back.
  paused_attempt  uuid references public.assessment_attempts (id) on delete set null,
  primary key (assignment_id, student_id)
);
create index work_not_given_student_idx on public.work_not_given (student_id);
create index work_not_given_class_idx on public.work_not_given (class_id);
create index work_not_given_paused_idx on public.work_not_given (paused_attempt) where paused_attempt is not null;

-- A student's own opening time (not tests, which have had their own window), and
-- their own grade lock on practice. Their own due time stays where it was.
create table public.work_student_dates (
  assignment_id uuid not null,
  student_id    uuid not null references public.profiles (id) on delete cascade,
  class_id      uuid not null references public.classes (id) on delete cascade,
  kind          text not null check (kind in ('practice', 'lab', 'video', 'handin')),
  opens_at      timestamptz,
  locks_at      timestamptz,
  updated_at    timestamptz not null default now(),
  primary key (assignment_id, student_id),
  check (opens_at is not null or locks_at is not null)
);
create index work_student_dates_student_idx on public.work_student_dates (student_id);
create index work_student_dates_class_idx on public.work_student_dates (class_id);

-- Chosen while assigning, a moment before the assignment is made: the trigger in
-- §3 uses it up, so work is never everyone's, even for a second.
create table public.work_who_next (
  item_id    uuid not null,
  class_id   uuid not null references public.classes (id) on delete cascade,
  teacher_id uuid not null references public.profiles (id) on delete cascade,
  mode       text not null check (mode in ('except', 'only')),
  students   uuid[] not null,
  group_id   uuid references public.student_groups (id) on delete cascade,
  made_at    timestamptz not null default now(),
  primary key (item_id, class_id)
);
create index work_who_next_class_idx on public.work_who_next (class_id);
create index work_who_next_teacher_idx on public.work_who_next (teacher_id);
create index work_who_next_group_idx on public.work_who_next (group_id) where group_id is not null;

-- A test's own window for a student gains a due time apart from its grade lock.
alter table public.assessment_student_settings add column due_at timestamptz;

alter table public.work_recipients enable row level security;
alter table public.work_not_given enable row level security;
alter table public.work_student_dates enable row level security;
alter table public.work_who_next enable row level security;

-- A student isn't told about work they weren't given, not even by its id.
create policy work_recipients_select on public.work_recipients for select to authenticated
  using (teacher_id = (select auth.uid()));
create policy work_not_given_select on public.work_not_given for select to authenticated
  using (private.is_class_teacher(class_id));
create policy leave_out_test_student on public.work_not_given as restrictive for select to authenticated
  using (student_id is null or student_id <> all ((select private.left_out_students())::uuid[]));
create policy work_student_dates_select on public.work_student_dates for select to authenticated
  using (student_id = (select auth.uid()) or private.is_class_teacher(class_id));
create policy leave_out_test_student on public.work_student_dates as restrictive for select to authenticated
  using (student_id is null or student_id <> all ((select private.left_out_students())::uuid[]));

revoke all on public.work_recipients, public.work_not_given, public.work_student_dates, public.work_who_next
  from public, anon, authenticated, service_role;
grant select on public.work_recipients, public.work_not_given, public.work_student_dates to authenticated;

-- -----------------------------------------------------------------------------
-- 2. The rule, in one place
-- -----------------------------------------------------------------------------

-- The student was given this period's assignment. The Test student always is.
create function private.is_given(p_assignment_id uuid, p_student_id uuid)
returns boolean
language sql stable security definer cost 5000 set search_path = '' as $$
  select not exists (select 1 from public.work_not_given n where n.assignment_id = p_assignment_id and n.student_id = p_student_id);
$$;

-- When it opens for the student: their own time, or the period's.
create function private.opens_for(p_assignment_id uuid, p_student_id uuid, p_opens_at timestamptz)
returns timestamptz
language sql stable security definer cost 5000 set search_path = '' as $$
  select coalesce((select d.opens_at from public.work_student_dates d where d.assignment_id = p_assignment_id and d.student_id = p_student_id), p_opens_at);
$$;

-- Given, and open for them by now.
create function private.open_to(p_assignment_id uuid, p_student_id uuid, p_opens_at timestamptz)
returns boolean
language sql stable security definer cost 5000 set search_path = '' as $$
  select private.is_given(p_assignment_id, p_student_id) and private.opens_for(p_assignment_id, p_student_id, p_opens_at) <= now();
$$;

-- -----------------------------------------------------------------------------
-- 3. Giving and taking away
-- -----------------------------------------------------------------------------

-- The teacher's assignment, whatever kind it is: its period, item and due time.
create function private.own_work(p_kind text, p_assignment_id uuid, p_teacher_id uuid, out class_id uuid, out item_id uuid, out opens_at timestamptz, out due_at timestamptz)
language plpgsql set search_path = '' as $$
begin
  if p_kind = 'practice' then
    select a.class_id, a.review_id, a.opens_at, a.due_at into class_id, item_id, opens_at, due_at
      from public.assignments a where a.id = p_assignment_id and a.teacher_id = p_teacher_id for no key update;
  elsif p_kind = 'test' then
    select a.class_id, a.assessment_id, a.opens_at, coalesce(a.closes_at, a.due_at) into class_id, item_id, opens_at, due_at
      from public.assessment_assignments a where a.id = p_assignment_id and a.teacher_id = p_teacher_id for no key update;
  elsif p_kind = 'lab' then
    select a.class_id, a.activity_id, a.opens_at, a.due_at into class_id, item_id, opens_at, due_at
      from public.lab_assignments a where a.id = p_assignment_id and a.teacher_id = p_teacher_id for no key update;
  elsif p_kind = 'video' then
    select a.class_id, a.video_id, a.opens_at, a.due_at into class_id, item_id, opens_at, due_at
      from public.video_assignments a where a.id = p_assignment_id and a.teacher_id = p_teacher_id for no key update;
  elsif p_kind = 'handin' then
    select a.class_id, a.hand_in_id, a.opens_at, a.due_at into class_id, item_id, opens_at, due_at
      from public.hand_in_assignments a where a.id = p_assignment_id and a.teacher_id = p_teacher_id for no key update;
  end if;
  if class_id is null then
    perform private.deny();
  end if;
end;
$$;

-- What the student has done on it: null for nothing. "answered" of "total"
-- where there are questions, "done" once it's handed in, "scored" with a typed grade.
create function private.work_started(p_kind text, p_assignment_id uuid, p_student_id uuid)
returns jsonb
language sql stable set search_path = '' as $$
  with item as (
    select act.id from public.activities act
     where (p_kind = 'practice' and act.review_id = (select a.review_id from public.assignments a where a.id = p_assignment_id))
        or (p_kind = 'test' and act.assessment_id = (select a.assessment_id from public.assessment_assignments a where a.id = p_assignment_id))
        or (p_kind = 'lab' and act.id = (select a.activity_id from public.lab_assignments a where a.id = p_assignment_id))
        or (p_kind = 'video' and act.video_id = (select a.video_id from public.video_assignments a where a.id = p_assignment_id))
        or (p_kind = 'handin' and act.hand_in_id = (select a.hand_in_id from public.hand_in_assignments a where a.id = p_assignment_id))
  ), work as (
    select count(*)::int as answered, null::int as total, false as done, 1 as n
      from public.question_responses q where p_kind = 'practice' and q.assignment_id = p_assignment_id and q.student_id = p_student_id having count(*) > 0
    union all
    (select (select count(*)::int from public.assessment_answers an where an.attempt_id = at.id
               and num_nonnulls(an.choice_id, an.typed_answer, an.choice_ids, an.blank_answers, an.given) > 0),
            (select count(*)::int from public.assessment_attempt_items i where i.attempt_id = at.id), at.status <> 'in_progress', 1
       from public.assessment_attempts at
      where p_kind = 'test' and at.assignment_id = p_assignment_id and at.student_id = p_student_id
      order by at.attempt_number desc limit 1)
    union all
    select null, null, bool_or(lt.status = 'handed_in'), 1
      from public.lab_attempts lt where p_kind = 'lab' and lt.assignment_id = p_assignment_id and lt.student_id = p_student_id having count(*) > 0
    union all
    select null, null, bool_or(x.done), 1 from (
      select p.completed_at is not null as done from public.video_progress p where p_kind = 'video' and p.assignment_id = p_assignment_id and p.student_id = p_student_id
      union all select false from public.video_answers v where p_kind = 'video' and v.assignment_id = p_assignment_id and v.student_id = p_student_id) x having count(*) > 0
    union all
    select null, null, bool_or(x.done), 1 from (
      select true as done from public.hand_in_versions v where p_kind = 'handin' and v.assignment_id = p_assignment_id and v.student_id = p_student_id
      union all select false from public.hand_in_pages g where p_kind = 'handin' and g.assignment_id = p_assignment_id and g.student_id = p_student_id) x having count(*) > 0
    union all
    select null, null, false, 2 from item
     where exists (select 1 from public.score_changes g where g.activity_id = item.id and g.student_id = p_student_id)
        or exists (select 1 from public.grade_marks g where g.activity_id = item.id and g.student_id = p_student_id)
  )
  select jsonb_build_object('answered', w.answered, 'total', w.total, 'done', w.done, 'scored', w.n = 2) from work w order by w.n limit 1;
$$;

-- Give it to these students, whatever they had before. Answers they'd given are there again.
create function private.give_work(p_assignment_id uuid, p_students uuid[])
returns void
language plpgsql set search_path = '' as $$
declare
  r record;
begin
  for r in
    delete from public.work_not_given n where n.assignment_id = p_assignment_id and n.student_id = any (p_students) returning n.paused_attempt
  loop
    if r.paused_attempt is not null and exists (select 1 from public.assessment_attempts at
                                                 where at.id = r.paused_attempt and at.status = 'in_progress' and at.paused_at is not null) then
      perform public.unpause_student(r.paused_attempt);
    end if;
  end loop;
end;
$$;

-- Take it away from these. Nothing they did is deleted.
create function private.take_work(p_kind text, p_assignment_id uuid, p_class_id uuid, p_students uuid[])
returns void
language plpgsql set search_path = '' as $$
declare
  v_student uuid;
  v_paused  uuid;
begin
  for v_student in
    select x.id from unnest(p_students) x(id)
     where not private.is_test_student(x.id)
       and not exists (select 1 from public.work_not_given n where n.assignment_id = p_assignment_id and n.student_id = x.id)
     order by x.id
  loop
    v_paused := null;
    if p_kind = 'test' then
      -- The lock starting an attempt takes, so one can't start in between.
      perform pg_advisory_xact_lock(hashtextextended('assessment_attempt:' || p_assignment_id || ':' || v_student, 0));
      select at.id into v_paused from public.assessment_attempts at
       where at.assignment_id = p_assignment_id and at.student_id = v_student and at.status = 'in_progress' and at.paused_at is null
         and now() <= at.deadline_at and not at.practice
       order by at.attempt_number desc limit 1;
      if v_paused is not null then
        perform public.pause_student(v_paused);
      end if;
    end if;
    insert into public.work_not_given (assignment_id, student_id, class_id, paused_attempt)
    values (p_assignment_id, v_student, p_class_id, v_paused) on conflict do nothing;
  end loop;
end;
$$;

-- Everyone with it: no mode to keep.
create function private.tidy_recipients(p_assignment_id uuid)
returns void
language sql set search_path = '' as $$
  delete from public.work_recipients r
   where r.assignment_id = p_assignment_id and r.mode = 'except'
     and not exists (select 1 from public.work_not_given n where n.assignment_id = r.assignment_id);
$$;

-- Who gets it, for one period. p_mode 'all' | 'except' (p_students don't get it) |
-- 'only' (just p_students do, and with p_group_id whoever joins that group). When
-- someone who'd lose it has started, nothing changes and "started" says who,
-- until it's sent again with p_take.
create function public.set_who_gets_it(p_kind text, p_assignment_id uuid, p_mode text, p_students uuid[], p_group_id uuid default null, p_take boolean default false)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid     uuid := private.require_role('teacher');
  v_work    record;
  v_all     uuid[];
  v_lose    uuid[];
  v_started jsonb;
begin
  if p_mode is null or p_mode not in ('all', 'except', 'only') then
    raise exception 'mastery_lab: invalid request' using errcode = '22023';
  end if;
  v_work := private.own_work(p_kind, p_assignment_id, v_uid);
  -- Joining and moving wait, so nobody slips past the list.
  perform 1 from public.classes c where c.id = v_work.class_id for no key update;
  -- Students who left are in it too, so coming back changes nothing.
  select coalesce(array_agg(e.student_id), '{}') into v_all from public.class_enrollments e
   where e.class_id = v_work.class_id and not private.is_test_student(e.student_id);
  p_students := case when p_mode = 'all' then '{}' else coalesce(p_students, '{}') end;
  if exists (select 1 from unnest(p_students) x(id) where x.id <> all (v_all)) then
    raise exception 'mastery_lab: a student isn''t in this period any more. Reload the page.' using errcode = '22023';
  end if;
  if p_mode <> 'all' and not exists (
       select 1 from public.class_enrollments e where e.class_id = v_work.class_id and e.status = 'active'
          and not private.is_test_student(e.student_id) and (e.student_id = any (p_students)) = (p_mode = 'only')) then
    raise exception 'mastery_lab: choose at least one student who gets it' using errcode = '22023';
  end if;
  if p_group_id is not null and (p_mode <> 'only' or not exists (
       select 1 from public.student_groups g where g.id = p_group_id and g.class_id = v_work.class_id)) then
    raise exception 'mastery_lab: that group is gone. Reload the page.' using errcode = '22023';
  end if;
  select coalesce(array_agg(x.id), '{}') into v_lose from unnest(v_all) x(id)
   where (x.id = any (p_students)) <> (p_mode = 'only') and p_mode <> 'all'
     and not exists (select 1 from public.work_not_given n where n.assignment_id = p_assignment_id and n.student_id = x.id);
  if not coalesce(p_take, false) then
    select jsonb_agg(w.done || jsonb_build_object('student_id', p.id, 'name', p.display_name) order by p.display_name) into v_started
      from unnest(v_lose) x(id) join public.profiles p on p.id = x.id
      cross join lateral (select private.work_started(p_kind, p_assignment_id, x.id) as done) w
     where w.done is not null
       and exists (select 1 from public.class_enrollments e where e.class_id = v_work.class_id and e.student_id = x.id and e.status = 'active');
    if v_started is not null then
      return jsonb_build_object('saved', false, 'started', v_started);
    end if;
  end if;

  if p_mode = 'all' then
    perform private.give_work(p_assignment_id, v_all);
    delete from public.work_recipients r where r.assignment_id = p_assignment_id;
  else
    insert into public.work_recipients (assignment_id, kind, class_id, teacher_id, mode, group_id)
    values (p_assignment_id, p_kind, v_work.class_id, v_uid, p_mode, p_group_id)
    on conflict (assignment_id) do update set mode = excluded.mode, group_id = excluded.group_id, updated_at = now();
    perform private.give_work(p_assignment_id, array(select x.id from unnest(v_all) x(id) where (x.id = any (p_students)) = (p_mode = 'only')));
    perform private.take_work(p_kind, p_assignment_id, v_work.class_id, v_lose);
    perform private.tidy_recipients(p_assignment_id);
  end if;
  return jsonb_build_object('saved', true);
end;
$$;

-- One change to who has it, from Grades and a test's Results: give it to these
-- students, or take it away from them, and leave everyone else as they are.
create function public.change_who_gets_it(p_kind text, p_assignment_id uuid, p_students uuid[], p_give boolean, p_take boolean default false)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid  uuid := private.require_role('teacher');
  v_work record;
  v_not  uuid[];
  v_mode text;
  v_grp  uuid;
begin
  if p_give is null or coalesce(cardinality(p_students), 0) not between 1 and 200 then
    raise exception 'mastery_lab: invalid request' using errcode = '22023';
  end if;
  v_work := private.own_work(p_kind, p_assignment_id, v_uid);
  if exists (select 1 from unnest(p_students) x(id)
              where not exists (select 1 from public.class_enrollments e where e.class_id = v_work.class_id and e.student_id = x.id)) then
    perform private.deny();
  end if;
  select r.mode, r.group_id into v_mode, v_grp from public.work_recipients r where r.assignment_id = p_assignment_id;
  v_mode := coalesce(v_mode, 'except');
  select coalesce(array_agg(n.student_id), '{}') into v_not from public.work_not_given n where n.assignment_id = p_assignment_id;
  v_not := case when p_give then array(select x.id from unnest(v_not) x(id) where x.id <> all (p_students))
                else array(select distinct x.id from unnest(v_not || p_students) x(id)) end;
  if v_mode = 'except' then
    return public.set_who_gets_it(p_kind, p_assignment_id, case when cardinality(v_not) = 0 then 'all' else 'except' end, v_not, null, p_take);
  end if;
  return public.set_who_gets_it(p_kind, p_assignment_id, 'only',
           array(select e.student_id from public.class_enrollments e
                  where e.class_id = v_work.class_id and e.student_id <> all (v_not) and not private.is_test_student(e.student_id)), v_grp, p_take);
end;
$$;

-- Said while assigning: used when the period's assignment is made.
create function public.choose_who_next(p_item_id uuid, p_class_id uuid, p_mode text, p_students uuid[], p_group_id uuid default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  if not exists (select 1 from public.classes c where c.id = p_class_id and c.teacher_id = v_uid) then
    perform private.deny();
  end if;
  delete from public.work_who_next w where (w.item_id = p_item_id and w.class_id = p_class_id) or w.made_at < now() - interval '1 day';
  if p_mode = 'all' then
    return;
  end if;
  if p_item_id is null or p_mode is null or p_mode not in ('except', 'only') or coalesce(cardinality(p_students), 0) = 0
     or exists (select 1 from unnest(p_students) x(id)
                 where not exists (select 1 from public.class_enrollments e
                                    where e.class_id = p_class_id and e.student_id = x.id and e.status = 'active')) then
    raise exception 'mastery_lab: a student isn''t in this period any more. Reload the page.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.class_enrollments e where e.class_id = p_class_id and e.status = 'active'
                    and not private.is_test_student(e.student_id) and (e.student_id = any (p_students)) = (p_mode = 'only')) then
    raise exception 'mastery_lab: choose at least one student who gets it' using errcode = '22023';
  end if;
  if p_group_id is not null and (p_mode <> 'only' or not exists (
       select 1 from public.student_groups g where g.id = p_group_id and g.class_id = p_class_id)) then
    raise exception 'mastery_lab: that group is gone. Reload the page.' using errcode = '22023';
  end if;
  insert into public.work_who_next (item_id, class_id, teacher_id, mode, students, group_id)
  values (p_item_id, p_class_id, v_uid, p_mode, p_students, p_group_id);
end;
$$;

create function private.tg_work_assigned()
returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_row  jsonb := to_jsonb(new);
  v_kind text := tg_argv[0];
  v      public.work_who_next;
begin
  delete from public.work_who_next w
   where w.item_id = (v_row ->> tg_argv[1])::uuid and w.class_id = new.class_id and w.teacher_id = new.teacher_id
     and w.made_at > now() - interval '15 minutes'
  returning * into v;
  if v.item_id is not null then
    insert into public.work_recipients (assignment_id, kind, class_id, teacher_id, mode, group_id)
    values (new.id, v_kind, new.class_id, new.teacher_id, v.mode, v.group_id);
    insert into public.work_not_given (assignment_id, student_id, class_id)
    select new.id, e.student_id, new.class_id from public.class_enrollments e
     where e.class_id = new.class_id and not private.is_test_student(e.student_id)
       and (e.student_id = any (v.students)) = (v.mode = 'except');
  end if;
  return new;
end;
$$;

create function private.tg_work_unassigned()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.work_recipients r where r.assignment_id = old.id;
  delete from public.work_student_dates d where d.assignment_id = old.id;
  return old;
end;
$$;

create trigger assignments_who after insert on public.assignments for each row execute function private.tg_work_assigned('practice', 'review_id');
create trigger assessment_assignments_who after insert on public.assessment_assignments for each row execute function private.tg_work_assigned('test', 'assessment_id');
create trigger lab_assignments_who after insert on public.lab_assignments for each row execute function private.tg_work_assigned('lab', 'activity_id');
create trigger video_assignments_who after insert on public.video_assignments for each row execute function private.tg_work_assigned('video', 'video_id');
create trigger hand_in_assignments_who after insert on public.hand_in_assignments for each row execute function private.tg_work_assigned('handin', 'hand_in_id');
create trigger assignments_who_gone after delete on public.assignments for each row execute function private.tg_work_unassigned();
create trigger assessment_assignments_who_gone after delete on public.assessment_assignments for each row execute function private.tg_work_unassigned();
create trigger lab_assignments_who_gone after delete on public.lab_assignments for each row execute function private.tg_work_unassigned();
create trigger video_assignments_who_gone after delete on public.video_assignments for each row execute function private.tg_work_unassigned();
create trigger hand_in_assignments_who_gone after delete on public.hand_in_assignments for each row execute function private.tg_work_unassigned();

-- Every assignment in a class, with its item, to compare a student's two periods.
create function private.class_work(p_class_id uuid)
returns table (assignment_id uuid, kind text, item_id uuid, teacher_id uuid)
language sql stable set search_path = '' as $$
  select a.id, 'practice', a.review_id, a.teacher_id from public.assignments a where a.class_id = p_class_id
  union all select a.id, 'test', a.assessment_id, a.teacher_id from public.assessment_assignments a where a.class_id = p_class_id
  union all select a.id, 'lab', a.activity_id, a.teacher_id from public.lab_assignments a where a.class_id = p_class_id
  union all select a.id, 'video', a.video_id, a.teacher_id from public.video_assignments a where a.class_id = p_class_id
  union all select a.id, 'handin', a.hand_in_id, a.teacher_id from public.hand_in_assignments a where a.class_id = p_class_id;
$$;

-- A student new to a period. Moved from another period of the class: they keep
-- what they had there, given or not. Otherwise "only some" work isn't theirs.
create function private.tg_who_joins()
returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  r      record;
  v_from uuid;
begin
  if private.is_test_student(new.student_id) then
    return new;
  end if;
  select e.class_id into v_from
    from public.class_enrollments e
    join public.classes c on c.id = e.class_id
   where c.course_id = (select x.course_id from public.classes x where x.id = new.class_id)
     and e.student_id = new.student_id and e.class_id <> new.class_id
   order by (e.status = 'active') desc, e.removed_at desc nulls last limit 1;
  for r in
    select w.assignment_id, w.kind, w.teacher_id, wr.mode, o.assignment_id is not null as had_there,
           o.assignment_id is not null and private.is_given(o.assignment_id, new.student_id) as had
      from private.class_work(new.class_id) w
      left join public.work_recipients wr on wr.assignment_id = w.assignment_id
      left join private.class_work(v_from) o on o.kind = w.kind and o.item_id = w.item_id
  loop
    continue when case when r.had_there then r.had else r.mode is distinct from 'only' end;
    insert into public.work_recipients (assignment_id, kind, class_id, teacher_id, mode)
    values (r.assignment_id, r.kind, new.class_id, r.teacher_id, 'except') on conflict (assignment_id) do nothing;
    insert into public.work_not_given (assignment_id, student_id, class_id)
    values (r.assignment_id, new.student_id, new.class_id) on conflict do nothing;
  end loop;
  return new;
end;
$$;
create trigger class_enrollments_who after insert on public.class_enrollments
  for each row execute function private.tg_who_joins();

-- "Keep up with this group": whoever is added gets the work given to it, until it's due.
create function private.tg_group_work()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.work_not_given n using public.work_recipients r
   where r.group_id = new.group_id and r.mode = 'only' and n.assignment_id = r.assignment_id and n.student_id = new.student_id
     and n.paused_attempt is null
     and coalesce(case r.kind
           when 'practice' then (select a.due_at from public.assignments a where a.id = r.assignment_id)
           when 'test' then (select coalesce(a.closes_at, a.due_at) from public.assessment_assignments a where a.id = r.assignment_id)
           when 'lab' then (select a.due_at from public.lab_assignments a where a.id = r.assignment_id)
           when 'video' then (select a.due_at from public.video_assignments a where a.id = r.assignment_id)
           else (select a.due_at from public.hand_in_assignments a where a.id = r.assignment_id) end, 'infinity'::timestamptz) > now();
  return new;
end;
$$;
create trigger student_group_members_work after insert or update of group_id on public.student_group_members
  for each row execute function private.tg_group_work();

-- Work can't start for a student who wasn't given it, whichever way it comes in.
create function private.tg_only_given()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.assignment_id is not null and not private.is_given(new.assignment_id, new.student_id) then
    if new.student_id = (select auth.uid()) then
      perform private.deny();
    end if;
    raise exception 'mastery_lab: this student wasn''t given this' using errcode = '55000';
  end if;
  return new;
end;
$$;
create trigger practice_attempts_only_given before insert on public.practice_attempts for each row execute function private.tg_only_given();
create trigger question_responses_only_given before insert on public.question_responses for each row execute function private.tg_only_given();
create trigger assessment_attempts_only_given before insert on public.assessment_attempts for each row execute function private.tg_only_given();
create trigger lab_attempts_only_given before insert on public.lab_attempts for each row execute function private.tg_only_given();
create trigger video_progress_only_given before insert on public.video_progress for each row execute function private.tg_only_given();
create trigger video_answers_only_given before insert on public.video_answers for each row execute function private.tg_only_given();
create trigger hand_in_pages_only_given before insert on public.hand_in_pages for each row execute function private.tg_only_given();

-- -----------------------------------------------------------------------------
-- 4. Different dates for some
-- -----------------------------------------------------------------------------

-- Their own opening, due and lock times, one save for all of them. A null opens
-- or locks is the period's. A test's own window needs a due time or a lock.
create function public.set_dates_for_students(p_kind text, p_assignment_id uuid, p_students uuid[], p_opens_at timestamptz, p_due_at timestamptz, p_locks_at timestamptz)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid     uuid := private.require_role('teacher');
  v_work    record;
  v_student uuid;
  v_opens   timestamptz;
  v_now_due timestamptz;
begin
  if coalesce(cardinality(p_students), 0) not between 1 and 200 then
    raise exception 'mastery_lab: choose at least one student' using errcode = '22023';
  end if;
  if p_opens_at is null and p_due_at is null and p_locks_at is null then
    raise exception 'mastery_lab: give them at least one date' using errcode = '22023';
  end if;
  v_work := private.own_work(p_kind, p_assignment_id, v_uid);
  if exists (select 1 from unnest(p_students) x(id)
              where not exists (select 1 from public.class_enrollments e
                                 where e.class_id = v_work.class_id and e.student_id = x.id and e.status = 'active')) then
    raise exception 'mastery_lab: a student isn''t in this period any more. Reload the page.' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_students) x(id) where not private.is_given(p_assignment_id, x.id)) then
    raise exception 'mastery_lab: give it to them first' using errcode = '22023';
  end if;
  if p_locks_at is not null and p_kind not in ('practice', 'test') then
    raise exception 'mastery_lab: only practice and tests have a grade lock' using errcode = '22023';
  end if;
  v_opens := coalesce(p_opens_at, v_work.opens_at);
  if coalesce(p_due_at, p_locks_at, v_work.due_at) <= v_opens then
    raise exception 'mastery_lab: it must be due after it opens' using errcode = '22023';
  end if;
  if p_locks_at < p_due_at then
    raise exception 'mastery_lab: the grade can''t lock before it''s due' using errcode = '22023';
  end if;

  foreach v_student in array array(select distinct x.id from unnest(p_students) x(id) order by x.id) loop
    if p_kind = 'test' then
      if coalesce(p_locks_at, p_due_at) is null then
        raise exception 'mastery_lab: say when it''s due for them' using errcode = '22023';
      end if;
      if coalesce(p_locks_at, p_due_at) <= now() then
        raise exception 'mastery_lab: their due time has passed' using errcode = '22023';
      end if;
      perform private.lock_student_settings(p_assignment_id, v_student, v_uid);
      update public.assessment_student_settings s
         set opens_at = v_opens, closes_at = coalesce(p_locks_at, p_due_at), due_at = p_due_at, updated_at = now()
       where s.assignment_id = p_assignment_id and s.student_id = v_student;
      continue;
    end if;
    if p_due_at is not null then
      v_now_due := case p_kind
        when 'practice' then private.effective_due_at(p_assignment_id, v_student)
        when 'lab' then (select d.due_at from public.lab_student_deadlines d where d.lab_assignment_id = p_assignment_id and d.student_id = v_student)
        when 'video' then (select d.due_at from public.video_student_settings d where d.assignment_id = p_assignment_id and d.student_id = v_student)
        else (select d.due_at from public.hand_in_student_settings d where d.assignment_id = p_assignment_id and d.student_id = v_student) end;
      if p_due_at is distinct from v_now_due then
        case p_kind
          when 'practice' then
            if p_due_at <= v_now_due then
              raise exception 'mastery_lab: a student''s own due time must be later than the one they have' using errcode = '22023';
            end if;
            perform public.extend_student_deadline(p_assignment_id, v_student, p_due_at, 'Different dates for some students');
          when 'lab' then perform public.set_lab_student_deadline(p_assignment_id, v_student, p_due_at);
          when 'video' then perform public.set_video_student_due(p_assignment_id, v_student, p_due_at);
          else perform public.set_hand_in_student_due(p_assignment_id, v_student, p_due_at);
        end case;
      end if;
    end if;
    if p_opens_at is null and p_locks_at is null then
      delete from public.work_student_dates d where d.assignment_id = p_assignment_id and d.student_id = v_student;
    else
      insert into public.work_student_dates (assignment_id, student_id, class_id, kind, opens_at, locks_at)
      values (p_assignment_id, v_student, v_work.class_id, p_kind, p_opens_at, p_locks_at)
      on conflict (assignment_id, student_id) do update set opens_at = excluded.opens_at, locks_at = excluded.locks_at, updated_at = now();
    end if;
  end loop;
end;
$$;

-- Back to the period's dates. A practice's later due time stays: like every
-- practice due time, it only ever moves later. Returns how many keep one.
create function public.clear_dates_for_students(p_kind text, p_assignment_id uuid, p_students uuid[])
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_uid  uuid := private.require_role('teacher');
  v_work record;
begin
  v_work := private.own_work(p_kind, p_assignment_id, v_uid);
  delete from public.work_student_dates d where d.assignment_id = p_assignment_id and d.student_id = any (p_students);
  if p_kind = 'test' then
    if exists (select 1 from public.assessment_attempts at
                where at.assignment_id = p_assignment_id and at.student_id = any (p_students) and at.status = 'in_progress') then
      raise exception 'mastery_lab: one of them is taking it right now' using errcode = '55000';
    end if;
    update public.assessment_student_settings s set opens_at = null, closes_at = null, due_at = null, updated_at = now()
     where s.assignment_id = p_assignment_id and s.student_id = any (p_students);
  elsif p_kind = 'lab' then
    delete from public.lab_student_deadlines d where d.lab_assignment_id = p_assignment_id and d.student_id = any (p_students);
  elsif p_kind = 'video' then
    update public.video_student_settings s set due_at = null, updated_at = now() where s.assignment_id = p_assignment_id and s.student_id = any (p_students);
  elsif p_kind = 'handin' then
    update public.hand_in_student_settings s set due_at = null, updated_at = now() where s.assignment_id = p_assignment_id and s.student_id = any (p_students);
  else
    return (select count(*)::int from public.assignment_student_deadlines d where d.assignment_id = p_assignment_id and d.student_id = any (p_students));
  end if;
  return 0;
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. The rule everywhere work meets a student. Each of these is as it was, with
--    the one condition added (private.is_given, or private.open_to where it also
--    looked at the opening time).
-- -----------------------------------------------------------------------------

-- A practice's lock for a student can be their own.

create or replace function private.practice_lock_at(p_assignment_id uuid, p_student_id uuid)
 returns timestamp with time zone
 language sql
 stable
 set search_path = ''
as $function$
  select case when coalesce(o.locks_at, a.grade_locks_at) is not null then greatest(coalesce(o.locks_at, a.grade_locks_at), a.due_at, d.due_at) end
    from public.assignments a
    left join public.assignment_student_deadlines d on d.assignment_id = a.id and d.student_id = p_student_id
    left join public.work_student_dates o on o.assignment_id = a.id and o.student_id = p_student_id
   where a.id = p_assignment_id
     and (p_student_id = (select auth.uid()) or a.teacher_id = (select auth.uid()) or (select auth.uid()) is null);
$function$;

create or replace function private.test_student_due_at(p_assignment_id uuid, p_student_id uuid)
 returns timestamp with time zone
 language plpgsql
 stable
 set search_path = ''
as $function$
begin
  return (select case when s.closes_at is null and aa.due_at is not null then
                   aa.due_at + make_interval(mins => private.test_extra_minutes(t.time_limit_minutes,
                                               private.test_student_multiplier(aa.id, p_student_id)))
                      when s.closes_at is not null and s.due_at is not null then
                   s.due_at + make_interval(mins => private.test_extra_minutes(t.time_limit_minutes,
                                              private.test_student_multiplier(aa.id, p_student_id)))
                 end
            from public.assessment_assignments aa
            join public.assessments t on t.id = aa.assessment_id
            left join public.assessment_student_settings s on s.assignment_id = aa.id and s.student_id = p_student_id
           where aa.id = p_assignment_id
           limit 1);
end;
$function$;

-- What a student can open, read and hand in.

create or replace function private.student_work(p_student_id uuid, p_class_ids uuid[])
 returns TABLE(course_id uuid, kind text, id uuid, title text, lab_id text, unit_id uuid, due_at timestamp with time zone, state text, started boolean, excused boolean, upcoming boolean)
 language sql
 stable
 set search_path = ''
as $function$
  select c.course_id, 'practice', a.id, r.title, null, act.unit_id, w.due_at,
         case when w.excused or w.done then 'done' when a.mode = 'graded' and w.due_at < now() then 'past_due' else 'open' end,
         exists (select 1 from public.question_responses q where q.assignment_id = a.id and q.student_id = p_student_id),
         w.excused, false
    from public.assignments a
    join public.classes c on c.id = a.class_id
    join public.reviews r on r.id = a.review_id
    left join lateral (select x.unit_id from public.activities x where x.course_id = c.course_id and x.review_id = a.review_id limit 1) act on true
    left join public.assignment_student_deadlines sd on sd.assignment_id = a.id and sd.student_id = p_student_id
    cross join lateral (
      select case when a.mode = 'graded' then greatest(a.due_at, coalesce(sd.due_at, a.due_at)) else a.due_at end as due_at,
             a.mode = 'graded' and private.is_excused('practice', a.id, p_student_id) as excused,
             case when a.mode = 'graded'
                  then exists (select 1 from public.assignment_results ar where ar.assignment_id = a.id and ar.student_id = p_student_id)
                  else exists (select 1 from public.assignment_objectives ao where ao.assignment_id = a.id)
                       and not exists (select 1 from public.assignment_objectives ao
                                        where ao.assignment_id = a.id
                                          and not exists (select 1 from public.objective_mastery om
                                                           where om.assignment_id = a.id and om.objective_id = ao.objective_id
                                                             and om.student_id = p_student_id and om.is_mastered))
             end as done) w
   where a.class_id = any (p_class_ids) and a.archived_at is null and private.open_to(a.id, p_student_id, a.opens_at)
     and private.practice_unit_shown(c.course_id, a.review_id)
  union all
  select c.course_id, 'lab', la.id, null, la.lab_id, act.unit_id, w.due_at,
         case when w.excused or w.handed_in then 'done' when (la.graded or la.completion) and w.due_at < now() then 'past_due' else 'open' end,
         w.handed_in or exists (select 1 from public.lab_attempts lt where lt.assignment_id = la.id and lt.student_id = p_student_id and lt.status = 'in_progress'),
         w.excused, false
    from public.lab_assignments la
    join public.classes c on c.id = la.class_id
    join public.activities act on act.id = la.activity_id and act.archived_at is null
    left join public.lab_student_deadlines sd on sd.lab_assignment_id = la.id and sd.student_id = p_student_id
    cross join lateral (
      select case when la.graded then greatest(la.due_at, coalesce(sd.due_at, la.due_at)) else la.due_at end as due_at,
             la.graded and private.is_excused('lab', la.id, p_student_id) as excused,
             exists (select 1 from public.lab_attempts lt where lt.assignment_id = la.id and lt.student_id = p_student_id and lt.status = 'handed_in') as handed_in) w
   where la.class_id = any (p_class_ids) and la.archived_at is null and private.open_to(la.id, p_student_id, la.opens_at) and private.unit_shown(act.unit_id)
  union all
  select c.course_id, 'video', va.id, v.title, null, act.unit_id, w.due_at,
         case when w.excused or w.done then 'done' when w.due_at < now() then 'past_due' else 'open' end,
         p.assignment_id is not null or coalesce(s.done, 0) > 0, w.excused, false
    from public.video_assignments va
    join public.classes c on c.id = va.class_id
    join public.videos v on v.id = va.video_id and v.archived_at is null
    join public.activities act on act.video_id = v.id
    left join public.video_student_settings ss on ss.assignment_id = va.id and ss.student_id = p_student_id
    left join public.video_progress p on p.assignment_id = va.id and p.student_id = p_student_id
    cross join lateral private.video_scores(va.id, p_student_id, null) s
    cross join lateral (
      select greatest(va.due_at, coalesce(ss.due_at, va.due_at)) as due_at,
             coalesce(ss.excused, false) or (va.excused_at is not null and s.finished_at is null) as excused,
             case when coalesce(s.total, 0) > 0 then s.finished_at is not null else p.completed_at is not null end as done) w
   where va.class_id = any (p_class_ids) and va.archived_at is null and private.open_to(va.id, p_student_id, va.opens_at) and private.unit_shown(act.unit_id)
  union all
  select c.course_id, 'handin', ha.id, h.title, null, act.unit_id, w.due_at,
         case when w.excused or w.handed_in then 'done' when w.due_at < now() then 'past_due' else 'open' end,
         w.handed_in or exists (select 1 from public.hand_in_pages g where g.assignment_id = ha.id and g.student_id = p_student_id and g.version_id is null),
         w.excused, false
    from public.hand_in_assignments ha
    join public.classes c on c.id = ha.class_id
    join public.hand_ins h on h.id = ha.hand_in_id and h.archived_at is null
    join public.activities act on act.hand_in_id = h.id
    cross join lateral (
      select private.hand_in_due_at(ha.id, p_student_id) as due_at,
             private.is_excused('handin', ha.id, p_student_id) as excused,
             exists (select 1 from public.hand_in_versions hv where hv.assignment_id = ha.id and hv.student_id = p_student_id) as handed_in) w
   where ha.class_id = any (p_class_ids) and ha.archived_at is null and private.open_to(ha.id, p_student_id, ha.opens_at) and private.unit_shown(act.unit_id)
  union all
  select c.course_id, t.kind::text, aa.id, t.title, null, act.unit_id, nullif(w.closes, 'infinity'::timestamptz),
         case when w.excused or w.last = 'submitted' then 'done' when w.last is null and now() >= w.closes then 'past_due' else 'open' end,
         w.last is not null, w.excused, w.last is null and now() < w.opens
    from public.assessment_assignments aa
    join public.classes c on c.id = aa.class_id
    join public.assessments t on t.id = aa.assessment_id and t.archived_at is null and t.status = 'published'
    join public.activities act on act.assessment_id = aa.assessment_id and act.course_id = c.course_id
    cross join lateral (
      select private.test_student_opens_at(aa.id, p_student_id) as opens,
             private.test_student_close_at(aa.id, p_student_id) as closes,
             aa.graded and private.is_excused('test', aa.id, p_student_id) as excused,
             (select case when at.status = 'in_progress' then 'in_progress' else 'submitted' end
                from public.assessment_attempts at
               where at.assignment_id = aa.id and at.student_id = p_student_id
               order by at.attempt_number desc limit 1) as last) w
   where aa.class_id = any (p_class_ids) and aa.archived_at is null and private.unit_shown(act.unit_id)
     and private.is_given(aa.id, p_student_id)
     -- The student's own page lists a test from a week before.
     and w.opens <= now() + interval '7 days';
$function$;

create or replace function private.can_read_assignment(p_assignment_id uuid)
 returns boolean
 language sql
 stable security definer cost 5000
 set search_path = ''
as $function$
  select exists (
    select 1
    from public.assignments a
    join public.classes c on c.id = a.class_id
    where a.id = p_assignment_id
      and (
        c.teacher_id = (select auth.uid())
        or (
          a.archived_at is null and c.archived_at is null and private.open_to(a.id, (select auth.uid()), a.opens_at)
          and exists (select 1 from public.class_enrollments e
                      where e.class_id = a.class_id and e.student_id = (select auth.uid())
                        and e.status = 'active')
        )
      )
  )
  or (private.is_given(p_assignment_id, (select auth.uid())) and private.has_history(p_assignment_id));
$function$;

create or replace function private.can_read_test(p_assessment_id uuid)
 returns boolean
 language sql
 stable security definer cost 5000
 set search_path = ''
as $function$
  select exists (select 1 from public.assessment_assignments aa
                   join public.class_enrollments e on e.class_id = aa.class_id
                  where aa.assessment_id = p_assessment_id and aa.archived_at is null
                    and private.is_given(aa.id, e.student_id)
                    and e.student_id = (select auth.uid()) and e.status = 'active');
$function$;

create or replace function private.can_see_hand_in(p_hand_in_id uuid)
 returns boolean
 language sql
 stable security definer cost 5000
 set search_path = ''
as $function$
  select exists (
    select 1
      from public.hand_in_assignments ha
      join public.classes c on c.id = ha.class_id and c.archived_at is null
      join public.class_enrollments e on e.class_id = ha.class_id and e.student_id = (select auth.uid()) and e.status = 'active'
      join public.hand_ins h on h.id = ha.hand_in_id and h.archived_at is null
      join public.activities act on act.hand_in_id = h.id
     where ha.hand_in_id = p_hand_in_id and ha.archived_at is null and private.open_to(ha.id, e.student_id, ha.opens_at)
       and private.unit_shown(act.unit_id)
  );
$function$;

create or replace function private.can_see_video_question_picture(p_question_id uuid, p_place text)
 returns boolean
 language sql
 stable security definer cost 1000
 set search_path = ''
as $function$
  select exists (select 1 from public.video_questions q where q.id = p_question_id and q.teacher_id = (select auth.uid()))
      or exists (
        select 1
          from public.video_questions q
          join public.videos v on v.id = q.video_id and v.archived_at is null
          join public.video_assignments va on va.video_id = q.video_id and va.archived_at is null and private.open_to(va.id, (select auth.uid()), va.opens_at)
          join public.classes c on c.id = va.class_id and c.archived_at is null
          join public.class_enrollments e on e.class_id = va.class_id and e.student_id = (select auth.uid()) and e.status = 'active'
          join public.activities act on act.course_id = c.course_id and act.video_id = q.video_id
         where q.id = p_question_id
           and private.unit_shown(act.unit_id)
           and (p_place <> 'feedback'
                -- A wrong try, judged as my_video_questions judges it (the key as it is now).
                or exists (select 1 from public.video_answers a
                             left join public.video_question_keys k on k.question_id = a.question_id
                            where a.assignment_id = va.id and a.student_id = e.student_id and a.question_id = q.id
                              and case when a.choice_id is not null then coalesce(a.choice_id <> k.correct_choice_id, false)
                                       when q.kind = 'number' then not coalesce(a.correct, false)
                                       else false end))
      );
$function$;

create or replace function private.can_upload_hand_in(p_name text)
 returns boolean
 language plpgsql
 stable security definer cost 5000
 set search_path = ''
as $function$
declare
  v_uid   uuid := (select auth.uid());
  v_parts text[] := string_to_array(p_name, '/');
  v_aid   uuid := private.hand_in_path_assignment(p_name);
  v_close timestamptz;
begin
  if v_uid is null or v_aid is null or cardinality(v_parts) <> 4 then
    return false;
  end if;
  if v_parts[3] = 'answers' then
    return v_parts[1] = v_uid::text and v_parts[4] ~ '^[0-9a-f-]{36}(\.jpg|\.pdf|\.docx|\.thumb\.jpg)$'
       and private.can_add_answer_files(v_aid, v_uid);
  end if;
  if v_parts[3] = 'draft' then
    if v_parts[1] <> v_uid::text
       or v_parts[4] !~ '^[0-9a-f-]{36}(\.jpg|\.pdf|\.docx|\.thumb\.jpg)$' then
      return false;
    end if;
    if not exists (
      select 1 from public.hand_in_assignments ha
        join public.classes c on c.id = ha.class_id and c.archived_at is null
        join public.class_enrollments e on e.class_id = ha.class_id and e.student_id = v_uid and e.status = 'active'
        join public.hand_ins h on h.id = ha.hand_in_id and h.archived_at is null
       where ha.id = v_aid and ha.archived_at is null and private.open_to(ha.id, v_uid, ha.opens_at)) then
      return false;
    end if;
    if private.is_excused('handin', v_aid, v_uid) then
      return false;
    end if;
    v_close := private.hand_in_close_at(v_aid, v_uid);
    return v_close is null or now() < v_close;
  end if;
  if v_parts[3] ~ '^v[0-9]{1,3}$' and v_parts[4] ~ '^handin-[0-9]+\.pdf$' then
    return exists (
      select 1 from public.hand_in_versions v
       where v.assignment_id = v_aid and v.student_id::text = v_parts[1]
         and v.version = substr(v_parts[3], 2)::int and v.stitch_status <> 'done'
         and (v.student_id = v_uid or v.teacher_id = v_uid));
  end if;
  return false;
end;
$function$;

create or replace function private.can_watch_video(p_video_id uuid)
 returns boolean
 language sql
 stable security definer cost 5000
 set search_path = ''
as $function$
  select exists (
    select 1
      from public.video_assignments va
      join public.classes c on c.id = va.class_id and c.archived_at is null
      join public.class_enrollments e on e.class_id = va.class_id and e.student_id = (select auth.uid()) and e.status = 'active'
      join public.videos v on v.id = va.video_id and v.archived_at is null
     where va.video_id = p_video_id and va.archived_at is null and private.open_to(va.id, e.student_id, va.opens_at)
  );
$function$;

create or replace function private.answer_photos_until(p_attempt_id uuid)
 returns timestamp with time zone
 language sql
 stable
 set search_path = ''
as $function$
  select at.submitted_at + make_interval(mins => t.paper_upload_minutes)
    from public.assessment_attempts at
    join public.assessment_assignments aa on aa.id = at.assignment_id
    join public.assessments t on t.id = aa.assessment_id
    join public.classes c on c.id = aa.class_id and c.archived_at is null
    join public.class_enrollments e on e.class_id = aa.class_id and e.student_id = at.student_id and e.status = 'active'
   where at.id = p_attempt_id and at.status <> 'in_progress' and private.takes_paper_photos(at.id)
     and private.is_given(aa.id, at.student_id)
     and not private.is_excused('test', aa.id, at.student_id)
     and cardinality(private.paper_question_numbers(at.id)) > 0;
$function$;

create or replace function private.practice_available(p_assignment_id uuid, p_student_id uuid)
 returns boolean
 language sql
 set search_path = ''
as $function$
  select exists (
    select 1
    from public.assignments a
    join public.classes c on c.id = a.class_id
    join public.class_enrollments e on e.class_id = a.class_id and e.student_id = p_student_id
    where a.id = p_assignment_id
      and a.archived_at is null
      and c.archived_at is null
      and e.status = 'active'
      and private.open_to(a.id, p_student_id, a.opens_at)
  );
$function$;

create or replace function private.live_hand_in_phone_code(p_token text)
 returns hand_in_phone_codes
 language plpgsql
 stable
 set search_path = ''
as $function$
declare
  v public.hand_in_phone_codes;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{43}$' then
    return null;
  end if;
  select * into v from public.hand_in_phone_codes c
   where c.token_hash = private.hand_in_code_hash(p_token)
     and c.stopped_at is null and c.expires_at > now();
  if v.id is null then
    return null;
  end if;
  if v.attempt_id is not null then
    -- Photos of paper answers: while there's time to add them.
    return case when private.answer_photos_until(v.attempt_id) > now() then v end;
  end if;
  if exists (select 1 from public.hand_in_versions x
              where x.assignment_id = v.assignment_id and x.student_id = v.student_id and x.handed_in_at >= v.created_at) then
    return null;
  end if;
  if not exists (
    select 1 from public.hand_in_assignments ha
      join public.classes c on c.id = ha.class_id and c.archived_at is null
      join public.class_enrollments e on e.class_id = ha.class_id and e.student_id = v.student_id and e.status = 'active'
      join public.hand_ins h on h.id = ha.hand_in_id and h.archived_at is null
     where ha.id = v.assignment_id and ha.archived_at is null and private.open_to(ha.id, v.student_id, ha.opens_at)
       and (private.hand_in_close_at(ha.id, v.student_id) is null or private.hand_in_close_at(ha.id, v.student_id) > now())) then
    return null;
  end if;
  return v;
end;
$function$;

create or replace function private.lock_my_hand_in(p_assignment_id uuid, p_student_id uuid)
 returns hand_in_assignments
 language plpgsql
 set search_path = ''
as $function$
declare
  v_ha public.hand_in_assignments;
begin
  select ha.* into v_ha
    from public.hand_in_assignments ha
    join public.classes c on c.id = ha.class_id and c.archived_at is null
    join public.class_enrollments e on e.class_id = ha.class_id and e.student_id = p_student_id and e.status = 'active'
    join public.hand_ins h on h.id = ha.hand_in_id and h.archived_at is null
   where ha.id = p_assignment_id and ha.archived_at is null and private.open_to(ha.id, p_student_id, ha.opens_at);
  if v_ha.id is null then
    perform private.deny();
  end if;
  perform pg_advisory_xact_lock(hashtextextended('hand_in:' || p_assignment_id::text || ':' || p_student_id::text, 0));
  if private.is_excused('handin', v_ha.id, p_student_id) then
    raise exception 'mastery_lab: your teacher excused you from this, so there''s nothing to hand in' using errcode = '55000';
  end if;
  perform private.refuse_late(v_ha.id);
  if private.hand_in_close_at(v_ha.id, p_student_id) <= now() then
    raise exception 'mastery_lab: hand-ins for this are closed' using errcode = '55000';
  end if;
  return v_ha;
end;
$function$;

create or replace function private.my_open_video(p_assignment_id uuid, p_student_id uuid)
 returns video_assignments
 language plpgsql
 stable
 set search_path = ''
as $function$
declare
  v_va public.video_assignments;
begin
  select va.* into v_va from public.video_assignments va
    join public.classes c on c.id = va.class_id and c.archived_at is null
    join public.class_enrollments e on e.class_id = va.class_id and e.student_id = p_student_id and e.status = 'active'
    join public.videos v on v.id = va.video_id and v.archived_at is null
   where va.id = p_assignment_id and va.archived_at is null and private.open_to(va.id, p_student_id, va.opens_at);
  if v_va.id is null then
    perform private.deny();
  end if;
  return v_va;
end;
$function$;

create or replace function private.my_missed_attempt(p_assignment_id uuid, p_student_id uuid)
 returns uuid
 language plpgsql
 stable
 set search_path = ''
as $function$
declare
  v_id uuid;
begin
  if not exists (select 1 from public.assessment_assignments aa
                   join public.assessments t on t.id = aa.assessment_id
                   join public.classes c on c.id = aa.class_id
                   join public.class_enrollments e on e.class_id = aa.class_id and e.student_id = p_student_id and e.status = 'active'
                  where aa.id = p_assignment_id and private.is_given(aa.id, p_student_id) and aa.archived_at is null and t.archived_at is null and c.archived_at is null) then
    return null;
  end if;
  v_id := private.test_counted_attempt(p_assignment_id, p_student_id);
  return case when v_id is not null and private.results_released(v_id) then v_id end;
end;
$function$;

create or replace function private.my_item_due_at(p_kind text, p_item_id uuid, p_student_id uuid)
 returns timestamp with time zone
 language sql
 stable
 set search_path = ''
as $function$
  select case p_kind
    when 'practice' then (
      select greatest(a.due_at, coalesce(sd.due_at, a.due_at))
        from public.assignments a
        join public.classes c on c.id = a.class_id and c.archived_at is null
        join public.class_enrollments ce on ce.class_id = a.class_id and ce.student_id = p_student_id and ce.status = 'active'
        left join public.assignment_student_deadlines sd on sd.assignment_id = a.id and sd.student_id = p_student_id
       where a.id = p_item_id and a.archived_at is null and private.open_to(a.id, p_student_id, a.opens_at))
    when 'lab' then (
      select greatest(la.due_at, coalesce(sd.due_at, la.due_at))
        from public.lab_assignments la
        join public.classes c on c.id = la.class_id and c.archived_at is null
        join public.class_enrollments ce on ce.class_id = la.class_id and ce.student_id = p_student_id and ce.status = 'active'
        left join public.lab_student_deadlines sd on sd.lab_assignment_id = la.id and sd.student_id = p_student_id
       where la.id = p_item_id and la.archived_at is null and private.open_to(la.id, p_student_id, la.opens_at))
    when 'video' then (
      select greatest(va.due_at, coalesce(ss.due_at, va.due_at))
        from public.video_assignments va
        join public.classes c on c.id = va.class_id and c.archived_at is null
        join public.class_enrollments ce on ce.class_id = va.class_id and ce.student_id = p_student_id and ce.status = 'active'
        left join public.video_student_settings ss on ss.assignment_id = va.id and ss.student_id = p_student_id
       where va.id = p_item_id and va.archived_at is null and private.open_to(va.id, p_student_id, va.opens_at))
    when 'handin' then (
      select private.hand_in_due_at(ha.id, p_student_id)
        from public.hand_in_assignments ha
        join public.classes c on c.id = ha.class_id and c.archived_at is null
        join public.class_enrollments ce on ce.class_id = ha.class_id and ce.student_id = p_student_id and ce.status = 'active'
       where ha.id = p_item_id and ha.archived_at is null and private.open_to(ha.id, p_student_id, ha.opens_at))
  end;
$function$;

create or replace function public.start_lab_attempt(p_lab_id text, p_lab_version text, p_mode lab_mode, p_start_new boolean DEFAULT false, p_assignment_id uuid DEFAULT NULL::uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path = ''
as $function$
declare
  v_uid uuid := private.require_role('student');
  v_attempt public.lab_attempts;
  v_class uuid;
  v_draw jsonb;
begin
  if not coalesce(private.lab_is_available(p_lab_id), false) then
    raise exception 'mastery_lab: unknown lab' using errcode = '22023';
  end if;
  if p_mode is null or p_lab_version is null or p_lab_version !~ '^[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}$' then
    raise exception 'mastery_lab: invalid lab attempt' using errcode = '22023';
  end if;

  if p_assignment_id is not null then
    select la.class_id into v_class
      from public.lab_assignments la
      join public.classes c on c.id = la.class_id
      join public.activities act on act.id = la.activity_id
      join public.class_enrollments e on e.class_id = la.class_id and e.student_id = v_uid and e.status = 'active'
     where la.id = p_assignment_id
       and la.archived_at is null and c.archived_at is null and act.archived_at is null
       and private.open_to(la.id, v_uid, la.opens_at);
    if v_class is null then
      perform private.deny();
    end if;
    if p_lab_id is distinct from (select la.lab_id from public.lab_assignments la where la.id = p_assignment_id) then
      raise exception 'mastery_lab: that assignment is a different lab' using errcode = '22023';
    end if;
    if private.is_excused('lab', p_assignment_id, v_uid) then
      raise exception 'mastery_lab: your teacher excused you from this, so there''s nothing to hand in' using errcode = '55000';
    end if;
    if p_mode <> 'guided' then
      raise exception 'mastery_lab: an assigned lab is done in guided mode' using errcode = '22023';
    end if;
  end if;

  -- One start at a time per student, lab, mode and assignment (two tabs
  -- pressing Enter together).
  perform pg_advisory_xact_lock(hashtextextended(
    'mastery_lab:lab:' || v_uid::text || ':' || p_lab_id || ':' || p_mode::text
      || ':' || coalesce(p_assignment_id::text, 'free'), 0));

  select * into v_attempt from public.lab_attempts a
   where a.student_id = v_uid and a.lab_id = p_lab_id and a.mode = p_mode and a.status = 'in_progress'
     and a.assignment_id is not distinct from p_assignment_id
   for update;
  if found and not coalesce(p_start_new, false) then
    return private.lab_attempt_payload(v_attempt.id, true, false);
  end if;
  if found then
    update public.lab_attempts a set status = 'abandoned', ended_at = clock_timestamp() where a.id = v_attempt.id;
  end if;

  insert into public.lab_attempts (student_id, lab_id, lab_version, mode, assignment_id, class_id)
  values (v_uid, p_lab_id, p_lab_version, p_mode, p_assignment_id, v_class)
  returning * into v_attempt;
  if p_lab_id = 'density' then
    v_draw := private.density_draw();
    insert into private.density_secrets (attempt_id, student_id, metal, samples, start_water_ml)
    values (v_attempt.id, v_uid, v_draw ->> 'metal', v_draw -> 'samples', (v_draw ->> 'start_water_ml')::numeric);
  else
    insert into public.lab_attempt_secrets (attempt_id, student_id, concentration_m, seed)
    values (v_attempt.id, v_uid, private.titration_unknown(), floor(random() * 4294967296)::bigint);
  end if;
  return private.lab_attempt_payload(v_attempt.id, true, false);
end;
$function$;

create or replace function private.save_lab_attempt(p_attempt lab_attempts, p_revision integer, p_tab_id uuid, p_events jsonb, p_trials jsonb, p_answers jsonb, p_resume_state jsonb)
 returns integer
 language plpgsql
 set search_path = ''
as $function$
declare
  v_last integer := p_attempt.last_event_seq;
  v_event jsonb;
  v_seq integer;
  v_type text;
  v_detail jsonb;
begin
  if p_attempt.assignment_id is not null and not private.is_given(p_attempt.assignment_id, p_attempt.student_id) then
    raise exception 'mastery_lab: this isn''t assigned to you any more' using errcode = '55000';
  end if;
  if p_tab_id is null then
    raise exception 'mastery_lab: a save needs its tab id' using errcode = '22023';
  end if;
  -- Another tab saved since this one last did (a reply this tab lost is fine).
  if p_revision is distinct from p_attempt.revision and p_tab_id is distinct from p_attempt.saved_by_tab then
    raise exception 'mastery_lab: this lab is open somewhere else' using errcode = '55000';
  end if;
  if p_events is not null and jsonb_typeof(p_events) <> 'array' then
    raise exception 'mastery_lab: events must be a list' using errcode = '22023';
  end if;

  for v_event in select value from jsonb_array_elements(coalesce(p_events, '[]'::jsonb)) loop
    if jsonb_typeof(v_event) <> 'object' or jsonb_typeof(v_event -> 'seq') <> 'number' then
      raise exception 'mastery_lab: invalid lab event' using errcode = '22023';
    end if;
    v_seq := (v_event ->> 'seq')::integer;
    v_type := v_event ->> 'type';
    v_detail := coalesce(v_event -> 'detail', '{}'::jsonb);
    if v_seq <= v_last then
      -- Already saved (a retried save): skipped if it's the same event.
      if not exists (
        select 1 from public.lab_attempt_events e
        where e.attempt_id = p_attempt.id and e.seq = v_seq and e.type = v_type and e.detail = v_detail
      ) then
        raise exception 'mastery_lab: lab event % differs from the one already saved', v_seq using errcode = '22023';
      end if;
      continue;
    end if;
    if v_seq <> v_last + 1 then
      raise exception 'mastery_lab: lab events must continue from %', v_last using errcode = '22023';
    end if;
    -- The test panel isn't available in saved attempts (design decision 2).
    if v_type = 'test_jump' then
      raise exception 'mastery_lab: test-panel events are not saved' using errcode = '22023';
    end if;
    insert into public.lab_attempt_events (attempt_id, student_id, seq, type, detail, client_at)
    values (p_attempt.id, p_attempt.student_id, v_seq, v_type, v_detail, (v_event ->> 'at')::timestamptz);
    v_last := v_seq;
  end loop;

  update public.lab_attempts a
     set trials = coalesce(p_trials, a.trials),
         answers = coalesce(p_answers, a.answers),
         resume_state = coalesce(p_resume_state, a.resume_state),
         revision = a.revision + 1,
         saved_by_tab = p_tab_id,
         last_event_seq = v_last,
         last_saved_at = clock_timestamp()
   where a.id = p_attempt.id;
  return p_attempt.revision + 1;
end;
$function$;

create or replace function public.start_assessment_attempt(p_assignment_id uuid, p_access_code text DEFAULT NULL::text)
 returns jsonb
 language plpgsql
 security definer
 set search_path = ''
as $function$
declare
  v_uid     uuid := private.require_role('student');
  v_aa      public.assessment_assignments;
  v_test    public.assessments;
  v_at      public.assessment_attempts;
  v_allowed integer;
  v_mult    numeric;
  v_limit   integer;
  v_close   timestamptz;
  v_code    text;
  v_tries   integer;
  v_used    integer;
  v_last    public.assessment_attempts;
  v_next    timestamptz;
  v_practice boolean := false;
begin
  select aa.* into v_aa
    from public.assessment_assignments aa
    join public.class_enrollments e on e.class_id = aa.class_id and e.student_id = v_uid and e.status = 'active'
   where aa.id = p_assignment_id and private.is_given(aa.id, v_uid);
  if v_aa.id is null then
    perform private.deny();
  end if;
  perform pg_advisory_xact_lock(hashtextextended('assessment_attempt:' || v_aa.id || ':' || v_uid, 0));
  perform private.close_expired_assessment_attempts(v_aa.id);

  select * into v_at from public.assessment_attempts at
   where at.assignment_id = v_aa.id and at.student_id = v_uid
   order by at.attempt_number desc limit 1;
  if v_at.id is not null and v_at.status = 'in_progress' then
    -- A reload (section 11): the page's "left" as it unloaded came within
    -- the last 5 seconds. Otherwise they opened it again.
    insert into public.assessment_events (attempt_id, assignment_id, student_id, kind)
    values (v_at.id, v_aa.id, v_uid,
            case when private.assessment_reload_left(v_at.id) is not null then 'reloaded' else 'resumed' end);
    return private.attempt_state(v_at.id, true);
  end if;
  v_allowed := private.test_attempts_allowed(v_aa.id, v_uid);
  v_used := private.test_attempts_used(v_aa.id, v_uid);
  select * into v_last from public.assessment_attempts at
   where at.assignment_id = v_aa.id and at.student_id = v_uid and not at.practice
   order by at.attempt_number desc limit 1;
  v_close := private.test_student_close_at(v_aa.id, v_uid);
  -- Used up, or closed for them: a practice retake once the assessment has
  -- closed for every period and the period allows it; otherwise as before.
  if v_used > 0 and ((v_allowed is not null and v_used >= v_allowed) or now() >= v_close)
     and private.test_practice_open(v_aa.id) then
    v_practice := true;
  elsif v_at.id is not null and v_allowed is not null and v_used >= v_allowed then
    return private.attempt_state(v_at.id, false);
  end if;
  if not v_practice and private.is_excused('test', v_aa.id, v_uid) then
    raise exception 'mastery_lab: your teacher excused you from this, so there''s nothing to take' using errcode = '55000';
  end if;
  -- The wait between attempts (nothing to type yet).
  v_next := private.test_next_attempt_at(v_aa.id, v_uid);
  if not v_practice and v_last.id is not null and v_next is not null and now() < v_next then
    return jsonb_build_object('attempt_wait_until', v_next, 'attempt_number', v_used + 1,
                              'attempts_allowed', v_allowed, 'attempt_id', v_last.id);
  end if;

  select * into v_test from public.assessments t where t.id = v_aa.assessment_id;
  if v_aa.archived_at is not null or v_test.archived_at is not null or v_test.status <> 'published'
     or exists (select 1 from public.classes c where c.id = v_aa.class_id and c.archived_at is not null) then
    perform private.deny();
  end if;
  if now() < private.test_student_opens_at(v_aa.id, v_uid) then
    raise exception 'mastery_lab: this test hasn''t opened yet' using errcode = '22023';
  end if;
  if now() >= v_close and not v_practice then
    raise exception 'mastery_lab: this test has closed' using errcode = '22023';
  end if;
  -- Every counted attempt needs the code (retakes stay in the room); a
  -- practice retake after everyone's closed doesn't.
  select c.code into v_code from public.assessment_access_codes c where c.assessment_id = v_test.id;
  if v_code is not null and not v_practice then
    v_tries := private.code_tries(v_aa.id, v_uid);
    if v_aa.code_lock_after is not null and v_tries >= v_aa.code_lock_after then
      return jsonb_build_object('code_error', 'Ask your teacher to let you in.', 'code_locked', true);
    end if;
    if nullif(btrim(coalesce(p_access_code, '')), '') is null then
      return jsonb_build_object('code_error', 'Enter the access code your teacher gives you.', 'code_locked', false);
    end if;
    -- Lock setting off: 2 seconds between a wrong code and the next try.
    -- The previous try's occurred_at is its transaction's start, so a try
    -- that queued behind it on the advisory lock is refused too.
    if v_aa.code_lock_after is null
       and exists (select 1 from public.assessment_events ev
                    where ev.assignment_id = v_aa.id and ev.student_id = v_uid and ev.kind = 'code_wrong'
                      and ev.occurred_at > clock_timestamp() - interval '2 seconds') then
      return jsonb_build_object('code_error', 'Wait a moment and try again.', 'code_locked', false, 'code_wait', true);
    end if;
    if btrim(p_access_code) is distinct from v_code then
      insert into public.assessment_events (attempt_id, assignment_id, student_id, kind, detail)
      values (null, v_aa.id, v_uid, 'code_wrong',
              case when v_aa.code_lock_after is not null and v_tries + 1 >= v_aa.code_lock_after
                   then jsonb_build_object('reason', 'locked') else '{}'::jsonb end);
      if v_aa.code_lock_after is not null and v_tries + 1 >= v_aa.code_lock_after then
        return jsonb_build_object('code_error', 'Ask your teacher to let you in.', 'code_locked', true);
      end if;
      return jsonb_build_object('code_error', 'That access code isn''t right.', 'code_locked', false);
    end if;
  end if;

  v_mult := private.test_student_multiplier(v_aa.id, v_uid);
  v_limit := v_test.time_limit_minutes + private.test_extra_minutes(v_test.time_limit_minutes, v_mult);

  insert into public.assessment_attempts (
    assignment_id, class_id, teacher_id, student_id, attempt_number, deadline_at, time_multiplier, practice)
  values (v_aa.id, v_aa.class_id, v_aa.teacher_id, v_uid, coalesce(v_at.attempt_number, 0) + 1,
          case when v_practice then now() + make_interval(mins => v_limit)
               else least(now() + make_interval(mins => v_limit), v_close) end,
          v_mult, v_practice)
  returning * into v_at;

  perform private.build_assessment_paper(v_at.id, v_uid, v_test);
  insert into public.assessment_events (attempt_id, assignment_id, student_id, kind, detail)
  values (v_at.id, v_aa.id, v_uid, 'started',
          case when v_at.attempt_number > 1 then jsonb_build_object('attempt_number', v_at.attempt_number)
               else '{}'::jsonb end
          || case when v_practice then jsonb_build_object('practice', true) else '{}'::jsonb end);
  return private.attempt_state(v_at.id, true);
end;
$function$;

create or replace function public.save_video_progress(p_assignment_id uuid, p_position numeric, p_segments jsonb)
 returns jsonb
 language plpgsql
 security definer
 set search_path = ''
as $function$
declare
  v_uid      uuid := private.require_role('student');
  v_va       public.video_assignments;
  v_video    public.videos;
  v_prog     public.video_progress;
  v_start    numeric;
  v_end      numeric;
  v_seg      jsonb;
  v_from     numeric;
  v_to       numeric;
  v_furthest numeric;
  v_counts   integer[];
  v_b        integer;
  v_segs     numeric[][] := '{}';
  v_changed  boolean;
  v_i        integer;
begin
  select va.* into v_va from public.video_assignments va
    join public.classes c on c.id = va.class_id and c.archived_at is null
    join public.class_enrollments e on e.class_id = va.class_id and e.student_id = v_uid and e.status = 'active'
   where va.id = p_assignment_id and va.archived_at is null and private.open_to(va.id, v_uid, va.opens_at);
  if v_va.id is null then
    perform private.deny();
  end if;
  select * into v_video from public.videos v where v.id = v_va.video_id;
  if v_video.archived_at is not null then
    perform private.deny();
  end if;
  if v_video.source = 'drive' then
    raise exception 'mastery_lab: this video can''t save your place' using errcode = '22023';
  end if;
  if p_position is null or p_position < 0 or p_position > 86400
     or p_segments is null or jsonb_typeof(p_segments) <> 'array' or jsonb_array_length(p_segments) > 200 then
    raise exception 'mastery_lab: invalid progress' using errcode = '22023';
  end if;

  v_start := coalesce(v_video.start_seconds, 0);
  v_end := coalesce(v_video.end_seconds, v_video.duration_seconds);

  insert into public.video_progress (assignment_id, class_id, student_id, position_seconds, furthest_seconds)
  values (v_va.id, v_va.class_id, v_uid, v_start, v_start)
  on conflict (assignment_id, student_id) do nothing;
  select * into v_prog from public.video_progress p
   where p.assignment_id = v_va.id and p.student_id = v_uid
   for no key update;

  v_counts := v_prog.watch_counts;
  v_furthest := greatest(v_prog.furthest_seconds, v_start);

  -- Read, clamp and sort the watched parts.
  for v_seg in select * from jsonb_array_elements(p_segments) loop
    if jsonb_typeof(v_seg) <> 'array' or jsonb_array_length(v_seg) <> 2
       or jsonb_typeof(v_seg->0) <> 'number' or jsonb_typeof(v_seg->1) <> 'number' then
      raise exception 'mastery_lab: invalid progress' using errcode = '22023';
    end if;
    v_from := greatest((v_seg->>0)::numeric, v_start);
    v_to := (v_seg->>1)::numeric;
    if v_end is not null then
      v_to := least(v_to, v_end);
    end if;
    v_to := least(v_to, 86400);
    if v_to > v_from then
      v_segs := v_segs || array[[v_from, v_to]];
    end if;
  end loop;

  if cardinality(v_segs) > 0 then
    -- Watch counts: each 5-second part whose middle a segment covers.
    for v_i in 1 .. array_length(v_segs, 1) loop
      v_from := v_segs[v_i][1];
      v_to := v_segs[v_i][2];
      for v_b in (floor(v_from / 5))::int .. least((ceil(v_to / 5))::int, 17280) - 1 loop
        if v_b * 5 + 2.5 >= v_from and v_b * 5 + 2.5 < v_to then
          while coalesce(cardinality(v_counts), 0) < v_b + 1 loop
            v_counts := v_counts || 0;
          end loop;
          v_counts[v_b + 1] := v_counts[v_b + 1] + 1;
        end if;
      end loop;
    end loop;

    -- Furthest: grow through parts that start at or before it (2 s slack),
    -- repeating while it grows (parts can arrive in any order).
    loop
      v_changed := false;
      for v_i in 1 .. array_length(v_segs, 1) loop
        if (v_video.skip_mode = 'free' or v_segs[v_i][1] <= v_furthest + 2) and v_segs[v_i][2] > v_furthest then
          v_furthest := v_segs[v_i][2];
          v_changed := true;
        end if;
      end loop;
      exit when not v_changed;
    end loop;
  end if;

  if v_video.skip_mode = 'free' then
    v_furthest := greatest(v_furthest, least(p_position, coalesce(v_end, p_position)));
  else
    v_furthest := least(v_furthest, greatest(v_prog.furthest_seconds,
                          private.video_reach_cap(v_start, v_prog.started_at, v_video.max_speed)));
  end if;

  update public.video_progress p
     set position_seconds = least(greatest(p_position, v_start), coalesce(v_end, p_position)),
         furthest_seconds = v_furthest,
         watch_counts = v_counts,
         updated_at = now(),
         completed_at = coalesce(p.completed_at, case when v_end is not null and v_furthest >= v_end - 2 then now() end)
   where p.assignment_id = v_va.id and p.student_id = v_uid
  returning * into v_prog;

  return jsonb_build_object('position', v_prog.position_seconds, 'furthest', v_prog.furthest_seconds,
                            'completed', v_prog.completed_at is not null);
end;
$function$;

create or replace function public.mark_video_watched(p_assignment_id uuid)
 returns void
 language plpgsql
 security definer
 set search_path = ''
as $function$
declare
  v_uid   uuid := private.require_role('student');
  v_va    public.video_assignments;
  v_video public.videos;
begin
  select va.* into v_va from public.video_assignments va
    join public.classes c on c.id = va.class_id and c.archived_at is null
    join public.class_enrollments e on e.class_id = va.class_id and e.student_id = v_uid and e.status = 'active'
   where va.id = p_assignment_id and va.archived_at is null and private.open_to(va.id, v_uid, va.opens_at);
  if v_va.id is null then
    perform private.deny();
  end if;
  select * into v_video from public.videos v where v.id = v_va.video_id;
  if v_video.archived_at is not null then
    perform private.deny();
  end if;
  if v_video.source <> 'drive' then
    raise exception 'mastery_lab: this video saves your place as you watch' using errcode = '22023';
  end if;
  insert into public.video_progress (assignment_id, class_id, student_id, completed_at)
  values (v_va.id, v_va.class_id, v_uid, now())
  on conflict (assignment_id, student_id) do update
    set completed_at = coalesce(public.video_progress.completed_at, now()), updated_at = now();
end;
$function$;

create or replace function public.assessment_needs_code(p_assignment_id uuid)
 returns boolean
 language plpgsql
 stable security definer
 set search_path = ''
as $function$
declare
  v_uid uuid := private.require_role('student');
begin
  if not exists (select 1 from public.assessment_assignments aa
                   join public.class_enrollments e on e.class_id = aa.class_id and e.student_id = v_uid and e.status = 'active'
                  where aa.id = p_assignment_id and private.is_given(aa.id, v_uid)) then
    perform private.deny();
  end if;
  return exists (select 1 from public.assessment_assignments aa
                   join public.assessment_access_codes c on c.assessment_id = aa.assessment_id
                  where aa.id = p_assignment_id);
end;
$function$;

create or replace function public.get_assessment_result(p_attempt_id uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path = ''
as $function$
declare
  v_uid uuid := private.require_role('student');
  v_at  public.assessment_attempts;
  v_aa  public.assessment_assignments;
  v_sc  public.assessment_attempt_scores;
  v_eff record;
begin
  select * into v_at from public.assessment_attempts at where at.id = p_attempt_id and at.student_id = v_uid;
  if v_at.id is null or not private.is_given(v_at.assignment_id, v_uid) then
    perform private.deny();
  end if;
  perform private.close_expired_assessment_attempts(v_at.assignment_id);
  select * into v_at from public.assessment_attempts at where at.id = p_attempt_id;
  select * into v_aa from public.assessment_assignments aa where aa.id = v_at.assignment_id;
  if not private.results_released(v_at.id) then
    return jsonb_build_object('status', v_at.status, 'submitted_at', v_at.submitted_at, 'released', false,
                              'being_graded', private.attempt_to_grade(v_at.id), 'results_release', v_aa.results_release, 'closes_at', v_aa.closes_at);
  end if;
  select * into v_sc from public.assessment_attempt_scores s where s.attempt_id = v_at.id;
  select * into v_eff from private.test_attempt_score(v_at.id);
  return jsonb_build_object(
    'status', v_at.status, 'submitted_at', v_at.submitted_at, 'released', true,
    'points_earned', v_eff.points_earned, 'points_possible', v_eff.points_possible, 'score_percent', v_eff.score_percent,
    'overridden', v_eff.overridden,
    'practice', v_at.practice,
    'attempt_number', v_at.attempt_number,
    'answers', case when private.attempt_answers_shown(v_at.id) then (
      select jsonb_agg(jsonb_build_object(
               'position', i.position,
               'prompt', q.prompt, 'prompt_html', q.prompt_html,
               'points', i.points,
               'answer_type', q.answer_type,
               'choices', coalesce((select jsonb_agg(jsonb_build_object('id', ch.id, 'body', ch.body, 'body_html', ch.body_html) order by o.n)
                                      from unnest(i.choice_order) with ordinality o(choice_id, n)
                                      join public.question_choices ch on ch.id = o.choice_id), '[]'::jsonb),
               'choice_id', r.value->>'choice_id',
               'correct_choice_id', k.correct_choice_id,
               -- All that apply: what was ticked, the right boxes and the part earned.
               'choice_ids', r.value->'choice_ids',
               'correct_choice_ids', case when q.answer_type = 'choices' then private.right_choice_ids(q.id) end,
               'part', (r.value->>'part')::numeric,
               -- Fill in the blanks: what was written, each blank right or wrong, the right answers.
               'blanks', case when q.answer_type = 'blanks' then private.blank_layout(q.id, v_at.id::text) end,
               'blank_answers', r.value->'blanks',
               'blank_results', r.value->'blank_results',
               'blanks_shown', case when q.answer_type = 'blanks' then private.blanks_shown(q.id) end,
               'earned', (r.value->>'points')::numeric,
               -- A number question: what was typed, the part that was off, and
               -- the right answer as practice shows it ("The answer: 0.250 M").
               'typed_answer', r.value->>'typed',
               'typed_unit', r.value->>'unit',
               'off_part', r.value->>'off_part',
               'number_answer', case when q.answer_type = 'number' then private.number_answer_shown(q.id) end,
               'ask', private.question_ask(q.id, q.answer_type, v_at.id::text || q.id::text),
               'placed', private.placed_marks(q.id, q.answer_type, (select an.given from public.assessment_answers an where an.attempt_id = i.attempt_id and an.question_id = i.question_id)),
               'given', (select an.given from public.assessment_answers an where an.attempt_id = i.attempt_id and an.question_id = i.question_id),
               -- What their own picks say, and the explanation; not on a question the teacher grades.
               'choice_feedback', private.picked_feedback(q.id, case when q.answer_type = 'choices'
                                    then array(select jsonb_array_elements_text(nullif(r.value -> 'choice_ids', 'null'::jsonb))::uuid)
                                    else array[(r.value ->> 'choice_id')::uuid] end),
               'explanation', case when q.answer_type not in ('written', 'paper') then k.explanation end,
               'explanation_html', case when q.answer_type not in ('written', 'paper') then k.explanation_html end,
               'ungraded', r.value ? 'ungraded' or r.value ? 'waiting',
               'comment', (select g.comment from public.assessment_answer_grades g where g.attempt_id = i.attempt_id and g.question_id = i.question_id),
               'rubric', (select jsonb_build_object('rubric', s.spec #> '{rubric,rubric}', 'earned', g.rubric_points, 'comments', g.rubric_comments)
                            from public.question_specs s
                            left join public.assessment_answer_grades g on g.attempt_id = i.attempt_id and g.question_id = i.question_id
                           where s.question_id = i.question_id and s.spec ? 'rubric'),
               'correct', (r.value->>'correct')::boolean)
               order by i.position)
        from public.assessment_attempt_items i
        join public.questions q on q.id = i.question_id
        join public.question_answer_keys k on k.question_id = i.question_id
        join lateral jsonb_array_elements(v_sc.item_results) r(value)
          on (r.value->>'question_id')::uuid = i.question_id
       where i.attempt_id = v_at.id) end)
    -- Answers scored with a rubric: how each row went comes with the score, whether or not the answers are shown.
    || coalesce((
      select jsonb_build_object('rubrics', jsonb_agg(jsonb_build_object(
               'position', i.position, 'points', i.points, 'points_earned', g.points, 'comment', g.comment,
               'rubric', s.spec #> '{rubric,rubric}', 'earned', g.rubric_points, 'comments', g.rubric_comments) order by i.position))
        from public.assessment_attempt_items i
        join public.question_specs s on s.question_id = i.question_id and s.spec ? 'rubric'
        join public.assessment_answer_grades g on g.attempt_id = i.attempt_id and g.question_id = i.question_id and g.rubric_points is not null
       where i.attempt_id = v_at.id
      having count(*) > 0), '{}'::jsonb);
end;
$function$;

-- Calendars, news and lists of work.

create or replace function private.student_due_events(p_student_id uuid, p_from timestamp with time zone, p_to timestamp with time zone)
 returns jsonb
 language sql
 stable
 set search_path = ''
as $function$
  select coalesce(jsonb_agg(e order by e->>'starts_at', e->>'id'), '[]'::jsonb) from (
    select jsonb_build_object(
             'kind', t.kind, 'id', aa.id, 'excused', private.is_excused('test', aa.id, ce.student_id), 'title', t.title, 'course_id', co.id, 'class', co.name, 'period', c.section,
             'starts_at', private.test_student_opens_at(aa.id, ce.student_id),
             'ends_at', nullif(private.test_student_close_at(aa.id, ce.student_id), 'infinity'::timestamptz)) as e
      from public.class_enrollments ce
      join public.classes c on c.id = ce.class_id and c.archived_at is null
      join public.courses co on co.id = c.course_id
      join public.assessment_assignments aa on aa.class_id = c.id and aa.archived_at is null
      join public.assessments t on t.id = aa.assessment_id and t.archived_at is null and t.status = 'published'
     where ce.student_id = p_student_id and ce.status = 'active' and private.is_given(aa.id, ce.student_id)
       and private.test_student_opens_at(aa.id, ce.student_id) between p_from and p_to
       and private.unit_shown((select act.unit_id from public.activities act
                                where act.course_id = c.course_id and act.assessment_id = aa.assessment_id limit 1))
    union all
    select jsonb_build_object(
             'kind', 'practice', 'id', a.id, 'excused', private.is_excused('practice', a.id, ce.student_id), 'title', r.title, 'course_id', co.id, 'class', co.name, 'period', c.section,
             'starts_at', greatest(a.due_at, coalesce(sd.due_at, a.due_at)), 'ends_at', null)
      from public.class_enrollments ce
      join public.classes c on c.id = ce.class_id and c.archived_at is null
      join public.courses co on co.id = c.course_id
      join public.assignments a on a.class_id = c.id and a.archived_at is null and private.open_to(a.id, ce.student_id, a.opens_at)
      join public.reviews r on r.id = a.review_id
      left join public.assignment_student_deadlines sd on sd.assignment_id = a.id and sd.student_id = ce.student_id
     where ce.student_id = p_student_id and ce.status = 'active'
       and greatest(a.due_at, coalesce(sd.due_at, a.due_at)) between p_from and p_to
       and private.practice_unit_shown(c.course_id, a.review_id)
    union all
    select jsonb_build_object(
             'kind', 'lab', 'id', la.id, 'excused', private.is_excused('lab', la.id, ce.student_id), 'title', null, 'lab_id', la.lab_id, 'course_id', co.id, 'class', co.name, 'period', c.section,
             'starts_at', greatest(la.due_at, coalesce(sd.due_at, la.due_at)), 'ends_at', null)
      from public.class_enrollments ce
      join public.classes c on c.id = ce.class_id and c.archived_at is null
      join public.courses co on co.id = c.course_id
      join public.lab_assignments la on la.class_id = c.id and la.archived_at is null and private.open_to(la.id, ce.student_id, la.opens_at)
      join public.activities act on act.id = la.activity_id and act.archived_at is null
      left join public.lab_student_deadlines sd on sd.lab_assignment_id = la.id and sd.student_id = ce.student_id
     where ce.student_id = p_student_id and ce.status = 'active'
       and greatest(la.due_at, coalesce(sd.due_at, la.due_at)) between p_from and p_to
       and private.unit_shown(act.unit_id)
    union all
    select jsonb_build_object(
             'kind', 'video', 'id', va.id, 'excused', private.is_excused('video', va.id, ce.student_id), 'title', v.title, 'course_id', co.id, 'class', co.name, 'period', c.section,
             'starts_at', greatest(va.due_at, coalesce(ss.due_at, va.due_at)), 'ends_at', null)
      from public.class_enrollments ce
      join public.classes c on c.id = ce.class_id and c.archived_at is null
      join public.courses co on co.id = c.course_id
      join public.video_assignments va on va.class_id = c.id and va.archived_at is null and private.open_to(va.id, ce.student_id, va.opens_at)
      join public.videos v on v.id = va.video_id and v.archived_at is null
      left join public.video_student_settings ss on ss.assignment_id = va.id and ss.student_id = ce.student_id
     where ce.student_id = p_student_id and ce.status = 'active'
       and greatest(va.due_at, coalesce(ss.due_at, va.due_at)) between p_from and p_to
       and private.unit_shown((select act.unit_id from public.activities act
                                where act.course_id = c.course_id and act.video_id = va.video_id limit 1))
    union all
    select jsonb_build_object(
             'kind', 'handin', 'id', ha.id, 'excused', private.is_excused('handin', ha.id, ce.student_id), 'title', h.title, 'course_id', co.id, 'class', co.name, 'period', c.section,
             'starts_at', private.hand_in_due_at(ha.id, ce.student_id), 'ends_at', null)
      from public.class_enrollments ce
      join public.classes c on c.id = ce.class_id and c.archived_at is null
      join public.courses co on co.id = c.course_id
      join public.hand_in_assignments ha on ha.class_id = c.id and ha.archived_at is null and private.open_to(ha.id, ce.student_id, ha.opens_at)
      join public.hand_ins h on h.id = ha.hand_in_id and h.archived_at is null
     where ce.student_id = p_student_id and ce.status = 'active'
       and private.hand_in_due_at(ha.id, ce.student_id) between p_from and p_to
       and private.unit_shown((select act.unit_id from public.activities act where act.hand_in_id = h.id))
  ) x;
$function$;

create or replace function private.student_key_dates(p_course_id uuid, p_unit_id uuid, p_class_ids uuid[], p_student_id uuid)
 returns jsonb
 language sql
 stable
 set search_path = ''
as $function$
  select coalesce(jsonb_agg(x.e order by coalesce(x.at, x.on_date + time '08:00' at time zone 'UTC'), x.e->>'title', x.e->>'id'), '[]'::jsonb)
    from (
      select w.at, null::date as on_date,
             jsonb_build_object('kind', t.kind, 'id', aa.id, 'title', t.title, 'at', w.at, 'ends_at', nullif(w.until, 'infinity'::timestamptz),
                                'minutes', t.time_limit_minutes + private.test_extra_minutes(t.time_limit_minutes, private.test_student_multiplier(aa.id, p_student_id)),
                                'excused', private.is_excused('test', aa.id, p_student_id)) as e
        from public.assessment_assignments aa
        join public.assessments t on t.id = aa.assessment_id and t.archived_at is null and t.status = 'published'
        join public.activities act on act.assessment_id = aa.assessment_id and act.course_id = p_course_id
        cross join lateral (select private.test_student_opens_at(aa.id, p_student_id) as at, private.test_student_close_at(aa.id, p_student_id) as until) w
       where aa.class_id = any (p_class_ids) and aa.archived_at is null and private.is_given(aa.id, p_student_id)
         and (p_unit_id is null or act.unit_id = p_unit_id) and private.unit_shown(act.unit_id)
         and greatest(w.at, coalesce(nullif(w.until, 'infinity'::timestamptz), w.at)) > now() - interval '12 hours'
      union all
      select w.at, null,
             jsonb_build_object('kind', 'lab', 'id', la.id, 'lab_id', la.lab_id, 'at', w.at, 'excused', private.is_excused('lab', la.id, p_student_id))
        from public.lab_assignments la
        join public.activities act on act.id = la.activity_id and act.archived_at is null
        left join public.lab_student_deadlines sd on sd.lab_assignment_id = la.id and sd.student_id = p_student_id
        cross join lateral (select greatest(la.due_at, coalesce(sd.due_at, la.due_at)) as at) w
       where la.class_id = any (p_class_ids) and la.archived_at is null and private.is_given(la.id, p_student_id)
         and (p_unit_id is null or act.unit_id = p_unit_id) and private.unit_shown(act.unit_id)
         and w.at > now() - interval '12 hours'
      union all
      select null, dp.on_date,
             jsonb_build_object('kind', 'added', 'id', d.id, 'title', d.title, 'note', d.note, 'on', dp.on_date, 'excused', false)
        from public.course_dates d
        join public.course_date_periods dp on dp.date_id = d.id and dp.class_id = any (p_class_ids)
        join public.units u on u.id = d.unit_id and u.course_id = p_course_id
       where (p_unit_id is null or d.unit_id = p_unit_id) and private.unit_shown(d.unit_id)
         -- A plain day, still shown that evening anywhere in the US.
         and dp.on_date >= ((now() - interval '12 hours') at time zone 'UTC')::date) x;
$function$;

create or replace function public.calendar_feed(p_token text)
 returns jsonb
 language plpgsql
 security definer
 set search_path = ''
as $function$
declare
  v_feed public.calendar_feeds;
  v_from timestamptz := now() - interval '14 days';
  v_to   timestamptz := now() + interval '60 days';
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{43}$' then
    return null;
  end if;
  select * into v_feed from public.calendar_feeds f
   where f.token_hash = private.calendar_token_hash(p_token) and f.revoked_at is null;
  if v_feed.student_id is null then
    return null;
  end if;
  if v_feed.last_fetched_at is null or v_feed.last_fetched_at < now() - interval '5 minutes' then
    update public.calendar_feeds f set last_fetched_at = now() where f.student_id = v_feed.student_id;
  end if;

  return jsonb_build_object('generated_at', now(), 'events', coalesce((
    select jsonb_agg(e order by e->>'starts_at', e->>'id') from (
      -- Quizzes and tests: the student's own window and extra time.
      select jsonb_build_object(
               'kind', t.kind, 'id', aa.id, 'title', t.title, 'class', co.name, 'period', c.section,
               'starts_at', private.test_student_opens_at(aa.id, ce.student_id),
               'ends_at', nullif(private.test_student_close_at(aa.id, ce.student_id), 'infinity'::timestamptz)) as e
        from public.class_enrollments ce
        join public.classes c on c.id = ce.class_id and c.archived_at is null
        join public.courses co on co.id = c.course_id
        join public.assessment_assignments aa on aa.class_id = c.id and aa.archived_at is null
        join public.assessments t on t.id = aa.assessment_id and t.archived_at is null and t.status = 'published'
       where ce.student_id = v_feed.student_id and ce.status = 'active'
         and private.is_given(aa.id, ce.student_id)
         and not private.is_excused('test', aa.id, ce.student_id)
         and private.test_student_opens_at(aa.id, ce.student_id) between v_from and v_to
         and private.unit_shown((select act.unit_id from public.activities act
                                  where act.course_id = c.course_id and act.assessment_id = aa.assessment_id limit 1))
      union all
      -- Practice with a due time, once it has opened.
      select jsonb_build_object(
               'kind', 'practice', 'id', a.id, 'title', r.title, 'class', co.name, 'period', c.section,
               'starts_at', greatest(a.due_at, coalesce(sd.due_at, a.due_at)), 'ends_at', null)
        from public.class_enrollments ce
        join public.classes c on c.id = ce.class_id and c.archived_at is null
        join public.courses co on co.id = c.course_id
        join public.assignments a on a.class_id = c.id and a.archived_at is null and private.open_to(a.id, ce.student_id, a.opens_at)
        join public.reviews r on r.id = a.review_id
        left join public.assignment_student_deadlines sd on sd.assignment_id = a.id and sd.student_id = ce.student_id
       where ce.student_id = v_feed.student_id and ce.status = 'active'
         and not private.is_excused('practice', a.id, ce.student_id)
         and greatest(a.due_at, coalesce(sd.due_at, a.due_at)) between v_from and v_to
         and private.practice_unit_shown(c.course_id, a.review_id)
      union all
      -- Labs with a due time, once opened (the app names the lab from lab_id).
      select jsonb_build_object(
               'kind', 'lab', 'id', la.id, 'title', null, 'lab_id', la.lab_id, 'class', co.name, 'period', c.section,
               'starts_at', greatest(la.due_at, coalesce(sd.due_at, la.due_at)), 'ends_at', null)
        from public.class_enrollments ce
        join public.classes c on c.id = ce.class_id and c.archived_at is null
        join public.courses co on co.id = c.course_id
        join public.lab_assignments la on la.class_id = c.id and la.archived_at is null and private.open_to(la.id, ce.student_id, la.opens_at)
        join public.activities act on act.id = la.activity_id and act.archived_at is null
        left join public.lab_student_deadlines sd on sd.lab_assignment_id = la.id and sd.student_id = ce.student_id
       where ce.student_id = v_feed.student_id and ce.status = 'active'
         and not private.is_excused('lab', la.id, ce.student_id)
         and greatest(la.due_at, coalesce(sd.due_at, la.due_at)) between v_from and v_to
         and private.unit_shown(act.unit_id)
      union all
      -- Videos with a due time, once opened.
      select jsonb_build_object(
               'kind', 'video', 'id', va.id, 'title', v.title, 'class', co.name, 'period', c.section,
               'starts_at', greatest(va.due_at, coalesce(ss.due_at, va.due_at)), 'ends_at', null)
        from public.class_enrollments ce
        join public.classes c on c.id = ce.class_id and c.archived_at is null
        join public.courses co on co.id = c.course_id
        join public.video_assignments va on va.class_id = c.id and va.archived_at is null and private.open_to(va.id, ce.student_id, va.opens_at)
        join public.videos v on v.id = va.video_id and v.archived_at is null
        left join public.video_student_settings ss on ss.assignment_id = va.id and ss.student_id = ce.student_id
       where ce.student_id = v_feed.student_id and ce.status = 'active'
         and not private.is_excused('video', va.id, ce.student_id)
         and greatest(va.due_at, coalesce(ss.due_at, va.due_at)) between v_from and v_to
         and private.unit_shown((select act.unit_id from public.activities act
                                  where act.course_id = c.course_id and act.video_id = va.video_id limit 1))
      union all
      -- Hand-ins with a due time, once opened.
      select jsonb_build_object(
               'kind', 'handin', 'id', ha.id, 'title', h.title, 'class', co.name, 'period', c.section,
               'starts_at', private.hand_in_due_at(ha.id, ce.student_id), 'ends_at', null)
        from public.class_enrollments ce
        join public.classes c on c.id = ce.class_id and c.archived_at is null
        join public.courses co on co.id = c.course_id
        join public.hand_in_assignments ha on ha.class_id = c.id and ha.archived_at is null and private.open_to(ha.id, ce.student_id, ha.opens_at)
        join public.hand_ins h on h.id = ha.hand_in_id and h.archived_at is null
       where ce.student_id = v_feed.student_id and ce.status = 'active'
         and not private.is_excused('handin', ha.id, ce.student_id)
         and private.hand_in_due_at(ha.id, ce.student_id) between v_from and v_to
         and private.unit_shown((select act.unit_id from public.activities act where act.hand_in_id = h.id))
    ) x), '[]'::jsonb));
end;
$function$;

create or replace function public.my_new_results()
 returns TABLE(assessment_assignment_id uuid, released_at timestamp with time zone)
 language plpgsql
 stable security definer
 set search_path = ''
as $function$
declare
  v_uid uuid := private.require_role('student');
begin
  return query
  select x.id, x.released_at
    from (
      select aa.id,
             greatest(at.submitted_at,
                      -- Graded by hand: news once the last answer has its points.
                      (select max(g.graded_at) from public.assessment_answer_grades g where g.attempt_id = at.id), least(
               aa.results_released_at,
               case when aa.results_release = 'on_submit' then at.submitted_at end,
               case when aa.results_release = 'after_close'
                    then greatest(private.test_results_close(aa.id), private.test_student_results_close(aa.id, v_uid)) end
             )) as released_at
        from public.class_enrollments ce
        join public.classes c on c.id = ce.class_id and c.archived_at is null
        join public.assessment_assignments aa on aa.class_id = c.id and aa.archived_at is null
        join public.assessments t on t.id = aa.assessment_id and t.archived_at is null and t.status = 'published'
        cross join lateral (select private.test_counted_attempt(aa.id, v_uid) as id) cnt
        join public.assessment_attempts at on at.id = cnt.id
       where ce.student_id = v_uid and ce.status = 'active' and private.is_given(aa.id, v_uid)
         and private.results_released(cnt.id)
    ) x
   where x.released_at > now() - interval '3 days' and x.released_at <= now()
   order by x.released_at desc, x.id
   limit 20;
end;
$function$;

create or replace function public.my_scores()
 returns TABLE(kind text, assignment_id uuid, title text, test_kind text, course_id uuid, course_name text, teacher text, at timestamp with time zone, has_note boolean)
 language plpgsql
 stable security definer
 set search_path = ''
as $function$
declare
  v_uid uuid := private.require_role('student');
begin
  return query
  select x.kind, x.id, x.title, x.test_kind, x.course_id, x.course_name, x.teacher, x.at, x.has_note
    from (
      -- Quizzes and tests, exactly as my_new_results finds them.
      select 'test'::text as kind, aa.id, t.title, t.kind::text as test_kind, co.id as course_id, co.name as course_name, tp.display_name as teacher,
             greatest(at.submitted_at,
                      (select max(g.graded_at) from public.assessment_answer_grades g where g.attempt_id = at.id), least(
               aa.results_released_at,
               case when aa.results_release = 'on_submit' then at.submitted_at end,
               case when aa.results_release = 'after_close'
                    then greatest(private.test_results_close(aa.id), private.test_student_results_close(aa.id, v_uid)) end)) as at,
             exists (select 1 from public.assessment_answer_grades g where g.attempt_id = at.id and btrim(coalesce(g.comment, '')) <> '') as has_note
        from public.class_enrollments ce
        join public.classes c on c.id = ce.class_id and c.archived_at is null
        join public.courses co on co.id = c.course_id
        join public.profiles tp on tp.id = c.teacher_id
        join public.assessment_assignments aa on aa.class_id = c.id and aa.archived_at is null
        join public.assessments t on t.id = aa.assessment_id and t.archived_at is null and t.status = 'published'
        cross join lateral (select private.test_counted_attempt(aa.id, v_uid) as id) cnt
        join public.assessment_attempts at on at.id = cnt.id
       where ce.student_id = v_uid and ce.status = 'active' and private.is_given(aa.id, v_uid) and private.results_released(cnt.id)
      union all
      select 'handin', ha.id, h.title, case when g.total is null then 'feedback' end, co.id, co.name, tp.display_name,
             greatest(g.graded_at, ha.results_released_at,
                      case when private.hand_in_release_of(ha.hand_in_id) = 'after_close' and ha.results_released_at is null
                           then coalesce(private.hand_in_close_at(ha.id, v_uid), private.hand_in_due_at(ha.id, v_uid)) end),
             g.total is not null and (btrim(coalesce(g.note, '')) <> '' or exists (select 1 from jsonb_array_elements_text(g.rubric_comments) t where t.value <> '')
                                      or exists (select 1 from public.hand_in_marks m where m.version_id = v.id))
        from public.class_enrollments ce
        join public.classes c on c.id = ce.class_id and c.archived_at is null
        join public.courses co on co.id = c.course_id
        join public.profiles tp on tp.id = c.teacher_id
        join public.hand_in_assignments ha on ha.class_id = c.id and ha.archived_at is null
        join public.hand_ins h on h.id = ha.hand_in_id and h.archived_at is null
        join public.hand_in_versions v on v.assignment_id = ha.id and v.student_id = v_uid
        join public.hand_in_grades g on g.version_id = v.id and (g.total is not null or g.graded_at is not null)
       where ce.student_id = v_uid and ce.status = 'active' and private.is_given(ha.id, v_uid) and private.hand_in_released(v.id)
         and not exists (select 1 from public.hand_in_versions n where n.assignment_id = v.assignment_id and n.student_id = v_uid and n.version > v.version
                            and private.hand_in_released(n.id))
    ) x
   where x.at > now() - interval '14 days' and x.at <= now()
   order by x.at desc, x.id
   limit 50;
end;
$function$;

create or replace function public.my_test_skills(p_assignment_ids uuid[])
 returns TABLE(assessment_assignment_id uuid, objective_id uuid, title text)
 language plpgsql
 stable security definer
 set search_path = ''
as $function$
declare
  v_uid uuid := private.require_role('student');
begin
  if cardinality(coalesce(p_assignment_ids, '{}')) > 100 then
    raise exception 'mastery_lab: at most 100 tests at once' using errcode = '22023';
  end if;
  return query
  select distinct aa.id, lo.id, lo.title
    from public.assessment_assignments aa
    join public.class_enrollments ce on ce.class_id = aa.class_id and ce.student_id = v_uid and ce.status = 'active'
    join public.assessments t on t.id = aa.assessment_id
    join public.assessment_items i on i.assessment_id = t.id
    left join public.questions q on q.id = i.question_id
    join public.learning_objectives lo on lo.id = coalesce(i.objective_id, q.objective_id)
   where aa.id = any (coalesce(p_assignment_ids, '{}'))
     and aa.archived_at is null and private.is_given(aa.id, v_uid) and t.archived_at is null and t.status = 'published'
     and lo.id <> t.test_only_objective_id
     and lo.archived_at is null
   order by 1, 3;
end;
$function$;

create or replace function public.my_upcoming_work()
 returns TABLE(kind text, course_id uuid, unit_id uuid, activity_id uuid, item_position integer, title text, lab_id text, opens_at timestamp with time zone)
 language sql
 stable security definer
 set search_path = ''
as $function$
  -- Practice the student's active period gets later.
  select 'practice', c.course_id, act.unit_id, act.id, act.position, r.title, null::text, private.opens_for(a.id, ce.student_id, a.opens_at)
    from public.class_enrollments ce
    join public.assignments a on a.class_id = ce.class_id
    join public.classes c on c.id = a.class_id
    join public.reviews r on r.id = a.review_id
    join public.activities act on act.course_id = c.course_id and act.review_id = a.review_id and act.archived_at is null
   where ce.student_id = (select auth.uid())
     and ce.status = 'active'
     and a.archived_at is null
     and c.archived_at is null
     and private.is_given(a.id, ce.student_id) and private.opens_for(a.id, ce.student_id, a.opens_at) > now()
     and private.unit_shown(act.unit_id)
  union all
  -- Labs the student's active period gets later.
  select 'lab', c.course_id, act.unit_id, act.id, act.position, null::text, la.lab_id, private.opens_for(la.id, ce.student_id, la.opens_at)
    from public.class_enrollments ce
    join public.lab_assignments la on la.class_id = ce.class_id
    join public.classes c on c.id = la.class_id
    join public.activities act on act.id = la.activity_id
   where ce.student_id = (select auth.uid())
     and ce.status = 'active'
     and la.archived_at is null
     and act.archived_at is null
     and c.archived_at is null
     and private.is_given(la.id, ce.student_id) and private.opens_for(la.id, ce.student_id, la.opens_at) > now()
     and private.unit_shown(act.unit_id);
$function$;

-- Grades, and everything counted.

create or replace function private.grades_to_come(p_course_id uuid, p_student_id uuid)
 returns jsonb
 language plpgsql
 stable
 set search_path = ''
as $function$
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
           and private.unit_shown(act.unit_id) and not private.is_excused('test', aa.id, p_student_id) and private.is_given(aa.id, p_student_id)
        union all
        select 'lab', la.id, la.activity_id, la.class_id, null, null, private.opens_for(la.id, p_student_id, la.opens_at), greatest(la.due_at, coalesce(sd.due_at, la.due_at))
          from public.lab_assignments la
          join public.activities act on act.id = la.activity_id and act.archived_at is null
          left join public.lab_student_deadlines sd on sd.lab_assignment_id = la.id and sd.student_id = p_student_id
         where la.class_id = any (v_periods) and la.archived_at is null and la.graded
           and private.unit_shown(act.unit_id) and not private.is_excused('lab', la.id, p_student_id) and private.is_given(la.id, p_student_id)) x
      join public.activities act on act.id = x.activity_id
      left join (select t.item_id, t.term, t.part from private.item_terms(p_course_id, v_terms) t where v_terms.id is not null) it on it.item_id = x.id
     where x.opens_at > now());
end;
$function$;

create or replace function private.finalize_student_core(p_assignment_id uuid, p_student_id uuid, p_actor uuid, p_method finalization_method)
 returns text
 language plpgsql
 set search_path = ''
as $function$
declare
  v_a            record;
  v_eff          timestamptz;
  v_status       public.enrollment_status;
  v_total        int;
  v_count        int := 0;
  v_best_pct     numeric(5,2);
  v_best_m       int := 0;
  v_best_id      bigint;
  v_best_seq     int;
  v_best_at      timestamptz;
  v_last_id      bigint;
  v_last_seq     int;
  v_snap_pct     numeric(5,2);
  v_snap_id      bigint;
  v_snap_seq     int;
  v_prog         record;
  v_disc         jsonb := '[]'::jsonb;
  v_expected     int := 0;
  v_prev_at      timestamptz;
  v_rows         int;
  v_obj          uuid;
  v_best_c       boolean := false;
  v_has_best     boolean := false;
  v_carried      int := 0;
  v_moved        timestamptz;
  v_own          boolean;
  v_chk_pct      numeric(5,2);
  v_chk_id       bigint;
  v_chk_seq      int;
  r              record;
  s              record;
begin
  if exists (
    select 1 from public.assignment_results ar
    where ar.assignment_id = p_assignment_id and ar.student_id = p_student_id
  ) then
    return 'already_finalized';
  end if;

  select a.* into v_a from public.assignments a where a.id = p_assignment_id;
  if v_a.mode <> 'graded' then
    raise exception 'mastery_lab: formative assignments are never finalized';
  end if;

  v_eff := private.effective_due_at(p_assignment_id, p_student_id);
  if clock_timestamp() <= v_eff then
    return 'pending';
  end if;

  if not private.is_given(p_assignment_id, p_student_id) or not private.was_enrolled_during(v_a.class_id, p_student_id, v_a.opens_at, v_eff) then
    return 'ineligible';
  end if;

  select e.status into v_status
  from public.class_enrollments e
  where e.class_id = v_a.class_id and e.student_id = p_student_id;

  select count(*) into v_total from public.assignment_objectives ao where ao.assignment_id = p_assignment_id;

  -- Verify response ordering over ALL of the student's responses:
  -- response_seq must run 1..n and answered_at must never decrease.
  for r in
    select qr.id, qr.response_seq, qr.answered_at
    from public.question_responses qr
    where qr.assignment_id = p_assignment_id and qr.student_id = p_student_id
    order by qr.response_seq, qr.id
  loop
    v_expected := v_expected + 1;
    if r.response_seq <> v_expected or (v_prev_at is not null and r.answered_at < v_prev_at) then
      v_disc := v_disc || jsonb_build_array(jsonb_build_object(
        'kind', 'response_order', 'response_id', r.id,
        'stored', jsonb_build_object('response_seq', r.response_seq, 'answered_at', r.answered_at),
        'recalculated', jsonb_build_object('response_seq', v_expected, 'min_answered_at', v_prev_at)));
    end if;
    v_prev_at := greatest(coalesce(v_prev_at, r.answered_at), r.answered_at);
  end loop;

  -- Snapshots taken before earlier work was carried in didn't know about it, so
  -- only the ones taken since are compared.
  select max(cp.moved_at) into v_moved
  from public.carried_progress cp
  where cp.assignment_id = p_assignment_id and cp.student_id = p_student_id;

  -- Recalculate from scratch: eligible responses only, regraded.
  for r in select * from private.replay_mastery(p_assignment_id, p_student_id, v_eff, true) loop
    if r.carried then
      v_carried := v_carried + 1;
    else
      v_count := v_count + 1;
      v_last_id := r.response_id;
      v_last_seq := r.response_seq;
    end if;

    -- Highest overall %; earliest response_seq wins ties; set even at 0%.
    if not v_has_best or r.overall_pct > v_best_pct then
      v_has_best := true;
      v_best_c := r.carried;
      v_best_pct := r.overall_pct;
      v_best_m := r.objectives_mastered;
      v_best_id := case when r.carried then null else r.response_id end;
      v_best_seq := r.response_seq;
      v_best_at := r.answered_at;
    end if;

    -- The old period's record checks its own answers.
    continue when r.carried;
    v_own := v_moved is null or r.answered_at > v_moved;
    if v_own and (v_chk_id is null or r.overall_pct > v_chk_pct) then
      v_chk_pct := r.overall_pct;
      v_chk_id := r.response_id;
      v_chk_seq := r.response_seq;
    end if;

    if r.is_correct is distinct from r.stored_is_correct then
      v_disc := v_disc || jsonb_build_array(jsonb_build_object(
        'kind', 'regrade', 'response_id', r.response_id,
        'stored', jsonb_build_object('is_correct', r.stored_is_correct),
        'recalculated', jsonb_build_object('is_correct', r.is_correct)));
    end if;

    continue when not v_own;
    select ms.* into s from public.mastery_snapshots ms where ms.response_id = r.response_id;
    if not found then
      v_disc := v_disc || jsonb_build_array(jsonb_build_object(
        'kind', 'missing_snapshot', 'response_id', r.response_id,
        'stored', null,
        'recalculated', jsonb_build_object('overall_pct', r.overall_pct,
                                           'mastered_objective_ids', to_jsonb(r.mastered_objective_ids))));
    else
      if s.overall_pct <> r.overall_pct then
        v_disc := v_disc || jsonb_build_array(jsonb_build_object(
          'kind', 'snapshot_overall', 'response_id', r.response_id,
          'stored', jsonb_build_object('overall_pct', s.overall_pct),
          'recalculated', jsonb_build_object('overall_pct', r.overall_pct)));
      end if;
      -- One row per objective whose mastered state differs.
      for v_obj in
        select x from unnest(s.mastered_objective_ids) as x
        where x <> all (r.mastered_objective_ids)
        union
        select y from unnest(r.mastered_objective_ids) as y
        where y <> all (s.mastered_objective_ids)
      loop
        v_disc := v_disc || jsonb_build_array(jsonb_build_object(
          'kind', 'snapshot_objectives', 'response_id', r.response_id, 'objective_id', v_obj,
          'stored', jsonb_build_object('mastered', v_obj = any (s.mastered_objective_ids)),
          'recalculated', jsonb_build_object('mastered', v_obj = any (r.mastered_objective_ids))));
      end loop;
    end if;
  end loop;

  -- Best according to the stored snapshots (at or before the deadline).
  select ms.overall_pct, ms.response_id, ms.response_seq
    into v_snap_pct, v_snap_id, v_snap_seq
  from public.mastery_snapshots ms
  where ms.assignment_id = p_assignment_id and ms.student_id = p_student_id
    and ms.answered_at <= v_eff
    and (v_moved is null or ms.answered_at > v_moved)
  order by ms.overall_pct desc, ms.response_seq asc
  limit 1;

  if (v_snap_pct, v_snap_seq, v_snap_id) is distinct from (v_chk_pct, v_chk_seq, v_chk_id) then
    v_disc := v_disc || jsonb_build_array(jsonb_build_object(
      'kind', 'best_score',
      'stored', jsonb_build_object('pct', v_snap_pct, 'response_seq', v_snap_seq, 'response_id', v_snap_id),
      'recalculated', jsonb_build_object('pct', v_chk_pct, 'response_seq', v_chk_seq, 'response_id', v_chk_id)));
  end if;

  select p.best_pct_before_due, p.best_response_seq, p.best_response_id
    into v_prog
  from public.assignment_progress p
  where p.assignment_id = p_assignment_id and p.student_id = p_student_id;

  if (v_prog.best_pct_before_due, v_prog.best_response_seq, v_prog.best_response_id) is distinct from
     (case when v_has_best then v_best_pct end, v_best_seq, v_best_id) then
    v_disc := v_disc || jsonb_build_array(jsonb_build_object(
      'kind', 'progress_best',
      'stored', jsonb_build_object('pct', v_prog.best_pct_before_due,
                                   'response_seq', v_prog.best_response_seq,
                                   'response_id', v_prog.best_response_id),
      'recalculated', jsonb_build_object('pct', case when v_has_best then v_best_pct end,
                                         'response_seq', v_best_seq, 'response_id', v_best_id)));
  end if;

  insert into public.assignment_results (
    assignment_id, student_id, class_id, assignment_mode, final_pct, objectives_mastered,
    objectives_total, best_response_id, best_response_seq, best_achieved_at,
    effective_due_at_used, eligible_response_count, last_eligible_response_id,
    last_eligible_response_seq, enrollment_status_at_finalization, snapshot_best_pct,
    snapshot_best_response_id, verification_mismatch, discrepancy_count,
    mastery_method_version, finalized_at, finalized_by, finalization_method,
    best_carried, carried_response_count)
  values (
    p_assignment_id, p_student_id, v_a.class_id, 'graded',
    case when v_has_best then v_best_pct else 0 end,
    case when v_has_best then v_best_m else 0 end,
    v_total, v_best_id, v_best_seq, v_best_at,
    v_eff, v_count, v_last_id, v_last_seq, v_status, v_snap_pct, v_snap_id,
    jsonb_array_length(v_disc) > 0, jsonb_array_length(v_disc),
    v_a.mastery_method_version, clock_timestamp(),
    case when p_method = 'teacher' then p_actor end, p_method,
    v_best_c, v_carried)
  on conflict (assignment_id, student_id) do nothing;

  get diagnostics v_rows = row_count;
  if v_rows = 0 then
    return 'already_finalized';
  end if;

  insert into public.assignment_result_discrepancies (
    assignment_id, student_id, kind, response_id, objective_id, stored_value, recalculated_value)
  select p_assignment_id, p_student_id, (d ->> 'kind')::public.discrepancy_kind,
         (d ->> 'response_id')::bigint, (d ->> 'objective_id')::uuid,
         d -> 'stored', d -> 'recalculated'
  from jsonb_array_elements(v_disc) as d;

  return 'finalized';
end;
$function$;

create or replace function private.extra_part(p_item_id uuid, p_student_id uuid, p_terms term_dates)
 returns integer
 language sql
 stable
 set search_path = ''
as $function$
  select coalesce(
    (select ac.counts_part::integer from public.activities ac
      where ac.review_id = x.review_id and ac.course_id = x.course_id
        and (ac.counts_part < 20 or private.exam_share(x.course_id) > 0)),
    private.part_on(coalesce(
      (select max(a.due_at)
         from public.activities ac
         join public.assignments a on a.review_id = ac.review_id
         join public.classes c on c.id = a.class_id and c.course_id = x.course_id
         join public.class_enrollments e on e.class_id = a.class_id and e.student_id = p_student_id
        where ac.course_id = x.course_id and private.is_given(a.id, p_student_id) and (ac.review_id = x.review_id or ac.unit_id = x.unit_id)),
      x.created_at), private.extra_term(p_item_id, p_student_id, p_terms), p_terms))
    from public.star_extra_credit x where x.id = p_item_id;
$function$;

create or replace function private.extra_term(p_item_id uuid, p_student_id uuid, p_terms term_dates)
 returns integer
 language sql
 stable
 set search_path = ''
as $function$
  select coalesce(
    (select case co.runs when 's1' then 1 when 's2' then 2 end from public.courses co where co.id = x.course_id),
    (select ac.counts_in::integer from public.activities ac where ac.review_id = x.review_id and ac.course_id = x.course_id),
    private.term_on(coalesce(
      (select max(a.due_at)
         from public.activities ac
         join public.assignments a on a.review_id = ac.review_id
         join public.classes c on c.id = a.class_id and c.course_id = x.course_id
         join public.class_enrollments e on e.class_id = a.class_id and e.student_id = p_student_id
        where ac.course_id = x.course_id and private.is_given(a.id, p_student_id) and (ac.review_id = x.review_id or ac.unit_id = x.unit_id)),
      x.created_at), p_terms))
    from public.star_extra_credit x where x.id = p_item_id;
$function$;

create or replace function private.star_extra_credit_rows(p_course_id uuid, p_student_id uuid)
 returns TABLE(item_id uuid, student_id uuid, stars integer, points numeric, due_at timestamp with time zone)
 language sql
 stable
 set search_path = ''
as $function$
  with items as (
    select x.* from public.star_extra_credit x where x.course_id = p_course_id and x.enabled
  ), covered as (
    -- The item's practices: their assignments in this class's periods.
    select i.id as item_id, a.id as assignment_id
      from items i
      join public.activities ac on ac.course_id = p_course_id and ac.review_id is not null
                               and (ac.review_id = i.review_id or ac.unit_id = i.unit_id)
      join public.assignments a on a.review_id = ac.review_id
      join public.classes c on c.id = a.class_id and c.course_id = p_course_id
  ), students as (
    select distinct e.student_id
      from public.class_enrollments e join public.classes c on c.id = e.class_id
     where c.course_id = p_course_id and (p_student_id is null or e.student_id = p_student_id)
       and not exists (select 1 from public.test_students ts where ts.student_id = e.student_id)
  ), counted as (
    select cv.item_id, se.student_id, sum(se.stars)::int as stars
      from covered cv
      join items i on i.id = cv.item_id
      join public.star_events se on se.assignment_id = cv.assignment_id
     where (p_student_id is null or se.student_id = p_student_id)
       and private.is_given(cv.assignment_id, se.student_id)
       and (i.count_after_due
            or private.effective_due_at(cv.assignment_id, se.student_id) is null
            or se.created_at <= private.effective_due_at(cv.assignment_id, se.student_id))
     group by cv.item_id, se.student_id
  ), dues as (
    select cv.item_id, s.student_id, max(private.effective_due_at(cv.assignment_id, s.student_id)) as due_at
      from covered cv
      join public.assignments a on a.id = cv.assignment_id
      join public.class_enrollments e on e.class_id = a.class_id
      join students s on s.student_id = e.student_id
     where private.is_given(cv.assignment_id, s.student_id)
     group by cv.item_id, s.student_id
  )
  select i.id, s.student_id, coalesce(c.stars, 0),
         round(i.points * least(1, coalesce(c.stars, 0)::numeric / i.star_target), 1),
         d.due_at
    from items i
    cross join students s
    left join counted c on c.item_id = i.id and c.student_id = s.student_id
    left join dues d on d.item_id = i.id and d.student_id = s.student_id;
$function$;

create or replace function private.term_left(p_course_id uuid, p_terms term_dates, p_term integer)
 returns jsonb
 language sql
 stable
 set search_path = ''
as $function$
  with items as (
    select it.item_id, it.activity_id, e.student_id
      from private.item_terms(p_course_id, p_terms) it
      join public.classes c on c.id = it.class_id and c.archived_at is null
      join public.class_enrollments e on e.class_id = it.class_id and e.status = 'active'
       and not private.is_test_student(e.student_id)
     where p_term in (it.term, it.part) and private.is_given(it.item_id, e.student_id)
       and not exists (select 1 from public.excused_work ew where ew.activity_id = it.activity_id and ew.student_id = e.student_id)
  ), hand_ins as (
    select distinct on (v.assignment_id, v.student_id) v.id, g.total, g.graded_at, g.regrade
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
    'to_grade', (select count(*) from hand_ins h where (h.total is null and h.graded_at is null) or h.regrade is not null)
              + (select count(*) from tests t where private.attempt_to_grade(t.id)),
    'unshared', (select count(*) from hand_ins h where h.total is not null and not private.hand_in_released(h.id))
              + (select count(*) from tests t where not private.results_released(t.id) and not private.attempt_to_grade(t.id)));
$function$;

create or replace function private.test_period_closes_for_all(p_assignment_id uuid)
 returns timestamp with time zone
 language plpgsql
 stable
 set search_path = ''
as $function$
begin
  if exists (select 1 from public.assessment_attempts at
              where at.assignment_id = p_assignment_id and at.status = 'in_progress' and at.paused_at is not null
                and not at.practice and private.is_given(at.assignment_id, at.student_id) and not exists (select 1 from public.test_students ts where ts.student_id = at.student_id)) then
    return 'infinity'::timestamptz;
  end if;
  return (select greatest(
           coalesce(aa.closes_at, 'infinity'::timestamptz),
           (select max(private.test_student_close_at(aa.id, e.student_id))
              from public.class_enrollments e
             where e.class_id = aa.class_id and e.status = 'active' and private.is_given(aa.id, e.student_id)
               and not exists (select 1 from public.test_students ts where ts.student_id = e.student_id)),
           (select max(at.deadline_at) from public.assessment_attempts at
             where at.assignment_id = aa.id and at.status = 'in_progress' and not at.practice and private.is_given(at.assignment_id, at.student_id)
               and not exists (select 1 from public.test_students ts where ts.student_id = at.student_id)))
    from public.assessment_assignments aa
   where aa.id = p_assignment_id);
end;
$function$;

create or replace function private.test_results_close(p_assignment_id uuid)
 returns timestamp with time zone
 language plpgsql
 stable
 set search_path = ''
as $function$
begin
  if exists (select 1 from public.assessment_attempts at
              where at.assignment_id = p_assignment_id and at.status = 'in_progress' and at.paused_at is not null
                and not at.practice and private.is_given(at.assignment_id, at.student_id)
                and not exists (select 1 from public.test_students ts where ts.student_id = at.student_id)
                and not exists (select 1 from public.assessment_student_settings s
                                 where s.assignment_id = at.assignment_id and s.student_id = at.student_id
                                   and s.closes_at is not null)) then
    return 'infinity'::timestamptz;
  end if;
  return (select greatest(
           coalesce(aa.closes_at, 'infinity'::timestamptz),
           (select max(coalesce(aa.closes_at, 'infinity'::timestamptz)
                       + make_interval(mins => private.test_extra_minutes(m.time_limit_minutes, m.multiplier)))
              from (select distinct t.time_limit_minutes, coalesce(s.time_multiplier, sa.time_multiplier, 1.00) as multiplier
                      from public.class_enrollments e
                      join public.assessments t on t.id = aa.assessment_id
                      left join public.assessment_student_settings s on s.assignment_id = aa.id and s.student_id = e.student_id
                      left join public.classes c on c.id = aa.class_id
                      left join public.student_accommodations sa on sa.course_id = c.course_id and sa.student_id = e.student_id
                     where e.class_id = aa.class_id and e.status = 'active' and s.closes_at is null
                       and private.is_given(aa.id, e.student_id)
                       and not exists (select 1 from public.test_students ts where ts.student_id = e.student_id)) m),
           (select max(at.deadline_at) from public.assessment_attempts at
             where at.assignment_id = aa.id and at.status = 'in_progress' and not at.practice and private.is_given(at.assignment_id, at.student_id)
               and not exists (select 1 from public.test_students ts where ts.student_id = at.student_id)
               and not exists (select 1 from public.assessment_student_settings s
                                where s.assignment_id = at.assignment_id and s.student_id = at.student_id
                                  and s.closes_at is not null)))
    from public.assessment_assignments aa
   where aa.id = p_assignment_id);
end;
$function$;

create or replace function public.get_assessment_live(p_assessment_id uuid, p_assignment_ids uuid[] DEFAULT NULL::uuid[])
 returns jsonb
 language plpgsql
 security definer
 set search_path = ''
as $function$
declare
  v_uid  uuid := private.require_role('teacher');
  v_test public.assessments;
  v_aa   uuid;
  v_ids  uuid[];
begin
  select * into v_test from public.assessments t where t.id = p_assessment_id and t.teacher_id = v_uid;
  if v_test.id is null then
    perform private.deny();
  end if;
  select coalesce(array_agg(aa.id), '{}') into v_ids
    from public.assessment_assignments aa
   where aa.assessment_id = v_test.id and aa.teacher_id = v_uid and aa.archived_at is null
     and (p_assignment_ids is null or aa.id = any (p_assignment_ids));
  foreach v_aa in array v_ids loop
    perform private.close_expired_assessment_attempts(v_aa);
  end loop;

  return jsonb_build_object(
    'server_now', now(),
    'test', jsonb_build_object('id', v_test.id, 'title', v_test.title, 'kind', v_test.kind,
                               'time_limit_minutes', v_test.time_limit_minutes),
    'periods', coalesce((
      select jsonb_agg(jsonb_build_object('id', aa.id, 'class_id', aa.class_id, 'opens_at', aa.opens_at,
                                          'closes_at', aa.closes_at) order by aa.opens_at)
        from public.assessment_assignments aa where aa.id = any (v_ids)), '[]'::jsonb),
    'students', coalesce((
      select jsonb_agg(s order by s->>'name')
        from (
          select jsonb_build_object(
                   'student_id', e.student_id,
                   'name', p.display_name,
                   'is_test', private.is_test_student(e.student_id),
                   'assignment_id', aa.id,
                   'class_id', aa.class_id,
                   'attempt_id', at.id,
                   'status', coalesce(at.status, 'not_started'),
                   'started_at', at.started_at,
                   'deadline_at', at.deadline_at,
                   'submitted_at', at.submitted_at,
                   'last_seen_at', at.last_seen_at,
                   'extra_minutes', private.test_extra_minutes(v_test.time_limit_minutes,
                                      coalesce(at.time_multiplier, private.test_student_multiplier(aa.id, e.student_id))),
                   'answered', (select count(*) from public.assessment_answers an
                                 where an.attempt_id = at.id and (an.choice_id is not null or an.typed_answer is not null
                                                                    or an.choice_ids is not null
                                                                    or an.blank_answers is not null
                                                                    or an.given is not null)),
                   'questions', (select count(*) from public.assessment_attempt_items i where i.attempt_id = at.id),
                   'departures', (select count(*) from public.assessment_events ev
                                   where ev.attempt_id = at.id and ev.kind = 'left'
                                     and not exists (select 1 from public.assessment_events x where x.excuses_event_id = ev.id)),
                   'away', aw.away,
                   'lost_at', lost.occurred_at,
                   'paused_at', at.paused_at,
                   'paused_seconds', coalesce(at.paused_seconds, 0),
                   'attempt_number', at.attempt_number,
                   'attempts_allowed', coalesce(ss.attempts_allowed, 1),
                   'code_locked', private.code_locked(aa.id, e.student_id)) as s
            from public.assessment_assignments aa
            join public.class_enrollments e on e.class_id = aa.class_id and e.status = 'active'
            join public.profiles p on p.id = e.student_id
            left join public.assessment_student_settings ss on ss.assignment_id = aa.id and ss.student_id = e.student_id
            left join lateral (
              select a2.* from public.assessment_attempts a2
               where a2.assignment_id = aa.id and a2.student_id = e.student_id
               order by a2.attempt_number desc limit 1
            ) at on true
            left join lateral (
              select jsonb_build_object('since', l.occurred_at, 'reason', l.detail->>'reason') as away
                from public.assessment_events l
               where l.attempt_id = at.id and at.status = 'in_progress' and l.kind = 'left'
                 and not exists (select 1 from public.assessment_events x where x.excuses_event_id = l.id)
                 and not exists (select 1 from public.assessment_events r
                                  where r.attempt_id = l.attempt_id and r.kind in ('returned', 'reloaded') and r.id > l.id)
               order by l.id desc limit 1
            ) aw on true
            left join lateral (
              select cl.occurred_at from public.assessment_events cl
               where cl.attempt_id = at.id and at.status = 'in_progress' and cl.kind = 'connection_lost'
                 and cl.occurred_at >= coalesce(at.last_seen_at, at.started_at)
               order by cl.id desc limit 1
            ) lost on true
           where aa.id = any (v_ids) and private.is_given(aa.id, e.student_id)
        ) rows(s)), '[]'::jsonb),
    'events', coalesce((
      select jsonb_agg(jsonb_build_object('id', ev.id, 'attempt_id', ev.attempt_id, 'student_id', ev.student_id,
                                          'assignment_id', ev.assignment_id, 'kind', ev.kind,
                                          'reason', ev.detail->>'reason',
                                          'excused', exists (select 1 from public.assessment_events x
                                                              where x.excuses_event_id = ev.id),
                                          'excuses_event_id', ev.excuses_event_id,
                                          'by', ev.detail->>'by', 'at', ev.occurred_at,
                                          'minutes', (ev.detail->>'minutes')::int) order by ev.id desc)
        from (select * from public.assessment_events ev
               where ev.assignment_id = any (v_ids)
                 and ev.kind in ('started', 'resumed', 'left', 'returned', 'connection_lost', 'submitted', 'reference_opened',
                                 'copy_blocked', 'page_modified', 'fullscreen_unavailable',
                                 'time_added', 'paused', 'unpaused', 'reloaded', 'code_wrong', 'code_unlocked')
               order by ev.id desc limit 200) ev), '[]'::jsonb)
  );
end;
$function$;

create or replace function public.assessment_missed_stats(p_assignment_id uuid)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path = ''
as $function$
declare
  v_uid uuid := private.require_role('teacher');
  v_t   public.assessments;
begin
  select t.* into v_t from public.assessment_assignments aa join public.assessments t on t.id = aa.assessment_id
   where aa.id = p_assignment_id and aa.teacher_id = v_uid;
  if v_t.id is null then
    perform private.deny();
  end if;
  return (
    with papers as (
      select e.student_id, private.test_counted_attempt(p_assignment_id, e.student_id) as id
        from public.assessment_assignments aa
        join public.class_enrollments e on e.class_id = aa.class_id
       where aa.id = p_assignment_id and not private.is_test_student(e.student_id) and private.is_given(aa.id, e.student_id)
         and exists (select 1 from public.assessment_attempts at where at.assignment_id = aa.id and at.student_id = e.student_id)
    ), lost as (
      select p.student_id, m.objective_id from papers p
        cross join lateral private.missed_skills(p.id) m
       where p.id is not null and m.is_skill and m.lost > 0 and not private.attempt_to_grade(p.id)
    )
    select jsonb_build_object(
      'practice', v_t.practice_missed, 'share', v_t.points_back,
      -- Students who lost points on a skill, and those of them who have practiced.
      'lost', (select count(distinct l.student_id) from lost l),
      'practiced', (select count(distinct l.student_id) from lost l
                      join public.missed_practice_skills s
                        on s.assignment_id = p_assignment_id and s.student_id = l.student_id and s.objective_id = l.objective_id),
      'skills', coalesce((
        select jsonb_agg(jsonb_build_object('id', x.objective_id, 'lost', x.lost, 'started', x.started, 'finished', x.finished))
          from (select l.objective_id, count(*) as lost, count(s.student_id) as started, count(s.finished_at) as finished
                  from lost l
                  left join public.missed_practice_skills s
                         on s.assignment_id = p_assignment_id and s.student_id = l.student_id and s.objective_id = l.objective_id
                 group by l.objective_id) x), '[]'::jsonb),
      'students', coalesce((
        select jsonb_agg(jsonb_build_object('id', b.student_id, 'back', b.back))
          from (select p.student_id, private.points_back(p.id) as back from papers p where p.id is not null) b
         where b.back > 0), '[]'::jsonb)));
end;
$function$;

create or replace function public.work_to_grade()
 returns TABLE(course_id uuid, class_id uuid, period text, course_name text, hand_in_id uuid, assessment_id uuid, activity_id uuid, title text, waiting integer, late integer, again integer, oldest_at timestamp with time zone, handed_in_at timestamp with time zone[])
 language plpgsql
 security definer
 set search_path = ''
as $function$
declare
  v_uid uuid := private.require_role('teacher');
begin
  return query
    select co.id, c.id, coalesce(nullif(btrim(c.section), ''), c.name), co.name, h.id, null::uuid, act.id, h.title,
           count(*)::int,
           (count(*) filter (where v.late))::int,
           -- Graded before, then handed in again.
           (count(*) filter (where exists (
              select 1 from public.hand_in_versions o
                join public.hand_in_grades g on g.version_id = o.id and (g.total is not null or g.graded_at is not null)
               where o.assignment_id = v.assignment_id and o.student_id = v.student_id and o.version < v.version)))::int,
           min(v.handed_in_at),
           array_agg(v.handed_in_at order by v.handed_in_at desc)
      from public.hand_in_assignments ha
      join public.classes c on c.id = ha.class_id and c.archived_at is null
      join public.courses co on co.id = c.course_id and co.archived_at is null
                            and co.school_year = private.current_school_year()
      join public.hand_ins h on h.id = ha.hand_in_id and h.archived_at is null
      join public.activities act on act.hand_in_id = h.id
      join public.hand_in_versions v on v.assignment_id = ha.id
      join public.class_enrollments e on e.class_id = ha.class_id and e.student_id = v.student_id and e.status = 'active'
     where ha.teacher_id = v_uid
       and ha.archived_at is null
       -- The newest version, not graded yet, or to grade again with a new rubric.
       and not exists (select 1 from public.hand_in_versions n
                        where n.assignment_id = v.assignment_id and n.student_id = v.student_id and n.version > v.version)
       and not exists (select 1 from public.hand_in_grades g where g.version_id = v.id and (g.total is not null or g.graded_at is not null) and g.regrade is null)
       and private.is_given(ha.id, v.student_id)
       and not exists (select 1 from public.excused_work ew where ew.activity_id = act.id and ew.student_id = v.student_id)
       and not exists (select 1 from public.test_students ts where ts.student_id = v.student_id)
       -- In the period while the work was open, as in hand_in_gradebook_cells (the grader lists the same students).
       and exists (
         select 1 from public.class_enrollment_events ev
          where ev.class_id = ha.class_id and ev.student_id = v.student_id
            and ev.event in ('joined', 'restored')
            and ev.occurred_at <= coalesce(private.hand_in_due_at(ha.id, v.student_id), 'infinity'::timestamptz)
            and coalesce((select rm.occurred_at from public.class_enrollment_events rm
                           where rm.class_id = ev.class_id and rm.student_id = ev.student_id
                             and rm.event = 'removed' and rm.id > ev.id
                           order by rm.id limit 1), 'infinity'::timestamptz) >= ha.opens_at)
     group by co.id, c.id, h.id, act.id
    union all
    select co.id, c.id, coalesce(nullif(btrim(c.section), ''), c.name), co.name, null::uuid, t.id, act.id, t.title,
           count(distinct at.student_id)::int, 0, 0, min(at.submitted_at),
           array_agg(at.submitted_at order by at.submitted_at desc)
      from public.assessment_attempt_scores sc
      join public.assessment_attempts at on at.id = sc.attempt_id and at.teacher_id = v_uid
      join public.assessment_assignments aa on aa.id = at.assignment_id and aa.archived_at is null
      join public.assessments t on t.id = aa.assessment_id and t.archived_at is null
      join public.activities act on act.assessment_id = t.id
      join public.classes c on c.id = aa.class_id and c.archived_at is null
      join public.courses co on co.id = c.course_id and co.archived_at is null
                            and co.school_year = private.current_school_year()
      join public.class_enrollments e on e.class_id = aa.class_id and e.student_id = at.student_id and e.status = 'active'
     where sc.to_grade > 0
       and private.attempt_to_grade(at.id)
       and private.is_given(aa.id, at.student_id)
       and not exists (select 1 from public.excused_work ew where ew.activity_id = act.id and ew.student_id = at.student_id)
       and not exists (select 1 from public.test_students ts where ts.student_id = at.student_id)
     group by co.id, c.id, t.id, act.id
     order by 12, 2, 5, 6;
end;
$function$;

create or replace function public.teacher_dated_work()
 returns TABLE(kind text, activity_id uuid, item_id uuid, assignment_id uuid, course_id uuid, course_name text, class_id uuid, period text, title text, lab_id text, test_kind text, opens_at timestamp with time zone, due_at timestamp with time zone, questions integer, total integer, done integer, working integer, left_name text, left_at timestamp with time zone)
 language plpgsql
 stable security definer
 set search_path = ''
as $function$
declare
  v_uid uuid := private.require_role('teacher');
begin
  return query
    with items as (
      select 'practice'::text as kind, act.id as activity_id, a.review_id as item_id, a.id as assignment_id, a.class_id, r.title, null::text as lab_id, null::text as test_kind,
             a.opens_at, a.due_at, null::int as questions
        from public.assignments a
        join public.reviews r on r.id = a.review_id
        join public.classes c on c.id = a.class_id
        join public.activities act on act.review_id = a.review_id and act.course_id = c.course_id
       where a.teacher_id = v_uid and a.archived_at is null and a.due_at > now() - interval '1 day'
      union all
      select 'lab', act.id, act.id, la.id, la.class_id, '', la.lab_id, null, la.opens_at, la.due_at, null
        from public.lab_assignments la
        join public.activities act on act.id = la.activity_id and act.archived_at is null
       where la.teacher_id = v_uid and la.archived_at is null and la.due_at > now() - interval '1 day'
      union all
      select 'video', act.id, v.id, va.id, va.class_id, v.title, null, null, va.opens_at, va.due_at, null
        from public.video_assignments va
        join public.videos v on v.id = va.video_id and v.archived_at is null
        join public.activities act on act.video_id = v.id
       where va.teacher_id = v_uid and va.archived_at is null and va.due_at > now() - interval '1 day'
      union all
      select 'handin', act.id, h.id, ha.id, ha.class_id, h.title, null, null, ha.opens_at, ha.due_at, null
        from public.hand_in_assignments ha
        join public.hand_ins h on h.id = ha.hand_in_id and h.archived_at is null
        join public.activities act on act.hand_in_id = h.id
       where ha.teacher_id = v_uid and ha.archived_at is null and ha.due_at > now() - interval '1 day'
      union all
      select 'test', act.id, t.id, aa.id, aa.class_id, t.title, null, t.kind::text, aa.opens_at, aa.closes_at,
             (select coalesce(sum(coalesce(i.draw_count, 1)), 0)::int from public.assessment_items i where i.assessment_id = t.id)
        from public.assessment_assignments aa
        join public.assessments t on t.id = aa.assessment_id and t.archived_at is null
        join public.activities act on act.assessment_id = t.id
       where aa.teacher_id = v_uid and aa.archived_at is null
         and (aa.closes_at > now() - interval '1 day' or aa.closes_at is null)
    )
    select i.kind, i.activity_id, i.item_id, i.assignment_id, co.id, co.name, c.id, coalesce(nullif(btrim(c.section), ''), c.name), i.title, i.lab_id,
           i.test_kind, i.opens_at, i.due_at, i.questions, n.total, n.done, n.working,
           case when n.working > 0 then l.name end, case when n.working > 0 then l.at end
      from items i
      join public.classes c on c.id = i.class_id and c.archived_at is null
      join public.courses co on co.id = c.course_id and co.archived_at is null and co.school_year = private.current_school_year()
      cross join lateral (
        select count(*)::int as total,
               (count(*) filter (where case i.kind
                  when 'practice' then exists (select 1 from public.assignment_progress p where p.assignment_id = i.assignment_id and p.student_id = e.student_id and p.current_pct >= 100)
                  when 'lab' then exists (select 1 from public.lab_attempts x where x.assignment_id = i.assignment_id and x.student_id = e.student_id and x.status = 'handed_in')
                  when 'handin' then exists (select 1 from public.hand_in_versions v where v.assignment_id = i.assignment_id and v.student_id = e.student_id)
                  when 'video' then coalesce((select case when s.total > 0 then s.finished_at is not null else vp.completed_at is not null end
                                                from private.video_scores(i.assignment_id, e.student_id, null) s
                                                left join public.video_progress vp on vp.assignment_id = i.assignment_id and vp.student_id = e.student_id), false)
                  else exists (select 1 from public.assessment_attempts x
                                where x.assignment_id = i.assignment_id and x.student_id = e.student_id and x.status <> 'in_progress' and not x.practice)
                       and not exists (select 1 from public.assessment_attempts x
                                        where x.assignment_id = i.assignment_id and x.student_id = e.student_id and x.status = 'in_progress' and not x.practice)
                end))::int as done,
               (count(*) filter (where i.kind = 'test' and exists (
                  select 1 from public.assessment_attempts x
                   where x.assignment_id = i.assignment_id and x.student_id = e.student_id and x.status = 'in_progress' and not x.practice)))::int as working
          from public.class_enrollments e
         where e.class_id = i.class_id and e.status = 'active' and not private.is_test_student(e.student_id)
           and private.is_given(i.assignment_id, e.student_id)
           and not exists (select 1 from public.excused_work ew where ew.activity_id = i.activity_id and ew.student_id = e.student_id)
           and not (i.kind = 'video' and exists (select 1 from public.video_student_settings vs
                                                  where vs.assignment_id = i.assignment_id and vs.student_id = e.student_id and vs.excused))) n
      left join lateral (
        select pr.display_name as name, ev.occurred_at as at
          from public.assessment_events ev
          join public.assessment_attempts x on x.id = ev.attempt_id and x.status = 'in_progress' and not x.practice
          join public.profiles pr on pr.id = ev.student_id
         where i.kind = 'test' and ev.assignment_id = i.assignment_id and ev.kind = 'left' and ev.occurred_at > now() - interval '1 hour'
           and not private.is_test_student(ev.student_id)
           and not exists (select 1 from public.assessment_events y where y.excuses_event_id = ev.id)
         order by ev.id desc limit 1) l on true
     order by coalesce(i.due_at, i.opens_at), i.title, 8, i.assignment_id;
end;
$function$;

create or replace view public.gradebook_cells with (security_invoker=true) as
 WITH cells AS (
         SELECT a.id AS assignment_id,
            a.teacher_id,
            c.course_id,
            a.class_id,
            a.review_id,
            act.id AS activity_id,
            act.unit_id,
            act."position" AS activity_position,
            a.mode,
            a.opens_at,
            a.due_at AS class_due_at,
            ((a.archived_at IS NULL) AND (c.archived_at IS NULL)) AS live,
            ce.student_id,
            ce.status AS enrollment_status,
                CASE
                    WHEN (a.mode = 'graded'::public.assignment_mode) THEN GREATEST(a.due_at, COALESCE(sd.due_at, a.due_at))
                    ELSE NULL::timestamp with time zone
                END AS effective_due_at,
            (pr.assignment_id IS NOT NULL) AS started,
            COALESCE(pr.current_pct, (0)::numeric) AS current_pct,
            pr.best_pct_before_due,
            pr.last_activity_at,
            ar.final_pct,
            lo.override_pct AS adjusted_pct,
            (( SELECT count(*) AS count
                   FROM public.assignment_objectives ao
                  WHERE (ao.assignment_id = a.id)))::integer AS skills_total,
            (( SELECT count(*) AS count
                   FROM (public.objective_mastery om
                     JOIN public.assignment_objectives ao ON (((ao.assignment_id = om.assignment_id) AND (ao.objective_id = om.objective_id))))
                  WHERE ((om.assignment_id = a.id) AND (om.student_id = ce.student_id) AND om.is_mastered)))::integer AS skills_proficient,
                CASE
                    WHEN (a.mode = 'graded'::public.assignment_mode) THEN private.late_policy(c.course_id)
                    ELSE NULL::jsonb
                END AS policy,
            private.practice_lock_at(a.id, ce.student_id) AS lock_at,
            ((a.mode = 'graded'::public.assignment_mode) AND (ew.student_id IS NOT NULL)) AS is_excused
           FROM (((((((((public.assignments a
             JOIN public.classes c ON ((c.id = a.class_id)))
             JOIN public.courses co ON ((co.id = c.course_id)))
             JOIN public.activities act ON ((act.review_id = a.review_id)))
             JOIN public.class_enrollments ce ON ((ce.class_id = a.class_id)))
             LEFT JOIN public.excused_work ew ON (((ew.activity_id = act.id) AND (ew.student_id = ce.student_id))))
             LEFT JOIN public.assignment_student_deadlines sd ON (((sd.assignment_id = a.id) AND (sd.student_id = ce.student_id))))
             LEFT JOIN public.assignment_progress pr ON (((pr.assignment_id = a.id) AND (pr.student_id = ce.student_id))))
             LEFT JOIN public.assignment_results ar ON (((ar.assignment_id = a.id) AND (ar.student_id = ce.student_id))))
             LEFT JOIN LATERAL ( SELECT go.override_pct
                   FROM public.grade_overrides go
                  WHERE ((go.assignment_id = a.id) AND (go.student_id = ce.student_id))
                  ORDER BY go.created_at DESC, go.id DESC
                 LIMIT 1) lo ON (true))
          WHERE ((co.school_year = private.current_school_year()) AND private.is_given(a.id, ce.student_id) AND private.is_class_teacher(a.class_id))
        ), timed AS (
         SELECT cells.assignment_id,
            cells.teacher_id,
            cells.course_id,
            cells.class_id,
            cells.review_id,
            cells.activity_id,
            cells.unit_id,
            cells.activity_position,
            cells.mode,
            cells.opens_at,
            cells.class_due_at,
            cells.live,
            cells.student_id,
            cells.enrollment_status,
            cells.effective_due_at,
            cells.started,
            cells.current_pct,
            cells.best_pct_before_due,
            cells.last_activity_at,
            cells.final_pct,
            cells.adjusted_pct,
            cells.skills_total,
            cells.skills_proficient,
            cells.policy,
            cells.lock_at,
            cells.is_excused,
            ((cells.mode = 'graded'::public.assignment_mode) AND (now() > cells.effective_due_at)) AS past_due,
            COALESCE((now() >= cells.lock_at), false) AS locked,
                CASE
                    WHEN (now() >= cells.lock_at) THEN private.practice_pct_at_lock(cells.assignment_id, cells.student_id, cells.lock_at)
                    ELSE cells.current_pct
                END AS graded_pct
           FROM cells
          WHERE (EXISTS ( SELECT 1
                   FROM public.class_enrollment_events ev
                  WHERE ((ev.class_id = cells.class_id) AND (ev.student_id = cells.student_id) AND (ev.event = ANY (ARRAY['joined'::public.enrollment_event, 'restored'::public.enrollment_event])) AND (ev.occurred_at <= COALESCE(cells.effective_due_at, 'infinity'::timestamp with time zone)) AND (COALESCE(( SELECT rm.occurred_at
                           FROM public.class_enrollment_events rm
                          WHERE ((rm.class_id = ev.class_id) AND (rm.student_id = ev.student_id) AND (rm.event = 'removed'::public.enrollment_event) AND (rm.id > ev.id))
                          ORDER BY rm.id
                         LIMIT 1), 'infinity'::timestamp with time zone) >= cells.opens_at))))
        ), graded AS (
         SELECT timed.assignment_id,
            timed.teacher_id,
            timed.course_id,
            timed.class_id,
            timed.review_id,
            timed.activity_id,
            timed.unit_id,
            timed.activity_position,
            timed.mode,
            timed.opens_at,
            timed.class_due_at,
            timed.live,
            timed.student_id,
            timed.enrollment_status,
            timed.effective_due_at,
            timed.started,
            timed.current_pct,
            timed.best_pct_before_due,
            timed.last_activity_at,
            timed.final_pct,
            timed.adjusted_pct,
            timed.skills_total,
            timed.skills_proficient,
            timed.policy,
            timed.lock_at,
            timed.is_excused,
            timed.past_due,
            timed.locked,
            timed.graded_pct,
            w.waived,
            pg.grade AS policy_grade,
            pg.late_deduction AS policy_deduction
           FROM ((timed
             CROSS JOIN LATERAL ( SELECT
                        CASE
                            WHEN (timed.policy IS NOT NULL) THEN private.late_waived('practice'::text, timed.assignment_id, timed.student_id)
                            ELSE false
                        END AS waived) w)
             LEFT JOIN LATERAL private.practice_policy_grade(
                CASE
                    WHEN timed.past_due THEN timed.policy
                    ELSE NULL::jsonb
                END, timed.assignment_id, timed.student_id, timed.effective_due_at, timed.final_pct, timed.best_pct_before_due, timed.graded_pct, w.waived) pg(grade, late_deduction) ON (true))
        )
 SELECT assignment_id,
    teacher_id,
    course_id,
    class_id,
    review_id,
    activity_id,
    unit_id,
    activity_position,
    mode,
    opens_at,
    class_due_at,
    effective_due_at,
    live,
    student_id,
    enrollment_status,
    started,
    current_pct,
    best_pct_before_due,
    final_pct,
    adjusted_pct,
    skills_total,
    skills_proficient,
    last_activity_at,
    past_due,
        CASE
            WHEN is_excused THEN 'excused'::text
            WHEN (past_due AND (adjusted_pct IS NULL) AND (best_pct_before_due IS NULL) AND (graded_pct > (0)::numeric)) THEN 'late'::text
            WHEN (past_due AND (adjusted_pct IS NULL) AND (best_pct_before_due IS NULL)) THEN 'missing'::text
            WHEN past_due THEN 'graded'::text
            WHEN (current_pct >= (100)::numeric) THEN 'proficient'::text
            WHEN started THEN 'in_progress'::text
            ELSE 'not_started'::text
        END AS status,
        CASE
            WHEN (past_due AND (NOT is_excused)) THEN COALESCE(adjusted_pct, policy_grade, final_pct, best_pct_before_due, (0)::numeric)
            ELSE NULL::numeric
        END AS grade_pct,
    (past_due AND (NOT is_excused) AND (graded_pct > COALESCE(best_pct_before_due, (0)::numeric))) AS late,
        CASE
            WHEN (past_due AND (NOT is_excused) AND (graded_pct > COALESCE(best_pct_before_due, (0)::numeric))) THEN graded_pct
            ELSE NULL::numeric
        END AS late_pct,
        CASE
            WHEN (past_due AND (NOT is_excused) AND (adjusted_pct IS NULL)) THEN COALESCE(policy_deduction, (0)::numeric)
            ELSE (0)::numeric
        END AS late_deduction,
    waived AS late_waived,
        CASE
            WHEN (is_excused OR (NOT past_due) OR (adjusted_pct IS NOT NULL)) THEN 'none'::text
            WHEN ((best_pct_before_due IS NULL) AND (graded_pct > (0)::numeric)) THEN 'late'::text
            WHEN (best_pct_before_due IS NULL) THEN 'missing'::text
            WHEN (graded_pct > best_pct_before_due) THEN 'late'::text
            ELSE 'none'::text
        END AS late_policy_status,
    is_excused AS excused,
    locked,
    (policy IS NOT NULL) AS policy_on
   FROM graded;

create or replace view public.lab_gradebook_cells with (security_invoker=true) as
 WITH cells AS (
         SELECT la.id AS lab_assignment_id,
            la.teacher_id,
            c.course_id,
            la.class_id,
            la.activity_id,
            la.lab_id,
            act.unit_id,
            act."position" AS activity_position,
            la.graded,
            la.completion,
            la.opens_at,
            la.due_at AS class_due_at,
            ((la.archived_at IS NULL) AND (act.archived_at IS NULL) AND (c.archived_at IS NULL)) AS live,
            ce.student_id,
            ce.status AS enrollment_status,
                CASE
                    WHEN la.graded THEN GREATEST(la.due_at, COALESCE(sd.due_at, la.due_at))
                    ELSE NULL::timestamp with time zone
                END AS effective_due_at,
                CASE
                    WHEN la.graded THEN private.late_policy(c.course_id)
                    ELSE NULL::jsonb
                END AS policy,
            (la.graded AND (ew.student_id IS NOT NULL)) AS is_excused
           FROM ((((((public.lab_assignments la
             JOIN public.classes c ON ((c.id = la.class_id)))
             JOIN public.courses co ON ((co.id = c.course_id)))
             JOIN public.activities act ON ((act.id = la.activity_id)))
             JOIN public.class_enrollments ce ON ((ce.class_id = la.class_id)))
             LEFT JOIN public.excused_work ew ON (((ew.activity_id = la.activity_id) AND (ew.student_id = ce.student_id))))
             LEFT JOIN public.lab_student_deadlines sd ON (((sd.lab_assignment_id = la.id) AND (sd.student_id = ce.student_id))))
          WHERE ((co.school_year = private.current_school_year()) AND private.is_given(la.id, ce.student_id) AND (la.teacher_id = ( SELECT auth.uid() AS uid)))
        ), scored AS (
         SELECT cells.lab_assignment_id,
            cells.teacher_id,
            cells.course_id,
            cells.class_id,
            cells.activity_id,
            cells.lab_id,
            cells.unit_id,
            cells.activity_position,
            cells.graded,
            cells.completion,
            cells.opens_at,
            cells.class_due_at,
            cells.live,
            cells.student_id,
            cells.enrollment_status,
            cells.effective_due_at,
            cells.policy,
            cells.is_excused,
            st.attempts,
            st.handed_in,
            st.in_progress,
            st.best_pct,
            st.best_pct_before_due,
            st.last_activity_at,
            st.pending_by_due,
            st.pending_after_due,
            st.handed_in_by_due,
            st.last_handed_in_at,
            st.first_late_at,
            rp.report_attempt_id,
            w.waived,
            lb.late_adj,
            lb.late_raw
           FROM ((((cells
             CROSS JOIN LATERAL ( SELECT
                        CASE
                            WHEN (cells.policy IS NOT NULL) THEN private.late_waived('lab'::text, cells.lab_assignment_id, cells.student_id)
                            ELSE false
                        END AS waived) w)
             LEFT JOIN LATERAL ( SELECT (count(*))::integer AS attempts,
                    (count(*) FILTER (WHERE (lt.status = 'handed_in'::public.lab_attempt_status)))::integer AS handed_in,
                    COALESCE(bool_or((lt.status = 'in_progress'::public.lab_attempt_status)), false) AS in_progress,
                    max(s.total) AS best_pct,
                    max(s.total) FILTER (WHERE ((cells.effective_due_at IS NULL) OR (lt.ended_at <= cells.effective_due_at))) AS best_pct_before_due,
                    max(lt.last_saved_at) AS last_activity_at,
                    (count(*) FILTER (WHERE ((lt.status = 'handed_in'::public.lab_attempt_status) AND (s.attempt_id IS NULL) AND ((cells.effective_due_at IS NULL) OR (lt.ended_at <= cells.effective_due_at)))))::integer AS pending_by_due,
                    (count(*) FILTER (WHERE ((lt.status = 'handed_in'::public.lab_attempt_status) AND (s.attempt_id IS NULL) AND (lt.ended_at > cells.effective_due_at))))::integer AS pending_after_due,
                    (count(*) FILTER (WHERE ((lt.status = 'handed_in'::public.lab_attempt_status) AND ((cells.effective_due_at IS NULL) OR (lt.ended_at <= cells.effective_due_at)))))::integer AS handed_in_by_due,
                    max(lt.ended_at) FILTER (WHERE (lt.status = 'handed_in'::public.lab_attempt_status)) AS last_handed_in_at,
                    min(lt.ended_at) FILTER (WHERE ((lt.status = 'handed_in'::public.lab_attempt_status) AND (lt.ended_at > cells.effective_due_at))) AS first_late_at
                   FROM (public.lab_attempts lt
                     LEFT JOIN public.lab_attempt_scores s ON ((s.attempt_id = lt.id)))
                  WHERE ((lt.assignment_id = cells.lab_assignment_id) AND (lt.student_id = cells.student_id))) st ON (true))
             LEFT JOIN LATERAL ( SELECT private.late_score(cells.policy, s.total,
                        CASE
                            WHEN w.waived THEN (0)::numeric
                            ELSE private.late_points(cells.policy, cells.effective_due_at, lt.ended_at)
                        END) AS late_adj,
                    s.total AS late_raw
                   FROM (public.lab_attempts lt
                     JOIN public.lab_attempt_scores s ON ((s.attempt_id = lt.id)))
                  WHERE ((cells.policy IS NOT NULL) AND (lt.assignment_id = cells.lab_assignment_id) AND (lt.student_id = cells.student_id) AND (lt.status = 'handed_in'::public.lab_attempt_status) AND (lt.ended_at > cells.effective_due_at))
                  ORDER BY (private.late_score(cells.policy, s.total,
                        CASE
                            WHEN w.waived THEN (0)::numeric
                            ELSE private.late_points(cells.policy, cells.effective_due_at, lt.ended_at)
                        END)) DESC, s.total DESC
                 LIMIT 1) lb ON (true))
             LEFT JOIN LATERAL ( SELECT lt.id AS report_attempt_id
                   FROM (public.lab_attempts lt
                     LEFT JOIN public.lab_attempt_scores s ON ((s.attempt_id = lt.id)))
                  WHERE ((lt.assignment_id = cells.lab_assignment_id) AND (lt.student_id = cells.student_id))
                  ORDER BY ((lt.status = 'handed_in'::public.lab_attempt_status) AND (s.attempt_id IS NULL) AND ((cells.effective_due_at IS NULL) OR (lt.ended_at <= cells.effective_due_at))) DESC, ((lt.status = 'handed_in'::public.lab_attempt_status) AND (s.attempt_id IS NULL) AND (st.best_pct_before_due IS NULL)) DESC, ((s.total IS NOT NULL) AND ((cells.effective_due_at IS NULL) OR (lt.ended_at <= cells.effective_due_at))) DESC, s.total DESC NULLS LAST, lt.started_at DESC
                 LIMIT 1) rp ON (true))
        ), timed AS (
         SELECT scored.lab_assignment_id,
            scored.teacher_id,
            scored.course_id,
            scored.class_id,
            scored.activity_id,
            scored.lab_id,
            scored.unit_id,
            scored.activity_position,
            scored.graded,
            scored.completion,
            scored.opens_at,
            scored.class_due_at,
            scored.live,
            scored.student_id,
            scored.enrollment_status,
            scored.effective_due_at,
            scored.policy,
            scored.is_excused,
            scored.attempts,
            scored.handed_in,
            scored.in_progress,
            scored.best_pct,
            scored.best_pct_before_due,
            scored.last_activity_at,
            scored.pending_by_due,
            scored.pending_after_due,
            scored.handed_in_by_due,
            scored.last_handed_in_at,
            scored.first_late_at,
            scored.report_attempt_id,
            scored.waived,
            scored.late_adj,
            scored.late_raw,
            (scored.graded AND (now() > scored.effective_due_at)) AS past_due,
            ((NOT scored.completion) AND ((scored.pending_by_due > 0) OR (scored.graded AND (now() > scored.effective_due_at) AND (scored.best_pct_before_due IS NULL) AND (scored.pending_after_due > 0)))) AS waiting
           FROM scored
          WHERE (EXISTS ( SELECT 1
                   FROM public.class_enrollment_events ev
                  WHERE ((ev.class_id = scored.class_id) AND (ev.student_id = scored.student_id) AND (ev.event = ANY (ARRAY['joined'::public.enrollment_event, 'restored'::public.enrollment_event])) AND (ev.occurred_at <= COALESCE(scored.effective_due_at, 'infinity'::timestamp with time zone)) AND (COALESCE(( SELECT rm.occurred_at
                           FROM public.class_enrollment_events rm
                          WHERE ((rm.class_id = ev.class_id) AND (rm.student_id = ev.student_id) AND (rm.event = 'removed'::public.enrollment_event) AND (rm.id > ev.id))
                          ORDER BY rm.id
                         LIMIT 1), 'infinity'::timestamp with time zone) >= scored.opens_at))))
        ), graded_cells AS (
         SELECT timed.lab_assignment_id,
            timed.teacher_id,
            timed.course_id,
            timed.class_id,
            timed.activity_id,
            timed.lab_id,
            timed.unit_id,
            timed.activity_position,
            timed.graded,
            timed.completion,
            timed.opens_at,
            timed.class_due_at,
            timed.live,
            timed.student_id,
            timed.enrollment_status,
            timed.effective_due_at,
            timed.policy,
            timed.is_excused,
            timed.attempts,
            timed.handed_in,
            timed.in_progress,
            timed.best_pct,
            timed.best_pct_before_due,
            timed.last_activity_at,
            timed.pending_by_due,
            timed.pending_after_due,
            timed.handed_in_by_due,
            timed.last_handed_in_at,
            timed.first_late_at,
            timed.report_attempt_id,
            timed.waived,
            timed.late_adj,
            timed.late_raw,
            timed.past_due,
            timed.waiting,
                CASE
                    WHEN ((timed.policy IS NULL) OR (NOT timed.past_due) OR timed.waiting) THEN NULL::numeric
                    WHEN timed.completion THEN
                    CASE
                        WHEN (timed.handed_in_by_due > 0) THEN (100)::numeric
                        WHEN (timed.handed_in > 0) THEN private.late_score(timed.policy, (100)::numeric,
                        CASE
                            WHEN timed.waived THEN (0)::numeric
                            ELSE private.late_points(timed.policy, timed.effective_due_at, timed.first_late_at)
                        END)
                        ELSE private.missing_grade(timed.policy)
                    END
                    WHEN ((timed.best_pct_before_due IS NULL) AND (timed.late_adj IS NULL)) THEN private.missing_grade(timed.policy)
                    ELSE GREATEST(timed.best_pct_before_due, timed.late_adj)
                END AS policy_grade
           FROM timed
        )
 SELECT lab_assignment_id,
    teacher_id,
    course_id,
    class_id,
    activity_id,
    lab_id,
    unit_id,
    activity_position,
    graded,
    opens_at,
    class_due_at,
    effective_due_at,
    live,
    student_id,
    enrollment_status,
    attempts,
    handed_in,
    in_progress,
    best_pct,
    best_pct_before_due,
    last_activity_at,
    report_attempt_id,
    past_due,
        CASE
            WHEN is_excused THEN 'excused'::text
            WHEN completion THEN
            CASE
                WHEN (handed_in_by_due > 0) THEN 'complete'::text
                WHEN (past_due AND (handed_in > 0)) THEN 'late'::text
                WHEN past_due THEN 'missing'::text
                WHEN in_progress THEN 'in_progress'::text
                ELSE 'not_started'::text
            END
            WHEN (pending_by_due > 0) THEN 'score_pending'::text
            WHEN waiting THEN 'late_score_pending'::text
            WHEN (past_due AND (best_pct_before_due IS NULL) AND (best_pct IS NOT NULL)) THEN 'late'::text
            WHEN (past_due AND (best_pct_before_due IS NULL)) THEN 'missing'::text
            WHEN past_due THEN 'graded'::text
            WHEN (best_pct IS NOT NULL) THEN 'handed_in'::text
            WHEN in_progress THEN 'in_progress'::text
            ELSE 'not_started'::text
        END AS status,
        CASE
            WHEN is_excused THEN NULL::numeric
            WHEN (policy_grade IS NOT NULL) THEN policy_grade
            WHEN completion THEN (
            CASE
                WHEN past_due THEN
                CASE
                    WHEN (handed_in_by_due > 0) THEN 100
                    ELSE 0
                END
                ELSE NULL::integer
            END)::numeric
            WHEN (past_due AND (NOT waiting)) THEN COALESCE(best_pct_before_due, (0)::numeric)
            ELSE NULL::numeric
        END AS grade_pct,
        CASE
            WHEN is_excused THEN false
            WHEN completion THEN COALESCE((past_due AND (handed_in_by_due = 0) AND (handed_in > 0)), false)
            ELSE COALESCE((past_due AND (NOT waiting) AND (best_pct IS NOT NULL) AND ((best_pct_before_due IS NULL) OR (best_pct > best_pct_before_due))), false)
        END AS late,
        CASE
            WHEN ((NOT is_excused) AND (NOT completion) AND past_due AND (NOT waiting) AND (best_pct IS NOT NULL) AND ((best_pct_before_due IS NULL) OR (best_pct > best_pct_before_due))) THEN best_pct
            ELSE NULL::numeric
        END AS late_pct,
    completion,
    last_handed_in_at,
        CASE
            WHEN (is_excused OR (policy_grade IS NULL)) THEN (0)::numeric
            WHEN (completion AND (handed_in_by_due = 0) AND (handed_in > 0)) THEN ((100)::numeric - policy_grade)
            WHEN ((NOT completion) AND (late_adj IS NOT NULL) AND (late_adj > COALESCE(best_pct_before_due, ('-1'::integer)::numeric))) THEN (late_raw - late_adj)
            ELSE (0)::numeric
        END AS late_deduction,
    waived AS late_waived,
        CASE
            WHEN (is_excused OR (NOT COALESCE(past_due, false))) THEN 'none'::text
            WHEN completion THEN
            CASE
                WHEN (handed_in_by_due > 0) THEN 'none'::text
                WHEN (handed_in > 0) THEN 'late'::text
                ELSE 'missing'::text
            END
            WHEN (best_pct_before_due IS NOT NULL) THEN
            CASE
                WHEN (best_pct > best_pct_before_due) THEN 'late'::text
                ELSE 'none'::text
            END
            WHEN (handed_in > 0) THEN 'late'::text
            ELSE 'missing'::text
        END AS late_policy_status,
    is_excused AS excused,
    false AS locked,
    (policy IS NOT NULL) AS policy_on
   FROM graded_cells;

create or replace view public.test_gradebook_cells with (security_invoker=true) as
 WITH cells AS (
         SELECT aa.id AS assessment_assignment_id,
            aa.teacher_id,
            c.course_id,
            aa.class_id,
            act.id AS activity_id,
            aa.assessment_id,
            act.unit_id,
            act."position" AS activity_position,
            aa.graded,
            aa.opens_at,
            aa.closes_at,
            aa.attempt_counts,
            aa.grade_locks_at,
            ((aa.archived_at IS NULL) AND (t.archived_at IS NULL) AND (c.archived_at IS NULL)) AS live,
            ce.student_id,
            ce.status AS enrollment_status,
            own.effective_close_at,
            own.student_due_at,
                CASE
                    WHEN (aa.attempts_allowed IS NULL) THEN NULL::integer
                    ELSE GREATEST(aa.attempts_allowed, COALESCE(s.attempts_allowed, 1))
                END AS attempts_allowed,
                CASE
                    WHEN aa.graded THEN private.late_policy(c.course_id)
                    ELSE NULL::jsonb
                END AS policy,
            (aa.graded AND (ew.student_id IS NOT NULL)) AS is_excused
           FROM ((((((((((public.assessment_assignments aa
             JOIN public.assessments t ON ((t.id = aa.assessment_id)))
             JOIN public.activities act ON ((act.assessment_id = aa.assessment_id)))
             JOIN public.classes c ON ((c.id = aa.class_id)))
             JOIN public.courses co ON ((co.id = c.course_id)))
             JOIN public.class_enrollments ce ON ((ce.class_id = aa.class_id)))
             LEFT JOIN public.excused_work ew ON (((ew.activity_id = act.id) AND (ew.student_id = ce.student_id))))
             LEFT JOIN public.assessment_student_settings s ON (((s.assignment_id = aa.id) AND (s.student_id = ce.student_id))))
             LEFT JOIN public.student_accommodations sa ON (((sa.course_id = c.course_id) AND (sa.student_id = ce.student_id))))
             CROSS JOIN LATERAL ( SELECT make_interval(mins => private.test_extra_minutes(t.time_limit_minutes, COALESCE(s.time_multiplier, sa.time_multiplier, 1.00))) AS extra
                 OFFSET 0) x)
             CROSS JOIN LATERAL ( SELECT (COALESCE(s.closes_at, aa.closes_at, 'infinity'::timestamp with time zone) + x.extra) AS effective_close_at,
                        CASE
                            WHEN ((s.closes_at IS NULL) AND (aa.due_at IS NOT NULL)) THEN (aa.due_at + x.extra)
                            WHEN ((s.closes_at IS NOT NULL) AND (s.due_at IS NOT NULL)) THEN (s.due_at + x.extra)
                            ELSE NULL::timestamp with time zone
                        END AS student_due_at
                 OFFSET 0) own)
          WHERE ((co.school_year = private.current_school_year()) AND private.is_given(aa.id, ce.student_id) AND (aa.teacher_id = ( SELECT auth.uid() AS uid)))
        ), worked AS (
         SELECT cells.assessment_assignment_id,
            cells.teacher_id,
            cells.course_id,
            cells.class_id,
            cells.activity_id,
            cells.assessment_id,
            cells.unit_id,
            cells.activity_position,
            cells.graded,
            cells.opens_at,
            cells.closes_at,
            cells.attempt_counts,
            cells.grade_locks_at,
            cells.live,
            cells.student_id,
            cells.enrollment_status,
            cells.effective_close_at,
            cells.student_due_at,
            cells.attempts_allowed,
            cells.policy,
            cells.is_excused,
            att.attempt_id,
            att.attempt_status,
            att.started_at,
            att.submitted_at,
            att.deadline_at,
            private.test_attempts_used(cells.assessment_assignment_id, cells.student_id) AS attempts_used,
            att.paused_at,
            cnt.counted_attempt_id,
            (sc.points_earned)::numeric(7,2) AS points_earned,
            (sc.points_possible)::numeric(7,2) AS points_possible,
            (sc.score_percent)::numeric(5,2) AS score_percent,
            sc.overridden,
            sc.late AS counted_late,
            sc.late_deduction AS counted_deduction,
                CASE
                    WHEN (cells.policy IS NOT NULL) THEN LEAST(COALESCE(cells.student_due_at, cells.effective_close_at), cells.effective_close_at)
                    ELSE cells.effective_close_at
                END AS grade_from,
            ( SELECT (count(*))::integer AS count
                   FROM public.assessment_events ev
                  WHERE ((ev.attempt_id = COALESCE(cnt.counted_attempt_id, att.attempt_id)) AND (ev.kind = 'left'::text) AND (NOT (EXISTS ( SELECT 1
                           FROM public.assessment_events x
                          WHERE (x.excuses_event_id = ev.id)))))) AS departures
           FROM (((cells
             LEFT JOIN LATERAL ( SELECT at.id AS attempt_id,
                    at.status AS attempt_status,
                    at.started_at,
                    at.submitted_at,
                    at.deadline_at,
                    at.paused_at
                   FROM public.assessment_attempts at
                  WHERE ((at.assignment_id = cells.assessment_assignment_id) AND (at.student_id = cells.student_id) AND (NOT at.practice))
                  ORDER BY at.attempt_number DESC
                 LIMIT 1) att ON (true))
             LEFT JOIN LATERAL private.test_counted_score(cells.assessment_assignment_id, cells.student_id) sc(counted_attempt_id, score_percent, points_earned, points_possible, overridden, late, late_deduction, attempts_counted) ON (true))
             LEFT JOIN LATERAL ( SELECT sc.counted_attempt_id) cnt ON (true))
          WHERE (EXISTS ( SELECT 1
                   FROM public.class_enrollment_events ev
                  WHERE ((ev.class_id = cells.class_id) AND (ev.student_id = cells.student_id) AND (ev.event = ANY (ARRAY['joined'::public.enrollment_event, 'restored'::public.enrollment_event])) AND (ev.occurred_at <= cells.effective_close_at) AND (COALESCE(( SELECT rm.occurred_at
                           FROM public.class_enrollment_events rm
                          WHERE ((rm.class_id = ev.class_id) AND (rm.student_id = ev.student_id) AND (rm.event = 'removed'::public.enrollment_event) AND (rm.id > ev.id))
                          ORDER BY rm.id
                         LIMIT 1), 'infinity'::timestamp with time zone) >= cells.opens_at))))
        )
 SELECT assessment_assignment_id,
    teacher_id,
    course_id,
    class_id,
    activity_id,
    assessment_id,
    unit_id,
    activity_position,
    graded,
    opens_at,
    closes_at,
    NULLIF(effective_close_at, 'infinity'::timestamp with time zone) AS effective_close_at,
    live,
    student_id,
    enrollment_status,
    attempt_id,
    attempt_status,
    started_at,
    submitted_at,
    deadline_at,
    points_earned,
    points_possible,
    score_percent,
    COALESCE(departures, 0) AS departures,
    (now() >= effective_close_at) AS past_close,
        CASE
            WHEN is_excused THEN 'excused'::text
            WHEN (attempt_status = 'in_progress'::text) THEN 'in_progress'::text
            WHEN (counted_attempt_id IS NOT NULL) THEN 'submitted'::text
            WHEN (graded AND (now() >= grade_from) AND (attempt_status IS NULL)) THEN 'missing'::text
            ELSE 'not_started'::text
        END AS status,
        CASE
            WHEN (graded AND (NOT is_excused) AND (now() >= grade_from) AND (COALESCE(attempt_status, ''::text) <> 'in_progress'::text)) THEN COALESCE(score_percent,
            CASE
                WHEN (counted_attempt_id IS NULL) THEN private.missing_grade(policy)
                ELSE NULL::numeric
            END)
            ELSE NULL::numeric
        END AS grade_pct,
    COALESCE(attempts_used, 0) AS attempts_used,
    attempt_counts,
    counted_attempt_id,
    COALESCE(overridden, false) AS overridden,
    paused_at,
        CASE
            WHEN is_excused THEN (0)::numeric
            ELSE COALESCE(counted_deduction, (0)::numeric)
        END AS late_deduction,
        CASE
            WHEN (policy IS NOT NULL) THEN private.late_waived('assessment'::text, assessment_assignment_id, student_id)
            ELSE false
        END AS late_waived,
        CASE
            WHEN is_excused THEN 'none'::text
            WHEN (counted_attempt_id IS NOT NULL) THEN
            CASE
                WHEN COALESCE(counted_late, false) THEN 'late'::text
                ELSE 'none'::text
            END
            WHEN (graded AND (now() >= grade_from) AND (attempt_status IS NULL)) THEN 'missing'::text
            ELSE 'none'::text
        END AS late_policy_status,
    is_excused AS excused,
    ((grade_locks_at IS NOT NULL) AND (now() >= effective_close_at)) AS locked,
    (policy IS NOT NULL) AS policy_on,
    attempts_allowed
   FROM worked;

create or replace view public.video_gradebook_cells with (security_invoker=true) as
 WITH cells AS (
         SELECT va.id AS video_assignment_id,
            va.teacher_id,
            c.course_id,
            va.class_id,
            act.id AS activity_id,
            va.video_id,
            act.unit_id,
            act."position" AS activity_position,
            private.video_is_graded(va.video_id) AS graded,
            va.opens_at,
            va.due_at AS class_due_at,
            ((va.archived_at IS NULL) AND (v.archived_at IS NULL) AND (c.archived_at IS NULL)) AS live,
            ce.student_id,
            ce.status AS enrollment_status,
            GREATEST(va.due_at, COALESCE(ss.due_at, va.due_at)) AS effective_due_at,
            COALESCE(ss.extra_tries, 0) AS extra_tries,
            (p.assignment_id IS NOT NULL) AS started,
            p.furthest_seconds,
            p.updated_at AS last_watched_at,
            COALESCE(ss.excused, false) AS own_excused,
            (va.excused_at IS NOT NULL) AS period_excused
           FROM (((((((public.video_assignments va
             JOIN public.classes c ON ((c.id = va.class_id)))
             JOIN public.courses co ON ((co.id = c.course_id)))
             JOIN public.videos v ON ((v.id = va.video_id)))
             JOIN public.activities act ON ((act.video_id = va.video_id)))
             JOIN public.class_enrollments ce ON ((ce.class_id = va.class_id)))
             LEFT JOIN public.video_student_settings ss ON (((ss.assignment_id = va.id) AND (ss.student_id = ce.student_id))))
             LEFT JOIN public.video_progress p ON (((p.assignment_id = va.id) AND (p.student_id = ce.student_id))))
          WHERE ((co.school_year = private.current_school_year()) AND private.is_given(va.id, ce.student_id) AND (va.teacher_id = ( SELECT auth.uid() AS uid)))
        ), scored AS (
         SELECT cells.video_assignment_id,
            cells.teacher_id,
            cells.course_id,
            cells.class_id,
            cells.activity_id,
            cells.video_id,
            cells.unit_id,
            cells.activity_position,
            cells.graded,
            cells.opens_at,
            cells.class_due_at,
            cells.live,
            cells.student_id,
            cells.enrollment_status,
            cells.effective_due_at,
            cells.extra_tries,
            cells.started,
            cells.furthest_seconds,
            cells.last_watched_at,
            cells.own_excused,
            cells.period_excused,
                CASE
                    WHEN cells.graded THEN private.late_policy(cells.course_id)
                    ELSE NULL::jsonb
                END AS policy,
            s_all.earned,
            s_all.possible,
            s_all.done,
            s_all.total,
            s_all.finished_at,
            s_all.answered,
            s_all.last_answer_at,
            s_due.earned AS earned_by_due,
            s_due.done AS done_by_due,
            s_due.finished_at AS finished_by_due_at,
            s_due.answered AS answered_by_due,
            (cells.graded AND (cells.effective_due_at IS NOT NULL) AND (now() > cells.effective_due_at)) AS past_due
           FROM ((cells
             CROSS JOIN LATERAL private.video_scores(cells.video_assignment_id, cells.student_id, NULL::timestamp with time zone) s_all(earned, possible, done, total, finished_at, answered, last_answer_at))
             CROSS JOIN LATERAL private.video_scores(cells.video_assignment_id, cells.student_id, cells.effective_due_at) s_due(earned, possible, done, total, finished_at, answered, last_answer_at))
          WHERE (EXISTS ( SELECT 1
                   FROM public.class_enrollment_events ev
                  WHERE ((ev.class_id = cells.class_id) AND (ev.student_id = cells.student_id) AND (ev.event = ANY (ARRAY['joined'::public.enrollment_event, 'restored'::public.enrollment_event])) AND (ev.occurred_at <= COALESCE(cells.effective_due_at, 'infinity'::timestamp with time zone)) AND (COALESCE(( SELECT rm.occurred_at
                           FROM public.class_enrollment_events rm
                          WHERE ((rm.class_id = ev.class_id) AND (rm.student_id = ev.student_id) AND (rm.event = 'removed'::public.enrollment_event) AND (rm.id > ev.id))
                          ORDER BY rm.id
                         LIMIT 1), 'infinity'::timestamp with time zone) >= cells.opens_at))))
        ), pct AS (
         SELECT scored.video_assignment_id,
            scored.teacher_id,
            scored.course_id,
            scored.class_id,
            scored.activity_id,
            scored.video_id,
            scored.unit_id,
            scored.activity_position,
            scored.graded,
            scored.opens_at,
            scored.class_due_at,
            scored.live,
            scored.student_id,
            scored.enrollment_status,
            scored.effective_due_at,
            scored.extra_tries,
            scored.started,
            scored.furthest_seconds,
            scored.last_watched_at,
            scored.own_excused,
            scored.period_excused,
            scored.policy,
            scored.earned,
            scored.possible,
            scored.done,
            scored.total,
            scored.finished_at,
            scored.answered,
            scored.last_answer_at,
            scored.earned_by_due,
            scored.done_by_due,
            scored.finished_by_due_at,
            scored.answered_by_due,
            scored.past_due,
                CASE
                    WHEN (scored.possible > (0)::numeric) THEN round(((scored.earned * (100)::numeric) / scored.possible), 2)
                    ELSE NULL::numeric
                END AS score_pct,
                CASE
                    WHEN (scored.possible > (0)::numeric) THEN round(((scored.earned_by_due * (100)::numeric) / scored.possible), 2)
                    ELSE NULL::numeric
                END AS score_by_due_pct,
                CASE
                    WHEN (scored.policy IS NOT NULL) THEN private.late_waived('video'::text, scored.video_assignment_id, scored.student_id)
                    ELSE false
                END AS waived,
            (scored.past_due AND COALESCE((scored.last_answer_at > scored.effective_due_at), false)) AS late_work
           FROM scored
        ), graded_cells AS (
         SELECT pct.video_assignment_id,
            pct.teacher_id,
            pct.course_id,
            pct.class_id,
            pct.activity_id,
            pct.video_id,
            pct.unit_id,
            pct.activity_position,
            pct.graded,
            pct.opens_at,
            pct.class_due_at,
            pct.live,
            pct.student_id,
            pct.enrollment_status,
            pct.effective_due_at,
            pct.extra_tries,
            pct.started,
            pct.furthest_seconds,
            pct.last_watched_at,
            pct.own_excused,
            pct.period_excused,
            pct.policy,
            pct.earned,
            pct.possible,
            pct.done,
            pct.total,
            pct.finished_at,
            pct.answered,
            pct.last_answer_at,
            pct.earned_by_due,
            pct.done_by_due,
            pct.finished_by_due_at,
            pct.answered_by_due,
            pct.past_due,
            pct.score_pct,
            pct.score_by_due_pct,
            pct.waived,
            pct.late_work,
            (pct.own_excused OR (pct.period_excused AND (pct.finished_at IS NULL))) AS excused_now,
                CASE
                    WHEN (pct.late_work AND (pct.policy IS NOT NULL)) THEN private.late_score(pct.policy, pct.score_pct,
                    CASE
                        WHEN pct.waived THEN (0)::numeric
                        ELSE private.late_points(pct.policy, pct.effective_due_at, COALESCE(pct.finished_at, pct.last_answer_at))
                    END)
                    ELSE NULL::numeric
                END AS late_adj
           FROM pct
        )
 SELECT video_assignment_id,
    teacher_id,
    course_id,
    class_id,
    activity_id,
    video_id,
    unit_id,
    activity_position,
    graded,
    opens_at,
    class_due_at,
    effective_due_at,
    live,
    student_id,
    enrollment_status,
    extra_tries,
    (started OR (answered > 0)) AS started,
    furthest_seconds,
    last_watched_at,
    earned AS points_earned,
    possible AS points_possible,
    done AS questions_done,
    total AS questions_total,
    finished_at,
    last_answer_at,
    score_pct,
    past_due,
        CASE
            WHEN (own_excused OR (period_excused AND (finished_at IS NULL))) THEN 'excused'::text
            WHEN (NOT past_due) THEN
            CASE
                WHEN ((finished_at IS NOT NULL) AND graded) THEN 'handed_in'::text
                WHEN (started OR (answered > 0)) THEN 'in_progress'::text
                ELSE 'not_started'::text
            END
            WHEN (finished_by_due_at IS NOT NULL) THEN 'graded'::text
            WHEN (late_work AND (answered_by_due = 0)) THEN 'late'::text
            WHEN (answered_by_due > 0) THEN 'graded'::text
            ELSE 'missing'::text
        END AS status,
        CASE
            WHEN (own_excused OR (period_excused AND (finished_at IS NULL))) THEN NULL::numeric
            WHEN (NOT past_due) THEN NULL::numeric
            WHEN (policy IS NOT NULL) THEN
            CASE
                WHEN (finished_by_due_at IS NOT NULL) THEN score_by_due_pct
                WHEN ((answered_by_due = 0) AND (late_adj IS NULL)) THEN private.missing_grade(policy)
                ELSE GREATEST(
                CASE
                    WHEN (answered_by_due > 0) THEN score_by_due_pct
                    ELSE NULL::numeric
                END, late_adj)
            END
            ELSE COALESCE(score_by_due_pct, (0)::numeric)
        END AS grade_pct,
        CASE
            WHEN ((policy IS NULL) AND late_work AND (score_pct > COALESCE(score_by_due_pct, ('-1'::integer)::numeric))) THEN score_pct
            ELSE NULL::numeric
        END AS late_pct,
    COALESCE((late_work AND (score_pct > COALESCE(score_by_due_pct, ('-1'::integer)::numeric))), false) AS late,
        CASE
            WHEN ((policy IS NOT NULL) AND (late_adj IS NOT NULL) AND (late_adj > COALESCE(
            CASE
                WHEN (answered_by_due > 0) THEN score_by_due_pct
                ELSE NULL::numeric
            END, ('-1'::integer)::numeric))) THEN (score_pct - late_adj)
            ELSE (0)::numeric
        END AS late_deduction,
    waived AS late_waived,
    excused_now AS excused,
    (policy IS NOT NULL) AS policy_on,
        CASE
            WHEN (excused_now OR (NOT past_due)) THEN 'none'::text
            WHEN (finished_by_due_at IS NOT NULL) THEN
            CASE
                WHEN (late_work AND (score_pct > COALESCE(score_by_due_pct, ('-1'::integer)::numeric))) THEN 'late'::text
                ELSE 'none'::text
            END
            WHEN (late_work AND (answered_by_due = 0)) THEN 'late'::text
            WHEN (answered_by_due > 0) THEN
            CASE
                WHEN late_work THEN 'late'::text
                ELSE 'none'::text
            END
            ELSE 'missing'::text
        END AS late_policy_status,
    false AS locked
   FROM graded_cells;

create or replace view public.hand_in_gradebook_cells with (security_invoker=true) as
 WITH cells AS (
         SELECT ha.id AS hand_in_assignment_id,
            ha.teacher_id,
            c.course_id,
            ha.class_id,
            act.id AS activity_id,
            ha.hand_in_id,
            act.unit_id,
            act."position" AS activity_position,
            h.points,
            ha.opens_at,
            ha.due_at AS class_due_at,
            private.hand_in_due_at(ha.id, ce.student_id) AS effective_due_at,
            ((ha.archived_at IS NULL) AND (h.archived_at IS NULL) AND (c.archived_at IS NULL)) AS live,
            ce.student_id,
            ce.status AS enrollment_status,
            private.late_policy(c.course_id) AS policy,
            (ew.student_id IS NOT NULL) AS is_excused
           FROM ((((((public.hand_in_assignments ha
             JOIN public.classes c ON ((c.id = ha.class_id)))
             JOIN public.courses co ON ((co.id = c.course_id)))
             JOIN public.hand_ins h ON ((h.id = ha.hand_in_id)))
             JOIN public.activities act ON ((act.hand_in_id = h.id)))
             JOIN public.class_enrollments ce ON ((ce.class_id = ha.class_id)))
             LEFT JOIN public.excused_work ew ON (((ew.activity_id = act.id) AND (ew.student_id = ce.student_id))))
          WHERE ((co.school_year = private.current_school_year()) AND private.is_given(ha.id, ce.student_id) AND (ha.teacher_id = ( SELECT auth.uid() AS uid)))
        ), versions AS (
         SELECT cells.hand_in_assignment_id,
            cells.teacher_id,
            cells.course_id,
            cells.class_id,
            cells.activity_id,
            cells.hand_in_id,
            cells.unit_id,
            cells.activity_position,
            cells.points,
            cells.opens_at,
            cells.class_due_at,
            cells.effective_due_at,
            cells.live,
            cells.student_id,
            cells.enrollment_status,
            cells.policy,
            cells.is_excused,
            lv.id AS version_id,
            lv.version,
            lv.handed_in_at,
            lv.late AS latest_late,
            gv.id AS graded_version_id,
            gv.version AS graded_version,
            gv.handed_in_at AS graded_handed_in_at,
            gv.late AS graded_late,
            gv.due_at AS graded_due_at,
            gv.total,
            COALESCE(gv.out_of, cells.points) AS score_points,
            ((lg.total IS NOT NULL) OR (lg.graded_at IS NOT NULL)) AS latest_graded,
            (lg.regrade IS NOT NULL) AS grade_again,
            ((cells.effective_due_at IS NOT NULL) AND (now() > cells.effective_due_at)) AS past_due
           FROM (((cells
             LEFT JOIN LATERAL ( SELECT v.id,
                    v.assignment_id,
                    v.class_id,
                    v.teacher_id,
                    v.student_id,
                    v.version,
                    v.handed_in_at,
                    v.due_at,
                    v.late,
                    v.page_count,
                    v.pdf_path,
                    v.preview_path,
                    v.stitch_status,
                    v.stitch_tries,
                    v.stitched_at,
                    v.stitch_ms
                   FROM public.hand_in_versions v
                  WHERE ((v.assignment_id = cells.hand_in_assignment_id) AND (v.student_id = cells.student_id))
                  ORDER BY v.version DESC
                 LIMIT 1) lv ON (true))
             LEFT JOIN LATERAL ( SELECT v.id,
                    v.version,
                    v.handed_in_at,
                    v.late,
                    v.due_at,
                    g.total,
                    g.out_of
                   FROM (public.hand_in_versions v
                     JOIN public.hand_in_grades g ON (((g.version_id = v.id) AND (g.total IS NOT NULL))))
                  WHERE ((v.assignment_id = cells.hand_in_assignment_id) AND (v.student_id = cells.student_id))
                  ORDER BY v.version DESC
                 LIMIT 1) gv ON (true))
             LEFT JOIN public.hand_in_grades lg ON ((lg.version_id = lv.id)))
          WHERE (EXISTS ( SELECT 1
                   FROM public.class_enrollment_events ev
                  WHERE ((ev.class_id = cells.class_id) AND (ev.student_id = cells.student_id) AND (ev.event = ANY (ARRAY['joined'::public.enrollment_event, 'restored'::public.enrollment_event])) AND (ev.occurred_at <= COALESCE(cells.effective_due_at, 'infinity'::timestamp with time zone)) AND (COALESCE(( SELECT rm.occurred_at
                           FROM public.class_enrollment_events rm
                          WHERE ((rm.class_id = ev.class_id) AND (rm.student_id = ev.student_id) AND (rm.event = 'removed'::public.enrollment_event) AND (rm.id > ev.id))
                          ORDER BY rm.id
                         LIMIT 1), 'infinity'::timestamp with time zone) >= cells.opens_at))))
        ), pct AS (
         SELECT versions.hand_in_assignment_id,
            versions.teacher_id,
            versions.course_id,
            versions.class_id,
            versions.activity_id,
            versions.hand_in_id,
            versions.unit_id,
            versions.activity_position,
            versions.points,
            versions.opens_at,
            versions.class_due_at,
            versions.effective_due_at,
            versions.live,
            versions.student_id,
            versions.enrollment_status,
            versions.policy,
            versions.is_excused,
            versions.version_id,
            versions.version,
            versions.handed_in_at,
            versions.latest_late,
            versions.graded_version_id,
            versions.graded_version,
            versions.graded_handed_in_at,
            versions.graded_late,
            versions.graded_due_at,
            versions.total,
            versions.score_points,
            versions.latest_graded,
            versions.grade_again,
            versions.past_due,
                CASE
                    WHEN (versions.graded_version_id IS NOT NULL) THEN round(((versions.total * (100)::numeric) / versions.score_points), 2)
                    ELSE NULL::numeric
                END AS score_pct,
                CASE
                    WHEN ((versions.policy IS NOT NULL) AND versions.graded_late) THEN private.late_waived('handin'::text, versions.hand_in_assignment_id, versions.student_id)
                    ELSE false
                END AS waived
           FROM versions
        ), adjusted AS (
         SELECT pct.hand_in_assignment_id,
            pct.teacher_id,
            pct.course_id,
            pct.class_id,
            pct.activity_id,
            pct.hand_in_id,
            pct.unit_id,
            pct.activity_position,
            pct.points,
            pct.opens_at,
            pct.class_due_at,
            pct.effective_due_at,
            pct.live,
            pct.student_id,
            pct.enrollment_status,
            pct.policy,
            pct.is_excused,
            pct.version_id,
            pct.version,
            pct.handed_in_at,
            pct.latest_late,
            pct.graded_version_id,
            pct.graded_version,
            pct.graded_handed_in_at,
            pct.graded_late,
            pct.graded_due_at,
            pct.total,
            pct.score_points,
            pct.latest_graded,
            pct.grade_again,
            pct.past_due,
            pct.score_pct,
            pct.waived,
                CASE
                    WHEN (pct.graded_late AND (pct.policy IS NOT NULL)) THEN private.late_score(pct.policy, pct.score_pct,
                    CASE
                        WHEN pct.waived THEN (0)::numeric
                        ELSE private.late_points(pct.policy, pct.graded_due_at, pct.graded_handed_in_at)
                    END)
                    ELSE pct.score_pct
                END AS late_adj
           FROM pct
        )
 SELECT hand_in_assignment_id,
    teacher_id,
    course_id,
    class_id,
    activity_id,
    hand_in_id,
    unit_id,
    activity_position,
    true AS graded,
    opens_at,
    class_due_at,
    effective_due_at,
    live,
    student_id,
    enrollment_status,
    version_id,
    version,
    handed_in_at,
    graded_version_id,
    graded_version,
    total AS points_earned,
    score_points AS points_possible,
    score_pct,
    past_due,
    ((NOT is_excused) AND (version_id IS NOT NULL) AND ((latest_graded IS NOT TRUE) OR grade_again)) AS to_grade,
        CASE
            WHEN is_excused THEN 'excused'::text
            WHEN (graded_version_id IS NOT NULL) THEN
            CASE
                WHEN graded_late THEN 'late'::text
                ELSE 'graded'::text
            END
            WHEN (version_id IS NOT NULL) THEN
            CASE
                WHEN latest_late THEN 'late_score_pending'::text
                ELSE 'score_pending'::text
            END
            WHEN past_due THEN 'missing'::text
            ELSE 'not_started'::text
        END AS status,
        CASE
            WHEN is_excused THEN NULL::numeric
            WHEN (graded_version_id IS NOT NULL) THEN late_adj
            WHEN ((version_id IS NULL) AND past_due) THEN private.missing_grade(policy)
            ELSE NULL::numeric
        END AS grade_pct,
        CASE
            WHEN ((NOT is_excused) AND (policy IS NULL) AND graded_late) THEN score_pct
            ELSE NULL::numeric
        END AS late_pct,
    ((NOT is_excused) AND COALESCE(graded_late, false)) AS late,
        CASE
            WHEN ((NOT is_excused) AND (graded_version_id IS NOT NULL) AND (policy IS NOT NULL)) THEN (score_pct - late_adj)
            ELSE (0)::numeric
        END AS late_deduction,
    waived AS late_waived,
    is_excused AS excused,
    (policy IS NOT NULL) AS policy_on,
        CASE
            WHEN is_excused THEN 'none'::text
            WHEN (graded_version_id IS NOT NULL) THEN
            CASE
                WHEN graded_late THEN 'late'::text
                ELSE 'none'::text
            END
            WHEN ((version_id IS NULL) AND past_due) THEN 'missing'::text
            ELSE 'none'::text
        END AS late_policy_status,
    false AS locked
   FROM adjusted;

create or replace view public.hand_in_cells with (security_invoker=true) as
 SELECT ha.id AS hand_in_assignment_id,
    ha.hand_in_id,
    ha.class_id,
    c.course_id,
    ha.teacher_id,
    ce.student_id,
    act.id AS activity_id,
    ce.status AS enrollment_status,
    ((ha.archived_at IS NULL) AND (h.archived_at IS NULL) AND (c.archived_at IS NULL)) AS live,
    private.hand_in_due_at(ha.id, ce.student_id) AS effective_due_at,
    lv.id AS version_id,
    lv.version,
    lv.handed_in_at,
    lv.late,
    lv.page_count,
    lv.stitch_status,
        CASE
            WHEN (ew.student_id IS NOT NULL) THEN 'excused'::text
            WHEN (lv.id IS NOT NULL) THEN
            CASE
                WHEN lv.late THEN 'late'::text
                ELSE 'handed_in'::text
            END
            WHEN (private.hand_in_due_at(ha.id, ce.student_id) < now()) THEN 'missing'::text
            ELSE 'not_yet'::text
        END AS status
   FROM (((((((public.hand_in_assignments ha
     JOIN public.classes c ON ((c.id = ha.class_id)))
     JOIN public.courses co ON ((co.id = c.course_id)))
     JOIN public.hand_ins h ON ((h.id = ha.hand_in_id)))
     JOIN public.activities act ON ((act.hand_in_id = h.id)))
     JOIN public.class_enrollments ce ON ((ce.class_id = ha.class_id)))
     LEFT JOIN public.excused_work ew ON (((ew.activity_id = act.id) AND (ew.student_id = ce.student_id))))
     LEFT JOIN LATERAL ( SELECT v.id,
            v.assignment_id,
            v.class_id,
            v.teacher_id,
            v.student_id,
            v.version,
            v.handed_in_at,
            v.due_at,
            v.late,
            v.page_count,
            v.pdf_path,
            v.preview_path,
            v.stitch_status,
            v.stitch_tries,
            v.stitched_at,
            v.stitch_ms
           FROM public.hand_in_versions v
          WHERE ((v.assignment_id = ha.id) AND (v.student_id = ce.student_id))
          ORDER BY v.version DESC
         LIMIT 1) lv ON (true))
  WHERE ((co.school_year = private.current_school_year()) AND private.open_to(ha.id, ce.student_id, ha.opens_at));

create or replace view public.assignment_summary with (security_invoker=true) as
 SELECT a.id AS assignment_id,
    a.teacher_id,
    a.class_id,
    c.name AS class_name,
    c.section AS class_section,
    a.review_id,
    r.title AS review_title,
    a.mode,
    ((a.archived_at IS NULL) AND (c.archived_at IS NULL)) AS live,
    a.archived_at,
    a.opens_at,
    a.original_due_at,
    a.due_at AS class_due_at,
    a.first_finalized_at,
    ( SELECT count(*) AS count
           FROM public.assignment_objectives ao
          WHERE (ao.assignment_id = a.id)) AS objective_count,
    ( SELECT count(*) AS count
           FROM (public.assignment_objectives ao
             JOIN public.questions q ON (((q.objective_id = ao.objective_id) AND (q.status = 'active'::public.question_status))))
          WHERE (ao.assignment_id = a.id)) AS active_pool_size,
    ( SELECT count(*) AS count
           FROM public.assignment_deadline_changes d
          WHERE ((d.assignment_id = a.id) AND (d.student_id IS NULL))) AS class_extension_count,
    ( SELECT count(*) AS count
           FROM public.assignment_deadline_changes d
          WHERE ((d.assignment_id = a.id) AND (d.student_id IS NOT NULL))) AS individual_extension_count,
    elig.eligible_count,
    ( SELECT count(*) AS count
           FROM public.assignment_results ar
          WHERE (ar.assignment_id = a.id)) AS finalized_count,
    elig.pending_count,
    ( SELECT count(*) AS count
           FROM public.assignment_results ar
          WHERE ((ar.assignment_id = a.id) AND ar.verification_mismatch)) AS mismatch_count,
    ( SELECT round(((100.0 * (count(*) FILTER (WHERE (p.current_pct = (100)::numeric)))::numeric) / (NULLIF(count(*), 0))::numeric), 2) AS round
           FROM (public.class_enrollments e
             LEFT JOIN public.assignment_progress p ON (((p.assignment_id = a.id) AND (p.student_id = e.student_id))))
          WHERE (private.is_given(a.id, e.student_id) AND (e.class_id = a.class_id) AND (e.status = 'active'::public.enrollment_status))) AS pct_students_fully_mastered
   FROM (((public.assignments a
     JOIN public.classes c ON ((c.id = a.class_id)))
     JOIN public.reviews r ON ((r.id = a.review_id)))
     LEFT JOIN LATERAL ( SELECT count(*) AS eligible_count,
            count(*) FILTER (WHERE (NOT (EXISTS ( SELECT 1
                   FROM public.assignment_results ar
                  WHERE ((ar.assignment_id = a.id) AND (ar.student_id = s.student_id)))))) AS pending_count
           FROM ( SELECT ce.student_id,
                    GREATEST(a.due_at, COALESCE(sd.due_at, a.due_at)) AS eff
                   FROM (public.class_enrollments ce
                     LEFT JOIN public.assignment_student_deadlines sd ON (((sd.assignment_id = a.id) AND (sd.student_id = ce.student_id))))
                  WHERE ((ce.class_id = a.class_id) AND private.is_given(a.id, ce.student_id))) s
          WHERE (EXISTS ( SELECT 1
                   FROM public.class_enrollment_events ev
                  WHERE ((ev.class_id = a.class_id) AND (ev.student_id = s.student_id) AND (ev.event = ANY (ARRAY['joined'::public.enrollment_event, 'restored'::public.enrollment_event])) AND (ev.occurred_at <= s.eff) AND (COALESCE(( SELECT rm.occurred_at
                           FROM public.class_enrollment_events rm
                          WHERE ((rm.class_id = ev.class_id) AND (rm.student_id = ev.student_id) AND (rm.event = 'removed'::public.enrollment_event) AND (rm.id > ev.id))
                          ORDER BY rm.id
                         LIMIT 1), 'infinity'::timestamp with time zone) >= a.opens_at))))) elig ON ((a.mode = 'graded'::public.assignment_mode)));

create or replace view public.class_progress_summary with (security_invoker=true) as
 SELECT id AS class_id,
    teacher_id,
    name,
    section,
    school_year,
    (archived_at IS NOT NULL) AS archived,
    ( SELECT count(*) AS count
           FROM public.class_enrollments e
          WHERE ((e.class_id = c.id) AND (e.status = 'active'::public.enrollment_status))) AS active_students,
    ( SELECT count(*) AS count
           FROM public.assignments a
          WHERE ((a.class_id = c.id) AND (a.archived_at IS NULL))) AS live_assignments,
    ( SELECT count(*) AS count
           FROM public.class_enrollments e
          WHERE ((e.class_id = c.id) AND (e.status = 'active'::public.enrollment_status) AND (EXISTS ( SELECT 1
                   FROM public.assignments a
                  WHERE ((a.class_id = c.id) AND (a.archived_at IS NULL) AND private.is_given(a.id, e.student_id)))) AND (NOT (EXISTS ( SELECT 1
                   FROM public.assignments a
                  WHERE ((a.class_id = c.id) AND (a.archived_at IS NULL) AND private.is_given(a.id, e.student_id) AND (NOT (EXISTS ( SELECT 1
                           FROM public.assignment_progress p
                          WHERE ((p.assignment_id = a.id) AND (p.student_id = e.student_id) AND (p.current_pct = (100)::numeric))))))))))) AS students_fully_mastered,
    ( SELECT round(avg(COALESCE(p.current_pct, (0)::numeric)), 2) AS round
           FROM ((public.class_enrollments e
             JOIN public.assignments a ON (((a.class_id = e.class_id) AND (a.archived_at IS NULL))))
             LEFT JOIN public.assignment_progress p ON (((p.assignment_id = a.id) AND (p.student_id = e.student_id))))
          WHERE ((e.class_id = c.id) AND (e.status = 'active'::public.enrollment_status) AND private.is_given(a.id, e.student_id))) AS average_current_pct,
    course_id
   FROM public.classes c;

create or replace view public.skill_proficiency_by_period with (security_invoker=true) as
 WITH per_student AS (
         SELECT co.id AS course_id,
            c.id AS class_id,
            ao.objective_id,
            e.student_id,
            bool_or(COALESCE(om.is_mastered, false)) AS proficient
           FROM (((((public.courses co
             JOIN public.classes c ON ((c.course_id = co.id)))
             JOIN public.assignments a ON ((a.class_id = c.id)))
             JOIN public.assignment_objectives ao ON ((ao.assignment_id = a.id)))
             JOIN public.class_enrollments e ON (((e.class_id = c.id) AND (e.status = 'active'::public.enrollment_status))))
             LEFT JOIN public.objective_mastery om ON (((om.assignment_id = a.id) AND (om.student_id = e.student_id) AND (om.objective_id = ao.objective_id))))
          WHERE (private.is_given(a.id, e.student_id) AND (co.teacher_id = ( SELECT auth.uid() AS uid)) AND (co.school_year = private.current_school_year()) AND (co.archived_at IS NULL) AND (c.archived_at IS NULL))
          GROUP BY co.id, c.id, ao.objective_id, e.student_id
        )
 SELECT course_id,
    class_id,
    objective_id,
    (count(*))::integer AS active_students,
    (count(*) FILTER (WHERE proficient))::integer AS proficient_students
   FROM per_student p
  GROUP BY GROUPING SETS ((course_id, class_id, objective_id), (course_id, objective_id));

create or replace view public.student_assignment_grades with (security_invoker=true) as
 SELECT a.id AS assignment_id,
    a.class_id,
    a.teacher_id,
    ce.student_id,
    pf.display_name AS student_display_name,
    ce.status AS enrollment_status,
    a.mode,
        CASE
            WHEN (a.mode = 'graded'::public.assignment_mode) THEN GREATEST(a.due_at, COALESCE(sd.due_at, a.due_at))
            ELSE NULL::timestamp with time zone
        END AS effective_due_at,
    ((sd.due_at IS NOT NULL) AND (sd.due_at > a.due_at)) AS has_individual_deadline,
    pr.current_pct,
    pr.best_pct_before_due,
    ar.final_pct,
    lo.override_pct AS adjusted_pct,
        CASE
            WHEN (ar.assignment_id IS NOT NULL) THEN COALESCE(lo.override_pct, ar.final_pct)
            ELSE NULL::numeric
        END AS effective_pct,
    lo.student_explanation,
    lo.created_at AS adjusted_at,
    lo.created_by AS adjusted_by,
    n.internal_reason,
    dc.discrepancy_rows,
        CASE
            WHEN (pg.grade IS NOT NULL) THEN COALESCE(lo.override_pct, pg.grade)
            ELSE NULL::numeric
        END AS policy_grade_pct,
        CASE
            WHEN ((pg.grade IS NOT NULL) AND (lo.override_pct IS NULL)) THEN pg.late_deduction
            ELSE NULL::numeric
        END AS late_deduction,
    w.waived AS late_waived,
    ((a.mode = 'graded'::public.assignment_mode) AND (EXISTS ( SELECT 1
           FROM (public.excused_work ew
             JOIN public.activities act ON ((act.id = ew.activity_id)))
          WHERE ((act.review_id = a.review_id) AND (ew.student_id = ce.student_id))))) AS excused
   FROM ((((((((((public.assignments a
     JOIN public.class_enrollments ce ON ((ce.class_id = a.class_id)))
     LEFT JOIN public.profiles pf ON ((pf.id = ce.student_id)))
     LEFT JOIN public.assignment_student_deadlines sd ON (((sd.assignment_id = a.id) AND (sd.student_id = ce.student_id))))
     LEFT JOIN public.assignment_progress pr ON (((pr.assignment_id = a.id) AND (pr.student_id = ce.student_id))))
     LEFT JOIN public.assignment_results ar ON (((ar.assignment_id = a.id) AND (ar.student_id = ce.student_id))))
     LEFT JOIN LATERAL ( SELECT go.id,
            go.override_pct,
            go.student_explanation,
            go.created_at,
            go.created_by
           FROM public.grade_overrides go
          WHERE ((go.assignment_id = a.id) AND (go.student_id = ce.student_id))
          ORDER BY go.created_at DESC, go.id DESC
         LIMIT 1) lo ON (true))
     LEFT JOIN public.grade_override_internal_notes n ON ((n.override_id = lo.id)))
     LEFT JOIN LATERAL ( SELECT count(*) AS discrepancy_rows
           FROM public.assignment_result_discrepancies d
          WHERE ((d.assignment_id = a.id) AND (d.student_id = ce.student_id))) dc ON (true))
     CROSS JOIN LATERAL ( SELECT private.late_waived('practice'::text, a.id, ce.student_id) AS waived) w)
     LEFT JOIN LATERAL private.practice_policy_grade(
        CASE
            WHEN ((a.mode = 'graded'::public.assignment_mode) AND (now() > GREATEST(a.due_at, COALESCE(sd.due_at, a.due_at)))) THEN private.class_late_policy(a.class_id)
            ELSE NULL::jsonb
        END, a.id, ce.student_id, GREATEST(a.due_at, COALESCE(sd.due_at, a.due_at)), ar.final_pct, pr.best_pct_before_due, pr.current_pct, w.waived) pg(grade, late_deduction) ON (true))
  WHERE private.is_given(a.id, ce.student_id);

create or replace view public.student_struggling with (security_invoker=true) as
 WITH recent AS (
         SELECT qr.assignment_id,
            qr.student_id,
            qr.is_correct,
            qr.answered_at,
            row_number() OVER (PARTITION BY qr.assignment_id, qr.student_id ORDER BY qr.response_seq DESC) AS rn
           FROM (public.question_responses qr
             JOIN public.assignments a_1 ON ((a_1.id = qr.assignment_id)))
          WHERE (private.is_class_teacher(a_1.class_id) AND (qr.answered_at > COALESCE(( SELECT max(d.dismissed_at) AS max
                   FROM public.watch_dismissals d
                  WHERE ((d.teacher_id = a_1.teacher_id) AND (d.student_id = qr.student_id) AND (d.assignment_id = a_1.id))), '-infinity'::timestamp with time zone)))
        )
 SELECT r.assignment_id,
    a.class_id,
    a.teacher_id,
    r.student_id,
    (count(*))::integer AS recent_answers,
    (count(*) FILTER (WHERE r.is_correct))::integer AS recent_correct,
    max(r.answered_at) AS latest_answer_at
   FROM (recent r
     JOIN public.assignments a ON ((a.id = r.assignment_id)))
  WHERE ((r.rn <= 20) AND private.is_given(r.assignment_id, r.student_id))
  GROUP BY r.assignment_id, a.class_id, a.teacher_id, r.student_id
 HAVING ((count(*) = 20) AND (count(*) FILTER (WHERE r.is_correct) < 10));

create or replace view public.student_watch_list with (security_invoker=true) as
 SELECT a.id AS assignment_id,
    a.class_id,
    a.teacher_id,
    e.student_id,
    (count(*) FILTER (WHERE (e.kind = 'card_voided'::public.practice_event_kind)))::integer AS voided_cards,
    (count(*) FILTER (WHERE (e.kind = 'copy_blocked'::public.practice_event_kind)))::integer AS copy_attempts,
    (count(*) FILTER (WHERE (e.kind = 'page_modified'::public.practice_event_kind)))::integer AS page_modifications,
    max(e.occurred_at) AS latest_event_at
   FROM (public.practice_events e
     JOIN public.assignments a ON ((a.id = e.assignment_id)))
  WHERE (private.is_given(a.id, e.student_id) AND (NOT ((e.kind = 'card_voided'::public.practice_event_kind) AND COALESCE(((e.detail ->> 'swapped'::text))::boolean, false))) AND (e.kind = ANY (ARRAY['card_voided'::public.practice_event_kind, 'copy_blocked'::public.practice_event_kind, 'page_modified'::public.practice_event_kind])) AND private.is_class_teacher(a.class_id) AND (e.occurred_at > COALESCE(( SELECT max(d.dismissed_at) AS max
           FROM public.watch_dismissals d
          WHERE ((d.teacher_id = a.teacher_id) AND (d.student_id = e.student_id) AND (d.assignment_id = a.id))), '-infinity'::timestamp with time zone)))
  GROUP BY a.id, a.class_id, a.teacher_id, e.student_id;

create or replace view public.student_inactive with (security_invoker=true) as
 WITH enrolled AS (
         SELECT ce.class_id,
            c.course_id,
            c.teacher_id,
            ce.student_id,
            ( SELECT max(ev.occurred_at) AS max
                   FROM public.class_enrollment_events ev
                  WHERE ((ev.class_id = ce.class_id) AND (ev.student_id = ce.student_id) AND (ev.event = ANY (ARRAY['joined'::public.enrollment_event, 'restored'::public.enrollment_event])))) AS active_since
           FROM ((public.class_enrollments ce
             JOIN public.classes c ON ((c.id = ce.class_id)))
             JOIN public.courses co ON ((co.id = c.course_id)))
          WHERE ((ce.status = 'active'::public.enrollment_status) AND (c.archived_at IS NULL) AND (co.school_year = private.current_school_year()) AND private.is_class_teacher(c.id))
        ), open_work AS (
         SELECT w.class_id,
            w.assignment_id,
            w.opens_at
           FROM ( SELECT a.class_id,
                    a.id AS assignment_id,
                    a.opens_at
                   FROM public.assignments a
                  WHERE ((a.archived_at IS NULL) AND (a.opens_at <= now()) AND ((a.due_at IS NULL) OR (a.due_at > now())))
                UNION ALL
                 SELECT la.class_id,
                    la.id AS assignment_id,
                    la.opens_at
                   FROM (public.lab_assignments la
                     JOIN public.activities act ON ((act.id = la.activity_id)))
                  WHERE ((la.archived_at IS NULL) AND (act.archived_at IS NULL) AND (la.opens_at <= now()) AND ((la.due_at IS NULL) OR (la.due_at > now())))) w
        ), quiet AS (
         SELECT e.class_id,
            e.course_id,
            e.teacher_id,
            e.student_id,
            e.active_since,
            la.last_answered_at,
            ls.last_lab_saved_at,
            GREATEST(COALESCE(la.last_answered_at, '-infinity'::timestamp with time zone), COALESCE(ls.last_lab_saved_at, '-infinity'::timestamp with time zone), COALESCE(e.active_since, '-infinity'::timestamp with time zone), o.first_open_at) AS quiet_since
           FROM (((enrolled e
             JOIN LATERAL ( SELECT min(ow.opens_at) AS first_open_at
                   FROM open_work ow
                  WHERE ((ow.class_id = e.class_id) AND private.is_given(ow.assignment_id, e.student_id))) o ON ((o.first_open_at IS NOT NULL)))
             LEFT JOIN LATERAL ( SELECT max(qr.answered_at) AS last_answered_at
                   FROM ((public.question_responses qr
                     JOIN public.assignments a2 ON ((a2.id = qr.assignment_id)))
                     JOIN public.classes c2 ON ((c2.id = a2.class_id)))
                  WHERE ((c2.course_id = e.course_id) AND (qr.student_id = e.student_id))) la ON (true))
             LEFT JOIN LATERAL ( SELECT max(lt.last_saved_at) AS last_lab_saved_at
                   FROM (public.lab_attempts lt
                     JOIN public.classes c3 ON ((c3.id = lt.class_id)))
                  WHERE ((c3.course_id = e.course_id) AND (lt.student_id = e.student_id))) ls ON (true))
        )
 SELECT class_id,
    course_id,
    teacher_id,
    student_id,
    last_answered_at,
    active_since,
    quiet_since,
    last_lab_saved_at
   FROM quiet q
  WHERE ((quiet_since <= (now() - '7 days'::interval)) AND (NOT (EXISTS ( SELECT 1
           FROM public.attention_dismissals d
          WHERE ((d.kind = 'inactive'::text) AND (d.teacher_id = q.teacher_id) AND (d.student_id = q.student_id) AND (d.class_id = q.class_id) AND (d.dismissed_at > GREATEST(COALESCE(q.last_answered_at, '-infinity'::timestamp with time zone), COALESCE(q.last_lab_saved_at, '-infinity'::timestamp with time zone))))))));

create or replace view public.assessment_item_stats with (security_invoker=true) as
 WITH results AS (
         SELECT at.assignment_id,
            at.teacher_id,
            i.question_id,
            q.objective_id,
            ((r_1.value ->> 'choice_id'::text))::uuid AS choice_id,
            ((r_1.value ->> 'correct'::text))::boolean AS correct,
            (r_1.value ->> 'typed'::text) AS typed,
            (r_1.value ->> 'value'::text) AS typed_value,
            (r_1.value -> 'choice_ids'::text) AS choice_ids,
            (r_1.value -> 'blanks'::text) AS blanks,
            COALESCE(((r_1.value -> 'answered'::text) = 'true'::jsonb), false) AS given
           FROM ((((public.assessment_attempts at
             JOIN public.assessment_attempt_scores sc ON ((sc.attempt_id = at.id)))
             CROSS JOIN LATERAL jsonb_array_elements(sc.item_results) r_1(value))
             JOIN public.assessment_attempt_items i ON (((i.attempt_id = at.id) AND (i.question_id = ((r_1.value ->> 'question_id'::text))::uuid))))
             JOIN public.questions q ON ((q.id = i.question_id)))
          WHERE (private.is_given(at.assignment_id, at.student_id) AND (at.teacher_id = ( SELECT auth.uid() AS uid)) AND (q.answer_type <> ALL (ARRAY['written'::text, 'paper'::text])))
        )
 SELECT r.assignment_id AS assessment_assignment_id,
    r.teacher_id,
    r.question_id,
    r.objective_id,
    (count(*))::integer AS on_paper,
    (((((count(r.choice_id) + count(r.typed)) + count(NULLIF(r.choice_ids, 'null'::jsonb))) + count(NULLIF(r.blanks, 'null'::jsonb))) + count(*) FILTER (WHERE r.given)))::integer AS answered,
    (count(*) FILTER (WHERE r.correct))::integer AS right_count,
    round(((100.0 * (count(*) FILTER (WHERE r.correct))::numeric) / (count(*))::numeric), 1) AS share_right,
    w.choice_id AS top_wrong_choice_id,
    (COALESCE(w.n, (0)::bigint))::integer AS top_wrong_count,
    v.typed_value AS top_wrong_value,
    (COALESCE(v.n, (0)::bigint))::integer AS top_wrong_value_count
   FROM ((results r
     LEFT JOIN LATERAL ( SELECT r2.choice_id,
            count(*) AS n
           FROM results r2
          WHERE ((r2.assignment_id = r.assignment_id) AND (r2.question_id = r.question_id) AND (r2.choice_id IS NOT NULL) AND (NOT r2.correct))
          GROUP BY r2.choice_id
          ORDER BY (count(*)) DESC, r2.choice_id
         LIMIT 1) w ON (true))
     LEFT JOIN LATERAL ( SELECT r3.typed_value,
            count(*) AS n
           FROM results r3
          WHERE ((r3.assignment_id = r.assignment_id) AND (r3.question_id = r.question_id) AND (r3.typed_value IS NOT NULL) AND (NOT r3.correct))
          GROUP BY r3.typed_value
          ORDER BY (count(*)) DESC, r3.typed_value
         LIMIT 1) v ON (true))
  GROUP BY r.assignment_id, r.teacher_id, r.question_id, r.objective_id, w.choice_id, w.n, v.typed_value, v.n;

-- The student's own lists.

create or replace view public.my_assignments with (security_invoker=true) as
 SELECT a.id AS assignment_id,
    a.class_id,
    c.name AS class_name,
    c.section AS class_section,
    r.title AS review_title,
    a.mode,
    private.opens_for(a.id, ce.student_id, a.opens_at) AS opens_at,
        CASE
            WHEN (a.mode = 'graded'::public.assignment_mode) THEN GREATEST(a.due_at, COALESCE(sd.due_at, a.due_at))
            ELSE a.due_at
        END AS due_at,
    ( SELECT count(*) AS count
           FROM public.assignment_objectives ao
          WHERE (ao.assignment_id = a.id)) AS objective_count,
    pr.current_pct,
    pr.best_pct_before_due,
    (ar.assignment_id IS NOT NULL) AS finalized,
        CASE
            WHEN (ar.assignment_id IS NOT NULL) THEN COALESCE(lo.override_pct, ar.final_pct)
            ELSE NULL::numeric
        END AS effective_pct,
        CASE
            WHEN (pg.grade IS NOT NULL) THEN COALESCE(lo.override_pct, pg.grade)
            ELSE NULL::numeric
        END AS policy_grade_pct,
        CASE
            WHEN ((pg.grade IS NOT NULL) AND (lo.override_pct IS NULL)) THEN pg.late_deduction
            ELSE NULL::numeric
        END AS late_deduction,
    lk.lock_at AS grade_locks_at,
    a.after_lock,
    COALESCE((now() >= lk.lock_at), false) AS grade_locked,
    ((a.mode = 'graded'::public.assignment_mode) AND (EXISTS ( SELECT 1
           FROM (public.excused_work ew
             JOIN public.activities act ON ((act.id = ew.activity_id)))
          WHERE ((act.review_id = a.review_id) AND (ew.student_id = ce.student_id))))) AS excused,
    r.full_screen
   FROM (((((((((public.class_enrollments ce
     JOIN public.assignments a ON ((a.class_id = ce.class_id)))
     JOIN public.classes c ON ((c.id = a.class_id)))
     JOIN public.reviews r ON ((r.id = a.review_id)))
     LEFT JOIN public.assignment_student_deadlines sd ON (((sd.assignment_id = a.id) AND (sd.student_id = ce.student_id))))
     LEFT JOIN public.assignment_progress pr ON (((pr.assignment_id = a.id) AND (pr.student_id = ce.student_id))))
     LEFT JOIN public.assignment_results ar ON (((ar.assignment_id = a.id) AND (ar.student_id = ce.student_id))))
     LEFT JOIN LATERAL ( SELECT go.override_pct
           FROM public.grade_overrides go
          WHERE ((go.assignment_id = a.id) AND (go.student_id = ce.student_id))
          ORDER BY go.created_at DESC, go.id DESC
         LIMIT 1) lo ON (true))
     CROSS JOIN LATERAL ( SELECT private.practice_lock_at(a.id, ce.student_id) AS lock_at) lk)
     LEFT JOIN LATERAL private.practice_policy_grade(
        CASE
            WHEN ((a.mode = 'graded'::public.assignment_mode) AND (now() > GREATEST(a.due_at, COALESCE(sd.due_at, a.due_at)))) THEN private.late_policy(c.course_id)
            ELSE NULL::jsonb
        END, a.id, ce.student_id, GREATEST(a.due_at, COALESCE(sd.due_at, a.due_at)), ar.final_pct, pr.best_pct_before_due, pr.current_pct, private.late_waived('practice'::text, a.id, ce.student_id)) pg(grade, late_deduction) ON (true))
  WHERE ((ce.student_id = ( SELECT auth.uid() AS uid)) AND (ce.status = 'active'::public.enrollment_status) AND (a.archived_at IS NULL) AND (c.archived_at IS NULL) AND private.open_to(a.id, ce.student_id, a.opens_at) AND private.practice_unit_shown(c.course_id, a.review_id));

create or replace view public.my_hand_ins with (security_invoker=true) as
 SELECT ha.id AS hand_in_assignment_id,
    ha.class_id,
    c.course_id,
    act.id AS activity_id,
    act.unit_id,
    act."position" AS activity_position,
    h.id AS hand_in_id,
    h.title,
    h.instructions,
    h.points,
    h.rubric,
    COALESCE(h.photo_sharpness, co.photo_sharpness) AS photo_sharpness,
    private.opens_for(ha.id, ce.student_id, ha.opens_at) AS opens_at,
    ha.due_at AS class_due_at,
    private.hand_in_due_at(ha.id, ce.student_id) AS effective_due_at,
    private.hand_in_close_at(ha.id, ce.student_id) AS close_at,
    lv.id AS version_id,
    lv.version,
    lv.handed_in_at,
    lv.late,
    lv.page_count,
    ( SELECT (count(*))::integer AS count
           FROM public.hand_in_pages p
          WHERE ((p.assignment_id = ha.id) AND (p.student_id = ce.student_id) AND (p.version_id IS NULL))) AS draft_pages,
        CASE
            WHEN (lv.id IS NOT NULL) THEN 'handed_in'::text
            WHEN (EXISTS ( SELECT 1
               FROM public.hand_in_pages p
              WHERE ((p.assignment_id = ha.id) AND (p.student_id = ce.student_id) AND (p.version_id IS NULL)))) THEN 'draft'::text
            ELSE 'not_started'::text
        END AS status,
    h.instructions_html,
    (EXISTS ( SELECT 1
           FROM public.excused_work ew
          WHERE ((ew.activity_id = act.id) AND (ew.student_id = ce.student_id)))) AS excused,
    h.file_types,
    h.rubric_look
   FROM ((((((public.hand_in_assignments ha
     JOIN public.classes c ON (((c.id = ha.class_id) AND (c.archived_at IS NULL))))
     JOIN public.courses co ON ((co.id = c.course_id)))
     JOIN public.class_enrollments ce ON (((ce.class_id = ha.class_id) AND (ce.student_id = ( SELECT auth.uid() AS uid)) AND (ce.status = 'active'::public.enrollment_status))))
     JOIN public.hand_ins h ON (((h.id = ha.hand_in_id) AND (h.archived_at IS NULL))))
     JOIN public.activities act ON ((act.hand_in_id = h.id)))
     LEFT JOIN LATERAL ( SELECT v.id,
            v.assignment_id,
            v.class_id,
            v.teacher_id,
            v.student_id,
            v.version,
            v.handed_in_at,
            v.due_at,
            v.late,
            v.page_count,
            v.pdf_path,
            v.preview_path,
            v.stitch_status,
            v.stitch_tries,
            v.stitched_at,
            v.stitch_ms
           FROM public.hand_in_versions v
          WHERE ((v.assignment_id = ha.id) AND (v.student_id = ce.student_id))
          ORDER BY v.version DESC
         LIMIT 1) lv ON (true))
  WHERE ((ha.archived_at IS NULL) AND private.open_to(ha.id, ce.student_id, ha.opens_at));

create or replace view public.my_lab_assignments with (security_invoker=true) as
 WITH mine AS (
         SELECT la.id AS lab_assignment_id,
            la.class_id,
            c.course_id,
            la.activity_id,
            act.unit_id,
            act."position" AS activity_position,
            la.lab_id,
            la.graded,
            la.completion,
            private.opens_for(la.id, ce.student_id, la.opens_at) AS opens_at,
            la.due_at AS class_due_at,
                CASE
                    WHEN la.graded THEN GREATEST(la.due_at, COALESCE(sd.due_at, la.due_at))
                    ELSE la.due_at
                END AS effective_due_at,
                CASE
                    WHEN la.graded THEN private.late_policy(c.course_id)
                    ELSE NULL::jsonb
                END AS policy,
            private.late_waived('lab'::text, la.id, ce.student_id) AS waived,
            (la.graded AND (EXISTS ( SELECT 1
                   FROM public.excused_work ew
                  WHERE ((ew.activity_id = la.activity_id) AND (ew.student_id = ce.student_id))))) AS excused
           FROM ((((public.lab_assignments la
             JOIN public.classes c ON ((c.id = la.class_id)))
             JOIN public.activities act ON ((act.id = la.activity_id)))
             JOIN public.class_enrollments ce ON (((ce.class_id = la.class_id) AND (ce.student_id = ( SELECT auth.uid() AS uid)) AND (ce.status = 'active'::public.enrollment_status))))
             LEFT JOIN public.lab_student_deadlines sd ON (((sd.lab_assignment_id = la.id) AND (sd.student_id = ce.student_id))))
          WHERE ((la.archived_at IS NULL) AND (act.archived_at IS NULL) AND (c.archived_at IS NULL) AND private.open_to(la.id, ce.student_id, la.opens_at))
        ), with_work AS (
         SELECT mine.lab_assignment_id,
            mine.class_id,
            mine.course_id,
            mine.activity_id,
            mine.unit_id,
            mine.activity_position,
            mine.lab_id,
            mine.graded,
            mine.completion,
            mine.opens_at,
            mine.class_due_at,
            mine.effective_due_at,
            mine.policy,
            mine.waived,
            mine.excused,
            ip.in_progress_attempt_id,
            ip.trials_done,
            st.best_pct,
            st.best_pct_before_due,
            st.last_activity_at,
            st.pending_by_due,
            st.pending_after_due,
            st.handed_in,
            st.handed_in_by_due,
            st.first_late_at,
            lb.late_adj,
            lb.late_raw
           FROM (((mine
             LEFT JOIN LATERAL ( SELECT lt.id AS in_progress_attempt_id,
                    jsonb_array_length(lt.trials) AS trials_done
                   FROM public.lab_attempts lt
                  WHERE ((lt.assignment_id = mine.lab_assignment_id) AND (lt.student_id = ( SELECT auth.uid() AS uid)) AND (lt.status = 'in_progress'::public.lab_attempt_status))) ip ON (true))
             LEFT JOIN LATERAL ( SELECT max(s.total) AS best_pct,
                    max(s.total) FILTER (WHERE ((NOT mine.graded) OR (lt.ended_at <= mine.effective_due_at))) AS best_pct_before_due,
                    max(lt.last_saved_at) AS last_activity_at,
                    (count(*) FILTER (WHERE ((lt.status = 'handed_in'::public.lab_attempt_status) AND (s.attempt_id IS NULL) AND ((NOT mine.graded) OR (lt.ended_at <= mine.effective_due_at)))))::integer AS pending_by_due,
                    (count(*) FILTER (WHERE ((lt.status = 'handed_in'::public.lab_attempt_status) AND (s.attempt_id IS NULL) AND mine.graded AND (lt.ended_at > mine.effective_due_at))))::integer AS pending_after_due,
                    (count(*) FILTER (WHERE (lt.status = 'handed_in'::public.lab_attempt_status)))::integer AS handed_in,
                    (count(*) FILTER (WHERE ((lt.status = 'handed_in'::public.lab_attempt_status) AND ((NOT mine.graded) OR (lt.ended_at <= mine.effective_due_at)))))::integer AS handed_in_by_due,
                    min(lt.ended_at) FILTER (WHERE ((lt.status = 'handed_in'::public.lab_attempt_status) AND mine.graded AND (lt.ended_at > mine.effective_due_at))) AS first_late_at
                   FROM (public.lab_attempts lt
                     LEFT JOIN public.lab_attempt_scores s ON ((s.attempt_id = lt.id)))
                  WHERE ((lt.assignment_id = mine.lab_assignment_id) AND (lt.student_id = ( SELECT auth.uid() AS uid)))) st ON (true))
             LEFT JOIN LATERAL ( SELECT private.late_score(mine.policy, s.total,
                        CASE
                            WHEN mine.waived THEN (0)::numeric
                            ELSE private.late_points(mine.policy, mine.effective_due_at, lt.ended_at)
                        END) AS late_adj,
                    s.total AS late_raw
                   FROM (public.lab_attempts lt
                     JOIN public.lab_attempt_scores s ON ((s.attempt_id = lt.id)))
                  WHERE ((mine.policy IS NOT NULL) AND (lt.assignment_id = mine.lab_assignment_id) AND (lt.student_id = ( SELECT auth.uid() AS uid)) AND (lt.status = 'handed_in'::public.lab_attempt_status) AND (lt.ended_at > mine.effective_due_at))
                  ORDER BY (private.late_score(mine.policy, s.total,
                        CASE
                            WHEN mine.waived THEN (0)::numeric
                            ELSE private.late_points(mine.policy, mine.effective_due_at, lt.ended_at)
                        END)) DESC, s.total DESC
                 LIMIT 1) lb ON (true))
        ), graded_mine AS (
         SELECT with_work.lab_assignment_id,
            with_work.class_id,
            with_work.course_id,
            with_work.activity_id,
            with_work.unit_id,
            with_work.activity_position,
            with_work.lab_id,
            with_work.graded,
            with_work.completion,
            with_work.opens_at,
            with_work.class_due_at,
            with_work.effective_due_at,
            with_work.policy,
            with_work.waived,
            with_work.excused,
            with_work.in_progress_attempt_id,
            with_work.trials_done,
            with_work.best_pct,
            with_work.best_pct_before_due,
            with_work.last_activity_at,
            with_work.pending_by_due,
            with_work.pending_after_due,
            with_work.handed_in,
            with_work.handed_in_by_due,
            with_work.first_late_at,
            with_work.late_adj,
            with_work.late_raw,
                CASE
                    WHEN ((with_work.policy IS NULL) OR (NOT (now() > with_work.effective_due_at))) THEN NULL::numeric
                    WHEN with_work.completion THEN
                    CASE
                        WHEN (with_work.handed_in_by_due > 0) THEN (100)::numeric
                        WHEN (with_work.handed_in > 0) THEN private.late_score(with_work.policy, (100)::numeric,
                        CASE
                            WHEN with_work.waived THEN (0)::numeric
                            ELSE private.late_points(with_work.policy, with_work.effective_due_at, with_work.first_late_at)
                        END)
                        ELSE private.missing_grade(with_work.policy)
                    END
                    WHEN ((with_work.pending_by_due > 0) OR ((with_work.best_pct_before_due IS NULL) AND (with_work.pending_after_due > 0))) THEN NULL::numeric
                    WHEN ((with_work.best_pct_before_due IS NULL) AND (with_work.late_adj IS NULL)) THEN private.missing_grade(with_work.policy)
                    ELSE GREATEST(with_work.best_pct_before_due, with_work.late_adj)
                END AS policy_grade
           FROM with_work
        )
 SELECT lab_assignment_id,
    class_id,
    course_id,
    activity_id,
    unit_id,
    activity_position,
    lab_id,
    graded,
    opens_at,
    class_due_at,
    effective_due_at,
    in_progress_attempt_id,
    trials_done,
    best_pct,
    best_pct_before_due,
    last_activity_at,
        CASE
            WHEN completion THEN
            CASE
                WHEN (handed_in_by_due > 0) THEN 'done'::text
                WHEN (handed_in > 0) THEN 'late'::text
                WHEN (now() > effective_due_at) THEN 'missing'::text
                WHEN (in_progress_attempt_id IS NOT NULL) THEN 'in_progress'::text
                ELSE 'not_started'::text
            END
            WHEN (pending_by_due > 0) THEN 'score_pending'::text
            WHEN (best_pct_before_due IS NOT NULL) THEN 'done'::text
            WHEN (pending_after_due > 0) THEN 'late_score_pending'::text
            WHEN (best_pct IS NOT NULL) THEN 'late'::text
            WHEN (graded AND (now() > effective_due_at)) THEN 'missing'::text
            WHEN (in_progress_attempt_id IS NOT NULL) THEN 'in_progress'::text
            ELSE 'not_started'::text
        END AS status,
    completion,
    policy_grade AS policy_grade_pct,
        CASE
            WHEN (policy_grade IS NULL) THEN NULL::numeric
            WHEN (completion AND (handed_in_by_due = 0) AND (handed_in > 0)) THEN ((100)::numeric - policy_grade)
            WHEN ((NOT completion) AND (late_adj IS NOT NULL) AND (late_adj > COALESCE(best_pct_before_due, ('-1'::integer)::numeric))) THEN (late_raw - late_adj)
            ELSE (0)::numeric
        END AS late_deduction,
    excused
   FROM graded_mine;

create or replace view public.my_video_assignments with (security_invoker=true) as
 SELECT va.id AS video_assignment_id,
    va.class_id,
    c.course_id,
    act.id AS activity_id,
    act.unit_id,
    act."position" AS activity_position,
    v.id AS video_id,
    v.title,
    v.source,
    v.url,
    v.provider_id,
    v.thumbnail_url,
    v.duration_seconds,
    v.start_seconds,
    v.end_seconds,
    v.note,
    v.skip_mode,
    v.max_speed,
    v.captions_on,
    private.opens_for(va.id, ce.student_id, va.opens_at) AS opens_at,
    va.due_at AS class_due_at,
    GREATEST(va.due_at, COALESCE(ss.due_at, va.due_at)) AS effective_due_at,
    p.position_seconds,
    p.furthest_seconds,
    p.started_at,
    p.updated_at AS last_watched_at,
    p.completed_at,
        CASE
            WHEN (p.completed_at IS NOT NULL) THEN 'watched'::text
            WHEN (p.assignment_id IS NOT NULL) THEN 'in_progress'::text
            ELSE 'not_started'::text
        END AS status,
    s.total AS questions_total,
    s.done AS questions_done,
    s.possible AS points_possible,
    s.earned AS points_earned,
    s.finished_at,
    private.video_is_graded(v.id) AS graded,
    ( SELECT g.name
           FROM public.gradebook_categories g
          WHERE (g.id = act.category_id)) AS category_name,
    (COALESCE(ss.excused, false) OR ((va.excused_at IS NOT NULL) AND (s.finished_at IS NULL))) AS excused,
    (v.problem_at IS NOT NULL) AS problem
   FROM (((((((public.video_assignments va
     JOIN public.classes c ON (((c.id = va.class_id) AND (c.archived_at IS NULL))))
     JOIN public.class_enrollments ce ON (((ce.class_id = va.class_id) AND (ce.student_id = ( SELECT auth.uid() AS uid)) AND (ce.status = 'active'::public.enrollment_status))))
     JOIN public.videos v ON (((v.id = va.video_id) AND (v.archived_at IS NULL))))
     JOIN public.activities act ON ((act.video_id = v.id)))
     LEFT JOIN public.video_student_settings ss ON (((ss.assignment_id = va.id) AND (ss.student_id = ce.student_id))))
     LEFT JOIN public.video_progress p ON (((p.assignment_id = va.id) AND (p.student_id = ce.student_id))))
     CROSS JOIN LATERAL private.video_scores(va.id, ce.student_id, NULL::timestamp with time zone) s(earned, possible, done, total, finished_at, answered, last_answer_at))
  WHERE ((va.archived_at IS NULL) AND private.open_to(va.id, ce.student_id, va.opens_at));

create or replace view public.my_tests with (security_invoker=true) as
 WITH mine AS (
         SELECT aa.id AS assessment_assignment_id,
            aa.class_id,
            c.course_id,
            act.id AS activity_id,
            act.unit_id,
            act."position" AS activity_position,
            aa.assessment_id,
            t.title,
            t.kind,
            t.time_limit_minutes,
            (t.time_limit_minutes + private.test_extra_minutes(t.time_limit_minutes, f.my_multiplier)) AS my_time_limit_minutes,
            aa.graded,
            aa.opens_at,
            aa.closes_at,
            f.my_close_at,
            aa.reference_sheet_ids,
            aa.results_release,
            aa.attempt_counts AS period_attempt_counts,
            f.my_opens_at,
            aa.attempt_wait,
            f.my_attempts_allowed,
            f.my_attempts_used,
            (aa.graded AND (EXISTS ( SELECT 1
                   FROM public.excused_work ew
                  WHERE ((ew.activity_id = act.id) AND (ew.student_id = ce.student_id))))) AS excused
           FROM (((((public.assessment_assignments aa
             JOIN public.assessments t ON ((t.id = aa.assessment_id)))
             JOIN public.activities act ON ((act.assessment_id = aa.assessment_id)))
             JOIN public.classes c ON ((c.id = aa.class_id)))
             JOIN public.class_enrollments ce ON (((ce.class_id = aa.class_id) AND (ce.student_id = ( SELECT auth.uid() AS uid)) AND (ce.status = 'active'::public.enrollment_status))))
             CROSS JOIN LATERAL ( SELECT private.my_test_multiplier(aa.id) AS my_multiplier,
                    private.my_test_close_at(aa.id) AS my_close_at,
                    private.my_test_opens_at(aa.id) AS my_opens_at,
                    private.test_attempts_allowed(aa.id, ( SELECT auth.uid() AS uid)) AS my_attempts_allowed,
                    private.test_attempts_used(aa.id, ( SELECT auth.uid() AS uid)) AS my_attempts_used
                 OFFSET 0) f)
          WHERE (private.is_given(aa.id, ce.student_id) AND (aa.archived_at IS NULL) AND (t.archived_at IS NULL) AND (c.archived_at IS NULL))
        )
 SELECT mine.assessment_assignment_id,
    mine.class_id,
    mine.course_id,
    mine.activity_id,
    mine.unit_id,
    mine.activity_position,
    mine.assessment_id,
    mine.title,
    mine.kind,
    mine.time_limit_minutes,
    mine.my_time_limit_minutes,
    mine.graded,
    mine.opens_at,
    mine.closes_at,
    NULLIF(mine.my_close_at, 'infinity'::timestamp with time zone) AS my_close_at,
    mine.reference_sheet_ids,
    mine.results_release,
    att.attempt_id,
    att.submitted_at,
        CASE
            WHEN (att.status = 'in_progress'::text) THEN 'in_progress'::text
            WHEN (att.status IS NOT NULL) THEN 'submitted'::text
            WHEN (now() < mine.my_opens_at) THEN 'upcoming'::text
            WHEN (now() < mine.my_close_at) THEN 'open'::text
            ELSE 'closed'::text
        END AS status,
    COALESCE(rel.released, false) AS released,
        CASE
            WHEN rel.released THEN (sc.points_earned)::numeric(7,2)
            ELSE NULL::numeric
        END AS points_earned,
        CASE
            WHEN rel.released THEN (sc.points_possible)::numeric(7,2)
            ELSE NULL::numeric
        END AS points_possible,
        CASE
            WHEN rel.released THEN (sc.score_percent)::numeric(5,2)
            ELSE NULL::numeric
        END AS score_percent,
    private.test_question_count(mine.assessment_id) AS question_count,
    mine.my_attempts_used AS attempts_used,
    mine.my_attempts_allowed AS attempts_allowed,
    ((NOT mine.excused) AND (att.status IS NOT NULL) AND (att.status <> 'in_progress'::text) AND ((mine.my_attempts_allowed IS NULL) OR (mine.my_attempts_used < mine.my_attempts_allowed)) AND (now() >= mine.my_opens_at) AND (now() < mine.my_close_at)) AS another_attempt,
    mine.period_attempt_counts AS attempt_counts,
        CASE
            WHEN rel.released THEN cnt.id
            ELSE NULL::uuid
        END AS counted_attempt_id,
        CASE
            WHEN rel.released THEN COALESCE(sc.late, false)
            ELSE NULL::boolean
        END AS late,
        CASE
            WHEN rel.released THEN COALESCE(sc.late_deduction, (0)::numeric)
            ELSE NULL::numeric
        END AS late_deduction,
        CASE
            WHEN ((att.status IS NOT NULL) AND (att.status <> 'in_progress'::text) AND ((mine.my_attempts_allowed IS NULL) OR (mine.my_attempts_used < mine.my_attempts_allowed))) THEN private.test_next_attempt_at(mine.assessment_assignment_id, ( SELECT auth.uid() AS uid))
            ELSE NULL::timestamp with time zone
        END AS next_attempt_at,
    ((mine.my_attempts_used > 0) AND (COALESCE(att.status, ''::text) <> 'in_progress'::text) AND (((mine.my_attempts_allowed IS NOT NULL) AND (mine.my_attempts_used >= mine.my_attempts_allowed)) OR (now() >= mine.my_close_at)) AND private.test_practice_open(mine.assessment_assignment_id)) AS practice_retake,
    COALESCE(att.practice, false) AS practice,
    mine.attempt_wait,
    mine.excused
   FROM ((((mine
     LEFT JOIN LATERAL ( SELECT at.id AS attempt_id,
            at.status,
            at.submitted_at,
            at.attempt_number,
            at.practice
           FROM public.assessment_attempts at
          WHERE ((at.assignment_id = mine.assessment_assignment_id) AND (at.student_id = ( SELECT auth.uid() AS uid)))
          ORDER BY at.attempt_number DESC
         LIMIT 1) att ON (true))
     LEFT JOIN LATERAL private.test_counted_score(mine.assessment_assignment_id, ( SELECT auth.uid() AS uid)) sc(counted_attempt_id, score_percent, points_earned, points_possible, overridden, late, late_deduction, attempts_counted) ON (true))
     LEFT JOIN LATERAL ( SELECT sc.counted_attempt_id AS id) cnt ON (true))
     LEFT JOIN LATERAL ( SELECT private.results_released(cnt.id) AS released
         OFFSET 0) rel ON (true));

create or replace function private.can_read_test_attempt(p_attempt_id uuid)
 returns boolean
 language sql
 stable security definer cost 5000
 set search_path = ''
as $function$
  select exists (select 1 from public.assessment_attempts at
                  where at.id = p_attempt_id
                    and ((at.student_id = (select auth.uid()) and private.is_given(at.assignment_id, at.student_id)) or at.teacher_id = (select auth.uid())));
$function$;

-- The period's rows a student may read.
alter policy lab_assignments_select on public.lab_assignments
  using (teacher_id = (select auth.uid())
         or (archived_at is null and private.is_active_student(class_id) and private.open_to(id, (select auth.uid()), opens_at)
             and exists (select 1 from public.classes c where c.id = lab_assignments.class_id and c.archived_at is null)
             and exists (select 1 from public.activities a where a.id = lab_assignments.activity_id and a.archived_at is null)));
alter policy assessment_assignments_select on public.assessment_assignments
  using (teacher_id = (select auth.uid())
         or (archived_at is null and private.is_active_student(class_id) and private.is_given(id, (select auth.uid()))
             and exists (select 1 from public.classes c where c.id = assessment_assignments.class_id and c.archived_at is null)));
alter policy video_assignments_select on public.video_assignments
  using (teacher_id = (select auth.uid())
         or (archived_at is null and private.is_active_student(class_id) and private.open_to(id, (select auth.uid()), opens_at) and private.can_watch_video(video_id)));
alter policy hand_in_assignments_select on public.hand_in_assignments
  using (teacher_id = (select auth.uid())
         or (archived_at is null and private.is_active_student(class_id) and private.open_to(id, (select auth.uid()), opens_at) and private.can_see_hand_in(hand_in_id)));

-- -----------------------------------------------------------------------------
-- 6. Privileges
-- -----------------------------------------------------------------------------

revoke all on function
  private.is_given(uuid, uuid), private.opens_for(uuid, uuid, timestamptz), private.open_to(uuid, uuid, timestamptz),
  private.own_work(text, uuid, uuid), private.work_started(text, uuid, uuid), private.give_work(uuid, uuid[]),
  private.take_work(text, uuid, uuid, uuid[]), private.tidy_recipients(uuid), private.tg_work_assigned(), private.tg_work_unassigned(),
  private.class_work(uuid), private.tg_who_joins(), private.tg_group_work(), private.tg_only_given()
  from public, anon, authenticated, service_role;
-- Views and policies call these as the person reading.
grant execute on function private.is_given(uuid, uuid), private.opens_for(uuid, uuid, timestamptz), private.open_to(uuid, uuid, timestamptz) to authenticated;
revoke all on function
  public.set_who_gets_it(text, uuid, text, uuid[], uuid, boolean), public.change_who_gets_it(text, uuid, uuid[], boolean, boolean),
  public.choose_who_next(uuid, uuid, text, uuid[], uuid), public.set_dates_for_students(text, uuid, uuid[], timestamptz, timestamptz, timestamptz),
  public.clear_dates_for_students(text, uuid, uuid[])
  from public, anon, authenticated, service_role;
grant execute on function
  public.set_who_gets_it(text, uuid, text, uuid[], uuid, boolean), public.change_who_gets_it(text, uuid, uuid[], boolean, boolean),
  public.choose_who_next(uuid, uuid, text, uuid[], uuid), public.set_dates_for_students(text, uuid, uuid[], timestamptz, timestamptz, timestamptz),
  public.clear_dates_for_students(text, uuid, uuid[])
  to authenticated;
