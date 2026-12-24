-- Rubrics on work (docs/rubrics-design.md; Nic, 2026-12-24). Needs 20270701120000.
--
--   1. A hand-in's rubric: its own copy (public.hand_in_rubrics), whether it
--      sets the score, and what students see. Rubrics already on hand-ins are
--      copied in, with the same rows, points and settings.
--   2. Changing it once work is graded: scores given stay as they are, out of
--      what they were out of, or wait to be graded again.
--   3. Grading with it: points above a row's, a comment on a row, and
--      feedback without a score.
--   4. The gradebook, work to grade, and what students read.
--   5. Students scoring themselves.
--   6. Typed answers, and answers on paper or in a file.
--   7. What an observer reads, and putting a changed rubric on its work.
--
-- The app that's live now keeps working: its functions and what they give
-- stay, so the database can go first. Undo: put the earlier versions of the
-- replaced functions and views back, then drop what this makes.

-- ---------------------------------------------------------------------------
-- 1. A hand-in's rubric
-- ---------------------------------------------------------------------------

create table public.hand_in_rubrics (
  hand_in_id   uuid primary key references public.hand_ins (id) on delete cascade,
  teacher_id   uuid not null references public.profiles (id) on delete cascade,
  -- The class's rubric it's a copy of, while there is one.
  rubric_id    uuid references public.rubrics (id) on delete set null,
  -- As private.valid_rubric gives it.
  rubric       jsonb not null check (jsonb_typeof(rubric) = 'object' and octet_length(rubric::text) <= 400000),
  -- The rubric's total is the hand-in's score. Off: it's only feedback.
  sets_score   boolean not null default true,
  -- Students see it before they hand in.
  show_before  boolean not null default true,
  -- Students see the rubric's total, when it doesn't set the score.
  show_total   boolean not null default true,
  -- Students score themselves with it once they've handed in.
  self_score   boolean not null default false
);
create index hand_in_rubrics_teacher_idx on public.hand_in_rubrics (teacher_id);
create index hand_in_rubrics_rubric_idx on public.hand_in_rubrics (rubric_id) where rubric_id is not null;
alter table public.hand_in_rubrics enable row level security;
revoke all on public.hand_in_rubrics from public, anon, authenticated, service_role;
grant select on public.hand_in_rubrics to authenticated;
create policy hand_in_rubrics_select on public.hand_in_rubrics for select to authenticated using (teacher_id = (select auth.uid()));

-- hand_ins.rubric stays what students see before handing in; how it's shown is here.
alter table public.hand_ins add column rubric_look jsonb check (rubric_look is null or jsonb_typeof(rubric_look) = 'object');

insert into public.hand_in_rubrics (hand_in_id, teacher_id, rubric)
select h.id, h.teacher_id, private.valid_rubric(jsonb_build_object('name', left(btrim(h.title), 193) || ' rubric', 'rows', h.rubric))
  from public.hand_ins h where jsonb_array_length(h.rubric) > 0;

-- {"rubric", "rubric_id", "sets_score", "show_before", "show_total", "self_score"}; null takes it off.
create function private.hand_in_rubric_from(p_item public.hand_ins, p_use jsonb)
returns public.hand_in_rubrics
language plpgsql
stable
set search_path = ''
as $$
declare
  v public.hand_in_rubrics;
begin
  if p_use is null or jsonb_typeof(p_use) = 'null' then
    return null;
  end if;
  if jsonb_typeof(p_use) <> 'object' then
    raise exception 'mastery_lab: that rubric can''t be read' using errcode = '22023';
  end if;
  v.hand_in_id := p_item.id;
  v.teacher_id := p_item.teacher_id;
  v.rubric := private.valid_rubric(p_use -> 'rubric');
  if p_use ->> 'rubric_id' ~ '^[0-9a-f-]{36}$' then
    select r.id into v.rubric_id from public.rubrics r where r.id = (p_use ->> 'rubric_id')::uuid and r.teacher_id = p_item.teacher_id;
  end if;
  v.sets_score := v.rubric ->> 'scoring' = 'points' and coalesce(p_use -> 'sets_score' <> 'false'::jsonb, true);
  v.show_before := coalesce(p_use -> 'show_before' <> 'false'::jsonb, true);
  v.show_total := coalesce(p_use -> 'show_total' <> 'false'::jsonb, true);
  v.self_score := coalesce(p_use -> 'self_score' = 'true'::jsonb, false);
  return v;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Changing it once work is graded
-- ---------------------------------------------------------------------------

alter table public.hand_in_grades
  -- One comment per row ('' for none), or [].
  add column rubric_comments jsonb not null default '[]'::jsonb
    check (jsonb_typeof(rubric_comments) = 'array' and jsonb_array_length(rubric_comments) <= 20),
  -- Set when the rubric changed after this was graded: what the score is out
  -- of, and the rubric it was given with ({"rubric", "sets_score"}).
  add column out_of      numeric(6,2) check (out_of > 0),
  add column scored_with jsonb check (jsonb_typeof(scored_with) = 'object'),
  -- To grade again with the new rubric: what's filled in so far ({"points",
  -- "comments"}). The score above stands until every row is scored.
  add column regrade     jsonb check (jsonb_typeof(regrade) = 'object'),
  add constraint hand_in_grades_scored_with check ((out_of is null) = (scored_with is null) and (regrade is null or out_of is not null));

