// Makes a published quiz with every reference sheet and the scientific calculator, open now in one period,
// in the LOCAL database (browser tests only). Prints {"testId","periodTestId"}.
//   node e2e/sheets-fixture.mjs <teacherEmail> <courseId> <periodId> <title>
import { localSupabase } from './local-supabase.mjs';

process.env.DATABASE_URL = localSupabase().dbUrl;
const { Session } = await import('../supabase/tests/lib/db.mjs');
const [email, courseId, periodId, title] = process.argv.slice(2);
const SHEETS = ['periodic-table', 'electronegativity', 'polyatomic-ions', 'activity-series', 'solubility'];
const s = await Session.open('e2e-sheets-fixture');
try {
  const [{ id: teacher }] = await s.owner('select id from auth.users where email = $1', [email]);
  const one = async (sql, params) => (await s.as(teacher, sql, params))[0];
  const { id: testId } = await one("select public.create_test($1, null, $2, 'quiz') as id", [courseId, title]);
  for (const prompt of ['Which element is most electronegative?', 'What is the charge on sulfate?', 'Which metal is most reactive?']) {
    await one('select public.create_test_question($1, null, $2, $3, 1, null, 1) as id', [testId, prompt, ['Right', 'Wrong 1', 'Wrong 2', 'Wrong 3']]);
  }
  // Every sheet and the scientific calculator on the assessment itself too:
  // Preview as student follows its settings, and a new period takes its calculator.
  // Leaving doesn't lock: each test opens the same attempt again in its own tab.
  await s.as(teacher, 'select public.save_assessment_settings($1, $2::jsonb)', [
    testId, JSON.stringify({ reference_sheet_ids: SHEETS, calculator: 'scientific', lock_on_leave: false }),
  ]);
  await s.as(teacher, 'select public.publish_test($1)', [testId]);
  const { id: periodTestId } = await one(
    `select public.assign_test($1, $2, now() - interval '1 hour', now() + interval '1 day', true, $3, 'after_close', false) as id`,
    [testId, periodId, SHEETS],
  );
  process.stdout.write(JSON.stringify({ testId, periodTestId }));
} finally {
  await s.close();
}
