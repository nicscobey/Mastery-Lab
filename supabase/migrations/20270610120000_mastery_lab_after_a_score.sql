-- =============================================================================
-- After a score: which skills cost points, and practicing them
-- (docs/after-score-design.md).
--
--   1. assessments: practice_missed (off), points_back (0, 25, 50 or 100% of
--      what a skill cost; 0), points_back_days (3, 7, 14 or no limit). One
--      setting for the whole quiz or test, with a course default.
--   2. missed_practice_cards: each question dealt, and its answer.
--      missed_practice_skills: each skill a student is working on, when they
--      finished it, and whether it earns points.
--   3. Students: my_missed_skills, next_missed_card, answer_missed_card,
--      my_missed_work. Teachers: assessment_missed_stats, points_back_earners.
--   4. The score that counts includes points earned back, worked out when it's
--      read: no stored score changes.
--
-- Everything starts off, so nothing changes until a teacher turns it on.
-- Deploy order: this migration first, then the app.
-- =============================================================================

alter table public.assessments
  add column practice_missed   boolean not null default false,
  add column points_back       smallint not null default 0 check (points_back in (0, 25, 50, 100)),
  add column points_back_days  smallint default 7 check (points_back_days in (3, 7, 14)),
  -- When points back was last turned on: the time to earn them never starts before it.
  add column points_back_from  timestamptz;

create function private.tg_assessments_points_back()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.points_back = 0 then
    new.points_back_from := null;
  elsif TG_OP = 'INSERT' or old.points_back = 0 then
    new.points_back_from := now();
  else
    new.points_back_from := old.points_back_from;
  end if;
  return new;
end;
$$;
create trigger assessments_points_back
  before insert or update on public.assessments
  for each row execute function private.tg_assessments_points_back();


-- As in 20270401130000, plus practicing what was missed.
create or replace FUNCTION private.builtin_course_defaults(p_kind text)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select case p_kind
    when 'assessment' then jsonb_build_object(
      'category_id', null,
      'time_limit_minutes', 30,
      'shuffle_questions', true,
      'shuffle_choices', true,
      'one_at_a_time', false,
      'allow_back', true,
      'calculator', 'off',
      'reference_sheet_ids', jsonb_build_array('periodic-table'),
      'results_release', 'on_submit',
      'show_answers', false,
      'code_lock_after', null,
      'attempt_counts', 'highest',
      'attempts_allowed', 1,
      'attempt_wait', 'none',
      'practice_missed', false,
      'points_back', 0,
      'points_back_days', 7)
    when 'practice' then jsonb_build_object(
      'category_id', null,
      'reference_sheet_ids', '[]'::jsonb,
      'calculator', 'off',
      'after_lock', 'practice',
      'full_screen', false)
    when 'lab' then jsonb_build_object(
      'category_id', null,
      'lab_grading', 'score')
    when 'video' then jsonb_build_object(
      'category_id', null,
      'tries_per_question', 2,
      'later_try_credit', 'full',
      'show_answer_after', true,
      'rewatch_with_answers', true,
      'skip_mode', 'watched',
      'max_speed', 2,
      'captions_on', true)
  end;
$function$;

