// U6: the Canvas import's headings, links and home-page tables
// (docs/units-page-design.md §5; docs/review/canvas-units-import.md).
// Modules' text headers and web links, and a home-page table's rows, become
// headings, text and links in their units, in Canvas's order; links into
// Canvas never come; everything starts hidden unless the teacher keeps what
// Canvas showed; dates move by whole weeks. Only the import's own teacher,
// and students see only what's shown.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { asClassMaker, createAdmin, createTeacher, createUser, enrollStudent } from './lib/fixtures.mjs';

let s;
let admin;
let teacher;
let other;
let outsider;
before(async () => {
  s = await Session.open('canvas-units-import');
  admin = await createAdmin(s);
  teacher = await createTeacher(s, admin);
  other = await createTeacher(s, admin);
  outsider = await createUser(s, 'student');
});
after(async () => {
  await s.close();
});

const rejects = (promise, code) => assert.rejects(promise, (e) => (assert.equal(e.code, code, e.message), true));
const newCourse = async (uid = teacher) =>
  (await asClassMaker(s, uid, `select public.create_course('Kitchen', 'chemistry', '2026-27', array['Period 1']) as id`))[0].id;
const base = { target: null, questions: 0, notes: [], skipped: [], include: true };
const unit = (id, title, extra = {}) => ({ ...base, kind: 'unit', source_id: id, title, unit_source_id: null, content: {}, ...extra });
const page = (id, title, unitId, extra = {}) => ({
  ...base, kind: 'page', source_id: id, title, unit_source_id: unitId, content: { role: 'page', html: `<p>${title}</p>`, files: [], slug: id }, ...extra,
});
const heading = (id, title, unitId, extra = {}, content = {}) => ({ ...base, kind: 'note', source_id: id, title, unit_source_id: unitId, content: { note: 'heading', ...content }, ...extra });
const text = (id, unitId, html, extra = {}) => ({
  ...base, kind: 'note', source_id: id, title: 'Text', unit_source_id: unitId, content: { note: 'text', html, text: html.replace(/<[^>]+>/g, '') }, ...extra,
});
const link = (id, title, url, unitId, extra = {}) => ({ ...base, kind: 'note', source_id: id, title, unit_source_id: unitId, content: { note: 'link', url }, ...extra });
const question = (id) => ({ sourceId: id, points: null, prompt: `Question ${id}`, choices: ['Right', 'Wrong'], correct: 1, explanation: '', shuffle: true, warnings: [] });
const settings = { instructions: '', minutes: 30, attempts: 1, shuffle_questions: false, shuffle_choices: true, one_at_a_time: false, allow_back: true, calculator: null, attempt_counts: 'highest' };
const quiz = (id, unitId, extra = {}) => ({
  ...base, kind: 'quiz', source_id: id, title: `Quiz ${id}`, unit_source_id: unitId, target: 'assessment', questions: 1,
  content: { blocks: [{ kind: 'question', question: question(`${id}-1`) }], settings }, ...extra,
});

/** The made-up course: a module with headings, a page, links (one into Canvas), and a home-page table's unit. */
const items = () => [
  unit('m1', 'Bread', { published: true }),
  unit('m2', 'Cake', { published: false }),
  unit('t:0:pg0', 'Week by week', { published: true }),
  heading('m1e0', 'Monday', 'm1', { place: 1, published: true }),
  page('pg1', 'Dough notes', 'm1', { place: 2, published: true }),
  link('m1e2', 'Bread video', 'https://example.org/bread', 'm1', { place: 3, published: false }),
  heading('m1e3', 'Tuesday', 'm1', { place: 4, published: true }),
  quiz('q1', 'm1', { place: 5, published: true }),
  page('pg2', 'Rising notes', 'm1', { place: 6, published: false }),
  link('m1e6', 'Grades', 'https://school.example.com/courses/42/grades', 'm1', { place: 7 }),
  link('m1e7', 'Canvas', 'https://kitchen.instructure.com/courses/1', 'm1', { place: 8 }),
  link('m1e8', 'Odd', 'https://example.org/$CANVAS_COURSE_REFERENCE$/x', 'm1', { place: 9 }),
  heading('m2e0', 'Icing day', 'm2', { place: 1, published: true }),
  // The table: a dated row heading, its words, a link, and the page it links to (by the table's place, not the module's).
  heading('pg0:r0:h', 'Week 1 · Dough', 't:0:pg0', { table_place: 0, published: true }, { starts_on: '2025-01-06', ends_on: '2025-01-10' }),
  text('pg0:r0:t', 't:0:pg0', '<p><strong>Homework:</strong> Read</p>', { table_place: 1, published: true }),
  page('pg3', 'Layer notes', 't:0:pg0', { place: 1, table_place: 3, published: true }),
  link('pg0:r0:l0', 'Worksheet', 'https://docs.google.com/document/d/x', 't:0:pg0', { table_place: 60, notes: [{ code: 'needs-sharing' }], published: true }),
  // A note whose unit stays out.
  heading('m9e0', 'Orphan', 'm9', { place: 1 }),
];

