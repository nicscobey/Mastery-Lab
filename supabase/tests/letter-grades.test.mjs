// Letter grades (docs/letter-grades-semesters-design.md, step 2; migration
// 20270222120000): only an admin sets the school's scale and rounding, a class
// can differ, its teacher can turn letters off, and what each person is given.
import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createTeacher, enrollStudent } from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('letter-grades');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});
// One school, one row: each test starts from the defaults.
beforeEach(() => s.owner('update public.school_grading set settings = private.default_grading(), draft = null where only_row'));

const rejects = (promise, code, message) =>
  assert.rejects(promise, (e) => e.code === code && (!message || message.test(e.message)), `expected ${code} ${message ?? ''}`);
const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const PLAIN = [['A', 90], ['B', 80], ['C', 70], ['D', 60], ['F', 0]].map(([letter, from]) => ({ letter, from }));
const draft = (uid, courseId, settings) => s.as(uid, 'select public.save_grading_draft($1, $2::jsonb)', [courseId, JSON.stringify(settings)]);
const apply = (uid, courseId = null) => s.as(uid, 'select public.apply_grading($1)', [courseId]);
const page = async (uid) => (await one(uid, 'select public.admin_grading() as r')).r;
const view = async (t, courseId) => (await one(t, 'select public.course_grading_view($1) as r', [courseId])).r;
const mine = async (uid, courseId) => (await one(uid, 'select public.my_class_grade($1) as r', [courseId])).r;
const setup = async () => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1']);
  const a = await enrollStudent(s, c.periods[0].code, 'ana');
  return { t, courseId: c.courseId, a };
};

test('the default: plus and minus, rounded up, for the teacher, the student and the syllabus', async () => {
  const x = await setup();
  const v = await view(x.t, x.courseId);
  assert.deepEqual(v.scale.map((r) => `${r.letter} ${r.from}`),
    ['A 93', 'A− 90', 'B+ 87', 'B 83', 'B− 80', 'C+ 77', 'C 73', 'C− 70', 'D+ 67', 'D 63', 'D− 60', 'F 0']);
  assert.deepEqual([v.round_up, v.show_letters, v.own], [true, true, false]);
  const { letters } = await mine(x.a, x.courseId);
  assert.deepEqual(letters, { scale: v.scale, round_up: true });
  assert.deepEqual((await one(x.t, 'select public.class_grade_setup($1) as r', [x.courseId])).r.letters, letters);
  assert.deepEqual((await one(x.t, 'select public.student_class_grade($1, $2) as r', [x.courseId, x.a])).r.letters, letters);
  assert.deepEqual((await one(x.t, 'select public.syllabus_of($1) as r', [x.courseId])).r.letters, letters);
});

test('a change waits until it is applied, and can be undone', async () => {
  const x = await setup();
  await draft(admin, null, { scale: PLAIN, round_up: false });
  assert.equal((await mine(x.a, x.courseId)).letters.scale.length, 12, 'not applied yet');
  assert.deepEqual((await page(admin)).draft, { scale: PLAIN, round_up: false });
  await s.as(admin, 'select public.undo_grading_draft(null)');
  assert.equal((await page(admin)).draft, null);
  await apply(admin);
  assert.equal((await mine(x.a, x.courseId)).letters.scale.length, 12, 'nothing waiting, nothing applied');
  await draft(admin, null, { scale: PLAIN, round_up: false });
  await apply(admin);
  assert.deepEqual((await mine(x.a, x.courseId)).letters, { scale: PLAIN, round_up: false });
  // Back to what's applied: nothing waits.
  await draft(admin, null, { scale: PLAIN, round_up: false });
  assert.equal((await page(admin)).draft, null);
});

test('one class: only what differs is its own; the rest follows the school, and it can go back', async () => {
  const x = await setup();
  const y = await setup();
  const letters = async (z) => (await mine(z.a, z.courseId)).letters;
  await draft(admin, x.courseId, {});
  const own = async () => (await page(admin)).classes.find((c) => c.id === x.courseId);
  assert.deepEqual([(await own()).own, (await own()).draft, (await own()).students], [true, null, 1]);
  await draft(admin, x.courseId, { round_up: false });
  assert.equal((await letters(x)).round_up, true, 'waiting');
  await apply(admin, x.courseId);
  assert.deepEqual([(await letters(x)).round_up, (await letters(x)).scale.length, (await letters(y)).round_up], [false, 12, true]);
  assert.equal((await view(x.t, x.courseId)).own, true);
  // The school's new scale reaches it; the school's rounding doesn't.
  await draft(admin, null, { scale: PLAIN, round_up: true });
  await apply(admin);
  assert.deepEqual(await letters(x), { scale: PLAIN, round_up: false });
  await s.as(admin, 'select public.clear_course_grading($1)', [x.courseId]);
  assert.deepEqual(await letters(x), { scale: PLAIN, round_up: true });
  assert.equal((await own()).own, false);
  // Undoing a change to one that never had any takes it off the list.
  await draft(admin, x.courseId, { round_up: false });
  await s.as(admin, 'select public.undo_grading_draft($1)', [x.courseId]);
  assert.equal((await own()).own, false);
});

