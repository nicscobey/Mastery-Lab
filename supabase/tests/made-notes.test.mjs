// Notes made in STEMwise (docs/made-notes-design.md). What matters most: the
// words behind the blanks, a question's answer, the teaching notes and what's
// only on the screen never reach a student or an observer before the answer
// key is given to their period, in a page, a table or a picture.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createTeacher, createUser, enrollStudent, linkObserver } from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('made-notes');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const call = async (uid, sql, params = []) => (await one(uid, `select public.${sql} as r`, params)).r;
const rejects = (promise, code, text) => assert.rejects(promise, (e) => (assert.equal(e.code, code, e.message), text ? assert.match(e.message, text) : true, true));
const slide = (uid, note, v, id = null, at = null) => call(uid, 'save_notes_slide($1, $2, $3, $4::jsonb)', [note, id, at, JSON.stringify(v)]);
const read = async (uid, note, part) => (await call(uid, 'read_made_notes($1, $2)', [note, part]))?.parts ?? null;
/** Which of these periods have the handout, and the answer key, now. */
const has = async (id, periods) => (await s.owner('select handout, answers from private.notes_periods($1, $2::uuid[])', [id, periods]))[0];
const setPeriods = (uid, id, periods, handout, answers, was) => call(uid, 'set_notes_periods($1, $2::uuid[], $3::uuid[], $4::uuid[], $5::jsonb)', [id, periods, handout, answers, JSON.stringify(was)]);
/** Gives these periods the answer key, with the handout, or takes the answer key back. */
const give = async (uid, id, periods, given = true) => setPeriods(uid, id, periods, periods, given ? periods : [], await has(id, periods));
const show = (uid, note, on = true) => call(uid, 'set_unit_note_visible($1, $2)', [note, on]);

async function picture(uid, name) {
  const sha = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('');
  await s.as(uid, `insert into storage.objects (bucket_id, name, metadata) values ('content-files', $1, jsonb_build_object('size', 1000, 'mimetype', 'image/png'))`, [`${uid}/${sha}`]);
  return call(uid, 'register_content_file($1, $2, null, null)', [sha, name]);
}
const shown = (id) => `<div data-file-picture="${id}" data-alt="" data-caption="" data-size="full"></div>`;
const opens = async (uid, file) => (await s.as(uid, 'select 1 from public.content_files where id = $1', [file])).length === 1;

const WORDS = { title: 'What is a tissue?', body_html: '<p>A <span data-fill>tissue</span> is similar cells.</p>', blank_html: '<p>A <span data-fill="8"></span> is similar cells.</p>', teaching: 'SECRETteaching' };
const ASK = { kind: 'question', title: 'Which systems?', body_html: '<p>Name two.</p>', blank_html: '<p>Name two.</p>', answer_html: '<p>SECRETanswer</p>' };

async function setup() {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Biology', ['P1', 'P2']);
  const [p1, p2] = c.periods.map((p) => p.id);
  const unit = await call(t, "create_unit($1, 'Unit 1')", [c.courseId]);
  const note = await call(t, "new_made_notes($1, $2, null, 'Tissues')", [c.courseId, unit]);
  const [{ id: first }] = await s.as(t, 'select id from public.note_slides where note_id = $1', [note]);
  const pics = { page: await picture(t, 'Page.png'), answer: await picture(t, 'Answer.png'), screen: await picture(t, 'Screen.png') };
  const pic = shown(pics.page);
  await slide(t, note, { ...WORDS, body_html: WORDS.body_html + pic, blank_html: WORDS.blank_html + pic }, first);
  await slide(t, note, { ...ASK, answer_html: ASK.answer_html + shown(pics.answer) });
  await slide(t, note, { kind: 'activity', title: 'SECRETactivity', body_html: shown(pics.screen), blank_html: shown(pics.screen) });
  const ana = await enrollStudent(s, c.periods[0].code, 'ana');
  const ben = await enrollStudent(s, c.periods[1].code, 'ben');
  const observer = await createUser(s, 'observer');
  await linkObserver(s, observer, ana);
  const t2 = await createTeacher(s, admin);
  return { t, t2, c, p1, p2, unit, note, first, pics, ana, ben, observer };
}