const start = async (courseId, uid = teacher) => (await s.as(uid, 'select public.start_course_import($1, $2) as id', [courseId, 'x.imscc']))[0].id;
const claim = async (id, uid = teacher) => (await s.as(uid, 'select public.claim_course_import($1) as c', [id]))[0].c;
async function staged(courseId, list = items(), shift = 364) {
  const id = await start(courseId);
  await s.as(teacher, 'select public.course_import_uploaded($1)', [id]);
  const { token } = await claim(id);
  await s.as(teacher, 'select public.stage_course_import($1, $2, $3, true, true, $4)', [
    id, token, JSON.stringify(list),
    JSON.stringify({ id: '77', title: 'Kitchen', contents: { pages: [], url: 'https://school.example.com/courses/42' }, date_shift_days: shift }),
  ]);
  return id;
}
const rows = (id) => s.as(teacher, 'select * from public.course_import_items where import_id = $1 order by position', [id]);
/** Makes everything: units, then notes, then quizzes, then pages (not Canvas's order), fills the pages and finishes. */
async function run(id) {
  await s.as(teacher, 'select public.begin_course_import($1)', [id]);
  const { token } = await claim(id);
  const all = (await rows(id)).filter((r) => r.status === 'waiting');
  const order = { unit: 0, note: 1, quiz: 2, page: 3 };
  for (const r of all.sort((a, b) => order[a.kind] - order[b.kind])) {
    const fn = r.kind === 'page' ? 'import_course_page' : r.kind === 'note' ? 'import_course_note' : 'import_course_item';
    await s.as(teacher, `select public.${fn}($1, $2, $3)`, [id, token, r.id]);
  }
  for (const r of await rows(id)) {
    if (r.kind === 'page' && r.status === 'imported' && r.content.html !== undefined) {
      await s.as(teacher, 'select public.fill_course_page($1, $2, $3, $4, $5, $6)', [id, token, r.id, r.content.html, 'x', '[]']);
    }
  }
  await s.as(teacher, 'select public.finish_course_import($1, $2)', [id, token]);
  return Object.fromEntries((await rows(id)).map((r) => [r.source_id, r]));
}
const codes = (item) => item.notes.map((n) => n.code);
const unitId = async (course, title) => (await s.owner('select id from public.units where course_id = $1 and title = $2', [course, title]))[0]?.id;
/** A unit's list, in order: "kind:title" (text by its words). */
const listOf = async (course, unit) =>
  (
    await s.owner(
      `select a.kind, coalesce(n.title, r.title, t.title, '') as title, n.body_text from public.activities a
         left join public.unit_notes n on n.id = a.note_id left join public.resources r on r.id = a.resource_id
         left join public.assessments t on t.id = a.assessment_id
        where a.course_id = $1 and a.unit_id = $2 order by a.position`,
      [course, unit],
    )
  ).map((r) => `${r.kind}:${r.title || r.body_text}`);

