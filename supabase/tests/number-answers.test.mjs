// Number answers, N1 (docs/number-and-picture-questions-design.md, Part 1;
// docs/review/number-answers.md): the check matches lib/number-answer.ts on
// one shared table of cases; teachers write number questions; a student
// answers in practice (the hints, the answer shown), can't read the key
// before or after answering, and a direct call gets exactly what the page
// gets; a choice for a number question (and the reverse) is refused; an
// unreadable answer is refused and never counted; issued keys are frozen.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Session } from './lib/db.mjs';
import {
  createAdmin, createAssignment, createClass, createObjective, createPublishedReview, createTeacher,
  dealCard, enrollStudent, startAttempt,
} from './lib/fixtures.mjs';

const cases = JSON.parse(readFileSync(new URL('../../lib/test/number-answer-cases.json', import.meta.url), 'utf8'));

let s;
before(async () => {
  s = await Session.open('number-answers');
});
after(async () => {
  await s.close();
});

const rejects = (promise, code) => assert.rejects(promise, (e) => e.code === code, `expected ${code}`);
const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];

// The spec as the database reads it back (number_spec): the written form is the value.
const dbSpec = (spec) => ({
  ...spec,
  answers: spec.answers.map((a) => (a.kind === 'range' ? a : { ...a, value: a.written })),
});

test('the check: the same results as lib/number-answer.ts on the shared cases', async () => {
  for (const [plain, n] of cases.sigFigs) {
    const [{ v }] = await s.owner('select private.number_sig_figs($1) as v', [plain]);
    assert.equal(v, n, `sig figs of ${plain}`);
  }
  for (const group of cases.check) {
    for (const [plain, unit, ok, off] of group.cases) {
      const [r] = await s.owner('select * from private.check_number_spec($1::jsonb, $2, $3)', [JSON.stringify(dbSpec(group.spec)), plain, unit]);
      assert.deepEqual([r.is_correct, r.off_part], [ok, off], `${plain} ${unit ?? ''} against ${JSON.stringify(group.spec.answers)}`);
    }
  }
  // Everything the reader turns out is accepted; what isn't the plain form is refused.
  for (const r of cases.read.filter((x) => x.plain !== null)) {
    const [{ v }] = await s.owner('select private.number_value($1) is not null as v', [r.plain]);
    assert.equal(v, true, r.plain);
  }
  for (const bad of ['.5', '1,250', '6.02 × 10^23', '1e401', 'NaN', '0x10', '1e', '--1', '']) {
    await rejects(s.owner("select * from private.check_number_spec('{\"answers\":[{\"kind\":\"exact\",\"value\":\"1\"}]}', $1, null)", [bad]), '22023');
  }
});

/** A teacher, a period, a skill of 10 number questions (0.250 M within 1%, 3 sig figs, unit M or mol/L), practice assigned. */
async function numberCourse() {
  const admin = await createAdmin(s);
  const teacher = await createTeacher(s, admin);
  const { classId, code } = await createClass(s, teacher);
  const { objectiveId } = await createObjective(s, teacher, 0, 'Molarity');
  const spec = { answers: [{ kind: 'percent', written: '0.250', tolerance: '1' }], sig_figs: 3, unit: 'M', unit_aliases: ['mol/L'] };
  const questions = [];
  for (let i = 1; i <= 10; i += 1) {
    const { q } = await one(teacher, 'select public.create_number_question($1, $2, $3::jsonb, $4) as q', [objectiveId, `Molarity ${i}?`, JSON.stringify(spec), 'n = cV']);
    await s.as(teacher, 'select public.activate_question($1)', [q]);
    questions.push(q);
  }
  const reviewId = await createPublishedReview(s, teacher, [objectiveId]);
  const assignmentId = await createAssignment(s, teacher, { reviewId, classId });
  const student = await enrollStudent(s, code);
  return { teacher, classId, code, objectiveId, questions, assignmentId, student, spec };
}

