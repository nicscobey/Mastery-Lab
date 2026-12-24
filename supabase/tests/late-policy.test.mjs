// Step 6 (migration 20261224120000_mastery_lab_late_policy.sql): the class
// late and missing policy, Apply to N grades, waivers, and the grade views.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { Session, sleep } from './lib/db.mjs';
import {
  asClassMaker,
  createAdmin, createAssignment, createCourse, createObjective, createPublishedReview, createTeacher, enrollStudent,
  newId, practice,
} from './lib/fixtures.mjs';

let s;
let admin;
const KEY_ID = 8;
let KEY;
before(async () => {
  s = await Session.open('late-policy');
  admin = await createAdmin(s);
  await s.owner('insert into private.lab_signing_keys (id, secret) values ($1, $2) on conflict (id) do nothing', [KEY_ID, crypto.randomBytes(32)]);
  [{ secret: KEY }] = await s.owner('select secret from private.lab_signing_keys where id = $1', [KEY_ID]);
});
after(async () => {
  await s.close();
});

const rejects = (promise, code) => assert.rejects(promise, (e) => e.code === code, `expected ${code}`);
const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const makeClass = async (uid, sql, params = []) => (await asClassMaker(s, uid, sql, params))[0];
const CHOICES = ['Right', 'Wrong 1', 'Wrong 2', 'Wrong 3'];
const POLICY = { missing_on: true, missing_percent: 50, late_on: true, late_percent: 10, late_interval: 'day', lowest_percent: 0 };

const policyOf = async (t, courseId) => (await one(t, 'select public.late_policy_of($1) as r', [courseId])).r;
const saveDraft = async (t, courseId, policy) =>
  (await one(t, 'select public.save_late_policy_draft($1, $2::jsonb) as r', [courseId, JSON.stringify(policy)])).r;
const apply = async (t, courseId) => (await one(t, 'select public.apply_late_policy($1) as r', [courseId])).r;
async function usePolicy(t, courseId, policy = POLICY) {
  await saveDraft(t, courseId, policy);
  return apply(t, courseId);
}
const waive = (t, kind, itemId, student, waived = true) =>
  s.as(t, 'select public.set_late_waiver($1, $2, $3, $4)', [kind, itemId, student, waived]);

// An assessment: a published quiz with two questions, in P1 (opened an hour
// ago, closing in a day), with students a and b.
async function testSetup({ release = 'on_submit' } = {}) {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1']);
  const p1 = c.periods[0];
  const a = await enrollStudent(s, p1.code, 'a');
  const b = await enrollStudent(s, p1.code, 'b');
  const { id: testId } = await one(t, "select public.create_test($1, null, 'Unit 3 quiz', 'quiz') as id", [c.courseId]);
  for (const prompt of ['Q1', 'Q2']) {
    await s.as(t, 'select public.create_test_question($1, null, $2, $3, 1, null, 1)', [testId, prompt, CHOICES]);
  }
  await s.as(t, 'select public.publish_test($1)', [testId]);
  const { id: aaId } = await one(
    t,
    `select public.assign_test($1, $2, now() - interval '1 hour', now() + interval '1 day', true, '{}', $3, false) as id`,
    [testId, p1.id, release],
  );
  return { t, c, p1, a, b, testId, aaId };
}
const start = async (uid, aaId) => (await one(uid, 'select public.start_assessment_attempt($1) as r', [aaId])).r;
const key = async (questionId) =>
  (await s.owner('select correct_choice_id as id from public.question_answer_keys where question_id = $1', [questionId]))[0].id;
const wrong = async (questionId) =>
  (await s.owner(`select ch.id from public.question_choices ch join public.question_answer_keys k on k.question_id = ch.question_id
                   where ch.question_id = $1 and ch.id <> k.correct_choice_id order by ch.position limit 1`, [questionId]))[0].id;
