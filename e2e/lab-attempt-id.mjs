// The student's newest attempt at an assigned lab, in the LOCAL database, for
// browser tests whose questions depend on it. Prints its id.
//   node e2e/lab-attempt-id.mjs <labAssignmentId>
import { localSupabase } from './local-supabase.mjs';

process.env.DATABASE_URL = localSupabase().dbUrl;
const { Session } = await import('../supabase/tests/lib/db.mjs');
const s = await Session.open('e2e-lab-attempt-id');
try {
  const [{ id }] = await s.owner('select id from public.lab_attempts where assignment_id = $1 order by started_at desc limit 1', [process.argv[2]]);
  console.log(id);
} finally {
  await s.close();
}
