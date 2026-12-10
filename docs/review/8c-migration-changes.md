# 8c migration: changes since commit e0c1144

For review. Branch `phase-8c`, file
`supabase/migrations/20261218120000_mastery_lab_tests_controls.sql`. The 8c
migration isn't on the hosted database yet, so it was amended in place.
These changes are **applied to the local database only** (no reset).

## What changed

A test's close time in a period is now optional (new section 12, "A test
without a close time").

- **No close time.** `assessment_assignments.closes_at` may be null. The
  test stays open until the teacher clicks **Close now**
  (`public.close_test_period_now`, new RPC), on the period row or in the
  live view.
- **Inside the database, no close means "never".**
  `private.test_student_close_at` returns `'infinity'`, so every existing
  "has it closed?" check stays the same. Until it closes:
  - nobody is Missing;
  - results "after it closes", show answers and held questions wait;
  - a graded test's score isn't in Grades yet (`grade_pct`).
- **The views give null.** `test_gradebook_cells.effective_close_at` and
  `my_tests.my_close_at` show null, not `infinity`.
- **Close now** sets the close to now: once the test has opened, while it's
  still open, with or without a close time before. It's audited as a
  `closes_at` change with `closed_now: true`. Attempts in progress end at
  each student's close (`private.end_attempts_at_close`):
  - without extra time: submitted by the timer at once, logged with
    reason `closed`;
  - with extra time: shortened to their extra minutes after the close;
  - paused: they stay paused, as with a scheduled close;
  - in a window of the student's own: not affected.
- **The deadline guard** (`private.tg_assessment_attempts_update`) still
  refuses an earlier deadline, except one moved to exactly the student's
  close.
- **`update_test_period`.** Once the test has opened, the close time still
  only moves later, and "no close time" counts as the latest. Setting a
  close time where there was none needs a time in the future, and attempts
  in progress end at it.
- **`check_test_period_settings`** no longer requires a close time.
- **Privileges.** `close_test_period_now` is executable by signed-in users,
  so the catalog has 114 RPCs. `end_attempts_at_close` isn't.

The reload change (`e0c1144`) is unchanged here and already applied locally.

## Exact SQL applied to the local database

Run as the owner in one transaction (via
`/private/tmp/claude-502/s/673731204950/scratchpad/apply-sql.mjs`). Each
block is copied from the migration as it now stands.

