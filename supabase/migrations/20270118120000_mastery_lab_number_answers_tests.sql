-- Number answers everywhere else (docs/number-and-picture-questions-design.md,
-- Part 1; queue N2). N1 brought number questions to the bank and practice;
-- this brings them to quizzes and tests.
--
--   1. Tests take number questions: N1's guard (no number question in a
--      test, the random draw skipping them) is removed.
--   2. assessment_answers gains typed_answer and typed_unit (a choice or a
--      typed number, never both). Every existing row keeps its choice and
--      reads exactly as before.
--   3. Saving: save_assessment_answer refuses a number question; the new
--      save_assessment_number_answer takes the plain form the page sends
--      (anything else is refused, as in practice). Both share one body.
--   4. Grading checks a number answer with private.check_number_answer, the
--      same check as practice. A number item's result also records what was
--      typed, the unit, the value (to group equal answers) and the part
--      that was off. A choice item's result is exactly as before.
--   5. The student's paper, the result review, the live view's count and
--      the results' "most common wrong answer" learn number answers.
--   6. Duplicating an assessment copies a test-only number question's key.

-- -----------------------------------------------------------------------------
-- 1. Tests take number questions
-- -----------------------------------------------------------------------------

drop trigger assessment_items_choice_only on public.assessment_items;
drop function private.tg_assessment_items_choice_only();

create or replace function private.random_pool(p_assessment_id uuid, p_objective_id uuid)
returns setof uuid
language plpgsql
stable
set search_path = ''
as $$
begin
  -- plpgsql: private.question_held comes later in this file.
  return query
  select q.id from public.questions q
   where q.objective_id = p_objective_id and q.status = 'active'
     and not private.question_held(q.id)
     and not exists (select 1 from public.assessment_items i
                      where i.assessment_id = p_assessment_id and i.question_id = q.id);
end;
$$;

-- A number question on a paper has no choices to order (the paper builder
-- and print sets build the order from the choices: none is an empty order).
create trigger assessment_attempt_items_no_choices
  before insert on public.assessment_attempt_items
  for each row execute function private.tg_attempt_items_no_choices();

-- -----------------------------------------------------------------------------
-- 2. Typed answers on a paper
-- -----------------------------------------------------------------------------

alter table public.assessment_answers
  add column typed_answer text check (typed_answer is null or char_length(typed_answer) <= 100),
  add column typed_unit text check (typed_unit is null or char_length(typed_unit) <= 30);
alter table public.assessment_answers
  add constraint assessment_answers_one_answer check (choice_id is null or typed_answer is null),
  add constraint assessment_answers_unit_with_answer check (typed_unit is null or typed_answer is not null);

-- -----------------------------------------------------------------------------
-- 3. Saving
-- -----------------------------------------------------------------------------

