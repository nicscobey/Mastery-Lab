// U4: the student's class page (docs/units-page-design.md §4;
// docs/review/student-unit-page.md). Practice and labs that open later show
// as "Opens …" with only their title, place and date; never in a hidden
// unit, never to another period or class. "✓ Opened" is a student's own
// record. Every student check runs as that student.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createObjective, createPublishedReview, createTeacher, enrollStudent } from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('student-unit-page');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const rejects = (promise, code) => assert.rejects(promise, (e) => (assert.equal(e.code, code, e.message), true));
const hour = (n) => new Date(Date.now() + n * 3_600_000).toISOString();

// A unit with a practice and a lab that open for P1 tomorrow, a practice open
// now, and a shown resource; a student in P1, one in P2, one in another class.
async function setup() {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1', 'P2']);
  const [p1, p2] = c.periods;
  const unitId = (await one(t, 'select public.create_unit($1, $2) as id', [c.courseId, 'Unit 1'])).id;
  const skill = await createObjective(s, t, 10, 'Moles', c.courseId);
  const later = await createPublishedReview(s, t, [skill.objectiveId], 'Later practice', c.courseId);
  const now = await createPublishedReview(s, t, [skill.objectiveId], 'Open practice', c.courseId);
  for (const r of [later, now]) {
    const act = (await s.owner('select id from public.activities where review_id = $1', [r]))[0].id;
    await s.as(t, 'select public.move_activity($1, $2, null)', [act, unitId]);
  }
  await one(t, `select public.create_assignment($1, $2, 'formative', $3, null, 10) as id`, [later, p1.id, hour(24)]);
  await one(t, `select public.create_assignment($1, $2, 'formative', $3, null, 10) as id`, [now, p1.id, hour(-1)]);
  const labAct = (await one(t, "select public.add_lab_activity($1, $2, 'titration') as id", [c.courseId, unitId])).id;
  await one(t, 'select public.create_lab_assignment($1, $2, $3, null, false) as id', [labAct, p1.id, hour(30)]);
  const resourceId = (await one(t, 'select public.new_resource($1, $2, null, $3) as id', [c.courseId, unitId, 'Notes'])).id;
  await s.as(t, 'select public.set_resource_visible($1, true)', [resourceId]);
  const hiddenResource = (await one(t, 'select public.new_resource($1, $2, null, $3) as id', [c.courseId, unitId, 'Draft notes'])).id;

  const student = await enrollStudent(s, p1.code, 'p1');
  const otherPeriod = await enrollStudent(s, p2.code, 'p2');
  const t2 = await createTeacher(s, admin);
  const c2 = await createCourse(s, t2, 'Physics', ['P1']);
  const outsider = await enrollStudent(s, c2.periods[0].code, 'outside');
  return { t, c, unitId, labAct, resourceId, hiddenResource, student, otherPeriod, outsider };
}

const upcoming = (uid) =>
  s.as(uid, 'select kind, title, lab_id, unit_id from public.my_upcoming_work() order by opens_at').then((rows) =>
    rows.map((r) => [r.kind, r.title ?? r.lab_id]),
  );

test('scheduled practice and labs: title and date only, for the period they open in', async () => {
  const x = await setup();
  assert.deepEqual(await upcoming(x.student), [['practice', 'Later practice'], ['lab', 'titration']]);
  const [row] = await s.as(x.student, 'select * from public.my_upcoming_work() limit 1');
  assert.deepEqual(Object.keys(row).sort(), ['activity_id', 'course_id', 'item_position', 'kind', 'lab_id', 'opens_at', 'title', 'unit_id']);
  assert.deepEqual(await upcoming(x.otherPeriod), [], 'another period gets nothing');
  assert.deepEqual(await upcoming(x.outsider), [], 'another class gets nothing');
  assert.deepEqual(await upcoming(x.t), [], 'not for the teacher');
  // Still not readable as work before it opens.
  assert.deepEqual(await s.as(x.student, "select 1 from public.my_assignments where review_title = 'Later practice'"), []);
});

test('nothing scheduled in a hidden unit, or one whose date has not come', async () => {
  const x = await setup();
  await s.as(x.t, 'select public.set_unit_visibility($1, true, null)', [x.unitId]);
  assert.deepEqual(await upcoming(x.student), []);
  await s.as(x.t, 'select public.set_unit_visibility($1, false, $2)', [x.unitId, hour(48)]);
  assert.deepEqual(await upcoming(x.student), []);
  await s.as(x.t, 'select public.set_unit_visibility($1, false, null)', [x.unitId]);
  assert.equal((await upcoming(x.student)).length, 2);
});

test('a student marks a resource opened: their own record, only for one they can read', async () => {
  const x = await setup();
  const mine = (uid) => s.as(uid, 'select resource_id from public.resource_opens');
  assert.deepEqual(await mine(x.student), []);
  await s.as(x.student, 'select public.mark_resource_opened($1)', [x.resourceId]);
  await s.as(x.student, 'select public.mark_resource_opened($1)', [x.resourceId]);
  assert.deepEqual(await mine(x.student), [{ resource_id: x.resourceId }], 'once');
  assert.deepEqual(await mine(x.otherPeriod), [], 'nobody else sees it');
  assert.deepEqual(await mine(x.t), [], 'not even the teacher');

  await rejects(s.as(x.student, 'select public.mark_resource_opened($1)', [x.hiddenResource]), '42501');
  await rejects(s.as(x.outsider, 'select public.mark_resource_opened($1)', [x.resourceId]), '42501');
  await rejects(s.as(x.student, 'insert into public.resource_opens (student_id, resource_id) values ($1, $2)', [x.student, x.hiddenResource]), '42501');
  // The teacher opening their own resource records nothing.
  await s.as(x.t, 'select public.mark_resource_opened($1)', [x.resourceId]);
  assert.equal((await s.owner('select count(*)::int as n from public.resource_opens where resource_id = $1', [x.resourceId]))[0].n, 1);

  // A hidden unit: no longer readable, so no longer marked.
  await s.as(x.t, 'select public.set_unit_visibility($1, true, null)', [x.unitId]);
  await rejects(s.as(x.otherPeriod, 'select public.mark_resource_opened($1)', [x.resourceId]), '42501');
});
