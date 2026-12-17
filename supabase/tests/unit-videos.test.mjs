// Unit videos, V1 (docs/unit-videos-design.md): video items in units, a
// video in a period, a student's own due time, saved watching progress and
// the read rules. Everything a student does runs as that student.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createTeacher, enrollStudent } from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('unit-videos');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const rejects = (promise, code) => assert.rejects(promise, (e) => e.code === code);
const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];

const YT = { source: 'youtube', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', provider: 'dQw4w9WgXcQ' };
const FILE = { source: 'file', url: 'https://videos.example.org/clip.mp4', provider: null };

const addVideo = async (t, courseId, { unitId = null, position = null, link = FILE, title = 'Graphing motion video', duration = 120, start = null, end = null } = {}) =>
  (await one(t, 'select public.new_video($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) as id', [
    courseId, unitId, position, link.source, link.url, link.provider, title, null, duration, start, end,
  ])).id;
// Opens an hour ago; due in `dueSeconds` (null: no due time).
const assign = async (t, videoId, classId, { dueSeconds = 3600, opensSeconds = -3600 } = {}) =>
  (await one(
    t,
    `select public.assign_video($1, $2, now() + make_interval(secs => $3::double precision),
       case when $4::double precision is null then null else now() + make_interval(secs => $4::double precision) end) as id`,
    [videoId, classId, opensSeconds, dueSeconds],
  )).id;
const save = async (uid, assignmentId, position, segments) =>
  (await one(uid, 'select public.save_video_progress($1, $2, $3::jsonb) as r', [assignmentId, position, JSON.stringify(segments)])).r;
// Pretends the student started watching `seconds` ago (the speed cap counts from then).
const startedAgo = (assignmentId, classId, studentId, seconds) =>
  s.owner(
    `insert into public.video_progress (assignment_id, class_id, student_id, started_at)
     values ($1, $2, $3, now() - make_interval(secs => $4::double precision))`,
    [assignmentId, classId, studentId, seconds],
  );
const mine = (uid) => s.as(uid, 'select * from public.my_video_assignments order by title');

// A class with periods P1 and P2, a student in each, and one video assigned to P1.
async function setup() {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Physics', ['P1', 'P2']);
  const [p1, p2] = c.periods;
  const student = await enrollStudent(s, p1.code);
  const other = await enrollStudent(s, p2.code);
  const videoId = await addVideo(t, c.courseId);
  const va = await assign(t, videoId, p1.id);
  return { t, c, p1, p2, student, other, videoId, va };
}

// ---------------------------------------------------------------------------
// Video items

test('add: a video goes at the end of its unit or where asked; it moves like any item', async () => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Physics');
  const [{ id: unitId }] = await s.as(t, "select public.create_unit($1, 'Motion') as id", [c.courseId]);
  const a = await addVideo(t, c.courseId, { unitId, title: 'A' });
  const b = await addVideo(t, c.courseId, { unitId, title: 'B' });
  const first = await addVideo(t, c.courseId, { unitId, title: 'First', position: 1 });
  const rows = await s.as(t,
    `select v.title, a.kind, a.position from public.activities a join public.videos v on v.id = a.video_id
      where a.unit_id = $1 order by a.position`, [unitId]);
  assert.deepEqual(rows.map((r) => [r.title, r.kind, r.position]), [['First', 'video', 1], ['A', 'video', 2], ['B', 'video', 3]]);
  const [{ id: actB }] = await s.as(t, 'select id from public.activities where video_id = $1', [b]);
  await s.as(t, 'select public.move_activity($1, null, 1)', [actB]);
  assert.deepEqual((await s.as(t, 'select position from public.activities where unit_id = $1 order by position', [unitId])).map((r) => r.position), [1, 2]);
  assert.ok(a);
  assert.ok(first);
});

