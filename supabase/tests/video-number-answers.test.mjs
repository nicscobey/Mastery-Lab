// N4: number answers in unit videos (docs/review/video-number-answers.md).
// A video question can be a Number question, checked by the bank's check;
// tries, hints, the right answer and scores work as for multiple choice.
// Everything a student does runs as that student, and fails closed.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createObjective, createTeacher, enrollStudent } from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('video-number-answers');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const rejects = (promise, code, message) =>
  assert.rejects(promise, (e) => e.code === code && (!message || message.test(e.message)), `expected ${code}`);
const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];

const FILE = { source: 'file', url: 'https://videos.example.org/clip.mp4', provider: null };
const addVideo = async (t, courseId) =>
  (await one(t, 'select public.new_video($1, null, null, $2, $3, $4, $5, null, $6, null, null) as id', [
    courseId, FILE.source, FILE.url, FILE.provider, 'Molarity video', 300,
  ])).id;
const assign = async (t, videoId, classId) =>
  (await one(t, `select public.assign_video($1, $2, now() - interval '1 hour', now() + interval '1 hour') as id`, [videoId, classId])).id;
const addQ = async (t, videoId, at, fields, kind) =>
  (await one(t, 'select public.add_video_question($1, $2, $3, $4::jsonb) as id', [videoId, kind, at, JSON.stringify(fields)])).id;
async function watchTo(student, va, classId, to) {
  await s.owner(
    `insert into public.video_progress (assignment_id, class_id, student_id, started_at)
     values ($1, $2, $3, now() - interval '1 hour') on conflict do nothing`,
    [va, classId, student],
  );
  await one(student, 'select public.save_video_progress($1, $2, $3::jsonb) as r', [va, to, JSON.stringify([[0, to]])]);
}
const typeIt = async (student, va, q, typed, unit = null) =>
  (await one(student, 'select public.answer_video_number_question($1, $2, $3, $4) as r', [va, q, typed, unit])).r;
const myQuestions = async (student, va) => (await one(student, 'select public.my_video_questions($1) as r', [va])).r;
const mine = async (student, va, q) => (await myQuestions(student, va)).questions.find((x) => x.id === q);

// 0.250 M within 1%, 3 significant figures, units M (or mol/L).
const MOLARITY = { answers: [{ kind: 'percent', written: '0.250', tolerance: '1' }], sig_figs: 3, unit: 'M', unit_aliases: ['mol/L'] };
const numberQ = (prompt, extra = {}) => ({ prompt, number: MOLARITY, feedback: 'n = cV', ...extra });

// A class with P1 (a student) and P2 (another), a video with a number
// question at 1:00 (2 points) and a choice question at 2:00 (1 point).
async function setup() {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chemistry', ['P1', 'P2']);
  const [p1, p2] = c.periods;
  const student = await enrollStudent(s, p1.code, 'student');
  const other = await enrollStudent(s, p2.code, 'other');
  const videoId = await addVideo(t, c.courseId);
  const qn = await addQ(t, videoId, 60, numberQ('What is the molarity?', { points: 2 }), 'number');
  const qc = await addQ(t, videoId, 120, { prompt: 'Which is a solute?', choices: ['Salt', 'Water'], correct_index: 1 }, 'choice');
  const va = await assign(t, videoId, p1.id);
  return { t, c, p1, p2, student, other, videoId, qn, qc, va };
}

