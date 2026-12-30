// The dissection table's labs (20271214180000, 20271214190000, 20271214200000, 20271214210000, 20271214220000, 20271214234500): saved, handed in and scored
// as any lab, with nothing hidden to draw. Run as the student.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { Session } from './lib/db.mjs';
import { createAdmin, createClass, createTeacher, createUser } from './lib/fixtures.mjs';

let s;
let admin;
const KEY_ID = 72;
const KEY = crypto.randomBytes(32);
const LABS = ['dissection-abs', 'dissection-arm', 'dissection-forearm', 'dissection-thigh', 'dissection-leg', 'dissection-arm-bones', 'dissection-leg-bones', 'dissection-trunk-bones', 'dissection-skull-bones'];
before(async () => {
  s = await Session.open('dissections');
  admin = await createAdmin(s);
  await s.owner('insert into private.lab_signing_keys (id, secret) values ($1, $2)', [KEY_ID, KEY]);
});
after(async () => {
  await s.close();
});
const rejects = (promise, code) => assert.rejects(promise, (e) => e.code === code);

async function labClass(lab = 'dissection-arm') {
  const teacher = await createTeacher(s, admin);
  const { classId, code } = await createClass(s, teacher, 'Anatomy');
  const student = await createUser(s, 'student');
  await s.as(student, 'select public.join_class($1)', [code]);
  const [{ course_id: courseId }] = await s.owner('select course_id from public.classes where id = $1', [classId]);
  const [{ id: activityId }] = await s.as(teacher, 'select public.add_lab_activity($1, null, $2) as id', [courseId, lab]);
  const [{ id }] = await s.as(teacher, "select public.create_lab_assignment($1, $2, now() - interval '1 hour', now() + interval '1 day', true) as id", [activityId, classId]);
  return { teacher, classId, courseId, student, id, lab };
}
const start = async (c, { uid = c.student, lab = c.lab, id = c.id, mode = 'guided', fresh = false } = {}) =>
  (await s.as(uid, `select public.start_lab_attempt($1, '1.0.0', $2, $3, $4) as r`, [lab, mode, fresh, id]))[0].r;
const secrets = (attempt) => s.owner('select 1 from public.lab_attempt_secrets where attempt_id = $1 union all select 1 from private.density_secrets where attempt_id = $1', [attempt]);

test('each region can be added, assigned and started, with nothing hidden to draw', async () => {
  for (const lab of LABS) {
    const r = await start(await labClass(lab));
    assert.equal(r.lab_id, lab);
    assert.equal(r.sim, null);
    assert.equal(r.unknown, null);
    assert.ok(!('lesson' in r));
    assert.deepEqual(await secrets(r.attempt_id), []);
  }
});

test('a region that isn’t ready can’t be added or started', async () => {
  const c = await labClass();
  for (const lab of ['dissection-heart', 'dissection-', 'dissection-arm ']) {
    await rejects(start(c, { lab }), '22023');
    await rejects(s.as(c.teacher, 'select public.add_lab_activity($1, null, $2)', [c.courseId, lab]), '22023');
  }
});

test('only the region that was assigned, by a student in the class, in guided mode', async () => {
  const c = await labClass(), stranger = await createUser(s, 'student');
  await rejects(start(c, { lab: 'dissection-abs' }), '22023');
  await rejects(start(c, { mode: 'free_play' }), '22023');
  await rejects(start(c, { uid: stranger }), '42501');
  await rejects(start(c, { uid: c.teacher }), '42501');
});

test('a titration still gets its unknown', async () => {
  const c = await labClass('titration');
  const r = await start(c);
  assert.ok(Number(r.sim.c) >= 0.08);
  assert.equal((await secrets(r.attempt_id)).length, 1);
});

test('carrying on brings the same attempt back; handed in and scored, it’s in Grades', async () => {
  const c = await labClass(), first = await start(c);
  assert.equal((await start(c)).attempt_id, first.attempt_id);
  const id = first.attempt_id, trials = [{ layer: 'skin', opened: true, gave: [] }], answers = { 'origin:biceps': 'at coracoid' };
  await s.as(c.student, 'select public.hand_in_lab_attempt($1, $2, $3, $4::jsonb, $5::jsonb, $6::jsonb)', [id, 0, crypto.randomUUID(), '[]', JSON.stringify(trials), JSON.stringify(answers)]);
  const text = JSON.stringify({ total: 62, areas: [] });
  const sign = (key) => crypto.createHmac('sha256', key).update(`${id}:1.0.0:${text}`, 'utf8').digest('hex');
  // A score the student made up isn't taken.
  await assert.rejects(s.as(c.student, `select public.record_lab_score($1, '1.0.0', $2, $3, $4)`, [id, text, KEY_ID, sign(crypto.randomBytes(32))]));
  await s.as(c.student, `select public.record_lab_score($1, '1.0.0', $2, $3, $4)`, [id, text, KEY_ID, sign(KEY)]);
  const [cell] = await s.as(c.teacher, 'select best_pct, grade_pct, handed_in from public.lab_gradebook_cells where lab_assignment_id = $1 and student_id = $2', [c.id, c.student]);
  assert.equal(Number(cell.best_pct), 62);
  // The teacher reads it; another student doesn't.
  const [{ r }] = await s.as(c.teacher, 'select public.get_lab_attempt($1) as r', [id]);
  assert.deepEqual(r.answers, answers);
  assert.deepEqual(r.trials, trials);
  await assert.rejects(s.as(await createUser(s, 'student'), 'select public.get_lab_attempt($1)', [id]));
});

