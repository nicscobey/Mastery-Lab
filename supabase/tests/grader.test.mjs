// The grader (docs/hand-in-grader-calendar-design.md, Part 2; queue G1):
// scores, notes, marks and saved comments; what reaches the gradebook (late
// policy, newest graded version); and when students see it. Run as the real
// roles: a student can't read marks, notes or scores before they're shown,
// and can't write marks; another class's teacher can't read or write.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createTeacher, enrollStudent } from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('grader');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const rejects = (promise, code) => assert.rejects(promise, (e) => e.code === code, `expected ${code}`);
const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const hour = 3600_000;
const at = (ms) => new Date(Date.now() + ms).toISOString();

// A hand-in (12 points: rubric 4 + 8) assigned to Period 1, due in a day;
// Ana has handed in 2 pages; Ben is in Period 1 too.
async function setup() {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chemistry', ['Period 1', 'Period 2']);
  const [p1] = c.periods;
  const { id: unit } = await one(t, 'select public.create_unit($1, $2) as id', [c.courseId, 'Unit 1']);
  const { id: item } = await one(t, 'select public.new_hand_in($1, $2, null, $3) as id', [c.courseId, unit, 'Lab write-up']);
  await s.as(t, 'select public.save_hand_in($1, $2::jsonb)', [item, JSON.stringify({ rubric: [{ title: 'Setup', points: 4 }, { title: 'Answer', points: 8 }] })]);
  const { id: aid } = await one(t, 'select public.assign_hand_in($1, $2, $3, $4) as id', [item, p1.id, at(-hour), at(24 * hour)]);
  const a = await enrollStudent(s, p1.code, 'ana');
  const b = await enrollStudent(s, p1.code, 'ben');
  const v1 = await handIn(a, aid, 2);
  return { t, c, p1, unit, item, aid, a, b, v1 };
}

async function handIn(uid, aid, pages = 1) {
  for (let i = 0; i < pages; i++) {
    const path = `${uid}/${aid}/draft/${crypto.randomUUID()}.jpg`;
    await s.as(uid, "insert into storage.objects (bucket_id, name) values ('hand-ins', $1)", [path]);
    await s.as(uid, 'select public.add_hand_in_page($1, $2::jsonb)', [aid, JSON.stringify({
      path, kind: 'image', source: 'file', width: 1500, height: 2000, sharpness: 210, brightness: 160, bytes: 300000,
    })]);
  }
  return (await one(uid, 'select public.hand_in_work($1) as r', [aid])).r.version_id;
}

const grade = (uid, version, points, total, note = '') =>
  s.as(uid, 'select public.save_hand_in_grade($1, $2::jsonb, $3, $4) as r', [version, JSON.stringify(points), total, note]);
const mark = (uid, version, extra = {}) => {
  const m = { id: crypto.randomUUID(), page: 1, kind: 'comment', color: 'red', shape: { x: 0.4, y: 0.25 }, body: 'Units?', number: 1, ...extra };
  return s.as(uid, 'select public.save_hand_in_mark($1, $2, $3, $4, $5, $6::jsonb, $7, $8)', [
    version, m.id, m.page, m.kind, m.color, JSON.stringify(m.shape), m.body, m.number,
  ]).then(() => m);
};
const cell = async (t, aid, student) =>
  one(t, 'select * from public.hand_in_gradebook_cells where hand_in_assignment_id = $1 and student_id = $2', [aid, student]);
const feedback = async (uid, aid) => (await one(uid, 'select public.my_hand_in_feedback($1) as r', [aid])).r;

