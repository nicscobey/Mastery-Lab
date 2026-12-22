// Number answers, N2 (docs/number-and-picture-questions-design.md, Part 1;
// docs/review/number-answers-2.md): number questions in quizzes and tests.
// The teacher writes one in the test builder or draws them from a skill; a
// student saves a typed answer (a choice for a number question, and the
// reverse, is refused; so is what can't be read); grading uses the same
// check as practice; the review shows the typed answer, the part that was
// off and the right answer only once answers are shown; students never read
// the key; the live view counts typed answers; the results group wrong
// answers by value; a copy of the test keeps the number key. Choice
// questions grade exactly as before.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createObjective, createTeacher, enrollStudent } from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('number-answers-tests');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const rejects = (promise, code) => assert.rejects(promise, (e) => e.code === code, `expected ${code}`);
const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const CHOICES = ['Right', 'Wrong 1', 'Wrong 2', 'Wrong 3'];
const SPEC = { answers: [{ kind: 'percent', written: '0.250', tolerance: '1' }], sig_figs: 3, unit: 'M', unit_aliases: ['mol/L'] };

const start = async (uid, aaId) => (await one(uid, 'select public.start_assessment_attempt($1) as r', [aaId])).r;
const submit = async (uid, attemptId) => (await one(uid, 'select public.submit_assessment_attempt($1) as r', [attemptId])).r;
const saveChoice = (uid, attemptId, questionId, choiceId, flagged = false) =>
  s.as(uid, 'select public.save_assessment_answer($1, $2, $3, $4) as r', [attemptId, questionId, choiceId, flagged]);
const saveTyped = async (uid, attemptId, questionId, typed, unit = null, flagged = false) =>
  (await one(uid, 'select public.save_assessment_number_answer($1, $2, $3, $4, $5) as r', [attemptId, questionId, typed, unit, flagged])).r;
const result = async (uid, attemptId) => (await one(uid, 'select public.get_assessment_result($1) as r', [attemptId])).r;
const rightChoice = async (questionId) =>
  (await s.owner('select correct_choice_id as id from public.question_answer_keys where question_id = $1', [questionId]))[0].id;
const closePeriod = (aaId) =>
  s.owner(`update public.assessment_assignments
              set opens_at = now() - interval '2 hours', closes_at = now() - interval '1 minute' where id = $1`, [aaId]);

/** A teacher, one period of `students`, and a quiz: a choice question (1 point) and a number question (2 points). */
async function setup(students = 1) {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1']);
  const kids = [];
  for (let i = 0; i < students; i += 1) kids.push(await enrollStudent(s, c.periods[0].code, `student ${i + 1}`));
  const { id: testId } = await one(t, "select public.create_test($1, null, 'Molarity quiz', 'quiz') as id", [c.courseId]);
  const { id: choiceQ } = await one(t, 'select public.create_test_question($1, null, $2, $3, 1, null, 1) as id', [testId, 'Pick one', CHOICES]);
  const { id: numberQ } = await one(t, 'select public.create_test_number_question($1, null, $2, $3::jsonb, $4, 2) as id',
    [testId, 'What is the molarity?', JSON.stringify(SPEC), 'n = cV']);
  await s.as(t, 'select public.publish_test($1)', [testId]);
  const { id: aa } = await one(t, `select public.assign_test($1, $2, now() - interval '1 hour', now() + interval '1 day', true, '{}', 'on_submit', true) as id`,
    [testId, c.periods[0].id]);
  return { t, c, kids, testId, choiceQ, numberQ, aa };
}

test('the paper: a number question says so, asks for units, has no choices; the student can\'t read its key', async () => {
  const { kids, choiceQ, numberQ, aa } = await setup();
  const r = await start(kids[0], aa);
  const byId = Object.fromEntries(r.paper.map((q) => [q.question_id, q]));
  assert.equal(byId[numberQ].answer_type, 'number');
  assert.equal(byId[numberQ].asks_unit, true);
  assert.deepEqual(byId[numberQ].choices, []);
  assert.equal(byId[numberQ].typed_answer, null);
  assert.equal(byId[choiceQ].answer_type, 'choice');
  assert.equal(byId[choiceQ].choices.length, 4);
  assert.ok(!JSON.stringify(r).includes('0.250'), 'the right answer is nowhere on the paper');
  for (const table of ['question_number_keys', 'question_number_rules', 'question_answer_keys']) {
    assert.deepEqual(await s.as(kids[0], `select * from public.${table} where question_id = $1`, [numberQ]), [], table);
  }
});

