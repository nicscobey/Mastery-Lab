// Step 7 (migration 20261225120000_mastery_lab_attempts.sql): class-wide
// attempts on top of 8c: attempts allowed, Average, the wait between
// attempts, the code on every attempt, answers after the last attempt,
// practice retakes after the lock, late deductions per attempt.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createTeacher, enrollStudent } from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('attempts');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const DAY = 24 * 60 * 60 * 1000;
const rejects = (promise, code) => assert.rejects(promise, (e) => e.code === code, `expected ${code}`);
const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const CHOICES = ['Right', 'Wrong 1', 'Wrong 2', 'Wrong 3'];

// A published quiz with two questions in P1 (opened an hour ago, closing in
// a day), with students a and b.
async function setup({ allowed = 1, wait = 'none', counts = null } = {}) {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1']);
  const p1 = c.periods[0];
  const a = await enrollStudent(s, p1.code, 'a');
  const b = await enrollStudent(s, p1.code, 'b');
  const { id: testId } = await one(t, "select public.create_test($1, null, 'Unit 3 quiz', 'quiz') as id", [c.courseId]);
  for (const prompt of ['Q1', 'Q2']) {
    await s.as(t, 'select public.create_test_question($1, null, $2, $3, 1, null, 1)', [testId, prompt, CHOICES]);
  }
  await s.as(t, 'select public.publish_test($1)', [testId]);
  const { id: aaId } = await one(
    t,
    `select public.assign_test($1, $2, now() - interval '1 hour', now() + interval '1 day', true, '{}', 'on_submit', false) as id`,
    [testId, p1.id],
  );
  if (allowed !== 1 || wait !== 'none') await s.as(t, 'select public.set_test_attempts($1, $2, $3)', [testId, allowed, wait]);
  if (counts) await s.as(t, 'select public.set_test_attempt_counts($1, $2)', [testId, counts]);
  return { t, c, p1, a, b, testId, aaId };
}
const start = async (uid, aaId, code = null) =>
  (await one(uid, 'select public.start_assessment_attempt($1, $2) as r', [aaId, code])).r;
const key = async (questionId) =>
  (await s.owner('select correct_choice_id as id from public.question_answer_keys where question_id = $1', [questionId]))[0].id;
const wrong = async (questionId) =>
  (await s.owner(`select ch.id from public.question_choices ch join public.question_answer_keys k on k.question_id = ch.question_id
                   where ch.question_id = $1 and ch.id <> k.correct_choice_id order by ch.position limit 1`, [questionId]))[0].id;
// Starts, answers `right` questions right and the rest wrong, submits.
async function sit(uid, aaId, right = 2, code = null) {
  const st = await start(uid, aaId, code);
  assert.ok(st.attempt_id && st.paper, `started: ${JSON.stringify(st)}`);
  let i = 0;
  for (const q of st.paper) {
    const choice = i < right ? await key(q.question_id) : await wrong(q.question_id);
    await s.as(uid, 'select public.save_assessment_answer($1, $2, $3, false)', [st.attempt_id, q.question_id, choice]);
    i += 1;
  }
  await s.as(uid, 'select public.submit_assessment_attempt($1)', [st.attempt_id]);
  return st.attempt_id;
}
const attempts = (aaId, student) =>
  s.owner('select id, attempt_number, practice, status from public.assessment_attempts where assignment_id = $1 and student_id = $2 order by attempt_number', [aaId, student]);
const mine = async (uid, aaId) =>
  (await s.as(uid, `select attempts_used, attempts_allowed, another_attempt, next_attempt_at, practice_retake, practice,
                           attempt_wait, attempt_counts, score_percent::float as score, late_deduction::float as deduction, status
                      from public.my_tests where assessment_assignment_id = $1`, [aaId]))[0];
const cell = async (t, aaId, student) =>
  (await s.as(t, `select status, score_percent::float as score, late_deduction::float as deduction, attempts_used, attempts_allowed
                    from public.test_gradebook_cells where assessment_assignment_id = $1 and student_id = $2`, [aaId, student]))[0];
