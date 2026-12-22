// R2: files and pictures stored in STEMwise (docs/resources-design.md §3;
// docs/review/content-files.md). The private bucket and its 10 GB; a file's
// row made from what Storage recorded; the same file twice stored once; who
// can open a file (the item's own rules, tried as another teacher, a student
// in another class, a signed-out visitor); uses kept by the items' text,
// copies included; a file removed only when nothing uses it.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { buildCourse, createAdmin, createCourse, createTeacher, enrollStudent, newId } from './lib/fixtures.mjs';

let s;
let admin;
let course;
let student;
let outsider;
let other;
before(async () => {
  s = await Session.open('content-files');
  admin = await createAdmin(s);
  course = await buildCourse(s, admin);
  student = await enrollStudent(s, course.code, 'reader');
  const elsewhere = await buildCourse(s, admin);
  outsider = await enrollStudent(s, elsewhere.code, 'elsewhere');
  other = await createTeacher(s, admin);
});
after(async () => {
  await s.close();
});

const rejects = (promise, code, message) =>
  assert.rejects(promise, (e) => (assert.equal(e.code, code, e.message), !message || message.test(e.message)));
const teacher = () => course.teacherId;
const hash = () => [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('');
const put = (uid, name, { size = 1000, mime = 'application/pdf' } = {}) =>
  s.as(uid, `insert into storage.objects (bucket_id, name, metadata) values ('content-files', $1, jsonb_build_object('size', $2::bigint, 'mimetype', $3::text))`, [name, size, mime]);
const register = async (uid, sha, name = 'Lab sheet.pdf', w = null, h = null) =>
  (await s.as(uid, 'select public.register_content_file($1, $2, $3, $4) as id', [sha, name, w, h]))[0].id;
/** Uploads (as Storage would) and registers a file for the teacher. */
async function upload(uid, opts = {}) {
  const sha = hash();
  await put(uid, `${uid}/${sha}`, opts);
  return { sha, id: await register(uid, sha, opts.name), path: `${uid}/${sha}` };
}
const card = (id) => `<p>Read this.</p><div data-file="${id}" data-name="Lab sheet.pdf" data-bytes="1000" data-mime="application/pdf"></div>`;
const setReview = (reviewId, html) => s.owner('update public.reviews set instructions_html = $2 where id = $1', [reviewId, html]);
const uses = (fileId) => s.owner('select item_kind, item_id from public.content_file_uses where file_id = $1 order by item_kind', [fileId]);
const canRead = async (uid, path) =>
  (await s.as(uid, `select name from storage.objects where bucket_id = 'content-files' and name = $1`, [path])).length === 1;
const rowVisible = async (uid, id) => (await s.as(uid, 'select id from public.content_files where id = $1', [id])).length === 1;
async function anon(sql, params = []) {
  await s.begin();
  try {
    await s.query('set local role anon');
    return await s.query(sql, params);
  } finally {
    await s.rollback().catch(() => {});
  }
}

test('the bucket: private, 100 MB a file, no SVG or HTML; a teacher adds only to their own folder', async () => {
  const [bucket] = await s.owner(`select public, file_size_limit::bigint as size, allowed_mime_types as types from storage.buckets where id = 'content-files'`);
  assert.equal(bucket.public, false);
  assert.equal(Number(bucket.size), 104857600);
  assert.ok(bucket.types.includes('application/pdf'));
  assert.ok(!bucket.types.some((t) => /svg|html|javascript/.test(t)));
  await rejects(put(teacher(), `${other}/${hash()}`), '42501');
  await rejects(put(student, `${student}/${hash()}`), '42501');
  const { path } = await upload(teacher());
  assert.equal((await s.as(teacher(), `update storage.objects set name = name || 'x' where name = $1 returning id`, [path])).length, 0, "a file can't be swapped");
});

test("the row comes from what Storage recorded; the same file twice is one row; nothing without an upload", async () => {
  const sha = hash();
  await rejects(register(teacher(), sha), '22023', /didn't finish uploading/);
  await rejects(register(teacher(), 'not-a-hash'), '22023');
  await put(teacher(), `${teacher()}/${sha}`, { size: 4321, mime: 'text/csv' });
  const id = await register(teacher(), sha, 'data<1>/../x.csv');
  assert.equal(await register(teacher(), sha, 'again.csv'), id, 'same bytes, same file');
  const [row] = await s.owner('select name, mime, bytes::int, path from public.content_files where id = $1', [id]);
  assert.deepEqual(row, { name: 'data<1>..x.csv', mime: 'text/csv', bytes: 4321, path: `${teacher()}/${sha}` });
  await rejects(register(student, sha), '42501');
  // Another teacher's object under the same hash is theirs, not this teacher's.
  await rejects(register(other, sha), '22023');
});

test('who can open a file: its teacher, and whoever can see a practice that uses it; nobody else', async () => {
  const f = await upload(teacher());
  assert.equal(await canRead(teacher(), f.path), true);
  assert.equal(await canRead(student, f.path), false, 'not used anywhere yet');
  await setReview(course.reviewId, card(f.id));
  assert.deepEqual(await uses(f.id), [{ item_kind: 'review', item_id: course.reviewId }]);
  assert.equal(await canRead(student, f.path), true, 'the student assigned the practice');
  assert.equal(await rowVisible(student, f.id), true);
  assert.equal(await canRead(outsider, f.path), false, 'a student in another class');
  assert.equal(await rowVisible(outsider, f.id), false);
  assert.equal(await canRead(other, f.path), false, 'another teacher');
  assert.equal(await rowVisible(other, f.id), false);
  assert.deepEqual(await anon(`select name from storage.objects where bucket_id = 'content-files'`), [], 'signed out');
  await assert.rejects(anon('select id from public.content_files'), (e) => e.code === '42501', 'signed out: refused');
  // Taken out of the instructions: the student can't open it any more.
  await setReview(course.reviewId, '<p>Read this.</p>');
  assert.deepEqual(await uses(f.id), []);
  assert.equal(await canRead(student, f.path), false);
});

test("assessments: students in an assigned period while it isn't archived; another teacher's file id gives nothing", async () => {
  const t = teacher();
  const c = await createCourse(s, t, 'Chem files', ['P1']);
  const reader = await enrollStudent(s, c.periods[0].code, 'tester');
  const [{ id: testId }] = await s.as(t, "select public.create_test($1, null, 'Quiz', 'quiz') as id", [c.courseId]);
  await s.as(t, "select public.create_test_question($1, null, 'Q', array['Right','Wrong 1','Wrong 2','Wrong 3'], 1, null, 1)", [testId]);
  await s.as(t, 'select public.publish_test($1)', [testId]);
  const f = await upload(t);
  const theirs = await upload(other);
  await s.owner('update public.assessments set instructions_html = $2 where id = $1', [testId, card(f.id) + card(theirs.id)]);
  assert.deepEqual(await uses(f.id), [{ item_kind: 'assessment', item_id: testId }]);
  assert.deepEqual(await uses(theirs.id), [], "another teacher's file isn't used by pasting its id");
  assert.equal(await canRead(reader, f.path), false, 'not assigned yet');
  await s.as(t, `select public.assign_test($1, $2, now() - interval '1 hour', now() + interval '1 day', true, '{}', 'after_close', false)`, [testId, c.periods[0].id]);
  assert.equal(await canRead(reader, f.path), true);
  assert.equal(await canRead(reader, theirs.path), false);
  await s.owner('update public.assessments set archived_at = now() where id = $1', [testId]);
  assert.equal(await canRead(reader, f.path), false, 'archived');
  assert.equal(await canRead(t, f.path), true, 'its teacher, always');
});

test('copies (duplicate, next school year) use the same stored file; removed only when nothing uses it', async () => {
  const f = await upload(teacher());
  await setReview(course.reviewId, card(f.id));
  // Duplicate the practice (copying a class to next year copies the same way: a new row with the same text).
  const [{ id: copy }] = await s.as(teacher(), 'select public.duplicate_review($1) as id', [course.reviewId]);
  assert.equal((await uses(f.id)).length, 2);
  const forget = () => s.as(teacher(), 'select public.forget_content_file($1) as path', [f.id]);
  const remove = () => s.as(teacher(), `delete from storage.objects where bucket_id = 'content-files' and name = $1 returning name`, [f.path]);
  await rejects(forget(), '22023', /still used/);
  assert.deepEqual(await remove(), [], 'the object stays while used');
  await setReview(course.reviewId, '<p>No file.</p>');
  await rejects(forget(), '22023');
  await setReview(copy, '');
  assert.deepEqual(await uses(f.id), []);
  await rejects(s.as(other, 'select public.forget_content_file($1)', [f.id]), '42501');
  assert.equal((await forget())[0].path, f.path);
  assert.deepEqual(await s.as(other, `delete from storage.objects where bucket_id = 'content-files' and name = $1 returning name`, [f.path]), [], 'not by another teacher');
  assert.equal((await remove()).length, 1);
});

test('the meter counts files and question pictures; a teacher at 10 GB can add no more', async () => {
  const t = await createTeacher(s, admin);
  const meter = async () => (await s.as(t, 'select public.my_storage() as m', []))[0].m;
  assert.deepEqual(await meter(), { used: 0, limit: 10737418240 });
  await upload(t, { size: 2000 });
  await s.owner(`insert into storage.objects (bucket_id, name, metadata) values ('question-pictures', $1, '{"size": 500}')`, [`${t}/${newId()}.webp`]);
  assert.equal((await meter()).used, 2500);
  await s.owner(`insert into storage.objects (bucket_id, name, metadata) values ('content-files', $1, '{"size": 10737418240}')`, [`${t}/${hash()}`]);
  await rejects(put(t, `${t}/${hash()}`), '42501');
  await rejects(s.as(student, 'select public.my_storage()'), '42501');
});
