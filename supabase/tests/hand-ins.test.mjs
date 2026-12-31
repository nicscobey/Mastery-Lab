// Photo hand-in, step 1 (docs/hand-in-grader-calendar-design.md, Part 1;
// queue H1): the item, its periods and dates, a student's draft pages and
// files, handing in (on time, late, closed), the stitched PDF, Needs
// attention, and the copy for next school year. Run as the real roles.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createTeacher, enrollStudent } from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('hand-ins');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const rejects = (promise, code) => assert.rejects(promise, (e) => e.code === code, `expected ${code}`);
const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const hour = 3600_000;
const at = (ms) => new Date(Date.now() + ms).toISOString();

// A class with two periods, a unit and a hand-in assigned to Period 1
// (opened an hour ago, due in a day); two students in Period 1, one in Period 2.
async function setup({ due = at(24 * hour), closes = null } = {}) {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chemistry', ['Period 1', 'Period 2']);
  const [p1, p2] = c.periods;
  const { id: unit } = await one(t, 'select public.create_unit($1, $2) as id', [c.courseId, 'Unit 1']);
  const { id: item } = await one(t, 'select public.new_hand_in($1, $2, null, $3) as id', [c.courseId, unit, 'Lab write-up']);
  const { id: aid } = await one(t, 'select public.assign_hand_in($1, $2, $3, $4, $5) as id', [item, p1.id, at(-hour), due, closes]);
  const a = await enrollStudent(s, p1.code, 'ana');
  const b = await enrollStudent(s, p1.code, 'ben');
  const other = await enrollStudent(s, p2.code, 'cy');
  return { t, c, p1, p2, unit, item, aid, a, b, other };
}

const draftPath = (student, aid, ext = 'jpg') => `${student}/${aid}/draft/${crypto.randomUUID()}.${ext}`;
const upload = (uid, name) => s.as(uid, "insert into storage.objects (bucket_id, name) values ('hand-ins', $1)", [name]);
const page = (path, extra = {}) => ({ path, kind: 'image', source: 'file', width: 1500, height: 2000, sharpness: 210, brightness: 160, bytes: 300000, ...extra });
async function addPage(uid, aid, extra = {}) {
  const path = draftPath(uid, aid);
  await upload(uid, path);
  const { id } = await one(uid, 'select public.add_hand_in_page($1, $2::jsonb) as id', [aid, JSON.stringify(page(path, extra))]);
  return { id, path };
}
const visible = async (uid, name) =>
  (await s.as(uid, "select count(*)::int as n from storage.objects where bucket_id = 'hand-ins' and name = $1", [name]))[0].n;

