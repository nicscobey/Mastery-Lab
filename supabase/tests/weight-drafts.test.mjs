// New category weights wait for a click (docs/ux-principles.md §5; migration
// 20270325120000): the list saves as typed, and no class grade moves until
// its teacher uses the new weights.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createTeacher, enrollStudent } from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('weight-drafts');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const rejects = (promise, code, message) =>
  assert.rejects(promise, (e) => e.code === code && (!message || message.test(e.message)), `expected ${code} ${message ?? ''}`);
const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const save = async (uid, courseId, list, weighted = true, moves = {}) =>
  (await one(uid, 'select public.save_categories($1, $2, $3::jsonb, $4::jsonb) as r', [courseId, weighted, JSON.stringify(list), JSON.stringify(moves)])).r;
const apply = (uid, courseId) => s.as(uid, 'select public.apply_weights($1)', [courseId]);
const undo = (uid, courseId) => s.as(uid, 'select public.undo_weights($1)', [courseId]);
const num = (v) => (v === null ? null : Number(v));

async function setup() {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1']);
  const a = await enrollStudent(s, c.periods[0].code, 'ana');
  const saved = await save(t, c.courseId, [{ id: null, name: 'Quizzes', weight: 40, start: 40 }, { id: null, name: 'Tests', weight: 60, start: 60 }]);
  const [quizzes, tests] = saved.map((g) => ({ id: g.id, name: g.name, weight: Number(g.weight) }));
  /** [name, in use, waiting] in order. */
  const rows = async () => (await s.as(t, 'select name, weight, weight_draft from public.gradebook_categories where course_id = $1 order by position', [c.courseId]))
    .map((r) => [r.name, num(r.weight), num(r.weight_draft)]);
  const flag = async () => {
    const [now, draft] = [
      await one(t, 'select weighted_categories as w from public.courses where id = $1', [c.courseId]),
      await one(t, 'select weighted as w from public.course_weight_drafts where course_id = $1', [c.courseId]),
    ];
    return [now.w, draft?.w ?? null];
  };
  /** What a grade is worked out with, for the student and for the teacher's Grades. */
  const used = async () => {
    const mine = (await one(a, 'select public.my_class_grade($1) as r', [c.courseId])).r;
    const all = (await one(t, 'select public.class_grade_setup($1) as r', [c.courseId])).r;
    assert.deepEqual([mine.weighted, mine.categories], [all.weighted, all.categories]);
    return [mine.weighted, mine.categories.map((g) => Number(g.weight))];
  };
  return { t, a, courseId: c.courseId, quizzes, tests, saved, rows, flag, used };
}

test('the starting set is in use at once; a new category starts at 0 and its weight waits', async () => {
  const x = await setup();
  assert.deepEqual(x.saved.map((g) => [num(g.weight), num(g.draft)]), [[40, null], [60, null]]);
  const r = await save(x.t, x.courseId, [x.quizzes, x.tests, { id: null, name: 'Labs', weight: 12.5 }]);
  assert.deepEqual(r.map((g) => [g.name, num(g.weight), num(g.draft), g.position]), [['Quizzes', 40, null, 1], ['Tests', 60, null, 2], ['Labs', 0, 12.5, 3]]);
  assert.deepEqual(await x.used(), [true, [40, 60, 0]]);
  // "start" is only for a new one: it can't change a weight in use.
  await save(x.t, x.courseId, [{ ...x.quizzes, start: 99 }, x.tests]);
  assert.deepEqual(await x.rows(), [['Quizzes', 40, null], ['Tests', 60, null]]);
});

test('typed weights and the switch wait; using them changes the grade, and so does nothing before', async () => {
  const x = await setup();
  await save(x.t, x.courseId, [{ ...x.quizzes, weight: 30 }, { ...x.tests, weight: 70 }], false);
  assert.deepEqual(await x.rows(), [['Quizzes', 40, 30], ['Tests', 60, 70]]);
  assert.deepEqual(await x.flag(), [true, false]);
  assert.deepEqual(await x.used(), [true, [40, 60]], 'no grade has changed');
  const syllabus = (await one(x.t, 'select public.syllabus_of($1) as r', [x.courseId])).r;
  assert.deepEqual([syllabus.weighted, syllabus.categories.map((g) => Number(g.weight))], [true, [40, 60]]);
  await apply(x.t, x.courseId);
  assert.deepEqual(await x.rows(), [['Quizzes', 30, null], ['Tests', 70, null]]);
  assert.deepEqual(await x.flag(), [false, null]);
  assert.deepEqual(await x.used(), [false, [30, 70]]);
  // Nothing waiting: using or undoing changes nothing.
  await apply(x.t, x.courseId);
  await undo(x.t, x.courseId);
  assert.deepEqual(await x.used(), [false, [30, 70]]);
});

