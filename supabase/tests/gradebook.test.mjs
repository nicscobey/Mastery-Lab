// Gradebook categories and course defaults (docs/one-page-builder-design.md
// §9.1 and §9.3): a new class starts with none, the list saves whole, removing
// a category moves its items, and new items copy the course defaults.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { createAdmin, createAssignment, createCourse, createObjective, createPublishedReview, createTeacher } from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('gradebook');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const rejects = (promise, code, message) =>
  assert.rejects(promise, (e) => e.code === code && (!message || message.test(e.message)), `expected ${code} ${message ?? ''}`);
const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];

const save = async (t, courseId, list, { weighted = true, moves = {} } = {}) =>
  (await one(t, 'select public.save_gradebook_categories($1, $2, $3::jsonb, $4::jsonb) as r', [courseId, weighted, JSON.stringify(list), JSON.stringify(moves)])).r;
const defaultsOf = async (t, courseId) => (await one(t, 'select public.course_defaults_of($1) as d', [courseId])).d;
const saveDefaults = async (t, courseId, kind, settings) =>
  (await one(t, 'select public.save_course_defaults($1, $2, $3::jsonb) as d', [courseId, kind, JSON.stringify(settings)])).d;
const categoryOf = async (t, activityId) => (await one(t, 'select category_id from public.activities where id = $1', [activityId])).category_id;
const newTest = async (t, courseId, title = 'Moles quiz') => {
  const { id } = await one(t, "select public.create_test($1, null, $2, 'quiz') as id", [courseId, title]);
  const { activity } = await one(t, 'select id as activity from public.activities where assessment_id = $1', [id]);
  return { testId: id, activity };
};
const newPractice = async (t, courseId, title = 'Moles practice') => {
  const { id } = await one(t, 'select public.create_review($1, null, $2, null) as id', [courseId, title]);
  const { activity } = await one(t, 'select id as activity from public.activities where review_id = $1', [id]);
  return { reviewId: id, activity };
};
const newLab = async (t, courseId) => (await one(t, "select public.add_lab_activity($1, null, 'titration') as id", [courseId])).id;

const START = [
  { id: null, name: 'Tests', weight: 40 },
  { id: null, name: 'Quizzes', weight: 25 },
  { id: null, name: 'Labs', weight: 20 },
  { id: null, name: 'Practice', weight: 15 },
];

test('a new class starts with no categories, weighted on, and the built-in defaults', async () => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem');
  assert.equal((await s.as(t, 'select * from public.gradebook_categories where course_id = $1', [c.courseId])).length, 0);
  assert.equal((await one(t, 'select weighted_categories from public.courses where id = $1', [c.courseId])).weighted_categories, true);
  const d = await defaultsOf(t, c.courseId);
  assert.deepEqual(d.assessment, {
    category_id: null,
    time_limit_minutes: 30,
    shuffle_questions: true,
    shuffle_choices: true,
    one_at_a_time: false,
    allow_back: true,
    calculator: 'off',
    reference_sheet_ids: ['periodic-table'],
    results_release: 'on_submit',
    show_answers: false,
    code_lock_after: null,
    lock_on_leave: true,
    attempt_counts: 'highest',
    attempts_allowed: 1,
    attempt_wait: 'none',
    practice_missed: false,
    points_back: 0,
    points_back_days: 7,
  });
  assert.deepEqual(d.practice, { category_id: null, reference_sheet_ids: [], calculator: 'off', after_lock: 'practice', full_screen: false });
  assert.deepEqual(d.lab, { category_id: null, lab_grading: 'score' });
  // A new item with no defaults set: Not graded, today's test settings.
  const { testId, activity } = await newTest(t, c.courseId);
  assert.equal(await categoryOf(t, activity), null);
  const row = await one(t, 'select time_limit_minutes, shuffle_questions, attempt_counts from public.assessments where id = $1', [testId]);
  assert.deepEqual(row, { time_limit_minutes: 30, shuffle_questions: true, attempt_counts: 'highest' });
});