test('the teacher makes a hand-in: 10 points, a rubric sets the points, bad settings say what to fix', async () => {
  const x = await setup();
  const row = await one(x.t, 'select points, rubric, photo_sharpness, instructions from public.hand_ins where id = $1', [x.item]);
  assert.deepEqual({ ...row, points: Number(row.points) }, { points: 10, rubric: [], photo_sharpness: null, instructions: '' });
  const saved = (await one(x.t, 'select public.save_hand_in($1, $2::jsonb) as r', [
    x.item,
    JSON.stringify({ instructions: 'Show your work.', rubric: [{ title: 'Setup', points: 4 }, { title: ' Answer ', points: 6.5 }], photo_sharpness: 'relaxed' }),
  ])).r;
  assert.deepEqual(saved, {
    title: 'Lab write-up', instructions: 'Show your work.', instructions_html: null, points: 10.5,
    rubric: [{ title: 'Setup', points: 4 }, { title: 'Answer', points: 6.5 }], photo_sharpness: 'relaxed', file_types: ['photo', 'pdf'],
    group_set_id: null,
    submit_by: 'online',
    submit_note: null,
  });
  for (const bad of [{ points: 0 }, { points: 1001 }, { points: 1.234 }, { rubric: [{ title: '', points: 2 }] }, { rubric: [{ title: 'A', points: -1 }] },
    { photo_sharpness: 'strict' }, { title: ' ' }, { colour: 'red' }]) {
    await rejects(s.as(x.t, 'select public.save_hand_in($1, $2::jsonb)', [x.item, JSON.stringify(bad)]), '22023');
  }
  // The class setting.
  assert.equal((await one(x.t, "select public.save_photo_sharpness($1, 'off') as v", [x.c.courseId])).v, 'off');
  await rejects(s.as(x.t, "select public.save_photo_sharpness($1, 'strict')", [x.c.courseId]), '22023');
  // Another teacher can't touch it; a student can't make one.
  const stranger = await createTeacher(s, admin);
  await rejects(s.as(stranger, 'select public.save_hand_in($1, $2::jsonb)', [x.item, '{"points": 5}']), '42501');
  await rejects(s.as(stranger, "select public.save_photo_sharpness($1, 'off')", [x.c.courseId]), '42501');
  await rejects(s.as(x.a, 'select public.new_hand_in($1, $2, null, $3)', [x.c.courseId, x.unit, 'Mine']), '42501');
  // Dates in the wrong order say so.
  await rejects(s.as(x.t, 'select public.assign_hand_in($1, $2, $3, $4)', [x.item, x.p2.id, at(hour), at(-hour)]), '22023');
  await rejects(s.as(x.t, 'select public.assign_hand_in($1, $2, $3, $4, $5)', [x.item, x.p2.id, at(-hour), at(hour), at(0.5 * hour)]), '22023');
});

test('a student adds pages only to their own draft, for a hand-in they have open', async () => {
  const x = await setup();
  const p = await addPage(x.a, x.aid);
  // Another student's folder, another period's student, an unassigned hand-in, odd names: refused.
  await rejects(upload(x.b, draftPath(x.a, x.aid)), '42501');
  await rejects(upload(x.other, draftPath(x.other, x.aid)), '42501');
  const { id: unassigned } = await one(x.t, 'select public.new_hand_in($1, $2, null, $3) as id', [x.c.courseId, x.unit, 'Not yet']);
  const { id: p2Only } = await one(x.t, 'select public.assign_hand_in($1, $2, $3, $4) as id', [unassigned, x.p2.id, at(-hour), at(hour)]);
  await rejects(upload(x.a, draftPath(x.a, p2Only)), '42501');
  await rejects(upload(x.a, `${x.a}/${x.aid}/draft/../../evil.jpg`), '42501');
  await rejects(upload(x.a, `${x.a}/${x.aid}/v1/handin-1.pdf`), '42501');
  // Not opened yet: nothing.
  const { id: later } = await one(x.t, 'select public.new_hand_in($1, $2, null, $3) as id', [x.c.courseId, x.unit, 'Later']);
  const { id: laterAid } = await one(x.t, 'select public.assign_hand_in($1, $2, $3, $4) as id', [later, x.p1.id, at(hour), at(2 * hour)]);
  await rejects(upload(x.a, draftPath(x.a, laterAid)), '42501');
  await rejects(s.as(x.a, 'select public.add_hand_in_page($1, $2::jsonb)', [laterAid, JSON.stringify(page(draftPath(x.a, laterAid)))]), '42501');
  // A page must point at a file they uploaded, in their own draft folder.
  await rejects(s.as(x.a, 'select public.add_hand_in_page($1, $2::jsonb)', [x.aid, JSON.stringify(page(draftPath(x.a, x.aid)))]), '22023');
  await rejects(s.as(x.b, 'select public.add_hand_in_page($1, $2::jsonb)', [x.aid, JSON.stringify(page(p.path))]), '22023');
  // Reading files: themselves and the period's teacher only.
  assert.equal(await visible(x.a, p.path), 1);
  assert.equal(await visible(x.t, p.path), 1);
  assert.equal(await visible(x.b, p.path), 0);
  assert.equal(await visible(x.other, p.path), 0);
  assert.equal(await visible(await createTeacher(s, admin), p.path), 0);
  // Rows too.
  assert.equal((await s.as(x.b, 'select id from public.hand_in_pages where id = $1', [p.id])).length, 0);
  assert.equal((await s.as(x.t, 'select id from public.hand_in_pages where id = $1', [p.id])).length, 1);
  // Signed-out visitors can't read anything.
  const [{ ok }] = await s.owner("select has_table_privilege('anon', 'public.hand_in_pages', 'select') as ok");
  assert.equal(ok, false);
  // At most 20 pages.
  for (let i = 2; i <= 20; i += 1) await addPage(x.a, x.aid);
  const path21 = draftPath(x.a, x.aid);
  await upload(x.a, path21);
  await rejects(s.as(x.a, 'select public.add_hand_in_page($1, $2::jsonb)', [x.aid, JSON.stringify(page(path21))]), '22023');
});