test('saving: a typed number for a number question, a choice for a choice question; anything else is refused', async () => {
  const { kids, choiceQ, numberQ, aa } = await setup();
  const r = await start(kids[0], aa);
  const saved = await saveTyped(kids[0], r.attempt_id, numberQ, '0.25', ' mol/L ');
  assert.equal(saved.saved, true);
  const [row] = await s.owner('select choice_id, typed_answer, typed_unit from public.assessment_answers where attempt_id = $1 and question_id = $2',
    [r.attempt_id, numberQ]);
  assert.deepEqual(row, { choice_id: null, typed_answer: '0.25', typed_unit: 'mol/L' });
  // A choice for the number question, a number for the choice question.
  const anyChoice = await rightChoice(choiceQ);
  await rejects(saveChoice(kids[0], r.attempt_id, numberQ, null), '22023');
  await rejects(saveTyped(kids[0], r.attempt_id, choiceQ, '1'), '22023');
  // Only the plain form the page sends; what can't be read is refused and changes nothing.
  for (const bad of ['.5', '1,250', '6.02 × 10^23', 'NaN', 'abc', '1e401']) {
    await rejects(saveTyped(kids[0], r.attempt_id, numberQ, bad), '22023');
  }
  const [still] = await s.owner('select typed_answer from public.assessment_answers where attempt_id = $1 and question_id = $2', [r.attempt_id, numberQ]);
  assert.equal(still.typed_answer, '0.25');
  // Clearing, and a flag alone.
  await saveTyped(kids[0], r.attempt_id, numberQ, null, 'M', true);
  const [cleared] = await s.owner('select typed_answer, typed_unit, flagged from public.assessment_answers where attempt_id = $1 and question_id = $2',
    [r.attempt_id, numberQ]);
  assert.deepEqual(cleared, { typed_answer: null, typed_unit: null, flagged: true });
  // The choice question still saves its choice as before.
  await saveChoice(kids[0], r.attempt_id, choiceQ, anyChoice);
  // Another student's attempt: refused.
  const { kids: [other] } = await setup();
  await rejects(saveTyped(other, r.attempt_id, numberQ, '0.250'), '42501');
});

test('the live view counts a typed answer as answered', async () => {
  const { t, kids, testId, numberQ, aa } = await setup();
  const r = await start(kids[0], aa);
  await saveTyped(kids[0], r.attempt_id, numberQ, '0.250', 'M');
  const live = (await one(t, 'select public.get_assessment_live($1) as r', [testId])).r;
  const row = JSON.stringify(live).match(/"answered": ?(\d+)/);
  assert.equal(row?.[1], '1');
});

test('grading: the same check as practice; a number item records what was typed, its value and the part that was off', async () => {
  const cases = [
    ['0.250', 'M', true, null],
    ['2.50e-1', 'mol/L', true, null],
    ['0.25', 'M', false, 'sig_figs'],
    ['0.250', 'g', false, 'units'],
    ['0.300', 'M', false, 'number'],
  ];
  const { t, kids, choiceQ, numberQ, aa } = await setup(cases.length + 1);
  for (const [i, [typed, unit, ok, off]] of cases.entries()) {
    const r = await start(kids[i], aa);
    await saveChoice(kids[i], r.attempt_id, choiceQ, await rightChoice(choiceQ));
    await saveTyped(kids[i], r.attempt_id, numberQ, typed, unit);
    await submit(kids[i], r.attempt_id);
    const [sc] = await s.owner('select points_earned::float as p, item_results from public.assessment_attempt_scores where attempt_id = $1', [r.attempt_id]);
    const item = sc.item_results.find((x) => x.question_id === numberQ);
    assert.equal(item.correct, ok, `${typed} ${unit}`);
    assert.equal(item.off_part, off, `${typed} ${unit}`);
    assert.equal(item.typed, typed);
    assert.equal(item.choice_id, null);
    assert.equal(sc.p, ok ? 3 : 1);
    // A choice item's result has exactly the keys it always had.
    assert.deepEqual(Object.keys(sc.item_results.find((x) => x.question_id === choiceQ)).sort(), ['choice_id', 'correct', 'points', 'question_id']);
  }
  // Unanswered: wrong, nothing typed.
  const blank = await start(kids[cases.length], aa);
  await submit(kids[cases.length], blank.attempt_id);
  const [sc] = await s.owner('select item_results from public.assessment_attempt_scores where attempt_id = $1', [blank.attempt_id]);
  const item = sc.item_results.find((x) => x.question_id === numberQ);
  assert.deepEqual([item.correct, item.typed, item.points], [false, null, 0]);

  // Results: answered counts typed answers; the most common wrong answer is grouped by value.
  const [stats] = await s.as(t, `select answered, right_count, top_wrong_value, top_wrong_value_count, top_wrong_choice_id
                                    from public.assessment_item_stats where question_id = $1`, [numberQ]);
  assert.deepEqual(stats, { answered: 5, right_count: 2, top_wrong_value: '0.25', top_wrong_value_count: 2, top_wrong_choice_id: null });
});