test('undone, or typed back to the ones in use: nothing waits', async () => {
  const x = await setup();
  await save(x.t, x.courseId, [{ ...x.quizzes, weight: 0 }, x.tests], false);
  assert.deepEqual(await x.rows(), [['Quizzes', 40, 0], ['Tests', 60, null]], 'a waiting 0 is a change');
  await undo(x.t, x.courseId);
  assert.deepEqual([await x.rows(), await x.flag()], [[['Quizzes', 40, null], ['Tests', 60, null]], [true, null]]);
  await save(x.t, x.courseId, [{ ...x.quizzes, weight: 35 }, x.tests], false);
  await save(x.t, x.courseId, [x.quizzes, x.tests], true);
  assert.deepEqual([await x.rows(), await x.flag()], [[['Quizzes', 40, null], ['Tests', 60, null]], [true, null]]);
});

test('names and order save at once while weights wait; a removed category takes its own with it', async () => {
  const x = await setup();
  await save(x.t, x.courseId, [{ ...x.tests, name: ' Exams ', weight: 75 }, { ...x.quizzes, weight: 25 }]);
  assert.deepEqual(await x.rows(), [['Exams', 60, 75], ['Quizzes', 40, 25]]);
  await save(x.t, x.courseId, [{ ...x.tests, name: 'Exams', weight: 75 }]);
  assert.deepEqual(await x.rows(), [['Exams', 60, 75]]);
  // Undo after removing: back at the weight it had.
  await save(x.t, x.courseId, [{ ...x.tests, name: 'Exams', weight: 75 }, { id: null, name: 'Quizzes', weight: 25, start: 40 }]);
  assert.deepEqual(await x.rows(), [['Exams', 60, 75], ['Quizzes', 40, 25]]);
});

test('with no categories the switch saves at once', async () => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'New');
  assert.deepEqual(await save(t, c.courseId, [], false), []);
  assert.equal((await one(t, 'select weighted_categories as w from public.courses where id = $1', [c.courseId])).w, false);
  assert.equal(await one(t, 'select 1 from public.course_weight_drafts where course_id = $1', [c.courseId]), undefined);
});

test('checks: all of it or none of it', async () => {
  const x = await setup();
  for (const weight of [-1, 100.01, 12.345]) await rejects(save(x.t, x.courseId, [{ ...x.quizzes, weight }, x.tests]), '22023', /weight/);
  for (const weight of ['40', null, undefined]) await rejects(save(x.t, x.courseId, [{ ...x.quizzes, weight }, x.tests]), '22023');
  await rejects(save(x.t, x.courseId, [x.quizzes, { id: null, name: 'Labs', weight: 10, start: 101 }]), '22023', /weight/);
  await rejects(save(x.t, x.courseId, [x.quizzes, { id: null, name: 'Labs', weight: 10, start: 'x' }]), '22023');
  await rejects(save(x.t, x.courseId, [{ ...x.quizzes, weight: 10 }, { ...x.tests, name: 'quizzes' }]), '22023', /same name/);
  await rejects(save(x.t, x.courseId, [x.quizzes, x.quizzes]), '22023');
  for (const list of [{}, 'x', null, [1], Array.from({ length: 21 }, (_, i) => ({ id: null, name: `C${i}`, weight: 1 }))]) {
    await rejects(save(x.t, x.courseId, list), '22023');
  }
  await rejects(save(x.t, x.courseId, [x.quizzes, x.tests], null), '22023');
  assert.deepEqual([await x.rows(), await x.flag()], [[['Quizzes', 40, null], ['Tests', 60, null]], [true, null]]);
});

test("who may: only the class's own teacher, and only its own categories", async () => {
  const x = await setup();
  const y = await setup();
  await save(x.t, x.courseId, [{ ...x.quizzes, weight: 10 }, x.tests], false);
  for (const uid of [y.t, x.a]) {
    await rejects(save(uid, x.courseId, [x.quizzes, x.tests]), '42501');
    await rejects(apply(uid, x.courseId), '42501');
    await rejects(undo(uid, x.courseId), '42501');
    assert.deepEqual(await s.as(uid, 'select * from public.course_weight_drafts where course_id = $1', [x.courseId]), []);
  }
  assert.deepEqual(await s.as(x.a, 'select * from public.gradebook_categories'), [], 'a student sees no change that waits');
  await rejects(save(x.t, x.courseId, [x.quizzes, x.tests, { ...y.quizzes, name: 'Theirs' }]), '42501');
  await rejects(s.as(x.t, 'update public.course_weight_drafts set weighted = true'), '42501');
  assert.deepEqual([await x.rows(), await y.rows()], [[['Quizzes', 40, 10], ['Tests', 60, null]], [['Quizzes', 40, null], ['Tests', 60, null]]]);
});
