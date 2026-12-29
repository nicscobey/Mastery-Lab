// Notes from a teacher's own files (docs/notes-design.md;
// docs/review/own-notes.md): slides, a handout, an answer key and videos. What
// matters most is what a student may NOT read: the slides ever, the answer
// key before it's given to their period, and anything while the notes or
// their unit are hidden. Every student and observer check runs as that person,
// for Google files and stored files alike.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { asClassMaker, createAdmin, createCourse, createTeacher, createUser, enrollStudent, linkObserver } from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('notes');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const call = async (uid, sql, params = []) => (await one(uid, `select public.${sql} as r`, params)).r;
const rejects = (promise, code, text) =>
  assert.rejects(promise, (e) => (assert.equal(e.code, code, e.message), text ? assert.match(e.message, text) : true, true));
const hash = () => [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('');

async function storedFile(uid, name) {
  const sha = hash();
  const path = `${uid}/${sha}`;
  await s.as(uid, `insert into storage.objects (bucket_id, name, metadata) values ('content-files', $1, jsonb_build_object('size', 1000, 'mimetype', 'application/pdf'))`, [path]);
  return { id: await call(uid, 'register_content_file($1, $2, null, null)', [sha, name]), path };
}

const google = (provider, id, more = {}) => ({ provider, google_id: provider === 'drive' ? id : `d:${id}`, sharing: 'open', ...more });
const SLIDES = google('slides', 'madeUpSlides0001', { sharing: 'closed' });
const PAGE = google('docs', 'madeUpStudentPage1');
const KEY = google('docs', 'madeUpFinished001');

const newNotes = (uid, course, unit, parts, title = 'Cells') => call(uid, 'new_notes($1, $2, null, $3, $4::jsonb)', [course, unit, title, JSON.stringify(parts)]);
const show = (uid, id, visible = true) => call(uid, 'set_unit_note_visible($1, $2)', [id, visible]);
/** Which of these periods have the handout, and the answer key, now. */
const has = async (id, periods) => (await s.owner('select handout, answers from private.notes_periods($1, $2::uuid[])', [id, periods]))[0];
const setPeriods = (uid, id, periods, handout, answers, was) => call(uid, 'set_notes_periods($1, $2::uuid[], $3::uuid[], $4::uuid[], $5::jsonb)', [id, periods, handout, answers, JSON.stringify(was)]);
/** Gives these periods the answer key, with the handout, or takes the answer key back. */
const give = async (uid, id, periods, given = true) => setPeriods(uid, id, periods, periods, given ? periods : [], await has(id, periods));
/** The parts someone can read, in order. */
const parts = async (uid, id) => (await s.as(uid, 'select part from public.note_parts where note_id = $1 order by part', [id])).map((r) => r.part);
const opens = async (uid, file) => {
  const row = (await s.as(uid, 'select 1 from public.content_files where id = $1', [file.id])).length;
  const object = (await s.as(uid, `select 1 from storage.objects where bucket_id = 'content-files' and name = $1`, [file.path])).length;
  assert.equal(row, object, 'the file and its row open together');
  return row === 1;
};

/** A class with two periods, a student in each with an observer, a student elsewhere, and two sets of notes: Google files, and stored files. */
async function setup() {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Biology', ['P1', 'P2']);
  const [p1, p2] = c.periods.map((p) => p.id);
  const unit = await call(t, "create_unit($1, 'Unit 1')", [c.courseId]);
  const notes = await newNotes(t, c.courseId, unit, { slides: SLIDES, student: PAGE, finished: KEY });
  const files = { slides: await storedFile(t, 'Slides.pdf'), student: await storedFile(t, 'Page.pdf'), finished: await storedFile(t, 'Key.pdf') };
  const stored = await newNotes(t, c.courseId, unit, Object.fromEntries(Object.entries(files).map(([k, f]) => [k, { file_id: f.id }])), 'Tissues');
  const ana = await enrollStudent(s, c.periods[0].code, 'ana');
  const ben = await enrollStudent(s, c.periods[1].code, 'ben');
  const anaObserver = await createUser(s, 'ana-observer');
  await linkObserver(s, anaObserver, ana);
  const benObserver = await createUser(s, 'ben-observer');
  await linkObserver(s, benObserver, ben);
  const t2 = await createTeacher(s, admin);
  const c2 = await createCourse(s, t2, 'Physics', ['P1']);
  const outsider = await enrollStudent(s, c2.periods[0].code, 'outside');
  return { t, t2, c, c2, p1, p2, unit, notes, stored, files, ana, ben, anaObserver, benObserver, outsider };
}

test('notes are one hidden entry in the unit\'s list, with a part for each file', async () => {
  const x = await setup();
  assert.deepEqual((await s.owner('select kind, position from public.activities where unit_id = $1 order by position', [x.unit])), [{ kind: 'notes', position: 1 }, { kind: 'notes', position: 2 }]);
  assert.deepEqual(await s.owner('select title, visible from public.unit_notes where id = $1', [x.notes]), [{ title: 'Cells', visible: false }]);
  assert.deepEqual(await parts(x.t, x.notes), ['finished', 'slides', 'student']);
  const uses = await s.owner('select item_kind from public.content_file_uses where item_id = $1 order by 1', [x.stored]);
  assert.deepEqual(uses.map((u) => u.item_kind), ['note_finished', 'note_slides', 'note_student']);
});

test('hidden notes: no student, observer or other teacher reads a part or opens a file', async () => {
  const x = await setup();
  for (const who of [x.ana, x.ben, x.outsider, x.anaObserver, x.t2]) {
    for (const id of [x.notes, x.stored]) assert.deepEqual(await parts(who, id), []);
    for (const f of Object.values(x.files)) assert.equal(await opens(who, f), false);
  }
});

test('shown: students get the handout only; the answer key once their own period has it; the slides never', async () => {
  const x = await setup();
  for (const id of [x.notes, x.stored]) await show(x.t, id);
  for (const who of [x.ana, x.ben]) {
    for (const id of [x.notes, x.stored]) assert.deepEqual(await parts(who, id), ['student']);
    assert.deepEqual([await opens(who, x.files.student), await opens(who, x.files.finished), await opens(who, x.files.slides)], [true, false, false]);
  }
  for (const id of [x.notes, x.stored]) await give(x.t, id, [x.p1]);
  for (const id of [x.notes, x.stored]) {
    assert.deepEqual(await parts(x.ana, id), ['finished', 'student']);
    assert.deepEqual(await parts(x.ben, id), ['student'], 'the other period waits');
    assert.deepEqual(await parts(x.outsider, id), []);
  }
  assert.deepEqual([await opens(x.ana, x.files.finished), await opens(x.ana, x.files.slides)], [true, false]);
  assert.deepEqual([await opens(x.ben, x.files.finished), await opens(x.anaObserver, x.files.finished), await opens(x.benObserver, x.files.finished)], [false, true, false]);
  assert.equal(await opens(x.outsider, x.files.finished), false);
  // A student can't see which periods have it.
  assert.deepEqual(await s.as(x.ben, 'select * from public.note_gives where note_id = $1', [x.notes]), []);
  // Taken back.
  await give(x.t, x.stored, [x.p1], false);
  assert.deepEqual(await parts(x.ana, x.stored), ['student']);
  assert.equal(await opens(x.ana, x.files.finished), false);
});

test('a given answer key closes when the notes or their unit are hidden', async () => {
  const x = await setup();
  await give(x.t, x.stored, [x.p1, x.p2]);
  assert.equal((await s.owner('select visible from public.unit_notes where id = $1', [x.stored]))[0].visible, true, 'giving it shows the notes');
  assert.equal(await opens(x.ana, x.files.finished), true);
  await show(x.t, x.stored, false);
  assert.deepEqual([await parts(x.ana, x.stored), await opens(x.ana, x.files.finished), await opens(x.anaObserver, x.files.finished)], [[], false, false]);
  await show(x.t, x.stored, true);
  await call(x.t, 'set_unit_visibility($1, true, null)', [x.unit]);
  assert.deepEqual([await parts(x.ana, x.stored), await opens(x.ana, x.files.finished), await opens(x.anaObserver, x.files.finished)], [[], false, false]);
});

test('a student who leaves the period loses the answer key', async () => {
  const x = await setup();
  await give(x.t, x.stored, [x.p1]);
  await call(x.t, 'remove_student($1, $2)', [x.p1, x.ana]);
  assert.deepEqual([await parts(x.ana, x.stored), await opens(x.ana, x.files.finished)], [[], false]);
});

test('an observer reads what their student can, and is never sent the slides', async () => {
  const x = await setup();
  const read = (who, student, id) => call(who, "family_reading($1, $2, 'notes', $3)", [student, x.c.courseId, id]);
  assert.equal(await read(x.anaObserver, x.ana, x.notes), null, 'hidden');
  await show(x.t, x.notes);
  await give(x.t, x.notes, [x.p1]);
  const r = await read(x.anaObserver, x.ana, x.notes);
  assert.equal(r.title, 'Cells');
  assert.deepEqual(r.parts.map((p) => p.part).sort(), ['finished', 'student']);
  assert.deepEqual((await read(x.benObserver, x.ben, x.notes)).parts.map((p) => p.google_id), [PAGE.google_id]);
  assert.equal(await read(x.benObserver, x.ana, x.notes), null);
  // Nothing for students in it: nothing to read.
  const onlySlides = await newNotes(x.t, x.c.courseId, x.unit, { slides: SLIDES });
  await show(x.t, onlySlides);
  assert.equal(await read(x.anaObserver, x.ana, onlySlides), null);
});

/** What a student and their observer can reach of the stored notes: the row in the class, the overview, the parts, the videos, and each file. */
async function reach(x, who, observer, student) {
  const studying = async (r) => JSON.stringify(await r).includes(x.stored);
  const seen = {
    row: (await s.as(who, 'select 1 from public.activities where note_id = $1', [x.stored])).length === 1,
    title: (await s.as(who, 'select 1 from public.unit_notes where id = $1', [x.stored])).length === 1,
    overview: await studying(call(who, 'my_class_overview($1)', [x.c.courseId])),
    parts: await parts(who, x.stored),
    videos: (await s.as(who, 'select title from public.note_videos where note_id = $1 order by title', [x.stored])).map((v) => v.title),
    files: [await opens(who, x.files.student), await opens(who, x.files.finished), await opens(who, x.files.slides)],
  };
  const read = await call(observer, "family_reading($1, $2, 'notes', $3)", [student, x.c.courseId, x.stored]);
  const family = {
    row: read !== null, title: read !== null,
    overview: await studying(call(observer, 'family_class_overview($1, $2)', [student, x.c.courseId])),
    parts: (read?.parts ?? []).map((p) => p.part).sort(),
    videos: (read?.videos ?? []).map((v) => v.title).sort(),
    files: [await opens(observer, x.files.student), await opens(observer, x.files.finished), await opens(observer, x.files.slides)],
  };
  assert.deepEqual(family, seen, 'an observer reaches what their student does');
  return seen;
}
const NOTHING = { row: false, title: false, overview: false, parts: [], videos: [], files: [false, false, false] };
const HANDOUT = { row: true, title: true, overview: true, parts: ['student'], videos: ['With the handout'], files: [true, false, false] };
const BOTH = { row: true, title: true, overview: true, parts: ['finished', 'student'], videos: ['With the answers', 'With the handout'], files: [true, true, false] };

test('by period: one that waits reaches nothing of the notes, and no period gets the answer key or its videos before it\'s given', async () => {
  const x = await setup();
  await call(x.t, 'set_current_unit($1, $2)', [x.c.courseId, x.unit]);
  for (const [title, comes_with] of [['With the handout', 'student'], ['With the answers', 'finished']]) await video(x.t, x.stored, { ...VIDEO, title, comes_with });
  const all = [x.p1, x.p2];
  const is = async (ana, ben, say) => {
    assert.deepEqual(await reach(x, x.ana, x.anaObserver, x.ana), ana, `${say}: Period 1`);
    assert.deepEqual(await reach(x, x.ben, x.benObserver, x.ben), ben, `${say}: Period 2`);
    assert.deepEqual(await parts(x.outsider, x.stored), []);
  };
  const set = async (handout, answers) => setPeriods(x.t, x.stored, all, handout, answers, await has(x.stored, all));
  await is(NOTHING, NOTHING, 'hidden');
  await show(x.t, x.stored);
  await is(HANDOUT, HANDOUT, 'shown: every period has the handout, and nobody the answer key');
  await set(all, all);
  await is(BOTH, BOTH, 'given to every period at once');
  await set([x.p1], []);
  await is(HANDOUT, NOTHING, 'the answer key taken back, and Period 2 waits');
  await set([x.p1], [x.p1]);
  await is(BOTH, NOTHING, 'Period 1 has both');
  await set(all, [x.p1]);
  await is(BOTH, HANDOUT, 'Period 2 has the handout');
  await set([x.p2], [x.p2]);
  await is(NOTHING, BOTH, 'the other way round');
  // The eye hides it all, and shows it again as it was set.
  await show(x.t, x.stored, false);
  await is(NOTHING, NOTHING, 'hidden again');
  await show(x.t, x.stored);
  await is(NOTHING, BOTH, 'shown again');
  await call(x.t, 'set_unit_visibility($1, true, null)', [x.unit]);
  assert.deepEqual([await parts(x.ben, x.stored), await opens(x.ben, x.files.finished)], [[], false], 'its unit is hidden');
  await call(x.t, 'set_unit_visibility($1, false, null)', [x.unit]);
  // No period at all is hidden, and who waited before still does. The answer key was taken back.
  await set([], []);
  await is(NOTHING, NOTHING, 'no period');
  await show(x.t, x.stored);
  await is(NOTHING, HANDOUT, 'Period 1 waited, and still does');
  await set(all, []);
  await set([], []);
  await show(x.t, x.stored);
  await is(HANDOUT, HANDOUT, 'nobody waited: shown to everyone');
});

test('by period: a period waits even if a stray row says it has the answer key, and which periods have what stays the teacher\'s', async () => {
  const x = await setup();
  await setPeriods(x.t, x.stored, [x.p1, x.p2], [x.p1], [x.p1], { handout: [], answers: [] });
  await s.owner('insert into public.note_gives (note_id, class_id, teacher_id) values ($1, $2, $3)', [x.stored, x.p2, x.t]);
  assert.deepEqual([await parts(x.ben, x.stored), await opens(x.ben, x.files.finished), await opens(x.benObserver, x.files.finished)], [[], false, false]);
  for (const who of [x.ana, x.ben, x.t2]) assert.deepEqual(await s.as(who, 'select 1 from public.note_waits where note_id = $1', [x.stored]), []);
  await rejects(s.as(x.t, 'delete from public.note_waits where note_id = $1', [x.stored]), '42501');
  for (const who of [x.ana, x.t2]) await rejects(setPeriods(who, x.stored, [x.p1], [x.p1], [x.p1], { handout: [x.p1], answers: [x.p1] }), '42501');
});

test('by period: a page behind changes nothing; the answer key needs the handout; a student who moves gets what the new period has', async () => {
  const x = await setup();
  const all = [x.p1, x.p2];
  await setPeriods(x.t, x.notes, all, all, all, { handout: [], answers: [] });
  await setPeriods(x.t, x.notes, all, all, [x.p1], { handout: all, answers: all });
  // Another window still says both have the answer key, and gives nobody anything back.
  await rejects(setPeriods(x.t, x.notes, all, [x.p1], [x.p1], { handout: all, answers: all }), '22023', /changed somewhere else/);
  await rejects(setPeriods(x.t, x.notes, all, all, all, null), '22023', /changed somewhere else/);
  assert.deepEqual(await parts(x.ben, x.notes), ['student']);
  await rejects(setPeriods(x.t, x.notes, all, [x.p1], all, await has(x.notes, all)), '22023', /has the handout too/);
  await rejects(setPeriods(x.t, x.notes, [x.p1], all, [], await has(x.notes, [x.p1])), '22023', /has the handout too/);
  await setPeriods(x.t, x.notes, all, [x.p2], [], await has(x.notes, all));
  assert.deepEqual(await parts(x.ana, x.notes), []);
  await call(x.t, 'move_student_period($1, $2, $3)', [x.ana, x.p1, x.p2]);
  assert.deepEqual(await parts(x.ana, x.notes), ['student'], 'in Period 2 now');
});

/** A period added to the class now, with a student in it. */
async function laterPeriod(x, section) {
  const [{ id }] = await asClassMaker(s, x.t, "select public.create_class('Biology', $1, '2026-27') as id", [section]);
  const [{ code, same }] = await s.owner(`select j.code, c.course_id = $2 as same from public.classes c join public.class_join_codes j on j.class_id = c.id where c.id = $1`, [id, x.c.courseId]);
  assert.equal(same, true, 'in the same class');
  return { id, student: await enrollStudent(s, code, 'later') };
}

test('by period: one added later waits once any does, and otherwise has the handout at once', async () => {
  const x = await setup();
  const all = [x.p1, x.p2];
  await show(x.t, x.stored);
  await setPeriods(x.t, x.notes, all, [x.p1], [x.p1], { handout: [], answers: [] });
  const third = await laterPeriod(x, 'Period 3');
  assert.deepEqual([await parts(third.student, x.stored), await parts(third.student, x.notes)], [['student'], []]);
  assert.deepEqual(await has(x.notes, [...all, third.id]), { handout: [x.p1], answers: [x.p1] }, 'and the teacher sees that it waits');
  // Given to every period again: the next one has it at once.
  const every = [...all, third.id];
  await setPeriods(x.t, x.notes, every, every, [], await has(x.notes, every));
  assert.deepEqual(await parts(third.student, x.notes), ['student']);
  assert.deepEqual(await parts((await laterPeriod(x, 'Period 4')).student, x.notes), ['student']);
});

test('by period: one that was put away waits with the others, and still does when it is brought back', async () => {
  const x = await setup();
  const third = await laterPeriod(x, 'Period 3');
  await call(x.t, 'archive_class($1)', [x.p2]);
  const open = [x.p1, third.id];
  await setPeriods(x.t, x.stored, open, [x.p1], [x.p1], { handout: [], answers: [] });
  assert.deepEqual(await parts(x.ben, x.stored), [], 'put away');
  await call(x.t, 'unarchive_class($1)', [x.p2]);
  assert.deepEqual([await parts(x.ben, x.stored), await parts(x.ana, x.stored)], [[], ['finished', 'student']], 'brought back');
  assert.deepEqual((await has(x.stored, [x.p1, x.p2, third.id])).handout, [x.p1]);
  // One the teacher chose to wait, then put away: another change doesn't give it anything.
  await setPeriods(x.t, x.stored, [x.p1, x.p2, third.id], open, [], await has(x.stored, [x.p1, x.p2, third.id]));
  await call(x.t, 'archive_class($1)', [x.p2]);
  await setPeriods(x.t, x.stored, open, open, open, await has(x.stored, open));
  assert.deepEqual(await parts(x.ben, x.stored), []);
});

test('by period: when two classes become one, each one\'s periods wait for what the other gave to some only', async () => {
  const x = await setup();
  const other = await createCourse(s, x.t, 'Biology B', ['Period 8']);
  const eve = await enrollStudent(s, other.periods[0].code, 'eve');
  await show(x.t, x.stored);
  await setPeriods(x.t, x.notes, [x.p1, x.p2], [x.p1], [], { handout: [], answers: [] });
  await call(x.t, 'merge_courses($1, $2)', [x.c.courseId, other.courseId]);
  assert.deepEqual([await parts(eve, x.stored), await parts(eve, x.notes), await parts(x.ana, x.notes)], [['student'], [], ['student']]);
});

test('by period: Undo by a teacher with one period hides the notes and leaves the others as they were', async () => {
  const x = await setup();
  const partner = await createTeacher(s, admin);
  await call(x.t, "add_class_teacher($1, $2, 'co_teacher', $3::uuid[], null, true)", [x.c.courseId, partner, [x.p1]]);
  const undo = (id, handout) => call(partner, 'set_notes_periods($1, $2::uuid[], $3::uuid[], $4::uuid[], $5::jsonb, true)', [id, [x.p1], handout, [], JSON.stringify({ handout: [x.p1], answers: [x.p1] })]);
  await setPeriods(partner, x.stored, [x.p1], [x.p1], [x.p1], { handout: [], answers: [] });
  await undo(x.stored, [x.p1]);
  assert.deepEqual([await parts(x.ana, x.stored), await parts(x.ben, x.stored)], [[], []], 'hidden again');
  await show(x.t, x.stored);
  assert.deepEqual([await parts(x.ana, x.stored), await parts(x.ben, x.stored)], [['student'], ['student']], 'nobody waits');
  // Period 2 waits because its own teacher chose that: Undo leaves it.
  await setPeriods(x.t, x.stored, [x.p1, x.p2], [x.p1], [], await has(x.stored, [x.p1, x.p2]));
  await show(x.t, x.stored, false);
  await setPeriods(partner, x.stored, [x.p1], [x.p1], [x.p1], { handout: [], answers: [] });
  await undo(x.stored, [x.p1]);
  await show(x.t, x.stored);
  assert.deepEqual([await parts(x.ana, x.stored), await parts(x.ben, x.stored)], [['student'], []]);
  // Unticking the last period by the one who has it gives the other nothing.
  await setPeriods(partner, x.stored, [x.p1], [], [], { handout: [x.p1], answers: [] });
  await show(partner, x.stored);
  assert.deepEqual([await parts(x.ana, x.stored), await parts(x.ben, x.stored)], [['student'], []]);
});

test('by period: a teacher with one period sets theirs; the others stay as they are, or wait', async () => {
  const x = await setup();
  const partner = await createTeacher(s, admin);
  await call(x.t, "add_class_teacher($1, $2, 'co_teacher', $3::uuid[], null, true)", [x.c.courseId, partner, [x.p1]]);
  await setPeriods(partner, x.stored, [x.p1], [x.p1], [x.p1], { handout: [], answers: [] });
  assert.deepEqual([await parts(x.ana, x.stored), await parts(x.ben, x.stored)], [['finished', 'student'], []], 'hidden until now: Period 2 waits');
  await setPeriods(x.t, x.stored, [x.p2], [x.p2], [x.p2], await has(x.stored, [x.p2]));
  await setPeriods(partner, x.stored, [x.p1], [], [], await has(x.stored, [x.p1]));
  assert.deepEqual([await parts(x.ana, x.stored), await parts(x.ben, x.stored)], [[], ['finished', 'student']], 'Period 2 keeps what it had');
  await rejects(setPeriods(partner, x.stored, [x.p1, x.p2], [x.p1], [], { handout: [x.p2], answers: [x.p2] }), '42501');
});

test('only checked Google ids and the teacher\'s own files are kept; notes need a name and at least one file', async () => {
  const x = await setup();
  const make = (p, title) => newNotes(x.t, x.c.courseId, x.unit, p, title);
  for (const bad of [
    { provider: 'docs', google_id: 'd:../../etc' }, { provider: 'docs', google_id: 'https://docs.google.com/document/d/abcdefghijkl' },
    { provider: 'youtube', google_id: 'dQw4w9WgXcQ' }, { provider: 'drive', google_id: 'd:abcdefghijkl' }, { provider: 'docs' }, {},
  ]) await rejects(make({ student: bad }), '22023', /isn't a link/);
  await rejects(make({}), '22023', /at least one file/);
  await rejects(make({ student: null }), '22023', /at least one file/);
  await rejects(make({ student: PAGE }, '  '), '22023', /title/);
  await rejects(make({ answers: PAGE }), '22023', /part/);
  const theirs = await storedFile(x.t2, 'Theirs.pdf');
  await rejects(make({ student: { file_id: theirs.id } }), '22023', /isn't one of yours/);
});

test('changing a part: another file, none, a check\'s result; taking the answer key out takes it back from everyone', async () => {
  const x = await setup();
  await give(x.t, x.stored, [x.p1]);
  const next = await storedFile(x.t, 'Key 2.pdf');
  await call(x.t, "save_notes_part($1, 'finished', $2::jsonb)", [x.stored, JSON.stringify({ file_id: next.id })]);
  assert.deepEqual([await opens(x.ana, next), await opens(x.ana, x.files.finished)], [true, false], 'the period has the new one, not the old one');
  await rejects(call(x.t, 'forget_content_file($1)', [next.id]), '22023', /still used/);
  await call(x.t, 'forget_content_file($1)', [x.files.finished.id]);
  await call(x.t, "save_notes_part($1, 'finished', null)", [x.stored]);
  await call(x.t, "save_notes_part($1, 'finished', $2::jsonb)", [x.stored, JSON.stringify(KEY)]);
  assert.deepEqual(await parts(x.ana, x.stored), ['student'], 'a new answer key isn\'t given by itself');
  await call(x.t, "save_notes_part($1, 'finished', null)", [x.stored]);
  await rejects(give(x.t, x.stored, [x.p1]), '22023', /answer key first/);
  await call(x.t, "save_notes_part($1, 'slides', null)", [x.stored]);
  await rejects(call(x.t, "save_notes_part($1, 'student', null)", [x.stored]), '22023', /at least one file/);
  // A check's result is kept only for the file that was checked.
  await call(x.t, "save_notes_sharing($1, 'student', $2, 'closed', true)", [x.notes, PAGE.google_id]);
  await call(x.t, "save_notes_sharing($1, 'student', 'd:someOtherFile1', 'open', false)", [x.notes]);
  assert.deepEqual(await s.owner("select sharing, school from public.note_parts where note_id = $1 and part = 'student'", [x.notes]), [{ sharing: 'closed', school: true }]);
  await call(x.t, "rename_notes($1, ' Cells and organelles ')", [x.notes]);
  assert.equal((await one(x.t, 'select title from public.unit_notes where id = $1', [x.notes])).title, 'Cells and organelles');
});

test('only the class\'s teachers change notes, and only through the functions', async () => {
  const x = await setup();
  await show(x.t, x.notes);
  for (const who of [x.ana, x.t2]) {
    await rejects(newNotes(who, x.c.courseId, x.unit, { student: PAGE }), '42501');
    await rejects(call(who, "rename_notes($1, 'Mine')", [x.notes]), '42501');
    await rejects(call(who, "save_notes_part($1, 'student', null)", [x.notes]), '42501');
    await rejects(call(who, "save_notes_sharing($1, 'student', $2, 'open', true)", [x.notes, PAGE.google_id]), '42501');
    await rejects(give(who, x.notes, [x.p1]), '42501');
  }
  // Another class's period, even the teacher's own.
  const other = await createCourse(s, x.t, 'Chemistry', ['P5']);
  await rejects(give(x.t, x.notes, [other.periods[0].id]), '42501');
  for (const who of [x.t, x.ana]) {
    await rejects(s.as(who, 'insert into public.note_gives (note_id, class_id, teacher_id) values ($1, $2, $3)', [x.notes, x.p1, who]), '42501');
    await rejects(s.as(who, 'update public.note_parts set school = true where note_id = $1', [x.notes]), '42501');
  }
});

test('co-teachers: one with a period gives it there and nowhere else; a helper reads and changes nothing', async () => {
  const x = await setup();
  const add = (who, role, periods) => call(x.t, 'add_class_teacher($1, $2, $3, $4::uuid[], null, true)', [x.c.courseId, who, role, periods]);
  const [co, partner, helper] = [await createTeacher(s, admin), await createTeacher(s, admin), await createTeacher(s, admin)];
  await add(co, 'co_teacher', null);
  await add(partner, 'co_teacher', [x.p1]);
  await add(helper, 'helper', [x.p1]);
  for (const who of [co, partner, helper]) {
    assert.deepEqual(await parts(who, x.stored), ['finished', 'slides', 'student']);
    assert.equal(await opens(who, x.files.slides), true);
  }
  await give(partner, x.stored, [x.p1]);
  await rejects(give(partner, x.stored, [x.p2]), '42501');
  await rejects(give(helper, x.stored, [x.p1], false), '42501');
  await give(co, x.stored, [x.p2]);
  assert.deepEqual((await s.as(partner, 'select class_id from public.note_gives where note_id = $1', [x.stored])).map((g) => g.class_id), [x.p1]);
  assert.equal((await s.as(co, 'select class_id from public.note_gives where note_id = $1', [x.stored])).length, 2);
  // A co-teacher's own file in the class's notes: the class's teacher opens it too.
  const file = await storedFile(co, 'From co.pdf');
  const made = await newNotes(co, x.c.courseId, x.unit, { student: { file_id: file.id } }, 'From a co-teacher');
  assert.equal((await s.owner('select teacher_id from public.unit_notes where id = $1', [made]))[0].teacher_id, x.t);
  assert.equal(await opens(x.t, file), true);
});

test('a copied class has the same files, hidden outside a unit, and nobody has the answer key yet; undo takes them back', async () => {
  const x = await setup();
  await give(x.t, x.stored, [x.p1]);
  const now = await createCourse(s, x.t, 'Biology', ['P1'], '2027-28');
  const r = await call(x.t, 'copy_class($1, $2, null, true)', [x.c.courseId, now.courseId]);
  const copies = await s.owner(`select n.id, n.title, n.teacher_id from public.unit_notes n join public.activities a on a.note_id = n.id where a.course_id = $1 and a.kind = 'notes' order by n.title`, [now.courseId]);
  assert.deepEqual(copies.map((n) => n.title), ['Cells', 'Tissues']);
  assert.deepEqual(await parts(x.t, copies[1].id), ['finished', 'slides', 'student']);
  assert.equal((await s.owner('select 1 from public.note_gives where note_id = $1', [copies[1].id])).length, 0);
  const same = await s.owner('select google_id, sharing from public.note_parts where note_id = $1 order by part', [copies[0].id]);
  assert.deepEqual(same, [{ google_id: KEY.google_id, sharing: 'open' }, { google_id: SLIDES.google_id, sharing: 'closed' }, { google_id: PAGE.google_id, sharing: 'open' }]);
  await call(x.t, 'undo_class_copy($1)', [r.copy_id]);
  assert.equal((await s.owner('select 1 from public.note_parts where note_id = any($1::uuid[])', [copies.map((n) => n.id)])).length, 0);
  assert.equal(await opens(x.t, x.files.student), true);
});

test('a past class\'s notes stay as they are; removing notes takes their parts and frees their files', async () => {
  const x = await setup();
  await call(x.t, 'remove_unit_note($1)', [x.stored]);
  assert.deepEqual(await s.owner('select 1 from public.note_parts where note_id = $1', [x.stored]), []);
  assert.deepEqual(await s.owner('select 1 from public.content_file_uses where item_id = $1', [x.stored]), []);
  await call(x.t, 'forget_content_file($1)', [x.files.student.id]);
  await s.owner('update public.courses set closed_at = now() where id = $1', [x.c.courseId]);
  await rejects(give(x.t, x.notes, [x.p1]), '55000');
  await rejects(call(x.t, "save_notes_part($1, 'slides', null)", [x.notes]), '55000');
  await rejects(call(x.t, "rename_notes($1, 'New')", [x.notes]), '55000');
  // The next file's school years start with no class closed.
  await s.owner('update public.courses set closed_at = null where id = $1', [x.c.courseId]);
});

test('the Overview\'s study list has notes a student can open, never ones with nothing for them', async () => {
  const x = await setup();
  await call(x.t, 'set_current_unit($1, $2)', [x.c.courseId, x.unit]);
  await show(x.t, x.notes);
  const onlyKey = await newNotes(x.t, x.c.courseId, x.unit, { finished: KEY }, 'Key only');
  await give(x.t, onlyKey, [x.p1]);
  const slides = await newNotes(x.t, x.c.courseId, x.unit, { slides: SLIDES }, 'Slides only');
  await show(x.t, slides);
  const study = async (who) => JSON.stringify(await call(who, 'my_class_overview($1)', [x.c.courseId]));
  const [ana, ben] = [await study(x.ana), await study(x.ben)];
  assert.ok(ana.includes(x.notes) && ana.includes(onlyKey) && !ana.includes(slides));
  assert.ok(ben.includes(x.notes) && !ben.includes(onlyKey));
});

const VIDEO = { provider: 'drive', video_id: 'madeUpRecording01', start_seconds: null, sharing: 'open', school: false, title: 'Walking through the slides', comes_with: 'student' };
const YOUTUBE = { ...VIDEO, provider: 'youtube', video_id: 'dQw4w9WgXcQ', start_seconds: 90, title: 'The answers', comes_with: 'finished' };
const video = (uid, note, v, id = null) => call(uid, 'save_notes_video($1, $2, $3::jsonb)', [note, id, JSON.stringify(v)]);
/** The titles of the videos someone can read, in order. */
const videos = async (uid, id) => (await s.as(uid, 'select title from public.note_videos where note_id = $1 order by position', [id])).map((r) => r.title);

test('videos: each opens with the handout or with the answer key, for students and observers alike', async () => {
  const x = await setup();
  await video(x.t, x.notes, VIDEO);
  await video(x.t, x.notes, YOUTUBE);
  for (const who of [x.ana, x.anaObserver, x.outsider, x.t2]) assert.deepEqual(await videos(who, x.notes), [], 'hidden');
  await show(x.t, x.notes);
  for (const who of [x.ana, x.ben]) assert.deepEqual(await videos(who, x.notes), [VIDEO.title]);
  await give(x.t, x.notes, [x.p1]);
  assert.deepEqual([await videos(x.ana, x.notes), await videos(x.ben, x.notes), await videos(x.outsider, x.notes), await videos(x.t2, x.notes)], [[VIDEO.title, YOUTUBE.title], [VIDEO.title], [], []]);
  const read = async (who, student) => (await call(who, "family_reading($1, $2, 'notes', $3)", [student, x.c.courseId, x.notes])).videos.map((v) => v.title);
  assert.deepEqual([await read(x.anaObserver, x.ana), await read(x.benObserver, x.ben)], [[VIDEO.title, YOUTUBE.title], [VIDEO.title]]);
  await show(x.t, x.notes, false);
  assert.deepEqual([await videos(x.ana, x.notes), await videos(x.anaObserver, x.notes)], [[], []]);
});

test('videos: added, changed, put in order, removed; only checked ids from four sites', async () => {
  const x = await setup();
  const a = await video(x.t, x.notes, VIDEO);
  const b = await video(x.t, x.notes, YOUTUBE);
  const c = await video(x.t, x.notes, { ...VIDEO, title: ' Extra ' });
  await call(x.t, 'order_notes_videos($1, $2::uuid[])', [x.notes, [c, a]]);
  assert.deepEqual(await videos(x.t, x.notes), ['Extra', VIDEO.title, YOUTUBE.title], 'one left out goes last');
  await video(x.t, x.notes, { comes_with: 'finished' }, c);
  await video(x.t, x.notes, { title: 'More', provider: 'vimeo', video_id: '76979871:abc123', start_seconds: null, sharing: 'unknown' }, c);
  await call(x.t, 'save_notes_video_sharing($1, $2, $3, $4, true)', [x.notes, c, 'anotherVideo1', 'closed']);
  assert.deepEqual(await s.owner('select title, provider, comes_with, sharing, school from public.note_videos where id = $1', [c]), [{ title: 'More', provider: 'vimeo', comes_with: 'finished', sharing: 'unknown', school: false }]);
  await call(x.t, 'save_notes_video_sharing($1, $2, $3, $4, null)', [x.notes, c, '76979871:abc123', 'open']);
  assert.equal((await s.owner('select sharing from public.note_videos where id = $1', [c]))[0].sharing, 'open');
  for (const bad of [{ video_id: 'https://youtu.be/dQw4w9WgXcQ' }, { provider: 'docs' }, { provider: 'youtube', video_id: 'short' }, { title: ' ' }, { title: null }, { comes_with: 'slides' }]) {
    await rejects(video(x.t, x.notes, { ...VIDEO, ...bad }), '22023', /needs a title, and a link/);
  }
  await rejects(video(x.t, x.stored, { title: 'Mine' }, a), '22023', /isn't in these notes/);
  await call(x.t, 'remove_notes_video($1, $2)', [x.notes, b]);
  assert.deepEqual(await videos(x.t, x.notes), ['More', VIDEO.title]);
});

test('videos: notes can be only videos; the answer key is given for them too, and gone from everyone once nothing comes with it', async () => {
  const x = await setup();
  const id = await newNotes(x.t, x.c.courseId, x.unit, { slides: SLIDES }, 'Videos only');
  const answers = await video(x.t, id, YOUTUBE);
  await call(x.t, "save_notes_part($1, 'slides', null)", [id]);
  await rejects(call(x.t, 'remove_notes_video($1, $2)', [id, answers]), '22023', /at least one file or video/);
  await show(x.t, id);
  await give(x.t, id, [x.p1]);
  const listed = async (who) => JSON.stringify(await call(who, 'my_class_overview($1)', [x.c.courseId])).includes(id);
  await call(x.t, 'set_current_unit($1, $2)', [x.c.courseId, x.unit]);
  assert.deepEqual([await listed(x.ana), await listed(x.ben)], [true, false]);
  // Its one video now comes with the handout: everyone has it, and no period has an answer key.
  await video(x.t, id, { comes_with: 'student' }, answers);
  assert.deepEqual([await listed(x.ana), await listed(x.ben)], [true, true]);
  assert.deepEqual(await s.owner('select 1 from public.note_gives where note_id = $1', [id]), []);
  await rejects(give(x.t, id, [x.p1]), '22023', /answer key first/);
  // Taking out the file leaves a given video given.
  await video(x.t, x.notes, YOUTUBE);
  await give(x.t, x.notes, [x.p1]);
  await call(x.t, "save_notes_part($1, 'finished', null)", [x.notes]);
  assert.deepEqual([await videos(x.ana, x.notes), await videos(x.ben, x.notes)], [[YOUTUBE.title], []]);
});

test('videos: only the class\'s teachers change them, only through the functions, never in a past class; a copy has them', async () => {
  const x = await setup();
  const a = await video(x.t, x.notes, VIDEO);
  await give(x.t, x.notes, [x.p1]);
  const co = await createTeacher(s, admin);
  await call(x.t, "add_class_teacher($1, $2, 'co_teacher', null, null, true)", [x.c.courseId, co]);
  const theirs = await video(co, x.notes, YOUTUBE);
  await video(co, x.notes, { title: VIDEO.title }, a);
  await call(co, 'order_notes_videos($1, $2::uuid[])', [x.notes, [a, theirs]]);
  assert.deepEqual(await videos(co, x.notes), [VIDEO.title, YOUTUBE.title]);
  assert.deepEqual(await videos(x.t, x.notes), [VIDEO.title, YOUTUBE.title]);
  for (const who of [x.ana, x.t2]) {
    await rejects(video(who, x.notes, VIDEO), '42501');
    await rejects(video(who, x.notes, { title: 'Mine' }, a), '42501');
    await rejects(call(who, 'remove_notes_video($1, $2)', [x.notes, a]), '42501');
    await rejects(call(who, 'order_notes_videos($1, $2::uuid[])', [x.notes, [a]]), '42501');
    await rejects(call(who, "save_notes_video_sharing($1, $2, $3, 'open', true)", [x.notes, a, VIDEO.video_id]), '42501');
  }
  await rejects(s.as(x.t, 'update public.note_videos set title = $2 where id = $1', [a, 'Mine']), '42501');
  const now = await createCourse(s, x.t, 'Biology', ['P1'], '2027-28');
  await call(x.t, 'copy_class($1, $2, null, true)', [x.c.courseId, now.courseId]);
  const [copy] = await s.owner("select n.id from public.unit_notes n join public.activities a on a.note_id = n.id where a.course_id = $1 and n.title = 'Cells'", [now.courseId]);
  assert.deepEqual(await s.owner('select title, video_id, start_seconds, comes_with from public.note_videos where note_id = $1 order by position', [copy.id]),
    [VIDEO, YOUTUBE].map((v) => ({ title: v.title, video_id: v.video_id, start_seconds: v.start_seconds, comes_with: v.comes_with })));
  await s.owner('update public.courses set closed_at = now() where id = $1', [x.c.courseId]);
  await rejects(video(x.t, x.notes, VIDEO), '55000');
  await rejects(call(x.t, 'remove_notes_video($1, $2)', [x.notes, a]), '55000');
  await s.owner('update public.courses set closed_at = null where id = $1', [x.c.courseId]);
});