test('the teacher scores by rubric rows or one total, with a note; bad scores say what to fix', async () => {
  const x = await setup();
  const r = (await grade(x.t, x.v1, [3, 7.5], 10.5, 'Good work.'))[0].r;
  assert.ok(r.graded_at && r.updated_at);
  const row = await one(x.t, 'select rubric_points, total, note from public.hand_in_grades where version_id = $1', [x.v1]);
  assert.deepEqual({ ...row, total: Number(row.total) }, { rubric_points: [3, 7.5], total: 10.5, note: 'Good work.' });
  // Rows can be left out; the total is the teacher's.
  await grade(x.t, x.v1, [null, 8], 9);
  // A note before a score: not graded yet.
  const v2b = (await grade(x.t, await handIn(x.b, x.aid), [], null, 'Page 2 is missing.'))[0].r;
  assert.equal(v2b.graded_at, null);
  for (const [points, total] of [[[5, 0], 5], [[-1, 0], 0], [[1], 1], [[1, 2, 3], 6], [[], 12.5], [[], -1]]) {
    await rejects(grade(x.t, x.v1, points, total), '22023');
  }
  await rejects(grade(x.t, x.v1, [], 5, 'x'.repeat(5001)), '22023');
});

test('marks save by page and position, change and undo; saved comments are the teacher\'s own', async () => {
  const x = await setup();
  const pin = await mark(x.t, x.v1);
  await mark(x.t, x.v1, { id: pin.id, body: 'Units? (g/mol)' });
  const box = await mark(x.t, x.v1, { kind: 'box', color: 'blue', page: 2, shape: { x: 0.1, y: 0.1, w: 0.5, h: 0.2 }, body: '', number: null });
  await mark(x.t, x.v1, { kind: 'draw', color: 'green', shape: { points: [[0.1, 0.1], [0.2, 0.25], [0.3, 0.2]], width: 0.004 }, body: '', number: null });
  const marks = await s.as(x.t, 'select kind, page, body, number from public.hand_in_marks where version_id = $1 order by created_at', [x.v1]);
  assert.deepEqual(marks.map((m) => [m.kind, m.page, m.number]), [['comment', 1, 1], ['box', 2, null], ['draw', 1, null]]);
  assert.equal(marks[0].body, 'Units? (g/mol)');
  // Undo: remove, then remove again (already gone) is fine.
  await s.as(x.t, 'select public.remove_hand_in_mark($1)', [box.id]);
  await s.as(x.t, 'select public.remove_hand_in_mark($1)', [box.id]);
  // Off the page, a page the version doesn't have, unknown tools are refused.
  await rejects(mark(x.t, x.v1, { shape: { x: 1.5, y: 0.2 } }), '22023');
  await rejects(mark(x.t, x.v1, { page: 3 }), '22023');
  await rejects(mark(x.t, x.v1, { kind: 'arrow' }), '22023');
  await rejects(mark(x.t, x.v1, { color: 'pink' }), '22023');
  // A mark id belongs to one version.
  const vb = await handIn(x.b, x.aid);
  await rejects(mark(x.t, vb, { id: pin.id }), '42501');

  // Saved comments: trimmed, no duplicates, the teacher's own.
  const id1 = (await one(x.t, "select public.save_teacher_comment('  Show units.  ') as id")).id;
  const id2 = (await one(x.t, "select public.save_teacher_comment('Show units.') as id")).id;
  assert.equal(id1, id2);
  const stranger = await createTeacher(s, admin);
  assert.equal((await s.as(stranger, 'select * from public.teacher_saved_comments')).length, 0);
  await s.as(stranger, 'select public.remove_teacher_comment($1)', [id1]);
  assert.equal((await s.as(x.t, 'select * from public.teacher_saved_comments')).length, 1);
  await rejects(s.as(x.a, "select public.save_teacher_comment('Hi')"), '42501');
});