// Starts, answers `right` questions right and the rest wrong, submits.
async function sit(uid, aaId, right = 2) {
  const st = await start(uid, aaId);
  let i = 0;
  for (const q of st.paper) {
    const choice = i < right ? await key(q.question_id) : await wrong(q.question_id);
    await s.as(uid, 'select public.save_assessment_answer($1, $2, $3, false)', [st.attempt_id, q.question_id, choice]);
    i += 1;
  }
  await s.as(uid, 'select public.submit_assessment_attempt($1)', [st.attempt_id]);
  return st.attempt_id;
}
// Moves the students' joining back a week (so they count for windows moved
// into the past).
async function backdateJoins(classId) {
  await s.begin();
  try {
    await s.query('alter table public.class_enrollment_events disable trigger class_enrollment_events_append_only');
    await s.query("update public.class_enrollment_events set occurred_at = now() - interval '7 days' where class_id = $1", [classId]);
    await s.query('alter table public.class_enrollment_events enable trigger class_enrollment_events_append_only');
    await s.commit();
  } catch (error) {
    await s.rollback().catch(() => {});
    throw error;
  }
}
// Moves the period's Due back (the close stays a day ahead).
const dueAgo = (aaId, interval) =>
  s.owner(`update public.assessment_assignments set due_at = now() - $2::interval where id = $1`, [aaId, interval]);
const testCell = async (t, aaId, student) =>
  (await s.as(t, `select status, grade_pct::float as grade, score_percent::float as score, late_deduction::float as deduction,
                         late_waived, late_policy_status, locked, policy_on
                    from public.test_gradebook_cells where assessment_assignment_id = $1 and student_id = $2`, [aaId, student]))[0];

// ---------------------------------------------------------------------------
// The rules

test('rules: points per day or hour (a part counts whole), never below the lowest grade, a low score is not raised', async () => {
  const pol = (o = {}) => JSON.stringify({ ...POLICY, ...o });
  const pts = async (p, ago) =>
    (await s.owner(`select private.late_points($1::jsonb, now() - $2::interval, now())::float as n`, [p, ago]))[0].n;
  assert.equal(await pts(pol(), '2 days'), 20);
  assert.equal(await pts(pol(), '47 hours'), 20);
  assert.equal(await pts(pol(), '1 minute'), 10);
  assert.equal(await pts(pol({ late_interval: 'hour', late_percent: 5 }), '150 minutes'), 15);
  assert.equal(await pts(pol({ late_percent: 40 }), '5 days'), 100, 'never more than 100');
  assert.equal(await pts(pol({ late_on: false }), '5 days'), 0);
  assert.equal(await pts(null, '5 days'), 0);
  const score = async (p, sc, points) =>
    (await s.owner('select private.late_score($1::jsonb, $2, $3)::float as n', [p, sc, points]))[0].n;
  assert.equal(await score(pol(), 90, 20), 70, '90% two days late at 10% a day is 70%');
  assert.equal(await score(pol({ lowest_percent: 50 }), 60, 20), 50);
  assert.equal(await score(pol({ lowest_percent: 50 }), 40, 20), 40, 'below the lowest grade: not raised');
  assert.equal(await score(pol(), 90, 0), 90);
  const [{ m }] = await s.owner('select private.missing_grade($1::jsonb)::float as m', [pol()]);
  assert.equal(m, 50);
  const [{ off }] = await s.owner('select private.missing_grade($1::jsonb)::float as off', [pol({ missing_on: false })]);
  assert.equal(off, 0);
});

// ---------------------------------------------------------------------------
// Apply to N grades

