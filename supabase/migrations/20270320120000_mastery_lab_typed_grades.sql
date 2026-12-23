-- =============================================================================
-- STEMwise: type grades in the gradebook (docs/gradebook-typing-design.md).
--
-- A teacher types a score, or picks Late, Missing or Excused, in a cell on
-- Grades. As with filling in and curving (20270315120000), what they enter
-- sits beside the student's own score, which is never touched. Nothing stored
-- is changed here, and no class starts with any.
--
--   public.score_changes       one more kind, 'set': a score typed over a real one
--   public.grade_marks         a status the teacher picked, and a note to the student
--   public.grade_log           what changed, when (the cell's history), written by triggers
--   public.set_grade_entries   the one way to enter them (the item's teacher)
--   private.class_grade_of     each item also says what was entered
--   public.my_class_grade      as before; a score not shared yet says nothing of it
--
-- lib/score-changes.ts works out the grade. Can (and must) go live before the code.
-- =============================================================================

alter table public.score_changes drop constraint score_changes_kind_check;
alter table public.score_changes add constraint score_changes_kind_check check (kind in ('fill', 'curve', 'set'));
-- Room for 70 out of 300 to stay 70: two decimals of a percent made it 69.99.
alter table public.score_changes alter column percent type numeric(9, 6);
comment on table public.score_changes is
  'A teacher''s change beside a score: a fill counts only while there is no real score, a set in place of one, a curve on top of either a real or a set one.';

create table public.grade_marks (
  activity_id uuid not null references public.activities (id) on delete cascade,
  student_id  uuid not null references public.profiles (id) on delete cascade,
  -- 'none' takes away a Late or Missing that STEMwise gave. Null: only a note.
  mark        text check (mark in ('none', 'late', 'missing')),
  -- late: points taken off. missing: what it counts as while there's no score.
  percent     numeric(9, 6) not null default 0 check (percent between 0 and 100),
  -- Picked with a real score there. One that wasn't ends when a real score comes in.
  over_score  boolean not null default false,
  -- Rich text, Short level; the student reads it with their grade.
  note        text check (length(note) between 1 and 5000),
  teacher_id  uuid not null references public.profiles (id) on delete cascade,
  changed_at  timestamptz not null default now(),
  primary key (activity_id, student_id),
  check (mark is not null or note is not null)
);
create index grade_marks_student_idx on public.grade_marks (student_id);
create index grade_marks_teacher_idx on public.grade_marks (teacher_id);
comment on table public.grade_marks is
  'A status a teacher picked for a student''s work, and a note to them. Students read theirs through my_class_grade.';

create table public.grade_log (
  id          bigint generated always as identity primary key,
  activity_id uuid not null references public.activities (id) on delete cascade,
  student_id  uuid not null references public.profiles (id) on delete cascade,
  teacher_id  uuid not null references public.profiles (id) on delete cascade,
  kind        text not null check (kind in ('fill', 'curve', 'set', 'mark', 'note', 'excused')),
  -- What it is now; null: taken away.
  value       jsonb,
  logged_at   timestamptz not null default now()
);
create index grade_log_cell_idx on public.grade_log (activity_id, student_id, id);
create index grade_log_student_idx on public.grade_log (student_id);
create index grade_log_teacher_idx on public.grade_log (teacher_id);
comment on table public.grade_log is 'What a teacher changed about a student''s grade on an item, and when. Only added to.';

alter table public.grade_marks enable row level security;
alter table public.grade_log enable row level security;
create policy grade_marks_select on public.grade_marks
  for select to authenticated using (teacher_id = (select auth.uid()));
create policy grade_log_select on public.grade_log
  for select to authenticated using (teacher_id = (select auth.uid()));
-- Like every table with a student (20270228120000).
create policy leave_out_test_student on public.grade_marks as restrictive for select to authenticated
  using (student_id is null or student_id <> all ((select private.left_out_students())::uuid[]));
create policy leave_out_test_student on public.grade_log as restrictive for select to authenticated
  using (student_id is null or student_id <> all ((select private.left_out_students())::uuid[]));
revoke all on public.grade_marks, public.grade_log from public, anon, authenticated, service_role;
grant select on public.grade_marks, public.grade_log to authenticated;

-- One line for each thing that changed. A change that's saved as a delete and
-- an insert leaves two lines with one time: the later one says what it is now.
create function private.log_grade_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  v_new jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  v_row jsonb := coalesce(v_new, v_old);
  v_uid uuid := coalesce((select auth.uid()), (v_row ->> 'teacher_id')::uuid);
begin
  -- An item or account being deleted takes its history with it.
  if not exists (select 1 from public.activities a where a.id = (v_row ->> 'activity_id')::uuid)
     or not exists (select 1 from public.profiles p where p.id = (v_row ->> 'student_id')::uuid)
     or not exists (select 1 from public.profiles p where p.id = v_uid) then
    return null;
  end if;
  if tg_table_name = 'score_changes' then
    insert into public.grade_log (activity_id, student_id, teacher_id, kind, value)
    values ((v_row ->> 'activity_id')::uuid, (v_row ->> 'student_id')::uuid, v_uid, v_row ->> 'kind', v_new -> 'percent');
  elsif tg_table_name = 'excused_work' then
    insert into public.grade_log (activity_id, student_id, teacher_id, kind, value)
    values ((v_row ->> 'activity_id')::uuid, (v_row ->> 'student_id')::uuid, v_uid, 'excused', case when v_new is not null then 'true'::jsonb end);
  else
    if (v_old ->> 'mark', v_old ->> 'percent') is distinct from (v_new ->> 'mark', v_new ->> 'percent')
       and coalesce(v_old ->> 'mark', v_new ->> 'mark') is not null then
      insert into public.grade_log (activity_id, student_id, teacher_id, kind, value)
      values ((v_row ->> 'activity_id')::uuid, (v_row ->> 'student_id')::uuid, v_uid, 'mark',
              case when v_new ->> 'mark' is not null then jsonb_build_object('mark', v_new -> 'mark', 'percent', v_new -> 'percent') end);
    end if;
    if (v_old ->> 'note') is distinct from (v_new ->> 'note') then
      insert into public.grade_log (activity_id, student_id, teacher_id, kind, value)
      values ((v_row ->> 'activity_id')::uuid, (v_row ->> 'student_id')::uuid, v_uid, 'note', case when v_new ->> 'note' is not null then 'true'::jsonb end);
    end if;
  end if;
  return null;
end;
$$;
revoke all on function private.log_grade_change() from public, anon, authenticated, service_role;
create trigger score_changes_log after insert or update or delete on public.score_changes
  for each row execute function private.log_grade_change();
create trigger grade_marks_log after insert or update or delete on public.grade_marks
  for each row execute function private.log_grade_change();
create trigger excused_work_log after insert or delete on public.excused_work
  for each row execute function private.log_grade_change();

-- p_rows: [{"activity_id", "student_id", ...}], with only what changes:
--   "fill", "set", "curve"   a percent, or null to take it away
--   "curve_over"             with a curve: may go over 100
--   "mark"                   'none', 'late', 'missing', or null to take it away
--   "mark_percent", "over_score"   with a mark
--   "note"                   rich text, or null
--   "excused"                true or false; "hand_in": true hands in what's under way
-- All of it is saved, or none of it. Work under way that would be excused
-- without "hand_in" stops it with MLPRG.
create function public.set_grade_entries(p_rows jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_role('teacher');
  v_row   jsonb;
  v_act   uuid;
  v_who   uuid;
  v_kind  text;
  v_type  text;
begin
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) not between 1 and 500 then
    raise exception 'mastery_lab: invalid request' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_rows) r
              where jsonb_typeof(r) <> 'object'
                 or coalesce(jsonb_typeof(r -> 'activity_id'), '') <> 'string'
                 or coalesce(jsonb_typeof(r -> 'student_id'), '') <> 'string'
                 or coalesce(jsonb_typeof(r -> 'fill'), 'null') not in ('number', 'null')
                 or coalesce(jsonb_typeof(r -> 'set'), 'null') not in ('number', 'null')
                 or coalesce(jsonb_typeof(r -> 'curve'), 'null') not in ('number', 'null')
                 or coalesce(jsonb_typeof(r -> 'curve_over'), 'null') not in ('boolean', 'null')
                 or coalesce(jsonb_typeof(r -> 'mark'), 'null') not in ('string', 'null')
                 or coalesce(jsonb_typeof(r -> 'mark_percent'), 'null') not in ('number', 'null')
                 or coalesce(jsonb_typeof(r -> 'over_score'), 'null') not in ('boolean', 'null')
                 or coalesce(jsonb_typeof(r -> 'note'), 'null') not in ('string', 'null')
                 or coalesce(jsonb_typeof(r -> 'excused'), 'boolean') <> 'boolean'
                 or coalesce(jsonb_typeof(r -> 'hand_in'), 'null') not in ('boolean', 'null')
                 or coalesce(r ->> 'mark', 'none') not in ('none', 'late', 'missing')
                 or length(r ->> 'note') > 5000)
     or (select count(distinct (r ->> 'activity_id', r ->> 'student_id')) from jsonb_array_elements(p_rows) r) <> jsonb_array_length(p_rows) then
    raise exception 'mastery_lab: invalid request' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_rows) r
              where (r ->> 'fill')::numeric not between 0 and 200 or (r ->> 'set')::numeric not between 0 and 200
                 or (r ->> 'curve')::numeric not between 0 and 200 or (r ->> 'mark_percent')::numeric not between 0 and 100) then
    raise exception 'mastery_lab: a score is from 0 to 200 percent' using errcode = '22023';
  end if;

  -- Locked in one order, so two saves at once can't mix or wait for each other.
  perform 1 from public.activities a
    where a.id in (select (r ->> 'activity_id')::uuid from jsonb_array_elements(p_rows) r)
    order by a.id for update;
  if exists (select 1 from jsonb_array_elements(p_rows) r
              where not exists (select 1 from public.activities a
                                  join public.classes c on c.course_id = a.course_id
                                  join public.class_enrollments e on e.class_id = c.id
                                 where a.id = (r ->> 'activity_id')::uuid and a.teacher_id = v_uid
                                   and a.kind in ('practice', 'lab', 'test', 'video', 'handin')
                                   and e.student_id = (r ->> 'student_id')::uuid
                                   and not private.is_test_student(e.student_id))) then
    perform private.deny();
  end if;

  for v_row in select r from jsonb_array_elements(p_rows) r loop
    v_act := (v_row ->> 'activity_id')::uuid;
    v_who := (v_row ->> 'student_id')::uuid;

    if v_row ? 'excused' then
      if (public.set_work_excused(v_act, v_who, (v_row ->> 'excused')::boolean, coalesce((v_row ->> 'hand_in')::boolean, false))
          -> 'in_progress') = 'true'::jsonb then
        raise exception 'mastery_lab: the student is partway through this' using errcode = 'MLPRG';
      end if;
    end if;

    foreach v_kind in array array['fill', 'set', 'curve'] loop
      continue when not v_row ? v_kind;
      if v_row ->> v_kind is null then
        delete from public.score_changes s where s.activity_id = v_act and s.student_id = v_who and s.kind = v_kind;
      else
        insert into public.score_changes as s (activity_id, student_id, kind, percent, allow_over, teacher_id)
        values (v_act, v_who, v_kind, (v_row ->> v_kind)::numeric,
                v_kind = 'curve' and coalesce((v_row ->> 'curve_over')::boolean, false), v_uid)
        on conflict (activity_id, student_id, kind) do update
          set percent = excluded.percent, allow_over = excluded.allow_over, teacher_id = excluded.teacher_id, changed_at = now()
          where (s.percent, s.allow_over) is distinct from (excluded.percent, excluded.allow_over);
      end if;
    end loop;

    if v_row ? 'mark' or v_row ? 'note' then
      v_type := null;
      insert into public.grade_marks as m (activity_id, student_id, mark, percent, over_score, note, teacher_id)
      select v_act, v_who, x.mark, x.percent, x.over_score, x.note, v_uid
        from (select case when v_row ? 'mark' then v_row ->> 'mark' else o.mark end as mark,
                     case when v_row ->> 'mark' is not null then coalesce((v_row ->> 'mark_percent')::numeric, 0)
                          when v_row ? 'mark' then 0 else coalesce(o.percent, 0) end as percent,
                     case when v_row ->> 'mark' is not null then coalesce((v_row ->> 'over_score')::boolean, false)
                          when v_row ? 'mark' then false else coalesce(o.over_score, false) end as over_score,
                     case when v_row ? 'note' then nullif(v_row ->> 'note', '') else o.note end as note
                from (select 1) one
                left join public.grade_marks o on o.activity_id = v_act and o.student_id = v_who) x
       where x.mark is not null or x.note is not null
      on conflict (activity_id, student_id) do update
        set mark = excluded.mark, percent = excluded.percent, over_score = excluded.over_score, note = excluded.note,
            teacher_id = excluded.teacher_id, changed_at = now()
      returning 'kept' into v_type;
      if v_type is null then
        delete from public.grade_marks m where m.activity_id = v_act and m.student_id = v_who;
      end if;
    end if;
  end loop;
