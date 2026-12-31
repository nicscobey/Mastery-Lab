// How each assignment is submitted (docs/how-submitted-design.md): online, on
// paper, either one, or in class. Paper is checked in by the teacher and never
// becomes Missing by itself; online works as before. Run as the real roles.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createTeacher, createUser, enrollStudent, linkObserver } from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('how-submitted');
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
const save = (x, settings, item = x.item, uid = x.t) => one(uid, 'select public.save_hand_in($1, $2::jsonb) as r', [item, JSON.stringify(settings)]);
const check = (uid, aid, rows) => one(uid, 'select public.check_in_papers($1, $2::jsonb)', [aid, JSON.stringify(Object.entries(rows).map(([student_id, got]) => ({ student_id, got })))]);
// As Grades saves it where there's no score yet (entryFor in lib/grade-entry.ts).
const typeScore = (x, who, fill, more = {}) => one(x.t, 'select public.set_grade_entries($1::jsonb)', [JSON.stringify([{ activity_id: x.act, student_id: who, fill, ...more }])]);
const fillIn = (x, who, percent) => one(x.t, "select public.set_score_changes($1, 'fill', $2::jsonb) as r", [x.act, JSON.stringify([{ student_id: who, percent }])]);
const cell = (x, who) => one(x.t, 'select status, submit_by, paper from public.hand_in_cells where hand_in_assignment_id = $1 and student_id = $2', [x.aid, who]);
const grade = (x, who) => one(x.t, 'select status, grade_pct, late_policy_status, to_grade, past_due from public.hand_in_gradebook_cells where hand_in_assignment_id = $1 and student_id = $2', [x.aid, who]);
const mine = (x, who) => one(who, 'select status, submit_by, submit_note, paper from public.my_hand_ins where hand_in_assignment_id = $1', [x.aid]);
const missing = async (x, who) => (await s.as(x.t, 'select 1 from public.student_missing_work where hand_in_assignment_id = $1 and student_id = $2', [x.aid, who])).length;
const waiting = async (x) => (await one(x.t, 'select waiting from public.papers_to_check_in($1)', [x.c.courseId]))?.waiting ?? 0;
const ways = async (uid) => Object.fromEntries((await s.as(uid, 'select activity_id, assignment_id, submit_by from public.submit_ways()')).map((r) => [r.assignment_id ?? r.activity_id, r.submit_by]));

/** A hand-in, due an hour ago unless `due` says otherwise, for two students. */
async function setup({ by = 'online', due = -hour, opens = -48 * hour } = {}) {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chemistry', ['Period 1']);
  const x = { t, c };
  x.item = (await one(t, 'select public.new_hand_in($1, null, null, $2) as id', [c.courseId, 'Problem set'])).id;
  if (by !== 'online') await save(x, { submit_by: by });
  x.a = await enrollStudent(s, c.periods[0].code, 'ana');
  x.b = await enrollStudent(s, c.periods[0].code, 'ben');
  // In the class since before it opened, as real students are.
  await s.owner(`alter table public.class_enrollment_events disable trigger class_enrollment_events_append_only;
                 update public.class_enrollment_events set occurred_at = now() - interval '9 days' where class_id = '${c.periods[0].id}';
                 alter table public.class_enrollment_events enable trigger class_enrollment_events_append_only;`);
  x.aid = (await one(t, 'select public.assign_hand_in($1, $2, $3, $4) as id', [x.item, c.periods[0].id, at(opens), at(due)])).id;
  x.act = (await s.owner('select id from public.activities where hand_in_id = $1', [x.item]))[0].id;
  return x;
}

const upload = async (uid, aid) => {
  const path = `${uid}/${aid}/draft/${crypto.randomUUID()}.jpg`;
  await s.as(uid, "insert into storage.objects (bucket_id, name) values ('hand-ins', $1)", [path]);
  return path;
};
const addPhoto = async (uid, aid) =>
  one(uid, 'select public.add_hand_in_page($1, $2::jsonb) as id', [aid, JSON.stringify({ kind: 'image', path: await upload(uid, aid), source: 'file', width: 1500, height: 2000, bytes: 1000, sharpness: 200, brightness: 160 })]);
