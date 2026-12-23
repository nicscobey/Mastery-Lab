// Type grades and statuses in the gradebook (docs/gradebook-typing-design.md;
// migration 20270320120000): who may enter them, that a save is all or
// nothing, what a student is told, and the history. Runs as the real roles.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createTeacher, enrollStudent } from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('typed-grades');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const rejects = (promise, code) => assert.rejects(promise, (e) => e.code === code, `expected ${code}`);
const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const at = (ms) => new Date(Date.now() + ms).toISOString();
const hour = 3600_000;
const enter = (uid, rows) => s.as(uid, 'select public.set_grade_entries($1::jsonb)', [JSON.stringify(rows)]);
const cell = (activity_id, student_id, more) => ({ activity_id, student_id, ...more });
const entered = (i) => ({ filled: i.filled, set: i.set, curve: i.curve, mark: i.mark, percent: i.mark_percent, over: i.mark_over, note: i.note });
const nothing = { filled: null, set: null, curve: null, mark: null, percent: null, over: null, note: null };
const log = (t, activity, student) => s.as(t, 'select kind, value from public.grade_log where activity_id = $1 and student_id = $2 order by id', [activity, student]);
const mine = async (uid, courseId) => (await one(uid, 'select public.my_class_grade($1) as r', [courseId])).r;
const theirs = async (t, courseId, student) => (await one(t, 'select public.student_class_grade($1, $2) as r', [courseId, student])).r;
const item = (r, id) => r.items.find((i) => i.item_id === id);

async function setup() {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1']);
  const [p1] = c.periods;
  const a = await enrollStudent(s, p1.code, 'ana');
  const b = await enrollStudent(s, p1.code, 'ben');
  const lab = (await one(t, "select public.add_lab_activity($1, null, 'titration') as id", [c.courseId])).id;
  const labId = (await one(t, 'select public.create_lab_assignment($1, $2, $3, $4, true) as id', [lab, p1.id, at(-hour), at(24 * hour)])).id;
  const quiz = (await one(t, "select public.create_test($1, null, 'Quiz', 'quiz') as id", [c.courseId])).id;
  const q = (await one(t, 'select public.create_test_question($1, null, $2, $3, 1, null, 4) as id', [quiz, 'Q', ['Right', 'W1', 'W2', 'W3']])).id;
  await s.as(t, 'select public.publish_test($1)', [quiz]);
  const quizId = (await one(t, "select public.assign_test($1, $2, $3, $4, true, '{}', 'manual', false) as id", [quiz, p1.id, at(-hour), at(24 * hour)])).id;
  const quizAct = (await s.owner('select id from public.activities where assessment_id = $1', [quiz]))[0].id;
  return { t, c, p1, a, b, lab, labId, quiz, q, quizId, quizAct };
}

test('a typed score, a status and a note sit beside the score, change only what they name, and go away whole', async () => {
  const x = await setup();
  await enter(x.t, [cell(x.lab, x.a, { set: 80, mark: 'late', mark_percent: 10, over_score: true, note: '<p>Good</p>' }), cell(x.lab, x.b, { fill: 50 })]);
  for (const r of [await theirs(x.t, x.c.courseId, x.a), await mine(x.a, x.c.courseId)]) {
    const i = item(r, x.labId);
    assert.deepEqual(entered(i), { filled: null, set: 80, curve: null, mark: 'late', percent: 10, over: true, note: '<p>Good</p>' });
    assert.deepEqual([i.status, i.grade_pct], ['not_started', null], 'the score itself is untouched');
  }
  assert.deepEqual(entered(item(await mine(x.b, x.c.courseId), x.labId)), { ...nothing, filled: 50 });
  await enter(x.t, [cell(x.lab, x.a, { note: '<p>Better</p>' })]);
  assert.deepEqual(entered(item(await mine(x.a, x.c.courseId), x.labId)), { ...nothing, set: 80, mark: 'late', percent: 10, over: true, note: '<p>Better</p>' });
  await enter(x.t, [cell(x.lab, x.a, { mark: null, set: null })]);
  assert.deepEqual(entered(item(await mine(x.a, x.c.courseId), x.labId)), { ...nothing, percent: 0, over: false, note: '<p>Better</p>' });
  await enter(x.t, [cell(x.lab, x.a, { note: null })]);
  assert.deepEqual(entered(item(await mine(x.a, x.c.courseId), x.labId)), nothing);
  assert.equal((await s.owner('select count(*)::int as n from public.grade_marks where activity_id = $1', [x.lab]))[0].n, 0);
  await enter(x.t, [cell(x.lab, x.a, { mark: 'missing', mark_percent: 50 })]);
  assert.deepEqual(entered(item(await theirs(x.t, x.c.courseId, x.a), x.labId)), { ...nothing, mark: 'missing', percent: 50, over: false });
});

