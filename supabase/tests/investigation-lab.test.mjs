// The unlabeled jar (supabase/migrations/20271214170000_mastery_lab_investigation_lab.sql):
// the jar each attempt gets, the teacher's reading of the proof and the score
// stored with it, Grades before and after, and the list of labs to read.
// Everything runs as the real roles.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createTeacher, enrollStudent, newId } from './lib/fixtures.mjs';

let s;
let admin;
const KEY_ID = 7;
let KEY;
before(async () => {
  s = await Session.open('investigation-lab');
  admin = await createAdmin(s);
  await s.owner('insert into private.lab_signing_keys (id, secret) values ($1, $2) on conflict (id) do nothing', [KEY_ID, crypto.randomBytes(32)]);
  [{ secret: KEY }] = await s.owner('select secret from private.lab_signing_keys where id = $1', [KEY_ID]);
});
after(async () => {
  await s.close();
});

const LAB = 'unlabeled-jar';
const ALL = ['NaCl', 'Na2CO3', 'NaHCO3', 'CaCO3', 'MgSO4', 'sugar'];
const rejects = (promise, code, message) => assert.rejects(promise, (e) => e.code === code && (!message || message.test(e.message)));
const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];

/** Two periods with the lab assigned, open since an hour ago. `dueHours`: null for no due date. */
async function setup({ graded = true, completion = false, dueHours = 24, lab = LAB } = {}) {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chemistry', ['Period 1', 'Period 2']);
  const [p1, p2] = c.periods;
  const { id: activity } = await one(t, 'select public.add_lab_activity($1, null, $2) as id', [c.courseId, lab]);
  const assign = async (p) =>
    (await one(t, `select public.create_lab_assignment($1, $2, now() - interval '1 hour', now() + $3::double precision * interval '1 hour', $4) as id`, [activity, p.id, dueHours, graded])).id;
  const a1 = await assign(p1);
  const a2 = await assign(p2);
  if (completion) await s.owner('update public.lab_assignments set completion = true where activity_id = $1', [activity]);
  const ana = await enrollStudent(s, p1.code, 'ana');
  const ben = await enrollStudent(s, p1.code, 'ben');
  const cam = await enrollStudent(s, p2.code, 'cam');
  return { t, c, p1, p2, activity, a1, a2, ana, ben, cam };
}
const start = async (uid, assignment, startNew = false, lab = LAB) => (await one(uid, "select public.start_lab_attempt($1, '1.0.0', 'guided', $2, $3) as r", [lab, startNew, assignment])).r;
const handIn = async (uid, assignment, answers = { who: 'Na2CO3', run: 'NaHCO3', by: 'weigh', proof: 'It lost 1.04 g.' }, lab = LAB) => {
  const a = await start(uid, assignment, true, lab);
  return (await one(uid, "select public.hand_in_lab_attempt($1, 0, $2, '[]'::jsonb, null, $3::jsonb) as r", [a.attempt_id, newId(), JSON.stringify(answers)])).r;
};
const get = async (uid, id) => (await one(uid, 'select public.get_lab_attempt($1) as r', [id])).r;
const sign = (id, version, text) => crypto.createHmac('sha256', KEY).update(`${id}:${version}:${text}`, 'utf8').digest('hex');
const scoreText = (points, note = '', auto = 7) => JSON.stringify({ total: (auto + points) * 10, outOf: 100, areas: [{ id: 'proof', points, max: 2 }], reading: { points, note } });
const read = async (uid, id, version, points, note = '', { text = scoreText(points, note), signature = sign(id, '1.0.0', text) } = {}) =>
  (await one(uid, "select public.save_lab_reading($1, $2, '1.0.0', $3, $4, $5) as r", [id, version, text, KEY_ID, signature])).r;
const toGrade = async (uid, activity) => (await s.as(uid, 'select * from public.work_to_grade()')).filter((r) => r.activity_id === activity);
const cell = async (t, assignment, student) => one(t, 'select status, best_pct, grade_pct, report_attempt_id from public.lab_gradebook_cells where lab_assignment_id = $1 and student_id = $2', [assignment, student]);
const mine = async (uid, assignment) => one(uid, 'select status, best_pct from public.my_lab_assignments where lab_assignment_id = $1', [assignment]);

