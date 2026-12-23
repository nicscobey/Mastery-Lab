// Accept an answer after a test (docs/review/question-types.md, part 3):
// every submitted paper with that answer is scored again for that question
// only, tests in progress and later ones count it, taking it back puts the
// scores back, hand-set scores stay, and only the question's teacher can.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { createAdmin, createAssignment, createCourse, createObjective, createPublishedReview, createTeacher, enrollStudent } from './lib/fixtures.mjs';

let s;
let t;
let c;
before(async () => {
  s = await Session.open('accept-answers');
  t = await createTeacher(s, await createAdmin(s));
  c = await createCourse(s, t, 'Chem', ['P1', 'P2']);
});
after(async () => {
  await s.close();
});

const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const rejects = (promise, code, message) =>
  assert.rejects(promise, (e) => (assert.equal(e.code, code, e.message), !message || message.test(e.message)));

const BLANKS = [
  { kind: 'typed', answers: ['sodium bicarbonate'], rule: 'exact', match_case: false },
  { kind: 'dropdown', options: ['base', 'acid'], correct: 1 },
];
const NUMBER = { answers: [{ kind: 'exact', written: '0.250' }], sig_figs: 3, unit: 'L', unit_aliases: [] };

async function quiz({ parts = true, share = '0' } = {}) {
  const { id: testId } = await one(t, "select public.create_test($1, null, 'Quiz', 'quiz') as id", [c.courseId]);
  const { id: blanks } = await one(t, "select public.create_test_blanks_question($1, null, 'NaHCO3 is [blank 1], a [blank 2].', $2::jsonb, null, 2) as id", [testId, JSON.stringify(BLANKS)]);
  const { id: num } = await one(t, "select public.create_test_number_question($1, null, 'Volume?', $2::jsonb, null, 2) as id", [testId, JSON.stringify({ ...NUMBER, part_percent: share })]);
  if (!parts) await s.as(t, 'select public.set_question_part_points($1, false)', [blanks]);
  await s.as(t, 'select public.publish_test($1)', [testId]);
  const periods = [];
  for (const p of c.periods) {
    const { id } = await one(t, "select public.assign_test($1, $2, now() - interval '1 hour', now() + interval '1 day', true, '{}', 'on_submit', true) as id", [testId, p.id]);
    periods.push(id);
  }
  return { testId, blanks, num, periods };
}

async function open(q, period = 0) {
  const kid = await enrollStudent(s, c.periods[period].code, 'kid');
  const { r } = await one(kid, 'select public.start_assessment_attempt($1) as r', [q.periods[period]]);
  return { kid, attempt: r.attempt_id };
}
async function answer(q, { kid, attempt }, blanks, number) {
  if (blanks) await s.as(kid, 'select public.save_assessment_blanks_answer($1, $2, $3::text[], false)', [attempt, q.blanks, blanks]);
  if (number) await s.as(kid, 'select public.save_assessment_number_answer($1, $2, $3, $4, false)', [attempt, q.num, ...number]);
}
const handIn = (p) => s.as(p.kid, 'select public.submit_assessment_attempt($1)', [p.attempt]);
async function sit(q, blanks, number, period = 0) {
  const p = await open(q, period);
  await answer(q, p, blanks, number);
  await handIn(p);
  return p;
}
const accept = async (question, position, text, unit = null, on = true, uid = t) =>
  (await one(uid, 'select public.accept_test_answer($1, $2, $3, $4, $5) as r', [question, position, text, unit, on])).r;
const score = async (p) => {
  const [r] = await s.owner('select points_earned::float as pts, score_percent::float as pct, item_results as items from public.assessment_attempt_scores where attempt_id = $1', [p.attempt]);
  return r;
};
const pts = async (...papers) => Promise.all(papers.map(async (p) => (await score(p)).pts));

