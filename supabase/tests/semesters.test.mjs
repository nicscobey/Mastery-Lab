// Semester dates (docs/letter-grades-semesters-design.md, step 4; migration
// 20270224120000): who sets them, which semester an item counts in for each
// period, and what the class grade, the Grades page and the calendar sync say.
import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { createAdmin, createAssignment, createCourse, createObjective, createPublishedReview, createTeacher, enrollStudent } from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('semesters');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});
// One school: each test starts without dates.
beforeEach(() => s.owner('delete from public.term_dates where id is not null'));

const rejects = (promise, code, message) =>
  assert.rejects(promise, (e) => e.code === code && (!message || message.test(e.message)), `expected ${code} ${message ?? ''}`);
const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const DATES = ['2026-08-17', '2026-12-18', '2027-01-05', '2027-06-04'];
const save = (uid, courseId = null, dates = DATES) => s.as(uid, 'select public.save_term_dates($1, $2, $3, $4, $5)', [courseId, ...dates]);
const page = async () => (await one(admin, 'select public.admin_terms() as r')).r;
const setupOf = async (t, c) => (await one(t, 'select public.class_grade_setup($1) as r', [c])).r;
const mine = async (uid, c) => (await one(uid, 'select public.my_class_grade($1) as r', [c])).r;
const viewOf = async (t, act) => (await one(t, 'select public.item_term_view($1) as r', [act])).r;
const activityOf = async (review) => (await s.owner('select id from public.activities where review_id = $1', [review]))[0].id;
// A graded due date only moves with a reason, never into the past: set it as the database's owner, without that rule.
const due = async (assignment, at) => {
  await s.begin(null);
  await s.query('alter table public.assignments disable trigger user');
  await s.query("update public.assignments set due_at = $2, original_due_at = $2, opens_at = least(opens_at, $2::timestamptz - interval '1 day') where id = $1", [assignment, at]);
  await s.query('alter table public.assignments enable trigger user');
  await s.commit();
};
const opened = async (assignment, at) => {
  await s.begin(null);
  await s.query('alter table public.assignments disable trigger user');
  await s.query("update public.assignments set mode = 'formative', due_at = null, original_due_at = null, opens_at = $2 where id = $1", [assignment, at]);
  await s.query('alter table public.assignments enable trigger user');
  await s.commit();
};

const setup = async (labels = ['P1']) => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', labels);
  const a = await enrollStudent(s, c.periods[0].code, 'ana');
  // In the class since August, so work due in the fall is theirs.
  await s.begin(null);
  for (const [table, column] of [['class_enrollments', 'joined_at'], ['class_enrollment_events', 'occurred_at']]) {
    await s.query(`alter table public.${table} disable trigger user`);
    await s.query(`update public.${table} set ${column} = '2026-08-17' where student_id = $1`, [a]);
    await s.query(`alter table public.${table} enable trigger user`);
  }
  await s.commit();
  const skill = await createObjective(s, t, 12, 'Moles', c.courseId);
  const item = async (title, at, period = c.periods[0].id) => {
    const review = await createPublishedReview(s, t, [skill.objectiveId], title, c.courseId);
    const id = await createAssignment(s, t, { reviewId: review, classId: period });
    if (at) await due(id, at);
    return { id, review, act: await activityOf(review) };
  };
  return { t, c, courseId: c.courseId, a, item };
};

test('without dates nothing changes: no semesters, for the teacher, the student or the item', async () => {
  const x = await setup();
  const i = await x.item('One', '2026-10-01T23:59:00-07:00');
  const g = await setupOf(x.t, x.courseId);
  assert.deepEqual([g.terms, g.item_terms], [null, {}]);
  const m = await mine(x.a, x.courseId);
  assert.equal(m.terms, null);
  assert.deepEqual(m.items.map((r) => r.term), [null]);
  assert.equal(await viewOf(x.t, i.act), null);
});

