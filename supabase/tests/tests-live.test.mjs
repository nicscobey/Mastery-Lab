// Migration 8b: the live view (docs/redesign-phase-8-plan.md §8b). Who may
// listen on a period's topic, what is broadcast (ids, never names), signs of
// life, lost connection once per silence, the live state, departures counted
// the same everywhere, and the question count for the start page.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createTeacher, enrollStudent } from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('tests-live');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const rejects = (promise, code) => assert.rejects(promise, (e) => e.code === code, `expected ${code}`);
const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const CHOICES = ['Right', 'Wrong 1', 'Wrong 2', 'Wrong 3'];

// A published quiz with three "Only on this test" questions in P1 (open now),
// a student in P1, and the student's attempt started.
async function setup() {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1']);
  const student = await enrollStudent(s, c.periods[0].code);
  const { id: testId } = await one(t, "select public.create_test($1, null, 'Unit 3 quiz', 'quiz') as id", [c.courseId]);
  const questions = [];
  for (const prompt of ['Q1', 'Q2', 'Q3']) {
    questions.push((await one(t, 'select public.create_test_question($1, null, $2, $3, 1, null, 1) as id', [testId, prompt, CHOICES])).id);
  }
  await s.as(t, 'select public.publish_test($1)', [testId]);
  // Leaving is only reported here; the lock has its own tests (leaving-a-test.test.mjs).
  await s.owner('update public.assessments set lock_on_leave = false where id = $1', [testId]);
  const { id: aaId } = await one(
    t,
    `select public.assign_test($1, $2, now() - interval '1 hour', now() + interval '1 day', true, '{}', 'after_close', false) as id`,
    [testId, c.periods[0].id],
  );
  const { r: state } = await one(student, 'select public.start_assessment_attempt($1) as r', [aaId]);
  return { t, c, student, testId, aaId, attemptId: state.attempt_id, paper: state.paper, questions };
}

const event = (uid, attemptId, kind, detail = {}) =>
  s.as(uid, 'select public.record_assessment_event($1, $2, now(), $3::jsonb)', [attemptId, kind, JSON.stringify(detail)]);
const messages = (topic) =>
  s.owner("select event, payload, private from realtime.messages where topic = $1 order by inserted_at, id", [topic]);
// What a user can read on a topic, the way Realtime checks a private channel.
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

test('can_watch_assessment: the period\'s teacher only; not another teacher, the student, an admin or a malformed topic', async () => {
  const { t, student, aaId } = await setup();
  const topic = `assessment:${aaId}`;
  const watch = async (uid, top) => (await one(uid, 'select private.can_watch_assessment($1) as ok', [top])).ok;
  assert.equal(await watch(t, topic), true);
  assert.equal(await watch(await createTeacher(s, admin), topic), false);
  assert.equal(await watch(student, topic), false);
  assert.equal(await watch(admin, topic), false);
  for (const bad of [null, '', 'assessment:', `assessment:${aaId}x`, `Assessment:${aaId}`, `lab:${aaId}`, 'assessment:not-a-uuid']) {
    assert.equal(await watch(t, bad), false, String(bad));
  }
  // Reading through the policy: the teacher sees the period's messages, nobody else does.
  assert.equal(await canRead(t, topic), true);
  assert.equal(await canRead(student, topic), false);
  assert.equal(await canRead(await createTeacher(s, admin), topic), false);
});

test('nobody can send from a browser: no INSERT policy on realtime.messages', async () => {
  const { t, student, aaId } = await setup();
  for (const uid of [t, student]) {
    await rejects(
      s.as(uid, "insert into realtime.messages (topic, extension, payload, event, private) values ($1, 'broadcast', '{}', 'live', true)", [`assessment:${aaId}`]),
      '42501',
    );
  }
});

test('each event is broadcast once on the period\'s private topic, with ids and no names or answers', async () => {
  const { student, aaId, attemptId, paper } = await setup();
  const topic = `assessment:${aaId}`;
  await event(student, attemptId, 'left', { reason: 'tab_hidden' });
  await s.as(student, 'select public.save_assessment_answer($1, $2, $3, false)', [attemptId, paper[0].question_id, paper[0].choices[0].id]);
  const sent = await messages(topic);
  assert.deepEqual(sent.map((m) => m.payload.kind), ['started', 'left', 'answered']);
  for (const m of sent) {
    assert.equal(m.event, 'live');
    assert.equal(m.private, true);
    assert.deepEqual(Object.keys(m.payload).sort(), ['at', 'attempt_id', 'by', 'by_id', 'event_id', 'excuses_event_id', 'kind', 'locked', 'may_be_excused', 'reason', 'server_at', 'slip', 'student_id', 'waiting']);
    assert.equal(m.payload.attempt_id, attemptId);
    assert.equal(m.payload.student_id, student);
  }
  assert.equal(sent[1].payload.reason, 'tab_hidden');
  const text = JSON.stringify(sent);
  assert.ok(!text.includes('Q1') && !text.includes('Right') && !/student\s*\d|@/.test(text));
});

