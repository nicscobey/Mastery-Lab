// Game mode, step 3 (docs/game-mode-design.md, GS1): stars, decided by the
// server inside submit_response. Stars never change answers, levels,
// Proficient, scores or grades.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import {
  buildCourse, choiceFor, createAdmin, createAssignment, createPublishedReview, createTeacher, dealCard, enrollStudent,
  masteryMismatches, startAttempt,
} from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('game-stars');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const rejects = (promise, code) => assert.rejects(promise, (e) => e.code === code, `expected ${code}`);

// Deals the next card and answers it; returns the result with the question.
async function next(student, attemptId, correct = true) {
  const card = await dealCard(s, student, attemptId);
  const [{ r }] = await s.as(student, 'select public.submit_response($1, $2) as r',
    [card.item_id, await choiceFor(s, card.item_id, correct)]);
  const [{ q }] = await s.owner('select question_id as q from public.attempt_items where id = $1', [card.item_id]);
  return { ...r, question: q, item: card.item_id };
}

// Like next(), but the card was shown `seconds` ago (for Fluent's timing).
async function timed(student, attemptId, seconds, correct = true) {
  const card = await dealCard(s, student, attemptId);
  await s.begin();
  try {
    await s.query('alter table public.attempt_items disable trigger attempt_items_append_only');
    await s.query('update public.attempt_items set issued_at = clock_timestamp() - make_interval(secs => $2) where id = $1', [card.item_id, seconds]);
    await s.query('alter table public.attempt_items enable trigger attempt_items_append_only');
    await s.commit();
  } catch (error) {
    await s.rollback();
    throw error;
  }
  const [{ r }] = await s.as(student, 'select public.submit_response($1, $2) as r',
    [card.item_id, await choiceFor(s, card.item_id, correct)]);
  return r;
}

const kinds = (r) => (r.stars?.reasons ?? []).map((x) => x.kind);
const myStars = async (student, assignmentId, attemptId = null) =>
  (await s.as(student, 'select public.my_stars($1, $2) as r', [assignmentId, attemptId]))[0].r;
const courseOf = async (classId) => (await s.owner('select course_id from public.classes where id = $1', [classId]))[0].course_id;

test('right 1, wrong 0, comeback +1, reaching Proficient +5 once; stars never change levels', async () => {
  const course = await buildCourse(s, admin, { questionsPerObjective: 10 });
  const student = await enrollStudent(s, course.code);
  // Well above this test's answers, so the daily goal stays out of it.
  await s.owner('update public.courses set daily_star_goal = 100 where id = $1', [await courseOf(course.classId)]);
  const { attempt_id: attemptId } = await startAttempt(s, student, course.assignmentId);
  const last = new Map(); // question -> was the last answer right?
  let wasProficient = false;
  let total = 0;
  let proficientAwards = 0;
  let wasFluent = false;
  let fluentPaid = false; // once, even if it's lost and reached again
  const fluent = async () => (await s.as(student, 'select coalesce(bool_or(is_fluent), false) as f from public.student_objective_fluency where assignment_id = $1', [course.assignmentId]))[0].f;
  // A wrong answer every 4th card, so questions come back after a miss.
  for (let i = 0; i < 30; i += 1) {
    const correct = i % 4 !== 1;
    const r = await next(student, attemptId, correct);
    const expected = [];
    if (correct) expected.push('right');
    if (correct && last.get(r.question) === false) expected.push('comeback');
    if (r.objective.is_mastered && !wasProficient && proficientAwards === 0) expected.push('proficient');
    // Test answers take no time, so repeats count toward Fluent by its rule.
    const isFluent = await fluent();
    if (isFluent && !wasFluent && !fluentPaid) { expected.push('fluent'); fluentPaid = true; }
    wasFluent = isFluent;
    assert.deepEqual(kinds(r), expected, `card ${i + 1}`);
    if (expected.includes('proficient')) proficientAwards += 1;
    const value = { right: 1, comeback: 1, proficient: 5, fluent: 10 };
    assert.equal(r.stars.earned, expected.reduce((n, k) => n + value[k], 0));
    total += r.stars.earned;
    last.set(r.question, correct);
    wasProficient = r.objective.is_mastered;
  }
  assert.equal(proficientAwards, 1, 'reaching Proficient paid once');
  const [{ n }] = await s.owner('select coalesce(sum(stars), 0)::int as n from public.star_events where student_id = $1', [student]);
  assert.equal(n, total);
  assert.deepEqual(await masteryMismatches(s, course.assignmentId, student), [], 'levels match a fresh replay');
  const mine = await myStars(student, course.assignmentId, attemptId);
  assert.equal(mine.run, total);
  assert.equal(mine.goal, 100);
  assert.equal(mine.this_week, total);
  assert.equal(mine.last_week, 0);
  assert.equal(mine.days.length, 14);
});

