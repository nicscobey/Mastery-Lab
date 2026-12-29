// Puts away an assessment made by e2e/assessment-fixture.mjs in the LOCAL
// database, as its teacher would. Left open, it's in "Happening now" on that
// teacher's Home for the files after.
//   node e2e/assessment-close.mjs <assessmentId>
import { localSupabase } from './local-supabase.mjs';

process.env.DATABASE_URL = localSupabase().dbUrl;
const { Session } = await import('../supabase/tests/lib/db.mjs');
const [test] = process.argv.slice(2);
const s = await Session.open('e2e-assessment-close');
try {
  const [{ teacher_id: teacher }] = await s.owner('select teacher_id from public.assessments where id = $1', [test]);
  await s.as(teacher, 'select public.set_test_archived($1, true)', [test]);
} finally {
  await s.close();
}