test('the first jar needs the mass; each redo is a jar the student has not had; coming back keeps it', async () => {
  const x = await setup();
  const first = await start(x.ana, x.a1);
  assert.ok(['Na2CO3', 'NaHCO3'].includes(first.sim.jar), first.sim.jar);
  assert.deepEqual(Object.keys(first.sim).sort(), ['base_g', 'jar', 'powder_g']);
  assert.equal(first.unknown, null);
  assert.equal(first.reading, null);
  const again = await start(x.ana, x.a1);
  assert.equal(again.attempt_id, first.attempt_id);
  assert.deepEqual(again.sim, first.sim);
  // No titration unknown is made for it.
  assert.equal((await s.owner('select count(*)::int as n from public.lab_attempt_secrets where attempt_id = $1', [first.attempt_id]))[0].n, 0);
  const seen = [first.sim.jar];
  for (let i = 1; i < 6; i += 1) seen.push((await start(x.ana, x.a1, true)).sim.jar);
  assert.deepEqual([...seen].sort(), [...ALL].sort());
  assert.ok(ALL.includes((await start(x.ana, x.a1, true)).sim.jar), 'after all six, any of them');
  assert.ok(['Na2CO3', 'NaHCO3'].includes((await start(x.ben, x.a1)).sim.jar), "another student's first");
});

test('the draw: what the app allows, and no other', async () => {
  const draws = new Set();
  for (let i = 0; i < 60; i += 1) {
    const [{ d }] = await s.owner('select private.jar_draw($1) as d', [newId()]);
    draws.add(d.jar);
    assert.ok([2, 2.4, 2.5, 3].includes(d.powder_g) && [148.37, 151.62, 146.85, 153.14].includes(d.base_g), JSON.stringify(d));
  }
  assert.deepEqual([...draws].sort(), ['Na2CO3', 'NaHCO3']);
});

test('nobody reads or changes the jar through the API', async () => {
  const x = await setup();
  const a = await start(x.ana, x.a1);
  for (const uid of [x.ana, x.t]) {
    await rejects(s.as(uid, 'select * from private.jar_secrets'), '42501');
    await rejects(s.as(uid, 'select private.jar_draw($1)', [x.ana]), '42501');
  }
  await rejects(s.owner("update private.jar_secrets set jar = 'NaCl' where attempt_id = $1", [a.attempt_id]), '55000');
  await rejects(s.owner('delete from private.jar_secrets where attempt_id = $1', [a.attempt_id]), '55000');
  await rejects(get(x.ben, a.attempt_id), '42501');
});

test("handed in: score pending until it's read, then the score, for the teacher, the student and Grades", async () => {
  const x = await setup();
  const done = await handIn(x.ana, x.a1);
  const id = done.attempt_id;
  assert.equal(done.unknown.jar, (await get(x.t, id)).unknown.jar);
  assert.equal(done.score, null);
  assert.equal(done.reading, null);
  assert.equal((await cell(x.t, x.a1, x.ana)).status, 'score_pending');
  assert.equal((await mine(x.ana, x.a1)).status, 'score_pending');
  // The usual way to store a score doesn't work for it, signed or not.
  const text = scoreText(2);
  for (const uid of [x.ana, x.t]) {
    await rejects(s.as(uid, "select public.record_lab_score($1, '1.0.0', $2, $3, $4)", [id, text, KEY_ID, sign(id, '1.0.0', text)]), '55000', /teacher reads/);
  }

  const r = await read(x.t, id, 0, 1.5, 'Say what you measured.');
  assert.deepEqual([Number(r.reading.points), r.reading.note, r.reading.version, Number(r.score.total)], [1.5, 'Say what you measured.', 1, 85]);
  const seen = await get(x.ana, id);
  assert.deepEqual([Number(seen.reading.points), seen.reading.note, Number(seen.score.total)], [1.5, 'Say what you measured.', 85]);
  const c = await cell(x.t, x.a1, x.ana);
  assert.deepEqual([c.status, Number(c.best_pct)], ['handed_in', 85]);
  const m = await mine(x.ana, x.a1);
  assert.deepEqual([m.status, Number(m.best_pct)], ['done', 85]);
});

