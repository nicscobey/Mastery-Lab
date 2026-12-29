// Migration 8a: tests (docs/redesign-phase-8-plan.md). Building and
// publishing, random blocks, questions held out of practice (plan check C),
// assigning to periods, the sitting, grading, closing expired attempts,
// release rules, Missing, and who reads what.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session, sleep } from './lib/db.mjs';
import {
  createAdmin, createAssignment, createCourse, createObjective, createPublishedReview, createTeacher, enrollStudent,
  practice,
} from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('tests-core');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const rejects = (promise, code) => assert.rejects(promise, (e) => e.code === code, `expected ${code}`);
const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const CHOICES = ['Right', 'Wrong 1', 'Wrong 2', 'Wrong 3'];

const createTest = async (t, courseId, title = 'Unit 3 quiz') =>
  (await one(t, "select public.create_test($1, null, $2, 'quiz') as id", [courseId, title])).id;
const newQuestion = async (t, testId, objectiveId = null, prompt = 'Q', points = 1) =>
  (await one(t, 'select public.create_test_question($1, $2, $3, $4, 1, null, $5) as id', [testId, objectiveId, prompt, CHOICES, points])).id;
const setItems = (t, testId, items) => s.as(t, 'select public.set_test_items($1, $2::jsonb)', [testId, JSON.stringify(items)]);
const publish = (t, testId) => s.as(t, 'select public.publish_test($1)', [testId]);
// Opened an hour ago (by default), closes in `closesIn` seconds.
const assign = async (t, testId, classId, { opensIn = -3600, closesIn = 86400, release = 'after_close', showAnswers = false, graded = true } = {}) =>
  (await one(
    t,
    `select public.assign_test($1, $2, now() + make_interval(secs => $3::double precision),
       now() + make_interval(secs => $4::double precision), $5, '{}', $6, $7) as id`,
    [testId, classId, opensIn, closesIn, graded, release, showAnswers],
  )).id;
const start = async (uid, aaId) => (await one(uid, 'select public.start_assessment_attempt($1) as r', [aaId])).r;
const submit = async (uid, attemptId) => (await one(uid, 'select public.submit_assessment_attempt($1) as r', [attemptId])).r;
const save = (uid, attemptId, questionId, choiceId, flagged = false) =>
  s.as(uid, 'select public.save_assessment_answer($1, $2, $3, $4) as r', [attemptId, questionId, choiceId, flagged]);
const key = async (questionId) =>
  (await s.owner('select correct_choice_id as id from public.question_answer_keys where question_id = $1', [questionId]))[0].id;
const wrong = async (questionId) =>
  (await s.owner(`select ch.id from public.question_choices ch join public.question_answer_keys k on k.question_id = ch.question_id
                   where ch.question_id = $1 and ch.id <> k.correct_choice_id order by ch.position limit 1`, [questionId]))[0].id;
const held = async (questionId) => (await s.owner('select private.question_held($1) as h', [questionId]))[0].h;

// Moves a period's whole window into the past (it opened 2 hours ago and
// closed `secondsAgo` seconds ago).
const closePeriod = (aaId, secondsAgo = 60) =>
  s.owner(`update public.assessment_assignments
              set opens_at = now() - interval '2 hours', closes_at = now() - make_interval(secs => $2::double precision)
            where id = $1`, [aaId, secondsAgo]);
// Moves an attempt's deadline `secondsAgo` into the past. The update trigger
// only lets a deadline move later, so the fixture turns it off for this one
// change (the owner may; the app can't).
async function expire(attemptId, secondsAgo) {
  await s.begin();
  try {
    await s.query('alter table public.assessment_attempts disable trigger assessment_attempts_update');
    await s.query(`update public.assessment_attempts set started_at = now() - interval '2 hours',
                     deadline_at = now() - make_interval(secs => $2::double precision) where id = $1`, [attemptId, secondsAgo]);
    await s.query('alter table public.assessment_attempts enable trigger assessment_attempts_update');
    await s.commit();
  } catch (error) {
    await s.rollback().catch(() => {});
    throw error;
  }
}

