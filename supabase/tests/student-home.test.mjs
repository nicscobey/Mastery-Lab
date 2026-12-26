// Student Home (docs/due-days-design.md §5): class colors, hiding past-due
// items, a test's skills, and the private calendar feed.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { Session } from './lib/db.mjs';
import {
  createAdmin,
  createAssignment,
  createCourse,
  createObjective,
  createPublishedReview,
  createTeacher,
  enrollStudent,
  practice,
} from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('student-home');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const rejects = (promise, code) => assert.rejects(promise, (e) => e.code === code, `expected ${code}`);
const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const CHOICES = ['Right', 'Wrong 1', 'Wrong 2', 'Wrong 3'];

// A class with two periods, a student in each, a practice due in a day in
// P1, a lab due in an hour in P1, and a published quiz on two skills in P1.
async function setup() {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1', 'P2']);
  const [p1, p2] = c.periods;
  const a = await enrollStudent(s, p1.code, 'a');
  const b = await enrollStudent(s, p2.code, 'b');
  const skill1 = await createObjective(s, t, 10, 'Moles', c.courseId);
  const skill2 = await createObjective(s, t, 10, 'Mass', c.courseId);
  const reviewId = await createPublishedReview(s, t, [skill1.objectiveId], 'Moles practice', c.courseId);
  const practiceId = await createAssignment(s, t, { reviewId, classId: p1.id });
  const { id: activityId } = await one(t, 'select public.add_lab_activity($1, null, $2) as id', [c.courseId, 'titration']);
  const { id: labId } = await one(
    t,
    "select public.create_lab_assignment($1, $2, now() - interval '1 hour', now() + interval '1 hour', true) as id",
    [activityId, p1.id],
  );
  const { id: testId } = await one(t, "select public.create_test($1, null, 'Moles quiz', 'quiz') as id", [c.courseId]);
  await s.as(t, 'select public.set_test_items($1, $2::jsonb)', [
    testId,
    JSON.stringify([
      { kind: 'question', question_id: skill1.questionIds[0] },
      { kind: 'random', objective_id: skill2.objectiveId, count: 2 },
    ]),
  ]);
  await s.as(t, 'select public.create_test_question($1, null, $2, $3, 1, null, 1)', [testId, 'Only here', CHOICES]);
  await s.as(t, 'select public.publish_test($1)', [testId]);
  const { id: aaId } = await one(
    t,
    "select public.assign_test($1, $2, now() + interval '2 days', now() + interval '2 days 1 hour', true, '{}', 'after_close', false) as id",
    [testId, p1.id],
  );
  return { t, c, p1, p2, a, b, skill1, skill2, practiceId, labId, testId, aaId };
}

// Moves a due time into the past (the app only ever moves graded ones later,
// through extend_deadline, so the checks are skipped for this transaction).
async function pastDue(table, id) {
  await s.begin();
  try {
    await s.query(`alter table public.${table} disable trigger user`);
    await s.query(`update public.${table} set opens_at = now() - interval '3 days', due_at = now() - interval '1 day'${table === 'assignments' ? ", original_due_at = now() - interval '1 day'" : ''} where id = $1`, [id]);
    await s.query(`alter table public.${table} enable trigger user`);
    await s.commit();
  } catch (error) {
    await s.rollback().catch(() => {});
    throw error;
  }
}

// "New results" -----------------------------------------------------------------

const newResults = async (uid) => (await s.as(uid, 'select assessment_assignment_id as id from public.my_new_results()')).map((r) => r.id);
const sitTest = async (uid, periodTestId) => {
  const { r } = await one(uid, 'select public.start_assessment_attempt($1) as r', [periodTestId]);
  await s.as(uid, 'select public.submit_assessment_attempt($1)', [r.attempt_id]);
};

