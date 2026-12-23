-- =============================================================================
-- STEMwise: fill in empty scores, and curve scores (docs/grade-changes-design.md).
--
-- A change sits beside a student's score; the score itself is never touched, so
-- taking the change away brings back exactly what was there. Nothing stored is
-- changed here, and no class starts with any.
--
--   public.score_changes       one row per item, student and kind (fill, curve)
--   public.set_score_changes   sets or takes away changes (the item's teacher),
--                              and answers with what was there, for Undo
--   private.class_grade_of     each item also says how it was changed
--   public.my_class_grade      as before; a score not shared yet says nothing of a curve
--
-- lib/score-changes.ts works out the grade from the score and its change.
-- Can (and must) go live before the code.
-- =============================================================================

create table public.score_changes (
  activity_id uuid not null references public.activities (id) on delete cascade,
  student_id  uuid not null references public.profiles (id) on delete cascade,
  kind        text not null check (kind in ('fill', 'curve')),
  -- fill: the score. curve: what's added to the score.
  percent     numeric(6, 2) not null check (percent between 0 and 200),
  -- curve: the score may go over 100.
  allow_over  boolean not null default false,
  teacher_id  uuid not null references public.profiles (id) on delete cascade,
  changed_at  timestamptz not null default now(),
  primary key (activity_id, student_id, kind)
);
create index score_changes_student_idx on public.score_changes (student_id);
create index score_changes_teacher_idx on public.score_changes (teacher_id);
comment on table public.score_changes is
  'A teacher''s change beside a score: a fill counts only while there is no real score, a curve only while there is one.';

-- Students read theirs through my_class_grade, which leaves out scores not shared yet.
alter table public.score_changes enable row level security;
create policy score_changes_select on public.score_changes
  for select to authenticated
  using (teacher_id = (select auth.uid()));
-- Like every table with a student (20270228120000).
create policy leave_out_test_student on public.score_changes as restrictive for select to authenticated
  using (student_id is null or student_id <> all ((select private.left_out_students())::uuid[]));
revoke all on public.score_changes from public, anon, authenticated, service_role;
grant select on public.score_changes to authenticated;

-- p_rows: [{"student_id", "percent" (null takes the change away), "allow_over"}].
-- Answers with the same students' rows as they were, in the same shape.
create function public.set_score_changes(p_activity_id uuid, p_kind text, p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_role('teacher');
  v_course uuid;
  v_before jsonb;
begin
  -- Locked, so two changes at once can't mix.
  select a.course_id into v_course from public.activities a
   where a.id = p_activity_id and a.teacher_id = v_uid and a.kind in ('practice', 'lab', 'test', 'video', 'handin')
     for update;
  if v_course is null then
    perform private.deny();
  end if;
  if p_kind is null or p_kind not in ('fill', 'curve') or jsonb_typeof(p_rows) is distinct from 'array'
     or jsonb_array_length(p_rows) not between 1 and 1000 then
    raise exception 'mastery_lab: invalid request' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_rows) r
              where jsonb_typeof(r) <> 'object'
                 or coalesce(jsonb_typeof(r -> 'student_id'), '') <> 'string'
                 or coalesce(jsonb_typeof(r -> 'percent'), 'null') not in ('number', 'null')
                 or coalesce(jsonb_typeof(r -> 'allow_over'), 'null') not in ('boolean', 'null'))
     or (select count(distinct r ->> 'student_id') from jsonb_array_elements(p_rows) r) <> jsonb_array_length(p_rows) then
    raise exception 'mastery_lab: invalid request' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_rows) r where (r ->> 'percent')::numeric not between 0 and 200) then
    raise exception 'mastery_lab: a score is from 0 to 200 percent' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_rows) r
              where not exists (select 1 from public.class_enrollments e join public.classes c on c.id = e.class_id
                                 where c.course_id = v_course and e.student_id = (r ->> 'student_id')::uuid
                                   and not private.is_test_student(e.student_id))) then
    perform private.deny();
  end if;

  select jsonb_agg(jsonb_build_object('student_id', r ->> 'student_id', 'percent', s.percent, 'allow_over', coalesce(s.allow_over, false)))
    into v_before
    from jsonb_array_elements(p_rows) r
    left join public.score_changes s
           on s.activity_id = p_activity_id and s.student_id = (r ->> 'student_id')::uuid and s.kind = p_kind;

  delete from public.score_changes s
   using jsonb_array_elements(p_rows) r
   where s.activity_id = p_activity_id and s.kind = p_kind and s.student_id = (r ->> 'student_id')::uuid;
  insert into public.score_changes (activity_id, student_id, kind, percent, allow_over, teacher_id)
  select p_activity_id, (r ->> 'student_id')::uuid, p_kind, (r ->> 'percent')::numeric,
         p_kind = 'curve' and coalesce((r ->> 'allow_over')::boolean, false), v_uid
    from jsonb_array_elements(p_rows) r
   where r ->> 'percent' is not null;
  return v_before;
end;
$$;
revoke all on function public.set_score_changes(uuid, text, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.set_score_changes(uuid, text, jsonb) to authenticated;

-- As in 20270226120000, plus each item's change.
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
                                                                       'filled', f.percent, 'curve', k.percent, 'curve_over', coalesce(k.allow_over, false)) order by i.n), '[]'::jsonb)
                from jsonb_array_elements(private.class_grade_items(p_course_id, p_student_id, v_course.teacher_id)) with ordinality i(v, n)
                left join (select it.item_id, it.term, it.part from private.item_terms(p_course_id, v_terms) it where v_terms.id is not null) t
                       on t.item_id = (i.v ->> 'item_id')::uuid
                left join public.score_changes f
                       on f.activity_id = (i.v ->> 'activity_id')::uuid and f.student_id = p_student_id and f.kind = 'fill'
                left join public.score_changes k
                       on k.activity_id = (i.v ->> 'activity_id')::uuid and k.student_id = p_student_id and k.kind = 'curve'),
    'extra', (select coalesce(jsonb_agg(jsonb_build_object('id', x.item_id, 'category_id', x.category_id, 'title', x.title,
                                                           'points', x.points, 'possible', x.possible,
                                                           'term', case when v_terms.id is not null then private.extra_term(x.item_id, p_student_id, v_terms) end,
                                                           'part', case when private.has_quarters(p_course_id, v_terms) then private.extra_part(x.item_id, p_student_id, v_terms) end) order by x.title, x.item_id), '[]'::jsonb)
                from private.class_grade_extra(p_course_id, p_student_id) x));
end;
$$;

-- As in 20270221120000, plus the change: none for a score not shared yet, and
-- filled-in work is listed like any other that counts.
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
                    'status', case when i ->> 'status' = 'excused' then 'excused'
                                   when i ->> 'kind' <> 'handin' then 'score_hidden'
                                   when i ->> 'status' in ('late', 'late_score_pending') then 'late_score_pending'
                                   else 'score_pending' end) end order by n), '[]'::jsonb)
      from jsonb_array_elements(v -> 'items') with ordinality x(i, n)
     -- Work in a unit that isn't shown, or that hasn't opened, is listed only once it counts.
     where ((i -> 'shown') = 'true'::jsonb and (i ->> 'opens_at')::timestamptz <= now())
        or ((i -> 'released') = 'true'::jsonb
            and (jsonb_typeof(i -> 'grade_pct') = 'number' or jsonb_typeof(i -> 'filled') = 'number' or i ->> 'status' in ('submitted', 'handed_in', 'complete', 'proficient')))));
end;
$$;
