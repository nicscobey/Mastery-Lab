-- Answers in a file, and photos of paper answers (docs/review/question-types.md,
-- part 6). A "Paper or file" question that takes a file gets it during the
-- assessment. For answers on paper, the teacher can have students add photos
-- after they submit, for a set number of minutes (assessments.paper_upload_minutes);
-- those pages belong to the whole paper (question_id null), and the teacher
-- sees them beside each paper question.
--
-- Files live in the private "hand-ins" bucket, "<student>/<attempt>/answers/…",
-- and a phone sends photos the way it does for a hand-in: the same codes, for
-- an attempt instead.

create table public.assessment_answer_pages (
  id            uuid primary key default gen_random_uuid(),
  attempt_id    uuid not null references public.assessment_attempts (id) on delete restrict,
  -- Null: a photo of the paper answers, for every one of them.
  question_id   uuid,
  student_id    uuid not null references public.profiles (id) on delete restrict,
  teacher_id    uuid not null references public.profiles (id) on delete restrict,
  position      integer not null check (position between 1 and 10000),
  kind          text not null check (kind in ('image', 'pdf')),
  source        text not null check (source in ('file', 'camera', 'phone')),
  path          text not null unique check (char_length(path) <= 300),
  thumb_path    text check (char_length(thumb_path) <= 300),
  -- The Word file it was made from. Its pages share it.
  original_path text check (char_length(original_path) <= 300),
  original_name text check (char_length(original_name) between 1 and 200),
  width         integer check (width between 1 and 20000),
  height        integer check (height between 1 and 20000),
  bytes         integer not null check (bytes between 1 and 15728640),
  created_at    timestamptz not null default now(),
  constraint assessment_answer_pages_item_fkey foreign key (attempt_id, question_id)
    references public.assessment_attempt_items (attempt_id, question_id) on delete restrict,
  constraint assessment_answer_pages_original check ((original_path is null) = (original_name is null))
);
create index assessment_answer_pages_attempt_idx on public.assessment_answer_pages (attempt_id, question_id, position);
create index assessment_answer_pages_student_idx on public.assessment_answer_pages (student_id);
create index assessment_answer_pages_teacher_idx on public.assessment_answer_pages (teacher_id);
alter table public.assessment_answer_pages enable row level security;
revoke all on public.assessment_answer_pages from public, anon, authenticated, service_role;
grant select on public.assessment_answer_pages to authenticated;
create policy assessment_answer_pages_select on public.assessment_answer_pages
  for select to authenticated using (student_id = (select auth.uid()) or teacher_id = (select auth.uid()));
create policy leave_out_test_student on public.assessment_answer_pages as restrictive for select to authenticated
  using (student_id is null or student_id <> all ((select private.left_out_students())::uuid[]));

-- The phone's codes and photos are for a hand-in or for a submitted paper.
alter table public.hand_in_phone_codes
  alter column assignment_id drop not null,
  add column attempt_id uuid references public.assessment_attempts (id) on delete restrict,
  add constraint hand_in_phone_codes_for check (num_nonnulls(assignment_id, attempt_id) = 1);
alter table public.hand_in_phone_pages
  alter column assignment_id drop not null,
  add column attempt_id uuid references public.assessment_attempts (id) on delete restrict,
  add constraint hand_in_phone_pages_for check (num_nonnulls(assignment_id, attempt_id) = 1);
create index hand_in_phone_codes_attempt_idx on public.hand_in_phone_codes (attempt_id) where attempt_id is not null;
create index hand_in_phone_pages_attempt_idx on public.hand_in_phone_pages (attempt_id) where attempt_id is not null;

-- A "Paper or file" question that takes a file.
create function private.takes_file(p_question_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from public.question_specs s where s.question_id = p_question_id and s.spec ->> 'how' = 'file');
$$;

-- The numbers, on this paper, of the questions answered on paper.
create function private.paper_question_numbers(p_attempt_id uuid)
returns integer[]
language sql
stable
set search_path = ''
as $$
  select coalesce(array_agg(i.position::integer order by i.position), '{}')
    from public.assessment_attempt_items i
    join public.question_specs s on s.question_id = i.question_id and s.spec ->> 'how' = 'paper'
   where i.attempt_id = p_attempt_id;
