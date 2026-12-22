// Unit videos, V2 (docs/unit-videos-design.md): questions on the timeline,
// tries, scores and the gradebook. Everything a student does runs as that
// student; what limits them (keys, reaching a question, tries) must fail
// closed.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createObjective, createTeacher, enrollStudent } from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('video-questions');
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

test('questions: added at a time, with choices, the right answer, points, skill and rewatch; checks are plain', async () => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Physics');
  const { objectiveId } = await createObjective(s, t, 0, 'Velocity', c.courseId);
  const videoId = await addVideo(t, c.courseId);
  const q = await addQ(t, videoId, 95, choiceQ('Q', { points: 2.5, objective_id: objectiveId, rewatch_from: 30, graded: true }));
  const [row] = await s.as(t, 'select at_seconds, kind, graded, points::float as points, objective_id, rewatch_from from public.video_questions where id = $1', [q]);
  assert.deepEqual(row, { at_seconds: 95, kind: 'choice', graded: true, points: 2.5, objective_id: objectiveId, rewatch_from: 30 });
  const [key] = await s.as(t, 'select c.body from public.video_question_keys k join public.video_question_choices c on c.id = k.correct_choice_id where k.question_id = $1', [q]);
  assert.equal(key.body, 'Right');
  // A reflection is never graded.
  const r = await addQ(t, videoId, 100, { prompt: 'Explain', graded: true }, 'reflection');
  assert.equal((await one(t, 'select graded from public.video_questions where id = $1', [r])).graded, false);

  await rejects(addQ(t, videoId, 400, choiceQ('Past the end')), '22023', /inside the part/);
  await rejects(addQ(t, videoId, 10, { prompt: 'No choices' }), '22023', /choices/);
  await rejects(addQ(t, videoId, 10, choiceQ('Bad key', { correct_index: 4 })), '22023');
  await rejects(addQ(t, videoId, 10, choiceQ('One choice', { choices: ['Only'] })), '22023', /2 to 20/);
  // K1: up to 20 choices; 21 is too many.
  await rejects(addQ(t, videoId, 10, choiceQ('Too many', { choices: Array.from({ length: 21 }, (_, i) => `C${i + 1}`) })), '22023', /2 to 20/);
  await rejects(addQ(t, videoId, 10, choiceQ('Blank', { choices: ['A', ' '] })), '22023');
  await rejects(addQ(t, videoId, 10, choiceQ('Zero', { points: 0 })), '22023');
  await rejects(addQ(t, videoId, 10, choiceQ('Late rewatch', { rewatch_from: 20 })), '22023', /rewatch/);
  await rejects(addQ(t, videoId, 10, choiceQ('')), '22023');
  await rejects(addQ(t, videoId, 10, choiceQ('Q', { colour: 'red' })), '22023');
  // A skill from another teacher, or not in this class, is refused.
  const other = await createTeacher(s, admin);
  const oc = await createCourse(s, other, 'Other');
  const { objectiveId: theirs } = await createObjective(s, other, 0, 'Theirs', oc.courseId);
  await rejects(addQ(t, videoId, 10, choiceQ('Q', { objective_id: theirs })), '22023', /skill/);
  // Other teachers and students are denied.
  await rejects(addQ(other, videoId, 10, choiceQ('Q')), '42501');
  const p = await createCourse(s, t, 'Chem');
  const student = await enrollStudent(s, p.periods[0].code);
  await rejects(addQ(student, videoId, 10, choiceQ('Q')), '42501');
  // Google Drive videos can't have questions.
  const drive = await addVideo(t, c.courseId, { link: DRIVE });
  await rejects(addQ(t, drive, 10, choiceQ('Q')), '22023', /Drive/);
});