-- The body of save_assessment_answer, for a choice or a typed number (at
-- most one; neither clears the answer). Unchanged for choices.
create function private.save_assessment_row(
  p_attempt_id uuid, p_question_id uuid, p_choice_id uuid, p_typed text, p_unit text,
  p_flagged boolean, p_client_at timestamptz, p_number boolean
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('student');
  v_at   public.assessment_attempts;
  v_type text;
  v_unit text := nullif(regexp_replace(btrim(coalesce(p_unit, '')), '\s+', ' ', 'g'), '');
  v_old  record;
  v_had  boolean := false;
begin
  select * into v_at from public.assessment_attempts at
   where at.id = p_attempt_id and at.student_id = v_uid
   for no key update;
  if v_at.id is null
     or not exists (select 1 from public.assessment_attempt_items i
                     where i.attempt_id = v_at.id and i.question_id = p_question_id) then
    perform private.deny();
  end if;
  -- A choice for a choice question, a typed number for a number question.
  select q.answer_type into v_type from public.questions q where q.id = p_question_id;
  if v_type = 'number' and not p_number then
    raise exception 'mastery_lab: this question needs a typed answer' using errcode = '22023';
  end if;
  if v_type <> 'number' and p_number then
    raise exception 'mastery_lab: this question needs one of its choices' using errcode = '22023';
  end if;
  if p_number then
    if p_typed is not null and private.number_value(p_typed) is null then
      raise exception 'mastery_lab: that answer can''t be read as a number' using errcode = '22023';
    end if;
    if p_typed is null or not exists (select 1 from public.question_number_rules r
                                       where r.question_id = p_question_id and r.unit is not null) then
      v_unit := null;
    end if;
    if char_length(v_unit) > 30 then
      raise exception 'mastery_lab: the unit is too long' using errcode = '22023';
    end if;
  end if;
  if v_at.status = 'in_progress' and v_at.paused_at is not null then
    return jsonb_build_object('saved', false, 'server_now', now(), 'deadline_at', v_at.deadline_at, 'status', v_at.status,
                              'paused_at', v_at.paused_at);
  end if;
  if v_at.status = 'in_progress' and now() > v_at.deadline_at + interval '10 seconds' then
    perform private.grade_assessment_attempt(v_at.id, 'submitted_by_timer');
    select * into v_at from public.assessment_attempts at where at.id = p_attempt_id;
  end if;
  if v_at.status <> 'in_progress' then
    return jsonb_build_object('saved', false, 'server_now', now(), 'deadline_at', v_at.deadline_at, 'status', v_at.status);
  end if;

  select an.choice_id, an.typed_answer, an.typed_unit into v_old from public.assessment_answers an
   where an.attempt_id = v_at.id and an.question_id = p_question_id;
  v_had := found;
  insert into public.assessment_answers (attempt_id, student_id, question_id, choice_id, typed_answer, typed_unit, flagged, saved_at)
  values (v_at.id, v_uid, p_question_id, p_choice_id, p_typed, v_unit, coalesce(p_flagged, false), now())
  on conflict (attempt_id, question_id)
  do update set choice_id = excluded.choice_id, typed_answer = excluded.typed_answer, typed_unit = excluded.typed_unit,
                flagged = excluded.flagged, saved_at = excluded.saved_at;

  if (p_choice_id, p_typed, v_unit) is distinct from (v_old.choice_id, v_old.typed_answer, v_old.typed_unit)
     and (v_had or p_choice_id is not null or p_typed is not null) then
    insert into public.assessment_events (attempt_id, assignment_id, student_id, kind, client_at, detail)
    values (v_at.id, v_at.assignment_id, v_uid, 'answered', p_client_at,
            jsonb_build_object('question_id', p_question_id, 'cleared', p_choice_id is null and p_typed is null));
  end if;
  return jsonb_build_object('saved', true, 'saved_at', now(), 'server_now', now(), 'deadline_at', v_at.deadline_at,
                            'status', v_at.status);
end;
$$;
revoke all on function private.save_assessment_row(uuid, uuid, uuid, text, text, boolean, timestamptz, boolean)
  from public, anon, authenticated, service_role;

create or replace function public.save_assessment_answer(
  p_attempt_id uuid,
  p_question_id uuid,
  p_choice_id uuid,
  p_flagged boolean,
  p_client_at timestamptz default null
)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select private.save_assessment_row(p_attempt_id, p_question_id, p_choice_id, null, null, p_flagged, p_client_at, false);
$$;

-- A typed number (the plain form, as the page writes it; null clears the answer).
create function public.save_assessment_number_answer(
  p_attempt_id uuid,
  p_question_id uuid,
  p_typed text,
  p_unit text,
  p_flagged boolean,
  p_client_at timestamptz default null
)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select private.save_assessment_row(p_attempt_id, p_question_id, null, p_typed, p_unit, p_flagged, p_client_at, true);
$$;
revoke all on function public.save_assessment_number_answer(uuid, uuid, text, text, boolean, timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.save_assessment_number_answer(uuid, uuid, text, text, boolean, timestamptz) to authenticated;

-- -----------------------------------------------------------------------------
-- 4. Grading
-- -----------------------------------------------------------------------------

-- One item's result. A choice item: exactly as before. A number item: the
-- same check as practice, plus what was typed, the unit, the value (equal
-- answers group together: 0.25 and 2.5e-1) and the first part that was off.
create function private.assessment_item_result(p_question_id uuid, p_choice_id uuid, p_typed text, p_unit text)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_type text;
  v_key  uuid;
  v_ok   boolean;
  v_off  text;
begin
  select q.answer_type into v_type from public.questions q where q.id = p_question_id;
  if v_type = 'number' then
    if p_typed is null then
      return jsonb_build_object('question_id', p_question_id, 'choice_id', null, 'correct', false,
                                'typed', null, 'unit', null, 'value', null, 'off_part', null);
    end if;
    select c.is_correct, c.off_part into v_ok, v_off from private.check_number_answer(p_question_id, p_typed, p_unit) c;
    return jsonb_build_object('question_id', p_question_id, 'choice_id', null, 'correct', coalesce(v_ok, false),
                              'typed', p_typed, 'unit', p_unit,
                              'value', trim_scale(private.number_value(p_typed))::text,
                              'off_part', case when coalesce(v_ok, false) then null else v_off end);
  end if;
  select k.correct_choice_id into v_key from public.question_answer_keys k where k.question_id = p_question_id;
  return jsonb_build_object('question_id', p_question_id, 'choice_id', p_choice_id,
                            'correct', coalesce(p_choice_id = v_key, false));
end;
$$;
revoke all on function private.assessment_item_result(uuid, uuid, text, text) from public, anon, authenticated, service_role;

create or replace function private.grade_assessment_attempt(p_attempt_id uuid, p_status text, p_detail jsonb default '{}'::jsonb)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_at       public.assessment_attempts;
  v_results  jsonb;
  v_earned   numeric;
  v_possible numeric;
begin
  select * into v_at from public.assessment_attempts at where at.id = p_attempt_id;
  if v_at.status <> 'in_progress' then
    return;
  end if;
  if p_status not in ('submitted', 'submitted_by_timer', 'submitted_by_teacher') then
    raise exception 'mastery_lab: unknown way to end an attempt' using errcode = '22023';
  end if;

  with r as (
    select i.position, i.points,
           private.assessment_item_result(i.question_id, an.choice_id, an.typed_answer, an.typed_unit) as res
      from public.assessment_attempt_items i
      left join public.assessment_answers an on an.attempt_id = i.attempt_id and an.question_id = i.question_id
     where i.attempt_id = p_attempt_id
  )
  select coalesce(jsonb_agg(r.res || jsonb_build_object(
           'points', case when (r.res->>'correct')::boolean then r.points else 0 end)
           order by r.position), '[]'::jsonb),
         coalesce(sum(case when (r.res->>'correct')::boolean then r.points else 0 end), 0),
         coalesce(sum(r.points), 0)
    into v_results, v_earned, v_possible
    from r;

  update public.assessment_attempts at
     set status = p_status,
         submitted_at = case when p_status = 'submitted_by_timer' and at.paused_at is null
                             then least(at.deadline_at, now()) else now() end,
         paused_seconds = at.paused_seconds
                          + coalesce(ceil(extract(epoch from now() - at.paused_at))::int, 0),
         paused_at = null
   where at.id = p_attempt_id;

  insert into public.assessment_attempt_scores (attempt_id, student_id, points_earned, points_possible, score_percent, item_results)
  values (p_attempt_id, v_at.student_id, v_earned, v_possible,
          round(100 * v_earned / v_possible, 2), v_results);

  insert into public.assessment_events (attempt_id, assignment_id, student_id, kind, detail)
  values (p_attempt_id, v_at.assignment_id, v_at.student_id, 'submitted',
          jsonb_build_object('by', case p_status when 'submitted_by_timer' then 'timer'
                                                 when 'submitted_by_teacher' then 'teacher'
                                                 else 'student' end)
          || case when p_status = 'submitted_by_teacher'
                  then jsonb_build_object('teacher_id', (select auth.uid())) else '{}'::jsonb end
          || coalesce(p_detail, '{}'::jsonb));
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. What the student and the teacher see
-- -----------------------------------------------------------------------------

-- The paper: a number question says so, whether it asks for units, and what
-- was typed. Choice questions are as before.
create or replace function private.assessment_paper(p_attempt_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'position', i.position,
           'question_id', i.question_id,
           'prompt', q.prompt,
           'points', i.points,
           'answer_type', q.answer_type,
           'asks_unit', exists (select 1 from public.question_number_rules r where r.question_id = q.id and r.unit is not null),
           'choices', coalesce((select jsonb_agg(jsonb_build_object('id', ch.id, 'body', ch.body) order by o.n)
                                  from unnest(i.choice_order) with ordinality o(choice_id, n)
                                  join public.question_choices ch on ch.id = o.choice_id), '[]'::jsonb),
           'choice_id', an.choice_id,
           'typed_answer', an.typed_answer,
           'typed_unit', an.typed_unit,
           'flagged', coalesce(an.flagged, false))
           order by i.position), '[]'::jsonb)
    from public.assessment_attempt_items i
    join public.questions q on q.id = i.question_id
    left join public.assessment_answers an on an.attempt_id = i.attempt_id and an.question_id = i.question_id
   where i.attempt_id = p_attempt_id;
