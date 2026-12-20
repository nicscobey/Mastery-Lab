// Pictures in unit-video questions (docs/review/video-question-pictures.md):
// the teacher sets a video question's pictures with P1's checks; a bank
// question brings its pictures to a video; a video question takes them to
// the bank; a copied video keeps them. Who sees them runs as each role: the
// teacher, another teacher, a student in an assigned period, a student in an
// unassigned period, and a student of another class. A hidden, closed or
// not-yet-open video's pictures never reach a student, and a feedback
// picture waits for a wrong try.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createObjective, createTeacher, enrollStudent, newId } from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('video-question-pictures');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const rejects = (promise, code, message) =>
  assert.rejects(promise, (e) => (assert.equal(e.code, code, e.message), message ? assert.match(e.message, message) : true, true));
const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const marker = (id) => `[[picture:${id}]]`;
const put = (uid, name, size = 1000) =>
  s.as(uid, `insert into storage.objects (bucket_id, name, metadata) values ('question-pictures', $1, jsonb_build_object('size', $2::int))`, [name, size]);
const files = (uid) => s.as(uid, `select name from storage.objects where bucket_id = 'question-pictures' order by name`).then((r) => r.map((x) => x.name));
const rows = (uid, q) => s.as(uid, 'select id, place, path, alt_text from public.video_question_pictures where question_id = $1 order by place, id', [q]);
const setPictures = (uid, q, pics) => one(uid, 'select public.set_video_question_pictures($1, $2) as r', [q, JSON.stringify(pics)]).then((x) => x.r);

const addVideo = async (t, courseId, unitId = null) =>
  (await one(t, "select public.new_video($1, $2, null, 'file', 'https://videos.example.org/clip.mp4', null, 'Flasks', null, 300, null, null) as id", [courseId, unitId])).id;
const assign = async (t, videoId, classId, opens = "now() - interval '1 hour'") =>
  (await one(t, `select public.assign_video($1, $2, ${opens}, now() + interval '3 days') as id`, [videoId, classId])).id;
const addQ = async (t, videoId, at, fields, kind = 'choice') =>
  (await one(t, 'select public.add_video_question($1, $2, $3, $4::jsonb) as id', [videoId, kind, at, JSON.stringify(fields)])).id;
async function watchTo(student, va, classId, to) {
  await s.owner(
    `insert into public.video_progress (assignment_id, class_id, student_id, started_at)
     values ($1, $2, $3, now() - interval '1 hour') on conflict do nothing`,
    [va, classId, student],
  );
  await one(student, 'select public.save_video_progress($1, $2, $3::jsonb) as r', [va, to, JSON.stringify([[0, to]])]);
}

// A class with P1 (assigned) and P2 (not), a unit, a video in it with one
// choice question at 0:30 holding a picture in the prompt, one in choice 2
// and one in the feedback; another teacher, and a student of their class.
async function setup({ opens } = {}) {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chemistry', ['P1', 'P2']);
  const [p1, p2] = c.periods;
  const unitId = (await one(t, 'select public.create_unit($1, $2) as id', [c.courseId, 'Unit 1'])).id;
  const student = await enrollStudent(s, p1.code, 'p1');
  const unassigned = await enrollStudent(s, p2.code, 'p2');
  const other = await createTeacher(s, admin);
  const oc = await createCourse(s, other, 'Physics', ['P1']);
  const outsider = await enrollStudent(s, oc.periods[0].code, 'outside');
  const videoId = await addVideo(t, c.courseId, unitId);
  const ids = { prompt: newId(), choice: newId(), feedback: newId() };
  const path = { prompt: `${t}/${newId()}.webp`, choice: `${t}/${newId()}.webp`, feedback: `${t}/${newId()}.webp` };
  for (const p of Object.values(path)) await put(t, p);
  const q = await addQ(t, videoId, 30, {
    prompt: `Which flask?\n${marker(ids.prompt)}`,
    choices: ['Flask A', `${marker(ids.choice)}\nFlask B`],
    correct_index: 1,
    feedback: `Look again.\n${marker(ids.feedback)}`,
  });
  await setPictures(t, q, [
    { id: ids.prompt, path: path.prompt, width: 800, height: 400, alt: 'Three flasks' },
    { id: ids.choice, path: path.choice, width: 300, height: 300, alt: '' },
    { id: ids.feedback, path: path.feedback, width: 600, height: 300, alt: 'Levels' },
  ]);
  const va = await assign(t, videoId, p1.id, opens);
  return { t, c, p1, p2, unitId, student, unassigned, other, outsider, videoId, q, ids, path, va };
}

