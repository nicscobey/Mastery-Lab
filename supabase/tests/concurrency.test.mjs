// Concurrency tests with separate PostgreSQL sessions (one connection each).
//
// Deterministic interleaving: session A runs an RPC inside an open
// transaction (so it holds its locks), session B starts a competing RPC, the
// monitor confirms via pg_stat_activity that B is waiting on a lock, then A
// commits (or B is shown NOT to wait). Each test then checks the final state.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session, settle, settlesWithin, sleep, waitUntilBlocked } from './lib/db.mjs';
import {
  answer, buildCourse, choiceFor, createAdmin, createPublishedReview, createUser, enrollStudent,
  masteryMismatches, responseOrder, startAttempt,
} from './lib/fixtures.mjs';

let fx; // fixture / inspection session (postgres)
let a;
let b;
let monitor;
let admin;

before(async () => {
  fx = await Session.open('fixtures');
  a = await Session.open('A');
  b = await Session.open('B');
  monitor = await Session.open('monitor');
  admin = await createAdmin(fx);
});

after(async () => {
  await Promise.all([fx.close(), a.close(), b.close(), monitor.close()]);
});

// A runs `sqlA` as `uidA` and keeps its transaction open; B then runs `sqlB`
// as `uidB` in its own transaction and must block; A commits; B's outcome is
// returned. A deadlock in either session fails the test.
async function interleave({ uidA, sqlA, paramsA = [], uidB, sqlB, paramsB = [] }) {
  await a.begin(uidA);
  let resultA;
  try {
    resultA = await a.query(sqlA, paramsA);
  } catch (error) {
    await a.rollback();
    throw error;
  }
  const pendingB = settle(b.as(uidB, sqlB, paramsB));
  const waitEvent = await waitUntilBlocked(monitor, b);
  await a.commit();
  const outcomeB = await pendingB;
  if (!outcomeB.ok) {
    assert.notEqual(outcomeB.error.code, '40P01', `deadlock: ${outcomeB.error.message}`);
  }
  return { resultA, outcomeB, waitEvent };
}

async function deadline(assignmentId) {
  const [{ due_at: dueAt }] = await fx.owner('select due_at from public.assignments where id = $1', [assignmentId]);
  return new Date(dueAt).getTime();
}

async function waitForDeadline(assignmentId) {
  const wait = (await deadline(assignmentId)) - Date.now() + 500;
  if (wait > 0) await sleep(wait);
}

test('1a. two simultaneous submissions (different items) for the same student and assignment', async () => {
  const course = await buildCourse(fx, admin, { questionsPerObjective: 10 });
  const student = await enrollStudent(fx, course.code);
  const attempt = await startAttempt(fx, student, course.assignmentId);
  const [i1, i2] = attempt.items;

  const { outcomeB, waitEvent } = await interleave({
    uidA: student, sqlA: 'select public.submit_response($1, $2)', paramsA: [i1.item_id, await choiceFor(fx, i1.item_id, true)],
    uidB: student, sqlB: 'select public.submit_response($1, $2)', paramsB: [i2.item_id, await choiceFor(fx, i2.item_id, false)],
  });
  assert.ok(outcomeB.ok, outcomeB.error?.message);
  assert.equal(waitEvent, 'advisory', 'B waits on the per-(assignment, student) L5 lock');

  const order = await responseOrder(fx, course.assignmentId, student);
  assert.deepEqual(order.seqs, [1, 2]);
  assert.ok(order.monotonic);
  const [{ n }] = await fx.owner('select count(*)::int as n from public.mastery_snapshots where student_id = $1', [student]);
  assert.equal(n, 2);
  assert.deepEqual(await masteryMismatches(fx, course.assignmentId, student), []);
});

test('1b. the same item submitted twice at once: exactly one response', async () => {
  const course = await buildCourse(fx, admin, { questionsPerObjective: 10 });
  const student = await enrollStudent(fx, course.code);
  const attempt = await startAttempt(fx, student, course.assignmentId);
  const item = attempt.items[0];
  const choice = await choiceFor(fx, item.item_id, true);

  const { outcomeB } = await interleave({
    uidA: student, sqlA: 'select public.submit_response($1, $2)', paramsA: [item.item_id, choice],
    uidB: student, sqlB: 'select public.submit_response($1, $2)', paramsB: [item.item_id, choice],
  });
  assert.equal(outcomeB.ok, false);
  assert.match(outcomeB.error.message, /already been answered/);
  const [{ n }] = await fx.owner('select count(*)::int as n from public.question_responses where attempt_item_id = $1', [item.item_id]);
  assert.equal(n, 1);
  assert.deepEqual((await responseOrder(fx, course.assignmentId, student)).seqs, [1]);
});

