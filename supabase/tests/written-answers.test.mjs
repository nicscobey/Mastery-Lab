// Typed answers and answers on paper (docs/review/question-types.md, part 5):
// questions a teacher grades. A paper has no score, for anyone, until every
// such answer has its points; practice never asks one.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createObjective, createTeacher, enrollStudent } from './lib/fixtures.mjs';

let s;
let t;
let c;
before(async () => {
  s = await Session.open('written-answers');
  t = await createTeacher(s, await createAdmin(s));
  c = await createCourse(s, t, 'Chem', ['P1', 'P2']);
});
after(async () => {
  await s.close();
});

const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const rejects = (promise, code, message) =>
  assert.rejects(promise, (e) => (assert.equal(e.code, code, e.message), !message || assert.match(e.message, message), true));
const WRITTEN = { min: 5, max: null, spell: true, looking: 'Less dense' };

async function quiz({ attempts = 1, release = 'on_submit' } = {}) {
  const { id: testId } = await one(t, "select public.create_test($1, null, 'Quiz', 'quiz') as id", [c.courseId]);
  const add = async (type, prompt, spec, points) =>
    (await one(t, 'select public.create_test_spec_question($1, null, $2, $3, $4::jsonb, null, $5) as id', [testId, type, prompt, JSON.stringify(spec), points])).id;
  const written = await add('written', 'Why does ice float?', WRITTEN, 4);
  const paper = await add('paper', 'Draw CH3Br.', { how: 'paper', looking: '14 electrons' }, 2);
  const { id: choice } = await one(t, "select public.create_test_question($1, null, 'Pick', array['a','b'], 1, null, 2) as id", [testId]);
  await s.as(t, 'select public.publish_test($1)', [testId]);
  const { id: placed } = await one(t, "select public.assign_test($1, $2, now() - interval '1 hour', now() + interval '1 day', true, '{}', $3, true) as id", [testId, c.periods[0].id, release]);
  if (attempts > 1) await s.owner('update public.assessment_assignments set attempts_allowed = $2 where id = $1', [placed, attempts]);
  return { testId, written, paper, choice, placed };
}
async function open(q, kid = null) {
  kid ??= await enrollStudent(s, c.periods[0].code, 'kid');
  const { r } = await one(kid, 'select public.start_assessment_attempt($1) as r', [q.placed]);
  return { kid, attempt: r.attempt_id, paper: r.paper };
}
const give = (p, question, given) =>
  one(p.kid, 'select public.save_assessment_given_answer($1, $2, $3::jsonb, false) as r', [p.attempt, question, given && JSON.stringify(given)]);
const handIn = (p) => s.as(p.kid, 'select public.submit_assessment_attempt($1)', [p.attempt]);
const grade = async (p, question, points, comment = null, uid = t) =>
  (await one(uid, 'select public.grade_test_answer($1, $2, $3, $4) as r', [p.attempt, question, points, comment])).r;
const result = async (p) => (await one(p.kid, 'select public.get_assessment_result($1) as r', [p.attempt])).r;
const cell = async (q, p) =>
  one(t, 'select status, score_percent::float as pct, grade_pct::float as grade, points_earned::float as pts from public.test_gradebook_cells where assessment_assignment_id = $1 and student_id = $2', [q.placed, p.kid]);
const waiting = async (q) => (await s.as(t, 'select * from public.work_to_grade()')).filter((r) => r.assessment_id === q.testId).map((r) => r.waiting);

