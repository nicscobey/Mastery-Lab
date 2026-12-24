// Full rubrics (docs/review/rubrics.md): a class's rubrics, copies and sharing;
// a rubric on a hand-in and changing it once work is graded; row comments,
// extra points and feedback without a score; what students and observers
// read; students scoring themselves; and typed answers. Run as the real roles.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createTeacher, enrollStudent } from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('rubrics');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const rejects = (promise, code, message) =>
  assert.rejects(promise, (e) => (assert.equal(e.code, code, e.message), !message || assert.match(e.message, message), true));
const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const at = (hours) => new Date(Date.now() + hours * 3600_000).toISOString();
const level = (name, min, max = min, desc = '') => ({ name, min, max, desc });
const row = (title, points, extra = {}) => ({
  title, desc: '', kind: 'levels', points, levels: [level('Full', points, points, `All of ${title}`), level('Half', points / 2), level('None', 0)], ...extra,
});
const RUBRIC = {
  name: 'Lab report', scoring: 'points', order: 'high', range: false,
  rows: [row('Question', 4), row('Data', 6), { title: 'Style', desc: '', kind: 'note', points: 0, levels: [] }],
};
const create = async (t, course, rubric = RUBRIC, start = null) =>
  (await one(t, 'select public.create_rubric($1, $2::jsonb, $3::jsonb) as id', [course, JSON.stringify(rubric), start && JSON.stringify(start)])).id;
const save = async (t, item, settings) => (await one(t, 'select public.save_hand_in($1, $2::jsonb) as r', [item, JSON.stringify(settings)])).r;
const putOn = (t, item, extra = {}, rubric = RUBRIC) => save(t, item, { rubric_use: { rubric, ...extra } });
const grade = async (t, version, points, total, comments = [], note = '') =>
  (await one(t, 'select public.grade_hand_in($1, $2::jsonb, $3::jsonb, $4, $5) as r', [version, JSON.stringify(points), JSON.stringify(comments), total, note])).r;
const stored = async (t, version) => one(t, 'select rubric_points, rubric_comments, total::float as total, graded_at, out_of::float as out_of, scored_with, regrade from public.hand_in_grades where version_id = $1', [version]);
const cell = async (x, student) => one(x.t, 'select status, to_grade, grade_pct::float as pct, points_earned::float as earned, points_possible::float as of from public.hand_in_gradebook_cells where hand_in_assignment_id = $1 and student_id = $2', [x.aid, student]);
const feedback = async (uid, aid) => (await one(uid, 'select public.my_hand_in_feedback($1) as r', [aid])).r;
const waiting = async (x) => (await s.as(x.t, 'select * from public.work_to_grade()')).reduce((n, r) => n + r.waiting, 0);

async function handIn(uid, aid) {
  const path = `${uid}/${aid}/draft/${crypto.randomUUID()}.jpg`;
  await s.as(uid, "insert into storage.objects (bucket_id, name) values ('hand-ins', $1)", [path]);
  await s.as(uid, 'select public.add_hand_in_page($1, $2::jsonb)', [aid, JSON.stringify({
    path, kind: 'image', source: 'file', width: 1500, height: 2000, sharpness: 210, brightness: 160, bytes: 300000,
  })]);
  return (await one(uid, 'select public.hand_in_work($1) as r', [aid])).r.version_id;
}
async function setup(extra = {}, rubric = RUBRIC) {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chemistry', ['Period 1']);
  const [p] = c.periods;
  const { id: unit } = await one(t, 'select public.create_unit($1, $2) as id', [c.courseId, 'Unit 1']);
  const { id: item } = await one(t, 'select public.new_hand_in($1, $2, null, $3) as id', [c.courseId, unit, 'Lab write-up']);
  await putOn(t, item, extra, rubric);
  const { id: aid } = await one(t, 'select public.assign_hand_in($1, $2, $3, $4) as id', [item, p.id, at(-1), at(24)]);
  const a = await enrollStudent(s, p.code, 'ana');
  const b = await enrollStudent(s, p.code, 'ben');
  return { t, c, p, unit, item, aid, a, b, va: await handIn(a, aid), vb: await handIn(b, aid) };
}