$$;

-- Until when a submitted paper takes photos of its paper answers; null when
-- it doesn't. Worked out from the setting, so more minutes give more time.
create function private.answer_photos_until(p_attempt_id uuid)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select at.submitted_at + make_interval(mins => t.paper_upload_minutes)
    from public.assessment_attempts at
    join public.assessment_assignments aa on aa.id = at.assignment_id
    join public.assessments t on t.id = aa.assessment_id
    join public.classes c on c.id = aa.class_id and c.archived_at is null
    join public.class_enrollments e on e.class_id = aa.class_id and e.student_id = at.student_id and e.status = 'active'
   where at.id = p_attempt_id and at.status <> 'in_progress' and private.takes_paper_photos(at.id)
     and not private.is_excused('test', aa.id, at.student_id)
     and cardinality(private.paper_question_numbers(at.id)) > 0;
$$;

-- Photos of the paper answers, with the ones still on their way from a phone.
create function private.answer_photo_count(p_attempt_id uuid)
returns integer
language sql
stable
set search_path = ''
as $$
  select ((select count(*) from public.assessment_answer_pages p where p.attempt_id = p_attempt_id and p.question_id is null)
          + (select count(*) from public.hand_in_phone_pages p where p.attempt_id = p_attempt_id))::integer;
$$;

-- One change to a paper's photos at a time, while there's time for them.
create function private.lock_answer_photos(p_attempt_id uuid)
returns timestamptz
language plpgsql
set search_path = ''
as $$
declare
  v_until timestamptz;
begin
  perform 1 from public.assessment_attempts at where at.id = p_attempt_id for no key update;
  v_until := private.answer_photos_until(p_attempt_id);
  if v_until is null then
    perform private.deny();
  elsif v_until <= now() then
    raise exception 'mastery_lab: the time to add photos is over; hand the paper to your teacher' using errcode = '55000';
  end if;
  return v_until;
end;
$$;

-- For the bucket: a paper being taken with a question that takes a file, or
-- one with time left for photos.
create function private.can_add_answer_files(p_attempt_id uuid, p_student_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1 from public.assessment_attempts at
     where at.id = p_attempt_id and at.student_id = p_student_id
       and case when at.status = 'in_progress'
                then exists (select 1 from public.assessment_attempt_items i where i.attempt_id = at.id and private.takes_file(i.question_id))
                else private.answer_photos_until(at.id) > now() end);
$$;

