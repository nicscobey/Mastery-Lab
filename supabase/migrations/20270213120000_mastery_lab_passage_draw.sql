-- Random draws pull whole passage groups (roadmap "Random N from a skill,
-- pulling a whole passage group"; Nic chose option A, 2026-12-20; review:
-- docs/review/passage-draw.md).
--
-- A random block "N from a skill" now draws whole passage groups: the
-- questions of a shared passage (K5) that the block can draw come together
-- and count as that many of the N. Groups and single questions are taken in
-- random order, each one only if it fits and N can still be made exactly, so
-- every student gets exactly N questions (and, at the block's points each,
-- the same points). If N can't be made exactly, publishing and assigning are
-- refused with their own message.
--
-- Only new papers (and new print sets) are drawn this way. Papers already
-- dealt and print versions already saved are not touched. A skill with no
-- passages draws exactly as before: every question is a group of one.

-- -----------------------------------------------------------------------------
-- 1. Can N be made exactly from these group sizes?
-- -----------------------------------------------------------------------------

-- Bit k of the result: k questions can be made from whole groups. N is at
-- most 50 (assessment_items.draw_count), so 51 bits of a bigint are enough.
create function private.passage_draw_fits(p_sizes integer[], p_count integer)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_mask  bigint;
  v_reach bigint := 1;
  v_size  integer;
begin
  if p_count is null or p_count < 0 or p_count > 60 then
    return false;
  end if;
  v_mask := (1::bigint << (p_count + 1)) - 1;
  foreach v_size in array coalesce(p_sizes, '{}'::integer[]) loop
    if v_size between 1 and p_count then
      v_reach := v_reach | ((v_reach << v_size) & v_mask);
    end if;
  end loop;
  return (v_reach >> p_count) & 1 = 1;
end;
$$;

-- A random block's pool, as its groups: one row per passage (its questions
-- in the pool) or per question without a passage.
create function private.random_pool_groups(p_assessment_id uuid, p_objective_id uuid)
returns table (group_key text, size integer)
language sql
stable
set search_path = ''
as $$
  select coalesce(q.passage_id::text, q.id::text), count(*)::integer
    from private.random_pool(p_assessment_id, p_objective_id) p(id)
    join public.questions q on q.id = p.id
   group by 1
$$;

-- -----------------------------------------------------------------------------
-- 2. The draw
-- -----------------------------------------------------------------------------

-- N questions for one random block, as (question, order within the block).
-- The pool's groups go in random order; each is taken if it fits in what's
-- left and N can still be made exactly from the groups after it. A passage's
-- questions come together, in the skill page's order (oldest first).
-- Returns nothing when N can't be made exactly (the callers refuse).
create function private.random_draw(p_assessment_id uuid, p_objective_id uuid, p_count integer)
returns table (question_id uuid, sub double precision)
language plpgsql
set search_path = ''
as $$
declare
  v_pool  uuid[];
  v_keys  text[];
  v_sizes integer[];
  v_suf   bigint[];
  v_mask  bigint;
  v_taken text[] := '{}';
  v_left  integer := p_count;
  n       integer;
  i       integer;
begin
  if p_count is null or p_count < 1 or p_count > 60 then
    return;
  end if;
  select coalesce(array_agg(p.id), '{}') into v_pool
    from private.random_pool(p_assessment_id, p_objective_id) p(id);
  select coalesce(array_agg(g.k order by g.ord), '{}'), coalesce(array_agg(g.n order by g.ord), '{}')
    into v_keys, v_sizes
    from (select u.k, u.n, row_number() over (order by random()) as ord
            from (select coalesce(q.passage_id::text, q.id::text) as k, count(*)::integer as n
                    from public.questions q
                   where q.id = any (v_pool)
                   group by 1
                   order by 1) u) g;

  -- v_suf[i]: the counts that whole groups i..n can make (bit k = k questions).
  n := coalesce(array_length(v_sizes, 1), 0);
  v_mask := (1::bigint << (p_count + 1)) - 1;
  v_suf := array_fill(0::bigint, array[n + 1]);
  v_suf[n + 1] := 1;
  for i in reverse n .. 1 loop
    v_suf[i] := v_suf[i + 1]
             | case when v_sizes[i] <= p_count then (v_suf[i + 1] << v_sizes[i]) & v_mask else 0::bigint end;
  end loop;
  if (v_suf[1] >> p_count) & 1 = 0 then
    return;
  end if;
  for i in 1 .. n loop
    exit when v_left = 0;
    if v_sizes[i] <= v_left and (v_suf[i + 1] >> (v_left - v_sizes[i])) & 1 = 1 then
      v_taken := v_taken || v_keys[i];
      v_left := v_left - v_sizes[i];
    end if;
  end loop;

  return query
  select q.id,
         t.ord::double precision
           + (row_number() over (partition by t.ord order by q.created_at, q.id))::double precision / 1000
    from unnest(v_taken) with ordinality t(k, ord)
    join public.questions q on coalesce(q.passage_id::text, q.id::text) = t.k
   where q.id = any (v_pool);