test('only an admin sets dates or reads them all, and wrong ones are refused in words', async () => {
  const x = await setup();
  for (const uid of [x.t, x.a]) {
    await rejects(save(uid), '42501');
    await rejects(save(uid, x.courseId), '42501');
    await rejects(s.as(uid, 'select public.clear_term_dates(null)'), '42501');
    await rejects(s.as(uid, 'select public.admin_terms()'), '42501');
    assert.equal((await s.as(uid, 'select * from public.term_dates')).length, 0);
  }
  await rejects(save(admin, null, [DATES[0], null, DATES[2], DATES[3]]), '22023', /all four/);
  await rejects(save(admin, null, [DATES[0], DATES[2], DATES[2], DATES[3]]), '22023', /in order/);
  await rejects(save(admin, null, ['2025-08-17', ...DATES.slice(1)]), '22023', /this school year/);
  await rejects(save(admin, '00000000-0000-4000-8000-000000000000'), '42501');
  await save(admin);
  await save(admin, null, [DATES[0], '2026-12-17', DATES[2], DATES[3]]);
  assert.equal((await s.owner('select count(*)::int as n from public.term_dates'))[0].n, 1, 'one row for the school');
  assert.equal((await page()).dates.s1_ends_on, '2026-12-17');
});

test("by the period's due date: the last minute of the last day is Semester 1, the break is Semester 2", async () => {
  const x = await setup();
  await save(admin);
  const last = await x.item('Last', '2026-12-18T23:59:00-08:00');
  const brk = await x.item('Break', '2026-12-19T00:00:00-08:00');
  const none = await x.item('No due', null);
  await opened(none.id, '2026-09-01T08:00:00-07:00');
  const g = await setupOf(x.t, x.courseId);
  assert.deepEqual([g.item_terms[last.id], g.item_terms[brk.id], g.item_terms[none.id]], [1, 2, 1]);
  assert.equal(g.terms.s1_ends_on, '2026-12-18');
  // More time for one student doesn't move it.
  const { id: handIn } = await one(x.t, "select public.new_hand_in($1, null, null, 'Lab report') as id", [x.courseId]);
  const { id: aid } = await one(x.t, 'select public.assign_hand_in($1, $2, $3, $4) as id', [handIn, x.c.periods[0].id, '2026-12-01T08:00:00-08:00', '2026-12-18T23:59:00-08:00']);
  await s.as(x.t, 'select public.set_hand_in_student_due($1, $2, $3)', [aid, x.a, '2027-01-20T23:59:00-08:00']);
  const theirs = (await mine(x.a, x.courseId)).items.find((r) => r.item_id === aid);
  assert.deepEqual([theirs.term, new Date(theirs.due_at).toISOString()], [1, '2027-01-21T07:59:00.000Z']);
});

test('"Counts in": the teacher picks, and can go back to the date; periods can differ', async () => {
  const x = await setup(['P1', 'P2']);
  await save(admin);
  const i = await x.item('Final review', '2026-12-10T23:59:00-08:00');
  const { counts_in, by_date, has_due } = await viewOf(x.t, i.act);
  assert.deepEqual([counts_in, by_date, has_due], [null, [1], true]);
  const second = await createAssignment(s, x.t, { reviewId: i.review, classId: x.c.periods[1].id });
  await due(second, '2027-01-15T23:59:00-08:00');
  assert.deepEqual((await viewOf(x.t, i.act)).by_date, [1, 2]);
  const other = await createTeacher(s, admin);
  for (const uid of [other, x.a, admin]) await rejects(s.as(uid, 'select public.set_item_term($1, 2)', [i.act]), '42501');
  await rejects(s.as(other, 'select public.item_term_view($1)', [i.act]), '42501');
  await rejects(s.as(x.t, 'select public.set_item_term($1, 3)', [i.act]), '22023');
  await s.as(x.t, 'select public.set_item_term($1, 2)', [i.act]);
  assert.deepEqual([(await setupOf(x.t, x.courseId)).item_terms[i.id], (await viewOf(x.t, i.act)).counts_in], [2, 2]);
  assert.equal((await mine(x.a, x.courseId)).items[0].term, 2);
  await s.as(x.t, 'select public.set_item_term($1, null)', [i.act]);
  assert.equal((await setupOf(x.t, x.courseId)).item_terms[i.id], 1);
});

