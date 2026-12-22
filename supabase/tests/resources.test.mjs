// R3: resources in units (docs/resources-design.md §4; docs/review/resources.md).
// A draft only its teacher reads; once shown, every student in its class
// (any period of the course) and nobody else. Links to other items of the
// same class only. Files in it follow it. Duplicate is a draft copy; Remove
// takes it off every item.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { buildCourse, createAdmin, createTeacher, enrollStudent } from './lib/fixtures.mjs';

let s;
let admin;
let course;
let student;
let outsider;
let other;
let courseId;
before(async () => {
  s = await Session.open('resources');
  admin = await createAdmin(s);
  course = await buildCourse(s, admin);
  student = await enrollStudent(s, course.code, 'reader');
  const elsewhere = await buildCourse(s, admin);
  outsider = await enrollStudent(s, elsewhere.code, 'elsewhere');
  other = await createTeacher(s, admin);
  [{ course_id: courseId }] = await s.owner('select course_id from public.activities where review_id = $1', [course.reviewId]);
});
after(async () => {
  await s.close();
});

const rejects = (promise, code, message) =>
  assert.rejects(promise, (e) => (assert.equal(e.code, code, e.message), !message || message.test(e.message)));
const teacher = () => course.teacherId;
const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const newResource = async (title = 'Molar mass notes', uid = teacher(), cid = courseId) =>
  (await one(uid, 'select public.new_resource($1, null, null, $2) as id', [cid, title])).id;
const reads = async (uid, id) => (await s.as(uid, 'select id from public.resources where id = $1', [id])).length === 1;
async function anon(sql, params = []) {
  await s.begin();
  try {
    await s.query('set local role anon');
    return await s.query(sql, params);
  } finally {
    await s.rollback().catch(() => {});
  }
}

test('a new resource is a draft item at the end of its unit; only its teacher changes it', async () => {
  const id = await newResource();
  const [act] = await s.owner('select kind, position, (select max(position) from public.activities where course_id = $2 and unit_id is null) as last from public.activities where resource_id = $1', [id, courseId]);
  assert.equal(act.kind, 'resource');
  assert.equal(act.position, act.last);
  const [r] = await s.owner('select title, visible, body_html from public.resources where id = $1', [id]);
  assert.deepEqual(r, { title: 'Molar mass notes', visible: false, body_html: '' });
  await rejects(newResource('   '), '22023');
  await rejects(newResource('x', other), '42501');
  await rejects(newResource('x', student), '42501');
  await rejects(s.as(other, 'select public.save_resource($1, $2, null, null)', [id, 'Mine now']), '42501');
  await rejects(s.as(student, 'select public.set_resource_visible($1, true)', [id]), '42501');
  await s.as(teacher(), 'select public.save_resource($1, $2, $3, $4)', [id, '  Molar mass  ', '<h2>Molar mass</h2><p>Add the masses.</p>', 'Molar mass\nAdd the masses.']);
  const [saved] = await s.owner('select title, body_html, body_text from public.resources where id = $1', [id]);
  assert.deepEqual(saved, { title: 'Molar mass', body_html: '<h2>Molar mass</h2><p>Add the masses.</p>', body_text: 'Molar mass\nAdd the masses.' });
  // Title only: the text stays.
  await s.as(teacher(), 'select public.save_resource($1, $2, null, null)', [id, 'Molar mass notes']);
  assert.equal((await s.owner('select body_text from public.resources where id = $1', [id]))[0].body_text, 'Molar mass\nAdd the masses.');
});

test('who reads it: its teacher; students in its class once shown; never another class, another teacher or signed out', async () => {
  const id = await newResource('Study guide');
  assert.equal(await reads(teacher(), id), true);
  assert.equal(await reads(student, id), false, 'a draft');
  await s.as(teacher(), 'select public.set_resource_visible($1, true)', [id]);
  assert.equal(await reads(student, id), true);
  assert.equal(await reads(outsider, id), false, 'a student in another class');
  assert.equal(await reads(other, id), false, 'another teacher');
  await assert.rejects(anon('select id from public.resources'), (e) => e.code === '42501');
  // A student who leaves the class can't read it any more.
  await s.as(teacher(), 'select public.remove_student($1, $2)', [course.classId, student]);
  assert.equal(await reads(student, id), false, 'removed from the class');
  await s.as(teacher(), 'select public.restore_student($1, $2)', [course.classId, student]);
  await s.as(teacher(), 'select public.set_resource_visible($1, false)', [id]);
  assert.equal(await reads(student, id), false, 'back to draft');
});