test('arrange, remove and hand in; Hand in again keeps earlier versions; handed-in pages never change', async () => {
  const x = await setup();
  const p1 = await addPage(x.a, x.aid);
  const p2 = await addPage(x.a, x.aid);
  const p3 = await addPage(x.a, x.aid);
  await s.as(x.a, 'select public.arrange_hand_in_pages($1, $2::jsonb)', [x.aid, JSON.stringify([
    { id: p3.id, rotation: 90 }, { id: p1.id, rotation: 0 }, { id: p2.id, rotation: 0 }])]);
  // A list that isn't every draft page is refused (another window changed it).
  await rejects(s.as(x.a, 'select public.arrange_hand_in_pages($1, $2::jsonb)', [x.aid, JSON.stringify([{ id: p1.id, rotation: 0 }])]), '40001');
  // Another student can't arrange or remove this student's pages.
  await rejects(s.as(x.b, 'select public.remove_hand_in_page($1)', [p2.id]), '42501');
  const freed = (await one(x.a, 'select public.remove_hand_in_page($1) as r', [p2.id])).r;
  assert.deepEqual(freed, [p2.path]);
  // The file can go now; another student can't delete files.
  await rejects(s.as(x.b, "delete from storage.objects where bucket_id = 'hand-ins' and name = $1 returning name", [p1.path]).then((r) => {
    if (r.length === 0) throw Object.assign(new Error('nothing'), { code: '42501' });
  }), '42501');
  assert.equal((await s.as(x.a, "delete from storage.objects where bucket_id = 'hand-ins' and name = $1 returning name", [p2.path])).length, 1);

  const v1 = (await one(x.a, 'select public.hand_in_work($1) as r', [x.aid])).r;
  assert.deepEqual([v1.version, v1.late, v1.page_count], [1, false, 2]);
  const order = await s.as(x.a, 'select id, rotation from public.hand_in_pages where version_id = $1 order by position', [v1.version_id]);
  assert.deepEqual(order.map((r) => [r.id, r.rotation]), [[p3.id, 90], [p1.id, 0]]);
  // Nothing to hand in now (the draft is empty).
  await rejects(s.as(x.a, 'select public.hand_in_work($1)', [x.aid]), '22023');
  // Handed-in pages and their files can't be removed.
  await rejects(s.as(x.a, 'select public.remove_hand_in_page($1)', [p1.id]), '23514');
  assert.equal((await s.as(x.a, "delete from storage.objects where bucket_id = 'hand-ins' and name = $1 returning name", [p1.path])).length, 0);

  // Hand in again: starts from the last version's pages; the first version stays.
  assert.equal((await one(x.a, 'select public.start_hand_in_again($1) as n', [x.aid])).n, 2);
  const again = await s.as(x.a, 'select id from public.hand_in_pages where assignment_id = $1 and version_id is null order by position', [x.aid]);
  await one(x.a, 'select public.remove_hand_in_page($1) as r', [again[1].id]);
  const v2 = (await one(x.a, 'select public.hand_in_work($1) as r', [x.aid])).r;
  assert.deepEqual([v2.version, v2.page_count], [2, 1]);
  assert.equal((await s.as(x.t, 'select version from public.hand_in_versions where assignment_id = $1 and student_id = $2', [x.aid, x.a])).length, 2);
  const mine = await one(x.a, 'select status, version, page_count from public.my_hand_ins where hand_in_assignment_id = $1', [x.aid]);
  assert.deepEqual(mine, { status: 'handed_in', version: 2, page_count: 1 });
  // Another student sees none of it.
  assert.equal((await s.as(x.b, 'select id from public.hand_in_versions where assignment_id = $1', [x.aid])).length, 0);
  assert.equal((await s.as(x.other, 'select * from public.my_hand_ins')).length, 0);
});

