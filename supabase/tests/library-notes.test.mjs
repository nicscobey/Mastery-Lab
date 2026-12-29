// Notes from the library (20271214233000): a teacher's own notes, once in a
// class, and taken back while nobody has changed or shown them.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createTeacher, enrollStudent, newId } from './lib/fixtures.mjs';

// The real ones hold answers, so they aren't in this repository. LIBRARY_NOTES_SQL checks them too.
const ID = 'notes-made-up';
const slide = (n, more = {}) => ({ kind: 'notes', section: 'One', title: `Slide ${n}`, body_html: `<p>A <span data-fill>secret${n}</span></p>`, blank_html: '<p>A <span data-fill="8"></span></p>', answer_html: '', on_handout: true, teaching: `Say ${n}`, ...more });
const CONTENT = { title: 'Notes: Made up', slides: [slide(1), slide(2, { kind: 'question', section: 'Two', answer_html: '<p>Because.</p>' }), slide(3, { on_handout: false })] };
let s;
let admin;
let t;
let pages;
before(async () => {
  s = await Session.open('library-notes');
  pages = await Promise.all(Array.from({ length: 12 }, (_, i) => Session.open(`page ${i}`)));
  await s.owner('insert into private.library_notes (id, content) values ($1, $2)', [ID, CONTENT]);
  admin = await createAdmin(s);
  t = await createTeacher(s, admin);
});
after(async () => {
  await Promise.all([s, ...pages].map((x) => x.close()));
});
const rejects = (promise, code, words) => assert.rejects(promise, (e) => e.code === code && (!words || words.test(e.message)), `expected ${code}`);
const add = async (uid, course, unit, id = ID, on = s) => (await on.as(uid, 'select public.add_library_notes($1, $2, $3) as id', [course, unit, id]))[0].id;
const undo = (uid, activity, on = s) => on.as(uid, 'select public.undo_library_notes($1)', [activity]);
async function classOf(teacher = t, year = undefined) {
  const { courseId, periods } = await createCourse(s, teacher, 'Chemistry', ['Period 1'], year);
  const [{ id: unit }] = await s.as(teacher, 'select public.create_unit($1, $2) as id', [courseId, 'Unit 1']);
  return { courseId, period: periods[0].id, code: periods[0].code, unit };
}
const inside = (activity) => s.owner('select a.course_id, a.unit_id, a.teacher_id, n.id as note, n.kind, n.title, n.visible, n.library_id from public.activities a join public.unit_notes n on n.id = a.note_id where a.id = $1', [activity]).then((r) => r[0]);
const slidesOf = (note) => s.owner('select id, position, title from public.note_slides where note_id = $1 order by position', [note]);
const contentOf = (note) => s.owner('select kind, section, title, body_html, blank_html, answer_html, on_handout, teaching from public.note_slides where note_id = $1 order by position', [note]);
const left = (course) => s.owner('select (select count(*) from public.activities where course_id = $1)::int as activities, (select count(*) from public.unit_notes where library_id = $2 and teacher_id = $3)::int as notes', [course, ID, t]).then((r) => r[0]);

test('they arrive as the teacher\'s own notes: every slide in order, hidden, and once in a class', async () => {
  const c = await classOf();
  const id = await add(t, c.courseId, c.unit);
  const n = await inside(id);
  assert.deepEqual([n.course_id, n.unit_id, n.teacher_id, n.kind, n.title, n.visible, n.library_id], [c.courseId, c.unit, t, 'notes', CONTENT.title, false, ID]);
  assert.deepEqual(await contentOf(n.note), CONTENT.slides);
  assert.deepEqual((await slidesOf(n.note)).map((x) => x.position), [1, 2, 3], 'and no empty one');
  assert.deepEqual((await s.owner('select part, provider from public.note_parts where note_id = $1 order by part', [n.note])).map((p) => [p.part, p.provider]), [['finished', 'made'], ['slides', 'made'], ['student', 'made']]);
  // Null: they're there already, in any unit or in none.
  assert.equal(await add(t, c.courseId, null), null);
  // Removed, they can be added again.
  await s.as(t, 'select public.remove_unit_note($1)', [n.note]);
  assert.ok(await add(t, c.courseId, c.unit));
});

test('a student gets nothing until they\'re shown, and then the handout without its words', async () => {
  const c = await classOf();
  const student = await enrollStudent(s, c.code);
  const id = await add(t, c.courseId, c.unit);
  const { note } = await inside(id);
  const read = async (part) => (await s.as(student, 'select public.read_made_notes($1, $2) as r', [note, part]))[0].r;
  assert.equal(await read('student'), null);
  await s.as(t, 'select public.set_unit_note_visible($1, true)', [note]);
  const page = await read('student');
  assert.equal(page.parts.length, 2);
  assert.doesNotMatch(JSON.stringify(page), /secret|Because|Say /);
  assert.equal(await read('finished'), null);
  assert.equal((await s.as(student, 'select id from public.note_slides where note_id = $1', [note])).length, 0);
  await rejects(undo(t, id), '55000', /remove them from the unit instead/);
});

test('many pages in the same moment: one adds them', async () => {
  for (let round = 0; round < 5; round += 1) {
    const c = await classOf();
    const ids = await Promise.all(pages.map((p, i) => add(t, c.courseId, i % 2 ? c.unit : null, ID, p)));
    assert.equal(ids.filter(Boolean).length, 1);
    assert.equal((await left(c.courseId)).activities, 1);
  }
});

test('undo takes them back whole, and they can be added again', async () => {
  const c = await classOf();
  const before = (await left(c.courseId)).notes;
  const id = await add(t, c.courseId, c.unit);
  await s.as(t, 'select public.move_activity($1, null, 1)', [id]);
  await undo(t, id);
  assert.deepEqual(await left(c.courseId), { activities: 0, notes: before });
  await rejects(undo(t, id), '42501');
  assert.ok(await add(t, c.courseId, c.unit));
});

