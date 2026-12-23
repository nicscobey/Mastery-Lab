-- =============================================================================
-- Student view: one Test student for each period (docs/student-view-design.md)
--
-- 1. test_students marks the hidden accounts. Each is a real student account,
--    enrolled in one period, so the student pages and rules work unchanged.
-- 2. Left out by default: a restrictive row rule on every table with a
--    student_id hides a teacher's Test students from everything they read
--    (lists, counts, views), unless the request asks for them with the header
--    x-show-test-student. A page that forgets them can only leave them out.
-- 3. The functions that count students for themselves leave them out too.
-- 4. Opening student view: a new random password each time, for the period's
--    own teacher only. The account can't be changed or used for anything else.
-- 5. Reset: the only way student work is ever deleted, and only a Test
--    student's.
--
-- Safe to apply before the app: with no Test students, nothing changes.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. The table
-- -----------------------------------------------------------------------------

create table public.test_students (
  student_id  uuid primary key references public.profiles (id) on delete restrict,
  class_id    uuid not null unique references public.classes (id) on delete restrict,
  teacher_id  uuid not null references public.profiles (id) on delete restrict,
  created_at  timestamptz not null default now()
);
create index test_students_teacher_idx on public.test_students (teacher_id);
comment on table public.test_students is
  'The Test student of each period (student view). Never counted; their work can be cleared.';

alter table public.test_students enable row level security;
create policy test_students_select on public.test_students
  for select to authenticated
  using (teacher_id = (select auth.uid()) or student_id = (select auth.uid()));
revoke all on public.test_students from public, anon, authenticated, service_role;
grant select on public.test_students to authenticated;

create trigger test_students_append_only
  before update or delete on public.test_students
  for each row execute function private.tg_append_only();

create function private.is_test_student(p_student_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from public.test_students ts where ts.student_id = p_student_id);
$$;

-- -----------------------------------------------------------------------------
-- 2. Left out of what a teacher reads
-- -----------------------------------------------------------------------------

-- The signed-in teacher's Test students, or none when the request asks to see
-- them. A student (the Test student too) gets none, so they always see their
-- own work. Asked once per query, not once per row.
create function private.left_out_students()
returns uuid[]
language sql
stable
security definer
cost 5000
set search_path = ''
as $$
  select case
    when coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'x-show-test-student', '') = '1' then '{}'::uuid[]
    else coalesce((select array_agg(ts.student_id) from public.test_students ts where ts.teacher_id = (select auth.uid())), '{}'::uuid[])
  end;
$$;

-- Every table with a student_id. supabase/tests/test-student.test.mjs fails
-- when a later table is missing its rule.
do $$
declare
  t record;
