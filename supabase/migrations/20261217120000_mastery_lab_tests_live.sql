-- =============================================================================
-- Navigation redesign, phase 8b: the live view of a test
-- (docs/redesign-phase-8-plan.md §8b; docs/assessments-design.md decisions
-- 11, 12, 15).
--
-- What this migration does:
--   1. Seen recently: assessment_attempts.last_seen_at, set by every save,
--      every event the student's page writes, and a new heartbeat
--      (assessment_heartbeat, every 20 seconds while the page is open).
--   2. Lost connection: event kind 'connection_lost', written by the
--      teacher's live view (record_connection_lost) after 45 seconds of
--      silence, once per silence.
--   3. Broadcast: after each event, and on each heartbeat, realtime.send()
--      to the private topic 'assessment:<period test id>'. The payload has
--      ids, the kind, the reason and the server time: never a name or an
--      answer.
--   4. Who may listen: one SELECT policy on realtime.messages, the period's
--      teacher only (private.can_watch_assessment). No INSERT policy, so
--      nobody can send from a browser.
--   5. get_assessment_live: the live view's full state (first load, the
--      20-second refresh, and after a reconnect).
--   6. Excused exits, decided by the database (never by the page): a "left"
--      is excused when it was a full-screen exit while a reference sheet was
--      open (a reference_opened with no reference_closed or returned after
--      it) and the student came back within 5 seconds. The decision is
--      stored on the "returned" event (excuses_event_id); the page's own
--      "excused" flag is dropped. New event kind 'reference_closed'.
--      Departures (test_gradebook_cells, the live view, the broadcast) leave
--      excused exits out; timelines still show them.
--   7. my_tests gains question_count (a random block counts as N), for the
--      start page ("12 questions · 45 minutes").
--
-- Nothing the live app reads changes shape: views only gain columns at the
-- end; the old RPCs keep their signatures.
--
-- Deploy order: this migration, then turn off "Allow public access" in the
-- Realtime settings, then the app (the first code that joins a channel).
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. Seen recently
-- -----------------------------------------------------------------------------

alter table public.assessment_attempts add column last_seen_at timestamptz;
update public.assessment_attempts set last_seen_at = coalesce(submitted_at, started_at);
alter table public.assessment_attempts alter column last_seen_at set default now();

-- 'connection_lost' joins the event kinds.
alter table public.assessment_events drop constraint assessment_events_kind_check;
alter table public.assessment_events add constraint assessment_events_kind_check check (kind in (
  'started', 'resumed', 'answered', 'left', 'returned', 'reference_opened', 'copy_blocked',
  'page_modified', 'fullscreen_unavailable', 'submitted', 'connection_lost', 'reference_closed'));

-- Set by the database on a "returned" event: the "left" it excuses.
alter table public.assessment_events
  add column excuses_event_id bigint references public.assessment_events (id) on delete restrict;
create unique index assessment_events_excuses_idx on public.assessment_events (excuses_event_id)
  where excuses_event_id is not null;

-- Could this "left" be excused? A full-screen exit while a reference sheet
-- was open: a reference_opened before it with no reference_closed or
-- returned in between.
create function private.assessment_left_excusable(p_left_id bigint)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1 from public.assessment_events l
      join public.assessment_events r
        on r.attempt_id = l.attempt_id and r.kind = 'reference_opened' and r.id < l.id
     where l.id = p_left_id and l.kind = 'left' and l.detail->>'reason' = 'fullscreen_exit'
       and not exists (select 1 from public.assessment_events x
                        where x.attempt_id = l.attempt_id and x.kind in ('reference_closed', 'returned')
                          and x.id > r.id and x.id < l.id));
$$;

-- Before each event: only a "returned" may excuse, and only the attempt's
-- latest "left", when that left was excusable, nothing returned since, and
-- it's within 5 seconds (server times). Whatever the caller set is replaced.
create function private.tg_assessment_events_excuse()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_left public.assessment_events;
begin
  new.excuses_event_id := null;
  if new.kind = 'returned' then
    select * into v_left from public.assessment_events l
     where l.attempt_id = new.attempt_id and l.kind in ('left', 'returned') and l.id < new.id
     order by l.id desc limit 1;
    if v_left.kind = 'left'
       and new.occurred_at - v_left.occurred_at <= interval '5 seconds'
       and private.assessment_left_excusable(v_left.id) then
      new.excuses_event_id := v_left.id;
    end if;
  end if;
  return new;
end;
$$;