test('hidden: only the class\'s teachers read them; shown: the handout with its words taken out', async () => {
  const x = await setup();
  for (const who of [x.ana, x.ben, x.observer, x.t2]) for (const part of ['student', 'finished', 'slides']) assert.equal(await read(who, x.note, part), null);
  await show(x.t, x.note);
  for (const who of [x.ana, x.ben, x.observer]) {
    const page = await read(who, x.note, 'student');
    assert.deepEqual(page.map((r) => r.title), ['What is a tissue?', 'Which systems?'], 'an activity is only on the screen');
    assert.ok(!/SECRET|tissue<|data-fill>/.test(JSON.stringify(page)), JSON.stringify(page));
    assert.equal(await read(who, x.note, 'finished'), null);
    assert.deepEqual(await s.as(who, 'select * from public.note_slides where note_id = $1', [x.note]), []);
    assert.deepEqual([await opens(who, x.pics.page), await opens(who, x.pics.answer), await opens(who, x.pics.screen)], [true, false, false]);
  }
  assert.equal(await read(x.t2, x.note, 'student'), null);
});

test('the answer key: the period that has it, their observer, nobody else; taken back, it closes', async () => {
  const x = await setup();
  await give(x.t, x.note, [x.p1]);
  for (const who of [x.ana, x.observer]) {
    const key = await read(who, x.note, 'finished');
    assert.match(key[0].html, /<span data-fill>tissue<\/span>/);
    assert.match(key[1].answer, /SECRETanswer/);
    assert.ok(!/SECRET(teaching|activity)/.test(JSON.stringify(key)));
    assert.deepEqual([await opens(who, x.pics.answer), await opens(who, x.pics.screen)], [true, false]);
  }
  assert.equal(await read(x.ben, x.note, 'finished'), null);
  assert.equal(await opens(x.ben, x.pics.answer), false);
  await give(x.t, x.note, [x.p1], false);
  assert.equal(await read(x.ana, x.note, 'finished'), null);
  await give(x.t, x.note, [x.p1]);
  await show(x.t, x.note, false);
  assert.deepEqual([await read(x.ana, x.note, 'finished'), await read(x.ana, x.note, 'student')], [null, null]);
});

test('slides: added in a place, changed, put in order, taken out; the last one stays', async () => {
  const x = await setup();
  const titles = async () => (await s.as(x.t, 'select title, position from public.note_slides where note_id = $1 order by position', [x.note])).map((r) => `${r.position} ${r.title}`);
  const made = await slide(x.t, x.note, { title: ' Second ' }, null, 2);
  assert.deepEqual(await titles(), ['1 What is a tissue?', '2 Second', '3 Which systems?', '4 SECRETactivity']);
  await slide(x.t, x.note, { section: 'Warm-up' }, made);
  assert.deepEqual(await s.owner('select section, title, on_handout from public.note_slides where id = $1', [made]), [{ section: 'Warm-up', title: 'Second', on_handout: true }]);
  await call(x.t, 'order_notes_slides($1, $2::uuid[])', [x.note, [made, x.first]]);
  assert.deepEqual((await titles()).slice(0, 3), ['1 Second', '2 What is a tissue?', '3 Which systems?']);
  await call(x.t, 'remove_notes_slide($1, $2)', [x.note, made]);
  assert.deepEqual(await titles(), ['1 What is a tissue?', '2 Which systems?', '3 SECRETactivity']);
  // Off the handout: its picture closes too.
  await show(x.t, x.note);
  assert.equal(await opens(x.ana, x.pics.page), true);
  await slide(x.t, x.note, { on_handout: false }, x.first);
  assert.equal(await opens(x.ana, x.pics.page), false);
  await rejects(slide(x.t, x.note, { body_html: '<p>x</p>' }, x.first), '22023', /Reload/);
  for (const bad of ['<p><span data-fill>tissue</span></p>', '<p><span data-fill="6">tissue</span></p>', '<p><span data-fill="6"><strong>tissue</strong></span></p>']) {
    await rejects(slide(x.t, x.note, { body_html: bad, blank_html: bad }, x.first), '22023', /too long/, 'words left in a blank are never kept');
  }
  const [a, b] = await s.owner('select id from public.note_slides where note_id = $1 order by position', [x.note]);
  await call(x.t, 'remove_notes_slide($1, $2)', [x.note, a.id]);
  await call(x.t, 'remove_notes_slide($1, $2)', [x.note, b.id]);
  const [last] = await s.owner('select id from public.note_slides where note_id = $1', [x.note]);
  await rejects(call(x.t, 'remove_notes_slide($1, $2)', [x.note, last.id]), '22023', /at least one slide/);
});