const list = (name, add = [], drop = []) => ({ list: name, add, drop });
const STANDARD = list('standard');
const save = (c, l, uid = c.teacher) => s.as(uid, 'select public.save_bone_list($1, $2::jsonb)', [c.courseId, l && JSON.stringify(l)]);
const startNow = async (c, fresh = false) => (await s.as(c.student, `select public.start_lab_attempt($1, '1.1.0', 'guided', $2, $3) as r`, [c.lab, fresh, c.id]))[0].r;
const next = async (c, uid = c.student) => (await s.as(uid, 'select public.lab_bone_list($1) as l', [c.id]))[0].l;

test('a bone lab uses the class’s list: Standard until the teacher picks one', async () => {
  const c = await labClass('dissection-skull-bones');
  assert.deepEqual(await next(c), STANDARD);
  const mine = list('essentials', ['nasal'], ['hip crest']);
  await save(c, mine);
  assert.deepEqual(await next(c), mine);
  assert.deepEqual((await startNow(c)).bone_list, mine);
});

test('an attempt keeps the list it was started with; a new one has the class’s list now', async () => {
  const c = await labClass('dissection-arm-bones');
  await save(c, list('essentials'));
  const first = await startNow(c);
  await save(c, list('extended'));
  // Carrying on, and its start card: still the first list.
  assert.deepEqual(await next(c), list('essentials'));
  const again = await startNow(c);
  assert.equal(again.attempt_id, first.attempt_id);
  assert.deepEqual(again.bone_list, list('essentials'));
  // Handed in, it's read with its own list, also by the teacher.
  const [{ r: done }] = await s.as(c.student, `select public.hand_in_lab_attempt($1, 0, $2, '[]'::jsonb, '[]'::jsonb, '{}'::jsonb) as r`, [first.attempt_id, crypto.randomUUID()]);
  assert.deepEqual(done.bone_list, list('essentials'));
  const [{ r: seen }] = await s.as(c.teacher, 'select public.get_lab_attempt($1) as r', [first.attempt_id]);
  assert.deepEqual(seen.bone_list, list('essentials'));
  assert.deepEqual(await next(c), list('extended'));
  const other = await startNow(c, true);
  assert.deepEqual(other.bone_list, list('extended'));
  await save(c, null);
  assert.deepEqual((await startNow(c, true)).bone_list, STANDARD);
  await assert.rejects(s.owner(`update public.lab_attempts set bone_list = $2::jsonb where student_id = $1 and status = 'in_progress'`, [c.student, JSON.stringify(list('essentials'))]), /keeps its bone list/);
});

test('muscles and other labs have no list; every new bone attempt has the class’s, whichever version is asked for', async () => {
  for (const lab of ['dissection-arm', 'titration']) assert.equal((await startNow(await labClass(lab))).bone_list, null);
  const c = await labClass('dissection-leg-bones');
  await save(c, list('essentials'));
  assert.deepEqual((await start(c)).bone_list, list('essentials'));
  assert.deepEqual((await start(c, { fresh: true })).bone_list, list('essentials'));
  assert.deepEqual((await s.owner('select distinct bone_list from public.lab_attempts where student_id = $1', [c.student])).map((r) => r.bone_list), [list('essentials')]);
});

test('an attempt from before there were lists still opens, saves and is handed in, without one', async () => {
  const c = await labClass('dissection-leg-bones');
  await save(c, list('essentials'));
  const { attempt_id: id } = await start(c);
  // As the database had it then: this one's trigger is off for the change.
  await s.query('begin');
  await s.query('alter table public.lab_attempts disable trigger lab_attempts_bone_list');
  await s.query('update public.lab_attempts set bone_list = null where id = $1', [id]);
  await s.query('alter table public.lab_attempts enable trigger lab_attempts_bone_list');
  await s.query('commit');
  // Carried on with today's lab, it's still read as it was.
  const again = await startNow(c);
  assert.equal(again.attempt_id, id);
  assert.equal(again.bone_list, null);
  assert.equal(await next(c), null);
  const [{ r: done }] = await s.as(c.student, `select public.hand_in_lab_attempt($1, 0, $2, '[]'::jsonb, '[]'::jsonb, '{}'::jsonb) as r`, [id, crypto.randomUUID()]);
  assert.equal(done.status, 'handed_in');
  assert.equal(done.bone_list, null);
  // The next one follows the class.
  assert.deepEqual((await start(c, { fresh: true })).bone_list, list('essentials'));
});

