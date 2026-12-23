// Density lab attempts (supabase/migrations/20261229120000_mastery_lab_density_attempts.sql):
// the metal is chosen by the database and kept where no API role can read it;
// the page gets the bench (masses, volumes, starting water) and the metal only
// once the attempt is handed in (or as the student's teacher).
// The lab is Coming soon, so the database refuses it (density-gate.test.mjs);
// this file opens the gate while it runs, and puts it back.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { Session } from './lib/db.mjs';
import { assignLabTo, createAdmin, createClass, createTeacher, createUser, enrollStudent, newId, oldFreeAttempt } from './lib/fixtures.mjs';

let s;
let admin;
let gate;
// Not 1: lab-attempts.test.mjs adds key 1 to the same database.
const KEY_ID = 7;
const KEY = crypto.randomBytes(32);
before(async () => {
  s = await Session.open('density-attempts');
  admin = await createAdmin(s);
  [{ gate }] = await s.owner("select pg_get_functiondef('private.lab_is_available(text)'::regprocedure) as gate");
  await s.owner("create or replace function private.lab_is_available(p_lab_id text) returns boolean language sql immutable set search_path = '' as $$ select p_lab_id in ('titration', 'density') $$");
  await s.owner('insert into private.lab_signing_keys (id, secret) values ($1, $2)', [KEY_ID, KEY]);
});
after(async () => {
  if (gate) await s.owner(gate);
  await s.close();
});

// lib/labs/density/constants.ts
const METALS = { aluminum: 2.7, zinc: 7.14, iron: 7.87, copper: 8.96, lead: 11.34 };
const METAL_WORDS = [...Object.keys(METALS), 'metal'];

// Each student has the lab assigned, in a class of its own.
const assigned = new Map();
const start = async (uid, mode = 'guided', startNew = false) => {
  if (!assigned.has(uid)) assigned.set(uid, await assignLabTo(s, admin, uid, 'density'));
  return (await s.as(uid, `select public.start_lab_attempt('density', '1.0.0', $1::public.lab_mode, $2, $3) as r`, [mode, startNew, assigned.get(uid)]))[0].r;
};
const handIn = async (uid, attemptId, revision, tab, events = [], rows = null, answers = null) =>
  (await s.as(uid, 'select public.hand_in_lab_attempt($1, $2, $3, $4::jsonb, $5::jsonb, $6::jsonb) as r',
    [attemptId, revision, tab, JSON.stringify(events), rows && JSON.stringify(rows), answers && JSON.stringify(answers)]))[0].r;
const get = async (uid, attemptId) => (await s.as(uid, 'select public.get_lab_attempt($1) as r', [attemptId]))[0].r;
const ev = (seq, type = 'goggles_on', detail = {}) => ({ seq, type, at: new Date().toISOString(), detail });
const secret = async (attemptId) => (await s.owner('select metal, samples, start_water_ml from private.density_secrets where attempt_id = $1', [attemptId]))[0];
const sign = (attemptId, version, text, key = KEY) =>
  crypto.createHmac('sha256', key).update(`${attemptId}:${version}:${text}`, 'utf8').digest('hex');
const rejects = (promise, code) => assert.rejects(promise, (e) => e.code === code);
/** Every key and string in a JSON value, lowercased. */
const words = (x) => JSON.stringify(x).toLowerCase();

async function classWithStudent() {
  const teacher = await createTeacher(s, admin);
  const { classId, code } = await createClass(s, teacher);
  const student = await enrollStudent(s, code);
  return { teacher, classId, student };
}