const seenPlaces = async (uid, q) => (await s.as(uid, 'select place from public.video_question_pictures where question_id = $1 order by place', [q])).map((r) => r.place);
const canOpen = async (uid, path) => (await s.as(uid, `select name from storage.objects where bucket_id = 'question-pictures' and name = $1`, [path])).length === 1;

test('the teacher sets a video question\'s pictures: every marker needs its picture, every picture its marker, files their own', async () => {
  const { t, other, q, ids, path, videoId } = await setup();
  assert.deepEqual(await rows(t, q), [
    { id: ids.choice, place: 'choice', path: path.choice, alt_text: '' },
    { id: ids.feedback, place: 'feedback', path: path.feedback, alt_text: 'Levels' },
    { id: ids.prompt, place: 'prompt', path: path.prompt, alt_text: 'Three flasks' },
  ]);
  const [{ bytes }] = await s.owner('select bytes from public.video_question_pictures where id = $1', [ids.prompt]);
  assert.equal(bytes, 1000, "the size is the stored file's, not what the page says");

  const q2 = await addQ(t, videoId, 60, { prompt: 'Plain', choices: ['a', 'b'], correct_index: 1 });
  const id = newId();
  await s.as(t, `select public.update_video_question($1, $2::jsonb)`, [q2, JSON.stringify({ prompt: `Look:\r\n${marker(id)}\r\nWhat is it?` })]);
  const mine = `${t}/${newId()}.webp`;
  await put(t, mine);
  await rejects(setPictures(t, q2, []), '22023', /missing/); // the marker has no picture
  await rejects(setPictures(t, q2, [{ id, path: `${t}/${newId()}.webp`, width: 10, height: 10, alt: '' }]), '22023', /uploading/);
  const theirs = `${other}/${newId()}.webp`;
  await s.owner(`insert into storage.objects (bucket_id, name, metadata) values ('question-pictures', $1, '{"size": 10}')`, [theirs]);
  await rejects(setPictures(t, q2, [{ id, path: theirs, width: 10, height: 10, alt: '' }]), '22023'); // someone else's file
  await rejects(setPictures(t, q2, [{ id, path: mine, width: 10, height: 10, alt: '' }, { id: newId(), path: mine, width: 10, height: 10, alt: '' }]), '22023', /isn't in the question/);
  await rejects(setPictures(t, q2, [{ id, path: mine, width: 0, height: 10, alt: '' }]), '22023');
  await rejects(setPictures(t, q2, [{ id, path: mine, width: 10, height: 10, alt: 'x'.repeat(301) }]), '22023', /300/);
  await rejects(setPictures(t, q2, Array.from({ length: 21 }, () => ({ id, path: mine, width: 1, height: 1, alt: '' }))), '22023', /20 pictures/);
  await rejects(setPictures(other, q2, [{ id, path: mine, width: 10, height: 10, alt: '' }]), '42501');
  assert.deepEqual(await setPictures(t, q2, [{ id, path: mine, width: 640, height: 480, alt: '  A flask  ' }]), []);
  assert.deepEqual(await rows(t, q2), [{ id, place: 'prompt', path: mine, alt_text: 'A flask' }]);

  // Taken out of the text: the page removes the file once nothing uses it.
  await s.as(t, `select public.update_video_question($1, $2::jsonb)`, [q2, JSON.stringify({ prompt: 'No picture now' })]);
  assert.deepEqual(await setPictures(t, q2, []), [mine]);
  assert.equal((await s.as(other, `delete from storage.objects where name = $1 returning name`, [mine])).length, 0, 'not by another teacher');
  assert.equal((await s.as(t, `delete from storage.objects where name = $1 returning name`, [mine])).length, 1);

  // Nobody writes the table directly.
  await rejects(s.as(t, `insert into public.video_question_pictures (question_id, id, teacher_id, place, path, width, height, bytes)
      values ($1, $2, $3, 'prompt', 'x', 1, 1, 1)`, [q2, newId(), t]), '42501');
});

test('who sees a video picture: the teacher and students of the assigned period, never another teacher, period or class', async () => {
  const { t, p1, student, unassigned, other, outsider, q, path, va } = await setup();
  assert.deepEqual(await seenPlaces(t, q), ['choice', 'feedback', 'prompt']);
  assert.ok(await canOpen(t, path.feedback));

  // The student, before any try: the question's and the choice's pictures, not the feedback's.
  assert.deepEqual(await seenPlaces(student, q), ['choice', 'prompt']);
  assert.ok(await canOpen(student, path.prompt));
  assert.ok(await canOpen(student, path.choice));
  assert.equal(await canOpen(student, path.feedback), false, 'no link to the feedback picture yet');

  for (const uid of [unassigned, other, outsider]) {
    assert.deepEqual(await seenPlaces(uid, q), [], 'nothing for someone the video isn\'t assigned to');
    assert.equal(await canOpen(uid, path.prompt), false);
    assert.deepEqual((await files(uid)).filter((f) => f.startsWith(t)), []);
  }
  await rejects(s.as(student, `insert into public.video_question_pictures (question_id, id, teacher_id, place, path, width, height, bytes)
      values ($1, $2, $3, 'prompt', 'x', 1, 1, 1)`, [q, newId(), student]), '42501');
  await rejects(s.as(student, 'select public.set_video_question_pictures($1, $2)', [q, '[]']), '42501');
  assert.deepEqual((await one(student, 'select public.video_question_picture_files($1) as r', [q])).r, [], 'a question\'s files: its teacher only');
  assert.deepEqual((await one(other, 'select public.video_question_picture_files($1) as r', [q])).r, []);

  // A right try doesn't show the feedback; a wrong one does.
  await watchTo(student, va, p1.id, 35);
  const choices = await s.owner('select id, position from public.video_question_choices where question_id = $1 order by position', [q]);
  await one(student, 'select public.answer_video_question($1, $2, $3, null) as r', [va, q, choices[1].id]);
  assert.deepEqual(await seenPlaces(student, q), ['choice', 'feedback', 'prompt']);
  assert.ok(await canOpen(student, path.feedback));
  // Still nothing for the student in the other period.
  assert.deepEqual(await seenPlaces(unassigned, q), []);
});

test('a right first try never shows the feedback picture', async () => {
  const { p1, student, q, path, va } = await setup();
  await watchTo(student, va, p1.id, 35);
  const [right] = await s.owner('select id from public.video_question_choices where question_id = $1 and position = 1', [q]);
  const r = (await one(student, 'select public.answer_video_question($1, $2, $3, null) as r', [va, q, right.id])).r;
  assert.equal(r.correct, true);
  assert.deepEqual(await seenPlaces(student, q), ['choice', 'prompt']);
  assert.equal(await canOpen(student, path.feedback), false);
});

test('a video that is not open, closed for the period, archived, or in a hidden unit shows its pictures to no student', async () => {
  const later = await setup({ opens: "now() + interval '1 day'" });
  assert.deepEqual(await seenPlaces(later.student, later.q), [], 'not open yet');
  assert.equal(await canOpen(later.student, later.path.prompt), false);
  assert.deepEqual(await seenPlaces(later.t, later.q), ['choice', 'feedback', 'prompt'], 'the teacher still sees them');

  const x = await setup();
  assert.deepEqual(await seenPlaces(x.student, x.q), ['choice', 'prompt']);
  // The unit hidden.
  await s.as(x.t, 'select public.set_unit_visibility($1, true, null)', [x.unitId]);
  assert.deepEqual(await seenPlaces(x.student, x.q), []);
  assert.equal(await canOpen(x.student, x.path.prompt), false);
  await s.as(x.t, 'select public.set_unit_visibility($1, false, null)', [x.unitId]);
  assert.deepEqual(await seenPlaces(x.student, x.q), ['choice', 'prompt']);
  // The period's copy closed (archived).
  await s.as(x.t, 'select public.set_video_assignment_archived($1, true)', [x.va]);
  assert.deepEqual(await seenPlaces(x.student, x.q), []);
  await s.as(x.t, 'select public.set_video_assignment_archived($1, false)', [x.va]);
  assert.deepEqual(await seenPlaces(x.student, x.q), ['choice', 'prompt']);
  // The video archived.
  await s.as(x.t, 'select public.set_video_archived($1, true)', [x.videoId]);
  assert.deepEqual(await seenPlaces(x.student, x.q), []);
  assert.equal(await canOpen(x.student, x.path.choice), false);
  await s.as(x.t, 'select public.set_video_archived($1, false)', [x.videoId]);
  // The student leaves the class.
  await s.as(x.t, 'select public.remove_student($1, $2)', [x.p1.id, x.student]);
  assert.deepEqual(await seenPlaces(x.student, x.q), []);
});

test('a bank question with pictures comes to a video with them; a video question takes its pictures to the bank; a copy keeps them', async () => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chemistry', ['P1']);
  const student = await enrollStudent(s, c.periods[0].code, 'p1');
  const { objectiveId } = await createObjective(s, t, 0, 'Flasks', c.courseId);
  const videoId = await addVideo(t, c.courseId);
  const p = newId();
  const ch = newId();
  const e = newId();
  const file = { p: `${t}/${newId()}.webp`, ch: `${t}/${newId()}.webp`, e: `${t}/${newId()}.webp` };
  for (const f of Object.values(file)) await put(t, f);
  const { q: bankQ } = await one(t, `select public.create_question($1, $2, $3, 1, $4) as q`, [
    objectiveId, `Which flask?\n${marker(p)}`, ['Flask A', `${marker(ch)}\nFlask B`], `Because.\n${marker(e)}`,
  ]);
  await s.as(t, 'select public.set_question_pictures($1, $2)', [bankQ, JSON.stringify([
    { id: p, path: file.p, width: 800, height: 400, alt: 'Three flasks' },
    { id: ch, path: file.ch, width: 300, height: 300, alt: '' },
    { id: e, path: file.e, width: 600, height: 300, alt: 'Levels' },
  ])]);
  await s.as(t, 'select public.activate_question($1)', [bankQ]);

  const fromBank = (await one(t, 'select public.add_video_question_from_bank($1, $2, 30) as id', [videoId, bankQ])).id;
  assert.deepEqual(await rows(t, fromBank), [
    { id: ch, place: 'choice', path: file.ch, alt_text: '' },
    { id: e, place: 'feedback', path: file.e, alt_text: 'Levels' },
    { id: p, place: 'prompt', path: file.p, alt_text: 'Three flasks' },
  ]);
  const va = await assign(t, videoId, c.periods[0].id);
  assert.deepEqual(await seenPlaces(student, fromBank), ['choice', 'prompt']);
  assert.ok(await canOpen(student, file.p), 'the student opens the bank picture through the video');

  // The bank question loses its picture; the video still uses the file, so it stays.
  await s.as(t, `select public.update_question($1, $2, 'Which flask? (no picture)', array['Flask A', 'Flask B'], 1, 'Because.', true)`, [bankQ, objectiveId]);
  const unused = (await one(t, 'select public.set_question_pictures($1, $2) as r', [bankQ, '[]'])).r;
  // P1 hands back what no bank question uses; the bucket keeps what a video uses.
  for (const f of unused) assert.equal((await s.as(t, `delete from storage.objects where name = $1 returning name`, [f])).length, 0);
  assert.ok(await canOpen(student, file.p));

  // Saved back to the bank: a new bank question with the same pictures, the feedback's as the explanation's.
  const saved = (await one(t, 'select public.save_video_question_to_bank($1, $2) as id', [
    await addQ(t, videoId, 60, { prompt: `Pick\n${marker(p)}`, choices: ['x', 'y'], correct_index: 1, feedback: `See\n${marker(e)}` }).then(async (id) => {
      await setPictures(t, id, [
        { id: p, path: file.p, width: 800, height: 400, alt: 'Three flasks' },
        { id: e, path: file.e, width: 600, height: 300, alt: 'Levels' },
      ]);
      return id;
    }),
    objectiveId,
  ])).id;
  const bankRows = await s.as(t, 'select id, place, path from public.question_pictures where question_id = $1 order by place', [saved]);
  assert.deepEqual(bankRows, [{ id: e, place: 'explanation', path: file.e }, { id: p, place: 'prompt', path: file.p }]);

  // Duplicating the video keeps every question's pictures (same files).
  const [{ id: copy }] = await s.as(t, 'select public.duplicate_video($1) as id', [videoId]);
  const copied = await s.as(t, `select p.id, p.place, p.path from public.video_question_pictures p
                                  join public.video_questions q on q.id = p.question_id where q.video_id = $1 order by q.at_seconds, p.place, p.id`, [copy]);
  assert.equal(copied.length, 5);
  assert.deepEqual(await s.as(student, `select p.id from public.video_question_pictures p join public.video_questions q on q.id = p.question_id where q.video_id = $1`, [copy]), [],
    'the copy isn\'t assigned: nothing for the student');

  // The files of a removed question: the page asks for them, then the bucket removes only unused ones.
  const own = await addQ(t, videoId, 90, { prompt: `Last\n${marker(newId())}`, choices: ['x', 'y'], correct_index: 1 });
  assert.deepEqual((await one(t, 'select public.video_question_picture_files($1) as r', [own])).r, []);
  assert.deepEqual((await one(t, 'select public.video_question_picture_files($1) as r', [fromBank])).r.sort(), Object.values(file).sort());
  void va;
});

test('existing video answers and scores read as before', async () => {
  const { p1, student, q, va } = await setup();
  await watchTo(student, va, p1.id, 35);
  const choices = await s.owner('select id from public.video_question_choices where question_id = $1 order by position', [q]);
  await one(student, 'select public.answer_video_question($1, $2, $3, null) as r', [va, q, choices[1].id]);
  const r = (await one(student, 'select public.answer_video_question($1, $2, $3, null) as r', [va, q, choices[0].id])).r;
  assert.equal(r.correct, true);
  const mine = (await one(student, 'select public.my_video_questions($1) as r', [va])).r;
  assert.deepEqual([Number(mine.earned), Number(mine.possible)], [1, 1]);
  assert.match(mine.questions[0].prompt, /\[\[picture:/, 'the text keeps its marker: the page draws the picture');
});
