// Work students can open, for the Save changes browser tests: a hand-in open
// now in one period, and a resource shown to students, both with a line of
// text, in the LOCAL database, as the class's teacher.
// Prints {"handIn", "assignment", "resource"}.
//   node e2e/open-work-fixture.mjs <courseId> <classId> <title>
import { localSupabase } from './local-supabase.mjs';

process.env.DATABASE_URL = localSupabase().dbUrl;
const { Session } = await import('../supabase/tests/lib/db.mjs');
const [courseId, classId, title] = process.argv.slice(2);
const at = (hours) => new Date(Date.now() + hours * 3_600_000).toISOString();

const s = await Session.open('e2e-open-work-fixture');
try {
  const [{ teacher_id: teacher }] = await s.owner('select teacher_id from public.courses where id = $1', [courseId]);
  const [{ id: handIn }] = await s.as(teacher, 'select public.new_hand_in($1, null, null, $2) as id', [courseId, `${title} hand-in`]);
  await s.as(teacher, 'select public.save_hand_in($1, $2::jsonb)', [handIn, JSON.stringify({ instructions_html: '<p>Do problems 1 to 6.</p>' })]);
  await s.as(teacher, 'select public.assign_hand_in($1, $2, $3, $4, null)', [handIn, classId, at(-1), at(72)]);
  const [{ id: assignment }] = await s.owner('select id from public.hand_in_assignments where hand_in_id = $1', [handIn]);
  const [{ id: resource }] = await s.as(teacher, 'select public.new_resource($1, null, null, $2) as id', [courseId, `${title} notes`]);
  await s.as(teacher, 'select public.save_resource($1, null, $2, $3)', [resource, '<p>A mole is a number of particles.</p>', 'A mole is a number of particles.']);
  await s.as(teacher, 'select public.set_resource_visible($1, true)', [resource]);
  console.log(JSON.stringify({ handIn, assignment, resource }));
} finally {
  await s.close();
}