begin
  for t in
    select c.relname
      from pg_catalog.pg_class c
      join pg_catalog.pg_attribute a on a.attrelid = c.oid and a.attname = 'student_id' and not a.attisdropped
     where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname <> 'test_students'
     order by c.relname
  loop
    execute format(
      'create policy leave_out_test_student on public.%I as restrictive for select to authenticated
         using (student_id is null or student_id <> all ((select private.left_out_students())::uuid[]))', t.relname);
  end loop;
end;
$$;

-- -----------------------------------------------------------------------------
-- 3. Left out of the functions that count for themselves
-- -----------------------------------------------------------------------------

create or replace function private.period_race_rows(p_course_id uuid, p_skills uuid[])
returns jsonb
language sql
stable
set search_path = ''
as $$
  with periods as (
    select c.id, c.section as label,
           (select count(*) from public.class_enrollments e where e.class_id = c.id and e.status = 'active'
               and not exists (select 1 from public.test_students ts where ts.student_id = e.student_id)) as n
      from public.classes c
     where c.course_id = p_course_id and c.archived_at is null
  ), shares as (
    select p.id, p.label,
           avg((select count(distinct om.objective_id)::numeric
                  from public.objective_mastery om
                  join public.assignments a on a.id = om.assignment_id
                  join public.classes c2 on c2.id = a.class_id
                 where c2.course_id = p_course_id and om.student_id = e.student_id and om.is_mastered
                   and om.objective_id = any (p_skills)) / cardinality(p_skills)) as share
      from periods p
      join public.class_enrollments e on e.class_id = p.id and e.status = 'active'
                                    and not exists (select 1 from public.test_students ts where ts.student_id = e.student_id)
     where p.n >= 5
     group by p.id, p.label
  )
  select case when count(*) >= 2 and cardinality(p_skills) > 0
              then jsonb_agg(jsonb_build_object('period_id', s.id, 'label', s.label,
                                                'pct', round(100 * s.share)::int)
                             order by s.label)
         end
    from shares s;
$$;

create or replace function public.class_star_activity(p_course_id uuid)
returns table (student_id uuid, practice_days int, stars int)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_zone text;
  v_day date;
begin
  perform private.require_course_teacher(p_course_id);
  v_zone := private.course_time_zone(p_course_id);
  v_day := private.star_school_day(p_course_id);
  return query
    with students as (
      select distinct e.student_id
        from public.class_enrollments e join public.classes c on c.id = e.class_id
       where c.course_id = p_course_id
         and not exists (select 1 from public.test_students ts where ts.student_id = e.student_id)
    ), days as (
      select qr.student_id, count(distinct (qr.answered_at at time zone v_zone)::date)::int as n
        from public.question_responses qr
        join public.assignments a on a.id = qr.assignment_id
        join public.classes c on c.id = a.class_id
       where c.course_id = p_course_id
         and qr.answered_at >= ((v_day - 6)::timestamp at time zone v_zone)
       group by qr.student_id
    ), st as (
      select se.student_id, sum(se.stars)::int as n
        from public.star_events se
       where se.course_id = p_course_id and se.school_day between v_day - 6 and v_day
       group by se.student_id
    )
    select s.student_id, coalesce(d.n, 0), coalesce(t.n, 0)
      from students s
      left join days d on d.student_id = s.student_id
      left join st t on t.student_id = s.student_id;
end;
$$;

create or replace function private.star_extra_credit_rows(p_course_id uuid, p_student_id uuid)
returns table (item_id uuid, student_id uuid, stars int, points numeric, due_at timestamptz)
language sql
stable
set search_path = ''
as $$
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
     group by cv.item_id, s.student_id
  )
  select i.id, s.student_id, coalesce(c.stars, 0),
         round(i.points * least(1, coalesce(c.stars, 0)::numeric / i.star_target), 1),
         d.due_at
    from items i
    cross join students s
    left join counted c on c.item_id = i.id and c.student_id = s.student_id
    left join dues d on d.item_id = i.id and d.student_id = s.student_id;
$$;

create or replace function private.test_period_closes_for_all(p_assignment_id uuid)
returns timestamptz
language plpgsql
stable
set search_path = ''
as $$
begin
  if exists (select 1 from public.assessment_attempts at
              where at.assignment_id = p_assignment_id and at.status = 'in_progress' and at.paused_at is not null
                and not at.practice and not exists (select 1 from public.test_students ts where ts.student_id = at.student_id)) then
    return 'infinity'::timestamptz;
  end if;
  return (select greatest(
           coalesce(aa.closes_at, 'infinity'::timestamptz),
           (select max(private.test_student_close_at(aa.id, e.student_id))
              from public.class_enrollments e
             where e.class_id = aa.class_id and e.status = 'active'
               and not exists (select 1 from public.test_students ts where ts.student_id = e.student_id)),
           (select max(at.deadline_at) from public.assessment_attempts at
             where at.assignment_id = aa.id and at.status = 'in_progress' and not at.practice
               and not exists (select 1 from public.test_students ts where ts.student_id = at.student_id)))
    from public.assessment_assignments aa
   where aa.id = p_assignment_id);
end;
$$;

create or replace function private.test_results_close(p_assignment_id uuid)
returns timestamptz
language plpgsql
stable
set search_path = ''
as $$
begin
  if exists (select 1 from public.assessment_attempts at
              where at.assignment_id = p_assignment_id and at.status = 'in_progress' and at.paused_at is not null
                and not at.practice
                and not exists (select 1 from public.test_students ts where ts.student_id = at.student_id)
                and not exists (select 1 from public.assessment_student_settings s
                                 where s.assignment_id = at.assignment_id and s.student_id = at.student_id
                                   and s.closes_at is not null)) then
    return 'infinity'::timestamptz;
  end if;
  return (select greatest(
           coalesce(aa.closes_at, 'infinity'::timestamptz),
           (select max(private.test_student_close_at(aa.id, e.student_id))
              from public.class_enrollments e
             where e.class_id = aa.class_id and e.status = 'active'
               and not exists (select 1 from public.test_students ts where ts.student_id = e.student_id)
               and not exists (select 1 from public.assessment_student_settings s
                                where s.assignment_id = aa.id and s.student_id = e.student_id and s.closes_at is not null)),
           (select max(at.deadline_at) from public.assessment_attempts at
             where at.assignment_id = aa.id and at.status = 'in_progress' and not at.practice
               and not exists (select 1 from public.test_students ts where ts.student_id = at.student_id)
               and not exists (select 1 from public.assessment_student_settings s
                                where s.assignment_id = at.assignment_id and s.student_id = at.student_id
                                  and s.closes_at is not null)))
    from public.assessment_assignments aa
   where aa.id = p_assignment_id);
