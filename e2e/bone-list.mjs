// Gives a class a bone list, or none, in the LOCAL database, for browser tests.
//   node e2e/bone-list.mjs <assignmentId or class id> [essentials|standard|extended]
import { localSupabase } from './local-supabase.mjs';

const [assignment, list] = process.argv.slice(2);
if (!assignment) throw new Error('Usage: node e2e/bone-list.mjs <assignmentId> [list]');
process.env.DATABASE_URL = localSupabase().dbUrl;
const { Session } = await import('../supabase/tests/lib/db.mjs');
const s = await Session.open('e2e-bone-list');
try {
  const rows = await s.owner(
    `update public.courses c set bone_list = $2::jsonb
      where c.id = $1 or c.id = (select p.course_id from public.lab_assignments a join public.classes p on p.id = a.class_id where a.id = $1) returning c.id`,
    [assignment, list ? JSON.stringify({ list, add: [], drop: [] }) : null],
  );
  if (rows.length !== 1) throw new Error(`No class for assignment ${assignment}`);
} finally {
  await s.close();
}
