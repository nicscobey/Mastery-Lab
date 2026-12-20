// R1b: rich text in questions (docs/review/rich-text-everywhere.md).
// Question text, choices and explanations, and unit-video question text,
// choices and feedback, have a rich version beside the plain one. Only the
// owner sets it; the freeze rule covers it; students get it under the same
// rules as the plain text (explanations once answered, feedback after a wrong
// try); copies keep it; scores never read it.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import {
  answer, buildCourse, createAdmin, createCourse, createObjective, createTeacher, dealCard, enrollStudent, startAttempt,
} from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('rich-questions');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const rejects = (promise, code, message) =>
  assert.rejects(promise, (e) => e.code === code && (!message || message.test(e.message)), `expected ${code}`);
const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
// As a signed-out visitor (anon), in a transaction that's always rolled back.
async function anon(sql, params = []) {
  await s.begin();
  try {
    await s.query('set local role anon');
    return await s.query(sql, params);
  } finally {
    await s.rollback().catch(() => {});
  }
}
const setRich = (uid, q, prompt, explanation, choices) =>
  s.as(uid, 'select public.set_question_rich_text($1, $2, $3, $4::text[])', [q, prompt, explanation, choices]);
const rowOf = async (q) =>
  (await s.owner(
    `select q.prompt_html, k.explanation_html,
            (select array_agg(c.body_html order by c.position) from public.question_choices c where c.question_id = q.id) as choices
       from public.questions q join public.question_answer_keys k on k.question_id = q.id where q.id = $1`,
    [q],
  ))[0];

const PROMPT = '<p>What is <span data-math="2 \\times 18"></span> g?</p>';
const CHOICES = ['<p><strong>36</strong> g</p>', '<p>18 g</p>', '<p>H<sub>2</sub>O</p>', '<p>9 g</p>'];
const WHY = '<p>Two moles of H<sub>2</sub>O.</p>';

test('only the owner sets the rich text, on their own questions; choices must match', async () => {
  const t = await createTeacher(s, admin);
  const { questionIds } = await createObjective(s, t, 1, 'Moles');
  const [q] = questionIds;
  await setRich(t, q, PROMPT, WHY, CHOICES);
  assert.deepEqual(await rowOf(q), { prompt_html: PROMPT, explanation_html: WHY, choices: CHOICES });

  // Empty means "no rich version": the plain text shows as before.
  await setRich(t, q, '', '', ['', '', '', '']);
  assert.deepEqual(await rowOf(q), { prompt_html: null, explanation_html: null, choices: [null, null, null, null] });

  await rejects(setRich(t, q, PROMPT, WHY, CHOICES.slice(0, 3)), '22023', /choices changed/);
  const stranger = await createTeacher(s, admin);
  await rejects(setRich(stranger, q, '<p>mine now</p>', null, null), '42501');
  const { code } = await buildCourse(s, admin);
  const student = await enrollStudent(s, code);
  await rejects(setRich(student, q, '<p>x</p>', null, null), '42501');
  assert.equal((await rowOf(q)).prompt_html, null);
  // Signed out: no execute at all.
  await rejects(anon('select public.set_question_rich_text($1, null, null, null)', [q]), '42501');
});

test('students get the rich text with the card; the explanation only once answered; the score is the same', async () => {
  const c = await buildCourse(s, admin);
  for (const q of c.objectives[0].questionIds) await setRich(c.teacherId, q, PROMPT, WHY, CHOICES);
  const student = await enrollStudent(s, c.code);
  const attempt = await startAttempt(s, student, c.assignmentId);
  const card = await dealCard(s, student, attempt.attempt_id);
  assert.equal(card.prompt_html, PROMPT);
  assert.match(card.prompt, /^Objective 1 question \d+$/);
  assert.deepEqual(card.choices.map((ch) => ch.body_html).sort(), [...CHOICES].sort());
  assert.equal(card.explanation_html, undefined);
  assert.equal(card.explanation, undefined);

  // Students can't read the key table or another way round to the explanation.
  assert.deepEqual(await s.as(student, 'select explanation_html from public.question_answer_keys'), []);

  await answer(s, student, card.item_id, true);
  const [{ p }] = await s.as(student, 'select public.get_attempt($1) as p', [attempt.attempt_id]);
  const answered = p.items.find((i) => i.item_id === card.item_id);
  assert.equal(answered.explanation_html, WHY);
  assert.equal(answered.is_correct, true);
});