test('excusing is the same as the Excuse button, and work under way stops the whole save', async () => {
  const x = await setup();
  await enter(x.t, [cell(x.lab, x.a, { excused: true })]);
  assert.equal(item(await mine(x.a, x.c.courseId), x.labId).status, 'excused');
  await enter(x.t, [cell(x.lab, x.a, { excused: false })]);
  assert.equal(item(await mine(x.a, x.c.courseId), x.labId).status, 'not_started');
  await s.as(x.a, 'select public.start_assessment_attempt($1)', [x.quizId]);
  await rejects(enter(x.t, [cell(x.lab, x.b, { fill: 70 }), cell(x.quizAct, x.a, { excused: true })]), 'MLPRG');
  assert.equal(item(await mine(x.b, x.c.courseId), x.labId).filled, null, 'nothing was saved');
  await enter(x.t, [cell(x.lab, x.b, { fill: 70 }), cell(x.quizAct, x.a, { excused: true, hand_in: true })]);
  assert.equal(item(await mine(x.b, x.c.courseId), x.labId).filled, 70);
  assert.equal(item(await theirs(x.t, x.c.courseId, x.a), x.quizId).status, 'excused');
});

test('only the item\'s teacher, for students of the class, with real values; all or nothing', async () => {
  const x = await setup();
  const other = await setup();
  await rejects(enter(other.t, [cell(x.lab, x.a, { set: 0 })]), '42501');
  await rejects(enter(x.a, [cell(x.lab, x.a, { set: 100 })]), '42501');
  await rejects(enter(x.t, [cell(x.lab, x.b, { set: 5 }), cell(x.lab, other.a, { set: 0 })]), '42501');
  for (const rows of [[], {}, [1], [cell(x.lab, x.a, { set: -1 })], [cell(x.lab, x.a, { fill: 201 })], [cell(x.lab, x.a, { set: '5' })],
    [cell(x.lab, x.a, { mark: 'excused' })], [cell(x.lab, x.a, { mark: 'late', mark_percent: 101 })], [cell(x.lab, x.a, { excused: null })],
    [cell(x.lab, x.a, { note: 'x'.repeat(5001) })], [cell(x.lab, x.a, { set: 1 }), cell(x.lab, x.a, { set: 2 })], [{ student_id: x.a, set: 1 }]]) {
    await rejects(enter(x.t, rows), '22023');
  }
  await one(x.t, 'select public.open_test_student($1) as r', [x.p1.id]);
  const [{ student_id: testStudent }] = await s.owner('select student_id from public.test_students where class_id = $1', [x.p1.id]);
  await rejects(enter(x.t, [cell(x.lab, testStudent, { set: 0 })]), '42501');
  await rejects(s.as(x.a, "insert into public.grade_marks (activity_id, student_id, mark, teacher_id) values ($1, $2, 'none', $3)", [x.lab, x.a, x.t]), '42501');
  await rejects(s.as(x.t, "insert into public.grade_log (activity_id, student_id, kind, teacher_id) values ($1, $2, 'set', $3)", [x.lab, x.a, x.t]), '42501');
  await rejects(s.as(x.t, 'delete from public.grade_log'), '42501');
  assert.equal((await s.owner('select count(*)::int as n from public.score_changes where activity_id = $1', [x.lab]))[0].n, 0);
});

test('a student reads no table, and a score not shared yet says nothing of what was entered', async () => {
  const x = await setup();
  const id = (await one(x.a, 'select public.start_assessment_attempt($1) as r', [x.quizId])).r.attempt_id;
  await s.as(x.a, 'select public.submit_assessment_attempt($1)', [id]);
  await enter(x.t, [cell(x.quizAct, x.a, { set: 90, mark: 'missing', over_score: true, note: '<p>See me</p>' })]);
  for (const table of ['score_changes', 'grade_marks', 'grade_log']) {
    assert.deepEqual(await s.as(x.a, `select * from public.${table}`), []);
    assert.ok((await s.as(x.t, `select * from public.${table}`)).length > 0);
  }
  const hidden = item(await mine(x.a, x.c.courseId), x.quizId);
  assert.deepEqual([hidden.released, hidden.status, entered(hidden)], [false, 'score_hidden', nothing]);
  assert.equal(item(await theirs(x.t, x.c.courseId, x.a), x.quizId).set, 90, 'the teacher sees it');
  await s.as(x.t, 'select public.release_test_results($1)', [x.quizId]);
  assert.equal(item(await mine(x.a, x.c.courseId), x.quizId).set, 90, 'and the student once it is shared');
});

test('the history says what each change made it, from any page, and goes with the item', async () => {
  const x = await setup();
  await enter(x.t, [cell(x.lab, x.a, { set: 80 })]);
  await enter(x.t, [cell(x.lab, x.a, { set: 80 })]);
  await enter(x.t, [cell(x.lab, x.a, { mark: 'late', mark_percent: 10, note: '<p>Hi</p>' })]);
  await s.as(x.t, 'select public.set_work_excused($1, $2, true, false)', [x.lab, x.a]);
  await s.as(x.t, 'select public.set_work_excused($1, $2, false, false)', [x.lab, x.a]);
  await enter(x.t, [cell(x.lab, x.a, { set: null })]);
  assert.deepEqual((await log(x.t, x.lab, x.a)).map((l) => [l.kind, l.value]), [
    ['set', 80], ['mark', { mark: 'late', percent: 10 }], ['note', true], ['excused', true], ['excused', null], ['set', null],
  ]);
  await enter(x.t, [cell(x.quizAct, x.a, { set: 5, mark: 'late' })]);
  await s.owner('delete from public.assessment_assignments where id = $1', [x.quizId]);
  await s.owner('delete from public.activities where id = $1', [x.quizAct]);
  assert.deepEqual(await log(x.t, x.quizAct, x.a), []);
});
