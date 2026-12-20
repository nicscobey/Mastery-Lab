// U3: Link and File items in a unit's list (docs/units-page-design.md §2;
// docs/review/unit-links-files.md). They start hidden; a student reads one,
// and opens a File item's file, only once it's shown, in a shown unit, in
// their class. Every student check runs as that student: one in the period,
// one in another period, one in another class. Only the class's teacher
// writes them, and a file must be the teacher's own.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createTeacher, enrollStudent } from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('unit-links-files');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const rejects = (promise, code, text) =>
  assert.rejects(promise, (e) => (assert.equal(e.code, code, e.message), text ? assert.match(e.message, text) : true, true));
const hash = () => [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('');

/** One of the teacher's stored files (uploaded, then registered, as the page does). */
async function storedFile(uid, name = 'Lab sheet.pdf') {
  const sha = hash();
  const path = `${uid}/${sha}`;
  await s.as(uid, `insert into storage.objects (bucket_id, name, metadata) values ('content-files', $1, jsonb_build_object('size', 1000, 'mimetype', 'application/pdf'))`, [path]);
  const id = (await one(uid, 'select public.register_content_file($1, $2, null, null) as id', [sha, name])).id;
  return { id, path };
}

const LINK = 'select public.new_unit_link($1, $2, $3, $4, $5) as id';
const FILE = 'select public.new_unit_file($1, $2, $3, $4, $5) as id';

// A class with P1 and P2, a unit with a resource, a link and a file; a
// student in each period and one in another teacher's class.
async function setup() {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1', 'P2']);
  const unitId = (await one(t, 'select public.create_unit($1, $2) as id', [c.courseId, 'Unit 1'])).id;
  await one(t, 'select public.new_resource($1, $2, null, $3) as id', [c.courseId, unitId, 'Notes']);
  const link = (await one(t, LINK, [c.courseId, unitId, 1, '  PhET: States of matter  ', ' https://phet.colorado.edu/en/simulations/states-of-matter '])).id;
  const file = await storedFile(t);
  const fileItem = (await one(t, FILE, [c.courseId, unitId, null, file.id, 'Lab sheet'])).id;
  const student = await enrollStudent(s, c.periods[0].code, 'p1');
  const otherPeriod = await enrollStudent(s, c.periods[1].code, 'p2');
  const t2 = await createTeacher(s, admin);
  const c2 = await createCourse(s, t2, 'Physics', ['P1']);
  const outsider = await enrollStudent(s, c2.periods[0].code, 'outside');
  return { t, t2, c, c2, unitId, link, fileItem, file, student, otherPeriod, outsider };
}

const itemsSeen = async (uid, x) =>
  (await s.as(uid, 'select id from public.unit_notes where id = any($1::uuid[])', [[x.link, x.fileItem]])).length;
const fileRowSeen = async (uid, x) => (await s.as(uid, 'select id from public.content_files where id = $1', [x.file.id])).length;
const objectSeen = async (uid, x) =>
  (await s.as(uid, `select name from storage.objects where bucket_id = 'content-files' and name = $1`, [x.file.path])).length;

test('a link and a file go in the unit\'s one ordered list, start hidden, and keep their fields', async () => {
  const x = await setup();
  const order = await s.owner('select kind from public.activities where unit_id = $1 order by position', [x.unitId]);
  assert.deepEqual(order.map((r) => r.kind), ['link', 'resource', 'file']);
  const [l] = await s.owner('select kind, title, url, file_id, visible from public.unit_notes where id = $1', [x.link]);
  assert.deepEqual(l, { kind: 'link', title: 'PhET: States of matter', url: 'https://phet.colorado.edu/en/simulations/states-of-matter', file_id: null, visible: false });
  const [f] = await s.owner('select kind, title, url, file_id, visible from public.unit_notes where id = $1', [x.fileItem]);
  assert.deepEqual(f, { kind: 'file', title: 'Lab sheet', url: null, file_id: x.file.id, visible: false });
  const uses = await s.owner("select item_kind from public.content_file_uses where file_id = $1", [x.file.id]);
  assert.deepEqual(uses, [{ item_kind: 'note' }], 'the item counts as a use of its file');
});

test('hidden: no student reads them or opens the file; shown: the class\'s students do (both periods), never another class', async () => {
  const x = await setup();
  for (const who of [x.student, x.otherPeriod, x.outsider]) {
    assert.equal(await itemsSeen(who, x), 0);
    assert.equal(await fileRowSeen(who, x), 0);
    assert.equal(await objectSeen(who, x), 0, 'no link to the file while it\'s hidden');
  }
  await s.as(x.t, 'select public.set_unit_note_visible($1, true)', [x.link]);
  await s.as(x.t, 'select public.set_unit_note_visible($1, true)', [x.fileItem]);
  for (const who of [x.student, x.otherPeriod]) {
    assert.equal(await itemsSeen(who, x), 2);
    assert.equal(await fileRowSeen(who, x), 1);
    assert.equal(await objectSeen(who, x), 1, 'the student can open the shown file');
  }
  assert.equal(await itemsSeen(x.outsider, x), 0);
  assert.equal(await fileRowSeen(x.outsider, x), 0);
  assert.equal(await objectSeen(x.outsider, x), 0);
  // Hidden again: the file closes with it.
  await s.as(x.t, 'select public.set_unit_note_visible($1, false)', [x.fileItem]);
  assert.equal(await itemsSeen(x.student, x), 1);
  assert.equal(await objectSeen(x.student, x), 0);
});

test('shown items in a hidden unit, or one whose date hasn\'t come, never reach a student, nor does the file', async () => {
  const x = await setup();
  await s.as(x.t, 'select public.set_unit_note_visible($1, true)', [x.link]);
  await s.as(x.t, 'select public.set_unit_note_visible($1, true)', [x.fileItem]);
  await s.as(x.t, 'select public.set_unit_visibility($1, true, null)', [x.unitId]);
  for (const who of [x.student, x.otherPeriod, x.outsider]) {
    assert.equal(await itemsSeen(who, x), 0);
    assert.equal(await objectSeen(who, x), 0);
  }
  await s.as(x.t, "select public.set_unit_visibility($1, false, now() + interval '2 days')", [x.unitId]);
  assert.equal(await itemsSeen(x.student, x), 0);
  assert.equal(await objectSeen(x.student, x), 0);
  await s.as(x.t, 'select public.set_unit_visibility($1, false, null)', [x.unitId]);
  assert.equal(await itemsSeen(x.student, x), 2);
  assert.equal(await objectSeen(x.student, x), 1);
});

test('a link needs a web address that starts with http(s); titles are needed; nobody writes the table directly', async () => {
  const x = await setup();
  for (const url of ['javascript:alert(1)', 'ftp://example.com/x', 'example.com', 'https://', '']) {
    await rejects(s.as(x.t, LINK, [x.c.courseId, x.unitId, null, 'Bad', url]), '22023', /web address/);
  }
  await rejects(s.as(x.t, LINK, [x.c.courseId, x.unitId, null, '   ', 'https://example.com']), '22023', /title/);
  await rejects(s.as(x.t, 'select public.save_unit_link($1, $2, $3)', [x.link, null, 'data:text/html,hi']), '22023', /web address/);
  await rejects(s.as(x.t, 'select public.save_unit_link($1, $2, $3)', [x.fileItem, null, 'https://example.com']), '22023', /no web address/);
  // Links and files are changed only by their own Edit, never as text or a heading.
  await rejects(s.as(x.t, 'select public.save_unit_note($1, $2, null, null, false, null, null)', [x.link, 'New']), '22023');
  for (const who of [x.t, x.student]) {
    await rejects(s.as(who, "update public.unit_notes set url = 'https://evil.example' where id = $1", [x.link]), '42501');
    await rejects(s.as(who, 'insert into public.unit_notes (teacher_id, kind, title, url) values ($1, $2, $3, $4)', [who, 'link', 'x', 'https://x.example']), '42501');
  }
});

test('the teacher edits a link and renames a file; the change is what students read', async () => {
  const x = await setup();
  await s.as(x.t, 'select public.set_unit_note_visible($1, true)', [x.link]);
  await s.as(x.t, 'select public.set_unit_note_visible($1, true)', [x.fileItem]);
  await s.as(x.t, 'select public.save_unit_link($1, $2, $3)', [x.link, 'Gas sim', 'http://example.org/gas']);
  await s.as(x.t, 'select public.save_unit_link($1, $2, null)', [x.fileItem, 'Lab sheet (new)']);
  const rows = await s.as(x.student, 'select title, url from public.unit_notes where id = any($1::uuid[]) order by title', [[x.link, x.fileItem]]);
  assert.deepEqual(rows, [{ title: 'Gas sim', url: 'http://example.org/gas' }, { title: 'Lab sheet (new)', url: null }]);
});

test('only the class\'s teacher adds, edits, shows or removes them; a file must be the teacher\'s own', async () => {
  const x = await setup();
  for (const who of [x.t2, x.student]) {
    await rejects(s.as(who, LINK, [x.c.courseId, x.unitId, null, 'Mine', 'https://example.com']), '42501');
    await rejects(s.as(who, 'select public.save_unit_link($1, $2, null)', [x.link, 'Mine']), '42501');
    await rejects(s.as(who, 'select public.set_unit_note_visible($1, true)', [x.fileItem]), '42501');
    await rejects(s.as(who, 'select public.remove_unit_note($1)', [x.link]), '42501');
  }
  // Another teacher's file can't be put in this class, nor this teacher's in theirs.
  const theirs = await storedFile(x.t2, 'Theirs.pdf');
  await rejects(s.as(x.t, FILE, [x.c.courseId, x.unitId, null, theirs.id, 'Theirs']), '22023', /isn't one of yours/);
  await rejects(s.as(x.t2, FILE, [x.c.courseId, x.unitId, null, theirs.id, 'Theirs']), '42501');
  // A unit from another class is refused.
  const otherUnit = (await one(x.t2, 'select public.create_unit($1, $2) as id', [x.c2.courseId, 'Elsewhere'])).id;
  await rejects(s.as(x.t, LINK, [x.c.courseId, otherUnit, null, 'X', 'https://example.com']), '22023');
});

test('removing a file item frees its file; a file in use can\'t be forgotten', async () => {
  const x = await setup();
  await rejects(s.as(x.t, 'select public.forget_content_file($1)', [x.file.id]), '22023', /still used/);
  await s.as(x.t, 'select public.remove_unit_note($1)', [x.fileItem]);
  assert.deepEqual(await s.owner('select * from public.content_file_uses where file_id = $1', [x.file.id]), []);
  const order = await s.owner('select kind, position from public.activities where unit_id = $1 order by position', [x.unitId]);
  assert.deepEqual(order, [{ kind: 'link', position: 1 }, { kind: 'resource', position: 2 }]);
  const [{ path }] = await s.as(x.t, 'select public.forget_content_file($1) as path', [x.file.id]);
  assert.equal(path, x.file.path);
});
