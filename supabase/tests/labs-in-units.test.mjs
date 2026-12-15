// Migration 7: labs in units (docs/redesign-phase-7-plan.md). Labs as
// activities, lab assignments per period, assigned attempts, the read rules
// and the teacher and student views.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { Session, sleep } from './lib/db.mjs';
import {
  createAdmin, createAssignment, createCourse, createObjective, createPublishedReview, createTeacher, enrollStudent, newId,
} from './lib/fixtures.mjs';

let s;
let admin;
const KEY_ID = 7;
let KEY;
before(async () => {
  s = await Session.open('labs-in-units');
  admin = await createAdmin(s);
  await s.owner('insert into private.lab_signing_keys (id, secret) values ($1, $2) on conflict (id) do nothing', [KEY_ID, crypto.randomBytes(32)]);
  [{ secret: KEY }] = await s.owner('select secret from private.lab_signing_keys where id = $1', [KEY_ID]);
});
after(async () => {
  await s.close();
});

const rejects = (promise, code) => assert.rejects(promise, (e) => e.code === code);
const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];

const addLab = async (t, courseId, unitId = null, labId = 'titration') =>
  (await one(t, 'select public.add_lab_activity($1, $2, $3) as id', [courseId, unitId, labId])).id;
// Opens an hour ago; due in `dueSeconds` (null: no due date).
const assignLab = async (t, activityId, classId, { graded = true, dueSeconds = 3600, opensSeconds = -3600 } = {}) =>
  (await one(
    t,
    `select public.create_lab_assignment($1, $2, now() + make_interval(secs => $3::double precision),
       case when $4::double precision is null then null else now() + make_interval(secs => $4::double precision) end, $5) as id`,
    [activityId, classId, opensSeconds, dueSeconds, graded],
  )).id;
const start = async (uid, assignmentId = null, mode = 'guided', startNew = false, labId = 'titration') =>
  (await one(uid, `select public.start_lab_attempt($1, '1.0.0', $2::public.lab_mode, $3, $4) as r`, [labId, mode, startNew, assignmentId])).r;
const save = (uid, attemptId) =>
  s.as(uid, `select public.save_lab_progress($1, 0, $2, '[]'::jsonb, null, null, null)`, [attemptId, newId()]);
// Hands in a fresh guided attempt and stores its score. Returns the attempt id.
async function handInScored(uid, assignmentId, total) {
  const { attempt_id: id } = await start(uid, assignmentId, 'guided', true);
  await s.as(uid, `select public.hand_in_lab_attempt($1, 0, $2, '[]'::jsonb, null, null)`, [id, newId()]);
  const text = JSON.stringify({ total, areas: [] });
  const sig = crypto.createHmac('sha256', KEY).update(`${id}:1.0.0:${text}`, 'utf8').digest('hex');
  await s.as(uid, 'select public.record_lab_score($1, $2, $3, $4, $5)', [id, '1.0.0', text, KEY_ID, sig]);
  return id;
}

// A chemistry class with periods P1 and P2 and a titration lab in No unit.
async function setup() {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1', 'P2']);
  const [p1, p2] = c.periods;
  const activityId = await addLab(t, c.courseId);
  return { t, c, p1, p2, activityId };
}

const cells = (uid, labAssignmentId) =>
  s.as(
    uid,
    `select student_id, status, grade_pct::float as grade, best_pct::float as best, late, late_pct::float as late_pct,
            past_due, in_progress, report_attempt_id, enrollment_status
       from public.lab_gradebook_cells where lab_assignment_id = $1`,
    [labAssignmentId],
  );
const byStudent = async (uid, labAssignmentId) =>
  Object.fromEntries((await cells(uid, labAssignmentId)).map((r) => [r.student_id, r]));

// ---------------------------------------------------------------------------
// Labs as activities

test('add: a lab goes at the end of its unit, the same lab can be added twice; coming-soon labs and other teachers are refused', async () => {
  const { t, c, activityId } = await setup();
  const [{ id: unitId }] = await s.as(t, "select public.create_unit($1, 'Acids and bases') as id", [c.courseId]);
  const first = await addLab(t, c.courseId, unitId);
  const second = await addLab(t, c.courseId, unitId);
  const rows = await s.as(t, 'select id, kind, lab_id, position from public.activities where unit_id = $1 order by position', [unitId]);
  assert.deepEqual(rows.map((r) => [r.id, r.kind, r.lab_id, r.position]), [
    [first, 'lab', 'titration', 1],
    [second, 'lab', 'titration', 2],
  ]);
  // It moves like practice.
  await s.as(t, 'select public.move_activity($1, null, 1)', [second]);
  const noUnit = await s.as(t, 'select id from public.activities where course_id = $1 and unit_id is null order by position', [c.courseId]);
  assert.deepEqual(noUnit.map((r) => r.id), [second, activityId]);

  await rejects(addLab(t, c.courseId, null, 'calorimetry'), '22023');
  const other = await createTeacher(s, admin);
  await rejects(addLab(other, c.courseId), '42501');
  // lab_id can't change, and a lab row needs its lab.
  await rejects(s.owner("update public.activities set lab_id = 'calorimetry' where id = $1", [first]), '55000');
  await rejects(s.owner("update public.activities set lab_id = null where id = $1", [first]), '55000');
});

