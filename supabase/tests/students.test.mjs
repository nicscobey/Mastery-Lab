// Phase 4 (migration 20261210120000_mastery_lab_students.sql): extra time,
// moving a student to another period, one period per class (join and
// restore), and the per-student skill status view.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import {
  asClassMaker,
  createAdmin, createAssignment, createCourse, createObjective, createPublishedReview, createTeacher,
  createUser, enrollStudent, practice, startAttempt,
} from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('students');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const DENIED = /not found or not permitted/;
const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const join = async (student, code) => (await one(student, 'select public.join_class($1) as r', [code])).r;
const enrollment = async (classId, studentId) =>
  (await s.owner('select status from public.class_enrollments where class_id = $1 and student_id = $2', [classId, studentId]))[0]
    ?.status ?? null;
const events = (classId, studentId) =>
  s.owner(
    'select event, actor_id from public.class_enrollment_events where class_id = $1 and student_id = $2 order by id',
    [classId, studentId],
  );
const move = (t, student, from, to) => s.as(t, 'select public.move_student_period($1, $2, $3)', [student, from, to]);
const extra = (t, courseId, student, m) => s.as(t, 'select public.set_extra_time($1, $2, $3)', [courseId, student, m]);
const extraOf = async (courseId, student) =>
  (await s.owner('select time_multiplier from public.student_accommodations where course_id = $1 and student_id = $2', [courseId, student]))[0]
    ?.time_multiplier ?? null;

// A class with periods P1 and P2, and a student in P1.
async function setup() {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1', 'P2']);
  const [p1, p2] = c.periods;
  const student = await enrollStudent(s, p1.code);
  return { t, c, p1, p2, student };
}

// ---------------------------------------------------------------------------
// Extra time

test('extra time: 1.25x to 3x in steps of 0.25; None (null or 1) removes it; one row per class', async () => {
  const { t, c, student } = await setup();
  await extra(t, c.courseId, student, 1.5);
  assert.equal(await extraOf(c.courseId, student), '1.50');
  await extra(t, c.courseId, student, 2);
  assert.equal(await extraOf(c.courseId, student), '2.00', 'changed, not a second row');
  for (const ok of [1.25, 3]) {
    await extra(t, c.courseId, student, ok);
    assert.equal(Number(await extraOf(c.courseId, student)), ok);
  }
  await extra(t, c.courseId, student, 1);
  assert.equal(await extraOf(c.courseId, student), null, '1 = None');
  await extra(t, c.courseId, student, 2);
  await extra(t, c.courseId, student, null);
  assert.equal(await extraOf(c.courseId, student), null, 'null = None');
  for (const bad of [0.5, 1.1, 2.6, 3.25, 4]) {
    await assert.rejects(extra(t, c.courseId, student, bad), /from 1\.25x to 3x in steps of 0\.25/, String(bad));
  }
});

test('extra time: only the class\'s teacher, only for a student who is or was in its periods; nobody writes the table directly', async () => {
  const { t, c, p1, student } = await setup();
  const other = await createTeacher(s, admin);
  const stranger = await createUser(s, 'student');
  await assert.rejects(extra(other, c.courseId, student, 2), DENIED, 'another teacher');
  await assert.rejects(extra(t, c.courseId, stranger, 2), DENIED, 'never in this class');
  await assert.rejects(extra(student, c.courseId, student, 2), /permission|not permitted|role/, 'a student');

  // Removed students keep their settings and can still be given them.
  await s.as(t, 'select public.remove_student($1, $2)', [p1.id, student]);
  await extra(t, c.courseId, student, 2);
  assert.equal(await extraOf(c.courseId, student), '2.00');

  assert.equal((await s.as(t, 'select count(*)::int as n from public.student_accommodations'))[0].n, 1, 'the teacher reads it');
  assert.equal((await s.as(other, 'select count(*)::int as n from public.student_accommodations'))[0].n, 0);
  assert.equal((await s.as(student, 'select count(*)::int as n from public.student_accommodations'))[0].n, 0, 'students read none yet');
  await assert.rejects(
    s.as(t, `insert into public.student_accommodations (course_id, student_id, teacher_id, time_multiplier) values ($1, $2, $3, 2)`, [
      c.courseId, student, t,
    ]),
    /permission denied/,
  );
});