end;
$$;

-- -----------------------------------------------------------------------------
-- 3. Publishing and assigning check it
-- -----------------------------------------------------------------------------

-- private.test_items_problem: as in 20261222120000, plus whole passage groups.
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
    if not private.passage_draw_fits(
             (select array_agg(g.size) from private.random_pool_groups(p_assessment_id, v_block.objective_id) g),
             v_block.draw_count) then
      return 'a random block can''t be made from whole passage groups';
    end if;
  end loop;
  return null;
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. The online paper
-- -----------------------------------------------------------------------------

-- private.build_assessment_paper: as in 20270205120000, except that a random
-- block draws with private.random_draw (whole passage groups, each in its own
-- order). Without shuffling, a block's groups stay together in drawn order;
-- with shuffling, a passage's questions shuffle as one group (as before).
create or replace function private.build_assessment_paper(p_attempt_id uuid, p_student_id uuid, p_test public.assessments)
returns void
language plpgsql
set search_path = ''
as $$
begin
  with draw as (
    select i.id as item_id, i.position as item_position, 0::double precision as sub, i.question_id, i.points
      from public.assessment_items i
     where i.assessment_id = p_test.id and i.kind = 'question'
    union all
    select i.id, i.position, p.sub, p.question_id, i.points
      from public.assessment_items i
      cross join lateral private.random_draw(p_test.id, i.objective_id, i.draw_count) p
     where i.assessment_id = p_test.id and i.kind = 'random'
  ),
  grouped as (
    select d.*, coalesce(q.passage_id::text, d.item_id::text || ':' || d.question_id::text) as grp
      from draw d
      join public.questions q on q.id = d.question_id
  ),
  shuffled as (
    select g.grp, random() as r from (select distinct grouped.grp from grouped) g
  )
  insert into public.assessment_attempt_items (attempt_id, student_id, position, item_id, question_id, choice_order, points)
  select p_attempt_id, p_student_id,
         row_number() over (order by case when p_test.shuffle_questions then s.r end, d.item_position, d.sub)::int,
         d.item_id, d.question_id,
         (select array_agg(ch.id order by case when p_test.shuffle_choices and q.shuffle_choices then random() end, ch.position)
            from public.question_choices ch where ch.question_id = d.question_id),
         d.points
    from grouped d
    join shuffled s on s.grp = d.grp
    join public.questions q on q.id = d.question_id;

  if exists (select 1 from public.assessment_items i
              where i.assessment_id = p_test.id and i.kind = 'random'
                and (select count(*) from public.assessment_attempt_items ai
                      where ai.attempt_id = p_attempt_id and ai.item_id = i.id) < i.draw_count) then
    raise exception 'mastery_lab: %', coalesce(private.test_items_problem(p_test.id),
                                               'a random block asks for more questions than its skill has')
      using errcode = '23514';
  end if;

  -- Issued: these questions can't be edited any more (the bank's revision rule).
  update public.questions q
     set first_issued_at = now()
    from public.assessment_attempt_items ai
   where ai.attempt_id = p_attempt_id and q.id = ai.question_id and q.first_issued_at is null;
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. Printed papers
-- -----------------------------------------------------------------------------

-- private.print_paper: as in 20261228120000, except that a random block draws
-- with private.random_draw, and shuffled versions keep a passage's questions
-- together in their own order (as online papers do since 20270205120000).
create or replace function private.print_paper(p_assessment_id uuid, p_shuffle boolean)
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
    select i.id, i.position, p.sub, p.question_id, i.points
      from public.assessment_items i
      cross join lateral private.random_draw(p_assessment_id, i.objective_id, i.draw_count) p
     where i.assessment_id = p_assessment_id and i.kind = 'random'
  ), grouped as (
    select d.*, q.shuffle_choices as q_shuffle,
           coalesce(q.passage_id::text, d.item_id::text || ':' || d.question_id::text) as grp
      from draw d
      join public.questions q on q.id = d.question_id
  ), shuffled as (
    select g.grp, random() as r from (select distinct grouped.grp from grouped order by 1) g
  ), ordered as (
    select d.*, row_number() over (order by case when p_shuffle then s.r end, d.item_position, d.sub) as n
      from grouped d
      join shuffled s on s.grp = d.grp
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
    raise exception 'mastery_lab: %', coalesce(private.test_items_problem(p_assessment_id),
                                               'a random block asks for more questions than its skill has')
      using errcode = '23514';
  end if;
  return v_paper;
end;
$$;

-- -----------------------------------------------------------------------------
-- 6. Grants: internal only
-- -----------------------------------------------------------------------------

revoke all on function private.passage_draw_fits(integer[], integer) from public, anon, authenticated, service_role;
revoke all on function private.random_pool_groups(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function private.random_draw(uuid, uuid, integer) from public, anon, authenticated, service_role;
