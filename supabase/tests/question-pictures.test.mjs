// Pictures in questions (docs/number-and-picture-questions-design.md, Part 2;
// queue P1): the private bucket, who can see a picture (as the student), the
// freeze, copies, and files removed only when nothing uses them.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { answer, buildCourse, createAdmin, createTeacher, dealCard, enrollStudent, newId, startAttempt } from './lib/fixtures.mjs';

let s;
let admin;
let course;
let student;
let outsider;
let other;
before(async () => {
  s = await Session.open('question-pictures');
  admin = await createAdmin(s);
  course = await buildCourse(s, admin, { questionsPerObjective: 10 });
  student = await enrollStudent(s, course.code, 'pictured');
  const elsewhere = await buildCourse(s, admin, { questionsPerObjective: 10 });
  outsider = await enrollStudent(s, elsewhere.code, 'elsewhere');
  other = await createTeacher(s, admin);
});
after(async () => {
  await s.close();
});

const rejects = (promise, code) => assert.rejects(promise, (e) => (assert.equal(e.code, code, e.message), true));
const marker = (id) => `[[picture:${id}]]`;
const teacher = () => course.teacherId;
const questions = () => course.objectives[0].questionIds;
const put = (uid, name, size = 1000) =>
  s.as(uid, `insert into storage.objects (bucket_id, name, metadata) values ('question-pictures', $1, jsonb_build_object('size', $2::int))`, [name, size]);
const files = (uid) => s.as(uid, `select name from storage.objects where bucket_id = 'question-pictures' order by name`).then((r) => r.map((x) => x.name));
const pictureRows = (uid, questionId) =>
  s.as(uid, 'select id, place, path, alt_text from public.question_pictures where question_id = $1 order by place, id', [questionId]);

/** Rewrites a question's text with pictures: the prompt gets one, the explanation another. */
async function withPictures(questionId, promptFile, explanationFile, alt = 'A beaker of blue liquid') {
  const p = newId();
  const e = newId();
  await s.as(teacher(), `select public.update_question($1, (select objective_id from public.questions where id = $1), $2,
      array['Right', 'Wrong 1', 'Wrong 2', 'Wrong 3'], 1, $3, true)`, [questionId, `What is shown?\n${marker(p)}\nPick one.`, `Because.\n${marker(e)}`]);
  await s.as(teacher(), 'select public.set_question_pictures($1, $2)', [questionId, JSON.stringify([
    { id: p, path: promptFile, width: 800, height: 600, alt },
    { id: e, path: explanationFile, width: 400, height: 300, alt: '' },
  ])]);
  return { p, e };
}

test('the bucket: private, pictures only; a teacher adds only to their own folder and never replaces a file', async () => {
  const [bucket] = await s.owner(`select public, file_size_limit::int as size, allowed_mime_types as types from storage.buckets where id = 'question-pictures'`);
  assert.deepEqual(bucket, { public: false, size: 2097152, types: ['image/webp', 'image/jpeg'] });
  await rejects(put(teacher(), `${other}/${newId()}.webp`), '42501');
  await rejects(put(student, `${student}/${newId()}.webp`), '42501');
  const mine = `${teacher()}/${newId()}.webp`;
  await put(teacher(), mine);
  assert.ok((await files(teacher())).includes(mine));
  assert.deepEqual(await files(other), []);
  assert.deepEqual(await files(student), [], 'a student lists nothing');
  assert.equal((await s.as(teacher(), `update storage.objects set name = name || 'x' where name = $1 returning id`, [mine])).length, 0, "a file can't be swapped");
});

