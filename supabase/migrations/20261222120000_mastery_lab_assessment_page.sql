-- =============================================================================
-- The assessment page: Settings tab and Periods & dates tab
-- (docs/one-page-builder-design.md §4.2, §4.3, §5, §16 steps 3 and 4).
--
-- Additive: new columns with defaults that keep today's behavior, one new
-- table, new functions, and these existing functions replaced (each says
-- what changed): private.builtin_course_defaults, private.clean_course_defaults,
-- private.tg_activities_test_defaults, public.apply_course_defaults_to_drafts,
-- private.calendar_moves, private.move_item, public.set_item_due_day,
-- private.attempt_state, private.tg_assessment_answers_frozen,
-- public.start_assessment_attempt (now with an optional access code, matched
-- exactly; "Lock after N wrong codes", or a 2-second wait per wrong code),
-- public.get_assessment_live (wrong codes and unlocks in the log, who is
-- locked out), public.create_test (the hidden skill's name), and 13
-- functions whose teacher-facing messages now say "assessment" (section 8;
-- nothing else in them changed).
-- assign_test, update_test_period, publish_test and update_test stay as they
-- are (older pages and the database tests use them); the new page calls the
-- new functions.
--
--   1. Item settings on assessments (copied to each period when assigned,
--      §4.3); the access code in its own table (students never read it).
--   2. Periods: Due, Grade locks, after the lock, calculator; the
--      "take-home" due-day rule (start_of_class).
--   3. One question at a time: how far a student has gone.
--   4. Course defaults: the new settings.
--   5. Teacher RPCs: new_assessment, save_assessment_settings,
--      set_assessment_access_code, copy_settings_to_periods,
--      assign_assessment, save_assessment_period.
--   6. The calendar moves Due (not the close) and keeps the lock's gap.
--   7. The sitting: the access code (wrong tries logged; locked out after N
--      until the teacher lets them try again, or slowed down), one question
--      at a time, new fields.
--   8. Teacher-facing wording: "assessment", not "test".
--   9. Privileges.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. Item settings
-- -----------------------------------------------------------------------------

alter table public.assessments
  add column instructions_html text check (instructions_html is null or char_length(instructions_html) <= 20000),
  add column one_at_a_time boolean not null default false,
  add column allow_back boolean not null default true,
  add column calculator text not null default 'off' check (calculator in ('off', 'basic', 'scientific')),
  add column reference_sheet_ids text[] not null default '{}'
    check (array_position(reference_sheet_ids, null) is null and cardinality(reference_sheet_ids) <= 20),
  add column results_release text not null default 'on_submit' check (results_release in ('on_submit', 'after_close', 'manual')),
  add column show_answers boolean not null default false,
  -- "Lock after N wrong codes": null = off (each wrong code is answered
  -- after a 2-second wait instead).
  add column code_lock_after smallint check (code_lock_after between 3 and 20);

-- Plain-text instructions become rich text: each non-empty line a paragraph,
-- the text escaped. The old column stays (nothing writes it any more).
update public.assessments t
   set instructions_html = (
     select string_agg('<p>' || replace(replace(replace(replace(line, '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), '"', '&quot;') || '</p>', '' order by n)
       from regexp_split_to_table(t.instructions, E'\\r?\\n') with ordinality as l(line, n)
      where btrim(line) <> '')
 where t.instructions is not null;

-- Tests already assigned keep their periods' settings as the item's (from the
-- first period assigned), so no period shows as "Custom settings" for nothing.
update public.assessments t
   set reference_sheet_ids = f.reference_sheet_ids, results_release = f.results_release, show_answers = f.show_answers
  from (select distinct on (aa.assessment_id) aa.assessment_id, aa.reference_sheet_ids, aa.results_release, aa.show_answers
          from public.assessment_assignments aa
         order by aa.assessment_id, aa.created_at, aa.id) f
 where f.assessment_id = t.id;

-- Off unless a row is here. Letters and digits, stored exactly as the
-- teacher typed them; students must type the same, case included.
create table public.assessment_access_codes (
  assessment_id  uuid primary key,
  teacher_id     uuid not null,
  code           text not null check (code ~ '^[A-Za-z0-9]{4,12}$'),
  updated_at     timestamptz not null default now(),
  constraint assessment_access_codes_test_fk foreign key (assessment_id, teacher_id)
    references public.assessments (id, teacher_id) on delete cascade
);

alter table public.assessment_access_codes enable row level security;
create policy assessment_access_codes_select on public.assessment_access_codes
  for select to authenticated using (teacher_id = (select auth.uid()));


-- -----------------------------------------------------------------------------
-- 2. Periods: Due, Grade locks, after the lock, calculator
-- -----------------------------------------------------------------------------

-- due_at: on time before this (Missing after it, once the late policy is
-- built in step 6). grade_locks_at: nothing changes the grade after it (null
-- = never). The period closes at the lock, or at Due without one:
-- closes_at = coalesce(grade_locks_at, due_at), kept by the RPCs below. A row
-- with neither is 8c's "open until you close it".
alter table public.assessment_assignments
  add column due_at timestamptz,
  add column grade_locks_at timestamptz,
  add column after_lock text not null default 'closed' check (after_lock in ('closed', 'practice')),
  add column calculator text check (calculator in ('off', 'basic', 'scientific')),
  add column code_lock_after smallint check (code_lock_after between 3 and 20);

update public.assessment_assignments aa set due_at = aa.closes_at, calculator = 'off';
alter table public.assessment_assignments alter column calculator set not null;

-- (Due after Opens is checked by the RPCs: the older functions move Opens
-- and the close in one statement and Due in the next.)
alter table public.assessment_assignments
  add constraint assessment_assignments_lock check (grade_locks_at is null or (due_at is not null and grade_locks_at >= due_at));

-- "Take-home, due next class": due at the start of class (opens whenever).
alter table public.assessment_assignments drop constraint assessment_assignments_due_rule;
alter table public.assessment_assignments add constraint assessment_assignments_due_rule
  check (due_rule in ('end_of_class', 'start_of_class', 'exact'));

-- Rows written by the older functions (assign_test, update_test_period, Close
-- now): the calculator and the wrong-code lock come from the test, and
-- without a lock Due follows the close time.
create function private.tg_assessment_assignments_due()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.calculator is null then
    new.calculator := coalesce((select t.calculator from public.assessments t where t.id = new.assessment_id), 'off');
  end if;
  if TG_OP = 'INSERT' and new.code_lock_after is null then
    new.code_lock_after := (select t.code_lock_after from public.assessments t where t.id = new.assessment_id);
  end if;
  if TG_OP = 'INSERT' then
    if new.due_at is null and new.grade_locks_at is null then
      new.due_at := new.closes_at;
    end if;
  elsif new.closes_at is distinct from old.closes_at and new.due_at is not distinct from old.due_at
        and new.grade_locks_at is null then
    new.due_at := new.closes_at;
  end if;
  return new;
end;
$$;

create trigger assessment_assignments_due
  before insert or update on public.assessment_assignments
  for each row execute function private.tg_assessment_assignments_due();


-- -----------------------------------------------------------------------------
-- 3. One question at a time
-- -----------------------------------------------------------------------------

-- The furthest question (position) the student has moved to. With "Students
-- can go back" off, earlier questions are locked.
alter table public.assessment_attempts add column furthest_position integer not null default 1 check (furthest_position >= 1);


-- -----------------------------------------------------------------------------
-- 4. Course defaults: the new settings
-- -----------------------------------------------------------------------------

-- As in 20261221120000, plus the calculator, one question at a time and going
-- back (assessments).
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
      'attempt_counts', 'highest')
    when 'practice' then jsonb_build_object(
      'category_id', null,
      'reference_sheet_ids', '[]'::jsonb)
    when 'lab' then jsonb_build_object(
      'category_id', null,
      'lab_grading', 'score')
  end;
$$;

-- As in 20261221120000, plus one_at_a_time, allow_back (true or false),
-- calculator (off, basic, scientific) and code_lock_after (null = off, or
-- 3 to 20 wrong codes).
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
  v_sheet   text;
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
        if jsonb_typeof(v_val) <> 'array' or jsonb_array_length(v_val) > 20 then
          raise exception 'mastery_lab: invalid reference sheets' using errcode = '22023';
        end if;
        for v_sheet in select jsonb_array_elements_text(v_val) loop
          if v_sheet !~ '^[a-z][a-z0-9-]{0,39}$' then
            raise exception 'mastery_lab: invalid reference sheets' using errcode = '22023';
          end if;
        end loop;
        -- Same order, no repeats.
        v_val := coalesce((select jsonb_agg(s order by first) from (
                   select s, min(o) as first from jsonb_array_elements_text(v_val) with ordinality as e(s, o) group by s) d),
                 '[]'::jsonb);
      when 'results_release' then
        if coalesce(v_val #>> '{}', '') not in ('on_submit', 'after_close', 'manual') or jsonb_typeof(v_val) <> 'string' then
          raise exception 'mastery_lab: invalid results setting' using errcode = '22023';
        end if;
      when 'attempt_counts' then
        if coalesce(v_val #>> '{}', '') not in ('highest', 'latest') or jsonb_typeof(v_val) <> 'string' then
          raise exception 'mastery_lab: invalid attempt setting' using errcode = '22023';
        end if;
      when 'lab_grading' then
        if coalesce(v_val #>> '{}', '') not in ('score', 'completion') or jsonb_typeof(v_val) <> 'string' then
          raise exception 'mastery_lab: invalid lab grading' using errcode = '22023';
        end if;
      else
        raise exception 'mastery_lab: unknown setting %', v_key using errcode = '22023';
    end case;
    v_out := v_out || jsonb_build_object(v_key, v_val);
  end loop;
  return v_out;
end;
$$;

-- A draft test takes a kind's settings (on create, and "Apply to drafts").
create function private.apply_test_defaults(p_assessment_id uuid, p_set jsonb)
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
         attempt_counts      = p_set ->> 'attempt_counts'
   where t.id = p_assessment_id;
$$;

-- As in 20261221120000, with every assessment setting (private.apply_test_defaults).
create or replace function private.tg_activities_test_defaults()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.kind = 'test' and new.assessment_id is not null
     and exists (select 1 from public.assessments t where t.id = new.assessment_id and t.status = 'draft')
     and not exists (select 1 from public.assessment_assignments aa where aa.assessment_id = new.assessment_id) then
    perform private.apply_test_defaults(new.assessment_id, private.course_defaults_for(new.course_id, 'assessment'));
  end if;
  return null;
end;
$$;

-- As in 20261221120000, with every assessment setting.
create or replace function public.apply_course_defaults_to_drafts(p_course_id uuid, p_kind text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('teacher');
  v_set  jsonb;
  v_cat  uuid;
  v_ids  uuid[];
  v_n    integer;
  v_test uuid;
begin
  perform private.lock_own_course(p_course_id, v_uid);
  if p_kind is null or p_kind not in ('assessment', 'practice', 'lab') then
    raise exception 'mastery_lab: unknown kind of item' using errcode = '22023';
  end if;
  v_set := private.course_defaults_for(p_course_id, p_kind);
  v_cat := (v_set ->> 'category_id')::uuid;

  v_ids := array(select d from private.course_drafts(p_course_id, p_kind) d);
  -- Lock them, then check again (a period may have been assigned meanwhile).
  perform 1 from public.activities a where a.id = any (v_ids) order by a.id for update;
  v_ids := array(select d from private.course_drafts(p_course_id, p_kind) d where d = any (v_ids));
  v_n := cardinality(v_ids);

  update public.activities a set category_id = v_cat
   where a.id = any (v_ids) and a.category_id is distinct from v_cat;
  if p_kind = 'assessment' then
    for v_test in select a.assessment_id from public.activities a where a.id = any (v_ids) order by a.id loop
      perform private.apply_test_defaults(v_test, v_set);
      update public.assessments t set updated_at = now() where t.id = v_test;
    end loop;
  end if;
  return v_n;
end;
$$;


-- -----------------------------------------------------------------------------
-- 5. Teacher RPCs
-- -----------------------------------------------------------------------------

-- Counted for grades: in a category, or anything while the class has no
-- categories yet (as before categories existed).
create function private.test_counts_in_grades(p_assessment_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select a.category_id is not null
         or not exists (select 1 from public.gradebook_categories g where g.course_id = a.course_id)
    from public.activities a where a.assessment_id = p_assessment_id;
$$;

-- A category change reaches periods nobody has started yet (after a start,
-- graded or not is fixed, as in 8a).
create function private.tg_activities_test_graded()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.kind = 'test' and new.category_id is distinct from old.category_id then
    update public.assessment_assignments aa
       set graded = private.test_counts_in_grades(new.assessment_id)
     where aa.assessment_id = new.assessment_id
       and aa.graded is distinct from private.test_counts_in_grades(new.assessment_id)
       and not exists (select 1 from public.assessment_attempts at where at.assignment_id = aa.id);
  end if;
  return null;
end;
$$;

create trigger activities_test_graded
  after update of category_id on public.activities
  for each row execute function private.tg_activities_test_graded();

-- "+ Add to unit": a new draft named "Untitled assessment" with the course
-- defaults. First removes this teacher's untitled drafts in the class that
-- were left empty and unchanged for a day (§2).
create function public.new_assessment(p_course_id uuid, p_unit_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('teacher');
  v_old  uuid;
begin
  perform private.lock_own_course(p_course_id, v_uid);
  for v_old in
    select t.id from public.assessments t
      join public.activities a on a.assessment_id = t.id
     where a.course_id = p_course_id and t.teacher_id = v_uid
       and t.title in ('Untitled assessment', 'Untitled quiz') and t.status = 'draft' and t.archived_at is null
       and t.updated_at = t.created_at and t.created_at < now() - interval '1 day'
       and t.instructions_html is null
       and not exists (select 1 from public.assessment_items i where i.assessment_id = t.id)
       and not exists (select 1 from public.assessment_assignments aa where aa.assessment_id = t.id)
       and not exists (select 1 from public.assessment_access_codes c where c.assessment_id = t.id)
     order by t.id
  loop
    perform public.remove_test(v_old);
  end loop;
  return public.create_test(p_course_id, p_unit_id, 'Untitled assessment', 'quiz');
end;
$$;

-- Any of the item's settings, saved as the teacher edits (only the keys
-- given): title, instructions_html (sanitized by the app; null or '' = none),
-- time_limit_minutes, shuffle_questions, shuffle_choices, one_at_a_time,
-- allow_back, calculator, reference_sheet_ids, results_release, show_answers,
-- code_lock_after. How the paper is built (time limit, shuffles, one at a time, going back)
-- is fixed once a student has started. Periods keep their own copies (§4.3):
-- copy_settings_to_periods updates them.
create function public.save_assessment_settings(p_assessment_id uuid, p_settings jsonb)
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

-- "Require an access code": a code (4–12 letters and digits, kept as typed:
-- the case matters), or null to turn it off. Attempts already started
-- aren't affected.
create function public.set_assessment_access_code(p_assessment_id uuid, p_code text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('teacher');
  v_test public.assessments;
  v_code text := btrim(coalesce(p_code, ''));
begin
  v_test := private.lock_own_test(p_assessment_id, v_uid);
  if p_code is null then
    delete from public.assessment_access_codes c where c.assessment_id = v_test.id;
    update public.assessments t set updated_at = now() where t.id = v_test.id;
    return null;
  end if;
  if v_code !~ '^[A-Za-z0-9]{4,12}$' then
    raise exception 'mastery_lab: an access code is 4 to 12 letters and digits' using errcode = '22023';
  end if;
  insert into public.assessment_access_codes (assessment_id, teacher_id, code)
  values (v_test.id, v_uid, v_code)
  on conflict (assessment_id) do update set code = excluded.code, updated_at = now();
  update public.assessments t set updated_at = now() where t.id = v_test.id;
  return v_code;
end;
$$;

-- "Also change Periods 3 and 5? They haven't opened.": the item's sheets,
-- calculator, results, answers and wrong-code lock settings copied to those periods. Only
-- periods that haven't opened; others are left as they are. Returns how
-- many changed.
create function public.copy_settings_to_periods(p_assessment_id uuid, p_assignment_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('teacher');
  v_test public.assessments;
  v_n    integer;
begin
  v_test := private.lock_own_test(p_assessment_id, v_uid);
  if p_assignment_ids is null or cardinality(p_assignment_ids) > 100 then
    raise exception 'mastery_lab: invalid periods' using errcode = '22023';
  end if;
  update public.assessment_assignments aa
     set reference_sheet_ids = v_test.reference_sheet_ids, calculator = v_test.calculator,
         results_release = v_test.results_release, show_answers = v_test.show_answers,
         code_lock_after = v_test.code_lock_after
   where aa.assessment_id = v_test.id and aa.id = any (p_assignment_ids)
     and aa.opens_at > now() and aa.archived_at is null;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- Checks a period's dates and its "different from the item" settings.
-- p_settings: any of reference_sheet_ids, calculator, results_release,
-- show_answers, code_lock_after; the rest come from p_base.
create function private.period_settings(p_course_id uuid, p_base jsonb, p_settings jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_key text;
begin
  if p_settings is null then
    return p_base;
  end if;
  if jsonb_typeof(p_settings) <> 'object' then
    raise exception 'mastery_lab: invalid settings' using errcode = '22023';
  end if;
  for v_key in select jsonb_object_keys(p_settings) loop
    if v_key not in ('reference_sheet_ids', 'calculator', 'results_release', 'show_answers', 'code_lock_after') then
      raise exception 'mastery_lab: unknown setting %', v_key using errcode = '22023';
    end if;
  end loop;
  return p_base || private.clean_course_defaults(p_course_id, 'assessment', p_settings);
end;
$$;

create function private.check_period_dates(p_opens_at timestamptz, p_due_at timestamptz, p_locks_at timestamptz,
                                           p_after_lock text, p_due_day date, p_due_rule text)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_after_lock is null or p_after_lock not in ('closed', 'practice') then
    raise exception 'mastery_lab: after the grade locks, it closes or students can retake it for practice' using errcode = '22023';
  end if;
  if p_opens_at is not null and p_due_at is not null and p_due_at <= p_opens_at then
    raise exception 'mastery_lab: it must be due after it opens' using errcode = '22023';
  end if;
  if p_locks_at is not null and (p_due_at is null or p_locks_at < p_due_at) then
    raise exception 'mastery_lab: the grade can''t lock before it''s due' using errcode = '22023';
  end if;
  if p_due_rule is not null and p_due_rule not in ('end_of_class', 'start_of_class', 'exact') then
    raise exception 'mastery_lab: unknown due-day rule' using errcode = '22023';
  end if;
  if p_due_rule in ('end_of_class', 'start_of_class') and p_due_day is null then
    raise exception 'mastery_lab: pick a day for that rule' using errcode = '22023';
  end if;
end;
$$;

-- "Assign to N periods", one period per call: the draft becomes assigned
-- (no Publish step), with the item's settings unless p_settings says
-- otherwise for this period. Opens: null = now. Due: null = no due time,
-- open until "Close now" (8c), which needs no grade lock. Grade locks:
-- null = never. p_due_day / p_due_rule: the quick fill's rule (so
-- calendar changes can move it), or null / 'exact' for times typed by hand.
create function public.assign_assessment(
  p_assessment_id uuid,
  p_class_id uuid,
  p_opens_at timestamptz,
  p_due_at timestamptz,
  p_grade_locks_at timestamptz,
  p_after_lock text,
  p_due_day date,
  p_due_rule text,
  p_settings jsonb default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := private.require_role('teacher');
  v_test    public.assessments;
  v_act     public.activities;
  v_set     jsonb;
  v_opens   timestamptz := coalesce(p_opens_at, now());
  v_problem text;
  v_id      uuid;
begin
  v_test := private.lock_own_test(p_assessment_id, v_uid);
  v_act := private.test_activity(v_test.id);
  perform private.check_period_dates(v_opens, p_due_at, p_grade_locks_at, p_after_lock, p_due_day, p_due_rule);
  if p_due_rule in ('end_of_class', 'start_of_class') and private.class_calendar(p_class_id) is null then
    raise exception 'mastery_lab: link this period to a school period first' using errcode = '22023';
  end if;
  if v_test.archived_at is not null then
    raise exception 'mastery_lab: this assessment is archived' using errcode = '22023';
  end if;
  v_problem := private.test_items_problem(v_test.id);
  if v_problem is not null then
    raise exception 'mastery_lab: %', v_problem using errcode = '23514';
  end if;
  v_set := private.period_settings(v_act.course_id,
             jsonb_build_object('reference_sheet_ids', to_jsonb(v_test.reference_sheet_ids), 'calculator', v_test.calculator,
                                'results_release', v_test.results_release, 'show_answers', v_test.show_answers,
                                'code_lock_after', v_test.code_lock_after),
             p_settings);
  if v_test.status = 'draft' then
    update public.assessments t set status = 'published', updated_at = now() where t.id = v_test.id;
  end if;
  v_id := public.assign_test(v_test.id, p_class_id, v_opens, coalesce(p_grade_locks_at, p_due_at),
                             private.test_counts_in_grades(v_test.id),
                             array(select jsonb_array_elements_text(v_set -> 'reference_sheet_ids')),
                             v_set ->> 'results_release', (v_set ->> 'show_answers')::boolean);
  update public.assessment_assignments aa
     set due_at = p_due_at, grade_locks_at = p_grade_locks_at, after_lock = p_after_lock,
         calculator = v_set ->> 'calculator', code_lock_after = (v_set ->> 'code_lock_after')::smallint,
         due_day = case when p_due_rule in ('end_of_class', 'start_of_class') then p_due_day end,
         due_rule = p_due_rule
   where aa.id = v_id;
  return v_id;
end;
$$;

-- One assigned period's row, edited in place (§5.3). Due may be null (open
-- until Close now) when there's no grade lock. the same rules as
-- update_test_period (once it has opened: Opens and the sheets are fixed, it
-- only closes later; graded or not stays as the category made it), plus Due
-- and Grade locks only move later once it has opened, and the calculator is
-- fixed then too. p_settings as in assign_assessment, applied to this row
-- (null keeps the row's own). Changes after opening are logged.
create function public.save_assessment_period(
  p_assignment_id uuid,
  p_opens_at timestamptz,
  p_due_at timestamptz,
  p_grade_locks_at timestamptz,
  p_after_lock text,
  p_due_day date,
  p_due_rule text,
  p_settings jsonb default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('teacher');
  v_aa   public.assessment_assignments;
  v_act  public.activities;
  v_set  jsonb;
  v_open boolean;
begin
  select * into v_aa from public.assessment_assignments aa where aa.id = p_assignment_id and aa.teacher_id = v_uid;
  if v_aa.id is null then
    perform private.deny();
  end if;
  perform 1 from public.classes c where c.id = v_aa.class_id for share;
  select * into v_aa from public.assessment_assignments aa where aa.id = p_assignment_id for no key update;
  v_act := private.test_activity(v_aa.assessment_id);
  perform private.check_period_dates(p_opens_at, p_due_at, p_grade_locks_at, p_after_lock, p_due_day, p_due_rule);
  if p_opens_at is null then
    raise exception 'mastery_lab: say when it opens' using errcode = '22023';
  end if;
  if p_due_rule in ('end_of_class', 'start_of_class') and private.class_calendar(v_aa.class_id) is null then
    raise exception 'mastery_lab: link this period to a school period first' using errcode = '22023';
  end if;
  v_set := private.period_settings(v_act.course_id,
             jsonb_build_object('reference_sheet_ids', to_jsonb(v_aa.reference_sheet_ids), 'calculator', v_aa.calculator,
                                'results_release', v_aa.results_release, 'show_answers', v_aa.show_answers,
                                'code_lock_after', v_aa.code_lock_after),
             p_settings);
  v_open := v_aa.opens_at <= now();
  if v_open and (v_set ->> 'calculator') is distinct from v_aa.calculator then
    raise exception 'mastery_lab: the assessment has opened, so its calculator is fixed' using errcode = '23514';
  end if;
  -- Once open, only later: no due time counts as latest (open until Close now).
  if v_open and (p_due_at < v_aa.due_at or p_grade_locks_at < v_aa.grade_locks_at
                 or (v_aa.due_at is null and p_due_at is not null and p_due_at <= now())
                 or (v_aa.grade_locks_at is null and p_grade_locks_at is not null and p_grade_locks_at <= now())) then
    raise exception 'mastery_lab: the assessment has opened, so Due and Grade locks can only move later' using errcode = '23514';
  end if;
  if v_open and (p_due_at, p_grade_locks_at, p_after_lock)
                is distinct from (v_aa.due_at, v_aa.grade_locks_at, v_aa.after_lock) then
    insert into public.assessment_assignment_changes (assignment_id, teacher_id, kind, before, after, changed_by)
    values (v_aa.id, v_uid, 'settings',
            jsonb_build_object('due_at', v_aa.due_at, 'grade_locks_at', v_aa.grade_locks_at, 'after_lock', v_aa.after_lock),
            jsonb_build_object('due_at', p_due_at, 'grade_locks_at', p_grade_locks_at, 'after_lock', p_after_lock),
            v_uid);
  end if;

  -- The older checks and the close first, then Due and the lock.
  perform public.update_test_period(v_aa.id, p_opens_at, coalesce(p_grade_locks_at, p_due_at), v_aa.graded,
                                    array(select jsonb_array_elements_text(v_set -> 'reference_sheet_ids')),
                                    v_set ->> 'results_release', (v_set ->> 'show_answers')::boolean);
  update public.assessment_assignments aa
     set due_at = p_due_at, grade_locks_at = p_grade_locks_at, after_lock = p_after_lock,
         calculator = v_set ->> 'calculator', code_lock_after = (v_set ->> 'code_lock_after')::smallint,
         due_day = case when p_due_rule in ('end_of_class', 'start_of_class') then p_due_day else aa.due_day end,
         due_rule = p_due_rule
   where aa.id = v_aa.id;
end;
$$;


-- -----------------------------------------------------------------------------
-- 6. Calendar changes move Due
-- -----------------------------------------------------------------------------

-- As in 20261220120000, except for quizzes and tests: Due (due_at) is what
-- moves, not the close time, and "take-home" rows (start_of_class) keep
-- their opening time and are due at the start of class.
create or replace function private.calendar_moves(p_calendar_id uuid)
returns table (kind text, item_id uuid, class_id uuid, title text, period text, due_rule text,
               old_opens_at timestamptz, old_due_at timestamptz, new_opens_at timestamptz, new_due_at timestamptz,
               state text, day_title text, provisional boolean, time_limit_minutes integer)
language sql
stable
set search_path = ''
as $$
  with items as (
    select 'practice'::text as kind, a.id as item_id, a.class_id, r.title, a.due_rule, a.due_day,
           a.opens_at, a.due_at, (a.mode = 'graded') as graded, null::integer as time_limit_minutes, false as started
      from public.assignments a
      join public.reviews r on r.id = a.review_id
     where a.due_rule in ('start_of_class', 'end_of_day') and a.archived_at is null
    union all
    select 'lab', la.id, la.class_id, la.lab_id, la.due_rule, la.due_day,
           la.opens_at, la.due_at, la.graded, null, false
      from public.lab_assignments la
     where la.due_rule in ('start_of_class', 'end_of_day') and la.archived_at is null
    union all
    select t.kind, aa.id, aa.class_id, t.title, aa.due_rule, aa.due_day,
           aa.opens_at, aa.due_at, aa.graded, t.time_limit_minutes,
           (aa.opens_at <= now() or exists (select 1 from public.assessment_attempts at where at.assignment_id = aa.id))
      from public.assessment_assignments aa
      join public.assessments t on t.id = aa.assessment_id
     where aa.due_rule in ('end_of_class', 'start_of_class') and aa.archived_at is null
  ),
  worked as (
    select i.*, c.section as period, m.meets_on, m.starts_at, m.ends_at, m.provisional, m.day_title, m.time_zone
      from items i
      join public.classes c on c.id = i.class_id and c.archived_at is null
      join public.school_periods sp on sp.id = c.school_period_id and sp.school_calendar_id = p_calendar_id
      left join lateral private.period_meeting(i.class_id, i.due_day) m on true
  ),
  times as (
    select w.*,
           case when w.kind in ('quiz', 'test') and w.due_rule = 'end_of_class' then w.starts_at else w.opens_at end as new_opens,
           case when w.meets_on is null then null
                when w.kind in ('quiz', 'test') and w.due_rule = 'end_of_class' then w.ends_at
                when w.due_rule = 'end_of_day' then (w.meets_on + time '23:59') at time zone w.time_zone
                else w.starts_at end as new_due
      from worked w
  )
  select x.kind, x.item_id, x.class_id, x.title, x.period, x.due_rule,
         x.opens_at, x.due_at, x.new_opens, x.new_due,
         case
           when x.due_at is not null and x.due_at <= now() then 'past'
           when x.kind in ('quiz', 'test') and x.started then 'started'
           when x.new_due is null then 'no_meeting'
           when x.new_due <= now() or x.new_opens <= now() and x.kind in ('quiz', 'test') then 'past'
           when (x.kind not in ('quiz', 'test') or x.due_rule = 'start_of_class') and x.new_due <= x.opens_at then 'past'
           when x.kind = 'practice' and x.graded and x.new_due < x.due_at then 'graded_earlier'
           when x.new_due < x.due_at and x.graded then 'earlier'
           else 'move'
         end,
         x.day_title, coalesce(x.provisional, false), x.time_limit_minutes
    from times x
   where x.new_due is distinct from x.due_at or x.new_opens is distinct from x.opens_at;
$$;

-- As in 20261220120000, except a quiz or test moves its Due, and its grade
-- lock moves by as much (keeping the gap the teacher chose).
create or replace function private.move_item(p_kind text, p_item_id uuid, p_opens timestamptz, p_due timestamptz, p_reason text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_a  public.assignments;
  v_la public.lab_assignments;
  v_aa public.assessment_assignments;
  v_lock timestamptz;
begin
  if p_kind = 'practice' then
    select * into v_a from public.assignments a where a.id = p_item_id;
    if v_a.mode = 'graded' then
      perform public.extend_deadline(p_item_id, p_due, p_reason);
    else
      update public.assignments a set due_at = p_due where a.id = p_item_id;
    end if;
  elsif p_kind = 'lab' then
    select * into v_la from public.lab_assignments la where la.id = p_item_id;
    perform public.update_lab_assignment(p_item_id, v_la.opens_at, p_due, v_la.graded, v_la.completion);
    insert into public.lab_deadline_changes (lab_assignment_id, teacher_id, previous_due_at, new_due_at, reason)
    values (p_item_id, v_la.teacher_id, v_la.due_at, p_due, p_reason);
  else
    select * into v_aa from public.assessment_assignments aa where aa.id = p_item_id;
    v_lock := case when v_aa.grade_locks_at is not null and v_aa.due_at is not null
                   then v_aa.grade_locks_at + (p_due - v_aa.due_at) end;
    perform public.update_test_period(p_item_id, p_opens, coalesce(v_lock, p_due), v_aa.graded, v_aa.reference_sheet_ids,
                                      v_aa.results_release, v_aa.show_answers);
    update public.assessment_assignments aa set due_at = p_due, grade_locks_at = v_lock where aa.id = p_item_id;
  end if;
end;
$$;

-- As in 20261220120000, except quizzes and tests also take 'start_of_class'
-- (take-home, due at the start of that class).
create or replace function public.set_item_due_day(p_kind text, p_item_id uuid, p_due_day date, p_rule text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_role('teacher');
  v_class uuid;
  v_cal   public.school_calendars;
  v_m     record;
begin
  if p_kind = 'practice' then
    select a.class_id into v_class from public.assignments a where a.id = p_item_id and a.teacher_id = v_uid;
  elsif p_kind = 'lab' then
    select la.class_id into v_class from public.lab_assignments la where la.id = p_item_id and la.teacher_id = v_uid;
  elsif p_kind in ('quiz', 'test') then
    select aa.class_id into v_class from public.assessment_assignments aa where aa.id = p_item_id and aa.teacher_id = v_uid;
  end if;
  if v_class is null then
    perform private.deny();
  end if;
  if p_rule = 'exact' then
    perform private.set_rule_exact(p_kind, p_item_id);
    return jsonb_build_object('rule', 'exact');
  end if;
  if p_due_day is null
     or (p_kind in ('quiz', 'test') and (p_rule is null or p_rule not in ('end_of_class', 'start_of_class')))
     or (p_kind in ('practice', 'lab') and (p_rule is null or p_rule not in ('start_of_class', 'end_of_day'))) then
    raise exception 'mastery_lab: pick a day and a rule that fits' using errcode = '22023';
  end if;
  select * into v_cal from public.school_calendars sc where sc.id = private.class_calendar(v_class);
  if v_cal.id is null then
    raise exception 'mastery_lab: link this period to a school period first' using errcode = '22023';
  end if;
  if p_kind = 'practice' then
    update public.assignments a set due_day = p_due_day, due_rule = p_rule where a.id = p_item_id;
  elsif p_kind = 'lab' then
    update public.lab_assignments la set due_day = p_due_day, due_rule = p_rule where la.id = p_item_id;
  else
    update public.assessment_assignments aa set due_day = p_due_day, due_rule = p_rule where aa.id = p_item_id;
  end if;
  select m.* into v_m from private.calendar_moves(v_cal.id) m where m.kind = p_kind and m.item_id = p_item_id;
  if not found then
    return jsonb_build_object('rule', p_rule, 'state', 'same');
  end if;
  if v_m.state in ('move', 'earlier') then
    perform private.move_item(p_kind, p_item_id, v_m.new_opens_at, v_m.new_due_at,
                              'Due day set: ' || to_char(p_due_day, 'Mon FMDD'));
  end if;
  return jsonb_build_object('rule', p_rule, 'state', v_m.state, 'opens_at', v_m.new_opens_at, 'due_at', v_m.new_due_at);
end;
$$;


-- -----------------------------------------------------------------------------
-- 7. The sitting
-- -----------------------------------------------------------------------------

-- As in 20261218120000, plus the rich-text instructions (instructions_html,
-- falling back to the old plain text), one question at a time, going back,
-- how far the student has gone, and the period's calculator.
create or replace function private.attempt_state(p_attempt_id uuid, p_with_paper boolean)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
           'attempt_id', at.id,
           'status', at.status,
           'started_at', at.started_at,
           'deadline_at', at.deadline_at,
           'submitted_at', at.submitted_at,
           'time_multiplier', at.time_multiplier,
           'server_now', now(),
           'title', t.title,
           'kind', t.kind,
           'instructions', t.instructions,
           'instructions_html', t.instructions_html,
           'reference_sheet_ids', to_jsonb(aa.reference_sheet_ids),
           'calculator', aa.calculator,
           'one_at_a_time', t.one_at_a_time,
           'allow_back', t.allow_back,
           'furthest_position', at.furthest_position,
           'paper', case when p_with_paper and at.status = 'in_progress' then private.assessment_paper(at.id) end,
           'paused_at', at.paused_at,
           'paused_seconds', at.paused_seconds,
           'attempt_number', at.attempt_number,
           'attempts_allowed', coalesce((select s.attempts_allowed from public.assessment_student_settings s
                                          where s.assignment_id = at.assignment_id and s.student_id = at.student_id), 1))
    from public.assessment_attempts at
    join public.assessment_assignments aa on aa.id = at.assignment_id
    join public.assessments t on t.id = aa.assessment_id
   where at.id = p_attempt_id;
$$;

-- As in 20261218120000, plus: with one question at a time and no going back,
-- a question before the furthest one reached can't change.
create or replace function private.tg_assessment_answers_frozen()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if TG_OP = 'DELETE' then
    raise exception 'mastery_lab: answers are never deleted' using errcode = '42501';
  end if;
  if not exists (select 1 from public.assessment_attempts at
                  where at.id = new.attempt_id and at.status = 'in_progress') then
    raise exception 'mastery_lab: this attempt has been submitted' using errcode = '23514';
  end if;
  if exists (select 1 from public.assessment_attempts at
              where at.id = new.attempt_id and at.paused_at is not null) then
    raise exception 'mastery_lab: your teacher has paused this test' using errcode = '23514';
  end if;
  if TG_OP = 'UPDATE' and (new.attempt_id, new.student_id, new.question_id)
                          is distinct from (old.attempt_id, old.student_id, old.question_id) then
    raise exception 'mastery_lab: that column can''t change' using errcode = '42501';
  end if;
  if exists (select 1
               from public.assessment_attempts at
               join public.assessment_assignments aa on aa.id = at.assignment_id
               join public.assessments t on t.id = aa.assessment_id
               join public.assessment_attempt_items i on i.attempt_id = at.id and i.question_id = new.question_id
              where at.id = new.attempt_id and t.one_at_a_time and not t.allow_back
                and i.position < at.furthest_position) then
    raise exception 'mastery_lab: you''ve moved past that question' using errcode = '23514';
  end if;
  return new;
end;
$$;

-- The student moved to question p_position (one question at a time). Only
-- forward counts; returns the furthest position reached.
create function public.assessment_reached(p_attempt_id uuid, p_position integer)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
  v_at  public.assessment_attempts;
  v_max integer;
begin
  select * into v_at from public.assessment_attempts at
   where at.id = p_attempt_id and at.student_id = v_uid
   for no key update;
  if v_at.id is null then
    perform private.deny();
  end if;
  if v_at.status <> 'in_progress' or v_at.paused_at is not null then
    return v_at.furthest_position;
  end if;
  select max(i.position) into v_max from public.assessment_attempt_items i where i.attempt_id = v_at.id;
  if p_position is null or p_position < 1 or p_position > coalesce(v_max, 1) then
    raise exception 'mastery_lab: no such question' using errcode = '22023';
  end if;
  if p_position > v_at.furthest_position then
    update public.assessment_attempts at set furthest_position = p_position where at.id = v_at.id;
    return p_position;
  end if;
  return v_at.furthest_position;
end;
$$;

-- A wrong access code is logged for the live view, before any attempt
-- exists ('code_wrong'; reason 'locked' on the try that locks the student
-- out), and so is the teacher's "Let them try again" ('code_unlocked'): the
-- two kinds of event without an attempt. The code itself is never stored.
alter table public.assessment_events alter column attempt_id drop not null;
alter table public.assessment_events drop constraint assessment_events_kind_check;
alter table public.assessment_events add constraint assessment_events_kind_check check (kind in (
  'started', 'resumed', 'answered', 'left', 'returned', 'reference_opened', 'reference_closed', 'copy_blocked',
  'page_modified', 'fullscreen_unavailable', 'submitted', 'connection_lost',
  'time_added', 'paused', 'unpaused', 'reloaded', 'code_wrong', 'code_unlocked'));
alter table public.assessment_events add constraint assessment_events_attempt_check
  check (attempt_id is not null or kind in ('code_wrong', 'code_unlocked'));
create index assessment_events_code_tries_idx on public.assessment_events (assignment_id, student_id, id)
  where kind in ('code_wrong', 'code_unlocked');

-- Wrong codes since the teacher last let the student try again.
create function private.code_tries(p_assignment_id uuid, p_student_id uuid)
returns integer
language sql
stable
set search_path = ''
as $$
  select count(*)::integer from public.assessment_events ev
   where ev.assignment_id = p_assignment_id and ev.student_id = p_student_id and ev.kind = 'code_wrong'
     and ev.id > coalesce((select max(u.id) from public.assessment_events u
                            where u.assignment_id = p_assignment_id and u.student_id = p_student_id
                              and u.kind = 'code_unlocked'), 0);
$$;

-- Locked out: the period locks after N wrong codes and the student has made
-- N since the teacher last let them try again. No time unlocks it.
create function private.code_locked(p_assignment_id uuid, p_student_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce((select aa.code_lock_after is not null
                          and private.code_tries(aa.id, p_student_id) >= aa.code_lock_after
                     from public.assessment_assignments aa where aa.id = p_assignment_id), false);
$$;

-- "Let them try again" (live view and Results): the teacher unlocks one
-- student in one period; their count of wrong codes starts again. Logged.
create function public.let_student_try_code_again(p_assignment_id uuid, p_student_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_aa  public.assessment_assignments;
begin
  select * into v_aa from public.assessment_assignments aa where aa.id = p_assignment_id and aa.teacher_id = v_uid;
  if v_aa.id is null or not exists (select 1 from public.class_enrollments e
                                     where e.class_id = v_aa.class_id and e.student_id = p_student_id) then
    perform private.deny();
  end if;
  insert into public.assessment_events (attempt_id, assignment_id, student_id, kind, detail)
  values (null, v_aa.id, p_student_id, 'code_unlocked', jsonb_build_object('by', 'teacher'));
end;
$$;

-- Who is locked out, for Results: one row per locked student and period.
create function public.assessment_code_locks(p_assessment_id uuid)
returns table (assignment_id uuid, student_id uuid)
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
  return query
    select distinct ev.assignment_id, ev.student_id
      from public.assessment_assignments aa
      join public.assessment_events ev on ev.assignment_id = aa.id and ev.kind = 'code_wrong'
     where aa.assessment_id = p_assessment_id and aa.teacher_id = v_uid and aa.code_lock_after is not null
       and private.code_locked(aa.id, ev.student_id);
end;
$$;

-- As in 20261218120000, plus the access code: a new attempt needs it when
-- the test has one (typed exactly, case included). Resuming an attempt in progress
-- doesn't. One more argument (optional), so the old one is dropped.
--
-- Wrong codes: each is logged ('code_wrong', no code). With "Lock after N
-- wrong codes" on for the period, the Nth locks the student out until the
-- teacher lets them try again (every try is refused, even the right code).
-- With it off, each wrong code is answered after a 2-second wait, so a
-- script can't run through codes (the student's tries already queue on the
-- advisory lock below). The wait comes first, holding only that student's
-- own advisory lock: before closing expired attempts (which locks and
-- grades other students' rows) and before any write, so no other student's
-- start or save waits on it. The wrong try is logged after the wait.
-- A wrong or refused code returns
-- {"code_error": "...", "code_locked": bool} instead of raising, so the log
-- row stays.
drop function public.start_assessment_attempt(uuid);
create function public.start_assessment_attempt(p_assignment_id uuid, p_access_code text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := private.require_role('student');
  v_aa      public.assessment_assignments;
  v_test    public.assessments;
  v_at      public.assessment_attempts;
  v_allowed integer;
  v_mult    numeric;
  v_limit   integer;
  v_close   timestamptz;
  v_code    text;
  v_tries   integer;
begin
  select aa.* into v_aa
    from public.assessment_assignments aa
    join public.class_enrollments e on e.class_id = aa.class_id and e.student_id = v_uid and e.status = 'active'
   where aa.id = p_assignment_id;
  if v_aa.id is null then
    perform private.deny();
  end if;
  perform pg_advisory_xact_lock(hashtextextended('assessment_attempt:' || v_aa.id || ':' || v_uid, 0));

  -- The wrong-code wait (lock setting off), read-only and before anything
  -- shared is locked: a code is set and this one doesn't match, and the
  -- student has no attempt to resume and may start one.
  if v_aa.code_lock_after is null
     and nullif(btrim(coalesce(p_access_code, '')), '') is not null
     and exists (select 1 from public.assessment_assignments aa2
                   join public.assessment_access_codes c on c.assessment_id = aa2.assessment_id
                  where aa2.id = v_aa.id and c.code is distinct from btrim(p_access_code))
     and not exists (select 1 from public.assessment_attempts at
                      where at.assignment_id = v_aa.id and at.student_id = v_uid and at.status = 'in_progress'
                        and ((at.paused_at is null and at.deadline_at + interval '10 seconds' >= now())
                             or (at.paused_at is not null
                                 and now() <= private.test_student_close_at(v_aa.id, v_uid) + interval '24 hours')))
     and coalesce((select max(at.attempt_number) from public.assessment_attempts at
                    where at.assignment_id = v_aa.id and at.student_id = v_uid), 0)
         < coalesce((select s.attempts_allowed from public.assessment_student_settings s
                      where s.assignment_id = v_aa.id and s.student_id = v_uid), 1) then
    perform pg_sleep(2);
  end if;

  perform private.close_expired_assessment_attempts(v_aa.id);

  select * into v_at from public.assessment_attempts at
   where at.assignment_id = v_aa.id and at.student_id = v_uid
   order by at.attempt_number desc limit 1;
  if v_at.id is not null and v_at.status = 'in_progress' then
    -- A reload (section 11): the page's "left" as it unloaded came within
    -- the last 5 seconds. Otherwise they opened it again.
    insert into public.assessment_events (attempt_id, assignment_id, student_id, kind)
    values (v_at.id, v_aa.id, v_uid,
            case when private.assessment_reload_left(v_at.id) is not null then 'reloaded' else 'resumed' end);
    return private.attempt_state(v_at.id, true);
  end if;
  v_allowed := coalesce((select s.attempts_allowed from public.assessment_student_settings s
                          where s.assignment_id = v_aa.id and s.student_id = v_uid), 1);
  if v_at.id is not null and v_at.attempt_number >= v_allowed then
    return private.attempt_state(v_at.id, false);
  end if;

  select * into v_test from public.assessments t where t.id = v_aa.assessment_id;
  if v_aa.archived_at is not null or v_test.archived_at is not null or v_test.status <> 'published'
     or exists (select 1 from public.classes c where c.id = v_aa.class_id and c.archived_at is not null) then
    perform private.deny();
  end if;
  if now() < private.test_student_opens_at(v_aa.id, v_uid) then
    raise exception 'mastery_lab: this test hasn''t opened yet' using errcode = '22023';
  end if;
  v_close := private.test_student_close_at(v_aa.id, v_uid);
  if now() >= v_close then
    raise exception 'mastery_lab: this test has closed' using errcode = '22023';
  end if;
  select c.code into v_code from public.assessment_access_codes c where c.assessment_id = v_test.id;
  if v_code is not null then
    v_tries := private.code_tries(v_aa.id, v_uid);
    if v_aa.code_lock_after is not null and v_tries >= v_aa.code_lock_after then
      return jsonb_build_object('code_error', 'Ask your teacher to let you in.', 'code_locked', true);
    end if;
    if nullif(btrim(coalesce(p_access_code, '')), '') is null then
      return jsonb_build_object('code_error', 'Enter the access code your teacher gives you.', 'code_locked', false);
    end if;
    if btrim(p_access_code) is distinct from v_code then
      insert into public.assessment_events (attempt_id, assignment_id, student_id, kind, detail)
      values (null, v_aa.id, v_uid, 'code_wrong',
              case when v_aa.code_lock_after is not null and v_tries + 1 >= v_aa.code_lock_after
                   then jsonb_build_object('reason', 'locked') else '{}'::jsonb end);
      if v_aa.code_lock_after is not null and v_tries + 1 >= v_aa.code_lock_after then
        return jsonb_build_object('code_error', 'Ask your teacher to let you in.', 'code_locked', true);
      end if;
      return jsonb_build_object('code_error', 'That access code isn''t right.', 'code_locked', false);
    end if;
  end if;

  v_mult := private.test_student_multiplier(v_aa.id, v_uid);
  v_limit := v_test.time_limit_minutes + private.test_extra_minutes(v_test.time_limit_minutes, v_mult);

  insert into public.assessment_attempts (
    assignment_id, class_id, teacher_id, student_id, attempt_number, deadline_at, time_multiplier)
  values (v_aa.id, v_aa.class_id, v_aa.teacher_id, v_uid, coalesce(v_at.attempt_number, 0) + 1,
          least(now() + make_interval(mins => v_limit), v_close), v_mult)
  returning * into v_at;

  perform private.build_assessment_paper(v_at.id, v_uid, v_test);
  insert into public.assessment_events (attempt_id, assignment_id, student_id, kind, detail)
  values (v_at.id, v_aa.id, v_uid, 'started',
          case when v_at.attempt_number > 1 then jsonb_build_object('attempt_number', v_at.attempt_number)
               else '{}'::jsonb end);
  return private.attempt_state(v_at.id, true);
end;
$$;

-- As in 20261218120000, plus wrong access codes and "Let them try again"
-- ('code_wrong', 'code_unlocked': no attempt) in the log, and whether each
-- student is locked out.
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
                                 where an.attempt_id = at.id and an.choice_id is not null),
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

-- Whether the student's test needs a code to start (never the code itself).
create function public.assessment_needs_code(p_assignment_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
begin
  if not exists (select 1 from public.assessment_assignments aa
                   join public.class_enrollments e on e.class_id = aa.class_id and e.student_id = v_uid and e.status = 'active'
                  where aa.id = p_assignment_id) then
    perform private.deny();
  end if;
  return exists (select 1 from public.assessment_assignments aa
                   join public.assessment_access_codes c on c.assessment_id = aa.assessment_id
                  where aa.id = p_assignment_id);
end;
$$;


-- -----------------------------------------------------------------------------
-- 8. Teacher-facing wording: teachers see "assessment" (§17). Each function
--    below is its latest version with only its messages changed; the
--    messages students see ("this test has closed") stay as they were.
-- -----------------------------------------------------------------------------

-- private.check_test_period_settings: as in 20261218120000, the teacher's messages say "assessment".
create or replace function private.check_test_period_settings(
  p_opens_at timestamptz, p_closes_at timestamptz, p_graded boolean,
  p_sheets text[], p_release text, p_show_answers boolean)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_opens_at is null or p_graded is null or p_release is null or p_show_answers is null then
    raise exception 'mastery_lab: opens, graded and when students see results are required' using errcode = '22023';
  end if;
  if p_closes_at <= p_opens_at then
    raise exception 'mastery_lab: an assessment must close after it opens' using errcode = '22023';
  end if;
  if p_release not in ('on_submit', 'after_close', 'manual') then
    raise exception 'mastery_lab: unknown results setting' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(coalesce(p_sheets, '{}')) s where s is null or s !~ '^[a-z0-9-]{1,40}$')
     or cardinality(coalesce(p_sheets, '{}')) > 20 then
    raise exception 'mastery_lab: unknown reference sheet' using errcode = '22023';
  end if;
end;
$$;

-- private.lock_student_settings: as in 20261218120000, the teacher's messages say "assessment".
create or replace function private.lock_student_settings(p_assignment_id uuid, p_student_id uuid, p_uid uuid)
returns public.assessment_student_settings
language plpgsql
set search_path = ''
as $$
declare
  v_aa public.assessment_assignments;
  v_s  public.assessment_student_settings;
begin
  select * into v_aa from public.assessment_assignments aa
   where aa.id = p_assignment_id and aa.teacher_id = p_uid;
  if v_aa.id is null
     or not exists (select 1 from public.class_enrollments e
                     where e.class_id = v_aa.class_id and e.student_id = p_student_id and e.status = 'active') then
    perform private.deny();
  end if;
  if v_aa.archived_at is not null then
    raise exception 'mastery_lab: this assessment is archived in that period' using errcode = '22023';
  end if;
  insert into public.assessment_student_settings (assignment_id, class_id, teacher_id, student_id)
  values (v_aa.id, v_aa.class_id, v_aa.teacher_id, p_student_id)
  on conflict (assignment_id, student_id) do nothing;
  select * into v_s from public.assessment_student_settings s
   where s.assignment_id = v_aa.id and s.student_id = p_student_id
   for no key update;
  return v_s;
end;
$$;

-- private.test_items_problem: as in 20261216120000, the teacher's messages say "assessment".
create or replace function private.test_items_problem(p_assessment_id uuid)
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_block record;
begin
  if not exists (select 1 from public.assessment_items i where i.assessment_id = p_assessment_id) then
    return 'an assessment needs at least one question';
  end if;
  if exists (select 1 from public.assessment_items i join public.questions q on q.id = i.question_id
              where i.assessment_id = p_assessment_id and q.status = 'draft') then
    return 'a draft question is on this assessment';
  end if;
  for v_block in select i.objective_id, i.draw_count from public.assessment_items i
                  where i.assessment_id = p_assessment_id and i.kind = 'random' loop
    if (select count(*) from private.random_pool(p_assessment_id, v_block.objective_id)) < v_block.draw_count then
      return 'a random block asks for more questions than its skill has';
    end if;
  end loop;
  return null;
end;
$$;

-- private.tg_assessment_assignments_same_class: as in 20261216120000, the teacher's messages say "assessment".
create or replace function private.tg_assessment_assignments_same_class()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select c.course_id from public.classes c where c.id = new.class_id)
     is distinct from (select a.course_id from public.activities a where a.assessment_id = new.assessment_id) then
    raise exception 'mastery_lab: an assessment can only be assigned to periods of its own class'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

-- public.allow_another_attempt: as in 20261218120000, the teacher's messages say "assessment".
create or replace function public.allow_another_attempt(
  p_assignment_id uuid,
  p_student_id uuid,
  p_opens_at timestamptz default null,
  p_closes_at timestamptz default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_role('teacher');
  v_s     public.assessment_student_settings;
  v_used  integer;
begin
  if (p_opens_at is null) <> (p_closes_at is null) then
    raise exception 'mastery_lab: give both the open and close time, or neither' using errcode = '22023';
  end if;
  if p_closes_at is not null and (p_closes_at <= p_opens_at or p_closes_at <= now()) then
    raise exception 'mastery_lab: the window must close after it opens, and in the future' using errcode = '22023';
  end if;
  v_s := private.lock_student_settings(p_assignment_id, p_student_id, v_uid);
  perform private.close_expired_assessment_attempts(p_assignment_id);
  if exists (select 1 from public.assessment_attempts at
              where at.assignment_id = p_assignment_id and at.student_id = p_student_id and at.status = 'in_progress') then
    raise exception 'mastery_lab: this student is still taking the assessment' using errcode = '23514';
  end if;
  select coalesce(max(at.attempt_number), 0) into v_used from public.assessment_attempts at
   where at.assignment_id = p_assignment_id and at.student_id = p_student_id;
  if v_used = 0 then
    raise exception 'mastery_lab: this student hasn''t taken the assessment yet' using errcode = '23514';
  end if;
  if v_used >= 10 then
    raise exception 'mastery_lab: at most 10 attempts' using errcode = '23514';
  end if;

  update public.assessment_student_settings s
     set attempts_allowed = v_used + 1,
         opens_at = coalesce(p_opens_at, s.opens_at),
         closes_at = coalesce(p_closes_at, s.closes_at),
         updated_at = now()
   where s.assignment_id = p_assignment_id and s.student_id = p_student_id;
  if now() >= private.test_student_close_at(p_assignment_id, p_student_id) then
    raise exception 'mastery_lab: the assessment has closed for this student: set a window for the new attempt'
      using errcode = '22023';
  end if;
  insert into public.assessment_assignment_changes (assignment_id, teacher_id, student_id, kind, before, after, changed_by)
  values (p_assignment_id, v_uid, p_student_id, 'another_attempt',
          jsonb_build_object('attempts_allowed', v_s.attempts_allowed, 'opens_at', v_s.opens_at, 'closes_at', v_s.closes_at),
          jsonb_build_object('attempts_allowed', v_used + 1, 'opens_at', coalesce(p_opens_at, v_s.opens_at),
                             'closes_at', coalesce(p_closes_at, v_s.closes_at)),
          v_uid);
end;
$$;

-- public.assign_test: as in 20261216120000, the teacher's messages say "assessment".
create or replace function public.assign_test(
  p_assessment_id uuid,
  p_class_id uuid,
  p_opens_at timestamptz,
  p_closes_at timestamptz,
  p_graded boolean,
  p_reference_sheet_ids text[],
  p_results_release text,
  p_show_answers boolean
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := private.require_role('teacher');
  v_test    public.assessments;
  v_id      uuid;
  v_problem text;
begin
  v_test := private.lock_own_test(p_assessment_id, v_uid);
  if not exists (select 1 from public.classes c where c.id = p_class_id and c.teacher_id = v_uid) then
    perform private.deny();
  end if;
  perform 1 from public.classes c where c.id = p_class_id for share;
  perform private.check_test_period_settings(p_opens_at, p_closes_at, p_graded, p_reference_sheet_ids,
                                             p_results_release, p_show_answers);
  if p_closes_at <= now() then
    raise exception 'mastery_lab: the close time has passed' using errcode = '22023';
  end if;
  if exists (select 1 from public.classes c where c.id = p_class_id and c.archived_at is not null) then
    raise exception 'mastery_lab: that period is archived' using errcode = '22023';
  end if;
  if v_test.archived_at is not null then
    raise exception 'mastery_lab: this assessment is archived' using errcode = '22023';
  end if;
  if v_test.status <> 'published' then
    raise exception 'mastery_lab: publish the assessment before assigning it' using errcode = '22023';
  end if;
  v_problem := private.test_items_problem(v_test.id);
  if v_problem is not null then
    raise exception 'mastery_lab: %', v_problem using errcode = '23514';
  end if;
  if exists (select 1 from public.assessment_assignments aa
              where aa.assessment_id = v_test.id and aa.class_id = p_class_id) then
    raise exception 'mastery_lab: this assessment is already assigned to that period' using errcode = '23505';
  end if;

  insert into public.assessment_assignments (
    teacher_id, assessment_id, class_id, opens_at, closes_at, graded, reference_sheet_ids, results_release, show_answers)
  values (v_uid, v_test.id, p_class_id, p_opens_at, p_closes_at, p_graded, coalesce(p_reference_sheet_ids, '{}'),
          p_results_release, p_show_answers)
  returning id into v_id;
  return v_id;
end;
$$;

-- public.close_test_period_now: as in 20261218120000, the teacher's messages say "assessment".
create or replace function public.close_test_period_now(p_assignment_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_aa  public.assessment_assignments;
  v_n   integer;
begin
  select * into v_aa from public.assessment_assignments aa
   where aa.id = p_assignment_id and aa.teacher_id = v_uid;
  if v_aa.id is null then
    perform private.deny();
  end if;
  perform 1 from public.classes c where c.id = v_aa.class_id for share;
  select * into v_aa from public.assessment_assignments aa where aa.id = p_assignment_id for no key update;
  if v_aa.archived_at is not null then
    raise exception 'mastery_lab: this assessment is archived in that period' using errcode = '22023';
  end if;
  if v_aa.opens_at >= now() then
    raise exception 'mastery_lab: this assessment hasn''t opened yet' using errcode = '23514';
  end if;
  if v_aa.closes_at <= now() then
    raise exception 'mastery_lab: this assessment has already closed' using errcode = '23514';
  end if;
  insert into public.assessment_assignment_changes (assignment_id, teacher_id, kind, before, after, changed_by)
  values (v_aa.id, v_uid, 'closes_at', to_jsonb(v_aa.closes_at),
          jsonb_build_object('closes_at', now(), 'closed_now', true), v_uid);
  update public.assessment_assignments aa set closes_at = now() where aa.id = v_aa.id;
  v_n := private.end_attempts_at_close(v_aa.id);
  return jsonb_build_object('closes_at', now(), 'submitted', v_n);
end;
$$;

-- public.create_test_question: as in 20261216120000, the teacher's messages say "assessment".
create or replace function public.create_test_question(
  p_assessment_id uuid,
  p_objective_id uuid,
  p_prompt text,
  p_choices text[],
  p_correct_index integer,
  p_explanation text,
  p_points numeric,
  p_shuffle_choices boolean default true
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
  insert into public.questions (teacher_id, objective_id, prompt, status, shuffle_choices)
  values (v_uid, v_obj, btrim(p_prompt), 'draft', coalesce(p_shuffle_choices, true))
  returning id into v_id;
  perform private.write_question_children(v_id, p_choices, p_correct_index, p_explanation);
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

-- public.set_test_items: as in 20261216120000, the teacher's messages say "assessment".
create or replace function public.set_test_items(p_assessment_id uuid, p_items jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_role('teacher');
  v_test   public.assessments;
  v_act    public.activities;
  v_item   jsonb;
  v_pos    integer := 0;
  v_points numeric;
  v_obj    uuid;
  v_q      uuid;
begin
  v_test := private.lock_own_test(p_assessment_id, v_uid);
  v_act := private.test_activity(v_test.id);
  perform private.lock_own_course(v_act.course_id, v_uid);
  if private.test_has_attempts(v_test.id) then
    raise exception 'mastery_lab: students have started this assessment, so its questions can''t change'
      using errcode = '23514';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 200 then
    raise exception 'mastery_lab: items must be an array of at most 200' using errcode = '22023';
  end if;

  delete from public.assessment_items i where i.assessment_id = v_test.id;
  for v_item in select value from jsonb_array_elements(p_items) loop
    v_pos := v_pos + 1;
    v_points := coalesce((v_item->>'points')::numeric, 1);
    if v_item->>'kind' = 'question' then
      v_q := (v_item->>'question_id')::uuid;
      select q.objective_id into v_obj from public.questions q
       where q.id = v_q and q.teacher_id = v_uid and q.status <> 'archived';
      if v_obj is null
         or not (v_obj = v_test.test_only_objective_id
                 or (not private.is_test_only_skill(v_obj) and private.skill_in_course(v_obj, v_act.course_id))) then
        perform private.deny();
      end if;
      insert into public.assessment_items (assessment_id, teacher_id, position, kind, question_id, points)
      values (v_test.id, v_uid, v_pos, 'question', v_q, v_points);
    elsif v_item->>'kind' = 'random' then
      v_obj := (v_item->>'objective_id')::uuid;
      if v_obj is null or private.is_test_only_skill(v_obj)
         or not exists (select 1 from public.learning_objectives lo where lo.id = v_obj and lo.teacher_id = v_uid)
         or not private.skill_in_course(v_obj, v_act.course_id) then
        perform private.deny();
      end if;
      insert into public.assessment_items (assessment_id, teacher_id, position, kind, objective_id, draw_count, points)
      values (v_test.id, v_uid, v_pos, 'random', v_obj, (v_item->>'count')::integer, v_points);
    else
      raise exception 'mastery_lab: an item is a question or a random block' using errcode = '22023';
    end if;
  end loop;

  -- A published test must stay publishable.
  if v_test.status = 'published' and private.test_items_problem(v_test.id) is not null then
    raise exception 'mastery_lab: %', private.test_items_problem(v_test.id) using errcode = '23514';
  end if;
  update public.assessments t set updated_at = now() where t.id = v_test.id;
end;
$$;

-- public.dismiss_attention: as in 20261216120000, the teacher's messages say "assessment".
create or replace function public.dismiss_attention(
  p_student_id uuid,
  p_kind text,
  p_assignment_id uuid,
  p_class_id uuid,
  p_lab_assignment_id uuid default null,
  p_assessment_assignment_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  if p_kind = 'missing' and p_class_id is null
     and num_nonnulls(p_assignment_id, p_lab_assignment_id, p_assessment_assignment_id) = 1 then
    if p_assignment_id is not null and not exists (
      select 1 from public.assignments a
      join public.class_enrollments e on e.class_id = a.class_id and e.student_id = p_student_id
      where a.id = p_assignment_id and a.teacher_id = v_uid
    ) then
      perform private.deny();
    end if;
    if p_lab_assignment_id is not null and not exists (
      select 1 from public.lab_assignments la
      join public.class_enrollments e on e.class_id = la.class_id and e.student_id = p_student_id
      where la.id = p_lab_assignment_id and la.teacher_id = v_uid
    ) then
      perform private.deny();
    end if;
    if p_assessment_assignment_id is not null and not exists (
      select 1 from public.assessment_assignments aa
      join public.class_enrollments e on e.class_id = aa.class_id and e.student_id = p_student_id
      where aa.id = p_assessment_assignment_id and aa.teacher_id = v_uid
    ) then
      perform private.deny();
    end if;
  elsif p_kind = 'inactive' and p_class_id is not null
        and num_nonnulls(p_assignment_id, p_lab_assignment_id, p_assessment_assignment_id) = 0 then
    if not exists (
      select 1 from public.classes c
      join public.class_enrollments e on e.class_id = c.id and e.student_id = p_student_id
      where c.id = p_class_id and c.teacher_id = v_uid
    ) then
      perform private.deny();
    end if;
  else
    raise exception 'mastery_lab: dismiss missing with a practice, a lab or an assessment, or inactive with a period'
      using errcode = '22023';
  end if;

  insert into public.attention_dismissals (
    teacher_id, student_id, kind, assignment_id, class_id, lab_assignment_id, assessment_assignment_id)
  values (v_uid, p_student_id, p_kind, p_assignment_id, p_class_id, p_lab_assignment_id, p_assessment_assignment_id);
end;
$$;

-- public.remove_test: as in 20261216120000, the teacher's messages say "assessment".
create or replace function public.remove_test(p_assessment_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('teacher');
  v_test public.assessments;
  v_act  public.activities;
begin
  v_test := private.lock_own_test(p_assessment_id, v_uid);
  v_act := private.test_activity(v_test.id);
  perform private.lock_own_course(v_act.course_id, v_uid);
  if exists (select 1 from public.assessment_assignments aa where aa.assessment_id = v_test.id) then
    raise exception 'mastery_lab: this assessment has been assigned; archive it instead' using errcode = '23514';
  end if;
  delete from public.assessment_question_holds h where h.assessment_id = v_test.id;
  delete from public.assessment_items i where i.assessment_id = v_test.id;
  delete from public.activities a where a.id = v_act.id;
  delete from public.assessments t where t.id = v_test.id;
  perform private.allow_test_writes();
  update public.learning_objectives lo set archived_at = now()
   where lo.id = v_test.test_only_objective_id and lo.archived_at is null;
  perform private.renumber_activities(v_act.course_id, v_act.unit_id);
end;
$$;

-- public.set_test_student_time: as in 20261218120000, the teacher's messages say "assessment".
create or replace function public.set_test_student_time(p_assignment_id uuid, p_student_id uuid, p_multiplier numeric)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_s   public.assessment_student_settings;
begin
  if p_multiplier is not null
     and not (p_multiplier between 1.00 and 3.00 and p_multiplier * 4 = trunc(p_multiplier * 4)) then
    raise exception 'mastery_lab: extra time is none, or 1.25× to 3× in quarters' using errcode = '22023';
  end if;
  v_s := private.lock_student_settings(p_assignment_id, p_student_id, v_uid);
  if exists (select 1 from public.assessment_attempts at
              where at.assignment_id = p_assignment_id and at.student_id = p_student_id and at.status = 'in_progress') then
    raise exception 'mastery_lab: this student is taking the assessment now: use Add time' using errcode = '23514';
  end if;
  if v_s.time_multiplier is not distinct from p_multiplier then
    return;
  end if;
  update public.assessment_student_settings s set time_multiplier = p_multiplier, updated_at = now()
   where s.assignment_id = p_assignment_id and s.student_id = p_student_id;
  insert into public.assessment_assignment_changes (assignment_id, teacher_id, student_id, kind, before, after, changed_by)
  values (p_assignment_id, v_uid, p_student_id, 'student_time',
          jsonb_build_object('time_multiplier', v_s.time_multiplier),
          jsonb_build_object('time_multiplier', p_multiplier), v_uid);
end;
$$;

-- public.update_test_period: as in 20261218120000, the teacher's messages say "assessment".
create or replace function public.update_test_period(
  p_assignment_id uuid,
  p_opens_at timestamptz,
  p_closes_at timestamptz,
  p_graded boolean,
  p_reference_sheet_ids text[],
  p_results_release text,
  p_show_answers boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('teacher');
  v_aa   public.assessment_assignments;
  v_open boolean;
begin
  select * into v_aa from public.assessment_assignments aa
   where aa.id = p_assignment_id and aa.teacher_id = v_uid;
  if v_aa.id is null then
    perform private.deny();
  end if;
  perform 1 from public.classes c where c.id = v_aa.class_id for share;
  select * into v_aa from public.assessment_assignments aa where aa.id = p_assignment_id for no key update;
  perform private.check_test_period_settings(p_opens_at, p_closes_at, p_graded, p_reference_sheet_ids,
                                             p_results_release, p_show_answers);
  if v_aa.archived_at is not null then
    raise exception 'mastery_lab: this assessment is archived in that period' using errcode = '22023';
  end if;
  v_open := v_aa.opens_at <= now();
  if v_open and (p_opens_at is distinct from v_aa.opens_at
                 or coalesce(p_reference_sheet_ids, '{}') is distinct from v_aa.reference_sheet_ids) then
    raise exception 'mastery_lab: the assessment has opened, so only its close time and results settings can change'
      using errcode = '23514';
  end if;
  if v_open and p_closes_at < v_aa.closes_at then
    raise exception 'mastery_lab: the assessment has opened, so its close time can only move later' using errcode = '23514';
  end if;
  if v_open and v_aa.closes_at is null and p_closes_at <= now() then
    raise exception 'mastery_lab: the close time has passed (use Close now to close it now)' using errcode = '23514';
  end if;
  if p_graded is distinct from v_aa.graded
     and exists (select 1 from public.assessment_attempts at where at.assignment_id = v_aa.id) then
    raise exception 'mastery_lab: students have started this assessment, so graded or not can''t change'
      using errcode = '23514';
  end if;

  if v_open and p_closes_at is distinct from v_aa.closes_at then
    insert into public.assessment_assignment_changes (assignment_id, teacher_id, kind, before, after, changed_by)
    values (v_aa.id, v_uid, 'closes_at', to_jsonb(v_aa.closes_at), to_jsonb(p_closes_at), v_uid);
  end if;
  if v_open and (p_graded, p_results_release, p_show_answers)
                is distinct from (v_aa.graded, v_aa.results_release, v_aa.show_answers) then
    insert into public.assessment_assignment_changes (assignment_id, teacher_id, kind, before, after, changed_by)
    values (v_aa.id, v_uid, 'settings',
            jsonb_build_object('graded', v_aa.graded, 'results_release', v_aa.results_release, 'show_answers', v_aa.show_answers),
            jsonb_build_object('graded', p_graded, 'results_release', p_results_release, 'show_answers', p_show_answers),
            v_uid);
  end if;

  update public.assessment_assignments aa
     set opens_at = p_opens_at, closes_at = p_closes_at, graded = p_graded,
         reference_sheet_ids = coalesce(p_reference_sheet_ids, '{}'),
         results_release = p_results_release, show_answers = p_show_answers
   where aa.id = v_aa.id;
  if v_open and v_aa.closes_at is null and p_closes_at is not null then
    perform private.end_attempts_at_close(v_aa.id);
  end if;
end;
$$;


-- The hidden skill of "Only on this assessment" questions: new ones get that
-- name, and existing ones are renamed (teachers see it in Results).
create or replace function public.create_test(p_course_id uuid, p_unit_id uuid, p_title text, p_kind text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_role('teacher');
  v_skill  uuid;
  v_id     uuid;
begin
  perform private.lock_own_course(p_course_id, v_uid);
  perform private.require_unit_in_course(p_unit_id, p_course_id);
  if p_kind is null or p_kind not in ('quiz', 'test') then
    raise exception 'mastery_lab: an assessment is a quiz or a test' using errcode = '22023';
  end if;

  perform private.allow_test_writes();
  insert into public.learning_objectives (teacher_id, title, course_id, unit_id, position, kind)
  values (v_uid, 'Only on this assessment', p_course_id, null, 1, 'test_only')
  returning id into v_skill;

  insert into public.assessments (teacher_id, title, kind, test_only_objective_id)
  values (v_uid, btrim(p_title), p_kind, v_skill)
  returning id into v_id;

  insert into public.activities (teacher_id, course_id, unit_id, position, kind, assessment_id)
  values (v_uid, p_course_id, p_unit_id,
          coalesce((select max(a.position) from public.activities a
                     where a.course_id = p_course_id and a.unit_id is not distinct from p_unit_id), 0) + 1,
          'test', v_id);
  return v_id;
end;
$$;

select private.allow_test_writes();
update public.learning_objectives lo set title = 'Only on this assessment'
 where lo.kind = 'test_only' and lo.title = 'Only on this test';

-- -----------------------------------------------------------------------------
-- 9. Privileges
-- -----------------------------------------------------------------------------

revoke all on public.assessment_access_codes from anon, authenticated, service_role;
grant select on public.assessment_access_codes to authenticated;

revoke all on function
  private.tg_assessment_assignments_due(),
  private.apply_test_defaults(uuid, jsonb),
  private.test_counts_in_grades(uuid),
  private.tg_activities_test_graded(),
  private.period_settings(uuid, jsonb, jsonb),
  private.check_period_dates(timestamptz, timestamptz, timestamptz, text, date, text),
  public.new_assessment(uuid, uuid),
  public.save_assessment_settings(uuid, jsonb),
  public.set_assessment_access_code(uuid, text),
  public.copy_settings_to_periods(uuid, uuid[]),
  public.assign_assessment(uuid, uuid, timestamptz, timestamptz, timestamptz, text, date, text, jsonb),
  public.save_assessment_period(uuid, timestamptz, timestamptz, timestamptz, text, date, text, jsonb),
  public.assessment_reached(uuid, integer),
  public.start_assessment_attempt(uuid, text),
  public.assessment_needs_code(uuid),
  private.code_tries(uuid, uuid),
  private.code_locked(uuid, uuid),
  public.let_student_try_code_again(uuid, uuid),
  public.assessment_code_locks(uuid)
from public, anon, authenticated, service_role;

grant execute on function
  public.new_assessment(uuid, uuid),
  public.save_assessment_settings(uuid, jsonb),
  public.set_assessment_access_code(uuid, text),
  public.copy_settings_to_periods(uuid, uuid[]),
  public.assign_assessment(uuid, uuid, timestamptz, timestamptz, timestamptz, text, date, text, jsonb),
  public.save_assessment_period(uuid, timestamptz, timestamptz, timestamptz, text, date, text, jsonb),
  public.assessment_reached(uuid, integer),
  public.start_assessment_attempt(uuid, text),
  public.assessment_needs_code(uuid),
  public.let_student_try_code_again(uuid, uuid),
  public.assessment_code_locks(uuid)
to authenticated;
