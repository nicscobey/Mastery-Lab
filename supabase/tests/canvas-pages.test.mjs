// R5: Canvas pages, assignments, the syllabus and files come over
// (docs/resources-design.md §6; docs/review/canvas-pages.md). Pages are made
// empty, then filled once everything has an address; all of it a draft; a
// second import leaves what's there alone; only the import's own teacher, with
// their own files.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { asClassMaker, createAdmin, createTeacher, createUser, enrollStudent } from './lib/fixtures.mjs';

let s;
let admin;
let teacher;
let other;
let student;
before(async () => {
  s = await Session.open('canvas-pages');
  admin = await createAdmin(s);
  teacher = await createTeacher(s, admin);
  other = await createTeacher(s, admin);
  student = await createUser(s, 'student');
});
after(async () => {
  await s.close();
});

const rejects = (promise, code) => assert.rejects(promise, (e) => (assert.equal(e.code, code, e.message), true));
const newCourse = async (uid = teacher) =>
  (await asClassMaker(s, uid, `select public.create_course('Kitchen', 'chemistry', '2026-27', array['Period 1']) as id`))[0].id;
const unit = (id, title) => ({ kind: 'unit', source_id: id, title, unit_source_id: null, include: true, target: null, questions: 0, content: {}, notes: [], skipped: [] });
const page = (id, title, role, unitId, html, extra = {}) => ({
  kind: 'page', source_id: id, title, unit_source_id: unitId, include: true, target: null, questions: 0,
  content: { role, html, files: [], slug: id }, notes: [], skipped: [], ...extra,
});
const items = () => [
  unit('m1', 'Bread'),
  page('pg1', 'Bread notes', 'page', 'm1', '<p>Knead it.</p>'),
  page('pg0', 'Start here', 'front', null, '<p>Welcome.</p>'),
  page('syllabus', 'Syllabus', 'syllabus', null, '<p>Bring an apron.</p>'),
  page('files:class', 'Class files', 'files', null, ''),
  page('as1', 'Bake a loaf', 'assignment', null, '<p>Bake one.</p>', { notes: [{ code: 'needs-hand-in' }] }),
];

const start = async (courseId, uid = teacher) => (await s.as(uid, 'select public.start_course_import($1, $2) as id', [courseId, 'x.imscc']))[0].id;
const claim = async (id, uid = teacher) => (await s.as(uid, 'select public.claim_course_import($1) as c', [id]))[0].c;
async function staged(courseId, list = items(), uid = teacher) {
  const id = await start(courseId, uid);
  await s.as(uid, 'select public.course_import_uploaded($1)', [id]);
  const { token } = await claim(id, uid);
  await s.as(uid, 'select public.stage_course_import($1, $2, $3, true, true, $4)', [
    id, token, JSON.stringify(list), JSON.stringify({ id: '77', title: 'Kitchen', contents: { pages: [] } }),
  ]);
  return id;
}
const rows = (id) => s.as(teacher, 'select * from public.course_import_items where import_id = $1 order by position', [id]);
/** Makes everything (units first, then pages), returns the job's token. */
async function make(id) {
  await s.as(teacher, 'select public.begin_course_import($1)', [id]);
  const { token } = await claim(id);
  const all = await rows(id);
  for (const item of all.filter((r) => r.kind !== 'page' && r.status === 'waiting')) {
    await s.as(teacher, 'select public.import_course_item($1, $2, $3)', [id, token, item.id]);
  }
  for (const item of all.filter((r) => r.kind === 'page' && r.status === 'waiting')) {
    await s.as(teacher, 'select public.import_course_page($1, $2, $3)', [id, token, item.id]);
  }
  return token;
}
const fill = (id, token, itemId, html, notes = [], uid = teacher) =>
  s.as(uid, 'select public.fill_course_page($1, $2, $3, $4, $5, $6)', [id, token, itemId, html, html.replace(/<[^>]+>/g, ''), JSON.stringify(notes)]);
async function fillAll(id, token) {
  for (const r of await rows(id)) {
    if (r.kind === 'page' && r.status === 'imported' && r.content.html !== undefined) await fill(id, token, r.id, r.content.html || '<p>Files</p>');
  }
  await s.as(teacher, 'select public.finish_course_import($1, $2)', [id, token]);
  return Object.fromEntries((await rows(id)).map((r) => [r.source_id, r]));
}

