-- Unit videos V3: results, changes after students answer, and edge cases
-- (docs/unit-videos-design.md; docs/review/unit-video-results.md).
--
-- Additive. No stored scores, grades or attempts change: every answer stays
-- as it was, and scores are still worked out from answers and the current
-- right answers.
--
--   1. Excuse: one student (video_student_settings.excused), or everyone
--      who hasn't finished in a period ("Excuse it" for a broken link:
--      video_assignments.excused_at; earned scores stay).
--   2. A link that stopped working: students' players report it
--      (videos.problem_at); replacing the link, or "It plays now", clears it.
--   3. Changes that would change scores, once students have answered, wait
--      as "not applied yet" (video_questions.pending, videos.pending_settings)
--      until the teacher applies or undoes them.
--   4. A question a student stopped at because their answer was right then
--      stays answered when the right answer changes later (done uses the
--      stored correct flag too); points still follow the current key.
--   5. The gradebook view gets Excused and Canvas's late/missing states,
--      and videos join grade_sync_states.
--   6. The student view says when the video is excused or reported broken.

-- -----------------------------------------------------------------------------
-- 1. Columns
-- -----------------------------------------------------------------------------

alter table public.video_student_settings
  add column excused boolean not null default false;

alter table public.video_assignments
  add column excused_at timestamptz;

alter table public.videos
  add column problem_at timestamptz,
  add column pending_settings jsonb
    constraint videos_pending_settings_object check (pending_settings is null or jsonb_typeof(pending_settings) = 'object');

alter table public.video_questions
  add column pending jsonb
    constraint video_questions_pending_object check (pending is null or jsonb_typeof(pending) = 'object');

-- A new link clears "stopped working".
create function private.tg_video_link_changed()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.url is distinct from old.url or new.source is distinct from old.source then
    new.problem_at := null;
  end if;
  return new;
end;
$$;
create trigger videos_link_changed
  before update on public.videos
  for each row execute function private.tg_video_link_changed();


