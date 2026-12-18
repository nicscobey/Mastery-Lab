// Unit videos, V3 (docs/unit-videos-design.md): changes after students
// answer wait until applied, excuses, links that stopped working, and
// the grade sync. Everything a student does runs as that student; what
// limits them must fail closed.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createObjective, createTeacher, enrollStudent } from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('video-results');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const rejects = (promise, code, message) =>
  assert.rejects(promise, (e) => e.code === code && (!message || message.test(e.message)), `expected ${code}`);
const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];

const FILE = { source: 'file', url: 'https://videos.example.org/clip.mp4', provider: null };
const DRIVE = { source: 'drive', url: 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/preview', provider: '1AbCdEfGhIjKlMnOp' };

const addVideo = async (t, courseId, { link = FILE, duration = 300 } = {}) =>
  (await one(t, 'select public.new_video($1, null, null, $2, $3, $4, $5, null, $6, null, null) as id', [
    courseId, link.source, link.url, link.provider, 'Graphing motion video', duration,
  ])).id;
const assign = async (t, videoId, classId, dueSeconds = 3600) =>
  (await one(
    t,
    `select public.assign_video($1, $2, now() - interval '1 hour',
       case when $3::double precision is null then null else now() + make_interval(secs => $3::double precision) end) as id`,
    [videoId, classId, dueSeconds],
  )).id;
const addQ = async (t, videoId, at, fields, kind = 'choice') =>
  (await one(t, 'select public.add_video_question($1, $2, $3, $4::jsonb) as id', [videoId, kind, at, JSON.stringify(fields)])).id;
const choiceQ = (prompt, extra = {}) => ({ prompt, choices: ['Right', 'Wrong A', 'Wrong B'], correct_index: 1, ...extra });
const choicesOf = async (t, questionId) =>
  s.as(t, 'select id, body from public.video_question_choices where question_id = $1 order by position', [questionId]);
// The student watched from the start to `to` (started long enough ago for the speed cap).
async function watchTo(student, va, classId, to) {
  await s.owner(
    `insert into public.video_progress (assignment_id, class_id, student_id, started_at)
     values ($1, $2, $3, now() - interval '1 hour') on conflict do nothing`,
    [va, classId, student],
  );
  await one(student, 'select public.save_video_progress($1, $2, $3::jsonb) as r', [va, to, JSON.stringify([[0, to]])]);
}
const answer = async (student, va, q, { choice = null, text = null } = {}) =>
  (await one(student, 'select public.answer_video_question($1, $2, $3, $4) as r', [va, q, choice, text])).r;
const myQuestions = async (student, va) => (await one(student, 'select public.my_video_questions($1) as r', [va])).r;
const cells = (t, videoId) =>
  s.as(t, 'select * from public.video_gradebook_cells where video_id = $1 order by student_id', [videoId]);

// A class with P1 (a student) and P2 (another), a 5-minute video with two
// graded questions (at 1:00 and 2:00, 1 and 2 points) and a reflection at
// 2:30, assigned to P1, due in an hour.
async function setup({ dueSeconds = 3600 } = {}) {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Physics', ['P1', 'P2']);
  const [p1, p2] = c.periods;
  const student = await enrollStudent(s, p1.code, 'student');
  const other = await enrollStudent(s, p2.code, 'other');
  const videoId = await addVideo(t, c.courseId);
  const q1 = await addQ(t, videoId, 60, choiceQ('Which graph shows constant speed?', { feedback: 'Look at the slope.' }));
  const q2 = await addQ(t, videoId, 120, choiceQ('What is the slope?', { points: 2 }));
  const q3 = await addQ(t, videoId, 150, { prompt: 'What surprised you?' }, 'reflection');
  const va = await assign(t, videoId, p1.id, dueSeconds);
  return { t, c, p1, p2, student, other, videoId, q1, q2, q3, va };
}

// ---------------------------------------------------------------------------
// Teacher: questions

const pendingOf = async (t, videoId) => (await one(t, 'select public.video_pending_of($1) as r', [videoId])).r;
const scoreOf = async (student, va) => {
  const mine = await myQuestions(student, va);
  return [Number(mine.earned), Number(mine.possible)];
};

// ---------------------------------------------------------------------------
// Changes after students answer

test('a new right answer or points wait as "not applied yet"; Undo drops them, Apply changes the scores', async () => {
  const { t, student, va, p1, q1, q2, videoId } = await setup();
  await watchTo(student, va, p1.id, 130);
  const [r1] = await choicesOf(t, q1);
  const [, w2] = await choicesOf(t, q2);
  await answer(student, va, q1, { choice: r1.id });
  await answer(student, va, q2, { choice: w2.id });
  assert.deepEqual(await scoreOf(student, va), [1, 3]);
  assert.deepEqual(await pendingOf(t, videoId), { waiting: 0, students: 0 });

  // The teacher makes "Wrong A" right on Q2 and Q1 worth 2: both wait.
  await s.as(t, `select public.update_video_question($1, '{"correct_index":2}'::jsonb)`, [q2]);
  await s.as(t, `select public.update_video_question($1, '{"points":2}'::jsonb)`, [q1]);
  const [row] = await s.as(t, 'select points, pending from public.video_questions where id = $1', [q1]);
  assert.deepEqual([Number(row.points), row.pending], [1, { points: 2 }]);
  assert.deepEqual(await pendingOf(t, videoId), { waiting: 2, students: 1 });
  // Nothing changed for the student, and the waiting key never reaches them.
  assert.deepEqual(await scoreOf(student, va), [1, 3]);
  const seen = JSON.stringify(await myQuestions(student, va));
  assert.doesNotMatch(seen, /pending|correct_index/);
  // A student can't use the teacher's preview to see the waiting answer.
  const [peek] = await s.as(student, `select set_config('mastery_lab.video_preview', $1, true), (select points_earned from public.my_video_assignments where video_assignment_id = $2) as earned`, [videoId, va]);
  assert.equal(Number(peek.earned), 1);

  // Setting Q1 back to 1 point stops it waiting.
  await s.as(t, `select public.update_video_question($1, '{"points":1}'::jsonb)`, [q1]);
  assert.deepEqual(await pendingOf(t, videoId), { waiting: 1, students: 1 });

  // Undo: nothing waits, nothing changed.
  await s.as(t, 'select public.undo_video_changes($1)', [videoId]);
  assert.deepEqual(await pendingOf(t, videoId), { waiting: 0, students: 0 });
  assert.deepEqual(await scoreOf(student, va), [1, 3]);

  // Again, and Apply: the student's wrong answer on Q2 is right now (try 1: full points).
  await s.as(t, `select public.update_video_question($1, '{"correct_index":2}'::jsonb)`, [q2]);
  assert.equal((await one(t, 'select public.apply_video_changes($1) as n', [videoId])).n, 1);
  assert.deepEqual(await scoreOf(student, va), [3, 3]);
  assert.deepEqual(await pendingOf(t, videoId), { waiting: 0, students: 0 });
  // The stored answers are untouched (append-only), the key changed.
  assert.equal((await s.owner('select count(*)::int as n from public.video_answers where question_id = $1', [q2]))[0].n, 1);
});

test('what a later try earns waits too; wording and time apply at once and never change a score', async () => {
  const { t, student, va, p1, q1, videoId } = await setup();
  await watchTo(student, va, p1.id, 70);
  const [r1, w1] = await choicesOf(t, q1);
  await answer(student, va, q1, { choice: w1.id });
  await answer(student, va, q1, { choice: r1.id });
  assert.deepEqual(await scoreOf(student, va), [1, 3]);
  await s.as(t, `select public.save_video_settings($1, '{"later_try_credit":"none"}'::jsonb)`, [videoId]);
  const [v] = await s.as(t, 'select later_try_credit, pending_settings from public.videos where id = $1', [videoId]);
  assert.deepEqual([v.later_try_credit, v.pending_settings], ['full', { later_try_credit: 'none' }]);
  assert.deepEqual(await pendingOf(t, videoId), { waiting: 1, students: 1 });

  await s.as(t, `select public.update_video_question($1, '{"prompt":"Which graph is constant speed?","choices":["Right!","Wrong A","Wrong B"]}'::jsonb)`, [q1]);
  await s.as(t, 'select public.move_video_question($1, 65)', [q1]);
  assert.deepEqual(await scoreOf(student, va), [1, 3]);
  // A different number of choices can't be done once answered.
  await rejects(s.as(t, `select public.update_video_question($1, '{"choices":["A","B"],"correct_index":1}'::jsonb)`, [q1]), '23514');
  await rejects(s.as(t, `select public.update_video_question($1, '{"correct_index":9}'::jsonb)`, [q1]), '22023');

  await s.as(t, 'select public.apply_video_changes($1)', [videoId]);
  assert.deepEqual(await scoreOf(student, va), [0, 3]);

  // Only the teacher: another teacher and the student are refused.
  const other = await createTeacher(s, admin);
  for (const who of [other, student]) {
    await rejects(s.as(who, 'select public.apply_video_changes($1)', [videoId]), '42501');
    await rejects(s.as(who, 'select public.undo_video_changes($1)', [videoId]), '42501');
    await rejects(s.as(who, 'select public.video_pending_of($1)', [videoId]), '42501');
  }
});

test('a question answered right stays answered when the right answer changes; out of tries, a now-right answer earns', async () => {
  const { t, student, other, va, p1, p2, q1, q2, videoId } = await setup();
  const va2 = await assign(t, videoId, p2.id);
  await watchTo(student, va, p1.id, 130);
  await watchTo(other, va2, p2.id, 130);
  const [r1, w1] = await choicesOf(t, q1);
  const [, w2a, w2b] = await choicesOf(t, q2);
  await answer(student, va, q1, { choice: r1.id });
  await answer(other, va2, q2, { choice: w2a.id });
  await answer(other, va2, q2, { choice: w2b.id });
  // The teacher fixes Q1's answer (to "Wrong A") and Q2's (to "Wrong B"), and applies.
  await s.as(t, `select public.update_video_question($1, '{"correct_index":2}'::jsonb)`, [q1]);
  await s.as(t, `select public.update_video_question($1, '{"correct_index":3}'::jsonb)`, [q2]);
  assert.deepEqual(await pendingOf(t, videoId), { waiting: 2, students: 2 });
  await s.as(t, 'select public.apply_video_changes($1)', [videoId]);

  const mine = await myQuestions(student, va);
  const q1Mine = mine.questions.find((q) => q.id === q1);
  assert.equal(q1Mine.done, true, 'still answered');
  assert.equal(Number(mine.earned), 0);
  await rejects(answer(student, va, q1, { choice: w1.id }), '23514');
  // Out of tries, their second try is right now: full points (later try earns full).
  assert.deepEqual(await scoreOf(other, va2), [2, 3]);
});

// ---------------------------------------------------------------------------
// Excuse

test('excuse one student: no grade and not Missing; only the teacher can, and the student sees it', async () => {
  const { t, student, va, videoId } = await setup();
  await s.owner('update public.video_assignments set due_at = clock_timestamp() where id = $1', [va]);
  let [cell] = await cells(t, videoId);
  assert.deepEqual([cell.status, Number(cell.grade_pct), cell.late_policy_status], ['missing', 0, 'missing']);
  await rejects(s.as(student, 'select public.set_video_student_excused($1, $2, true)', [va, student]), '42501');
  const other = await createTeacher(s, admin);
  await rejects(s.as(other, 'select public.set_video_student_excused($1, $2, true)', [va, student]), '42501');

  await s.as(t, 'select public.set_video_student_excused($1, $2, true)', [va, student]);
  [cell] = await cells(t, videoId);
  assert.deepEqual([cell.status, cell.grade_pct, cell.excused, cell.late_policy_status], ['excused', null, true, 'none']);
  const [sync] = await s.as(t, "select kind, score_pct, excused from public.grade_sync_states where kind = 'video' and student_id = $1", [student]);
  assert.deepEqual([sync.kind, sync.score_pct, sync.excused], ['video', null, true]);
  const [mine] = await s.as(student, 'select excused from public.my_video_assignments where video_assignment_id = $1', [va]);
  assert.equal(mine.excused, true);

  await s.as(t, 'select public.set_video_student_excused($1, $2, false)', [va, student]);
  [cell] = await cells(t, videoId);
  assert.equal(cell.status, 'missing');
});

test('"Excuse it" excuses everyone who hasn\'t finished; scores already earned stay; Undo', async () => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Physics', ['P1']);
  const [p1] = c.periods;
  const done = await enrollStudent(s, p1.code, 'done');
  const half = await enrollStudent(s, p1.code, 'half');
  const none = await enrollStudent(s, p1.code, 'none');
  const videoId = await addVideo(t, c.courseId);
  const q1 = await addQ(t, videoId, 60, choiceQ('Q1'));
  const q2 = await addQ(t, videoId, 120, choiceQ('Q2'));
  const va = await assign(t, videoId, p1.id);
  for (const st of [done, half]) await watchTo(st, va, p1.id, 130);
  await answer(done, va, q1, { choice: (await choicesOf(t, q1))[0].id });
  await answer(done, va, q2, { choice: (await choicesOf(t, q2))[1].id });
  await answer(done, va, q2, { choice: (await choicesOf(t, q2))[2].id });
  await answer(half, va, q1, { choice: (await choicesOf(t, q1))[0].id });

  await rejects(s.as(done, 'select public.set_video_excused($1, true)', [videoId]), '42501');
  await s.as(t, 'select public.set_video_excused($1, true)', [videoId]);
  let byStudent = new Map((await cells(t, videoId)).map((x) => [x.student_id, x]));
  assert.deepEqual([byStudent.get(done).status, Number(byStudent.get(done).score_pct), byStudent.get(done).excused], ['handed_in', 50, false]);
  assert.deepEqual([byStudent.get(half).status, byStudent.get(half).excused], ['excused', true]);
  assert.deepEqual([byStudent.get(none).status, byStudent.get(none).excused], ['excused', true]);

  await s.as(t, 'select public.set_video_excused($1, false)', [videoId]);
  byStudent = new Map((await cells(t, videoId)).map((x) => [x.student_id, x]));
  assert.deepEqual([byStudent.get(half).status, byStudent.get(none).status], ['in_progress', 'not_started']);
});

