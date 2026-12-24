// Admin › People (docs/admin-pages-design.md; migration 20270815120000):
// finding people, one person's page, sign-in off and on, signing out
// everywhere, names, emails and who is an admin.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createTeacher, createUser, enrollStudent } from './lib/fixtures.mjs';

let s;
let admin;
const tag = crypto.randomUUID().slice(0, 6);
const f = {};
before(async () => {
  s = await Session.open('admin-people');
  admin = await createAdmin(s);
  f.teacher = await createTeacher(s, admin);
  f.course = await createCourse(s, f.teacher, `Chemistry ${tag}`, ['Period 2', 'Period 3']);
  f.kim = await enrollStudent(s, f.course.periods[0].code, 'kim');
  f.sam = await enrollStudent(s, f.course.periods[1].code, 'sam');
  f.alex = await createUser(s, 'alex');
  await rename(f.teacher, `Elena Rivera${tag}`);
  await rename(f.kim, `Kim Park${tag}`);
  await rename(f.sam, `Sam Ortiz${tag}`);
  await rename(f.alex, `Alex Guardian${tag}`);
  const { r } = await one(f.kim, 'select public.make_family_code() as r');
  await one(f.alex, 'select public.link_family_code($1) as r', [r.code]);
});
after(async () => {
  await s.close();
});

const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const rejects = (promise, code, part) =>
  assert.rejects(promise, (e) => e.code === code && (!part || e.message.includes(part)), `expected ${code} ${part ?? ''}`);
const rename = (id, name) => s.owner('update public.profiles set display_name = $2 where id = $1', [id, name]);
const people = async (search = null, kind = null, limit = 50, offset = 0, uid = admin) =>
  (await one(uid, 'select public.admin_people($1, $2, $3, $4) as r', [search, kind, limit, offset])).r;
const person = async (id, uid = admin) => (await one(uid, 'select public.admin_person($1) as r', [id])).r;
const names = (r) => r.people.map((p) => p.name.replace(tag, ''));
const newSession = (id) => s.owner('insert into auth.sessions (id, user_id, created_at, updated_at) values (gen_random_uuid(), $1, now(), now())', [id]);
const sessions = async (id) => (await s.owner('select count(*)::int as n from auth.sessions where user_id = $1', [id]))[0].n;

/** The check the API makes before a request, with a sign-in made at `iat`. */
async function request(id, iat = Date.now() / 1000) {
  await s.begin();
  try {
    await s.query('set local role authenticated');
    await s.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: id, role: 'authenticated', iat: Math.floor(iat) })]);
    await s.query('select public.check_sign_in()');
    return 'ok';
  } catch (e) {
    return e.code;
  } finally {
    await s.rollback();
  }
}

test('only admins: a teacher, a student and an observer get nothing', async () => {
  for (const uid of [f.teacher, f.kim, f.alex]) {
    await rejects(people(null, null, 50, 0, uid), '42501');
    await rejects(person(f.sam, uid), '42501');
    for (const [sql, params] of [
      ['select public.admin_set_sign_in($1, false)', [f.sam]],
      ['select public.admin_sign_out_everywhere($1)', [f.sam]],
      ['select public.admin_rename_person($1, $2)', [f.sam, 'X']],
      ['select public.admin_change_email($1, $2)', [f.sam, `x-${tag}@school.test`]],
      ['select public.admin_set_admin($1, true)', [f.teacher]],
    ]) await rejects(s.as(uid, sql, params), '42501');
    assert.deepEqual(await s.as(uid, 'select * from public.sign_in_state'), []);
    assert.deepEqual(await s.as(uid, 'select * from public.admin_changes'), []);
  }
});