test('start: the page gets the bench (three samples, the starting water) and nothing that names the metal', async () => {
  const student = await createUser(s, 'student');
  const a = await start(student);
  assert.equal(a.lab_id, 'density');
  assert.equal(a.status, 'in_progress');
  assert.equal(a.unknown, null, 'no metal while in progress');
  assert.deepEqual(Object.keys(a.sim).sort(), ['samples', 'start_water_ml']);
  assert.equal(a.sim.samples.length, 3);
  for (const sample of a.sim.samples) assert.deepEqual(Object.keys(sample).sort(), ['mass_g', 'volume_ml']);
  const water = Number(a.sim.start_water_ml);
  assert.ok(water >= 40 && water <= 50, `starting water ${water}`);
  for (const w of METAL_WORDS) assert.ok(!words(a).includes(`"${w}"`), `"${w}" is not in the payload`);
  // What the server keeps is what it sent.
  const kept = await secret(a.attempt_id);
  assert.deepEqual(a.sim.samples, kept.samples);
  assert.equal(Number(a.sim.start_water_ml), Number(kept.start_water_ml));
  // No titration unknown is made for it.
  assert.equal((await s.owner('select count(*)::int as n from public.lab_attempt_secrets where attempt_id = $1', [a.attempt_id]))[0].n, 0);
  // Starting again resumes it, with the same bench.
  const again = await start(student);
  assert.equal(again.attempt_id, a.attempt_id);
  assert.deepEqual(again.sim, a.sim);
});

test('the draw: five metals, samples 15–25 cm³ (±0.5 %), mass = volume × density to 0.01 g, water 40–50 mL', async () => {
  const seen = new Set();
  for (let i = 0; i < 300; i += 1) {
    const [{ d }] = await s.owner('select private.density_draw() as d');
    const density = METALS[d.metal];
    assert.ok(density, d.metal);
    seen.add(d.metal);
    const water = Number(d.start_water_ml);
    assert.ok(water >= 40 && water <= 50 && Math.round(water * 10) === water * 10, `water ${water}`);
    for (const { mass_g: m, volume_ml: v } of d.samples) {
      const nominal = Number(m) / density;
      assert.ok(nominal >= 15 - 0.01 && nominal <= 25 + 0.01, `nominal ${nominal}`);
      assert.ok(Math.abs(Number(v) / nominal - 1) <= 0.005 + 0.0005, `volume ${v} vs nominal ${nominal}`);
      assert.ok(Math.abs(Math.round(Number(m) * 100) - Number(m) * 100) < 1e-6, `mass ${m} to 0.01 g`);
    }
  }
  assert.equal(seen.size, 5, 'every metal comes up');
});

test('the secret: no API role can read it, even after hand-in; it is written once', async () => {
  const { teacher, student } = await classWithStudent();
  const a = await start(student);
  for (const uid of [student, teacher]) {
    await rejects(s.as(uid, 'select * from private.density_secrets'), '42501');
    await rejects(s.as(uid, 'select private.density_draw()'), '42501');
  }
  await handIn(student, a.attempt_id, 0, newId());
  await rejects(s.as(student, 'select * from private.density_secrets'), '42501');
  await rejects(s.owner("update private.density_secrets set metal = 'lead' where attempt_id = $1", [a.attempt_id]), '55000');
  await rejects(s.owner('delete from private.density_secrets where attempt_id = $1', [a.attempt_id]), '55000');
});

test('the metal: the student gets it only once handed in; the bench is not sent again', async () => {
  const student = await createUser(s, 'student');
  const a = await start(student);
  const kept = await secret(a.attempt_id);
  const before = await get(student, a.attempt_id);
  assert.equal(before.unknown, null);
  assert.equal(before.sim, null, 'get_lab_attempt never sends the bench');
  const tab = newId();
  const rows = [{ massG: 52.31, initialML: 45.2, finalML: 52.6 }, { massG: null, initialML: null, finalML: null }, { massG: null, initialML: null, finalML: null }];
  const done = await handIn(student, a.attempt_id, 0, tab, [ev(1), ev(2, 'reading_taken', { instrument: 'balance', sample: 0, value: 52.31 })], rows, { metal: 1 });
  assert.equal(done.status, 'handed_in');
  assert.deepEqual(done.unknown, { metal: kept.metal });
  assert.equal(done.sim, null);
  assert.deepEqual(done.trials, rows);
  assert.equal(done.events.length, 2);
  assert.deepEqual((await get(student, a.attempt_id)).unknown, { metal: kept.metal });
});