test('1c. different students in the same class do not block each other', async () => {
  const course = await buildCourse(fx, admin, { questionsPerObjective: 10 });
  const s1 = await enrollStudent(fx, course.code);
  const s2 = await enrollStudent(fx, course.code);
  const p1 = await startAttempt(fx, s1, course.assignmentId);
  const p2 = await startAttempt(fx, s2, course.assignmentId);

  await a.begin(s1);
  await a.query('select public.submit_response($1, $2)', [p1.items[0].item_id, await choiceFor(fx, p1.items[0].item_id, true)]);
  const pendingB = settle(b.as(s2, 'select public.submit_response($1, $2)', [p2.items[0].item_id, await choiceFor(fx, p2.items[0].item_id, true)]));
  assert.ok(await settlesWithin(pendingB, 3000), 'B completed while A held its locks');
  await a.commit();
  assert.ok((await pendingB).ok);
});

test('2. two simultaneous start_attempt calls: one attempt, no duplicate items', async () => {
  const course = await buildCourse(fx, admin, { questionsPerObjective: 10, questionsPerAttempt: 8 });
  const student = await enrollStudent(fx, course.code);

  const { resultA, outcomeB } = await interleave({
    uidA: student, sqlA: 'select public.start_attempt($1) as p', paramsA: [course.assignmentId],
    uidB: student, sqlB: 'select public.start_attempt($1) as p', paramsB: [course.assignmentId],
  });
  assert.ok(outcomeB.ok, outcomeB.error?.message);
  assert.equal(outcomeB.value[0].p.attempt_id, resultA[0].p.attempt_id, 'B returns the attempt A created');
  const [counts] = await fx.owner(
    `select (select count(*)::int from public.practice_attempts where assignment_id = $1 and student_id = $2) as attempts,
            (select count(*)::int from public.attempt_items where assignment_id = $1 and student_id = $2) as items,
            (select count(distinct question_id)::int from public.attempt_items where assignment_id = $1 and student_id = $2) as questions,
            (select count(*)::int from public.assignment_progress where assignment_id = $1 and student_id = $2) as progress`,
    [course.assignmentId, student],
  );
  assert.deepEqual(counts, { attempts: 1, items: 8, questions: 8, progress: 1 });
});

test('3a. a question archived while start_attempt is issuing it is not issued', async () => {
  // One objective with 11 active questions and 11 per attempt: every active
  // question is a candidate, and archiving one still leaves the required 10.
  const course = await buildCourse(fx, admin, { questionsPerObjective: 11, questionsPerAttempt: 11 });
  const student = await enrollStudent(fx, course.code);
  const victim = course.objectives[0].questionIds[10];

  const { outcomeB } = await interleave({
    uidA: course.teacherId, sqlA: 'select public.archive_question($1)', paramsA: [victim],
    uidB: student, sqlB: 'select public.start_attempt($1) as p', paramsB: [course.assignmentId],
  });
  assert.ok(outcomeB.ok, outcomeB.error?.message);
  const issued = outcomeB.value[0].p.items;
  assert.equal(issued.length, 10);
  const [state] = await fx.owner(
    `select (select status from public.questions where id = $1) as status,
            (select first_issued_at from public.questions where id = $1) as first_issued,
            (select count(*)::int from public.attempt_items ai join public.questions q on q.id = ai.question_id
              where ai.assignment_id = $2 and ai.student_id = $3 and q.status <> 'active') as inactive_issued,
            (select count(*)::int from public.attempt_items where question_id = $1) as victim_items`,
    [victim, course.assignmentId, student],
  );
  assert.deepEqual(state, { status: 'archived', first_issued: null, inactive_issued: 0, victim_items: 0 });
});

