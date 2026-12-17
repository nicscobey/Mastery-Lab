-- =============================================================================
-- Unit videos, step 2: questions on the timeline, tries and grading
-- (docs/unit-videos-design.md; queue batch V2).
--
-- On screen a `courses` row is a "class", a `classes` row is a "period".
--
-- What this migration does:
--   1. Settings on public.videos: tries per question (default 2; 1, 2, 3 or
--      unlimited), what a right answer on a later try earns (full, half or
--      no points), show the right answer after the last try, and rewatch
--      with answers after finishing. Course defaults gain a 'video' kind
--      (category and these settings); new videos start from them.
--   2. public.video_questions, video_question_choices and
--      video_question_keys: a question pinned to a time in the video,
--      multiple choice (graded or not) or a written reflection (never
--      graded); points, an optional skill tag, the part to rewatch, and the
--      teacher's feedback. The keys table is the teacher's only: students
--      never read it.
--   3. Teacher RPCs: add, update, move, remove a question; add one from the
--      question bank (a copy); save one to the bank. Once a student has
--      answered a question, the changes that would change scores (right
--      answer, points, graded, choices, removing it) are refused for now;
--      moving it or editing its wording is fine (V3 adds "Apply to N
--      scores").
--   4. public.video_answers: every try a student makes (append-only).
--      Students answer through answer_video_question, which checks they
--      reached the question (their saved furthest point, 3 s of slack),
--      have tries left, and only then says whether it was right.
--      my_video_questions gives a student their questions, their tries, and
--      the right answer only once it may be shown.
--   5. Scores: private.video_scores (points earned ÷ possible from graded
--      questions; watching alone earns nothing). A per-student number of
--      extra tries (video_student_settings.extra_tries).
--   6. The gradebook: public.video_gradebook_cells, like
--      lab_gradebook_cells (late policy, per-student due, waivers).
--      late_waivers learn about videos.
--   7. copy_video and remove_video handle questions; my_video_assignments
--      gains question counts and the student's score.
--
-- Grades only: nothing here writes skill status (objective_mastery and
-- friends are never touched). Additive: no stored score, grade or attempt
-- of any other kind changes; replaced functions keep their signatures. The
-- database can go live before the app.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. Settings and course defaults
-- -----------------------------------------------------------------------------

alter table public.videos
  add column tries_per_question integer default 2 check (tries_per_question is null or tries_per_question between 1 and 3),
  add column later_try_credit text not null default 'full' check (later_try_credit in ('full', 'half', 'none')),
  add column show_answer_after boolean not null default true,
  add column rewatch_with_answers boolean not null default true;

alter table public.video_student_settings
  add column extra_tries integer not null default 0 check (extra_tries between 0 and 10);

alter table public.course_defaults drop constraint course_defaults_kind_check;
alter table public.course_defaults add constraint course_defaults_kind_check
  check (kind in ('assessment', 'practice', 'lab', 'video'));

create or replace function private.builtin_course_defaults(p_kind text)
returns jsonb
language sql
immutable
set search_path = ''
as $$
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
      'attempt_wait', 'none')
    when 'practice' then jsonb_build_object(
      'category_id', null,
      'reference_sheet_ids', '[]'::jsonb,
      'calculator', 'off',
      'after_lock', 'practice')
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
$$;

