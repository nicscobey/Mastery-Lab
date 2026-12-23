// Drop the lowest (docs/letter-grades-semesters-design.md, step 3; migration
// 20270223120000): each category's number, saved as a change that waits until
// its teacher applies it. Which scores are dropped is lib/drop-lowest.ts.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createTeacher, enrollStudent } from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('drop-lowest');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const rejects = (promise, code, message) =>
  assert.rejects(promise, (e) => e.code === code && (!message || message.test(e.message)), `expected ${code} ${message ?? ''}`);
const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const save = (uid, courseId, drops) => s.as(uid, 'select public.save_drop_draft($1, $2::jsonb)', [courseId, JSON.stringify(drops)]);
const apply = (uid, courseId) => s.as(uid, 'select public.apply_drops($1)', [courseId]);
const undo = (uid, courseId) => s.as(uid, 'select public.undo_drops($1)', [courseId]);

async function setup() {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1']);
  const a = await enrollStudent(s, c.periods[0].code, 'ana');
  const saveCats = async (cats) => (await one(t, "select public.save_gradebook_categories($1, true, $2::jsonb, '{}'::jsonb) as r", [c.courseId, JSON.stringify(cats)])).r;
  const [quizzes, tests] = await saveCats([{ id: null, name: 'Quizzes', weight: 40 }, { id: null, name: 'Tests', weight: 60 }]);
  const waiting = async () => (await s.as(t, 'select drop_lowest, drop_draft from public.gradebook_categories where course_id = $1 order by position', [c.courseId]))
    .map((r) => [r.drop_lowest, r.drop_draft]);
  const used = async (uid, fn) => (await one(uid, `select public.${fn} as r`, [c.courseId])).r.categories.map((g) => g.drop);
  return { t, a, courseId: c.courseId, quizzes: quizzes.id, tests: tests.id, saveCats, waiting, used };
}

test('nothing is dropped to start; a change waits until applied, and can be undone', async () => {
  const x = await setup();
  assert.deepEqual(await x.waiting(), [[0, null], [0, null]]);
  await save(x.t, x.courseId, { [x.quizzes]: 2, [x.tests]: 0 });
  assert.deepEqual(await x.waiting(), [[0, 2], [0, null]], 'only what differs waits');
  assert.deepEqual(await x.used(x.a, 'my_class_grade($1)'), [0, 0], 'no grade has changed');
  await undo(x.t, x.courseId);
  assert.deepEqual(await x.waiting(), [[0, null], [0, null]]);
  await save(x.t, x.courseId, { [x.quizzes]: 2 });
  await apply(x.t, x.courseId);
  assert.deepEqual(await x.waiting(), [[2, null], [0, null]]);
  for (const fn of ['class_grade_setup($1)', 'syllabus_of($1)']) assert.deepEqual(await x.used(x.t, fn), [2, 0]);
  assert.deepEqual(await x.used(x.a, 'my_class_grade($1)'), [2, 0]);
  assert.deepEqual((await one(x.t, 'select public.student_class_grade($1, $2) as r', [x.courseId, x.a])).r.categories.map((g) => g.drop), [2, 0]);
  // Typed back to what's applied: nothing waits. Applying nothing changes nothing.
  await save(x.t, x.courseId, { [x.quizzes]: 1 });
  await save(x.t, x.courseId, { [x.quizzes]: 2 });
  assert.deepEqual(await x.waiting(), [[2, null], [0, null]]);
  await apply(x.t, x.courseId);
  assert.deepEqual(await x.waiting(), [[2, null], [0, null]]);
});

test('renaming, weighting or reordering the categories keeps their numbers; a removed one takes its own with it', async () => {
  const x = await setup();
  await save(x.t, x.courseId, { [x.quizzes]: 1 });
  await apply(x.t, x.courseId);
  await save(x.t, x.courseId, { [x.tests]: 3 });
  await x.saveCats([{ id: x.tests, name: 'Exams', weight: 50 }, { id: x.quizzes, name: 'Quizzes', weight: 50 }]);
  assert.deepEqual(await x.waiting(), [[0, 3], [1, null]]);
  await x.saveCats([{ id: x.quizzes, name: 'Quizzes', weight: 100 }]);
  assert.deepEqual(await x.waiting(), [[1, null]]);
});

test('0 to 20, whole numbers only; all of it or none of it', async () => {
  const x = await setup();
  for (const n of [-1, 21, 1.5, '1', null, 1e3]) {
    await rejects(save(x.t, x.courseId, { [x.quizzes]: 1, [x.tests]: n }), '22023', /whole number/);
  }
  for (const p of [[], 'x', null]) await rejects(save(x.t, x.courseId, p), '22023');
  assert.deepEqual(await x.waiting(), [[0, null], [0, null]]);
  await save(x.t, x.courseId, { [x.quizzes]: 20 });
  assert.deepEqual(await x.waiting(), [[0, 20], [0, null]]);
});

test('who may: only the class\'s own teacher, and only its own categories', async () => {
  const x = await setup();
  const y = await setup();
  await save(x.t, x.courseId, { [x.quizzes]: 1 });
  for (const uid of [y.t, x.a]) {
    await rejects(save(uid, x.courseId, { [x.quizzes]: 5 }), '42501');
    await rejects(apply(uid, x.courseId), '42501');
    await rejects(undo(uid, x.courseId), '42501');
  }
  await rejects(save(x.t, x.courseId, { [y.quizzes]: 1 }), '42501');
  await rejects(save(x.t, x.courseId, { nonsense: 1 }), '42501');
  await rejects(s.as(x.t, 'update public.gradebook_categories set drop_lowest = 5'), '42501');
  assert.deepEqual(await s.as(x.a, 'select * from public.gradebook_categories'), [], 'a student sees no change that waits');
  assert.deepEqual([await x.waiting(), await y.waiting()], [[[0, 1], [0, null]], [[0, null], [0, null]]]);
});
