-- STEMwise: the grader (docs/hand-in-grader-calendar-design.md, Part 2;
-- queue G1; docs/review/grader.md).
--
-- The teacher grades a hand-in one student at a time: a score (rubric row
-- points or one total), a note to the student, and marks on the pages
-- (comment pins, highlights, drawing, text, boxes, ✓/✕ stamps). Marks are a
-- layer in the database, by page and position as fractions of the page, for
-- one version; the PDF itself never changes.
--
-- Scores reach the Grades tab through hand_in_gradebook_cells, with the
-- class's late policy and waivers like every other item. The score that
-- counts is the newest graded version: a newer version replaces it only
-- once it is graded. Students read their score, note and marks only through
-- my_hand_in_feedback, and only once scores are shown ("When do students
-- see scores?": as soon as it's graded, after the last time to hand in, or
-- when the teacher shows them).
--
-- Nothing here changes how existing items, attempts, scores or grades are
-- read.

-- -----------------------------------------------------------------------------
-- 1. When students see scores
-- -----------------------------------------------------------------------------

-- Null: the class's "Show scores" setting for tests (course defaults),
-- read as on_grade / after_close / manual.
alter table public.hand_ins
  add column results_release text check (results_release is null or results_release in ('on_grade', 'after_close', 'manual'));
-- "Show scores now" for one period.
alter table public.hand_in_assignments
  add column results_released_at timestamptz;

create function private.hand_in_release_of(p_hand_in_id uuid)
returns text
language sql
stable
set search_path = ''
as $$
  select coalesce(h.results_release,
                  case private.course_defaults_for(act.course_id, 'assessment') ->> 'results_release'
                    when 'after_close' then 'after_close'
                    when 'manual' then 'manual'
                    else 'on_grade' end)
    from public.hand_ins h
    left join public.activities act on act.hand_in_id = h.id
   where h.id = p_hand_in_id;
$$;

-- -----------------------------------------------------------------------------
-- 2. Scores, marks and saved comments
-- -----------------------------------------------------------------------------

create table public.hand_in_grades (
  version_id     uuid primary key,
  assignment_id  uuid not null,
  class_id       uuid not null,
  teacher_id     uuid not null,
  student_id     uuid not null,
  -- One entry per rubric row (null: not scored yet); [] without a rubric.
  rubric_points  jsonb not null default '[]'::jsonb check (jsonb_typeof(rubric_points) = 'array' and jsonb_array_length(rubric_points) <= 20),
  -- Null: not graded yet (a note can be saved first).
  total          numeric(7,2) check (total is null or total >= 0),
  note           text not null default '' check (char_length(note) <= 5000),
  graded_at      timestamptz,
  updated_at     timestamptz not null default now(),
  constraint hand_in_grades_version_fk foreign key (version_id, student_id)
    references public.hand_in_versions (id, student_id) on delete restrict,
  constraint hand_in_grades_assignment_fk foreign key (assignment_id, class_id, teacher_id)
    references public.hand_in_assignments (id, class_id, teacher_id) on delete restrict
);
create index hand_in_grades_assignment_idx on public.hand_in_grades (assignment_id, student_id);
create index hand_in_grades_teacher_idx on public.hand_in_grades (teacher_id);

create table public.hand_in_marks (
  -- Made in the browser, so a mark can be saved, changed and undone before
  -- the first save comes back.
  id          uuid primary key,
  version_id  uuid not null,
  class_id    uuid not null,
  teacher_id  uuid not null,
  student_id  uuid not null,
  page        integer not null check (page between 1 and 20),
  kind        text not null check (kind in ('comment', 'highlight', 'draw', 'text', 'box', 'check', 'cross')),
  color       text not null check (color in ('red', 'blue', 'green')),
  -- Positions as fractions of the page: {"x", "y"} (pins, stamps, text),
  -- {"x", "y", "w", "h"} (highlight, box), {"points": [[x, y], ...]} (draw).
  shape       jsonb not null check (jsonb_typeof(shape) = 'object' and octet_length(shape::text) <= 40000),
  body        text not null default '' check (char_length(body) <= 2000),
  -- Comment pins: 1, 2, 3 … in the order they were made.
  number      integer check (number is null or number between 1 and 500),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint hand_in_marks_version_fk foreign key (version_id, student_id)
    references public.hand_in_versions (id, student_id) on delete restrict
);
create index hand_in_marks_version_idx on public.hand_in_marks (version_id, page);
create index hand_in_marks_teacher_idx on public.hand_in_marks (teacher_id);

