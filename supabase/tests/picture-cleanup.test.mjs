// Cleaning up unused pictures and files (docs/review/picture-cleanup.md).
// The daily job, run as anon with the job key, the way the app runs it:
// claim, remove through Storage (here: the delete Storage makes as anon,
// under the bucket's rules), finish. A file of every kind of use is never
// chosen; an unused file older than 2 days is, a newer one isn't; Storage
// can remove only claimed files that are still unused; no other bucket is
// ever touched; each teacher reads only their own log.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createObjective, createTeacher, enrollStudent, newId } from './lib/fixtures.mjs';

let s;
let admin;
const key = crypto.randomBytes(32).toString('base64url');
before(async () => {
  s = await Session.open('picture-cleanup');
  admin = await createAdmin(s);
  await s.owner("insert into private.calendar_sync_keys (key_hash) values (extensions.digest(convert_to($1, 'UTF8'), 'sha256'))", [key]);
});
after(async () => {
  await s.close();
});

const rejects = (promise, code) => assert.rejects(promise, (e) => (assert.equal(e.code, code, e.message), true));
const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const marker = (id) => `[[picture:${id}]]`;
const sha = () => crypto.randomBytes(32).toString('hex');

async function asAnon(sql, params = []) {
  await s.begin();
  try {
    await s.query('set local role anon');
    const rows = await s.query(sql, params);
    await s.commit();
    return rows;
  } catch (error) {
    await s.rollback().catch(() => {});
    throw error;
  }
}
const claim = (teacherId, k = key) =>
  asAnon('select bucket_id, name from public.claim_unused_files($1, $2)', [k, teacherId]);
const finish = async (k = key) => (await asAnon('select public.finish_file_cleanup($1) as r', [k]))[0].r;
/** What Storage does for remove(): a delete as anon, under the bucket's rules. */
const storageRemove = async (bucket, names) =>
  (await asAnon('delete from storage.objects where bucket_id = $1 and name = any ($2) returning name', [bucket, names])).map((r) => r.name).sort();
/** One whole run for one teacher: what was claimed, and the summary. */
async function run(teacherId) {
  const claimed = await claim(teacherId);
  for (const bucket of ['question-pictures', 'content-files']) {
    const names = claimed.filter((c) => c.bucket_id === bucket).map((c) => c.name);
    if (names.length) await storageRemove(bucket, names);
  }
  return { claimed: claimed.map((c) => c.name).sort(), summary: await finish() };
}
const exists = async (bucket, name) =>
  (await s.owner('select 1 from storage.objects where bucket_id = $1 and name = $2', [bucket, name])).length === 1;
const old = (name) => s.owner("update storage.objects set created_at = now() - interval '3 days' where name = $1", [name]);
const putPicture = async (uid, { age = 'old', size = 1000 } = {}) => {
  const name = `${uid}/${newId()}.webp`;
  await s.as(uid, `insert into storage.objects (bucket_id, name, metadata) values ('question-pictures', $1, jsonb_build_object('size', $2::int))`, [name, size]);
  if (age === 'old') await old(name);
  return name;
};
const idOf = (name) => name.split('/')[1].replace(/\.webp$/, '');
/** A content file, uploaded and registered (as the editor does). */
async function putFile(uid, { age = 'old', size = 2000, mime = 'application/pdf', name = 'Lab sheet.pdf', register = true } = {}) {
  const h = sha();
  const path = `${uid}/${h}`;
  await s.as(uid, `insert into storage.objects (bucket_id, name, metadata) values ('content-files', $1, jsonb_build_object('size', $2::bigint, 'mimetype', $3::text))`, [path, size, mime]);
  const id = register ? (await one(uid, 'select public.register_content_file($1, $2, null, null) as id', [h, name])).id : null;
  if (age === 'old') {
    await old(path);
    await s.owner("update public.content_files set last_added_at = now() - interval '3 days', created_at = now() - interval '3 days' where path = $1", [path]);
  }
  return { id, sha: h, path };
}
async function newTeacher() {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chemistry', ['P1']);
  const { objectiveId, questionIds } = await createObjective(s, t, 4, 'Moles', c.courseId);
  return { t, c, objectiveId, questionIds };
}
const importWith = (t, courseId, status, column, map) =>
  s.owner(`insert into public.course_imports (teacher_id, course_id, status, file_name, ${column}) values ($1, $2, $3, 'chem.imscc', $4)`,
    [t, courseId, status, JSON.stringify(map)]);