test('the daily goal stops answer stars at 20; Proficient still counts; answers still count for levels', async () => {
  const course = await buildCourse(s, admin, { objectives: 2, questionsPerObjective: 10 });
  const student = await enrollStudent(s, course.code);
  const { attempt_id: attemptId } = await startAttempt(s, student, course.assignmentId);
  let reachedNow = 0;
  let proficient = 0;
  let over = 0;
  for (let i = 0; i < 26; i += 1) {
    const r = await next(student, attemptId, true);
    if (r.stars.goal_reached_now) reachedNow += 1;
    if (kinds(r).includes('proficient')) proficient += 1;
    if (r.stars.over_goal) over += 1;
    assert.ok(r.stars.today <= 20, `today ${r.stars.today}`);
  }
  assert.equal(reachedNow, 1, 'the goal is reached once');
  assert.equal(over, 6, 'answers 21 to 26 earn no answer stars');
  assert.equal(proficient, 2, 'both skills reached Proficient and both paid, goal or not');
  const [{ answers, bonus }] = await s.owner(
    `select coalesce(sum(stars) filter (where kind in ('right', 'comeback')), 0)::int as answers,
            coalesce(sum(stars) filter (where kind = 'proficient'), 0)::int as bonus
       from public.star_events where student_id = $1`, [student]);
  assert.equal(answers, 20);
  assert.equal(bonus, 10);
  const [{ n }] = await s.owner('select count(*)::int as n from public.question_responses where student_id = $1', [student]);
  assert.equal(n, 26, 'every answer was saved');
  assert.deepEqual(await masteryMismatches(s, course.assignmentId, student), []);

  // A second practice in the same class shares the day's goal.
  const reviewId = await createPublishedReview(s, course.teacherId, course.objectives.map((o) => o.objectiveId), 'Second');
  const second = await createAssignment(s, course.teacherId, { reviewId, classId: course.classId });
  const att2 = await startAttempt(s, student, second);
  const r = await next(student, att2.attempt_id, true);
  assert.deepEqual(kinds(r), []);
  assert.equal(r.stars.over_goal, true);
  assert.equal(r.stars.today, 20);
  assert.equal((await myStars(student, second, att2.attempt_id)).run, 0);

  // Another class (or next year's copy) starts at zero.
  const other = await buildCourse(s, admin, { questionsPerObjective: 10 });
  const [{ r: joined }] = await s.as(student, 'select public.join_class($1) as r', [other.code]);
  assert.equal(joined.status, 'joined');
  assert.equal((await myStars(student, other.assignmentId)).today, 0);
  const att3 = await startAttempt(s, student, other.assignmentId);
  assert.deepEqual(kinds(await next(student, att3.attempt_id, true)), ['right']);
});

test('reaching Fluent pays +10 once, on the answer that gets there', async () => {
  const course = await buildCourse(s, admin, { questionsPerObjective: 10 });
  const student = await enrollStudent(s, course.code);
  const { attempt_id: attemptId } = await startAttempt(s, student, course.assignmentId);
  for (let i = 0; i < 10; i += 1) await timed(student, attemptId, 20);
  const seen = [];
  for (const secs of [18, 30, 21.5, 15, 12, 10]) seen.push(kinds(await timed(student, attemptId, secs)));
  // The 4th repeat (15 s) is the third qualifying one: Fluent then, once.
  assert.deepEqual(seen, [['right'], ['right'], ['right'], ['right', 'fluent'], ['right'], ['right']]);
  const [{ n }] = await s.owner("select count(*)::int as n from public.star_events where student_id = $1 and kind = 'fluent'", [student]);
  assert.equal(n, 1);
});

