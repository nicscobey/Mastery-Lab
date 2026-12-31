-- =============================================================================
-- Scores typed in Grades for work that isn't online (docs/how-submitted-design.md)
--
--   1. They follow "When students see scores", and Hide scores, as graded files
--      do. Before, the student saw them at once whatever the setting said.
--      private.paper_score_hidden answers for one student, paper_scores_hidden
--      for a whole class, the same way. A graded file has its
--      own answer (private.hand_in_released), and online work is as before.
--   2. The student is told: my_scores lists them once they're shared.
--   3. class_grade_of says which filled scores the teacher typed (filled_by_hand).
--   4. class_overview_setup names a quiz or test's class item, which says how
--      it's submitted.
--
-- Nothing stored changes. Database first: the old app keeps working, and shows
-- and shares these scores by the same rules. Undo: put the nine functions back
-- (their text before this is in the migrations up to here), then drop the two new ones.
-- =============================================================================

create function private.paper_score_hidden(p_assignment_id uuid, p_student_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1
      from public.hand_in_assignments ha
      join public.hand_ins h on h.id = ha.hand_in_id and h.submit_by <> 'online'
      join public.activities act on act.hand_in_id = h.id
      join public.score_changes s on s.activity_id = act.id and s.student_id = p_student_id and (s.kind = 'set' or s.by_hand)
     where ha.id = p_assignment_id
       and (ha.results_hidden_at is not null
            or (ha.results_released_at is null
                and case private.hand_in_release_of(ha.hand_in_id)
                      when 'on_grade' then false
                      when 'after_close' then now() < coalesce(private.hand_in_close_at(ha.id, p_student_id),
                                                               private.hand_in_due_at(ha.id, p_student_id), '-infinity'::timestamptz)
                      else true end)));
$$;
revoke all on function private.paper_score_hidden(uuid, uuid) from public, anon, authenticated;