test('the list saves whole: order, names, weights; reorder and rename keep ids', async () => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem');
  const saved = await save(t, c.courseId, START);
  assert.deepEqual(saved.map((g) => [g.name, Number(g.weight), g.position]), [
    ['Tests', 40, 1],
    ['Quizzes', 25, 2],
    ['Labs', 20, 3],
    ['Practice', 15, 4],
  ]);
  const [tests, quizzes, labs, practice] = saved;
  const again = await save(
    t,
    c.courseId,
    [
      { id: quizzes.id, name: '  Quizzes   and checks ', weight: 30 },
      { id: tests.id, name: 'Tests', weight: 35.5 },
      { id: labs.id, name: 'Labs', weight: 20 },
      { id: practice.id, name: 'Practice', weight: 14.5 },
    ],
    { weighted: false },
  );
  assert.deepEqual(again.map((g) => [g.id, g.name, Number(g.weight)]), [
    [quizzes.id, 'Quizzes and checks', 30],
    [tests.id, 'Tests', 35.5],
    [labs.id, 'Labs', 20],
    [practice.id, 'Practice', 14.5],
  ]);
  assert.equal((await one(t, 'select weighted_categories from public.courses where id = $1', [c.courseId])).weighted_categories, false);
  // A total that isn't 100 saves (the page says what's missing).
  await save(t, c.courseId, [{ id: tests.id, name: 'Tests', weight: 10 }], { moves: {} });
});

test('names and weights are checked', async () => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem');
  await rejects(save(t, c.courseId, [{ id: null, name: 'Tests', weight: 50 }, { id: null, name: 'tests ', weight: 50 }]), '22023', /same name/);
  await rejects(save(t, c.courseId, [{ id: null, name: 'Not Graded', weight: 0 }]), '22023', /already a choice/);
  await rejects(save(t, c.courseId, [{ id: null, name: '  ', weight: 10 }]), '22023', /needs a name/);
  await rejects(save(t, c.courseId, [{ id: null, name: 'x'.repeat(61), weight: 10 }]), '22023', /needs a name/);
  await rejects(save(t, c.courseId, [{ id: null, name: 'Tests', weight: 101 }]), '22023', /0 to 100/);
  await rejects(save(t, c.courseId, [{ id: null, name: 'Tests', weight: 10.125 }]), '22023', /0 to 100/);
  await rejects(save(t, c.courseId, [{ id: null, name: 'Tests', weight: '10' }]), '22023');
  await rejects(save(t, c.courseId, Array.from({ length: 21 }, (_, i) => ({ id: null, name: `C${i}`, weight: 1 }))), '22023');
  assert.equal((await s.as(t, 'select 1 from public.gradebook_categories where course_id = $1', [c.courseId])).length, 0);
});

test("another teacher can't read or change a class's categories or defaults", async () => {
  const t = await createTeacher(s, admin);
  const other = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem');
  const [tests] = await save(t, c.courseId, START);
  await saveDefaults(t, c.courseId, 'assessment', { category_id: tests.id });
  assert.equal((await s.as(other, 'select * from public.gradebook_categories where course_id = $1', [c.courseId])).length, 0);
  assert.equal((await s.as(other, 'select * from public.course_defaults where course_id = $1', [c.courseId])).length, 0);
  await rejects(save(other, c.courseId, START), '42501');
  await rejects(defaultsOf(other, c.courseId), '42501');
  await rejects(saveDefaults(other, c.courseId, 'lab', { lab_grading: 'completion' }), '42501');
  await rejects(s.as(other, 'select public.course_draft_counts($1)', [c.courseId]), '42501');
  await rejects(s.as(other, "select public.apply_course_defaults_to_drafts($1, 'lab')", [c.courseId]), '42501');
  // Another class's category id can't be sneaked into this list.
  const c2 = await createCourse(s, other, 'Bio');
  await rejects(save(other, c2.courseId, [{ id: tests.id, name: 'Tests', weight: 100 }]), '42501');
  // Writes only through the functions.
  await rejects(s.as(t, "update public.gradebook_categories set name = 'X' where id = $1", [tests.id]), '42501');
  await rejects(s.as(t, 'delete from public.course_defaults where course_id = $1', [c.courseId]), '42501');
});

