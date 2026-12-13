-- Builder step 10: printing assessments (docs/one-page-builder-design.md §11).
--
--   1. print_sets and print_versions: every print is saved (each version's
--      seed and its paper: questions, choice order and points), so any
--      version's copy or key can be printed again later.
--   2. create_print_set: draws the versions. "Same version for everyone" is
--      one copy (count 1) of one version in the teacher's order (random blocks drawn once); "a
--      different version on every copy" shuffles questions and choices on
--      every version (choices only where the question allows it) and draws
--      random blocks again for each. Printed questions count as issued,
--      like questions on an online paper (draft questions print but stay
--      drafts).
--   3. Paper scores: record_paper_score saves a student's typed total as a
--      submitted attempt with no online paper (assessment_attempts.paper),
--      scored at that percent, with a score override noting
--      "Paper, version 7" so Results shows where the score came from.
--
-- Printing is allowed any time, drafts included. Not audited, like the other
-- builder settings.

-- -----------------------------------------------------------------------------
-- 1. Print sets
-- -----------------------------------------------------------------------------

create table public.print_sets (
  id             uuid primary key default gen_random_uuid(),
  assessment_id  uuid not null references public.assessments (id) on delete cascade,
  teacher_id     uuid not null references public.profiles (id) on delete restrict,
  created_at     timestamptz not null default now(),
  -- same: one copy, version 1 (more come from the printer's own dialog);
  -- versions: copy n is version n.
  mode           text not null check (mode in ('same', 'versions')),
  -- 1 (same) or the number of versions (versions).
  count          integer not null check (count between 1 and 200),
  -- What goes on each copy and which keys: see private.clean_print_options.
  options        jsonb not null default '{}'::jsonb
);
create index print_sets_assessment_idx on public.print_sets (assessment_id, created_at desc);

create table public.print_versions (
  set_id   uuid not null references public.print_sets (id) on delete cascade,
  number   integer not null check (number >= 1),
  -- The setseed() value the draw used (the paper below is what counts).
  seed     double precision not null check (seed between -1 and 1),
  -- [{item_id, question_id, choices: [choice ids in print order], points}] in print order.
  paper    jsonb not null check (jsonb_typeof(paper) = 'array'),
  primary key (set_id, number)
);

create trigger print_sets_append_only
  before update on public.print_sets
  for each row execute function private.tg_append_only();
create trigger print_versions_append_only
  before update or delete on public.print_versions
  for each row when (pg_trigger_depth() = 0) execute function private.tg_append_only();

alter table public.print_sets enable row level security;
alter table public.print_versions enable row level security;

create policy print_sets_select on public.print_sets
  for select to authenticated
  using (teacher_id = (select auth.uid()));
create policy print_versions_select on public.print_versions
  for select to authenticated
  using (exists (select 1 from public.print_sets s where s.id = print_versions.set_id and s.teacher_id = (select auth.uid())));

-- What goes on each copy (all on unless turned off) and the keys.
create function private.clean_print_options(p_options jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_in  jsonb := coalesce(p_options, '{}'::jsonb);
  v_out jsonb := '{}'::jsonb;
  v_key text;
begin
  if jsonb_typeof(v_in) <> 'object' then
    raise exception 'mastery_lab: print options must be an object' using errcode = '22023';
  end if;
  foreach v_key in array array['name_lines', 'instructions', 'points', 'work_space', 'sheets', 'summary'] loop
    if v_in ? v_key and jsonb_typeof(v_in -> v_key) <> 'boolean' then
      raise exception 'mastery_lab: print option % must be true or false', v_key using errcode = '22023';
    end if;
    v_out := v_out || jsonb_build_object(v_key, coalesce((v_in ->> v_key)::boolean, v_key <> 'summary'));
  end loop;
  if v_in ? 'keys' and (v_in ->> 'keys') not in ('one', 'per_version') then
    raise exception 'mastery_lab: keys must be one or per_version' using errcode = '22023';
  end if;
  return v_out || jsonb_build_object('keys', coalesce(v_in ->> 'keys', 'per_version'));
end;
$$;

-- One version's paper. Shuffled: questions and choices in random order
-- (choices only where the question allows it); otherwise the teacher's order,
-- with a random block's questions in drawn order. A random block draws
-- again each time, as for an online paper.
create function private.print_paper(p_assessment_id uuid, p_shuffle boolean)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_paper jsonb;
begin
  with draw as (
    select i.id as item_id, i.position as item_position, 0::double precision as sub, i.question_id, i.points
      from public.assessment_items i
     where i.assessment_id = p_assessment_id and i.kind = 'question'
    union all
    select i.id, i.position, p.r, p.q, i.points
      from public.assessment_items i
      cross join lateral (
        select q, random() as r from private.random_pool(p_assessment_id, i.objective_id) q
         order by random() limit i.draw_count) p
     where i.assessment_id = p_assessment_id and i.kind = 'random'
  ), ordered as (
    select d.*, q.shuffle_choices as q_shuffle,
           row_number() over (order by case when p_shuffle then random() end, d.item_position, d.sub) as n
      from draw d
      join public.questions q on q.id = d.question_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'item_id', o.item_id,
           'question_id', o.question_id,
           'points', o.points,
           'choices', (select jsonb_agg(ch.id order by case when p_shuffle and o.q_shuffle then random() end, ch.position)
                         from public.question_choices ch where ch.question_id = o.question_id))
           order by o.n), '[]'::jsonb)
    into v_paper
    from ordered o;

  if exists (select 1 from public.assessment_items i
              where i.assessment_id = p_assessment_id and i.kind = 'random'
                and (select count(*) from jsonb_array_elements(v_paper) e
                      where (e ->> 'item_id')::uuid = i.id) < i.draw_count) then
    raise exception 'mastery_lab: a random block asks for more questions than its skill has' using errcode = '23514';
  end if;
  return v_paper;