create table public.teacher_saved_comments (
  id          uuid primary key default gen_random_uuid(),
  teacher_id  uuid not null references public.profiles (id) on delete restrict,
  body        text not null check (char_length(btrim(body)) between 1 and 500),
  position    integer not null default 0,
  created_at  timestamptz not null default now(),
  constraint teacher_saved_comments_one unique (teacher_id, body)
);

alter table public.hand_in_grades enable row level security;
alter table public.hand_in_marks enable row level security;
alter table public.teacher_saved_comments enable row level security;

-- Teachers of the period only. Students read theirs through
-- my_hand_in_feedback, once scores are shown.
create policy hand_in_grades_select on public.hand_in_grades
  for select to authenticated using (private.is_class_teacher(class_id));
create policy hand_in_marks_select on public.hand_in_marks
  for select to authenticated using (private.is_class_teacher(class_id));
create policy teacher_saved_comments_select on public.teacher_saved_comments
  for select to authenticated using (teacher_id = (select auth.uid()));

-- The version, when the caller teaches its period; refused otherwise.
create function private.hand_in_version_for_grading(p_version_id uuid)
returns public.hand_in_versions
language plpgsql
stable
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v     public.hand_in_versions;
begin
  select * into v from public.hand_in_versions hv where hv.id = p_version_id;
  if v.id is null or not exists (select 1 from public.classes c where c.id = v.class_id and c.teacher_id = v_uid) then
    perform private.deny();
  end if;
  return v;
end;
$$;