test('remove: allowed while nobody has started it (its period assignments go too); after that, only archive', async () => {
  const { t, c, p1, activityId } = await setup();
  const unstarted = await addLab(t, c.courseId);
  await assignLab(t, unstarted, p1.id);
  await s.as(t, 'select public.remove_lab_activity($1)', [unstarted]);
  assert.equal((await s.owner('select count(*)::int as n from public.activities where id = $1', [unstarted]))[0].n, 0);
  const left = await s.as(t, 'select id, position from public.activities where course_id = $1', [c.courseId]);
  assert.deepEqual(left.map((r) => [r.id, r.position]), [[activityId, 1]], 'renumbered');

  const la = await assignLab(t, activityId, p1.id);
  const student = await enrollStudent(s, p1.code);
  await start(student, la);
  await rejects(s.as(t, 'select public.remove_lab_activity($1)', [activityId]), '23514');
  await s.as(t, 'select public.set_lab_activity_archived($1, true)', [activityId]);
  assert.deepEqual(await s.as(student, 'select * from public.my_lab_assignments'), [], 'hidden from students');
  assert.equal((await cells(t, la)).length, 1, 'kept in Grades');
  await rejects(start(student, la, 'guided', true), '42501');
  await s.as(t, 'select public.set_lab_activity_archived($1, false)', [activityId]);
  assert.equal((await s.as(student, 'select * from public.my_lab_assignments')).length, 1, 'restored as it was');
});

// ---------------------------------------------------------------------------
// Lab assignments

test('assign: periods of this class only, once per period; graded needs a due date; graded is locked after the first attempt', async () => {
  const { t, p1, p2, activityId } = await setup();
  const elsewhere = await createCourse(s, t, 'Physics', ['P5']);
  await rejects(assignLab(t, activityId, elsewhere.periods[0].id), '23514');
  await rejects(assignLab(t, activityId, p1.id, { dueSeconds: null }), '22023');
  const ungraded = await assignLab(t, activityId, p2.id, { graded: false, dueSeconds: null });
  const la = await assignLab(t, activityId, p1.id);
  await rejects(assignLab(t, activityId, p1.id), '23505');
  const stranger = await createTeacher(s, admin);
  await rejects(assignLab(stranger, activityId, p1.id), '42501');

  const update = (id, graded, dueSeconds = 7200) =>
    s.as(t, `select public.update_lab_assignment($1, now() - interval '1 hour', now() + make_interval(secs => $3::double precision), $2)`, [id, graded, dueSeconds]);
  await update(la, false);
  await update(la, true);
  const student = await enrollStudent(s, p1.code);
  await start(student, la);
  await rejects(update(la, false), '23514');
  await update(la, true, 9000); // dates can still change

  // Extensions: graded labs, students of the period, later than the period's due date.
  await rejects(s.as(t, "select public.set_lab_student_deadline($1, $2, now() + interval '1 day')", [ungraded, student]), '42501');
  await rejects(s.as(t, "select public.set_lab_student_deadline($1, $2, now() + interval '1 minute')", [la, student]), '22023');
  await s.as(t, "select public.set_lab_student_deadline($1, $2, now() + interval '1 day')", [la, student]);
  assert.equal((await s.as(student, 'select count(*)::int as n from public.lab_student_deadlines'))[0].n, 1);
  await s.as(t, 'select public.set_lab_student_deadline($1, $2, null)', [la, student]);
  assert.equal((await s.as(t, 'select count(*)::int as n from public.lab_student_deadlines where lab_assignment_id = $1', [la]))[0].n, 0);
});

// ---------------------------------------------------------------------------
// Starting an assigned lab