-- -----------------------------------------------------------------------------
-- 2. Scores: a question answered right at the time stays answered
-- -----------------------------------------------------------------------------
-- As in 20270106120000, plus:
--   * a question answered right at the time (video_answers.correct) stays
--     answered if the right answer changes later; points still follow the
--     current right answer;
--   * with mastery_lab.video_preview set to the video's id (for one
--     transaction, by private.video_pending_changes), the changes waiting
--     to be applied are used, to count whose score they'd change.
create or replace function private.video_scores(p_assignment_id uuid, p_student_id uuid, p_until timestamptz)
returns table (earned numeric, possible numeric, done integer, total integer, finished_at timestamptz,
               answered integer, last_answer_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  with va as (
    select va.id, va.video_id, va.teacher_id
      from public.video_assignments va
     where va.id = p_assignment_id
       and (p_student_id = (select auth.uid()) or va.teacher_id = (select auth.uid()))
  ), v as (
    select v.id,
           -- Only the teacher's own preview counts (a student setting it changes nothing).
           (coalesce(nullif(current_setting('mastery_lab.video_preview', true), ''), '-') = v.id::text
            and va.teacher_id = (select auth.uid())) as preview,
           v.pending_settings,
           v.later_try_credit as applied_credit,
           case when v.tries_per_question is null then null
                else v.tries_per_question + coalesce((select s.extra_tries from public.video_student_settings s
                                                       where s.assignment_id = p_assignment_id and s.student_id = p_student_id), 0)
           end as allowed
      from public.videos v join va on va.video_id = v.id
  ), qs as (
    select q.id, q.kind, v.allowed,
           case when v.preview then coalesce(v.pending_settings->>'later_try_credit', v.applied_credit) else v.applied_credit end as later_try_credit,
           case when v.preview then coalesce((q.pending->>'graded')::boolean, q.graded) else q.graded end as graded,
           case when v.preview then coalesce((q.pending->>'points')::numeric, q.points) else q.points end as points,
           case when v.preview and q.pending ? 'correct_index'
                then (select c.id from public.video_question_choices c
                       where c.question_id = q.id and c.position = (q.pending->>'correct_index')::integer)
                else (select k.correct_choice_id from public.video_question_keys k where k.question_id = q.id)
           end as key_id
      from v
      join public.video_questions q on q.video_id = v.id
  ), per as (
    select qs.*, t.*
      from qs
      cross join lateral (
        select count(*)::int as tries,
               min(a.try_number) filter (where a.choice_id = qs.key_id) as right_try,
               min(a.answered_at) filter (where a.choice_id = qs.key_id) as right_at,
               -- Right when they answered (the right answer may have changed since).
               min(a.answered_at) filter (where a.correct) as stopped_at,
               min(a.answered_at) as first_at,
               max(a.answered_at) as last_at
          from public.video_answers a
         where a.assignment_id = p_assignment_id and a.student_id = p_student_id and a.question_id = qs.id
           and a.answered_at <= coalesce(p_until, 'infinity'::timestamptz)
           and (qs.allowed is null or a.try_number <= qs.allowed)
      ) t
  ), scored as (
    select per.*,
           case when kind = 'reflection' then first_at
                when right_try is not null or stopped_at is not null then least(right_at, stopped_at)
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

-- How many students' scores the changes waiting on a video would change
-- (as private.late_policy_changes does for the late policy): each
-- student's score with what's applied, then with the waiting changes.
create function private.video_pending_changes(p_video_id uuid)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_before jsonb;
  v_after  jsonb;
  v_n      integer;
begin
  perform set_config('mastery_lab.video_preview', '', true);
  select coalesce(jsonb_object_agg(x.k, x.score), '{}'::jsonb) into v_before
    from (select va.id || ':' || a.student_id as k, jsonb_build_array(s.earned, s.possible) as score
            from public.video_assignments va
            join (select distinct ans.assignment_id, ans.student_id from public.video_answers ans) a on a.assignment_id = va.id
            cross join lateral private.video_scores(va.id, a.student_id, null) s
           where va.video_id = p_video_id) x;
  perform set_config('mastery_lab.video_preview', p_video_id::text, true);
  select coalesce(jsonb_object_agg(x.k, x.score), '{}'::jsonb) into v_after
    from (select va.id || ':' || a.student_id as k, jsonb_build_array(s.earned, s.possible) as score
            from public.video_assignments va
            join (select distinct ans.assignment_id, ans.student_id from public.video_answers ans) a on a.assignment_id = va.id
            cross join lateral private.video_scores(va.id, a.student_id, null) s
           where va.video_id = p_video_id) x;
  perform set_config('mastery_lab.video_preview', '', true);
  select count(*) into v_n from jsonb_each(v_after) a where (v_before -> a.key) is distinct from a.value;
  return v_n;
end;
$$;

-- What's waiting on the video, for the "Not applied yet" bar:
--   {"waiting": how many changes, "students": whose scores they'd change}.
create function public.video_pending_of(p_video_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := private.require_role('teacher');
  v_waiting integer;
begin
  if not exists (select 1 from public.videos v where v.id = p_video_id and v.teacher_id = v_uid) then
    perform private.deny();
  end if;
  v_waiting := (select count(*) from public.video_questions q where q.video_id = p_video_id and q.pending is not null)
             + (select count(*) from public.videos v where v.id = p_video_id and v.pending_settings is not null);
  return jsonb_build_object('waiting', v_waiting,
                            'students', case when v_waiting > 0 then private.video_pending_changes(p_video_id) else 0 end);
end;
$$;

create or replace function private.video_question_for_student(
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
    select a.try_number, a.choice_id, a.text_answer, a.correct as correct_then,
           case when a.choice_id is not null then a.choice_id = (select correct_choice_id from key) end as correct,
           a.answered_at
      from public.video_answers a
     where a.assignment_id = p_assignment_id and a.student_id = p_student_id and a.question_id = (p_q).id
       and (p_allowed is null or a.try_number <= p_allowed)
  ), st as (
    select count(*)::int as n,
           coalesce(bool_or(correct), false) as right_now,
           coalesce(bool_or(correct_then), false) as right_then,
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
                 else st.right_now or st.right_then or (p_allowed is not null and st.n >= p_allowed) end,
    'feedback', case when st.any_wrong then (p_q).feedback end,
    'rightChoiceId', case
       when (p_q).kind <> 'choice' then null
       when st.right_now then (select correct_choice_id from key)
       when ((p_allowed is not null and st.n >= p_allowed) or st.right_then) and (p_video).show_answer_after then (select correct_choice_id from key)
       when p_finished and (p_video).rewatch_with_answers then (select correct_choice_id from key)
     end)
  from st;
$$;
create or replace function public.answer_video_question(p_assignment_id uuid, p_question_id uuid, p_choice_id uuid, p_text text)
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
         coalesce(bool_or(a.correct or a.choice_id = (select k.correct_choice_id from public.video_question_keys k where k.question_id = v_q.id)), false)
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
-- 3. Changes that would change scores wait until applied
-- -----------------------------------------------------------------------------
create or replace function public.update_video_question(p_question_id uuid, p_fields jsonb)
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
  v_pending jsonb;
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
    if p_fields ? 'choices' and jsonb_array_length(p_fields->'choices')
             <> (select count(*) from public.video_question_choices c where c.question_id = p_question_id) then
      raise exception 'mastery_lab: students have answered this question, so it keeps its number of choices'
        using errcode = '23514';
    end if;
    -- The right answer, points and "counts toward the grade" wait as
    -- "not applied yet" until the teacher applies them (apply_video_changes);
    -- set back to what's applied, they stop waiting.
    v_pending := coalesce(v_q.pending, '{}'::jsonb);
    if p_fields ? 'graded' then
      v_pending := case when (v_q.kind = 'choice' and (p_fields->>'graded')::boolean) = v_q.graded then v_pending - 'graded'
                        else v_pending || jsonb_build_object('graded', v_q.kind = 'choice' and (p_fields->>'graded')::boolean) end;
    end if;
    if p_fields ? 'points' then
      v_pending := case when (p_fields->>'points')::numeric = v_q.points then v_pending - 'points'
                        else v_pending || jsonb_build_object('points', (p_fields->>'points')::numeric) end;
    end if;
    if p_fields ? 'correct_index' then
      if (p_fields->>'correct_index')::integer not between 1
           and (select count(*) from public.video_question_choices c where c.question_id = p_question_id) then
        raise exception 'mastery_lab: choose the right answer' using errcode = '22023';
      end if;
      v_pending := case when (p_fields->>'correct_index')::integer = v_correct then v_pending - 'correct_index'
                        else v_pending || jsonb_build_object('correct_index', (p_fields->>'correct_index')::integer) end;
    end if;
    update public.video_questions q set pending = nullif(v_pending, '{}'::jsonb) where q.id = p_question_id;
    p_fields := p_fields - 'graded' - 'points';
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
      -- Once answered, it waits as "not applied yet" (apply_video_changes).
      if v_answered then
        v_video.pending_settings := case
          when (p_settings->>'later_try_credit') = v_video.later_try_credit
            then nullif(coalesce(v_video.pending_settings, '{}'::jsonb) - 'later_try_credit', '{}'::jsonb)
          else coalesce(v_video.pending_settings, '{}'::jsonb) || jsonb_build_object('later_try_credit', p_settings->>'later_try_credit')
        end;
      else
        v_video.later_try_credit := p_settings->>'later_try_credit';
      end if;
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
         pending_settings = v_video.pending_settings,
         updated_at = now()
   where v.id = v_video.id;
end;
$$;

-- Apply every change waiting on the video: the questions' right answers,
-- points and "counts toward the grade", and what a later try earns. Scores
-- follow at once (they're worked out from the answers). Returns how many
-- changes were applied.
create function public.apply_video_changes(p_video_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_role('teacher');
  v_video public.videos;
  v_q     public.video_questions;
  v_n     integer := 0;
begin
  v_video := private.lock_own_video(p_video_id, v_uid);
  for v_q in select * from public.video_questions q where q.video_id = p_video_id and q.pending is not null for update loop
    if v_q.pending ? 'correct_index' then
      update public.video_question_keys k
         set correct_choice_id = (select c.id from public.video_question_choices c
                                   where c.question_id = v_q.id and c.position = (v_q.pending->>'correct_index')::integer)
       where k.question_id = v_q.id;
    end if;
    update public.video_questions q
       set points = coalesce((v_q.pending->>'points')::numeric, q.points),
           graded = coalesce((v_q.pending->>'graded')::boolean, q.graded),
           pending = null,
           updated_at = now()
     where q.id = v_q.id;
    v_n := v_n + 1;
  end loop;
  if v_video.pending_settings is not null then
    update public.videos v
       set later_try_credit = coalesce(v.pending_settings->>'later_try_credit', v.later_try_credit),
           pending_settings = null
     where v.id = p_video_id;
    v_n := v_n + 1;
  end if;
  update public.videos v set updated_at = now() where v.id = p_video_id;
  return v_n;
end;
$$;

-- Undo every change waiting on the video (nothing applied changes).
create function public.undo_video_changes(p_video_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  perform private.lock_own_video(p_video_id, v_uid);
  update public.video_questions q set pending = null where q.video_id = p_video_id and q.pending is not null;
  update public.videos v set pending_settings = null where v.id = p_video_id;
end;
$$;


-- -----------------------------------------------------------------------------
-- 4. Excuse, and links that stopped working
-- -----------------------------------------------------------------------------

-- One student: excused (no grade, not Missing), or not.
create function public.set_video_student_excused(p_assignment_id uuid, p_student_id uuid, p_excused boolean)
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
  if p_excused is null then
    raise exception 'mastery_lab: invalid request' using errcode = '22023';
  end if;
  insert into public.video_student_settings as s (assignment_id, class_id, teacher_id, student_id, excused)
  values (v_va.id, v_va.class_id, v_uid, p_student_id, p_excused)
  on conflict (assignment_id, student_id) do update set excused = excluded.excused, updated_at = now();
end;
$$;

-- "Excuse it": everyone who hasn't finished, in every period it's assigned
-- to, is excused; scores already earned stay. Or undo that.
create function public.set_video_excused(p_video_id uuid, p_excused boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  perform private.lock_own_video(p_video_id, v_uid);
  if p_excused is null then
    raise exception 'mastery_lab: invalid request' using errcode = '22023';
  end if;
  update public.video_assignments va
     set excused_at = case when p_excused then coalesce(va.excused_at, now()) end
   where va.video_id = p_video_id and va.teacher_id = v_uid;
end;
$$;

-- A student's player couldn't play the video: tell the teacher (once; the
-- first report's time stays). Only for a video open to the student.
create function public.report_video_problem(p_assignment_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
  v_va  public.video_assignments;
begin
  v_va := private.my_open_video(p_assignment_id, v_uid);
  update public.videos v set problem_at = now()
   where v.id = v_va.video_id and v.problem_at is null and v.source <> 'drive';
end;
$$;

-- The teacher checked: it plays now.
create function public.clear_video_problem(p_video_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  perform private.lock_own_video(p_video_id, v_uid);
  update public.videos v set problem_at = null where v.id = p_video_id;
end;
$$;


-- -----------------------------------------------------------------------------
-- 5. The gradebook: Excused, and Canvas's late/missing states
-- -----------------------------------------------------------------------------
-- As in 20270106120000, plus: excused (the student, or "Excuse it" for
-- everyone who hasn't finished) shows as status 'excused' with no grade;
-- late_policy_status ('none', 'late', 'missing') and locked, as the other
-- items' views have for the Canvas grade sync.
create or replace view public.video_gradebook_cells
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
         p.updated_at as last_watched_at,
         coalesce(ss.excused, false) as own_excused,
         va.excused_at is not null as period_excused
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
         own_excused or (period_excused and finished_at is null) as excused_now,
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
         when own_excused or (period_excused and finished_at is null) then 'excused'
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
         when own_excused or (period_excused and finished_at is null) then null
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
       excused_now as excused,
       policy is not null as policy_on,
       case
         when excused_now or not past_due then 'none'
         when finished_by_due_at is not null then case when late_work and score_pct > coalesce(score_by_due_pct, -1) then 'late' else 'none' end
         when late_work and answered_by_due = 0 then 'late'
         when answered_by_due > 0 then case when late_work then 'late' else 'none' end
         else 'missing'
       end as late_policy_status,
       false as locked
  from graded_cells;

-- Videos join the grade sync states (as in 20261224120000, plus videos).
create or replace view public.grade_sync_states
with (security_invoker = true) as
select 'practice'::text as kind, g.assignment_id as item_id, g.activity_id, g.course_id, g.class_id, g.student_id,
       g.grade_pct as score_pct, g.late_policy_status, g.excused, g.locked, g.late_deduction, g.late_waived
  from public.gradebook_cells g where g.mode = 'graded'
union all
select 'lab', l.lab_assignment_id, l.activity_id, l.course_id, l.class_id, l.student_id,
       l.grade_pct, l.late_policy_status, l.excused, l.locked, l.late_deduction, l.late_waived
  from public.lab_gradebook_cells l where l.graded
union all
select 'assessment', x.assessment_assignment_id, x.activity_id, x.course_id, x.class_id, x.student_id,
       x.grade_pct, x.late_policy_status, x.excused, x.locked, x.late_deduction, x.late_waived
  from public.test_gradebook_cells x where x.graded
union all
select 'video', w.video_assignment_id, w.activity_id, w.course_id, w.class_id, w.student_id,
       w.grade_pct, w.late_policy_status, w.excused, w.locked, w.late_deduction, w.late_waived
  from public.video_gradebook_cells w where w.graded;


-- -----------------------------------------------------------------------------
-- 6. The student view: excused, and "isn't working right now"
-- -----------------------------------------------------------------------------
-- As in 20270106120000, with two columns appended.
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
  (select g.name from public.gradebook_categories g where g.id = act.category_id) as category_name,
  -- V3: excused (them, or everyone not finished), and the link reported broken.
  coalesce(ss.excused, false) or (va.excused_at is not null and s.finished_at is null) as excused,
  v.problem_at is not null as problem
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
-- 7. Privileges
-- -----------------------------------------------------------------------------

revoke all on function
  private.tg_video_link_changed(),
  public.apply_video_changes(uuid),
  public.undo_video_changes(uuid),
  public.set_video_student_excused(uuid, uuid, boolean),
  public.set_video_excused(uuid, boolean),
  public.report_video_problem(uuid),
  public.clear_video_problem(uuid),
  private.video_pending_changes(uuid),
  public.video_pending_of(uuid)
from public, anon, authenticated, service_role;
grant execute on function
  public.apply_video_changes(uuid),
  public.undo_video_changes(uuid),
  public.set_video_student_excused(uuid, uuid, boolean),
  public.set_video_excused(uuid, boolean),
  public.report_video_problem(uuid),
  public.clear_video_problem(uuid),
  public.video_pending_of(uuid)
to authenticated;
revoke all on public.grade_sync_states from anon, authenticated, service_role;
grant select on public.grade_sync_states to authenticated;
