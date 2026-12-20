// U2: Headings and Text in a unit's list, and a unit overview
// (docs/units-page-design.md §2, §7; docs/review/unit-headings.md). They
// start hidden; a student reads one only once it's shown, in a shown unit,
// in their class. Every student check runs as that student: one in the
// period, one in another period, one in another class. Only the class's
// teacher writes them.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createTeacher, enrollStudent } from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('unit-headings');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const rejects = (promise, code, text) =>
  assert.rejects(promise, (e) => (assert.equal(e.code, code, e.message), text ? assert.match(e.message, text) : true, true));

const NEW = 'select public.new_unit_note($1, $2, $3, $4, $5, $6, $7, $8, $9) as id';

// A class with P1 and P2, a unit with a resource, a heading and text; a
// student in each period and one in another teacher's class.
async function setup() {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1', 'P2']);
  const unitId = (await one(t, 'select public.create_unit($1, $2) as id', [c.courseId, 'Unit 1'])).id;
  const resourceId = (await one(t, 'select public.new_resource($1, $2, null, $3) as id', [c.courseId, unitId, 'Notes'])).id;
  const heading = (await one(t, NEW, [c.courseId, unitId, 1, 'heading', '  Week 1  ', null, null, '2027-01-04', '2027-01-08'])).id;
  const text = (await one(t, NEW, [c.courseId, unitId, null, 'text', null, '<p>Bring a <strong>calculator</strong></p>', 'Bring a calculator', null, null])).id;
  const student = await enrollStudent(s, c.periods[0].code, 'p1');
  const otherPeriod = await enrollStudent(s, c.periods[1].code, 'p2');
  const t2 = await createTeacher(s, admin);
  const c2 = await createCourse(s, t2, 'Physics', ['P1']);
  const outsider = await enrollStudent(s, c2.periods[0].code, 'outside');
  return { t, t2, c, c2, unitId, resourceId, heading, text, student, otherPeriod, outsider };
}

const notesSeen = async (uid, x) =>
  (await s.as(uid, 'select id from public.unit_notes where id = any($1::uuid[]) order by kind', [[x.heading, x.text]])).length;

test('a heading and text go in the unit\'s one ordered list, start hidden, and keep their fields', async () => {
  const x = await setup();
  const order = await s.owner(
    'select kind from public.activities where unit_id = $1 order by position',
    [x.unitId],
  );
  // The heading went to position 1, before the resource; the text at the end.
  assert.deepEqual(order.map((r) => r.kind), ['heading', 'resource', 'text']);
  const [h] = await s.owner('select kind, title, starts_on::text, ends_on::text, visible from public.unit_notes where id = $1', [x.heading]);
  assert.deepEqual(h, { kind: 'heading', title: 'Week 1', starts_on: '2027-01-04', ends_on: '2027-01-08', visible: false });
  const [t] = await s.owner('select kind, title, body_text, visible from public.unit_notes where id = $1', [x.text]);
  assert.deepEqual(t, { kind: 'text', title: '', body_text: 'Bring a calculator', visible: false });
});

test('hidden: no student reads them; shown: the class\'s students do (both periods), never another class', async () => {
  const x = await setup();
  for (const who of [x.student, x.otherPeriod, x.outsider]) assert.equal(await notesSeen(who, x), 0);
  await s.as(x.t, 'select public.set_unit_note_visible($1, true)', [x.heading]);
  await s.as(x.t, 'select public.set_unit_note_visible($1, true)', [x.text]);
  assert.equal(await notesSeen(x.student, x), 2);
  assert.equal(await notesSeen(x.otherPeriod, x), 2);
  assert.equal(await notesSeen(x.outsider, x), 0);
  // Hidden again.
  await s.as(x.t, 'select public.set_unit_note_visible($1, false)', [x.text]);
  assert.equal(await notesSeen(x.student, x), 1);
});