-- The same answer for everyone in a class, worked out at once: pages for a whole
-- class (Grades, a semester's count) must never ask student by student.
create function private.paper_scores_hidden(p_course_id uuid)
returns table (assignment_id uuid, student_id uuid)
language sql
stable
set search_path = ''
as $$
  with work as materialized (
    select ha.id, ha.class_id, act.id as activity_id, ha.results_hidden_at is not null as put_away, private.hand_in_release_of(h.id) as release
      from public.activities act
      join public.hand_ins h on h.id = act.hand_in_id and h.submit_by <> 'online'
      join public.hand_in_assignments ha on ha.hand_in_id = h.id
     where act.course_id = p_course_id and (ha.results_hidden_at is not null or ha.results_released_at is null)
  )
  select distinct w.id, s.student_id
    from work w
    join public.score_changes s on s.activity_id = w.activity_id and (s.kind = 'set' or s.by_hand)
    join public.class_enrollments e on e.class_id = w.class_id and e.student_id = s.student_id and not private.is_test_student(e.student_id)
   where case when w.put_away then true
              when w.release = 'on_grade' then false
              when w.release = 'after_close' then now() < coalesce(private.hand_in_close_at(w.id, s.student_id), private.hand_in_due_at(w.id, s.student_id), '-infinity'::timestamptz)
              else true end;
$$;
revoke all on function private.paper_scores_hidden(uuid) from public, anon, authenticated;

do $do$
declare
  v    text;
  item record;
begin
  for item in
    select * from (values
      ('private.class_grade_items(uuid, uuid, uuid)',
       'else h.score_pct is null end',
       'else h.score_pct is null and not private.paper_score_hidden(h.hand_in_assignment_id, h.student_id) end'),
      ('public.my_score_comparison(uuid, uuid)',
       'else h.score_pct is null end',
       'else h.score_pct is null and not private.paper_score_hidden(h.hand_in_assignment_id, h.student_id) end'),
      ('public.class_grade_setup(uuid)',
       'and g.graded_version_id is not null
                    and not private.hand_in_released(g.graded_version_id)',
       'and case when g.graded_version_id is not null then not private.hand_in_released(g.graded_version_id)
                             else (g.hand_in_assignment_id, g.student_id) in (select p.assignment_id, p.student_id from private.paper_scores_hidden(p_course_id) p) end'),
      ('private.term_left(uuid, public.term_dates, integer)',
       '''unshared'', (select count(*) from hand_ins h where h.total is not null and not private.hand_in_released(h.id))',
       '''unshared'', (select count(*) from hand_ins h where h.total is not null and not private.hand_in_released(h.id))
              + (select count(*) from private.paper_scores_hidden(p_course_id) p
                   join items i on i.item_id = p.assignment_id and i.student_id = p.student_id
                   join public.hand_in_assignments ha on ha.id = i.item_id and ha.archived_at is null
                   join public.hand_ins h on h.id = ha.hand_in_id and h.archived_at is null
                  where not exists (select 1 from public.hand_in_versions v join public.hand_in_grades g on g.version_id = v.id and g.total is not null
                                     where v.assignment_id = ha.id and v.student_id = i.student_id))'),
      -- A typed zero for a paper that never came in: not "handed in".
      ('public.my_class_grade(uuid)',
       'when i ->> ''status'' in (''late'', ''late_score_pending'') then ''late_score_pending''',
       'when i ->> ''status'' in (''late'', ''late_score_pending'') then ''late_score_pending''
                                   when i ->> ''status'' in (''not_started'', ''missing'') then i ->> ''status'''),
      ('public.my_class_grade(uuid)', '''filled'', null,', '''filled'', null, ''filled_by_hand'', false,'),
      ('private.class_grade_of(uuid, uuid)',
       '''filled'', f.percent,',
       '''filled'', f.percent, ''filled_by_hand'', coalesce(f.by_hand, false),'),
      -- When a typed score came in: once typed and shared, not at the due time.
      ('private.grade_item_times(uuid, uuid, jsonb)',
       'greatest(g.handed_in_at, g.graded_at, ha.results_released_at,',
       'greatest(g.handed_in_at, g.graded_at, ha.results_released_at,
                    case when g.graded_at is null then
                      (select max(sc.changed_at) from public.score_changes sc join public.hand_ins hi on hi.id = ha.hand_in_id and hi.submit_by <> ''online''
                        where sc.activity_id = i.activity_id and sc.student_id = p_student_id and (sc.kind = ''set'' or sc.by_hand)) end,'),
      ('public.class_overview_setup(uuid)',
       'jsonb_build_object(''kind'', t.kind, ''id'', t.id,',
       'jsonb_build_object(''kind'', t.kind, ''id'', t.id, ''activity_id'', min(a.id::text),'),
      ('public.my_scores()',
       '                            and private.hand_in_released(n.id))
    ) x',
       '                            and private.hand_in_released(n.id))
      union all
      -- A score typed in Grades for work on paper or done in class, once it''s shared.
      select ''handin'', ha.id, h.title, null::text, co.id, co.name, tp.display_name,
             greatest(s.changed_at, ha.results_released_at,
                      case when private.hand_in_release_of(ha.hand_in_id) = ''after_close'' and ha.results_released_at is null
                           then coalesce(private.hand_in_close_at(ha.id, v_uid), private.hand_in_due_at(ha.id, v_uid)) end),
             exists (select 1 from public.grade_marks gm where gm.activity_id = act.id and gm.student_id = v_uid and btrim(coalesce(gm.note, '''')) <> '''')
        from (select sc.activity_id, max(sc.changed_at) as changed_at from public.score_changes sc
               where sc.student_id = v_uid and (sc.kind = ''set'' or sc.by_hand) group by sc.activity_id) s
        join public.activities act on act.id = s.activity_id
        join public.hand_ins h on h.id = act.hand_in_id and h.archived_at is null and h.submit_by <> ''online''
        join public.hand_in_assignments ha on ha.hand_in_id = h.id and ha.archived_at is null
        join public.class_enrollments ce on ce.class_id = ha.class_id and ce.student_id = v_uid and ce.status = ''active''
        join public.classes c on c.id = ce.class_id and c.archived_at is null
        join public.courses co on co.id = c.course_id
        join public.profiles tp on tp.id = private.main_teacher(c.course_id)
       where private.is_given(ha.id, v_uid) and not private.paper_score_hidden(ha.id, v_uid)
         and not exists (select 1 from public.excused_work ew where ew.activity_id = act.id and ew.student_id = v_uid)
         and not exists (select 1 from public.hand_in_versions v join public.hand_in_grades g on g.version_id = v.id and g.total is not null
                          where v.assignment_id = ha.id and v.student_id = v_uid)
    ) x')
    ) t(fn, old, new)
  loop
    v := pg_get_functiondef(item.fn::regprocedure);
    if (length(v) - length(replace(v, item.old, ''))) <> length(item.old) then
      raise exception 'mastery_lab: text to change not found once in %: %', item.fn, item.old;
    end if;
    execute replace(v, item.old, item.new);
  end loop;
end;
$do$;