test('a teacher turns their class\'s letters off: nobody in it gets them', async () => {
  const x = await setup();
  await s.as(x.t, 'select public.set_course_letters($1, false)', [x.courseId]);
  assert.equal((await mine(x.a, x.courseId)).letters, null);
  assert.equal((await one(x.t, 'select public.class_grade_setup($1) as r', [x.courseId])).r.letters, null);
  assert.equal((await one(x.t, 'select public.syllabus_of($1) as r', [x.courseId])).r.letters, null);
  const v = await view(x.t, x.courseId);
  assert.deepEqual([v.show_letters, v.scale.length], [false, 12], 'settings still shows the scale');
  await s.as(x.t, 'select public.set_course_letters($1, true)', [x.courseId]);
  assert.equal((await mine(x.a, x.courseId)).letters.scale.length, 12);
  await rejects(s.as(x.t, 'select public.set_course_letters($1, null)', [x.courseId]), '22023');
});

test('who may: teachers and students can\'t set or read the school\'s settings; another teacher can\'t touch the class', async () => {
  const x = await setup();
  const other = await createTeacher(s, admin);
  for (const uid of [x.t, x.a]) {
    await rejects(page(uid), '42501');
    await rejects(draft(uid, null, { scale: PLAIN, round_up: true }), '42501');
    await rejects(draft(uid, x.courseId, { round_up: false }), '42501');
    await rejects(apply(uid), '42501');
    await rejects(s.as(uid, 'select public.undo_grading_draft(null)'), '42501');
    await rejects(s.as(uid, 'select public.clear_course_grading($1)', [x.courseId]), '42501');
    for (const table of ['school_grading', 'course_grading']) {
      assert.deepEqual(await s.as(uid, `select * from public.${table}`), []);
      await rejects(s.as(uid, `delete from public.${table}`), '42501');
    }
  }
  for (const uid of [other, x.a]) {
    await rejects(s.as(uid, 'select public.set_course_letters($1, false)', [x.courseId]), '42501');
    await rejects(view(uid, x.courseId), '42501');
  }
});

test('the admin\'s list has names of classes and teachers and a count, nothing about a student', async () => {
  const x = await setup();
  const row = (await page(admin)).classes.find((c) => c.id === x.courseId);
  assert.deepEqual(Object.keys(row).sort(), ['draft', 'id', 'letters', 'name', 'own', 'settings', 'students', 'teacher']);
  assert.ok(!JSON.stringify(await page(admin)).includes(x.a));
});

test('a scale has to be whole: each problem is refused in words', async () => {
  const bad = async (scale, message) => rejects(draft(admin, null, { scale, round_up: true }), '22023', message);
  const row = (letter, from) => ({ letter, from });
  await bad([row('A', 0)], /2 to 20 letters/);
  await bad([row('A', 90), row('B', 90), row('F', 0)], /start lower than the one above/);
  await bad([row('A', 90), row('B', 95), row('F', 0)], /start lower/);
  await bad([row('A', 90), row('F', 50)], /lowest letter has to start at 0/);
  await bad([row('A', 90), row('A', 80), row('F', 0)], /same letter/);
  await bad([row('A', 89.5), row('F', 0)], /whole number/);
  await bad([row('A', 101), row('F', 0)], /whole number/);
  await bad([row('', 90), row('F', 0)], /1 to 4 characters/);
  await bad([row('Great', 90), row('F', 0)], /1 to 4 characters/);
  for (const p of [{ scale: PLAIN }, { round_up: true }, { scale: PLAIN, round_up: 'yes' }, { scale: 'A', round_up: true },
    { scale: PLAIN, round_up: true, extra: 1 }, { scale: [{ letter: 'A', from: 90, x: 1 }, row('F', 0)], round_up: true }, null]) {
    await rejects(draft(admin, null, p), '22023', /invalid settings/);
  }
  assert.equal((await page(admin)).draft, null);
});