test('heartbeat: marks the student seen and broadcasts "seen"; refused for someone else\'s attempt; quiet once submitted', async () => {
  const { t, c, student, aaId, attemptId } = await setup();
  await s.owner("update public.assessment_attempts set last_seen_at = now() - interval '1 minute' where id = $1", [attemptId]);
  const { r } = await one(student, 'select public.assessment_heartbeat($1) as r', [attemptId]);
  assert.equal(r.status, 'in_progress');
  const [{ fresh }] = await s.owner("select last_seen_at > now() - interval '5 seconds' as fresh from public.assessment_attempts where id = $1", [attemptId]);
  assert.equal(fresh, true);
  assert.equal((await messages(`assessment:${aaId}`)).filter((m) => m.payload.kind === 'seen').length, 1);
  await rejects(s.as(t, 'select public.assessment_heartbeat($1)', [attemptId]), '42501');
  const other = await enrollStudent(s, c.periods[0].code);
  await rejects(s.as(other, 'select public.assessment_heartbeat($1)', [attemptId]), '42501');
  await s.as(student, 'select public.submit_assessment_attempt($1)', [attemptId]);
  const { r: after } = await one(student, 'select public.assessment_heartbeat($1) as r', [attemptId]);
  assert.equal(after.status, 'submitted');
  assert.equal((await messages(`assessment:${aaId}`)).filter((m) => m.payload.kind === 'seen').length, 1);
});

test('record_connection_lost: only after 40+ seconds of silence, once per silence, by the period\'s teacher', async () => {
  const { t, student, testId, attemptId } = await setup();
  const lost = async (uid) => (await one(uid, 'select public.record_connection_lost($1) as ok', [attemptId])).ok;
  assert.equal(await lost(t), false, 'seen just now');
  await s.owner("update public.assessment_attempts set last_seen_at = now() - interval '1 minute' where id = $1", [attemptId]);
  assert.equal(await lost(t), true);
  assert.equal(await lost(t), false, 'already recorded for this silence');
  await rejects(s.as(await createTeacher(s, admin), 'select public.record_connection_lost($1)', [attemptId]), '42501');
  await rejects(s.as(student, 'select public.record_connection_lost($1)', [attemptId]), '42501');
  // Writing it isn't a sign of life: the live view shows them lost.
  const [{ quiet }] = await s.owner("select last_seen_at < now() - interval '50 seconds' as quiet from public.assessment_attempts where id = $1", [attemptId]);
  assert.equal(quiet, true);
  const lostAt = async () =>
    (await one(t, 'select public.get_assessment_live($1) as r', [testId])).r.students.find((x) => x.student_id === student).lost_at;
  assert.notEqual(await lostAt(), null);
  // The student's next heartbeat is: no longer lost, and nothing more to record.
  await s.as(student, 'select public.assessment_heartbeat($1)', [attemptId]);
  assert.equal(await lostAt(), null);
  assert.equal(await lost(t), false);
  const [{ n }] = await s.owner("select count(*)::int as n from public.assessment_events where attempt_id = $1 and kind = 'connection_lost'", [attemptId]);
  assert.equal(n, 1);
});

test('get_assessment_live: students with time, answered, departures (excused left out), away, lost, and the log', async () => {
  const { t, c, student, testId, aaId, attemptId, paper } = await setup();
  const waiting = await enrollStudent(s, c.periods[0].code);
  await s.as(student, 'select public.save_assessment_answer($1, $2, $3, false)', [attemptId, paper[0].question_id, paper[0].choices[1].id]);
  // A real reference-sheet blip (excused), then a tab switch (counted, and away).
  await event(student, attemptId, 'reference_opened');
  await event(student, attemptId, 'left', { reason: 'fullscreen_exit', reference_panel: true });
  await event(student, attemptId, 'returned');
  await event(student, attemptId, 'left', { reason: 'tab_hidden' });
  const { r: live } = await one(t, 'select public.get_assessment_live($1) as r', [testId]);
  assert.equal(live.test.title, 'Unit 3 quiz');
  assert.deepEqual(live.periods.map((p) => p.id), [aaId]);
  const me = live.students.find((x) => x.student_id === student);
  assert.equal(me.status, 'in_progress');
  assert.equal(me.answered, 1);
  assert.equal(me.questions, 3);
  assert.equal(me.departures, 1);
  assert.equal(me.away.reason, 'tab_hidden');
  assert.equal(me.lost_at, null);
  assert.equal(me.extra_minutes, 0);
  const other = live.students.find((x) => x.student_id === waiting);
  assert.equal(other.status, 'not_started');
  assert.equal(other.attempt_id, null);
  assert.deepEqual(live.events.map((e) => e.kind), ['left', 'returned', 'left', 'reference_opened', 'started']);
  assert.deepEqual(live.events.map((e) => e.excused), [false, false, true, false, false]);
  assert.ok(!live.events.some((e) => e.kind === 'answered'));
  // Coming back clears "away".
  await event(student, attemptId, 'returned');
  const { r: again } = await one(t, 'select public.get_assessment_live($1) as r', [testId]);
  assert.equal(again.students.find((x) => x.student_id === student).away, null);
  // Other teachers and students can't read it.
  await rejects(s.as(await createTeacher(s, admin), 'select public.get_assessment_live($1)', [testId]), '42501');
  await rejects(s.as(student, 'select public.get_assessment_live($1)', [testId]), '42501');
});

