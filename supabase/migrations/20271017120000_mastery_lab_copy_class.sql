-- =============================================================================
-- STEMwise: copy a past class into another (docs/school-years-design.md, step 4).
--
-- A teacher copies one of their own classes into another of their own: every
-- unit, or only some, with its work, skills, questions, rubrics and, for a
-- class that's still empty, its settings. Copied units arrive hidden. Dates
-- move by whole weeks to the same place in the new year, or are left off; a
-- date that would already have passed is left off, so nobody starts Missing.
-- No student work, grade or student comes along. The copy can be undone until
-- a student has started something in it. Files and pictures aren't copied:
-- both classes show the same ones.
--
--   public.class_copies, class_copy_items   what was copied, and what each thing became
--   public.copy_class, undo_class_copy      the teacher's two buttons
--   public.class_copy_choices               the teacher's classes and units to copy from
--   tg_no_delete                            as before, and an undo may take back what its copy made
-- =============================================================================

create table public.class_copies (
  id          uuid primary key default gen_random_uuid(),
  teacher_id  uuid not null,
  from_id     uuid not null references public.courses (id) on delete cascade,
  course_id   uuid not null,
  -- The whole class, or only some units.
  whole       boolean not null,
  with_dates  boolean not null,
  -- What the class's settings were, when the copy changed them.
  before      jsonb,
  result      jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),
  undone_at   timestamptz,
  constraint class_copies_course_fk foreign key (course_id, teacher_id) references public.courses (id, teacher_id) on delete cascade
);
create index class_copies_course_idx on public.class_copies (course_id, created_at desc);
create index class_copies_from_idx on public.class_copies (from_id);
alter table public.class_copies enable row level security;
revoke all on public.class_copies from public, anon, authenticated, service_role;
grant select on public.class_copies to authenticated;
create policy class_copies_select on public.class_copies for select to authenticated using (teacher_id = (select auth.uid()));

create table public.class_copy_items (
  copy_id   uuid not null references public.class_copies (id) on delete cascade,
  kind      text not null check (kind in ('category', 'rubric', 'unit', 'skill', 'question', 'activity', 'practice', 'test', 'test_skill',
                                          'video', 'handin', 'resource', 'note', 'post', 'date')),
  source_id uuid not null,
  target_id uuid not null,
  -- It was already there: the copy uses it, and an undo leaves it.
  kept      boolean not null default false,
  primary key (copy_id, kind, source_id)
);
alter table public.class_copy_items enable row level security;
revoke all on public.class_copy_items from public, anon, authenticated, service_role;
grant select on public.class_copy_items to authenticated;
create policy class_copy_items_select on public.class_copy_items for select to authenticated
  using (exists (select 1 from public.class_copies k where k.id = copy_id and k.teacher_id = (select auth.uid())));

-- A copy can be another teacher's: a class that was handed over keeps its first teacher_id, and its new teacher copies
-- it into one of their own. So where a skill or question came from may be somebody else's.
alter table public.learning_objectives drop constraint learning_objectives_copied_from_fk,
  add constraint learning_objectives_copied_from_fk foreign key (copied_from_id) references public.learning_objectives (id) on delete restrict;
alter table public.questions drop constraint questions_copied_from_fk,
  add constraint questions_copied_from_fk foreign key (copied_from_id) references public.questions (id) on delete restrict;

