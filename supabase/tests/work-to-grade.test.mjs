// "Needs grading" (migration 20270310120000; docs/review/needs-grading.md):
// what counts, that it's exactly what Grades calls Needs grading, and who can
// ask. Everything runs as the real roles.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createTeacher, enrollStudent } from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('work-to-grade');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const hour = 3600_000;
const at = (ms) => new Date(Date.now() + ms).toISOString();

async function setup() {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chemistry', ['Period 1', 'Period 2']);
  const [p1, p2] = c.periods;
  const { id: item } = await one(t, "select public.new_hand_in($1, null, null, 'Write-up') as id", [c.courseId]);
  await s.as(t, 'select public.save_hand_in($1, $2::jsonb)', [item, JSON.stringify({ points: 10 })]);
  const assign = async (p) => (await one(t, 'select public.assign_hand_in($1, $2, $3, $4) as id', [item, p.id, at(-hour), at(24 * hour)])).id;
  const a1 = await assign(p1);
  const a2 = await assign(p2);
  const ana = await enrollStudent(s, p1.code, 'ana');
  const ben = await enrollStudent(s, p1.code, 'ben');
  const cam = await enrollStudent(s, p2.code, 'cam');
  return { t, c, p1, p2, item, a1, a2, ana, ben, cam };
}

async function handIn(uid, aid) {
  const path = `${uid}/${aid}/draft/${crypto.randomUUID()}.jpg`;
  await s.as(uid, "insert into storage.objects (bucket_id, name) values ('hand-ins', $1)", [path]);
  await s.as(uid, 'select public.add_hand_in_page($1, $2::jsonb)', [aid, JSON.stringify({
    path, kind: 'image', source: 'file', width: 1500, height: 2000, sharpness: 210, brightness: 160, bytes: 300000,
  })]);
  return (await one(uid, 'select public.hand_in_work($1) as r', [aid])).r.version_id;
}
const grade = (t, version, total) => s.as(t, "select public.save_hand_in_grade($1, '[]'::jsonb, $2, 'Note')", [version, total]);

/** [period, waiting, late, again] in period order, after checking it matches Grades. */
async function queue(t) {
  const rows = await s.as(t, 'select * from public.work_to_grade()');
  const cells = await s.as(t,
    "select class_id, count(*)::int as n from public.hand_in_gradebook_cells where to_grade and live and enrollment_status = 'active' group by class_id");
  assert.deepEqual(
    new Map(rows.map((r) => [r.class_id, r.waiting]).sort()), new Map(cells.map((r) => [r.class_id, r.n]).sort()), 'the same as Grades');
  return rows.map((r) => [r.period, r.waiting, r.late, r.again]).sort();
}

test('counts the newest version of each student until it has a score; a note alone is not a score', async () => {
  const x = await setup();
  assert.deepEqual(await queue(x.t), []);
  const v1 = await handIn(x.ana, x.a1);
  const vb = await handIn(x.ben, x.a1);
  await handIn(x.cam, x.a2);
  assert.deepEqual(await queue(x.t), [['Period 1', 2, 0, 0], ['Period 2', 1, 0, 0]]);
  const [row] = (await s.as(x.t, 'select * from public.work_to_grade()')).filter((r) => r.class_id === x.p1.id);
  assert.deepEqual([row.course_id, row.course_name, row.hand_in_id, row.title], [x.c.courseId, 'Chemistry', x.item, 'Write-up']);
  await grade(x.t, vb, null);
  assert.equal((await queue(x.t))[0][1], 2, 'a note without a score');
  await grade(x.t, v1, 8);
  assert.deepEqual(await queue(x.t), [['Period 1', 1, 0, 0], ['Period 2', 1, 0, 0]]);
  // Handed in again after a score: waits once more, and says so.
  await s.as(x.ana, 'select public.start_hand_in_again($1)', [x.a1]);
  await handIn(x.ana, x.a1);
  assert.deepEqual((await queue(x.t))[0], ['Period 1', 2, 0, 1]);
  await grade(x.t, vb, 0);
  assert.deepEqual((await queue(x.t))[0], ['Period 1', 1, 0, 1], 'zero is a score');
});

test('late work is counted as late; excused, removed and archived work is not counted', async () => {
  const x = await setup();
  await s.as(x.t, 'select public.update_hand_in_assignment($1, $2, $3)', [x.a1, at(-3 * hour), at(1200)]);
  await new Promise((r) => setTimeout(r, 1500)); // in the period before it was due
  await handIn(x.ana, x.a1);
  await handIn(x.ben, x.a1);
  await handIn(x.cam, x.a2);
  const [{ n: late }] = await s.owner('select count(*)::int as n from public.hand_in_versions where assignment_id = $1 and late', [x.a1]);
  assert.deepEqual((await queue(x.t))[0], ['Period 1', 2, late, 0]);
  assert.equal(late, 2);

  const { id: activity } = (await s.owner('select id from public.activities where hand_in_id = $1', [x.item]))[0];
  await s.as(x.t, 'select public.set_work_excused($1, $2, true)', [activity, x.ana]);
  assert.equal((await queue(x.t))[0][1], 1, 'excused');
  await s.as(x.t, 'select public.set_work_excused($1, $2, false)', [activity, x.ana]);
  await s.as(x.t, 'select public.remove_student($1, $2)', [x.p1.id, x.ben]);
  assert.equal((await queue(x.t))[0][1], 1, 'removed');
  await s.as(x.t, 'select public.set_hand_in_assignment_archived($1, true)', [x.a2]);
  assert.deepEqual((await queue(x.t)).map((r) => r[0]), ['Period 1']);
  await s.as(x.t, 'select public.set_hand_in_archived($1, true)', [x.item]);
  assert.deepEqual(await queue(x.t), []);
});

test('the Test student never counts, even when a page asks to see them', async () => {
  const x = await setup();
  await handIn(x.ana, x.a1);
  await s.as(x.t, 'select public.open_test_student($1)', [x.p1.id]);
  const [{ student_id: me }] = await s.owner('select student_id from public.test_students where class_id = $1', [x.p1.id]);
  await handIn(me, x.a1);
  assert.deepEqual(await queue(x.t), [['Period 1', 1, 0, 0]]);
});

test('only a teacher, and only their own', async () => {
  const x = await setup();
  await handIn(x.ana, x.a1);
  const stranger = await createTeacher(s, admin);
  assert.deepEqual(await s.as(stranger, 'select * from public.work_to_grade()'), []);
  await assert.rejects(s.as(x.ana, 'select * from public.work_to_grade()'), (e) => e.code === '42501');
});
