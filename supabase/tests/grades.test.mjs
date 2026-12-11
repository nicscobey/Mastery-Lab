// Phase 5 (migration 20261211120000_mastery_lab_grades.sql): the gradebook
// view behind the Grades tab, and the two new needs-attention reasons,
// missing and inactive, with their own dismissals.
//
// Graded practice uses a real deadline a few seconds away (answers before it,
// then a wait). The 7-day inactivity rule is tested by moving a student's
// timestamps back inside one transaction that is always rolled back.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session, sleep } from './lib/db.mjs';
import {
  createAdmin, createAssignment, createCourse, createObjective, createPublishedReview, createTeacher,
  createUser, enrollStudent, practice,
} from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('grades');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const DUE_SECONDS = 4;
const DENIED = /not found or not permitted/;

// A class with periods P1 and P2 and one practice of `objectives` skills
// (10 questions each), assigned to P1 as `mode`.
async function setup({ objectives = 1, mode = 'graded', dueInSeconds = DUE_SECONDS, year } = {}) {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1', 'P2'], year);
  const [p1, p2] = c.periods;
  const objectiveIds = [];
  for (let i = 0; i < objectives; i += 1) {
    objectiveIds.push((await createObjective(s, t, 10, `Skill ${i + 1}`, c.courseId)).objectiveId);
  }
  const reviewId = await createPublishedReview(s, t, objectiveIds, 'Moles practice', c.courseId);
  const dueAt = Date.now() + dueInSeconds * 1000;
  const assignmentId = await createAssignment(s, t, { reviewId, classId: p1.id, mode, dueInSeconds });
  return { t, c, p1, p2, reviewId, assignmentId, dueAt };
}
const untilPast = async (ms) => sleep(Math.max(0, ms - Date.now()) + 400);

const cells = (uid, assignmentId) =>
  s.as(
    uid,
    `select student_id, class_id, status, grade_pct::float as grade, late, late_pct::float as late_pct,
            skills_total, skills_proficient, past_due, enrollment_status
       from public.gradebook_cells where assignment_id = $1`,
    [assignmentId],
  );
const cellOf = async (uid, assignmentId, student) =>
  (await cells(uid, assignmentId)).filter((r) => r.student_id === student);
const missing = (uid, assignmentId) =>
  s.as(uid, 'select student_id from public.student_missing_work where assignment_id = $1', [assignmentId]).then(
    (rows) => rows.map((r) => r.student_id).sort(),
  );
const dismissMissing = (t, student, assignmentId) =>
  s.as(t, "select public.dismiss_attention($1, 'missing', $2, null)", [student, assignmentId]);
const dismissInactive = (t, student, classId) =>
  s.as(t, "select public.dismiss_attention($1, 'inactive', null, $2)", [student, classId]);

// ---------------------------------------------------------------------------
// Gradebook cells

test('gradebook: before the deadline, cells are not started, in progress or proficient, with skills counts', async () => {
  const { t, p1, assignmentId } = await setup({ objectives: 2, dueInSeconds: 3600 });
  const none = await enrollStudent(s, p1.code);
  const some = await enrollStudent(s, p1.code);
  const all = await enrollStudent(s, p1.code);
  await practice(s, some, assignmentId, 3, false);
  // Cards aren't dealt evenly between skills: answer right until both are proficient.
  for (let i = 0; i < 6; i += 1) {
    await practice(s, all, assignmentId, 10, true);
    const [{ pct }] = await s.owner('select current_pct::float as pct from public.assignment_progress where assignment_id = $1 and student_id = $2', [assignmentId, all]);
    if (pct === 100) break;
  }

  const by = Object.fromEntries((await cells(t, assignmentId)).map((r) => [r.student_id, r]));
  assert.equal(by[none].status, 'not_started');
  assert.equal(by[some].status, 'in_progress');
  assert.equal(by[all].status, 'proficient');
  assert.deepEqual([by[all].skills_proficient, by[all].skills_total], [2, 2]);
  assert.deepEqual([by[some].skills_proficient, by[some].skills_total], [0, 2]);
  for (const r of Object.values(by)) {
    assert.equal(r.past_due, false);
    assert.equal(r.grade, null, 'no grade before the deadline');
    assert.equal(r.late, false);
  }
});

