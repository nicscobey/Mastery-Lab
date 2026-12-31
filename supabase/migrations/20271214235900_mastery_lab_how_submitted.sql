-- How each assignment is submitted (docs/how-submitted-design.md).
--
--   1. hand_ins.submit_by: online, paper, either or class, and an optional line
--      saying where the paper goes. Every hand-in already here stays 'online',
--      which is how it works today. Only one from Canvas that was on paper
--      there, and that no period has yet, becomes 'paper'.
--   2. hand_in_papers: the papers a teacher has checked in, or marked missing.
--   3. A hand-in that isn't online never becomes Missing by itself. Online ones
--      work as before.
--   4. Students can't add files to one that's on paper or done in class. What
--      they already handed in stays, and still counts.
--   5. submit_ways(): what isn't simply "Online", for the pages that list work.
--      A quiz or test with answers on paper that the teacher collects is
--      online and on paper.
--
-- Database first: the old app keeps working. Undo: put the functions and the
-- three views back (their text before this is in the migrations up to here),
-- then drop hand_in_papers and the two columns.

-- Functions and views are changed where they stand: a text that isn't there stops this.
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

-- ---------------------------------------------------------------------------
-- 1. The setting
-- ---------------------------------------------------------------------------

alter table public.hand_ins
  add column submit_by text not null default 'online' check (submit_by in ('online', 'paper', 'either', 'class')),
  add column submit_note text check (submit_note is null or char_length(btrim(submit_note)) between 1 and 200);
comment on column public.hand_ins.submit_by is 'How students submit it: online, on paper, either one, or in class (nothing to submit).';
comment on column public.hand_ins.submit_note is 'Where a paper goes, shown to students.';

update public.hand_ins h set submit_by = 'paper'
 where exists (select 1 from public.course_import_items i
                where i.result_kind = 'hand_in' and i.result_id = h.id and i.grade ->> 'handsIn' = 'paper')
   and not exists (select 1 from public.hand_in_assignments ha where ha.hand_in_id = h.id);

-- ---------------------------------------------------------------------------
-- 2. Papers checked in
-- ---------------------------------------------------------------------------

create table public.hand_in_papers (
  assignment_id  uuid not null,
  class_id       uuid not null,
  teacher_id     uuid not null,
  student_id     uuid not null,
  -- False: the teacher marked it missing.
  got            boolean not null,
  checked_at     timestamptz not null default now(),
  checked_by     uuid references public.profiles (id) on delete set null,
  primary key (assignment_id, student_id),
  constraint hand_in_papers_assignment_fk foreign key (assignment_id, class_id, teacher_id)
    references public.hand_in_assignments (id, class_id, teacher_id) on delete restrict,
  constraint hand_in_papers_enrollment_fk foreign key (class_id, student_id)
    references public.class_enrollments (class_id, student_id) on delete restrict
);
create index hand_in_papers_student_idx on public.hand_in_papers (student_id);
create index hand_in_papers_class_idx on public.hand_in_papers (class_id);
create index hand_in_papers_checked_by_idx on public.hand_in_papers (checked_by) where checked_by is not null;

alter table public.hand_in_papers enable row level security;
revoke all on public.hand_in_papers from public, anon, authenticated;
grant select on public.hand_in_papers to authenticated;
create policy hand_in_papers_select on public.hand_in_papers for select to authenticated
  using (student_id = (select auth.uid()) or private.is_class_teacher(class_id));
create policy leave_out_test_student on public.hand_in_papers as restrictive for select to authenticated
  using (student_id is null or student_id <> all ((select private.left_out_students())::uuid[]));

create trigger a_closed_class before insert or update or delete on public.hand_in_papers
  for each row execute function private.tg_closed_class('class');
create trigger hand_in_papers_immutable before update on public.hand_in_papers
  for each row execute function private.tg_immutable_columns('assignment_id', 'class_id', 'teacher_id', 'student_id');