test('a paper waits for its points: no score for anyone, then the score, the comment and the news', async () => {
  const q = await quiz();
  const p = await open(q);
  const ask = Object.fromEntries(p.paper.map((x) => [x.question_id, x.ask]));
  assert.deepEqual(ask[q.written], { min: 5, max: null, spell: true }, 'what the teacher looks for is never sent');
  assert.deepEqual(ask[q.paper], { how: 'paper' });
  await give(p, q.written, { text: 'Ice is less dense than water', html: '<p>Ice is less dense than water</p>' });
  await give(p, q.paper, { done: true });
  await handIn(p);

  assert.deepEqual(await cell(q, p), { status: 'submitted', pct: null, grade: null, pts: null });
  assert.deepEqual(await waiting(q), [1]);
  let r = await result(p);
  assert.equal(r.released, false);
  assert.equal(r.being_graded, true);
  assert.deepEqual(await s.as(p.kid, 'select * from public.assessment_attempt_scores where attempt_id = $1', [p.attempt]), []);

  assert.deepEqual(await grade(p, q.written, 3.5, ' Say why. '), { to_grade: 1, points_earned: 3.5, points_possible: 8 });
  assert.equal((await result(p)).released, false);
  assert.deepEqual(await grade(p, q.paper, 2), { to_grade: 0, points_earned: 5.5, points_possible: 8 });
  assert.deepEqual(await cell(q, p), { status: 'submitted', pct: 68.75, grade: null, pts: 5.5 });
  assert.deepEqual(await waiting(q), []);
  r = await result(p);
  assert.equal(r.released, true);
  assert.equal(Number(r.points_earned), 5.5);

  // Taking the points back: it waits again, and the comment stays.
  assert.equal((await grade(p, q.written, null, 'Say why.')).to_grade, 1);
  assert.equal((await result(p)).released, false);
});

test('nothing typed is 0 without waiting; a paper question always waits; a score for the whole paper settles it', async () => {
  const q = await quiz();
  const p = await open(q);
  await give(p, q.written, { text: ' \n ', html: '<p></p>' });
  await handIn(p);
  const [row] = await s.owner('select to_grade from public.assessment_attempt_scores where attempt_id = $1', [p.attempt]);
  assert.equal(row.to_grade, 1);
  // Points anyway (they told the teacher out loud), then taken back: 0 again, not waiting.
  assert.equal((await grade(p, q.written, 1)).points_earned, 1);
  assert.deepEqual(await grade(p, q.written, null), { to_grade: 1, points_earned: 0, points_possible: 8 });
  await s.as(t, "select public.override_test_score($1, 90, 'Read it in class')", [p.attempt]);
  assert.equal((await cell(q, p)).pct, 90);
  assert.deepEqual(await waiting(q), []);
  assert.equal((await result(p)).released, true);
});