test('the freeze rule covers the rich text once a question has been dealt', async () => {
  const c = await buildCourse(s, admin);
  for (const id of c.objectives[0].questionIds) await setRich(c.teacherId, id, PROMPT, WHY, CHOICES);
  const student = await enrollStudent(s, c.code);
  const attempt = await startAttempt(s, student, c.assignmentId);
  const card = await dealCard(s, student, attempt.attempt_id);
  const [{ q }] = await s.owner('select question_id as q from public.attempt_items where id = $1', [card.item_id]);
  // The same text again changes nothing and is fine (a save with no change).
  await setRich(c.teacherId, q, PROMPT, WHY, CHOICES);
  await rejects(setRich(c.teacherId, q, '<p>Changed</p>', WHY, CHOICES), '55000');
  await rejects(setRich(c.teacherId, q, PROMPT, '<p>Changed</p>', CHOICES), '55000');
  await rejects(setRich(c.teacherId, q, PROMPT, WHY, ['<p>x</p>', ...CHOICES.slice(1)]), '55000');
  assert.deepEqual(await rowOf(q), { prompt_html: PROMPT, explanation_html: WHY, choices: CHOICES });
});

test('copies keep the rich text, unless the plain text was changed on the way', async () => {
  const t = await createTeacher(s, admin);
  const { courseId } = await createCourse(s, t, 'Chemistry', ['P1']);
  const { objectiveId, questionIds } = await createObjective(s, t, 1, 'Moles', courseId);
  const [q] = questionIds;
  await setRich(t, q, PROMPT, WHY, CHOICES);

  // A revision (duplicate_question) and a copied skill both carry it.
  const { id: rev } = await one(t, 'select public.duplicate_question($1) as id', [q]);
  assert.deepEqual(await rowOf(rev), { prompt_html: PROMPT, explanation_html: WHY, choices: CHOICES });
  const { id: skill } = await one(t, 'select public.copy_skill($1, $2, null) as id', [objectiveId, courseId]);
  const [copied] = await s.owner('select id from public.questions where objective_id = $1', [skill]);
  assert.deepEqual(await rowOf(copied.id), { prompt_html: PROMPT, explanation_html: WHY, choices: CHOICES });

  // Changed plain text: the copy doesn't take the source's rich text.
  await s.owner(
    `insert into public.questions (teacher_id, objective_id, prompt, status, copied_from_id, answer_type)
     values ($1, $2, 'Different words', 'draft', $3, 'choice')`,
    [t, objectiveId, q],
  );
  const [diff] = await s.owner("select prompt_html from public.questions where prompt = 'Different words'");
  assert.equal(diff.prompt_html, null);
});

// Unit videos ---------------------------------------------------------------

const FILE = { source: 'file', url: 'https://videos.example.org/clip.mp4', provider: null };
async function videoSetup() {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chemistry', ['P1']);
  const student = await enrollStudent(s, c.periods[0].code, 'student');
  const { id: videoId } = await one(t, 'select public.new_video($1, null, null, $2, $3, $4, $5, null, $6, null, null) as id', [
    c.courseId, FILE.source, FILE.url, FILE.provider, 'Moles video', 300,
  ]);
  const { id: qc } = await one(t, 'select public.add_video_question($1, $2, $3, $4::jsonb) as id', [
    videoId, 'choice', 60, JSON.stringify({ prompt: 'Which is water?', choices: ['H2O', 'CO2'], correct_index: 1, feedback: 'Two H, one O.' }),
  ]);
  const { id: va } = await one(t, `select public.assign_video($1, $2, now() - interval '1 hour', now() + interval '1 hour') as id`, [videoId, c.periods[0].id]);
  return { t, c, student, videoId, qc, va };
}
const setVideoRich = (uid, q, prompt, feedback, choices) =>
  s.as(uid, 'select public.set_video_question_rich_text($1, $2, $3, $4::text[])', [q, prompt, feedback, choices]);