test('start: only in a period the student is active in, once open and live, and in guided mode', async () => {
  const { t, p1, p2, activityId } = await setup();
  const la = await assignLab(t, activityId, p1.id);
  const inP1 = await enrollStudent(s, p1.code);
  const inP2 = await enrollStudent(s, p2.code);

  await rejects(start(inP2, la), '42501'); // not in that period
  await rejects(start(inP1, la, 'free_play'), '22023'); // assigned labs are guided
  const r = await start(inP1, la);
  const [row] = await s.owner('select assignment_id, class_id, mode from public.lab_attempts where id = $1', [r.attempt_id]);
  assert.deepEqual([row.assignment_id, row.class_id, row.mode], [la, p1.id, 'guided']);
  await rejects(s.owner('update public.lab_attempts set assignment_id = null, class_id = null where id = $1', [r.attempt_id]), '55000');

  // Removed from the period.
  const removed = await enrollStudent(s, p1.code);
  await s.as(t, 'select public.remove_student($1, $2)', [p1.id, removed]);
  await rejects(start(removed, la), '42501');

  // Not open yet; archived.
  const later = await assignLab(t, activityId, p2.id, { opensSeconds: 3600, dueSeconds: 7200 });
  await rejects(start(inP2, later), '42501');
  await s.as(t, 'select public.set_lab_assignment_archived($1, true)', [la]);
  await rejects(start(inP1, la, 'guided', true), '42501');
});

test('start: an assignment for a different lab is refused', async () => {
  // Make a lab that isn't available (titration and density are) available inside
  // a rolled-back transaction.
  const { t, c, p1 } = await setup();
  const student = await enrollStudent(s, p1.code);
  await s.begin();
  try {
    await s.query("create or replace function private.lab_is_available(p_lab_id text) returns boolean language sql immutable set search_path = '' as $$ select p_lab_id in ('titration', 'calorimetry') $$");
    const as = async (uid) => {
      await s.query('reset role');
      await s.query('set local role authenticated');
      await s.query("select set_config('request.jwt.claims', $1, true), set_config('request.jwt.claim.sub', $2, true)", [
        JSON.stringify({ sub: uid, role: 'authenticated' }), uid,
      ]);
    };
    await as(t);
    const [{ id: act }] = await s.query("select public.add_lab_activity($1, null, 'calorimetry') as id", [c.courseId]);
    const [{ id: la }] = await s.query("select public.create_lab_assignment($1, $2, now() - interval '1 hour', now() + interval '1 hour', true) as id", [act, p1.id]);
    await as(student);
    await assert.rejects(
      s.query("select public.start_lab_attempt('titration', '1.0.0', 'guided', false, $1)", [la]),
      (e) => e.code === '22023' && /different lab/.test(e.message),
    );
  } finally {
    await s.rollback();
  }
});

test('start: an assigned attempt never cancels free play or another period\'s attempt', async () => {
  const a = await setup();
  const b = await setup();
  const laA = await assignLab(a.t, a.activityId, a.p1.id);
  const laB = await assignLab(b.t, b.activityId, b.p1.id);
  const student = await enrollStudent(s, a.p1.code);
  await s.as(student, 'select public.join_class($1)', [b.p1.code]);

  const freeGuided = await start(student);
  const freePlay = await start(student, null, 'free_play');
  const inA = await start(student, laA);
  const inB = await start(student, laB);
  const ids = [freeGuided, freePlay, inA, inB].map((r) => r.attempt_id);
  assert.equal(new Set(ids).size, 4);
  assert.equal((await start(student, laA)).attempt_id, inA.attempt_id, 'resumes the assigned attempt');
  assert.equal((await start(student)).attempt_id, freeGuided.attempt_id, 'free guided is still there');

  const fresh = await start(student, laA, 'guided', true);
  const rows = await s.owner('select id, status from public.lab_attempts where student_id = $1', [student]);
  const status = Object.fromEntries(rows.map((r) => [r.id, r.status]));
  assert.equal(status[inA.attempt_id], 'abandoned');
  assert.equal(status[fresh.attempt_id], 'in_progress');
  for (const r of [freeGuided, freePlay, inB]) assert.equal(status[r.attempt_id], 'in_progress');
});

// ---------------------------------------------------------------------------
// Read rules

