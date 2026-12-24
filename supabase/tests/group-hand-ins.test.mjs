// One hand-in for a whole group (docs/some-students-design.md §5; migration
// 20270803120000). Everything runs as the real roles.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createTeacher, enrollStudent } from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('group-hand-ins');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const rejects = (promise, code, message) =>
  assert.rejects(promise, (e) => e.code === code && (!message || message.test(e.message)), `expected ${code} ${message ?? ''}`);
const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const at = (ms) => new Date(Date.now() + ms).toISOString();
const day = 24 * 3600_000;

async function addPage(uid, aid) {
  const path = `${uid}/${aid}/draft/${crypto.randomUUID()}.jpg`;
  await s.as(uid, "insert into storage.objects (bucket_id, name) values ('hand-ins', $1)", [path]);
  await s.as(uid, 'select public.add_hand_in_page($1, $2::jsonb)', [aid, JSON.stringify({
    path, kind: 'image', source: 'file', width: 1500, height: 2000, sharpness: 210, brightness: 160, bytes: 300000,
  })]);
  return path;
}
const press = async (uid, aid) => (await one(uid, 'select public.hand_in_work($1) as r', [aid])).r.version_id;
const handIn = async (uid, aid) => {
  await addPage(uid, aid);
  return press(uid, aid);
};
const saveSettings = (t, work, settings) => s.as(t, 'select public.save_hand_in($1, $2::jsonb) as r', [work, JSON.stringify(settings)]);
const saveGroups = (x, groups) => s.as(x.t, 'select public.save_groups($1, $2, $3::jsonb)', [x.set, x.p1.id, JSON.stringify(groups)]);
const mine = (uid, aid) => one(uid, 'select * from public.my_hand_ins where hand_in_assignment_id = $1', [aid]);
const group = async (uid, aid) => (await one(uid, 'select public.my_hand_in_group($1) as r', [aid])).r;
const grade = (x, version, total, note = '') => s.as(x.t, "select public.save_hand_in_grade($1, '[]'::jsonb, $2, $3)", [version, total, note]);
const own = (x, version, student, total) => s.as(x.t, 'select public.set_group_member_score($1, $2, $3)', [version, student, total]);
const pct = async (x, student) => {
  const [r] = await s.as(x.t, 'select grade_pct from public.hand_in_gradebook_cells where hand_in_assignment_id = $1 and student_id = $2', [x.aid, student]);
  return r?.grade_pct == null ? null : Number(r.grade_pct);
};
const toGrade = async (x) => (await s.as(x.t, 'select * from public.work_to_grade()')).map((r) => Object.values(r).filter((v) => typeof v === 'number'));

// Table 1: ana, ben, cam. dee is in no group. A hand-in of 10 points, one for each table.
async function setup() {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1', 'P2']);
  const p1 = c.periods[0];
  const st = [];
  for (const n of ['ana', 'ben', 'cam', 'dee']) st.push(await enrollStudent(s, p1.code, n));
  const [a, b, cam, d] = st;
  const set = (await one(t, "select public.save_group_set($1, null, 'Lab tables', 'tables', true, null, null) as id", [c.courseId])).id;
  const x = { t, c, p1, a, b, cam, d, set };
  await saveGroups(x, [{ id: null, name: 'Table 1', students: [a, b, cam] }, { id: null, name: 'Table 2', students: [] }]);
  const work = (await one(t, "select public.new_hand_in($1, null, null, 'Lab report') as id", [c.courseId])).id;
  await saveSettings(t, work, { group_set_id: set, points: 10 });
  const aid = (await one(t, 'select public.assign_hand_in($1, $2, $3, $4) as id', [work, p1.id, at(-day), at(day)])).id;
  return { ...x, work, aid };
}

