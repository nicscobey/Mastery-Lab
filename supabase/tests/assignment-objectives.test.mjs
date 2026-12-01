// Migration 16: adding and removing an assignment's objectives.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session, settle, settlesWithin } from './lib/db.mjs';
import {
  buildCourse, createAdmin, createObjective, dealCard, enrollStudent, practice, startAttempt,
} from './lib/fixtures.mjs';

let s;
let other;
let admin;
before(async () => {
  s = await Session.open('assignment-objectives');
  other = await Session.open('assignment-objectives-b');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
  await other.close();
});

const add = (uid, assignmentId, ids) => s.as(uid, 'select public.add_assignment_objectives($1, $2::uuid[])', [assignmentId, ids]);
const remove = (uid, assignmentId, id) => s.as(uid, 'select public.remove_assignment_objective($1, $2)', [assignmentId, id]);
const objectivesOf = async (assignmentId) =>
  (await s.owner('select objective_id, position, added_at is not null as added from public.assignment_objectives where assignment_id = $1 order by position', [assignmentId]));

test('practice: adding after students practiced recalculates mastery over the new total', async () => {
  const course = await buildCourse(s, admin, { mode: 'formative', questionsPerObjective: 10 });
  const student = await enrollStudent(s, course.code);
  await practice(s, student, course.assignmentId, 10, true); // masters the only objective
  const pct = async () => Number((await s.owner('select current_pct from public.assignment_progress where student_id = $1', [student]))[0].current_pct);
  assert.equal(await pct(), 100);

  const { objectiveId: extra } = await createObjective(s, course.teacherId, 10, 'Extra');
  await add(course.teacherId, course.assignmentId, [extra]);
  assert.equal(await pct(), 50, 'one of two objectives mastered');
  const rows = await objectivesOf(course.assignmentId);
  assert.deepEqual(rows.map((r) => [r.position, r.added]), [[1, false], [2, true]]);
  const [{ mastered }] = await s.owner('select count(*)::int as mastered from public.objective_mastery where student_id = $1 and is_mastered', [student]);
  assert.equal(mastered, 1, 'existing objective mastery is unchanged');

  // The loop deals the new (unmastered) objective next.
  const session = await startAttempt(s, student, course.assignmentId);
  const card = await dealCard(s, student, session.attempt_id);
  assert.equal(card.objective_id, extra);
});

test('graded: adding is allowed before history and refused after', async () => {
  const course = await buildCourse(s, admin, { questionsPerObjective: 10 });
  const { objectiveId: a } = await createObjective(s, course.teacherId, 10, 'Before');
  await add(course.teacherId, course.assignmentId, [a]);
  assert.equal((await objectivesOf(course.assignmentId)).length, 2);

  const student = await enrollStudent(s, course.code);
  await startAttempt(s, student, course.assignmentId); // history now exists
  const { objectiveId: b } = await createObjective(s, course.teacherId, 10, 'After');
  await assert.rejects(add(course.teacherId, course.assignmentId, [b]), /only gain objectives before any student has practiced/);
});

test('checks: owner, duplicate, pool, archived, other teacher', async () => {
  const course = await buildCourse(s, admin, { mode: 'formative', questionsPerObjective: 10 });
  const existing = course.objectives[0].objectiveId;
  await assert.rejects(add(course.teacherId, course.assignmentId, [existing]), /already in this assignment/);
  const { objectiveId: small } = await createObjective(s, course.teacherId, 3, 'Small');
  await assert.rejects(add(course.teacherId, course.assignmentId, [small]), /fewer than 10 active questions/);
  const otherCourse = await buildCourse(s, admin, { mode: 'formative', questionsPerObjective: 10 });
  await assert.rejects(add(otherCourse.teacherId, course.assignmentId, [otherCourse.objectives[0].objectiveId]), /not found or not permitted/);
  await assert.rejects(add(course.teacherId, course.assignmentId, [otherCourse.objectives[0].objectiveId]), /not found or not permitted/);
  const student = await enrollStudent(s, course.code);
  await assert.rejects(add(student, course.assignmentId, [existing]), /teacher role required/);
});

test('removing: before history only, never the last objective', async () => {
  const course = await buildCourse(s, admin, { objectives: 2, questionsPerObjective: 10 });
  const [o1, o2] = course.objectives.map((o) => o.objectiveId);
  await remove(course.teacherId, course.assignmentId, o2);
  assert.deepEqual((await objectivesOf(course.assignmentId)).map((r) => r.objective_id), [o1]);
  await assert.rejects(remove(course.teacherId, course.assignmentId, o1), /at least one objective/);

  const { objectiveId: o3 } = await createObjective(s, course.teacherId, 10, 'Third');
  await add(course.teacherId, course.assignmentId, [o3]);
  const student = await enrollStudent(s, course.code);
  await startAttempt(s, student, course.assignmentId);
  await assert.rejects(remove(course.teacherId, course.assignmentId, o3), /only be removed before any student has practiced/);
});

test('next_card waits while objectives are being added, then can deal the new one', async () => {
  const course = await buildCourse(s, admin, { mode: 'formative', questionsPerObjective: 10 });
  const student = await enrollStudent(s, course.code);
  await practice(s, student, course.assignmentId, 10, true);
  const session = await startAttempt(s, student, course.assignmentId);
  const { objectiveId: extra } = await createObjective(s, course.teacherId, 10, 'Concurrent');

  await s.begin(course.teacherId);
  await s.query('select public.add_assignment_objectives($1, $2::uuid[])', [course.assignmentId, [extra]]);
  const pending = settle(other.as(student, 'select public.next_card($1) as c', [session.attempt_id]));
  assert.equal(await settlesWithin(pending, 1000), false, 'next_card waits on the assignment lock');
  await s.commit();
  const outcome = await pending;
  assert.ok(outcome.ok, outcome.error?.message);
  assert.equal(outcome.value[0].c.objective_id, extra, 'the first card after the add comes from the new objective');
});