test('blanks: both periods are scored again, hand-set scores stay, and taking it back puts everything back', async () => {
  const q = await quiz();
  const a = await sit(q, ['Sodium hydrogen  carbonate', 'base'], ['0.250', 'L']);
  const b = await sit(q, ['sodium hydrogen carbonate', 'acid'], ['0.3', 'L'], 1);
  const byHand = await sit(q, ['sodium hydrogen carbonate', 'base'], null);
  const wrong = await sit(q, ['baking soda', 'base'], null);
  const right = await sit(q, ['sodium bicarbonate', 'base'], null);
  await s.as(t, "select public.override_test_score($1, 90, 'Extra')", [byHand.attempt]);
  const before = await Promise.all([a, b, byHand, wrong, right].map(score));

  const list = async () => (await s.as(t, 'select * from public.test_wrong_answers($1, $2)', [q.testId, q.blanks])).map((r) => [r.position, r.answer.toLowerCase(), r.students, r.accepted]);
  assert.deepEqual(await list(), [[1, 'sodium hydrogen carbonate', 3, false], [1, 'baking soda', 1, false]]);

  assert.deepEqual(await accept(q.blanks, 1, 'sodium hydrogen carbonate'), { students: 2, points: 1, by_hand: 1 });
  assert.deepEqual(await pts(a, b, byHand, wrong, right), [4, 1, 2, 1, 2]);
  assert.equal((await score(a)).pct, 100);
  const [mark] = await s.owner('select score_percent::float as pct from private.test_attempt_score($1)', [byHand.attempt]);
  assert.equal(mark.pct, 90);
  assert.deepEqual(await list(), [[1, 'sodium hydrogen carbonate', 3, true], [1, 'baking soda', 1, false]]);
  assert.deepEqual(await accept(q.blanks, 1, 'SODIUM hydrogen carbonate'), { students: 0, points: null, by_hand: 0 }, 'accepted once');

  assert.deepEqual(await accept(q.blanks, 1, 'sodium hydrogen carbonate', null, false), { students: 2, points: 1, by_hand: 1 });
  assert.deepEqual(await Promise.all([a, b, byHand, wrong, right].map(score)), before);
});

test('partial points off: an accepted blank earns only when the rest are right', async () => {
  const q = await quiz({ parts: false });
  const a = await sit(q, ['soda', 'base'], null);
  const b = await sit(q, ['soda', 'acid'], null);
  assert.deepEqual(await accept(q.blanks, 1, 'soda'), { students: 1, points: 2, by_hand: 0 });
  assert.deepEqual(await pts(a, b), [2, 0]);
});

test('number: the same value and unit however it was typed; the share comes back when it is taken back', async () => {
  const q = await quiz({ share: '50' });
  const a = await sit(q, null, ['0.25', 'L']);
  const b = await sit(q, null, ['2.5e-1', 'L']);
  const other = await sit(q, null, ['0.26', 'L']);
  assert.deepEqual(await pts(a, b, other), [1, 1, 0]);
  const list = await s.as(t, 'select * from public.test_wrong_answers($1, $2)', [q.testId, q.num]);
  assert.deepEqual(list.map((r) => [r.position, r.unit, r.students]), [[0, 'L', 2], [0, 'L', 1]]);
  assert.deepEqual(await accept(q.num, 0, '0.25', 'L'), { students: 2, points: 1, by_hand: 0 });
  assert.deepEqual(await pts(a, b, other), [2, 2, 0]);
  const late = await sit(q, null, ['0.25', 'L']);
  assert.deepEqual(await pts(late), [2]);
  await accept(q.num, 0, '0.25', 'L', false);
  assert.deepEqual(await pts(a, b, other, late), [1, 1, 0, 1]);
});

test('a test still being taken counts it when it is handed in, and taking it back works there too', async () => {
  const q = await quiz();
  const p = await open(q);
  await answer(q, p, ['soda', 'base'], ['7', 'g']);
  assert.deepEqual(await accept(q.blanks, 1, 'soda'), { students: 0, points: null, by_hand: 0 });
  await accept(q.num, 0, '7', 'g');
  await handIn(p);
  assert.deepEqual(await pts(p), [4]);
  await accept(q.blanks, 1, 'soda', null, false);
  await accept(q.num, 0, '7', 'g', false);
  assert.deepEqual(await pts(p), [1]);
});