test('the job needs the key: refused without it, with a wrong one, or as a signed-in teacher', async () => {
  const { t } = await newTeacher();
  const unused = await putPicture(t);
  await rejects(claim(t, null), '42501');
  await rejects(claim(t, 'x'.repeat(43)), '42501');
  await rejects(finish('x'.repeat(43)), '42501');
  await rejects(s.as(t, 'select * from public.claim_unused_files($1, $2)', [key, t]), '42501');
  await rejects(s.as(t, 'select public.finish_file_cleanup($1)', [key]), '42501');
  assert.equal(await exists('question-pictures', unused), true, 'nothing removed');
  assert.deepEqual(await s.owner('select * from private.file_cleanup_claims where teacher_id = $1', [t]), [], 'nothing claimed');
});

test('question pictures: a file any question, passage, video or import under way points at is never chosen; unused ones older than 2 days are', async () => {
  const { t, c, objectiveId, questionIds: [q1, q2, q3] } = await newTeacher();
  const pictureRow = (q, name, place) =>
    s.owner(`insert into public.question_pictures (question_id, id, teacher_id, place, path, width, height, bytes)
             values ($1, $2, $3, $4, $5, 10, 10, 1000)`, [q, idOf(name), t, place, name]);

  const inQuestion = await putPicture(t);
  await pictureRow(q1, inQuestion, 'prompt');
  const inChoice = await putPicture(t);
  await pictureRow(q2, inChoice, 'choice');
  const inExplanation = await putPicture(t);
  await pictureRow(q3, inExplanation, 'explanation');
  // A marker with no row yet (a choice saved, its pictures not): still used.
  const choiceMarkerOnly = await putPicture(t);
  await s.owner("update public.question_choices set body = body || E'\\n' || $2 where question_id = $1 and position = 2", [q1, marker(idOf(choiceMarkerOnly))]);
  // In a passage's text.
  const inPassage = await putPicture(t);
  await one(t, 'select public.create_passage($1, $2, $3, $4) as id', [objectiveId, 'Rates', `<p>Data</p><p>${marker(idOf(inPassage))}</p>`, 'Data']);
  // A video question's picture.
  const inVideo = await putPicture(t);
  const unitId = (await one(t, 'select public.create_unit($1, $2) as id', [c.courseId, 'Unit 1'])).id;
  const videoId = (await one(t, "select public.new_video($1, $2, null, 'file', 'https://videos.example.org/clip.mp4', null, 'Flasks', null, 300, null, null) as id", [c.courseId, unitId])).id;
  const vid = newId();
  const vq = (await one(t, 'select public.add_video_question($1, $2, $3, $4::jsonb) as id', [videoId, 'choice', 30,
    JSON.stringify({ prompt: `Which flask?\n${marker(vid)}`, choices: ['A', 'B'], correct_index: 1, feedback: 'Look again.' })])).id;
  await one(t, 'select public.set_video_question_pictures($1, $2) as r', [vq, JSON.stringify([{ id: vid, path: inVideo, width: 10, height: 10, alt: '' }])]);
  // A Canvas import still being reviewed lists it; a cancelled one doesn't count.
  const inImport = await putPicture(t);
  await importWith(t, c.courseId, 'review', 'pictures', { 'web_resources/a.png': { path: inImport, width: 10, height: 10 } });
  const inCancelledImport = await putPicture(t, { size: 3000 });
  await importWith(t, c.courseId, 'canceled', 'pictures', { 'web_resources/b.png': { path: inCancelledImport, width: 10, height: 10 } });
  // Unused: old goes, new stays.
  const unusedOld = await putPicture(t, { size: 5000 });
  const unusedNew = await putPicture(t, { age: 'new' });
  // Names STEMwise doesn't make, or a folder that isn't a person: never chosen.
  const oddName = `${t}/notes.webp`;
  await s.owner(`insert into storage.objects (bucket_id, name, metadata, created_at) values ('question-pictures', $1, '{"size": 10}', now() - interval '3 days')`, [oddName]);
  const nobody = newId();
  const noProfile = `${nobody}/${newId()}.webp`;
  await s.owner(`insert into storage.objects (bucket_id, name, metadata, created_at) values ('question-pictures', $1, '{"size": 10}', now() - interval '3 days')`, [noProfile]);

  const before = Number((await one(t, 'select public.my_storage() as r')).r.used);
  const { claimed, summary } = await run(t);
  assert.deepEqual(claimed, [inCancelledImport, unusedOld].sort());
  assert.deepEqual(summary, { removed: 2, bytes: 8000, kept: 0 });
  for (const gone of [inCancelledImport, unusedOld]) assert.equal(await exists('question-pictures', gone), false, gone);
  for (const kept of [inQuestion, inChoice, inExplanation, choiceMarkerOnly, inPassage, inVideo, inImport, unusedNew, oddName]) {
    assert.equal(await exists('question-pictures', kept), true, kept);
  }
  assert.equal(await exists('question-pictures', noProfile), true);
  assert.equal(Number((await one(t, 'select public.my_storage() as r')).r.used), before - 8000, 'the storage meter goes down');
  // An unrestricted run (as the cron makes it) doesn't pick the folder that isn't a person either.
  const all = await claim(null);
  assert.ok(!all.some((x) => x.name === noProfile || x.name === oddName));
  await finish();
  // Nothing more to do for this teacher.
  assert.deepEqual((await run(t)).claimed, []);
});