test('read: students never see another student\'s lab rows, or their own unknown before hand-in', async () => {
  const { t, p1, p2, activityId } = await setup();
  const la = await assignLab(t, activityId, p1.id);
  const laLater = await assignLab(t, activityId, p2.id, { opensSeconds: 3600, dueSeconds: 7200 });
  const ana = await enrollStudent(s, p1.code);
  const ben = await enrollStudent(s, p1.code);
  const cal = await enrollStudent(s, p2.code);
  const handed = await handInScored(ana, la, 80);
  const { attempt_id: open } = await start(ana, la);
  await save(ana, open);

  for (const tbl of ['lab_attempts', 'lab_attempt_events', 'lab_attempt_secrets', 'lab_attempt_scores']) {
    assert.equal((await one(ben, `select count(*)::int as n from public.${tbl} where student_id = $1`, [ana])).n, 0, `${tbl}: a classmate`);
  }
  assert.equal((await one(ben, 'select count(*)::int as n from public.lab_student_deadlines')).n, 0);
  const secrets = await s.as(ana, 'select attempt_id from public.lab_attempt_secrets');
  assert.deepEqual(secrets.map((r) => r.attempt_id), [handed], 'only the handed-in unknown');

  // Lab assignments: open ones in their own active period.
  assert.deepEqual((await s.as(ben, 'select id from public.lab_assignments')).map((r) => r.id), [la]);
  assert.deepEqual(await s.as(cal, 'select id from public.lab_assignments'), [], 'P2\'s opens later');
  assert.deepEqual((await s.as(t, 'select id from public.lab_assignments order by id')).map((r) => r.id).sort(), [la, laLater].sort());
  const stranger = await createTeacher(s, admin);
  assert.deepEqual(await s.as(stranger, 'select id from public.lab_assignments'), []);
  assert.deepEqual(await s.as(stranger, 'select id from public.lab_attempts where student_id = $1', [ana]), []);
  await rejects(s.as(stranger, 'select public.get_lab_attempt($1)', [handed]), '42501');

  // my_lab_assignments: their own.
  const mine = await s.as(ana, 'select lab_assignment_id, status, best_pct::float as best, in_progress_attempt_id from public.my_lab_assignments');
  assert.deepEqual(mine.map((r) => [r.lab_assignment_id, r.status, r.best, r.in_progress_attempt_id]), [[la, 'done', 80, open]]);
  assert.deepEqual((await s.as(ben, 'select status from public.my_lab_assignments')).map((r) => r.status), ['not_started']);
  assert.deepEqual(await s.as(t, 'select * from public.my_lab_assignments'), [], 'nothing for the teacher');
});

test('read: the assignment\'s teacher keeps the attempts after the student leaves the period', async () => {
  const { t, p1, activityId } = await setup();
  const la = await assignLab(t, activityId, p1.id);
  const student = await enrollStudent(s, p1.code);
  const id = await handInScored(student, la, 70);
  await s.as(t, 'select public.remove_student($1, $2)', [p1.id, student]);
  assert.equal((await one(t, 'select count(*)::int as n from public.lab_attempts where id = $1', [id])).n, 1);
  assert.equal((await one(t, 'select count(*)::int as n from public.lab_attempt_scores where attempt_id = $1', [id])).n, 1);
  assert.equal((await one(t, 'select count(*)::int as n from public.lab_attempt_secrets where attempt_id = $1', [id])).n, 1);
  const [{ r }] = await s.as(t, 'select public.get_lab_attempt($1) as r', [id]);
  assert.equal(Number(r.score.total), 70);
  const [cell] = await cells(t, la);
  assert.deepEqual([cell.enrollment_status, cell.best], ['removed', 70]);
});

// ---------------------------------------------------------------------------
// Grades

test('lab_gradebook_cells: statuses before the deadline; best score; the report is the best attempt', async () => {
  const { t, p1, activityId } = await setup();
  const la = await assignLab(t, activityId, p1.id);
  const none = await enrollStudent(s, p1.code);
  const going = await enrollStudent(s, p1.code);
  const done = await enrollStudent(s, p1.code);
  await start(going, la);
  const low = await handInScored(done, la, 60);
  const high = await handInScored(done, la, 90);
  await handInScored(done, la, 75);
  // Free play and unassigned guided attempts never count.
  await handInScored(none, null, 100);

  const by = await byStudent(t, la);
  assert.deepEqual([by[none].status, by[going].status, by[done].status], ['not_started', 'in_progress', 'handed_in']);
  assert.equal(by[done].best, 90);
  assert.equal(by[done].report_attempt_id, high);
  assert.notEqual(by[done].report_attempt_id, low);
  for (const r of Object.values(by)) {
    assert.equal(r.past_due, false);
    assert.equal(r.grade, null, 'no grade before the deadline');
  }
});

