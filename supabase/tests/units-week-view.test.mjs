// U5: Week by week (docs/units-page-design.md §3; docs/review/units-week-view.md).
// A class setting, "Students see units as" (List or Week by week, List by
// default). Only the class's own teacher changes it; its students read it
// with the class; a student elsewhere can't read it. The week view itself
// draws on what students already read (U1–U3 cover that hidden entries never
// reach them), so these tests are about the setting.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createTeacher, enrollStudent } from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('units-week-view');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const rejects = (promise, code) => assert.rejects(promise, (e) => (assert.equal(e.code, code, e.message), true));
const SET = 'select public.set_student_unit_view($1, $2) as v';
const viewOf = async (uid, courseId) =>
  (await s.as(uid, 'select student_unit_view as v from public.courses where id = $1', [courseId])).map((r) => r.v);

async function setup() {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1']);
  const student = await enrollStudent(s, c.periods[0].code, 'p1');
  const t2 = await createTeacher(s, admin);
  const c2 = await createCourse(s, t2, 'Physics', ['P1']);
  const outsider = await enrollStudent(s, c2.periods[0].code, 'outside');
  return { t, t2, c, student, outsider };
}

test('every class starts as List, and its students read it with the class', async () => {
  const x = await setup();
  assert.deepEqual(await viewOf(x.t, x.c.courseId), ['list']);
  assert.deepEqual(await viewOf(x.student, x.c.courseId), ['list']);
  assert.deepEqual(await viewOf(x.outsider, x.c.courseId), [], 'a student in another class reads nothing');
});

test('the class\'s teacher sets Week by week and back; nothing else is accepted', async () => {
  const x = await setup();
  assert.equal((await s.as(x.t, SET, [x.c.courseId, 'week']))[0].v, 'week');
  assert.deepEqual(await viewOf(x.student, x.c.courseId), ['week']);
  assert.equal((await s.as(x.t, SET, [x.c.courseId, 'list']))[0].v, 'list');
  await rejects(s.as(x.t, SET, [x.c.courseId, 'grid']), '22023');
  await rejects(s.as(x.t, SET, [x.c.courseId, null]), '22023');
  assert.deepEqual(await viewOf(x.t, x.c.courseId), ['list']);
});

test('as the student, another teacher or an outsider: refused, and nothing changes', async () => {
  const x = await setup();
  await rejects(s.as(x.student, SET, [x.c.courseId, 'week']), '42501');
  await rejects(s.as(x.outsider, SET, [x.c.courseId, 'week']), '42501');
  await assert.rejects(s.as(x.t2, SET, [x.c.courseId, 'week']));
  // No direct write either: classes are read-only to everyone but these functions.
  await assert.rejects(s.as(x.student, 'update public.courses set student_unit_view = $2 where id = $1', [x.c.courseId, 'week']));
  await assert.rejects(s.as(x.t, 'update public.courses set student_unit_view = $2 where id = $1', [x.c.courseId, 'week']));
  assert.deepEqual(await s.owner('select student_unit_view as v from public.courses where id = $1', [x.c.courseId]), [{ v: 'list' }]);
});