test('a class keeps its rubrics: checked, saved, put away, deleted, and nobody else\'s', async () => {
  const t = await createTeacher(s, admin);
  const other = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chemistry', ['P1']);
  const id = await create(t, c.courseId, RUBRIC, { levels: 3, names: 'Complete to missing', range: true });
  const r = await one(t, 'select rubric, shared, copied_from, archived_at from public.rubrics where id = $1', [id]);
  assert.deepEqual(r, { rubric: RUBRIC, shared: 'none', copied_from: null, archived_at: null });
  assert.deepEqual(await one(t, 'select levels, names, range from public.rubric_starts'), { levels: 3, names: 'Complete to missing', range: true });
  // A row's points are its highest level's, whatever was sent.
  await s.as(t, 'select public.save_rubric($1, $2::jsonb)', [id, JSON.stringify({ ...RUBRIC, name: ' Lab  report 2 ', rows: [{ ...row('Q', 4), points: 99 }] })]);
  const saved = (await one(t, 'select rubric from public.rubrics where id = $1', [id])).rubric;
  assert.equal(saved.name, 'Lab report 2');
  assert.equal(saved.rows[0].points, 4);
  for (const [bad, why] of [
    [{ ...RUBRIC, name: ' ' }, /name/], [{ ...RUBRIC, rows: [] }, /1 to 20/], [{ ...RUBRIC, rows: [row(' ', 4)] }, /each row/],
    [{ ...RUBRIC, rows: [row('Q', 4, { levels: [level('A', 1)] })] }, /2 to 8/], [{ ...RUBRIC, rows: [row('Q', 4, { levels: [level('A', 3, 1), level('B', 0)] })] }, /lower number/],
    [{ ...RUBRIC, rows: [row('Q', 0)] }, /more than 0/], [{ ...RUBRIC, rows: [row('Q', 4, { levels: [level('A', null), level('B', 0)] })] }, /needs points/],
    [{ ...RUBRIC, rows: [row('A', 600), row('B', 600)] }, /at most 1000/],
  ]) await rejects(s.as(t, 'select public.save_rubric($1, $2::jsonb)', [id, JSON.stringify(bad)]), '22023', why);
  for (const sql of ["save_rubric($1, '{}'::jsonb)", 'set_rubric_archived($1, true)', 'delete_rubric($1)', "share_rubric($1, 'school')", 'update_rubric_uses($1)']) {
    await rejects(s.as(other, `select public.${sql}`, [id]), '42501');
  }
  await rejects(create(other, c.courseId), '42501');
  const kid = await enrollStudent(s, c.periods[0].code, 'kid');
  await rejects(create(kid, c.courseId), '42501');
  assert.equal((await s.as(kid, 'select * from public.rubrics')).length + (await s.as(other, 'select * from public.rubrics')).length, 0);
  await s.as(t, 'select public.set_rubric_archived($1, true)', [id]);
  assert.ok((await one(t, 'select archived_at from public.rubrics')).archived_at);
  await s.as(t, 'select public.delete_rubric($1)', [id]);
  assert.equal((await s.as(t, 'select * from public.rubrics')).length, 0);
});

test('sharing: every teacher or the ones chosen can look and take a copy, never change it', async () => {
  const [t, u, v] = [await createTeacher(s, admin), await createTeacher(s, admin), await createTeacher(s, admin)];
  const c = await createCourse(s, t, 'Chemistry', ['P1']);
  const c2 = await createCourse(s, t, 'AP Chemistry', ['P1']);
  const cu = await createCourse(s, u, 'Biology', ['P1']);
  const id = await create(t, c.courseId);
  const seen = async (uid) => (await s.as(uid, 'select * from public.shared_rubrics()')).filter((r) => r.id === id);
  const share = (scope, who = []) => s.as(t, 'select public.share_rubric($1, $2, $3)', [id, scope, who]);
  const copy = async (uid, courses) => (await one(uid, 'select public.copy_rubric($1, $2) as r', [id, courses])).r;
  assert.equal((await seen(u)).length, 0);
  await rejects(copy(u, [cu.courseId]), '42501');
  await rejects(share('some'), '22023');
  await rejects(share('some', [t]), '42501');
  await share('some', [u]);
  assert.equal((await seen(u)).length, 1);
  assert.equal((await seen(v)).length, 0);
  await share('school');
  assert.equal((await seen(v)).length, 1);
  assert.deepEqual(Object.keys((await seen(v))[0]).sort(), ['id', 'rubric', 'teacher_name']);
  assert.equal((await seen(t)).length, 0, 'not their own');
  assert.equal((await s.as(t, 'select * from public.rubric_shares')).length, 0, 'the chosen teachers are let go');

  const [mine] = await copy(u, [cu.courseId]);
  const name = (await s.owner(`select display_name from public.profiles where id = '${t}'`));
  const got = await one(u, 'select rubric, shared, copied_from from public.rubrics where id = $1', [mine]);
  assert.deepEqual(got.rubric, RUBRIC);
  assert.equal(got.shared, 'none');
  assert.ok(got.copied_from);
  assert.ok(name);
  await rejects(copy(u, [c.courseId]), '42501');
  await copy(t, [c.courseId, c2.courseId]);
  assert.deepEqual((await s.as(t, "select co.name as class, r.rubric ->> 'name' as name, r.copied_from from public.rubrics r join public.courses co on co.id = r.course_id where r.id <> $1 order by 1", [id])),
    [{ class: 'AP Chemistry', name: 'Lab report', copied_from: 'Chemistry' }, { class: 'Chemistry', name: 'Lab report (copy)', copied_from: null }]);
  await s.as(t, 'select public.set_rubric_archived($1, true)', [id]);
  assert.equal((await seen(v)).length, 0, 'put away');
  assert.ok((await s.as(t, 'select * from public.other_teachers()')).some((r) => r.id === u));
  await rejects(s.as(await enrollStudent(s, c.periods[0].code, 'kid'), 'select * from public.other_teachers()'), '42501');
});

