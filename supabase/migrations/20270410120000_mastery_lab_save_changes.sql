-- Save changes (docs/ux-principles.md §5; docs/review/save-changes.md).
--
-- Drafts, and assigned work that hasn't opened yet, save by themselves. Once
-- students can open the work, a teacher's edits wait on the page until they
-- press Save changes, and then reach students all at once:
--
--   1. unsaved_edits: the edits waiting on one teacher's page, kept so a closed
--      browser loses nothing. Nobody else can read them, and nothing here
--      changes the work itself.
--   2. save_open_work: every waiting edit, through the same checked functions
--      autosave uses, in one transaction: all of them or none.
--   3. open_work_version: a fingerprint of the work, so a change made in
--      another window is noticed before it's saved over.
--   4. create_held_question: a question written for an open assessment is made
--      without going on it yet (and stays out of practice meanwhile).
--   5. reading_version: how a page a student has open
--      learns that the teacher changed it.

-- ---------------------------------------------------------------------------
-- 1. The edits waiting on a page
-- ---------------------------------------------------------------------------

create table public.unsaved_edits (
  teacher_id  uuid not null references public.profiles (id) on delete cascade,
  kind        text not null check (kind in ('test', 'practice', 'handin', 'video', 'resource', 'syllabus')),
  -- The assessment, practice, hand-in, video or resource; for a syllabus, its class.
  item_id     uuid not null,
  -- What the page shows and sends: [{"key", "op", "value", "lines", ...}].
  edits       jsonb not null check (jsonb_typeof(edits) = 'array' and jsonb_array_length(edits) between 1 and 300
                                    and octet_length(edits::text) <= 4000000),
  -- open_work_version when the first of them was made.
  version     text not null check (char_length(version) <= 64),
  updated_at  timestamptz not null default now(),
  primary key (teacher_id, kind, item_id)
);
alter table public.unsaved_edits enable row level security;
create policy unsaved_edits_select on public.unsaved_edits
  for select to authenticated using (teacher_id = (select auth.uid()));
revoke all on table public.unsaved_edits from public, anon, authenticated, service_role;
grant select on table public.unsaved_edits to authenticated;

-- The work goes: so do the edits that were waiting for it.
create function private.tg_drop_unsaved_edits()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  delete from public.unsaved_edits u where u.kind = tg_argv[0] and u.item_id = old.id;
  return null;
end;
$$;
create trigger assessments_drop_unsaved_edits after delete on public.assessments
  for each row execute function private.tg_drop_unsaved_edits('test');
create trigger reviews_drop_unsaved_edits after delete on public.reviews
  for each row execute function private.tg_drop_unsaved_edits('practice');
create trigger hand_ins_drop_unsaved_edits after delete on public.hand_ins
  for each row execute function private.tg_drop_unsaved_edits('handin');
create trigger videos_drop_unsaved_edits after delete on public.videos
  for each row execute function private.tg_drop_unsaved_edits('video');
create trigger resources_drop_unsaved_edits after delete on public.resources
  for each row execute function private.tg_drop_unsaved_edits('resource');
create trigger courses_drop_unsaved_edits after delete on public.courses
  for each row execute function private.tg_drop_unsaved_edits('syllabus');

-- Refuses unless the work is this teacher's.
create function private.assert_own_work(p_kind text, p_item_id uuid, p_uid uuid)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if not coalesce(case p_kind
       when 'test' then exists (select 1 from public.assessments t where t.id = p_item_id and t.teacher_id = p_uid)
       when 'practice' then exists (select 1 from public.reviews r where r.id = p_item_id and r.teacher_id = p_uid)
       when 'handin' then exists (select 1 from public.hand_ins h where h.id = p_item_id and h.teacher_id = p_uid)
       when 'video' then exists (select 1 from public.videos v where v.id = p_item_id and v.teacher_id = p_uid)
       when 'resource' then exists (select 1 from public.resources r where r.id = p_item_id and r.teacher_id = p_uid)
       when 'syllabus' then exists (select 1 from public.courses c where c.id = p_item_id and c.teacher_id = p_uid)
     end, false) then
    perform private.deny();
  end if;
end;
$$;