const handIn = async (uid, aid) => {
  await addPhoto(uid, aid);
  return one(uid, 'select public.hand_in_work($1) as r', [aid]);
};

test('a new hand-in is online, and online ones work as before: Missing by themselves', async () => {
  const x = await setup();
  assert.deepEqual(await cell(x, x.a), { status: 'missing', submit_by: 'online', paper: null });
  assert.equal((await grade(x, x.a)).status, 'missing');
  assert.equal(await missing(x, x.a), 1);
  assert.deepEqual(await mine(x, x.a), { status: 'not_started', submit_by: 'online', submit_note: null, paper: null });
  assert.equal(await waiting(x), 0);
  await handIn(x.a, x.aid);
  assert.equal((await cell(x, x.a)).status, 'late');
  await refused(check(x.t, x.aid, { [x.a]: true }), '22023', /change how it's submitted first/);
});

test('on paper: never Missing by itself; checked in is handed in; the teacher marks the others', async () => {
  const x = await setup({ by: 'paper' });
  assert.deepEqual(await cell(x, x.a), { status: 'not_yet', submit_by: 'paper', paper: null });
  const g = await grade(x, x.a);
  assert.deepEqual([g.status, g.grade_pct, g.late_policy_status, g.past_due], ['not_started', null, 'none', true]);
  assert.equal(await missing(x, x.a), 0);
  assert.equal(await waiting(x), 2);

  await check(x.t, x.aid, { [x.a]: true });
  assert.equal((await cell(x, x.a)).status, 'handed_in');
  assert.equal((await grade(x, x.a)).status, 'score_pending');
  assert.equal((await grade(x, x.a)).to_grade, false);
  assert.deepEqual([(await mine(x, x.a)).status, (await mine(x, x.a)).paper], ['handed_in', 'in']);
  assert.equal(await waiting(x), 1);

  await check(x.t, x.aid, { [x.b]: false });
  assert.equal((await cell(x, x.b)).status, 'missing');
  assert.deepEqual([(await grade(x, x.b)).status, (await grade(x, x.b)).late_policy_status], ['missing', 'missing']);
  assert.equal(await missing(x, x.b), 1);
  assert.equal((await mine(x, x.b)).paper, 'missing');
  assert.equal(await waiting(x), 0);

  // Undone: nobody has checked it.
  await check(x.t, x.aid, { [x.b]: null, [x.a]: null });
  assert.equal((await cell(x, x.b)).status, 'not_yet');
  assert.equal(await waiting(x), 2);
});

test('nobody is marked missing before it is due, their own later time included', async () => {
  const x = await setup({ by: 'paper', due: 12 * hour });
  assert.equal(await waiting(x), 2); // Collected at the start of class, before the time itself.
  await refused(check(x.t, x.aid, { [x.a]: false }), '22023', /isn't due yet/);
  await check(x.t, x.aid, { [x.a]: true });
  const y = await setup({ by: 'paper' });
  await one(y.t, 'select public.set_hand_in_student_due($1, $2, $3)', [y.aid, y.b, at(72 * hour)]);
  assert.equal(await waiting(y), 1);
  await refused(check(y.t, y.aid, { [y.a]: false, [y.b]: false }), '22023', /isn't due yet/);
  assert.equal((await cell(y, y.a)).paper, null); // All or none.
  const z = await setup({ by: 'paper', due: 72 * hour });
  assert.equal(await waiting(z), 0);
});

test('a score typed in Grades says the paper came in; a zero does not', async () => {
  const x = await setup({ by: 'paper' });
  const type = (who, score) => typeScore(x, who, score);
  await type(x.a, 90);
  await type(x.b, 0);
  assert.equal((await cell(x, x.a)).status, 'handed_in');
  assert.equal((await mine(x, x.a)).status, 'handed_in');
  assert.equal((await cell(x, x.b)).status, 'not_yet');
  assert.equal(await waiting(x), 1);
  await type(x.a, null);
  assert.equal((await cell(x, x.a)).status, 'not_yet');
});

test('a score from Fill in empty scores says nothing about a paper; one typed over it does, and Undo goes back', async () => {
  const x = await setup({ by: 'paper' });
  await check(x.t, x.aid, { [x.a]: false });
  await fillIn(x, x.a, 50);
  await fillIn(x, x.b, 50);
  assert.deepEqual([(await cell(x, x.a)).status, (await cell(x, x.b)).status, await waiting(x)], ['missing', 'not_yet', 1]);
  await typeScore(x, x.b, 50);
  assert.deepEqual([(await cell(x, x.b)).status, await waiting(x)], ['handed_in', 0], 'the same number, typed');
  await typeScore(x, x.a, 80);
  assert.deepEqual([(await cell(x, x.a)).status, (await mine(x, x.a)).paper, await missing(x, x.a)], ['handed_in', 'in', 0], 'typed over a missing mark');
  await typeScore(x, x.a, 50, { fill_by_hand: false });
  assert.equal((await cell(x, x.a)).status, 'missing');
  // Checked in, a filled-in score isn't the paper's: it still waits for one.
  await fillIn(x, x.b, 30);
  assert.equal((await cell(x, x.b)).status, 'handed_in', 'filling in leaves the typed one');
  await typeScore(x, x.b, null);
  await fillIn(x, x.b, 50);
  await check(x.t, x.aid, { [x.b]: true });
  assert.equal((await s.as(x.t, 'select waiting from public.work_to_grade() where papers')).length, 1);
  // Typed over a real score, it says so too.
  await one(x.t, 'select public.set_grade_entries($1::jsonb)', [JSON.stringify([{ activity_id: x.act, student_id: x.a, fill: null, set: 70 }])]);
  assert.equal((await cell(x, x.a)).status, 'handed_in');
  await refused(typeScore(x, x.a, 50, { fill_by_hand: 'no' }), '22023');
});

test('marked missing holds for the due time it was marked after: more time, and it is not checked yet', async () => {
  const x = await setup({ by: 'paper' });
  await check(x.t, x.aid, { [x.a]: false, [x.b]: false });
  assert.equal(await missing(x, x.a), 1);
  // One student's own time.
  await one(x.t, 'select public.set_hand_in_student_due($1, $2, $3)', [x.aid, x.a, at(72 * hour)]);
  assert.deepEqual(await cell(x, x.a), { status: 'not_yet', submit_by: 'paper', paper: null });
  assert.deepEqual([(await grade(x, x.a)).status, (await grade(x, x.a)).grade_pct], ['not_started', null]);
  assert.equal((await mine(x, x.a)).paper, null);
  assert.equal(await missing(x, x.a), 0);
  assert.equal((await cell(x, x.b)).status, 'missing');
  // The whole period's.
  await one(x.t, 'select public.update_hand_in_assignment($1, $2, $3)', [x.aid, at(-48 * hour), at(48 * hour)]);
  assert.equal((await cell(x, x.b)).status, 'not_yet');
  await refused(check(x.t, x.aid, { [x.b]: false }), '22023', /isn't due yet/);
  // That time passes: still not missing by itself. The teacher can say so again.
  await s.owner("update public.hand_in_papers set checked_at = now() - interval '3 days' where assignment_id = $1", [x.aid]);
  await one(x.t, 'select public.update_hand_in_assignment($1, $2, $3)', [x.aid, at(-48 * hour), at(-hour)]);
  assert.equal((await cell(x, x.b)).status, 'not_yet');
  await check(x.t, x.aid, { [x.b]: false });
  assert.equal((await cell(x, x.b)).status, 'missing');
});

test('marked missing, then done in class: no longer missing anywhere; back on paper, it is again', async () => {
  const x = await setup({ by: 'paper' });
  await check(x.t, x.aid, { [x.a]: false });
  await save(x, { submit_by: 'class' });
  assert.deepEqual(await cell(x, x.a), { status: 'not_yet', submit_by: 'class', paper: null });
  assert.deepEqual([(await grade(x, x.a)).status, (await grade(x, x.a)).grade_pct], ['not_started', null]);
  assert.equal((await mine(x, x.a)).paper, null);
  assert.equal(await missing(x, x.a), 0);
  assert.equal((await s.owner('select state from private.student_work($1, $2) where id = $3', [x.a, [x.c.periods[0].id], x.aid]))[0].state, 'done');
  await save(x, { submit_by: 'either' });
  assert.equal((await cell(x, x.a)).status, 'missing');
});

test('a missing mark is not work: the hand-in can be removed; taking it from a period says it would be lost', async () => {
  const x = await setup({ by: 'paper' });
  await check(x.t, x.aid, { [x.a]: false });
  assert.equal((await s.owner("select private.work_started('handin', $1, $2) as w", [x.aid, x.a]))[0].w, null);
  await refused(one(x.t, "select public.unassign_period('handin', $1)", [x.aid]), '23503', /would be lost/);
  await one(x.t, 'select public.remove_hand_in($1)', [x.item]);
  assert.equal((await s.owner('select 1 from public.hand_in_papers where assignment_id = $1', [x.aid])).length, 0);
});

test('papers to check in: the same count as asking about each student one by one', async () => {
  const x = await setup({ by: 'paper', due: -hour });
  const kids = [x.a, x.b];
  for (let i = 0; i < 9; i++) kids.push(await enrollStudent(s, x.c.periods[0].code, 'kid'));
  await s.owner("alter table public.class_enrollment_events disable trigger class_enrollment_events_append_only");
  await s.owner("update public.class_enrollment_events set occurred_at = now() - interval '9 days' where class_id = $1", [x.c.periods[0].id]);
  await s.owner("alter table public.class_enrollment_events enable trigger class_enrollment_events_append_only");
  const slow = async () => (await s.owner(`select count(*)::int as n from public.class_enrollments e join public.hand_in_assignments ha on ha.class_id = e.class_id
     where ha.id = $1 and e.status = 'active' and not private.is_test_student(e.student_id) and private.open_to(ha.id, e.student_id, ha.opens_at)
       and coalesce(private.hand_in_due_at(ha.id, e.student_id), now()) < now() + interval '1 day'
       and not exists (select 1 from public.excused_work w where w.activity_id = $2 and w.student_id = e.student_id)
       and not exists (select 1 from public.hand_in_versions v where v.assignment_id = ha.id and v.student_id = e.student_id)
       and private.paper_state(ha.id, e.student_id) is null`, [x.aid, x.act]))[0].n;
  const same = async (n, what) => assert.deepEqual([await waiting(x), await slow()], [n, n], what);
  const type = (who, score) => typeScore(x, who, score);
  await same(11, 'nothing said yet');
  await check(x.t, x.aid, { [kids[0]]: true, [kids[1]]: false, [kids[2]]: false });
  await same(8, 'in, and marked missing');
  await type(kids[3], 70);
  await type(kids[4], 0);
  await same(7, 'a typed score, and a typed zero');
  await one(x.t, 'select public.set_work_excused($1, $2, true)', [x.act, kids[5]]);
  await same(6, 'excused');
  await one(x.t, 'select public.set_hand_in_student_due($1, $2, $3)', [x.aid, kids[2], at(3 * hour)]);
  await same(7, 'more time after a missing mark, due within a day');
  await one(x.t, 'select public.set_hand_in_student_due($1, $2, $3)', [x.aid, kids[6], at(72 * hour)]);
  await same(6, 'due in three days');
  await s.owner("insert into public.work_student_dates (assignment_id, class_id, student_id, kind, opens_at) values ($1, $2, $3, 'handin', now() + interval '1 hour')", [x.aid, x.c.periods[0].id, kids[7]]);
  await same(5, 'it opens later for one');
  await save(x, { submit_by: 'either' });
  await handIn(kids[8], x.aid);
  assert.equal(await waiting(x), await slow());
  await s.as(x.t, 'select public.open_test_student($1)', [x.c.periods[0].id]);
  assert.equal(await waiting(x), await slow());
  await s.as(x.t, 'select public.remove_student($1, $2)', [x.c.periods[0].id, kids[9]]);
  assert.equal(await waiting(x), await slow());
  await one(x.t, 'select public.update_hand_in_assignment($1, $2, null)', [x.aid, at(-48 * hour)]);
  assert.equal(await waiting(x), await slow(), 'no due time');
});

test('needs grading: papers that are in wait for a typed score, in rows of their own', async () => {
  const x = await setup({ by: 'either' });
  const rows = async () => (await s.as(x.t, 'select papers, waiting, late, again, oldest_at, cardinality(handed_in_at) as n from public.work_to_grade()')).map((r) => [r.papers, r.waiting]).sort();
  const left = async () => (await s.owner(`select private.paper_to_grade($1, e.student_id, $2) as w from public.class_enrollments e where e.class_id = $3`, [x.aid, x.act, x.c.periods[0].id])).filter((r) => r.w).length;
  const type = (who, score) => typeScore(x, who, score);
  assert.deepEqual(await rows(), []);
  await check(x.t, x.aid, { [x.a]: true, [x.b]: true });
  assert.deepEqual([await rows(), await left()], [[[true, 2]], 2]);
  // Handed in online too: the file is what's graded.
  await handIn(x.b, x.aid);
  assert.deepEqual([await rows(), await left()], [[[false, 1], [true, 1]], 1]);
  await type(x.a, 0);
  assert.deepEqual([await rows(), await left()], [[[false, 1]], 0], 'a zero is a score');
  await type(x.a, null);
  await one(x.t, 'select public.set_work_excused($1, $2, true)', [x.act, x.a]);
  assert.deepEqual(await rows(), [[false, 1]], 'excused');
  await one(x.t, 'select public.set_work_excused($1, $2, false)', [x.act, x.a]);
  await check(x.t, x.aid, { [x.a]: false });
  assert.deepEqual(await rows(), [[false, 1]], 'marked missing');
  await check(x.t, x.aid, { [x.a]: true });
  const stranger = await createTeacher(s, admin);
  assert.deepEqual(await s.as(stranger, 'select * from public.work_to_grade()'), []);
  await one(x.t, 'select public.set_hand_in_archived($1, true)', [x.item]);
  assert.deepEqual(await rows(), []);
});

test('no files where it is on paper or in class; what was handed in stays and counts', async () => {
  const x = await setup({ due: 24 * hour });
  await handIn(x.a, x.aid);
  await addPhoto(x.b, x.aid);
  for (const [by, words] of [['paper', /taking this on paper/], ['class', /done in class/]]) {
    await save(x, { submit_by: by });
    await refused(addPhoto(x.b, x.aid), '55000', words);
    await refused(one(x.b, 'select public.hand_in_work($1)', [x.aid]), '55000', words);
    await refused(one(x.a, 'select public.start_hand_in_again($1)', [x.aid]), '55000', words);
    await refused(one(x.b, 'select public.start_hand_in_phone($1)', [x.aid]), '55000', words);
    assert.equal((await cell(x, x.a)).status, 'handed_in');
    assert.equal((await grade(x, x.a)).to_grade, true);
    assert.equal((await mine(x, x.a)).status, 'handed_in');
  }
  // Back online: the saved page is still there.
  await save(x, { submit_by: 'online' });
  assert.equal((await mine(x, x.b)).status, 'draft');
  await one(x.b, 'select public.hand_in_work($1)', [x.aid]);
});

test('either one: a file or a paper; the file is the one that is graded', async () => {
  const x = await setup({ by: 'either' });
  assert.equal((await cell(x, x.a)).status, 'not_yet');
  await handIn(x.a, x.aid);
  await check(x.t, x.aid, { [x.b]: true });
  assert.equal((await cell(x, x.a)).status, 'late');
  assert.equal((await cell(x, x.b)).status, 'handed_in');
  assert.equal(await waiting(x), 0);
  // Marked missing first, then handed in online.
  const y = await setup({ by: 'either' });
  await check(y.t, y.aid, { [y.a]: false });
  assert.equal((await cell(y, y.a)).status, 'missing');
  await handIn(y.a, y.aid);
  assert.equal((await cell(y, y.a)).status, 'late');
});

test('in class: nothing to submit, never missing, nothing to check in', async () => {
  const x = await setup({ by: 'class' });
  assert.equal((await cell(x, x.a)).status, 'not_yet');
  assert.equal((await grade(x, x.a)).status, 'not_started');
  assert.equal(await waiting(x), 0);
  await refused(check(x.t, x.aid, { [x.a]: true }), '22023', /change how it's submitted first/);
});

test('papers already checked in keep counting: it can turn to Either one, not to online', async () => {
  const x = await setup({ by: 'paper' });
  await check(x.t, x.aid, { [x.a]: true });
  for (const by of ['online', 'class']) await refused(save(x, { submit_by: by }), '22023', /choose Either one/);
  await save(x, { submit_by: 'either' });
  assert.equal((await cell(x, x.a)).status, 'handed_in');
  await refused(one(x.t, 'select public.remove_hand_in($1)', [x.item]), '23514', /archive it instead/);
  await refused(one(x.t, "select public.unassign_period('handin', $1)", [x.aid]), '23503', /started this/);
  assert.equal((await s.owner("select private.work_started('handin', $1, $2) as w", [x.aid, x.a]))[0].w.done, true);
});

test('only the class teacher checks papers in, and only for their own students; a student sees only their own', async () => {
  const x = await setup({ by: 'paper' });
  const y = await setup({ by: 'paper' });
  await refused(check(y.t, x.aid, { [x.a]: true }), '42501');
  await refused(check(x.t, x.aid, { [y.a]: true }), '42501');
  await refused(check(x.a, x.aid, { [x.a]: true }), '42501');
  await refused(s.as(x.a, "insert into public.hand_in_papers (assignment_id, class_id, teacher_id, student_id, got) values ($1, $2, $3, $4, true)", [x.aid, x.c.periods[0].id, x.t, x.a]), '42501');
  await check(x.t, x.aid, { [x.a]: true, [x.b]: true });
  assert.equal((await s.as(x.a, 'select student_id from public.hand_in_papers')).length, 1);
  assert.equal((await s.as(y.t, 'select student_id from public.hand_in_papers')).length, 0);
  assert.equal((await s.as(y.t, 'select * from public.papers_to_check_in($1)', [x.c.courseId])).length, 0);
  await refused(one(y.t, 'select public.set_submit_by($1, $2)', [[x.item], 'either']), '42501');
  await refused(save(x, { submit_by: 'post' }), '22023');
});

test('several at once: all or none', async () => {
  const x = await setup();
  const other = (await one(x.t, 'select public.new_hand_in($1, null, null, $2) as id', [x.c.courseId, 'Second'])).id;
  assert.equal((await one(x.t, 'select public.set_submit_by($1, $2) as n', [[x.item, other], 'paper'])).n, 2);
  await check(x.t, x.aid, { [x.a]: true });
  await refused(one(x.t, 'select public.set_submit_by($1, $2)', [[other, x.item], 'online']), '22023', /Problem set/);
  const rows = await s.owner('select submit_by from public.hand_ins where id = any ($1)', [[x.item, other]]);
  assert.deepEqual(rows.map((r) => r.submit_by), ['paper', 'paper']);
});

test('a copy keeps how it is submitted and where it goes; the page tells a student who has it open', async () => {
  const x = await setup();
  const version = async () => (await one(x.a, "select public.reading_version('handin', $1) as v", [x.aid])).v;
  const before = await version();
  await save(x, { submit_by: 'paper', submit_note: '  The tray by the door ' });
  assert.notEqual(await version(), before);
  assert.equal((await mine(x, x.a)).submit_note, 'The tray by the door');
  const [{ id }] = await s.owner('select private.copy_hand_in($1, $2, null, null, null) as id', [x.item, x.c.courseId]);
  assert.deepEqual((await s.owner('select submit_by, submit_note from public.hand_ins where id = $1', [id]))[0], { submit_by: 'paper', submit_note: 'The tray by the door' });
  await save(x, { submit_by: 'online', submit_note: null });
  assert.equal(await version(), before);
});

test('submit_ways: a teacher sees all of theirs, a student what they were given, an observer the student they follow', async () => {
  const x = await setup({ by: 'paper' });
  const y = await setup({ by: 'class' });
  assert.deepEqual(await ways(x.t), { [x.act]: 'paper' });
  assert.deepEqual(await ways(x.a), { [x.aid]: 'paper' });
  assert.deepEqual(await ways(y.a), { [y.aid]: 'class' });
  const observer = await createUser(s, 'observer');
  assert.deepEqual(await ways(observer), {});
  await linkObserver(s, observer, x.a);
  assert.deepEqual(await ways(observer), { [x.aid]: 'paper' });
  await one(y.t, 'select public.set_hand_in_assignment_archived($1, true)', [y.aid]);
  assert.deepEqual(await ways(y.a), {});
  const unit = (await s.owner('insert into public.units (course_id, teacher_id, title, position, hidden) values ($1, $2, $3, 1, true) returning id', [x.c.courseId, x.t, 'Later']))[0].id;
  await s.owner('update public.activities set unit_id = $1 where id = $2', [unit, x.act]);
  assert.deepEqual(await ways(x.a), {});
});

test("an observer's lists: checked in is done, not checked in isn't missing, marked missing is", async () => {
  const state = async (x, who) => (await s.owner('select state from private.student_work($1, $2) where id = $3', [who, [x.c.periods[0].id], x.aid]))[0].state;
  const x = await setup({ by: 'paper' });
  assert.equal(await state(x, x.a), 'open');
  await check(x.t, x.aid, { [x.a]: true, [x.b]: false });
  assert.equal(await state(x, x.a), 'done');
  assert.equal(await state(x, x.b), 'past_due');
  const y = await setup({ by: 'class' });
  assert.equal(await state(y, y.a), 'done');
  const z = await setup();
  assert.equal(await state(z, z.a), 'past_due');
});

test('a quiz with an answer on paper that the teacher collects is online and on paper; with photos of it, online', async () => {
  const x = await setup();
  const make = async (type, spec) => {
    const { id } = await one(x.t, "select public.create_test($1, null, 'Quiz', 'quiz') as id", [x.c.courseId]);
    await one(x.t, 'select public.create_test_spec_question($1, null, $2, $3, $4::jsonb, null, 2) as id', [id, type, 'Draw it.', JSON.stringify(spec)]);
    await s.as(x.t, 'select public.publish_test($1)', [id]);
    const { id: placed } = await one(x.t, "select public.assign_test($1, $2, now() - interval '1 hour', now() + interval '1 day', true, '{}', 'on_submit', true) as id", [id, x.c.periods[0].id]);
    return { id, placed };
  };
  const paper = await make('paper', { how: 'paper' });
  const file = await make('paper', { how: 'file', file_types: ['pdf'] });
  const written = await make('written', { min: 5, max: null, spell: true });
  assert.deepEqual(await ways(x.a), { [paper.placed]: 'both' });
  assert.deepEqual(Object.values(await ways(x.t)), ['both']);
  await s.owner('update public.assessments set paper_upload_minutes = 10 where id = $1', [paper.id]);
  assert.deepEqual(await ways(x.a), {});
  assert.ok(file.placed && written.placed);
});

test("a phone's calendar is told how each one is submitted", async () => {
  const x = await setup({ by: 'paper', due: 24 * hour });
  const { token } = await one(x.a, 'select public.make_calendar_feed() as token');
  const feed = (await s.owner('select public.calendar_feed($1) as f', [token]))[0].f;
  assert.equal(JSON.stringify(feed).includes('"submit_by": "paper"') || JSON.stringify(feed).includes('"submit_by":"paper"'), true);
});

// A typed score is shown, and told about, by the same rules as a graded file.
const release = (x, rule) => one(x.t, 'select public.save_hand_in_results_release($1, $2)', [x.item, rule]);
const onGrades = async (x, who) => {
  const { items } = (await one(who, 'select public.my_class_grade($1) as g', [x.c.courseId])).g;
  const i = items.find((r) => r.item_id === x.aid);
  return { status: i.status, filled: i.filled ?? null, by: i.filled_by_hand ?? null, released: i.released };
};
const news = async (who) => (await s.as(who, 'select kind, assignment_id, has_note from public.my_score_news()')).map((r) => [r.kind, r.assignment_id, r.has_note]);
const unshared = async (x) => {
  // The answer for a class at once is the one for each student.
  const each = await s.owner('select ha.id as assignment_id, e.student_id from public.hand_in_assignments ha join public.class_enrollments e on e.class_id = ha.class_id where ha.class_id = $1 and private.paper_score_hidden(ha.id, e.student_id) order by 1, 2', [x.c.periods[0].id]);
  assert.deepEqual(await s.owner('select assignment_id, student_id from private.paper_scores_hidden($1) order by 1, 2', [x.c.courseId]), each);
  return (await one(x.t, 'select public.class_grade_setup($1) as g', [x.c.courseId])).g.hidden;
};

test('a typed score is shared, and in the news, as soon as it is graded by default', async () => {
  const x = await setup({ by: 'paper' });
  await fillIn(x, x.b, 50);
  assert.deepEqual(await news(x.b), [], 'nothing about one filled in');
  assert.equal((await onGrades(x, x.b)).by, false);
  await typeScore(x, x.a, 80);
  assert.deepEqual(await onGrades(x, x.a), { status: (await onGrades(x, x.a)).status, filled: 80, by: true, released: true });
  assert.deepEqual(await news(x.a), [['handin', x.aid, false]]);
  assert.deepEqual(await unshared(x), []);
  await typeScore(x, x.a, null);
  assert.deepEqual(await news(x.a), [], 'taken away, no news');
  await typeScore(x, x.a, 0);
  assert.deepEqual(await news(x.a), [['handin', x.aid, false]], 'a zero is a score');
  await one(x.t, 'select public.set_work_excused($1, $2, true)', [x.act, x.a]);
  assert.deepEqual(await news(x.a), [], 'excused');
});

test('a typed score the teacher has not shown stays hidden: Grades, the news and an observer; then it is shown to all', async () => {
  const x = await setup({ by: 'paper' });
  const observer = await createUser(s, 'observer');
  await linkObserver(s, observer, x.a);
  const seen = async () => (await one(observer, 'select public.observer_new_scores($1) as r', [x.a])).r;
  await seen();
  await release(x, 'manual');
  await typeScore(x, x.a, 80);
  await typeScore(x, x.b, 0);
  const a = await onGrades(x, x.a);
  assert.deepEqual([a.status, a.filled, a.released], ['score_pending', null, false]);
  const b = await onGrades(x, x.b);
  assert.deepEqual([['not_started', 'missing'].includes(b.status), b.filled, b.released, b.by], [true, null, false, false], 'a zero does not say it was handed in');
  assert.deepEqual([await news(x.a), await news(x.b)], [[], []]);
  assert.deepEqual((await unshared(x)).length, 2);
  assert.ok(!JSON.stringify(await seen()).includes(x.aid));
  await one(x.t, 'select public.release_hand_in_results($1)', [x.aid]);
  assert.deepEqual([(await onGrades(x, x.a)).filled, await news(x.a), await unshared(x)], [80, [['handin', x.aid, false]], []]);
  assert.ok(JSON.stringify(await seen()).includes(x.aid));
});

test("a typed score shared after it closes, each student's own time included; online work is as it was", async () => {
  const x = await setup({ by: 'class', due: hour });
  await release(x, 'after_close');
  await typeScore(x, x.a, 80);
  assert.deepEqual([(await onGrades(x, x.a)).released, await news(x.a)], [false, []]);
  assert.equal((await unshared(x)).length, 1);
  await one(x.t, 'select public.update_hand_in_assignment($1, $2, $3)', [x.aid, at(-48 * hour), at(-hour)]);
  assert.deepEqual([(await onGrades(x, x.a)).released, await news(x.a)], [true, [['handin', x.aid, false]]]);
  await one(x.t, 'select public.set_hand_in_student_due($1, $2, $3)', [x.aid, x.a, at(72 * hour)]);
  assert.deepEqual([(await onGrades(x, x.a)).released, await news(x.a)], [false, []]);
  assert.equal((await unshared(x)).length, 1);
  await typeScore(x, x.b, 70);
  assert.equal((await unshared(x)).length, 1, 'only the one with more time');
  await s.owner('update public.hand_in_assignments set results_hidden_at = now() where id = $1', [x.aid]);
  assert.equal((await unshared(x)).length, 2, 'Hide scores');
  const y = await setup();
  await release(y, 'manual');
  await typeScore(y, y.a, 80);
  assert.deepEqual([(await onGrades(y, y.a)).filled, await news(y.a), await unshared(y)], [80, [], []]);
});