test('late after the due time; refused after the last time to hand in (their own later due moves it)', async () => {
  const x = await setup({ due: at(2 * hour), closes: at(3 * hour) });
  await addPage(x.a, x.aid);
  await addPage(x.b, x.aid);
  // The due time passes: handing in now is late.
  await s.owner('update public.hand_in_assignments set opens_at = $2, due_at = $3, closes_at = $4 where id = $1',
    [x.aid, at(-3 * hour), at(-2 * hour), at(-hour)]);
  // Closed for both now...
  await rejects(s.as(x.a, 'select public.hand_in_work($1)', [x.aid]), '55000');
  await rejects(upload(x.a, draftPath(x.a, x.aid)), '42501');
  // ...until the teacher gives Ben his own later due: then he can, late? No: on time.
  await s.as(x.t, 'select public.set_hand_in_student_due($1, $2, $3)', [x.aid, x.b, at(hour)]);
  const v = (await one(x.b, 'select public.hand_in_work($1) as r', [x.aid])).r;
  assert.equal(v.late, false);
  // Without a close time, late work is taken and marked late.
  await s.owner('update public.hand_in_assignments set closes_at = null where id = $1', [x.aid]);
  const late = (await one(x.a, 'select public.hand_in_work($1) as r', [x.aid])).r;
  assert.equal(late.late, true);
});

test('a removed student, an archived hand-in, and a student in no period of it are refused', async () => {
  const x = await setup();
  await rejects(s.as(x.other, 'select public.hand_in_work($1)', [x.aid]), '42501');
  await s.as(x.t, 'select public.set_hand_in_archived($1, true)', [x.item]);
  await rejects(upload(x.a, draftPath(x.a, x.aid)), '42501');
  await rejects(s.as(x.a, 'select public.hand_in_work($1)', [x.aid]), '42501');
  assert.equal((await s.as(x.a, 'select * from public.my_hand_ins')).length, 0);
  await s.as(x.t, 'select public.set_hand_in_archived($1, false)', [x.item]);
  await addPage(x.a, x.aid);
  await s.as(x.t, 'select public.remove_student($1, $2)', [x.p1.id, x.a]);
  await rejects(s.as(x.a, 'select public.hand_in_work($1)', [x.aid]), '42501');
  // With pages added, the hand-in can't be removed, only archived.
  await rejects(s.as(x.t, 'select public.remove_hand_in($1)', [x.item]), '23514');
});