test('questions: edit, move and remove; once answered, answer and points wait to be applied but wording and time do not', async () => {
  const { t, student, va, p1, q1, q2, videoId } = await setup();
  await s.as(t, `select public.update_video_question($1, '{"prompt":"Which graph is flat?","points":3,"correct_index":2}'::jsonb)`, [q2]);
  const [r] = await s.as(t, 'select prompt, points::float as points from public.video_questions where id = $1', [q2]);
  assert.deepEqual(r, { prompt: 'Which graph is flat?', points: 3 });
  await s.as(t, `select public.update_video_question($1, '{"correct_index":1}'::jsonb)`, [q2]);
  await s.as(t, 'select public.move_video_question($1, 130)', [q2]);
  await rejects(s.as(t, 'select public.move_video_question($1, 9999)', [q2]), '22023');

  await watchTo(student, va, p1.id, 70);
  const [right] = await choicesOf(t, q1);
  await answer(student, va, q1, { choice: right.id });

  // Since V3 a new right answer, points or graded wait as "not applied yet"
  // (Apply and Undo: video-results.test.mjs); the question itself is unchanged.
  await s.as(t, `select public.update_video_question($1, '{"correct_index":2}'::jsonb)`, [q1]);
  await s.as(t, `select public.update_video_question($1, '{"points":5}'::jsonb)`, [q1]);
  await s.as(t, `select public.update_video_question($1, '{"graded":false}'::jsonb)`, [q1]);
  const [waiting] = await s.as(t, 'select pending is not null as waiting, points::float as points, graded from public.video_questions where id = $1', [q1]);
  assert.deepEqual(waiting, { waiting: true, points: 1, graded: true });
  await s.as(t, 'select public.undo_video_changes($1)', [videoId]);
  await rejects(s.as(t, `select public.update_video_question($1, '{"choices":["A","B"]}'::jsonb)`, [q1]), '23514');
  await rejects(s.as(t, 'select public.remove_video_question($1)', [q1]), '23514', /removed/);
  // Fine: wording (choices reworded in place), feedback, time, the same points.
  await s.as(t, `select public.update_video_question($1, '{"prompt":"Reworded","choices":["Right!","Wrong a","Wrong b"],"correct_index":1,"points":1,"feedback":"Slope"}'::jsonb)`, [q1]);
  assert.deepEqual((await choicesOf(t, q1)).map((c) => c.body), ['Right!', 'Wrong a', 'Wrong b']);
  assert.equal((await choicesOf(t, q1))[0].id, right.id);
  await s.as(t, 'select public.move_video_question($1, 55)', [q1]);
  // Removing an unanswered one is fine.
  await s.as(t, 'select public.remove_video_question($1)', [q2]);
  assert.equal((await s.as(t, 'select 1 from public.video_questions where video_id = $1', [videoId])).length, 2);

  const other = await createTeacher(s, admin);
  await rejects(s.as(other, `select public.update_video_question($1, '{"prompt":"x"}'::jsonb)`, [q1]), '42501');
  await rejects(s.as(other, 'select public.move_video_question($1, 10)', [q1]), '42501');
  await rejects(s.as(student, 'select public.remove_video_question($1)', [q1]), '42501');
});

test('question bank: pick a copy from the bank; save one to the bank under a skill', async () => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Physics');
  const { objectiveId, questionIds } = await createObjective(s, t, 1, 'Velocity', c.courseId);
  const videoId = await addVideo(t, c.courseId);
  const q = (await one(t, 'select public.add_video_question_from_bank($1, $2, 30) as id', [videoId, questionIds[0]])).id;
  const [row] = await s.as(t, 'select prompt, objective_id, feedback, bank_question_id from public.video_questions where id = $1', [q]);
  assert.deepEqual(row, { prompt: 'Velocity question 1', objective_id: objectiveId, feedback: 'Explanation', bank_question_id: questionIds[0] });
  const [key] = await s.as(t, 'select c.body from public.video_question_keys k join public.video_question_choices c on c.id = k.correct_choice_id where k.question_id = $1', [q]);
  assert.equal(key.body, 'Right');

  const own = await addQ(t, videoId, 40, choiceQ('Written here'));
  await rejects(s.as(t, 'select public.save_video_question_to_bank($1, null)', [own]), '22023', /skill/);
  const bankId = (await one(t, 'select public.save_video_question_to_bank($1, $2) as id', [own, objectiveId])).id;
  const [bank] = await s.as(t, 'select prompt, status::text, objective_id from public.questions where id = $1', [bankId]);
  assert.deepEqual(bank, { prompt: 'Written here', status: 'active', objective_id: objectiveId });
  const reflection = await addQ(t, videoId, 50, { prompt: 'Why?' }, 'reflection');
  await rejects(s.as(t, 'select public.save_video_question_to_bank($1, $2)', [reflection, objectiveId]), '22023');

  const other = await createTeacher(s, admin);
  await rejects(s.as(other, 'select public.add_video_question_from_bank($1, $2, 30)', [videoId, questionIds[0]]), '42501');
  const otherCourse = await createCourse(s, other, 'Theirs');
  const otherVideo = await addVideo(other, otherCourse.courseId);
  await rejects(s.as(other, 'select public.add_video_question_from_bank($1, $2, 30)', [otherVideo, questionIds[0]]), '42501');
});