test('on a hand-in: it sets the points or not, students see it before only when shown, and copies keep it', async () => {
  const x = await setup();
  const mine = async () => one(x.a, 'select points::float as points, rubric, rubric_look from public.my_hand_ins where hand_in_assignment_id = $1', [x.aid]);
  assert.deepEqual(await mine(), { points: 10, rubric: RUBRIC.rows, rubric_look: { name: 'Lab report', scoring: 'points', order: 'high', sets_score: true, show_total: true, self_score: false } });
  assert.equal((await s.as(x.a, 'select * from public.hand_in_rubrics')).length, 0);
  await putOn(x.t, x.item, { show_before: false });
  assert.deepEqual((await mine()).rubric, []);
  // Only feedback: the points are the teacher's own.
  await save(x.t, x.item, { rubric_use: { rubric: RUBRIC, sets_score: false }, points: 25 });
  assert.equal((await mine()).points, 25);
  assert.equal((await putOn(x.t, x.item, { sets_score: true }, { ...RUBRIC, scoring: 'feedback' })).rubric_use.sets_score, false);
  await rejects(putOn(x.t, x.item, {}, { ...RUBRIC, rows: [RUBRIC.rows[2]] }), '22023', /row with points/);
  // A copy of the class's rubric: linked for its owner only, and it changes only when asked.
  const id = await create(x.t, x.c.courseId);
  const kept = (await putOn(x.t, x.item, { rubric_id: id })).rubric_use;
  assert.equal(kept.rubric_id, id);
  await s.as(x.t, 'select public.save_rubric($1, $2::jsonb)', [id, JSON.stringify({ ...RUBRIC, rows: [row('Question', 8)] })]);
  assert.equal((await mine()).points, 10);
  assert.deepEqual((await s.as(x.t, 'select rubric_id, kind, title, fixed from public.rubric_uses($1)', [x.c.courseId])), [{ rubric_id: id, kind: 'handin', title: 'Lab write-up', fixed: false }]);
  assert.equal((await one(x.t, 'select public.update_rubric_uses($1) as n', [id])).n, 1);
  assert.equal((await mine()).points, 8);
  await save(x.t, x.item, { rubric_use: null, points: 12 });
  assert.deepEqual(await mine(), { points: 12, rubric: [], rubric_look: null });
});

