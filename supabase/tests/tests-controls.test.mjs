// Migration 8c: teacher controls (docs/redesign-phase-8-plan.md §8c). Add
// time, Pause/Resume, Submit for student, another attempt and which attempt
// counts, score overrides, extra time on one test, the student's own channel,
// when results and answers release with a student's own window, and the
// safety net for an attempt left paused.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createTeacher, enrollStudent } from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('tests-controls');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const rejects = (promise, code) => assert.rejects(promise, (e) => e.code === code, `expected ${code}`);
const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const CHOICES = ['Right', 'Wrong 1', 'Wrong 2', 'Wrong 3'];

// A published 30-minute quiz with two "Only on this test" questions in P1
// (open now, closing in a day) and two students in P1.
async function setup({ release = 'after_close', showAnswers = false, periods = ['P1'], noClose = false } = {}) {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', periods);
  const p1 = c.periods[0];
  const a = await enrollStudent(s, p1.code, 'a');
  const b = await enrollStudent(s, p1.code, 'b');
  const { id: testId } = await one(t, "select public.create_test($1, null, 'Unit 3 quiz', 'quiz') as id", [c.courseId]);
  for (const prompt of ['Q1', 'Q2']) {
    await s.as(t, 'select public.create_test_question($1, null, $2, $3, 1, null, 1)', [testId, prompt, CHOICES]);
  }
  await s.as(t, 'select public.publish_test($1)', [testId]);
  // Leaving is only reported here; the lock has its own tests (leaving-a-test.test.mjs).
  await s.owner('update public.assessments set lock_on_leave = false where id = $1', [testId]);
  const { id: aaId } = await one(
    t,
    `select public.assign_test($1, $2, now() - interval '1 hour', ${noClose ? 'null' : "now() + interval '1 day'"}, true, '{}', $3, $4) as id`,
    [testId, p1.id, release, showAnswers],
  );
  return { t, c, p1, a, b, testId, aaId };
}

const start = async (uid, aaId) => (await one(uid, 'select public.start_assessment_attempt($1) as r', [aaId])).r;
const submit = async (uid, attemptId) => (await one(uid, 'select public.submit_assessment_attempt($1) as r', [attemptId])).r;
const save = async (uid, attemptId, questionId, choiceId) =>
  (await one(uid, 'select public.save_assessment_answer($1, $2, $3, false) as r', [attemptId, questionId, choiceId])).r;
const key = async (questionId) =>
  (await s.owner('select correct_choice_id as id from public.question_answer_keys where question_id = $1', [questionId]))[0].id;
const wrong = async (questionId) =>
  (await s.owner(`select ch.id from public.question_choices ch join public.question_answer_keys k on k.question_id = ch.question_id
                   where ch.question_id = $1 and ch.id <> k.correct_choice_id order by ch.position limit 1`, [questionId]))[0].id;
// Starts, answers every question right (or wrong) and submits.
async function sit(uid, aaId, right = true) {
  const st = await start(uid, aaId);
  for (const q of st.paper) await save(uid, st.attempt_id, q.question_id, right ? await key(q.question_id) : await wrong(q.question_id));
  await submit(uid, st.attempt_id);
  return st.attempt_id;
}
const attempt = async (id) => (await s.owner('select * from public.assessment_attempts where id = $1', [id]))[0];
const events = (id) =>
  s.owner('select kind, detail from public.assessment_events where attempt_id = $1 order by id', [id]);
const changes = (aaId) =>
  s.owner('select kind, student_id, before, after from public.assessment_assignment_changes where assignment_id = $1 order by changed_at', [aaId]);
const result = async (uid, attemptId) => (await one(uid, 'select public.get_assessment_result($1) as r', [attemptId])).r;
const closeExpired = async () => (await s.owner('select private.close_expired_assessment_attempts() as n'))[0].n;
// Moves the period's window into the past (closed `secondsAgo` ago), and the
// students' joining to before it opened (so they count for it).
async function closePeriod(aaId, secondsAgo = 60) {
  await s.owner(`update public.assessment_assignments
                    set opens_at = now() - interval '3 days', closes_at = now() - make_interval(secs => $2::double precision)
                  where id = $1`, [aaId, secondsAgo]);
  await s.begin();
  try {
    await s.query('alter table public.class_enrollment_events disable trigger class_enrollment_events_append_only');
    await s.query(`update public.class_enrollment_events set occurred_at = now() - interval '4 days'
                    where class_id = (select class_id from public.assessment_assignments where id = $1)
                      and event = 'joined' and occurred_at > now() - interval '4 days'`, [aaId]);
    await s.query('alter table public.class_enrollment_events enable trigger class_enrollment_events_append_only');
    await s.commit();
  } catch (error) {
    await s.rollback().catch(() => {});
    throw error;
  }
}
// Runs `sql` as the owner with the attempts update guard off (a deadline
// only moves later for the app; fixtures may move it back).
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
const pausedFor = (attemptId, seconds) =>
  s.owner("update public.assessment_attempts set paused_at = now() - make_interval(secs => $2::double precision) where id = $1", [attemptId, seconds]);
const messages = (topic) =>
  s.owner('select event, payload, private from realtime.messages where topic = $1 order by inserted_at, id', [topic]);
async function canRead(uid, topic) {
  await s.begin(uid);
  try {
    await s.query("select set_config('realtime.topic', $1, true)", [topic]);
    const rows = await s.query('select count(*)::int as n from realtime.messages');
    await s.commit();
    return rows[0].n > 0;
  } catch (error) {
    await s.rollback().catch(() => {});
    throw error;
  }
}

