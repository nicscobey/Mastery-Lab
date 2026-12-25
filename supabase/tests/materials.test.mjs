// Materials (docs/materials-design.md): when each thing last changed, "Mark as
// not finished", and where a deleted unit's things go.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { createAdmin, createAssignment, createCourse, createObjective, createPublishedReview, createTeacher, enrollStudent, practice } from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('materials');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const call = async (uid, sql, params = []) => (await one(uid, `select public.${sql} as r`, params)).r;
const rejects = (promise, message) => assert.rejects(promise, (e) => message.test(e.message));
const activity = async (id) => (await s.owner('select * from public.activities where id = $1', [id]))[0];
const activityOf = async (column, id) => (await s.owner(`select id from public.activities where ${column} = $1`, [id]))[0].id;

/** Makes the thing look untouched since long ago, does something, and says if it counts as changed. */
async function changes(table, id, act) {
  await s.owner(`alter table public.${table} disable trigger user`);
  await s.owner(`update public.${table} set changed_at = '2020-01-01' where id = $1`, [id]);
  await s.owner(`alter table public.${table} enable trigger user`);
  await act();
  const [row] = await s.owner(`select changed_at > '2020-01-02' as changed from public.${table} where id = $1`, [id]);
  return row.changed;
}

test('last changed: a teacher\'s changes count, moving a neighbor and students\' work don\'t', async () => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['Period 1']);
  const student = await enrollStudent(s, c.periods[0].code, 'ana');
  const unit = await call(t, 'create_unit($1, $2)', [c.courseId, 'Unit 1']);
  const skill = await createObjective(s, t, 11, 'Moles', c.courseId);
  const review = await createPublishedReview(s, t, [skill.objectiveId], 'Moles practice', c.courseId);
  const act = await activityOf('review_id', review);
  const page = await call(t, "new_resource($1, null, null, 'Page')", [c.courseId]);
  const pageAct = await activityOf('resource_id', page);

  assert.equal(await changes('activities', act, () => call(t, "update_review($1, 'Moles practice 2', null)", [review])), true, 'its name');
  assert.equal(await changes('activities', act, () => call(t, 'move_activity($1, $2, null)', [act, unit])), true, 'its unit');
  assert.equal(await changes('activities', act, () => call(t, 'move_activity($1, null, 1)', [act])), true, 'back to No unit');
  assert.equal(await changes('activities', act, () => call(t, 'move_activity($1, null, 1)', [pageAct])), false, 'a neighbor moving');
  assert.equal(await changes('activities', pageAct, () => call(t, 'set_resource_visible($1, true)', [page])), true, 'showing it');

  let assignment;
  assert.equal(await changes('activities', act, async () => {
    assignment = await createAssignment(s, t, { reviewId: review, classId: c.periods[0].id, questionsPerAttempt: 5 });
  }), true, 'assigning it');
  assert.equal(await changes('activities', act, () => practice(s, student, assignment, 5, () => true)), false, 'a student practicing');
  assert.equal(await changes('learning_objectives', skill.objectiveId, () => practice(s, student, assignment, 5, () => true)), false, 'a student practicing a skill');
  assert.equal(await changes('learning_objectives', skill.objectiveId, () => call(t, 'archive_question($1)', [skill.questionIds[0]])), true, 'its questions');
  assert.equal(await changes('learning_objectives', skill.objectiveId, () => createMore(t, skill.objectiveId)), true, 'a new question');
});
const createMore = (t, objective) => call(t, "create_question($1, 'More?', array['Yes', 'No'], 1, null)", [objective]);

test('not finished: only the class\'s teacher can mark it', async () => {
  const t = await createTeacher(s, admin);
  const stranger = await createTeacher(s, admin);
  const helper = await createTeacher(s, admin);
  const co = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Bio', ['Period 1']);
  const student = await enrollStudent(s, c.periods[0].code, 'ben');
  await call(t, "add_class_teacher($1, $2, 'helper', null, null, true)", [c.courseId, helper]);
  await call(t, "add_class_teacher($1, $2, 'co_teacher', null, null, true)", [c.courseId, co]);
  const act = await activityOf('resource_id', await call(t, "new_resource($1, null, null, 'Page')", [c.courseId]));

  await call(t, 'set_not_finished($1, true)', [act]);
  assert.equal((await activity(act)).not_finished, true);
  await call(co, 'set_not_finished($1, false)', [act]);
  assert.equal((await activity(act)).not_finished, false, 'a co-teacher can');
  for (const uid of [stranger, helper, student]) {
    await rejects(call(uid, 'set_not_finished($1, true)', [act]), /not found or not permitted|teacher/);
  }
  assert.equal((await activity(act)).not_finished, false);
});