test('pages become draft resources in their units; the front page and class files are pinned; the syllabus fills its tab', async () => {
  const course = await newCourse();
  const id = await staged(course);
  const token = await make(id);

  // Not done until every page has its text.
  await rejects(s.as(teacher, 'select public.finish_course_import($1, $2)', [id, token]), '55000');
  const made = await fillAll(id, token);
  assert.ok(Object.values(made).every((r) => r.status === 'imported'), JSON.stringify(Object.values(made).map((r) => [r.source_id, r.status])));
  assert.ok(Object.values(made).every((r) => JSON.stringify(r.content) === '{}'), 'what was read is cleared');

  const [bread] = await s.owner('select id from public.units where course_id = $1 and title = $2', [course, 'Bread']);
  const res = await s.owner(
    `select r.id, r.title, r.body_html, r.visible, r.pinned_at is not null as pinned, a.unit_id
       from public.resources r join public.activities a on a.resource_id = r.id
      where a.course_id = $1 order by r.title`,
    [course],
  );
  assert.deepEqual(
    res.map((r) => [r.title, r.visible, r.pinned, r.unit_id === bread.id]),
    [['Bake a loaf', false, false, false], ['Bread notes', false, false, true], ['Class files', false, true, false], ['Start here', false, true, false]],
  );
  assert.equal(res.find((r) => r.title === 'Bread notes').body_html, '<p>Knead it.</p>');
  assert.equal(made['pg1'].result_kind, 'resource');
  assert.ok(codes(made['as1']).includes('needs-hand-in'));

  const [syl] = await s.owner('select body_html, visible from public.course_syllabi where course_id = $1', [course]);
  assert.deepEqual([syl.body_html, syl.visible], ['<p>Bring an apron.</p>', false]);
  assert.equal(made['syllabus'].result_kind, 'syllabus');

  const links = await s.owner(`select kind, source_id from public.canvas_links where course_id = $1 and kind in ('resource', 'syllabus') order by source_id`, [course]);
  assert.deepEqual(links.map((l) => `${l.kind}:${l.source_id}`), ['resource:as1', 'resource:files:class', 'resource:pg0', 'resource:pg1', 'syllabus:syllabus']);

  // A student in the class sees none of it: drafts.
  const [{ code }] = await s.owner('select j.code from public.class_join_codes j join public.classes c on c.id = j.class_id where c.course_id = $1 limit 1', [course]);
  const inClass = await enrollStudent(s, code, 'reader');
  assert.deepEqual(await s.as(inClass, 'select id from public.resources where id = any($1::uuid[])', [res.map((r) => r.id)]), []);
  assert.equal(await s.as(inClass, 'select public.syllabus_of($1) as s', [course]).then((r) => r[0].s), null);
});

const codes = (item) => item.notes.map((n) => n.code);

test('importing again leaves the pages and syllabus as the teacher left them, and makes no copies', async () => {
  const course = await newCourse();
  const first = await staged(course);
  await fillAll(first, await make(first));
  const [notes] = await s.owner(`select r.id from public.resources r join public.activities a on a.resource_id = r.id where a.course_id = $1 and r.title = 'Bread notes'`, [course]);
  await s.as(teacher, 'select public.save_resource($1, $2, $3, $4)', [notes.id, 'Bread notes', '<p>My own words.</p>', 'My own words.']);

  const again = await staged(course);
  const made = await fillAll(again, await make(again));
  assert.equal(made['pg1'].status, 'skipped');
  assert.ok(codes(made['pg1']).includes('page-already-here'));
  assert.ok(codes(made['syllabus']).includes('syllabus-already-written'));
  const [{ n }] = await s.owner(`select count(*)::int as n from public.activities where course_id = $1 and kind = 'resource'`, [course]);
  assert.equal(n, 4);
  const [kept] = await s.owner('select body_html from public.resources where id = $1', [notes.id]);
  assert.equal(kept.body_html, '<p>My own words.</p>');

  // Removed since: it comes back.
  await s.as(teacher, 'select public.remove_resource($1)', [notes.id]);
  const third = await staged(course);
  const back = await fillAll(third, await make(third));
  assert.equal(back['pg1'].status, 'imported');
});

