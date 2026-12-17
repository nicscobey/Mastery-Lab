// Very different school schedules (docs/due-days-design.md §2.2–2.4), all
// with the same general model: kinds of day, each with bell times for every
// weekday and/or for some weekdays; "<kind> - <anything>" borrows its kind's
// times until its own are set. Nothing about any one school is in the code:
// each school here is a fixture. For every sample date the test checks every
// period's start and end (in the school's zone) through period_meeting, the
// function "Next class", due times and the calendar-change preview all use.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createTeacher } from './lib/fixtures.mjs';
import { parseFeed } from '../../lib/school-calendar.ts';

const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../lib/test/fixtures/school-calendar');
const ZONE = 'America/Los_Angeles';

let s;
let admin;
before(async () => {
  s = await Session.open('school-schedules');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const P = (n) => `Period ${n}`;
const local = (iso) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));

/** Bell rows from "P1 8:00-9:15, P2 9:25-10:40" (24-hour). */
const rows = (text) =>
  text.split(',').map((part) => {
    const [, n, a, b] = /P(\d+)\s+(\d{1,2}:\d{2})-(\d{1,2}:\d{2})/.exec(part.trim());
    return { period: P(n), starts_at: a.padStart(5, '0'), ends_at: b.padStart(5, '0') };
  });

async function feedCalendar(t, file, kinds = []) {
  const cal = (await one(t, "select public.save_school_calendar('2026-27', 'google', $1, $2) as id", [`c_${file.replace(/\W/g, '')}@group.calendar.google.com`, ZONE])).id;
  await syncFile(t, cal, file, kinds);
  return cal;
}
async function syncFile(t, cal, file, kinds = []) {
  const feed = parseFeed(fs.readFileSync(path.join(FIXTURES, file), 'utf8'), '2026-07-01', '2027-06-30', kinds);
  return (await one(t, 'select public.sync_school_calendar($1, $2::jsonb, $3) as r', [cal, JSON.stringify(feed.events), feed.timeZone])).r;
}
async function kindId(t, cal, title) {
  const r = await one(t, 'select id from public.day_types where school_calendar_id = $1 and title = $2', [cal, title]);
  assert.ok(r, `kind of day ${title}`);
  return r.id;
}
const setTimes = async (t, cal, title, text, weekdays = []) =>
  s.as(t, 'select public.save_day_type_times($1, $2::jsonb, null, $3::integer[])', [await kindId(t, cal, title), JSON.stringify(rows(text)), weekdays]);

/** A class for each of periods 1..n, each linked to the school period of the same name. */
async function classes(t, cal, n) {
  const c = await createCourse(s, t, `Course ${n}`, Array.from({ length: n }, (_, i) => P(i + 1)));
  const byName = {};
  for (const p of c.periods) {
    const sp = await one(t, 'select id from public.school_periods where school_calendar_id = $1 and name = $2', [cal, p.label]);
    if (sp) await s.as(t, 'select public.link_school_period($1, $2)', [p.id, sp.id]);
    byName[p.label] = p.id;
  }
  return byName;
}

/** Every period meeting on a date: { "Period 1": "08:00-09:15", … }, plus which are borrowed (provisional). */
async function schedule(t, cls, date) {
  const out = {};
  const borrowed = new Set();
  for (const [name, id] of Object.entries(cls)) {
    const m = await one(t, 'select meets_on::text as on, starts_at, ends_at, provisional, day_title from public.period_meeting($1, $2)', [id, date]);
    if (m && m.on === date) {
      out[name] = `${local(m.starts_at)}-${local(m.ends_at)}`;
      if (m.provisional) borrowed.add(m.day_title);
    }
  }
  return { times: out, borrowed: [...borrowed] };
}
const expectDay = async (t, cls, date, text, borrowed = []) => {
  const want = Object.fromEntries(text ? rows(text).map((r) => [r.period, `${r.starts_at}-${r.ends_at}`]) : []);
  const got = await schedule(t, cls, date);
  assert.deepEqual(got.times, want, date);
  assert.deepEqual(got.borrowed, borrowed, `${date} borrowed`);
};