test('a shown heading in a hidden unit, or one whose date hasn\'t come, never reaches a student', async () => {
  const x = await setup();
  await s.as(x.t, 'select public.set_unit_note_visible($1, true)', [x.heading]);
  await s.as(x.t, 'select public.set_unit_visibility($1, true, null)', [x.unitId]);
  for (const who of [x.student, x.otherPeriod, x.outsider]) assert.equal(await notesSeen(who, x), 0);
  await s.as(x.t, "select public.set_unit_visibility($1, false, now() + interval '2 days')", [x.unitId]);
  assert.equal(await notesSeen(x.student, x), 0);
  await s.as(x.t, 'select public.set_unit_visibility($1, false, null)', [x.unitId]);
  assert.equal(await notesSeen(x.student, x), 1);
  // The teacher always reads their own.
  assert.equal(await notesSeen(x.t, x), 2);
});

test('only the class\'s teacher writes them: students and other teachers are refused', async () => {
  const x = await setup();
  for (const who of [x.student, x.t2]) {
    await rejects(s.as(who, NEW, [x.c.courseId, x.unitId, null, 'heading', 'Mine', null, null, null, null]), '42501');
    await rejects(s.as(who, 'select public.save_unit_note($1, $2, null, null, false, null, null)', [x.heading, 'Changed']), '42501');
    await rejects(s.as(who, 'select public.set_unit_note_visible($1, true)', [x.heading]), '42501');
    await rejects(s.as(who, 'select public.remove_unit_note($1)', [x.text]), '42501');
    await rejects(s.as(who, 'select public.save_unit_overview($1, $2, $3)', [x.unitId, '<p>x</p>', 'x']), '42501');
  }
  // Nor can anyone write the table directly.
  await rejects(s.as(x.t, "update public.unit_notes set visible = true where id = $1", [x.heading]), '42501');
  await rejects(s.as(x.student, "insert into public.unit_notes (teacher_id, kind, title) values ($1, 'heading', 'x')", [x.student]), '42501');
  const [h] = await s.owner('select title, visible from public.unit_notes where id = $1', [x.heading]);
  assert.deepEqual(h, { title: 'Week 1', visible: false });
});