create trigger assessment_events_excuse
  before insert on public.assessment_events
  for each row execute function private.tg_assessment_events_excuse();

-- As in 20261216120000, plus 'reference_closed', and the page's "excused"
-- flag dropped from the detail (the database decides).
create or replace function public.record_assessment_event(
  p_attempt_id uuid,
  p_kind text,
  p_client_at timestamptz,
  p_detail jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $f$
declare
  v_uid uuid := private.require_role('student');
  v_at  public.assessment_attempts;
begin
  select * into v_at from public.assessment_attempts at
   where at.id = p_attempt_id and at.student_id = v_uid;
  if v_at.id is null then
    perform private.deny();
  end if;
  if p_kind is null or p_kind not in ('left', 'returned', 'reference_opened', 'reference_closed', 'copy_blocked',
                                      'page_modified', 'fullscreen_unavailable') then
    raise exception 'mastery_lab: unknown event' using errcode = '22023';
  end if;
  if octet_length(coalesce(p_detail, '{}'::jsonb)::text) > 2048 then
    raise exception 'mastery_lab: event detail is too large (at most 2 KB)' using errcode = '22023';
  end if;
  if v_at.status <> 'in_progress' or now() > v_at.deadline_at + interval '10 seconds' then
    return;
  end if;
  if (select count(*) from public.assessment_events ev
       where ev.attempt_id = v_at.id and ev.kind not in ('started', 'resumed', 'answered', 'submitted')) >= 500 then
    return;
  end if;
  insert into public.assessment_events (attempt_id, assignment_id, student_id, kind, client_at, detail)
  values (v_at.id, v_at.assignment_id, v_uid, p_kind, p_client_at, coalesce(p_detail, '{}'::jsonb) - 'excused');
end;
$f$;

-- The topic a period's live view listens on.
create function private.assessment_topic(p_assignment_id uuid)
returns text
language sql
immutable
set search_path = ''
as $$
  select 'assessment:' || p_assignment_id::text;
$$;

-- Sends one live message. A failure to send never fails the save or event
-- that caused it: the live view's 20-second refresh catches up.
create function private.send_assessment_live(p_assignment_id uuid, p_payload jsonb)
returns void
language plpgsql
set search_path = ''
as $$
begin
  perform realtime.send(p_payload || jsonb_build_object('server_at', now()), 'live',
                        private.assessment_topic(p_assignment_id), true);
exception when others then
  raise warning 'mastery_lab: live message not sent: %', sqlerrm;
end;
$$;

-- After an event: mark the student seen (unless the teacher's view wrote it)
-- and tell the live view.
create function private.tg_assessment_events_live()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.kind <> 'connection_lost' then
    update public.assessment_attempts at set last_seen_at = greatest(at.last_seen_at, new.occurred_at)
     where at.id = new.attempt_id;
  end if;
  perform private.send_assessment_live(new.assignment_id, jsonb_build_object(
    'event_id', new.id,
    'attempt_id', new.attempt_id,
    'student_id', new.student_id,
    'kind', new.kind,
    'reason', new.detail->>'reason',
    -- A left the live view should hold for 5 seconds before alerting (it may
    -- yet be excused), and on a returned, the left it excused.
    'may_be_excused', new.kind = 'left' and private.assessment_left_excusable(new.id),
    'excuses_event_id', new.excuses_event_id,
    'by', new.detail->>'by',
    'at', new.occurred_at));
  return null;
end;
$$;

create trigger assessment_events_broadcast
  after insert on public.assessment_events
  for each row execute function private.tg_assessment_events_live();

-- A save (an answer or a flag) is a sign of life too.
create function private.tg_assessment_answers_seen()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  update public.assessment_attempts at set last_seen_at = now() where at.id = new.attempt_id;
  return null;
end;
$$;

create trigger assessment_answers_seen
  after insert or update on public.assessment_answers
  for each row execute function private.tg_assessment_answers_seen();

-- The student's page, every 20 seconds while nothing else is saved. Returns
-- the clock and status so the page can correct its timer.
create function public.assessment_heartbeat(p_attempt_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
  v_at  public.assessment_attempts;
begin
  select * into v_at from public.assessment_attempts at
   where at.id = p_attempt_id and at.student_id = v_uid;
  if v_at.id is null then
    perform private.deny();
  end if;
  if v_at.status = 'in_progress' and now() <= v_at.deadline_at + interval '10 seconds' then
    update public.assessment_attempts at set last_seen_at = now() where at.id = v_at.id;
    perform private.send_assessment_live(v_at.assignment_id, jsonb_build_object(
      'attempt_id', v_at.id, 'student_id', v_uid, 'kind', 'seen', 'at', now()));
  end if;
  return jsonb_build_object('status', v_at.status, 'server_now', now(), 'deadline_at', v_at.deadline_at);
end;
$$;


-- -----------------------------------------------------------------------------
-- 2. Lost connection
-- -----------------------------------------------------------------------------

-- The teacher's live view, after 45 seconds without a sign of life from a
-- student whose test is in progress. Written once per silence: a second
-- call before the student is seen again does nothing. Returns whether it
-- wrote one.
create function public.record_connection_lost(p_attempt_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_at  public.assessment_attempts;
begin
  select * into v_at from public.assessment_attempts at
   where at.id = p_attempt_id and at.teacher_id = v_uid
   for no key update;
  if v_at.id is null then
    perform private.deny();
  end if;
  if v_at.status <> 'in_progress'
     or now() > v_at.deadline_at + interval '10 seconds'
     or now() - coalesce(v_at.last_seen_at, v_at.started_at) < interval '40 seconds'
     or exists (select 1 from public.assessment_events ev
                 where ev.attempt_id = v_at.id and ev.kind = 'connection_lost'
                   and ev.occurred_at >= coalesce(v_at.last_seen_at, v_at.started_at)) then
    return false;
  end if;
  insert into public.assessment_events (attempt_id, assignment_id, student_id, kind, detail)
  values (v_at.id, v_at.assignment_id, v_at.student_id, 'connection_lost',
          jsonb_build_object('last_seen_at', coalesce(v_at.last_seen_at, v_at.started_at)));
  return true;
end;
$$;


-- -----------------------------------------------------------------------------
-- 3. Who may listen
-- -----------------------------------------------------------------------------

-- True only for the teacher of the period in 'assessment:<period test id>'.
-- Anything else (another teacher, a student, an admin, a malformed topic)
-- is false.
create function private.can_watch_assessment(p_topic text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if p_topic is null
     or p_topic !~ '^assessment:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  v_id := substr(p_topic, 12)::uuid;
  return private.user_has_role((select auth.uid()), 'teacher')
     and exists (select 1 from public.assessment_assignments aa
                  where aa.id = v_id and aa.teacher_id = (select auth.uid()));
end;
$$;

create policy mastery_lab_assessment_live_select on realtime.messages
  for select to authenticated
  using (realtime.messages.extension = 'broadcast' and private.can_watch_assessment((select realtime.topic())));


-- -----------------------------------------------------------------------------
-- 4. The live view's state
-- -----------------------------------------------------------------------------

-- Everything the live view shows for a test in the given periods (by period
-- test id; null = every period of the test that isn't archived): each
-- active student with their attempt, time, answered count, departures and
-- whether they're away or lost; and the latest events. Closes expired
-- attempts first, so nobody shows "in progress" past their time.
create function public.get_assessment_live(p_assessment_id uuid, p_assignment_ids uuid[] default null)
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
                   'assignment_id', aa.id,
                   'class_id', aa.class_id,
                   'attempt_id', at.id,
                   'status', coalesce(at.status, 'not_started'),
                   'started_at', at.started_at,
                   'deadline_at', at.deadline_at,
                   'submitted_at', at.submitted_at,
                   'last_seen_at', at.last_seen_at,
                   'extra_minutes', private.test_extra_minutes(v_test.time_limit_minutes,
                                      coalesce(at.time_multiplier, sa.time_multiplier)),
                   'answered', (select count(*) from public.assessment_answers an
                                 where an.attempt_id = at.id and an.choice_id is not null),
                   'questions', (select count(*) from public.assessment_attempt_items i where i.attempt_id = at.id),
                   'departures', (select count(*) from public.assessment_events ev
                                   where ev.attempt_id = at.id and ev.kind = 'left'
                                     and not exists (select 1 from public.assessment_events x where x.excuses_event_id = ev.id)),
                   'away', aw.away,
                   'lost_at', lost.occurred_at) as s
            from public.assessment_assignments aa
            join public.class_enrollments e on e.class_id = aa.class_id and e.status = 'active'
            join public.profiles p on p.id = e.student_id
            join public.classes c on c.id = aa.class_id
            left join public.student_accommodations sa on sa.course_id = c.course_id and sa.student_id = e.student_id
            left join lateral (
              select a2.* from public.assessment_attempts a2
               where a2.assignment_id = aa.id and a2.student_id = e.student_id
               order by a2.attempt_number desc limit 1
            ) at on true
            -- Away: their latest counted departure has no return after it.
            left join lateral (
              select jsonb_build_object('since', l.occurred_at, 'reason', l.detail->>'reason') as away
                from public.assessment_events l
               where l.attempt_id = at.id and at.status = 'in_progress' and l.kind = 'left'
                 and not exists (select 1 from public.assessment_events x where x.excuses_event_id = l.id)
                 and not exists (select 1 from public.assessment_events r
                                  where r.attempt_id = l.attempt_id and r.kind = 'returned' and r.id > l.id)
               order by l.id desc limit 1
            ) aw on true
            -- Lost: a connection_lost with no sign of life since.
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
                                          'by', ev.detail->>'by', 'at', ev.occurred_at) order by ev.id desc)
        from (select * from public.assessment_events ev
               where ev.assignment_id = any (v_ids)
                 and ev.kind in ('started', 'resumed', 'left', 'returned', 'connection_lost', 'submitted', 'reference_opened',
                                 'copy_blocked', 'page_modified', 'fullscreen_unavailable')
               order by ev.id desc limit 200) ev), '[]'::jsonb)
  );