test('grading: row comments, extra points, and rows that take no points', async () => {
  const x = await setup();
  await grade(x.t, x.va, [4, 7, null], 11, ['', ' Great table ', 'Neat']);
  let g = await stored(x.t, x.va);
  assert.deepEqual([g.rubric_points, g.rubric_comments, g.total], [[4, 7, null], ['', 'Great table', 'Neat'], 11]);
  assert.equal((await cell(x, x.a)).pct, 110);
  const [f] = await feedback(x.a, x.aid);
  assert.deepEqual(f.rubric.map((r) => [r.title, Number(r.points), r.earned]), [['Question', 4, 4], ['Data', 6, 7]]);
  assert.deepEqual([f.detail.rubric, f.detail.earned, f.detail.comments, f.detail.sets_score], [RUBRIC, [4, 7, null], ['', 'Great table', 'Neat'], true]);
  for (const [points, total, comments] of [[[4, 6, 1], 11], [[4, 6], 10], [[4, 1001, null], 10], [[4, 6, null], 12], [[-1, 6, null], 5], [[4, 6, null], 10, ['x']], [[4, 6, null], 10, ['x'.repeat(2001), '', '']]]) {
    await rejects(grade(x.t, x.va, points, total, comments), '22023');
  }
  await rejects(grade(x.a, x.va, [4, 6, null], 10), '42501');
  await rejects(grade(await createTeacher(s, admin), x.va, [4, 6, null], 10), '42501');
  // The app that was live before: comments are left alone, and no row goes over.
  await s.as(x.t, "select public.save_hand_in_grade($1, '[4, 5, null]', 9, '')", [x.va]);
  assert.deepEqual((await stored(x.t, x.va)).rubric_comments, ['', 'Great table', 'Neat']);
  await rejects(s.as(x.t, "select public.save_hand_in_grade($1, '[4, 7, null]', 9, '')", [x.va]), '22023');
});

test('feedback without a score: graded once every row is, out to the student, and no grade', async () => {
  const x = await setup({}, { ...RUBRIC, scoring: 'feedback' });
  assert.equal(await waiting(x), 2);
  await grade(x.t, x.va, [4, null, null], null);
  assert.equal((await feedback(x.a, x.aid))[0].released, false);
  await grade(x.t, x.va, [4, 3, null], null, ['', 'Almost', '']);
  const [f] = await feedback(x.a, x.aid);
  assert.deepEqual([f.released, f.total, f.detail.sets_score, f.detail.comments[1]], [true, null, false, 'Almost']);
  assert.equal(await waiting(x), 1);
  assert.deepEqual(await cell(x, x.a), { status: 'score_pending', to_grade: false, pct: null, earned: null, of: 10 });
  // Home and News say there's feedback, not a score.
  const home = await s.as(x.a, 'select kind, test_kind, has_note from public.my_scores()');
  assert.deepEqual(home.map((r) => ({ ...r })), [{ kind: 'handin', test_kind: 'feedback', has_note: false }]);
  await grade(x.t, x.va, [], null);
  assert.equal(await waiting(x), 2);
  assert.equal((await s.as(x.a, 'select * from public.my_scores()')).length, 0);
});

test('changing the rubric after grading: scores stay, out of what they were, or wait to be graded again', async () => {
  const x = await setup();
  await grade(x.t, x.va, [4, 3, null], 7, ['', 'Units?', '']);
  await grade(x.t, x.vb, [2, null, null], null);
  // Words only: nothing is set aside.
  const words = { ...RUBRIC, rows: [{ ...RUBRIC.rows[0], desc: 'New words' }, ...RUBRIC.rows.slice(1)] };
  await putOn(x.t, x.item, {}, words);
  assert.equal((await stored(x.t, x.va)).out_of, null);

  const bigger = { ...RUBRIC, rows: [row('Method', 10), RUBRIC.rows[0], RUBRIC.rows[1], RUBRIC.rows[2]] };
  await putOn(x.t, x.item, { regrade: 'keep' }, bigger);
  let g = await stored(x.t, x.va);
  assert.deepEqual([g.out_of, g.total, g.rubric_points, g.regrade, g.scored_with.rubric.rows.length], [10, 7, [4, 3, null], null, 3]);
  assert.deepEqual(await cell(x, x.a), { status: 'graded', to_grade: false, pct: 70, earned: 7, of: 10 });
  assert.deepEqual((await feedback(x.a, x.aid))[0].points, 10);
  assert.deepEqual((await stored(x.t, x.vb)).rubric_points, [null, 2, null, null], 'started, not graded: rows line up with the new one');
  // Fixing the kept score uses the rubric it was given with.
  await grade(x.t, x.va, [4, 6, null], 10);
  assert.equal((await cell(x, x.a)).pct, 100);
  await rejects(grade(x.t, x.va, [1, 4, 6, null], 11), '22023');

  // Grade that one again after all; back; and again to the end.
  await s.as(x.t, 'select public.regrade_hand_in($1, true)', [x.va]);
  g = await stored(x.t, x.va);
  assert.deepEqual(g.regrade, { points: [null, 4, 6, null], comments: [] });
  assert.equal(await waiting(x), 2);
  assert.deepEqual(await cell(x, x.a), { status: 'graded', to_grade: true, pct: 100, earned: 10, of: 10 });
  await s.as(x.t, 'select public.regrade_hand_in($1, false)', [x.va]);
  assert.equal((await cell(x, x.a)).to_grade, false);
  await s.as(x.t, 'select public.regrade_hand_in($1, true)', [x.va]);
  assert.equal((await grade(x.t, x.va, [null, 4, 5, null], null, ['', 'Hi', '', ''])).waiting, true);
  assert.equal((await feedback(x.a, x.aid))[0].total, 10, 'the first score stands');
  await grade(x.t, x.va, [10, 4, 5, null], 19);
  g = await stored(x.t, x.va);
  assert.deepEqual([g.out_of, g.scored_with, g.regrade, g.total], [null, null, null, 19]);
  assert.deepEqual(await cell(x, x.a), { status: 'graded', to_grade: false, pct: 95, earned: 19, of: 20 });

  // All of them again, then changed back: nothing is left waiting.
  await putOn(x.t, x.item, { regrade: 'redo' }, RUBRIC);
  assert.equal((await cell(x, x.a)).to_grade, true);
  await putOn(x.t, x.item, { regrade: 'keep' }, bigger);
  g = await stored(x.t, x.va);
  assert.deepEqual([g.out_of, g.regrade], [null, null]);
  // Taken off: the score keeps its rubric.
  await save(x.t, x.item, { rubric_use: null, points: 5 });
  assert.equal((await cell(x, x.a)).pct, 95);
  assert.equal((await feedback(x.a, x.aid))[0].detail.rubric.rows.length, 4);
});