test('gradebook: after the deadline, graded, missing and late; an adjusted grade wins; averages use only past-due cells with Missing as 0', async () => {
  const { t, p1, assignmentId, dueAt } = await setup();
  const full = await enrollStudent(s, p1.code); // proficient before the deadline
  const zero = await enrollStudent(s, p1.code); // started before, then late to 100%
  const absent = await enrollStudent(s, p1.code); // nothing before: missing
  const lateOnly = await enrollStudent(s, p1.code); // nothing before, all after: late (grade 0)
  await practice(s, full, assignmentId, 10, true);
  await practice(s, zero, assignmentId, 2, false);
  await untilPast(dueAt);
  await practice(s, zero, assignmentId, 10, true);
  await practice(s, lateOnly, assignmentId, 10, true);

  const by = Object.fromEntries((await cells(t, assignmentId)).map((r) => [r.student_id, r]));
  assert.deepEqual(
    [by[full].status, by[full].grade, by[full].late],
    ['graded', 100, false],
  );
  assert.deepEqual(
    [by[zero].status, by[zero].grade, by[zero].late, by[zero].late_pct],
    ['graded', 0, true, 100],
    'late work raised the share but not the grade',
  );
  assert.deepEqual([by[absent].status, by[absent].grade, by[absent].late], ['missing', 0, false]);
  assert.deepEqual([by[lateOnly].status, by[lateOnly].grade, by[lateOnly].late, by[lateOnly].late_pct], ['late', 0, true, 100]);

  // The average the Grades tab shows: past-due cells only, Missing as 0.
  const [{ avg }] = await s.as(
    t,
    'select avg(grade_pct)::float as avg from public.gradebook_cells where assignment_id = $1 and past_due',
    [assignmentId],
  );
  assert.equal(avg, 25, '(100 + 0 + 0 + 0) / 4');

  // Finalized, then adjusted: the adjusted grade wins, and a missing student
  // with an adjusted grade isn't missing any more.
  await s.as(t, 'select public.finalize_assignment($1)', [assignmentId]);
  assert.equal((await cellOf(t, assignmentId, full))[0].grade, 100, 'finalized grade');
  await s.as(t, "select public.override_grade($1, $2, 85, 'Accepted late work', null)", [assignmentId, zero]);
  await s.as(t, "select public.override_grade($1, $2, 50, 'Excused', null)", [assignmentId, absent]);
  const zeroAfter = (await cellOf(t, assignmentId, zero))[0];
  assert.deepEqual([zeroAfter.status, zeroAfter.grade], ['graded', 85]);
  const absentAfter = (await cellOf(t, assignmentId, absent))[0];
  assert.deepEqual([absentAfter.status, absentAfter.grade], ['graded', 50]);
  assert.deepEqual(await missing(t, assignmentId), [lateOnly], 'needs attention: only the one without an adjusted grade');
  const [flag] = await s.as(t, 'select late from public.student_missing_work where assignment_id = $1', [assignmentId]);
  assert.equal(flag.late, true, 'as late work to review, not missing');
});

test('gradebook: work not yet due has no grade (left out of averages), even if started; formative practice never has one', async () => {
  const graded = await setup({ dueInSeconds: 3600 });
  const student = await enrollStudent(s, graded.p1.code);
  await practice(s, student, graded.assignmentId, 10, true);
  const [cell] = await cellOf(graded.t, graded.assignmentId, student);
  assert.deepEqual([cell.status, cell.past_due, cell.grade], ['proficient', false, null]);

  const formative = await setup({ mode: 'formative', dueInSeconds: null });
  const other = await enrollStudent(s, formative.p1.code);
  const [f] = await cellOf(formative.t, formative.assignmentId, other);
  assert.deepEqual([f.status, f.past_due, f.grade], ['not_started', false, null]);
});

test('gradebook: an extension moves the student\'s own deadline', async () => {
  const { t, p1, assignmentId, dueAt } = await setup();
  const extended = await enrollStudent(s, p1.code);
  const other = await enrollStudent(s, p1.code);
  await s.as(t, "select public.extend_student_deadline($1, $2, now() + interval '1 day', 'Illness')", [assignmentId, extended]);
  await untilPast(dueAt);
  const by = Object.fromEntries((await cells(t, assignmentId)).map((r) => [r.student_id, r]));
  assert.deepEqual([by[other].status, by[other].past_due], ['missing', true]);
  assert.deepEqual([by[extended].status, by[extended].past_due, by[extended].grade], ['not_started', false, null]);
});

