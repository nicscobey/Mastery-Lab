// Leaving a quiz or test locks the student out until a teacher lets them back
// in (docs/assessments-design.md, decision 3). Every student and teacher call
// runs as the real signed-in role; the owner only moves times back.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createTeacher, createUser, enrollStudent } from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('leaving-a-test');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const rejects = (promise, code) => assert.rejects(promise, (e) => e.code === code, `expected ${code}`);
const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const call = async (uid, sql, params = []) => (await one(uid, `select public.${sql} as r`, params)).r;
const page = () => crypto.randomUUID();

async function setup({ periods = ['P1'] } = {}) {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', periods);
  const p1 = c.periods[0];
  const a = await enrollStudent(s, p1.code, 'a');
  const b = await enrollStudent(s, p1.code, 'b');
  const testId = await call(t, "create_test($1, null, 'Unit 3 quiz', 'quiz')", [c.courseId]);
  for (const prompt of ['Q1', 'Q2']) await call(t, "create_test_question($1, null, $2, array['Right', 'Wrong'], 1, null, 1)", [testId, prompt]);
  await call(t, 'publish_test($1)', [testId]);
  const aaId = await call(t, "assign_test($1, $2, now() - interval '1 hour', now() + interval '1 day', true, '{}', 'on_submit', false)", [testId, p1.id]);
  return { t, c, p1, a, b, testId, aaId };
}
/** Starts as a page would; gives back the attempt, the page's id and the paper. */
async function start(uid, aaId) {
  const p = page();
  const st = await call(uid, 'start_assessment_attempt($1, null, $2)', [aaId, p]);
  return { id: st.attempt_id, page: p, paper: st.paper, state: st };
}
const open = (uid, id, p) => call(uid, 'open_assessment_attempt($1, $2)', [id, p]);
const event = (uid, id, kind, detail = {}) => call(uid, 'record_assessment_event($1, $2, now(), $3::jsonb)', [id, kind, JSON.stringify(detail)]);
const left = (uid, id, reason, more = {}) => event(uid, id, 'left', { reason, ...more });
const letIn = (uid, ...ids) => call(uid, 'let_students_back_in($1::uuid[])', [ids]);
const choice = async (q) => (await s.owner('select correct_choice_id as id from public.question_answer_keys where question_id = $1', [q]))[0].id;
const save = async (uid, id, q) => call(uid, 'save_assessment_answer($1, $2, $3, false)', [id, q, await choice(q)]);
const attempt = async (id) => (await s.owner('select * from public.assessment_attempts where id = $1', [id]))[0];
const kinds = async (id) => (await s.owner('select kind from public.assessment_events where attempt_id = $1 order by id', [id])).map((e) => e.kind);
const live = async (t, testId, student) => {
  const all = await call(t, 'get_assessment_live($1)', [testId]);
  return { ...all, me: all.students.find((x) => x.student_id === student) };
};
const waiting = async (t) => (await call(t, 'students_waiting_to_get_in()')).students;
/** Moves what the attempt remembers `seconds` into the past, as if that long had gone by. */
async function later(id, seconds) {
  await s.begin();
  try {
    await s.query('alter table public.assessment_events disable trigger assessment_events_append_only');
    await s.query('update public.assessment_events set occurred_at = occurred_at - make_interval(secs => $2::double precision) where attempt_id = $1', [id, seconds]);
    await s.query('alter table public.assessment_events enable trigger assessment_events_append_only');
    await s.query(`update public.assessment_attempts set locked_at = locked_at - make_interval(secs => $2::double precision),
                     locked_from = locked_from - make_interval(secs => $2::double precision), back_at = back_at - make_interval(secs => $2::double precision),
                     slip_at = slip_at - make_interval(secs => $2::double precision),
                     page_asked_at = page_asked_at - make_interval(secs => $2::double precision) where id = $1`, [id, seconds]);
    await s.commit();
  } catch (error) {
    await s.rollback().catch(() => {});
    throw error;
  }
}
async function setDeadline(id, seconds) {
  await s.begin();
  try {
    await s.query('alter table public.assessment_attempts disable trigger assessment_attempts_update');
    await s.query('update public.assessment_attempts set deadline_at = now() + make_interval(secs => $2::double precision) where id = $1', [id, seconds]);
    await s.query('alter table public.assessment_attempts enable trigger assessment_attempts_update');
    await s.commit();
  } catch (error) {
    await s.rollback().catch(() => {});
    throw error;
  }
}

