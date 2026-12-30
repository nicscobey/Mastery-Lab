-- Teacher Home shows a quiz or test only on its days (docs/home-news-design.md
-- §2). Needs 20271018120000.
--
-- teacher_dated_work gave a test's close as its due time. The close is the
-- grade lock when there is one, so a test due Tuesday stayed on Home until the
-- lock. It now gives the real due time too, last, as test_due_at. It also keeps
-- a test whose period closed more than a day ago while a student is taking it, or
-- has later dates of their own (a make-up, paused or not begun yet). Those
-- dates come last, as own_dates: who isn't done with it, today or tomorrow.
--
-- The function is changed where it stands, and this stops if it isn't as
-- expected. It only reads, so there's nothing to undo in the data. To undo:
-- drop it and create it again without the additions.

do $migration$
declare
  v_def text := pg_get_functiondef('public.teacher_dated_work()'::regprocedure);
  v_change text[];
begin
  foreach v_change slice 1 in array array[
    ['left_at timestamp with time zone)',
     'left_at timestamp with time zone, test_due_at timestamp with time zone, own_dates jsonb)'],
    ['case when n.working > 0 then l.name end, case when n.working > 0 then l.at end',
     $new$case when n.working > 0 then l.name end, case when n.working > 0 then l.at end,
           case when i.kind = 'test' then (select coalesce(d.due_at, d.closes_at) from public.assessment_assignments d where d.id = i.assignment_id) end,
           case when i.kind = 'test' then (
             select jsonb_agg(distinct jsonb_build_object('opens_at', s.opens_at, 'due_at', coalesce(s.due_at, s.closes_at), 'closes_at', s.closes_at))
               from public.assessment_student_settings s
               join public.class_enrollments oe on oe.class_id = s.class_id and oe.student_id = s.student_id and oe.status = 'active'
               join public.assessment_assignments oa on oa.id = s.assignment_id
              where s.assignment_id = i.assignment_id and s.closes_at > now() and s.opens_at < now() + interval '1 day'
                and not private.is_test_student(s.student_id)
                and private.is_given(s.assignment_id, s.student_id)
                and not exists (select 1 from public.excused_work ew where ew.activity_id = i.activity_id and ew.student_id = s.student_id)
                and not exists (select 1 from public.assessment_attempts x
                                 where x.assignment_id = s.assignment_id and x.student_id = s.student_id and x.status <> 'in_progress' and not x.practice and x.started_at >= s.opens_at)
                and (oa.attempts_allowed is null
                     or private.test_attempts_used(s.assignment_id, s.student_id) < greatest(oa.attempts_allowed, s.attempts_allowed)
                     or exists (select 1 from public.assessment_attempts x
                                 where x.assignment_id = s.assignment_id and x.student_id = s.student_id and x.status = 'in_progress' and not x.practice))) end$new$],
    ['(aa.closes_at > now() - interval ''1 day'' or aa.closes_at is null)',
     $new$(aa.closes_at > now() - interval '1 day' or aa.closes_at is null
              or exists (select 1 from public.assessment_attempts x
                          where x.assignment_id = aa.id and x.status = 'in_progress' and not x.practice
                            and x.paused_at is null and x.deadline_at > now())
              or exists (select 1 from public.assessment_student_settings s
                          where s.assignment_id = aa.id and s.closes_at > now() and s.opens_at < now() + interval '1 day'))$new$]
  ] loop
    if (length(v_def) - length(replace(v_def, v_change[1], ''))) / length(v_change[1]) <> 1 then
      raise exception 'teacher_dated_work isn''t as expected: % should be there once', v_change[1];
    end if;
    v_def := replace(v_def, v_change[1], v_change[2]);
  end loop;
  -- New columns in what it returns: it can't be replaced in place.
  drop function public.teacher_dated_work();
  execute v_def;
end;
$migration$;

revoke all on function public.teacher_dated_work() from public, anon;
grant execute on function public.teacher_dated_work() to authenticated;
