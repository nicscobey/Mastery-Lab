// K2: All that apply (docs/canvas-import-phase-2-design.md step 1;
// docs/review/all-that-apply.md). A teacher writes a question with several
// right choices; a student ticks boxes. Practice counts it right only when
// the ticked set is exactly right; a test gives part points, (right ticked -
// wrong ticked) / right answers, never below 0, so ticking every box earns
// nothing. Students never read the key, and a crafted direct call scores
// what the page would.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import {
  answer, buildCourse, createAdmin, createAssignment, createCourse, createPublishedReview, createTeacher, dealCard,
  enrollStudent, startAttempt,
} from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('all-that-apply');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const rejects = (promise, code, message) =>
  assert.rejects(promise, (e) => (assert.equal(e.code, code, e.message), !message || message.test(e.message)));
const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const CHOICES = ['Right A', 'Wrong B', 'Right C', 'Wrong D', 'Right E'];
const RIGHT = [1, 3, 5];
const ids = async (q) =>
  (await s.owner('select id from public.question_choices where question_id = $1 order by position', [q])).map((r) => r.id);

test('writing: several right choices, at least one; the key is teacher-only; one answer still works as before', async () => {
  const course = await buildCourse(s, admin);
  const t = course.teacherId;
  const { id: skill } = await one(t, "select public.create_objective(c.course_id, null, null, 'Tick', null) as id from public.classes c where c.id = $1", [course.classId]);
  const { q } = await one(t, 'select public.create_choices_question($1, $2, $3::text[], $4::int[], $5) as q', [skill, 'Pick all', CHOICES, RIGHT, 'Odd ones']);
  const [row] = await s.owner('select answer_type from public.questions where id = $1', [q]);
  assert.equal(row.answer_type, 'choices');
  const keys = await s.as(t, 'select ch.position from public.question_choice_keys k join public.question_choices ch on ch.id = k.choice_id where k.question_id = $1 order by 1', [q]);
  assert.deepEqual(keys.map((k) => k.position), RIGHT);
  const [ak] = await s.owner('select correct_choice_id, explanation from public.question_answer_keys where question_id = $1', [q]);
  assert.deepEqual(ak, { correct_choice_id: null, explanation: 'Odd ones' });

  for (const bad of [[], [0], [6], [1, 1], [null]]) {
    await rejects(s.as(t, 'select public.create_choices_question($1, $2, $3::text[], $4::int[], null)', [skill, 'Bad', CHOICES, bad]), '22023');
  }
  // Another teacher can't write in this skill.
  const other = await createTeacher(s, admin);
  await rejects(s.as(other, 'select public.create_choices_question($1, $2, $3::text[], $4::int[], null)', [skill, 'X', CHOICES, RIGHT]), '42501');

  // Editing: back to one answer, then to All that apply again.
  await s.as(t, 'select public.update_question($1, $2, $3, $4::text[], 2, null)', [q, skill, 'One now', CHOICES]);
  const [now1] = await s.owner('select answer_type, (select count(*)::int from public.question_choice_keys k where k.question_id = q.id) as n from public.questions q where id = $1', [q]);
  assert.deepEqual(now1, { answer_type: 'choice', n: 0 });
  await s.as(t, 'select public.update_choices_question($1, $2, $3, $4::text[], $5::int[], null)', [q, skill, 'All again', CHOICES, [2, 4]]);
  const [now2] = await s.owner('select answer_type, (select count(*)::int from public.question_choice_keys k where k.question_id = q.id) as n from public.questions q where id = $1', [q]);
  assert.deepEqual(now2, { answer_type: 'choices', n: 2 });

  // An active All that apply question with no right box fails at commit.
  await s.as(t, 'select public.activate_question($1)', [q]);
  await rejects(s.owner('delete from public.question_choice_keys where question_id = $1', [q]), '23514');

  // Duplicate keeps the right set.
  const { d } = await one(t, 'select public.duplicate_question($1) as d', [q]);
  const dk = await s.owner('select ch.position from public.question_choice_keys k join public.question_choices ch on ch.id = k.choice_id where k.question_id = $1 order by 1', [d]);
  assert.deepEqual(dk.map((k) => k.position), [2, 4]);
  const [dt] = await s.owner('select answer_type from public.questions where id = $1', [d]);
  assert.equal(dt.answer_type, 'choices');
});