test('leaving locks at once: no questions, no answers, until the teacher lets them in; the clock never stops', async () => {
  const x = await setup();
  const st = await start(x.a, x.aaId);
  assert.equal(st.state.lock_on_leave, true);
  assert.equal(st.paper.length, 2);
  await save(x.a, st.id, st.paper[0].question_id);
  const deadline = (await attempt(st.id)).deadline_at;

  await left(x.a, st.id, 'tab_hidden');
  let at = await attempt(st.id);
  assert.equal(at.locked_reason, 'tab_hidden');
  assert.equal(at.back_at, null);
  // An answer already on its way still saves; one sent later doesn't, by any way in.
  assert.equal((await save(x.a, st.id, st.paper[0].question_id)).saved, true);
  await later(st.id, 11);
  const refused = await save(x.a, st.id, st.paper[1].question_id);
  assert.equal(refused.saved, false);
  assert.ok(refused.locked_at);
  await rejects(s.owner('insert into public.assessment_answers (attempt_id, student_id, question_id, choice_id, flagged, saved_at) values ($1, $2, $3, $4, false, now())',
    [st.id, x.a, st.paper[1].question_id, await choice(st.paper[1].question_id)]), '23514');

  // The questions stay away, however they're asked for.
  for (const p of [st.page, page()]) {
    const state = await open(x.a, st.id, p);
    assert.equal(state.paper, null);
    assert.ok(state.locked_at);
    assert.deepEqual([state.questions, state.answered], [2, 1]);
  }
  assert.equal((await call(x.a, 'start_assessment_attempt($1)', [x.aaId])).paper, null);
  assert.equal(await call(x.a, 'assessment_reached($1, 2)', [st.id]), 1);
  assert.equal((await call(x.a, 'submit_assessment_attempt($1)', [st.id])).status, 'in_progress', 'locked out, they can\'t submit');
  assert.ok((await call(x.a, 'assessment_heartbeat($1)', [st.id])).locked_at);

  at = await attempt(st.id);
  assert.notEqual(at.back_at, null);
  assert.deepEqual(at.deadline_at, deadline, 'the clock keeps running');
  assert.deepEqual(await letIn(x.t, st.id), [st.id]);
  at = await attempt(st.id);
  assert.equal(at.locked_at, null);
  assert.deepEqual(at.deadline_at, deadline);
  const again = await open(x.a, st.id, st.page);
  assert.equal(again.paper.length, 2);
  assert.equal(again.paper.filter((q) => q.choice_id).length, 1, 'their answers are still there');
  assert.equal((await save(x.a, st.id, st.paper[1].question_id)).saved, true);
  // Once is once: leaving again locks again.
  await left(x.a, st.id, 'tab_hidden');
  assert.ok((await attempt(st.id)).locked_at);
});

test('one 5-second return an attempt, for a pop-up or full screen closing; the second time locks', async () => {
  const x = await setup();
  const st = await start(x.a, x.aaId);
  await left(x.a, st.id, 'fullscreen_exit');
  await left(x.a, st.id, 'window_blur'); // the same departure
  assert.equal((await attempt(st.id)).locked_at, null);
  await event(x.a, st.id, 'returned');
  let at = await attempt(st.id);
  assert.deepEqual([at.locked_at, at.slip_at, at.slip_used], [null, null, true]);
  assert.equal((await live(x.t, x.testId, x.a)).me.departures, 0, 'back in time: not counted');
  assert.deepEqual(await kinds(st.id), ['started', 'left', 'returned']);
  await left(x.a, st.id, 'window_blur');
  at = await attempt(st.id);
  assert.equal(at.locked_reason, 'window_blur');
  await event(x.a, st.id, 'returned');
  const l = (await live(x.t, x.testId, x.a)).me;
  assert.equal(l.departures, 1, 'locked, so it counts however soon they were back');
  assert.ok(l.back_at);
});