test('extra time follows a period change (it belongs to the class)', async () => {
  const { t, c, p1, p2, student } = await setup();
  await extra(t, c.courseId, student, 1.5);
  await move(t, student, p1.id, p2.id);
  assert.equal(await extraOf(c.courseId, student), '1.50');
});

// ---------------------------------------------------------------------------
// Moving a student to another period

test('move: out of the old period (removed, open session ended, work kept) and into the new one', async () => {
  const { t, c, p1, p2, student } = await setup();
  const { objectiveId } = await createObjective(s, t, 10, 'Moles', c.courseId);
  const review = await createPublishedReview(s, t, [objectiveId], 'Moles practice', c.courseId);
  const a1 = await createAssignment(s, t, { reviewId: review, classId: p1.id, mode: 'formative' });
  await practice(s, student, a1, 3, true);
  const open = await startAttempt(s, student, a1);
  const answersBefore = (await s.owner('select count(*)::int as n from public.question_responses where student_id = $1', [student]))[0].n;

  await move(t, student, p1.id, p2.id);

  assert.equal(await enrollment(p1.id, student), 'removed');
  assert.equal(await enrollment(p2.id, student), 'active');
  assert.deepEqual(await events(p1.id, student), [
    { event: 'joined', actor_id: student },
    { event: 'removed', actor_id: t },
  ]);
  assert.deepEqual(await events(p2.id, student), [{ event: 'joined', actor_id: t }], 'the teacher is the recorded actor');
  const [attempt] = await s.owner('select status, ended_reason from public.practice_attempts where id = $1', [open.attempt_id]);
  assert.deepEqual(attempt, { status: 'abandoned', ended_reason: 'student_removed' });
  const answersAfter = (await s.owner('select count(*)::int as n from public.question_responses where student_id = $1', [student]))[0].n;
  assert.equal(answersAfter, answersBefore, 'their answers are kept');
  assert.equal((await s.owner('select count(*)::int as n from public.assignment_progress where student_id = $1', [student]))[0].n, 1, 'progress kept');
});

test('move back: the old enrollment is restored, not joined again', async () => {
  const { t, p1, p2, student } = await setup();
  await move(t, student, p1.id, p2.id);
  await move(t, student, p2.id, p1.id);
  assert.equal(await enrollment(p1.id, student), 'active');
  assert.equal(await enrollment(p2.id, student), 'removed');
  assert.deepEqual((await events(p1.id, student)).map((e) => e.event), ['joined', 'removed', 'restored']);
  assert.deepEqual((await events(p2.id, student)).map((e) => e.event), ['joined', 'removed']);
});

test('move: refused across classes, for others, to the same or an archived period, or when not active in the old one', async () => {
  const { t, c, p1, p2, student } = await setup();
  const other = await createTeacher(s, admin);
  const elsewhere = await createCourse(s, t, 'Physics', ['P5']);
  await assert.rejects(move(t, student, p1.id, elsewhere.periods[0].id), DENIED, 'another class');
  await assert.rejects(move(other, student, p1.id, p2.id), DENIED, 'another teacher');
  await assert.rejects(move(student, student, p1.id, p2.id), /permission|not permitted|role/, 'a student');
  await assert.rejects(move(t, student, p1.id, p1.id), DENIED, 'the same period');

  const [{ id: p3 }] = await asClassMaker(s, t, "select public.create_class('Chem', 'P3', '2026-27') as id");
  assert.equal((await s.owner('select course_id from public.classes where id = $1', [p3]))[0].course_id, c.courseId);
  await s.as(t, 'select public.archive_class($1)', [p3]);
  await assert.rejects(move(t, student, p1.id, p3), /the new period is archived/);

  await s.as(t, 'select public.remove_student($1, $2)', [p1.id, student]);
  await assert.rejects(move(t, student, p1.id, p2.id), /not actively enrolled/);
  const nobody = await createUser(s, 'student');
  await assert.rejects(move(t, nobody, p1.id, p2.id), DENIED, 'never in the old period');
});

