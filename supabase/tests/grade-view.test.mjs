// Points or percent on the Grades page (docs/class-grade-design.md): the
// class's default and one item's own choice. Run as the real roles.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createObjective, createPublishedReview, createTeacher, enrollStudent } from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('grade-view');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const rejects = (promise, code) => assert.rejects(promise, (e) => (assert.equal(e.code, code, e.message), true));
const CLASS = 'select public.set_course_grade_view($1, $2)';
const ITEM = 'select public.set_item_grade_view($1, $2)';

async function setup() {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1']);
  const student = await enrollStudent(s, c.periods[0].code, 'ana');
  const skill = await createObjective(s, t, 12, 'Moles', c.courseId);
  const review = await createPublishedReview(s, t, [skill.objectiveId], 'Moles practice', c.courseId);
  const [{ id: quiz }] = await s.as(t, "select public.create_test($1, null, 'Quiz', 'quiz') as id", [c.courseId]);
  const act = async (col, id) => (await s.owner(`select id from public.activities where ${col} = $1`, [id]))[0].id;
  return { t, courseId: c.courseId, student, practice: await act('review_id', review), quiz: await act('assessment_id', quiz) };
}
const itemView = async (id) => (await s.owner('select grade_view as v from public.activities where id = $1', [id]))[0].v;
const classView = async (id) => (await s.owner('select grade_view as v from public.courses where id = $1', [id]))[0].v;

test('starts as today: mixed for the class, nothing on an item', async () => {
  const x = await setup();
  assert.deepEqual([await classView(x.courseId), await itemView(x.practice), await itemView(x.quiz)], ['mixed', null, null]);
});

test('an item keeps its own choice when the class changes; choosing what the class does clears it', async () => {
  const x = await setup();
  await s.as(x.t, ITEM, [x.practice, 'points']);
  await s.as(x.t, ITEM, [x.quiz, 'points']); // what "mixed" already does
  assert.deepEqual([await itemView(x.practice), await itemView(x.quiz)], ['points', null]);
  await s.as(x.t, ITEM, [x.quiz, 'percent']);
  assert.equal(await itemView(x.quiz), 'percent');
  await s.as(x.t, CLASS, [x.courseId, 'percent']);
  assert.deepEqual([await classView(x.courseId), await itemView(x.practice)], ['percent', 'points']);
  await s.as(x.t, ITEM, [x.practice, 'percent']);
  assert.equal(await itemView(x.practice), null);
});

test('only the class\'s teacher, and only these values', async () => {
  const x = await setup();
  const other = await createTeacher(s, admin);
  for (const bad of ['grid', null]) {
    await rejects(s.as(x.t, CLASS, [x.courseId, bad]), '22023');
    await rejects(s.as(x.t, ITEM, [x.practice, bad]), '22023');
  }
  await rejects(s.as(x.t, ITEM, [x.practice, 'mixed']), '22023');
  for (const who of [other, x.student]) {
    await rejects(s.as(who, CLASS, [x.courseId, 'points']), '42501');
    await rejects(s.as(who, ITEM, [x.practice, 'points']), '42501');
  }
  // No direct write either.
  await assert.rejects(s.as(x.t, "update public.courses set grade_view = 'points' where id = $1", [x.courseId]));
  assert.deepEqual([await classView(x.courseId), await itemView(x.practice)], ['mixed', null]);
});

test("group by period: on as today; only the class's teacher changes it", async () => {
  const x = await setup();
  const other = await createTeacher(s, admin);
  const GROUP = 'select public.set_course_grades_by_period($1, $2)';
  const on = async () => (await s.owner('select grades_by_period as v from public.courses where id = $1', [x.courseId]))[0].v;
  assert.equal(await on(), true);
  await s.as(x.t, GROUP, [x.courseId, false]);
  assert.equal(await on(), false);
  for (const who of [other, x.student]) await rejects(s.as(who, GROUP, [x.courseId, true]), '42501');
  await rejects(s.as(x.t, GROUP, [x.courseId, null]), '22023');
  await assert.rejects(s.as(x.t, 'update public.courses set grades_by_period = true where id = $1', [x.courseId]));
  assert.equal(await on(), false);
});