test('the 5 seconds run out: the page says so, or nothing comes at all, or it was more than a slip', async () => {
  const x = await setup();
  const said = await start(x.a, x.aaId);
  await left(x.a, said.id, 'fullscreen_exit');
  await event(x.a, said.id, 'not_back');
  assert.equal((await attempt(said.id)).locked_reason, 'fullscreen_exit');
  await event(x.a, said.id, 'returned');
  assert.equal((await live(x.t, x.testId, x.a)).me.departures, 1);

  const silent = await start(x.b, x.aaId);
  await left(x.b, silent.id, 'window_blur');
  await later(silent.id, 9);
  assert.equal((await save(x.b, silent.id, silent.paper[0].question_id)).saved, true, 'just locked: one on its way');
  assert.equal((await attempt(silent.id)).locked_reason, 'window_blur');
  await event(x.b, silent.id, 'returned');
  assert.ok((await attempt(silent.id)).locked_at, 'too late to come back');

  const y = await setup();
  const more = await start(y.a, y.aaId);
  await left(y.a, more.id, 'window_blur');
  await left(y.a, more.id, 'tab_hidden');
  assert.equal((await attempt(more.id)).locked_reason, 'tab_hidden');
  assert.deepEqual(await kinds(more.id), ['started', 'left', 'locked'], 'one departure');
  // The live view settles one nobody reported.
  const quiet = await start(y.b, y.aaId);
  await left(y.b, quiet.id, 'window_blur');
  await later(quiet.id, 9);
  assert.ok((await live(y.t, y.testId, y.b)).me.locked_at);
});

test('opened again locks, on any device; a reload within 5 seconds doesn\'t, in either order', async () => {
  const x = await setup();
  const st = await start(x.a, x.aaId);
  // The page that has it asks again (its answer was lost): nothing happens.
  assert.equal((await open(x.a, st.id, st.page)).paper.length, 2);
  await left(x.a, st.id, 'page_left');
  assert.ok((await attempt(st.id)).locked_at);
  const second = page();
  assert.equal((await open(x.a, st.id, second)).paper.length, 2, 'a reload');
  assert.equal((await live(x.t, x.testId, x.a)).me.departures, 0);
  // Closed, and opened 6 seconds later.
  await left(x.a, st.id, 'page_left');
  await later(st.id, 6);
  assert.equal((await open(x.a, st.id, page())).paper, null);
  assert.equal((await attempt(st.id)).locked_reason, 'page_left');

  // Another device, with this page still open.
  const other = await start(x.b, x.aaId);
  const phone = page();
  assert.equal((await open(x.b, other.id, phone)).paper, null);
  let at = await attempt(other.id);
  assert.equal(at.locked_reason, 'opened_again');
  assert.ok(at.back_at);
  assert.equal((await open(x.b, other.id, other.page)).paper, null, 'and the first page has lost it too');
  await letIn(x.t, other.id);
  assert.equal((await open(x.b, other.id, other.page)).paper.length, 2, 'whichever they go on with');
  assert.equal((await open(x.b, other.id, phone)).paper, null, 'only one of them');

  // The new page opened before the old one's closing arrived.
  const y = await setup();
  const r = await start(y.a, y.aaId);
  const fresh = page();
  assert.equal((await open(y.a, r.id, fresh)).paper, null);
  await left(y.a, r.id, 'page_left');
  at = await attempt(r.id);
  assert.equal(at.locked_at, null);
  assert.equal((await open(y.a, r.id, fresh)).paper.length, 2);
  assert.equal((await live(y.t, y.testId, y.a)).me.departures, 0);
});

