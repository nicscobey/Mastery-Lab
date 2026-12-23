// Migration 19: lab attempts (docs/lab-attempts-design.md).
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { Session } from './lib/db.mjs';
import { assignLabTo, createAdmin, createClass, createTeacher, createUser, enrollStudent, newId, oldFreeAttempt } from './lib/fixtures.mjs';

let s;
let admin;
const KEY_ID = 1;
const KEY = crypto.randomBytes(32);
before(async () => {
  s = await Session.open('lab-attempts');
  admin = await createAdmin(s);
  await s.owner('insert into private.lab_signing_keys (id, secret) values ($1, $2)', [KEY_ID, KEY]);
});
after(async () => {
  await s.close();
});

// Each student has the lab assigned, in a class of its own.
const assigned = new Map();
const start = async (uid, mode = 'guided', startNew = false) => {
  if (!assigned.has(uid)) assigned.set(uid, await assignLabTo(s, admin, uid, 'titration'));
  return (await s.as(uid, `select public.start_lab_attempt('titration', '1.0.0', $1::public.lab_mode, $2, $3) as r`, [mode, startNew, assigned.get(uid)]))[0].r;
};
const save = async (uid, attemptId, revision, tab, events, extra = {}) =>
  (await s.as(
    uid,
    'select public.save_lab_progress($1, $2, $3, $4::jsonb, $5::jsonb, $6::jsonb, $7::jsonb) as r',
    [attemptId, revision, tab, JSON.stringify(events), extra.trials ? JSON.stringify(extra.trials) : null,
      extra.answers ? JSON.stringify(extra.answers) : null, extra.resume ? JSON.stringify(extra.resume) : null],
  ))[0].r;
const handIn = async (uid, attemptId, revision, tab, events = []) =>
  (await s.as(uid, 'select public.hand_in_lab_attempt($1, $2, $3, $4::jsonb, null, null) as r',
    [attemptId, revision, tab, JSON.stringify(events)]))[0].r;
const ev = (seq, type = 'step', detail = {}) => ({ seq, type, at: new Date().toISOString(), detail });
const sign = (attemptId, version, text, key = KEY) =>
  crypto.createHmac('sha256', key).update(`${attemptId}:${version}:${text}`, 'utf8').digest('hex');
const rejects = (promise, code) => assert.rejects(promise, (e) => e.code === code);

async function classWithStudent() {
  const teacher = await createTeacher(s, admin);
  const { classId, code } = await createClass(s, teacher);
  const student = await enrollStudent(s, code);
  return { teacher, classId, student };
}

test('start: a new attempt has an unknown in range; starting again resumes it', async () => {
  const student = await createUser(s, 'student');
  const first = await start(student);
  assert.equal(first.status, 'in_progress');
  assert.equal(first.revision, 0);
  assert.equal(first.unknown, null, 'the unknown itself is not returned while in progress');
  const c = Number(first.sim.c);
  assert.ok(c >= 0.08 && c <= 0.12);
  const again = await start(student);
  assert.equal(again.attempt_id, first.attempt_id);
  assert.equal(Number(again.sim.c), c);
});

test('start: "start a new attempt" abandons the one in progress, and only that one', async () => {
  const student = await createUser(s, 'student');
  await oldFreeAttempt(s, student);
  const guided = await start(student, 'guided');
  const fresh = await start(student, 'guided', true);
  assert.notEqual(fresh.attempt_id, guided.attempt_id);
  const rows = await s.owner('select id, status, ended_at from public.lab_attempts where student_id = $1 order by started_at', [student]);
  assert.deepEqual(rows.map((r) => r.status), ['in_progress', 'abandoned', 'in_progress']);
  assert.ok(rows[1].ended_at);
});

test('start: refused without an assignment, in every mode, and nothing is stored', async () => {
  const { student } = await classWithStudent();
  for (const mode of ['guided', 'free_play']) {
    for (const startNew of [false, true]) {
      await rejects(s.as(student, `select public.start_lab_attempt('titration', '1.0.0', $1::public.lab_mode, $2)`, [mode, startNew]), '42501');
    }
  }
  // The table itself refuses it, whoever asks.
  await rejects(s.owner(`insert into public.lab_attempts (student_id, lab_id, lab_version, mode) values ($1, 'titration', '1.0.0', 'guided')`, [student]), '42501');
  assert.deepEqual(await s.owner('select id from public.lab_attempts where student_id = $1', [student]), []);
});

