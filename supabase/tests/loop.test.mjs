// Migration 15: the practice loop, voiding, the activity log, timing,
// fluency, the watch list and the fast-answer flag.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import {
  answer, buildCourse, choiceFor, createAdmin, createAssignment, createClass, createObjective,
  createPublishedReview, createTeacher, dealCard, enrollStudent, practice, startAttempt,
} from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('loop');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

// Privileged fixture edits with the append-only triggers off (one transaction).
async function backdate(statements) {
  await s.begin();
  try {
    for (const t of ['attempt_items', 'practice_events', 'question_responses']) {
      await s.query(`alter table public.${t} disable trigger ${t}_append_only`);
    }
    for (const [sql, params] of statements) await s.query(sql, params);
    for (const t of ['attempt_items', 'practice_events', 'question_responses']) {
      await s.query(`alter table public.${t} enable trigger ${t}_append_only`);
    }
    await s.commit();
  } catch (error) {
    await s.rollback();
    throw error;
  }
}

// Deals the next card, pretends it was shown `seconds` ago, answers it.
async function timedAnswer(student, attemptId, seconds, correct = true) {
  const card = await dealCard(s, student, attemptId);
  await backdate([[`update public.attempt_items set issued_at = clock_timestamp() - make_interval(secs => $2) where id = $1`, [card.item_id, seconds]]]);
  const [{ r }] = await s.as(student, 'select public.submit_response($1, $2) as r',
    [card.item_id, await choiceFor(s, card.item_id, correct)]);
  const [{ q }] = await s.owner('select question_id as q from public.attempt_items where id = $1', [card.item_id]);
  return { ...r, question: q, item: card.item_id };
}

const event = (student, attemptId, kind, item = null, detail = {}) =>
  s.as(student, 'select public.record_practice_event($1, $2, $3, $4::jsonb) as r', [attemptId, kind, item, JSON.stringify(detail)])
    .then((rows) => rows[0].r);

test('spacing: the deck loops, and a question never returns within 5 cards', async () => {
  const course = await buildCourse(s, admin, { questionsPerObjective: 10 });
  const student = await enrollStudent(s, course.code);
  const { attemptId } = await practice(s, student, course.assignmentId, 40, (i) => i % 3 !== 0);
  const rows = await s.owner('select question_id from public.attempt_items where attempt_id = $1 order by position', [attemptId]);
  const qs = rows.map((r) => r.question_id);
  assert.equal(qs.length, 40);
  assert.equal(new Set(qs).size, 10, 'all 10 questions, repeated in a loop');
  for (let i = 0; i < qs.length; i += 1) {
    assert.ok(!qs.slice(Math.max(0, i - 5), i).includes(qs[i]), `card ${i + 1} repeats within 5`);
  }
});

test('every 4th card comes from a mastered objective while others are unmastered', async () => {
  const course = await buildCourse(s, admin, { objectives: 2, questionsPerObjective: 10 });
  const student = await enrollStudent(s, course.code);
  const a = course.objectives[0].objectiveId;
  // Objective A always right (mastered after its 10th card); B always wrong.
  const attempt = await startAttempt(s, student, course.assignmentId);
  const objectives = [];
  for (let i = 0; i < 32; i += 1) {
    const card = await dealCard(s, student, attempt.attempt_id);
    objectives.push(card.objective_id);
    await answer(s, student, card.item_id, card.objective_id === a);
  }
  const masteredAt = objectives.map((o, i) => (o === a ? i : -1)).filter((i) => i >= 0)[9]; // A's 10th card
  for (let i = masteredAt + 1; i < 32; i += 1) {
    const expectA = (i + 1) % 4 === 0;
    assert.equal(objectives[i] === a, expectA, `card ${i + 1}: ${expectA ? 'mastered A' : 'unmastered B'}`);
  }
});

