// Work for only some students (docs/some-students-design.md §2 and §3;
// migration 20270802120000): who gets it, taking it away and giving it back,
// different dates for some, and what a student who wasn't given it can see and do.
// Everything runs as the real roles.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { Session } from './lib/db.mjs';
import { createAdmin, createAssignment, createCourse, createObjective, createPublishedReview, createTeacher, enrollStudent, newId, practice, startAttempt } from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('who-gets-it');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const rejects = (promise, code, message) =>
  assert.rejects(promise, (e) => e.code === code && (!message || message.test(e.message)), `expected ${code} ${message ?? ''}`);
const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const at = (ms) => new Date(Date.now() + ms).toISOString();
const hour = 3600_000;
const day = 24 * hour;

async function addPage(uid, aid) {
  const path = `${uid}/${aid}/draft/${crypto.randomUUID()}.jpg`;
  await s.as(uid, "insert into storage.objects (bucket_id, name) values ('hand-ins', $1)", [path]);
  return s.as(uid, 'select public.add_hand_in_page($1, $2::jsonb)', [aid, JSON.stringify({
    path, kind: 'image', source: 'file', width: 1500, height: 2000, sharpness: 210, brightness: 160, bytes: 300000,
  })]);
}
const handIn = async (uid, aid) => {
  await addPage(uid, aid);
  return (await one(uid, 'select public.hand_in_work($1) as r', [aid])).r.version_id;
};

// Three students in period 1 and one in period 2; a practice, lab, quiz, video and
// hand-in, all graded, all open in period 1 and due tomorrow.
async function setup() {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1', 'P2']);
  const [p1, p2] = c.periods;
  const [a, b, d] = [await enrollStudent(s, p1.code, 'ana'), await enrollStudent(s, p1.code, 'ben'), await enrollStudent(s, p1.code, 'dee')];
  const e = await enrollStudent(s, p2.code, 'eva');
  const skill = await createObjective(s, t, 12, 'Moles', c.courseId);
  const review = await createPublishedReview(s, t, [skill.objectiveId], 'Moles practice', c.courseId);
  const practiceId = await createAssignment(s, t, { reviewId: review, classId: p1.id });
  const labAct = (await one(t, "select public.add_lab_activity($1, null, 'titration') as id", [c.courseId])).id;
  const labId = (await one(t, 'select public.create_lab_assignment($1, $2, $3, $4, true) as id', [labAct, p1.id, at(-hour), at(day)])).id;
  const quiz = (await one(t, "select public.create_test($1, null, 'Moles quiz', 'quiz') as id", [c.courseId])).id;
  const qs = [];
  for (const n of [1, 2, 3]) qs.push((await one(t, 'select public.create_test_question($1, null, $2, $3, 1, null, 4) as id', [quiz, `Q${n}`, ['Right', 'W1', 'W2', 'W3']])).id);
  await s.as(t, 'select public.publish_test($1)', [quiz]);
  const quizId = await assignQuiz(t, quiz, p1.id);
  const video = (await one(t, "select public.new_video($1, null, null, 'youtube', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'dQw4w9WgXcQ', 'Moles video', null, 213, null, null) as id", [c.courseId])).id;
  const videoId = (await one(t, 'select public.assign_video($1, $2, $3, $4) as id', [video, p1.id, at(-hour), at(day)])).id;
  const work = (await one(t, "select public.new_hand_in($1, null, null, 'Write-up') as id", [c.courseId])).id;
  const handInId = (await one(t, 'select public.assign_hand_in($1, $2, $3, $4) as id', [work, p1.id, at(-hour), at(day)])).id;
  return { t, c, p1, p2, a, b, d, e, review, practiceId, labAct, labId, quiz, qs, quizId, video, videoId, work, handInId };
}
const assignQuiz = async (t, quiz, classId, opens = at(-hour), closes = at(day)) =>
  (await one(t, "select public.assign_test($1, $2, $3, $4, true, '{}', 'on_submit', false) as id", [quiz, classId, opens, closes])).id;