end;
$$;


-- -----------------------------------------------------------------------------
-- 5. The same departures everywhere
-- -----------------------------------------------------------------------------

-- As in 20261216120000, except departures leave out excused exits.
create or replace view public.test_gradebook_cells
with (security_invoker = true) as
with cells as (
  select
    aa.id as assessment_assignment_id,
    aa.teacher_id,
    c.course_id,
    aa.class_id,
    act.id as activity_id,
    aa.assessment_id,
    act.unit_id,
    act.position as activity_position,
    aa.graded,
    aa.opens_at,
    aa.closes_at,
    (aa.archived_at is null and t.archived_at is null and c.archived_at is null) as live,
    ce.student_id,
    ce.status as enrollment_status,
    aa.closes_at + make_interval(mins => private.test_extra_minutes(t.time_limit_minutes, sa.time_multiplier))
      as effective_close_at
  from public.assessment_assignments aa
  join public.assessments t on t.id = aa.assessment_id
  join public.activities act on act.assessment_id = aa.assessment_id
  join public.classes c on c.id = aa.class_id
  join public.courses co on co.id = c.course_id
  join public.class_enrollments ce on ce.class_id = aa.class_id
  left join public.student_accommodations sa on sa.course_id = c.course_id and sa.student_id = ce.student_id
  where co.school_year = private.current_school_year()
    and aa.teacher_id = (select auth.uid())
), worked as (
  select cells.*,
         att.attempt_id, att.attempt_status, att.started_at, att.submitted_at, att.deadline_at,
         sc.points_earned, sc.points_possible, sc.score_percent,
         (select count(*)::int from public.assessment_events ev
           where ev.attempt_id = att.attempt_id and ev.kind = 'left'
             and not exists (select 1 from public.assessment_events x where x.excuses_event_id = ev.id)) as departures
  from cells
  left join lateral (
    select at.id as attempt_id, at.status as attempt_status, at.started_at, at.submitted_at, at.deadline_at
      from public.assessment_attempts at
     where at.assignment_id = cells.assessment_assignment_id and at.student_id = cells.student_id
     order by at.attempt_number desc
     limit 1
  ) att on true
  left join public.assessment_attempt_scores sc on sc.attempt_id = att.attempt_id
  where exists (
    select 1 from public.class_enrollment_events ev
    where ev.class_id = cells.class_id and ev.student_id = cells.student_id
      and ev.event in ('joined', 'restored')
      and ev.occurred_at <= cells.effective_close_at
      and coalesce((select rm.occurred_at from public.class_enrollment_events rm
                    where rm.class_id = ev.class_id and rm.student_id = ev.student_id
                      and rm.event = 'removed' and rm.id > ev.id
                    order by rm.id limit 1), 'infinity'::timestamptz) >= cells.opens_at)
)
select
  assessment_assignment_id, teacher_id, course_id, class_id, activity_id, assessment_id, unit_id, activity_position,
  graded, opens_at, closes_at, effective_close_at, live, student_id, enrollment_status,
  attempt_id, attempt_status, started_at, submitted_at, deadline_at,
  points_earned, points_possible, score_percent, coalesce(departures, 0) as departures,
  (now() >= effective_close_at) as past_close,
  case
    when attempt_status in ('submitted', 'submitted_by_timer') then 'submitted'
    when graded and now() >= effective_close_at and attempt_status is null then 'missing'
    when attempt_status = 'in_progress' then 'in_progress'
    else 'not_started'
  end as status,
  case when graded and now() >= effective_close_at and coalesce(attempt_status, '') <> 'in_progress'
       then coalesce(score_percent, 0) end as grade_pct