test('teachers: a number question saves with its key; bad keys are refused in plain words; the key is the teacher\'s alone', async () => {
  const c = await numberCourse();
  const q = c.questions[0];
  const keys = await s.as(c.teacher, 'select written, tolerance_kind, tolerance from public.question_number_keys where question_id = $1', [q]);
  assert.deepEqual(keys.map((k) => [k.written, k.tolerance_kind, Number(k.tolerance)]), [['0.250', 'percent', 1]]);
  const [rules] = await s.as(c.teacher, 'select sig_figs, unit, unit_aliases from public.question_number_rules where question_id = $1', [q]);
  assert.deepEqual(rules, { sig_figs: 3, unit: 'M', unit_aliases: ['mol/L'] });
  const [{ answer_type }] = await s.as(c.teacher, 'select answer_type from public.questions where id = $1', [q]);
  assert.equal(answer_type, 'number');

  // Refused: no answers, an unreadable number, a range the wrong way round, sig figs out of range.
  const bad = [
    { answers: [] },
    { answers: [{ kind: 'exact', written: 'twelve' }] },
    { answers: [{ kind: 'range', low: '3', high: '2' }] },
    { answers: [{ kind: 'percent', written: '1', tolerance: '-1' }] },
    { answers: [{ kind: 'exact', written: '1' }], sig_figs: 0 },
  ];
  for (const spec of bad) {
    await rejects(s.as(c.teacher, 'select public.create_number_question($1, $2, $3::jsonb, null)', [c.objectiveId, 'Bad', JSON.stringify(spec)]), '22023');
  }

  // Another teacher and the student can't read the key or the rules.
  const other = await createTeacher(s, await createAdmin(s));
  for (const who of [other, c.student]) {
    assert.equal((await s.as(who, 'select * from public.question_number_keys where question_id = $1', [q])).length, 0);
    assert.equal((await s.as(who, 'select * from public.question_number_rules where question_id = $1', [q])).length, 0);
    assert.equal((await s.as(who, 'select * from public.question_answer_keys where question_id = $1', [q])).length, 0);
  }
  await rejects(s.as(other, 'select public.update_number_question($1, $2, $3, $4::jsonb, null)', [q, c.objectiveId, 'Mine', JSON.stringify(c.spec)]), '42501');

  // Duplicate copies the type and key; a draft can switch type both ways.
  const { d } = await one(c.teacher, 'select public.duplicate_question($1) as d', [q]);
  const [copy] = await s.as(c.teacher, 'select answer_type from public.questions where id = $1', [d]);
  assert.equal(copy.answer_type, 'number');
  assert.equal((await s.as(c.teacher, 'select * from public.question_number_keys where question_id = $1', [d])).length, 1);
  await s.as(c.teacher, "select public.update_question($1, $2, 'Now a choice', array['A','B'], 1, null)", [d, c.objectiveId]);
  assert.equal((await one(c.teacher, 'select answer_type from public.questions where id = $1', [d])).answer_type, 'choice');
  assert.equal((await s.as(c.teacher, 'select * from public.question_number_keys where question_id = $1', [d])).length, 0);
  await s.as(c.teacher, 'select public.update_number_question($1, $2, $3, $4::jsonb, null)', [d, c.objectiveId, 'A number again', JSON.stringify(c.spec)]);
  assert.equal((await s.as(c.teacher, 'select * from public.question_choices where question_id = $1', [d])).length, 0);
  await s.as(c.teacher, 'select public.delete_question($1)', [d]);
});