test('new results: only released results from the last 3 days, only the student\'s own', async () => {
  const { t, a, b, testId, p2, c } = await setup();
  // Released by hand: nothing until the teacher releases.
  const { id: manual } = await one(
    t,
    "select public.assign_test($1, $2, now() - interval '1 hour', now() + interval '1 hour', true, '{}', 'manual', false) as id",
    [testId, p2.id],
  );
  await sitTest(b, manual);
  assert.deepEqual(await newResults(b), []);
  await s.as(t, 'select public.release_test_results($1)', [manual]);
  assert.deepEqual(await newResults(b), [manual]);
  // Not another student's, and nothing for the teacher.
  assert.deepEqual(await newResults(a), []);
  assert.deepEqual(await newResults(t), []);
  // Released 4 days ago: no longer new.
  await s.begin();
  try {
    for (const table of ['assessment_assignments', 'assessment_attempts']) await s.query(`alter table public.${table} disable trigger user`);
    await s.query("update public.assessment_assignments set results_released_at = now() - interval '4 days' where id = $1", [manual]);
    await s.query("update public.assessment_attempts set started_at = now() - interval '4 days 1 hour', submitted_at = now() - interval '4 days' where assignment_id = $1", [manual]);
    for (const table of ['assessment_assignments', 'assessment_attempts']) await s.query(`alter table public.${table} enable trigger user`);
    await s.commit();
  } catch (error) {
    await s.rollback().catch(() => {});
    throw error;
  }
  assert.deepEqual(await newResults(b), []);

  // On submit: new as soon as they hand it in; not before.
  const { id: testId2 } = await one(t, "select public.create_test($1, null, 'Mass quiz', 'quiz') as id", [c.courseId]);
  await s.as(t, 'select public.create_test_question($1, null, $2, $3, 1, null, 1)', [testId2, 'Q', CHOICES]);
  await s.as(t, 'select public.publish_test($1)', [testId2]);
  const { id: onSubmit } = await one(
    t,
    "select public.assign_test($1, $2, now() - interval '1 hour', now() + interval '1 hour', true, '{}', 'on_submit', false) as id",
    [testId2, p2.id],
  );
  assert.deepEqual(await newResults(b), []);
  await sitTest(b, onSubmit);
  assert.deepEqual(await newResults(b), [onSubmit]);
  // Leaving the period takes it off.
  await s.as(t, 'select public.remove_student($1, $2)', [p2.id, b]);
  assert.deepEqual(await newResults(b), []);
});

const hidden = (uid) => s.as(uid, 'select item_kind, item_id from public.student_hidden_items order by item_kind');
const hide = async (uid, kind, ids) => (await one(uid, 'select public.hide_past_due_items($1, $2::uuid[]) as n', [kind, ids])).n;

test('class colors: given in order per teacher, changed only by the class teacher', async () => {
  const t = await createTeacher(s, admin);
  const colors = [];
  for (let i = 0; i < 9; i += 1) {
    const c = await createCourse(s, t, `Class ${i}`);
    colors.push((await s.owner('select color from public.courses where id = $1', [c.courseId]))[0].color);
  }
  assert.deepEqual(colors, ['blue', 'teal', 'green', 'amber', 'purple', 'red', 'orange', 'pink', 'blue']);

  const { c, a } = await setup();
  const t2 = (await s.owner('select teacher_id from public.courses where id = $1', [c.courseId]))[0].teacher_id;
  await s.as(t2, 'select public.set_course_color($1, $2)', [c.courseId, 'pink']);
  assert.equal((await one(a, 'select color from public.courses where id = $1', [c.courseId])).color, 'pink');
  await rejects(s.as(t2, 'select public.set_course_color($1, $2)', [c.courseId, 'black']), '22023');
  await rejects(s.as(t, 'select public.set_course_color($1, $2)', [c.courseId, 'red']), '42501');
  await rejects(s.as(a, 'select public.set_course_color($1, $2)', [c.courseId, 'red']), '42501');
});

