// Migration 18: the "struggling" watch flag and guided-tutorial progress.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import {
  answer, buildCourse, createAdmin, createUser, dealCard, enrollStudent, startAttempt,
} from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('watch-tutorials');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

// Answers `count` cards in an open session; `correct(i)` decides each one.
async function answerCards(student, attemptId, count, correct) {
  for (let i = 0; i < count; i += 1) {
    const card = await dealCard(s, student, attemptId);
    await answer(s, student, card.item_id, correct(i));
  }
}
const struggling = (uid, assignmentId) =>
  s.as(uid, 'select student_id, recent_answers, recent_correct from public.student_struggling where assignment_id = $1', [assignmentId]);

test('struggling: flagged at 20 answers with fewer than 10 right, not before', async () => {
  const course = await buildCourse(s, admin, { mode: 'formative', questionsPerObjective: 10 });
  const student = await enrollStudent(s, course.code);
  const { attempt_id: attemptId } = await startAttempt(s, student, course.assignmentId);

  await answerCards(student, attemptId, 19, (i) => i < 9); // 9 of 19
  assert.deepEqual(await struggling(course.teacherId, course.assignmentId), [], 'needs 20 answers');
  await answerCards(student, attemptId, 1, () => false); // 9 of 20
  assert.deepEqual(await struggling(course.teacherId, course.assignmentId), [
    { student_id: student, recent_answers: 20, recent_correct: 9 },
  ]);

  // Only the class teacher sees it.
  assert.deepEqual(await struggling(student, course.assignmentId), []);
  const otherCourse = await buildCourse(s, admin, { mode: 'formative' });
  assert.deepEqual(await struggling(otherCourse.teacherId, course.assignmentId), []);
});

test('struggling: exactly 10 of the last 20 is not flagged, and only the last 20 count', async () => {
  const course = await buildCourse(s, admin, { mode: 'formative', questionsPerObjective: 10 });
  const student = await enrollStudent(s, course.code);
  const { attempt_id: attemptId } = await startAttempt(s, student, course.assignmentId);

  await answerCards(student, attemptId, 20, (i) => i % 2 === 0); // 10 of 20
  assert.deepEqual(await struggling(course.teacherId, course.assignmentId), []);
  // Five more wrong: the last 20 are now 7 right (answers 6-25).
  await answerCards(student, attemptId, 5, () => false);
  const [row] = await struggling(course.teacherId, course.assignmentId);
  assert.equal(row.recent_answers, 20);
  assert.equal(row.recent_correct, 7);
});

test('struggling: Ignore clears it until 20 new answers are under 50% again', async () => {
  const course = await buildCourse(s, admin, { mode: 'formative', questionsPerObjective: 10 });
  const student = await enrollStudent(s, course.code);
  const { attempt_id: attemptId } = await startAttempt(s, student, course.assignmentId);
  await answerCards(student, attemptId, 20, () => false);
  assert.equal((await struggling(course.teacherId, course.assignmentId)).length, 1);

  await s.as(course.teacherId, 'select public.dismiss_watch($1, $2)', [student, course.assignmentId]);
  assert.deepEqual(await struggling(course.teacherId, course.assignmentId), []);
  await answerCards(student, attemptId, 19, () => false);
  assert.deepEqual(await struggling(course.teacherId, course.assignmentId), [], 'only answers after Ignore count');
  await answerCards(student, attemptId, 1, () => false);
  assert.equal((await struggling(course.teacherId, course.assignmentId)).length, 1);
});

test('tutorials: completing is idempotent, private to the user, and reset clears only your own', async () => {
  const a = await createUser(s, 'tutorial-a');
  const b = await createUser(s, 'tutorial-b');
  const complete = (uid, key) => s.as(uid, 'select public.complete_tutorial($1)', [key]);
  const mine = async (uid) =>
    (await s.as(uid, 'select user_id, tutorial_key from public.user_tutorials order by tutorial_key')).map((r) => [r.user_id, r.tutorial_key]);

  await complete(a, 'student_home');
  await complete(a, 'student_home');
  await complete(a, 'student_practice');
  await complete(b, 'teacher_home');
  assert.deepEqual(await mine(a), [[a, 'student_home'], [a, 'student_practice']]);
  assert.deepEqual(await mine(b), [[b, 'teacher_home']], "users can't see each other's tutorials");

  await assert.rejects(complete(a, 'Bad Key'), /invalid tutorial key/);
  await assert.rejects(complete(a, null), /invalid tutorial key/);

  await s.as(a, 'select public.reset_tutorials()');
  assert.deepEqual(await mine(a), []);
  assert.deepEqual(await mine(b), [[b, 'teacher_home']]);

  await assert.rejects(s.owner('select public.complete_tutorial($1)', ['student_home']), /authentication required/);
});