test('gradebook: a student who joined after the deadline has no row; a moved student keeps their old period\'s row', async () => {
  const { t, p1, p2, assignmentId, dueAt } = await setup();
  const mover = await enrollStudent(s, p1.code);
  await practice(s, mover, assignmentId, 10, true);
  await untilPast(dueAt);
  const late = await enrollStudent(s, p1.code);
  assert.deepEqual(await cellOf(t, assignmentId, late), [], 'joined after the deadline');

  await s.as(t, 'select public.move_student_period($1, $2, $3)', [mover, p1.id, p2.id]);
  const rows = await cellOf(t, assignmentId, mover);
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].class_id, rows[0].status, rows[0].grade, rows[0].enrollment_status], [p1.id, 'graded', 100, 'removed']);
  assert.deepEqual(await missing(t, assignmentId), [], 'moved students are not flagged in the old period');
});

test('gradebook: only the current school year; only the class\'s teacher; students see nothing', async () => {
  const past = await setup({ dueInSeconds: 3600, year: '2024-25' });
  await enrollStudent(s, past.p1.code);
  assert.deepEqual(await cells(past.t, past.assignmentId), [], 'a past-year class has no rows');

  const { t, p1, assignmentId } = await setup({ dueInSeconds: 3600 });
  const student = await enrollStudent(s, p1.code);
  assert.equal((await cells(t, assignmentId)).length, 1);
  const other = await createTeacher(s, admin);
  assert.deepEqual(await cells(other, assignmentId), [], 'another teacher');
  assert.deepEqual(await cells(student, assignmentId), [], 'the student');
});

// ---------------------------------------------------------------------------
// Missing

test('missing: appears after the deadline; Mark as helped hides it; an extension past the dismissal brings it back', async () => {
  const { t, p1, assignmentId, dueAt } = await setup();
  const student = await enrollStudent(s, p1.code);
  const done = await enrollStudent(s, p1.code);
  await practice(s, done, assignmentId, 1, true);
  assert.deepEqual(await missing(t, assignmentId), [], 'not before the deadline');
  await untilPast(dueAt);
  assert.deepEqual(await missing(t, assignmentId), [student], 'only the one who answered nothing');

  await dismissMissing(t, student, assignmentId);
  assert.deepEqual(await missing(t, assignmentId), []);

  // A new deadline after the dismissal: not missing until it passes, then back.
  const newDue = Date.now() + 3000;
  await s.as(t, "select public.extend_student_deadline($1, $2, now() + interval '3 seconds', 'Extra time')", [assignmentId, student]);
  assert.deepEqual(await missing(t, assignmentId), [], 'not due yet');
  await untilPast(newDue);
  assert.deepEqual(await missing(t, assignmentId), [student], 'missing again after the new deadline');
});

test('missing: gone when the practice or period is archived, or the student is removed', async () => {
  const a = await setup();
  const one = await enrollStudent(s, a.p1.code);
  const b = await setup();
  const two = await enrollStudent(s, b.p1.code);
  const c = await setup();
  const three = await enrollStudent(s, c.p1.code);
  await untilPast(Math.max(a.dueAt, b.dueAt, c.dueAt));
  assert.deepEqual(await missing(a.t, a.assignmentId), [one]);
  await s.as(a.t, 'select public.archive_assignment($1)', [a.assignmentId]);
  assert.deepEqual(await missing(a.t, a.assignmentId), [], 'practice archived');
  assert.deepEqual(await missing(b.t, b.assignmentId), [two]);
  await s.as(b.t, 'select public.archive_class($1)', [b.p1.id]);
  assert.deepEqual(await missing(b.t, b.assignmentId), [], 'period archived');
  assert.deepEqual(await missing(c.t, c.assignmentId), [three]);
  await s.as(c.t, 'select public.remove_student($1, $2)', [c.p1.id, three]);
  assert.deepEqual(await missing(c.t, c.assignmentId), [], 'student removed');
});

