-- =============================================================================
-- STEMwise: quarters and the other semester choices
-- (docs/letter-grades-semesters-design.md, step 6).
--
-- How a school's semesters work, which only an admin sets, for every class or
-- for one. The defaults are what step 5 does, so nothing changes until an
-- admin applies something else. No stored score changes. The database can (and
-- must) go live before the code.
--
--   school_grading.semesters, course_grading.semesters   the choices, and a draft of each
--   term_dates.q1_ends_on, q3_ends_on   where each semester splits into quarters
--   activities.counts_part              the teacher's pick of a quarter (11 to 14) or semester exam (21, 22)
--   private.semester_rules_of           the choices a class uses
--   private.has_quarters, exam_share, part_on, extra_part, refuse_late
--   public.admin_semester_rules, save_semester_rules, apply_semester_rules, undo_semester_rules, save_quarter_dates (admin)
--   public.late_work_closed             a student's: can't be handed in, its semester is closed
--   item_terms, class_terms, term_ended, terms_json, class_grade_of, class_grade_setup, set_item_term, item_term_view,
--   lock_my_hand_in, undo_grading_draft, course_grading_view   as before, plus the above
-- =============================================================================

create function private.default_semester_rules()
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select '{"terms": "semesters", "carry_on": false, "shares": null, "year_grade": false, "late_work": true}'::jsonb;
$$;

alter table public.school_grading add column semesters jsonb not null default '{}'::jsonb, add column semesters_draft jsonb;
alter table public.course_grading add column semesters jsonb not null default '{}'::jsonb, add column semesters_draft jsonb;
alter table public.term_dates
  add column q1_ends_on date, add column q3_ends_on date,
  add constraint term_dates_quarters check (
    (q1_ends_on is null) = (q3_ends_on is null)
    and (q1_ends_on is null or (q1_ends_on >= starts_on and q1_ends_on < s1_ends_on and q3_ends_on >= s2_starts_on and q3_ends_on < ends_on)));
alter table public.activities
  add column counts_part smallint check (counts_part in (11, 12, 13, 14, 21, 22)),
  add constraint activities_counts_part_in check (counts_part is null or counts_in is not distinct from
    case when counts_part in (11, 12, 21) then 1 else 2 end);

-- New semester dates the quarters no longer fit: the quarters have to be set again.
create function private.keep_quarters_in_order()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.q1_ends_on is not null
     and not (new.q1_ends_on >= new.starts_on and new.q1_ends_on < new.s1_ends_on
              and new.q3_ends_on >= new.s2_starts_on and new.q3_ends_on < new.ends_on) then
    new.q1_ends_on := null;
    new.q3_ends_on := null;
  end if;
  return new;
end;
$$;
create trigger term_dates_keep_quarters before update of starts_on, s1_ends_on, s2_starts_on, ends_on on public.term_dates
  for each row execute function private.keep_quarters_in_order();

-- -----------------------------------------------------------------------------
-- The choices
-- -----------------------------------------------------------------------------

create function private.semester_rules_of(p_course_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select private.default_semester_rules()
         || coalesce((select sg.semesters from public.school_grading sg), '{}'::jsonb)
         || coalesce((select cg.semesters from public.course_grading cg where cg.course_id = p_course_id), '{}'::jsonb);
$$;

-- Only what's different from the defaults (or, for a class, from the school's).
create function private.check_semester_rules(p jsonb)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p is null or jsonb_typeof(p) <> 'object'
     or exists (select 1 from jsonb_object_keys(p) k where k not in ('terms', 'carry_on', 'shares', 'year_grade', 'late_work'))
     or (p ? 'terms' and coalesce(p ->> 'terms', '') not in ('semesters', 'quarters', 'year'))
     or (p ? 'carry_on' and jsonb_typeof(p -> 'carry_on') <> 'boolean')
     or (p ? 'year_grade' and jsonb_typeof(p -> 'year_grade') <> 'boolean')
     or (p ? 'late_work' and jsonb_typeof(p -> 'late_work') <> 'boolean')
     or (p ? 'shares' and jsonb_typeof(p -> 'shares') not in ('null', 'array')) then
    raise exception 'mastery_lab: invalid settings' using errcode = '22023';
  end if;
  if jsonb_typeof(p -> 'shares') = 'array' then
    if jsonb_array_length(p -> 'shares') <> 3
       or exists (select 1 from jsonb_array_elements(p -> 'shares') e(v) where jsonb_typeof(e.v) <> 'number') then
      raise exception 'mastery_lab: invalid settings' using errcode = '22023';
    end if;
    if exists (select 1 from jsonb_array_elements_text(p -> 'shares') e(v) where e.v::numeric <> trunc(e.v::numeric) or e.v::numeric not between 0 and 100)
       or (select sum(e.v::numeric) from jsonb_array_elements_text(p -> 'shares') e(v)) <> 100
       or (p -> 'shares' ->> 0)::numeric + (p -> 'shares' ->> 1)::numeric = 0 then
      raise exception 'mastery_lab: the quarters and the exam have to add up to 100' using errcode = '22023';
    end if;
  end if;