test('a reading can change; the first time it was scored stays; whose it is never changes', async () => {
  const x = await setup();
  const id = (await handIn(x.ana, x.a1)).attempt_id;
  await read(x.t, id, 0, 0.5);
  const at = async () => (await s.owner('select scored_at, total from public.lab_attempt_scores where attempt_id = $1', [id]))[0];
  const before = await at();
  const r = await read(x.t, id, 1, 2, 'Better than I first thought.');
  assert.deepEqual([r.reading.version, Number(r.score.total)], [2, 90]);
  const now = await at();
  assert.equal(now.scored_at.toISOString(), before.scored_at.toISOString());
  assert.equal(Number(now.total), 90);
  // Nothing else can touch either row.
  await rejects(s.owner('update public.lab_attempt_scores set total = 100 where attempt_id = $1', [id]), '55000');
  await rejects(s.owner('update public.lab_readings set points = 0 where attempt_id = $1', [id]), '55000');
  await rejects(s.owner('delete from public.lab_readings where attempt_id = $1', [id]), '55000');
  await rejects(s.owner('delete from public.lab_attempt_scores where attempt_id = $1', [id]), '55000');
  for (const uid of [x.ana, x.t]) {
    await rejects(s.as(uid, 'update public.lab_readings set points = 2'), '42501');
    await rejects(s.as(uid, 'insert into public.lab_readings (attempt_id, student_id, points, read_by) values ($1, $2, 2, $2)', [id, x.ana]), '42501');
  }
});

test('a lost reply and a second teacher', async () => {
  const x = await setup();
  const mate = await createTeacher(s, admin);
  await s.as(x.t, "select public.add_class_teacher($1, $2, 'helper', null, null, true)", [x.c.courseId, mate]);
  const id = (await handIn(x.ana, x.a1)).attempt_id;
  await read(x.t, id, 0, 1, 'Good');
  // Sent again after its reply was lost: the same answer, and still version 1.
  assert.equal((await read(x.t, id, 0, 1, 'Good')).reading.version, 1);
  // The colleague's page opened before that: told, and nothing is written over.
  await rejects(read(mate, id, 0, 2, 'Great'), '40001', /someone else read this/);
  assert.equal(Number((await get(x.t, id)).reading.points), 1);
  assert.equal((await read(mate, id, 1, 2, 'Great')).reading.version, 2);
  assert.equal((await s.owner('select read_by from public.lab_readings where attempt_id = $1', [id]))[0].read_by, mate);
});

test('who may read a proof: the teachers of that period, and nobody else', async () => {
  const x = await setup();
  const other = await createTeacher(s, admin);
  const helper = await createTeacher(s, admin);
  await s.as(x.t, "select public.add_class_teacher($1, $2, 'helper', $3::uuid[], null, true)", [x.c.courseId, helper, [x.p2.id]]);
  const id = (await handIn(x.ana, x.a1)).attempt_id;
  for (const uid of [x.ana, x.ben, other, helper]) await rejects(read(uid, id, 0, 2), '42501');
  assert.equal((await get(x.t, id)).reading, null);
  await read(x.t, id, 0, 2, 'For Ana');
  const rows = async (uid) => (await s.as(uid, 'select attempt_id from public.lab_readings where attempt_id = $1', [id])).length;
  assert.deepEqual([await rows(x.ana), await rows(x.t), await rows(x.ben), await rows(other), await rows(helper)], [1, 1, 0, 0, 0]);
  const theirs = (await handIn(x.cam, x.a2)).attempt_id;
  assert.equal(Number((await read(helper, theirs, 0, 1)).reading.points), 1);
});

test('only what the server signed, for this attempt, in half points, once it is handed in', async () => {
  const x = await setup();
  const open = await start(x.ben, x.a1);
  await rejects(read(x.t, open.attempt_id, 0, 2), '55000', /handed-in/);
  const id = (await handIn(x.ana, x.a1)).attempt_id;
  await rejects(read(x.t, id, 0, 2, '', { signature: 'made-up' }), '42501');
  const signed = sign(id, '1.0.0', scoreText(1));
  await rejects(read(x.t, id, 0, 2, '', { signature: signed }), '42501');
  await rejects(read(x.t, id, 0, 2, '', { signature: sign(open.attempt_id, '1.0.0', scoreText(2)) }), '42501');
  await rejects(read(x.t, id, 0, 0.3), '23514');
  await rejects(read(x.t, id, 0, 2.5), '23514');
  await rejects(read(x.t, id, 0, 1, 'x'.repeat(1001)), '23514');
  await rejects(read(x.t, id, 0, 1, '', { text: JSON.stringify({ total: 80, areas: [] }), signature: sign(id, '1.0.0', JSON.stringify({ total: 80, areas: [] })) }), '22023');
  assert.equal((await get(x.t, id)).score, null);
  // A lab nobody reads isn't scored this way.
  const { id: titration } = await one(x.t, "select public.add_lab_activity($1, null, 'titration') as id", [x.c.courseId]);
  const { id: ta } = await one(x.t, "select public.create_lab_assignment($1, $2, now() - interval '1 hour', now() + interval '1 day', true) as id", [titration, x.p1.id]);
  const t1 = (await one(x.ana, "select public.start_lab_attempt('titration', '1.0.0', 'guided', false, $1) as r", [ta])).r;
  assert.ok(!('reading' in t1));
  await s.as(x.ana, "select public.hand_in_lab_attempt($1, 0, $2, '[]'::jsonb, null, null)", [t1.attempt_id, newId()]);
  await rejects(read(x.t, t1.attempt_id, 0, 2), '55000');
});

