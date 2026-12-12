// Step 9 (migration 20261227120000_mastery_lab_practice_page.sql): the
// practice page's settings, course defaults for a new practice, the grade
// lock in grading, and "It closes" after the lock.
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
  s = await Session.open('practice-page');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const rejects = (promise, code, message) =>
  assert.rejects(promise, (e) => e.code === code && (!message || message.test(e.message)), `expected ${code} ${message ?? ''}`);
const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const POLICY = { missing_on: true, missing_percent: 50, late_on: true, late_percent: 20, late_interval: 'day', lowest_percent: 0 };
const settings = (t, reviewId, set) => s.as(t, 'select public.save_practice_settings($1, $2::jsonb)', [reviewId, JSON.stringify(set)]);
const lock = (t, assignmentId, at, after = 'practice') => s.as(t, 'select public.save_practice_lock($1, $2, $3)', [assignmentId, at, after]);

async function setup() {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1', 'P2']);
  const [p1, p2] = c.periods;
  const { objectiveId } = await createObjective(s, t, 10, 'Skill 1', c.courseId);
  const { objectiveId: o2 } = await createObjective(s, t, 10, 'Skill 2', c.courseId);
  const reviewId = await createPublishedReview(s, t, [objectiveId, o2], 'Moles practice', c.courseId);
  const a1 = await createAssignment(s, t, { reviewId, classId: p1.id, mode: 'graded', dueInSeconds: 3600 });
  const a2 = await createAssignment(s, t, { reviewId, classId: p2.id, mode: 'graded', dueInSeconds: 3600 });
  return { t, c, p1, p2, reviewId, a1, a2 };
}

test('settings: name, instructions, calculator and reference sheets (copied to every period); checks; only the owner', async () => {
  const { t, reviewId, a1, a2 } = await setup();
  await settings(t, reviewId, {
    title: '  Moles  ', instructions_html: '<p>Show your work.</p>', calculator: 'scientific',
    reference_sheet_ids: ['solubility-rules', 'periodic-table', 'solubility-rules'],
  });
  const [r] = await s.owner('select title, instructions_html, calculator, reference_sheet_ids from public.reviews where id = $1', [reviewId]);
  assert.deepEqual(r, {
    title: 'Moles', instructions_html: '<p>Show your work.</p>', calculator: 'scientific',
    reference_sheet_ids: ['solubility-rules', 'periodic-table'],
  });
  const periods = await s.owner('select reference_sheet_ids from public.assignments where id = any($1::uuid[])', [[a1, a2]]);
  assert.deepEqual(periods.map((p) => p.reference_sheet_ids), [['solubility-rules', 'periodic-table'], ['solubility-rules', 'periodic-table']]);
  await settings(t, reviewId, { instructions_html: '' });
  const [{ instructions_html: cleared }] = await s.owner('select instructions_html from public.reviews where id = $1', [reviewId]);
  assert.equal(cleared, null, 'empty instructions are none');

  await rejects(settings(t, reviewId, { calculator: 'graphing' }), '22023', /off, basic or scientific/);
  await rejects(settings(t, reviewId, { title: ' ' }), '22023', /1 to 200/);
  await rejects(settings(t, reviewId, { reference_sheet_ids: ['../etc'] }), '22023', /reference sheets/);
  await rejects(settings(t, reviewId, { color: 'red' }), '22023', /unknown setting/);
  const other = await createTeacher(s, admin);
  await rejects(settings(other, reviewId, { calculator: 'basic' }), '42501');
});

test('a new practice takes the class defaults for its calculator and sheets; duplicating copies them', async () => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1']);
  await s.as(t, 'select public.save_course_defaults($1, $2, $3::jsonb)', [c.courseId, 'practice', JSON.stringify({
    calculator: 'basic', reference_sheet_ids: ['periodic-table'], after_lock: 'closed',
  })]);
  const { id: reviewId } = await one(t, "select public.create_review($1, null, 'New practice', null) as id", [c.courseId]);
  const [r] = await s.owner('select calculator, reference_sheet_ids from public.reviews where id = $1', [reviewId]);
  assert.deepEqual(r, { calculator: 'basic', reference_sheet_ids: ['periodic-table'] });
  const { r: defaults } = await one(t, 'select public.course_defaults_of($1) as r', [c.courseId]);
  assert.equal(defaults.practice.after_lock, 'closed');
  await rejects(
    s.as(t, 'select public.save_course_defaults($1, $2, $3::jsonb)', [c.courseId, 'practice', JSON.stringify({ after_lock: 'never' })]),
    '22023',
  );

  // "Apply to those drafts too": the draft takes the new calculator and sheets.
  await s.as(t, 'select public.save_course_defaults($1, $2, $3::jsonb)', [c.courseId, 'practice', JSON.stringify({ calculator: 'scientific', reference_sheet_ids: [] })]);
  const { n } = await one(t, "select public.apply_course_defaults_to_drafts($1, 'practice') as n", [c.courseId]);
  assert.equal(n, 1);
  const [applied] = await s.owner('select calculator, reference_sheet_ids from public.reviews where id = $1', [reviewId]);
  assert.deepEqual(applied, { calculator: 'scientific', reference_sheet_ids: [] });
  await s.as(t, 'select public.save_course_defaults($1, $2, $3::jsonb)', [c.courseId, 'practice', JSON.stringify({ calculator: 'basic', reference_sheet_ids: ['periodic-table'] })]);
  await s.as(t, "select public.apply_course_defaults_to_drafts($1, 'practice')", [c.courseId]);

  await settings(t, reviewId, { instructions_html: '<p>Hi</p>', calculator: 'scientific' });
  const { id: copy } = await one(t, 'select public.duplicate_review($1) as id', [reviewId]);
  const [d] = await s.owner('select instructions_html, calculator, reference_sheet_ids from public.reviews where id = $1', [copy]);
  assert.deepEqual(d, { instructions_html: '<p>Hi</p>', calculator: 'scientific', reference_sheet_ids: ['periodic-table'] });
});