test('copies get accepted answers as ordinary right answers', async () => {
  const q = await quiz();
  await accept(q.blanks, 1, 'soda');
  await accept(q.num, 0, '0.300', 'L');
  await accept(q.num, 0, '0.250', 'litros');
  const { id: copy } = await one(t, 'select public.duplicate_assessment($1) as id', [q.testId]);
  const ids = await s.owner('select q.id, q.answer_type from public.assessment_items i join public.questions q on q.id = i.question_id where i.assessment_id = $1', [copy]);
  const of = (type) => ids.find((x) => x.answer_type === type).id;
  assert.notEqual(of('blanks'), q.blanks);
  const [key] = await s.owner('select answers from public.question_blank_keys where question_id = $1 and position = 1', [of('blanks')]);
  assert.deepEqual(key.answers, ['sodium bicarbonate', 'soda']);
  const numbers = await s.owner('select written from public.question_number_keys where question_id = $1 order by position', [of('number')]);
  assert.deepEqual(numbers.map((n) => n.written), ['0.250', '0.300']);
  const [rules] = await s.owner('select unit_aliases from public.question_number_rules where question_id = $1', [of('number')]);
  assert.deepEqual(rules.unit_aliases, ['litros']);
});

test('refused: a menu, another teacher, a student; stored scores still can not be edited', async () => {
  const q = await quiz();
  const p = await sit(q, ['soda', 'acid'], null);
  await rejects(accept(q.blanks, 2, 'acid'), '22023', /only typed answers/);
  await rejects(accept(q.blanks, 1, '  '), '22023');
  await rejects(accept(q.num, 0, 'lots'), '22023', /read as a number/);
  const other = await createTeacher(s, await createAdmin(s));
  await rejects(accept(q.blanks, 1, 'soda', null, true, other), '42501');
  await rejects(accept(q.blanks, 1, 'soda', null, true, p.kid), '42501');
  await rejects(s.as(other, 'select * from public.test_wrong_answers($1, $2)', [q.testId, q.blanks]), '42501');
  await accept(q.blanks, 1, 'soda');
  assert.deepEqual(await s.as(p.kid, 'select * from public.question_accepted_answers'), []);
  await rejects(s.owner('update public.assessment_attempt_scores set points_earned = 4 where attempt_id = $1', [p.attempt]), '55000');
});

test('practice: looking back shows the marks given then; from then on the accepted answer is right', async () => {
  const { objectiveId } = await createObjective(s, t, 0, 'Names', c.courseId);
  for (let i = 0; i < 12; i += 1) {
    const { q } = await one(t, "select public.create_blanks_question($1, 'It is [blank 1].', $2::jsonb, null) as q", [objectiveId, JSON.stringify([BLANKS[0]])]);
    await s.as(t, 'select public.activate_question($1)', [q]);
  }
  const reviewId = await createPublishedReview(s, t, [objectiveId], 'P', c.courseId);
  const assignmentId = await createAssignment(s, t, { reviewId, classId: c.periods[0].id });
  const kid = await enrollStudent(s, c.periods[0].code, 'kid');
  const { r: a } = await one(kid, 'select public.start_attempt($1) as r', [assignmentId]);
  const { r: card } = await one(kid, "select public.next_card($1) as r", [a.attempt_id]);
  const item = card.item_id;
  await s.as(kid, 'select public.submit_blanks_response($1, $2::text[])', [item, ['soda']]);
  const [{ question_id: q }] = await s.owner('select question_id from public.attempt_items where id = $1', [item]);
  await accept(q, 1, 'soda');
  const [row] = await s.owner('select private.attempt_payload($1, false) as p', [a.attempt_id]);
  const back = row.p.items.find((x) => x.item_id === item);
  assert.deepEqual([back.is_correct, back.blank_results], [false, [false]]);
  const [now] = await s.owner("select is_correct from private.check_blanks_answer($1, array['Soda'])", [q]);
  assert.equal(now.is_correct, true);
});