test('the stitched PDF: by the student or the period\'s teacher, once the file is there; 5 tries at most', async () => {
  const x = await setup();
  await addPage(x.a, x.aid);
  const v = (await one(x.a, 'select public.hand_in_work($1) as r', [x.aid])).r;
  const try1 = (await one(x.a, 'select public.begin_hand_in_stitch($1) as n', [v.version_id])).n;
  assert.equal(try1, 1);
  const pdf = `${x.a}/${x.aid}/v1/handin-1.pdf`;
  // Not there yet.
  await rejects(s.as(x.a, 'select public.finish_hand_in_stitch($1, true, $2, 900)', [v.version_id, pdf]), '22023');
  // Another student can't write it or finish it.
  await rejects(upload(x.b, pdf), '42501');
  await rejects(s.as(x.b, 'select public.begin_hand_in_stitch($1)', [v.version_id]), '42501');
  await s.as(x.a, 'select public.finish_hand_in_stitch($1, false, null, null)', [v.version_id]);
  // The teacher retries.
  assert.equal((await one(x.t, 'select public.begin_hand_in_stitch($1) as n', [v.version_id])).n, 2);
  const pdf2 = `${x.a}/${x.aid}/v1/handin-2.pdf`;
  await upload(x.t, pdf2);
  await s.as(x.t, 'select public.finish_hand_in_stitch($1, true, $2, 850)', [v.version_id, pdf2]);
  const row = await one(x.a, 'select stitch_status, pdf_path, stitch_ms, preview_path is not null as has_preview from public.hand_in_versions where id = $1', [v.version_id]);
  assert.deepEqual(row, { stitch_status: 'done', pdf_path: pdf2, stitch_ms: 850, has_preview: true });
  // Done: no more tries or PDFs.
  assert.equal((await one(x.a, 'select public.begin_hand_in_stitch($1) as n', [v.version_id])).n, null);
  await rejects(upload(x.a, `${x.a}/${x.aid}/v1/handin-3.pdf`), '42501');
  // A teacher of another class can't.
  await rejects(s.as(await createTeacher(s, admin), 'select public.begin_hand_in_stitch($1)', [v.version_id]), '42501');
});

test('Needs attention: a missing hand-in shows for the teacher, Mark as helped clears it; late shows too', async () => {
  const x = await setup();
  await addPage(x.b, x.aid);
  (await one(x.b, 'select public.hand_in_work($1) as r', [x.aid]));
  await s.owner('update public.hand_in_assignments set opens_at = $2, due_at = $3 where id = $1', [x.aid, at(-3 * hour), at(-hour)]);
  await addPage(x.b, x.aid);
  await one(x.b, 'select public.hand_in_work($1) as r', [x.aid]); // version 2, late
  const flags = async () =>
    (await s.as(x.t, "select student_id, late from public.student_missing_work where kind = 'handin' and hand_in_assignment_id = $1 order by late", [x.aid]))
      .map((r) => [r.student_id, r.late]);
  assert.deepEqual(await flags(), [[x.a, false], [x.b, true]]);
  const cells = await s.as(x.t, 'select student_id, status from public.hand_in_cells where hand_in_assignment_id = $1 order by status', [x.aid]);
  assert.deepEqual(cells.map((r) => r.status), ['late', 'missing']);
  await s.as(x.t, 'select public.dismiss_hand_in_attention($1, $2)', [x.a, x.aid]);
  assert.deepEqual(await flags(), [[x.b, true]]);
  // Another teacher can't, and sees nothing.
  const stranger = await createTeacher(s, admin);
  await rejects(s.as(stranger, 'select public.dismiss_hand_in_attention($1, $2)', [x.b, x.aid]), '42501');
  assert.equal((await s.as(stranger, 'select * from public.hand_in_cells where hand_in_assignment_id = $1', [x.aid])).length, 0);
  // Home: the past-due hand-in can be hidden by the student who has it.
  assert.equal((await one(x.a, "select public.hide_past_due_items('handin', $1::uuid[]) as n", [[x.aid]])).n, 1);
});

test('copy for next school year: the item and its settings, never students\' pages or versions', async () => {
  const x = await setup();
  await s.as(x.t, 'select public.save_hand_in($1, $2::jsonb)', [x.item, JSON.stringify({ instructions: 'Neat.', rubric: [{ title: 'All', points: 5 }] })]);
  await addPage(x.a, x.aid);
  await one(x.a, 'select public.hand_in_work($1) as r', [x.aid]);
  const next = await createCourse(s, x.t, 'Chemistry', ['Period 1'], '2027-28');
  const [{ id }] = await s.owner('select private.copy_hand_in($1, $2, null, null, null) as id', [x.item, next.courseId]);
  const copy = await one(x.t, 'select title, instructions, points, rubric from public.hand_ins where id = $1', [id]);
  assert.deepEqual({ ...copy, points: Number(copy.points) }, { title: 'Lab write-up', instructions: 'Neat.', points: 5, rubric: [{ title: 'All', points: 5 }] });
  assert.equal((await s.owner('select count(*)::int as n from public.hand_in_assignments where hand_in_id = $1', [id]))[0].n, 0);
});