const kinds = (x) => [
  ['practice', x.practiceId, 'gradebook_cells', 'assignment_id', 'my_assignments', 'assignments'],
  ['lab', x.labId, 'lab_gradebook_cells', 'lab_assignment_id', 'my_lab_assignments', 'lab_assignments'],
  ['test', x.quizId, 'test_gradebook_cells', 'assessment_assignment_id', 'my_tests', 'assessment_assignments'],
  ['video', x.videoId, 'video_gradebook_cells', 'video_assignment_id', 'my_video_assignments', 'video_assignments'],
  ['handin', x.handInId, 'hand_in_gradebook_cells', 'hand_in_assignment_id', 'my_hand_ins', 'hand_in_assignments'],
];
const who = async (t, kind, id, mode, students = [], { group = null, take = false } = {}) =>
  (await one(t, 'select public.set_who_gets_it($1, $2, $3, $4, $5, $6) as r', [kind, id, mode, students, group, take])).r;
const change = async (t, kind, id, students, give, take = false) =>
  (await one(t, 'select public.change_who_gets_it($1, $2, $3, $4, $5) as r', [kind, id, students, give, take])).r;
const count = async (uid, sql, params) => Number((await one(uid, `select count(*) as n from ${sql}`, params)).n);
const sees = async (uid, k) => (await count(uid, `public.${k[4]} where ${k[3]} = $1`, [k[1]])) === 1;
const inGrades = async (t, k) => (await s.as(t, `select student_id from public.${k[2]} where ${k[3]} = $1 order by student_id`, [k[1]])).map((r) => r.student_id);
const sorted = (...ids) => [...ids].sort();
const start = {
  practice: (uid, id) => startAttempt(s, uid, id),
  lab: (uid, id) => s.as(uid, "select public.start_lab_attempt('titration', '1.0.0', 'guided'::public.lab_mode, true, $1)", [id]),
  test: (uid, id) => s.as(uid, 'select public.start_assessment_attempt($1)', [id]),
  video: (uid, id) => s.as(uid, "select public.save_video_progress($1, 5, '[[0,5]]'::jsonb)", [id]),
  handin: (uid, id) => addPage(uid, id),
};

// ---------------------------------------------------------------------------

test('everyone gets work unless the teacher says otherwise: nothing about it is stored', async () => {
  const x = await setup();
  assert.equal(await count(x.t, 'public.work_recipients', []), 0);
  assert.equal(await count(x.t, 'public.work_not_given', []), 0);
  for (const k of kinds(x)) {
    assert.ok(await sees(x.a, k), k[0]);
    assert.deepEqual(await inGrades(x.t, k), sorted(x.a, x.b, x.d), k[0]);
  }
});

test('every kind, only some: the others don\'t see it, can\'t read or start it, and aren\'t in Grades', async () => {
  const x = await setup();
  for (const k of kinds(x)) {
    const [kind, id, , , , table] = k;
    assert.deepEqual(await who(x.t, kind, id, 'only', [x.a]), { saved: true }, kind);
    assert.ok(await sees(x.a, k), `${kind}: the one chosen sees it`);
    assert.ok(!(await sees(x.b, k)), `${kind}: the others don't`);
    assert.equal(await count(x.b, `public.${table} where id = $1`, [id]), 0, `${kind}: not even the row`);
    assert.equal(await count(x.a, `public.${table} where id = $1`, [id]), 1, kind);
    assert.deepEqual(await inGrades(x.t, k), [x.a], kind);
    await assert.rejects(start[kind](x.b, id), undefined, `${kind}: can't start`);
    await start[kind](x.a, id);
  }
  // The item itself, for the kinds a student reads directly.
  assert.equal(await count(x.b, 'public.assessments where id = $1', [x.quiz]), 0);
  assert.equal(await count(x.b, 'public.videos where id = $1', [x.video]), 0);
  assert.equal(await count(x.b, 'public.hand_ins where id = $1', [x.work]), 0);
  assert.equal(await count(x.b, 'public.reviews where id = $1', [x.review]), 0);
  // Nor the calendar, nor the class grade.
  const owner = await s.owner("select jsonb_array_length(private.student_due_events($1, now() - interval '1 day', now() + interval '3 days')) as b, jsonb_array_length(private.student_due_events($2, now() - interval '1 day', now() + interval '3 days')) as a", [x.b, x.a]);
  assert.equal(owner[0].b, 0);
  assert.ok(owner[0].a >= 4);
  const items = (await one(x.b, 'select public.my_class_grade($1) as r', [x.c.courseId])).r.items;
  assert.deepEqual(items, []);
  assert.equal((await one(x.t, 'select public.student_class_grade($1, $2) as r', [x.c.courseId, x.b])).r.items.length, 0);
});