test('free play from before the rule: still the student\'s to save, hand in and read', async () => {
  const student = await createUser(s, 'student');
  const id = await oldFreeAttempt(s, student);
  const tab = newId();
  assert.deepEqual(await save(student, id, 0, tab, [ev(1)]), { revision: 1, last_event_seq: 1 });
  assert.equal((await handIn(student, id, 1, tab)).status, 'handed_in');
  const [{ r }] = await s.as(student, 'select public.get_lab_attempt($1) as r', [id]);
  assert.ok(r.unknown);
});

test('start: titration only; an unknown assignment is refused (assigned labs: labs-in-units.test.mjs)', async () => {
  const student = await createUser(s, 'student');
  await rejects(s.as(student, `select public.start_lab_attempt('flame-test', '1.0.0', 'guided')`), '22023');
  await rejects(s.as(student, `select public.start_lab_attempt('titration', '1.0.0', 'guided', false, $1)`, [newId()]), '42501');
});

test('save: events append with no gaps; a lost reply from the same tab is retried safely', async () => {
  const student = await createUser(s, 'student');
  const { attempt_id: id } = await start(student);
  const tab = newId();
  const r1 = await save(student, id, 0, tab, [ev(1), ev(2, 'reading_rejected', { trial: 1 })], { trials: [{ trial: 1 }], resume: { step: 'look-1' } });
  assert.deepEqual(r1, { revision: 1, last_event_seq: 2 });
  // The reply was lost: the tab sends the same events again with the old revision, plus a new one.
  const r2 = await save(student, id, 0, tab, [ev(1), ev(2, 'reading_rejected', { trial: 1 }), ev(3)]);
  assert.deepEqual(r2, { revision: 2, last_event_seq: 3 });
  // A gap, or a different event under a saved seq, is refused.
  await rejects(save(student, id, 2, tab, [ev(5)]), '22023');
  await rejects(save(student, id, 2, tab, [ev(3, 'other')]), '22023');
  // Test-panel jumps are never saved.
  await rejects(save(student, id, 2, tab, [ev(4, 'test_jump')]), '22023');
  const resumed = await start(student);
  assert.equal(resumed.events.length, 3);
  assert.deepEqual(resumed.trials, [{ trial: 1 }]);
  assert.deepEqual(resumed.resume_state, { step: 'look-1' });
});

test('save: another tab with an old revision is told the lab is open elsewhere', async () => {
  const student = await createUser(s, 'student');
  const { attempt_id: id } = await start(student);
  await save(student, id, 0, newId(), [ev(1)]);
  await rejects(save(student, id, 0, newId(), [ev(2)]), '55000');
});

test('save and hand in: only the owner, only while in progress', async () => {
  const student = await createUser(s, 'student');
  const other = await createUser(s, 'student');
  const { attempt_id: id } = await start(student);
  const tab = newId();
  await rejects(save(other, id, 0, tab, [ev(1)]), '42501');
  const done = await handIn(student, id, 0, tab, [ev(1)]);
  assert.equal(done.status, 'handed_in');
  assert.ok(Number(done.unknown.concentration_m) >= 0.08, 'the unknown is revealed once handed in');
  await rejects(save(student, id, 1, tab, [ev(2)]), '55000');
  await rejects(handIn(student, id, 1, tab), '55000');
  // The backstops hold even for the table owner.
  await rejects(s.owner(`update public.lab_attempts set answers = '{"x":1}' where id = $1`, [id]), '55000');
  await rejects(s.owner('delete from public.lab_attempt_events where attempt_id = $1', [id]), '55000');
  await rejects(s.owner('update public.lab_attempt_secrets set concentration_m = 0.1 where attempt_id = $1', [id]), '55000');
});

test('score: accepted only with a valid signature, once, for a handed-in guided attempt', async () => {
  const student = await createUser(s, 'student');
  const { attempt_id: id } = await start(student);
  const text = JSON.stringify({ total: 87.5, areas: [{ id: 'readings', points: 28 }] });
  const record = (sig, t = text, keyId = KEY_ID) =>
    s.as(student, 'select public.record_lab_score($1, $2, $3, $4, $5) as r', [id, '1.0.0', t, keyId, sig]);
  await rejects(record(sign(id, '1.0.0', text)), '55000'); // not handed in yet
  await handIn(student, id, 0, newId());
  await rejects(record(sign(id, '1.0.0', text, crypto.randomBytes(32))), '42501');
  await rejects(record(sign(id, '1.0.0', text), text.replace('87.5', '100')), '42501');
  await rejects(record(sign(id, '1.0.0', text), text, 99), '42501');
  const [{ r }] = await record(sign(id, '1.0.0', text));
  assert.equal(Number(r.total), 87.5);
  const [{ r: again }] = await record(sign(id, '1.0.0', text));
  assert.equal(Number(again.total), 87.5, 'a second call returns the stored score');
  const [{ n }] = await s.owner('select count(*)::int as n from public.lab_attempt_scores where attempt_id = $1', [id]);
  assert.equal(n, 1);
});