test('lab_gradebook_cells: after the deadline, graded (best by the deadline), late (handed in only after it) and missing; not-graded labs are never missing', async () => {
  const { t, p1, p2, activityId } = await setup();
  const la = await assignLab(t, activityId, p1.id);
  const ungraded = await assignLab(t, activityId, p2.id, { graded: false, dueSeconds: 2 });
  const onTime = await enrollStudent(s, p1.code);
  const lateOnly = await enrollStudent(s, p1.code);
  const absent = await enrollStudent(s, p1.code);
  const p2Student = await enrollStudent(s, p2.code);

  const first = await handInScored(onTime, la, 60);
  // The deadline falls between the first and the later attempts.
  await s.owner(
    `update public.lab_assignments set due_at = (select ended_at from public.lab_attempts where id = $2) + interval '1 millisecond'
      where id = $1`,
    [la, first],
  );
  await handInScored(onTime, la, 95);
  await handInScored(lateOnly, la, 50);

  const by = await byStudent(t, la);
  assert.deepEqual([by[onTime].status, by[onTime].grade, by[onTime].late, by[onTime].late_pct], ['graded', 60, true, 95]);
  assert.deepEqual([by[lateOnly].status, by[lateOnly].grade, by[lateOnly].late, by[lateOnly].late_pct], ['late', 0, true, 50]);
  assert.deepEqual([by[absent].status, by[absent].grade, by[absent].late], ['missing', 0, false]);

  // The student's own view says the same in its words.
  assert.equal((await one(onTime, 'select status from public.my_lab_assignments')).status, 'done');
  assert.equal((await one(lateOnly, 'select status from public.my_lab_assignments')).status, 'late');
  assert.equal((await one(absent, 'select status from public.my_lab_assignments')).status, 'missing');

  await sleep(2500);
  const [cell] = await cells(t, ungraded);
  assert.deepEqual([cell.student_id, cell.status, cell.past_due], [p2Student, 'not_started', false]);
});

test('lab_gradebook_cells: no rows for students or another teacher', async () => {
  const { t, p1, activityId } = await setup();
  const la = await assignLab(t, activityId, p1.id);
  const ana = await enrollStudent(s, p1.code);
  await handInScored(ana, la, 80);
  assert.equal((await cells(t, la)).length, 1, 'the teacher has a row to hide');
  assert.deepEqual(await s.as(ana, 'select * from public.lab_gradebook_cells'), []);
  assert.deepEqual(await s.as(await createTeacher(s, admin), 'select * from public.lab_gradebook_cells'), []);
});

// ---------------------------------------------------------------------------
// Needs attention

const missing = (uid, courseId) =>
  s.as(uid, 'select kind, student_id, assignment_id, lab_assignment_id, late from public.student_missing_work where course_id = $1', [courseId]);

test('missing: graded labs join missing practice; Mark as helped works for both, and the four-argument call still works', async () => {
  const { t, c, p1, activityId } = await setup();
  const { objectiveId } = await createObjective(s, t, 10, 'Moles', c.courseId);
  const reviewId = await createPublishedReview(s, t, [objectiveId], 'Moles practice', c.courseId);
  const practiceId = await createAssignment(s, t, { reviewId, classId: p1.id, dueInSeconds: 2 });
  const la = await assignLab(t, activityId, p1.id, { dueSeconds: 2 });
  const student = await enrollStudent(s, p1.code);
  assert.deepEqual(await missing(t, c.courseId), [], 'not before the deadline');
  await sleep(2500);

  const rows = await missing(t, c.courseId);
  assert.deepEqual(
    rows.map((r) => [r.kind, r.student_id, r.assignment_id, r.lab_assignment_id]).sort(),
    [['lab', student, null, la], ['practice', student, practiceId, null]],
  );
  assert.deepEqual(await missing(student, c.courseId), [], 'students see none');

  // The phase 5 call, four arguments.
  await s.as(t, "select public.dismiss_attention($1, 'missing', $2, null)", [student, practiceId]);
  await s.as(t, "select public.dismiss_attention($1, 'missing', null, null, $2)", [student, la]);
  assert.deepEqual(await missing(t, c.courseId), []);

  await rejects(s.as(t, "select public.dismiss_attention($1, 'missing', $2, null, $3)", [student, practiceId, la]), '22023');
  const stranger = await createTeacher(s, admin);
  await rejects(s.as(stranger, "select public.dismiss_attention($1, 'missing', null, null, $2)", [student, la]), '42501');
  // A lab marked as helped can no longer be removed, only archived.
  await rejects(s.as(t, 'select public.remove_lab_activity($1)', [activityId]), '23514');
});