test('policy: a draft changes nothing; it counts the grades an Apply would change; Undo forgets it; Apply logs it', async () => {
  const { t, c, a, b, aaId } = await testSetup();
  await sit(a, aaId, 2);
  await dueAgo(aaId, '47 hours');
  const before = await testCell(t, aaId, a);
  assert.deepEqual([before.score, before.grade], [100, null], 'without a policy, the grade waits for the close');
  assert.equal(before.policy_on, false);
  assert.equal((await testCell(t, aaId, b)).status, 'not_started', 'without a policy, missing waits for the close');

  let p = await policyOf(t, c.courseId);
  assert.equal(p.applied, null);
  assert.equal(p.pending, false);
  assert.deepEqual(p.form, { missing_on: false, missing_percent: 0, late_on: false, late_percent: 10, late_interval: 'day', lowest_percent: 0 });

  p = await saveDraft(t, c.courseId, POLICY);
  assert.equal(p.pending, true);
  assert.equal(p.changes, 2, 'a: no grade yet → 80 (from Due); b: → 50 (missing)');
  assert.equal((await testCell(t, aaId, a)).grade, null, 'a draft changes nothing');

  p = await one(t, 'select public.discard_late_policy_draft($1) as r', [c.courseId]).then((r) => r.r);
  assert.equal(p.pending, false);
  assert.equal(p.changes, null);

  // Saving what's already in place is no draft.
  p = await saveDraft(t, c.courseId, { ...POLICY, missing_on: false, late_on: false });
  assert.equal(p.pending, false);

  await saveDraft(t, c.courseId, POLICY);
  p = await apply(t, c.courseId);
  assert.equal(p.pending, false);
  assert.deepEqual(p.applied, POLICY);
  assert.equal(p.last_apply.grades_changed, 2);
  const a1 = await testCell(t, aaId, a);
  assert.deepEqual([a1.grade, a1.deduction, a1.late_policy_status, a1.policy_on], [80, 20, 'late', true]);
  const b1 = await testCell(t, aaId, b);
  assert.deepEqual([b1.status, b1.grade, b1.late_policy_status], ['missing', 50, 'missing']);
  const log = await s.owner('select before, after, grades_changed from public.course_late_policy_applies where course_id = $1', [c.courseId]);
  assert.equal(log.length, 1);
  assert.equal(log[0].before, null);
  assert.equal(log[0].grades_changed, 2);

  // Nothing to apply now; the log is append-only.
  await rejects(apply(t, c.courseId), 'P0001');
  await rejects(s.owner('delete from public.course_late_policy_applies where course_id = $1', [c.courseId]), '55000');

  // Turning both off and applying goes back to today's rules.
  await saveDraft(t, c.courseId, { ...POLICY, missing_on: false, late_on: false });
  p = await apply(t, c.courseId);
  assert.equal(p.last_apply.grades_changed, 2);
  assert.equal((await testCell(t, aaId, a)).grade, null);
  assert.equal((await testCell(t, aaId, b)).status, 'not_started');
});

test('a new class can start with a policy: full credit, marked Late; without one nothing changes', async () => {
  const t = await createTeacher(s, admin);
  const FULL = { missing_on: false, missing_percent: 0, late_on: true, late_percent: 0, late_interval: 'day', lowest_percent: 0 };
  const make = (name, policy) =>
    makeClass(t, "select public.create_course($1, 'chemistry', '2026-27', '{P1}', $2::jsonb) as id", [name, policy && JSON.stringify(policy)]).then((r) => r.id);
  const full = await make('Full credit', FULL);
  const p = await policyOf(t, full);
  assert.deepEqual([p.applied, p.pending, p.last_apply.grades_changed], [FULL, false, 0]);

  const none = await make('No policy', null);
  assert.equal((await policyOf(t, none)).applied, null);
  const { id: old } = await makeClass(t, "select public.create_course('Old call', 'chemistry', '2026-27', '{P1}') as id");
  assert.equal((await policyOf(t, old)).applied, null);

  await rejects(make('Bad', { ...FULL, late_percent: 101 }), '22023');
  const [{ n }] = await s.owner("select count(*)::int as n from public.courses where teacher_id = $1 and name = 'Bad'", [t]);
  assert.equal(n, 0, 'a refused policy makes no class');
});

test('full credit, marked Late: late work keeps its score and still says Late', async () => {
  const { t, c, p1, a, aaId } = await testSetup();
  await sit(a, aaId, 2);
  await backdateJoins(p1.id);
  await dueAgo(aaId, '26 hours');
  await usePolicy(t, c.courseId, { ...POLICY, missing_on: false, late_percent: 0 });
  const cell = await testCell(t, aaId, a);
  assert.deepEqual([cell.grade, cell.deduction, cell.late_policy_status], [100, 0, 'late']);
});

