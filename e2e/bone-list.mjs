// Gives a class a bone list, or none, in the LOCAL database, for browser tests.
//   node e2e/bone-list.mjs <assignmentId or class id> [essentials|standard|extended] [added ids] [dropped ids]
// The ids of single bones and parts, with commas between them.
import { localSupabase } from './local-supabase.mjs';

const [assignment, list, add = '', drop = ''] = process.argv.slice(2);
if (!assignment) throw new Error('Usage: node e2e/bone-list.mjs <assignmentId> [list] [added ids] [dropped ids]');
process.env.DATABASE_URL = localSupabase().dbUrl;
const { Session } = await import('../supabase/tests/lib/db.mjs');
const s = await Session.open('e2e-bone-list');
try {
  const rows = await s.owner(
    `update public.courses c set bone_list = $2::jsonb
      where c.id = $1 or c.id = (select p.course_id from public.lab_assignments a join public.classes p on p.id = a.class_id where a.id = $1) returning c.id`,
    [assignment, list ? JSON.stringify({ list, add: add.split(',').filter(Boolean), drop: drop.split(',').filter(Boolean) }) : null],
  );
  if (rows.length !== 1) throw new Error(`No class for assignment ${assignment}`);
} finally {
  await s.close();
}
