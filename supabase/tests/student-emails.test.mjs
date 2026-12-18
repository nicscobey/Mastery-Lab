// Message students: a teacher reads the sign-in emails of their own active
// students, and nobody else's. Runs as the teacher, another teacher, the
// student and anon; anything not allowed gets nothing or is refused.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createTeacher, enrollStudent } from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('student-emails');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const rejects = (promise, code) => assert.rejects(promise, (e) => e.code === code, `expected ${code}`);
const emails = async (uid, ids) =>
  (await s.as(uid, 'select student_id, email from public.student_emails($1::uuid[]) order by email', [ids])).map((r) => [r.student_id, r.email]);
const emailOf = async (id) => (await s.owner('select lower(email) as e from auth.users where id = $1', [id]))[0].e;

test('a teacher gets their active students\' emails, in every period; not removed students or anyone else\'s', async () => {
  const t = await createTeacher(s, admin);
  const other = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chemistry', ['Period 1', 'Period 2']);
  const o = await createCourse(s, other, 'Physics');
  const a = await enrollStudent(s, c.periods[0].code, 'ana');
  const b = await enrollStudent(s, c.periods[1].code, 'ben');
  const gone = await enrollStudent(s, c.periods[0].code, 'gone');
  const theirs = await enrollStudent(s, o.periods[0].code, 'theirs');
  await s.as(t, 'select public.remove_student($1, $2)', [c.periods[0].id, gone]);

  const got = await emails(t, [a, b, gone, theirs, t]);
  assert.deepEqual(got, [[a, await emailOf(a)], [b, await emailOf(b)]]);
  // The other teacher sees only their own student.
  assert.deepEqual(await emails(other, [a, b, theirs]), [[theirs, await emailOf(theirs)]]);
  // A student in both teachers' classes: each teacher sees them.
  await s.as(a, 'select public.join_class($1)', [o.periods[0].code]);
  assert.deepEqual((await emails(other, [a])).length, 1);
  assert.deepEqual(await emails(t, []), []);
});

test('students, anon and too many ids are refused', async () => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chemistry');
  const a = await enrollStudent(s, c.periods[0].code, 'ana');
  const b = await enrollStudent(s, c.periods[0].code, 'ben');
  // A student can't read a classmate's email (or their own this way).
  await rejects(emails(a, [a, b]), '42501');
  await rejects(
    s.query('set role anon').then(() => s.query('select * from public.student_emails($1::uuid[])', [[a]])).finally(() => s.query('reset role')),
    '42501',
  );
  await rejects(s.as(t, 'select * from public.student_emails(null)'), '22023');
  const many = Array.from({ length: 2001 }, () => crypto.randomUUID());
  await rejects(emails(t, many), '22023');
});