test('voiding: the current card is voided, never counts, and the payload hides its content', async () => {
  const course = await buildCourse(s, admin, { questionsPerObjective: 10, fullScreen: true });
  const student = await enrollStudent(s, course.code);
  const attempt = await startAttempt(s, student, course.assignmentId);
  const card = await dealCard(s, student, attempt.attempt_id);
  assert.ok(card.prompt && card.choices.length >= 2 && !('correct_choice_id' in card));

  // Leaving without naming a card (e.g. from the feedback screen) voids nothing.
  assert.equal((await event(student, attempt.attempt_id, 'left', null, { reason: 'tab_hidden' })).voided, false);
  // Leaving with the card on screen voids it.
  assert.equal((await event(student, attempt.attempt_id, 'left', card.item_id, { reason: 'fullscreen_exit' })).voided, true);
  await event(student, attempt.attempt_id, 'returned');
  await assert.rejects(
    s.as(student, 'select public.submit_response($1, $2)', [card.item_id, await choiceFor(s, card.item_id, true)]),
    /voided/,
  );
  // A second 'left' for the same card doesn't void again.
  assert.equal((await event(student, attempt.attempt_id, 'left', card.item_id, { reason: 'tab_hidden' })).voided, false);

  const next = await dealCard(s, student, attempt.attempt_id);
  assert.notEqual(next.item_id, card.item_id, 'a new card is dealt after a void');

  const [{ p }] = await s.as(student, 'select public.get_attempt($1) as p', [attempt.attempt_id]);
  assert.equal(p.voided_count, 1);
  assert.equal(p.answered_count, 0);
  const voided = p.items.find((i) => i.item_id === card.item_id);
  assert.ok(voided.voided && voided.void_reason === 'fullscreen_exit' && !('prompt' in voided));
  const current = p.items.find((i) => i.item_id === next.item_id);
  assert.ok(current.prompt && !('correct_choice_id' in current));
  assert.equal(p.current_item_id, next.item_id);
  assert.equal(p.items.length, 2, 'only voided, answered and current cards are in the payload');

  const kinds = (await s.owner('select kind::text from public.practice_events where attempt_id = $1 order by id', [attempt.attempt_id]))
    .map((r) => r.kind);
  assert.deepEqual(kinds, ['session_started', 'card_dealt', 'left', 'card_voided', 'left', 'returned', 'left', 'card_dealt']);
  const [{ responses }] = await s.owner('select count(*)::int as responses from public.question_responses where attempt_id = $1', [attempt.attempt_id]);
  assert.equal(responses, 0, 'the voided card never became a response');

  await assert.rejects(event(student, attempt.attempt_id, 'card_dealt'), /unknown event kind/);
  const other = await enrollStudent(s, course.code);
  await assert.rejects(event(other, attempt.attempt_id, 'left'), /not found or not permitted/);
});

test('full screen not required: leaving the tab swaps the question, counts neither way and never reaches the watch list', async () => {
  const course = await buildCourse(s, admin, { questionsPerObjective: 10 });
  const student = await enrollStudent(s, course.code);
  const seen = async () => (await s.as(student, 'select full_screen from public.my_assignments where assignment_id = $1', [course.assignmentId]))[0].full_screen;
  const watched = () => s.as(course.teacherId, 'select voided_cards from public.student_watch_list where student_id = $1', [student]);
  assert.equal(await seen(), false);
  const attempt = await startAttempt(s, student, course.assignmentId);
  const card = await dealCard(s, student, attempt.attempt_id);

  // Another window, or leaving full screen by choice: nothing happens.
  for (const reason of ['window_blur', 'fullscreen_exit']) {
    assert.equal((await event(student, attempt.attempt_id, 'left', card.item_id, { reason })).voided, false);
  }
  assert.equal((await dealCard(s, student, attempt.attempt_id)).item_id, card.item_id);

  // Another tab: a different question, and nothing counted.
  assert.equal((await event(student, attempt.attempt_id, 'left', card.item_id, { reason: 'tab_hidden' })).voided, true);
  const next = await dealCard(s, student, attempt.attempt_id);
  assert.notEqual(next.prompt, card.prompt);
  const [{ n }] = await s.owner('select count(*)::int as n from public.question_responses where attempt_id = $1', [attempt.attempt_id]);
  assert.equal(n, 0);
  assert.deepEqual(await watched(), []);
  const [logged] = await s.owner("select detail from public.practice_events where attempt_id = $1 and kind = 'card_voided'", [attempt.attempt_id]);
  assert.deepEqual(logged.detail, { reason: 'tab_hidden', swapped: true });

  // The teacher requires full screen: from then on it counts as leaving.
  await s.as(course.teacherId, `select public.save_practice_settings($1, '{"full_screen": true}')`, [course.reviewId]);
  assert.equal(await seen(), true);
  assert.equal((await event(student, attempt.attempt_id, 'left', next.item_id, { reason: 'window_blur' })).voided, true);
  assert.deepEqual(await watched(), [{ voided_cards: 1 }], 'the earlier swap still isn\'t counted');
});

