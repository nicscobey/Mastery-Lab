-- Mastery Lab: Game mode step 3, part 1 (GS1): stars, earned with each answer.
--
--   * courses.daily_star_goal (20): the stars a student can earn from answers
--     on one school day. Reaching Proficient and Fluent always count.
--   * star_events: append-only. Written only by submit_response, inside the
--     answer's own transaction and locks. Students read their own rows;
--     teachers read their periods' rows. No client writes.
--   * submit_response: same as before, plus a "stars" key in its result
--     (null when the class has the Quest look and stars switched off).
--     Stars never change answers, levels, Proficient, scores or grades. If
--     anything about stars fails, the answer is still saved.
--   * my_stars(practice): the caller's stars today, this run and the last
--     two weeks, for the practice page.

alter table public.courses
  add column daily_star_goal smallint not null default 20 check (daily_star_goal between 5 and 100);

create type public.star_kind as enum ('right', 'comeback', 'proficient', 'fluent');

create table public.star_events (
  id               bigint generated always as identity primary key,
  course_id        uuid not null references public.courses (id) on delete restrict,
  class_id         uuid not null,
  assignment_id    uuid not null,
  student_id       uuid not null references public.profiles (id) on delete restrict,
  attempt_id       uuid,
  attempt_item_id  uuid,
  -- The answer it came with. No foreign key: the answer log is append-only
  -- already, and the owner's repair tools may need to rewrite it.
  response_id      bigint,
  objective_id     uuid,
  kind             public.star_kind not null,
  stars            smallint not null check (stars between 1 and 10),
  school_day       date not null,
  created_at       timestamptz not null default clock_timestamp(),
  constraint star_events_class_fk foreign key (assignment_id, class_id)
    references public.assignments (id, class_id) on delete restrict,
  -- MATCH SIMPLE: checked only when attempt_item_id is set.
  constraint star_events_item_fk foreign key (attempt_item_id, attempt_id)
    references public.attempt_items (id, attempt_id) on delete restrict
);
create index star_events_student_day_idx on public.star_events (student_id, course_id, school_day);
create index star_events_attempt_idx on public.star_events (attempt_id);
create index star_events_class_idx on public.star_events (class_id, school_day);
-- Reaching Proficient or Fluent earns stars once per student, skill and
-- practice: the first time.
create unique index star_events_once_idx on public.star_events (assignment_id, student_id, objective_id, kind)
  where kind in ('proficient', 'fluent');

create trigger star_events_append_only
  before update or delete on public.star_events
  for each row execute function private.tg_append_only();

alter table public.star_events enable row level security;
create policy star_events_select on public.star_events
  for select to authenticated
  using (student_id = (select auth.uid()) or private.is_class_teacher(class_id));

revoke all on public.star_events from public, anon, authenticated, service_role;
grant select on public.star_events to authenticated;

