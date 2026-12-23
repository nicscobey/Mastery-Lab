// Excused work (docs/letter-grades-semesters-design.md, step 1; migration
// 20270221120000): the teacher's switch, what counts, and what an excused
// student can and can't do. Everything runs as the real roles.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { Session } from './lib/db.mjs';
import {
  createAdmin, createAssignment, createCourse, createObjective, createPublishedReview, createTeacher, createUser, enrollStudent, newId, practice, assignLabTo,
} from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('excused-work');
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
const excuse = async (t, activityId, student, excused = true, handIn = false) =>
  (await one(t, 'select public.set_work_excused($1, $2, $3, $4) as r', [activityId, student, excused, handIn])).r;
const mine = async (uid, courseId) => (await one(uid, 'select public.my_class_grade($1) as r', [courseId])).r;
const theirs = async (t, courseId, student) => (await one(t, 'select public.student_class_grade($1, $2) as r', [courseId, student])).r;
const item = (r, id) => r.items.find((i) => i.item_id === id);
const act = async (col, id) => (await s.owner(`select id from public.activities where ${col} = $1`, [id]))[0].id;
const cell = async (uid, view, idColumn, id, student) =>
  one(uid, `select status, grade_pct::float as grade, excused from public.${view} where ${idColumn} = $1 and student_id = $2`, [id, student]);
const CHOICES = ['Right', 'W1', 'W2', 'W3'];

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

// A class with two students: a graded practice, lab, quiz (scores shared on
// handing in) and hand-in, all open and due tomorrow.
async function setup() {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1', 'P2']);
  const [p1, p2] = c.periods;
  const a = await enrollStudent(s, p1.code, 'ana');
  const b = await enrollStudent(s, p1.code, 'ben');
  const skill = await createObjective(s, t, 12, 'Moles', c.courseId);
  const review = await createPublishedReview(s, t, [skill.objectiveId], 'Moles practice', c.courseId);
  const practiceId = await createAssignment(s, t, { reviewId: review, classId: p1.id });
  const labAct = (await one(t, "select public.add_lab_activity($1, null, 'titration') as id", [c.courseId])).id;
  const labId = (await one(t, 'select public.create_lab_assignment($1, $2, $3, $4, true) as id', [labAct, p1.id, at(-hour), at(24 * hour)])).id;
  const quiz = (await one(t, "select public.create_test($1, null, 'Moles quiz', 'quiz') as id", [c.courseId])).id;
  const q = (await one(t, 'select public.create_test_question($1, null, $2, $3, 1, null, 4) as id', [quiz, 'Q', CHOICES])).id;
  await s.as(t, 'select public.publish_test($1)', [quiz]);
  const quizId = (await one(t, "select public.assign_test($1, $2, $3, $4, true, '{}', 'on_submit', false) as id", [quiz, p1.id, at(-hour), at(24 * hour)])).id;
  const work = (await one(t, "select public.new_hand_in($1, null, null, 'Write-up') as id", [c.courseId])).id;
  const handInId = (await one(t, 'select public.assign_hand_in($1, $2, $3, $4) as id', [work, p1.id, at(-hour), at(24 * hour)])).id;
  return {
    t, c, p1, p2, a, b, review, practiceId, labAct, labId, quiz, q, quizId, work, handInId,
    acts: { practice: await act('review_id', review), lab: labAct, quiz: await act('assessment_id', quiz), handIn: await act('hand_in_id', work) },
  };
}
const startQuiz = async (x, student) => (await one(student, 'select public.start_assessment_attempt($1) as r', [x.quizId])).r.attempt_id;
async function sitQuiz(x, student, right = true) {
  const id = await startQuiz(x, student);
  const [{ id: choice }] = await s.owner(
    `select ch.id from public.question_choices ch join public.question_answer_keys k on k.question_id = ch.question_id
      where ch.question_id = $1 and (ch.id = k.correct_choice_id) = $2 order by ch.position limit 1`, [x.q, right]);
  await s.as(student, 'select public.save_assessment_answer($1, $2, $3, false)', [id, x.q, choice]);
  await s.as(student, 'select public.submit_assessment_attempt($1)', [id]);
}
const startLab = (x, student) =>
  one(student, "select public.start_lab_attempt('titration', '1.0.0', 'guided'::public.lab_mode, true, $1) as r", [x.labId]);

// ---------------------------------------------------------------------------