test('save_practice_lock: on or after Due and after it opens; clearing it; only the owner', async () => {
  const { t, a1 } = await setup();
  const [{ due }] = await s.owner('select due_at as due from public.assignments where id = $1', [a1]);
  const later = new Date(new Date(due).getTime() + 86400000).toISOString();
  await lock(t, a1, later, 'closed');
  const [row] = await s.owner('select grade_locks_at, after_lock from public.assignments where id = $1', [a1]);
  assert.equal(new Date(row.grade_locks_at).toISOString(), later);
  assert.equal(row.after_lock, 'closed');
  await rejects(lock(t, a1, new Date(new Date(due).getTime() - 60000).toISOString()), '22023', /before Due/);
  await rejects(lock(t, a1, later, 'sometimes'), '22023', /after the lock/);
  await lock(t, a1, null);
  const [{ grade_locks_at: cleared }] = await s.owner('select grade_locks_at from public.assignments where id = $1', [a1]);
  assert.equal(cleared, null);
  const other = await createTeacher(s, admin);
  await rejects(lock(other, a1, later), '42501');
});

test('the lock: work after it never changes the grade (skill levels still move); "It closes" stops new work; students see it', async () => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1']);
  const p1 = c.periods[0];
  const { objectiveId } = await createObjective(s, t, 10, 'Skill 1', c.courseId);
  const { objectiveId: o2 } = await createObjective(s, t, 10, 'Skill 2', c.courseId);
  const reviewId = await createPublishedReview(s, t, [objectiveId, o2], 'Moles practice', c.courseId);
  // Due in 3 seconds, so all the work below is late.
  const a1 = await createAssignment(s, t, { reviewId, classId: p1.id, mode: 'graded', dueInSeconds: 3 });
  const worker = await enrollStudent(s, p1.code);
  await sleep(3400);
  await s.as(t, 'select public.save_late_policy_draft($1, $2::jsonb)', [c.courseId, JSON.stringify(POLICY)]);
  await s.as(t, 'select public.apply_late_policy($1)', [c.courseId]);
  for (let i = 0; i < 8; i += 1) {
    await practice(s, worker, a1, 10, true);
    const [{ pct }] = await s.owner('select current_pct::float as pct from public.assignment_progress where assignment_id = $1 and student_id = $2', [a1, worker]);
    if (pct === 100) break;
  }
  const snaps = await s.owner('select overall_pct::float as pct, answered_at from public.mastery_snapshots where assignment_id = $1 and student_id = $2 order by response_seq', [a1, worker]);
  const halfway = snaps.find((x) => x.pct === 50);
  assert.ok(halfway, 'a snapshot at 50%');
  // The lock half-way through the work.
  const at = new Date(new Date(halfway.answered_at).getTime() + 1);
  const cell = async () => (await one(t, 'select grade_pct::float as g, late_pct::float as late, locked, current_pct::float as cur from public.gradebook_cells where assignment_id = $1 and student_id = $2', [a1, worker]));

  const open = await cell();
  assert.deepEqual([open.g, open.late, open.locked], [80, 100, false], 'no lock: 100 late × 0.8');
  await s.owner('update public.assignments set grade_locks_at = $2 where id = $1', [a1, at.toISOString()]);
  const shut = await cell();
  assert.deepEqual([shut.g, shut.late, shut.locked, shut.cur], [40, 50, true, 100], 'locked at 50: 50 × 0.8; skills still 100');

  const mine = await one(worker, 'select grade_locks_at, after_lock, grade_locked from public.my_assignments where assignment_id = $1', [a1]);
  assert.equal(mine.grade_locked, true);
  assert.equal(mine.after_lock, 'practice');
  // Keep practicing (the default): allowed.
  await practice(s, worker, a1, 1, true);
  // It closes: no new sessions or answers.
  await s.owner("update public.assignments set after_lock = 'closed' where id = $1", [a1]);
  await rejects(practice(s, worker, a1, 1, true), 'P0001', /this practice has closed/);
  // A lock in the future: still open.
  await s.owner('update public.assignments set grade_locks_at = now() + interval \'1 day\' where id = $1', [a1]);
  await practice(s, worker, a1, 1, true);
  assert.equal((await one(worker, 'select grade_locked from public.my_assignments where assignment_id = $1', [a1])).grade_locked, false);
});
