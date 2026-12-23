// Feedback for each answer (docs/review/question-types.md, part 10): the
// teacher writes what each choice says, and a switch shows or hides it. A
// student gets only what their own picks say, only with the right answer.
// Turning it off keeps the words; copies and Canvas bring them along.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { answer, createAdmin, createAssignment, createCourse, createPublishedReview, createTeacher, dealCard, enrollStudent, startAttempt } from './lib/fixtures.mjs';

let s;
let t;
let c;
before(async () => {
  s = await Session.open('answer-feedback');
  t = await createTeacher(s, await createAdmin(s));
  c = await createCourse(s, t, 'Chem', ['P1']);
});
after(async () => {
  await s.close();
});

const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const rejects = (promise, code, message) =>
  assert.rejects(promise, (e) => (assert.equal(e.code, code, e.message), !message || message.test(e.message)));
const CHOICES = ['Ice', 'Iron', 'Lead'];
const SAID = ['Yes, less dense.', ' Iron sinks. ', ''];
const setFeedback = (q, on, said, uid = t) => s.as(uid, 'select public.set_question_feedback($1, $2, $3::text[])', [q, on, said]);
const saved = async (q) => (await s.owner('select choice_feedback as said, feedback_on as on from public.question_answer_keys where question_id = $1', [q]))[0];
const ids = async (q) => (await s.owner('select id from public.question_choices where question_id = $1 order by position', [q])).map((r) => r.id);
const skill = async (title) => (await one(t, 'select public.create_objective($1, null, null, $2, null) as id', [c.courseId, title])).id;
const ask = async (o, multi = false) =>
  (await one(t, multi
    ? "select public.create_choices_question($1, 'Which float?', $2::text[], array[1,3], 'Density.') as q"
    : "select public.create_question($1, 'Which floats?', $2::text[], 1, 'Density.') as q", [o, CHOICES])).q;

test('writing: one per choice; off keeps the words; empty is none; only the teacher, and only before students have it', async () => {
  const o = await skill('Writing');
  const q = await ask(o);
  assert.deepEqual(await saved(q), { said: null, on: false });
  await setFeedback(q, true, SAID);
  assert.deepEqual(await saved(q), { said: ['Yes, less dense.', 'Iron sinks.', ''], on: true });
  await setFeedback(q, false, SAID);
  assert.deepEqual(await saved(q), { said: ['Yes, less dense.', 'Iron sinks.', ''], on: false });
  await rejects(setFeedback(q, true, ['just one']), '22023', /choices changed/);
  await rejects(setFeedback(q, true, ['x'.repeat(2001), '', '']), '22023', /2,000/);
  await rejects(setFeedback(q, null, SAID), '22023');
  await rejects(setFeedback(q, true, SAID, await createTeacher(s, await createAdmin(s))), '42501');
  await setFeedback(q, true, ['', ' ', null]);
  assert.deepEqual(await saved(q), { said: null, on: false });
});

test('copies keep it; editing a copy\'s choices drops only what belonged to the old words', async () => {
  const o = await skill('Copies');
  for (const multi of [false, true]) {
    const q = await ask(o, multi);
    await setFeedback(q, true, SAID);
    const { d } = await one(t, 'select public.duplicate_question($1) as d', [q]);
    assert.deepEqual(await saved(d), { said: ['Yes, less dense.', 'Iron sinks.', ''], on: true });
    if (multi) continue;
    await s.as(t, "select public.update_question($1, $2, 'Which floats?', array['Ice','Gold','Lead'], 1, null)", [d, o]);
    assert.deepEqual(await saved(d), { said: ['Yes, less dense.', '', ''], on: true });
  }
  const { n } = await one(t, 'select public.copy_skill($1, $2, null) as n', [o, c.courseId]);
  const copied = await s.owner('select k.choice_feedback[1] as first, k.feedback_on as on from public.question_answer_keys k join public.questions q on q.id = k.question_id where q.objective_id = $1', [n]);
  assert.ok(copied.length >= 4 && copied.every((r) => r.first === 'Yes, less dense.' && r.on), JSON.stringify(copied));
});

async function practise(multi, on) {
  const o = await skill(`Practice ${multi} ${on}`);
  const q = await ask(o, multi);
  await setFeedback(q, on, SAID);
  await s.as(t, 'select public.activate_question($1)', [q]);
  for (let i = 0; i < 9; i += 1) {
    const { x } = await one(t, "select public.create_question($1, 'Other', array['R','W1','W2','W3'], 1, null) as x", [o]);
    await s.as(t, 'select public.activate_question($1)', [x]);
  }
  const kid = await enrollStudent(s, c.periods[0].code, 'floater');
  const reviewId = await createPublishedReview(s, t, [o], 'Floating', c.courseId);
  const attempt = await startAttempt(s, kid, await createAssignment(s, t, { reviewId, classId: c.periods[0].id }));
  for (let i = 0; i < 12; i += 1) {
    const card = await dealCard(s, kid, attempt.attempt_id);
    const [item] = await s.owner('select question_id from public.attempt_items where id = $1', [card.item_id]);
    if (item.question_id === q) return { q, kid, card, attempt };
    await answer(s, kid, card.item_id, true);
  }
  throw new Error('never dealt');
}