test('headings, text and links come into their units in Canvas order, all hidden; links into Canvas never come; dates move by whole weeks', async () => {
  const course = await newCourse();
  const id = await staged(course);
  const made = await run(id);

  const bread = await unitId(course, 'Bread');
  assert.deepEqual(await listOf(course, bread), [
    'heading:Monday', 'resource:Dough notes', 'link:Bread video', 'heading:Tuesday', 'test:Quiz q1', 'resource:Rising notes',
  ]);
  const week = await unitId(course, 'Week by week');
  assert.deepEqual(await listOf(course, week), ['heading:Week 1 · Dough', 'text:Homework: Read', 'resource:Layer notes', 'link:Worksheet']);
  assert.deepEqual(await listOf(course, await unitId(course, 'Cake')), ['heading:Icing day']);

  // Links into Canvas: the course's own address, any instructure.com one, and Canvas's markers.
  for (const key of ['m1e6', 'm1e7', 'm1e8']) {
    assert.equal(made[key].status, 'skipped', key);
    assert.ok(codes(made[key]).includes('link-left-out'), key);
  }
  const urls = await s.owner(`select n.url from public.unit_notes n join public.activities a on a.note_id = n.id where a.course_id = $1 and n.kind = 'link'`, [course]);
  assert.ok(urls.every((u) => !/instructure|school\.example\.com|\$/.test(u.url)), JSON.stringify(urls));

  // A note whose unit didn't come: nothing made.
  assert.equal(made['m9e0'].status, 'skipped');
  assert.ok(codes(made['m9e0']).includes('unit-left-out'));

  // Dates moved 52 weeks: Monday stays Monday.
  const [h] = await s.owner(`select starts_on::text, ends_on::text from public.unit_notes where title = 'Week 1 · Dough' and teacher_id = $1 order by created_at desc limit 1`, [teacher]);
  assert.deepEqual([h.starts_on, h.ends_on], ['2026-01-05', '2026-01-09']);

  // Everything starts hidden: units, notes, resources; the assessment unassigned.
  const units = await s.owner('select title, hidden from public.units where course_id = $1 order by title', [course]);
  assert.deepEqual(units.map((u) => [u.title, u.hidden]), [['Bread', true], ['Cake', true], ['Week by week', true]]);
  const shown = await s.owner(`select count(*)::int as n from public.unit_notes n join public.activities a on a.note_id = n.id where a.course_id = $1 and n.visible`, [course]);
  assert.equal(shown[0].n, 0);
  const res = await s.owner(`select count(*)::int as n from public.resources r join public.activities a on a.resource_id = r.id where a.course_id = $1 and r.visible`, [course]);
  assert.equal(res[0].n, 0);
  assert.equal(codes(made['q1']).includes('published-in-canvas'), false);
  assert.equal(made['m1e0'].result_kind, 'note');
  assert.deepEqual(JSON.parse(JSON.stringify(made['m1e0'].content)), {});

  // Importing again: no copies, and what the teacher changed stays.
  const [monday] = await s.owner(`select n.id from public.unit_notes n join public.activities a on a.note_id = n.id where a.course_id = $1 and n.title = 'Monday'`, [course]);
  await s.as(teacher, 'select public.save_unit_note($1, $2, null, null, false, null, null)', [monday.id, 'Monday (lab)']);
  const again = await run(await staged(course));
  assert.equal(again['m1e0'].status, 'skipped');
  assert.ok(codes(again['m1e0']).includes('note-already-here'));
  const [{ n }] = await s.owner(`select count(*)::int as n from public.activities where course_id = $1 and kind in ('heading', 'text', 'link')`, [course]);
  assert.equal(n, 7);
  assert.deepEqual((await listOf(course, bread)).slice(0, 2), ['heading:Monday (lab)', 'resource:Dough notes']);
});

test('"Keep what was published in Canvas": shown units, headings, links and pages stay shown; graded work stays hidden and says so; students read only what is shown', async () => {
  const course = await newCourse();
  const id = await staged(course, items(), 0);
  await s.as(teacher, 'select public.save_course_import_options($1, true, null)', [id]);
  const made = await run(id);

  const units = await s.owner('select title, hidden from public.units where course_id = $1 order by title', [course]);
  assert.deepEqual(units.map((u) => [u.title, u.hidden]), [['Bread', false], ['Cake', true], ['Week by week', false]]);
  const notes = await s.owner(
    `select n.title, n.visible from public.unit_notes n join public.activities a on a.note_id = n.id where a.course_id = $1 and n.kind <> 'text' order by n.title`,
    [course],
  );
  assert.deepEqual(notes.map((n) => [n.title, n.visible]), [
    ['Bread video', false], ['Icing day', true], ['Monday', true], ['Tuesday', true], ['Week 1 · Dough', true], ['Worksheet', true],
  ]);
  const res = await s.owner(`select r.title, r.visible from public.resources r join public.activities a on a.resource_id = r.id where a.course_id = $1 order by r.title`, [course]);
  assert.deepEqual(res.map((r) => [r.title, r.visible]), [['Dough notes', true], ['Layer notes', true], ['Rising notes', false]]);
  // Dates not moved.
  const [h] = await s.owner(`select starts_on::text from public.unit_notes where title = 'Week 1 · Dough' and teacher_id = $1 order by created_at desc limit 1`, [teacher]);
  assert.equal(h.starts_on, '2025-01-06');
  // The assessment: still hidden (no period has it), and the report says Canvas showed it.
  assert.ok(codes(made['q1']).includes('published-in-canvas'));
  const [{ n }] = await s.owner(`select count(*)::int as n from public.assessment_assignments where assessment_id = $1`, [made['q1'].result_id]);
  assert.equal(n, 0);

  // As a student in the class: shown headings in shown units only. Hidden ones, and anything in the hidden unit, never arrive.
  const [{ code }] = await s.owner('select j.code from public.class_join_codes j join public.classes c on c.id = j.class_id where c.course_id = $1 limit 1', [course]);
  const student = await enrollStudent(s, code, 'u6-reader');
  const seen = await s.as(student, `select n.title, n.body_text from public.unit_notes n join public.activities a on a.note_id = n.id where a.course_id = $1 order by n.title, n.body_text`, [course]);
  assert.deepEqual(seen.map((r) => r.title || r.body_text), ['Homework: Read', 'Monday', 'Tuesday', 'Week 1 · Dough', 'Worksheet']);
  // Someone outside the class reads nothing.
  assert.deepEqual(await s.as(outsider, 'select id from public.unit_notes where teacher_id = $1', [teacher]), []);
});