// ---------------------------------------------------------------------------
// A link that stopped working

test("a student's player reports a broken link once; a new link or \"It plays now\" clears it; fails closed", async () => {
  const { t, student, other, va, videoId } = await setup();
  const flag = async () => (await s.owner('select problem_at from public.videos where id = $1', [videoId]))[0].problem_at;
  // Not in the period it's assigned to, or a teacher: refused.
  await rejects(s.as(other, 'select public.report_video_problem($1)', [va]), '42501');
  await rejects(s.as(t, 'select public.report_video_problem($1)', [va]), '42501');
  assert.equal(await flag(), null);

  await s.as(student, 'select public.report_video_problem($1)', [va]);
  const first = await flag();
  assert.ok(first);
  await s.as(student, 'select public.report_video_problem($1)', [va]);
  assert.equal((await flag()).getTime(), first.getTime(), 'the first report stays');
  const [mine] = await s.as(student, 'select problem from public.my_video_assignments where video_assignment_id = $1', [va]);
  assert.equal(mine.problem, true);

  const intruder = await createTeacher(s, admin);
  await rejects(s.as(intruder, 'select public.clear_video_problem($1)', [videoId]), '42501');
  await s.as(t, 'select public.clear_video_problem($1)', [videoId]);
  assert.equal(await flag(), null);

  await s.as(student, 'select public.report_video_problem($1)', [va]);
  await s.as(t, "select public.replace_video_link($1, 'file', 'https://videos.example.org/new.mp4', null, null, 300)", [videoId]);
  assert.equal(await flag(), null);

  // Archived for them: refused.
  await s.as(t, 'select public.set_video_assignment_archived($1, true)', [va]);
  await rejects(s.as(student, 'select public.report_video_problem($1)', [va]), '42501');
});

