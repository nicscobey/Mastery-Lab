// What students can hand in (docs/hand-in-file-types-design.md): photos, PDF
// files and Word files, chosen on each hand-in, with a class default. A type
// the teacher isn't taking is refused by the database, not only by the page;
// a Word file's pages keep the file they came from. Run as the real roles.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createTeacher, enrollStudent } from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('hand-in-file-types');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const refused = (promise, code, words) =>
  assert.rejects(promise, (e) => {
    assert.equal(e.code, code, e.message);
    if (words) assert.match(e.message, words);
    return true;
  });
const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const hour = 3600_000;
const at = (ms) => new Date(Date.now() + ms).toISOString();
const newHandIn = async (x, title) => (await one(x.t, 'select public.new_hand_in($1, null, null, $2) as id', [x.c.courseId, title])).id;
const typesOf = async (id) => (await s.owner('select file_types from public.hand_ins where id = $1', [id]))[0].file_types;
const setTypes = (uid, id, types) => one(uid, 'select public.save_hand_in($1, $2::jsonb) as r', [id, JSON.stringify({ file_types: types })]);
const setDefault = (uid, course, types) => one(uid, 'select public.save_hand_in_file_types($1, $2::jsonb) as v', [course, JSON.stringify(types)]);

async function setup(types = null) {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chemistry', ['Period 1']);
  const x = { t, c };
  x.item = await newHandIn(x, 'Lab report');
  if (types) await setTypes(t, x.item, types);
  x.aid = (await one(t, 'select public.assign_hand_in($1, $2, $3, $4) as id', [x.item, c.periods[0].id, at(-hour), at(24 * hour)])).id;
  x.a = await enrollStudent(s, c.periods[0].code, 'ana');
  x.b = await enrollStudent(s, c.periods[0].code, 'ben');
  return x;
}

const upload = async (uid, aid, ext) => {
  const path = `${uid}/${aid}/draft/${crypto.randomUUID()}.${ext}`;
  await s.as(uid, "insert into storage.objects (bucket_id, name) values ('hand-ins', $1)", [path]);
  return path;
};
const add = async (uid, aid, page) => (await one(uid, 'select public.add_hand_in_page($1, $2::jsonb) as id', [aid, JSON.stringify({ source: 'file', width: 1500, height: 2000, bytes: 1000, ...page })])).id;
const addPhoto = async (uid, aid) => add(uid, aid, { kind: 'image', path: await upload(uid, aid, 'jpg'), sharpness: 200, brightness: 160 });
const addPdf = async (uid, aid) => add(uid, aid, { kind: 'pdf', path: await upload(uid, aid, 'pdf') });
const addWordPage = async (uid, aid, original, name = 'My report.docx') =>
  add(uid, aid, { kind: 'image', path: await upload(uid, aid, 'jpg'), original_path: original, original_name: name });
const exists = async (uid, path) => (await s.as(uid, "select 1 from storage.objects where bucket_id = 'hand-ins' and name = $1", [path])).length === 1;
const removeFile = async (uid, path) => (await s.as(uid, "delete from storage.objects where bucket_id = 'hand-ins' and name = $1 returning name", [path])).length;

test('a new hand-in starts with the class default; changing the default leaves the others alone; a copy keeps its own', async () => {
  const x = await setup();
  assert.deepEqual(await typesOf(x.item), ['photo', 'pdf']);
  assert.deepEqual((await setDefault(x.t, x.c.courseId, ['word', 'pdf', 'pdf'])).v, ['pdf', 'word']);
  assert.deepEqual(await typesOf(await newHandIn(x, 'Next')), ['pdf', 'word']);
  assert.deepEqual(await typesOf(x.item), ['photo', 'pdf']);

  assert.deepEqual((await setTypes(x.t, x.item, ['word'])).r.file_types, ['word']);
  const [{ id: copy }] = await s.owner('select private.copy_hand_in($1, $2, null, null, null) as id', [x.item, x.c.courseId]);
  assert.deepEqual(await typesOf(copy), ['word']);
});

test('at least one of the three types; only the class’s own teacher sets them', async () => {
  const x = await setup();
  for (const bad of [[], ['slides'], 'pdf', null, [['pdf']]]) {
    await refused(setTypes(x.t, x.item, bad), '22023');
    await refused(setDefault(x.t, x.c.courseId, bad), '22023');
  }
  const stranger = await createTeacher(s, admin);
  for (const uid of [stranger, x.a]) {
    await refused(setTypes(uid, x.item, ['word']), '42501');
    await refused(setDefault(uid, x.c.courseId, ['word']), '42501');
  }
  assert.deepEqual(await typesOf(x.item), ['photo', 'pdf']);
});

