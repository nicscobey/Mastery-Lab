// Phase 6 (migration 20261212120000_mastery_lab_student_pages.sql): students
// read their class's structure (courses, units, activities, shared skills),
// and their own last 10 answers per assignment and skill.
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
  s = await Session.open('student-pages');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

// A class with P1 and P2, a unit, a skill in it, a skill shared in from the
// teacher's other class, and two practices in the unit: "Assigned" (to P1)
// and "Not assigned" (published, assigned to no period).
async function setup() {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1', 'P2']);
  const other = await createCourse(s, t, 'Physics', ['P9']);
  const [p1, p2] = c.periods;
  const [{ id: unitId }] = await s.as(t, "select public.create_unit($1, 'Unit 1: Moles') as id", [c.courseId]);
  await s.as(t, 'select public.set_current_unit($1, $2)', [c.courseId, unitId]);
  const skill = await createObjective(s, t, 10, 'Mole conversions', c.courseId);
  const shared = await createObjective(s, t, 10, 'Vectors', other.courseId);
  await s.as(t, 'select public.share_skill($1, $2, $3)', [shared.objectiveId, c.courseId, unitId]);
  const review = async (title) => {
    const [{ id }] = await s.as(t, 'select public.create_review($1, $2, $3, null) as id', [c.courseId, unitId, title]);
    await s.as(t, 'select public.set_review_objectives($1, $2::uuid[])', [id, [skill.objectiveId]]);
    await s.as(t, 'select public.publish_review($1)', [id]);
    return id;
  };
  const assigned = await review('Assigned');
  const hidden = await review('Not assigned');
  const assignmentId = await createAssignment(s, t, { reviewId: assigned, classId: p1.id, mode: 'formative', dueInSeconds: null });
  return { t, c, other, p1, p2, unitId, skill, shared, assigned, hidden, assignmentId };
}

const structure = async (uid, courseId) => {
  const count = async (sql) => (await s.as(uid, sql, [courseId]))[0].n;
  return {
    courses: await count('select count(*)::int as n from public.courses where id = $1'),
    units: await count('select count(*)::int as n from public.units where course_id = $1'),
    activities: await count('select count(*)::int as n from public.activities where course_id = $1'),
    shared: await count('select count(*)::int as n from public.course_shared_skills where course_id = $1'),
  };
};
const NONE = { courses: 0, units: 0, activities: 0, shared: 0 };

test('a student reads their own class\'s structure, in any of its periods, and nothing of another class', async () => {
  const { c, other, p1, p2 } = await setup();
  const inP1 = await enrollStudent(s, p1.code);
  const inP2 = await enrollStudent(s, p2.code);
  const full = { courses: 1, units: 1, activities: 2, shared: 1 };
  assert.deepEqual(await structure(inP1, c.courseId), full);
  assert.deepEqual(await structure(inP2, c.courseId), full, 'another period of the same class');
  assert.deepEqual(await structure(inP1, other.courseId), NONE, 'the teacher\'s other class');

  const [course] = await s.as(inP1, 'select name, current_unit_id is not null as has_current from public.courses where id = $1', [c.courseId]);
  assert.deepEqual(course, { name: 'Chem', has_current: true });

  // A class of another teacher.
  const stranger = await setup();
  assert.deepEqual(await structure(inP1, stranger.c.courseId), NONE);
});

test('a removed student loses access; added back, it returns', async () => {
  const { t, c, p1 } = await setup();
  const student = await enrollStudent(s, p1.code);
  await s.as(t, 'select public.remove_student($1, $2)', [p1.id, student]);
  assert.deepEqual(await structure(student, c.courseId), NONE);
  await s.as(t, 'select public.restore_student($1, $2)', [p1.id, student]);
  assert.equal((await structure(student, c.courseId)).courses, 1);
});