-- Save the score and note for one version. p_rubric_points: one number or
-- null per rubric row ([] without a rubric); p_total: the total (null: not
-- graded). Returns {"graded_at", "updated_at"}.
create function public.save_hand_in_grade(p_version_id uuid, p_rubric_points jsonb, p_total numeric, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v      public.hand_in_versions := private.hand_in_version_for_grading(p_version_id);
  v_h    public.hand_ins;
  v_rows integer;
  v_i    integer;
  v_p    jsonb;
  v_out  public.hand_in_grades;
begin
  select h.* into v_h from public.hand_ins h join public.hand_in_assignments ha on ha.hand_in_id = h.id where ha.id = v.assignment_id;
  v_rows := jsonb_array_length(v_h.rubric);
  if p_rubric_points is null or jsonb_typeof(p_rubric_points) <> 'array'
     or jsonb_array_length(p_rubric_points) not in (0, v_rows) then
    raise exception 'mastery_lab: the rubric changed; reload the page' using errcode = '22023';
  end if;
  for v_i in 0 .. jsonb_array_length(p_rubric_points) - 1 loop
    v_p := p_rubric_points -> v_i;
    if jsonb_typeof(v_p) = 'null' then continue; end if;
    if jsonb_typeof(v_p) <> 'number' or (v_p #>> '{}')::numeric < 0
       or (v_p #>> '{}')::numeric > (v_h.rubric -> v_i ->> 'points')::numeric then
      raise exception 'mastery_lab: a rubric row is out of range' using errcode = '22023';
    end if;
  end loop;
  if p_total is not null and (p_total < 0 or p_total > v_h.points) then
    raise exception 'mastery_lab: the score must be between 0 and %', trim(trailing '.' from trim(trailing '0' from v_h.points::text))
      using errcode = '22023';
  end if;
  if char_length(coalesce(p_note, '')) > 5000 then
    raise exception 'mastery_lab: the note is too long (5000 characters at most)' using errcode = '22023';
  end if;

  insert into public.hand_in_grades as g (version_id, assignment_id, class_id, teacher_id, student_id,
                                          rubric_points, total, note, graded_at, updated_at)
  values (v.id, v.assignment_id, v.class_id, v.teacher_id, v.student_id,
          p_rubric_points, round(p_total, 2), coalesce(p_note, ''), case when p_total is not null then now() end, now())
  on conflict (version_id) do update
     set rubric_points = excluded.rubric_points,
         total = excluded.total,
         note = excluded.note,
         graded_at = case when excluded.total is null then null else coalesce(g.graded_at, now()) end,
         updated_at = now()
  returning * into v_out;
  return jsonb_build_object('graded_at', v_out.graded_at, 'updated_at', v_out.updated_at);
end;
$$;

-- Add or change a mark (by its id). Returns when it was saved.
create function public.save_hand_in_mark(p_version_id uuid, p_id uuid, p_page integer, p_kind text, p_color text,
                                         p_shape jsonb, p_body text, p_number integer)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v     public.hand_in_versions := private.hand_in_version_for_grading(p_version_id);
  v_old public.hand_in_marks;
begin
  if p_id is null or p_page is null or p_page < 1 or p_page > v.page_count
     or p_kind is null or p_kind not in ('comment', 'highlight', 'draw', 'text', 'box', 'check', 'cross')
     or p_color is null or p_color not in ('red', 'blue', 'green')
     or p_shape is null or jsonb_typeof(p_shape) <> 'object' or octet_length(p_shape::text) > 40000
     or jsonb_path_exists(p_shape, '$.** ? (@.type() == "number" && (@ < -0.01 || @ > 1.01))')
     or char_length(coalesce(p_body, '')) > 2000
     or (p_number is not null and (p_number < 1 or p_number > 500)) then
    raise exception 'mastery_lab: that mark could not be saved; try it again' using errcode = '22023';
  end if;
  select * into v_old from public.hand_in_marks m where m.id = p_id;
  if v_old.id is not null and v_old.version_id <> v.id then
    perform private.deny();
  end if;
  insert into public.hand_in_marks as m (id, version_id, class_id, teacher_id, student_id, page, kind, color, shape, body, number)
  values (p_id, v.id, v.class_id, v.teacher_id, v.student_id, p_page, p_kind, p_color, p_shape, coalesce(p_body, ''),
          case when p_kind = 'comment' then p_number end)
  on conflict (id) do update
     set page = excluded.page, kind = excluded.kind, color = excluded.color, shape = excluded.shape,
         body = excluded.body, number = excluded.number, updated_at = now();
  return now();
end;
$$;

create function public.remove_hand_in_mark(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_version uuid;
begin
  select m.version_id into v_version from public.hand_in_marks m where m.id = p_id;
  if v_version is null then
    perform private.require_role('teacher');
    return; -- already gone (an undo after a remove)
  end if;
  perform private.hand_in_version_for_grading(v_version);
  delete from public.hand_in_marks m where m.id = p_id;
end;
$$;

-- The teacher's saved comments: at most 200; saving one already there keeps it.
create function public.save_teacher_comment(p_body text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('teacher');
  v_body text := btrim(coalesce(p_body, ''));
  v_id   uuid;
begin
  if char_length(v_body) not between 1 and 500 then
    raise exception 'mastery_lab: a saved comment is 1 to 500 characters' using errcode = '22023';
  end if;
  select c.id into v_id from public.teacher_saved_comments c where c.teacher_id = v_uid and c.body = v_body;
  if v_id is not null then return v_id; end if;
  if (select count(*) from public.teacher_saved_comments c where c.teacher_id = v_uid) >= 200 then
    raise exception 'mastery_lab: you have 200 saved comments; remove one first' using errcode = '23514';
  end if;
  insert into public.teacher_saved_comments (teacher_id, body, position)
  values (v_uid, v_body, coalesce((select max(c.position) + 1 from public.teacher_saved_comments c where c.teacher_id = v_uid), 0))
  returning id into v_id;
  return v_id;
end;
$$;

create function public.remove_teacher_comment(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  delete from public.teacher_saved_comments c where c.id = p_id and c.teacher_id = v_uid;
end;
$$;

-- "When do students see scores?" for a hand-in (null: the class's setting).
create function public.save_hand_in_results_release(p_hand_in_id uuid, p_release text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  if p_release is not null and p_release not in ('on_grade', 'after_close', 'manual') then
    raise exception 'mastery_lab: invalid setting' using errcode = '22023';
  end if;
  perform private.lock_own_hand_in(p_hand_in_id, v_uid);
  update public.hand_ins h set results_release = p_release, updated_at = now() where h.id = p_hand_in_id;
  return private.hand_in_release_of(p_hand_in_id);
end;
$$;

-- "Show scores now" for one period. Returns when.
create function public.release_hand_in_results(p_assignment_id uuid)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_at  timestamptz;
begin
  update public.hand_in_assignments ha
     set results_released_at = coalesce(ha.results_released_at, now())
   where ha.id = p_assignment_id and ha.teacher_id = v_uid
  returning ha.results_released_at into v_at;
  if v_at is null then
    perform private.deny();
  end if;
  return v_at;
end;
$$;

-- Whether a version's score, note and marks are shown to its student: it
-- is graded, and the hand-in's setting allows it (after_close: once the
-- student's last time to hand in, else their due time, has passed; with
-- neither, as soon as it's graded).
create function private.hand_in_released(p_version_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce((
    select g.total is not null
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

-- The student's feedback on one hand-in, newest version first: for each
-- version, whether its score is shown and, once it is, the score, the
-- rubric rows, the note and the marks. Before that: nothing but the
-- version number.
create function public.my_hand_in_feedback(p_assignment_id uuid)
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
               'points', h.points,
               'rubric', (select coalesce(jsonb_agg(jsonb_build_object('title', r.rubric_row ->> 'title',
                                                                       'points', (r.rubric_row ->> 'points')::numeric,
                                                                       'earned', g.rubric_points -> (r.n::integer - 1))
                                                    order by r.n), '[]'::jsonb)
                            from jsonb_array_elements(h.rubric) with ordinality r(rubric_row, n)),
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
     where v.assignment_id = p_assignment_id and v.student_id = v_uid), '[]'::jsonb);
end;
$$;

-- -----------------------------------------------------------------------------
-- 3. Late waivers
-- -----------------------------------------------------------------------------

alter table public.late_waivers
  add column hand_in_assignment_id uuid references public.hand_in_assignments (id) on delete cascade;
alter table public.late_waivers drop constraint late_waivers_one_item;
alter table public.late_waivers add constraint late_waivers_one_item
  check (num_nonnulls(assignment_id, lab_assignment_id, assessment_assignment_id, video_assignment_id, hand_in_assignment_id) = 1);
create index late_waivers_hand_in_idx on public.late_waivers (hand_in_assignment_id, student_id, id) where hand_in_assignment_id is not null;

create or replace function private.late_waived(p_kind text, p_item_id uuid, p_student_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select w.waived from public.late_waivers w
     where w.student_id = p_student_id
       and case p_kind when 'practice' then w.assignment_id
                       when 'lab' then w.lab_assignment_id
                       when 'assessment' then w.assessment_assignment_id
                       when 'video' then w.video_assignment_id
                       when 'handin' then w.hand_in_assignment_id end = p_item_id
       and (w.student_id = (select auth.uid()) or w.teacher_id = (select auth.uid()) or (select auth.uid()) is null)
     order by w.id desc
     limit 1), false);
$$;

create or replace function public.set_late_waiver(p_kind text, p_item_id uuid, p_student_id uuid, p_waived boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_role('teacher');
  v_class uuid;
begin
  if p_kind is null or p_kind not in ('practice', 'lab', 'assessment', 'video', 'handin') or p_waived is null then
    raise exception 'mastery_lab: invalid waiver' using errcode = '22023';
  end if;
  v_class := case p_kind
    when 'practice' then (select a.class_id from public.assignments a where a.id = p_item_id and a.teacher_id = v_uid)
    when 'lab' then (select la.class_id from public.lab_assignments la where la.id = p_item_id and la.teacher_id = v_uid)
    when 'video' then (select va.class_id from public.video_assignments va where va.id = p_item_id and va.teacher_id = v_uid)
    when 'handin' then (select ha.class_id from public.hand_in_assignments ha where ha.id = p_item_id and ha.teacher_id = v_uid)
    else (select aa.class_id from public.assessment_assignments aa where aa.id = p_item_id and aa.teacher_id = v_uid)
  end;
  if v_class is null
     or not exists (select 1 from public.class_enrollments e where e.class_id = v_class and e.student_id = p_student_id) then
    perform private.deny();
  end if;
  if private.late_waived(p_kind, p_item_id, p_student_id) is distinct from p_waived then
    insert into public.late_waivers (teacher_id, student_id, assignment_id, lab_assignment_id, assessment_assignment_id,
                                     video_assignment_id, hand_in_assignment_id, waived)
    values (v_uid, p_student_id,
            case when p_kind = 'practice' then p_item_id end,
            case when p_kind = 'lab' then p_item_id end,
            case when p_kind = 'assessment' then p_item_id end,
            case when p_kind = 'video' then p_item_id end,
            case when p_kind = 'handin' then p_item_id end,
            p_waived);
  end if;
  return p_waived;
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. The gradebook
-- -----------------------------------------------------------------------------

-- One row per student and period hand-in, for the teacher (current school
-- year, their own periods, students in the period while it was open), like
-- video_gradebook_cells. The score that counts is the newest graded
-- version's; a newer version waiting to be graded doesn't replace it until
-- it is graded (to_grade says one is waiting).
--   status: not_started (nothing handed in, not past due), score_pending /
--   late_score_pending (handed in, not graded yet), graded, late (the
--   graded version was handed in after the due time), missing.
create view public.hand_in_gradebook_cells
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
         private.late_policy(c.course_id) as policy
    from public.hand_in_assignments ha
    join public.classes c on c.id = ha.class_id
    join public.courses co on co.id = c.course_id
    join public.hand_ins h on h.id = ha.hand_in_id
    join public.activities act on act.hand_in_id = h.id
    join public.class_enrollments ce on ce.class_id = ha.class_id
   where co.school_year = private.current_school_year() and ha.teacher_id = (select auth.uid())
), versions as (
  select cells.*,
         lv.id as version_id, lv.version, lv.handed_in_at, lv.late as latest_late,
         gv.id as graded_version_id, gv.version as graded_version, gv.handed_in_at as graded_handed_in_at,
         gv.late as graded_late, gv.due_at as graded_due_at, gv.total,
         cells.effective_due_at is not null and now() > cells.effective_due_at as past_due
    from cells
    left join lateral (
      select v.* from public.hand_in_versions v
       where v.assignment_id = cells.hand_in_assignment_id and v.student_id = cells.student_id
       order by v.version desc limit 1) lv on true
    left join lateral (
      select v.id, v.version, v.handed_in_at, v.late, v.due_at, g.total from public.hand_in_versions v
        join public.hand_in_grades g on g.version_id = v.id and g.total is not null
       where v.assignment_id = cells.hand_in_assignment_id and v.student_id = cells.student_id
       order by v.version desc limit 1) gv on true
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
         case when graded_version_id is not null then round(total * 100 / points, 2) end as score_pct,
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
       points as points_possible,
       score_pct,
       past_due,
       version_id is not null and version_id is distinct from graded_version_id as to_grade,
       case
         when graded_version_id is not null then case when graded_late then 'late' else 'graded' end
         when version_id is not null then case when latest_late then 'late_score_pending' else 'score_pending' end
         when past_due then 'missing'
         else 'not_started'
       end as status,
       case
         when graded_version_id is not null then late_adj
         when version_id is null and past_due then private.missing_grade(policy)
       end as grade_pct,
       case when policy is null and graded_late then score_pct end as late_pct,
       coalesce(graded_late, false) as late,
       case when graded_version_id is not null and policy is not null then score_pct - late_adj else 0 end as late_deduction,
       waived as late_waived,
       false as excused,
       policy is not null as policy_on,
       case
         when graded_version_id is not null then case when graded_late then 'late' else 'none' end
         when version_id is null and past_due then 'missing'
         else 'none'
       end as late_policy_status,
       false as locked
  from adjusted;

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
  from public.video_gradebook_cells w where w.graded
union all
select 'handin', hc.hand_in_assignment_id, hc.activity_id, hc.course_id, hc.class_id, hc.student_id,
       hc.grade_pct, hc.late_policy_status, hc.excused, hc.locked, hc.late_deduction, hc.late_waived
  from public.hand_in_gradebook_cells hc;

-- -----------------------------------------------------------------------------
-- 5. Grants
-- -----------------------------------------------------------------------------

revoke all on public.hand_in_grades, public.hand_in_marks, public.teacher_saved_comments
  from anon, authenticated, service_role;
grant select on public.hand_in_grades, public.hand_in_marks, public.teacher_saved_comments to authenticated;
revoke all on public.hand_in_gradebook_cells, public.grade_sync_states from anon, authenticated, service_role;
grant select on public.hand_in_gradebook_cells, public.grade_sync_states to authenticated;

revoke all on function
  private.hand_in_release_of(uuid),
  private.hand_in_version_for_grading(uuid),
  private.hand_in_released(uuid),
  public.save_hand_in_grade(uuid, jsonb, numeric, text),
  public.save_hand_in_mark(uuid, uuid, integer, text, text, jsonb, text, integer),
  public.remove_hand_in_mark(uuid),
  public.save_teacher_comment(text),
  public.remove_teacher_comment(uuid),
  public.save_hand_in_results_release(uuid, text),
  public.release_hand_in_results(uuid),
  public.my_hand_in_feedback(uuid)
from public, anon, authenticated, service_role;
grant execute on function
  public.save_hand_in_grade(uuid, jsonb, numeric, text),
  public.save_hand_in_mark(uuid, uuid, integer, text, text, jsonb, text, integer),
  public.remove_hand_in_mark(uuid),
  public.save_teacher_comment(text),
  public.remove_teacher_comment(uuid),
  public.save_hand_in_results_release(uuid, text),
  public.release_hand_in_results(uuid),
  public.my_hand_in_feedback(uuid)
to authenticated;