test('practice: only what they picked, only once answered, and nothing while it is off', async () => {
  const { q, kid, card, attempt } = await practise(false, true);
  const [ice, iron] = await ids(q);
  assert.doesNotMatch(JSON.stringify(card), /less dense|sinks/);
  const payload = async () => (await one(kid, 'select public.get_attempt($1) as p', [attempt.attempt_id])).p;
  assert.doesNotMatch(JSON.stringify(await payload()), /less dense|sinks/);
  const { r } = await one(kid, 'select public.submit_response($1, $2) as r', [card.item_id, iron]);
  assert.deepEqual([r.choice_feedback, r.explanation], [{ [iron]: 'Iron sinks.' }, 'Density.']);
  const after = await payload();
  assert.deepEqual(after.items.find((i) => i.item_id === card.item_id).choice_feedback, { [iron]: 'Iron sinks.' });
  assert.doesNotMatch(JSON.stringify(after), /less dense/, `the right one's words stay with the teacher (${ice})`);
  await rejects(setFeedback(q, false, SAID), '55000');

  const off = await practise(false, false);
  const { r: quiet } = await one(off.kid, 'select public.submit_response($1, $2) as r', [off.card.item_id, (await ids(off.q))[1]]);
  assert.deepEqual([quiet.choice_feedback, quiet.explanation], [null, 'Density.']);

  const multi = await practise(true, true);
  const [a, b, x] = await ids(multi.q);
  const { r: both } = await one(multi.kid, 'select public.submit_choices_response($1, $2::uuid[]) as r', [multi.card.item_id, [a, b, x]]);
  assert.deepEqual(both.choice_feedback, { [a]: 'Yes, less dense.', [b]: 'Iron sinks.' });
});

test('a quiz: with the explanation, once the answers are shown, and never before', async () => {
  const { id: testId } = await one(t, "select public.create_test($1, null, 'Quiz', 'quiz') as id", [c.courseId]);
  const { id: single } = await one(t, "select public.create_test_question($1, null, 'Which floats?', $2::text[], 1, 'Density.', 1) as id", [testId, CHOICES]);
  const { id: multi } = await one(t, "select public.create_test_choices_question($1, null, 'Which float?', $2::text[], array[1,3], null, 1) as id", [testId, CHOICES]);
  const { id: blank } = await one(t, "select public.create_test_question($1, null, 'Left empty', $2::text[], 1, null, 1) as id", [testId, CHOICES]);
  const { id: typed } = await one(t, `select public.create_test_spec_question($1, null, 'written', 'Why?', '{"min":null,"max":null,"spell":true,"looking":""}'::jsonb, 'Teacher words.', 1) as id`, [testId]);
  for (const q of [single, multi, blank]) await setFeedback(q, true, SAID);
  const { id: copy } = await one(t, 'select public.duplicate_assessment($1) as id', [testId]);
  const kept = await s.owner('select count(*)::int as n from public.assessment_items i join public.question_answer_keys k on k.question_id = i.question_id where i.assessment_id = $1 and k.feedback_on', [copy]);
  assert.equal(kept[0].n, 3);

  await s.as(t, 'select public.publish_test($1)', [testId]);
  const { id: aa } = await one(t, "select public.assign_test($1, $2, now() - interval '1 hour', now() + interval '1 day', true, '{}', 'on_submit', true) as id", [testId, c.periods[0].id]);
  const kid = await enrollStudent(s, c.periods[0].code, 'quizzer');
  const { r } = await one(kid, 'select public.start_assessment_attempt($1) as r', [aa]);
  assert.doesNotMatch(JSON.stringify(r), /less dense|sinks|Density/);
  const [, iron] = await ids(single);
  const [a, b] = await ids(multi);
  await s.as(kid, 'select public.save_assessment_answer($1, $2, $3, false)', [r.attempt_id, single, iron]);
  await s.as(kid, 'select public.save_assessment_choices_answer($1, $2, $3::uuid[], false)', [r.attempt_id, multi, [a, b]]);
  await s.as(kid, 'select public.submit_assessment_attempt($1)', [r.attempt_id]);
  const result = async () => (await one(kid, 'select public.get_assessment_result($1) as r', [r.attempt_id])).r;
  assert.doesNotMatch(JSON.stringify(await result()), /less dense|sinks|Density/);
  const canSee = async () => (await s.owner('select private.attempt_answers_shown($1) as ok', [r.attempt_id]))[0].ok;
  assert.equal(await canSee(), false);

  await s.owner("update public.assessment_assignments set opens_at = now() - interval '2 days', closes_at = now() - interval '1 minute' where id = $1", [aa]);
  assert.equal(await canSee(), true);
  const shown = Object.fromEntries((await result()).answers.map((x) => [x.prompt, x]));
  assert.deepEqual([shown['Which floats?'].choice_feedback, shown['Which floats?'].explanation], [{ [iron]: 'Iron sinks.' }, 'Density.']);
  assert.deepEqual(shown['Which float?'].choice_feedback, { [a]: 'Yes, less dense.', [b]: 'Iron sinks.' });
  assert.equal(shown['Left empty'].choice_feedback, null);
  // One the teacher grades: its explanation stays with the teacher.
  assert.deepEqual([typed !== null, shown['Why?'].explanation], [true, null]);
});

test('the class default is the teacher\'s, and starts off', async () => {
  const of = async () => (await s.owner('select answer_feedback as on from public.courses where id = $1', [c.courseId]))[0].on;
  assert.equal(await of(), false);
  await s.as(t, 'select public.save_answer_feedback($1, true)', [c.courseId]);
  assert.equal(await of(), true);
  await rejects(s.as(await createTeacher(s, await createAdmin(s)), 'select public.save_answer_feedback($1, false)', [c.courseId]), '42501');
});