test('3b. archiving a question that start_attempt is issuing waits, then archives the (now issued) question', async () => {
  const course = await buildCourse(fx, admin, { questionsPerObjective: 12, questionsPerAttempt: 12 });
  const student = await enrollStudent(fx, course.code);
  const victim = course.objectives[0].questionIds[0];

  const { outcomeB } = await interleave({
    uidA: student, sqlA: 'select public.start_attempt($1)', paramsA: [course.assignmentId],
    uidB: course.teacherId, sqlB: 'select public.archive_question($1)', paramsB: [victim],
  });
  assert.ok(outcomeB.ok, outcomeB.error?.message);
  const [state] = await fx.owner(
    `select status, first_issued_at is not null as issued,
            (select count(*)::int from public.attempt_items where question_id = $1) as items
       from public.questions where id = $1`,
    [victim],
  );
  assert.deepEqual(state, { status: 'archived', issued: true, items: 1 });
});

test('4a. removal waits for an in-flight start_attempt, then abandons the new attempt', async () => {
  const course = await buildCourse(fx, admin, { questionsPerObjective: 10 });
  const student = await enrollStudent(fx, course.code);

  const { outcomeB } = await interleave({
    uidA: student, sqlA: 'select public.start_attempt($1)', paramsA: [course.assignmentId],
    uidB: course.teacherId, sqlB: 'select public.remove_student($1, $2)', paramsB: [course.classId, student],
  });
  assert.ok(outcomeB.ok, outcomeB.error?.message);
  const [state] = await fx.owner(
    `select (select status from public.class_enrollments where class_id = $1 and student_id = $2) as enrollment,
            (select event from public.class_enrollment_events where class_id = $1 and student_id = $2 order by id desc limit 1) as last_event,
            (select count(*)::int from public.practice_attempts where student_id = $2 and status = 'in_progress') as in_progress,
            (select ended_reason from public.practice_attempts where student_id = $2) as ended_reason`,
    [course.classId, student],
  );
  assert.deepEqual(state, { enrollment: 'removed', last_event: 'removed', in_progress: 0, ended_reason: 'student_removed' });
});

test('4b. a submission waiting on an in-flight removal is rejected afterwards', async () => {
  const course = await buildCourse(fx, admin, { questionsPerObjective: 10 });
  const student = await enrollStudent(fx, course.code);
  const attempt = await startAttempt(fx, student, course.assignmentId);
  const item = attempt.items[0];

  const { outcomeB } = await interleave({
    uidA: course.teacherId, sqlA: 'select public.remove_student($1, $2)', paramsA: [course.classId, student],
    uidB: student, sqlB: 'select public.submit_response($1, $2)', paramsB: [item.item_id, await choiceFor(fx, item.item_id, true)],
  });
  assert.equal(outcomeB.ok, false);
  assert.match(outcomeB.error.message, /practice is not available/);
  const [state] = await fx.owner(
    `select (select count(*)::int from public.question_responses where student_id = $1) as responses,
            (select status from public.practice_attempts where id = $2) as attempt`,
    [student, attempt.attempt_id],
  );
  assert.deepEqual(state, { responses: 0, attempt: 'abandoned' });
});

test('5a. removal waits for an in-flight create_assignment and covers the new assignment', async () => {
  const course = await buildCourse(fx, admin, { questionsPerObjective: 10 });
  const student = await enrollStudent(fx, course.code);
  const review2 = await createPublishedReview(fx, course.teacherId, [course.objectives[0].objectiveId], 'Second');

  const { resultA, outcomeB, waitEvent } = await interleave({
    uidA: course.teacherId,
    sqlA: `select public.create_assignment($1, $2, 'formative', now() - interval '1 minute', null, 10) as id`,
    paramsA: [review2, course.classId],
    uidB: course.teacherId, sqlB: 'select public.remove_student($1, $2)', paramsB: [course.classId, student],
  });
  assert.ok(outcomeB.ok, outcomeB.error?.message);
  assert.notEqual(waitEvent, 'advisory', 'B waits on the class row (L1), not an advisory lock');
  const newAssignment = resultA[0].id;
  await assert.rejects(startAttempt(fx, student, newAssignment), /not found or not permitted/);
  const [{ n }] = await fx.owner(`select count(*)::int as n from public.practice_attempts where student_id = $1 and status = 'in_progress'`, [student]);
  assert.equal(n, 0);
});