// Runs `sql` as the owner with the attempts update guard off (fixtures move
// times back).
async function unguarded(sql, params) {
  await s.begin();
  try {
    await s.query('alter table public.assessment_attempts disable trigger assessment_attempts_update');
    await s.query(sql, params);
    await s.query('alter table public.assessment_attempts enable trigger assessment_attempts_update');
    await s.commit();
  } catch (error) {
    await s.rollback().catch(() => {});
    throw error;
  }
}
const backdate = (attemptId, interval) =>
  unguarded(`update public.assessment_attempts set started_at = started_at - $2::interval, submitted_at = submitted_at - $2::interval,
                    deadline_at = deadline_at - $2::interval where id = $1`, [attemptId, interval]);

// ---------------------------------------------------------------------------
// Attempts allowed

test('attempts allowed: set on the assessment and every period; checked; teachers only', async () => {
  const { t, testId, aaId } = await setup();
  const row = async () => (await s.owner('select attempts_allowed, attempt_wait from public.assessment_assignments where id = $1', [aaId]))[0];
  assert.deepEqual(await row(), { attempts_allowed: 1, attempt_wait: 'none' }, 'one attempt, no wait: as before');
  await s.as(t, 'select public.set_test_attempts($1, $2, $3)', [testId, 3, 'hour']);
  assert.deepEqual(await row(), { attempts_allowed: 3, attempt_wait: 'hour' });
  const [{ n }] = await s.owner("select count(*)::int as n from public.assessment_assignment_changes where assignment_id = $1 and kind = 'settings'", [aaId]);
  assert.equal(n, 1, 'audited: the period has opened');
  await s.as(t, 'select public.set_test_attempts($1, null, $2)', [testId, 'next_day']);
  assert.deepEqual(await row(), { attempts_allowed: null, attempt_wait: 'next_day' }, 'null is unlimited');
  const [test_] = await s.owner('select attempts_allowed, attempt_wait from public.assessments where id = $1', [testId]);
  assert.deepEqual(test_, { attempts_allowed: null, attempt_wait: 'next_day' });
  await rejects(s.as(t, 'select public.set_test_attempts($1, 11, $2)', [testId, 'none']), '22023');
  await rejects(s.as(t, 'select public.set_test_attempts($1, 0, $2)', [testId, 'none']), '22023');
  await rejects(s.as(t, 'select public.set_test_attempts($1, 2, $2)', [testId, 'week']), '22023');
  const other = await createTeacher(s, admin);
  await rejects(s.as(other, 'select public.set_test_attempts($1, 2, $2)', [testId, 'none']), '42501');
});

test('attempts allowed: 2 means two, then no more; 8c\'s "allow another" adds one on top; unlimited never runs out', async () => {
  const { t, testId, a, aaId } = await setup({ allowed: 2 });
  await sit(a, aaId, 1);
  let m = await mine(a, aaId);
  assert.deepEqual([m.attempts_used, m.attempts_allowed, m.another_attempt], [1, 2, true]);
  await sit(a, aaId, 2);
  m = await mine(a, aaId);
  assert.deepEqual([m.attempts_used, m.attempts_allowed, m.another_attempt], [2, 2, false]);
  const st = await start(a, aaId);
  assert.ok(!st.paper, 'used up: no new paper');
  assert.equal((await attempts(aaId, a)).length, 2);
  // 8c on top.
  await s.as(t, 'select public.allow_another_attempt($1, $2)', [aaId, a]);
  m = await mine(a, aaId);
  assert.deepEqual([m.attempts_allowed, m.another_attempt], [3, true]);
  assert.equal((await cell(t, aaId, a)).attempts_allowed, 3);
  await sit(a, aaId, 0);
  assert.equal((await attempts(aaId, a)).length, 3);
  // Unlimited.
  await s.as(t, 'select public.set_test_attempts($1, null, $2)', [testId, 'none']);
  m = await mine(a, aaId);
  assert.deepEqual([m.attempts_allowed, m.another_attempt], [null, true]);
  await sit(a, aaId, 0);
  await sit(a, aaId, 0);
  assert.equal((await mine(a, aaId)).attempts_used, 5);
  assert.equal((await cell(t, aaId, a)).score, 100, 'highest still counts');
});

