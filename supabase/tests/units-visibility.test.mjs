// U1: show and hide from the Units list (docs/units-page-design.md §1, §7;
// docs/review/units-visibility.md). A hidden unit, or one whose date hasn't
// come, and everything in it never reach a student; starting work in it is
// refused. Items keep their existing show and hide rules. Every
// student check runs as that student: one in the period, one in another
// period, and one in another class.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createObjective, createPublishedReview, createTeacher, enrollStudent } from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('units-visibility');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const CHOICES = ['Right', 'Wrong 1', 'Wrong 2', 'Wrong 3'];
const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const rejects = (promise, code, text) =>
  assert.rejects(promise, (e) => (assert.equal(e.code, code, e.message), text ? assert.match(e.message, text) : true, true));
const hour = (n) => new Date(Date.now() + n * 3_600_000).toISOString();

// A class with P1 and P2 and a unit holding a practice, an assessment, a lab,
// a video and a shown resource, each shown to P1; a student in each period,
// and one in another teacher's class.
async function setup() {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1', 'P2']);
  const [p1, p2] = c.periods;
  const unitId = (await one(t, 'select public.create_unit($1, $2) as id', [c.courseId, 'Unit 1'])).id;
  const skill = await createObjective(s, t, 10, 'Moles', c.courseId);
  const reviewId = await createPublishedReview(s, t, [skill.objectiveId], 'Moles practice', c.courseId);
  const practiceAct = (await s.owner('select id from public.activities where review_id = $1', [reviewId]))[0].id;
  await s.as(t, 'select public.move_activity($1, $2, null)', [practiceAct, unitId]);
  const practice = (await one(t, `select public.create_assignment($1, $2, 'formative', now() - interval '1 hour', null, 10) as id`, [reviewId, p1.id])).id;

  const testId = (await one(t, 'select public.new_assessment($1, $2) as id', [c.courseId, unitId])).id;
  const q = (await one(t, 'select public.create_test_question($1, null, $2, $3, 1, null, 1) as id', [testId, 'A question', CHOICES])).id;
  await s.as(t, 'select public.set_test_items($1, $2::jsonb)', [testId, JSON.stringify([{ kind: 'question', question_id: q, points: 1 }])]);
  await s.as(t, 'select public.assign_assessment($1, $2, $3, $4, null, $5, null, null, null)', [testId, p1.id, hour(-1), hour(24), 'closed']);
  const testAssignment = (await s.owner('select id from public.assessment_assignments where assessment_id = $1', [testId]))[0].id;

  const labAct = (await one(t, "select public.add_lab_activity($1, $2, 'titration') as id", [c.courseId, unitId])).id;
  const lab = (await one(t, 'select public.create_lab_assignment($1, $2, $3, null, false) as id', [labAct, p1.id, hour(-1)])).id;

  const videoId = (await one(t, "select public.new_video($1, $2, null, 'file', 'https://videos.example.org/a.mp4', null, 'A video', null, 120, null, null) as id", [c.courseId, unitId])).id;
  const video = (await one(t, `select public.assign_video($1, $2, now() - interval '1 hour', null) as id`, [videoId, p1.id])).id;

  const resourceId = (await one(t, 'select public.new_resource($1, $2, null, $3) as id', [c.courseId, unitId, 'Notes'])).id;
  await s.as(t, 'select public.set_resource_visible($1, true)', [resourceId]);

  const student = await enrollStudent(s, p1.code, 'p1');
  const otherPeriod = await enrollStudent(s, p2.code, 'p2');
  const t2 = await createTeacher(s, admin);
  const c2 = await createCourse(s, t2, 'Physics', ['P1']);
  const outsider = await enrollStudent(s, c2.periods[0].code, 'outside');
  return { t, c, p1, p2, unitId, reviewId, practice, testId, testAssignment, labAct, lab, videoId, video, resourceId, student, otherPeriod, outsider };
}

// What a student can read of the unit and its work.
async function sees(uid, x) {
  const [units, acts, practice, tests, labs, videos, resources] = await Promise.all([
    s.as(uid, 'select id from public.units where id = $1', [x.unitId]),
    s.as(uid, 'select id from public.activities where unit_id = $1', [x.unitId]),
    s.as(uid, 'select assignment_id from public.my_assignments where assignment_id = $1', [x.practice]),
    s.as(uid, 'select assessment_assignment_id from public.my_tests where assessment_assignment_id = $1', [x.testAssignment]),
    s.as(uid, 'select 1 from public.my_lab_assignments where activity_id = $1', [x.labAct]),
    s.as(uid, 'select video_assignment_id from public.my_video_assignments where video_assignment_id = $1', [x.video]),
    s.as(uid, 'select id from public.resources where id = $1', [x.resourceId]),
  ]);
  return { unit: units.length, items: acts.length, practice: practice.length, tests: tests.length, labs: labs.length, videos: videos.length, resources: resources.length };
}
const ALL = { unit: 1, items: 5, practice: 1, tests: 1, labs: 1, videos: 1, resources: 1 };
const NONE = { unit: 0, items: 0, practice: 0, tests: 0, labs: 0, videos: 0, resources: 0 };