test('the metal: a teacher of an active enrollment sees it any time; another teacher, another student and anon cannot open the attempt', async () => {
  const { teacher, student } = await classWithStudent();
  const a = await start(student);
  const kept = await secret(a.attempt_id);
  assert.deepEqual((await get(teacher, a.attempt_id)).unknown, { metal: kept.metal });
  const other = await createTeacher(s, admin);
  await rejects(get(other, a.attempt_id), '42501');
  const stranger = await createUser(s, 'student');
  await rejects(get(stranger, a.attempt_id), '42501');
  await rejects(s.query('set role anon').then(() => s.query('select public.get_lab_attempt($1)', [a.attempt_id])).finally(() => s.query('reset role')), '42501');
});

test('save and hand in: only the owner, only while in progress (fails closed)', async () => {
  const student = await createUser(s, 'student');
  const stranger = await createUser(s, 'student');
  const a = await start(student);
  const tab = newId();
  await rejects(handIn(stranger, a.attempt_id, 0, tab), '42501');
  await rejects(
    s.as(stranger, "select public.save_lab_progress($1, 0, $2, '[]'::jsonb, '[]'::jsonb, '{}'::jsonb, '{}'::jsonb)", [a.attempt_id, tab]),
    '42501',
  );
  await handIn(student, a.attempt_id, 0, tab);
  await rejects(handIn(student, a.attempt_id, 1, tab), '55000');
  // A new attempt after hand-in gets a new draw.
  const next = await start(student);
  assert.notEqual(next.attempt_id, a.attempt_id);
});

test('score: a handed-in guided density attempt takes a signed score once; free play never', async () => {
  const student = await createUser(s, 'student');
  const g = await start(student, 'guided');
  const f = { attempt_id: await oldFreeAttempt(s, student, 'free_play', 'density') };
  const text = JSON.stringify({ total: 91, outOf: 100, areas: [] });
  const record = (id, sig = sign(id, '1.0.0', text)) =>
    s.as(student, 'select public.record_lab_score($1, $2, $3, $4, $5) as r', [id, '1.0.0', text, KEY_ID, sig]);
  await rejects(record(g.attempt_id), '55000');
  await handIn(student, g.attempt_id, 0, newId());
  await rejects(record(g.attempt_id, sign(g.attempt_id, '1.0.0', text, crypto.randomBytes(32))), '42501');
  const [{ r }] = await record(g.attempt_id);
  assert.equal(Number(r.total), 91);
  await handIn(student, f.attempt_id, 0, newId());
  await rejects(record(f.attempt_id), '55000');
});

test('titration is unchanged: the same payload keys, its unknown in lab_attempt_secrets', async () => {
  const student = await createUser(s, 'student');
  const [{ r: t }] = await s.as(student, "select public.start_lab_attempt('titration', '1.0.0', 'guided', false, $1) as r", [await assignLabTo(s, admin, student)]);
  assert.deepEqual(Object.keys(t.sim), ['c']);
  assert.equal(t.unknown, null);
  assert.equal((await s.owner('select count(*)::int as n from private.density_secrets where attempt_id = $1', [t.attempt_id])).at(0).n, 0);
  const done = await handIn(student, t.attempt_id, 0, newId());
  assert.deepEqual(Object.keys(done.unknown).sort(), ['concentration_m', 'seed']);
});

test('labs in units: once the lab is open, a teacher can add it', async () => {
  const teacher = await createTeacher(s, admin);
  const { classId } = await createClass(s, teacher);
  const [{ course_id: courseId }] = await s.owner('select course_id from public.classes where id = $1', [classId]);
  const [{ id }] = await s.as(teacher, "select public.add_lab_activity($1, null, 'density') as id", [courseId]);
  const [row] = await s.as(teacher, 'select kind, lab_id from public.activities where id = $1', [id]);
  assert.deepEqual(row, { kind: 'lab', lab_id: 'density' });
});