-- Keeps a page's waiting edits (an empty list: there are none any more).
create function public.keep_unsaved_edits(p_kind text, p_item_id uuid, p_edits jsonb, p_version text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  perform private.assert_own_work(p_kind, p_item_id, v_uid);
  if p_edits is null or jsonb_typeof(p_edits) <> 'array' or jsonb_array_length(p_edits) > 300
     or octet_length(p_edits::text) > 4000000 or p_version is null or char_length(p_version) > 64 then
    raise exception 'mastery_lab: too many changes to keep' using errcode = '22023';
  end if;
  if jsonb_array_length(p_edits) = 0 then
    delete from public.unsaved_edits u where u.teacher_id = v_uid and u.kind = p_kind and u.item_id = p_item_id;
    -- Questions written for this assessment and then given up: they're
    -- ordinary questions of their skill again.
    if p_kind = 'test' then
      update public.assessment_question_holds h set waiting = false where h.assessment_id = p_item_id and h.waiting;
    end if;
    return;
  end if;
  insert into public.unsaved_edits (teacher_id, kind, item_id, edits, version)
  values (v_uid, p_kind, p_item_id, p_edits, p_version)
  on conflict (teacher_id, kind, item_id)
  do update set edits = excluded.edits, version = excluded.version, updated_at = now();
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. A fingerprint of the work (what its editor can change; not its dates,
--    whether it's shown, or a video's questions, which have their own buttons)
-- ---------------------------------------------------------------------------

create function private.open_work_version(p_kind text, p_item_id uuid)
returns text
language sql
stable
set search_path = ''
as $$
  select md5(concat_ws('|',
    case p_kind
      when 'test' then
        (select (to_jsonb(t) - 'updated_at' - 'archived_at' - 'status')::text from public.assessments t where t.id = p_item_id)
        || coalesce((select jsonb_agg(to_jsonb(i) - 'id' order by i.position)::text from public.assessment_items i where i.assessment_id = p_item_id), '')
        || coalesce((select c.code from public.assessment_access_codes c where c.assessment_id = p_item_id), '')
      when 'practice' then
        (select (to_jsonb(r) - 'updated_at' - 'archived_at' - 'status')::text from public.reviews r where r.id = p_item_id)
        || coalesce((select string_agg(o.objective_id::text, ',' order by o.position) from public.review_objectives o where o.review_id = p_item_id), '')
      when 'handin' then
        (select (to_jsonb(h) - 'updated_at' - 'archived_at')::text from public.hand_ins h where h.id = p_item_id)
      when 'video' then
        (select (to_jsonb(v) - 'updated_at' - 'archived_at' - 'duration_seconds')::text from public.videos v where v.id = p_item_id)
      when 'resource' then
        (select (to_jsonb(r) - 'updated_at' - 'visible')::text from public.resources r where r.id = p_item_id)
        || coalesce((select string_agg(l.activity_id::text, ',' order by l.position, l.activity_id) from public.resource_links l where l.resource_id = p_item_id), '')
      when 'syllabus' then
        (select (to_jsonb(s) - 'updated_at' - 'visible' - 'id')::text from public.course_syllabi s where s.course_id = p_item_id)
    end,
    (select concat_ws(',', a.category_id, a.points, a.counts_in, a.counts_part)
       from public.activities a
      where case p_kind when 'test' then a.assessment_id = p_item_id
                        when 'practice' then a.review_id = p_item_id
                        when 'handin' then a.hand_in_id = p_item_id
                        when 'video' then a.video_id = p_item_id
                        else false end)));
$$;

create function public.open_work_version(p_kind text, p_item_id uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  perform private.assert_own_work(p_kind, p_item_id, v_uid);
  return private.open_work_version(p_kind, p_item_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. A question written for an open assessment, not on it yet
-- ---------------------------------------------------------------------------

-- Written while the assessment was open, and not saved onto it yet.
alter table public.assessment_question_holds add column waiting boolean not null default false;

-- As before (migration 20261216120000), and also held while it waits.
create or replace function private.question_held(p_question_id uuid)
returns boolean
language plpgsql
stable
security definer
cost 5000
set search_path = ''
as $$
begin
  return exists (
    select 1
      from public.assessment_question_holds h
      join public.assessments t on t.id = h.assessment_id
     where h.question_id = p_question_id
       and h.released_at is null
       and t.archived_at is null
       and (h.waiting
            or exists (select 1 from public.assessment_items i
                        where i.assessment_id = t.id and i.question_id = p_question_id))
       and (not exists (select 1 from public.assessment_assignments aa
                         where aa.assessment_id = t.id and aa.archived_at is null)
            or exists (select 1 from public.assessment_assignments aa
                        where aa.assessment_id = t.id and aa.archived_at is null
                          and private.test_period_closes_for_all(aa.id) > now()))
  );
end;
$$;

-- Makes the question with the function for its type, then puts the assessment
-- back as it was, in one transaction: no student can be dealt it in between
-- (starting takes the same lock on the assessment).
create function public.create_held_question(p_assessment_id uuid, p_type text, p_args jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := private.require_role('teacher');
  v_test    public.assessments;
  v_id      uuid;
  v_obj     uuid := (p_args->>'p_objective_id')::uuid;
  v_choices text[];
begin
  v_test := private.lock_own_test(p_assessment_id, v_uid);
  if jsonb_typeof(p_args->'p_choices') = 'array' then
    v_choices := array(select c.v from jsonb_array_elements_text(p_args->'p_choices') with ordinality as c(v, n) order by c.n);
  end if;
  if p_type = 'choice' then
    v_id := public.create_test_question(v_test.id, v_obj, p_args->>'p_prompt', v_choices, (p_args->>'p_correct_index')::integer,
                                        p_args->>'p_explanation', (p_args->>'p_points')::numeric, (p_args->>'p_shuffle_choices')::boolean);
  elsif p_type = 'choices' then
    v_id := public.create_test_choices_question(v_test.id, v_obj, p_args->>'p_prompt', v_choices,
                                        array(select c.v::integer from jsonb_array_elements_text(p_args->'p_correct') as c(v)),
                                        p_args->>'p_explanation', (p_args->>'p_points')::numeric, (p_args->>'p_shuffle_choices')::boolean);
  elsif p_type = 'number' then
    v_id := public.create_test_number_question(v_test.id, v_obj, p_args->>'p_prompt', p_args->'p_number',
                                        p_args->>'p_explanation', (p_args->>'p_points')::numeric);
  elsif p_type = 'blanks' then
    v_id := public.create_test_blanks_question(v_test.id, v_obj, p_args->>'p_prompt', p_args->'p_blanks',
                                        p_args->>'p_explanation', (p_args->>'p_points')::numeric);
  else
    raise exception 'mastery_lab: unknown question type' using errcode = '22023';
  end if;
  delete from public.assessment_items i where i.assessment_id = v_test.id and i.question_id = v_id;
  update public.assessment_question_holds h set waiting = true where h.question_id = v_id;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Save changes
-- ---------------------------------------------------------------------------

-- The practice's skills, in every period that has it (what savePracticeSkills
-- does for a draft, in one transaction). Returns the periods that keep a
-- removed skill because students there have practiced it.
create function private.save_open_practice_skills(p_review_id uuid, p_objective_ids uuid[])
returns text[]
language plpgsql
set search_path = ''
as $$
declare
  v_period record;
  v_skill  uuid;
  v_add    uuid[];
  v_kept   text[] := '{}';
begin
  perform public.set_review_objectives(p_review_id, p_objective_ids);
  for v_period in
    select a.id, c.name || coalesce(' · ' || nullif(btrim(c.section), ''), '') as label
      from public.assignments a join public.classes c on c.id = a.class_id
     where a.review_id = p_review_id and a.archived_at is null
     order by a.id
  loop
    v_add := array(select x.id from unnest(p_objective_ids) with ordinality as x(id, n)
                    where not exists (select 1 from public.assignment_objectives ao
                                       where ao.assignment_id = v_period.id and ao.objective_id = x.id)
                    order by x.n);
    if cardinality(v_add) > 0 then
      perform public.add_assignment_objectives(v_period.id, v_add);
    end if;
    for v_skill in select ao.objective_id from public.assignment_objectives ao
                    where ao.assignment_id = v_period.id and ao.objective_id <> all (p_objective_ids)
    loop
      begin
        perform public.remove_assignment_objective(v_period.id, v_skill);
      exception when check_violation or object_not_in_prerequisite_state then
        v_kept := v_kept || v_period.label;
        exit;
      end;
    end loop;
  end loop;
  return v_kept;
end;
$$;

-- One waiting edit, through the function autosave uses for it.
create function private.save_open_edit(p_kind text, p_item_id uuid, p_activity_id uuid, p_op text, p_value jsonb)
returns text[]
language plpgsql
set search_path = ''
as $$
declare
  v_ids uuid[];
begin
  if p_op = 'settings' and p_kind = 'test' then
    perform public.save_assessment_settings(p_item_id, p_value);
  elsif p_op = 'settings' and p_kind = 'practice' then
    perform public.save_practice_settings(p_item_id, p_value);
  elsif p_op = 'settings' and p_kind = 'handin' then
    perform public.save_hand_in(p_item_id, p_value);
  elsif p_op = 'settings' and p_kind = 'video' then
    perform public.save_video_settings(p_item_id, p_value);
  elsif p_op = 'category' and p_activity_id is not null then
    perform public.set_item_category(p_activity_id, (p_value #>> '{}')::uuid);
  elsif p_op = 'points' and p_activity_id is not null then
    perform public.set_item_points(p_activity_id, (p_value #>> '{}')::numeric);
  elsif p_op = 'term' and p_activity_id is not null then
    perform public.set_item_term(p_activity_id, (p_value #>> '{}')::integer);
  elsif p_op = 'items' and p_kind = 'test' then
    perform public.set_test_items(p_item_id, p_value);
  elsif p_op = 'attempts' and p_kind = 'test' then
    perform public.set_test_attempts(p_item_id, (p_value->>'allowed')::integer, p_value->>'wait');
  elsif p_op = 'attempt_counts' and p_kind = 'test' then
    perform public.set_test_attempt_counts(p_item_id, p_value #>> '{}');
  elsif p_op = 'code' and p_kind = 'test' then
    perform public.set_assessment_access_code(p_item_id, p_value #>> '{}');
  elsif p_op = 'skills' and p_kind = 'practice' then
    v_ids := array(select x.v::uuid from jsonb_array_elements_text(p_value) with ordinality as x(v, n) order by x.n);
    return private.save_open_practice_skills(p_item_id, v_ids);
  elsif p_op = 'release' and p_kind = 'handin' then
    perform public.save_hand_in_results_release(p_item_id, p_value #>> '{}');
  elsif p_op = 'question_time' and p_kind = 'video' then
    if not exists (select 1 from public.video_questions q where q.id = (p_value->>'id')::uuid and q.video_id = p_item_id) then
      raise exception 'mastery_lab: that question isn''t in this video any more' using errcode = '22023';
    end if;
    perform public.move_video_question((p_value->>'id')::uuid, (p_value->>'at')::integer);
  elsif p_op = 'text' and p_kind = 'resource' then
    perform public.save_resource(p_item_id, p_value->>'title', p_value->>'html', p_value->>'text');
  elsif p_op = 'pinned' and p_kind = 'resource' then
    perform public.set_resource_pinned(p_item_id, (p_value #>> '{}')::boolean);
  elsif p_op = 'links' and p_kind = 'resource' then
    v_ids := array(select x.v::uuid from jsonb_array_elements_text(p_value) with ordinality as x(v, n) order by x.n);
    perform public.set_resource_links(p_item_id, v_ids);
  elsif p_op = 'text' and p_kind = 'syllabus' then
    perform public.save_syllabus(p_item_id, p_value->>'html', p_value->>'text');
  elsif p_op = 'options' and p_kind = 'syllabus' then
    perform public.set_syllabus_options(p_item_id, null, (p_value->>'show_grading')::boolean,
                                        (p_value->>'show_late')::boolean, (p_value->>'show_units')::boolean);
  else
    raise exception 'mastery_lab: that change can''t be saved here' using errcode = '22023';
  end if;
  return '{}';
end;
$$;

-- "Save changes": every edit or none. p_edits is [{"op", "value"}] in order. A
-- refused edit's place in the list comes back in the error's detail, so the
-- page can say which one. {"changed": true} (nothing saved) when the work has
-- changed since p_version, unless p_anyway.
create function public.save_open_work(p_kind text, p_item_id uuid, p_edits jsonb, p_version text, p_anyway boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('teacher');
  v_act  uuid;
  v_edit record;
  v_kept text[] := '{}';
  v_message text;
  v_code text;
begin
  perform private.assert_own_work(p_kind, p_item_id, v_uid);
  if p_edits is null or jsonb_typeof(p_edits) <> 'array' or jsonb_array_length(p_edits) not between 1 and 300 then
    raise exception 'mastery_lab: nothing to save' using errcode = '22023';
  end if;
  -- Two windows saving at once: one after the other.
  perform pg_advisory_xact_lock(hashtextextended('mastery_lab_save:' || p_item_id::text, 0));
  if not coalesce(p_anyway, false) and p_version is distinct from private.open_work_version(p_kind, p_item_id) then
    return jsonb_build_object('changed', true);
  end if;
  select a.id into v_act from public.activities a
   where case p_kind when 'test' then a.assessment_id = p_item_id
                     when 'practice' then a.review_id = p_item_id
                     when 'handin' then a.hand_in_id = p_item_id
                     when 'video' then a.video_id = p_item_id
                     else false end;
  for v_edit in select e.v->>'op' as op, e.v->'value' as value, e.n from jsonb_array_elements(p_edits) with ordinality as e(v, n) order by e.n loop
    begin
      v_kept := v_kept || private.save_open_edit(p_kind, p_item_id, v_act, v_edit.op, v_edit.value);
    exception when others then
      -- Waiting too long for a lock, a full disk: not this edit's doing.
      if sqlstate !~ '^(22|23|42501|55000|P0)' then
        raise;
      end if;
      get stacked diagnostics v_message = message_text, v_code = returned_sqlstate;
      raise exception '%', v_message using errcode = v_code, detail = 'edit ' || (v_edit.n - 1);
    end;
  end loop;
  if p_kind = 'test' then
    update public.assessment_question_holds h set waiting = false where h.assessment_id = p_item_id and h.waiting;
  end if;
  delete from public.unsaved_edits u where u.teacher_id = v_uid and u.kind = p_kind and u.item_id = p_item_id;
  return jsonb_build_object('version', private.open_work_version(p_kind, p_item_id),
                            'kept', to_jsonb(array(select distinct k from unnest(v_kept) as k order by k)));
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. A student's open page: has the teacher changed it?
-- ---------------------------------------------------------------------------

-- What a student reads of a hand-in, as a fingerprint; null when it isn't
-- theirs. Security invoker: row security decides, as on the page itself.
create function public.reading_version(p_kind text, p_id uuid)
returns text
language sql
stable
security invoker
set search_path = ''
as $$
  select case p_kind
    when 'resource' then (select md5(r.title || '|' || r.body_html) from public.resources r where r.id = p_id)
    when 'syllabus' then (select md5(s.body_html || '|' || s.show_grading || s.show_late || s.show_units)
                            from public.course_syllabi s where s.course_id = p_id)
    when 'handin' then (select md5(coalesce(h.instructions_html, '') || '|' || h.instructions || '|' || h.points || '|' || h.rubric)
                          from public.hand_ins h join public.hand_in_assignments a on a.hand_in_id = h.id where a.id = p_id)
  end;
$$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

revoke all on function private.tg_drop_unsaved_edits() from public, anon, authenticated, service_role;
revoke all on function private.assert_own_work(text, uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function private.open_work_version(text, uuid) from public, anon, authenticated, service_role;
revoke all on function private.save_open_practice_skills(uuid, uuid[]) from public, anon, authenticated, service_role;
revoke all on function private.save_open_edit(text, uuid, uuid, text, jsonb) from public, anon, authenticated, service_role;
revoke all on function public.keep_unsaved_edits(text, uuid, jsonb, text) from public, anon, authenticated, service_role;
revoke all on function public.open_work_version(text, uuid) from public, anon, authenticated, service_role;
revoke all on function public.create_held_question(uuid, text, jsonb) from public, anon, authenticated, service_role;
revoke all on function public.save_open_work(text, uuid, jsonb, text, boolean) from public, anon, authenticated, service_role;
revoke all on function public.reading_version(text, uuid) from public, anon, authenticated, service_role;
grant execute on function public.keep_unsaved_edits(text, uuid, jsonb, text) to authenticated;
grant execute on function public.open_work_version(text, uuid) to authenticated;
grant execute on function public.create_held_question(uuid, text, jsonb) to authenticated;
grant execute on function public.save_open_work(text, uuid, jsonb, text, boolean) to authenticated;
grant execute on function public.reading_version(text, uuid) to authenticated;
