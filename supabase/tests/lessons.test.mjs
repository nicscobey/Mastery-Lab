// Lessons (20271210120000): kept as labs, finished by answering six questions.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { Session } from './lib/db.mjs';
import { createAdmin, createClass, createTeacher, createUser, newId } from './lib/fixtures.mjs';

let s;
let admin;
const KEY_ID = 71;
const KEY = crypto.randomBytes(32);
const LESSON = 'lesson-mole-ratios';
before(async () => {
  s = await Session.open('lessons');
  admin = await createAdmin(s);
  await s.owner('insert into private.lab_signing_keys (id, secret) values ($1, $2)', [KEY_ID, KEY]);
});
after(async () => {
  await s.close();
});
const rejects = (promise, code) => assert.rejects(promise, (e) => e.code === code);

/** A class with one student and the lesson assigned: `completion` (the lessons' default), on its score, or not graded. */
async function lessonClass({ graded = true, completion = true } = {}) {
  const teacher = await createTeacher(s, admin);
  const { classId, code } = await createClass(s, teacher, 'Lesson class');
  const student = await createUser(s, 'student');
  await s.as(student, 'select public.join_class($1)', [code]);
  const [{ course_id: courseId }] = await s.owner('select course_id from public.classes where id = $1', [classId]);
  const [{ id: activityId }] = await s.as(teacher, 'select public.add_lab_activity($1, null, $2) as id', [courseId, LESSON]);
  const [{ id }] = await s.as(teacher, `select public.create_lab_assignment($1, $2, now() - interval '3 days', now() + interval '1 day', $3, $4) as id`, [activityId, classId, graded, completion]);
  return { teacher, classId, code, courseId, activityId, student, id };
}
const start = async (c, uid = c.student, startNew = false) =>
  (await s.as(uid, `select public.start_lab_attempt($1, '1.0.0', 'guided', $2, $3) as r`, [LESSON, startNew, c.id]))[0].r;
const answer = async (uid, attempt, number, value = { given: ['3'] }, question = `q${number}.a`) =>
  (await s.as(uid, 'select public.answer_lesson_question($1, $2, $3, $4::jsonb) as r', [attempt, number, question, JSON.stringify(value)]))[0].r;
const finish = async (uid, attempt) => {
  for (let n = 1; n <= 6; n += 1) await answer(uid, attempt, n);
};
const score = async (uid, attempt, total) => {
  const text = JSON.stringify({ total, areas: [] });
  const sig = crypto.createHmac('sha256', KEY).update(`${attempt}:1.0.0:${text}`, 'utf8').digest('hex');
  await s.as(uid, `select public.record_lab_score($1, '1.0.0', $2, $3, $4)`, [attempt, text, KEY_ID, sig]);
};
const cell = async (c, uid = c.student) =>
  (await s.as(c.teacher, 'select status, best_pct, grade_pct, late_pct, handed_in from public.lab_gradebook_cells where lab_assignment_id = $1 and student_id = $2', [c.id, uid]))[0];

test('start: no titration unknown, no answers, and how many attempts came before', async () => {
  const c = await lessonClass();
  const first = await start(c);
  assert.equal(first.lab_id, LESSON);
  assert.equal(first.sim, null);
  assert.equal(first.unknown, null);
  assert.deepEqual(first.lesson, { draw: 0, answers: [] });
  assert.deepEqual(await s.owner('select 1 from public.lab_attempt_secrets where attempt_id = $1', [first.attempt_id]), []);
  await finish(c.student, first.attempt_id);
  assert.equal((await start(c)).lesson.draw, 1);
  // The first one still says it was the first.
  const [{ r }] = await s.as(c.student, 'select public.get_lab_attempt($1) as r', [first.attempt_id]);
  assert.equal(r.lesson.draw, 0);
  assert.equal(r.lesson.answers.length, 6);
});

test('a lab\'s attempt is as it was', async () => {
  const c = await lessonClass();
  const [{ id: activity }] = await s.as(c.teacher, "select public.add_lab_activity($1, null, 'titration') as id", [c.courseId]);
  const [{ id }] = await s.as(c.teacher, "select public.create_lab_assignment($1, $2, now() - interval '1 hour', now() + interval '1 day', true) as id", [activity, c.classId]);
  const [{ r }] = await s.as(c.student, "select public.start_lab_attempt('titration', '1.0.0', 'guided', false, $1) as r", [id]);
  assert.ok(Number(r.sim.c) >= 0.08);
  assert.ok(!('lesson' in r));
  await rejects(answer(c.student, r.attempt_id, 1), '22023');
});