test('a period that waits reads no handout, types nothing, and gets no answer key', async () => {
  const x = await setup();
  await show(x.t, x.note);
  const [{ class_id: period }] = await s.owner("select class_id from public.class_enrollments where student_id = $1 and status = 'active'", [x.ana]);
  await setPeriods(x.t, x.note, [x.p1, x.p2], [x.p1, x.p2].filter((p) => p !== period), [], await has(x.note, [x.p1, x.p2]));
  for (const part of ['student', 'finished']) assert.equal(await read(x.ana, x.note, part), null);
  await rejects(call(x.ana, 'save_my_notes($1, $2::jsonb)', [x.note, JSON.stringify([])]), '42501');
});

test('two pages on one slide: each saves what it changed, and the same thing changed twice stops', async () => {
  const x = await setup();
  const now = async () => (await s.owner('select title, section, teaching, body_html, blank_html, on_handout from public.note_slides where id = $1', [x.first]))[0];
  const before = await now();
  const first = (v) => slide(x.t, x.note, v, x.first);
  const stops = (v, detail) => assert.rejects(first(v), (e) => e.code === '55000' && e.detail === detail, detail);
  await first({ title: 'Theirs', was: { title: before.title } });
  await first({ teaching: 'Mine', on_handout: false, was: { teaching: before.teaching, on_handout: true } });
  assert.deepEqual(await now(), { ...before, title: 'Theirs', teaching: 'Mine', on_handout: false });
  await stops({ title: 'Mine', section: 'Mine', was: { title: before.title, section: before.section } }, 'clash');
  assert.deepEqual(await now(), { ...before, title: 'Theirs', teaching: 'Mine', on_handout: false }, 'nothing of it was saved');
  // The same change twice (an answer that got lost) isn't a clash.
  await first({ title: 'Theirs', was: { title: before.title } });
  await first({ title: 'Mine', was: { title: 'Theirs' } });
  await stops({ body_html: '<p>x</p>', blank_html: '<p>x</p>', was: { body_html: '<p>older</p>' } }, 'clash');
  assert.equal((await now()).body_html, before.body_html);
});

test('a page that thinks students can\'t see the notes can\'t save words once they can', async () => {
  const x = await setup();
  const SECRET = { body_html: '<p>epithelium</p>', blank_html: '<p>epithelium</p>', hidden: true };
  const try_ = () => slide(x.t, x.note, SECRET, x.first);
  const stops = () => assert.rejects(try_(), (e) => e.code === '55000' && e.detail === 'showing');
  await try_();
  await show(x.t, x.note);
  await stops();
  // Hidden with its unit, or not open yet: it saves. Open by the clock: it doesn't.
  await call(x.t, 'set_unit_visibility($1, true, null)', [x.unit]);
  await try_();
  await call(x.t, "set_unit_visibility($1, false, now() + interval '1 second')", [x.unit]);
  await try_();
  await new Promise((r) => setTimeout(r, 1_300));
  await stops();
  assert.ok(await read(x.ana, x.note, 'student'));
});