test('every kind of graded work can be excused: no grade in the gradebook, "excused" in the student\'s, others unchanged', async () => {
  const x = await setup();
  const kinds = [
    ['practice', x.practiceId, 'gradebook_cells', 'assignment_id'],
    ['lab', x.labId, 'lab_gradebook_cells', 'lab_assignment_id'],
    ['quiz', x.quizId, 'test_gradebook_cells', 'assessment_assignment_id'],
    ['handIn', x.handInId, 'hand_in_gradebook_cells', 'hand_in_assignment_id'],
  ];
  for (const [kind, id, view, col] of kinds) {
    const before = await cell(x.t, view, col, id, x.a);
    assert.equal(before.excused, false, kind);
    assert.deepEqual(await excuse(x.t, x.acts[kind], x.a), { excused: true });
    assert.deepEqual(await excuse(x.t, x.acts[kind], x.a), { excused: true }, 'twice is fine');
    assert.deepEqual(await cell(x.t, view, col, id, x.a), { status: 'excused', grade: null, excused: true }, kind);
    const other = await cell(x.t, view, col, id, x.b);
    assert.deepEqual([other.status, other.excused], [before.status, false], `${kind}: the other student is unchanged`);
    for (const r of [await mine(x.a, x.c.courseId), await theirs(x.t, x.c.courseId, x.a)]) {
      assert.deepEqual([item(r, id).status, item(r, id).grade_pct], ['excused', null], kind);
    }
    assert.deepEqual(await excuse(x.t, x.acts[kind], x.a, false), { excused: false });
    assert.deepEqual(await cell(x.t, view, col, id, x.a), before, `${kind}: back as it was`);
  }
});

test('past due with nothing done: Missing until excused, Missing again when that stops', async () => {
  const x = await setup();
  await s.begin();
  try {
    await s.query('alter table public.class_enrollment_events disable trigger class_enrollment_events_append_only');
    await s.query("update public.class_enrollment_events set occurred_at = now() - interval '7 days' where class_id = $1", [x.p1.id]);
    await s.query('alter table public.class_enrollment_events enable trigger class_enrollment_events_append_only');
    await s.commit();
  } catch (error) {
    await s.rollback().catch(() => {});
    throw error;
  }
  await s.owner("update public.hand_in_assignments set opens_at = now() - interval '2 days', due_at = now() - interval '1 day' where id = $1", [x.handInId]);
  const now = async () => (await cell(x.t, 'hand_in_gradebook_cells', 'hand_in_assignment_id', x.handInId, x.a)).status;
  assert.equal(await now(), 'missing');
  await excuse(x.t, x.acts.handIn, x.a);
  assert.equal(await now(), 'excused');
  await excuse(x.t, x.acts.handIn, x.a, false);
  assert.equal(await now(), 'missing');
});

test('a recorded score is kept, and comes back when excusing stops', async () => {
  const x = await setup();
  await sitQuiz(x, x.a);
  const score = async () => (await one(x.t, 'select score_percent::float as s from public.test_gradebook_cells where assessment_assignment_id = $1 and student_id = $2', [x.quizId, x.a])).s;
  const before = await cell(x.t, 'test_gradebook_cells', 'assessment_assignment_id', x.quizId, x.a);
  assert.equal(await score(), 100);
  await excuse(x.t, x.acts.quiz, x.a);
  assert.equal(await score(), 100, 'the teacher still sees it');
  assert.equal((await cell(x.t, 'test_gradebook_cells', 'assessment_assignment_id', x.quizId, x.a)).grade, null);
  await excuse(x.t, x.acts.quiz, x.a, false);
  assert.deepEqual(await cell(x.t, 'test_gradebook_cells', 'assessment_assignment_id', x.quizId, x.a), before);

  // A hand-in graded and excused, the same.
  const v = await handIn(x.a, x.handInId);
  const [{ points }] = await s.owner('select points::float as points from public.hand_ins where id = $1', [x.work]);
  await s.as(x.t, "select public.save_hand_in_grade($1, '[]'::jsonb, $2, '')", [v, points / 2]);
  await excuse(x.t, x.acts.handIn, x.a);
  assert.equal((await cell(x.t, 'hand_in_gradebook_cells', 'hand_in_assignment_id', x.handInId, x.a)).grade, null);
  await excuse(x.t, x.acts.handIn, x.a, false);
  assert.equal((await cell(x.t, 'hand_in_gradebook_cells', 'hand_in_assignment_id', x.handInId, x.a)).grade, 50);
});