test('finding people: by name, email, class and the student an observer follows; every word has to match', async () => {
  const all = await people(tag);
  assert.deepEqual(names(all), ['Alex Guardian', 'Sam Ortiz', 'Kim Park', 'Elena Rivera'], 'by last name');
  assert.deepEqual(all.counts, { all: 4, student: 2, teacher: 1, observer: 1 });
  assert.deepEqual(names(await people(`park${tag}`)), ['Alex Guardian', 'Kim Park'], 'Alex follows Kim');
  assert.deepEqual(names(await people(`CHEMISTRY  ${tag} kim`)), ['Kim Park']);
  assert.deepEqual(names(await people(`${tag} nobody`)), []);
  assert.deepEqual(names(await people(`${tag}%`)), [], 'a percent sign is only a percent sign');
  const { email } = (await s.owner('select email from auth.users where id = $1', [f.sam]))[0];
  assert.deepEqual(names(await people(email.toUpperCase())), ['Sam Ortiz']);

  const teachers = await people(tag, 'teacher');
  assert.deepEqual(names(teachers), ['Elena Rivera']);
  assert.deepEqual(teachers.counts.all, 4, 'the counts are for every kind');
  assert.equal(teachers.people[0].classes, 1);
  assert.equal(teachers.people[0].students, 2);
  assert.deepEqual((await people(tag, 'observer')).people[0].names, [`Kim Park${tag}`]);

  assert.deepEqual(names(await people(tag, null, 2, 0)), ['Alex Guardian', 'Sam Ortiz']);
  assert.deepEqual(names(await people(tag, null, 2, 2)), ['Kim Park', 'Elena Rivera']);
  await rejects(people(null, 'parent'), '22023');
  await rejects(people(null, null, 0), '22023');
});

test("one person's page: classes, observers, and never a score", async () => {
  const kim = await person(f.kim);
  assert.equal(kim.name, `Kim Park${tag}`);
  assert.deepEqual(kim.in_classes, [{ course_id: f.course.courseId, class: `Chemistry ${tag}`, period: 'Period 2', teacher: `Elena Rivera${tag}` }]);
  assert.deepEqual(kim.observers.map((o) => o.id), [f.alex]);
  assert.deepEqual(kim.teaches, []);
  assert.deepEqual(Object.keys(kim).sort(), ['changes', 'confirmed', 'email', 'follows', 'id', 'in_classes', 'last_here', 'me', 'name', 'observers', 'off', 'roles', 'since', 'teaches']);
  const teacher = await person(f.teacher);
  assert.deepEqual(teacher.teaches, [{ course_id: f.course.courseId, class: `Chemistry ${tag}`, periods: ['Period 2', 'Period 3'], students: 2 }]);
  assert.equal(teacher.changes.at(-1).kind, 'invited');
  assert.deepEqual((await person(f.alex)).follows.map((o) => o.id), [f.kim]);
  assert.equal(await person(crypto.randomUUID()), null);
});

test('the Test student: not in the list, not counted, no page, and nothing can be changed', async () => {
  const t = (await one(f.teacher, 'select public.open_test_student($1) as r', [f.course.periods[0].id])).r;
  const [{ student_id: ts }] = await s.owner('select student_id from public.test_students where teacher_id = $1', [f.teacher]);
  assert.ok(t);
  assert.equal((await people(tag)).counts.all, 4);
  assert.equal((await person(f.teacher)).teaches[0].students, 2);
  assert.equal(await person(ts), null);
  await rejects(s.as(admin, 'select public.admin_set_sign_in($1, false)', [ts]), 'P0002');
  await rejects(s.as(admin, 'select public.admin_rename_person($1, $2)', [ts, 'X']), 'P0002');
  // Signing its teacher out ends student view too.
  await newSession(ts);
  await s.as(admin, 'select public.admin_sign_out_everywhere($1)', [f.teacher]);
  assert.equal(await sessions(ts), 0);
  assert.equal(await request(ts, Date.now() / 1000 - 60), 'PT401');
});

test('turning sign-in off: signed out at once, everything kept, and it can be turned back on', async () => {
  await newSession(f.sam);
  assert.equal(await request(f.sam), 'ok');
  await s.as(admin, 'select public.admin_set_sign_in($1, false)', [f.sam]);
  assert.equal(await sessions(f.sam), 0);
  assert.equal(await request(f.sam), 'PT401');
  assert.equal(await request(f.sam, Date.now() / 1000 + 30), 'PT401', 'even with a newer sign-in');
  assert.equal(await request(f.kim), 'ok', 'nobody else');
  assert.equal((await s.owner('select banned_until > now() as b from auth.users where id = $1', [f.sam]))[0].b, true);
  const off = await person(f.sam);
  assert.ok(off.off.at);
  assert.equal(off.in_classes.length, 1, 'still in the class');
  assert.equal((await people(`Sam ${tag}`)).people[0].off, true);
  // Again changes nothing.
  await s.as(admin, 'select public.admin_set_sign_in($1, false)', [f.sam]);
  assert.equal((await person(f.sam)).off.at, off.off.at);

  await s.as(admin, 'select public.admin_set_sign_in($1, true)', [f.sam]);
  await s.as(admin, 'select public.admin_set_sign_in($1, true)', [f.sam]);
  const on = await person(f.sam);
  assert.equal(on.off, null);
  assert.equal((await s.owner('select banned_until from auth.users where id = $1', [f.sam]))[0].banned_until, null);
  assert.equal(await request(f.sam, Date.now() / 1000 + 5), 'ok');
  assert.equal(await request(f.sam, Date.now() / 1000 - 3600), 'PT401', 'a sign-in from before stays ended');
  assert.deepEqual(on.changes.map((c) => c.kind), ['sign_in_on', 'sign_in_off']);
  await rejects(s.as(admin, 'select public.admin_set_sign_in($1, false)', [admin]), '22023', 'your own');
  await rejects(s.as(admin, 'select public.admin_set_sign_in($1, null)', [f.sam]), '22023');
});

