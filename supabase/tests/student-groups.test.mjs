// Student groups (docs/some-students-design.md §4; migration 20270801120000):
// tables and teams the teacher makes, teams students pick, and lists only the
// teacher sees. Everything runs as the real roles.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createTeacher, enrollStudent, newId } from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('student-groups');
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

async function setup(names = ['ana', 'ben', 'cam', 'dee']) {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1', 'P2']);
  const st = [];
  for (const n of names) st.push(await enrollStudent(s, c.periods[0].code, n));
  return { t, c, p1: c.periods[0], p2: c.periods[1], st };
}
const newSet = async (x, name, kind, { see = kind !== 'list', size = kind === 'pick' ? 2 : null, until = kind === 'pick' ? at(day) : null, uid = x.t, id = null } = {}) =>
  (await one(uid, 'select public.save_group_set($1, $2, $3, $4, $5, $6, $7) as id', [x.c.courseId, id, name, kind, see, size, until])).id;
const save = (x, set, groups, { period = x.p1, uid = x.t, mixed = false } = {}) =>
  s.as(uid, 'select public.save_groups($1, $2, $3::jsonb, $4)', [set, period.id, JSON.stringify(groups), mixed]);
const onList = (x, set, students, on = true, period = x.p1) => s.as(x.t, 'select public.set_on_list($1, $2, $3, $4)', [set, period.id, students, on]);
const groups = async (x, set) =>
  (await s.as(x.t, `select g.id, g.name, coalesce(array_agg(m.student_id) filter (where m.student_id is not null), '{}') as students
     from public.student_groups g left join public.student_group_members m on m.group_id = g.id where g.set_id = $1 group by g.id order by g.position`, [set]));
const mine = async (uid) => (await one(uid, 'select public.my_groups() as r')).r;
const teams = async (uid, set) => (await one(uid, 'select public.pick_teams($1) as r', [set])).r;
const pick = async (uid, set, group = null, name = null) => (await one(uid, 'select public.pick_team($1, $2, $3) as r', [set, group, name])).r;

test('tables: a student sees who\'s in theirs, and nothing about the others', async () => {
  const x = await setup();
  const [a, b, c, d] = x.st;
  const set = await newSet(x, 'Lab tables', 'tables');
  await save(x, set, [{ id: null, name: 'Table 1', students: [a, b] }, { id: null, name: 'Table 2', students: [c] }]);
  const [g] = await mine(a);
  assert.deepEqual([g.name, g.group, g.members.map((m) => m.me)], ['Lab tables', 'Table 1', [true, false]]);
  assert.deepEqual(await mine(d), [], 'in no group');
  for (const table of ['student_group_sets', 'student_groups', 'student_group_members', 'student_keep_apart', 'student_past_partners']) {
    assert.deepEqual(await s.as(a, `select * from public.${table}`), [], table);
    await rejects(s.as(a, `delete from public.${table}`), '42501');
  }
  // Kept to the teacher: gone from the student's page.
  await newSet(x, 'Lab tables', 'tables', { id: set, see: false });
  assert.deepEqual(await mine(a), []);
});