test("a page's text: only the import's job, only once, and its notes are checked; a page removed meanwhile is let go", async () => {
  const course = await newCourse();
  const id = await staged(course);
  const token = await make(id);
  const [pg1] = (await rows(id)).filter((r) => r.source_id === 'pg1');
  await rejects(fill(id, token, pg1.id, '<p>x</p>', [], other), '42501');
  await rejects(fill(id, '00000000-0000-4000-8000-000000000000', pg1.id, '<p>x</p>'), '55000');
  await rejects(fill(id, token, pg1.id, '<p>x</p>', [{ code: 'x', evil: true }]), '22023');
  await rejects(fill(id, token, pg1.id, '<p>x</p>', 'not a list'), '22023');
  await rejects(s.as(student, 'select public.import_course_page($1, $2, $3)', [id, token, pg1.id]), '42501');

  await fill(id, token, pg1.id, '<p>First.</p>', [{ code: 'canvas-links-removed', count: 2 }]);
  await fill(id, token, pg1.id, '<p>Second.</p>');
  const made1 = (await rows(id)).find((x) => x.source_id === 'pg1');
  const [r] = await s.owner('select r.body_html from public.resources r where r.id = $1', [made1.result_id]);
  assert.equal(r.body_html, '<p>First.</p>', 'filled once');

  // The teacher removes a page while the job runs: its text has nowhere to go, and that's fine.
  const [as1] = (await rows(id)).filter((x) => x.source_id === 'as1');
  await s.as(teacher, 'select public.remove_resource($1)', [as1.result_id]);
  await fill(id, token, as1.id, '<p>Bake.</p>');
  const made = await fillAll(id, token);
  assert.ok(codes(made['pg1']).includes('canvas-links-removed'));
});

test("files (R5): only during review, only the teacher's own stored files; a page's file is counted as used", async () => {
  const course = await newCourse();
  const sha = 'a'.repeat(64);
  const mine = async (uid, h) => {
    await s.as(uid, `insert into storage.objects (bucket_id, name, metadata) values ('content-files', $1, jsonb_build_object('size', 1000, 'mimetype', 'application/pdf'))`, [`${uid}/${h}`]);
    return (await s.as(uid, 'select public.register_content_file($1, $2, null, null) as id', [h, 'recipe.pdf']))[0].id;
  };
  const file = await mine(teacher, sha);
  const theirs = await mine(other, 'b'.repeat(64));
  const id = await staged(course);
  const save = (files, uid = teacher) => s.as(uid, 'select public.save_course_import_files($1, $2)', [id, JSON.stringify(files)]);

  await rejects(save({ 'web_resources/Handouts/recipe.pdf': { id: theirs } }), '22023');
  await rejects(save({ 'wiki_content/x.html': { id: file } }), '22023');
  await rejects(save({ 'web_resources/Handouts/recipe.pdf': { id: file, url: 'x' } }), '22023');
  await rejects(save({ 'web_resources/Handouts/recipe.pdf': { problem: 'lost' } }), '22023');
  await rejects(save({ 'web_resources/Handouts/recipe.pdf': { id: file } }, other), '42501');
  await rejects(save({ 'web_resources/Handouts/recipe.pdf': { id: file } }, student), '42501');
  await save({ 'web_resources/Handouts/recipe.pdf': { id: file }, 'web_resources/gone.mp4': { problem: 'missing' } });
  const [imp] = await s.owner('select files from public.course_imports where id = $1', [id]);
  assert.deepEqual(imp.files, { 'web_resources/Handouts/recipe.pdf': { id: file }, 'web_resources/gone.mp4': { problem: 'missing' } });
  assert.deepEqual(await s.as(other, 'select files from public.course_imports where id = $1', [id]), [], "another teacher can't see it");

  const token = await make(id);
  await rejects(save({ 'web_resources/late.pdf': { id: file } }), '55000');
  const [pg1] = (await rows(id)).filter((r) => r.source_id === 'pg1');
  await fill(id, token, pg1.id, `<p>Print it.</p><div data-file="${file}" data-name="recipe.pdf" data-bytes="1000" data-mime="application/pdf"></div>`);
  const uses = await s.owner(`select item_kind from public.content_file_uses where file_id = $1`, [file]);
  assert.deepEqual(uses.map((u) => u.item_kind), ['resource']);
});