// Runs `sql` as `uid` with the students' joins and the period's lab opening
// shifted 8 days back, then rolls everything back.
async function eightDaysLater(uid, students, periods, sql) {
  await s.begin();
  try {
    await s.query('alter table public.class_enrollment_events disable trigger user');
    await s.query(`update public.class_enrollment_events set occurred_at = occurred_at - interval '8 days' where student_id = any($1::uuid[])`, [students]);
    await s.query(`update public.lab_assignments set opens_at = opens_at - interval '8 days' where class_id = any($1::uuid[])`, [periods]);
    await s.query('set local role authenticated');
    await s.query("select set_config('request.jwt.claims', $1, true), set_config('request.jwt.claim.sub', $2, true)", [
      JSON.stringify({ sub: uid, role: 'authenticated' }), uid,
    ]);
    return await s.query(sql);
  } finally {
    await s.rollback();
  }
}

test('inactive: an open lab counts as open work, and saving lab work counts as activity', async () => {
  const { t, c, p1, activityId } = await setup();
  const la = await assignLab(t, activityId, p1.id);
  const quiet = await enrollStudent(s, p1.code);
  const working = await enrollStudent(s, p1.code);
  const { attempt_id: id } = await start(working, la);
  await save(working, id);
  // Free play doesn't count as work in the class.
  const { attempt_id: free } = await start(quiet, null, 'free_play');
  await save(quiet, free);

  const sql = `select student_id, last_lab_saved_at from public.student_inactive where course_id = '${c.courseId}'`;
  const rows = await eightDaysLater(t, [quiet, working], [p1.id], sql);
  assert.deepEqual(rows.map((r) => r.student_id), [quiet]);
  assert.equal(rows[0].last_lab_saved_at, null);
  assert.deepEqual(await eightDaysLater(quiet, [quiet, working], [p1.id], sql), [], 'students see none');
});

// ---------------------------------------------------------------------------
// Score pending (the phase 7 follow-up migration): handed in, score not stored

// Hands in a fresh guided attempt without storing its score (as when signing
// fails at hand-in). Returns the attempt id.
async function handInUnscored(uid, assignmentId) {
  const { attempt_id: id } = await start(uid, assignmentId, 'guided', true);
  await s.as(uid, `select public.hand_in_lab_attempt($1, 0, $2, '[]'::jsonb, null, null)`, [id, newId()]);
  return id;
}
// Stores a score as the app does when someone opens the report.
async function recordScore(uid, attemptId, total) {
  const text = JSON.stringify({ total, areas: [] });
  const sig = crypto.createHmac('sha256', KEY).update(`${attemptId}:1.0.0:${text}`, 'utf8').digest('hex');
  await s.as(uid, 'select public.record_lab_score($1, $2, $3, $4, $5)', [attemptId, '1.0.0', text, KEY_ID, sig]);
}
// Moves the deadline to just after this attempt was handed in.
const dueJustAfter = (labAssignmentId, attemptId) =>
  s.owner(
    `update public.lab_assignments set due_at = (select ended_at from public.lab_attempts where id = $2) + interval '1 millisecond'
      where id = $1`,
    [labAssignmentId, attemptId],
  );
const myStatus = async (uid, labAssignmentId) =>
  (await one(uid, 'select status from public.my_lab_assignments where lab_assignment_id = $1', [labAssignmentId])).status;

test('score pending: handed in by the deadline with no stored score is never Missing, never flagged, and out of averages until scored', async () => {
  const { t, c, p1, activityId } = await setup();
  const la = await assignLab(t, activityId, p1.id);
  const pending = await enrollStudent(s, p1.code);
  const absent = await enrollStudent(s, p1.code);
  const id = await handInUnscored(pending, la);

  let by = await byStudent(t, la);
  assert.deepEqual([by[pending].status, by[pending].grade, by[pending].report_attempt_id], ['score_pending', null, id]);
  assert.equal(await myStatus(pending, la), 'score_pending');

  // The deadline passes.
  await dueJustAfter(la, id);
  by = await byStudent(t, la);
  assert.deepEqual(
    [by[pending].status, by[pending].past_due, by[pending].grade, by[pending].late, by[pending].late_pct],
    ['score_pending', true, null, false, null],
  );
  assert.deepEqual([by[absent].status, by[absent].grade], ['missing', 0]);
  assert.equal(await myStatus(pending, la), 'score_pending');
  assert.equal(await myStatus(absent, la), 'missing');
  assert.deepEqual((await missing(t, c.courseId)).map((r) => r.student_id), [absent], 'only the student with nothing is flagged');

  // The teacher opens the report: the score is stored, and it counts.
  await recordScore(t, id, 72);
  by = await byStudent(t, la);
  assert.deepEqual([by[pending].status, by[pending].grade, by[pending].late], ['graded', 72, false]);
  assert.equal(await myStatus(pending, la), 'done');
});