test('saving a period\'s groups: ids are kept, one that\'s left out goes, a student is in one at most', async () => {
  const x = await setup();
  const [a, b, c] = x.st;
  const set = await newSet(x, 'Lab tables', 'tables');
  await save(x, set, [{ id: null, name: 'Table 1', students: [a, b] }, { id: null, name: 'Table 2', students: [c] }]);
  const [one1, two] = await groups(x, set);
  await save(x, set, [{ id: two.id, name: 'Window table', students: [c, a] }, { id: null, name: 'Table 3', students: [] }]);
  const now = await groups(x, set);
  assert.deepEqual(now.map((g) => [g.name, g.students.length]), [['Window table', 2], ['Table 3', 0]]);
  assert.equal(now[0].id, two.id);
  assert.ok(!now.some((g) => g.id === one1.id));
  await rejects(save(x, set, [{ id: null, name: 'A', students: [a] }, { id: null, name: 'B', students: [a] }]), '22023', /only be in one group/);
  await rejects(save(x, set, [{ id: null, name: ' ', students: [] }]), '22023', /name/);
  await rejects(save(x, set, [{ id: null, name: 'A', students: [a] }], { period: x.p2 }), '22023', /isn't in this period/);
  await rejects(save(x, set, [{ id: null, name: 'A', students: [newId()] }]), '22023');
  // Worked out from groups that have changed since: refused, so nobody's own pick is lost.
  const was = (groupsNow) => JSON.stringify(Object.fromEntries(groupsNow.flatMap((g) => g.students.map((id) => [id, g.id]))));
  const from = (w) => s.as(x.t, 'select public.save_groups($1, $2, $3::jsonb, false, $4::jsonb)', [set, x.p1.id, JSON.stringify(now), w]);
  await rejects(from('{}'), '55000', /changed groups just now/);
  await from(was(now));
});

test('a private list: students on it never find out, and one student can be on many', async () => {
  const x = await setup();
  const [a, b] = x.st;
  const reteach = await newSet(x, 'Reteach: moles', 'list');
  const more = await newSet(x, 'Challenge problems', 'list', { see: true });
  await onList(x, reteach, [a, b]);
  await onList(x, more, [a]);
  await onList(x, more, [a]);
  assert.deepEqual((await groups(x, reteach))[0].students.length, 2);
  assert.deepEqual((await groups(x, more))[0].students, [a]);
  assert.deepEqual(await mine(a), []);
  await rejects(teams(a, reteach), '42501');
  await rejects(pick(a, reteach, null, 'Us'), '42501');
  await rejects(newSet(x, 'Reteach: moles', 'tables', { id: reteach }), '22023', /only you see/);
  await onList(x, reteach, [b], false);
  assert.deepEqual((await groups(x, reteach))[0].students, [a]);
  // Moved to another period: still on the list there.
  await s.as(x.t, 'select public.move_student_period($1, $2, $3)', [a, x.p1.id, x.p2.id]);
  const rows = await s.as(x.t, 'select class_id from public.student_group_members where student_id = $1', [a]);
  assert.deepEqual(rows.map((r) => r.class_id), [x.p2.id, x.p2.id]);
});

test('a student who leaves the period leaves their table', async () => {
  const x = await setup();
  const [a, b] = x.st;
  const set = await newSet(x, 'Lab tables', 'tables');
  await save(x, set, [{ id: null, name: 'Table 1', students: [a, b] }]);
  await s.as(x.t, 'select public.remove_student($1, $2)', [x.p1.id, a]);
  assert.deepEqual((await groups(x, set))[0].students, [b]);
});

test('teams students pick: start one, join, switch, leave; never more than the size, never after the last day', async () => {
  const x = await setup();
  const [a, b, c, d] = x.st;
  const set = await newSet(x, 'Project teams', 'pick');
  let r = await pick(a, set, null, 'The Moles');
  assert.equal(r.teams.length, 1);
  assert.equal(r.mine, r.teams[0].id);
  const moles = r.mine;
  await pick(b, set, moles);
  await rejects(pick(c, set, moles), '55000', /full/);
  await rejects(pick(c, set, null, 'the moles'), '22023', /that name/);
  r = await pick(c, set, null, 'Atoms');
  const atoms = r.mine;
  r = await pick(b, set, atoms);
  assert.deepEqual(r.teams.map((t) => t.members.length), [1, 2]);
  r = await pick(b, set);
  assert.equal(r.mine, null);
  assert.deepEqual((await mine(b)).map((g) => [g.group, g.picking]), [[null, true]]);
  await rejects(pick(d, set, newId()), '22023', /gone/);
  await s.owner("update public.student_group_sets set pick_until = now() - interval '1 minute' where id = $1", [set]);
  await rejects(pick(d, set, moles), '55000', /passed/);
  assert.equal((await teams(d, set)).open, false);
  assert.deepEqual(await mine(d), []);
  // The teacher places whoever is left.
  await save(x, set, [{ id: moles, name: 'The Moles', students: [a, b] }, { id: atoms, name: 'Atoms', students: [c, d] }]);
  assert.equal((await mine(d))[0].group, 'Atoms');
});

test('the last spot goes to one student, even when two pick at once', async () => {
  const x = await setup();
  const [a, b, c] = x.st;
  const set = await newSet(x, 'Project teams', 'pick');
  const team = (await pick(a, set, null, 'Us')).mine;
  const other = await Session.open('student-groups-2');
  try {
    const results = await Promise.allSettled([pick(b, set, team), other.as(c, 'select public.pick_team($1, $2, null)', [set, team])]);
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal((await groups(x, set))[0].students.length, 2);
  } finally {
    await other.close();
  }
});

test('keep apart and past partners belong to the teacher', async () => {
  const x = await setup();
  const [a, b, c] = x.st;
  const apart = (on, uid = x.t, p = b, q = a) => s.as(uid, 'select public.set_keep_apart($1, $2, $3, $4)', [x.c.courseId, p, q, on]);
  await apart(true);
  await apart(true);
  assert.equal((await s.as(x.t, 'select * from public.student_keep_apart')).length, 1);
  await apart(false);
  assert.equal((await s.as(x.t, 'select * from public.student_keep_apart')).length, 0);
  await rejects(apart(true, x.t, a, a), '22023');
  await rejects(apart(true, a), '42501');
  const set = await newSet(x, 'Lab tables', 'tables');
  await save(x, set, [{ id: null, name: 'Table 1', students: [a, b] }]);
  await save(x, set, [{ id: null, name: 'Table 1', students: [a, c] }], { mixed: true });
  assert.deepEqual((await s.as(x.t, 'select student_a, student_b, times from public.student_past_partners')), [{ student_a: [a, b].sort()[0], student_b: [a, b].sort()[1], times: 1 }]);
});

test('another teacher and a student change nothing', async () => {
  const x = await setup();
  const [a] = x.st;
  const other = await createTeacher(s, admin);
  const set = await newSet(x, 'Lab tables', 'tables');
  for (const uid of [other, a]) {
    await rejects(newSet(x, 'Mine', 'tables', { uid }), '42501');
    await rejects(newSet(x, 'Mine', 'tables', { uid, id: set }), '42501');
    await rejects(save(x, set, [], { uid }), '42501');
    await rejects(s.as(uid, 'select public.delete_group_set($1)', [set]), '42501');
    await rejects(s.as(uid, 'select public.set_on_list($1, $2, $3, true)', [set, x.p1.id, [a]]), '42501');
  }
  assert.deepEqual(await s.as(other, 'select * from public.student_group_sets'), []);
  await s.as(x.t, 'select public.delete_group_set($1)', [set]);
  assert.deepEqual(await s.as(x.t, 'select * from public.student_group_sets'), []);
});

test('the Test student is in no group', async () => {
  const x = await setup();
  const me = (await one(x.t, 'select public.open_test_student($1) as r', [x.p1.id])).r.student_id;
  const set = await newSet(x, 'Project teams', 'pick');
  await rejects(save(x, set, [{ id: null, name: 'A', students: [me] }]), '22023');
  await rejects(pick(me, set, null, 'Mine'), '55000', /test student/);
  assert.equal((await teams(me, set)).open, true);
});