test('add: bad links, empty titles and a trim outside the video are refused; other teachers and students are denied', async () => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Physics');
  await rejects(addVideo(t, c.courseId, { link: { source: 'youtube', url: 'https://www.youtube.com/watch?v=x', provider: 'short' } }), '22023');
  await rejects(addVideo(t, c.courseId, { link: { source: 'file', url: 'http://videos.example.org/clip.mp4', provider: null } }), '22023');
  await rejects(addVideo(t, c.courseId, { link: { source: 'file', url: 'https://videos.example.org/clip.mov', provider: null } }), '22023');
  await rejects(addVideo(t, c.courseId, { link: { source: 'other', url: 'https://example.org/v', provider: null } }), '22023');
  await rejects(addVideo(t, c.courseId, { title: '   ' }), '22023');
  await rejects(addVideo(t, c.courseId, { start: 60, end: 30 }), '22023');
  await rejects(addVideo(t, c.courseId, { end: 500 }), '22023');
  assert.ok(await addVideo(t, c.courseId, { link: YT, duration: null }));
  assert.ok(await addVideo(t, c.courseId, { link: { source: 'vimeo', url: 'https://vimeo.com/76979871', provider: '76979871' } }));
  assert.ok(await addVideo(t, c.courseId, { link: { source: 'drive', url: 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/preview', provider: '1AbCdEfGhIjKlMnOp' } }));

  const other = await createTeacher(s, admin);
  await rejects(addVideo(other, c.courseId), '42501');
  const p = await createCourse(s, t, 'Chem');
  const student = await enrollStudent(s, p.periods[0].code);
  await rejects(addVideo(student, c.courseId), '42501');
});

test('settings: saved one key at a time; unknown keys, bad speeds and a bad trim are refused', async () => {
  const { t, videoId, student } = await setup();
  await s.as(t, `select public.save_video_settings($1, '{"title":"Speed and velocity video","note":"Watch with notes out.","max_speed":1.5,"skip_mode":"free","captions_on":false,"start_seconds":10,"end_seconds":100}'::jsonb)`, [videoId]);
  const [v] = await s.as(t, 'select title, note, max_speed::float as speed, skip_mode, captions_on, start_seconds, end_seconds from public.videos where id = $1', [videoId]);
  assert.deepEqual(v, { title: 'Speed and velocity video', note: 'Watch with notes out.', speed: 1.5, skip_mode: 'free', captions_on: false, start_seconds: 10, end_seconds: 100 });
  await s.as(t, `select public.save_video_settings($1, '{"note":"","start_seconds":null}'::jsonb)`, [videoId]);
  const [w] = await s.as(t, 'select note, start_seconds, end_seconds from public.videos where id = $1', [videoId]);
  assert.deepEqual(w, { note: null, start_seconds: null, end_seconds: 100 });

  await rejects(s.as(t, `select public.save_video_settings($1, '{"colour":"red"}'::jsonb)`, [videoId]), '22023');
  await rejects(s.as(t, `select public.save_video_settings($1, '{"max_speed":3}'::jsonb)`, [videoId]), '22023');
  await rejects(s.as(t, `select public.save_video_settings($1, '{"max_speed":"fast"}'::jsonb)`, [videoId]), '22023');
  await rejects(s.as(t, `select public.save_video_settings($1, '{"end_seconds":200}'::jsonb)`, [videoId]), '22023');
  await rejects(s.as(t, `select public.save_video_settings($1, '{"start_seconds":100}'::jsonb)`, [videoId]), '22023');
  await rejects(s.as(t, `select public.save_video_settings($1, '{"title":""}'::jsonb)`, [videoId]), '22023');
  await rejects(s.as(student, `select public.save_video_settings($1, '{"title":"Mine"}'::jsonb)`, [videoId]), '42501');
  const other = await createTeacher(s, admin);
  await rejects(s.as(other, `select public.save_video_settings($1, '{"title":"Mine"}'::jsonb)`, [videoId]), '42501');
});

test('length and replacing the link: a trim that no longer fits is cleared; students keep their progress', async () => {
  const { t, videoId, student, va, p1 } = await setup();
  await s.as(t, `select public.save_video_settings($1, '{"start_seconds":20,"end_seconds":110}'::jsonb)`, [videoId]);
  await s.as(t, 'select public.set_video_duration($1, 100)', [videoId]);
  const [v] = await s.as(t, 'select duration_seconds, start_seconds, end_seconds from public.videos where id = $1', [videoId]);
  assert.deepEqual(v, { duration_seconds: 100, start_seconds: 20, end_seconds: null });
  await rejects(s.as(t, 'select public.set_video_duration($1, 0)', [videoId]), '22023');
  await rejects(s.as(student, 'select public.set_video_duration($1, 50)', [videoId]), '42501');

  await startedAgo(va, p1.id, student, 600);
  await save(student, va, 40, [[20, 40]]);
  await s.as(t, 'select public.replace_video_link($1, $2, $3, $4, null, null)', [videoId, YT.source, YT.url, YT.provider]);
  const [r] = await s.as(t, 'select source, provider_id, duration_seconds, start_seconds from public.videos where id = $1', [videoId]);
  assert.deepEqual(r, { source: 'youtube', provider_id: YT.provider, duration_seconds: null, start_seconds: null });
  assert.equal(Number((await mine(student))[0].furthest_seconds), 40);
  await rejects(s.as(t, 'select public.replace_video_link($1, $2, $3, $4, null, null)', [videoId, 'youtube', YT.url, 'nope']), '22023');
});

// ---------------------------------------------------------------------------
// Periods and dates

test('assign: periods of its own class only, once each; dates in order; archived periods and videos refused', async () => {
  const { t, c, p1, p2, videoId } = await setup();
  await rejects(assign(t, videoId, p1.id), '23505');
  await rejects(assign(t, videoId, p2.id, { dueSeconds: -7200 }), '22023');
  const other = await createCourse(s, t, 'Chem');
  await rejects(assign(t, videoId, other.periods[0].id), '23514');
  const stranger = await createTeacher(s, admin);
  await rejects(assign(stranger, videoId, p2.id), '42501');
  // No due time is fine (ungraded).
  const la2 = await assign(t, videoId, p2.id, { dueSeconds: null });
  await rejects(s.as(t, 'select public.update_video_assignment($1, now(), now() - interval \'1 hour\')', [la2]), '22023');
  await s.as(t, 'select public.set_video_archived($1, true)', [videoId]);
  const v2 = await addVideo(t, c.courseId, { title: 'Second' });
  await s.as(t, 'select public.set_video_archived($1, true)', [v2]);
  await rejects(assign(t, v2, p2.id), '22023');
});

test('students see the video only in their own active period, once it opens; archived periods, videos and removed students fail closed', async () => {
  const { t, c, p1, student, other, videoId, va } = await setup();
  const rows = await mine(student);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].video_assignment_id, va);
  assert.equal(rows[0].status, 'not_started');
  assert.deepEqual(await mine(other), []);
  // Reading the tables directly: the same rule.
  assert.equal((await s.as(other, 'select id from public.videos where id = $1', [videoId])).length, 0);
  assert.equal((await s.as(other, 'select id from public.video_assignments where id = $1', [va])).length, 0);
  await rejects(save(other, va, 5, [[0, 5]]), '42501');

  // Not open yet: invisible and can't be saved.
  const later = await addVideo(t, c.courseId, { title: 'Later' });
  const vaLater = await assign(t, later, p1.id, { opensSeconds: 3600, dueSeconds: 7200 });
  assert.equal((await mine(student)).length, 1);
  await rejects(save(student, vaLater, 5, [[0, 5]]), '42501');

  await s.as(t, 'select public.set_video_assignment_archived($1, true)', [va]);
  assert.deepEqual(await mine(student), []);
  await rejects(save(student, va, 5, [[0, 5]]), '42501');
  await s.as(t, 'select public.set_video_assignment_archived($1, false)', [va]);
  await s.as(t, 'select public.set_video_archived($1, true)', [videoId]);
  assert.deepEqual(await mine(student), []);
  await rejects(save(student, va, 5, [[0, 5]]), '42501');
  await s.as(t, 'select public.set_video_archived($1, false)', [videoId]);

  await s.as(t, 'select public.remove_student($1, $2)', [p1.id, student]);
  assert.deepEqual(await mine(student), []);
  await rejects(save(student, va, 5, [[0, 5]]), '42501');
});

test('a student\'s own due time: later than the period\'s, shown in their view; dropped when the period moves past it', async () => {
  const { t, student, va, p1 } = await setup();
  await s.as(t, "select public.set_video_student_due($1, $2, now() + interval '3 days')", [va, student]);
  const [row] = await mine(student);
  assert.ok(Date.parse(row.effective_due_at) > Date.parse(row.class_due_at));
  await rejects(s.as(t, "select public.set_video_student_due($1, $2, now() - interval '1 day')", [va, student]), '22023');
  // Students can read their own row, not change it.
  assert.equal((await s.as(student, 'select * from public.video_student_settings')).length, 1);
  await rejects(s.as(student, "select public.set_video_student_due($1, $2, now() + interval '9 days')", [va, student]), '42501');
  await s.as(t, "select public.update_video_assignment($1, now() - interval '1 hour', now() + interval '5 days')", [va]);
  const [after2] = await mine(student);
  assert.equal(Date.parse(after2.effective_due_at), Date.parse(after2.class_due_at));
  // Null puts the period's back; a stranger is denied.
  await s.as(t, 'select public.set_video_student_due($1, $2, null)', [va, student]);
  const outsider = await createTeacher(s, admin);
  await rejects(s.as(outsider, 'select public.set_video_student_due($1, $2, null)', [va, student]), '42501');
  assert.ok(p1);
});

// ---------------------------------------------------------------------------
// Watching progress

test('progress: the furthest point grows only through watched parts; a jump ahead doesn\'t count; resumes where they were', async () => {
  const { student, va, p1 } = await setup();
  await startedAgo(va, p1.id, student, 600);
  let r = await save(student, va, 30, [[0, 30]]);
  assert.deepEqual({ ...r, position: Number(r.position), furthest: Number(r.furthest) }, { position: 30, furthest: 30, completed: false });
  // Jumped to 90 and watched 90-100: furthest stays 30.
  r = await save(student, va, 100, [[90, 100]]);
  assert.equal(Number(r.furthest), 30);
  assert.equal(Number(r.position), 100);
  // Parts arriving out of order still join up.
  r = await save(student, va, 60, [[45, 60], [30, 45]]);
  assert.equal(Number(r.furthest), 60);
  const [row] = await mine(student);
  assert.equal(row.status, 'in_progress');
  assert.equal(Number(row.position_seconds), 60);
  assert.equal(Number(row.furthest_seconds), 60);
  // Watching to the end marks it watched (within 2 s), and it stays watched.
  r = await save(student, va, 119, [[60, 119]]);
  assert.equal(r.completed, true);
  r = await save(student, va, 10, [[0, 10]]);
  assert.equal(r.completed, true);
  assert.equal((await mine(student))[0].status, 'watched');
});

test('progress: a forged save can\'t claim more than the speed limit allows since they started', async () => {
  const { student, va } = await setup();
  // First save ever: started now, so at most about 15 s (2x speed, plus slack).
  const r = await save(student, va, 120, [[0, 120]]);
  assert.ok(Number(r.furthest) <= 16, `furthest ${r.furthest}`);
  assert.equal(r.completed, false);
});

test('progress: with free skipping, a jump counts; positions and parts are clamped to the trim', async () => {
  const { t, student, va, videoId, p1 } = await setup();
  await s.as(t, `select public.save_video_settings($1, '{"skip_mode":"free","start_seconds":10,"end_seconds":100}'::jsonb)`, [videoId]);
  await startedAgo(va, p1.id, student, 10);
  let r = await save(student, va, 5, [[0, 20]]);
  assert.equal(Number(r.position), 10);
  assert.equal(Number(r.furthest), 20);
  r = await save(student, va, 150, [[80, 150]]);
  assert.equal(Number(r.position), 100);
  assert.equal(Number(r.furthest), 100);
  assert.equal(r.completed, true);
});

test('progress: watch counts per 5-second part, counted once per pass even across saves', async () => {
  const { t, student, va, p1 } = await setup();
  await startedAgo(va, p1.id, student, 600);
  await save(student, va, 12, [[0, 12]]);
  await save(student, va, 20, [[12, 20]]);
  await save(student, va, 10, [[5, 10]]);
  const [{ watch_counts: counts }] = await s.as(t, 'select watch_counts from public.video_progress where assignment_id = $1', [va]);
  assert.deepEqual(counts, [1, 2, 1, 1]);
});

test('progress: bad input is refused; Drive videos can\'t save; teachers can\'t save as a student', async () => {
  const { t, c, p1, student, va } = await setup();
  await rejects(save(student, va, -1, []), '22023');
  await rejects(save(student, va, 5, { from: 0 }), '22023');
  await rejects(save(student, va, 5, [[0]]), '22023');
  await rejects(save(student, va, 5, [['a', 'b']]), '22023');
  await rejects(save(student, va, 5, Array.from({ length: 201 }, () => [0, 1])), '22023');
  await rejects(save(t, va, 5, [[0, 5]]), '42501');
  const drive = await addVideo(t, c.courseId, { link: { source: 'drive', url: 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/preview', provider: '1AbCdEfGhIjKlMnOp' }, duration: null });
  const vaDrive = await assign(t, drive, p1.id);
  await rejects(save(student, vaDrive, 5, [[0, 5]]), '22023');
  // Drive: the student says they've watched it; other videos refuse that.
  await s.as(student, 'select public.mark_video_watched($1)', [vaDrive]);
  assert.equal((await mine(student)).find((r) => r.video_assignment_id === vaDrive).status, 'watched');
  await rejects(s.as(student, 'select public.mark_video_watched($1)', [va]), '22023');
  const outsider = await enrollStudent(s, (await createCourse(s, t, 'Other')).periods[0].code);
  await rejects(s.as(outsider, 'select public.mark_video_watched($1)', [vaDrive]), '42501');
});

test('progress rows: each student reads only their own; the class\'s teacher reads all; nobody writes directly', async () => {
  const { t, c, p1, student, va } = await setup();
  const classmate = await enrollStudent(s, p1.code);
  await startedAgo(va, p1.id, student, 600);
  await save(student, va, 20, [[0, 20]]);
  assert.equal((await s.as(classmate, 'select * from public.video_progress')).length, 0);
  assert.equal((await s.as(student, 'select * from public.video_progress')).length, 1);
  assert.equal((await s.as(t, 'select * from public.video_progress where assignment_id = $1', [va])).length, 1);
  const stranger = await createTeacher(s, admin);
  assert.equal((await s.as(stranger, 'select * from public.video_progress')).length, 0);
  await rejects(s.as(student, 'update public.video_progress set furthest_seconds = 999'), '42501');
  await rejects(s.as(student, "insert into public.videos (teacher_id, title, source, url) values ($1, 'x', 'file', 'https://a.b/c.mp4')", [student]), '42501');
  assert.ok(c);
});

// ---------------------------------------------------------------------------
// Remove, archive, duplicate; Home and the calendar

test('remove while nobody has watched; afterwards only archive. Duplicate copies the video and settings, never periods or progress', async () => {
  const { t, c, p1, student, videoId, va } = await setup();
  const spare = await addVideo(t, c.courseId, { title: 'Spare' });
  await assign(t, spare, p1.id);
  await s.as(t, 'select public.remove_video($1)', [spare]);
  assert.equal((await s.owner('select count(*)::int as n from public.videos where id = $1', [spare]))[0].n, 0);

  await s.as(t, `select public.save_video_settings($1, '{"note":"Notes out","max_speed":1.25}'::jsonb)`, [videoId]);
  await startedAgo(va, p1.id, student, 60);
  await save(student, va, 5, [[0, 5]]);
  await rejects(s.as(t, 'select public.remove_video($1)', [videoId]), '23514');

  const [{ id: copy }] = await s.as(t, 'select public.duplicate_video($1) as id', [videoId]);
  const [v] = await s.as(t, 'select title, note, max_speed::float as speed, url from public.videos where id = $1', [copy]);
  assert.deepEqual(v, { title: 'Copy of Graphing motion video', note: 'Notes out', speed: 1.25, url: FILE.url });
  assert.equal((await s.as(t, 'select count(*)::int as n from public.video_assignments where video_id = $1', [copy]))[0].n, 0);
  const order = await s.as(t,
    'select video_id from public.activities where course_id = $1 and unit_id is null order by position', [c.courseId]);
  assert.deepEqual(order.map((r) => r.video_id), [videoId, copy]);
  await rejects(s.as(student, 'select public.duplicate_video($1)', [videoId]), '42501');
});

test('Home: a student hides a past-due video and shows it again; not-yet-due and other students\' videos are skipped', async () => {
  const { t, c, p1, student, other, videoId } = await setup();
  const past = await addVideo(t, c.courseId, { title: 'Past' });
  const vaPast = await assign(t, past, p1.id, { opensSeconds: -7200, dueSeconds: -60 });
  const [{ n }] = await s.as(student, "select public.hide_past_due_items('video', $1::uuid[]) as n", [[vaPast]]);
  assert.equal(n, 1);
  const [{ n: none }] = await s.as(other, "select public.hide_past_due_items('video', $1::uuid[]) as n", [[vaPast]]);
  assert.equal(none, 0);
  const vaNow = (await mine(student)).find((r) => r.video_id === videoId).video_assignment_id;
  const [{ n: notDue }] = await s.as(student, "select public.hide_past_due_items('video', $1::uuid[]) as n", [[vaNow]]);
  assert.equal(notDue, 0);
  await s.as(student, "select public.show_hidden_item('video', $1)", [vaPast]);
  assert.equal((await s.as(student, 'select * from public.student_hidden_items')).length, 0);
});

test('calendar feed: a video with a due time is listed with its title', async () => {
  const { student } = await setup();
  const [{ t: token }] = await s.as(student, 'select public.make_calendar_feed() as t');
  const [{ f: feed }] = await s.as(student, 'select public.calendar_feed($1) as f', [token]);
  const videos = feed.events.filter((e) => e.kind === 'video');
  assert.equal(videos.length, 1);
  assert.equal(videos[0].title, 'Graphing motion video');
});