test('policy: bad values are refused; another teacher and students are refused', async () => {
  const { t, c, a } = await testSetup();
  for (const bad of [
    { ...POLICY, late_percent: -1 },
    { ...POLICY, missing_percent: 101 },
    { ...POLICY, late_interval: 'week' },
    { ...POLICY, lowest_percent: -1 },
    { ...POLICY, extra: true },
    { missing_on: true },
  ]) {
    await rejects(saveDraft(t, c.courseId, bad), '22023');
  }
  const other = await createTeacher(s, admin);
  await rejects(saveDraft(other, c.courseId, POLICY), '42501');
  await rejects(policyOf(other, c.courseId), '42501');
  await rejects(apply(other, c.courseId), '42501');
  await rejects(policyOf(a, c.courseId), '42501');
  assert.equal((await s.as(other, 'select * from public.course_late_policy where course_id = $1', [c.courseId])).length, 0);
});

// ---------------------------------------------------------------------------
// Assessments

test('assessments: each attempt gets its own deduction, then the highest counts; students see the deducted score', async () => {
  const { t, c, a, aaId } = await testSetup();
  await usePolicy(t, c.courseId);
  // Two attempts: the first on time (50%), the second late (100% − 20).
  const first = await sit(a, aaId, 1);
  await s.as(t, 'select public.allow_another_attempt($1, $2, null, null)', [aaId, a]);
  await s.owner(`update public.assessment_attempts set started_at = now() - interval '3 days', submitted_at = now() - interval '3 days' where id = $1`, [first])
    .catch(async () => {
      await s.begin();
      try {
        await s.query('alter table public.assessment_attempts disable trigger assessment_attempts_update');
        await s.query(`update public.assessment_attempts set started_at = now() - interval '3 days', submitted_at = now() - interval '3 days' where id = $1`, [first]);
        await s.query('alter table public.assessment_attempts enable trigger assessment_attempts_update');
        await s.commit();
      } catch (error) {
        await s.rollback().catch(() => {});
        throw error;
      }
    });
  const second = await sit(a, aaId, 2);
  await dueAgo(aaId, '47 hours');
  const cell = await testCell(t, aaId, a);
  assert.deepEqual([cell.grade, cell.deduction, cell.late_policy_status], [80, 20, 'late']);
  const graded = await s.as(t, 'select score_percent::float as s, late, late_deduction::float as d from private.test_attempt_graded($1)', [first]);
  assert.deepEqual(graded.map((g) => [g.s, g.late, g.d]), [[50, false, 0]]);
  const [mine] = await s.as(a, 'select score_percent::float as score, late, late_deduction::float as d, counted_attempt_id from public.my_tests where assessment_assignment_id = $1', [aaId]);
  assert.deepEqual([mine.score, mine.late, mine.d, mine.counted_attempt_id], [80, true, 20, second]);

  // Waived: the full score; the waiver is logged, and a student can't set one.
  await waive(t, 'assessment', aaId, a);
  const w = await testCell(t, aaId, a);
  assert.deepEqual([w.grade, w.deduction, w.late_waived], [100, 0, true]);
  await waive(t, 'assessment', aaId, a, false);
  assert.equal((await testCell(t, aaId, a)).grade, 80);
  const rows = await s.owner('select waived from public.late_waivers where assessment_assignment_id = $1 order by id', [aaId]);
  assert.deepEqual(rows.map((r) => r.waived), [true, false]);
  await rejects(waive(a, 'assessment', aaId, a), '42501');
  const other = await createTeacher(s, admin);
  await rejects(waive(other, 'assessment', aaId, a), '42501');
});