from worked;


-- -----------------------------------------------------------------------------
-- 6. The question count on the start page
-- -----------------------------------------------------------------------------

-- How many questions each student gets (a random block counts as its N).
-- assessment_items is the teacher's to read; this gives a student the count
-- only, for a test they can read.
create function private.test_question_count(p_assessment_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(case when i.kind = 'random' then i.draw_count else 1 end), 0)::int
    from public.assessment_items i
   where i.assessment_id = p_assessment_id
     and (private.can_read_test(p_assessment_id) or i.teacher_id = (select auth.uid()));
$$;

-- As in 20261216120000, plus question_count at the end.
create or replace view public.my_tests
with (security_invoker = true) as
with mine as (
  select
    aa.id as assessment_assignment_id,
    aa.class_id,
    c.course_id,
    act.id as activity_id,
    act.unit_id,
    act.position as activity_position,
    aa.assessment_id,
    t.title,
    t.kind,
    t.time_limit_minutes,
    t.time_limit_minutes + private.test_extra_minutes(t.time_limit_minutes, private.my_time_multiplier(c.course_id))
      as my_time_limit_minutes,
    aa.graded,
    aa.opens_at,
    aa.closes_at,
    aa.closes_at + make_interval(mins => private.test_extra_minutes(t.time_limit_minutes, private.my_time_multiplier(c.course_id)))
      as my_close_at,
    aa.reference_sheet_ids,
    aa.results_release
  from public.assessment_assignments aa
  join public.assessments t on t.id = aa.assessment_id
  join public.activities act on act.assessment_id = aa.assessment_id
  join public.classes c on c.id = aa.class_id
  join public.class_enrollments ce
    on ce.class_id = aa.class_id and ce.student_id = (select auth.uid()) and ce.status = 'active'
  where aa.archived_at is null and t.archived_at is null and c.archived_at is null
)
select mine.*,
       att.attempt_id, att.submitted_at,
       case
         when att.status = 'in_progress' then 'in_progress'
         when att.status is not null then 'submitted'
         when now() < mine.opens_at then 'upcoming'
         when now() < mine.my_close_at then 'open'
         else 'closed'
       end as status,
       coalesce(private.results_released(att.attempt_id), false) as released,
       case when private.results_released(att.attempt_id) then sc.points_earned end as points_earned,
       case when private.results_released(att.attempt_id) then sc.points_possible end as points_possible,
       case when private.results_released(att.attempt_id) then sc.score_percent end as score_percent,
       private.test_question_count(mine.assessment_id) as question_count