test('who may grade, and what', async () => {
  const q = await quiz();
  const p = await open(q);
  await rejects(grade(p, q.written, 1), '23514', /hasn't been submitted/);
  await give(p, q.written, { text: 'one', html: null });
  await handIn(p);
  await rejects(grade(p, q.written, 5), '22023', /0 to 4/);
  await rejects(grade(p, q.written, -1), '22023');
  await rejects(grade(p, q.choice, 1), '22023', /by hand/);
  const other = await createTeacher(s, await createAdmin(s));
  await rejects(grade(p, q.written, 1, null, other), '42501');
  await rejects(grade(p, q.written, 1, null, p.kid), '42501');
  assert.deepEqual(await s.as(other, 'select * from public.question_specs where question_id = $1', [q.written]), []);
  assert.deepEqual(await s.as(p.kid, 'select * from public.question_specs where question_id = $1', [q.written]), []);
  await grade(p, q.written, 1, 'Only you');
  assert.deepEqual(await s.as(p.kid, 'select * from public.assessment_answer_grades'), []);
  assert.deepEqual(await s.as(other, 'select * from public.assessment_answer_grades where attempt_id = $1', [p.attempt]), []);
});

test('an answer must fit its question', async () => {
  const q = await quiz();
  const p = await open(q);
  await rejects(give(p, q.choice, { text: 'x' }), '22023', /doesn't fit/);
  await rejects(s.as(p.kid, 'select public.save_assessment_answer($1, $2, null, false)', [p.attempt, q.written]), '22023', /doesn't fit/);
  await rejects(give(p, q.written, { text: 'x'.repeat(20001) }), '22023', /too long/);
});

test('written for a quiz students can already open: it waits for Save changes', async () => {
  const q = await quiz();
  const args = { p_objective_id: null, p_prompt: 'Late one', p_spec: { how: 'paper' }, p_explanation: null, p_points: 3 };
  const { id } = await one(t, "select public.create_held_question($1, 'paper', $2::jsonb) as id", [q.testId, JSON.stringify(args)]);
  assert.deepEqual((await one(t, 'select spec from public.question_specs where question_id = $1', [id])).spec, { how: 'paper', looking: null });
  assert.deepEqual(await s.as(t, 'select 1 from public.assessment_items where assessment_id = $1 and question_id = $2', [q.testId, id]), []);
});

test('settings are checked, and copies bring them along', async () => {
  const { objectiveId: skill } = await createObjective(s, t, 0, 'Copies', c.courseId);
  const make = (type, spec) => one(t, 'select public.create_spec_question($1, $2, $3, $4::jsonb, null) as id', [skill, type, 'Q', JSON.stringify(spec)]);
  await rejects(make('written', { min: 50, max: 40 }), '22023', /At least/);
  await rejects(make('written', { min: 0 }), '22023');
  await rejects(make('written', { min: 'x' }), '22023');
  await rejects(make('paper', {}), '22023', /how students answer/);
  await rejects(make('paper', { how: 'file', file_types: ['exe'] }), '22023', /file type/);
  await rejects(make('choice', {}), '22023');
  const { id } = await make('written', { ...WRITTEN, extra: 'dropped' });
  await s.as(t, 'select public.activate_question($1)', [id]);
  const spec = async (x) => (await one(t, 'select spec from public.question_specs where question_id = $1', [x])).spec;
  assert.deepEqual(await spec(id), WRITTEN);
  const { copy } = await one(t, 'select public.duplicate_question($1) as copy', [id]);
  assert.deepEqual(await spec(copy), WRITTEN);
  const file = { how: 'file', file_types: ['pdf', 'photo'], looking: null };
  await s.as(t, 'select public.update_spec_question($1, $2, $3, $4, $5::jsonb, null)', [id, skill, 'paper', 'Q2', JSON.stringify(file)]);
  assert.deepEqual(await spec(id), file);
  // Changed to a kind with its own key: nothing left behind.
  await s.as(t, "select public.update_question($1, $2, 'Q3', array['a','b'], 1, null)", [id, skill]);
  assert.deepEqual(await s.as(t, 'select * from public.question_specs where question_id = $1', [id]), []);
  const q = await quiz();
  const { test: again } = await one(t, 'select public.duplicate_assessment($1) as test', [q.testId]);
  const copied = await s.as(t, 'select x.spec from public.assessment_items i join public.question_specs x on x.question_id = i.question_id where i.assessment_id = $1', [again]);
  assert.equal(copied.length, 2);
});

test('practice: written questions are never asked, and don\'t count toward the 10 a skill needs', async () => {
  const { objectiveId: skill } = await createObjective(s, t, 9, 'Nine', c.courseId);
  const ok = async () => (await s.owner('select private.objective_pool_ok($1) as ok', [skill]))[0].ok;
  const { id } = await one(t, "select public.create_spec_question($1, 'written', 'Why?', '{}'::jsonb, null) as id", [skill]);
  await s.as(t, 'select public.activate_question($1)', [id]);
  assert.equal(await ok(), false, 'nine it can check, and one it can\'t');
  const { q } = await one(t, "select public.create_question($1, 'Q', array['a','b'], 1, null) as q", [skill]);
  await s.as(t, 'select public.activate_question($1)', [q]);
  assert.equal(await ok(), true);
});

test('a practice retake: nobody grades it, so written answers are left out of its score', async () => {
  const q = await quiz();
  await s.owner("update public.assessment_assignments set show_answers = true, after_lock = 'practice' where id = $1", [q.placed]);
  const first = await open(q);
  await handIn(first);
  await s.as(t, 'select public.close_test_period_now($1)', [q.placed]);
  const p = await open(q, first.kid);
  const [{ practice }] = await s.owner('select practice from public.assessment_attempts where id = $1', [p.attempt]);
  assert.equal(practice, true);
  await give(p, q.written, { text: 'Less dense', html: null });
  await handIn(p);
  const r = await result(p);
  assert.equal(r.released, true);
  assert.equal(Number(r.points_possible), 2);
  assert.deepEqual(r.answers.map((a) => a.ungraded).sort(), [false, true, true], 'in any order');
  await rejects(grade(p, q.written, 1), '22023', /by hand/);
});