test('one of the group hands in, and it counts for all of them', async () => {
  const x = await setup();
  assert.deepEqual((await group(x.b, x.aid)).members.map((m) => m.me), [true, false, false]);
  const path = await addPage(x.a, x.aid);
  const reads = async (uid) => (await one(uid, 'select count(*)::int as n from storage.objects where name = $1', [path])).n;
  assert.equal(await reads(x.b), 0, 'not before it\'s handed in');
  const v = await press(x.a, x.aid);
  for (const uid of [x.a, x.b, x.cam]) {
    const row = await mine(uid, x.aid);
    assert.deepEqual([row.status, row.version, row.page_count, row.late], ['handed_in', 1, 1, false]);
    assert.equal(await reads(uid), 1);
  }
  assert.equal((await mine(x.d, x.aid)).status, 'not_started');
  assert.equal(await reads(x.d), 0);
  const g = await group(x.b, x.aid);
  assert.deepEqual([g.group, g.by_me, g.handed_in_for], ['Table 1', false, 'Table 1']);
  assert.equal((await group(x.a, x.aid)).by_me, true);
  assert.deepEqual(await group(x.d, x.aid), { set: 'Lab tables' }, 'not in a group');
  // One thing to grade, whoever's it is.
  assert.equal((await toGrade(x))[0][0], 1);
  // The PDF is made once, for the source, and everyone in the group reads it.
  const copy = (await mine(x.b, x.aid)).version_id;
  assert.equal((await one(x.b, 'select public.begin_hand_in_stitch($1) as n', [copy])).n, null);
  assert.equal((await one(x.a, 'select public.begin_hand_in_stitch($1) as n', [v])).n, 1);
  const pdf = `${x.a}/${x.aid}/v1/handin-1.pdf`;
  await s.as(x.a, "insert into storage.objects (bucket_id, name) values ('hand-ins', $1)", [pdf]);
  await s.as(x.a, 'select public.finish_hand_in_stitch($1, true, $2, 10)', [v, pdf]);
  assert.deepEqual(await one(x.b, 'select stitch_status, pdf_path from public.hand_in_versions where id = $1', [copy]), { stitch_status: 'done', pdf_path: pdf });
  assert.equal((await one(x.b, 'select count(*)::int as n from storage.objects where name = $1', [pdf])).n, 1);
  assert.equal((await one(x.d, 'select count(*)::int as n from storage.objects where name = $1', [pdf])).n, 0);
});

test('anyone in the group can hand in a newer version, starting from the last one', async () => {
  const x = await setup();
  await handIn(x.a, x.aid);
  assert.equal((await one(x.b, 'select public.start_hand_in_again($1) as n', [x.aid])).n, 1);
  await addPage(x.b, x.aid);
  await press(x.b, x.aid);
  for (const uid of [x.a, x.b, x.cam]) {
    const row = await mine(uid, x.aid);
    assert.deepEqual([row.version, row.page_count, row.draft_pages], [2, 2, 0]);
  }
  assert.equal((await group(x.b, x.aid)).by_me, true);
  assert.equal((await group(x.a, x.aid)).by_me, false);
  assert.equal((await toGrade(x))[0][0], 1);
});

test('the group\'s score is everyone\'s; one student can have their own, and go back to the group\'s', async () => {
  const x = await setup();
  const v = await handIn(x.a, x.aid);
  await rejects(own(x, v, x.b, 5), '55000', /score the group first/);
  await grade(x, v, 8, 'Nice');
  assert.deepEqual([await pct(x, x.a), await pct(x, x.b), await pct(x, x.cam)], [80, 80, 80]);
  assert.deepEqual(await toGrade(x), []);
  await own(x, v, x.b, 6);
  await own(x, v, x.a, 10);
  assert.deepEqual([await pct(x, x.a), await pct(x, x.b), await pct(x, x.cam)], [100, 60, 80]);
  // The group's changes; their own don't. Also when the group's is the same as someone's own.
  await grade(x, v, 6);
  assert.deepEqual([await pct(x, x.a), await pct(x, x.b), await pct(x, x.cam)], [100, 60, 60]);
  await own(x, v, x.a, null);
  assert.equal(await pct(x, x.a), 60);
  await rejects(own(x, v, x.b, 11), '22023', /between 0 and 10/);
  await rejects(own(x, v, x.d, 5), '42501');
  await rejects(s.as(x.a, 'select public.set_group_member_score($1, $2, 10)', [v, x.a]), '42501');
  const other = await createTeacher(s, admin);
  await rejects(s.as(other, 'select public.set_group_member_score($1, $2, 10)', [v, x.a]), '42501');
});