test('closed and opened again within 5 seconds: 3 times an attempt, in either order, then it locks', async () => {
  const x = await setup();
  const st = await start(x.a, x.aaId);
  for (let n = 1; n <= 3; n++) {
    await left(x.a, st.id, 'page_left');
    assert.equal((await open(x.a, st.id, page())).paper.length, 2, `time ${n}`);
  }
  await left(x.a, st.id, 'page_left');
  const last = page();
  assert.equal((await open(x.a, st.id, last)).paper, null);
  assert.equal((await live(x.t, x.testId, x.a)).me.departures, 1);
  // Let back in, there are no more of them.
  await letIn(x.t, st.id);
  assert.equal((await open(x.a, st.id, last)).paper.length, 2);
  await left(x.a, st.id, 'page_left');
  assert.equal((await open(x.a, st.id, page())).paper, null);

  const b = await start(x.b, x.aaId);
  for (let n = 1; n <= 4; n++) {
    const next = page();
    await open(x.b, b.id, next);
    await left(x.b, b.id, 'page_left');
    assert.equal((await open(x.b, b.id, next)).paper?.length ?? 0, n < 4 ? 2 : 0, `the new page first, time ${n}`);
  }
  // Where leaving doesn't lock, there's no limit.
  const y = await setup();
  await s.owner('update public.assessments set lock_on_leave = false where id = $1', [y.testId]);
  const free = await start(y.a, y.aaId);
  for (let n = 1; n <= 5; n++) {
    await left(y.a, free.id, 'page_left');
    assert.equal((await open(y.a, free.id, page())).paper.length, 2);
  }
});

test('a page that loads slowly counts from when it was asked for: only that page, and not for long', async () => {
  const x = await setup();
  const asked = (id) => call(x.a, 'assessment_page_asked($1)', [id]);
  const slowly = (id, askedId) => call(x.a, 'open_assessment_attempt($1, $2, $3)', [id, page(), askedId]);
  const st = await start(x.a, x.aaId);
  await left(x.a, st.id, 'page_left');
  await later(st.id, 1);
  let mine = await asked(st.id);
  assert.equal(await asked(st.id), null, 'only the first');
  await later(st.id, 9);
  assert.equal((await slowly(st.id, mine)).paper.length, 2, '10 seconds after it closed, asked for after 1');
  assert.deepEqual((await kinds(st.id)).slice(-2), ['left', 'reloaded']);
  assert.equal((await live(x.t, x.testId, x.a)).me.departures, 0);
  // Asked for just before the closing arrived.
  mine = await asked(st.id);
  await left(x.a, st.id, 'page_left');
  await later(st.id, 8);
  assert.equal((await slowly(st.id, mine)).paper.length, 2);

  const locks = async (ways) => {
    const y = await setup();
    const at = await start(y.a, y.aaId);
    const ask = () => call(y.a, 'assessment_page_asked($1)', [at.id]);
    await left(y.a, at.id, 'page_left');
    const id = await ways(at.id, ask);
    const state = await call(y.a, 'open_assessment_attempt($1, $2, $3)', [at.id, page(), id ?? null]);
    assert.equal(state.paper, null);
  };
  await locks(async (id, ask) => { await later(id, 6); return ask(); }); // asked for too late
  await locks(async (id, ask) => { const mine = await ask(); await later(id, 16); return mine; }); // took too long
  await locks(async (id, ask) => { const mine = await ask(); for (let n = 0; n < 5; n++) { await later(id, 4); await ask(); } return mine; }); // asked over and over
  await locks(async (id, ask) => { await ask(); await later(id, 8); return ask(); }); // stopped, then loaded again: another page
  await locks(async (id, ask) => { await ask(); await later(id, 8); return page(); }); // made up
  await locks(async (id) => { await later(id, 6); }); // never asked
  // It doesn't say it was asked for (something else was in front meanwhile).
  await left(x.a, st.id, 'page_left');
  await asked(st.id);
  await later(st.id, 8);
  assert.equal((await slowly(st.id, null)).paper, null);
  // Only their own.
  const other = await start(x.b, x.aaId);
  await asked(other.id);
  assert.equal((await attempt(other.id)).page_asked_at, null);
});