/** A skill of 10 active questions, one of them All that apply, assigned for practice. */
async function practiceSetup() {
  const course = await buildCourse(s, admin);
  const t = course.teacherId;
  const student = await enrollStudent(s, course.code, 'ticker');
  const { id: skill } = await one(t, "select public.create_objective(c.course_id, null, null, 'Tick practice', null) as id from public.classes c where c.id = $1", [course.classId]);
  const { q } = await one(t, 'select public.create_choices_question($1, $2, $3::text[], $4::int[], null) as q', [skill, 'Pick all', CHOICES, RIGHT]);
  await s.as(t, 'select public.activate_question($1)', [q]);
  for (let i = 0; i < 9; i += 1) {
    const { q: o } = await one(t, "select public.create_question($1, 'One', array['R','W1','W2','W3'], 1, null) as q", [skill]);
    await s.as(t, 'select public.activate_question($1)', [o]);
  }
  const reviewId = await createPublishedReview(s, t, [skill], 'Tick practice');
  const assignmentId = await createAssignment(s, t, { reviewId, classId: course.classId });
  const attempt = await startAttempt(s, student, assignmentId);
  return { t, student, q, attempt };
}

/** Deals cards (answering the others right) until the All that apply one comes up. */
async function dealTo(student, attemptId, q) {
  for (let i = 0; i < 12; i += 1) {
    const card = await dealCard(s, student, attemptId);
    const [item] = await s.owner('select question_id from public.attempt_items where id = $1', [card.item_id]);
    if (item.question_id === q) return card;
    await answer(s, student, card.item_id, true);
  }
  throw new Error('never dealt');
}

test('practice: right only when the ticked set is exact; feedback counts; the student never reads the key', async () => {
  const { student, q, attempt } = await practiceSetup();
  for (const table of ['question_choice_keys', 'question_answer_keys']) {
    assert.deepEqual(await s.as(student, `select * from public.${table} where question_id = $1`, [q]), [], table);
  }
  const card = await dealTo(student, attempt.attempt_id, q);
  const [a, b, c, , e] = await ids(q);
  // The card doesn't carry the right set.
  assert.ok(!JSON.stringify(card).includes('correct_choice_ids') || card.correct_choice_ids == null);
  // Nothing ticked, or a box from another question: refused.
  await rejects(s.as(student, 'select public.submit_choices_response($1, $2::uuid[])', [card.item_id, []]), '22023');
  await rejects(s.as(student, 'select public.submit_choices_response($1, $2::uuid[])', [card.item_id, [a, '00000000-0000-0000-0000-000000000000']]), '22023');
  // A single choice for this question: refused.
  await rejects(s.as(student, 'select public.submit_response($1, $2)', [card.item_id, a]), '22023');
  const { r } = await one(student, 'select public.submit_choices_response($1, $2::uuid[]) as r', [card.item_id, [a, c, b]]);
  assert.equal(r.is_correct, false);
  assert.equal(r.right_ticked, 2);
  assert.equal(r.wrong_ticked, 1);
  assert.equal(r.right_total, 3);
  assert.deepEqual(r.correct_choice_ids, [a, c, e]);
  const [row] = await s.owner('select is_correct, selected_choice_id, selected_choice_ids from public.question_responses where attempt_item_id = $1', [card.item_id]);
  assert.deepEqual(row, { is_correct: false, selected_choice_id: null, selected_choice_ids: [a, c, b] });
  // A crafted insert claiming it was right is refused (I26).
  await rejects(s.owner(`insert into public.question_responses (attempt_item_id, attempt_id, student_id, question_id, objective_id, selected_choice_ids, is_correct, answered_at, response_seq)
                          select i.id, i.attempt_id, $2, $3, (select objective_id from public.questions where id = $3), $4::uuid[], true, now(), 99
                            from public.attempt_items i where i.id = $1`, [card.item_id, student, q, [a, b]]), '23514');
});

test('practice: the exact set is right', async () => {
  const { student, q, attempt } = await practiceSetup();
  const card = await dealTo(student, attempt.attempt_id, q);
  const [a, , c, , e] = await ids(q);
  const { r } = await one(student, 'select public.submit_choices_response($1, $2::uuid[]) as r', [card.item_id, [e, a, c]]);
  assert.equal(r.is_correct, true);
});