test('practice not assigned to the student: its place is visible, its title is not', async () => {
  const { c, p1, p2, assigned, hidden } = await setup();
  const inP1 = await enrollStudent(s, p1.code);
  const inP2 = await enrollStudent(s, p2.code);
  const titles = async (uid) =>
    (await s.as(uid, 'select title from public.reviews where id = any($1::uuid[]) order by title', [[assigned, hidden]])).map((r) => r.title);
  assert.deepEqual(await titles(inP1), ['Assigned']);
  assert.deepEqual(await titles(inP2), [], 'P2 has neither assigned');
  const places = await s.as(inP1, 'select review_id from public.activities where course_id = $1', [c.courseId]);
  assert.equal(places.length, 2);
});

test('teachers\' access is unchanged: their own classes only', async () => {
  const { t, c } = await setup();
  assert.deepEqual(await structure(t, c.courseId), { courses: 1, units: 1, activities: 2, shared: 1 });
  const other = await createTeacher(s, admin);
  assert.deepEqual(await structure(other, c.courseId), NONE);
});

test('my_recent_answers: the latest answer per question, newest 10 first, exactly what the proficiency rule checks', async () => {
  const { p1, skill, assignmentId } = await setup();
  const student = await enrollStudent(s, p1.code);
  const classmate = await enrollStudent(s, p1.code);
  // 13 answers: wrong, wrong, then a pattern, so the window differs from the whole.
  await practice(s, student, assignmentId, 13, (i) => i >= 2 && i % 4 !== 0);
  await practice(s, classmate, assignmentId, 4, true);

  const mine = await s.as(
    student,
    'select objective_id, recency, is_correct from public.my_recent_answers where assignment_id = $1 order by recency',
    [assignmentId],
  );
  assert.deepEqual(mine.map((r) => r.recency), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.ok(mine.every((r) => r.objective_id === skill.objectiveId));

  // The rule's evidence: the latest answer to each question, newest first.
  // 13 answers on 10 questions, so at least 3 were repeats and count once.
  const evidence = await s.owner(
    `select is_correct from (
       select distinct on (question_id) question_id, is_correct, response_seq
       from public.question_responses where assignment_id = $1 and student_id = $2
       order by question_id, response_seq desc) l
     order by response_seq desc limit 10`,
    [assignmentId, student],
  );
  assert.deepEqual(mine.map((r) => r.is_correct), evidence.map((r) => r.is_correct));
  const [{ repeats }] = await s.owner(
    'select count(*)::int - count(distinct question_id)::int as repeats from public.question_responses where assignment_id = $1 and student_id = $2',
    [assignmentId, student],
  );
  assert.ok(repeats >= 3, 'some questions were answered twice');

  // The same 10 (and 5) the stored proficiency counts come from.
  const [om] = await s.owner(
    'select window_correct, recent5_correct from public.objective_mastery where assignment_id = $1 and student_id = $2 and objective_id = $3',
    [assignmentId, student, skill.objectiveId],
  );
  assert.equal(mine.filter((r) => r.is_correct).length, om.window_correct);
  assert.equal(mine.filter((r) => r.recency <= 5 && r.is_correct).length, om.recent5_correct);
});

test('my_recent_answers: only the signed-in student\'s own answers', async () => {
  const { t, p1, assignmentId } = await setup();
  const student = await enrollStudent(s, p1.code);
  const classmate = await enrollStudent(s, p1.code);
  await practice(s, student, assignmentId, 3, true);
  await practice(s, classmate, assignmentId, 5, false);
  const count = async (uid) =>
    (await s.as(uid, 'select count(*)::int as n from public.my_recent_answers where assignment_id = $1', [assignmentId]))[0].n;
  assert.equal(await count(student), 3);
  assert.equal(await count(classmate), 5);
  assert.equal(await count(t), 0, 'the teacher has no answers of their own');
  const other = await createTeacher(s, admin);
  assert.equal(await count(other), 0);
});

// ---------------------------------------------------------------------------
// Teacher-only views. Migration 6 lets students read courses, units,
// activities and course_shared_skills; every view that reads those tables
// (directly or through another view) is checked here: the teacher sees rows,
// the class's own students see none.
// ---------------------------------------------------------------------------

// P1 has graded practice (past due) and practice that isn't graded (open, no
// due date). Ana answered some of the graded one; Ben answered nothing
// (missing, and quiet). Built once and shared by the tests below.
let views;
const teacherViews = () =>
  (views ??= (async () => {
    const t = await createTeacher(s, admin);
    const c = await createCourse(s, t, 'Chem', ['P1']);
    const [p1] = c.periods;
    const { objectiveId } = await createObjective(s, t, 10, 'Moles', c.courseId);
    const graded = await createPublishedReview(s, t, [objectiveId], 'Graded', c.courseId);
    const open = await createPublishedReview(s, t, [objectiveId], 'Open', c.courseId);
    const due = Date.now() + 4000;
    const gradedId = await createAssignment(s, t, { reviewId: graded, classId: p1.id, mode: 'graded', dueInSeconds: 4 });
    await createAssignment(s, t, { reviewId: open, classId: p1.id, mode: 'formative', dueInSeconds: null });
    const ana = await enrollStudent(s, p1.code);
    const ben = await enrollStudent(s, p1.code);
    await practice(s, ana, gradedId, 6, (i) => i % 3 !== 0);
    await sleep(Math.max(0, due - Date.now()) + 400);
    return { t, c, p1, ana, ben };
  })());

const count = async (uid, sql, params = []) => (await s.as(uid, `select count(*)::int as n from (${sql}) x`, params))[0].n;

// Runs `sql` as `uid` with Ben's join and the practice's opening moved 8 days
// back, so Ben counts as inactive. Always rolled back.
async function eightDaysLater(uid, students, periods, sql) {
  await s.begin();
  try {
    for (const tbl of ['class_enrollment_events', 'assignments']) await s.query(`alter table public.${tbl} disable trigger user`);
    await s.query(`update public.class_enrollment_events set occurred_at = occurred_at - interval '8 days' where student_id = any($1::uuid[])`, [students]);
    await s.query(`update public.assignments set opens_at = opens_at - interval '8 days' where class_id = any($1::uuid[])`, [periods]);
    await s.query('set local role authenticated');
    await s.query(`select set_config('request.jwt.claims', $1, true), set_config('request.jwt.claim.sub', $2, true)`, [
      JSON.stringify({ sub: uid, role: 'authenticated' }),
      uid,
    ]);
    return (await s.query(sql))[0].n;
  } finally {
    await s.rollback();
  }
}

for (const view of ['skill_question_stats', 'skill_proficiency_by_period', 'gradebook_cells', 'student_missing_work']) {
  test(`${view}: the teacher sees rows; the class's students see none`, async () => {
    const { t, c, ana, ben } = await teacherViews();
    const sql = `select 1 from public.${view} where course_id = $1`;
    assert.ok((await count(t, sql, [c.courseId])) > 0, 'the teacher has rows to hide');
    assert.equal(await count(ana, `select 1 from public.${view}`), 0, 'a student who answered');
    assert.equal(await count(ben, `select 1 from public.${view}`), 0, 'a student with missing work');
  });
}

test('student_inactive: the teacher sees the quiet student; the class\'s students see none', async () => {
  const { t, p1, ana, ben } = await teacherViews();
  const sql = 'select count(*)::int as n from public.student_inactive';
  assert.equal(await eightDaysLater(t, [ben], [p1.id], sql), 1, 'the teacher has a row to hide');
  assert.equal(await eightDaysLater(ben, [ben], [p1.id], sql), 0, 'the quiet student');
  assert.equal(await eightDaysLater(ana, [ben], [p1.id], sql), 0, 'a classmate');
});

test('student_skill_status: a student reads only their own rows (unchanged by migration 6)', async () => {
  const { t, c, ana, ben } = await teacherViews();
  const sql = 'select student_id from public.student_skill_status where course_id = $1';
  assert.deepEqual((await s.as(t, sql, [c.courseId])).map((r) => r.student_id), [ana]);
  assert.deepEqual((await s.as(ana, sql, [c.courseId])).map((r) => r.student_id), [ana]);
  assert.deepEqual(await s.as(ben, sql, [c.courseId]), [], 'not a classmate\'s');
});