-- 'in', 'missing' or null (not checked yet). A score typed in Grades says the
-- work came in too. Missing holds only for work on paper, and only for the due
-- time it was marked after: given more time, it's not checked yet.
create function private.paper_state(p_assignment_id uuid, p_student_id uuid)
returns text
language sql
stable
security definer
cost 5000
set search_path = ''
as $$
  select case
    when exists (select 1 from public.hand_in_assignments ha
                   join public.activities a on a.hand_in_id = ha.hand_in_id
                   join public.score_changes c on c.activity_id = a.id and c.student_id = p_student_id and c.kind = 'set' and c.percent > 0
                  where ha.id = p_assignment_id) then 'in'
    else (select case when p.got then 'in'
                      when h.submit_by in ('paper', 'either')
                       and p.checked_at >= coalesce(private.hand_in_due_at(p.assignment_id, p.student_id), p.checked_at) then 'missing' end
            from public.hand_in_papers p
            join public.hand_in_assignments ha on ha.id = p.assignment_id
            join public.hand_ins h on h.id = ha.hand_in_id
           where p.assignment_id = p_assignment_id and p.student_id = p_student_id) end;
$$;
revoke all on function private.paper_state(uuid, uuid) from public, anon;
grant execute on function private.paper_state(uuid, uuid) to authenticated;

-- p_rows: [{"student_id": …, "got": true | false | null}]. Null: not checked yet.
create function public.check_in_papers(p_assignment_id uuid, p_rows jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.act_teacher('grade', jsonb_build_array(p_assignment_id, p_rows));
  v_ha  public.hand_in_assignments;
  v_row jsonb;
  v_who uuid;
begin
  select ha.* into v_ha from public.hand_in_assignments ha
   where ha.id = p_assignment_id and ha.teacher_id = v_uid for no key update;
  if v_ha.id is null then
    perform private.deny();
  end if;
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) not between 1 and 500
     or exists (select 1 from jsonb_array_elements(p_rows) r
                 where jsonb_typeof(r) <> 'object' or coalesce(jsonb_typeof(r -> 'student_id'), '') <> 'string'
                    or coalesce(jsonb_typeof(r -> 'got'), '') not in ('boolean', 'null')) then
    raise exception 'mastery_lab: invalid request' using errcode = '22023';
  end if;
  if not exists (select 1 from public.hand_ins h where h.id = v_ha.hand_in_id and h.submit_by in ('paper', 'either')) then
    raise exception 'mastery_lab: students don''t submit this one on paper; change how it''s submitted first' using errcode = '22023';
  end if;
  for v_row in select r from jsonb_array_elements(p_rows) r order by r ->> 'student_id' loop
    v_who := (v_row ->> 'student_id')::uuid;
    if not exists (select 1 from public.class_enrollments e
                    where e.class_id = v_ha.class_id and e.student_id = v_who and e.status = 'active')
       or not private.is_given(v_ha.id, v_who) or private.is_test_student(v_who) then
      perform private.deny();
    end if;
    if v_row ->> 'got' is null then
      delete from public.hand_in_papers p where p.assignment_id = v_ha.id and p.student_id = v_who;
    else
      if v_row ->> 'got' = 'false' and private.hand_in_due_at(v_ha.id, v_who) > now() then
        raise exception 'mastery_lab: it isn''t due yet for every one of them, so it can''t be marked missing' using errcode = '22023';
      end if;
      insert into public.hand_in_papers as p (assignment_id, class_id, teacher_id, student_id, got, checked_by)
      values (v_ha.id, v_ha.class_id, v_ha.teacher_id, v_who, (v_row ->> 'got')::boolean, (select auth.uid()))
      on conflict (assignment_id, student_id) do update
        set got = excluded.got, checked_at = now(), checked_by = excluded.checked_by
        -- Missing again, after more time: marked after the new due time.
        where p.got is distinct from excluded.got or not excluded.got;
    end if;
  end loop;
end;
$$;
revoke all on function public.check_in_papers(uuid, jsonb) from public, anon;
grant execute on function public.check_in_papers(uuid, jsonb) to authenticated;

