-- Pictures in unit-video questions (docs/roadmap.md, "New ideas (2026-12-19):
-- pictures in questions"; docs/review/video-question-pictures.md).
--
-- A video question's picture works exactly like a bank question's (P1,
-- migration 20270120120000): a file in the private `question-pictures` bucket
-- (<teacher id>/<picture id>.webp) and a row saying which file, its size and
-- its description. The text (the question, a choice or the feedback) holds a
-- marker line [[picture:<id>]] where the picture goes. The rows live in their
-- own table, video_question_pictures, beside question_pictures, because a
-- video question isn't a bank question (its own table, its own students).
-- Same columns, same checks, same bucket.
--
-- Who can see a video question's picture (its row, and a link to its file):
--   * the video's teacher;
--   * a student in an active period of a live class where the video is
--     assigned, open (not archived, its opening time passed), the video
--     itself not archived, and its unit shown: exactly who can watch it;
--   * feedback pictures only once that student has a wrong try at the
--     question (the feedback itself shows only then).
-- Fails closed: anything it can't find means no.
--
-- A bank question added to a video brings its pictures (the same files); a
-- video question saved to the bank takes its pictures there; a copied video
-- keeps them. A file is removed only when no bank or video question uses it.
--
-- Nothing existing changes: no video question has a picture until a teacher
-- adds one. No score, grade, attempt or answer is read differently.

-- ---------------------------------------------------------------------------
-- 1. The table
-- ---------------------------------------------------------------------------

create table public.video_question_pictures (
  question_id uuid not null references public.video_questions (id) on delete cascade,
  id          uuid not null,
  teacher_id  uuid not null references public.profiles (id) on delete restrict,
  place       text not null check (place in ('prompt', 'choice', 'feedback')),
  path        text not null check (char_length(path) between 1 and 200),
  width       integer not null check (width between 1 and 4000),
  height      integer not null check (height between 1 and 4000),
  alt_text    text not null default '' check (char_length(alt_text) <= 300),
  bytes       integer not null check (bytes between 1 and 2097152),
  created_at  timestamptz not null default now(),
  primary key (question_id, id)
);
create index video_question_pictures_path_idx on public.video_question_pictures (path);
create index video_question_pictures_teacher_idx on public.video_question_pictures (teacher_id);

alter table public.video_question_pictures enable row level security;

-- ---------------------------------------------------------------------------
-- 2. Who can see a picture
-- ---------------------------------------------------------------------------

create function private.can_see_video_question_picture(p_question_id uuid, p_place text)
returns boolean
language sql
stable security definer
cost 1000
set search_path = ''
as $$
  select exists (select 1 from public.video_questions q where q.id = p_question_id and q.teacher_id = (select auth.uid()))
      or exists (
        select 1
          from public.video_questions q
          join public.videos v on v.id = q.video_id and v.archived_at is null
          join public.video_assignments va on va.video_id = q.video_id and va.archived_at is null and va.opens_at <= now()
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
$$;

create policy video_question_pictures_select on public.video_question_pictures
  for select to authenticated
  using (private.can_see_video_question_picture(question_id, place));

revoke all on table public.video_question_pictures from public, anon, authenticated, service_role;
grant select on table public.video_question_pictures to authenticated;

-- The bucket's read rule (P1) asks this: a file anyone may see through a bank
-- or a video question's picture. As in 20270120120000, plus video pictures.
create or replace function private.can_see_question_picture_file(p_name text)
returns boolean
language sql
stable security definer
cost 1000
set search_path = ''
as $$
  select exists (select 1 from public.question_pictures p
                  where p.path = p_name and private.can_see_question_picture(p.question_id, p.place))
      or exists (select 1 from public.video_question_pictures p
                  where p.path = p_name and private.can_see_video_question_picture(p.question_id, p.place));
$$;

-- The bucket's remove rule (P1): nothing points at the file, bank or video.
create or replace function private.question_picture_unused(p_name text)
returns boolean
language sql
stable security definer
cost 1000
set search_path = ''
as $$
  select not exists (select 1 from public.question_pictures p where p.path = p_name)
     and not exists (select 1 from public.video_question_pictures p where p.path = p_name);
$$;

-- ---------------------------------------------------------------------------
-- 3. Where each marker is in a video question
-- ---------------------------------------------------------------------------

-- Every picture marker in the question's text, and where it is: the prompt,
-- a choice (in choice order) or the feedback.
create function private.video_picture_markers(p_question_id uuid)
returns table (id uuid, place text, n bigint)
language sql
stable
set search_path = ''
as $$
  select m.id, m.place, row_number() over (order by m.k, m.pos, m.o)
    from (
      select x as id, 'prompt'::text as place, 1 as k, 0 as pos, o
        from public.video_questions q, unnest(private.picture_markers(q.prompt)) with ordinality u(x, o)
       where q.id = p_question_id
      union all
      select x, 'choice', 2, c.position, o
        from public.video_question_choices c, unnest(private.picture_markers(c.body)) with ordinality u(x, o)
       where c.question_id = p_question_id
      union all
      select x, 'feedback', 3, 0, o
        from public.video_questions q, unnest(private.picture_markers(q.feedback)) with ordinality u(x, o)
       where q.id = p_question_id
    ) m;
$$;

-- ---------------------------------------------------------------------------
-- 4. Saving a video question's pictures
-- ---------------------------------------------------------------------------

-- Sets a video question's pictures to exactly these: [{id, path, width,
-- height, alt}], as set_question_pictures does for a bank question. Every
-- marker in the question's text needs one, and each one needs its marker. A
-- new file must be the caller's own, already uploaded. Returns the files this
-- question no longer uses that nothing else uses either, so the page can
-- remove them. Video questions aren't frozen once answered (their wording
-- changes at once and never changes a score), so neither are their pictures.
create function public.set_video_question_pictures(p_question_id uuid, p_pictures jsonb)
returns text[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_role('teacher');
  v_q      public.video_questions;
  v_all    uuid[];
  v_p      jsonb;
  v_id     uuid;
  v_path   text;
  v_old    text;
  v_bytes  bigint;
  v_ids    uuid[] := '{}';
  v_before text[];
begin
  select * into v_q from public.video_questions q where q.id = p_question_id and q.teacher_id = v_uid for update;
  if v_q.id is null then
    perform private.deny();
  end if;
  perform private.lock_own_video(v_q.video_id, v_uid);
  if jsonb_typeof(coalesce(p_pictures, 'null'::jsonb)) <> 'array' or jsonb_array_length(p_pictures) > 20 then
    raise exception 'mastery_lab: a question can have up to 20 pictures' using errcode = '22023';
  end if;

  select coalesce(array_agg(m.id order by m.n), '{}') into v_all from private.video_picture_markers(p_question_id) m;
  if (select count(*) from unnest(v_all)) <> (select count(distinct x) from unnest(v_all) x) then
    raise exception 'mastery_lab: each picture can be in the question only once' using errcode = '22023';
  end if;

  select coalesce(array_agg(p.path), '{}') into v_before from public.video_question_pictures p where p.question_id = p_question_id;

  for v_p in select value from jsonb_array_elements(p_pictures) loop
    begin
      v_id := (v_p ->> 'id')::uuid;
    exception when others then
      raise exception 'mastery_lab: that picture couldn''t be saved; add it again' using errcode = '22023';
    end;
    if v_id is null or not (v_id = any (v_all)) then
      raise exception 'mastery_lab: a picture isn''t in the question any more; add it again' using errcode = '22023';
    end if;
    if v_id = any (v_ids) then
      raise exception 'mastery_lab: each picture can be in the question only once' using errcode = '22023';
    end if;
    v_ids := v_ids || v_id;
    v_path := v_p ->> 'path';
    select p.path into v_old from public.video_question_pictures p where p.question_id = p_question_id and p.id = v_id;
    if v_old is distinct from v_path then
      -- A new file: the caller's own upload.
      select (o.metadata ->> 'size')::bigint into v_bytes
        from storage.objects o
       where o.bucket_id = 'question-pictures' and o.name = v_path
         and (storage.foldername(o.name))[1] = v_uid::text;
      if v_bytes is null then
        raise exception 'mastery_lab: a picture didn''t finish uploading; add it again' using errcode = '22023';
      end if;
    else
      select p.bytes into v_bytes from public.video_question_pictures p where p.question_id = p_question_id and p.id = v_id;
    end if;
    if coalesce((v_p ->> 'width')::integer, 0) not between 1 and 4000 or coalesce((v_p ->> 'height')::integer, 0) not between 1 and 4000 then
      raise exception 'mastery_lab: that picture couldn''t be saved; add it again' using errcode = '22023';
    end if;
    if char_length(coalesce(btrim(v_p ->> 'alt'), '')) > 300 then
      raise exception 'mastery_lab: a picture''s description can be at most 300 characters' using errcode = '22023';
    end if;
    insert into public.video_question_pictures (question_id, id, teacher_id, place, path, width, height, alt_text, bytes)
    values (p_question_id, v_id, v_uid,
            (select m.place from private.video_picture_markers(p_question_id) m where m.id = v_id limit 1),
            v_path, (v_p ->> 'width')::integer, (v_p ->> 'height')::integer, coalesce(btrim(v_p ->> 'alt'), ''), greatest(1, least(v_bytes, 2097152)))
    on conflict (question_id, id) do update
       set place = excluded.place, path = excluded.path, width = excluded.width, height = excluded.height,
           alt_text = excluded.alt_text, bytes = excluded.bytes;
  end loop;
  if exists (select 1 from unnest(v_all) x where not (x = any (v_ids))) then
    raise exception 'mastery_lab: a picture in the question is missing; add it again' using errcode = '22023';
  end if;
  delete from public.video_question_pictures p where p.question_id = p_question_id and not (p.id = any (v_ids));

  return array(select distinct b from unnest(v_before) b
                where (storage.foldername(b))[1] = v_uid::text
                  and private.question_picture_unused(b));
end;
$$;

revoke all on function public.set_video_question_pictures(uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.set_video_question_pictures(uuid, jsonb) to authenticated;

-- The files a video question's pictures use, for the page to try removing
-- once the question is gone (the bucket keeps any file something else uses).
-- Teacher only, their own question.
create function public.video_question_picture_files(p_question_id uuid)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(distinct p.path), '{}')
    from public.video_question_pictures p
    join public.video_questions q on q.id = p.question_id
   where p.question_id = p_question_id and q.teacher_id = (select auth.uid());
$$;

revoke all on function public.video_question_picture_files(uuid) from public, anon, authenticated, service_role;
grant execute on function public.video_question_picture_files(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. A bank question brings its pictures to a video
-- ---------------------------------------------------------------------------

-- As in 20270131120000, without the "no pictures" refusal: the bank
-- question's picture rows whose markers came over are copied, pointing at the
-- same files, in the place their marker now is (the explanation becomes the
-- feedback).
create or replace function public.add_video_question_from_bank(p_video_id uuid, p_question_id uuid, p_at integer)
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
  v_skill   uuid;
  v_id      uuid;
begin
  v_video := private.lock_own_video(p_video_id, v_uid);
  select * into v_bank from public.questions q where q.id = p_question_id and q.teacher_id = v_uid;
  if v_bank.id is null then
    perform private.deny();
  end if;
  if v_bank.answer_type = 'choices' then
    raise exception 'mastery_lab: All that apply questions can''t be added to a video yet' using errcode = '22023';
  end if;
  if v_bank.answer_type = 'blanks' then
    raise exception 'mastery_lab: Fill in the blanks questions can''t be added to a video yet' using errcode = '22023';
  end if;
  v_course := (select a.course_id from public.activities a where a.video_id = p_video_id);
  v_skill := case when not private.is_test_only_skill(v_bank.objective_id)
                       and private.skill_in_course(v_bank.objective_id, v_course)
                  then v_bank.objective_id end;
  if v_bank.answer_type = 'number' then
    if not exists (select 1 from public.question_number_keys k where k.question_id = v_bank.id) then
      raise exception 'mastery_lab: that question has no right answer yet' using errcode = '22023';
    end if;
    v_id := public.add_video_question(p_video_id, 'number', p_at, jsonb_build_object(
      'prompt', v_bank.prompt,
      'number', private.number_spec(v_bank.id),
      'feedback', (select left(k.explanation, 2000) from public.question_answer_keys k where k.question_id = v_bank.id),
      'objective_id', v_skill));
  else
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
      'objective_id', v_skill));
  end if;
  update public.video_questions q set bank_question_id = v_bank.id where q.id = v_id;
  -- The formatting comes along (feedback only when it came over whole).
  update public.video_questions q
     set prompt_html = v_bank.prompt_html,
         feedback_html = (select k.explanation_html from public.question_answer_keys k
                           where k.question_id = v_bank.id and char_length(coalesce(k.explanation, '')) <= 2000
                             and char_length(coalesce(k.explanation_html, '')) <= 20000)
   where q.id = v_id;
  update public.video_question_choices vc
     set body_html = c.body_html
    from public.question_choices c
   where vc.question_id = v_id and c.question_id = v_bank.id and c.position = vc.position;
  -- Its pictures: the same files, wherever their markers are now.
  insert into public.video_question_pictures (question_id, id, teacher_id, place, path, width, height, alt_text, bytes)
  select v_id, p.id, v_uid, m.place, p.path, p.width, p.height, p.alt_text, p.bytes
    from public.question_pictures p
    join (select distinct on (x.id) x.id, x.place from private.video_picture_markers(v_id) x order by x.id, x.n) m on m.id = p.id
   where p.question_id = v_bank.id;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. A video question saved to the bank takes its pictures