const departures = async (t, aaId, student) =>
  (await s.as(t, 'select departures from public.test_gradebook_cells where assessment_assignment_id = $1 and student_id = $2', [aaId, student]))[0].departures;
const excuses = (attemptId) =>
  s.owner("select kind, excuses_event_id, detail from public.assessment_events where attempt_id = $1 and kind in ('left', 'returned') order by id", [attemptId]);

test('excused is the database\'s decision: a page claiming excused=true on a normal exit still counts', async () => {
  const { t, student, aaId, attemptId } = await setup();
  await event(student, attemptId, 'left', { reason: 'tab_hidden', excused: true });
  await event(student, attemptId, 'returned', { excused: true });
  // A full-screen exit with no reference sheet open isn't excused either.
  await event(student, attemptId, 'left', { reason: 'fullscreen_exit', reference_panel: true, excused: true });
  await event(student, attemptId, 'returned');
  assert.equal(await departures(t, aaId, student), 2);
  const rows = await excuses(attemptId);
  assert.ok(rows.every((r) => r.excuses_event_id === null));
  assert.ok(rows.every((r) => !('excused' in r.detail)), 'the page\'s flag is dropped');
  const sent = (await messages(`assessment:${aaId}`)).filter((m) => m.payload.kind === 'left');
  assert.deepEqual(sent.map((m) => m.payload.may_be_excused), [false, false]);
});

test('a real reference-sheet blip back within 5 seconds is excused: not counted, not alerted, still in the timeline', async () => {
  const { t, student, testId, aaId, attemptId } = await setup();
  await event(student, attemptId, 'reference_opened');
  await event(student, attemptId, 'left', { reason: 'fullscreen_exit' });
  await event(student, attemptId, 'returned');
  assert.equal(await departures(t, aaId, student), 0);
  const [, back] = await excuses(attemptId);
  const [{ id: leftId }] = await s.owner("select id from public.assessment_events where attempt_id = $1 and kind = 'left'", [attemptId]);
  assert.equal(String(back.excuses_event_id), String(leftId));
  const sent = await messages(`assessment:${aaId}`);
  assert.equal(sent.find((m) => m.payload.kind === 'left').payload.may_be_excused, true);
  assert.equal(String(sent.find((m) => m.payload.kind === 'returned').payload.excuses_event_id), String(leftId));
  const { r: live } = await one(t, 'select public.get_assessment_live($1) as r', [testId]);
  const me = live.students.find((x) => x.student_id === student);
  assert.equal(me.departures, 0);
  assert.equal(me.away, null);
  assert.equal(live.events.find((e) => e.kind === 'left').excused, true);
});

test('not excused: back after more than 5 seconds; the sheet closed before leaving; a tab switch with the sheet open', async () => {
  // Over 5 seconds (the left is written 10 seconds in the past by the fixture).
  const a = await setup();
  await event(a.student, a.attemptId, 'reference_opened');
  await s.owner(`insert into public.assessment_events (attempt_id, assignment_id, student_id, kind, occurred_at, detail)
                 values ($1, $2, $3, 'left', now() - interval '10 seconds', '{"reason": "fullscreen_exit"}')`, [a.attemptId, a.aaId, a.student]);
  await event(a.student, a.attemptId, 'returned');
  assert.equal(await departures(a.t, a.aaId, a.student), 1);
  // The sheet was closed before leaving.
  const b = await setup();
  await event(b.student, b.attemptId, 'reference_opened');
  await event(b.student, b.attemptId, 'reference_closed');
  await event(b.student, b.attemptId, 'left', { reason: 'fullscreen_exit' });
  await event(b.student, b.attemptId, 'returned');
  assert.equal(await departures(b.t, b.aaId, b.student), 1);
  // Switching tabs isn't a full-screen exit, sheet or no sheet.
  const c = await setup();
  await event(c.student, c.attemptId, 'reference_opened');
  await event(c.student, c.attemptId, 'left', { reason: 'tab_hidden' });
  await event(c.student, c.attemptId, 'returned');
  assert.equal(await departures(c.t, c.aaId, c.student), 1);
});

test('my_tests: question_count (a random block counts as N) for the student; nothing for others', async () => {
  const { t, c, student, testId, aaId, questions } = await setup();
  const [row] = await s.as(student, 'select question_count from public.my_tests where assessment_assignment_id = $1', [aaId]);
  assert.equal(row.question_count, 3);
  assert.ok(questions.length === 3 && c.courseId);
  const outsider = await enrollStudent(s, (await createCourse(s, t, 'Bio', ['P7'])).periods[0].code);
  assert.equal((await one(outsider, 'select private.test_question_count($1) as n', [testId])).n, 0);
});