test('timing: response_ms is measured on the server and repeats report the previous time', async () => {
  const course = await buildCourse(s, admin, { questionsPerObjective: 10 });
  const student = await enrollStudent(s, course.code);
  const attempt = await startAttempt(s, student, course.assignmentId);
  const seen = new Map();
  let repeat = null;
  for (let i = 0; i < 20 && !repeat; i += 1) {
    const r = await timedAnswer(student, attempt.attempt_id, 12 + i);
    assert.ok(r.response_ms >= (12 + i) * 1000 && r.response_ms < (13 + i) * 1000, `response_ms ${r.response_ms}`);
    if (seen.has(r.question)) repeat = { r, previous: seen.get(r.question) };
    else assert.equal(r.previous_response_ms, null);
    seen.set(r.question, r.response_ms);
  }
  assert.ok(repeat, 'the loop repeated a question');
  assert.equal(repeat.r.previous_response_ms, repeat.previous);
});

test('a session idle for 30 minutes is closed at its last activity; next_card and start_attempt agree', async () => {
  const course = await buildCourse(s, admin, { questionsPerObjective: 10 });
  const student = await enrollStudent(s, course.code);
  const { attempt_id: attemptId } = await startAttempt(s, student, course.assignmentId);
  await dealCard(s, student, attemptId); // a card on screen, never answered
  const shift = [
    [`update public.practice_attempts set started_at = started_at - interval '40 minutes' where id = $1`, [attemptId]],
    [`update public.attempt_items set issued_at = issued_at - interval '40 minutes' where attempt_id = $1`, [attemptId]],
    [`update public.practice_events set occurred_at = occurred_at - interval '40 minutes' where attempt_id = $1`, [attemptId]],
  ];
  // practice_attempts only lets status change (guard trigger): off for the fixture too.
  await backdate([
    ['alter table public.practice_attempts disable trigger practice_attempts_guard', []],
    ['alter table public.practice_attempts disable trigger practice_attempts_immutable', []],
    ...shift,
    ['alter table public.practice_attempts enable trigger practice_attempts_immutable', []],
    ['alter table public.practice_attempts enable trigger practice_attempts_guard', []],
  ]);
  const [{ last }] = await s.owner('select private.last_activity($1) as last', [attemptId]);

  const [{ c }] = await s.as(student, 'select public.next_card($1) as c', [attemptId]);
  assert.deepEqual(c, { session_ended: true });
  const [closed] = await s.owner('select status, ended_at, ended_reason from public.practice_attempts where id = $1', [attemptId]);
  assert.equal(closed.status, 'completed');
  assert.equal(new Date(closed.ended_at).getTime(), new Date(last).getTime(), 'ended at the last activity, not now');
  const [ended] = await s.owner(`select detail->>'reason' as reason from public.practice_events where attempt_id = $1 and kind = 'session_ended'`, [attemptId]);
  assert.equal(ended.reason, 'inactive');

  const fresh = await startAttempt(s, student, course.assignmentId);
  assert.notEqual(fresh.attempt_id, attemptId, 'returning starts a new session');
});