test('a unit starts shown (today\'s behavior); hidden, the student in the period reads nothing of it; shown again, all of it', async () => {
  const x = await setup();
  const [u] = await s.owner('select hidden, shows_at from public.units where id = $1', [x.unitId]);
  assert.deepEqual(u, { hidden: false, shows_at: null });
  assert.deepEqual(await sees(x.student, x), ALL);

  await s.as(x.t, 'select public.set_unit_visibility($1, true, null)', [x.unitId]);
  assert.deepEqual(await sees(x.student, x), NONE);
  // The teacher still sees all of it.
  assert.equal((await s.as(x.t, 'select id from public.activities where unit_id = $1', [x.unitId])).length, 5);
  assert.equal((await s.as(x.t, 'select id from public.units where id = $1', [x.unitId])).length, 1);

  await s.as(x.t, 'select public.set_unit_visibility($1, false, null)', [x.unitId]);
  assert.deepEqual(await sees(x.student, x), ALL);
});

test('a unit shown on a date: nothing until then; a date already past means now', async () => {
  const x = await setup();
  await s.as(x.t, 'select public.set_unit_visibility($1, false, $2)', [x.unitId, hour(48)]);
  const [u] = await s.owner('select hidden, shows_at from public.units where id = $1', [x.unitId]);
  assert.equal(u.hidden, false);
  assert.ok(u.shows_at > new Date());
  assert.deepEqual(await sees(x.student, x), NONE);
  // The date comes.
  await s.owner(`update public.units set shows_at = now() - interval '1 minute' where id = $1`, [x.unitId]);
  assert.deepEqual(await sees(x.student, x), ALL);
  await s.as(x.t, 'select public.set_unit_visibility($1, false, $2)', [x.unitId, hour(-2)]);
  assert.equal((await s.owner('select shows_at from public.units where id = $1', [x.unitId]))[0].shows_at, null);
});

test('another period and another class never see the work, whatever the unit', async () => {
  const x = await setup();
  const otherPeriod = await sees(x.otherPeriod, x);
  // The unit and its items are the class's (both periods); the work is P1's.
  assert.deepEqual(otherPeriod, { unit: 1, items: 5, practice: 0, tests: 0, labs: 0, videos: 0, resources: 1 });
  assert.deepEqual(await sees(x.outsider, x), NONE);
  await s.as(x.t, 'select public.set_unit_visibility($1, true, null)', [x.unitId]);
  assert.deepEqual(await sees(x.otherPeriod, x), NONE);
  assert.deepEqual(await sees(x.outsider, x), NONE);
});

test('starting work in a hidden unit is refused (practice, assessment, lab, video); the teacher is let through', async () => {
  const x = await setup();
  await s.as(x.t, 'select public.set_unit_visibility($1, true, null)', [x.unitId]);
  await rejects(s.as(x.student, 'select public.start_attempt($1)', [x.practice]), '22023');
  await rejects(s.as(x.student, 'select public.start_assessment_attempt($1, null)', [x.testAssignment]), '22023');
  await rejects(
    s.as(x.student, "select public.start_lab_attempt('titration', '1.0.0', 'guided', false, $1)", [x.lab]),
    '22023',
  );
  await rejects(s.as(x.student, `select public.save_video_progress($1, 10, '[[0,10]]'::jsonb)`, [x.video]), '22023');
  // Nothing was written.
  assert.equal((await s.owner('select count(*)::int as n from public.practice_attempts where assignment_id = $1', [x.practice]))[0].n, 0);
  assert.equal((await s.owner('select count(*)::int as n from public.video_progress where assignment_id = $1', [x.video]))[0].n, 0);

  // Shown again: the same student starts.
  await s.as(x.t, 'select public.set_unit_visibility($1, false, null)', [x.unitId]);
  await s.as(x.student, 'select public.start_attempt($1)', [x.practice]);
  await s.as(x.student, 'select public.start_assessment_attempt($1, null)', [x.testAssignment]);
  await s.as(x.student, `select public.save_video_progress($1, 10, '[[0,10]]'::jsonb)`, [x.video]);
});

test('work started stays when the unit is hidden; it comes back when shown', async () => {
  const x = await setup();
  await s.as(x.student, 'select public.start_attempt($1)', [x.practice]);
  await s.as(x.t, 'select public.set_unit_visibility($1, true, null)', [x.unitId]);
  assert.equal((await s.owner('select count(*)::int as n from public.practice_attempts where assignment_id = $1', [x.practice]))[0].n, 1);
  await s.as(x.t, 'select public.set_unit_visibility($1, false, null)', [x.unitId]);
  assert.equal((await sees(x.student, x)).practice, 1);
});