test('an answer held up by the connection is saved if it was given before they left; one given after isn\'t', async () => {
  const x = await setup();
  const st = await start(x.a, x.aaId);
  const [one, two] = st.paper.map((q) => q.question_id);
  await s.begin();
  await s.query('alter table public.assessment_attempts disable trigger assessment_attempts_update');
  await s.query("update public.assessment_attempts set started_at = now() - interval '5 minutes' where id = $1", [st.id]);
  await s.query('alter table public.assessment_attempts enable trigger assessment_attempts_update');
  await s.commit();
  const saveAt = async (q, secondsAgo) => call(x.a, 'save_assessment_answer($1, $2, $3, false, now() - make_interval(secs => $4::double precision))', [st.id, q, await choice(q), secondsAgo]);
  await left(x.a, st.id, 'tab_hidden');
  await later(st.id, 60);
  assert.equal((await saveAt(one, 30)).saved, false);
  assert.equal((await call(x.a, 'assessment_heartbeat($1)', [st.id])).answered, 0);
  assert.equal((await saveAt(one, 61)).saved, true);
  assert.equal((await call(x.a, 'assessment_heartbeat($1)', [st.id])).answered, 1);
  const [{ detail }] = await s.owner("select detail from public.assessment_events where attempt_id = $1 and kind = 'answered'", [st.id]);
  assert.equal(detail.held_up, true);
  // It fills an empty question; it never replaces what's saved, whatever time it says.
  const other = (await s.owner('select id from public.question_choices where question_id = $1 and id <> $2', [one, await choice(one)]))[0].id;
  const changed = await call(x.a, 'save_assessment_answer($1, $2, $3, false, now() - interval \'70 seconds\')', [st.id, one, other]);
  assert.equal(changed.saved, false);
  assert.equal((await s.owner('select choice_id from public.assessment_answers where attempt_id = $1 and question_id = $2', [st.id, one]))[0].choice_id, await choice(one));
  // Nor from before it began.
  assert.equal((await saveAt(two, 86400)).saved, false);
  // It opened nothing for the next one.
  await rejects(s.owner('insert into public.assessment_answers (attempt_id, student_id, question_id, choice_id, flagged, saved_at) values ($1, $2, $3, $4, false, now())',
    [st.id, x.a, two, await choice(two)]), '23514');
});

test('a file\'s window and Esc on our own panel are logged, and don\'t lock or count', async () => {
  const x = await setup();
  const st = await start(x.a, x.aaId);
  await event(x.a, st.id, 'file_opened');
  await event(x.a, st.id, 'file_closed', { seconds: 4 });
  await event(x.a, st.id, 'panel_esc');
  assert.deepEqual((await kinds(st.id)).slice(-3), ['file_opened', 'file_closed', 'panel_esc']);
  const at = await attempt(st.id);
  assert.deepEqual([at.locked_at, at.slip_used], [null, false]);
  const seen = await live(x.t, x.testId, x.a);
  assert.equal(seen.me.departures, 0);
  assert.ok(seen.events.some((e) => e.kind === 'panel_esc') && seen.events.some((e) => e.kind === 'file_opened'));
});

test('a reload can\'t undo any other lock', async () => {
  const x = await setup();
  const st = await start(x.a, x.aaId);
  await left(x.a, st.id, 'tab_hidden');
  await left(x.a, st.id, 'page_left');
  assert.equal((await open(x.a, st.id, page())).paper, null);
  const b = await start(x.b, x.aaId);
  await left(x.b, b.id, 'window_blur');
  await left(x.b, b.id, 'page_left');
  assert.equal((await open(x.b, b.id, page())).paper, null, 'closed during the 5 seconds');
  // Nor the 500 an attempt's log keeps.
  const y = await setup();
  const full = await start(y.a, y.aaId);
  await s.owner(`insert into public.assessment_events (attempt_id, assignment_id, student_id, kind)
                 select $1, $2, $3, 'copy_blocked' from generate_series(1, 500)`, [full.id, y.aaId, y.a]);
  await left(y.a, full.id, 'tab_hidden');
  assert.ok((await attempt(full.id)).locked_at, 'a full log still locks');
  // Anything the page can't name locks, and it can't say it's excused.
  const odd = await start(y.b, y.aaId);
  await event(y.b, odd.id, 'left', { slip: true, excused: true });
  assert.equal((await attempt(odd.id)).locked_reason, 'unknown');
  await event(y.b, odd.id, 'returned');
  assert.equal((await live(y.t, y.testId, y.b)).me.departures, 1);
});

