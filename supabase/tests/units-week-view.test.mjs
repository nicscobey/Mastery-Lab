// U5: Week by week (docs/units-page-design.md §3; docs/review/units-week-view.md).
// A class setting, "Students see units as" (List or Week by week, List by
// default). Only the class's own teacher changes it; its students read it
// with the class; a student elsewhere can't read it. The week view itself
// draws on what students already read (U1–U3 cover that hidden entries never
// reach them); the last test checks it again with the class set to Week by
// week.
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
const SET_SWITCH = 'select public.set_student_unit_view_switch($1, $2) as v';
const switchOf = async (uid, courseId) =>
  (await s.as(uid, 'select student_unit_view_switch as v from public.courses where id = $1', [courseId])).map((r) => r.v);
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

test('students can\'t switch views until the class\'s teacher allows it, and only that teacher can', async () => {
  const x = await setup();
  assert.deepEqual(await switchOf(x.student, x.c.courseId), [false], 'off for a new class');
  assert.deepEqual(await switchOf(x.outsider, x.c.courseId), []);
  await rejects(s.as(x.student, SET_SWITCH, [x.c.courseId, true]), '42501');
  await rejects(s.as(x.outsider, SET_SWITCH, [x.c.courseId, true]), '42501');
  await assert.rejects(s.as(x.t2, SET_SWITCH, [x.c.courseId, true]));
  await rejects(s.as(x.t, SET_SWITCH, [x.c.courseId, null]), '22023');
  for (const uid of [x.student, x.t]) {
    await assert.rejects(s.as(uid, 'update public.courses set student_unit_view_switch = true where id = $1', [x.c.courseId]));
  }
  assert.deepEqual(await switchOf(x.t, x.c.courseId), [false], 'nothing changed');
  assert.equal((await s.as(x.t, SET_SWITCH, [x.c.courseId, true]))[0].v, true);
  assert.deepEqual(await switchOf(x.student, x.c.courseId), [true]);
  assert.deepEqual(await viewOf(x.student, x.c.courseId), ['list'], 'the view itself stays');
  assert.equal((await s.as(x.t, SET_SWITCH, [x.c.courseId, false]))[0].v, false);
  assert.deepEqual(await switchOf(x.student, x.c.courseId), [false]);
});

test('Week by week shows students nothing more: a hidden day and what is hidden under it never reach them', async () => {
  const x = await setup();
  const NEW = 'select public.new_unit_note($1, $2, $3, $4, $5, $6, $7, $8, $9) as id';
  const one = async (uid, sql, params) => (await s.as(uid, sql, params))[0];
  const unitId = (await one(x.t, 'select public.create_unit($1, $2) as id', [x.c.courseId, 'Unit 1'])).id;
  const dayOne = (await one(x.t, NEW, [x.c.courseId, unitId, null, 'heading', 'Day one', null, null, '2027-02-01', '2027-02-01'])).id;
  const dayTwo = (await one(x.t, NEW, [x.c.courseId, unitId, null, 'heading', 'Day two', null, null, '2027-02-02', '2027-02-02'])).id;
  const secret = (await one(x.t, NEW, [x.c.courseId, unitId, null, 'text', null, '<p>Pop quiz</p>', 'Pop quiz', null, null])).id;
  await s.as(x.t, 'select public.set_unit_visibility($1, false, null)', [unitId]); // shown (false: not hidden)
  await s.as(x.t, 'select public.set_unit_note_visible($1, true)', [dayOne]);
  await s.as(x.t, SET, [x.c.courseId, 'week']);
  assert.deepEqual(await viewOf(x.student, x.c.courseId), ['week']);
  const seen = async (uid) =>
    (await s.as(uid, 'select title from public.unit_notes where id = any($1::uuid[]) order by title', [[dayOne, dayTwo, secret]])).map((r) => r.title);
  const items = async (uid) =>
    (await s.as(uid, 'select note_id from public.activities where note_id = any($1::uuid[])', [[dayOne, dayTwo, secret]])).map((r) => r.note_id);
  // Only the shown day's words reach the student. (Their unit's activities
  // rows, which hold only ids, kinds and order, are readable as since U1;
  // the week view gets every title and word from unit_notes.)
  assert.deepEqual(await seen(x.student), ['Day one']);
  assert.deepEqual(
    (await s.as(x.student, 'select count(*)::int as n from public.unit_notes where body_text ilike $1', ['%Pop quiz%']))[0].n,
    0,
  );
  assert.deepEqual(await seen(x.outsider), []);
  assert.deepEqual(await items(x.outsider), []);
  // The teacher sees all three.
  assert.equal((await seen(x.t)).length, 3);
});