test('settings and course defaults: tries, later-try credit, show answer; new videos start from the class defaults', async () => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Physics');
  const defaults = (await one(t, 'select public.course_defaults_of($1) as r', [c.courseId])).r.video;
  assert.deepEqual(defaults, {
    category_id: null, tries_per_question: 2, later_try_credit: 'full', show_answer_after: true,
    rewatch_with_answers: true, skip_mode: 'watched', max_speed: 2, captions_on: true,
  });
  await s.as(t, `select public.save_course_defaults($1, 'video', '{"tries_per_question":null,"later_try_credit":"half","max_speed":1.5}'::jsonb)`, [c.courseId]);
  await rejects(s.as(t, `select public.save_course_defaults($1, 'video', '{"tries_per_question":4}'::jsonb)`, [c.courseId]), '22023');
  await rejects(s.as(t, `select public.save_course_defaults($1, 'video', '{"later_try_credit":"most"}'::jsonb)`, [c.courseId]), '22023');
  await rejects(s.as(t, `select public.save_course_defaults($1, 'video', '{"lab_grading":"score"}'::jsonb)`, [c.courseId]), '22023');
  const videoId = await addVideo(t, c.courseId);
  const [v] = await s.as(t, 'select tries_per_question, later_try_credit, max_speed::float as speed, show_answer_after from public.videos where id = $1', [videoId]);
  assert.deepEqual(v, { tries_per_question: null, later_try_credit: 'half', speed: 1.5, show_answer_after: true });

  // A category default lands on new videos.
  const [{ r: cats }] = await s.as(t, `select public.save_gradebook_categories($1, false, '[{"id":null,"name":"Homework","weight":100}]'::jsonb, '{}'::jsonb) as r`, [c.courseId]);
  const homework = (await s.as(t, "select id from public.gradebook_categories where course_id = $1 and name = 'Homework'", [c.courseId]))[0].id;
  assert.ok(cats);
  await s.as(t, `select public.save_course_defaults($1, 'video', jsonb_build_object('category_id', $2::text))`, [c.courseId, homework]);
  const second = await addVideo(t, c.courseId);
  assert.equal((await one(t, 'select category_id from public.activities where video_id = $1', [second])).category_id, homework);

  await s.as(t, `select public.save_video_settings($1, '{"tries_per_question":3,"later_try_credit":"none","show_answer_after":false,"rewatch_with_answers":false}'::jsonb)`, [videoId]);
  await rejects(s.as(t, `select public.save_video_settings($1, '{"tries_per_question":0}'::jsonb)`, [videoId]), '22023');
  await rejects(s.as(t, `select public.save_video_settings($1, '{"show_answer_after":"yes"}'::jsonb)`, [videoId]), '22023');
});

