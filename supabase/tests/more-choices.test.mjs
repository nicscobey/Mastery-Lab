// K1: up to 20 answer choices (docs/canvas-import-phase-2-design.md step 1;
// docs/review/more-choices.md). A question with 20 saves, activates, is dealt
// in practice with all 20 shuffled and answered; 21 is refused; questions
// with fewer read exactly as before.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { answer, buildCourse, createAdmin, createAssignment, createPublishedReview, dealCard, enrollStudent, startAttempt } from './lib/fixtures.mjs';

let s;
let course;
let student;
before(async () => {
  s = await Session.open('more-choices');
  const admin = await createAdmin(s);
  course = await buildCourse(s, admin);
  student = await enrollStudent(s, course.code, 'chooser');
});
after(async () => {
  await s.close();
});

const rejects = (promise, code, message) =>
  assert.rejects(promise, (e) => (assert.equal(e.code, code, e.message), !message || message.test(e.message)));
const letters = (n) => Array.from({ length: n }, (_, i) => `Choice ${'ABCDEFGHIJKLMNOPQRSTU'[i]}`);
let skill;
const create = async (choices, correct = 1) => {
  skill ??= (await s.as(course.teacherId, "select public.create_objective(c.course_id, null, null, 'Long lists', null) as id from public.classes c where c.id = $1", [course.classId]))[0].id;
  return s.as(course.teacherId, `select public.create_question($1, 'Pick one', $2::text[], $3, null) as q`, [skill, choices, correct]);
};

test('a question with 20 choices saves, activates and is dealt with all 20; 21 is refused', async () => {
  const [{ q }] = await create(letters(20), 20);
  await s.as(course.teacherId, 'select public.activate_question($1)', [q]);
  const [{ n }] = await s.owner('select count(*)::int as n from public.question_choices where question_id = $1', [q]);
  assert.equal(n, 20);
  const [key] = await s.owner('select ch.position from public.question_answer_keys k join public.question_choices ch on ch.id = k.correct_choice_id where k.question_id = $1', [q]);
  assert.equal(key.position, 20);

  await rejects(create(letters(21)), '22023', /2-20 choices/);
  await rejects(create(letters(1)), '22023', /2-20 choices/);

  // Practice on that skill (a practice needs 10 questions; the others have 4
  // choices, as before): when the long one is dealt it carries all 20, and the
  // last one is right.
  for (let i = 0; i < 9; i += 1) {
    const [{ q: other }] = await create(['Right', 'Wrong 1', 'Wrong 2', 'Wrong 3']);
    await s.as(course.teacherId, 'select public.activate_question($1)', [other]);
  }
  const reviewId = await createPublishedReview(s, course.teacherId, [skill], 'Long lists');
  const assignmentId = await createAssignment(s, course.teacherId, { reviewId, classId: course.classId });
  const attempt = await startAttempt(s, student, assignmentId);
  const sizes = new Map();
  for (let i = 0; i < 10 && !sizes.has(q); i += 1) {
    const card = await dealCard(s, student, attempt.attempt_id);
    const [item] = await s.owner('select question_id, cardinality(choice_order) as n from public.attempt_items where id = $1', [card.item_id]);
    sizes.set(item.question_id, item.n);
    await answer(s, student, card.item_id, true);
    const [done] = await s.owner('select is_correct from public.question_responses where attempt_item_id = $1', [card.item_id]);
    assert.equal(done.is_correct, true);
  }
  assert.equal(sizes.get(q), 20);
  assert.ok([...sizes].every(([id, n]) => id === q || n === 4), 'the 4-choice questions are dealt as before');
});