test('hiding: only the student\'s own past-due items; each sees only their own rows', async () => {
  const { a, b, practiceId, labId } = await setup();
  // Not past due yet: skipped.
  assert.equal(await hide(a, 'practice', [practiceId]), 0);
  await pastDue('assignments', practiceId);
  await pastDue('lab_assignments', labId);
  // Not in B's period: skipped.
  assert.equal(await hide(b, 'practice', [practiceId]), 0);
  assert.equal(await hide(a, 'practice', [practiceId, practiceId]), 1);
  assert.equal(await hide(a, 'lab', [labId]), 1);
  assert.equal(await hide(a, 'lab', [labId]), 1); // again: no change
  assert.deepEqual((await hidden(a)).map((r) => r.item_kind), ['lab', 'practice']);
  assert.deepEqual(await hidden(b), []);
  // No direct writes.
  await rejects(s.as(a, "insert into public.student_hidden_items (student_id, item_kind, item_id) values (auth.uid(), 'practice', $1)", [practiceId]), '42501');
  await rejects(s.as(a, 'delete from public.student_hidden_items'), '42501');

  await s.as(a, 'select public.show_hidden_item($1, $2)', ['lab', labId]);
  assert.deepEqual((await hidden(a)).map((r) => r.item_kind), ['practice']);
  await rejects(hide(a, 'test', [practiceId]), '22023');
  // Someone not in the period hides nothing.
  assert.equal(await hide(admin, 'practice', [practiceId]), 0);
  // Teachers never read it.
  const t = (await s.owner('select teacher_id from public.assignments where id = $1', [practiceId]))[0].teacher_id;
  assert.deepEqual(await s.as(t, 'select * from public.student_hidden_items'), []);
});

test('hiding: an item with an extension that is not past due for the student is skipped', async () => {
  const { t, a, practiceId } = await setup();
  await s.as(t, "select public.extend_student_deadline($1, $2, now() + interval '2 days', 'Away')", [practiceId, a]);
  await pastDue('assignments', practiceId);
  assert.equal(await hide(a, 'practice', [practiceId]), 0);
});

test("a test's skills: its questions' and random blocks' skills, never the hidden one, only the student's", async () => {
  const { a, b, aaId, skill1, skill2 } = await setup();
  const rows = await s.as(a, 'select objective_id, title from public.my_test_skills($1::uuid[])', [[aaId]]);
  assert.deepEqual(rows.map((r) => r.title).sort(), ['Mass', 'Moles']);
  assert.deepEqual(rows.map((r) => r.objective_id).sort(), [skill1.objectiveId, skill2.objectiveId].sort());
  assert.deepEqual(await s.as(b, 'select * from public.my_test_skills($1::uuid[])', [[aaId]]), []);
  const t = (await s.owner('select teacher_id from public.assessment_assignments where id = $1', [aaId]))[0].teacher_id;
  // The teacher isn't in the period: nothing.
  assert.deepEqual(await s.as(t, 'select * from public.my_test_skills($1::uuid[])', [[aaId]]), []);
});

// One transaction as anon (a calendar app fetching the link, signed out).
async function asAnon(sql, params = []) {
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
}
const feed = async (token) => (await asAnon('select public.calendar_feed($1) as f', [token]))[0].f;
const make = async (uid) => (await one(uid, 'select public.make_calendar_feed() as t')).t;