// A class with periods P1 and P2, a student in each, a 12-question skill and
// a published test with two "Only on this test" questions (assigned to
// nothing yet).
async function setup({ periods = ['P1', 'P2'] } = {}) {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', periods);
  const students = [];
  for (const p of c.periods) students.push(await enrollStudent(s, p.code));
  const skill = await createObjective(s, t, 12, 'Moles', c.courseId);
  const testId = await createTest(t, c.courseId);
  const q1 = await newQuestion(t, testId, null, 'Only here 1', 2);
  const q2 = await newQuestion(t, testId, null, 'Only here 2', 3);
  await publish(t, testId);
  // Leaving is only reported here; the lock has its own tests (leaving-a-test.test.mjs).
  await s.owner('update public.assessments set lock_on_leave = false where id = $1', [testId]);
  return { t, c, p1: c.periods[0], p2: c.periods[1], students, skill, testId, q1, q2 };
}

// ---------------------------------------------------------------------------
// Building and publishing

test('create_test: a draft test activity at the end of its unit; quiz or test; your own class only', async () => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1']);
  const [{ id: unitId }] = await s.as(t, "select public.create_unit($1, 'Unit 3') as id", [c.courseId]);
  const { id: labAct } = await one(t, "select public.add_lab_activity($1, $2, 'titration') as id", [c.courseId, unitId]);
  const { id } = await one(t, "select public.create_test($1, $2, ' Unit 3 test ', 'test') as id", [c.courseId, unitId]);
  const [row] = await s.owner(`select t.title, t.kind, t.status, t.time_limit_minutes, a.kind as activity_kind, a.unit_id, a.position
                                 from public.assessments t join public.activities a on a.assessment_id = t.id where t.id = $1`, [id]);
  assert.deepEqual(row, { title: 'Unit 3 test', kind: 'test', status: 'draft', time_limit_minutes: 30, activity_kind: 'test', unit_id: unitId, position: 2 });
  assert.ok(labAct);
  await rejects(s.as(t, "select public.create_test($1, null, 'X', 'exam')", [c.courseId]), '22023');
  const t2 = await createTeacher(s, admin);
  await rejects(s.as(t2, "select public.create_test($1, null, 'X', 'quiz')", [c.courseId]), '42501');
});

test('publish: needs a question; a published test must stay publishable; unpublish only while unassigned', async () => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1']);
  const testId = await createTest(t, c.courseId);
  await rejects(publish(t, testId), '23514');
  const q = await newQuestion(t, testId);
  await publish(t, testId);
  await rejects(setItems(t, testId, []), '23514');
  await s.as(t, 'select public.unpublish_test($1)', [testId]);
  await setItems(t, testId, [{ kind: 'question', question_id: q, points: 4 }]);
  await publish(t, testId);
  await assign(t, testId, c.periods[0].id);
  await rejects(s.as(t, 'select public.unpublish_test($1)', [testId]), '23514');
  await rejects(s.as(t, 'select public.remove_test($1)', [testId]), '23514');
  const [{ points }] = await s.owner('select points::float from public.assessment_items where assessment_id = $1', [testId]);
  assert.equal(points, 4);
});

test('set_test_items: picks from the class\'s skills or the test\'s own hidden skill only', async () => {
  const { t, c, testId, q1, skill } = await setup({ periods: ['P1'] });
  const otherClass = await createCourse(s, t, 'Bio', ['P9']);
  const elsewhere = await createObjective(s, t, 1, 'Cells', otherClass.courseId);
  const otherTest = await createTest(t, c.courseId, 'Other quiz');
  const otherHidden = await newQuestion(t, otherTest);
  await rejects(setItems(t, testId, [{ kind: 'question', question_id: elsewhere.questionIds[0] }]), '42501');
  await rejects(setItems(t, testId, [{ kind: 'question', question_id: otherHidden }]), '42501');
  await setItems(t, testId, [{ kind: 'question', question_id: q1 }, { kind: 'question', question_id: skill.questionIds[0] }]);
  const t2 = await createTeacher(s, admin);
  await rejects(setItems(t2, testId, []), '42501');
});

test('time limit and shuffles lock once a student has started; the title never does', async () => {
  const { t, testId, p1, students } = await setup({ periods: ['P1'] });
  const upd = (limit, title = 'Renamed') =>
    s.as(t, "select public.update_test($1, $2, 'quiz', 'Calculators allowed', $3, true, true)", [testId, title, limit]);
  await upd(45);
  const aa = await assign(t, testId, p1.id);
  await start(students[0], aa);
  await rejects(upd(60), '23514');
  await upd(45, 'Renamed again');
  await rejects(setItems(t, testId, []), '23514');
  await rejects(s.as(t, 'select public.create_test_question($1, null, $2, $3, 1, null, 1)', [testId, 'Late', CHOICES]), '23514');
});

// ---------------------------------------------------------------------------
// Random blocks