-- A row as far as scoring goes: its name and its points, not what's written about them.
create function private.rubric_row_key(p_row jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object('title', p_row ->> 'title', 'kind', p_row ->> 'kind', 'points', p_row -> 'points', 'levels',
           (select coalesce(jsonb_agg(jsonb_build_array(l.v -> 'min', l.v -> 'max') order by l.n), '[]'::jsonb)
              from jsonb_array_elements(p_row -> 'levels') with ordinality l(v, n)));
$$;

create function private.rubric_key(p_rubric jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_agg(private.rubric_row_key(r.v) order by r.n) from jsonb_array_elements(p_rubric -> 'rows') with ordinality r(v, n);
$$;

-- What was filled in for one rubric, lined up with another: rows that didn't
-- change keep theirs, wherever they moved to; the rest are p_blank.
create function private.map_rubric_rows(p_from jsonb, p_to jsonb, p_values jsonb, p_blank jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case when p_from is null or p_to is null or jsonb_array_length(coalesce(p_values, '[]'::jsonb)) = 0 then '[]'::jsonb
         else (select jsonb_agg(coalesce(f.val, p_blank) order by t.n)
                 from jsonb_array_elements(p_to -> 'rows') with ordinality t(v, n)
                 left join lateral (
                   select p_values -> (o.n::integer - 1) as val
                     from jsonb_array_elements(p_from -> 'rows') with ordinality o(v, n)
                    where private.rubric_row_key(o.v) = private.rubric_row_key(t.v)
                       -- Only its name changed.
                       or (o.n = t.n and private.rubric_row_key(o.v) - 'title' = private.rubric_row_key(t.v) - 'title'
                           and not exists (select 1 from jsonb_array_elements(p_to -> 'rows') x where x ->> 'title' = o.v ->> 'title'))
                    order by (o.n <> t.n), o.n
                    limit 1) f on true)
         end;
$$;

-- Students scoring themselves (part 5).
create table public.hand_in_self_scores (
  version_id     uuid primary key,
  assignment_id  uuid not null,
  class_id       uuid not null,
  teacher_id     uuid not null,
  student_id     uuid not null,
  -- One number or null per row.
  points         jsonb not null check (jsonb_typeof(points) = 'array' and jsonb_array_length(points) <= 20),
  sent_at        timestamptz not null default now(),
  constraint hand_in_self_scores_version_fk foreign key (version_id, student_id)
    references public.hand_in_versions (id, student_id) on delete restrict,
  constraint hand_in_self_scores_assignment_fk foreign key (assignment_id, class_id, teacher_id)
    references public.hand_in_assignments (id, class_id, teacher_id) on delete restrict
);
create index hand_in_self_scores_assignment_idx on public.hand_in_self_scores (assignment_id, student_id);
create index hand_in_self_scores_teacher_idx on public.hand_in_self_scores (teacher_id);
alter table public.hand_in_self_scores enable row level security;
revoke all on public.hand_in_self_scores from public, anon, authenticated, service_role;
grant select on public.hand_in_self_scores to authenticated;
create policy hand_in_self_scores_select on public.hand_in_self_scores
  for select to authenticated using (student_id = (select auth.uid()) or private.is_class_teacher(class_id));
create policy leave_out_test_student on public.hand_in_self_scores as restrictive for select to authenticated
  using (student_id is null or student_id <> all ((select private.left_out_students())::uuid[]));

-- Puts a rubric on a hand-in, or takes it off (p_use null). When the scoring
-- changed, scores already given keep the old rubric and what they were out of;
-- p_redo also puts them back in line to grade.
create function private.change_hand_in_rubric(p_hand_in_id uuid, p_was numeric, p_now numeric, p_use public.hand_in_rubrics, p_redo boolean)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_old public.hand_in_rubrics;
begin
  select * into v_old from public.hand_in_rubrics u where u.hand_in_id = p_hand_in_id for update;
  if p_use.hand_in_id is null then
    delete from public.hand_in_rubrics u where u.hand_in_id = p_hand_in_id;
  else
    insert into public.hand_in_rubrics as u (hand_in_id, teacher_id, rubric_id, rubric, sets_score, show_before, show_total, self_score)
    values (p_hand_in_id, p_use.teacher_id, p_use.rubric_id, p_use.rubric, p_use.sets_score, p_use.show_before, p_use.show_total, p_use.self_score)
    on conflict (hand_in_id) do update
       set rubric_id = excluded.rubric_id, rubric = excluded.rubric, sets_score = excluded.sets_score, show_before = excluded.show_before,
           show_total = excluded.show_total, self_score = excluded.self_score;
  end if;
  if p_was = p_now and coalesce(v_old.sets_score, false) = coalesce(p_use.sets_score, false)
     and private.rubric_key(v_old.rubric) is not distinct from private.rubric_key(p_use.rubric) then
    return;
  end if;

  update public.hand_in_self_scores s
     set points = private.map_rubric_rows(v_old.rubric, p_use.rubric, s.points, 'null'::jsonb)
   where s.assignment_id in (select ha.id from public.hand_in_assignments ha where ha.hand_in_id = p_hand_in_id);
  -- Started, not graded.
  update public.hand_in_grades g
     set rubric_points = private.map_rubric_rows(v_old.rubric, p_use.rubric, g.rubric_points, 'null'::jsonb),
         rubric_comments = private.map_rubric_rows(v_old.rubric, p_use.rubric, g.rubric_comments, '""'::jsonb)
   where g.graded_at is null and g.assignment_id in (select ha.id from public.hand_in_assignments ha where ha.hand_in_id = p_hand_in_id);
  -- Graded: the first rubric it was given with stays with it.
  update public.hand_in_grades g
     set out_of = coalesce(g.out_of, p_was),
         scored_with = coalesce(g.scored_with, jsonb_build_object('rubric', v_old.rubric, 'sets_score', coalesce(v_old.sets_score, false))),
         regrade = case when p_redo and g.regrade is not null then jsonb_build_object(
                          'points', private.map_rubric_rows(v_old.rubric, p_use.rubric, g.regrade -> 'points', 'null'::jsonb),
                          'comments', private.map_rubric_rows(v_old.rubric, p_use.rubric, g.regrade -> 'comments', '""'::jsonb))
                        when p_redo then private.regrade_from(g, case when g.scored_with is not null then nullif(g.scored_with -> 'rubric', 'null'::jsonb) else v_old.rubric end, p_use.rubric)
                   end
   where g.graded_at is not null and g.assignment_id in (select ha.id from public.hand_in_assignments ha where ha.hand_in_id = p_hand_in_id);
  -- Changed back to the rubric a score was given with: nothing set aside any more.
  update public.hand_in_grades g
     set out_of = null, scored_with = null, regrade = null
   where g.out_of = p_now and (g.scored_with -> 'sets_score')::boolean = coalesce(p_use.sets_score, false)
     and private.rubric_key(nullif(g.scored_with -> 'rubric', 'null'::jsonb)) is not distinct from private.rubric_key(p_use.rubric)
     and g.assignment_id in (select ha.id from public.hand_in_assignments ha where ha.hand_in_id = p_hand_in_id);
end;
$$;

create function private.regrade_from(p_grade public.hand_in_grades, p_from jsonb, p_to jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object('points', private.map_rubric_rows(p_from, p_to, p_grade.rubric_points, 'null'::jsonb),
                            'comments', private.map_rubric_rows(p_from, p_to, p_grade.rubric_comments, '""'::jsonb));
$$;

CREATE OR REPLACE FUNCTION public.save_hand_in(p_hand_in_id uuid, p_settings jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid  uuid := private.require_role('teacher');
  v_item public.hand_ins;
  v_key  text;
  v_val  jsonb;
  v_use  public.hand_in_rubrics;
  v_sets boolean := false;
  v_rich boolean := false;
  v_was  numeric;
  v_rows jsonb;
begin
  v_item := private.lock_own_hand_in(p_hand_in_id, v_uid);
  v_was := v_item.points;
  select * into v_use from public.hand_in_rubrics u where u.hand_in_id = v_item.id;
  if p_settings is null or jsonb_typeof(p_settings) <> 'object' then
    raise exception 'mastery_lab: invalid settings' using errcode = '22023';
  end if;
  for v_key, v_val in select * from jsonb_each(p_settings) loop
    case v_key
      when 'title' then
        if jsonb_typeof(v_val) <> 'string' or char_length(btrim(v_val #>> '{}')) not between 1 and 200 then
          raise exception 'mastery_lab: give the hand-in a title' using errcode = '22023';
        end if;
        v_item.title := btrim(v_val #>> '{}');
      when 'instructions' then
        if jsonb_typeof(v_val) <> 'string' or char_length(v_val #>> '{}') > 10000 then
          raise exception 'mastery_lab: instructions can be at most 10,000 characters' using errcode = '22023';
        end if;
        v_item.instructions := v_val #>> '{}';
      when 'instructions_html' then
        -- The one editor (Full); the old plain text is cleared once rich text is saved.
        if jsonb_typeof(v_val) not in ('string', 'null') or char_length(coalesce(v_val #>> '{}', '')) > 20000 then
          raise exception 'mastery_lab: instructions are too long (at most 20,000 characters with formatting)' using errcode = '22023';
        end if;
        v_item.instructions_html := nullif(v_val #>> '{}', '');
        v_item.instructions := '';
      when 'points' then
        if jsonb_typeof(v_val) <> 'number' or (v_val #>> '{}')::numeric <= 0 or (v_val #>> '{}')::numeric > 1000
           or (v_val #>> '{}')::numeric <> round((v_val #>> '{}')::numeric, 2) then
          raise exception 'mastery_lab: points must be more than 0 and at most 1000' using errcode = '22023';
        end if;
        v_item.points := (v_val #>> '{}')::numeric;
      when 'rubric' then
        -- Names and points alone, as before rubrics had levels.
        v_val := private.clean_rubric(v_val);
        v_rows := v_val;
        v_use := private.hand_in_rubric_from(v_item, case when jsonb_array_length(v_val) > 0 then jsonb_build_object('rubric',
                   jsonb_build_object('name', left(v_item.title, 193) || ' rubric', 'rows', v_val)) end);
        v_sets := true;
      when 'rubric_use' then
        v_use := private.hand_in_rubric_from(v_item, v_val);
        v_sets := true;
        v_rich := true;
      when 'photo_sharpness' then
        if jsonb_typeof(v_val) <> 'string' or (v_val #>> '{}') not in ('class', 'normal', 'relaxed', 'off') then
          raise exception 'mastery_lab: the sharpness check is Normal, Relaxed or Off' using errcode = '22023';
        end if;
        v_item.photo_sharpness := nullif(v_val #>> '{}', 'class');
      when 'file_types' then
        v_item.file_types := private.clean_file_types(v_val);
      else
        raise exception 'mastery_lab: unknown setting %', v_key using errcode = '22023';
    end case;
  end loop;
  if v_use.sets_score then
    v_item.points := private.rubric_total(v_use.rubric);
    if v_item.points <= 0 then
      raise exception 'mastery_lab: a rubric that sets the score needs a row with points' using errcode = '22023';
    end if;
  end if;
  if v_sets then
    -- What students see of it before they hand in.
    v_item.rubric := case when v_rows is not null and not v_rich then v_rows
                          when v_use.show_before then v_use.rubric -> 'rows' else '[]'::jsonb end;
    v_item.rubric_look := case when v_use.hand_in_id is not null then jsonb_build_object(
      'name', v_use.rubric ->> 'name', 'scoring', v_use.rubric ->> 'scoring', 'order', v_use.rubric ->> 'order',
      'sets_score', v_use.sets_score, 'show_total', v_use.show_total, 'self_score', v_use.self_score) end;
    perform private.change_hand_in_rubric(v_item.id, v_was, v_item.points, v_use, coalesce(p_settings -> 'rubric_use' ->> 'regrade', 'keep') = 'redo');
  end if;
  update public.hand_ins h
     set title = v_item.title, instructions = v_item.instructions, instructions_html = v_item.instructions_html, points = v_item.points,
         rubric = v_item.rubric, rubric_look = v_item.rubric_look, photo_sharpness = v_item.photo_sharpness, file_types = v_item.file_types, updated_at = now()
   where h.id = v_item.id;
  return jsonb_build_object('title', v_item.title, 'instructions', v_item.instructions, 'instructions_html', v_item.instructions_html, 'points', v_item.points,
                            'rubric', v_item.rubric, 'photo_sharpness', coalesce(v_item.photo_sharpness, 'class'),
                            'file_types', to_jsonb(v_item.file_types))
         || case when v_rich then jsonb_build_object('rubric_use', case when v_use.hand_in_id is not null then to_jsonb(v_use) end) else '{}'::jsonb end;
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
begin
  select * into v_item from public.hand_ins h where h.id = p_hand_in_id;
  if v_item.id is null or not exists (select 1 from public.courses co where co.id = p_course_id and co.teacher_id = v_item.teacher_id) then
    perform private.deny();
  end if;
  insert into public.hand_ins (teacher_id, title, instructions, instructions_html, points, rubric, rubric_look, photo_sharpness, file_types)
  values (v_item.teacher_id, left(coalesce(p_title, v_item.title), 200), v_item.instructions, v_item.instructions_html, v_item.points,
          v_item.rubric, v_item.rubric_look, v_item.photo_sharpness, v_item.file_types)
  returning id into v_id;
  insert into public.hand_in_rubrics (hand_in_id, teacher_id, rubric_id, rubric, sets_score, show_before, show_total, self_score)
  select v_id, u.teacher_id, (select r.id from public.rubrics r where r.id = u.rubric_id and r.course_id = p_course_id),
         u.rubric, u.sets_score, u.show_before, u.show_total, u.self_score
    from public.hand_in_rubrics u where u.hand_in_id = v_item.id;
  select count(*)::int into v_count from public.activities a
   where a.course_id = p_course_id and a.unit_id is not distinct from p_unit_id;
  if p_position is not null and p_position between 1 and v_count then
    update public.activities a set position = a.position + 1
     where a.course_id = p_course_id and a.unit_id is not distinct from p_unit_id and a.position >= p_position;
  end if;
  insert into public.activities (teacher_id, course_id, unit_id, position, kind, hand_in_id)
  values (v_item.teacher_id, p_course_id, p_unit_id,
          case when p_position is not null and p_position between 1 and v_count then p_position else v_count + 1 end,
          'handin', v_id);
  perform private.renumber_activities(p_course_id, p_unit_id);
  return v_id;
end;
$function$;

-- Two teachers' windows, or two tabs, notice a changed rubric too.
create or replace function private.open_work_version(p_kind text, p_item_id uuid)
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
        || coalesce((select to_jsonb(u)::text from public.hand_in_rubrics u where u.hand_in_id = p_item_id), '')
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

CREATE OR REPLACE FUNCTION public.reading_version(p_kind text, p_id uuid)
 RETURNS text
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select case p_kind
    when 'resource' then (select md5(r.title || '|' || r.body_html) from public.resources r where r.id = p_id)
    when 'syllabus' then (select md5(s.body_html || '|' || s.show_grading || s.show_late || s.show_units)
                            from public.course_syllabi s where s.course_id = p_id)
    when 'handin' then (select md5(coalesce(h.instructions_html, '') || '|' || h.instructions || '|' || h.points || '|' || h.rubric
                                 || case when h.file_types = '{photo,pdf}' then '' else '|' || array_to_string(h.file_types, ',') end
                                 || coalesce('|' || h.rubric_look::text, ''))
                          from public.hand_ins h join public.hand_in_assignments a on a.hand_in_id = h.id where a.id = p_id)
  end;
$function$;

create or replace view public.my_hand_ins with (security_invoker = true) as
 SELECT ha.id AS hand_in_assignment_id,
    ha.class_id,
    c.course_id,
    act.id AS activity_id,
    act.unit_id,
    act."position" AS activity_position,
    h.id AS hand_in_id,
    h.title,
    h.instructions,
    h.points,
    h.rubric,
    COALESCE(h.photo_sharpness, co.photo_sharpness) AS photo_sharpness,
    ha.opens_at,
    ha.due_at AS class_due_at,
    private.hand_in_due_at(ha.id, ce.student_id) AS effective_due_at,
    private.hand_in_close_at(ha.id, ce.student_id) AS close_at,
    lv.id AS version_id,
    lv.version,
    lv.handed_in_at,
    lv.late,
    lv.page_count,
    ( SELECT count(*)::integer AS count
           FROM hand_in_pages p
          WHERE p.assignment_id = ha.id AND p.student_id = ce.student_id AND p.version_id IS NULL) AS draft_pages,
        CASE
            WHEN lv.id IS NOT NULL THEN 'handed_in'::text
            WHEN (EXISTS ( SELECT 1
               FROM hand_in_pages p
              WHERE p.assignment_id = ha.id AND p.student_id = ce.student_id AND p.version_id IS NULL)) THEN 'draft'::text
            ELSE 'not_started'::text
        END AS status,
    h.instructions_html,
    (EXISTS ( SELECT 1
           FROM excused_work ew
          WHERE ew.activity_id = act.id AND ew.student_id = ce.student_id)) AS excused,
    h.file_types,
    h.rubric_look
   FROM hand_in_assignments ha
     JOIN classes c ON c.id = ha.class_id AND c.archived_at IS NULL
     JOIN courses co ON co.id = c.course_id
     JOIN class_enrollments ce ON ce.class_id = ha.class_id AND ce.student_id = (( SELECT auth.uid() AS uid)) AND ce.status = 'active'::enrollment_status
     JOIN hand_ins h ON h.id = ha.hand_in_id AND h.archived_at IS NULL
     JOIN activities act ON act.hand_in_id = h.id
     LEFT JOIN LATERAL ( SELECT v.id,
            v.assignment_id,
            v.class_id,
            v.teacher_id,
            v.student_id,
            v.version,
            v.handed_in_at,
            v.due_at,
            v.late,
            v.page_count,
            v.pdf_path,
            v.preview_path,
            v.stitch_status,
            v.stitch_tries,
            v.stitched_at,
            v.stitch_ms
           FROM hand_in_versions v
          WHERE v.assignment_id = ha.id AND v.student_id = ce.student_id
          ORDER BY v.version DESC
         LIMIT 1) lv ON true
  WHERE ha.archived_at IS NULL AND ha.opens_at <= now();

-- ---------------------------------------------------------------------------
-- 3. Grading with it
-- ---------------------------------------------------------------------------

-- Points for each row, checked: [] or one number or null per row; a row that is only a comment has none.
create function private.valid_row_points(p_rubric jsonb, p_points jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_rows integer := coalesce(jsonb_array_length(p_rubric -> 'rows'), 0);
  v_p    jsonb;
begin
  if p_points is null or jsonb_typeof(p_points) <> 'array' or jsonb_array_length(p_points) not in (0, v_rows) then
    raise exception 'mastery_lab: the rubric changed; reload the page' using errcode = '22023';
  end if;
  for v_i in 0 .. jsonb_array_length(p_points) - 1 loop
    v_p := p_points -> v_i;
    if jsonb_typeof(v_p) = 'null' then continue; end if;
    if jsonb_typeof(v_p) <> 'number' or (v_p #>> '{}')::numeric not between 0 and 1000
       or (v_p #>> '{}')::numeric <> round((v_p #>> '{}')::numeric, 2) or p_rubric #>> array['rows', v_i::text, 'kind'] = 'note' then
      raise exception 'mastery_lab: a rubric row is out of range' using errcode = '22023';
    end if;
  end loop;
  return p_points;
end;
$$;

create function private.valid_row_comments(p_rubric jsonb, p_comments jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_out jsonb;
begin
  if p_comments is null or p_comments = '[]'::jsonb then
    return '[]'::jsonb;
  end if;
  if jsonb_typeof(p_comments) <> 'array' or jsonb_array_length(p_comments) <> coalesce(jsonb_array_length(p_rubric -> 'rows'), 0) then
    raise exception 'mastery_lab: the rubric changed; reload the page' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_comments) c where jsonb_typeof(c) <> 'string' or char_length(c #>> '{}') > 2000) then
    raise exception 'mastery_lab: a row''s comment can have up to 2,000 characters' using errcode = '22023';
  end if;
  select jsonb_agg(btrim(c.v) order by c.n) into v_out from jsonb_array_elements_text(p_comments) with ordinality c(v, n);
  return case when exists (select 1 from jsonb_array_elements_text(v_out) c where c <> '') then v_out else '[]'::jsonb end;
end;
$$;

-- Every row to score has been: levels, and in a rubric with points, rows of points alone.
-- A rubric that is only comments is done once there's one.
create function private.rubric_done(p_rubric jsonb, p_points jsonb, p_comments jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(jsonb_array_length(p_points) > 0 and case when count(*) = 0
           then exists (select 1 from jsonb_array_elements_text(p_comments) c where c <> '')
           else bool_and(coalesce(jsonb_typeof(p_points -> (r.n::integer - 1)), 'null') <> 'null') end, false)
    from jsonb_array_elements(p_rubric -> 'rows') with ordinality r(v, n)
   where r.v ->> 'kind' = 'levels' or (r.v ->> 'kind' = 'points' and p_rubric ->> 'scoring' = 'points');
$$;

create function private.rubric_filled(p_points jsonb, p_comments jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select exists (select 1 from jsonb_array_elements(coalesce(p_points, '[]'::jsonb)) p where jsonb_typeof(p) = 'number')
      or exists (select 1 from jsonb_array_elements_text(coalesce(p_comments, '[]'::jsonb)) c where c <> '');
$$;

create function private.write_hand_in_grade(p_version public.hand_in_versions, p_points jsonb, p_comments jsonb, p_total numeric, p_note text)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_h      public.hand_ins;
  v_use    public.hand_in_rubrics;
  v_g      public.hand_in_grades;
  v_rubric jsonb;
  v_sets   boolean;
  v_of     numeric;
  v_note   text := coalesce(p_note, '');
  v_sum    numeric;
  v_done   boolean;
begin
  select h.* into v_h from public.hand_ins h join public.hand_in_assignments ha on ha.hand_in_id = h.id
   where ha.id = p_version.assignment_id for share of h;
  select * into v_use from public.hand_in_rubrics u where u.hand_in_id = v_h.id;
  select * into v_g from public.hand_in_grades g where g.version_id = p_version.id for update;
  if v_g.out_of is not null and v_g.regrade is null then
    v_rubric := nullif(v_g.scored_with -> 'rubric', 'null'::jsonb);
    v_sets := (v_g.scored_with -> 'sets_score')::boolean;
    v_of := v_g.out_of;
  else
    v_rubric := v_use.rubric;
    v_sets := coalesce(v_use.sets_score, false);
    v_of := v_h.points;
  end if;
  p_points := private.valid_row_points(v_rubric, p_points);
  p_comments := private.valid_row_comments(v_rubric, coalesce(p_comments,
                  case when v_g.regrade is not null then v_g.regrade -> 'comments' else v_g.rubric_comments end));
  -- Rows can go over, as extra; without rows, the score is at most the points.
  if v_sets then
    select sum((x #>> '{}')::numeric) into v_sum from jsonb_array_elements(p_points) x where jsonb_typeof(x) = 'number';
  end if;
  if p_total is not null and (p_total < 0 or p_total > greatest(v_of, coalesce(v_sum, 0))) then
    raise exception 'mastery_lab: the score must be between 0 and %', trim_scale(greatest(v_of, coalesce(v_sum, 0))) using errcode = '22023';
  end if;
  if char_length(v_note) > 5000 then
    raise exception 'mastery_lab: the note is too long (5000 characters at most)' using errcode = '22023';
  end if;
  v_done := p_total is not null or (v_rubric is not null and not v_sets and private.rubric_done(v_rubric, p_points, p_comments));
  if v_g.regrade is not null then
    v_done := v_done and (v_rubric is null or private.rubric_done(v_rubric, p_points, p_comments));
    if not v_done then
      -- The score given before stands until this one is finished.
      update public.hand_in_grades g set regrade = jsonb_build_object('points', p_points, 'comments', p_comments), note = v_note, updated_at = now()
       where g.version_id = p_version.id returning * into v_g;
      return jsonb_build_object('graded_at', v_g.graded_at, 'updated_at', v_g.updated_at, 'waiting', true);
    end if;
  end if;

  -- A kept score taken away again: what's left is for the rubric it has now.
  if v_g.out_of is not null and v_g.regrade is null and not v_done then
    p_points := private.map_rubric_rows(v_rubric, v_use.rubric, p_points, 'null'::jsonb);
    p_comments := private.map_rubric_rows(v_rubric, v_use.rubric, p_comments, '""'::jsonb);
  end if;

  insert into public.hand_in_grades as g (version_id, assignment_id, class_id, teacher_id, student_id,
                                          rubric_points, rubric_comments, total, note, graded_at, updated_at)
  values (p_version.id, p_version.assignment_id, p_version.class_id, p_version.teacher_id, p_version.student_id,
          p_points, p_comments, round(p_total, 2), v_note, case when v_done then now() end, now())
  on conflict (version_id) do update
     set rubric_points = excluded.rubric_points,
         rubric_comments = excluded.rubric_comments,
         total = excluded.total,
         note = excluded.note,
         graded_at = case when not v_done then null when g.regrade is not null then now() else coalesce(g.graded_at, now()) end,
         -- Graded again, or no score left to keep: the rubric is the one it has now.
         out_of = case when v_done and g.regrade is null then g.out_of end,
         scored_with = case when v_done and g.regrade is null then g.scored_with end,
         regrade = null,
         updated_at = now()
  returning * into v_g;
  return jsonb_build_object('graded_at', v_g.graded_at, 'updated_at', v_g.updated_at);
end;
$$;

-- As the live app asks for it: no row above its points, and row comments left alone.
create or replace function public.save_hand_in_grade(p_version_id uuid, p_rubric_points jsonb, p_total numeric, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v     public.hand_in_versions := private.hand_in_version_for_grading(p_version_id);
  v_use jsonb;
begin
  select private.graded_with(g, ha.hand_in_id) into v_use
    from public.hand_in_assignments ha left join public.hand_in_grades g on g.version_id = v.id where ha.id = v.assignment_id;
  if jsonb_typeof(p_rubric_points) = 'array' and exists (
       select 1 from jsonb_array_elements(p_rubric_points) with ordinality p(v, n)
        where jsonb_typeof(p.v) = 'number' and (p.v #>> '{}')::numeric > (v_use #>> array['rubric', 'rows', (p.n - 1)::text, 'points'])::numeric) then
    raise exception 'mastery_lab: a rubric row is out of range' using errcode = '22023';
  end if;
  return private.write_hand_in_grade(v, p_rubric_points, null, p_total, p_note);
end;
$$;

-- Points and a comment for each row, the score, and the note. While a new
-- rubric waits, the answer has "waiting": the earlier score still stands.
create function public.grade_hand_in(p_version_id uuid, p_rubric_points jsonb, p_row_comments jsonb, p_total numeric, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  return private.write_hand_in_grade(private.hand_in_version_for_grading(p_version_id), p_rubric_points, coalesce(p_row_comments, '[]'::jsonb), p_total, p_note);
end;
$$;

-- One student whose score was kept: grade them with the new rubric after all, or go back to keeping it.
create function public.regrade_hand_in(p_version_id uuid, p_again boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v     public.hand_in_versions := private.hand_in_version_for_grading(p_version_id);
  v_new jsonb;
begin
  select u.rubric into v_new from public.hand_in_rubrics u join public.hand_in_assignments ha on ha.hand_in_id = u.hand_in_id
   where ha.id = v.assignment_id;
  update public.hand_in_grades g
     set regrade = case when p_again then private.regrade_from(g, nullif(g.scored_with -> 'rubric', 'null'::jsonb), v_new) end
   where g.version_id = v.id and g.out_of is not null;
end;
$$;

-- The rubric a score was given with, or the hand-in's now: {"rubric", "sets_score", "show_total"}; null without one.
create function private.graded_with(p_grade public.hand_in_grades, p_hand_in_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select case when p_grade.out_of is null then
                (select jsonb_build_object('rubric', u.rubric, 'sets_score', u.sets_score, 'show_total', u.show_total)
                   from public.hand_in_rubrics u where u.hand_in_id = p_hand_in_id)
              when p_grade.scored_with -> 'rubric' <> 'null'::jsonb then
                p_grade.scored_with || jsonb_build_object('show_total',
                  coalesce((select u.show_total from public.hand_in_rubrics u where u.hand_in_id = p_hand_in_id), true)) end;
$$;

-- ---------------------------------------------------------------------------
-- 4. The gradebook, work to grade, and what students read
-- ---------------------------------------------------------------------------

-- Graded counts, with or without a score: a rubric that is only feedback has none.
create or replace function private.hand_in_released(p_version_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce((
    select (g.total is not null or g.graded_at is not null)
           and ha.results_hidden_at is null
           and (ha.results_released_at is not null
                or case private.hand_in_release_of(ha.hand_in_id)
                     when 'on_grade' then true
                     when 'after_close' then now() >= coalesce(private.hand_in_close_at(ha.id, v.student_id),
                                                                 private.hand_in_due_at(ha.id, v.student_id),
                                                                 '-infinity'::timestamptz)
                     else false end)
      from public.hand_in_versions v
      join public.hand_in_assignments ha on ha.id = v.assignment_id
      join public.hand_in_grades g on g.version_id = v.id
     where v.id = p_version_id), false);
$$;

-- As in 20270221120000, with what a kept score is out of, and work to grade again.
create or replace view public.hand_in_gradebook_cells
with (security_invoker = true) as
with cells as (
  select ha.id as hand_in_assignment_id,
         ha.teacher_id,
         c.course_id,
         ha.class_id,
         act.id as activity_id,
         ha.hand_in_id,
         act.unit_id,
         act.position as activity_position,
         h.points,
         ha.opens_at,
         ha.due_at as class_due_at,
         private.hand_in_due_at(ha.id, ce.student_id) as effective_due_at,
         (ha.archived_at is null and h.archived_at is null and c.archived_at is null) as live,
         ce.student_id,
         ce.status as enrollment_status,
         private.late_policy(c.course_id) as policy,
         ew.student_id is not null as is_excused
    from public.hand_in_assignments ha
    join public.classes c on c.id = ha.class_id
    join public.courses co on co.id = c.course_id
    join public.hand_ins h on h.id = ha.hand_in_id
    join public.activities act on act.hand_in_id = h.id
    join public.class_enrollments ce on ce.class_id = ha.class_id
    left join public.excused_work ew on ew.activity_id = act.id and ew.student_id = ce.student_id
   where co.school_year = private.current_school_year() and ha.teacher_id = (select auth.uid())
), versions as (
  select cells.*,
         lv.id as version_id, lv.version, lv.handed_in_at, lv.late as latest_late,
         gv.id as graded_version_id, gv.version as graded_version, gv.handed_in_at as graded_handed_in_at,
         gv.late as graded_late, gv.due_at as graded_due_at, gv.total,
         -- What the score is out of: the points now, unless the rubric changed after it was given.
         coalesce(gv.out_of, cells.points) as score_points, lg.total is not null or lg.graded_at is not null as latest_graded, lg.regrade is not null as grade_again,
         cells.effective_due_at is not null and now() > cells.effective_due_at as past_due
    from cells
    left join lateral (
      select v.* from public.hand_in_versions v
       where v.assignment_id = cells.hand_in_assignment_id and v.student_id = cells.student_id
       order by v.version desc limit 1) lv on true
    left join lateral (
      select v.id, v.version, v.handed_in_at, v.late, v.due_at, g.total, g.out_of from public.hand_in_versions v
        join public.hand_in_grades g on g.version_id = v.id and g.total is not null
       where v.assignment_id = cells.hand_in_assignment_id and v.student_id = cells.student_id
       order by v.version desc limit 1) gv on true
    left join public.hand_in_grades lg on lg.version_id = lv.id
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
  select versions.*,
         case when graded_version_id is not null then round(total * 100 / score_points, 2) end as score_pct,
         case when policy is not null and graded_late
              then private.late_waived('handin', hand_in_assignment_id, student_id) else false end as waived
    from versions
), adjusted as (
  select pct.*,
         case when graded_late and policy is not null
              then private.late_score(policy, score_pct,
                     case when waived then 0 else private.late_points(policy, graded_due_at, graded_handed_in_at) end)
              else score_pct end as late_adj
    from pct
)
select hand_in_assignment_id,
       teacher_id,
       course_id,
       class_id,
       activity_id,
       hand_in_id,
       unit_id,
       activity_position,
       true as graded,
       opens_at,
       class_due_at,
       effective_due_at,
       live,
       student_id,
       enrollment_status,
       version_id,
       version,
       handed_in_at,
       graded_version_id,
       graded_version,
       total as points_earned,
       score_points as points_possible,
       score_pct,
       past_due,
       not is_excused and version_id is not null and (latest_graded is not true or grade_again) as to_grade,
       case
         when is_excused then 'excused'
         when graded_version_id is not null then case when graded_late then 'late' else 'graded' end
         when version_id is not null then case when latest_late then 'late_score_pending' else 'score_pending' end
         when past_due then 'missing'
         else 'not_started'
       end as status,
       case
         when is_excused then null
         when graded_version_id is not null then late_adj
         when version_id is null and past_due then private.missing_grade(policy)
       end as grade_pct,
       case when not is_excused and policy is null and graded_late then score_pct end as late_pct,
       not is_excused and coalesce(graded_late, false) as late,
       case when not is_excused and graded_version_id is not null and policy is not null then score_pct - late_adj else 0 end as late_deduction,
       waived as late_waived,
       is_excused as excused,
       policy is not null as policy_on,
       case
         when is_excused then 'none'
         when graded_version_id is not null then case when graded_late then 'late' else 'none' end
         when version_id is null and past_due then 'missing'
         else 'none'
       end as late_policy_status,
       false as locked
  from adjusted;

create or replace function public.work_to_grade()
returns table (
  course_id    uuid,
  class_id     uuid,
  period       text,
  course_name  text,
  hand_in_id   uuid,
  assessment_id uuid,
  activity_id  uuid,
  title        text,
  waiting      int,
  late         int,
  again        int,
  oldest_at    timestamptz,
  -- When each one waiting was handed in, newest first: News counts the new ones,
  -- and a dismissed row comes back when there's a newer one.
  handed_in_at timestamptz[]
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  return query
    select co.id, c.id, coalesce(nullif(btrim(c.section), ''), c.name), co.name, h.id, null::uuid, act.id, h.title,
           count(*)::int,
           (count(*) filter (where v.late))::int,
           -- Graded before, then handed in again.
           (count(*) filter (where exists (
              select 1 from public.hand_in_versions o
                join public.hand_in_grades g on g.version_id = o.id and (g.total is not null or g.graded_at is not null)
               where o.assignment_id = v.assignment_id and o.student_id = v.student_id and o.version < v.version)))::int,
           min(v.handed_in_at),
           array_agg(v.handed_in_at order by v.handed_in_at desc)
      from public.hand_in_assignments ha
      join public.classes c on c.id = ha.class_id and c.archived_at is null
      join public.courses co on co.id = c.course_id and co.archived_at is null
                            and co.school_year = private.current_school_year()
      join public.hand_ins h on h.id = ha.hand_in_id and h.archived_at is null
      join public.activities act on act.hand_in_id = h.id
      join public.hand_in_versions v on v.assignment_id = ha.id
      join public.class_enrollments e on e.class_id = ha.class_id and e.student_id = v.student_id and e.status = 'active'
     where ha.teacher_id = v_uid
       and ha.archived_at is null
       -- The newest version, not graded yet, or to grade again with a new rubric.
       and not exists (select 1 from public.hand_in_versions n
                        where n.assignment_id = v.assignment_id and n.student_id = v.student_id and n.version > v.version)
       and not exists (select 1 from public.hand_in_grades g where g.version_id = v.id and (g.total is not null or g.graded_at is not null) and g.regrade is null)
       and not exists (select 1 from public.excused_work ew where ew.activity_id = act.id and ew.student_id = v.student_id)
       and not exists (select 1 from public.test_students ts where ts.student_id = v.student_id)
       -- In the period while the work was open, as in hand_in_gradebook_cells (the grader lists the same students).
       and exists (
         select 1 from public.class_enrollment_events ev
          where ev.class_id = ha.class_id and ev.student_id = v.student_id
            and ev.event in ('joined', 'restored')
            and ev.occurred_at <= coalesce(private.hand_in_due_at(ha.id, v.student_id), 'infinity'::timestamptz)
            and coalesce((select rm.occurred_at from public.class_enrollment_events rm
                           where rm.class_id = ev.class_id and rm.student_id = ev.student_id
                             and rm.event = 'removed' and rm.id > ev.id
                           order by rm.id limit 1), 'infinity'::timestamptz) >= ha.opens_at)
     group by co.id, c.id, h.id, act.id
    union all
    select co.id, c.id, coalesce(nullif(btrim(c.section), ''), c.name), co.name, null::uuid, t.id, act.id, t.title,
           count(distinct at.student_id)::int, 0, 0, min(at.submitted_at),
           array_agg(at.submitted_at order by at.submitted_at desc)
      from public.assessment_attempt_scores sc
      join public.assessment_attempts at on at.id = sc.attempt_id and at.teacher_id = v_uid
      join public.assessment_assignments aa on aa.id = at.assignment_id and aa.archived_at is null
      join public.assessments t on t.id = aa.assessment_id and t.archived_at is null
      join public.activities act on act.assessment_id = t.id
      join public.classes c on c.id = aa.class_id and c.archived_at is null
      join public.courses co on co.id = c.course_id and co.archived_at is null
                            and co.school_year = private.current_school_year()
      join public.class_enrollments e on e.class_id = aa.class_id and e.student_id = at.student_id and e.status = 'active'
     where sc.to_grade > 0
       and private.attempt_to_grade(at.id)
       and not exists (select 1 from public.excused_work ew where ew.activity_id = act.id and ew.student_id = at.student_id)
       and not exists (select 1 from public.test_students ts where ts.student_id = at.student_id)
     group by co.id, c.id, t.id, act.id
     order by 12, 2, 5, 6;
end;
$$;

-- As before (20270620120000), and work scored for feedback only: test_kind says 'feedback'.
create or replace function public.my_scores()
returns table (kind text, assignment_id uuid, title text, test_kind text, course_id uuid, course_name text, teacher text, at timestamptz, has_note boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
begin
  return query
  select x.kind, x.id, x.title, x.test_kind, x.course_id, x.course_name, x.teacher, x.at, x.has_note
    from (
      -- Quizzes and tests, exactly as my_new_results finds them.
      select 'test'::text as kind, aa.id, t.title, t.kind::text as test_kind, co.id as course_id, co.name as course_name, tp.display_name as teacher,
             greatest(at.submitted_at,
                      (select max(g.graded_at) from public.assessment_answer_grades g where g.attempt_id = at.id), least(
               aa.results_released_at,
               case when aa.results_release = 'on_submit' then at.submitted_at end,
               case when aa.results_release = 'after_close'
                    then greatest(private.test_results_close(aa.id), private.test_student_results_close(aa.id, v_uid)) end)) as at,
             exists (select 1 from public.assessment_answer_grades g where g.attempt_id = at.id and btrim(coalesce(g.comment, '')) <> '') as has_note
        from public.class_enrollments ce
        join public.classes c on c.id = ce.class_id and c.archived_at is null
        join public.courses co on co.id = c.course_id
        join public.profiles tp on tp.id = c.teacher_id
        join public.assessment_assignments aa on aa.class_id = c.id and aa.archived_at is null
        join public.assessments t on t.id = aa.assessment_id and t.archived_at is null and t.status = 'published'
        cross join lateral (select private.test_counted_attempt(aa.id, v_uid) as id) cnt
        join public.assessment_attempts at on at.id = cnt.id
       where ce.student_id = v_uid and ce.status = 'active' and private.results_released(cnt.id)
      union all
      select 'handin', ha.id, h.title, case when g.total is null then 'feedback' end, co.id, co.name, tp.display_name,
             greatest(g.graded_at, ha.results_released_at,
                      case when private.hand_in_release_of(ha.hand_in_id) = 'after_close' and ha.results_released_at is null
                           then coalesce(private.hand_in_close_at(ha.id, v_uid), private.hand_in_due_at(ha.id, v_uid)) end),
             g.total is not null and (btrim(coalesce(g.note, '')) <> '' or exists (select 1 from jsonb_array_elements_text(g.rubric_comments) t where t.value <> '')
                                      or exists (select 1 from public.hand_in_marks m where m.version_id = v.id))
        from public.class_enrollments ce
        join public.classes c on c.id = ce.class_id and c.archived_at is null
        join public.courses co on co.id = c.course_id
        join public.profiles tp on tp.id = c.teacher_id
        join public.hand_in_assignments ha on ha.class_id = c.id and ha.archived_at is null
        join public.hand_ins h on h.id = ha.hand_in_id and h.archived_at is null
        join public.hand_in_versions v on v.assignment_id = ha.id and v.student_id = v_uid
        join public.hand_in_grades g on g.version_id = v.id and (g.total is not null or g.graded_at is not null)
       where ce.student_id = v_uid and ce.status = 'active' and private.hand_in_released(v.id)
         and not exists (select 1 from public.hand_in_versions n where n.assignment_id = v.assignment_id and n.student_id = v_uid and n.version > v.version
                            and private.hand_in_released(n.id))
    ) x
   where x.at > now() - interval '14 days' and x.at <= now()
   order by x.at desc, x.id
   limit 50;
end;
$$;

-- As in 20270520120000, but feedback without a score isn't left to grade.
create or replace function private.term_left(p_course_id uuid, p_terms public.term_dates, p_term integer)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with items as (
    select it.item_id, it.activity_id, e.student_id
      from private.item_terms(p_course_id, p_terms) it
      join public.classes c on c.id = it.class_id and c.archived_at is null
      join public.class_enrollments e on e.class_id = it.class_id and e.status = 'active'
       and not private.is_test_student(e.student_id)
     where p_term in (it.term, it.part)
       and not exists (select 1 from public.excused_work ew where ew.activity_id = it.activity_id and ew.student_id = e.student_id)
  ), hand_ins as (
    select distinct on (v.assignment_id, v.student_id) v.id, g.total, g.graded_at, g.regrade
      from items i
      join public.hand_in_assignments ha on ha.id = i.item_id and ha.archived_at is null
      join public.hand_ins h on h.id = ha.hand_in_id and h.archived_at is null
      join public.hand_in_versions v on v.assignment_id = ha.id and v.student_id = i.student_id
      left join public.hand_in_grades g on g.version_id = v.id
     order by v.assignment_id, v.student_id, v.version desc
  ), tests as (
    select distinct on (at.assignment_id, at.student_id) at.id
      from items i
      join public.assessment_assignments aa on aa.id = i.item_id and aa.archived_at is null
      join public.assessment_attempts at on at.assignment_id = aa.id and at.student_id = i.student_id
       and at.status <> 'in_progress' and not at.practice
     order by at.assignment_id, at.student_id, at.attempt_number desc
  )
  select jsonb_build_object(
    'to_grade', (select count(*) from hand_ins h where (h.total is null and h.graded_at is null) or h.regrade is not null)
              + (select count(*) from tests t where private.attempt_to_grade(t.id)),
    'unshared', (select count(*) from hand_ins h where h.total is not null and not private.hand_in_released(h.id))
              + (select count(*) from tests t where not private.results_released(t.id) and not private.attempt_to_grade(t.id)));
$$;

create or replace function public.my_hand_in_feedback(p_assignment_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
begin
  return coalesce((
    select jsonb_agg(
             case when private.hand_in_released(v.id) then jsonb_build_object(
               'version_id', v.id,
               'version', v.version,
               'released', true,
               'total', g.total,
               'points', coalesce(g.out_of, h.points),
               'rubric', (select coalesce(jsonb_agg(jsonb_build_object('title', r.rubric_row ->> 'title',
                                                                       'points', (r.rubric_row ->> 'points')::numeric,
                                                                       'earned', g.rubric_points -> (r.n::integer - 1))
                                                    order by r.n), '[]'::jsonb)
                            from jsonb_array_elements(case when w.used is null then '[]'::jsonb else w.used #> '{rubric,rows}' end) with ordinality r(rubric_row, n)
                           where r.rubric_row ->> 'kind' is distinct from 'note'),
               -- The rubric it was graded with, row by row.
               'detail', w.used || jsonb_build_object('earned', g.rubric_points, 'comments', g.rubric_comments),
               'note', g.note,
               'graded_at', g.graded_at,
               'marks', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'page', m.page, 'kind', m.kind,
                                                                      'color', m.color, 'shape', m.shape,
                                                                      'body', m.body, 'number', m.number)
                                                   order by m.page, m.created_at), '[]'::jsonb)
                           from public.hand_in_marks m where m.version_id = v.id))
             else jsonb_build_object('version_id', v.id, 'version', v.version, 'released', false) end
             order by v.version desc)
      from public.hand_in_versions v
      join public.hand_in_assignments ha on ha.id = v.assignment_id
      join public.hand_ins h on h.id = ha.hand_in_id
      left join public.hand_in_grades g on g.version_id = v.id
      cross join lateral (select private.graded_with(g, h.id) as used) w
     where v.assignment_id = p_assignment_id and v.student_id = v_uid), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Students scoring themselves
-- ---------------------------------------------------------------------------

-- The student's newest version, when it can be scored: null when the hand-in
-- doesn't ask for it, nothing is handed in, or the score is out and they sent none.
create function public.my_hand_in_self_score(p_assignment_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
begin
  return (
    select jsonb_build_object('version_id', v.id, 'rubric', u.rubric, 'show_total', u.sets_score or u.show_total, 'points', s.points, 'sent_at', s.sent_at,
                              'open', not private.hand_in_released(v.id))
      from public.hand_in_versions v
      join public.hand_in_assignments ha on ha.id = v.assignment_id and ha.archived_at is null
      join public.hand_in_rubrics u on u.hand_in_id = ha.hand_in_id and u.self_score
      left join public.hand_in_self_scores s on s.version_id = v.id
     where v.assignment_id = p_assignment_id and v.student_id = v_uid
       and not exists (select 1 from public.hand_in_versions n where n.assignment_id = v.assignment_id and n.student_id = v_uid and n.version > v.version)
       and (s.version_id is not null or not private.hand_in_released(v.id)));
end;
$$;

-- It never changes the grade. Until the score is out, it can be changed.
create function public.send_hand_in_self_score(p_version_id uuid, p_points jsonb)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_role('student');
  v        public.hand_in_versions;
  v_rubric jsonb;
  v_row    jsonb;
begin
  select * into v from public.hand_in_versions hv where hv.id = p_version_id and hv.student_id = v_uid;
  if v.id is not null then
    select u.rubric into v_rubric from public.hand_in_rubrics u join public.hand_in_assignments ha on ha.hand_in_id = u.hand_in_id
     where ha.id = v.assignment_id and ha.archived_at is null and u.self_score;
  end if;
  if v_rubric is null then
    perform private.deny();
  end if;
  if private.hand_in_released(v.id) then
    raise exception 'mastery_lab: your score is out, so this can''t change any more' using errcode = '23514';
  end if;
  p_points := private.valid_row_points(v_rubric, p_points);
  if not private.rubric_filled(p_points, null) then
    raise exception 'mastery_lab: score at least one row first' using errcode = '22023';
  end if;
  for v_i in 0 .. jsonb_array_length(p_points) - 1 loop
    v_row := v_rubric #> array['rows', v_i::text];
    if jsonb_typeof(p_points -> v_i) = 'number' and (p_points -> v_i)::numeric > (v_row -> 'points')::numeric then
      raise exception 'mastery_lab: a rubric row is out of range' using errcode = '22023';
    end if;
  end loop;
  insert into public.hand_in_self_scores as s (version_id, assignment_id, class_id, teacher_id, student_id, points)
  values (v.id, v.assignment_id, v.class_id, v.teacher_id, v_uid, p_points)
  on conflict (version_id) do update set points = excluded.points, sent_at = now();
  return now();
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Typed answers, and answers on paper or in a file
-- ---------------------------------------------------------------------------

-- In a question's settings: {"rubric": {"rubric", "from", "before"}}. Like the
-- rest of a question, it can't change once students have been given it.
create or replace function private.valid_question_spec(p_type text, p_spec jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_min     integer;
  v_max     integer;
  v_looking text := nullif(btrim(coalesce(p_spec ->> 'looking', '')), '');
  v_files   text[];
  v_rubric  jsonb := '{}'::jsonb;
begin
  if p_type is null or not private.has_spec(p_type) or p_spec is null or jsonb_typeof(p_spec) <> 'object' then
    raise exception 'mastery_lab: unknown kind of question' using errcode = '22023';
  end if;
  if private.is_placed(p_type) then
    return private.valid_placed_spec(p_type, p_spec);
  end if;
  if char_length(v_looking) > 5000 then
    raise exception 'mastery_lab: what you''re looking for can have up to 5,000 characters' using errcode = '22023';
  end if;
  -- A rubric to score it with; without one, the settings are as before.
  if jsonb_typeof(p_spec -> 'rubric') = 'object' then
    v_rubric := jsonb_build_object('rubric', jsonb_build_object(
      'rubric', private.valid_rubric(p_spec #> '{rubric,rubric}'),
      'from', case when p_spec #>> '{rubric,from}' ~ '^[0-9a-f-]{36}$' then p_spec #>> '{rubric,from}' end,
      'before', coalesce(p_spec #> '{rubric,before}' <> 'false'::jsonb, true)));
    if v_rubric #>> '{rubric,rubric,scoring}' <> 'points' or private.rubric_total(v_rubric #> '{rubric,rubric}') <= 0 then
      raise exception 'mastery_lab: a question''s rubric needs a row with points' using errcode = '22023';
    end if;
  end if;
  if p_type = 'written' then
    if coalesce(p_spec ->> 'min', '1') !~ '^[0-9]{1,4}$' or coalesce(p_spec ->> 'max', '1') !~ '^[0-9]{1,4}$' then
      raise exception 'mastery_lab: a number of words is from 1 to 2,000' using errcode = '22023';
    end if;
    v_min := (p_spec ->> 'min')::integer;
    v_max := (p_spec ->> 'max')::integer;
    if v_min not between 1 and 2000 or v_max not between 1 and 2000 then
      raise exception 'mastery_lab: a number of words is from 1 to 2,000' using errcode = '22023';
    end if;
    if v_min > v_max then
      raise exception 'mastery_lab: "At least" can''t be more than "At most"' using errcode = '22023';
    end if;
    return jsonb_build_object('min', v_min, 'max', v_max, 'spell', coalesce(p_spec -> 'spell' = 'true'::jsonb, false), 'looking', v_looking) || v_rubric;
  end if;
  if coalesce(p_spec ->> 'how', '') not in ('paper', 'file') then
    raise exception 'mastery_lab: choose how students answer' using errcode = '22023';
  end if;
  if p_spec ->> 'how' = 'file' then
    if jsonb_typeof(p_spec -> 'file_types') is distinct from 'array' then
      raise exception 'mastery_lab: choose at least one file type' using errcode = '22023';
    end if;
    select array_agg(distinct x order by x) into v_files from jsonb_array_elements_text(p_spec -> 'file_types') x;
    if v_files is null or not v_files <@ array['photo', 'pdf', 'word'] then
      raise exception 'mastery_lab: choose at least one file type' using errcode = '22023';
    end if;
  end if;
  return jsonb_build_object('how', p_spec ->> 'how', 'looking', v_looking)
         || case when v_files is null then '{}'::jsonb else jsonb_build_object('file_types', to_jsonb(v_files)) end || v_rubric;
end;
$$;

-- Students get it with the question only when the teacher shows it.
create or replace function private.question_ask(p_question_id uuid, p_type text, p_seed text)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select case when private.is_placed(p_type) then private.placed_ask(p_type, s.spec, p_seed) else s.spec - 'looking' - 'rubric'
              || case when s.spec #> '{rubric,before}' = 'true'::jsonb then jsonb_build_object('rubric', s.spec #> '{rubric,rubric}') else '{}'::jsonb end end
    from public.question_specs s where s.question_id = p_question_id and private.has_spec(p_type);
$$;

alter table public.assessment_answer_grades
  add column rubric_points   jsonb check (jsonb_typeof(rubric_points) = 'array' and jsonb_array_length(rubric_points) <= 20),
  add column rubric_comments jsonb check (jsonb_typeof(rubric_comments) = 'array' and jsonb_array_length(rubric_comments) <= 20);

create function private.grade_answer(p_attempt_id uuid, p_question_id uuid, p_points numeric, p_comment text, p_rubric_points jsonb, p_row_comments jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('teacher');
  v_at   public.assessment_attempts;
  v_max  numeric;
  v_type text;
  v_item jsonb;
  v_note text := nullif(btrim(coalesce(p_comment, '')), '');
begin
  v_at := private.lock_teacher_attempt(p_attempt_id, v_uid);
  select i.points, q.answer_type into v_max, v_type
    from public.assessment_attempt_items i join public.questions q on q.id = i.question_id
   where i.attempt_id = v_at.id and i.question_id = p_question_id;
  if v_max is null then
    perform private.deny();
  end if;
  if private.checks_itself(v_type) or v_at.practice then
    raise exception 'mastery_lab: that answer isn''t graded by hand' using errcode = '22023';
  end if;
  if v_at.status = 'in_progress' then
    raise exception 'mastery_lab: the attempt hasn''t been submitted' using errcode = '23514';
  end if;
  if p_points not between 0 and v_max then
    raise exception 'mastery_lab: points are from 0 to %', trim_scale(v_max) using errcode = '22023';
  end if;
  if char_length(v_note) > 5000 then
    raise exception 'mastery_lab: a comment can have up to 5,000 characters' using errcode = '22023';
  end if;

  if p_points is null and v_note is null and not private.rubric_filled(p_rubric_points, p_row_comments) then
    delete from public.assessment_answer_grades g where g.attempt_id = v_at.id and g.question_id = p_question_id;
  else
    insert into public.assessment_answer_grades as g (attempt_id, question_id, student_id, teacher_id, points, comment, rubric_points, rubric_comments)
    values (v_at.id, p_question_id, v_at.student_id, v_uid, round(p_points, 2), v_note, p_rubric_points, p_row_comments)
    on conflict (attempt_id, question_id)
    do update set points = excluded.points, comment = excluded.comment, teacher_id = excluded.teacher_id, graded_at = now(),
                  rubric_points = excluded.rubric_points, rubric_comments = excluded.rubric_comments;
  end if;

  if p_points is null then
    select private.assessment_item_result(p_question_id, null, null, null, null, null,
             (select an.given from public.assessment_answers an where an.attempt_id = v_at.id and an.question_id = p_question_id))
      into v_item;
  else
    v_item := jsonb_build_object('question_id', p_question_id, 'choice_id', null, 'correct', round(p_points, 2) = v_max,
                                 'part', round(p_points / v_max, 4), 'graded', true);
  end if;
  perform private.rescore_item(v_at.id, p_question_id, v_item, round(coalesce(p_points, 0), 2));
  return (select jsonb_build_object('to_grade', sc.to_grade, 'points_earned', sc.points_earned, 'points_possible', sc.points_possible)
            from public.assessment_attempt_scores sc where sc.attempt_id = v_at.id);
end;
$$;

-- One answer's points and comment (points null: back to "to grade", or to 0
-- when nothing was answered). Says what's left on the paper, and its score.
create or replace function public.grade_test_answer(p_attempt_id uuid, p_question_id uuid, p_points numeric, p_comment text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  return private.grade_answer(p_attempt_id, p_question_id, p_points, p_comment, null, null);
end;
$$;

-- With the question's rubric: the rows' points, scaled to what the question is
-- worth on this test and never above it. No score until every row has one.
-- Adds the "points" it came to.
create function public.grade_test_answer_rubric(p_attempt_id uuid, p_question_id uuid, p_rubric_points jsonb, p_row_comments jsonb, p_comment text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_role('teacher');
  v_at     public.assessment_attempts := private.lock_teacher_attempt(p_attempt_id, v_uid);
  v_rubric jsonb;
  v_max    numeric;
  v_points numeric;
begin
  select s.spec #> '{rubric,rubric}', i.points into v_rubric, v_max
    from public.assessment_attempt_items i join public.question_specs s on s.question_id = i.question_id
   where i.attempt_id = v_at.id and i.question_id = p_question_id;
  if v_rubric is null then
    perform private.deny();
  end if;
  p_rubric_points := private.valid_row_points(v_rubric, p_rubric_points);
  p_row_comments := private.valid_row_comments(v_rubric, p_row_comments);
  if private.rubric_done(v_rubric, p_rubric_points, p_row_comments) then
    select least(v_max, round(sum((x #>> '{}')::numeric) / private.rubric_total(v_rubric) * v_max, 2)) into v_points
      from jsonb_array_elements(p_rubric_points) x where jsonb_typeof(x) = 'number';
  end if;
  return private.grade_answer(p_attempt_id, p_question_id, v_points, p_comment, p_rubric_points, p_row_comments)
         || jsonb_build_object('points', v_points);
end;
$$;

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
                              'being_graded', private.attempt_to_grade(v_at.id), 'results_release', v_aa.results_release, 'closes_at', v_aa.closes_at);
  end if;
  select * into v_sc from public.assessment_attempt_scores s where s.attempt_id = v_at.id;
  select * into v_eff from private.test_attempt_score(v_at.id);
  return jsonb_build_object(
    'status', v_at.status, 'submitted_at', v_at.submitted_at, 'released', true,
    'points_earned', v_eff.points_earned, 'points_possible', v_eff.points_possible, 'score_percent', v_eff.score_percent,
    'overridden', v_eff.overridden,
    'practice', v_at.practice,
    'attempt_number', v_at.attempt_number,
    'answers', case when private.attempt_answers_shown(v_at.id) then (
      select jsonb_agg(jsonb_build_object(
               'position', i.position,
               'prompt', q.prompt, 'prompt_html', q.prompt_html,
               'points', i.points,
               'answer_type', q.answer_type,
               'choices', coalesce((select jsonb_agg(jsonb_build_object('id', ch.id, 'body', ch.body, 'body_html', ch.body_html) order by o.n)
                                      from unnest(i.choice_order) with ordinality o(choice_id, n)
                                      join public.question_choices ch on ch.id = o.choice_id), '[]'::jsonb),
               'choice_id', r.value->>'choice_id',
               'correct_choice_id', k.correct_choice_id,
               -- All that apply: what was ticked, the right boxes and the part earned.
               'choice_ids', r.value->'choice_ids',
               'correct_choice_ids', case when q.answer_type = 'choices' then private.right_choice_ids(q.id) end,
               'part', (r.value->>'part')::numeric,
               -- Fill in the blanks: what was written, each blank right or wrong, the right answers.
               'blanks', case when q.answer_type = 'blanks' then private.blank_layout(q.id, v_at.id::text) end,
               'blank_answers', r.value->'blanks',
               'blank_results', r.value->'blank_results',
               'blanks_shown', case when q.answer_type = 'blanks' then private.blanks_shown(q.id) end,
               'earned', (r.value->>'points')::numeric,
               -- A number question: what was typed, the part that was off, and
               -- the right answer as practice shows it ("The answer: 0.250 M").
               'typed_answer', r.value->>'typed',
               'typed_unit', r.value->>'unit',
               'off_part', r.value->>'off_part',
               'number_answer', case when q.answer_type = 'number' then private.number_answer_shown(q.id) end,
               'ask', private.question_ask(q.id, q.answer_type, v_at.id::text || q.id::text),
               'placed', private.placed_marks(q.id, q.answer_type, (select an.given from public.assessment_answers an where an.attempt_id = i.attempt_id and an.question_id = i.question_id)),
               'given', (select an.given from public.assessment_answers an where an.attempt_id = i.attempt_id and an.question_id = i.question_id),
               -- What their own picks say, and the explanation; not on a question the teacher grades.
               'choice_feedback', private.picked_feedback(q.id, case when q.answer_type = 'choices'
                                    then array(select jsonb_array_elements_text(nullif(r.value -> 'choice_ids', 'null'::jsonb))::uuid)
                                    else array[(r.value ->> 'choice_id')::uuid] end),
               'explanation', case when q.answer_type not in ('written', 'paper') then k.explanation end,
               'explanation_html', case when q.answer_type not in ('written', 'paper') then k.explanation_html end,
               'ungraded', r.value ? 'ungraded' or r.value ? 'waiting',
               'comment', (select g.comment from public.assessment_answer_grades g where g.attempt_id = i.attempt_id and g.question_id = i.question_id),
               'rubric', (select jsonb_build_object('rubric', s.spec #> '{rubric,rubric}', 'earned', g.rubric_points, 'comments', g.rubric_comments)
                            from public.question_specs s
                            left join public.assessment_answer_grades g on g.attempt_id = i.attempt_id and g.question_id = i.question_id
                           where s.question_id = i.question_id and s.spec ? 'rubric'),
               'correct', (r.value->>'correct')::boolean)
               order by i.position)
        from public.assessment_attempt_items i
        join public.questions q on q.id = i.question_id
        join public.question_answer_keys k on k.question_id = i.question_id
        join lateral jsonb_array_elements(v_sc.item_results) r(value)
          on (r.value->>'question_id')::uuid = i.question_id
       where i.attempt_id = v_at.id) end)
    -- Answers scored with a rubric: how each row went comes with the score, whether or not the answers are shown.
    || coalesce((
      select jsonb_build_object('rubrics', jsonb_agg(jsonb_build_object(
               'position', i.position, 'points', i.points, 'points_earned', g.points, 'comment', g.comment,
               'rubric', s.spec #> '{rubric,rubric}', 'earned', g.rubric_points, 'comments', g.rubric_comments) order by i.position))
        from public.assessment_attempt_items i
        join public.question_specs s on s.question_id = i.question_id and s.spec ? 'rubric'
        join public.assessment_answer_grades g on g.attempt_id = i.attempt_id and g.question_id = i.question_id and g.rubric_points is not null
       where i.attempt_id = v_at.id
      having count(*) > 0), '{}'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. Observers, and putting a changed rubric on its work
-- ---------------------------------------------------------------------------

-- The hand-in's newest score that is out, with its rubric: what the student
-- sees, without the teacher's note and marks. Null for anyone not linked to
-- this student, and until the score is out.
create function public.observer_hand_in_rubric(p_student_id uuid, p_course_id uuid, p_assignment_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_user();
  return (
    select private.graded_with(g, ha.hand_in_id)
           || jsonb_build_object('total', g.total, 'points', coalesce(g.out_of, h.points), 'earned', g.rubric_points, 'comments', g.rubric_comments)
      from public.hand_in_assignments ha
      join public.hand_ins h on h.id = ha.hand_in_id
      join public.hand_in_versions v on v.assignment_id = ha.id and v.student_id = p_student_id
      join public.hand_in_grades g on g.version_id = v.id
     where ha.id = p_assignment_id and ha.class_id = any (private.family_periods(p_student_id, p_course_id)) and private.hand_in_released(v.id)
     order by v.version desc limit 1);
end;
$$;

-- What uses each of a class's rubrics. A question students were given can't change (fixed).
create function public.rubric_uses(p_course_id uuid)
returns table (rubric_id uuid, kind text, item_id uuid, title text, fixed boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  return query
    select u.rubric_id, 'handin', u.hand_in_id, h.title, false
      from public.rubrics r join public.hand_in_rubrics u on u.rubric_id = r.id join public.hand_ins h on h.id = u.hand_in_id
     where r.course_id = p_course_id and r.teacher_id = v_uid and h.archived_at is null
    union all
    select r.id, 'question', q.id, q.prompt, q.first_issued_at is not null
      from public.rubrics r
      join public.questions q on q.teacher_id = v_uid and q.status = 'active'
      join public.question_specs s on s.question_id = q.id and s.spec #>> '{rubric,from}' = r.id::text
     where r.course_id = p_course_id and r.teacher_id = v_uid
    order by 2, 4, 3;
end;
$$;

-- Puts the rubric as it is now on everything that uses it. Scores already
-- given stay; questions students were given keep theirs. Returns how many changed.
create function public.update_rubric_uses(p_rubric_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_role('teacher');
  v       public.rubrics := private.lock_own_rubric(p_rubric_id, v_uid);
  v_use   public.hand_in_rubrics;
  v_count integer := 0;
  v_more  integer := 0;
begin
  for v_use in select u.* from public.hand_in_rubrics u join public.hand_ins h on h.id = u.hand_in_id
                where u.rubric_id = v.id and h.archived_at is null order by u.hand_in_id loop
    perform public.save_hand_in(v_use.hand_in_id, jsonb_build_object('rubric_use',
      to_jsonb(v_use) || jsonb_build_object('rubric', v.rubric, 'regrade', 'keep')));
    v_count := v_count + 1;
  end loop;
  if v.rubric ->> 'scoring' = 'points' and private.rubric_total(v.rubric) > 0 then
    update public.question_specs s set spec = jsonb_set(s.spec, '{rubric,rubric}', v.rubric)
      from public.questions q
     where q.id = s.question_id and q.teacher_id = v_uid and q.status = 'active' and q.first_issued_at is null and s.spec #>> '{rubric,from}' = v.id::text;
    get diagnostics v_more = row_count;
  end if;
  return v_count + v_more;
end;
$$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

revoke all on function
  private.hand_in_rubric_from(public.hand_ins, jsonb), private.rubric_row_key(jsonb), private.rubric_key(jsonb),
  private.map_rubric_rows(jsonb, jsonb, jsonb, jsonb), private.regrade_from(public.hand_in_grades, jsonb, jsonb),
  private.change_hand_in_rubric(uuid, numeric, numeric, public.hand_in_rubrics, boolean),
  private.valid_row_points(jsonb, jsonb), private.valid_row_comments(jsonb, jsonb), private.rubric_done(jsonb, jsonb, jsonb),
  private.rubric_filled(jsonb, jsonb), private.write_hand_in_grade(public.hand_in_versions, jsonb, jsonb, numeric, text),
  private.graded_with(public.hand_in_grades, uuid), private.grade_answer(uuid, uuid, numeric, text, jsonb, jsonb),
  public.grade_hand_in(uuid, jsonb, jsonb, numeric, text), public.regrade_hand_in(uuid, boolean),
  public.my_hand_in_self_score(uuid), public.send_hand_in_self_score(uuid, jsonb),
  public.grade_test_answer_rubric(uuid, uuid, jsonb, jsonb, text), public.observer_hand_in_rubric(uuid, uuid, uuid),
  public.rubric_uses(uuid), public.update_rubric_uses(uuid)
from public, anon, authenticated, service_role;

grant execute on function
  public.grade_hand_in(uuid, jsonb, jsonb, numeric, text), public.regrade_hand_in(uuid, boolean),
  public.my_hand_in_self_score(uuid), public.send_hand_in_self_score(uuid, jsonb),
  public.grade_test_answer_rubric(uuid, uuid, jsonb, jsonb, text), public.observer_hand_in_rubric(uuid, uuid, uuid),
  public.rubric_uses(uuid), public.update_rubric_uses(uuid)
to authenticated;