test('client event cap: 500 per session', async () => {
  const course = await buildCourse(s, admin, { questionsPerObjective: 10 });
  const student = await enrollStudent(s, course.code);
  const attempt = await startAttempt(s, student, course.assignmentId);
  await s.owner(
    `insert into public.practice_events (attempt_id, assignment_id, class_id, student_id, kind, detail)
     select pa.id, pa.assignment_id, pa.class_id, pa.student_id, 'copy_blocked', '{"action":"copy"}'
       from public.practice_attempts pa, generate_series(1, 499) where pa.id = $1`,
    [attempt.attempt_id],
  );
  assert.equal((await event(student, attempt.attempt_id, 'copy_blocked', null, { action: 'cut' })).capped, undefined);
  assert.equal((await event(student, attempt.attempt_id, 'copy_blocked', null, { action: 'cut' })).capped, true);
  // Oversized detail is replaced, not rejected (fresh session, below the cap).
  const other = await enrollStudent(s, course.code);
  const otherAttempt = await startAttempt(s, other, course.assignmentId);
  await event(other, otherAttempt.attempt_id, 'page_modified', null, { x: 'y'.repeat(2000) });
  const [{ detail }] = await s.owner(`select detail from public.practice_events where attempt_id = $1 and kind = 'page_modified'`, [otherAttempt.attempt_id]);
  assert.deepEqual(detail, { truncated: true });
});

test('RLS: events and voids are visible to the student and their teacher only', async () => {
  const course = await buildCourse(s, admin, { questionsPerObjective: 10, fullScreen: true });
  const student = await enrollStudent(s, course.code);
  const classmate = await enrollStudent(s, course.code);
  const attempt = await startAttempt(s, student, course.assignmentId);
  const card = await dealCard(s, student, attempt.attempt_id);
  await event(student, attempt.attempt_id, 'left', card.item_id, { reason: 'window_blur' });
  const otherTeacher = await createTeacher(s, admin);
  const count = async (uid, table) => (await s.as(uid, `select count(*)::int as n from public.${table} where attempt_id = $1`, [attempt.attempt_id]))[0].n;
  assert.ok((await count(student, 'practice_events')) > 0);
  assert.equal(await count(student, 'attempt_item_voids'), 1);
  assert.ok((await count(course.teacherId, 'practice_events')) > 0);
  assert.equal(await count(course.teacherId, 'attempt_item_voids'), 1);
  assert.equal(await count(classmate, 'practice_events'), 0);
  assert.equal(await count(otherTeacher, 'practice_events'), 0);
  assert.equal((await s.as(student, 'select count(*)::int as n from public.student_watch_list'))[0].n, 0, 'students never see the watch list');
  await assert.rejects(s.as(student, `insert into public.practice_events (attempt_id, assignment_id, class_id, student_id, kind)
    values ($1, $2, $3, $4, 'left')`, [attempt.attempt_id, course.assignmentId, course.classId, student]), /permission denied/);
});

test('fluent: mastered plus 3 repeats no more than 10% slower; slower repeats do not reset', async () => {
  const course = await buildCourse(s, admin, { questionsPerObjective: 10 });
  const student = await enrollStudent(s, course.code);
  const attempt = await startAttempt(s, student, course.assignmentId);
  for (let i = 0; i < 10; i += 1) await timedAnswer(student, attempt.attempt_id, 20);
  const fluency = async () => (await s.as(student, 'select is_mastered, qualifying_repeats, is_fluent from public.student_objective_fluency'))[0];
  assert.deepEqual(await fluency(), { is_mastered: true, qualifying_repeats: 0, is_fluent: false });

  await timedAnswer(student, attempt.attempt_id, 18); // faster: qualifies
  await timedAnswer(student, attempt.attempt_id, 30); // 50% slower: doesn't qualify, doesn't reset
  assert.deepEqual(await fluency(), { is_mastered: true, qualifying_repeats: 1, is_fluent: false });
  await timedAnswer(student, attempt.attempt_id, 21.5); // 7.5% slower than 20 s: steady, qualifies
  await timedAnswer(student, attempt.attempt_id, 15);
  assert.deepEqual(await fluency(), { is_mastered: true, qualifying_repeats: 3, is_fluent: true });
  await timedAnswer(student, attempt.attempt_id, 10, false); // a wrong answer never qualifies
  assert.equal((await fluency()).qualifying_repeats, 3);
});