test('random block: N different questions from the skill, never one already picked; pool size checked', async () => {
  const { t, c, skill } = await setup({ periods: ['P1'] });
  const testId = await createTest(t, c.courseId, 'Random quiz');
  const picked = skill.questionIds.slice(0, 2);
  await setItems(t, testId, [
    ...picked.map((id) => ({ kind: 'question', question_id: id })),
    { kind: 'random', objective_id: skill.objectiveId, count: 11 },
  ]);
  await rejects(publish(t, testId), '23514');
  await setItems(t, testId, [
    ...picked.map((id) => ({ kind: 'question', question_id: id })),
    { kind: 'random', objective_id: skill.objectiveId, count: 10 },
  ]);
  await publish(t, testId);
  const aa = await assign(t, testId, c.periods[0].id);
  const student = await enrollStudent(s, c.periods[0].code, 'random-student');
  const r = await start(student, aa);
  const ids = r.paper.map((p) => p.question_id);
  assert.equal(ids.length, 12);
  assert.equal(new Set(ids).size, 12);
  assert.deepEqual([...ids].sort(), [...skill.questionIds].sort());
  // Random draws are issued: those questions can't be edited any more.
  const [{ n }] = await s.owner('select count(*)::int as n from public.questions where id = any($1::uuid[]) and first_issued_at is not null', [ids]);
  assert.equal(n, 12);
});

// ---------------------------------------------------------------------------
// Questions held out of practice (plan check C)

test('held: a question saved to a real skill from a test is held while a draft, and never dealt or counted', async () => {
  const { t, c, p1, students, testId, skill } = await setup({ periods: ['P1'] });
  const testDraft = await createTest(t, c.courseId, 'Draft quiz');
  const hq = await newQuestion(t, testDraft, skill.objectiveId, 'Held one');
  assert.equal(await held(hq), true);
  const [hold] = await s.owner('select assessment_id, released_at from public.assessment_question_holds where question_id = $1', [hq]);
  assert.deepEqual(hold, { assessment_id: testDraft, released_at: null });
  const [{ status }] = await s.owner('select status from public.questions where id = $1', [hq]);
  assert.equal(status, 'active');
  // Bank picks aren't held.
  await s.as(t, 'select public.unpublish_test($1)', [testId]);
  const q1 = (await s.owner(`select question_id from public.assessment_items where assessment_id = $1 order by position limit 1`, [testId]))[0].question_id;
  await setItems(t, testId, [{ kind: 'question', question_id: q1 }, { kind: 'question', question_id: skill.questionIds[0] }]);
  assert.equal(await held(skill.questionIds[0]), false);

  // Practice: 12 active questions, one held; dealing never deals it.
  const reviewId = await createPublishedReview(s, t, [skill.objectiveId], 'Moles practice', c.courseId);
  const assignmentId = await createAssignment(s, t, { reviewId, classId: p1.id });
  const { itemIds } = await practice(s, students[0], assignmentId, 25);
  const dealt = await s.owner('select distinct question_id from public.attempt_items where id = any($1::uuid[])', [itemIds]);
  assert.ok(!dealt.some((d) => d.question_id === hq));
  assert.equal(dealt.length, 12);
  // The teacher's skill page reads it from held_questions.
  const rows = await s.as(t, 'select question_id, objective_id, assessment_title, assigned from public.held_questions');
  assert.deepEqual(rows, [{ question_id: hq, objective_id: skill.objectiveId, assessment_title: 'Draft quiz', assigned: false }]);
  // Students can't see holds.
  assert.deepEqual(await s.as(students[0], 'select * from public.held_questions'), []);
  assert.deepEqual(await s.as(students[0], 'select * from public.assessment_question_holds'), []);
});

test('held: counts toward the 10 active questions only when not held', async () => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1']);
  const skill = await createObjective(s, t, 9, 'Moles', c.courseId);
  const testId = await createTest(t, c.courseId);
  const hq = await newQuestion(t, testId, skill.objectiveId, 'Tenth');
  const [{ ok }] = await s.owner('select private.objective_pool_ok($1) as ok', [skill.objectiveId]);
  assert.equal(ok, false);
  await s.as(t, 'select public.release_held_question($1)', [hq]);
  const [{ ok: ok2 }] = await s.owner('select private.objective_pool_ok($1) as ok', [skill.objectiveId]);
  assert.equal(ok2, true);
});