test('students score themselves: once handed in, until the score is out, and it never counts', async () => {
  const x = await setup({ self_score: true, show_before: false });
  const mine = async (uid) => (await one(uid, 'select public.my_hand_in_self_score($1) as r', [x.aid])).r;
  const send = (uid, version, points) => s.as(uid, 'select public.send_hand_in_self_score($1, $2::jsonb)', [version, JSON.stringify(points)]);
  let m = await mine(x.a);
  assert.deepEqual([m.version_id, m.open, m.points, m.rubric], [x.va, true, null, RUBRIC]);
  await rejects(send(x.b, x.va, [4, 6, null]), '42501');
  await rejects(send(x.a, x.va, [5, 6, null]), '22023');
  await rejects(send(x.a, x.va, [null, null, null]), '22023');
  await send(x.a, x.va, [2, null, null]);
  await send(x.a, x.va, [4, 3, null]);
  assert.deepEqual((await one(x.t, 'select points from public.hand_in_self_scores')).points, [4, 3, null]);
  assert.equal((await s.as(x.b, 'select * from public.hand_in_self_scores')).length, 0);
  assert.equal((await cell(x, x.a)).pct, null);
  await grade(x.t, x.va, [4, 6, null], 10);
  await rejects(send(x.a, x.va, [4, 6, null]), '23514');
  m = await mine(x.a);
  assert.deepEqual([m.open, m.points], [false, [4, 3, null]]);
  await putOn(x.t, x.item, { self_score: false });
  assert.equal(await mine(x.b), null);
  await rejects(send(x.b, x.vb, [4, 6, null]), '42501');
});

test('an observer sees the rubric once the score is out, for their own student', async () => {
  const x = await setup();
  await grade(x.t, x.va, [4, 3, null], 7, ['', 'Units?', ''], 'Private note');
  const { id: parent } = await one(x.t, 'select gen_random_uuid() as id');
  await s.owner(`insert into auth.users (id, email) values ('${parent}', 'obs-${parent}@example.com')`);
  await s.owner(`insert into public.profiles (id, display_name) values ('${parent}', 'Observer') on conflict (id) do nothing`);
  await s.owner(`insert into public.user_roles (user_id, role) values ('${parent}', 'parent') on conflict do nothing`);
  await s.owner(`insert into public.parent_links (parent_id, student_id) values ('${parent}', '${x.a}')`);
  const look = async (student) => (await one(parent, 'select public.observer_hand_in_rubric($1, $2, $3) as r', [student, x.c.courseId, x.aid])).r;
  const r = await look(x.a);
  assert.deepEqual([r.total, r.points, r.earned, r.comments, r.rubric.name, 'note' in r], [7, 10, [4, 3, null], ['', 'Units?', ''], 'Lab report', false]);
  assert.equal(await look(x.b), null);
  await s.as(x.t, "select public.save_hand_in_results_release($1, 'manual')", [x.item]);
  assert.equal(await look(x.a), null);
});

