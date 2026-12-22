// Calendar view on student Home (docs/hand-in-grader-calendar-design.md,
// Part 3; queue C1): my_no_school_days, the no-school weekdays from the
// school calendars of a student's teachers. Run as the student.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createTeacher, enrollStudent } from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('home-calendar');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const rejects = (promise, code) => assert.rejects(promise, (e) => e.code === code, `expected ${code}`);
const days = async (uid, from, to) =>
  (await s.as(uid, 'select day::text as d from public.my_no_school_days($1, $2)', [from, to])).map((r) => r.d);

// A teacher's 2026-27 calendar from first to last, with a school day on each
// date in `schoolDays` (synced) and a teacher's "no school" mark on each in `marks`.
async function calendar(teacher, { first = '2027-01-04', last = '2027-01-29', schoolDays = [], marks = [] } = {}) {
  const [{ id }] = await s.owner(
    `insert into public.school_calendars (teacher_id, school_year, source, first_day, last_day)
     values ($1, '2026-27', 'manual', $2, $3) returning id`,
    [teacher, first, last],
  );
  const [{ id: dayA }] = await s.owner("insert into public.day_types (school_calendar_id, title) values ($1, 'Day A') returning id", [id]);
  for (const d of schoolDays) {
    await s.owner("insert into public.school_days (school_calendar_id, date, source, day_type_id) values ($1, $2, 'calendar', $3)", [id, d, dayA]);
  }
  for (const d of marks) {
    await s.owner("insert into public.school_days (school_calendar_id, date, source, day_type_id) values ($1, $2, 'teacher', null)", [id, d]);
  }
  return id;
}

// Mon Jan 11 to Fri Jan 15, 2027 are school days except Wed Jan 13.
const WEEK = ['2027-01-11', '2027-01-12', '2027-01-14', '2027-01-15'];

test('a student gets the weekdays with no school, inside the school year only', async () => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chemistry');
  const student = await enrollStudent(s, c.periods[0].code);
  await calendar(t, { schoolDays: [...WEEK, '2027-01-18'], marks: ['2027-01-15'] });

  // Jan 13 has no day; Jan 15 is a school day the teacher marked no school.
  // Jan 16-17 is a weekend (never returned); Jan 18 is a school day.
  assert.deepEqual(await days(student, '2027-01-11', '2027-01-18'), ['2027-01-13', '2027-01-15']);
  // Before the first day of school: nothing (the calendar doesn't cover it).
  assert.deepEqual(await days(student, '2026-12-28', '2027-01-01'), []);
});

test('a calendar with no days says nothing; with two teachers, a day is off only when both say so', async () => {
  const t1 = await createTeacher(s, admin);
  const t2 = await createTeacher(s, admin);
  const c1 = await createCourse(s, t1, 'Chemistry');
  const c2 = await createCourse(s, t2, 'Physics');
  const student = await enrollStudent(s, c1.periods[0].code);
  await s.as(student, 'select public.join_class($1)', [c2.periods[0].code]);

  // Teacher 2 started a calendar but never filled it: every day would look like no school.
  await calendar(t2);
  await calendar(t1, { schoolDays: WEEK });
  assert.deepEqual(await days(student, '2027-01-11', '2027-01-15'), ['2027-01-13']);
});

test('two calendars that disagree: school in either means it is shown as a school day', async () => {
  const t1 = await createTeacher(s, admin);
  const t2 = await createTeacher(s, admin);
  const c1 = await createCourse(s, t1, 'Chemistry');
  const c2 = await createCourse(s, t2, 'Physics');
  const student = await enrollStudent(s, c1.periods[0].code);
  await s.as(student, 'select public.join_class($1)', [c2.periods[0].code]);
  await calendar(t1, { schoolDays: WEEK });
  await calendar(t2, { schoolDays: [...WEEK, '2027-01-13'], marks: ['2027-01-12'] });
  // Jan 12: off for teacher 2 only. Jan 13: off for teacher 1 only. Neither is off for both.
  assert.deepEqual(await days(student, '2027-01-11', '2027-01-15'), []);
});

test('only the student\'s own active classes count; others are refused or get nothing', async () => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chemistry');
  const student = await enrollStudent(s, c.periods[0].code);
  await calendar(t, { schoolDays: WEEK });
  assert.deepEqual(await days(student, '2027-01-11', '2027-01-15'), ['2027-01-13']);

  // A student in another teacher's class doesn't see this teacher's days.
  const other = await createTeacher(s, admin);
  const oc = await createCourse(s, other, 'Biology');
  const stranger = await enrollStudent(s, oc.periods[0].code);
  assert.deepEqual(await days(stranger, '2027-01-11', '2027-01-15'), []);

  // Removed: nothing.
  await s.as(t, 'select public.remove_student($1, $2)', [c.periods[0].id, student]);
  assert.deepEqual(await days(student, '2027-01-11', '2027-01-15'), []);

  // The teacher has no classes as a student: nothing. Signed-out visitors can't call it.
  assert.deepEqual(await days(t, '2027-01-11', '2027-01-15'), []);
  const [{ ok }] = await s.owner("select has_function_privilege('anon', 'public.my_no_school_days(date, date)', 'execute') as ok");
  assert.equal(ok, false);

  // Ranges: wrong order, too long, or missing are refused.
  await rejects(days(stranger, '2027-01-15', '2027-01-11'), '22023');
  await rejects(days(stranger, '2027-01-01', '2027-06-01'), '22023');
  await rejects(days(stranger, null, '2027-01-11'), '22023');
});
