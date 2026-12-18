// 2 Hard questions right among the last 10 (docs/game-mode-path-rule-design.md,
// migration 20270104120000). Built but switched off: the first tests prove
// nothing changes while it's off; the rest turn it on here, for this database.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import {
  answer, createAdmin, createAssignment, createCourse, createObjective, createPublishedReview, createTeacher,
  enrollStudent, masteryMismatches, startAttempt,
} from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('hard-cards');
  admin = await createAdmin(s);
});
after(async () => {
  await ruleOn(1);
  await s.close();
});

const ruleOn = (n) =>
  s.owner(`create or replace function private.practice_rule_for(p_class_id uuid) returns smallint
             language sql stable set search_path = '' as $$ select ${n}::smallint $$`);
const label = (t, q, d) => s.as(t, 'select public.set_question_difficulty($1, $2)', [q, d]);
const deal = async (student, attemptId, path) =>
  (await s.as(student, 'select public.next_card($1, $2) as c', [attemptId, path]))[0].c;
const isHard = async (itemId) => (await s.owner('select counts_as_hard as h from public.attempt_items where id = $1', [itemId]))[0].h;
const level = async (assignmentId, student) =>
  (await s.owner(`select distinct_answered as answered, window_correct as correct, hard_correct as hard, hard_required as need, is_mastered as proficient
                    from public.objective_mastery where assignment_id = $1 and student_id = $2 order by objective_id`, [assignmentId, student]))[0];
// Answers one card on each path, right (R) or wrong (W): 'hR', 'eW', …
async function play(student, assignmentId, cards) {
  const { attempt_id: attempt } = await startAttempt(s, student, assignmentId);
  for (const c of cards) {
    const card = await deal(student, attempt, c[0] === 'h' ? 'hard' : 'easy');
    assert.equal(await isHard(card.item_id), c[0] === 'h', `dealt the ${c[0] === 'h' ? 'Hard' : 'Easy'} kind`);
    await answer(s, student, card.item_id, c[1] === 'R');
  }
}
const times = (n, c) => Array(n).fill(c);
const kept = async (assignmentId, student) =>
  (await s.owner(`select hard_correct as hard, is_mastered as proficient, hard_kept as kept
                    from public.objective_mastery where assignment_id = $1 and student_id = $2`, [assignmentId, student]))[0];

async function setup({ questions = 24, hard = 12, rule = 2, periods = ['P1'] } = {}) {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', periods);
  const { objectiveId, questionIds } = await createObjective(s, t, questions, 'Moles', c.courseId);
  for (const q of questionIds.slice(0, hard)) await label(t, q, 'hard');
  const reviewId = await createPublishedReview(s, t, [objectiveId], 'Moles practice', c.courseId);
  await ruleOn(rule);
  const a = await createAssignment(s, t, { reviewId, classId: c.periods[0].id });
  await ruleOn(1);
  const student = await enrollStudent(s, c.periods[0].code);
  return { t, c, objectiveId, questionIds, reviewId, a, student, code: c.periods[0].code };
}
const required = async (a) => (await s.owner('select hard_required as n from public.assignment_objectives where assignment_id = $1', [a]))[0].n;

// ---------------------------------------------------------------------------
// Switched off (as it ships)

test('off: every new practice is on today\'s rule, needs no Hard card, and deals none that count as Hard', async () => {
  const { a, student } = await setup({ rule: 1 });
  const [{ v }] = await s.owner('select mastery_method_version as v from public.assignments where id = $1', [a]);
  assert.deepEqual([v, await required(a)], [1, 0]);
  const { attempt_id: attempt } = await startAttempt(s, student, a);
  for (let i = 0; i < 10; i += 1) {
    const card = await deal(student, attempt, 'hard');
    assert.equal(await isHard(card.item_id), false);
    await answer(s, student, card.item_id, true);
  }
  assert.deepEqual(await level(a, student), { answered: 10, correct: 10, hard: 0, need: 0, proficient: true });
});