test('undo refuses after any change to them, and the change stays', async () => {
  const c = await classOf();
  const call = (sql, args) => s.as(t, `select public.${sql}`, args);
  let last = null;
  const fresh = async () => {
    if (last) await call('remove_unit_note($1)', [last]);
    const id = await add(t, c.courseId, c.unit);
    const { note } = await inside(id);
    last = note;
    return { id, note, slides: await slidesOf(note) };
  };
  const changes = {
    'a slide reworded': (x) => call('save_notes_slide($1, $2, null, $3)', [x.note, x.slides[0].id, { title: 'Mine now' }]),
    'only its teaching notes': (x) => call('save_notes_slide($1, $2, null, $3)', [x.note, x.slides[0].id, { teaching: 'Mine' }]),
    'a slide of the teacher\'s own': (x) => call('save_notes_slide($1, null, 1, $2)', [x.note, { kind: 'notes', title: 'Mine' }]),
    'a slide taken out': (x) => call('remove_notes_slide($1, $2)', [x.note, x.slides[1].id]),
    'their order': (x) => call('order_notes_slides($1, $2)', [x.note, x.slides.map((y) => y.id).reverse()]),
    'their name': (x) => call('rename_notes($1, $2)', [x.note, 'Mine']),
    'the answer key given': (x) => s.owner('insert into public.note_gives (note_id, class_id, teacher_id) values ($1, $2, $3)', [x.note, c.period, t]),
    'a period set to wait': (x) => s.owner('insert into public.note_waits (note_id, class_id, teacher_id) values ($1, $2, $3)', [x.note, c.period, t]),
    'a video': (x) => s.owner("insert into public.note_videos (note_id, teacher_id, position, title, provider, video_id, comes_with, sharing) values ($1, $2, 1, 'Mine', 'youtube', 'abcdefghijk', 'student', 'open')", [x.note, t]),
    'changes waiting to be saved': (x) => s.owner("insert into public.unsaved_edits (teacher_id, kind, item_id, edits, version) values ($1, 'notes', $2, '[{}]', '1')", [t, x.note]),
  };
  for (const [what, change] of Object.entries(changes)) {
    const x = await fresh();
    await change(x);
    await assert.rejects(undo(t, x.id), (e) => e.code === '55000' && /remove them from the unit instead/.test(e.message), what);
    assert.ok(await inside(x.id), what);
  }
});

test('a slide being saved while undo is pressed stays', async () => {
  const c = await classOf();
  const id = await add(t, c.courseId, c.unit);
  const { note } = await inside(id);
  const [first] = await slidesOf(note);
  const [a, b] = pages;
  await a.query('begin');
  await a.query('select 1 from public.unit_notes where id = $1 for update', [note]);
  await a.query("update public.note_slides set title = 'Being saved' where id = $1", [first.id]);
  const undone = assert.rejects(undo(t, id, b), (e) => e.code === '55000');
  await new Promise((r) => setTimeout(r, 300));
  await a.query('commit');
  await undone;
  assert.equal((await slidesOf(note))[0].title, 'Being saved');
});

test('a class copied with them knows they\'re there, and that copy can\'t be undone here', async () => {
  const c = await classOf();
  await add(t, c.courseId, c.unit);
  const { courseId: copy } = await classOf(t, '2027-28');
  await s.as(t, 'select public.copy_class($1, $2, null::uuid[], false)', [c.courseId, copy]);
  const [there] = await s.owner('select a.id, n.id as note, n.library_id from public.activities a join public.unit_notes n on n.id = a.note_id where a.course_id = $1', [copy]);
  assert.equal(there.library_id, ID);
  assert.equal((await slidesOf(there.note)).length, 3);
  assert.equal(await add(t, copy, null), null);
  await rejects(undo(t, there.id), '55000');
});

test('only a teacher, only in a class of their own that\'s open, and only what there is', async () => {
  const c = await classOf();
  const other = await createTeacher(s, admin);
  const student = await enrollStudent(s, c.code);
  for (const uid of [other, student]) await rejects(add(uid, c.courseId, c.unit), '42501');
  await rejects(add(t, c.courseId, newId()), '22023');
  await rejects(add(t, c.courseId, c.unit, 'notes-none'), '22023', /aren't available yet/);
  const id = await add(t, c.courseId, c.unit);
  await rejects(undo(other, id), '42501');
  // Notes the teacher made aren't undone this way.
  const [{ id: own }] = await s.as(t, 'select public.new_made_notes($1, $2, null, $3) as id', [c.courseId, c.unit, 'Mine']);
  const [{ id: act }] = await s.owner('select id from public.activities where note_id = $1', [own]);
  await rejects(undo(t, act), '42501');
  const look = (uid) => s.as(uid, 'select public.library_notes_content($1) as c', [ID]);
  assert.deepEqual((await look(other))[0].c, CONTENT);
  await rejects(look(student), '42501');
  await rejects(s.as(t, 'select * from private.library_notes'), '42501');
});

test('the real ones go in whole', { skip: !process.env.LIBRARY_NOTES_SQL }, async () => {
  await s.owner(fs.readFileSync(process.env.LIBRARY_NOTES_SQL, 'utf8'));
  for (const { id, content } of await s.owner('select id, content from private.library_notes where id <> $1', [ID])) {
    const c = await classOf();
    const act = await add(t, c.courseId, c.unit, id);
    assert.equal((await slidesOf((await inside(act)).note)).length, content.slides.length);
    await undo(t, act);
    assert.equal((await left(c.courseId)).activities, 0);
  }
});