test('5b. create_assignment waits for an in-flight removal; the removed student cannot practise on it', async () => {
  const course = await buildCourse(fx, admin, { questionsPerObjective: 10 });
  const student = await enrollStudent(fx, course.code);
  const stays = await enrollStudent(fx, course.code);
  const review2 = await createPublishedReview(fx, course.teacherId, [course.objectives[0].objectiveId], 'Second');

  const { outcomeB } = await interleave({
    uidA: course.teacherId, sqlA: 'select public.remove_student($1, $2)', paramsA: [course.classId, student],
    uidB: course.teacherId,
    sqlB: `select public.create_assignment($1, $2, 'formative', now() - interval '1 minute', null, 10) as id`,
    paramsB: [review2, course.classId],
  });
  assert.ok(outcomeB.ok, outcomeB.error?.message);
  const newAssignment = outcomeB.value[0].id;
  await assert.rejects(startAttempt(fx, student, newAssignment), /not found or not permitted/);
  assert.equal((await startAttempt(fx, stays, newAssignment)).items.length, 10, 'an active student can practise');
});

test('6. two simultaneous finalizations: one result per student, second call finalizes nothing', async () => {
  const course = await buildCourse(fx, admin, { questionsPerObjective: 10, dueInSeconds: 20 });
  const students = [];
  for (let i = 0; i < 3; i += 1) {
    const student = await enrollStudent(fx, course.code);
    const attempt = await startAttempt(fx, student, course.assignmentId);
    for (const item of attempt.items.slice(0, 4)) await answer(fx, student, item.item_id, i % 2 === 0);
    students.push(student);
  }
  await waitForDeadline(course.assignmentId);

  const { resultA, outcomeB } = await interleave({
    uidA: course.teacherId, sqlA: 'select public.finalize_assignment($1) as r', paramsA: [course.assignmentId],
    uidB: course.teacherId, sqlB: 'select public.finalize_assignment($1) as r', paramsB: [course.assignmentId],
  });
  assert.ok(outcomeB.ok, outcomeB.error?.message);
  assert.equal(resultA[0].r.finalized, 3);
  assert.equal(outcomeB.value[0].r.finalized, 0);
  assert.equal(outcomeB.value[0].r.already_finalized, 3);
  const [state] = await fx.owner(
    `select count(*)::int as results, count(distinct student_id)::int as students,
            count(*) filter (where verification_mismatch)::int as mismatches,
            count(*) filter (where eligible_response_count = 4 and last_eligible_response_seq = 4)::int as complete
       from public.assignment_results where assignment_id = $1`,
    [course.assignmentId],
  );
  assert.deepEqual(state, { results: 3, students: 3, mismatches: 0, complete: 3 });
});

test('7a. an individual extension waiting on finalization is rejected; the result keeps the original deadline', async () => {
  const course = await buildCourse(fx, admin, { questionsPerObjective: 10, dueInSeconds: 15 });
  const student = await enrollStudent(fx, course.code);
  const attempt = await startAttempt(fx, student, course.assignmentId);
  await answer(fx, student, attempt.items[0].item_id, true);
  await waitForDeadline(course.assignmentId);
  const originalDue = await deadline(course.assignmentId);

  const { outcomeB } = await interleave({
    uidA: course.teacherId, sqlA: 'select public.finalize_assignment($1)', paramsA: [course.assignmentId],
    uidB: course.teacherId, sqlB: `select public.extend_student_deadline($1, $2, now() + interval '1 day', 'Late request')`,
    paramsB: [course.assignmentId, student],
  });
  assert.equal(outcomeB.ok, false);
  assert.match(outcomeB.error.message, /already finalized/);
  const [state] = await fx.owner(
    `select (select effective_due_at_used from public.assignment_results where assignment_id = $1 and student_id = $2) as used,
            (select count(*)::int from public.assignment_deadline_changes where assignment_id = $1) as changes,
            (select count(*)::int from public.assignment_student_deadlines where assignment_id = $1) as deadlines`,
    [course.assignmentId, student],
  );
  assert.equal(new Date(state.used).getTime(), originalDue);
  assert.deepEqual([state.changes, state.deadlines], [0, 0]);
});

