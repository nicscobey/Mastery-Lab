// Fill in empty scores and curve scores (docs/grade-changes-design.md;
// migration 20270301120000): who may change them, what Undo gets back, and
// what a student is told. Everything runs as the real roles.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createTeacher, enrollStudent } from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('score-changes');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const rejects = (promise, code) => assert.rejects(promise, (e) => e.code === code, `expected ${code}`);
const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const at = (ms) => new Date(Date.now() + ms).toISOString();
const hour = 3600_000;
const set = async (t, activity, kind, rows) => (await one(t, 'select public.set_score_changes($1, $2, $3::jsonb) as r', [activity, kind, JSON.stringify(rows)])).r;
const row = (student_id, percent, allow_over = false) => ({ student_id, percent, allow_over });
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

test('a change sits beside the score, answers with what was there, and goes away whole', async () => {
  const x = await setup();
  assert.deepEqual(await set(x.t, x.lab, 'fill', [row(x.a, 0), row(x.b, 50)]), [row(x.a, null), row(x.b, null)]);
  assert.deepEqual(await set(x.t, x.lab, 'fill', [row(x.a, 60)]), [row(x.a, 0)]);
  for (const r of [await theirs(x.t, x.c.courseId, x.a), await mine(x.a, x.c.courseId)]) {
    const i = item(r, x.labId);
    assert.deepEqual([i.filled, i.curve, i.status, i.grade_pct], [60, null, 'not_started', null], 'the score itself is untouched');
  }
  assert.equal(item(await mine(x.b, x.c.courseId), x.labId).filled, 50, 'the other student keeps theirs');
  assert.deepEqual(await set(x.t, x.lab, 'fill', [row(x.a, null)]), [row(x.a, 60)]);
  assert.equal(item(await mine(x.a, x.c.courseId), x.labId).filled, null);
  assert.deepEqual(await set(x.t, x.lab, 'curve', [row(x.a, 5, true)]), [row(x.a, null)]);
  const curved = item(await mine(x.a, x.c.courseId), x.labId);
  assert.deepEqual([curved.curve, curved.curve_over, curved.filled], [5, true, null]);
});

test('only the item\'s teacher, for students of the class, with a real score', async () => {
  const x = await setup();
  const other = await setup();
  await rejects(set(other.t, x.lab, 'fill', [row(x.a, 0)]), '42501');
  await rejects(set(x.a, x.lab, 'fill', [row(x.a, 100)]), '42501');
  await rejects(set(x.t, x.lab, 'fill', [row(other.a, 0)]), '42501');
  for (const rows of [[row(x.a, -1)], [row(x.a, 201)], [row(x.a, 'x')], [], [row(x.a, 1), row(x.a, 2)], {}]) {
    await rejects(set(x.t, x.lab, 'fill', rows), '22023');
  }
  await rejects(set(x.t, x.lab, 'bell', [row(x.a, 1)]), '22023');
  await rejects(s.as(x.a, "insert into public.score_changes (activity_id, student_id, kind, percent, teacher_id) values ($1, $2, 'fill', 100, $3)", [x.lab, x.a, x.t]), '42501');
  assert.equal((await s.owner('select count(*)::int as n from public.score_changes where activity_id = $1', [x.lab]))[0].n, 0);
});

test('students can\'t read the table, and a score not shared yet says nothing of its curve', async () => {
  const x = await setup();
  const id = (await one(x.a, 'select public.start_assessment_attempt($1) as r', [x.quizId])).r.attempt_id;
  await s.as(x.a, 'select public.submit_assessment_attempt($1)', [id]);
  await set(x.t, x.quizAct, 'fill', [row(x.a, 0)]);
  await set(x.t, x.quizAct, 'curve', [row(x.a, 5, true)]);
  assert.deepEqual(await s.as(x.a, 'select * from public.score_changes'), []);
  assert.equal((await s.as(x.t, 'select * from public.score_changes')).length, 2);
  const hidden = item(await mine(x.a, x.c.courseId), x.quizId);
  assert.deepEqual([hidden.released, hidden.status, hidden.filled, hidden.curve, hidden.curve_over], [false, 'score_hidden', null, null, false]);
  assert.equal(item(await theirs(x.t, x.c.courseId, x.a), x.quizId).curve, 5, 'the teacher sees it');
});