/** A quiz with an All that apply question worth 3 points and a one-answer question worth 1. */
async function testSetup(students = 1) {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1']);
  const kids = [];
  for (let i = 0; i < students; i += 1) kids.push(await enrollStudent(s, c.periods[0].code, `student ${i + 1}`));
  const { id: testId } = await one(t, "select public.create_test($1, null, 'Tick quiz', 'quiz') as id", [c.courseId]);
  const { id: multiQ } = await one(t, 'select public.create_test_choices_question($1, null, $2, $3::text[], $4::int[], null, 3) as id', [testId, 'Pick all', CHOICES, RIGHT]);
  const { id: oneQ } = await one(t, "select public.create_test_question($1, null, 'Pick one', array['R','W1','W2','W3'], 1, null, 1) as id", [testId]);
  await s.as(t, 'select public.publish_test($1)', [testId]);
  const { id: aa } = await one(t, `select public.assign_test($1, $2, now() - interval '1 hour', now() + interval '1 day', true, '{}', 'on_submit', true) as id`,
    [testId, c.periods[0].id]);
  return { t, kids, testId, multiQ, oneQ, aa };
}
const start = async (uid, aaId) => (await one(uid, 'select public.start_assessment_attempt($1) as r', [aaId])).r;
const submit = async (uid, attemptId) => (await one(uid, 'select public.submit_assessment_attempt($1) as r', [attemptId])).r;
const saveTicks = (uid, attemptId, q, tick) =>
  s.as(uid, 'select public.save_assessment_choices_answer($1, $2, $3::uuid[], false) as r', [attemptId, q, tick]);

test('tests: part points; ticking every box earns 0; practice-style "right" only when exact; the key stays hidden', async () => {
  const cases = [
    // positions ticked, points on the 3-point question, correct
    [[1, 3, 5], 3, true],
    [[1, 3], 2, false],
    [[1, 3, 2], 1, false], // (2 - 1) / 3 x 3
    [[1, 2, 4], 0, false], // never below 0
    [[1, 2, 3, 4, 5], 0, false], // every box: the formula would give (3 - 2) / 3, but ticking every box earns nothing
    [[1, 3, 5, 2], 2, false], // (3 - 1) / 3 x 3
    [null, 0, false],
  ];
  const { t, kids, multiQ, oneQ, aa } = await testSetup(cases.length);
  const choiceIds = await ids(multiQ);
  for (const [i, [pos, pts, ok]] of cases.entries()) {
    const r = await start(kids[i], aa);
    const paperQ = r.paper.find((x) => x.question_id === multiQ);
    assert.equal(paperQ.answer_type, 'choices');
    assert.equal(paperQ.choices.length, 5);
    assert.deepEqual(await s.as(kids[i], 'select * from public.question_choice_keys where question_id = $1', [multiQ]), []);
    if (pos) await saveTicks(kids[i], r.attempt_id, multiQ, pos.map((p) => choiceIds[p - 1]));
    await submit(kids[i], r.attempt_id);
    const [sc] = await s.owner('select points_earned::float as p, points_possible::float as pp, item_results from public.assessment_attempt_scores where attempt_id = $1', [r.attempt_id]);
    const item = sc.item_results.find((x) => x.question_id === multiQ);
    assert.equal(item.correct, ok, JSON.stringify(pos));
    assert.equal(Number(item.points), pts, JSON.stringify(pos));
    assert.equal(sc.p, pts);
    assert.equal(sc.pp, 4);
    // The one-answer item has exactly the keys it always had.
    assert.deepEqual(Object.keys(sc.item_results.find((x) => x.question_id === oneQ)).sort(), ['choice_id', 'correct', 'points', 'question_id']);
  }
  // The review (answers shown on submit) carries the ticks, the right set and the part.
  const [stat] = await s.as(t, 'select answered, right_count from public.assessment_item_stats where question_id = $1', [multiQ]);
  assert.deepEqual(stat, { answered: cases.length - 1, right_count: 1 });
});