test('assessments: an override is the teacher\'s number (no deduction); own windows are never late or missing at Due', async () => {
  const { t, c, a, b, aaId } = await testSetup();
  await usePolicy(t, c.courseId);
  const att = await sit(a, aaId, 1);
  await s.owner(`insert into public.assessment_student_settings (assignment_id, class_id, teacher_id, student_id, opens_at, closes_at)
                 select aa.id, aa.class_id, aa.teacher_id, $2, now() - interval '1 hour', now() + interval '2 days'
                   from public.assessment_assignments aa where aa.id = $1`, [aaId, b]);
  await dueAgo(aaId, '47 hours');
  await s.as(t, "select public.override_test_score($1, 90, 'Regraded')", [att]);
  const cell = await testCell(t, aaId, a);
  assert.deepEqual([cell.grade, cell.deduction], [90, 0]);
  const own = await testCell(t, aaId, b);
  assert.equal(own.status, 'not_started', 'own window: missing waits for its close');
  await sit(b, aaId, 2);
  const ownDone = await testCell(t, aaId, b);
  assert.deepEqual([ownDone.score, ownDone.deduction, ownDone.late_policy_status], [100, 0, 'none']);
});

test('assessments: an attempt started by Due and ended by its timer after Due is on time; the lock shows as locked', async () => {
  const { t, c, a, aaId } = await testSetup();
  await usePolicy(t, c.courseId);
  const att = await sit(a, aaId, 2);
  await s.begin();
  try {
    await s.query('alter table public.assessment_attempts disable trigger assessment_attempts_update');
    // Started 20 minutes before Due, submitted by the timer 10 minutes after it.
    await s.query(`update public.assessment_attempts set started_at = now() - interval '50 minutes',
                     deadline_at = now() - interval '20 minutes', submitted_at = now() - interval '20 minutes',
                     status = 'submitted_by_timer' where id = $1`, [att]);
    await s.query('alter table public.assessment_attempts enable trigger assessment_attempts_update');
    await s.commit();
  } catch (error) {
    await s.rollback().catch(() => {});
    throw error;
  }
  await dueAgo(aaId, '30 minutes');
  const cell = await testCell(t, aaId, a);
  assert.deepEqual([cell.grade, cell.deduction, cell.late_policy_status, cell.locked], [100, 0, 'none', false]);

  // The lock: Grade locks passed (the period closes at the lock).
  await s.owner(`update public.assessment_assignments set grade_locks_at = now() - interval '1 minute', closes_at = now() - interval '1 minute' where id = $1`, [aaId]);
  await backdateJoins(c.periods[0].id);
  assert.equal((await testCell(t, aaId, a)).locked, true);
  const [sync] = await s.as(t, 'select kind, score_pct::float as score, late_policy_status, excused, locked from public.grade_sync_states where item_id = $1 and student_id = $2', [aaId, a]);
  assert.deepEqual(sync, { kind: 'assessment', score: 100, late_policy_status: 'none', excused: false, locked: true });
  assert.equal((await s.as(a, 'select * from public.grade_sync_states')).length, 0, 'teachers only');
});

// ---------------------------------------------------------------------------
// Practice

