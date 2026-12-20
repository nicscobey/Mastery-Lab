// A new, empty class with one period in the LOCAL database, for browser tests
// only. Prints its id.
//   node e2e/course-fixture.mjs <teacherEmail> <name> [skill]
// With a skill name, also makes that skill (no questions) and prints
// "<class id> <skill id>".
import { localSupabase } from './local-supabase.mjs';

process.env.DATABASE_URL = localSupabase().dbUrl;
const { Session } = await import('../supabase/tests/lib/db.mjs');
const { createCourse } = await import('../supabase/tests/lib/fixtures.mjs');
const [email, name, skill] = process.argv.slice(2);

const s = await Session.open('e2e-course-fixture');
try {
  const [{ id }] = await s.owner('select id from auth.users where email = $1', [email]);
  const { courseId } = await createCourse(s, id, name, ['Period 1']);
  if (skill) {
    const [{ skillId }] = await s.as(id, 'select public.create_objective($1, null, null, $2, null) as "skillId"', [courseId, skill]);
    process.stdout.write(`${courseId} ${skillId}`);
  } else process.stdout.write(courseId);
} finally {
  await s.close();
}
