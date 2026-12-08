-- =============================================================================
-- Navigation redesign, phase 4: the Students tab and one student
-- (docs/redesign-phase-4-plan.md; docs/navigation-redesign-tech.md §1.4, §1.6).
--
-- On screen a `courses` row is a "class" and a `classes` row is a "period".
--
-- What this migration does (additions only; nothing existing is removed):
--   1. public.student_accommodations: extra time on tests, per student and
--      per class (so it follows a period change). Written only through
--      set_extra_time. Tests use it from phase 8.
--   2. public.move_student_period: move a student to another period of the
--      same class in one step. Like Remove from the old period plus joining
--      the new one; the old period's work is kept as Remove keeps it.
--   3. A teacher may be the recorded actor of a "joined" event, but only
--      inside move_student_period (a transaction-local marker the trigger
--      checks); students still join only themselves.
--   4. join_class: a student already active in another period of the same
--      class is refused, with that period's name (status "already_in_class").
--   5. restore_student: refused while the student is active in another
--      period of the same class (use Change period instead).
--   6. public.student_skill_status: per class, student and skill: proficient
--      or developing, answers, and the last 10 answers. No row = not started.
--
-- Deploy order: this migration first, then the app (like phase 2). The live
-- app keeps working in between: it doesn't call the new functions, and it
-- shows its usual "That code didn't work" for the new join refusal.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. Extra time
-- -----------------------------------------------------------------------------

-- No row = no extra time. The screen offers 1.5x and 2x; the database
-- allows 1.25x to 3x in steps of 0.25 (assessments design §8).
create table public.student_accommodations (
  course_id        uuid not null,
  student_id       uuid not null references public.profiles (id) on delete restrict,
  teacher_id       uuid not null,
  time_multiplier  numeric(3,2) not null
    check (time_multiplier between 1.25 and 3.00 and time_multiplier * 4 = trunc(time_multiplier * 4)),
  updated_at       timestamptz not null default now(),
  primary key (course_id, student_id),
  constraint student_accommodations_course_fk foreign key (course_id, teacher_id)
    references public.courses (id, teacher_id) on delete restrict
);
create index student_accommodations_teacher_idx on public.student_accommodations (teacher_id);

-- For a student who is, or was, in one of the teacher's periods of this
-- class. Null or 1 removes the extra time.
create function public.set_extra_time(p_course_id uuid, p_student_id uuid, p_multiplier numeric)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  if not exists (select 1 from public.courses co where co.id = p_course_id and co.teacher_id = v_uid)
     or not exists (select 1 from public.class_enrollments e
                      join public.classes c on c.id = e.class_id
                     where c.course_id = p_course_id and e.student_id = p_student_id) then
    perform private.deny();
  end if;

  if p_multiplier is null or p_multiplier = 1 then
    delete from public.student_accommodations sa
     where sa.course_id = p_course_id and sa.student_id = p_student_id;
  elsif p_multiplier < 1.25 or p_multiplier > 3 or p_multiplier * 4 <> trunc(p_multiplier * 4) then
    raise exception 'mastery_lab: extra time must be from 1.25x to 3x in steps of 0.25' using errcode = '22023';
  else
    insert into public.student_accommodations (course_id, student_id, teacher_id, time_multiplier, updated_at)
    values (p_course_id, p_student_id, v_uid, p_multiplier, clock_timestamp())
    on conflict (course_id, student_id) do update
      set time_multiplier = excluded.time_multiplier,
          updated_at = excluded.updated_at;
  end if;
end;
$$;


-- -----------------------------------------------------------------------------
-- 2 and 3. Moving a student to another period
-- -----------------------------------------------------------------------------

-- "joined": the student with a code, or (new) the period's teacher moving
-- them in from another of their periods. The teacher case is accepted only
-- while move_student_period has set the transaction-local marker
-- mastery_lab.moving_in to exactly this period and student, right around its
-- one insert. No other function sets it (a DB test checks), and clients
-- can't write this table at all (SELECT only). Everything that replays
-- enrollment history treats "joined" and "restored" alike, so nothing else
-- changes.
create or replace function private.tg_enrollment_events_before_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_prev public.enrollment_event;
  v_teacher uuid;