test('settings: a trim that leaves a question outside is refused; once answered, a credit change waits and fewer tries are refused', async () => {
  const { t, student, va, p1, q1, videoId } = await setup();
  await rejects(s.as(t, `select public.save_video_settings($1, '{"start_seconds":90}'::jsonb)`, [videoId]), '23514', /outside/);
  await s.as(t, `select public.save_video_settings($1, '{"later_try_credit":"half"}'::jsonb)`, [videoId]);
  await watchTo(student, va, p1.id, 70);
  const [, wrong] = await choicesOf(t, q1);
  await answer(student, va, q1, { choice: wrong.id });
  await answer(student, va, q1, { choice: wrong.id });
  await s.as(t, `select public.save_video_settings($1, '{"later_try_credit":"full"}'::jsonb)`, [videoId]);
  const [v] = await s.as(t, 'select later_try_credit, pending_settings from public.videos where id = $1', [videoId]);
  assert.deepEqual(v, { later_try_credit: 'half', pending_settings: { later_try_credit: 'full' } });
  await rejects(s.as(t, `select public.save_video_settings($1, '{"tries_per_question":1}'::jsonb)`, [videoId]), '23514');
  // More tries is fine; setting the credit back clears what was waiting.
  await s.as(t, `select public.save_video_settings($1, '{"tries_per_question":3,"later_try_credit":"half"}'::jsonb)`, [videoId]);
  const [back] = await s.as(t, 'select pending_settings from public.videos where id = $1', [videoId]);
  assert.equal(back.pending_settings, null);
});

// ---------------------------------------------------------------------------
// Students

test('student: the answer key never reaches them; questions only through my_video_questions', async () => {
  const { student, va, other } = await setup();
  assert.equal((await s.as(student, 'select * from public.video_question_keys')).length, 0);
  assert.equal((await s.as(student, 'select * from public.video_questions')).length, 0);
  assert.equal((await s.as(student, 'select * from public.video_question_choices')).length, 0);
  const mine = await myQuestions(student, va);
  assert.equal(mine.questions.length, 3);
  assert.deepEqual(mine.questions.map((q) => [q.at, q.kind, q.rightChoiceId, q.feedback, q.done]), [
    [60, 'choice', null, null, false],
    [120, 'choice', null, null, false],
    [150, 'reflection', null, null, false],
  ]);
  assert.equal(JSON.stringify(mine).includes('correct_choice_id'), false);
  assert.deepEqual(mine.questions[0].choices.map((c) => c.body), ['Right', 'Wrong A', 'Wrong B']);
  assert.equal(mine.questions[0].rewatchFrom, 0);
  assert.equal(mine.questions[1].rewatchFrom, 60);
  // Another period's student, and a teacher, are denied.
  await rejects(myQuestions(other, va), '42501');
});

test("student: can't answer before reaching the question; then a wrong try shows feedback, not the answer", async () => {
  const { t, student, va, p1, q1, q2 } = await setup();
  const [right, wrong] = await choicesOf(t, q1);
  // No progress at all: refused (fails closed).
  await rejects(answer(student, va, q1, { choice: right.id }), '23514', /watch up to/);
  await watchTo(student, va, p1.id, 58);
  // Within 3 s: fine. Not yet at 2:00: refused.
  await rejects(answer(student, va, q2, { choice: (await choicesOf(t, q2))[0].id }), '23514');
  const first = await answer(student, va, q1, { choice: wrong.id });
  assert.equal(first.correct, false);
  assert.equal(first.done, false);
  assert.equal(first.rightChoiceId, null);
  assert.equal(first.feedback, 'Look at the slope.');
  // A choice from another question, or text for a choice question: refused.
  await rejects(answer(student, va, q1, { choice: (await choicesOf(t, q2))[0].id }), '22023');
  await rejects(answer(student, va, q1, { text: 'B' }), '22023');
  // Second (last) try wrong: done, and the right answer is shown (setting on).
  const second = await answer(student, va, q1, { choice: wrong.id });
  assert.equal(second.done, true);
  assert.equal(second.rightChoiceId, right.id);
  // Out of tries: refused.
  await rejects(answer(student, va, q1, { choice: right.id }), '23514', /already answered/);
});

test('student: show the right answer off keeps it hidden until finished (rewatch with answers)', async () => {
  const { t, student, va, p1, q1, q2, q3, videoId } = await setup();
  await s.as(t, `select public.save_video_settings($1, '{"show_answer_after":false}'::jsonb)`, [videoId]);
  await watchTo(student, va, p1.id, 155);
  const [, wrong] = await choicesOf(t, q1);
  await answer(student, va, q1, { choice: wrong.id });
  const out = await answer(student, va, q1, { choice: wrong.id });
  assert.equal(out.done, true);
  assert.equal(out.rightChoiceId, null);
  await answer(student, va, q2, { choice: (await choicesOf(t, q2))[0].id });
  const done = await answer(student, va, q3, { text: 'The slope is the speed.' });
  assert.equal(done.finished, true);
  const after = await myQuestions(student, va);
  assert.equal(after.finished, true);
  assert.equal(after.questions[0].rightChoiceId, (await choicesOf(t, q1))[0].id);
  assert.deepEqual(after.questions[2].tries.map((x) => x.text), ['The slope is the speed.']);
  // Finished: no more answers.
  await rejects(answer(student, va, q3, { text: 'Again' }), '23514');
});