test('a type the teacher isn’t taking is refused; pages already added stay and can be handed in', async () => {
  const x = await setup();
  assert.deepEqual((await one(x.a, 'select file_types from public.my_hand_ins where hand_in_assignment_id = $1', [x.aid])).file_types, ['photo', 'pdf']);
  await addPhoto(x.a, x.aid);
  await addPdf(x.a, x.aid);
  await refused(addWordPage(x.a, x.aid, await upload(x.a, x.aid, 'docx')), '22023', /isn't taking Word files/);

  await setTypes(x.t, x.item, ['word']);
  await refused(addPhoto(x.a, x.aid), '22023', /isn't taking photos/);
  await refused(addPdf(x.a, x.aid), '22023', /isn't taking PDF files/);
  await addWordPage(x.a, x.aid, await upload(x.a, x.aid, 'docx'));
  assert.equal((await one(x.a, 'select public.hand_in_work($1) as r', [x.aid])).r.page_count, 3);
});

test('a phone only sends photos, so there is no phone code without them', async () => {
  const x = await setup();
  const { token } = (await one(x.a, 'select public.start_hand_in_phone($1) as r', [x.aid])).r;
  assert.ok(token);
  await setTypes(x.t, x.item, ['pdf', 'word']);
  await refused(one(x.b, 'select public.start_hand_in_phone($1) as r', [x.aid]), '22023', /isn't taking photos/);
});

test('a Word file: its pages share it, it goes when the last page does, and only the student and teacher can read it', async () => {
  const x = await setup(['word']);
  const original = await upload(x.a, x.aid, 'docx');
  const first = await addWordPage(x.a, x.aid, original);
  const second = await addWordPage(x.a, x.aid, original);
  const stranger = await createTeacher(s, admin);
  assert.deepEqual([await exists(x.a, original), await exists(x.t, original), await exists(x.b, original), await exists(stranger, original)], [true, true, false, false]);

  // In use: it can't be deleted, and removing one page doesn't free it.
  assert.equal(await removeFile(x.a, original), 0);
  const freed = async (page) => (await one(x.a, 'select public.remove_hand_in_page($1) as r', [page])).r;
  assert.ok(!(await freed(first)).includes(original));
  assert.ok((await freed(second)).includes(original));
  assert.equal(await removeFile(x.a, original), 1);

  // The file has to be there, the student's own, and named.
  await refused(addWordPage(x.a, x.aid, original), '22023', /Word file didn't upload/);
  await refused(addWordPage(x.a, x.aid, await upload(x.b, x.aid, 'docx')), '22023', /Word file didn't upload/);
  await refused(addWordPage(x.a, x.aid, await upload(x.a, x.aid, 'docx'), ' '), '22023', /Word file didn't upload/);
  // A plain picture can't slip in as a Word page, or the other way round.
  await refused(addPhoto(x.a, x.aid), '22023', /isn't taking photos/);
});

test('handed in: the file stays with that version, and handing in again starts from it', async () => {
  const x = await setup(['word']);
  const original = await upload(x.a, x.aid, 'docx');
  await addWordPage(x.a, x.aid, original);
  await one(x.a, 'select public.hand_in_work($1) as r', [x.aid]);
  await one(x.a, 'select public.start_hand_in_again($1) as r', [x.aid]);
  const pages = await s.owner('select id, version_id is null as draft, original_path, original_name from public.hand_in_pages where assignment_id = $1 order by draft', [x.aid]);
  assert.deepEqual(pages.map((p) => [p.draft, p.original_path, p.original_name]), [[false, original, 'My report.docx'], [true, original, 'My report.docx']]);
  // Taking the page out of the new draft leaves the version's file alone.
  const freed = (await one(x.a, 'select public.remove_hand_in_page($1) as r', [pages[1].id])).r;
  assert.ok(!freed.includes(original));
  assert.equal(await removeFile(x.a, original), 0);
});

test('a student with the page open is told only when the types differ from what everyone had', async () => {
  const x = await setup();
  const mark = async () => (await one(x.a, "select public.reading_version('handin', $1) as v", [x.aid])).v;
  const before = await mark();
  await setTypes(x.t, x.item, ['photo', 'pdf', 'word']);
  assert.notEqual(await mark(), before);
  await setTypes(x.t, x.item, ['photo', 'pdf']);
  assert.equal(await mark(), before);
});
