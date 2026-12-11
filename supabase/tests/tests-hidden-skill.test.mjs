// Migration 8a, plan check B: a test's hidden skill ("Only on this test")
// never shows up, or counts, as a skill, and every RPC that could use it as
// a skill refuses it (docs/redesign-phase-8-plan.md).
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import {
  createAdmin, createAssignment, createCourse, createObjective, createPublishedReview, createTeacher, enrollStudent,
  practice,
} from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('tests-hidden-skill');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
// Refused: the hidden skill isn't available (22023), isn't the caller's to use
// (42501), or doesn't count as a usable skill (23514).
const refused = (promise) => assert.rejects(promise, (e) => ['22023', '42501', '23514'].includes(e.code), 'expected a refusal');

const CHOICES = ['Right', 'Wrong 1', 'Wrong 2', 'Wrong 3'];
const newTestQuestion = async (t, testId, objectiveId, prompt) =>
  (await one(t, 'select public.create_test_question($1, $2, $3, $4, 1, null, 1) as id', [testId, objectiveId, prompt, CHOICES])).id;

// A class with one period and a student, a real skill with 12 questions in a
// live practice, and a test with two "Only on this test" questions.
async function setup() {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1']);
  const p1 = c.periods[0];
  const student = await enrollStudent(s, p1.code);
  const skill = await createObjective(s, t, 12, 'Moles', c.courseId);
  const reviewId = await createPublishedReview(s, t, [skill.objectiveId], 'Moles practice', c.courseId);
  const assignmentId = await createAssignment(s, t, { reviewId, classId: p1.id });
  const before = await one(null, 'select private.skill_count($1, null, null) as n', [c.courseId]);
  const { id: testId } = await one(t, "select public.create_test($1, null, 'Unit 3 quiz', 'quiz') as id", [c.courseId]);
  const { hidden } = await one(null, 'select test_only_objective_id as hidden from public.assessments where id = $1', [testId]);
  const hq1 = await newTestQuestion(t, testId, null, 'Only here 1');
  const hq2 = await newTestQuestion(t, testId, null, 'Only here 2');
  return { t, c, p1, student, skill, reviewId, assignmentId, testId, hidden, hiddenQuestions: [hq1, hq2], skillCountBefore: before.n };
}

test('create_test makes one hidden skill, and "Only on this test" questions go into it', async () => {
  const { t, testId, hidden, hiddenQuestions } = await setup();
  const [lo] = await s.owner('select kind, title, unit_id, archived_at from public.learning_objectives where id = $1', [hidden]);
  assert.deepEqual(lo, { kind: 'test_only', title: 'Only on this assessment', unit_id: null, archived_at: null });
  const qs = await s.owner('select objective_id, status from public.questions where id = any($1::uuid[])', [hiddenQuestions]);
  assert.ok(qs.every((q) => q.objective_id === hidden && q.status === 'active'));
  // The teacher still reads the questions (the builder), but not the skill.
  const mine = await s.as(t, 'select id from public.questions where id = any($1::uuid[])', [hiddenQuestions]);
  assert.equal(mine.length, 2);
  // Not held: hidden-skill questions are never in practice at all.
  const holds = await s.owner('select * from public.assessment_question_holds where assessment_id = $1', [testId]);
  assert.deepEqual(holds, []);
});

test('reads: the hidden skill is in no skill list, for the teacher or the student', async () => {
  const { t, c, student, hidden, assignmentId, skill } = await setup();
  await practice(s, student, assignmentId, 3);
  for (const uid of [t, student]) {
    assert.deepEqual(await s.as(uid, 'select id from public.learning_objectives where id = $1', [hidden]), []);
    const skills = await s.as(uid, 'select id from public.learning_objectives where course_id = $1', [c.courseId]);
    assert.deepEqual(skills.map((r) => r.id), [skill.objectiveId], 'Units tab, skill pickers, My skills');
    for (const view of ['student_skill_status', 'skill_proficiency_by_period', 'skill_question_stats']) {
      const rows = await s.as(uid, `select objective_id from public.${view} where course_id = $1`, [c.courseId]);
      assert.ok(!rows.some((r) => r.objective_id === hidden), `${view} as ${uid === t ? 'teacher' : 'student'}`);
    }
    for (const view of ['student_objective_progress', 'student_objective_fluency']) {
      const rows = await s.as(uid, `select objective_id from public.${view} where assignment_id = $1`, [assignmentId]);
      assert.ok(!rows.some((r) => r.objective_id === hidden), view);
    }
  }
  // "N of M": the practice still counts one skill.
  const [summary] = await s.as(t, 'select objective_count::int from public.assignment_summary where assignment_id = $1', [assignmentId]);
  assert.equal(summary.objective_count, 1);
  const [mine] = await s.as(student, 'select objective_count::int from public.my_assignments where assignment_id = $1', [assignmentId]);
  assert.equal(mine.objective_count, 1);
  const [cell] = await s.as(t, 'select skills_total::int from public.gradebook_cells where assignment_id = $1 and student_id = $2', [assignmentId, student]);
  assert.equal(cell.skills_total, 1);
});

test('counts: the skill count and numbering are the same with and without the hidden skill', async () => {
  const { c, skill, skillCountBefore } = await setup();
  const [{ n }] = await s.owner('select private.skill_count($1, null, null) as n', [c.courseId]);
  assert.equal(n, skillCountBefore);
  await s.owner('select private.renumber_skills($1, null)', [c.courseId]);
  const [{ position }] = await s.owner('select position from public.learning_objectives where id = $1', [skill.objectiveId]);
  assert.equal(position, 1);
  // A second skill made after the test is number 2, not 3.
  const next = await createObjective(s, (await s.owner('select teacher_id from public.courses where id = $1', [c.courseId]))[0].teacher_id, 0, 'Molarity', c.courseId);
  const [{ position: p2 }] = await s.owner('select position from public.learning_objectives where id = $1', [next.objectiveId]);
  assert.equal(p2, 2);
});