test('scores: full, half or no points for a later right answer; reflections and ungraded questions earn nothing', async () => {
  for (const [credit, expected] of [['full', 3], ['half', 2], ['none', 1]]) {
    const { t, student, va, p1, q1, q2, q3, videoId } = await setup();
    await s.as(t, `select public.save_video_settings($1, jsonb_build_object('later_try_credit', $2::text))`, [videoId, credit]);
    await watchTo(student, va, p1.id, 155);
    const [r1] = await choicesOf(t, q1);
    const [r2, w2] = await choicesOf(t, q2);
    await answer(student, va, q1, { choice: r1.id });
    await answer(student, va, q2, { choice: w2.id });
    await answer(student, va, q2, { choice: r2.id });
    await answer(student, va, q3, { text: 'Thoughts' });
    const mine = await myQuestions(student, va);
    assert.equal(Number(mine.earned), expected, credit);
    assert.equal(Number(mine.possible), 3);
    const [row] = await s.as(student, 'select points_earned, points_possible, questions_done, questions_total, finished_at, graded from public.my_video_assignments');
    assert.equal(Number(row.points_earned), expected);
    assert.equal(row.questions_done, 3);
    assert.ok(row.finished_at);
    assert.equal(row.graded, true);
  }
});

test('extra tries for one student; unlimited tries; fewer extra tries than used is refused', async () => {
  const { t, student, va, p1, q1, videoId } = await setup();
  await watchTo(student, va, p1.id, 70);
  const [right, wrong] = await choicesOf(t, q1);
  await answer(student, va, q1, { choice: wrong.id });
  await answer(student, va, q1, { choice: wrong.id });
  await rejects(answer(student, va, q1, { choice: right.id }), '23514');
  await s.as(t, 'select public.set_video_student_extra_tries($1, $2, 1)', [va, student]);
  const third = await answer(student, va, q1, { choice: right.id });
  assert.equal(third.correct, true);
  assert.equal(third.done, true);
  await rejects(s.as(t, 'select public.set_video_student_extra_tries($1, $2, 0)', [va, student]), '23514');
  await rejects(s.as(t, 'select public.set_video_student_extra_tries($1, $2, 11)', [va, student]), '22023');
  await rejects(s.as(student, 'select public.set_video_student_extra_tries($1, $2, 5)', [va, student]), '42501');

  // Unlimited: never out of tries.
  await s.as(t, `select public.save_video_settings($1, '{"tries_per_question":null}'::jsonb)`, [videoId]);
  const mine = await myQuestions(student, va);
  assert.equal(mine.questions[0].triesAllowed, null);
});

test('closed, archived or removed: answers are refused (fails closed)', async () => {
  const { t, student, va, p1, q1, videoId } = await setup();
  await watchTo(student, va, p1.id, 70);
  const [right] = await choicesOf(t, q1);
  await s.as(t, 'select public.set_video_assignment_archived($1, true)', [va]);
  await rejects(answer(student, va, q1, { choice: right.id }), '42501');
  await rejects(myQuestions(student, va), '42501');
  await s.as(t, 'select public.set_video_assignment_archived($1, false)', [va]);
  await s.as(t, 'select public.set_video_archived($1, true)', [videoId]);
  await rejects(answer(student, va, q1, { choice: right.id }), '42501');
  await s.as(t, 'select public.set_video_archived($1, false)', [videoId]);
  await s.as(t, 'select public.remove_student($1, $2)', [p1.id, student]);
  await rejects(answer(student, va, q1, { choice: right.id }), '42501');
});

