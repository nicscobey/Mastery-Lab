// Assigns a lab to a period in the LOCAL database, open since yesterday and due
// in 4 days, not graded, for browser tests of a student's saved attempt (labs
// are done only when a teacher assigns them). Prints the lab assignment's id.
// Density is Coming soon: open the gate first (e2e/lab-gate.mjs).
//   node e2e/assign-lab.mjs <labId> <periodId>[,<periodId>...] [graded|ungraded] [unitId]
// Several periods of one class: one lab, assigned to each (one id a line).
import { localSupabase } from './local-supabase.mjs';

const [labId, periods, graded, unitId = null] = process.argv.slice(2);
if (!labId || !periods) throw new Error('Usage: node e2e/assign-lab.mjs <labId> <periodId>[,<periodId>...] [graded|ungraded] [unitId]');
const periodIds = periods.split(',');
process.env.DATABASE_URL = localSupabase().dbUrl;
const { Session } = await import('../supabase/tests/lib/db.mjs');
const s = await Session.open('e2e-assign-lab');
try {
  const [{ course_id: courseId, teacher_id: teacher }] = await s.owner(
    'select c.course_id, co.teacher_id from public.classes c join public.courses co on co.id = c.course_id where c.id = $1',
    [periodIds[0]],
  );
  const [{ id: activityId }] = await s.as(teacher, 'select public.add_lab_activity($1, $3, $2) as id', [courseId, labId, unitId]);
  for (const periodId of periodIds) {
    const [{ id }] = await s.as(
      teacher,
      "select public.create_lab_assignment($1, $2, now() - interval '1 day', now() + interval '4 days', $3) as id",
      [activityId, periodId, graded === 'graded'],
    );
    console.log(id);
  }
} finally {
  await s.close();
}