test('score retry: handed in without a score, it is stored when the student or their teacher loads it', async () => {
  const { teacher, student } = await classWithStudent();
  const stranger = await createTeacher(s, admin);
  const text = JSON.stringify({ total: 75, areas: [] });
  const record = (uid, id) => s.as(uid, 'select public.record_lab_score($1, $2, $3, $4, $5) as r', [id, '1.0.0', text, KEY_ID, sign(id, '1.0.0', text)]);
  const scoreRow = (id) => s.owner('select student_id, total from public.lab_attempt_scores where attempt_id = $1', [id]);

  // Handed in, but the score was never stored (no key yet, or a lost reply).
  const { attempt_id: id } = await start(student);
  await handIn(student, id, 0, newId());
  const [{ r: loaded }] = await s.as(teacher, 'select public.get_lab_attempt($1) as r', [id]);
  assert.equal(loaded.score, null, 'still waiting for its score');
  assert.ok(loaded.unknown, 'the teacher gets what scoring needs');

  // Only the student and their teachers can store it.
  await rejects(record(stranger, id), '42501');
  const [{ r }] = await record(teacher, id);
  assert.equal(Number(r.total), 75);
  assert.deepEqual((await scoreRow(id)).map((x) => [x.student_id, Number(x.total)]), [[student, 75]], "stored as the student's score");

  // The student's own retry works the same way.
  const { attempt_id: id2 } = await start(student);
  await handIn(student, id2, 0, newId());
  await record(student, id2);
  assert.equal((await scoreRow(id2)).length, 1);
});

test('score: free play is never scored', async () => {
  const student = await createUser(s, 'student');
  const id = await oldFreeAttempt(s, student);
  await handIn(student, id, 0, newId());
  const text = JSON.stringify({ total: 50, areas: [] });
  await rejects(s.as(student, 'select public.record_lab_score($1, $2, $3, $4, $5)', [id, '1.0.0', text, KEY_ID, sign(id, '1.0.0', text)]), '55000');
});

test('read: the student, and teachers of an active enrollment; the unknown only after hand-in', async () => {
  const { teacher, classId, student } = await classWithStudent();
  const stranger = await createTeacher(s, admin);
  const { attempt_id: id } = await start(student);
  await save(student, id, 0, newId(), [ev(1)]);

  const secret = (uid) => s.as(uid, 'select concentration_m from public.lab_attempt_secrets where attempt_id = $1', [id]);
  const events = (uid) => s.as(uid, 'select seq from public.lab_attempt_events where attempt_id = $1', [id]);
  assert.deepEqual(await secret(student), [], 'hidden from the student while in progress');
  assert.equal((await secret(teacher)).length, 1);
  assert.equal((await events(teacher)).length, 1);
  assert.deepEqual(await events(stranger), []);
  const [{ r }] = await s.as(teacher, 'select public.get_lab_attempt($1) as r', [id]);
  assert.ok(r.unknown);
  const [{ r: own }] = await s.as(student, 'select public.get_lab_attempt($1) as r', [id]);
  assert.equal(own.unknown, null);
  await rejects(s.as(stranger, 'select public.get_lab_attempt($1)', [id]), '42501');

  // Removed from the class: the teacher no longer sees the attempt.
  await s.as(teacher, 'select public.remove_student($1, $2)', [classId, student]);
  assert.deepEqual(await events(teacher), []);
  await rejects(s.as(teacher, 'select public.get_lab_attempt($1)', [id]), '42501');
});

test('authenticated cannot write the tables or read the signing keys', async () => {
  const student = await createUser(s, 'student');
  const { attempt_id: id } = await start(student);
  await rejects(s.as(student, `update public.lab_attempts set status = 'handed_in' where id = $1`, [id]), '42501');
  await rejects(s.as(student, `insert into public.lab_attempt_events (attempt_id, student_id, seq, type) values ($1, $2, 1, 'x')`, [id, student]), '42501');
  await rejects(s.as(student, 'select * from private.lab_signing_keys'), '42501');
});