test('only the class\'s teachers change them; the slides stay the ones made here; a past class stays as it is', async () => {
  const x = await setup();
  await show(x.t, x.note);
  for (const who of [x.ana, x.t2]) {
    await rejects(call(who, "new_made_notes($1, $2, null, 'Mine')", [x.c.courseId, x.unit]), '42501');
    await rejects(slide(who, x.note, { title: 'Mine' }, x.first), '42501');
    await rejects(call(who, 'remove_notes_slide($1, $2)', [x.note, x.first]), '42501');
    await rejects(call(who, 'order_notes_slides($1, $2::uuid[])', [x.note, [x.first]]), '42501');
  }
  await rejects(s.as(x.t, "update public.note_slides set title = 'x' where id = $1", [x.first]), '42501');
  const google = JSON.stringify({ provider: 'docs', google_id: 'd:madeUpFile00001', sharing: 'open' });
  await rejects(call(x.t, "save_notes_part($1, 'slides', $2::jsonb)", [x.note, google]), '22023', /made in STEMwise/);
  await rejects(call(x.t, "save_notes_part($1, 'slides', $2::jsonb)", [x.note, JSON.stringify({ provider: 'made' })]), '22023', /made in STEMwise/);
  await rejects(call(x.ana, "save_notes_part($1, 'student', $2::jsonb)", [x.note, google]), '42501');
  await rejects(call(x.t, "save_notes_part($1, 'student', null)", [x.note]), '22023', /made in STEMwise/);
  const files = await call(x.t, "new_notes($1, $2, null, 'Files', $3::jsonb)", [x.c.courseId, x.unit, `{"student": ${google}}`]);
  await rejects(slide(x.t, files, { title: 'x' }), '22023', /these notes are files/);
  await rejects(call(x.t, "save_notes_part($1, 'slides', $2::jsonb)", [files, JSON.stringify({ provider: 'made' })]), '22023', /made in STEMwise/);
  await rejects(slide(x.t, files, { title: 'x' }, x.first), '22023');
  const co = await createTeacher(s, admin);
  await call(x.t, "add_class_teacher($1, $2, 'co_teacher', null, null, true)", [x.c.courseId, co]);
  await slide(co, x.note, { title: 'From a co-teacher' }, x.first);
  assert.equal((await s.as(co, 'select title from public.note_slides where id = $1', [x.first]))[0].title, 'From a co-teacher');
  assert.ok((await read(co, x.note, 'finished')).length);
  await s.owner('update public.courses set closed_at = now() where id = $1', [x.c.courseId]);
  await rejects(slide(x.t, x.note, { title: 'Late' }, x.first), '55000');
  await s.owner('update public.courses set closed_at = null where id = $1', [x.c.courseId]);
});

test('what a student writes is theirs alone, on slides of notes they can open', async () => {
  const x = await setup();
  const write = (uid, slides, note = x.note) => call(uid, 'save_my_notes($1, $2::jsonb)', [note, JSON.stringify(slides)]);
  const mine = { slide: x.first, fills: ['tissue', ''], written: '' };
  await rejects(write(x.ana, [mine]), '42501');
  await show(x.t, x.note);
  await write(x.ana, [mine]);
  await write(x.ana, [{ ...mine, fills: ['cell'], written: 'why' }]);
  assert.deepEqual(await s.as(x.ana, 'select fills, written from public.note_writing'), [{ fills: ['cell'], written: 'why' }]);
  for (const who of [x.t, x.t2, x.ben, x.observer]) assert.deepEqual(await s.as(who, 'select * from public.note_writing'), []);
  for (const who of [x.t, x.observer]) await rejects(write(who, [mine]), '42501');
  await rejects(write(x.ana, [{ ...mine, written: 'x'.repeat(5001) }]), '22023', /too long/);
  // A slide that's only on the screen, or another class's, isn't written on.
  const [{ id: activity }] = await s.owner("select id from public.note_slides where note_id = $1 and kind = 'activity'", [x.note]);
  const other = await setup();
  await write(x.ana, [{ ...mine, slide: activity }, { ...mine, slide: other.first }]);
  assert.equal((await s.owner('select 1 from public.note_writing where student_id = $1', [x.ana])).length, 1);
  await call(x.t, 'remove_unit_note($1)', [x.note]);
  assert.deepEqual(await s.owner('select 1 from public.note_writing where student_id = $1', [x.ana]), []);
});