end;
$$;

-- The dates a class uses. None when its grades are for the whole year.
create or replace function private.terms_of(p_course_id uuid)
returns public.term_dates
language sql
stable
set search_path = ''
as $$
  select t.* from public.courses co join public.term_dates t
      on t.course_id = co.id or (t.course_id is null and t.school_year = co.school_year)
   where co.id = p_course_id and private.semester_rules_of(co.id) ->> 'terms' <> 'year'
   order by t.course_id nulls last limit 1;
$$;

create function private.has_quarters(p_course_id uuid, p_terms public.term_dates)
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce((p_terms).q1_ends_on is not null and private.semester_rules_of(p_course_id) ->> 'terms' = 'quarters', false);
$$;

-- The exam's share of a semester grade; 0 when it has none.
create function private.exam_share(p_course_id uuid)
returns numeric
language sql
stable
set search_path = ''
as $$
  select case when r.v ->> 'terms' = 'quarters' and not (r.v ->> 'carry_on')::boolean and jsonb_typeof(r.v -> 'shares') = 'array'
              then (r.v -> 'shares' ->> 2)::numeric else 0 end
    from (select private.semester_rules_of(p_course_id) as v) r;
$$;

-- The quarter a date is in, within a semester: work counted in Semester 1 with
-- a later date is in its last quarter.
create function private.part_on(p_at timestamptz, p_semester integer, p_terms public.term_dates)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case p_semester
    when 1 then case when (p_at at time zone (p_terms).time_zone)::date <= (p_terms).q1_ends_on then 11 else 12 end
    else case when (p_at at time zone (p_terms).time_zone)::date <= (p_terms).q3_ends_on then 13 else 14 end end;
$$;

create or replace function private.item_terms(p_course_id uuid, p_terms public.term_dates)
returns table (item_id uuid, class_id uuid, activity_id uuid, term integer, part integer)
language sql
stable
set search_path = ''
as $$
  select x.id, x.class_id, a.id,
         coalesce(si.term,
           case co.runs when 's1' then 1 when 's2' then 2
             else coalesce(a.counts_in::integer, private.term_on(coalesce(x.due_at, x.opens_at), p_terms)) end),
         case when q.on then case
           -- The teacher's pick, unless it's an exam and exams have no share now.
           when si.part is not null and (si.part < 20 or q.exam) then si.part::integer
           when si.term is null and co.runs = 'year' and a.counts_part is not null and (a.counts_part < 20 or q.exam) then a.counts_part::integer
           else private.part_on(coalesce(x.due_at, x.opens_at), coalesce(si.term,
             case co.runs when 's1' then 1 when 's2' then 2
               else coalesce(a.counts_in::integer, private.term_on(coalesce(x.due_at, x.opens_at), p_terms)) end), p_terms) end end
    from public.activities a
    join public.courses co on co.id = a.course_id
    cross join (select private.has_quarters(p_course_id, p_terms) as on, private.exam_share(p_course_id) > 0 as exam) q
    join lateral (
      select s.id, s.class_id, s.due_at, s.opens_at from public.assignments s where s.review_id = a.review_id
      union all
      select s.id, s.class_id, s.due_at, s.opens_at from public.lab_assignments s where s.activity_id = a.id
      union all
      select s.id, s.class_id, s.closes_at, s.opens_at from public.assessment_assignments s where s.assessment_id = a.assessment_id
      union all
      select s.id, s.class_id, s.due_at, s.opens_at from public.video_assignments s where s.video_id = a.video_id
      union all
      select s.id, s.class_id, s.due_at, s.opens_at from public.hand_in_assignments s where s.hand_in_id = a.hand_in_id
    ) x on true
    join public.classes c on c.id = x.class_id and c.course_id = p_course_id
    left join lateral (select private.semester_of(i.term) as term, i.part from public.semester_items i
                        where i.course_id = p_course_id and i.item_id = x.id order by i.part nulls last, i.term limit 1) si on true
   where a.course_id = p_course_id;