test('add time: 1 to 120 minutes, only later, logged; not once submitted', async () => {
  const { t, a, aaId } = await setup();
  const st = await start(a, aaId);
  const before = await attempt(st.attempt_id);
  for (const bad of [0, 121, null]) await rejects(s.as(t, 'select public.add_student_time($1, $2)', [st.attempt_id, bad]), '22023');
  const { r } = await one(t, 'select public.add_student_time($1, 5) as r', [st.attempt_id]);
  const afterAdd = await attempt(st.attempt_id);
  assert.equal((afterAdd.deadline_at - before.deadline_at) / 1000, 300);
  assert.equal(new Date(r.deadline_at).getTime(), afterAdd.deadline_at.getTime());
  const ev = (await events(st.attempt_id)).filter((e) => e.kind === 'time_added');
  assert.deepEqual(ev.map((e) => [e.detail.by, e.detail.minutes, e.detail.teacher_id]), [['teacher', 5, t]]);
  // Past the student's close time too: an attempt still running can get more.
  await unguarded("update public.assessment_attempts set deadline_at = now() + interval '1 minute' where id = $1", [st.attempt_id]);
  await closePeriod(aaId, 30);
  await s.as(t, 'select public.add_student_time($1, 10)', [st.attempt_id]);
  await submit(a, st.attempt_id);
  await rejects(s.as(t, 'select public.add_student_time($1, 5)', [st.attempt_id]), '23514');
});

test('pause: no saves, no events, no timer; resume adds exactly the time paused', async () => {
  const { t, a, aaId } = await setup();
  const st = await start(a, aaId);
  const q = st.paper[0].question_id;
  const { r: p } = await one(t, 'select public.pause_student($1) as r', [st.attempt_id]);
  assert.notEqual(p.paused_at, null);
  await s.as(t, 'select public.pause_student($1)', [st.attempt_id]); // again: nothing new
  assert.equal((await events(st.attempt_id)).filter((e) => e.kind === 'paused').length, 1);
  const paused = (await events(st.attempt_id)).find((e) => e.kind === 'paused');
  assert.ok(paused.detail.seconds_left > 1700 && paused.detail.seconds_left <= 1800, String(paused.detail.seconds_left));

  const saved = await save(a, st.attempt_id, q, await key(q));
  assert.equal(saved.saved, false);
  assert.notEqual(saved.paused_at, null);
  assert.deepEqual(await s.owner('select * from public.assessment_answers where attempt_id = $1', [st.attempt_id]), []);
  const nEvents = (await events(st.attempt_id)).length;
  await s.as(a, "select public.record_assessment_event($1, 'left', now(), '{}'::jsonb)", [st.attempt_id]);
  assert.equal((await events(st.attempt_id)).length, nEvents, 'events are ignored while paused');
  const sub = await submit(a, st.attempt_id);
  assert.equal(sub.status, 'in_progress', 'the student can\'t submit while paused');
  const { r: hb } = await one(a, 'select public.assessment_heartbeat($1) as r', [st.attempt_id]);
  assert.notEqual(hb.paused_at, null);
  // The answer can't be written straight to the table either.
  await rejects(
    s.owner('insert into public.assessment_answers (attempt_id, student_id, question_id, choice_id, flagged, saved_at) values ($1, $2, $3, $4, false, now())',
      [st.attempt_id, a, q, await key(q)]),
    '23514',
  );

  // The deadline passes while paused: the timer leaves it alone.
  await unguarded("update public.assessment_attempts set started_at = now() - interval '1 hour', deadline_at = now() - interval '5 minutes' where id = $1", [st.attempt_id]);
  await closeExpired();
  assert.equal((await attempt(st.attempt_id)).status, 'in_progress');

  // Paused 90 seconds: the deadline moves exactly that much.
  await s.owner("update public.assessment_attempts set deadline_at = now() + interval '10 minutes' where id = $1", [st.attempt_id]);
  await pausedFor(st.attempt_id, 90);
  const d1 = (await attempt(st.attempt_id)).deadline_at;
  const { r: u } = await one(t, 'select public.unpause_student($1) as r', [st.attempt_id]);
  const back = await attempt(st.attempt_id);
  assert.equal(back.paused_at, null);
  const moved = (back.deadline_at - d1) / 1000;
  assert.ok(moved >= 90 && moved < 91, String(moved));
  assert.ok(back.paused_seconds >= 90 && back.paused_seconds <= 91, String(back.paused_seconds));
  assert.equal(u.paused_at, null);
  const un = (await events(st.attempt_id)).find((e) => e.kind === 'unpaused');
  assert.equal(un.detail.paused_seconds, back.paused_seconds);
  await s.as(t, 'select public.unpause_student($1)', [st.attempt_id]); // not paused: nothing
  assert.equal((await events(st.attempt_id)).filter((e) => e.kind === 'unpaused').length, 1);
});

test('submit for student: graded now as submitted_by_teacher, logged with the teacher; a paused attempt too', async () => {
  const { t, a, b, aaId } = await setup();
  const st = await start(a, aaId);
  await save(a, st.attempt_id, st.paper[0].question_id, await key(st.paper[0].question_id));
  const { r } = await one(t, 'select public.submit_for_student($1) as r', [st.attempt_id]);
  assert.equal(r.status, 'submitted_by_teacher');
  const [sc] = await s.owner('select score_percent::float as p from public.assessment_attempt_scores where attempt_id = $1', [st.attempt_id]);
  assert.equal(sc.p, 50);
  const sub = (await events(st.attempt_id)).filter((e) => e.kind === 'submitted');
  assert.deepEqual(sub.map((e) => [e.detail.by, e.detail.teacher_id]), [['teacher', t]]);
  await s.as(t, 'select public.submit_for_student($1)', [st.attempt_id]); // again: nothing
  assert.equal((await events(st.attempt_id)).filter((e) => e.kind === 'submitted').length, 1);

  const sb = await start(b, aaId);
  await s.as(t, 'select public.pause_student($1)', [sb.attempt_id]);
  await pausedFor(sb.attempt_id, 30);
  await s.as(t, 'select public.submit_for_student($1)', [sb.attempt_id]);
  const done = await attempt(sb.attempt_id);
  assert.equal(done.status, 'submitted_by_teacher');
  assert.equal(done.paused_at, null);
  assert.ok(done.paused_seconds >= 30, 'the paused time is counted');
  const [{ st: status }] = await s.as(b, 'select status as st from public.my_tests where assessment_assignment_id = $1', [aaId]);
  assert.equal(status, 'submitted');
});