test('typed answers: the rubric is hidden or shown, scaled to the question, and read with the result', async () => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chemistry', ['P1']);
  const from = await create(t, c.courseId);
  const { id: testId } = await one(t, "select public.create_test($1, null, 'Quiz', 'quiz') as id", [c.courseId]);
  const add = async (prompt, before) => (await one(t, "select public.create_test_spec_question($1, null, 'written', $2, $3::jsonb, null, 5) as id",
    [testId, prompt, JSON.stringify({ min: null, max: null, spell: true, looking: null, rubric: { rubric: RUBRIC, from, before } })])).id;
  const shown = await add('Why?', true);
  const hidden = await add('How?', false);
  assert.equal((await s.as(t, 'select * from public.rubric_uses($1)', [c.courseId])).length, 2);
  await s.as(t, 'select public.save_rubric($1, $2::jsonb)', [from, JSON.stringify({ ...RUBRIC, name: 'New name' })]);
  assert.equal((await one(t, 'select public.update_rubric_uses($1) as n', [from])).n, 2);
  await s.as(t, 'select public.publish_test($1)', [testId]);
  const { id: placed } = await one(t, "select public.assign_test($1, $2, now() - interval '1 hour', now() + interval '1 day', true, '{}', 'on_submit', true) as id", [testId, c.periods[0].id]);
  const kid = await enrollStudent(s, c.periods[0].code, 'kid');
  const { r: started } = await one(kid, 'select public.start_assessment_attempt($1) as r', [placed]);
  const ask = Object.fromEntries(started.paper.map((q) => [q.question_id, q.ask]));
  assert.equal(ask[shown].rubric.name, 'New name');
  assert.equal('rubric' in ask[hidden], false);
  assert.equal((await one(t, 'select public.update_rubric_uses($1) as n', [from])).n, 0, 'given to students: fixed');
  for (const q of [shown, hidden]) await s.as(kid, 'select public.save_assessment_given_answer($1, $2, $3::jsonb, false)', [started.attempt_id, q, JSON.stringify({ text: 'x y', html: '<p>x y</p>' })]);
  await s.as(kid, 'select public.submit_assessment_attempt($1)', [started.attempt_id]);
  const g = async (q, points, comments = [], uid = t) => (await one(uid, 'select public.grade_test_answer_rubric($1, $2, $3::jsonb, $4::jsonb, null) as r', [started.attempt_id, q, JSON.stringify(points), JSON.stringify(comments)])).r;
  assert.deepEqual(await g(shown, [4, null, null]), { to_grade: 2, points_earned: 0, points_possible: 10, points: null });
  assert.equal((await g(shown, [4, 3, null], ['', 'Units?', ''])).points, 3.5);
  assert.equal((await g(hidden, [4, 9, null])).points, 5, 'never above what it\'s worth');
  // The teacher's own points: they count once every row is scored, up to what it's worth.
  const own = async (q, points, own) => (await one(t, 'select public.grade_test_answer_rubric($1, $2, $3::jsonb, \'["","Units?",""]\', null, $4) as r', [started.attempt_id, q, JSON.stringify(points), own])).r.points;
  assert.equal(await own(shown, [4, null, null], 5), null);
  assert.equal(await own(shown, [4, 3, null], 5), 5);
  await rejects(own(shown, [4, 3, null], 5.5), '22023');
  assert.equal(await own(shown, [4, 3, null], null), 3.5);
  await rejects(g(shown, [4, 3, null], [], kid), '42501');
  const res = (await one(kid, 'select public.get_assessment_result($1) as r', [started.attempt_id])).r;
  assert.equal(res.answers, null, 'the answers are not shown yet');
  const item = res.rubrics.find((i) => i.rubric.name === 'New name' && i.points_earned === 3.5);
  assert.deepEqual([item.earned, item.comments[1], item.points], [[4, 3, null], 'Units?', 5]);
});