test('practice: the hints in order, the answer shown, the same result for a direct call; nothing unreadable counts', async () => {
  const c = await numberCourse();
  const attempt = await startAttempt(s, c.student, c.assignmentId);
  const card = await dealCard(s, c.student, attempt.attempt_id);
  assert.equal(card.answer_type, 'number');
  assert.equal(card.asks_unit, true);
  assert.equal(card.choices, null);
  assert.equal(JSON.stringify(card).includes('0.250'), false, 'the card never carries the key');

  // Unreadable, or a choice sent for a number question: refused, nothing saved.
  await rejects(s.as(c.student, 'select public.submit_number_response($1, $2, $3)', [card.item_id, '0,25', 'M']), '22023');
  await rejects(s.as(c.student, 'select public.submit_number_response($1, $2, $3)', [card.item_id, '.25', 'M']), '22023');
  const [{ any }] = await s.owner('select (select id from public.question_choices limit 1) as any');
  await rejects(s.as(c.student, 'select public.submit_response($1, $2)', [card.item_id, any]), '22023');
  assert.equal((await s.owner('select count(*)::int as n from public.question_responses where attempt_item_id = $1', [card.item_id]))[0].n, 0);

  // Number right, sig figs off: wrong, with the sig figs hint; the answer shown is the teacher's written form.
  const { r } = await one(c.student, 'select public.submit_number_response($1, $2, $3) as r', [card.item_id, '0.25', 'M']);
  assert.deepEqual([r.is_correct, r.off_part, r.answer_type], [false, 'sig_figs', 'number']);
  assert.deepEqual(r.number_answer, { written: '0.250', kind: 'percent', low: null, high: null, unit: 'M' });
  assert.equal(r.explanation, 'n = cV');
  assert.equal(r.correct_choice_id, null);
  const [saved] = await s.owner('select typed_answer, typed_unit, off_part, selected_choice_id, is_correct from public.question_responses where attempt_item_id = $1', [card.item_id]);
  assert.deepEqual(saved, { typed_answer: '0.25', typed_unit: 'M', off_part: 'sig_figs', selected_choice_id: null, is_correct: false });
  // Still the key isn't readable after answering.
  assert.equal((await s.as(c.student, 'select * from public.question_number_keys')).length, 0);

  // Units off, then right with another spelling; a direct call matches the check.
  const card2 = await dealCard(s, c.student, attempt.attempt_id);
  const { r: r2 } = await one(c.student, 'select public.submit_number_response($1, $2, $3) as r', [card2.item_id, '0.250', 'g']);
  assert.deepEqual([r2.is_correct, r2.off_part], [false, 'units']);
  const card3 = await dealCard(s, c.student, attempt.attempt_id);
  const { r: r3 } = await one(c.student, 'select public.submit_number_response($1, $2, $3) as r', [card3.item_id, '2.50e-1', '  mol/L ']);
  assert.deepEqual([r3.is_correct, r3.off_part], [true, null]);
  const card4 = await dealCard(s, c.student, attempt.attempt_id);
  const { r: r4 } = await one(c.student, 'select public.submit_number_response($1, $2, $3) as r', [card4.item_id, '0.300', 'M']);
  assert.deepEqual([r4.is_correct, r4.off_part], [false, 'number']);
  // A typed answer for a choice question is refused too (checked in the next test's class).

  // The attempt (resume) says what was typed and what was off, and the skill counts them like any answers.
  const [{ p }] = await s.as(c.student, 'select public.start_attempt($1) as p', [c.assignmentId]);
  const answered = p.items.filter((i) => i.answered);
  assert.equal(answered.length, 4);
  assert.deepEqual(answered.map((i) => [i.typed_answer, i.off_part, i.is_correct]), [
    ['0.25', 'sig_figs', false], ['0.250', 'units', false], ['2.50e-1', null, true], ['0.300', 'number', false],
  ]);
  const [m] = await s.owner('select distinct_answered, window_correct from public.objective_mastery where assignment_id = $1 and student_id = $2', [c.assignmentId, c.student]);
  assert.deepEqual([m.distinct_answered, m.window_correct], [4, 1]);

  // The replay's regrade (finalize) gives the same results as the stored ones.
  const rows = await s.owner('select is_correct, stored_is_correct from private.replay_mastery($1, $2, null, true)', [c.assignmentId, c.student]);
  assert.ok(rows.length >= 4 && rows.every((x) => x.is_correct === x.stored_is_correct));
});