end;
$$;
revoke all on function public.set_grade_entries(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.set_grade_entries(jsonb) to authenticated;

-- As in 20270315120000, plus what was typed and picked.
create or replace function private.class_grade_of(p_course_id uuid, p_student_id uuid)
returns jsonb
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_course public.courses;
  v_terms  public.term_dates;
begin
  select * into v_course from public.courses co where co.id = p_course_id;
  if v_course.id is null then
    perform private.deny();
  end if;
  v_terms := private.terms_of(p_course_id);
  return jsonb_build_object(
    'terms', private.terms_json(v_terms, p_course_id),
    'current_year', v_course.school_year = private.current_school_year(),
    'weighted', v_course.weighted_categories,
    'letters', private.letters_of(p_course_id),
    'categories', (select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'weight', g.weight, 'drop', g.drop_lowest) order by g.position), '[]'::jsonb)
                     from public.gradebook_categories g where g.course_id = p_course_id),
    -- The student's open periods here, for work they have in more than one.
    'periods', (select coalesce(jsonb_agg(c.id order by c.section, c.id), '[]'::jsonb)
                  from public.class_enrollments e join public.classes c on c.id = e.class_id
                 where c.course_id = p_course_id and c.archived_at is null
                   and e.student_id = p_student_id and e.status = 'active'),
    'items', (select coalesce(jsonb_agg(i.v || jsonb_build_object('term', t.term, 'part', t.part,
                                                                       'filled', f.percent, 'curve', k.percent, 'curve_over', coalesce(k.allow_over, false),
                                                                       'set', y.percent, 'mark', m.mark, 'mark_percent', m.percent, 'mark_over', m.over_score, 'note', m.note) order by i.n), '[]'::jsonb)
                from jsonb_array_elements(private.class_grade_items(p_course_id, p_student_id, v_course.teacher_id)) with ordinality i(v, n)
                left join (select it.item_id, it.term, it.part from private.item_terms(p_course_id, v_terms) it where v_terms.id is not null) t
                       on t.item_id = (i.v ->> 'item_id')::uuid
                left join public.score_changes f
                       on f.activity_id = (i.v ->> 'activity_id')::uuid and f.student_id = p_student_id and f.kind = 'fill'
                left join public.score_changes k
                       on k.activity_id = (i.v ->> 'activity_id')::uuid and k.student_id = p_student_id and k.kind = 'curve'
                left join public.score_changes y
                       on y.activity_id = (i.v ->> 'activity_id')::uuid and y.student_id = p_student_id and y.kind = 'set'
                left join public.grade_marks m
                       on m.activity_id = (i.v ->> 'activity_id')::uuid and m.student_id = p_student_id),
    'extra', (select coalesce(jsonb_agg(jsonb_build_object('id', x.item_id, 'category_id', x.category_id, 'title', x.title,
                                                           'points', x.points, 'possible', x.possible,
                                                           'term', case when v_terms.id is not null then private.extra_term(x.item_id, p_student_id, v_terms) end,
                                                           'part', case when private.has_quarters(p_course_id, v_terms) then private.extra_part(x.item_id, p_student_id, v_terms) end) order by x.title, x.item_id), '[]'::jsonb)
                from private.class_grade_extra(p_course_id, p_student_id) x));