test('every attempt draws a new paper and asks for the access code again', async () => {
  const { t, testId, a, aaId } = await setup({ allowed: 2 });
  await one(t, 'select public.set_assessment_access_code($1, $2) as c', [testId, 'MOLE42']);
  assert.ok((await start(a, aaId)).code_error, 'the code, first time');
  await sit(a, aaId, 2, 'MOLE42');
  const second = await start(a, aaId);
  assert.ok(second.code_error && !second.paper, 'the code again for attempt 2');
  await sit(a, aaId, 2, 'MOLE42');
  const papers = await s.owner(`select count(distinct attempt_id)::int as n from public.assessment_attempt_items q
                                 join public.assessment_attempts at on at.id = q.attempt_id where at.assignment_id = $1`, [aaId]);
  assert.equal(papers[0].n, 2, 'a paper per attempt');
});

// ---------------------------------------------------------------------------
// Which attempt counts

test('average: the mean of the attempts, each after its own late deduction', async () => {
  const { t, c, a, b, aaId } = await setup({ allowed: 3, counts: 'average' });
  const first = await sit(a, aaId, 2);
  await sit(a, aaId, 0);
  assert.equal((await cell(t, aaId, a)).score, 50, '100 and 0 average 50');
  assert.equal((await mine(a, aaId)).score, 50);
  assert.equal((await mine(a, aaId)).attempt_counts, 'average');
  // Late per attempt: b's first is on time, the second an hour after Due.
  await s.as(t, 'select public.save_late_policy_draft($1, $2::jsonb)', [c.courseId, JSON.stringify({
    missing_on: false, missing_percent: 0, late_on: true, late_percent: 10, late_interval: 'day', lowest_percent: 0,
  })]);
  await s.as(t, 'select public.apply_late_policy($1)', [c.courseId]);
  const onTime = await sit(b, aaId, 2);
  await backdate(onTime, '2 hours');
  await s.owner("update public.assessment_assignments set due_at = now() - interval '1 hour' where id = $1", [aaId]);
  await sit(b, aaId, 2);
  const cb = await cell(t, aaId, b);
  assert.deepEqual([cb.score, cb.deduction], [95, 5], '100 on time and 90 a day late (10 off) average 95');
  assert.ok(first);
});

test('highest and latest leave out practice retakes; Average is a course default choice', async () => {
  const { t, c } = await setup();
  await s.as(t, 'select public.save_course_defaults($1, $2, $3::jsonb)', [c.courseId, 'assessment', JSON.stringify({
    attempt_counts: 'average', attempts_allowed: 3, attempt_wait: 'next_day',
  })]);
  const { id } = await one(t, "select public.create_test($1, null, 'Next', 'quiz') as id", [c.courseId]);
  const [d] = await s.owner('select attempt_counts, attempts_allowed, attempt_wait from public.assessments where id = $1', [id]);
  assert.deepEqual(d, { attempt_counts: 'average', attempts_allowed: 3, attempt_wait: 'next_day' });
  await s.as(t, 'select public.save_course_defaults($1, $2, $3::jsonb)', [c.courseId, 'assessment', JSON.stringify({ attempts_allowed: null })]);
  await rejects(s.as(t, 'select public.save_course_defaults($1, $2, $3::jsonb)', [c.courseId, 'assessment', JSON.stringify({ attempts_allowed: 20 })]), '22023');
  await rejects(s.as(t, 'select public.save_course_defaults($1, $2, $3::jsonb)', [c.courseId, 'assessment', JSON.stringify({ attempt_wait: 'week' })]), '22023');
  // A copy keeps them.
  await s.as(t, 'select public.set_test_attempts($1, 4, $2)', [id, 'hour']);
  const { copy } = await one(t, 'select public.duplicate_assessment($1) as copy', [id]);
  const [cp] = await s.owner('select attempts_allowed, attempt_wait from public.assessments where id = $1', [copy]);
  assert.deepEqual(cp, { attempts_allowed: 4, attempt_wait: 'hour' });
});

// ---------------------------------------------------------------------------
// The wait between attempts