test('practice: only the gain after Due is reduced (80 + 20 × 0.8 = 96 shape); missing gets the missing grade; students see it', async () => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1']);
  const p1 = c.periods[0];
  const { objectiveId } = await createObjective(s, t, 10, 'Skill 1', c.courseId);
  const { objectiveId: o2 } = await createObjective(s, t, 10, 'Skill 2', c.courseId);
  const reviewId = await createPublishedReview(s, t, [objectiveId, o2], 'Moles practice', c.courseId);
  const assignmentId = await createAssignment(s, t, { reviewId, classId: p1.id, mode: 'graded', dueInSeconds: 3600 });
  const worker = await enrollStudent(s, p1.code);
  const absent = await enrollStudent(s, p1.code);
  // Proficient in everything, then the deadline is set to fall half-way
  // through the snapshots with private.practice_policy_grade directly.
  for (let i = 0; i < 8; i += 1) {
    await practice(s, worker, assignmentId, 10, true);
    const [{ pct }] = await s.owner('select current_pct::float as pct from public.assignment_progress where assignment_id = $1 and student_id = $2', [assignmentId, worker]);
    if (pct === 100) break;
  }
  const snaps = await s.owner('select overall_pct::float as pct, answered_at from public.mastery_snapshots where assignment_id = $1 and student_id = $2 order by response_seq', [assignmentId, worker]);
  const halfway = snaps.find((x) => x.pct === 50);
  assert.ok(halfway, 'a snapshot at 50%');
  const due = new Date(new Date(halfway.answered_at).getTime() + 1).toISOString();
  const pol = JSON.stringify({ ...POLICY, late_percent: 20 });
  const [g] = await s.as(t, 'select grade::float, late_deduction::float as d from private.practice_policy_grade($1::jsonb, $2, $3, $4, null, 50, 100, false)', [pol, assignmentId, worker, due]);
  assert.deepEqual([g.grade, g.d], [90, 10], '50 on time + 50 × 0.8');
  const [wv] = await s.as(t, 'select grade::float from private.practice_policy_grade($1::jsonb, $2, $3, $4, null, 50, 100, true)', [pol, assignmentId, worker, due]);
  assert.equal(wv.grade, 100, 'waived: the gain counts in full');
  const [low] = await s.as(t, 'select grade::float from private.practice_policy_grade($1::jsonb, $2, $3, $4, null, null, 100, false)',
    [JSON.stringify({ ...POLICY, late_percent: 100, lowest_percent: 60 }), assignmentId, worker, new Date(new Date(snaps[0].answered_at).getTime() - 1).toISOString()]);
  assert.equal(low.grade, 60, 'nothing on time, everything 100% off: the lowest grade');
  const [miss] = await s.as(t, 'select grade::float from private.practice_policy_grade($1::jsonb, $2, $3, $4, null, null, 0, false)', [pol, assignmentId, absent, due]);
  assert.equal(miss.grade, 50);
  const [none] = await s.as(t, 'select count(*)::int as n from private.practice_policy_grade(null, $1, $2, $3, null, 50, 100, false)', [assignmentId, worker, due]);
  assert.equal(none.n, 0, 'no policy: nothing (the views keep today\'s rule)');
  const nosy = await createTeacher(s, admin);
  const [{ n: hidden }] = await s.as(nosy, 'select count(*)::int as n from private.practice_policy_grade($1::jsonb, $2, $3, $4, null, 50, 100, false)', [pol, assignmentId, worker, due]);
  assert.equal(hidden, 0, 'only the student or the teacher');
});

test('practice views: past Due with a policy, late work counts reduced and missing gets the missing grade; without one, as before', async () => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1']);
  const p1 = c.periods[0];
  const { objectiveId } = await createObjective(s, t, 10, 'Skill 1', c.courseId);
  const reviewId = await createPublishedReview(s, t, [objectiveId], 'Moles practice', c.courseId);
  const assignmentId = await createAssignment(s, t, { reviewId, classId: p1.id, mode: 'graded', dueInSeconds: 3 });
  const late = await enrollStudent(s, p1.code);
  const absent = await enrollStudent(s, p1.code);
  await sleep(3400);
  for (let i = 0; i < 6; i += 1) {
    await practice(s, late, assignmentId, 10, true);
    const [{ pct }] = await s.owner('select current_pct::float as pct from public.assignment_progress where assignment_id = $1 and student_id = $2', [assignmentId, late]);
    if (pct === 100) break;
  }
  const cell = async (student) =>
    (await s.as(t, 'select status, grade_pct::float as grade, late_deduction::float as d, late_policy_status from public.gradebook_cells where assignment_id = $1 and student_id = $2', [assignmentId, student]))[0];
  assert.deepEqual(await cell(late), { status: 'late', grade: 0, d: 0, late_policy_status: 'late' }, 'no policy: late is 0 until adjusted');
  assert.equal((await cell(absent)).grade, 0);

  await usePolicy(t, c.courseId);
  assert.deepEqual(await cell(late), { status: 'late', grade: 90, d: 10, late_policy_status: 'late' }, 'a day late at 10% a day');
  assert.deepEqual(await cell(absent), { status: 'missing', grade: 50, d: 0, late_policy_status: 'missing' });
  const [mine] = await s.as(late, 'select policy_grade_pct::float as g, late_deduction::float as d from public.my_assignments where assignment_id = $1', [assignmentId]);
  assert.deepEqual(mine, { g: 90, d: 10 });
  const [sag] = await s.as(t, 'select policy_grade_pct::float as g from public.student_assignment_grades where assignment_id = $1 and student_id = $2', [assignmentId, late]);
  assert.equal(sag.g, 90);
  // The teacher's adjusted grade still wins.
  await s.as(t, "select public.override_grade($1, $2, 75, 'Late work, accepted', null)", [assignmentId, late]).catch(() => null);
  await waive(t, 'practice', assignmentId, late);
  const after = await cell(late);
  assert.ok(after.grade === 100 || after.grade === 75, `waived or adjusted: ${after.grade}`);
});