end;
$$;

create function public.create_print_set(p_assessment_id uuid, p_mode text, p_count integer, p_options jsonb default '{}'::jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid      uuid := private.require_role('teacher');
  v_test     public.assessments;
  v_set      uuid;
  v_versions integer;
  v_seed     double precision;
  v_paper    jsonb;
  n          integer;
begin
  select * into v_test from public.assessments t where t.id = p_assessment_id and t.teacher_id = v_uid;
  if not found then
    raise exception 'mastery_lab: assessment not found' using errcode = 'P0002';
  end if;
  if p_mode is null or p_mode not in ('same', 'versions') then
    raise exception 'mastery_lab: print the same version or different versions' using errcode = '22023';
  end if;
  if p_count is null or p_count not between 1 and 200 then
    raise exception 'mastery_lab: print from 1 to 200' using errcode = '22023';
  end if;
  -- "Same version" prints one copy (the teacher makes more in the printer's
  -- own dialog), so it's saved as count 1 whatever was asked.
  if p_mode = 'same' then
    p_count := 1;
  end if;
  if not exists (select 1 from public.assessment_items i where i.assessment_id = v_test.id) then
    raise exception 'mastery_lab: add questions before printing' using errcode = '23514';
  end if;

  insert into public.print_sets (assessment_id, teacher_id, mode, count, options)
  values (v_test.id, v_uid, p_mode, p_count, private.clean_print_options(p_options))
  returning id into v_set;

  v_versions := case when p_mode = 'same' then 1 else p_count end;
  for n in 1 .. v_versions loop
    v_seed := round((random() * 2 - 1)::numeric, 9)::double precision;
    perform setseed(v_seed);
    v_paper := private.print_paper(v_test.id, p_mode = 'versions');
    insert into public.print_versions (set_id, number, seed, paper) values (v_set, n, v_seed, v_paper);
  end loop;
  -- Don't leave the session's random numbers predictable.
  perform setseed(extract(microseconds from clock_timestamp())::double precision / 60000000);

  -- Printed: these questions can't be edited any more (the bank's revision
  -- rule). A draft question prints as it is and stays a draft (a draft is
  -- never issued: questions_draft_never_issued), so printing still works.
  update public.questions q
     set first_issued_at = now()
    from public.print_versions v
    cross join lateral jsonb_array_elements(v.paper) e
   where v.set_id = v_set and q.id = (e ->> 'question_id')::uuid and q.first_issued_at is null
     and q.status <> 'draft';

  return v_set;
end;
$$;