-- "24 to check in", for each hand-in of a class: from the day before it's due.
create function public.papers_to_check_in(p_course_id uuid)
returns table (hand_in_id uuid, activity_id uuid, waiting integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.act_teacher('see', jsonb_build_array(p_course_id));
  return query
    select h.id, act.id, count(*)::int
      from public.activities act
      join public.hand_ins h on h.id = act.hand_in_id and h.archived_at is null and h.submit_by in ('paper', 'either')
      join public.hand_in_assignments ha on ha.hand_in_id = h.id and ha.archived_at is null
      join public.classes c on c.id = ha.class_id and c.archived_at is null
      join public.class_enrollments e on e.class_id = c.id and e.status = 'active'
     where act.course_id = p_course_id and private.is_class_teacher(c.id)
       and not private.is_test_student(e.student_id)
       and private.open_to(ha.id, e.student_id, ha.opens_at)
       and coalesce(private.hand_in_due_at(ha.id, e.student_id), now()) < now() + interval '1 day'
       and not exists (select 1 from public.excused_work w where w.activity_id = act.id and w.student_id = e.student_id)
       and not exists (select 1 from public.hand_in_versions v where v.assignment_id = ha.id and v.student_id = e.student_id)
       and private.paper_state(ha.id, e.student_id) is null
     group by h.id, act.id;
end;
$$;
revoke all on function public.papers_to_check_in(uuid) from public, anon;
grant execute on function public.papers_to_check_in(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Missing: by itself only when it's online
-- ---------------------------------------------------------------------------

do $do$
declare
  v text;
begin
  -- The teacher's table of a hand-in, and what needs attention.
  v := pg_get_viewdef('public.hand_in_cells'::regclass, true);
  v := private.change_text(v, 'WHEN private.hand_in_due_at(ha.id, ce.student_id) < now() THEN ''missing''::text',
    'WHEN pp.state = ''in''::text THEN ''handed_in''::text
            WHEN h.submit_by <> ''online''::text THEN
            CASE
                WHEN pp.state = ''missing''::text THEN ''missing''::text
                ELSE ''not_yet''::text
            END
            WHEN private.hand_in_due_at(ha.id, ce.student_id) < now() THEN ''missing''::text');
  v := private.change_text(v, 'END AS status
   FROM hand_in_assignments ha', 'END AS status,
    h.submit_by,
    pp.state AS paper
   FROM public.hand_in_assignments ha');
  v := private.change_text(v, 'LIMIT 1) lv ON true', 'LIMIT 1) lv ON true
     LEFT JOIN LATERAL ( SELECT CASE WHEN h.submit_by = ''online''::text THEN NULL::text ELSE private.paper_state(ha.id, ce.student_id) END AS state) pp ON true');
  execute 'create or replace view public.hand_in_cells with (security_invoker = true) as ' || v;

  -- Grades. `lacking`: nothing came in, and it counts as missing.
  v := pg_get_viewdef('public.hand_in_gradebook_cells'::regclass, true);
  v := private.change_text(v, 'ew.student_id IS NOT NULL AS is_excused', 'ew.student_id IS NOT NULL AS is_excused,
            h.submit_by,
                CASE
                    WHEN h.submit_by = ''online''::text THEN NULL::text
                    ELSE private.paper_state(ha.id, ce.student_id)
                END AS paper');
  v := private.change_text(v, 'now() > cells.effective_due_at AS past_due', 'now() > cells.effective_due_at AS past_due,
            cells.paper,
                CASE
                    WHEN cells.submit_by = ''online''::text THEN cells.effective_due_at IS NOT NULL AND now() > cells.effective_due_at
                    ELSE COALESCE(cells.paper = ''missing''::text, false)
                END AS lacking');
  v := private.change_text(v, 'versions.past_due,', 'versions.past_due,
            versions.paper,
            versions.lacking,');
  v := private.change_text(v, 'pct.past_due,', 'pct.past_due,
            pct.paper,
            pct.lacking,');
  v := private.change_text(v, 'WHEN past_due THEN ''missing''::text', 'WHEN paper = ''in''::text THEN ''score_pending''::text
            WHEN lacking THEN ''missing''::text');
  v := private.change_text(v, 'WHEN version_id IS NULL AND past_due THEN', 'WHEN version_id IS NULL AND lacking THEN');
  execute 'create or replace view public.hand_in_gradebook_cells with (security_invoker = true) as ' || v;

  -- The student's own.
  v := pg_get_viewdef('public.my_hand_ins'::regclass, true);
  v := private.change_text(v, 'WHEN lv.id IS NOT NULL THEN ''handed_in''::text', 'WHEN lv.id IS NOT NULL OR pp.state = ''in''::text THEN ''handed_in''::text');
  v := private.change_text(v, 'h.rubric_look
   FROM', 'h.rubric_look,
    h.submit_by,
    h.submit_note,
    pp.state AS paper
   FROM');
  v := private.change_text(v, 'LIMIT 1) lv ON true', 'LIMIT 1) lv ON true
     LEFT JOIN LATERAL ( SELECT CASE WHEN h.submit_by = ''online''::text THEN NULL::text ELSE private.paper_state(ha.id, ce.student_id) END AS state) pp ON true');
  execute 'create or replace view public.my_hand_ins with (security_invoker = true) as ' || v;
end;
$do$;

do $do$
declare
  v text;
begin
  -- An observer's lists.
  v := pg_get_functiondef('private.student_work(uuid, uuid[])'::regprocedure);
  v := private.change_text(v, 'exists (select 1 from public.hand_in_versions hv where hv.assignment_id = ha.id and hv.student_id = p_student_id) as handed_in) w',
    'exists (select 1 from public.hand_in_versions hv where hv.assignment_id = ha.id and hv.student_id = p_student_id)
               or (h.submit_by <> ''online'' and private.paper_state(ha.id, p_student_id) is not distinct from ''in'') as handed_in,
             -- Not online: missing only once the teacher says so. In class: over once its time is.
             case h.submit_by when ''online'' then ''past_due''
                              when ''class'' then ''done''
                              else case private.paper_state(ha.id, p_student_id) when ''missing'' then ''past_due'' else ''open'' end end as after_due) w');
  v := private.change_text(v, 'select c.course_id, ''handin'', ha.id, h.title, null, act.unit_id, w.due_at,
         case when w.excused or w.handed_in then ''done'' when w.due_at < now() then ''past_due'' else ''open'' end',
    'select c.course_id, ''handin'', ha.id, h.title, null, act.unit_id, w.due_at,
         case when w.excused or w.handed_in then ''done'' when w.due_at < now() then w.after_due else ''open'' end');
  execute v;

  -- "12 of 24 handed in" on the teacher's Home.
  v := pg_get_functiondef('public.teacher_dated_work()'::regprocedure);
  v := private.change_text(v, 'when ''handin'' then exists (select 1 from public.hand_in_versions v where v.assignment_id = i.assignment_id and v.student_id = e.student_id)',
    'when ''handin'' then exists (select 1 from public.hand_in_versions v where v.assignment_id = i.assignment_id and v.student_id = e.student_id)
                       or exists (select 1 from public.hand_ins h where h.id = i.item_id and h.submit_by <> ''online'' and private.paper_state(i.assignment_id, e.student_id) = ''in'')');
  execute v;

  -- A checked-in paper is work (one marked missing isn't): it isn't lost with a changed list of students, an unassigned period, a removed hand-in or an undone copy.
  v := pg_get_functiondef('private.work_started(text, uuid, uuid)'::regprocedure);
  v := private.change_text(v, 'union all select false from public.hand_in_pages g where p_kind = ''handin''',
    'union all select true from public.hand_in_papers p where p_kind = ''handin'' and p.assignment_id = p_assignment_id and p.student_id = p_student_id and p.got
      union all select false from public.hand_in_pages g where p_kind = ''handin''');
  execute v;
  v := pg_get_functiondef('public.unassign_period(text, uuid)'::regprocedure);
  v := private.change_text(v, 'select x.student_id from public.hand_in_pages x where p_kind = ''handin'' and x.assignment_id = p_assignment_id',
    'select x.student_id from public.hand_in_pages x where p_kind = ''handin'' and x.assignment_id = p_assignment_id
    union all
    select x.student_id from public.hand_in_papers x where p_kind = ''handin'' and x.assignment_id = p_assignment_id and x.got');
  execute v;
  v := pg_get_functiondef('public.remove_hand_in(uuid)'::regprocedure);
  v := private.change_text(v, '  delete from public.hand_in_student_settings s',
    '  if exists (select 1 from public.hand_in_papers p
               join public.hand_in_assignments ha on ha.id = p.assignment_id
              where ha.hand_in_id = p_hand_in_id and p.got) then
    raise exception ''mastery_lab: you''''ve checked in papers for this hand-in; archive it instead'' using errcode = ''23514'';
  end if;
  delete from public.hand_in_papers p using public.hand_in_assignments ha
   where ha.id = p.assignment_id and ha.hand_in_id = p_hand_in_id;
  delete from public.hand_in_student_settings s');
  execute v;
  select pg_get_functiondef(p.oid) into strict v from pg_catalog.pg_proc p
   where p.proname = 'only_test_student_started' and p.pronamespace = 'public'::regnamespace;
  v := private.change_text(v, 'union select a.class_id, x.student_id from public.hand_in_pages x join',
    'union select a.class_id, x.student_id from public.hand_in_papers x join public.hand_in_assignments a on a.id = x.assignment_id
     where p_kind = ''handin'' and a.hand_in_id = p_item_id and a.teacher_id = v_uid and x.got
    union select a.class_id, x.student_id from public.hand_in_pages x join');
  execute v;
  select pg_get_functiondef(p.oid) into strict v from pg_catalog.pg_proc p
   where p.proname = 'undo_copy' and p.pronamespace = 'private'::regnamespace;
  v := private.change_text(v, 'or exists (select 1 from public.hand_in_versions x join',
    'or exists (select 1 from public.hand_in_papers x join public.hand_in_assignments a on a.id = x.assignment_id join public.class_copy_items i on i.copy_id = k.id and i.kind = ''handin'' and i.target_id = a.hand_in_id)
     or exists (select 1 from public.hand_in_versions x join');
  execute v;

-- ---------------------------------------------------------------------------
-- 4. Saving, copying and importing it; no files where it's on paper
-- ---------------------------------------------------------------------------

  v := pg_get_functiondef('public.save_hand_in(uuid, jsonb)'::regprocedure);
  v := private.change_text(v, '      when ''group_set_id'' then',
    '      when ''submit_by'' then
        if jsonb_typeof(v_val) <> ''string'' or (v_val #>> ''{}'') not in (''online'', ''paper'', ''either'', ''class'') then
          raise exception ''mastery_lab: students submit it online, on paper, either way, or in class'' using errcode = ''22023'';
        end if;
        if (v_val #>> ''{}'') in (''online'', ''class'') and v_item.submit_by in (''paper'', ''either'')
           and exists (select 1 from public.hand_in_papers p join public.hand_in_assignments ha on ha.id = p.assignment_id
                        where ha.hand_in_id = v_item.id and p.got) then
          raise exception ''mastery_lab: you''''ve already checked in papers for %; choose Either one, so they still count'', v_item.title using errcode = ''22023'';
        end if;
        v_item.submit_by := v_val #>> ''{}'';
      when ''submit_note'' then
        if jsonb_typeof(v_val) not in (''string'', ''null'') or char_length(coalesce(v_val #>> ''{}'', '''')) > 200 then
          raise exception ''mastery_lab: where to put it can be at most 200 characters'' using errcode = ''22023'';
        end if;
        v_item.submit_note := nullif(btrim(v_val #>> ''{}''), '''');
      when ''group_set_id'' then');
  v := private.change_text(v, 'group_set_id = v_item.group_set_id, updated_at', 'group_set_id = v_item.group_set_id,
         submit_by = v_item.submit_by, submit_note = v_item.submit_note, updated_at');
  v := private.change_text(v, '''group_set_id'', v_item.group_set_id)', '''group_set_id'', v_item.group_set_id,
                            ''submit_by'', v_item.submit_by, ''submit_note'', v_item.submit_note)');
  execute v;

  v := pg_get_functiondef('private.copy_hand_in(uuid, uuid, uuid, text, integer)'::regprocedure);
  v := private.change_text(v, 'photo_sharpness, file_types)', 'photo_sharpness, file_types, submit_by, submit_note)');
  v := private.change_text(v, 'v_item.photo_sharpness, v_item.file_types)', 'v_item.photo_sharpness, v_item.file_types, v_item.submit_by, v_item.submit_note)');
  execute v;

  select pg_get_functiondef(p.oid) into strict v from pg_catalog.pg_proc p
   where p.proname = 'import_course_page' and p.pronamespace = 'public'::regnamespace;
  v := private.change_text(v, '      if jsonb_typeof(v_item.grade -> ''fileTypes'') = ''array'' then',
    '      if v_item.grade ->> ''handsIn'' = ''paper'' then
        update public.hand_ins h set submit_by = ''paper'' where h.id = v_id;
      end if;
      if jsonb_typeof(v_item.grade -> ''fileTypes'') = ''array'' then');
  execute v;

  -- Every way of adding a file, or handing files in, asks one of these two.
  v := pg_get_functiondef('private.lock_my_hand_in(uuid, uuid)'::regprocedure);
  v := private.change_text(v, '  perform private.refuse_late(v_ha.id);', '  perform private.refuse_not_online(v_ha.hand_in_id);
  perform private.refuse_late(v_ha.id);');
  execute v;
  v := pg_get_functiondef('private.check_hand_in_type(uuid, text)'::regprocedure);
  v := private.change_text(v, 'begin
', 'begin
  perform private.refuse_not_online(p_hand_in_id);
');
  execute v;

  -- A student with the page open is told. Online adds nothing, so pages open during the release aren't.
  v := pg_get_functiondef('public.reading_version(text, uuid)'::regprocedure);
  v := private.change_text(v, '|| coalesce(''|'' || h.rubric_look::text, '''')', '|| coalesce(''|'' || h.rubric_look::text, '''')
                                 || case when h.submit_by = ''online'' then '''' else ''|'' || h.submit_by || ''|'' || coalesce(h.submit_note, '''') end');
  execute v;
end;
$do$;

create function private.refuse_not_online(p_hand_in_id uuid)
returns void
language plpgsql
stable
set search_path = ''
as $$
declare
  v_by text := (select h.submit_by from public.hand_ins h where h.id = p_hand_in_id);
begin
  if v_by in ('paper', 'class') then
    raise exception 'mastery_lab: %', case v_by when 'paper' then 'your teacher is taking this on paper, so there''s nothing to add here. Reload the page'
      else 'this is done in class, so there''s nothing to add here. Reload the page' end using errcode = '55000';
  end if;
end;
$$;
revoke all on function private.refuse_not_online(uuid) from public, anon, authenticated;

-- Several at once, from Materials.
create function public.set_submit_by(p_hand_in_ids uuid[], p_value text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_n  integer := 0;
begin
  if p_hand_in_ids is null or cardinality(p_hand_in_ids) not between 1 and 200 then
    raise exception 'mastery_lab: choose 1 to 200 hand-ins' using errcode = '22023';
  end if;
  for v_id in select distinct x from unnest(p_hand_in_ids) x order by x loop
    -- Checks that each one is theirs.
    perform public.save_hand_in(v_id, jsonb_build_object('submit_by', p_value));
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;
revoke all on function public.set_submit_by(uuid[], text) from public, anon;
grant execute on function public.set_submit_by(uuid[], text) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. How each one is submitted
-- ---------------------------------------------------------------------------

-- A quiz or test is online; with answers on paper that the teacher collects, both.
-- Photos of the paper are added online, so that one is online too.
create function private.test_submit_by(p_assessment_id uuid)
returns text
language sql
stable
cost 5000
set search_path = ''
as $$
  select case when t.paper_upload_minutes is null and exists (
      select 1 from public.assessment_items i
        join public.questions q on q.answer_type = 'paper'
                               and (q.id = i.question_id or (i.objective_id is not null and q.objective_id = i.objective_id and q.status = 'active'))
        join public.question_specs s on s.question_id = q.id and s.spec ->> 'how' = 'paper'
       where i.assessment_id = t.id) then 'both' else 'online' end
    from public.assessments t where t.id = p_assessment_id;
$$;
revoke all on function private.test_submit_by(uuid) from public, anon, authenticated;

-- Everything the caller's lists can show that isn't simply online: a teacher's,
-- a student's, or an observer's students'. All the rest is online.
create function public.submit_ways()
returns table (activity_id uuid, assignment_id uuid, submit_by text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    perform private.deny();
  end if;
  return query
    with who as (
      select v_uid as id union select l.student_id from public.parent_links l where l.parent_id = v_uid
    ), mine as (
      select co.id as course_id from public.courses co
       where (co.teacher_id = v_uid and not coalesce(co.id = any ((select private.given_away_course_ids())::uuid[]), false))
          or co.id = any ((select private.shared_course_ids())::uuid[])
    ), theirs as (
      select e.class_id, e.student_id, c.course_id from public.class_enrollments e
        join public.classes c on c.id = e.class_id and c.archived_at is null
       where e.student_id in (select w.id from who w) and e.status = 'active'
    )
    -- A teacher's, assigned or not.
    select act.id, null::uuid, h.submit_by from public.activities act join public.hand_ins h on h.id = act.hand_in_id
     where act.course_id in (select m.course_id from mine m) and h.submit_by <> 'online'
    union all
    select act.id, null::uuid, 'both' from public.activities act
     where act.course_id in (select m.course_id from mine m) and act.assessment_id is not null
       and private.test_submit_by(act.assessment_id) = 'both'
    union all
    -- A student's: what they were given, in a unit that's shown.
    select distinct act.id, ha.id, h.submit_by
      from theirs t
      join public.hand_in_assignments ha on ha.class_id = t.class_id and ha.archived_at is null
      join public.hand_ins h on h.id = ha.hand_in_id and h.archived_at is null and h.submit_by <> 'online'
      join public.activities act on act.hand_in_id = h.id
     where private.is_given(ha.id, t.student_id) and private.unit_shown(act.unit_id)
    union all
    select distinct act.id, aa.id, 'both'
      from theirs t
      join public.assessment_assignments aa on aa.class_id = t.class_id and aa.archived_at is null
      join public.assessments a on a.id = aa.assessment_id and a.archived_at is null and a.status = 'published'
      join public.activities act on act.assessment_id = a.id
     where private.is_given(aa.id, t.student_id) and private.unit_shown(act.unit_id)
       and private.test_submit_by(a.id) = 'both';
end;
$$;
revoke all on function public.submit_ways() from public, anon;
grant execute on function public.submit_ways() to authenticated;

-- The calendar a phone reads: it signs in with its address alone, so the feed says it itself.
do $do$
declare
  v text := pg_get_functiondef('public.calendar_feed(text)'::regprocedure);
begin
  v := private.change_text(v, '''kind'', ''handin'', ''id'', ha.id,', '''kind'', ''handin'', ''submit_by'', h.submit_by, ''id'', ha.id,');
  v := private.change_text(v, '''kind'', t.kind, ''id'', aa.id,', '''kind'', t.kind, ''submit_by'', private.test_submit_by(t.id), ''id'', aa.id,');
  execute v;
end;
$do$;

drop function private.change_text(text, text, text);