test('answers are append-only and never touch skill status', async () => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Physics', ['P1']);
  const { objectiveId } = await createObjective(s, t, 0, 'Velocity', c.courseId);
  const student = await enrollStudent(s, c.periods[0].code);
  const videoId = await addVideo(t, c.courseId);
  const q = await addQ(t, videoId, 30, choiceQ('Tagged', { objective_id: objectiveId }));
  const va = await assign(t, videoId, c.periods[0].id);
  await watchTo(student, va, c.periods[0].id, 40);
  await answer(student, va, q, { choice: (await choicesOf(t, q))[0].id });
  const [{ n }] = await s.owner('select count(*)::int as n from public.objective_mastery where student_id = $1', [student]);
  assert.equal(n, 0);
  await rejects(s.owner("update public.video_answers set correct = false where student_id = $1", [student]), '55000');
  await rejects(s.as(student, "insert into public.video_answers (assignment_id, class_id, student_id, question_id, try_number, text_answer) values ($1, $2, $3, $4, 9, 'x')", [va, c.periods[0].id, student, q]), '42501');
  await rejects(s.as(student, 'delete from public.video_answers'), '42501');
});

// ---------------------------------------------------------------------------
// Gradebook

test('gradebook: ungraded until a graded question; a score before due, Missing and late after it (no policy)', async () => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Physics', ['P1']);
  const [p1] = c.periods;
  const a = await enrollStudent(s, p1.code, 'a');
  const b = await enrollStudent(s, p1.code, 'b');
  const late = await enrollStudent(s, p1.code, 'late');
  const videoId = await addVideo(t, c.courseId);
  const va = await assign(t, videoId, p1.id);
  const r = await addQ(t, videoId, 20, { prompt: 'Why?' }, 'reflection');
  assert.ok(r);
  assert.deepEqual([...new Set((await cells(t, videoId)).map((x) => x.graded))], [false]);
  const q1 = await addQ(t, videoId, 60, choiceQ('Q1'));
  const q2 = await addQ(t, videoId, 120, choiceQ('Q2'));
  assert.deepEqual([...new Set((await cells(t, videoId)).map((x) => x.graded))], [true]);

  await watchTo(a, va, p1.id, 130);
  await answer(a, va, r, { text: 'Because' });
  await answer(a, va, q1, { choice: (await choicesOf(t, q1))[0].id });
  await answer(a, va, q2, { choice: (await choicesOf(t, q2))[0].id });
  await watchTo(late, va, p1.id, 130);
  await answer(late, va, q1, { choice: (await choicesOf(t, q1))[0].id });
  let byStudent = new Map((await cells(t, videoId)).map((x) => [x.student_id, x]));
  assert.equal(byStudent.get(a).status, 'handed_in');
  assert.equal(Number(byStudent.get(a).score_pct), 100);
  assert.equal(byStudent.get(a).grade_pct, null);
  assert.equal(byStudent.get(b).status, 'not_started');
  assert.equal(byStudent.get(late).status, 'in_progress');

  // The due time passes; then `late` finishes.
  await s.owner("update public.video_assignments set due_at = clock_timestamp() where id = $1", [va]);
  await answer(late, va, q2, { choice: (await choicesOf(t, q2))[0].id });
  byStudent = new Map((await cells(t, videoId)).map((x) => [x.student_id, x]));
  assert.deepEqual([byStudent.get(a).status, Number(byStudent.get(a).grade_pct)], ['graded', 100]);
  assert.deepEqual([byStudent.get(b).status, Number(byStudent.get(b).grade_pct)], ['missing', 0]);
  assert.deepEqual(
    [byStudent.get(late).status, Number(byStudent.get(late).grade_pct), Number(byStudent.get(late).late_pct)],
    ['graded', 50, 100],
  );

  // Other teachers and students see none of it.
  const other = await createTeacher(s, admin);
  assert.equal((await cells(other, videoId)).length, 0);
  assert.equal((await cells(a, videoId)).length, 0);
});

