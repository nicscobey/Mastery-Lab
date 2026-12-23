-- =============================================================================
-- Needs grading (docs/review/needs-grading.md): what a teacher's students have
-- handed in that has no score yet, one row for each hand-in in each period.
--
-- Read by Home, a class's pages and the menu, so it starts from the ungraded
-- versions instead of working out every student's gradebook cell. It counts
-- exactly the cells Grades calls "Needs grading" (hand_in_gradebook_cells,
-- to_grade; supabase/tests/work-to-grade.test.mjs compares the two), for live
-- hand-ins and students still in the period.
--
-- Only reads. Needs the Test student's migration (20270228120000): their work
-- never counts. Safe to apply before the app.
-- =============================================================================

create function public.work_to_grade()
returns table (
  course_id    uuid,
  class_id     uuid,
  period       text,
  course_name  text,
  hand_in_id   uuid,
  activity_id  uuid,
  title        text,
  waiting      int,
  late         int,
  again        int,
  oldest_at    timestamptz
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  return query
    select co.id, c.id, coalesce(nullif(btrim(c.section), ''), c.name), co.name, h.id, act.id, h.title,
           count(*)::int,
           (count(*) filter (where v.late))::int,
           -- Graded before, then handed in again.
           (count(*) filter (where exists (
              select 1 from public.hand_in_versions o
                join public.hand_in_grades g on g.version_id = o.id and g.total is not null
               where o.assignment_id = v.assignment_id and o.student_id = v.student_id and o.version < v.version)))::int,
           min(v.handed_in_at)
      from public.hand_in_assignments ha
      join public.classes c on c.id = ha.class_id and c.archived_at is null
      join public.courses co on co.id = c.course_id and co.archived_at is null
                            and co.school_year = private.current_school_year()
      join public.hand_ins h on h.id = ha.hand_in_id and h.archived_at is null
      join public.activities act on act.hand_in_id = h.id
      join public.hand_in_versions v on v.assignment_id = ha.id
      join public.class_enrollments e on e.class_id = ha.class_id and e.student_id = v.student_id and e.status = 'active'
     where ha.teacher_id = v_uid
       and ha.archived_at is null
       -- The newest version, with no score yet.
       and not exists (select 1 from public.hand_in_versions n
                        where n.assignment_id = v.assignment_id and n.student_id = v.student_id and n.version > v.version)
       and not exists (select 1 from public.hand_in_grades g where g.version_id = v.id and g.total is not null)
       and not exists (select 1 from public.excused_work ew where ew.activity_id = act.id and ew.student_id = v.student_id)
       and not exists (select 1 from public.test_students ts where ts.student_id = v.student_id)
       -- In the period while the work was open, as in hand_in_gradebook_cells (the grader lists the same students).
       and exists (
         select 1 from public.class_enrollment_events ev
          where ev.class_id = ha.class_id and ev.student_id = v.student_id
            and ev.event in ('joined', 'restored')
            and ev.occurred_at <= coalesce(private.hand_in_due_at(ha.id, v.student_id), 'infinity'::timestamptz)
            and coalesce((select rm.occurred_at from public.class_enrollment_events rm
                           where rm.class_id = ev.class_id and rm.student_id = ev.student_id
                             and rm.event = 'removed' and rm.id > ev.id
                           order by rm.id limit 1), 'infinity'::timestamptz) >= ha.opens_at)
     group by co.id, c.id, h.id, act.id
     order by min(v.handed_in_at), c.id, h.id;
end;
$$;
comment on function public.work_to_grade() is
  'The signed-in teacher''s handed-in work with no score yet, by hand-in and period, oldest first.';

revoke all on function public.work_to_grade() from public, anon, authenticated, service_role;
grant execute on function public.work_to_grade() to authenticated;