test('answers: in order, once each, and the first one stays', async () => {
  const c = await lessonClass();
  const { attempt_id: id } = await start(c);
  await rejects(answer(c.student, id, 2), '22023');
  assert.deepEqual(await answer(c.student, id, 1, { given: ['4'] }), { number: 1, question: 'q1.a', answer: { given: ['4'] } });
  assert.deepEqual(await answer(c.student, id, 1, { given: ['5'] }, 'q1.b'), { number: 1, question: 'q1.a', answer: { given: ['4'] } });
  for (const n of [0, 8, null]) await rejects(answer(c.student, id, n), '22023');
  await rejects(answer(c.student, id, 2, ['3']), '23514');
  await rejects(answer(c.student, id, 2, { given: 'x'.repeat(9000) }), '23514');
  await rejects(answer(c.student, id, 2, { given: [] }, 'Not an id!'), '23514');
  await rejects(s.as(c.student, `update public.lesson_answers set answer = '{}' where attempt_id = $1`, [id]), '42501');
  await rejects(s.as(c.student, `insert into public.lesson_answers (attempt_id, student_id, number, question, answer) values ($1, $2, 2, 'q2.a', '{}')`, [id, c.student]), '42501');
  await rejects(s.owner(`update public.lesson_answers set answer = '{}' where attempt_id = $1`, [id]), '55000');
});

test('the sixth answer hands it in; five don\'t, whatever else is asked', async () => {
  const c = await lessonClass();
  const { attempt_id: id } = await start(c);
  for (let n = 1; n <= 5; n += 1) await answer(c.student, id, n);
  await rejects(answer(c.student, id, 7, { text: 'Too soon', help: false }), '55000');
  await rejects(s.as(c.student, "select public.hand_in_lab_attempt($1, 0, $2, '[]'::jsonb, null, null)", [id, newId()]), '55000');
  assert.equal((await cell(c)).status, 'in_progress');
  await answer(c.student, id, 6);
  assert.equal((await cell(c)).status, 'complete', 'full points for finishing, before it has a score');
  // What they wrote comes after, once, and practice can't be saved any more.
  await answer(c.student, id, 7, { text: 'The subscripts count atoms.', help: false }, 'why.a');
  assert.equal((await answer(c.student, id, 7, { text: 'Changed', help: true }, 'why.a')).answer.text, 'The subscripts count atoms.');
  await rejects(s.as(c.student, "select public.save_lab_progress($1, 0, $2, '[]'::jsonb, null, null, null)", [id, newId()]), '55000');
});

test('only the student answers; only they and their teachers read', async () => {
  const c = await lessonClass();
  const other = await lessonClass();
  const { attempt_id: id } = await start(c);
  await answer(c.student, id, 1);
  for (const uid of [other.student, other.teacher, c.teacher]) await rejects(answer(uid, id, 2), '42501');
  const count = async (uid) => (await s.as(uid, 'select 1 from public.lesson_answers where attempt_id = $1', [id])).length;
  assert.equal(await count(c.student), 1);
  assert.equal(await count(c.teacher), 1);
  assert.equal(await count(other.student), 0);
  assert.equal(await count(other.teacher), 0);
});

test('completion: finishing after the due date is late, and a redo changes nothing', async () => {
  const c = await lessonClass();
  await s.owner('update public.lab_assignments set due_at = clock_timestamp() where id = $1', [c.id]);
  assert.equal((await cell(c)).status, 'missing');
  await finish(c.student, (await start(c)).attempt_id);
  assert.equal((await cell(c)).status, 'late');
  const d = await lessonClass();
  const first = await start(d);
  await finish(d.student, first.attempt_id);
  await start(d);
  assert.equal((await cell(d)).status, 'complete', 'a redo in progress leaves it finished');
});

test('score: the best one counts, and a lower redo doesn\'t bring it down', async () => {
  const c = await lessonClass({ completion: false });
  for (const total of [66.7, 83.3, 50]) {
    const { attempt_id: id } = await start(c);
    await finish(c.student, id);
    await score(c.student, id, total);
  }
  const got = await cell(c);
  assert.equal(Number(got.best_pct), 83.3);
  assert.equal(got.handed_in, 3);
});

test('closed, excused and not given: refused', async () => {
  const c = await lessonClass();
  const { attempt_id: id } = await start(c);
  await answer(c.student, id, 1);
  await s.owner('update public.courses set closed_at = now() where id = $1', [c.courseId]);
  await rejects(answer(c.student, id, 2), '55000');
  // Open again: other files read every class of this school year.
  await s.owner('update public.courses set closed_at = null where id = $1', [c.courseId]);
  const d = await lessonClass();
  await s.as(d.teacher, 'select public.set_work_excused($1, $2, true)', [d.activityId, d.student]);
  await rejects(start(d), '55000');
  const e = await lessonClass();
  await rejects(start(e, c.student), '42501');
});