test('gradebook: a student with their own later due is not late; with a late policy and a waiver', async () => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Physics', ['P1']);
  const [p1] = c.periods;
  const a = await enrollStudent(s, p1.code, 'a');
  const b = await enrollStudent(s, p1.code, 'b');
  const m = await enrollStudent(s, p1.code, 'm');
  const videoId = await addVideo(t, c.courseId);
  const q1 = await addQ(t, videoId, 60, choiceQ('Q1'));
  const va = await assign(t, videoId, p1.id, 600);
  await s.as(t, "select public.set_video_student_due($1, $2, now() + interval '1 day')", [va, a]);
  await s.as(t, `select public.save_late_policy_draft($1, '{"missing_on":true,"missing_percent":50,"late_on":true,"late_percent":10,"late_interval":"day","lowest_percent":0}'::jsonb)`, [c.courseId]);
  await s.as(t, 'select public.apply_late_policy($1)', [c.courseId]);
  await s.owner("update public.video_assignments set opens_at = now() - interval '3 days', due_at = now() - interval '47 hours' where id = $1", [va]);
  // They joined the period before it opened (else they wouldn't be expected to do it).
  await s.owner('alter table public.class_enrollment_events disable trigger user');
  await s.owner("update public.class_enrollment_events set occurred_at = occurred_at - interval '4 days' where class_id = $1", [p1.id]);
  await s.owner('alter table public.class_enrollment_events enable trigger user');
  // Their own due is still later than the period's: set it again after the move.
  await s.owner("update public.video_student_settings set due_at = now() + interval '1 day' where assignment_id = $1 and student_id = $2", [va, a]);

  for (const st of [a, b]) {
    await watchTo(st, va, p1.id, 70);
    await answer(st, va, q1, { choice: (await choicesOf(t, q1))[0].id });
  }
  let byStudent = new Map((await cells(t, videoId)).map((x) => [x.student_id, x]));
  assert.equal(byStudent.get(a).status, 'handed_in');
  assert.equal(byStudent.get(a).past_due, false);
  // b: 47 hours late, 10% a day (a part day counts): 80.
  assert.deepEqual([byStudent.get(b).status, Number(byStudent.get(b).grade_pct), Number(byStudent.get(b).late_deduction)], ['late', 80, 20]);
  assert.deepEqual([byStudent.get(m).status, Number(byStudent.get(m).grade_pct)], ['missing', 50]);
  assert.equal(byStudent.get(b).policy_on, true);

  await s.as(t, "select public.set_late_waiver('video', $1, $2, true)", [va, b]);
  byStudent = new Map((await cells(t, videoId)).map((x) => [x.student_id, x]));
  assert.deepEqual([Number(byStudent.get(b).grade_pct), byStudent.get(b).late_waived], [100, true]);
  const other = await createTeacher(s, admin);
  await rejects(s.as(other, "select public.set_late_waiver('video', $1, $2, true)", [va, b]), '42501');
});

test('copy and remove: a duplicate copies questions and keys (not answers); remove is refused once answered', async () => {
  const { t, student, va, p1, q1, videoId } = await setup();
  const copy = (await one(t, 'select public.duplicate_video($1) as id', [videoId])).id;
  const qs = await s.as(t, `select q.at_seconds, q.kind, c.body as right_answer from public.video_questions q
      left join public.video_question_keys k on k.question_id = q.id
      left join public.video_question_choices c on c.id = k.correct_choice_id
     where q.video_id = $1 order by q.at_seconds`, [copy]);
  assert.deepEqual(qs.map((q) => [q.at_seconds, q.kind, q.right_answer]), [[60, 'choice', 'Right'], [120, 'choice', 'Right'], [150, 'reflection', null]]);
  await s.as(t, 'select public.remove_video($1)', [copy]);
  assert.equal((await s.as(t, 'select 1 from public.video_questions where video_id = $1', [copy])).length, 0);

  await watchTo(student, va, p1.id, 70);
  await answer(student, va, q1, { choice: (await choicesOf(t, q1))[0].id });
  await rejects(s.as(t, 'select public.remove_video($1)', [videoId]), '23514');
  // Replacing the link with a Drive link is refused while it has questions.
  await rejects(s.as(t, 'select public.replace_video_link($1, $2, $3, $4, null, null)', [videoId, DRIVE.source, DRIVE.url, DRIVE.provider]), '23514');
});