create or replace FUNCTION private.clean_course_defaults(p_course_id uuid, p_kind text, p_settings jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  v_builtin jsonb := private.builtin_course_defaults(p_kind);
  v_out     jsonb := '{}'::jsonb;
  v_key     text;
  v_val     jsonb;
begin
  if v_builtin is null then
    raise exception 'mastery_lab: unknown kind of item' using errcode = '22023';
  end if;
  if p_settings is null or jsonb_typeof(p_settings) <> 'object' then
    raise exception 'mastery_lab: invalid settings' using errcode = '22023';
  end if;
  for v_key, v_val in select * from jsonb_each(p_settings) loop
    if not v_builtin ? v_key then
      raise exception 'mastery_lab: unknown setting %', v_key using errcode = '22023';
    end if;
    case v_key
      when 'category_id' then
        if jsonb_typeof(v_val) <> 'null' and not (
             jsonb_typeof(v_val) = 'string'
             and (v_val #>> '{}') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
             and exists (select 1 from public.gradebook_categories g
                          where g.id = (v_val #>> '{}')::uuid and g.course_id = p_course_id)) then
          raise exception 'mastery_lab: that category isn''t in this class' using errcode = '22023';
        end if;
      when 'time_limit_minutes' then
        if jsonb_typeof(v_val) <> 'number' or (v_val #>> '{}')::numeric <> floor((v_val #>> '{}')::numeric)
           or (v_val #>> '{}')::numeric not between 1 and 300 then
          raise exception 'mastery_lab: the time limit is 1 to 300 minutes' using errcode = '22023';
        end if;
      when 'shuffle_questions', 'shuffle_choices', 'show_answers', 'one_at_a_time', 'allow_back', 'full_screen', 'practice_missed' then
        if jsonb_typeof(v_val) <> 'boolean' then
          raise exception 'mastery_lab: invalid %', v_key using errcode = '22023';
        end if;
      when 'calculator' then
        if jsonb_typeof(v_val) <> 'string' or (v_val #>> '{}') not in ('off', 'basic', 'scientific') then
          raise exception 'mastery_lab: the calculator is off, basic or scientific' using errcode = '22023';
        end if;
      when 'code_lock_after' then
        if jsonb_typeof(v_val) <> 'null' and (jsonb_typeof(v_val) <> 'number'
             or (v_val #>> '{}')::numeric <> floor((v_val #>> '{}')::numeric)
             or (v_val #>> '{}')::numeric not between 3 and 20) then
          raise exception 'mastery_lab: lock after 3 to 20 wrong codes' using errcode = '22023';
        end if;
      when 'reference_sheet_ids' then
        if not private.valid_sheet_ids(v_val) then
          raise exception 'mastery_lab: invalid reference sheets' using errcode = '22023';
        end if;
        v_val := coalesce((select jsonb_agg(s order by first) from (
                   select s, min(o) as first from jsonb_array_elements_text(v_val) with ordinality as e(s, o) group by s) d),
                 '[]'::jsonb);
      when 'results_release' then
        if coalesce(v_val #>> '{}', '') not in ('on_submit', 'after_close', 'manual') or jsonb_typeof(v_val) <> 'string' then
          raise exception 'mastery_lab: invalid results setting' using errcode = '22023';
        end if;
      when 'attempt_counts' then
        if coalesce(v_val #>> '{}', '') not in ('highest', 'latest', 'average') or jsonb_typeof(v_val) <> 'string' then
          raise exception 'mastery_lab: invalid attempt setting' using errcode = '22023';
        end if;
      when 'attempts_allowed' then
        if jsonb_typeof(v_val) <> 'null' and (jsonb_typeof(v_val) <> 'number'
             or (v_val #>> '{}')::numeric <> floor((v_val #>> '{}')::numeric)
             or (v_val #>> '{}')::numeric not between 1 and 10) then
          raise exception 'mastery_lab: attempts are 1 to 10, or unlimited' using errcode = '22023';
        end if;
      when 'attempt_wait' then
        if coalesce(v_val #>> '{}', '') not in ('none', 'hour', 'next_day') or jsonb_typeof(v_val) <> 'string' then
          raise exception 'mastery_lab: invalid wait between attempts' using errcode = '22023';
        end if;
      when 'points_back' then
        if jsonb_typeof(v_val) <> 'number' or (v_val #>> '{}') not in ('0', '25', '50', '100') then
          raise exception 'mastery_lab: points back are none, a quarter, half or all' using errcode = '22023';
        end if;
      when 'points_back_days' then
        if jsonb_typeof(v_val) <> 'null' and (jsonb_typeof(v_val) <> 'number' or (v_val #>> '{}') not in ('3', '7', '14')) then
          raise exception 'mastery_lab: the time to earn points back is 3, 7 or 14 days, or no limit' using errcode = '22023';
        end if;
      when 'after_lock' then
        if coalesce(v_val #>> '{}', '') not in ('practice', 'closed') or jsonb_typeof(v_val) <> 'string' then
          raise exception 'mastery_lab: invalid setting for after the lock' using errcode = '22023';
        end if;
      when 'lab_grading' then
        if coalesce(v_val #>> '{}', '') not in ('score', 'completion') or jsonb_typeof(v_val) <> 'string' then
          raise exception 'mastery_lab: invalid lab grading' using errcode = '22023';
        end if;
      when 'tries_per_question', 'later_try_credit', 'show_answer_after', 'rewatch_with_answers',
           'skip_mode', 'max_speed', 'captions_on' then
        perform private.check_video_setting(v_key, v_val);
      else
        raise exception 'mastery_lab: unknown setting %', v_key using errcode = '22023';
    end case;
    v_out := v_out || jsonb_build_object(v_key, v_val);
  end loop;
  return v_out;
end;
$function$;

create or replace function private.apply_test_defaults(p_assessment_id uuid, p_set jsonb)
returns void
language sql
set search_path = ''
as $$
  update public.assessments t
     set time_limit_minutes  = (p_set ->> 'time_limit_minutes')::integer,
         shuffle_questions   = (p_set ->> 'shuffle_questions')::boolean,
         shuffle_choices     = (p_set ->> 'shuffle_choices')::boolean,
         one_at_a_time       = (p_set ->> 'one_at_a_time')::boolean,
         allow_back          = (p_set ->> 'allow_back')::boolean,
         calculator          = p_set ->> 'calculator',
         reference_sheet_ids = array(select jsonb_array_elements_text(p_set -> 'reference_sheet_ids')),
         results_release     = p_set ->> 'results_release',
         show_answers        = (p_set ->> 'show_answers')::boolean,
         code_lock_after     = (p_set ->> 'code_lock_after')::smallint,
         attempt_counts      = p_set ->> 'attempt_counts',
         attempts_allowed    = (p_set ->> 'attempts_allowed')::integer,
         attempt_wait        = coalesce(p_set ->> 'attempt_wait', 'none'),
         practice_missed     = coalesce((p_set ->> 'practice_missed')::boolean, false),
         points_back         = coalesce((p_set ->> 'points_back')::smallint, 0),
         points_back_days    = (p_set ->> 'points_back_days')::smallint
   where t.id = p_assessment_id;
$$;

-- As in 20270521120000, plus the three settings (on open work too: they matter once scores are out).
create or replace function public.save_assessment_settings(p_assessment_id uuid, p_settings jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_role('teacher');
  v_test  public.assessments;
  v_key   text;
  v_val   jsonb;
  v_text  text;
  v_clean jsonb;
  v_act   public.activities;
begin
  v_test := private.lock_own_test(p_assessment_id, v_uid);
  v_act := private.test_activity(v_test.id);
  if p_settings is null or jsonb_typeof(p_settings) <> 'object' or p_settings = '{}'::jsonb then
    raise exception 'mastery_lab: invalid settings' using errcode = '22023';
  end if;
  for v_key, v_val in select * from jsonb_each(p_settings) loop
    case v_key
      when 'title' then
        v_text := btrim(regexp_replace(coalesce(v_val #>> '{}', ''), '\s+', ' ', 'g'));
        if jsonb_typeof(v_val) <> 'string' or char_length(v_text) not between 1 and 200 then
          raise exception 'mastery_lab: a name is 1 to 200 characters' using errcode = '22023';
        end if;
        update public.assessments t set title = v_text where t.id = v_test.id;
      when 'instructions_html' then
        if jsonb_typeof(v_val) not in ('string', 'null') or char_length(coalesce(v_val #>> '{}', '')) > 20000 then
          raise exception 'mastery_lab: keep the instructions shorter' using errcode = '22023';
        end if;
        update public.assessments t set instructions_html = nullif(btrim(coalesce(v_val #>> '{}', '')), '') where t.id = v_test.id;
      when 'paper_upload_minutes' then
        if v_val <> 'null'::jsonb and (jsonb_typeof(v_val) <> 'number' or (v_val #>> '{}') !~ '^[0-9]{1,3}$' or (v_val #>> '{}')::integer not between 1 and 120) then
          raise exception 'mastery_lab: time to upload is from 1 to 120 minutes' using errcode = '22023';
        end if;
        update public.assessments t set paper_upload_minutes = (v_val #>> '{}')::smallint where t.id = v_test.id;
      when 'time_limit_minutes', 'shuffle_questions', 'shuffle_choices', 'one_at_a_time', 'allow_back',
           'calculator', 'reference_sheet_ids', 'results_release', 'show_answers', 'code_lock_after',
           'practice_missed', 'points_back', 'points_back_days' then
        v_clean := private.clean_course_defaults(v_act.course_id, 'assessment', jsonb_build_object(v_key, v_val));
        v_val := v_clean -> v_key;
        if v_key in ('time_limit_minutes', 'shuffle_questions', 'shuffle_choices', 'one_at_a_time', 'allow_back')
           and (to_jsonb(v_test) -> v_key) is distinct from v_val
           and private.test_has_attempts(v_test.id) then
          raise exception 'mastery_lab: students have started this assessment, so how its paper is built can''t change'
            using errcode = '23514';
        end if;
        update public.assessments t
           set time_limit_minutes  = case when v_key = 'time_limit_minutes' then (v_val #>> '{}')::integer else t.time_limit_minutes end,
               shuffle_questions   = case when v_key = 'shuffle_questions' then (v_val #>> '{}')::boolean else t.shuffle_questions end,
               shuffle_choices     = case when v_key = 'shuffle_choices' then (v_val #>> '{}')::boolean else t.shuffle_choices end,
               one_at_a_time       = case when v_key = 'one_at_a_time' then (v_val #>> '{}')::boolean else t.one_at_a_time end,
               allow_back          = case when v_key = 'allow_back' then (v_val #>> '{}')::boolean else t.allow_back end,
               calculator          = case when v_key = 'calculator' then v_val #>> '{}' else t.calculator end,
               reference_sheet_ids = case when v_key = 'reference_sheet_ids'
                                          then array(select jsonb_array_elements_text(v_val)) else t.reference_sheet_ids end,
               results_release     = case when v_key = 'results_release' then v_val #>> '{}' else t.results_release end,
               show_answers        = case when v_key = 'show_answers' then (v_val #>> '{}')::boolean else t.show_answers end,
               code_lock_after     = case when v_key = 'code_lock_after' then (v_val #>> '{}')::smallint else t.code_lock_after end,
               practice_missed     = case when v_key = 'practice_missed' then (v_val #>> '{}')::boolean else t.practice_missed end,
               points_back         = case when v_key = 'points_back' then (v_val #>> '{}')::smallint else t.points_back end,
               points_back_days    = case when v_key = 'points_back_days' then (v_val #>> '{}')::smallint else t.points_back_days end
         where t.id = v_test.id;
        -- These change grades, so each period that has opened keeps a record.
        if v_key in ('points_back', 'points_back_days') and (to_jsonb(v_test) -> v_key) is distinct from v_val then
          insert into public.assessment_assignment_changes (assignment_id, teacher_id, kind, before, after, changed_by)
          select aa.id, v_uid, 'settings', jsonb_build_object(v_key, to_jsonb(v_test) -> v_key), jsonb_build_object(v_key, v_val), v_uid
            from public.assessment_assignments aa where aa.assessment_id = v_test.id and aa.opens_at <= now();
        end if;
      else
        raise exception 'mastery_lab: unknown setting %', v_key using errcode = '22023';
    end case;
  end loop;
  update public.assessments t set updated_at = now() where t.id = v_test.id;
end;
$$;

-- As in 20270520120000, copying the three settings too.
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
    paper_upload_minutes = v_src.paper_upload_minutes,
    practice_missed = v_src.practice_missed,
    points_back = v_src.points_back,
    points_back_days = v_src.points_back_days,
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
      if v_q.answer_type not in ('choice', 'number') then
        perform private.copy_choices_key(v_q.id, v_new_q);
      end if;
    else
      v_new_q := v_q.id;
    end if;
    insert into public.assessment_items (assessment_id, teacher_id, position, kind, question_id, points)
    values (v_id, v_uid, v_item.position, 'question', v_new_q, v_item.points);
  end loop;
  return v_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- The practice
-- -----------------------------------------------------------------------------

create table public.missed_practice_cards (
  id             uuid primary key default gen_random_uuid(),
  assignment_id  uuid not null,
  class_id       uuid not null,
  teacher_id     uuid not null,
  student_id     uuid not null references public.profiles (id) on delete restrict,
  objective_id   uuid not null references public.learning_objectives (id) on delete restrict,
  question_id    uuid not null,
  choice_order   uuid[],
  issued_at      timestamptz not null default clock_timestamp(),
  answered_at    timestamptz,
  is_correct     boolean,
  answer         jsonb,
  -- They switched away while it was showing: it counts for nothing.
  swapped_at     timestamptz,
  constraint missed_practice_cards_assignment_fk foreign key (assignment_id, class_id, teacher_id)
    references public.assessment_assignments (id, class_id, teacher_id) on delete cascade,
  constraint missed_practice_cards_question_fk foreign key (question_id)
    references public.questions (id) on delete restrict,
  constraint missed_practice_cards_answered check (
    (answered_at is null) = (is_correct is null) and (answered_at is null) = (answer is null)
    and not (answered_at is not null and swapped_at is not null))
);
create index missed_practice_cards_mine_idx on public.missed_practice_cards (assignment_id, student_id, objective_id, issued_at desc);
create index missed_practice_cards_student_idx on public.missed_practice_cards (student_id, question_id);
create index missed_practice_cards_question_idx on public.missed_practice_cards (question_id);
create index missed_practice_cards_objective_idx on public.missed_practice_cards (objective_id);
create index missed_practice_cards_teacher_idx on public.missed_practice_cards (teacher_id);
create index missed_practice_cards_class_idx on public.missed_practice_cards (class_id);
-- One question on screen at a time in each skill.
create unique index missed_practice_cards_current_key on public.missed_practice_cards (assignment_id, student_id, objective_id)
  where answered_at is null and swapped_at is null;

create table public.missed_practice_skills (
  assignment_id  uuid not null,
  class_id       uuid not null,
  teacher_id     uuid not null,
  student_id     uuid not null references public.profiles (id) on delete restrict,
  objective_id   uuid not null references public.learning_objectives (id) on delete restrict,
  started_at     timestamptz not null default clock_timestamp(),
  -- Once finished, always finished.
  finished_at    timestamptz,
  -- When this student's score came out, as known when they finished: the time to earn points starts there.
  scores_out_at  timestamptz,
  -- False when the semester was already closed: practice only.
  earns          boolean not null default true,
  -- With these answers, the skill meets the same rule as in practice.
  is_proficient  boolean not null default false,
  primary key (assignment_id, student_id, objective_id),
  constraint missed_practice_skills_assignment_fk foreign key (assignment_id, class_id, teacher_id)
    references public.assessment_assignments (id, class_id, teacher_id) on delete cascade,
  constraint missed_practice_skills_finished check ((finished_at is null) = (scores_out_at is null))
);
create index missed_practice_skills_student_idx on public.missed_practice_skills (student_id);
create index missed_practice_skills_objective_idx on public.missed_practice_skills (objective_id);
create index missed_practice_skills_teacher_idx on public.missed_practice_skills (teacher_id);
create index missed_practice_skills_class_idx on public.missed_practice_skills (class_id);

alter table public.missed_practice_cards enable row level security;
alter table public.missed_practice_skills enable row level security;
revoke all on public.missed_practice_cards, public.missed_practice_skills from public, anon, authenticated, service_role;
grant select on public.missed_practice_cards, public.missed_practice_skills to authenticated;
create policy missed_practice_cards_select on public.missed_practice_cards
  for select to authenticated using (student_id = (select auth.uid()) or teacher_id = (select auth.uid()));
create policy missed_practice_skills_select on public.missed_practice_skills
  for select to authenticated using (student_id = (select auth.uid()) or teacher_id = (select auth.uid()));
-- Like every table with a student (20270228120000).
create policy leave_out_test_student on public.missed_practice_cards as restrictive for select to authenticated
  using (student_id is null or student_id <> all ((select private.left_out_students())::uuid[]));
create policy leave_out_test_student on public.missed_practice_skills as restrictive for select to authenticated
  using (student_id is null or student_id <> all ((select private.left_out_students())::uuid[]));

-- What each skill cost on one graded paper. "Only on this assessment"
-- questions have no skill to practice: they come back with is_skill false.
create function private.missed_skills(p_attempt_id uuid)
returns table (objective_id uuid, is_skill boolean, lost numeric, possible numeric, missed integer[], questions integer)
language sql
stable
set search_path = ''
as $$
  select q.objective_id, lo.kind = 'skill',
         sum(greatest(i.points - x.earned, 0)), sum(i.points),
         coalesce(array_agg(i.position order by i.position) filter (where x.earned < i.points), '{}'),
         count(*)::int
    from public.assessment_attempt_items i
    join public.questions q on q.id = i.question_id
    join public.learning_objectives lo on lo.id = q.objective_id
    join public.assessment_attempt_scores sc on sc.attempt_id = i.attempt_id
    join lateral jsonb_array_elements(sc.item_results) r(value) on (r.value ->> 'question_id')::uuid = i.question_id
    cross join lateral (select coalesce((r.value ->> 'points')::numeric,
                                        case when (r.value ->> 'correct')::boolean then i.points else 0 end) as earned) x
   where i.attempt_id = p_attempt_id
   group by q.objective_id, lo.kind;
$$;

-- When a student's score came out: the latest of handing in, the sharing
-- rule, and the teacher's last answer graded. Call once it's out.
create function private.scores_out_at(p_attempt_id uuid)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select least(now(), greatest(
           at.submitted_at,
           (select max(g.graded_at) from public.assessment_answer_grades g where g.attempt_id = at.id),
           case when aa.results_released_at is not null then aa.results_released_at
                when aa.results_release = 'after_close'
                then greatest(private.test_results_close(aa.id), private.test_student_results_close(aa.id, at.student_id)) end))
    from public.assessment_attempts at
    join public.assessment_assignments aa on aa.id = at.assignment_id
   where at.id = p_attempt_id;
$$;

-- The last minute to earn points back, 11:59 PM in the school's time zone
-- (null: no limit). Turning points back on later starts the time then.
create function private.points_back_until(p_teacher_id uuid, p_out timestamptz, p_from timestamptz, p_days integer)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select case when p_days is not null then
           ((greatest(p_out, p_from) at time zone z.tz)::date + p_days + time '23:59') at time zone z.tz end
    from (select coalesce((select sc.time_zone from public.school_calendars sc
                            where sc.teacher_id = p_teacher_id order by sc.school_year desc limit 1),
                          'America/Los_Angeles') as tz) z;
$$;

-- The teacher typed this student's score over the real one in Grades.
create function private.score_typed_over(p_assignment_id uuid, p_student_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from public.assessment_assignments aa
                   join public.activities a on a.assessment_id = aa.assessment_id
                   join public.score_changes sc on sc.activity_id = a.id and sc.student_id = p_student_id and sc.kind = 'set'
                  where aa.id = p_assignment_id);
$$;

-- Points this paper has earned back: the share of what each finished skill
-- cost. None on a score the teacher set, or on work that isn't graded. For
-- the student, their teacher or the system, as test_attempt_score.
create function private.points_back(p_attempt_id uuid)
returns numeric
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v record;
begin
  select at.id, at.assignment_id, at.student_id, aa.teacher_id, t.points_back, t.points_back_days, t.points_back_from into v
    from public.assessment_attempts at
    join public.assessment_assignments aa on aa.id = at.assignment_id
    join public.assessments t on t.id = aa.assessment_id
   where at.id = p_attempt_id and aa.graded and t.points_back > 0
     and (at.student_id = (select auth.uid()) or aa.teacher_id = (select auth.uid()) or (select auth.uid()) is null);
  if v.id is null
     or not exists (select 1 from public.missed_practice_skills s
                     where s.assignment_id = v.assignment_id and s.student_id = v.student_id and s.finished_at is not null)
     or (select o.score_percent from public.assessment_score_overrides o
          where o.attempt_id = v.id order by o.id desc limit 1) is not null
     or private.score_typed_over(v.assignment_id, v.student_id) then
    return 0;
  end if;
  return coalesce((
    select sum(round(m.lost * v.points_back / 100, 2))
      from public.missed_practice_skills s
      join private.missed_skills(v.id) m on m.objective_id = s.objective_id and m.is_skill
     where s.assignment_id = v.assignment_id and s.student_id = v.student_id and s.finished_at is not null and s.earns
       and s.finished_at <= coalesce(private.points_back_until(v.teacher_id, s.scores_out_at, v.points_back_from, v.points_back_days),
                                     'infinity'::timestamptz)), 0);
end;
$$;

-- Questions a student can practice a skill with here: active, answered on
-- screen, not held for a quiz or test, never this assessment's own, and never
-- one that was on a paper of theirs.
create function private.missed_pool(p_assignment_id uuid, p_student_id uuid, p_objective_id uuid)
returns setof uuid
language sql
stable
set search_path = ''
as $$
  select q.id
    from public.questions q
   where q.objective_id = p_objective_id and q.status = 'active' and private.checks_itself(q.answer_type)
     and not exists (select 1 from public.assessment_items i
                       join public.assessment_assignments aa on aa.assessment_id = i.assessment_id
                      where aa.id = p_assignment_id and i.question_id = q.id)
     and not exists (select 1 from public.assessment_attempt_items i
                       join public.assessment_attempts at on at.id = i.attempt_id
                      where at.assignment_id = p_assignment_id and at.student_id = p_student_id and i.question_id = q.id)
     and not private.question_held(q.id);
$$;

-- The latest answer on each different question, newest first, up to five.
create function private.missed_marks(p_assignment_id uuid, p_student_id uuid, p_objective_id uuid)
returns boolean[]
language sql
stable
set search_path = ''
as $$
  select coalesce(array_agg(y.is_correct order by y.answered_at desc, y.id), '{}')
    from (select x.* from (
            select distinct on (c.question_id) c.id, c.is_correct, c.answered_at
              from public.missed_practice_cards c
             where c.assignment_id = p_assignment_id and c.student_id = p_student_id and c.objective_id = p_objective_id
               and c.answered_at is not null
             order by c.question_id, c.answered_at desc, c.id) x
           order by x.answered_at desc, x.id limit 5) y;
$$;

-- Proficient by practice's own rule (10 different questions, 9 of the last 10
-- and 4 of the last 5 right), counting every answer in the class on the skill.
create function private.missed_proficient(p_class_id uuid, p_student_id uuid, p_objective_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  with given as (
    select qr.question_id, qr.is_correct, qr.answered_at
      from public.question_responses qr
      join public.assignments a on a.id = qr.assignment_id
      join public.classes c on c.id = a.class_id
     where qr.student_id = p_student_id and qr.objective_id = p_objective_id
       and c.course_id = (select k.course_id from public.classes k where k.id = p_class_id)
    union all
    select mc.question_id, mc.is_correct, mc.answered_at
      from public.missed_practice_cards mc
      join public.classes c on c.id = mc.class_id
     where mc.student_id = p_student_id and mc.objective_id = p_objective_id and mc.answered_at is not null
       and c.course_id = (select k.course_id from public.classes k where k.id = p_class_id)
  ), latest as (
    select distinct on (g.question_id) g.question_id, g.is_correct, g.answered_at from given g order by g.question_id, g.answered_at desc
  ), ranked as (
    select l.is_correct, row_number() over (order by l.answered_at desc, l.question_id) as n from latest l
  )
  select count(*) >= 10 and count(*) filter (where n <= 10 and is_correct) >= 9 and count(*) filter (where n <= 5 and is_correct) >= 4
    from ranked;
$$;

-- The caller's paper that counts, once its score is out (null otherwise).
create function private.my_missed_attempt(p_assignment_id uuid, p_student_id uuid)
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not exists (select 1 from public.assessment_assignments aa
                   join public.assessments t on t.id = aa.assessment_id
                   join public.classes c on c.id = aa.class_id
                   join public.class_enrollments e on e.class_id = aa.class_id and e.student_id = p_student_id and e.status = 'active'
                  where aa.id = p_assignment_id and aa.archived_at is null and t.archived_at is null and c.archived_at is null) then
    return null;
  end if;
  v_id := private.test_counted_attempt(p_assignment_id, p_student_id);
  return case when v_id is not null and private.results_released(v_id) then v_id end;
end;
$$;

-- What the result page shows about the caller's score: each skill that cost
-- points, most first, with where its practice stands. Null when there's no
-- score to look at yet, or no paper behind it (a score typed for paper).
create function public.my_missed_skills(p_assignment_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := private.require_role('student');
  v_attempt uuid := private.my_missed_attempt(p_assignment_id, v_uid);
  v_aa      public.assessment_assignments;
  v_t       public.assessments;
  v_set     boolean;
  v_until   timestamptz;
  v_shown   boolean;
  v_share   integer;
  v_score   record;
begin
  if v_attempt is null
     or not exists (select 1 from public.assessment_attempt_items i where i.attempt_id = v_attempt) then
    return null;
  end if;
  select * into v_aa from public.assessment_assignments aa where aa.id = p_assignment_id;
  select * into v_t from public.assessments t where t.id = v_aa.assessment_id;
  -- A score the teacher set stands: practice can't add to it.
  select g.overridden or private.score_typed_over(p_assignment_id, v_uid) into v_set from private.test_attempt_score(v_attempt) g;
  v_share := case when v_t.practice_missed and v_aa.graded and not coalesce(v_set, false)
                       and not exists (select 1 from public.excused_work ew join public.activities a on a.id = ew.activity_id
                                        where a.assessment_id = v_t.id and ew.student_id = v_uid)
                  then v_t.points_back else 0 end;
  if v_share > 0 then
    v_until := private.points_back_until(v_aa.teacher_id, private.scores_out_at(v_attempt), v_t.points_back_from, v_t.points_back_days);
  end if;
  v_shown := private.attempt_answers_shown(v_attempt);
  select * into v_score from private.test_counted_score(p_assignment_id, v_uid);
  return jsonb_build_object(
    'practice', v_t.practice_missed,
    'busy', exists (select 1 from public.assessment_attempts at
                     where at.assignment_id = p_assignment_id and at.student_id = v_uid and at.status = 'in_progress'),
    'share', v_share,
    'until', v_until,
    'open', v_share > 0 and (v_until is null or now() <= v_until) and not private.test_term_closed(p_assignment_id),
    'back', private.points_back(v_attempt),
    'points_earned', v_score.points_earned, 'points_possible', v_score.points_possible, 'score_percent', v_score.score_percent,
    'other_lost', (select coalesce(sum(m.lost), 0) from private.missed_skills(v_attempt) m where not m.is_skill),
    'skills', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', m.objective_id, 'title', lo.title, 'lost', m.lost, 'possible', m.possible,
               'missed', cardinality(m.missed), 'questions', m.questions,
               -- Which questions: only once their answers are shown.
               'positions', case when v_shown then to_jsonb(m.missed) end,
               'ready', (select count(*) from (select 1 from private.missed_pool(p_assignment_id, v_uid, m.objective_id) limit 5) p) >= 5,
               'marks', to_jsonb(private.missed_marks(p_assignment_id, v_uid, m.objective_id)),
               'started', s.student_id is not null,
               'finished', s.finished_at is not null,
               'worth', round(m.lost * v_share / 100, 2),
               'earned', s.finished_at is not null and s.earns and v_share > 0
                         and s.finished_at <= coalesce(private.points_back_until(v_aa.teacher_id, s.scores_out_at, v_t.points_back_from,
                                                                                 v_t.points_back_days), 'infinity'::timestamptz))
               order by m.lost desc, lo.title)
        from private.missed_skills(v_attempt) m
        join public.learning_objectives lo on lo.id = m.objective_id
        left join public.missed_practice_skills s
               on s.assignment_id = p_assignment_id and s.student_id = v_uid and s.objective_id = m.objective_id
       where m.is_skill and m.lost > 0), '[]'::jsonb),
    -- The skills with nothing to practice, by name.
    'clean', coalesce((
      select jsonb_agg(lo.title order by lo.title)
        from private.missed_skills(v_attempt) m join public.learning_objectives lo on lo.id = m.objective_id
       where m.is_skill and m.lost = 0), '[]'::jsonb));
end;
$$;

-- The semester this assessment counts in is closed for the class.
create function private.test_term_closed(p_assignment_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1 from public.assessment_assignments aa
      join public.classes c on c.id = aa.class_id
      cross join lateral private.item_terms(c.course_id, private.terms_of(c.course_id)) it
     where aa.id = p_assignment_id and it.item_id = aa.id
       and (private.is_closed(c.course_id, it.term) or private.is_closed(c.course_id, it.part)));
$$;

-- Checks a practice may go on, and says which paper it's for.
create function private.require_missed_practice(p_assignment_id uuid, p_student_id uuid, p_objective_id uuid)
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  v_attempt uuid := private.my_missed_attempt(p_assignment_id, p_student_id);
begin
  if v_attempt is null then
    perform private.deny();
  end if;
  if not (select t.practice_missed from public.assessments t join public.assessment_assignments aa on aa.assessment_id = t.id
           where aa.id = p_assignment_id) then
    raise exception 'mastery_lab: this practice isn''t open' using errcode = '22023';
  end if;
  if exists (select 1 from public.assessment_attempts at
              where at.assignment_id = p_assignment_id and at.student_id = p_student_id and at.status = 'in_progress') then
    raise exception 'mastery_lab: finish your attempt first, then practice' using errcode = '22023';
  end if;
  if not exists (select 1 from private.missed_skills(v_attempt) m
                  where m.objective_id = p_objective_id and m.is_skill and m.lost > 0) then
    perform private.deny();
  end if;
  return v_attempt;
end;
$$;

-- The question on screen in this skill, or a new one. p_swap: they switched
-- away (or opened the page again), so the one on screen counts for nothing.
create function public.next_missed_card(p_assignment_id uuid, p_objective_id uuid, p_swap boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid      uuid := private.require_role('student');
  v_aa       public.assessment_assignments;
  v_card     uuid;
  v_question uuid;
  v_shuffle  boolean;
begin
  perform private.require_missed_practice(p_assignment_id, v_uid, p_objective_id);
  perform private.lock_student(p_assignment_id, v_uid);
  select * into v_aa from public.assessment_assignments aa where aa.id = p_assignment_id;

  if coalesce(p_swap, false) then
    update public.missed_practice_cards c set swapped_at = clock_timestamp()
     where c.assignment_id = p_assignment_id and c.student_id = v_uid and c.objective_id = p_objective_id
       and c.answered_at is null and c.swapped_at is null;
  end if;
  select c.id into v_card from public.missed_practice_cards c
   where c.assignment_id = p_assignment_id and c.student_id = v_uid and c.objective_id = p_objective_id
     and c.answered_at is null and c.swapped_at is null;

  if v_card is null then
    if (select count(*) from (select 1 from private.missed_pool(p_assignment_id, v_uid, p_objective_id) limit 5) p) < 5 then
      raise exception 'mastery_lab: there aren''t enough questions to practice this skill yet' using errcode = '22023';
    end if;
    -- New ones first, then the ones missed last time, then the longest ago; never one of the last four if there's another.
    select x.id into v_question
      from (
        select p.id, l.answered_at, l.is_correct, l.issued_at,
               p.id in (select r.question_id from public.missed_practice_cards r
                         where r.assignment_id = p_assignment_id and r.student_id = v_uid and r.objective_id = p_objective_id
                         order by r.issued_at desc limit 4) as recent
          from private.missed_pool(p_assignment_id, v_uid, p_objective_id) p(id)
          left join lateral (
            select c.answered_at, c.is_correct, c.issued_at from public.missed_practice_cards c
             where c.assignment_id = p_assignment_id and c.student_id = v_uid and c.question_id = p.id
             order by c.issued_at desc limit 1) l on true
      ) x
     order by x.recent,
              case when x.issued_at is null then 0 when x.answered_at is null then 1 when not x.is_correct then 2 else 3 end,
              case when x.issued_at is null then random() end, x.issued_at, x.id
     limit 1;
    select q.shuffle_choices into v_shuffle from public.questions q where q.id = v_question and q.status = 'active' for no key update;
    if not found then
      raise exception 'mastery_lab: could not deal a question (they changed just now); try again' using errcode = '40001';
    end if;
    update public.questions q set first_issued_at = clock_timestamp() where q.id = v_question and q.first_issued_at is null;
    insert into public.missed_practice_cards (assignment_id, class_id, teacher_id, student_id, objective_id, question_id, choice_order)
    values (p_assignment_id, v_aa.class_id, v_aa.teacher_id, v_uid, p_objective_id, v_question,
            (select array_agg(ch.id order by case when v_shuffle then random() end, ch.position)
               from public.question_choices ch where ch.question_id = v_question))
    returning id into v_card;
  end if;

  -- The same shape as a practice card (private.card_payload).
  return (
    select jsonb_build_object(
      'item_id', c.id, 'objective_id', c.objective_id, 'dealt_at', c.issued_at,
      'prompt', q.prompt, 'prompt_html', q.prompt_html, 'answer_type', q.answer_type,
      'blanks', case when q.answer_type = 'blanks' then private.blank_layout(q.id, c.id::text) end,
      'ask', private.question_ask(q.id, q.answer_type, c.id::text),
      'asks_unit', exists (select 1 from public.question_number_rules r where r.question_id = q.id and r.unit is not null),
      'choices', (select jsonb_agg(jsonb_build_object('id', ch.id, 'body', ch.body, 'body_html', ch.body_html)
                                   order by array_position(c.choice_order, ch.id))
                    from public.question_choices ch where ch.question_id = q.id))
      from public.missed_practice_cards c join public.questions q on q.id = c.question_id
     where c.id = v_card);
end;
$$;

-- Checks one whole answer as practice does (record_practice_answer) and says
-- what practice says about it. Refuses an answer that doesn't fit.
create function private.check_whole_answer(p_question_id uuid, p_choice_id uuid, p_typed text, p_unit text,
                                           p_choice_ids uuid[], p_blanks text[], p_given jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_type  text;
  v_key   public.question_answer_keys;
  v_ok    boolean;
  v_off   text;
  v_multi record;
  v_blank record;
  v_spec  jsonb;
  v_given jsonb;
  v_out   jsonb := '{}'::jsonb;
begin
  select q.answer_type into v_type from public.questions q where q.id = p_question_id;
  select * into v_key from public.question_answer_keys k where k.question_id = p_question_id;
  if (p_choice_id is not null) <> (v_type = 'choice') or (p_typed is not null) <> (v_type = 'number')
     or (p_choice_ids is not null) <> (v_type = 'choices') or (p_blanks is not null) <> (v_type = 'blanks')
     or (p_given is not null) <> private.is_placed(v_type) then
    raise exception 'mastery_lab: that answer doesn''t fit this question' using errcode = '22023';
  end if;
  if v_type = 'choice' then
    if not exists (select 1 from public.question_choices ch where ch.question_id = p_question_id and ch.id = p_choice_id) then
      raise exception 'mastery_lab: invalid choice' using errcode = '22023';
    end if;
    v_ok := p_choice_id = v_key.correct_choice_id;
    v_out := jsonb_build_object('correct_choice_id', v_key.correct_choice_id);
  elsif v_type = 'number' then
    select c.is_correct, c.off_part into v_ok, v_off from private.check_number_answer(p_question_id, p_typed, p_unit) c;
    v_out := jsonb_build_object('off_part', v_off, 'number_answer', private.number_answer_shown(p_question_id));
  elsif v_type = 'choices' then
    select * into v_multi from private.check_choices_answer(p_question_id, p_choice_ids);
    v_ok := v_multi.is_correct;
    v_out := jsonb_build_object('correct_choice_ids', private.right_choice_ids(p_question_id), 'right_ticked', v_multi.right_ticked,
                                'wrong_ticked', v_multi.wrong_ticked, 'right_total', v_multi.right_total);
  elsif v_type = 'blanks' then
    if exists (select 1 from unnest(p_blanks) x where private.blank_text(x) = '') then
      raise exception 'mastery_lab: fill in every blank, then check your answer' using errcode = '22023';
    end if;
    select * into v_blank from private.check_blanks_answer(p_question_id, p_blanks);
    v_ok := v_blank.is_correct;
    v_out := jsonb_build_object('blank_results', to_jsonb(v_blank.results), 'blanks_shown', private.blanks_shown(p_question_id));
  elsif private.is_placed(v_type) then
    select s.spec into v_spec from public.question_specs s where s.question_id = p_question_id;
    v_given := private.valid_placed(v_type, v_spec, p_given);
    if v_given is null or not private.placed_whole(v_type, v_spec, v_given) then
      raise exception 'mastery_lab: finish your answer, then check it' using errcode = '22023';
    end if;
    select c.is_correct into v_ok from private.check_placed(v_type, v_spec, v_given) c;
    v_out := jsonb_build_object('placed', private.placed_marks(p_question_id, v_type, v_given));
  else
    raise exception 'mastery_lab: that question isn''t for practice' using errcode = '22023';
  end if;
  return v_out || jsonb_build_object('is_correct', coalesce(v_ok, false), 'answer_type', v_type,
    'choice_feedback', private.picked_feedback(p_question_id, coalesce(p_choice_ids, array[p_choice_id])),
    'explanation', v_key.explanation, 'explanation_html', v_key.explanation_html);
end;
$$;

-- Answers the question on screen: whether it was right, and where the skill
-- stands. Four of the last five right finishes a skill.
create function public.answer_missed_card(p_card_id uuid, p_choice_id uuid default null, p_typed text default null, p_unit text default null,
                                          p_choice_ids uuid[] default null, p_blanks text[] default null, p_given jsonb default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := private.require_role('student');
  v_card    public.missed_practice_cards;
  v_attempt uuid;
  v_unit    text := nullif(regexp_replace(btrim(coalesce(p_unit, '')), '\s+', ' ', 'g'), '');
  v_said    jsonb;
  v_marks   boolean[];
  v_done    boolean;
  v_new     boolean := false;
  v_before  numeric;
begin
  select * into v_card from public.missed_practice_cards c where c.id = p_card_id and c.student_id = v_uid;
  if v_card.id is null then
    perform private.deny();
  end if;
  v_attempt := private.require_missed_practice(v_card.assignment_id, v_uid, v_card.objective_id);
  perform private.lock_student(v_card.assignment_id, v_uid);
  select * into v_card from public.missed_practice_cards c where c.id = p_card_id for update;
  if v_card.answered_at is not null then
    raise exception 'mastery_lab: this question has already been answered' using errcode = '22023';
  end if;
  if v_card.swapped_at is not null then
    raise exception 'mastery_lab: this question was swapped for another because you switched away' using errcode = '22023';
  end if;
  v_said := private.check_whole_answer(v_card.question_id, p_choice_id, p_typed, v_unit, p_choice_ids, p_blanks, p_given);

  update public.missed_practice_cards c
     set answered_at = clock_timestamp(), is_correct = (v_said ->> 'is_correct')::boolean,
         answer = jsonb_strip_nulls(jsonb_build_object('choice_id', p_choice_id, 'typed', p_typed, 'unit', v_unit,
                                                       'choice_ids', to_jsonb(p_choice_ids), 'blanks', to_jsonb(p_blanks), 'given', p_given))
   where c.id = v_card.id;
  insert into public.missed_practice_skills (assignment_id, class_id, teacher_id, student_id, objective_id)
  values (v_card.assignment_id, v_card.class_id, v_card.teacher_id, v_uid, v_card.objective_id)
  on conflict (assignment_id, student_id, objective_id) do nothing;

  v_before := private.points_back(v_attempt);
  v_marks := private.missed_marks(v_card.assignment_id, v_uid, v_card.objective_id);
  v_done := cardinality(array_positions(v_marks, true)) >= 4;
  if v_done then
    update public.missed_practice_skills s
       set finished_at = clock_timestamp(), scores_out_at = private.scores_out_at(v_attempt),
           earns = not private.test_term_closed(v_card.assignment_id)
     where s.assignment_id = v_card.assignment_id and s.student_id = v_uid and s.objective_id = v_card.objective_id
       and s.finished_at is null;
    v_new := found;
  end if;
  update public.missed_practice_skills s
     set is_proficient = private.missed_proficient(v_card.class_id, v_uid, v_card.objective_id)
   where s.assignment_id = v_card.assignment_id and s.student_id = v_uid and s.objective_id = v_card.objective_id;

  return v_said || jsonb_build_object(
    'marks', to_jsonb(v_marks),
    'finished', (select s.finished_at is not null from public.missed_practice_skills s
                  where s.assignment_id = v_card.assignment_id and s.student_id = v_uid and s.objective_id = v_card.objective_id),
    'finished_now', v_new,
    'earned_now', case when v_new then private.points_back(v_attempt) - v_before else 0 end);
end;
$$;

-- The caller's scores in a class with skills still to practice (for "What to
-- do next" on Grades): how many are left, and the points still to earn.
create function public.my_missed_work(p_course_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'assignment_id', aa.id, 'title', t.title, 'kind', t.kind, 'left', x.n, 'until', m.v -> 'until',
           'possible', m.v -> 'points_possible',
           'points', case when (m.v ->> 'open')::boolean then x.worth else 0 end) order by aa.opens_at desc, aa.id), '[]'::jsonb)
    from public.assessment_assignments aa
    join public.assessments t on t.id = aa.assessment_id and t.practice_missed
    join public.classes c on c.id = aa.class_id and c.course_id = p_course_id
    join public.class_enrollments e on e.class_id = c.id and e.student_id = private.require_role('student') and e.status = 'active'
    cross join lateral (select public.my_missed_skills(aa.id) as v offset 0) m
    cross join lateral (
      select count(*) as n, sum((k.v ->> 'worth')::numeric) as worth
        from jsonb_array_elements(coalesce(m.v -> 'skills', '[]'::jsonb)) k(v)
       where (k.v ->> 'ready')::boolean and not (k.v ->> 'finished')::boolean) x
   -- Nothing to open while another attempt is going.
   where x.n > 0 and not (m.v ->> 'busy')::boolean;
$$;

-- -----------------------------------------------------------------------------
-- The teacher's side
-- -----------------------------------------------------------------------------

-- One period's results: per skill, who lost points and who practiced; per
-- student, the points earned back. The Test student is never counted.
create function public.assessment_missed_stats(p_assignment_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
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
       where aa.id = p_assignment_id and not private.is_test_student(e.student_id)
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
$$;

-- How many students have earned points back on this assessment, before a
-- change to the setting changes their grades.
create function public.points_back_earners(p_assessment_id uuid)
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  if not exists (select 1 from public.assessments t where t.id = p_assessment_id and t.teacher_id = v_uid) then
    perform private.deny();
  end if;
  return (select count(*)::int
            from (select distinct s.assignment_id, s.student_id
                    from public.missed_practice_skills s join public.assessment_assignments aa on aa.id = s.assignment_id
                   where aa.assessment_id = p_assessment_id and s.finished_at is not null
                     and not private.is_test_student(s.student_id)) x
           where private.points_back(private.test_counted_attempt(x.assignment_id, x.student_id)) > 0);
end;
$$;


-- The score that counts, everywhere it's read (my_tests, Grades, the class
-- grade): as in 20270305120000, plus the points earned back.
create or replace function private.test_counted_score(p_assignment_id uuid, p_student_id uuid)
 returns table(counted_attempt_id uuid, score_percent numeric, points_earned numeric, points_possible numeric, overridden boolean, late boolean, late_deduction numeric, attempts_counted integer)
 language plpgsql stable set search_path to ''
as $function$
#variable_conflict use_column
begin
  return query
  with graded as materialized (
    select at.id, at.attempt_number, aa.attempt_counts, coalesce(t.points_back, 0) > 0 as gives_back, g.*
      from public.assessment_assignments aa
      join public.assessment_attempts at on at.assignment_id = aa.id
      left join public.assessments t on t.id = aa.assessment_id
      cross join lateral private.test_attempt_graded(at.id) g
     where aa.id = p_assignment_id and at.student_id = p_student_id
       and at.status <> 'in_progress' and not at.practice
       -- Only for the student or the period's teacher (or the system), as in test_counted_attempt.
       and (p_student_id = (select auth.uid()) or aa.teacher_id = (select auth.uid()) or (select auth.uid()) is null)
  ), every_one as (
    select round(avg(score_percent), 2) as sp, bool_or(overridden) as ov, bool_or(late) as lt,
           round(avg(late_deduction), 2) as ld, count(*)::int as n
      from graded
  ), cnt as (
    -- The same order as test_counted_attempt.
    select * from graded
     order by case when attempt_counts = 'highest' then score_percent end desc nulls last, attempt_number desc
     limit 1
  )
  select c.id,
         case when b.pts > 0 then least(greatest(100, x.sp), round(x.sp + 100 * b.pts / c.points_possible, 2)) else x.sp end,
         case when b.pts > 0 then least(greatest(c.points_possible, x.pe), x.pe + b.pts) else x.pe end,
         c.points_possible,
         case when c.attempt_counts = 'average' then e.ov else c.overridden end,
         case when c.attempt_counts = 'average' then e.lt else c.late end,
         case when c.attempt_counts = 'average' then e.ld else c.late_deduction end,
         e.n
    from cnt c
    cross join every_one e
    cross join lateral (
      select case when c.attempt_counts = 'average' then e.sp else c.score_percent end as sp,
             case when c.attempt_counts = 'average' then round(c.points_possible * e.sp / 100, 2) else c.points_earned end as pe
    ) x
    cross join lateral (
      select case when c.gives_back and x.sp is not null then private.points_back(c.id) else 0 end as pts offset 0
    ) b;
end;
$function$;

-- As in 20261229130000, plus the answers from practicing what was missed.
create or replace view public.student_skill_status
with (security_invoker = true) as
with given as (
  select c.course_id, qr.student_id, qr.objective_id, qr.is_correct, qr.answered_at, qr.id
    from public.question_responses qr
    join public.assignments a on a.id = qr.assignment_id
    join public.classes c on c.id = a.class_id
  union all
  select c.course_id, mc.student_id, mc.objective_id, mc.is_correct, mc.answered_at, 0::bigint
    from public.missed_practice_cards mc
    join public.classes c on c.id = mc.class_id
   where mc.answered_at is not null
), answers as (
  select g.course_id, g.student_id, g.objective_id, g.is_correct, g.answered_at,
         row_number() over (partition by g.course_id, g.student_id, g.objective_id
                            order by g.answered_at desc, g.id desc) as recency
    from given g
), facts as (
  select x.course_id, x.student_id, x.objective_id,
         1 as answered, x.recency, x.is_correct, x.answered_at, false as proficient
    from answers x
  union all
  select c.course_id, om.student_id, om.objective_id,
         0, null::bigint, null::boolean, null::timestamptz, true
    from public.objective_mastery om
    join public.assignments a on a.id = om.assignment_id
    join public.classes c on c.id = a.class_id
   where om.is_mastered
  union all
  select c.course_id, ms.student_id, ms.objective_id,
         0, null::bigint, null::boolean, null::timestamptz, true
    from public.missed_practice_skills ms
    join public.classes c on c.id = ms.class_id
   where ms.is_proficient
)
select f.course_id,
       f.student_id,
       f.objective_id,
       case when bool_or(f.proficient) then 'proficient' else 'developing' end as status,
       sum(f.answered)::int as answers,
       (count(*) filter (where f.recency <= 10))::int as last10_answers,
       (count(*) filter (where f.recency <= 10 and f.is_correct))::int as last10_correct,
       max(f.answered_at) as last_answered_at
  from facts f
 group by f.course_id, f.student_id, f.objective_id;

-- Pictures and passages on these cards, as on practice cards.
create or replace function private.can_see_question_picture(p_question_id uuid, p_place text)
returns boolean
language sql
stable security definer
cost 1000
set search_path = ''
as $$
  select exists (select 1 from public.questions q where q.id = p_question_id and q.teacher_id = (select auth.uid()))
      or (p_place <> 'explanation'
          and (exists (select 1 from public.attempt_items ai
                        where ai.question_id = p_question_id and ai.student_id = (select auth.uid()))
               or exists (select 1 from public.missed_practice_cards mc
                           where mc.question_id = p_question_id and mc.student_id = (select auth.uid()))
               or exists (select 1 from public.assessment_attempt_items i
                           where i.question_id = p_question_id and i.student_id = (select auth.uid()))))
      or (p_place = 'explanation'
          and exists (select 1 from public.question_responses r
                       where r.question_id = p_question_id and r.student_id = (select auth.uid())))
      or (p_place = 'explanation'
          and exists (select 1 from public.missed_practice_cards mc
                       where mc.question_id = p_question_id and mc.student_id = (select auth.uid()) and mc.answered_at is not null))
      or (p_place = 'explanation'
          and exists (select 1 from public.assessment_attempt_items i
                       where i.question_id = p_question_id and i.student_id = (select auth.uid())
                         and private.attempt_answers_shown(i.attempt_id)));
$$;

create or replace function private.can_read_question_passage(p_question_id uuid)
returns boolean
language sql
stable security definer
cost 1000
set search_path = ''
as $$
  select exists (select 1 from public.questions q where q.id = p_question_id and q.teacher_id = (select auth.uid()))
      or exists (select 1 from public.attempt_items ai
                  where ai.question_id = p_question_id and ai.student_id = (select auth.uid()))
      or exists (select 1 from public.missed_practice_cards mc
                  where mc.question_id = p_question_id and mc.student_id = (select auth.uid()))
      or exists (select 1 from public.assessment_attempt_items i
                  where i.question_id = p_question_id and i.student_id = (select auth.uid()));
$$;

-- -----------------------------------------------------------------------------
-- Grants
-- -----------------------------------------------------------------------------

revoke all on function
  private.tg_assessments_points_back(), private.missed_skills(uuid), private.scores_out_at(uuid),
  private.points_back_until(uuid, timestamptz, timestamptz, integer), private.score_typed_over(uuid, uuid), private.points_back(uuid),
  private.missed_pool(uuid, uuid, uuid), private.missed_marks(uuid, uuid, uuid), private.missed_proficient(uuid, uuid, uuid),
  private.my_missed_attempt(uuid, uuid), private.test_term_closed(uuid), private.require_missed_practice(uuid, uuid, uuid),
  private.check_whole_answer(uuid, uuid, text, text, uuid[], text[], jsonb)
  from public, anon, authenticated, service_role;
-- Read inside the my_tests and Grades views, as the person looking.
grant execute on function private.points_back(uuid) to authenticated;

revoke all on function
  public.my_missed_skills(uuid), public.next_missed_card(uuid, uuid, boolean),
  public.answer_missed_card(uuid, uuid, text, text, uuid[], text[], jsonb), public.my_missed_work(uuid),
  public.assessment_missed_stats(uuid), public.points_back_earners(uuid)
  from public, anon, authenticated, service_role;
grant execute on function
  public.my_missed_skills(uuid), public.next_missed_card(uuid, uuid, boolean),
  public.answer_missed_card(uuid, uuid, text, text, uuid[], text[], jsonb), public.my_missed_work(uuid),
  public.assessment_missed_stats(uuid), public.points_back_earners(uuid)
  to authenticated;