$$;

-- Extra credit's quarter: its practice's, like extra_term.
create function private.extra_part(p_item_id uuid, p_student_id uuid, p_terms public.term_dates)
returns integer
language sql
stable
set search_path = ''
as $$
  select coalesce(
    (select ac.counts_part::integer from public.activities ac
      where ac.review_id = x.review_id and ac.course_id = x.course_id
        and (ac.counts_part < 20 or private.exam_share(x.course_id) > 0)),
    private.part_on(coalesce(
      (select max(a.due_at)
         from public.activities ac
         join public.assignments a on a.review_id = ac.review_id
         join public.classes c on c.id = a.class_id and c.course_id = x.course_id
         join public.class_enrollments e on e.class_id = a.class_id and e.student_id = p_student_id
        where ac.course_id = x.course_id and (ac.review_id = x.review_id or ac.unit_id = x.unit_id)),
      x.created_at), private.extra_term(p_item_id, p_student_id, p_terms), p_terms))
    from public.star_extra_credit x where x.id = p_item_id;
$$;

create or replace function private.class_terms(p_course_id uuid, p_terms public.term_dates)
returns setof integer
language sql
stable
set search_path = ''
as $$
  select n.t from unnest(array[11, 12, 1, 13, 14, 2]) with ordinality n(t, i) join public.courses co on co.id = p_course_id
   where (p_terms).id is not null and (co.runs = 'year' or co.runs = 's' || private.semester_of(n.t))
     and (n.t < 10 or private.has_quarters(p_course_id, p_terms))
   order by n.i;
$$;

create or replace function private.term_ended(p_terms public.term_dates, p_term integer)
returns boolean
language sql
stable
set search_path = ''
as $$
  select (now() at time zone (p_terms).time_zone)::date >= case p_term
    when 11 then (p_terms).q1_ends_on when 13 then (p_terms).q3_ends_on
    when 1 then (p_terms).s1_ends_on when 12 then (p_terms).s1_ends_on else (p_terms).ends_on end;
$$;

create or replace function private.terms_json(p_terms public.term_dates, p_course_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select case when (p_terms).id is not null then jsonb_build_object(
    'starts_on', (p_terms).starts_on, 's1_ends_on', (p_terms).s1_ends_on,
    's2_starts_on', (p_terms).s2_starts_on, 'ends_on', (p_terms).ends_on,
    'q1_ends_on', (p_terms).q1_ends_on, 'q3_ends_on', (p_terms).q3_ends_on,
    'quarters', p_course_id is not null and private.has_quarters(p_course_id, p_terms),
    'rules', case when p_course_id is not null then private.semester_rules_of(p_course_id) end,
    'only', (select case co.runs when 's1' then 1 when 's2' then 2 end from public.courses co where co.id = p_course_id),
    'today', (now() at time zone (p_terms).time_zone)::date,
    'current', case when (now() at time zone (p_terms).time_zone)::date < (p_terms).s2_starts_on then 1 else 2 end) end;
$$;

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
    'items', (select coalesce(jsonb_agg(i.v || jsonb_build_object('term', t.term, 'part', t.part) order by i.n), '[]'::jsonb)
                from jsonb_array_elements(private.class_grade_items(p_course_id, p_student_id, v_course.teacher_id)) with ordinality i(v, n)
                left join (select it.item_id, it.term, it.part from private.item_terms(p_course_id, v_terms) it where v_terms.id is not null) t
                       on t.item_id = (i.v ->> 'item_id')::uuid),
    'extra', (select coalesce(jsonb_agg(jsonb_build_object('id', x.item_id, 'category_id', x.category_id, 'title', x.title,
                                                           'points', x.points, 'possible', x.possible,
                                                           'term', case when v_terms.id is not null then private.extra_term(x.item_id, p_student_id, v_terms) end,
                                                           'part', case when private.has_quarters(p_course_id, v_terms) then private.extra_part(x.item_id, p_student_id, v_terms) end) order by x.title, x.item_id), '[]'::jsonb)
                from private.class_grade_extra(p_course_id, p_student_id) x));