test('with the Quest look and stars off, answers earn nothing and my_stars is null', async () => {
  const course = await buildCourse(s, admin, { questionsPerObjective: 10 });
  const student = await enrollStudent(s, course.code);
  await s.as(course.teacherId, "select public.save_game_settings($1, '{\"quest\": false}')", [await courseOf(course.classId)]);
  const { attempt_id: attemptId } = await startAttempt(s, student, course.assignmentId);
  const r = await next(student, attemptId, true);
  assert.equal(r.is_correct, true);
  assert.equal(r.stars, null);
  assert.equal(await myStars(student, course.assignmentId), null);
  const [{ n }] = await s.owner('select count(*)::int as n from public.star_events where student_id = $1', [student]);
  assert.equal(n, 0);
});

test('a voided card earns nothing', async () => {
  const course = await buildCourse(s, admin, { questionsPerObjective: 10 });
  const student = await enrollStudent(s, course.code);
  const { attempt_id: attemptId } = await startAttempt(s, student, course.assignmentId);
  const card = await dealCard(s, student, attemptId);
  await s.as(student, "select public.record_practice_event($1, 'left', $2, '{\"reason\": \"tab_hidden\"}'::jsonb)", [attemptId, card.item_id]);
  await rejects(s.as(student, 'select public.submit_response($1, $2)', [card.item_id, await choiceFor(s, card.item_id, true)]), '22023');
  const [{ n }] = await s.owner('select count(*)::int as n from public.star_events where student_id = $1', [student]);
  assert.equal(n, 0);
});

test('who sees stars: the student their own, the teacher their periods; nobody writes them', async () => {
  const course = await buildCourse(s, admin, { questionsPerObjective: 10 });
  const student = await enrollStudent(s, course.code, 'a');
  const classmate = await enrollStudent(s, course.code, 'b');
  const otherTeacher = await createTeacher(s, admin);
  const { attempt_id: attemptId } = await startAttempt(s, student, course.assignmentId);
  await next(student, attemptId, true);
  await next(student, attemptId, true);

  const count = async (uid) => (await s.as(uid, 'select count(*)::int as n from public.star_events'))[0].n;
  assert.equal(await count(student), 2);
  assert.equal(await count(classmate), 0, "a classmate can't see another student's stars");
  assert.equal(await count(course.teacherId), 2);
  assert.equal(await count(otherTeacher), 0);

  // my_stars: only a student in the practice's period, and only their own.
  assert.equal((await myStars(classmate, course.assignmentId, attemptId)).run, 0, "another student's run reads as nothing");
  await rejects(s.as(otherTeacher, 'select public.my_stars($1)', [course.assignmentId]), '42501');
  const outsider = await enrollStudent(s, (await buildCourse(s, admin)).code, 'c');
  await rejects(s.as(outsider, 'select public.my_stars($1)', [course.assignmentId]), '42501');
  await s.begin();
  try {
    await s.query('set local role anon');
    await rejects(s.query('select public.my_stars($1)', [course.assignmentId]), '42501');
  } finally {
    await s.rollback().catch(() => {});
  }

  const [{ course_id: courseId }] = await s.owner('select course_id from public.classes where id = $1', [course.classId]);
  await rejects(s.as(student, `insert into public.star_events (course_id, class_id, assignment_id, student_id, kind, stars, school_day)
    values ($1, $2, $3, $4, 'fluent', 10, current_date)`, [courseId, course.classId, course.assignmentId, student]), '42501');
  await rejects(s.as(student, 'update public.star_events set stars = 10'), '42501');
  await rejects(s.as(course.teacherId, 'delete from public.star_events'), '42501');
  await rejects(s.as(student, "select private.award_stars($1, $2, $3, null, null, null, null, null, true, null, false)",
    [student, course.assignmentId, course.classId]), '42501');
  // Append-only, even for the owner.
  await assert.rejects(s.owner('update public.star_events set stars = 10 where student_id = $1', [student]));

  // A student removed from the period keeps their stars; my_stars refuses.
  await s.as(course.teacherId, 'select public.remove_student($1, $2)', [course.classId, student]);
  await rejects(s.as(student, 'select public.my_stars($1)', [course.assignmentId]), '42501');
  assert.equal(await count(course.teacherId), 2);
});