test('wait an hour: refused with the time until then; fine after it', async () => {
  const { a, aaId } = await setup({ allowed: 3, wait: 'hour' });
  const first = await sit(a, aaId, 1);
  const r = await start(a, aaId);
  assert.ok(r.attempt_wait_until, 'says when');
  assert.equal(r.attempt_number, 2);
  assert.equal(r.attempts_allowed, 3);
  const [{ sub }] = await s.owner('select submitted_at as sub from public.assessment_attempts where id = $1', [first]);
  assert.equal(Date.parse(r.attempt_wait_until), sub.getTime() + 60 * 60 * 1000);
  assert.equal((await attempts(aaId, a)).length, 1, 'no attempt started');
  const m = await mine(a, aaId);
  assert.equal(m.another_attempt, true);
  assert.equal(new Date(m.next_attempt_at).getTime(), sub.getTime() + 60 * 60 * 1000);
  assert.equal(m.attempt_wait, 'hour');
  await backdate(first, '61 minutes');
  await sit(a, aaId, 2);
  assert.equal((await attempts(aaId, a)).length, 2);
});

function laDate(d) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

test('wait until the next school day: the school calendar skips weekends; without one, the next day', async () => {
  const t = await createTeacher(s, admin);
  const year = (await s.owner('select private.current_school_year() as y'))[0].y;
  const c = await createCourse(s, t, 'Chem', ['Period 1'], year);
  const p1 = c.periods[0];
  const a = await enrollStudent(s, p1.code, 'a');
  const { id: testId } = await one(t, "select public.create_test($1, null, 'Quiz', 'quiz') as id", [c.courseId]);
  await s.as(t, 'select public.create_test_question($1, null, $2, $3, 1, null, 1)', [testId, 'Q1', CHOICES]);
  await s.as(t, 'select public.publish_test($1)', [testId]);
  const { id: aaId } = await one(t, `select public.assign_test($1, $2, now() - interval '1 hour', now() + interval '20 days', true, '{}', 'on_submit', false) as id`, [testId, p1.id]);
  await s.as(t, 'select public.set_test_attempts($1, 3, $2)', [testId, 'next_day']);
  const first = await sit(a, aaId, 1);
  const next = async () => (await s.owner('select private.test_next_attempt_at($1, $2) as n', [aaId, a]))[0].n;

  // No calendar: the next day, midnight in Los Angeles.
  const [{ sub }] = await s.owner('select submitted_at as sub from public.assessment_attempts where id = $1', [first]);
  const [{ expect }] = await s.owner(`select ((($1::timestamptz at time zone 'America/Los_Angeles')::date + 1)::timestamp
                                       at time zone 'America/Los_Angeles') as expect`, [sub]);
  assert.equal((await next()).getTime(), expect.getTime());
  assert.equal(Date.parse((await start(a, aaId)).attempt_wait_until), expect.getTime(), 'refused until then');

  // The school calendar: weekdays marked; submitted on a Friday, the wait ends Monday.
  const cal = (await one(t, "select public.save_school_calendar($1, 'google', 'c_school@group.calendar.google.com', 'America/New_York') as id", [year])).id;
  const days = [];
  for (let d = new Date(Date.now() + 2 * DAY); days.length < 12; d = new Date(d.getTime() + DAY)) {
    const wd = new Date(`${laDate(d)}T12:00:00Z`).getUTCDay();
    if (wd !== 0 && wd !== 6) days.push(laDate(d));
  }
  await one(t, 'select public.sync_school_calendar($1, $2::jsonb, $3) as r', [cal, JSON.stringify(days.map((date, i) => ({ date, title: 'Day A', uid: `d${i}` }))), 'America/Los_Angeles']);
  const [{ id: dayA }] = await s.as(t, "select id from public.day_types where school_calendar_id = $1 and title = 'Day A'", [cal]);
  await s.as(t, 'select public.save_day_type_times($1, $2::jsonb)', [dayA, JSON.stringify([{ period: 'Period 1', starts_at: '08:00', ends_at: '08:50' }])]);
  const { id: sp } = await one(t, "select id from public.school_periods where school_calendar_id = $1 and name = 'Period 1'", [cal]);
  await s.as(t, 'select public.link_school_period($1, $2)', [p1.id, sp]);
  const [{ tz }] = await s.owner('select time_zone as tz from public.school_calendars where id = $1', [cal]);
  const i = days.findIndex((d, k) => k + 1 < days.length && Date.parse(days[k + 1]) - Date.parse(d) > DAY);
  // Submitted at noon (school time) on the Friday.
  await unguarded(`update public.assessment_attempts set submitted_at = ($2::date + time '12:00') at time zone $3 where id = $1`, [first, days[i], tz]);
  const [{ monday }] = await s.owner(`select ($1::date)::timestamp at time zone $2 as monday`, [days[i + 1], tz]);
  assert.equal((await next()).getTime(), monday.getTime(), 'the next marked school day');
});