```sql
alter table public.assessment_assignments alter column closes_at drop not null;

create or replace function private.test_student_close_at(p_assignment_id uuid, p_student_id uuid)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select coalesce(s.closes_at, aa.closes_at, 'infinity'::timestamptz)
         + make_interval(mins => private.test_extra_minutes(t.time_limit_minutes,
                                   private.test_student_multiplier(aa.id, p_student_id)))
    from public.assessment_assignments aa
    join public.assessments t on t.id = aa.assessment_id
    left join public.assessment_student_settings s on s.assignment_id = aa.id and s.student_id = p_student_id
   where aa.id = p_assignment_id;
$$;


create or replace function private.test_period_closes_for_all(p_assignment_id uuid)
returns timestamptz
language plpgsql
stable
set search_path = ''
as $$
begin
  if exists (select 1 from public.assessment_attempts at
              where at.assignment_id = p_assignment_id and at.status = 'in_progress' and at.paused_at is not null) then
    return 'infinity'::timestamptz;
  end if;
  return (select greatest(
           coalesce(aa.closes_at, 'infinity'::timestamptz),
           (select max(private.test_student_close_at(aa.id, e.student_id))
              from public.class_enrollments e
             where e.class_id = aa.class_id and e.status = 'active'),
           (select max(at.deadline_at) from public.assessment_attempts at
             where at.assignment_id = aa.id and at.status = 'in_progress'))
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
               and not exists (select 1 from public.assessment_student_settings s
                                where s.assignment_id = aa.id and s.student_id = e.student_id and s.closes_at is not null)),
           (select max(at.deadline_at) from public.assessment_attempts at
             where at.assignment_id = aa.id and at.status = 'in_progress'
               and not exists (select 1 from public.assessment_student_settings s
                                where s.assignment_id = at.assignment_id and s.student_id = at.student_id
                                  and s.closes_at is not null)))
    from public.assessment_assignments aa
   where aa.id = p_assignment_id);
end;
$$;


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
    aa.attempt_counts,
    (aa.archived_at is null and t.archived_at is null and c.archived_at is null) as live,
    ce.student_id,
    ce.status as enrollment_status,
    private.test_student_close_at(aa.id, ce.student_id) as effective_close_at
  from public.assessment_assignments aa
  join public.assessments t on t.id = aa.assessment_id
  join public.activities act on act.assessment_id = aa.assessment_id
  join public.classes c on c.id = aa.class_id
  join public.courses co on co.id = c.course_id
  join public.class_enrollments ce on ce.class_id = aa.class_id
  where co.school_year = private.current_school_year()
    and aa.teacher_id = (select auth.uid())
), worked as (
  select cells.*,
         att.attempt_id, att.attempt_status, att.started_at, att.submitted_at, att.deadline_at, att.attempts_used,
         att.paused_at,
         cnt.counted_attempt_id,
         sc.points_earned::numeric(7,2) as points_earned, sc.points_possible::numeric(7,2) as points_possible,
         sc.score_percent::numeric(5,2) as score_percent, sc.overridden,
         (select count(*)::int from public.assessment_events ev
           where ev.attempt_id = coalesce(cnt.counted_attempt_id, att.attempt_id) and ev.kind = 'left'
             and not exists (select 1 from public.assessment_events x where x.excuses_event_id = ev.id)) as departures
  from cells
  left join lateral (
    select at.id as attempt_id, at.status as attempt_status, at.started_at, at.submitted_at, at.deadline_at,
           at.attempt_number as attempts_used, at.paused_at
      from public.assessment_attempts at
     where at.assignment_id = cells.assessment_assignment_id and at.student_id = cells.student_id
     order by at.attempt_number desc
     limit 1
  ) att on true
  left join lateral (
    select private.test_counted_attempt(cells.assessment_assignment_id, cells.student_id) as counted_attempt_id
  ) cnt on true
  left join lateral private.test_attempt_score(cnt.counted_attempt_id) sc on true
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
  graded, opens_at, closes_at, nullif(effective_close_at, 'infinity'::timestamptz) as effective_close_at, live, student_id, enrollment_status,
  attempt_id, attempt_status, started_at, submitted_at, deadline_at,
  points_earned, points_possible, score_percent, coalesce(departures, 0) as departures,
  (now() >= effective_close_at) as past_close,
  case
    when attempt_status = 'in_progress' then 'in_progress'
    when counted_attempt_id is not null then 'submitted'
    when graded and now() >= effective_close_at and attempt_status is null then 'missing'
    else 'not_started'
  end as status,
  case when graded and now() >= effective_close_at and coalesce(attempt_status, '') <> 'in_progress'
       then coalesce(score_percent, 0) end as grade_pct,
  coalesce(attempts_used, 0) as attempts_used,
  attempt_counts,
  counted_attempt_id,
  coalesce(overridden, false) as overridden,
  paused_at
from worked;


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
    t.time_limit_minutes + private.test_extra_minutes(t.time_limit_minutes, private.my_test_multiplier(aa.id))
      as my_time_limit_minutes,
    aa.graded,
    aa.opens_at,
    aa.closes_at,
    private.my_test_close_at(aa.id) as my_close_at,
    aa.reference_sheet_ids,
    aa.results_release,
    aa.attempt_counts as period_attempt_counts,
    private.my_test_opens_at(aa.id) as my_opens_at,
    coalesce((select s.attempts_allowed from public.assessment_student_settings s
               where s.assignment_id = aa.id and s.student_id = (select auth.uid())), 1) as my_attempts_allowed
  from public.assessment_assignments aa
  join public.assessments t on t.id = aa.assessment_id
  join public.activities act on act.assessment_id = aa.assessment_id
  join public.classes c on c.id = aa.class_id
  join public.class_enrollments ce
    on ce.class_id = aa.class_id and ce.student_id = (select auth.uid()) and ce.status = 'active'
  where aa.archived_at is null and t.archived_at is null and c.archived_at is null
)
select mine.assessment_assignment_id, mine.class_id, mine.course_id, mine.activity_id, mine.unit_id,
       mine.activity_position, mine.assessment_id, mine.title, mine.kind, mine.time_limit_minutes,
       mine.my_time_limit_minutes, mine.graded, mine.opens_at, mine.closes_at,
       nullif(mine.my_close_at, 'infinity'::timestamptz) as my_close_at,
       mine.reference_sheet_ids, mine.results_release,
       att.attempt_id, att.submitted_at,
       case
         when att.status = 'in_progress' then 'in_progress'
         when att.status is not null then 'submitted'
         when now() < mine.my_opens_at then 'upcoming'
         when now() < mine.my_close_at then 'open'
         else 'closed'
       end as status,
       coalesce(private.results_released(cnt.id), false) as released,
       case when private.results_released(cnt.id) then sc.points_earned::numeric(7,2) end as points_earned,
       case when private.results_released(cnt.id) then sc.points_possible::numeric(7,2) end as points_possible,
       case when private.results_released(cnt.id) then sc.score_percent::numeric(5,2) end as score_percent,
       private.test_question_count(mine.assessment_id) as question_count,
       coalesce(att.attempt_number, 0) as attempts_used,
       mine.my_attempts_allowed as attempts_allowed,
       (att.status is not null and att.status <> 'in_progress'
        and att.attempt_number < mine.my_attempts_allowed
        and now() >= mine.my_opens_at and now() < mine.my_close_at) as another_attempt,
       mine.period_attempt_counts as attempt_counts,
       -- Which attempt counts would tell (with "highest") whether a retake
       -- scored higher: only once the results are released.
       case when private.results_released(cnt.id) then cnt.id end as counted_attempt_id
from mine
left join lateral (
  select at.id as attempt_id, at.status, at.submitted_at, at.attempt_number
    from public.assessment_attempts at
   where at.assignment_id = mine.assessment_assignment_id and at.student_id = (select auth.uid())
   order by at.attempt_number desc
   limit 1
) att on true
left join lateral (
  select private.test_counted_attempt(mine.assessment_assignment_id, (select auth.uid())) as id
) cnt on true
left join lateral private.test_attempt_score(cnt.id) sc on true;


create or replace function private.check_test_period_settings(
  p_opens_at timestamptz, p_closes_at timestamptz, p_graded boolean,
  p_sheets text[], p_release text, p_show_answers boolean)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_opens_at is null or p_graded is null or p_release is null or p_show_answers is null then
    raise exception 'mastery_lab: opens, graded and when students see results are required' using errcode = '22023';
  end if;
  if p_closes_at <= p_opens_at then
    raise exception 'mastery_lab: a test must close after it opens' using errcode = '22023';
  end if;
  if p_release not in ('on_submit', 'after_close', 'manual') then
    raise exception 'mastery_lab: unknown results setting' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(coalesce(p_sheets, '{}')) s where s is null or s !~ '^[a-z0-9-]{1,40}$')
     or cardinality(coalesce(p_sheets, '{}')) > 20 then
    raise exception 'mastery_lab: unknown reference sheet' using errcode = '22023';
  end if;
end;
$$;


create function private.end_attempts_at_close(p_assignment_id uuid)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_at    public.assessment_attempts;
  v_close timestamptz;
  v_n     integer := 0;
begin
  for v_at in
    select * from public.assessment_attempts at
     where at.assignment_id = p_assignment_id and at.status = 'in_progress' and at.paused_at is null
     order by at.id
     for update
  loop
    v_close := private.test_student_close_at(v_at.assignment_id, v_at.student_id);
    continue when v_close >= v_at.deadline_at;
    if v_close <= now() then
      perform private.grade_assessment_attempt(v_at.id, 'submitted_by_timer', jsonb_build_object('reason', 'closed'));
      v_n := v_n + 1;
    else
      update public.assessment_attempts at set deadline_at = v_close where at.id = v_at.id;
    end if;
  end loop;
  return v_n;
end;
$$;


create or replace function public.update_test_period(
  p_assignment_id uuid,
  p_opens_at timestamptz,
  p_closes_at timestamptz,
  p_graded boolean,
  p_reference_sheet_ids text[],
  p_results_release text,
  p_show_answers boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('teacher');
  v_aa   public.assessment_assignments;
  v_open boolean;
begin
  select * into v_aa from public.assessment_assignments aa
   where aa.id = p_assignment_id and aa.teacher_id = v_uid;
  if v_aa.id is null then
    perform private.deny();
  end if;
  perform 1 from public.classes c where c.id = v_aa.class_id for share;
  select * into v_aa from public.assessment_assignments aa where aa.id = p_assignment_id for no key update;
  perform private.check_test_period_settings(p_opens_at, p_closes_at, p_graded, p_reference_sheet_ids,
                                             p_results_release, p_show_answers);
  if v_aa.archived_at is not null then
    raise exception 'mastery_lab: this test is archived in that period' using errcode = '22023';
  end if;
  v_open := v_aa.opens_at <= now();
  if v_open and (p_opens_at is distinct from v_aa.opens_at
                 or coalesce(p_reference_sheet_ids, '{}') is distinct from v_aa.reference_sheet_ids) then
    raise exception 'mastery_lab: the test has opened, so only its close time and results settings can change'
      using errcode = '23514';
  end if;
  if v_open and p_closes_at < v_aa.closes_at then
    raise exception 'mastery_lab: the test has opened, so its close time can only move later' using errcode = '23514';
  end if;
  if v_open and v_aa.closes_at is null and p_closes_at <= now() then
    raise exception 'mastery_lab: the close time has passed (use Close now to close it now)' using errcode = '23514';
  end if;
  if p_graded is distinct from v_aa.graded
     and exists (select 1 from public.assessment_attempts at where at.assignment_id = v_aa.id) then
    raise exception 'mastery_lab: students have started this test, so graded or not can''t change'
      using errcode = '23514';
  end if;

  if v_open and p_closes_at is distinct from v_aa.closes_at then
    insert into public.assessment_assignment_changes (assignment_id, teacher_id, kind, before, after, changed_by)
    values (v_aa.id, v_uid, 'closes_at', to_jsonb(v_aa.closes_at), to_jsonb(p_closes_at), v_uid);
  end if;
  if v_open and (p_graded, p_results_release, p_show_answers)
                is distinct from (v_aa.graded, v_aa.results_release, v_aa.show_answers) then
    insert into public.assessment_assignment_changes (assignment_id, teacher_id, kind, before, after, changed_by)
    values (v_aa.id, v_uid, 'settings',
            jsonb_build_object('graded', v_aa.graded, 'results_release', v_aa.results_release, 'show_answers', v_aa.show_answers),
            jsonb_build_object('graded', p_graded, 'results_release', p_results_release, 'show_answers', p_show_answers),
            v_uid);
  end if;

  update public.assessment_assignments aa
     set opens_at = p_opens_at, closes_at = p_closes_at, graded = p_graded,
         reference_sheet_ids = coalesce(p_reference_sheet_ids, '{}'),
         results_release = p_results_release, show_answers = p_show_answers
   where aa.id = v_aa.id;
  if v_open and v_aa.closes_at is null and p_closes_at is not null then
    perform private.end_attempts_at_close(v_aa.id);
  end if;
end;
$$;


create function public.close_test_period_now(p_assignment_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_aa  public.assessment_assignments;
  v_n   integer;
begin
  select * into v_aa from public.assessment_assignments aa
   where aa.id = p_assignment_id and aa.teacher_id = v_uid;
  if v_aa.id is null then
    perform private.deny();
  end if;
  perform 1 from public.classes c where c.id = v_aa.class_id for share;
  select * into v_aa from public.assessment_assignments aa where aa.id = p_assignment_id for no key update;
  if v_aa.archived_at is not null then
    raise exception 'mastery_lab: this test is archived in that period' using errcode = '22023';
  end if;
  if v_aa.opens_at >= now() then
    raise exception 'mastery_lab: this test hasn''t opened yet' using errcode = '23514';
  end if;
  if v_aa.closes_at <= now() then
    raise exception 'mastery_lab: this test has already closed' using errcode = '23514';
  end if;
  insert into public.assessment_assignment_changes (assignment_id, teacher_id, kind, before, after, changed_by)
  values (v_aa.id, v_uid, 'closes_at', to_jsonb(v_aa.closes_at),
          jsonb_build_object('closes_at', now(), 'closed_now', true), v_uid);
  update public.assessment_assignments aa set closes_at = now() where aa.id = v_aa.id;
  v_n := private.end_attempts_at_close(v_aa.id);
  return jsonb_build_object('closes_at', now(), 'submitted', v_n);
end;
$$;


create or replace function private.tg_assessment_attempts_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.id, new.assignment_id, new.class_id, new.teacher_id, new.student_id, new.attempt_number,
      new.started_at, new.time_multiplier)
     is distinct from
     (old.id, old.assignment_id, old.class_id, old.teacher_id, old.student_id, old.attempt_number,
      old.started_at, old.time_multiplier) then
    raise exception 'mastery_lab: that column can''t change' using errcode = '42501';
  end if;
  if new.deadline_at < old.deadline_at
     and new.deadline_at is distinct from private.test_student_close_at(new.assignment_id, new.student_id) then
    raise exception 'mastery_lab: a deadline only moves later' using errcode = '23514';
  end if;
  if old.status <> 'in_progress' and (new.status, new.submitted_at) is distinct from (old.status, old.submitted_at) then
    raise exception 'mastery_lab: a submitted attempt is final' using errcode = '23514';
  end if;
  return new;
end;
$$;


revoke all on function private.end_attempts_at_close(uuid), public.close_test_period_now(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.close_test_period_now(uuid) to authenticated;
```