test('a student isn\'t told that there\'s work they weren\'t given', async () => {
  const x = await setup();
  await who(x.t, 'test', x.quizId, 'except', [x.b]);
  for (const table of ['work_not_given', 'work_recipients']) assert.equal(await count(x.b, `public.${table}`, []), 0, table);
  await assert.rejects(s.as(x.b, 'select * from public.work_who_next'), (e) => e.code === '42501');
  await rejects(s.as(x.b, "insert into public.work_not_given (assignment_id, student_id, class_id) values ($1, $2, $3)", [x.quizId, x.a, x.p1.id]), '42501');
  await rejects(s.as(x.b, 'delete from public.work_not_given'), '42501');
  await rejects(s.as(x.b, 'select public.assessment_needs_code($1)', [x.quizId]), '42501');
  // The same answer as a test that doesn't exist.
  const wrong = await s.as(x.b, 'select public.start_assessment_attempt($1)', [newId()]).catch((e) => [e.code, e.message]);
  assert.deepEqual(await s.as(x.b, 'select public.start_assessment_attempt($1)', [x.quizId]).catch((e) => [e.code, e.message]), wrong);
});

test('only the teacher of the class says who gets it', async () => {
  const x = await setup();
  const other = await createTeacher(s, admin);
  for (const uid of [other, x.a]) {
    await rejects(who(uid, 'test', x.quizId, 'only', [x.a]), '42501');
    await rejects(change(uid, 'test', x.quizId, [x.a], false), '42501');
    await rejects(s.as(uid, "select public.choose_who_next($1, $2, 'only', $3)", [x.quiz, x.p1.id, [x.a]]), '42501');
    await rejects(s.as(uid, "select public.set_dates_for_students('test', $1, $2, $3, $4, null)", [x.quizId, [x.a], at(day), at(2 * day)]), '42501');
    await rejects(s.as(uid, "select public.clear_dates_for_students('test', $1, $2)", [x.quizId, [x.a]]), '42501');
  }
  assert.equal(await count(other, 'public.work_not_given', []), 0);
  // Someone who isn't in the period, nobody at all, everyone left out.
  await rejects(who(x.t, 'test', x.quizId, 'only', [x.e]), '22023', /isn't in this period any more/);
  await rejects(who(x.t, 'test', x.quizId, 'only', []), '22023', /at least one student/);
  await rejects(who(x.t, 'test', x.quizId, 'except', [x.a, x.b, x.d]), '22023', /at least one student/);
  await rejects(who(x.t, 'practice', x.quizId, 'only', [x.a]), '42501');
});

test('who joins later: with everyone and everyone except, yes; with only some, no', async () => {
  const x = await setup();
  await who(x.t, 'test', x.quizId, 'except', [x.b]);
  await who(x.t, 'handin', x.handInId, 'only', [x.a]);
  const f = await enrollStudent(s, x.p1.code, 'fay');
  const [, lab, quiz, , hand] = kinds(x);
  assert.ok(await sees(f, lab));
  assert.ok(await sees(f, quiz));
  assert.ok(!(await sees(f, hand)));
  assert.deepEqual(await inGrades(x.t, hand), [x.a]);
  // Removed and restored: as it was.
  await s.as(x.t, 'select public.remove_student($1, $2)', [x.p1.id, x.a]);
  await s.as(x.t, 'select public.restore_student($1, $2)', [x.p1.id, x.a]);
  assert.ok(await sees(x.a, hand));
});

test('moved to another period: they keep what they were given, and what they weren\'t', async () => {
  const x = await setup();
  const quiz2 = await assignQuiz(x.t, x.quiz, x.p2.id);
  const hand2 = (await one(x.t, 'select public.assign_hand_in($1, $2, $3, $4) as id', [x.work, x.p2.id, at(-hour), at(day)])).id;
  await who(x.t, 'test', quiz2, 'only', [x.e]);
  await who(x.t, 'handin', x.handInId, 'except', [x.b]);
  for (const st of [x.a, x.b]) await s.as(x.t, 'select public.move_student_period($1, $2, $3)', [st, x.p1.id, x.p2.id]);
  const my = async (uid) => [await count(uid, 'public.my_tests where assessment_assignment_id = $1', [quiz2]), await count(uid, 'public.my_hand_ins where hand_in_assignment_id = $1', [hand2])];
  assert.deepEqual(await my(x.a), [1, 1], 'given both in the old period');
  assert.deepEqual(await my(x.b), [1, 0], 'not given the hand-in there');
  // New to the class: "only" isn't theirs, everyone's is.
  assert.deepEqual(await my(await enrollStudent(s, x.p2.code, 'gil')), [0, 1]);
});

test('taking it away after a start: asked first, then hidden and not counted, and all there when it\'s given back', async () => {
  const x = await setup();
  const k = kinds(x)[2];
  const { r } = await one(x.a, 'select public.start_assessment_attempt($1) as r', [x.quizId]);
  const [{ id: choice }] = await s.owner('select correct_choice_id as id from public.question_answer_keys where question_id = $1', [x.qs[0]]);
  await s.as(x.a, 'select public.save_assessment_answer($1, $2, $3, false)', [r.attempt_id, x.qs[0], choice]);
  const asked = await change(x.t, 'test', x.quizId, [x.a, x.b], false);
  assert.equal(asked.saved, false);
  assert.equal(asked.started.length, 1);
  assert.deepEqual([asked.started[0].student_id, asked.started[0].answered, asked.started[0].total, asked.started[0].done], [x.a, 1, 3, false]);
  assert.ok(await sees(x.b, k), 'nothing changed yet');

  assert.deepEqual(await change(x.t, 'test', x.quizId, [x.a, x.b], false, true), { saved: true });
  assert.ok(!(await sees(x.a, k)));
  assert.deepEqual(await inGrades(x.t, k), [x.d]);
  await rejects(s.as(x.a, 'select public.start_assessment_attempt($1)', [x.quizId]), '42501');
  assert.equal(await count(x.a, 'public.assessment_answers', []), 0, 'not the answers either');
  const [held] = await s.owner('select status, paused_at is not null as paused from public.assessment_attempts where id = $1', [r.attempt_id]);
  assert.deepEqual(held, { status: 'in_progress', paused: true });
  // The live view has only who's taking it.
  const live = await one(x.t, 'select public.get_assessment_live($1) as r', [x.quiz]);
  assert.deepEqual(live.r.students.map((q) => q.student_id), [x.d]);

  assert.deepEqual(await change(x.t, 'test', x.quizId, [x.a, x.b], true), { saved: true });
  assert.equal(await count(x.t, 'public.work_recipients', []), 0, 'everyone again');
  const back = (await one(x.a, 'select public.start_assessment_attempt($1) as r', [x.quizId])).r;
  assert.deepEqual([back.attempt_id, back.status, back.paused_at], [r.attempt_id, 'in_progress', null]);
  assert.equal(await count(x.a, 'public.assessment_answers where choice_id is not null', []), 1);
});

test('a score that was taken away stops counting, and counts again when it\'s given back', async () => {
  const x = await setup();
  const v = await handIn(x.a, x.handInId);
  await s.as(x.t, "select public.save_hand_in_grade($1, '[]'::jsonb, 7, '')", [v]);
  const grade = async () => (await one(x.t, 'select public.student_class_grade($1, $2) as r', [x.c.courseId, x.a])).r.items.find((i) => i.item_id === x.handInId)?.grade_pct;
  assert.equal(Number(await grade()), 70);
  assert.deepEqual((await change(x.t, 'handin', x.handInId, [x.a], false)).started[0].done, true);
  await change(x.t, 'handin', x.handInId, [x.a], false, true);
  assert.equal(await grade(), undefined);
  assert.equal(Number((await s.owner('select total from public.hand_in_grades where version_id = $1', [v]))[0].total), 7, 'kept');
  assert.equal(await count(x.t, 'public.work_to_grade()', []), 0);
  await change(x.t, 'handin', x.handInId, [x.a], true);
  assert.equal(Number(await grade()), 70);
});

test('work past its due time never shows as missing for a student who wasn\'t given it', async () => {
  const x = await setup();
  await who(x.t, 'handin', x.handInId, 'except', [x.b]);
  await s.owner('alter table public.class_enrollment_events disable trigger class_enrollment_events_append_only');
  await s.owner("update public.class_enrollment_events set occurred_at = now() - interval '7 days' where class_id = $1", [x.p1.id]);
  await s.owner('alter table public.class_enrollment_events enable trigger class_enrollment_events_append_only');
  await s.owner("update public.hand_in_assignments set opens_at = now() - interval '2 days', due_at = now() - interval '1 day' where id = $1", [x.handInId]);
  const missing = (await s.as(x.t, 'select student_id from public.student_missing_work where hand_in_assignment_id = $1 order by 1', [x.handInId])).map((r) => r.student_id);
  assert.deepEqual(missing, sorted(x.a, x.d));
});

test('chosen while assigning: the period\'s work starts with only those students', async () => {
  const x = await setup();
  await s.as(x.t, "select public.choose_who_next($1, $2, 'only', $3)", [x.quiz, x.p2.id, [x.e]]);
  const f = await enrollStudent(s, x.p2.code, 'fay');
  const id = await assignQuiz(x.t, x.quiz, x.p2.id);
  const k = ['test', id, 'test_gradebook_cells', 'assessment_assignment_id', 'my_tests'];
  assert.ok(await sees(x.e, k));
  assert.ok(!(await sees(f, k)));
  assert.equal((await s.owner('select count(*)::int as n from public.work_who_next where class_id = $1', [x.p2.id]))[0].n, 0, 'used up');
  // Unassigned, then assigned again: everyone's.
  await s.as(x.t, "select public.unassign_period('test', $1)", [id]);
  assert.equal(await count(x.t, 'public.work_recipients', []), 0);
  assert.equal(await count(x.t, 'public.work_not_given', []), 0);
  k[1] = await assignQuiz(x.t, x.quiz, x.p2.id);
  assert.ok(await sees(f, k));
});

test('keeping up with a group: whoever is added gets it, until it\'s due', async () => {
  const x = await setup();
  const set = (await one(x.t, "select public.save_group_set($1, null, 'Reteach: moles', 'list', false, null, null) as id", [x.c.courseId])).id;
  await s.as(x.t, 'select public.set_on_list($1, $2, $3, true)', [set, x.p1.id, [x.a]]);
  const [{ id: group }] = await s.as(x.t, 'select id from public.student_groups where set_id = $1', [set]);
  await who(x.t, 'practice', x.practiceId, 'only', [x.a], { group });
  await who(x.t, 'handin', x.handInId, 'only', [x.a], { group });
  await who(x.t, 'lab', x.labId, 'only', [x.a]);
  await s.owner("update public.hand_in_assignments set opens_at = now() - interval '2 days', due_at = now() - interval '1 hour' where id = $1", [x.handInId]);
  await s.as(x.t, 'select public.set_on_list($1, $2, $3, true)', [set, x.p1.id, [x.b]]);
  const [prac, lab, , , hand] = kinds(x);
  assert.deepEqual([await sees(x.b, prac), await sees(x.b, lab), await sees(x.b, hand)], [true, false, false]);
  // Off the list again: what they were given stays.
  await s.as(x.t, 'select public.set_on_list($1, $2, $3, false)', [set, x.p1.id, [x.b]]);
  assert.ok(await sees(x.b, prac));
  await rejects(who(x.t, 'practice', x.practiceId, 'except', [x.a], { group }), '22023', /group is gone/);
});

test('different dates for some: a test opens again for them only', async () => {
  const x = await setup();
  await s.owner("update public.assessment_assignments set opens_at = now() - interval '3 days', due_at = now() - interval '2 days', closes_at = now() - interval '2 days' where id = $1", [x.quizId]);
  const set = (o, d, l = null, st = [x.a, x.b]) => s.as(x.t, "select public.set_dates_for_students('test', $1, $2, $3, $4, $5)", [x.quizId, st, o, d, l]);
  await rejects(set(at(day), at(hour)), '22023', /due after it opens/);
  await rejects(set(at(-2 * day), at(-day)), '22023', /has passed/);
  await rejects(set(at(-hour), at(2 * hour), at(hour)), '22023', /lock before/);
  await set(at(-hour), at(hour), at(2 * hour));
  await start.test(x.a, x.quizId);
  await rejects(start.test(x.d, x.quizId), '22023');
  const [mine] = await s.owner('select private.test_student_due_at($1, $2) as due', [x.quizId, x.a]);
  assert.ok(new Date(mine.due).getTime() < Date.now() + 1.1 * hour);
  await rejects(s.as(x.t, "select public.clear_dates_for_students('test', $1, $2)", [x.quizId, [x.a]]), '55000', /right now/);
  await s.as(x.t, "select public.clear_dates_for_students('test', $1, $2)", [x.quizId, [x.b]]);
  await rejects(start.test(x.b, x.quizId), '22023');
  // Someone it was taken away from has no dates of their own.
  await who(x.t, 'test', x.quizId, 'except', [x.d]);
  await rejects(set(at(hour), at(2 * hour), null, [x.d]), '22023', /give it to them first/);
});

test('different dates for the other kinds: opens later for them, due later, back again', async () => {
  const x = await setup();
  for (const k of kinds(x).filter((q) => q[0] !== 'test')) {
    const [kind, id] = k;
    await s.as(x.t, 'select public.set_dates_for_students($1, $2, $3, $4, $5, null)', [kind, id, [x.a], at(2 * day), at(4 * day)]);
    assert.ok(!(await sees(x.a, k)), `${kind}: not open for them`);
    assert.ok(await sees(x.b, k), kind);
    await assert.rejects(start[kind](x.a, id), undefined, kind);
    const [cell] = await s.as(x.t, `select effective_due_at from public.${k[2]} where ${k[3]} = $1 and student_id = $2`, [id, x.a]);
    assert.ok(new Date(cell.effective_due_at).getTime() > Date.now() + 3 * day, `${kind}: due later`);
    const kept = (await one(x.t, 'select public.clear_dates_for_students($1, $2, $3) as n', [kind, id, [x.a]])).n;
    assert.equal(kept, kind === 'practice' ? 1 : 0);
    assert.ok(await sees(x.a, k), `${kind}: open again`);
  }
  await rejects(s.as(x.t, "select public.set_dates_for_students('lab', $1, $2, null, null, $3)", [x.labId, [x.a], at(5 * day)]), '22023', /grade lock/);
  // Later work shows as coming up, on the student's own day.
  await s.as(x.t, "select public.set_dates_for_students('lab', $1, $2, $3, $4, null)", [x.labId, [x.a], at(2 * day), at(4 * day)]);
  assert.equal(await count(x.a, "public.my_upcoming_work() where kind = 'lab'", []), 1);
  assert.equal(await count(x.b, "public.my_upcoming_work() where kind = 'lab'", []), 0);
});

test('a practice\'s grade can lock later for some', async () => {
  const x = await setup();
  await s.as(x.t, "select public.set_dates_for_students('practice', $1, $2, null, $3, $4)", [x.practiceId, [x.a], at(3 * day), at(4 * day)]);
  const lock = async (st) => (await s.owner('select private.practice_lock_at($1, $2) as l', [x.practiceId, st]))[0].l;
  assert.ok(new Date(await lock(x.a)).getTime() > Date.now() + 3.5 * day);
  assert.equal(await lock(x.b), null);
  await practice(s, x.a, x.practiceId, 2);
});

test('the Test student always gets it, and is never someone to choose', async () => {
  const x = await setup();
  const me = (await one(x.t, 'select public.open_test_student($1) as r', [x.p1.id])).r.student_id;
  await who(x.t, 'test', x.quizId, 'only', [x.a]);
  assert.ok(await sees(me, kinds(x)[2]));
  await rejects(who(x.t, 'test', x.quizId, 'only', [me]), '22023');
  assert.equal(await count(x.t, 'public.work_not_given where student_id = $1', [me]), 0);
});

test('an observer\'s page leaves out what the student wasn\'t given', async () => {
  const x = await setup();
  const [before] = await s.owner('select count(*)::int as n from private.student_work($1, $2)', [x.a, [x.p1.id]]);
  await who(x.t, 'test', x.quizId, 'except', [x.a]);
  await who(x.t, 'lab', x.labId, 'only', [x.b]);
  const [later] = await s.owner('select count(*)::int as n from private.student_work($1, $2)', [x.a, [x.p1.id]]);
  assert.deepEqual([before.n, later.n], [5, 3]);
});
