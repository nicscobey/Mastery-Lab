-- Teacher Home shows a quiz or test only on its days (docs/home-news-design.md
-- §2). Needs 20271018120000.
--
-- teacher_dated_work gave a test's close as its due time. The close is the
-- grade lock when there is one, so a test due Tuesday stayed on Home until the
-- lock. It now gives the real due time too, last, as test_due_at. It also keeps
-- a test whose period closed more than a day ago while a student is taking it
-- (a make-up on their own later day).
--
-- The function is changed where it stands, and this stops if it isn't as
-- expected. It only reads, so there's nothing to undo in the data. To undo:
-- drop it and create it again without the two additions.

do $migration$
declare
  v_def text := pg_get_functiondef('public.teacher_dated_work()'::regprocedure);
  v_change text[];
begin
  foreach v_change slice 1 in array array[
    ['left_at timestamp with time zone)',
     'left_at timestamp with time zone, test_due_at timestamp with time zone)'],
    ['case when n.working > 0 then l.name end, case when n.working > 0 then l.at end',
     $new$case when n.working > 0 then l.name end, case when n.working > 0 then l.at end,
           case when i.kind = 'test' then (select coalesce(d.due_at, d.closes_at) from public.assessment_assignments d where d.id = i.assignment_id) end$new$],
    ['(aa.closes_at > now() - interval ''1 day'' or aa.closes_at is null)',
     $new$(aa.closes_at > now() - interval '1 day' or aa.closes_at is null
              or exists (select 1 from public.assessment_attempts x
                          where x.assignment_id = aa.id and x.status = 'in_progress' and not x.practice
                            and x.paused_at is null and x.deadline_at > now()))$new$]
  ] loop
    if (length(v_def) - length(replace(v_def, v_change[1], ''))) / length(v_change[1]) <> 1 then
      raise exception 'teacher_dated_work isn''t as expected: % should be there once', v_change[1];
    end if;
    v_def := replace(v_def, v_change[1], v_change[2]);
  end loop;
  -- A new column in what it returns: it can't be replaced in place.
  drop function public.teacher_dated_work();
  execute v_def;
end;
$migration$;

revoke all on function public.teacher_dated_work() from public, anon;
grant execute on function public.teacher_dated_work() to authenticated;