$$;

-- The review once answers are shown: a number question's typed answer, the
-- part that was off and the right answer. Choice questions are as before.
create or replace function public.get_assessment_result(p_attempt_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
  v_at  public.assessment_attempts;
  v_aa  public.assessment_assignments;
  v_sc  public.assessment_attempt_scores;
  v_eff record;
begin
  select * into v_at from public.assessment_attempts at where at.id = p_attempt_id and at.student_id = v_uid;
  if v_at.id is null then
    perform private.deny();
  end if;
  perform private.close_expired_assessment_attempts(v_at.assignment_id);
  select * into v_at from public.assessment_attempts at where at.id = p_attempt_id;
  select * into v_aa from public.assessment_assignments aa where aa.id = v_at.assignment_id;
  if not private.results_released(v_at.id) then
    return jsonb_build_object('status', v_at.status, 'submitted_at', v_at.submitted_at, 'released', false,
                              'results_release', v_aa.results_release, 'closes_at', v_aa.closes_at);
  end if;
  select * into v_sc from public.assessment_attempt_scores s where s.attempt_id = v_at.id;
  select * into v_eff from private.test_attempt_score(v_at.id);
  return jsonb_build_object(
    'status', v_at.status, 'submitted_at', v_at.submitted_at, 'released', true,
    'points_earned', v_eff.points_earned, 'points_possible', v_eff.points_possible, 'score_percent', v_eff.score_percent,
    'overridden', v_eff.overridden,
    'practice', v_at.practice,
    'attempt_number', v_at.attempt_number,
    'answers', case when v_aa.show_answers
                     and (v_at.practice
                          or ((private.test_answers_open(v_aa.id)
                               or (v_aa.results_release = 'manual' and v_aa.results_released_at is not null))
                              -- §7: right answers only after the class's last attempt (or once it has
                              -- closed for them). An extra attempt a teacher allows one student (8c)
                              -- doesn't hide answers they've seen; a practice retake shows them.
                              and ((v_aa.attempts_allowed is not null
                                    and private.test_attempts_used(v_aa.id, v_uid) >= v_aa.attempts_allowed)
                                   or now() >= private.test_student_close_at(v_aa.id, v_uid)))) then (
      select jsonb_agg(jsonb_build_object(
               'position', i.position,
               'prompt', q.prompt,
               'points', i.points,
               'answer_type', q.answer_type,
               'choices', coalesce((select jsonb_agg(jsonb_build_object('id', ch.id, 'body', ch.body) order by o.n)
                                      from unnest(i.choice_order) with ordinality o(choice_id, n)
                                      join public.question_choices ch on ch.id = o.choice_id), '[]'::jsonb),
               'choice_id', r.value->>'choice_id',
               'correct_choice_id', k.correct_choice_id,
               -- A number question: what was typed, the part that was off, and
               -- the right answer as practice shows it ("The answer: 0.250 M").
               'typed_answer', r.value->>'typed',
               'typed_unit', r.value->>'unit',
               'off_part', r.value->>'off_part',
               'number_answer', case when q.answer_type = 'number' then private.number_answer_shown(q.id) end,
               'correct', (r.value->>'correct')::boolean)
               order by i.position)
        from public.assessment_attempt_items i
        join public.questions q on q.id = i.question_id
        join public.question_answer_keys k on k.question_id = i.question_id
        join lateral jsonb_array_elements(v_sc.item_results) r(value)
          on (r.value->>'question_id')::uuid = i.question_id
       where i.attempt_id = v_at.id) end);