test('practice never deals a hidden-skill question', async () => {
  const { student, assignmentId, hiddenQuestions } = await setup();
  const { itemIds } = await practice(s, student, assignmentId, 15);
  const dealt = await s.owner('select question_id from public.attempt_items where id = any($1::uuid[])', [itemIds]);
  assert.equal(dealt.length, 15);
  assert.ok(!dealt.some((d) => hiddenQuestions.includes(d.question_id)));
});

test('refused: practice, sharing, copying, moving, editing, archiving, importing questions, random blocks', async () => {
  const { t, c, reviewId, assignmentId, testId, hidden, hiddenQuestions, skill } = await setup();
  const other = await createCourse(s, t, 'Chem 2', ['P2']);
  const { id: draft } = await one(t, "select public.create_review($1, null, 'Draft practice', null) as id", [c.courseId]);

  await refused(s.as(t, 'select public.set_review_objectives($1, $2::uuid[])', [draft, [hidden]]));
  await refused(s.as(t, 'select public.set_review_objectives($1, $2::uuid[])', [reviewId, [skill.objectiveId, hidden]]));
  await refused(s.as(t, 'select public.add_assignment_objectives($1, $2::uuid[])', [assignmentId, [hidden]]));
  await refused(s.as(t, 'select public.share_skill($1, $2, null)', [hidden, other.courseId]));
  await refused(s.as(t, 'select public.copy_skill($1, $2, null)', [hidden, other.courseId]));
  await refused(s.as(t, 'select public.copy_skill($1, $2, null)', [hidden, c.courseId]));
  const [{ id: unitId }] = await s.as(t, "select public.create_unit($1, 'Unit 3') as id", [c.courseId]);
  await refused(s.as(t, 'select public.move_skill($1, $2, $3, 1)', [hidden, c.courseId, unitId]));
  await refused(s.as(t, 'select public.move_skill($1, $2, null, 1)', [hidden, other.courseId]));
  await refused(s.as(t, "select public.update_objective($1, null, 'Renamed', null)", [hidden]));
  await refused(s.as(t, 'select public.archive_objective($1)', [hidden]));
  // A removed test's hidden skill is archived and stays archived.
  const { id: removed } = await one(t, "select public.create_test($1, null, 'Removed quiz', 'quiz') as id", [c.courseId]);
  const { hidden: removedHidden } = await one(null, 'select test_only_objective_id as hidden from public.assessments where id = $1', [removed]);
  await s.as(t, 'select public.remove_test($1)', [removed]);
  await refused(s.as(t, 'select public.unarchive_objective($1)', [removedHidden]));
  const [{ archived }] = await s.owner('select archived_at is not null as archived from public.learning_objectives where id = $1', [removedHidden]);
  assert.equal(archived, true);
  await refused(s.as(t, "select public.create_question($1, 'Imported', $2, 1, null)", [hidden, CHOICES]));
  await refused(s.as(t, "select public.update_question($1, $2, 'Moved', $3, 1, null)", [skill.questionIds[11], hidden, CHOICES]));
  await refused(s.as(t, 'select public.duplicate_question($1)', [hiddenQuestions[0]]));
  await refused(s.as(t, `select public.set_test_items($1, jsonb_build_array(jsonb_build_object('kind', 'random', 'objective_id', $2::uuid, 'count', 1)))`, [testId, hidden]));

  // Nothing changed.
  const [lo] = await s.owner('select title, archived_at, course_id from public.learning_objectives where id = $1', [hidden]);
  assert.deepEqual(lo, { title: 'Only on this assessment', archived_at: null, course_id: c.courseId });
  const shared = await s.owner('select * from public.course_shared_skills where objective_id = $1', [hidden]);
  assert.deepEqual(shared, []);
  const [{ n }] = await s.owner('select count(*)::int as n from public.questions where objective_id = $1', [hidden]);
  assert.equal(n, 2);
});

test('direct writes: a hidden skill can only be made, or filled, by the test RPCs', async () => {
  const { t, c, hidden } = await setup();
  await assert.rejects(
    s.owner(`insert into public.learning_objectives (teacher_id, title, course_id, position, kind)
             values ($1, 'Sneaky', $2, 1, 'test_only')`, [t, c.courseId]),
    (e) => e.code === '22023',
  );
  await assert.rejects(
    s.owner(`insert into public.questions (teacher_id, objective_id, prompt) values ($1, $2, 'Sneaky')`, [t, hidden]),
    (e) => e.code === '22023',
  );
  await assert.rejects(
    s.owner(`update public.learning_objectives set kind = 'skill' where id = $1`, [hidden]),
    (e) => e.code === '42501' || e.code === '23514' || /kind/.test(e.message),
  );
});

test("another teacher can't use someone else's hidden skill in their own test", async () => {
  const { hidden } = await setup();
  const t2 = await createTeacher(s, admin);
  const c2 = await createCourse(s, t2, 'Bio', ['P1']);
  const { id: test2 } = await one(t2, "select public.create_test($1, null, 'Quiz', 'quiz') as id", [c2.courseId]);
  await refused(s.as(t2, 'select public.create_test_question($1, $2, $3, $4, 1, null, 1)', [test2, hidden, 'Q', CHOICES]));
});