test('held: while any period is open, including a student\'s extra close time; then back in practice', async () => {
  const { t, c, p1, p2, students, testId, skill } = await setup();
  await s.as(t, 'select public.unpublish_test($1)', [testId]);
  const hq = await newQuestion(t, testId, skill.objectiveId, 'Held one');
  await publish(t, testId);
  const a1 = await assign(t, testId, p1.id);
  const a2 = await assign(t, testId, p2.id);
  assert.equal(await held(hq), true);
  await closePeriod(a1);
  assert.equal(await held(hq), true, 'P2 is still open');
  await closePeriod(a2, 600);
  assert.equal(await held(hq), false, 'closed everywhere');
  // A student with 1.5× time on a 30-minute test closes 15 minutes later.
  await s.as(t, 'select public.set_extra_time($1, $2, 1.5)', [c.courseId, students[1]]);
  assert.equal(await held(hq), true, 'P2 student has extra time left');
  await closePeriod(a2, 16 * 60);
  assert.equal(await held(hq), false);
});

test('held: a newly assigned period holds it again; release early stays released; removing it or archiving ends it', async () => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1', 'P2']);
  const skill = await createObjective(s, t, 1, 'Moles', c.courseId);
  const testId = await createTest(t, c.courseId);
  const hq = await newQuestion(t, testId, skill.objectiveId, 'Held');
  const keep = await newQuestion(t, testId, skill.objectiveId, 'Released early');
  const other = await newQuestion(t, testId, null, 'Only here');
  await publish(t, testId);
  const a1 = await assign(t, testId, c.periods[0].id);
  await closePeriod(a1);
  assert.equal(await held(hq), false);
  await assign(t, testId, c.periods[1].id);
  assert.equal(await held(hq), true, 'held again for P2');

  await s.as(t, 'select public.release_held_question($1)', [keep]);
  assert.equal(await held(keep), false);
  const t2 = await createTeacher(s, admin);
  await rejects(s.as(t2, 'select public.release_held_question($1)', [hq]), '42501');

  // Archiving the test ends the hold; unarchiving restores it (P2 still open).
  await s.as(t, 'select public.set_test_archived($1, true)', [testId]);
  assert.equal(await held(hq), false);
  await s.as(t, 'select public.set_test_archived($1, false)', [testId]);
  assert.equal(await held(hq), true);
  assert.equal(await held(keep), false, 'released stays released');

  // Taken off the test (a second draft test, before anyone starts).
  const draft = await createTest(t, c.courseId, 'Draft');
  const dq = await newQuestion(t, draft, skill.objectiveId, 'Draft held');
  const dOther = await newQuestion(t, draft, null, 'Draft only');
  assert.equal(await held(dq), true);
  await setItems(t, draft, [{ kind: 'question', question_id: dOther }]);
  assert.equal(await held(dq), false);
  assert.ok(other);
});

test('held: practice dealing is unchanged when nothing is held', async () => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1']);
  const student = await enrollStudent(s, c.periods[0].code);
  const skill = await createObjective(s, t, 10, 'Moles', c.courseId);
  const reviewId = await createPublishedReview(s, t, [skill.objectiveId], 'Moles practice', c.courseId);
  const assignmentId = await createAssignment(s, t, { reviewId, classId: c.periods[0].id });
  const { itemIds } = await practice(s, student, assignmentId, 10);
  const dealt = await s.owner('select distinct question_id from public.attempt_items where id = any($1::uuid[])', [itemIds]);
  assert.equal(dealt.length, 10, 'all ten questions, each once, as before');
});

// ---------------------------------------------------------------------------
// Assigning to periods

test('assign: published, own class\'s periods only, once per period, close time ahead', async () => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1']);
  const other = await createCourse(s, t, 'Bio', ['B1']);
  const testId = await createTest(t, c.courseId);
  await newQuestion(t, testId);
  await rejects(assign(t, testId, c.periods[0].id), '22023');
  await publish(t, testId);
  await rejects(assign(t, testId, other.periods[0].id), '23514');
  await rejects(assign(t, testId, c.periods[0].id, { closesIn: -10 }), '22023');
  await rejects(assign(t, testId, c.periods[0].id, { opensIn: 100, closesIn: 50 }), '22023');
  const aa = await assign(t, testId, c.periods[0].id);
  const [{ graded, results_release: release }] = await s.owner('select graded, results_release from public.assessment_assignments where id = $1', [aa]);
  assert.equal(graded, true);
  assert.equal(release, 'after_close');
  await rejects(assign(t, testId, c.periods[0].id), '23505');
  const t2 = await createTeacher(s, admin);
  await rejects(assign(t2, testId, c.periods[0].id), '42501');
});