test('the review: the typed answer, the part that was off and the right answer, only once answers are shown', async () => {
  const { kids, numberQ, aa } = await setup(2);
  const r = await start(kids[0], aa);
  await saveTyped(kids[0], r.attempt_id, numberQ, '0.25', 'M');
  await submit(kids[0], r.attempt_id);
  const before = await result(kids[0], r.attempt_id);
  assert.equal(before.answers, null);
  assert.ok(!JSON.stringify(before).includes('0.250'), 'no right answer before answers are shown');
  await closePeriod(aa);
  const shown = await result(kids[0], r.attempt_id);
  const item = shown.answers.find((a) => a.answer_type === 'number');
  assert.equal(item.typed_answer, '0.25');
  assert.equal(item.typed_unit, 'M');
  assert.equal(item.off_part, 'sig_figs');
  assert.equal(item.correct, false);
  assert.deepEqual(item.choices, []);
  assert.equal(item.number_answer.written, '0.250');
  assert.equal(item.number_answer.unit, 'M');
  // Only the shown answer: never the window or the other spellings.
  assert.ok(!JSON.stringify(shown).includes('mol/L'));
  assert.ok(!JSON.stringify(shown).includes('0.2475'));
  // Not someone else's.
  await rejects(result(kids[1], r.attempt_id), '42501');
});

test('a random block draws number questions from the skill too; the paper freezes their keys', async () => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1']);
  const kid = await enrollStudent(s, c.periods[0].code);
  const { objectiveId: skill } = await createObjective(s, t, 0, 'Moles', c.courseId);
  const qs = [];
  for (let i = 0; i < 3; i += 1) {
    const { q } = await one(t, 'select public.create_number_question($1, $2, $3::jsonb, null) as q', [skill, `N${i}`, JSON.stringify(SPEC)]);
    await s.as(t, 'select public.activate_question($1)', [q]);
    qs.push(q);
  }
  const { id: testId } = await one(t, "select public.create_test($1, null, 'Draw', 'quiz') as id", [c.courseId]);
  await s.as(t, 'select public.set_test_items($1, $2::jsonb)', [testId, JSON.stringify([{ kind: 'random', objective_id: skill, count: 3, points: 1 }])]);
  await s.as(t, 'select public.publish_test($1)', [testId]);
  const { id: aa } = await one(t, `select public.assign_test($1, $2, now() - interval '1 hour', now() + interval '1 day', true, '{}', 'on_submit', false) as id`,
    [testId, c.periods[0].id]);
  const r = await start(kid, aa);
  assert.deepEqual(r.paper.map((q) => q.question_id).sort(), [...qs].sort());
  assert.ok(r.paper.every((q) => q.answer_type === 'number' && q.choices.length === 0));
  // Issued: the key can't change.
  await rejects(s.as(t, `select public.update_number_question($1, $2, 'N0', $3::jsonb, null)`,
    [qs[0], skill, JSON.stringify({ ...SPEC, sig_figs: null })]), '55000');
});

test('duplicating the quiz copies the test-only number question with its key', async () => {
  const { t, testId, numberQ } = await setup();
  const { id: copy } = await one(t, 'select public.duplicate_assessment($1) as id', [testId]);
  const [q] = await s.owner(`select q.id, q.answer_type, q.copied_from_id from public.assessment_items i join public.questions q on q.id = i.question_id
                               where i.assessment_id = $1 and q.answer_type = 'number'`, [copy]);
  assert.equal(q.copied_from_id, numberQ);
  const keys = await s.as(t, 'select written, tolerance_kind from public.question_number_keys where question_id = $1', [q.id]);
  assert.deepEqual(keys, [{ written: '0.250', tolerance_kind: 'percent' }]);
  const [rules] = await s.as(t, 'select sig_figs, unit, unit_aliases from public.question_number_rules where question_id = $1', [q.id]);
  assert.deepEqual(rules, { sig_figs: 3, unit: 'M', unit_aliases: ['mol/L'] });
  // One key row each, as for any question.
  const [{ n }] = await s.owner('select count(*)::int as n from public.question_answer_keys where question_id = $1', [q.id]);
  assert.equal(n, 1);
});

test('the test builder: a number question with a bad key is refused in plain words; another teacher\'s test is refused', async () => {
  const { t, testId } = await setup();
  const bad = { ...SPEC, answers: [{ kind: 'percent', written: 'abc', tolerance: '1' }] };
  await rejects(s.as(t, 'select public.create_test_number_question($1, null, $2, $3::jsonb, null, 1)', [testId, 'Q', JSON.stringify(bad)]), '22023');
  const t2 = await createTeacher(s, admin);
  await rejects(s.as(t2, 'select public.create_test_number_question($1, null, $2, $3::jsonb, null, 1)', [testId, 'Q', JSON.stringify(SPEC)]), '42501');
});

test('printing: a number question prints with no choices, and its key stays the teacher\'s', async () => {
  const { t, kids, testId, numberQ } = await setup();
  const { id: setId } = await one(t, "select public.create_print_set($1, 'versions', 2, '{}'::jsonb) as id", [testId]);
  const versions = await s.as(t, 'select number, paper from public.print_versions where set_id = $1 order by number', [setId]);
  assert.equal(versions.length, 2);
  for (const v of versions) {
    const entry = v.paper.find((e) => e.question_id === numberQ);
    assert.ok(entry, 'the number question is on every version');
    assert.ok(entry.choices === null || entry.choices.length === 0);
  }
  assert.deepEqual(await s.as(kids[0], 'select * from public.print_versions where set_id = $1', [setId]), []);
});