test('deleting a unit: its things go to the end of the unit chosen, or to No unit', async () => {
  const t = await createTeacher(s, admin);
  const stranger = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Phys', ['Period 1']);
  const other = await createCourse(s, t, 'Astro', ['Period 1']);
  const unit = (course, title) => call(t, 'create_unit($1, $2)', [course, title]);
  const [u1, u2, u3] = [await unit(c.courseId, 'One'), await unit(c.courseId, 'Two'), await unit(c.courseId, 'Three')];
  const elsewhere = await unit(other.courseId, 'Stars');
  const page = async (u, title) => activityOf('resource_id', await call(t, 'new_resource($1, $2, null, $3)', [c.courseId, u, title]));
  const a = await page(u1, 'a');
  const b = await page(u2, 'b');
  const d = await page(u2, 'd');
  const skill = await call(t, "create_objective($1, $2, null, 'Vectors', null)", [c.courseId, u2]);
  await call(t, 'set_current_unit($1, $2)', [c.courseId, u2]);

  await rejects(call(t, 'delete_unit_into($1, $2)', [u2, elsewhere]), /./);
  await rejects(call(t, 'delete_unit_into($1, $1)', [u2]), /another unit/);
  await rejects(call(stranger, 'delete_unit_into($1, $2)', [u2, u1]), /not found or not permitted/);
  assert.equal((await activity(b)).unit_id, u2, 'nothing moved');

  await call(t, 'delete_unit_into($1, $2)', [u2, u1]);
  const places = async (u) => (await s.owner('select id, position from public.activities where course_id = $1 and unit_id is not distinct from $2 order by position', [c.courseId, u])).map((r) => [r.id, r.position]);
  assert.deepEqual(await places(u1), [[a, 1], [b, 2], [d, 3]]);
  assert.equal((await s.owner('select unit_id from public.learning_objectives where id = $1', [skill]))[0].unit_id, u1);
  assert.deepEqual((await s.owner('select id from public.units where course_id = $1 order by position', [c.courseId])).map((r) => r.id), [u1, u3]);
  assert.equal((await s.owner('select current_unit_id from public.courses where id = $1', [c.courseId]))[0].current_unit_id, null);

  await call(t, 'delete_unit_into($1, null)', [u1]);
  assert.deepEqual(await places(null), [[a, 1], [b, 2], [d, 3]]);
});

test('a closed class: showing a test\'s questions works, and isn\'t a change to the test', async () => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Old', ['Period 1']);
  const quiz = await call(t, "create_test($1, null, 'Final', 'test')", [c.courseId]);
  const act = await activityOf('assessment_id', quiz);
  await s.owner('update public.courses set closed_at = now() where id = $1', [c.courseId]);
  assert.equal(await changes('activities', act, () => call(t, 'show_test_questions_after_close($1, true)', [quiz])), false);
  const [row] = await s.owner('select show_questions_after_close as shown from public.assessments where id = $1', [quiz]);
  assert.equal(row.shown, true);
  await rejects(call(t, 'set_not_finished($1, true)', [act]), /this class is closed/);
  // The files after this one share the database: a closed class holds its whole year.
  await s.owner('update public.courses set closed_at = null where id = $1', [c.courseId]);
});

test('a class the school moved: its new teacher can, its old one can\'t', async () => {
  const [from, to] = [await createTeacher(s, admin), await createTeacher(s, admin)];
  const c = await createCourse(s, from, 'Moved', ['Period 1']);
  const [u1, u2] = [await call(from, "create_unit($1, 'One')", [c.courseId]), await call(from, "create_unit($1, 'Two')", [c.courseId])];
  const act = await activityOf('resource_id', await call(from, "new_resource($1, $2, null, 'Page')", [c.courseId, u1]));
  await call(admin, 'admin_move_classes($1::uuid[], $2)', [[c.courseId], to]);
  await rejects(call(from, 'set_not_finished($1, true)', [act]), /not found or not permitted/);
  await rejects(call(from, 'delete_unit_into($1, $2)', [u1, u2]), /not found or not permitted/);
  assert.deepEqual(await s.as(from, 'select id from public.activities where id = $1', [act]), [], 'nor find it');
  await call(to, 'set_not_finished($1, true)', [act]);
  await call(to, 'delete_unit_into($1, $2)', [u1, u2]);
  const now = await activity(act);
  assert.deepEqual([now.not_finished, now.unit_id], [true, u2]);
});