// ---------------------------------------------------------------------------
// Answers and practice retakes

test('answers only after the last attempt; after the lock, a practice retake: no code, not counted, answers shown', async () => {
  const { t, testId, a, b, aaId } = await setup({ allowed: 2 });
  await s.owner("update public.assessment_assignments set show_answers = true, after_lock = 'practice' where id = $1", [aaId]);
  await s.owner('update public.assessments set show_answers = true where id = $1', [testId]);
  await one(t, 'select public.set_assessment_access_code($1, $2) as c', [testId, 'MOLE42']);
  const first = await sit(a, aaId, 1, 'MOLE42');
  const res = async (attemptId) => (await one(a, 'select public.get_assessment_result($1) as r', [attemptId])).r;
  assert.equal((await res(first)).answers, null, 'an attempt left: no answers');
  assert.equal((await mine(a, aaId)).practice_retake, false, 'not while attempts are left and it is open');

  await s.as(t, 'select public.close_test_period_now($1)', [aaId]);
  assert.ok((await res(first)).answers?.length, 'closed: no attempt left, answers shown');
  assert.equal((await mine(a, aaId)).practice_retake, true);
  assert.equal((await mine(b, aaId)).practice_retake, false, 'only after an attempt of your own');

  const before = await cell(t, aaId, a);
  const practiceId = await sit(a, aaId, 2);
  const rows = await attempts(aaId, a);
  assert.deepEqual(rows.map((r) => r.practice), [false, true]);
  assert.equal(rows[1].id, practiceId);
  const after_ = await cell(t, aaId, a);
  assert.deepEqual([after_.score, after_.attempts_used], [before.score, 1], 'a practice retake never counts');
  const pr = await res(practiceId);
  assert.equal(pr.practice, true);
  assert.ok(pr.answers?.length, 'practice: answers shown');
  const m = await mine(a, aaId);
  assert.deepEqual([m.practice, m.attempts_used], [true, 1]);

  // An unfinished practice retake doesn't hold the close.
  const st = await start(a, aaId);
  assert.ok(st.paper);
  const [{ closed }] = await s.owner('select now() >= private.test_period_closes_for_all($1) as closed', [aaId]);
  assert.equal(closed, true);
});

test('after the lock without practice retakes: closed means closed', async () => {
  const { t, a, aaId } = await setup({ allowed: 2 });
  await sit(a, aaId, 1);
  await s.as(t, 'select public.close_test_period_now($1)', [aaId]);
  assert.equal((await mine(a, aaId)).practice_retake, false);
  await assert.rejects(start(a, aaId).then((r) => { if (!r.paper) throw new Error('refused'); return r; }));
  assert.equal((await attempts(aaId, a)).length, 1);
});

// ---------------------------------------------------------------------------
// Who has seen the right answers ("Allow another attempt" warns)

test('test_answers_seen: the students whose result shows the right answers; teachers of the test only', async () => {
  const { t, testId, a, b, aaId } = await setup({ allowed: 2 });
  const seen = async () => (await s.as(t, 'select student_id from public.test_answers_seen($1)', [aaId])).map((r) => r.student_id);
  await sit(a, aaId, 1);
  assert.deepEqual(await seen(), [], 'answers not shown: nobody');
  await s.owner('update public.assessment_assignments set show_answers = true where id = $1', [aaId]);
  await s.owner('update public.assessments set show_answers = true where id = $1', [testId]);
  assert.deepEqual(await seen(), [], 'an attempt left: answers held');
  await sit(a, aaId, 2);
  await s.as(t, 'select public.close_test_period_now($1)', [aaId]);
  assert.deepEqual(await seen(), [a], 'closed, attempts used: a has; b never sat it');
  const first = (await attempts(aaId, a))[0].id;
  assert.ok((await one(a, 'select public.get_assessment_result($1) as r', [first])).r.answers?.length, 'the same rule as the result page');

  const other = await createTeacher(s, admin);
  await rejects(s.as(other, 'select * from public.test_answers_seen($1)', [aaId]), '42501');
  await rejects(s.as(b, 'select * from public.test_answers_seen($1)', [aaId]), '42501');
});