test('move: refused when already active in the new period (a double enrollment from before migration 4)', async () => {
  const { t, p1, p2, student } = await setup();
  // Joining two periods of one class was possible before this migration.
  await s.begin();
  try {
    await s.query('insert into public.class_enrollments (class_id, student_id) values ($1, $2)', [p2.id, student]);
    await s.query("insert into public.class_enrollment_events (class_id, student_id, event, actor_id) values ($1, $2, 'joined', $2)", [
      p2.id, student,
    ]);
    await s.commit();
  } catch (e) {
    await s.rollback();
    throw e;
  }
  await assert.rejects(move(t, student, p1.id, p2.id), /already in that period/);
});

test('a teacher-recorded "joined" is accepted only with move_student_period\'s marker for that exact period and student', async () => {
  const { t, p2, student } = await setup();
  const other = await createUser(s, 'student');
  const tryJoined = async (marker) => {
    await s.begin();
    try {
      await s.query('insert into public.class_enrollments (class_id, student_id) values ($1, $2)', [p2.id, student]);
      if (marker !== undefined) await s.query("select set_config('mastery_lab.moving_in', $1, true)", [marker]);
      await s.query("insert into public.class_enrollment_events (class_id, student_id, event, actor_id) values ($1, $2, 'joined', $3)", [
        p2.id, student, t,
      ]);
      await s.query('set constraints all immediate');
    } finally {
      await s.rollback();
    }
  };
  await assert.rejects(tryJoined(undefined), /invalid actor for enrollment event joined/, 'no marker');
  await assert.rejects(tryJoined(''), /invalid actor/, 'cleared marker');
  await assert.rejects(tryJoined(`${p2.id}:${other}`), /invalid actor/, 'another student');
  await assert.rejects(tryJoined(`${student}:${p2.id}`), /invalid actor/, 'wrong shape');
  await tryJoined(`${p2.id}:${student}`); // accepted (rolled back)
});

test('only move_student_period sets the moving_in marker; only the trigger reads it', async () => {
  const rows = await s.owner(`select n.nspname || '.' || p.proname as fn,
      p.prosrc ~ 'set_config\\(\\s*''mastery_lab\\.moving_in''' as sets
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where p.prosrc like '%mastery_lab.moving_in%' order by 1`);
  assert.deepEqual(rows, [
    { fn: 'private.tg_enrollment_events_before_insert', sets: false },
    { fn: 'public.move_student_period', sets: true },
  ]);
});

test('move: the marker is cleared before the call returns', async () => {
  const { t, p1, p2, student } = await setup();
  await s.begin(t);
  try {
    await s.query('select public.move_student_period($1, $2, $3)', [student, p1.id, p2.id]);
    const [{ v }] = await s.query("select coalesce(current_setting('mastery_lab.moving_in', true), '') as v");
    assert.equal(v, '');
  } finally {
    await s.rollback();
  }
});

// ---------------------------------------------------------------------------
// One period per class: joining and restoring

test('join: a student in one period of a class is refused another, with their period\'s name; not counted as a wrong code', async () => {
  const { c, p1, p2, student } = await setup();
  assert.deepEqual(await join(student, p2.code), { status: 'already_in_class', period: 'P1' });
  assert.equal(await enrollment(p2.id, student), null);
  const [{ failures }] = await s.owner(
    "select count(*) filter (where not succeeded)::int as failures from public.enrollment_code_attempts where user_id = $1 and kind = 'class_join'",
    [student],
  );
  assert.equal(failures, 0);
  assert.equal((await join(student, p1.code)).status, 'joined', 'their own period again is fine');

  // Another class is fine.
  const other = await createCourse(s, (await s.owner('select teacher_id from public.courses where id = $1', [c.courseId]))[0].teacher_id, 'Physics', ['P5']);
  assert.equal((await join(student, other.periods[0].code)).status, 'joined');
});