test('the same schedule every day (by hand): every weekday, all periods', async () => {
  const t = await createTeacher(s, admin);
  const cal = (await one(t, "select public.save_school_calendar('2026-27', 'manual', null, $1, '2026-08-17', '2027-06-11') as id", [ZONE])).id;
  const regular = (await one(t, "select public.add_day_type($1, 'Regular') as id", [cal])).id;
  const bell = 'P1 8:00-8:50, P2 8:55-9:45, P3 9:50-10:40, P4 10:45-11:35, P5 12:15-13:05, P6 13:10-14:00';
  await setTimes(t, cal, 'Regular', bell);
  await s.as(t, 'select public.fill_school_year($1, $2::uuid[])', [cal, Array(5).fill(regular)]);
  const cls = await classes(t, cal, 6);
  // Mon, Wed, Fri in standard time, and a Tuesday in daylight time: the same local times.
  for (const date of ['2026-12-14', '2026-12-16', '2026-12-18', '2026-09-15']) await expectDay(t, cls, date, bell);
  // A weekend: no school, so each period's next class is Monday.
  await expectDay(t, cls, '2026-12-19', '');
  assert.equal((await one(t, 'select meets_on::text as on from public.period_meeting($1, $2)', [cls[P(1)], '2026-12-19'])).on, '2026-12-21');
});

test('a 6-day rotation (Day 1-Day 6) that skips holidays; "Day 3 - Minimum Day" borrows Day 3, then has its own', async () => {
  const t = await createTeacher(s, admin);
  const cal = await feedCalendar(t, 'rotation-6-day.ics');
  const kinds = (await s.as(t, 'select k.title, p.title as parent from public.day_types k left join public.day_types p on p.id = k.parent_id where k.school_calendar_id = $1 order by k.title', [cal]));
  assert.deepEqual(kinds, [
    { title: 'Day 1', parent: null }, { title: 'Day 2', parent: null }, { title: 'Day 3', parent: null },
    { title: 'Day 3 - Minimum Day', parent: 'Day 3' }, { title: 'Day 4', parent: null }, { title: 'Day 5', parent: null }, { title: 'Day 6', parent: null },
  ]);
  // 7 periods over 4 slots: each day drops some.
  const slots = ['8:00-9:00', '9:10-10:10', '10:20-11:20', '12:00-13:00'];
  const day = (periods) => periods.map((p, i) => `P${p} ${slots[i]}`).join(', ');
  const rotation = { 1: [1, 2, 3, 4], 2: [5, 6, 7, 1], 3: [2, 3, 4, 5], 4: [6, 7, 1, 2], 5: [3, 4, 5, 6], 6: [7, 1, 2, 3] };
  for (const [n, periods] of Object.entries(rotation)) await setTimes(t, cal, `Day ${n}`, day(periods));
  const cls = await classes(t, cal, 7);
  // Tue Nov 24 is Day 1; Thanksgiving (Nov 25-27) is skipped and Mon Nov 30 is Day 2, not a reset to Day 1.
  await expectDay(t, cls, '2026-11-24', day(rotation[1]));
  await expectDay(t, cls, '2026-11-25', '');
  await expectDay(t, cls, '2026-11-30', day(rotation[2]));
  await expectDay(t, cls, '2026-12-01', day(rotation[3]));
  await expectDay(t, cls, '2026-12-04', day(rotation[6]));
  // Period 4 doesn't meet on Day 2 (Mon Nov 30) or Day 4 (Wed Dec 2): its next class after Monday is Tue Dec 1 (Day 3).
  assert.equal((await one(t, 'select meets_on::text as on from public.period_meeting($1, $2)', [cls[P(4)], '2026-11-30'])).on, '2026-12-01');
  // Wed Dec 9 is "Day 3 - Minimum Day": Day 3's times, borrowed, until it has its own.
  await expectDay(t, cls, '2026-12-09', day(rotation[3]), ['Day 3 - Minimum Day']);
  await setTimes(t, cal, 'Day 3 - Minimum Day', 'P2 8:00-8:40, P3 8:50-9:30, P4 9:40-10:20, P5 10:30-11:10');
  await expectDay(t, cls, '2026-12-09', 'P2 8:00-8:40, P3 8:50-9:30, P4 9:40-10:20, P5 10:30-11:10');
});