## Diff of the migration against e0c1144

```diff
diff --git a/supabase/migrations/20261218120000_mastery_lab_tests_controls.sql b/supabase/migrations/20261218120000_mastery_lab_tests_controls.sql
index 2b92c29..60c8360 100644
--- a/supabase/migrations/20261218120000_mastery_lab_tests_controls.sql
+++ b/supabase/migrations/20261218120000_mastery_lab_tests_controls.sql
@@ -20,7 +20,9 @@
 --  11. A reload isn't leaving: a "left" from the page unloading, followed
 --      within 5 seconds by the same attempt opening again, is excused by a
 --      'reloaded' event (not counted, not alerted)
---  12. Privileges
+--  12. A test without a close time: open until the teacher clicks "Close
+--      now" (no Missing, and everything "after it closes" waits for it)
+--  13. Privileges
 
 
 -- -----------------------------------------------------------------------------
@@ -219,14 +221,16 @@ as $$
 $$;
 
 -- As in 20261216120000, with the student's own window and this test's
--- extra time: the window's close plus their extra minutes.
+-- extra time: the window's close plus their extra minutes. A period with no
+-- close time (section 12) closes at 'infinity' until the teacher closes it;
+-- views turn that back into null.
 create or replace function private.test_student_close_at(p_assignment_id uuid, p_student_id uuid)
 returns timestamptz
 language sql
 stable
 set search_path = ''
 as $$
-  select coalesce(s.closes_at, aa.closes_at)
+  select coalesce(s.closes_at, aa.closes_at, 'infinity'::timestamptz)
          + make_interval(mins => private.test_extra_minutes(t.time_limit_minutes,
                                    private.test_student_multiplier(aa.id, p_student_id)))
     from public.assessment_assignments aa
@@ -250,7 +254,7 @@ begin
     return 'infinity'::timestamptz;
   end if;
   return (select greatest(
-           aa.closes_at,
+           coalesce(aa.closes_at, 'infinity'::timestamptz),
            (select max(private.test_student_close_at(aa.id, e.student_id))
               from public.class_enrollments e
              where e.class_id = aa.class_id and e.status = 'active'),
@@ -1258,7 +1262,7 @@ with cells as (
 )
 select
   assessment_assignment_id, teacher_id, course_id, class_id, activity_id, assessment_id, unit_id, activity_position,
-  graded, opens_at, closes_at, effective_close_at, live, student_id, enrollment_status,
+  graded, opens_at, closes_at, nullif(effective_close_at, 'infinity'::timestamptz) as effective_close_at, live, student_id, enrollment_status,
   attempt_id, attempt_status, started_at, submitted_at, deadline_at,
   points_earned, points_possible, score_percent, coalesce(departures, 0) as departures,
   (now() >= effective_close_at) as past_close,
@@ -1350,7 +1354,8 @@ with mine as (
 )
 select mine.assessment_assignment_id, mine.class_id, mine.course_id, mine.activity_id, mine.unit_id,
        mine.activity_position, mine.assessment_id, mine.title, mine.kind, mine.time_limit_minutes,
-       mine.my_time_limit_minutes, mine.graded, mine.opens_at, mine.closes_at, mine.my_close_at,
+       mine.my_time_limit_minutes, mine.graded, mine.opens_at, mine.closes_at,
+       nullif(mine.my_close_at, 'infinity'::timestamptz) as my_close_at,
        mine.reference_sheet_ids, mine.results_release,
        att.attempt_id, att.submitted_at,
        case
@@ -1469,7 +1474,7 @@ begin
     return 'infinity'::timestamptz;
   end if;
   return (select greatest(
-           aa.closes_at,
+           coalesce(aa.closes_at, 'infinity'::timestamptz),
            (select max(private.test_student_close_at(aa.id, e.student_id))
               from public.class_enrollments e
              where e.class_id = aa.class_id and e.status = 'active'
@@ -1690,7 +1695,228 @@ $$;
 
 
 -- -----------------------------------------------------------------------------
--- 12. Read rules and privileges
+-- 12. A test without a close time
+-- -----------------------------------------------------------------------------
+-- A period's close time is optional. With none, the test stays open until the
+-- teacher clicks "Close now" (close_test_period_now), which sets the close to
+-- now. Until then there's no Missing, and everything that waits for the close
+-- waits for that: results "after it closes", show answers, held questions,
+-- and a graded test's place in Grades (grade_pct). Inside the database "no
+-- close" is 'infinity' (private.test_student_close_at), so every "has it
+-- closed?" check stays the same; the views give null.
+--
+-- Extra time is unchanged: a student's own close is the period's close plus
+-- their extra minutes. So "Close now" (like a scheduled close) ends attempts
+-- in progress at once for students without extra time (submitted by the
+-- timer), and shortens the others' to their extra minutes after the close.
+-- A paused attempt stays paused (Needs attention, then the 24-hour safety
+-- net, as with a scheduled close). A student's own window isn't affected.
+
+alter table public.assessment_assignments alter column closes_at drop not null;
+
+-- As in 20261216120000, except the close time may be left out (null).
+create or replace function private.check_test_period_settings(
+  p_opens_at timestamptz, p_closes_at timestamptz, p_graded boolean,
+  p_sheets text[], p_release text, p_show_answers boolean)
+returns void
+language plpgsql
+immutable
+set search_path = ''
+as $$
+begin
+  if p_opens_at is null or p_graded is null or p_release is null or p_show_answers is null then
+    raise exception 'mastery_lab: opens, graded and when students see results are required' using errcode = '22023';
+  end if;
+  if p_closes_at <= p_opens_at then
+    raise exception 'mastery_lab: a test must close after it opens' using errcode = '22023';
+  end if;
+  if p_release not in ('on_submit', 'after_close', 'manual') then
+    raise exception 'mastery_lab: unknown results setting' using errcode = '22023';
+  end if;
+  if exists (select 1 from unnest(coalesce(p_sheets, '{}')) s where s is null or s !~ '^[a-z0-9-]{1,40}$')
+     or cardinality(coalesce(p_sheets, '{}')) > 20 then
+    raise exception 'mastery_lab: unknown reference sheet' using errcode = '22023';
+  end if;
+end;
+$$;
+
+-- Attempts in progress (not paused, no window of their own) end at the
+-- student's close: shortened to it, or submitted by the timer when it has
+-- passed. Returns how many were submitted.
+create function private.end_attempts_at_close(p_assignment_id uuid)
+returns integer
+language plpgsql
+set search_path = ''
+as $$
+declare
+  v_at    public.assessment_attempts;
+  v_close timestamptz;
+  v_n     integer := 0;
+begin
+  for v_at in
+    select * from public.assessment_attempts at
+     where at.assignment_id = p_assignment_id and at.status = 'in_progress' and at.paused_at is null
+     order by at.id
+     for update
+  loop
+    v_close := private.test_student_close_at(v_at.assignment_id, v_at.student_id);
+    continue when v_close >= v_at.deadline_at;
+    if v_close <= now() then
+      perform private.grade_assessment_attempt(v_at.id, 'submitted_by_timer', jsonb_build_object('reason', 'closed'));
+      v_n := v_n + 1;
+    else
+      update public.assessment_attempts at set deadline_at = v_close where at.id = v_at.id;
+    end if;
+  end loop;
+  return v_n;
+end;
+$$;
+
+-- As in 20261216120000, except: the close time may be left out (open until
+-- "Close now"); once open, it still only moves later, and "no close time" is
+-- the latest. Setting one where there was none needs a time in the future,
+-- and attempts in progress end at it.
+create or replace function public.update_test_period(
+  p_assignment_id uuid,
+  p_opens_at timestamptz,
+  p_closes_at timestamptz,
+  p_graded boolean,
+  p_reference_sheet_ids text[],
+  p_results_release text,
+  p_show_answers boolean
+)
+returns void
+language plpgsql
+security definer
+set search_path = ''
+as $$
+declare
+  v_uid  uuid := private.require_role('teacher');
+  v_aa   public.assessment_assignments;
+  v_open boolean;
+begin
+  select * into v_aa from public.assessment_assignments aa
+   where aa.id = p_assignment_id and aa.teacher_id = v_uid;
+  if v_aa.id is null then
+    perform private.deny();
+  end if;
+  perform 1 from public.classes c where c.id = v_aa.class_id for share;
+  select * into v_aa from public.assessment_assignments aa where aa.id = p_assignment_id for no key update;
+  perform private.check_test_period_settings(p_opens_at, p_closes_at, p_graded, p_reference_sheet_ids,
+                                             p_results_release, p_show_answers);
+  if v_aa.archived_at is not null then
+    raise exception 'mastery_lab: this test is archived in that period' using errcode = '22023';
+  end if;
+  v_open := v_aa.opens_at <= now();
+  if v_open and (p_opens_at is distinct from v_aa.opens_at
+                 or coalesce(p_reference_sheet_ids, '{}') is distinct from v_aa.reference_sheet_ids) then
+    raise exception 'mastery_lab: the test has opened, so only its close time and results settings can change'
+      using errcode = '23514';
+  end if;
+  if v_open and p_closes_at < v_aa.closes_at then
+    raise exception 'mastery_lab: the test has opened, so its close time can only move later' using errcode = '23514';
+  end if;
+  if v_open and v_aa.closes_at is null and p_closes_at <= now() then
+    raise exception 'mastery_lab: the close time has passed (use Close now to close it now)' using errcode = '23514';
+  end if;
+  if p_graded is distinct from v_aa.graded
+     and exists (select 1 from public.assessment_attempts at where at.assignment_id = v_aa.id) then
+    raise exception 'mastery_lab: students have started this test, so graded or not can''t change'
+      using errcode = '23514';
+  end if;
+
+  if v_open and p_closes_at is distinct from v_aa.closes_at then
+    insert into public.assessment_assignment_changes (assignment_id, teacher_id, kind, before, after, changed_by)
+    values (v_aa.id, v_uid, 'closes_at', to_jsonb(v_aa.closes_at), to_jsonb(p_closes_at), v_uid);
+  end if;
+  if v_open and (p_graded, p_results_release, p_show_answers)
+                is distinct from (v_aa.graded, v_aa.results_release, v_aa.show_answers) then
+    insert into public.assessment_assignment_changes (assignment_id, teacher_id, kind, before, after, changed_by)
+    values (v_aa.id, v_uid, 'settings',
+            jsonb_build_object('graded', v_aa.graded, 'results_release', v_aa.results_release, 'show_answers', v_aa.show_answers),
+            jsonb_build_object('graded', p_graded, 'results_release', p_results_release, 'show_answers', p_show_answers),
+            v_uid);
+  end if;
+
+  update public.assessment_assignments aa
+     set opens_at = p_opens_at, closes_at = p_closes_at, graded = p_graded,
+         reference_sheet_ids = coalesce(p_reference_sheet_ids, '{}'),
+         results_release = p_results_release, show_answers = p_show_answers
+   where aa.id = v_aa.id;
+  if v_open and v_aa.closes_at is null and p_closes_at is not null then
+    perform private.end_attempts_at_close(v_aa.id);
+  end if;
+end;
+$$;
+
+-- "Close now": the period's close becomes now (with or without a close time
+-- before). Only once it has opened and while it's still open. Audited.
+-- Returns the close time and how many attempts were submitted.
+create function public.close_test_period_now(p_assignment_id uuid)
+returns jsonb
+language plpgsql
+security definer
+set search_path = ''
+as $$
+declare
+  v_uid uuid := private.require_role('teacher');
+  v_aa  public.assessment_assignments;
+  v_n   integer;
+begin
+  select * into v_aa from public.assessment_assignments aa
+   where aa.id = p_assignment_id and aa.teacher_id = v_uid;
+  if v_aa.id is null then
+    perform private.deny();
+  end if;
+  perform 1 from public.classes c where c.id = v_aa.class_id for share;
+  select * into v_aa from public.assessment_assignments aa where aa.id = p_assignment_id for no key update;
+  if v_aa.archived_at is not null then
+    raise exception 'mastery_lab: this test is archived in that period' using errcode = '22023';
+  end if;
+  if v_aa.opens_at >= now() then
+    raise exception 'mastery_lab: this test hasn''t opened yet' using errcode = '23514';
+  end if;
+  if v_aa.closes_at <= now() then
+    raise exception 'mastery_lab: this test has already closed' using errcode = '23514';
+  end if;
+  insert into public.assessment_assignment_changes (assignment_id, teacher_id, kind, before, after, changed_by)
+  values (v_aa.id, v_uid, 'closes_at', to_jsonb(v_aa.closes_at),
+          jsonb_build_object('closes_at', now(), 'closed_now', true), v_uid);
+  update public.assessment_assignments aa set closes_at = now() where aa.id = v_aa.id;
+  v_n := private.end_attempts_at_close(v_aa.id);
+  return jsonb_build_object('closes_at', now(), 'submitted', v_n);
+end;
+$$;
+
+-- As in 20261216120000, except a deadline may move earlier to exactly the
+-- student's close (a close time set where there was none, or "Close now").
+create or replace function private.tg_assessment_attempts_update()
+returns trigger
+language plpgsql
+set search_path = ''
+as $$
+begin
+  if (new.id, new.assignment_id, new.class_id, new.teacher_id, new.student_id, new.attempt_number,
+      new.started_at, new.time_multiplier)
+     is distinct from
+     (old.id, old.assignment_id, old.class_id, old.teacher_id, old.student_id, old.attempt_number,
+      old.started_at, old.time_multiplier) then
+    raise exception 'mastery_lab: that column can''t change' using errcode = '42501';
+  end if;
+  if new.deadline_at < old.deadline_at
+     and new.deadline_at is distinct from private.test_student_close_at(new.assignment_id, new.student_id) then
+    raise exception 'mastery_lab: a deadline only moves later' using errcode = '23514';
+  end if;
+  if old.status <> 'in_progress' and (new.status, new.submitted_at) is distinct from (old.status, old.submitted_at) then
+    raise exception 'mastery_lab: a submitted attempt is final' using errcode = '23514';
+  end if;
+  return new;
+end;
+$$;
+
+
+-- -----------------------------------------------------------------------------
+-- 13. Read rules and privileges
 -- -----------------------------------------------------------------------------
 
 alter table public.assessment_student_settings enable row level security;
@@ -1711,6 +1937,8 @@ grant select on public.assessment_student_settings, public.assessment_score_over
 
 revoke all on function
   private.assessment_reload_left(uuid),
+  private.end_attempts_at_close(uuid),
+  public.close_test_period_now(uuid),
   private.grade_assessment_attempt(uuid, text, jsonb),
   private.test_results_close(uuid),
   private.test_student_results_close(uuid, uuid),
@@ -1753,6 +1981,7 @@ grant execute on function
 to authenticated;
 
 grant execute on function
+  public.close_test_period_now(uuid),
   public.add_student_time(uuid, integer),
   public.pause_student(uuid),
   public.unpause_student(uuid),
```