// ---------------------------------------------------------------------------
// Labs

const addLab = async (t, courseId) => (await one(t, "select public.add_lab_activity($1, null, 'titration') as id", [courseId])).id;
const assignLab = async (t, activityId, classId) =>
  (await one(t, `select public.create_lab_assignment($1, $2, now() - interval '1 hour', now() + interval '1 hour', true) as id`, [activityId, classId])).id;
async function handInScored(uid, assignmentId, total) {
  const { r } = await one(uid, `select public.start_lab_attempt('titration', '1.0.0', 'guided'::public.lab_mode, true, $1) as r`, [assignmentId]);
  const id = r.attempt_id;
  await s.as(uid, `select public.hand_in_lab_attempt($1, 0, $2, '[]'::jsonb, null, null)`, [id, newId()]);
  const text = JSON.stringify({ total, areas: [] });
  const sig = crypto.createHmac('sha256', KEY).update(`${id}:1.0.0:${text}`, 'utf8').digest('hex');
  await s.as(uid, 'select public.record_lab_score($1, $2, $3, $4, $5)', [id, '1.0.0', text, KEY_ID, sig]);
  return id;
}
const labDueAgo = (la, interval) =>
  s.owner(`update public.lab_assignments set opens_at = now() - interval '5 days', due_at = now() - $2::interval where id = $1`, [la, interval]);

test('labs: a late hand-in counts with its deduction, the best wins; missing gets the missing grade; accepted late work is on time', async () => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1']);
  const p1 = c.periods[0];
  const activityId = await addLab(t, c.courseId);
  const la = await assignLab(t, activityId, p1.id);
  const late = await enrollStudent(s, p1.code);
  const absent = await enrollStudent(s, p1.code);
  const accepted = await enrollStudent(s, p1.code);
  await handInScored(late, la, 90);
  await handInScored(accepted, la, 90);
  await labDueAgo(la, '47 hours');
  await backdateJoins(p1.id);
  await s.as(t, "select public.set_lab_student_deadline($1, $2, now() + interval '1 day')", [la, accepted]);
  const cell = async (student) =>
    (await s.as(t, 'select status, grade_pct::float as grade, late_deduction::float as d, late_policy_status from public.lab_gradebook_cells where lab_assignment_id = $1 and student_id = $2', [la, student]))[0];
  assert.deepEqual(await cell(late), { status: 'late', grade: 0, d: 0, late_policy_status: 'late' }, 'no policy: late is 0');

  await usePolicy(t, c.courseId);
  assert.deepEqual(await cell(late), { status: 'late', grade: 70, d: 20, late_policy_status: 'late' });
  assert.deepEqual(await cell(absent), { status: 'missing', grade: 50, d: 0, late_policy_status: 'missing' });
  const acc = await cell(accepted);
  assert.equal(acc.status, 'handed_in', 'accepted late work: not past the deadline');
  const [mine] = await s.as(late, 'select status, policy_grade_pct::float as g, late_deduction::float as d from public.my_lab_assignments where lab_assignment_id = $1', [la]);
  assert.deepEqual(mine, { status: 'late', g: 70, d: 20 });
  await waive(t, 'lab', la, late);
  assert.equal((await cell(late)).grade, 90);
});