-- As before, but what's made belongs to the class it goes into.
CREATE OR REPLACE FUNCTION private.copy_video(p_video_id uuid, p_course_id uuid, p_unit_id uuid, p_title text, p_position integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_src   public.videos;
  v_id    uuid;
  v_count integer;
  v_q     public.video_questions;
  v_new_q uuid;
  v_owner uuid := (select co.teacher_id from public.courses co where co.id = p_course_id);
begin
  select * into v_src from public.videos v where v.id = p_video_id;
  insert into public.videos (teacher_id, title, source, url, provider_id, thumbnail_url, duration_seconds,
                             start_seconds, end_seconds, note, skip_mode, max_speed, captions_on,
                             tries_per_question, later_try_credit, show_answer_after, rewatch_with_answers, from_canvas)
  values (v_owner, left(coalesce(p_title, v_src.title), 200), v_src.source, v_src.url, v_src.provider_id,
          v_src.thumbnail_url, v_src.duration_seconds, v_src.start_seconds, v_src.end_seconds, v_src.note,
          v_src.skip_mode, v_src.max_speed, v_src.captions_on,
          v_src.tries_per_question, v_src.later_try_credit, v_src.show_answer_after, v_src.rewatch_with_answers, v_src.from_canvas)
  returning id into v_id;

  -- Its questions, choices and keys (a skill tag stays only if the skill is in the new class).
  for v_q in select * from public.video_questions q where q.video_id = p_video_id order by q.at_seconds, q.created_at loop
    insert into public.video_questions (video_id, teacher_id, at_seconds, kind, graded, prompt, points, objective_id,
                                        rewatch_from, feedback, bank_question_id, prompt_html, feedback_html)
    values (v_id, v_owner, v_q.at_seconds, v_q.kind, v_q.graded, v_q.prompt, v_q.points,
            case when v_q.objective_id is not null and private.skill_in_course(v_q.objective_id, p_course_id)
                 then v_q.objective_id end,
            v_q.rewatch_from, v_q.feedback, v_q.bank_question_id, v_q.prompt_html, v_q.feedback_html)
    returning id into v_new_q;
    insert into public.video_question_choices (question_id, body, position, body_html)
    select v_new_q, c.body, c.position, c.body_html from public.video_question_choices c where c.question_id = v_q.id;
    insert into public.video_question_keys (question_id, teacher_id, correct_choice_id)
    select v_new_q, v_owner, nc.id
      from public.video_question_keys k
      join public.video_question_choices oc on oc.id = k.correct_choice_id
      join public.video_question_choices nc on nc.question_id = v_new_q and nc.position = oc.position
     where k.question_id = v_q.id;
    insert into public.video_question_number_keys (question_id, teacher_id, spec)
    select v_new_q, v_owner, k.spec
      from public.video_question_number_keys k where k.question_id = v_q.id;
    insert into public.video_question_pictures (question_id, id, teacher_id, place, path, width, height, alt_text, bytes)
    select v_new_q, p.id, v_owner, p.place, p.path, p.width, p.height, p.alt_text, p.bytes
      from public.video_question_pictures p where p.question_id = v_q.id;
  end loop;

  select count(*)::int into v_count from public.activities a
   where a.course_id = p_course_id and a.unit_id is not distinct from p_unit_id;
  if p_position is not null and p_position between 1 and v_count then
    update public.activities a set position = a.position + 1
     where a.course_id = p_course_id and a.unit_id is not distinct from p_unit_id and a.position >= p_position;
  end if;
  insert into public.activities (teacher_id, course_id, unit_id, position, kind, video_id, category_id)
  values (v_owner, p_course_id, p_unit_id,
          case when p_position is not null and p_position between 1 and v_count then p_position else v_count + 1 end,
          'video', v_id,
          (select a.category_id from public.activities a
            where a.video_id = p_video_id and a.course_id = p_course_id));
  perform private.renumber_activities(p_course_id, p_unit_id);
  return v_id;
end;
$function$;

CREATE OR REPLACE FUNCTION private.copy_hand_in(p_hand_in_id uuid, p_course_id uuid, p_unit_id uuid, p_title text, p_position integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_item  public.hand_ins;
  v_id    uuid;
  v_count integer;
  v_owner uuid := (select co.teacher_id from public.courses co where co.id = p_course_id);
begin
  select * into v_item from public.hand_ins h where h.id = p_hand_in_id;
  if v_item.id is null or v_owner is null then
    perform private.deny();
  end if;
  insert into public.hand_ins (teacher_id, title, instructions, instructions_html, points, rubric, rubric_look, photo_sharpness, file_types)
  values (v_owner, left(coalesce(p_title, v_item.title), 200), v_item.instructions, v_item.instructions_html, v_item.points,
          v_item.rubric, v_item.rubric_look, v_item.photo_sharpness, v_item.file_types)
  returning id into v_id;
  insert into public.hand_in_rubrics (hand_in_id, teacher_id, rubric_id, rubric, sets_score, show_before, show_total, self_score)
  select v_id, v_owner, (select r.id from public.rubrics r where r.id = u.rubric_id and r.course_id = p_course_id),
         u.rubric, u.sets_score, u.show_before, u.show_total, u.self_score
    from public.hand_in_rubrics u where u.hand_in_id = v_item.id;
  select count(*)::int into v_count from public.activities a
   where a.course_id = p_course_id and a.unit_id is not distinct from p_unit_id;
  if p_position is not null and p_position between 1 and v_count then
    update public.activities a set position = a.position + 1
     where a.course_id = p_course_id and a.unit_id is not distinct from p_unit_id and a.position >= p_position;
  end if;
  insert into public.activities (teacher_id, course_id, unit_id, position, kind, hand_in_id)
  values (v_owner, p_course_id, p_unit_id,
          case when p_position is not null and p_position between 1 and v_count then p_position else v_count + 1 end,
          'handin', v_id);
  perform private.renumber_activities(p_course_id, p_unit_id);
  return v_id;
end;
$function$;

CREATE OR REPLACE FUNCTION private.copy_resource(p_resource_id uuid, p_course_id uuid, p_unit_id uuid, p_title text, p_position integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_id    uuid;
  v_count integer;
  v_r     public.resources;
  v_owner uuid := (select co.teacher_id from public.courses co where co.id = p_course_id);
begin
  select * into v_r from public.resources r where r.id = p_resource_id;
  insert into public.resources (teacher_id, title, body_html, body_text, visible)
  values (v_owner, left(p_title, 200), v_r.body_html, v_r.body_text, false)
  returning id into v_id;
  select count(*)::int into v_count from public.activities a
   where a.course_id = p_course_id and a.unit_id is not distinct from p_unit_id;
  if p_position is not null and p_position between 1 and v_count then
    update public.activities a set position = a.position + 1
     where a.course_id = p_course_id and a.unit_id is not distinct from p_unit_id and a.position >= p_position;
  end if;
  insert into public.activities (teacher_id, course_id, unit_id, position, kind, resource_id)
  values (v_owner, p_course_id, p_unit_id,
          case when p_position is not null and p_position between 1 and v_count then p_position else v_count + 1 end,
          'resource', v_id);
  perform private.renumber_activities(p_course_id, p_unit_id);
  return v_id;
end;
$function$;

CREATE OR REPLACE FUNCTION private.tg_content_file_uses()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_kind   text := TG_ARGV[0];
  v_column text := coalesce(TG_ARGV[1], 'instructions_html');
  v_had    uuid[];
begin
  if TG_OP = 'DELETE' then
    delete from public.content_file_uses u where u.item_kind = v_kind and u.item_id = old.id;
    return old;
  end if;
  -- A file that came with a copied class stays, also when the two teachers no longer share one.
  select coalesce(array_agg(u.file_id), '{}') into v_had from public.content_file_uses u where u.item_kind = v_kind and u.item_id = new.id;
  delete from public.content_file_uses u where u.item_kind = v_kind and u.item_id = new.id;
  insert into public.content_file_uses (file_id, item_kind, item_id, teacher_id)
  select f.id, v_kind, new.id, new.teacher_id
    from public.content_files f
   where (private.works_with(new.teacher_id, f.teacher_id) or f.id = any (v_had)
          or exists (select 1 from public.content_file_uses u where u.file_id = f.id and u.teacher_id = new.teacher_id))
     and f.id in (select private.content_file_ids(to_jsonb(new) ->> v_column))
  on conflict do nothing;
  return new;
end;
$function$;

create or replace function private.tg_no_delete()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if TG_OP = 'DELETE' and private.test_student_reset_row(to_jsonb(old)) then
    return old;
  end if;
  -- Taking back a copy nobody has used (undo_class_copy), and only what that copy made.
  if TG_OP = 'DELETE' and TG_TABLE_NAME in ('reviews', 'learning_objectives')
     and exists (select 1 from public.class_copy_items i
                  where i.copy_id::text = nullif(current_setting('mastery_lab.undo_copy', true), '')
                    and i.kind in ('practice', 'skill', 'test_skill') and i.target_id = (to_jsonb(old) ->> 'id')::uuid and not i.kept) then
    return old;
  end if;
  raise exception 'mastery_lab: rows in %.% are never deleted', TG_TABLE_SCHEMA, TG_TABLE_NAME
    using errcode = '55000';
end;
$$;

create function private.copied(p_copy_id uuid, p_kind text, p_source_id uuid)
returns uuid
language sql
stable
set search_path = ''
as $$ select i.target_id from public.class_copy_items i where i.copy_id = p_copy_id and i.kind = p_kind and i.source_id = p_source_id; $$;

-- When the class starts, for moving its dates: its own dates, its year's, or a usual start.
create function private.class_starts_on(p_course_id uuid)
returns date
language sql
stable
set search_path = ''
as $$
  select coalesce(
    (select case co.runs when 's2' then t.s2_starts_on else t.starts_on end from public.term_dates t
      where t.course_id = co.id or (t.course_id is null and t.school_year = co.school_year)
      order by t.course_id nulls last limit 1),
    make_date(left(co.school_year, 4)::integer + case co.runs when 's2' then 1 else 0 end, case co.runs when 's2' then 1 else 8 end, 15))
    from public.courses co where co.id = p_course_id;
$$;

-- The same clock time, some days later.
create function private.days_later(p_at timestamptz, p_days integer, p_zone text)
returns timestamptz
language sql
stable
set search_path = ''
as $$ select ((p_at at time zone p_zone) + p_days * interval '1 day') at time zone p_zone; $$;

-- Questions with their choices, keys, pictures and passages, in order. The copies aren't issued to anyone yet.
create function private.copy_questions(p_copy_id uuid, p_from uuid, p_to uuid, p_teacher_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  q     record;
  v_new uuid;
  v_n   integer := 0;
begin
  for q in select x.id, x.prompt, x.status, x.shuffle_choices, x.answer_type, x.difficulty, x.difficulty_source
             from public.questions x where x.objective_id = p_from and x.status in ('draft', 'active') order by x.created_at, x.id loop
    v_n := v_n + 1;
    insert into public.questions (teacher_id, objective_id, prompt, status, shuffle_choices, copied_from_id, answer_type, difficulty, difficulty_source, created_at)
    values (p_teacher_id, p_to, q.prompt, q.status, q.shuffle_choices, q.id, q.answer_type, q.difficulty, q.difficulty_source, now() + v_n * interval '1 microsecond')
    returning id into v_new;
    if q.answer_type = 'number' then
      perform private.copy_number_key(q.id, v_new);
    else
      insert into public.question_choices (question_id, body, position)
      select v_new, ch.body, ch.position from public.question_choices ch where ch.question_id = q.id;
      if q.answer_type = 'choice' then
        insert into public.question_answer_keys (question_id, correct_choice_id, explanation)
        select v_new, nc.id, k.explanation
          from public.question_answer_keys k
          join public.question_choices oc on oc.id = k.correct_choice_id
          join public.question_choices nc on nc.question_id = v_new and nc.position = oc.position
         where k.question_id = q.id;
      else
        perform private.copy_choices_key(q.id, v_new);
      end if;
    end if;
    insert into public.class_copy_items (copy_id, kind, source_id, target_id) values (p_copy_id, 'question', q.id, v_new);
  end loop;
end;
$$;

-- A skill in the class copied into: the one already there, the one already copied, or a new copy.
create function private.copy_skill_in(p_copy_id uuid, p_skill_id uuid, p_course_id uuid, p_unit_id uuid)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_id  uuid := private.copied(p_copy_id, 'skill', p_skill_id);
  v_src public.learning_objectives;
  v_owner uuid := (select co.teacher_id from public.courses co where co.id = p_course_id);
begin
  if v_id is not null then
    return v_id;
  end if;
  if private.skill_in_course(p_skill_id, p_course_id) then
    insert into public.class_copy_items (copy_id, kind, source_id, target_id, kept) values (p_copy_id, 'skill', p_skill_id, p_skill_id, true);
    insert into public.class_copy_items (copy_id, kind, source_id, target_id, kept)
    select p_copy_id, 'question', q.id, q.id, true from public.questions q where q.objective_id = p_skill_id;
    return p_skill_id;
  end if;
  select * into v_src from public.learning_objectives lo where lo.id = p_skill_id for share;
  insert into public.learning_objectives (teacher_id, course_id, unit_id, position, code, title, description, copied_from_id)
  values (v_owner, p_course_id, p_unit_id, private.skill_count(p_course_id, p_unit_id, null) + 1, v_src.code, v_src.title, v_src.description, v_src.id)
  returning id into v_id;
  insert into public.class_copy_items (copy_id, kind, source_id, target_id) values (p_copy_id, 'skill', p_skill_id, v_id);
  perform private.copy_questions(p_copy_id, p_skill_id, v_id, v_owner);
  return v_id;
end;
$$;

-- One thing in a unit. Returns what it became; null when there was nothing to copy (put away, or removed).
create function private.copy_activity(p_copy_id uuid, p_activity_id uuid, p_course_id uuid, p_unit_id uuid, p_days integer)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  a        public.activities;
  v_owner  uuid := (select co.teacher_id from public.courses co where co.id = p_course_id);
  v_id     uuid;             -- the practice, test and so on
  v_act    uuid;             -- its place in the unit
  v_pos    integer := coalesce((select max(x.position) from public.activities x where x.course_id = p_course_id and x.unit_id is not distinct from p_unit_id), 0) + 1;
  v_test   public.assessments;
  v_skill  uuid;
  v_year   boolean;
  r        record;
begin
  select * into a from public.activities x where x.id = p_activity_id;
  if a.archived_at is not null then
    return null;
  end if;

  if a.kind = 'practice' then
    if exists (select 1 from public.reviews x where x.id = a.review_id and x.archived_at is not null) then
      return null;
    end if;
    -- Ready while it's placed, so the class's defaults for a new practice don't write over its settings.
    insert into public.reviews
    select (jsonb_populate_record(null::public.reviews, to_jsonb(x) || jsonb_build_object('id', gen_random_uuid(), 'teacher_id', v_owner, 'status', 'published', 'published_at', now()))).*
      from public.reviews x where x.id = a.review_id
    returning id into v_id;
    insert into public.activities (teacher_id, course_id, unit_id, position, kind, review_id) values (v_owner, p_course_id, p_unit_id, v_pos, 'practice', v_id) returning id into v_act;
    for r in select ro.objective_id, ro.position from public.review_objectives ro where ro.review_id = a.review_id order by ro.position loop
      insert into public.review_objectives (review_id, objective_id, teacher_id, position)
      values (v_id, private.copy_skill_in(p_copy_id, r.objective_id, p_course_id, p_unit_id), v_owner, r.position);
    end loop;
    if exists (select 1 from public.reviews x where x.id = a.review_id and x.status = 'draft') or private.review_publication_failures(v_id) is not null then
      update public.reviews x set status = 'draft', published_at = null where x.id = v_id;
    end if;

  elsif a.kind = 'test' then
    select * into v_test from public.assessments t where t.id = a.assessment_id;
    if v_test.archived_at is not null then
      return null;
    end if;
    perform private.allow_test_writes();
    insert into public.learning_objectives (teacher_id, title, course_id, unit_id, position, kind)
    values (v_owner, 'Only on this assessment', p_course_id, null, 1, 'test_only') returning id into v_skill;
    insert into public.class_copy_items (copy_id, kind, source_id, target_id) values (p_copy_id, 'test_skill', v_test.test_only_objective_id, v_skill);
    perform private.copy_questions(p_copy_id, v_test.test_only_objective_id, v_skill, v_owner);
    insert into public.assessments
    select (jsonb_populate_record(null::public.assessments, to_jsonb(v_test) || jsonb_build_object(
              'id', gen_random_uuid(), 'teacher_id', v_owner, 'test_only_objective_id', v_skill, 'status', 'published', 'created_at', now(), 'updated_at', now()))).*
    returning id into v_id;
    insert into public.activities (teacher_id, course_id, unit_id, position, kind, assessment_id) values (v_owner, p_course_id, p_unit_id, v_pos, 'test', v_id) returning id into v_act;
    update public.assessments t set status = v_test.status where t.id = v_id and v_test.status <> 'published';
    for r in select i.*, q.objective_id as from_skill from public.assessment_items i left join public.questions q on q.id = i.question_id
              where i.assessment_id = v_test.id order by i.position loop
      if r.kind = 'random' then
        v_skill := private.copy_skill_in(p_copy_id, r.objective_id, p_course_id, p_unit_id);
      elsif r.from_skill <> v_test.test_only_objective_id then
        perform private.copy_skill_in(p_copy_id, r.from_skill, p_course_id, p_unit_id);
      end if;
      insert into public.assessment_items (assessment_id, teacher_id, position, kind, question_id, objective_id, draw_count, points)
      select v_id, v_owner, r.position, r.kind, case when r.kind = 'question' then private.copied(p_copy_id, 'question', r.question_id) end,
             case when r.kind = 'random' then v_skill end, r.draw_count, r.points
       -- A question put away since isn't copied.
       where r.kind = 'random' or private.copied(p_copy_id, 'question', r.question_id) is not null;
    end loop;
    -- Questions saved for the test stay out of practice until it's been given again.
    insert into public.assessment_question_holds (question_id, assessment_id, teacher_id, waiting)
    select i.target_id, v_id, v_owner, h.waiting and h.released_at is null
      from public.assessment_question_holds h
      join public.class_copy_items i on i.copy_id = p_copy_id and i.kind = 'question' and i.source_id = h.question_id and not i.kept
      join public.assessment_items ai on ai.assessment_id = v_id and ai.question_id = i.target_id
     where h.assessment_id = v_test.id
    on conflict do nothing;

  elsif a.kind = 'video' then
    if exists (select 1 from public.videos v where v.id = a.video_id and v.archived_at is not null) then
      return null;
    end if;
    v_id := private.copy_video(a.video_id, p_course_id, p_unit_id, null, null);
    -- The bank question it came from stays with the teacher whose it is.
    update public.video_questions q set bank_question_id = null where q.video_id = v_id and a.teacher_id <> v_owner and q.bank_question_id is not null;
    for r in
      select n.id, o.objective_id, o.bank_question_id
        from (select q.*, row_number() over (order by q.at_seconds, q.created_at, q.id) as n from public.video_questions q where q.video_id = a.video_id) o
        join (select q.id, q.prompt, q.at_seconds, row_number() over (partition by q.at_seconds, q.prompt order by q.id) as k from public.video_questions q where q.video_id = v_id) n
          on n.at_seconds = o.at_seconds and n.prompt = o.prompt and n.k = 1
       where o.objective_id is not null
    loop
      update public.video_questions q
         set objective_id = private.copy_skill_in(p_copy_id, r.objective_id, p_course_id, p_unit_id)
       where q.id = r.id;
    end loop;

  elsif a.kind = 'handin' then
    if exists (select 1 from public.hand_ins h where h.id = a.hand_in_id and h.archived_at is not null) then
      return null;
    end if;
    v_id := private.copy_hand_in(a.hand_in_id, p_course_id, p_unit_id, null, null);
    update public.hand_ins n set results_release = h.results_release from public.hand_ins h where n.id = v_id and h.id = a.hand_in_id;
    update public.hand_in_rubrics n set rubric_id = private.copy_rubric_in(p_copy_id, h.rubric_id, p_course_id)
      from public.hand_in_rubrics h where n.hand_in_id = v_id and h.hand_in_id = a.hand_in_id and h.rubric_id is not null;

  elsif a.kind = 'resource' then
    v_id := private.copy_resource(a.resource_id, p_course_id, p_unit_id, (select x.title from public.resources x where x.id = a.resource_id), null);
    -- In a hidden unit nobody sees it yet; on its own, it starts hidden.
    update public.resources n set visible = x.visible and p_unit_id is not null, pinned_at = x.pinned_at from public.resources x where n.id = v_id and x.id = a.resource_id;

  elsif a.kind = 'lab' then
    insert into public.activities (teacher_id, course_id, unit_id, position, kind, lab_id) values (v_owner, p_course_id, p_unit_id, v_pos, 'lab', a.lab_id) returning id into v_act;

  else
    insert into public.unit_notes
    select (jsonb_populate_record(null::public.unit_notes, to_jsonb(x) || jsonb_build_object(
              'id', gen_random_uuid(), 'teacher_id', v_owner, 'created_at', now(), 'updated_at', now(), 'visible', x.visible and p_unit_id is not null,
              'starts_on', x.starts_on + p_days, 'ends_on', x.ends_on + p_days))).*
      from public.unit_notes x where x.id = a.note_id
    returning id into v_id;
    insert into public.activities (teacher_id, course_id, unit_id, position, kind, note_id) values (v_owner, p_course_id, p_unit_id, v_pos, a.kind, v_id) returning id into v_act;
  end if;

  if v_act is null then
    select x.id into v_act from public.activities x where x.course_id = p_course_id
       and v_id in (x.video_id, x.hand_in_id, x.resource_id);
  end if;
  -- A semester chosen by hand only carries over between classes that go all year.
  v_year := not exists (select 1 from public.courses co where co.id in (a.course_id, p_course_id) and (co.runs <> 'year' or co.quarters is not null));
  update public.activities x
     set category_id = private.copied(p_copy_id, 'category', a.category_id), points = a.points, grade_view = a.grade_view,
         counts_in = case when v_year then a.counts_in end, counts_part = case when v_year then a.counts_part end
   where x.id = v_act;
  insert into public.class_copy_items (copy_id, kind, source_id, target_id) values (p_copy_id, 'activity', a.id, v_act);
  if a.kind <> 'lab' then
    insert into public.class_copy_items (copy_id, kind, source_id, target_id)
    values (p_copy_id, case when a.kind in ('practice', 'test', 'video', 'handin', 'resource') then a.kind else 'note' end,
            coalesce(a.review_id, a.assessment_id, a.video_id, a.hand_in_id, a.resource_id, a.note_id), v_id);
  end if;
  return v_act;
end;
$$;

create function private.copy_rubric_in(p_copy_id uuid, p_rubric_id uuid, p_course_id uuid)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_id uuid := private.copied(p_copy_id, 'rubric', p_rubric_id);
begin
  if v_id is null then
    insert into public.rubrics (teacher_id, course_id, rubric, copied_from)
    select (select co.teacher_id from public.courses co where co.id = p_course_id), p_course_id, r.rubric, (select left(co.name || ', ' || replace(co.school_year, '-', '–'), 200) from public.courses co where co.id = r.course_id)
      from public.rubrics r where r.id = p_rubric_id and r.archived_at is null
    returning id into v_id;
    if v_id is not null then
      insert into public.class_copy_items (copy_id, kind, source_id, target_id) values (p_copy_id, 'rubric', p_rubric_id, v_id);
    end if;
  end if;
  return v_id;
end;
$$;

-- Gives a copied thing to the new class's periods, on the moved dates of the old period with the same name (or the
-- first). True when at least one period got it. A due date that has already passed is left off.
create function private.copy_dates(p_activity_id uuid, p_copied_id uuid, p_days integer, p_zone text)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  a      public.activities;
  n      public.activities;
  c      record;
  s      record;
  v_any  boolean := false;
  v_id   uuid;
begin
  select * into a from public.activities x where x.id = p_activity_id;
  select * into n from public.activities x where x.id = p_copied_id;
  if n.unit_id is null or a.kind not in ('practice', 'test', 'video', 'handin', 'lab')
     or (a.kind = 'practice' and not exists (select 1 from public.reviews r where r.id = n.review_id and r.status = 'published')) then
    return false;
  end if;
  for c in select k.id, lower(btrim(coalesce(k.section, ''))) as label from public.classes k where k.course_id = n.course_id and k.archived_at is null order by k.id loop
    select x.* into s from (
      select t.class_id, to_jsonb(t) as j, t.opens_at, t.due_at as ends_at from public.assignments t where a.kind = 'practice' and t.review_id = a.review_id and t.archived_at is null
      union all select t.class_id, to_jsonb(t), t.opens_at, t.closes_at from public.assessment_assignments t where a.kind = 'test' and t.assessment_id = a.assessment_id and t.archived_at is null
      union all select t.class_id, to_jsonb(t), t.opens_at, t.due_at from public.video_assignments t where a.kind = 'video' and t.video_id = a.video_id and t.archived_at is null
      union all select t.class_id, to_jsonb(t), t.opens_at, t.due_at from public.hand_in_assignments t where a.kind = 'handin' and t.hand_in_id = a.hand_in_id and t.archived_at is null
      union all select t.class_id, to_jsonb(t), t.opens_at, t.due_at from public.lab_assignments t where a.kind = 'lab' and t.activity_id = a.id and t.archived_at is null) x
      join public.classes k on k.id = x.class_id
     -- Work for only some students (a make-up, say) was for them: it comes without dates.
     where not exists (select 1 from public.work_recipients w where w.assignment_id = (x.j ->> 'id')::uuid and w.mode = 'only')
     order by (lower(btrim(coalesce(k.section, ''))) = c.label) desc, k.section, k.id limit 1;
    if s.class_id is null or private.days_later(s.ends_at, p_days, p_zone) <= now() then
      continue;
    end if;
    v_id := gen_random_uuid();
    -- Every date moves; what happened to the old one (released, closed early, excused) doesn't come.
    s.j := s.j || jsonb_build_object('id', v_id, 'teacher_id', n.teacher_id, 'class_id', c.id, 'created_at', now(),
             'opens_at', private.days_later(s.opens_at, p_days, p_zone),
             'due_at', private.days_later((s.j ->> 'due_at')::timestamptz, p_days, p_zone),
             'closes_at', private.days_later((s.j ->> 'closes_at')::timestamptz, p_days, p_zone),
             'grade_locks_at', private.days_later((s.j ->> 'grade_locks_at')::timestamptz, p_days, p_zone),
             'original_due_at', private.days_later((s.j ->> 'due_at')::timestamptz, p_days, p_zone),
             'due_day', (s.j ->> 'due_day')::date + p_days,
             'results_released_at', null, 'results_hidden_at', null, 'excused_at', null, 'first_finalized_at', null,
             'review_id', n.review_id, 'assessment_id', n.assessment_id, 'video_id', n.video_id, 'hand_in_id', n.hand_in_id, 'activity_id', n.id);
    begin
      if a.kind = 'practice' then
        if s.j ->> 'mode' <> 'graded' then
          s.j := s.j || '{"original_due_at": null}';
        end if;
        insert into public.assignments select (jsonb_populate_record(null::public.assignments, s.j)).*;
        insert into public.assignment_objectives (assignment_id, objective_id, teacher_id, position)
        select v_id, ro.objective_id, ro.teacher_id, ro.position from public.review_objectives ro where ro.review_id = n.review_id;
      elsif a.kind = 'test' then
        insert into public.assessment_assignments select (jsonb_populate_record(null::public.assessment_assignments, s.j)).*;
      elsif a.kind = 'video' then
        insert into public.video_assignments select (jsonb_populate_record(null::public.video_assignments, s.j)).*;
      elsif a.kind = 'handin' then
        insert into public.hand_in_assignments select (jsonb_populate_record(null::public.hand_in_assignments, s.j)).*;
      else
        insert into public.lab_assignments select (jsonb_populate_record(null::public.lab_assignments, s.j)).*;
      end if;
      v_any := true;
    exception when check_violation or raise_exception or invalid_parameter_value or object_not_in_prerequisite_state then
      null;  -- It can't be given as it is (no category, say): it comes without dates.
    end;
  end loop;
  return v_any;
end;
$$;

-- The settings a teacher has made that belong to the class, not to the year or its students.
create function private.course_choices(p_course public.courses)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select to_jsonb(p_course) - array['id', 'teacher_id', 'teacher_role', 'name', 'subject', 'school_year', 'archived_at', 'created_at', 'current_unit_id',
                                    'color', 'runs', 'quarters', 'closed_at'];
$$;

create function private.set_course_choices(p_course_id uuid, p_choices jsonb)
returns void
language sql
set search_path = ''
as $$
  update public.courses co
     set (weighted_categories, game_quest, daily_star_goal, game_race, photo_sharpness, student_unit_view, grade_view, grades_by_period,
          student_unit_view_switch, show_letters, hand_in_file_types, answer_feedback, show_score_comparison, show_questions_after_close)
       = (select n.weighted_categories, n.game_quest, n.daily_star_goal, n.game_race, n.photo_sharpness, n.student_unit_view, n.grade_view, n.grades_by_period,
                 n.student_unit_view_switch, n.show_letters, n.hand_in_file_types, n.answer_feedback, n.show_score_comparison, n.show_questions_after_close
            from jsonb_populate_record(co, p_choices) n)
   where co.id = p_course_id;
$$;

-- The copying itself: everything, some units, or some things. What's made belongs to the class copied into, which may be
-- another teacher's (a class that was handed over keeps its first teacher_id). Who's asking is the caller's to check
-- (copy_class; and moving a class to another teacher, which an admin does).
create function private.copy_course(p_from_id uuid, p_course_id uuid, p_unit_ids uuid[] default null, p_with_dates boolean default true,
                                    p_activity_ids uuid[] default null)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_uid    uuid;
  v_from   public.courses;
  v_to     public.courses;
  v_copy   uuid;
  v_whole  boolean := p_unit_ids is null and p_activity_ids is null;
  v_empty  boolean;
  v_days   integer;
  v_zone   text;
  v_dated  integer := 0;
  v_undated integer := 0;
  v_unit   uuid;
  v_pos    integer;
  v_id     uuid;
  r        record;
  v_result jsonb;
begin
  if p_from_id = p_course_id then
    raise exception 'mastery_lab: choose a different class to copy from' using errcode = '22023';
  end if;
  -- Both in id order, so two copies can't deadlock.
  perform 1 from public.courses co where co.id in (p_from_id, p_course_id) order by co.id for no key update;
  select * into v_from from public.courses co where co.id = p_from_id;
  select * into v_to from public.courses co where co.id = p_course_id;
  v_uid := v_to.teacher_id;
  if v_from.id is null or v_to.id is null then
    perform private.deny();
  end if;
  if v_to.closed_at is not null or v_to.archived_at is not null then
    raise exception 'mastery_lab: that class is closed' using errcode = '55000';
  end if;
  if p_activity_ids is not null and (cardinality(p_activity_ids) = 0
       or exists (select 1 from unnest(p_activity_ids) x(id) where not exists (select 1 from public.activities a where a.id = x.id and a.course_id = v_from.id))) then
    raise exception 'mastery_lab: choose something to copy' using errcode = '22023';
  end if;
  if p_unit_ids is not null and (cardinality(p_unit_ids) = 0
       or exists (select 1 from unnest(p_unit_ids) x(id) where not exists (select 1 from public.units u where u.id = x.id and u.course_id = v_from.id))) then
    raise exception 'mastery_lab: choose at least one unit' using errcode = '22023';
  end if;
  -- Pressed twice: the first copy is the answer.
  select k.result || jsonb_build_object('copy_id', k.id) into v_result from public.class_copies k
   where k.course_id = v_to.id and k.from_id = v_from.id and k.whole = v_whole and k.undone_at is null and k.created_at > now() - interval '30 seconds'
     and (v_whole or ((k.result -> 'unit_ids') is not distinct from coalesce(to_jsonb(p_unit_ids), 'null'::jsonb)
                      and (k.result -> 'activity_ids') is not distinct from coalesce(to_jsonb(p_activity_ids), 'null'::jsonb))) limit 1;
  if v_result is not null then
    return v_result;
  end if;

  v_empty := not exists (select 1 from public.activities a where a.course_id = v_to.id) and not exists (select 1 from public.gradebook_categories g where g.course_id = v_to.id);
  v_zone := coalesce((select t.time_zone from public.term_dates t where t.school_year = v_to.school_year and t.course_id is null), 'America/Los_Angeles');
  -- Whole weeks, so a Monday stays a Monday.
  v_days := case when p_with_dates then round((private.class_starts_on(v_to.id) - private.class_starts_on(v_from.id)) / 7.0)::integer * 7 end;
  insert into public.class_copies (teacher_id, from_id, course_id, whole, with_dates, before)
  values (v_uid, v_from.id, v_to.id, v_whole, p_with_dates, case when v_whole and v_empty then private.course_choices(v_to) end)
  returning id into v_copy;

  -- Categories by name: every graded thing needs one. New ones in a class that already has some start at 0%.
  for r in select g.* from public.gradebook_categories g where g.course_id = v_from.id order by g.position loop
    select g.id into v_id from public.gradebook_categories g where g.course_id = v_to.id and lower(btrim(g.name)) = lower(btrim(r.name)) order by g.position limit 1;
    if v_id is not null then
      insert into public.class_copy_items (copy_id, kind, source_id, target_id, kept) values (v_copy, 'category', r.id, v_id, true);
    elsif v_whole or v_empty or exists (select 1 from public.activities a where a.category_id = r.id and (a.unit_id = any (p_unit_ids) or a.id = any (p_activity_ids))) then
      insert into public.gradebook_categories (teacher_id, course_id, name, weight, drop_lowest, position)
      values (v_uid, v_to.id, r.name, case when v_empty then r.weight else 0 end, case when v_empty then r.drop_lowest else 0 end,
              coalesce((select max(g.position) from public.gradebook_categories g where g.course_id = v_to.id), 0) + 1)
      returning id into v_id;
      insert into public.class_copy_items (copy_id, kind, source_id, target_id) values (v_copy, 'category', r.id, v_id);
    end if;
  end loop;

  if v_whole and v_empty then
    perform private.set_course_choices(v_to.id, private.course_choices(v_from));
    insert into public.course_defaults (course_id, teacher_id, kind, settings)
    select v_to.id, v_uid, d.kind,
           d.settings || case when d.settings ->> 'category_id' is not null
                              then jsonb_build_object('category_id', private.copied(v_copy, 'category', (d.settings ->> 'category_id')::uuid)) else '{}'::jsonb end
      from public.course_defaults d where d.course_id = v_from.id
    on conflict (course_id, kind) do nothing;
    insert into public.course_late_policy (course_id, teacher_id, missing_on, missing_percent, late_on, late_percent, late_interval, lowest_percent, applied_at, applied_by)
    select v_to.id, v_uid, l.missing_on, l.missing_percent, l.late_on, l.late_percent, l.late_interval, l.lowest_percent, now(), v_uid
      from public.course_late_policy l where l.course_id = v_from.id and l.applied_at is not null
    on conflict (course_id) do nothing;
  end if;
  if v_whole then
    insert into public.course_syllabi (course_id, teacher_id, body_html, body_text, visible, show_grading, show_late, show_units)
    select v_to.id, v_uid, y.body_html, y.body_text, false, y.show_grading, y.show_late, y.show_units
      from public.course_syllabi y where y.course_id = v_from.id
    on conflict (course_id) do nothing;
    for r in select x.id from public.rubrics x where x.course_id = v_from.id and x.archived_at is null order by x.created_at, x.id loop
      perform private.copy_rubric_in(v_copy, r.id, v_to.id);
    end loop;
  end if;

  -- Units first, then their skills, then their work, so a practice finds its skills where they belong.
  v_pos := coalesce((select max(u.position) from public.units u where u.course_id = v_to.id), 0);
  for r in select u.* from public.units u where u.course_id = v_from.id and (v_whole or u.id = any (p_unit_ids)) order by u.position loop
    v_pos := v_pos + 1;
    insert into public.units (course_id, teacher_id, title, position, hidden, overview_html, overview_text)
    values (v_to.id, v_uid, r.title, v_pos, true, r.overview_html, r.overview_text) returning id into v_unit;
    insert into public.class_copy_items (copy_id, kind, source_id, target_id) values (v_copy, 'unit', r.id, v_unit);
  end loop;
  -- One thing goes in the unit with the same name, or a new hidden one, so it's where the teacher will look.
  for r in select distinct u.id, u.title, u.position from public.activities a join public.units u on u.id = a.unit_id where a.id = any (p_activity_ids) order by u.position loop
    select u.id into v_unit from public.units u where u.course_id = v_to.id and lower(btrim(u.title)) = lower(btrim(r.title)) order by u.position limit 1;
    v_id := v_unit;
    if v_unit is null then
      v_pos := v_pos + 1;
      insert into public.units (course_id, teacher_id, title, position, hidden) values (v_to.id, v_uid, r.title, v_pos, true) returning id into v_unit;
    end if;
    insert into public.class_copy_items (copy_id, kind, source_id, target_id, kept) values (v_copy, 'unit', r.id, v_unit, v_id is not null);
  end loop;
  for r in
    select x.id, x.unit_id from (
      select lo.id, lo.unit_id, lo.position from public.learning_objectives lo where lo.course_id = v_from.id and lo.kind = 'skill' and lo.archived_at is null
      union all
      select h.objective_id, h.unit_id, h.position from public.course_shared_skills h join public.learning_objectives lo on lo.id = h.objective_id
       where h.course_id = v_from.id and lo.archived_at is null) x
      left join public.units u on u.id = x.unit_id
     where v_whole or x.unit_id = any (p_unit_ids)
     order by u.position nulls last, x.position, x.id
  loop
    perform private.copy_skill_in(v_copy, r.id, v_to.id, private.copied(v_copy, 'unit', r.unit_id));
  end loop;
  for r in
    select a.id, a.kind, a.unit_id from public.activities a left join public.units u on u.id = a.unit_id
     where a.course_id = v_from.id and (v_whole or a.unit_id = any (p_unit_ids) or a.id = any (p_activity_ids))
     order by u.position nulls last, a.position, a.id
  loop
    v_id := private.copy_activity(v_copy, r.id, v_to.id, private.copied(v_copy, 'unit', r.unit_id), v_days);
  end loop;
  -- On its own, a page or a note waits for the teacher to show it, even in a unit students see.
  if p_activity_ids is not null then
    update public.resources x set visible = false from public.class_copy_items i where i.copy_id = v_copy and i.kind = 'resource' and x.id = i.target_id and x.visible;
    update public.unit_notes x set visible = false from public.class_copy_items i where i.copy_id = v_copy and i.kind = 'note' and x.id = i.target_id and x.visible;
  end if;
  -- A question saved for a test last year was in practice by the end of it. If a skill can't do without, it stays in practice.
  delete from public.assessment_question_holds h
   using public.class_copy_items i, public.questions q
   where i.copy_id = v_copy and i.kind = 'question' and i.target_id = h.question_id and q.id = h.question_id
     and exists (select 1 from public.assessment_question_holds o where o.question_id = i.source_id and o.released_at is not null)
     and not private.objective_pool_ok(q.objective_id)
     and exists (select 1 from public.review_objectives ro where ro.objective_id = q.objective_id);
  -- "Put with" links between a resource and other work, when both came.
  insert into public.resource_links (resource_id, activity_id, teacher_id, position)
  select ri.target_id, ai.target_id, v_uid, l.position
    from public.resource_links l
    join public.class_copy_items ri on ri.copy_id = v_copy and ri.kind = 'resource' and ri.source_id = l.resource_id
    join public.class_copy_items ai on ai.copy_id = v_copy and ai.kind = 'activity' and ai.source_id = l.activity_id
  on conflict do nothing;

  for r in select i.source_id, i.target_id, a.kind from public.class_copy_items i join public.activities a on a.id = i.source_id
            where i.copy_id = v_copy and i.kind = 'activity' and a.kind in ('practice', 'test', 'video', 'handin', 'lab') loop
    if p_with_dates and private.copy_dates(r.source_id, r.target_id, v_days, v_zone) then
      v_dated := v_dated + 1;
    else
      v_undated := v_undated + 1;
    end if;
  end loop;

  if p_with_dates then
    for r in select d.* from public.course_dates d join public.class_copy_items i on i.copy_id = v_copy and i.kind = 'unit' and not i.kept and p_activity_ids is null and i.source_id = d.unit_id loop
      insert into public.course_dates (teacher_id, unit_id, title, note) values (v_uid, private.copied(v_copy, 'unit', r.unit_id), r.title, r.note) returning id into v_id;
      insert into public.class_copy_items (copy_id, kind, source_id, target_id) values (v_copy, 'date', r.id, v_id);
      insert into public.course_date_periods (date_id, class_id, on_date)
      select v_id, c.id, coalesce(
               (select p.on_date from public.course_date_periods p join public.classes k on k.id = p.class_id where p.date_id = r.id and lower(coalesce(k.section, '')) = lower(coalesce(c.section, '')) limit 1),
               (select min(p.on_date) from public.course_date_periods p where p.date_id = r.id)) + v_days
        from public.classes c where c.course_id = v_to.id and c.archived_at is null
         and exists (select 1 from public.course_date_periods p where p.date_id = r.id);
    end loop;
  end if;
  if v_whole then
    for r in select distinct p.id, p.title, p.body_html, p.shows_for, p.created_at from public.class_posts p
               join public.class_post_periods pp on pp.post_id = p.id join public.classes c on c.id = pp.class_id
              where c.course_id = v_from.id order by p.created_at, p.id loop
      insert into public.class_posts (teacher_id, title, body_html, shows_for) values (v_uid, r.title, r.body_html, r.shows_for) returning id into v_id;
      insert into public.class_copy_items (copy_id, kind, source_id, target_id) values (v_copy, 'post', r.id, v_id);
      insert into public.class_post_periods (post_id, class_id, teacher_id) select v_id, c.id, v_uid from public.classes c where c.course_id = v_to.id and c.archived_at is null;
    end loop;
  end if;
  perform private.renumber_skills(v_to.id, null);
  -- The files it shows, also those of the teacher the class was handed over from.
  insert into public.content_file_uses (file_id, item_kind, item_id, teacher_id)
  select u.file_id, u.item_kind, i.target_id, v_uid
    from public.class_copy_items i
    join public.content_file_uses u on u.item_id = i.source_id
     and u.item_kind = case i.kind when 'practice' then 'review' when 'test' then 'assessment' when 'handin' then 'hand_in' else i.kind end
   where i.copy_id = v_copy and not i.kept
  union
  select u.file_id, u.item_kind, y.id, v_uid
    from public.course_syllabi y
    join public.course_syllabi f on f.course_id = v_from.id and f.body_html = y.body_html
    join public.content_file_uses u on u.item_kind = 'syllabus' and u.item_id = f.id
   where v_whole and y.course_id = v_to.id
  on conflict do nothing;

  v_result := (select jsonb_build_object(
      'units', count(*) filter (where i.kind = 'unit' and not i.kept), 'items', count(*) filter (where i.kind = 'activity'),
      'questions', count(*) filter (where i.kind = 'question' and not i.kept), 'news', count(*) filter (where i.kind = 'post'),
      'dated', v_dated, 'undated', v_undated, 'unit_ids', to_jsonb(p_unit_ids), 'activity_ids', to_jsonb(p_activity_ids),
      'unit_id', (select u.target_id from public.class_copy_items u where u.copy_id = v_copy and u.kind = 'unit' and p_activity_ids is not null limit 1))
      from public.class_copy_items i where i.copy_id = v_copy);
  update public.class_copies k set result = v_result where k.id = v_copy;
  return v_result || jsonb_build_object('copy_id', v_copy);
end;
$$;

-- The classes that are a teacher's to copy: their own, and those they have every period of as main or co-teacher.
create function private.whole_course_ids(p_teacher_id uuid)
returns setof uuid
language sql
stable
set search_path = ''
as $$
  select co.id from public.courses co where co.teacher_id = p_teacher_id
  union
  select s.course_id from private.staff_periods(p_teacher_id) s where s.all_periods and s.role in ('main', 'co_teacher');
$$;

-- "Copy in a past class", "Only some units", and "Copy into…" on one thing: between classes that are both the teacher's.
create function public.copy_class(p_from_id uuid, p_course_id uuid, p_unit_ids uuid[] default null, p_with_dates boolean default true, p_activity_ids uuid[] default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  if (select count(*) from private.whole_course_ids(v_uid) x(id) where x.id in (p_from_id, p_course_id))
     <> (case when p_from_id = p_course_id then 1 else 2 end) then
    perform private.deny();
  end if;
  return private.copy_course(p_from_id, p_course_id, p_unit_ids, p_with_dates, p_activity_ids);
end;
$$;

-- Takes a copy back out. Whoever calls it checks who is asking.
create function private.undo_copy(p_copy_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  k     public.class_copies;
  ids   jsonb;
begin
  select * into k from public.class_copies x where x.id = p_copy_id and x.undone_at is null for update;
  if k.id is null then
    perform private.deny();
  end if;
  perform 1 from public.courses co where co.id = k.course_id for no key update;
  -- Anything a student has done, or a score a teacher has given, stays.
  if exists (select 1 from public.practice_attempts x join public.assignments a on a.id = x.assignment_id join public.class_copy_items i on i.copy_id = k.id and i.kind = 'practice' and i.target_id = a.review_id)
     or exists (select 1 from public.assessment_attempts x join public.assessment_assignments a on a.id = x.assignment_id join public.class_copy_items i on i.copy_id = k.id and i.kind = 'test' and i.target_id = a.assessment_id)
     or exists (select 1 from public.lab_attempts x join public.lab_assignments a on a.id = x.assignment_id join public.class_copy_items i on i.copy_id = k.id and i.kind = 'activity' and i.target_id = a.activity_id)
     or exists (select 1 from public.video_progress x join public.video_assignments a on a.id = x.assignment_id join public.class_copy_items i on i.copy_id = k.id and i.kind = 'video' and i.target_id = a.video_id)
     or exists (select 1 from public.hand_in_pages x join public.hand_in_assignments a on a.id = x.assignment_id join public.class_copy_items i on i.copy_id = k.id and i.kind = 'handin' and i.target_id = a.hand_in_id)
     or exists (select 1 from public.hand_in_versions x join public.hand_in_assignments a on a.id = x.assignment_id join public.class_copy_items i on i.copy_id = k.id and i.kind = 'handin' and i.target_id = a.hand_in_id)
     or exists (select 1 from public.score_changes x join public.class_copy_items i on i.copy_id = k.id and i.kind = 'activity' and i.target_id = x.activity_id)
     or exists (select 1 from public.grade_marks x join public.class_copy_items i on i.copy_id = k.id and i.kind = 'activity' and i.target_id = x.activity_id)
     or exists (select 1 from public.excused_work x join public.class_copy_items i on i.copy_id = k.id and i.kind = 'activity' and i.target_id = x.activity_id) then
    raise exception 'mastery_lab: students have started the copied work, so the copy can''t be undone' using errcode = '55000';
  end if;
  -- Work, skills or questions added to what was copied would go with it.
  if exists (select 1 from public.activities a join public.class_copy_items u on u.copy_id = k.id and u.kind = 'unit' and not u.kept and u.target_id = a.unit_id
              where not exists (select 1 from public.class_copy_items i where i.copy_id = k.id and i.kind = 'activity' and i.target_id = a.id))
     or exists (select 1 from public.learning_objectives lo join public.class_copy_items u on u.copy_id = k.id and u.kind = 'unit' and not u.kept and u.target_id = lo.unit_id
                 where not exists (select 1 from public.class_copy_items i where i.copy_id = k.id and i.kind = 'skill' and i.target_id = lo.id))
     or exists (select 1 from public.questions q join public.class_copy_items o on o.copy_id = k.id and o.kind in ('skill', 'test_skill') and not o.kept and o.target_id = q.objective_id
                 where not exists (select 1 from public.class_copy_items i where i.copy_id = k.id and i.kind = 'question' and i.target_id = q.id)) then
    raise exception 'mastery_lab: you''ve added things to the copied units; move or remove them first' using errcode = '55000';
  end if;
  select coalesce(jsonb_object_agg(x.kind, x.t), '{}'::jsonb) into ids
    from (select i.kind, jsonb_agg(i.target_id) as t from public.class_copy_items i where i.copy_id = k.id and not i.kept group by i.kind) x;
  perform set_config('mastery_lab.undo_copy', k.id::text, true);
  perform private.allow_test_writes();
  begin
    delete from public.class_posts x where ids -> 'post' ? x.id::text;
    delete from public.course_dates x where ids -> 'date' ? x.id::text;
    delete from public.assignment_objectives x using public.assignments a where a.id = x.assignment_id and ids -> 'practice' ? a.review_id::text;
    delete from public.assignments x where ids -> 'practice' ? x.review_id::text;
    delete from public.assessment_assignments x where ids -> 'test' ? x.assessment_id::text;
    delete from public.video_assignments x where ids -> 'video' ? x.video_id::text;
    delete from public.hand_in_assignments x where ids -> 'handin' ? x.hand_in_id::text;
    delete from public.lab_assignments x where ids -> 'activity' ? x.activity_id::text;
    delete from public.activities x where ids -> 'activity' ? x.id::text;
    delete from public.assessment_question_holds x where ids -> 'test' ? x.assessment_id::text;
    delete from public.assessment_items x where ids -> 'test' ? x.assessment_id::text;
    delete from public.assessments x where ids -> 'test' ? x.id::text;
    delete from public.review_objectives x where ids -> 'practice' ? x.review_id::text;
    delete from public.reviews x where ids -> 'practice' ? x.id::text;
    delete from public.videos x where ids -> 'video' ? x.id::text;
    delete from public.hand_ins x where ids -> 'handin' ? x.id::text;
    delete from public.resources x where ids -> 'resource' ? x.id::text;
    delete from public.unit_notes x where ids -> 'note' ? x.id::text;
    delete from public.question_answer_keys x where ids -> 'question' ? x.question_id::text;
    delete from public.question_choice_keys x where ids -> 'question' ? x.question_id::text;
    delete from public.question_choices x where ids -> 'question' ? x.question_id::text;
    delete from public.questions x where ids -> 'question' ? x.id::text;
    delete from public.question_passages x where ids -> 'skill' ? x.objective_id::text or ids -> 'test_skill' ? x.objective_id::text;
    delete from public.learning_objectives x where ids -> 'skill' ? x.id::text or ids -> 'test_skill' ? x.id::text;
    update public.courses co set current_unit_id = null where co.id = k.course_id and ids -> 'unit' ? co.current_unit_id::text;
    delete from public.units x where ids -> 'unit' ? x.id::text;
    delete from public.rubrics x where ids -> 'rubric' ? x.id::text;
    if k.before is not null then
      perform private.set_course_choices(k.course_id, k.before);
      delete from public.course_defaults d where d.course_id = k.course_id;
      delete from public.course_late_policy l where l.course_id = k.course_id and l.applied_at = k.created_at;
    end if;
    delete from public.gradebook_categories x where ids -> 'category' ? x.id::text
       and not exists (select 1 from public.activities a where a.category_id = x.id);
    if k.whole then
      delete from public.course_syllabi y using public.course_syllabi f
       where y.course_id = k.course_id and f.course_id = k.from_id and y.body_html = f.body_html and not y.visible;
    end if;
  exception when foreign_key_violation or object_not_in_prerequisite_state or restrict_violation then
    raise exception 'mastery_lab: something copied is being used, so the copy can''t be undone' using errcode = '55000';
  end;
  perform private.renumber_units(k.course_id);
  perform private.renumber_activities(k.course_id, null);
  perform private.renumber_skills(k.course_id, null);
  update public.class_copies x set undone_at = now() where x.id = k.id;
end;
$$;

create function public.undo_class_copy(p_copy_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  if not exists (select 1 from public.class_copies x where x.id = p_copy_id and x.course_id in (select private.whole_course_ids(v_uid))) then
    perform private.deny();
  end if;
  perform private.undo_copy(p_copy_id);
end;
$$;

-- The teacher's classes to copy from, newest year first, each with its units and how much is in them; and the class's last copy.
create function public.class_copy_choices(p_course_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  if not exists (select 1 from private.whole_course_ids(v_uid) x(id) where x.id = p_course_id) then
    perform private.deny();
  end if;
  return jsonb_build_object(
    'classes', (select coalesce(jsonb_agg(jsonb_build_object(
                         'id', co.id, 'name', co.name, 'school_year', co.school_year, 'color', co.color,
                         'periods', (select coalesce(jsonb_agg(coalesce(nullif(btrim(c.section), ''), c.name) order by c.section, c.id), '[]'::jsonb) from public.classes c where c.course_id = co.id),
                         'items', (select count(*) from public.activities a where a.course_id = co.id),
                         'units', (select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'title', u.title,
                                            'items', (select count(*) from public.activities a where a.unit_id = u.id)) order by u.position), '[]'::jsonb)
                                     from public.units u where u.course_id = co.id))
                         order by co.school_year desc, co.name, co.id), '[]'::jsonb)
                  from public.courses co
                 where co.id in (select private.whole_course_ids(v_uid)) and co.id <> p_course_id
                   and (exists (select 1 from public.activities a where a.course_id = co.id) or exists (select 1 from public.units u where u.course_id = co.id))),
    'last', (select jsonb_build_object('id', k.id, 'from', f.name, 'school_year', f.school_year, 'created_at', k.created_at, 'whole', k.whole, 'with_dates', k.with_dates, 'result', k.result)
               from public.class_copies k join public.courses f on f.id = k.from_id
              where k.course_id = p_course_id and k.undone_at is null order by k.created_at desc limit 1));
end;
$$;

-- What My Classes and Home say around the teacher's classes: each year's days, who makes classes (names only), which
-- classes have nothing in them yet, and what was copied into them.
create function public.my_class_years()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  return jsonb_build_object(
    'current', private.current_school_year(),
    'today', (now() at time zone coalesce((select t.time_zone from public.term_dates t where t.school_year = private.current_school_year() and t.course_id is null), 'America/Los_Angeles'))::date,
    'admins', (select coalesce(jsonb_agg(x.name order by x.name), '[]'::jsonb)
                 from (select distinct p.display_name as name from public.user_roles r join public.profiles p on p.id = r.user_id
                        where r.role = 'admin' and r.user_id <> v_uid order by 1 limit 3) x),
    'years', (select coalesce(jsonb_agg(jsonb_build_object('school_year', t.school_year, 'starts_on', t.starts_on, 's1_ends_on', t.s1_ends_on, 'ends_on', t.ends_on)
                                        order by t.school_year), '[]'::jsonb)
                from public.term_dates t where t.course_id is null
                 and exists (select 1 from public.courses co where co.school_year = t.school_year
                               and (co.teacher_id = v_uid or co.id in (select s.course_id from private.staff_periods(v_uid) s)))),
    'empty', (select coalesce(jsonb_agg(co.id), '[]'::jsonb) from public.courses co
               where co.id in (select private.whole_course_ids(v_uid)) and co.archived_at is null and co.closed_at is null
                 and not exists (select 1 from public.activities a where a.course_id = co.id)
                 and not exists (select 1 from public.units u where u.course_id = co.id)
                 and not exists (select 1 from public.learning_objectives lo where lo.course_id = co.id)),
    'copied', (select coalesce(jsonb_object_agg(k.course_id, jsonb_build_object('name', f.name, 'school_year', f.school_year)), '{}'::jsonb)
                 from (select distinct on (x.course_id) x.course_id, x.from_id from public.class_copies x
                        where x.course_id in (select private.whole_course_ids(v_uid)) and x.whole and x.undone_at is null order by x.course_id, x.created_at desc) k
                 join public.courses f on f.id = k.from_id));
end;
$$;

revoke all on function
  private.copied(uuid, text, uuid), private.class_starts_on(uuid), private.days_later(timestamptz, integer, text),
  private.copy_questions(uuid, uuid, uuid, uuid), private.copy_skill_in(uuid, uuid, uuid, uuid),
  private.copy_activity(uuid, uuid, uuid, uuid, integer), private.copy_rubric_in(uuid, uuid, uuid),
  private.copy_dates(uuid, uuid, integer, text), private.course_choices(public.courses), private.set_course_choices(uuid, jsonb),
  private.copy_course(uuid, uuid, uuid[], boolean, uuid[]), private.undo_copy(uuid), private.whole_course_ids(uuid),
  public.copy_class(uuid, uuid, uuid[], boolean, uuid[]), public.undo_class_copy(uuid), public.class_copy_choices(uuid), public.my_class_years()
  from public, anon, authenticated, service_role;
grant execute on function
  public.copy_class(uuid, uuid, uuid[], boolean, uuid[]), public.undo_class_copy(uuid), public.class_copy_choices(uuid), public.my_class_years()
  to authenticated;
