// Makes a draft practice in a class in the LOCAL database, as the class's
// teacher, for the Class settings browser tests: it copies the class's
// course defaults like any new item. Prints {"activity", "category", "review"}.
//   node e2e/gradebook-fixture.mjs <courseId> <title>
import { localSupabase } from './local-supabase.mjs';

process.env.DATABASE_URL = localSupabase().dbUrl;
const { Session } = await import('../supabase/tests/lib/db.mjs');
const [courseId, title] = process.argv.slice(2);

const s = await Session.open('e2e-gradebook-fixture');
try {
  const [{ teacher_id: teacher }] = await s.owner('select teacher_id from public.courses where id = $1', [courseId]);
  const [{ id }] = await s.as(teacher, 'select public.create_review($1, null, $2, null) as id', [courseId, title]);
  const [row] = await s.as(teacher, 'select id as activity, category_id as category from public.activities where review_id = $1', [id]);
  process.stdout.write(JSON.stringify({ ...row, review: id }));
} finally {
  await s.close();
}