test('only the period\'s teacher can use the controls', async () => {
  const { t, a, b, aaId, testId } = await setup();
  const st = await start(a, aaId);
  await submit(a, st.attempt_id);
  const sb = await start(b, aaId);
  const other = await createTeacher(s, admin);
  for (const uid of [other, a, admin]) {
    await rejects(s.as(uid, 'select public.add_student_time($1, 5)', [sb.attempt_id]), '42501');
    await rejects(s.as(uid, 'select public.pause_student($1)', [sb.attempt_id]), '42501');
    await rejects(s.as(uid, 'select public.unpause_student($1)', [sb.attempt_id]), '42501');
    await rejects(s.as(uid, 'select public.submit_for_student($1)', [sb.attempt_id]), '42501');
    await rejects(s.as(uid, 'select public.set_test_student_time($1, $2, 1.5)', [aaId, a]), '42501');
    await rejects(s.as(uid, 'select public.allow_another_attempt($1, $2)', [aaId, a]), '42501');
    await rejects(s.as(uid, "select public.set_test_attempt_counts($1, 'latest')", [testId]), '42501');
    await rejects(s.as(uid, "select public.override_test_score($1, 90, 'regrade')", [st.attempt_id]), '42501');
  }
  // A student who isn't in the period.
  const outsider = await enrollStudent(s, (await createCourse(s, t, 'Bio', ['P9'])).periods[0].code);
  await rejects(s.as(t, 'select public.set_test_student_time($1, $2, 1.5)', [aaId, outsider]), '42501');
  await rejects(s.as(t, 'select public.allow_another_attempt($1, $2)', [aaId, outsider]), '42501');
  assert.equal((await attempt(sb.attempt_id)).paused_at, null);
});

test('extra time on this test beats the standing extra time; not while taking it; audited', async () => {
  const { t, c, a, b, aaId } = await setup();
  await s.as(t, 'select public.set_extra_time($1, $2, 2.0)', [c.courseId, a]);
  const mult = async (uid) => Number((await s.owner('select private.test_student_multiplier($1, $2) as m', [aaId, uid]))[0].m);
  assert.equal(await mult(a), 2);
  for (const bad of [0.75, 1.1, 3.25]) await rejects(s.as(t, 'select public.set_test_student_time($1, $2, $3)', [aaId, a, bad]), '22023');
  await s.as(t, 'select public.set_test_student_time($1, $2, 1.5)', [aaId, a]);
  assert.equal(await mult(a), 1.5);
  const [mine] = await s.as(a, 'select my_time_limit_minutes from public.my_tests where assessment_assignment_id = $1', [aaId]);
  assert.equal(mine.my_time_limit_minutes, 45);
  await s.as(t, 'select public.set_test_student_time($1, $2, 1.00)', [aaId, a]);
  assert.equal(await mult(a), 1, '1.00 means none on this test, even with standing extra time');
  await s.as(t, 'select public.set_test_student_time($1, $2, null)', [aaId, a]);
  assert.equal(await mult(a), 2, 'null goes back to the standing extra time');
  await s.as(t, 'select public.set_test_student_time($1, $2, null)', [aaId, a]); // no change: no audit row
  const st = await start(a, aaId);
  assert.equal(Number(st.time_multiplier), 2);
  await rejects(s.as(t, 'select public.set_test_student_time($1, $2, 1.5)', [aaId, a]), '23514');
  assert.equal(await mult(b), 1);
  const log = (await changes(aaId)).filter((x) => x.kind === 'student_time');
  assert.deepEqual(log.map((x) => [x.student_id, x.before.time_multiplier, x.after.time_multiplier]),
    [[a, null, 1.5], [a, 1.5, 1], [a, 1, null]]);
});

