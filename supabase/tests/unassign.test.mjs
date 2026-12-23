// Taking an assignment back (docs/safer-assign-design.md; migration
// 20270401150000): every kind of work, until a student starts. Run as the
// real roles.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createObjective, createPublishedReview, createTeacher, enrollStudent, startAttempt } from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('unassign');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const day = 86_400_000;
const at = (days) => new Date(Date.now() + days * day).toISOString();
const rejects = (promise, code, words) =>
  assert.rejects(promise, (e) => e.code === code && (!words || e.message.includes(words)), `expected ${code} ${words ?? ''}`);

const TABLES = { practice: 'assignments', test: 'assessment_assignments', lab: 'lab_assignments', video: 'video_assignments', handin: 'hand_in_assignments' };
const unassign = (uid, kind, id) => s.as(uid, 'select public.unassign_period($1, $2)', [kind, id]);
const left = async (kind, id) => (await s.owner(`select count(*)::int as n from public.${TABLES[kind]} where id = $1`, [id]))[0].n;

// One class with one period, one student, and every kind of work assigned to it, open since yesterday.
async function setup() {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chemistry', ['Period 1']);
  const [p1] = c.periods;
  const skill = await createObjective(s, t, 10, 'Moles', c.courseId);
  const review = await createPublishedReview(s, t, [skill.objectiveId], 'Moles practice', c.courseId);
  const quiz = (await one(t, 'select public.new_assessment($1, null) as id', [c.courseId])).id;
  await s.as(t, 'select public.set_test_items($1, $2::jsonb)', [quiz, JSON.stringify([{ kind: 'question', question_id: skill.questionIds[0], points: 1 }])]);
  const lab = (await one(t, "select public.add_lab_activity($1, null, 'titration') as id", [c.courseId])).id;
  const video = (await one(t, "select public.new_video($1, null, null, 'file', 'https://videos.example.org/clip.mp4', null, 'Clip', null, 300, null, null) as id", [c.courseId])).id;
  const item = async (column, id) => (await s.owner(`select id from public.activities where ${column} = $1`, [id]))[0].id;
  const handIn = (await one(t, "select public.new_hand_in($1, null, null, 'Write-up') as id", [c.courseId])).id;
  const assign = {
    practice: () => one(t, "select public.create_assignment($1, $2, 'graded', $3, $4, 10) as id", [review, p1.id, at(-1), at(5)]),
    test: () => one(t, "select public.assign_assessment($1, $2, $3, $4, null, 'closed', null, null, null) as id", [quiz, p1.id, at(-1), at(5)]),
    lab: () => one(t, 'select public.create_lab_assignment($1, $2, $3, $4, true, false) as id', [lab, p1.id, at(-1), at(5)]),
    video: () => one(t, 'select public.assign_video($1, $2, $3, $4) as id', [video, p1.id, at(-1), at(5)]),
    handin: () => one(t, 'select public.assign_hand_in($1, $2, $3, $4, null) as id', [handIn, p1.id, at(-1), at(5)]),
  };
  const student = await enrollStudent(s, p1.code, 'ana');
  const items = {
    practice: await item('review_id', review), test: await item('assessment_id', quiz), lab,
    video: await item('video_id', video), handin: await item('hand_in_id', handIn),
  };
  return { t, c, p1, student, assign, items };
}

test('every kind of work can be taken back before anyone starts, then assigned again', async () => {
  const x = await setup();
  for (const kind of Object.keys(TABLES)) {
    const { id } = await x.assign[kind]();
    assert.equal(await left(kind, id), 1, kind);
    await unassign(x.t, kind, id);
    assert.equal(await left(kind, id), 0, kind);
    const again = await x.assign[kind]();
    assert.notEqual(again.id, id, kind);
  }
});

test('once a student has started, it stays', async () => {
  const x = await setup();
  const practice = (await x.assign.practice()).id;
  await startAttempt(s, x.student, practice);
  await rejects(unassign(x.t, 'practice', practice), '23503', 'a student has started');
  const quiz = (await x.assign.test()).id;
  await s.as(x.student, 'select public.start_assessment_attempt($1, null)', [quiz]);
  await rejects(unassign(x.t, 'test', quiz), '23503', 'a student has started');
  assert.equal(await left('practice', practice), 1);
  assert.equal(await left('test', quiz), 1);
});

test("a student's own due time is never lost: the period stays", async () => {
  const x = await setup();
  const { id } = await x.assign.handin();
  await s.as(x.t, 'select public.set_hand_in_student_due($1, $2, $3)', [id, x.student, at(8)]);
  await rejects(unassign(x.t, 'handin', id), '23503', 'changes that would be lost');
  assert.equal(await left('handin', id), 1);
});

test('a grade typed for a student who never started keeps the period, for every kind of work', async () => {
  const x = await setup();
  const type = (kind, change) =>
    s.as(x.t, 'select public.set_grade_entries($1::jsonb)', [JSON.stringify([{ activity_id: x.items[kind], student_id: x.student, ...change }])]);
  for (const kind of Object.keys(TABLES)) {
    const { id } = await x.assign[kind]();
    await type(kind, { set: 90 });
    await rejects(unassign(x.t, kind, id), '23503', 'a student there has a grade');
    assert.equal(await left(kind, id), 1, kind);
    // Taken away again: nothing is in the way.
    await type(kind, { set: null });
    await unassign(x.t, kind, id);
    assert.equal(await left(kind, id), 0, kind);
  }
});

test('an excuse, a picked status, a filled-in score and a waived late deduction keep it too', async () => {
  const x = await setup();
  const { id } = await x.assign.test();
  const type = (change) =>
    s.as(x.t, 'select public.set_grade_entries($1::jsonb)', [JSON.stringify([{ activity_id: x.items.test, student_id: x.student, ...change }])]);
  for (const [on, off] of [[{ excused: true }, { excused: false }], [{ mark: 'missing' }, { mark: null }], [{ fill: 0 }, { fill: null }]]) {
    await type(on);
    await rejects(unassign(x.t, 'test', id), '23503', 'a student there has a grade');
    await type(off);
  }
  await s.owner('insert into public.late_waivers (teacher_id, student_id, assessment_assignment_id, waived) values ($1, $2, $3, true)', [x.t, x.student, id]);
  await rejects(unassign(x.t, 'test', id), '23503', 'changes that would be lost');
  assert.equal(await left('test', id), 1);
});

test('the Test student alone: reset it first', async () => {
  const x = await setup();
  const { id } = await x.assign.practice();
  const opened = (await one(x.t, 'select public.open_test_student($1) as r', [x.p1.id])).r;
  const me = opened.student_id ?? opened.id ?? opened;
  await startAttempt(s, me, id);
  await rejects(unassign(x.t, 'practice', id), '23503', 'the test student has started');
});

test("not another teacher's, not a student's, not signed out; a made-up kind is refused", async () => {
  const x = await setup();
  const { id } = await x.assign.lab();
  const other = await createTeacher(s, admin);
  await rejects(unassign(other, 'lab', id), '42501');
  await rejects(unassign(x.student, 'lab', id), '42501');
  await rejects(unassign(null, 'lab', id), '42501');
  // The right id under the wrong kind is nobody's.
  await rejects(unassign(x.t, 'video', id), '42501');
  await rejects(unassign(x.t, 'poll', id), '22023');
  assert.equal(await left('lab', id), 1);
});