test('a student can\'t read marks, notes or scores before they\'re shown, and can\'t write marks', async () => {
  const x = await setup();
  await s.as(x.t, "select public.save_hand_in_results_release($1, 'manual')", [x.item]);
  await mark(x.t, x.v1);
  await grade(x.t, x.v1, [4, 8], 12, 'Great.');
  // Tables: nothing, ever (only the teacher of the period reads them).
  for (const table of ['hand_in_grades', 'hand_in_marks', 'teacher_saved_comments']) {
    assert.equal((await s.as(x.a, `select * from public.${table}`)).length, 0, table);
  }
  // The feedback function: the version, nothing more, until shown.
  assert.deepEqual(await feedback(x.a, x.aid), [{ version_id: x.v1, version: 1, released: false }]);
  // Students can't write marks, scores or release.
  await rejects(mark(x.a, x.v1), '42501');
  await rejects(grade(x.a, x.v1, [4, 8], 12), '42501');
  await rejects(s.as(x.a, 'select public.release_hand_in_results($1)', [x.aid]), '42501');
  await rejects(s.as(x.a, 'insert into public.hand_in_marks (id, version_id, class_id, teacher_id, student_id, page, kind, color, shape) values ($1, $2, $3, $4, $5, 1, $6, $7, $8::jsonb)',
    [crypto.randomUUID(), x.v1, x.p1.id, x.t, x.a, 'comment', 'red', '{}']), '42501');

  // Shown: score, rubric rows, note and marks, for her own work only.
  await s.as(x.t, 'select public.release_hand_in_results($1)', [x.aid]);
  const [f] = await feedback(x.a, x.aid);
  assert.equal(f.released, true);
  assert.equal(Number(f.total), 12);
  assert.deepEqual(f.rubric.map((r) => [r.title, Number(r.points), Number(r.earned)]), [['Setup', 4, 4], ['Answer', 8, 8]]);
  assert.equal(f.note, 'Great.');
  assert.equal(f.marks.length, 1);
  assert.deepEqual(await feedback(x.b, x.aid), []);
});

test('"When do students see scores?": as soon as it\'s graded, after the last time to hand in, or when shown', async () => {
  const x = await setup();
  await grade(x.t, x.v1, [4, 6], 10);
  // The class's test setting (Right after they submit) means as soon as it's graded.
  assert.equal((await feedback(x.a, x.aid))[0].released, true);
  // Not graded: nothing to show.
  await grade(x.t, x.v1, [], null);
  assert.equal((await feedback(x.a, x.aid))[0].released, false);
  await grade(x.t, x.v1, [4, 6], 10);
  // After the last time to hand in (here: the due time, a day off).
  assert.equal((await one(x.t, "select public.save_hand_in_results_release($1, 'after_close') as v", [x.item])).v, 'after_close');
  assert.equal((await feedback(x.a, x.aid))[0].released, false);
  await s.owner('update public.hand_in_assignments set opens_at = $2, due_at = $3 where id = $1', [x.aid, at(-3 * hour), at(-hour)]);
  assert.equal((await feedback(x.a, x.aid))[0].released, true);
  // Null goes back to the class's setting.
  await s.as(x.t, 'select public.save_course_defaults($1, $2, $3::jsonb)', [x.c.courseId, 'assessment', JSON.stringify({ results_release: 'manual' })]);
  assert.equal((await one(x.t, 'select public.save_hand_in_results_release($1, null) as v', [x.item])).v, 'manual');
  assert.equal((await feedback(x.a, x.aid))[0].released, false);
  await rejects(s.as(x.t, "select public.save_hand_in_results_release($1, 'later')", [x.item]), '22023');
});

test('another class\'s teacher can\'t read or write grades, marks or the gradebook', async () => {
  const x = await setup();
  await grade(x.t, x.v1, [4, 6], 10, 'Note');
  await mark(x.t, x.v1);
  const stranger = await createTeacher(s, admin);
  for (const table of ['hand_in_grades', 'hand_in_marks', 'hand_in_gradebook_cells']) {
    assert.equal((await s.as(stranger, `select * from public.${table}`)).length, 0, table);
  }
  await rejects(grade(stranger, x.v1, [1, 0], 1), '42501');
  await rejects(mark(stranger, x.v1), '42501');
  const own = (await s.as(x.t, 'select id from public.hand_in_marks where version_id = $1', [x.v1]))[0].id;
  await rejects(s.as(stranger, 'select public.remove_hand_in_mark($1)', [own]), '42501');
  await rejects(s.as(stranger, 'select public.release_hand_in_results($1)', [x.aid]), '42501');
  await rejects(s.as(stranger, "select public.save_hand_in_results_release($1, 'manual')", [x.item]), '42501');
  await rejects(s.as(stranger, "select public.set_late_waiver('handin', $1, $2, true)", [x.aid, x.a]), '42501');
});