test('the check before each request lets visitors through', async () => {
  await s.begin();
  await s.query('set local role anon');
  await s.query('select public.check_sign_in()');
  await s.query(`select set_config('request.jwt.claims', '{"role":"anon"}', true)`);
  await s.query('select public.check_sign_in()');
  await s.rollback();
});

test('changing a name and an email', async () => {
  await s.as(admin, 'select public.admin_rename_person($1, $2)', [f.kim, `  Kimberly   Park${tag} `]);
  assert.equal((await person(f.kim)).name, `Kimberly Park${tag}`);
  await rejects(s.as(admin, 'select public.admin_rename_person($1, $2)', [f.kim, '  ']), '22023');
  await rejects(s.as(admin, 'select public.admin_rename_person($1, $2)', [f.kim, 'x'.repeat(81)]), '22023');

  await s.owner(`insert into auth.identities (provider_id, user_id, identity_data, provider) values ($1::text, $1::uuid, '{"email":"old@x.test","sub":"1"}', 'email')`, [f.kim]);
  const next = `Kim.New-${tag}@School.test`;
  await s.as(admin, 'select public.admin_change_email($1, $2)', [f.kim, ` ${next} `]);
  assert.equal((await person(f.kim)).email, next.toLowerCase());
  assert.deepEqual((await s.owner('select identity_data as d from auth.identities where user_id = $1', [f.kim]))[0].d, { email: next.toLowerCase(), sub: '1' });
  await rejects(s.as(admin, 'select public.admin_change_email($1, $2)', [f.sam, next]), '22023', 'already uses');
  for (const bad of ['', 'kim', 'a b@x.test', 'test-student-1@test-student.invalid']) await rejects(s.as(admin, 'select public.admin_change_email($1, $2)', [f.sam, bad]), '22023');
  const kinds = (await person(f.kim)).changes;
  assert.deepEqual(kinds.map((c) => c.kind), ['email', 'name']);
  assert.deepEqual(kinds[1].detail, { from: `Kim Park${tag}`, to: `Kimberly Park${tag}` });
});

test('making a teacher an admin and taking it back; never yourself, never a student', async () => {
  await s.as(admin, 'select public.admin_set_admin($1, true)', [f.teacher]);
  assert.equal((await people(tag, 'teacher', 50, 0, f.teacher)).counts.teacher, 1, 'the new admin can look');
  await rejects(s.as(f.teacher, 'select public.admin_set_admin($1, false)', [f.teacher]), '22023', 'another admin');
  await s.as(admin, 'select public.admin_set_admin($1, false)', [f.teacher]);
  await s.as(admin, 'select public.admin_set_admin($1, false)', [f.teacher]);
  await rejects(people(null, null, 50, 0, f.teacher), '42501');
  assert.deepEqual((await person(f.teacher)).changes.slice(0, 2).map((c) => c.kind), ['admin_off', 'admin_on']);
  assert.deepEqual((await person(f.teacher)).roles, ['student', 'teacher']);
  await rejects(s.as(admin, 'select public.admin_set_admin($1, true)', [f.kim]), '22023', 'only a teacher');
  // Roles still can't be taken away any other way.
  await rejects(s.owner(`delete from public.user_roles where user_id = $1 and role = 'admin'`, [admin]), '55000');
  await rejects(s.owner(`delete from public.user_roles where user_id = $1 and role = 'teacher'`, [f.teacher]), '55000');
});

test('an observer an admin removes is noted on the student', async () => {
  await s.as(admin, 'select public.remove_parent_link($1, $2)', [f.alex, f.kim]);
  const kim = await person(f.kim);
  assert.deepEqual(kim.observers, []);
  assert.deepEqual([kim.changes[0].kind, kim.changes[0].detail], ['observer_removed', { name: `Alex Guardian${tag}` }]);
});
