-- Three follow-ups to how each assignment is submitted (docs/how-submitted-design.md).
--
--   1. papers_to_check_in answers the same, much faster: students whose work is
--      in are ruled out by plain joins, before anything is asked one by one.
--      It runs each time Units opens.
--   2. work_to_grade lists papers that are checked in and have no score, in rows
--      of their own (papers = true), and a semester's "left to grade" counts them.
--   3. A score typed in Grades where there's none yet is stored as a "fill", as
--      "Fill in empty scores" is, and gives way to a real score. score_changes.by_hand
--      tells the two apart: only a score the teacher typed says a paper came in.
--
-- Scores typed before this are by_hand = false: which they were isn't known, and
-- no work was on paper yet. Database first: the old app keeps working. Undo: put
-- the functions back (their text before this is in the migrations up to here) and
-- drop the column.

alter table public.score_changes add column by_hand boolean not null default false,
  add constraint score_changes_by_hand_fill check (not by_hand or kind = 'fill');
comment on column public.score_changes.by_hand is
  'A fill the teacher typed for this student in Grades, not one from Fill in empty scores.';

-- For this block only.
create function private.change_text(p_text text, p_old text, p_new text)
returns text
language plpgsql
set search_path = ''
as $$
begin
  if position(p_old in p_text) = 0 then
    raise exception 'mastery_lab: text to change not found: %', p_old;
  end if;
  return replace(p_text, p_old, p_new);
end;
$$;

do $do$
declare
  v text;