test('a heading needs a title; its dates in order; text has no title or dates', async () => {
  const x = await setup();
  await rejects(s.as(x.t, NEW, [x.c.courseId, x.unitId, null, 'heading', '   ', null, null, null, null]), '22023', /title/);
  await rejects(s.as(x.t, NEW, [x.c.courseId, x.unitId, null, 'heading', 'Week 2', null, null, '2027-01-08', '2027-01-04']), '22023', /end date is before/);
  await rejects(s.as(x.t, NEW, [x.c.courseId, x.unitId, null, 'banner', 'x', null, null, null, null]), '22023');
  await rejects(s.as(x.t, 'select public.save_unit_note($1, null, null, null, true, $2, $3)', [x.heading, '2027-02-10', '2027-02-01']), '22023', /end date is before/);
  await rejects(s.as(x.t, 'select public.save_unit_note($1, $2, null, null, false, null, null)', [x.text, 'A title']), '22023', /no title/);
  // A unit from another class.
  const other = (await one(x.t2, 'select public.create_unit($1, $2) as id', [x.c2.courseId, 'Theirs'])).id;
  await rejects(s.as(x.t, NEW, [x.c.courseId, other, null, 'heading', 'Week 3', null, null, null, null]), '22023', /isn't in this class/);

  // Saving: title only leaves the dates; set_dates clears them.
  await s.as(x.t, 'select public.save_unit_note($1, $2, null, null, false, null, null)', [x.heading, 'Week one']);
  let [h] = await s.owner('select title, starts_on::text from public.unit_notes where id = $1', [x.heading]);
  assert.deepEqual(h, { title: 'Week one', starts_on: '2027-01-04' });
  await s.as(x.t, 'select public.save_unit_note($1, null, null, null, true, null, null)', [x.heading]);
  [h] = await s.owner('select title, starts_on, ends_on from public.unit_notes where id = $1', [x.heading]);
  assert.deepEqual(h, { title: 'Week one', starts_on: null, ends_on: null });
  await s.as(x.t, 'select public.save_unit_note($1, null, $2, $3, false, null, null)', [x.text, '<p>New</p>', 'New']);
  const [t] = await s.owner('select body_html, body_text from public.unit_notes where id = $1', [x.text]);
  assert.deepEqual(t, { body_html: '<p>New</p>', body_text: 'New' });
});

test('removing takes it out of the list and closes the gap; moving works like any item', async () => {
  const x = await setup();
  await s.as(x.t, 'select public.remove_unit_note($1)', [x.heading]);
  const rows = await s.owner('select kind, position from public.activities where unit_id = $1 order by position', [x.unitId]);
  assert.deepEqual(rows, [{ kind: 'resource', position: 1 }, { kind: 'text', position: 2 }]);
  assert.equal((await s.owner('select 1 from public.unit_notes where id = $1', [x.heading])).length, 0);
  const textAct = (await s.owner('select id from public.activities where note_id = $1', [x.text]))[0].id;
  await s.as(x.t, 'select public.move_activity($1, null, null)', [textAct]);
  assert.equal((await s.owner('select unit_id from public.activities where id = $1', [textAct]))[0].unit_id, null);
});

test('a resource is shown beside work only, never beside a heading or text', async () => {
  const x = await setup();
  const headingAct = (await s.owner('select id from public.activities where note_id = $1', [x.heading]))[0].id;
  await rejects(s.as(x.t, 'select public.set_resource_links($1, $2::uuid[])', [x.resourceId, [headingAct]]), '22023', /only to practice/);
});

test('a unit overview: the teacher writes it; students read it with the unit, and not while the unit is hidden', async () => {
  const x = await setup();
  const [u0] = await s.owner('select overview_html, overview_text from public.units where id = $1', [x.unitId]);
  assert.deepEqual(u0, { overview_html: '', overview_text: '' });
  await s.as(x.t, 'select public.save_unit_overview($1, $2, $3)', [x.unitId, '<h2>Goals</h2><p>Moles</p>', 'Goals Moles']);
  const read = async (uid) => (await s.as(uid, 'select overview_text from public.units where id = $1', [x.unitId]))[0]?.overview_text ?? null;
  assert.equal(await read(x.student), 'Goals Moles');
  assert.equal(await read(x.otherPeriod), 'Goals Moles');
  assert.equal(await read(x.outsider), null);
  await s.as(x.t, 'select public.set_unit_visibility($1, true, null)', [x.unitId]);
  assert.equal(await read(x.student), null);
});

// Answer of Dec 20 ("tighten it"): a hidden heading or text leaves no trace
// for students, not even its place in the list (its activity row).
test('a hidden heading or text has no placement row for students; a shown one does; the teacher sees both', async () => {
  const x = await setup();
  const rows = async (uid) =>
    (await s.as(uid, "select kind from public.activities where unit_id = $1 and kind in ('heading', 'text') order by kind", [x.unitId])).map((r) => r.kind);
  for (const who of [x.student, x.otherPeriod, x.outsider]) assert.deepEqual(await rows(who), []);
  assert.deepEqual(await rows(x.t), ['heading', 'text']);
  await s.as(x.t, 'select public.set_unit_note_visible($1, true)', [x.heading]);
  assert.deepEqual(await rows(x.student), ['heading']);
  assert.deepEqual(await rows(x.otherPeriod), ['heading']);
  assert.deepEqual(await rows(x.outsider), []);
  // Hidden again: the row goes too.
  await s.as(x.t, 'select public.set_unit_note_visible($1, false)', [x.heading]);
  assert.deepEqual(await rows(x.student), []);
  // Other items in the unit are unchanged.
  await s.as(x.t, 'select public.set_resource_visible($1, true)', [x.resourceId]);
  assert.equal((await s.as(x.student, "select 1 from public.activities where unit_id = $1 and kind = 'resource'", [x.unitId])).length, 1);
});