test('the Mac app: its own word replaces the page\'s, once, and doesn\'t use up the one return', async () => {
  const x = await setup();
  const st = await start(x.a, x.aaId);
  await left(x.a, st.id, 'window_blur');
  await left(x.a, st.id, 'other_app', { app_id: 'one' });
  let at = await attempt(st.id);
  assert.deepEqual([at.locked_reason, at.slip_used], ['other_app', false]);
  await event(x.a, st.id, 'returned');
  assert.equal((await live(x.t, x.testId, x.a)).me.departures, 1);
  await letIn(x.t, st.id);
  await open(x.a, st.id, st.page);
  await left(x.a, st.id, 'other_app', { app_id: 'one' }); // reported again
  assert.equal((await attempt(st.id)).locked_at, null);
  await left(x.a, st.id, 'mac_slept', { app_id: 'two' });
  at = await attempt(st.id);
  assert.equal(at.locked_reason, 'mac_slept');
  // One more it reports while they're back and waiting doesn't send them away again.
  await event(x.a, st.id, 'returned');
  await left(x.a, st.id, 'user_switched', { app_id: 'three' });
  assert.ok((await attempt(st.id)).back_at);
});

test('away again while waiting, by the app\'s word: nobody can let them in until they\'re back; still one departure', async () => {
  const x = await setup();
  const st = await start(x.a, x.aaId);
  const back = async () => (await call(x.a, 'assessment_heartbeat($1)', [st.id])).back_at;
  await left(x.a, st.id, 'tab_hidden');
  assert.equal(await back(), null);
  await event(x.a, st.id, 'returned');
  assert.ok(await back());
  // Something it saw earlier: they're still here.
  await left(x.a, st.id, 'mac_slept', { app_id: 'before' });
  assert.ok(await back());
  // Now: the page's own word and the app's, one after the other.
  await left(x.a, st.id, 'window_blur');
  await left(x.a, st.id, 'other_app', { app_id: 'now', away: true });
  assert.equal(await back(), null);
  assert.deepEqual(await letIn(x.t, st.id), []);
  await event(x.a, st.id, 'returned');
  assert.ok(await back());
  // The app's alone.
  await left(x.a, st.id, 'user_switched', { app_id: 'later', away: true });
  assert.equal(await back(), null);
  assert.equal((await kinds(st.id)).filter((k) => k === 'left' || k === 'locked').length, 1);
});

test('letting back in: only someone who\'s back, one or several, by anyone who helps with the class and nobody else', async () => {
  const x = await setup({ periods: ['P1', 'P2'] });
  const a = await start(x.a, x.aaId);
  const b = await start(x.b, x.aaId);
  await left(x.a, a.id, 'tab_hidden');
  await left(x.b, b.id, 'tab_hidden');
  await event(x.a, a.id, 'returned');
  assert.deepEqual(await letIn(x.t, a.id, b.id), [a.id], 'the other is still away');
  assert.deepEqual(await letIn(x.t, a.id), [], 'again: nothing');
  assert.equal((await kinds(a.id)).filter((k) => k === 'let_in').length, 1);

  await event(x.b, b.id, 'returned');
  const stranger = await createTeacher(s, admin);
  for (const who of [stranger, x.b, x.a, await createUser(s, 'nobody')]) await rejects(letIn(who, b.id), '42501');
  await rejects(s.asAnon ? s.asAnon('select public.let_students_back_in($1::uuid[])', [[b.id]]) : letIn(stranger, b.id), '42501');
  await rejects(letIn(x.t), '22023');
  assert.ok((await attempt(b.id)).locked_at);
  assert.deepEqual(await waiting(stranger), []);

  // A helper of this period; then one of the other period only.
  const helper = await createTeacher(s, admin);
  const elsewhere = await createTeacher(s, admin);
  const add = (who, periods) => call(x.t, "add_class_teacher($1, $2, 'helper', $3::uuid[], null, true)", [x.c.courseId, who, periods]);
  await add(helper, [x.p1.id]);
  await add(elsewhere, [x.c.periods[1].id]);
  assert.deepEqual(await waiting(elsewhere), []);
  await rejects(letIn(elsewhere, b.id), '42501');
  assert.deepEqual((await waiting(helper)).map((w) => [w.attempt_id, w.title, w.reason]), [[b.id, 'Unit 3 quiz', 'tab_hidden']]);
  assert.deepEqual(await letIn(helper, b.id), [b.id]);
  const [ev] = await s.owner("select detail from public.assessment_events where attempt_id = $1 and kind = 'let_in'", [b.id]);
  assert.deepEqual([ev.detail.teacher_id, ev.detail.staff_id], [x.t, helper]);
  assert.deepEqual(await waiting(x.t), []);
});