test('only the import\'s own teacher can choose or make; options only during review, and checked', async () => {
  const course = await newCourse();
  const id = await staged(course, [unit('m1', 'Bread'), heading('m1e0', 'Monday', 'm1', { place: 1 })]);

  // Choices: another teacher, a student, or someone outside can't.
  await rejects(s.as(other, 'select public.save_course_import_options($1, true, 0)', [id]), '42501');
  await rejects(s.as(outsider, 'select public.save_course_import_options($1, true, 0)', [id]), '42501');
  await rejects(s.as(teacher, 'select public.save_course_import_options($1, null, 4000)', [id]), '22023');
  await s.as(teacher, 'select public.save_course_import_options($1, null, -7)', [id]);
  const [imp] = await s.owner('select keep_published, date_shift_days from public.course_imports where id = $1', [id]);
  assert.deepEqual([imp.keep_published, imp.date_shift_days], [false, -7]);
  // The tables only read for their own teacher.
  assert.deepEqual(await s.as(other, 'select id from public.course_imports where id = $1', [id]), []);

  await s.as(teacher, 'select public.begin_course_import($1)', [id]);
  // Not during the import.
  await rejects(s.as(teacher, 'select public.save_course_import_options($1, true, 0)', [id]), '55000');
  const { token } = await claim(id);
  const all = await rows(id);
  const note = all.find((r) => r.kind === 'note');
  // Without the job's lease, or as anyone else: refused.
  await rejects(s.as(teacher, 'select public.import_course_note($1, $2, $3)', [id, '00000000-0000-0000-0000-000000000000', note.id]), '55000');
  await rejects(s.as(other, 'select public.import_course_note($1, $2, $3)', [id, token, note.id]), '42501');
  await rejects(s.as(outsider, 'select public.import_course_note($1, $2, $3)', [id, token, note.id]), '42501');
  // Not a note: refused.
  await rejects(s.as(teacher, 'select public.import_course_note($1, $2, $3)', [id, token, all.find((r) => r.kind === 'unit').id]), '42501');
  await s.as(teacher, 'select public.import_course_item($1, $2, $3)', [id, token, all.find((r) => r.kind === 'unit').id]);
  await s.as(teacher, 'select public.import_course_note($1, $2, $3)', [id, token, note.id]);
  // Twice: nothing more.
  await s.as(teacher, 'select public.import_course_note($1, $2, $3)', [id, token, note.id]);
  const [{ n }] = await s.owner(`select count(*)::int as n from public.activities where course_id = $1 and kind = 'heading'`, [course]);
  assert.equal(n, 1);
});

test('the import fills an existing unit after what it already has; an old import with no places keeps the order things were made', async () => {
  const course = await newCourse();
  const [{ id: mine }] = await s.as(teacher, `select public.create_unit($1, 'Bread') as id`, [course]);
  await s.as(teacher, `select public.new_unit_note($1, $2, null, 'heading', 'My own heading', null, null, null, null)`, [course, mine]);
  const id = await staged(course, [
    unit('m1', 'Bread'),
    page('pg2', 'Second', 'm1', { place: 2 }),
    heading('m1e0', 'First', 'm1', { place: 1 }),
    page('pg9', 'No place', 'm1'),
  ]);
  const made = await run(id);
  assert.ok(codes(made['m1']).includes('existing-unit'));
  assert.deepEqual(await listOf(course, mine), ['heading:My own heading', 'heading:First', 'resource:Second', 'resource:No place']);
  // A unit the teacher already had keeps its own show or hide.
  const [u] = await s.owner('select hidden from public.units where id = $1', [mine]);
  assert.equal(u.hidden, false);
});