// The rule worked out again from scratch, to compare with the database.
// `was`: Proficient just before the newest answer. A right answer never costs
// Proficient, so then the Hard count doesn't matter (only a wrong one can).
function model(answers, { needHard, was = false }) {
  const newest = new Map();
  answers.forEach((x, i) => newest.set(x.q, { ...x, i }));
  const list = [...newest.values()].sort((x, y) => y.i - x.i);
  const ten = list.slice(0, 10).filter((x) => x.ok);
  const base = list.length >= 10 && ten.length >= 9 && list.slice(0, 5).filter((x) => x.ok).length >= 4;
  const kept = was && answers.at(-1).ok;
  return base && (ten.filter((x) => x.hard).length >= needHard || kept);
}

for (const rule of [1, 2]) {
  test(`version ${rule}: 90 random answers agree with the rule worked out separately, answer by answer`, async () => {
    const { a, student } = await setup({ rule, questions: 14, hard: 5 });
    const { attempt_id: attempt } = await startAttempt(s, student, a);
    const given = [];
    let flips = 0;
    let was = false;
    for (let i = 0; i < 90; i += 1) {
      const card = await deal(student, attempt, [null, 'easy', 'hard'][(i * 7) % 3]);
      const ok = i % 29 < 20 || i % 3 === 0;
      const r = await answer(s, student, card.item_id, ok);
      const [{ q, hard }] = await s.owner('select question_id as q, counts_as_hard as hard from public.attempt_items where id = $1', [card.item_id]);
      given.push({ q, hard, ok });
      const expected = model(given, { needHard: rule === 2 ? 2 : 0, was });
      assert.equal(r.objective.is_mastered, expected, `answer ${i + 1}`);
      if (expected !== was) flips += 1;
      was = expected;
    }
    assert.ok(flips >= 2, `Proficient was reached and lost (${flips} changes)`);
    assert.deepEqual(await masteryMismatches(s, a, student), []);
    if (rule === 1) assert.equal((await kept(a, student)).kept, false, 'today\'s rule never keeps anything');
  });
}

test('a practice\'s rule can\'t be changed once it exists, and changing the switch doesn\'t touch it', async () => {
  const { a, student } = await setup({ rule: 1 });
  await ruleOn(2);
  try {
    await assert.rejects(s.owner('update public.assignments set mastery_method_version = 2 where id = $1', [a]));
    const { attempt_id: attempt } = await startAttempt(s, student, a);
    for (let i = 0; i < 10; i += 1) await answer(s, student, (await deal(student, attempt, 'easy')).item_id, true);
    assert.equal((await level(a, student)).proficient, true, 'still today\'s rule');
  } finally {
    await ruleOn(1);
  }
});

// ---------------------------------------------------------------------------
// Switched on

test('10 right with 0, 1 and 2 Hard: only 2 is Proficient', async () => {
  for (const [hard, proficient] of [[0, false], [1, false], [2, true]]) {
    const { a, student } = await setup();
    await play(student, a, [...times(hard, 'hR'), ...times(10 - hard, 'eR')]);
    assert.deepEqual(await level(a, student), { answered: 10, correct: 10, hard, need: 2, proficient }, `${hard} Hard`);
    assert.deepEqual(await masteryMismatches(s, a, student), []);
  }
});

test('a wrong Hard answer doesn\'t count toward the 2', async () => {
  const { a, student } = await setup();
  await play(student, a, ['hW', 'hR', ...times(8, 'eR')]);
  assert.deepEqual(await level(a, student), { answered: 10, correct: 9, hard: 1, need: 2, proficient: false });
});

// Nic, 2026-12-17 (question 6): a right answer never costs Proficient.
test('Hard cards pushed out of the last 10 by Easy ones answered right: Proficient stays', async () => {
  const { a, student } = await setup();
  await play(student, a, ['hR', 'hR', ...times(8, 'eR')]);
  assert.deepEqual(await kept(a, student), { hard: 2, proficient: true, kept: false });
  // The two Hard ones were the first of the ten: one more Easy right pushes one out.
  await play(student, a, ['eR']);
  assert.deepEqual(await kept(a, student), { hard: 1, proficient: true, kept: true });
  assert.deepEqual(await masteryMismatches(s, a, student), []);
  // Many more Easy rights: no Hard left in the last 10, still Proficient.
  await play(student, a, times(12, 'eR'));
  assert.deepEqual(await kept(a, student), { hard: 0, proficient: true, kept: true });
  assert.deepEqual(await masteryMismatches(s, a, student), []);
});