-- ---------------------------------------------------------------------------

-- As in 20270123120000, plus the pictures (the feedback becomes the
-- explanation), before the question is activated.
create or replace function public.save_video_question_to_bank(p_question_id uuid, p_objective_id uuid)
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
  if v_q.kind not in ('choice', 'number') then
    raise exception 'mastery_lab: written questions can''t go in the question bank' using errcode = '22023';
  end if;
  v_obj := coalesce(p_objective_id, v_q.objective_id);
  v_course := (select a.course_id from public.activities a where a.video_id = v_q.video_id);
  if v_obj is null then
    raise exception 'mastery_lab: choose a skill for the question bank' using errcode = '22023';
  end if;
  if private.is_test_only_skill(v_obj) or not private.skill_in_course(v_obj, v_course) then
    raise exception 'mastery_lab: that skill isn''t in this class' using errcode = '22023';
  end if;
  -- create_question / create_number_question and activate_question check the skill is this teacher's.
  if v_q.kind = 'number' then
    v_id := public.create_number_question(
      v_obj, v_q.prompt,
      (select k.spec from public.video_question_number_keys k where k.question_id = v_q.id),
      v_q.feedback);
  else
    select c.position into v_correct
      from public.video_question_keys k join public.video_question_choices c on c.id = k.correct_choice_id
     where k.question_id = v_q.id;
    v_id := public.create_question(
      v_obj, v_q.prompt,
      (select array_agg(c.body order by c.position) from public.video_question_choices c where c.question_id = v_q.id),
      v_correct, v_q.feedback, true);
  end if;
  -- Its pictures: the same files (the bank's rules decide who sees them there).
  insert into public.question_pictures (question_id, id, teacher_id, place, path, width, height, alt_text, bytes)
  select v_id, p.id, v_uid, case p.place when 'feedback' then 'explanation' else p.place end,
         p.path, p.width, p.height, p.alt_text, p.bytes
    from public.video_question_pictures p
   where p.question_id = v_q.id;
  perform public.activate_question(v_id);
  update public.video_questions q
     set bank_question_id = v_id, objective_id = coalesce(q.objective_id, v_obj), updated_at = now()
   where q.id = v_q.id;
  -- The formatting comes along (before anyone answers it, so it isn't frozen).
  update public.questions q set prompt_html = v_q.prompt_html where q.id = v_id;
  update public.question_choices c
     set body_html = vc.body_html
    from public.video_question_choices vc
   where c.question_id = v_id and vc.question_id = v_q.id and vc.position = c.position;
  update public.question_answer_keys k set explanation_html = v_q.feedback_html where k.question_id = v_id;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. A copied video keeps its pictures
-- ---------------------------------------------------------------------------

-- As in 20270123120000, plus each question's pictures (the same files).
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
                                        rewatch_from, feedback, bank_question_id, prompt_html, feedback_html)
    values (v_id, v_q.teacher_id, v_q.at_seconds, v_q.kind, v_q.graded, v_q.prompt, v_q.points,
            case when v_q.objective_id is not null and private.skill_in_course(v_q.objective_id, p_course_id)
                 then v_q.objective_id end,
            v_q.rewatch_from, v_q.feedback, v_q.bank_question_id, v_q.prompt_html, v_q.feedback_html)
    returning id into v_new_q;
    insert into public.video_question_choices (question_id, body, position, body_html)
    select v_new_q, c.body, c.position, c.body_html from public.video_question_choices c where c.question_id = v_q.id;
    insert into public.video_question_keys (question_id, teacher_id, correct_choice_id)
    select v_new_q, k.teacher_id, nc.id
      from public.video_question_keys k
      join public.video_question_choices oc on oc.id = k.correct_choice_id
      join public.video_question_choices nc on nc.question_id = v_new_q and nc.position = oc.position
     where k.question_id = v_q.id;
    insert into public.video_question_number_keys (question_id, teacher_id, spec)
    select v_new_q, k.teacher_id, k.spec
      from public.video_question_number_keys k where k.question_id = v_q.id;
    insert into public.video_question_pictures (question_id, id, teacher_id, place, path, width, height, alt_text, bytes)
    select v_new_q, p.id, p.teacher_id, p.place, p.path, p.width, p.height, p.alt_text, p.bytes
      from public.video_question_pictures p where p.question_id = v_q.id;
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

-- ---------------------------------------------------------------------------
-- 8. Grants
-- ---------------------------------------------------------------------------

revoke all on function private.can_see_video_question_picture(uuid, text) from public, anon, authenticated, service_role;
revoke all on function private.can_see_question_picture_file(text) from public, anon, authenticated, service_role;
revoke all on function private.question_picture_unused(text) from public, anon, authenticated, service_role;
revoke all on function private.video_picture_markers(uuid) from public, anon, authenticated, service_role;
-- Policies run as the signed-in user: they call these (as in 20270120120000).
grant execute on function private.can_see_video_question_picture(uuid, text) to authenticated;
grant execute on function private.can_see_question_picture_file(text) to authenticated;
grant execute on function private.question_picture_unused(text) to authenticated;