test('time runs out while they wait: what they saved goes in, by the timer; more time is theirs too', async () => {
  const x = await setup();
  const st = await start(x.a, x.aaId);
  await save(x.a, st.id, st.paper[0].question_id);
  await left(x.a, st.id, 'tab_hidden');
  await event(x.a, st.id, 'returned');
  const before = (await attempt(st.id)).deadline_at;
  await call(x.t, 'add_student_time($1, 5)', [st.id]);
  assert.equal((await attempt(st.id)).deadline_at - before, 300_000);
  await setDeadline(st.id, -1);
  assert.deepEqual(await waiting(x.t), [], 'nothing left to let them into');
  assert.equal((await call(x.a, 'submit_assessment_attempt($1)', [st.id])).status, 'submitted_by_timer');
  const at = await attempt(st.id);
  assert.deepEqual([at.locked_at, at.back_at, at.locked_reason], [null, null, null]);
  assert.equal((await s.owner('select score_percent::float as p from public.assessment_attempt_scores where attempt_id = $1', [st.id]))[0].p, 50);

  // Away with the page closed: the timer does it. And the teacher can submit for them.
  const b = await start(x.b, x.aaId);
  await left(x.b, b.id, 'page_left');
  await setDeadline(b.id, -30);
  await s.owner('select private.close_expired_assessment_attempts()');
  assert.equal((await attempt(b.id)).status, 'submitted_by_timer');
  const y = await setup();
  const c = await start(y.a, y.aaId);
  await left(y.a, c.id, 'tab_hidden');
  assert.equal((await call(y.t, 'submit_for_student($1)', [c.id])).status, 'submitted_by_teacher');
});

test('the teacher\'s pause is separate, and nothing about it lets anyone in', async () => {
  const x = await setup();
  const st = await start(x.a, x.aaId);
  await call(x.t, 'pause_student($1)', [st.id]);
  await left(x.a, st.id, 'tab_hidden'); // the questions are covered
  assert.equal((await attempt(st.id)).locked_at, null);
  await left(x.a, st.id, 'page_left');
  await later(st.id, 20);
  assert.equal((await open(x.a, st.id, page())).paper, null);
  await call(x.t, 'unpause_student($1)', [st.id]);
  const at = await attempt(st.id);
  assert.ok(at.locked_at && at.back_at && !at.paused_at);
  await letIn(x.t, st.id);
});

test('the switch: on for every quiz and test, off means as before, and never a practice retake', async () => {
  const x = await setup();
  const [row] = await s.as(x.t, 'select lock_on_leave from public.assessments where id = $1', [x.testId]);
  assert.equal(row.lock_on_leave, true);
  const st = await start(x.a, x.aaId);
  await call(x.t, "save_assessment_settings($1, '{\"lock_on_leave\": false}'::jsonb)", [x.testId]);
  await left(x.a, st.id, 'tab_hidden');
  assert.equal((await attempt(st.id)).locked_at, null);
  assert.equal((await live(x.t, x.testId, x.a)).me.departures, 1, 'still reported');
  assert.equal((await open(x.a, st.id, page())).paper.length, 2);
  await rejects(call(x.t, "save_assessment_settings($1, '{\"lock_on_leave\": \"no\"}'::jsonb)", [x.testId]), '22023');
  // Turned off while someone waits: they still need letting in.
  await call(x.t, "save_assessment_settings($1, '{\"lock_on_leave\": true}'::jsonb)", [x.testId]);
  await left(x.a, st.id, 'page_left');
  await call(x.t, "save_assessment_settings($1, '{\"lock_on_leave\": false}'::jsonb)", [x.testId]);
  await later(st.id, 10);
  assert.equal((await open(x.a, st.id, page())).paper, null);
  assert.deepEqual(await letIn(x.t, st.id), [st.id]);

  // A copy keeps it; the class's default is for new ones.
  const copy = await call(x.t, 'duplicate_assessment($1)', [x.testId]);
  assert.equal((await s.as(x.t, 'select lock_on_leave as l from public.assessments where id = $1', [copy]))[0].l, false);
  await call(x.t, "save_course_defaults($1, 'assessment', '{\"lock_on_leave\": false}'::jsonb)", [x.c.courseId]);
  const fresh = await call(x.t, "create_test($1, null, 'Next', 'quiz')", [x.c.courseId]);
  assert.equal((await s.as(x.t, 'select lock_on_leave as l from public.assessments where id = $1', [fresh]))[0].l, false);

  const y = await setup();
  const p = await start(y.a, y.aaId);
  await s.owner('update public.assessment_attempts set practice = true where id = $1', [p.id]);
  await left(y.a, p.id, 'tab_hidden');
  assert.equal((await attempt(p.id)).locked_at, null);
  assert.equal((await open(y.a, p.id, p.page)).lock_on_leave, false);
});