test('once shown, changes wait and go out together; another window\'s are noticed', async () => {
  const x = await setup();
  await show(x.t, x.note);
  const version = () => call(x.t, "open_work_version('notes', $1)", [x.note]);
  const save = (uid, edits, v) => call(uid, "save_open_work('notes', $1, $2::jsonb, $3, false)", [x.note, JSON.stringify(edits), v]);
  const v1 = await version();
  const [, ask] = await s.as(x.t, 'select id from public.note_slides where note_id = $1 order by position', [x.note]);
  await call(x.t, "keep_unsaved_edits('notes', $1, $2::jsonb, $3)", [x.note, '[{"key": "a", "op": "slide", "value": {}, "lines": []}]', v1]);
  const both = [{ op: 'slide', value: { id: x.first, title: 'New one' } }, { op: 'slide', value: { id: ask.id, title: 'New two' } }];
  assert.ok((await save(x.t, both, v1)).version);
  assert.deepEqual((await read(x.ana, x.note, 'student')).map((r) => r.title), ['New one', 'New two']);
  assert.deepEqual(await s.owner('select 1 from public.unsaved_edits where item_id = $1', [x.note]), []);
  assert.deepEqual(await save(x.t, both, v1), { changed: true });
  await rejects(save(x.t, [both[0], { op: 'slide', value: { id: crypto.randomUUID(), title: 'x' } }], await version()), '22023', /was removed/);
  for (const who of [x.ana, x.t2]) await rejects(save(who, both, v1), '42501');
  await call(x.t, "keep_unsaved_edits('notes', $1, $2::jsonb, $3)", [x.note, '[{"key": "a", "op": "slide", "value": {}, "lines": []}]', v1]);
  await call(x.t, 'remove_unit_note($1)', [x.note]);
  assert.deepEqual(await s.owner('select 1 from public.unsaved_edits where item_id = $1', [x.note]), []);
});