test('a teacher adds a number question; a bad key is refused and the key stays the teacher\'s', async () => {
  const { t, student, videoId, qn } = await setup();
  const [row] = await s.as(t, 'select kind, graded, points::float as points from public.video_questions where id = $1', [qn]);
  assert.deepEqual(row, { kind: 'number', graded: true, points: 2 });
  const [key] = await s.as(t, 'select spec from public.video_question_number_keys where question_id = $1', [qn]);
  assert.deepEqual(key.spec.answers, [{ kind: 'percent', written: '0.250', tolerance: '1' }]);
  assert.equal(key.spec.unit, 'M');

  // Students never read a key, and nobody else's.
  assert.deepEqual(await s.as(student, 'select * from public.video_question_number_keys'), []);
  const stranger = await createTeacher(s, admin);
  assert.deepEqual(await s.as(stranger, 'select * from public.video_question_number_keys'), []);

  await rejects(addQ(t, videoId, 30, { prompt: 'No key' }, 'number'), '22023', /1 to 10 right answers/);
  await rejects(addQ(t, videoId, 30, numberQ('Bad', { number: { answers: [{ kind: 'percent', written: 'abc', tolerance: '1' }] } }), 'number'), '22023', /as a number/);
  await rejects(addQ(t, videoId, 30, numberQ('Mixed', { choices: ['a', 'b'] }), 'number'), '22023');
  await rejects(addQ(t, videoId, 30, { prompt: 'Choice with a number key', choices: ['a', 'b'], correct_index: 1, number: MOLARITY }, 'choice'), '22023');
  await rejects(addQ(stranger, videoId, 30, numberQ('Theirs'), 'number'), '42501');
});