test('Needs grading: one entry a period, by student, until every proof is read', async () => {
  const x = await setup();
  assert.deepEqual(await toGrade(x.t, x.activity), []);
  await start(x.ben, x.a1);
  const first = (await handIn(x.ana, x.a1)).attempt_id;
  const second = (await handIn(x.ana, x.a1)).attempt_id;
  await handIn(x.cam, x.a2);
  const rows = await toGrade(x.t, x.activity);
  assert.deepEqual(rows.map((r) => [r.period, r.title, r.hand_in_id, r.assessment_id, r.waiting, r.late, r.again, r.handed_in_at.length]).sort(),
    [['Period 1', LAB, null, null, 1, 0, 0, 2], ['Period 2', LAB, null, null, 1, 0, 0, 1]]);
  // The one waiting longest is first, for the teachers of its period.
  const queue = async (uid) => (await s.as(uid, 'select * from public.proofs_to_read($1)', [x.activity])).map((r) => r.attempt_id);
  assert.deepEqual((await queue(x.t)).slice(0, 2), [first, second]);
  assert.equal((await queue(x.t)).length, 3);
  const helper = await createTeacher(s, admin);
  await s.as(x.t, "select public.add_class_teacher($1, $2, 'helper', $3::uuid[], null, true)", [x.c.courseId, helper, [x.p2.id]]);
  assert.equal((await queue(helper)).length, 1);
  assert.equal((await toGrade(helper, x.activity)).length, 1);
  await rejects(queue(x.ana), '42501');
  assert.deepEqual(await queue(await createTeacher(s, admin)), []);
  await read(x.t, first, 0, 1);
  const [p1] = (await toGrade(x.t, x.activity)).filter((r) => r.period === 'Period 1');
  assert.deepEqual([p1.waiting, p1.again, p1.handed_in_at.length], [1, 1, 1], 'the redo is still waiting');
  await read(x.t, second, 0, 2);
  assert.deepEqual((await toGrade(x.t, x.activity)).map((r) => r.period), ['Period 2']);
  // The better score counts.
  assert.equal(Number((await cell(x.t, x.a1, x.ana)).best_pct), 90);
  // Excused: nothing to read.
  await s.as(x.t, 'select public.set_work_excused($1, $2, true, false)', [x.activity, x.cam]);
  assert.deepEqual(await toGrade(x.t, x.activity), []);
  assert.deepEqual(await toGrade(await createTeacher(s, admin), x.activity), []);
});

test('a redo waiting to be read leaves the read score in the grade, before and after the due date', async () => {
  const x = await setup();
  const grade = async (student = x.ana) => {
    const c = await one(x.t, 'select status, best_pct, grade_pct from public.lab_gradebook_cells where lab_assignment_id = $1 and student_id = $2', [x.a1, student]);
    const m = await mine(student, x.a1);
    return [c.status, Number(c.best_pct), c.grade_pct === null ? null : Number(c.grade_pct), m.status, Number(m.best_pct)];
  };
  const due = (when) => s.owner(`update public.lab_assignments set due_at = ${when} where id = $1`, [x.a1]);
  await read(x.t, (await handIn(x.ana, x.a1)).attempt_id, 0, 2);
  const redo = (await handIn(x.ana, x.a1)).attempt_id;
  assert.deepEqual(await grade(), ['handed_in', 90, null, 'done', 90]);
  assert.equal((await toGrade(x.t, x.activity))[0].waiting, 1, 'the redo still waits');
  await due('clock_timestamp()');
  assert.deepEqual(await grade(), ['graded', 90, 90, 'done', 90]);
  // Read, the better one counts: a worse redo changes nothing.
  await read(x.t, redo, 0, 0);
  assert.deepEqual(await grade(), ['graded', 90, 90, 'done', 90]);

  // Late the first time, and the late one read: a second late one waits, and the first counts.
  await due("(select max(occurred_at) from public.class_enrollment_events where class_id = lab_assignments.class_id)");
  await read(x.t, (await handIn(x.ben, x.a1)).attempt_id, 0, 1);
  const before = await grade(x.ben);
  assert.deepEqual([before[0], before[1], before[3]], ['late', 80, 'late']);
  await handIn(x.ben, x.a1);
  assert.deepEqual(await grade(x.ben), before);
});