test('update_test_period: after opening, only a later close time and the results settings; audited', async () => {
  const { t, testId, p1 } = await setup({ periods: ['P1'] });
  const aa = await assign(t, testId, p1.id);
  // Times as text: a JS Date would drop the microseconds.
  const [cur] = await s.owner(`select opens_at::text as o, (opens_at + interval '1 minute')::text as o_later,
                                      closes_at::text as c, (closes_at - interval '1 minute')::text as c_earlier,
                                      (closes_at + interval '1 hour')::text as c_later
                                 from public.assessment_assignments where id = $1`, [aa]);
  const upd = (opens, closes, release = 'after_close', sheets = '{}') =>
    s.as(t, 'select public.update_test_period($1, $2, $3, true, $4, $5, false)', [aa, opens, closes, sheets, release]);
  await rejects(upd(cur.o_later, cur.c), '23514');
  await rejects(upd(cur.o, cur.c_earlier), '23514');
  await rejects(upd(cur.o, cur.c, 'after_close', '{periodic-table}'), '23514');
  await upd(cur.o, cur.c_later, 'manual');
  const changes = await s.as(t, 'select kind from public.assessment_assignment_changes where assignment_id = $1 order by kind', [aa]);
  assert.deepEqual(changes.map((r) => r.kind), ['closes_at', 'settings']);
});

// ---------------------------------------------------------------------------
// The sitting

test('start: only an active student in the period, once open, published, not archived, before close', async () => {
  const { t, c, testId, p1, p2, students } = await setup();
  const later = await assign(t, testId, p1.id, { opensIn: 3600, closesIn: 7200 });
  await rejects(start(students[0], later), '22023');
  await rejects(start(students[1], later), '42501', 'P2 student');
  await rejects(start(t, later), '42501');
  const a2 = await assign(t, testId, p2.id);
  await s.as(t, 'select public.set_test_period_archived($1, true)', [a2]);
  await rejects(start(students[1], a2), '42501');
  await s.as(t, 'select public.set_test_period_archived($1, false)', [a2]);
  await s.as(t, 'select public.set_test_archived($1, true)', [testId]);
  await rejects(start(students[1], a2), '42501');
  await s.as(t, 'select public.set_test_archived($1, false)', [testId]);
  await closePeriod(a2);
  await rejects(start(students[1], a2), '22023');
  assert.ok(c);
});

test('the paper is fixed at start: a reload or second device gets the same paper; no keys on it', async () => {
  const { t, testId, p1, students, q1, q2 } = await setup({ periods: ['P1'] });
  const aa = await assign(t, testId, p1.id);
  const first = await start(students[0], aa);
  assert.equal(first.status, 'in_progress');
  assert.equal(first.paper.length, 2);
  assert.deepEqual(first.paper.map((p) => p.question_id).sort(), [q1, q2].sort());
  assert.ok(first.paper.every((p) => p.choices.length === 4 && !('correct_choice_id' in p) && !('is_correct' in p)));
  const again = await start(students[0], aa);
  assert.equal(again.attempt_id, first.attempt_id);
  assert.deepEqual(again.paper, first.paper);
  const events = await s.owner('select kind from public.assessment_events where attempt_id = $1 order by id', [first.attempt_id]);
  assert.deepEqual(events.map((e) => e.kind), ['started', 'resumed']);
});

test('deadline: time limit, extra time, and never after the student\'s close time', async () => {
  const { t, c, testId, p1, students } = await setup({ periods: ['P1'] });
  const extra = await enrollStudent(s, p1.code, 'extra');
  await s.as(t, 'select public.set_extra_time($1, $2, 1.5)', [c.courseId, extra]);
  // Closes in 20 minutes; the limit is 30.
  const aa = await assign(t, testId, p1.id, { closesIn: 20 * 60 });
  const mins = (r) => (new Date(r.deadline_at) - new Date(r.started_at)) / 60000;
  const late = await start(students[0], aa);
  assert.ok(Math.abs(mins(late) - 20) < 0.1, `late start ends at the close time (${mins(late)})`);
  // 1.5×: 45 minutes, but the close time moves 15 minutes later for them: 35.
  const ex = await start(extra, aa);
  assert.ok(Math.abs(mins(ex) - 35) < 0.1, `extra time (${mins(ex)})`);
  assert.equal(Number(ex.time_multiplier), 1.5);
  const [mine] = await s.as(extra, 'select my_time_limit_minutes, status from public.my_tests where assessment_assignment_id = $1', [aa]);
  assert.deepEqual(mine, { my_time_limit_minutes: 45, status: 'in_progress' });
});