test('pictures and passages are put away with the questions', async () => {
  const x = await setup();
  const st = await start(x.a, x.aaId);
  const q = st.paper[0].question_id;
  const sees = async () => (await s.owner(`select set_config('request.jwt.claims', $2, true) is not null as x, private.can_see_question_picture($1, 'question') as picture, private.can_read_question_passage($1) as passage`,
    [q, JSON.stringify({ sub: x.a, role: 'authenticated' })]))[0];
  let r = await sees();
  assert.deepEqual([r.picture, r.passage], [true, true]);
  await left(x.a, st.id, 'tab_hidden');
  r = await sees();
  assert.deepEqual([r.picture, r.passage], [false, false]);
});

test('the Test student locks like anyone, and is never one of those waiting', async () => {
  const x = await setup();
  const opened = await call(x.t, 'open_test_student($1)', [x.p1.id]);
  const kid = opened.student_id ?? (await s.owner('select student_id from public.test_students where class_id = $1', [x.p1.id]))[0].student_id;
  const st = await start(kid, x.aaId);
  await left(kid, st.id, 'tab_hidden');
  await event(kid, st.id, 'returned');
  assert.deepEqual(await waiting(x.t), []);
  assert.deepEqual(await letIn(x.t, st.id), [st.id]);
});

test('the live channels hear it at once, and a student can\'t write any of it themselves', async () => {
  const x = await setup();
  const st = await start(x.a, x.aaId);
  await left(x.a, st.id, 'tab_hidden');
  await event(x.a, st.id, 'returned');
  await letIn(x.t, st.id);
  const sent = async (topic) => (await s.owner('select payload from realtime.messages where topic = $1 order by inserted_at, id', [topic])).map((m) => m.payload);
  const mine = (await sent(`attempt:${st.id}`)).map((m) => Boolean(m.locked_at));
  assert.deepEqual(mine, [true, false]);
  const teacher = await sent(`assessment:${x.aaId}`);
  assert.deepEqual(teacher.filter((m) => m.kind === 'lock').map((m) => [Boolean(m.locked_at), Boolean(m.back_at)]), [[true, false], [true, true], [false, false]]);
  assert.equal(teacher.filter((m) => m.kind === 'left').length, 1);
  assert.equal(teacher.find((m) => m.kind === 'left').may_be_excused, false);

  await left(x.a, st.id, 'tab_hidden');
  for (const sql of ['update public.assessment_attempts set locked_at = null, locked_from = null, locked_reason = null where id = $1',
    'update public.assessment_attempts set may_open = true where id = $1']) {
    await s.as(x.a, sql, [st.id]).catch((e) => assert.equal(e.code, '42501'));
  }
  assert.ok((await attempt(st.id)).locked_at);
  for (const kind of ['locked', 'let_in']) await rejects(event(x.a, st.id, kind), '22023');
  await rejects(open(x.b, st.id, page()), '42501');
  await rejects(event(x.b, st.id, 'returned'), '42501');
});