end;
$$;

-- The live view counts a typed answer as answered.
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
                                 where an.attempt_id = at.id and (an.choice_id is not null or an.typed_answer is not null)),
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

-- 6. A test-only number question's copy keeps its type and key.
create or replace function public.duplicate_assessment(p_assessment_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_role('teacher');
  v_src   public.assessments;
  v_act   public.activities;
  v_id    uuid;
  v_skill uuid;
  v_item  public.assessment_items;
  v_q     public.questions;
  v_new_q uuid;
  v_title text;
begin
  select * into v_src from public.assessments t where t.id = p_assessment_id and t.teacher_id = v_uid;
  if v_src.id is null then
    perform private.deny();
  end if;
  v_act := private.test_activity(v_src.id);
  v_title := left('Copy of ' || v_src.title, 200);
  v_id := public.create_test(v_act.course_id, v_act.unit_id, v_title, v_src.kind);

  perform private.allow_test_writes();
  update public.assessments t set
    instructions = v_src.instructions,
    instructions_html = v_src.instructions_html,
    time_limit_minutes = v_src.time_limit_minutes,
    shuffle_questions = v_src.shuffle_questions,
    shuffle_choices = v_src.shuffle_choices,
    one_at_a_time = v_src.one_at_a_time,
    allow_back = v_src.allow_back,
    calculator = v_src.calculator,
    reference_sheet_ids = v_src.reference_sheet_ids,
    results_release = v_src.results_release,
    show_answers = v_src.show_answers,
    attempt_counts = v_src.attempt_counts,
    attempts_allowed = v_src.attempts_allowed,
    attempt_wait = v_src.attempt_wait,
    code_lock_after = v_src.code_lock_after,
    updated_at = now()
   where t.id = v_id
  returning t.test_only_objective_id into v_skill;
  update public.activities a set category_id = v_act.category_id where a.assessment_id = v_id;

  for v_item in select * from public.assessment_items i where i.assessment_id = v_src.id order by i.position loop
    if v_item.kind = 'random' then
      insert into public.assessment_items (assessment_id, teacher_id, position, kind, objective_id, draw_count, points)
      values (v_id, v_uid, v_item.position, 'random', v_item.objective_id, v_item.draw_count, v_item.points);
      continue;
    end if;
    select * into v_q from public.questions q where q.id = v_item.question_id;
    if v_q.objective_id = v_src.test_only_objective_id then
      insert into public.questions (teacher_id, objective_id, prompt, status, shuffle_choices, copied_from_id, answer_type)
      values (v_uid, v_skill, v_q.prompt, v_q.status, v_q.shuffle_choices, v_q.id, v_q.answer_type)
      returning id into v_new_q;
      if v_q.answer_type = 'number' then
        perform private.copy_number_key(v_q.id, v_new_q);
      end if;
      insert into public.question_choices (question_id, body, position)
      select v_new_q, ch.body, ch.position from public.question_choices ch where ch.question_id = v_q.id;
      insert into public.question_answer_keys (question_id, correct_choice_id, explanation)
      select v_new_q, nc.id, k.explanation
        from public.question_answer_keys k
        join public.question_choices oc on oc.id = k.correct_choice_id
        join public.question_choices nc on nc.question_id = v_new_q and nc.position = oc.position
       where k.question_id = v_q.id;
    else
      v_new_q := v_q.id;
    end if;
    insert into public.assessment_items (assessment_id, teacher_id, position, kind, question_id, points)
    values (v_id, v_uid, v_item.position, 'question', v_new_q, v_item.points);
  end loop;
  return v_id;
end;
$$;
-- Results by question: a typed answer counts as answered, and a number
-- question's most common wrong answer is grouped by value (0.25 and 2.5e-1
-- are one answer), in two new columns at the end. Every other column is as
-- before.
create or replace view public.assessment_item_stats
with (security_invoker = true) as
with results as (
  select at.assignment_id, at.teacher_id, i.question_id, q.objective_id,
         (r.value->>'choice_id')::uuid as choice_id, (r.value->>'correct')::boolean as correct,
         r.value->>'typed' as typed, r.value->>'value' as typed_value
    from public.assessment_attempts at
    join public.assessment_attempt_scores sc on sc.attempt_id = at.id
    cross join lateral jsonb_array_elements(sc.item_results) r(value)
    join public.assessment_attempt_items i
      on i.attempt_id = at.id and i.question_id = (r.value->>'question_id')::uuid
    join public.questions q on q.id = i.question_id
   where at.teacher_id = (select auth.uid())
)
select r.assignment_id as assessment_assignment_id, r.teacher_id, r.question_id, r.objective_id,
       count(*)::int as on_paper,
       (count(r.choice_id) + count(r.typed))::int as answered,
       count(*) filter (where r.correct)::int as right_count,
       round(100.0 * count(*) filter (where r.correct) / count(*), 1) as share_right,
       w.choice_id as top_wrong_choice_id,
       coalesce(w.n, 0)::int as top_wrong_count,
       v.typed_value as top_wrong_value,
       coalesce(v.n, 0)::int as top_wrong_value_count
  from results r
  left join lateral (
    select r2.choice_id, count(*) as n
      from results r2
     where r2.assignment_id = r.assignment_id and r2.question_id = r.question_id
       and r2.choice_id is not null and not r2.correct
     group by r2.choice_id
     order by count(*) desc, r2.choice_id
     limit 1
  ) w on true
  left join lateral (
    select r3.typed_value, count(*) as n
      from results r3
     where r3.assignment_id = r.assignment_id and r3.question_id = r.question_id
       and r3.typed_value is not null and not r3.correct
     group by r3.typed_value
     order by count(*) desc, r3.typed_value
     limit 1
  ) v on true
 group by r.assignment_id, r.teacher_id, r.question_id, r.objective_id, w.choice_id, w.n, v.typed_value, v.n;