create or replace function private.save_assessment_row(
  p_attempt_id uuid, p_question_id uuid, p_choice_id uuid, p_typed text, p_unit text,
  p_flagged boolean, p_client_at timestamptz, p_number boolean, p_choice_ids uuid[] default null, p_multi boolean default false,
  p_blanks text[] default null, p_fill boolean default false,
  p_given jsonb default null, p_spec boolean default false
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
  v_ids  uuid[] := case when cardinality(p_choice_ids) > 0 then p_choice_ids end;
  -- Every blank empty clears the answer.
  v_blanks text[] := case when exists (select 1 from unnest(p_blanks) x where private.blank_text(x) <> '') then p_blanks end;
  v_given jsonb;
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
  if private.has_spec(v_type) <> p_spec then
    raise exception 'mastery_lab: that answer doesn''t fit this question' using errcode = '22023';
  end if;
  if p_spec then
    v_given := private.valid_given(v_type, p_given);
    if v_type = 'paper' and private.takes_file(p_question_id) then
      -- Its files are the answer (add_answer_page), whatever the page sent.
      select case when count(*) > 0 then jsonb_build_object('files', count(*)) end into v_given
        from public.assessment_answer_pages p where p.attempt_id = p_attempt_id and p.question_id = p_question_id;
    end if;
  end if;
  if v_type = 'choices' and not p_multi then
    raise exception 'mastery_lab: this question needs its boxes ticked' using errcode = '22023';
  end if;
  if v_type <> 'choices' and p_multi then
    raise exception 'mastery_lab: this question needs one of its choices' using errcode = '22023';
  end if;
  if p_multi and v_ids is not null then
    -- Refuses a box that isn't one of the question's choices.
    perform private.check_choices_answer(p_question_id, v_ids);
  end if;
  if v_type = 'blanks' and not p_fill then
    raise exception 'mastery_lab: this question needs its blanks filled in' using errcode = '22023';
  end if;
  if v_type <> 'blanks' and p_fill then
    raise exception 'mastery_lab: this question needs one of its choices' using errcode = '22023';
  end if;
  if p_fill and v_blanks is not null then
    -- Refuses the wrong number of blanks.
    perform private.check_blanks_answer(p_question_id, v_blanks);
  end if;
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

  select an.choice_id, an.typed_answer, an.typed_unit, an.choice_ids, an.blank_answers, an.given into v_old from public.assessment_answers an
   where an.attempt_id = v_at.id and an.question_id = p_question_id;
  v_had := found;
  insert into public.assessment_answers (attempt_id, student_id, question_id, choice_id, typed_answer, typed_unit, choice_ids, blank_answers, given, flagged, saved_at)
  values (v_at.id, v_uid, p_question_id, p_choice_id, p_typed, v_unit, v_ids, v_blanks, v_given, coalesce(p_flagged, false), now())
  on conflict (attempt_id, question_id)
  do update set choice_id = excluded.choice_id, typed_answer = excluded.typed_answer, typed_unit = excluded.typed_unit,
                choice_ids = excluded.choice_ids, blank_answers = excluded.blank_answers, given = excluded.given, flagged = excluded.flagged, saved_at = excluded.saved_at;

  if (p_choice_id, p_typed, v_unit, v_ids, v_blanks, v_given) is distinct from (v_old.choice_id, v_old.typed_answer, v_old.typed_unit, v_old.choice_ids, v_old.blank_answers, v_old.given)
     and (v_had or p_choice_id is not null or p_typed is not null or v_ids is not null or v_blanks is not null or v_given is not null) then
    insert into public.assessment_events (attempt_id, assignment_id, student_id, kind, client_at, detail)
    values (v_at.id, v_at.assignment_id, v_uid, 'answered', p_client_at,
            jsonb_build_object('question_id', p_question_id, 'cleared', p_choice_id is null and p_typed is null and v_ids is null and v_blanks is null and v_given is null));
  end if;
  return jsonb_build_object('saved', true, 'saved_at', now(), 'server_now', now(), 'deadline_at', v_at.deadline_at,
                            'status', v_at.status);
end;
$$;

-- Puts what's in a file question's answer in step with its pages, as any
-- answer is saved. Refuses once the paper is over, or paused.
create function private.save_file_answer(p_attempt_id uuid, p_question_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_saved jsonb;
begin
  v_saved := private.save_assessment_row(p_attempt_id, p_question_id, null, null, null,
    coalesce((select an.flagged from public.assessment_answers an where an.attempt_id = p_attempt_id and an.question_id = p_question_id), false),
    now(), false, null, false, null, false, null, true);
  if not (v_saved ->> 'saved')::boolean then
    raise exception 'mastery_lab: %', case when v_saved ? 'paused_at' then 'your teacher paused this; try again when it goes on' else 'this is over, so files can''t change' end
      using errcode = '55000';
  end if;
end;
$$;

-- A page whose files are uploaded: of the answer to one question that takes a
-- file, or (p_question_id null) a photo of the paper answers. p_page is
-- add_hand_in_page's. At most 20 of each. Returns its id.
create function public.add_answer_page(p_attempt_id uuid, p_question_id uuid, p_page jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_role('student');
  v_folder text := v_uid::text || '/' || p_attempt_id::text || '/answers/';
  v_path   text := p_page ->> 'path';
  v_thumb  text := nullif(p_page ->> 'thumb_path', '');
  v_kind   text := p_page ->> 'kind';
  v_orig   text := nullif(p_page ->> 'original_path', '');
  v_name   text := left(nullif(btrim(p_page ->> 'original_name'), ''), 200);
  v_type   text := case when nullif(p_page ->> 'original_path', '') is not null then 'word' when p_page ->> 'kind' = 'pdf' then 'pdf' else 'photo' end;
  v_teacher uuid;
  v_id     uuid;
begin
  select aa.teacher_id into v_teacher
    from public.assessment_attempts at join public.assessment_assignments aa on aa.id = at.assignment_id
   where at.id = p_attempt_id and at.student_id = v_uid
     for no key update of at;
  if v_teacher is null then
    perform private.deny();
  end if;
  if p_question_id is null then
    perform private.lock_answer_photos(p_attempt_id);
    if v_type = 'word' then
      raise exception 'mastery_lab: take a photo of each page' using errcode = '22023';
    end if;
  else
    if not private.takes_file(p_question_id)
       or not exists (select 1 from public.assessment_attempt_items i where i.attempt_id = p_attempt_id and i.question_id = p_question_id) then
      perform private.deny();
    end if;
    if not exists (select 1 from public.question_specs s where s.question_id = p_question_id and s.spec -> 'file_types' ? v_type) then
      raise exception 'mastery_lab: this question doesn''t take that kind of file' using errcode = '22023';
    end if;
  end if;
  if v_path is null or v_kind is null or v_kind not in ('image', 'pdf')
     or v_path !~ ('^' || v_folder || '[0-9a-f-]{36}\.' || case v_kind when 'pdf' then 'pdf' else 'jpg' end || '$')
     or (v_thumb is not null and v_thumb !~ ('^' || v_folder || '[0-9a-f-]{36}\.thumb\.jpg$'))
     or (v_orig is null) <> (v_name is null)
     or (v_orig is not null and (v_kind <> 'image' or v_orig !~ ('^' || v_folder || '[0-9a-f-]{36}\.docx$')))
     or coalesce(p_page ->> 'source', '') not in ('file', 'camera', 'phone')
     or exists (select 1 from unnest(array[v_path, v_thumb, v_orig]) f
                 where f is not null and not exists (select 1 from storage.objects o where o.bucket_id = 'hand-ins' and o.name = f)) then
    raise exception 'mastery_lab: that page didn''t upload properly; add it again' using errcode = '22023';
  end if;
  if (select count(*) from public.assessment_answer_pages p
       where p.attempt_id = p_attempt_id and p.question_id is not distinct from p_question_id) >= 20 then
    raise exception 'mastery_lab: you can add at most 20 pages' using errcode = '22023';
  end if;
  insert into public.assessment_answer_pages (attempt_id, question_id, student_id, teacher_id, position, kind, source, path, thumb_path,
                                              original_path, original_name, width, height, bytes)
  select p_attempt_id, p_question_id, v_uid, v_teacher,
         coalesce((select max(p.position) from public.assessment_answer_pages p
                    where p.attempt_id = p_attempt_id and p.question_id is not distinct from p_question_id), 0) + 1,
         v_kind, p_page ->> 'source', v_path, v_thumb, v_orig, v_name,
         (p_page ->> 'width')::int, (p_page ->> 'height')::int, (p_page ->> 'bytes')::int
  returning id into v_id;
  if p_question_id is not null then
    perform private.save_file_answer(p_attempt_id, p_question_id);
  end if;
  return v_id;
end;
$$;

-- Takes a page off, while it could still be added. Returns the files nothing
-- uses any more (the app deletes them).
create function public.remove_answer_page(p_page_id uuid)
returns text[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('student');
  v_page public.assessment_answer_pages;
begin
  select * into v_page from public.assessment_answer_pages p where p.id = p_page_id and p.student_id = v_uid;
  if v_page.id is null then
    perform private.deny();
  end if;
  if v_page.question_id is null then
    perform private.lock_answer_photos(v_page.attempt_id);
  end if;
  delete from public.assessment_answer_pages p where p.id = v_page.id;
  if v_page.question_id is not null then
    perform private.save_file_answer(v_page.attempt_id, v_page.question_id);
  end if;
  return array(
    select f from unnest(array[v_page.path, v_page.thumb_path, v_page.original_path]) f
     where f is not null and not exists (select 1 from public.assessment_answer_pages p where f in (p.path, p.thumb_path, p.original_path)));
end;
$$;

-- After submitting: which questions were on paper, and until when photos of
-- them can be added. Null when this paper doesn't take them.
create function public.my_paper_photos(p_attempt_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
begin
  if not exists (select 1 from public.assessment_attempts at where at.id = p_attempt_id and at.student_id = v_uid) then
    perform private.deny();
  end if;
  return (
    select jsonb_build_object('until', x.until, 'server_now', now(), 'photo_check', co.photo_sharpness, 'questions', (
             select jsonb_agg(jsonb_build_object('number', i.position, 'prompt', q.prompt) order by i.position)
               from public.assessment_attempt_items i
               join public.questions q on q.id = i.question_id
              where i.attempt_id = at.id and i.position = any (private.paper_question_numbers(at.id))))
      from public.assessment_attempts at
      join public.assessment_assignments aa on aa.id = at.assignment_id
      join public.classes c on c.id = aa.class_id
      join public.courses co on co.id = c.course_id
      cross join lateral (select private.answer_photos_until(at.id) as until) x
     where at.id = p_attempt_id and x.until is not null);
end;
$$;

-- ---------------------------------------------------------------------------
-- The teacher's setting
-- ---------------------------------------------------------------------------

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
           'calculator', 'reference_sheet_ids', 'results_release', 'show_answers', 'code_lock_after' then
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
               code_lock_after     = case when v_key = 'code_lock_after' then (v_val #>> '{}')::smallint else t.code_lock_after end
         where t.id = v_test.id;
      else
        raise exception 'mastery_lab: unknown setting %', v_key using errcode = '22023';
    end case;
  end loop;
  update public.assessments t set updated_at = now() where t.id = v_test.id;
end;
$$;

-- ---------------------------------------------------------------------------
-- The bucket
-- ---------------------------------------------------------------------------

create or replace function private.can_upload_hand_in(p_name text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER COST 5000
 SET search_path TO ''
AS $function$
declare
  v_uid   uuid := (select auth.uid());
  v_parts text[] := string_to_array(p_name, '/');
  v_aid   uuid := private.hand_in_path_assignment(p_name);
  v_close timestamptz;
begin
  if v_uid is null or v_aid is null or cardinality(v_parts) <> 4 then
    return false;
  end if;
  if v_parts[3] = 'answers' then
    return v_parts[1] = v_uid::text and v_parts[4] ~ '^[0-9a-f-]{36}(\.jpg|\.pdf|\.docx|\.thumb\.jpg)$'
       and private.can_add_answer_files(v_aid, v_uid);
  end if;
  if v_parts[3] = 'draft' then
    if v_parts[1] <> v_uid::text
       or v_parts[4] !~ '^[0-9a-f-]{36}(\.jpg|\.pdf|\.docx|\.thumb\.jpg)$' then
      return false;
    end if;
    if not exists (
      select 1 from public.hand_in_assignments ha
        join public.classes c on c.id = ha.class_id and c.archived_at is null
        join public.class_enrollments e on e.class_id = ha.class_id and e.student_id = v_uid and e.status = 'active'
        join public.hand_ins h on h.id = ha.hand_in_id and h.archived_at is null
       where ha.id = v_aid and ha.archived_at is null and ha.opens_at <= now()) then
      return false;
    end if;
    if private.is_excused('handin', v_aid, v_uid) then
      return false;
    end if;
    v_close := private.hand_in_close_at(v_aid, v_uid);
    return v_close is null or now() < v_close;
  end if;
  if v_parts[3] ~ '^v[0-9]{1,3}$' and v_parts[4] ~ '^handin-[0-9]+\.pdf$' then
    return exists (
      select 1 from public.hand_in_versions v
       where v.assignment_id = v_aid and v.student_id::text = v_parts[1]
         and v.version = substr(v_parts[3], 2)::int and v.stitch_status <> 'done'
         and (v.student_id = v_uid or v.teacher_id = v_uid));
  end if;
  return false;
end;
$function$;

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
                where ha.id = private.hand_in_path_assignment(p_name) and ha.teacher_id = (select auth.uid()))
    or (split_part(p_name, '/', 3) = 'answers' and exists (
          select 1 from public.assessment_attempts at join public.assessment_assignments aa on aa.id = at.assignment_id
           where at.id = private.hand_in_path_assignment(p_name) and aa.teacher_id = (select auth.uid()))));
$$;

create or replace function private.can_remove_hand_in_file(p_name text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER COST 5000
 SET search_path TO ''
AS $function$
  select ((select auth.uid()) is not null
     and split_part(p_name, '/', 1) = (select auth.uid())::text
     and split_part(p_name, '/', 3) = 'draft'
     and not exists (select 1 from public.hand_in_pages p where p.path = p_name or p.thumb_path = p_name or p.original_path = p_name))
    or ((select auth.uid()) is not null
     and split_part(p_name, '/', 1) = (select auth.uid())::text
     and split_part(p_name, '/', 3) = 'answers'
     and not exists (select 1 from public.assessment_answer_pages p where p_name in (p.path, p.thumb_path, p.original_path)))
    or exists (select 1 from public.test_students ts
                where ts.teacher_id = (select auth.uid()) and ts.student_id::text = split_part(p_name, '/', 1));
$function$;

-- ---------------------------------------------------------------------------
-- The phone: a code is for a hand-in or for a submitted paper. These take
-- either one's id.
-- ---------------------------------------------------------------------------

create or replace function private.live_hand_in_phone_code(p_token text)
returns public.hand_in_phone_codes
language plpgsql
stable
set search_path = ''
as $$
declare
  v public.hand_in_phone_codes;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{43}$' then
    return null;
  end if;
  select * into v from public.hand_in_phone_codes c
   where c.token_hash = private.hand_in_code_hash(p_token)
     and c.stopped_at is null and c.expires_at > now();
  if v.id is null then
    return null;
  end if;
  if v.attempt_id is not null then
    -- Photos of paper answers: while there's time to add them.
    return case when private.answer_photos_until(v.attempt_id) > now() then v end;
  end if;
  if exists (select 1 from public.hand_in_versions x
              where x.assignment_id = v.assignment_id and x.student_id = v.student_id and x.handed_in_at >= v.created_at) then
    return null;
  end if;
  if not exists (
    select 1 from public.hand_in_assignments ha
      join public.classes c on c.id = ha.class_id and c.archived_at is null
      join public.class_enrollments e on e.class_id = ha.class_id and e.student_id = v.student_id and e.status = 'active'
      join public.hand_ins h on h.id = ha.hand_in_id and h.archived_at is null
     where ha.id = v.assignment_id and ha.archived_at is null and ha.opens_at <= now()
       and (private.hand_in_close_at(ha.id, v.student_id) is null or private.hand_in_close_at(ha.id, v.student_id) > now())) then
    return null;
  end if;
  return v;
end;
$$;

create or replace function public.start_hand_in_phone(p_assignment_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid      uuid := private.require_role('student');
  v_ha       public.hand_in_assignments;
  v_token    text;
  v_code     text;
  v_alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  v_bytes    bytea;
  v_expires  timestamptz := now() + interval '15 minutes';
  v_try      integer := 0;
  v_attempt  uuid;
  v_class    uuid;
begin
  select at.id, aa.class_id into v_attempt, v_class
    from public.assessment_attempts at join public.assessment_assignments aa on aa.id = at.assignment_id
   where at.id = p_assignment_id and at.student_id = v_uid;
  if v_attempt is not null then
    v_expires := least(v_expires, private.lock_answer_photos(v_attempt));
  else
    v_ha := private.lock_my_hand_in(p_assignment_id, v_uid);
    perform private.check_hand_in_type(v_ha.hand_in_id, 'photo');
    v_class := v_ha.class_id;
  end if;
  update public.hand_in_phone_codes c set stopped_at = now()
   where c.student_id = v_uid and p_assignment_id in (c.assignment_id, c.attempt_id) and c.stopped_at is null;
  v_token := rtrim(translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/', '-_'), '=');
  loop
    v_try := v_try + 1;
    v_bytes := extensions.gen_random_bytes(6);
    v_code := '';
    for i in 0..5 loop
      v_code := v_code || substr(v_alphabet, (get_byte(v_bytes, i) % length(v_alphabet)) + 1, 1);
    end loop;
    exit when not exists (select 1 from public.hand_in_phone_codes c
                           where c.code_hash = private.hand_in_code_hash(v_code)
                             and c.stopped_at is null and c.expires_at > now())
           or v_try > 20;
  end loop;
  insert into public.hand_in_phone_codes (assignment_id, attempt_id, class_id, student_id, token_hash, code_hash, expires_at)
  values (v_ha.id, v_attempt, v_class, v_uid, private.hand_in_code_hash(v_token), private.hand_in_code_hash(v_code), v_expires);
  return jsonb_build_object('token', v_token, 'code', substr(v_code, 1, 3) || ' ' || substr(v_code, 4, 3), 'expires_at', v_expires);
end;
$function$;

create or replace function public.stop_hand_in_phone(p_assignment_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
begin
  update public.hand_in_phone_codes c set stopped_at = now()
   where c.student_id = v_uid and p_assignment_id in (c.assignment_id, c.attempt_id) and c.stopped_at is null;
end;
$$;

create or replace function public.claim_hand_in_phone_pages(p_assignment_id uuid)
returns table (id uuid, photo bytea, thumb bytea, width integer, height integer, sharpness real, brightness real)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
begin
  return query
  update public.hand_in_phone_pages p set claimed_at = now()
   where p.id in (select q.id from public.hand_in_phone_pages q
                   where q.student_id = v_uid and p_assignment_id in (q.assignment_id, q.attempt_id)
                     and (q.claimed_at is null or q.claimed_at < now() - interval '2 minutes')
                   order by q.created_at
                   limit 4
                   for update skip locked)
  returning p.id, p.photo, p.thumb, p.width, p.height, p.sharpness, p.brightness;
end;
$$;

create or replace function public.hand_in_phone_state(p_assignment_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
  v_code public.hand_in_phone_codes;
begin
  select * into v_code from public.hand_in_phone_codes c
   where c.student_id = v_uid and p_assignment_id in (c.assignment_id, c.attempt_id) and c.stopped_at is null and c.expires_at > now()
     and not exists (select 1 from public.hand_in_versions x
                      where x.assignment_id = c.assignment_id and x.student_id = c.student_id and x.handed_in_at >= c.created_at)
   order by c.created_at desc limit 1;
  return jsonb_build_object(
    'live', v_code.id is not null,
    'expires_at', v_code.expires_at,
    'waiting', (select count(*) from public.hand_in_phone_pages p where p.student_id = v_uid and p_assignment_id in (p.assignment_id, p.attempt_id)));
end;
$$;

create or replace function public.redeem_hand_in_phone_code(p_code text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code  text := private.normal_hand_in_code(p_code);
  v_row   public.hand_in_phone_codes;
  v_token text;
begin
  delete from public.hand_in_code_guesses g where g.at < now() - interval '1 hour';
  if (select count(*) from public.hand_in_code_guesses g where g.at > now() - interval '10 minutes') >= 100 then
    raise exception 'mastery_lab: too many tries; wait a few minutes or scan the QR code instead' using errcode = '55000';
  end if;
  if v_code ~ '^[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{6}$' then
    select * into v_row from public.hand_in_phone_codes c
     where c.code_hash = private.hand_in_code_hash(v_code) and c.stopped_at is null and c.expires_at > now()
     order by c.created_at desc limit 1;
  end if;
  if v_row.id is null then
    insert into public.hand_in_code_guesses default values;
    return null;
  end if;
  -- A new token for this code (the QR's own still works): the short code
  -- is only a way to the same place.
  v_token := rtrim(translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/', '-_'), '=');
  insert into public.hand_in_phone_codes (assignment_id, attempt_id, class_id, student_id, token_hash, code_hash, created_at, expires_at)
  values (v_row.assignment_id, v_row.attempt_id, v_row.class_id, v_row.student_id, private.hand_in_code_hash(v_token),
          v_row.code_hash, v_row.created_at, v_row.expires_at);
  return v_token;
end;
$$;

create or replace function public.hand_in_phone_info(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.hand_in_phone_codes := private.live_hand_in_phone_code(p_token);
  v_name  text;
  v_title text;
  v_check text;
  v_pages integer;
begin
  if v.id is null then
    return null;
  end if;
  select nullif(split_part(btrim(coalesce(p.display_name, '')), ' ', 1), '') into v_name
    from public.profiles p where p.id = v.student_id;
  if v.attempt_id is not null then
    return (select jsonb_build_object('first_name', coalesce(v_name, 'you'), 'title', t.title, 'photo_check', co.photo_sharpness,
                                      'pages', private.answer_photo_count(v.attempt_id), 'max_pages', 20, 'expires_at', v.expires_at,
                                      'questions', private.paper_question_numbers(v.attempt_id))
              from public.assessment_attempts at
              join public.assessment_assignments aa on aa.id = at.assignment_id
              join public.assessments t on t.id = aa.assessment_id
              join public.classes c on c.id = aa.class_id
              join public.courses co on co.id = c.course_id
             where at.id = v.attempt_id);
  end if;
  select h.title, coalesce(h.photo_sharpness, co.photo_sharpness) into v_title, v_check
    from public.hand_in_assignments ha
    join public.hand_ins h on h.id = ha.hand_in_id
    join public.classes c on c.id = ha.class_id
    join public.courses co on co.id = c.course_id
   where ha.id = v.assignment_id;
  v_pages := (select count(*) from public.hand_in_pages p
               where p.assignment_id = v.assignment_id and p.student_id = v.student_id and p.version_id is null)
           + (select count(*) from public.hand_in_phone_pages p
               where p.assignment_id = v.assignment_id and p.student_id = v.student_id);
  return jsonb_build_object('first_name', coalesce(v_name, 'you'), 'title', v_title, 'photo_check', v_check,
                            'pages', v_pages, 'max_pages', 20, 'expires_at', v.expires_at);
end;
$$;

create or replace function public.add_hand_in_phone_page(p_token text, p_page jsonb, p_photo bytea, p_thumb bytea)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v public.hand_in_phone_codes := private.live_hand_in_phone_code(p_token);
  v_pages integer;
begin
  if v.id is null then
    raise exception 'mastery_lab: this code has stopped working; make a new one on your computer' using errcode = '55000';
  end if;
  if v.attempt_id is not null then
    perform private.lock_answer_photos(v.attempt_id);
  else
    perform pg_advisory_xact_lock(hashtextextended('hand_in:' || v.assignment_id::text || ':' || v.student_id::text, 0));
    perform private.check_hand_in_type((select ha.hand_in_id from public.hand_in_assignments ha where ha.id = v.assignment_id), 'photo');
  end if;
  if p_photo is null or p_thumb is null or substr(p_photo, 1, 3) <> '\xffd8ff'::bytea or substr(p_thumb, 1, 3) <> '\xffd8ff'::bytea then
    raise exception 'mastery_lab: that photo didn''t send properly; take it again' using errcode = '22023';
  end if;
  if octet_length(p_photo) > 4194304 then
    raise exception 'mastery_lab: that photo is too big; take it again' using errcode = '22023';
  end if;
  v_pages := case when v.attempt_id is not null then private.answer_photo_count(v.attempt_id) else (select count(*) from public.hand_in_pages p
               where p.assignment_id = v.assignment_id and p.student_id = v.student_id and p.version_id is null)
           + (select count(*) from public.hand_in_phone_pages p
               where p.assignment_id = v.assignment_id and p.student_id = v.student_id) end;
  if v_pages >= 20 then
    raise exception 'mastery_lab: you can add at most 20 pages' using errcode = '22023';
  end if;
  insert into public.hand_in_phone_pages (code_id, assignment_id, attempt_id, student_id, photo, thumb, width, height, sharpness, brightness)
  values (v.id, v.assignment_id, v.attempt_id, v.student_id, p_photo, p_thumb,
          (p_page ->> 'width')::int, (p_page ->> 'height')::int,
          (p_page ->> 'sharpness')::real, (p_page ->> 'brightness')::real);
  return v_pages + 1;
end;
$function$;

revoke all on function
  private.takes_file(uuid), private.paper_question_numbers(uuid), private.answer_photos_until(uuid), private.answer_photo_count(uuid),
  private.lock_answer_photos(uuid), private.can_add_answer_files(uuid, uuid), private.save_file_answer(uuid, uuid),
  public.add_answer_page(uuid, uuid, jsonb), public.remove_answer_page(uuid), public.my_paper_photos(uuid)
from public, anon, authenticated, service_role;
grant execute on function public.add_answer_page(uuid, uuid, jsonb), public.remove_answer_page(uuid), public.my_paper_photos(uuid) to authenticated;