test('odd/even block days: the teacher counts "Odd Day" and "Even Day"; "Even Day - Late Start" borrows Even Day', async () => {
  const t = await createTeacher(s, admin);
  const cal = await feedCalendar(t, 'odd-even.ics');
  // Not "Day …" titles: nothing is a school day until the teacher says which titles are kinds of day.
  assert.equal((await one(t, "select count(*)::int as n from public.school_days where school_calendar_id = $1", [cal])).n, 0);
  for (const title of ['Odd Day', 'Even Day']) await s.as(t, 'select public.add_day_type($1, $2)', [cal, title]);
  const kindsNow = (await s.as(t, 'select title from public.day_types where school_calendar_id = $1', [cal])).map((r) => r.title);
  await syncFile(t, cal, 'odd-even.ics', kindsNow);
  const titles = (await s.as(t, 'select k.title, p.title as parent from public.day_types k left join public.day_types p on p.id = k.parent_id where k.school_calendar_id = $1 order by k.title', [cal]));
  assert.deepEqual(titles, [{ title: 'Even Day', parent: null }, { title: 'Even Day - Late Start', parent: 'Even Day' }, { title: 'Odd Day', parent: null }]);
  const ignored = (await one(t, 'select ignored_events from public.school_calendars where id = $1', [cal])).ignored_events.map((e) => e.title);
  assert.deepEqual(ignored.sort(), ['Thanksgiving Break', 'Winter Concert']);

  const odd = 'P1 8:00-9:30, P3 9:40-11:10, P5 12:00-13:30';
  const even = 'P2 8:00-9:30, P4 9:40-11:10, P6 12:00-13:30';
  await setTimes(t, cal, 'Odd Day', odd);
  await setTimes(t, cal, 'Even Day', even);
  const cls = await classes(t, cal, 6);
  await expectDay(t, cls, '2026-12-01', odd); // Tue
  await expectDay(t, cls, '2026-12-02', even); // Wed
  await expectDay(t, cls, '2026-12-04', even, ['Even Day - Late Start']); // Fri: borrows Even Day's
  await setTimes(t, cal, 'Even Day - Late Start', 'P2 10:00-11:00, P4 11:10-12:10, P6 12:50-13:50');
  await expectDay(t, cls, '2026-12-04', 'P2 10:00-11:00, P4 11:10-12:10, P6 12:50-13:50');
  // A period meets only on days whose times include it.
  assert.equal((await one(t, 'select meets_on::text as on from public.period_meeting($1, $2)', [cls[P(1)], '2026-12-02'])).on, '2026-12-03');
});

// Pacifica Christian High School's real feed (fetched 2026-12-10, every event
// timed). Day A: Mon & Fri and Wed sets; Day B: Tue, Thu and Fri sets; neither
// has "Every weekday" times. "Day A - Late Start" has its own Wednesday times
// (made-up values for the test).
const PCS = {
  dayA_monFri: 'P1 8:00-9:15, P2 9:25-10:40, P3 10:50-12:05, P4 13:10-14:25',
  dayA_wed: 'P4 8:00-9:15, P3 9:25-10:40, P2 12:20-13:35, P1 13:45-15:00',
  dayB_tue: 'P5 8:00-9:15, P6 9:25-10:40, P7 10:50-12:05, P8 12:45-14:00',
  dayB_thu: 'P8 8:00-9:15, P7 9:25-10:40, P6 10:50-12:05, P5 12:45-14:00',
  dayB_fri: 'P5 8:00-9:15, P6 9:25-10:40, P7 10:50-12:05, P8 13:10-14:25',
  lateStart_wed: 'P4 9:30-10:30, P3 10:40-11:40, P2 12:20-13:20, P1 13:30-14:30',
};

test("my school (a real, timed feed): Day A and Day B with times by weekday; special days borrow their kind's weekday times", async () => {
  const t = await createTeacher(s, admin);
  const cal = await feedCalendar(t, 'pacifica-christian.ics');
  await setTimes(t, cal, 'Day A', PCS.dayA_monFri, [1, 5]);
  await setTimes(t, cal, 'Day A', PCS.dayA_wed, [3]);
  await setTimes(t, cal, 'Day B', PCS.dayB_tue, [2]);
  await setTimes(t, cal, 'Day B', PCS.dayB_thu, [4]);
  await setTimes(t, cal, 'Day B', PCS.dayB_fri, [5]);
  await setTimes(t, cal, 'Day A - Late Start', PCS.lateStart_wed, [3]);
  const cls = await classes(t, cal, 8);
  // Day A on Monday, Wednesday and Friday (Nov: standard time).
  await expectDay(t, cls, '2026-11-02', PCS.dayA_monFri);
  await expectDay(t, cls, '2026-11-04', PCS.dayA_wed);
  await expectDay(t, cls, '2026-11-06', PCS.dayA_monFri);
  // Day B on Tuesday, Thursday and Friday (Oct: daylight time).
  await expectDay(t, cls, '2026-10-20', PCS.dayB_tue);
  await expectDay(t, cls, '2026-10-29', PCS.dayB_thu);
  await expectDay(t, cls, '2026-10-30', PCS.dayB_fri);
  // "Day A - Late Start" on a Wednesday: its own times. On a Monday it has none: Day A's Monday times, flagged.
  await expectDay(t, cls, '2026-12-09', PCS.lateStart_wed);
  await expectDay(t, cls, '2026-11-30', PCS.dayA_monFri, ['Day A - Late Start']);
  // "Day B - Thanksgiving Potluck" (Fri Nov 20) and "Day B - Pep Rally" (Fri Dec 11): Day B's Friday times, flagged.
  await expectDay(t, cls, '2026-11-20', PCS.dayB_fri, ['Day B - Thanksgiving Potluck']);
  await expectDay(t, cls, '2026-12-11', PCS.dayB_fri, ['Day B - Pep Rally']);
  // A period meets only on days whose times include it. After Tue Oct 20 (Day B), Wed Oct 21 is
  // "Minimum Day - No Classes - PSAT Testing" (no school), so Period 1 next meets Fri Oct 23 (Day A, 8:00).
  const next = await one(t, 'select meets_on::text as on, starts_at from public.period_meeting($1, $2)', [cls[P(1)], '2026-10-20']);
  assert.deepEqual([next.on, local(next.starts_at)], ['2026-10-23', '08:00']);
  // And after Mon Nov 2 (Day A, 8:00) its next class is Wed Nov 4 at 1:45 PM (Day A's Wednesday times).
  const wed = await one(t, 'select meets_on::text as on, starts_at from public.period_meeting($1, $2)', [cls[P(1)], '2026-11-03']);
  assert.deepEqual([wed.on, local(wed.starts_at)], ['2026-11-04', '13:45']);
  // "Next class" for Period 8 lists two Day B meetings.
  const upcoming = await s.as(t, 'select day_title from public.next_class_meetings($1, 2)', [cls[P(8)]]);
  assert.ok(upcoming.every((m) => m.day_title.startsWith('Day B')));
});