test('calendar feed: a 43-character token, only its hash stored, the student\'s own events', async () => {
  const { a, b, practiceId, labId, aaId } = await setup();
  const token = await make(a);
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  const [row] = await s.owner('select token_hash from public.calendar_feeds where student_id = $1', [a]);
  assert.deepEqual(row.token_hash, crypto.createHash('sha256').update(token).digest());
  assert.ok(!JSON.stringify(await s.owner('select * from public.calendar_feeds')).includes(token));

  const f = await feed(token);
  const kinds = f.events.map((e) => `${e.kind}:${e.id}`).sort();
  assert.deepEqual(kinds, [`lab:${labId}`, `practice:${practiceId}`, `quiz:${aaId}`].sort());
  const quiz = f.events.find((e) => e.kind === 'quiz');
  assert.equal(quiz.title, 'Moles quiz');
  assert.equal(quiz.period, 'P1');
  assert.ok(quiz.ends_at);
  // Only these keys: no time limit (it would show extra time if the
  // calendar is shared), scores, proficiency, notes or multipliers.
  assert.deepEqual(Object.keys(quiz).sort(), ['class', 'ends_at', 'id', 'kind', 'period', 'starts_at', 'title']);
  for (const e of f.events) {
    assert.deepEqual(Object.keys(e).filter((k) => /minute|limit|extra|score|pct|percent|proficien|multiplier|note|reason/.test(k)), []);
  }
  // B is in the other period: none of A's events.
  const tb = await make(b);
  assert.deepEqual((await feed(tb)).events, []);

  assert.deepEqual(await one(a, 'select (public.my_calendar_feed())->>\'on\' as on'), { on: 'true' });
  // Nobody reads the table directly.
  await rejects(s.as(a, 'select * from public.calendar_feeds'), '42501');
});

test('calendar feed: "Make a new link" and "Turn off" stop the old link; bad tokens get nothing', async () => {
  const { a } = await setup();
  const first = await make(a);
  const second = await make(a);
  assert.notEqual(first, second);
  assert.equal(await feed(first), null);
  assert.ok(await feed(second));
  await s.as(a, 'select public.turn_off_calendar_feed()');
  assert.equal(await feed(second), null);
  assert.equal((await one(a, "select (public.my_calendar_feed())->>'on' as on")).on, 'false');
  assert.equal(await feed('short'), null);
  assert.equal(await feed(null), null);
  assert.equal(await feed("'; select 1; --".padEnd(43, 'x')), null);
  const third = await make(a);
  assert.ok(await feed(third));
});

test('calendar feed: last read written at most every 5 minutes; leaving a period removes its events', async () => {
  const { a, p1, t, practiceId } = await setup();
  const token = await make(a);
  await feed(token);
  const at = async () => (await s.owner('select last_fetched_at as x from public.calendar_feeds where student_id = $1', [a]))[0].x;
  const first = await at();
  assert.ok(first);
  await feed(token);
  assert.deepEqual(await at(), first);
  await s.owner("update public.calendar_feeds set last_fetched_at = now() - interval '6 minutes' where student_id = $1", [a]);
  await feed(token);
  assert.ok((await at()) > new Date(Date.now() - 60_000));

  await s.as(t, 'select public.remove_student($1, $2)', [p1.id, a]);
  const f = await feed(token);
  assert.ok(!f.events.some((e) => e.id === practiceId));
  assert.deepEqual(f.events, []);
});

test('privileges: anon may call the feed and nothing new besides', async () => {
  const anonFns = await s.owner(
    `select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'execute') order by 1`,
  );
  // The school calendar's daily sync (school-calendar.test.mjs) adds three, each needing its key.
  // The hand-in phone page (hand-in-phone.test.mjs) adds three, each needing a live phone code.
  // The daily picture cleanup (picture-cleanup.test.mjs) adds three, two needing the key and
  // the bucket's rule for Storage's removal.
  assert.deepEqual(anonFns.map((r) => r.proname), [
    'add_hand_in_phone_page',
    'calendar_feed',
    'calendars_to_sync',
    // Before every request: is this sign-in still good (admin-people.test.mjs).
    'check_sign_in',
    'claim_unused_files',
    'file_cleanup_may_remove',
    'finish_file_cleanup',
    'hand_in_phone_info',
    // Observers (observers.test.mjs): joining and one-time sign-in links, each needing a live code
    // or link, and the office's phone and email.
    'join_as_observer',
    'keep_alive',
    'observer_invitation_info',
    'observer_sign_in_link_name',
    'record_school_calendar_sync_error_by_key',
    'redeem_hand_in_phone_code',
    'school_logo',
    'school_office_contact',
    'sync_school_calendar_by_key',
    'use_observer_sign_in_link',
  ]);
  await rejects(asAnon('select public.make_calendar_feed()'), '42501');
  void practice;
});
