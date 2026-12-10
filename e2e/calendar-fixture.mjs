// Gives a practice a due-day rule in the LOCAL database, as its teacher, for
// the school calendar browser tests (the Assign panel that will do this in
// the app is Part D). Prints the RPC's result.
//   node e2e/calendar-fixture.mjs <assignmentId> <YYYY-MM-DD> <start_of_class|end_of_day>
import { localSupabase } from './local-supabase.mjs';

process.env.DATABASE_URL = localSupabase().dbUrl;
const { Session } = await import('../supabase/tests/lib/db.mjs');
const [assignmentId, day, rule] = process.argv.slice(2);

const s = await Session.open('e2e-calendar-fixture');
try {
  const [{ teacher_id: teacher }] = await s.owner('select teacher_id from public.assignments where id = $1', [assignmentId]);
  const [{ r }] = await s.as(teacher, 'select public.set_item_due_day($1, $2, $3, $4) as r', ['practice', assignmentId, day, rule]);
  process.stdout.write(JSON.stringify(r));
} finally {
  await s.close();
}