test('instructions in the one editor: saved as rich text, the plain text cleared, copied; a file in them opens only for students who can see the hand-in', async () => {
  const x = await setup();
  await s.as(x.t, 'select public.save_hand_in($1, $2::jsonb)', [x.item, JSON.stringify({ instructions: 'Old plain text.' })]);
  // Before the teacher edits in the editor, students still get the old plain text and no rich text.
  const before = await one(x.a, 'select instructions, instructions_html from public.my_hand_ins where hand_in_assignment_id = $1', [x.aid]);
  assert.deepEqual(before, { instructions: 'Old plain text.', instructions_html: null });

  // A file the teacher uploaded, used in the instructions.
  const sha = crypto.randomBytes(32).toString('hex');
  const path = `${x.t}/${sha}`;
  await s.as(x.t, `insert into storage.objects (bucket_id, name, metadata) values ('content-files', $1, '{"size": 1000, "mimetype": "application/pdf"}')`, [path]);
  const { id: file } = await one(x.t, 'select public.register_content_file($1, $2, null, null) as id', [sha, 'Lab sheet.pdf']);
  const html = `<p>Do problems 1–6.</p><ul><li>Show your work.</li></ul><div data-file="${file}" data-name="Lab sheet.pdf" data-bytes="1000" data-mime="application/pdf"></div>`;
  const saved = await one(x.t, 'select public.save_hand_in($1, $2::jsonb) as r', [x.item, JSON.stringify({ instructions_html: html })]);
  assert.equal(saved.r.instructions_html, html);
  assert.equal(saved.r.instructions, '', 'the plain text is cleared once rich text is saved');

  const row = await one(x.a, 'select instructions, instructions_html from public.my_hand_ins where hand_in_assignment_id = $1', [x.aid]);
  assert.deepEqual(row, { instructions: '', instructions_html: html });
  const uses = await s.owner('select item_kind, item_id from public.content_file_uses where file_id = $1', [file]);
  assert.deepEqual(uses, [{ item_kind: 'hand_in', item_id: x.item }]);
  const canRead = async (uid) => (await s.as(uid, `select name from storage.objects where bucket_id = 'content-files' and name = $1`, [path])).length === 1;
  assert.equal(await canRead(x.a), true, 'a student with the hand-in open');
  assert.equal(await canRead(x.other), false, 'a student in a period without it');

  // Too long: refused with a plain message; empty clears it.
  await rejects(s.as(x.t, 'select public.save_hand_in($1, $2::jsonb)', [x.item, JSON.stringify({ instructions_html: 'x'.repeat(20001) })]), '22023');
  await rejects(s.as(x.a, 'select public.save_hand_in($1, $2::jsonb)', [x.item, JSON.stringify({ instructions_html: '<p>Mine now</p>' })]), '42501');

  // Copy for next school year keeps the rich text.
  const next = await createCourse(s, x.t, 'Chemistry', ['Period 1'], '2027-28');
  const [{ id }] = await s.owner('select private.copy_hand_in($1, $2, null, null, null) as id', [x.item, next.courseId]);
  assert.equal((await one(x.t, 'select instructions_html from public.hand_ins where id = $1', [id])).instructions_html, html);

  await s.as(x.t, 'select public.save_hand_in($1, $2::jsonb)', [x.item, JSON.stringify({ instructions_html: '' })]);
  assert.equal((await one(x.t, 'select instructions_html from public.hand_ins where id = $1', [x.item])).instructions_html, null);
  assert.deepEqual(await s.owner('select item_kind from public.content_file_uses where file_id = $1 and item_id = $2', [file, x.item]), []);
});
