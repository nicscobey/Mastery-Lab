// The dissection table's labs (20271214180000, 20271214190000, 20271214200000, 20271214210000, 20271214220000): saved, handed in and scored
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