-- -----------------------------------------------------------------------------
-- 7. Writing a number question in the test builder
-- -----------------------------------------------------------------------------

-- Like create_test_question, for a number question.
create function public.create_test_number_question(
  p_assessment_id uuid,
  p_objective_id uuid,
  p_prompt text,
  p_number jsonb,
  p_explanation text,
  p_points numeric
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('teacher');
  v_test public.assessments;
  v_act  public.activities;
  v_obj  uuid;
  v_id   uuid;
  v_spec jsonb;
begin
  v_test := private.lock_own_test(p_assessment_id, v_uid);
  v_act := private.test_activity(v_test.id);
  if private.test_has_attempts(v_test.id) then
    raise exception 'mastery_lab: students have started this assessment, so its questions can''t change'
      using errcode = '23514';
  end if;
  v_obj := coalesce(p_objective_id, v_test.test_only_objective_id);
  if v_obj <> v_test.test_only_objective_id
     and (private.is_test_only_skill(v_obj)
          or not exists (select 1 from public.learning_objectives lo where lo.id = v_obj and lo.teacher_id = v_uid)
          or not private.skill_in_course(v_obj, v_act.course_id)) then
    perform private.deny();
  end if;
  perform 1 from public.learning_objectives lo where lo.id = v_obj for share;
  if exists (select 1 from public.learning_objectives lo where lo.id = v_obj and lo.archived_at is not null) then
    raise exception 'mastery_lab: objective is archived' using errcode = '22023';
  end if;

  perform private.allow_test_writes();
  v_spec := private.valid_number_spec(p_number);
  insert into public.questions (teacher_id, objective_id, prompt, status, answer_type)
  values (v_uid, v_obj, btrim(p_prompt), 'draft', 'number')
  returning id into v_id;
  perform private.write_number_children(v_id, v_spec, p_explanation);
  update public.questions q set status = 'active', updated_at = now() where q.id = v_id;
  perform private.assert_question_valid(v_id);

  insert into public.assessment_items (assessment_id, teacher_id, position, kind, question_id, points)
  values (v_test.id, v_uid,
          coalesce((select max(i.position) from public.assessment_items i where i.assessment_id = v_test.id), 0) + 1,
          'question', v_id, coalesce(p_points, 1));
  if v_obj <> v_test.test_only_objective_id then
    insert into public.assessment_question_holds (question_id, assessment_id, teacher_id)
    values (v_id, v_test.id, v_uid);
  end if;
  update public.assessments t set updated_at = now() where t.id = v_test.id;
  return v_id;
end;
$$;
revoke all on function public.create_test_number_question(uuid, uuid, text, jsonb, text, numeric)
  from public, anon, authenticated, service_role;
grant execute on function public.create_test_number_question(uuid, uuid, text, jsonb, text, numeric) to authenticated;

-- -----------------------------------------------------------------------------
-- 8. Practice: the most common wrong number answer, by value
-- -----------------------------------------------------------------------------

-- Reading the plain form is a pure function; the question stats view (run as
-- the teacher) uses it to group equal answers (0.25 and 2.5e-1).
grant execute on function private.number_value(text) to authenticated;

-- Two new columns at the end; every other column is as before.
create or replace view public.skill_question_stats
with (security_invoker = true) as
with answered as (
  select co.id as course_id, c.id as class_id, qr.objective_id, qr.question_id,
         qr.selected_choice_id, qr.is_correct, qr.typed_answer
    from public.question_responses qr
    join public.assignments a on a.id = qr.assignment_id
    join public.classes c on c.id = a.class_id
    join public.courses co on co.id = c.course_id
   where co.teacher_id = (select auth.uid())
     and co.school_year = private.current_school_year()
     and co.archived_at is null
     and c.archived_at is null
), totals as (
  select x.course_id, x.class_id, x.objective_id, x.question_id,
         count(*)::int as answers,
         count(*) filter (where x.is_correct)::int as correct
    from answered x
   group by grouping sets ((x.course_id, x.class_id, x.objective_id, x.question_id),
                           (x.course_id, x.objective_id, x.question_id))
), wrong as (
  select x.course_id, x.class_id, x.question_id, x.selected_choice_id, count(*)::int as picks
    from answered x
   where not x.is_correct
   group by grouping sets ((x.course_id, x.class_id, x.question_id, x.selected_choice_id),
                           (x.course_id, x.question_id, x.selected_choice_id))
), wrong_values as (
  select y.course_id, y.class_id, y.question_id, y.typed_value, count(*)::int as picks
    from (select x.course_id, x.class_id, x.question_id,
                 trim_scale(private.number_value(x.typed_answer))::text as typed_value
            from answered x
           where not x.is_correct and x.typed_answer is not null) y
   group by grouping sets ((y.course_id, y.class_id, y.question_id, y.typed_value),
                           (y.course_id, y.question_id, y.typed_value))
)
select t.course_id,
       t.class_id,
       t.objective_id,
       t.question_id,
       t.answers,
       t.correct,
       w.selected_choice_id as top_wrong_choice_id,
       coalesce(w.picks, 0) as top_wrong_picks,
       wv.typed_value as top_wrong_value,
       coalesce(wv.picks, 0) as top_wrong_value_picks
  from totals t
  left join lateral (
    select wc.selected_choice_id, wc.picks
      from wrong wc
     where wc.course_id = t.course_id
       and wc.class_id is not distinct from t.class_id
       and wc.question_id = t.question_id
     order by wc.picks desc, wc.selected_choice_id
     limit 1
  ) w on true
  left join lateral (
    select x.typed_value, x.picks
      from wrong_values x
     where x.course_id = t.course_id
       and x.class_id is not distinct from t.class_id
       and x.question_id = t.question_id
     order by x.picks desc, x.typed_value
     limit 1
  ) wv on true;