test('students read their own score, and the comments on the group\'s pages', async () => {
  const x = await setup();
  const v = await handIn(x.a, x.aid);
  await s.as(x.t, "select public.save_hand_in_mark($1, $2, 1, 'comment', 'red', '{\"x\":0.5,\"y\":0.5}'::jsonb, 'Show units', 1)", [v, crypto.randomUUID()]);
  await grade(x, v, 8, 'Good work');
  await own(x, v, x.b, 7);
  await s.as(x.t, "select public.release_results('handin', $1)", [x.aid]).catch(() => s.owner('update public.hand_in_assignments set results_released_at = now() where id = $1', [x.aid]));
  const feedback = async (uid) => (await one(uid, 'select public.my_hand_in_feedback($1) as r', [x.aid])).r[0];
  for (const [uid, total] of [[x.a, 8], [x.b, 7], [x.cam, 8]]) {
    const f = await feedback(uid);
    assert.deepEqual([f.released, Number(f.total), f.note, f.marks.map((m) => m.body)], [true, total, 'Good work', ['Show units']]);
  }
});

test('a group\'s rubric: every row first, the teacher\'s own final score, and one student\'s own', async () => {
  const x = await setup();
  const row = (title, points) => ({ title, desc: '', kind: 'levels', points, levels: [{ name: 'Full', min: points, max: points, desc: '' }, { name: 'None', min: 0, max: 0, desc: '' }] });
  const rubric = (...rows) => ({ name: 'Lab report', scoring: 'points', order: 'high', range: false, rows });
  const rows = [row('Question', 4), row('Data', 6)];
  await saveSettings(x.t, x.work, { rubric_use: { rubric: rubric(...rows) } });
  const v = await handIn(x.a, x.aid);
  const score = (version, points, total) => s.as(x.t, "select public.grade_hand_in($1, $2::jsonb, '[]'::jsonb, $3, '')", [version, JSON.stringify(points), total]);
  const all = async () => [await pct(x, x.a), await pct(x, x.b), await pct(x, x.cam)];
  // A row left: nobody has a score yet, and the final score waits.
  await score(v, [4, null], 9);
  assert.deepEqual(await all(), [null, null, null]);
  await rejects(own(x, v, x.b, 5), '55000', /score the group first/);
  // Every row, and a final score of the teacher's own: the whole group's.
  await score(v, [4, 0], 9);
  assert.deepEqual(await all(), [90, 90, 90]);
  await own(x, v, x.b, 6);
  assert.deepEqual(await all(), [90, 60, 90]);
  // Back to what the rubric gives, through a teammate's copy.
  const [{ id: copy }] = await s.as(x.t, 'select id from public.hand_in_versions where student_id = $1', [x.cam]);
  await score(copy, [4, 0], 4);
  assert.deepEqual(await all(), [40, 60, 40]);
  await s.owner('update public.hand_in_assignments set results_released_at = now() where id = $1', [x.aid]).catch(() => {});
  const [f] = (await one(x.b, 'select public.my_hand_in_feedback($1) as r', [x.aid])).r;
  assert.deepEqual([Number(f.total), f.detail.earned.slice(0, 2)], [6, [4, 0]]);
  // A row cleared: not graded again, for anyone, until it has a score.
  await score(v, [4, null], null);
  assert.deepEqual(await all(), [null, null, null]);
  await score(v, [4, 0], 4);
  assert.deepEqual(await all(), [40, 60, 40]);
  // Graded again out of 20: scores stand until it's done, and Ben's 6 of 10 is then 12 of 20.
  await saveSettings(x.t, x.work, { rubric_use: { rubric: rubric(row('Method', 10), ...rows), regrade: 'redo' } });
  assert.deepEqual(await all(), [40, 60, 40]);
  await score(v, [10, 4, null], null);
  assert.deepEqual(await all(), [40, 60, 40]);
  await score(v, [10, 4, 6], 20);
  assert.deepEqual(await all(), [100, 60, 100]);
  // Back to the first rubric and forth, with nothing graded in between: nothing moves.
  await saveSettings(x.t, x.work, { rubric_use: { rubric: rubric(...rows), regrade: 'keep' } });
  await saveSettings(x.t, x.work, { rubric_use: { rubric: rubric(row('Method', 10), ...rows), regrade: 'keep' } });
  assert.deepEqual(await all(), [100, 60, 100]);
});

