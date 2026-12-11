// The school calendar (docs/due-days-design.md Part C): the sync from a
// school's iCal feed (fixture files, read with the app's own parser), kinds
// of day and their times, a period's class on a date (DST-safe), marking days
// by hand, the daily sync's key, and the "This moves N due times" preview.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Session } from './lib/db.mjs';
import { createAdmin, createAssignment, createCourse, createObjective, createPublishedReview, createTeacher } from './lib/fixtures.mjs';
import { parseFeed, schoolYearOf } from '../../lib/school-calendar.ts';

const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../lib/test/fixtures/school-calendar');
const feedOf = (file) => parseFeed(fs.readFileSync(path.join(FIXTURES, file), 'utf8'), '2026-07-01', '2027-06-30');

let s;
let admin;
before(async () => {
  s = await Session.open('school-calendar');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const rejects = (promise, code) => assert.rejects(promise, (e) => e.code === code, `expected ${code}`);
const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const iso = (d) => (d instanceof Date ? d.toISOString() : d);

const A_TIMES = [
  { period: 'Period 1', starts_at: '08:00', ends_at: '08:50' },
  { period: 'Period 3', starts_at: '09:55', ends_at: '10:45' },
];
const B_TIMES = [
  { period: 'Period 2', starts_at: '08:00', ends_at: '08:50' },
  { period: 'Period 4', starts_at: '09:55', ends_at: '10:45' },
];
const LATE_A = [
  { period: 'Period 1', starts_at: '10:00', ends_at: '10:40' },
  { period: 'Period 3', starts_at: '10:50', ends_at: '11:30' },
];

async function newCalendar(t, year = '2026-27') {
  return (await one(t, "select public.save_school_calendar($1, 'google', 'c_school@group.calendar.google.com', 'America/New_York') as id", [year])).id;
}
const sync = async (t, cal, events, tz = 'America/Los_Angeles') =>
  (await one(t, 'select public.sync_school_calendar($1, $2::jsonb, $3) as r', [cal, JSON.stringify(events), tz])).r;
const dayTypes = async (t, cal) =>
  Object.fromEntries((await s.as(t, 'select id, title from public.day_types where school_calendar_id = $1', [cal])).map((r) => [r.title, r.id]));
const setTimes = (t, id, rows) => s.as(t, 'select public.save_day_type_times($1, $2::jsonb)', [id, JSON.stringify(rows)]);
const schoolPeriod = async (t, cal, name) =>
  (await one(t, 'select id from public.school_periods where school_calendar_id = $1 and name = $2', [cal, name])).id;
const meeting = async (t, classId, date) => {
  const r = await one(t, 'select meets_on::text as on, starts_at, ends_at, provisional, day_title from public.period_meeting($1, $2)', [classId, date]);
  return r ? { on: r.on, starts: iso(r.starts_at), ends: iso(r.ends_at), provisional: r.provisional, title: r.day_title } : null;
};

// A teacher with the fixture school's 2026-27 calendar, Day A and Day B
// times set, and a class whose Period 1 meets on A days and Period 2 on B days.
async function fixtureSchool() {
  const t = await createTeacher(s, admin);
  const cal = await newCalendar(t);
  const summary = await sync(t, cal, feedOf('ab-days.ics').events);
  const types = await dayTypes(t, cal);
  await setTimes(t, types['Day A'], A_TIMES);
  await setTimes(t, types['Day B'], B_TIMES);
  const c = await createCourse(s, t, 'Chem', ['Period 1', 'Period 2']);
  const [p1, p2] = c.periods;
  await s.as(t, 'select public.link_school_period($1, $2)', [p1.id, await schoolPeriod(t, cal, 'Period 1')]);
  await s.as(t, 'select public.link_school_period($1, $2)', [p2.id, await schoolPeriod(t, cal, 'Period 2')]);
  return { t, cal, types, summary, c, p1, p2 };
}

test('sync: day events become kinds of day, other events are counted, the feed sets the zone and the year', async () => {
  const { t, cal, summary } = await fixtureSchool();
  assert.equal(summary.days, 169);
  const types = await s.as(t, `select d.title, d.base, d.color is not null as dot, d.times_set_at is not null as set, count(sd.date)::int as days
    from public.day_types d left join public.school_days sd on sd.day_type_id = d.id
   where d.school_calendar_id = $1 group by 1, 2, 3, 4 order by days desc, title`, [cal]);
  assert.deepEqual(types, [
    { title: 'Day B', base: 'B', dot: false, set: true, days: 82 },
    { title: 'Day A', base: 'A', dot: false, set: true, days: 79 },
    { title: 'Day A - Minimum Day', base: 'A', dot: true, set: false, days: 3 },
    // "Day A – Late Start" (en dash) and "Day A - Late Start" are one kind of day.
    { title: 'Day A - Late Start', base: 'A', dot: true, set: false, days: 2 },
    { title: 'Day A - Pep Rally', base: 'A', dot: true, set: false, days: 1 },
    { title: 'Day B - Late Start', base: 'B', dot: true, set: false, days: 1 },
    { title: 'Day B - Minimum Day', base: 'B', dot: true, set: false, days: 1 },
  ]);
  const [c] = await s.as(t, 'select first_day::text, last_day::text, time_zone, ignored_events, synced_at is not null as synced from public.school_calendars where id = $1', [cal]);
  assert.equal(c.first_day, '2026-08-17');
  assert.equal(c.last_day, '2027-06-11');
  assert.equal(c.time_zone, 'America/Los_Angeles'); // the feed's, on the first sync
  assert.ok(c.synced);
  assert.deepEqual(c.ignored_events.map((e) => e.title), ['Winter Break', 'Spring Break', 'Thanksgiving Break']);
  // Irregular Fridays: Friday Oct 30 has school, Friday Nov 6 doesn't.
  const fri = await s.as(t, "select date::text from public.school_days where school_calendar_id = $1 and date in ('2026-10-30', '2026-11-06')", [cal]);
  assert.deepEqual(fri.map((r) => r.date), ['2026-10-30']);
  // The school periods come from the times typed, each with its A/B guess.
  assert.deepEqual(
    await s.as(t, 'select name, meets from public.school_periods where school_calendar_id = $1 order by name', [cal]),
    [{ name: 'Period 1', meets: 'A' }, { name: 'Period 2', meets: 'B' }, { name: 'Period 3', meets: 'A' }, { name: 'Period 4', meets: 'B' }],
  );
});

test("a period's class on a date: A and B periods, the next meeting across a break, daylight saving, the year's end", async () => {
  const { t, p1, p2 } = await fixtureSchool();
  // Mon Dec 14 2026 is a B day: Period 2 meets; Period 1 (A days) next meets Tue Dec 15. PST is UTC-8.
  assert.deepEqual(await meeting(t, p2.id, '2026-12-14'), { on: '2026-12-14', starts: '2026-12-14T16:00:00.000Z', ends: '2026-12-14T16:50:00.000Z', provisional: false, title: 'Day B' });
  assert.equal((await meeting(t, p1.id, '2026-12-14')).on, '2026-12-15');
  // Winter break: from Fri Dec 18 (no school) Period 1's next class is Tue Jan 5 2027 (Jan 4 is a B day).
  assert.equal((await meeting(t, p1.id, '2026-12-18')).on, '2027-01-05');
  // DST ends Sun Nov 1 2026: 8:00 AM is 15:00Z on Fri Oct 30 (PDT) and 16:00Z on Mon Nov 2 (PST).
  assert.equal((await meeting(t, p2.id, '2026-10-30')).starts, '2026-10-30T15:00:00.000Z');
  assert.equal((await meeting(t, p1.id, '2026-11-02')).starts, '2026-11-02T16:00:00.000Z');
  // DST starts Sun Mar 14 2027: Fri Mar 12 (PST) and Mon Mar 15 (PDT).
  assert.equal((await meeting(t, p2.id, '2027-03-12')).starts, '2027-03-12T16:00:00.000Z');
  assert.equal((await meeting(t, p1.id, '2027-03-15')).starts, '2027-03-15T15:00:00.000Z');
  // Past the last day of school: nothing.
  assert.equal(await meeting(t, p1.id, '2027-06-12'), null);
  // "Next class" and "In 2 classes" for each period on its own days.
  const next = await s.as(t, 'select n, meets_on::text as on from public.next_class_meetings($1, 2)', [p1.id]);
  assert.equal(next.length, 2);
  assert.ok(next[0].on < next[1].on);
});

test('a new kind of day uses its base day\'s times (provisionally) until its own are set; a teacher mark wins', async () => {
  const { t, cal, types, p1, p2 } = await fixtureSchool();
  // Wed Dec 16 is "Day B - Minimum Day", times not set: Day B's, provisional.
  assert.deepEqual(await meeting(t, p2.id, '2026-12-16'), { on: '2026-12-16', starts: '2026-12-16T16:00:00.000Z', ends: '2026-12-16T16:50:00.000Z', provisional: true, title: 'Day B - Minimum Day' });
  await setTimes(t, types['Day B - Minimum Day'], [{ period: 'Period 2', starts_at: '08:00', ends_at: '08:35' }]);
  const set = await meeting(t, p2.id, '2026-12-16');
  assert.equal(set.ends, '2026-12-16T16:35:00.000Z');
  assert.equal(set.provisional, false);
  // A kind of day with no base and no times: no class meets.
  const assembly = (await one(t, 'select public.add_day_type($1, $2) as id', [cal, 'Assembly schedule'])).id;
  await s.as(t, "select public.mark_school_days($1, '2026-12-14', '2026-12-14', $2)", [cal, assembly]);
  assert.equal((await meeting(t, p2.id, '2026-12-14')).on, '2026-12-16');
  // Marked as no school: the next B day. "Go back to the school calendar" undoes it.
  await s.as(t, "select public.mark_school_days($1, '2026-12-14', '2026-12-14', null)", [cal]);
  assert.equal((await meeting(t, p2.id, '2026-12-14')).on, '2026-12-16');
  await s.as(t, "select public.clear_school_day_marks($1, '2026-12-14', '2026-12-14')", [cal]);
  assert.equal((await meeting(t, p2.id, '2026-12-14')).on, '2026-12-14');
  // Marked as a Day A: Period 1 meets that day instead.
  await s.as(t, "select public.mark_school_days($1, '2026-12-14', '2026-12-14', $2)", [cal, types['Day A']]);
  assert.equal((await meeting(t, p1.id, '2026-12-14')).on, '2026-12-14');
});

test('a re-sync: a removed day and a changed title; teacher marks are never touched; titles no date uses are hidden, not deleted', async () => {
  const { t, cal, types, p2 } = await fixtureSchool();
  await s.as(t, "select public.mark_school_days($1, '2027-01-12', '2027-01-12', null)", [cal]);
  const r = await sync(t, cal, feedOf('ab-days-changed.ics').events);
  // Tue Dec 15 became "Day A - Minimum Day"; Fri Jan 8 is gone.
  assert.deepEqual(r.changed_dates, ['2026-12-15', '2027-01-08']);
  assert.equal((await one(t, "select count(*)::int as n from public.school_days where school_calendar_id = $1 and date = '2027-01-08'", [cal])).n, 0);
  assert.equal((await meeting(t, p2.id, '2027-01-08')).on, '2027-01-14'); // Jan 12 is marked no school
  assert.equal((await one(t, "select day_type_id from public.school_days where school_calendar_id = $1 and date = '2027-01-12' and source = 'teacher'", [cal])).day_type_id, null);

  // A typo fixed in the school's calendar: the old title stays (with its times), hidden.
  await setTimes(t, types['Day A - Pep Rally'], A_TIMES);
  const events = feedOf('ab-days.ics').events.map((e) => (e.title === 'Day A - Pep Rally' ? { ...e, title: 'Day A - Pep Rally!' } : e));
  await sync(t, cal, events);
  const rows = await s.as(t, "select title, in_use, times_set_at is not null as set from public.day_types where school_calendar_id = $1 and title like 'Day A - Pep%' order by title", [cal]);
  assert.deepEqual(rows, [{ title: 'Day A - Pep Rally', in_use: false, set: true }, { title: 'Day A - Pep Rally!', in_use: true, set: false }]);
});

test('two day events on one date: the more specific title is used, the other flagged', async () => {
  const t = await createTeacher(s, admin);
  const cal = await newCalendar(t);
  await sync(t, cal, [
    { date: '2026-12-16', title: 'Day B', uid: 'a' },
    { date: '2026-12-16', title: 'Day B - Minimum Day', uid: 'b' },
    { date: '2026-12-17', title: 'Day A', uid: 'c' },
  ]);
  const [row] = await s.as(t, "select event_title, other_titles from public.school_days where school_calendar_id = $1 and date = '2026-12-16'", [cal]);
  assert.deepEqual(row, { event_title: 'Day B - Minimum Day', other_titles: ['Day B'] });
});

test('a failed sync keeps the last good days and says why, since when', async () => {
  const { t, cal } = await fixtureSchool();
  const days = async () => (await one(t, 'select count(*)::int as n from public.school_days where school_calendar_id = $1', [cal])).n;
  const before = await days();
  await s.as(t, 'select public.record_school_calendar_sync_error($1, $2)', [cal, "This calendar isn't public."]);
  const [first] = await s.as(t, 'select sync_error, sync_failed_since from public.school_calendars where id = $1', [cal]);
  assert.equal(first.sync_error, "This calendar isn't public.");
  await s.as(t, 'select public.record_school_calendar_sync_error($1, $2)', [cal, "Google Calendar didn't answer."]);
  const [second] = await s.as(t, 'select sync_failed_since from public.school_calendars where id = $1', [cal]);
  assert.deepEqual(second.sync_failed_since, first.sync_failed_since);
  assert.equal(await days(), before);
  await sync(t, cal, feedOf('ab-days.ics').events);
  const [ok] = await s.as(t, 'select sync_error, sync_failed_since from public.school_calendars where id = $1', [cal]);
  assert.deepEqual(ok, { sync_error: null, sync_failed_since: null });
});

test('the daily sync: anon needs the key; only Google calendars of this school year; only the owner reads or changes a calendar', async () => {
  const { t, cal } = await fixtureSchool();
  const other = await createTeacher(s, admin);
  const asAnon = async (sql, params) => {
    await s.begin();
    try {
      await s.query('set local role anon');
      const rows = await s.query(sql, params);
      await s.commit();
      return rows;
    } catch (error) {
      await s.rollback().catch(() => {});
      throw error;
    }
  };
  const key = crypto.randomBytes(32).toString('base64url');
  await rejects(asAnon('select * from public.calendars_to_sync($1)', [key]), '42501');
  await s.owner("insert into private.calendar_sync_keys (key_hash) values (extensions.digest(convert_to($1, 'UTF8'), 'sha256'))", [key]);
  const thisYear = schoolYearOf(new Date());
  const listed = await asAnon('select id from public.calendars_to_sync($1)', [key]);
  assert.equal(listed.some((r) => r.id === cal), thisYear === '2026-27');
  const r = await asAnon('select public.sync_school_calendar_by_key($1, $2, $3::jsonb, null) as r', [key, cal, JSON.stringify(feedOf('ab-days-changed.ics').events)]);
  assert.deepEqual(r[0].r.changed_dates, ['2026-12-15', '2027-01-08']);
  await asAnon('select public.record_school_calendar_sync_error_by_key($1, $2, $3)', [key, cal, 'Offline']);
  await rejects(asAnon('select public.sync_school_calendar_by_key($1, $2, $3::jsonb, null)', ['x'.repeat(43), cal, '[]']), '42501');
  await rejects(asAnon('select public.save_school_calendar($1, $2, $3, $4)', ['2026-27', 'manual', null, 'America/Los_Angeles']), '42501');
  await s.owner('update private.calendar_sync_keys set retired_at = now()');
  await rejects(asAnon('select * from public.calendars_to_sync($1)', [key]), '42501');

  // Another teacher sees nothing and can change nothing.
  assert.deepEqual(await s.as(other, 'select id from public.school_calendars'), []);
  assert.deepEqual(await s.as(other, 'select date from public.school_days where school_calendar_id = $1', [cal]), []);
  await rejects(sync(other, cal, []), '42501');
  await rejects(s.as(other, "select public.mark_school_days($1, '2026-12-14', '2026-12-14', null)", [cal]), '42501');
  await rejects(s.as(t, 'insert into public.school_days (school_calendar_id, date, source) values ($1, current_date, $2)', [cal, 'teacher']), '42501');
});

test('bell times: start before end, 5 AM to 10 PM, each period once', async () => {
  const { t, types } = await fixtureSchool();
  const id = types['Day A - Late Start'];
  await rejects(setTimes(t, id, [{ period: 'Period 1', starts_at: '10:00', ends_at: '09:00' }]), '22023');
  await rejects(setTimes(t, id, [{ period: 'Period 1', starts_at: '04:30', ends_at: '05:20' }]), '22023');
  await rejects(setTimes(t, id, [{ period: 'Period 1', starts_at: 'soon', ends_at: '09:00' }]), '22023');
  await rejects(setTimes(t, id, [...LATE_A, { period: 'period 1', starts_at: '12:00', ends_at: '12:30' }]), '22023');
  await setTimes(t, id, LATE_A);
  assert.equal((await one(t, 'select count(*)::int as n from public.day_type_times where day_type_id = $1', [id])).n, 2);
});

test('marking by hand: the usual week fills the year, Alternate A and B, refilling skips hand marks', async () => {
  const t = await createTeacher(s, admin);
  const cal = (await one(t, "select public.save_school_calendar('2026-27', 'manual', null, 'America/Los_Angeles', '2027-01-04', '2027-01-15') as id")).id;
  const a = (await one(t, 'select public.add_day_type($1, $2) as id', [cal, 'Day A'])).id;
  const b = (await one(t, 'select public.add_day_type($1, $2) as id', [cal, 'Day B'])).id;
  const days = async () =>
    (await s.as(t, `select sd.date::text as date, d.title from public.school_days sd left join public.day_types d on d.id = sd.day_type_id
                     where sd.school_calendar_id = $1 order by sd.date`, [cal])).map((r) => `${r.date} ${r.title ?? '-'}`);
  // Mon/Wed A, Tue/Thu B, no school on Fridays.
  assert.equal((await one(t, 'select public.fill_school_year($1, $2::uuid[]) as n', [cal, [a, b, a, b, null]])).n, 12);
  assert.deepEqual((await days()).slice(0, 7), ['2027-01-04 Day A', '2027-01-05 Day B', '2027-01-06 Day A', '2027-01-07 Day B', '2027-01-08 -', '2027-01-09 -', '2027-01-10 -']);
  // A hand mark, then Alternate A and B over Monday to Friday: the mark stays and takes its turn.
  await s.as(t, "select public.mark_school_days($1, '2027-01-06', '2027-01-06', null)", [cal]);
  await s.as(t, 'select public.fill_school_year($1, $2::uuid[], $3::uuid[])', [cal, [a, a, a, a, a], [a, b]]);
  assert.deepEqual((await days()).slice(0, 12), [
    '2027-01-04 Day A', '2027-01-05 Day B', '2027-01-06 -', '2027-01-07 Day A', '2027-01-08 Day B', '2027-01-09 -', '2027-01-10 -',
    '2027-01-11 Day A', '2027-01-12 Day B', '2027-01-13 Day A', '2027-01-14 Day B', '2027-01-15 Day A',
  ]);
  await rejects(s.as(t, 'select public.sync_school_calendar($1, $2::jsonb)', [cal, '[]']), '22023');
  // "Copy last year's times" into the next year: kinds of day with their times, no marks.
  await s.as(t, 'select public.save_day_type_times($1, $2::jsonb)', [a, JSON.stringify(A_TIMES)]);
  const next = (await one(t, "select public.copy_last_year_calendar('2027-28') as id")).id;
  const copied = await s.as(t, `select d.title, count(tt.*)::int as times from public.day_types d
    left join public.day_type_times tt on tt.day_type_id = d.id where d.school_calendar_id = $1 group by 1 order by 1`, [next]);
  assert.deepEqual(copied, [{ title: 'Day A', times: 2 }, { title: 'Day B', times: 0 }]);
  assert.equal((await one(t, 'select count(*)::int as n from public.school_days where school_calendar_id = $1', [next])).n, 0);
  await rejects(s.as(t, "select public.copy_last_year_calendar('2027-28')"), '23505');
});

// The moves (§3.5), on a calendar built round today so the times are ahead.
const DAY = 86_400_000;
const laDate = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(d);
function upcomingWeekdays(n) {
  const out = [];
  for (let d = new Date(Date.now() + 2 * DAY); out.length < n; d = new Date(d.getTime() + DAY)) {
    const day = new Date(`${laDate(d)}T12:00:00Z`).getUTCDay();
    if (day !== 0 && day !== 6) out.push(laDate(d));
  }
  return out;
}

test('This moves N due times: worked out again, Move and Keep the old times, through the usual deadline rules', async () => {
  const t = await createTeacher(s, admin);
  const year = schoolYearOf(new Date());
  const cal = await newCalendar(t, year);
  const days = upcomingWeekdays(16);
  const ab = days.map((date, i) => ({ date, title: i % 2 === 0 ? 'Day A' : 'Day B', uid: `d${i}` }));
  await sync(t, cal, ab);
  const types = await dayTypes(t, cal);
  await setTimes(t, types['Day A'], A_TIMES);
  await setTimes(t, types['Day B'], B_TIMES);
  const late = (await one(t, 'select public.add_day_type($1, $2) as id', [cal, 'Day A - Late Start'])).id;
  await setTimes(t, late, LATE_A);
  const c = await createCourse(s, t, 'Chem', ['Period 1'], year);
  const p1 = c.periods[0];
  await s.as(t, 'select public.link_school_period($1, $2)', [p1.id, await schoolPeriod(t, cal, 'Period 1')]);

  const skill = await createObjective(s, t, 10, 'Moles', c.courseId);
  const review = await createPublishedReview(s, t, [skill.objectiveId], 'Moles practice', c.courseId);
  const formative = await createAssignment(s, t, { reviewId: review, classId: p1.id, mode: 'formative' });
  const review2 = await createPublishedReview(s, t, [skill.objectiveId], 'Graded practice', c.courseId);
  const graded = await createAssignment(s, t, { reviewId: review2, classId: p1.id, mode: 'graded', dueInSeconds: 3600 });
  const { id: activity } = await one(t, 'select public.add_lab_activity($1, null, $2) as id', [c.courseId, 'titration']);
  const { id: lab } = await one(t, "select public.create_lab_assignment($1, $2, now() - interval '1 hour', now() + interval '1 hour', true) as id", [activity, p1.id]);
  const { id: testId } = await one(t, "select public.create_test($1, null, 'Moles quiz', 'quiz') as id", [c.courseId]);
  await s.as(t, "select public.update_test($1, 'Moles quiz', 'quiz', null, 45, true, true)", [testId]);
  await s.as(t, 'select public.create_test_question($1, null, $2, $3, 1, null, 1)', [testId, 'Q', ['Right', 'Wrong 1', 'Wrong 2', 'Wrong 3']]);
  await s.as(t, 'select public.publish_test($1)', [testId]);
  const { id: quiz } = await one(t, "select public.assign_test($1, $2, now() + interval '1 day', now() + interval '1 day 1 hour', true, '{}', 'after_close', false) as id", [testId, p1.id]);

  // A days are days[0], [2], [4], …; due on the 2nd and 3rd A days.
  const [a1, a2, a3] = [days[2], days[4], days[6]];
  const setDay = (kind, id, day, rule) => one(t, 'select public.set_item_due_day($1, $2, $3, $4) as r', [kind, id, day, rule]);
  assert.equal((await setDay('practice', formative, a1, 'start_of_class')).r.state, 'move');
  assert.equal((await setDay('practice', graded, a2, 'start_of_class')).r.state, 'move');
  await setDay('lab', lab, a2, 'end_of_day');
  await setDay('quiz', quiz, a3, 'end_of_class');
  const at = async () => ({
    formative: iso((await one(t, 'select due_at from public.assignments where id = $1', [formative])).due_at),
    graded: iso((await one(t, 'select due_at from public.assignments where id = $1', [graded])).due_at),
    lab: iso((await one(t, 'select due_at from public.lab_assignments where id = $1', [lab])).due_at),
    quiz: await one(t, 'select opens_at, closes_at from public.assessment_assignments where id = $1', [quiz]),
  });
  const startOf = async (date, hhmm) => iso((await s.owner("select (($1::date + $2::time) at time zone 'America/Los_Angeles') as t", [date, hhmm]))[0].t);
  let now = await at();
  assert.equal(now.formative, await startOf(a1, '08:00'));
  assert.equal(now.graded, await startOf(a2, '08:00'));
  assert.equal(now.lab, await startOf(a2, '23:59'));
  assert.equal(iso(now.quiz.opens_at), await startOf(a3, '08:00'));
  assert.equal(iso(now.quiz.closes_at), await startOf(a3, '08:50'));
  const moves = async () => s.as(t, 'select kind, item_id, state, time_limit_minutes from public.calendar_moves($1) order by kind', [cal]);
  assert.deepEqual(await moves(), []);

  // The school's calendar makes a1, a2 and a3 late starts; a sync records a
  // pending change. The lab is due at the end of the day, so it doesn't move.
  const changed = ab.map((e) => ([a1, a2, a3].includes(e.date) ? { ...e, title: 'Day A - Late Start' } : e));
  const r = await sync(t, cal, changed);
  assert.equal(r.moves, 3);
  assert.equal((await one(t, "select count(*)::int as n from public.calendar_changes where school_calendar_id = $1 and status = 'pending'", [cal])).n, 1);
  const states = async () => (await moves()).map((m) => `${m.item_id === formative ? 'formative' : m.item_id === graded ? 'graded' : m.kind} ${m.state}`).sort();
  assert.deepEqual(await states(), ['formative move', 'graded move', 'quiz move']);
  // A 45-minute quiz in a 40-minute class: the page warns.
  assert.equal((await moves()).find((m) => m.kind === 'quiz').time_limit_minutes, 45);

  // Move all but the formative practice: it stays and becomes exact.
  const ticked = (await moves()).filter((m) => m.item_id !== formative).map((m) => ({ kind: m.kind, id: m.item_id }));
  assert.equal((await one(t, 'select public.apply_calendar_moves($1, $2::jsonb) as n', [cal, JSON.stringify(ticked)])).n, 2);
  now = await at();
  assert.equal(now.formative, await startOf(a1, '08:00'));
  assert.equal(now.graded, await startOf(a2, '10:00'));
  assert.equal(iso(now.quiz.opens_at), await startOf(a3, '10:00'));
  assert.equal(iso(now.quiz.closes_at), await startOf(a3, '10:40'));
  assert.equal((await one(t, 'select due_rule from public.assignments where id = $1', [formative])).due_rule, 'exact');
  const log = await s.as(t, 'select reason from public.assignment_deadline_changes where assignment_id = $1 order by id', [graded]);
  assert.match(log.at(-1).reason, /^School calendar: Day A - Late Start, \w{3} \d+$/);
  assert.equal((await one(t, 'select status from public.calendar_changes where school_calendar_id = $1', [cal])).status, 'applied');

  // Back to plain Day A: graded practice can't move earlier; the graded quiz
  // would, unticked. "Keep the old times" keeps the quiz (now exact).
  await sync(t, cal, ab);
  assert.deepEqual(await states(), ['graded graded_earlier', 'quiz earlier']);
  await one(t, 'select public.keep_calendar_times($1) as n', [cal]);
  assert.deepEqual(await states(), ['graded graded_earlier']);
  assert.equal((await one(t, 'select due_rule from public.assessment_assignments where id = $1', [quiz])).due_rule, 'exact');
  assert.equal((await one(t, 'select status from public.calendar_changes where school_calendar_id = $1 order by detected_at desc limit 1', [cal])).status, 'kept');

  // A removed day: graded practice moves to the period's next class (later).
  const gone = ab.filter((e) => e.date !== a2);
  await sync(t, cal, gone);
  const g = (await moves()).find((m) => m.item_id === graded);
  assert.equal(g.state, 'move');
  await one(t, 'select public.apply_calendar_moves($1, $2::jsonb) as n', [cal, JSON.stringify([{ kind: 'practice', id: graded }])]);
  assert.equal((await at()).graded, await startOf(a3, '08:00'));

  await s.as(t, 'select public.set_item_due_day($1, $2, $3, $4)', ['lab', lab, a3, 'end_of_day']);
  assert.equal((await one(t, 'select count(*)::int as n from public.lab_deadline_changes where lab_assignment_id = $1', [lab])).n, 2);
  await rejects(s.as(t, 'select public.set_item_due_day($1, $2, $3, $4)', ['quiz', quiz, a3, 'start_of_class']), '22023');
  const other = await createTeacher(s, admin);
  await rejects(s.as(other, 'select public.set_item_due_day($1, $2, $3, $4)', ['practice', formative, a3, 'start_of_class']), '42501');
  await rejects(s.as(other, 'select * from public.calendar_moves($1)', [cal]), '42501');
});

test('switching a Google calendar to by hand and back keeps kinds of day, times, linked periods and hand marks', async () => {
  const { t, cal, types, p1, p2 } = await fixtureSchool();
  const counts = async () =>
    one(t, `select
      (select count(*)::int from public.day_types where school_calendar_id = $1) as types,
      (select count(*)::int from public.day_type_times tt join public.day_types d on d.id = tt.day_type_id where d.school_calendar_id = $1) as times,
      (select count(*)::int from public.school_periods where school_calendar_id = $1) as periods,
      (select count(*)::int from public.classes where id = any($2::uuid[]) and school_period_id is not null) as linked,
      (select count(*)::int from public.school_days where school_calendar_id = $1 and source = 'calendar') as synced,
      (select count(*)::int from public.school_days where school_calendar_id = $1 and source = 'teacher') as marks`, [cal, [p1.id, p2.id]]);
  await s.as(t, "select public.mark_school_days($1, '2026-12-14', '2026-12-14', null)", [cal]);
  const before = await counts();
  assert.ok(before.synced > 100);
  const { first_day: first, last_day: last, time_zone: tz } = await one(t, 'select first_day::text, last_day::text, time_zone from public.school_calendars where id = $1', [cal]);

  // "Mark days by hand instead" (what switchToManual sends).
  assert.equal((await one(t, "select public.save_school_calendar('2026-27', 'manual', null, $1, $2, $3) as id", [tz, first, last])).id, cal);
  const manual = await counts();
  assert.deepEqual(manual, { ...before, synced: 0 });
  const row = await one(t, 'select source, google_calendar_id, sync_error, synced_at from public.school_calendars where id = $1', [cal]);
  assert.deepEqual(row, { source: 'manual', google_calendar_id: null, sync_error: null, synced_at: null });
  // The usual week fills the year around the hand mark.
  await s.as(t, 'select public.fill_school_year($1, $2::uuid[])', [cal, Array(5).fill(types['Day A'])]);
  assert.equal((await meeting(t, p1.id, '2026-12-15')).on, '2026-12-15', 'every weekday is Day A now');
  assert.equal((await meeting(t, p1.id, '2026-12-14')).on, '2026-12-15', 'the hand mark (no school) stayed');

  // "Use a Google Calendar instead": hand marks (the usual week too) still win until cleared.
  await s.as(t, "select public.save_school_calendar('2026-27', 'google', 'c_school@group.calendar.google.com', $1)", [tz]);
  await sync(t, cal, feedOf('ab-days.ics').events);
  const back = await counts();
  assert.equal(back.synced, before.synced);
  assert.equal(back.types, before.types);
  assert.equal(back.linked, 2);
  assert.ok(back.marks > before.marks);
  assert.equal(await meeting(t, p2.id, '2026-12-15'), null, 'every day is still Day A (filled), so Period 2 never meets');
  await s.as(t, 'select public.clear_school_day_marks($1, null, null)', [cal]);
  assert.equal((await meeting(t, p2.id, '2026-12-14')).on, '2026-12-14', "cleared: Mon Dec 14 is the calendar's Day B again");
});

test('a calendar link (a school website, https) is saved like a Calendar ID; http, user:password@ and other text are refused', async () => {
  const t = await createTeacher(s, admin);
  const link = 'https://www.example-school.org/about/calendar/?export=1&t=1796953589&outlook=1';
  const save = (id) => one(t, "select public.save_school_calendar('2026-27', 'google', $1, 'America/Los_Angeles') as id", [id]);
  const cal = (await save(link)).id;
  assert.equal((await one(t, 'select google_calendar_id from public.school_calendars where id = $1', [cal])).google_calendar_id, link);
  for (const bad of ['http://www.example-school.org/cal.ics', 'https://user:pw@example-school.org/cal.ics', 'https://', 'webcal://example-school.org/cal.ics', 'https://example-school.org/a b.ics', `https://example-school.org/${'x'.repeat(300)}`]) {
    await assert.rejects(save(bad), (e) => e.code === '22023' || e.code === '23514', bad);
  }
  await sync(t, cal, feedOf('ab-days.ics').events);
  assert.ok((await one(t, "select count(*)::int as n from public.school_days where school_calendar_id = $1 and source = 'calendar'", [cal])).n > 100);
});

test('a feed that covers a window: synced days before today that it no longer has are kept; today and later follow the feed', async () => {
  const { t, cal } = await fixtureSchool();
  const synced = async () => (await s.as(t, "select date::text from public.school_days where school_calendar_id = $1 and source = 'calendar' order by date", [cal])).map((r) => r.date);
  const all = await synced();
  const today = (await one(t, "select (now() at time zone 'America/Los_Angeles')::date::text as d")).d;
  // The export now starts 2 months back and no longer has the last 5 school days.
  const windowStart = (await one(t, "select ((now() at time zone 'America/Los_Angeles')::date - 61)::text as d")).d;
  const dropped = all.slice(-5);
  const events = feedOf('ab-days.ics').events.filter((e) => e.date >= windowStart && !dropped.includes(e.date));
  await sync(t, cal, events);
  const after = await synced();
  for (const d of all.filter((d) => d < today)) assert.ok(after.includes(d), `past day ${d} kept`);
  for (const d of dropped.filter((d) => d >= today)) assert.ok(!after.includes(d), `future day ${d} removed`);
  // A past day the feed still has is updated as before.
  const past = events.find((e) => e.date < today && e.title === 'Day A');
  if (past) {
    await sync(t, cal, events.map((e) => (e.date === past.date ? { ...e, title: 'Day B' } : e)));
    assert.equal((await one(t, "select d.title from public.school_days s join public.day_types d on d.id = s.day_type_id where s.school_calendar_id = $1 and s.date = $2", [cal, past.date])).title, 'Day B');
  }
});