end;
$$;

create or replace function public.class_grade_setup(p_course_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_terms public.term_dates;
begin
  perform private.require_course_teacher(p_course_id);
  v_terms := private.terms_of(p_course_id);
  return jsonb_build_object(
    'terms', private.terms_json(v_terms, p_course_id),
    'item_terms', (select coalesce(jsonb_object_agg(it.item_id, it.term), '{}'::jsonb)
                     from private.item_terms(p_course_id, v_terms) it where v_terms.id is not null),
    'item_parts', (select coalesce(jsonb_object_agg(it.item_id, it.part), '{}'::jsonb)
                     from private.item_terms(p_course_id, v_terms) it where v_terms.id is not null and it.part is not null),
    'weighted', (select co.weighted_categories from public.courses co where co.id = p_course_id),
    'letters', private.letters_of(p_course_id),
    'categories', (select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'weight', g.weight, 'drop', g.drop_lowest) order by g.position), '[]'::jsonb)
                     from public.gradebook_categories g where g.course_id = p_course_id),
    'item_categories', (select coalesce(jsonb_object_agg(a.id, a.category_id), '{}'::jsonb)
                          from public.activities a where a.course_id = p_course_id and a.category_id is not null),
    'item_points', (select coalesce(jsonb_object_agg(a.id, private.item_points(a.id)), '{}'::jsonb)
                      from public.activities a where a.course_id = p_course_id
                       and a.kind in ('practice', 'lab', 'test', 'video', 'handin')),
    'extra', (select coalesce(jsonb_agg(jsonb_build_object('student_id', x.student_id, 'category_id', x.category_id, 'points', x.points,
                                                           'term', case when v_terms.id is not null then private.extra_term(x.item_id, x.student_id, v_terms) end,
                                                           'part', case when private.has_quarters(p_course_id, v_terms) then private.extra_part(x.item_id, x.student_id, v_terms) end)), '[]'::jsonb)
                from private.class_grade_extra(p_course_id, null) x),
    -- Counted scores the student can't see yet: "period:item:student".
    'hidden', (select coalesce(jsonb_agg(h.k), '[]'::jsonb) from (
                 select t.class_id || ':' || t.activity_id || ':' || t.student_id as k
                   from public.test_gradebook_cells t
                  where t.course_id = p_course_id and t.live and t.counted_attempt_id is not null
                    and not private.results_released(t.counted_attempt_id)
                 union all
                 select g.class_id || ':' || g.activity_id || ':' || g.student_id
                   from public.hand_in_gradebook_cells g
                  where g.course_id = p_course_id and g.live and g.graded_version_id is not null
                    and not private.hand_in_released(g.graded_version_id)) h));
end;
$$;

-- -----------------------------------------------------------------------------
-- The admin
-- -----------------------------------------------------------------------------

create function public.admin_semester_rules()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('admin');
begin
  return (select jsonb_build_object(
    'settings', private.default_semester_rules() || sg.semesters,
    'draft', private.default_semester_rules() || sg.semesters_draft,
    'classes', (select coalesce(jsonb_object_agg(cg.course_id, jsonb_build_object('settings', cg.semesters, 'draft', cg.semesters_draft)), '{}'::jsonb)
                  from public.course_grading cg join public.courses co on co.id = cg.course_id
                 where co.archived_at is null and co.school_year = private.current_school_year()))
    from public.school_grading sg);
end;
$$;