test('set_unit_visibility: only the unit\'s teacher; students and other teachers are refused', async () => {
  const x = await setup();
  const t2 = await createTeacher(s, admin);
  await rejects(s.as(t2, 'select public.set_unit_visibility($1, true, null)', [x.unitId]), '42501');
  await rejects(s.as(x.student, 'select public.set_unit_visibility($1, true, null)', [x.unitId]), '42501');
  await rejects(s.as(x.t, 'select public.set_unit_visibility($1, null, null)', [x.unitId]), '22023');
  assert.equal((await s.owner('select hidden from public.units where id = $1', [x.unitId]))[0].hidden, false);
});

test('hiding practice per period: ungraded closes at once; graded closes at once until a student starts, then waits for its due date', async () => {
  const x = await setup();
  await s.as(x.t, 'select public.archive_assignment($1)', [x.practice]);
  assert.equal((await sees(x.student, x)).practice, 0);
  // Shown again: the same row comes back.
  await s.as(x.t, 'select public.unarchive_assignment($1)', [x.practice]);
  assert.equal((await sees(x.student, x)).practice, 1);
  const graded = (await one(x.t, `select public.create_assignment($1, $2, 'graded', now() - interval '1 hour', now() + interval '1 day', 10) as id`, [x.reviewId, x.p2.id])).id;
  // Nobody has started it (answer of Dec 20): it hides before its due date, and shows again.
  await s.as(x.t, 'select public.archive_assignment($1)', [graded]);
  assert.equal((await s.as(x.otherPeriod, 'select 1 from public.my_assignments where assignment_id = $1', [graded])).length, 0);
  await s.as(x.t, 'select public.unarchive_assignment($1)', [graded]);
  assert.equal((await sees(x.otherPeriod, x)).practice, 0); // P2's row is a different one
  assert.equal((await s.as(x.otherPeriod, 'select 1 from public.my_assignments where assignment_id = $1', [graded])).length, 1);
  // Once a student has started it, it waits for its due date, as before.
  await s.as(x.otherPeriod, 'select public.start_attempt($1)', [graded]);
  await rejects(s.as(x.t, 'select public.archive_assignment($1)', [graded]), '23514');
  assert.equal((await s.owner('select archived_at from public.assignments where id = $1', [graded]))[0].archived_at, null);
});

test('a hidden resource stays hidden in a shown unit; a shown one in a hidden unit is hidden', async () => {
  const x = await setup();
  await s.as(x.t, 'select public.set_resource_visible($1, false)', [x.resourceId]);
  assert.equal((await sees(x.student, x)).resources, 0);
  await s.as(x.t, 'select public.set_resource_visible($1, true)', [x.resourceId]);
  await s.as(x.t, 'select public.set_unit_visibility($1, true, null)', [x.unitId]);
  assert.equal((await sees(x.student, x)).resources, 0);
});

test('new items start hidden: a new practice, assessment, lab and video have no period rows; a new resource is not shown', async () => {
  const x = await setup();
  const rev = await createPublishedReview(s, x.t, [(await createObjective(s, x.t, 10, 'Gas', x.c.courseId)).objectiveId], 'Gas', x.c.courseId);
  const test2 = (await one(x.t, 'select public.new_assessment($1, $2) as id', [x.c.courseId, x.unitId])).id;
  const lab2 = (await one(x.t, "select public.add_lab_activity($1, null, 'titration') as id", [x.c.courseId])).id;
  const res2 = (await one(x.t, 'select public.new_resource($1, $2, null, $3) as id', [x.c.courseId, x.unitId, 'More notes'])).id;
  const [counts] = await s.owner(
    `select (select count(*)::int from public.assignments where review_id = $1) as practice,
            (select count(*)::int from public.assessment_assignments where assessment_id = $2) as tests,
            (select count(*)::int from public.lab_assignments where activity_id = $3) as labs,
            (select visible from public.resources where id = $4) as resource`,
    [rev, test2, lab2, res2],
  );
  assert.deepEqual(counts, { practice: 0, tests: 0, labs: 0, resource: false });
});

// One transaction as anon (a calendar app fetching the link, signed out).
async function asAnon(sql, params = []) {
  await s.begin();
  try {
    await s.query('set local role anon');
    const rows = await s.query(sql, params);
    await s.commit();
    return rows;
  } catch (error) {
    await s.rollback().catch(() => {});
    throw error;
  }
}

test("a student's calendar feed leaves out a hidden unit's work", async () => {
  const x = await setup();
  // A due time puts practice in the feed.
  await s.as(x.t, 'select public.set_formative_due_date($1, now() + interval \'2 days\')', [x.practice]);
  const token = (await one(x.student, 'select public.make_calendar_feed() as t')).t;
  const kinds = async () => (await asAnon('select public.calendar_feed($1) as f', [token]))[0].f.events.map((e) => e.kind).sort();
  const before = await kinds();
  assert.ok(before.includes('practice') && before.some((k) => k === 'quiz' || k === 'test'), JSON.stringify(before));
  await s.as(x.t, 'select public.set_unit_visibility($1, true, null)', [x.unitId]);
  assert.deepEqual(await kinds(), []);
});