test('time sets: a weekday has one set per kind of day; changing a set\'s weekdays; removing a set; copying last year keeps them', async () => {
  const t = await createTeacher(s, admin);
  const cal = await feedCalendar(t, 'pacifica-christian.ics');
  await setTimes(t, cal, 'Day A', PCS.dayA_monFri, [1, 5]);
  await assert.rejects(setTimes(t, cal, 'Day A', PCS.dayA_wed, [3, 5]), (e) => e.code === '22023' && /Friday already has its own times/.test(e.message));
  await assert.rejects(setTimes(t, cal, 'Day A', PCS.dayA_wed, [8]), (e) => e.code === '22023');
  // "Mon & Fri" becomes "Mon" (p_replaces), then Fri can have its own set.
  const dayA = await kindId(t, cal, 'Day A');
  await s.as(t, 'select public.save_day_type_times($1, $2::jsonb, null, $3::integer[], $4::integer[])', [dayA, JSON.stringify(rows(PCS.dayA_monFri)), [1], [1, 5]]);
  await setTimes(t, cal, 'Day A', PCS.dayA_wed, [3, 5]);
  const sets = await s.as(t, 'select weekdays from public.day_type_time_sets where day_type_id = $1 order by weekdays', [dayA]);
  assert.deepEqual(sets.map((r) => r.weekdays), [[1], [3, 5]]);
  // Removing every set: "Times not set" again.
  await s.as(t, 'select public.delete_day_type_time_set($1, $2::integer[])', [dayA, [1]]);
  assert.ok((await one(t, 'select times_set_at from public.day_types where id = $1', [dayA])).times_set_at);
  await s.as(t, 'select public.delete_day_type_time_set($1, $2::integer[])', [dayA, [3, 5]]);
  assert.equal((await one(t, 'select times_set_at from public.day_types where id = $1', [dayA])).times_set_at, null);
  // Copy last year: kinds of day, parents and every set go to the new year.
  await setTimes(t, cal, 'Day A', PCS.dayA_monFri, [1, 5]);
  await setTimes(t, cal, 'Day A', PCS.dayA_wed, [3]);
  const next = (await one(t, "select public.copy_last_year_calendar('2027-28') as id")).id;
  const copied = await s.as(t, `select k.title, p.title as parent, s.weekdays, count(tt.*)::int as n
      from public.day_types k left join public.day_types p on p.id = k.parent_id
      left join public.day_type_time_sets s on s.day_type_id = k.id left join public.day_type_times tt on tt.set_id = s.id
     where k.school_calendar_id = $1 and k.title in ('Day A', 'Day A - Late Start') group by 1, 2, 3 order by 1, 3`, [next]);
  assert.deepEqual(copied, [
    { title: 'Day A', parent: null, weekdays: [1, 5], n: 4 },
    { title: 'Day A', parent: null, weekdays: [3], n: 4 },
    { title: 'Day A - Late Start', parent: 'Day A', weekdays: null, n: 0 },
  ]);
  // Another teacher can't touch these times.
  const other = await createTeacher(s, admin);
  await assert.rejects(s.as(other, 'select public.delete_day_type_time_set($1, $2::integer[])', [dayA, [3]]), (e) => e.code === '42501');
});

test('the old A/B columns are gone (migration 20270103120000)', async () => {
  const rows = await s.owner(`select table_name, column_name from information_schema.columns
    where table_schema = 'public' and (table_name, column_name) in (('day_types', 'base'), ('school_periods', 'meets'))`);
  assert.deepEqual(rows, []);
});