test('saves: until the deadline plus 10 seconds; then the attempt is closed by the timer; answers freeze at submit', async () => {
  const { t, testId, p1, students, q1 } = await setup({ periods: ['P1'] });
  const aa = await assign(t, testId, p1.id);
  const r = await start(students[0], aa);
  await save(students[0], r.attempt_id, q1, await wrong(q1), true);
  await save(students[0], r.attempt_id, q1, await key(q1));
  const [ans] = await s.as(students[0], 'select choice_id, flagged from public.assessment_answers where attempt_id = $1', [r.attempt_id]);
  assert.deepEqual(ans, { choice_id: await key(q1), flagged: false });
  // Another student's choice id, or a question not on the paper: refused.
  const other = await enrollStudent(s, p1.code, 'other');
  await rejects(save(other, r.attempt_id, q1, await key(q1)), '42501');

  await expire(r.attempt_id, 5);
  await save(students[0], r.attempt_id, q1, await key(q1));
  await expire(r.attempt_id, 11);
  const [{ r: late }] = await save(students[0], r.attempt_id, q1, await wrong(q1));
  assert.deepEqual([late.saved, late.status], [false, 'submitted_by_timer']);
  const [at] = await s.owner('select status from public.assessment_attempts where id = $1', [r.attempt_id]);
  assert.equal(at.status, 'submitted_by_timer');
  const [kept] = await s.owner('select choice_id from public.assessment_answers where attempt_id = $1', [r.attempt_id]);
  assert.equal(kept.choice_id, await key(q1), 'the late click was not saved');
  await rejects(
    s.owner(`update public.assessment_answers set choice_id = null where attempt_id = $1`, [r.attempt_id]),
    '23514',
  );
});

test('submit: grades against the keys, once; students never read the keys', async () => {
  const { t, testId, p1, students, q1, q2 } = await setup({ periods: ['P1'] });
  const aa = await assign(t, testId, p1.id, { release: 'on_submit', showAnswers: true });
  const r = await start(students[0], aa);
  await save(students[0], r.attempt_id, q1, await key(q1)); // 2 points
  await save(students[0], r.attempt_id, q2, await wrong(q2)); // 3 points
  const done = await submit(students[0], r.attempt_id);
  assert.equal(done.status, 'submitted');
  const again = await submit(students[0], r.attempt_id);
  assert.equal(again.submitted_at, done.submitted_at);
  const [sc] = await s.owner('select points_earned::float, points_possible::float, score_percent::float from public.assessment_attempt_scores where attempt_id = $1', [r.attempt_id]);
  assert.deepEqual(sc, { points_earned: 2, points_possible: 5, score_percent: 40 });
  const events = await s.owner("select count(*)::int as n from public.assessment_events where attempt_id = $1 and kind = 'submitted'", [r.attempt_id]);
  assert.equal(events[0].n, 1);
  assert.deepEqual(await s.as(students[0], 'select * from public.question_answer_keys where question_id = $1', [q1]), []);
  const result = (await one(students[0], 'select public.get_assessment_result($1) as r', [r.attempt_id])).r;
  assert.equal(result.released, true);
  assert.equal(Number(result.score_percent), 40);
  // Answers wait until the test has closed for everyone (8c), even "on submit".
  assert.equal(result.answers, null);
  await closePeriod(aa, 60);
  const after = (await one(students[0], 'select public.get_assessment_result($1) as r', [r.attempt_id])).r;
  assert.equal(after.answers.length, 2);
});

test('expired attempts are closed and graded once, by the timer, from any path', async () => {
  const { t, testId, p1, students, q1 } = await setup({ periods: ['P1'] });
  const aa = await assign(t, testId, p1.id);
  const r = await start(students[0], aa);
  await save(students[0], r.attempt_id, q1, await key(q1));
  await expire(r.attempt_id, 60);
  const [{ n }] = await s.owner('select private.close_expired_assessment_attempts() as n');
  assert.ok(n >= 1);
  const [{ n: n2 }] = await s.owner('select private.close_expired_assessment_attempts($1) as n', [aa]);
  assert.equal(n2, 0);
  const [at] = await s.owner('select status, submitted_at = deadline_at as at_deadline from public.assessment_attempts where id = $1', [r.attempt_id]);
  assert.deepEqual(at, { status: 'submitted_by_timer', at_deadline: true });
  const [{ c }] = await s.owner('select count(*)::int as c from public.assessment_attempt_scores where attempt_id = $1', [r.attempt_id]);
  assert.equal(c, 1);
  // Starting again returns the submitted state; no second attempt.
  const back = await start(students[0], aa);
  assert.equal(back.attempt_id, r.attempt_id);
  assert.equal(back.paper, null);
});