begin
  select ev.event into v_prev
  from public.class_enrollment_events ev
  where ev.class_id = new.class_id and ev.student_id = new.student_id
  order by ev.id desc
  limit 1;

  if (new.event = 'joined' and v_prev is not null)
     or (new.event = 'removed' and (v_prev is null or v_prev = 'removed'))
     or (new.event = 'restored' and v_prev is distinct from 'removed') then
    raise exception 'mastery_lab: invalid enrollment transition % -> %', v_prev, new.event using errcode = '23514';
  end if;

  select c.teacher_id into v_teacher from public.classes c where c.id = new.class_id;
  if (new.event = 'joined' and new.actor_id <> new.student_id
      and (new.actor_id is distinct from v_teacher
           or coalesce(current_setting('mastery_lab.moving_in', true), '')
              <> new.class_id::text || ':' || new.student_id::text))
     or (new.event in ('removed', 'restored') and new.actor_id is distinct from v_teacher) then
    raise exception 'mastery_lab: invalid actor for enrollment event %', new.event using errcode = '42501';
  end if;
  return new;
end;
$$;

-- Locks, in the usual order (database design §6.3): L0 the student (as
-- join_class does), L1 both periods by id (the old one exclusive, as
-- remove_student does), L5 the student in every practice of the old period,
-- L6 both enrollment rows by period id.
create function public.move_student_period(p_student_id uuid, p_from_class_id uuid, p_to_class_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid        uuid := private.require_role('teacher');
  v_class      uuid;
  v_assignment uuid;
  v_status     public.enrollment_status;
begin
  if p_from_class_id = p_to_class_id
     or not exists (select 1 from public.classes f
                      join public.classes t on t.course_id = f.course_id
                     where f.id = p_from_class_id and t.id = p_to_class_id
                       and f.teacher_id = v_uid and t.teacher_id = v_uid)
     or not exists (select 1 from public.class_enrollments e
                     where e.class_id = p_from_class_id and e.student_id = p_student_id) then
    perform private.deny();
  end if;

  perform private.lock_user(p_student_id);                                        -- L0
  for v_class in
    select c.id from public.classes c where c.id in (p_from_class_id, p_to_class_id) order by c.id
  loop
    if v_class = p_from_class_id then
      perform 1 from public.classes c where c.id = v_class for no key update;     -- L1 x
    else
      perform 1 from public.classes c where c.id = v_class for share;             -- L1 sh
    end if;
  end loop;

  if exists (select 1 from public.classes c
               join public.courses co on co.id = c.course_id
              where c.id = p_to_class_id and (c.archived_at is not null or co.archived_at is not null)) then
    raise exception 'mastery_lab: the new period is archived' using errcode = '22023';
  end if;

  for v_assignment in                                                             -- L5, sorted by key
    select a.id from public.assignments a
     where a.class_id = p_from_class_id
     order by private.student_lock_key(a.id, p_student_id)
  loop
    perform private.lock_student(v_assignment, p_student_id);
  end loop;

  perform 1 from public.class_enrollments e                                       -- L6 x, by period id
   where e.class_id in (p_from_class_id, p_to_class_id) and e.student_id = p_student_id
   order by e.class_id
   for no key update;

  if not exists (select 1 from public.class_enrollments e
                  where e.class_id = p_from_class_id and e.student_id = p_student_id and e.status = 'active') then
    raise exception 'mastery_lab: student is not actively enrolled' using errcode = '22023';
  end if;
  select e.status into v_status
    from public.class_enrollments e
   where e.class_id = p_to_class_id and e.student_id = p_student_id;
  if v_status = 'active' then
    raise exception 'mastery_lab: student is already in that period' using errcode = '22023';
  end if;

  -- Out of the old period, exactly as remove_student does.
  update public.class_enrollments e
     set status = 'removed', removed_at = clock_timestamp()
   where e.class_id = p_from_class_id and e.student_id = p_student_id;
  insert into public.class_enrollment_events (class_id, student_id, event, actor_id)
  values (p_from_class_id, p_student_id, 'removed', v_uid);
  for v_assignment in select a.id from public.assignments a where a.class_id = p_from_class_id loop
    perform private.abandon_attempts(v_assignment, p_student_id, 'student_removed');
  end loop;

  -- Into the new one: a first enrollment, or back into one they left.
  if v_status is null then
    insert into public.class_enrollments (class_id, student_id) values (p_to_class_id, p_student_id);
    -- The marker that lets the trigger accept a teacher-recorded "joined",
    -- for this period and student only, cleared straight after.
    perform set_config('mastery_lab.moving_in', p_to_class_id::text || ':' || p_student_id::text, true);
    insert into public.class_enrollment_events (class_id, student_id, event, actor_id)
    values (p_to_class_id, p_student_id, 'joined', v_uid);
    perform set_config('mastery_lab.moving_in', '', true);
  else
    update public.class_enrollments e
       set status = 'active', removed_at = null
     where e.class_id = p_to_class_id and e.student_id = p_student_id;
    insert into public.class_enrollment_events (class_id, student_id, event, actor_id)
    values (p_to_class_id, p_student_id, 'restored', v_uid);
  end if;
end;
$$;


-- -----------------------------------------------------------------------------
-- 4. join_class: one period per class
-- -----------------------------------------------------------------------------

-- Unchanged except the new refusal. Returns {"status": "joined", "class_id"}
-- | {"status": "already_in_class", "period": "Period 3"} | {"status":
-- "invalid"} | {"status": "rate_limited"}.
create or replace function public.join_class(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_role('student');
  v_code   text := upper(btrim(coalesce(p_code, '')));
  v_class  uuid;
  v_status public.enrollment_status;
  v_other  text;
begin
  perform private.lock_user(v_uid);                                               -- L0
  if private.is_rate_limited(v_uid, 'class_join') then
    return jsonb_build_object('status', 'rate_limited');
  end if;

  select j.class_id into v_class from public.class_join_codes j where j.code = v_code;
  if v_class is not null then
    perform 1 from public.classes c where c.id = v_class for share;               -- L1 sh
    -- Re-check under the lock.
    if not exists (
      select 1 from public.classes c
      join public.class_join_codes j on j.class_id = c.id
      where c.id = v_class and j.code = v_code and j.enabled
        and (j.expires_at is null or j.expires_at > clock_timestamp())
        and c.archived_at is null and c.teacher_id <> v_uid
    ) then
      v_class := null;
    end if;
  end if;

  if v_class is not null then
    select e.status into v_status
    from public.class_enrollments e
    where e.class_id = v_class and e.student_id = v_uid
    for no key update;                                                            -- L6
    if v_status = 'removed' then
      v_class := null;          -- removed students must be restored by the teacher
    end if;
  end if;

  if v_class is null then
    insert into public.enrollment_code_attempts (user_id, kind, succeeded) values (v_uid, 'class_join', false);
    return jsonb_build_object('status', 'invalid');
  end if;

  if v_status is null then
    -- Already active in another period of the same class: refused, with
    -- that period's name. A real code, not a guess, so it doesn't count
    -- toward the rate limit.
    select coalesce(nullif(btrim(c2.section), ''), c2.name) into v_other
      from public.class_enrollments e2
      join public.classes c2 on c2.id = e2.class_id
      join public.classes c on c.id = v_class and c.course_id = c2.course_id
     where e2.student_id = v_uid and e2.status = 'active' and e2.class_id <> v_class
     order by c2.section nulls last, c2.id
     limit 1;
    if v_other is not null then
      insert into public.enrollment_code_attempts (user_id, kind, succeeded) values (v_uid, 'class_join', true);
      return jsonb_build_object('status', 'already_in_class', 'period', v_other);
    end if;

    insert into public.class_enrollments (class_id, student_id) values (v_class, v_uid);
    insert into public.class_enrollment_events (class_id, student_id, event, actor_id)
    values (v_class, v_uid, 'joined', v_uid);
  end if;
  insert into public.enrollment_code_attempts (user_id, kind, succeeded) values (v_uid, 'class_join', true);
  return jsonb_build_object('status', 'joined', 'class_id', v_class);
end;
$$;


-- -----------------------------------------------------------------------------
-- 5. restore_student: one period per class
-- -----------------------------------------------------------------------------

-- Unchanged except: L0 on the student first (as join_class and moves take
-- it), and refused while they're active in another period of the class.
create or replace function public.restore_student(p_class_id uuid, p_student_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  if not exists (select 1 from public.classes c where c.id = p_class_id and c.teacher_id = v_uid)
     or not exists (select 1 from public.class_enrollments e
                    where e.class_id = p_class_id and e.student_id = p_student_id) then
    perform private.deny();
  end if;

  perform private.lock_user(p_student_id);                                        -- L0
  perform 1 from public.classes c where c.id = p_class_id for share;              -- L1 sh
  perform 1 from public.class_enrollments e                                       -- L6 x
   where e.class_id = p_class_id and e.student_id = p_student_id
   for no key update;

  if exists (select 1 from public.classes c where c.id = p_class_id and c.archived_at is not null) then
    raise exception 'mastery_lab: class is archived' using errcode = '22023';
  end if;
  if not exists (select 1 from public.class_enrollments e
                 where e.class_id = p_class_id and e.student_id = p_student_id and e.status = 'removed') then
    raise exception 'mastery_lab: student is not removed' using errcode = '22023';
  end if;
  if exists (select 1 from public.class_enrollments e2
               join public.classes c2 on c2.id = e2.class_id
               join public.classes c on c.id = p_class_id and c.course_id = c2.course_id
              where e2.student_id = p_student_id and e2.status = 'active' and e2.class_id <> p_class_id) then
    raise exception 'mastery_lab: student is already in another period of this class' using errcode = '22023';
  end if;

  update public.class_enrollments e
     set status = 'active', removed_at = null
   where e.class_id = p_class_id and e.student_id = p_student_id;
  insert into public.class_enrollment_events (class_id, student_id, event, actor_id)
  values (p_class_id, p_student_id, 'restored', v_uid);
end;
$$;


-- -----------------------------------------------------------------------------
-- 6. Skill status per student
-- -----------------------------------------------------------------------------

-- Per class, student and skill, across every period of the class:
-- "proficient" if proficient in any of their practice there, else
-- "developing" (they've answered at least one of its questions). No row =
-- not started. Last 10 = their 10 most recent answers on the skill in this
-- class. Reads existing rows only; runs as the signed-in user (RLS applies).
create view public.student_skill_status
with (security_invoker = true) as
with answers as (
  select c.course_id, qr.student_id, qr.objective_id, qr.is_correct, qr.answered_at,
         row_number() over (partition by c.course_id, qr.student_id, qr.objective_id
                            order by qr.answered_at desc, qr.id desc) as recency
    from public.question_responses qr
    join public.assignments a on a.id = qr.assignment_id
    join public.classes c on c.id = a.class_id
), answered as (
  select x.course_id, x.student_id, x.objective_id,
         count(*)::int as answers,
         count(*) filter (where x.recency <= 10)::int as last10_answers,
         count(*) filter (where x.recency <= 10 and x.is_correct)::int as last10_correct,
         max(x.answered_at) as last_answered_at
    from answers x
   group by x.course_id, x.student_id, x.objective_id
), proficient as (
  select c.course_id, om.student_id, om.objective_id
    from public.objective_mastery om
    join public.assignments a on a.id = om.assignment_id
    join public.classes c on c.id = a.class_id
   where om.is_mastered
   group by c.course_id, om.student_id, om.objective_id
)
select coalesce(an.course_id, p.course_id) as course_id,
       coalesce(an.student_id, p.student_id) as student_id,
       coalesce(an.objective_id, p.objective_id) as objective_id,
       case when p.objective_id is not null then 'proficient' else 'developing' end as status,
       coalesce(an.answers, 0) as answers,
       coalesce(an.last10_answers, 0) as last10_answers,
       coalesce(an.last10_correct, 0) as last10_correct,
       an.last_answered_at
  from answered an
  full join proficient p
    on p.course_id = an.course_id and p.student_id = an.student_id and p.objective_id = an.objective_id;


-- -----------------------------------------------------------------------------
-- RLS and privileges
-- -----------------------------------------------------------------------------

alter table public.student_accommodations enable row level security;

-- Teachers read their own. Students don't read it yet (tests, phase 8).
create policy student_accommodations_select on public.student_accommodations
  for select to authenticated
  using (teacher_id = (select auth.uid()));

revoke all on public.student_accommodations from anon, authenticated, service_role;
grant select on public.student_accommodations to authenticated;

revoke all on public.student_skill_status from anon, authenticated, service_role;
grant select on public.student_skill_status to authenticated;

-- join_class, restore_student and the trigger function keep their grants
-- (create or replace).
revoke all on function
  public.set_extra_time(uuid, uuid, numeric),
  public.move_student_period(uuid, uuid, uuid)
from public, anon, authenticated, service_role;

grant execute on function
  public.set_extra_time(uuid, uuid, numeric),
  public.move_student_period(uuid, uuid, uuid)
to authenticated;