test('a teacher sets a question\'s pictures: every marker needs its picture, every picture its marker, files their own', async () => {
  const q = questions()[0];
  const file = `${teacher()}/${newId()}.webp`;
  await put(teacher(), file);
  const id = newId();
  const set = (pics, uid = teacher()) => s.as(uid, 'select public.set_question_pictures($1, $2) as r', [q, JSON.stringify(pics)]);
  await s.as(teacher(), `select public.update_question($1, (select objective_id from public.questions where id = $1), $2,
      array['Right', 'Wrong 1', 'Wrong 2', 'Wrong 3'], 1, 'Explanation', true)`, [q, `Look:\r\n${marker(id)}\r\nWhat is it?`]);
  await rejects(set([]), '22023'); // the marker has no picture
  await rejects(set([{ id, path: `${teacher()}/${newId()}.webp`, width: 10, height: 10, alt: '' }]), '22023'); // not uploaded
  const theirs = `${other}/${newId()}.webp`;
  await s.owner(`insert into storage.objects (bucket_id, name, metadata) values ('question-pictures', $1, '{"size": 10}')`, [theirs]);
  await rejects(set([{ id, path: theirs, width: 10, height: 10, alt: '' }]), '22023'); // someone else's file
  await rejects(set([{ id, path: file, width: 10, height: 10, alt: '' }, { id: newId(), path: file, width: 10, height: 10, alt: '' }]), '22023'); // no marker
  await rejects(set([{ id, path: file, width: 10, height: 10, alt: '' }], other), '42501');
  await rejects(set([{ id, path: file, width: 0, height: 10, alt: '' }]), '22023');
  assert.deepEqual((await set([{ id, path: file, width: 640, height: 480, alt: '  A flask  ' }]))[0].r, []);
  assert.deepEqual(await pictureRows(teacher(), q), [{ id, place: 'prompt', path: file, alt_text: 'A flask' }]);
  const [{ bytes }] = await s.owner('select bytes from public.question_pictures where id = $1', [id]);
  assert.equal(bytes, 1000, 'the size is the stored file\'s, not what the page says');
});

test('as the student: a picture once the question is dealt; an explanation picture only after answering; nothing of other classes', async () => {
  const promptFile = `${teacher()}/${newId()}.webp`;
  const explanationFile = `${teacher()}/${newId()}.webp`;
  await put(teacher(), promptFile);
  await put(teacher(), explanationFile);
  for (const q of questions().slice(1)) await withPictures(q, promptFile, explanationFile);

  assert.deepEqual(await s.as(student, 'select id from public.question_pictures'), [], 'nothing before a question is dealt');
  assert.deepEqual(await files(student), []);

  const attempt = await startAttempt(s, student, course.assignmentId);
  // The card doesn't say which question it is (students never get ids they
  // don't need): look it up, and skip the first question, whose picture an
  // earlier test set.
  const questionOf = async (itemId) =>
    (await s.owner('select question_id as q from public.attempt_items where id = $1', [itemId]))[0].q;
  let card = await dealCard(s, student, attempt.attempt_id);
  let q = await questionOf(card.item_id);
  // If the first question came up, the student answered it, so its own
  // picture is rightly theirs to see too.
  let first = { rows: [], files: [] };
  while (q === questions()[0]) {
    await answer(s, student, card.item_id, true);
    const rows = await s.owner('select question_id, place, path from public.question_pictures where question_id = $1', [q]);
    first = { rows: rows.map((r) => ({ question_id: r.question_id, place: r.place })), files: rows.map((r) => r.path) };
    card = await dealCard(s, student, attempt.attempt_id);
    q = await questionOf(card.item_id);
  }
  const byQuestion = (a, b) => `${a.question_id}${a.place}`.localeCompare(`${b.question_id}${b.place}`);
  const seen = await s.as(student, 'select question_id, place from public.question_pictures');
  assert.deepEqual(seen.sort(byQuestion), [{ question_id: q, place: 'prompt' }, ...first.rows].sort(byQuestion), 'the dealt question\'s picture, not its explanation\'s');
  assert.deepEqual(await files(student), [promptFile, ...first.files].sort());
  const link = await s.as(student, `select name from storage.objects where bucket_id = 'question-pictures' and name = $1`, [explanationFile]);
  assert.equal(link.length, 0, 'no link to the explanation picture yet');

  await answer(s, student, card.item_id, false);
  const places = (await s.as(student, 'select place from public.question_pictures where question_id = $1 order by place', [q])).map((r) => r.place);
  assert.deepEqual(places, ['explanation', 'prompt']);
  assert.deepEqual(await files(student), [explanationFile, promptFile, ...first.files].sort());

  assert.deepEqual(await s.as(outsider, 'select id from public.question_pictures'), []);
  assert.deepEqual(await files(outsider), []);
  assert.deepEqual(await s.as(other, 'select id from public.question_pictures'), []);
  assert.deepEqual((await files(other)).filter((f) => f.startsWith(teacher())), [], 'another teacher sees only their own folder');
  await rejects(s.as(student, `insert into public.question_pictures (question_id, id, teacher_id, place, path, width, height, bytes)
      values ($1, $2, $3, 'prompt', 'x', 1, 1, 1)`, [q, newId(), student]), '42501');
});