test('the gradebook: to grade, graded, a newer version only once graded, late with the policy, missing', async () => {
  const x = await setup();
  let c = await cell(x.t, x.aid, x.a);
  assert.deepEqual([c.status, c.to_grade, c.grade_pct], ['score_pending', true, null]);
  assert.equal((await cell(x.t, x.aid, x.b)).status, 'not_started');
  await grade(x.t, x.v1, [4, 5], 9);
  c = await cell(x.t, x.aid, x.a);
  assert.deepEqual([c.status, c.to_grade, Number(c.grade_pct), Number(c.points_earned)], ['graded', false, 75, 9]);

  // Hand in again: the old score stays until the new version is graded.
  await one(x.a, 'select public.start_hand_in_again($1)', [x.aid]);
  const v2 = (await one(x.a, 'select public.hand_in_work($1) as r', [x.aid])).r.version_id;
  c = await cell(x.t, x.aid, x.a);
  assert.deepEqual([c.version, c.graded_version, c.to_grade, Number(c.grade_pct)], [2, 1, true, 75]);
  await grade(x.t, v2, [4, 8], 12);
  c = await cell(x.t, x.aid, x.a);
  assert.deepEqual([c.graded_version, c.to_grade, Number(c.grade_pct)], [2, false, 100]);

  // Late: 10% a day off with the policy; waived, none; missing gets the policy's grade.
  await s.as(x.t, 'select public.save_late_policy_draft($1, $2::jsonb)', [x.c.courseId, JSON.stringify({
    missing_on: true, missing_percent: 40, late_on: true, late_percent: 10, late_interval: 'day', lowest_percent: 0,
  })]);
  await s.as(x.t, 'select public.apply_late_policy($1)', [x.c.courseId]);
  // Both joined before it opened (the gradebook counts students in the period while it was open).
  await s.owner(`alter table public.class_enrollment_events disable trigger class_enrollment_events_append_only;
                 update public.class_enrollment_events set occurred_at = now() - interval '60 hours' where class_id = '${x.p1.id}';
                 alter table public.class_enrollment_events enable trigger class_enrollment_events_append_only;`);
  await s.owner('update public.hand_in_assignments set opens_at = $2, due_at = $3 where id = $1', [x.aid, at(-50 * hour), at(-30 * hour)]);
  c = await cell(x.t, x.aid, x.b);
  assert.deepEqual([c.status, Number(c.grade_pct), c.late_policy_status], ['missing', 40, 'missing']);
  const vb = await handIn(x.b, x.aid);
  c = await cell(x.t, x.aid, x.b);
  assert.deepEqual([c.status, c.grade_pct], ['late_score_pending', null]);
  await grade(x.t, vb, [4, 8], 12);
  c = await cell(x.t, x.aid, x.b);
  // 30 hours late: 2 days, 20 off.
  assert.deepEqual([c.status, Number(c.grade_pct), Number(c.late_deduction), c.late_policy_status], ['late', 80, 20, 'late']);
  await s.as(x.t, "select public.set_late_waiver('handin', $1, $2, true)", [x.aid, x.b]);
  c = await cell(x.t, x.aid, x.b);
  assert.deepEqual([Number(c.grade_pct), Number(c.late_deduction), c.late_waived], [100, 0, true]);
  // The class's grade list counts it (Apply preview and sync).
  const sync = await s.as(x.t, "select * from public.grade_sync_states where kind = 'handin' and item_id = $1 order by student_id", [x.aid]);
  assert.equal(sync.length, 2);
  // Students can't read the gradebook rows.
  assert.equal((await s.as(x.a, 'select * from public.hand_in_gradebook_cells')).length, 0);
});