begin
  v := pg_get_functiondef('public.set_grade_entries(jsonb)'::regprocedure);
  v := private.change_text(v, 'or coalesce(jsonb_typeof(r -> ''set''), ''null'') not in (''number'', ''null'')',
    'or coalesce(jsonb_typeof(r -> ''set''), ''null'') not in (''number'', ''null'')
                 -- False only for Undo, which puts back a filled-in score.
                 or coalesce(jsonb_typeof(r -> ''fill_by_hand''), ''null'') not in (''boolean'', ''null'')');
  v := private.change_text(v, 'insert into public.score_changes as s (activity_id, student_id, kind, percent, allow_over, teacher_id)',
    'insert into public.score_changes as s (activity_id, student_id, kind, percent, allow_over, by_hand, teacher_id)');
  v := private.change_text(v, 'v_kind = ''curve'' and coalesce((v_row ->> ''curve_over'')::boolean, false), v_uid)',
    'v_kind = ''curve'' and coalesce((v_row ->> ''curve_over'')::boolean, false),
                v_kind = ''fill'' and coalesce((v_row ->> ''fill_by_hand'')::boolean, true), v_uid)');
  v := private.change_text(v, 'set percent = excluded.percent, allow_over = excluded.allow_over, teacher_id',
    'set percent = excluded.percent, allow_over = excluded.allow_over, by_hand = excluded.by_hand, teacher_id');
  v := private.change_text(v, 'where (s.percent, s.allow_over) is distinct from (excluded.percent, excluded.allow_over)',
    'where (s.percent, s.allow_over, s.by_hand) is distinct from (excluded.percent, excluded.allow_over, excluded.by_hand)');
  execute v;

  v := pg_get_functiondef('private.paper_state(uuid, uuid)'::regprocedure);
  v := private.change_text(v, 'and c.kind = ''set'' and c.percent > 0', 'and (c.kind = ''set'' or c.by_hand) and c.percent > 0');
  execute v;
end;
$do$;
drop function private.change_text(text, text, text);

create or replace function public.papers_to_check_in(p_course_id uuid)
returns table (hand_in_id uuid, activity_id uuid, waiting integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.act_teacher('see', jsonb_build_array(p_course_id));
  return query
    with theirs as materialized (
      select c.id from public.classes c
       where c.course_id = p_course_id and c.archived_at is null and private.is_class_teacher(c.id)
    )
    select h.id, act.id, count(*)::int
      from public.activities act
      join public.hand_ins h on h.id = act.hand_in_id and h.archived_at is null and h.submit_by in ('paper', 'either')
      join public.hand_in_assignments ha on ha.hand_in_id = h.id and ha.archived_at is null
      join theirs c on c.id = ha.class_id
      join public.class_enrollments e on e.class_id = c.id and e.status = 'active'
      left join public.hand_in_papers p on p.assignment_id = ha.id and p.student_id = e.student_id
      left join public.hand_in_student_settings ss on ss.assignment_id = ha.id and ss.student_id = e.student_id
      left join public.work_student_dates d on d.assignment_id = ha.id and d.student_id = e.student_id
      -- As private.hand_in_due_at: their own time counts when it's later.
      cross join lateral (select greatest(ha.due_at, ss.due_at) as due_at) t
     where act.course_id = p_course_id
       -- As private.open_to.
       and coalesce(d.opens_at, ha.opens_at) <= now()
       and coalesce(t.due_at, now()) < now() + interval '1 day'
       -- As private.paper_state: not in, and not marked missing for this due time.
       and p.got is not true
       and (p.checked_at is null or p.checked_at < t.due_at)
       and not exists (select 1 from public.score_changes s where s.activity_id = act.id and s.student_id = e.student_id and (s.kind = 'set' or s.by_hand) and s.percent > 0)
       and not exists (select 1 from public.hand_in_versions v where v.assignment_id = ha.id and v.student_id = e.student_id)
       and not exists (select 1 from public.excused_work w where w.activity_id = act.id and w.student_id = e.student_id)
       and not exists (select 1 from public.work_not_given n where n.assignment_id = ha.id and n.student_id = e.student_id)
       and not exists (select 1 from public.test_students ts where ts.student_id = e.student_id)
     group by h.id, act.id;
end;
$$;

-- Papers in, with no score typed: what's left of a hand-in that has no files.
create function private.paper_to_grade(p_assignment_id uuid, p_student_id uuid, p_activity_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from public.hand_in_papers p where p.assignment_id = p_assignment_id and p.student_id = p_student_id and p.got)
     and not exists (select 1 from public.hand_in_versions v where v.assignment_id = p_assignment_id and v.student_id = p_student_id)
     and not exists (select 1 from public.score_changes s where s.activity_id = p_activity_id and s.student_id = p_student_id and (s.kind = 'set' or s.by_hand));
$$;
revoke all on function private.paper_to_grade(uuid, uuid, uuid) from public, anon, authenticated;

do $do$
declare
  v   text;
  old text;
begin
  -- One more column, so it's made again: papers, true for rows of papers.
  v := pg_get_functiondef('public.work_to_grade()'::regprocedure);
  foreach old in array array['handed_in_at timestamp with time zone[])', 'array_agg(distinct v.handed_in_at order by v.handed_in_at desc)',
                             'array_agg(at.submitted_at order by at.submitted_at desc)', 'array_agg(w.handed_in_at order by w.handed_in_at desc)',
                             '    union all
    select co.id, c.id, coalesce(nullif(btrim(c.section), ''''), c.name), co.name, null::uuid, t.id, act.id, t.title,'] loop
    if (length(v) - length(replace(v, old, ''))) <> length(old) then
      raise exception 'mastery_lab: text to change not found once: %', old;
    end if;
  end loop;
  v := replace(v, 'handed_in_at timestamp with time zone[])', 'handed_in_at timestamp with time zone[], papers boolean)');
  v := replace(v, 'array_agg(distinct v.handed_in_at order by v.handed_in_at desc)', 'array_agg(distinct v.handed_in_at order by v.handed_in_at desc), false');
  v := replace(v, 'array_agg(at.submitted_at order by at.submitted_at desc)', 'array_agg(at.submitted_at order by at.submitted_at desc), false');
  v := replace(v, 'array_agg(w.handed_in_at order by w.handed_in_at desc)', 'array_agg(w.handed_in_at order by w.handed_in_at desc), false');
  v := replace(v, '    union all
    select co.id, c.id, coalesce(nullif(btrim(c.section), ''''), c.name), co.name, null::uuid, t.id, act.id, t.title,',
    '    union all
    -- Papers the teacher has, with no score yet. Waiting since they were checked in.
    -- The scored ones are ruled out first (offset 0 keeps that order): by June that is nearly all of them.
    select k.course_id, k.class_id, k.period, k.course_name, k.hand_in_id, null::uuid, k.activity_id, k.title,
           count(*)::int, 0, 0, min(k.checked_at), array_agg(distinct k.checked_at order by k.checked_at desc), true
      from (
        select co.id as course_id, c.id as class_id, coalesce(nullif(btrim(c.section), ''''), c.name) as period, co.name as course_name,
               h.id as hand_in_id, act.id as activity_id, h.title, p.student_id, p.checked_at, ha.opens_at, greatest(ha.due_at, ss.due_at) as due_at
          from public.hand_in_papers p
          join public.hand_in_assignments ha on ha.id = p.assignment_id and ha.archived_at is null
          join public.classes c on c.id = ha.class_id and c.archived_at is null
          join public.courses co on co.id = c.course_id and co.archived_at is null and co.closed_at is null
                                and co.school_year = (select private.current_school_year())
          join public.hand_ins h on h.id = ha.hand_in_id and h.archived_at is null
          join public.activities act on act.hand_in_id = h.id
          join public.class_enrollments e on e.class_id = ha.class_id and e.student_id = p.student_id and e.status = ''active''
          left join public.hand_in_student_settings ss on ss.assignment_id = ha.id and ss.student_id = p.student_id
         where p.got
           and p.class_id = any (v_classes)
           -- As private.paper_to_grade.
           and not exists (select 1 from public.score_changes s where s.activity_id = act.id and s.student_id = p.student_id and (s.kind = ''set'' or s.by_hand))
           and not exists (select 1 from public.hand_in_versions v where v.assignment_id = ha.id and v.student_id = p.student_id)
           and not exists (select 1 from public.work_not_given n where n.assignment_id = ha.id and n.student_id = p.student_id)
           and not exists (select 1 from public.excused_work ew where ew.activity_id = act.id and ew.student_id = p.student_id)
           and not exists (select 1 from public.test_students ts where ts.student_id = p.student_id)
        offset 0) k
     where exists (
         select 1 from public.class_enrollment_events ev
          where ev.class_id = k.class_id and ev.student_id = k.student_id
            and ev.event in (''joined'', ''restored'')
            and ev.occurred_at <= coalesce(k.due_at, ''infinity''::timestamptz)
            and coalesce((select rm.occurred_at from public.class_enrollment_events rm
                           where rm.class_id = ev.class_id and rm.student_id = ev.student_id
                             and rm.event = ''removed'' and rm.id > ev.id
                           order by rm.id limit 1), ''infinity''::timestamptz) >= k.opens_at)
     group by k.course_id, k.class_id, k.period, k.course_name, k.hand_in_id, k.activity_id, k.title
    union all
    select co.id, c.id, coalesce(nullif(btrim(c.section), ''''), c.name), co.name, null::uuid, t.id, act.id, t.title,');
  old := 'v_uid uuid := private.require_role(''teacher'');
begin';
  if position(old in v) = 0 then
    raise exception 'mastery_lab: text to change not found: %', old;
  end if;
  v := replace(v, old, 'v_uid uuid := private.require_role(''teacher'');
  -- The periods whose papers are the caller''s to score.
  v_classes uuid[] := array(select c.id from public.classes c
                             where c.teacher_id = v_uid and not coalesce(c.id = any (private.given_away_class_ids()), false))
                      || coalesce(private.shared_class_ids(), ''{}''::uuid[]);
begin');
  drop function public.work_to_grade();
  execute v;
  revoke all on function public.work_to_grade() from public, anon;
  grant execute on function public.work_to_grade() to authenticated;
  comment on function public.work_to_grade() is
    'The signed-in teacher''s work with no score, by period and piece of work. papers: true for papers checked in, whose scores are typed in Grades.';

  -- Closing a semester or quarter: how many still have no score.
  v := pg_get_functiondef('private.term_left(uuid, public.term_dates, integer)'::regprocedure);
  old := '+ (select count(*) from tests t where private.attempt_to_grade(t.id)),';
  if (length(v) - length(replace(v, old, ''))) <> length(old) then
    raise exception 'mastery_lab: text to change not found once: %', old;
  end if;
  v := replace(v, old, '+ (select count(*) from tests t where private.attempt_to_grade(t.id))
              + (select count(*) from items i
                   join public.hand_in_assignments ha on ha.id = i.item_id and ha.archived_at is null
                   join public.hand_ins h on h.id = ha.hand_in_id and h.archived_at is null
                  where private.paper_to_grade(ha.id, i.student_id, i.activity_id)),');
  execute v;
end;
$do$;
