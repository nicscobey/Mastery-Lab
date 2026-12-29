// Where two features meet: a student locked out for leaving a quiz
// (leaving-a-test.test.mjs) whose answers the teacher grades by hand, so they
// see a score so far (score-so-far.test.mjs). Every call runs as the real
// signed-in role; the owner only moves times.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createTeacher, enrollStudent } from './lib/fixtures.mjs';

let s;
let t;
let c;
before(async () => {
  s = await Session.open('leaving-and-score-so-far');
  t = await createTeacher(s, await createAdmin(s));
  c = await createCourse(s, t, 'Chem', ['P1']);
});
after(async () => {
  await s.close();
});

const call = async (uid, sql, params = []) => (await s.as(uid, `select public.${sql} as r`, params))[0].r;

/** Questions A (3 points) and B (5) score themselves; one is written (4). */
async function quiz({ attempts = 1, counts = 'highest', release = 'on_submit' } = {}) {
  const testId = await call(t, "create_test($1, null, 'Quiz', 'quiz')", [c.courseId]);
  const pick = (prompt, points) => call(t, "create_test_question($1, null, $2, array['Right', 'Wrong'], 1, null, $3)", [testId, prompt, points]);
  const q = { testId, a: await pick('A', 3), b: await pick('B', 5) };
  q.written = await call(t, "create_test_spec_question($1, null, 'written', 'Why?', $2::jsonb, null, 4)", [testId, JSON.stringify({ min: null, max: null, spell: true, looking: 'Less dense' })]);
  await call(t, 'publish_test($1)', [testId]);
  q.placed = await call(t, "assign_test($1, $2, now() - interval '1 hour', now() + interval '1 day', true, '{}', $3, true)", [testId, c.periods[0].id, release]);
  await s.owner('update public.assessment_assignments set attempts_allowed = $2, attempt_counts = $3 where id = $1', [q.placed, attempts, counts]);
  q.kid = await enrollStudent(s, c.periods[0].code, 'kid');
  return q;
}
const start = async (q) => (await call(q.kid, 'start_assessment_attempt($1, null, $2)', [q.placed, crypto.randomUUID()])).attempt_id;
const pickRight = async (q, id, question) => {
  const [k] = await s.owner('select correct_choice_id as id from public.question_answer_keys where question_id = $1', [question]);
  return call(q.kid, 'save_assessment_answer($1, $2, $3, false)', [id, question, k.id]);
};
const write = (q, id, text) => call(q.kid, 'save_assessment_given_answer($1, $2, $3::jsonb, false)', [id, q.written, JSON.stringify({ text, html: null })]);
const leave = async (q, id) => {
  await call(q.kid, "record_assessment_event($1, 'left', now(), $2::jsonb)", [id, JSON.stringify({ reason: 'tab_hidden' })]);
  await call(q.kid, "record_assessment_event($1, 'returned', now(), '{}'::jsonb)", [id]);
};
const attempt = async (id) => (await s.owner('select * from public.assessment_attempts where id = $1', [id]))[0];
const result = (q, id) => call(q.kid, 'get_assessment_result($1)', [id]);
const grade = (q, id, points) => call(t, 'grade_test_answer($1, $2, $3, null)', [id, q.written, points]);
const waitingToGetIn = async (id) => (await call(t, 'students_waiting_to_get_in()')).students.some((x) => x.attempt_id === id);
async function timeIsUp(id) {
  await s.begin();
  try {
    await s.query('alter table public.assessment_attempts disable trigger assessment_attempts_update');
    await s.query("update public.assessment_attempts set deadline_at = now() - interval '1 second' where id = $1", [id]);
    await s.query('alter table public.assessment_attempts enable trigger assessment_attempts_update');
    await s.commit();
  } catch (error) {
    await s.rollback().catch(() => {});
    throw error;
  }
}