test('7b. finalization waiting on an individual extension leaves that student pending', async () => {
  const course = await buildCourse(fx, admin, { questionsPerObjective: 10, dueInSeconds: 15 });
  const extended = await enrollStudent(fx, course.code);
  const other = await enrollStudent(fx, course.code);
  for (const student of [extended, other]) {
    const attempt = await startAttempt(fx, student, course.assignmentId);
    await answer(fx, student, attempt.items[0].item_id, true);
  }
  await waitForDeadline(course.assignmentId);

  const { outcomeB } = await interleave({
    uidA: course.teacherId, sqlA: `select public.extend_student_deadline($1, $2, now() + interval '1 day', 'Illness')`,
    paramsA: [course.assignmentId, extended],
    uidB: course.teacherId, sqlB: 'select public.finalize_assignment($1) as r', paramsB: [course.assignmentId],
  });
  assert.ok(outcomeB.ok, outcomeB.error?.message);
  assert.equal(outcomeB.value[0].r.finalized, 1);
  assert.equal(outcomeB.value[0].r.pending, 1);
  const [state] = await fx.owner(
    `select (select count(*)::int from public.assignment_results where assignment_id = $1 and student_id = $2) as extended_results,
            (select count(*)::int from public.assignment_results where assignment_id = $1 and student_id = $3) as other_results,
            (select due_at > now() from public.assignment_student_deadlines where assignment_id = $1 and student_id = $2) as future_deadline,
            (select effective_due_at > now() from public.assignment_progress where assignment_id = $1 and student_id = $2) as progress_updated`,
    [course.assignmentId, extended, other],
  );
  assert.deepEqual(state, { extended_results: 0, other_results: 1, future_deadline: true, progress_updated: true });
});

test('8a. the same student consuming the same join code twice at once: one enrollment, one event', async () => {
  const course = await buildCourse(fx, admin, { questionsPerObjective: 10 });
  const student = await createUser(fx, 'joiner');

  const { resultA, outcomeB, waitEvent } = await interleave({
    uidA: student, sqlA: 'select public.join_class($1) as r', paramsA: [course.code],
    uidB: student, sqlB: 'select public.join_class($1) as r', paramsB: [course.code],
  });
  assert.equal(waitEvent, 'advisory', 'B waits on the per-user L0 lock');
  assert.equal(resultA[0].r.status, 'joined');
  assert.ok(outcomeB.ok);
  assert.equal(outcomeB.value[0].r.status, 'joined');
  const [state] = await fx.owner(
    `select (select count(*)::int from public.class_enrollments where class_id = $1 and student_id = $2) as enrollments,
            (select count(*)::int from public.class_enrollment_events where class_id = $1 and student_id = $2) as events,
            (select count(*)::int from public.enrollment_code_attempts where user_id = $2 and succeeded) as successes`,
    [course.classId, student],
  );
  assert.deepEqual(state, { enrollments: 1, events: 1, successes: 2 });
});

test('8b. two different students consuming the same join code at once both join without waiting', async () => {
  const course = await buildCourse(fx, admin, { questionsPerObjective: 10 });
  const s1 = await createUser(fx, 'joiner');
  const s2 = await createUser(fx, 'joiner');

  await a.begin(s1);
  await a.query('select public.join_class($1)', [course.code]);
  const pendingB = settle(b.as(s2, 'select public.join_class($1) as r', [course.code]));
  assert.ok(await settlesWithin(pendingB, 3000), 'B completed while A was still open');
  await a.commit();
  const outcomeB = await pendingB;
  assert.ok(outcomeB.ok && outcomeB.value[0].r.status === 'joined');
  const [{ n }] = await fx.owner(
    `select count(*)::int as n from public.class_enrollments where class_id = $1 and status = 'active'`, [course.classId]);
  assert.equal(n, 2);
});

test('no session hit a deadlock and no locks are left behind', async () => {
  const rows = await monitor.query(
    `select count(*)::int as n from pg_locks l join pg_stat_activity sa on sa.pid = l.pid
      where sa.application_name like 'mastery-lab-test:%' and sa.pid <> pg_backend_pid() and not l.granted`,
  );
  assert.equal(rows[0].n, 0);
});
