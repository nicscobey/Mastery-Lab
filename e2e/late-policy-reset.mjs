// Turns a class's late and missing policy off in the LOCAL database (both
// switches off, no draft), so a failed browser test can't leave a policy that
// changes other specs' grades.
//   node e2e/late-policy-reset.mjs <courseId>
import { localSupabase } from './local-supabase.mjs';

process.env.DATABASE_URL = localSupabase().dbUrl;
const { Session } = await import('../supabase/tests/lib/db.mjs');
const [courseId] = process.argv.slice(2);
const s = await Session.open('e2e-late-policy-reset');
try {
  await s.owner('update public.course_late_policy set missing_on = false, late_on = false, pending = null, pending_at = null where course_id = $1', [courseId]);
} finally {
  await s.close();
}
