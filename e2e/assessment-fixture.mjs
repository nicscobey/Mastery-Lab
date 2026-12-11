// Makes a draft assessment with questions in a class in the LOCAL database,
// as the class's teacher, for the assessment page browser tests (the
// question editor itself is tested in 15-test-builder). Puts it in a new unit.
// Prints {"unit", "test"}.
//   node e2e/assessment-fixture.mjs <courseId> <title> <questions>
import { localSupabase } from './local-supabase.mjs';

process.env.DATABASE_URL = localSupabase().dbUrl;
const { Session } = await import('../supabase/tests/lib/db.mjs');
const [courseId, title, n] = process.argv.slice(2);

const s = await Session.open('e2e-assessment-fixture');
try {
  const [{ teacher_id: teacher }] = await s.owner('select teacher_id from public.courses where id = $1', [courseId]);
  const [{ id: unit }] = await s.as(teacher, 'select public.create_unit($1, $2) as id', [courseId, `${title} unit`]);
  const [{ id: test }] = await s.as(teacher, 'select public.new_assessment($1, $2) as id', [courseId, unit]);
  await s.as(teacher, 'select public.save_assessment_settings($1, $2::jsonb)', [test, JSON.stringify({ title })]);
  for (let i = 1; i <= Number(n); i += 1) {
    await s.as(teacher, 'select public.create_test_question($1, null, $2, $3, 1, null, 1)', [test, `Question ${i}`, ['Right', 'Wrong 1', 'Wrong 2', 'Wrong 3']]);
  }
  process.stdout.write(JSON.stringify({ unit, test }));
} finally {
  await s.close();
}
