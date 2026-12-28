// What's in a student's newest jar in the unlabeled jar lab, from the LOCAL
// database, as JSON (the page never has it, so a browser test can't look).
//   node e2e/jar-of.mjs <studentId>
import { localSupabase } from './local-supabase.mjs';

const [studentId] = process.argv.slice(2);
if (!studentId) throw new Error('Usage: node e2e/jar-of.mjs <studentId>');
process.env.DATABASE_URL = localSupabase().dbUrl;
const { Session } = await import('../supabase/tests/lib/db.mjs');
const s = await Session.open('e2e-jar-of');
try {
  const [jar] = await s.owner('select jar, powder_g::float as "powderG", base_g::float as "baseG" from private.jar_secrets where student_id = $1 order by created_at desc limit 1', [studentId]);
  console.log(JSON.stringify(jar ?? null));
} finally {
  await s.close();
}