test('an excused student can\'t start the assessment or the lab, or hand anything in; once it stops, they can', async () => {
  const x = await setup();
  for (const k of ['lab', 'quiz', 'handIn']) await excuse(x.t, x.acts[k], x.a);
  await rejects(startQuiz(x, x.a), '55000', /excused you from this, so there's nothing to take/);
  await rejects(startLab(x, x.a), '55000', /excused you from this, so there's nothing to hand in/);
  // Not even the file: storage refuses it.
  await assert.rejects(s.as(x.a, "insert into storage.objects (bucket_id, name) values ('hand-ins', $1)", [
    `${x.a}/${x.handInId}/draft/${crypto.randomUUID()}.jpg`]));
  await rejects(s.as(x.a, 'select public.hand_in_work($1)', [x.handInId]), '55000', /excused you from this/);
  // Everyone else still can, and so can the student on another class's lab.
  await startQuiz(x, x.b);
  await startLab(x, x.b);
  await handIn(x.b, x.handInId);
  const elsewhere = await assignLabTo(s, admin, x.a);
  await one(x.a, "select public.start_lab_attempt('titration', '1.0.0', 'guided'::public.lab_mode, true, $1) as r", [elsewhere]);
  for (const k of ['lab', 'quiz', 'handIn']) await excuse(x.t, x.acts[k], x.a, false);
  await startQuiz(x, x.a);
  await startLab(x, x.a);
  await handIn(x.a, x.handInId);
});

test('excused partway through a lab or a draft: neither can be handed in', async () => {
  const x = await setup();
  const { r } = await startLab(x, x.a);
  await addPage(x.a, x.handInId);
  await excuse(x.t, x.acts.lab, x.a);
  await excuse(x.t, x.acts.handIn, x.a);
  await rejects(s.as(x.a, "select public.hand_in_lab_attempt($1, 0, $2, '[]'::jsonb, null, null)", [r.attempt_id, newId()]), '55000', /excused/);
  await rejects(s.as(x.a, 'select public.hand_in_work($1)', [x.handInId]), '55000', /excused/);
});

test('partway through an assessment: nothing changes until the teacher says to hand it in', async () => {
  const x = await setup();
  const id = await startQuiz(x, x.a);
  const status = async () => (await s.owner('select status::text as s from public.assessment_attempts where id = $1', [id]))[0].s;
  assert.deepEqual(await excuse(x.t, x.acts.quiz, x.a), { excused: false, in_progress: true });
  assert.equal(await status(), 'in_progress');
  assert.equal((await s.owner('select count(*)::int as n from public.excused_work where student_id = $1', [x.a]))[0].n, 0);
  assert.deepEqual(await excuse(x.t, x.acts.quiz, x.a, true, true), { excused: true });
  assert.equal(await status(), 'submitted_by_teacher');
  assert.equal((await cell(x.t, 'test_gradebook_cells', 'assessment_assignment_id', x.quizId, x.a)).status, 'excused');
});

test('practice stays open: an excused student can go on, and nothing they do counts', async () => {
  const x = await setup();
  await excuse(x.t, x.acts.practice, x.a);
  await practice(s, x.a, x.practiceId, 10);
  const row = await one(x.a, 'select excused from public.my_assignments where assignment_id = $1', [x.practiceId]);
  assert.equal(row.excused, true);
  assert.deepEqual(await cell(x.t, 'gradebook_cells', 'assignment_id', x.practiceId, x.a), { status: 'excused', grade: null, excused: true });
});

test('what the student\'s pages read says excused, for each kind', async () => {
  const x = await setup();
  for (const k of ['practice', 'lab', 'quiz', 'handIn']) await excuse(x.t, x.acts[k], x.a);
  for (const view of ['my_assignments', 'my_lab_assignments', 'my_tests', 'my_hand_ins']) {
    assert.deepEqual((await s.as(x.a, `select excused from public.${view}`)).map((r) => r.excused), [true], view);
    assert.deepEqual((await s.as(x.b, `select excused from public.${view}`)).map((r) => r.excused), [false], view);
  }
});

test('a score not shared yet: the student sees Excused, and no number', async () => {
  const x = await setup();
  await s.as(x.t, "select public.save_hand_in_results_release($1, 'manual')", [x.work]);
  const v = await handIn(x.a, x.handInId);
  await s.as(x.t, "select public.save_hand_in_grade($1, '[]'::jsonb, 3, '')", [v]);
  await excuse(x.t, x.acts.handIn, x.a);
  const i = item(await mine(x.a, x.c.courseId), x.handInId);
  assert.deepEqual([i.status, i.grade_pct, i.score_pct, i.earned], ['excused', null, null, null]);
});

test('who may: only the class\'s own teacher, for a student in the class; students can neither call it nor see anyone else\'s', async () => {
  const x = await setup();
  const other = await createTeacher(s, admin);
  const y = await setup();
  await rejects(excuse(other, x.acts.quiz, x.a), '42501');
  await rejects(excuse(x.a, x.acts.quiz, x.a), '42501');
  await rejects(excuse(x.t, x.acts.quiz, y.a), '42501');
  await rejects(excuse(x.t, newId(), x.a), '42501');
  await rejects(excuse(x.t, x.acts.quiz, x.a, null), '22023');
  await rejects(s.as(x.a, 'insert into public.excused_work (activity_id, student_id, teacher_id) values ($1, $2, $3)', [x.acts.quiz, x.a, x.t]), '42501');
  await excuse(x.t, x.acts.quiz, x.a);
  await rejects(s.as(x.a, 'delete from public.excused_work'), '42501');
  const seen = async (uid) => (await s.as(uid, 'select student_id from public.excused_work where activity_id = $1', [x.acts.quiz])).length;
  assert.deepEqual([await seen(x.t), await seen(x.b), await seen(other)], [1, 0, 0]);
});

test('work that isn\'t graded, or isn\'t assigned to the student, has nothing to excuse', async () => {
  const x = await setup();
  const review = await createPublishedReview(s, x.t, [(await createObjective(s, x.t, 10, 'Gases', x.c.courseId)).objectiveId], 'Gases', x.c.courseId);
  const loose = await act('review_id', review);
  await rejects(excuse(x.t, loose, x.a), '22023', /isn't graded for this student/);
  await createAssignment(s, x.t, { reviewId: review, classId: x.p1.id, mode: 'formative' });
  await rejects(excuse(x.t, loose, x.a), '22023', /isn't graded for this student/);
  const elsewhere = await enrollStudent(s, x.p2.code, 'cy');
  await rejects(excuse(x.t, x.acts.quiz, elsewhere), '22023', /isn't graded for this student/);
});

test('a student moved to another period stays excused; one removed keeps it for when they\'re back', async () => {
  const x = await setup();
  await excuse(x.t, x.acts.quiz, x.a);
  await s.as(x.t, 'select public.remove_student($1, $2)', [x.p1.id, x.a]);
  await s.as(x.a, 'select public.join_class($1)', [x.p2.code]);
  const second = (await one(x.t, "select public.assign_test($1, $2, $3, $4, true, '{}', 'on_submit', false) as id", [x.quiz, x.p2.id, at(-hour), at(24 * hour)])).id;
  await rejects(s.as(x.a, 'select public.start_assessment_attempt($1)', [second]), '55000', /excused/);
  assert.equal((await cell(x.t, 'test_gradebook_cells', 'assessment_assignment_id', second, x.a)).status, 'excused');
});

test('a video: the same switch as on its own page; "excused for everyone" can\'t be undone for one', async () => {
  const x = await setup();
  const video = (await one(x.t, "select public.new_video($1, null, null, 'file', 'https://videos.example.org/clip.mp4', null, 'Clip', null, 300, null, null) as id", [x.c.courseId])).id;
  const va = (await one(x.t, 'select public.assign_video($1, $2, $3, $4) as id', [video, x.p1.id, at(-hour), at(24 * hour)])).id;
  const id = await act('video_id', video);
  const setting = async () => (await s.owner('select excused from public.video_student_settings where assignment_id = $1 and student_id = $2', [va, x.a]))[0]?.excused ?? false;
  assert.deepEqual(await excuse(x.t, id, x.a), { excused: true });
  assert.equal(await setting(), true);
  assert.deepEqual(await excuse(x.t, id, x.a, false), { excused: false });
  assert.equal(await setting(), false);
  await s.as(x.t, 'select public.set_video_excused($1, true)', [video]);
  await rejects(excuse(x.t, id, x.a, false), '22023', /excused for everyone/);
  const elsewhere = await enrollStudent(s, x.p2.code, 'cy');
  await rejects(excuse(x.t, id, elsewhere), '22023', /isn't assigned to this student/);
});

test('families see excused work marked; the calendar link leaves it off', async () => {
  const x = await setup();
  await excuse(x.t, x.acts.handIn, x.a);
  const parent = await createUser(s, 'parent');
  const { r: code } = await one(x.a, 'select public.make_family_code() as r');
  await one(parent, 'select public.link_family_code($1) as r', [code.code]);
  const { v } = await one(parent, 'select public.parent_student_view($1) as v', [x.a]);
  const marks = JSON.stringify(v);
  assert.ok(marks.includes(x.handInId));
  const find = (o) => (Array.isArray(o) ? o.map(find).find(Boolean) : o && typeof o === 'object' ? (o.id === x.handInId ? o : Object.values(o).map(find).find(Boolean)) : undefined);
  assert.equal(find(v).excused, true);

  const { t: token } = await one(x.a, 'select public.make_calendar_feed() as t');
  await s.begin();
  try {
    await s.query('set local role anon');
    const [{ f }] = await s.query('select public.calendar_feed($1) as f', [token]);
    assert.ok(!f.events.some((e) => e.id === x.handInId));
    assert.ok(f.events.some((e) => e.id === x.practiceId));
    assert.ok(f.events.every((e) => !('excused' in e)));
  } finally {
    await s.rollback();
  }
});