test("links: only the teacher's own items in the same class, never another resource; students see them with the resource", async () => {
  const id = await newResource('Before the quiz');
  const [{ id: practiceAct }] = await s.owner('select id from public.activities where review_id = $1', [course.reviewId]);
  const elsewhere = await buildCourse(s, admin);
  const [{ id: foreignAct }] = await s.owner('select id from public.activities where review_id = $1', [elsewhere.reviewId]);
  const [{ id: selfAct }] = await s.owner('select id from public.activities where resource_id = $1', [id]);
  const link = (ids, uid = teacher()) => s.as(uid, 'select public.set_resource_links($1, $2::uuid[])', [id, ids]);
  await rejects(link([foreignAct]), '22023', /in this class/);
  await rejects(link([selfAct]), '22023');
  await rejects(link([practiceAct], other), '42501');
  await link([practiceAct, practiceAct]);
  const links = (uid) => s.as(uid, 'select activity_id from public.resource_links where resource_id = $1', [id]);
  assert.deepEqual(await links(teacher()), [{ activity_id: practiceAct }]);
  assert.deepEqual(await links(student), [], 'a draft: its links are hidden too');
  await s.as(teacher(), 'select public.set_resource_visible($1, true)', [id]);
  assert.deepEqual(await links(student), [{ activity_id: practiceAct }]);
  assert.deepEqual(await links(outsider), []);
  await link([]);
  assert.deepEqual(await links(teacher()), []);
});

test('files in a resource follow it: hidden while a draft, readable once shown', async () => {
  const sha = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const path = `${teacher()}/${sha}`;
  await s.as(teacher(), `insert into storage.objects (bucket_id, name, metadata) values ('content-files', $1, '{"size": 100, "mimetype": "application/pdf"}')`, [path]);
  const fileId = (await one(teacher(), "select public.register_content_file($1, 'Guide.pdf', null, null) as id", [sha])).id;
  const id = await newResource('With a file');
  await s.as(teacher(), 'select public.save_resource($1, null, $2, $3)', [id, `<div data-file="${fileId}" data-name="Guide.pdf" data-bytes="100" data-mime="application/pdf"></div>`, 'Guide.pdf']);
  const canOpen = async (uid) => (await s.as(uid, `select name from storage.objects where bucket_id = 'content-files' and name = $1`, [path])).length === 1;
  assert.equal(await canOpen(student), false, 'a draft');
  await s.as(teacher(), 'select public.set_resource_visible($1, true)', [id]);
  assert.equal(await canOpen(student), true);
  assert.equal(await canOpen(outsider), false);
  // Removed: the file is no longer used, and the student can't open it.
  await s.as(teacher(), 'select public.remove_resource($1)', [id]);
  assert.equal(await canOpen(student), false);
  assert.deepEqual(await s.owner('select * from public.content_file_uses where file_id = $1', [fileId]), []);
});

test('duplicate is a draft copy right after it; remove takes it off every item and keeps the order tidy', async () => {
  const id = await newResource('Lab safety');
  await s.as(teacher(), 'select public.save_resource($1, null, $2, $3)', [id, '<p>Goggles on.</p>', 'Goggles on.']);
  await s.as(teacher(), 'select public.set_resource_visible($1, true)', [id]);
  const [{ id: practiceAct }] = await s.owner('select id from public.activities where review_id = $1', [course.reviewId]);
  await s.as(teacher(), 'select public.set_resource_links($1, $2::uuid[])', [id, [practiceAct]]);
  const copy = (await one(teacher(), 'select public.duplicate_resource($1) as id', [id])).id;
  const [c] = await s.owner('select title, visible, body_html from public.resources where id = $1', [copy]);
  assert.deepEqual(c, { title: 'Copy of Lab safety', visible: false, body_html: '<p>Goggles on.</p>' });
  const pos = async (rid) => (await s.owner('select position from public.activities where resource_id = $1', [rid]))[0].position;
  assert.equal(await pos(copy), (await pos(id)) + 1);
  await rejects(s.as(other, 'select public.remove_resource($1)', [id]), '42501');
  await s.as(teacher(), 'select public.remove_resource($1)', [id]);
  assert.deepEqual(await s.owner('select * from public.resource_links where resource_id = $1', [id]), []);
  const positions = (await s.owner('select position from public.activities where course_id = $1 and unit_id is null order by position', [courseId])).map((r) => r.position);
  assert.deepEqual(positions, positions.map((_, i) => i + 1), 'no gaps');
});