test('course defaults are checked, merged and copied to new items of each kind', async () => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem');
  const [tests, quizzes, labs, practice] = await save(t, c.courseId, START);
  const a = await saveDefaults(t, c.courseId, 'assessment', { category_id: quizzes.id, time_limit_minutes: 45 });
  assert.equal(a.category_id, quizzes.id);
  assert.equal(a.time_limit_minutes, 45);
  const a2 = await saveDefaults(t, c.courseId, 'assessment', {
    shuffle_choices: false,
    attempt_counts: 'latest',
    reference_sheet_ids: ['solubility', 'periodic-table', 'solubility'],
  });
  assert.equal(a2.time_limit_minutes, 45, 'saving one setting keeps the others');
  assert.deepEqual(a2.reference_sheet_ids, ['solubility', 'periodic-table']);
  await saveDefaults(t, c.courseId, 'practice', { category_id: practice.id });
  await saveDefaults(t, c.courseId, 'lab', { category_id: labs.id, lab_grading: 'completion' });

  await rejects(saveDefaults(t, c.courseId, 'assessment', { time_limit_minutes: 0 }), '22023', /1 to 300/);
  await rejects(saveDefaults(t, c.courseId, 'assessment', { time_limit_minutes: 20.5 }), '22023');
  await rejects(saveDefaults(t, c.courseId, 'assessment', { lab_grading: 'score' }), '22023', /unknown setting/);
  await rejects(saveDefaults(t, c.courseId, 'assessment', { calculator: 'graphing' }), '22023', /off, basic or scientific/);
  await rejects(saveDefaults(t, c.courseId, 'practice', { calculator: 'graphing' }), '22023');
  await rejects(saveDefaults(t, c.courseId, 'practice', { after_lock: 'never' }), '22023');
  await rejects(saveDefaults(t, c.courseId, 'practice', { time_limit_minutes: 20 }), '22023', /unknown setting/);
  await rejects(saveDefaults(t, c.courseId, 'lab', { lab_grading: 'points' }), '22023');
  await rejects(saveDefaults(t, c.courseId, 'assessment', { results_release: 'later' }), '22023');
  await rejects(saveDefaults(t, c.courseId, 'assessment', { show_answers: 'yes' }), '22023');
  await rejects(saveDefaults(t, c.courseId, 'quiz', {}), '22023');
  const other = await createCourse(s, t, 'Bio');
  const [bioTests] = await save(t, other.courseId, [{ id: null, name: 'Tests', weight: 100 }]);
  await rejects(saveDefaults(t, c.courseId, 'assessment', { category_id: bioTests.id }), '22023', /isn't in this class/);

  const { testId, activity: testActivity } = await newTest(t, c.courseId);
  assert.equal(await categoryOf(t, testActivity), quizzes.id);
  const row = await one(t, 'select time_limit_minutes, shuffle_questions, shuffle_choices, attempt_counts from public.assessments where id = $1', [testId]);
  assert.deepEqual(row, { time_limit_minutes: 45, shuffle_questions: true, shuffle_choices: false, attempt_counts: 'latest' });
  const { activity: practiceActivity } = await newPractice(t, c.courseId);
  assert.equal(await categoryOf(t, practiceActivity), practice.id);
  assert.equal(await categoryOf(t, await newLab(t, c.courseId)), labs.id);
  // Changing a default never changes existing items.
  await saveDefaults(t, c.courseId, 'assessment', { category_id: tests.id, time_limit_minutes: 50 });
  assert.equal(await categoryOf(t, testActivity), quizzes.id);
  assert.equal((await one(t, 'select time_limit_minutes from public.assessments where id = $1', [testId])).time_limit_minutes, 45);
});