test('another attempt: after a submit, a fresh paper; needs a window once closed; at most 10; audited', async () => {
  const { t, a, b, aaId } = await setup();
  await rejects(s.as(t, 'select public.allow_another_attempt($1, $2)', [aaId, a]), '23514'); // not taken yet
  const st = await start(a, aaId);
  await rejects(s.as(t, 'select public.allow_another_attempt($1, $2)', [aaId, a]), '23514'); // still taking it
  await submit(a, st.attempt_id);
  // No second start without the teacher.
  assert.equal((await start(a, aaId)).attempt_id, st.attempt_id);
  let [mine] = await s.as(a, 'select attempts_used, attempts_allowed, another_attempt from public.my_tests where assessment_assignment_id = $1', [aaId]);
  assert.deepEqual(mine, { attempts_used: 1, attempts_allowed: 1, another_attempt: false });

  await s.as(t, 'select public.allow_another_attempt($1, $2)', [aaId, a]);
  [mine] = await s.as(a, 'select attempts_used, attempts_allowed, another_attempt from public.my_tests where assessment_assignment_id = $1', [aaId]);
  assert.deepEqual(mine, { attempts_used: 1, attempts_allowed: 2, another_attempt: true });
  const st2 = await start(a, aaId);
  assert.notEqual(st2.attempt_id, st.attempt_id);
  assert.equal(st2.attempt_number, 2);
  assert.equal(st2.attempts_allowed, 2);
  assert.equal(st2.paper.length, 2);
  const items = (id) => s.owner('select count(*)::int as n from public.assessment_attempt_items where attempt_id = $1', [id]);
  assert.equal((await items(st2.attempt_id))[0].n, 2, 'its own paper');
  const started = (await events(st2.attempt_id)).find((e) => e.kind === 'started');
  assert.equal(started.detail.attempt_number, 2);
  await submit(a, st2.attempt_id);

  // Closed for the student: a window is needed (both times, closing later).
  const sb = await sit(b, aaId);
  await closePeriod(aaId);
  await rejects(s.as(t, 'select public.allow_another_attempt($1, $2)', [aaId, b]), '22023');
  await rejects(s.as(t, "select public.allow_another_attempt($1, $2, now(), null)", [aaId, b]), '22023');
  await rejects(s.as(t, "select public.allow_another_attempt($1, $2, now() - interval '2 hours', now() - interval '1 hour')", [aaId, b]), '22023');
  await s.as(t, "select public.allow_another_attempt($1, $2, now() + interval '1 hour', now() + interval '2 hours')", [aaId, b]);
  await assert.rejects(s.as(b, 'select public.start_assessment_attempt($1)', [aaId]), /hasn't opened/); // their window hasn't opened
  await s.owner("update public.assessment_student_settings set opens_at = now() - interval '1 minute' where assignment_id = $1 and student_id = $2", [aaId, b]);
  const sb2 = await start(b, aaId);
  assert.notEqual(sb2.attempt_id, sb);
  assert.equal(sb2.attempt_number, 2);

  const log = (await changes(aaId)).filter((x) => x.kind === 'another_attempt');
  assert.deepEqual(log.map((x) => [x.student_id, x.after.attempts_allowed]), [[a, 2], [b, 2]]);
  assert.notEqual(log[1].after.closes_at, null);

  // At most 10 attempts.
  await s.owner("update public.assessment_student_settings set attempts_allowed = 10 where assignment_id = $1 and student_id = $2", [aaId, a]);
  await unguarded(
    `insert into public.assessment_attempts (assignment_id, class_id, teacher_id, student_id, attempt_number, started_at, deadline_at, status, submitted_at, time_multiplier)
     select assignment_id, class_id, teacher_id, student_id, n, started_at, deadline_at, 'submitted', submitted_at, time_multiplier
       from public.assessment_attempts, generate_series(3, 10) n where id = $1`, [st2.attempt_id]);
  await rejects(s.as(t, 'select public.allow_another_attempt($1, $2)', [aaId, a]), '23514');
});

test('which attempt counts: highest (ties to the later) or latest, on the test and its periods; audited', async () => {
  const { t, c, a, aaId, testId } = await setup({ release: 'on_submit', periods: ['P1', 'P2'] });
  const first = await sit(a, aaId, true);
  await s.as(t, 'select public.allow_another_attempt($1, $2)', [aaId, a]);
  const second = await sit(a, aaId, false);
  const cell = async () =>
    (await s.as(t, 'select status, score_percent::float as g, attempts_used, attempt_counts, counted_attempt_id from public.test_gradebook_cells where assessment_assignment_id = $1 and student_id = $2', [aaId, a]))[0];
  assert.deepEqual(await cell(), { status: 'submitted', g: 100, attempts_used: 2, attempt_counts: 'highest', counted_attempt_id: first });
  let [mine] = await s.as(a, 'select score_percent::float as p, counted_attempt_id from public.my_tests where assessment_assignment_id = $1', [aaId]);
  assert.deepEqual(mine, { p: 100, counted_attempt_id: first });

  await rejects(s.as(t, "select public.set_test_attempt_counts($1, 'best')", [testId]), '22023');
  await s.as(t, "select public.set_test_attempt_counts($1, 'latest')", [testId]);
  assert.deepEqual(await cell(), { status: 'submitted', g: 0, attempts_used: 2, attempt_counts: 'latest', counted_attempt_id: second });
  [mine] = await s.as(a, 'select score_percent::float as p, counted_attempt_id from public.my_tests where assessment_assignment_id = $1', [aaId]);
  assert.deepEqual(mine, { p: 0, counted_attempt_id: second });
  const [{ v }] = await s.owner('select attempt_counts as v from public.assessments where id = $1', [testId]);
  assert.equal(v, 'latest');
  assert.deepEqual((await changes(aaId)).filter((x) => x.after?.attempt_counts).map((x) => [x.before.attempt_counts, x.after.attempt_counts]), [['highest', 'latest']]);
  // A period assigned later takes the test's setting.
  const p2 = c.periods[1].id;
  const { id: aa2 } = await one(t, "select public.assign_test($1, $2, now(), now() + interval '1 day', true, '{}', 'after_close', false) as id", [testId, p2]);
  const [{ v: v2 }] = await s.owner('select attempt_counts as v from public.assessment_assignments where id = $1', [aa2]);
  assert.equal(v2, 'latest');

  // Ties go to the later attempt.
  await s.as(t, "select public.set_test_attempt_counts($1, 'highest')", [testId]);
  await s.as(t, "select public.override_test_score($1, 100, 'regraded')", [second]);
  assert.equal((await cell()).counted_attempt_id, second);
});

test('score overrides: teacher only, a note, newest wins, null restores; the student sees the score marked', async () => {
  const { t, a, b, aaId } = await setup({ release: 'on_submit' });
  const st = await start(a, aaId);
  await rejects(s.as(t, "select public.override_test_score($1, 90, 'early')", [st.attempt_id]), '23514'); // in progress
  await save(a, st.attempt_id, st.paper[0].question_id, await key(st.paper[0].question_id));
  await submit(a, st.attempt_id);
  await rejects(s.as(t, "select public.override_test_score($1, 101, 'too high')", [st.attempt_id]), '22023');
  await rejects(s.as(t, "select public.override_test_score($1, 80, '  ')", [st.attempt_id]), '22023');
  await rejects(s.as(t, 'select public.override_test_score($1, 80, $2)', [st.attempt_id, 'x'.repeat(501)]), '22023');

  const view = async () => (await s.as(t, 'select score_percent::float as g, overridden from public.test_gradebook_cells where attempt_id = $1', [st.attempt_id]))[0];
  assert.deepEqual(await view(), { g: 50, overridden: false });
  await s.as(t, "select public.override_test_score($1, 80, 'Q2 was ambiguous')", [st.attempt_id]);
  await s.as(t, "select public.override_test_score($1, 75.555, 'second look')", [st.attempt_id]);
  assert.deepEqual(await view(), { g: 75.56, overridden: true });
  let r = await result(a, st.attempt_id);
  assert.equal(Number(r.score_percent), 75.56);
  assert.equal(r.overridden, true);
  const [mine] = await s.as(a, 'select score_percent::float as p from public.my_tests where assessment_assignment_id = $1', [aaId]);
  assert.equal(mine.p, 75.56);
  await s.as(t, "select public.override_test_score($1, null, 'back to the computed score')", [st.attempt_id]);
  assert.deepEqual(await view(), { g: 50, overridden: false });
  r = await result(a, st.attempt_id);
  assert.equal(r.overridden, false);
  assert.equal(Number(r.score_percent), 50);

  // Who reads overrides: the teacher only. Nobody edits or deletes them.
  assert.equal((await s.as(t, 'select * from public.assessment_score_overrides where attempt_id = $1', [st.attempt_id])).length, 3);
  assert.deepEqual(await s.as(a, 'select * from public.assessment_score_overrides'), []);
  assert.deepEqual(await s.as(b, 'select * from public.assessment_score_overrides'), []);
  await assert.rejects(s.owner('update public.assessment_score_overrides set note = $2 where attempt_id = $1', [st.attempt_id, 'edited']), /append-only/);
  await assert.rejects(s.owner('delete from public.assessment_score_overrides where attempt_id = $1', [st.attempt_id]), /append-only/);
  await rejects(s.as(t, "insert into public.assessment_score_overrides (attempt_id, student_id, teacher_id, score_percent, note) values ($1, $2, $3, 1, 'x')", [st.attempt_id, a, t]), '42501');
});

test('settings rows: the teacher and that student read them; nobody writes them directly', async () => {
  const { t, a, b, aaId } = await setup();
  await s.as(t, 'select public.set_test_student_time($1, $2, 1.5)', [aaId, a]);
  assert.equal((await s.as(t, 'select * from public.assessment_student_settings where assignment_id = $1', [aaId])).length, 1);
  assert.equal((await s.as(a, 'select * from public.assessment_student_settings')).length, 1);
  assert.deepEqual(await s.as(b, 'select * from public.assessment_student_settings'), []);
  await rejects(s.as(t, 'update public.assessment_student_settings set attempts_allowed = 5 where assignment_id = $1', [aaId]), '42501');
  await assert.rejects(s.owner('delete from public.assessment_student_settings where assignment_id = $1', [aaId]), /never deleted/);
});

test('the student\'s channel: a pause, added time and the teacher\'s submit reach attempt:<id>, only for that student', async () => {
  const { t, a, b, aaId } = await setup();
  const st = await start(a, aaId);
  const topic = `attempt:${st.attempt_id}`;
  await s.as(t, 'select public.pause_student($1)', [st.attempt_id]);
  await s.as(t, 'select public.unpause_student($1)', [st.attempt_id]);
  await s.as(t, 'select public.add_student_time($1, 3)', [st.attempt_id]);
  await s.as(t, 'select public.submit_for_student($1)', [st.attempt_id]);
  const sent = await messages(topic);
  assert.equal(sent.length, 4);
  for (const m of sent) {
    assert.equal(m.event, 'attempt');
    assert.equal(m.private, true);
    assert.deepEqual(Object.keys(m.payload).sort(), ['attempt_id', 'deadline_at', 'locked_at', 'paused_at', 'paused_seconds', 'server_at', 'status']);
  }
  assert.notEqual(sent[0].payload.paused_at, null);
  assert.equal(sent[1].payload.paused_at, null);
  assert.equal(sent[3].payload.status, 'submitted_by_teacher');
  // A student's own answer saves don't send anything here.
  const follow = async (uid, top) => (await one(uid, 'select private.can_follow_attempt($1) as ok', [top])).ok;
  assert.equal(await follow(a, topic), true);
  for (const uid of [b, t, admin]) assert.equal(await follow(uid, topic), false);
  for (const bad of [null, '', 'attempt:', `attempt:${st.attempt_id}x`, `Attempt:${st.attempt_id}`, `assessment:${st.attempt_id}`]) {
    assert.equal(await follow(a, bad), false, String(bad));
  }
  assert.equal(await canRead(a, topic), true);
  assert.equal(await canRead(b, topic), false);
  assert.equal(await canRead(t, topic), false, 'the teacher listens on the period topic instead');
});

test('release (4): a student\'s own later window holds back only their result; show answers waits for every window', async () => {
  const { t, a, b, aaId } = await setup({ release: 'after_close', showAnswers: true });
  const sa = await sit(a, aaId);
  const sb = await sit(b, aaId, false);
  await closePeriod(aaId);
  // A retake for b in a window that's still open.
  await s.as(t, "select public.allow_another_attempt($1, $2, now() - interval '1 minute', now() + interval '1 hour')", [aaId, b]);

  // a: released on the normal schedule, but no answers yet (b's window is open).
  let ra = await result(a, sa);
  assert.equal(ra.released, true);
  assert.equal(Number(ra.score_percent), 100);
  assert.equal(ra.answers, null);
  let [mineA] = await s.as(a, 'select released, score_percent::float as p, counted_attempt_id from public.my_tests where assessment_assignment_id = $1', [aaId]);
  assert.deepEqual(mineA, { released: true, p: 100, counted_attempt_id: sa });

  // b: waits for their own window, retake in progress or not.
  assert.equal((await result(b, sb)).released, false);
  let [mineB] = await s.as(b, 'select released, score_percent, counted_attempt_id from public.my_tests where assessment_assignment_id = $1', [aaId]);
  assert.deepEqual(mineB, { released: false, score_percent: null, counted_attempt_id: null });
  const sb2 = await start(b, aaId);
  assert.equal((await result(a, sa)).released, true, 'b working on a retake doesn\'t hold a back');
  for (const q of sb2.paper) await save(b, sb2.attempt_id, q.question_id, await key(q.question_id));
  await submit(b, sb2.attempt_id);
  [mineB] = await s.as(b, 'select released, score_percent, counted_attempt_id from public.my_tests where assessment_assignment_id = $1', [aaId]);
  assert.deepEqual(mineB, { released: false, score_percent: null, counted_attempt_id: null }, 'no hint that the retake scored higher');
  assert.equal((await result(a, sa)).answers, null);

  // b's window closes: b's result, and everyone's answers.
  await s.owner("update public.assessment_student_settings set opens_at = now() - interval '2 hours', closes_at = now() - interval '1 second' where assignment_id = $1 and student_id = $2", [aaId, b]);
  const rb = await result(b, sb2.attempt_id);
  assert.equal(rb.released, true);
  assert.equal(rb.answers.length, 2);
  [mineB] = await s.as(b, 'select released, score_percent::float as p, counted_attempt_id from public.my_tests where assessment_assignment_id = $1', [aaId]);
  assert.deepEqual(mineB, { released: true, p: 100, counted_attempt_id: sb2.attempt_id });
  ra = await result(a, sa);
  assert.equal(ra.answers.length, 2);
});

test('release (4): show answers waits for every window even "on submit"; a classmate\'s extra time on this test counts', async () => {
  const { t, a, b, aaId } = await setup({ release: 'on_submit', showAnswers: true });
  await s.as(t, 'select public.set_test_student_time($1, $2, 2.0)', [aaId, b]);
  const sa = await sit(a, aaId);
  let r = await result(a, sa);
  assert.equal(r.released, true);
  assert.equal(r.answers, null, 'the period is still open');
  await closePeriod(aaId, 60);
  r = await result(a, sa);
  assert.equal(r.answers, null, 'b still has 30 extra minutes on this test');
  await closePeriod(aaId, 31 * 60);
  r = await result(a, sa);
  assert.equal(r.answers.length, 2);
});

test('release by hand: "Release results" shows the answers at once, even while others can still take it', async () => {
  const { t, a, b, aaId } = await setup({ release: 'manual', showAnswers: true });
  const sa = await sit(a, aaId);
  // b hasn't taken it and the window is open; a paused classmate or a retake changes nothing.
  let r = await result(a, sa);
  assert.equal(r.released, false);
  assert.equal(r.answers, undefined);
  await s.as(t, 'select public.release_test_results($1)', [aaId]);
  r = await result(a, sa);
  assert.equal(r.released, true);
  assert.equal(r.answers.length, 2);
  const sb = await start(b, aaId);
  await s.as(t, 'select public.pause_student($1)', [sb.attempt_id]);
  await s.as(t, 'select public.allow_another_attempt($1, $2)', [aaId, a]);
  assert.equal((await result(a, sa)).answers.length, 2);
  // Without "show answers", releasing shows the score only.
  const x = await setup({ release: 'manual', showAnswers: false });
  const sx = await sit(x.a, x.aaId);
  await s.as(x.t, 'select public.release_test_results($1)', [x.aaId]);
  const rx = await result(x.a, sx);
  assert.equal(rx.released, true);
  assert.equal(rx.answers, null);
  // "After it closes" released early by its button keeps answers waiting.
  const y = await setup({ release: 'after_close', showAnswers: true });
  const sy = await sit(y.a, y.aaId);
  await s.as(y.t, 'select public.release_test_results($1)', [y.aaId]);
  const ry = await result(y.a, sy);
  assert.equal(ry.released, true);
  assert.equal(ry.answers, null);
});

test('release (3): a paused attempt without its own window holds back the period\'s results', async () => {
  const { t, a, b, aaId } = await setup({ release: 'after_close' });
  const sa = await sit(a, aaId);
  const sb = await start(b, aaId);
  await s.as(t, 'select public.pause_student($1)', [sb.attempt_id]);
  await closePeriod(aaId);
  assert.equal((await result(a, sa)).released, false);
  await s.as(t, 'select public.submit_for_student($1)', [sb.attempt_id]);
  assert.equal((await result(a, sa)).released, true);
});

test('A: a paused attempt past the student\'s close shows in Needs attention, then the timer submits it 24 hours later', async () => {
  const { t, a, b, aaId } = await setup();
  const st = await start(a, aaId);
  await s.as(t, 'select public.pause_student($1)', [st.attempt_id]);
  const attention = () =>
    s.as(t, 'select student_id, kind, paused, late from public.student_missing_work where assessment_assignment_id = $1 order by paused', [aaId]);
  assert.deepEqual(await attention(), [], 'the period is still open');
  await closePeriod(aaId, 60);
  assert.deepEqual(await attention(), [
    { student_id: b, kind: 'test', paused: false, late: false },
    { student_id: a, kind: 'test', paused: true, late: false },
  ]);
  // Dismissing doesn't hide it: it goes when the teacher resumes or submits.
  await s.as(t, "select public.dismiss_attention($1, 'missing', null, null, null, $2)", [a, aaId]);
  assert.equal((await attention()).filter((x) => x.paused).length, 1);

  // Under 24 hours past the close: still paused.
  await closePeriod(aaId, 23 * 3600);
  await closeExpired();
  assert.equal((await attempt(st.attempt_id)).status, 'in_progress');
  // Past 24 hours: the timer submits it, logged with the reason.
  await closePeriod(aaId, 24 * 3600 + 60);
  await closeExpired();
  const done = await attempt(st.attempt_id);
  assert.equal(done.status, 'submitted_by_timer');
  assert.equal(done.paused_at, null);
  const sub = (await events(st.attempt_id)).filter((e) => e.kind === 'submitted');
  assert.deepEqual(sub.map((e) => [e.detail.by, e.detail.reason]), [['timer', 'still_paused']]);
  assert.equal((await attention()).filter((x) => x.paused).length, 0);
});

test('A: the 24 hours count from that student\'s own close (their window and extra time)', async () => {
  const { t, a, aaId } = await setup();
  await s.as(t, 'select public.set_test_student_time($1, $2, 2.0)', [aaId, a]); // +30 minutes
  const st = await start(a, aaId);
  await s.as(t, 'select public.pause_student($1)', [st.attempt_id]);
  await closePeriod(aaId, 24 * 3600 + 60); // the period closed 24h 1m ago; a's close was 23h 31m ago
  await closeExpired();
  assert.equal((await attempt(st.attempt_id)).status, 'in_progress');
  await closePeriod(aaId, 24 * 3600 + 31 * 60 + 60);
  await closeExpired();
  assert.equal((await attempt(st.attempt_id)).status, 'submitted_by_timer');
});

// --- 11. A reload isn't leaving ----------------------------------------------

const record = (uid, attemptId, kind, detail = {}) =>
  s.as(uid, 'select public.record_assessment_event($1, $2, now(), $3::jsonb)', [attemptId, kind, JSON.stringify(detail)]);
const timeline = (id) =>
  s.owner('select id, kind, detail->>\'reason\' as reason, excuses_event_id from public.assessment_events where attempt_id = $1 and kind <> \'answered\' order by id', [id]);
const departed = async (t, aaId, student) =>
  (await s.as(t, 'select departures from public.test_gradebook_cells where assessment_assignment_id = $1 and student_id = $2', [aaId, student]))[0].departures;
const liveRow = async (t, testId, student) =>
  (await one(t, 'select public.get_assessment_live($1) as r', [testId])).r.students.find((x) => x.student_id === student);
// Moves an attempt's events back in time (they're append-only for the app).
async function backdate(attemptId, seconds) {
  await s.begin();
  try {
    await s.query('alter table public.assessment_events disable trigger assessment_events_append_only');
    await s.query("update public.assessment_events set occurred_at = occurred_at - make_interval(secs => $2::double precision) where attempt_id = $1",
      [attemptId, seconds]);
    await s.query('alter table public.assessment_events enable trigger assessment_events_append_only');
    await s.commit();
  } catch (error) {
    await s.rollback().catch(() => {});
    throw error;
  }
}

test('reload: the page unloading, then the attempt opening again within 5 seconds, is "reloaded": not counted, not away, held from alerts', async () => {
  const { t, a, aaId, testId } = await setup();
  const st = await start(a, aaId);
  await record(a, st.attempt_id, 'left', { reason: 'page_left' });
  const again = await start(a, aaId);
  assert.equal(again.attempt_id, st.attempt_id);
  const ev = await timeline(st.attempt_id);
  assert.deepEqual(ev.map((e) => e.kind), ['started', 'left', 'reloaded']);
  assert.equal(String(ev[2].excuses_event_id), String(ev[1].id));
  assert.equal(await departed(t, aaId, a), 0);
  const row = await liveRow(t, testId, a);
  assert.equal(row.departures, 0);
  assert.equal(row.away, null);
  const log = (await one(t, 'select public.get_assessment_live($1) as r', [testId])).r.events;
  assert.ok(log.some((e) => e.kind === 'reloaded'));
  assert.equal(log.find((e) => e.kind === 'left').excused, true);
  // The live view holds the "left" (it may yet be a reload); the "reloaded" names it.
  const msgs = (await messages(`assessment:${aaId}`)).map((m) => m.payload);
  assert.equal(msgs.find((m) => m.kind === 'left').may_be_excused, true);
  assert.equal(String(msgs.find((m) => m.kind === 'reloaded').excuses_event_id), String(ev[1].id));
});

test('reload, the other order: the new page opens the attempt first, then the old page\'s "left" arrives', async () => {
  const { t, a, aaId } = await setup();
  const st = await start(a, aaId);
  await start(a, aaId);
  await record(a, st.attempt_id, 'left', { reason: 'page_left' });
  const ev = await timeline(st.attempt_id);
  assert.deepEqual(ev.map((e) => e.kind), ['started', 'resumed', 'left', 'reloaded']);
  assert.equal(String(ev[3].excuses_event_id), String(ev[2].id));
  assert.equal(await departed(t, aaId, a), 0);
});

test('not a reload: opening again after 5 seconds, a tab switch (however quick), or leaving before the page closed', async () => {
  const { t, a, b, aaId, testId } = await setup();
  // Closed the page, came back 6 seconds later: counted, "resumed".
  const st = await start(a, aaId);
  await record(a, st.attempt_id, 'left', { reason: 'page_left' });
  await backdate(st.attempt_id, 6);
  await start(a, aaId);
  assert.deepEqual((await timeline(st.attempt_id)).map((e) => [e.kind, e.excuses_event_id]), [
    ['started', null], ['left', null], ['resumed', null]]);
  assert.equal(await departed(t, aaId, a), 1);
  // A quick tab switch counts at once, and opening the attempt again doesn't excuse it.
  const sb = await start(b, aaId);
  await record(b, sb.attempt_id, 'left', { reason: 'tab_hidden' });
  await record(b, sb.attempt_id, 'returned');
  assert.equal(await departed(t, aaId, b), 1);
  await record(b, sb.attempt_id, 'left', { reason: 'tab_hidden' });
  await start(b, aaId);
  assert.equal(await departed(t, aaId, b), 2);
  assert.equal((await timeline(sb.attempt_id)).at(-1).kind, 'resumed');
  // Away in another tab, then that tab reloads: only the reload is excused.
  await record(b, sb.attempt_id, 'left', { reason: 'window_blur' });
  await record(b, sb.attempt_id, 'left', { reason: 'page_left' });
  await start(b, aaId);
  assert.equal((await timeline(sb.attempt_id)).at(-1).kind, 'reloaded');
  assert.equal(await departed(t, aaId, b), 3);
  assert.equal((await liveRow(t, testId, b)).departures, 3);
  // A "reloaded" the caller writes isn't possible: not an event the page may send.
  await rejects(record(b, sb.attempt_id, 'reloaded'), '22023');
});

test('pauses, the paused cover, the teacher\'s controls and submits never write a "left"', async () => {
  const { t, a, b, aaId } = await setup();
  const st = await start(a, aaId);
  await s.as(t, 'select public.pause_student($1)', [st.attempt_id]);
  // Anything the page reports while paused (the cover is up) is dropped.
  await record(a, st.attempt_id, 'left', { reason: 'tab_hidden' });
  await record(a, st.attempt_id, 'left', { reason: 'page_left' });
  await start(a, aaId);
  await s.as(t, 'select public.unpause_student($1)', [st.attempt_id]);
  await s.as(t, 'select public.add_student_time($1, 5)', [st.attempt_id]);
  await s.as(t, 'select public.submit_for_student($1)', [st.attempt_id]);
  const sb = await sit(b, aaId);
  for (const id of [st.attempt_id, sb]) {
    assert.deepEqual((await timeline(id)).filter((e) => e.kind === 'left'), []);
  }
  assert.equal(await departed(t, aaId, a), 0);
  assert.equal(await departed(t, aaId, b), 0);
});

// --- 12. A test without a close time ------------------------------------------

const cell = async (t, aaId, student) =>
  (await s.as(t, `select status, past_close, effective_close_at, grade_pct from public.test_gradebook_cells
                   where assessment_assignment_id = $1 and student_id = $2`, [aaId, student]))[0];
const closeNow = async (uid, aaId) => (await one(uid, 'select public.close_test_period_now($1) as r', [aaId])).r;

test('no close time: open until "Close now"; no Missing, and results, answers and grades wait for it', async () => {
  const { t, a, b, p1, aaId } = await setup({ showAnswers: true, noClose: true });
  const c = await enrollStudent(s, p1.code, 'c');
  const bAttempt = await sit(b, aaId);
  const st = await start(a, aaId);
  // A full-length sitting: no close to cut it short.
  const at = await attempt(st.attempt_id);
  assert.equal((at.deadline_at - at.started_at) / 60000, 30);

  assert.deepEqual(await cell(t, aaId, c), { status: 'not_started', past_close: false, effective_close_at: null, grade_pct: null });
  assert.equal((await cell(t, aaId, b)).grade_pct, null);
  const mine = (await s.as(c, 'select status, my_close_at from public.my_tests where assessment_assignment_id = $1', [aaId]))[0];
  assert.deepEqual(mine, { status: 'open', my_close_at: null });
  assert.equal((await result(b, bAttempt)).released, false);
  assert.equal((await s.owner('select private.test_answers_open($1) as ok', [aaId]))[0].ok, false);
  // Nothing past due, so nothing in Needs attention.
  assert.equal((await s.as(t, 'select count(*)::int as n from public.student_missing_work where assessment_assignment_id = $1', [aaId]))[0].n, 0);

  // Close now: the attempt in progress is submitted by the timer; audited.
  const r = await closeNow(t, aaId);
  assert.equal(r.submitted, 1);
  assert.equal((await attempt(st.attempt_id)).status, 'submitted_by_timer');
  assert.deepEqual((await events(st.attempt_id)).at(-1), { kind: 'submitted', detail: { by: 'timer', reason: 'closed' } });
  const audit = (await changes(aaId)).filter((x) => x.kind === 'closes_at');
  assert.equal(audit.length, 1);
  assert.equal(audit[0].before, null);
  assert.equal(audit[0].after.closed_now, true);

  // Now it has closed: Missing, grades count, results and answers release.
  assert.equal((await cell(t, aaId, c)).status, 'missing');
  assert.equal((await cell(t, aaId, c)).past_close, true);
  assert.notEqual((await cell(t, aaId, b)).grade_pct, null);
  const res = await result(b, bAttempt);
  assert.equal(res.released, true);
  assert.ok(Array.isArray(res.answers));
  assert.equal((await s.as(c, 'select status from public.my_tests where assessment_assignment_id = $1', [aaId]))[0].status, 'closed');
  await rejects(start(c, aaId), '22023');
  // Once.
  await rejects(closeNow(t, aaId), '23514');
});

test('Close now: extra time keeps only its extra minutes; a paused attempt stays paused; own windows untouched', async () => {
  const { t, a, b, p1, aaId } = await setup({ noClose: true });
  const c = await enrollStudent(s, p1.code, 'c');
  await s.as(t, 'select public.set_test_student_time($1, $2, 1.5)', [aaId, a]);
  const sa = await start(a, aaId);
  const sb = await start(b, aaId);
  await s.as(t, 'select public.pause_student($1)', [sb.attempt_id]);
  // c sat it, then got another attempt in a window of their own.
  await sit(c, aaId);
  await s.as(t, "select public.allow_another_attempt($1, $2, now() - interval '1 minute', now() + interval '2 hours')", [aaId, c]);
  const sc = await start(c, aaId);
  const cBefore = await attempt(sc.attempt_id);

  const r = await closeNow(t, aaId);
  assert.equal(r.submitted, 0);
  const closesAt = new Date(r.closes_at);
  // a: 15 extra minutes after the close (their 45-minute sitting is cut to that).
  const aAfter = await attempt(sa.attempt_id);
  assert.equal(aAfter.status, 'in_progress');
  assert.equal((aAfter.deadline_at - closesAt) / 60000, 15);
  const messagesForA = (await messages(`attempt:${sa.attempt_id}`)).map((m) => m.payload);
  assert.equal(new Date(messagesForA.at(-1).deadline_at).getTime(), aAfter.deadline_at.getTime());
  // b: still paused. c: their own window, unchanged.
  assert.notEqual((await attempt(sb.attempt_id)).paused_at, null);
  assert.equal((await attempt(sc.attempt_id)).deadline_at.getTime(), cBefore.deadline_at.getTime());
  // A deadline still only moves later otherwise.
  await rejects(s.owner("update public.assessment_attempts set deadline_at = deadline_at - interval '1 minute' where id = $1", [sc.attempt_id]), '23514');
});

test('Close now: only the period\'s teacher, only once it has opened, not when archived', async () => {
  const { t, c: course, testId } = await setup({ noClose: true, periods: ['P1', 'P2'] });
  const p2 = course.periods[1];
  const { id: later } = await one(
    t, "select public.assign_test($1, $2, now() + interval '1 hour', null, true, '{}', 'after_close', false) as id", [testId, p2.id]);
  await rejects(closeNow(t, later), '23514');
  await rejects(closeNow(await createTeacher(s, admin), later), '42501');
  const student = await enrollStudent(s, p2.code, 'x');
  await rejects(closeNow(student, later), '42501');
});

test('update_test_period: no close time is the latest; setting one later needs a future time, and attempts end at it', async () => {
  const { t, a, aaId } = await setup({ noClose: true });
  // As text: a JavaScript Date would drop the microseconds, and the open time can't change.
  const opens = (await s.owner('select opens_at::text as o from public.assessment_assignments where id = $1', [aaId]))[0].o;
  const upd = (closes) =>
    s.as(t, "select public.update_test_period($1, $2, $3, true, '{}', 'after_close', false)", [aaId, opens, closes]);
  const st = await start(a, aaId);
  await rejects(upd(new Date(Date.now() - 60_000)), '23514');
  const fiveMin = new Date(Date.now() + 5 * 60_000);
  await upd(fiveMin);
  assert.equal((await attempt(st.attempt_id)).deadline_at.getTime(), fiveMin.getTime());
  // A close time can go back to none (later), not earlier.
  await rejects(upd(new Date(Date.now() + 60_000)), '23514');
  await upd(null);
  assert.equal((await s.owner('select closes_at from public.assessment_assignments where id = $1', [aaId]))[0].closes_at, null);
  assert.deepEqual((await changes(aaId)).filter((x) => x.kind === 'closes_at').map((x) => [x.before === null, x.after === null]), [
    [true, false], [false, true]]);
  // A close before the open is still refused.
  await rejects(s.as(t, "select public.update_test_period($1, $2::timestamptz, $2::timestamptz - interval '1 minute', true, '{}', 'after_close', false)", [aaId, opens]), '22023');
});