-- -----------------------------------------------------------------------------
-- 2. Paper scores
-- -----------------------------------------------------------------------------

alter table public.assessment_attempts
  add column paper boolean not null default false,
  add column paper_version integer check (paper_version is null or paper_version >= 1),
  add constraint assessment_attempts_paper check (paper or paper_version is null),
  add constraint assessment_attempts_paper_submitted check (not paper or status = 'submitted_by_teacher');

-- A student's score on a printed copy (0 to 100 percent), typed by the
-- teacher: a new submitted attempt with no online paper, scored at that
-- percent of the assessment's points, with a score override noting the
-- version. Allowed even past "attempts allowed" (a make-up or a retake on
-- paper); it then counts like any other attempt under Highest, Latest or
-- Average, and Results names the attempt that counts. Not while the student
-- has an attempt in progress.
create function public.record_paper_score(p_assignment_id uuid, p_student_id uuid, p_score_percent numeric, p_version integer default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := private.require_role('teacher');
  v_aa      public.assessment_assignments;
  v_points  numeric;
  v_attempt uuid;
begin
  if p_score_percent is null or p_score_percent not between 0 and 100 then
    raise exception 'mastery_lab: a score is from 0 to 100 percent' using errcode = '22023';
  end if;
  if p_version is not null and p_version < 1 then
    raise exception 'mastery_lab: a version is 1 or more' using errcode = '22023';
  end if;
  select * into v_aa from public.assessment_assignments aa where aa.id = p_assignment_id and aa.teacher_id = v_uid for update;
  if not found then
    raise exception 'mastery_lab: period not found' using errcode = 'P0002';
  end if;
  if not exists (select 1 from public.class_enrollments e where e.class_id = v_aa.class_id and e.student_id = p_student_id) then
    raise exception 'mastery_lab: that student isn''t in this period' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.assessment_attempts at
              where at.assignment_id = v_aa.id and at.student_id = p_student_id and at.status = 'in_progress') then
    raise exception 'mastery_lab: the student has an attempt in progress' using errcode = '23514';
  end if;

  select sum(case when i.kind = 'random' then i.points * i.draw_count else i.points end) into v_points
    from public.assessment_items i where i.assessment_id = v_aa.assessment_id;
  if coalesce(v_points, 0) <= 0 then
    raise exception 'mastery_lab: the assessment has no questions' using errcode = '23514';
  end if;

  insert into public.assessment_attempts
    (assignment_id, class_id, teacher_id, student_id, attempt_number, status, started_at, deadline_at, submitted_at, paper, paper_version)
  values
    (v_aa.id, v_aa.class_id, v_uid, p_student_id,
     coalesce((select max(at.attempt_number) from public.assessment_attempts at
                where at.assignment_id = v_aa.id and at.student_id = p_student_id), 0) + 1,
     'submitted_by_teacher', now(), now(), now(), true, p_version)
  returning id into v_attempt;

  insert into public.assessment_attempt_scores (attempt_id, student_id, points_earned, points_possible, score_percent, item_results)
  values (v_attempt, p_student_id, round(v_points * p_score_percent / 100, 2), v_points, round(p_score_percent, 2), '[]'::jsonb);

  insert into public.assessment_score_overrides (attempt_id, student_id, teacher_id, score_percent, note)
  values (v_attempt, p_student_id, v_uid, round(p_score_percent, 2),
          case when p_version is null then 'Paper' else 'Paper, version ' || p_version end);

  return v_attempt;
end;
$$;

revoke all on public.print_sets, public.print_versions from anon, authenticated, service_role;
grant select on public.print_sets, public.print_versions to authenticated;
revoke all on function private.clean_print_options(jsonb) from public, anon, authenticated, service_role;
revoke all on function private.print_paper(uuid, boolean) from public, anon, authenticated, service_role;
revoke all on function public.create_print_set(uuid, text, integer, jsonb) from public, anon, authenticated, service_role;
revoke all on function public.record_paper_score(uuid, uuid, numeric, integer) from public, anon, authenticated, service_role;
grant execute on function public.create_print_set(uuid, text, integer, jsonb) to authenticated;
grant execute on function public.record_paper_score(uuid, uuid, numeric, integer) to authenticated;