test('merging two classes brings the rubrics along', async () => {
  const t = await createTeacher(s, admin);
  const into = await createCourse(s, t, 'Chemistry', ['Period 1']);
  const from = await createCourse(s, t, 'Chem', ['Period 2']);
  const here = await create(t, into.courseId);
  const moved = await create(t, from.courseId, { ...RUBRIC, name: 'Poster' });
  await s.as(t, 'select public.merge_courses($1, $2)', [from.courseId, into.courseId]);
  const rows = await s.as(t, 'select id from public.rubrics where course_id = $1', [into.courseId]);
  assert.deepEqual(rows.map((r) => r.id).sort(), [here, moved].sort());
});

test('a kept score that is cleared moves to the rubric as it is now', async () => {
  const x = await setup();
  await grade(x.t, x.va, [4, 3, null], 7, ['', 'Units?', '']);
  await putOn(x.t, x.item, { regrade: 'keep' }, { ...RUBRIC, rows: [row('Method', 10), ...RUBRIC.rows] });
  await grade(x.t, x.va, [4, null, null], null, ['', 'Units?', '']);
  const g = await stored(x.t, x.va);
  assert.deepEqual([g.out_of, g.scored_with, g.total, g.rubric_points], [null, null, null, [null, 4, null, null]]);
  assert.equal(g.rubric_comments[2], 'Units?', 'its comment moves with the row');
  await grade(x.t, x.va, [10, 4, 6, null], 20);
  assert.equal((await cell(x, x.a)).pct, 100);
});

test("the teacher's own score over the rubric's: it counts once every row is scored, and can be taken back", async () => {
  const x = await setup();
  const own = async (v) => (await one(x.t, 'select own_total::float as own from public.hand_in_grades where version_id = $1', [v])).own;
  await grade(x.t, x.va, [2, null, null], 9);
  assert.deepEqual([(await stored(x.t, x.va)).total, await own(x.va)], [null, 9], 'kept, but not counted yet');
  assert.equal((await cell(x, x.a)).to_grade, true);
  assert.equal(await waiting(x), 2);
  await grade(x.t, x.va, [2, 3, null], 9);
  assert.deepEqual([(await stored(x.t, x.va)).total, await own(x.va)], [9, 9]);
  assert.equal((await cell(x, x.a)).pct, 90);
  // The student gets both: the rows, and the score that counts.
  const [f] = await feedback(x.a, x.aid);
  assert.deepEqual([f.total, f.detail.earned, f.detail.sets_score], [9, [2, 3, null], true]);
  await rejects(grade(x.t, x.va, [2, 3, null], 11), '22023');
  // The rubric's own total: nothing overridden.
  await grade(x.t, x.va, [2, 3, null], 5);
  assert.deepEqual([(await stored(x.t, x.va)).total, await own(x.va)], [5, null]);

  // Graded again with a new rubric: the first score stands until every row is done.
  await grade(x.t, x.va, [2, 3, null], 8);
  await putOn(x.t, x.item, { regrade: 'redo' }, { ...RUBRIC, rows: [row('Method', 10), ...RUBRIC.rows] });
  assert.equal((await grade(x.t, x.va, [null, 2, 3, null], 18)).waiting, true);
  const g = await stored(x.t, x.va);
  assert.deepEqual([g.total, g.regrade.own_total], [8, 18]);
  await grade(x.t, x.va, [5, 2, 3, null], 18);
  assert.deepEqual([(await stored(x.t, x.va)).total, await own(x.va)], [18, 18]);
});

test('changing the rubric lets go of a final score that was waiting for its rows', async () => {
  const x = await setup();
  await grade(x.t, x.va, [2, null, null], 9);
  await putOn(x.t, x.item, {}, { ...RUBRIC, rows: [row('Method', 10), ...RUBRIC.rows] });
  assert.equal((await one(x.t, 'select own_total from public.hand_in_grades where version_id = $1', [x.va])).own_total, null);
  assert.equal((await grade(x.t, x.va, [null, 2, null, null], null)).waiting ?? false, false);
});

test('a total typed over unfinished rows before every row was needed still counts', async () => {
  const x = await setup();
  await grade(x.t, x.va, [2, 3, null], 5);
  await s.owner("update public.hand_in_grades set rubric_points = '[2, null, null]', total = 8 where version_id = $1", [x.va]);
  await grade(x.t, x.va, [2, null, null], 8, [], 'A note');
  assert.equal((await stored(x.t, x.va)).total, 8);
});