test('an issued question\'s pictures are frozen; a revised copy has the same pictures and files', async () => {
  // The question dealt with both its pictures (not the first question, which
  // the student may also have answered, with its one picture).
  const [{ q }] = await s.owner(
    `select ai.question_id as q from public.attempt_items ai
      where ai.student_id = $1
        and (select count(*) from public.question_pictures p where p.question_id = ai.question_id) = 2
      limit 1`,
    [student],
  );
  const rows = await s.owner('select id, path, width, height, alt_text as alt from public.question_pictures where question_id = $1 order by id', [q]);
  assert.equal(rows.length, 2);
  const same = rows.map((r) => ({ id: r.id, path: r.path, width: r.width, height: r.height, alt: r.alt }));
  assert.deepEqual((await s.as(teacher(), 'select public.set_question_pictures($1, $2) as r', [q, JSON.stringify(same)]))[0].r, []);
  await rejects(s.as(teacher(), 'select public.set_question_pictures($1, $2)', [q, JSON.stringify(same.map((p) => ({ ...p, alt: 'Changed' })))]), '55000');

  const [{ copy }] = await s.as(teacher(), 'select public.duplicate_question($1) as copy', [q]);
  const copied = await s.owner('select id, path, place from public.question_pictures where question_id = $1 order by id', [copy]);
  assert.deepEqual(copied.map((r) => [r.id, r.path]), rows.map((r) => [r.id, r.path]));
  assert.deepEqual(await s.as(student, 'select id from public.question_pictures where question_id = $1', [copy]), [], 'a copy nobody was dealt stays hidden');
});

test('a file is removed only when nothing uses it, and only by its teacher', async () => {
  // One nobody has been dealt (a dealt question can't be edited).
  const [{ q }] = await s.owner(
    'select id as q from public.questions where id = any($1) and first_issued_at is null and id <> $2 order by id desc limit 1',
    [questions(), questions()[0]],
  );
  const file = `${teacher()}/${newId()}.webp`;
  await put(teacher(), file);
  await withPictures(q, file, file);
  const removed = () => s.as(teacher(), `delete from storage.objects where bucket_id = 'question-pictures' and name = $1 returning name`, [file]);
  assert.equal((await removed()).length, 0, 'in use: stays');
  // Another question uses it too (a copy), so taking it off one keeps it.
  const [{ copy }] = await s.as(teacher(), 'select public.duplicate_question($1) as copy', [q]);
  await s.as(teacher(), `select public.update_question($1, (select objective_id from public.questions where id = $1), 'No pictures now',
      array['Right', 'Wrong 1', 'Wrong 2', 'Wrong 3'], 1, 'Plain', true)`, [copy]);
  assert.deepEqual((await s.as(teacher(), 'select public.set_question_pictures($1, $2) as r', [copy, '[]']))[0].r, []);
  assert.equal((await removed()).length, 0);
  const [{ issued }] = await s.owner('select first_issued_at is not null as issued from public.questions where id = $1', [q]);
  if (!issued) {
    await s.as(teacher(), `select public.update_question($1, (select objective_id from public.questions where id = $1), 'None',
        array['Right', 'Wrong 1', 'Wrong 2', 'Wrong 3'], 1, 'Plain', true)`, [q]);
    assert.deepEqual((await s.as(teacher(), 'select public.set_question_pictures($1, $2) as r', [q, '[]']))[0].r, [file], 'now unused: the page removes it');
    assert.equal((await s.as(other, `delete from storage.objects where name = $1 returning name`, [file])).length, 0, 'not by another teacher');
    assert.equal((await removed()).length, 1);
  }
});

test('a teacher with 1 GB of pictures is told no more fit', async () => {
  const full = await createTeacher(s, admin);
  await s.owner(`insert into storage.objects (bucket_id, name, metadata) values ('question-pictures', $1, '{"size": 1073741824}')`, [`${full}/${newId()}.webp`]);
  await rejects(put(full, `${full}/${newId()}.webp`), '42501');
});