test('release rules: on submit, after close (including extra time), when the teacher releases', async () => {
  const { t, c, testId, p1, students } = await setup({ periods: ['P1'] });
  const released = async (uid, attemptId) => (await one(uid, 'select public.get_assessment_result($1) as r', [attemptId])).r.released;
  const scoreRows = (uid, attemptId) => s.as(uid, 'select * from public.assessment_attempt_scores where attempt_id = $1', [attemptId]);

  const aa = await assign(t, testId, p1.id, { release: 'after_close' });
  const r = await start(students[0], aa);
  await submit(students[0], r.attempt_id);
  assert.equal(await released(students[0], r.attempt_id), false);
  assert.deepEqual(await scoreRows(students[0], r.attempt_id), []);
  assert.equal((await scoreRows(t, r.attempt_id)).length, 1, 'the teacher sees it at once');
  const [mine] = await s.as(students[0], 'select status, released, score_percent from public.my_tests where assessment_assignment_id = $1', [aa]);
  assert.deepEqual(mine, { status: 'submitted', released: false, score_percent: null });

  // Closed, but a classmate's extra time is still running.
  const extra = await enrollStudent(s, p1.code, 'extra');
  await s.as(t, 'select public.set_extra_time($1, $2, 2.0)', [c.courseId, extra]);
  await closePeriod(aa, 60);
  assert.equal(await released(students[0], r.attempt_id), false);
  await closePeriod(aa, 31 * 60);
  assert.equal(await released(students[0], r.attempt_id), true);
  assert.equal((await scoreRows(students[0], r.attempt_id)).length, 1);

  // Manual: hidden until released; the release is audited.
  const t2 = await createTest(t, c.courseId, 'Manual quiz');
  await newQuestion(t, t2);
  await publish(t, t2);
  const aa2 = await assign(t, t2, p1.id, { release: 'manual' });
  const r2 = await start(students[0], aa2);
  await submit(students[0], r2.attempt_id);
  await closePeriod(aa2, 3600);
  assert.equal(await released(students[0], r2.attempt_id), false);
  await s.as(t, 'select public.release_test_results($1)', [aa2]);
  assert.equal(await released(students[0], r2.attempt_id), true);
  const changes = await s.as(t, "select count(*)::int as n from public.assessment_assignment_changes where assignment_id = $1 and kind = 'released'", [aa2]);
  assert.equal(changes[0].n, 1);
});

test('events: only the page\'s kinds, nothing after the deadline, at most 500 per attempt', async () => {
  const { t, testId, p1, students } = await setup({ periods: ['P1'] });
  const aa = await assign(t, testId, p1.id);
  const r = await start(students[0], aa);
  const ev = (kind) => s.as(students[0], "select public.record_assessment_event($1, $2, now(), '{}')", [r.attempt_id, kind]);
  await ev('left');
  await ev('returned');
  await rejects(ev('submitted'), '22023');
  await rejects(ev('answered'), '22023');
  // Detail: up to 2 KB in its text form; larger is refused with a clear error.
  const detail = (n) => JSON.stringify({ note: 'x'.repeat(n - 12) }); // as jsonb text, {"note": "…"} is n bytes
  const [{ size }] = await s.owner('select octet_length($1::jsonb::text) as size', [detail(2048)]);
  assert.equal(size, 2048);
  await s.as(students[0], 'select public.record_assessment_event($1, $2, now(), $3::jsonb)', [r.attempt_id, 'page_modified', detail(2048)]);
  await assert.rejects(
    s.as(students[0], 'select public.record_assessment_event($1, $2, now(), $3::jsonb)', [r.attempt_id, 'page_modified', detail(2049)]),
    (e) => e.code === '22023' && /event detail is too large \(at most 2 KB\)/.test(e.message),
  );
  await s.owner(`insert into public.assessment_events (attempt_id, assignment_id, student_id, kind)
                 select $1, $2, $3, 'left' from generate_series(1, 497)`, [r.attempt_id, aa, students[0]]);
  await ev('left'); // the 501st: dropped
  const [{ n }] = await s.owner("select count(*)::int as n from public.assessment_events where attempt_id = $1 and kind in ('left', 'returned', 'page_modified')", [r.attempt_id]);
  assert.equal(n, 500);
  const [cell] = await s.as(t, 'select departures from public.test_gradebook_cells where attempt_id = $1', [r.attempt_id]);
  assert.equal(cell.departures, 498);
});