// ---------------------------------------------------------------------------
// Grade sync

test('videos join the grade sync: late and missing as Canvas names them; ungraded videos stay out', async () => {
  const { t, student, va, p1, q1, c } = await setup();
  const late = await enrollStudent(s, p1.code, 'late');
  await s.owner('update public.video_assignments set due_at = clock_timestamp() where id = $1', [va]);
  await watchTo(late, va, p1.id, 70);
  await answer(late, va, q1, { choice: (await choicesOf(t, q1))[0].id });
  const rows = await s.as(t, "select student_id, late_policy_status, locked from public.grade_sync_states where kind = 'video' and course_id = $1", [c.courseId]);
  const by = new Map(rows.map((r) => [r.student_id, r]));
  assert.equal(by.get(student).late_policy_status, 'missing');
  assert.equal(by.get(late).late_policy_status, 'late');
  assert.equal(by.get(late).locked, false);
  assert.equal((await s.as(student, 'select * from public.grade_sync_states')).length, 0, 'teachers only');

  const ungraded = await addVideo(t, c.courseId);
  await assign(t, ungraded, p1.id);
  const all = await s.as(t, "select item_id from public.grade_sync_states where kind = 'video' and course_id = $1", [c.courseId]);
  assert.ok(all.every((r) => r.item_id === va));
});