test('score pending: wins over an earlier score until scored; not-graded labs too; a late hand-in with no score is late, score pending', async () => {
  const { t, c, p1, p2, activityId } = await setup();
  const la = await assignLab(t, activityId, p1.id);
  const ungraded = await assignLab(t, activityId, p2.id, { graded: false, dueSeconds: null });
  const both = await enrollStudent(s, p1.code);
  const afterDue = await enrollStudent(s, p1.code);
  const p2Student = await enrollStudent(s, p2.code);

  await handInScored(both, la, 60);
  const unscored = await handInUnscored(both, la);
  let by = await byStudent(t, la);
  assert.deepEqual([by[both].status, by[both].grade, by[both].report_attempt_id], ['score_pending', null, unscored], 'View report opens the one waiting');
  assert.equal(await myStatus(both, la), 'score_pending');

  await dueJustAfter(la, unscored);
  const lateId = await handInUnscored(afterDue, la);
  by = await byStudent(t, la);
  assert.deepEqual([by[both].status, by[both].grade, by[both].late], ['score_pending', null, false]);
  assert.deepEqual(
    [by[afterDue].status, by[afterDue].grade, by[afterDue].late, by[afterDue].late_pct, by[afterDue].report_attempt_id],
    ['late_score_pending', null, false, null, lateId],
    'not Missing, out of averages; View report opens it',
  );
  assert.equal(await myStatus(afterDue, la), 'late_score_pending');
  assert.deepEqual(await missing(t, c.courseId), [], 'nobody flagged as missing');

  // Once scored: Late (grade 0), flagged as late work to review.
  await recordScore(t, lateId, 70);
  by = await byStudent(t, la);
  assert.deepEqual([by[afterDue].status, by[afterDue].grade, by[afterDue].late, by[afterDue].late_pct], ['late', 0, true, 70]);
  assert.equal(await myStatus(afterDue, la), 'late');
  assert.deepEqual((await missing(t, c.courseId)).map((r) => [r.student_id, r.late]), [[afterDue, true]]);

  await recordScore(both, unscored, 80);
  by = await byStudent(t, la);
  assert.deepEqual([by[both].status, by[both].grade], ['graded', 80]);

  const id = await handInUnscored(p2Student, ungraded);
  const [cell] = await cells(t, ungraded);
  assert.deepEqual([cell.status, cell.grade, cell.report_attempt_id], ['score_pending', null, id]);
  assert.equal(await myStatus(p2Student, ungraded), 'score_pending');
  await recordScore(p2Student, id, 90);
  assert.equal((await cells(t, ungraded))[0].status, 'handed_in');
  assert.equal(await myStatus(p2Student, ungraded), 'done');
});

// ---------------------------------------------------------------------------
// Completion (lab MVP item 5) and Late (decision 4): docs/lab-mvp-plan.md

// Graded on completion, opened an hour ago, due in `dueSeconds`.
const assignCompletion = async (t, activityId, classId, dueSeconds = 3600) =>
  (await one(
    t,
    `select public.create_lab_assignment($1, $2, now() - interval '1 hour', now() + make_interval(secs => $3::double precision), true, true) as id`,
    [activityId, classId, dueSeconds],
  )).id;