from mine
left join lateral (
  select at.id as attempt_id, at.status, at.submitted_at
    from public.assessment_attempts at
   where at.assignment_id = mine.assessment_assignment_id and at.student_id = (select auth.uid())
   order by at.attempt_number desc
   limit 1
) att on true
left join public.assessment_attempt_scores sc on sc.attempt_id = att.attempt_id;


-- -----------------------------------------------------------------------------
-- 7. Privileges
-- -----------------------------------------------------------------------------

revoke all on function
  private.assessment_left_excusable(bigint),
  private.tg_assessment_events_excuse(),
  private.assessment_topic(uuid),
  private.send_assessment_live(uuid, jsonb),
  private.tg_assessment_events_live(),
  private.tg_assessment_answers_seen(),
  private.can_watch_assessment(text),
  private.test_question_count(uuid),
  public.assessment_heartbeat(uuid),
  public.record_connection_lost(uuid),
  public.get_assessment_live(uuid, uuid[])
from public, anon, authenticated, service_role;

-- RLS helper (the realtime.messages policy) and view helper (my_tests).
grant execute on function
  private.can_watch_assessment(text),
  private.test_question_count(uuid)
to authenticated;

grant execute on function
  public.assessment_heartbeat(uuid),
  public.record_connection_lost(uuid),
  public.get_assessment_live(uuid, uuid[])
to authenticated;

revoke all on public.test_gradebook_cells, public.my_tests from anon, authenticated, service_role;
grant select on public.test_gradebook_cells, public.my_tests to authenticated;