test('a student types a number: hints for the number, sig figs and units; the right answer after the last try', async () => {
  const { student, va, p1, qn } = await setup();
  await rejects(typeIt(student, va, qn, '0.250', 'M'), '23514', /watch up to this question/);
  await watchTo(student, va, p1.id, 65);

  let q = await mine(student, va, qn);
  assert.equal(q.asksUnit, true);
  assert.equal(q.triesAllowed, 2);
  assert.equal(q.rightNumber, null);
  assert.doesNotMatch(JSON.stringify(q), /0\.250|tolerance|percent/);

  // Can't be read: nothing saved, no try used.
  await rejects(typeIt(student, va, qn, 'twelve', 'M'), '22023', /can't be read as a number/);
  await rejects(typeIt(student, va, qn, '', 'M'), '22023', /type a number/);
  // The choice route refuses a number question.
  await rejects(s.as(student, 'select public.answer_video_question($1, $2, null, $3)', [va, qn, '0.250']), '22023');

  const r1 = await typeIt(student, va, qn, '0.25', 'M');
  assert.equal(r1.correct, false);
  assert.equal(r1.offPart, 'sig_figs');
  assert.equal(r1.done, false);
  assert.equal(r1.feedback, 'n = cV');
  assert.equal(r1.rightNumber, null);

  const r2 = await typeIt(student, va, qn, '0.250', 'g');
  assert.equal(r2.offPart, 'units');
  assert.equal(r2.done, true);
  // Out of tries and the teacher shows answers: the first answer and its unit, never the window.
  assert.deepEqual(r2.rightNumber, { written: '0.250', kind: 'percent', low: null, high: null, unit: 'M' });
  assert.deepEqual(r2.tries.map((t) => [t.text, t.unit, t.offPart, t.correct]), [
    ['0.25', 'M', 'sig_figs', false],
    ['0.250', 'g', 'units', false],
  ]);
  await rejects(typeIt(student, va, qn, '0.250', 'M'), '23514', /already answered/);
  assert.equal(Number(r2.earned), 0);
  assert.equal(Number(r2.possible), 3);
});

test('right on a later try earns the later-try credit; extra tries and number windows work like choices', async () => {
  const { t, student, va, p1, qn, qc, videoId } = await setup();
  await s.as(t, `select public.save_video_settings($1, '{"later_try_credit":"half"}'::jsonb)`, [videoId]);
  await watchTo(student, va, p1.id, 125);
  const off = await typeIt(student, va, qn, '0.30', 'M');
  assert.equal(off.offPart, 'number');
  // Within 1%, written as × 10^ and with the other spelling of the unit.
  const right = await typeIt(student, va, qn, '2.49e-1', 'mol/L');
  assert.equal(right.correct, true);
  assert.equal(right.done, true);
  assert.deepEqual(right.rightNumber, { written: '0.250', kind: 'percent', low: null, high: null, unit: 'M' });
  assert.equal(Number(right.earned), 1);
  await rejects(typeIt(student, va, qn, '0.250', 'M'), '23514', /already answered/);

  // The choice question still works as before, and the total is both.
  const [salt] = await s.as(t, 'select id from public.video_question_choices where question_id = $1 and position = 1', [qc]);
  const r = (await one(student, 'select public.answer_video_question($1, $2, $3, null) as r', [va, qc, salt.id])).r;
  assert.equal(r.finished, true);
  assert.deepEqual([Number(r.earned), Number(r.possible)], [2, 3]);
  const [cell] = await s.as(t, 'select points_earned::float as e, points_possible::float as p from public.video_gradebook_cells where video_assignment_id = $1', [va]);
  assert.deepEqual(cell, { e: 2, p: 3 });
});

test('the right answer stays hidden when the teacher doesn\'t show it, until "rewatch with answers" after finishing', async () => {
  const { t, student, va, p1, qn, qc, videoId } = await setup();
  await s.as(t, `select public.save_video_settings($1, '{"show_answer_after":false,"tries_per_question":1}'::jsonb)`, [videoId]);
  await watchTo(student, va, p1.id, 125);
  const r = await typeIt(student, va, qn, '7', null);
  assert.equal(r.done, true);
  assert.equal(r.rightNumber, null);
  const [water] = await s.as(t, 'select id from public.video_question_choices where question_id = $1 and position = 2', [qc]);
  await s.as(student, 'select public.answer_video_question($1, $2, $3, null)', [va, qc, water.id]);
  // Finished, and "rewatch with answers" is on: now it shows.
  const q = await mine(student, va, qn);
  assert.deepEqual(q.rightNumber, { written: '0.250', kind: 'percent', low: null, high: null, unit: 'M' });
  // The unit box was ignored as typed (none): stored null.
  assert.equal(q.tries[0].unit, null);
});

test('other students, closed videos and a missing key are refused', async () => {
  const { student, other, va, p1, qn } = await setup();
  await watchTo(student, va, p1.id, 65);
  await rejects(typeIt(other, va, qn, '0.250', 'M'), '42501');
  // Fail closed: without its key the question can't be answered (nothing is saved).
  await s.owner('delete from public.video_question_number_keys where question_id = $1', [qn]);
  await rejects(typeIt(student, va, qn, '0.250', 'M'), '23514', /isn't ready/);
  assert.equal((await s.owner('select count(*)::int as n from public.video_answers where question_id = $1', [qn]))[0].n, 0);
});

test('once answered, a number question keeps its right answer; points wait as "not applied yet"; wording changes at once', async () => {
  const { t, student, va, p1, qn, videoId } = await setup();
  // Before anyone answers, the key can change.
  const changed = { ...MOLARITY, answers: [{ kind: 'absolute', written: '0.25', tolerance: '0.01' }], sig_figs: null };
  await s.as(t, 'select public.update_video_question($1, jsonb_build_object($2::text, $3::jsonb))', [qn, 'number', JSON.stringify(changed)]);
  const [k1] = await s.as(t, 'select spec from public.video_question_number_keys where question_id = $1', [qn]);
  assert.deepEqual(k1.spec.answers, [{ kind: 'absolute', written: '0.25', tolerance: '0.01' }]);
  assert.equal(k1.spec.sig_figs, null);

  await watchTo(student, va, p1.id, 65);
  const r = await typeIt(student, va, qn, '0.255', 'M');
  assert.equal(r.correct, true);
  assert.equal(Number(r.earned), 2);

  // The same key again is fine (the editor sends what it has); a different one is refused.
  await s.as(t, 'select public.update_video_question($1, jsonb_build_object($2::text, $3::jsonb))', [qn, 'number', JSON.stringify(changed)]);
  await rejects(
    s.as(t, 'select public.update_video_question($1, jsonb_build_object($2::text, $3::jsonb))', [qn, 'number', JSON.stringify(MOLARITY)]),
    '23514', /right answer can't change/,
  );
  await s.as(t, `select public.update_video_question($1, '{"prompt":"Molarity, please?","points":4}'::jsonb)`, [qn]);
  const [row] = await s.as(t, 'select prompt, points::float as points, pending from public.video_questions where id = $1', [qn]);
  assert.deepEqual(row, { prompt: 'Molarity, please?', points: 2, pending: { points: 4 } });
  assert.deepEqual((await one(t, 'select public.video_pending_of($1) as r', [videoId])).r, { waiting: 1, students: 1 });
  await s.as(t, 'select public.apply_video_changes($1)', [videoId]);
  const mineNow = await myQuestions(student, va);
  assert.deepEqual([Number(mineNow.earned), Number(mineNow.possible)], [4, 5]);
  // Not graded: it earns nothing and counts for nothing.
  await s.as(t, `select public.update_video_question($1, '{"graded":false}'::jsonb)`, [qn]);
  await s.as(t, 'select public.apply_video_changes($1)', [videoId]);
  const ungraded = await myQuestions(student, va);
  assert.deepEqual([Number(ungraded.earned), Number(ungraded.possible)], [0, 1]);
});

test('question bank: a number question comes from the bank and goes back to it; copies keep the key', async () => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chemistry');
  const { objectiveId } = await createObjective(s, t, 0, 'Molarity', c.courseId);
  const videoId = await addVideo(t, c.courseId);
  const { q: bankQ } = await one(t, 'select public.create_number_question($1, $2, $3::jsonb, $4) as q', [objectiveId, 'Bank molarity?', JSON.stringify(MOLARITY), 'Divide moles by liters.']);
  await s.as(t, 'select public.activate_question($1)', [bankQ]);

  const fromBank = (await one(t, 'select public.add_video_question_from_bank($1, $2, 30) as id', [videoId, bankQ])).id;
  const [row] = await s.as(t, 'select kind, prompt, feedback, objective_id, bank_question_id from public.video_questions where id = $1', [fromBank]);
  assert.deepEqual(row, { kind: 'number', prompt: 'Bank molarity?', feedback: 'Divide moles by liters.', objective_id: objectiveId, bank_question_id: bankQ });
  const [key] = await s.as(t, 'select spec from public.video_question_number_keys where question_id = $1', [fromBank]);
  assert.deepEqual(key.spec.answers, [{ kind: 'percent', written: '0.250', tolerance: '1' }]);
  assert.deepEqual([key.spec.sig_figs, key.spec.unit, key.spec.unit_aliases], [3, 'M', ['mol/L']]);

  // A bank number question with a picture comes with it (video-question-pictures.test.mjs covers the rest).
  const pictureId = '0b0b0b0b-0b0b-4b0b-8b0b-0b0b0b0b0b0b';
  const { q: pictured } = await one(t, 'select public.create_number_question($1, $2, $3::jsonb, null) as q', [objectiveId, `Pictured\n[[picture:${pictureId}]]`, JSON.stringify(MOLARITY)]);
  await s.owner(`insert into public.question_pictures (question_id, id, teacher_id, place, path, width, height, bytes)
                 values ($1, $2, $3, 'prompt', $4, 10, 10, 100)`, [pictured, pictureId, t, `${t}/x.webp`]);
  const pictureQ = (await one(t, 'select public.add_video_question_from_bank($1, $2, 30) as id', [videoId, pictured])).id;
  assert.deepEqual(await s.as(t, 'select id, place from public.video_question_pictures where question_id = $1', [pictureQ]), [{ id: pictureId, place: 'prompt' }]);
  await s.as(t, 'select public.remove_video_question($1)', [pictureQ]);

  const own = await addQ(t, videoId, 40, numberQ('Written in the video'), 'number');
  const saved = (await one(t, 'select public.save_video_question_to_bank($1, $2) as id', [own, objectiveId])).id;
  const [bank] = await s.as(t, 'select prompt, answer_type, status::text from public.questions where id = $1', [saved]);
  assert.deepEqual(bank, { prompt: 'Written in the video', answer_type: 'number', status: 'active' });
  const [check] = await s.owner(`select (private.check_number_answer($1, '0.251', 'M')).is_correct as ok`, [saved]);
  assert.equal(check.ok, true);

  // Duplicating the video copies the number key.
  const [{ id: copy }] = await s.as(t, 'select public.duplicate_video($1) as id', [videoId]);
  const copied = await s.as(t, `select k.spec from public.video_questions q join public.video_question_number_keys k on k.question_id = q.id
                                 where q.video_id = $1 order by q.at_seconds`, [copy]);
  assert.equal(copied.length, 2);
  assert.equal(copied[0].spec.unit, 'M');
});
