// add_library_activity (20271214120000): the library adds a lab or lesson to a
// class once, however many pages add it in the same moment.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session, settle, waitUntilBlocked } from './lib/db.mjs';
import { createAdmin, createCourse, createTeacher, createUser, newId } from './lib/fixtures.mjs';

const LESSON = 'lesson-mole-ratios';
const PAGES = 20;
let s;
let monitor;
let admin;
let pages;
before(async () => {
  s = await Session.open('library-add');
  monitor = await Session.open('monitor');
  pages = await Promise.all(Array.from({ length: PAGES }, (_, i) => Session.open(`page ${i}`)));
  admin = await createAdmin(s);
});
after(async () => {
  await Promise.all([s, monitor, ...pages].map((x) => x.close()));
});
const rejects = (promise, code) => assert.rejects(promise, (e) => e.code === code, `expected ${code}`);
const ADD = 'select public.add_library_activity($1, $2, $3) as id';
const add = async (uid, course, unit, lab = LESSON, on = s) => (await on.as(uid, ADD, [course, unit, lab]))[0].id;
const copies = (course, lab = LESSON) => s.owner('select id, unit_id, archived_at from public.activities where course_id = $1 and lab_id = $2', [course, lab]);
async function classOf(t) {
  const { courseId, periods } = await createCourse(s, t, 'Chemistry', ['Period 1']);
  const unit = async (title) => (await s.as(t, 'select public.create_unit($1, $2) as id', [courseId, title]))[0].id;
  return { courseId, periods, units: [await unit('Unit 1'), await unit('Unit 2')] };
}

test('many pages in the same moment: one adds it, the rest are told it\'s there', async () => {
  const t = await createTeacher(s, admin);
  const kinds = {
    'one unit': (c) => () => c.units[0],
    'two units': (c) => (i) => c.units[i % 2],
    'two units and none': (c) => (i) => [...c.units, null][i % 3],
  };
  for (const [name, into] of Object.entries(kinds))
    for (let round = 0; round < 15; round += 1) {
      const c = await classOf(t);
      const unitOf = into(c);
      const ids = await Promise.all(pages.map((p, i) => add(t, c.courseId, unitOf(i), LESSON, p)));
      const added = ids.filter(Boolean);
      const there = await copies(c.courseId);
      assert.equal(added.length, 1, `${name}, round ${round}`);
      assert.deepEqual(there.map((r) => r.id), added);
      assert.equal(there[0].unit_id, unitOf(ids.indexOf(added[0])));
    }
});

test('the page that started first but waited is told it\'s there', async () => {
  const t = await createTeacher(s, admin);
  const c = await classOf(t);
  const [first, second] = pages;
  // First's transaction starts, so its created_at would be the earlier one. Second gets in before it.
  await first.begin(t);
  await first.query('select 1');
  await second.begin(t);
  const [{ id }] = await second.query(ADD, [c.courseId, c.units[1], LESSON]);
  const waiting = settle(first.query(ADD, [c.courseId, c.units[0], LESSON]));
  await waitUntilBlocked(monitor, first);
  await second.commit();
  const { ok, value } = await waiting;
  assert.ok(ok);
  assert.equal(value[0].id, null);
  await first.commit();
  assert.deepEqual((await copies(c.courseId)).map((r) => r.id), [id]);
});

test('if the one before it is undone, the one waiting adds it', async () => {
  const t = await createTeacher(s, admin);
  const c = await classOf(t);
  const [first, second] = pages;
  await first.begin(t);
  await first.query(ADD, [c.courseId, null, LESSON]);
  const waiting = settle(second.as(t, ADD, [c.courseId, c.units[0], LESSON]));
  await waitUntilBlocked(monitor, second);
  await first.rollback();
  const { ok, value } = await waiting;
  assert.ok(ok && value[0].id);
  assert.equal((await copies(c.courseId)).length, 1);
});

test('on purpose, from Units, the same one can go in again; an archived one or another class doesn\'t count', async () => {
  const t = await createTeacher(s, admin);
  const c = await classOf(t);
  const other = await classOf(t);
  const id = await add(t, c.courseId, c.units[0]);
  assert.ok(id);
  assert.equal(await add(t, c.courseId, c.units[1]), null);
  const [{ id: again }] = await s.as(t, 'select public.add_lab_activity($1, $2, $3) as id', [c.courseId, c.units[1], LESSON]);
  assert.ok(again);
  assert.equal((await copies(c.courseId)).length, 2);
  assert.ok(await add(t, c.courseId, c.units[0], 'titration'), 'another lab');
  assert.ok(await add(t, other.courseId, null), 'another class');

  const d = await classOf(t);
  const old = await add(t, d.courseId, null);
  await s.as(t, 'select public.set_lab_activity_archived($1, true)', [old]);
  assert.ok(await add(t, d.courseId, null));
});

test('only the class\'s teachers and co-teachers, only its own units, and only what\'s available', async () => {
  const t = await createTeacher(s, admin);
  const c = await classOf(t);
  const other = await classOf(t);
  const [co, helper, stranger] = [await createTeacher(s, admin), await createTeacher(s, admin), await createTeacher(s, admin)];
  for (const [who, role] of [[co, 'co_teacher'], [helper, 'helper']]) await s.as(t, 'select public.add_class_teacher($1, $2, $3, null::uuid[], null, true)', [c.courseId, who, role]);
  const student = await createUser(s, 'student');
  for (const who of [helper, stranger, student]) await rejects(add(who, c.courseId, null), '42501');
  await rejects(add(t, c.courseId, other.units[0]), '22023');
  await rejects(add(t, newId(), null), '42501');
  await rejects(add(t, c.courseId, null, 'gas-laws'), '22023');
  assert.deepEqual(await copies(c.courseId), []);
  const id = await add(co, c.courseId, c.units[0]);
  assert.ok(id);
  const [{ teacher_id: owner }] = await s.owner('select teacher_id from public.activities where id = $1', [id]);
  assert.equal(owner, t, 'it belongs to the class\'s teacher');
  assert.equal(await add(t, c.courseId, null), null);
});