test('dismiss_attention: the teacher\'s own practice or period and student only; kind must match its target', async () => {
  const { t, p1, p2, assignmentId } = await setup({ dueInSeconds: 3600 });
  const student = await enrollStudent(s, p1.code);
  const stranger = await createUser(s, 'student');
  const other = await createTeacher(s, admin);
  await assert.rejects(dismissMissing(other, student, assignmentId), DENIED, 'another teacher');
  await assert.rejects(dismissInactive(other, student, p1.id), DENIED, 'another teacher, inactive');
  await assert.rejects(dismissMissing(t, stranger, assignmentId), DENIED, 'never in the period');
  await assert.rejects(dismissInactive(t, student, p2.id), DENIED, 'not in that period');
  await assert.rejects(s.as(student, "select public.dismiss_attention($1, 'missing', $2, null)", [student, assignmentId]), /permission|not permitted|role/);
  const BAD = /dismiss missing with a practice, a lab or an assessment, or inactive with a period/;
  await assert.rejects(s.as(t, "select public.dismiss_attention($1, 'missing', null, $2)", [student, p1.id]), BAD);
  await assert.rejects(s.as(t, "select public.dismiss_attention($1, 'inactive', $2, null)", [student, assignmentId]), BAD);
  await assert.rejects(s.as(t, "select public.dismiss_attention($1, 'struggling', $2, null)", [student, assignmentId]), BAD);
  await assert.rejects(s.as(t, "select public.dismiss_attention($1, 'missing', $2, $3)", [student, assignmentId, p1.id]), BAD);

  await dismissMissing(t, student, assignmentId);
  await dismissInactive(t, student, p1.id);
  // Readable only by the teacher who wrote them; nobody writes or deletes rows directly.
  const mine = await s.as(t, 'select kind from public.attention_dismissals where student_id = $1 order by kind', [student]);
  assert.deepEqual(mine.map((r) => r.kind), ['inactive', 'missing']);
  assert.deepEqual(await s.as(other, 'select 1 from public.attention_dismissals where student_id = $1', [student]), []);
  assert.deepEqual(await s.as(student, 'select 1 from public.attention_dismissals where student_id = $1', [student]), []);
  await assert.rejects(
    s.as(t, "insert into public.attention_dismissals (teacher_id, student_id, kind, class_id) values ($1, $2, 'inactive', $3)", [t, student, p1.id]),
    /permission denied/,
  );
  await assert.rejects(s.owner('delete from public.attention_dismissals where student_id = $1', [student]), /append-only|append only|not allowed|cannot/i);
});

test('dismissing missing or inactive leaves struggling flags alone', async () => {
  const { t, p1, assignmentId, dueAt } = await setup();
  const student = await enrollStudent(s, p1.code);
  await untilPast(dueAt);
  await practice(s, student, assignmentId, 20, (i) => i < 5); // 5 of 20 after the deadline
  const struggling = () =>
    s.as(t, 'select student_id from public.student_struggling where assignment_id = $1', [assignmentId]);
  assert.deepEqual(await missing(t, assignmentId), [student]);
  assert.equal((await struggling()).length, 1);
  const [{ n: before }] = await s.owner('select count(*)::int as n from public.watch_dismissals where student_id = $1', [student]);

  await dismissMissing(t, student, assignmentId);
  await dismissInactive(t, student, p1.id);
  assert.deepEqual(await missing(t, assignmentId), []);
  assert.equal((await struggling()).length, 1, 'still struggling');
  const [{ n: afterCount }] = await s.owner('select count(*)::int as n from public.watch_dismissals where student_id = $1', [student]);
  assert.equal(afterCount, before, 'watch_dismissals untouched');
});

// ---------------------------------------------------------------------------
// Inactive

// Runs `sql` as `uid` with time moved `days` back for the given students
// (answers, period joins, dismissals) and periods (practice opening times),
// as if that many days had passed. Always rolled back.
async function aged(uid, days, { students = [], periods = [] }, sql, params = []) {
  const tables = ['question_responses', 'mastery_snapshots', 'class_enrollment_events', 'assignments', 'attention_dismissals'];
  const back = `${days} days`;
  await s.begin();
  try {
    for (const tbl of tables) await s.query(`alter table public.${tbl} disable trigger user`);
    // One statement, so the foreign keys that include answered_at see both sides moved.
    await s.query(
      `with r as (update public.question_responses set answered_at = answered_at - $1::interval
                   where student_id = any($2::uuid[]) returning 1),
            m as (update public.mastery_snapshots set answered_at = answered_at - $1::interval
                   where student_id = any($2::uuid[]) returning 1)
       select (select count(*) from r) + (select count(*) from m)`,
      [back, students],
    );
    await s.query('update public.class_enrollment_events set occurred_at = occurred_at - $1::interval where student_id = any($2::uuid[])', [back, students]);
    await s.query('update public.attention_dismissals set dismissed_at = dismissed_at - $1::interval where student_id = any($2::uuid[])', [back, students]);
    await s.query('update public.assignments set opens_at = opens_at - $1::interval where class_id = any($2::uuid[])', [back, periods]);
    await s.query('set local role authenticated');
    await s.query(`select set_config('request.jwt.claims', $1, true), set_config('request.jwt.claim.sub', $2, true)`, [
      JSON.stringify({ sub: uid, role: 'authenticated' }),
      uid,
    ]);
    return await s.query(sql, params);
  } finally {
    await s.rollback();
  }
}
const inactiveAfter = async (uid, days, who, classId) =>
  (await aged(uid, days, who, 'select student_id from public.student_inactive where class_id = $1', [classId]))
    .map((r) => r.student_id)
    .sort();