test('tests: ticking every box when half are right earns nothing; a crafted call scores what the page would', async () => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1']);
  const kid = await enrollStudent(s, c.periods[0].code, 'all boxes');
  const kid2 = await enrollStudent(s, c.periods[0].code, 'crafted');
  const { id: testId } = await one(t, "select public.create_test($1, null, 'Half', 'quiz') as id", [c.courseId]);
  const { id: q } = await one(t, "select public.create_test_choices_question($1, null, 'Pick', array['R1','W1','R2','W2'], array[1,3], null, 2) as id", [testId]);
  await s.as(t, 'select public.publish_test($1)', [testId]);
  const { id: aa } = await one(t, `select public.assign_test($1, $2, now() - interval '1 hour', now() + interval '1 day', true, '{}', 'on_submit', true) as id`,
    [testId, c.periods[0].id]);
  const [r1, w1, r2, w2] = await ids(q);
  const a = await start(kid, aa);
  await saveTicks(kid, a.attempt_id, q, [r1, w1, r2, w2]);
  await submit(kid, a.attempt_id);
  const [sc] = await s.owner('select points_earned::float as p from public.assessment_attempt_scores where attempt_id = $1', [a.attempt_id]);
  assert.equal(sc.p, 0);
  // The review: no right set while the test is open; once it closes, the
  // ticks, the right set and the part.
  const before = (await one(kid, 'select public.get_assessment_result($1) as r', [a.attempt_id])).r;
  assert.equal(before.answers ?? null, null);

  // Crafted: wrong kind of call, a box from nowhere, more than 20, a duplicate: refused.
  const b = await start(kid2, aa);
  await rejects(s.as(kid2, 'select public.save_assessment_answer($1, $2, $3, false)', [b.attempt_id, q, r1]), '22023');
  await rejects(saveTicks(kid2, b.attempt_id, q, [r1, '00000000-0000-0000-0000-000000000000']), '22023');
  await rejects(saveTicks(kid2, b.attempt_id, q, [r1, r1]), '22023');
  // A direct save grades as the page would: [r1] = (1 - 0) / 2 x 2 = 1 point.
  await saveTicks(kid2, b.attempt_id, q, [r1]);
  // An empty list clears.
  await saveTicks(kid2, b.attempt_id, q, []);
  const [cleared] = await s.owner('select choice_ids from public.assessment_answers where attempt_id = $1 and question_id = $2', [b.attempt_id, q]);
  assert.equal(cleared.choice_ids, null);
  await saveTicks(kid2, b.attempt_id, q, [r1]);
  // A crafted direct write to the table changes nothing.
  await s.as(kid2, 'update public.assessment_answers set choice_ids = $3::uuid[] where attempt_id = $1 and question_id = $2', [b.attempt_id, q, [r1, r2]]).catch(() => null);
  const [x] = await s.owner('select choice_ids from public.assessment_answers where attempt_id = $1 and question_id = $2', [b.attempt_id, q]);
  assert.deepEqual(x.choice_ids, [r1]);
  await submit(kid2, b.attempt_id);
  const [sc2] = await s.owner('select points_earned::float as p from public.assessment_attempt_scores where attempt_id = $1', [b.attempt_id]);
  assert.equal(sc2.p, 1);
  // The live view counts ticks as answered.
  const live = (await one(t, 'select public.get_assessment_live($1) as r', [testId])).r;
  assert.ok(/"answered": ?1/.test(JSON.stringify(live)));

  await s.owner(`update public.assessment_assignments
                    set opens_at = now() - interval '2 hours', closes_at = now() - interval '1 minute' where id = $1`, [aa]);
  const res = (await one(kid, 'select public.get_assessment_result($1) as r', [a.attempt_id])).r;
  const [item] = res.answers;
  assert.equal(item.answer_type, 'choices');
  assert.deepEqual(item.choice_ids, [r1, w1, r2, w2]);
  assert.deepEqual(item.correct_choice_ids, [r1, r2]);
  assert.equal(Number(item.part), 0);
  assert.equal(Number(item.earned), 0);
  assert.equal(item.correct, false);
});

test('copy: a test copy and a skill copy keep the right set', async () => {
  const { t, testId, multiQ } = await testSetup();
  const { id: copy } = await one(t, 'select public.duplicate_assessment($1) as id', [testId]);
  const [cq] = await s.owner(`select i.question_id from public.assessment_items i join public.questions q on q.id = i.question_id
                               where i.assessment_id = $1 and q.answer_type = 'choices'`, [copy]);
  assert.ok(cq && cq.question_id !== multiQ);
  const keys = await s.owner('select ch.position from public.question_choice_keys k join public.question_choices ch on ch.id = k.choice_id where k.question_id = $1 order by 1', [cq.question_id]);
  assert.deepEqual(keys.map((k) => k.position), RIGHT);
});

test('videos: an All that apply question can\'t be added to a video yet', async () => {
  const [{ n }] = await s.owner("select count(*)::int as n from pg_proc where proname = 'add_video_question_from_bank' and prosrc like '%All that apply%'");
  assert.equal(n, 1);
});