test('a typed answer for a multiple choice question is refused; issued number keys are frozen', async () => {
  const admin = await createAdmin(s);
  const teacher = await createTeacher(s, admin);
  const { classId, code } = await createClass(s, teacher);
  const { objectiveId } = await createObjective(s, teacher, 10, 'Choices');
  const reviewId = await createPublishedReview(s, teacher, [objectiveId]);
  const assignmentId = await createAssignment(s, teacher, { reviewId, classId });
  const student = await enrollStudent(s, code);
  const attempt = await startAttempt(s, student, assignmentId);
  const card = await dealCard(s, student, attempt.attempt_id);
  assert.equal(card.answer_type, 'choice');
  assert.equal(card.asks_unit, false);
  await rejects(s.as(student, 'select public.submit_number_response($1, $2, null)', [card.item_id, '1']), '22023');

  const c = await numberCourse();
  const att = await startAttempt(s, c.student, c.assignmentId);
  const dealt = await dealCard(s, c.student, att.attempt_id);
  const [{ question_id: issued }] = await s.owner('select question_id from public.attempt_items where id = $1', [dealt.item_id]);
  await rejects(s.as(c.teacher, 'select public.update_number_question($1, $2, $3, $4::jsonb, null)', [issued, c.objectiveId, 'Changed', JSON.stringify(c.spec)]), '55000');
  await rejects(s.owner("update public.question_number_keys set written = '0.3', value = 0.3 where question_id = $1", [issued]), '55000');
  await rejects(s.owner('update public.question_number_rules set sig_figs = null where question_id = $1', [issued]), '55000');
  await rejects(s.owner("update public.questions set answer_type = 'choice' where id = $1", [issued]), '55000');
});

test('copying a skill copies number questions with their keys', async () => {
  const c = await numberCourse();
  const [{ course_id: courseId }] = await s.owner('select course_id from public.learning_objectives where id = $1', [c.objectiveId]);
  const [{ unit_id: unitId }] = await s.owner('select unit_id from public.learning_objectives where id = $1', [c.objectiveId]);
  const { id } = await one(c.teacher, 'select public.copy_skill($1, $2, $3) as id', [c.objectiveId, courseId, unitId]);
  const copied = await s.owner(
    `select q.answer_type, (select count(*)::int from public.question_number_keys k where k.question_id = q.id) as keys,
            (select r.unit from public.question_number_rules r where r.question_id = q.id) as unit
       from public.questions q where q.objective_id = $1`,
    [id],
  );
  assert.equal(copied.length, 10);
  assert.ok(copied.every((q) => q.answer_type === 'number' && q.keys === 1 && q.unit === 'M'));
});

test('since N2, tests take number questions: a chosen one is kept, and the random draw includes them', async () => {
  const c = await numberCourse();
  const [{ course_id: courseId }] = await s.owner('select course_id from public.learning_objectives where id = $1', [c.objectiveId]);
  const [{ n }] = await s.owner('select count(*)::int as n from private.random_pool(gen_random_uuid(), $1)', [c.objectiveId]);
  assert.equal(n, 10);
  const { id: testId } = await one(c.teacher, "select public.create_test($1, null, 'Quiz', 'quiz') as id", [courseId]);
  await s.as(c.teacher, 'select public.set_test_items($1, $2::jsonb)', [testId, JSON.stringify([{ kind: 'question', question_id: c.questions[0], points: 1 }])]);
  const items = await s.owner('select question_id from public.assessment_items where assessment_id = $1', [testId]);
  assert.deepEqual(items.map((x) => x.question_id), [c.questions[0]]);
});

test('practice stats: the most common wrong number answer is grouped by value (N2)', async () => {
  const c = await numberCourse();
  const second = await enrollStudent(s, c.code, 'second');
  for (const [student, typed] of [[c.student, '0.25'], [second, '2.5e-1']]) {
    const attempt = await startAttempt(s, student, c.assignmentId);
    const card = await dealCard(s, student, attempt.attempt_id);
    await s.as(student, 'select public.submit_number_response($1, $2, $3)', [card.item_id, typed, 'M']);
  }
  const rows = await s.as(c.teacher, `select question_id, answers, top_wrong_choice_id, top_wrong_value, top_wrong_value_picks
                                         from public.skill_question_stats where class_id is null and top_wrong_value is not null`);
  const total = rows.reduce((n, r) => n + r.answers, 0);
  assert.equal(total, 2);
  // Both students may have drawn the same question or two different ones.
  if (rows.length === 1) assert.deepEqual([rows[0].top_wrong_value, rows[0].top_wrong_value_picks], ['0.25', 2]);
  else assert.ok(rows.every((r) => r.top_wrong_value === '0.25' && r.top_wrong_value_picks === 1));
  assert.ok(rows.every((r) => r.top_wrong_choice_id === null));
  // Students can't read the stats of the teacher's questions.
  assert.deepEqual(await s.as(c.student, 'select * from public.skill_question_stats'), []);
});
