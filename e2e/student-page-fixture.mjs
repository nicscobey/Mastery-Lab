// The student's class page (U4) in the LOCAL database, for browser tests only.
// A new class of the given teacher, with the given student in its one period:
//   Unit A: "<label> tomorrow" (graded practice due tomorrow 8:00), a shown
//           resource "<label> notes", "<label> later" (practice that opens in
//           two days), "<label> no date" (practice with no due date);
//   Unit B: "<label> friday" (graded practice due in three days).
// Prints {"courseId","unitA","unitB"}.
//   node e2e/student-page-fixture.mjs <teacherEmail> <studentEmail> <label>
import { localSupabase } from './local-supabase.mjs';

process.env.DATABASE_URL = localSupabase().dbUrl;
const { Session } = await import('../supabase/tests/lib/db.mjs');
const { createCourse, createObjective } = await import('../supabase/tests/lib/fixtures.mjs');
const [teacherEmail, studentEmail, label] = process.argv.slice(2);

const s = await Session.open('e2e-student-page-fixture');
try {
  const idOf = async (email) => (await s.owner('select id from auth.users where email = $1', [email]))[0].id;
  const teacher = await idOf(teacherEmail);
  const student = await idOf(studentEmail);
  const one = async (sql, params) => (await s.as(teacher, sql, params))[0];

  const { courseId, periods } = await createCourse(s, teacher, label, ['Period 1']);
  const [{ r: joined }] = await s.as(student, 'select public.join_class($1) as r', [periods[0].code]);
  if (joined.status !== 'joined') throw new Error(`join failed: ${JSON.stringify(joined)}`);
  const periodId = periods[0].id;

  const unitA = (await one('select public.create_unit($1, $2) as id', [courseId, `${label} Unit A`])).id;
  const unitB = (await one('select public.create_unit($1, $2) as id', [courseId, `${label} Unit B`])).id;
  const skill = await createObjective(s, teacher, 10, `${label} skill`, courseId);

  const tomorrow8 = () => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    d.setHours(8, 0, 0, 0);
    return d.toISOString();
  };
  const days = (n) => new Date(Date.now() + n * 86_400_000).toISOString();

  const practice = async (title, unitId, { mode = 'graded', opensAt = days(-1 / 24), dueAt = null } = {}) => {
    const { id: reviewId } = await one('select public.create_review($1, null, $2, null) as id', [courseId, title]);
    await s.as(teacher, 'select public.set_review_objectives($1, $2::uuid[])', [reviewId, [skill.objectiveId]]);
    await s.as(teacher, 'select public.publish_review($1)', [reviewId]);
    const [{ id: act }] = await s.owner('select id from public.activities where review_id = $1', [reviewId]);
    await s.as(teacher, 'select public.move_activity($1, $2, null)', [act, unitId]);
    await one(`select public.create_assignment($1, $2, $3, $4::timestamptz, $5::timestamptz, 10) as id`, [reviewId, periodId, mode, opensAt, dueAt]);
  };

  await practice(`${label} tomorrow`, unitA, { dueAt: tomorrow8() });
  const resourceId = (await one('select public.new_resource($1, $2, null, $3) as id', [courseId, unitA, `${label} notes`])).id;
  await s.as(teacher, 'select public.set_resource_visible($1, true)', [resourceId]);
  await practice(`${label} later`, unitA, { mode: 'formative', opensAt: days(2) });
  await practice(`${label} no date`, unitA, { mode: 'formative' });
  await practice(`${label} friday`, unitB, { dueAt: days(3) });

  process.stdout.write(JSON.stringify({ courseId, unitA, unitB }));
} finally {
  await s.close();
}
