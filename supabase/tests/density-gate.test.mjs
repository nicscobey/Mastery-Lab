// The density lab is Coming soon: teachers preview it in the page (nothing is
// saved, and the database is never called). The database itself refuses it:
// no one can start an attempt by calling the server directly, and it can't be
// added to a unit. Runs with the migrations exactly as they ship
// (density-attempts.test.mjs opens the gate to test the attempts themselves).
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { assignLabTo, createAdmin, createClass, createTeacher, createUser, enrollStudent } from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('density-gate');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const start = (uid, lab, mode = 'guided', startNew = false, assignment = null) =>
  s.as(uid, 'select public.start_lab_attempt($1, $2, $3::public.lab_mode, $4, $5) as r', [lab, '1.1.0', mode, startNew, assignment]);
const refused = (promise, message) => assert.rejects(promise, (e) => e.code === '22023' && message.test(e.message));
const counts = async () =>
  (await s.owner("select (select count(*)::int from public.lab_attempts where lab_id = 'density') as attempts, (select count(*)::int from private.density_secrets) as secrets"))[0];

test('a student calling start_lab_attempt directly is refused, in every mode, and nothing is stored', async () => {
  const teacher = await createTeacher(s, admin);
  const { code } = await createClass(s, teacher);
  const enrolled = await enrollStudent(s, code);
  const loose = await createUser(s, 'student');
  const was = await counts();
  for (const uid of [enrolled, loose])
    for (const mode of ['guided', 'free_play'])
      for (const startNew of [false, true]) await refused(start(uid, 'density', mode, startNew), /unknown lab/);
  assert.deepEqual(await counts(), was);
  // The same student can start the lab that is available, once it's assigned.
  assert.equal((await start(enrolled, 'titration', 'guided', false, await assignLabTo(s, admin, enrolled)))[0].r.lab_id, 'titration');
});

test('a teacher is refused too: their Preview never needs an attempt', async () => {
  const teacher = await createTeacher(s, admin);
  await assert.rejects(start(teacher, 'density'), (e) => ['22023', '42501'].includes(e.code));
});

test("the lab can't be added to a unit while it's Coming soon", async () => {
  const teacher = await createTeacher(s, admin);
  const { classId } = await createClass(s, teacher);
  const [{ course_id: courseId }] = await s.owner('select course_id from public.classes where id = $1', [classId]);
  await refused(s.as(teacher, "select public.add_lab_activity($1, null, 'density') as id", [courseId]), /available yet/);
});
