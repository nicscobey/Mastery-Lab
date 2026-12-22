// R4: pinned class resources and the Syllabus tab (docs/resources-design.md §4;
// docs/review/syllabus.md). A syllabus is a draft only its teacher reads; once
// shown, every student of the class and nobody else. Its filled-in blocks are
// read live from the class's settings: the applied late policy, never a draft.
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
  s = await Session.open('syllabus');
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

const rejects = (promise, code) => assert.rejects(promise, (e) => (assert.equal(e.code, code, e.message), true));
const teacher = () => course.teacherId;
const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const syllabusOf = async (uid) => (await one(uid, 'select public.syllabus_of($1) as r', [courseId])).r;

test('pinning a resource: only its teacher; it stays pinned at the same time; unpinning clears it', async () => {
  const { id } = await one(teacher(), "select public.new_resource($1, null, null, 'Supply list') as id", [courseId]);
  await rejects(s.as(student, 'select public.set_resource_pinned($1, true)', [id]), '42501');
  await rejects(s.as(other, 'select public.set_resource_pinned($1, true)', [id]), '42501');
  await s.as(teacher(), 'select public.set_resource_pinned($1, true)', [id]);
  const [{ pinned_at: first }] = await s.owner('select pinned_at from public.resources where id = $1', [id]);
  assert.ok(first);
  await s.as(teacher(), 'select public.set_resource_pinned($1, true)', [id]);
  assert.deepEqual((await s.owner('select pinned_at from public.resources where id = $1', [id]))[0].pinned_at, first);
  // Pinned doesn't mean visible: a pinned draft stays hidden from students.
  assert.equal((await s.as(student, 'select id from public.resources where id = $1', [id])).length, 0);
  await s.as(teacher(), 'select public.set_resource_pinned($1, false)', [id]);
  assert.equal((await s.owner('select pinned_at from public.resources where id = $1', [id]))[0].pinned_at, null);
});

test('a class with no syllabus: its teacher gets the defaults; a student gets nothing; others are refused', async () => {
  const r = await syllabusOf(teacher());
  assert.equal(r.id, null);
  assert.equal(r.body_html, '');
  assert.equal(r.visible, false);
  assert.deepEqual([r.show_grading, r.show_late, r.show_units], [true, true, false]);
  assert.equal(await syllabusOf(student), null);
  await rejects(syllabusOf(outsider), '42501');
  await rejects(syllabusOf(other), '42501');
  assert.equal((await s.owner('select count(*)::int as n from public.course_syllabi where course_id = $1', [courseId]))[0].n, 0, 'reading makes no row');
});

test('saving and showing: only the teacher; students read it once shown, and only in their class', async () => {
  await rejects(s.as(student, "select public.save_syllabus($1, '<p>Mine</p>', 'Mine')", [courseId]), '42501');
  await rejects(s.as(other, "select public.save_syllabus($1, '<p>Mine</p>', 'Mine')", [courseId]), '42501');
  await rejects(s.as(other, 'select public.set_syllabus_options($1, true, null, null, null)', [courseId]), '42501');
  await s.as(teacher(), "select public.save_syllabus($1, '<h2>Welcome</h2><p>Bring a pencil.</p>', 'Welcome Bring a pencil.')", [courseId]);
  await rejects(s.as(teacher(), 'select public.save_syllabus($1, null, null)', [courseId]), '22023');
  assert.equal((await syllabusOf(teacher())).body_html, '<h2>Welcome</h2><p>Bring a pencil.</p>');
  assert.equal(await syllabusOf(student), null, 'a draft');
  assert.equal((await s.as(student, 'select id from public.course_syllabi')).length, 0);

  await s.as(teacher(), 'select public.set_syllabus_options($1, true, null, null, true)', [courseId]);
  const seen = await syllabusOf(student);
  assert.equal(seen.body_html, '<h2>Welcome</h2><p>Bring a pencil.</p>');
  assert.deepEqual([seen.show_grading, seen.show_late, seen.show_units], [true, true, true], 'null kept the others');
  assert.equal((await s.as(student, 'select id from public.course_syllabi')).length, 1);
  assert.equal((await s.as(outsider, 'select id from public.course_syllabi')).length, 0);
  assert.equal((await s.as(other, 'select id from public.course_syllabi')).length, 0);

  // A student removed from the class can't read it; back again, they can.
  await s.as(teacher(), 'select public.remove_student($1, $2)', [course.classId, student]);
  await rejects(syllabusOf(student), '42501');
  await s.as(teacher(), 'select public.restore_student($1, $2)', [course.classId, student]);
  assert.ok(await syllabusOf(student));

  await s.as(teacher(), 'select public.set_syllabus_options($1, false, null, null, null)', [courseId]);
  assert.equal(await syllabusOf(student), null, 'back to draft');
});

test('the filled-in blocks are live: categories and weights, the applied late policy (never a draft), the units', async () => {
  await s.as(teacher(), 'select public.set_syllabus_options($1, true, null, null, true)', [courseId]);
  await s.as(teacher(), 'select public.save_gradebook_categories($1, true, $2::jsonb, $3::jsonb)', [
    courseId,
    JSON.stringify([{ id: null, name: 'Tests', weight: 60 }, { id: null, name: 'Labs', weight: 40 }]),
    '{}',
  ]);
  await s.as(teacher(), "select public.create_unit($1, 'Moles')", [courseId]);
  let r = await syllabusOf(student);
  assert.equal(r.weighted, true);
  assert.deepEqual(r.categories.map((c) => [c.name, Number(c.weight)]), [['Tests', 60], ['Labs', 40]]);
  assert.ok(r.units.includes('Moles'));
  assert.equal(r.late, null, 'no policy applied yet');

  const policy = { missing_on: true, missing_percent: 50, late_on: true, late_percent: 10, late_interval: 'day', lowest_percent: 0 };
  await s.as(teacher(), 'select public.save_late_policy_draft($1, $2::jsonb)', [courseId, JSON.stringify(policy)]);
  assert.equal((await syllabusOf(student)).late, null, 'a draft policy never shows');
  await s.as(teacher(), 'select public.apply_late_policy($1)', [courseId]);
  r = await syllabusOf(student);
  assert.equal(r.late.late_on, true);
  assert.equal(Number(r.late.late_percent), 10);
  assert.equal(Number(r.late.missing_percent), 50);
});

test('files in the syllabus follow it: hidden while a draft, readable once shown', async () => {
  const sha = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const path = `${teacher()}/${sha}`;
  await s.as(teacher(), `insert into storage.objects (bucket_id, name, metadata) values ('content-files', $1, '{"size": 100, "mimetype": "application/pdf"}')`, [path]);
  const fileId = (await one(teacher(), "select public.register_content_file($1, 'Safety contract.pdf', null, null) as id", [sha])).id;
  const canOpen = async (uid) => (await s.as(uid, `select name from storage.objects where bucket_id = 'content-files' and name = $1`, [path])).length === 1;
  await s.as(teacher(), 'select public.set_syllabus_options($1, false, null, null, null)', [courseId]);
  await s.as(teacher(), `select public.save_syllabus($1, $2, 'Safety contract')`, [courseId, `<div data-file="${fileId}" data-name="Safety contract.pdf"></div>`]);
  const [use] = await s.owner("select item_kind from public.content_file_uses where file_id = $1", [fileId]);
  assert.equal(use.item_kind, 'syllabus');
  assert.equal(await canOpen(student), false, 'a draft');
  await s.as(teacher(), 'select public.set_syllabus_options($1, true, null, null, null)', [courseId]);
  assert.equal(await canOpen(student), true);
  assert.equal(await canOpen(outsider), false);
});