test('kept by right answers, then a wrong one: Proficient goes, and 2 Hard right are needed again', async () => {
  const { a, student } = await setup();
  await play(student, a, ['hR', 'hR', ...times(8, 'eR'), ...times(10, 'eR')]);
  assert.deepEqual(await kept(a, student), { hard: 0, proficient: true, kept: true });
  // Still 9 of the last 10 right, but the answer was wrong: the full rule again.
  await play(student, a, ['eW']);
  assert.deepEqual(await kept(a, student), { hard: 0, proficient: false, kept: false });
  await play(student, a, ['hR']);
  assert.deepEqual(await kept(a, student), { hard: 1, proficient: false, kept: false }, 'one Hard right is not enough');
  await play(student, a, ['hR']);
  assert.deepEqual(await kept(a, student), { hard: 2, proficient: true, kept: false });
  assert.deepEqual(await masteryMismatches(s, a, student), []);
});

test('a wrong answer while the 2 Hard are still in the last 10 changes nothing about Hard', async () => {
  const { a, student } = await setup();
  await play(student, a, [...times(8, 'eR'), 'hR', 'hR']);
  await play(student, a, ['eW']);
  assert.deepEqual(await kept(a, student), { hard: 2, proficient: true, kept: false });
});

test('relabeling a question never changes an answer already given', async () => {
  const { t, a, student, questionIds } = await setup();
  await play(student, a, ['hR', 'hR', ...times(8, 'eR')]);
  for (const q of questionIds.slice(0, 8)) await label(t, q, 'easy');
  await play(student, a, ['hR']);
  assert.deepEqual((await level(a, student)).hard, 2, 'cards keep what they counted as: one of the two, plus the new one');
  assert.deepEqual(await masteryMismatches(s, a, student), []);
});

test('fewer than 4 Hard questions when assigned: the skill keeps today\'s rule, even if more are added later', async () => {
  const { t, a, student, questionIds } = await setup({ hard: 3 });
  assert.equal(await required(a), 0);
  for (const q of questionIds.slice(3, 8)) await label(t, q, 'hard');
  assert.equal(await required(a), 0);
  await play(student, a, times(10, 'eR'));
  assert.deepEqual(await level(a, student), { answered: 10, correct: 10, hard: 0, need: 0, proficient: true });
});

test('down to 1 Hard question: the requirement is dropped from the next answer on, for good', async () => {
  const { t, a, student, questionIds } = await setup({ hard: 4 });
  await play(student, a, times(10, 'eR'));
  for (const q of questionIds.slice(0, 2)) await s.as(t, 'select public.archive_question($1)', [q]);
  await play(student, a, ['eR']);
  assert.equal((await level(a, student)).proficient, false, '2 Hard ones are still there');
  await s.as(t, 'select public.archive_question($1)', [questionIds[2]]);
  assert.equal((await level(a, student)).proficient, false, 'a level already worked out isn\'t changed behind their back');
  await play(student, a, ['eR']);
  assert.deepEqual(await level(a, student), { answered: 12, correct: 10, hard: 0, need: 0, proficient: true });
  for (const q of questionIds.slice(10, 16)) await label(t, q, 'hard');
  await play(student, a, ['eR']);
  assert.equal((await level(a, student)).proficient, true, 'it never comes back');
  assert.deepEqual(await masteryMismatches(s, a, student), [], 'the kept snapshots still agree');
});

test('a skill with no Hard questions: picking Hard deals the other kind, which counts as Easy', async () => {
  const { a, student } = await setup({ hard: 0 });
  const { attempt_id: attempt } = await startAttempt(s, student, a);
  const card = await deal(student, attempt, 'hard');
  assert.equal(await isHard(card.item_id), false);
});