test('a teacher\'s own handout or answer key in place of the one made here, and back', async () => {
  const x = await setup();
  await show(x.t, x.note);
  await give(x.t, x.note, [x.p1]);
  const uses = async () => (await s.owner('select item_kind, file_id from public.content_file_uses where item_id = $1 order by 1, 2', [x.note])).map((u) => `${u.item_kind} ${u.file_id}`);
  const before = await uses();
  const own = await picture(x.t, 'My page.png');
  const mine = (part, source) => call(x.t, 'save_notes_part($1, $2, $3::jsonb)', [x.note, part, JSON.stringify(source)]);
  const partOf = (who, part) => s.as(who, 'select provider, file_id from public.note_parts where note_id = $1 and part = $2', [x.note, part]);

  await mine('student', { file_id: own });
  for (const who of [x.t, x.ana, x.observer]) assert.equal(await read(who, x.note, 'student'), null, 'the page made here is put away');
  assert.deepEqual(await partOf(x.ana, 'student'), [{ provider: null, file_id: own }]);
  // Their own page's file opens; what's only on the page put away doesn't.
  assert.deepEqual([await opens(x.ben, own), await opens(x.ben, x.pics.page), await opens(x.ben, x.pics.answer)], [true, false, false]);
  assert.ok((await read(x.ana, x.note, 'finished')).length, 'the answer key is still the one made here');
  assert.equal(await read(x.ben, x.note, 'finished'), null);
  assert.ok(await opens(x.ana, x.pics.answer));

  // Changing a slide leaves their page where it is, and still changes the answer key.
  const later = await picture(x.t, 'Later.png');
  await slide(x.t, x.note, { ...ASK, answer_html: ASK.answer_html + shown(later) }, (await s.owner('select id from public.note_slides where note_id = $1 and position = 2', [x.note]))[0].id);
  assert.deepEqual([await opens(x.ben, own), await opens(x.ana, later), await opens(x.ben, later), await opens(x.ana, x.pics.answer)], [true, true, false, false]);
  await slide(x.t, x.note, { ...ASK, answer_html: ASK.answer_html + shown(x.pics.answer) }, (await s.owner('select id from public.note_slides where note_id = $1 and position = 2', [x.note]))[0].id);

  // A link for the answer key: only the period that has it gets it.
  await mine('finished', { provider: 'docs', google_id: 'd:madeUpFile00001', sharing: 'open' });
  assert.equal((await partOf(x.ana, 'finished')).length, 1);
  assert.equal((await partOf(x.ben, 'finished')).length, 0);
  assert.equal(await read(x.ana, x.note, 'finished'), null);
  assert.equal(await opens(x.ana, x.pics.answer), false);

  // Back: everything as it was.
  await mine('student', { provider: 'made' });
  await mine('finished', { provider: 'made' });
  assert.deepEqual(await uses(), before);
  assert.ok((await read(x.ben, x.note, 'student')).length);
  assert.ok((await read(x.ana, x.note, 'finished')).length);
  assert.equal(await read(x.ben, x.note, 'finished'), null);
  assert.equal(await opens(x.ben, own), false);
  await rejects(mine('student', { provider: 'made', google_id: 'd:madeUpFile00001' }), '22023');

  // A copied class keeps what each is.
  await mine('student', { file_id: own });
  const now = await createCourse(s, x.t, 'Biology', ['P1'], '2027-28');
  await call(x.t, 'copy_class($1, $2, null, true)', [x.c.courseId, now.courseId]);
  const [copy] = await s.owner("select n.id from public.unit_notes n join public.activities a on a.note_id = n.id where a.course_id = $1 and a.kind = 'notes'", [now.courseId]);
  assert.deepEqual(await s.owner('select part, provider, file_id from public.note_parts where note_id = $1 order by part', [copy.id]), [
    { part: 'finished', provider: 'made', file_id: null },
    { part: 'slides', provider: 'made', file_id: null },
    { part: 'student', provider: null, file_id: own },
  ]);
  assert.equal((await s.owner('select 1 from public.content_file_uses where item_id = $1', [copy.id])).length, (await uses()).length);
});

test('a copied class has its own slides, with their pictures; changing one leaves the other', async () => {
  const x = await setup();
  const now = await createCourse(s, x.t, 'Biology', ['P1'], '2027-28');
  await call(x.t, 'copy_class($1, $2, null, true)', [x.c.courseId, now.courseId]);
  const [copy] = await s.owner("select n.id from public.unit_notes n join public.activities a on a.note_id = n.id where a.course_id = $1 and a.kind = 'notes'", [now.courseId]);
  const get = (id) => s.owner('select kind, title, body_html, blank_html, answer_html, teaching, on_handout from public.note_slides where note_id = $1 order by position', [id]);
  assert.deepEqual(await get(copy.id), await get(x.note));
  assert.equal((await s.owner('select 1 from public.content_file_uses where item_id = $1', [copy.id])).length, (await s.owner('select 1 from public.content_file_uses where item_id = $1', [x.note])).length);
  const [{ id }] = await s.owner('select id from public.note_slides where note_id = $1 order by position limit 1', [copy.id]);
  await slide(x.t, copy.id, { title: 'This year' }, id);
  assert.equal((await get(x.note))[0].title, 'What is a tissue?');
  await call(x.t, 'remove_unit_note($1)', [copy.id]);
  assert.deepEqual(await s.owner('select 1 from public.content_file_uses where item_id = $1', [copy.id]), []);
});
