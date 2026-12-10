// Student Home (docs/due-days-design.md §5) in the LOCAL database, for browser
// tests only. In one period of a class it makes:
//   - "<label> quiz": 20 minutes, on two of the class's skills (one random
//     question from each), opening at 10:00 on the next school day;
//   - "<label> unit test", opening 8 school days from now (the "After that" line);
//   - "<label> past due A" and "B": graded practice due two days ago;
//   - "<label> due tomorrow": practice due at 8:00 on the next school day;
//   - "<label> results quiz": open now, results on submit, handed in by the
//     student (the "New results" line).
// School days are weekdays; times are this machine's local time, as the
// browser's. Prints {"quiz","unitTest","pastDueA","pastDueB","tomorrow","resultsQuiz"}.
//   node e2e/home-fixture.mjs <courseId> <periodId> <label> <skillId> <skillId> <practiceSkillId> <studentId>
import { localSupabase } from './local-supabase.mjs';

process.env.DATABASE_URL = localSupabase().dbUrl;
const { Session } = await import('../supabase/tests/lib/db.mjs');
const [courseId, periodId, label, skill1, skill2, practiceSkill, studentId] = process.argv.slice(2);

const schoolDayAfter = (n, hour) => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  let left = n;
  while (left > 0) {
    d.setDate(d.getDate() + 1);
    if (d.getDay() !== 0 && d.getDay() !== 6) left -= 1;
  }
  d.setHours(hour);
  return d.toISOString();
};

const s = await Session.open('e2e-home-fixture');
try {
  const [{ teacher_id: teacher }] = await s.owner('select teacher_id from public.courses where id = $1', [courseId]);
  const one = async (sql, params) => (await s.as(teacher, sql, params))[0];

  const makeTest = async (title, kind, skills, opensAt, release = 'after_close') => {
    const { id } = await one('select public.create_test($1, null, $2, $3) as id', [courseId, title, kind]);
    await s.as(teacher, 'select public.update_test($1, $2, $3, null, 20, true, true)', [id, title, kind]);
    await s.as(teacher, 'select public.set_test_items($1, $2::jsonb)', [
      id,
      JSON.stringify(skills.map((objective_id) => ({ kind: 'random', objective_id, count: 1 }))),
    ]);
    await s.as(teacher, 'select public.publish_test($1)', [id]);
    const { id: periodTestId } = await one(
      `select public.assign_test($1, $2, $3::timestamptz, $3::timestamptz + interval '1 hour', true, '{}', $4, false) as id`,
      [id, periodId, opensAt, release],
    );
    return periodTestId;
  };
  const quiz = await makeTest(`${label} quiz`, 'quiz', [skill1, skill2], schoolDayAfter(1, 10));
  const unitTest = await makeTest(`${label} unit test`, 'test', [skill1], schoolDayAfter(8, 10));
  const resultsQuiz = await makeTest(`${label} results quiz`, 'quiz', [skill1], new Date(Date.now() - 5 * 60_000).toISOString(), 'on_submit');
  const [{ r: started }] = await s.as(studentId, 'select public.start_assessment_attempt($1) as r', [resultsQuiz]);
  await s.as(studentId, 'select public.submit_assessment_attempt($1)', [started.attempt_id]);

  const makePractice = async (title, dueAt) => {
    const { id: reviewId } = await one('select public.create_review($1, null, $2, null) as id', [courseId, title]);
    await s.as(teacher, 'select public.set_review_objectives($1, $2::uuid[])', [reviewId, [practiceSkill]]);
    await s.as(teacher, 'select public.publish_review($1)', [reviewId]);
    const { id } = await one(
      `select public.create_assignment($1, $2, 'graded', now() - interval '1 hour', $3::timestamptz, 20) as id`,
      [reviewId, periodId, dueAt],
    );
    return id;
  };
  const tomorrow = await makePractice(`${label} due tomorrow`, schoolDayAfter(1, 8));
  const inADay = new Date(Date.now() + 86_400_000).toISOString();
  const pastDueA = await makePractice(`${label} past due A`, inADay);
  const pastDueB = await makePractice(`${label} past due B`, inADay);
  // Due two days ago: the app only moves a graded deadline later, so the checks are skipped here.
  await s.begin();
  try {
    await s.query('alter table public.assignments disable trigger user');
    await s.query(
      `update public.assignments set opens_at = now() - interval '5 days', due_at = now() - interval '2 days',
              original_due_at = now() - interval '2 days'
        where id = any($1::uuid[])`,
      [[pastDueA, pastDueB]],
    );
    await s.query('alter table public.assignments enable trigger user');
    await s.commit();
  } catch (error) {
    await s.rollback().catch(() => {});
    throw error;
  }
  process.stdout.write(JSON.stringify({ quiz, unitTest, pastDueA, pastDueB, tomorrow, resultsQuiz }));
} finally {
  await s.close();
}