// ---------------------------------------------------------------------------
// Grades and Needs attention

test('Grades and Missing: submitted scores, 0 for missing once the student\'s close time passes; dismissable', async () => {
  const { t, testId, p1, students } = await setup({ periods: ['P1'] });
  const absent = await enrollStudent(s, p1.code, 'absent');
  // Not graded: never missing.
  const courseId = (await s.owner('select course_id from public.activities where assessment_id = $1', [testId]))[0].course_id;
  const t2 = await createTest(t, courseId, 'Ungraded');
  await newQuestion(t, t2);
  await publish(t, t2);
  // Both close in 3 seconds (the students joined before the close, so they count).
  const aa2 = await assign(t, t2, p1.id, { graded: false, closesIn: 3 });
  const aa = await assign(t, testId, p1.id, { closesIn: 3 });
  const r = await start(students[0], aa);
  await submit(students[0], r.attempt_id);
  let cells = Object.fromEntries((await s.as(t, 'select student_id, status, grade_pct::float as g from public.test_gradebook_cells where assessment_assignment_id = $1', [aa])).map((x) => [x.student_id, x]));
  assert.deepEqual(cells[absent], { student_id: absent, status: 'not_started', g: null });
  assert.equal(cells[students[0]].status, 'submitted');
  await sleep(3500);
  cells = Object.fromEntries((await s.as(t, 'select student_id, status, grade_pct::float as g from public.test_gradebook_cells where assessment_assignment_id = $1', [aa])).map((x) => [x.student_id, x]));
  assert.deepEqual(cells[absent], { student_id: absent, status: 'missing', g: 0 });
  assert.equal(cells[students[0]].g, 0);
  const missing = await s.as(t, "select student_id, kind, late from public.student_missing_work where assessment_assignment_id = $1", [aa]);
  assert.deepEqual(missing, [{ student_id: absent, kind: 'test', late: false }]);
  await s.as(t, "select public.dismiss_attention($1, 'missing', null, null, null, $2)", [absent, aa]);
  assert.deepEqual(await s.as(t, 'select * from public.student_missing_work where assessment_assignment_id = $1', [aa]), []);
  const [ug] = await s.as(t, 'select status, grade_pct from public.test_gradebook_cells where assessment_assignment_id = $1 and student_id = $2', [aa2, absent]);
  assert.deepEqual(ug, { status: 'not_started', grade_pct: null });
});

// ---------------------------------------------------------------------------
// Who reads what

test('reads: students see only their own attempts and never the test\'s items; other teachers see nothing', async () => {
  const { t, testId, p1, p2, students } = await setup();
  const aa = await assign(t, testId, p1.id);
  const r = await start(students[0], aa);
  await save(students[0], r.attempt_id, r.paper[0].question_id, await key(r.paper[0].question_id));
  const classmate = await enrollStudent(s, p1.code, 'classmate');
  for (const table of ['assessment_attempts', 'assessment_attempt_items', 'assessment_answers', 'assessment_events']) {
    const col = table === 'assessment_attempts' ? 'id' : 'attempt_id';
    assert.ok((await s.as(students[0], `select 1 from public.${table} where ${col} = $1`, [r.attempt_id])).length > 0, table);
    assert.deepEqual(await s.as(classmate, `select 1 from public.${table} where ${col} = $1`, [r.attempt_id]), [], table);
  }
  assert.deepEqual(await s.as(students[0], 'select * from public.assessment_items where assessment_id = $1', [testId]), []);
  assert.equal((await s.as(students[0], 'select id from public.assessments where id = $1', [testId])).length, 1);
  assert.deepEqual(await s.as(students[1], 'select id from public.assessments where id = $1', [testId]), [], 'not assigned to P2');
  assert.deepEqual(await s.as(students[1], 'select * from public.my_tests'), []);
  assert.deepEqual(await s.as(students[0], 'select * from public.test_gradebook_cells'), []);
  const t2 = await createTeacher(s, admin);
  for (const table of ['assessments', 'assessment_items', 'assessment_assignments', 'assessment_attempts', 'assessment_attempt_scores']) {
    assert.deepEqual(await s.as(t2, `select 1 from public.${table}`), [], table);
  }
  assert.ok(p2);
});