test('locked out until time runs out, with a written answer to grade: the saved answers go in, and the score so far shows', async () => {
  const q = await quiz();
  const id = await start(q);
  await pickRight(q, id, q.a);
  await write(q, id, 'Less dense');
  await leave(q, id);
  assert.ok((await attempt(id)).locked_at);
  assert.equal(await waitingToGetIn(id), true);

  // While they wait: no score of any kind, and nothing of the questions.
  const early = await result(q, id).catch(() => null);
  assert.equal(early?.so_far ?? null, null);
  assert.equal(early?.points_earned ?? null, null);
  assert.deepEqual(await s.as(q.kid, 'select * from public.my_score_news()'), []);
  assert.deepEqual(await s.as(t, 'select * from public.test_scores_so_far($1)', [q.testId]), [], 'not finished, so nothing for the teacher either');

  await timeIsUp(id);
  assert.equal((await call(q.kid, 'submit_assessment_attempt($1)', [id])).status, 'submitted_by_timer');
  const at = await attempt(id);
  assert.deepEqual([at.locked_at, at.locked_reason], [null, null], 'over, so nothing left to let them into');
  assert.equal(await waitingToGetIn(id), false);
  const r = await result(q, id);
  assert.equal(r.being_graded, true);
  assert.equal(r.released, false);
  assert.deepEqual([r.so_far.earned, r.so_far.possible, r.so_far.waiting, r.so_far.waiting_points].map(Number), [3, 8, 1, 4], 'B was never answered');
  assert.ok(!JSON.stringify(r).includes('Less dense'));

  await grade(q, id, 4);
  const done = await result(q, id);
  assert.equal(done.released, true);
  assert.equal(Number(done.points_earned), 7);
});

test('the page never opened again: the timer hands it in, and the score so far is there', async () => {
  const q = await quiz();
  const id = await start(q);
  await pickRight(q, id, q.b);
  await write(q, id, 'Less dense');
  await call(q.kid, "record_assessment_event($1, 'left', now(), $2::jsonb)", [id, JSON.stringify({ reason: 'page_left' })]);
  await timeIsUp(id);
  await s.owner("update public.assessment_attempts set last_seen_at = now() - interval '5 minutes' where id = $1", [id]);
  await call(q.kid, 'submit_assessment_attempt($1)', [id]);
  assert.equal(Number((await result(q, id)).so_far.earned), 5);
});

test('scores not shown yet: a locked-out student whose time ran out sees no points at all', async () => {
  const q = await quiz({ release: 'manual' });
  const id = await start(q);
  await pickRight(q, id, q.a);
  await write(q, id, 'Less dense');
  await leave(q, id);
  await timeIsUp(id);
  await call(q.kid, 'submit_assessment_attempt($1)', [id]);
  const r = await result(q, id);
  assert.equal(r.so_far, null);
  assert.equal(r.points_earned ?? null, null);
});

for (const counts of ['highest', 'average']) {
  test(`several attempts, the ${counts} counts: locked on the second while the first waits or is finished`, async () => {
    const q = await quiz({ attempts: 3, counts });
    const first = await start(q);
    await pickRight(q, first, q.a);
    await pickRight(q, first, q.b);
    await write(q, first, 'Less dense');
    await call(q.kid, 'submit_assessment_attempt($1)', [first]);
    assert.equal(Number((await result(q, first)).so_far.earned), 8);

    const second = await start(q);
    await pickRight(q, second, q.a);
    await write(q, second, 'Floats');
    await leave(q, second);
    assert.ok((await attempt(second)).locked_at);
    assert.equal((await attempt(first)).locked_at, null);
    // The first can be graded meanwhile, and that lets nobody in.
    await grade(q, first, 2);
    assert.ok((await attempt(second)).locked_at);
    assert.ok(!JSON.stringify(await result(q, first)).includes('"locked'), 'the finished one says nothing of the lock');

    await timeIsUp(second);
    await call(q.kid, 'submit_assessment_attempt($1)', [second]);
    const r = await result(q, second);
    assert.deepEqual([r.so_far.attempt_number, Number(r.so_far.earned), r.so_far.attempt_counts], [2, 3, counts]);

    await grade(q, second, 4);
    const [mine] = await s.as(q.kid, 'select released, score_percent::float as p from public.my_tests where assessment_assignment_id = $1', [q.placed]);
    // 10 of 12, and 7 of 12.
    assert.equal(mine.released, true);
    assert.ok(Math.abs(mine.p - (counts === 'highest' ? 1000 / 12 : 850 / 12)) < 0.6, `${mine.p}`);
    // The third starts clean: a new attempt has its own lock.
    const third = await start(q);
    assert.equal((await attempt(third)).locked_at, null);
  });
}

test('let back in: they finish it themselves, and the score so far is the usual one', async () => {
  const q = await quiz();
  const id = await start(q);
  await pickRight(q, id, q.a);
  await leave(q, id);
  await call(t, 'let_students_back_in($1::uuid[])', [[id]]);
  await call(q.kid, 'open_assessment_attempt($1, $2)', [id, crypto.randomUUID()]);
  await pickRight(q, id, q.b);
  await write(q, id, 'Less dense');
  assert.equal((await call(q.kid, 'submit_assessment_attempt($1)', [id])).status, 'submitted');
  assert.equal(Number((await result(q, id)).so_far.earned), 8);
});