test('watch list: departures, copy attempts and page modifications; dismiss clears until the next event', async () => {
  const course = await buildCourse(s, admin, { questionsPerObjective: 10, fullScreen: true });
  const student = await enrollStudent(s, course.code);
  const attempt = await startAttempt(s, student, course.assignmentId);
  const card = await dealCard(s, student, attempt.attempt_id);
  await event(student, attempt.attempt_id, 'left', card.item_id, { reason: 'tab_hidden' });
  await event(student, attempt.attempt_id, 'copy_blocked', null, { action: 'copy' });
  await event(student, attempt.attempt_id, 'page_modified', null, { tags: ['grammarly-extension'] });
  const watch = async () => s.as(course.teacherId,
    'select voided_cards, copy_attempts, page_modifications from public.student_watch_list where student_id = $1 and assignment_id = $2',
    [student, course.assignmentId]);
  assert.deepEqual(await watch(), [{ voided_cards: 1, copy_attempts: 1, page_modifications: 1 }]);

  const otherTeacher = await createTeacher(s, admin);
  await assert.rejects(s.as(otherTeacher, 'select public.dismiss_watch($1, $2)', [student, course.assignmentId]), /not found or not permitted/);
  await s.as(course.teacherId, 'select public.dismiss_watch($1, $2)', [student, course.assignmentId]);
  assert.deepEqual(await watch(), []);
  await event(student, attempt.attempt_id, 'copy_blocked', null, { action: 'context_menu' });
  assert.deepEqual(await watch(), [{ voided_cards: 0, copy_attempts: 1, page_modifications: 0 }]);
});

test('consistently fast: 20+ answers over 2+ assignments at a third of classmates\' time; dismissible', async () => {
  const teacher = await createTeacher(s, admin);
  const { classId, code } = await createClass(s, teacher, 'Speed');
  const { objectiveId } = await createObjective(s, teacher, 10, 'Speed objective');
  const assignments = [];
  for (const title of ['Speed 1', 'Speed 2']) {
    const reviewId = await createPublishedReview(s, teacher, [objectiveId], title);
    assignments.push(await createAssignment(s, teacher, { reviewId, classId, mode: 'formative' }));
  }
  const classmates = [];
  for (let i = 0; i < 5; i += 1) classmates.push(await enrollStudent(s, code));
  const fast = await enrollStudent(s, code);
  const answerAll = async (student, assignmentId, seconds) => {
    const attempt = await startAttempt(s, student, assignmentId);
    for (let i = 0; i < 10; i += 1) await timedAnswer(student, attempt.attempt_id, seconds);
  };
  const flags = async () => s.as(teacher, 'select student_id, answers, assignments, median_ratio from public.student_speed_flags');

  for (const c of classmates) await answerAll(c, assignments[0], 30);
  await answerAll(fast, assignments[0], 5);
  assert.deepEqual(await flags(), [], 'one assignment is not enough');
  for (const c of classmates) await answerAll(c, assignments[1], 30);
  await answerAll(fast, assignments[1], 5);
  const [flag] = await flags();
  assert.equal(flag.student_id, fast);
  assert.equal(flag.answers, 20);
  assert.equal(flag.assignments, 2);
  assert.ok(Number(flag.median_ratio) < 0.2);
  assert.equal((await s.as(fast, 'select count(*)::int as n from public.student_speed_flags'))[0].n, 0, 'students never see speed flags');

  await s.as(teacher, 'select public.dismiss_watch($1, null)', [fast]);
  assert.deepEqual(await flags(), [], 'dismissed until 20 more such answers');
});