create or replace function private.defaults_kind(p_activity_kind text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_activity_kind when 'test' then 'assessment' when 'practice' then 'practice'
                              when 'lab' then 'lab' when 'video' then 'video' end;
$$;

create or replace function public.course_defaults_of(p_course_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  if not exists (select 1 from public.courses c where c.id = p_course_id and c.teacher_id = v_uid) then
    perform private.deny();
  end if;
  return jsonb_build_object(
    'assessment', private.course_defaults_for(p_course_id, 'assessment'),
    'practice', private.course_defaults_for(p_course_id, 'practice'),
    'lab', private.course_defaults_for(p_course_id, 'lab'),
    'video', private.course_defaults_for(p_course_id, 'video'));
end;
$$;

-- The video settings' checks, shared by course defaults and the video itself.
create function private.check_video_setting(p_key text, p_val jsonb)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  case p_key
    when 'tries_per_question' then
      if jsonb_typeof(p_val) <> 'null' and (jsonb_typeof(p_val) <> 'number' or (p_val #>> '{}') not in ('1', '2', '3')) then
        raise exception 'mastery_lab: tries are 1, 2, 3 or unlimited' using errcode = '22023';
      end if;
    when 'later_try_credit' then
      if jsonb_typeof(p_val) <> 'string' or (p_val #>> '{}') not in ('full', 'half', 'none') then
        raise exception 'mastery_lab: a later right answer earns full, half or no points' using errcode = '22023';
      end if;
    when 'show_answer_after', 'rewatch_with_answers', 'captions_on' then
      if jsonb_typeof(p_val) <> 'boolean' then
        raise exception 'mastery_lab: invalid %', p_key using errcode = '22023';
      end if;
    when 'skip_mode' then
      if jsonb_typeof(p_val) <> 'string' or (p_val #>> '{}') not in ('watched', 'free') then
        raise exception 'mastery_lab: invalid skipping setting' using errcode = '22023';
      end if;
    when 'max_speed' then
      if jsonb_typeof(p_val) <> 'number' or (p_val #>> '{}')::numeric not in (1, 1.25, 1.5, 1.75, 2) then
        raise exception 'mastery_lab: the fastest speed is 1×, 1.25×, 1.5×, 1.75× or 2×' using errcode = '22023';
      end if;
    else
      raise exception 'mastery_lab: unknown setting %', p_key using errcode = '22023';
  end case;
end;
$$;

-- clean_course_defaults, with the video keys (everything else as before).
create or replace function private.clean_course_defaults(p_course_id uuid, p_kind text, p_settings jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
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
      when 'shuffle_questions', 'shuffle_choices', 'show_answers', 'one_at_a_time', 'allow_back' then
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
$$;

-- New videos start from the class's video defaults (the category comes
-- from activities' own default trigger). Called by new_video only.
create function private.apply_video_defaults(p_video_id uuid, p_course_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  d jsonb := private.course_defaults_for(p_course_id, 'video');
begin
  update public.videos v
     set tries_per_question = case when jsonb_typeof(d->'tries_per_question') = 'null' then null
                                   else (d->>'tries_per_question')::integer end,
         later_try_credit = d->>'later_try_credit',
         show_answer_after = (d->>'show_answer_after')::boolean,
         rewatch_with_answers = (d->>'rewatch_with_answers')::boolean,
         skip_mode = d->>'skip_mode',
         max_speed = (d->>'max_speed')::numeric,
         captions_on = (d->>'captions_on')::boolean
   where v.id = p_video_id;
end;
$$;

create or replace function public.new_video(
  p_course_id uuid,
  p_unit_id uuid,
  p_position integer,
  p_source text,
  p_url text,
  p_provider_id text,
  p_title text,
  p_thumbnail_url text,
  p_duration integer,
  p_start integer,
  p_end integer
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_role('teacher');
  v_id    uuid;
  v_count integer;
begin
  perform private.lock_own_course(p_course_id, v_uid);
  perform private.require_unit_in_course(p_unit_id, p_course_id);
  perform private.check_video_link(p_source, p_url, p_provider_id, p_thumbnail_url, p_duration);
  if char_length(btrim(coalesce(p_title, ''))) not between 1 and 200 then
    raise exception 'mastery_lab: give the video a title' using errcode = '22023';
  end if;
  if (p_start is not null and p_start < 0) or (p_end is not null and p_end < 1)
     or (p_start is not null and p_end is not null and p_end <= p_start)
     or (p_duration is not null and (coalesce(p_start, 0) >= p_duration or coalesce(p_end, 0) > p_duration)) then
    raise exception 'mastery_lab: the end has to come after the start, inside the video' using errcode = '22023';
  end if;

  insert into public.videos (teacher_id, title, source, url, provider_id, thumbnail_url, duration_seconds, start_seconds, end_seconds)
  values (v_uid, btrim(p_title), p_source, p_url, p_provider_id, p_thumbnail_url, p_duration, p_start, p_end)
  returning id into v_id;
  perform private.apply_video_defaults(v_id, p_course_id);

  select count(*)::int into v_count from public.activities a
   where a.course_id = p_course_id and a.unit_id is not distinct from p_unit_id;
  if p_position is not null and p_position between 1 and v_count then
    update public.activities a set position = a.position + 1
     where a.course_id = p_course_id and a.unit_id is not distinct from p_unit_id and a.position >= p_position;
  end if;
  insert into public.activities (teacher_id, course_id, unit_id, position, kind, video_id)
  values (v_uid, p_course_id, p_unit_id,
          case when p_position is not null and p_position between 1 and v_count then p_position else v_count + 1 end,
          'video', v_id);
  perform private.renumber_activities(p_course_id, p_unit_id);
  return v_id;
end;
$$;


-- -----------------------------------------------------------------------------
-- 2. Questions
-- -----------------------------------------------------------------------------

create table public.video_questions (
  id              uuid primary key default gen_random_uuid(),
  video_id        uuid not null,
  teacher_id      uuid not null,
  -- When the video pauses for it, in whole seconds from the video's start.
  at_seconds      integer not null check (at_seconds between 0 and 86400),
  -- 'choice': multiple choice (graded or not). 'reflection': written, never graded.
  kind            text not null check (kind in ('choice', 'reflection')),
  graded          boolean not null default true,
  prompt          text not null check (char_length(btrim(prompt)) between 1 and 5000),
  points          numeric(6,2) not null default 1 check (points > 0 and points <= 100),
  -- An optional skill, for the teacher's reporting only (never skill status).
  objective_id    uuid references public.learning_objectives (id) on delete restrict,
  -- "If they get it wrong: rewatch from …"; null = from the previous
  -- question's time (or the start) to this one.
  rewatch_from    integer check (rewatch_from is null or rewatch_from >= 0),
  -- Shown after a wrong try ("Not quite" + this).
  feedback        text check (feedback is null or char_length(feedback) <= 2000),
  -- The bank question it was copied from, or that it was saved as.
  bank_question_id uuid references public.questions (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint video_questions_video_fk foreign key (video_id, teacher_id)
    references public.videos (id, teacher_id) on delete cascade,
  constraint video_questions_reflection_ungraded check (kind = 'choice' or not graded),
  constraint video_questions_rewatch_before check (rewatch_from is null or rewatch_from <= at_seconds)
);
create index video_questions_video_idx on public.video_questions (video_id, at_seconds);
create index video_questions_objective_idx on public.video_questions (objective_id) where objective_id is not null;

create trigger video_questions_immutable
  before update on public.video_questions
  for each row execute function private.tg_immutable_columns('video_id', 'teacher_id', 'kind', 'created_at');

create table public.video_question_choices (
  id           uuid primary key default gen_random_uuid(),
  question_id  uuid not null references public.video_questions (id) on delete cascade,
  body         text not null check (char_length(btrim(body)) between 1 and 1000),
  position     integer not null check (position between 1 and 6),
  unique (question_id, position)
);

-- The right answer. Never readable by students (no policy for them).
create table public.video_question_keys (
  question_id       uuid primary key references public.video_questions (id) on delete cascade,
  teacher_id        uuid not null,
  correct_choice_id uuid not null references public.video_question_choices (id) on delete cascade
);

-- A student's tries. Append-only: never changed, never deleted (except with
-- the question, which can't be removed once answered).
create table public.video_answers (
  id             bigint generated always as identity primary key,
  assignment_id  uuid not null,
  class_id       uuid not null,
  student_id     uuid not null,
  question_id    uuid not null references public.video_questions (id) on delete restrict,
  try_number     integer not null check (try_number between 1 and 100),
  choice_id      uuid references public.video_question_choices (id) on delete restrict,
  text_answer    text check (text_answer is null or char_length(text_answer) between 1 and 5000),
  -- Right at the time (choices only). Scores are worked out from the key.
  correct        boolean,
  answered_at    timestamptz not null default now(),
  unique (assignment_id, student_id, question_id, try_number),
  constraint video_answers_one_kind check (num_nonnulls(choice_id, text_answer) = 1),
  constraint video_answers_assignment_fk foreign key (assignment_id, class_id)
    references public.video_assignments (id, class_id) on delete restrict,
  constraint video_answers_enrollment_fk foreign key (class_id, student_id)
    references public.class_enrollments (class_id, student_id) on delete restrict
);
create index video_answers_question_idx on public.video_answers (question_id);
create index video_answers_student_idx on public.video_answers (student_id);

create trigger video_answers_no_update
  before update on public.video_answers
  for each row execute function private.tg_append_only();

-- Questions in time order, with the rewatch start filled in.
create function private.video_rewatch_from(p_question_id uuid)
returns integer
language sql
stable
set search_path = ''
as $$
  select coalesce(q.rewatch_from,
                  (select max(p.at_seconds) from public.video_questions p
                    where p.video_id = q.video_id and p.at_seconds < q.at_seconds),
                  coalesce(v.start_seconds, 0))
    from public.video_questions q
    join public.videos v on v.id = q.video_id
   where q.id = p_question_id;
$$;

create function private.video_has_answers(p_question_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from public.video_answers a where a.question_id = p_question_id);
$$;


-- -----------------------------------------------------------------------------
-- 3. Teacher: questions
-- -----------------------------------------------------------------------------

-- A question's checks, shared by add and update. p_fields keys: prompt,
-- choices (2-6 strings), correct_index (1-based), points, graded,
-- objective_id, rewatch_from, feedback.
create function private.check_video_question(p_video public.videos, p_kind text, p_at integer, p_fields jsonb)
returns void
language plpgsql
stable
set search_path = ''
as $$
declare
  v_key    text;
  v_n      integer;
  v_course uuid := (select a.course_id from public.activities a where a.video_id = p_video.id);
begin
  if p_video.source = 'drive' then
    raise exception 'mastery_lab: Google Drive videos can''t have questions' using errcode = '22023';
  end if;
  if p_kind is null or p_kind not in ('choice', 'reflection') then
    raise exception 'mastery_lab: invalid question' using errcode = '22023';
  end if;
  if p_fields is null or jsonb_typeof(p_fields) <> 'object' then
    raise exception 'mastery_lab: invalid question' using errcode = '22023';
  end if;
  for v_key in select jsonb_object_keys(p_fields) loop
    if v_key not in ('prompt', 'choices', 'correct_index', 'points', 'graded', 'objective_id', 'rewatch_from', 'feedback') then
      raise exception 'mastery_lab: invalid question' using errcode = '22023';
    end if;
  end loop;
  if p_at is not null and (p_at < coalesce(p_video.start_seconds, 0)
       or p_at > coalesce(p_video.end_seconds, p_video.duration_seconds, 86400)) then
    raise exception 'mastery_lab: put the question inside the part students watch' using errcode = '22023';
  end if;
  if p_fields ? 'prompt' and (jsonb_typeof(p_fields->'prompt') <> 'string'
       or char_length(btrim(p_fields->>'prompt')) not between 1 and 5000) then
    raise exception 'mastery_lab: write the question' using errcode = '22023';
  end if;
  if p_fields ? 'choices' then
    if p_kind <> 'choice' or jsonb_typeof(p_fields->'choices') <> 'array' then
      raise exception 'mastery_lab: invalid question' using errcode = '22023';
    end if;
    v_n := jsonb_array_length(p_fields->'choices');
    if v_n not between 2 and 6 then
      raise exception 'mastery_lab: a question needs 2 to 6 choices' using errcode = '22023';
    end if;
    if exists (select 1 from jsonb_array_elements(p_fields->'choices') c
                where jsonb_typeof(c) <> 'string' or char_length(btrim(c #>> '{}')) not between 1 and 1000) then
      raise exception 'mastery_lab: choices can''t be blank' using errcode = '22023';
    end if;
  end if;
  if p_fields ? 'correct_index' and (jsonb_typeof(p_fields->'correct_index') <> 'number'
       or (p_fields->>'correct_index') !~ '^[1-6]$') then
    raise exception 'mastery_lab: choose the right answer' using errcode = '22023';
  end if;
  if p_fields ? 'points' and (jsonb_typeof(p_fields->'points') <> 'number'
       or (p_fields->>'points')::numeric <= 0 or (p_fields->>'points')::numeric > 100
       or (p_fields->>'points')::numeric <> round((p_fields->>'points')::numeric, 2)) then
    raise exception 'mastery_lab: points are more than 0, up to 100' using errcode = '22023';
  end if;
  if p_fields ? 'graded' and jsonb_typeof(p_fields->'graded') <> 'boolean' then
    raise exception 'mastery_lab: invalid question' using errcode = '22023';
  end if;
  if p_fields ? 'objective_id' and jsonb_typeof(p_fields->'objective_id') <> 'null' then
    if jsonb_typeof(p_fields->'objective_id') <> 'string'
       or (p_fields->>'objective_id') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or not exists (select 1 from public.learning_objectives lo
                       where lo.id = (p_fields->>'objective_id')::uuid and lo.teacher_id = p_video.teacher_id
                         and lo.kind <> 'test_only')
       or not private.skill_in_course((p_fields->>'objective_id')::uuid, v_course) then
      raise exception 'mastery_lab: that skill isn''t in this class' using errcode = '22023';
    end if;
  end if;
  if p_fields ? 'rewatch_from' and jsonb_typeof(p_fields->'rewatch_from') <> 'null'
     and (jsonb_typeof(p_fields->'rewatch_from') <> 'number' or (p_fields->>'rewatch_from') !~ '^[0-9]{1,5}$') then
    raise exception 'mastery_lab: invalid rewatch time' using errcode = '22023';
  end if;
  if p_fields ? 'feedback' and jsonb_typeof(p_fields->'feedback') not in ('string', 'null') then
    raise exception 'mastery_lab: invalid question' using errcode = '22023';
  end if;
  if char_length(coalesce(p_fields->>'feedback', '')) > 2000 then
    raise exception 'mastery_lab: feedback can be at most 2000 characters' using errcode = '22023';
  end if;
end;
$$;

-- Writes a choice question's choices and key (replacing any).
create function private.write_video_choices(p_question_id uuid, p_teacher_id uuid, p_choices jsonb, p_correct_index integer)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_n integer := jsonb_array_length(p_choices);
begin
  if p_correct_index is null or p_correct_index not between 1 and v_n then
    raise exception 'mastery_lab: choose the right answer' using errcode = '22023';
  end if;
  delete from public.video_question_keys k where k.question_id = p_question_id;
  delete from public.video_question_choices c where c.question_id = p_question_id;
  insert into public.video_question_choices (question_id, body, position)
  select p_question_id, btrim(c.body #>> '{}'), c.ord::int
    from jsonb_array_elements(p_choices) with ordinality as c(body, ord);
  insert into public.video_question_keys (question_id, teacher_id, correct_choice_id)
  select p_question_id, p_teacher_id, c.id
    from public.video_question_choices c
   where c.question_id = p_question_id and c.position = p_correct_index;
end;
$$;

-- "+ Add question at 4:05": a new question. Choice questions need choices
-- and the right answer; reflections only a prompt.
create function public.add_video_question(p_video_id uuid, p_kind text, p_at integer, p_fields jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_role('teacher');
  v_video public.videos;
  v_id    uuid;
begin
  v_video := private.lock_own_video(p_video_id, v_uid);
  if p_at is null then
    raise exception 'mastery_lab: invalid question' using errcode = '22023';
  end if;
  perform private.check_video_question(v_video, p_kind, p_at, p_fields);
  if not p_fields ? 'prompt' then
    raise exception 'mastery_lab: write the question' using errcode = '22023';
  end if;
  if p_kind = 'choice' and not (p_fields ? 'choices' and p_fields ? 'correct_index') then
    raise exception 'mastery_lab: add the choices and choose the right answer' using errcode = '22023';
  end if;
  if (select count(*) from public.video_questions q where q.video_id = p_video_id) >= 50 then
    raise exception 'mastery_lab: a video can have up to 50 questions' using errcode = '23514';
  end if;
  if p_fields ? 'rewatch_from' and jsonb_typeof(p_fields->'rewatch_from') = 'number'
     and (p_fields->>'rewatch_from')::integer > p_at then
    raise exception 'mastery_lab: the rewatch has to start before the question' using errcode = '22023';
  end if;

  insert into public.video_questions (video_id, teacher_id, at_seconds, kind, graded, prompt, points,
                                      objective_id, rewatch_from, feedback)
  values (p_video_id, v_uid, p_at, p_kind,
          p_kind = 'choice' and coalesce((p_fields->>'graded')::boolean, true),
          btrim(p_fields->>'prompt'),
          coalesce((p_fields->>'points')::numeric, 1),
          (p_fields->>'objective_id')::uuid,
          (p_fields->>'rewatch_from')::integer,
          nullif(btrim(coalesce(p_fields->>'feedback', '')), ''))
  returning id into v_id;
  if p_kind = 'choice' then
    perform private.write_video_choices(v_id, v_uid, p_fields->'choices', (p_fields->>'correct_index')::integer);
  end if;
  update public.videos v set updated_at = now() where v.id = p_video_id;
  return v_id;
end;
$$;

-- Edits a question (only the keys given). Once a student has answered it,
-- changes that would change scores are refused: the right answer, the
-- choices, points, graded. Wording, skill, rewatch and feedback can change.
create function public.update_video_question(p_question_id uuid, p_fields jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := private.require_role('teacher');
  v_q       public.video_questions;
  v_video   public.videos;
  v_choices jsonb;
  v_correct integer;
begin
  select * into v_q from public.video_questions q where q.id = p_question_id and q.teacher_id = v_uid;
  if v_q.id is null then
    perform private.deny();
  end if;
  v_video := private.lock_own_video(v_q.video_id, v_uid);
  perform 1 from public.video_questions q where q.id = p_question_id for no key update;
  perform private.check_video_question(v_video, v_q.kind, null, p_fields);

  if private.video_has_answers(p_question_id) then
    v_correct := (select c.position from public.video_question_keys k
                    join public.video_question_choices c on c.id = k.correct_choice_id
                   where k.question_id = p_question_id);
    if (p_fields ? 'graded' and (v_q.kind = 'choice' and (p_fields->>'graded')::boolean) <> v_q.graded)
       or (p_fields ? 'points' and (p_fields->>'points')::numeric <> v_q.points)
       or (p_fields ? 'correct_index' and (p_fields->>'correct_index')::integer <> v_correct)
       or (p_fields ? 'choices' and jsonb_array_length(p_fields->'choices')
             <> (select count(*) from public.video_question_choices c where c.question_id = p_question_id)) then
      raise exception 'mastery_lab: students have answered this question, so its answer and points can''t change yet'
        using errcode = '23514';
    end if;
    -- Rewording the choices in place keeps them (and students' answers).
    if p_fields ? 'choices' then
      update public.video_question_choices c
         set body = btrim(n.body #>> '{}')
        from jsonb_array_elements(p_fields->'choices') with ordinality as n(body, ord)
       where c.question_id = p_question_id and c.position = n.ord;
    end if;
    p_fields := p_fields - 'choices' - 'correct_index';
  end if;

  if v_q.kind = 'choice' and (p_fields ? 'choices' or p_fields ? 'correct_index') then
    v_choices := coalesce(p_fields->'choices',
                          (select jsonb_agg(c.body order by c.position) from public.video_question_choices c
                            where c.question_id = p_question_id));
    v_correct := coalesce((p_fields->>'correct_index')::integer,
                          (select c.position from public.video_question_keys k
                             join public.video_question_choices c on c.id = k.correct_choice_id
                            where k.question_id = p_question_id));
    if p_fields ? 'choices' then
      perform private.write_video_choices(p_question_id, v_uid, v_choices, v_correct);
    else
      if v_correct > (select count(*) from public.video_question_choices c where c.question_id = p_question_id) then
        raise exception 'mastery_lab: choose the right answer' using errcode = '22023';
      end if;
      update public.video_question_keys k
         set correct_choice_id = (select c.id from public.video_question_choices c
                                   where c.question_id = p_question_id and c.position = v_correct)
       where k.question_id = p_question_id;
    end if;
  end if;

  update public.video_questions q
     set prompt = case when p_fields ? 'prompt' then btrim(p_fields->>'prompt') else q.prompt end,
         points = case when p_fields ? 'points' then (p_fields->>'points')::numeric else q.points end,
         graded = case when p_fields ? 'graded' then q.kind = 'choice' and (p_fields->>'graded')::boolean else q.graded end,
         objective_id = case when p_fields ? 'objective_id' then (p_fields->>'objective_id')::uuid else q.objective_id end,
         rewatch_from = case when p_fields ? 'rewatch_from' then (p_fields->>'rewatch_from')::integer else q.rewatch_from end,
         feedback = case when p_fields ? 'feedback' then nullif(btrim(coalesce(p_fields->>'feedback', '')), '') else q.feedback end,
         updated_at = now()
   where q.id = p_question_id;
  if (select q.rewatch_from > q.at_seconds from public.video_questions q where q.id = p_question_id) then
    raise exception 'mastery_lab: the rewatch has to start before the question' using errcode = '22023';
  end if;
  update public.videos v set updated_at = now() where v.id = v_q.video_id;
end;
$$;

-- Moves a question to another time. Never changes a score. A rewatch start
-- set by hand that would now come after the question goes back to the default.
create function public.move_video_question(p_question_id uuid, p_at integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_role('teacher');
  v_q     public.video_questions;
  v_video public.videos;
begin
  select * into v_q from public.video_questions q where q.id = p_question_id and q.teacher_id = v_uid;
  if v_q.id is null then
    perform private.deny();
  end if;
  v_video := private.lock_own_video(v_q.video_id, v_uid);
  if p_at is null then
    raise exception 'mastery_lab: invalid question' using errcode = '22023';
  end if;
  perform private.check_video_question(v_video, v_q.kind, p_at, '{}'::jsonb);
  update public.video_questions q
     set at_seconds = p_at,
         rewatch_from = case when q.rewatch_from > p_at then null else q.rewatch_from end,
         updated_at = now()
   where q.id = p_question_id;
  update public.videos v set updated_at = now() where v.id = v_q.video_id;
end;
$$;

-- Removes a question nobody has answered yet.
create function public.remove_video_question(p_question_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_q   public.video_questions;
begin
  select * into v_q from public.video_questions q where q.id = p_question_id and q.teacher_id = v_uid;
  if v_q.id is null then
    perform private.deny();
  end if;
  perform private.lock_own_video(v_q.video_id, v_uid);
  if private.video_has_answers(p_question_id) then
    raise exception 'mastery_lab: students have answered this question, so it can''t be removed yet' using errcode = '23514';
  end if;
  delete from public.video_questions q where q.id = p_question_id;
  update public.videos v set updated_at = now() where v.id = v_q.video_id;
end;
$$;

-- "Pick from question bank": a copy of one of the teacher's bank questions
-- (its wording, choices, right answer, explanation as feedback, skill) at a
-- time. Later edits to either don't change the other.
create function public.add_video_question_from_bank(p_video_id uuid, p_question_id uuid, p_at integer)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := private.require_role('teacher');
  v_video   public.videos;
  v_bank    public.questions;
  v_course  uuid;
  v_correct integer;
  v_id      uuid;
begin
  v_video := private.lock_own_video(p_video_id, v_uid);
  select * into v_bank from public.questions q where q.id = p_question_id and q.teacher_id = v_uid;
  if v_bank.id is null then
    perform private.deny();
  end if;
  v_course := (select a.course_id from public.activities a where a.video_id = p_video_id);
  select c.position into v_correct
    from public.question_answer_keys k join public.question_choices c on c.id = k.correct_choice_id
   where k.question_id = v_bank.id;
  if v_correct is null then
    raise exception 'mastery_lab: that question has no right answer yet' using errcode = '22023';
  end if;
  v_id := public.add_video_question(p_video_id, 'choice', p_at, jsonb_build_object(
    'prompt', v_bank.prompt,
    'choices', (select jsonb_agg(c.body order by c.position) from public.question_choices c where c.question_id = v_bank.id),
    'correct_index', v_correct,
    'feedback', (select left(k.explanation, 2000) from public.question_answer_keys k where k.question_id = v_bank.id),
    'objective_id', case when not private.is_test_only_skill(v_bank.objective_id)
                              and private.skill_in_course(v_bank.objective_id, v_course)
                         then v_bank.objective_id end));
  update public.video_questions q set bank_question_id = v_bank.id where q.id = v_id;
  return v_id;
end;
$$;

-- "Save to question bank": a copy in the bank under a skill (the question's
-- own skill, or the one given), ready to use. Choice questions only.
create function public.save_video_question_to_bank(p_question_id uuid, p_objective_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := private.require_role('teacher');
  v_q       public.video_questions;
  v_obj     uuid;
  v_course  uuid;
  v_correct integer;
  v_id      uuid;
begin
  select * into v_q from public.video_questions q where q.id = p_question_id and q.teacher_id = v_uid;
  if v_q.id is null then
    perform private.deny();
  end if;
  perform private.lock_own_video(v_q.video_id, v_uid);
  if v_q.kind <> 'choice' then
    raise exception 'mastery_lab: only multiple-choice questions can go in the question bank' using errcode = '22023';
  end if;
  v_obj := coalesce(p_objective_id, v_q.objective_id);
  v_course := (select a.course_id from public.activities a where a.video_id = v_q.video_id);
  if v_obj is null then
    raise exception 'mastery_lab: choose a skill for the question bank' using errcode = '22023';
  end if;
  if private.is_test_only_skill(v_obj) or not private.skill_in_course(v_obj, v_course) then
    raise exception 'mastery_lab: that skill isn''t in this class' using errcode = '22023';
  end if;
  select c.position into v_correct
    from public.video_question_keys k join public.video_question_choices c on c.id = k.correct_choice_id
   where k.question_id = v_q.id;
  -- create_question and activate_question check the skill is this teacher's.
  v_id := public.create_question(
    v_obj, v_q.prompt,
    (select array_agg(c.body order by c.position) from public.video_question_choices c where c.question_id = v_q.id),
    v_correct, v_q.feedback, true);
  perform public.activate_question(v_id);
  update public.video_questions q
     set bank_question_id = v_id, objective_id = coalesce(q.objective_id, v_obj), updated_at = now()
   where q.id = v_q.id;
  return v_id;
end;
$$;

-- save_video_settings, with the try settings. Once students have answered,
-- the settings that would change scores are refused: what a later right
-- answer earns, and fewer tries than a student has already used.
create or replace function public.save_video_settings(p_video_id uuid, p_settings jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_role('teacher');
  v_video public.videos;
  v_key   text;
  v_start integer;
  v_end   integer;
  v_answered boolean;
begin
  v_video := private.lock_own_video(p_video_id, v_uid);
  if p_settings is null or jsonb_typeof(p_settings) <> 'object' then
    raise exception 'mastery_lab: invalid settings' using errcode = '22023';
  end if;
  for v_key in select jsonb_object_keys(p_settings) loop
    if v_key not in ('title', 'note', 'start_seconds', 'end_seconds', 'skip_mode', 'max_speed', 'captions_on',
                     'tries_per_question', 'later_try_credit', 'show_answer_after', 'rewatch_with_answers') then
      raise exception 'mastery_lab: unknown setting %', v_key using errcode = '22023';
    end if;
  end loop;
  v_answered := exists (select 1 from public.video_answers a
                          join public.video_questions q on q.id = a.question_id
                         where q.video_id = p_video_id);

  begin
    if p_settings ? 'title' then
      if jsonb_typeof(p_settings->'title') <> 'string' or char_length(btrim(p_settings->>'title')) not between 1 and 200 then
        raise exception 'mastery_lab: give the video a title' using errcode = '22023';
      end if;
      v_video.title := btrim(p_settings->>'title');
    end if;
    if p_settings ? 'note' then
      v_video.note := nullif(btrim(coalesce(p_settings->>'note', '')), '');
      if char_length(coalesce(v_video.note, '')) > 5000 then
        raise exception 'mastery_lab: the note can be at most 5000 characters' using errcode = '22023';
      end if;
    end if;
    if p_settings ? 'start_seconds' then
      v_video.start_seconds := nullif((p_settings->>'start_seconds')::integer, 0);
    end if;
    if p_settings ? 'end_seconds' then
      v_video.end_seconds := (p_settings->>'end_seconds')::integer;
    end if;
    if p_settings ? 'skip_mode' then
      perform private.check_video_setting('skip_mode', p_settings->'skip_mode');
      v_video.skip_mode := p_settings->>'skip_mode';
    end if;
    if p_settings ? 'max_speed' then
      perform private.check_video_setting('max_speed', p_settings->'max_speed');
      v_video.max_speed := (p_settings->>'max_speed')::numeric;
    end if;
    if p_settings ? 'captions_on' then
      perform private.check_video_setting('captions_on', p_settings->'captions_on');
      v_video.captions_on := (p_settings->>'captions_on')::boolean;
    end if;
    if p_settings ? 'show_answer_after' then
      perform private.check_video_setting('show_answer_after', p_settings->'show_answer_after');
      v_video.show_answer_after := (p_settings->>'show_answer_after')::boolean;
    end if;
    if p_settings ? 'rewatch_with_answers' then
      perform private.check_video_setting('rewatch_with_answers', p_settings->'rewatch_with_answers');
      v_video.rewatch_with_answers := (p_settings->>'rewatch_with_answers')::boolean;
    end if;
    if p_settings ? 'later_try_credit' then
      perform private.check_video_setting('later_try_credit', p_settings->'later_try_credit');
      if v_answered and (p_settings->>'later_try_credit') <> v_video.later_try_credit then
        raise exception 'mastery_lab: students have answered, so what a later try earns can''t change yet' using errcode = '23514';
      end if;
      v_video.later_try_credit := p_settings->>'later_try_credit';
    end if;
    if p_settings ? 'tries_per_question' then
      perform private.check_video_setting('tries_per_question', p_settings->'tries_per_question');
      v_video.tries_per_question := (p_settings->>'tries_per_question')::integer;
      if v_video.tries_per_question is not null and exists (
           select 1 from public.video_answers a
             join public.video_questions q on q.id = a.question_id
             left join public.video_student_settings s on s.assignment_id = a.assignment_id and s.student_id = a.student_id
            where q.video_id = p_video_id and a.try_number > v_video.tries_per_question + coalesce(s.extra_tries, 0)) then
        raise exception 'mastery_lab: students have already used more tries than that' using errcode = '23514';
      end if;
    end if;
  exception when invalid_text_representation or numeric_value_out_of_range then
    raise exception 'mastery_lab: invalid settings' using errcode = '22023';
  end;

  v_start := v_video.start_seconds;
  v_end := v_video.end_seconds;
  if (v_start is not null and v_start < 0) or (v_end is not null and v_end < 1)
     or (v_start is not null and v_end is not null and v_end <= v_start)
     or (v_video.duration_seconds is not null
         and (coalesce(v_start, 0) >= v_video.duration_seconds or coalesce(v_end, 0) > v_video.duration_seconds)) then
    raise exception 'mastery_lab: the end has to come after the start, inside the video' using errcode = '22023';
  end if;
  if exists (select 1 from public.video_questions q
              where q.video_id = p_video_id
                and (q.at_seconds < coalesce(v_start, 0) or (v_end is not null and q.at_seconds > v_end))) then
    raise exception 'mastery_lab: a question is outside that part of the video; move it first' using errcode = '23514';
  end if;

  update public.videos v
     set title = v_video.title, note = v_video.note, start_seconds = v_start, end_seconds = v_end,
         skip_mode = v_video.skip_mode, max_speed = v_video.max_speed, captions_on = v_video.captions_on,
         tries_per_question = v_video.tries_per_question, later_try_credit = v_video.later_try_credit,
         show_answer_after = v_video.show_answer_after, rewatch_with_answers = v_video.rewatch_with_answers,
         updated_at = now()
   where v.id = v_video.id;
end;
$$;

-- A student's extra tries on every question of a period's video (on top
-- of the video's setting). 0 = none.
create function public.set_video_student_extra_tries(p_assignment_id uuid, p_student_id uuid, p_extra integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_va  public.video_assignments;
begin
  select * into v_va from public.video_assignments va where va.id = p_assignment_id and va.teacher_id = v_uid;
  if v_va.id is null
     or not exists (select 1 from public.class_enrollments e where e.class_id = v_va.class_id and e.student_id = p_student_id) then
    perform private.deny();
  end if;
  if p_extra is null or p_extra not between 0 and 10 then
    raise exception 'mastery_lab: extra tries are 0 to 10' using errcode = '22023';
  end if;
  if exists (select 1 from public.video_answers a
               join public.videos v on v.id = v_va.video_id
              where a.assignment_id = v_va.id and a.student_id = p_student_id
                and v.tries_per_question is not null and a.try_number > v.tries_per_question + p_extra) then
    raise exception 'mastery_lab: they''ve already used more tries than that' using errcode = '23514';
  end if;
  insert into public.video_student_settings as s (assignment_id, class_id, teacher_id, student_id, extra_tries)
  values (v_va.id, v_va.class_id, v_uid, p_student_id, p_extra)
  on conflict (assignment_id, student_id) do update set extra_tries = excluded.extra_tries, updated_at = now();
end;
$$;


-- -----------------------------------------------------------------------------
-- 4. Scores
-- -----------------------------------------------------------------------------

-- One student's score on a period's video from the tries made by p_until:
-- points earned and possible (graded questions), how many questions are
-- done (right, out of tries, or a reflection written) of how many, when
-- the last was done (null until all are), how many were tried, and the
-- latest try. Only for the student themselves or the period's teacher;
-- anyone else gets an empty score.
create function private.video_scores(p_assignment_id uuid, p_student_id uuid, p_until timestamptz)
returns table (earned numeric, possible numeric, done integer, total integer, finished_at timestamptz,
               answered integer, last_answer_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  with va as (
    select va.id, va.video_id
      from public.video_assignments va
     where va.id = p_assignment_id
       and (p_student_id = (select auth.uid()) or va.teacher_id = (select auth.uid()))
  ), v as (
    select v.id, v.later_try_credit,
           case when v.tries_per_question is null then null
                else v.tries_per_question + coalesce((select s.extra_tries from public.video_student_settings s
                                                       where s.assignment_id = p_assignment_id and s.student_id = p_student_id), 0)
           end as allowed
      from public.videos v join va on va.video_id = v.id
  ), per as (
    select q.id, q.kind, q.graded, q.points, v.allowed, v.later_try_credit, t.*
      from v
      join public.video_questions q on q.video_id = v.id
      left join public.video_question_keys k on k.question_id = q.id
      cross join lateral (
        select count(*)::int as tries,
               min(a.try_number) filter (where a.choice_id = k.correct_choice_id) as right_try,
               min(a.answered_at) filter (where a.choice_id = k.correct_choice_id) as right_at,
               min(a.answered_at) as first_at,
               max(a.answered_at) as last_at
          from public.video_answers a
         where a.assignment_id = p_assignment_id and a.student_id = p_student_id and a.question_id = q.id
           and a.answered_at <= coalesce(p_until, 'infinity'::timestamptz)
           and (v.allowed is null or a.try_number <= v.allowed)
      ) t
  ), scored as (
    select per.*,
           case when kind = 'reflection' then first_at
                when right_try is not null then right_at
                when allowed is not null and tries >= allowed then last_at end as done_at,
           case when kind = 'choice' and graded and right_try is not null
                then points * case when right_try = 1 or later_try_credit = 'full' then 1
                                   when later_try_credit = 'half' then 0.5 else 0 end
                else 0 end as earned_points
      from per
  )
  select coalesce(sum(earned_points), 0),
         coalesce(sum(points) filter (where kind = 'choice' and graded), 0),
         (count(*) filter (where done_at is not null))::int,
         count(*)::int,
         case when count(*) > 0 and count(*) filter (where done_at is null) = 0 then max(done_at) end,
         (count(*) filter (where tries > 0))::int,
         max(last_at)
    from scored;
$$;

-- Whether a video counts toward the grade: it has a graded question. For
-- its teacher, or a student who can watch it; anyone else gets false.
create function private.video_is_graded(p_video_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (exists (select 1 from public.videos v where v.id = p_video_id and v.teacher_id = (select auth.uid()))
          or private.can_watch_video(p_video_id))
     and exists (select 1 from public.video_questions q
                  where q.video_id = p_video_id and q.kind = 'choice' and q.graded);
$$;


-- -----------------------------------------------------------------------------
-- 5. Students: questions and answers
-- -----------------------------------------------------------------------------

-- The student's open, live period video (fails closed: denied otherwise).
create function private.my_open_video(p_assignment_id uuid, p_student_id uuid)
returns public.video_assignments
language plpgsql
stable
set search_path = ''
as $$
declare
  v_va public.video_assignments;
begin
  select va.* into v_va from public.video_assignments va
    join public.classes c on c.id = va.class_id and c.archived_at is null
    join public.class_enrollments e on e.class_id = va.class_id and e.student_id = p_student_id and e.status = 'active'
    join public.videos v on v.id = va.video_id and v.archived_at is null
   where va.id = p_assignment_id and va.archived_at is null and va.opens_at <= now();
  if v_va.id is null then
    perform private.deny();
  end if;
  return v_va;
end;
$$;

-- One question as the student sees it: never the key, unless it may be
-- shown (out of tries with "show the right answer" on, or the video
-- finished with "rewatch with answers" on). Feedback once a try was wrong.
create function private.video_question_for_student(
  p_q public.video_questions, p_video public.videos, p_assignment_id uuid, p_student_id uuid, p_allowed integer, p_finished boolean)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with key as (
    select k.correct_choice_id from public.video_question_keys k where k.question_id = (p_q).id
  ), tries as (
    -- Right or not by the answer key as it is now.
    select a.try_number, a.choice_id, a.text_answer,
           case when a.choice_id is not null then a.choice_id = (select correct_choice_id from key) end as correct,
           a.answered_at
      from public.video_answers a
     where a.assignment_id = p_assignment_id and a.student_id = p_student_id and a.question_id = (p_q).id
       and (p_allowed is null or a.try_number <= p_allowed)
  ), st as (
    select count(*)::int as n,
           coalesce(bool_or(correct), false) as right_now,
           exists (select 1 from tries where correct is false) as any_wrong
      from tries
  )
  select jsonb_build_object(
    'id', (p_q).id,
    'at', (p_q).at_seconds,
    'kind', (p_q).kind,
    'graded', (p_q).graded,
    'points', (p_q).points,
    'prompt', (p_q).prompt,
    'rewatchFrom', private.video_rewatch_from((p_q).id),
    'choices', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'body', c.body) order by c.position)
                           from public.video_question_choices c where c.question_id = (p_q).id), '[]'::jsonb),
    'triesAllowed', case when (p_q).kind = 'choice' then p_allowed end,
    'tries', coalesce((select jsonb_agg(jsonb_build_object('try', t.try_number, 'choiceId', t.choice_id, 'text', t.text_answer,
                                                         'correct', t.correct, 'at', t.answered_at) order by t.try_number)
                         from tries t), '[]'::jsonb),
    'done', case when (p_q).kind = 'reflection' then st.n > 0
                 else st.right_now or (p_allowed is not null and st.n >= p_allowed) end,
    'feedback', case when st.any_wrong then (p_q).feedback end,
    'rightChoiceId', case
       when (p_q).kind <> 'choice' then null
       when st.right_now then (select correct_choice_id from key)
       when p_allowed is not null and st.n >= p_allowed and (p_video).show_answer_after then (select correct_choice_id from key)
       when p_finished and (p_video).rewatch_with_answers then (select correct_choice_id from key)
     end)
  from st;
$$;

-- A student's questions on a period's video, in time order, with their
-- tries and their score so far: {finished, finishedAt, earned, possible,
-- done, total, questions: [...]}.
create function public.my_video_questions(p_assignment_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := private.require_role('student');
  v_va      public.video_assignments;
  v_video   public.videos;
  v_allowed integer;
  v_s       record;
begin
  v_va := private.my_open_video(p_assignment_id, v_uid);
  select * into v_video from public.videos v where v.id = v_va.video_id;
  v_allowed := case when v_video.tries_per_question is null then null
                    else v_video.tries_per_question + coalesce((select s.extra_tries from public.video_student_settings s
                                                                 where s.assignment_id = v_va.id and s.student_id = v_uid), 0) end;
  select * into v_s from private.video_scores(v_va.id, v_uid, null);
  return jsonb_build_object(
    'finished', v_s.finished_at is not null,
    'finishedAt', v_s.finished_at,
    'earned', v_s.earned,
    'possible', v_s.possible,
    'done', v_s.done,
    'total', v_s.total,
    'laterTryCredit', v_video.later_try_credit,
    'showAnswerAfter', v_video.show_answer_after,
    'rewatchWithAnswers', v_video.rewatch_with_answers,
    'questions', coalesce((
      select jsonb_agg(private.video_question_for_student(q, v_video, v_va.id, v_uid, v_allowed, v_s.finished_at is not null)
                       order by q.at_seconds, q.created_at)
        from public.video_questions q where q.video_id = v_video.id), '[]'::jsonb));
end;
$$;

-- A student's try at one question: p_choice_id for multiple choice, p_text
-- for a reflection. Refused unless they reached it (their saved furthest
-- point, 3 s of slack), have tries left, and it isn't done. Returns the
-- question as my_video_questions shows it, plus {correct, finished}.
create function public.answer_video_question(p_assignment_id uuid, p_question_id uuid, p_choice_id uuid, p_text text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := private.require_role('student');
  v_va      public.video_assignments;
  v_video   public.videos;
  v_q       public.video_questions;
  v_prog    public.video_progress;
  v_allowed integer;
  v_tries   integer;
  v_right   boolean;
  v_correct boolean;
  v_s       record;
begin
  v_va := private.my_open_video(p_assignment_id, v_uid);
  select * into v_video from public.videos v where v.id = v_va.video_id;
  select * into v_q from public.video_questions q where q.id = p_question_id and q.video_id = v_video.id;
  if v_q.id is null then
    perform private.deny();
  end if;
  -- One try at a time per student (and the furthest point as saved).
  select * into v_prog from public.video_progress p
   where p.assignment_id = v_va.id and p.student_id = v_uid
   for no key update;
  if v_prog.assignment_id is null or v_prog.furthest_seconds + 3 < v_q.at_seconds then
    raise exception 'mastery_lab: watch up to this question first' using errcode = '23514';
  end if;

  v_allowed := case when v_video.tries_per_question is null then null
                    else v_video.tries_per_question + coalesce((select s.extra_tries from public.video_student_settings s
                                                                 where s.assignment_id = v_va.id and s.student_id = v_uid), 0) end;
  select count(*)::int,
         coalesce(bool_or(a.choice_id = (select k.correct_choice_id from public.video_question_keys k where k.question_id = v_q.id)), false)
    into v_tries, v_right
    from public.video_answers a
   where a.assignment_id = v_va.id and a.student_id = v_uid and a.question_id = v_q.id;
  if (v_q.kind = 'reflection' and v_tries > 0) or v_right
     or (v_q.kind = 'choice' and v_allowed is not null and v_tries >= v_allowed) then
    raise exception 'mastery_lab: you''ve already answered this question' using errcode = '23514';
  end if;

  if v_q.kind = 'choice' then
    if p_choice_id is null or p_text is not null
       or not exists (select 1 from public.video_question_choices c where c.id = p_choice_id and c.question_id = v_q.id) then
      raise exception 'mastery_lab: choose an answer' using errcode = '22023';
    end if;
    v_correct := p_choice_id = (select k.correct_choice_id from public.video_question_keys k where k.question_id = v_q.id);
    insert into public.video_answers (assignment_id, class_id, student_id, question_id, try_number, choice_id, correct)
    values (v_va.id, v_va.class_id, v_uid, v_q.id, v_tries + 1, p_choice_id, coalesce(v_correct, false));
  else
    if p_choice_id is not null or p_text is null or char_length(btrim(p_text)) not between 1 and 5000 then
      raise exception 'mastery_lab: write your answer' using errcode = '22023';
    end if;
    insert into public.video_answers (assignment_id, class_id, student_id, question_id, try_number, text_answer)
    values (v_va.id, v_va.class_id, v_uid, v_q.id, 1, btrim(p_text));
  end if;

  select * into v_s from private.video_scores(v_va.id, v_uid, null);
  return private.video_question_for_student(v_q, v_video, v_va.id, v_uid, v_allowed, v_s.finished_at is not null)
         || jsonb_build_object('correct', v_correct, 'finished', v_s.finished_at is not null,
                               'earned', v_s.earned, 'possible', v_s.possible, 'doneCount', v_s.done, 'total', v_s.total);
end;
$$;


-- -----------------------------------------------------------------------------
-- 6. Read rules
-- -----------------------------------------------------------------------------

alter table public.video_questions enable row level security;
alter table public.video_question_choices enable row level security;
alter table public.video_question_keys enable row level security;
alter table public.video_answers enable row level security;

-- Teachers read their own. Students read questions only through
-- my_video_questions (it hides what they mustn't see yet).
create policy video_questions_select on public.video_questions
  for select to authenticated using (teacher_id = (select auth.uid()));
create policy video_question_choices_select on public.video_question_choices
  for select to authenticated
  using (exists (select 1 from public.video_questions q where q.id = question_id and q.teacher_id = (select auth.uid())));
create policy video_question_keys_select on public.video_question_keys
  for select to authenticated using (teacher_id = (select auth.uid()));
create policy video_answers_select on public.video_answers
  for select to authenticated
  using (student_id = (select auth.uid()) or private.is_class_teacher(class_id));


-- -----------------------------------------------------------------------------
-- 7. Late waivers and the gradebook
-- -----------------------------------------------------------------------------

alter table public.late_waivers
  add column video_assignment_id uuid references public.video_assignments (id) on delete cascade;
alter table public.late_waivers drop constraint late_waivers_one_item;
alter table public.late_waivers add constraint late_waivers_one_item
  check (num_nonnulls(assignment_id, lab_assignment_id, assessment_assignment_id, video_assignment_id) = 1);
create index late_waivers_video_idx on public.late_waivers (video_assignment_id, student_id, id) where video_assignment_id is not null;

create or replace function private.late_waived(p_kind text, p_item_id uuid, p_student_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select w.waived from public.late_waivers w
     where w.student_id = p_student_id
       and case p_kind when 'practice' then w.assignment_id
                       when 'lab' then w.lab_assignment_id
                       when 'assessment' then w.assessment_assignment_id
                       when 'video' then w.video_assignment_id end = p_item_id
       and (w.student_id = (select auth.uid()) or w.teacher_id = (select auth.uid()) or (select auth.uid()) is null)
     order by w.id desc
     limit 1), false);
$$;

create or replace function public.set_late_waiver(p_kind text, p_item_id uuid, p_student_id uuid, p_waived boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_role('teacher');
  v_class uuid;
begin
  if p_kind is null or p_kind not in ('practice', 'lab', 'assessment', 'video') or p_waived is null then
    raise exception 'mastery_lab: invalid waiver' using errcode = '22023';
  end if;
  v_class := case p_kind
    when 'practice' then (select a.class_id from public.assignments a where a.id = p_item_id and a.teacher_id = v_uid)
    when 'lab' then (select la.class_id from public.lab_assignments la where la.id = p_item_id and la.teacher_id = v_uid)
    when 'video' then (select va.class_id from public.video_assignments va where va.id = p_item_id and va.teacher_id = v_uid)
    else (select aa.class_id from public.assessment_assignments aa where aa.id = p_item_id and aa.teacher_id = v_uid)
  end;
  if v_class is null
     or not exists (select 1 from public.class_enrollments e where e.class_id = v_class and e.student_id = p_student_id) then
    perform private.deny();
  end if;
  if private.late_waived(p_kind, p_item_id, p_student_id) is distinct from p_waived then
    insert into public.late_waivers (teacher_id, student_id, assignment_id, lab_assignment_id, assessment_assignment_id,
                                     video_assignment_id, waived)
    values (v_uid, p_student_id,
            case when p_kind = 'practice' then p_item_id end,
            case when p_kind = 'lab' then p_item_id end,
            case when p_kind = 'assessment' then p_item_id end,
            case when p_kind = 'video' then p_item_id end,
            p_waived);
  end if;
  return p_waived;
end;
$$;

-- One row per student and period video, for the teacher (current school
-- year, their own periods), like lab_gradebook_cells. A video counts
-- toward the grade once it has a graded question. Before the student's due
-- time: their score so far. After it: the score from tries made by then;
-- tries after it are late (with the class's late policy: the late score,
-- less the deduction, if higher; without one: shown as "Late: 90%").
-- status: not_started · in_progress · handed_in (finished, not yet due) ·
-- graded · late · missing.
create view public.video_gradebook_cells
with (security_invoker = true) as
with cells as (
  select va.id as video_assignment_id,
         va.teacher_id,
         c.course_id,
         va.class_id,
         act.id as activity_id,
         va.video_id,
         act.unit_id,
         act.position as activity_position,
         private.video_is_graded(va.video_id) as graded,
         va.opens_at,
         va.due_at as class_due_at,
         (va.archived_at is null and v.archived_at is null and c.archived_at is null) as live,
         ce.student_id,
         ce.status as enrollment_status,
         greatest(va.due_at, coalesce(ss.due_at, va.due_at)) as effective_due_at,
         coalesce(ss.extra_tries, 0) as extra_tries,
         p.assignment_id is not null as started,
         p.furthest_seconds,
         p.updated_at as last_watched_at
    from public.video_assignments va
    join public.classes c on c.id = va.class_id
    join public.courses co on co.id = c.course_id
    join public.videos v on v.id = va.video_id
    join public.activities act on act.video_id = va.video_id
    join public.class_enrollments ce on ce.class_id = va.class_id
    left join public.video_student_settings ss on ss.assignment_id = va.id and ss.student_id = ce.student_id
    left join public.video_progress p on p.assignment_id = va.id and p.student_id = ce.student_id
   where co.school_year = private.current_school_year() and va.teacher_id = (select auth.uid())
), scored as (
  select cells.*,
         case when cells.graded then private.late_policy(cells.course_id) end as policy,
         s_all.earned, s_all.possible, s_all.done, s_all.total, s_all.finished_at, s_all.answered, s_all.last_answer_at,
         s_due.earned as earned_by_due, s_due.done as done_by_due, s_due.finished_at as finished_by_due_at,
         s_due.answered as answered_by_due,
         cells.graded and cells.effective_due_at is not null and now() > cells.effective_due_at as past_due
    from cells
    cross join lateral private.video_scores(cells.video_assignment_id, cells.student_id, null) s_all
    cross join lateral private.video_scores(cells.video_assignment_id, cells.student_id, cells.effective_due_at) s_due
   where exists (
     select 1 from public.class_enrollment_events ev
      where ev.class_id = cells.class_id and ev.student_id = cells.student_id
        and ev.event in ('joined', 'restored')
        and ev.occurred_at <= coalesce(cells.effective_due_at, 'infinity'::timestamptz)
        and coalesce((select rm.occurred_at from public.class_enrollment_events rm
                       where rm.class_id = ev.class_id and rm.student_id = ev.student_id
                         and rm.event = 'removed' and rm.id > ev.id
                       order by rm.id limit 1), 'infinity'::timestamptz) >= cells.opens_at)
), pct as (
  select scored.*,
         case when possible > 0 then round(earned * 100 / possible, 2) end as score_pct,
         case when possible > 0 then round(earned_by_due * 100 / possible, 2) end as score_by_due_pct,
         case when policy is not null
              then private.late_waived('video', video_assignment_id, student_id) else false end as waived,
         -- Worked on after the due time (a try then).
         past_due and coalesce(last_answer_at > effective_due_at, false) as late_work
    from scored
), graded_cells as (
  select pct.*,
         case when late_work and policy is not null
              then private.late_score(policy, score_pct,
                     case when waived then 0
                          else private.late_points(policy, effective_due_at, coalesce(finished_at, last_answer_at)) end)
         end as late_adj
    from pct
)
select video_assignment_id,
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
       started or answered > 0 as started,
       furthest_seconds,
       last_watched_at,
       earned as points_earned,
       possible as points_possible,
       done as questions_done,
       total as questions_total,
       finished_at,
       last_answer_at,
       score_pct,
       past_due,
       case
         when not past_due then
           case when finished_at is not null and graded then 'handed_in'
                when started or answered > 0 then 'in_progress'
                else 'not_started' end
         when finished_by_due_at is not null then 'graded'
         when late_work and answered_by_due = 0 then 'late'
         when answered_by_due > 0 then 'graded'
         else 'missing'
       end as status,
       case
         when not past_due then null
         when policy is not null then
           case when finished_by_due_at is not null then score_by_due_pct
                when answered_by_due = 0 and late_adj is null then private.missing_grade(policy)
                else greatest(case when answered_by_due > 0 then score_by_due_pct end, late_adj) end
         else coalesce(score_by_due_pct, 0)
       end as grade_pct,
       case when policy is null and late_work and score_pct > coalesce(score_by_due_pct, -1) then score_pct end as late_pct,
       coalesce(late_work and score_pct > coalesce(score_by_due_pct, -1), false) as late,
       case when policy is not null and late_adj is not null and late_adj > coalesce(case when answered_by_due > 0 then score_by_due_pct end, -1)
            then score_pct - late_adj else 0 end as late_deduction,
       waived as late_waived,
       false as excused,
       policy is not null as policy_on
  from graded_cells;


-- -----------------------------------------------------------------------------
-- 8. Copying, removing, and the student view
-- -----------------------------------------------------------------------------

create or replace function private.copy_video(p_video_id uuid, p_course_id uuid, p_unit_id uuid, p_title text, p_position integer)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_src   public.videos;
  v_id    uuid;
  v_count integer;
  v_q     public.video_questions;
  v_new_q uuid;
  v_src_course uuid;
begin
  select * into v_src from public.videos v where v.id = p_video_id;
  v_src_course := (select a.course_id from public.activities a where a.video_id = p_video_id);
  insert into public.videos (teacher_id, title, source, url, provider_id, thumbnail_url, duration_seconds,
                             start_seconds, end_seconds, note, skip_mode, max_speed, captions_on,
                             tries_per_question, later_try_credit, show_answer_after, rewatch_with_answers)
  values (v_src.teacher_id, left(coalesce(p_title, v_src.title), 200), v_src.source, v_src.url, v_src.provider_id,
          v_src.thumbnail_url, v_src.duration_seconds, v_src.start_seconds, v_src.end_seconds, v_src.note,
          v_src.skip_mode, v_src.max_speed, v_src.captions_on,
          v_src.tries_per_question, v_src.later_try_credit, v_src.show_answer_after, v_src.rewatch_with_answers)
  returning id into v_id;

  -- Its questions, choices and keys (a skill tag stays only if the skill is in the new class).
  for v_q in select * from public.video_questions q where q.video_id = p_video_id order by q.at_seconds, q.created_at loop
    insert into public.video_questions (video_id, teacher_id, at_seconds, kind, graded, prompt, points, objective_id,
                                        rewatch_from, feedback, bank_question_id)
    values (v_id, v_q.teacher_id, v_q.at_seconds, v_q.kind, v_q.graded, v_q.prompt, v_q.points,
            case when v_q.objective_id is not null and private.skill_in_course(v_q.objective_id, p_course_id)
                 then v_q.objective_id end,
            v_q.rewatch_from, v_q.feedback, v_q.bank_question_id)
    returning id into v_new_q;
    insert into public.video_question_choices (question_id, body, position)
    select v_new_q, c.body, c.position from public.video_question_choices c where c.question_id = v_q.id;
    insert into public.video_question_keys (question_id, teacher_id, correct_choice_id)
    select v_new_q, k.teacher_id, nc.id
      from public.video_question_keys k
      join public.video_question_choices oc on oc.id = k.correct_choice_id
      join public.video_question_choices nc on nc.question_id = v_new_q and nc.position = oc.position
     where k.question_id = v_q.id;
  end loop;

  select count(*)::int into v_count from public.activities a
   where a.course_id = p_course_id and a.unit_id is not distinct from p_unit_id;
  if p_position is not null and p_position between 1 and v_count then
    update public.activities a set position = a.position + 1
     where a.course_id = p_course_id and a.unit_id is not distinct from p_unit_id and a.position >= p_position;
  end if;
  insert into public.activities (teacher_id, course_id, unit_id, position, kind, video_id, category_id)
  values (v_src.teacher_id, p_course_id, p_unit_id,
          case when p_position is not null and p_position between 1 and v_count then p_position else v_count + 1 end,
          'video', v_id,
          (select a.category_id from public.activities a
            where a.video_id = p_video_id and a.course_id = p_course_id));
  perform private.renumber_activities(p_course_id, p_unit_id);
  return v_id;
end;
$$;

create or replace function public.remove_video(p_video_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_act public.activities;
begin
  perform private.lock_own_video(p_video_id, v_uid);
  select * into v_act from public.activities a where a.video_id = p_video_id;
  perform private.lock_own_course(v_act.course_id, v_uid);
  if exists (select 1 from public.video_progress p
               join public.video_assignments va on va.id = p.assignment_id
              where va.video_id = p_video_id)
     or exists (select 1 from public.video_answers a
                  join public.video_questions q on q.id = a.question_id
                 where q.video_id = p_video_id) then
    raise exception 'mastery_lab: students have started this video; archive it instead' using errcode = '23514';
  end if;
  delete from public.late_waivers w
   using public.video_assignments va
   where va.id = w.video_assignment_id and va.video_id = p_video_id;
  delete from public.video_student_settings s
   using public.video_assignments va
   where va.id = s.assignment_id and va.video_id = p_video_id;
  delete from public.video_assignments va where va.video_id = p_video_id;
  delete from public.activities a where a.id = v_act.id;
  delete from public.videos v where v.id = p_video_id;  -- its questions go with it
  perform private.renumber_activities(v_act.course_id, v_act.unit_id);
end;
$$;

-- Google Drive videos can't have questions, so "I've watched it" stays as
-- it was. Replacing a link with a Drive link is refused once it has questions.
create or replace function public.replace_video_link(
  p_video_id uuid,
  p_source text,
  p_url text,
  p_provider_id text,
  p_thumbnail_url text,
  p_duration integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  perform private.lock_own_video(p_video_id, v_uid);
  perform private.check_video_link(p_source, p_url, p_provider_id, p_thumbnail_url, p_duration);
  if p_source = 'drive' and exists (select 1 from public.video_questions q where q.video_id = p_video_id) then
    raise exception 'mastery_lab: Google Drive videos can''t have questions; remove them first' using errcode = '23514';
  end if;
  update public.videos v
     set source = p_source, url = p_url, provider_id = p_provider_id, thumbnail_url = p_thumbnail_url,
         duration_seconds = p_duration, start_seconds = null, end_seconds = null, updated_at = now()
   where v.id = p_video_id;
end;
$$;

-- The student view, with the questions: how many, possible points, how
-- many done, and when finished (all done). Columns appended at the end.
create or replace view public.my_video_assignments
with (security_invoker = true) as
select
  va.id as video_assignment_id,
  va.class_id,
  c.course_id,
  act.id as activity_id,
  act.unit_id,
  act.position as activity_position,
  v.id as video_id,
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
  va.opens_at,
  va.due_at as class_due_at,
  greatest(va.due_at, coalesce(ss.due_at, va.due_at)) as effective_due_at,
  p.position_seconds,
  p.furthest_seconds,
  p.started_at,
  p.updated_at as last_watched_at,
  p.completed_at,
  case when p.completed_at is not null then 'watched'
       when p.assignment_id is not null then 'in_progress'
       else 'not_started' end as status,
  s.total as questions_total,
  s.done as questions_done,
  s.possible as points_possible,
  s.earned as points_earned,
  s.finished_at,
  private.video_is_graded(v.id) as graded,
  -- The category's name for "Counts toward Homework".
  (select g.name from public.gradebook_categories g where g.id = act.category_id) as category_name
from public.video_assignments va
join public.classes c on c.id = va.class_id and c.archived_at is null
join public.class_enrollments ce
  on ce.class_id = va.class_id and ce.student_id = (select auth.uid()) and ce.status = 'active'
join public.videos v on v.id = va.video_id and v.archived_at is null
join public.activities act on act.video_id = v.id
left join public.video_student_settings ss on ss.assignment_id = va.id and ss.student_id = ce.student_id
left join public.video_progress p on p.assignment_id = va.id and p.student_id = ce.student_id
cross join lateral private.video_scores(va.id, ce.student_id, null) s
where va.archived_at is null and va.opens_at <= now();


-- -----------------------------------------------------------------------------
-- 9. Privileges
-- -----------------------------------------------------------------------------

revoke all on public.video_questions, public.video_question_choices, public.video_question_keys, public.video_answers
  from anon, authenticated, service_role;
grant select on public.video_questions, public.video_question_choices, public.video_question_keys, public.video_answers
  to authenticated;
revoke all on public.video_gradebook_cells from anon, authenticated, service_role;
grant select on public.video_gradebook_cells to authenticated;
revoke all on public.my_video_assignments from anon, authenticated, service_role;
grant select on public.my_video_assignments to authenticated;

revoke all on function
  private.check_video_setting(text, jsonb),
  private.apply_video_defaults(uuid, uuid),
  private.video_rewatch_from(uuid),
  private.video_has_answers(uuid),
  private.check_video_question(public.videos, text, integer, jsonb),
  private.write_video_choices(uuid, uuid, jsonb, integer),
  private.video_scores(uuid, uuid, timestamptz),
  private.video_is_graded(uuid),
  private.my_open_video(uuid, uuid),
  private.video_question_for_student(public.video_questions, public.videos, uuid, uuid, integer, boolean),
  public.add_video_question(uuid, text, integer, jsonb),
  public.update_video_question(uuid, jsonb),
  public.move_video_question(uuid, integer),
  public.remove_video_question(uuid),
  public.add_video_question_from_bank(uuid, uuid, integer),
  public.save_video_question_to_bank(uuid, uuid),
  public.set_video_student_extra_tries(uuid, uuid, integer),
  public.my_video_questions(uuid),
  public.answer_video_question(uuid, uuid, uuid, text)
from public, anon, authenticated, service_role;

-- Used inside the views (security_invoker), as the signed-in user; each
-- one only answers for the caller's own rows.
grant execute on function
  private.video_scores(uuid, uuid, timestamptz),
  private.video_is_graded(uuid)
to authenticated;
grant execute on function
  public.add_video_question(uuid, text, integer, jsonb),
  public.update_video_question(uuid, jsonb),
  public.move_video_question(uuid, integer),
  public.remove_video_question(uuid),
  public.add_video_question_from_bank(uuid, uuid, integer),
  public.save_video_question_to_bank(uuid, uuid),
  public.set_video_student_extra_tries(uuid, uuid, integer),
  public.my_video_questions(uuid),
  public.answer_video_question(uuid, uuid, uuid, text)
to authenticated;