test('content files: a file any item, unit File item or import under way uses is never chosen; unused, orphaned and cancelled ones older than 2 days are', async () => {
  const { t, c, objectiveId } = await newTeacher();
  const reviewId = (await one(t, 'select public.create_review($1, null, $2, null) as id', [c.courseId, 'Moles practice'])).id;
  const card = (id) => `<p>Read this.</p><div data-file="${id}" data-name="x.pdf" data-bytes="1000" data-mime="application/pdf"></div>`;

  const inInstructions = await putFile(t);
  await s.owner('update public.reviews set instructions_html = $2 where id = $1', [reviewId, card(inInstructions.id)]);
  const unitId = (await one(t, 'select public.create_unit($1, $2) as id', [c.courseId, 'Unit 1'])).id;
  const inUnit = await putFile(t);
  await one(t, 'select public.new_unit_file($1, $2, $3, $4, $5) as id', [c.courseId, unitId, null, inUnit.id, 'Lab sheet']);
  const inResource = await putFile(t, { mime: 'image/webp', name: 'flask.webp' });
  const resourceId = (await one(t, 'select public.new_resource($1, $2, null, $3) as id', [c.courseId, unitId, 'Notes'])).id;
  await s.owner('update public.resources set body_html = $2 where id = $1', [resourceId, `<div data-file-picture="${inResource.id}"></div>`]);
  // Named only in a passage's text (no use row): still used.
  const inPassage = await putFile(t);
  await one(t, 'select public.create_passage($1, $2, $3, $4) as id', [objectiveId, 'Rates', card(inPassage.id), 'Rates']);
  const inImport = await putFile(t);
  await importWith(t, c.courseId, 'review', 'files', { 'web_resources/a.pdf': { id: inImport.id } });
  const inCancelledImport = await putFile(t, { size: 1500 });
  await importWith(t, c.courseId, 'canceled', 'files', { 'web_resources/b.pdf': { id: inCancelledImport.id } });
  const unusedOld = await putFile(t, { mime: 'image/png', name: 'graph.png', size: 2500 });
  const orphan = await putFile(t, { register: false, size: 500 }); // uploaded, never recorded
  const unusedNew = await putFile(t, { age: 'new' });
  // Added again by hash today (the editor holds it, unsaved): kept.
  const addedAgain = await putFile(t);
  await one(t, 'select public.register_content_file($1, $2, null, null) as id', [addedAgain.sha, 'Again.pdf']);
  // Removed from its item: now unused.
  const removedFromItem = await putFile(t, { size: 1000 });
  await s.owner('update public.reviews set instructions_html = $2 where id = $1', [reviewId, card(inInstructions.id) + card(removedFromItem.id)]);
  await s.owner('update public.reviews set instructions_html = $2 where id = $1', [reviewId, card(inInstructions.id)]);

  const { claimed, summary } = await run(t);
  const goneOnes = [inCancelledImport, unusedOld, orphan, removedFromItem];
  assert.deepEqual(claimed, goneOnes.map((f) => f.path).sort());
  assert.deepEqual(summary, { removed: 4, bytes: 1500 + 2500 + 500 + 1000, kept: 0 });
  for (const f of goneOnes) {
    assert.equal(await exists('content-files', f.path), false, f.path);
    assert.deepEqual(await s.owner('select id from public.content_files where path = $1', [f.path]), [], 'its row is gone too');
  }
  for (const f of [inInstructions, inUnit, inResource, inPassage, inImport, unusedNew, addedAgain]) {
    assert.equal(await exists('content-files', f.path), true, f.path);
  }
  const log = await s.as(t, 'select bucket_id, kind, file_name, bytes from public.file_cleanups order by bytes');
  assert.deepEqual(log, [
    { bucket_id: 'content-files', kind: 'file', file_name: null, bytes: '500' },
    { bucket_id: 'content-files', kind: 'file', file_name: 'Lab sheet.pdf', bytes: '1000' },
    { bucket_id: 'content-files', kind: 'file', file_name: 'Lab sheet.pdf', bytes: '1500' },
    { bucket_id: 'content-files', kind: 'picture', file_name: 'graph.png', bytes: '2500' },
  ]);
});