test('only the class’s teacher picks the list, and only a real one is saved', async () => {
  const c = await labClass('dissection-arm-bones'), stranger = await createTeacher(s, admin);
  for (const uid of [c.student, stranger]) await rejects(save(c, list('extended'), uid), '42501');
  for (const bad of [{}, [], 'standard', list('all'), { list: 'standard', add: [] }, { ...STANDARD, more: 1 }, list('standard', 'ulna'), list('standard', [1]), list('standard', ['Ulna!']), list('standard', ['ulna', 'ulna']), list('standard', ['ulna'], ['ulna']), list('standard', Array(201).fill('ulna'))]) {
    await rejects(save(c, bad), '22023');
  }
  assert.deepEqual(await next(c), STANDARD);
});

test('the list picked with a class’s first bone lab never replaces one that’s there', async () => {
  const c = await labClass('dissection-arm-bones'), stranger = await createTeacher(s, admin);
  const first = async (l, uid = c.teacher) => (await s.as(uid, 'select public.save_bone_list($1, $2::jsonb, true) as r', [c.courseId, JSON.stringify(l)]))[0].r;
  for (const uid of [c.student, stranger]) await rejects(first(list('extended'), uid), '42501');
  assert.deepEqual(await first(list('essentials')), list('essentials'));
  // A second teacher, a moment later: told what the class has.
  assert.deepEqual(await first(list('extended')), list('essentials'));
  assert.deepEqual(await next(c), list('essentials'));
  // Change still changes it.
  await save(c, list('extended'));
  assert.deepEqual(await next(c), list('extended'));
});

test('a student sees the list only for work that’s open to them', async () => {
  const c = await labClass('dissection-arm-bones');
  for (const uid of [await createUser(s, 'student'), c.teacher]) await rejects(next(c, uid), '42501');
  await s.owner(`update public.lab_assignments set opens_at = now() + interval '1 hour' where id = $1`, [c.id]);
  await rejects(next(c), '42501');
});

test('copying a class copies its list', async () => {
  const c = await labClass('dissection-arm-bones'), mine = list('extended', [], ['hyoid']);
  await save(c, mine);
  const { classId } = await createClass(s, c.teacher, 'Next year');
  const [{ course_id: to }] = await s.owner('select course_id from public.classes where id = $1', [classId]);
  await s.as(c.teacher, 'select public.copy_class($1, $2)', [c.courseId, to]);
  assert.deepEqual((await s.owner('select bone_list from public.courses where id = $1', [to]))[0].bone_list, mine);
});

const seen = async (c, uid = c.teacher) => (await s.as(uid, 'select public.class_bone_list($1) as r', [c.courseId]))[0].r;

test('the class’s teachers see its list, and the work a change would touch', async () => {
  const c = await labClass('dissection-arm-bones');
  assert.deepEqual(await seen(c), { list: null, assigned: 1, students: 0 });
  await save(c, STANDARD);
  await startNow(c);
  // The same student twice, and a lab that has no list.
  await startNow(c, true);
  const [{ id: other }] = await s.as(c.teacher, 'select public.add_lab_activity($1, null, $2) as id', [c.courseId, 'dissection-arm']);
  await s.as(c.teacher, "select public.create_lab_assignment($1, $2, now() - interval '1 hour', now() + interval '1 day', true)", [other, c.classId]);
  assert.deepEqual(await seen(c), { list: STANDARD, assigned: 1, students: 1 });
  // The teacher's Test student gets the class's list, and is never counted.
  const [{ r: tester }] = await s.as(c.teacher, 'select public.open_test_student($1) as r', [c.classId]);
  assert.deepEqual(await next(c, tester.student_id), STANDARD);
  await s.as(tester.student_id, "select public.start_lab_attempt($1, '1.1.0', 'guided', false, $2)", [c.lab, c.id]);
  assert.equal((await seen(c)).students, 1);
  // Another class's work isn't counted.
  const d = await labClass('dissection-leg-bones');
  assert.deepEqual(await seen(d), { list: null, assigned: 1, students: 0 });
  await s.as(c.teacher, 'select public.set_lab_assignment_archived($1, true)', [c.id]);
  assert.deepEqual(await seen(c), { list: STANDARD, assigned: 0, students: 1 });
  for (const uid of [c.student, d.teacher]) await rejects(seen(c, uid), '42501');
});