test('scoring through anyone\'s copy scores the group', async () => {
  const x = await setup();
  await handIn(x.a, x.aid);
  const [{ id: copy }] = await s.as(x.t, 'select id from public.hand_in_versions where student_id = $1', [x.b]);
  await grade(x, copy, 9);
  assert.deepEqual([await pct(x, x.a), await pct(x, x.b), await pct(x, x.cam)], [90, 90, 90]);
});

test('groups can change until someone hands in; after that this work keeps the group it had', async () => {
  const x = await setup();
  await saveGroups(x, [{ id: null, name: 'Window', students: [x.a, x.d] }, { id: null, name: 'Door', students: [x.b] }]);
  await handIn(x.a, x.aid);
  assert.equal((await mine(x.d, x.aid)).status, 'handed_in');
  assert.equal((await mine(x.b, x.aid)).status, 'not_started');
  await saveGroups(x, [{ id: null, name: 'Everyone', students: [x.a, x.b, x.d, x.cam] }]);
  assert.deepEqual([(await group(x.a, x.aid)).group, (await group(x.a, x.aid)).members.length], ['Window', 2]);
  await handIn(x.b, x.aid);
  assert.equal((await mine(x.a, x.aid)).version, 1, 'Door handed in, not Window');
  assert.equal((await mine(x.cam, x.aid)).status, 'not_started');
});

test('a teammate who wasn\'t given the work, or was excused, or left', async () => {
  const x = await setup();
  await s.as(x.t, "select public.change_who_gets_it('handin', $1, $2, false, false)", [x.aid, [x.b]]);
  const v = await handIn(x.a, x.aid);
  assert.equal((await one(x.t, 'select count(*)::int as n from public.hand_in_versions where student_id = $1', [x.b])).n, 0);
  assert.equal((await group(x.a, x.aid)).members.length, 2);
  await grade(x, v, 8);
  // "Wasn't there": out of the grade, and back with the group's score.
  const [{ activity_id: act }] = await s.as(x.t, 'select activity_id from public.hand_in_cells where hand_in_assignment_id = $1 limit 1', [x.aid]);
  await s.as(x.t, 'select public.set_work_excused($1, $2, true)', [act, x.cam]);
  assert.equal((await one(x.t, 'select status from public.hand_in_cells where hand_in_assignment_id = $1 and student_id = $2', [x.aid, x.cam])).status, 'excused');
  await s.as(x.t, 'select public.set_work_excused($1, $2, false)', [act, x.cam]);
  assert.equal(await pct(x, x.cam), 80);
});

test('a hand-in uses tables or teams of its own class, never a list', async () => {
  const x = await setup();
  const list = (await one(x.t, "select public.save_group_set($1, null, 'Reteach', 'list', false, null, null) as id", [x.c.courseId])).id;
  const other = await setup();
  await rejects(saveSettings(x.t, x.work, { group_set_id: list }), '22023', /groups are gone/);
  await rejects(saveSettings(x.t, x.work, { group_set_id: other.set }), '22023', /groups are gone/);
  await rejects(s.as(x.t, 'select public.delete_group_set($1)', [x.set]), '23503', /Lab report/);
  await saveSettings(x.t, x.work, { group_set_id: null });
  assert.equal(await group(x.a, x.aid), null);
  await handIn(x.a, x.aid);
  assert.equal((await mine(x.b, x.aid)).status, 'not_started');
  await s.as(x.t, 'select public.delete_group_set($1)', [x.set]);
  assert.deepEqual(await s.as(x.a, 'select * from public.hand_in_groups'), []);
});

test('two in a group pressing Hand in at once: both are kept, one is the newest', async () => {
  const x = await setup();
  await addPage(x.a, x.aid);
  await addPage(x.b, x.aid);
  const two = await Session.open('group-hand-ins-2');
  try {
    await Promise.all([press(x.a, x.aid), two.as(x.b, 'select public.hand_in_work($1)', [x.aid])]);
  } finally {
    await two.close();
  }
  for (const uid of [x.a, x.b, x.cam]) assert.equal((await mine(uid, x.aid)).version, 2);
});