test('Storage removes only a claimed file that is still unused, never one from another bucket', async () => {
  const { t, c, questionIds: [q1] } = await newTeacher();
  const notClaimed = await putPicture(t);
  assert.deepEqual(await storageRemove('question-pictures', [notClaimed]), [], 'not claimed: refused');
  assert.deepEqual(await asAnon("select name from storage.objects where bucket_id = 'question-pictures' and name = $1", [notClaimed]), [], 'anon sees nothing unclaimed');

  // Claimed, then used before Storage gets to it: refused, and kept.
  const a = await putPicture(t);
  const b = await putPicture(t);
  const f = await putFile(t);
  const claimed = (await claim(t)).map((x) => x.name).sort();
  assert.deepEqual(claimed, [notClaimed, a, b, f.path].sort());
  await s.owner(`insert into public.question_pictures (question_id, id, teacher_id, place, path, width, height, bytes)
                 values ($1, $2, $3, 'prompt', $4, 10, 10, 1000)`, [q1, idOf(a), t, a]);
  // The teacher adds the same file again: its row is back, so it stays.
  await s.as(t, 'select public.register_content_file($1, $2, null, null)', [f.sha, 'Lab sheet.pdf']);
  assert.deepEqual(await storageRemove('question-pictures', [a, b]), [b]);
  assert.deepEqual(await storageRemove('content-files', [f.path]), []);
  // A claim older than 10 minutes is no longer good.
  await s.owner("update private.file_cleanup_claims set claimed_at = now() - interval '11 minutes' where name = $1", [notClaimed]);
  assert.deepEqual(await storageRemove('question-pictures', [notClaimed]), []);
  const summary = await finish();
  assert.equal(summary.removed, 1);
  assert.equal(summary.kept, 3);
  for (const kept of [a, notClaimed]) assert.equal(await exists('question-pictures', kept), true);
  assert.equal(await exists('content-files', f.path), true);

  // Another bucket: never claimed, never removable by the job's rule.
  const zip = `${t}/${newId()}.zip`;
  await s.owner(`insert into storage.objects (bucket_id, name, metadata, created_at) values ('course-imports', $1, '{"size": 10}', now() - interval '30 days')`, [zip]);
  const all = await claim(null);
  assert.ok(!all.some((x) => x.bucket_id !== 'question-pictures' && x.bucket_id !== 'content-files'));
  await finish();
  assert.deepEqual(await storageRemove('course-imports', [zip]), []);
  await rejects(s.owner(`insert into private.file_cleanup_claims (bucket_id, name, teacher_id, kind) values ('course-imports', $1, $2, 'file')`, [zip, t]), '23514');
  assert.equal(await exists('course-imports', zip), true);
  void c;
});

test('the log: each teacher reads only their own, by day; students and signed-out visitors read nothing', async () => {
  const { t, c } = await newTeacher();
  const other = await newTeacher();
  await putPicture(t, { size: 1200 });
  await putPicture(t, { size: 800 });
  await putFile(t, { size: 3000, name: 'Old notes.pdf' });
  await putPicture(other.t, { size: 50 });
  await run(t);
  await run(other.t);

  const mine = (await one(t, 'select public.my_file_cleanups() as r')).r;
  assert.equal(mine.length, 1);
  assert.deepEqual({ ...mine[0], day: undefined }, { day: undefined, pictures: 2, files: 1, bytes: 5000 });
  assert.match(mine[0].day, /^\d{4}-\d{2}-\d{2}$/);
  assert.deepEqual((await one(other.t, 'select public.my_file_cleanups() as r')).r.map((d) => d.bytes), [50]);
  assert.equal((await s.as(other.t, 'select * from public.file_cleanups where teacher_id = $1', [t])).length, 0, "another teacher's log isn't readable");
  assert.equal((await s.as(t, 'select * from public.file_cleanups')).length, 3);

  const student = await enrollStudent(s, c.periods[0].code, 'cleanup');
  await rejects(s.as(student, 'select public.my_file_cleanups()'), '42501');
  assert.equal((await s.as(student, 'select * from public.file_cleanups')).length, 0);
  await rejects(asAnon('select * from public.file_cleanups'), '42501');
  await rejects(asAnon('select public.my_file_cleanups()'), '42501');
  await rejects(asAnon('select * from private.file_cleanup_claims'), '42501');
});