create function public.save_semester_rules(p_course_id uuid, p_settings jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('admin');
begin
  perform private.check_semester_rules(p_settings);
  if p_course_id is null then
    update public.school_grading sg
       set semesters_draft = case when private.default_semester_rules() || p_settings <> private.default_semester_rules() || sg.semesters then p_settings end
     where sg.only_row;
    return;
  end if;
  if not exists (select 1 from public.courses co where co.id = p_course_id) then
    perform private.deny();
  end if;
  insert into public.course_grading as cg (course_id, semesters_draft) values (p_course_id, nullif(p_settings, '{}'::jsonb))
  on conflict (course_id) do update set semesters_draft = nullif(p_settings, cg.semesters);
end;
$$;

-- Semesters, quarters or the whole year can't change under a closed one.
create function public.apply_semester_rules(p_course_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_role('admin');
  v_before jsonb;
begin
  select coalesce(jsonb_object_agg(co.id, private.semester_rules_of(co.id) ->> 'terms'), '{}'::jsonb) into v_before
    from public.courses co where co.school_year = private.current_school_year() and (p_course_id is null or co.id = p_course_id);
  if p_course_id is null then
    update public.school_grading sg set semesters = sg.semesters_draft, semesters_draft = null, updated_at = now() where sg.semesters_draft is not null;
  else
    update public.course_grading cg set semesters = cg.semesters_draft, semesters_draft = null, updated_at = now()
     where cg.course_id = p_course_id and cg.semesters_draft is not null;
  end if;
  perform private.dates_can_change(array(select b.key::uuid from jsonb_each_text(v_before) b
                                          where private.semester_rules_of(b.key::uuid) ->> 'terms' <> b.value));
end;
$$;

create function public.undo_semester_rules(p_course_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('admin');
begin
  if p_course_id is null then
    update public.school_grading sg set semesters_draft = null where sg.only_row;
  else
    update public.course_grading cg set semesters_draft = null where cg.course_id = p_course_id;
  end if;
end;
$$;

create or replace function public.undo_grading_draft(p_course_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('admin');
begin
  if p_course_id is null then
    update public.school_grading sg set draft = null, updated_at = now() where sg.only_row;
  else
    update public.course_grading cg set draft = null, updated_at = now() where cg.course_id = p_course_id;
    -- Never applied, so there's nothing different left.
    delete from public.course_grading cg where cg.course_id = p_course_id and cg.settings = '{}'::jsonb
       and cg.semesters = '{}'::jsonb and cg.semesters_draft is null;
  end if;
end;
$$;

-- "Go back to the school's settings", right away.
create or replace function public.clear_course_grading(p_course_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_role('admin');
  v_terms text := private.semester_rules_of(p_course_id) ->> 'terms';
begin
  delete from public.course_grading cg where cg.course_id = p_course_id;
  if private.semester_rules_of(p_course_id) ->> 'terms' <> v_terms then
    perform private.dates_can_change(array[p_course_id]);
  end if;
end;
$$;

-- Where each semester splits, on the school's dates (p_course_id null) or a class's own.
create function public.save_quarter_dates(p_course_id uuid, p_q1_ends_on date, p_q3_ends_on date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('admin');
  v_row public.term_dates;
begin
  select * into v_row from public.term_dates t
   where t.school_year = private.current_school_year() and t.course_id is not distinct from p_course_id for update;
  if v_row.id is null then
    raise exception 'mastery_lab: save the semester dates first' using errcode = '55000';
  end if;
  if p_q1_ends_on is null or p_q3_ends_on is null
     or not (p_q1_ends_on >= v_row.starts_on and p_q1_ends_on < v_row.s1_ends_on
             and p_q3_ends_on >= v_row.s2_starts_on and p_q3_ends_on < v_row.ends_on) then
    raise exception 'mastery_lab: Quarter 1 has to end inside Semester 1, and Quarter 3 inside Semester 2' using errcode = '22023';
  end if;
  if (v_row.q1_ends_on, v_row.q3_ends_on) is not distinct from (p_q1_ends_on, p_q3_ends_on) then
    return;
  end if;
  perform private.dates_can_change(private.courses_on_dates(p_course_id));
  update public.term_dates t set q1_ends_on = p_q1_ends_on, q3_ends_on = p_q3_ends_on, updated_at = now() where t.id = v_row.id;
end;
$$;

-- -----------------------------------------------------------------------------
-- The teacher
-- -----------------------------------------------------------------------------

create or replace function public.course_grading_view(p_course_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_course_teacher(p_course_id);
  return private.grading_of(p_course_id) || jsonb_build_object(
    'show_letters', (select co.show_letters from public.courses co where co.id = p_course_id),
    'semesters', private.semester_rules_of(p_course_id), 'terms', private.terms_json(private.terms_of(p_course_id), p_course_id),
    'own', exists (select 1 from public.course_grading cg where cg.course_id = p_course_id and (cg.settings <> '{}'::jsonb or cg.semesters <> '{}'::jsonb)));
end;
$$;

create or replace function public.set_item_term(p_activity_id uuid, p_term integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  if p_term is not null and (p_term not in (1, 2, 11, 12, 13, 14, 21, 22)
                             or (p_term > 2 and not exists (select 1 from public.activities a where a.id = p_activity_id and a.teacher_id = v_uid
                                                              and private.has_quarters(a.course_id, private.terms_of(a.course_id))
                                                              and (p_term < 20 or private.exam_share(a.course_id) > 0)))) then
    raise exception 'mastery_lab: choose where it counts from the list' using errcode = '22023';
  end if;
  -- Neither out of a closed semester nor into one.
  if exists (select 1 from public.activities a
               join public.semester_closings k on k.course_id = a.course_id and k.closed_at is not null
              where a.id = p_activity_id and a.teacher_id = v_uid
                and (k.term in (p_term, private.semester_of(p_term))
                     or exists (select 1 from private.item_terms(a.course_id, private.terms_of(a.course_id)) it
                                 where it.activity_id = a.id and k.term in (it.term, it.part)))) then
    raise exception 'mastery_lab: that semester is closed, so what counts in it can''t change' using errcode = '55000';
  end if;
  update public.activities a set counts_in = private.semester_of(p_term), counts_part = case when p_term > 2 then p_term end where a.id = p_activity_id and a.teacher_id = v_uid;
  if not found then
    perform private.deny();
  end if;
end;
$$;

create or replace function public.item_term_view(p_activity_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_role('teacher');
  v_act   public.activities;
  v_terms public.term_dates;
begin
  select * into v_act from public.activities a where a.id = p_activity_id and a.teacher_id = v_uid;
  if v_act.id is null then
    perform private.deny();
  end if;
  v_terms := private.terms_of(v_act.course_id);
  if v_terms.id is null or exists (select 1 from public.courses co where co.id = v_act.course_id and co.runs <> 'year') then
    return null;
  end if;
  return jsonb_build_object(
    -- It counted in a semester that's closed.
    'closed', (select max(k.term) from private.item_terms(v_act.course_id, v_terms) it
                join public.semester_closings k on k.course_id = v_act.course_id and k.closed_at is not null and k.term in (it.term, it.part)
                where it.activity_id = v_act.id),
    'quarters', private.has_quarters(v_act.course_id, v_terms),
    'exam', private.exam_share(v_act.course_id) > 0,
    'counts_part', (select a.counts_part from public.activities a where a.id = p_activity_id),
    'counts_in', (select a.counts_in from public.activities a where a.id = p_activity_id),
    -- By date alone, in each open period.
    'by_date', (select coalesce(jsonb_agg(distinct case when private.has_quarters(v_act.course_id, v_terms)
                                then private.part_on(coalesce(x.due_at, x.opens_at), private.term_on(coalesce(x.due_at, x.opens_at), v_terms), v_terms)
                                else private.term_on(coalesce(x.due_at, x.opens_at), v_terms) end), '[]'::jsonb)
                  from (select s.class_id, s.due_at, s.opens_at from public.assignments s
                         where s.review_id = v_act.review_id and s.archived_at is null
                        union all select s.class_id, s.due_at, s.opens_at from public.lab_assignments s
                         where s.activity_id = v_act.id and s.archived_at is null
                        union all select s.class_id, s.closes_at, s.opens_at from public.assessment_assignments s
                         where s.assessment_id = v_act.assessment_id
                        union all select s.class_id, s.due_at, s.opens_at from public.video_assignments s
                         where s.video_id = v_act.video_id
                        union all select s.class_id, s.due_at, s.opens_at from public.hand_in_assignments s
                         where s.hand_in_id = v_act.hand_in_id) x
                  join public.classes c on c.id = x.class_id and c.course_id = v_act.course_id and c.archived_at is null),
    'has_due', v_act.kind = 'test' or exists (
                 select 1 from public.assignments s where s.review_id = v_act.review_id and s.archived_at is null and s.due_at is not null
                 union all select 1 from public.lab_assignments s where s.activity_id = v_act.id and s.archived_at is null and s.due_at is not null
                 union all select 1 from public.video_assignments s where s.video_id = v_act.video_id and s.due_at is not null
                 union all select 1 from public.hand_in_assignments s where s.hand_in_id = v_act.hand_in_id and s.due_at is not null));
end;
$$;

-- -----------------------------------------------------------------------------
-- "No more hand-ins" for a closed semester
-- -----------------------------------------------------------------------------

create function private.is_late_closed(p_item_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from public.semester_items si
                  where si.item_id = p_item_id and not (private.semester_rules_of(si.course_id) ->> 'late_work')::boolean);
$$;

create function private.refuse_late(p_item_id uuid)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if private.is_late_closed(p_item_id) then
    raise exception 'mastery_lab: the semester this counted in is closed, so it can''t be handed in any more' using errcode = '55000';
  end if;
end;
$$;

create or replace function private.lock_my_hand_in(p_assignment_id uuid, p_student_id uuid)
returns public.hand_in_assignments
language plpgsql
set search_path = ''
as $$
declare
  v_ha public.hand_in_assignments;
begin
  select ha.* into v_ha
    from public.hand_in_assignments ha
    join public.classes c on c.id = ha.class_id and c.archived_at is null
    join public.class_enrollments e on e.class_id = ha.class_id and e.student_id = p_student_id and e.status = 'active'
    join public.hand_ins h on h.id = ha.hand_in_id and h.archived_at is null
   where ha.id = p_assignment_id and ha.archived_at is null and ha.opens_at <= now();
  if v_ha.id is null then
    perform private.deny();
  end if;
  perform pg_advisory_xact_lock(hashtextextended('hand_in:' || p_assignment_id::text || ':' || p_student_id::text, 0));
  if private.is_excused('handin', v_ha.id, p_student_id) then
    raise exception 'mastery_lab: your teacher excused you from this, so there''s nothing to hand in' using errcode = '55000';
  end if;
  perform private.refuse_late(v_ha.id);
  if private.hand_in_close_at(v_ha.id, p_student_id) <= now() then
    raise exception 'mastery_lab: hand-ins for this are closed' using errcode = '55000';
  end if;
  return v_ha;
end;
$$;

-- Runs with the rights of the functions that write these rows; nobody else can.
-- Work a student starts or hands in themselves. Practice, and work that isn't graded, stays open.
create function private.refuse_late_work()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.assignment_id is null or new.student_id is distinct from (select auth.uid()) then
    return new;
  end if;
  if tg_table_name = 'lab_attempts' then
    if not exists (select 1 from public.lab_assignments la where la.id = new.assignment_id and la.graded) then
      return new;
    end if;
  elsif tg_table_name = 'assessment_attempts' then
    if new.practice then
      return new;
    end if;
  end if;
  perform private.refuse_late(new.assignment_id);
  return new;
end;
$$;
create trigger hand_in_versions_refuse_late before insert on public.hand_in_versions
  for each row execute function private.refuse_late_work();
create trigger lab_attempts_refuse_late before insert on public.lab_attempts
  for each row execute function private.refuse_late_work();
create trigger lab_attempts_refuse_late_hand_in before update of status on public.lab_attempts
  for each row when (new.status = 'handed_in' and old.status = 'in_progress') execute function private.refuse_late_work();
create trigger assessment_attempts_refuse_late before insert on public.assessment_attempts
  for each row execute function private.refuse_late_work();

-- For the item's own page. Only a student in the item's period hears yes.
create function public.late_work_closed(p_item_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  return v_uid is not null and private.is_late_closed(p_item_id)
     and exists (select 1 from public.semester_items si
                   join public.classes c on c.course_id = si.course_id
                   join public.class_enrollments e on e.class_id = c.id and e.student_id = v_uid and e.status = 'active'
                  where si.item_id = p_item_id);
end;
$$;

revoke all on function
  private.default_semester_rules(), private.keep_quarters_in_order(), private.semester_rules_of(uuid), private.check_semester_rules(jsonb),
  private.has_quarters(uuid, public.term_dates), private.exam_share(uuid), private.part_on(timestamptz, integer, public.term_dates),
  private.extra_part(uuid, uuid, public.term_dates), private.is_late_closed(uuid), private.refuse_late(uuid), private.refuse_late_work(),
  public.admin_semester_rules(), public.save_semester_rules(uuid, jsonb), public.apply_semester_rules(uuid),
  public.undo_semester_rules(uuid), public.save_quarter_dates(uuid, date, date), public.late_work_closed(uuid)
  from public, anon, authenticated, service_role;
grant execute on function
  public.admin_semester_rules(), public.save_semester_rules(uuid, jsonb), public.apply_semester_rules(uuid),
  public.undo_semester_rules(uuid), public.save_quarter_dates(uuid, date, date), public.late_work_closed(uuid)
  to authenticated;