test("a class's own dates win over the school's, and it can go back; so can the school", async () => {
  const x = await setup();
  const y = await setup();
  await save(admin);
  await save(admin, x.courseId, [DATES[0], '2027-01-22', '2027-01-25', DATES[3]]);
  const i = await x.item('January', '2027-01-15T23:59:00-08:00');
  const j = await y.item('January', '2027-01-15T23:59:00-08:00');
  assert.equal((await setupOf(x.t, x.courseId)).item_terms[i.id], 1);
  assert.equal((await setupOf(y.t, y.courseId)).item_terms[j.id], 2);
  assert.deepEqual(Object.keys((await page()).own), [x.courseId]);
  await s.as(admin, 'select public.clear_term_dates($1)', [x.courseId]);
  assert.equal((await setupOf(x.t, x.courseId)).item_terms[i.id], 2);
  await s.as(admin, 'select public.clear_term_dates(null)');
  assert.equal((await setupOf(x.t, x.courseId)).terms, null);
});

test('a class that runs for one semester has one grade', async () => {
  const x = await setup();
  await save(admin);
  const one1 = await x.item('One', '2026-10-01T23:59:00-07:00');
  const other = await createTeacher(s, admin);
  await rejects(s.as(other, "select public.set_course_runs($1, 's1')", [x.courseId]), '42501');
  await rejects(s.as(x.a, "select public.set_course_runs($1, 's1')", [x.courseId]), '42501');
  await rejects(s.as(admin, "select public.admin_set_meets($1, 'q1')", [x.courseId]), '22023');
  await s.as(admin, "select public.admin_set_meets($1, 's2')", [x.courseId]);
  const only = await setupOf(x.t, x.courseId);
  assert.deepEqual([only.terms.only, Object.values(only.item_terms)], [2, [2]]);
  assert.equal((await mine(x.a, x.courseId)).terms.only, 2);
  assert.equal(await viewOf(x.t, one1.act), null);
  assert.ok((await page()).one_semester.includes(x.courseId));
  await s.as(admin, "select public.admin_set_meets($1, 'year')", [x.courseId]);
  assert.deepEqual((await setupOf(x.t, x.courseId)).terms.only, null);
});

test('the calendar sync keeps semester events with their dates, and the Admin page gets them without a name', async () => {
  const t = await createTeacher(s, admin);
  const { id: cal } = await one(t, "select public.save_school_calendar('2026-27', 'google', 'c_terms@group.calendar.google.com', 'America/Los_Angeles') as id");
  // The fullest calendar gives the days: not one another file left behind.
  await s.owner('delete from public.school_days where school_calendar_id <> $1', [cal]);
  const ev = (date, title) => ({ date, title, uid: `${title}-${date}` });
  const sync = (events) => s.as(t, "select public.sync_school_calendar($1, $2::jsonb, 'America/Los_Angeles')", [cal, JSON.stringify(events)]);
  await sync([ev('2027-06-03', 'Day A'), ev('2027-06-04', 'Day B'), ev('2027-06-01', 'Semester 2 Finals'), ev('2027-06-02', 'Semester 2 Finals'), ev('2027-06-04', 'Semester 2 ends'), ev('2027-05-31', 'Memorial Day')]);
  const p = await page();
  assert.deepEqual(p.events, [
    { title: 'Semester 2 Finals', from: '2027-06-01', to: '2027-06-02' },
    { title: 'Semester 2 ends', from: '2027-06-04', to: '2027-06-04' },
  ].sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1)).sort((a, b) => p.events.findIndex((e) => e.title === a.title) - p.events.findIndex((e) => e.title === b.title)));
  assert.deepEqual(p.days, ['2027-06-03', '2027-06-04']);
  assert.ok(!JSON.stringify(p).includes(t), 'no teacher');
  // A past event the feed dropped is kept; one ahead of today is not.
  await s.owner(`update public.school_calendars set term_events = '[{"title":"Semester 1 begins","from":"2020-08-17","to":"2020-08-17"},{"title":"Quarter 3 ends","from":"2090-03-20","to":"2090-03-20"}]' where id = $1`, [cal]);
  await sync([ev('2027-06-04', 'Semester 2 ends')]);
  const [{ e }] = await s.owner('select term_events as e from public.school_calendars where id = $1', [cal]);
  assert.deepEqual(e.map((v) => v.title), ['Semester 1 begins', 'Semester 2 ends']);
});