test('removing a category with items says where they go; its defaults follow', async () => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem');
  const [tests, quizzes, labs, practice] = await save(t, c.courseId, START);
  await saveDefaults(t, c.courseId, 'assessment', { category_id: quizzes.id });
  const { activity: quiz } = await newTest(t, c.courseId);
  const lab = await newLab(t, c.courseId);
  await s.as(t, 'select public.set_item_category($1, $2)', [lab, labs.id]);
  const keep = [tests, labs, practice].map((g) => ({ id: g.id, name: g.name, weight: Number(g.weight) }));

  await rejects(save(t, c.courseId, keep), 'P0001', /where this category's items go/);
  // Items may only move to a category that stays.
  await rejects(save(t, c.courseId, keep, { moves: { [quizzes.id]: quizzes.id } }), '22023');
  const after = await save(t, c.courseId, keep, { moves: { [quizzes.id]: tests.id } });
  assert.deepEqual(after.map((g) => g.name), ['Tests', 'Labs', 'Practice']);
  assert.equal(await categoryOf(t, quiz), tests.id);
  assert.equal((await defaultsOf(t, c.courseId)).assessment.category_id, tests.id);

  // Removing an empty category needs no move; one moved to Not graded.
  await save(t, c.courseId, keep.filter((g) => g.id !== practice.id));
  await save(t, c.courseId, [keep[0]], { moves: { [labs.id]: null } });
  assert.equal(await categoryOf(t, lab), null);
  assert.equal(await categoryOf(t, quiz), tests.id);
});

test("an item's category: only one of its own class's, or Not graded", async () => {
  const t = await createTeacher(s, admin);
  const other = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem');
  const c2 = await createCourse(s, t, 'Bio');
  const [tests] = await save(t, c.courseId, START);
  const [bio] = await save(t, c2.courseId, [{ id: null, name: 'Everything', weight: 100 }]);
  const lab = await newLab(t, c.courseId);
  await s.as(t, 'select public.set_item_category($1, $2)', [lab, tests.id]);
  assert.equal(await categoryOf(t, lab), tests.id);
  await rejects(s.as(t, 'select public.set_item_category($1, $2)', [lab, bio.id]), '42501');
  await rejects(s.as(other, 'select public.set_item_category($1, null)', [lab]), '42501');
  await s.as(t, 'select public.set_item_category($1, null)', [lab]);
  assert.equal(await categoryOf(t, lab), null);
});

test('Apply to drafts: only items no period has yet', async () => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['Period 1']);
  const [, quizzes, labs, practice] = await save(t, c.courseId, START);
  // Two practices: one assigned to a period, one still a draft.
  const { objectiveId } = await createObjective(s, t, 10, 'Moles', c.courseId);
  const assigned = await createPublishedReview(s, t, [objectiveId], 'Assigned practice', c.courseId);
  await createAssignment(s, t, { reviewId: assigned, classId: c.periods[0].id, mode: 'formative' });
  const { activity: draftPractice } = await newPractice(t, c.courseId, 'Draft practice');
  const { activity: assignedActivity } = await one(t, 'select id as activity from public.activities where review_id = $1', [assigned]);
  const { testId, activity: draftTest } = await newTest(t, c.courseId);
  const lab = await newLab(t, c.courseId);

  assert.deepEqual(await one(t, 'select public.course_draft_counts($1) as d', [c.courseId]).then((r) => r.d), { assessment: 1, practice: 1, lab: 1 });
  await saveDefaults(t, c.courseId, 'practice', { category_id: practice.id });
  assert.equal((await one(t, "select public.apply_course_defaults_to_drafts($1, 'practice') as n", [c.courseId])).n, 1);
  assert.equal(await categoryOf(t, draftPractice), practice.id);
  assert.equal(await categoryOf(t, assignedActivity), null, 'an assigned practice keeps its category');

  await saveDefaults(t, c.courseId, 'assessment', { category_id: quizzes.id, time_limit_minutes: 20, shuffle_questions: false });
  assert.equal((await one(t, "select public.apply_course_defaults_to_drafts($1, 'assessment') as n", [c.courseId])).n, 1);
  assert.equal(await categoryOf(t, draftTest), quizzes.id);
  const row = await one(t, 'select time_limit_minutes, shuffle_questions from public.assessments where id = $1', [testId]);
  assert.deepEqual(row, { time_limit_minutes: 20, shuffle_questions: false });

  await saveDefaults(t, c.courseId, 'lab', { category_id: labs.id });
  assert.equal((await one(t, "select public.apply_course_defaults_to_drafts($1, 'lab') as n", [c.courseId])).n, 1);
  assert.equal(await categoryOf(t, lab), labs.id);
  await rejects(s.as(t, "select public.apply_course_defaults_to_drafts($1, 'test')", [c.courseId]), '22023');
});