test('no choice made: cards come mixed, and Hard ones still count', async () => {
  const { a, student } = await setup({ questions: 12, hard: 6 });
  const { attempt_id: attempt } = await startAttempt(s, student, a);
  const kinds = [];
  for (let i = 0; i < 12; i += 1) {
    const card = await deal(student, attempt, null);
    kinds.push(await isHard(card.item_id));
    await answer(s, student, card.item_id, true);
  }
  assert.equal(kinds.filter(Boolean).length, 6);
});

test('Fluent counts only Hard cards on the new rule', async () => {
  const fluency = async (student, a) =>
    (await s.as(student, 'select qualifying_repeats::int as n from public.student_objective_fluency where assignment_id = $1', [a]))[0].n;
  const { a, student } = await setup({ questions: 12, hard: 4 });
  await play(student, a, times(16, 'eR')); // 8 Easy questions, each twice
  assert.equal(await fluency(student, a), 0);
  await s.begin();
  try {
    // The same answers on today's rule would count.
    await s.query('alter table public.assignments disable trigger assignments_immutable');
    await s.query('update public.assignments set mastery_method_version = 1 where id = $1', [a]);
    const [{ n }] = await s.query('select qualifying_repeats::int as n from public.student_objective_fluency where assignment_id = $1 and student_id = $2', [a, student]);
    assert.ok(n > 0, `${n}`);
  } finally {
    await s.rollback();
  }
});

test('a student can\'t see which questions are Hard before a card is dealt, set it, or ask for anything else', async () => {
  const { t, a, student, questionIds } = await setup();
  assert.deepEqual(await s.as(student, 'select difficulty from public.questions where id = $1', [questionIds[0]]), []);
  await assert.rejects(label(student, questionIds[0], 'easy'), /permission|not permitted|role/);
  const other = await createTeacher(s, admin);
  await assert.rejects(label(other, questionIds[0], 'easy'), (e) => e.code === '42501');
  await assert.rejects(label(t, questionIds[0], 'medium'), /choose Easy or Hard/);
  const { attempt_id: attempt } = await startAttempt(s, student, a);
  await assert.rejects(deal(student, attempt, 'fluent'), /choose Easy or Hard/);
  const card = await deal(student, attempt, 'hard');
  assert.ok(!JSON.stringify(card).includes('difficulty'));
  assert.equal((await deal(student, attempt, 'easy')).item_id, card.item_id, 'the card on screen can\'t be swapped for an easier one');
  await assert.rejects(s.as(student, 'update public.attempt_items set counts_as_hard = true where id = $1', [card.item_id]), /permission denied/);
  await assert.rejects(s.owner('update public.attempt_items set counts_as_hard = true where id = $1', [card.item_id]));
});

test('a copied or revised question keeps its label; the label can be cleared', async () => {
  const { t, questionIds } = await setup();
  const [{ id }] = await s.as(t, 'select public.duplicate_question($1) as id', [questionIds[0]]);
  const of = async (q) => (await s.owner('select difficulty, difficulty_source from public.questions where id = $1', [q]))[0];
  assert.deepEqual(await of(id), { difficulty: 'hard', difficulty_source: 'teacher' });
  await label(t, questionIds[0], null);
  assert.deepEqual(await of(questionIds[0]), { difficulty: null, difficulty_source: null });
});

test('changing period between the two rules: each practice uses its own rule', async () => {
  const { t, c, reviewId, a, student } = await setup({ periods: ['P1', 'P2'] });
  const a2 = await createAssignment(s, t, { reviewId, classId: c.periods[1].id }); // today's rule
  await play(student, a, times(10, 'eR'));
  assert.equal((await level(a, student)).proficient, false);
  await s.as(t, 'select public.move_student_period($1, $2, $3)', [student, c.periods[0].id, c.periods[1].id]);
  assert.deepEqual(await level(a2, student), { answered: 10, correct: 10, hard: 0, need: 0, proficient: true });
});

test('a practice\'s skills still can\'t be edited', async () => {
  const { a } = await setup();
  await assert.rejects(s.owner('update public.assignment_objectives set hard_required = 0 where assignment_id = $1', [a]), /immutable/);
  await assert.rejects(s.owner('update public.assignment_objectives set position = 9, hard_waived_at = now() where assignment_id = $1', [a]), /immutable/);
});