test('inactive: after 7 quiet days with practice open; not before, and a new student gets a full week', async () => {
  const { t, p1, assignmentId } = await setup({ mode: 'formative', dueInSeconds: null });
  const quiet = await enrollStudent(s, p1.code);
  const answered = await enrollStudent(s, p1.code);
  await practice(s, answered, assignmentId, 2, true);
  const who = { students: [quiet, answered], periods: [p1.id] };

  assert.deepEqual(await inactiveAfter(t, 0, who, p1.id), [], 'today');
  assert.deepEqual(await inactiveAfter(t, 6, who, p1.id), [], 'six days');
  assert.deepEqual(await inactiveAfter(t, 8, who, p1.id), [quiet, answered].sort(), 'eight days');

  // A student who joins today, in a period whose practice opened 8 days ago.
  const newcomer = await enrollStudent(s, p1.code);
  assert.deepEqual(await inactiveAfter(t, 8, who, p1.id), [quiet, answered].sort(), 'the newcomer gets a full week');
  assert.ok(!(await inactiveAfter(t, 8, { ...who, students: [...who.students] }, p1.id)).includes(newcomer));
});

test('inactive: not without open practice (archived, or graded and past due)', async () => {
  const a = await setup({ mode: 'formative', dueInSeconds: null });
  const one = await enrollStudent(s, a.p1.code);
  await s.as(a.t, 'select public.archive_assignment($1)', [a.assignmentId]);
  assert.deepEqual(await inactiveAfter(a.t, 8, { students: [one], periods: [a.p1.id] }, a.p1.id), [], 'archived');

  const b = await setup();
  const two = await enrollStudent(s, b.p1.code);
  await untilPast(b.dueAt);
  assert.deepEqual(await inactiveAfter(b.t, 8, { students: [two], periods: [b.p1.id] }, b.p1.id), [], 'past due');

  const c = await setup({ mode: 'formative', dueInSeconds: null });
  const three = await enrollStudent(s, c.p2.code);
  assert.deepEqual(
    await inactiveAfter(c.t, 8, { students: [three], periods: [c.p1.id, c.p2.id] }, c.p2.id),
    [],
    'no practice in their period',
  );
});

test('inactive: clears on a new answer; after Mark as helped it returns only after new answers and 7 more quiet days', async () => {
  const { t, p1, assignmentId } = await setup({ mode: 'formative', dueInSeconds: null });
  const student = await enrollStudent(s, p1.code);
  const who = { students: [student], periods: [p1.id] };
  assert.deepEqual(await inactiveAfter(t, 8, who, p1.id), [student]);

  // Mark as helped (today): hidden however long they stay quiet.
  await dismissInactive(t, student, p1.id);
  assert.deepEqual(await inactiveAfter(t, 8, who, p1.id), []);
  assert.deepEqual(await inactiveAfter(t, 30, who, p1.id), []);

  // They answer: not inactive now; 8 quiet days after that answer, it's back.
  await practice(s, student, assignmentId, 1, true);
  assert.deepEqual(await inactiveAfter(t, 0, who, p1.id), [], 'just answered');
  assert.deepEqual(await inactiveAfter(t, 8, who, p1.id), [student], 'quiet again for 8 days');
});

test('inactive: answers in another period of the same class count; another teacher and students see nothing', async () => {
  const { t, p1, p2, reviewId, assignmentId } = await setup({ mode: 'formative', dueInSeconds: null });
  const student = await enrollStudent(s, p1.code);
  await practice(s, student, assignmentId, 1, true);
  await s.as(t, 'select public.move_student_period($1, $2, $3)', [student, p1.id, p2.id]);
  await createAssignment(s, t, { reviewId, classId: p2.id, mode: 'formative', dueInSeconds: null });
  const who = { students: [student], periods: [p1.id, p2.id] };
  assert.deepEqual(await inactiveAfter(t, 0, who, p2.id), [], 'answered in P1 today');
  assert.deepEqual(await inactiveAfter(t, 8, who, p2.id), [student]);
  assert.deepEqual(await inactiveAfter(t, 8, who, p1.id), [], 'not flagged in the period they left');

  const other = await createTeacher(s, admin);
  assert.deepEqual(await inactiveAfter(other, 8, who, p2.id), []);
  assert.deepEqual(await inactiveAfter(student, 8, who, p2.id), []);
  assert.deepEqual(await s.as(student, 'select 1 from public.student_missing_work'), []);
  assert.deepEqual(await s.as(other, 'select 1 from public.student_missing_work where class_id = $1', [p1.id]), []);
});