end;
$$;

create or replace function public.get_assessment_live(p_assessment_id uuid, p_assignment_ids uuid[] default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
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
                                                                    or an.blank_answers is not null)),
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
           where aa.id = any (v_ids)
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
$$;

create or replace function public.finalize_assignment(p_assignment_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_class uuid;
  v_student uuid;
  v_outcome text;
  v_finalized int := 0;
  v_already int := 0;
  v_pending int := 0;
  v_ineligible int := 0;
  v_mismatches int := 0;
begin
  select a.class_id into v_class from public.assignments a where a.id = p_assignment_id and a.teacher_id = v_uid;
  if v_class is null then
    perform private.deny();
  end if;

  perform 1 from public.assignments a where a.id = p_assignment_id for no key update;              -- L3 x
  if not exists (select 1 from public.assignments a where a.id = p_assignment_id and a.mode = 'graded') then
    raise exception 'mastery_lab: formative assignments are never finalized' using errcode = '22023';
  end if;

  for v_student in                                                                                 -- L5, sorted
    select e.student_id from public.class_enrollments e
    where e.class_id = v_class
      and not exists (select 1 from public.assignment_results ar
                      where ar.assignment_id = p_assignment_id and ar.student_id = e.student_id)
    order by private.student_lock_key(p_assignment_id, e.student_id)
  loop
    perform private.lock_student(p_assignment_id, v_student);
    v_outcome := private.finalize_student_core(p_assignment_id, v_student, v_uid, 'teacher');
    continue when private.is_test_student(v_student);   -- graded too, but never counted
    case v_outcome
      when 'finalized' then
        v_finalized := v_finalized + 1;
        if exists (select 1 from public.assignment_results ar
                   where ar.assignment_id = p_assignment_id and ar.student_id = v_student
                     and ar.verification_mismatch) then
          v_mismatches := v_mismatches + 1;
        end if;
      when 'already_finalized' then v_already := v_already + 1;
      when 'pending' then v_pending := v_pending + 1;
      when 'ineligible' then v_ineligible := v_ineligible + 1;
    end case;
  end loop;

  return jsonb_build_object(
    'finalized', v_finalized,
    'already_finalized', v_already + (select count(*) from public.assignment_results ar
                                      where ar.assignment_id = p_assignment_id
                                        and not private.is_test_student(ar.student_id)) - v_finalized,
    'pending', v_pending,
    'ineligible', v_ineligible,
    'mismatches', v_mismatches);
end;
$$;

-- A Test student's grade never locks the practice for the class.
create or replace function private.tg_assignment_results_after_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  update public.assignments a
     set first_finalized_at = new.finalized_at
   where a.id = new.assignment_id and a.first_finalized_at is null
     and not private.is_test_student(new.student_id);
  return null;
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. The account: opened by its teacher, and good for nothing else
-- -----------------------------------------------------------------------------

-- Not another class, role, name, family or parent.
create function private.tg_refuse_test_student()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_new jsonb := to_jsonb(new);
begin
  if private.is_test_student((v_new ->> TG_ARGV[0])::uuid) then
    raise exception 'mastery_lab: the Test student can''t do that' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger class_enrollments_refuse_test_student
  before insert or update on public.class_enrollments
  for each row execute function private.tg_refuse_test_student('student_id');
create trigger profiles_refuse_test_student
  before update on public.profiles
  for each row execute function private.tg_refuse_test_student('id');
create trigger user_roles_refuse_test_student
  before insert on public.user_roles
  for each row execute function private.tg_refuse_test_student('user_id');
create trigger parent_family_codes_refuse_test_student
  before insert or update on public.parent_family_codes
  for each row execute function private.tg_refuse_test_student('student_id');
create trigger parent_links_refuse_test_student
  before insert or update on public.parent_links
  for each row execute function private.tg_refuse_test_student('student_id');
create trigger parent_links_refuse_test_parent
  before insert or update on public.parent_links
  for each row execute function private.tg_refuse_test_student('parent_id');

-- Its email address and password change only in open_test_student (which runs
-- as postgres), never through the sign-in service.
create function private.tg_test_student_sign_in_frozen()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user <> 'postgres' then
    raise exception 'mastery_lab: the Test student''s sign-in can''t be changed' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger test_student_sign_in_frozen
  before update of email, encrypted_password on auth.users
  for each row
  when (old.raw_app_meta_data ->> 'test_student' = 'true'
        and (new.email is distinct from old.email or new.encrypted_password is distinct from old.encrypted_password))
  execute function private.tg_test_student_sign_in_frozen();

-- The period's Test student, made on first use, with a new random password
-- for the server to sign in with once.
create function public.open_test_student(p_class_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid      uuid := private.require_role('teacher');
  v_class    public.classes;
  v_student  uuid;
  v_email    text;
  v_password text := encode(extensions.gen_random_bytes(32), 'hex');
  v_hash     text := extensions.crypt(v_password, extensions.gen_salt('bf', 10));
begin
  -- One at a time for a period (two tabs, two clicks).
  perform pg_advisory_xact_lock(hashtextextended('mastery_lab:test_student:' || p_class_id::text, 0));
  select * into v_class from public.classes c where c.id = p_class_id and c.teacher_id = v_uid;
  if v_class.id is null then
    perform private.deny();
  end if;
  if v_class.archived_at is not null then
    raise exception 'mastery_lab: that period is archived' using errcode = '23514';
  end if;

  select ts.student_id into v_student from public.test_students ts where ts.class_id = p_class_id;
  if v_student is null then
    v_student := gen_random_uuid();
    v_email := 'test-student-' || v_student::text || '@test-student.invalid';
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                            raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                            confirmation_token, recovery_token, email_change, email_change_token_new)
    values ('00000000-0000-0000-0000-000000000000', v_student, 'authenticated', 'authenticated', v_email, v_hash, now(),
            '{"provider": "email", "providers": ["email"], "test_student": true}'::jsonb, '{}'::jsonb, now(), now(),
            '', '', '', '');
    -- The sign-up trigger has made the profile and the student role.
    update public.profiles p set display_name = 'Test student', updated_at = now() where p.id = v_student;
    -- There since the period's first day.
    insert into public.class_enrollments (class_id, student_id, joined_at) values (p_class_id, v_student, v_class.created_at);
    insert into public.class_enrollment_events (class_id, student_id, event, actor_id, occurred_at)
    values (p_class_id, v_student, 'joined', v_student, v_class.created_at);
    insert into public.test_students (student_id, class_id, teacher_id) values (v_student, p_class_id, v_uid);
  else
    update auth.users u set encrypted_password = v_hash, updated_at = now() where u.id = v_student returning u.email into v_email;
  end if;
  return jsonb_build_object('student_id', v_student, 'email', v_email, 'password', v_password);
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. Reset
-- -----------------------------------------------------------------------------

-- Whether this row may be deleted now: a Test student's, inside
-- reset_test_students (which sets this transaction-local flag). Clients have
-- no delete privilege on any of these tables.
create function private.test_student_reset_row(p_row jsonb)
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(current_setting('mastery_lab.reset_test_student', true), '') = 'on'
     and (private.is_test_student((p_row ->> 'student_id')::uuid)
          or exists (select 1 from public.grade_overrides o
                      where p_row ? 'internal_reason' and o.id = (p_row ->> 'override_id')::bigint
                        and private.is_test_student(o.student_id)));
$$;

create or replace function private.tg_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if TG_OP = 'DELETE' and private.test_student_reset_row(to_jsonb(old)) then
    return old;
  end if;
  raise exception 'mastery_lab: %.% is append-only (% rejected)', TG_TABLE_SCHEMA, TG_TABLE_NAME, TG_OP
    using errcode = '55000';
end;
$$;

create or replace function private.tg_no_delete()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if TG_OP = 'DELETE' and private.test_student_reset_row(to_jsonb(old)) then
    return old;
  end if;
  raise exception 'mastery_lab: rows in %.% are never deleted', TG_TABLE_SCHEMA, TG_TABLE_NAME
    using errcode = '55000';
end;
$$;

create or replace function private.tg_assessment_answers_frozen()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if TG_OP = 'DELETE' and private.test_student_reset_row(to_jsonb(old)) then
    return old;
  end if;
  if TG_OP = 'DELETE' then
    raise exception 'mastery_lab: answers are never deleted' using errcode = '42501';
  end if;
  if not exists (select 1 from public.assessment_attempts at
                  where at.id = new.attempt_id and at.status = 'in_progress') then
    raise exception 'mastery_lab: this attempt has been submitted' using errcode = '23514';
  end if;
  if exists (select 1 from public.assessment_attempts at
              where at.id = new.attempt_id and at.paused_at is not null) then
    raise exception 'mastery_lab: your teacher has paused this test' using errcode = '23514';
  end if;
  if TG_OP = 'UPDATE' and (new.attempt_id, new.student_id, new.question_id)
                          is distinct from (old.attempt_id, old.student_id, old.question_id) then
    raise exception 'mastery_lab: that column can''t change' using errcode = '42501';
  end if;
  if exists (select 1
               from public.assessment_attempts at
               join public.assessment_assignments aa on aa.id = at.assignment_id
               join public.assessments t on t.id = aa.assessment_id
               join public.assessment_attempt_items i on i.attempt_id = at.id and i.question_id = new.question_id
              where at.id = new.attempt_id and t.one_at_a_time and not t.allow_back
                and i.position < at.furthest_position) then
    raise exception 'mastery_lab: you''ve moved past that question' using errcode = '23514';
  end if;
  return new;
end;
$$;

create or replace function private.tg_hand_in_pages_frozen()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if TG_OP = 'DELETE' and private.test_student_reset_row(to_jsonb(old)) then
    return old;
  end if;
  if old.version_id is not null then
    raise exception 'mastery_lab: handed-in pages can''t change' using errcode = '23514';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

-- What a Test student has done, for "This removes 2 assessments, …".
create function private.test_student_work(p_student_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'assessments', (select count(distinct x.assignment_id) from public.assessment_attempts x where x.student_id = p_student_id),
    'labs', (select count(distinct coalesce(x.assignment_id::text, x.lab_id)) from public.lab_attempts x where x.student_id = p_student_id),
    'practice_answers', (select count(*) from public.question_responses x where x.student_id = p_student_id),
    'videos', (select count(distinct x.assignment_id) from (
                 select vp.assignment_id from public.video_progress vp where vp.student_id = p_student_id
                 union all select va.assignment_id from public.video_answers va where va.student_id = p_student_id) x),
    'hand_ins', (select count(distinct x.assignment_id) from (
                   select p.assignment_id from public.hand_in_pages p where p.student_id = p_student_id
                   union all select v.assignment_id from public.hand_in_versions v where v.student_id = p_student_id) x));
$$;

-- A class's Test students (one a period, once opened) and what each has done.
create function public.test_students_of(p_course_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_course_teacher(p_course_id);
  return coalesce((
    select jsonb_agg(jsonb_build_object('class_id', ts.class_id, 'student_id', ts.student_id,
                                        'work', private.test_student_work(ts.student_id)) order by c.section, c.id)
      from public.test_students ts join public.classes c on c.id = ts.class_id
     where c.course_id = p_course_id), '[]'::jsonb);
end;
$$;

-- Clears everything the Test students of these periods have done, and
-- everything set for them (extensions, extra attempts, excused work). All of
-- it or none of it. Returns the photo files left for the server to remove:
-- Storage only lets files go through its own service.
create function public.reset_test_students(p_class_ids uuid[])
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid      uuid := private.require_role('teacher');
  v_students uuid[];
  v_table    regclass;
  v_left     regclass[];
  v_blocked  regclass[];
begin
  if p_class_ids is null or cardinality(p_class_ids) = 0
     or exists (select 1 from unnest(p_class_ids) x(id)
                 where not exists (select 1 from public.classes c where c.id = x.id and c.teacher_id = v_uid)) then
    perform private.deny();
  end if;
  select coalesce(array_agg(ts.student_id), '{}') into v_students
    from public.test_students ts where ts.class_id = any (p_class_ids) and ts.teacher_id = v_uid;

  perform set_config('mastery_lab.reset_test_student', 'on', true);
  delete from public.grade_override_internal_notes n
   using public.grade_overrides o where o.id = n.override_id and o.student_id = any (v_students);
  delete from public.user_tutorials x where x.user_id = any (v_students);
  delete from public.enrollment_code_attempts x where x.user_id = any (v_students);

  -- Progress points at its best answer, and answers lead back to progress.
  update public.assignment_progress x
     set best_pct_before_due = null, best_response_id = null, best_response_seq = null, best_achieved_at = null
   where x.student_id = any (v_students) and x.best_response_id is not null;

  -- Every table with a student_id, whichever order their references need:
  -- a table something still points at waits for the next round.
  select array_agg(c.oid::regclass order by c.relname) into v_left
    from pg_catalog.pg_class c
    join pg_catalog.pg_attribute a on a.attrelid = c.oid and a.attname = 'student_id' and not a.attisdropped
   where c.relnamespace in ('public'::regnamespace, 'private'::regnamespace) and c.relkind = 'r'
     and c.relname not in ('test_students', 'class_enrollments', 'class_enrollment_events');
  while cardinality(v_left) > 0 loop
    v_blocked := '{}';
    foreach v_table in array v_left loop
      begin
        execute format('delete from %s where student_id = any ($1)', v_table) using v_students;
      exception when foreign_key_violation or restrict_violation then
        v_blocked := v_blocked || v_table;
      end;
    end loop;
    if cardinality(v_blocked) = cardinality(v_left) then
      raise exception 'mastery_lab: the Test student''s work could not be cleared' using errcode = '55000';
    end if;
    v_left := v_blocked;
  end loop;
  perform set_config('mastery_lab.reset_test_student', '', true);

  return jsonb_build_object('students', cardinality(v_students), 'files', coalesce((
    select jsonb_agg(o.name) from storage.objects o
     where o.bucket_id = 'hand-ins' and split_part(o.name, '/', 1) = any (select x::text from unnest(v_students) x)), '[]'::jsonb));
end;
$$;

-- The periods to reset so an item can be edited: where the Test student has
-- started it, when no real student has. Empty when a real student has.
create function public.only_test_student_started(p_kind text, p_item_id uuid)
returns uuid[]
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_out uuid[];
begin
  with started as (
    select a.class_id, x.student_id from public.practice_attempts x join public.assignments a on a.id = x.assignment_id
     where p_kind = 'practice' and a.review_id = p_item_id and a.teacher_id = v_uid
    union select a.class_id, x.student_id from public.assignment_progress x join public.assignments a on a.id = x.assignment_id
     where p_kind = 'practice' and a.review_id = p_item_id and a.teacher_id = v_uid
    union select a.class_id, x.student_id from public.assessment_attempts x join public.assessment_assignments a on a.id = x.assignment_id
     where p_kind = 'test' and a.assessment_id = p_item_id and a.teacher_id = v_uid
    union select a.class_id, x.student_id from public.video_answers x join public.video_assignments a on a.id = x.assignment_id
     where p_kind = 'video' and a.video_id = p_item_id and a.teacher_id = v_uid
    union select a.class_id, x.student_id from public.video_progress x join public.video_assignments a on a.id = x.assignment_id
     where p_kind = 'video' and a.video_id = p_item_id and a.teacher_id = v_uid
    union select a.class_id, x.student_id from public.lab_attempts x join public.lab_assignments a on a.id = x.assignment_id
     where p_kind = 'lab' and a.activity_id = p_item_id and a.teacher_id = v_uid
    union select a.class_id, x.student_id from public.hand_in_versions x join public.hand_in_assignments a on a.id = x.assignment_id
     where p_kind = 'handin' and a.hand_in_id = p_item_id and a.teacher_id = v_uid
    union select a.class_id, x.student_id from public.hand_in_pages x join public.hand_in_assignments a on a.id = x.assignment_id
     where p_kind = 'handin' and a.hand_in_id = p_item_id and a.teacher_id = v_uid
  )
  select case when bool_and(private.is_test_student(s.student_id)) then array_agg(distinct s.class_id) end into v_out from started s;
  return coalesce(v_out, '{}');
end;
$$;

-- The Test student's photos can be removed by its teacher, handed in or not.
create or replace function private.can_remove_hand_in_file(p_name text)
returns boolean
language sql
stable
security definer
cost 5000
set search_path = ''
as $$
  select ((select auth.uid()) is not null
     and split_part(p_name, '/', 1) = (select auth.uid())::text
     and split_part(p_name, '/', 3) = 'draft'
     and not exists (select 1 from public.hand_in_pages p where p.path = p_name or p.thumb_path = p_name))
    or exists (select 1 from public.test_students ts
                where ts.teacher_id = (select auth.uid()) and ts.student_id::text = split_part(p_name, '/', 1));
$$;

create or replace function private.can_read_hand_in(p_name text)
returns boolean
language sql
stable
security definer
cost 5000
set search_path = ''
as $$
  select (select auth.uid()) is not null and (
    split_part(p_name, '/', 1) = (select auth.uid())::text
    or exists (select 1 from public.test_students ts
                where ts.teacher_id = (select auth.uid()) and ts.student_id::text = split_part(p_name, '/', 1))
    or exists (select 1 from public.hand_in_assignments ha
                where ha.id = private.hand_in_path_assignment(p_name) and ha.teacher_id = (select auth.uid())));
$$;

-- -----------------------------------------------------------------------------
-- Semesters and letter grades: its ungraded work never holds up "My grades are
-- ready", it has no saved semester grade, and the admin's counts leave it out.
-- -----------------------------------------------------------------------------

create or replace function private.term_left(p_course_id uuid, p_terms public.term_dates, p_term integer)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with items as (
    select it.item_id, it.activity_id, e.student_id
      from private.item_terms(p_course_id, p_terms) it
      join public.classes c on c.id = it.class_id and c.archived_at is null
      join public.class_enrollments e on e.class_id = it.class_id and e.status = 'active'
       and not private.is_test_student(e.student_id)
     where p_term in (it.term, it.part)
       and not exists (select 1 from public.excused_work ew where ew.activity_id = it.activity_id and ew.student_id = e.student_id)
  ), hand_ins as (
    select distinct on (v.assignment_id, v.student_id) v.id, g.total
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
    'to_grade', (select count(*) from hand_ins h where h.total is null),
    'unshared', (select count(*) from hand_ins h where h.total is not null and not private.hand_in_released(h.id))
              + (select count(*) from tests t where not private.results_released(t.id)));
$$;

create or replace function private.check_semester_grade(p_course_id uuid, p_grade jsonb)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if jsonb_typeof(p_grade) is distinct from 'object'
     or jsonb_typeof(p_grade -> 'percent') not in ('number', 'null')
     or jsonb_typeof(p_grade -> 'letter') not in ('string', 'null')
     or jsonb_typeof(p_grade -> 'detail') is distinct from 'object'
     or jsonb_typeof(p_grade -> 'hidden') is distinct from 'array'
     or pg_column_size(p_grade) > 65536
     or not exists (select 1 from public.class_enrollments e join public.classes c on c.id = e.class_id
                     where c.course_id = p_course_id and e.student_id = (p_grade ->> 'student_id')::uuid
                       and not private.is_test_student(e.student_id)) then
    perform private.deny();
  end if;
end;
$$;

create or replace function public.admin_grading()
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
               where c.course_id = co.id and c.archived_at is null and e.status = 'active'
                 and not private.is_test_student(e.student_id)) as students,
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

-- -----------------------------------------------------------------------------
-- 6. Privileges ("create or replace" keeps the rest as they were)
-- -----------------------------------------------------------------------------

revoke all on function private.is_test_student(uuid) from public, anon, authenticated, service_role;
revoke all on function private.left_out_students() from public, anon, authenticated, service_role;
grant execute on function private.left_out_students() to authenticated;
revoke all on function private.tg_refuse_test_student() from public, anon, authenticated, service_role;
revoke all on function private.tg_test_student_sign_in_frozen() from public, anon, authenticated, service_role;
revoke all on function private.test_student_reset_row(jsonb) from public, anon, authenticated, service_role;
revoke all on function private.test_student_work(uuid) from public, anon, authenticated, service_role;
revoke all on function public.open_test_student(uuid) from public, anon, authenticated, service_role;
grant execute on function public.open_test_student(uuid) to authenticated;
revoke all on function public.test_students_of(uuid) from public, anon, authenticated, service_role;
grant execute on function public.test_students_of(uuid) to authenticated;
revoke all on function public.reset_test_students(uuid[]) from public, anon, authenticated, service_role;
grant execute on function public.reset_test_students(uuid[]) to authenticated;
revoke all on function public.only_test_student_started(text, uuid) from public, anon, authenticated, service_role;
grant execute on function public.only_test_student_started(text, uuid) to authenticated;