test('join: the period name falls back to the class name when it has no label', async () => {
  const t = await createTeacher(s, admin);
  const [{ id: unlabeled }] = await asClassMaker(s, t, "select public.create_class('Biology', null, '2026-27') as id");
  const [{ id: labeled }] = await asClassMaker(s, t, "select public.create_class('Biology', 'Period 4', '2026-27') as id");
  const code = async (id) => (await s.owner('select code from public.class_join_codes where class_id = $1', [id]))[0].code;
  const student = await enrollStudent(s, await code(unlabeled));
  assert.deepEqual(await join(student, await code(labeled)), { status: 'already_in_class', period: 'Biology' });
});

test('join: after being removed from one period, a student can join another period of the class', async () => {
  const { t, p1, p2, student } = await setup();
  await s.as(t, 'select public.remove_student($1, $2)', [p1.id, student]);
  assert.equal((await join(student, p2.code)).status, 'joined');
  assert.equal((await join(student, p1.code)).status, 'invalid', 'removed: the teacher restores them');
});

test('restore: refused while the student is active in another period of the class; fine once they are not', async () => {
  const { t, p1, p2, student } = await setup();
  await s.as(t, 'select public.remove_student($1, $2)', [p1.id, student]);
  await join(student, p2.code);
  await assert.rejects(
    s.as(t, 'select public.restore_student($1, $2)', [p1.id, student]),
    /already in another period of this class/,
  );
  await s.as(t, 'select public.remove_student($1, $2)', [p2.id, student]);
  await s.as(t, 'select public.restore_student($1, $2)', [p1.id, student]);
  assert.equal(await enrollment(p1.id, student), 'active');
});

// ---------------------------------------------------------------------------
// Skill status per student

test('student_skill_status: proficient, developing, no row for not started; last 10 across the class; follows a move', async () => {
  const { t, c, p1, p2, student } = await setup();
  const { objectiveId: a } = await createObjective(s, t, 10, 'Molar mass', c.courseId);
  const { objectiveId: b } = await createObjective(s, t, 10, 'Mole ratios', c.courseId);
  const { objectiveId: none } = await createObjective(s, t, 10, 'Limiting reactant', c.courseId);
  const ra = await createPublishedReview(s, t, [a], 'A', c.courseId);
  const rb = await createPublishedReview(s, t, [b], 'B', c.courseId);
  const rn = await createPublishedReview(s, t, [none], 'N', c.courseId);
  const aa = await createAssignment(s, t, { reviewId: ra, classId: p1.id, mode: 'formative' });
  const ab = await createAssignment(s, t, { reviewId: rb, classId: p1.id, mode: 'formative' });
  await createAssignment(s, t, { reviewId: rn, classId: p1.id, mode: 'formative' });

  await practice(s, student, aa, 12, (i) => i >= 2); // 2 wrong, then 10 right
  await practice(s, student, ab, 3, false);

  const status = async (viewer) =>
    s.as(
      viewer,
      `select objective_id, status, answers, last10_answers, last10_correct, last_answered_at is not null as dated
         from public.student_skill_status where course_id = $1 and student_id = $2 order by status desc`,
      [c.courseId, student],
    );
  assert.deepEqual(await status(t), [
    { objective_id: a, status: 'proficient', answers: 12, last10_answers: 10, last10_correct: 10, dated: true },
    { objective_id: b, status: 'developing', answers: 3, last10_answers: 3, last10_correct: 0, dated: true },
  ]);

  // It belongs to the class, so it's the same after a period change.
  await move(t, student, p1.id, p2.id);
  assert.equal((await status(t)).length, 2);

  const other = await createTeacher(s, admin);
  assert.deepEqual(await status(other), [], 'another teacher sees nothing');
  assert.equal((await status(student)).length, 2, 'the student can see their own (RLS on answers)');
});