test('completion: handed in by the deadline is Complete (100), scored or not; only after it is Late (0); nothing is Missing', async () => {
  const { t, c, p1, activityId } = await setup();
  const la = await assignCompletion(t, activityId, p1.id);
  const scored = await enrollStudent(s, p1.code);
  const unscored = await enrollStudent(s, p1.code);
  const lateOne = await enrollStudent(s, p1.code);
  const absent = await enrollStudent(s, p1.code);
  const going = await enrollStudent(s, p1.code);
  await handInScored(scored, la, 40);
  const last = await handInUnscored(unscored, la);
  await start(going, la);

  let by = await byStudent(t, la);
  assert.deepEqual([by[scored].status, by[scored].grade], ['complete', null], 'no grade before the deadline');
  assert.deepEqual([by[unscored].status, by[unscored].grade], ['complete', null], 'never score pending');
  assert.equal(by[going].status, 'in_progress');
  assert.equal(await myStatus(unscored, la), 'done');
  assert.equal((await one(scored, 'select completion from public.my_lab_assignments where lab_assignment_id = $1', [la])).completion, true);
  assert.equal((await one(t, 'select completion from public.lab_gradebook_cells where lab_assignment_id = $1 limit 1', [la])).completion, true);

  await dueJustAfter(la, last);
  await handInScored(lateOne, la, 90);
  by = await byStudent(t, la);
  const row = (id) => [by[id].status, by[id].grade, by[id].late, by[id].late_pct];
  assert.deepEqual(row(scored), ['complete', 100, false, null], "the score doesn't matter");
  assert.deepEqual(row(unscored), ['complete', 100, false, null]);
  assert.deepEqual(row(lateOne), ['late', 0, true, null], 'grade 0 until the teacher extends the deadline');
  assert.deepEqual(row(absent), ['missing', 0, false, null]);
  assert.deepEqual(row(going), ['missing', 0, false, null], 'started but never handed in');
  assert.deepEqual(
    [await myStatus(scored, la), await myStatus(lateOne, la), await myStatus(absent, la), await myStatus(going, la)],
    ['done', 'late', 'missing', 'missing'],
  );

  // Needs attention: late work to review, and missing work.
  const flags = (await missing(t, c.courseId)).map((r) => [r.student_id, r.late]);
  assert.deepEqual(flags.sort(), [[absent, false], [going, false], [lateOne, true]].sort());

  // Mark as helped hides the late flag. Saving a late attempt in progress
  // doesn't bring it back; handing one in does.
  await s.as(t, "select public.dismiss_attention($1, 'missing', null, null, $2)", [lateOne, la]);
  assert.ok(!(await missing(t, c.courseId)).some((r) => r.student_id === lateOne));
  await sleep(20);
  const { attempt_id: going2 } = await start(lateOne, la, 'guided', true);
  const tab = newId();
  await s.as(lateOne, `select public.save_lab_progress($1, 0, $2, '[]'::jsonb, null, null, null)`, [going2, tab]);
  assert.ok(!(await missing(t, c.courseId)).some((r) => r.student_id === lateOne), 'saving in progress: still hidden');
  await s.as(lateOne, `select public.hand_in_lab_attempt($1, 1, $2, '[]'::jsonb, null, null)`, [going2, tab]);
  assert.ok((await missing(t, c.courseId)).some((r) => r.student_id === lateOne && r.late));

  // An extension past the late hand-in makes it on time: Complete.
  await s.as(t, "select public.set_lab_student_deadline($1, $2, now() + interval '1 hour')", [la, lateOne]);
  by = await byStudent(t, la);
  assert.deepEqual([by[lateOne].status, by[lateOne].past_due], ['complete', false]);
});

test('completion: only on a graded lab; locked after the first attempt like Graded; the old calls still work', async () => {
  const { t, p1, p2, activityId } = await setup();
  const col = (id) => one(t, 'select graded, completion from public.lab_assignments where id = $1', [id]);
  await rejects(
    one(t, `select public.create_lab_assignment($1, $2, now() - interval '1 hour', null, false, true)`, [activityId, p1.id]),
    '22023',
  );
  // The five-argument call (the live app's): graded on the score.
  const la = await assignLab(t, activityId, p1.id);
  assert.deepEqual(await col(la), { graded: true, completion: false });
  // Switched to completion before anyone starts; the four-argument update keeps it.
  await s.as(t, `select public.update_lab_assignment($1, now() - interval '1 hour', now() + interval '2 hours', true, true)`, [la]);
  await s.as(t, `select public.update_lab_assignment($1, now() - interval '1 hour', now() + interval '3 hours', true)`, [la]);
  assert.deepEqual(await col(la), { graded: true, completion: true });
  await rejects(s.as(t, `select public.update_lab_assignment($1, now() - interval '1 hour', null, false, true)`, [la]), '22023');
  // Made not graded: not on completion either.
  const la2 = await assignCompletion(t, activityId, p2.id);
  await s.as(t, `select public.update_lab_assignment($1, now() - interval '1 hour', null, false)`, [la2]);
  assert.deepEqual(await col(la2), { graded: false, completion: false });

  // Once a student has started: Score / Completion is locked; dates aren't.
  const student = await enrollStudent(s, p1.code);
  await start(student, la);
  await rejects(s.as(t, `select public.update_lab_assignment($1, now() - interval '1 hour', now() + interval '3 hours', true, false)`, [la]), '23514');
  await s.as(t, `select public.update_lab_assignment($1, now() - interval '1 hour', now() + interval '4 hours', true)`, [la]);
  assert.deepEqual(await col(la), { graded: true, completion: true });
  // The table holds the rule too.
  await rejects(s.owner('update public.lab_assignments set graded = false, due_at = null where id = $1', [la]), '23514');
});