test('in Grades, any lab: a co-teacher and a helper see its scores, and so does a past class', async () => {
  for (const lab of ['titration', LAB]) {
    const x = await setup({ lab });
    const a = (await handIn(x.ana, x.a1, {}, lab)).attempt_id;
    if (lab === LAB) {
      await read(x.t, a, 0, 2);
    } else {
      const text = scoreText(2);
      await s.as(x.t, "select public.record_lab_score($1, '1.0.0', $2, $3, $4)", [a, text, KEY_ID, sign(a, '1.0.0', text)]);
    }
    const [co, helper] = [await createTeacher(s, admin), await createTeacher(s, admin)];
    await s.as(x.t, "select public.add_class_teacher($1, $2, 'co_teacher', null, null, true)", [x.c.courseId, co]);
    await s.as(x.t, "select public.add_class_teacher($1, $2, 'helper', $3::uuid[], null, true)", [x.c.courseId, helper, [x.p1.id]]);
    const sees = async (uid) => Number((await cell(uid, x.a1, x.ana))?.best_pct);
    assert.deepEqual([await sees(x.t), await sees(co), await sees(helper)], [90, 90, 90], lab);
    assert.equal((await s.as(helper, 'select 1 from public.lab_gradebook_cells where lab_assignment_id = $1', [x.a2])).length, 0, 'not the period they do not help in');
    await s.owner(`update public.courses set school_year = (left(school_year, 4)::int - 1) || '-' || substr(school_year, 3, 2) where id = $1`, [x.c.courseId]);
    assert.deepEqual([await sees(x.t), await sees(co)], [90, 90], `${lab}, a past class`);
  }
});

test('late, on completion, not graded, and the Test student', async () => {
  const late = await setup();
  const id = (await handIn(late.ana, late.a1)).attempt_id;
  // Due just after they joined, and before they handed in.
  await s.owner('update public.lab_assignments set due_at = (select max(occurred_at) from public.class_enrollment_events where student_id = $2) where id = $1', [late.a1, late.ana]);
  const [row] = await toGrade(late.t, late.activity);
  assert.deepEqual([row.waiting, row.late], [1, 1]);
  assert.equal((await cell(late.t, late.a1, late.ana)).status, 'late_score_pending');
  await read(late.t, id, 0, 2);
  assert.equal((await cell(late.t, late.a1, late.ana)).status, 'late');

  const completion = await setup({ completion: true });
  await handIn(completion.ana, completion.a1);
  assert.deepEqual(await toGrade(completion.t, completion.activity), [], 'handing it in is the grade');

  const practice = await setup({ graded: false });
  await handIn(practice.ana, practice.a1);
  assert.equal((await toGrade(practice.t, practice.activity))[0].waiting, 1);

  const x = await setup();
  const me = (await one(x.t, 'select public.open_test_student($1) as r', [x.p1.id])).r.student_id;
  const tried = (await handIn(me, x.a1)).attempt_id;
  assert.deepEqual(await toGrade(x.t, x.activity), []);
  await read(x.t, tried, 0, 1);
  assert.equal((await s.as(x.t, 'select 1 from public.lab_readings where attempt_id = $1', [tried])).length, 0);
  // Resetting it clears its jar, its reading and its score.
  await s.as(x.t, 'select public.reset_test_students($1::uuid[])', [[x.p1.id]]);
  assert.equal((await s.owner('select (select count(*) from public.lab_readings where student_id = $1) + (select count(*) from private.jar_secrets where student_id = $1) as n', [me]))[0].n, '0');
});

test('a closed class keeps its readings as they are', async () => {
  const x = await setup();
  const id = (await handIn(x.ana, x.a1)).attempt_id;
  await read(x.t, id, 0, 1);
  await s.owner('update public.courses set closed_at = now() where id = $1', [x.c.courseId]);
  try {
    await rejects(read(x.t, id, 1, 2), '55000', /closed/);
    assert.equal(Number((await get(x.t, id)).reading.points), 1);
  } finally {
    // A class closed by hand would leave the whole school year looking closed to the files after this one.
    await s.owner('update public.courses set closed_at = null where id = $1', [x.c.courseId]);
  }
});