end;
$$;

-- As in 20270315120000: nothing of what was entered for a score not shared yet,
-- and work with a typed score or a picked status is listed like any other.
create or replace function public.my_class_grade(p_course_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
  v     jsonb;
begin
  if not exists (select 1 from public.class_enrollments e join public.classes c on c.id = e.class_id
                  where c.course_id = p_course_id and e.student_id = v_uid and e.status = 'active' and c.archived_at is null) then
    perform private.deny();
  end if;
  v := private.class_grade_of(p_course_id, v_uid);
  return jsonb_set(v, '{items}', (
    select coalesce(jsonb_agg(
             case when (i -> 'released') = 'true'::jsonb then i
                  else i || jsonb_build_object(
                    'released', false, 'grade_pct', null, 'score_pct', null, 'earned', null, 'possible', null, 'late_deduction', 0,
                    'filled', null, 'curve', null, 'curve_over', false,
                    'set', null, 'mark', null, 'mark_percent', null, 'mark_over', null, 'note', null,
                    'status', case when i ->> 'status' = 'excused' then 'excused'
                                   when i ->> 'kind' <> 'handin' then 'score_hidden'
                                   when i ->> 'status' in ('late', 'late_score_pending') then 'late_score_pending'
                                   else 'score_pending' end) end order by n), '[]'::jsonb)
      from jsonb_array_elements(v -> 'items') with ordinality x(i, n)
     -- Work in a unit that isn't shown, or that hasn't opened, is listed only once it counts.
     where ((i -> 'shown') = 'true'::jsonb and (i ->> 'opens_at')::timestamptz <= now())
        or ((i -> 'released') = 'true'::jsonb
            and (jsonb_typeof(i -> 'grade_pct') = 'number' or jsonb_typeof(i -> 'filled') = 'number' or jsonb_typeof(i -> 'set') = 'number' or i ->> 'mark' in ('late', 'missing')
                 or i ->> 'status' in ('submitted', 'handed_in', 'complete', 'proficient')))));
end;
$$;