test('video questions: the owner sets rich text; students see feedback only after a wrong try', async () => {
  const { t, student, videoId, qc, va } = await videoSetup();
  await setVideoRich(t, qc, '<p>Which is <em>water</em>?</p>', '<p>Two H, one O: H<sub>2</sub>O.</p>', ['<p>H<sub>2</sub>O</p>', '<p>CO<sub>2</sub></p>']);
  await rejects(setVideoRich(student, qc, '<p>x</p>', null, null), '42501');
  const stranger = await createTeacher(s, admin);
  await rejects(setVideoRich(stranger, qc, '<p>x</p>', null, null), '42501');
  await rejects(setVideoRich(t, qc, null, null, ['<p>one</p>']), '22023', /choices changed/);

  await s.owner(
    `insert into public.video_progress (assignment_id, class_id, student_id, started_at)
     select $1, va.class_id, $2, now() - interval '1 hour' from public.video_assignments va where va.id = $1`,
    [va, student],
  );
  await one(student, 'select public.save_video_progress($1, $2, $3::jsonb) as r', [va, 90, JSON.stringify([[0, 90]])]);
  const before = (await one(student, 'select public.my_video_questions($1) as r', [va])).r.questions.find((x) => x.id === qc);
  assert.equal(before.prompt_html, '<p>Which is <em>water</em>?</p>');
  assert.deepEqual(before.choices.map((x) => x.body_html), ['<p>H<sub>2</sub>O</p>', '<p>CO<sub>2</sub></p>']);
  assert.equal(before.feedback_html ?? null, null);

  const wrong = before.choices[1].id;
  await one(student, 'select public.answer_video_question($1, $2, $3, null) as r', [va, qc, wrong]);
  const afterWrong = (await one(student, 'select public.my_video_questions($1) as r', [va])).r.questions.find((x) => x.id === qc);
  assert.equal(afterWrong.feedback_html, '<p>Two H, one O: H<sub>2</sub>O.</p>');
  void videoId;
});

test('a bank question added to a video, and a video question saved to the bank, keep their rich text', async () => {
  const { t, c, videoId, qc } = await videoSetup();
  const { objectiveId, questionIds } = await createObjective(s, t, 1, 'Moles', c.courseId);
  const [bankQ] = questionIds;
  await setRich(t, bankQ, PROMPT, WHY, CHOICES);
  const { id: vq } = await one(t, 'select public.add_video_question_from_bank($1, $2, 120) as id', [videoId, bankQ]);
  const [v] = await s.owner(
    `select q.prompt_html, q.feedback_html,
            (select array_agg(c.body_html order by c.position) from public.video_question_choices c where c.question_id = q.id) as choices
       from public.video_questions q where q.id = $1`,
    [vq],
  );
  assert.deepEqual(v, { prompt_html: PROMPT, feedback_html: WHY, choices: CHOICES });

  await setVideoRich(t, qc, '<p>Which is <em>water</em>?</p>', '<p>Why</p>', ['<p>H<sub>2</sub>O</p>', '<p>CO<sub>2</sub></p>']);
  const { id: saved } = await one(t, 'select public.save_video_question_to_bank($1, $2) as id', [qc, objectiveId]);
  assert.deepEqual(await rowOf(saved), {
    prompt_html: '<p>Which is <em>water</em>?</p>',
    explanation_html: '<p>Why</p>',
    choices: ['<p>H<sub>2</sub>O</p>', '<p>CO<sub>2</sub></p>'],
  });
});