-- The school day for a class: the date in its teacher's school calendar's
-- time zone (that school year's calendar), else Pacific time.
create function private.star_school_day(p_course_id uuid)
returns date
language sql
stable
set search_path = ''
as $$
  select (clock_timestamp() at time zone coalesce(
            (select sc.time_zone from public.courses co
               join public.school_calendars sc
                 on sc.teacher_id = co.teacher_id and sc.school_year = co.school_year
              where co.id = p_course_id
              limit 1),
            'America/Los_Angeles'))::date;
$$;
revoke all on function private.star_school_day(uuid) from public, anon, authenticated, service_role;

-- Stars for one answer, decided by the server. Called by submit_response
-- after recompute_progress, under its locks. Returns null when the class has
-- stars off.
create function private.award_stars(
  p_uid uuid, p_assignment_id uuid, p_class_id uuid, p_attempt_id uuid, p_item_id uuid,
  p_objective_id uuid, p_question_id uuid, p_response_id bigint, p_is_correct boolean,
  p_response_ms int, p_was_mastered boolean)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_course uuid;
  v_on boolean;
  v_goal int;
  v_day date;
  v_today int;
  v_room int;
  v_reasons jsonb := '[]'::jsonb;
  v_earned int := 0;
  v_prev_correct boolean;
  v_is_mastered boolean;
  v_repeats int;
  v_prev_ms int;
  v_this_counts boolean;
  v_capped boolean := false;
  v_answer_stars int;
  v_n int;
begin
  select co.id, co.game_quest, co.daily_star_goal into v_course, v_on, v_goal
    from public.classes c join public.courses co on co.id = c.course_id
   where c.id = p_class_id;
  if v_course is null or not v_on then
    return null;
  end if;

  -- One student's stars in one class are decided one answer at a time, even
  -- across two practices open at once, so the daily goal holds.
  perform pg_advisory_xact_lock(hashtextextended('stars:' || v_course::text || ':' || p_uid::text, 0));
  v_day := private.star_school_day(v_course);

  select coalesce(sum(se.stars), 0) into v_today
    from public.star_events se
   where se.student_id = p_uid and se.course_id = v_course and se.school_day = v_day
     and se.kind in ('right', 'comeback');
  v_room := greatest(v_goal - v_today, 0);

  if p_is_correct then
    -- A comeback: the last time this question came up in this practice, it
    -- was missed.
    select qr.is_correct into v_prev_correct
      from public.question_responses qr
     where qr.assignment_id = p_assignment_id and qr.student_id = p_uid
       and qr.question_id = p_question_id and qr.id <> p_response_id
     order by qr.response_seq desc
     limit 1;

    -- Right answer: 1 (until the Hard path exists). Comeback: +1. Both stop
    -- at the daily goal.
    v_answer_stars := 1 + case when v_prev_correct = false then 1 else 0 end;
    v_capped := v_answer_stars > v_room;

    if v_room >= 1 then
      insert into public.star_events (course_id, class_id, assignment_id, student_id, attempt_id,
                                       attempt_item_id, response_id, objective_id, kind, stars, school_day)
      values (v_course, p_class_id, p_assignment_id, p_uid, p_attempt_id, p_item_id, p_response_id,
              p_objective_id, 'right', 1, v_day);
      v_reasons := v_reasons || jsonb_build_object('kind', 'right', 'stars', 1);
      v_earned := v_earned + 1;
    end if;
    if v_prev_correct = false and v_room >= 2 then
      insert into public.star_events (course_id, class_id, assignment_id, student_id, attempt_id,
                                       attempt_item_id, response_id, objective_id, kind, stars, school_day)
      values (v_course, p_class_id, p_assignment_id, p_uid, p_attempt_id, p_item_id, p_response_id,
              p_objective_id, 'comeback', 1, v_day);
      v_reasons := v_reasons || jsonb_build_object('kind', 'comeback', 'stars', 1);
      v_earned := v_earned + 1;
    end if;
  end if;
  v_today := v_today + v_earned;

  -- Reaching Proficient (+5) and Fluent (+10): the first time, in this
  -- practice, and only on the answer that gets there. Not limited by the
  -- daily goal.
  select om.is_mastered into v_is_mastered
    from public.objective_mastery om
   where om.assignment_id = p_assignment_id and om.student_id = p_uid and om.objective_id = p_objective_id;
  if coalesce(v_is_mastered, false) and not coalesce(p_was_mastered, false) then
    insert into public.star_events (course_id, class_id, assignment_id, student_id, attempt_id,
                                     attempt_item_id, response_id, objective_id, kind, stars, school_day)
    values (v_course, p_class_id, p_assignment_id, p_uid, p_attempt_id, p_item_id, p_response_id,
            p_objective_id, 'proficient', 5, v_day)
    on conflict do nothing;
    get diagnostics v_n = row_count;
    if v_n > 0 then
      v_reasons := v_reasons || jsonb_build_object('kind', 'proficient', 'stars', 5);
      v_earned := v_earned + 5;
    end if;
  end if;

  -- Fluent is Proficient plus three right repeats no slower than before (the
  -- student_objective_fluency rule). It is reached on this answer when it
  -- holds now and didn't before this answer.
  if coalesce(v_is_mastered, false) then
    select f.qualifying_repeats into v_repeats
      from public.student_objective_fluency f
     where f.assignment_id = p_assignment_id and f.student_id = p_uid and f.objective_id = p_objective_id;
    select qr.response_ms into v_prev_ms
      from public.practice_answers qr
     where qr.assignment_id = p_assignment_id and qr.student_id = p_uid
       and qr.question_id = p_question_id and qr.is_correct and qr.id <> p_response_id
     order by qr.answered_at desc, qr.id desc
     limit 1;
    v_this_counts := p_is_correct and p_response_ms is not null and v_prev_ms is not null
                     and p_response_ms::numeric <= 1.10 * v_prev_ms::numeric;
    if coalesce(v_repeats, 0) >= 3
       and not (coalesce(p_was_mastered, false)
                and coalesce(v_repeats, 0) - case when v_this_counts then 1 else 0 end >= 3) then
      insert into public.star_events (course_id, class_id, assignment_id, student_id, attempt_id,
                                       attempt_item_id, response_id, objective_id, kind, stars, school_day)
      values (v_course, p_class_id, p_assignment_id, p_uid, p_attempt_id, p_item_id, p_response_id,
              p_objective_id, 'fluent', 10, v_day)
      on conflict do nothing;
      get diagnostics v_n = row_count;
      if v_n > 0 then
        v_reasons := v_reasons || jsonb_build_object('kind', 'fluent', 'stars', 10);
        v_earned := v_earned + 10;
      end if;
    end if;
  end if;

  return jsonb_build_object(
    'earned', v_earned,
    'reasons', v_reasons,
    'today', v_today,
    'goal', v_goal,
    -- True on the answer that fills the daily goal.
    'goal_reached_now', v_today >= v_goal and v_today - (case when p_is_correct then least(v_answer_stars, v_room) else 0 end) < v_goal,
    -- A right answer that earned fewer answer stars because the goal was met.
    'over_goal', p_is_correct and v_capped);
end;
$$;
revoke all on function private.award_stars(uuid, uuid, uuid, uuid, uuid, uuid, uuid, bigint, boolean, int, boolean)
  from public, anon, authenticated, service_role;

-- submit_response: unchanged, except that it notes whether the skill was at
-- Proficient before this answer and adds "stars" to its result.
CREATE OR REPLACE FUNCTION public.submit_response(p_attempt_item_id uuid, p_choice_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := private.require_role('student');
  v_item record;
  v_class uuid;
  v_prev_seq int;
  v_prev_at timestamptz;
  v_now timestamptz;
  v_correct_choice uuid;
  v_explanation text;
  v_response bigint;
  v_seq int;
  v_at timestamptz;
  v_is_correct boolean;
  v_ms int;
  v_was_mastered boolean;
  v_stars jsonb;
begin
  select ai.* into v_item from public.attempt_items ai where ai.id = p_attempt_item_id and ai.student_id = v_uid;
  if v_item.id is null then
    perform private.deny();
  end if;
  select a.class_id into v_class from public.assignments a where a.id = v_item.assignment_id;

  perform 1 from public.classes c where c.id = v_class for share;                                  -- L1 sh
  perform 1 from public.assignments a where a.id = v_item.assignment_id for share;                 -- L3 sh
  perform private.lock_student(v_item.assignment_id, v_uid);                                       -- L5

  if not private.practice_available(v_item.assignment_id, v_uid) then
    raise exception 'mastery_lab: practice is not available for this assignment' using errcode = '22023';
  end if;
  if not exists (select 1 from public.practice_attempts pa
                 where pa.id = v_item.attempt_id and pa.status = 'in_progress') then
    raise exception 'mastery_lab: this attempt has ended' using errcode = '22023';
  end if;
  if exists (select 1 from public.question_responses qr where qr.attempt_item_id = p_attempt_item_id) then
    raise exception 'mastery_lab: this question has already been answered' using errcode = '22023';
  end if;
  if exists (select 1 from public.attempt_item_voids v where v.attempt_item_id = p_attempt_item_id) then
    raise exception 'mastery_lab: this card was voided because you left the review' using errcode = '22023';
  end if;
  if not exists (select 1 from public.question_choices ch
                 where ch.question_id = v_item.question_id and ch.id = p_choice_id) then
    raise exception 'mastery_lab: invalid choice' using errcode = '22023';
  end if;

  -- Revision 11 ordering: response_seq = previous + 1, and answered_at never
  -- goes backwards (greatest of the current clock and the previous response).
  select qr.response_seq, qr.answered_at into v_prev_seq, v_prev_at
  from public.question_responses qr
  where qr.assignment_id = v_item.assignment_id and qr.student_id = v_uid
  order by qr.response_seq desc
  limit 1;
  v_now := clock_timestamp();
  v_seq := coalesce(v_prev_seq, 0) + 1;
  v_at := greatest(v_now, coalesce(v_prev_at, v_now));
  -- Server-measured time since the card was dealt (null for sessions that
  -- started before the loop existed).
  v_ms := case when (select pa.started_at from public.practice_attempts pa where pa.id = v_item.attempt_id)
                    >= private.loop_epoch()
               then greatest(0, round(extract(epoch from (v_now - v_item.issued_at)) * 1000))::int end;

  select k.correct_choice_id, k.explanation into v_correct_choice, v_explanation
  from public.question_answer_keys k where k.question_id = v_item.question_id;
  v_is_correct := (p_choice_id = v_correct_choice);

  -- Game mode: was this skill at Proficient before this answer?
  select om.is_mastered into v_was_mastered
    from public.objective_mastery om
   where om.assignment_id = v_item.assignment_id and om.student_id = v_uid
     and om.objective_id = v_item.objective_id;

  insert into public.question_responses (
    attempt_item_id, attempt_id, assignment_id, student_id, objective_id, question_id,
    selected_choice_id, is_correct, answered_at, response_seq, response_ms)
  values (
    p_attempt_item_id, v_item.attempt_id, v_item.assignment_id, v_uid, v_item.objective_id,
    v_item.question_id, p_choice_id, v_is_correct, v_at, v_seq, v_ms)
  returning id into v_response;

  perform private.recompute_progress(v_item.assignment_id, v_uid, v_response);
  perform private.log_practice_event(v_item.attempt_id, p_attempt_item_id, 'answered',
                                     jsonb_build_object('is_correct', v_is_correct, 'response_ms', v_ms));

  -- Stars never stop an answer from saving.
  begin
    v_stars := private.award_stars(v_uid, v_item.assignment_id, v_class, v_item.attempt_id, p_attempt_item_id,
                                   v_item.objective_id, v_item.question_id, v_response, v_is_correct,
                                   v_ms, v_was_mastered);
  exception when others then
    v_stars := null;
  end;

  return jsonb_build_object(
    'response_id', v_response,
    'is_correct', v_is_correct,
    'correct_choice_id', v_correct_choice,
    'explanation', v_explanation,
    'response_ms', v_ms,
    'previous_response_ms', (
      select qr.response_ms from public.question_responses qr
      where qr.assignment_id = v_item.assignment_id and qr.student_id = v_uid
        and qr.question_id = v_item.question_id and qr.id <> v_response and qr.response_ms is not null
      order by qr.response_seq desc
      limit 1),
    'objective', (
      select jsonb_build_object(
        'objective_id', om.objective_id,
        'distinct_answered', om.distinct_answered,
        'window_correct', om.window_correct,
        'recent5_correct', om.recent5_correct,
        'is_mastered', om.is_mastered)
      from public.objective_mastery om
      where om.assignment_id = v_item.assignment_id and om.student_id = v_uid
        and om.objective_id = v_item.objective_id),
    'current_pct', (select p.current_pct from public.assignment_progress p
                    where p.assignment_id = v_item.assignment_id and p.student_id = v_uid),
    'best_pct_before_due', (select p.best_pct_before_due from public.assignment_progress p
                            where p.assignment_id = v_item.assignment_id and p.student_id = v_uid),
    'stars', v_stars);
end;
$function$;

-- The caller's own stars for a practice page: today against the goal, this
-- sitting, and each school day of this week and last week (Monday first).
-- Null when the class has stars off. Refuses anyone not in the practice's
-- period.
create function public.my_stars(p_assignment_id uuid, p_attempt_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
  v_class uuid;
  v_course uuid;
  v_on boolean;
  v_goal int;
  v_day date;
  v_monday date;
begin
  select a.class_id, c.course_id into v_class, v_course
    from public.assignments a join public.classes c on c.id = a.class_id
   where a.id = p_assignment_id;
  if v_class is null or not exists (
       select 1 from public.class_enrollments e
        where e.class_id = v_class and e.student_id = v_uid and e.status = 'active') then
    perform private.deny();
  end if;
  select co.game_quest, co.daily_star_goal into v_on, v_goal from public.courses co where co.id = v_course;
  if not v_on then
    return null;
  end if;
  v_day := private.star_school_day(v_course);
  v_monday := v_day - (extract(isodow from v_day)::int - 1);

  return jsonb_build_object(
    'today', (select coalesce(sum(se.stars), 0) from public.star_events se
               where se.student_id = v_uid and se.course_id = v_course and se.school_day = v_day
                 and se.kind in ('right', 'comeback')),
    'goal', v_goal,
    'run', (select coalesce(sum(se.stars), 0) from public.star_events se
             where se.student_id = v_uid and se.attempt_id = p_attempt_id),
    'school_day', v_day,
    'this_week', (select coalesce(sum(se.stars), 0) from public.star_events se
                   where se.student_id = v_uid and se.course_id = v_course
                     and se.school_day between v_monday and v_day),
    'last_week', (select coalesce(sum(se.stars), 0) from public.star_events se
                   where se.student_id = v_uid and se.course_id = v_course
                     and se.school_day between v_monday - 7 and v_monday - 1),
    'days', (select coalesce(jsonb_agg(jsonb_build_object('day', d.day, 'stars', coalesce(s.stars, 0)) order by d.day), '[]'::jsonb)
               from generate_series(v_monday - 7, v_monday + 6, interval '1 day') as g(ts)
               cross join lateral (select g.ts::date as day) d
               left join (select se.school_day, sum(se.stars)::int as stars from public.star_events se
                           where se.student_id = v_uid and se.course_id = v_course
                             and se.school_day between v_monday - 7 and v_monday + 6
                           group by se.school_day) s on s.school_day = d.day));
end;
$$;

revoke all on function public.my_stars(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.my_stars(uuid, uuid) to authenticated;
